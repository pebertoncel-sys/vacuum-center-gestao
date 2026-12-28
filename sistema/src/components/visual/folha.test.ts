import { describe, expect, it } from 'vitest';
import { relevoDeMoldes } from './folha';
import { alturaDaArea, colunas } from './RelevoFabrica';
describe('relevo da fábrica', () => {
  it('é plano fora do molde e tem topo reto dentro', () => {
    const r = relevoDeMoldes([{ x: 100, y: 100, w: 120, h: 100, altura: 40, quente: true }]);
    expect(r(100, 100)).toEqual([40, 1]); expect(r(110, 95)[0]).toBe(40); expect(r(300, 100)).toEqual([0, 0]);
  });
  it('mais coisas abertas, mais alto; zero fica quase plano', () => {
    expect(alturaDaArea(0, 10)).toBeLessThan(alturaDaArea(1, 10)); expect(alturaDaArea(3, 10)).toBeLessThan(alturaDaArea(10, 10));
  });
  it('fileiras cheias no celular e no computador', () => {
    expect(colunas(343, 5)).toBe(2); expect(colunas(1200, 5)).toBe(5); expect(colunas(700, 5)).toBe(3);
  });
});
