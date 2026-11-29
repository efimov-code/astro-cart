# astro-cart

[![npm version](https://img.shields.io/npm/v/astro-cart.svg)](https://www.npmjs.com/package/astro-cart)
[![CI](https://github.com/efimov-code/astro-cart/actions/workflows/ci.yml/badge.svg)](https://github.com/efimov-code/astro-cart/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)

Универсальная, типобезопасная корзина для **Astro** на базе **React** и **Nanostores** с сохранением в `localStorage`, отказоустойчивой работой в WebView и синхронизацией между вкладками.

Пакет спроектирован под островную архитектуру Astro: независимые React-острова работают с единым состоянием без обёрток вроде `<CartProvider>`, а ядро на чистом TypeScript можно подключать даже в нативных тегах `<script>` без загрузки бандла React.

## Возможности

- **Без общих провайдеров:** кнопка «В корзину», счётчик в шапке и панель корзины работают как независимые острова (`client:load`, `client:idle`, `client:visible`).
- **SSR-безопасность:** хуки `useCart` и `useCartItem` исключают ошибки гидратации (`Hydration Mismatch`) при SSR и SSG.
- **Произвольная модель товара:** через TypeScript-дженерики вы сами задаёте поля товара (`title`, `image`, `article` и любые другие).
- **Точечные перерисовки:** `useCartItem` подписывается только на конкретную позицию в сторе — изменение одного товара не перерисовывает остальные карточки на странице.
- **Устойчивость в WebView и инкогнито:** при блокировке или переполнении `localStorage` корзина прозрачно переключается на работу в оперативной памяти.
- **Типизированные события:** встроенная подписка на `add`, `update`, `remove`, `clear` и `change` для аналитики и уведомлений.

## Установка

```bash
npm install astro-cart react nanostores @nanostores/react @nanostores/persistent
```

## Быстрый старт

### 1. Создайте стор корзины (`src/lib/cart.ts`)

Обязательные поля любого товара — только `id` и `price`. Все остальные свойства передаются через дженерик:

```ts
import { createCart } from 'astro-cart';

export interface ProductMeta {
  title: string;
  image?: string;
}

export const cart = createCart<ProductMeta>({
  storageKey: 'my-shop-cart:',
});
```

### 2. Создайте остров кнопки товара (`src/components/AddToCartButton.tsx`)

```tsx
import { useCartItem } from 'astro-cart/react';
import type { BaseProduct } from 'astro-cart';
import { cart, type ProductMeta } from '../lib/cart';

interface Props {
  product: BaseProduct & ProductMeta;
}

export function AddToCartButton({ product }: Props) {
  const { isReady, inCart, quantity, add, increment, decrement } = useCartItem(cart, product);

  if (!isReady) {
    return <button disabled>В корзину</button>;
  }

  if (!inCart) {
    return (
      <button onClick={() => add(1)}>
        В корзину — {product.price} ₽
      </button>
    );
  }

  return (
    <div>
      <button onClick={decrement} aria-label="Уменьшить">−</button>
      <span>{quantity} шт.</span>
      <button onClick={increment} aria-label="Увеличить">+</button>
    </div>
  );
}
```

### 3. Создайте остров корзины (`src/components/CartSummary.tsx`)

```tsx
import { useCart } from 'astro-cart/react';
import { cart } from '../lib/cart';

export function CartSummary() {
  const { isReady, items, totals, removeItem, clearCart } = useCart(cart);

  if (!isReady) return <p>Загрузка корзины...</p>;
  if (items.length === 0) return <p>Корзина пуста</p>;

  return (
    <aside>
      <h2>Корзина ({totals.totalQuantity})</h2>
      <ul>
        {items.map((item) => (
          <li key={item.lineId}>
            {item.title} — {item.quantity} × {item.price} ₽{' '}
            <button onClick={() => removeItem(item.lineId)}>Удалить</button>
          </li>
        ))}
      </ul>
      <p><strong>Итого: {totals.totalPrice} ₽</strong></p>
      <button onClick={clearCart}>Очистить</button>
    </aside>
  );
}
```

### 4. Подключите острова на странице Astro (`src/pages/index.astro`)

```astro
---
import { AddToCartButton } from '../components/AddToCartButton';
import { CartSummary } from '../components/CartSummary';

const products = [
  { id: 'coffee-1', title: 'Кофе в зёрнах 250 г', price: 890 },
  { id: 'mug-1', title: 'Керамическая кружка', price: 1200 },
];
---

<html lang="ru">
  <body>
    {products.map((product) => (
      <div>
        <h3>{product.title}</h3>
        <AddToCartButton client:load product="{product}"/>
      </div>
    ))}

    <CartSummary client:load/>
  </body>
</html>
```

## Подробная документация

Детальное руководство с примерами всех сценариев находится в **[MANUAL.md](./MANUAL.md)**:

- [Установка и способы подключения](./MANUAL.md#1-установка-и-способы-подключения)
- [Модель товара: простые товары и вариации](./MANUAL.md#2-модель-товара-простые-товары-и-вариации)
- [Работа в React-островах и SSR-гидратация](./MANUAL.md#3-работа-в-react-островах-и-ssr-гидратация)
- [Совместимость с View Transitions](./MANUAL.md#4-совместимость-с-view-transitions)
- [Использование без React в нативных скриптах Astro](./MANUAL.md#5-использование-без-react-в-нативных-скриптах-astro)
- [События жизненного цикла и аналитика](./MANUAL.md#6-события-жизненного-цикла-и-аналитика)
- [Оформление заказа: Astro Actions и API Routes](./MANUAL.md#7-оформление-заказа-astro-actions-и-api-routes)
- [Устойчивость хранилища и работа в WebView](./MANUAL.md#8-устойчивость-хранилища-и-работа-в-webview)
- [Полный справочник API](./MANUAL.md#9-полный-справочник-api)

## Лицензия

MIT