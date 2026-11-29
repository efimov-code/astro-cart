// Основная точка входа пакета ('astro-cart') — не зависит от React
export { createCart } from './core/createCart.js';

export type {
  BaseProduct,
  CartEventListener,
  CartEventMap,
  CartEventName,
  CartInstance,
  CartItem,
  CartItemInput,
  CartRecord,
  CartTotals,
  CreateCartOptions,
} from './core/types.js';