# Vacuum Center - atualiza um computador que roda o sistema direto da pasta do repositorio (git).
# Chamado pelo servidor (offline.mjs). Mesmas garantias do atualizar.ps1:
# copia de seguranca do banco -> para o servidor -> traz a versao nova do GitHub (git, so avanco) ->
# componentes -> mudancas no banco -> religa. Se falhar, volta para a versao anterior e religa.
param(
    [Parameter(Mandatory)] [string]$Destino,   # pasta "sistema" (dentro do repositorio)
    [string]$Versao = '', [string]$Ramo = 'main',
    [int]$ServidorPid = 0, [string]$NodeExe = 'node', [string]$NodeArgs = 'offline.mjs --no-browser --manter-hotspot',
    [int]$Porta = 5173
)
$ErrorActionPreference = 'Continue'
$Destino = [IO.Path]::GetFullPath($Destino)
$repo = Split-Path -Parent $Destino
$vc = Join-Path $Destino '.vc'; $logs = Join-Path $Destino 'logs'
New-Item -ItemType Directory -Force $vc, $logs | Out-Null
$log = Join-Path $logs 'atualizacao.log'
$estadoFile = Join-Path $vc 'atualizacao-estado.json'
$cli = Join-Path $Destino 'node_modules\@supabase\cli-windows-x64\bin\supabase.exe'

function Log($m) { "[$(Get-Date -Format 'dd/MM HH:mm:ss')] $m" | Add-Content -Encoding utf8 $log }
function Estado($etapa, $situacao = 'andamento', $erro = $null) {
    @{ etapa = $etapa; situacao = $situacao; erro = $erro; versao = $Versao; em = (Get-Date).ToString('o') } | ConvertTo-Json |
        Set-Content -Encoding utf8 $estadoFile
    Log "$etapa$(if ($erro) { " - ERRO: $erro" })"
}
function Git([string]$argumentos) {
    $out = cmd.exe /c "git -C `"$repo`" $argumentos 2>&1"
    $script:gitOk = ($LASTEXITCODE -eq 0)
    $out | Add-Content -Encoding utf8 $log
    return $out
}
function Servidor-Ligado { [bool](Get-NetTCPConnection -LocalPort $Porta -State Listen -ErrorAction SilentlyContinue) }
function Ligar-Servidor {
    if (Servidor-Ligado) { return $true }
    Start-Process -FilePath $NodeExe -ArgumentList $NodeArgs -WorkingDirectory $Destino -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $logs 'servidor.log') -RedirectStandardError (Join-Path $logs 'servidor-erros.log')
    for ($i = 0; $i -lt 60 -and -not (Servidor-Ligado); $i++) { Start-Sleep -Seconds 3 }
    return (Servidor-Ligado)
}
function Hash($f) { if (Test-Path $f) { (Get-FileHash $f -Algorithm SHA256).Hash } else { '' } }
function Npm {
    $npm = if (Test-Path (Join-Path $Destino 'node\npm.cmd')) { Join-Path $Destino 'node\npm.cmd' } else { 'npm.cmd' }
    Push-Location $Destino; & $npm install --no-audit --no-fund --loglevel=error *>> $log; $ok = ($LASTEXITCODE -eq 0); Pop-Location
    return $ok
}
function Supabase([string]$argumentos) {
    Push-Location $Destino
    cmd.exe /c "`"$cli`" $argumentos >> `"$log`" 2>&1"
    $ok = ($LASTEXITCODE -eq 0); Pop-Location
    return $ok
}

Start-Sleep -Seconds 3   # deixa o servidor responder para a tela antes de ser parado
Log "=== Atualizacao (git) para a versao $Versao ==="

# 0) Nao mexe se houver alteracoes locais ainda nao enviadas ao GitHub
$alteracoes = Git 'status --porcelain --untracked-files=no'
if (-not $gitOk) { Estado 'Conferindo a pasta' 'erro' 'O Git nao respondeu nesta pasta. Nada foi alterado.'; exit 1 }
if ($alteracoes) {
    Estado 'Conferindo a pasta' 'erro' 'Ha alteracoes neste computador que ainda nao foram enviadas ao GitHub. Envie (ou descarte) e tente de novo. Nada foi alterado.'; exit 1
}
Git 'fetch --quiet origin' | Out-Null
if (-not $gitOk) { Estado 'Baixando do GitHub' 'erro' 'Nao foi possivel falar com o GitHub (internet?). Nada foi alterado.'; exit 1 }
Git "merge-base --is-ancestor HEAD origin/$Ramo" | Out-Null
if (-not $gitOk) { Estado 'Conferindo a versao' 'erro' 'Este computador tem versoes que nao estao no GitHub. Envie-as primeiro. Nada foi alterado.'; exit 1 }
$anterior = (Git 'rev-parse HEAD' | Select-Object -Last 1).Trim()

# 1) Copia de seguranca do banco (se falhar, nao atualiza)
$projeto = ([regex]::Match((Get-Content -Encoding UTF8 (Join-Path $Destino 'supabase\config.toml') -Raw), 'project_id\s*=\s*"([^"]+)"')).Groups[1].Value
$db = "supabase_db_$projeto"
Estado 'Fazendo copia de seguranca dos dados'
$backups = Join-Path $repo 'backups'; New-Item -ItemType Directory -Force $backups | Out-Null
$arq = Join-Path $backups "antes-atualizacao-$(Get-Date -Format 'yyyyMMdd-HHmmss').sql"
cmd.exe /c "docker exec $db pg_dumpall -U postgres > `"$arq`" 2>> `"$log`""
if ($LASTEXITCODE -ne 0 -or (Get-Item $arq -ErrorAction SilentlyContinue).Length -lt 10000) {
    Remove-Item $arq -ErrorAction SilentlyContinue
    Estado 'Copia de seguranca' 'erro' 'Nao foi possivel copiar os dados (o Docker esta ligado?). Nada foi alterado.'; exit 1
}
Get-ChildItem $backups -Filter 'antes-atualizacao-*.sql' | Sort-Object Name -Descending | Select-Object -Skip 5 | Remove-Item -Force
Log "Copia dos dados: $arq"

$cfgPath = Join-Path $Destino 'supabase\config.toml'
$textoCfgVelho = (Get-Content -Encoding UTF8 $cfgPath -Raw).Trim()
$hashLockVelho = Hash (Join-Path $Destino 'package-lock.json')

# 2) Para o servidor
Estado 'Parando o servidor'
if ($ServidorPid -gt 0) { Stop-Process -Id $ServidorPid -Force -ErrorAction SilentlyContinue }
for ($i = 0; $i -lt 10 -and (Servidor-Ligado); $i++) { Start-Sleep -Seconds 1 }

function Voltar($motivo) {
    Estado 'Voltando para a versao anterior' 'andamento' $motivo
    Git "reset --hard --quiet $anterior" | Out-Null
    Npm | Out-Null
    $lig = Ligar-Servidor
    Estado 'Atualizacao cancelada' 'erro' "$motivo O sistema continua na versao anterior$(if (-not $lig) { ' (o servidor nao religou: use o icone Vacuum Center)' }). Copia dos dados: $arq"
    exit 1
}

# 3) Traz a versao nova (so avanco: nunca apaga trabalho local)
Estado 'Trazendo a versao nova do GitHub'
Git "merge --ff-only --quiet origin/$Ramo" | Out-Null
if (-not $gitOk) { Voltar 'Falha ao trazer a versao nova.' }
Get-ChildItem (Join-Path $Destino 'windows') -File | Unblock-File -ErrorAction SilentlyContinue

# 4) Componentes (so se mudaram)
if ((Hash (Join-Path $Destino 'package-lock.json')) -ne $hashLockVelho -or -not (Test-Path $cli)) {
    Estado 'Atualizando componentes'
    if (-not (Npm)) { Voltar 'Falha ao baixar os componentes novos (internet?).' }
}

# 5) Banco: reinicia se a configuracao mudou (os dados ficam) e aplica as mudancas de estrutura
if ((Get-Content -Encoding UTF8 $cfgPath -Raw).Trim() -ne $textoCfgVelho) {
    Estado 'Reiniciando o banco com a nova configuracao'
    Supabase 'stop' | Out-Null
    if (-not (Supabase 'start -x imgproxy,logflare,vector,supavisor')) { Voltar 'O banco nao religou com a nova configuracao.' }
}
Estado 'Aplicando mudancas no banco de dados'
if (-not (Supabase 'migration up')) { Voltar 'Falha ao aplicar as mudancas no banco.' }

# 6) Religa
$Versao = (Git 'rev-parse HEAD' | Select-Object -Last 1).Trim()
Estado 'Religando o servidor'
if (-not (Ligar-Servidor)) { Estado 'Religando o servidor' 'erro' 'Atualizado, mas o servidor nao religou. Use o icone Vacuum Center ou veja logs\servidor-erros.log.'; exit 1 }
Estado 'Atualizacao concluida' 'concluida'
exit 0
