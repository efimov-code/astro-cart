import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Эмулируем браузерное окружение для работы localStorage и событий storage
    environment: 'happy-dom',
  },
});
