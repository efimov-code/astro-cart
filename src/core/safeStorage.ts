import { setPersistentEngine } from '@nanostores/persistent';

// Извлекаем точные типы аргументов движка напрямую из сигнатуры @nanostores/persistent
type PersistentEngineStorage = Parameters<typeof setPersistentEngine>[0];
type PersistentEngineEvents = Parameters<typeof setPersistentEngine>[1];
type PersistentListener = Parameters<PersistentEngineEvents['addEventListener']>[1];

/** Флаг однократной инициализации движка хранения */
let isInitialized = false;

/**
 * Проверяет, доступен ли браузерный localStorage для реальной записи и удаления.
 * В строгих мобильных WebView (встроенные браузеры мессенджеров) или в режиме инкогнито
 * сам объект window.localStorage может существовать, но вызов setItem выбрасывает SecurityError.
 */
function getNativeLocalStorage(): Storage | null {
  if (typeof window === 'undefined') return null;

  try {
    const storage = window.localStorage;
    const probeKey = '__astro_cart_probe__';
    storage.setItem(probeKey, '1');
    storage.removeItem(probeKey);
    return storage;
  } catch {
    return null;
  }
}

/**
 * Создаёт Proxy-хранилище для @nanostores/persistent.
 * Всегда дублирует данные в оперативной памяти (memoryStorage) и перехватывает
 * любые исключения (SecurityError, QuotaExceededError) при обращении к localStorage.
 */
function createSafeStorage(
  nativeStorage: Storage | null,
  memoryStorage: Record<string, string>
): PersistentEngineStorage {
  return new Proxy(memoryStorage, {
    // Чтение значения по ключу
    get(target, prop) {
      if (typeof prop !== 'string') {
        return Reflect.get(target, prop);
      }

      // Приоритет отдаём кэшу в памяти (актуально при переполнении квоты localStorage)
      if (prop in target) {
        return target[prop];
      }

      if (nativeStorage) {
        try {
          const value = nativeStorage.getItem(prop);
          if (value !== null) {
            target[prop] = value;
            return value;
          }
        } catch {
          return undefined;
        }
      }

      return undefined;
    },

    // Запись значения по ключу
    set(target, prop, value) {
      if (typeof prop !== 'string') {
        return Reflect.set(target, prop, value);
      }

      const serialized = String(value);
      // Всегда обновляем состояние в оперативной памяти
      target[prop] = serialized;

      if (nativeStorage) {
        try {
          nativeStorage.setItem(prop, serialized);
        } catch {
          // Подавляем ошибки записи: корзина продолжит работу в оперативной памяти
        }
      }

      return true;
    },

    // Удаление ключа (например, при очистке стора)
    deleteProperty(target, prop) {
      if (typeof prop === 'string') {
        delete target[prop];

        if (nativeStorage) {
          try {
            nativeStorage.removeItem(prop);
          } catch {
            // Игнорируем ошибки при удалении ключа
          }
        }
      }

      return true;
    },

    // Проверка наличия ключа (оператор `key in storage`)
    has(target, prop) {
      if (typeof prop !== 'string') {
        return Reflect.has(target, prop);
      }

      if (prop in target) return true;

      if (nativeStorage) {
        try {
          return nativeStorage.getItem(prop) !== null;
        } catch {
          return false;
        }
      }

      return false;
    },
  });
}

/**
 * Создаёт адаптер браузерных событий для межвкладочной синхронизации
 * и восстановления состояния при возврате пользователя на фоновую вкладку.
 */
function createSafeEvents(
  nativeStorage: Storage | null,
  memoryStorage: Record<string, string>
): PersistentEngineEvents {
  // На сервере (SSR) или при заблокированном localStorage возвращаем безопасные заглушки
  if (!nativeStorage || typeof window === 'undefined') {
    return {
      addEventListener() {},
      removeEventListener() {},
    };
  }

  // Реестр активных подписок для корректной отписки в removeEventListener
  const activeListeners = new Map<
    PersistentListener,
    { onStorage: (e: StorageEvent) => void; onVisibility: () => void }
  >();

  return {
    addEventListener(key, callback, restore) {
      // Синхронизация при изменении localStorage в соседней вкладке браузера
      const onStorage = (e: StorageEvent) => {
        if (e.storageArea !== nativeStorage) return;
        // e.key === null означает вызов localStorage.clear() в другой вкладке
        if (e.key !== key && e.key !== null) return;

        // Если ключ удалён или хранилище очищено — сбрасываем кэш и вызываем restore()
        if (e.newValue === null) {
          delete memoryStorage[key];
          restore();
          return;
        }

        memoryStorage[key] = e.newValue;
        callback({ key, newValue: e.newValue });
      };

      // Синхронизация при возврате на вкладку (актуально для мобильных браузеров)
      const onVisibility = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
          restore();
        }
      };

      activeListeners.set(callback, { onStorage, onVisibility });
      window.addEventListener('storage', onStorage);

      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', onVisibility);
      }
    },

    removeEventListener(_key, callback) {
      const entry = activeListeners.get(callback);
      if (!entry) return;

      window.removeEventListener('storage', entry.onStorage);

      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', entry.onVisibility);
      }

      activeListeners.delete(callback);
    },
  };
}

/**
 * Инициализирует отказоустойчивый движок хранения один раз за жизненный цикл приложения.
 */
export function initSafeStorageEngine(): void {
  if (isInitialized) return;
  isInitialized = true;

  const nativeStorage = getNativeLocalStorage();
  const memoryStorage: Record<string, string> = {};

  setPersistentEngine(
    createSafeStorage(nativeStorage, memoryStorage),
    createSafeEvents(nativeStorage, memoryStorage)
  );
}