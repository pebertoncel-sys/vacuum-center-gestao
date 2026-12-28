/**
 * Lançamentos feitos sem conexão: o que cada um muda, para a tela já mostrar o resultado antes de o banco receber.
 * Aqui só há contas sobre os dados guardados (nada de rede); quem guarda e envia a fila é o offline.ts.
 */
import type { ItemFila } from './offline';

export type Linha = Record<string, unknown>;
type Corpo = Record<string, unknown>;
interface Operacao { tabela: string; tipo: 'novo' | 'muda' | 'apaga'; serve: (l: Linha) => boolean; dados: Linha }

export const SEM_NUMERO = '(número ao enviar)';

/** Funções do banco que esperam a conexão voltar: nome para a pessoa e tabela que mudam (o banco confere a prioridade por ela). */
export const FUNCOES_FILA: Record<string, { nome: string; alvo?: string }> = {
  create_stock_request: { nome: 'Requisição de material', alvo: 'stock_requests' },
  transition_stock_request: { nome: 'Andamento de requisição', alvo: 'stock_requests' },
  advance_stage: { nome: 'Etapa de produção', alvo: 'production_stages' },
  remove_material: { nome: 'Remoção de material', alvo: 'materials' },
  update_stock_movement: { nome: 'Correção de movimentação', alvo: 'stock_movements' },
  reverse_stock_movement: { nome: 'Estorno de movimentação', alvo: 'stock_movements' },
  delete_stock_movement: { nome: 'Exclusão de movimentação', alvo: 'stock_movements' },
  admin_delete_records: { nome: 'Exclusão de registros' },
  delete_equipment: { nome: 'Exclusão de equipamento', alvo: 'equipment' },
  release_item_to_production: { nome: 'Liberação para produção', alvo: 'sales_orders' },
  set_employee_assignment: { nome: 'Vínculo de funcionário', alvo: 'profiles' },
  set_employee_compensation: { nome: 'Salário e jornada', alvo: 'employee_compensation' },
  create_task: { nome: 'Nova tarefa', alvo: 'tasks' },
  update_task: { nome: 'Alteração de tarefa', alvo: 'tasks' },
  complete_task: { nome: 'Tarefa concluída', alvo: 'tasks' },
  add_task_link: { nome: 'Link em tarefa', alvo: 'task_attachments' },
  submit_work_report: { nome: 'Relatório de trabalho', alvo: 'work_reports' },
  resubmit_work_report: { nome: 'Correção de relatório', alvo: 'work_reports' },
  review_work_report: { nome: 'Avaliação de relatório', alvo: 'work_reports' },
  ponto_adicionar: { nome: 'Marcação de ponto lançada', alvo: 'time_punches' },
  ponto_corrigir: { nome: 'Correção de ponto', alvo: 'time_punches' },
  ponto_anular: { nome: 'Anulação de ponto', alvo: 'time_punches' },
  ponto_ajuste_solicitar: { nome: 'Pedido de ajuste do ponto', alvo: 'ponto_ajustes' },
  ponto_ajuste_pedir_autorizacao: { nome: 'Pedido de autorização do ponto', alvo: 'ponto_ajustes' },
  ponto_ajuste_responder: { nome: 'Resposta a ajuste do ponto', alvo: 'ponto_ajustes' },
  ponto_ajuste_finalizar: { nome: 'Fim de ajuste do ponto', alvo: 'ponto_ajustes' },
  ponto_ajuste_cancelar: { nome: 'Cancelamento de ajuste do ponto', alvo: 'ponto_ajustes' },
  ponto_totem_renomear: { nome: 'Nome de totem', alvo: 'ponto_totens' },
  ponto_totem_desativar: { nome: 'Totem desativado', alvo: 'ponto_totens' },
  ponto_totem_apagar: { nome: 'Totem apagado', alvo: 'ponto_totens' },
  ponto_nfc_desativar: { nome: 'Ponto NFC desativado', alvo: 'ponto_nfc' },
  ponto_nfc_apagar: { nome: 'Ponto NFC apagado', alvo: 'ponto_nfc' },
};

/** Listas que vêm de função do banco: de qual tabela são as linhas. */
export const LISTAS: Record<string, string> = {
  list_production_orders: 'production_orders', equipment_overview: 'equipment', list_stock_requests: 'stock_requests', list_tasks: 'tasks',
  list_employees: 'profiles', my_profile: 'profiles', list_employee_compensation: 'employee_compensation', list_work_reports: 'work_reports',
  ponto_ajustes_listar: 'ponto_ajustes', ponto_totens_lista: 'ponto_totens', ponto_nfc_lista: 'ponto_nfc', request_material_picker: 'materials',
};
/** Tabelas cujo id é número dado pelo banco: até lá a linha usa um id provisório negativo. */
const ID_NUMERO = /^(stock_movements|production_cost_entries|equipment_readings)$/;
export const usaIdNumero = (tabela: string) => ID_NUMERO.test(tabela);
/** Tabelas que recebem o id já feito no aparelho (assim dá para mexer no registro novo antes de ele chegar ao banco). */
export const ACEITA_ID = /^(materials|expenses|payroll_payments|tooling|departments|job_functions|machine_models|customer_machines|maintenance_orders|equipment|production_orders|customers|sales_orders|sales_order_items)$/;

/** O que o banco preencheria sozinho num registro novo. */
const PADRAO: Record<string, Linha> = {
  materials: { current_stock: 0, min_stock: 0, unit_cost: 0, active: true }, stock_movements: { balance_after: null, reverses_id: null },
  tooling: { status: 'EM_FABRICACAO', location: 'Ferramentaria' }, departments: { kind: 'SETOR', active: true }, job_functions: { active: true },
  machine_models: { specs: {}, active: true }, customer_machines: { preventive_interval_days: 180, active: true },
  maintenance_orders: { code: SEM_NUMERO, status: 'AGENDADA' }, equipment: { status: 'OFFLINE', readings: 0, units_produced: 0, units_rejected: 0 },
  production_orders: { code: SEM_NUMERO, status: 'PLANEJADA', priority: 2, stages_total: 0, stages_done: 0, is_late: false },
  sales_orders: { code: SEM_NUMERO, status: 'RASCUNHO', total_value: 0 }, sales_order_items: { unit_price: 0 },
  payroll_payments: { status: 'PENDENTE' }, production_cost_entries: { amount: 0 }, equipment_readings: { source: 'manual', units_produced: 0, units_rejected: 0 },
};

const json = (t: string | null): Corpo => { try { const v = JSON.parse(t ?? 'null'); return v && typeof v === 'object' ? v : {}; } catch { return {}; } };
const texto = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** Filtro de endereço do banco (id=eq.1, status=in.(A,B)...). null = tem filtro que não sabemos conferir. */
export function filtroDaUrl(url: string): ((l: Linha) => boolean) | null {
  const testes: ((l: Linha) => boolean)[] = [];
  for (const [campo, regra] of new URL(url, 'http://x').searchParams) {
    if (/^(select|order|limit|offset|columns|on_conflict)$/.test(campo)) continue;
    const [, op, v] = /^(eq|gte|lte|is|in)\.([\s\S]*)$/.exec(regra) ?? [];
    if (!op) return null;
    testes.push((l) => {
      const x = l[campo], s = x === null || x === undefined ? null : String(x);
      if (op === 'is') return v === 'null' ? s === null : s === v;
      if (s === null) return false;
      if (op === 'eq') return s === v;
      if (op === 'in') return v.replace(/^\(|\)$/g, '').split(',').map((p) => p.replace(/^"|"$/g, '')).includes(s);
      return op === 'gte' ? s >= v : s <= v;
    });
  }
  return (l) => testes.every((t) => t(l));
}

/** Id provisório (negativo) de um registro novo cujo id é número. */
export function idNumero(id: string, n = 0): number {
  let h = 7;
  for (const c of `${id}:${n}`) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  return -(Math.abs(h) + 1);
}

/** O que um lançamento da fila muda nas listas guardadas. */
export function operacoes(i: ItemFila): Operacao[] {
  const u = new URL(i.url, 'http://x');
  const m = u.pathname.match(/\/rest\/v1\/(rpc\/)?([^/?]+)/);
  if (!m) return [];
  if (!m[1]) {
    const tabela = m[2];
    if (i.method === 'POST') {
      const v = json(i.body), lista = (Array.isArray(v) ? v : [v]) as Linha[];
      return lista.map((d, n) => ({ tabela, tipo: 'novo', serve: () => false,
        dados: { ...PADRAO[tabela], ...(ID_NUMERO.test(tabela) ? { id: idNumero(i.id, n) } : { id: `novo-${i.id}` }), created_at: i.em, updated_at: i.em, created_by: i.usuario, ...d } }));
    }
    const serve = filtroDaUrl(i.url);
    return serve ? [{ tabela, tipo: i.method === 'DELETE' ? 'apaga' : 'muda', serve, dados: json(i.body) }] : [];
  }
  const c = json(i.body), rpc = m[2];
  const por = (campo: string, v: unknown) => (l: Linha) => v !== undefined && v !== null && String(l[campo]) === String(v);
  const muda = (tabela: string, id: unknown, dados: Linha, campo = 'id'): Operacao[] => [{ tabela, tipo: 'muda', serve: por(campo, id), dados }];
  const apaga = (tabela: string, id: unknown): Operacao[] => [{ tabela, tipo: 'apaga', serve: por('id', id), dados: {} }];
  switch (rpc) {
    case 'remove_material': return c.p_modo === 'DESATIVAR' ? muda('materials', c.p_material_id, { active: false }) : apaga('materials', c.p_material_id);
    case 'admin_delete_records': return ((c.p_ids as unknown[]) ?? []).flatMap((id) => apaga(String(c.p_table), id));
    case 'delete_equipment': return apaga('equipment', c.p_id);
    case 'delete_stock_movement': return apaga('stock_movements', c.p_movement_id);
    case 'update_stock_movement': return muda('stock_movements', c.p_movement_id, { quantity: c.p_quantity, reason: texto(c.p_reason), reference: texto(c.p_reference) });
    case 'reverse_stock_movement': {
      const a = i.antes;
      return a ? [{ tabela: 'stock_movements', tipo: 'novo', serve: () => false, dados: { ...inverso(a), id: idNumero(i.id), material_id: a.material_id, balance_after: null,
        reason: texto(c.p_reason) ?? `Estorno do lançamento #${c.p_movement_id}`, reference: `EST-${c.p_movement_id}`, reverses_id: c.p_movement_id, production_order_id: null, created_at: i.em, created_by: i.usuario } }] : [];
    }
    case 'transition_stock_request': {
      const status = { approve: 'APROVADA', separate: 'EM_SEPARACAO', complete: 'CONCLUIDA', cancel: 'CANCELADA' }[String(c.p_action)];
      return status ? muda('stock_requests', c.p_request_id, { status, ...(status === 'CONCLUIDA' ? { completed_at: i.em, requires_attention: false } : {}), ...(status === 'CANCELADA' ? { cancellation_reason: texto(c.p_reason) } : {}) }) : [];
    }
    case 'advance_stage': return muda('production_stages', c.p_stage_id, { status: c.p_status, completed_at: c.p_status === 'CONCLUIDA' ? i.em : null,
      ...(c.p_status === 'EM_ANDAMENTO' ? { started_at: i.em } : c.p_status === 'PENDENTE' ? { started_at: null } : {}), ...(texto(c.p_note) ? { notes: c.p_note } : {}), ...(c.p_responsible ? { responsible_id: c.p_responsible } : {}) });
    case 'set_employee_assignment': return muda('profiles', c.p_employee_id, { department_id: c.p_department_id, job_function_id: c.p_job_function_id, hire_date: c.p_hire_date });
    case 'set_employee_compensation': return muda('employee_compensation', c.p_employee_id,
      Object.fromEntries(Object.entries(c).filter(([k]) => k !== 'p_employee_id').map(([k, v]) => [k.slice(2), v])), 'employee_id');
    case 'complete_task': return muda('tasks', c.p_task, { status: 'FEITA', done_at: i.em, done_note: texto(c.p_note) });
    case 'update_task': return muda('tasks', c.p_task, c.p_action === 'prazo' ? { due_at: c.p_due_at ?? null } : c.p_action === 'reabrir' ? { status: 'PENDENTE', done_at: null } : { status: 'CANCELADA' });
    case 'resubmit_work_report': return muda('work_reports', c.p_id, { status: 'ENVIADO', result: c.p_result, description: c.p_description });
    case 'review_work_report': return muda('work_reports', c.p_id, { status: c.p_action === 'APROVAR' ? 'APROVADO' : 'DEVOLVIDO', review_note: texto(c.p_note), reviewed_at: i.em, can_review: false });
    case 'ponto_ajuste_responder': return muda('ponto_ajustes', c.p_id, { status: c.p_autoriza ? 'AUTORIZADO' : 'RECUSADO', autorizado_em: c.p_autoriza ? i.em : null, respondido_em: i.em, resposta: texto(c.p_obs) });
    case 'ponto_ajuste_finalizar': return muda('ponto_ajustes', c.p_id, { status: 'FINALIZADO', finalizado_em: i.em });
    case 'ponto_ajuste_cancelar': return muda('ponto_ajustes', c.p_id, { status: 'CANCELADO', respondido_em: i.em, resposta: texto(c.p_motivo) });
    case 'ponto_totem_renomear': return muda('ponto_totens', c.p_id, { nome: c.p_nome });
    case 'ponto_totem_desativar': return muda('ponto_totens', c.p_id, { desativado_em: i.em });
    case 'ponto_totem_apagar': return apaga('ponto_totens', c.p_id);
    case 'ponto_nfc_desativar': return muda('ponto_nfc', c.p_id, { desativado_em: i.em });
    case 'ponto_nfc_apagar': return apaga('ponto_nfc', c.p_id);
    default: return [];
  }
}

export interface MovimentoAntes { material_id: string; kind: 'ENTRADA' | 'SAIDA' | 'AJUSTE'; quantity: number }
const inverso = (a: MovimentoAntes) => ({
  kind: a.kind === 'ENTRADA' ? 'SAIDA' as const : a.kind === 'SAIDA' ? 'ENTRADA' as const : 'AJUSTE' as const, quantity: a.kind === 'AJUSTE' ? -a.quantity : a.quantity,
});
/** Quanto uma correção, estorno ou exclusão de movimentação ainda na fila mexe no saldo. */
export function efeitoNoSaldo(i: ItemFila): (MovimentoAntes & { reason: string }) | null {
  const a = i.antes, rpc = i.url.match(/\/rpc\/(\w+)/)?.[1];
  if (!a || !rpc) return null;
  if (rpc === 'reverse_stock_movement' || rpc === 'delete_stock_movement') return { material_id: a.material_id, ...inverso(a), reason: FUNCOES_FILA[rpc].nome };
  if (rpc !== 'update_stock_movement') return null;
  const dif = Number(json(i.body).p_quantity) - a.quantity;
  return { material_id: a.material_id, kind: 'AJUSTE', quantity: a.kind === 'SAIDA' ? -dif : dif, reason: FUNCOES_FILA[rpc].nome };
}

/** Nomes ligados que as listas mostram: coluna → campo com o nome e tabela de onde ele vem. */
const LIGADOS: [coluna: string, campo: string, tabela: string][] = [
  ['customer_id', 'customers', 'customers'], ['machine_model_id', 'machine_models', 'machine_models'], ['department_id', 'departments', 'departments'],
  ['production_order_id', 'production_orders', 'production_orders'], ['customer_machine_id', 'customer_machines', 'customer_machines'], ['employee_id', 'employee', 'profiles'],
];
const NOMES_SOLTOS: [coluna: string, campo: string, tabela: string][] = [
  ['department_id', 'department_name', 'departments'], ['job_function_id', 'job_function_name', 'job_functions'], ['machine_model_id', 'model_name', 'machine_models'],
];

const soma = (l: Linha) => (l.kind === 'SAIDA' ? -1 : 1) * Number(l.quantity);
/** Histórico de um material (do mais novo para o mais antigo): refaz o "saldo após" de cada linha, como o banco fará. */
function refazerSaldos(linhas: Linha[], antes: Linha[]): Linha[] {
  const base = antes[antes.length - 1];
  let saldo = base ? Number(base.balance_after) - soma(base) : 0;
  return [...linhas].reverse().map((l) => { saldo = Math.round((saldo + soma(l)) * 1000) / 1000; return { ...l, balance_after: saldo }; }).reverse();
}

/**
 * Aplica a fila sobre uma resposta guardada. `corpo` nulo = não há cópia (só serve para registros criados aqui).
 * `buscar` acha um registro de outra tabela na cópia, para mostrar os nomes.
 */
export function aplicarPendentes(url: string, corpo: string | null, itens: ItemFila[], buscar: (tabela: string, id: unknown) => Linha | null, params: string | null = null): string | null {
  const u = new URL(url, 'http://x');
  const m = u.pathname.match(/\/rest\/v1\/(rpc\/)?([^/?]+)/);
  if (!m || !itens.length) return corpo;
  const rpc = m[1] ? m[2] : null;
  const tabela = rpc ? LISTAS[rpc] : m[2] === 'stock_alerts' ? 'materials' : m[2];
  if (!tabela) return corpo;
  let dado: unknown = null;
  try { dado = corpo === null ? null : JSON.parse(corpo); } catch { return corpo; }
  if (corpo !== null && (dado === null || typeof dado !== 'object')) return corpo;
  const lista = Array.isArray(dado);
  let linhas = (lista ? dado : dado ? [dado] : []) as Linha[];
  const serveUrl = rpc ? () => true : filtroDaUrl(url), select = u.searchParams.get('select') ?? '*', status = json(params).p_status;
  let mudou = corpo === null;
  const originais = linhas;
  const completar = (l: Linha, dados: Linha, tudo: boolean): Linha => {
    for (const [col, campo, tab] of LIGADOS) if (col in dados && (tudo ? select.includes(campo) : campo in l)) l[campo] = dados[col] ? buscar(tab, dados[col]) : null;
    if (rpc) for (const [col, campo, tab] of NOMES_SOLTOS) if (col in dados && (tudo || campo in l)) l[campo] = (dados[col] && buscar(tab, dados[col])?.name) ?? null;
    return l;
  };
  // equipment_overview chama o id de equipment_id
  const comId = (l: Linha) => (rpc === 'equipment_overview' ? { ...l, id: l.equipment_id } : l);
  for (const op of itens.flatMap(operacoes)) {
    if (op.tabela !== tabela) continue;
    if (op.tipo === 'muda') {
      linhas = linhas.map((l) => {
        if (!op.serve(comId(l))) return l;
        mudou = true;
        return completar({ ...l, ...Object.fromEntries(Object.entries(op.dados).filter(([k]) => k in l)) }, op.dados, false);
      });
    } else if (op.tipo === 'apaga') {
      const n = linhas.filter((l) => !op.serve(comId(l)));
      if (lista && n.length !== linhas.length) { linhas = n; mudou = true; }
    } else {
      const entra = rpc ? rpc === 'equipment_overview' || (rpc === 'list_production_orders' && (!Array.isArray(status) || status.includes(op.dados.status)))
        : m[2] !== 'stock_alerts' && (lista || corpo === null) && !!serveUrl?.(op.dados);
      if (!entra) continue;
      linhas = [completar({ ...(rpc === 'equipment_overview' ? { equipment_id: op.dados.id } : {}), ...op.dados }, op.dados, true), ...linhas];
      mudou = true;
    }
  }
  if (mudou && tabela === 'stock_movements' && u.searchParams.get('material_id')?.startsWith('eq.')) linhas = refazerSaldos(linhas, originais);
  return mudou ? JSON.stringify(lista || corpo === null ? linhas : linhas[0]) : corpo;
}

/** Registro criado aqui e ainda na fila, pelo id. */
export function criadoAqui(itens: ItemFila[], tabela: string, id: string): { item: ItemFila; n: number } | null {
  for (const item of itens) {
    if (item.method !== 'POST' || item.url.includes('/rpc/')) continue;
    const n = operacoes(item).findIndex((o) => o.tabela === tabela && String(o.dados.id) === id);
    if (n >= 0) return { item, n };
  }
  return null;
}
