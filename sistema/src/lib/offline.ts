/**
 * Funcionamento sem internet.
 * - Consultas: cada resposta do banco fica guardada no aparelho; sem conexão, o sistema mostra a última versão salva.
 * - Lançamentos: sem conexão, vão para uma fila no aparelho e são enviados sozinhos quando a conexão volta.
 * Usado pelo cliente do Supabase (fetch próprio). Só funciona em endereço seguro (https ou localhost),
 * que é onde o navegador libera o armazenamento do app.
 */

const CACHE = 'vc-dados-v1';
const FILA = 'vc-fila';
const FALHAS = 'vc-fila-falhas';

/** Funções do banco que só leem dados (podem ser mostradas da cópia salva). */
const RPC_LEITURA = /^(get_my_access|my_profile|dashboard_summary|list_[a-z_]+|[a-z_]+_picker|order_progress|portal_list_orders|equipment_overview|report_dataset)$/;
/** Funções do banco que lançam algo e podem esperar a conexão voltar. */
const RPC_FILA = /^(create_stock_request|transition_stock_request|advance_stage)$/;

export interface ItemFila { id: string; usuario: string | null; url: string; method: string; headers: Record<string, string>; body: string | null; em: string; descricao: string }
export interface FalhaFila extends ItemFila { erro: string }

const temCache = () => typeof caches !== 'undefined';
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

async function chaveCache(url: string, body: string | null) {
  if (!body) return url;
  const dig = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  return `${url}${url.includes('?') ? '&' : '?'}__corpo=${Array.from(new Uint8Array(dig)).slice(0, 12).map((b) => b.toString(16).padStart(2, '0')).join('')}`;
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
  if (!rest) return /\/storage\/v1\//.test(url) ? fetch(input, init) : fetchComPrazo(input, init, 15_000);
  const body = typeof init?.body === 'string' ? init.body : null;
  const leitura = method === 'GET' || method === 'HEAD' || (method === 'POST' && !!rpc && RPC_LEITURA.test(rpc));
  const podeFila = !leitura && (rpc ? RPC_FILA.test(rpc) : true) && (body !== null || method === 'DELETE');

  if (leitura) {
    const chave = temCache() ? await chaveCache(url, body) : null;
    try {
      const r = await fetchComPrazo(input, init, 20_000);
      if (r.ok && chave && method !== 'HEAD') {
        const copia = r.clone();
        caches.open(CACHE).then((c) => c.put(chave, copia)).catch(() => {});
      }
      return r;
    } catch (e) {
      if (chave) {
        const salvo = await caches.open(CACHE).then((c) => c.match(chave)).catch(() => undefined);
        if (salvo) { window.dispatchEvent(new Event('vc-sem-conexao')); return salvo; }
      }
      throw e;
    }
  }

  const headers = cabecalhos(init?.headers);
  const enfileirar = () => {
    const item: ItemFila = { id: crypto.randomUUID(), usuario: usuarioDoToken(headers['authorization']), url, method, headers, body, em: new Date().toISOString(), descricao: descrever(method, tabela, rpc) };
    gravar(FILA, [...filaPendente(), item]);
    window.dispatchEvent(new Event('vc-sem-conexao'));
    return respostaFalsa(method, headers, body);
  };
  // Se já há coisas na fila, o novo lançamento entra atrás delas (a ordem importa).
  if (podeFila && (!navigator.onLine || filaPendente().length)) return enfileirar();
  try {
    return await fetchComPrazo(input, init, 30_000);
  } catch (e) {
    if (podeFila) return enfileirar();
    throw e;
  }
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
    for (const item of filaPendente().filter((f) => !f.usuario || f.usuario === eu)) {
      const headers = { ...item.headers };
      if (token) headers['authorization'] = `Bearer ${token}`;
      let r: Response;
      try { r = await fetch(item.url, { method: item.method, headers, body: item.body }); } catch { break; }   // ainda sem conexão
      if (r.status >= 500) break;   // servidor fora: tenta depois
      gravar(FILA, filaPendente().filter((f) => f.id !== item.id));
      if (r.ok) enviados++;
      else {
        falhas++;
        let erro = `Erro ${r.status}`;
        try { const j = await r.json(); erro = j?.message ?? j?.error ?? erro; } catch { /* sem detalhe */ }
        gravar(FALHAS, [...filaFalhas(), { ...item, erro }]);
      }
    }
  } finally { enviando = false; avisar(); }
  return { enviados, falhas };
}

/** Apaga os dados guardados no aparelho (ao sair da conta). */
export async function limparDadosOffline() {
  if (temCache()) await caches.delete(CACHE).catch(() => {});
}
