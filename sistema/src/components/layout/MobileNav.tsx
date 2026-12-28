// Partes feitas só para celular e tablet (abaixo de 1024 px): barra do topo,
// menu em tela cheia com ícones grandes, atalhos do Painel e contadores.
import { useEffect, useMemo, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import clsx from 'clsx';
import { ArrowLeft, Bell, ChevronRight, LogOut, Maximize, Minimize, Search, Star, UserRound, X } from 'lucide-react';
import { definirTelaCheiaAuto, podeTelaCheia, useTelaCheia } from '@/lib/telaCheia';
import { TemaToggle } from './TemaToggle';
import { MarcaLogo } from './Brand';
import { useAuth } from '@/auth/AuthProvider';
import { NAV_SECTIONS, visibleNav, type NavItem } from '@/lib/navigation';
import { ROLE_LABELS } from '@/lib/labels';
import { useUnreadCount } from '@/lib/notifications';
import { useMensagensNaoLidas } from '@/lib/mensagens';
import { useTarefas } from '@/pages/tarefas/tarefas';
import { ICONS } from './icons';

/** Números para as bolinhas: mensagens não lidas, tarefas pendentes para mim e avisos. */
export function useContadores() {
  const { access, can } = useAuth();
  const mensagens = useMensagensNaoLidas().data ?? 0;
  const tarefas = useTarefas(can('tasks.read'));
  const avisos = useUnreadCount().data ?? 0;
  const pendentes = (tarefas.data ?? []).filter((t) => t.status === 'PENDENTE' && t.to.id === access?.profile.id).length;
  return { '/mensagens': mensagens, '/tarefas': pendentes, '/notificacoes': avisos } as Record<string, number>;
}

export function Bolinha({ n, className }: { n?: number; className?: string }) {
  if (!n) return null;
  return (
    <span className={clsx('flex h-5 min-w-5 items-center justify-center rounded-full bg-heat-500 px-1.5 text-[11px] font-bold leading-none text-white ring-2 ring-white', className)}
      aria-label={`${n} novo(s)`}>{n > 99 ? '99+' : n}</span>
  );
}

const EXTRAS: Record<string, string> = { '/perfil': 'Meu perfil', '/perfil/compartilhar': 'Compartilhar dados', '/notificacoes': 'Notificações' };
const TODOS = NAV_SECTIONS.flatMap((s) => s.items);

/** Página atual: o item do menu com o caminho mais parecido. */
function paginaAtual(path: string) {
  if (EXTRAS[path]) return { titulo: EXTRAS[path], raiz: true };
  const item = TODOS.filter((i) => (i.path === '/' ? path === '/' : path === i.path || path.startsWith(i.path + '/')))
    .sort((a, b) => b.path.length - a.path.length)[0];
  if (!item) return { titulo: '', raiz: true };
  return { titulo: item.label, raiz: path === item.path };
}

function iniciais(nome: string) {
  return nome.split(' ').filter(Boolean).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
}

/** Barra do topo no celular: título da tela, voltar nas telas internas, avisos e o seu perfil. */
export function MobileTopBar({ onMenu, onLogo, onBusca }: { onMenu: () => void; onLogo: () => void; onBusca: () => void }) {
  const { access } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const avisos = useUnreadCount().data ?? 0;
  const { titulo, raiz } = paginaAtual(pathname);
  const inicio = pathname === '/';
  return (
    <header className="mobile-topbar sticky top-0 z-20 flex items-center gap-2 border-b border-steel-200/80 bg-white/90 px-3 py-2 backdrop-blur-lg lg:hidden"
      style={{ paddingTop: 'max(0.5rem, env(safe-area-inset-top))' }}>
      {!raiz ? (
        <button type="button" onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/'))}
          className="flex h-10 w-10 items-center justify-center rounded-full text-steel-700 active:bg-steel-100" aria-label="Voltar">
          <ArrowLeft className="h-5 w-5" />
        </button>
      ) : inicio ? null : <span className="w-1" />}
      <div className="min-w-0 flex-1">
        {inicio
          ? <button type="button" onClick={onLogo} className="brand-botao block py-1" aria-label="Ver a parceria Vacuum Center e SENAI"><MarcaLogo className="w-32 max-h-8 object-contain object-left" /></button>
          : <p className={clsx('font-semibold leading-tight text-steel-900', (titulo?.length ?? 0) > 16 ? 'line-clamp-2 text-[15px]' : 'truncate text-[17px]')}>{titulo}</p>}
      </div>
      <button type="button" onClick={onBusca} className="flex h-10 w-10 items-center justify-center rounded-full text-steel-700 active:bg-steel-100" aria-label="Buscar">
        <Search className="h-5 w-5" />
      </button>
      <NavLink to="/notificacoes" className="relative flex h-10 w-10 items-center justify-center rounded-full text-steel-700 active:bg-steel-100"
        aria-label={avisos ? `Notificações: ${avisos} não lidas` : 'Notificações'}>
        <Bell className="h-5 w-5" />
        <Bolinha n={avisos} className="absolute right-0.5 top-0.5 h-[18px] min-w-[18px] text-[10px]" />
      </NavLink>
      <TemaToggle />
      <button type="button" onClick={onMenu} aria-label="Abrir menu"
        className="flex h-9 w-9 items-center justify-center rounded-full bg-heat-500 text-xs font-bold text-white active:scale-95">
        {access ? iniciais(access.profile.full_name) : <UserRound className="h-4 w-4" />}
      </button>
    </header>
  );
}

export function lerFavoritos(id?: string): string[] {
  try { const v = JSON.parse(localStorage.getItem('vc-shortcuts:' + id) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function salvarFavoritos(id: string | undefined, v: string[]) {
  try { localStorage.setItem('vc-shortcuts:' + id, JSON.stringify(v)); window.dispatchEvent(new Event('vc-pins')); } catch { /* fica só nesta tela */ }
}

function Bloco({ item, n, marcado, editando, onToggle, onClick }: { item: NavItem; n?: number; marcado?: boolean; editando?: boolean; onToggle?: () => void; onClick?: () => void }) {
  const Icon = ICONS[item.icon];
  const conteudo = (
    <>
      <span className="relative flex h-12 w-12 items-center justify-center rounded-2xl bg-heat-50 text-heat-600">
        <Icon className="h-6 w-6" aria-hidden />
        <Bolinha n={n} className="absolute -right-2 -top-2" />
      </span>
      <span className="line-clamp-2 text-center text-[12px] font-medium leading-tight text-steel-700">{item.label}</span>
    </>
  );
  if (editando) {
    return (
      <button type="button" onClick={onToggle} aria-pressed={marcado}
        className={clsx('relative flex flex-col items-center gap-1.5 rounded-2xl p-2 transition', marcado ? 'bg-heat-50 ring-2 ring-heat-400' : 'active:bg-steel-100')}>
        {conteudo}
        <Star className={clsx('absolute right-1.5 top-1.5 h-4 w-4', marcado ? 'fill-amber-400 text-amber-400' : 'text-steel-300')} aria-hidden />
      </button>
    );
  }
  return (
    <NavLink to={item.path} end={item.path === '/'} onClick={onClick}
      className="flex flex-col items-center gap-1.5 rounded-2xl p-2 active:scale-95 active:bg-steel-100">
      {conteudo}
    </NavLink>
  );
}

/** Menu em tela cheia: perfil no topo, busca e todos os módulos em ícones grandes. */
export function MobileMenuSheet({ onClose }: { onClose: () => void }) {
  const { access, signOut } = useAuth();
  const cont = useContadores();
  const secoes = visibleNav(access?.permissions ?? [], access?.profile?.role);
  const [busca, setBusca] = useState('');
  const [editando, setEditando] = useState(false);
  const [favs, setFavs] = useState(() => lerFavoritos(access?.profile.id));
  const telaCheia = useTelaCheia();
  const norm = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const grupos = norm(busca)
    ? secoes.map((s) => ({ ...s, items: s.items.filter((i) => norm(s.title + ' ' + i.label).includes(norm(busca))) })).filter((s) => s.items.length)
    : secoes;
  const alternar = (p: string) => {
    const v = favs.includes(p) ? favs.filter((x) => x !== p) : [...favs, p].slice(-3);
    setFavs(v); salvarFavoritos(access?.profile.id, v);
  };
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', esc);
    const antes = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', esc); document.body.style.overflow = antes; };
  }, [onClose]);
  if (!access) return null;

  return (
    <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
      <div className="mobile-scrim absolute inset-0 bg-steel-950/50" onClick={onClose} aria-hidden />
      <div className="mobile-sheet absolute inset-x-0 bottom-0 flex max-h-[94dvh] flex-col rounded-t-[28px] bg-white shadow-2xl"
        style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="flex justify-center pt-2.5" aria-hidden><span className="h-1.5 w-10 rounded-full bg-steel-200" /></div>
        <div className="flex items-center gap-3 px-5 pb-3 pt-2">
          <NavLink to="/perfil" onClick={onClose} className="flex min-w-0 flex-1 items-center gap-3 rounded-2xl active:opacity-80">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-heat-500 text-base font-bold text-white">{iniciais(access.profile.full_name)}</span>
            <span className="min-w-0">
              <span className="block truncate font-semibold text-steel-900">{access.profile.full_name}</span>
              <span className="flex items-center gap-1 truncate text-xs text-steel-500">
                {ROLE_LABELS[access.profile.role]}{access.profile.is_sector_lead && ' · Chefe do setor'} · ver perfil <ChevronRight className="h-3 w-3" />
              </span>
            </span>
          </NavLink>
          <button type="button" onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-full bg-steel-100 text-steel-600" aria-label="Fechar menu">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="px-5 pb-2">
          <label className="flex items-center gap-2 rounded-2xl bg-steel-100 px-4 py-2.5 text-steel-500">
            <Search className="h-4 w-4 shrink-0" />
            <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar no sistema"
              aria-label="Buscar módulo" className="min-w-0 flex-1 bg-transparent text-steel-900 outline-none placeholder:text-steel-400" />
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4">
          {editando && (
            <p className="mx-2 mb-2 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-800">
              Toque em até 3 ícones para colocá-los na barra de baixo. Toque de novo para tirar.
            </p>
          )}
          {!grupos.length && <p className="px-2 py-8 text-center text-sm text-steel-500">Nada encontrado.</p>}
          {grupos.map((s) => (
            <section key={s.title} className="mt-3">
              <h2 className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-steel-400">{s.title}</h2>
              <div className="grid grid-cols-4 gap-1">
                {s.items.map((i) => (
                  <Bloco key={i.path} item={i} n={cont[i.path]} onClick={onClose}
                    editando={editando} marcado={favs.includes(i.path)} onToggle={() => alternar(i.path)} />
                ))}
              </div>
            </section>
          ))}
        </div>
        <div className="flex gap-2 border-t border-steel-100 px-5 py-3">
          <button type="button" onClick={() => setEditando((v) => !v)}
            className={clsx('flex flex-1 items-center justify-center gap-2 rounded-2xl px-3 py-3 text-sm font-medium', editando ? 'bg-heat-500 text-white' : 'bg-steel-100 text-steel-700')}>
            <Star className="h-4 w-4" /> {editando ? 'Pronto' : 'Atalhos da barra'}
          </button>
          {podeTelaCheia() && (
            <button type="button" onClick={() => definirTelaCheiaAuto(!telaCheia)} aria-label={telaCheia ? 'Desligar tela cheia' : 'Ligar tela cheia'}
              title={telaCheia ? 'Desligar tela cheia' : 'Ligar tela cheia'}
              className="flex items-center justify-center rounded-2xl bg-steel-100 px-4 py-3 text-steel-700">
              {telaCheia ? <Minimize className="h-4 w-4" /> : <Maximize className="h-4 w-4" />}
            </button>
          )}
          <button type="button" onClick={() => void signOut()} className="flex items-center justify-center gap-2 rounded-2xl bg-red-50 px-4 py-3 text-sm font-medium text-red-700">
            <LogOut className="h-4 w-4" /> Sair
          </button>
        </div>
      </div>
    </div>
  );
}

/** Atalhos grandes no Painel (só no celular). */
export function AtalhosMobile() {
  const { access } = useAuth();
  const cont = useContadores();
  const itens = useMemo(() => visibleNav(access?.permissions ?? [], access?.profile?.role).flatMap((s) => s.items).filter((i) => i.path !== '/'), [access]);
  const [tudo, setTudo] = useState(false);
  if (!itens.length) return null;
  const mostrar = tudo ? itens : itens.slice(0, 8);
  const pend = cont['/tarefas']; const msg = cont['/mensagens'];
  return (
    <div className="mb-5 lg:hidden">
      {(pend > 0 || msg > 0) && (
        <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
          {pend > 0 && <NavLink to="/tarefas" className="shrink-0 rounded-full bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 ring-1 ring-amber-200">📋 {pend} tarefa(s) para fazer</NavLink>}
          {msg > 0 && <NavLink to="/mensagens" className="shrink-0 rounded-full bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 ring-1 ring-blue-200">💬 {msg} mensagem(ns) nova(s)</NavLink>}
        </div>
      )}
      <div className="card grid grid-cols-4 gap-1 p-2">
        {mostrar.map((i) => <Bloco key={i.path} item={i} n={cont[i.path]} />)}
      </div>
      {itens.length > 8 && (
        <button type="button" onClick={() => setTudo((v) => !v)} className="mt-2 w-full py-1 text-center text-xs font-semibold text-heat-600">
          {tudo ? 'Mostrar menos' : `Ver tudo (${itens.length})`}
        </button>
      )}
    </div>
  );
}
