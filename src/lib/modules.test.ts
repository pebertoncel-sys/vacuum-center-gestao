import { describe, expect, it } from 'vitest';
import { visibleNav } from './navigation';
import { expenseSchema, mergeRequestItems, paymentSchema, stockRequestSchema } from './validation';
import { toCsv } from './report';
import type { Permission } from '@/types/domain';

const paths = (perms: Permission[]) => visibleNav(perms).flatMap((s) => s.items.map((i) => i.path));
const UUID = '7b0e4f7a-1c2d-4e5f-8a9b-0c1d2e3f4a5b';

describe('menus dos módulos adaptados', () => {
  it('quem só solicita materiais vê Requisições, mas não o estoque', () => {
    const p = paths(['dashboard.read', 'requests.create']);
    expect(p).toContain('/estoque/requisicoes');
    expect(p).not.toContain('/estoque/materiais');
  });

  it('pagamentos exigem payroll.read, separado da equipe', () => {
    expect(paths(['employees.read'])).not.toContain('/funcionarios/pagamentos');
    expect(paths(['payroll.read'])).toEqual(['/funcionarios/pagamentos']);
  });

  it('financeiro aparece só com as permissões correspondentes', () => {
    expect(paths(['costs.read'])).toEqual(['/custos']);
    expect(paths(['expenses.read', 'reports.read'])).toEqual(['/gastos', '/relatorios']);
  });
});

describe('validações', () => {
  it('requisição exige itens com quantidade positiva', () => {
    expect(stockRequestSchema.safeParse({ items: [] }).success).toBe(false);
    expect(stockRequestSchema.safeParse({ items: [{ material_id: UUID, quantity: 0 }] }).success).toBe(false);
    expect(stockRequestSchema.safeParse({ items: [{ material_id: UUID, quantity: '2.5' }] }).success).toBe(true);
  });

  it('itens repetidos são somados', () => {
    expect(mergeRequestItems([{ material_id: 'a', quantity: 1 }, { material_id: 'b', quantity: 2 }, { material_id: 'a', quantity: 3 }])).toEqual([
      { material_id: 'a', quantity: 4 },
      { material_id: 'b', quantity: 2 },
    ]);
  });

  it('pagamento: período coerente e data obrigatória quando pago', () => {
    const base = { employee_id: UUID, amount: 1000, period_start: '2026-10-01', period_end: '2026-10-31', status: 'PENDENTE' };
    expect(paymentSchema.safeParse(base).success).toBe(true);
    expect(paymentSchema.safeParse({ ...base, period_end: '2026-09-30' }).success).toBe(false);
    expect(paymentSchema.safeParse({ ...base, status: 'PAGO' }).success).toBe(false);
    expect(paymentSchema.safeParse({ ...base, status: 'PAGO', payment_date: '2026-11-05' }).success).toBe(true);
  });

  it('gasto exige valor positivo', () => {
    const base = { category: 'ENERGIA', description: 'Conta de luz', amount: 10, expense_date: '2026-11-01' };
    expect(expenseSchema.safeParse(base).success).toBe(true);
    expect(expenseSchema.safeParse({ ...base, amount: -1 }).success).toBe(false);
  });
});

describe('exportação CSV', () => {
  it('usa ; como separador, vírgula decimal e neutraliza fórmulas', () => {
    const csv = toCsv(
      [{ key: 'name', label: 'Material' }, { key: 'v', label: 'Valor', kind: 'currency' }],
      [{ name: '=HYPERLINK("x")', v: 12.5 }, { name: 'Bobina; PET', v: -3 }],
    );
    const [head, r1, r2] = csv.split('\r\n');
    expect(head).toBe('Material;Valor');
    expect(r1).toBe(`"'=HYPERLINK(""x"")";12,5`);
    expect(r2).toBe('"Bobina; PET";-3');
  });
});
