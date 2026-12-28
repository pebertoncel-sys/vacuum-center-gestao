/**
 * Cópia completa para usar o app sem conexão.
 * Com o banco no ar, busca em segundo plano tudo o que as telas mostram (só o que a pessoa pode ver) e guarda no
 * aparelho, mesmo que ela nunca tenha aberto a tela. As consultas são iguais às das telas: é assim que a tela acha a cópia.
 * Os arquivos do app são guardados pelo service worker (public/sw.js), que só existe no link seguro (https).
 */
import { supabase } from './supabase';
import { estaSemConexao } from './offline';
import type { MyAccess, Permission } from '@/types/domain';

type Consulta = PromiseLike<{ data: unknown; error: unknown }>;
const dia = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ABERTAS = ['PLANEJADA', 'EM_ANDAMENTO', 'PAUSADA'];
/** Detalhes guardados por lista (os primeiros, que são os mais recentes ou urgentes). */
const MAX_DETALHES = 60;
/** Erro numa lista interrompe os detalhes dela (e a cópia não é dada como pronta). */
function certo(r: { data: unknown; error: unknown }) { if (r.error) throw r.error; return r.data; }
/** Sem permissão para uma lista não é falha: a tela também não a mostra. */
const semPermissao = (e: unknown) => /^(42501|PGRST116)$/.test(String((e as { code?: string } | null)?.code ?? ''));
const ids = (d: unknown, campo = 'id') => (Array.isArray(d) ? d : []).map((x) => String((x as Record<string, unknown>)[campo] ?? '')).filter(Boolean).slice(0, MAX_DETALHES);

function consultas(a: MyAccess): (() => Consulta | Promise<Consulta[]>)[] {
  const pode = (...p: Permission[]) => p.some((x) => a.permissions.includes(x));
  const s = supabase, eu = a.profile.id, agora = new Date(), hoje = dia(agora);
  const l: (() => Consulta | Promise<Consulta[]>)[] = [
    () => s.rpc('get_my_access'),
    () => s.rpc('my_profile'),
    () => s.from('notifications').select('*').order('created_at', { ascending: false }).limit(200),
  ];
  if (pode('portal.read') && a.profile.customer_id) {
    l.push(async () => { const r = await s.rpc('portal_list_orders'); return ids(certo(r), 'order_id').concat(ids(certo(r))).map((id) => s.rpc('order_progress', { p_order_id: id })); });
    return l;
  }
  l.push(
    () => s.from('payroll_payments').select('*').eq('employee_id', eu).order('period_start', { ascending: false }).limit(24),
    () => s.from('departments').select('*').order('name'),
    () => s.from('job_functions').select('*').order('name'),
    () => s.rpc('list_staff'),
  );
  if (pode('dashboard.read')) l.push(() => s.rpc('dashboard_summary'));
  if (pode('production.read')) {
    l.push(
      async () => {
        const r = await s.rpc('list_production_orders', { p_status: ABERTAS });
        return ids(certo(r)).flatMap((id): Consulta[] => [
          s.from('production_orders').select('id, code, title, status, priority, planned_start, due_date, started_at, completed_at, notes, machine_models(name, code)').eq('id', id).single(),
          s.from('production_stages').select('*').eq('production_order_id', id).order('sequence'),
          s.from('stage_events').select('*').eq('production_order_id', id).order('created_at', { ascending: false }).limit(50),
        ]);
      },
      () => s.rpc('list_production_orders', { p_status: ['CONCLUIDA'] }),
      () => s.rpc('list_production_orders', { p_status: null }),
      () => s.from('machine_models').select('id, name, code').eq('active', true).order('name'),
      () => s.rpc('open_production_order_picker'),
    );
  }
  if (pode('equipment.read')) {
    l.push(async () => {
      const r = await s.rpc('equipment_overview', { p_hours: 24 });
      return ids(certo(r), 'equipment_id').slice(0, 20).map((id) => s.from('equipment_readings')
        .select('id, recorded_at, status, cycles_per_min, heater_temp_c, vacuum_kpa, units_produced, units_rejected, source')
        .eq('equipment_id', id).gte('recorded_at', new Date(Date.now() - 24 * 3600_000).toISOString()).order('recorded_at'));
    });
  }
  if (pode('inventory.read')) {
    l.push(
      async () => {
        const r = await s.from('materials').select('*').order('category').order('name');
        return ids(certo(r)).map((id) => s.from('stock_movements').select('*').eq('material_id', id).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1000));
      },
      () => s.from('stock_alerts').select('*').order('severity').order('current_stock'),
    );
  }
  if (pode('molds.read')) l.push(
    () => s.from('tooling').select('*, customers(name), machine_models(name)').order('code'),
    () => s.from('customers').select('id, name').order('name'),
    () => s.from('machine_models').select('id, name').order('name'),
  );
  if (pode('requests.create', 'requests.read')) l.push(() => s.rpc('list_stock_requests'), () => s.rpc('request_material_picker'), () => s.rpc('open_production_order_picker'));
  if (pode('orders.read')) l.push(
    async () => {
      const r = await s.from('sales_orders').select('id, code, customer_id, status, order_date, expected_delivery, total_value, notes, created_at, customers(name)').order('order_date', { ascending: false });
      return ids(certo(r)).flatMap((id): Consulta[] => [
        s.from('sales_orders').select('*, customers(name)').eq('id', id).single(),
        s.from('sales_order_items').select('*').eq('sales_order_id', id).order('created_at'),
        s.rpc('order_progress', { p_order_id: id }),
      ]);
    },
    () => s.from('customers').select('*').order('name'),
    () => s.from('customers').select('id, name').order('name'),
    () => s.from('machine_models').select('id, name, code').eq('active', true).order('name'),
  );
  if (pode('machines.read')) l.push(
    () => s.from('machine_models').select('*').order('category').order('code'),
    () => s.from('customer_machines').select('*, customers(name), machine_models(name, code, category)').order('serial_number'),
    () => s.from('machine_models').select('id, name, code').order('code'),
  );
  if (pode('maintenance.read')) l.push(
    () => s.from('maintenance_orders').select('*, customer_machines(serial_number, customers(name), machine_models(name))').order('scheduled_for').in('status', ['AGENDADA', 'EM_EXECUCAO']),
    () => s.from('preventive_due').select('*').eq('already_scheduled', false).order('next_due_date'),
    () => s.rpc('list_staff', { p_roles: ['manutencao'] }),
    () => s.from('customer_machines').select('id, serial_number, customers(name), machine_models(name)').eq('active', true).order('serial_number'),
  );
  if (pode('tasks.read')) l.push(() => s.rpc('list_tasks'), () => s.rpc('list_task_assignees'));
  if (pode('messages.use')) l.push(() => s.rpc('list_conversations'), () => s.rpc('list_message_contacts'));
  if (pode('work_reports.create', 'work_reports.review')) l.push(() => s.rpc('list_work_reports'), () => s.rpc('work_report_targets'));
  if (pode('employees.read')) l.push(() => s.rpc('list_employees'), () => s.rpc('list_employee_compensation'));
  if (pode('users.read')) l.push(
    () => s.from('profiles').select('id, email, full_name, role, status, job_title, phone, customer_id, approved_at, archived_at, status_reason, status_changed_at, created_at, is_sector_lead').order('full_name'),
    () => s.from('invitations').select('id, email, full_name, role, customer_id, status, expires_at, sent_at, send_error, accepted_at, revoked_at, created_at').order('created_at', { ascending: false }).limit(200),
  );
  if (pode('payroll.read')) l.push(() => s.from('payroll_payments').select('*, employee:profiles!payroll_payments_employee_id_fkey(full_name)').order('period_start', { ascending: false }).limit(500));
  if (pode('timeclock.punch')) l.push(() => s.rpc('ponto_dias', { p_inicio: hoje, p_fim: hoje, p_employee: eu }), () => s.rpc('ponto_ajustes_listar', { p_employee: eu }));
  if (pode('timeclock.manage')) l.push(() => s.rpc('ponto_ajustes_listar', { p_employee: null }), () => s.rpc('ponto_totens_lista'), () => s.rpc('ponto_nfc_lista'));
  if (pode('expenses.read')) l.push(() => s.from('expenses').select('*, departments(name), production_orders(code)')
    .gte('expense_date', dia(new Date(agora.getFullYear(), agora.getMonth() - 2, 1))).lte('expense_date', hoje).order('expense_date', { ascending: false }).limit(1000));
  if (pode('costs.read')) l.push(() => s.rpc('list_production_costs'), () => s.from('equipment').select('id, tag, name').order('tag'));
  return l;
}

// ---------- Situação da cópia ----------
export interface SituacaoCopia { em: number | null; dados: boolean; telas: boolean; preparando: boolean }
const chave = (id: string) => `vc-copia:${id}`;
let preparando = false;
const avisar = () => window.dispatchEvent(new Event('vc-copia'));
export function situacaoCopia(id: string): SituacaoCopia {
  try { const v = JSON.parse(localStorage.getItem(chave(id)) ?? 'null'); if (typeof v?.em === 'number') return { em: v.em, dados: !!v.dados, telas: !!v.telas, preparando }; } catch { /* sem cópia */ }
  return { em: null, dados: false, telas: false, preparando };
}

/** As telas do app estão guardadas neste aparelho? (pede ao service worker para completar) */
async function guardarTelas(): Promise<boolean> {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return false;
  const reg = await Promise.race([navigator.serviceWorker.ready, new Promise<null>((ok) => setTimeout(() => ok(null), 15_000))]);
  if (!reg?.active) return false;
  return new Promise((ok) => {
    const canal = new MessageChannel();
    const t = setTimeout(() => ok(false), 90_000);
    canal.port1.onmessage = (m) => { clearTimeout(t); ok(!!m.data?.ok); };
    reg.active!.postMessage('guardar-telas', [canal.port2]);
  });
}

/** Refaz a cópia. Sem conexão não faz nada (a cópia que existe continua). */
export async function prepararCopia(a: MyAccess): Promise<void> {
  if (preparando || estaSemConexao() || !(await supabase.auth.getSession()).data.session) return;
  preparando = true; avisar();
  let falhas = 0;
  try {
    void navigator.storage?.persist?.().catch(() => false);   // pede ao celular para não apagar a cópia
    const telas = guardarTelas();
    const fila = consultas(a);
    const uma = async (q: Consulta) => { const r = await q; if (r.error && !semPermissao(r.error)) falhas++; };
    const trabalhar = async () => {
      for (let f = fila.shift(); f && !estaSemConexao(); f = fila.shift()) {
        try {
          const r = f();
          if (r instanceof Promise) { const mais = await r; if (Array.isArray(mais)) fila.push(...mais.map((q) => () => q)); }
          else await uma(r);
        } catch (e) { if (!semPermissao(e)) falhas++; }
      }
    };
    await Promise.all([trabalhar(), trabalhar(), trabalhar()]);
    const okTelas = await telas;
    if (!estaSemConexao()) localStorage.setItem(chave(a.profile.id), JSON.stringify({ em: Date.now(), dados: falhas === 0, telas: okTelas }));
  } catch { /* tenta de novo depois */ } finally { preparando = false; avisar(); }
}
