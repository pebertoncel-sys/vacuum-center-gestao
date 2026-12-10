# Liga o Vacuum Center sem janelas: Docker Desktop, Hotspot Movel, banco e servidor.
# Chamado pelo iniciar-oculto.vbs (inicializacao do Windows e icone da Area de Trabalho).
# Uso: vacuum-center-auto.ps1 [ligar|desligar] [-AbrirNavegador]
param([string]$acao = 'ligar', [switch]$AbrirNavegador)
$ErrorActionPreference = 'Continue'
$base = $PSScriptRoot
# Dois formatos: pasta de desenvolvimento (vacuum-center-gestao\) ou pacote completo (scripts\ ao lado de app\ e node\).
# Tres formatos: pacote (scripts\ ao lado de app\ e node\), repositorio (windows\ dentro do projeto)
# ou pasta antiga de desenvolvimento (projeto em vacuum-center-gestao\ ao lado dos scripts).
$raiz = Split-Path -Parent $base
$pacote = Test-Path (Join-Path $raiz 'app\offline.mjs')
if ($pacote) {
    $proj = Join-Path $raiz 'app'; $logs = Join-Path $raiz 'logs'; $nodePortatil = Join-Path $raiz 'node\node.exe'
} elseif (Test-Path (Join-Path $raiz 'offline.mjs')) {
    $proj = $raiz; $logs = Join-Path $raiz 'logs'; $nodePortatil = $null
} else {
    $proj = Join-Path $base 'vacuum-center-gestao'; $logs = Join-Path $base 'logs'; $nodePortatil = $null
}
New-Item -ItemType Directory -Force $logs | Out-Null
$log = Join-Path $logs 'inicializacao.log'
function Log($m) { "[$(Get-Date -Format 'dd/MM HH:mm:ss')] $m" | Add-Content -Encoding utf8 $log }
function ServidorLigado { [bool](Get-NetTCPConnection -LocalPort 5173 -State Listen -ErrorAction SilentlyContinue) }
function Notificar($titulo, $texto) {
    try {
        Add-Type -AssemblyName System.Windows.Forms
        $n = New-Object System.Windows.Forms.NotifyIcon
        $n.Icon = [System.Drawing.SystemIcons]::Information; $n.Visible = $true
        $n.ShowBalloonTip(8000, $titulo, $texto, 'Info'); Start-Sleep -Seconds 8; $n.Dispose()
    } catch { }
}

if ($acao -eq 'desligar') {
    Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'offline\.mjs' } |
        ForEach-Object { Stop-Process -Id $_.ProcessId -Confirm:$false; Log "Servidor parado (pid $($_.ProcessId))." }
    & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $base 'hotspot.ps1') desligar | ForEach-Object { Log $_ }
    Notificar 'Vacuum Center' 'Servidor e hotspot desligados. Os dados continuam salvos no Docker.'
    exit 0
}

Log '--- Ligando o Vacuum Center ---'

# 1) Docker Desktop
docker info --format '{{.ServerVersion}}' *> $null
if ($LASTEXITCODE -ne 0) {
    $dd = @("$env:LOCALAPPDATA\Programs\DockerDesktop\Docker Desktop.exe", "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
    if ($dd) { Log "Abrindo Docker Desktop: $dd"; Start-Process $dd -WindowStyle Minimized } else { Log 'Docker Desktop nao encontrado.' }
    $ok = $false
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Seconds 5
        docker info --format '{{.ServerVersion}}' *> $null
        if ($LASTEXITCODE -eq 0) { $ok = $true; break }
    }
    if (-not $ok) { Log 'Docker nao respondeu em 5 minutos.'; Notificar 'Vacuum Center' 'O Docker nao iniciou. Abra o Docker Desktop e use o icone Vacuum Center de novo.'; exit 1 }
}
Log 'Docker pronto.'

# 2) Hotspot Movel (o Wi-Fi do PC pode demorar a conectar depois do login)
for ($i = 0; $i -lt 6; $i++) {
    $saida = & powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $base 'hotspot.ps1') ligar 2>&1
    if ($LASTEXITCODE -eq 0) { Log 'Hotspot ligado.'; break }
    Log "Hotspot ainda nao ligou: $($saida | Select-Object -First 1)"; Start-Sleep -Seconds 20
}

# 3) Banco + servidor (offline.mjs sobe o Supabase se precisar)
if ($pacote -and -not (ServidorLigado)) {
    # Pacote sem internet: sobe o banco sem os servicos cujas imagens nao vem no pacote.
    Log 'Iniciando o banco...'
    Push-Location $proj
    & (Join-Path $proj 'node_modules\@supabase\cli-windows-x64\bin\supabase.exe') start -x 'edge-runtime,imgproxy,logflare,vector,supavisor' *>> (Join-Path $logs 'banco.log')
    Pop-Location
}
if (-not (ServidorLigado)) {
    $node = if ($nodePortatil -and (Test-Path $nodePortatil)) { $nodePortatil } else { (Get-Command node -ErrorAction SilentlyContinue).Source }
    if (-not $node) { $node = "$env:ProgramFiles\nodejs\node.exe" }
    Log 'Iniciando servidor...'
    Start-Process -FilePath $node -ArgumentList 'offline.mjs', '--no-browser', '--manter-hotspot' -WorkingDirectory $proj -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $logs 'servidor.log') -RedirectStandardError (Join-Path $logs 'servidor-erros.log')
    for ($i = 0; $i -lt 60 -and -not (ServidorLigado); $i++) { Start-Sleep -Seconds 5 }
}
if (-not (ServidorLigado)) { Log 'Servidor nao subiu. Veja logs\servidor-erros.log.'; Notificar 'Vacuum Center' 'O servidor nao iniciou. Veja a pasta logs.'; exit 1 }
Log 'Servidor ligado na porta 5173.'

# 4) Pagina de acesso para celulares (endereco, Wi-Fi e QR code)
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $base 'pagina-acesso.ps1') | ForEach-Object { Log $_ }

Notificar 'Vacuum Center ligado' 'Celulares: conecte no Wi-Fi do hotspot e abra http://192.168.137.1:5173 (icone "Vacuum Center - Celulares").'
if ($AbrirNavegador) { Start-Process 'http://localhost:5173' }
