import type { createCart } from './createCart.js';

/**
 * Минимальный контракт товара, необходимый ядру корзины.
 * Все остальные поля (название, фото, артикул, размер и т.д.)
 * передаются пользователем через дженерик TData.
 */
export interface BaseProduct {
  /** Уникальный идентификатор товара в каталоге */
  id: string;
  /** Цена за единицу товара */
  price: number;
}

/**
 * Позиция, хранящаяся внутри корзины.
 * Объединяет базовые поля товара, пользовательские поля TData
 * и служебные поля строки корзины (lineId и quantity).
 */
export type CartItem<TData extends object = Record<string, unknown>> =
  BaseProduct &
    TData & {
      /** Уникальный ключ позиции в словаре корзины (позволяет разделять вариации) */
      lineId: string;
      /** Количество единиц данной позиции */
      quantity: number;
    };

/**
 * Входные данные при добавлении товара в корзину.
 * Поле quantity необязательно и по умолчанию равно 1.
 */
export type CartItemInput<TData extends object = Record<string, unknown>> =
  BaseProduct &
    TData & {
      quantity?: number;
    };

/**
 * Внутренний формат хранения корзины: словарь { [lineId]: CartItem }.
 * Обеспечивает поиск, обновление и удаление позиции за константное время O(1).
 */
export type CartRecord<TData extends object = Record<string, unknown>> =
  Record<string, CartItem<TData>>;

/**
 * Сводные расчётные показатели корзины.
 */
export interface CartTotals {
  /** Общее количество всех единиц товара в корзине */
  totalQuantity: number;
  /** Итоговая стоимость всех позиций (округлённая до 2 знаков) */
  totalPrice: number;
  /** Количество уникальных строк (позиций) в корзине */
  uniqueItemsCount: number;
}

/**
 * Карта событий жизненного цикла корзины и структура их данных (payload).
 */
export interface CartEventMap<TData extends object = Record<string, unknown>> {
  /** Вызывается при добавлении товара через addItem / addItems */
  add: { item: CartItem<TData>; addedQuantity: number };
  /** Вызывается при изменении количества уже существующей позиции */
  update: { item: CartItem<TData>; previousQuantity: number; quantity: number };
  /** Вызывается при удалении позиции из корзины */
  remove: { item: CartItem<TData> };
  /** Вызывается при полной очистке непустой корзины */
  clear: { previousItems: CartItem<TData>[] };
  /** Вызывается после любого изменения состава или количества товаров */
  change: { items: CartItem<TData>[]; totals: CartTotals };
}

/** Объединение имён всех поддерживаемых событий */
export type CartEventName = keyof CartEventMap;

/** Типизированный коллбэк-обработчик для конкретного события K */
export type CartEventListener<
  TData extends object,
  K extends CartEventName,
> = (payload: CartEventMap<TData>[K]) => void;

/**
 * Настройки фабрики createCart.
 */
export interface CreateCartOptions<
  TData extends object = Record<string, unknown>,
> {
  /** Ключ для сохранения данных в localStorage (по умолчанию 'astro-cart:') */
  storageKey?: string;
  /**
   * Версия схемы данных в localStorage (по умолчанию 1).
   * При увеличении версии старые несовместимые данные автоматически игнорируются.
   */
  version?: number;
  /**
   * Функция генерации уникального ключа позиции.
   * По умолчанию возвращает item.id. Переопределяется для товаров с вариациями (размер, цвет).
   */
  getLineId?: (item: BaseProduct & TData) => string;
  /** Начальные слушатели событий корзины */
  on?: {
    [K in CartEventName]?: CartEventListener<TData, K>;
  };
}

/**
 * Тип готового экземпляра корзины, автоматически выводимый из возвращаемого значения createCart.
 */
export type CartInstance<
  TData extends object = Record<string, unknown>,
> = ReturnType<typeof createCart<TData>>;