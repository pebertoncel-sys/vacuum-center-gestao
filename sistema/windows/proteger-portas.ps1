# Vacuum Center - protege as portas do banco no Firewall do Windows.
#
# O banco (Supabase no Docker) abre portas que NÃO devem ser acessadas por outros aparelhos:
#   55321 API interna, 55322 banco de dados, 55323 Supabase Studio (painel sem senha),
#   55324 caixa de e-mails de teste, 55325-55329 demais serviços.
# O sistema usa essas portas só de dentro deste computador (o servidor do app na porta 5173
# repassa tudo), então bloquear pela rede não muda nada para quem usa o app.
# Celulares e tablets continuam entrando pela porta 5173 normalmente.
#
# Precisa de administrador: se não estiver, pede a permissão do Windows (UAC).

$ErrorActionPreference = 'Stop'
$eAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $eAdmin) {
  Start-Process powershell.exe -Verb RunAs -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"") -Wait
  exit $LASTEXITCODE
}

$nome = 'Vacuum Center - bloquear banco pela rede'
Get-NetFirewallRule -DisplayName $nome -ErrorAction SilentlyContinue | Remove-NetFirewallRule
New-NetFirewallRule -DisplayName $nome `
  -Description 'Bloqueia o acesso de outros aparelhos ao banco, ao Supabase Studio e aos serviços internos (portas 55320-55329). O app continua funcionando pela porta 5173.' `
  -Direction Inbound -Action Block -Protocol TCP -LocalPort '55320-55329' -Profile Any | Out-Null

$log = Join-Path $env:ProgramData 'VacuumCenter-firewall.txt'
"$(Get-Date -Format s) regra '$nome' aplicada (TCP 55320-55329, todos os perfis)" | Out-File -FilePath $log -Append -Encoding utf8
Write-Host 'Pronto: banco e painel do Supabase bloqueados para outros aparelhos da rede.' -ForegroundColor Green
exit 0
