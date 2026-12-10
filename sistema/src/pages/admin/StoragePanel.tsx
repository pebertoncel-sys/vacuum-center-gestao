import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Archive, Bell, Container, Database, FileX2, HardDrive, Image, MessagesSquare, RefreshCw, Trash2 } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { Card } from '@/components/ui/Data';
import { Field, Input, Select } from '@/components/ui/Form';
import { Button } from '@/components/ui/Button';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { api } from './NetworkPanel';

interface Servidor {
  disco: { unidade: string; total: number; livre: number } | null;
  docker: {
    arquivo_disco: number | null; imagens: number; volumes: number; cache: number; containers: number;
    imagens_antigas: { quantidade: number; bytes: number; nomes: string[] };
  } | null;
  backups: { quantidade: number; bytes: number; manter: number; itens: { nome: string; bytes: number; em: string }[] };
}
interface Banco {
  banco_bytes: number;
  baldes: { bucket: string; arquivos: number; bytes: number }[];
  tabelas: { tabela: string; bytes: number; linhas: number }[];
  mensagens: number; mensagem_mais_antiga: string | null; avisos: number; avisos_lidos: number; auditoria: number;
}
type TipoLimpeza = 'avisos_lidos' | 'mensagens_antigas' | 'anexos_mensagens' | 'arquivos_soltos';

const offline = import.meta.env.MODE === 'offline';
const BALDES: Record<string, string> = { tarefas: 'Anexos das tarefas', mensagens: 'Anexos das mensagens', relatorios: 'Anexos dos relatórios' };

export function gb(b: number | null | undefined) {
  if (b == null) return '—';
  if (b < 1024) return `${b} B`;
  if (b < 1024 ** 2) return `${(b / 1024).toFixed(0)} KB`;
  if (b < 1024 ** 3) return `${(b / 1024 ** 2).toFixed(1)} MB`;
  return `${(b / 1024 ** 3).toFixed(1)} GB`;
}

function Barra({ partes, total }: { partes: { valor: number; cor: string; rotulo: string }[]; total: number }) {
  return (
    <div>
      <div className="flex h-4 w-full overflow-hidden rounded-full bg-steel-100" role="img"
        aria-label={partes.map((p) => `${p.rotulo}: ${gb(p.valor)}`).join(', ')}>
        {partes.map((p) => (
          <div key={p.rotulo} className={p.cor} style={{ width: `${Math.max(total ? (p.valor / total) * 100 : 0, p.valor ? 0.8 : 0)}%` }} title={`${p.rotulo}: ${gb(p.valor)}`} />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-steel-600">
        {partes.map((p) => (
          <li key={p.rotulo} className="flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-sm ${p.cor}`} />{p.rotulo}: <strong>{gb(p.valor)}</strong></li>
        ))}
      </ul>
    </div>
  );
}

function Numero({ icone, rotulo, valor, dica }: { icone: React.ReactNode; rotulo: string; valor: string; dica?: string }) {
  return (
    <div className="rounded-lg border border-steel-200 p-3">
      <p className="flex items-center gap-2 text-xs font-medium text-steel-500">{icone}{rotulo}</p>
      <p className="mt-1 text-2xl font-bold text-steel-900">{valor}</p>
      {dica && <p className="text-xs text-steel-500">{dica}</p>}
    </div>
  );
}

const LIMPEZAS: { id: TipoLimpeza; titulo: string; texto: string; icone: React.ReactNode; dias: boolean }[] = [
  { id: 'arquivos_soltos', titulo: 'Arquivos soltos', texto: 'Arquivos enviados que não estão ligados a nenhuma tarefa, mensagem ou relatório (por exemplo, envios interrompidos).', icone: <FileX2 className="h-5 w-5" />, dias: false },
  { id: 'avisos_lidos', titulo: 'Avisos já lidos', texto: 'Apaga do sininho os avisos que já foram lidos há mais tempo que o escolhido.', icone: <Bell className="h-5 w-5" />, dias: true },
  { id: 'anexos_mensagens', titulo: 'Arquivos antigos das mensagens', texto: 'Apaga fotos e arquivos das mensagens mais antigas que o escolhido. O texto das mensagens e os links continuam.', icone: <Image className="h-5 w-5" />, dias: true },
  { id: 'mensagens_antigas', titulo: 'Mensagens antigas', texto: 'Apaga as mensagens (texto, links e arquivos) mais antigas que o escolhido, em todas as conversas.', icone: <MessagesSquare className="h-5 w-5" />, dias: true },
];

function LimpezaModal({ tipo, onClose }: { tipo: (typeof LIMPEZAS)[number]; onClose: () => void }) {
  const toast = useToast();
  const qc = useQueryClient();
  const [dias, setDias] = useState(tipo.id === 'avisos_lidos' ? 30 : 180);
  const [confirma, setConfirma] = useState('');
  const previa = useQuery({
    queryKey: ['limpeza-previa', tipo.id, dias],
    queryFn: async () => unwrap(await supabase.rpc('storage_cleanup_preview', { p_kind: tipo.id, p_days: dias })) as unknown as { itens: number; arquivos: number; bytes: number },
  });
  const limpar = useMutation({
    mutationFn: async () => {
      const r = unwrap(await supabase.rpc('storage_cleanup', { p_kind: tipo.id, p_days: dias })) as unknown as { itens: number; arquivos: { bucket: string; path: string }[] };
      // Apaga os arquivos pela API do Storage, em lotes por balde
      const porBalde = new Map<string, string[]>();
      r.arquivos.forEach((a) => porBalde.set(a.bucket, [...(porBalde.get(a.bucket) ?? []), a.path]));
      let falhas = 0;
      for (const [b, paths] of porBalde) {
        for (let i = 0; i < paths.length; i += 100) {
          const lote = paths.slice(i, i + 100);
          const { data, error } = await supabase.storage.from(b).remove(lote);
          // A API não dá erro quando não apaga: confere quantos saíram de fato
          falhas += error ? lote.length : lote.length - (data?.length ?? 0);
        }
      }
      return { ...r, falhas };
    },
    onSuccess: (r) => {
      toast.success(`Limpeza feita: ${r.itens} item(ns)${r.arquivos.length ? `, ${r.arquivos.length - r.falhas} arquivo(s) apagado(s)` : ''}.`);
      if (r.falhas) toast.error(`${r.falhas} arquivo(s) não puderam ser apagados agora. Use "Arquivos soltos" depois.`);
      void qc.invalidateQueries({ queryKey: ['armazenamento-banco'] });
      void qc.invalidateQueries({ queryKey: ['conversas'] });
      void qc.invalidateQueries({ queryKey: ['notifications'] });
      onClose();
    },
    onError: (e: Error) => toast.error(e.message),
  });
  const nada = previa.data && previa.data.itens === 0;
  return (
    <Modal open onClose={onClose} title={tipo.titulo} description={tipo.texto}
      footer={<>
        <Button variant="secondary" onClick={onClose}>Cancelar</Button>
        <Button variant="danger" icon={<Trash2 className="h-4 w-4" />} loading={limpar.isPending}
          disabled={!previa.data || !!nada || confirma.trim().toUpperCase() !== 'LIMPAR'} onClick={() => limpar.mutate()}>Limpar agora</Button>
      </>}>
      <div className="space-y-4">
        {tipo.dias && (
          <Field label="Apagar o que for mais antigo que">
            <Select value={String(dias)} onChange={(e) => setDias(Number(e.target.value))}>
              <option value="7">7 dias</option><option value="30">30 dias (1 mês)</option><option value="90">90 dias (3 meses)</option>
              <option value="180">180 dias (6 meses)</option><option value="365">1 ano</option><option value="730">2 anos</option>
            </Select>
          </Field>
        )}
        <QueryState isLoading={previa.isLoading} error={previa.error}>
          {previa.data && (nada
            ? <Alert tone="success">Não há nada para limpar com essa escolha.</Alert>
            : <Alert tone="warning" title="Isto não pode ser desfeito">
                Vai apagar <strong>{previa.data.itens}</strong> item(ns){previa.data.arquivos ? <> e <strong>{previa.data.arquivos}</strong> arquivo(s), liberando cerca de <strong>{gb(previa.data.bytes)}</strong></> : null}.
              </Alert>)}
        </QueryState>
        {!nada && (
          <Field label='Para confirmar, digite LIMPAR'>
            <Input value={confirma} onChange={(e) => setConfirma(e.target.value)} autoComplete="off" />
          </Field>
        )}
      </div>
    </Modal>
  );
}

export function StoragePanel() {
  const toast = useToast();
  const qc = useQueryClient();
  const [limpeza, setLimpeza] = useState<(typeof LIMPEZAS)[number] | null>(null);
  const [acaoServidor, setAcaoServidor] = useState<'imagens' | 'backups' | null>(null);
  const servidor = useQuery({ queryKey: ['armazenamento-servidor'], queryFn: () => api<Servidor>('armazenamento'), enabled: offline, staleTime: 60_000 });
  const banco = useQuery({ queryKey: ['armazenamento-banco'], queryFn: async () => unwrap(await supabase.rpc('storage_overview')) as unknown as Banco });
  const executar = useMutation({
    mutationFn: (acao: string) => api<{ message: string }>('armazenamento/limpar', { acao }),
    onSuccess: (r) => { toast.success(r.message); setAcaoServidor(null); void qc.invalidateQueries({ queryKey: ['armazenamento-servidor'] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  const d = servidor.data?.disco;
  const dk = servidor.data?.docker;
  const b = banco.data;
  const arquivos = (b?.baldes ?? []).reduce((s, x) => s + x.bytes, 0);
  const sistema = (dk?.arquivo_disco ?? (dk ? dk.imagens + dk.volumes + dk.cache : 0)) + (servidor.data?.backups.bytes ?? 0);
  const usadoOutros = d ? Math.max(d.total - d.livre - sistema, 0) : 0;

  return (
    <div className="space-y-4">
      <div className="flex justify-end">
        <Button variant="secondary" size="sm" icon={<RefreshCw className="h-4 w-4" />}
          onClick={() => { void servidor.refetch(); void banco.refetch(); }}>Atualizar números</Button>
      </div>

      <Card title="Disco deste computador">
        <div className="p-4">
          {!offline ? <Alert tone="info">Disponível no computador principal (servidor).</Alert> : (
            <QueryState isLoading={servidor.isLoading} error={servidor.error}>
              {d && (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-3">
                    <Numero icone={<HardDrive className="h-4 w-4" />} rotulo={`Total do disco ${d.unidade}`} valor={gb(d.total)} />
                    <Numero icone={<HardDrive className="h-4 w-4" />} rotulo="Usado" valor={gb(d.total - d.livre)} dica={`${Math.round(((d.total - d.livre) / d.total) * 100)}% do disco`} />
                    <Numero icone={<HardDrive className="h-4 w-4" />} rotulo="Livre para usar" valor={gb(d.livre)} />
                  </div>
                  <Barra total={d.total} partes={[
                    { rotulo: 'Sistema Vacuum Center (Docker + backups)', valor: sistema, cor: 'bg-heat-500' },
                    { rotulo: 'Outros programas e arquivos', valor: usadoOutros, cor: 'bg-steel-400' },
                    { rotulo: 'Livre', valor: d.livre, cor: 'bg-emerald-400' },
                  ]} />
                </div>
              )}
            </QueryState>
          )}
        </div>
      </Card>

      <Card title="Dados do sistema">
        <div className="p-4">
          <QueryState isLoading={banco.isLoading} error={banco.error}>
            {b && (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <Numero icone={<Database className="h-4 w-4" />} rotulo="Banco de dados" valor={gb(b.banco_bytes)} dica="Cadastros, tarefas, mensagens, histórico" />
                  <Numero icone={<Archive className="h-4 w-4" />} rotulo="Arquivos anexados" valor={gb(arquivos)} dica={`${b.baldes.reduce((s, x) => s + x.arquivos, 0)} arquivo(s)`} />
                  <Numero icone={<MessagesSquare className="h-4 w-4" />} rotulo="Mensagens" valor={String(b.mensagens)}
                    dica={b.mensagem_mais_antiga ? `desde ${new Date(b.mensagem_mais_antiga).toLocaleDateString('pt-BR')}` : 'nenhuma ainda'} />
                </div>
                <ul className="divide-y divide-steel-100 rounded-lg border border-steel-200 text-sm">
                  {b.baldes.map((x) => (
                    <li key={x.bucket} className="flex justify-between px-3 py-2"><span>{BALDES[x.bucket] ?? x.bucket}</span><span className="text-steel-600">{x.arquivos} arquivo(s) · <strong>{gb(x.bytes)}</strong></span></li>
                  ))}
                  <li className="flex justify-between px-3 py-2"><span>Avisos (sininho)</span><span className="text-steel-600">{b.avisos} · {b.avisos_lidos} já lidos</span></li>
                  <li className="flex justify-between px-3 py-2"><span>Registros do histórico (auditoria)</span><span className="text-steel-600">{b.auditoria} — mantidos por segurança</span></li>
                </ul>
              </div>
            )}
          </QueryState>
        </div>
      </Card>

      {offline && dk && (
        <Card title="Docker e backups">
          <div className="space-y-4 p-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Numero icone={<Container className="h-4 w-4" />} rotulo="Arquivo do Docker no disco" valor={gb(dk.arquivo_disco)} dica="Cresce sozinho; não encolhe ao apagar" />
              <Numero icone={<Container className="h-4 w-4" />} rotulo="Versões antigas do Docker" valor={gb(dk.imagens_antigas.bytes)} dica={`${dk.imagens_antigas.quantidade} sobra(s) de atualizações`} />
              <Numero icone={<Archive className="h-4 w-4" />} rotulo="Backups do banco" valor={gb(servidor.data?.backups.bytes)} dica={`${servidor.data?.backups.quantidade ?? 0} arquivo(s)`} />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" icon={<Trash2 className="h-4 w-4" />} disabled={!dk.imagens_antigas.quantidade} onClick={() => setAcaoServidor('imagens')}>Remover versões antigas do Docker</Button>
              <Button variant="secondary" icon={<Trash2 className="h-4 w-4" />} disabled={(servidor.data?.backups.quantidade ?? 0) <= (servidor.data?.backups.manter ?? 5)} onClick={() => setAcaoServidor('backups')}>
                Apagar backups antigos (manter os {servidor.data?.backups.manter ?? 5} mais recentes)
              </Button>
            </div>
            <p className="text-xs text-steel-500">
              Remover versões antigas não mexe nos seus dados: são só programas que sobraram de atualizações. O espaço volta para dentro do Docker
              na hora; para o Windows ver o espaço livre de novo, o arquivo do Docker precisa ser compactado (peça ao suporte).
            </p>
          </div>
        </Card>
      )}

      <Card title="Limpar dados">
        <ul className="divide-y divide-steel-100">
          {LIMPEZAS.map((l) => (
            <li key={l.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-steel-100 text-steel-600">{l.icone}</span>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-steel-900">{l.titulo}</p>
                <p className="text-sm text-steel-500">{l.texto}</p>
              </div>
              <Button variant="secondary" icon={<Trash2 className="h-4 w-4" />} onClick={() => setLimpeza(l)}>Limpar…</Button>
            </li>
          ))}
        </ul>
        <p className="border-t border-steel-100 px-4 py-3 text-xs text-steel-500">Toda limpeza fica registrada no histórico (auditoria) com quem fez e quando. Faça um backup antes de limpezas grandes.</p>
      </Card>

      {limpeza && <LimpezaModal tipo={limpeza} onClose={() => setLimpeza(null)} />}
      {acaoServidor && (
        <Modal open onClose={() => setAcaoServidor(null)}
          title={acaoServidor === 'imagens' ? 'Remover versões antigas do Docker' : 'Apagar backups antigos'}
          description={acaoServidor === 'imagens'
            ? `Remove ${dk?.imagens_antigas.quantidade ?? 0} versão(ões) antiga(s) (~${gb(dk?.imagens_antigas.bytes)}). O sistema continua funcionando normalmente.`
            : `Apaga ${(servidor.data?.backups.quantidade ?? 0) - (servidor.data?.backups.manter ?? 5)} backup(s) antigo(s) e mantém os ${servidor.data?.backups.manter ?? 5} mais recentes.`}
          footer={<>
            <Button variant="secondary" onClick={() => setAcaoServidor(null)}>Cancelar</Button>
            <Button variant="danger" loading={executar.isPending} onClick={() => executar.mutate(acaoServidor)}>Confirmar</Button>
          </>}>
          <p className="text-sm text-steel-600">Isto não pode ser desfeito.</p>
        </Modal>
      )}
    </div>
  );
}
