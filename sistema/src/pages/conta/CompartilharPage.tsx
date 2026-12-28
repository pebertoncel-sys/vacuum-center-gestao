import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bluetooth, Download, FileInput, QrCode, ScanLine, Wifi } from 'lucide-react';
import { useAuth } from '@/auth/AuthProvider';
import { supabase } from '@/lib/supabase';
import { estoqueGuardado, gravarRecebidos, horaServidor, lerRecebidos, limparRecebidos, movimentosNaFila } from '@/lib/offline';
import { efeito, juntarRecebidos, lerPacote, montarPacote, resumirPacote, type LancamentoEstoque, type PacoteEstoque } from '@/lib/compartilhar';
import { formatNumber } from '@/lib/format';
import { Card, PageHeader } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Feedback';
import { Field, Input } from '@/components/ui/Form';
import { Leitor, podeLerCodigo } from '@/components/ui/Mobile';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { qrSvg } from '../../../qr.mjs';

const CAIXA = '/__vc/compartilhar';
/** Arquivo que chegou pelo menu "Compartilhar" do Android (guardado pelo sw.js). */
async function arquivoRecebido(): Promise<string | null> {
  if (typeof caches === 'undefined') return null;
  try {
    const c = await caches.open('vc-recebido');
    const r = await c.match('/__recebido');
    if (!r) return null;
    await c.delete('/__recebido');
    return await r.text();
  } catch { return null; }
}

export function CompartilharPage() {
  const { access, can } = useAuth();
  const toast = useToast();
  const qc = useQueryClient();
  const arquivo = useRef<HTMLInputElement>(null);
  const [versao, setVersao] = useState(0);
  const [chegou, setChegou] = useState<PacoteEstoque | null>(null);
  const [codigo, setCodigo] = useState('');
  const [meuCodigo, setMeuCodigo] = useState<string | null>(null);
  const [qr, setQr] = useState<string | null>(null);
  const [lendo, setLendo] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const nome = access?.profile.full_name ?? '';
  const pode = can('inventory.read');

  // Mesma consulta da tela de Materiais: com o banco no ar, guarda os saldos novos antes de compartilhar.
  const estoque = useQuery({
    queryKey: ['compartilhar-estoque', versao], enabled: pode, staleTime: 0,
    queryFn: async () => {
      await supabase.from('materials').select('*').order('category').order('name');
      return estoqueGuardado();
    },
  });
  useEffect(() => {
    const f = () => setVersao((n) => n + 1);
    window.addEventListener('vc-fila', f);
    return () => window.removeEventListener('vc-fila', f);
  }, []);

  const rec = lerRecebidos();
  // Montado na hora de enviar, para dizer até quando cada lançamento ainda estava na fila.
  const montar = () => montarPacote(nome, horaServidor(), estoque.data ?? null, lerRecebidos(), movimentosNaFila(nome));
  const pacote = montar();
  const nMateriais = Object.keys(pacote.saldos).length;
  const temAlgo = nMateriais > 0 || pacote.lancamentos.length > 0;

  function abrir(texto: string | null) {
    if (!texto) return;
    const p = lerPacote(texto);
    if (p) setChegou(p); else toast.error('Isto não é um arquivo de estoque da Vacuum Center.');
  }
  useEffect(() => { if (pode) void arquivoRecebido().then(abrir); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [pode]);

  const novoArquivo = () => new File([JSON.stringify(montar())], `vacuum-estoque-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.txt`, { type: 'text/plain' });
  const podeEnviar = useMemo(() => { try { return !!navigator.canShare?.({ files: [new File(['x'], 'x.txt', { type: 'text/plain' })] }); } catch { return false; } }, []);
  async function compartilhar() {
    try { await navigator.share({ files: [novoArquivo()], title: 'Estoque Vacuum Center' }); }
    catch (e) { if ((e as Error).name !== 'AbortError') toast.error('O aparelho não deixou compartilhar. Use "Salvar arquivo".'); }
  }
  function salvarArquivo() {
    const f = novoArquivo();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f); a.download = f.name; a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
  }
  function mostrarQr() {
    try {
      const t = JSON.stringify(resumirPacote(montar()));
      if (new TextEncoder().encode(t).length > 1200) throw new Error();
      setQr(qrSvg(t));
    } catch { toast.error('São lançamentos demais para um QR code. Use outra forma de enviar.'); }
  }
  async function naRede(f: () => Promise<Response>): Promise<Record<string, string> | null> {
    setOcupado(true);
    try {
      const r = await f();
      const j = await r.json();
      if (r.ok) return j;
      toast.error(j.error ?? 'Não foi possível compartilhar pela rede.');
    } catch { toast.error('O computador do sistema não respondeu nesta rede. Use uma das outras formas.'); }
    finally { setOcupado(false); }
    return null;
  }
  async function gerarCodigo() {
    const j = await naRede(() => fetch(CAIXA, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ dados: JSON.stringify(montar()) }) }));
    if (j) setMeuCodigo(j.codigo);
  }
  async function usarCodigo() {
    const j = await naRede(() => fetch(`${CAIXA}/abrir`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ codigo }) }));
    if (j) { setCodigo(''); abrir(j.dados); }
  }
  function aceitar() {
    try { gravarRecebidos(juntarRecebidos(lerRecebidos(), chegou!, horaServidor())); }
    catch { toast.error('Sem espaço neste aparelho para guardar os dados.'); return; }
    setChegou(null);
    void qc.invalidateQueries();
    toast.success('Estoque recebido. Vale até este aparelho falar com o banco.');
  }

  const nomes = { ...rec.saldos, ...pacote.saldos, ...(chegou?.saldos ?? {}) };
  const lista = (ls: LancamentoEstoque[]) => (
    <ul className="divide-y divide-steel-100 text-sm">
      {ls.slice(0, 30).map((l) => (
        <li key={l.id} className="flex justify-between gap-3 py-2">
          <span className="min-w-0"><b className="block truncate text-steel-900">{nomes[l.material_id]?.name ?? 'Material'}</b><span className="text-steel-500">{l.autor || nome} · {new Date(l.em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</span></span>
          <span className="shrink-0 font-semibold tabular-nums">{efeito(l) > 0 ? '+' : ''}{formatNumber(efeito(l), 1)} {nomes[l.material_id]?.unit ?? ''}</span>
        </li>
      ))}
      {ls.length > 30 && <li className="py-2 text-steel-500">e mais {ls.length - 30}</li>}
    </ul>
  );
  const icone = 'h-4 w-4';

  return (
    <>
      <PageHeader eyebrow="Conta" title="Compartilhar dados" description="Passe o estoque para um colega que está por perto, mesmo sem internet e sem o banco de dados." />
      {!pode ? <Alert tone="info">Seu perfil não tem acesso ao estoque, que é o que dá para compartilhar.</Alert> : (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card title="Enviar">
            <div className="space-y-4 p-4">
              <p className="text-sm text-steel-600">Vão {nMateriais} {nMateriais === 1 ? 'saldo' : 'saldos'} de material e {pacote.lancamentos.length} {pacote.lancamentos.length === 1 ? 'lançamento feito' : 'lançamentos feitos'} sem conexão. Senhas e preços não vão.</p>
              <div className="grid gap-2">
                {podeEnviar && <Button disabled={!temAlgo} icon={<Bluetooth className={icone} aria-hidden />} onClick={() => void compartilhar()}>Quick Share, Bluetooth e outros</Button>}
                <Button variant="secondary" disabled={!temAlgo} loading={ocupado} icon={<Wifi className={icone} aria-hidden />} onClick={() => void gerarCodigo()}>Mesma rede (gerar código)</Button>
                <Button variant="secondary" disabled={!pacote.lancamentos.length} icon={<QrCode className={icone} aria-hidden />} onClick={mostrarQr}>Mostrar QR code dos lançamentos</Button>
                <Button variant="secondary" disabled={!temAlgo} icon={<Download className={icone} aria-hidden />} onClick={salvarArquivo}>Salvar arquivo</Button>
              </div>
              {meuCodigo && <Alert tone="success" title={`Código: ${meuCodigo}`}>O colega digita este código em Receber. Vale por 10 minutos.</Alert>}
            </div>
          </Card>
          <Card title="Receber">
            <div className="space-y-4 p-4">
              <p className="text-sm text-steel-600">No Quick Share ou Bluetooth, aceite o arquivo e abra-o aqui.</p>
              <div className="grid gap-2">
                <Button variant="secondary" icon={<FileInput className={icone} aria-hidden />} onClick={() => arquivo.current?.click()}>Abrir arquivo recebido</Button>
                {podeLerCodigo() && <Button variant="secondary" icon={<ScanLine className={icone} aria-hidden />} onClick={() => setLendo(true)}>Ler QR code do colega</Button>}
              </div>
              <input ref={arquivo} type="file" accept=".txt,text/plain" className="hidden" aria-label="Arquivo recebido"
                onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f && f.size < 5_000_000) void f.text().then(abrir); }} />
              <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); void usarCodigo(); }}>
                <div className="flex-1"><Field label="Código do colega (mesma rede)"><Input value={codigo} maxLength={6} autoCapitalize="characters" autoComplete="off" onChange={(e) => setCodigo(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))} /></Field></div>
                <Button type="submit" disabled={codigo.length !== 6} loading={ocupado}>Receber</Button>
              </form>
            </div>
          </Card>
          {rec.de.length > 0 && (
            <Card title="Recebidos neste aparelho" className="lg:col-span-2">
              <div className="space-y-3 p-4">
                <p className="text-sm text-steel-600">Último envio: {rec.de[0].nome}, {new Date(rec.de[0].em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}. Quem lançou é quem envia ao banco; aqui serve só para ver o saldo.</p>
                {lista(rec.lancamentos)}
                <Button variant="secondary" onClick={() => { limparRecebidos(); void qc.invalidateQueries(); }}>Limpar recebidos</Button>
              </div>
            </Card>
          )}
        </div>
      )}
      {lendo && <Leitor onClose={() => setLendo(false)} onRead={(v) => { setLendo(false); abrir(v); }} />}
      {qr && (
        <Modal open onClose={() => setQr(null)} title="Mostre ao colega" description="Ele abre Compartilhar dados e toca em Ler QR code.">
          <div className="mx-auto max-w-sm bg-white [&>svg]:h-auto [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: qr }} />
        </Modal>
      )}
      {chegou && (
        <Modal open onClose={() => setChegou(null)} title={`Usar os dados de ${chegou.de}?`}
          description={`Enviado em ${new Date(chegou.criado).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}`}
          footer={<><Button variant="secondary" onClick={() => setChegou(null)}>Não usar</Button><Button onClick={aceitar}>Usar</Button></>}>
          <div className="space-y-3">
            <p className="text-sm text-steel-600">Saldos de material: {Object.keys(chegou.saldos).length}. Lançamentos sem conexão: {chegou.lancamentos.length}. São provisórios: quando este aparelho falar com o banco, valem os números do banco.</p>
            {lista(chegou.lancamentos)}
          </div>
        </Modal>
      )}
    </>
  );
}
