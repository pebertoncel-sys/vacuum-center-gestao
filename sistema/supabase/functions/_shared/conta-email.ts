// Gmail vinculado em Meu perfil: a senha de app fica no banco cifrada (AES-GCM) com uma chave própria deste computador.
import { admin } from './supabase.ts';

export type ContaEmail = { email: string; senha: string };

let chave: Promise<CryptoKey> | null = null;
function chaveLocal(): Promise<CryptoKey> {
  return chave ??= (async () => {
    // Chave secreta desta instalação (supabase/.env): não muda ao reiniciar e não vai para o GitHub nem para o backup do banco.
    let segredo = '';
    try { segredo = JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') ?? '{}').default ?? ''; } catch { /* formato antigo */ }
    segredo ||= Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
    const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(segredo), 'HKDF', false, ['deriveKey']);
    return crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: new TextEncoder().encode('vc-email-dos-convites') },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'],
    );
  })();
}
const b64 = (b: Uint8Array) => btoa(String.fromCharCode(...b));
const deB64 = (t: string) => Uint8Array.from(atob(t), (c) => c.charCodeAt(0));

/** Conta vinculada; 'ilegivel' quando a chave deste computador mudou (é só vincular de novo); null se não há. */
export async function lerConta(): Promise<ContaEmail | 'ilegivel' | null> {
  const { data } = await admin.from('email_conexao').select('email, segredo').maybeSingle();
  if (!data) return null;
  try {
    const [iv, cifra] = data.segredo.split('.').map(deB64);
    const aberto = await crypto.subtle.decrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(data.email) }, await chaveLocal(), cifra);
    return { email: data.email, senha: new TextDecoder().decode(aberto) };
  } catch { return 'ilegivel'; }
}

export async function guardarConta(conta: ContaEmail, quem: string): Promise<boolean> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cifra = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(conta.email) }, await chaveLocal(), new TextEncoder().encode(conta.senha));
  const { error } = await admin.from('email_conexao').upsert({
    id: true, email: conta.email, segredo: `${b64(iv)}.${b64(new Uint8Array(cifra))}`, vinculado_por: quem, vinculado_em: new Date().toISOString(),
  });
  if (error) console.error('Falha ao guardar a conta de e-mail', error.code);
  return !error;
}
