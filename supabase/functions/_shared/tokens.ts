// Tokens de uso único: 256 bits aleatórios, enviados em base64url no e-mail.
// O banco armazena apenas o SHA-256 (hex) — um vazamento da tabela não
// permite reconstruir links válidos.

export function generateToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;
