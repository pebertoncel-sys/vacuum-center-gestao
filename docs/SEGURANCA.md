# Segurança — decisões e referências (OWASP / NIST)

Este documento liga cada requisito de segurança ao ponto do código que o implementa. As referências (OWASP ASVS 4.0, OWASP Top 10 2021, NIST SP 800-63B) orientam o desenho; não constituem certificação.

## Controle de acesso (OWASP A01 — Broken Access Control)

| Controle | Onde |
|---|---|
| RLS habilitada em todas as 22 tabelas; sem política = acesso negado | `migrations/…08_rls.sql` |
| Autorização por permissão, não por papel “hard-coded” | `private.has_permission()` em `…02_identity_rbac.sql` |
| Apenas perfis `ACTIVE` têm permissões | `has_permission` filtra `status = 'ACTIVE'` |
| Funções de autorização fora do schema exposto (`private`) | `…01_base.sql` |
| RPCs `SECURITY DEFINER` com `search_path = ''` e checagem explícita | `…09_rpcs.sql` |
| Privilégios por coluna (impede alterar `status`, `role`, `current_stock`, `created_by`) | `grant update (…)` em `…08_rls.sql` |
| Respostas idênticas para “não existe” e “sem acesso” no portal | `order_progress` |
| Proteção contra auto-bloqueio e remoção do último admin | `admin_apply_user_change`, `guard_admin_permissions` |
| Frontend: menus/botões/rotas condicionados à permissão; código dos módulos carregado sob demanda | `lib/navigation.ts`, `auth/guards.tsx`, `App.tsx` |

## Autenticação e sessão (ASVS V2/V3, NIST 800-63B)

| Controle | Onde |
|---|---|
| Sem cadastro público (`enable_signup = false`) | `supabase/config.toml` |
| Senha mínima de 12 caracteres, letras e números, máx. 128; bloqueio de senhas óbvias; validação no servidor | `accept-invitation`, `config.toml`, `lib/validation.ts` |
| Access token de 15 min + rotação de refresh token | `config.toml` |
| Suspensão/arquivamento: ban no Auth (sem novo login/refresh) **e** RLS nega na hora | `admin-users` |
| Encerramento por inatividade configurável | `AuthProvider.tsx`, `security.session_idle_minutes` |
| Mensagens de login genéricas; recuperação não revela se o e-mail existe | `LoginPage.tsx`, `ForgotPasswordPage.tsx` |
| Rate limit de login, e-mails e verificação de tokens | `[auth.rate_limit]` em `config.toml` |

## Tokens de convite e recuperação

| Controle | Onde |
|---|---|
| Convite: 256 bits de `crypto.getRandomValues`, enviado em base64url, **armazenado só como SHA-256** | `_shared/tokens.ts`, `invitations.token_hash` |
| Uso único **atômico** (`UPDATE … WHERE status IN (…) AND expires_at > now() RETURNING`) | `claim_invitation` |
| Expiração configurável, revogação e reenvio (reenvio invalida o token anterior) | `create_invitation`, `revoke_invitation`, `rotate_invitation_token` |
| Compensação: se a criação do usuário falhar, o convite volta a valer; se o perfil falhar, o usuário é removido | `accept-invitation` |
| Senha validada **antes** de consumir o token | `accept-invitation` |
| Recuperação: `token_hash` do Supabase (uso único, 1 h), verificado **só no envio do formulário** (scanners de e-mail não consomem o link) | `ResetPasswordPage.tsx`, `templates/recovery.html` |
| Tokens removidos da barra de endereço assim que lidos; `Referrer-Policy: no-referrer` | páginas de auth, `index.html`, `vercel.json` |

## Auditoria (ASVS V7)

- Trigger por linha em 17 tabelas sensíveis grava ator, papel, data/hora, ação, recurso, valores antigos e novos (`audit_row_change`).
- Eventos semânticos (`user.approve`, `invite.create`, `settings.smtp_test`…) gravados pelas RPCs/Edge Functions com o ator real (`app.actor_id`).
- Campos secretos (`token_hash`, `key_hash`) são removidos do registro.
- A tabela é imutável: triggers bloqueiam `UPDATE`, `DELETE` e `TRUNCATE` (inclusive para `service_role`).

## Transporte, cabeçalhos e segredos

- HTTPS obrigatório em produção (o cliente recusa `VITE_SUPABASE_URL` sem `https://`); HSTS nas Edge Functions e no `vercel.json`.
- CSP restritiva, `X-Frame-Options: DENY`, `nosniff`, `Permissions-Policy`, `noindex` (`vercel.json`).
- CORS das Edge Functions restrito a `APP_ORIGINS`.
- `service_role` e `SMTP_PASSWORD` existem apenas como secrets das Edge Functions; o banco guarda somente dados não secretos do SMTP.
- Ingestão de dados de máquinas autenticada por chave de dispositivo (hash SHA-256 no banco), lote limitado a 100 leituras e corpo a 64 KB.

## Pendências recomendadas antes de produção

- Teste de intrusão / revisão externa das políticas RLS.
- Política formal de retenção da auditoria (LGPD) e backup.
- MFA (TOTP) para o papel admin — suportado pelo Supabase Auth, não habilitado por padrão.
- Monitoramento de falhas de login (`auth.audit_log_entries`) e alertas.
