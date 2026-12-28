import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { RequireAuth, RequirePermission } from '@/auth/guards';
import { useAuth } from '@/auth/AuthProvider';
import { AppShell } from '@/components/layout/AppShell';
import { Spinner } from '@/components/ui/Feedback';
import { homePath } from '@/lib/navigation';
import { ehErroDeArquivo, recarregarUmaVez } from '@/lib/recuperacao';
import { registrarTela } from '@/lib/precarregar';
import type { Permission } from '@/types/domain';
import { LoginPage } from '@/pages/auth/LoginPage';
import { ForgotPasswordPage } from '@/pages/auth/ForgotPasswordPage';
import { ResetPasswordPage } from '@/pages/auth/ResetPasswordPage';
import { AcceptInvitePage } from '@/pages/auth/AcceptInvitePage';
import { ForbiddenPage, NotFoundPage } from '@/pages/ErrorPages';

// Carregamento sob demanda: o código de um módulo só é baixado por quem
// tem permissão para abri-lo.
function page<T extends Record<string, ComponentType>>(loader: () => Promise<T>, name: keyof T) {
  registrarTela(loader);
  return lazy(() => loader().then((m) => ({ default: m[name] as ComponentType })).catch((e) => {
    // Versão antiga aberta depois de uma atualização: recarrega e já abre a nova
    if (ehErroDeArquivo(e) && recarregarUmaVez()) return new Promise<{ default: ComponentType }>(() => {});
    throw e;
  }));
}

const DashboardPage = page(() => import('@/pages/DashboardPage'), 'DashboardPage');
const UsersPage = page(() => import('@/pages/admin/UsersPage'), 'UsersPage');
const AuditPage = page(() => import('@/pages/admin/AuditPage'), 'AuditPage');
const SettingsPage = page(() => import('@/pages/admin/SettingsPage'), 'SettingsPage');
const ProductionOrdersPage = page(() => import('@/pages/producao/ProductionOrdersPage'), 'ProductionOrdersPage');
const ProductionOrderDetailPage = page(() => import('@/pages/producao/ProductionOrderDetailPage'), 'ProductionOrderDetailPage');
const EquipmentPage = page(() => import('@/pages/producao/EquipmentPage'), 'EquipmentPage');
const MaterialsPage = page(() => import('@/pages/estoque/MaterialsPage'), 'MaterialsPage');
const StockAlertsPage = page(() => import('@/pages/estoque/StockAlertsPage'), 'StockAlertsPage');
const ToolingPage = page(() => import('@/pages/estoque/ToolingPage'), 'ToolingPage');
const OrdersPage = page(() => import('@/pages/vendas/OrdersPage'), 'OrdersPage');
const OrderDetailPage = page(() => import('@/pages/vendas/OrderDetailPage'), 'OrderDetailPage');
const CustomersPage = page(() => import('@/pages/vendas/CustomersPage'), 'CustomersPage');
const MachinesPage = page(() => import('@/pages/manutencao/MachinesPage'), 'MachinesPage');
const MaintenanceSchedulePage = page(() => import('@/pages/manutencao/MaintenanceSchedulePage'), 'MaintenanceSchedulePage');
const PortalPage = page(() => import('@/pages/portal/PortalPage'), 'PortalPage');
const PortalOrderPage = page(() => import('@/pages/portal/PortalOrderPage'), 'PortalOrderPage');
const StockRequestsPage = page(() => import('@/pages/estoque/StockRequestsPage'), 'StockRequestsPage');
const EmployeesPage = page(() => import('@/pages/funcionarios/EmployeesPage'), 'EmployeesPage');
const DepartmentsPage = page(() => import('@/pages/funcionarios/DepartmentsPage'), 'DepartmentsPage');
const JobFunctionsPage = page(() => import('@/pages/funcionarios/JobFunctionsPage'), 'JobFunctionsPage');
const PaymentsPage = page(() => import('@/pages/funcionarios/PaymentsPage'), 'PaymentsPage');
const PontoPage = page(() => import('@/pages/funcionarios/PontoPage'), 'PontoPage');
const TotemPage = page(() => import('@/pages/funcionarios/TotemPage'), 'TotemPage');
const MarcarPontoPage = page(() => import('@/pages/funcionarios/MarcarPontoPage'), 'MarcarPontoPage');
const PontoEntradaSaidaPage = page(() => import('@/pages/funcionarios/ponto/PontoMenu'), 'PontoEntradaSaidaPage');
const PontoIntervaloPage = page(() => import('@/pages/funcionarios/ponto/PontoMenu'), 'PontoIntervaloPage');
const PontoHorasPage = page(() => import('@/pages/funcionarios/ponto/PontoMenu'), 'PontoHorasPage');
const PontoAjustesPage = page(() => import('@/pages/funcionarios/ponto/PontoMenu'), 'PontoAjustesPage');
const PontoNfcPage = page(() => import('@/pages/funcionarios/ponto/PontoMenu'), 'PontoNfcPage');
const TasksPage = page(() => import('@/pages/tarefas/TasksPage'), 'TasksPage');
const MessagesPage = page(() => import('@/pages/mensagens/MessagesPage'), 'MessagesPage');
const ExpensesPage = page(() => import('@/pages/financeiro/ExpensesPage'), 'ExpensesPage');
const CostsPage = page(() => import('@/pages/financeiro/CostsPage'), 'CostsPage');
const ReportsPage = page(() => import('@/pages/financeiro/ReportsPage'), 'ReportsPage');
const MyWorkReportsPage = page(() => import('@/pages/relatorios/MyWorkReportsPage'), 'MyWorkReportsPage');
const ReviewWorkReportsPage = page(() => import('@/pages/relatorios/ReviewWorkReportsPage'), 'ReviewWorkReportsPage');
const NotificationsPage = page(() => import('@/pages/conta/NotificationsPage'), 'NotificationsPage');
const CompartilharPage = page(() => import('@/pages/conta/CompartilharPage'), 'CompartilharPage');
const ProfilePage = page(() => import('@/pages/conta/ProfilePage'), 'ProfilePage');

function Guard({ p, children }: { p: Permission | Permission[]; children: ReactNode }) {
  return (
    <RequirePermission permission={p}>
      <Suspense fallback={<Spinner className="py-10" />}>{children}</Suspense>
    </RequirePermission>
  );
}

function HomeRedirect() {
  const { access, can } = useAuth();
  if (can('dashboard.read')) return <Guard p="dashboard.read"><DashboardPage /></Guard>;
  return <Navigate to={homePath(access?.permissions ?? [], access?.profile?.role)} replace />;
}

export default function App() {
  return (
    <Routes>
      {/* Públicas */}
      <Route path="/login" element={<LoginPage />} />
      <Route path="/esqueci-senha" element={<ForgotPasswordPage />} />
      <Route path="/redefinir-senha" element={<ResetPasswordPage />} />
      <Route path="/cadastro-funcionario" element={<AcceptInvitePage />} />
      <Route path="/totem" element={<Suspense fallback={null}><TotemPage /></Suspense>} />

      {/* Protegidas: sessão + perfil ACTIVE + permissão por rota */}
      <Route element={<RequireAuth />}>
        <Route element={<AppShell />}>
          <Route index element={<HomeRedirect />} />

          <Route path="admin/usuarios" element={<Guard p="users.read"><UsersPage /></Guard>} />
          <Route path="admin/auditoria" element={<Guard p="audit.read"><AuditPage /></Guard>} />
          <Route path="admin/configuracoes" element={<Guard p="settings.manage"><SettingsPage /></Guard>} />

          <Route path="producao" element={<Guard p="production.read"><ProductionOrdersPage /></Guard>} />
          <Route path="producao/ordens/:id" element={<Guard p="production.read"><ProductionOrderDetailPage /></Guard>} />
          <Route path="producao/equipamentos" element={<Guard p="equipment.read"><EquipmentPage /></Guard>} />

          <Route path="estoque/materiais" element={<Guard p="inventory.read"><MaterialsPage /></Guard>} />
          <Route path="estoque/alertas" element={<Guard p="inventory.read"><StockAlertsPage /></Guard>} />
          <Route path="estoque/ferramental" element={<Guard p="molds.read"><ToolingPage /></Guard>} />
          <Route path="estoque/requisicoes" element={<Guard p={['requests.create', 'requests.read']}><StockRequestsPage /></Guard>} />

          <Route path="tarefas" element={<Guard p="tasks.read"><TasksPage /></Guard>} />
          <Route path="mensagens" element={<Guard p="messages.use"><MessagesPage /></Guard>} />
          <Route path="relatorios-trabalho" element={<Guard p="work_reports.create"><MyWorkReportsPage /></Guard>} />
          <Route path="relatorios-trabalho/aprovar" element={<Guard p="work_reports.review"><ReviewWorkReportsPage /></Guard>} />

          <Route path="funcionarios" element={<Guard p="employees.read"><EmployeesPage /></Guard>} />
          <Route path="funcionarios/setores" element={<Guard p="employees.read"><DepartmentsPage /></Guard>} />
          <Route path="funcionarios/funcoes" element={<Guard p="employees.read"><JobFunctionsPage /></Guard>} />
          <Route path="funcionarios/pagamentos" element={<Guard p="payroll.read"><PaymentsPage /></Guard>} />
          <Route path="funcionarios/ponto" element={<Guard p={['timeclock.punch', 'timeclock.manage']}><PontoPage /></Guard>} />
          <Route path="funcionarios/ponto/entrada-saida" element={<Guard p="timeclock.punch"><PontoEntradaSaidaPage /></Guard>} />
          <Route path="funcionarios/ponto/intervalo" element={<Guard p="timeclock.punch"><PontoIntervaloPage /></Guard>} />
          <Route path="funcionarios/ponto/horas" element={<Guard p="timeclock.punch"><PontoHorasPage /></Guard>} />
          <Route path="funcionarios/ponto/ajustes" element={<Guard p="timeclock.punch"><PontoAjustesPage /></Guard>} />
          <Route path="funcionarios/ponto/nfc" element={<Guard p="timeclock.punch"><PontoNfcPage /></Guard>} />
          <Route path="ponto/marcar" element={<Guard p="timeclock.punch"><MarcarPontoPage /></Guard>} />

          <Route path="gastos" element={<Guard p="expenses.read"><ExpensesPage /></Guard>} />
          <Route path="custos" element={<Guard p="costs.read"><CostsPage /></Guard>} />
          <Route path="relatorios" element={<Guard p="reports.read"><ReportsPage /></Guard>} />

          {/* Conta: todo usuário ativo */}
          <Route path="notificacoes" element={<Suspense fallback={<Spinner className="py-10" />}><NotificationsPage /></Suspense>} />
          <Route path="perfil/compartilhar" element={<Suspense fallback={<Spinner className="py-10" />}><CompartilharPage /></Suspense>} />
          <Route path="perfil" element={<Suspense fallback={<Spinner className="py-10" />}><ProfilePage /></Suspense>} />
          <Route path="historico" element={<Navigate to="/admin/auditoria" replace />} />

          <Route path="pedidos" element={<Guard p="orders.read"><OrdersPage /></Guard>} />
          <Route path="pedidos/:id" element={<Guard p="orders.read"><OrderDetailPage /></Guard>} />
          <Route path="clientes" element={<Guard p="orders.read"><CustomersPage /></Guard>} />

          <Route path="manutencao/maquinas" element={<Guard p="machines.read"><MachinesPage /></Guard>} />
          <Route path="manutencao/cronograma" element={<Guard p="maintenance.read"><MaintenanceSchedulePage /></Guard>} />

          <Route path="portal" element={<Guard p="portal.read"><PortalPage /></Guard>} />
          <Route path="portal/pedido/:id" element={<Guard p={['portal.read', 'orders.read']}><PortalOrderPage /></Guard>} />

          <Route path="acesso-negado" element={<ForbiddenPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
