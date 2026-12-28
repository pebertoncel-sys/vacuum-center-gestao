$ErrorActionPreference = 'Continue'
$proj = Join-Path $PSScriptRoot 'vacuum-center-gestao'
$pacoteApp = Join-Path (Split-Path -Parent $PSScriptRoot) 'app'
$pacote = Test-Path (Join-Path $pacoteApp 'offline.mjs')
if ($pacote) { $proj = $pacoteApp }
elseif (Test-Path (Join-Path (Split-Path -Parent $PSScriptRoot) 'offline.mjs')) { $proj = Split-Path -Parent $PSScriptRoot }
$envFile = Join-Path $proj 'supabase\.env'
$cli = Join-Path $proj 'node_modules\@supabase\cli-windows-x64\bin\supabase.exe'

Write-Host ''
Write-Host '=== Vacuum Center - e-mail que envia os convites (Gmail) ===' -ForegroundColor Cyan
while ($true) {
    $gmail = (Read-Host 'Endereco do Gmail que vai enviar os e-mails').Trim().ToLower()
    if ($gmail -match '^[^@\s]+@[^@\s]+\.[^@\s]+$') { break }
    Write-Host 'Digite um e-mail valido.' -ForegroundColor Yellow
}
Write-Host ''
Write-Host 'Agora cole a SENHA DE APP do Google (16 letras). Ela nao aparece enquanto voce cola.'
Write-Host 'Gere em: https://myaccount.google.com/apppasswords'
Write-Host ''

while ($true) {
    $sec = Read-Host 'Senha de app' -AsSecureString
    $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try { $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr) }
    $plain = ($plain -replace '\s', '')
    if ($plain -match '^[A-Za-z]{16}$') { break }
    Write-Host "Formato invalido: a senha de app tem 16 letras (voce colou $($plain.Length) caracteres). Tente de novo." -ForegroundColor Yellow
}

$content = "# E-mail e senha de app do Google para o envio de e-mails (nao versionado).`r`nSMTP_USER=$gmail`r`nSMTP_PASSWORD=$plain`r`n"
# As chaves proprias do banco (criadas pelo sistema) ficam: sem elas ele voltaria as chaves padrao.
if (Test-Path $envFile) { $chaves = @(Get-Content $envFile | Where-Object { $_ -match '^SUPABASE_AUTH_' }); if ($chaves.Count) { $content = $content.TrimEnd() + "`r`n" + ($chaves -join "`r`n") + "`r`n" } }
[IO.File]::WriteAllText($envFile, $content, (New-Object Text.UTF8Encoding($false)))
$plain = $null
Write-Host 'E-mail e senha salvos.' -ForegroundColor Green

Write-Host 'Reiniciando os servicos (os dados sao mantidos)...'
Push-Location $proj
& $cli stop 2>&1 | Out-Null
$extra = if ($pacote) { @('-x', 'edge-runtime,imgproxy,logflare,vector,supavisor') } else { @() }
& $cli start @extra 2>&1 | Select-String -Pattern 'error|failed' | ForEach-Object { Write-Host $_ -ForegroundColor Red }
Pop-Location

Write-Host ''
Write-Host 'Pronto. Pode fechar esta janela.' -ForegroundColor Green
Read-Host 'Aperte Enter para fechar'
