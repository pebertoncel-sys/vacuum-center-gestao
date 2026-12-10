# Etapa 1 — Setores, chefe do setor, TI e Administração

Data: 2026-12-10 · Situação: **aprovado pelo dono em 2026-12-10 (D1–D4 aceitas)**

## Por que

Hoje só o usuário de administração usa o sistema de verdade. A ideia é que cada
funcionário tenha **o próprio login**, preso ao **seu setor**, e veja apenas as
ferramentas desse setor. O usuário "Administração" de hoje mistura duas coisas:
gerir a empresa e cuidar da parte técnica (GitHub, rede, regras de acesso). O
dono da empresa não precisa ver a parte técnica; por isso o papel será dividido
em **TI** e **Administração**, sem apagar nenhum usuário.

Esta é a Etapa 1. A Etapa 2 (relatório do funcionário + painel de aprovação do
chefe com observações) vem depois, com desenho das telas antes de construir.

## Objetivos

1. Novos setores (papéis): Financeiro, Eletricista geral, Ferramentaria,
   Assistência técnica, Almoxarifado. Já existem: Produção, Estoque, Manutenção,
   Vendas (vira "Comercial", ver decisão D2) e Cliente.
2. Marcar um usuário como **chefe do setor** (caixinha no cadastro). Na Etapa 1
   só fica gravado; passa a ter efeito na Etapa 2.
3. Dividir o atual papel `admin`:
   - **TI** = o `admin` de hoje, só muda o nome na tela. Vê e faz tudo.
   - **Administração** = papel novo para o dono. Vê toda a empresa, menos a
     parte técnica.
4. Cada setor começa com uma lista padrão de permissões (tabela abaixo). O TI
   ajusta depois na tela "Regras de acesso", que já existe.
5. Testar tudo num banco com dados, com cópia de segurança, e documentar.

## Fora do escopo (não fazer)

- Registro do funcionário e aprovação do chefe (Etapa 2).
- Mudar telas, cores, menus ou fluxo além do listado em "O que muda na tela".
- Login compartilhado por setor (decidido: **um login por pessoa**).
- Apagar ou converter usuários existentes.

## Anti-objetivos (seria fracasso mesmo "funcionando")

- O usuário atual perder qualquer acesso depois da atualização.
- Uma migração que falhe num banco que já tem dados (os computadores da empresa
  atualizam sozinhos).
- O dono (Administração) conseguir mexer em GitHub/rede/regras de acesso, ou,
  ao contrário, perder a exclusão de registros que hoje o admin tem.

## Abordagens consideradas

| | Como funciona | Prós | Contras |
|---|---|---|---|
| A | Um papel de chefe para cada setor ("Estoque" e "Chefe do Estoque") | Simples de entender | ~20 papéis; matriz dobra; toda regra mudada duas vezes |
| **B (escolhida)** | Um papel por setor + caixinha "Chefe do setor" no usuário | Matriz continua com um setor por linha; combina com o campo "responsável" que já existe em Setores e áreas | Regras "só de chefe" precisam de um ajuste extra (Etapa 2) |

Escolhida pelo dono em 2026-12-10: **B**.

## Como fica (decidido)

### Banco (sempre migrações novas, nada apagado)

- **Migração 1** (`20261210000019_setores_papeis.sql`): `alter type public.app_role add value if not exists`
  para `administracao`, `financeiro`, `eletricista`, `ferramentaria`,
  `assistencia`, `almoxarifado`. Fica sozinha porque o Postgres não deixa usar
  um valor novo de enum na mesma transação em que ele foi criado.
- **Migração 2** (`20261210000020_setores_permissoes.sql`):
  - `profiles.is_sector_lead boolean not null default false` (chefe do setor).
    Também em `invitations` para o convite já levar a marcação.
  - Permissão nova **`records.manage`** — "Excluir registros, corrigir histórico
    de estoque e limpar auditoria". Hoje essas ações exigem `settings.manage`;
    as funções `admin_delete_records`, `purge_material`, as de histórico de
    estoque e as de auditoria são recriadas (`create or replace`) para aceitar
    `records.manage` **ou** `settings.manage` (assim o TI continua podendo).
  - `settings.manage` passa a significar "parte técnica" e fica só com o TI.
  - Matriz padrão dos setores (tabela abaixo), só com `insert … on conflict do nothing`.
  - A trava que impede o TI (`admin`) de perder `users.manage`, `users.read` e
    `settings.manage` continua igual.
- Funções de convite/troca de papel (`create_invitation`, `admin_apply_user_change`)
  e a Edge Function `admin-users` passam a aceitar os papéis novos e o campo de
  chefe.

### O que muda na tela

- Nome do papel `admin`: "Administração" → **"TI"**. O papel novo usa o nome
  **"Administração"**.
- Lista de papéis no convite, na troca de setor e na matriz de "Regras de
  acesso": entram os setores novos.
- Convite e troca de setor ganham a caixinha **"Chefe do setor"**; a lista de
  usuários mostra "(chefe)" ao lado do setor.
- Exclusão em lote (barra de ações) e as correções de estoque/auditoria passam a
  aparecer para quem tem `records.manage` (Administração e TI).
- Menu "Configurações": aparece para TI (como hoje). Para a Administração, ver
  decisão D3.
- Nenhuma outra tela, cor, texto ou posição muda.

### Matriz padrão proposta (o TI pode mudar depois)

Todos os setores internos têm `dashboard.read` (Painel).

| Setor | O que vê e faz |
|---|---|
| TI (`admin`) | Tudo, como hoje |
| Administração | Tudo, **menos** `settings.manage` (parte técnica); inclui `records.manage` |
| Produção | Igual a hoje: ordens de produção, equipamentos, moldes (ver), fichas (ver), requisitar material, custos |
| Estoque | Igual a hoje: materiais, alertas, requisições (ver/criar/processar), moldes |
| Almoxarifado | Materiais (ver), alertas, requisições (ver/criar/processar) |
| Ferramentaria | Moldes e ferramental (ver/editar), equipamentos (ver), fichas técnicas (ver), requisitar material |
| Manutenção | Igual a hoje: fichas técnicas, cronograma, equipamentos (ver), requisitar material |
| Eletricista geral | Cronograma de manutenção (ver/executar), fichas técnicas (ver), equipamentos (ver), requisitar material |
| Assistência técnica | Fichas técnicas/parque instalado (ver/editar), clientes e pedidos (ver), cronograma (ver), requisitar material |
| Comercial (`vendas`) | Igual a hoje: pedidos e clientes, fichas (ver), custos (ver) |
| Financeiro | Gastos, custos (ver/lançar), relatórios, pagamentos da equipe, equipe (ver) |
| Cliente | Igual a hoje: Portal do Pedido |

## Testes e cópia de segurança

1. Subir o Supabase local (Docker) nesta máquina com as migrações atuais e dados
   de exemplo (os testes `supabase/tests/*.sql` já criam usuários e registros).
2. Fazer cópia (`pg_dump`) antes, aplicar só as migrações novas com
   `supabase migration up` (igual ao atualizador) e rodar os testes de novo,
   mais testes novos: cada setor vê só o seu; Administração não vê a parte
   técnica mas exclui registros; TI continua com tudo; o usuário antigo
   continua com acesso.
3. Restaurar a cópia num banco limpo para provar que ela funciona.
4. `tsc --noEmit`, `npm test`, recompilar `dist-offline`.
5. Escrever o passo a passo em `docs/` para o dono repetir o teste em outro
   computador. **O teste em outro computador e no celular de verdade não pode
   ser feito daqui; fica com o dono.**
6. Enviar num ramo separado (não `main`) e mostrar ao dono antes de juntar.

## Decisões do dono (todas aprovadas em 2026-12-10)

- **D1.** A Administração (dono) pode excluir registros, corrigir histórico de
  estoque e limpar auditoria? **Aprovado: sim** (via `records.manage`).
- **D2.** "Comercial" é o mesmo setor que "Pedidos e Vendas" de hoje (só troca
  o nome na tela)? **Aprovado: sim.**
- **D3.** A Administração vê a página Configurações? **Aprovado: não** — tudo
  nela é técnico (segurança de senha, e-mail, regras de acesso, rede, GitHub);
  as "etapas padrão de fabricação" (aba Geral) ficam com o TI também.
- **D4.** Matriz padrão acima: **aprovada como está.**

## Deixado para quem constrói

- Nomes exatos de arquivos e testes, seguindo o padrão do projeto.
- Atualizar `docs/MATRIZ_RBAC.md`, `NOVIDADES.md` e os tipos em `src/types/domain.ts`,
  `src/lib/labels.ts`, `src/lib/validation.ts`.
