# Руководство по подключению и использованию astro-cart

## Содержание

1. [Установка и способы подключения](#1-установка-и-способы-подключения)
2. [Модель товара: простые товары и вариации](#2-модель-товара-простые-товары-и-вариации)
3. [Работа в React-островах и SSR-гидратация](#3-работа-в-react-островах-и-ssr-гидратация)
4. [Совместимость с View Transitions](#4-совместимость-с-view-transitions)
5. [Использование без React в нативных скриптах Astro](#5-использование-без-react-в-нативных-скриптах-astro)
6. [События жизненного цикла и аналитика](#6-события-жизненного-цикла-и-аналитика)
7. [Оформление заказа: Astro Actions и API Routes](#7-оформление-заказа-astro-actions-и-api-routes)
8. [Устойчивость хранилища и работа в WebView](#8-устойчивость-хранилища-и-работа-в-webview)
9. [Полный справочник API](#9-полный-справочник-api)

---

## 1. Установка и способы подключения

### Вариант А: Установка из реестра npm (стандартный)

В проекте Astro должны быть установлены интеграция `@astrojs/react` и peer-зависимости пакета:

```bash
npx astro add react
npm install astro-cart nanostores @nanostores/react @nanostores/persistent
```

Никаких дополнительных настроек в `astro.config.mjs` не требуется.

### Вариант Б: Локальное подключение из соседней папки (для разработки пакета)

Если вы разрабатываете `astro-cart` локально (например, в `D:\JS\astro-cart`) и подключаете его в магазин (`D:\JS\astro-store`) по относительной ссылке:

```bash
npm install ../astro-cart
```

При установке по симлинку Node.js может подхватить копию `react` из папки `astro-cart/node_modules`, что приведёт к ошибке `Cannot read properties of null (reading 'useCallback')` при SSR. Чтобы Vite объединил зависимости в единый экземпляр, добавьте `dedupe` и `ssr.noExternal` в `astro.config.mjs` вашего проекта:

```js
// astro.config.mjs
import { defineConfig } from 'astro/config';
import react from '@astrojs/react';

export default defineConfig({
  integrations: [react()],
  vite: {
    resolve: {
      dedupe: [
        'react',
        'react-dom',
        'nanostores',
        '@nanostores/react',
        '@nanostores/persistent',
      ],
    },
    ssr: {
      noExternal: ['astro-cart'],
    },
  },
});
```

### Вариант В: Проверка через упакованный архив (`npm pack`)

Чтобы протестировать пакет ровно в том виде, в каком его получат пользователи из npm (без `node_modules` и исходников):

1. В папке пакета соберите `.tgz`-архив:

```bash
npm pack
```

2. Установите полученный архив в проект Astro:

```bash
npm install ../astro-cart/astro-cart-1.0.0.tgz
```

При таком подключении правки в `astro.config.mjs` из Варианта Б не нужны.

---

## 2. Модель товара: простые товары и вариации

Для работы корзины каждому товару необходимы только два обязательных поля (`BaseProduct`):

```ts
export interface BaseProduct {
  id: string;
  price: number;
}
```

Все остальные поля описываются через `interface` или `type` и передаются в дженерик `createCart<TData>()`.

### Сценарий 1: Простые товары без вариаций

Если каждый товар имеет уникальный `id` и не делится на размеры или цвета, передавать `getLineId` не нужно — по умолчанию ключом позиции (`lineId`) становится сам `item.id`:

```ts
// src/lib/cart.ts
import { createCart } from 'astro-cart';

export interface SimpleProduct {
  title: string;
  image?: string;
  unit?: string; // например: 'шт.', 'кг', 'уп.'
}

export const cart = createCart<SimpleProduct>({
  storageKey: 'shop-cart:',
});
```

При повторном добавлении товара с тем же `id` корзина суммирует `quantity` и обновляет цену и метаданные позиции до актуальных.

### Сценарий 2: Товары с вариациями (размер, цвет, объём)

Если один товар каталога (например, `id: 'tshirt-1'`) может быть добавлен в корзину в двух разных размерах (`M` и `L`), задайте функцию `getLineId`. Она формирует уникальный ключ строки в корзине:

```ts
// src/lib/cart.ts
import { createCart } from 'astro-cart';

export interface ApparelProduct {
  title: string;
  color: string;
  size: 'S' | 'M' | 'L' | 'XL';
}

export const cart = createCart<ApparelProduct>({
  storageKey: 'apparel-cart:',
  getLineId: (item) => `${item.id}:${item.color}:${item.size}`,
});
```

Теперь `tshirt-1` в размере `M` (`lineId: 'tshirt-1:black:M'`) и в размере `L` (`lineId: 'tshirt-1:black:L'`) будут храниться как две независимые позиции.

### Сценарий 3: Несколько независимых корзин на одном сайте

Вы можете создать несколько экземпляров через `createCart` с разными `storageKey` — например, основную корзину покупок и список «Избранное»:

```ts
export const mainCart = createCart<SimpleProduct>({ storageKey: 'main-cart:' });
export const wishlist = createCart<SimpleProduct>({ storageKey: 'wishlist:' });
```

### Сценарий 4: Пакетное добавление товаров (`addItems`)

Для кнопки «Повторить прошлый заказ» или добавления готового набора товаров используйте метод `addItems`. Он объединяет дубликаты внутри переданного массива, записывает результат в `localStorage` за одну операцию и вызывает событие `change` ровно один раз:

```tsx
// src/components/RepeatOrderButton.tsx
import { useCart } from 'astro-cart/react';
import type { CartItemInput } from 'astro-cart';
import { cart, type SimpleProduct } from '../lib/cart';

interface Props {
  orderItems: CartItemInput<SimpleProduct>[];
}

export function RepeatOrderButton({ orderItems }: Props) {
  const { addItems } = useCart(cart);

  return (
    <button type="button" onClick={() => addItems(orderItems)}>
      Повторить заказ ({orderItems.length} поз.)
    </button>
  );
}
```

---

## 3. Работа в React-островах и SSR-гидратация

### Почему важен флаг `isReady`

При сборке статики (SSG) или серверном рендеринге (SSR) браузерный `localStorage` недоступен — сервер всегда рендерит пустую корзину (`0` товаров). В браузере `localStorage` может уже содержать товары, что при прямом чтении вызывает ошибку `Hydration failed because the server rendered HTML didn't match the client`.

Хуки `useCart` и `useCartItem` решают это автоматически:

1. На сервере и при первом проходе в браузере `isReady === false`, а хуки отдают пустое состояние (`items: []`, `totalQuantity: 0`, `inCart: false`).
2. Сразу после монтирования в браузере срабатывает `useEffect`, переключая `isReady` в `true` и загружая актуальные данные из `localStorage`.

### Пример кнопки «В корзину» с контролем количества (`useCartItem`)

Хук `useCartItem` подписывается точечно на один `lineId`. Если на странице 40 карточек товаров, клик по одной из них перерисует только эту карточку:

```tsx
// src/components/AddToCartButton.tsx
import { useCartItem } from 'astro-cart/react';
import type { BaseProduct } from 'astro-cart';
import { cart, type SimpleProduct } from '../lib/cart';

interface Props {
  product: BaseProduct & SimpleProduct;
}

export function AddToCartButton({ product }: Props) {
  const { isReady, inCart, quantity, add, increment, decrement } = useCartItem(cart, product);

  // 1. Состояние до завершения гидратации (совпадает с HTML от сервера)
  if (!isReady) {
    return (
      <button type="button" disabled className="btn-cart btn-loading">
        В корзину
      </button>
    );
  }

  // 2. Товара ещё нет в корзине
  if (!inCart) {
    return (
      <button type="button" onClick={() => add(1)} className="btn-cart">
        В корзину — {product.price} ₽
      </button>
    );
  }

  // 3. Товар уже в корзине — показываем степпер количества
  return (
    <div className="cart-stepper">
      <button type="button" onClick={decrement} aria-label="Уменьшить">−</button>
      <span>{quantity} {product.unit ?? 'шт.'}</span>
      <button type="button" onClick={increment} aria-label="Увеличить">+</button>
    </div>
  );
}
```

### Пример бейджа в шапке (`useCart`)

```tsx
// src/components/HeaderCartBadge.tsx
import { useCart } from 'astro-cart/react';
import { cart } from '../lib/cart';

export function HeaderCartBadge() {
  const { isReady, totals } = useCart(cart);

  return (
    <a href="/cart" className="header-cart-link">
      <span>Корзина</span>
      <span className="badge">
        {isReady ? totals.totalQuantity : 0}
      </span>
    </a>
  );
}
```

### Выбор директив гидратации Astro

- **`client:load`** — для шапки сайта (`HeaderCartBadge`) и кнопок на первом экране, которые должны стать интерактивными мгновенно.
- **`client:visible`** — для карточек товаров в длинном каталоге ниже линии сгиба (React загрузится только при прокрутке до карточки).
- **`client:idle`** — для выезжающей боковой корзины (`CartDrawer`), которую пользователь откроет не в первую миллисекунду.

---

## 4. Совместимость с View Transitions

При использовании клиентской маршрутизации Astro (`<ClientRouter />` из `astro:transitions`):

1. Модуль `src/lib/cart.ts` загружается в браузер один раз и сохраняет состояние в памяти при переходах между страницами.
2. Когда пользователь переходит на новую страницу, монтируются новые React-острова, и в них `useState(false)` снова запускает цикл `isReady: false -> true`.
3. Если вы используете `transition:persist` на шапке сайта, остров шапки вообще не размонтируется при навигации и сохраняет состояние мгновенно без повторной гидратации.

---

## 5. Использование без React в нативных скриптах Astro

Точка входа `'astro-cart'` не зависит от React. Если на странице нужен только счётчик в шапке или прогресс-бар до бесплатной доставки, можно подписаться на сторы `$totals` и `$items` в обычном теге `<script>` — это сэкономит ~45 КБ JS-бандла на страницах без других React-компонентов:

```astro
---
// src/components/FreeShippingBar.astro
---

<div id="shipping-progress">
  До бесплатной доставки осталось: <strong id="shipping-left">3000</strong> ₽
</div>

<script>
  import { cart } from '../lib/cart';

  const FREE_SHIPPING_THRESHOLD = 3000;
  const container = document.getElementById('shipping-progress');
  const leftEl = document.getElementById('shipping-left');

  cart.$totals.subscribe((totals) => {
    if (!container || !leftEl) return;

    const remaining = Math.max(0, FREE_SHIPPING_THRESHOLD - totals.totalPrice);
    if (remaining === 0) {
      container.textContent = 'Бесплатная доставка активирована!';
    } else {
      leftEl.textContent = String(remaining);
    }
  });
</script>
```

---

## 6. События жизненного цикла и аналитика

События `add`, `update`, `remove`, `clear` и `change` срабатывают **строго в той вкладке, где пользователь совершил действие**. Фоновая синхронизация через `localStorage` обновляет UI в соседних вкладках, но не вызывает события повторно — благодаря этому цели в аналитике (Яндекс Метрика, GA4) не дублируются.

### Глобальная подписка при создании корзины

```ts
// src/lib/cart.ts
import { createCart } from 'astro-cart';

export const cart = createCart<SimpleProduct>({
  on: {
    add: ({ item, addedQuantity }) => {
      console.log(`Добавлен товар "${item.title}" (${addedQuantity} шт.)`);
    },
    remove: ({ item }) => {
      console.log(`Удалён товар "${item.title}"`);
    },
    clear: ({ previousItems }) => {
      console.log(`Корзина очищена, было позиций: ${previousItems.length}`);
    },
  },
});
```

### Локальная подписка в React-компоненте

Метод `cart.on()` возвращает функцию отписки, которую удобно возвращать напрямую из `useEffect`:

```tsx
import { useEffect, useState } from 'react';
import { cart } from '../lib/cart';

export function CartToast() {
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = cart.on('add', ({ item }) => {
      setMessage(`«${item.title}» добавлен в корзину`);
    });

    return unsubscribe;
  }, []);

  if (!message) return null;

  return (
    <div className="toast" onClick={() => setMessage(null)}>
      {message}
    </div>
  );
}
```

---

## 7. Оформление заказа: Astro Actions и API Routes

> **Правило безопасности:** содержимое `localStorage` хранится в браузере пользователя, поэтому цену товара можно подменить через DevTools. При оформлении заказа передавайте на сервер только идентификаторы (`id`, `lineId`) и количество (`quantity`), а актуальные цены всегда пересчитывайте на сервере по вашей базе данных.

### Способ 1: Через Astro Actions (рекомендуемый)

Astro Actions обеспечивают сквозную типизацию между клиентом и сервером и автоматически валидируют входные данные через Zod-схему.

#### Шаг 1. Опишите серверный экшен (`src/actions/index.ts`)

```ts
import { ActionError, defineAction } from 'astro:actions';
import { z } from 'astro:schema';

// Справочник актуальных цен на сервере (в реальном проекте — запрос в БД или учётную систему)
const SERVER_CATALOG: Record<string, { title: string; price: number }> = {
  'coffee-1': { title: 'Кофе в зёрнах 250 г', price: 890 },
  'mug-1': { title: 'Керамическая кружка', price: 1200 },
};

export const server = {
  createOrder: defineAction({
    input: z.object({
      phone: z.string().min(5, 'Укажите корректный номер телефона'),
      items: z
        .array(
          z.object({
            id: z.string(),
            lineId: z.string(),
            quantity: z.number().int().positive(),
          })
        )
        .min(1, 'Корзина пуста'),
    }),
    handler: async ({ phone, items }) => {
      let verifiedTotal = 0;
      const orderLines = [];

      for (const row of items) {
        const product = SERVER_CATALOG[row.id];
        if (!product) {
          throw new ActionError({
            code: 'BAD_REQUEST',
            message: `Товар ${row.id} не найден или недоступен`,
          });
        }

        verifiedTotal += product.price * row.quantity;
        orderLines.push({
          id: row.id,
          title: product.title,
          price: product.price,
          quantity: row.quantity,
        });
      }

      // Сохранение заказа в БД или передача в CRM / 1С...
      const orderId = Date.now();

      return {
        orderId,
        phone,
        total: verifiedTotal,
        items: orderLines,
      };
    },
  }),
};
```

#### Шаг 2. Вызовите экшен из React-формы (`src/components/CheckoutForm.tsx`)

```tsx
import { useState, type FormEvent } from 'react';
import { actions } from 'astro:actions';
import { useCart } from 'astro-cart/react';
import { cart } from '../lib/cart';

export function CheckoutForm() {
  const { isReady, items, totals, clearCart } = useCart(cart);
  const [phone, setPhone] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (items.length === 0 || isSubmitting) return;

    setIsSubmitting(true);
    try {
      const { data, error } = await actions.createOrder({
        phone,
        items: items.map((item) => ({
          id: item.id,
          lineId: item.lineId,
          quantity: item.quantity,
        })),
      });

      if (error) {
        alert(error.message);
        return;
      }

      clearCart();
      alert(`Заказ №${data.orderId} на сумму ${data.total} ₽ оформлен!`);
    } finally {
      setIsSubmitting(false);
    }
  }

  if (!isReady) return <p>Загрузка формы заказа...</p>;

  return (
    <form onSubmit={handleSubmit}>
      <p>Товаров: {totals.totalQuantity} шт. на сумму {totals.totalPrice} ₽</p>
      <input
        type="tel"
        required
        value={phone}
        onChange={(e) => setPhone(e.target.value)}
        placeholder="+7 (999) 000-00-00"
      />
      <button type="submit" disabled={isSubmitting || items.length === 0}>
        {isSubmitting ? 'Отправка...' : 'Подтвердить заказ'}
      </button>
    </form>
  );
}
```

---

### Способ 2: Через классический API Route (`src/pages/api/order.ts`)

Подходит, если нужен стандартный REST-эндпоинт для внешних интеграций или вебхуков.

#### Серверный обработчик (`src/pages/api/order.ts`)

```ts
import type { APIRoute } from 'astro';

const SERVER_CATALOG: Record<string, { title: string; price: number }> = {
  'coffee-1': { title: 'Кофе в зёрнах 250 г', price: 890 },
  'mug-1': { title: 'Керамическая кружка', price: 1200 },
};

export const POST: APIRoute = async ({ request }) => {
  const body = await request.json();
  const clientItems: Array<{ id: string; quantity: number }> = body.items ?? [];

  if (!Array.isArray(clientItems) || clientItems.length === 0) {
    return new Response(JSON.stringify({ error: 'Корзина пуста' }), { status: 400 });
  }

  let verifiedTotal = 0;
  const orderLines = [];

  for (const row of clientItems) {
    const product = SERVER_CATALOG[row.id];
    const qty = Math.max(1, Math.floor(Number(row.quantity) || 0));

    if (!product || qty <= 0) {
      return new Response(
        JSON.stringify({ error: `Товар ${row.id} недоступен` }),
        { status: 400 }
      );
    }

    verifiedTotal += product.price * qty;
    orderLines.push({
      id: row.id,
      title: product.title,
      price: product.price,
      quantity: qty,
    });
  }

  const orderId = Date.now();

  return new Response(
    JSON.stringify({ orderId, total: verifiedTotal, items: orderLines }),
    { status: 200, headers: { 'Content-Type': 'application/json' } }
  );
};
```

#### Вызов через `fetch` на клиенте

```ts
const response = await fetch('/api/order', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    phone,
    items: items.map((item) => ({
      id: item.id,
      lineId: item.lineId,
      quantity: item.quantity,
    })),
  }),
});

if (response.ok) {
  const result = await response.json();
  clearCart();
}
```

---

## 8. Устойчивость хранилища и работа в WebView

Пакет включает встроенный адаптер отказоустойчивости (`safeStorage`):

1. **Защита от блокировки `localStorage`:** в мобильных WebView (встроенные браузеры мессенджеров) или строгом режиме инкогнито `window.localStorage.setItem()` может выбрасывать `SecurityError` или `QuotaExceededError`. При инициализации `astro-cart` проверяет доступность хранилища и оборачивает операции в `Proxy` с резервным слоем в оперативной памяти. При ошибке записи в браузерное хранилище корзина продолжает работать в рамках текущей сессии без падения интерфейса.
2. **Восстановление состояния при возврате на вкладку:** помимо события `storage`, адаптер отслеживает `visibilitychange` и синхронизирует состояние с хранилищем при возврате пользователя на страницу.
3. **Защита от повреждённого JSON и некорректных чисел:** если содержимое ключа в `localStorage` повреждено, парсер возвращает пустую корзину `{}`. Методы `addItem`, `addItems` и `updateQuantity` автоматически отсекают `NaN`, `Infinity` и отрицательные значения.
4. **Версионирование схемы (`version`):** при изменении структуры пользовательских полей товара достаточно увеличить параметр `version` (например, с `1` до `2`) — корзина начнёт использовать ключ `${storageKey}v2` и автоматически проигнорирует устаревшие данные в браузерах пользователей. 5. **Точность округления копеек:** итоговая сумма `totalPrice` вычисляется с коррекцией `Number.EPSILON` и округлением до двух знаков после запятой (`19.99 * 3 === 59.97`).  ---  ## 9. Полный справочник API  ### Точка входа astro-cart  #### Функция `createCart<TData>(options?)`  Создаёт и возвращает типизированный экземпляр корзины `CartInstance<TData>`.  **Параметры `CreateCartOptions<TData>`:**  \vert{} Параметр \vert{} Тип \vert{} По умолчанию \vert{} Описание \vert{} \vert{} --- \vert{} --- \vert{} --- \vert{} --- \vert{} \vert{} `storageKey` \vert{} `string` \vert{} `'astro-cart:'` \vert{} Базовый ключ хранения данных в `localStorage`. \vert{} \vert{} `version` \vert{} `number` \vert{} `1` \vert{} Версия схемы данных. При `version > 1` к ключу добавляется суффикс `vN`, игнорируя старый кэш. \vert{} \vert{} `getLineId` \vert{} `(item: BaseProduct & TData) => string` \vert{} `(item) => item.id` \vert{} Функция генерации уникального ключа позиции. \vert{} \vert{} `on` \vert{} `Partial<Record<CartEventName, Listener>>` \vert{} `{}` \vert{} Начальные обработчики событий. \vert{}  **Свойства и методы `CartInstance<TData>`:**  \vert{} Член \vert{} Тип / Сигнатура \vert{} Описание \vert{} \vert{} --- \vert{} --- \vert{} --- \vert{} \vert{} `$itemsMap` | `WritableAtom<CartRecord<TData>>` | Реактивный словарь позиций `{ [lineId]: CartItem }`. |
| `$items` \vert{} `ReadableAtom<CartItem<TData>[]>` \vert{} Вычисляемый массив всех позиций в корзине. \vert{} \vert{} `$totals` | `ReadableAtom<CartTotals>` | Вычисляемые итоги (`totalQuantity`, `totalPrice`, `uniqueItemsCount`). |
| `getLineId` | `(product: BaseProduct & TData) => string` | Вычисляет `lineId` для переданного товара. |
| `addItem` | `(input: CartItemInput<TData>) => void` | Добавляет товар (`quantity` по умолчанию `1`) или суммирует количество с существующей позицией, обновляя её цену и метаданные. |
| `addItems` | `(inputs: CartItemInput<TData>[]) => void` | Пакетно добавляет массив товаров за одну запись в `localStorage` и один вызов события `change`. |
| `updateQuantity` | `(lineId: string, quantity: number) => void` | Устанавливает точное количество. При `quantity <= 0` удаляет позицию. |
| `removeItem` | `(lineId: string) => void` | Удаляет позицию по `lineId`. |
| `clearCart` | `() => void` | Полностью очищает корзину. |
| `on` | `<K>(event: K, listener) => () => void` | Подписывает обработчик на событие `K` и возвращает функцию отписки. |

**События `CartEventMap<TData>`:**

| Событие | Структура `payload` | Момент вызова |
| --- | --- | --- |
| `'add'` | `{ item: CartItem<TData>; addedQuantity: number }` | При добавлении товара через `addItem` или для каждой валидной записи в `addItems`. |
| `'update'` | `{ item: CartItem<TData>; previousQuantity: number; quantity: number }` | При изменении количества уже существующей позиции. |
| `'remove'` | `{ item: CartItem<TData> }` | При удалении позиции через `removeItem` или `updateQuantity(id, 0)`. |
| `'clear'` | `{ previousItems: CartItem<TData>[] }` | При очистке непустой корзины через `clearCart()`. |
| `'change'` | `{ items: CartItem<TData>[]; totals: CartTotals }` | После любого изменения состава или количества товаров. |

---

### Точка входа astro-cart/react

#### Хук `useCart(cart)`

Возвращает состояние всей корзины и методы управления ею:

| Поле | Тип | Описание |
| --- | --- | --- |
| `isReady` | `boolean` | `false` при SSR и до первого `useEffect`, `true` после синхронизации с `localStorage`. |
| `items` | `CartItem<TData>[]` | Список позиций (пустой массив, пока `isReady === false`). |
| `totals` | `CartTotals` | Сводные показатели (`totalQuantity`, `totalPrice`, `uniqueItemsCount`). |
| `addItem` | `(input: CartItemInput<TData>) => void` | Добавляет товар в корзину. |
| `addItems` | `(inputs: CartItemInput<TData>[]) => void` | Пакетно добавляет массив товаров в корзину. |
| `updateQuantity` | `(lineId: string, quantity: number) => void` | Изменяет количество позиции. |
| `removeItem` | `(lineId: string) => void` | Удаляет позицию. |
| `clearCart` | `() => void` | Очищает корзину. |

#### Хук `useCartItem(cart, product)`

Подписывается точечно на конкретную позицию товара по его `lineId`:

| Поле | Тип | Описание |
| --- | --- | --- |
| `isReady` | `boolean` | Флаг завершения гидратации на клиенте. |
| `lineId` | `string` | Вычисленный ключ позиции в корзине. |
| `item` | `CartItem<TData>` или `undefined` | Объект позиции из корзины или `undefined`, если товара там нет. |
| `quantity` | `number` | Текущее количество единиц товара (`0`, если товара нет в корзине). |
| `inCart` | `boolean` | `true`, если `quantity > 0`. |
| `add` | `(qty?: number) => void` | Добавляет указанное количество единиц (по умолчанию `1`). |
| `increment` | `() => void` | Увеличивает количество на `1`. |
| `decrement` | `() => void` | Уменьшает количество на `1` (удаляет позицию при достижении `0`). |
| `setQuantity` | `(nextQty: number) => void` | Устанавливает точное количество (добавляет товар, если его ещё не было, или удаляет при `<= 0`). |
| `remove` | `() => void` | Полностью удаляет позицию из корзины. |