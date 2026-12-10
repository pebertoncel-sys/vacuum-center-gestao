# Etapa 1 — Setores, chefe do setor, TI e Administração — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Criar os setores novos, a marcação "chefe do setor", renomear `admin` para "TI" e criar o papel "Administração" (tudo menos a parte técnica), sem perder dados nem acessos.

**Architecture:** Dois arquivos de migração novos (enum separado das permissões, por limitação do Postgres). Uma permissão nova `records.manage` assume as ações de "excluir/corrigir" que hoje pegam carona em `settings.manage`; `settings.manage` vira só "parte técnica". A marcação de chefe é uma coluna `is_sector_lead` em `profiles` e `invitations`. Front-end só troca listas de papéis, rótulos e a permissão das ações de exclusão, mais uma caixinha nos modais de usuário.

**Tech Stack:** Postgres/Supabase (migrações SQL, Edge Functions Deno), React + TypeScript, Vitest.

**Spec:** `sistema/docs/superpowers/specs/2026-12-10-setores-ti-administracao-design.md`

## Global Constraints

- Nunca editar migrações antigas; nada de `drop table`, `truncate`, `delete` em massa; nunca `supabase db reset`; nunca apagar volumes Docker; nunca desligar gatilhos/auditoria.
- Migrações devem rodar com `supabase migration up` num banco **com dados**; usar `if not exists` / `on conflict do nothing`.
- Valores novos do enum `app_role`: `administracao`, `financeiro`, `eletricista`, `ferramentaria`, `assistencia`, `almoxarifado` (o valor `admin` continua e passa a ser "TI").
- Rótulos (`ROLE_LABELS`): `admin` "TI", `administracao` "Administração", `vendas` "Comercial", `financeiro` "Financeiro", `eletricista` "Eletricista geral", `ferramentaria` "Ferramentaria", `assistencia` "Assistência técnica", `almoxarifado` "Almoxarifado"; os demais sem mudança.
- Nenhuma tela, cor, menu ou posição muda além do listado no spec ("O que muda na tela").
- Commits com o e-mail privado do GitHub do usuário (`ID+usuario@users.noreply.github.com`) — **perguntar ao usuário antes do primeiro commit**. Trabalhar no ramo `setores-ti-administracao`, nunca no `main`. `git push` só depois do "sim".
- Antes de cada commit: buscar `@gmail`, `ts.net`, `password`, `senha`, `token` no que vai ser enviado e avisar se achar algo novo.
- Fluxo de toda atualização (pedido do dono): **aprovamos → testamos (aqui e na máquina de testes do dono) → só no final publicamos no `main` do GitHub.**
- Todas as comunicações e documentos em português do Brasil simples.

## Review Focus

1. **Usuário `admin` existente depois da atualização** — deve continuar vendo e fazendo tudo, inclusive Configurações e exclusões (testado no Task 2, caso "TI mantém tudo").
2. **Banco já com dados e matriz editada à mão pelo TI** — a migração não pode falhar nem desfazer permissões que o TI tirou/deu em setores antigos (Task 2: só `insert … on conflict do nothing` e só para os papéis novos + `records.manage`).
3. **Administração tentando a parte técnica pela API**, sem a tela — gravar em `role_permissions` ou `system_settings` deve ser recusado pelo banco (Task 2, caso "Administração sem parte técnica").
4. **Último TI ativo** — continua impossível rebaixar/suspender o último `admin` ativo, mesmo por um usuário Administração (Task 2).
5. **Convite com "chefe" marcado** — o perfil criado ao aceitar o convite já nasce com `is_sector_lead = true` (Task 2, caso "convite de chefe").

---

### Task 0: Ambiente de teste e cópia de segurança (antes de mudar qualquer coisa)

**Files:**
- Create: `sistema/docs/TESTE-SETORES-ETAPA1.md` (diário de cada passo, com comandos e resultados)

- [ ] **Step 1:** Clonar o repositório (via `add_repo` com acesso de escrita) e criar o ramo `setores-ti-administracao` a partir do `main`. Conferir que o conteúdo bate com o zip enviado.
- [ ] **Step 2:** Em `sistema/`: `npm ci`. Rodar `node node_modules/typescript/bin/tsc --noEmit` e `npm test`. Esperado: sem erros (linha de base). Anotar no diário.
- [ ] **Step 3:** `npx supabase start` (Docker). Se não subir nesta máquina (rede/imagens), anotar o motivo no diário e avisar o usuário antes de seguir.
- [ ] **Step 4:** Criar dados de teste: aplicar `supabase/tests/rls_smoke.sql` e `modules_smoke.sql` com `-v ON_ERROR_STOP=1` (todos "OK"); depois inserir dados permanentes (copiar o bloco de fixtures de `modules_smoke.sql` sem o `rollback`) num arquivo de seed temporário no scratchpad. Esperado: banco com usuários `admin`, setores e registros. Salvar também um snapshot de `role_permissions` (`\copy … to` no scratchpad) para o caso "matriz antiga intacta" do Task 2.
- [ ] **Step 5:** Cópia de segurança igual à do atualizador: `pg_dump` do banco local para o scratchpad. Anotar tamanho e comando no diário.
- [ ] **Step 6:** Commit só do diário (`docs: diário de testes da etapa 1`) — depois de perguntar o e-mail de commit.

### Task 1: Migração — valores novos do papel

**Files:**
- Create: `sistema/supabase/migrations/20261210000019_setores_papeis.sql`

- [ ] **Step 1:** Escrever a migração: seis `alter type public.app_role add value if not exists '<valor>';` (valores dos Global Constraints), com cabeçalho explicando que fica separada porque o valor novo não pode ser usado na mesma transação.
- [ ] **Step 2:** `npx supabase migration up` no banco de teste com dados. Esperado: aplica sem erro; `select enum_range(null::public.app_role)` lista 12 valores.
- [ ] **Step 3:** Commit `feat(banco): novos setores no papel do usuário`.

### Task 2: Migração — permissões, chefe do setor e matriz padrão

**Files:**
- Create: `sistema/supabase/migrations/20261210000020_setores_permissoes.sql`
- Create: `sistema/supabase/tests/setores_smoke.sql` (mesmo estilo de `rls_smoke.sql`: `begin` … `rollback`, `pg_temp.act_as`, `raise notice 'OK …'`)
- Modify: `sistema/package.json` (script `db:test` passa a incluir `-f supabase/tests/setores_smoke.sql`)

**Interfaces:**
- Produces:
  - coluna `public.profiles.is_sector_lead boolean not null default false`
  - coluna `public.invitations.is_sector_lead boolean not null default false`
  - permissão `records.manage` (módulo `'Administração'`, descrição `'Excluir registros, corrigir histórico de estoque e limpar auditoria'`)
  - `public.set_sector_lead(p_actor uuid, p_user uuid, p_lead boolean) returns public.profiles` — security definer, só `service_role`; exige `users.manage` do ator (mesma checagem de `admin_apply_user_change`), recusa usuário `ARCHIVED` e `cliente`; audita `user.set_lead` com antes/depois.
  - `private.can_manage_records() returns boolean` = `has_permission('records.manage') or has_permission('settings.manage')`

- [ ] **Step 1: Escrever o teste `setores_smoke.sql`** com fixtures de um usuário ACTIVE por papel novo (`administracao`, `financeiro`, `eletricista`, `ferramentaria`, `assistencia`, `almoxarifado`) e casos:
  - `OK TI mantém tudo`: `admin` tem `settings.manage`, `records.manage`, `users.manage`.
  - `OK Administração sem parte técnica`: como `administracao`, `has_permission('settings.manage')` é falso; `insert into role_permissions` e `update system_settings` falham (capturar `insufficient_privilege`/0 linhas); `has_permission('records.manage')`, `users.manage`, `audit.read`, `payroll.read` são verdadeiros.
  - `OK Administração exclui registros`: `admin_delete_records` em um gasto de teste funciona como `administracao` e falha como `financeiro`.
  - `OK setores isolados`: `almoxarifado` vê `materials` e não vê `sales_orders`; `financeiro` vê `expenses` e não vê `materials`; `eletricista` vê `maintenance_*` e não vê `expenses`; `ferramentaria` vê `molds`/`tools` e não vê `sales_orders`; `assistencia` vê `customers` e não vê `expenses`.
  - `OK último TI`: com um só `admin` ativo, `admin_apply_user_change(<administracao>, <admin>, 'change_role', 'financeiro')` falha com "último administrador".
  - `OK chefe`: `set_sector_lead(<admin>, <estoque>, true)` grava `true` e gera auditoria `user.set_lead`; como ator `financeiro` falha com 42501.
  - `OK convite de chefe`: convite com `is_sector_lead = true` → `finalize_invitation` cria perfil com `is_sector_lead = true`.
  - `OK matriz antiga intacta`: permissões de `producao`, `estoque`, `vendas`, `manutencao`, `cliente` iguais ao snapshot tirado antes da migração (salvar snapshot no início do Task 0 e comparar).
- [ ] **Step 2:** Rodar `psql "$SUPABASE_DB_URL" -v ON_ERROR_STOP=1 -f supabase/tests/setores_smoke.sql`. Esperado: FALHA (colunas/permissão inexistentes).
- [ ] **Step 3: Escrever a migração** com:
  - as duas colunas `is_sector_lead` (`add column if not exists`);
  - `insert into permissions … on conflict do nothing` para `records.manage`;
  - `insert into role_permissions … on conflict do nothing` para `admin` e `administracao` com `records.manage`, `administracao` com todas as chaves exceto `settings.manage` e `portal.read`, e a matriz dos setores novos:
    - `almoxarifado`: dashboard.read, inventory.read, requests.read, requests.create, requests.process
    - `ferramentaria`: dashboard.read, molds.read, molds.write, equipment.read, machines.read, requests.create
    - `eletricista`: dashboard.read, maintenance.read, maintenance.write, machines.read, equipment.read, requests.create
    - `assistencia`: dashboard.read, machines.read, machines.write, orders.read, maintenance.read, requests.create
    - `financeiro`: dashboard.read, expenses.read, expenses.write, costs.read, costs.write, reports.read, payroll.read, payroll.manage, employees.read
  - `private.can_manage_records()` e `create or replace` de `remove_material`, `update_stock_movement`, `delete_stock_movement`, `purge_audit_logs`, `admin_delete_records` copiando o corpo **atual** (última migração que define cada uma) e trocando só `private.has_permission('settings.manage')` por `private.can_manage_records()`; manter `revoke`/`grant` iguais;
  - `create or replace public.finalize_invitation` (corpo atual + `is_sector_lead` copiado do convite no `insert into profiles`);
  - `public.set_sector_lead` (Interfaces) com `revoke … from public, anon, authenticated; grant … to service_role`;
  - mensagens de `notify_permission('settings.manage', …)` **não mudam** (avisos técnicos continuam indo para o TI).
- [ ] **Step 4:** `npx supabase migration up` no banco com dados, depois rodar `rls_smoke.sql`, `modules_smoke.sql` e `setores_smoke.sql`. Esperado: todos "OK", nenhum erro.
- [ ] **Step 5:** Commit `feat(banco): permissões dos setores, chefe do setor e papel Administração`.

### Task 3: Edge Functions aceitam os setores novos e o chefe

**Files:**
- Modify: `sistema/supabase/functions/admin-users/index.ts`
- Modify: `sistema/supabase/functions/invitations/index.ts`
- Create: `sistema/supabase/functions/_shared/roles.ts`

**Interfaces:**
- Consumes: `set_sector_lead`, coluna `invitations.is_sector_lead` (Task 2)
- Produces: `export const ROLES: readonly string[]` (12 valores) em `_shared/roles.ts`; corpo `change_role` aceita `is_sector_lead?: boolean`; corpo `create` de convite aceita `is_sector_lead?: boolean`.

- [ ] **Step 1:** Trocar os dois `const ROLES = [...]` locais por import de `_shared/roles.ts`.
- [ ] **Step 2:** `admin-users`: em `change_role`, depois do RPC atual, se `typeof body.is_sector_lead === 'boolean'` chamar `admin.rpc('set_sector_lead', { p_actor, p_user, p_lead })` e devolver o perfil final. Ignorar o campo para `cliente`.
- [ ] **Step 3:** `invitations`: após `create_invitation`, se `body.is_sector_lead === true` e papel ≠ `cliente`, `admin.from('invitations').update({ is_sector_lead: true }).eq('id', inv.id)`.
- [ ] **Step 4:** Testar com `npx supabase functions serve` + `curl` como `admin` (TI) e como `administracao`: convidar um `financeiro` chefe e trocar o setor de um usuário marcando chefe. Esperado: 200/201 e colunas gravadas. Se o Edge Runtime não subir aqui, registrar no diário e testar só pelo SQL do Task 2.
- [ ] **Step 5:** Commit `feat(usuarios): convites e troca de setor com setores novos e chefe`.

### Task 4: Site — papéis, rótulos, chefe e permissão de exclusão

**Files:**
- Modify: `sistema/src/types/domain.ts` (`AppRole` com 12 valores; `Permission` + `'records.manage'`; `Profile`/convite + `is_sector_lead: boolean`)
- Modify: `sistema/src/lib/labels.ts` (`ROLE_LABELS` conforme Global Constraints; novo `export const ALL_ROLES: AppRole[]` na ordem: admin, administracao, producao, estoque, almoxarifado, ferramentaria, manutencao, eletricista, assistencia, vendas, financeiro, cliente)
- Modify: `sistema/src/lib/validation.ts` (`inviteSchema.role` usa `ALL_ROLES`; campo `is_sector_lead: z.boolean().default(false)`)
- Modify: `sistema/src/pages/admin/SettingsPage.tsx:196` (`ROLES` → `ALL_ROLES`)
- Modify: `sistema/src/pages/admin/UsersPage.tsx` (lista de papéis por `ALL_ROLES`; caixinha "Chefe do setor" no convite e no modal "Alterar setor/papel", escondida para `cliente`; coluna de papel mostra `ROLE_LABELS[u.role]` + ` (chefe)` quando `is_sector_lead`; selects passam a ler `is_sector_lead`; aviso do papel `admin` passa a dizer "O papel TI concede acesso total, inclusive à parte técnica (regras de acesso, rede, atualizações)." e aviso para `administracao`: "O papel Administração vê toda a empresa, menos a parte técnica.")
- Modify: `sistema/src/components/ui/AdminBar.tsx:19`, `sistema/src/pages/admin/AuditPage.tsx:52,178`, `sistema/src/pages/estoque/MaterialsPage.tsx:481` (`settings.manage` → `records.manage`)
- Modify: `sistema/src/lib/navigation.test.ts`, `sistema/src/lib/modules.test.ts` se usar a lista de papéis

**Interfaces:**
- Consumes: corpos das Edge Functions do Task 3.
- Produces: `ALL_ROLES`, `ROLE_LABELS` novos.

- [ ] **Step 1: Testes que falham** em `navigation.test.ts`:
  - `administração vê usuários e auditoria, mas não Configurações`: com todas as permissões menos `settings.manage`/`portal.read`, paths contêm `/admin/usuarios`, `/admin/auditoria`, `/gastos`, `/estoque/materiais` e não contêm `/admin/configuracoes`.
  - `financeiro vê só o financeiro e a equipe`: paths = `['/', '/funcionarios', '/funcionarios/setores', '/funcionarios/funcoes', '/funcionarios/pagamentos', '/gastos', '/custos', '/relatorios']`.
  - `almoxarifado não vê pedidos nem financeiro`.
  - novo `labels.test.ts`: `ROLE_LABELS.admin === 'TI'`, `ROLE_LABELS.administracao === 'Administração'`, `ROLE_LABELS.vendas === 'Comercial'`, `ALL_ROLES.length === 12` e cada papel tem rótulo.
- [ ] **Step 2:** `npm test`. Esperado: FALHA nos testes novos.
- [ ] **Step 3:** Fazer as mudanças listadas em **Files**.
- [ ] **Step 4:** `node node_modules/typescript/bin/tsc --noEmit` e `npm test`. Esperado: sem erros, tudo passando.
- [ ] **Step 5:** Abrir o site local (Playwright) logado como TI, Administração, Financeiro e Almoxarifado; tirar captura do menu de cada um e do modal de convite. Esperado: menus conforme a matriz; Administração sem "Configurações"; nada mais mudou visualmente. Guardar capturas no scratchpad para mostrar ao usuário.
- [ ] **Step 6:** Recompilar `node node_modules/vite/bin/vite.js build --mode offline --outDir dist-offline`.
- [ ] **Step 7:** Commit `feat(site): setores novos, chefe do setor e separação TI/Administração` (inclui `dist-offline`).

### Task 5: Prova da cópia de segurança, documentação e entrega

**Files:**
- Modify: `sistema/docs/TESTE-SETORES-ETAPA1.md`, `sistema/docs/MATRIZ_RBAC.md`, `NOVIDADES.md`

- [ ] **Step 1:** Restaurar a cópia do Task 0 num banco Postgres vazio (container separado), aplicar as duas migrações novas com `supabase migration up` e rodar os três testes SQL. Esperado: tudo "OK" — prova que a atualização funciona a partir de um backup real.
- [ ] **Step 2:** Atualizar `MATRIZ_RBAC.md` com os setores novos, TI/Administração e `records.manage`. Escrever no diário o passo a passo para o dono repetir em outro computador (fazer backup, `git pull` do ramo, `supabase migration up`, conferir login de cada setor) e a lista do que **não** foi testado daqui (outro computador, celular de verdade, e-mail real de convite).
- [ ] **Step 3:** Uma linha em `NOVIDADES.md`: "Novos setores (Financeiro, Eletricista geral, Ferramentaria, Assistência técnica, Almoxarifado), marcação de chefe do setor, e o antigo Administração vira TI; o novo Administração vê tudo menos a parte técnica."
- [ ] **Step 4:** Busca de segredos no diff (`@gmail`, `ts.net`, `password`, `senha`, `token`), `tsc`, `npm test`. Commit `docs: etapa 1 dos setores — testes e matriz`.
- [ ] **Step 5:** Mostrar ao usuário o resumo e as capturas e **perguntar se pode enviar** o ramo `setores-ti-administracao` (não o `main`). Só então `git push -u origin setores-ti-administracao`.
- [ ] **Step 6: Teste do dono na máquina de testes.** O dono tem outra máquina só para testar. Ele baixa o ramo lá, segue o passo a passo do diário e confirma que está tudo certo. Corrigir o que ele achar no mesmo ramo.
- [ ] **Step 7:** Só depois do "testado e aprovado" do dono, perguntar de novo e então juntar ao `main` (que instala sozinho nos computadores da empresa).
