// Avisos claros, na hora em que chegam:
// - com o app aberto: uma faixa desce do topo com o tipo (ex.: "Mensagens"), quem mandou e o texto;
// - com o app em segundo plano: notificação do celular/computador com o mesmo conteúdo.
import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Bell, ClipboardCheck, MessageCircle, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';

interface Aviso { id: string; title: string; message: string; category: string; link: string | null; created_at: string }

const ROTULO: Record<string, string> = { MENSAGEM: 'Mensagens', ESTOQUE: 'Estoque', REQUISICAO: 'Requisições', PRODUCAO: 'Produção', FINANCEIRO: 'Financeiro', ADMIN: 'Administração', GERAL: 'Avisos' };
const rotulo = (a: Aviso) => ROTULO[a.category] ?? 'Avisos';
const Icone = ({ c }: { c: string }) => {
  const I = c === 'MENSAGEM' ? MessageCircle : c === 'REQUISICAO' ? ClipboardCheck : c === 'ESTOQUE' ? AlertTriangle : Bell;
  return <I className="h-5 w-5" />;
};

function avisarSistema(a: Aviso) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  // Mensagem: "Mensagens" no título e "Ana: bom dia" no texto. Outros: o próprio título + texto.
  const titulo = a.category === 'MENSAGEM' ? 'Mensagens' : `${rotulo(a)} · ${a.title}`;
  const corpo = a.message;
  const opts = { body: corpo, icon: '/icons/icon-192.png', badge: '/icons/icon-192.png', tag: a.link ?? a.id, renotify: true, data: { url: a.link ?? '/notificacoes' } } as NotificationOptions;
  navigator.serviceWorker?.getRegistration()
    .then((reg) => { if (reg) return reg.showNotification(titulo, opts); new Notification(titulo, opts); })
    .catch(() => { try { new Notification(titulo, opts); } catch { /* sem suporte */ } });
}

export function AvisoAoVivo() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const local = useLocation();
  const [faixa, setFaixa] = useState<Aviso | null>(null);
  const desde = useRef<string | null>(null);
  const timer = useRef<number>();
  const rota = useRef(local.pathname + local.search); rota.current = local.pathname + local.search;

  useEffect(() => {
    let vivo = true;
    const checar = async () => {
      // Primeira vez: só marca a partir de quando olhar (não mostra avisos antigos)
      if (desde.current === null) {
        const { data } = await supabase.from('notifications').select('created_at').order('created_at', { ascending: false }).limit(1);
        desde.current = data?.[0]?.created_at ?? new Date(0).toISOString();
        return;
      }
      const { data, error } = await supabase.from('notifications')
        .select('id, title, message, category, link, created_at')
        .is('read_at', null).gt('created_at', desde.current)
        .order('created_at', { ascending: true }).limit(5);
      if (!vivo || error || !data?.length) return;
      desde.current = data[data.length - 1].created_at;
      void qc.invalidateQueries({ queryKey: ['notifications'] });
      void qc.invalidateQueries({ queryKey: ['conversas'] });
      const novos = data as Aviso[];
      if (document.visibilityState !== 'visible') { novos.forEach(avisarSistema); return; }
      // Com o app aberto: não avisa da conversa que a pessoa já está lendo
      const mostrar = novos.filter((a) => !(a.link && rota.current === a.link)).pop();
      if (mostrar) {
        setFaixa(mostrar);
        navigator.vibrate?.(30);
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setFaixa(null), 6000);
      }
    };
    void checar();
    const t = window.setInterval(() => void checar(), 8000);
    return () => { vivo = false; window.clearInterval(t); window.clearTimeout(timer.current); };
  }, [qc]);

  if (!faixa) return null;
  return (
    <div className="aviso-ao-vivo fixed inset-x-0 top-0 z-[70] flex justify-center px-3" style={{ paddingTop: 'calc(env(safe-area-inset-top) + 8px)' }}>
      <div role="status" className="flex w-full max-w-md items-start gap-3 rounded-2xl bg-white p-3 shadow-2xl ring-1 ring-steel-900/5">
        <button type="button" className="flex min-w-0 flex-1 items-start gap-3 text-left"
          onClick={() => { setFaixa(null); navigate(faixa.link ?? '/notificacoes'); }}>
          <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${faixa.category === 'MENSAGEM' ? 'bg-heat-500 text-white' : 'bg-steel-100 text-steel-700'}`}><Icone c={faixa.category} /></span>
          <span className="min-w-0 flex-1">
            <span className="flex items-baseline gap-2">
              <span className="text-sm font-semibold text-steel-900">{rotulo(faixa)}</span>
              <span className="text-[11px] text-steel-400">agora</span>
            </span>
            {faixa.category !== 'MENSAGEM' && <span className="block truncate text-sm font-medium text-steel-800">{faixa.title}</span>}
            <span className="line-clamp-2 block break-words text-sm text-steel-600">{faixa.message}</span>
          </span>
        </button>
        <button type="button" onClick={() => setFaixa(null)} aria-label="Fechar aviso" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-steel-400 hover:bg-steel-100">
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
