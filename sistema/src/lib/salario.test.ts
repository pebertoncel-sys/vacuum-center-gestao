import { describe, expect, it } from 'vitest';
import { calcularHora, formatarCnpj, horasPorDia, tempoDeCasa } from './salario';

describe('salário e jornada', () => {
  it('CLT 44 h/semana: 220 h no mês e R$ 10,00 a hora com R$ 2.200', () => {
    const r = calcularHora({ tipo: 'CLT', base: 'MENSAL', mensal: 2200, entrada: '07:00', saida: '16:48', intervalo: 60, dias: [1, 2, 3, 4, 5] });
    expect(r.semana).toBeCloseTo(44);
    expect(r.mes).toBeCloseTo(220);
    expect(r.valorHora).toBeCloseTo(10);
  });
  it('CNPJ por hora estima o valor do mês', () => {
    const r = calcularHora({ tipo: 'CNPJ', base: 'HORA', porHora: 50, entrada: '08:00', saida: '17:00', intervalo: 60, dias: [1, 2, 3, 4, 5] });
    expect(r.mes).toBeCloseTo(173.33, 1);
    expect(r.valorMes).toBeCloseTo(8666.67, 1);
  });
  it('turno que passa da meia-noite', () => {
    expect(horasPorDia('22:00', '06:00', 60)).toBe(7);
  });
  it('tempo de casa e CNPJ formatado', () => {
    expect(tempoDeCasa('2024-09-10', new Date(2026, 11, 10))).toBe('2 anos e 3 meses');
    expect(formatarCnpj('12345678000190')).toBe('12.345.678/0001-90');
  });
});
