# Engenharia reversa — vacuum-center.vercel.app

Levantamento feito em 04/11/2026 sobre o protótipo publicado em `https://vacuum-center.vercel.app/`, para trazer as funcionalidades que faltavam a este projeto.

## 1. Método

1. **Coleta estática:** download do `index.html`, do bundle principal (`/assets/index-C9F__bF6.js`), do CSS e de todos os chunks carregados sob demanda (`AuthenticatedApp`, `ResourcePage`, `Dashboard`, `DemoDashboard`, `Login`, `ResetPassword` e ícones), seguindo recursivamente os `import()` do bundle. Nenhum login foi feito e nenhum dado do site foi lido.
2. **Análise com [REA](https://github.com/morluto/rea)** (`rea-agents@6.8.0`):
   ```bash
   npx -y rea-agents@latest analyze-javascript-application <pasta-dos-bundles> --json
   ```
   O REA analisou estaticamente os 6 chunks de aplicação (146 592 nós de AST, 467 achados) e devolveu o **inventário de rotas** (21 rotas: `/custos`, `/gastos`, `/estoque/requisicoes`, `/funcionarios/*`, `/notificacoes`, `/relatorios`, `/perfil`…). O bundle de vendor (React etc.) excedeu o limite de 300 s do REA e ficou fora — não contém lógica do produto.
3. **Leitura dirigida:** os chunks foram formatados (Prettier) e lidos a partir das rotas e das chamadas ao Supabase (`.from()`, `.rpc()`, `functions.invoke`), extraindo telas, colunas, formulários, permissões e fluxos.

## 2. O que o site faz

O protótipo é uma SPA React (Vite) gerada por uma plataforma de IA, com Supabase. Quase todas as telas usam um único componente genérico (`ResourcePage`) dirigido por uma tabela de configuração por módulo (título, tabela, colunas, ações, permissão).

| Módulo do site | Rota | Tabelas / RPCs observadas | Situação neste projeto |
|---|---|---|---|
| Painel | `/` | `get_dashboard_metrics`, `get_employee_distribution` | Já existia; **ampliado** (requisições, gastos, custos, equipe por setor) |
| Pedidos / Clientes / Portal | `/pedidos`, `/clientes`, `/portal/pedido` | `orders`, `create_order`, `customer_order_progress` | Já existia (mais completo aqui) |
| Produção | `/producao` | `production_stages`, `update_production_stage` | Já existia (mais completo aqui) |
| Estoque | `/estoque` | `inventory`, `create_material_with_inventory` (com custo unitário) | Já existia; **adicionado custo unitário** |
| Requisições de materiais | `/estoque/requisicoes` | `stock_requests`, `create_stock_request`, `approve_…`, `start_…_separation`, `complete_…`, `cancel_…` | **Novo** |
| Funcionários | `/funcionarios` | `profiles`, `employee_workspaces`, `set_employee_departments` | **Novo** (vínculo setor/função/admissão) |
| Setores / ecossistemas | `/funcionarios/setores`, `/ecossistemas` | `departments`, `create_department`, `set_department_manager` | **Novo** |
| Funções operacionais | `/funcionarios/funcoes` | `job_functions`, `upsert_job_function` | **Novo** (catálogo) |
| Pagamentos | `/funcionarios/pagamentos` | `payments`, `record_payment` | **Novo** |
| Gastos | `/gastos` | `expenses`, `record_expense` | **Novo** |
| Custos de fabricação | `/custos` | `production_costs`, `record_labor_cost`, `record_energy_cost` | **Novo** |
| Relatórios | `/relatorios` | `get_report_summary`, `get_report_dataset` (9 relatórios) | **Novo** |
| Notificações | `/notificacoes` | `notifications` | **Novo** (com sino e contador) |
| Histórico | `/historico` | `audit_logs` | Já existia em `/admin/auditoria` (rota redireciona) |
| Perfil | `/perfil` | `profiles` | **Novo** |

## 3. Como foi adaptado (e o que mudou de propósito)

A implementação **não copia** o código do site: segue a arquitetura deste projeto (RBAC por papel, RLS em toda tabela, RPCs `SECURITY DEFINER` com checagem de permissão, auditoria imutável, páginas dedicadas com React Hook Form + Zod).

- **Requisições:** mesmo fluxo do site (Pendente → Aprovada → Em separação → Concluída/Cancelada, motivo obrigatório ≥ 5 caracteres, 1–30 itens, itens repetidos somados, baixa de saldo só na conclusão). A baixa usa `stock_movements`, então herda a trava de saldo negativo e aparece no histórico do material. Quem só solicita (produção, manutenção) escolhe materiais por um RPC enxuto, sem acesso ao estoque.
- **Custos:** no site o custo de mão de obra/energia era lançado por RPC; aqui os lançamentos são linhas imutáveis em `production_cost_entries` com valor **calculado pelo banco** (horas × custo/h; kWh × tarifa). Materiais vêm das saídas de estoque vinculadas à OP × `materials.unit_cost`; gastos vinculados à OP entram em “outros”.
- **Funcionários:** o site usa “ecossistemas” e permissões individuais por setor. Aqui a autorização continua por papel (matriz editável em Configurações), e setor/função são atributos organizacionais. Permissões individuais **não** foram trazidas para não abrir uma segunda via de acesso fora da matriz auditada.
- **Notificações:** geradas por triggers (estoque abaixo do mínimo, nova requisição, mudança de status, pagamento registrado/pago, cadastro aguardando aprovação). Cada usuário só lê as próprias e só pode alterar `read_at`.
- **Relatórios:** um RPC (`report_dataset`) devolve colunas e linhas; cada relatório exige `reports.read` **e** a leitura do módulo de origem. Exportação CSV com `;` e proteção contra injeção de fórmulas.
- **Não trazido:** página de demonstração (`/demonstracao`), modo “Neon Auth” e convite de cliente por e-mail fora do fluxo de convites já existente.

## 4. Arquivos

- Banco: `supabase/migrations/20261104000011_people_finance_requests.sql`, `supabase/tests/modules_smoke.sql`, seed fictício ampliado.
- Frontend: `src/pages/estoque/StockRequestsPage.tsx`, `src/pages/funcionarios/*`, `src/pages/financeiro/*`, `src/pages/conta/*`, `src/lib/{pickers,report,notifications}.ts`, menu em `src/lib/navigation.ts`, rotas em `src/App.tsx`, sino e link de perfil em `AppShell`.
