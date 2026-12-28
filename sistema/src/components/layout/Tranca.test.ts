import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('@/lib/supabase', () => ({ supabase: { auth: {} } }));
const loja = new Map<string, string>();
beforeEach(() => { loja.clear(); vi.stubGlobal('sessionStorage', { getItem: (k: string) => loja.get(k) ?? null }); });
describe('tranca depois de 5 minutos fora', () => {
  it('só mantém aberto quem saiu há menos de 5 minutos', async () => {
    const { dentroDaTolerancia, TOLERANCIA } = await import('./Tranca');
    expect(dentroDaTolerancia('a', 1000)).toBe(false);
    loja.set('vc-saiu', JSON.stringify({ id: 'a', em: 1000 }));
    expect(dentroDaTolerancia('a', 1000 + TOLERANCIA - 1)).toBe(true);
    expect(dentroDaTolerancia('a', 1000 + TOLERANCIA)).toBe(false);
    expect(dentroDaTolerancia('a', 500)).toBe(false);
    expect(dentroDaTolerancia('b', 1001)).toBe(false);
  });
});
