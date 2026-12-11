import { describe, expect, it } from 'vitest';
import { extrairCodigo } from './ponto';

describe('extrairCodigo', () => {
  it('lê o código do QR (muda a cada hora)', () => {
    const c = 'VCP1-T-494712-0123456789abcdef0123';
    expect(extrairCodigo(`https://exemplo/ponto/marcar?c=${c}`)).toBe(c);
  });
  it('lê o código da etiqueta NFC (fixo)', () => {
    const c = 'VCPN-I-a1b2c3d4e5f6-0123456789abcdef0123';
    expect(extrairCodigo(`?c=${c}`)).toBe(c);
  });
  it('recusa o que não é do ponto', () => {
    expect(extrairCodigo('https://exemplo/qualquer')).toBeNull();
    expect(extrairCodigo('VCPN-X-a1b2c3d4e5f6-0123456789abcdef0123')).toBeNull();
  });
});
