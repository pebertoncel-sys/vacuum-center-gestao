// Etiquetas NFC do ponto: a Administração/TI grava, pelo celular ou tablet, uma etiqueta fixa de
// Entrada/saída ou de Intervalo. O funcionário encosta o próprio celular na etiqueta e o ponto é marcado.
import { useEffect, useRef, useState } from 'react';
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
interface RegistroNfc { recordType: string; mediaType?: string; encoding?: string; data?: DataView }
interface LeituraNfc { serialNumber?: string; message?: { records: RegistroNfc[] } }
interface LeitorNfc {
  scan: (opts?: { signal?: AbortSignal }) => Promise<void>;
  write: (msg: { records: { recordType: string; data: string }[] }, opts?: { overwrite?: boolean; signal?: AbortSignal }) => Promise<void>;
  makeReadOnly?: (opts?: { signal?: AbortSignal }) => Promise<void>;
  onreading: ((ev: LeituraNfc) => void) | null;
  onreadingerror: ((ev: Event) => void) | null;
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

type Passo = 'ler' | 'lida' | 'escolher' | 'confirmar' | 'feito';

interface Lida {
  serial: string | null;
  registros: { tipo: string; texto: string }[];
  ilegivel: boolean;                       // o celular achou a etiqueta mas não conseguiu ler o conteúdo
  doPonto: { tipo: 'T' | 'I'; nome: string; ativa: boolean; usos: number } | null;
}

/** Transforma um registro NFC em texto para mostrar. */
function lerRegistro(r: RegistroNfc): { tipo: string; texto: string } {
  const decodificar = (enc?: string) => {
    try { return r.data ? new TextDecoder(enc || 'utf-8').decode(r.data) : ''; } catch { return ''; }
  };
  switch (r.recordType) {
    case 'empty': return { tipo: 'Vazio', texto: '(sem conteúdo)' };
    case 'url': case 'absolute-url': return { tipo: 'Link', texto: decodificar() };
    case 'text': return { tipo: 'Texto', texto: decodificar(r.encoding) };
    case 'mime': return { tipo: `Arquivo (${r.mediaType ?? 'desconhecido'})`, texto: `${r.data?.byteLength ?? 0} bytes` };
    case 'smart-poster': return { tipo: 'Cartaz inteligente', texto: 'link com título' };
    default: return { tipo: r.recordType || 'Desconhecido', texto: r.data ? `${r.data.byteLength} bytes` : '' };
  }
}

const motivoErro = (e: unknown) => {
  const n = (e as Error)?.name;
  const m = (e as Error)?.message;
  const base = n === 'NotAllowedError' ? 'O celular não deixou usar o NFC. Toque em Permitir quando o Chrome perguntar e veja se o NFC está ligado nas configurações do celular.'
    : n === 'NotSupportedError' ? 'Este celular não tem NFC, ele está desligado, ou esta etiqueta não é compatível.'
    : n === 'NotReadableError' ? 'O NFC do celular está ocupado. Feche outros apps que usam NFC e tente de novo.'
    : n === 'NetworkError' ? 'A etiqueta se afastou antes de terminar. Encoste de novo e segure parado até confirmar.'
    : 'Não deu para usar a etiqueta. Encoste de novo e segure parado até confirmar.';
  return `${base}${n ? ` (${n}${m ? `: ${m}` : ''})` : ''}`;
};

function GravarEtiqueta({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const { base, publico } = useEnderecoPonto();
  const [passo, setPasso] = useState<Passo>('ler');
  const [lendo, setLendo] = useState(false);
  const [lida, setLida] = useState<Lida | null>(null);
  const [tipo, setTipo] = useState<'T' | 'I' | null>(null);
  const [nome, setNome] = useState('');
  const [travar, setTravar] = useState(false);
  const [criada, setCriada] = useState<{ id: string; codigo: string } | null>(null);
  const [gravando, setGravando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // Um só leitor durante a janela toda: enquanto ele escuta, o Android não abre a etiqueta em outro app.
  const leitor = useRef<LeitorNfc | null>(null);
  const escuta = useRef<AbortController | null>(null);
  const ocupado = useRef(false);   // gravando: ignora as leituras que o próprio celular dispara

  const parar = () => { escuta.current?.abort(); escuta.current = null; };
  useEffect(() => () => parar(), []);

  const aoLer = async (serial: string | null, registros: RegistroNfc[] | null) => {
    if (ocupado.current) return;
    const regs = (registros ?? []).map(lerRegistro);
    const texto = regs.map((r) => r.texto).join(' ');
    let doPonto: Lida['doPonto'] = null;
    try {
      doPonto = unwrap(await supabase.rpc('ponto_nfc_identificar', { p_serial: serial, p_codigo: texto })) as Lida['doPonto'];
    } catch { /* sem conexão: só não mostra se já é do ponto */ }
    navigator.vibrate?.(40);
    setLida({ serial, registros: regs, ilegivel: registros === null, doPonto });
    setLendo(false);
    setPasso((p) => (p === 'ler' || p === 'lida' ? 'lida' : p));
  };

  // Toque em "Ler etiqueta" (o Chrome exige um toque para liberar o NFC).
  const ler = async () => {
    if (!window.NDEFReader) return;
    setErro(null); setLida(null); setLendo(true); setPasso('ler');
    try {
      if (!leitor.current) leitor.current = new window.NDEFReader();
      const nfc = leitor.current;
      parar();
      const c = new AbortController(); escuta.current = c;
      nfc.onreading = (ev) => { void aoLer(ev.serialNumber || null, ev.message?.records ?? []); };
      nfc.onreadingerror = () => { void aoLer(null, null); };
      await nfc.scan({ signal: c.signal });
    } catch (e) {
      setLendo(false);
      if ((e as Error).name !== 'AbortError') setErro(motivoErro(e));
    }
  };

  const criar = useMutation({
    mutationFn: async () => unwrap(await supabase.rpc('ponto_nfc_criar', { p_tipo: tipo, p_nome: nome, p_serial: lida?.serial ?? null })) as { id: string; codigo: string },
    onSuccess: (r) => { setCriada(r); setErro(null); setPasso('confirmar'); },
  });

  // Fechar sem gravar: a etiqueta reservada é descartada (o pedido ao banco só sai com .then).
  const fechar = () => {
    parar();
    if (criada && passo !== 'feito') void supabase.rpc('ponto_nfc_confirmar', { p_id: criada.id, p_gravou: false }).then(() => undefined);
    onClose();
  };

  // "Sim, apagar e gravar": apaga tudo da etiqueta e grava só o link do ponto.
  const gravar = async () => {
    if (!criada || !window.NDEFReader) return;
    setErro(null); setGravando(true); ocupado.current = true;
    try {
      if (!leitor.current) leitor.current = new window.NDEFReader();
      const nfc = leitor.current;
      await nfc.write({ records: [{ recordType: 'url', data: `${base}/ponto/marcar?c=${criada.codigo}` }] }, { overwrite: true });
      let travou = false;
      if (travar && nfc.makeReadOnly) {
        try { await nfc.makeReadOnly(); travou = true; } catch { /* algumas etiquetas não travam: segue gravada */ }
      }
      unwrap(await supabase.rpc('ponto_nfc_confirmar', { p_id: criada.id, p_gravou: true }));
      parar();
      navigator.vibrate?.([40, 60, 40]);
      setPasso('feito');
      toast.success(travar && !travou ? 'Etiqueta gravada (esta etiqueta não permitiu travar).' : 'Etiqueta gravada.');
    } catch (e) {
      setErro(motivoErro(e));
    } finally {
      setGravando(false); ocupado.current = false;
    }
  };

  const titulo = tipo ? `${TIPOS[tipo].label} · ${nome}` : undefined;
  const footer = {
    ler: <Button variant="secondary" onClick={fechar}>Cancelar</Button>,
    lida: <><Button variant="secondary" onClick={() => void ler()}>Ler outra</Button>
      <Button onClick={() => { setErro(null); setPasso('escolher'); }}>Continuar</Button></>,
    escolher: <><Button variant="secondary" onClick={() => setPasso('lida')}>Voltar</Button>
      <Button disabled={!tipo || nome.trim().length < 2} loading={criar.isPending} onClick={() => criar.mutate()}>Continuar</Button></>,
    confirmar: <><Button variant="secondary" disabled={gravando} onClick={fechar}>Não</Button>
      <Button variant="danger" icon={<Nfc className="h-4 w-4" aria-hidden />} loading={gravando} onClick={() => void gravar()}>
        {gravando ? 'Encoste na etiqueta…' : 'Sim, apagar e gravar'}</Button></>,
    feito: <Button onClick={() => { parar(); onClose(); }}>Pronto</Button>,
  }[passo];

  return (
    <Modal open onClose={fechar} title="Gravar ponto em NFC"
      description={passo === 'ler' || passo === 'lida' ? 'Primeiro, leia a etiqueta.' : passo === 'escolher' ? 'Escolha o que a etiqueta vai marcar.' : titulo}
      footer={footer}>
      {erro && <Alert tone="error" className="mb-3">{erro}</Alert>}

      {passo === 'ler' && (
        <div className="flex flex-col items-center gap-4 py-4 text-center">
          <Nfc className={clsx('h-16 w-16', lendo ? 'animate-pulse text-heat-600' : 'text-steel-400')} aria-hidden />
          {lendo
            ? <p className="text-steel-700">Encoste a <b>parte de trás do celular</b> na etiqueta e segure parado.</p>
            : <>
                <p className="text-steel-700">Toque em <b>Ler etiqueta</b> e encoste a parte de trás do celular nela. Serve qualquer etiqueta NFC.</p>
                <Button icon={<Nfc className="h-4 w-4" aria-hidden />} onClick={() => void ler()}>Ler etiqueta</Button>
              </>}
        </div>
      )}

      {passo === 'lida' && lida && (
        <div className="space-y-3">
          <div className="rounded-xl border border-steel-200 p-4 text-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-steel-500">Etiqueta lida</p>
            <p className="mt-1"><b>Número:</b> <span className="font-mono">{lida.serial || 'não informado por esta etiqueta'}</span></p>
            {lida.ilegivel
              ? <p className="mt-2 text-amber-800">O celular encontrou a etiqueta, mas não conseguiu ler o conteúdo (pode estar sem formato ou ser de outro tipo). Dá para tentar gravar mesmo assim.</p>
              : lida.registros.length === 0
                ? <p className="mt-2 text-steel-600"><b>Conteúdo:</b> vazia (nada gravado).</p>
                : <div className="mt-2">
                    <p><b>Conteúdo gravado:</b></p>
                    <ul className="mt-1 space-y-1">
                      {lida.registros.map((r, i) => (
                        <li key={i} className="rounded-lg bg-steel-50 px-3 py-2"><span className="font-medium">{r.tipo}:</span> <span className="break-all text-steel-700">{r.texto}</span></li>
                      ))}
                    </ul>
                  </div>}
          </div>
          {lida.doPonto && (
            <Alert tone={lida.doPonto.ativa ? 'info' : 'warning'}>
              Esta etiqueta já é do ponto: <b>{lida.doPonto.nome}</b> ({TIPOS[lida.doPonto.tipo].label.toLowerCase()}){lida.doPonto.ativa ? ', ativa' : ', desativada'}.
              Se gravar de novo, a gravação antiga para de valer.
            </Alert>
          )}
        </div>
      )}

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
            <span><b>Travar a etiqueta depois de gravar</b>: ninguém consegue trocar o conteúdo dela. Não dá para desfazer: depois disso ela nunca mais pode ser apagada ou regravada.</span>
          </label>
          {!publico && (
            <Alert tone="warning">
              O sistema ainda não tem o link seguro da internet ligado: a etiqueta vai abrir <b>{base}</b>, que só funciona com o celular na rede da empresa.
            </Alert>
          )}
        </div>
      )}

      {passo === 'confirmar' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-red-200 bg-red-50/60 p-4">
            <p className="text-lg font-semibold text-steel-900">Deseja apagar tudo que está gravado nesta etiqueta?</p>
            <p className="mt-1 text-sm text-steel-700">
              {lida && !lida.ilegivel && lida.registros.length === 0 ? 'Ela está vazia.' : 'O conteúdo atual dela será apagado.'}{' '}
              Depois ela vai ter só o ponto de <b>{tipo && TIPOS[tipo].label.toLowerCase()}</b> ({nome}), como uma etiqueta nova.
            </p>
          </div>
          <p className="flex items-center gap-2 text-sm text-steel-600">
            <Nfc className={clsx('h-5 w-5 shrink-0', gravando ? 'animate-pulse text-heat-600' : 'text-steel-400')} aria-hidden />
            {gravando ? <>Encoste a <b>parte de trás do celular</b> na etiqueta e segure parado até confirmar.</> : <>Ao tocar em <b>Sim</b>, encoste o celular na etiqueta.</>}
          </p>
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
