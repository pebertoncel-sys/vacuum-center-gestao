// Busca rápida: Ctrl+K (ou ⌘K) no computador, ou o botão "Buscar" do topo, abre uma caixa para ir
// direto a qualquer tela ou ação, só com o teclado.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { CornerDownLeft, Search } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { visibleNav } from '@/lib/navigation';
import { ICONS } from './icons';

interface Opcao { id: string; titulo: string; grupo: string; icone: keyof typeof ICONS; ir: string }

const ACOES: { titulo: string; ir: string; icone: keyof typeof ICONS; precisa: string }[] = [
  { titulo: 'Nova tarefa', ir: '/tarefas?nova=1', icone: 'tasks', precisa: 'tasks.read' },
  { titulo: 'Nova conversa', ir: '/mensagens?nova=1', icone: 'chat', precisa: 'messages.use' },
  { titulo: 'Novo relatório de trabalho', ir: '/relatorios-trabalho?novo=1', icone: 'clipboard', precisa: 'work_reports.create' },
];

const norm = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

export function useAtalhoBusca(abrir: () => void) {
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); abrir(); }
    };
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, [abrir]);
}

export function BuscaRapida({ onClose }: { onClose: () => void }) {
  const { access } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(0);
  const lista = useRef<HTMLUListElement>(null);
  const todas = useMemo<Opcao[]>(() => {
    const perms = new Set(access?.permissions ?? []);
    const telas = visibleNav(access?.permissions ?? []).flatMap((s) => s.items.map((i) => ({ id: i.path, titulo: i.label, grupo: s.title, icone: i.icon, ir: i.path })));
    const acoes = ACOES.filter((a) => perms.has(a.precisa as never)).map((a) => ({ id: a.ir, titulo: a.titulo, grupo: 'Ações', icone: a.icone, ir: a.ir }));
    return [...acoes, ...telas, { id: '/perfil', titulo: 'Meu perfil', grupo: 'Conta', icone: 'users', ir: '/perfil' }, { id: '/notificacoes', titulo: 'Notificações', grupo: 'Conta', icone: 'alert', ir: '/notificacoes' }];
  }, [access]);
  const achadas = norm(q) ? todas.filter((o) => norm(o.titulo + ' ' + o.grupo).includes(norm(q))) : todas;
  useEffect(() => setSel(0), [q]);
  useEffect(() => { lista.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [sel]);
  const ir = (o?: Opcao) => { if (!o) return; navigate(o.ir); onClose(); };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-steel-950/40 p-4 pt-[12vh] backdrop-blur-[2px]" onMouseDown={onClose} role="presentation">
      <div role="dialog" aria-modal="true" aria-label="Busca rápida" onMouseDown={(e) => e.stopPropagation()}
        className="busca-rapida w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center gap-3 border-b border-steel-100 px-4">
          <Search className="h-5 w-5 shrink-0 text-steel-400" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Ir para… (tela ou ação)" aria-label="Buscar tela ou ação"
            className="h-14 min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-steel-400"
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setSel((s) => Math.min(s + 1, achadas.length - 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setSel((s) => Math.max(s - 1, 0)); }
              else if (e.key === 'Enter') { e.preventDefault(); ir(achadas[sel]); }
              else if (e.key === 'Escape') onClose();
            }} />
          <kbd className="hidden rounded border border-steel-200 px-1.5 py-0.5 text-[11px] text-steel-500 sm:block">Esc</kbd>
        </div>
        <ul ref={lista} role="listbox" className="max-h-[50vh] overflow-y-auto p-2">
          {!achadas.length && <li className="px-3 py-6 text-center text-sm text-steel-500">Nada encontrado.</li>}
          {achadas.map((o, i) => {
            const Icon = ICONS[o.icone];
            return (
              <li key={o.id + o.grupo} role="option" aria-selected={i === sel}>
                <button type="button" onMouseEnter={() => setSel(i)} onClick={() => ir(o)}
                  className={clsx('flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm', i === sel ? 'bg-heat-50 text-heat-800' : 'text-steel-700')}>
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="min-w-0 flex-1 truncate font-medium">{o.titulo}</span>
                  <span className="text-xs text-steel-400">{o.grupo}</span>
                  {i === sel && <CornerDownLeft className="h-3.5 w-3.5 text-steel-400" />}
                </button>
              </li>
            );
          })}
        </ul>
        <p className="hidden border-t border-steel-100 px-4 py-2 text-[11px] text-steel-400 sm:block">↑ ↓ para escolher · Enter para abrir · Ctrl+K abre esta busca de qualquer tela</p>
      </div>
    </div>
  );
}
