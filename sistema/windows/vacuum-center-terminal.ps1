# Vacuum Center - liga tudo MOSTRANDO cada passo nesta janela de terminal.
# Atalho "Vacuum Center (Terminal)" na Area de Trabalho. Feche a janela para desligar o servidor.
$ErrorActionPreference = 'Continue'
$Host.UI.RawUI.WindowTitle = 'Vacuum Center - servidor (mantenha aberta)'
$base = $PSScriptRoot
$proj = if (Test-Path (Join-Path (Split-Path -Parent $base) 'offline.mjs')) { Split-Path -Parent $base } else { Join-Path $base 'vacuum-center-gestao' }
$cli  = Join-Path $proj 'node_modules\@supabase\cli-windows-x64\bin\supabase.exe'
$nodeExe = if (Test-Path (Join-Path $proj 'node\node.exe')) { Join-Path $proj 'node\node.exe' } else { 'node' }
function Passo($n, $t) { Write-Host ''; Write-Host "[$n/5] $t" -ForegroundColor Cyan }
function Ok($t)  { Write-Host "  OK  $t" -ForegroundColor Green }
function Erro($t) { Write-Host "  ERRO  $t" -ForegroundColor Red; Read-Host 'Aperte Enter para fechar'; exit 1 }

Write-Host '=== Vacuum Center Gestao ===' -ForegroundColor White

# 1) Docker Desktop
Passo 1 'Docker Desktop'
docker info --format '{{.ServerVersion}}' *> $null
if ($LASTEXITCODE -ne 0) {
    $dd = @("$env:LOCALAPPDATA\Programs\DockerDesktop\Docker Desktop.exe", "$env:ProgramFiles\Docker\Docker\Docker Desktop.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
    if (-not $dd) { Erro 'Docker Desktop nao encontrado neste computador.' }
    Write-Host "  > Start-Process `"$dd`""
    Start-Process $dd
    Write-Host '  Aguardando o Docker ficar pronto' -NoNewline
    for ($i = 0; $i -lt 90; $i++) {
        Start-Sleep -Seconds 3; Write-Host '.' -NoNewline
        docker info --format '{{.ServerVersion}}' *> $null
        if ($LASTEXITCODE -eq 0) { break }
    }
    Write-Host ''
    if ($LASTEXITCODE -ne 0) { Erro 'O Docker nao respondeu em 4,5 minutos. Abra o Docker Desktop e rode o atalho de novo.' }
}
Ok "Docker $(docker info --format '{{.ServerVersion}}' 2>$null)"

# 2) Hotspot (Wi-Fi para os celulares)
Passo 2 'Hotspot Movel do Windows'
Write-Host '  > hotspot.ps1 ligar'
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $base 'hotspot.ps1') ligar
if ($LASTEXITCODE -ne 0) { Write-Host '  (sem hotspot: os celulares precisam estar na mesma rede deste PC)' -ForegroundColor Yellow }

# 3) Se o servidor ja estiver rodando escondido (inicializacao automatica), para ele para rodar aqui na janela
Passo 3 'Servidor anterior'
$antigos = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'offline\.mjs' }
if ($antigos) {
    $antigos | ForEach-Object { Write-Host "  > Stop-Process $($_.ProcessId)  (servidor em segundo plano)"; Stop-Process -Id $_.ProcessId -Force }
    Start-Sleep -Seconds 2
    Ok 'Servidor em segundo plano parado; ele vai rodar nesta janela.'
} else { Ok 'Nenhum servidor rodando.' }

# 4) Banco de dados (Supabase no Docker)
Passo 4 'Banco de dados (Supabase)'
Set-Location $proj
Write-Host "  > supabase start"
& $cli start
if ($LASTEXITCODE -ne 0) { Erro 'O banco nao iniciou. Veja as mensagens acima.' }
Ok 'Banco ligado (os dados ficam salvos no Docker).'

# 5) Servidor do site (fica rodando nesta janela)
Passo 5 'Servidor do sistema'
Write-Host '  > node offline.mjs --manter-hotspot'
Write-Host '  MANTENHA ESTA JANELA ABERTA. Para desligar o servidor, feche a janela.' -ForegroundColor Yellow
& $nodeExe offline.mjs --manter-hotspot
Write-Host ''
Write-Host 'Servidor encerrado.' -ForegroundColor Yellow
Read-Host 'Aperte Enter para fechar'
