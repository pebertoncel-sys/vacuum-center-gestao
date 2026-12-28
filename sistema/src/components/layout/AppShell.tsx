import { ErroGeral } from './ErroGeral';
import { precarregarTelas } from '@/lib/precarregar';
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import clsx from 'clsx';
import { Bell, Factory, LogOut, Menu, Search, Star } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { visibleNav } from '@/lib/navigation';
import { ICONS } from './icons';
import { Bolinha, MobileMenuSheet, MobileTopBar, lerFavoritos, useContadores } from './MobileNav';
import { BuscaRapida, useAtalhoBusca } from './BuscaRapida';
import { PuxarParaAtualizar } from './PuxarParaAtualizar';
import { AvisoAoVivo } from './AvisoAoVivo';
import { TemaToggle } from './TemaToggle';

// A tela 3D só é baixada quando alguém clica na logo
const Parceria3D = lazy(() => import('./Parceria3D').then((m) => ({ default: m.Parceria3D })));
import { ROLE_LABELS } from '@/lib/labels';
import { useUnreadCount } from '@/lib/notifications';
import { useMensagensNaoLidas } from '@/lib/mensagens';
import { Brand } from './Brand';
import { ConnectionBar } from './ConnectionBar';
import { AvisoOffline } from './AvisoOffline';
import { PerguntarSalvarConta } from './ContaSalva';


function NotificationBell({ dark, onNavigate }: { dark?: boolean; onNavigate?: () => void }) {
  const unread = useUnreadCount();
  const n = unread.data ?? 0;
  return (
    <NavLink
      to="/notificacoes"
      onClick={onNavigate}
      className={clsx('relative rounded p-1.5', dark ? 'text-steel-400 hover:bg-steel-800 hover:text-white' : 'text-steel-700 hover:bg-steel-100')}
      aria-label={n ? `Notificações: ${n} não lidas` : 'Notificações'}
      title="Notificações"
    >
      <Bell className="h-4 w-4" aria-hidden />
      {n > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-heat-500 px-1 text-[10px] font-bold text-white" aria-hidden>
          {n > 99 ? '99+' : n}
        </span>
      )}
    </NavLink>
  );
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
  const { access } = useAuth();
  const sections = visibleNav(access?.permissions ?? [], access?.profile?.role);
  const [query, setQuery] = useState('');
  const key = 'vc-shortcuts:' + access?.profile.id;
  const [pins, setPins] = useState<string[]>([]);
  useEffect(() => {
    function refresh() {
      try {
        const stored = JSON.parse(localStorage.getItem(key) ?? '[]');
        setPins(Array.isArray(stored) ? stored : []);
      } catch { setPins([]); }
    }
    refresh();
    window.addEventListener('vc-pins', refresh);
    return () => window.removeEventListener('vc-pins', refresh);
  }, [key]);
  function toggle(path: string) {
    const next = pins.includes(path) ? pins.filter(p => p !== path) : [...pins, path];
    setPins(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
      window.dispatchEvent(new Event('vc-pins'));
    } catch { /* Mantém os atalhos em memória. */ }
  }
  const normalize = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  const favorites = sections.flatMap(s => s.items).filter(i => pins.includes(i.path));
  const groups = normalize(query)
    ? sections.map(s => ({ ...s, items: s.items.filter(i => normalize(s.title+' '+i.label).includes(normalize(query))) })).filter(s => s.items.length)
    : favorites.length ? [{title:'Favoritos', items:favorites}, ...sections] : sections;

  return (
    <nav aria-label="Menu principal" className="sidebar-nav flex-1 space-y-6 overflow-y-auto px-3 py-4">
      <label className="sticky top-0 z-10 flex items-center gap-2 border border-white/25 bg-[#002fa7] p-2 text-white">
        <Search size={16}/><input type="search" aria-label="Buscar módulo" placeholder="Buscar módulo" value={query} onChange={e=>setQuery(e.target.value)} className="min-w-0 bg-transparent text-sm placeholder:text-blue-100"/>
      </label>
      {!groups.length && <p role="status" className="text-sm text-white">Nenhum módulo encontrado.</p>}
      {groups.map((section) => (
        <div key={section.title}>
          <p className="px-3 pb-1.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-steel-400">{section.title}</p>
          <ul className="space-y-0.5">
            {section.items.map((item) => {
              const Icon = ICONS[item.icon];
              return (
                <li key={item.path} className="flex items-center">
                  <NavLink
                    to={item.path}
                    end={item.path === '/' || item.path === '/producao'}
                    onClick={onNavigate}
                    className={({ isActive }) =>
                      clsx(
                        'group flex min-w-0 flex-1 items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors',
                        isActive ? 'bg-steel-800 text-white' : 'text-steel-200 hover:bg-steel-800/60 hover:text-white',
                      )
                    }
                  >
                    {({ isActive }) => (
                      <>
                        <Icon className={clsx('h-4 w-4', isActive ? 'text-heat-400' : 'text-steel-400 group-hover:text-steel-200')} aria-hidden />
                        {item.label}
                        {item.path === '/mensagens' && <ContadorMensagens className="ml-auto" />}
                      </>
                    )}
                  </NavLink>
                  <button type="button" className="p-2 text-blue-100 hover:text-white" aria-label={'Favorito: '+item.label} aria-pressed={pins.includes(item.path)} title="Alternar favorito" onClick={()=>toggle(item.path)}><Star size={14} fill={pins.includes(item.path)?'currentColor':'none'}/></button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function UserBox({ onNavigate }: { onNavigate?: () => void }) {
  const { access, signOut } = useAuth();
  if (!access) return null;
  const initials = access.profile.full_name.split(' ').map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  return (
    <div className="border-t border-steel-800 p-3">
      <div className="flex items-center gap-2 rounded-md px-2 py-2">
        <NavLink to="/perfil" onClick={onNavigate} className="flex min-w-0 flex-1 items-center gap-3 rounded hover:opacity-90" title="Meu perfil">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-heat-500 text-xs font-bold text-white" aria-hidden>
            {initials}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium text-white">{access.profile.full_name}</span>
            <span className="block truncate text-xs text-steel-400">{ROLE_LABELS[access.profile.role]}{access.profile.is_sector_lead && ' · Chefe do setor'}</span>
          </span>
        </NavLink>
        <NotificationBell dark onNavigate={onNavigate} />
        <button
          type="button"
          onClick={() => void signOut()}
          className="rounded p-1.5 text-steel-400 hover:bg-steel-800 hover:text-white"
          aria-label="Sair do sistema"
          title="Sair"
        >
          <LogOut className="h-4 w-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

/** Barra inferior do celular/tablet: Início, os favoritos (ou as áreas mais usadas) e Menu. */
const PREFERIDOS = ['/mensagens', '/tarefas', '/pedidos', '/producao', '/estoque/materiais', '/estoque/requisicoes', '/manutencao/maquinas', '/funcionarios', '/portal', '/notificacoes'];
function ContadorMensagens({ className }: { className?: string }) {
  const n = useMensagensNaoLidas().data ?? 0;
  if (!n) return null;
  return (
    <span className={clsx('flex h-5 min-w-5 items-center justify-center rounded-full bg-heat-500 px-1.5 text-[11px] font-bold text-white', className)}
      aria-label={`${n} mensagem(ns) não lida(s)`}>{n > 99 ? '99+' : n}</span>
  );
}

function BottomNav({ onMenu }: { onMenu: () => void }) {
  const { access } = useAuth();
  const cont = useContadores();
  const itens = visibleNav(access?.permissions ?? [], access?.profile?.role).flatMap((s) => s.items);
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); window.addEventListener('vc-pins', f); return () => window.removeEventListener('vc-pins', f); }, []);
  const pins = lerFavoritos(access?.profile.id);
  const inicio = itens.find((i) => i.path === '/');
  const resto = [...pins, ...PREFERIDOS, ...itens.map((i) => i.path)]
    .filter((p, i, a) => p !== '/' && a.indexOf(p) === i)
    .map((p) => itens.find((i) => i.path === p)).filter(Boolean).slice(0, inicio ? 3 : 4) as typeof itens;
  const lista = inicio ? [inicio, ...resto] : resto;
  const curto = (l: string) => ({ 'Ordens de produção': 'Produção', 'Requisições': 'Requisições', 'Fichas técnicas': 'Máquinas', 'Meus relatórios': 'Relatórios' } as Record<string, string>)[l] ?? l;
  return (
    <nav aria-label="Atalhos" className="bottom-nav fixed inset-x-0 bottom-0 z-30 border-t border-steel-200/80 bg-white/95 backdrop-blur-lg lg:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
      <ul className="mx-auto flex max-w-xl px-1">
        {lista.map((item) => {
          const Icon = ICONS[item.icon];
          return (
            <li key={item.path} className="min-w-0 flex-1">
              <NavLink to={item.path} end={item.path === '/' || item.path === '/producao'}
                className={({ isActive }) => clsx('flex h-[62px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium',
                  isActive ? 'text-heat-700' : 'text-steel-500')}>
                {({ isActive }) => (
                  <>
                    <span className={clsx('relative flex h-8 w-14 items-center justify-center rounded-full transition-colors', isActive ? 'bg-heat-100' : 'active:bg-steel-100')}>
                      <Icon className="h-5 w-5" aria-hidden />
                      <Bolinha n={cont[item.path]} className="absolute -top-1 right-1.5 h-[18px] min-w-[18px] text-[10px]" />
                    </span>
                    <span className={clsx('max-w-full truncate px-0.5', isActive && 'font-semibold')}>{curto(item.label)}</span>
                  </>
                )}
              </NavLink>
            </li>
          );
        })}
        <li className="min-w-0 flex-1">
          <button type="button" onClick={onMenu} className="flex h-[62px] w-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-steel-500">
            <span className="flex h-8 w-14 items-center justify-center rounded-full active:bg-steel-100"><Menu className="h-5 w-5" aria-hidden /></span><span>Menu</span>
          </button>
        </li>
      </ul>
    </nav>
  );
}

export function AppShell() {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [busca, setBusca] = useState(false);
  const [parceria, setParceria] = useState(false);
  const location = useLocation();
  useEffect(() => { setMobileOpen(false); setBusca(false); }, [location.pathname]);
  useAtalhoBusca(useCallback(() => setBusca(true), []));
  // Depois que o sistema abriu, baixa as outras telas em segundo plano
  useEffect(() => { const t = window.setTimeout(precarregarTelas, 2500); return () => window.clearTimeout(t); }, []);

  return (
    <div className="min-h-screen">
      <a href="#conteudo" className="skip-link">
        Pular para o conteúdo
      </a>

      {/* Desktop */}
      <aside className="app-sidebar fixed inset-y-0 left-0 z-30 hidden w-64 flex-col bg-steel-950 lg:flex">
        <button type="button" className="brand-botao mx-2 mt-2 px-3 py-3 text-left" onClick={() => setParceria(true)} title="Vacuum Center + SENAI" aria-label="Ver a parceria Vacuum Center e SENAI">
          <Brand dark />
        </button>
        <Sidebar />
        <UserBox />
      </aside>

      {/* Celular e tablet */}
      <MobileTopBar onMenu={() => setMobileOpen(true)} onLogo={() => setParceria(true)} onBusca={() => setBusca(true)} />
      {mobileOpen && <MobileMenuSheet onClose={() => setMobileOpen(false)} />}
      {busca && <BuscaRapida onClose={() => setBusca(false)} />}
      {parceria && <Suspense fallback={null}><Parceria3D onClose={() => setParceria(false)} /></Suspense>}
      <PuxarParaAtualizar />
      <AvisoAoVivo />

      <div className="workspace-header sticky top-0 z-20 hidden h-[76px] items-center justify-between border-b border-steel-200 px-10 lg:ml-64 lg:flex">
        <div className="flex items-center gap-3"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-heat-50 text-heat-600"><Factory size={16} /></span><span className="text-xs font-medium text-steel-500">Vacuum Center <span className="mx-2 text-steel-300">/</span> Gestão industrial</span></div>
        <div className="flex items-center gap-5"><button type="button" onClick={() => setBusca(true)} className="flex items-center gap-2 rounded-lg border border-steel-200 bg-white px-3 py-1.5 text-xs text-steel-500 hover:border-steel-300"><Search className="h-3.5 w-3.5" /> Buscar <kbd className="rounded bg-steel-100 px-1.5 py-0.5 text-[10px] font-semibold">Ctrl K</kbd></button><span className="text-xs capitalize text-steel-500">{new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', timeZone: 'America/Sao_Paulo' }).format(new Date())}</span><NotificationBell /><TemaToggle /><PerfilBotao /></div>
      </div>
      <ConnectionBar />
      <PerguntarSalvarConta />
      <AvisoOffline />
      <main id="conteudo" tabIndex={-1} className="px-4 pb-28 pt-4 outline-none sm:px-6 lg:ml-64 lg:px-10 lg:py-8">
        <div key={location.pathname} className="route-enter mx-auto max-w-7xl">
          {/* Erro numa tela fica só nela: menu, barras e as outras telas continuam funcionando */}
          <ErroGeral tela key={location.pathname}><Outlet /></ErroGeral>
        </div>
      </main>
      <BottomNav onMenu={() => setMobileOpen(true)} />
    </div>
  );
}

/** Ícone do perfil no topo (computador): iniciais, leva para "Meu perfil". */
function PerfilBotao() {
  const { access } = useAuth();
  const nome = access?.profile.full_name ?? '';
  const ini = nome.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]?.toUpperCase()).join('');
  return (
    <NavLink to="/perfil" aria-label="Meu perfil" title={nome || 'Meu perfil'}
      className="flex h-9 w-9 items-center justify-center rounded-full bg-heat-500 text-xs font-bold text-white transition hover:scale-105">
      {ini || 'EU'}
    </NavLink>
  );
}
