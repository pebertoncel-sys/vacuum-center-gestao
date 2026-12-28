import { useReducer, type ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './AuthProvider';
import { FullPageSpinner } from '@/components/ui/Feedback';
import type { Permission } from '@/types/domain';
import { faltaProteger, ProtegerAcesso } from '@/components/layout/ContaSalva';
import { AccountStatusPage } from '@/pages/auth/AccountStatusPage';

/** Exige sessão válida, perfil ACTIVE e, no celular ou tablet, biometria ou PIN configurado. */
export function RequireAuth() {
  const { session, access, loading } = useAuth();
  const location = useLocation();
  const [, conferirDeNovo] = useReducer((n: number) => n + 1, 0);

  if (loading) return <FullPageSpinner label="Verificando acesso…" />;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  if (!access) return <AccountStatusPage status="MISSING" />;
  if (access.profile.status !== 'ACTIVE') return <AccountStatusPage status={access.profile.status} />;
  if (faltaProteger(access.profile.id)) return <ProtegerAcesso onPronto={conferirDeNovo} />;
  return <Outlet />;
}

/** Exige a permissão (ou ao menos uma da lista) para renderizar a rota. */
export function RequirePermission({ permission, children }: { permission: Permission | Permission[]; children: ReactNode }) {
  const { can } = useAuth();
  const list = Array.isArray(permission) ? permission : [permission];
  if (!list.some(can)) return <Navigate to="/acesso-negado" replace />;
  return <>{children}</>;
}

/** Renderiza o conteúdo apenas se o usuário tiver a permissão (botões, ações). */
export function Can({ permission, children, fallback = null }: { permission: Permission; children: ReactNode; fallback?: ReactNode }) {
  const { can } = useAuth();
  return <>{can(permission) ? children : fallback}</>;
}
