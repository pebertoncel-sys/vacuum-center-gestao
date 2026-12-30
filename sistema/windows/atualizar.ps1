# Vacuum Center - aplica uma atualizacao baixada do GitHub.
# Chamado pelo servidor (offline.mjs), a partir da pasta da versao NOVA ja extraida.
# Etapas: copia de seguranca do banco -> copia da versao atual (para voltar) -> para o servidor ->
#         copia os arquivos novos -> componentes -> mudancas no banco -> religa o servidor.
# Se algo falhar depois de trocar os arquivos, volta os arquivos da versao anterior e religa.
param(
    [Parameter(Mandatory)] [string]$Novo,      # pasta "sistema" da versao nova (extraida)
    [Parameter(Mandatory)] [string]$Destino,   # pasta "sistema" instalada
    [string]$Versao = '', [string]$Data = '',
    [int]$ServidorPid = 0, [string]$NodeExe = 'node', [string]$NodeArgs = 'offline.mjs --no-browser --manter-hotspot',
    [int]$Porta = 5173
)
$ErrorActionPreference = 'Continue'
$Destino = [IO.Path]::GetFullPath($Destino); $Novo = [IO.Path]::GetFullPath($Novo)
$raiz = Split-Path -Parent $Destino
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
function Copiar($de, $para, [string[]]$extra = @()) {
    # Espelho exato do codigo; nao mexe em componentes, Node, registros, chave, copias, nem nas senhas (.env).
    robocopy $de $para /MIR /XD node_modules node logs .vc .git backups .temp .branches /XF .env .env.local /NFL /NDL /NJH /NJS /NP /R:2 /W:2 @extra | Out-Null
    return ($LASTEXITCODE -lt 8)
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
    if (Test-Path (Join-Path $Destino 'node')) { $env:Path = "$(Join-Path $Destino 'node');$env:Path" }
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
Log "=== Atualizacao para a versao $Versao ($Data) ==="
if (-not (Test-Path (Join-Path $Novo 'offline.mjs')) -or -not (Test-Path (Join-Path $Destino 'offline.mjs'))) { Estado 'Pastas invalidas' 'erro' 'Pacote da atualizacao incompleto.'; exit 1 }
$projeto = ([regex]::Match((Get-Content -Encoding UTF8 (Join-Path $Destino 'supabase\config.toml') -Raw), 'project_id\s*=\s*"([^"]+)"')).Groups[1].Value
$db = "supabase_db_$projeto"

# 1) Copia de seguranca do banco (se falhar, nao atualiza)
Estado 'Fazendo copia de seguranca dos dados'
$backups = Join-Path $raiz 'backups'; New-Item -ItemType Directory -Force $backups | Out-Null
$arq = Join-Path $backups "antes-atualizacao-$(Get-Date -Format 'yyyyMMdd-HHmmss').sql"
cmd.exe /c "docker exec $db pg_dumpall -U postgres > `"$arq`" 2>> `"$log`""
if ($LASTEXITCODE -ne 0 -or (Get-Item $arq -ErrorAction SilentlyContinue).Length -lt 10000) {
    Remove-Item $arq -ErrorAction SilentlyContinue
    Estado 'Copia de seguranca' 'erro' 'Nao foi possivel copiar os dados (o Docker esta ligado?). Nada foi alterado.'; exit 1
}
Get-ChildItem $backups -Filter 'antes-atualizacao-*.sql' | Sort-Object Name -Descending | Select-Object -Skip 5 | Remove-Item -Force
Log "Copia dos dados: $arq"

# 2) Guarda a versao atual (para voltar se der errado)
Estado 'Guardando a versao atual'
$anterior = Join-Path $vc 'anterior'
robocopy $Destino $anterior /MIR /XD node_modules node logs .vc .git backups .temp .branches /XF .env .env.local /NFL /NDL /NJH /NJS /NP /R:2 /W:2 | Out-Null
if ($LASTEXITCODE -ge 8) { Estado 'Guardando a versao atual' 'erro' 'Nao foi possivel guardar a versao atual. Nada foi alterado.'; exit 1 }

# Ajustes locais do config.toml (nome do projeto e portas) sao mantidos na versao nova.
$cfgVelho = Get-Content -Encoding UTF8 (Join-Path $Destino 'supabase\config.toml')
$textoCfgVelho = ($cfgVelho -join "`n").Trim()
# Versoes novas leem o e-mail do Gmail do supabase\.env (SMTP_USER). Se ainda nao estiver la,
# usa o que estava escrito no config.toml antigo (ou um valor provisorio).
$envFile = Join-Path $Destino 'supabase\.env'
if (-not (Test-Path $envFile) -or -not (Select-String -Path $envFile -Pattern '^SMTP_USER=' -Quiet)) {
    $emailVelho = ($cfgVelho | Where-Object { $_ -match '^\s*user\s*=\s*"([^"]+@[^"]+)"' } | Select-Object -First 1) -replace '^\s*user\s*=\s*"([^"]+)".*$', '$1'
    if (-not $emailVelho) { $emailVelho = 'nao-configurado@exemplo.com' }
    Add-Content -Path $envFile -Value "`r`nSMTP_USER=$emailVelho"
    Log 'E-mail do Gmail levado para supabase\.env (SMTP_USER).'
}
$hashLockVelho = Hash (Join-Path $Destino 'package-lock.json')

# 3) Para o servidor
Estado 'Parando o servidor'
if ($ServidorPid -gt 0) { Stop-Process -Id $ServidorPid -Force -ErrorAction SilentlyContinue }
for ($i = 0; $i -lt 10 -and (Servidor-Ligado); $i++) { Start-Sleep -Seconds 1 }

function Voltar($motivo) {
    Estado 'Voltando para a versao anterior' 'andamento' $motivo
    Copiar $anterior $Destino | Out-Null
    robocopy (Join-Path $anterior 'dist-offline') (Join-Path $Destino 'dist-offline') /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:2 | Out-Null
    Npm | Out-Null
    $lig = Ligar-Servidor
    Estado 'Atualizacao cancelada' 'erro' "$motivo O sistema continua na versao anterior$(if (-not $lig) { ' (o servidor nao religou: use o icone Vacuum Center)' }). Copia dos dados: $arq"
    exit 1
}

# 4) Arquivos novos
Estado 'Copiando os arquivos novos'
if (-not (Copiar $Novo $Destino)) { Voltar 'Falha ao copiar os arquivos.' }
robocopy (Join-Path $Novo 'dist-offline') (Join-Path $Destino 'dist-offline') /MIR /NFL /NDL /NJH /NJS /NP /R:2 /W:2 | Out-Null
# O robocopy pula arquivo de mesmo tamanho e hora: a marca da versao vai sempre.
Copy-Item (Join-Path $Novo 'versao-git.txt') $Destino -Force -ErrorAction SilentlyContinue
$raizNova = Split-Path -Parent $Novo
if (Test-Path (Join-Path $raiz 'INSTALAR.cmd')) {
    Get-ChildItem $raizNova -File | Where-Object { $_.Name -match '\.(cmd|txt|md)$' } | Copy-Item -Destination $raiz -Force
}
Get-ChildItem (Join-Path $Destino 'windows') -File | Unblock-File -ErrorAction SilentlyContinue
$cfgPath = Join-Path $Destino 'supabase\config.toml'
$cfgNovo = Get-Content -Encoding UTF8 $cfgPath
$pv = @($cfgVelho | Select-String '^\s*(port|shadow_port)\s*=' ); $pn = @($cfgNovo | Select-String '^\s*(port|shadow_port)\s*=')
for ($i = 0; $i -lt $cfgNovo.Count; $i++) {
    if ($cfgNovo[$i] -match '^project_id\s*=') { $cfgNovo[$i] = ($cfgVelho | Where-Object { $_ -match '^project_id\s*=' } | Select-Object -First 1) }
}
if ($pv.Count -eq $pn.Count) { for ($k = 0; $k -lt $pn.Count; $k++) { $cfgNovo[$pn[$k].LineNumber - 1] = $pv[$k].Line } }
[IO.File]::WriteAllLines($cfgPath, [string[]]$cfgNovo, (New-Object Text.UTF8Encoding($false)))

# 5) Componentes (so se mudaram)
if ((Hash (Join-Path $Destino 'package-lock.json')) -ne $hashLockVelho -or -not (Test-Path $cli)) {
    Estado 'Atualizando componentes'
    if (-not (Npm)) { Voltar 'Falha ao baixar os componentes novos (internet?).' }
}

# 6) Banco: reinicia se a configuracao mudou (os dados ficam) e aplica as mudancas de estrutura
if ((($cfgNovo -join "`n").Trim()) -ne $textoCfgVelho) {
    Estado 'Reiniciando o banco com a nova configuracao'
    Supabase 'stop' | Out-Null
    if (-not (Supabase 'start -x imgproxy,logflare,vector,supavisor')) { Voltar 'O banco nao religou com a nova configuracao.' }
}
Estado 'Aplicando mudancas no banco de dados'
if (-not (Supabase 'migration up')) { Voltar 'Falha ao aplicar as mudancas no banco.' }

# 7) Religa
@{ sha = $Versao; data = $Data; atualizado_em = (Get-Date).ToString('o') } | ConvertTo-Json | Set-Content -Encoding utf8 (Join-Path $vc 'versao.json')
Estado 'Religando o servidor'
if (-not (Ligar-Servidor)) { Estado 'Religando o servidor' 'erro' 'Atualizado, mas o servidor nao religou. Use o icone Vacuum Center ou veja logs\servidor-erros.log.'; exit 1 }
Estado 'Atualizacao concluida' 'concluida'
exit 0
