// Totens de ponto: tablets fixos que mostram os QR codes sem a conta de ninguém.
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MonitorSmartphone, Pencil, Plus, Power, ShieldCheck } from 'lucide-react';
import { qrSvg } from '../../../../qr.mjs';
import { supabase, unwrap } from '@/lib/supabase';
import { formatDate } from '@/lib/format';
import { guardarChaveTotem, useEnderecoPonto } from '@/lib/ponto';
import { useAuth } from '@/auth/AuthProvider';
import { Badge, Card, Table } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useConfirmar } from '@/components/ui/Confirmar';

interface Totem { id: string; nome: string; created_at: string; visto_em: string | null; desativado_em: string | null; criado_por: string | null }

const quando = (iso: string | null) => {
  if (!iso) return 'nunca';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 2) return 'agora (ligado)';
  if (min < 60) return `há ${min} min`;
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

export function PontoTotens() {
  const qc = useQueryClient();
  const toast = useToast();
  const confirmar = useConfirmar();
  const [novo, setNovo] = useState(false);
  const [editando, setEditando] = useState<Totem | null>(null);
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

  return (
    <div className="space-y-4">
      <Alert tone="info" title="Totem: tablet fixo só para o ponto, sem conta de ninguém">
        O totem não usa o login de nenhuma pessoa. Ele recebe uma chave própria que <b>só mostra os dois QR codes</b>: não abre o sistema,
        não vê dados, não marca ponto e não muda nada. Se um tablet sumir ou for mexido, é só <b>desativar</b> aqui.
      </Alert>
      <Card title="Totens de ponto" actions={<Button size="sm" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setNovo(true)}>Novo totem</Button>}>
        <QueryState isLoading={totens.isLoading} error={totens.error} isEmpty={!totens.data?.length}
          emptyTitle="Nenhum totem ainda" emptyDescription="Crie um totem para cada tablet que vai ficar fixo na parede ou na entrada.">
          <Table caption="Totens de ponto" head={<>
            <th className="th">Nome</th><th className="th">Situação</th><th className="th">Última conexão</th><th className="th">Criado</th><th className="th" />
          </>}>
            {totens.data?.map((t) => (
              <tr key={t.id}>
                <td className="td font-medium">{t.nome}</td>
                <td className="td">{t.desativado_em ? <Badge tone="neutral">Desativado</Badge> : <Badge tone="success">Ativo</Badge>}</td>
                <td className="td text-sm text-steel-600">{t.desativado_em ? '—' : quando(t.visto_em)}</td>
                <td className="td text-sm text-steel-600">{formatDate(t.created_at)}{t.criado_por && <span className="block text-xs">por {t.criado_por}</span>}</td>
                <td className="td text-right">
                  {!t.desativado_em && (
                    <div className="flex flex-wrap justify-end gap-1">
                      <Button size="sm" variant="ghost" icon={<Pencil className="h-3.5 w-3.5" aria-hidden />} onClick={() => setEditando(t)}>Renomear</Button>
                      <Button size="sm" variant="secondary" icon={<Power className="h-3.5 w-3.5" aria-hidden />} loading={desativar.isPending && desativar.variables === t.id}
                        onClick={async () => {
                          if (await confirmar({ titulo: `Desativar o totem "${t.nome}"?`, mensagem: 'O tablet para de mostrar os QR codes. Para usar de novo, crie um totem novo.', botao: 'Desativar' })) desativar.mutate(t.id);
                        }}>Desativar</Button>
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </Table>
        </QueryState>
      </Card>
      {novo && <NovoTotem onClose={() => setNovo(false)} />}
      {editando && <RenomearTotem totem={editando} onClose={() => setEditando(null)} />}
    </div>
  );
}

function NovoTotem({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { signOut } = useAuth();
  const { base, local } = useEnderecoPonto();
  const [nome, setNome] = useState('');
  const [chave, setChave] = useState<string | null>(null);
  const criar = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('ponto_totem_criar', { p_nome: nome })) as { id: string; chave: string },
    onSuccess: (r) => { setChave(r.chave); void qc.invalidateQueries({ queryKey: ['ponto-totens'] }); },
  });
  const link = chave ? `${base}/totem#${chave}` : '';
  const qr = useMemo(() => (link ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg(link, { margem: 2 }))}` : ''), [link]);

  const usarEsteAparelho = async () => {
    if (!chave) return;
    guardarChaveTotem(chave);
    await signOut('Este aparelho virou um totem de ponto. A sua conta foi desconectada dele.');
    navigate('/totem', { replace: true });
  };

  return (
    <Modal open onClose={onClose} title={chave ? 'Totem criado' : 'Novo totem de ponto'}
      footer={chave
        ? <Button onClick={onClose}>Pronto</Button>
        : <><Button variant="secondary" onClick={onClose}>Cancelar</Button>
            <Button disabled={nome.trim().length < 2} loading={criar.isPending} onClick={() => criar.mutate()}>Criar totem</Button></>}>
      {!chave ? (
        <div className="space-y-4">
          {criar.error && <Alert tone="error">{(criar.error as Error).message}</Alert>}
          <Field label="Nome do totem" required hint="Para saber onde ele fica. Ex.: Entrada da fábrica, Refeitório.">
            <Input autoFocus value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && nome.trim().length >= 2) criar.mutate(); }} />
          </Field>
        </div>
      ) : (
        <div className="space-y-5">
          <div className="rounded-xl border border-steel-200 p-4">
            <p className="flex items-center gap-2 font-semibold text-steel-900"><MonitorSmartphone className="h-5 w-5" aria-hidden /> Jeito 1: você está com o tablet na mão</p>
            <p className="mt-1 text-sm text-steel-600">Toque no botão abaixo <b>no próprio tablet</b>. A sua conta sai dele e ele passa a mostrar só os QR codes.</p>
            <Button className="mt-3 w-full sm:w-auto" icon={<ShieldCheck className="h-4 w-4" aria-hidden />} onClick={() => void usarEsteAparelho()}>Transformar este aparelho em totem</Button>
          </div>
          <div className="rounded-xl border border-steel-200 p-4">
            <p className="font-semibold text-steel-900">Jeito 2: abrir no tablet pela câmera</p>
            <p className="mt-1 text-sm text-steel-600">No tablet, abra a câmera e aponte para este QR code. Não precisa entrar com conta nenhuma.</p>
            <div className="mt-3 flex justify-center"><img src={qr} alt="QR code para ativar o totem" className="w-56 rounded-lg border border-steel-200 bg-white p-2" /></div>
            {local && <p className="mt-2 text-xs text-amber-700">Atenção: o link público não respondeu, então este QR usa “localhost” e não abre no tablet. Use o Jeito 1.</p>}
          </div>
          <Alert tone="warning">Este QR code de ativação só aparece agora. Não mande foto dele: quem tiver o link consegue abrir a tela dos QR codes. Se isso acontecer, desative o totem e crie outro.</Alert>
        </div>
      )}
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
