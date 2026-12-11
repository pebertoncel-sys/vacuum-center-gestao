import { describe, expect, it } from 'vitest';
import { inviteSchema, isValidCnpj, loginSchema, movementSchema, newPasswordSchema, passwordStrength } from './validation';

describe('validação de formulários', () => {
  it('normaliza e valida e-mail no login', () => {
    const r = loginSchema.safeParse({ email: '  Joao@VacuumCenter.com.br ', password: 'x' });
    expect(r.success && r.data.email).toBe('joao@vacuumcenter.com.br');
    expect(loginSchema.safeParse({ email: 'joao@', password: 'x' }).success).toBe(false);
  });

  it('exige senha forte e confirmação igual', () => {
    const s = newPasswordSchema(12);
    expect(s.safeParse({ password: 'curta1', confirm: 'curta1' }).success).toBe(false);
    expect(s.safeParse({ password: 'somenteletrasaqui', confirm: 'somenteletrasaqui' }).success).toBe(false);
    expect(s.safeParse({ password: 'Termoforma2026!', confirm: 'Termoforma2026?' }).success).toBe(false);
    expect(s.safeParse({ password: 'Termoforma2026!', confirm: 'Termoforma2026!' }).success).toBe(true);
  });

  it('indicador de força cresce com comprimento e variedade', () => {
    expect(passwordStrength('abc')).toBe(0);
    expect(passwordStrength('Termoforma2026!x')).toBeGreaterThanOrEqual(3);
  });

  it('convite de cliente exige cliente vinculado', () => {
    expect(inviteSchema.safeParse({ full_name: 'Ana', email: 'ana@cliente.com', role: 'cliente' }).success).toBe(false);
    expect(
      inviteSchema.safeParse({ full_name: 'Ana', email: 'ana@cliente.com', role: 'cliente', customer_id: 'x' }).success,
    ).toBe(true);
  });

  it('valida dígitos do CNPJ', () => {
    expect(isValidCnpj('11222333000181')).toBe(true);
    expect(isValidCnpj('11222333000182')).toBe(false);
    expect(isValidCnpj('11111111111111')).toBe(false);
  });

  it('movimentação: saída positiva, ajuste diferente de zero', () => {
    expect(movementSchema.safeParse({ kind: 'SAIDA', quantity: -1, reason: 'teste' }).success).toBe(false);
    expect(movementSchema.safeParse({ kind: 'AJUSTE', quantity: -3, reason: 'inventário' }).success).toBe(true);
    expect(movementSchema.safeParse({ kind: 'AJUSTE', quantity: 0, reason: 'inventário' }).success).toBe(false);
  });
});

describe('números no formato brasileiro', () => {
  it('aceita 1.500,50 e 2,5 nos campos numéricos', async () => {
    const { z } = await import('zod');
    const s = z.coerce.number().positive();
    expect(s.parse('1.500,50')).toBe(1500.5);
    expect(s.parse('2,5')).toBe(2.5);
    expect(s.parse('1.500')).toBe(1500);
    expect(s.parse('1500.5')).toBe(1500.5);
    expect(z.coerce.number().parse('')).toBe(0);
  });
});
