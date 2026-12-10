# Etapa 2 — Relatórios de trabalho e aprovação do chefe

Data: 2026-12-10 · Situação: **aprovado pelo dono em 2026-12-10**

## Por que

Cada funcionário do chão de fábrica registra o que fez (deu certo ou teve
problema). O chefe do setor confere pessoalmente e aprova, com observações.
Quando o relatório fala de uma etapa de produção ou de uma manutenção, aprovar
já conclui essa etapa/manutenção, para o chefe não lançar duas vezes.

## Decisões do dono

- **Opção C:** relatório livre para todos, com ligação **opcional** a uma etapa de
  OP ou a uma manutenção. Como é o dia a dia exato fica para depois.
- **Setores que usam:** Produção, Manutenção, Eletricista geral, Ferramentaria,
  Assistência técnica. **Não usam:** Financeiro, Almoxarifado, Estoque, Comercial
  (continuam como hoje). Liga/desliga por setor na tela Regras de acesso.
- **Quem aprova:** o chefe do setor; Administração e TI aprovam de qualquer setor
  (cobre setor sem chefe e férias).
- **Anexos (fotos):** deixar **pré-pronto** — espaço reservado no banco, sem botão
  e sem guardar arquivos. Ligar quando houver banco/nuvem definitivos.
- O projeto ainda é local e pequeno: nada de mudanças grandes de infraestrutura.

## Telas (aprovadas)

Seção nova no menu **"Relatórios de trabalho"**:
- **Meus relatórios** (`/relatorios-trabalho`) — lista dos próprios relatórios com
  situação; botão **Novo relatório** (Resultado ✅/⚠️, "O que foi feito", ligar a
  nada / etapa de OP / manutenção); relatório devolvido mostra a observação do
  chefe e o botão **Corrigir** (reenvia).
- **Aprovar relatórios** (`/relatorios-trabalho/aprovar`) — abas Pendentes /
  Aprovados / Devolvidos; cada relatório com **Devolver** e **Aprovar**. Aprovar
  abre observação (opcional) e a caixinha **"Concluir a etapa/manutenção ao
  aprovar"** — marcada se ✅, desmarcada se ⚠️. Devolver exige observação.
- No celular, as listas viram cartões (como as outras telas).

## Regras

- Situações: **Enviado → Aprovado** ou **Enviado → Devolvido → (corrigido) Enviado**.
- Aprovado não pode mais ser editado. Tudo auditado.
- Ninguém aprova o próprio relatório (relatório do chefe vai para Administração/TI).
- Avisos pela central de notificações: chefe(s) do setor a cada relatório novo
  (se o setor não tiver chefe, quem aprova todos os setores); autor ao ser
  aprovado ou devolvido.
- Ligar a etapa exige ver produção (`production.read`); ligar a manutenção exige
  ver manutenção (`maintenance.read`). Só etapas/manutenções em aberto.
- Concluir ao aprovar usa as regras que já existem: a etapa só conclui se as
  anteriores estiverem concluídas (mesma função `advance_stage`, exige
  `production.write` de quem aprova); a manutenção vira Concluída com o laudo
  = texto do relatório + observação do chefe (exige `maintenance.write`).
  Se não der, a aprovação inteira é recusada com a mensagem do motivo.

## Como (decisões de construção)

- Uma tabela `public.work_reports` (modelo das requisições de material). Sem
  número/código próprio (evita conflito na sincronização entre máquinas).
- Coluna `attachments jsonb default '[]'` reservada para os anexos.
- Permissões novas: `work_reports.create` (fazer), `work_reports.review` (aprovar
  do próprio setor — só vale para chefe), `work_reports.review_all` (aprovar de
  todos — Administração e TI).
- `get_my_access` passa a entregar `is_sector_lead` e só entrega
  `work_reports.review` para quem pode aprovar de fato (chefe com a permissão, ou
  quem tem `review_all`); assim o menu "Aprovar relatórios" só aparece para eles.
- Escrita só por funções do banco (`submit`, `resubmit`, `review`); leitura por
  `list_work_reports` e `work_report_targets` (opções de ligação).
- A tabela entra na sincronização entre máquinas (desligada por padrão) e na
  auditoria, como as demais.

## Fora do escopo

Botão de anexar/guardar fotos; relatórios para Financeiro, Almoxarifado, Estoque,
Comercial; mudanças nas telas existentes de Produção e Manutenção.
