// POST /functions/v1/accept-invitation   (público: verify_jwt = false)
//   { action: "peek",   token }             -> dados para pré-preencher o formulário
//   { action: "accept", token, password }    -> cria a conta (uso único)
//
// Respostas de erro são genéricas para não revelar se um token existiu.

import { HttpError, fromDbError, handler, json, requireString } from '../_shared/http.ts';
import { admin, getSetting } from '../_shared/supabase.ts';
import { TOKEN_RE, sha256Hex } from '../_shared/tokens.ts';

const INVALID = 'Link de convite inválido, expirado ou já utilizado. Solicite um novo convite à administração.';

// Lista curta de senhas comuns (NIST SP 800-63B recomenda bloquear senhas conhecidas)
const COMMON = ['123456789012', 'senha1234567', 'password1234', 'vacuumcenter', 'qwertyuiop12', 'admin1234567'];

async function validatePassword(password: string, email: string) {
  const min = await getSetting<number>('security.password_min_length', 12);
  if (password.length < min) throw new HttpError(422, `A senha deve ter pelo menos ${min} caracteres.`);
  if (password.length > 128) throw new HttpError(422, 'A senha deve ter no máximo 128 caracteres.');
  const lower = password.toLowerCase();
  if (COMMON.some((c) => lower.includes(c))) throw new HttpError(422, 'Escolha uma senha menos previsível.');
  if (lower.includes(email.split('@')[0].toLowerCase())) {
    throw new HttpError(422, 'A senha não pode conter seu nome de usuário do e-mail.');
  }
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    throw new HttpError(422, 'Use letras e números na senha.');
  }
}

Deno.serve(
  handler(async (req, body) => {
    const token = requireString(body, 'token');
    if (!TOKEN_RE.test(token)) throw new HttpError(404, INVALID);
    const tokenHash = await sha256Hex(token);

    if (body.action === 'peek') {
      const { data, error } = await admin.rpc('peek_invitation', { p_token_hash: tokenHash });
      if (error) throw fromDbError(error);
      if (!data?.length) throw new HttpError(404, INVALID);
      return json(req, 200, data[0]);
    }

    if (body.action !== 'accept') throw new HttpError(400, 'Ação desconhecida');

    const password = requireString(body, 'password', { min: 1, max: 128 });

    // Valida senha ANTES de consumir o token
    const { data: peek } = await admin.rpc('peek_invitation', { p_token_hash: tokenHash });
    if (!peek?.length) throw new HttpError(404, INVALID);
    await validatePassword(password, peek[0].email);

    // 1) Reivindica atomicamente (uso único)
    const { data: inv, error: claimError } = await admin.rpc('claim_invitation', { p_token_hash: tokenHash });
    if (claimError) throw fromDbError(claimError);
    if (!inv?.id) throw new HttpError(410, INVALID);

    // 2) Cria o usuário no Supabase Auth (e-mail já comprovado pelo link)
    const { data: created, error: createError } = await admin.auth.admin.createUser({
      email: inv.email,
      password,
      email_confirm: true,
      user_metadata: { full_name: inv.full_name },
    });
    if (createError || !created.user) {
      await admin.rpc('release_invitation', { p_invitation_id: inv.id });
      const msg = createError?.message?.toLowerCase() ?? '';
      if (msg.includes('already') || msg.includes('registered')) {
        throw new HttpError(409, 'Já existe uma conta com este e-mail. Use “Esqueci minha senha” na tela de login.');
      }
      if (msg.includes('password')) throw new HttpError(422, 'A senha não atende à política de segurança.');
      console.error('createUser', createError);
      throw new HttpError(500, 'Não foi possível criar a conta. Tente novamente.');
    }

    // 3) Cria o perfil (PENDING se a aprovação manual estiver ativa)
    const { data: profile, error: finalizeError } = await admin.rpc('finalize_invitation', {
      p_invitation_id: inv.id,
      p_user_id: created.user.id,
    });
    if (finalizeError) {
      // Remove o usuário recém-criado para não deixar conta órfã
      await admin.auth.admin.deleteUser(created.user.id);
      await admin.rpc('release_invitation', { p_invitation_id: inv.id });
      throw fromDbError(finalizeError);
    }

    return json(req, 201, {
      status: profile.status,
      message:
        profile.status === 'PENDING'
          ? 'Cadastro recebido! Sua conta será liberada após aprovação da administração.'
          : 'Cadastro concluído! Você já pode entrar no sistema.',
    });
  }),
);
