/**
 * Funcionamento sem internet.
 * - Consultas: cada resposta do banco fica guardada no aparelho; sem conexão, o sistema mostra a última versão salva.
 * - Lançamentos: sem conexão, vão para uma fila no aparelho e são enviados sozinhos quando a conexão volta.
 * - Banco fora do ar (o servidor responde 502/503/504) conta como "sem conexão".
 * Usado pelo cliente do Supabase (fetch próprio). Os dados ficam no IndexedDB do aparelho, que funciona
 * também pelo Wi-Fi do hotspot (http), separados por pessoa.
 */

import { aplicarSaldos, type LancamentoEstoque, type LinhaEstoque, type Recebidos, SEM_RECEBIDOS } from './compartilhar';

const FILA = 'vc-fila';
const FALHAS = 'vc-fila-falhas';

/** Funções do banco que só leem dados (podem ser mostradas da cópia salva). */
const RPC_LEITURA = /^(get_my_access|my_profile|dashboard_summary|list_[a-z_]+|[a-z_]+_picker|order_progress|portal_list_orders|equipment_overview|report_dataset|ponto_dias|ponto_ajustes_listar|ponto_nfc_lista|ponto_totens_lista|work_report_targets|unread_messages_count)$/;
/** Funções do banco que lançam algo e podem esperar a conexão voltar. */
const RPC_FILA = /^(create_stock_request|transition_stock_request|advance_stage)$/;

export interface ItemFila { id: string; usuario: string | null; url: string; method: string; headers: Record<string, string>; body: string | null; em: string; descricao: string;
  /** Versão do registro que o aparelho conhecia (hora do banco) e a tabela principal: o banco confere a prioridade com isso. */
  base?: string; alvo?: string }
export interface FalhaFila extends ItemFila { erro: string }

// ---------- Dados guardados no aparelho (IndexedDB, separados por pessoa) ----------
let usuarioDados: string | null = null;
/** Pessoa cujos dados estão sendo guardados/mostrados (a da sessão, ou a da entrada sem conexão). */
export const definirUsuarioDados = (id: string | null) => { usuarioDados = id; };

interface Guardado { status: number; tipo: string; corpo: string; em: number }
let bancoLocal: Promise<IDBDatabase | null> | null = null;
function abrirBancoLocal(): Promise<IDBDatabase | null> {
  bancoLocal ??= new Promise((ok) => {
    try {
      const r = indexedDB.open('vc-dados', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('respostas');
      r.onsuccess = () => ok(r.result);
      r.onerror = () => ok(null);
      r.onblocked = () => ok(null);
    } catch { ok(null); }
  });
  return bancoLocal;
}
async function guardarResposta(chave: string, v: Guardado) {
  const db = await abrirBancoLocal();
  if (!db) return;
  try { db.transaction('respostas', 'readwrite').objectStore('respostas').put(v, chave); } catch { /* sem espaço */ }
}
async function lerResposta(chave: string): Promise<Guardado | null> {
  const db = await abrirBancoLocal();
  if (!db) return null;
  return new Promise((ok) => {
    try {
      const r = db.transaction('respostas').objectStore('respostas').get(chave);
      r.onsuccess = () => ok((r.result as Guardado | undefined) ?? null);
      r.onerror = () => ok(null);
    } catch { ok(null); }
  });
}
/** Apaga do aparelho os dados de uma pessoa (ou de todas). */
async function apagarRespostas(prefixo: string) {
  const db = await abrirBancoLocal();
  if (!db) return;
  await new Promise<void>((ok) => {
    try {
      const t = db.transaction('respostas', 'readwrite');
      const st = t.objectStore('respostas');
      if (!prefixo) st.clear();
      else st.delete(IDBKeyRange.bound(prefixo, `${prefixo}\uffff`));
      t.oncomplete = () => ok(); t.onerror = () => ok(); t.onabort = () => ok();
    } catch { ok(); }
  });
}

/** Resumo curto do corpo (para a chave): não precisa ser criptográfico, só estável. */
function resumoTexto(t: string): string {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0).toString(16).padStart(8, '0') + (h1 >>> 0).toString(16).padStart(8, '0');
}

/** Banco fora do ar: o servidor do sistema respondeu, mas sem o banco por trás. */
const bancoFora = (r: Response) => r.status === 502 || r.status === 503 || r.status === 504;
// ---------- Hora do servidor (o relógio do aparelho pode estar errado) ----------
const RELOGIO = 'vc-relogio';
let relogio: { dif: number; visto: number } = (() => {
  try { const v = JSON.parse(localStorage.getItem(RELOGIO) ?? 'null'); if (typeof v?.dif === 'number' && typeof v?.visto === 'number') return v; } catch { /* sem registro */ }
  return { dif: 0, visto: 0 };
})();
/** Anota a hora do servidor em cada resposta do banco: é até quando este aparelho está em dia. */
function acertarRelogio(r: Response) {
  const h = Date.parse(r.headers.get('date') ?? '');
  if (!h) return;
  const gravarAgora = h - relogio.visto > 5_000;
  relogio = { dif: h - Date.now(), visto: h };
  if (gravarAgora) try { localStorage.setItem(RELOGIO, JSON.stringify(relogio)); } catch { /* sem espaço */ }
}
/** Agora, na hora do banco. */
export const horaServidor = (local = Date.now()) => local + relogio.dif;
/** Última vez (hora do banco) em que este aparelho falou com o banco; null se nunca. */
export const ultimoContato = () => (relogio.visto ? new Date(relogio.visto) : null);

let semConexao = false;
export const estaSemConexao = () => semConexao || !navigator.onLine;
function marcarConexao(ok: boolean) {
  if (ok && semConexao) { semConexao = false; window.dispatchEvent(new Event('vc-com-conexao')); }
  if (!ok) { semConexao = true; window.dispatchEvent(new Event('vc-sem-conexao')); }
}

/** O banco responde agora? (pergunta rápida; a resposta vale por alguns segundos) */
let sondagem: { em: number; ok: Promise<boolean> } | null = null;
export function bancoResponde(): Promise<boolean> {
  if (!navigator.onLine) return Promise.resolve(false);
  if (!sondagem || Date.now() - sondagem.em > 5_000) {
    const ok = fetchComPrazo('/auth/v1/health', { cache: 'no-store' }, 4_000).then((r) => r.status < 500, () => false);
    sondagem = { em: Date.now(), ok };
  }
  return sondagem.ok;
}

const avisar = () => window.dispatchEvent(new Event('vc-fila'));

function ler<T>(k: string): T[] { try { const v = JSON.parse(localStorage.getItem(k) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } }
function gravar(k: string, v: unknown[]) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem espaço */ } avisar(); }
export const filaPendente = () => ler<ItemFila>(FILA);
export const filaFalhas = () => ler<FalhaFila>(FALHAS);
export const descartarFalha = (id: string) => gravar(FALHAS, filaFalhas().filter((f) => f.id !== id));

/** Usuário dono do lançamento (do token), para só ele enviar o que lançou. */
function usuarioDoToken(auth: string | undefined): string | null {
  try { return JSON.parse(atob((auth ?? '').split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub ?? null; } catch { return null; }
}

function rota(url: string) {
  const u = new URL(url, location.origin);
  const rest = u.pathname.match(/\/rest\/v1\/(rpc\/)?([^/?]+)/);
  return { u, rest: !!rest, rpc: rest?.[1] ? rest[2] : null, tabela: rest && !rest[1] ? rest[2] : null };
}

function cabecalhos(h: HeadersInit | undefined): Record<string, string> {
  const o: Record<string, string> = {};
  new Headers(h).forEach((v, k) => { o[k] = v; });
  return o;
}

const diaLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
function chaveCache(url: string, body: string | null) {
  const u = new URL(url, location.origin);
  // Período contado a partir de agora: a chave guarda "últimas N horas" / "até hoje", senão a cópia nunca seria achada depois.
  u.searchParams.forEach((v, k) => {
    const h = k === 'recorded_at' && /^gte\.(\d{4}-.+Z)$/.exec(v)?.[1];
    if (h) u.searchParams.set(k, `ultimas.${Math.round((Date.now() - Date.parse(h)) / 3600_000)}h`);
  });
  if (u.pathname.endsWith('/expenses')) u.search = u.search.replace(`lte.${diaLocal()}`, 'ate.hoje');
  return `${usuarioDados ?? '-'}|${u.pathname}${u.search}${body ? `#${resumoTexto(body)}` : ''}`;
}

const NOMES: Record<string, string> = {
  create_stock_request: 'Requisição de material', transition_stock_request: 'Andamento de requisição', advance_stage: 'Etapa de produção',
};
const TABELAS: Record<string, string> = {
  customers: 'clientes', customer_machines: 'máquinas do cliente', departments: 'setores', equipment: 'equipamentos', expenses: 'gastos',
  job_functions: 'funções', maintenance_orders: 'manutenção', materials: 'materiais', notifications: 'notificações',
  payroll_payments: 'pagamentos', production_cost_entries: 'custos', production_orders: 'ordens de produção', production_stages: 'etapas',
  sales_order_items: 'itens do pedido', sales_orders: 'pedidos', stock_movements: 'movimentações de estoque',
  stock_request_items: 'itens da requisição', stock_requests: 'requisições', tooling: 'ferramental', tooling_movements: 'movimentações de ferramental',
  profiles: 'perfis', system_settings: 'configurações',
};
function descrever(method: string, tabela: string | null, rpc: string | null) {
  if (rpc) return NOMES[rpc] ?? rpc;
  const acao = method === 'POST' ? 'Novo registro' : method === 'DELETE' ? 'Exclusão' : 'Alteração';
  return `${acao} em ${TABELAS[tabela ?? ''] ?? (tabela ?? '').replace(/_/g, ' ')}`;
}

function respostaFalsa(method: string, headers: Record<string, string>, body: string | null) {
  const prefer = headers['prefer'] ?? '';
  const umObjeto = (headers['accept'] ?? '').includes('vnd.pgrst.object');
  if (!prefer.includes('return=representation') || method === 'DELETE') return new Response(null, { status: 204, headers: { 'x-vc-fila': '1' } });
  let dado: unknown = null;
  try { dado = body ? JSON.parse(body) : null; } catch { /* corpo não-JSON */ }
  const lista = Array.isArray(dado) ? dado : dado ? [dado] : [];
  return new Response(JSON.stringify(umObjeto ? lista[0] ?? null : lista), { status: 201, headers: { 'content-type': 'application/json', 'x-vc-fila': '1' } });
}

/**
 * fetch com prazo: no celular, ao voltar do segundo plano, a primeira conexão às vezes
 * fica "pendurada" e a tela esperava para sempre. Passado o prazo, desiste e tenta de novo
 * (ou usa o que está guardado no aparelho). Envio de arquivos (storage) não tem prazo.
 */
function fetchComPrazo(input: RequestInfo | URL, init: RequestInit | undefined, ms: number): Promise<Response> {
  const ctrl = new AbortController();
  const externo = init?.signal;
  if (externo) {
    if (externo.aborted) ctrl.abort(externo.reason);
    else externo.addEventListener('abort', () => ctrl.abort(externo.reason), { once: true });
  }
  const t = window.setTimeout(() => ctrl.abort(new DOMException('Tempo esgotado', 'TimeoutError')), ms);
  return fetch(input, { ...init, signal: ctrl.signal }).finally(() => window.clearTimeout(t));
}

/** fetch usado pelo Supabase: guarda leituras e põe lançamentos na fila quando não há conexão. */
export async function fetchComOffline(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const { rest, rpc, tabela } = rota(url);
  if (!rest) {
    if (/\/storage\/v1\//.test(url)) return fetch(input, init);
    const r = await fetchComPrazo(input, init, 15_000);
    // Serviço de login no ar, mas sem o banco por trás (500): é "fora do ar", não motivo para encerrar a sessão do aparelho.
    return r.status === 500 && url.includes('/auth/v1/token') ? new Response(r.body, { status: 503, headers: r.headers }) : r;
  }
  const body = typeof init?.body === 'string' ? init.body : null;
  const leitura = method === 'GET' || method === 'HEAD' || (method === 'POST' && !!rpc && RPC_LEITURA.test(rpc));
  const podeFila = !leitura && (rpc ? RPC_FILA.test(rpc) : true) && (body !== null || method === 'DELETE');

  // Login vencido e banco fora do ar: nem tenta a rede, vale o que está no aparelho.
  const semLogin = !!usuarioDados && !usuarioDoToken(cabecalhos(init?.headers)['authorization']);

  if (leitura) {
    const chave = chaveCache(url, body);
    const doAparelho = async () => {
      const g = await lerResposta(chave);
      if (!g) return null;
      marcarConexao(false);
      if (tabela === 'materials') g.corpo = comSaldosProvisorios(g.corpo, horaServidor(g.em));
      return new Response(g.corpo, { status: g.status, headers: { 'content-type': g.tipo, 'x-vc-guardado': '1' } });
    };
    let r: Response;
    try {
      if (semLogin) throw new TypeError('Failed to fetch');
      // Com cópia no aparelho não vale a pena esperar muito por uma rede que não responde.
      const temCopia = !!(await lerResposta(chave));
      r = await fetchComPrazo(input, init, temCopia ? (semConexao ? 4_000 : 8_000) : 20_000);
    } catch (e) {
      const salvo = await doAparelho();
      if (salvo) return salvo;
      marcarConexao(false);
      throw e;
    }
    if (bancoFora(r)) {
      const salvo = await doAparelho();
      if (salvo) return salvo;
      marcarConexao(false);
      return r;
    }
    marcarConexao(true); acertarRelogio(r);
    if (r.ok && method !== 'HEAD' && usuarioDados) {
      const copia = r.clone();
      copia.text().then((corpo) => guardarResposta(chave, { status: r.status, tipo: r.headers.get('content-type') ?? 'application/json', corpo, em: Date.now() })).catch(() => {});
    }
    return r;
  }

  const headers = cabecalhos(init?.headers);
  const enfileirar = () => {
    const item: ItemFila = { id: idNovo(), usuario: usuarioDoToken(headers['authorization']) ?? usuarioDados, url, method, headers, body, em: new Date(horaServidor()).toISOString(), descricao: descrever(method, tabela, rpc),
      base: relogio.visto ? new Date(relogio.visto).toISOString() : undefined, alvo: tabela ?? ALVO_RPC[rpc ?? ''] };
    gravar(FILA, [...filaPendente(), item]);
    void anotarVersao(item);
    window.dispatchEvent(new Event('vc-sem-conexao'));
    return respostaFalsa(method, headers, body);
  };
  // Se já há coisas na fila, o novo lançamento entra atrás delas (a ordem importa).
  if (semLogin && !podeFila) { marcarConexao(false); throw new TypeError('Failed to fetch'); }
  if (podeFila && (semLogin || !navigator.onLine || filaPendente().some((f) => !f.usuario || f.usuario === usuarioDados))) return enfileirar();
  try {
    const r = await fetchComPrazo(input, init, 30_000);
    if (bancoFora(r)) { if (podeFila) return enfileirar(); marcarConexao(false); return r; }
    marcarConexao(true); acertarRelogio(r);
    return r;
  } catch (e) {
    if (podeFila) return enfileirar();
    marcarConexao(false);
    throw e;
  }
}

/** Identificador novo (crypto.randomUUID só existe em endereço seguro; pelo hotspot é http). */
function idNovo(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

/** Tabela principal de cada função que entra na fila. */
const ALVO_RPC: Record<string, string> = { transition_stock_request: 'stock_requests', advance_stage: 'production_stages', create_stock_request: 'stock_requests' };

/** Todas as respostas guardadas de uma tabela, da pessoa atual. */
async function guardadasDe(tabela: string): Promise<Guardado[]> {
  const db = await abrirBancoLocal();
  if (!db) return [];
  const p = `${usuarioDados ?? '-'}|/rest/v1/${tabela}?`;
  return new Promise((ok) => {
    try {
      const r = db.transaction('respostas').objectStore('respostas').getAll(IDBKeyRange.bound(p, `${p}\uffff`));
      r.onsuccess = () => ok(r.result as Guardado[]); r.onerror = () => ok([]);
    } catch { ok([]); }
  });
}
const linhasDe = (g: Guardado): Record<string, unknown>[] => { try { const v = JSON.parse(g.corpo); return Array.isArray(v) ? v : v ? [v] : []; } catch { return []; } };

/** Registro mudado por um lançamento (id do filtro ou do corpo da função). */
function registroDoItem(i: ItemFila): string | null {
  const f = new URL(i.url, location.origin).searchParams.get('id');
  if (f?.startsWith('eq.')) return f.slice(3);
  try { const c = JSON.parse(i.body ?? 'null'); return c?.p_request_id ?? c?.p_stage_id ?? null; } catch { return null; }
}
/** Troca a "última conversa com o banco" pela versão exata do registro que estava na tela, se ela estiver guardada. */
async function anotarVersao(item: ItemFila) {
  const id = registroDoItem(item);
  if (!id || !item.alvo) return;
  let versao = '';
  for (const g of await guardadasDe(item.alvo)) for (const l of linhasDe(g)) {
    if (l.id === id && typeof l.updated_at === 'string' && l.updated_at > versao) versao = l.updated_at;
  }
  if (versao) gravar(FILA, filaPendente().map((f) => (f.id === item.id ? { ...f, base: versao } : f)));
}

// ---------- Estoque compartilhado entre aparelhos (provisório, até falar com o banco) ----------
const chaveRecebidos = () => `vc-recebidos:${usuarioDados ?? '-'}`;
export function lerRecebidos(): Recebidos {
  try { const v = JSON.parse(localStorage.getItem(chaveRecebidos()) ?? 'null'); return v?.saldos && Array.isArray(v?.lancamentos) ? v : SEM_RECEBIDOS; } catch { return SEM_RECEBIDOS; }
}
export function gravarRecebidos(r: Recebidos) {
  localStorage.setItem(chaveRecebidos(), JSON.stringify(r)); avisar();
}
export const limparRecebidos = () => { localStorage.removeItem(chaveRecebidos()); avisar(); };

/** Movimentações de estoque que este aparelho lançou e ainda não enviou. */
export function movimentosNaFila(autor = ''): LancamentoEstoque[] {
  return filaPendente().filter((i) => i.usuario === usuarioDados && i.method === 'POST' && i.alvo === 'stock_movements').flatMap((i) => {
    let c: unknown = null;
    try { c = JSON.parse(i.body ?? 'null'); } catch { /* corpo inválido */ }
    return (Array.isArray(c) ? c : c ? [c] : []).map((m, n) => ({
      id: `${i.id}:${n}`, material_id: String(m.material_id), kind: m.kind, quantity: Number(m.quantity), reason: String(m.reason ?? ''), em: i.em, autor, pendente: horaServidor(),
    }));
  });
}
function comSaldosProvisorios(corpo: string, visto: number): string {
  const rec = lerRecebidos(), meus = movimentosNaFila();
  if (!meus.length && !rec.lancamentos.length && !Object.keys(rec.saldos).length) return corpo;
  try {
    const v = JSON.parse(corpo);
    return Array.isArray(v) ? JSON.stringify(aplicarSaldos(v, visto, rec, meus)) : corpo;
  } catch { return corpo; }
}
/** Estoque guardado neste aparelho, como veio do banco (sem os provisórios). */
export async function estoqueGuardado(): Promise<{ linhas: LinhaEstoque[]; visto: number } | null> {
  const listas = (await guardadasDe('materials')).map((g) => ({ g, l: linhasDe(g) as unknown as LinhaEstoque[] }))
    .filter((x) => x.l.length > 0 && x.l.every((m) => m.current_stock !== undefined && !!m.id && !!m.sku));
  const melhor = listas.sort((a, b) => b.l.length - a.l.length || b.g.em - a.g.em)[0];
  return melhor ? { linhas: melhor.l, visto: horaServidor(melhor.g.em) } : null;
}

let enviando = false;
/** Envia a fila, na ordem. Devolve quantos foram enviados. */
export async function enviarFila(tokenAtual: () => Promise<string | null>): Promise<{ enviados: number; falhas: number }> {
  if (enviando || !filaPendente().length) return { enviados: 0, falhas: 0 };
  enviando = true;
  let enviados = 0, falhas = 0;
  try {
    const token = await tokenAtual();
    const eu = usuarioDoToken(token ? `Bearer ${token}` : undefined);
    if (!eu) return { enviados: 0, falhas: 0 };   // sem sessão de verdade (entrada sem conexão): espera
    for (const item of filaPendente().filter((f) => !f.usuario || f.usuario === eu)) {
      const headers = { ...item.headers };
      if (token) headers['authorization'] = `Bearer ${token}`;
      // O banco usa isto para dar preferência a quem está conectado e ao responsável do setor (e não repetir envio).
      headers['x-vc-offline'] = JSON.stringify({ id: item.id, em: item.em, base: item.base, t: item.alvo });
      let r: Response;
      try { r = await fetch(item.url, { method: item.method, headers, body: item.body }); } catch { break; }   // ainda sem conexão
      if (r.status >= 500 || r.status === 401) break;   // servidor fora ou login vencido: tenta depois
      gravar(FILA, filaPendente().filter((f) => f.id !== item.id));
      let erro = `Erro ${r.status}`, codigo = '';
      if (!r.ok) try { const j = await r.json(); erro = j?.message ?? j?.error ?? erro; codigo = j?.code ?? ''; } catch { /* sem detalhe */ }
      if (r.ok || codigo === 'VC001') enviados++;   // VC001: já tinha chegado (a resposta se perdeu)
      else {
        falhas++;
        gravar(FALHAS, [...filaFalhas(), { ...item, erro }]);
      }
    }
  } finally { enviando = false; avisar(); }
  return { enviados, falhas };
}

/** Apaga os dados guardados no aparelho: de uma pessoa (ao sair da conta) ou de todas. */
export async function limparDadosOffline(usuario?: string | null) {
  if (typeof caches !== 'undefined') await caches.delete('vc-dados-v1').catch(() => {});   // formato antigo
  await apagarRespostas(usuario ? `${usuario}|` : '');
  try { if (usuario) localStorage.removeItem(`vc-recebidos:${usuario}`); } catch { /* ok */ }
}
