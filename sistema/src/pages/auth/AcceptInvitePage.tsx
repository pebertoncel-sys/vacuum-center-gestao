import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { callFunction } from '@/lib/supabase';
import { newPasswordSchema } from '@/lib/validation';
import { ROLE_LABELS } from '@/lib/labels';
import { formatDateTime } from '@/lib/format';
import type { AppRole } from '@/types/domain';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Field, Input } from '@/components/ui/Form';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Button } from '@/components/ui/Button';
import { Alert, Spinner } from '@/components/ui/Feedback';

const schema = newPasswordSchema();
type FormData = z.infer<typeof schema>;
type Invite = { email: string; full_name: string; role: AppRole; expires_at: string };

/** /cadastro-funcionario?token=…  — conclusão do cadastro por convite (uso único). */
export function AcceptInvitePage() {
  const tokenRef = useRef<string | null>(null);
  const [invite, setInvite] = useState<Invite | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'invalid' | 'done'>('loading');
  const [doneMessage, setDoneMessage] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (tokenRef.current) return; // StrictMode executa o efeito duas vezes em desenvolvimento
    const token = new URLSearchParams(window.location.search).get('token');
    // Remove o token da URL (histórico, Referer, prints de tela)
    window.history.replaceState(null, '', '/cadastro-funcionario');
    if (!token) {
      setState('invalid');
      return;
    }
    tokenRef.current = token;
    callFunction<Invite>('accept-invitation', { action: 'peek', token })
      .then((data) => {
        setInvite(data);
        setState('ready');
      })
      .catch(() => setState('invalid'));
  }, []);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema) });

  const onSubmit = async ({ password }: FormData) => {
    setError(null);
    try {
      const res = await callFunction<{ status: string; message: string }>('accept-invitation', {
        action: 'accept',
        token: tokenRef.current,
        password,
      });
      tokenRef.current = null;
      setDoneMessage(res.message);
      setState('done');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível concluir o cadastro.');
    }
  };

  if (state === 'loading') {
    return (
      <AuthLayout title="Cadastro de funcionário">
        <Spinner label="Validando convite…" />
      </AuthLayout>
    );
  }

  if (state === 'invalid') {
    return (
      <AuthLayout title="Link indisponível">
        <div className="space-y-6">
          <Alert tone="warning">
            O cadastro é feito somente por convite. Este link é inválido, expirou ou já foi utilizado. Solicite um novo convite à
            administração.
          </Alert>
          <Link to="/login" className="text-sm font-medium text-steel-700 hover:underline">
            Ir para o login
          </Link>
        </div>
      </AuthLayout>
    );
  }

  if (state === 'done') {
    return (
      <AuthLayout title="Cadastro concluído">
        <div className="space-y-6">
          <Alert tone="success">{doneMessage}</Alert>
          <Link to="/login" className="text-sm font-medium text-steel-700 hover:underline">
            Ir para o login
          </Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Concluir cadastro" subtitle={`Convite válido até ${formatDateTime(invite?.expires_at)}.`}>
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
        {error && <Alert tone="error">{error}</Alert>}
        <div className="grid gap-4 rounded-md bg-steel-50 p-4 text-sm">
          <Field label="Nome">
            <Input value={invite?.full_name ?? ''} readOnly disabled />
          </Field>
          <Field label="E-mail corporativo">
            <Input value={invite?.email ?? ''} readOnly disabled autoComplete="username" />
          </Field>
          <p className="text-steel-600">
            Setor: <strong className="text-steel-900">{invite ? ROLE_LABELS[invite.role] : ''}</strong>
          </p>
        </div>
        <Field label="Crie sua senha" error={errors.password?.message} hint="Mínimo de 12 caracteres, com letras e números." required>
          <PasswordInput autoComplete="new-password" showStrength strengthValue={watch('password')} {...register('password')} />
        </Field>
        <Field label="Confirme a senha" error={errors.confirm?.message} required>
          <PasswordInput autoComplete="new-password" {...register('confirm')} />
        </Field>
        <Button type="submit" className="w-full" loading={isSubmitting}>
          Concluir cadastro
        </Button>
      </form>
    </AuthLayout>
  );
}
