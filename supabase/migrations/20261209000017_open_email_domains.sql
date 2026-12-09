-- Aceita e-mails de qualquer provedor (Gmail, Outlook, Hotmail, Yahoo, domínio próprio...).
-- Lista vazia = sem restrição de domínio; o administrador pode voltar a restringir na tela.
update public.system_settings
   set value = '[]'::jsonb,
       description = 'Domínios de e-mail aceitos para convites internos (vazio = qualquer domínio)'
 where key = 'security.allowed_email_domains';

-- Links dos e-mails (convites) apontam para o sistema local.
update public.system_settings
   set value = '"http://localhost:5173"'::jsonb
 where key = 'app.public_url' and value = '"https://gestao.vacuumcenter.com.br"'::jsonb;
