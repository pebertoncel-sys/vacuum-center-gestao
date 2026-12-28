import { describe, expect, it } from 'vitest';
import type { ItemFila } from './offline';
import { aplicarPendentes, criadoAqui, efeitoNoSaldo } from './pendentes';

const item = (method: string, caminho: string, body: unknown, extra: Partial<ItemFila> = {}): ItemFila =>
  ({ id: `i-${caminho}`, usuario: 'eu', url: `https://x/rest/v1/${caminho}`, method, headers: {}, body: JSON.stringify(body), em: '2026-12-28T10:00:00Z', descricao: '', ...extra });
const nada = () => null;
const ler = (t: string | null) => JSON.parse(t ?? 'null');

describe('lançamentos sem conexão na tela', () => {
  const materiais = JSON.stringify([{ id: 'a', name: 'Chapa', active: true }, { id: 'b', name: 'Fita', active: true }]);
  it('alteração, novo e exclusão aparecem na lista guardada', () => {
    const fila = [item('PATCH', 'materials?id=eq.a', { name: 'Chapa nova', oculto: 1 }), item('POST', 'materials', { id: 'c', name: 'Cola' }), item('POST', 'rpc/remove_material', { p_material_id: 'b', p_modo: 'EXCLUIR' })];
    const r = ler(aplicarPendentes('https://x/rest/v1/materials?select=*&order=name', materiais, fila, nada));
    expect(r.map((m: { name: string }) => m.name)).toEqual(['Cola', 'Chapa nova']);
    expect(r[1]).not.toHaveProperty('oculto');
  });
  it('registro novo só entra na lista em que o filtro serve', () => {
    const fila = [item('POST', 'stock_movements', { material_id: 'a', kind: 'ENTRADA', quantity: 5 })];
    const url = (m: string) => `https://x/rest/v1/stock_movements?select=*&material_id=eq.${m}`;
    expect(ler(aplicarPendentes(url('a'), '[]', fila, nada))).toHaveLength(1);
    expect(ler(aplicarPendentes(url('b'), '[]', fila, nada))).toHaveLength(0);
    const id = ler(aplicarPendentes(url('a'), '[]', fila, nada))[0].id;
    expect(id).toBeLessThan(0);
    expect(criadoAqui(fila, 'stock_movements', String(id))?.n).toBe(0);
  });
  it('o histórico refaz o saldo de cada linha', () => {
    const h = JSON.stringify([{ id: 2, material_id: 'a', kind: 'SAIDA', quantity: 10, balance_after: 90 }, { id: 1, material_id: 'a', kind: 'ENTRADA', quantity: 100, balance_after: 100 }]);
    const fila = [item('POST', 'rpc/update_stock_movement', { p_movement_id: 2, p_quantity: 20 }), item('POST', 'stock_movements', { material_id: 'a', kind: 'ENTRADA', quantity: 5 })];
    const r = ler(aplicarPendentes('https://x/rest/v1/stock_movements?select=*&material_id=eq.a', h, fila, nada));
    expect(r.map((l: { balance_after: number }) => l.balance_after)).toEqual([85, 80, 100]);
  });
  it('listas que vêm de função também mostram a mudança', () => {
    const t = ler(aplicarPendentes('https://x/rest/v1/rpc/list_tasks', '[{"id":"t","status":"PENDENTE","done_at":null}]', [item('POST', 'rpc/complete_task', { p_task: 't' })], nada));
    expect(t[0].status).toBe('FEITA');
    const e = ler(aplicarPendentes('https://x/rest/v1/rpc/equipment_overview', '[{"equipment_id":"e","name":"A"}]', [item('PATCH', 'equipment?id=eq.e&select=id', { name: 'B' })], nada));
    expect(e).toEqual([{ equipment_id: 'e', name: 'B' }]);
  });
  it('filtro que não conhecemos não muda nada', () => {
    expect(aplicarPendentes('https://x/rest/v1/materials?select=*', materiais, [item('PATCH', 'materials?name=like.Ch*', { name: 'X' })], nada)).toBe(materiais);
  });
  it('correção, estorno e exclusão de movimentação mexem no saldo pela diferença', () => {
    const antes = { material_id: 'a', kind: 'SAIDA' as const, quantity: 4 };
    expect(efeitoNoSaldo(item('POST', 'rpc/update_stock_movement', { p_quantity: 6 }, { antes }))).toMatchObject({ kind: 'AJUSTE', quantity: -2 });
    expect(efeitoNoSaldo(item('POST', 'rpc/reverse_stock_movement', {}, { antes }))).toMatchObject({ kind: 'ENTRADA', quantity: 4 });
    expect(efeitoNoSaldo(item('POST', 'rpc/delete_stock_movement', {}, { antes: { ...antes, kind: 'AJUSTE' } }))).toMatchObject({ kind: 'AJUSTE', quantity: -4 });
  });
});
