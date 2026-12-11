/// <reference types="vitest" />
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { temaEscuroPlugin } from './temaEscuro.mjs';

export default defineConfig({
  plugins: [temaEscuroPlugin(fileURLToPath(new URL('.', import.meta.url))), react()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  server: { port: 5173 },
  build: { sourcemap: false, target: ['es2020', 'safari14', 'chrome87', 'firefox78', 'edge88'] },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
