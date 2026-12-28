/**
 * Compartilhar o estoque entre aparelhos sem o banco.
 * Vai só o saldo e as movimentações que ainda não foram enviadas: nunca senha, chave de acesso ou preço.
 * O que chega é PROVISÓRIO: serve para ver o saldo atualizado. Quem lançou continua sendo quem envia ao banco,
 * e assim que o aparelho fala com o banco valem os números do banco.
 */
import { z } from 'zod';

const lancamento = z.object({
  id: z.string().min(1).max(100),
  material_id: z.string().min(1).max(60),
  kind: z.enum(['ENTRADA', 'SAIDA', 'AJUSTE']),
  quantity: z.number().finite(),
  reason: z.string().max(500),
  em: z.string().refine((v) => !Number.isNaN(Date.parse(v))),
  autor: z.string().max(200),
  /** Hora do banco em que o lançamento ainda estava na fila de quem lançou: saldo lido do banco antes disso não o inclui. */
  pendente: z.number().finite(),
});
const saldo = z.object({ current_stock: z.number().finite(), visto: z.number().finite(), sku: z.string().max(100), name: z.string().max(300), unit: z.string().max(30) });
const pacote = z.object({
  app: z.literal('vacuum-center'), tipo: z.literal('estoque'), v: z.literal(1),
  de: z.string().max(200), criado: z.number().finite(),
  saldos: z.record(z.string().max(60), saldo),
  lancamentos: z.array(lancamento).max(2000),
});

export type LancamentoEstoque = z.infer<typeof lancamento>;
export type SaldoRecebido = z.infer<typeof saldo>;
export type PacoteEstoque = z.infer<typeof pacote>;
export interface LinhaEstoque { id: string; sku: string; name: string; unit: string; current_stock: number | string }
export interface Recebidos { saldos: Record<string, SaldoRecebido>; lancamentos: LancamentoEstoque[]; de: { nome: string; em: number }[] }
export const SEM_RECEBIDOS: Recebidos = { saldos: {}, lancamentos: [], de: [] };

const arredondar = (n: number) => Math.round(n * 1000) / 1000;
export const efeito = (l: Pick<LancamentoEstoque, 'kind' | 'quantity'>) => (l.kind === 'SAIDA' ? -l.quantity : l.quantity);

/** Monta o pacote: saldos do banco que este aparelho conhece + lançamentos ainda não enviados (meus e os que recebi). */
export function montarPacote(de: string, agora: number, estoque: { linhas: LinhaEstoque[]; visto: number } | null, rec: Recebidos, meus: LancamentoEstoque[]): PacoteEstoque {
  const saldos: Record<string, SaldoRecebido> = { ...rec.saldos };
  for (const m of estoque?.linhas ?? []) {
    if (!saldos[m.id] || saldos[m.id].visto < estoque!.visto) {
      saldos[m.id] = { current_stock: Number(m.current_stock), visto: estoque!.visto, sku: m.sku, name: m.name, unit: m.unit };
    }
  }
  return { app: 'vacuum-center', tipo: 'estoque', v: 1, de, criado: agora, saldos, lancamentos: unir(rec.lancamentos, meus) };
}
/** Só o que mudou, para caber num QR code. */
export function resumirPacote(p: PacoteEstoque): PacoteEstoque {
  const ids = new Set(p.lancamentos.map((l) => l.material_id));
  return { ...p, saldos: Object.fromEntries(Object.entries(p.saldos).filter(([id]) => ids.has(id))) };
}

export function lerPacote(texto: string): PacoteEstoque | null {
  try { const r = pacote.safeParse(JSON.parse(texto.trim())); return r.success ? r.data : null; } catch { return null; }
}

function unir(a: LancamentoEstoque[], b: LancamentoEstoque[]) {
  const m = new Map(a.map((l) => [l.id, l]));
  b.forEach((l) => m.set(l.id, { ...l, pendente: Math.max(l.pendente, m.get(l.id)?.pendente ?? 0) }));
  return [...m.values()].sort((x, y) => Date.parse(x.em) - Date.parse(y.em));
}

/** Junta um pacote ao que já foi recebido: saldo mais novo vale, lançamento repetido entra uma vez só. */
export function juntarRecebidos(rec: Recebidos, p: PacoteEstoque, agora: number): Recebidos {
  const saldos = { ...rec.saldos };
  for (const [id, s] of Object.entries(p.saldos)) {
    // Relógio adiantado no outro aparelho não pode "ganhar" do banco.
    const visto = Math.min(s.visto, agora);
    if (!saldos[id] || saldos[id].visto < visto) saldos[id] = { ...s, visto };
  }
  return { saldos, lancamentos: unir(rec.lancamentos, p.lancamentos.map((l) => ({ ...l, pendente: Math.min(l.pendente, agora) }))), de: [{ nome: p.de, em: agora }, ...rec.de].slice(0, 10) };
}

/**
 * Saldos para mostrar sem o banco. O banco tem prioridade: um lançamento recebido só conta se ainda estava
 * pendente depois da última vez que o saldo veio do banco. Os meus, que ainda estão na fila, contam sempre.
 */
export function aplicarSaldos<T extends { id?: unknown; current_stock?: unknown }>(linhas: T[], visto: number, rec: Recebidos, meus: LancamentoEstoque[]): T[] {
  const minhas = new Set(meus.map((l) => l.id));
  return linhas.map((l) => {
    if (typeof l?.id !== 'string' || l.current_stock === undefined) return l;
    const r = rec.saldos[l.id];
    const maisNovo = r && r.visto > visto;
    const desde = maisNovo ? r.visto : visto;
    let total = maisNovo ? r.current_stock : Number(l.current_stock);
    for (const m of meus) if (m.material_id === l.id) total += efeito(m);
    for (const m of rec.lancamentos) if (m.material_id === l.id && !minhas.has(m.id) && m.pendente > desde) total += efeito(m);
    return { ...l, current_stock: arredondar(total) };
  });
}
