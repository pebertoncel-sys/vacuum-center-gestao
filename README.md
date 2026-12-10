# Vacuum Center — Sistema Web de Gestão Industrial

Painel para acompanhamento operacional da produção de termoformadoras (Vacuum Forming), seladoras de blister, moldes e ferramental, com **controle de acesso por setor (RBAC)** aplicado no banco de dados.

| Camada | Tecnologia |
|---|---|
| Frontend | React 18 + TypeScript + Vite, Tailwind CSS, React Router, TanStack Query, React Hook Form + Zod |
| Backend | Supabase: Auth, PostgreSQL com Row Level Security, RPCs (`plpgsql`) e Edge Functions (Deno) |
| Hospedagem | Qualquer host estático com HTTPS (há `vercel.json` com cabeçalhos de segurança) |

---

## Quer usar o sistema? (Windows)

**Instalação com um duplo clique:** baixe o repositório (botão **Code › Download ZIP** ou `git clone`), extraia numa pasta e dê dois cliques em **`INSTALAR.cmd`**. Ele faz tudo, nesta ordem, mostrando cada passo:

1. instala o **Node.js** e o **Docker Desktop** se faltarem (pede confirmação; o Docker pede reiniciar o PC uma vez);
2. instala as dependências e sobe o **banco de dados local** (na 1ª vez baixa ~2 GB de imagens);
3. prepara o site, pede **e-mail, nome e senha do primeiro administrador**;
4. cria os atalhos na Área de Trabalho e, se você quiser, liga o sistema junto com o Windows.

Depois: o sistema abre em `http://localhost:5173`. Celulares, tablets e outros computadores entram pela aba **Configurações › Rede e celulares** (hotspot do PC com QR code, ou link pela internet com Tailscale). Várias unidades trocam dados pela aba **Configurações › Sincronizar Dados**.

Guia completo, em linguagem simples, com solução de problemas: [`docs/INSTALACAO-WINDOWS.md`](docs/INSTALACAO-WINDOWS.md).

> **Os dados não ficam no GitHub.** Uma instalação nova começa vazia. Para levar os dados de uma instalação existente, use o pacote completo (ZIP com cópia do banco) ou conecte a nova máquina como filial em **Sincronizar Dados**.

## 1. Módulos

| Setor | Rotas | O que faz |
|---|---|---|
| **Autenticação** | `/login`, `/esqueci-senha`, `/redefinir-senha`, `/cadastro-funcionario?token=` | Login corporativo, recuperação por link de uso único, cadastro somente por convite |
| **Administração** | `/admin/usuarios`, `/admin/auditoria`, `/admin/configuracoes` | Convites, aprovação manual, suspensão, arquivamento/restauração, troca de papel; trilha de auditoria imutável; políticas de segurança, SMTP e matriz de permissões |
| **Produção** | `/producao`, `/producao/ordens/:id`, `/producao/equipamentos` | Ordens de produção com 8 etapas padrão, avanço sequencial com histórico; monitoramento de termoformadoras/seladoras (ciclos/min, temperatura, vácuo, refugo, disponibilidade) |
| **Estoque e Ferramental** | `/estoque/materiais`, `/estoque/alertas`, `/estoque/ferramental` | Entradas/saídas/ajustes com saldo transacional; alertas de reposição (baixo/crítico); moldes e ferramentas com rastreio de localização |
| **Pedidos e Vendas** | `/pedidos`, `/pedidos/:id`, `/clientes` | Pedidos do cadastro à entrega; “Liberar para produção” cria a OP vinculada ao item |
| **Portal do Pedido** | `/portal`, `/portal/pedido/:id` | Cliente externo acompanha **apenas os próprios pedidos**, etapa por etapa |
| **Manutenção e Suporte** | `/manutencao/maquinas`, `/manutencao/cronograma` | Fichas técnicas (automáticas, semiautomáticas, seladoras), parque instalado com histórico; agenda de preventivas/corretivas com laudo |
| **Requisições de materiais** | `/estoque/requisicoes` | Pedido de até 30 itens (opcionalmente vinculado a uma OP); fluxo Pendente → Aprovada → Em separação → Concluída/Cancelada; o saldo só é baixado na conclusão; alerta de saldo insuficiente |
| **Funcionários** | `/funcionarios`, `/funcionarios/setores`, `/funcionarios/funcoes`, `/funcionarios/pagamentos` | Vínculo do funcionário (setor, função, admissão); setores/áreas hierárquicos com responsável e contagem; catálogo de funções; pagamentos (dados restritos) |
| **Financeiro** | `/gastos`, `/custos`, `/relatorios` | Gastos por categoria/setor/OP com gráfico; centro de custos por OP (materiais × custo unitário, mão de obra, energia, outros), calculado no banco; 9 relatórios com exportação CSV |
| **Conta** | `/notificacoes`, `/perfil` | Central de notificações automáticas (estoque baixo, requisições, pagamentos, cadastros pendentes) com contador no menu; perfil com setor, função e pagamentos próprios |

> Os módulos Requisições, Funcionários, Financeiro e Conta foram adaptados do protótipo `vacuum-center.vercel.app` por engenharia reversa. Detalhes em [`docs/ENGENHARIA_REVERSA.md`](docs/ENGENHARIA_REVERSA.md).

## 2. Arquitetura

```
 Navegador (React SPA)                       Supabase
 ┌─────────────────────────┐   HTTPS/JWT   ┌──────────────────────────────────────────┐
 │ Menus e rotas filtrados │──────────────▶│ PostgREST ─▶ PostgreSQL                  │
 │ por permissão (UX)      │               │   • RLS em 22 tabelas (has_permission)   │
 │                         │               │   • RPCs SECURITY DEFINER com checagem   │
 │ anon key apenas         │               │   • Triggers de auditoria (append-only)  │
 └───────────┬─────────────┘               │                                          │
             │ functions.invoke            │ Edge Functions (service_role, só aqui)   │
             └────────────────────────────▶│   invitations · accept-invitation        │
                                           │   admin-users · smtp-test · ingest-readings
                                           │ Auth (senha, recuperação, ban de login)  │
                                           └──────────────────────────────────────────┘
```

**Princípio central:** o frontend só *esconde* o que o usuário não pode usar. Quem **autoriza** é o banco — toda tabela tem RLS e toda RPC verifica a permissão. Um usuário que chame a API diretamente, sem a interface, recebe exatamente o mesmo “não”.

### Como o RBAC funciona

1. `profiles.role` define o setor; `role_permissions` mapeia setor → permissões (`production.read`, `orders.write`…).
2. `private.has_permission('x')` só retorna verdadeiro para perfis **ACTIVE**. Suspender/arquivar corta o acesso na próxima requisição, mesmo com token válido.
3. As políticas RLS usam `(select private.has_permission('x'))` (avaliação única por consulta).
4. `get_my_access()` devolve perfil + permissões ao frontend, que monta menu (`src/lib/navigation.ts`) e rotas (`src/App.tsx`) a partir da mesma lista. Páginas são carregadas sob demanda: quem não tem a permissão nem baixa o código do módulo.
5. A matriz é editável em **Administração › Configurações › Regras de acesso** (o papel admin não pode perder `users.manage`/`settings.manage`).

Matriz padrão: [`docs/MATRIZ_RBAC.md`](docs/MATRIZ_RBAC.md) · Segurança detalhada: [`docs/SEGURANCA.md`](docs/SEGURANCA.md)

### Ciclo de vida da conta

```
 convite (token 256 bits, hash SHA-256, validade configurável)
      │  e-mail corporativo
      ▼
 aceite (uso único, atômico) ──▶ PENDING ──aprovar──▶ ACTIVE ◀──reativar── SUSPENDED
                                    │                  │  └──suspender──────▲
                                    └──arquivar──▶ ARCHIVED ◀──arquivar──┘
                                                      └──restaurar──▶ ACTIVE
```
Arquivar **bloqueia o login** (ban no Supabase Auth) e preserva perfil, pedidos, etapas e auditoria. Nada é apagado.

## 3. Como rodar localmente

Pré-requisitos: Node 20+, [Supabase CLI](https://supabase.com/docs/guides/cli), Docker.

```bash
npm install
supabase start                      # sobe Postgres, Auth, Studio e Inbucket (e-mails locais)
supabase db reset                   # SÓ em desenvolvimento: APAGA o banco e aplica migrations + seed
cp .env.example .env.local          # cole a anon key exibida pelo `supabase start`
cp supabase/functions/.env.example supabase/functions/.env
npm run functions:serve             # Edge Functions (em outro terminal)
npm run dev                         # http://localhost:5173
```

**Em uma instalação de verdade, use o `INSTALAR.cmd`** (cria o administrador sem precisar do Studio).

**Primeiro administrador (manual):** crie o usuário em Studio (http://localhost:54323) › Authentication › Add user (auto-confirmar), ajuste o e-mail em `scripts/bootstrap-admin.sql` e execute no SQL Editor. A partir daí todos os acessos são criados por convite. Em desenvolvimento, os e-mails caem no Inbucket (http://localhost:54324).

> O domínio corporativo padrão é `vacuumcenter.com.br` (Configurações › Segurança). Ajuste antes de convidar.

## 4. Produção

1. `supabase link --project-ref <ref>` e `supabase db push` (migrations).
2. `supabase functions deploy` e `supabase secrets set --env-file supabase/functions/.env` (`APP_ORIGINS`, `APP_PUBLIC_URL`, `SMTP_PASSWORD`).
3. No painel do Supabase › Authentication: **desative cadastro público**, mínimo de senha 12, JWT de 15 min, SMTP próprio, template de recuperação de `supabase/templates/recovery.html` e Site URL = domínio do sistema.
4. Build do frontend (`npm run build`) com `VITE_SUPABASE_URL` (https) e `VITE_SUPABASE_ANON_KEY`. **Nunca** exponha a `service_role`.
5. SMTP: as Edge Functions bloqueiam as portas 25 e 587 — use **465 (SMTPS)**.

## 5. Testes

| Comando | O que verifica |
|---|---|
| `npm run db:test` | 11 + 7 cenários de autorização no banco real (`rls_smoke.sql` e `modules_smoke.sql`: requisições, custos, pagamentos, notificações, relatórios): isolamento entre setores, portal por cliente, conta pendente/suspensa sem acesso, token de convite de uso único, aprovação/arquivamento/restauração, auditoria imutável, `token_hash` ilegível, anônimo isolado |
| `npm test` | Menus por permissão (privilégio mínimo na interface) e validações de formulário (e-mail, senha, CNPJ, movimentação) |
| `npm run typecheck` / `npm run build` | Tipagem estrita e build de produção |

Plano completo com casos manuais: [`docs/PLANO_DE_TESTES.md`](docs/PLANO_DE_TESTES.md).

## 6. Estrutura

```
supabase/
  migrations/   0001 base · 0002 identidade/RBAC/auditoria · 0003 convites · 0004 catálogo/vendas
                0005 produção/equipamentos · 0006 estoque/ferramental · 0007 manutenção
                0008 RLS · 0009 RPCs · 0010 triggers de auditoria
                0011 funcionários, financeiro, requisições, notificações e relatórios
  functions/    invitations · accept-invitation · admin-users · smtp-test · ingest-readings · _shared
  tests/        rls_smoke.sql
  seed.sql      dados FICTÍCIOS de demonstração
src/
  auth/         AuthProvider (sessão, permissões, timeout de inatividade) e guards (RequireAuth, RequirePermission, Can)
  lib/          cliente Supabase, navegação/RBAC, validação Zod, rótulos pt-BR, formatação
  components/   layout (AppShell, AuthLayout) e UI acessível (Field, Modal <dialog>, Toast aria-live…)
  pages/        auth · admin · producao · estoque · vendas · portal · manutencao
```

## 7. Pontos que dependem de validação com a Vacuum Center

Coerente com o relatório técnico da equipe, estes itens estão **implementados como proposta**, aguardando confirmação da empresa:

- **Dados das máquinas:** quais variáveis acompanhar (o modelo atual usa ciclos/min, temperatura de aquecimento, vácuo, peças produzidas/refugadas e status), origem e frequência. A Edge Function `ingest-readings` define o contrato para um gateway (CLP/IoT) enviar leituras autenticadas por chave de dispositivo; até lá, há lançamento manual.
- **Aprovação manual** após o cadastro: ativada por padrão, pode ser desligada em Configurações.
- **SSO (Microsoft/Google):** não implementado; o Supabase Auth suporta OAuth/SAML caso a empresa confirme essa política.
- **Etapas de fabricação:** as 8 etapas padrão são sugestão editável em Configurações › Geral.
- Os dados do `seed.sql` são fictícios e não representam clientes, modelos ou leituras reais.
