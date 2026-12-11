// Busca rápida: Ctrl+K (ou ⌘K) no computador, ou o botão "Buscar" do topo, abre uma caixa para ir
// direto a qualquer tela ou ação, ou achar um cliente, pedido, OP, material, molde ou pessoa.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { useQuery } from '@tanstack/react-query';
import { CornerDownLeft, Loader2, Search } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useStaff } from '@/lib/pickers';
import { useAuth } from '@/auth/AuthProvider';
import { visibleNav } from '@/lib/navigation';
import { ICONS } from './icons';

interface Opcao { id: string; titulo: string; grupo: string; icone: keyof typeof ICONS; ir: string }

const ACOES: { titulo: string; ir: string; icone: keyof typeof ICONS; precisa: string }[] = [
  { titulo: 'Bater ponto', ir: '/funcionarios/ponto?ler=1', icone: 'clock', precisa: 'timeclock.punch' },
  { titulo: 'Nova tarefa', ir: '/tarefas?nova=1', icone: 'tasks', precisa: 'tasks.read' },
  { titulo: 'Nova conversa', ir: '/mensagens?nova=1', icone: 'chat', precisa: 'messages.use' },
  { titulo: 'Novo relatório de trabalho', ir: '/relatorios-trabalho?novo=1', icone: 'clipboard', precisa: 'work_reports.create' },
];

const norm = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

/** Procura também nos cadastros (clientes, pedidos, OPs, materiais, moldes e pessoas) que a pessoa pode ver. */
function useRegistros(q: string, pode: (path: string) => boolean) {
  const [termo, setTermo] = useState('');
  useEffect(() => { const t = setTimeout(() => setTermo(q.trim()), 250); return () => clearTimeout(t); }, [q]);
  const limpo = termo.replace(/[%_,()*\\"']/g, ' ').trim();
  const staff = useStaff(pode('/funcionarios'));
  const busca = useQuery({
    queryKey: ['busca-rapida', limpo],
    enabled: limpo.length >= 2,
    staleTime: 30_000,
    queryFn: async () => {
      const like = `%${limpo}%`;
      const ok = <T,>(r: { data: T[] | null; error: unknown }) => (r.error ? [] : r.data ?? []);
      const [cli, ped, ops, mat, mol] = await Promise.all([
        pode('/clientes') ? supabase.from('customers').select('id, name, city').or(`name.ilike.${like},trade_name.ilike.${like}`).limit(4) : null,
        pode('/pedidos') ? supabase.from('sales_orders').select('id, code, customers(name)').ilike('code', like).limit(4) : null,
        pode('/producao') ? supabase.from('production_orders').select('id, code, title').or(`code.ilike.${like},title.ilike.${like}`).limit(4) : null,
        pode('/estoque/materiais') ? supabase.from('materials').select('id, sku, name').or(`sku.ilike.${like},name.ilike.${like}`).limit(4) : null,
        pode('/estoque/ferramental') ? supabase.from('tooling').select('id, code, description').or(`code.ilike.${like},description.ilike.${like}`).limit(4) : null,
      ]);
      const r: Opcao[] = [];
      for (const c of cli ? ok(cli) as { id: string; name: string }[] : []) r.push({ id: 'c' + c.id, titulo: c.name, grupo: 'Cliente', icone: 'building', ir: `/clientes?busca=${encodeURIComponent(c.name)}` });
      for (const o of ped ? ok(ped) as unknown as { id: string; code: string; customers: { name: string } | null }[] : []) r.push({ id: 'p' + o.id, titulo: `${o.code}${o.customers ? ' · ' + o.customers.name : ''}`, grupo: 'Pedido', icone: 'cart', ir: `/pedidos/${o.id}` });
      for (const o of ops ? ok(ops) as { id: string; code: string; title: string }[] : []) r.push({ id: 'o' + o.id, titulo: `${o.code} · ${o.title}`, grupo: 'OP', icone: 'factory', ir: `/producao/ordens/${o.id}` });
      for (const m of mat ? ok(mat) as { id: string; sku: string; name: string }[] : []) r.push({ id: 'm' + m.id, titulo: `${m.sku} · ${m.name}`, grupo: 'Material', icone: 'boxes', ir: `/estoque/materiais?busca=${encodeURIComponent(m.sku)}` });
      for (const t of mol ? ok(mol) as { id: string; code: string; description: string }[] : []) r.push({ id: 't' + t.id, titulo: `${t.code} · ${t.description}`, grupo: 'Molde', icone: 'package', ir: `/estoque/ferramental?busca=${encodeURIComponent(t.code)}` });
      return r;
    },
  });
  const pessoas: Opcao[] = limpo.length >= 2
    ? (staff.data ?? []).filter((p) => norm(p.full_name).includes(norm(limpo))).slice(0, 4)
        .map((p) => ({ id: 'f' + p.id, titulo: p.full_name, grupo: 'Pessoa', icone: 'users', ir: `/funcionarios?busca=${encodeURIComponent(p.full_name)}` }))
    : [];
  return { itens: [...(busca.data ?? []), ...pessoas], carregando: limpo.length >= 2 && busca.isFetching, esperando: q.trim() !== termo };
}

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
    const telas = visibleNav(access?.permissions ?? [], access?.profile?.role).flatMap((s) => s.items.map((i) => ({ id: i.path, titulo: i.label, grupo: s.title, icone: i.icon, ir: i.path })));
    const acoes = ACOES.filter((a) => perms.has(a.precisa as never)).map((a) => ({ id: a.ir, titulo: a.titulo, grupo: 'Ações', icone: a.icone, ir: a.ir }));
    return [...acoes, ...telas, { id: '/perfil', titulo: 'Meu perfil', grupo: 'Conta', icone: 'users', ir: '/perfil' }, { id: '/notificacoes', titulo: 'Notificações', grupo: 'Conta', icone: 'alert', ir: '/notificacoes' }];
  }, [access]);
  const caminhos = useMemo(() => new Set(todas.map((o) => o.ir)), [todas]);
  const registros = useRegistros(q, (p) => caminhos.has(p));
  const telas = norm(q) ? todas.filter((o) => norm(o.titulo + ' ' + o.grupo).includes(norm(q))) : todas;
  const achadas = [...telas, ...registros.itens];
  const procurando = registros.carregando || (registros.esperando && q.trim().length >= 2);
  useEffect(() => setSel(0), [q]);
  useEffect(() => { lista.current?.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest' }); }, [sel]);
  const ir = (o?: Opcao) => { if (!o) return; navigate(o.ir); onClose(); };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-steel-950/40 p-4 pt-[12vh] backdrop-blur-[2px]" onMouseDown={onClose} role="presentation">
      <div role="dialog" aria-modal="true" aria-label="Busca rápida" onMouseDown={(e) => e.stopPropagation()}
        className="busca-rapida w-full max-w-lg overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className="flex items-center gap-3 border-b border-steel-100 px-4">
          <Search className="h-5 w-5 shrink-0 text-steel-400" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar tela, cliente, pedido, OP, material…" aria-label="Buscar tela, ação ou cadastro"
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
          {!achadas.length && !procurando && <li className="px-3 py-6 text-center text-sm text-steel-500">Nada encontrado.</li>}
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
          {procurando && <li className="flex items-center justify-center gap-2 px-3 py-3 text-xs text-steel-500"><Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />Procurando nos cadastros…</li>}
        </ul>
        <p className="hidden border-t border-steel-100 px-4 py-2 text-[11px] text-steel-400 sm:block">↑ ↓ para escolher · Enter para abrir · Ctrl+K abre esta busca de qualquer tela</p>
      </div>
    </div>
  );
}
