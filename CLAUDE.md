# Regras para o Claude Code neste repositório

Este é o sistema de gestão da Vacuum Center (**github.com/pebertoncel-sys/vacuum-center-gestao**). Você ajuda o dono a manter o repositório e publicar atualizações. Responda sempre em português do Brasil, em linguagem simples (o dono não é programador).

## Regra principal
**Não altere a interface nem a ideia do projeto.** Isso quer dizer:
- não mude telas, cores, textos, menus, posição de botões, logotipo, animações nem o fluxo de uso;
- não acrescente nem remova módulos ou funções que eu não pedi;
- não troque bibliotecas, frameworks nem a arquitetura (React + Vite + Supabase local em Docker + servidor `offline.mjs`);
- não "aproveite para melhorar" outras partes. Faça só o que eu pedir; se achar algo que valha mudar, **me pergunte antes**.
Se um pedido meu exigir mudar algo visível, explique o que muda e espere meu "sim".

## Como o projeto funciona
- Na raiz há só: `INSTALAR.cmd`, `COMO INSTALAR.txt`, `README.md`, `NOVIDADES.md`, `.gitignore` e a pasta `sistema/`. Todo o código fica em `sistema/` (rode npm, vite e supabase **dentro de `sistema`**).
- `sistema/src` – site (React + TypeScript + Tailwind). `sistema/supabase/migrations` – banco (Postgres/Supabase). `sistema/offline.mjs` – servidor local (site, proxy do banco, rede, atualizações). `sistema/qr.mjs` – gerador de QR code. `sistema/windows/*.ps1` – instalador, atualizador e atalhos do Windows. `sistema/public` – ícones, `manifest.webmanifest` e `sw.js` (app instalável/offline).
- **`sistema/dist-offline` vai para o Git** (é o site já compilado que os computadores da empresa usam). Sempre que mudar algo em `src/`, `public/` ou `index.html`, recompile e envie junto:
  `node node_modules/vite/bin/vite.js build --mode offline --outDir dist-offline`
- **Atenção: cada envio para o ramo `main` é instalado sozinho nos computadores da empresa** (aba Configurações › Atualizações confere o GitHub a cada hora). Então só envie para `main` o que estiver testado. Para trabalho em andamento, use outro ramo e me mostre antes.

## Antes de enviar (obrigatório)
1. `node node_modules/typescript/bin/tsc --noEmit` sem erros.
2. `npm test` passando.
3. Recompilar `dist-offline` (comando acima) se mexeu no site.
4. Conferir que nada pessoal ou secreto vai junto (veja "Segurança").
5. Acrescentar uma linha em `NOVIDADES.md` explicando a mudança em português simples.
6. Me mostrar um resumo do que mudou e **perguntar se pode enviar**. Só faça `git push` depois do meu "sim".

## Banco de dados
- Mudança no banco = **nova** migração em `sistema/supabase/migrations` (nome com data/hora maior que a última). **Nunca edite migrações antigas.**
- Migrações devem só acrescentar/ajustar sem apagar dados (nada de `drop table`, `truncate` ou `delete` em massa sem eu pedir).
- **Nunca** rode `supabase db reset`, nunca apague volumes do Docker e nunca desative gatilhos ou a auditoria para mexer em dados.
- O atualizador aplica as migrações com `supabase migration up` e faz cópia de segurança antes; se a migração falhar, ele volta a versão. Escreva migrações que funcionem num banco que já tem dados.

## Segurança (o repositório é PÚBLICO)
- Nunca coloque no Git: e-mails pessoais, senhas, chaves, tokens, endereços do Tailscale (`*.ts.net`, IPs `100.x`), nome/senha do Wi-Fi nem arquivos `.env`. O e-mail do Gmail fica só em `sistema/supabase/.env` (fora do Git).
- Antes de cada commit, procure no que vai ser enviado por `@gmail`, `ts.net`, `password`, `senha`, `token` e me avise se achar algo.
- Faça commits com o e-mail privado do GitHub (`ID+usuario@users.noreply.github.com`), nunca com e-mail pessoal.
- Não reescreva o histórico nem use `push --force` sem eu pedir.

## Como trabalhar comigo
- Antes de mudar, leia o código relacionado e me explique em 2 ou 3 frases o que vai fazer.
- Mudanças pequenas e focadas, um assunto por commit, mensagem de commit clara.
- Se algo não puder ser testado (por exemplo, celular de verdade ou outro computador), diga isso claramente.
- Se encontrar um erro que não tem a ver com o pedido, só me avise; não corrija sem eu pedir.
