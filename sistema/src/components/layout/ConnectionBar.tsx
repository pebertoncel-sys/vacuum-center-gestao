import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { BellRing, CloudOff, Download, RefreshCw, Share, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { descartarFalha, enviarFila, filaFalhas, filaPendente } from '@/lib/offline';
import { useUnreadCount } from '@/lib/notifications';
import { useToast } from '@/components/ui/Toast';

interface BeforeInstallPromptEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

const instalado = () => window.matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true;
const ehIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const lembrar = (k: string) => { try { return localStorage.getItem(k) === '1'; } catch { return false; } };
const guardar = (k: string) => { try { localStorage.setItem(k, '1'); } catch { /* ok */ } };

/** Avisos do app: sem internet, lançamentos na fila, instalar no aparelho e avisos no celular. */
export function ConnectionBar() {
  const qc = useQueryClient();
  const toast = useToast();
  const [online, setOnline] = useState(navigator.onLine);
  const [doCache, setDoCache] = useState(false);
  const [, setVersao] = useState(0);
  const [instalar, setInstalar] = useState<BeforeInstallPromptEvent | null>(null);
  const [dicaIOS, setDicaIOS] = useState(() => ehIOS() && !instalado() && !lembrar('vc-dica-ios'));
  const [podeAvisar, setPodeAvisar] = useState(() => 'Notification' in window && Notification.permission === 'default' && instalado() && !lembrar('vc-dica-avisos'));

  const pend = filaPendente();
  const falhas = filaFalhas();

  async function enviar() {
    const r = await enviarFila(async () => (await supabase.auth.getSession()).data.session?.access_token ?? null);
    if (r.enviados) toast.success(`${r.enviados} ${r.enviados === 1 ? 'lançamento feito sem internet foi enviado' : 'lançamentos feitos sem internet foram enviados'}.`);
    if (r.falhas) toast.error(`${r.falhas} ${r.falhas === 1 ? 'lançamento não foi aceito' : 'lançamentos não foram aceitos'} pelo servidor. Veja o aviso no topo.`);
    if (r.enviados || r.falhas) void qc.invalidateQueries();
  }

  useEffect(() => {
    const on = () => { setOnline(true); setDoCache(false); void enviar(); };
    const off = () => setOnline(false);
    const cache = () => setDoCache(true);
    const fila = () => setVersao((n) => n + 1);
    const pedir = (e: Event) => { e.preventDefault(); setInstalar(e as BeforeInstallPromptEvent); };
    window.addEventListener('online', on); window.addEventListener('offline', off);
    window.addEventListener('vc-sem-conexao', cache); window.addEventListener('vc-fila', fila);
    window.addEventListener('beforeinstallprompt', pedir);
    const t = window.setInterval(() => { if (navigator.onLine && filaPendente().length) void enviar(); }, 20_000);
    if (navigator.onLine) void enviar();
    return () => {
      window.removeEventListener('online', on); window.removeEventListener('offline', off);
      window.removeEventListener('vc-sem-conexao', cache); window.removeEventListener('vc-fila', fila);
      window.removeEventListener('beforeinstallprompt', pedir); window.clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Aviso no celular quando chega notificação nova (com o app instalado e permissão dada).
  const unread = useUnreadCount();
  const anterior = useRef<number | null>(null);
  useEffect(() => {
    const n = unread.data;
    if (n === undefined) return;
    if (anterior.current !== null && n > anterior.current && 'Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
      const titulo = 'Vacuum Center';
      const corpo = n - anterior.current === 1 ? 'Você tem uma notificação nova.' : `Você tem ${n - anterior.current} notificações novas.`;
      navigator.serviceWorker?.getRegistration().then((reg) => reg?.showNotification(titulo, { body: corpo, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: 'vc-notificacoes', data: { url: '/notificacoes' } }))
        .catch(() => { try { new Notification(titulo, { body: corpo, icon: '/icons/icon-192.png' }); } catch { /* sem suporte */ } });
    }
    anterior.current = n;
  }, [unread.data]);

  const faixas: JSX.Element[] = [];
  if (!online || doCache) {
    faixas.push(
      <div key="off" className="flex items-start gap-2 bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
        <CloudOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
        <span><b>Sem conexão.</b> Mostrando os dados salvos neste aparelho. O que você lançar fica guardado e é enviado sozinho quando a conexão voltar.</span>
      </div>,
    );
  }
  if (pend.length) {
    faixas.push(
      <div key="fila" className="flex items-center gap-2 bg-sky-50 px-4 py-2.5 text-sm text-sky-900">
        <RefreshCw className="h-4 w-4 shrink-0" aria-hidden />
        <span className="flex-1">{pend.length} {pend.length === 1 ? 'lançamento aguardando' : 'lançamentos aguardando'} conexão: {pend.slice(0, 3).map((p) => p.descricao).join(', ')}{pend.length > 3 ? '…' : ''}</span>
        {online && <button type="button" className="font-semibold underline" onClick={() => void enviar()}>Enviar agora</button>}
      </div>,
    );
  }
  falhas.forEach((f) => faixas.push(
    <div key={f.id} className="flex items-start gap-2 bg-red-50 px-4 py-2.5 text-sm text-red-900">
      <span className="flex-1"><b>Não enviado:</b> {f.descricao} ({new Date(f.em).toLocaleString('pt-BR')}). Motivo: {f.erro}. Lance de novo se ainda precisar.</span>
      <button type="button" aria-label="Dispensar aviso" className="p-1" onClick={() => descartarFalha(f.id)}><X className="h-4 w-4" /></button>
    </div>,
  ));
  if (instalar && !instalado()) {
    faixas.push(
      <div key="inst" className="flex items-center gap-2 bg-steel-900 px-4 py-2.5 text-sm text-white">
        <Download className="h-4 w-4 shrink-0" aria-hidden />
        <span className="flex-1">Instale o Vacuum Center neste aparelho: abre em tela cheia, com ícone próprio.</span>
        <button type="button" className="rounded-lg bg-white px-3 py-1.5 font-semibold text-steel-900"
          onClick={async () => { await instalar.prompt(); await instalar.userChoice; setInstalar(null); }}>Instalar</button>
        <button type="button" aria-label="Agora não" className="p-1" onClick={() => setInstalar(null)}><X className="h-4 w-4" /></button>
      </div>,
    );
  }
  if (dicaIOS) {
    faixas.push(
      <div key="ios" className="flex items-center gap-2 bg-steel-900 px-4 py-2.5 text-sm text-white">
        <Share className="h-4 w-4 shrink-0" aria-hidden />
        <span className="flex-1">Para instalar no iPhone/iPad: toque em <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>.</span>
        <button type="button" aria-label="Fechar dica" className="p-1" onClick={() => { guardar('vc-dica-ios'); setDicaIOS(false); }}><X className="h-4 w-4" /></button>
      </div>,
    );
  }
  if (podeAvisar) {
    faixas.push(
      <div key="avisos" className="flex items-center gap-2 bg-steel-900 px-4 py-2.5 text-sm text-white">
        <BellRing className="h-4 w-4 shrink-0" aria-hidden />
        <span className="flex-1">Quer receber avisos do sistema neste aparelho?</span>
        <button type="button" className="rounded-lg bg-white px-3 py-1.5 font-semibold text-steel-900"
          onClick={async () => { await Notification.requestPermission(); guardar('vc-dica-avisos'); setPodeAvisar(false); }}>Ativar</button>
        <button type="button" aria-label="Agora não" className="p-1" onClick={() => { guardar('vc-dica-avisos'); setPodeAvisar(false); }}><X className="h-4 w-4" /></button>
      </div>,
    );
  }
  if (!faixas.length) return null;
  return <div className="sticky top-[57px] z-10 divide-y divide-black/5 lg:top-[76px] lg:ml-64" role="status">{faixas}</div>;
}
