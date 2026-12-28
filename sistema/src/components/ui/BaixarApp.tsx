import { useEffect, useState } from 'react';
import { ChevronDown, Copy, Download, Laptop, Monitor, Smartphone, Tablet } from 'lucide-react';
import { aparelhoAtual, useInstalarApp } from '@/lib/instalarApp';
import { Badge, Card } from '@/components/ui/Data';
import { Button } from '@/components/ui/Button';
import { useToast } from '@/components/ui/Toast';

export const PLATAFORMAS = [
  { id: 'android', nome: 'Android', icone: Smartphone, passos: <>Abra o link no <b>Chrome</b> e toque em <b>Instalar</b> (na faixa do topo ou no menu <b>⋮</b> › <b>Instalar app</b>).</> },
  { id: 'iphone', nome: 'iPhone e iPad', icone: Tablet, passos: <>Abra o link no <b>Safari</b>, toque em <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>.</> },
  { id: 'windows', nome: 'Windows', icone: Monitor, passos: <>Abra no <b>Edge</b> ou <b>Chrome</b> e clique no ícone <b>Instalar</b> na barra de endereço (ou menu › <b>Aplicativos</b> › <b>Instalar</b>).</> },
  { id: 'linux', nome: 'Linux', icone: Laptop, passos: <>Abra no <b>Chrome</b>, <b>Chromium</b> ou <b>Edge</b> e clique no ícone <b>Instalar</b> na barra de endereço.</> },
] as const;

const qr = (url: string) => `/__vc/qr.svg?url=${encodeURIComponent(url)}`;
const offline = import.meta.env.MODE === 'offline';

/** Link https para baixar o app: o do próprio endereço (se já for https) ou o link público do servidor. */
export function useLinkApp() {
  const proprio = window.location.protocol === 'https:' ? window.location.origin : null;
  const [link, setLink] = useState<string | null>(proprio);
  useEffect(() => {
    if (proprio || !offline) return;
    let vivo = true;
    fetch('/__vc/link-app').then((r) => (r.ok ? r.json() : null)).then((j) => { if (vivo && j?.publico) setLink(j.publico); }).catch(() => {});
    return () => { vivo = false; };
  }, [proprio]);
  return link;
}

/** Quadro "Baixar o aplicativo" do Painel: instala neste aparelho e mostra como levar ao celular. */
export function BaixarAppPainel() {
  const app = useInstalarApp();
  const toast = useToast();
  const link = useLinkApp();
  const atual = aparelhoAtual();
  const [todos, setTodos] = useState(false);
  const [fechado, setFechado] = useState(() => { try { return localStorage.getItem('vc-baixar-app-fechado') === '1'; } catch { return false; } });

  if (app.instalado) return null;
  const desteAparelho = PLATAFORMAS.find((p) => p.id === atual);
  const lista = todos || !desteAparelho ? PLATAFORMAS : [desteAparelho];
  const celular = atual === 'android' || atual === 'iphone';

  if (fechado) {
    return (
      <button type="button" onClick={() => { setFechado(false); try { localStorage.removeItem('vc-baixar-app-fechado'); } catch { /* ok */ } }}
        className="mb-6 inline-flex items-center gap-2 rounded-lg border border-steel-200 bg-white px-3 py-2 text-sm font-medium text-steel-700 hover:bg-steel-50">
        <Download className="h-4 w-4" /> Baixar o aplicativo
      </button>
    );
  }

  return (
    <Card className="mb-6" bodyClassName="p-4 sm:p-5"
      title={<span className="inline-flex items-center gap-2"><Download className="h-4 w-4" /> Baixar o aplicativo</span>}
      actions={<Button size="sm" variant="ghost" onClick={() => { setFechado(true); try { localStorage.setItem('vc-baixar-app-fechado', '1'); } catch { /* ok */ } }}>Ocultar</Button>}>
      <div className={`grid items-start gap-5 ${link && !celular ? 'md:grid-cols-[auto,1fr]' : ''}`}>
        {link && !celular && (
          <div className="text-center">
            <img src={qr(link)} alt="QR code para baixar o app no celular" className="mx-auto h-40 w-40 rounded-xl border border-steel-200 bg-white p-2" />
            <p className="mt-2 text-xs font-medium text-steel-600">Aponte a câmera do celular</p>
          </div>
        )}
        <div>
          <p className="text-sm text-steel-700">
            Tenha o sistema como app: ícone na tela inicial, tela cheia, funciona sem internet e se atualiza sozinho. Não precisa de loja.
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {app.disponivel && (
              <Button icon={<Download className="h-4 w-4" />} onClick={async () => { if (await app.instalar()) toast.success('App instalado neste aparelho.'); }}>
                Baixar neste aparelho
              </Button>
            )}
            {link && (
              <Button variant="secondary" icon={<Copy className="h-4 w-4" />}
                onClick={() => navigator.clipboard?.writeText(link).then(() => toast.success('Link copiado.'), () => toast.error('Não foi possível copiar.'))}>
                Copiar link para o celular
              </Button>
            )}
          </div>
          <ul className={`mt-4 grid gap-3 ${lista.length > 1 ? 'sm:grid-cols-2' : ''}`}>
            {lista.map((p) => (
              <li key={p.id} className={`rounded-xl border p-3 text-sm ${atual === p.id ? 'border-heat-400 bg-heat-50/60' : 'border-steel-200'}`}>
                <p className="mb-1 flex items-center gap-2 font-semibold text-steel-900">
                  <p.icone className="h-4 w-4" /> {p.nome}
                  {atual === p.id && <Badge tone="info">Este aparelho</Badge>}
                </p>
                <p className="text-slate-600">{p.passos}</p>
              </li>
            ))}
          </ul>
          {desteAparelho && (
            <button type="button" onClick={() => setTodos((v) => !v)} className="mt-3 inline-flex items-center gap-1 text-sm font-medium text-steel-700 hover:underline">
              <ChevronDown className={`h-4 w-4 transition-transform ${todos ? 'rotate-180' : ''}`} />
              {todos ? 'Mostrar só este aparelho' : 'Ver outros aparelhos (Android, iPhone, Windows, Linux)'}
            </button>
          )}
          {!link && !window.isSecureContext && (
            <p className="mt-3 text-xs text-slate-500">Para instalar no celular, abra o sistema pelo link da internet (https). Peça o link ao administrador.</p>
          )}
        </div>
      </div>
    </Card>
  );
}
