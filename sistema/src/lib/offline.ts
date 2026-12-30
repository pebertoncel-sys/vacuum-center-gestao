/**
 * Funcionamento sem internet.
 * - Consultas: cada resposta do banco fica guardada no aparelho; sem conexão, o sistema mostra a última versão salva.
 * - Lançamentos: sem conexão, vão para uma fila no aparelho e são enviados sozinhos quando a conexão volta.
 * - Banco fora do ar (o servidor responde 502/503/504) conta como "sem conexão".
 * Usado pelo cliente do Supabase (fetch próprio). Os dados ficam no IndexedDB do aparelho, que funciona
 * também pelo Wi-Fi do hotspot (http), separados por pessoa.
 */

import { ACEITA_ID, aplicarPendentes, criadoAqui, efeitoNoSaldo, FUNCOES_FILA, LISTAS, type Linha, type MovimentoAntes, SEM_NUMERO, usaIdNumero } from './pendentes';
import { anotarEntrada, definirPessoaDaRede, lugarAtivo, noEndereco, procurarReserva, renovarPeloPasse } from './reserva';
import { aplicarSaldos, type LancamentoEstoque, type LinhaEstoque, type Recebidos, SEM_RECEBIDOS } from './compartilhar';

const FILA = 'vc-fila';
const FALHAS = 'vc-fila-falhas';

/** Funções do banco que só leem dados (podem ser mostradas da cópia salva). */
const RPC_LEITURA = /^(get_my_access|my_profile|dashboard_summary|list_[a-z_]+|[a-z_]+_picker|order_progress|portal_list_orders|equipment_overview|report_dataset|ponto_dias|ponto_ajustes_listar|ponto_nfc_lista|ponto_totens_lista|work_report_targets|unread_messages_count)$/;

export interface ItemFila { id: string; usuario: string | null; url: string; method: string; headers: Record<string, string>; body: string | null; em: string; descricao: string;
  /** Versão do registro que o aparelho conhecia (hora do banco) e a tabela principal: o banco confere a prioridade com isso. */
  base?: string; alvo?: string;
  /** Movimentação de estoque como estava antes da correção, para o saldo mostrado bater. */
  antes?: MovimentoAntes }
export interface FalhaFila extends ItemFila { erro: string }

// ---------- Dados guardados no aparelho (IndexedDB, separados por pessoa) ----------
let usuarioDados: string | null = null;
/** Pessoa cujos dados estão sendo guardados/mostrados (a da sessão, ou a da entrada sem conexão). */
export const definirUsuarioDados = (id: string | null) => { usuarioDados = id; definirPessoaDaRede(id); };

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
    const responde = () => fetchComPrazo('/auth/v1/health', { cache: 'no-store' }, 4_000).then((r) => r.status < 500, () => false);
    // Central fora do ar: vale a máquina reserva da rede, se houver.
    const ok = responde().then(async (v) => v || ((await procurarReserva()) && responde()));
    sondagem = { em: Date.now(), ok };
  }
  return sondagem.ok;
}

if (typeof window !== 'undefined') window.addEventListener('vc-rede', () => { sondagem = null; });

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

const TABELAS: Record<string, string> = {
  customers: 'clientes', customer_machines: 'máquinas do cliente', departments: 'setores', equipment: 'equipamentos', expenses: 'gastos',
  job_functions: 'funções', maintenance_orders: 'manutenção', materials: 'materiais', notifications: 'notificações',
  payroll_payments: 'pagamentos', production_cost_entries: 'custos', production_orders: 'ordens de produção', production_stages: 'etapas',
  sales_order_items: 'itens do pedido', sales_orders: 'pedidos', stock_movements: 'movimentações de estoque',
  stock_request_items: 'itens da requisição', stock_requests: 'requisições', tooling: 'ferramental', tooling_movements: 'movimentações de ferramental',
  profiles: 'perfis', system_settings: 'configurações',
};
function descrever(method: string, tabela: string | null, rpc: string | null) {
  if (rpc) return FUNCOES_FILA[rpc]?.nome ?? rpc;
  const acao = method === 'POST' ? 'Novo registro' : method === 'DELETE' ? 'Exclusão' : 'Alteração';
  return `${acao} em ${TABELAS[tabela ?? ''] ?? (tabela ?? '').replace(/_/g, ' ')}`;
}

/** Ids que só existem na resposta provisória: nada pode ser ligado a eles até o banco dar o verdadeiro. */
const provisorios = new Set<string>();
/** Resposta de uma função que ficou na fila, no formato que as telas esperam. */
function respostaDaFuncao(rpc: string, body: string | null) {
  let c: Record<string, unknown> = {};
  try { c = JSON.parse(body ?? '{}') ?? {}; } catch { /* sem parâmetros */ }
  const id = idNovo();
  let v: unknown = null;
  if (rpc === 'remove_material') v = c.p_modo === 'DESATIVAR' ? 'DESATIVADO' : 'EXCLUIDO';
  else if (rpc === 'admin_delete_records') v = Array.isArray(c.p_ids) ? c.p_ids.length : 0;
  else if (rpc === 'create_task') { provisorios.add(id); v = id; }
  else if (/^(create_stock_request|release_item_to_production|submit_work_report)$/.test(rpc)) { provisorios.add(id); v = { id, code: SEM_NUMERO }; }
  else if (rpc === 'resubmit_work_report') v = { id: c.p_id };
  return new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json', 'x-vc-fila': '1' } });
}

function respostaFalsa(method: string, headers: Record<string, string>, body: string | null, extra: Record<string, unknown>) {
  const prefer = headers['prefer'] ?? '';
  const umObjeto = (headers['accept'] ?? '').includes('vnd.pgrst.object');
  if (!prefer.includes('return=representation') ) return new Response(null, { status: 204, headers: { 'x-vc-fila': '1' } });
  if (method === 'DELETE') return new Response(JSON.stringify([extra]), { status: 200, headers: { 'content-type': 'application/json', 'x-vc-fila': '1' } });
  let dado: unknown = null;
  try { dado = body ? JSON.parse(body) : null; } catch { /* corpo não-JSON */ }
  const lista = (Array.isArray(dado) ? dado : dado ? [dado] : []).map((d) => ({ ...extra, ...d }));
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
  // O servidor caiu e o app já passou para outro: não fica esperando a resposta que não vem.
  const caiu = () => ctrl.abort(new DOMException('O servidor caiu', 'AbortError'));
  window.addEventListener('vc-rede-caiu', caiu);
  return fetch(typeof input === 'string' || input instanceof URL ? noEndereco(String(input)) : input, { ...init, signal: ctrl.signal })
    .finally(() => { window.clearTimeout(t); window.removeEventListener('vc-rede-caiu', caiu); });
}

/** O pedido falhou: há outro servidor para tentar? (já trocou enquanto esperava, ou troca agora) */
const temOutro = async (antes: string) => lugarAtivo() !== antes || procurarReserva();

/** fetch usado pelo Supabase: guarda leituras e põe lançamentos na fila quando não há conexão. */
export async function fetchComOffline(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase();
  const { rest, rpc, tabela } = rota(url);
  if (!rest) {
    if (/\/storage\/v1\//.test(url)) return fetch(noEndereco(url), init);
    const antes = lugarAtivo();
    let r: Response | null = await renovarPeloPasse(url, init), falha: unknown = null;
    if (!r) try { r = await fetchComPrazo(input, init, 15_000); } catch (e) { falha = e; }
    if ((!r || r.status >= 500) && url.includes('/auth/v1/token') && await temOutro(antes)) r = await renovarPeloPasse(url, init) ?? await fetchComPrazo(input, init, 15_000);
    if (!r) throw falha;
    anotarEntrada(url, r);
    // Serviço de login no ar, mas sem o banco por trás (500): é "fora do ar", não motivo para encerrar a sessão do aparelho.
    return r.status === 500 && url.includes('/auth/v1/token') ? new Response(r.body, { status: 503, headers: r.headers }) : r;
  }
  let body = typeof init?.body === 'string' ? init.body : null;
  const leitura = method === 'GET' || method === 'HEAD' || (method === 'POST' && !!rpc && RPC_LEITURA.test(rpc));
  const podeFila = !leitura && (rpc ? rpc in FUNCOES_FILA : true) && ![...provisorios].some((id) => body?.includes(id)) && (body !== null || method === 'DELETE');

  // Login vencido e banco fora do ar: nem tenta a rede, vale o que está no aparelho.
  const semLogin = !!usuarioDados && !usuarioDoToken(cabecalhos(init?.headers)['authorization']);

  if (leitura) {
    const chave = chaveCache(url, body);
    const doAparelho = async () => {
      let g = await lerResposta(chave);
      const minha = filaPendente().filter((f) => !f.usuario || f.usuario === usuarioDados);
      // Registro criado neste aparelho e ainda não enviado: não há cópia dele, a tela é montada com o que está na fila.
      const novo = !g && /[=.]([0-9a-f-]{36})(&|$)/.exec(decodeURIComponent(url))?.[1];
      if (novo && tabela && minha.some((f) => f.method === 'POST' && !f.url.includes('/rpc/') && f.body?.includes(`"id":"${novo}"`))) g = { status: 200, tipo: 'application/json', corpo: '', em: Date.now() };
      if (!g && rpc === 'order_progress' && minha.some((f) => f.alvo === 'sales_orders' && f.body?.includes(`"id":"${JSON.parse(body ?? '{}').p_order_id}"`))) g = { status: 200, tipo: 'application/json', corpo: '{"items":[]}', em: Date.now() };
      if (!g) return null;
      marcarConexao(false);
      if (minha.length && method !== 'HEAD') {
        const achar = await buscador();
        g.corpo = aplicarPendentes(url, g.corpo || null, minha, achar, body) ?? '[]';
        if ((cabecalhos(init?.headers)['accept'] ?? '').includes('vnd.pgrst.object') && g.corpo.startsWith('[')) g.corpo = JSON.stringify(JSON.parse(g.corpo)[0] ?? null);
      }
      if (tabela === 'materials') g.corpo = comSaldosProvisorios(g.corpo, horaServidor(g.em));
      return new Response(g.corpo, { status: g.status, headers: { 'content-type': g.tipo, 'x-vc-guardado': '1' } });
    };
    let r: Response;
    // Com cópia no aparelho não vale a pena esperar muito por uma rede que não responde.
    const temCopia = !!(await lerResposta(chave));
    const pedir = () => fetchComPrazo(input, init, temCopia ? (semConexao ? 4_000 : 8_000) : 20_000);
    try {
      if (semLogin) throw new TypeError('Failed to fetch');
      const antes = lugarAtivo();
      try { r = await pedir(); } catch (e) { if (!(await temOutro(antes))) throw e; r = await pedir(); }
      if (bancoFora(r) && await temOutro(antes)) r = await pedir();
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
  const enfileirar = async () => {
    // Mexer em algo criado aqui e ainda não enviado: muda o próprio lançamento, sem criar outro.
    const alterado = mexerNoCriadoAqui(tabela, rpc, method, url, body);
    if (alterado) { window.dispatchEvent(new Event('vc-guardado')); return rpc ? respostaDaFuncao(rpc, body) : respostaFalsa(method, headers, body, { id: alterado }); }
    // Registro novo já sai com o id, para dar para abrir e completar antes de chegar ao banco.
    if (method === 'POST' && tabela && ACEITA_ID.test(tabela) && body) try {
      const d = JSON.parse(body);
      body = JSON.stringify(Array.isArray(d) ? d.map((x) => ({ id: idNovo(), ...x })) : { id: idNovo(), ...d });
    } catch { /* corpo não-JSON: segue como veio */ }
    const antes = rpc?.endsWith('_stock_movement') ? await movimentoGuardado(body) : undefined;
    const item: ItemFila = { antes, id: idNovo(), usuario: usuarioDoToken(headers['authorization']) ?? usuarioDados, url, method, headers, body, em: new Date(horaServidor()).toISOString(), descricao: descrever(method, tabela, rpc),
      base: relogio.visto ? new Date(relogio.visto).toISOString() : undefined, alvo: tabela ?? (rpc === 'admin_delete_records' ? JSON.parse(body ?? '{}').p_table : FUNCOES_FILA[rpc ?? '']?.alvo) };
    gravar(FILA, [...filaPendente(), item]);
    if (!filaPendente().some((f) => f.id === item.id)) throw new Error('Sem espaço neste aparelho para guardar a alteração.');
    await anotarVersao(item);
    window.dispatchEvent(new Event('vc-sem-conexao'));
    window.dispatchEvent(new Event('vc-guardado'));
    if (rpc) return respostaDaFuncao(rpc, body);
    return respostaFalsa(method, headers, body, { id: registroDoItem(item), ...(method === 'POST' ? { code: SEM_NUMERO } : {}) });
  };
  // Se já há coisas na fila, o novo lançamento entra atrás delas (a ordem importa).
  if (semLogin && !podeFila) { marcarConexao(false); throw new TypeError('Failed to fetch'); }
  if (podeFila && (semLogin || !navigator.onLine || filaPendente().some((f) => !f.usuario || f.usuario === usuarioDados) || (semConexao && !(await bancoResponde())))) return enfileirar();
  try {
    const r = await fetchComPrazo(input, init, 30_000);
    if (bancoFora(r)) { void procurarReserva(); if (podeFila) return enfileirar(); marcarConexao(false); return r; }
    marcarConexao(true); acertarRelogio(r);
    return r;
  } catch (e) {
    void procurarReserva();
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

/** Muda ou retira da fila um registro criado aqui que ainda não foi enviado. Devolve o id, ou null se não for o caso. */
function mexerNoCriadoAqui(tabela: string | null, rpc: string | null, method: string, url: string, body: string | null): string | null {
  // Enquanto a fila está sendo enviada o lançamento pode já ter saído: vai como alteração normal, atrás dele.
  if (enviando || method === 'POST' && !rpc) return null;
  let c: Record<string, unknown> = {};
  try { c = JSON.parse(body ?? '{}') ?? {}; } catch { return null; }
  const fila = filaPendente().filter((f) => f.usuario === usuarioDados);
  let alvo = tabela, id = new URL(url, location.origin).searchParams.get('id')?.replace(/^eq\./, '') ?? '', muda: Record<string, unknown> | null = method === 'DELETE' ? null : c;
  if (rpc === 'update_stock_movement') { alvo = 'stock_movements'; id = String(c.p_movement_id); muda = { quantity: c.p_quantity, reason: c.p_reason, reference: c.p_reference ?? null }; }
  else if (rpc === 'delete_stock_movement' || rpc === 'reverse_stock_movement') { alvo = 'stock_movements'; id = String(c.p_movement_id); muda = null; }
  else if (rpc) return null;
  const achado = alvo && id ? criadoAqui(fila, alvo, id) : null;
  // Registro com id de verdade pode ter outros lançamentos ligados a ele: a exclusão segue atrás, na ordem.
  if (!achado || (!muda && !usaIdNumero(alvo!))) return null;
  const d = JSON.parse(achado.item.body ?? 'null');
  const novo = Array.isArray(d) ? d.flatMap((x, n) => (n !== achado.n ? [x] : muda ? [{ ...x, ...muda }] : [])) : muda ? { ...d, ...muda } : null;
  gravar(FILA, filaPendente().flatMap((f) => (f.id !== achado.item.id ? [f] : novo && (!Array.isArray(novo) || novo.length) ? [{ ...f, body: JSON.stringify(novo) }] : [])));
  return id;
}
/** Movimentação como está na cópia deste aparelho. */
async function movimentoGuardado(body: string | null): Promise<MovimentoAntes | undefined> {
  const id = JSON.parse(body ?? '{}').p_movement_id;
  const l = (await guardadasDe('stock_movements')).flatMap(linhasDe).find((x) => x.id === id);
  if (!l) return undefined;
  // Corrigida mais de uma vez sem conexão: conta a partir da última correção.
  const ult = filaPendente().filter((f) => f.antes && f.url.includes('/rpc/update_stock_movement') && JSON.parse(f.body ?? '{}').p_movement_id === id).pop();
  return { material_id: String(l.material_id), kind: l.kind as MovimentoAntes['kind'], quantity: Number(ult ? JSON.parse(ult.body!).p_quantity : l.quantity) };
}
/** Acha um registro de outra tabela na cópia, para as listas mostrarem o nome certo. */
async function buscador(): Promise<(tabela: string, id: unknown) => Linha | null> {
  const minha = filaPendente(), usadas = ['customers', 'machine_models', 'departments', 'job_functions', 'production_orders', 'customer_machines', 'profiles'];
  const mapa = new Map<string, Linha>();
  await Promise.all(usadas.map(async (t) => {
    const listas = await guardadasDe(t);
    for (const [f, tab] of Object.entries(LISTAS)) if (tab === t) listas.push(...await guardadasDe(`rpc/${f}`));
    for (const l of listas.flatMap(linhasDe)) if (l.id) mapa.set(`${t}|${l.id}`, { ...mapa.get(`${t}|${l.id}`), ...l });
  }));
  return (t, id) => {
    const novo = criadoAqui(minha, t, String(id));
    if (novo) { const d = JSON.parse(novo.item.body ?? 'null'); return Array.isArray(d) ? d[novo.n] : d; }
    return mapa.get(`${t}|${id}`) ?? null;
  };
}

/** Todas as respostas guardadas de uma tabela, da pessoa atual. */
async function guardadasDe(tabela: string): Promise<Guardado[]> {
  const db = await abrirBancoLocal();
  if (!db) return [];
  const p = `${usuarioDados ?? '-'}|/rest/v1/${tabela}`;   // termina em ? (tabela), # ou nada (função)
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
  try { const c = JSON.parse(i.body ?? 'null'); return c?.p_request_id ?? c?.p_stage_id ?? c?.p_material_id ?? c?.p_task ?? c?.p_id ?? c?.p_employee_id ?? (c?.p_ids?.length === 1 ? c.p_ids[0] : null) ?? (Array.isArray(c) ? null : c?.id) ?? null; } catch { return null; }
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
    if (i.url.includes('/rpc/')) {
      const e = efeitoNoSaldo(i);
      return e ? [{ ...e, id: `${i.id}:0`, em: i.em, autor, pendente: horaServidor() }] : [];
    }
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
      // Com prazo: um envio pendurado deixaria a fila parada até fechar o app. Repetir é seguro (o banco reconhece o que já chegou).
      try { r = await fetchComPrazo(item.url, { method: item.method, headers, body: item.body }, 20_000); } catch { void procurarReserva(); break; }   // ainda sem conexão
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
