# Instalação no Windows — passo a passo

Guia para instalar o **Vacuum Center Gestão** em um computador com Windows 10 ou 11 (64 bits).
Esse computador vira o "servidor": guarda o banco de dados e serve o sistema para ele mesmo,
para celulares, tablets e outros computadores.

## O que você precisa

- Windows 10 ou 11, 64 bits, com **virtualização ativada** na BIOS (quase todo PC atual já vem assim).
- 8 GB de memória (recomendado) e uns 15 GB livres no disco.
- Internet **na primeira instalação** (para baixar o Docker e o banco). Depois funciona sem internet.
- Ser administrador do Windows (só para instalar o Docker Desktop).

## Instalação (uma vez só)

1. Baixe o projeto: no GitHub, botão **Code › Download ZIP**. Extraia para uma pasta fixa,
   por exemplo `C:\Vacuum-Center` (não rode de dentro do ZIP).
2. Dê **dois cliques em `INSTALAR.cmd`**. Uma janela mostra cada passo:
   - **[1/8] Node.js** e **[2/8] Docker Desktop:** se faltarem, ele pergunta se pode instalar
     (responda `S`). Depois de instalar o Docker, **reinicie o PC**, abra o Docker Desktop uma vez,
     aceite os termos e **dê dois cliques no `INSTALAR.cmd` de novo** — ele continua de onde parou.
   - **[3/8] Dependências** e **[4/8] Banco de dados:** na primeira vez pode levar de 10 a 20 minutos.
   - **[6/8] Primeiro administrador:** digite o e-mail, o nome e uma senha com pelo menos 12 caracteres.
     Essa é a conta para entrar no sistema. As outras pessoas você convida depois, dentro do sistema.
   - **[7/8] Atalhos:** responda `S` para o sistema ligar sozinho quando o Windows iniciar.
3. No fim, o sistema abre no navegador: **http://localhost:5173**.

Pode rodar o `INSTALAR.cmd` de novo a qualquer momento: ele não apaga dados nem cria outro administrador.

## Uso no dia a dia

| Atalho na Área de Trabalho | O que faz |
|---|---|
| **Vacuum Center** | Abre o sistema (e liga tudo, se estiver desligado) |
| **Vacuum Center (Terminal)** | Liga tudo mostrando os comandos numa janela (bom para ver erros) |
| **Vacuum Center - Celulares** | Mostra Wi-Fi, endereço e QR code para celulares |
| **Vacuum Center - Desligar** | Desliga servidor e hotspot (os dados ficam salvos) |

Com a opção de ligar junto com o Windows, nada precisa ser feito: um aviso aparece perto do relógio quando o sistema está pronto.

## Celulares, tablets e outros computadores

No sistema, entre como administrador e abra **Configurações › Rede e celulares**:

- **Mesma rede / hotspot:** o PC liga o Hotspot Móvel do Windows. O celular lê o QR code do Wi-Fi,
  conecta e depois lê o QR code do endereço (`http://192.168.137.1:5173`).
- **Qualquer lugar (internet):** instale o **Tailscale** (gratuito, tailscale.com) neste PC, entre na sua conta e
  clique em **Ativar link público**. Gera um endereço `https://...ts.net` que abre em qualquer aparelho, até no 4G.

## Várias unidades (matriz e filiais)

Cada unidade instala o sistema com o `INSTALAR.cmd`. Depois, em **Configurações › Sincronizar Dados**:
na **central**, ative e clique em **Adicionar máquina** para gerar um código; na **filial**, cole o código e ative.
As filiais recebem todos os dados da central e enviam o que fazem. Use o Tailscale nas duas para ligar locais diferentes.

## E-mail (opcional)

Para enviar convites e "esqueci minha senha" pelo Gmail: gere uma **senha de app** em
https://myaccount.google.com/apppasswords e rode `windows\configurar-email.ps1`
(clique com o botão direito › Executar com o PowerShell). Ajuste o e-mail remetente em `supabase\config.toml` (`[auth.email.smtp]`).

## Se algo der errado

- **"O Docker não respondeu":** abra o Docker Desktop, espere aparecer *Engine running* e rode o `INSTALAR.cmd` de novo.
- **"Virtualização desativada" no Docker:** ative *Intel VT-x* / *AMD-V* (SVM) na BIOS do PC.
- **O site não abre:** use o atalho **Vacuum Center (Terminal)** e veja a mensagem em vermelho; os registros ficam na pasta `logs`.
- **Celular não conecta no hotspot:** use senha só com letras e números e banda 2,4 GHz em Configurações do Windows › Hotspot móvel.

## Regras importantes (para pessoas e para assistentes de IA)

- Os dados ficam nos volumes do Docker `supabase_db_<projeto>` e `supabase_storage_<projeto>`.
  **Nunca rode `supabase db reset`, `npm run db:reset` nem apague esses volumes** — isso apaga tudo.
- Para reiniciar o banco sem perder dados: `npx supabase stop` e depois `npx supabase start`.
- A senha do e-mail fica em `supabase\.env`, que não vai para o GitHub. Não a coloque em outros arquivos.
- Instalação sem perguntas (automação): defina `VC_ADMIN_EMAIL`, `VC_ADMIN_NOME`, `VC_ADMIN_SENHA`,
  `VC_AUTOSTART=S` e `VC_INSTALAR_PROGRAMAS=S` antes de rodar `windows\instalar.ps1`.
