# Matriz de permissões padrão (RBAC)

Definida em `supabase/migrations/20261104000002_identity_rbac.sql` e editável em **Administração › Configurações › Regras de acesso**. Somente perfis com status `ACTIVE` recebem qualquer permissão.

| Permissão | Admin | Produção | Estoque | Vendas | Manutenção | Cliente |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| `dashboard.read` — painel inicial | ✔ | ✔ | ✔ | ✔ | ✔ | |
| `users.read` — diretório e convites | ✔ 🔒 | | | | | |
| `users.manage` — convidar, aprovar, suspender, arquivar | ✔ 🔒 | | | | | |
| `audit.read` — trilha de auditoria | ✔ | | | | | |
| `settings.manage` — segurança, SMTP, regras | ✔ 🔒 | | | | | |
| `production.read` — OPs e etapas | ✔ | ✔ | | | | |
| `production.write` — criar OP, avançar etapas | ✔ | ✔ | | | | |
| `equipment.read` — monitoramento | ✔ | ✔ | | | ✔ | |
| `equipment.write` — equipamentos e leituras | ✔ | ✔ | | | | |
| `inventory.read` — materiais e alertas | ✔ | | ✔ | | | |
| `inventory.write` — movimentações | ✔ | | ✔ | | | |
| `molds.read` — moldes e ferramental | ✔ | ✔ | ✔ | | | |
| `molds.write` — cadastrar/movimentar ferramental | ✔ | | ✔ | | | |
| `orders.read` — clientes e pedidos | ✔ | | | ✔ | | |
| `orders.write` — pedidos e liberação p/ produção | ✔ | | | ✔ | | |
| `portal.read` — próprios pedidos | | | | | | ✔ |
| `machines.read` — fichas técnicas | ✔ | ✔ | | ✔ | ✔ | |
| `machines.write` — manter fichas e parque instalado | ✔ | | | | ✔ | |
| `maintenance.read` — cronograma | ✔ | | | | ✔ | |
| `maintenance.write` — agendar e executar | ✔ | | | | ✔ | |

| `requests.read` — todas as requisições de materiais | ✔ | | ✔ | | | |
| `requests.create` — solicitar materiais | ✔ | ✔ | ✔ | | ✔ | |
| `requests.process` — aprovar, separar, concluir, cancelar | ✔ | | ✔ | | | |
| `employees.read` — equipe, setores e funções | ✔ | | | | | |
| `employees.manage` — manter setores, funções e vínculos | ✔ | | | | | |
| `payroll.read` — pagamentos da equipe | ✔ | | | | | |
| `payroll.manage` — registrar/baixar pagamentos | ✔ | | | | | |
| `expenses.read` — gastos | ✔ | | | | | |
| `expenses.write` — registrar gastos | ✔ | | | | | |
| `costs.read` — centro de custos por OP | ✔ | ✔ | | ✔ | | |
| `costs.write` — lançar mão de obra, energia, outros | ✔ | ✔ | | | | |
| `reports.read` — relatórios (cada um exige também a leitura do módulo) | ✔ | | | | | |

🔒 = protegido contra remoção (evita perder o acesso administrativo).

As 12 últimas permissões vêm da migration `20261104000011_people_finance_requests.sql`. **Notificações** e **Meu perfil** não exigem permissão: todo usuário ativo vê apenas os próprios dados (RLS por `user_id`/`auth.uid()`), e cada funcionário vê os próprios pagamentos.

## Regras adicionais aplicadas no banco

- **Cliente (portal)** não lê a tabela `sales_orders`; usa as RPCs `portal_list_orders` e `order_progress`, que filtram por `customer_id` e omitem observações internas. Pedido de outro cliente retorna “não encontrado” (sem revelar existência).
- **Vendas** cria a OP por meio de `release_item_to_production`, sem precisar de `production.write`.
- **Saldo de estoque** (`current_stock`) não pode ser editado por nenhum usuário: só muda pelo trigger de `stock_movements`, que bloqueia saldo negativo.
- **Movimentações, histórico de etapas e auditoria** são somente-inserção.
- **Colunas sensíveis** (`invitations.token_hash`, `equipment_devices.key_hash`) não têm privilégio de leitura para usuários autenticados.
- **RPCs administrativas** (`admin_apply_user_change`, `create_invitation`, `claim_invitation`…) só podem ser executadas pelo `service_role`, ou seja, pelas Edge Functions, que antes conferem `users.manage` do chamador.

## Etapa 1 dos setores (migrations `20261210000019` e `20261210000020`)

- O papel `admin` continua existindo e aparece na tela como **TI**: vê e faz tudo, inclusive a parte técnica.
- O papel novo `administracao` (**Administração**, o dono da empresa) tem todas as permissões, **menos** `settings.manage` (parte técnica: Configurações) e `portal.read`.
- `vendas` passa a aparecer como **Comercial** (mesmas permissões).
- Permissão nova `records.manage` — excluir registros, corrigir histórico de estoque e limpar auditoria. Fica com TI e Administração. As funções do banco aceitam `records.manage` **ou** `settings.manage`.
- `settings.manage` passa a significar só a parte técnica e fica só com o TI.
- Chefe do setor: coluna `profiles.is_sector_lead` (e `invitations.is_sector_lead`), marcada no convite ou em "Alterar setor/papel". Só a Edge Function `admin-users` grava, pela RPC `set_sector_lead` (exige `users.manage`, auditada como `user.set_lead`). Na Etapa 1 ainda não muda permissões.

| Permissão | Administração | Almoxarifado | Ferramentaria | Eletricista geral | Assistência técnica | Financeiro |
|---|:-:|:-:|:-:|:-:|:-:|:-:|
| `dashboard.read` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `users.read` / `users.manage` / `audit.read` | ✔ | | | | | |
| `settings.manage` (parte técnica) | | | | | | |
| `records.manage` | ✔ | | | | | |
| `production.read` / `production.write` | ✔ | | | | | |
| `equipment.read` | ✔ | | ✔ | ✔ | | |
| `equipment.write` | ✔ | | | | | |
| `inventory.read` | ✔ | ✔ | | | | |
| `inventory.write` | ✔ | | | | | |
| `molds.read` / `molds.write` | ✔ | | ✔ | | | |
| `orders.read` | ✔ | | | | ✔ | |
| `orders.write` | ✔ | | | | | |
| `machines.read` | ✔ | | ✔ | ✔ | ✔ | |
| `machines.write` | ✔ | | | | ✔ | |
| `maintenance.read` | ✔ | | | ✔ | ✔ | |
| `maintenance.write` | ✔ | | | ✔ | | |
| `requests.read` / `requests.process` | ✔ | ✔ | | | | |
| `requests.create` | ✔ | ✔ | ✔ | ✔ | ✔ | |
| `employees.read` | ✔ | | | | | ✔ |
| `employees.manage` | ✔ | | | | | |
| `payroll.read` / `payroll.manage` | ✔ | | | | | ✔ |
| `expenses.read` / `expenses.write` | ✔ | | | | | ✔ |
| `costs.read` / `costs.write` | ✔ | | | | | ✔ |
| `reports.read` | ✔ | | | | | ✔ |

O TI (`admin`) ganhou apenas `records.manage`; os setores antigos (Produção, Estoque, Comercial, Manutenção, Cliente) não mudaram.

## Etapa 2 — Relatórios de trabalho (migration `20261210000024`, era 0021 na outra máquina)

| Permissão | TI | Administração | Produção | Manutenção | Eletricista geral | Ferramentaria | Assistência técnica | Demais |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| `work_reports.create` — enviar e corrigir os próprios relatórios | | | ✔ | ✔ | ✔ | ✔ | ✔ | |
| `work_reports.review` — aprovar/devolver os do próprio setor | | | ✔ ¹ | ✔ ¹ | ✔ ¹ | ✔ ¹ | ✔ ¹ | |
| `work_reports.review_all` — aprovar/devolver de todos os setores | ✔ | ✔ | | | | | | |

¹ Só vale para quem está marcado como **chefe do setor**. A função `get_my_access` tira `work_reports.review` de quem não é chefe (o menu "Aprovar relatórios" some) e a dá para quem tem `review_all`.

- Financeiro, Almoxarifado, Estoque e Comercial ficam de fora (outra rotina, decidido com o dono).
- Ninguém aprova o próprio relatório, nem o TI.
- A tabela `work_reports` não tem acesso direto: tudo passa pelas RPCs `submit_work_report`, `resubmit_work_report`, `review_work_report`, `list_work_reports` e `work_report_targets`. Cada uma confere as regras acima.
- Ao aprovar com "Concluir…": etapa de OP usa `advance_stage` (exige as etapas anteriores concluídas); manutenção exige `maintenance.write` e grava o texto do relatório + a observação do chefe no laudo.
- Avisos: chefe(s) do setor recebem notificação de relatório novo (sem chefe → TI/Administração); o funcionário recebe quando aprovam ou devolvem.
- Coluna `attachments` reservada para fotos no futuro (ainda sem tela).
