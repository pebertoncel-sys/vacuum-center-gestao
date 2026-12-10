# Vacuum Center Gestão

Sistema de gestão da Vacuum Center: produção, estoque, pedidos, clientes, manutenção e equipe.
Funciona no computador da empresa e pode ser aberto em celulares, tablets e outros computadores.

## Como instalar (Windows 10 ou 11)

1. Nesta página, clique no botão verde **Code** e depois em **Download ZIP**.
2. Abra a pasta **Downloads**, clique com o botão direito no arquivo baixado e escolha **Extrair Tudo...** → **Extrair**.
3. Na pasta extraída, dê **dois cliques em `INSTALAR`**.
   - Se aparecer **"O Windows protegeu o computador"**, clique em **Mais informações** → **Executar assim mesmo**.
4. Deixe a janela trabalhando. Ela faz tudo sozinha e só para em dois momentos:
   - **Autorização do Windows** ("Deseja permitir...?"): clique em **Sim**. Isso só acontece se o computador ainda não tiver o Docker. Depois o computador reinicia e a instalação **continua sozinha**.
   - **Sua conta**: digite seu e-mail, seu nome e uma senha (mínimo de 12 caracteres).
5. Pronto: o sistema abre no navegador. Depois é só usar o ícone **Vacuum Center** da Área de Trabalho.

A primeira instalação precisa de internet e leva de 20 a 40 minutos (baixa uns 3 GB). Depois, o sistema funciona mesmo sem internet e liga sozinho quando o computador liga.

## Depois de instalado

| Ícone na Área de Trabalho | Para que serve |
|---|---|
| **Vacuum Center** | Abre o sistema |
| **Vacuum Center - Celulares** | Mostra o Wi-Fi e o QR code para abrir no celular |
| **Vacuum Center - Desligar** | Desliga o sistema (os dados ficam guardados) |
| **Vacuum Center (Terminal)** | Para suporte: liga mostrando o que está acontecendo |

- **Celulares e tablets:** no sistema, vá em **Configurações › Rede e celulares**.
- **Outras unidades / outros computadores com dados próprios:** **Configurações › Sincronizar Dados**.

## Precisa de ajuda?

- **Pediu senha de administrador:** chame quem cuida dos computadores da empresa para digitar.
- **Deu erro:** dê dois cliques em `INSTALAR` de novo. Ele continua de onde parou e não apaga nada.
- **Docker falou em "virtualização":** ela precisa ser ativada na BIOS do computador (peça ao técnico).

Guia completo: [`sistema/docs/INSTALACAO-WINDOWS.md`](sistema/docs/INSTALACAO-WINDOWS.md) · Documentação técnica: [`sistema/README.md`](sistema/README.md)

> Os dados da empresa **não** ficam no GitHub: uma instalação nova começa vazia. Para levar os dados, use **Sincronizar Dados** ou o pacote completo.
