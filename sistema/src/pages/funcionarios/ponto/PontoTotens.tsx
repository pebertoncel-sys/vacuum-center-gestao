// Totens de ponto: tablets fixos que mostram os QR codes sem a conta de ninguém.
// Cada totem entra só com a própria senha (definida aqui pela Administração/TI).
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { KeyRound, Lock, Pencil, Plus, Power, ShieldCheck, Trash2 } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { formatDate } from '@/lib/format';
import { guardarChaveTotem } from '@/lib/ponto';
import { limparDadosOffline } from '@/lib/offline';
import { esquecerEntrada } from '@/lib/entradaOffline';
import { useAuth } from '@/auth/AuthProvider';
import { Badge, Card, Table } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Form';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useConfirmar } from '@/components/ui/Confirmar';
import { EtiquetasNfc } from './PontoNfc';

interface Totem {
  id: string; nome: string; tem_senha: boolean; created_at: string; visto_em: string | null;
  desativado_em: string | null; criado_por: string | null; aparelhos: number;
}

const quando = (iso: string | null) => {
  if (!iso) return 'nunca';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 2) return 'agora (ligado)';
  if (min < 60) return `há ${min} min`;
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

function SenhaCelula({ temSenha }: { temSenha: boolean }) {
  if (!temSenha) return <span className="text-sm text-amber-700">Sem senha</span>;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-steel-700" title="Guardada protegida: ninguém consegue ver, só trocar.">
      <Lock className="h-4 w-4 text-green-700" aria-hidden /> Protegida
    </span>
  );
}

export function PontoTotens({ emSeguranca = false }: { emSeguranca?: boolean }) {
  const qc = useQueryClient();
  const toast = useToast();
  const confirmar = useConfirmar();
  const [novo, setNovo] = useState(false);
  const [editando, setEditando] = useState<Totem | null>(null);
  const [senhaDe, setSenhaDe] = useState<Totem | null>(null);
  const totens = useQuery({
    queryKey: ['ponto-totens'],
    refetchInterval: 30_000,
    queryFn: async () => unwrap(await supabase.rpc('ponto_totens_lista')) as Totem[],
  });
  const desativar = useMutation({
    mutationFn: async (id: string) => unwrap(await supabase.rpc('ponto_totem_desativar', { p_id: id })),
    onSuccess: () => { toast.success('Totem desativado. Ele para de mostrar os QR codes em até 1 minuto.'); void qc.invalidateQueries({ queryKey: ['ponto-totens'] }); },
    onError: (e) => toast.error((e as Error).message),
  });

  const apagar = useMutation({
    mutationFn: async (id: string) => unwrap(await supabase.rpc('ponto_totem_apagar', { p_id: id })),
    onSuccess: () => { toast.success('Totem apagado da lista.'); void qc.invalidateQueries({ queryKey: ['ponto-totens'] }); },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <div className="space-y-4">
      {emSeguranca ? (
        <p className="text-sm text-steel-600">
          Senhas usadas nos tablets fixos de ponto (botão <b>Entrar como totem</b> na tela de entrar). Também ficam em Funcionários › Ponto › Totens.
          A senha fica guardada protegida: ninguém consegue vê-la depois, só trocar (anote ao criar).
          Ao mudar a senha, os tablets daquele totem saem na hora e pedem a senha nova.
        </p>
      ) : (
      <Alert tone="info" title="Totem: tablet fixo só para o ponto, sem conta de ninguém">
        No tablet, toque em <b>Entrar como totem</b> na tela de entrar, escolha o totem e digite a <b>senha dele</b> (sem e-mail). Ele <b>só mostra os dois QR codes</b>:
        não abre o sistema, não vê dados e não muda nada. Se a senha vazar, é só <b>mudar a senha</b>: os tablets daquele totem saem na hora.
      </Alert>
      )}
      <Card title={emSeguranca ? 'Senhas dos totens de ponto' : 'Totens de ponto'} actions={<Button size="sm" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setNovo(true)}>Novo totem</Button>}>
        <QueryState isLoading={totens.isLoading} error={totens.error} isEmpty={!totens.data?.length}
          emptyTitle="Nenhum totem ainda" emptyDescription="Crie um totem para cada tablet que vai ficar fixo na parede ou na entrada.">
          <Table caption="Totens de ponto" head={<>
            <th className="th">Nome</th><th className="th">Senha</th><th className="th">Situação</th><th className="th">Última conexão</th><th className="th">Criado</th><th className="th" />
          </>}>
            {totens.data?.map((t) => (
              <tr key={t.id}>
                <td className="td font-medium">{t.nome}</td>
                <td className="td">{t.desativado_em ? '—' : <SenhaCelula temSenha={t.tem_senha} />}</td>
                <td className="td">{t.desativado_em ? <Badge tone="neutral">Desativado</Badge> : <Badge tone="success">Ativo</Badge>}</td>
                <td className="td text-sm text-steel-600">{t.desativado_em ? '—' : quando(t.visto_em)}
                  {!t.desativado_em && t.aparelhos > 1 && <span className="block text-xs">{t.aparelhos} tablets ligados</span>}</td>
                <td className="td text-sm text-steel-600">{formatDate(t.created_at)}{t.criado_por && <span className="block text-xs">por {t.criado_por}</span>}</td>
                <td className="td text-right">
                  {t.desativado_em && (
                    <Button size="sm" variant="ghost" icon={<Trash2 className="h-3.5 w-3.5" aria-hidden />} loading={apagar.isPending && apagar.variables === t.id}
                      onClick={async () => {
                        if (await confirmar({ titulo: `Apagar o totem "${t.nome}"?`, mensagem: 'Ele sai da lista de vez (não dá para desfazer). As marcações de ponto continuam guardadas.', botao: 'Apagar' })) apagar.mutate(t.id);
                      }}>Apagar</Button>
                  )}
                  {!t.desativado_em && (
                    <div className="flex flex-wrap justify-end gap-1">
                      <Button size="sm" variant="secondary" icon={<KeyRound className="h-3.5 w-3.5" aria-hidden />} onClick={() => setSenhaDe(t)} data-principal>
                        {t.tem_senha ? 'Mudar senha' : 'Definir senha'}
                      </Button>
                      <Button size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" aria-hidden />} onClick={() => setEditando(t)}>Renomear</Button>
                      <Button size="sm" variant="ghost" icon={<Power className="h-3.5 w-3.5" aria-hidden />} loading={desativar.isPending && desativar.variables === t.id}
                        onClick={async () => {
                          if (await confirmar({ titulo: `Desativar o totem "${t.nome}"?`, mensagem: 'O tablet para de mostrar os QR codes e a senha deixa de funcionar. Para usar de novo, crie um totem novo.', botao: 'Desativar' })) desativar.mutate(t.id);
                        }}>Desativar</Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        </QueryState>
      </Card>
      {!emSeguranca && <EtiquetasNfc />}
      {novo && <NovoTotem onClose={() => setNovo(false)} />}
      {editando && <RenomearTotem totem={editando} onClose={() => setEditando(null)} />}
      {senhaDe && <MudarSenha totem={senhaDe} onClose={() => setSenhaDe(null)} />}
    </div>
  );
}

const DICA_SENHA = 'De 6 a 40 caracteres. Evite datas de aniversário e sequências como 123456. Anote: depois de salva, ninguém consegue ver a senha, só trocar.';

function NovoTotem({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const [nome, setNome] = useState('');
  const [senha, setSenha] = useState('');
  const [chave, setChave] = useState<string | null>(null);
  const pronto = nome.trim().length >= 2 && senha.length >= 6;
  const criar = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('ponto_totem_criar', { p_nome: nome, p_senha: senha })) as { id: string; chave: string },
    onSuccess: (r) => { setChave(r.chave); void qc.invalidateQueries({ queryKey: ['ponto-totens'] }); },
  });

  const usarEsteAparelho = async () => {
    if (!chave) return;
    guardarChaveTotem(chave);
    await signOut('Este aparelho virou um totem de ponto. A sua conta foi desconectada dele.');
    // Totem é de uso de todos: não guarda dados nem entrada sem conexão de ninguém.
    esquecerEntrada();
    await limparDadosOffline();
    navigate('/totem', { replace: true });
  };

  return (
    <Modal open onClose={onClose} title={chave ? 'Totem criado' : 'Novo totem de ponto'}
      footer={chave
        ? <Button onClick={onClose}>Pronto</Button>
        : <><Button variant="secondary" onClick={onClose}>Cancelar</Button>
            <Button disabled={!pronto} loading={criar.isPending} onClick={() => criar.mutate()}>Criar totem</Button></>}>
      {!chave ? (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (pronto) criar.mutate(); }}>
          {criar.error && <Alert tone="error">{(criar.error as Error).message}</Alert>}
          <Field label="Nome do totem" required hint="Para saber onde ele fica. Ex.: Entrada da fábrica, Refeitório.">
            <Input value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} />
          </Field>
          <Field label="Senha do totem" required hint={DICA_SENHA}>
            <PasswordInput autoComplete="new-password" maxLength={40} value={senha} onChange={(e) => setSenha(e.target.value)} showStrength strengthValue={senha} />
          </Field>
          <button type="submit" hidden />
        </form>
      ) : (
        <div className="space-y-4">
          <p className="text-steel-700">Para ligar um tablet como totem, faça <b>um</b> destes:</p>
          <div className="rounded-xl border border-steel-200 p-4">
            <p className="font-semibold text-steel-900">No tablet: “Entrar como totem”</p>
            <p className="mt-1 text-sm text-steel-600">Abra o sistema no tablet, toque em <b>Entrar como totem</b>, escolha este totem na lista e digite a senha que você acabou de criar. Não precisa de e-mail.</p>
          </div>
          <div className="rounded-xl border border-steel-200 p-4">
            <p className="font-semibold text-steel-900">Você está usando o próprio tablet agora</p>
            <p className="mt-1 text-sm text-steel-600">A sua conta sai do tablet e ele passa a mostrar só os QR codes.</p>
            <Button className="mt-3 w-full sm:w-auto" icon={<ShieldCheck className="h-4 w-4" aria-hidden />} onClick={() => void usarEsteAparelho()}>Transformar este aparelho em totem</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function MudarSenha({ totem, onClose }: { totem: Totem; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [senha, setSenha] = useState('');
  const salvar = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('ponto_totem_mudar_senha', { p_id: totem.id, p_senha: senha })),
    onSuccess: () => {
      toast.success(totem.tem_senha ? 'Senha mudada. Os tablets deste totem saíram e precisam entrar com a senha nova.' : 'Senha definida.');
      void qc.invalidateQueries({ queryKey: ['ponto-totens'] });
      onClose();
    },
  });
  return (
    <Modal open onClose={onClose} title={totem.tem_senha ? 'Mudar senha do totem' : 'Definir senha do totem'} description={totem.nome}
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button disabled={senha.length < 6} loading={salvar.isPending} onClick={() => salvar.mutate()}>Salvar senha</Button></>}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (senha.length >= 6) salvar.mutate(); }}>
        {salvar.error && <Alert tone="error">{(salvar.error as Error).message}</Alert>}
        <Field label="Nova senha" required hint={DICA_SENHA}>
          <PasswordInput autoComplete="new-password" maxLength={40} value={senha} onChange={(e) => setSenha(e.target.value)} showStrength strengthValue={senha} />
        </Field>
        {totem.tem_senha && <Alert tone="warning">Ao salvar, os tablets ligados neste totem <b>saem na hora</b> e precisam entrar de novo com a senha nova.</Alert>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

function RenomearTotem({ totem, onClose }: { totem: Totem; onClose: () => void }) {
  const qc = useQueryClient();
  const [nome, setNome] = useState(totem.nome);
  const salvar = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('ponto_totem_renomear', { p_id: totem.id, p_nome: nome })),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['ponto-totens'] }); onClose(); },
  });
  return (
    <Modal open onClose={onClose} title="Renomear totem"
      footer={<><Button variant="secondary" onClick={onClose}>Cancelar</Button><Button disabled={nome.trim().length < 2} loading={salvar.isPending} onClick={() => salvar.mutate()}>Salvar</Button></>}>
      {salvar.error && <Alert tone="error" className="mb-3">{(salvar.error as Error).message}</Alert>}
      <Field label="Nome do totem"><Input value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} /></Field>
    </Modal>
  );
}
