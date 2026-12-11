// Fonte única de verdade para menus e guarda de rotas no frontend.
// (A autorização real acontece no banco via RLS/RPC — isto apenas evita
// mostrar ao usuário o que ele não pode usar.)
import type { Permission } from '@/types/domain';

export type IconName =
  | 'dashboard' | 'factory' | 'gauge' | 'boxes' | 'alert' | 'wrench' | 'cart'
  | 'users' | 'building' | 'cog' | 'calendar' | 'shield' | 'scroll' | 'package'
  | 'clipboard' | 'network' | 'badge' | 'wallet' | 'receipt' | 'calculator' | 'chart' | 'tasks' | 'approve' | 'chat' | 'clock';

export interface NavItem {
  path: string;
  label: string;
  icon: IconName;
  permission: Permission;
  /** Só aparece para contas de cliente (ex.: portal "Meus pedidos"). */
  soCliente?: boolean;
}
export interface NavSection {
  title: string;
  items: NavItem[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    title: 'Geral',
    items: [
      { path: '/', label: 'Painel', icon: 'dashboard', permission: 'dashboard.read' },
      { path: '/tarefas', label: 'Tarefas', icon: 'tasks', permission: 'tasks.read' },
      { path: '/mensagens', label: 'Mensagens', icon: 'chat', permission: 'messages.use' },
    ],
  },
  {
    title: 'Produção',
    items: [
      { path: '/producao', label: 'Ordens de produção', icon: 'factory', permission: 'production.read' },
      { path: '/producao/equipamentos', label: 'Equipamentos', icon: 'gauge', permission: 'equipment.read' },
    ],
  },
  {
    title: 'Estoque e Ferramental',
    items: [
      { path: '/estoque/materiais', label: 'Materiais', icon: 'boxes', permission: 'inventory.read' },
      { path: '/estoque/alertas', label: 'Alertas de reposição', icon: 'alert', permission: 'inventory.read' },
      { path: '/estoque/requisicoes', label: 'Requisições', icon: 'clipboard', permission: 'requests.create' },
      { path: '/estoque/ferramental', label: 'Moldes e ferramental', icon: 'package', permission: 'molds.read' },
    ],
  },
  {
    title: 'Pedidos e Vendas',
    items: [
      { path: '/pedidos', label: 'Pedidos', icon: 'cart', permission: 'orders.read' },
      { path: '/clientes', label: 'Clientes', icon: 'building', permission: 'orders.read' },
    ],
  },
  {
    title: 'Manutenção e Suporte',
    items: [
      { path: '/manutencao/maquinas', label: 'Fichas técnicas', icon: 'wrench', permission: 'machines.read' },
      { path: '/manutencao/cronograma', label: 'Cronograma', icon: 'calendar', permission: 'maintenance.read' },
    ],
  },
  {
    title: 'Relatórios de trabalho',
    items: [
      { path: '/relatorios-trabalho', label: 'Meus relatórios', icon: 'clipboard', permission: 'work_reports.create' },
      { path: '/relatorios-trabalho/aprovar', label: 'Aprovar relatórios', icon: 'approve', permission: 'work_reports.review' },
    ],
  },
  {
    title: 'Funcionários',
    items: [
      { path: '/funcionarios', label: 'Equipe', icon: 'users', permission: 'employees.read' },
      { path: '/funcionarios/ponto', label: 'Ponto', icon: 'clock', permission: 'timeclock.punch' },
      { path: '/funcionarios/setores', label: 'Setores e áreas', icon: 'network', permission: 'employees.read' },
      { path: '/funcionarios/funcoes', label: 'Funções operacionais', icon: 'badge', permission: 'employees.read' },
      { path: '/funcionarios/pagamentos', label: 'Pagamentos', icon: 'wallet', permission: 'payroll.read' },
    ],
  },
  {
    title: 'Financeiro',
    items: [
      { path: '/gastos', label: 'Gastos', icon: 'receipt', permission: 'expenses.read' },
      { path: '/custos', label: 'Custos de fabricação', icon: 'calculator', permission: 'costs.read' },
      { path: '/relatorios', label: 'Relatórios', icon: 'chart', permission: 'reports.read' },
    ],
  },
  {
    title: 'Portal do Pedido',
    items: [{ path: '/portal', label: 'Meus pedidos', icon: 'package', permission: 'portal.read', soCliente: true }],
  },
  {
    title: 'Administração',
    items: [
      { path: '/admin/usuarios', label: 'Usuários', icon: 'users', permission: 'users.read' },
      { path: '/admin/auditoria', label: 'Auditoria', icon: 'scroll', permission: 'audit.read' },
      { path: '/admin/configuracoes', label: 'Configurações', icon: 'cog', permission: 'settings.manage' },
    ],
  },
];

/** Seções e itens visíveis para um conjunto de permissões. */
export function visibleNav(permissions: readonly Permission[], papel?: string | null): NavSection[] {
  const set = new Set(permissions);
  return NAV_SECTIONS.map((s) => ({ ...s, items: s.items.filter((i) => set.has(i.permission) && (!i.soCliente || papel === 'cliente')) })).filter(
    (s) => s.items.length > 0,
  );
}

/** Primeira rota acessível (destino após login). */
export function homePath(permissions: readonly Permission[], papel?: string | null): string {
  return visibleNav(permissions, papel)[0]?.items[0]?.path ?? '/acesso-negado';
}
