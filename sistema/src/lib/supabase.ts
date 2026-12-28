import { bancoResponde, estaSemConexao, fetchComOffline } from './offline';
import { AuthRetryableFetchError, createClient, FunctionsFetchError, FunctionsHttpError, type PostgrestError } from '@supabase/supabase-js';

const offline = import.meta.env.MODE === 'offline';
// Versão de rede local: o servidor (offline.mjs) repassa a API do banco pela mesma
// origem do app, então celulares e tablets usam o endereço pelo qual abriram o sistema.
const url = offline ? window.location.origin : import.meta.env.VITE_SUPABASE_URL;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  // Falha cedo e de forma clara em vez de requisições silenciosamente quebradas
  throw new Error('Configure VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY no arquivo .env.local');
}
if (import.meta.env.PROD && !offline && !url.startsWith('https://')) {
  throw new Error('Em produção, VITE_SUPABASE_URL deve usar HTTPS');
}

/**
 * Trava da sessão sem o defeito do celular: a trava padrão (navigator.locks) podia ficar
 * presa para sempre quando o app ia para o segundo plano no meio da renovação do login,
 * e aí todas as telas ficavam esperando ("tela branca" até fechar e abrir o app).
 * Esta fila é só desta janela e nunca espera mais que alguns segundos pela anterior.
 */
const filasDaTrava = new Map<string, Promise<unknown>>();
async function travaDaSessao<R>(nome: string, _espera: number, fn: () => Promise<R>): Promise<R> {
  const anterior = filasDaTrava.get(nome) ?? Promise.resolve();
  let liberar!: () => void;
  const minha = new Promise<void>((r) => { liberar = r; });
  filasDaTrava.set(nome, anterior.then(() => minha, () => minha));
  await Promise.race([anterior.catch(() => undefined), new Promise((r) => setTimeout(r, 8_000))]);
  try {
    return await fn();
  } finally {
    liberar();
  }
}

/** Login recusado (venceu, ou o banco trocou de chave): renova uma vez e repete o pedido, sem a pessoa perceber. */
let renovando: Promise<string | null> | null = null;
async function fetchComSessao(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  const r = await fetchComOffline(input, init);
  const endereco = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const enviado = new Headers(init?.headers).get('authorization')?.replace(/^Bearer /i, '');
  if (r.status !== 401 || !enviado || enviado === anonKey || endereco.includes('/auth/v1/')) return r;
  renovando ??= (async () => {
    const atual = (await supabase.auth.getSession()).data.session?.access_token;
    return atual && atual !== enviado ? atual : (await supabase.auth.refreshSession()).data.session?.access_token ?? null;
  })().catch(() => null).finally(() => { renovando = null; });
  const novo = await renovando;
  if (!novo) return r;
  const headers = new Headers(init?.headers);
  headers.set('authorization', `Bearer ${novo}`);
  return fetchComOffline(input, { ...init, headers });
}

export const supabase = createClient(url, anonKey, {
  auth: {
    lock: travaDaSessao,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false, // links de e-mail são tratados explicitamente nas páginas
    flowType: 'pkce',
    storageKey: 'vc-gestao-auth',
  },
  global: { fetch: fetchComSessao },
});

/**
 * Login vencido (vence a cada 15 min) com o banco fora do ar: o cliente do Supabase ficava até 30 segundos tentando
 * renovar antes de CADA consulta, e o app parecia não abrir. Aqui ele pergunta rápido se o banco responde e, se não,
 * segue na hora com os dados do aparelho. A renovação acontece sozinha quando o banco volta.
 */
const sessaoOriginal = supabase.auth.getSession.bind(supabase.auth);
supabase.auth.getSession = async () => {
  let vence = Infinity;
  try { const v = JSON.parse(localStorage.getItem('vc-gestao-auth') ?? 'null'); vence = Number((v?.currentSession ?? v)?.expires_at ?? Infinity) * 1000; } catch { /* sem sessão */ }
  if (vence < Date.now() + 15_000 && !(await bancoResponde())) return { data: { session: null }, error: new AuthRetryableFetchError('Banco fora do ar', 0) };
  return sessaoOriginal();
};

/** "25.000" (como o banco escreve 25 kg) vira "25"; "2.500" vira "2,5": números no jeito brasileiro. */
function numerosBr(msg: string): string {
  return msg.replace(/\b(\d+)\.(\d+)\b/g, (_, i: string, d: string) => {
    const n = Number(`${i}.${d}`);
    return Number.isFinite(n) ? n.toLocaleString('pt-BR', { maximumFractionDigits: 3 }) : `${i}.${d}`;
  });
}

/** Traduz erros do banco para mensagens claras em pt-BR. */
export function dbErrorMessage(error: PostgrestError | Error | null | undefined): string {
  if (!error) return 'Erro desconhecido.';
  const code = 'code' in error ? error.code : undefined;
  switch (code) {
    case '42501':
      return 'Você não tem permissão para esta ação.';
    case '23505':
      return 'Já existe um registro com esses dados (código, SKU ou e-mail duplicado).';
    case '23514':
      return 'Algum valor está fora do permitido. Revise os campos.';
    case '23503':
      return 'Registro vinculado não encontrado ou em uso.';
    case 'PGRST116':
      return 'Registro não encontrado.';
    case 'P0001':
    case 'P0002':
    case '22023':
      return numerosBr(error.message); // mensagens de regra de negócio já em pt-BR
    default:
      if (/Failed to fetch|NetworkError|Load failed|Tempo esgotado|TimeoutError|aborted/i.test(error.message ?? '')) return estaSemConexao()
        ? 'Isto precisa do banco de dados no ar e não foi salvo. Tente de novo quando a conexão voltar.'
        : 'Sem resposta do servidor. Verifique a conexão e tente de novo.';
      if (/^Sem espaço neste aparelho/.test((error.message ?? '').replace(/^Error: /, ''))) return 'Este aparelho está sem espaço: a alteração não foi salva.';
      return 'Não foi possível concluir a operação. Tente novamente.';
  }
}

/** Lança Error com mensagem amigável se a resposta do Supabase tiver erro. */
export function unwrap<T>(res: { data: T | null; error: PostgrestError | null }): T {
  if (res.error) throw new Error(dbErrorMessage(res.error));
  return res.data as T;
}

/** Chama uma Edge Function e devolve o JSON, com erros traduzidos. */
export async function callFunction<T = { message: string }>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke(name, { body });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      try {
        const payload = await error.context.json();
        throw new Error(payload?.error ?? 'Não foi possível concluir a operação.');
      } catch (e) {
        if (e instanceof Error && e.message) throw e;
      }
    }
    if (error instanceof FunctionsFetchError) throw new Error('Sem conexão com o servidor. Tente novamente.');
    throw new Error('Não foi possível concluir a operação.');
  }
  return data as T;
}

