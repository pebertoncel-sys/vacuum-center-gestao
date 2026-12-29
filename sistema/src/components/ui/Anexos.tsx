import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Camera, ExternalLink, FileText, Link2, Paperclip, Plus, X } from 'lucide-react';
import { noEndereco } from '@/lib/reserva';
import { supabase } from '@/lib/supabase';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Form';
import { useToast } from '@/components/ui/Toast';

/** Anexos de tarefas, relatórios e mensagens: arquivos, documentos, fotos e links. */
export type NovoAnexo = { tipo: 'arquivo'; file: File } | { tipo: 'link'; url: string; nome: string };

export interface AnexoSalvo {
  id: string;
  kind?: 'file' | 'link';
  path?: string | null;
  url?: string | null;
  name: string;
  mime?: string | null;
  size?: number | null;
  by?: string;
}

export const MAX_ARQUIVO = 25 * 1024 * 1024;
const LINK_OK = /^https?:\/\/\S+$/i;

export function tamanho(b: number | null | undefined) {
  if (!b) return '';
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

/** Normaliza o que a pessoa digitou ("www.site.com" vira "https://www.site.com"). */
export function normalizarLink(t: string) {
  const v = t.trim();
  if (!v) return '';
  return /^https?:\/\//i.test(v) ? v : `https://${v}`;
}

/** Envia um arquivo ao Storage (pasta = id do dono) e devolve o caminho, ou null se falhar. */
export async function subirArquivo(bucket: string, pasta: string, f: File) {
  const limpo = f.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w.-]+/g, '_').slice(-120) || 'arquivo';
  const path = `${pasta}/${crypto.randomUUID()}-${limpo}`;
  const up = await supabase.storage.from(bucket).upload(path, f, { contentType: f.type || undefined, upsert: false });
  return up.error ? null : path;
}

/** Escolha de arquivos, foto pela câmera e links. */
export function SeletorAnexos({ value, onChange, compacto = false }: { value: NovoAnexo[]; onChange: (v: NovoAnexo[]) => void; compacto?: boolean }) {
  const toast = useToast();
  const [abrirLink, setAbrirLink] = useState(false);
  const [url, setUrl] = useState('');
  const [nome, setNome] = useState('');
  const addArquivos = (lista: FileList | null) => {
    const novos = Array.from(lista ?? []);
    const grandes = novos.filter((f) => f.size > MAX_ARQUIVO);
    if (grandes.length) toast.error(`Arquivo acima de 25 MB não é aceito: ${grandes.map((f) => f.name).join(', ')}`);
    onChange([...value, ...novos.filter((f) => f.size <= MAX_ARQUIVO).map((file) => ({ tipo: 'arquivo' as const, file }))]);
  };
  const addLink = () => {
    const u = normalizarLink(url);
    if (!LINK_OK.test(u)) { toast.error('Link inválido. Ex.: https://site.com/arquivo'); return; }
    onChange([...value, { tipo: 'link', url: u, nome: nome.trim() }]);
    setUrl(''); setNome(''); setAbrirLink(false);
  };
  const botao = 'inline-flex cursor-pointer items-center gap-2 rounded-lg border border-steel-300 bg-white px-3 py-2 text-sm font-medium text-steel-700 hover:bg-steel-50';

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        <label className={botao} title="Arquivos e documentos (PDF, Word, Excel, imagens, vídeos, ZIP…)">
          <Paperclip className="h-4 w-4" aria-hidden /> {compacto ? <span className="sr-only">Anexar arquivo</span> : 'Arquivos e documentos'}
          <input type="file" multiple className="sr-only" aria-label="Anexar arquivos" onChange={(e) => { addArquivos(e.target.files); e.target.value = ''; }} />
        </label>
        <label className={botao} title="Tirar foto">
          <Camera className="h-4 w-4" aria-hidden /> {compacto ? <span className="sr-only">Tirar foto</span> : 'Tirar foto'}
          <input type="file" accept="image/*" capture="environment" className="sr-only" aria-label="Tirar foto" onChange={(e) => { addArquivos(e.target.files); e.target.value = ''; }} />
        </label>
        <button type="button" className={botao} title="Adicionar link" onClick={() => setAbrirLink((v) => !v)}>
          <Link2 className="h-4 w-4" aria-hidden /> {compacto ? <span className="sr-only">Adicionar link</span> : 'Link'}
        </button>
      </div>
      {abrirLink && (
        <div className="mt-2 flex flex-col gap-2 rounded-lg border border-steel-200 p-2 sm:flex-row">
          <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…" aria-label="Endereço do link" inputMode="url"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } }} />
          <Input value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Nome (opcional)" aria-label="Nome do link" className="sm:max-w-[12rem]"
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addLink(); } }} />
          <Button size="sm" icon={<Plus className="h-4 w-4" />} onClick={addLink}>Adicionar</Button>
        </div>
      )}
      {value.length > 0 && (
        <ul className="mt-2 space-y-1">
          {value.map((a, i) => (
            <li key={i} className="flex items-center gap-2 rounded bg-steel-50 px-2 py-1 text-sm">
              {a.tipo === 'link' ? <Link2 className="h-3.5 w-3.5 shrink-0 text-steel-500" /> : <FileText className="h-3.5 w-3.5 shrink-0 text-steel-500" />}
              <span className="min-w-0 flex-1 truncate">{a.tipo === 'link' ? (a.nome || a.url) : a.file.name}</span>
              <span className="text-xs text-steel-500">{a.tipo === 'arquivo' ? tamanho(a.file.size) : 'link'}</span>
              <button type="button" aria-label="Remover anexo" className="p-1 text-steel-500 hover:text-red-600" onClick={() => onChange(value.filter((_, j) => j !== i))}>
                <X className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {!compacto && <p className="mt-1 text-xs text-steel-500">Arquivos de qualquer tipo (fotos, PDF, Word, Excel, vídeos, ZIP…) até 25 MB cada, ou links.</p>}
    </div>
  );
}

/** Mostra anexos salvos: miniatura das fotos, arquivos para baixar e links. */
export function ListaAnexos({ bucket, itens, claro = false }: { bucket: string; itens: AnexoSalvo[]; claro?: boolean }) {
  const paths = itens.filter((a) => a.path && (a.kind ?? 'file') === 'file').map((a) => a.path as string);
  const urls = useQuery({
    queryKey: ['anexos-urls', bucket, paths.join('|')],
    enabled: paths.length > 0,
    staleTime: 30 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from(bucket).createSignedUrls(paths, 3600);
      if (error) throw error;
      return new Map((data ?? []).map((d) => [d.path ?? '', d.signedUrl && noEndereco(d.signedUrl)]));
    },
  });
  if (!itens.length) return null;
  const caixa = claro ? 'border-white/30 bg-white/10 hover:bg-white/20 text-white' : 'border-steel-200 bg-white hover:bg-steel-50';
  return (
    <ul className="mt-2 flex flex-wrap gap-2">
      {itens.map((a) => {
        if ((a.kind ?? 'file') === 'link' && a.url) {
          let host = a.url;
          try { host = new URL(a.url).host; } catch { /* mantém */ }
          return (
            <li key={a.id}>
              <a href={a.url} target="_blank" rel="noopener noreferrer nofollow" title={a.url}
                className={`flex max-w-[16rem] items-center gap-2 rounded-lg border p-2 pr-3 text-sm ${caixa}`}>
                <ExternalLink className="h-4 w-4 shrink-0" />
                <span className="min-w-0">
                  <span className="block truncate font-medium">{a.name}</span>
                  <span className={`block truncate text-xs ${claro ? 'text-white/70' : 'text-steel-500'}`}>{host}{a.by ? ` · ${a.by}` : ''}</span>
                </span>
              </a>
            </li>
          );
        }
        const url = a.path ? urls.data?.get(a.path) : undefined;
        const imagem = a.mime?.startsWith('image/');
        return (
          <li key={a.id}>
            <a href={url} target="_blank" rel="noopener noreferrer" title={a.name} download={imagem ? undefined : a.name}
              className={`flex items-center gap-2 rounded-lg border p-1.5 pr-3 text-sm ${caixa}`}>
              {imagem && url
                ? <img src={url} alt={a.name} className="h-12 w-12 rounded object-cover" />
                : <span className={`flex h-12 w-12 items-center justify-center rounded ${claro ? 'bg-white/20' : 'bg-steel-100'}`}><FileText className="h-5 w-5" /></span>}
              <span className="max-w-[10rem]">
                <span className="block truncate font-medium">{a.name}</span>
                <span className={`block text-xs ${claro ? 'text-white/70' : 'text-steel-500'}`}>{[tamanho(a.size), a.by].filter(Boolean).join(' · ')}</span>
              </span>
            </a>
          </li>
        );
      })}
    </ul>
  );
}
