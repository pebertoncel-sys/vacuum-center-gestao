import { useState } from 'react';
import { MonitorSmartphone } from 'lucide-react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { conferirEntrada, lembrarEntrada } from '@/lib/entradaOffline';
import { loginSchema } from '@/lib/validation';
import { useAuth } from '@/auth/AuthProvider';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { BrandEntrance } from '@/components/layout/BrandEntrance';
import { Field, Input } from '@/components/ui/Form';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Feedback';

type FormData = z.infer<typeof loginSchema>;

function translateAuthError(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('invalid login credentials')) return 'E-mail ou senha incorretos.';
  if (m.includes('banned')) return 'Seu acesso está suspenso ou arquivado. Procure a administração.';
  if (m.includes('email not confirmed')) return 'E-mail ainda não confirmado.';
  if (m.includes('rate limit') || m.includes('too many')) return 'Muitas tentativas. Aguarde alguns minutos e tente novamente.';
  if (m.includes('fetch')) return 'Sem conexão com o servidor. Verifique sua internet.';
  return 'Não foi possível entrar. Tente novamente.';
}

export function LoginPage() {
  const { session, signOutReason, clearSignOutReason, entrarSemBanco } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string; notice?: string } | null)?.from ?? '/';
  const notice = (location.state as { notice?: string } | null)?.notice;
  const [error, setError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(loginSchema) });

  if (session) return <Navigate to={from} replace />;

  const onSubmit = async (data: FormData) => {
    setError(null);
    clearSignOutReason();
    const { data: entrou, error: authError } = await supabase.auth.signInWithPassword(data);
    if (authError) {
      // Banco fora do ar: confere a senha com a impressão guardada neste aparelho e entra com os dados dele.
      if (isAuthRetryableFetchError(authError)) {
        const pessoa = await conferirEntrada(data.email, data.password);
        if (pessoa && pessoa !== 'sem-registro') {
          entrarSemBanco(pessoa, data.password);
          navigate(from, { replace: true });
          return;
        }
        setError(pessoa === 'sem-registro'
          ? 'O banco de dados está fora do ar agora. Para entrar mesmo assim, esta conta precisa ter entrado neste aparelho pelo menos uma vez com o banco no ar. Tente de novo em alguns minutos: o sistema religa o banco sozinho.'
          : 'E-mail ou senha incorretos.');
        return;
      }
      setError(translateAuthError(authError.message));
      return;
    }
    // Guarda a impressão da senha neste aparelho para poder entrar quando o banco estiver fora do ar.
    const u = entrou.user;
    if (u?.email) void lembrarEntrada({ id: u.id, email: u.email, nome: (u.user_metadata?.full_name as string | undefined) ?? null }, data.password).catch(() => {});
    navigate(from, { replace: true });
  };

  return (
    <BrandEntrance edition="login">{replay =>
    <AuthLayout title="Bem-vindo de volta." subtitle="Use seu e-mail para acessar o painel." replay={replay}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
        {signOutReason && <Alert tone="info">{signOutReason}</Alert>}
        {notice && <Alert tone="success">{notice}</Alert>}
        {error && <Alert tone="error">{error}</Alert>}

        <Field label="E-mail" error={errors.email?.message} required>
          <Input type="email" autoComplete="username" inputMode="email" placeholder="seu@email.com" {...register('email')} />
        </Field>

        <Field label="Senha" error={errors.password?.message} required>
          <PasswordInput autoComplete="current-password" {...register('password')} />
        </Field>

        <div className="flex justify-end">
          <Link to="/esqueci-senha" className="text-sm font-medium text-steel-700 underline-offset-4 hover:underline">
            Esqueci minha senha
          </Link>
        </div>

        <Button type="submit" className="w-full" loading={isSubmitting}>
          Acessar meu painel
        </Button>

        <Link to="/totem" className="vc-button flex h-11 w-full items-center justify-center gap-2 rounded-md border border-steel-300 bg-white px-4 text-sm font-medium text-steel-800 hover:bg-steel-50">
          <MonitorSmartphone className="h-4 w-4" aria-hidden /> Entrar como totem
        </Link>

        <p className="text-center text-xs text-steel-500">
          Não tem acesso? Solicite um convite à administração da Vacuum Center.
        </p>
      </form>
    </AuthLayout>}</BrandEntrance>
  );
}

