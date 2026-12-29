import { createClient, type SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { HttpError } from './http.ts';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SERVICE_ROLE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

/** Cliente com privilégios de serviço. NUNCA expor ao navegador. */
export const admin: SupabaseClient = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false },
});

/** Cliente que age como o usuário da requisição (RLS aplicada). */
export function userClient(req: Request): SupabaseClient {
  const authorization = req.headers.get('Authorization') ?? '';
  return createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export type Access = {
  profile: { id: string; email: string; full_name: string; role: string; status: string };
  permissions: string[];
};

/**
 * Valida o JWT e confirma, NO BANCO, que o usuário está ACTIVE e possui a
 * permissão exigida. Usa a mesma função (get_my_access) que alimenta o
 * frontend, garantindo uma única fonte de verdade para o RBAC.
 */
export async function requirePermission(req: Request, permission: string): Promise<Access> {
  const authorization = req.headers.get('Authorization');
  if (!authorization?.startsWith('Bearer ')) throw new HttpError(401, 'Sessão ausente');

  const client = userClient(req);
  const { data: userData, error: userError } = await client.auth.getUser(authorization.slice(7));
  if (userError || !userData.user) throw new HttpError(401, 'Sessão inválida ou expirada');

  const { data, error } = await client.rpc('get_my_access');
  if (error || !data) throw new HttpError(403, 'Perfil não encontrado');

  const access = data as Access;
  if (access.profile.status !== 'ACTIVE' || !access.permissions.includes(permission)) {
    throw new HttpError(403, 'Você não tem permissão para esta ação.');
  }
  return access;
}

/** O pedido veio com a chave de serviço deste banco? Quem confere é o próprio serviço de login (só ela abre a área de administração). */
export async function ehServico(req: Request): Promise<boolean> {
  const authorization = req.headers.get('Authorization') ?? '';
  if (!authorization.startsWith('Bearer ')) return false;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/admin/users?per_page=1`, { headers: { Authorization: authorization, apikey: ANON_KEY } }).catch(() => null);
  await r?.body?.cancel();
  return r?.ok === true;
}

export async function getSetting<T>(key: string, fallback: T): Promise<T> {
  const { data } = await admin.from('system_settings').select('value').eq('key', key).maybeSingle();
  return (data?.value as T) ?? fallback;
}

export async function audit(
  actorId: string | null,
  action: string,
  resourceType: string,
  resourceId: string | null,
  metadata: Record<string, unknown> = {},
) {
  // Registro direto com service_role (a tabela é append-only)
  const { data: actor } = actorId
    ? await admin.from('profiles').select('email, role').eq('id', actorId).maybeSingle()
    : { data: null };
  const { error } = await admin.from('audit_logs').insert({
    actor_id: actorId,
    actor_email: actor?.email ?? null,
    actor_role: actor?.role ?? null,
    action,
    resource_type: resourceType,
    resource_id: resourceId,
    metadata,
    source: 'edge',
  });
  if (error) console.error('Falha ao gravar auditoria', error);
}
