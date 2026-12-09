import { describe, expect, it } from 'vitest';
import { NAV_SECTIONS, homePath, visibleNav } from './navigation';
import type { Permission } from '@/types/domain';

const DEFAULT_MATRIX: Record<string, Permission[]> = {
  producao: ['dashboard.read', 'production.read', 'production.write', 'equipment.read', 'equipment.write', 'molds.read', 'machines.read'],
  estoque: ['dashboard.read', 'inventory.read', 'inventory.write', 'molds.read', 'molds.write'],
  vendas: ['dashboard.read', 'orders.read', 'orders.write', 'machines.read'],
  cliente: ['portal.read'],
};

const paths = (perms: Permission[]) => visibleNav(perms).flatMap((s) => s.items.map((i) => i.path));

describe('visibleNav (privilégio mínimo no menu)', () => {
  it('produção não vê menus de estoque, vendas ou administração', () => {
    const p = paths(DEFAULT_MATRIX.producao);
    expect(p).toContain('/producao');
    expect(p).not.toContain('/estoque/materiais');
    expect(p).not.toContain('/pedidos');
    expect(p.some((x) => x.startsWith('/admin'))).toBe(false);
  });

  it('cliente vê apenas o portal', () => {
    expect(paths(DEFAULT_MATRIX.cliente)).toEqual(['/portal']);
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
    expect(homePath(DEFAULT_MATRIX.cliente)).toBe('/portal');
    expect(homePath(DEFAULT_MATRIX.estoque)).toBe('/');
  });

  it('todas as rotas do menu são únicas', () => {
    const all = NAV_SECTIONS.flatMap((s) => s.items.map((i) => i.path));
    expect(new Set(all).size).toBe(all.length);
  });
});
