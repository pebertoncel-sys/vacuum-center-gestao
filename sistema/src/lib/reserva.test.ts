import { describe, expect, it } from 'vitest';
import { montarOrdem, type Servidor } from './reserva';

const rede: Servidor[] = [
  { no: 'A', nome: 'Matriz', url: 'https://a.ts.net', central: true },
  { no: 'D', nome: 'Reserva D', url: 'https://d.ts.net' },
  { no: 'B', nome: 'Reserva B', url: 'http://100.64.0.2:5173' },
];
const urls = (l: ReturnType<typeof montarOrdem>) => l.map((m) => m?.url ?? 'aqui');

describe('prioridade dos servidores', () => {
  it('aberto pelo central: ele é o primeiro e os outros vêm na ordem', () => {
    expect(urls(montarOrdem(rede, 'A', 'http://192.168.0.5:5173', false))).toEqual(['aqui', 'https://d.ts.net', 'http://100.64.0.2:5173']);
  });
  it('aberto pelo endereço de uma reserva: o central continua sendo o primeiro', () => {
    expect(urls(montarOrdem(rede, 'D', 'https://d.ts.net', false))).toEqual(['https://a.ts.net', 'aqui']);
  });
  it('página https não usa servidor http', () => {
    expect(urls(montarOrdem(rede, 'A', 'https://a.ts.net', false))).toEqual(['aqui', 'https://d.ts.net']);
  });
  it('sem saber a máquina, reconhece pelo endereço', () => {
    expect(urls(montarOrdem(rede, null, 'https://d.ts.net', false))).toEqual(['https://a.ts.net', 'aqui']);
  });
  it('no próprio computador, o banco dele vem primeiro', () => {
    expect(urls(montarOrdem(rede, 'D', 'http://localhost:5173', true))).toEqual(['aqui', 'https://a.ts.net', 'http://100.64.0.2:5173']);
  });
  it('endereço de fora da lista fica por último', () => {
    expect(urls(montarOrdem(rede, 'Z', 'https://z.ts.net', false))).toEqual(['https://a.ts.net', 'https://d.ts.net', 'aqui']);
  });
});
