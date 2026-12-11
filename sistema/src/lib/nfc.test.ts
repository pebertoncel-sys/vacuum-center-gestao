import { describe, expect, it } from 'vitest';
import { lerRegistro, textoDaLeitura, TIPO_REGISTRO_PONTO } from './nfc';
import { extrairCodigo } from './ponto';

const dv = (t: string) => new DataView(new TextEncoder().encode(t).buffer);
const codigo = 'VCPN-T-a1b2c3d4e5f6-0123456789abcdef0123';

describe('etiquetas NFC do ponto', () => {
  it('lê o código gravado no tipo próprio da Vacuum Center', () => {
    expect(lerRegistro({ recordType: TIPO_REGISTRO_PONTO, data: dv(codigo) })).toEqual({ tipo: 'Ponto Vacuum Center', texto: codigo });
    expect(extrairCodigo(textoDaLeitura({ message: { records: [{ recordType: TIPO_REGISTRO_PONTO, data: dv(codigo) }] } }))).toBe(codigo);
  });
  it('continua lendo as etiquetas antigas (texto ou link)', () => {
    expect(extrairCodigo(textoDaLeitura({ message: { records: [{ recordType: 'text', data: dv(codigo) }] } }))).toBe(codigo);
    expect(extrairCodigo(textoDaLeitura({ message: { records: [{ recordType: 'url', data: dv(`https://x/ponto/marcar?c=${codigo}`) }] } }))).toBe(codigo);
  });
  it('o tipo próprio não é link nem texto comum', () => {
    expect(TIPO_REGISTRO_PONTO).toMatch(/^[a-z0-9.-]+:[a-z]+$/);
  });
});
