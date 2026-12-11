import { z } from 'zod';
import { ALL_ROLES } from './labels';
import type { AppRole } from '@/types/domain';
import { lerNumeroBr } from './format';

// Todos os campos numéricos (z.coerce.number) aceitam o formato brasileiro:
// "1.500,50" → 1500.5 e "2,5" → 2.5. Antes, "1.500,50" dava "valor inválido".
// Vazio continua virando 0, como antes.
const lerOriginal = z.ZodNumber.prototype._parse;
z.ZodNumber.prototype._parse = function (input) {
  if (this._def.coerce && typeof input.data === 'string' && input.data.trim() !== '') {
    const n = lerNumeroBr(input.data);
    if (Number.isFinite(n)) input.data = n;
  }
  return lerOriginal.call(this, input);
};


const required = (label: string) => `${label} é obrigatório.`;

export const emailSchema = z
  .string({ required_error: required('E-mail') })
  .trim()
  .min(1, required('E-mail'))
  .max(254, 'E-mail muito longo.')
  .email('Informe um e-mail válido (ex.: nome@gmail.com).')
  .transform((v) => v.toLowerCase());

export const PASSWORD_MIN = 12;

export function passwordSchema(min = PASSWORD_MIN) {
  return z
    .string()
    .min(min, `A senha deve ter pelo menos ${min} caracteres.`)
    .max(128, 'A senha deve ter no máximo 128 caracteres.')
    .regex(/[a-zA-Z]/, 'Inclua ao menos uma letra.')
    .regex(/\d/, 'Inclua ao menos um número.');
}

/** Força estimada (0–4) apenas para feedback visual; a regra real é validada no servidor. */
export function passwordStrength(pw: string): 0 | 1 | 2 | 3 | 4 {
  let s = 0;
  if (pw.length >= PASSWORD_MIN) s++;
  if (pw.length >= 16) s++;
  if (/[a-z]/.test(pw) && /[A-Z]/.test(pw)) s++;
  if (/\d/.test(pw) && /[^a-zA-Z0-9]/.test(pw)) s++;
  return Math.min(s, 4) as 0 | 1 | 2 | 3 | 4;
}

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, required('Senha')),
});

export const forgotSchema = z.object({ email: emailSchema });

export function newPasswordSchema(min = PASSWORD_MIN) {
  return z
    .object({ password: passwordSchema(min), confirm: z.string() })
    .refine((v) => v.password === v.confirm, { path: ['confirm'], message: 'As senhas não conferem.' });
}

export const inviteSchema = z
  .object({
    full_name: z.string().trim().min(2, 'Informe o nome completo.').max(120),
    email: emailSchema,
    role: z.enum(ALL_ROLES as [AppRole, ...AppRole[]], {
      errorMap: () => ({ message: 'Selecione o setor.' }),
    }),
    customer_id: z.string().optional(),
    is_sector_lead: z.boolean().optional(),
  })
  .refine((v) => v.role !== 'cliente' || !!v.customer_id, {
    path: ['customer_id'],
    message: 'Selecione o cliente vinculado.',
  });

export const reasonSchema = z.object({
  reason: z.string().trim().min(5, 'Descreva o motivo (mínimo 5 caracteres).').max(500),
});

const cnpjDigits = z
  .string()
  .trim()
  .transform((v) => v.replace(/\D/g, ''))
  .refine((v) => v === '' || isValidCnpj(v), 'CNPJ inválido.');

export function isValidCnpj(cnpj: string): boolean {
  if (!/^\d{14}$/.test(cnpj) || /^(\d)\1{13}$/.test(cnpj)) return false;
  const calc = (len: number) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    const sum = weights.reduce((acc, w, i) => acc + Number(cnpj[i]) * w, 0);
    const r = sum % 11;
    return r < 2 ? 0 : 11 - r;
  };
  return calc(12) === Number(cnpj[12]) && calc(13) === Number(cnpj[13]);
}

export const customerSchema = z.object({
  name: z.string().trim().min(2, 'Informe a razão social.').max(200),
  trade_name: z.string().trim().max(200).optional(),
  cnpj: cnpjDigits.optional(),
  email: z.union([z.literal(''), z.string().trim().email('E-mail inválido.')]).optional(),
  phone: z.string().trim().max(30).optional(),
  city: z.string().trim().max(80).optional(),
  state: z.union([z.literal(''), z.string().trim().length(2, 'Use a sigla (ex.: SP).')]).optional(),
});

export const materialSchema = z.object({
  sku: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9\-.]{2,30}$/, 'Use letras maiúsculas, números, hífen ou ponto (2–30).'),
  name: z.string().trim().min(2, 'Informe a descrição.').max(160),
  category: z.enum(['MATERIA_PRIMA', 'COMPONENTE', 'PECA_REPOSICAO']),
  unit: z.enum(['un', 'kg', 'm', 'm2', 'l', 'cj', 'pc']),
  min_stock: z.coerce.number({ invalid_type_error: 'Informe um número.' }).min(0, 'Não pode ser negativo.'),
  unit_cost: z.coerce.number({ invalid_type_error: 'Informe um número.' }).min(0, 'Não pode ser negativo.').default(0),
  location: z.string().trim().max(80).optional(),
  supplier: z.string().trim().max(120).optional(),
});

export const movementSchema = z
  .object({
    kind: z.enum(['ENTRADA', 'SAIDA', 'AJUSTE']),
    quantity: z.coerce.number({ invalid_type_error: 'Informe a quantidade.' }),
    reason: z.string().trim().min(3, 'Informe o motivo.').max(300),
    reference: z.string().trim().max(60).optional(),
  })
  .refine((v) => (v.kind === 'AJUSTE' ? v.quantity !== 0 : v.quantity > 0), {
    path: ['quantity'],
    message: 'Quantidade deve ser maior que zero (ajuste aceita negativo, exceto zero).',
  });

export const codeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9-]{2,30}$/, 'Use letras maiúsculas, números e hífen (2–30).');

// ---------------------------------------------------------------------------
// Funcionários, financeiro e requisições
// ---------------------------------------------------------------------------
const optionalText = (max: number) => z.string().trim().max(max).optional();
const money = (msg = 'Informe um valor maior que zero.') =>
  z.coerce.number({ invalid_type_error: 'Informe um número.' }).positive(msg).max(99_999_999, 'Valor muito alto.');
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Informe a data.');

export const departmentSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,20}$/, 'Use letras maiúsculas, números e hífen (2–20).'),
  name: z.string().trim().min(2, 'Informe o nome.').max(120),
  description: optionalText(300),
  kind: z.enum(['SETOR', 'AREA']),
  parent_id: z.string().optional(),
  manager_id: z.string().optional(),
});

export const jobFunctionSchema = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9-]{2,20}$/, 'Use letras maiúsculas, números e hífen (2–20).'),
  name: z.string().trim().min(2, 'Informe o nome.').max(120),
  description: optionalText(300),
});

export const assignmentSchema = z.object({
  department_id: z.string().optional(),
  job_function_id: z.string().optional(),
  hire_date: z.union([z.literal(''), isoDate]).optional(),
});

export const paymentSchema = z
  .object({
    employee_id: z.string().uuid('Selecione o funcionário.'),
    amount: money(),
    period_start: isoDate,
    period_end: isoDate,
    status: z.enum(['PENDENTE', 'PAGO']),
    payment_date: z.union([z.literal(''), isoDate]).optional(),
    notes: optionalText(300),
  })
  .refine((v) => v.period_end >= v.period_start, { path: ['period_end'], message: 'O fim deve ser igual ou posterior ao início.' })
  .refine((v) => v.status !== 'PAGO' || !!v.payment_date, { path: ['payment_date'], message: 'Informe a data do pagamento.' });

export const expenseSchema = z.object({
  category: z.enum(['MATERIAL', 'ENERGIA', 'MANUTENCAO', 'LOGISTICA', 'SERVICOS', 'ADMINISTRATIVO', 'OUTROS']),
  description: z.string().trim().min(3, 'Descreva o gasto.').max(200),
  amount: money(),
  expense_date: isoDate,
  department_id: z.string().optional(),
  production_order_id: z.string().optional(),
  notes: optionalText(300),
});

export const laborCostSchema = z.object({
  production_order_id: z.string().uuid('Selecione a OP.'),
  employee_id: z.string().uuid('Selecione o funcionário.'),
  hours: money('Informe as horas.'),
  rate: z.coerce.number({ invalid_type_error: 'Informe o custo/hora.' }).min(0, 'Não pode ser negativo.'),
  description: optionalText(200),
});

export const energyCostSchema = z.object({
  production_order_id: z.string().uuid('Selecione a OP.'),
  equipment_id: z.string().optional(),
  consumption_kwh: money('Informe o consumo.'),
  rate: z.coerce.number({ invalid_type_error: 'Informe a tarifa.' }).min(0, 'Não pode ser negativo.'),
  hours: z.union([z.literal(''), z.coerce.number().positive()]).optional(),
  description: optionalText(200),
});

export const otherCostSchema = z.object({
  production_order_id: z.string().uuid('Selecione a OP.'),
  amount: money(),
  description: z.string().trim().min(3, 'Descreva o custo.').max(200),
});

export const stockRequestSchema = z.object({
  production_order_id: z.string().optional(),
  notes: optionalText(300),
  items: z
    .array(
      z.object({
        material_id: z.string().uuid('Selecione o material.'),
        quantity: z.coerce.number({ invalid_type_error: 'Informe a quantidade.' }).positive('Quantidade deve ser positiva.'),
      }),
    )
    .min(1, 'Inclua ao menos um item.')
    .max(30, 'Máximo de 30 itens por requisição.'),
});

export const cancelReasonSchema = z.object({
  reason: z.string().trim().min(5, 'Informe o motivo (mínimo 5 caracteres).').max(300),
});

/** Soma itens repetidos (mesmo material) — espelha a regra do banco. */
export function mergeRequestItems(items: { material_id: string; quantity: number }[]) {
  const map = new Map<string, number>();
  for (const i of items) map.set(i.material_id, (map.get(i.material_id) ?? 0) + i.quantity);
  return [...map.entries()].map(([material_id, quantity]) => ({ material_id, quantity }));
}

// Relatórios de trabalho (Etapa 2)
export const workReportSchema = z
  .object({
    result: z.enum(['DEU_CERTO', 'PROBLEMA'], { errorMap: () => ({ message: 'Escolha o resultado.' }) }),
    description: z.string().trim().min(5, 'Descreva o que foi feito (mínimo 5 caracteres).').max(4000, 'Texto muito longo.'),
    link: z.enum(['NADA', 'ETAPA', 'MANUTENCAO']),
    target_id: z.string().optional(),
  })
  .refine((v) => v.link === 'NADA' || !!v.target_id, { path: ['target_id'], message: 'Escolha a etapa ou a manutenção.' });

export const reviewSchema = z
  .object({
    action: z.enum(['APROVAR', 'DEVOLVER']),
    note: z.string().trim().max(1000, 'Texto muito longo.').optional(),
    apply: z.boolean().optional(),
  })
  .refine((v) => v.action === 'APROVAR' || (v.note ?? '').length >= 5, {
    path: ['note'],
    message: 'Escreva a observação para o funcionário (mínimo 5 caracteres).',
  });
