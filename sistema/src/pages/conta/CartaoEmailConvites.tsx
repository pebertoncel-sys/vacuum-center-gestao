import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, ExternalLink, Link2, Send, TriangleAlert } from 'lucide-react';
import { callFunction } from '@/lib/supabase';
import { formatDateTime } from '@/lib/format';
import { Card } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { useConfirmar } from '@/components/ui/Confirmar';
import { useToast } from '@/components/ui/Toast';

interface Estado { email: string | null; por: string | null; em: string | null; ilegivel?: boolean }

/** Meu perfil (quem pode convidar): vincula o Gmail que envia os convites. */
export function CartaoEmailConvites() {
  const qc = useQueryClient();
  const toast = useToast();
  const confirmar = useConfirmar();
  const [trocando, setTrocando] = useState(false);
  const [email, setEmail] = useState('');
  const [senha, setSenha] = useState('');
  const estado = useQuery({ queryKey: ['email-convites'], queryFn: () => callFunction<Estado>('invitations', { action: 'email_estado' }) });
  const atualizar = () => qc.invalidateQueries({ queryKey: ['email-convites'] });

  const limpa = senha.replace(/\s/g, '');
  const vincular = useMutation({
    mutationFn: async () => {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) throw new Error('Informe o e-mail da conta do Google.');
      if (!/^[a-z]{16}$/i.test(limpa)) throw new Error(`A senha de app tem 16 letras (aqui há ${limpa.length}). A senha normal do Gmail não funciona.`);
      return callFunction('invitations', { action: 'email_vincular', email: email.trim(), senha: limpa });
    },
    onSuccess: (r) => { toast.success(r.message); setSenha(''); setTrocando(false); void atualizar(); },
  });
  const testar = useMutation({
    mutationFn: () => callFunction('invitations', { action: 'email_testar' }),
    onSuccess: (r) => toast.success(r.message), onError: (e: Error) => toast.error(e.message),
  });
  const desvincular = useMutation({
    mutationFn: () => callFunction('invitations', { action: 'email_desvincular' }),
    onSuccess: (r) => { toast.success(r.message); void atualizar(); }, onError: (e: Error) => toast.error(e.message),
  });

  const e = estado.data;
  const pronta = !!e?.email && !e.ilegivel;
  return (
    <Card title="E-mail que envia os convites">
      <QueryState isLoading={estado.isLoading} error={estado.error}>
        <div className="space-y-4 p-4 text-sm text-steel-700">
          {pronta ? (
            <p className="flex gap-2"><CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden />
              <span className="min-w-0"><b className="break-all text-steel-900">{e.email}</b><br />Vinculado{e.por ? ` por ${e.por}` : ''} em {formatDateTime(e.em!)}. Os convites de todos saem por esta conta.</span></p>
          ) : (
            <p className="flex gap-2"><TriangleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden />
              <span>{e?.ilegivel ? 'A conta vinculada precisa ser vinculada de novo neste computador.' : 'Nenhuma conta do Google vinculada. Vincule uma para os convites saírem por e-mail.'}</span></p>
          )}

          {pronta && !trocando ? (
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" icon={<Send className="h-4 w-4" aria-hidden />} loading={testar.isPending} onClick={() => testar.mutate()}>Enviar teste para mim</Button>
              <Button variant="secondary" onClick={() => { vincular.reset(); setEmail(e.email!); setTrocando(true); }}>Trocar</Button>
              <Button variant="ghost" loading={desvincular.isPending} onClick={async () => { if (await confirmar({ titulo: 'Desvincular a conta?', mensagem: 'Os convites deixam de sair por ela. Você pode vincular de novo quando quiser.', botao: 'Desvincular' })) desvincular.mutate(); }}>Desvincular</Button>
            </div>
          ) : (
            <form className="space-y-4" noValidate autoComplete="off" onSubmit={(ev) => { ev.preventDefault(); vincular.mutate(); }}>
              <ol className="list-decimal space-y-1 pl-5">
                <li>Abra a página do Google e crie uma senha de app com o nome “Vacuum Center”.</li>
                <li>Copie as 16 letras que aparecem e cole aqui embaixo.</li>
              </ol>
              <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 py-1 font-semibold text-steel-900 underline underline-offset-4">Criar senha de app no Google <ExternalLink className="h-4 w-4" aria-hidden /></a>
              <p className="text-xs text-steel-500">Se o Google disser que a opção não está disponível, ative antes a verificação em duas etapas da conta.</p>
              {vincular.error && <Alert tone="error">{vincular.error.message}</Alert>}
              {!window.isSecureContext && <Alert tone="warning">Este endereço não é protegido. Para digitar a senha, abra o sistema pelo link seguro (https).</Alert>}
              <Field label="Conta do Google" required><Input type="email" autoComplete="off" value={email} onChange={(ev) => setEmail(ev.target.value)} /></Field>
              <Field label="Senha de app (16 letras)" hint="Fica guardada cifrada. Ninguém consegue ler pelo app." required><Input type="password" autoComplete="new-password" value={senha} onChange={(ev) => setSenha(ev.target.value)} /></Field>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" icon={<Link2 className="h-4 w-4" aria-hidden />} loading={vincular.isPending} disabled={!window.isSecureContext}>Vincular conta</Button>
                {trocando && <Button variant="secondary" onClick={() => { setTrocando(false); setSenha(''); }}>Cancelar</Button>}
              </div>
            </form>
          )}
        </div>
      </QueryState>
    </Card>
  );
}
