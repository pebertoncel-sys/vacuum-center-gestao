// Etiquetas NFC do ponto: a Administração/TI grava, pelo celular ou tablet, uma etiqueta fixa de
// Entrada/saída ou de Intervalo. O funcionário encosta o próprio celular na etiqueta e o ponto é marcado.
import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import clsx from 'clsx';
import { Coffee, LogIn, Nfc, Power } from 'lucide-react';
import { supabase, unwrap } from '@/lib/supabase';
import { formatDate } from '@/lib/format';
import { useEnderecoPonto } from '@/lib/ponto';
import { Badge, Card, Table } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Field, Input } from '@/components/ui/Form';
import { Alert, QueryState } from '@/components/ui/Feedback';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { useConfirmar } from '@/components/ui/Confirmar';

interface Etiqueta {
  id: string; tipo: 'T' | 'I'; nome: string; criado_por: string | null; created_at: string;
  gravado_em: string | null; desativado_em: string | null; usado_em: string | null; usos: number;
}

// Web NFC (Chrome no Android). O TypeScript ainda não traz esses tipos.
interface LeitorNfc {
  write: (msg: { records: { recordType: string; data: string }[] }, opts?: { overwrite?: boolean; signal?: AbortSignal }) => Promise<void>;
  makeReadOnly?: (opts?: { signal?: AbortSignal }) => Promise<void>;
}
declare global { interface Window { NDEFReader?: new () => LeitorNfc } }
export const podeGravarNfc = () => typeof window !== 'undefined' && typeof window.NDEFReader === 'function';
const aparelhoDeToque = () => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;

const TIPOS = {
  T: { label: 'Entrada ou saída', texto: 'Começo e fim do dia. Funciona como o QR code de Trabalho.', icone: LogIn },
  I: { label: 'Intervalo', texto: 'Saída e volta do almoço ou café. Funciona como o QR code de Intervalo.', icone: Coffee },
} as const;

const quando = (iso: string | null) => (iso ? new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : 'ainda não');

export function EtiquetasNfc() {
  const qc = useQueryClient();
  const toast = useToast();
  const confirmar = useConfirmar();
  const [gravando, setGravando] = useState(false);
  const pode = podeGravarNfc();
  const lista = useQuery({
    queryKey: ['ponto-nfc'],
    refetchInterval: 60_000,
    queryFn: async () => unwrap(await supabase.rpc('ponto_nfc_lista')) as Etiqueta[],
  });
  const desativar = useMutation({
    mutationFn: async (id: string) => unwrap(await supabase.rpc('ponto_nfc_desativar', { p_id: id })),
    onSuccess: () => { toast.success('Etiqueta desativada. Ela não marca mais o ponto.'); void qc.invalidateQueries({ queryKey: ['ponto-nfc'] }); },
    onError: (e) => toast.error((e as Error).message),
  });
  const gravadas = (lista.data ?? []).filter((e) => e.gravado_em);

  return (
    <Card title="Etiquetas NFC do ponto"
      actions={pode ? <Button size="sm" icon={<Nfc className="h-4 w-4" aria-hidden />} onClick={() => setGravando(true)}>Gravar ponto em NFC</Button> : undefined}>
      <div className="space-y-3 border-b border-steel-100 p-4 text-sm text-steel-600">
        <p>
          Grave uma <b>etiqueta NFC</b> e cole num lugar fixo (entrada, refeitório…). O funcionário <b>encosta o próprio celular</b> na etiqueta
          e o ponto é marcado na hora, sem ler QR code.
        </p>
        {!pode && (
          <Alert tone="info">
            {aparelhoDeToque()
              ? <>Este aparelho não consegue gravar NFC. Use um celular ou tablet <b>Android</b> com NFC ligado, no <b>Chrome</b>, abrindo o sistema pelo <b>link seguro (https)</b>.</>
              : <>Para gravar, abra esta tela num <b>celular ou tablet Android</b> com NFC (no Chrome, pelo link seguro). Aqui você pode ver e desativar as etiquetas.</>}
          </Alert>
        )}
      </div>
      <QueryState isLoading={lista.isLoading} error={lista.error} isEmpty={!gravadas.length} emptyTitle="Nenhuma etiqueta gravada ainda">
        <Table caption="Etiquetas NFC do ponto" head={<>
          <th className="th">Nome</th><th className="th">Tipo</th><th className="th">Situação</th><th className="th">Último uso</th><th className="th">Gravada</th><th className="th" />
        </>}>
          {gravadas.map((e) => (
            <tr key={e.id}>
              <td className="td font-medium">{e.nome}</td>
              <td className="td">{TIPOS[e.tipo].label}</td>
              <td className="td">{e.desativado_em ? <Badge tone="neutral">Desativada</Badge> : <Badge tone="success">Ativa</Badge>}</td>
              <td className="td text-sm text-steel-600">{quando(e.usado_em)}{e.usos > 0 && <span className="block text-xs">{e.usos} marcação(ões)</span>}</td>
              <td className="td text-sm text-steel-600">{formatDate(e.gravado_em ?? e.created_at)}{e.criado_por && <span className="block text-xs">por {e.criado_por}</span>}</td>
              <td className="td text-right">
                {!e.desativado_em && (
                  <Button size="sm" variant="ghost" icon={<Power className="h-3.5 w-3.5" aria-hidden />} loading={desativar.isPending && desativar.variables === e.id}
                    onClick={async () => {
                      if (await confirmar({ titulo: `Desativar a etiqueta "${e.nome}"?`, mensagem: 'Ela para de marcar o ponto na hora (use se a etiqueta sumiu, foi copiada ou trocou de lugar). Para voltar a usar, grave uma etiqueta nova.', botao: 'Desativar' })) desativar.mutate(e.id);
                    }}>Desativar</Button>
                )}
              </td>
            </tr>
          ))}
        </Table>
      </QueryState>
      {gravando && <GravarEtiqueta onClose={() => { setGravando(false); void qc.invalidateQueries({ queryKey: ['ponto-nfc'] }); }} />}
    </Card>
  );
}

type Passo = 'escolher' | 'gravar' | 'feito';

function GravarEtiqueta({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const { base, publico } = useEnderecoPonto();
  const [passo, setPasso] = useState<Passo>('escolher');
  const [tipo, setTipo] = useState<'T' | 'I' | null>(null);
  const [nome, setNome] = useState('');
  const [travar, setTravar] = useState(true);
  const [criada, setCriada] = useState<{ id: string; codigo: string } | null>(null);
  const [esperando, setEsperando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [ctrl, setCtrl] = useState<AbortController | null>(null);

  const criar = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('ponto_nfc_criar', { p_tipo: tipo, p_nome: nome })) as { id: string; codigo: string },
    onSuccess: (r) => { setCriada(r); setPasso('gravar'); },
  });

  // Fechar sem gravar: a etiqueta reservada é descartada.
  const fechar = () => {
    ctrl?.abort();
    // (o pedido ao banco só sai com .then)
    if (criada && passo !== 'feito') void supabase.rpc('ponto_nfc_confirmar', { p_id: criada.id, p_gravou: false }).then(() => undefined);
    onClose();
  };

  // Chamado direto pelo toque no botão (o Chrome exige um toque para liberar o NFC).
  const gravar = async () => {
    if (!criada || !window.NDEFReader) return;
    setErro(null); setEsperando(true);
    const c = new AbortController(); setCtrl(c);
    try {
      const nfc = new window.NDEFReader();
      await nfc.write({ records: [{ recordType: 'url', data: `${base}/ponto/marcar?c=${criada.codigo}` }] }, { overwrite: true, signal: c.signal });
      let travou = false;
      if (travar && nfc.makeReadOnly) {
        try { await nfc.makeReadOnly({ signal: c.signal }); travou = true; } catch { /* algumas etiquetas não travam: segue gravada */ }
      }
      unwrap(await supabase.rpc('ponto_nfc_confirmar', { p_id: criada.id, p_gravou: true }));
      navigator.vibrate?.([40, 60, 40]);
      setPasso('feito');
      toast.success(travar && !travou ? 'Etiqueta gravada (esta etiqueta não permitiu travar).' : 'Etiqueta gravada.');
    } catch (e) {
      const n = (e as Error).name;
      setErro(n === 'AbortError' ? null
        : n === 'NotAllowedError' ? 'O celular não deixou usar o NFC. Toque em Permitir quando o Chrome perguntar e veja se o NFC está ligado nas configurações.'
        : n === 'NotSupportedError' ? 'Este celular não tem NFC ou ele está desligado.'
        : 'Não deu para gravar. Encoste o celular de novo e segure parado até confirmar. Se a etiqueta já estiver travada, use uma nova.');
    } finally {
      setEsperando(false); setCtrl(null);
    }
  };

  return (
    <Modal open onClose={fechar} title="Gravar ponto em NFC"
      description={passo === 'escolher' ? 'Escolha o que a etiqueta vai marcar.' : tipo ? `${TIPOS[tipo].label} · ${nome}` : undefined}
      footer={passo === 'escolher'
        ? <><Button variant="secondary" onClick={fechar}>Cancelar</Button>
            <Button disabled={!tipo || nome.trim().length < 2} loading={criar.isPending} onClick={() => criar.mutate()}>Continuar</Button></>
        : passo === 'gravar'
          ? <><Button variant="secondary" onClick={fechar}>Cancelar</Button>
              <Button icon={<Nfc className="h-4 w-4" aria-hidden />} loading={esperando} onClick={() => void gravar()}>{esperando ? 'Encoste na etiqueta…' : 'Gravar agora'}</Button></>
          : <Button onClick={onClose}>Pronto</Button>}>
      {passo === 'escolher' && (
        <div className="space-y-4">
          {criar.error && <Alert tone="error">{(criar.error as Error).message}</Alert>}
          <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Tipo da etiqueta">
            {(['T', 'I'] as const).map((t) => {
              const I = TIPOS[t].icone;
              return (
                <button key={t} type="button" role="radio" aria-checked={tipo === t} onClick={() => setTipo(t)}
                  className={clsx('flex items-start gap-3 rounded-xl border p-4 text-left transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-heat-500',
                    tipo === t ? 'border-heat-400 bg-heat-50 ring-1 ring-heat-300' : 'border-steel-200 bg-white hover:border-heat-300')}>
                  <I className="mt-0.5 h-6 w-6 shrink-0 text-steel-700" aria-hidden />
                  <span><span className="block font-semibold text-steel-900">Gravar ponto de {TIPOS[t].label.toLowerCase()}</span>
                    <span className="block text-sm text-steel-600">{TIPOS[t].texto}</span></span>
                </button>
              );
            })}
          </div>
          <Field label="Onde a etiqueta vai ficar" required hint="Ex.: Entrada da fábrica, Refeitório.">
            <Input value={nome} maxLength={60} onChange={(e) => setNome(e.target.value)} />
          </Field>
          <label className="flex items-start gap-3 rounded-lg bg-steel-50 p-3 text-sm text-steel-800">
            <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0" checked={travar} onChange={(e) => setTravar(e.target.checked)} />
            <span><b>Travar a etiqueta depois de gravar</b> (recomendado): ninguém consegue trocar o conteúdo dela por outro link. Não dá para desfazer: para mudar, use uma etiqueta nova.</span>
          </label>
          {!publico && (
            <Alert tone="warning">
              O sistema ainda não tem o link seguro da internet ligado: a etiqueta vai abrir <b>{base}</b>, que só funciona com o celular na rede da empresa.
            </Alert>
          )}
        </div>
      )}
      {passo === 'gravar' && (
        <div className="flex flex-col items-center gap-4 py-4 text-center">
          <Nfc className={clsx('h-16 w-16', esperando ? 'animate-pulse text-heat-600' : 'text-steel-400')} aria-hidden />
          <p className="text-steel-700">
            {esperando
              ? <>Encoste a <b>parte de trás do celular</b> na etiqueta e segure parado até confirmar.</>
              : <>Toque em <b>Gravar agora</b> e depois encoste a parte de trás do celular na etiqueta.</>}
          </p>
          {erro && <Alert tone="error">{erro}</Alert>}
        </div>
      )}
      {passo === 'feito' && (
        <div className="space-y-3 text-steel-700">
          <Alert tone="success">Etiqueta de <b>{tipo && TIPOS[tipo].label.toLowerCase()}</b> gravada.</Alert>
          <p>Cole a etiqueta no lugar. Para marcar o ponto, o funcionário <b>desbloqueia o celular e encosta na etiqueta</b>: o ponto abre e é registrado sozinho.</p>
          <p className="text-sm text-steel-500">Se a etiqueta sumir ou for copiada, desative ela na lista.</p>
        </div>
      )}
    </Modal>
  );
}
