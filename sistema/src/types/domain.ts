// Tipos de domínio espelhando o schema do banco.
// Para tipagem gerada automaticamente: `npm run db:types`.

export type AppRole =
  | 'admin'
  | 'administracao'
  | 'producao'
  | 'estoque'
  | 'almoxarifado'
  | 'ferramentaria'
  | 'manutencao'
  | 'eletricista'
  | 'assistencia'
  | 'vendas'
  | 'financeiro'
  | 'cliente';
export type UserStatus = 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'ARCHIVED';
export type InviteStatus = 'PENDING' | 'SENT' | 'FAILED' | 'ACCEPTED' | 'REVOKED' | 'EXPIRED';

export type Permission =
  | 'dashboard.read'
  | 'users.read'
  | 'users.manage'
  | 'audit.read'
  | 'settings.manage'
  | 'production.read'
  | 'production.write'
  | 'equipment.read'
  | 'equipment.write'
  | 'inventory.read'
  | 'inventory.write'
  | 'molds.read'
  | 'molds.write'
  | 'orders.read'
  | 'orders.write'
  | 'portal.read'
  | 'machines.read'
  | 'machines.write'
  | 'maintenance.read'
  | 'maintenance.write'
  | 'employees.read'
  | 'employees.manage'
  | 'payroll.read'
  | 'payroll.manage'
  | 'timeclock.punch'
  | 'timeclock.manage'
  | 'expenses.read'
  | 'expenses.write'
  | 'costs.read'
  | 'costs.write'
  | 'reports.read'
  | 'requests.read'
  | 'requests.create'
  | 'requests.process'
  | 'records.manage'
  | 'tasks.read'
  | 'tasks.assign'
  | 'work_reports.create'
  | 'work_reports.review'
  | 'work_reports.review_all'
  | 'messages.use'
  | 'storage.manage';

export interface MyAccess {
  profile: {
    id: string;
    email: string;
    full_name: string;
    role: AppRole;
    status: UserStatus;
    job_title: string | null;
    customer_id: string | null;
    is_sector_lead?: boolean;
  };
  permissions: Permission[];
  session_idle_minutes: number;
}

export interface Profile {
  id: string;
  email: string;
  full_name: string;
  role: AppRole;
  status: UserStatus;
  job_title: string | null;
  phone: string | null;
  customer_id: string | null;
  approved_at: string | null;
  archived_at: string | null;
  status_reason: string | null;
  status_changed_at: string;
  created_at: string;
  is_sector_lead: boolean;
}

export interface Invitation {
  id: string;
  email: string;
  full_name: string;
  role: AppRole;
  customer_id: string | null;
  status: InviteStatus;
  expires_at: string;
  sent_at: string | null;
  send_error: string | null;
  accepted_at: string | null;
  revoked_at: string | null;
  created_at: string;
}

export interface AuditLog {
  id: number;
  occurred_at: string;
  actor_id: string | null;
  actor_email: string | null;
  actor_role: string | null;
  action: string;
  resource_type: string;
  resource_id: string | null;
  old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  source: 'db' | 'edge';
}

export interface SystemSetting {
  key: string;
  value: unknown;
  description: string;
  is_public: boolean;
  updated_at: string;
}

export interface Customer {
  id: string;
  name: string;
  trade_name: string | null;
  cnpj: string | null;
  email: string | null;
  phone: string | null;
  city: string | null;
  state: string | null;
}

export type MachineCategory = 'AUTOMATICA' | 'SEMIAUTOMATICA' | 'SELADORA';
export interface MachineModel {
  id: string;
  code: string;
  name: string;
  category: MachineCategory;
  forming_area_mm: string | null;
  max_sheet_thickness_mm: number | null;
  nominal_cycles_per_min: number | null;
  power_kw: number | null;
  voltage: string | null;
  specs: Record<string, string>;
  description: string | null;
  active: boolean;
}

export type SalesOrderStatus = 'RASCUNHO' | 'CONFIRMADO' | 'EM_PRODUCAO' | 'PRONTO' | 'ENTREGUE' | 'CANCELADO';
export interface SalesOrder {
  id: string;
  code: string;
  customer_id: string;
  status: SalesOrderStatus;
  order_date: string;
  expected_delivery: string | null;
  total_value: number;
  notes: string | null;
  created_at: string;
  customers?: Pick<Customer, 'name'> | null;
}
export interface SalesOrderItem {
  id: string;
  sales_order_id: string;
  machine_model_id: string | null;
  description: string;
  quantity: number;
  unit_price: number;
}

export type ProductionStatus = 'PLANEJADA' | 'EM_ANDAMENTO' | 'PAUSADA' | 'CONCLUIDA' | 'CANCELADA';
export type StageStatus = 'PENDENTE' | 'EM_ANDAMENTO' | 'BLOQUEADA' | 'CONCLUIDA';

export interface ProductionOrderRow {
  id: string;
  code: string;
  title: string;
  status: ProductionStatus;
  priority: 1 | 2 | 3;
  planned_start: string | null;
  due_date: string | null;
  started_at: string | null;
  completed_at: string | null;
  sales_order_code: string | null;
  customer_name: string | null;
  model_name: string | null;
  stages_total: number;
  stages_done: number;
  current_stage: string | null;
  is_late: boolean;
}

export interface ProductionStage {
  id: string;
  production_order_id: string;
  sequence: number;
  name: string;
  status: StageStatus;
  responsible_id: string | null;
  started_at: string | null;
  completed_at: string | null;
  notes: string | null;
}

export interface StageEvent {
  id: number;
  stage_id: string;
  from_status: StageStatus | null;
  to_status: StageStatus;
  note: string | null;
  actor_id: string | null;
  created_at: string;
}

export type EquipmentKind = 'TERMOFORMADORA' | 'SELADORA_BLISTER';
export type EquipmentStatus = 'OPERANDO' | 'SETUP' | 'PARADA' | 'MANUTENCAO' | 'OFFLINE';
export interface EquipmentOverview {
  equipment_id: string;
  tag: string;
  name: string;
  kind: EquipmentKind;
  status: EquipmentStatus;
  location: string | null;
  last_reading_at: string | null;
  readings: number;
  avg_cycles_per_min: number | null;
  avg_heater_temp_c: number | null;
  avg_vacuum_kpa: number | null;
  units_produced: number;
  units_rejected: number;
  reject_rate_pct: number | null;
  availability_pct: number | null;
}
export interface EquipmentReading {
  id: number;
  equipment_id: string;
  recorded_at: string;
  status: EquipmentStatus;
  cycles_per_min: number | null;
  heater_temp_c: number | null;
  vacuum_kpa: number | null;
  units_produced: number;
  units_rejected: number;
  source: 'manual' | 'integracao';
}

export type MaterialCategory = 'MATERIA_PRIMA' | 'COMPONENTE' | 'PECA_REPOSICAO';
export interface Material {
  id: string;
  sku: string;
  name: string;
  category: MaterialCategory;
  unit: string;
  min_stock: number;
  current_stock: number;
  location: string | null;
  supplier: string | null;
  active: boolean;
  unit_cost?: number;
}
export type MovementKind = 'ENTRADA' | 'SAIDA' | 'AJUSTE';
export interface StockMovement {
  id: number;
  material_id: string;
  kind: MovementKind;
  quantity: number;
  balance_after: number;
  reason: string;
  reference: string | null;
  reverses_id: number | null;
  created_at: string;
}
export interface StockAlert {
  id: string;
  sku: string;
  name: string;
  category: MaterialCategory;
  unit: string;
  current_stock: number;
  min_stock: number;
  location: string | null;
  supplier: string | null;
  severity: 'CRITICO' | 'BAIXO';
  suggested_purchase: number;
}

export type ToolKind = 'MOLDE' | 'FERRAMENTA' | 'DISPOSITIVO';
export type ToolStatus = 'EM_FABRICACAO' | 'DISPONIVEL' | 'EM_USO' | 'EM_MANUTENCAO' | 'COM_CLIENTE' | 'DESCARTADO';
export interface Tooling {
  id: string;
  code: string;
  description: string;
  kind: ToolKind;
  customer_id: string | null;
  machine_model_id: string | null;
  status: ToolStatus;
  location: string;
  material: string | null;
  cavities: number | null;
  last_maintenance_at: string | null;
  notes: string | null;
  customers?: Pick<Customer, 'name'> | null;
  machine_models?: Pick<MachineModel, 'name'> | null;
}

export interface CustomerMachine {
  id: string;
  serial_number: string;
  machine_model_id: string;
  customer_id: string;
  installed_at: string | null;
  warranty_until: string | null;
  preventive_interval_days: number;
  site_location: string | null;
  active: boolean;
  customers?: Pick<Customer, 'name'> | null;
  machine_models?: Pick<MachineModel, 'name' | 'code' | 'category'> | null;
}

export type MaintenanceKind = 'PREVENTIVA' | 'CORRETIVA';
export type MaintenanceStatus = 'AGENDADA' | 'EM_EXECUCAO' | 'CONCLUIDA' | 'CANCELADA';
export interface MaintenanceOrder {
  id: string;
  code: string;
  customer_machine_id: string;
  kind: MaintenanceKind;
  status: MaintenanceStatus;
  scheduled_for: string;
  technician_id: string | null;
  description: string;
  report: string | null;
  started_at: string | null;
  completed_at: string | null;
  customer_machines?: (Pick<CustomerMachine, 'serial_number'> & {
    customers: Pick<Customer, 'name'> | null;
    machine_models: Pick<MachineModel, 'name'> | null;
  }) | null;
}

export interface PreventiveDue {
  customer_machine_id: string;
  serial_number: string;
  customer_name: string;
  model_name: string;
  last_preventive_at: string | null;
  next_due_date: string;
  already_scheduled: boolean;
}

export interface OrderProgress {
  id: string;
  code: string;
  status: SalesOrderStatus;
  order_date: string;
  expected_delivery: string | null;
  customer_name: string;
  items: {
    id: string;
    description: string;
    quantity: number;
    model: string | null;
    production: {
      code: string;
      status: ProductionStatus;
      due_date: string | null;
      stages: { sequence: number; name: string; status: StageStatus; completed_at: string | null }[] | null;
    } | null;
  }[];
}

export interface StaffMember {
  id: string;
  full_name: string;
  role: AppRole;
}

// ---------------------------------------------------------------------------
// Funcionários, financeiro, requisições e notificações (migration 0011)
// ---------------------------------------------------------------------------
export type DepartmentKind = 'SETOR' | 'AREA';
export interface Department {
  id: string;
  code: string;
  name: string;
  description: string | null;
  kind: DepartmentKind;
  parent_id: string | null;
  manager_id: string | null;
  active: boolean;
  created_at: string;
}

export interface JobFunction {
  id: string;
  code: string;
  name: string;
  description: string | null;
  active: boolean;
}

export interface EmployeeRow {
  id: string;
  full_name: string;
  email: string;
  role: AppRole;
  status: UserStatus;
  job_title: string | null;
  department_id: string | null;
  department_name: string | null;
  job_function_id: string | null;
  job_function_name: string | null;
  hire_date: string | null;
  is_sector_lead?: boolean;
}

export type PaymentStatus = 'PENDENTE' | 'PAGO' | 'CANCELADO';
export interface PayrollPayment {
  id: string;
  employee_id: string;
  amount: number;
  period_start: string;
  period_end: string;
  status: PaymentStatus;
  payment_date: string | null;
  notes: string | null;
  created_at: string;
  employee?: Pick<Profile, 'full_name'> | null;
}

export type ExpenseCategory = 'MATERIAL' | 'ENERGIA' | 'MANUTENCAO' | 'LOGISTICA' | 'SERVICOS' | 'ADMINISTRATIVO' | 'OUTROS';
export interface Expense {
  id: string;
  category: ExpenseCategory;
  description: string;
  amount: number;
  expense_date: string;
  department_id: string | null;
  production_order_id: string | null;
  notes: string | null;
  created_at: string;
  departments?: Pick<Department, 'name'> | null;
  production_orders?: { code: string } | null;
}

export type CostKind = 'MAO_DE_OBRA' | 'ENERGIA' | 'OUTROS';
export interface ProductionCostRow {
  production_order_id: string;
  code: string;
  title: string;
  status: ProductionStatus;
  materials_total: number;
  labor_total: number;
  energy_total: number;
  other_total: number;
  total_cost: number;
  last_entry_at: string | null;
}
export interface CostEntry {
  id: number;
  production_order_id: string;
  kind: CostKind;
  description: string | null;
  hours: number | null;
  rate: number | null;
  consumption_kwh: number | null;
  amount: number;
  created_at: string;
  employee?: Pick<Profile, 'full_name'> | null;
  equipment?: { tag: string; name: string } | null;
}

export type StockRequestStatus = 'PENDENTE' | 'APROVADA' | 'EM_SEPARACAO' | 'CONCLUIDA' | 'CANCELADA';
export type StockRequestAction = 'approve' | 'separate' | 'complete' | 'cancel';
export interface StockRequestItem {
  material_id: string;
  sku: string;
  name: string;
  unit: string;
  quantity: number;
  available: number;
}
export interface StockRequestRow {
  id: string;
  code: string;
  status: StockRequestStatus;
  requested_by: string;
  requester_name: string;
  production_order_id: string | null;
  production_order_code: string | null;
  notes: string | null;
  requires_attention: boolean;
  cancellation_reason: string | null;
  created_at: string;
  completed_at: string | null;
  items: StockRequestItem[];
}

export interface PickerMaterial {
  id: string;
  sku: string;
  name: string;
  unit: string;
  current_stock: number;
}
export interface PickerOrder {
  id: string;
  code: string;
  title: string;
}

export type NotificationCategory = 'GERAL' | 'ESTOQUE' | 'REQUISICAO' | 'PRODUCAO' | 'FINANCEIRO' | 'ADMIN' | 'MENSAGEM';
export interface AppNotification {
  id: string;
  title: string;
  message: string;
  category: NotificationCategory;
  link: string | null;
  read_at: string | null;
  created_at: string;
}

export type ReportKey = 'inventory' | 'consumption' | 'requests' | 'production' | 'time' | 'orders' | 'costs' | 'expenses' | 'employees';
export interface ReportColumn {
  key: string;
  label: string;
  kind?: 'number' | 'currency' | 'date' | 'datetime';
}
export interface ReportDataset {
  key: ReportKey;
  from: string;
  to: string;
  columns: ReportColumn[];
  rows: Record<string, unknown>[];
}

// ---------------------------------------------------------------------------
// Relatórios de trabalho (migration 0021)
// ---------------------------------------------------------------------------
export type WorkReportStatus = 'ENVIADO' | 'APROVADO' | 'DEVOLVIDO';
export type WorkReportResult = 'DEU_CERTO' | 'PROBLEMA';
export interface WorkReportRow {
  id: string;
  author_id: string;
  author_name: string;
  sector: AppRole;
  result: WorkReportResult;
  description: string;
  status: WorkReportStatus;
  review_note: string | null;
  reviewer_name: string | null;
  reviewed_at: string | null;
  applied_to_target: boolean;
  submitted_at: string;
  production_stage_id: string | null;
  stage_label: string | null;
  maintenance_order_id: string | null;
  maintenance_label: string | null;
  can_review: boolean;
  attachments?: import('@/components/ui/Anexos').AnexoSalvo[];
}
export interface WorkReportTarget {
  kind: 'ETAPA' | 'MANUTENCAO';
  id: string;
  label: string;
}
