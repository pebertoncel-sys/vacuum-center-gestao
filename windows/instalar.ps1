# Vacuum Center Gestao - instalacao completa no Windows a partir do repositorio.
# Uso: duplo clique em INSTALAR.cmd (na raiz do projeto). Pode rodar de novo sem perder dados.
#
# Para instalar sem perguntas (ex.: assistente de IA ou script), defina antes:
#   VC_ADMIN_EMAIL, VC_ADMIN_NOME, VC_ADMIN_SENHA  -> primeiro administrador
#   VC_AUTOSTART=S|N  (ligar junto com o Windows, padrao S)
#   VC_INSTALAR_PROGRAMAS=S  (instalar Node.js/Docker pelo winget sem perguntar)
#   VC_SEM_ATALHOS=1  (nao criar atalhos)   VC_NAO_INICIAR=1  (nao abrir o sistema no fim)
$ErrorActionPreference = 'Continue'
$base = $PSScriptRoot
$proj = Split-Path -Parent $base
Set-Location $proj
$Host.UI.RawUI.WindowTitle = 'Vacuum Center - instalacao'

function Passo($n, $t) { Write-Host ''; Write-Host "[$n/8] $t" -ForegroundColor Cyan }
function Ok($t)   { Write-Host "  OK  $t" -ForegroundColor Green }
function Aviso($t){ Write-Host "  !   $t" -ForegroundColor Yellow }
function Falha($t) { Write-Host ''; Write-Host "ERRO: $t" -ForegroundColor Red; Write-Host 'Corrija e rode o INSTALAR.cmd de novo (nada do que ja foi feito se perde).'; exit 1 }
function Pergunta($texto, $padrao = 'S') {
    $r = Read-Host "$texto (S/N) [$padrao]"; if (-not $r) { $r = $padrao }; return $r -match '^[sSyY]'
}
function Atualizar-Path {
    $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User')
}
function Instalar-Winget($id, $nome) {
    if (-not (Get-Command winget -ErrorAction SilentlyContinue)) { Falha "Instale o $nome manualmente e rode de novo." }
    $auto = $env:VC_INSTALAR_PROGRAMAS -match '^[sS]'
    if (-not $auto -and -not (Pergunta "  $nome nao encontrado. Instalar agora pelo winget (instalador oficial)?")) { Falha "$nome e necessario." }
    winget install --id $id --exact --silent --accept-package-agreements --accept-source-agreements
    Atualizar-Path
}

Write-Host '=== Vacuum Center Gestao - instalacao ===' -ForegroundColor White
Write-Host "Pasta do projeto: $proj"

# 1) Node.js 20+
Passo 1 'Node.js'
$v = (node --version 2>$null)
if (-not $v -or [int]($v.TrimStart('v').Split('.')[0]) -lt 20) {
    Instalar-Winget 'OpenJS.NodeJS.LTS' 'Node.js'
    $v = (node --version 2>$null); if (-not $v) { Falha 'Node.js instalado, mas o Windows ainda nao o enxerga. Feche esta janela e rode o INSTALAR.cmd de novo.' }
}
Ok "Node.js $v"

# 2) Docker Desktop
Passo 2 'Docker Desktop'
$dd = @("$env:ProgramFiles\Docker\Docker\Docker Desktop.exe", "$env:LOCALAPPDATA\Programs\DockerDesktop\Docker Desktop.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $dd -and -not (Get-Command docker -ErrorAction SilentlyContinue)) {
    Instalar-Winget 'Docker.DockerDesktop' 'Docker Desktop'
    Write-Host ''
    Aviso 'Docker Desktop instalado. REINICIE o computador, abra o Docker Desktop uma vez, aceite os termos'
    Aviso 'e rode o INSTALAR.cmd de novo para continuar.'
    exit 0
}
docker info --format '{{.ServerVersion}}' *> $null
if ($LASTEXITCODE -ne 0) {
    if ($dd) { Start-Process $dd }
    Write-Host '  Aguardando o Docker ficar pronto' -NoNewline
    for ($i = 0; $i -lt 100; $i++) {
        Start-Sleep -Seconds 3; Write-Host '.' -NoNewline
        docker info --format '{{.ServerVersion}}' *> $null; if ($LASTEXITCODE -eq 0) { break }
    }
    Write-Host ''
    if ($LASTEXITCODE -ne 0) { Falha 'O Docker nao respondeu. Abra o Docker Desktop, espere ficar "Running" e rode de novo.' }
}
Ok "Docker $(docker info --format '{{.ServerVersion}}' 2>$null)"

# 3) Dependencias do projeto (inclui a Supabase CLI)
Passo 3 'Dependencias (npm install)'
npm.cmd install --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { Falha 'npm install falhou (precisa de internet).' }
$cli = Join-Path $proj 'node_modules\@supabase\cli-windows-x64\bin\supabase.exe'
if (-not (Test-Path $cli)) { $cli = 'npx.cmd'; $cliArgs = @('supabase') } else { $cliArgs = @() }
function Supabase { & $cli @cliArgs @args }
Ok 'Dependencias instaladas'

# 4) Banco de dados local (Supabase no Docker)
Passo 4 'Banco de dados (na 1a vez baixa as imagens, pode levar 10-20 min)'
$envFile = Join-Path $proj 'supabase\.env'
if (-not (Test-Path $envFile)) {
    [IO.File]::WriteAllText($envFile, "# Senha de app do Gmail. Preencha com windows\configurar-email.ps1`r`nSMTP_PASSWORD=nao-configurada`r`n")
}
Supabase start -x 'imgproxy,logflare,vector,supavisor' | Where-Object { $_ -notmatch '^\s*\{' -and $_ -notmatch 'KEY|SECRET' }
if ($LASTEXITCODE -ne 0) { Falha 'O banco nao iniciou. Veja as mensagens acima (Docker ligado? internet na 1a vez?).' }
$st = (Supabase status -o env) -join "`n"
$anon = ([regex]::Match($st, 'ANON_KEY="?([^"\r\n]+)')).Groups[1].Value
$service = ([regex]::Match($st, 'SERVICE_ROLE_KEY="?([^"\r\n]+)')).Groups[1].Value
$apiUrl = ([regex]::Match($st, 'API_URL="?([^"\r\n]+)')).Groups[1].Value
$projeto = ([regex]::Match((Get-Content 'supabase\config.toml' -Raw), 'project_id\s*=\s*"([^"]+)"')).Groups[1].Value
$db = "supabase_db_$projeto"
Ok "Banco ligado ($apiUrl). Os dados ficam no Docker; NUNCA rode 'supabase db reset'."

# 5) Site (usa o build pronto; recompila se a chave do banco for diferente)
Passo 5 'Site'
$bundle = Get-ChildItem 'dist-offline\assets\index-*.js' -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $bundle -or -not (Select-String -Path $bundle.FullName -SimpleMatch $anon -Quiet)) {
    Write-Host '  Gerando o site com a chave deste banco...'
    [IO.File]::WriteAllText((Join-Path $proj '.env.local'), "VITE_SUPABASE_URL=$apiUrl`r`nVITE_SUPABASE_ANON_KEY=$anon`r`n")
    node node_modules/vite/bin/vite.js build --mode offline --outDir dist-offline
    if ($LASTEXITCODE -ne 0) { Falha 'Nao foi possivel gerar o site.' }
}
Ok 'Site pronto'

# 6) Primeiro administrador
Passo 6 'Primeiro administrador'
$temAdmin = (docker exec $db psql -U postgres -At -c "select count(*) from public.profiles where role = 'admin' and status = 'ACTIVE'") -as [int]
if ($temAdmin -gt 0) {
    Ok 'Ja existe administrador (use a conta existente).'
} else {
    $email = $env:VC_ADMIN_EMAIL; $nome = $env:VC_ADMIN_NOME; $senha = $env:VC_ADMIN_SENHA
    if (-not $email) { $email = Read-Host '  E-mail do administrador' }
    if (-not $nome)  { $nome = Read-Host '  Nome completo'; if (-not $nome) { $nome = 'Administrador' } }
    while (-not $senha -or $senha.Length -lt 12) {
        $s1 = Read-Host '  Senha (minimo 12 caracteres)' -AsSecureString
        $s2 = Read-Host '  Repita a senha' -AsSecureString
        $p1 = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s1))
        $p2 = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s2))
        if ($p1 -ne $p2) { Aviso 'As senhas nao conferem.'; continue }
        if ($p1.Length -lt 12) { Aviso 'Use pelo menos 12 caracteres.'; continue }
        $senha = $p1
    }
    $corpo = @{ email = $email.Trim().ToLower(); password = $senha; email_confirm = $true; user_metadata = @{ full_name = $nome } } | ConvertTo-Json
    try {
        $u = Invoke-RestMethod -Method Post -Uri "$apiUrl/auth/v1/admin/users" -Headers @{ apikey = $service; Authorization = "Bearer $service" } -ContentType 'application/json' -Body $corpo
    } catch { Falha "Nao foi possivel criar a conta: $($_.ErrorDetails.Message)" }
    $senha = $null; $p1 = $null; $p2 = $null
    $nomeSql = $nome.Replace("'", "''")
    docker exec $db psql -U postgres -q -v ON_ERROR_STOP=1 -c "insert into public.profiles (id, email, full_name, role, status, approved_at) values ('$($u.id)', lower('$($u.email)'), '$nomeSql', 'admin', 'ACTIVE', now()) on conflict (id) do update set role = 'admin', status = 'ACTIVE'"
    if ($LASTEXITCODE -ne 0) { Falha 'Conta criada, mas nao foi possivel torna-la administradora.' }
    Ok "Administrador criado: $($u.email)"
}

# 7) Atalhos e inicializacao com o Windows
Passo 7 'Atalhos'
if ($env:VC_SEM_ATALHOS -eq '1') {
    Aviso 'Atalhos nao criados (VC_SEM_ATALHOS=1).'
} else {
    $vbs = Join-Path $base 'iniciar-oculto.vbs'
    $sh = New-Object -ComObject WScript.Shell
    $ico = "$env:WINDIR\System32\shell32.dll"
    function Novo-Atalho($caminho, $alvo, $arg, $desc, $icone) {
        $l = $sh.CreateShortcut($caminho); $l.TargetPath = $alvo; $l.Arguments = $arg
        $l.WorkingDirectory = $base; $l.Description = $desc; $l.IconLocation = "$ico,$icone"; $l.Save()
    }
    $wscript = "$env:WINDIR\System32\wscript.exe"
    $desk = [Environment]::GetFolderPath('Desktop')
    Novo-Atalho (Join-Path $desk 'Vacuum Center.lnk') $wscript "`"$vbs`" abrir" 'Liga (se precisar) e abre o Vacuum Center' 13
    Novo-Atalho (Join-Path $desk 'Vacuum Center - Celulares.lnk') $wscript "`"$vbs`" celulares" 'Wi-Fi, endereco e QR code para celulares' 15
    Novo-Atalho (Join-Path $desk 'Vacuum Center - Desligar.lnk') $wscript "`"$vbs`" desligar" 'Desliga servidor e hotspot (dados ficam salvos)' 27
    Novo-Atalho (Join-Path $desk 'Vacuum Center (Terminal).lnk') "$env:WINDIR\System32\WindowsPowerShell\v1.0\powershell.exe" `
        "-NoProfile -ExecutionPolicy Bypass -NoExit -File `"$(Join-Path $base 'vacuum-center-terminal.ps1')`"" 'Liga o sistema mostrando os comandos' 13
    $auto = if ($env:VC_AUTOSTART) { $env:VC_AUTOSTART -match '^[sS]' } else { Pergunta '  Ligar o Vacuum Center sozinho ao entrar no Windows?' }
    $startup = Join-Path ([Environment]::GetFolderPath('Startup')) 'Vacuum Center (servidor).lnk'
    if ($auto) { Novo-Atalho $startup $wscript "`"$vbs`"" 'Liga Docker, hotspot e servidor do Vacuum Center ao entrar no Windows' 13; Ok 'Liga junto com o Windows' }
    else { Remove-Item $startup -ErrorAction SilentlyContinue }
    Ok 'Atalhos criados na Area de Trabalho'
}

# 8) Pronto
Passo 8 'Pronto'
Write-Host ''
Write-Host 'Instalacao concluida!' -ForegroundColor Green
Write-Host '  Sistema neste PC ......... http://localhost:5173'
Write-Host '  Celulares e outros PCs ... Configuracoes > Rede e celulares (hotspot, QR, link pela internet)'
Write-Host '  E-mail (opcional) ........ powershell -ExecutionPolicy Bypass -File windows\configurar-email.ps1'
if ($env:VC_NAO_INICIAR -ne '1') {
    Start-Process "$env:WINDIR\System32\wscript.exe" -ArgumentList "`"$(Join-Path $base 'iniciar-oculto.vbs')`" abrir"
    Write-Host '  Abrindo o sistema (aguarde o aviso perto do relogio)...'
}
