# Instalação no Windows

## Antes de começar

O repositório contém o código-fonte; ele não oferece um instalador `.exe`. O pacote offline que existe na pasta de distribuição chama-se `Vacuum-Center-Offline.zip`. Ele também não instala o Docker nem o Node.js.

Para usar esse pacote, o computador precisa de Windows, Node.js 20 ou superior e Docker Desktop. Na primeira inicialização, o Docker precisa baixar as imagens dos serviços do Supabase, então é necessária uma conexão com a internet. Depois disso, o banco local e os dados ficam no computador que está executando o sistema.

Baixe o [Node.js](https://nodejs.org/) e o [Docker Desktop para Windows](https://www.docker.com/products/docker-desktop/) somente dos sites oficiais. Instale os dois e reinicie o computador se o instalador solicitar.

## Abrir o sistema

1. Baixe `Vacuum-Center-Offline.zip` do local compartilhado pela empresa e extraia todos os arquivos. Não execute o sistema dentro do ZIP.
2. Abra o Docker Desktop e aguarde até ele indicar que está em execução.
3. Na pasta extraída, abra a pasta `vacuum-center-gestao`.
4. Dê dois cliques em `Iniciar.cmd`. Mantenha a janela preta aberta enquanto usa o sistema.
5. O navegador deve abrir em `http://localhost:5173`. Se não abrir, copie esse endereço para o navegador.

Na primeira execução, aguarde o Docker concluir o download e a inicialização dos serviços. Isso pode levar alguns minutos. O computador precisa permanecer ligado, com o Docker e a janela de inicialização abertos.

## Primeiro acesso de administrador

O sistema não cria uma conta de administrador automaticamente. A pessoa responsável pela implantação deve criar a primeira conta no painel local do Supabase, em `http://localhost:55323`, na área **Authentication > Users > Add user**, e marcar a confirmação automática. Depois, deve ajustar o e-mail em `scripts/bootstrap-admin.sql` e executar esse SQL no editor do painel.

Essa etapa exige acesso ao painel e edição de SQL. Combine-a com a pessoa que preparou a instalação antes de entregar o computador à dona da empresa. Os demais usuários entram por convite criado dentro do sistema.

## Se algo não funcionar

- **“Docker não encontrado” ou o banco não inicia:** abra o Docker Desktop, espere ficar pronto e tente novamente. O Docker Desktop não está dentro do ZIP.
- **“Node não encontrado”:** instale o Node.js 20 ou superior e feche e reabra o terminal ou o Windows antes de tentar de novo.
- **O navegador não abre:** confira se a janela `Iniciar.cmd` continua aberta e tente `http://localhost:5173`.
- **Porta ocupada:** feche outra janela do Vacuum Center que esteja em execução e tente novamente.
- **Falha no primeiro download:** confira a internet e tente iniciar novamente. Não apague pastas ou volumes do Docker; eles podem conter os dados locais.
- **Não aparece a tela de login ou a conta não entra:** peça à pessoa responsável pela implantação para conferir a primeira conta de administrador e a inicialização do banco.

## Limites importantes

O modo offline mantém o banco de dados naquele computador. Ele não sincroniza automaticamente informações com outros computadores. E-mail externo e recursos de catálogo online dependem de internet. Faça cópias de segurança do banco antes de trocar de computador ou reinstalar o Docker.

O ZIP atual é um pacote de execução local, não um instalador de um clique. A empresa ainda precisa publicar um link de download fácil de encontrar e preparar a conta inicial antes de entregar o sistema à usuária.