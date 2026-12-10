import { describe, expect, it } from 'vitest';
import { reviewSchema, workReportSchema } from './validation';
import { visibleNav } from './navigation';
import type { Permission } from '@/types/domain';

const paths = (perms: Permission[]) => visibleNav(perms).flatMap((s) => s.items.map((i) => i.path));

describe('relatório de trabalho (formulário)', () => {
  it('aceita relatório livre com descrição', () => {
    expect(workReportSchema.safeParse({ result: 'DEU_CERTO', description: 'Limpei a máquina', link: 'NADA' }).success).toBe(true);
  });
  it('recusa descrição curta', () => {
    expect(workReportSchema.safeParse({ result: 'DEU_CERTO', description: 'oi', link: 'NADA' }).success).toBe(false);
  });
  it('ligação a etapa exige escolher a etapa', () => {
    expect(workReportSchema.safeParse({ result: 'PROBLEMA', description: 'Chapa empenou', link: 'ETAPA', target_id: '' }).success).toBe(false);
    expect(workReportSchema.safeParse({ result: 'PROBLEMA', description: 'Chapa empenou', link: 'ETAPA', target_id: 'abc' }).success).toBe(true);
  });
});

describe('aprovação (formulário)', () => {
  it('devolver exige observação', () => {
    expect(reviewSchema.safeParse({ action: 'DEVOLVER', note: '' }).success).toBe(false);
    expect(reviewSchema.safeParse({ action: 'DEVOLVER', note: 'Explique melhor' }).success).toBe(true);
  });
  it('aprovar sem observação é permitido', () => {
    expect(reviewSchema.safeParse({ action: 'APROVAR', note: '', apply: true }).success).toBe(true);
  });
});

describe('menu dos relatórios', () => {
  it('operador vê Meus relatórios, mas não Aprovar', () => {
    const p = paths(['dashboard.read', 'production.read', 'work_reports.create']);
    expect(p).toContain('/relatorios-trabalho');
    expect(p).not.toContain('/relatorios-trabalho/aprovar');
  });
  it('chefe vê os dois', () => {
    const p = paths(['dashboard.read', 'work_reports.create', 'work_reports.review']);
    expect(p).toContain('/relatorios-trabalho');
    expect(p).toContain('/relatorios-trabalho/aprovar');
  });
  it('financeiro não vê nenhum', () => {
    const p = paths(['dashboard.read', 'expenses.read', 'reports.read']);
    expect(p.some((x) => x.startsWith('/relatorios-trabalho'))).toBe(false);
  });
});
