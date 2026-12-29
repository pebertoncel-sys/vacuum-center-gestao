import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { ArrowLeft } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { forgotSchema } from '@/lib/validation';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Field, Input } from '@/components/ui/Form';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Feedback';

type FormData = z.infer<typeof forgotSchema>;

export function ForgotPasswordPage() {
  const [sent, setSent] = useState(false);
  const [rateLimited, setRateLimited] = useState(false);
  const [falha, setFalha] = useState<'email' | 'conexao' | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<FormData>({ resolver: zodResolver(forgotSchema) });

  const onSubmit = async ({ email }: FormData) => {
    setRateLimited(false);
    setFalha(null);
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/redefinir-senha`,
    });
    if (error?.status === 429) {
      setRateLimited(true);
      return;
    }
    if (error) {
      setFalha(error.code === 'email_indisponivel' ? 'email' : 'conexao');
      return;
    }
    // Mesma resposta exista ou não a conta (evita enumeração de usuários)
    setSent(true);
  };

  return (
    <AuthLayout title="Recuperar senha" subtitle="Enviaremos um link seguro, de uso único, para o seu e-mail.">
      {sent ? (
        <div className="space-y-6">
          <Alert tone="success" title="Verifique seu e-mail">
            Se o endereço estiver cadastrado, você receberá em instantes um link para criar uma nova senha. O link expira em 1
            hora.
          </Alert>
          <Link to="/login" className="inline-flex items-center gap-1.5 text-sm font-medium text-steel-700 hover:underline">
            <ArrowLeft className="h-4 w-4" aria-hidden /> Voltar ao login
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit(onSubmit)} noValidate className="space-y-5">
          {rateLimited && <Alert tone="warning">Muitas solicitações. Aguarde alguns minutos antes de tentar novamente.</Alert>}
          {falha === 'email' && (
            <Alert tone="warning" title="O e-mail não foi enviado">
              Este sistema ainda não consegue enviar e-mails. A TI precisa vincular um Gmail em <b>Meu perfil › E-mail que envia os convites</b>.
              Para entrar agora, abra <b>REDEFINIR SENHA</b> na pasta do Vacuum Center, no computador do sistema.
            </Alert>
          )}
          {falha === 'conexao' && <Alert tone="error">Não consegui falar com o sistema agora. Espere um minuto e tente de novo.</Alert>}
          <Field label="E-mail" error={errors.email?.message} required>
            <Input type="email" autoComplete="username" placeholder="seu@email.com" {...register('email')} />
          </Field>
          <Button type="submit" className="w-full" loading={isSubmitting}>
            Enviar link de recuperação
          </Button>
          <Link to="/login" className="inline-flex items-center gap-1.5 text-sm font-medium text-steel-700 hover:underline">
            <ArrowLeft className="h-4 w-4" aria-hidden /> Voltar ao login
          </Link>
        </form>
      )}
    </AuthLayout>
  );
}
