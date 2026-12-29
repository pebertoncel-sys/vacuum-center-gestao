# Vacuum Center Gestao - instalacao automatica no Windows.
# Chamado pelo INSTALAR.cmd (raiz da pasta baixada). Pode rodar de novo quantas vezes quiser: nao apaga dados.
#
# O que faz sozinho:
#   - copia o sistema para "%USERPROFILE%\Vacuum Center" (a pasta baixada pode ser apagada depois);
#   - baixa o Node.js para dentro da pasta do sistema (nao precisa de administrador);
#   - baixa e instala o Docker Desktop (pede UMA autorizacao do Windows) e continua sozinho depois de reiniciar;
#   - liga o banco, cria o primeiro administrador, cria os atalhos e liga o sistema junto com o Windows.
#
# Variaveis opcionais (automacao / testes):
#   VC_ADMIN_EMAIL, VC_ADMIN_NOME, VC_ADMIN_SENHA  primeiro administrador sem perguntas
#   VC_PASTA_DESTINO   outra pasta de instalacao     VC_NO_LUGAR=1   instala na propria pasta
#   VC_AUTOSTART=N     nao ligar junto com o Windows VC_SEM_ATALHOS=1  VC_NAO_INICIAR=1
#   VC_NODE_PORTATIL=1 usa o Node.js baixado mesmo se o PC ja tiver um
#   VC_REDE_SUBSTITUIR=TROCAR  maquina que ja tem dados: troca pelos do central (com backup)
#   VC_REDE_ENDERECO, VC_REDE_SENHA, VC_REDE_NOME  entra na rede de bancos sem perguntas (VC_REDE_ENDERECO=nao: maquina independente)
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
$Host.UI.RawUI.WindowTitle = 'Vacuum Center - instalacao'
$TOTAL = 8

function Passo($n, $t) { Write-Host ''; Write-Host "[$n/$TOTAL] $t" -ForegroundColor Cyan }
function Ok($t)    { Write-Host "  OK  $t" -ForegroundColor Green }
function Info($t)  { Write-Host "      $t" }
function Aviso($t) { Write-Host "  !   $t" -ForegroundColor Yellow }
function Falha($t) {
    Write-Host ''; Write-Host "  ERRO: $t" -ForegroundColor Red
    Write-Host '  Depois de resolver, de dois cliques no INSTALAR.cmd de novo. Nada do que ja foi feito se perde.'
    exit 1
}
function Atualizar-Path {
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
    if ($script:nodeDir) { $env:Path = "$script:nodeDir;$env:Path" }
}
function Baixar($url, $destino) {
    try { Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $destino -ErrorAction Stop } catch { Falha "Nao foi possivel baixar $url. Confira a internet. ($($_.Exception.Message))" }
}
function Docker-Pronto { docker info --format '{{.ServerVersion}}' *> $null; return ($LASTEXITCODE -eq 0) }

Write-Host ''
Write-Host '  ==============================================' -ForegroundColor White
Write-Host '     VACUUM CENTER GESTAO - INSTALACAO' -ForegroundColor White
Write-Host '  ==============================================' -ForegroundColor White
Write-Host '  Deixe esta janela aberta. Ela avisa quando terminar.'

# 1) Pasta do sistema -------------------------------------------------------------------------------
Passo 1 'Pasta do sistema'
$origem = [IO.Path]::GetFullPath((Split-Path -Parent $PSScriptRoot))      # ...\sistema
$raizOrigem = Split-Path -Parent $origem
if ($env:VC_NO_LUGAR -eq '1' -or (Test-Path (Join-Path $raizOrigem '.git'))) { $raiz = $raizOrigem }
elseif ($env:VC_PASTA_DESTINO) { $raiz = [IO.Path]::GetFullPath($env:VC_PASTA_DESTINO) }
else { $raiz = Join-Path $env:USERPROFILE 'Vacuum Center' }
$proj = Join-Path $raiz 'sistema'
$base = Join-Path $proj 'windows'
$vbs = Join-Path $base 'iniciar-oculto.vbs'
if ($raiz -ne $raizOrigem) {
    Info "Copiando para $raiz ..."
    New-Item -ItemType Directory -Force $proj | Out-Null
    robocopy $origem $proj /E /XD node_modules node logs .git /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null
    if ($LASTEXITCODE -ge 8) { Falha "Nao foi possivel copiar os arquivos para $raiz." }
    robocopy (Join-Path $origem 'dist-offline') (Join-Path $proj 'dist-offline') /MIR /NFL /NDL /NJH /NJS /NP /R:1 /W:1 | Out-Null
    Get-ChildItem $raizOrigem -File | Where-Object { $_.Name -match '\.(cmd|txt|md)$' } | Copy-Item -Destination $raiz -Force
}
Get-ChildItem $raiz -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue
Get-ChildItem $base -File -ErrorAction SilentlyContinue | Unblock-File -ErrorAction SilentlyContinue
Set-Location $proj
Ok "Sistema em: $raiz"
if ($raiz -ne $raizOrigem) { Info 'Depois da instalacao, a pasta baixada pode ser apagada.' }

# Se o Windows reiniciar no meio (instalacao do Docker), a instalacao continua sozinha ao entrar.
$runOnce = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\RunOnce'
$continuar = "cmd.exe /c `"`"$(Join-Path $raiz 'INSTALAR.cmd')`"`""

# 2) Node.js ----------------------------------------------------------------------------------------
Passo 2 'Node.js (motor do sistema)'
$script:nodeDir = $null
$nodeLocal = Join-Path $proj 'node\node.exe'
$v = $null
if ($env:VC_NODE_PORTATIL -ne '1' -and -not (Test-Path $nodeLocal)) {
    $v = (node --version 2>$null)
    if ($v -and [int]($v.TrimStart('v').Split('.')[0]) -lt 20) { $v = $null }
}
if (-not $v) {
    if (-not (Test-Path $nodeLocal)) {
        Info 'Baixando o Node.js (cerca de 30 MB, sem precisar de administrador)...'
        try { $versoes = Invoke-RestMethod -UseBasicParsing 'https://nodejs.org/dist/index.json' -ErrorAction Stop } catch { Falha 'Sem acesso a nodejs.org. Confira a internet.' }
        $rel = $versoes | Where-Object { $_.lts -and ($_.files -contains 'win-x64-zip') -and [int]($_.version.TrimStart('v').Split('.')[0]) -ge 20 } | Select-Object -First 1
        if (-not $rel) { Falha 'Nao encontrei uma versao do Node.js para baixar.' }
        $nomeZip = "node-$($rel.version)-win-x64.zip"
        $tmp = Join-Path $env:TEMP "vc-node-$($rel.version)"
        Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue; New-Item -ItemType Directory -Force $tmp | Out-Null
        Baixar "https://nodejs.org/dist/$($rel.version)/$nomeZip" (Join-Path $tmp $nomeZip)
        Baixar "https://nodejs.org/dist/$($rel.version)/SHASUMS256.txt" (Join-Path $tmp 'SHASUMS256.txt')
        $esperado = (Get-Content (Join-Path $tmp 'SHASUMS256.txt') | Where-Object { $_ -match "\s$([regex]::Escape($nomeZip))$" } | Select-Object -First 1) -replace '\s.*$', ''
        $obtido = (Get-FileHash (Join-Path $tmp $nomeZip) -Algorithm SHA256).Hash
        if (-not $esperado -or $obtido -ne $esperado.ToUpper()) { Falha 'O arquivo do Node.js veio corrompido. Rode de novo.' }
        & "$env:WINDIR\System32\tar.exe" -xf (Join-Path $tmp $nomeZip) -C $tmp
        if ($LASTEXITCODE -ne 0) { Expand-Archive (Join-Path $tmp $nomeZip) -DestinationPath $tmp -Force }
        Remove-Item -Recurse -Force (Join-Path $proj 'node') -ErrorAction SilentlyContinue
        Move-Item (Join-Path $tmp ($nomeZip -replace '\.zip$', '')) (Join-Path $proj 'node')
        Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
    }
    $script:nodeDir = Join-Path $proj 'node'
    Atualizar-Path
    $v = (& $nodeLocal --version 2>$null)
    if (-not $v) { Falha 'O Node.js nao funcionou neste computador.' }
    Ok "Node.js $v (dentro da pasta do sistema)"
} else {
    Ok "Node.js $v (ja instalado no computador)"
}
$npm = if ($script:nodeDir) { Join-Path $script:nodeDir 'npm.cmd' } else { 'npm.cmd' }
$nodeExe = if ($script:nodeDir) { $nodeLocal } else { (Get-Command node).Source }

# 3) Docker Desktop ---------------------------------------------------------------------------------
Passo 3 'Docker Desktop (guarda o banco de dados)'
Atualizar-Path
$ddExe = @("$env:ProgramFiles\Docker\Docker\Docker Desktop.exe", "$env:LOCALAPPDATA\Programs\DockerDesktop\Docker Desktop.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $ddExe -and -not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Info 'O Docker Desktop nao esta instalado. Vou baixar (cerca de 600 MB) e instalar.'
    Aviso 'O Windows vai perguntar "Deseja permitir que este aplicativo faca alteracoes?". Clique em SIM.'
    Aviso 'Se pedir senha de administrador, chame quem cuida dos computadores da empresa.'
    $tmp = Join-Path $env:TEMP 'vc-docker'; New-Item -ItemType Directory -Force $tmp | Out-Null
    $inst = Join-Path $tmp 'Docker Desktop Installer.exe'
    if (-not (Test-Path $inst) -or (Get-AuthenticodeSignature $inst).Status -ne 'Valid') {
        Info 'Baixando o Docker Desktop (pode levar alguns minutos)...'
        Baixar 'https://desktop.docker.com/win/main/amd64/Docker%20Desktop%20Installer.exe' $inst
    }
    $assin = Get-AuthenticodeSignature $inst
    if ($assin.Status -ne 'Valid' -or $assin.SignerCertificate.Subject -notmatch 'Docker') { Remove-Item $inst -Force; Falha 'O instalador do Docker nao tem a assinatura oficial. Rode de novo.' }
    $scriptDocker = Join-Path $tmp 'instalar-docker.ps1'
    @'
param($instalador, $usuario)
wsl.exe --install --no-distribution | Out-Null
$p = Start-Process -FilePath $instalador -ArgumentList 'install','--quiet','--accept-license','--backend=wsl-2' -Wait -PassThru
net.exe localgroup docker-users "$usuario" /add 2>$null | Out-Null
exit $p.ExitCode
'@ | Set-Content -Encoding ASCII $scriptDocker
    Info 'Instalando o Docker Desktop (5 a 10 minutos)...'
    try {
        $p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden `
            -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$scriptDocker`"", "`"$inst`"", "`"$env:USERDOMAIN\$env:USERNAME`""
    } catch { Falha 'A autorizacao do Windows foi recusada. Rode de novo e clique em SIM (ou peca a quem cuida dos computadores).' }
    if ($p.ExitCode -ne 0) { Falha "O Docker Desktop nao instalou (codigo $($p.ExitCode)). Verifique se a virtualizacao esta ativada no computador." }
    Ok 'Docker Desktop instalado.'
    Set-ItemProperty -Path $runOnce -Name 'VacuumCenterInstalar' -Value $continuar
    Write-Host ''
    Write-Host '  O computador precisa REINICIAR para terminar a instalacao do Docker.' -ForegroundColor Yellow
    Write-Host '  Depois de reiniciar e entrar no Windows, esta instalacao CONTINUA SOZINHA.' -ForegroundColor Yellow
    $r = Read-Host '  Salve seus arquivos abertos e aperte Enter para reiniciar agora (ou digite N para reiniciar depois)'
    if ($r -notmatch '^[nN]') { shutdown.exe /r /t 10 /c 'Vacuum Center: reiniciando para terminar a instalacao.' }
    exit 0
}
if (-not (Docker-Pronto)) {
    if ($ddExe) { Info 'Abrindo o Docker Desktop...'; Start-Process $ddExe -WindowStyle Minimized }
    Write-Host '      Aguardando o Docker ficar pronto (na primeira vez pode levar 5 minutos)' -NoNewline
    for ($i = 0; $i -lt 120 -and -not (Docker-Pronto); $i++) { Start-Sleep -Seconds 3; Write-Host '.' -NoNewline }
    Write-Host ''
    if (-not (Docker-Pronto)) {
        Set-ItemProperty -Path $runOnce -Name 'VacuumCenterInstalar' -Value $continuar
        Falha 'O Docker nao ficou pronto. Abra o "Docker Desktop" pelo menu Iniciar, faca o que ele pedir (atualizar o WSL, aceitar) e espere aparecer "Engine running". Se ele falar em virtualizacao, ela precisa ser ativada na BIOS.'
    }
}
Ok "Docker $(docker info --format '{{.ServerVersion}}' 2>$null) funcionando"

# 4) Dependencias -----------------------------------------------------------------------------------
Passo 4 'Componentes do sistema'
Info 'Baixando componentes (na primeira vez leva alguns minutos)...'
& $npm install --no-audit --no-fund --loglevel=error
if ($LASTEXITCODE -ne 0) { Falha 'Nao foi possivel baixar os componentes (precisa de internet).' }
$cli = Join-Path $proj 'node_modules\@supabase\cli-windows-x64\bin\supabase.exe'
if (-not (Test-Path $cli)) { Falha 'Componente do banco de dados (Supabase) nao encontrado.' }
function Supabase { & $cli @args }
Ok 'Componentes prontos'

# 5) Banco de dados ---------------------------------------------------------------------------------
Passo 5 'Banco de dados'
Info 'Na primeira vez baixa cerca de 2 GB e pode levar de 10 a 20 minutos.'
$envFile = Join-Path $proj 'supabase\.env'
if (-not (Test-Path $envFile)) {
    [IO.File]::WriteAllText($envFile, "# E-mail e senha de app do Gmail. Preencha com sistema\windows\configurar-email.ps1`r`nSMTP_USER=nao-configurado@exemplo.com`r`nSMTP_PASSWORD=nao-configurada`r`n")
} elseif (-not (Select-String -Path $envFile -Pattern '^SMTP_USER=' -Quiet)) {
    Add-Content -Path $envFile -Value "`r`nSMTP_USER=nao-configurado@exemplo.com"
}
# Chaves do banco so deste computador (as padrao do Supabase sao iguais em qualquer instalacao)
if (-not (Select-String -Path $envFile -Pattern '^SUPABASE_AUTH_JWT_SECRET=' -Quiet)) {
    $jaTinhaBanco = [bool](cmd.exe /c "docker volume ls -q 2>nul" | Where-Object { $_ -like 'supabase_db_vacuum-center-gestao*' })
    if (-not $jaTinhaBanco) {
        function Aleatorio([int]$n) { $b = New-Object byte[] $n; [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($b); -join ($b | ForEach-Object { $_.ToString('x2') }) }
        Add-Content -Path $envFile -Value "`r`nSUPABASE_AUTH_JWT_SECRET=$(Aleatorio 32)`r`nSUPABASE_AUTH_SECRET_KEY=sb_secret_$(Aleatorio 16)`r`nSUPABASE_AUTH_PUBLISHABLE_KEY=sb_publishable_$(Aleatorio 16)"
    }
}
# cmd junta as mensagens de aviso (stderr) como texto comum, para nao aparecerem em vermelho como se fossem erro
cmd.exe /c "`"$cli`" start -x imgproxy,logflare,vector,supavisor 2>&1" | Where-Object { "$_" -notmatch '^\s*\{' -and "$_" -notmatch 'KEY|SECRET|recommend|getting-started|WARN|deprecated' }
if ($LASTEXITCODE -ne 0) { Falha 'O banco de dados nao iniciou. Veja as mensagens acima (o Docker esta ligado? tem internet?).' }
# Maquina que ja tinha o sistema: aplica as mudancas novas do banco (os dados ficam)
cmd.exe /c "`"$cli`" migration up >nul 2>&1"
if ($LASTEXITCODE -ne 0) { Falha 'Nao foi possivel aplicar as mudancas novas no banco de dados. Nada foi apagado.' }
$st = (cmd.exe /c "`"$cli`" status -o env 2>nul") -join "`n"
$anon = ([regex]::Match($st, 'ANON_KEY="?([^"\r\n]+)')).Groups[1].Value
$service = ([regex]::Match($st, 'SERVICE_ROLE_KEY="?([^"\r\n]+)')).Groups[1].Value
$apiUrl = ([regex]::Match($st, 'API_URL="?([^"\r\n]+)')).Groups[1].Value
$projeto = ([regex]::Match((Get-Content 'supabase\config.toml' -Raw), 'project_id\s*=\s*"([^"]+)"')).Groups[1].Value
$db = "supabase_db_$projeto"
if (-not $anon -or -not $apiUrl) { Falha 'O banco ligou, mas nao respondeu como esperado.' }
Ok 'Banco de dados ligado (os dados ficam guardados no Docker deste computador)'

# 6) Site -------------------------------------------------------------------------------------------
Passo 6 'Site'
# O site ja vem pronto: o servidor (porteiro.mjs) coloca a chave deste computador em cada pedido.
if (-not (Test-Path 'dist-offline\index.html')) {
    Info 'Preparando o site para este banco...'
    [IO.File]::WriteAllText((Join-Path $proj '.env.local'), "VITE_SUPABASE_URL=$apiUrl`r`nVITE_SUPABASE_ANON_KEY=$anon`r`n")
    & $nodeExe node_modules/vite/bin/vite.js build --mode offline --outDir dist-offline --logLevel error
    if ($LASTEXITCODE -ne 0) { Falha 'Nao foi possivel preparar o site.' }
}
Ok 'Site pronto'

# 7) Rede de bancos e primeiro administrador ----------------------------------------------------------
Passo 7 'Rede de bancos e conta do administrador'
$temAdmin = (docker exec $db psql -U postgres -At -c "select count(*) from public.profiles where role = 'admin' and status = 'ACTIVE'") -as [int]
$naRede = (docker exec $db psql -U postgres -At -c "select (enabled and role = 'filial')::int from sync.state") -as [int]
$naRedeAntes = $naRede
# O central de uma rede (com senha da rede criada ou outras maquinas) nao vira reserva por aqui.
$ehCentral = (docker exec $db psql -U postgres -At -c "select (s.enabled and s.role = 'central' and ((select senha_hash is not null from sync.rede) or exists (select 1 from sync.nodes n where n.node <> s.node and not n.removido)))::int from sync.state s") -as [int]
if ($naRede -ne 1 -and $ehCentral -ne 1 -and -not ($temAdmin -gt 0 -and $env:VC_ADMIN_EMAIL -and -not $env:VC_REDE_ENDERECO)) {
    # Banco reserva: guarda a copia completa do central e segura o sistema quando ele cai (endereco do central + senha da rede).
    $end = $env:VC_REDE_ENDERECO
    if (-not $end -and $env:VC_ADMIN_EMAIL) { $end = 'nao' }   # instalacao automatica sem rede
    if (-not $end) {
        Info 'O que esta maquina vai ser?'
        Info '  1 = BANCO RESERVA: copia do banco central, que segura o sistema quando ele cair'
        Info '  2 = BANCO CENTRAL ou sistema separado (dados proprios)'
        $op = ''
        while ($op -notmatch '^[12]$') { $op = "$(Read-Host '      Digite 1 ou 2')".Trim() }
        if ($op -eq '2') { $end = 'nao' }
        else {
            Info 'No computador central, abra Configuracoes > Sincronizar Dados: la esta o endereco dele e onde a TI cria a senha da rede.'
            while (-not $end) { $end = "$(Read-Host '      Endereco do central (ex.: https://nome.ts.net) ou N para desistir')".Trim() }
        }
    }
    if ($end -and $end -notmatch '^(?i:n|nao)$') {
        $end = $end.TrimEnd('/')
        if ($end -notmatch '^https?://') { $end = "https://$end" }
        $nomeMaq = $env:VC_REDE_NOME
        if (-not $nomeMaq) { $nomeMaq = "$(Read-Host '      Nome desta maquina (ex.: Reserva)')".Trim() }
        # Ja era um sistema separado: os dados dela dao lugar aos do central, com backup antes.
        $substituir = $false; $podeEntrar = $true
        if ($temAdmin -gt 0) {
            Aviso 'Esta maquina ja tem dados e contas proprios. Para virar reserva, eles dao lugar aos dados do central.'
            Info 'Antes, uma copia de seguranca dos dados daqui fica guardada na pasta backups.'
            $conf = if ($env:VC_REDE_SUBSTITUIR) { $env:VC_REDE_SUBSTITUIR } else { Read-Host '      Digite TROCAR para continuar (ou so Enter para desistir)' }
            if ("$conf".Trim() -ceq 'TROCAR') {
                $pastaBk = Join-Path $raiz 'backups'; New-Item -ItemType Directory -Force $pastaBk | Out-Null
                $arqBk = Join-Path $pastaBk "antes-de-entrar-na-rede-$(Get-Date -Format 'yyyyMMddHHmmss').sql"
                cmd.exe /c "docker exec $db pg_dumpall -U postgres > `"$arqBk`" 2>nul"
                if ($LASTEXITCODE -ne 0 -or -not (Test-Path $arqBk) -or (Get-Item $arqBk).Length -lt 10000) { Aviso 'Nao consegui fazer o backup, entao nada foi trocado.'; $podeEntrar = $false }
                else { $substituir = $true; Ok "Backup guardado em $arqBk" }
            } else { $podeEntrar = $false }
        }
        $entrou = $false
        for ($t = 1; $podeEntrar -and $t -le 3 -and -not $entrou; $t++) {
            if ($env:VC_REDE_SENHA) { $senhaRede = $env:VC_REDE_SENHA } else {
                $sr = Read-Host '      Senha da rede (quem sabe e a TI)' -AsSecureString
                $senhaRede = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sr))
            }
            try {
                $corpo = @{ senha = $senhaRede; nome = $nomeMaq; url = '' } | ConvertTo-Json -Compress
                $r = Invoke-RestMethod -Method Post -Uri "$end/__sync/entrar" -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($corpo)) -TimeoutSec 30
                $cfg = (@{ node = $r.node; node_key = $r.key; central_url = $end; central_node = $r.central_node; machine_name = $r.name; limites = $r.limites; substituir = $substituir } | ConvertTo-Json -Compress -Depth 5).Replace("'", "''")
                $saida = "select public.sync_entrar_configurar('$cfg'::jsonb) ->> 'limpou_exemplos';" | docker exec -i $db psql -U postgres -At -v ON_ERROR_STOP=1 2>&1
                if ($LASTEXITCODE -ne 0) { Aviso "O central aceitou, mas nao consegui ligar a rede aqui: $saida"; break }
                $entrou = $true
                Ok "Esta maquina entrou na rede como `"$($r.name)`" (maquina $($r.node)). Os dados do central chegam assim que o sistema ligar."
                Info 'Entre no sistema com a MESMA conta que voce usa no central (as contas chegam junto com os dados).'
                # Abre a porta desta maquina para a rede (link pela internet do Tailscale, vale para outras contas do Tailscale).
                $tsExe = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
                if (Test-Path $tsExe) {
                    $fun = (& $tsExe funnel --bg 5173 2>&1 | Out-String)
                    $linkAut = [regex]::Match($fun, 'https://login\.tailscale\.com/\S+').Value
                    if ($linkAut) {
                        Aviso "Para as outras maquinas chegarem nesta, autorize o link pela internet na conta do Tailscale: $linkAut"
                        Info 'Depois, em Configuracoes > Sincronizar Dados, clique em "Abrir a porta desta maquina".'
                    } elseif ($LASTEXITCODE -eq 0) {
                        Ok 'Porta desta maquina aberta pelo link do Tailscale (as outras maquinas da rede chegam aqui).'
                    } else {
                        Info 'Entre no Tailscale nesta maquina e, em Configuracoes > Sincronizar Dados, clique em "Abrir a porta desta maquina".'
                    }
                } else {
                    Aviso 'Falta o Tailscale: sem ele esta maquina copia os dados, mas os celulares NAO conseguem usar ela quando o central cair.'
                    Info 'Instale por https://tailscale.com/download/windows, entre na conta e, no sistema, use Configuracoes > Sincronizar Dados > Abrir a porta desta maquina.'
                    if (-not $env:VC_REDE_SENHA) { Start-Process 'https://tailscale.com/download/windows' }
                }
            } catch {
                $msg = $null
                try {
                    $txt = "$($_.ErrorDetails.Message)"
                    if (-not $txt -and $_.Exception.Response) {
                        $fluxo = $_.Exception.Response.GetResponseStream(); if ($fluxo.CanSeek) { $fluxo.Position = 0 }
                        $txt = (New-Object IO.StreamReader($fluxo, [Text.Encoding]::UTF8)).ReadToEnd()
                    }
                    if ($txt) { $msg = ($txt | ConvertFrom-Json).error }
                } catch { }
                if (-not $msg) { $msg = "Nao consegui falar com o central em $end (confira o endereco e a internet)." }
                Aviso $msg
                if ($env:VC_REDE_SENHA) { break }
            }
            $senhaRede = $null; $corpo = $null
        }
        if (-not $entrou) { Aviso 'Esta maquina segue como sistema independente. Para virar reserva depois: Configuracoes > Sincronizar Dados > Tornar esta maquina um banco reserva (ou rode o INSTALAR de novo).' }
        else { $naRede = 1 }
    }
}
if ($naRede -eq 1 -and ($temAdmin -eq 0 -or $naRedeAntes -ne 1)) {
    Ok 'Banco reserva: as contas vem do central. Entre com a mesma conta de la.'
} elseif ($temAdmin -gt 0) {
    Ok 'Ja existe um administrador. Entre com a conta que voce ja tem.'
} else {
    Info 'Crie a sua conta para entrar no sistema (as outras pessoas voce convida depois, la dentro).'
    $email = $env:VC_ADMIN_EMAIL; $nome = $env:VC_ADMIN_NOME; $senha = $env:VC_ADMIN_SENHA
    while (-not $email -or $email -notmatch '^[^@\s]+@[^@\s]+\.[^@\s]+$') { $email = (Read-Host '      Seu e-mail').Trim() }
    if (-not $nome) { $nome = (Read-Host '      Seu nome completo').Trim(); if (-not $nome) { $nome = 'Administrador' } }
    while (-not $senha -or $senha.Length -lt 12) {
        Info 'Escolha uma senha com pelo menos 12 caracteres (as letras nao aparecem enquanto digita).'
        $s1 = Read-Host '      Senha' -AsSecureString
        $s2 = Read-Host '      Repita a senha' -AsSecureString
        $p1 = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s1))
        $p2 = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s2))
        if ($p1 -ne $p2) { Aviso 'As duas senhas ficaram diferentes. Tente de novo.'; continue }
        if ($p1.Length -lt 12) { Aviso 'Senha curta: use pelo menos 12 caracteres.'; continue }
        $senha = $p1
    }
    $corpo = @{ email = $email.ToLower(); password = [string]$senha; email_confirm = $true; user_metadata = @{ full_name = $nome } } | ConvertTo-Json
    try {
        $u = Invoke-RestMethod -Method Post -Uri "$apiUrl/auth/v1/admin/users" -Headers @{ apikey = $service; Authorization = "Bearer $service" } -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($corpo))
    } catch { Falha "Nao foi possivel criar a conta: $($_.ErrorDetails.Message)" }
    $senha = $null; $p1 = $null; $p2 = $null; $corpo = $null
    $nomeSql = $nome.Replace("'", "''")
    docker exec $db psql -U postgres -q -v ON_ERROR_STOP=1 -c "insert into public.profiles (id, email, full_name, role, status, approved_at) values ('$($u.id)', lower('$($u.email)'), '$nomeSql', 'admin', 'ACTIVE', now()) on conflict (id) do update set role = 'admin', status = 'ACTIVE'"
    if ($LASTEXITCODE -ne 0) { Falha 'A conta foi criada, mas nao foi possivel torna-la administradora.' }
    Ok "Conta criada: $($u.email)"
}

# Protecao: o banco e o painel do Supabase nao podem ser acessados por outros aparelhos da rede
$protege = Join-Path $raiz 'sistema\windows\proteger-portas.ps1'
if (Test-Path $protege) {
    try { & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $protege; Ok 'Firewall: banco e painel do Supabase bloqueados para a rede' }
    catch { Aviso 'Nao foi possivel ajustar o Firewall. Rode depois: sistema\windows\proteger-portas.ps1' }
}

# 8) Atalhos e inicializacao ------------------------------------------------------------------------
Passo 8 'Atalhos na Area de Trabalho'
if ($env:VC_SEM_ATALHOS -eq '1') {
    Aviso 'Atalhos nao criados (VC_SEM_ATALHOS=1).'
} else {
    $sh = New-Object -ComObject WScript.Shell
    $ico = "$env:WINDIR\System32\shell32.dll"
    $wscript = "$env:WINDIR\System32\wscript.exe"
    function Novo-Atalho($caminho, $alvo, $arg, $desc, $icone) {
        $l = $sh.CreateShortcut($caminho); $l.TargetPath = $alvo; $l.Arguments = $arg
        $l.WorkingDirectory = $base; $l.Description = $desc; $l.IconLocation = "$ico,$icone"; $l.Save()
    }
    $desk = [Environment]::GetFolderPath('Desktop')
    Novo-Atalho (Join-Path $desk 'Vacuum Center.lnk') $wscript "`"$vbs`" abrir" 'Abre o Vacuum Center (liga tudo se precisar)' 13
    Novo-Atalho (Join-Path $desk 'Vacuum Center - Celulares.lnk') $wscript "`"$vbs`" celulares" 'Wi-Fi, endereco e QR code para celulares' 15
    Novo-Atalho (Join-Path $desk 'Vacuum Center - Desligar.lnk') $wscript "`"$vbs`" desligar" 'Desliga servidor e hotspot (dados ficam salvos)' 27
    Novo-Atalho (Join-Path $desk 'Vacuum Center (Terminal).lnk') "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" `
        "-NoProfile -ExecutionPolicy Bypass -NoExit -File `"$(Join-Path $base 'vacuum-center-terminal.ps1')`"" 'Liga o sistema mostrando os comandos (para suporte)' 13
    $startup = Join-Path ([Environment]::GetFolderPath('Startup')) 'Vacuum Center (servidor).lnk'
    if ($env:VC_AUTOSTART -match '^[nN]') { Remove-Item $startup -ErrorAction SilentlyContinue; Ok 'Atalhos criados' }
    else { Novo-Atalho $startup $wscript "`"$vbs`"" 'Liga o Vacuum Center ao entrar no Windows' 13; Ok 'Atalhos criados e sistema configurado para ligar junto com o Windows' }
}
Remove-ItemProperty -Path $runOnce -Name 'VacuumCenterInstalar' -ErrorAction SilentlyContinue

Write-Host ''
Write-Host '  ==============================================' -ForegroundColor Green
Write-Host '     PRONTO! O VACUUM CENTER ESTA INSTALADO' -ForegroundColor Green
Write-Host '  ==============================================' -ForegroundColor Green
Write-Host '  - Para abrir: icone "Vacuum Center" na Area de Trabalho'
Write-Host '    (ou no navegador: http://localhost:5173)'
Write-Host '  - Celulares: no sistema, Configuracoes > Rede e celulares'
Write-Host '  - O sistema liga sozinho quando o computador liga.'
if ($raiz -ne $raizOrigem) { Write-Host "  - A pasta baixada ja pode ser apagada; o sistema esta em $raiz" }
if ($env:VC_NAO_INICIAR -ne '1') {
    # Servidor antigo deste sistema ainda aberto: fecha, para abrir ja com a versao nova.
    Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty OwningProcess -Unique | ForEach-Object {
        $pr = Get-CimInstance Win32_Process -Filter "ProcessId=$_" -ErrorAction SilentlyContinue
        if ($pr.CommandLine -match 'offline\.mjs') { Stop-Process -Id $_ -Force -ErrorAction SilentlyContinue; Start-Sleep -Seconds 1 }
    }
    Start-Process "$env:WINDIR\System32\wscript.exe" -ArgumentList "`"$vbs`" abrir"
    Write-Host ''
    Write-Host '  Abrindo o sistema no navegador (aguarde ate 1 minuto)...'
}
