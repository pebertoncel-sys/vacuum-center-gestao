# Etapa 2 — Relatórios de trabalho — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Relatório de trabalho do funcionário + aprovação do chefe com observações, ligado opcionalmente a etapa de OP ou manutenção.

**Architecture:** Uma migração nova (tabela, permissões, funções). Duas páginas React novas e uma seção no menu. Escrita só via RPC `security definer`.

**Tech Stack:** Postgres/Supabase, React + TS + Tailwind, Vitest.

**Spec:** `sistema/docs/superpowers/specs/2026-12-10-relatorios-trabalho-design.md`

## Global Constraints

- Mesmas regras da Etapa 1 (CLAUDE.md): migração nova `20261210000021_relatorios_trabalho.sql`, nada apagado, roda em banco com dados; sem push até o "sim" final do dono; commits locais com `137516389+Scr1mm@users.noreply.github.com`.
- Situações: `ENVIADO`, `APROVADO`, `DEVOLVIDO`. Resultado: `DEU_CERTO`, `PROBLEMA`. Rótulos: "Enviado", "Aprovado", "Devolvido"; "Deu certo", "Teve problema".
- Textos de tela exatamente como no spec (menu "Relatórios de trabalho", "Meus relatórios", "Aprovar relatórios", "Novo relatório", "Corrigir", "Devolver", "Aprovar", "Concluir a etapa/manutenção ao aprovar").
- Categoria de notificação: `PRODUCAO` (a lista de categorias do banco não muda). Link: `/relatorios-trabalho` (autor) e `/relatorios-trabalho/aprovar` (quem aprova).

## Review Focus

1. Funcionário comum (sem ser chefe) não vê "Aprovar relatórios" nem consegue aprovar pela API.
2. Chefe de um setor não aprova relatório de outro setor nem o próprio.
3. Aprovar com "concluir" numa etapa cujas anteriores não terminaram → recusa inteira, relatório continua Enviado.
4. Banco com dados e matriz já editada pelo TI → migração passa e não muda permissões antigas.
5. Relatório devolvido só pode ser corrigido pelo autor; aprovado não muda mais.

---

### Task 1: Banco — tabela, permissões e funções
**Files:** Create `sistema/supabase/migrations/20261210000021_relatorios_trabalho.sql`, `sistema/supabase/tests/relatorios_smoke.sql`; Modify `sistema/package.json` (db:test inclui o novo teste).

**Produces:** tabela `public.work_reports` (id uuid, author_id, sector app_role, result, description 5..4000, production_stage_id?, maintenance_order_id? (no máximo um), status, review_note, reviewer_id, reviewed_at, applied_to_target bool, attachments jsonb '[]', submitted_at, created_at, updated_at); `private.can_review_work_report(p_sector app_role, p_author uuid) → boolean`; RPCs `submit_work_report(p_result text, p_description text, p_stage_id uuid default null, p_maintenance_id uuid default null) → work_reports`, `resubmit_work_report(p_id uuid, p_result text, p_description text, p_stage_id uuid default null, p_maintenance_id uuid default null) → work_reports`, `review_work_report(p_id uuid, p_action text /* APROVAR|DEVOLVER */, p_note text default null, p_apply boolean default false) → work_reports`, `list_work_reports() → setof jsonb-like table` (id, author_id, author_name, sector, result, description, status, review_note, reviewer_name, reviewed_at, applied_to_target, submitted_at, production_stage_id, stage_label, maintenance_order_id, maintenance_label, can_review boolean), `work_report_targets() → table(kind text, id uuid, label text)`; `get_my_access` recriado com `is_sector_lead` e filtro de `work_reports.review`.

- [ ] Teste SQL primeiro (falha): casos — operador de produção envia relatório livre e ligado a etapa; operador não-chefe não aprova (42501) e não vê relatório de colega; chefe da produção vê, devolve (sem nota → erro; com nota → DEVOLVIDO + notificação ao autor), autor corrige (→ ENVIADO), chefe aprova com concluir → etapa CONCLUIDA e applied_to_target; aprovar com concluir em etapa com anterior aberta → erro e relatório segue ENVIADO; chefe não aprova o próprio; chefe da manutenção não aprova relatório da produção; Administração aprova relatório de setor sem chefe; relatório ligado a manutenção aprovado com concluir → manutenção CONCLUIDA com laudo; financeiro não envia (42501); aprovado não pode ser corrigido; `get_my_access` de operador não tem `work_reports.review`, do chefe tem, da Administração tem; nenhuma escrita direta na tabela.
- [ ] Migração; `supabase migration up`; `npm run db:test` → todos OK. Matriz antiga comparada (só novas chaves acrescentadas).
- [ ] Commit `feat(banco): relatórios de trabalho com aprovação do chefe`.

### Task 2: Site — menu, tipos e as duas telas
**Files:** Modify `src/types/domain.ts`, `src/lib/labels.ts`, `src/lib/validation.ts`, `src/lib/navigation.ts`, `src/components/layout/AppShell.tsx` (ícone `approve` → `ClipboardCheck`), `src/App.tsx`, `src/auth/AuthProvider.tsx` se precisar de `is_sector_lead`; Create `src/pages/relatorios/MyWorkReportsPage.tsx`, `src/pages/relatorios/ReviewWorkReportsPage.tsx`, `src/lib/workReports.test.ts`; Modify `src/lib/navigation.test.ts`.

- [ ] Testes primeiro (falham): `workReportSchema` (descrição < 5 recusa; ligação "etapa" sem etapa escolhida recusa), `reviewSchema` (DEVOLVER sem nota recusa; APROVAR sem nota aceita), menu: operador com `work_reports.create` vê `/relatorios-trabalho` e não `/relatorios-trabalho/aprovar`; com `work_reports.review` vê os dois; financeiro não vê nenhum.
- [ ] Implementar seguindo o padrão de `StockRequestsPage` (Card, Tabs, Table, Modal, useToast, QueryState).
- [ ] `tsc --noEmit`, `npm test`, build `dist-offline`; Playwright com operador, chefe da produção, Administração: criar, devolver, corrigir, aprovar com concluir; capturas.
- [ ] Commit `feat(site): telas de relatórios de trabalho`.

### Task 3: Prova com cópia de segurança, documentação e pacote
- [ ] Cópia do banco atual (com Etapa 1) → restaurar num banco separado (dono `postgres`) → `migration up` → `db:test`.
- [ ] `NOVIDADES.md`, `docs/MATRIZ_RBAC.md`, diário `docs/TESTE-RELATORIOS-ETAPA2.md` com checklist da máquina de testes.
- [ ] Busca de segredos; commit `docs: etapa 2 — relatórios de trabalho`; gerar `vacuum-center-etapa2-teste.zip`; mostrar ao dono. Sem push.
