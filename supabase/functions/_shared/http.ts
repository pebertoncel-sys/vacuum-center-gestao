// Utilitários HTTP compartilhados pelas Edge Functions.

const allowedOrigins = (Deno.env.get('APP_ORIGINS') ?? 'http://localhost:5173')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

export function corsHeaders(req: Request): HeadersInit {
  const origin = req.headers.get('origin') ?? '';
  const allow = allowedOrigins.includes(origin) ? origin : allowedOrigins[0];
  return {
    'Access-Control-Allow-Origin': allow,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-device-key',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

const securityHeaders: HeadersInit = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=63072000; includeSubDomains',
};

export function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...securityHeaders, ...corsHeaders(req) },
  });
}

export class HttpError extends Error {
  constructor(public status: number, message: string, public code?: string) {
    super(message);
  }
}

/** Converte erros do PostgREST/Postgres em respostas amigáveis em pt-BR. */
export function fromDbError(err: { code?: string; message?: string } | null): HttpError {
  const code = err?.code ?? '';
  const message = err?.message ?? 'Erro inesperado';
  switch (code) {
    case '42501':
      return new HttpError(403, 'Você não tem permissão para esta ação.', code);
    case 'P0002':
      return new HttpError(404, message, code);
    case '23505':
      return new HttpError(409, message.includes('duplicate') ? 'Registro já existe.' : message, code);
    case 'P0001':
    case '22023':
    case '23514':
      return new HttpError(422, message, code);
    default:
      console.error('Erro de banco não mapeado', code, message);
      return new HttpError(500, 'Não foi possível concluir a operação. Tente novamente.', code);
  }
}

/** Envolve o handler com CORS, método POST, parse de JSON e tratamento de erros. */
export function handler(fn: (req: Request, body: Record<string, unknown>) => Promise<Response>) {
  return async (req: Request): Promise<Response> => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders(req) });
    if (req.method !== 'POST') return json(req, 405, { error: 'Método não permitido' });

    try {
      const text = await req.text();
      if (text.length > 64 * 1024) throw new HttpError(413, 'Requisição muito grande');
      let body: Record<string, unknown> = {};
      if (text) {
        try {
          body = JSON.parse(text);
        } catch {
          throw new HttpError(400, 'JSON inválido');
        }
      }
      return await fn(req, body);
    } catch (e) {
      if (e instanceof HttpError) return json(req, e.status, { error: e.message, code: e.code });
      console.error(e);
      return json(req, 500, { error: 'Erro interno. Tente novamente mais tarde.' });
    }
  };
}

export function requireString(body: Record<string, unknown>, key: string, opts: { min?: number; max?: number } = {}): string {
  const v = body[key];
  if (typeof v !== 'string') throw new HttpError(400, `Campo obrigatório: ${key}`);
  const t = v.trim();
  if (t.length < (opts.min ?? 1) || t.length > (opts.max ?? 500)) {
    throw new HttpError(400, `Campo inválido: ${key}`);
  }
  return t;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
