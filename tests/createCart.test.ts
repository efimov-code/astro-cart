import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createCart } from '../src/index.js';

/** Тестовая структура пользовательских полей товара */
interface TestProduct {
  title: string;
  size?: 'S' | 'M' | 'L';
}

describe('createCart — ядро универсальной корзины', () => {
  // Очищаем localStorage перед каждым тестом для полной изоляции сценариев
  beforeEach(() => {
    localStorage.clear();
  });

  it('добавляет товары, объединяет дубликаты и корректно считает итоги', () => {
    const cart = createCart<TestProduct>({ storageKey: 'test-basic:' });

    cart.addItem({ id: 'mug-1', title: 'Кружка', price: 500 });

    expect(cart.$items.get()).toHaveLength(1);
    expect(cart.$totals.get()).toEqual({
      totalQuantity: 1,
      totalPrice: 500,
      uniqueItemsCount: 1,
    });

    // Повторно добавляем тот же товар — количество суммируется
    cart.addItem({ id: 'mug-1', title: 'Кружка', price: 500, quantity: 2 });

    expect(cart.$items.get()).toHaveLength(1);
    expect(cart.$items.get()[0]?.quantity).toBe(3);
    expect(cart.$totals.get()).toEqual({
      totalQuantity: 3,
      totalPrice: 1500,
      uniqueItemsCount: 1,
    });

    // Некорректное количество (0 или отрицательное) игнорируется
    cart.addItem({ id: 'mug-1', title: 'Кружка', price: 500, quantity: 0 });
    cart.addItem({ id: 'mug-1', title: 'Кружка', price: 500, quantity: -2 });
    expect(cart.$totals.get().totalQuantity).toBe(3);
  });

  it('разделяет вариации одного товара при передаче кастомного getLineId', () => {
    const cart = createCart<TestProduct>({
      storageKey: 'test-variants:',
      getLineId: (item) => (item.size ? `${item.id}-${item.size}` : item.id),
    });

    cart.addItem({ id: 'tshirt-1', title: 'Футболка', size: 'M', price: 2000 });
    cart.addItem({ id: 'tshirt-1', title: 'Футболка', size: 'L', price: 2000 });

    const items = cart.$items.get();
    expect(items).toHaveLength(2);
    expect(items.map((i) => i.lineId)).toEqual(['tshirt-1-M', 'tshirt-1-L']);
    expect(cart.$totals.get()).toEqual({
      totalQuantity: 2,
      totalPrice: 4000,
      uniqueItemsCount: 2,
    });
  });

  it('обновляет количество, удаляет позиции и очищает корзину', () => {
    const cart = createCart<TestProduct>({ storageKey: 'test-mutations:' });

    cart.addItem({ id: 'item-1', title: 'Товар 1', price: 100, quantity: 2 });
    cart.addItem({ id: 'item-2', title: 'Товар 2', price: 300, quantity: 1 });

    cart.updateQuantity('item-1', 5);
    expect(cart.$itemsMap.get()['item-1']?.quantity).toBe(5);
    expect(cart.$totals.get().totalPrice).toBe(800);

    // Установка количества в 0 автоматически удаляет позицию
    cart.updateQuantity('item-1', 0);
    expect(cart.$itemsMap.get()['item-1']).toBeUndefined();
    expect(cart.$items.get()).toHaveLength(1);

    // Полная очистка корзины
    cart.clearCart();
    expect(cart.$items.get()).toHaveLength(0);
    expect(cart.$totals.get()).toEqual({
      totalQuantity: 0,
      totalPrice: 0,
      uniqueItemsCount: 0,
    });
  });

  it('вызывает события жизненного цикла и корректно отписывает слушателей', () => {
    const onAdd = vi.fn();
    const onUpdate = vi.fn();
    const onRemove = vi.fn();
    const onClear = vi.fn();
    const onChange = vi.fn();

    const cart = createCart<TestProduct>({
      storageKey: 'test-events:',
      on: { add: onAdd, remove: onRemove },
    });

    const unsubscribeUpdate = cart.on('update', onUpdate);
    cart.on('clear', onClear);
    cart.on('change', onChange);

    cart.addItem({ id: 'book-1', title: 'Книга', price: 1200 });
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(onUpdate).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledTimes(1);

    cart.updateQuantity('book-1', 3);
    expect(onUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ previousQuantity: 1, quantity: 3 })
    );

    unsubscribeUpdate();
    cart.updateQuantity('book-1', 4);
    expect(onUpdate).toHaveBeenCalledTimes(1);

    cart.removeItem('book-1');
    expect(onRemove).toHaveBeenCalledTimes(1);

    cart.addItem({ id: 'book-2', title: 'Журнал', price: 400 });
    cart.clearCart();
    expect(onClear).toHaveBeenCalledTimes(1);
  });

  it('сохраняет состояние в localStorage и не падает при повреждённом JSON', () => {
    const storageKey = 'test-persistence:';

    const cart1 = createCart<TestProduct>({ storageKey });
    cart1.addItem({ id: 'keyboard-1', title: 'Клавиатура', price: 7500, quantity: 2 });

    expect(localStorage.getItem(storageKey)).not.toBeNull();

    const cart2 = createCart<TestProduct>({ storageKey });
    expect(cart2.$items.get()).toHaveLength(1);
    expect(cart2.$totals.get().totalPrice).toBe(15000);

    const brokenKey = 'test-broken:';
    localStorage.setItem(brokenKey, '{not-valid-json');

    const safeCart = createCart<TestProduct>({ storageKey: brokenKey });
    expect(safeCart.$items.get()).toEqual([]);
    expect(safeCart.$totals.get().totalQuantity).toBe(0);
  });

  it('корректно округляет дробные цены без погрешностей плавающей точки', () => {
    const cart = createCart<TestProduct>({ storageKey: 'test-floats:' });

    // В стандартном JS 19.99 * 3 даёт 59.970000000000006
    cart.addItem({ id: 'penny-1', title: 'Товар с копейками', price: 19.99, quantity: 3 });

    expect(cart.$totals.get().totalPrice).toBe(59.97);
  });

  it('продолжает работать в оперативной памяти при блокировке localStorage (SecurityError)', () => {
    const cart = createCart<TestProduct>({ storageKey: 'test-webview-blocked:' });

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('The operation is insecure.', 'SecurityError');
    });

    try {
      expect(() => {
        cart.addItem({ id: 'item-1', title: 'Товар в WebView', price: 1500, quantity: 2 });
      }).not.toThrow();

      expect(cart.$items.get()).toHaveLength(1);
      expect(cart.$totals.get()).toEqual({
        totalQuantity: 2,
        totalPrice: 3000,
        uniqueItemsCount: 1,
      });
    } finally {
      setItemSpy.mockRestore();
    }
  });

  it('игнорирует NaN, Infinity и некорректные цены в addItem и updateQuantity', () => {
    const cart = createCart<TestProduct>({ storageKey: 'test-nan-guard:' });

    cart.addItem({ id: 'item-1', title: 'Товар', price: 500, quantity: Number.NaN });
    cart.addItem({ id: 'item-1', title: 'Товар', price: 500, quantity: Number.POSITIVE_INFINITY });
    cart.addItem({ id: 'item-1', title: 'Товар', price: Number.NaN, quantity: 1 });
    expect(cart.$items.get()).toHaveLength(0);

    cart.addItem({ id: 'item-1', title: 'Товар', price: 500, quantity: 2 });
    cart.updateQuantity('item-1', Number.NaN);
    cart.updateQuantity('item-1', Number.POSITIVE_INFINITY);

    expect(cart.$totals.get()).toEqual({
      totalQuantity: 2,
      totalPrice: 1000,
      uniqueItemsCount: 1,
    });
  });

  it('обновляет цену и метаданные товара при повторном вызове addItem', () => {
    const cart = createCart<TestProduct>({ storageKey: 'test-metadata-refresh:' });

    cart.addItem({ id: 'coffee-1', title: 'Кофе (старое название)', price: 800, quantity: 1 });
    cart.addItem({ id: 'coffee-1', title: 'Кофе (новое название)', price: 950, quantity: 2 });

    const items = cart.$items.get();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: 'coffee-1',
      title: 'Кофе (новое название)',
      price: 950,
      quantity: 3,
    });
    expect(cart.$totals.get().totalPrice).toBe(2850);
  });

  it('изолирует данные разных версий схемы при изменении опции version', () => {
    const cartV1 = createCart<TestProduct>({ storageKey: 'test-versioned:', version: 1 });
    cartV1.addItem({ id: 'old-item', title: 'Старый товар', price: 300, quantity: 1 });

    // При повышении версии корзина стартует с чистого состояния
    const cartV2 = createCart<TestProduct>({ storageKey: 'test-versioned:', version: 2 });
    expect(cartV2.$items.get()).toEqual([]);
    expect(cartV2.$totals.get().totalQuantity).toBe(0);
  });

  it('пакетно добавляет товары через addItems с объединением дублей и одним событием change', () => {
    const onChange = vi.fn();
    const onAdd = vi.fn();

    const cart = createCart<TestProduct>({
      storageKey: 'test-batch-add:',
      on: { change: onChange, add: onAdd },
    });

    cart.addItems([
      { id: 'tea-1', title: 'Чай', price: 400, quantity: 1 },
      { id: 'tea-1', title: 'Чай', price: 400, quantity: 2 },
      { id: 'cake-1', title: 'Пирожное', price: 250, quantity: 1 },
      { id: 'broken', title: 'Битый товар', price: 100, quantity: Number.NaN },
    ]);

    expect(cart.$items.get()).toHaveLength(2);
    expect(cart.$totals.get()).toEqual({
      totalQuantity: 4,
      totalPrice: 1450,
      uniqueItemsCount: 2,
    });
    expect(onAdd).toHaveBeenCalledTimes(3);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});