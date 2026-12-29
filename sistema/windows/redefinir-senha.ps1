# Cria uma senha nova para uma conta, direto no computador do sistema (sem e-mail).
# Chamado pelo "REDEFINIR SENHA.cmd" e pelo INSTALAR.cmd. So funciona em quem tem acesso a este computador.
#   VC_REDEFINIR_EMAIL, VC_REDEFINIR_SENHA  sem perguntas (testes)
$ErrorActionPreference = 'Continue'
$proj = Split-Path -Parent $PSScriptRoot
# Aberto pela pasta baixada: usa o sistema instalado.
if (-not (Test-Path (Join-Path $proj 'node_modules')) -and (Test-Path (Join-Path $env:USERPROFILE 'Vacuum Center\sistema\offline.mjs'))) { $proj = Join-Path $env:USERPROFILE 'Vacuum Center\sistema' }
function Erro($t) { Write-Host "  ERRO: $t" -ForegroundColor Red; exit 1 }
$cli = Join-Path $proj 'node_modules\@supabase\cli-windows-x64\bin\supabase.exe'
if (-not (Test-Path $cli)) { Erro 'O sistema nao esta instalado neste computador. Rode o INSTALAR primeiro.' }
Set-Location $proj
Write-Host ''
Write-Host '  VACUUM CENTER - CRIAR SENHA NOVA' -ForegroundColor Cyan
$st = (cmd.exe /c "`"$cli`" status -o env 2>nul") -join "`n"
$service = ([regex]::Match($st, 'SERVICE_ROLE_KEY="?([^"\r\n]+)')).Groups[1].Value
$apiUrl = ([regex]::Match($st, 'API_URL="?([^"\r\n]+)')).Groups[1].Value
if (-not $service -or -not $apiUrl) { Erro 'O banco de dados esta desligado. Abra o Vacuum Center, espere ligar e tente de novo.' }
$db = "supabase_db_$(([regex]::Match((Get-Content 'supabase\config.toml' -Raw), 'project_id\s*=\s*"([^"]+)"')).Groups[1].Value)"

$linha = ''
for ($t = 1; $t -le 5 -and -not $linha; $t++) {
    $email = if ($env:VC_REDEFINIR_EMAIL) { $env:VC_REDEFINIR_EMAIL } else { Read-Host '      E-mail da conta' }
    $email = "$email".Trim().ToLower()
    $linha = "$(docker exec $db psql -U postgres -At -F '|' -c "select id, status from public.profiles where lower(email) = '$($email.Replace("'", "''"))' limit 1")".Trim()
    if (-not $linha) { Write-Host '  !   Nao existe conta com esse e-mail neste sistema.' -ForegroundColor Yellow; if ($env:VC_REDEFINIR_EMAIL) { exit 1 } }
}
if (-not $linha) { exit 1 }
$id, $status = $linha.Split('|')
$senha = $env:VC_REDEFINIR_SENHA
while ($true) {
    if (-not $senha) {
        Write-Host '      Escolha uma senha com pelo menos 12 caracteres, com letras e numeros (nao aparece enquanto digita).'
        $p = @('Senha nova', 'Repita a senha') | ForEach-Object { [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR((Read-Host "      $_" -AsSecureString))) }
        if ($p[0] -cne $p[1]) { Write-Host '  !   As duas senhas ficaram diferentes. Tente de novo.' -ForegroundColor Yellow; continue }
        $senha = $p[0]
    }
    if ($senha.Length -ge 12 -and $senha -match '[A-Za-z]' -and $senha -match '\d') { break }
    Write-Host '  !   Use pelo menos 12 caracteres, com letras e numeros.' -ForegroundColor Yellow
    if ($env:VC_REDEFINIR_SENHA) { exit 1 }
    $senha = $null
}
try {
    $corpo = @{ password = [string]$senha } | ConvertTo-Json
    Invoke-RestMethod -Method Put -Uri "$apiUrl/auth/v1/admin/users/$id" -Headers @{ apikey = $service; Authorization = "Bearer $service" } -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($corpo)) -TimeoutSec 30 | Out-Null
} catch { Erro "Nao consegui trocar a senha: $($_.Exception.Message)" }
$senha = $null; $p = $null; $corpo = $null
Write-Host "  OK  Senha nova criada para $email. Ja pode entrar com ela." -ForegroundColor Green
if ($status -ne 'ACTIVE') { Write-Host '  !   Esta conta nao esta ativa: um administrador precisa liberar o acesso em Usuarios.' -ForegroundColor Yellow }
