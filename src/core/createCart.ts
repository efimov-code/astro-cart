import { computed } from 'nanostores';
import { persistentAtom } from '@nanostores/persistent';
import { initSafeStorageEngine } from './safeStorage.js';
import type {
  BaseProduct,
  CartEventListener,
  CartEventMap,
  CartEventName,
  CartItem,
  CartItemInput,
  CartRecord,
  CartTotals,
  CreateCartOptions,
} from './types.js';

/**
 * Создаёт изолированный реактивный экземпляр корзины с сохранением в localStorage,
 * защитой от сбоев хранилища и автоматической синхронизацией между вкладками.
 */
export function createCart<
  TData extends object = Record<string, unknown>,
>(options: CreateCartOptions<TData> = {}) {
  // Активируем отказоустойчивый адаптер хранилища до создания persistentAtom
  initSafeStorageEngine();

  const {
    storageKey = 'astro-cart:',
    version = 1,
    getLineId = (item) => item.id,
    on: initialListeners,
  } = options;

  // При version === 1 сохраняем базовый ключ, при повышении версии добавляем суффикс vN
  const resolvedStorageKey = version === 1 ? storageKey : `${storageKey}v${version}`;

  // Основной реактивный стор позиций в формате словаря { [lineId]: CartItem }
  const $itemsMap = persistentAtom<CartRecord<TData>>(resolvedStorageKey, {}, {
    encode: JSON.stringify,
    decode: (raw) => {
      try {
        const parsed = JSON.parse(raw);
        return parsed && typeof parsed === 'object' ? parsed : {};
      } catch {
        // При повреждённом JSON в localStorage безопасно возвращаем пустую корзину
        return {};
      }
    },
  });

  // Производный стор: преобразует словарь в массив позиций для удобного рендера списков
  const $items = computed($itemsMap, (map) => Object.values(map));

  // Производный стор: автоматически пересчитывает итоги при любом изменении $items
  const $totals = computed($items, (items): CartTotals => {
    const totals = items.reduce(
      (acc, item) => {
        acc.totalQuantity += item.quantity;
        acc.totalPrice += item.price * item.quantity;
        acc.uniqueItemsCount += 1;
        return acc;
      },
      { totalQuantity: 0, totalPrice: 0, uniqueItemsCount: 0 }
    );

    // Округляем сумму до 2 знаков, устраняя погрешности чисел с плавающей точкой (19.99 * 3)
    totals.totalPrice = Math.round((totals.totalPrice + Number.EPSILON) * 100) / 100;

    return totals;
  });

  // Реестр слушателей событий (срабатывают только в активной вкладке без дублей при sync)
  const listeners: {
    [K in CartEventName]: Set<CartEventListener<TData, K>>;
  } = {
    add: new Set(),
    update: new Set(),
    remove: new Set(),
    clear: new Set(),
    change: new Set(),
  };

  // Регистрируем начальные обработчики, переданные в options.on
  if (initialListeners) {
    (Object.keys(initialListeners) as CartEventName[]).forEach((eventName) => {
      const listener = initialListeners[eventName];
      if (listener) {
        listeners[eventName].add(listener as never);
      }
    });
  }

  /** Внутренний вызов подписчиков конкретного события */
  function emit<K extends CartEventName>(event: K, payload: CartEventMap<TData>[K]): void {
    listeners[event].forEach((listener) => {
      listener(payload);
    });
  }

  /** Подписка на событие корзины с возвратом функции отписки */
  function on<K extends CartEventName>(
    event: K,
    listener: CartEventListener<TData, K>
  ): () => void {
    listeners[event].add(listener);
    return () => {
      listeners[event].delete(listener);
    };
  }

  /**
   * Добавляет товар в корзину или увеличивает количество существующей позиции.
   * При повторном добавлении также обновляет цену и метаданные товара до актуальных.
   */
  function addItem(input: CartItemInput<TData>): void {
    const { quantity = 1, ...rest } = input;

    // Отсекаем NaN, Infinity, 0 и отрицательные значения
    if (!Number.isFinite(quantity) || quantity <= 0) return;
    if (!Number.isFinite(input.price) || input.price < 0) return;

    const productData = rest as unknown as BaseProduct & TData;
    const lineId = getLineId(productData);
    const current = $itemsMap.get();
    const existing = current[lineId];

    const updatedItem: CartItem<TData> = existing
      ? {
          ...existing,
          ...productData,
          lineId,
          quantity: existing.quantity + quantity,
        }
      : {
          ...productData,
          lineId,
          quantity,
        };

    $itemsMap.set({
      ...current,
      [lineId]: updatedItem,
    });

    emit('add', { item: updatedItem, addedQuantity: quantity });
    if (existing) {
      emit('update', {
        item: updatedItem,
        previousQuantity: existing.quantity,
        quantity: updatedItem.quantity,
      });
    }
    emit('change', { items: $items.get(), totals: $totals.get() });
  }

  /**
   * Пакетное добавление списка товаров за одну запись в localStorage
   * и один вызов события change (удобно для повтора заказа или комплектов).
   */
  function addItems(inputs: CartItemInput<TData>[]): void {
    if (!Array.isArray(inputs) || inputs.length === 0) return;

    const current = $itemsMap.get();
    const nextMap: CartRecord<TData> = { ...current };
    const pendingEvents: Array<{
      item: CartItem<TData>;
      addedQuantity: number;
      previousQuantity?: number;
    }> = [];

    for (const input of inputs) {
      const { quantity = 1, ...rest } = input;
      if (!Number.isFinite(quantity) || quantity <= 0) continue;
      if (!Number.isFinite(input.price) || input.price < 0) continue;

      const productData = rest as unknown as BaseProduct & TData;
      const lineId = getLineId(productData);
      const existing = nextMap[lineId];

      const updatedItem: CartItem<TData> = existing
        ? {
            ...existing,
            ...productData,
            lineId,
            quantity: existing.quantity + quantity,
          }
        : {
            ...productData,
            lineId,
            quantity,
          };

      nextMap[lineId] = updatedItem;
      pendingEvents.push({
        item: updatedItem,
        addedQuantity: quantity,
        previousQuantity: existing?.quantity,
      });
    }

    if (pendingEvents.length === 0) return;

    $itemsMap.set(nextMap);

    for (const event of pendingEvents) {
      emit('add', { item: event.item, addedQuantity: event.addedQuantity });
      if (event.previousQuantity !== undefined) {
        emit('update', {
          item: event.item,
          previousQuantity: event.previousQuantity,
          quantity: event.item.quantity,
        });
      }
    }

    emit('change', { items: $items.get(), totals: $totals.get() });
  }

  /** Удаляет позицию из корзины по её lineId */
  function removeItem(lineId: string): void {
    const current = $itemsMap.get();
    const existing = current[lineId];
    if (!existing) return;

    const { [lineId]: _removed, ...rest } = current;
    $itemsMap.set(rest);

    emit('remove', { item: existing });
    emit('change', { items: $items.get(), totals: $totals.get() });
  }

  /**
   * Устанавливает точное количество единиц для позиции.
   * Если новое количество <= 0 — позиция автоматически удаляется.
   */
  function updateQuantity(lineId: string, quantity: number): void {
    if (!Number.isFinite(quantity)) return;

    if (quantity <= 0) {
      removeItem(lineId);
      return;
    }

    const current = $itemsMap.get();
    const existing = current[lineId];
    if (!existing) return;

    const previousQuantity = existing.quantity;
    const updatedItem: CartItem<TData> = {
      ...existing,
      quantity,
    };

    $itemsMap.set({
      ...current,
      [lineId]: updatedItem,
    });

    emit('update', { item: updatedItem, previousQuantity, quantity });
    emit('change', { items: $items.get(), totals: $totals.get() });
  }

  /** Полностью очищает корзину */
  function clearCart(): void {
    const previousItems = $items.get();
    if (previousItems.length === 0) return;

    $itemsMap.set({});

    emit('clear', { previousItems });
    emit('change', { items: [], totals: $totals.get() });
  }

  return {
    $itemsMap,
    $items,
    $totals,
    getLineId,
    addItem,
    addItems,
    updateQuantity,
    removeItem,
    clearCart,
    on,
  };
}