import { describe, expect, it } from 'vitest';
import { NAV_SECTIONS, homePath, visibleNav } from './navigation';
import type { Permission } from '@/types/domain';

const DEFAULT_MATRIX: Record<string, Permission[]> = {
  producao: ['dashboard.read', 'production.read', 'production.write', 'equipment.read', 'equipment.write', 'molds.read', 'machines.read'],
  estoque: ['dashboard.read', 'inventory.read', 'inventory.write', 'molds.read', 'molds.write'],
  vendas: ['dashboard.read', 'orders.read', 'orders.write', 'machines.read'],
  cliente: ['portal.read'],
  financeiro: ['dashboard.read', 'expenses.read', 'expenses.write', 'costs.read', 'costs.write', 'reports.read', 'payroll.read', 'payroll.manage', 'employees.read'],
  almoxarifado: ['dashboard.read', 'inventory.read', 'requests.read', 'requests.create', 'requests.process'],
};

const paths = (perms: Permission[], papel?: string) => visibleNav(perms, papel).flatMap((s) => s.items.map((i) => i.path));

describe('visibleNav (privilégio mínimo no menu)', () => {
  it('produção não vê menus de estoque, vendas ou administração', () => {
    const p = paths(DEFAULT_MATRIX.producao);
    expect(p).toContain('/producao');
    expect(p).not.toContain('/estoque/materiais');
    expect(p).not.toContain('/pedidos');
    expect(p.some((x) => x.startsWith('/admin'))).toBe(false);
  });

  it('cliente vê apenas o portal', () => {
    expect(paths(DEFAULT_MATRIX.cliente, 'cliente')).toEqual(['/portal']);
  });

  it('"Meus pedidos" não aparece para quem não é cliente, mesmo com a permissão', () => {
    expect(paths(['portal.read'], 'admin')).toEqual([]);
  });

  it('sem permissões não há menu', () => {
    expect(visibleNav([])).toEqual([]);
    expect(homePath([])).toBe('/acesso-negado');
  });

  it('remove seções vazias', () => {
    const titles = visibleNav(DEFAULT_MATRIX.vendas).map((s) => s.title);
    expect(titles).not.toContain('Administração');
    expect(titles).toContain('Pedidos e Vendas');
  });

  it('home do cliente é o portal; dos setores é o painel', () => {
    expect(homePath(DEFAULT_MATRIX.cliente, 'cliente')).toBe('/portal');
    expect(homePath(DEFAULT_MATRIX.estoque)).toBe('/');
  });

  it('administração vê usuários e auditoria, mas não Configurações', () => {
    const all = NAV_SECTIONS.flatMap((s) => s.items.map((i) => i.permission));
    const administracao = [...new Set(all)].filter((x) => x !== 'settings.manage' && x !== 'portal.read');
    const p = paths(administracao);
    expect(p).toContain('/admin/usuarios');
    expect(p).toContain('/admin/auditoria');
    expect(p).toContain('/gastos');
    expect(p).toContain('/estoque/materiais');
    expect(p).not.toContain('/admin/configuracoes');
    expect(p).not.toContain('/portal');
  });

  it('financeiro vê só o financeiro e a equipe', () => {
    expect(paths(DEFAULT_MATRIX.financeiro)).toEqual([
      '/', '/funcionarios', '/funcionarios/setores', '/funcionarios/funcoes', '/funcionarios/pagamentos',
      '/gastos', '/custos', '/relatorios',
    ]);
  });

  it('almoxarifado não vê pedidos nem financeiro', () => {
    const p = paths(DEFAULT_MATRIX.almoxarifado);
    expect(p).toContain('/estoque/materiais');
    expect(p).toContain('/estoque/requisicoes');
    expect(p).not.toContain('/pedidos');
    expect(p).not.toContain('/gastos');
    expect(p.some((x) => x.startsWith('/admin'))).toBe(false);
  });

  it('todas as rotas do menu são únicas', () => {
    const all = NAV_SECTIONS.flatMap((s) => s.items.map((i) => i.path));
    expect(new Set(all).size).toBe(all.length);
  });
});
