import { describe, expect, it } from 'vitest';
import { ALL_ROLES, ROLE_LABELS } from './labels';

describe('papéis (setores)', () => {
  it('o antigo Administração aparece como TI e o novo Administração é o do dono', () => {
    expect(ROLE_LABELS.admin).toBe('TI');
    expect(ROLE_LABELS.administracao).toBe('Administração');
  });

  it('Pedidos e Vendas aparece como Comercial', () => {
    expect(ROLE_LABELS.vendas).toBe('Comercial');
  });

  it('setores novos têm os nomes combinados', () => {
    expect(ROLE_LABELS.financeiro).toBe('Financeiro');
    expect(ROLE_LABELS.eletricista).toBe('Eletricista geral');
    expect(ROLE_LABELS.ferramentaria).toBe('Ferramentaria');
    expect(ROLE_LABELS.assistencia).toBe('Assistência técnica');
    expect(ROLE_LABELS.almoxarifado).toBe('Almoxarifado');
  });

  it('a lista tem os 12 papéis do banco, todos com nome', () => {
    expect(ALL_ROLES).toHaveLength(12);
    expect(new Set(ALL_ROLES).size).toBe(12);
    for (const r of ALL_ROLES) expect(ROLE_LABELS[r]).toBeTruthy();
  });
});
