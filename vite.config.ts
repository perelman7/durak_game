/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  test: {
    include: ['tests/**/*.test.{ts,tsx}'],
    environment: 'node',
    // Node ≥ 22 подставляет свой пустой localStorage поверх jsdom — отключаем.
    execArgv: ['--no-experimental-webstorage'],
  },
});
