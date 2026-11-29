import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { createCart, type BaseProduct } from '../src/index.js';
import { useCart, useCartItem } from '../src/react.js';

interface TestProduct {
  title: string;
  size?: 'S' | 'M' | 'L';
}

describe('React-хуки: useCart и useCartItem', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('гарантирует SSR-безопасность: до гидратации возвращает пустое состояние даже при наличии товаров', () => {
    const cart = createCart<TestProduct>({ storageKey: 'test-ssr:' });
    cart.addItem({ id: 'mug-1', title: 'Кружка', price: 800, quantity: 2 });

    // Компонент, имитирующий серверный рендеринг страницы в Astro
    function ServerBadge() {
      const { isReady, items, totals } = useCart(cart);
      return (
        <div>
          <span data-testid="ready">{String(isReady)}</span>
          <span data-testid="count">{totals.totalQuantity}</span>
          <span data-testid="items">{items.length}</span>
        </div>
      );
    }

    // renderToString выполняет только первый проход без useEffect (как на сервере)
    const html = renderToString(<ServerBadge />);

    expect(html).toContain('false');
    expect(html).toContain('>0<');
  });

  it('useCart: после гидратации синхронизируется с localStorage и управляет корзиной', () => {
    const cart = createCart<TestProduct>({ storageKey: 'test-use-cart:' });
    cart.addItem({ id: 'book-1', title: 'Книга', price: 1200, quantity: 1 });

    const { result } = renderHook(() => useCart(cart));

    // После монтирования в браузере isReady становится true, а данные подтягиваются из стора
    expect(result.current.isReady).toBe(true);
    expect(result.current.items).toHaveLength(1);
    expect(result.current.totals).toEqual({
      totalQuantity: 1,
      totalPrice: 1200,
      uniqueItemsCount: 1,
    });

    // Проверяем методы управления через хук
    act(() => {
      result.current.addItem({ id: 'pen-1', title: 'Ручка', price: 150, quantity: 2 });
    });

    expect(result.current.totals.totalQuantity).toBe(3);
    expect(result.current.totals.totalPrice).toBe(1500);

    act(() => {
      result.current.clearCart();
    });

    expect(result.current.items).toHaveLength(0);
    expect(result.current.totals.totalPrice).toBe(0);
  });

  it('useCartItem: управляет конкретной вариацией товара (add, increment, decrement, setQuantity, remove)', () => {
    const cart = createCart<TestProduct>({
      storageKey: 'test-use-cart-item:',
      getLineId: (item) => (item.size ? `${item.id}-${item.size}` : item.id),
    });

    const tshirtM: BaseProduct & TestProduct = {
      id: 'tshirt-1',
      title: 'Футболка',
      size: 'M',
      price: 2500,
    };
    const tshirtL: BaseProduct & TestProduct = {
      id: 'tshirt-1',
      title: 'Футболка',
      size: 'L',
      price: 2500,
    };

    const hookM = renderHook(() => useCartItem(cart, tshirtM));
    const hookL = renderHook(() => useCartItem(cart, tshirtL));

    expect(hookM.result.current.inCart).toBe(false);
    expect(hookM.result.current.quantity).toBe(0);

    // Добавляем размер M — размер L должен остаться нетронутым
    act(() => {
      hookM.result.current.add(2);
    });

    expect(hookM.result.current.inCart).toBe(true);
    expect(hookM.result.current.quantity).toBe(2);
    expect(hookL.result.current.inCart).toBe(false);

    // Увеличиваем и уменьшаем количество
    act(() => {
      hookM.result.current.increment();
    });
    expect(hookM.result.current.quantity).toBe(3);

    act(() => {
      hookM.result.current.decrement();
    });
    expect(hookM.result.current.quantity).toBe(2);

    // Устанавливаем точное количество, затем удаляем позицию
    act(() => {
      hookM.result.current.setQuantity(5);
    });
    expect(hookM.result.current.quantity).toBe(5);

    act(() => {
      hookM.result.current.remove();
    });
    expect(hookM.result.current.inCart).toBe(false);
    expect(hookM.result.current.quantity).toBe(0);
  });

  it('изолирует перерисовки: изменение товара A не перерисовывает карточку товара B', () => {
    const cart = createCart<TestProduct>({ storageKey: 'test-render-isolation:' });

    const productA: BaseProduct & TestProduct = { id: 'item-a', title: 'Товар A', price: 500 };
    const productB: BaseProduct & TestProduct = { id: 'item-b', title: 'Товар B', price: 900 };

    const renderSpyA = vi.fn();
    const renderSpyB = vi.fn();

    function CardA() {
      renderSpyA();
      const { quantity, increment } = useCartItem(cart, productA);
      return <button onClick={increment}>A: {quantity}</button>;
    }

    function CardB() {
      renderSpyB();
      const { quantity, increment } = useCartItem(cart, productB);
      return <button onClick={increment}>B: {quantity}</button>;
    }

    render(
      <>
        <CardA />
        <CardB />
      </>
    );

    // При монтировании обе карточки проходят 2 рендера (первичный + установка isReady в useEffect)
    const initialRendersA = renderSpyA.mock.calls.length;
    const initialRendersB = renderSpyB.mock.calls.length;

    // Кликаем по кнопке товара A
    fireEvent.click(screen.getByText('A: 0'));

    expect(screen.getByText('A: 1')).toBeDefined();
    // Карточка A перерисовалась 1 раз, а карточка B не перерисовывалась вообще
    expect(renderSpyA.mock.calls.length).toBe(initialRendersA + 1);
    expect(renderSpyB.mock.calls.length).toBe(initialRendersB);
  });
});