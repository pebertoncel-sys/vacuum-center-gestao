# Novidades do sistema

Lista das atualizações publicadas. O sistema instalado confere esta página do GitHub
em **Configurações › Atualizações › Verificar agora**.

## 11/12/2026
- **Rede de bancos de dados**: quem instalar o sistema numa máquina nova pode transformá-la em mais um banco da rede. O instalador pergunta o endereço da máquina principal e a **senha da rede**, que a TI define em Configurações › Sincronizar Dados (fica guardada protegida no banco, nunca no GitHub; sem a senha, a máquina fica como sistema separado e não vê nenhum dado). A máquina nova apaga os dados de exemplo, recebe tudo da principal (inclusive as contas, que passam a entrar nela) e passa a enviar e receber dados sempre que estiver online. Numa máquina já instalada, dá para entrar pela tela **Entrar numa rede de bancos**.
- **Principal fora do ar**: cada máquina da rede continua funcionando com o próprio banco, e as máquinas trocam dados entre si; quando a principal volta, tudo é enviado para ela.
- **Salários e jornadas** agora também circulam entre as máquinas da rede.
- **Só a TI** cuida da rede de bancos (aba Sincronizar Dados), e recebe um aviso quando uma máquina nova entra.
- **Ponto em menu simples**: a tela de Ponto do funcionário agora mostra três botões grandes — **Entrada ou saída**, **Intervalo** e **Consultar horas trabalhadas** — e cada um abre a sua página. Em Entrada ou saída e em Intervalo o sistema avisa se a pessoa ler o QR code errado.
- **Senha dos totens protegida**: agora a senha de cada totem fica guardada de forma que ninguém consegue ver (nem a TI); a tela mostra "Protegida" e, se esquecer, é só mudar. Anote a senha ao criar. Os tablets já ligados continuam funcionando.
- **Aviso antes de desligar o link da internet**: em Configurações › Rede e celulares, se um totem de ponto estiver usando o link pela internet, o sistema avisa antes de desativar (senão o totem mostra "Sem conexão").
- **Firewall mais fechado**: o Node.js e o Docker deixaram de ficar liberados em qualquer porta; agora só a porta do app (5173) fica aberta para a rede. O compartilhamento de arquivos do Windows fica bloqueado no Wi-Fi (rede pública). A cópia antiga da apresentação (porta 8080) foi desligada; o apresentacao.ps1 liga de novo quando precisar.
- **"Meus pedidos" só para clientes**: o item do Portal do Pedido some do menu de quem não é cliente; quem abrir o endereço vê uma explicação e o atalho para Pedidos.
- **App mais leve no celular**: as bibliotecas ficam em arquivos separados, que o celular guarda; a cada atualização ele baixa só o código do app (cerca de 60 KB em vez de 160 KB).
- **Revisão de segurança**: o banco de dados, o painel do Supabase e os serviços internos (portas 55320–55329) agora ficam bloqueados no Firewall do Windows para outros aparelhos da rede (o app continua pela porta 5173; o instalador já aplica isso). Visitantes sem login perderam qualquer acesso a tabelas (só a tela de entrar como totem continua aberta) e ninguém do app consegue mais apagar uma tabela inteira de uma vez. O servidor do app passou a mandar proteções do navegador (contra o sistema ser aberto escondido dentro de outro site).
- **Totem sem conexão**: a tela agora explica o que conferir (Wi-Fi da empresa, computador do sistema ligado ou link pela internet ligado).
- **Entrar como totem: escolher o totem**: agora o tablet primeiro escolhe qual totem ele é (ex.: Entrada da fábrica) e depois digita a senha daquele totem. O tablet lembra o último totem escolhido. Dois totens podem ter a mesma senha.
- **Senhas dos totens também em Configurações › Segurança**: além de Funcionários › Ponto › Totens, a TI pode ver e mudar a senha dos totens de ponto na aba Segurança das Configurações.
- **Tema escuro**: a janela de fotos e 3D das máquinas (Painel › Estúdio de máquinas) agora fica escura; antes ficava branca e o título sumia.
- **Entrar como totem só com senha**: na tela de entrar há o botão **"Entrar como totem"**, que pede só a senha do totem (sem e-mail). O tablet passa a mostrar só os dois QR codes do ponto, sem a conta de ninguém aberta.
  - A senha de cada totem é definida pela Administração ou pela TI em Funcionários › Ponto › Totens, que podem **ver a senha** (botão do olho) e **mudar quando precisar**. Ao mudar, os tablets daquele totem saem na hora e pedem a senha nova.
  - Proteção contra chute: depois de 10 senhas erradas, a entrada de totem fica bloqueada por 15 minutos (os tablets já ligados continuam funcionando).
- **Tema escuro**: nas tabelas (ex.: Usuários), a linha em que o mouse passa fica azul-escura com um leve contorno azul, em vez de ficar branca e apagar o texto.
- **Totem de ponto** (Funcionários › Ponto › Totens): tablet fixo que mostra os dois QR codes **sem a conta de ninguém aberta**.
  - Administração e TI criam um totem com um nome (ex.: "Entrada da fábrica") e ativam o tablet de dois jeitos: pelo botão "Transformar este aparelho em totem" (a conta sai do tablet na hora) ou lendo o QR code de ativação com a câmera do tablet.
  - O totem não abre o sistema, não vê dados, não marca ponto e não muda nada: só mostra os QR codes da hora, com relógio, deitado ou em pé.
  - Se o tablet sumir ou for mexido, é só **Desativar**: ele para de mostrar os QR codes em até 1 minuto. A lista mostra quando cada totem se conectou pela última vez.
- **Ponto por QR code** (Funcionários › Ponto): registro de presença com dois QR codes, **Trabalho** e **Intervalo**, que mudam sozinhos a cada hora (foto antiga não vale).
  - O funcionário aponta a câmera do celular para o QR code e o sistema registra a entrada, o início do intervalo, a volta e a saída, no nome dele. No Android também dá para usar o botão "Bater ponto" dentro do app.
  - Botão **Tela do ponto**: abre os dois QR codes em tela cheia, com relógio, para deixar num tablet ou monitor na entrada.
  - Cada funcionário vê o próprio ponto na tela Ponto e no **Meu perfil**.
  - **Administração e TI** veem quem está trabalhando agora, as horas trabalhadas, os dias trabalhados, as faltas e o saldo de horas de cada um, por período, e podem exportar a planilha.
  - Só Administração e TI corrigem uma marcação errada (mudar horário ou tipo, anular ou lançar uma que faltou), sempre com motivo. A correção **não muda o salário**, o horário original fica guardado e o funcionário recebe um aviso.
  - As faltas contam a partir de hoje, nos dias da jornada cadastrada de cada funcionário (sem jornada cadastrada: segunda a sexta, 8 horas).

## 10/12/2026
- **Modo escuro 100% Vacuum Center**: o modo escuro deixou de usar a logo e as cores do SENAI (preto e vermelho). Agora usa a logo branca da Vacuum Center e o azul-marinho e o azul da marca, em todas as telas, no celular e no computador. O interruptor passou a se chamar "Modo claro / Modo escuro". Quem já usava o escuro continua no escuro, já com o visual novo.
- **Revisão completa do sistema** (celular e computador, tema claro e escuro, todas as telas):
  - Valores no jeito brasileiro: "1.500,50" e "2,5" agora são aceitos em todos os campos de número (antes davam "valor inválido").
  - Datas certas à noite: depois das 21h o sistema gravava a data do dia seguinte. O banco agora usa o horário de Brasília.
  - Excluir rascunho, cancelar pedido, remover item, cancelar pagamento, revogar convite e cancelar tarefa agora perguntam antes, numa janela no visual do sistema.
  - Busca rápida (lupa do topo) também encontra clientes, pedidos, OPs, materiais, moldes e pessoas, e abre a lista já filtrada. A tela de Clientes ganhou caixa de busca.
  - No celular, os avisos aparecem acima da barra de baixo, e as etapas da OP ficam legíveis. O "Voltar" repetido no topo dos detalhes sumiu, e o botão "Excluir selecionados (0)" não aparece mais vazio.
  - Mensagens de erro com números no formato brasileiro ("disponível 25", não "25.000"), e mais textos claros.
- **Mais rápido e sem travar**: corrigida a trava do login que, no celular, podia prender o app numa tela branca ou carregando para sempre depois de ficar em segundo plano. Pedidos ao servidor agora têm tempo limite, e não ficam mais esperando para sempre. O app baixa todas as telas em segundo plano, e a troca de tela fica imediata. Ao voltar para o app, os dados se atualizam sozinhos. Se algo demorar demais, aparece o botão "Recarregar".
- Quadros que filtram mostram um ícone de filtro. No celular, a tela desce até a lista filtrada. Quadros que abrem outra tela mostram a setinha.
- **Sem tela branca**: depois de uma atualização, o app e o navegador se recuperam sozinhos ao voltar ou ao trocar de tela, em vez de ficarem brancos. Se uma tela der erro, só ela mostra o aviso com "Recarregar", e o menu continua funcionando.
- **Tudo clicável**: em todas as telas, tocar numa linha abre o detalhe, o histórico ou a página dela, no celular e no computador. Nos Alertas, o item abre direto em Materiais. Os quadros de números de Alertas, Gastos e Pagamentos filtram a lista, e os de Setores abrem a Equipe. Os avisos de Notificações abrem inteiros.
- No tema escuro, a logo **SENAI** mostra embaixo "Serviço Nacional de Aprendizagem Industrial".
- **Equipe › Editar**: novo bloco **Salário e jornada**. Escolha **CLT** ou **CNPJ (PJ)** (com CNPJ e pagamento mensal ou por hora), horário de entrada e saída, intervalo e dias da semana. O sistema calcula na hora as horas por dia, semana e mês e o **valor da hora**. A lista da Equipe mostra contrato, jornada, valor da hora e tempo de casa. Só quem vê pagamentos enxerga esses dados, e toda mudança vai para a auditoria.
- **Painel**: cada número agora é um atalho. Tocar em "OPs em aberto", "Pedidos em carteira", "Requisições", "Gastos do mês" e outros abre a página certa (cadastros pendentes já abrem filtrados). As linhas das OPs, os setores da equipe e os status dos equipamentos também abrem suas telas.
- Celular: a conversa volta a abrir em tela inteira (a barra de baixo cobria o campo de mensagem e outros botões). No tema escuro, a logo passa a ser a do **SENAI**, e a conversa fica toda escura.
- **Relatórios de trabalho**: cada funcionário da produção, manutenção, eletricista, ferramentaria e assistência técnica registra o que fez (deu certo ou teve problema). O **chefe do setor** confere, aprova ou devolve com uma observação e, ao aprovar, pode concluir a etapa da OP ou a manutenção ligada. TI e Administração acompanham todos.
- Novos setores (Financeiro, Eletricista geral, Ferramentaria, Assistência técnica, Almoxarifado) e marcação de **chefe do setor**. O antigo "Administração" passa a se chamar **TI**; o novo **Administração** (para o dono) vê toda a empresa, menos a parte técnica. "Pedidos e Vendas" aparece como **Comercial**.
- Aba **Atualizações** compara a versão do computador com a última do GitHub e mostra se está atualizado ou se vai atualizar.
- Repositório público: a chave do GitHub passou a ser opcional.
- Atualização automática passa a funcionar também no computador que roda direto da pasta do repositório (git).
- Teste: atualização automática conferida (publicada só no GitHub e instalada sozinha).
- App instalável no iPhone, Android, Windows e Linux; listas em cartões e barra inferior no celular; uso sem internet com envio automático depois; ligar/WhatsApp/compartilhar e leitor de etiquetas.
- QR codes gerados pelo próprio sistema (sem Python); QR principal pelo link da internet, com passo a passo para iPhone e Android.
- Aba **Rede e celulares**: quadro **Baixar o aplicativo**, com botão para instalar no aparelho, QR code para o celular e passo a passo para Android, iPhone, Windows e Linux.
- **Painel**: quadro **Baixar o aplicativo** para todos os usuários (QR code para o celular, botão de instalar e passo a passo por aparelho).
- **Chefe do setor** passa a valer: ganha ver a equipe, os relatórios e o histórico, e aparece como "Chefe do setor" no perfil e no menu. Em Regras de acesso, a opção **Só o chefe do setor** ajusta esses extras por setor.
- **Funcionários**: a Equipe mostra quem é **chefe do setor**, e Setores e áreas lista a equipe de cada área com o chefe em destaque.
- Nova guia **Tarefas**: o chefe do setor atribui tarefas com descrição, prazo (anos, meses, dias, horas e minutos) e anexos/fotos; o funcionário recebe aviso no aplicativo e marca **Feito**; quem enviou pode mudar o prazo, reabrir ou cancelar. Botão **Tarefa** também em Funcionários › Equipe.
- Nova guia **Mensagens**: conversa direta com qualquer pessoa da empresa e canal **Geral** para todos, com aviso de mensagem nova. Dá para anexar fotos, arquivos, documentos e **links**. Tarefas e relatórios de trabalho também aceitam arquivos, fotos e links.
- **Mensagens mais rápidas**: carrega só as mensagens novas, mostra a sua na hora, separa por dia, tem "Ver mensagens anteriores" e um contador de não lidas no menu.
- Nova aba **Armazenamento** em Configurações (só TI): mostra o disco (usado, livre e total), o tamanho do banco, dos anexos, do Docker e dos backups, e permite limpar arquivos soltos, avisos lidos, anexos e mensagens antigas, versões antigas do Docker e backups antigos. Tudo fica no histórico.
- **Celular reformado**: barra do topo com o nome da tela e botão voltar, menu em tela cheia com ícones grandes e busca, Painel com atalhos grandes e números em 2 colunas, barra de baixo com contadores de mensagens e tarefas, conversa em tela cheia e abas que não quebram linha. No computador nada mudou.
- **Equipamentos**: agora dá para cadastrar (**Novo equipamento**), **Editar** e **Excluir** equipamentos, para quem tem permissão de editar equipamentos. Equipamento com custo lançado em OP não é excluído (mude o status para Parada).
- **Celular e computador**: app instalado abre em **tela cheia** (no navegador do Android, botão de tela cheia no Menu); toques com resposta imediata e telas mais leves no celular; **puxar para atualizar**; **busca rápida** (lupa no topo ou Ctrl+K); clicar na **logo** abre a tela 3D da parceria **Vacuum Center + SENAI**.
- **Celular, avisos e mensagens**: no celular o app entra em **tela cheia** sozinho no primeiro toque (para sair: arraste de baixo para cima e toque em Início; dá para desligar no Menu); avisos novos descem do topo com o tipo (ex.: **Mensagens**), quem mandou e o **texto da mensagem**, e a notificação do celular mostra o mesmo; mensagens podem ser **apagadas de vez** (por quem enviou ou pelo TI), junto com os anexos; a logo abre uma peça **3D de verdade** Vacuum Center + SENAI, que gira e aproxima.
- **Tema e tela cheia**: interruptor animado ao lado do sino troca entre o tema **Vacuum Center** (claro, azul) e o tema **SENAI** (escuro: preto, letras brancas e vermelho), guardado em cada aparelho; app instalado no celular volta a abrir sem cortar a tela e a tela cheia de verdade (que esconde os botões do Android) entra no primeiro toque também no app instalado.
