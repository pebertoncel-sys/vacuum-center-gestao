/**
 * Banco reserva: quando o banco central cai, o app passa a usar outra máquina da rede de bancos, que tem a cópia dos
 * dados. Quando o central volta (e já recebeu o que foi feito na reserva), o app retorna para ele sozinho.
 * O cliente do Supabase continua achando que fala com o central: a troca de endereço acontece aqui, em cada pedido.
 */
interface Maquina { nome: string; url: string }
const LISTA = 'vc-rede-maquinas', PASSES = 'vc-rede-passes', ATIVA = 'vc-rede-ativa', DA_RESERVA = 'vc-rede-sessao';

function ler<T>(k: string, padrao: T): T { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T | null) ?? padrao; } catch { return padrao; } }
function gravar(k: string, v: unknown) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem espaço */ } }

let ativa: Maquina | null = typeof localStorage === 'undefined' ? null : ler<Maquina | null>(ATIVA, null);
/** Máquina reserva em uso agora (null = banco central). */
export const reservaAtiva = () => ativa;
const avisar = () => window.dispatchEvent(new Event('vc-rede'));
function usar(m: Maquina | null) { ativa = m; gravar(ATIVA, m); avisar(); }
// Outra aba trocou: esta acompanha.
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === ATIVA) { ativa = ler<Maquina | null>(ATIVA, null); avisar(); } });

/** O mesmo pedido, no endereço da máquina em uso. */
export function noEndereco(url: string): string {
  if (!ativa) return url;
  const u = new URL(url, location.origin);
  return u.origin === location.origin ? ativa.url + u.pathname + u.search : url;
}

// ---------- Passe: entra na reserva sem pedir a senha de novo ----------
let pessoa: string | null = null;
export const definirPessoaDaRede = (id: string | null) => { if (id) pessoa = id; };
/** Guarda o que o banco informou (com ele no ar): o passe da pessoa e as outras máquinas da rede. */
export function guardarRede(id: string, r: { passe: string | null; maquinas: Maquina[] } | null) {
  const passes = ler<Record<string, string>>(PASSES, {});
  if (r?.passe) passes[id] = r.passe; else delete passes[id];
  gravar(PASSES, passes);
  if (!ativa) gravar(LISTA, (r?.maquinas ?? []).filter((m) => m.url && m.url !== location.origin));
}
export function esquecerPasse(id: string | null) {
  const passes = ler<Record<string, string>>(PASSES, {});
  if (id && passes[id]) { delete passes[id]; gravar(PASSES, passes); }
}

const quem = (): string | null => {
  if (pessoa) return pessoa;
  const v = ler<{ currentSession?: { user?: { id?: string } }; user?: { id?: string } } | null>('vc-gestao-auth', null);
  return (v?.currentSession ?? v)?.user?.id ?? null;
};
const ehRenovacao = (url: string) => /\/auth\/v1\/token\?.*grant_type=refresh_token/.test(url);
/** O login em uso foi feito numa reserva? (o central não conhece a chave de renovação dele) */
const sessaoDaReserva = () => ler<boolean>(DA_RESERVA, false);
/** Renovar o login: na reserva (ou voltando dela com um login feito lá) vale o passe, não a chave de renovação do central. */
export async function renovarPeloPasse(url: string, init?: RequestInit): Promise<Response | null> {
  if (!ehRenovacao(url) || (!ativa && !sessaoDaReserva())) return null;
  const passe = ler<Record<string, string>>(PASSES, {})[quem() ?? ''] ?? null;
  const fora = () => new Response('{"error":"Banco fora do ar"}', { status: 503, headers: { 'content-type': 'application/json' } });
  if (!passe) return ativa ? fora() : null;
  const naReserva = !!ativa;
  let r: Response;
  try {
    r = await fetch(noEndereco('/__vc/rede/sessao'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passe }), signal: prazo(15_000) });
  } catch { return fora(); }
  if (!r.ok) return naReserva || r.status >= 500 ? fora() : null;   // no central, tenta a renovação comum (e, se não valer, pede a senha)
  const s = await r.json();
  if (naReserva) {
    // Mantém a chave de renovação do central: é com ela que a pessoa continua dentro quando ele voltar.
    try { s.refresh_token = JSON.parse(String(init?.body ?? '{}')).refresh_token ?? s.refresh_token; } catch { /* fica a da reserva */ }
  } else gravar(DA_RESERVA, null);
  return new Response(JSON.stringify(s), { status: 200, headers: { 'content-type': 'application/json' } });
}
/** Entrou com senha: anota se foi numa reserva. */
export function anotarEntrada(url: string, r: Response) {
  if (r.ok && /\/auth\/v1\/token\?.*grant_type=password/.test(url)) gravar(DA_RESERVA, ativa ? true : null);
}

// ---------- Achar a reserva e voltar para o central ----------
function prazo(ms: number): AbortSignal { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; }
async function situacao(base: string, ms: number): Promise<{ banco: boolean; em_dia: boolean } | null> {
  try {
    const r = await fetch(`${base}/__vc/saude?agora=1`, { cache: 'no-store', signal: prazo(ms) });
    const j = r.ok ? await r.json() : null;
    return typeof j?.banco === 'boolean' ? { banco: j.banco, em_dia: j.em_dia === true } : null;
  } catch { return null; }
}
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

let procurando: Promise<boolean> | null = null;
let semReservaAte = 0;
/** O banco em uso não respondeu: passa para outra máquina da rede. Devolve true se trocou (ou outra aba já trocou). */
export function procurarReserva(): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return Promise.resolve(false);
  if (Date.now() < semReservaAte) return Promise.resolve(false);
  const maquinas = ler<Maquina[]>(LISTA, []);
  if (!maquinas.length) return Promise.resolve(false);
  procurando ??= (async () => {
    const atual = ativa;
    // Confirma duas vezes que a máquina em uso caiu: uma piscada da internet não troca de banco.
    if ((await situacao(atual?.url ?? location.origin, 3_000))?.banco) return false;
    await espera(1_000);
    if ((await situacao(atual?.url ?? location.origin, 3_000))?.banco) return false;
    const outras = maquinas.filter((m) => m.url !== atual?.url);
    const [central, ...r] = await Promise.all([atual ? situacao(location.origin, 5_000) : null, ...outras.map((m) => situacao(m.url, 5_000))]);
    if (ativa !== atual) return true;
    if (central?.banco) { usar(null); return true; }   // a reserva caiu e o central já voltou
    const i = r.findIndex((x) => x?.banco && x.em_dia);
    if (i < 0) { semReservaAte = Date.now() + 20_000; return false; }
    usar(outras[i]);
    return true;
  })().finally(() => { procurando = null; });
  return procurando;
}

let voltando = false;
/** Usando a reserva: confere se o central voltou e já está em dia. Antes de sair, a reserva entrega o que falta. */
export async function tentarVoltar(): Promise<boolean> {
  if (!ativa || voltando) return false;
  voltando = true;
  try {
    const bom = async () => { const s = await situacao(location.origin, 4_000); return !!s?.banco && s.em_dia; };
    if (!(await bom())) return false;
    await fetch(`${ativa.url}/__vc/rede/entregar`, { method: 'POST', signal: prazo(20_000) }).catch(() => null);
    if (!(await bom())) return false;
    usar(null);
    return true;
  } finally { voltando = false; }
}
