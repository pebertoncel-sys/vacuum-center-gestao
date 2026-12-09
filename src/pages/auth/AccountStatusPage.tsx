import { Clock, ShieldOff } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { AuthLayout } from '@/components/layout/AuthLayout';
import { Button } from '@/components/ui/Button';
import type { UserStatus } from '@/types/domain';

const COPY: Record<Exclude<UserStatus, 'ACTIVE'> | 'MISSING', { title: string; text: string; pending?: boolean }> = {
  PENDING: {
    title: 'Aguardando aprovação',
    text: 'Seu cadastro foi recebido e está em análise pela administração. Você será liberado assim que o acesso for aprovado.',
    pending: true,
  },
  SUSPENDED: {
    title: 'Acesso suspenso',
    text: 'Seu acesso foi suspenso pela administração. Em caso de dúvida, procure o responsável pelo seu setor.',
  },
  ARCHIVED: {
    title: 'Conta arquivada',
    text: 'Esta conta foi arquivada. Se precisar voltar a acessar o sistema, solicite a restauração à administração.',
  },
  MISSING: {
    title: 'Perfil não encontrado',
    text: 'Sua conta não possui perfil de acesso configurado. Procure a administração.',
  },
};

export function AccountStatusPage({ status }: { status: Exclude<UserStatus, 'ACTIVE'> | 'MISSING' }) {
  const { signOut, refreshAccess } = useAuth();
  const c = COPY[status];
  return (
    <AuthLayout title={c.title}>
      <div className="space-y-6">
        <div className="flex gap-3 rounded-md border border-steel-200 bg-steel-50 p-4 text-sm text-steel-700">
          {c.pending ? <Clock className="h-5 w-5 shrink-0 text-heat-500" aria-hidden /> : <ShieldOff className="h-5 w-5 shrink-0 text-red-500" aria-hidden />}
          <p>{c.text}</p>
        </div>
        <div className="flex gap-2">
          {c.pending && (
            <Button variant="secondary" onClick={() => void refreshAccess()}>
              Verificar novamente
            </Button>
          )}
          <Button variant="ghost" onClick={() => void signOut()}>
            Sair
          </Button>
        </div>
      </div>
    </AuthLayout>
  );
}
