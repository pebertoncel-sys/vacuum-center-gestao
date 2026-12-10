# Diário de testes — Etapa 1 (setores, chefe do setor, TI e Administração)

Este arquivo registra cada passo do teste, na ordem em que foi feito, para que
o mesmo teste possa ser repetido em outro computador.

Documento da ideia: `docs/superpowers/specs/2026-12-10-setores-ti-administracao-design.md`
Passo a passo do trabalho: `docs/superpowers/plans/2026-12-10-setores-ti-administracao.md`

## Passo 0 — Antes de mudar qualquer coisa (2026-12-10)

Ambiente: computador de testes na nuvem (Linux), Docker, Node, Supabase CLI do
próprio projeto (`npx supabase`). **Nada aqui toca a aplicação da empresa.**

| # | O que foi feito | Comando (dentro de `sistema/`) | Resultado |
|---|---|---|---|
| 0.1 | Instalar dependências | `npm ci` | OK |
| 0.2 | Verificar tipos | `node node_modules/typescript/bin/tsc --noEmit` | OK, sem erros |
| 0.3 | Testes do site | `npm test` | 3 arquivos, 20 testes passando |
| 0.4 | Subir o banco local | `npx supabase start -x studio,imgproxy,vector,logflare,mailpit,realtime,storage-api,postgres-meta,supavisor` | OK, as 18 migrações atuais aplicadas + dados de exemplo (`seed.sql`) |
| 0.5 | Testes do banco (permissões) | `psql "$DB" -v ON_ERROR_STOP=1 -f supabase/tests/rls_smoke.sql` | 11 casos OK |
| 0.6 | Testes do banco (módulos) | `psql "$DB" -v ON_ERROR_STOP=1 -f supabase/tests/modules_smoke.sql` | 7 casos OK |
| 0.7 | Usuários de teste com senha | API de administração do Auth local + `insert into public.profiles` | 5 usuários: TI (`admin`), estoque, produção, vendas, manutenção |
| 0.8 | Foto da matriz de permissões | `select role, permission from public.role_permissions` | 62 linhas guardadas para comparar depois |
| 0.9 | Cópia de segurança | `docker exec supabase_db_vacuum-center-gestao pg_dump -U postgres -Fc -d postgres > backup_antes_etapa1.dump` | 808 KB, 1401 itens |

Observação: na primeira tentativa, o Docker Hub recusou alguns downloads por
excesso de pedidos (erro 429). Subindo só os serviços necessários (comando
0.4), funcionou. Isso não afeta a empresa; é só deste computador de testes.

`$DB` = `postgresql://postgres:postgres@127.0.0.1:55322/postgres` (banco local
de teste, senha padrão do Supabase local — não é a da empresa).

## Passo 1 — Setores novos no banco

| # | O que foi feito | Resultado |
|---|---|---|
| 1.1 | Migração `20261210000019_setores_papeis.sql` aplicada com `npx supabase migration up` | OK; o papel passou a ter 12 valores |

## Passo 2 — Permissões, chefe do setor, TI e Administração

| # | O que foi feito | Resultado |
|---|---|---|
| 2.1 | Teste novo `supabase/tests/setores_smoke.sql` rodado **antes** da migração | Falhou, como esperado ("TI deveria ter records.manage") |
| 2.2 | Migração `20261210000020_setores_permissoes.sql` aplicada | OK |
| 2.3 | `npm run db:test` (os 3 arquivos de teste) | 27 casos OK |
| 2.4 | Foto da matriz de permissões comparada com a de antes | 0 permissões removidas; nos setores antigos, só o TI ganhou `records.manage` |

O que o teste novo confere: TI continua com tudo; Administração não mexe na
parte técnica (nem pela API) mas exclui registros; Financeiro não exclui; cada
setor novo vê só o seu; o último TI ativo não pode ser rebaixado (nem pela
Administração); marcar chefe é auditado e só a Edge Function consegue; convite
de chefe cria o perfil já como chefe.

## Passo 3 — Convites e troca de setor (Edge Functions)

| # | O que foi feito | Resultado |
|---|---|---|
| 3.1 | `admin-users` e `invitations` aceitam os setores novos e a caixinha de chefe; lista de papéis num arquivo só (`_shared/roles.ts`) | Sintaxe conferida |
| 3.2 | Teste chamando as funções de verdade | **Não foi possível neste computador**: o ambiente de funções do Supabase não baixa a biblioteca por causa do proxy de rede da nuvem. A parte do banco que elas usam está testada no passo 2. **Testar na máquina de testes** (lista abaixo). |

## Passo 4 — Site

| # | O que foi feito | Resultado |
|---|---|---|
| 4.1 | Testes de nomes dos papéis (`labels.test.ts`) rodados antes da mudança | Falharam, como esperado |
| 4.2 | Mudança no site + `tsc --noEmit` + `npm test` | Sem erros; 27 testes passando |
| 4.3 | Site compilado (`dist-offline`) e servidor `offline.mjs --no-browser` ligado | OK |
| 4.4 | Login de verdade com cada usuário (navegador automático) | TI vê tudo; Administração vê tudo menos Configurações e, se digitar o endereço, cai em "Acesso negado"; Financeiro vê Painel, Funcionários e Financeiro; Almoxarifado vê Painel, Materiais, Alertas e Requisições; Estoque igual a antes |
| 4.5 | Tela de usuários | "(chefe)" ao lado do setor; caixinha "Chefe do setor" no convite e em "Alterar setor/papel" (Salvar só libera se algo mudou) |

## Passo 5 — Prova com a cópia de segurança

| # | O que foi feito | Resultado |
|---|---|---|
| 5.1 | Cópia do passo 0 restaurada num banco separado (`restaurado`), com dono `postgres` igual ao real | OK, sem erros; 5 usuários, 8 materiais, 124 registros de auditoria, 18 migrações |
| 5.2 | Migrações novas aplicadas por cima com `supabase migration up` | OK |
| 5.3 | `npm run db:test` nesse banco | 27 casos OK; usuários antigos intactos |

Observação: na primeira tentativa o banco de teste foi criado com o dono
errado (`supabase_admin`) e a migração 0020 falhou por falta de permissão.
**A falha foi desfeita por inteiro** (nada ficou pela metade). Com o dono
certo, igual ao dos computadores da empresa, passou.

---

## Como testar na máquina de testes (Windows)

**Antes de tudo:** na máquina de testes, em **Configurações › Atualizações**,
desligue a atualização automática durante o teste. Senão ela troca a versão de
teste pela do GitHub sozinha.

1. Copie o arquivo `vacuum-center-etapa1-teste.zip` para a máquina de testes e
   extraia numa pasta **separada** (ex.: `C:\teste-etapa1`). Isso não mexe em nada.
2. Descubra a pasta onde o sistema está instalado (a que tem `INSTALAR.cmd`).
   Abaixo ela aparece como `PASTA_INSTALADA`.
3. Com o sistema ligado, abra o PowerShell e rode o atualizador **da versão
   nova**, que é o mesmo que roda nas atualizações automáticas:
   ```
   powershell -ExecutionPolicy Bypass -File "C:\teste-etapa1\sistema\windows\atualizar.ps1" -Novo "C:\teste-etapa1\sistema" -Destino "PASTA_INSTALADA\sistema" -Versao etapa1-teste
   ```
   Ele faz sozinho: cópia de segurança do banco em `PASTA_INSTALADA\backups`,
   cópia da versão atual, troca dos arquivos, migrações e religa o servidor.
   Se algo falhar, ele volta a versão anterior. Acompanhe em
   `PASTA_INSTALADA\sistema\logs\atualizacao.log`.
4. Entre como o seu usuário (agora aparece como **TI**) e confira:
   - [ ] Você continua vendo tudo, inclusive Configurações.
   - [ ] Em Usuários › Convidar: os setores novos aparecem e há a caixinha "Chefe do setor".
   - [ ] Convide uma pessoa de teste como **Administração** e outra como **Financeiro** marcando "Chefe do setor" (convite por e-mail de verdade — **não deu para testar aqui**).
   - [ ] Aceite os convites e entre com cada um: Administração não vê Configurações; Financeiro só vê Painel, Funcionários e Financeiro; o financeiro aparece como "(chefe)".
   - [ ] Em "Papel" de um usuário, marque/desmarque "Chefe do setor" e salve (**não deu para testar aqui**).
   - [ ] Como Administração, exclua um registro de teste numa lista (caixas de seleção) — deve funcionar.
   - [ ] Celular: entre com um usuário de setor e veja se o menu de baixo só mostra o setor dele (**não deu para testar aqui**).
5. Se quiser voltar como estava: a cópia do banco feita no passo 3 está em
   `PASTA_INSTALADA\backups\antes-atualizacao-<data>.sql`.

O que **não** foi testado neste computador: outro computador Windows, celular
de verdade, envio real do e-mail de convite e as Edge Functions rodando.
