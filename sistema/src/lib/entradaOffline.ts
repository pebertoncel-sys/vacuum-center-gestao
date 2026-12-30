/**
 * Entrar no app com o banco fora do ar.
 * Quando alguém entra normalmente, o aparelho guarda só uma "impressão" da senha (resumo
 * embaralhado milhares de vezes, com sal próprio: não dá para ler a senha de volta) e o nome.
 * Com o banco fora do ar, a mesma pessoa digita a senha e o app confere com essa impressão:
 * ela entra e vê os dados guardados neste aparelho; o que lançar fica na fila e é enviado
 * quando o banco voltar (aí o app entra de verdade sozinho, com a senha digitada, que fica só na memória).
 * Funciona também pelo Wi-Fi do hotspot (http), onde o navegador não libera a criptografia própria.
 */

import { noEndereco, procurarReserva } from './reserva';

const CHAVE = 'vc-entrada-offline';
const VOLTAS = 12_000;
const MAX_PESSOAS = 8;

export interface PessoaOffline { id: string; email: string; nome: string | null }
interface Pin { sal: string; impressao: string; erros: number }
interface Registro extends PessoaOffline {
  sal: string; impressao: string; em: number;
  /** A pessoa pediu para salvar a conta neste aparelho (aparece na tela de entrada). */
  salva?: boolean;
  /** PIN de 4 números para abrir a conta salva (só a impressão). */
  pin?: Pin;
  /** Identificador da biometria do aparelho (não é a digital nem o rosto). */
  bio?: string;
  /** Sessão do banco guardada ao sair, para entrar direto com PIN ou biometria. O banco pode cancelá-la (suspensão, senha nova). */
  sessao?: string;
}
export interface ContaSalva extends PessoaOffline { temPin: boolean; bio: string | null }
const MAX_ERROS_PIN = 5;

// ---------- SHA-256 (puro, para funcionar também fora de endereço seguro) ----------
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const W = new Uint32Array(64);
export function sha256(dados: Uint8Array): Uint8Array {
  const tam = dados.length;
  const total = Math.ceil((tam + 9) / 64) * 64;
  const m = new Uint8Array(total);
  m.set(dados); m[tam] = 0x80;
  const bits = tam * 8;
  m[total - 4] = (bits >>> 24) & 0xff; m[total - 3] = (bits >>> 16) & 0xff; m[total - 2] = (bits >>> 8) & 0xff; m[total - 1] = bits & 0xff;
  m[total - 5] = Math.floor(bits / 2 ** 32) & 0xff;
  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a, h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  for (let o = 0; o < total; o += 64) {
    for (let i = 0; i < 16; i++) W[i] = (m[o + i * 4] << 24) | (m[o + i * 4 + 1] << 16) | (m[o + i * 4 + 2] << 8) | m[o + i * 4 + 3];
    for (let i = 16; i < 64; i++) {
      const a = W[i - 15], b = W[i - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
      h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0; h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
  }
  const out = new Uint8Array(32);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((v, i) => { out[i * 4] = v >>> 24; out[i * 4 + 1] = (v >>> 16) & 0xff; out[i * 4 + 2] = (v >>> 8) & 0xff; out[i * 4 + 3] = v & 0xff; });
  return out;
}

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const texto = (t: string) => new TextEncoder().encode(t);

/** Impressão da senha: resumo repetido muitas vezes, com o sal e o e-mail (lento de adivinhar). */
async function impressao(email: string, senha: string, sal: string): Promise<string> {
  let atual = sha256(texto(`${sal}\u0000${email.toLowerCase()}\u0000${senha}`));
  const junto = new Uint8Array(32 + 16);
  const salB = texto(sal).slice(0, 16);
  for (let i = 0; i < VOLTAS; i++) {
    junto.set(atual); junto.set(salB, 32);
    atual = sha256(junto);
    if (i % 3000 === 2999) await new Promise((r) => setTimeout(r, 0));   // não trava a tela
  }
  return hex(atual);
}

function salNovo(): string {
  const b = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  return hex(b);
}

function lerTodos(): Registro[] {
  try { const v = JSON.parse(localStorage.getItem(CHAVE) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}
function gravarTodos(v: Registro[]) {
  try { localStorage.setItem(CHAVE, JSON.stringify(v.slice(0, MAX_PESSOAS))); } catch { /* sem espaço */ }
}

/** Depois de uma entrada normal: guarda a impressão da senha neste aparelho. */
export async function lembrarEntrada(pessoa: PessoaOffline, senha: string): Promise<void> {
  const sal = salNovo();
  const imp = await impressao(pessoa.email, senha, sal);
  const antes = lerTodos().find((r) => r.id === pessoa.id);
  const outros = lerTodos().filter((r) => r.id !== pessoa.id && r.email.toLowerCase() !== pessoa.email.toLowerCase());
  gravarTodos([{ ...antes, ...pessoa, sal, impressao: imp, em: Date.now() }, ...outros]);
}

/** Confere a senha com a impressão guardada. Devolve a pessoa ou null (sem registro / senha errada). */
export async function conferirEntrada(email: string, senha: string): Promise<PessoaOffline | 'sem-registro' | null> {
  const r = lerTodos().find((x) => x.email.toLowerCase() === email.trim().toLowerCase());
  if (!r?.impressao) return 'sem-registro';
  const imp = await impressao(r.email, senha, r.sal);
  return imp === r.impressao ? { id: r.id, email: r.email, nome: r.nome } : null;
}

/** Esquece a pessoa neste aparelho (ex.: aparelho virou totem, senha trocada). */
export function esquecerEntrada(id?: string) {
  gravarTodos(id ? lerTodos().filter((r) => r.id !== id) : []);
}

// ---------- Conta salva neste aparelho (a pessoa escolhe na janela do app) ----------
export const contasSalvas = (): ContaSalva[] =>
  lerTodos().filter((r) => r.salva).map((r) => ({ id: r.id, email: r.email, nome: r.nome, temPin: !!r.pin, bio: r.bio ?? null }));
export const contaSalva = (id: string | null | undefined) => !!id && lerTodos().some((r) => r.id === id && r.salva);

/** A conta salva abre sem senha (tem PIN ou biometria)? */
export const entraDireto = (id: string | null | undefined) => !!id && lerTodos().some((r) => r.id === id && r.salva && (r.pin || r.bio));
/** Guarda (ou apaga, com null) a sessão do banco junto da conta salva. */
export function guardarSessao(id: string, sessao: string | null) {
  gravarTodos(lerTodos().map((r) => (r.id === id ? { ...r, sessao: sessao ?? undefined } : r)));
}
export const sessaoDaConta = (id: string) => lerTodos().find((r) => r.id === id)?.sessao ?? null;

/** Salva a conta; com PIN ou biometria, dá para abri-la sem digitar a senha. */
export async function salvarConta(pessoa: PessoaOffline, pin?: string, bio?: string): Promise<void> {
  let novo: Pin | undefined;
  if (pin) { const sal = salNovo(); novo = { sal, impressao: await impressao(pessoa.id, pin, sal), erros: 0 }; }
  const todos = lerTodos();
  const antes = todos.find((r) => r.id === pessoa.id);
  gravarTodos([{ sal: '', impressao: '', em: Date.now(), ...antes, ...pessoa, salva: true, pin: novo, bio }, ...todos.filter((r) => r.id !== pessoa.id)]);
}

/** Liga a biometria numa conta já salva, sem mexer no PIN. */
export function ativarBiometria(id: string, bio: string) {
  gravarTodos(lerTodos().map((r) => (r.id === id ? { ...r, bio } : r)));
}

/** Confere o PIN. Depois de 5 erros o PIN deixa de valer e só a senha abre a conta. */
export async function conferirPin(id: string, pin: string): Promise<'ok' | 'errado' | 'bloqueado'> {
  const r = lerTodos().find((x) => x.id === id);
  if (!r?.pin) return 'bloqueado';
  const certo = (await impressao(id, pin, r.pin.sal)) === r.pin.impressao;
  const erros = certo ? 0 : r.pin.erros + 1;
  const bloqueou = erros >= MAX_ERROS_PIN;
  gravarTodos(lerTodos().map((x) => (x.id === id && x.pin
    // Bloqueou e não há biometria: a sessão guardada também sai, só a senha abre.
    ? { ...x, pin: bloqueou ? undefined : { ...x.pin, erros }, sessao: bloqueou && !x.bio ? undefined : x.sessao } : x)));
  return certo ? 'ok' : bloqueou ? 'bloqueado' : 'errado';
}

/** O servidor do sistema responde e o banco está no ar? */
export async function bancoNoAr(): Promise<boolean> {
  const responde = async () => {
    try { return (await fetch(noEndereco('/auth/v1/health'), { cache: 'no-store', signal: AbortSignal.timeout?.(4000) })).status < 500; } catch { return false; }
  };
  return (await responde()) || ((await procurarReserva()) && responde());
}
