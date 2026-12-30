import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { definirUsuarioDados, limparDadosOffline } from '@/lib/offline';
import { bancoNoAr, contaSalva, entraDireto, esquecerEntrada, guardarSessao, sessaoDaConta, type PessoaOffline } from '@/lib/entradaOffline';
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase, unwrap } from '@/lib/supabase';
import { definirPessoaDaRede, esquecerPasse, guardarRede, vigiarServidores } from '@/lib/reserva';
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
  /** Entrou sem o banco (dados guardados no aparelho). */
  semBanco: boolean;
  /** Entrada com o banco fora do ar (senha ou PIN já conferidos no aparelho; com PIN não há senha para guardar). */
  entrarSemBanco: (pessoa: PessoaOffline, senha: string | null) => void;
  /** Conta salva com PIN ou biometria já conferidos: entra sem senha, com ou sem o banco. 'senha' = a sessão guardada não vale mais. */
  entrarDireto: (pessoa: PessoaOffline) => Promise<'ok' | 'senha'>;
}

/** Sessão "de mentira" para quem entrou sem banco: só identifica a pessoa (sem chave do banco). */
function sessaoLocal(p: PessoaOffline): Session {
  return {
    access_token: '', refresh_token: '', token_type: 'bearer', expires_in: 0, expires_at: 0,
    user: { id: p.id, email: p.email, aud: 'authenticated', app_metadata: {}, user_metadata: { full_name: p.nome }, created_at: '' },
  } as Session;
}

/** Entrada sem banco desta aba/app aberto (só a identificação; sobrevive a recarregar a página, não a fechar o app). */
const SEM_BANCO = 'vc-sem-banco';
function entradaDaAba(): PessoaOffline | null {
  try { const v = JSON.parse(sessionStorage.getItem(SEM_BANCO) ?? 'null'); return v?.id ? v : null; } catch { return null; }
}
function lembrarNaAba(p: PessoaOffline | null) {
  try { if (p) sessionStorage.setItem(SEM_BANCO, JSON.stringify(p)); else sessionStorage.removeItem(SEM_BANCO); } catch { /* ok */ }
}

/** Sessão guardada pelo próprio cliente do banco (continua lá quando a renovação falha por falta de conexão). */
function sessaoGuardada(): Session | null {
  try {
    const v = JSON.parse(localStorage.getItem('vc-gestao-auth') ?? 'null');
    const s = v?.currentSession ?? v;
    return s?.user?.id && s?.refresh_token ? (s as Session) : null;
  } catch { return null; }
}

/** Quem está com a sessão aberta neste aparelho (sabido na hora, antes de falar com o banco). */
export const quemEstaDentro = (): string | null => sessaoGuardada()?.user.id ?? entradaDaAba()?.id ?? null;

const AuthContext = createContext<AuthContextValue | null>(null);

const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'touchstart', 'scroll'] as const;

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [signOutReason, setSignOutReason] = useState<string | null>(null);
  // Entrada sem banco: a pessoa e (só na memória) a senha, para entrar de verdade quando o banco voltar.
  const [offline, setOffline] = useState<PessoaOffline | null>(null);
  const senhaNaMemoria = useRef<string | null>(null);

  useEffect(() => {
    supabase.auth.getSession()
      .then(async ({ data, error }) => {
        if (data.session) { setSession(data.session); return; }
        // A sessão expirou e não deu para renovar porque o banco está fora: continua dentro com os dados do aparelho
        // (o cliente do banco renova sozinho quando ele voltar).
        const guardada = sessaoGuardada();
        const daAba = entradaDaAba();
        if (!guardada && !daAba) return;
        if (isAuthRetryableFetchError(error) || !(await bancoNoAr())) {
          setOffline(guardada ? { id: guardada.user.id, email: guardada.user.email ?? '', nome: (guardada.user.user_metadata?.full_name as string | undefined) ?? null } : daAba);
        } else lembrarNaAba(null);
      })
      .catch(() => setSession(null))
      .finally(() => setSessionLoading(false));
    const { data: sub } = supabase.auth.onAuthStateChange((evento, s) => {
      if (!s && evento === 'INITIAL_SESSION') return;   // sem sessão ou sem banco: já resolvido acima, sem limpar a tela
      setSession(s);
      if (s) { setOffline(null); senhaNaMemoria.current = null; lembrarNaAba(null); }
      else queryClient.clear(); // não deixa dados de outro usuário em cache
    });
    return () => sub.subscription.unsubscribe();
  }, [queryClient]);

  // Sem banco: a cada 20 s confere se ele voltou; voltou, entra de verdade e envia o que ficou na fila.
  useEffect(() => {
    if (!offline || session) return;
    let parar = false;
    const tentar = async () => {
      if (parar || !(await bancoNoAr())) return;
      if (sessaoGuardada()) {
        const { data, error } = await supabase.auth.refreshSession();
        if (data.session || parar) return;
        if (error && isAuthRetryableFetchError(error)) return;
      }
      if (senhaNaMemoria.current) {
        const { error } = await supabase.auth.signInWithPassword({ email: offline.email, password: senhaNaMemoria.current });
        if (!error || isAuthRetryableFetchError(error)) return;
        esquecerEntrada(offline.id);   // a senha mudou no banco: a impressão guardada não vale mais
      }
      if (parar) return;
      setOffline(null); lembrarNaAba(null);
      setSignOutReason('O banco voltou. Entre de novo para continuar (o que você lançou sem conexão está guardado e é enviado depois de entrar).');
    };
    const t = window.setInterval(() => void tentar(), 20_000);
    void tentar();
    return () => { parar = true; window.clearInterval(t); };
  }, [offline, session]);

  // Prioridade dos servidores: guarda o passe e a lista enquanto o banco está no ar, e usa sempre o primeiro que estiver bem.
  const idDaSessao = session?.user.id;
  useEffect(() => {
    if (!idDaSessao) return;
    const guardar = async () => {
      const { data, error } = await supabase.rpc('rede_passe');
      if (!error) guardarRede(idDaSessao, data as Parameters<typeof guardarRede>[1]);
    };
    void guardar();
    const denovo = () => void guardar();
    const t = window.setInterval(denovo, 10 * 60_000);
    // Mudou a lista de servidores, trocou de servidor ou a conexão voltou: busca de novo.
    const quando = ['vc-rede-lista', 'vc-com-conexao'];
    quando.forEach((e) => window.addEventListener(e, denovo));
    return () => { window.clearInterval(t); quando.forEach((e) => window.removeEventListener(e, denovo)); };
  }, [idDaSessao]);
  useEffect(() => {
    const trocou = async () => {
      if (sessaoGuardada()) await supabase.auth.refreshSession().catch(() => undefined);
      void queryClient.invalidateQueries();
      window.dispatchEvent(new Event('vc-com-conexao'));   // envia o que estiver na fila
    };
    window.addEventListener('vc-rede', trocou);
    const parar = vigiarServidores();
    return () => { parar(); window.removeEventListener('vc-rede', trocou); };
  }, [queryClient]);

  const sessaoEfetiva = session ?? (offline ? sessaoLocal(offline) : null);
  const userId = sessaoEfetiva?.user.id;
  definirUsuarioDados(userId ?? null);   // antes de qualquer consulta desta pessoa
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
      const quem = session?.user.id ?? offline?.id ?? null;
      setOffline(null); senhaNaMemoria.current = null; lembrarNaAba(null);
      // Conta salva com PIN ou biometria: a sessão sai de uso e fica guardada com a conta, para a pessoa entrar direto depois.
      const guardada = localStorage.getItem('vc-gestao-auth');
      if (quem && entraDireto(quem) && guardada && sessaoGuardada()?.user.id === quem) {
        guardarSessao(quem, guardada);
        localStorage.removeItem('vc-gestao-auth');
        setSession(null); queryClient.clear();
        return;
      }
      const saiu = await supabase.auth.signOut({ scope: 'local' }).catch((error: unknown) => ({ error }));
      // Com o banco fora do ar o cliente não encerra a sessão: apaga a deste aparelho aqui mesmo.
      if (saiu.error) { try { localStorage.removeItem('vc-gestao-auth'); } catch { /* ok */ } setSession(null); }
      queryClient.clear();
      // Saída automática (inatividade): os dados ficam no aparelho para a pessoa poder entrar mesmo com o banco fora.
      // "Sair" pelo botão: apaga os dados dela deste aparelho, a não ser que ela tenha salvado a conta aqui
      // (aí só "Remover conta" apaga; senão a conta salva não abriria sem o banco).
      if (!reason && !contaSalva(quem)) { esquecerPasse(quem); await limparDadosOffline(quem); if (quem) esquecerEntrada(quem); }
    },
    [queryClient, session, offline],
  );

  const entrarSemBanco = useCallback((pessoa: PessoaOffline, senha: string | null) => {
    senhaNaMemoria.current = senha; lembrarNaAba(pessoa); setOffline(pessoa);
  }, []);
  const entrarDireto = useCallback(async (pessoa: PessoaOffline): Promise<'ok' | 'senha'> => {
    const guardada = sessaoDaConta(pessoa.id);
    let chave = '';
    try { const v = JSON.parse(guardada ?? 'null'); chave = (v?.currentSession ?? v)?.refresh_token ?? ''; } catch { /* sessão ilegível */ }
    definirPessoaDaRede(pessoa.id);
    if (await bancoNoAr()) {
      if (!chave) return 'senha';
      const { data, error } = await supabase.auth.refreshSession({ refresh_token: chave });
      if (data.session) { guardarSessao(pessoa.id, null); return 'ok'; }
      if (!isAuthRetryableFetchError(error)) { guardarSessao(pessoa.id, null); return 'senha'; }
    }
    // Sem o banco: abre os dados do aparelho; a sessão volta ao lugar dela e é renovada sozinha quando ele voltar.
    if (chave) { localStorage.setItem('vc-gestao-auth', guardada!); guardarSessao(pessoa.id, null); }
    entrarSemBanco(pessoa, null);
    return 'ok';
  }, [entrarSemBanco]);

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
    session: sessaoEfetiva,
    access,
    loading: sessionLoading || (!!userId && accessQuery.isLoading),
    can,
    signOut,
    refreshAccess: async () => {
      await accessQuery.refetch();
    },
    signOutReason,
    clearSignOutReason: () => setSignOutReason(null),
    semBanco: !session && !!offline,
    entrarSemBanco,
    entrarDireto,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth deve ser usado dentro de <AuthProvider>');
  return ctx;
}
