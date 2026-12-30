/**
 * Prioridade dos servidores: o app usa sempre o primeiro da lista que estiver no ar. O central é o primeiro; quando ele
 * cai, passa na hora para o segundo, depois para o terceiro, e assim por diante. Quando um da frente volta (e já recebeu
 * o que foi feito enquanto estava fora), o app retorna para ele sozinho.
 * O cliente do Supabase continua achando que fala com o endereço de onde o app foi aberto: a troca acontece aqui, em cada pedido.
 */
interface Maquina { nome: string; url: string }
/** Servidor da rede, na ordem de prioridade (vem do próprio servidor). */
export interface Servidor extends Partial<Maquina> { no: string; central?: boolean }
/** null = o endereço de onde o app foi aberto. */
type Lugar = Maquina | null;
const LISTA = 'vc-rede-maquinas', SERVIDORES = 'vc-rede-servidores', ORIGEM = 'vc-rede-origem';
const PASSES = 'vc-rede-passes', ATIVA = 'vc-rede-ativa', DA_RESERVA = 'vc-rede-sessao', DONOS = 'vc-rede-donos';

function ler<T>(k: string, padrao: T): T { try { return (JSON.parse(localStorage.getItem(k) ?? 'null') as T | null) ?? padrao; } catch { return padrao; } }
function gravar(k: string, v: unknown) { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* sem espaço */ } }

let ativa: Lugar = typeof localStorage === 'undefined' ? null : ler<Lugar>(ATIVA, null);
const avisar = () => window.dispatchEvent(new Event('vc-rede'));
/** `caiu`: o servidor em uso parou; o que estava esperando resposta dele desiste e vai para o novo. */
function usar(m: Lugar, caiu: boolean) {
  ativa = m; gravar(ATIVA, m);
  if (caiu) window.dispatchEvent(new Event('vc-rede-caiu'));
  avisar();
}
// Outra aba trocou: esta acompanha.
if (typeof window !== 'undefined') window.addEventListener('storage', (e) => { if (e.key === ATIVA) { ativa = ler<Lugar>(ATIVA, null); avisar(); } });

/** O mesmo pedido, no endereço da máquina em uso. */
export function noEndereco(url: string): string {
  if (!ativa) return url;
  const u = new URL(url, location.origin);
  return u.origin === location.origin ? ativa.url + u.pathname + u.search : url;
}
/** Endereço em uso ('' = o de onde o app foi aberto). */
export const lugarAtivo = () => ativa?.url ?? '';

// ---------- Ordem dos servidores ----------
/** Aberto no próprio computador do servidor: o banco dele vem primeiro (já está sincronizado, e a TI precisa ver aquela máquina). */
const noProprioPC = () => ['localhost', '127.0.0.1'].includes(location.hostname);
/** Ordem de uso a partir da lista da rede. `eu` = a máquina que atende o endereço de onde o app foi aberto. */
export function montarOrdem(servidores: Servidor[], eu: string | null, origem: string, proprioPC: boolean): Lugar[] {
  const daqui = (s: Servidor) => (eu ? s.no === eu : s.url === origem);
  const ordem: Lugar[] = servidores
    // Página segura (https) não consegue falar com endereço comum (http): esse servidor não serve para este aparelho.
    .filter((s) => daqui(s) || (!!s.url && !(origem.startsWith('https:') && !s.url.startsWith('https:'))))
    .map((s) => (daqui(s) ? null : { nome: s.nome || (s.central ? 'central' : `reserva ${s.no}`), url: s.url! }));
  if (!ordem.includes(null)) ordem.push(null);
  return proprioPC ? [null, ...ordem.filter((m) => m)] : ordem;
}
function ordemAtual(): Lugar[] {
  const s = ler<Servidor[]>(SERVIDORES, []);
  return s.length ? montarOrdem(s, ler<string | null>(ORIGEM, null), location.origin, noProprioPC()) : [null, ...ler<Maquina[]>(LISTA, [])];
}
const mesmo = (a: Lugar, b: Lugar) => (a?.url ?? '') === (b?.url ?? '');
/** O servidor em uso não é o primeiro da ordem? Devolve o nome dele, para o aviso no topo. */
export function reservaAtiva(): { nome: string } | null {
  if (!ordemAtual().findIndex((m) => mesmo(m, ativa))) return null;
  const eu = ler<string | null>(ORIGEM, null);
  return ativa ?? { nome: ler<Servidor[]>(SERVIDORES, []).find((s) => s.no === eu)?.nome ?? 'este endereço' };
}

// ---------- Passe: entra em outro servidor sem pedir a senha de novo ----------
let pessoa: string | null = null;
export const definirPessoaDaRede = (id: string | null) => { if (id) pessoa = id; };
/** Guarda o que o banco informou (com ele no ar): o passe da pessoa e os servidores da rede. */
export function guardarRede(id: string, r: { passe: string | null; maquinas: Maquina[]; servidores?: Servidor[] } | null) {
  const passes = ler<Record<string, string>>(PASSES, {});
  if (r?.passe) passes[id] = r.passe; else delete passes[id];
  gravar(PASSES, passes);
  if (r?.servidores?.length) gravar(SERVIDORES, r.servidores.map(({ no, nome, url, central }) => ({ no, nome, url, central })));
  if (!ativa) gravar(LISTA, (r?.maquinas ?? []).filter((m) => m.url && m.url !== location.origin));
}
export function esquecerPasse(id: string | null) {
  const passes = ler<Record<string, string>>(PASSES, {});
  if (id && passes[id]) { delete passes[id]; gravar(PASSES, passes); }
}

const sessaoGuardada = (): string | null => {
  const v = ler<{ currentSession?: { user?: { id?: string } }; user?: { id?: string } } | null>('vc-gestao-auth', null);
  return (v?.currentSession ?? v)?.user?.id ?? null;
};
const quem = (): string | null => pessoa ?? sessaoGuardada();
const ehRenovacao = (url: string) => /\/auth\/v1\/token\?.*grant_type=refresh_token/.test(url);

// Cada chave de renovação só vale no servidor que a criou. Anota qual foi (só uma marca curta da chave, nunca a chave).
const marca = (chave: string) => { let h = 5381; for (let i = 0; i < chave.length; i++) h = ((h * 33) ^ chave.charCodeAt(i)) >>> 0; return h.toString(36); };
function anotarDono(chave: string | undefined, dono: string) {
  if (!chave) return;
  const d = Object.entries(ler<Record<string, string>>(DONOS, {})).filter(([k]) => k !== marca(chave));
  gravar(DONOS, Object.fromEntries([...d, [marca(chave), dono]].slice(-30)));
}
/** Servidor que criou a chave ('' = o do endereço do app; '?' = não se sabe). */
const donoDa = (chave: string) => ler<Record<string, string>>(DONOS, {})[marca(chave)] ?? (ler<boolean>(DA_RESERVA, false) ? '?' : '');

/** Renovar o login: fora do servidor em que a pessoa entrou, vale o passe da rede, não a chave de renovação. */
export async function renovarPeloPasse(url: string, init?: RequestInit): Promise<Response | null> {
  if (!ehRenovacao(url)) return null;
  let chave = '';
  try { chave = JSON.parse(String(init?.body ?? '{}')).refresh_token ?? ''; } catch { /* sem chave */ }
  const dono = donoDa(chave), aqui = lugarAtivo();
  if (dono === aqui) return null;
  const passe = ler<Record<string, string>>(PASSES, {})[quem() ?? ''] ?? null;
  const fora = () => new Response('{"error":"Banco fora do ar"}', { status: 503, headers: { 'content-type': 'application/json' } });
  if (!passe) return ativa ? fora() : null;
  let r: Response;
  try {
    r = await fetch(noEndereco('/__vc/rede/sessao'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passe }), signal: prazo(15_000) });
  } catch { return fora(); }
  if (!r.ok) return aqui || r.status >= 500 ? fora() : null;   // no endereço do app, tenta a renovação comum (e, se não valer, pede a senha)
  const s = await r.json();
  // Mantém a chave de renovação original: é com ela que a pessoa continua dentro quando aquele servidor voltar.
  if (chave && dono !== '?') s.refresh_token = chave;
  else { anotarDono(s.refresh_token, aqui); gravar(DA_RESERVA, null); }
  return new Response(JSON.stringify(s), { status: 200, headers: { 'content-type': 'application/json' } });
}
/** Entrou com senha ou renovou o login: anota em qual servidor. */
export function anotarEntrada(url: string, r: Response) {
  if (!r.ok || !/\/auth\/v1\/(token|verify)/.test(url) || (ehRenovacao(url) && !r.url)) return;   // sem endereço = resposta montada pelo passe
  const aqui = lugarAtivo();
  gravar(DA_RESERVA, null);
  void r.clone().json().then((s) => anotarDono(s?.refresh_token, aqui)).catch(() => undefined);
}

// ---------- Escolher o servidor ----------
function prazo(ms: number): AbortSignal { const c = new AbortController(); setTimeout(() => c.abort(), ms); return c.signal; }
interface Situacao { banco: boolean; em_dia: boolean }
/** Pergunta a um servidor se ele está bem. A resposta também traz a lista atual da rede, na ordem. */
async function situacao(m: Lugar, ms: number): Promise<Situacao | null> {
  try {
    const r = await fetch(`${m?.url ?? ''}/__vc/saude?agora=1`, { cache: 'no-store', signal: prazo(ms) });
    const j = r.ok ? await r.json() : null;
    if (typeof j?.banco !== 'boolean') return null;
    if (!m && typeof j.eu === 'string') gravar(ORIGEM, j.eu);
    if (Array.isArray(j.rede)) {
      const antes = ler<Servidor[]>(SERVIDORES, []);
      const nova = (j.rede as Servidor[]).map((s) => ({ no: s.no, nome: antes.find((a) => a.no === s.no)?.nome, url: s.url, central: s.central }));
      if (JSON.stringify(nova) !== JSON.stringify(antes)) { gravar(SERVIDORES, nova); avisarLista(); }
    }
    return { banco: j.banco, em_dia: j.em_dia === true };
  } catch { return null; }
}
const avisarLista = () => window.dispatchEvent(new Event('vc-rede-lista'));
const bom = (s: Situacao | null | undefined) => !!s?.banco && s.em_dia;
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));

let procurando: Promise<boolean> | null = null;
let semOutroAte = 0;
/** O servidor em uso não respondeu: passa para o próximo da ordem que estiver no ar. Devolve true se trocou.
 *  `jaFalhou`: a primeira conferência já foi feita por quem chamou. */
export function procurarReserva(jaFalhou = false): Promise<boolean> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return Promise.resolve(false);
  if (procurando) return procurando;
  const ordem = ordemAtual();
  if (ordem.length < 2 || Date.now() < semOutroAte) return Promise.resolve(false);
  procurando = (async () => {
    const atual = ativa;
    // Confirma duas vezes que caiu (uma piscada da internet não troca de banco) e, ao mesmo tempo, já pergunta aos outros.
    const outros = ordem.filter((m) => !mesmo(m, atual));
    const respostas = Promise.all(outros.map((m) => situacao(m, 4_000)));
    if (!jaFalhou && (await situacao(atual, 2_500))?.banco) return false;
    await espera(400);
    if ((await situacao(atual, 2_500))?.banco) return false;
    const r = await respostas;
    if (!mesmo(ativa, atual)) return true;
    let i = r.findIndex(bom);
    if (i < 0 && ordem[0] === outros[0]) i = r[0]?.banco ? 0 : -1;   // só o primeiro da ordem serve mesmo sem ter conferido com os outros
    if (i < 0) { semOutroAte = Date.now() + 3_000; return false; }
    usar(outros[i], true);
    return true;
  })().finally(() => { procurando = null; });
  return procurando;
}

let candidato: string | null = null;
let conferindo = false;
/**
 * Confere o servidor em uso e os que estão na frente dele. O em uso caiu: troca. Um da frente voltou e está em dia
 * (duas conferências seguidas): volta para ele, e antes de sair o em uso entrega o que falta.
 */
export async function conferirServidores(): Promise<void> {
  if (conferindo || !navigator.onLine) return;
  conferindo = true;
  try {
    const ordem = ordemAtual(), atual = ativa;
    const pos = ordem.findIndex((m) => mesmo(m, atual));
    const frente = pos < 0 ? ordem : ordem.slice(0, pos);
    const daFrente = Promise.all(frente.map((m) => situacao(m, 3_000)));
    const eu = await situacao(atual, 2_500);
    if (!mesmo(ativa, atual)) return;
    if (!eu?.banco) { candidato = null; await procurarReserva(true); return; }
    const f = await daFrente;
    if (!mesmo(ativa, atual)) return;
    const melhor = frente[f.findIndex(bom)];
    const id = sessaoGuardada();
    // Sem o passe da pessoa a troca pediria a senha: espera o passe chegar.
    if (melhor === undefined || (id && !ler<Record<string, string>>(PASSES, {})[id])) { candidato = null; return; }
    const nome = melhor?.url ?? '';
    if (candidato !== nome) { candidato = nome; return; }
    await fetch(`${atual?.url ?? ''}/__vc/rede/entregar`, { method: 'POST', signal: prazo(20_000) }).catch(() => null);
    if (bom(await situacao(melhor, 4_000)) && mesmo(ativa, atual)) { candidato = null; usar(melhor, false); }
  } finally { conferindo = false; }
}

/** Mantém a conferência ligada enquanto o app está na tela. Devolve a função que desliga. */
export function vigiarServidores(): () => void {
  let ultima = 0;
  const conferir = (agora = false) => {
    if (document.hidden) return;
    // Sem outros servidores, só pergunta de vez em quando se algum entrou na rede.
    if (!agora && ordemAtual().length < 2 && Date.now() - ultima < 30_000) return;
    ultima = Date.now();
    void conferirServidores();
  };
  const ja = () => conferir(true);
  const t = window.setInterval(() => conferir(), 3_000);
  document.addEventListener('visibilitychange', ja);
  window.addEventListener('online', ja);
  ja();
  return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', ja); window.removeEventListener('online', ja); };
}
