import { describe, expect, it } from 'vitest';
import { bytesDaEtiqueta, dadosCifrados, lerRegistro, textoDaLeitura, TIPO_CIFRADO, TIPO_REGISTRO_PONTO } from './nfc';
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
  it('a etiqueta cifrada vai e volta igual e não mostra nada de quem é', () => {
    const dados = btoa(String.fromCharCode(...Array.from({ length: 48 }, (_, i) => (i * 37) % 256)));
    const b = bytesDaEtiqueta(dados);
    const r = { recordType: TIPO_CIFRADO, data: new DataView(b.buffer) };
    expect(dadosCifrados([r])).toBe(dados);
    expect(JSON.stringify(lerRegistro(r))).not.toMatch(/vacuum|ponto/i);
    expect(dadosCifrados([{ recordType: TIPO_CIFRADO, data: dv('curto') }])).toBeNull();
    expect(dadosCifrados([{ recordType: 'text', data: r.data }])).toBeNull();
  });
  it('o tipo próprio não é link nem texto comum', () => {
    expect(TIPO_REGISTRO_PONTO).toMatch(/^[a-z0-9.-]+:[a-z]+$/);
  });
});
