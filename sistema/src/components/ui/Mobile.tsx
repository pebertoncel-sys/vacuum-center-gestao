import { useEffect, useRef, useState } from 'react';
import { Mail, MessageCircle, Phone, ScanLine, Share2, X } from 'lucide-react';
import { Button } from './Button';
import { useToast } from './Toast';

const digitos = (v: string) => v.replace(/\D/g, '');

/** Telefone, WhatsApp e e-mail com um toque (abre o discador, o WhatsApp ou o app de e-mail). */
export function ContactLinks({ phone, email, nome }: { phone?: string | null; email?: string | null; nome?: string }) {
  const tel = phone ? digitos(phone) : '';
  const wa = tel ? (tel.length <= 11 ? `55${tel}` : tel) : '';
  const btn = 'inline-flex h-9 w-9 items-center justify-center rounded-full border border-steel-200 text-steel-600 hover:bg-steel-50 active:bg-steel-100';
  if (!tel && !email) return null;
  return (
    <span className="inline-flex items-center gap-1.5">
      {tel && <a className={btn} href={`tel:+${wa}`} aria-label={`Ligar para ${nome ?? phone}`} title="Ligar"><Phone className="h-4 w-4" /></a>}
      {tel && <a className={btn} href={`https://wa.me/${wa}`} target="_blank" rel="noreferrer" aria-label={`WhatsApp de ${nome ?? phone}`} title="WhatsApp"><MessageCircle className="h-4 w-4" /></a>}
      {email && <a className={btn} href={`mailto:${email}`} aria-label={`E-mail para ${nome ?? email}`} title="E-mail"><Mail className="h-4 w-4" /></a>}
    </span>
  );
}

/** Compartilhar (WhatsApp, e-mail…) pelo menu do próprio celular; no computador, copia o texto. */
export function ShareButton({ title, text, url }: { title: string; text: string; url?: string }) {
  const toast = useToast();
  const link = url ?? window.location.href;
  return (
    <Button variant="secondary" icon={<Share2 className="h-4 w-4" aria-hidden />} onClick={async () => {
      try {
        if (navigator.share) { await navigator.share({ title, text, url: link }); return; }
        await navigator.clipboard.writeText(`${text}\n${link}`);
        toast.success('Resumo copiado. Cole onde quiser enviar.');
      } catch { /* cancelado pelo usuário */ }
    }}>Compartilhar</Button>
  );
}

interface Detector { detect: (src: CanvasImageSource) => Promise<{ rawValue: string }[]> }
declare global { interface Window { BarcodeDetector?: new (o?: { formats: string[] }) => Detector } }
/** Dá para ler código pela câmera dentro do site? Basta a câmera (https ou localhost).
 *  Com o leitor do navegador (Android/Chrome) lê QR e código de barras; sem ele (iPhone) lê QR pela biblioteca jsQR. */
export const podeLerCodigo = () => typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
const temLeitorNativo = () => typeof window !== 'undefined' && !!window.BarcodeDetector;

/** Lê QR code ou código de barras pela câmera e devolve o texto lido. */
export function ScanButton({ onRead, label = 'Ler código' }: { onRead: (valor: string) => void; label?: string }) {
  const [aberto, setAberto] = useState(false);
  if (!podeLerCodigo()) return null;
  return (
    <>
      <Button type="button" variant="secondary" icon={<ScanLine className="h-4 w-4" aria-hidden />} onClick={() => setAberto(true)}>{label}</Button>
      {aberto && <Leitor onClose={() => setAberto(false)} onRead={(v) => { setAberto(false); onRead(v); }} />}
    </>
  );
}

export function Leitor({ onClose, onRead }: { onClose: () => void; onRead: (v: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [erro, setErro] = useState<string | null>(null);
  const aoLer = useRef(onRead);
  aoLer.current = onRead;
  useEffect(() => {
    let parar = false, stream: MediaStream | null = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
        if (parar) return;
        const v = video.current!;
        v.srcObject = stream; await v.play();
        // Leitor do navegador quando existe; senão (iPhone) a biblioteca jsQR, carregada só agora.
        let ler: () => Promise<string | null>;
        if (temLeitorNativo()) {
          const det = new window.BarcodeDetector!({ formats: ['qr_code', 'ean_13', 'ean_8', 'code_128', 'code_39', 'upc_a', 'upc_e', 'itf', 'data_matrix'] });
          ler = async () => (await det.detect(v))[0]?.rawValue ?? null;
        } else {
          const jsQR = (await import('jsqr')).default;
          if (parar) return;
          const tela = document.createElement('canvas');
          const ctx = tela.getContext('2d', { willReadFrequently: true })!;
          ler = async () => {
            if (!v.videoWidth) return null;
            const escala = Math.min(1, 720 / Math.max(v.videoWidth, v.videoHeight)); // imagem menor = leitura mais rápida
            tela.width = Math.round(v.videoWidth * escala); tela.height = Math.round(v.videoHeight * escala);
            ctx.drawImage(v, 0, 0, tela.width, tela.height);
            const img = ctx.getImageData(0, 0, tela.width, tela.height);
            return jsQR(img.data, img.width, img.height, { inversionAttempts: 'dontInvert' })?.data ?? null;
          };
        }
        const loop = async () => {
          if (parar) return;
          try {
            const valor = await ler();
            if (valor) { navigator.vibrate?.(60); aoLer.current(valor.trim()); return; }
          } catch { /* quadro ainda sem imagem */ }
          setTimeout(loop, 180);
        };
        void loop();
      } catch {
        setErro('Não foi possível abrir a câmera. Permita o acesso à câmera para este site nas configurações do navegador.');
      }
    })();
    return () => { parar = true; stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-black" role="dialog" aria-modal="true" aria-label="Ler código pela câmera">
      <div className="flex items-center justify-between px-4 text-white" style={{ paddingTop: 'max(12px, env(safe-area-inset-top))' }}>
        <span className="py-3 text-sm font-medium">{temLeitorNativo() ? 'Aponte para o QR code ou código de barras' : 'Aponte para o QR code'}</span>
        <button type="button" onClick={onClose} className="rounded-full p-2" aria-label="Fechar câmera"><X className="h-6 w-6" /></button>
      </div>
      <div className="relative flex-1">
        <video ref={video} className="absolute inset-0 h-full w-full object-cover" playsInline muted />
        <div className="pointer-events-none absolute left-1/2 top-1/2 h-60 w-60 -translate-x-1/2 -translate-y-1/2 rounded-3xl border-4 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,.45)]" />
        {erro && <p className="absolute inset-x-4 bottom-10 rounded-xl bg-white p-4 text-sm text-steel-900">{erro}</p>}
      </div>
    </div>
  );
}
