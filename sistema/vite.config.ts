/// <reference types="vitest" />
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath, URL } from 'node:url';
import { readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { temaEscuroPlugin } from './temaEscuro.mjs';

/** Lista de todos os arquivos da versão: o celular guarda todos para abrir sem conexão (public/sw.js). */
function listaOffline(): Plugin {
  let saida = '';
  return {
    name: 'lista-offline', apply: 'build',
    configResolved(c) { saida = resolve(c.root, c.build.outDir); },
    closeBundle() {
      const ver = (d: string): string[] => readdirSync(join(saida, d), { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? ver(`${d}/${f.name}`) : [`${d}/${f.name}`]));
      const lista = ver('').filter((f) => !/^\/(index\.html|sw\.js|lista-offline\.json)$|\.md$/.test(f)).sort();
      writeFileSync(join(saida, 'lista-offline.json'), JSON.stringify(lista));
    },
  };
}

export default defineConfig({
  plugins: [temaEscuroPlugin(fileURLToPath(new URL('.', import.meta.url))), react(), listaOffline()],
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
