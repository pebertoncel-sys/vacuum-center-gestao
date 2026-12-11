import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { limparDadosOffline } from '@/lib/offline';
import type { Session } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '@/lib/supabase';
import type { MyAccess, Permission } from '@/types/domain';

interface AuthContextValue {
  session: Session | null;
  access: MyAccess | null;
  loading: boolean;
  can: (permission: Permission) => boolean;
  signOut: (reason?: string) => Promise<void>;
  refreshAccess: () => Promise<void>;
  signOutReason: string | null;
  clearSignOutReason: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'touchstart', 'scroll'] as const;

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [signOutReason, setSignOutReason] = useState<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession()
      .then(({ data }) => setSession(data.session))
      .catch(() => setSession(null))
      .finally(() => setSessionLoading(false));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      if (!s) queryClient.clear(); // não deixa dados de outro usuário em cache
    });
    return () => sub.subscription.unsubscribe();
  }, [queryClient]);

  const userId = session?.user.id;
  const accessQuery = useQuery({
    queryKey: ['access', userId],
    enabled: !!userId,
    staleTime: 60_000,
    refetchOnWindowFocus: true, // revalida papel/status ao voltar para a aba
    queryFn: async () => unwrap(await supabase.rpc('get_my_access')) as MyAccess,
  });

  const access = userId ? (accessQuery.data ?? null) : null;
  const permissions = useMemo(() => new Set(access?.permissions ?? []), [access]);
  const can = useCallback((p: Permission) => permissions.has(p), [permissions]);

  const signOut = useCallback(
    async (reason?: string) => {
      setSignOutReason(reason ?? null);
      await supabase.auth.signOut({ scope: 'local' });
      queryClient.clear();
      await limparDadosOffline();   // dados guardados no aparelho são de quem saiu
    },
    [queryClient],
  );

  // Encerramento por inatividade (política configurável em Configurações)
  const idleTimer = useRef<number>();
  const idleMinutes = Number(access?.session_idle_minutes ?? 30);
  useEffect(() => {
    if (!session || !idleMinutes) return;
    const reset = () => {
      window.clearTimeout(idleTimer.current);
      idleTimer.current = window.setTimeout(
        () => void signOut('Sua sessão foi encerrada por inatividade. Entre novamente.'),
        idleMinutes * 60_000,
      );
    };
    reset();
    ACTIVITY_EVENTS.forEach((e) => window.addEventListener(e, reset, { passive: true }));
    return () => {
      window.clearTimeout(idleTimer.current);
      ACTIVITY_EVENTS.forEach((e) => window.removeEventListener(e, reset));
    };
  }, [session, idleMinutes, signOut]);

  const value: AuthContextValue = {
    session,
    access,
    loading: sessionLoading || (!!userId && accessQuery.isLoading),
    can,
    signOut,
    refreshAccess: async () => {
      await accessQuery.refetch();
    },
    signOutReason,
    clearSignOutReason: () => setSignOutReason(null),
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de <AuthProvider>');
  return ctx;
}
