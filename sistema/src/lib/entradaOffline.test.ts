import { createHash } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { conferirEntrada, conferirPin, contaSalva, contasSalvas, entraDireto, guardarSessao, sessaoDaConta, esquecerEntrada, lembrarEntrada, salvarConta, sha256 } from './entradaOffline';

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const nodeSha = (t: string) => createHash('sha256').update(t).digest('hex');

describe('sha256 da entrada sem banco', () => {
  it('confere com o SHA-256 padrão em vários tamanhos', () => {
    for (const t of ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'senha-ção-ñ-✓'.repeat(20)]) {
      expect(hex(sha256(new TextEncoder().encode(t)))).toBe(nodeSha(t));
    }
  });
});

describe('conta salva com PIN', () => {
  const ana = { id: 'a1', email: 'ana@exemplo.com', nome: 'Ana' };
  it('salva, confere o PIN, bloqueia depois de 5 erros e sobrevive a uma nova entrada', async () => {
    const m = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) });
    await salvarConta(ana, '1234');
    expect([...m.values()].join()).not.toContain('1234"');
    guardarSessao('a1', 'sessao');
    await lembrarEntrada(ana, 'senha');
    expect(sessaoDaConta('a1')).toBe('sessao');
    expect(entraDireto('a1')).toBe(true);
    expect(contasSalvas()).toEqual([{ ...ana, temPin: true, bio: null }]);
    expect(await conferirPin('a1', '1234')).toBe('ok');
    for (let i = 0; i < 4; i++) expect(await conferirPin('a1', '0000')).toBe('errado');
    expect(await conferirPin('a1', '0000')).toBe('bloqueado');
    expect(await conferirPin('a1', '1234')).toBe('bloqueado');
    expect(sessaoDaConta('a1')).toBeNull();   // bloqueou o PIN: a sessão guardada sai junto
    expect(await conferirEntrada(ana.email, 'senha')).toEqual(ana);
    expect(entraDireto('a1')).toBe(false);
    esquecerEntrada('a1');
    expect(contaSalva('a1')).toBe(false);
    vi.unstubAllGlobals();
  });
});
