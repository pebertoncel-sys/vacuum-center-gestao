import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sha256 } from './entradaOffline';

const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const nodeSha = (t: string) => createHash('sha256').update(t).digest('hex');

describe('sha256 da entrada sem banco', () => {
  it('confere com o SHA-256 padrão em vários tamanhos', () => {
    for (const t of ['', 'abc', 'a'.repeat(55), 'a'.repeat(56), 'a'.repeat(64), 'senha-ção-ñ-✓'.repeat(20)]) {
      expect(hex(sha256(new TextEncoder().encode(t)))).toBe(nodeSha(t));
    }
  });
});
