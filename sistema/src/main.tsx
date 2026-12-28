import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import App from './App';
import { AuthProvider } from './auth/AuthProvider';
import { ToastProvider } from './components/ui/Toast';
import { ConfirmarProvider } from './components/ui/Confirmar';
import './index.css';
import './tema-escuro.css';
import { iniciarTelaCheiaAutomatica } from '@/lib/telaCheia';
import { iniciarRecuperacao } from '@/lib/recuperacao';
import { Tranca } from '@/components/layout/Tranca';
import { ErroGeral } from '@/components/layout/ErroGeral';

iniciarRecuperacao();

const queryClient = new QueryClient({
  defaultOptions: {
    // Sem internet a biblioteca pausava tudo (o botão ficava girando). Quem cuida de estar sem conexão é o lib/offline.ts.
    mutations: { networkMode: 'always' },
    queries: {
      networkMode: 'always',
      staleTime: 30_000,
      retry: (count, error) => count < 2 && !(error instanceof Error && error.message.includes('permissão')),
      // Ao voltar para o app, atualiza em segundo plano o que estiver velho (sem piscar a tela)
      refetchOnWindowFocus: true,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErroGeral>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ToastProvider>
          <ConfirmarProvider>
          <AuthProvider>
            <Tranca><App /></Tranca>
          </AuthProvider>
          </ConfirmarProvider>
        </ToastProvider>
      </BrowserRouter>
    </QueryClientProvider>
    </ErroGeral>
  </StrictMode>,
);

// App instalável e abrindo sem internet (só em endereço seguro: https ou localhost).
iniciarTelaCheiaAutomatica();

if ('serviceWorker' in navigator && window.isSecureContext && import.meta.env.PROD) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
