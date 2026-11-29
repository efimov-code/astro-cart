import { useEffect, useMemo, useState } from 'react';
import { computed } from 'nanostores';
import { useStore } from '@nanostores/react';
import type {
  BaseProduct,
  CartInstance,
  CartItem,
  CartItemInput,
  CartTotals,
} from './core/types.js';

/** Нулевые итоги для серверного рендеринга (SSR) до завершения гидратации */
const EMPTY_TOTALS: CartTotals = {
  totalQuantity: 0,
  totalPrice: 0,
  uniqueItemsCount: 0,
};

/**
 * React-хук для подписки на состояние всей корзины (список позиций и итоги).
 * Гарантирует отсутствие ошибок гидратации в Astro через флаг isReady.
 */
export function useCart<TData extends object = Record<string, unknown>>(
  cart: CartInstance<TData>
) {
  const items = useStore(cart.$items);
  const totals = useStore(cart.$totals);

  // На сервере и при первом проходе в браузере isReady === false,
  // чтобы клиентский рендер совпал с HTML, сгенерированным сервером Astro
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    setIsReady(true);
  }, []);

  return {
    isReady,
    items: (isReady ? items : []) as CartItem<TData>[],
    totals: isReady ? totals : EMPTY_TOTALS,
    addItem: cart.addItem,
    addItems: cart.addItems,
    updateQuantity: cart.updateQuantity,
    removeItem: cart.removeItem,
    clearCart: cart.clearCart,
  };
}

/**
 * React-хук для точечной подписки на одну конкретную позицию товара.
 * Изменение другого товара не вызывает повторный рендер компонента, использующего этот хук.
 */
export function useCartItem<TData extends object = Record<string, unknown>>(
  cart: CartInstance<TData>,
  product: BaseProduct & TData
) {
  const lineId = cart.getLineId(product);

  // Создаём локальный вычисляемый стор, который отслеживает только нужный ключ словаря
  const $itemStore = useMemo(
    () => computed(cart.$itemsMap, (map) => map[lineId]),
    [cart, lineId]
  );

  const item = useStore($itemStore);
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    setIsReady(true);
  }, []);

  const safeItem = isReady ? item : undefined;
  const quantity = safeItem?.quantity ?? 0;

  /** Добавляет указанное количество единиц товара (по умолчанию 1) */
  const add = (qty = 1) => {
    cart.addItem({ ...product, quantity: qty } as CartItemInput<TData>);
  };

  /** Увеличивает количество товара в корзине на 1 */
  const increment = () => {
    add(1);
  };

  /** Уменьшает количество на 1 (удаляет позицию, если количество достигает 0) */
  const decrement = () => {
    if (!item) return;
    cart.updateQuantity(lineId, item.quantity - 1);
  };

  /** Устанавливает точное количество (добавляет товар, если его ещё нет, или удаляет при <= 0) */
  const setQuantity = (nextQty: number) => {
    if (!Number.isFinite(nextQty)) return;

    if (nextQty <= 0) {
      cart.removeItem(lineId);
      return;
    }

    if (item) {
      cart.updateQuantity(lineId, nextQty);
    } else {
      cart.addItem({ ...product, quantity: nextQty } as CartItemInput<TData>);
    }
  };

  /** Полностью удаляет позицию из корзины */
  const remove = () => {
    cart.removeItem(lineId);
  };

  return {
    isReady,
    lineId,
    item: safeItem,
    quantity,
    inCart: quantity > 0,
    add,
    increment,
    decrement,
    setQuantity,
    remove,
  };
}