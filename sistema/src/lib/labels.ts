// Rótulos pt-BR e tons visuais dos estados do sistema.
import type {
  AppRole,
  CostKind,
  DepartmentKind,
  ExpenseCategory,
  NotificationCategory,
  PaymentStatus,
  StockRequestStatus,
  EquipmentStatus,
  InviteStatus,
  MachineCategory,
  MaintenanceStatus,
  MaterialCategory,
  ProductionStatus,
  SalesOrderStatus,
  StageStatus,
  ToolStatus,
  UserStatus,
  WorkReportResult,
  WorkReportStatus,
} from '@/types/domain';

export type Tone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'accent';
type LabelMap<K extends string> = Record<K, { label: string; tone: Tone }>;

export const ROLE_LABELS: Record<AppRole, string> = {
  admin: 'TI',
  administracao: 'Administração',
  producao: 'Produção',
  estoque: 'Estoque e Ferramental',
  almoxarifado: 'Almoxarifado',
  ferramentaria: 'Ferramentaria',
  manutencao: 'Manutenção e Suporte',
  eletricista: 'Eletricista geral',
  assistencia: 'Assistência técnica',
  vendas: 'Comercial',
  financeiro: 'Financeiro',
  cliente: 'Cliente (Portal)',
};

/** Todos os papéis (setores), na ordem em que aparecem nas listas. */
export const ALL_ROLES: AppRole[] = [
  'admin', 'administracao', 'producao', 'estoque', 'almoxarifado', 'ferramentaria',
  'manutencao', 'eletricista', 'assistencia', 'vendas', 'financeiro', 'cliente',
];

export const USER_STATUS: LabelMap<UserStatus> = {
  PENDING: { label: 'Aguardando aprovação', tone: 'warning' },
  ACTIVE: { label: 'Ativo', tone: 'success' },
  SUSPENDED: { label: 'Suspenso', tone: 'danger' },
  ARCHIVED: { label: 'Arquivado', tone: 'neutral' },
};

export const INVITE_STATUS: LabelMap<InviteStatus> = {
  PENDING: { label: 'Pendente', tone: 'neutral' },
  SENT: { label: 'Enviado', tone: 'info' },
  FAILED: { label: 'Falha no envio', tone: 'danger' },
  ACCEPTED: { label: 'Aceito', tone: 'success' },
  REVOKED: { label: 'Revogado', tone: 'neutral' },
  EXPIRED: { label: 'Expirado', tone: 'warning' },
};

export const PRODUCTION_STATUS: LabelMap<ProductionStatus> = {
  PLANEJADA: { label: 'Planejada', tone: 'neutral' },
  EM_ANDAMENTO: { label: 'Em andamento', tone: 'info' },
  PAUSADA: { label: 'Pausada', tone: 'warning' },
  CONCLUIDA: { label: 'Concluída', tone: 'success' },
  CANCELADA: { label: 'Cancelada', tone: 'neutral' },
};

export const STAGE_STATUS: LabelMap<StageStatus> = {
  PENDENTE: { label: 'Pendente', tone: 'neutral' },
  EM_ANDAMENTO: { label: 'Em andamento', tone: 'info' },
  BLOQUEADA: { label: 'Bloqueada', tone: 'danger' },
  CONCLUIDA: { label: 'Concluída', tone: 'success' },
};

export const EQUIPMENT_STATUS: LabelMap<EquipmentStatus> = {
  OPERANDO: { label: 'Operando', tone: 'success' },
  SETUP: { label: 'Setup', tone: 'info' },
  PARADA: { label: 'Parada', tone: 'danger' },
  MANUTENCAO: { label: 'Manutenção', tone: 'warning' },
  OFFLINE: { label: 'Sem sinal', tone: 'neutral' },
};

export const SALES_STATUS: LabelMap<SalesOrderStatus> = {
  RASCUNHO: { label: 'Rascunho', tone: 'neutral' },
  CONFIRMADO: { label: 'Confirmado', tone: 'info' },
  EM_PRODUCAO: { label: 'Em produção', tone: 'accent' },
  PRONTO: { label: 'Pronto p/ entrega', tone: 'success' },
  ENTREGUE: { label: 'Entregue', tone: 'success' },
  CANCELADO: { label: 'Cancelado', tone: 'neutral' },
};

export const TOOL_STATUS: LabelMap<ToolStatus> = {
  EM_FABRICACAO: { label: 'Em fabricação', tone: 'info' },
  DISPONIVEL: { label: 'Disponível', tone: 'success' },
  EM_USO: { label: 'Em uso', tone: 'accent' },
  EM_MANUTENCAO: { label: 'Em manutenção', tone: 'warning' },
  COM_CLIENTE: { label: 'Com o cliente', tone: 'neutral' },
  DESCARTADO: { label: 'Descartado', tone: 'neutral' },
};

export const MAINTENANCE_STATUS: LabelMap<MaintenanceStatus> = {
  AGENDADA: { label: 'Agendada', tone: 'info' },
  EM_EXECUCAO: { label: 'Em execução', tone: 'accent' },
  CONCLUIDA: { label: 'Concluída', tone: 'success' },
  CANCELADA: { label: 'Cancelada', tone: 'neutral' },
};

export const MACHINE_CATEGORY: Record<MachineCategory, string> = {
  AUTOMATICA: 'Automática',
  SEMIAUTOMATICA: 'Semiautomática',
  SELADORA: 'Seladora de blister',
};

export const MATERIAL_CATEGORY: Record<MaterialCategory, string> = {
  MATERIA_PRIMA: 'Matéria-prima',
  COMPONENTE: 'Componente',
  PECA_REPOSICAO: 'Peça de reposição',
};

export const STOCK_REQUEST_STATUS: LabelMap<StockRequestStatus> = {
  PENDENTE: { label: 'Pendente', tone: 'warning' },
  APROVADA: { label: 'Aprovada', tone: 'info' },
  EM_SEPARACAO: { label: 'Em separação', tone: 'accent' },
  CONCLUIDA: { label: 'Concluída', tone: 'success' },
  CANCELADA: { label: 'Cancelada', tone: 'neutral' },
};

export const WORK_REPORT_STATUS: LabelMap<WorkReportStatus> = {
  ENVIADO: { label: 'Enviado', tone: 'info' },
  APROVADO: { label: 'Aprovado', tone: 'success' },
  DEVOLVIDO: { label: 'Devolvido', tone: 'warning' },
};

export const WORK_REPORT_RESULT: LabelMap<WorkReportResult> = {
  DEU_CERTO: { label: 'Deu certo', tone: 'success' },
  PROBLEMA: { label: 'Teve problema', tone: 'danger' },
};

export const PAYMENT_STATUS: LabelMap<PaymentStatus> = {
  PENDENTE: { label: 'Pendente', tone: 'warning' },
  PAGO: { label: 'Pago', tone: 'success' },
  CANCELADO: { label: 'Cancelado', tone: 'neutral' },
};

export const EXPENSE_CATEGORY: Record<ExpenseCategory, string> = {
  MATERIAL: 'Materiais',
  ENERGIA: 'Energia',
  MANUTENCAO: 'Manutenção',
  LOGISTICA: 'Logística e frete',
  SERVICOS: 'Serviços de terceiros',
  ADMINISTRATIVO: 'Administrativo',
  OUTROS: 'Outros',
};

export const COST_KIND: Record<CostKind, string> = {
  MAO_DE_OBRA: 'Mão de obra',
  ENERGIA: 'Energia',
  OUTROS: 'Outros',
};

export const DEPARTMENT_KIND: Record<DepartmentKind, string> = {
  SETOR: 'Setor',
  AREA: 'Área de trabalho',
};

export const NOTIFICATION_CATEGORY: LabelMap<NotificationCategory> = {
  GERAL: { label: 'Geral', tone: 'neutral' },
  ESTOQUE: { label: 'Estoque', tone: 'warning' },
  REQUISICAO: { label: 'Requisição', tone: 'info' },
  PRODUCAO: { label: 'Produção', tone: 'accent' },
  FINANCEIRO: { label: 'Financeiro', tone: 'success' },
  ADMIN: { label: 'Administração', tone: 'danger' },
  MENSAGEM: { label: 'Mensagem', tone: 'info' },
};
