// Web NFC (Chrome no Android): tipos e ajudas usados para gravar e para ler as etiquetas do ponto.

// Web NFC (Chrome no Android). O TypeScript ainda não traz esses tipos.
export interface RegistroNfc { recordType: string; mediaType?: string; encoding?: string; data?: DataView }
export interface LeituraNfc { serialNumber?: string; message?: { records: RegistroNfc[] } }
export interface LeitorNfc {
  scan: (opts?: { signal?: AbortSignal }) => Promise<void>;
  write: (msg: { records: { recordType: string; data: string | BufferSource; lang?: string }[] }, opts?: { overwrite?: boolean; signal?: AbortSignal }) => Promise<void>;
  makeReadOnly?: (opts?: { signal?: AbortSignal }) => Promise<void>;
  onreading: ((ev: LeituraNfc) => void) | null;
  onreadingerror: ((ev: Event) => void) | null;
}
declare global { interface Window { NDEFReader?: new () => LeitorNfc } }
/** Tipo gravado hoje: "desconhecido", com 48 bytes cifrados. Fora do ponto ninguém sabe de quem é nem o que faz. */
export const TIPO_CIFRADO = 'unknown';
const TAMANHO_CIFRADO = 48;
/** Tipo das etiquetas antigas (código aberto): ainda são lidas até serem regravadas. */
export const TIPO_REGISTRO_PONTO = 'vacuumcenter.com.br:ponto';

/** Conteúdo cifrado da etiqueta (em base64), ou null. Quem abre é só o banco. */
export function dadosCifrados(registros: RegistroNfc[] | null | undefined): string | null {
  const r = registros?.length === 1 ? registros[0] : null;
  if (r?.recordType !== TIPO_CIFRADO || r.data?.byteLength !== TAMANHO_CIFRADO) return null;
  return btoa(String.fromCharCode(...new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength)));
}
export const bytesDaEtiqueta = (dados: string) => Uint8Array.from(atob(dados), (c) => c.charCodeAt(0));

export const podeGravarNfc = () => typeof window !== 'undefined' && typeof window.NDEFReader === 'function';

/** Transforma um registro NFC em texto para mostrar. */
export function lerRegistro(r: RegistroNfc): { tipo: string; texto: string } {
  const decodificar = (enc?: string) => {
    try { return r.data ? new TextDecoder(enc || 'utf-8').decode(r.data) : ''; } catch { return ''; }
  };
  switch (r.recordType) {
    case 'empty': return { tipo: 'Vazio', texto: '(sem conteúdo)' };
    case 'url': case 'absolute-url': return { tipo: 'Link', texto: decodificar() };
    case 'text': return { tipo: 'Texto', texto: decodificar(r.encoding) };
    case 'mime': return { tipo: `Arquivo (${r.mediaType ?? 'desconhecido'})`, texto: `${r.data?.byteLength ?? 0} bytes` };
    case 'smart-poster': return { tipo: 'Cartaz inteligente', texto: 'link com título' };
    case TIPO_CIFRADO: return { tipo: 'Dados sem identificação', texto: `${r.data?.byteLength ?? 0} bytes` };
    case TIPO_REGISTRO_PONTO: return { tipo: 'Ponto Vacuum Center', texto: decodificar() };
    default: return { tipo: r.recordType || 'Desconhecido', texto: r.data ? `${r.data.byteLength} bytes` : '' };
  }
}

/** Mensagem simples para os erros do NFC (com o nome técnico entre parênteses). */
export const motivoErro = (e: unknown) => {
  const n = (e as Error)?.name;
  const m = (e as Error)?.message;
  const base = n === 'NotAllowedError' ? 'O celular não deixou usar o NFC. Toque em Permitir quando o Chrome perguntar e veja se o NFC está ligado nas configurações do celular.'
    : n === 'NotSupportedError' ? 'Este celular não tem NFC, ele está desligado, ou esta etiqueta não é compatível.'
    : n === 'NotReadableError' ? 'O NFC do celular está ocupado. Feche outros apps que usam NFC e tente de novo.'
    : n === 'NetworkError' ? 'A etiqueta se afastou antes de terminar. Encoste de novo e segure parado até confirmar.'
    : 'Não deu para usar a etiqueta. Encoste de novo e segure parado até confirmar.';
  return `${base}${n ? ` (${n}${m ? `: ${m}` : ''})` : ''}`;
};

/** Todo o texto gravado numa leitura (para achar o código do ponto). */
export const textoDaLeitura = (ev: LeituraNfc) => (ev.message?.records ?? []).map((r) => lerRegistro(r).texto).join(' ');
