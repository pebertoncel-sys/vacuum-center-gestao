// POST /functions/v1/smtp-test  (exige settings.manage)
// Envia um e-mail de teste para o próprio administrador.

import { handler, json } from '../_shared/http.ts';
import { audit, requirePermission } from '../_shared/supabase.ts';
import { sendMail } from '../_shared/mail.ts';

Deno.serve(
  handler(async (req) => {
    const access = await requirePermission(req, 'settings.manage');
    const result = await sendMail(
      access.profile.email,
      'Teste de SMTP — Vacuum Center Gestão Industrial',
      '<p>Este é um e-mail de teste. A configuração SMTP está funcionando.</p>',
      'Este é um e-mail de teste. A configuração SMTP está funcionando.',
    );
    await audit(access.profile.id, 'settings.smtp_test', 'system_settings', 'smtp', { ok: result.ok });
    return json(req, result.ok ? 200 : 502, {
      message: result.ok ? `E-mail de teste enviado para ${access.profile.email}.` : `Falha: ${result.ok ? '' : result.error}`,
    });
  }),
);
