# Plano de testes

## A. Automatizados

### A1. Autorização no banco — `npm run db:test`
Executa `supabase/tests/rls_smoke.sql` dentro de uma transação (tudo é desfeito ao final).

| # | Cenário | Resultado esperado |
|---|---|---|
| 1 | Produção consulta OPs, materiais, pedidos, auditoria e perfis | Vê OPs; 0 linhas nos demais; só o próprio perfil; painel sem bloco de estoque |
| 2 | Produção inicia etapa 6 com a 5 em andamento | Recusado; após concluir a 5, a 6 inicia e gera histórico |
| 3 | Produção tenta lançar movimentação de estoque | Recusado |
| 4 | Estoque lança saída, estoura saldo, edita saldo direto, altera movimentação | Saída ok; demais recusados; alerta crítico listado |
| 5 | Cliente consulta pedidos | Só via portal; pedido de outro cliente = “não encontrado”; sem notas internas |
| 6 | Conta PENDING | Sem permissões, sem dados, não altera o próprio status |
| 7 | Vendas libera item para produção | OP criada com 8 etapas; duplicação recusada; RPC administrativa negada |
| 8 | Admin tenta apagar auditoria, ler `token_hash`, remover `users.manage` | Todos recusados |
| 9 | Ciclo do convite | Domínio externo recusado; 1º uso aceito, 2º recusado; PENDING → aprovado → arquivado → restaurado; ator registrado |
| 10 | Usuário suspenso com token ainda válido | 0 linhas |
| 11 | Anônimo | Só configurações públicas |

### A2. Unitários — `npm test`
Menus por permissão (6 casos) e validações (6 casos).

## B. Manuais (ambiente de homologação)

| ID | Passos | Esperado |
|---|---|---|
| M01 | Login com senha errada 3× | “E-mail ou senha incorretos.” sem indicar se o e-mail existe |
| M02 | “Esqueci minha senha” com e-mail inexistente | Mesma mensagem de sucesso |
| M03 | Abrir link de recuperação, salvar senha, reabrir o link | 2ª vez: “Link indisponível” |
| M04 | Convidar `fulano@gmail.com` como Produção | Erro pedindo e-mail corporativo |
| M05 | Aceitar convite, tentar reutilizar o link | “Link de convite inválido, expirado ou já utilizado” |
| M06 | Reenviar convite e usar o link antigo | Link antigo recusado |
| M07 | Usuário PENDING faz login | Tela “Aguardando aprovação”, sem menu |
| M08 | Suspender usuário com sessão aberta | Próxima ação dele falha; novo login: “acesso suspenso” |
| M09 | Arquivar e restaurar | Login bloqueado e depois liberado; pedidos/etapas dele continuam visíveis |
| M10 | Usuário de Estoque digita `/pedidos` na URL | Redireciona para “Acesso não permitido” |
| M11 | Remover `orders.read` de Vendas na matriz | Menu some ao recarregar; API passa a negar |
| M12 | Teclado apenas: login, abrir modal, fechar com Esc | Foco visível, foco preso no diálogo e devolvido ao fechar |
| M13 | Leitor de tela no formulário de convite com erro | Mensagem de erro anunciada (`role="alert"`, `aria-describedby`) |
| M14 | Zoom 200% e largura 360 px | Layout utilizável, menu vira gaveta |
| M15 | Enviar 101 leituras ao `ingest-readings` / chave inválida | 400 / 401 |
| M16 | Configurações › Enviar e-mail de teste | Recebido (ou erro claro se SMTP não configurado) |

## C. Critérios de aceitação (do relatório técnico)

- 100% dos casos de autorização (A1 + M10/M11) aprovados antes de liberar convite, aprovação ou arquivo.
- 100% das reutilizações de link expirado, revogado ou consumido recusadas (A1-9, M03, M05, M06).
- Nenhuma conta arquivada inicia sessão; restauração devolve acesso sem perder histórico (A1-9, M09).
- Toda decisão de convite/aprovação/arquivo/restauração registra ator, data, resultado e objeto (A1-9, tela de Auditoria).
