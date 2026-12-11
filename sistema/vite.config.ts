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
  build: {
    sourcemap: false,
    target: ['es2020', 'safari14', 'chrome87', 'firefox78', 'edge88'],
    rollupOptions: {
      output: {
        // Bibliotecas em arquivos separados: mudam pouco, então celulares e tablets guardam e
        // não baixam de novo a cada atualização do sistema (só o código do app, bem menor).
        manualChunks(id) {
          if (!id.includes('node_modules')) return undefined;
          if (/node_modules[\\/](react|react-dom|scheduler|react-router|react-router-dom|@remix-run)[\\/]/.test(id)) return 'lib-react';
          if (/node_modules[\\/]@supabase[\\/]/.test(id)) return 'lib-supabase';
          if (/node_modules[\\/]@tanstack[\\/]/.test(id)) return 'lib-query';
          if (/node_modules[\\/]lucide-react[\\/]/.test(id)) return 'lib-icones';
          return undefined;
        },
      },
    },
  },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
