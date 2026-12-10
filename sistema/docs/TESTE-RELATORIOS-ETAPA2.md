# Diário de testes — Etapa 2 (relatórios de trabalho com aprovação do chefe)

Este arquivo registra cada passo do teste, na ordem em que foi feito, para que
o mesmo teste possa ser repetido em outro computador.

Documento da ideia: `docs/superpowers/specs/2026-12-10-relatorios-trabalho-design.md`
Passo a passo do trabalho: `docs/superpowers/plans/2026-12-10-relatorios-trabalho.md`

Ambiente: o mesmo computador de testes na nuvem da Etapa 1 (Linux, Docker,
Supabase local). **Nada aqui toca a aplicação da empresa.**
`$DB` = `postgresql://postgres:postgres@127.0.0.1:55322/postgres` (banco local
de teste, senha padrão do Supabase local, que não é a da empresa).

## Passo 0 — Antes de mudar

| # | O que foi feito | Resultado |
|---|---|---|
| 0.1 | Ramo novo `etapa2-relatorios`, criado a partir do `main` atual (já com a Etapa 1) | OK |
| 0.2 | Cópia de segurança do banco de teste (`pg_dump -Fc`) | `backup_antes_etapa2.dump`, 820 KB |
| 0.3 | Foto da matriz de permissões | 126 linhas guardadas para comparar depois |

## Passo 1 — Banco

| # | O que foi feito | Resultado |
|---|---|---|
| 1.1 | Teste novo `supabase/tests/relatorios_smoke.sql` rodado **antes** da migração | Falhou, como esperado (a tabela ainda não existia) |
| 1.2 | Migração `20261210000021_relatorios_trabalho.sql` aplicada | OK |
| 1.3 | `npm run db:test` (os 4 arquivos de teste) | 37 casos OK |
| 1.4 | Matriz de permissões comparada com a de antes | 0 removidas; só as 12 novas `work_reports.*` |

O que o teste novo confere: funcionário envia; colega que não é chefe não vê
nem aprova; chefe de outro setor não aprova; o chefe não aprova o próprio
relatório; devolver exige observação; o autor corrige o devolvido e o aprovado
não muda mais; aprovar com "concluir" fecha a etapa da OP; setor sem chefe é
aprovado pela Administração, que também conclui a manutenção com o laudo; avisos
e auditoria registrados; Financeiro fica fora dos relatórios.

## Passo 2 — Site

| # | O que foi feito | Resultado |
|---|---|---|
| 2.1 | Testes novos (`workReports.test.ts`: formulário e menu) rodados antes das telas | Falharam, como esperado |
| 2.2 | Telas "Meus relatórios" e "Aprovar relatórios" + `tsc --noEmit` + `npm test` | Sem erros; 35 testes passando |
| 2.3 | Site compilado (`dist-offline`) e servidor `offline.mjs --no-browser` ligado | OK |
| 2.4 | Navegador automático com usuários de verdade: **Operador** (produção, sem chefe) envia relatório ligado a uma etapa → **Chefe da produção** devolve (o botão só libera com observação) → Operador vê a observação e corrige → Chefe aprova com "Concluir a etapa" marcado | Tudo OK; a etapa ficou **CONCLUIDA** no banco; 4 avisos enviados (2 para o chefe, 2 para o operador) |
| 2.5 | Menus | Operador: só "Meus relatórios" (se digitar o endereço de aprovar, cai em "Acesso negado"); Chefe: os dois; Administração: só "Aprovar relatórios" (vê todos); Financeiro: nenhum |
| 2.6 | Tela de celular (390 px) | Lista em cartões, botão "Novo relatório" largo |

Correção feita durante o teste: ao **corrigir** um relatório devolvido, o campo
"Etapa" aparecia vazio por um instante (a lista ainda estava carregando). Agora
ele só aparece depois de carregar, já com a etapa escolhida antes.

## Passo 3 — Prova com a cópia de segurança

| # | O que foi feito | Resultado |
|---|---|---|
| 3.1 | Cópia do passo 0 restaurada num banco separado, com dono `postgres` e **mantendo os donos das tabelas**, igual aos computadores da empresa | OK; 8 usuários; última migração 0020 |
| 3.2 | Migração nova aplicada por cima com `supabase migration up` | OK |
| 3.3 | `npm run db:test` nesse banco | 37 casos OK; usuários intactos |

Observação: numa primeira tentativa a cópia foi restaurada **sem** os donos
originais (`--no-owner`) e a migração parou ao registrar a tabela na
sincronização ("permission denied for table tracked"). **A falha foi desfeita por
inteiro.** Com os donos certos, como no banco real, passou.

---

## Como testar na máquina de testes (Windows)

**Antes de tudo:** na máquina de testes, em **Configurações › Atualizações**,
desligue a atualização automática durante o teste. Senão ela troca a versão de
teste pela do GitHub sozinha.

1. Copie o arquivo `vacuum-center-etapa2-teste.zip` para a máquina de testes e
   extraia numa pasta **separada** (ex.: `C:\teste-etapa2`).
2. Descubra a pasta onde o sistema está instalado (a que tem `INSTALAR.cmd`).
   Abaixo ela aparece como `PASTA_INSTALADA`.
3. Com o sistema ligado, abra o PowerShell e rode o atualizador **da versão nova**:
   ```
   powershell -ExecutionPolicy Bypass -File "C:\teste-etapa2\sistema\windows\atualizar.ps1" -Novo "C:\teste-etapa2\sistema" -Destino "PASTA_INSTALADA\sistema" -Versao etapa2-teste
   ```
   Ele faz a cópia de segurança do banco em `PASTA_INSTALADA\backups`, troca os
   arquivos, aplica a migração nova e religa o servidor. Se algo falhar, volta a
   versão anterior. Acompanhe em `PASTA_INSTALADA\sistema\logs\atualizacao.log`.
4. Prepare 2 usuários de **Produção**: um marcado como "Chefe do setor"
   (Usuários › Papel) e outro sem a marcação.
5. Confira:
   - [ ] Funcionário (sem chefe): menu **Relatórios de trabalho › Meus relatórios**; não aparece "Aprovar relatórios".
   - [ ] Funcionário: **Novo relatório** → "Deu certo", texto, ligar a uma etapa de OP → Enviar.
   - [ ] Chefe: recebe o aviso (sininho) e vê o relatório em **Aprovar relatórios › Pendentes**.
   - [ ] Chefe: **Devolver** sem observação não libera; com observação, devolve.
   - [ ] Funcionário: vê "Devolvido" com a observação, clica **Corrigir**, a etapa já vem escolhida, reenvia.
   - [ ] Chefe: **Aprovar** com "Concluir a etapa/manutenção ao aprovar" marcado → a etapa fica concluída em Ordens de produção.
   - [ ] Repita com um relatório ligado a uma **manutenção** (usuário de Manutenção).
   - [ ] Administração e TI: veem "Aprovar relatórios" com os de todos os setores.
   - [ ] Financeiro e Almoxarifado: não veem nada de relatórios.
   - [ ] Celular: envie um relatório pelo celular (**não deu para testar aqui com aparelho de verdade**).
6. Se quiser voltar como estava: a cópia do banco feita no passo 3 está em
   `PASTA_INSTALADA\backups\`.

O que **não** foi testado neste computador: outro computador Windows, celular
de verdade, as Edge Functions rodando (esta etapa não mexe nelas) e o relatório
ligado a manutenção pelo navegador (está coberto pelo teste do banco, caso 8 e 9).
