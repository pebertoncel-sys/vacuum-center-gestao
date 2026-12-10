-- =============================================================================
-- Migration 0019: novos setores (papéis) e o papel Administração.
--
--   • admin          continua existindo e passa a aparecer como "TI" na tela
--   • administracao  novo: o dono da empresa (vê tudo, menos a parte técnica)
--   • financeiro, eletricista, ferramentaria, assistencia, almoxarifado
--
-- Fica sozinha neste arquivo porque o Postgres não deixa usar um valor novo de
-- enum na mesma transação em que ele foi criado. As permissões de cada setor
-- vêm na migração seguinte (0020).
-- =============================================================================

alter type public.app_role add value if not exists 'administracao';
alter type public.app_role add value if not exists 'financeiro';
alter type public.app_role add value if not exists 'eletricista';
alter type public.app_role add value if not exists 'ferramentaria';
alter type public.app_role add value if not exists 'assistencia';
alter type public.app_role add value if not exists 'almoxarifado';
