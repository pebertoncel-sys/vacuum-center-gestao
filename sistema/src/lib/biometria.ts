/**
 * Biometria já cadastrada no aparelho (digital ou rosto), pelo próprio sistema do celular.
 * O app nunca vê a digital nem o rosto: recebe só "é a pessoa" ou "não é". Funciona sem internet,
 * mas o navegador só libera em endereço seguro (https); pelo Wi-Fi do hotspot (http) fica o PIN.
 */
const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)));
const bytes = (t: string) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));
const aleatorio = () => crypto.getRandomValues(new Uint8Array(32));

/** O leitor do aparelho está aberto agora? (ele pode cobrir o app, e isso não é "sair" dele) */
let abertas = 0;
export const biometriaAberta = () => abertas > 0;
export const FIM_BIOMETRIA = 'vc-biometria-fim';
let cancelar: AbortController | null = null;
/** Fecha o leitor pendente (a pessoa abriu com o PIN): sem isso o app acharia que ele ainda está na tela. */
export const cancelarBiometria = () => cancelar?.abort();
async function comLeitor<T>(f: (signal: AbortSignal) => Promise<T>): Promise<T> {
  abertas++;
  const meu = cancelar = new AbortController();
  try { return await f(meu.signal); } finally { abertas--; if (cancelar === meu) cancelar = null; window.dispatchEvent(new Event(FIM_BIOMETRIA)); }
}

/** Dá para usar a biometria aqui? 'endereco': aberto sem https; 'aparelho': sem leitor ou nada cadastrado nele. */
export type SituacaoBiometria = 'ok' | 'endereco' | 'aparelho';
export async function situacaoBiometria(): Promise<SituacaoBiometria> {
  if (!window.isSecureContext) return 'endereco';
  try {
    return window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable() ? 'ok' : 'aparelho';
  } catch { return 'aparelho'; }
}

/** Pede a biometria uma vez e devolve o identificador a guardar com a conta. */
export async function cadastrarBiometria(pessoa: { email: string; nome: string | null }): Promise<string> {
  const c = await comLeitor((signal) => navigator.credentials.create({
    signal,
    publicKey: {
      challenge: aleatorio(), timeout: 60_000, attestation: 'none',
      rp: { name: 'Vacuum Center' },
      user: { id: aleatorio(), name: pessoa.email, displayName: pessoa.nome ?? pessoa.email },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      // Só o leitor do próprio aparelho; "discouraged" evita salvar na conta Google/Apple.
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
    },
  })) as PublicKeyCredential | null;
  if (!c) throw new Error('Biometria não cadastrada.');
  return b64(c.rawId);
}

/** O aparelho confirmou que é a pessoa? (false também quando ela cancela) */
export async function conferirBiometria(id: string): Promise<boolean> {
  try {
    const c = await comLeitor((signal) => navigator.credentials.get({
      signal,
      publicKey: { challenge: aleatorio(), timeout: 60_000, userVerification: 'required', allowCredentials: [{ type: 'public-key', id: bytes(id), transports: ['internal'] }] },
    })) as PublicKeyCredential | null;
    if (!c || b64(c.rawId) !== id) return false;
    // Byte 32: o bit 0x04 diz que o aparelho conferiu a pessoa, e não só um toque.
    const dados = new Uint8Array((c.response as AuthenticatorAssertionResponse).authenticatorData);
    return (dados[32] & 0x04) !== 0;
  } catch { return false; }
}
