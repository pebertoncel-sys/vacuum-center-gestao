import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { supabase } from '@/lib/supabase';
import { newPasswordSchema } from '@/lib/validation';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Field } from '@/components/ui/Form';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Feedback';

const schema = newPasswordSchema();
type FormData = z.infer<typeof schema>;

/**
 * O link do e-mail traz token_hash (uso único). O token só é verificado ao
 * ENVIAR o formulário — assim, scanners de e-mail que "abrem" links não o
 * consomem. O token é retirado da barra de endereço assim que lido.
 */
export function ResetPasswordPage() {
  const navigate = useNavigate();
  const tokenRef = useRef<string | null>(null);
  const [linkMissing, setLinkMissing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get('token_hash');
    if (token && params.get('type') === 'recovery') {
      tokenRef.current = token;
      window.history.replaceState(null, '', '/redefinir-senha');
    } else if (!tokenRef.current) {
      setLinkMissing(true);
    }
  }, []);

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(schema) });

  const onSubmit = async ({ password }: FormData) => {
    setError(null);
    const token = tokenRef.current;
    if (!token) return setLinkMissing(true);

    const { error: verifyError } = await supabase.auth.verifyOtp({ token_hash: token, type: 'recovery' });
    if (verifyError) {
      tokenRef.current = null;
      setLinkMissing(true);
      return;
    }
    const { error: updateError } = await supabase.auth.updateUser({ password });
    if (updateError) {
      setError(
        updateError.message.toLowerCase().includes('different')
          ? 'A nova senha deve ser diferente da anterior.'
          : 'Não foi possível salvar a nova senha. Verifique os requisitos e tente novamente.',
      );
      return;
    }
    // Encerra a sessão de recuperação; o usuário entra com a nova senha
    await supabase.auth.signOut({ scope: 'global' });
    navigate('/login', { replace: true, state: { notice: 'Senha alterada com sucesso. Entre com a nova senha.' } });
  };

  if (linkMissing) {
    return (
      <AuthLayout title="Link indisponível">
        <div className="space-y-6">
          <Alert tone="warning">
            Este link de redefinição é inválido, expirou ou já foi utilizado. Solicite um novo link na tela de login.
          </Alert>
          <Link to="/esqueci-senha" className="text-sm font-medium text-steel-700 hover:underline">
            Solicitar novo link
          </Link>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Criar nova senha" subtitle="Use pelo menos 12 caracteres, com letras e números.">
      <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
        {error && <Alert tone="error">{error}</Alert>}
        <Field label="Nova senha" error={errors.password?.message} required>
          <PasswordInput autoComplete="new-password" showStrength strengthValue={watch('password')} {...register('password')} />
        </Field>
        <Field label="Confirmar nova senha" error={errors.confirm?.message} required>
          <PasswordInput autoComplete="new-password" {...register('confirm')} />
        </Field>
        <Button type="submit" className="w-full" loading={isSubmitting}>
          Salvar nova senha
        </Button>
      </form>
    </AuthLayout>
  );
}
