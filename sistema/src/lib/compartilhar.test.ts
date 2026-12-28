import { describe, expect, it } from 'vitest';
import { aplicarSaldos, juntarRecebidos, lerPacote, montarPacote, resumirPacote, SEM_RECEBIDOS, type LancamentoEstoque } from './compartilhar';

const T = Date.parse('2026-12-27T10:00:00Z');
const mat = (s: number) => ({ id: 'm1', sku: 'A', name: 'Parafuso', unit: 'un', current_stock: s });
const lanc = (id: string, q: number, min: number, kind: LancamentoEstoque['kind'] = 'SAIDA'): LancamentoEstoque =>
  ({ id, material_id: 'm1', kind, quantity: q, reason: 'x', em: new Date(T + min * 60_000).toISOString(), autor: 'Ana', pendente: T + min * 60_000 });

describe('compartilhar estoque sem o banco', () => {
  const p = montarPacote('Ana', T, { linhas: [mat(10), { ...mat(3), id: 'm2' }], visto: T }, SEM_RECEBIDOS, [lanc('a', 4, 5)]);
  it('quem recebe vê o saldo com o lançamento do colega', () => {
    const rec = juntarRecebidos(SEM_RECEBIDOS, lerPacote(JSON.stringify(p))!, T + 600_000);
    expect(aplicarSaldos([mat(50)], T - 3_600_000, rec, [])[0].current_stock).toBe(6);
  });
  it('receber duas vezes não conta em dobro, nem quando o meu volta para mim', () => {
    const rec = juntarRecebidos(juntarRecebidos(SEM_RECEBIDOS, p, T + 1), p, T + 2);
    expect(aplicarSaldos([mat(10)], T, rec, [])[0].current_stock).toBe(6);
    expect(aplicarSaldos([mat(10)], T, rec, [lanc('a', 4, 5)])[0].current_stock).toBe(6);
  });
  it('o banco tem prioridade: saldo visto depois do lançamento ignora o recebido', () => {
    const rec = juntarRecebidos(SEM_RECEBIDOS, p, T + 600_000);
    expect(aplicarSaldos([mat(7)], T + 3_600_000, rec, [])[0].current_stock).toBe(7);
  });
  it('saldo lido do banco enquanto o lançamento do colega ainda estava na fila não o esconde', () => {
    const q = montarPacote('Ana', T, null, SEM_RECEBIDOS, [{ ...lanc('a', 4, 5), pendente: T + 20 * 60_000 }]);
    const rec = juntarRecebidos(SEM_RECEBIDOS, q, T + 21 * 60_000);
    expect(aplicarSaldos([mat(10)], T + 10 * 60_000, rec, [])[0].current_stock).toBe(6);
  });
  it('relógio adiantado de outro aparelho não ganha do banco', () => {
    const futuro = montarPacote('Bia', T, { linhas: [mat(999)], visto: T + 9e9 }, SEM_RECEBIDOS, []);
    const rec = juntarRecebidos(SEM_RECEBIDOS, futuro, T);
    expect(aplicarSaldos([mat(10)], T + 1, rec, [])[0].current_stock).toBe(10);
  });
  it('repassa o que recebeu e o QR leva só o que mudou', () => {
    const rec = juntarRecebidos(SEM_RECEBIDOS, p, T + 1);
    const q = montarPacote('Caio', T, null, rec, [lanc('b', 1, 6, 'ENTRADA')]);
    expect(q.lancamentos.map((l) => l.id)).toEqual(['a', 'b']);
    expect(Object.keys(resumirPacote(q).saldos)).toEqual(['m1']);
  });
  it('recusa arquivo que não é do app', () => {
    expect(lerPacote('oi')).toBeNull();
    expect(lerPacote('{"app":"outro"}')).toBeNull();
    expect(lerPacote(JSON.stringify({ ...p, lancamentos: [{ ...lanc('a', 4, 5), quantity: 'x' }] }))).toBeNull();
  });
});
