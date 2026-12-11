# Vacuum Center - protege as portas deste computador no Firewall do Windows.
#
# 1) O banco (Supabase no Docker) abre portas que NÃO devem ser acessadas por outros aparelhos:
#    55321 API interna, 55322 banco de dados, 55323 Supabase Studio (painel sem senha),
#    55324 caixa de e-mails de teste, 55325-55329 demais serviços. Ficam bloqueadas.
# 2) O Windows costuma liberar o Node.js e o Docker em QUALQUER porta (aquela janela
#    "Permitir acesso"). Essas liberações amplas são desligadas e fica liberada só a porta
#    do app (5173), que é por onde celulares, tablets e outras filiais entram.
# 3) Compartilhamento de arquivos do Windows (portas 137-139 e 445) bloqueado em redes
#    públicas (Wi-Fi). Para voltar a compartilhar pastas: rode este script com -PermitirCompartilhamento.
#
# Pode rodar quantas vezes quiser (refaz as regras). Precisa de administrador: pede a permissão do Windows.

param([switch]$PermitirCompartilhamento)
$ErrorActionPreference = 'Stop'
$eAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $eAdmin) {
  $a = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
  if ($PermitirCompartilhamento) { $a += '-PermitirCompartilhamento' }
  $p = Start-Process powershell.exe -Verb RunAs -ArgumentList $a -Wait -PassThru
  exit $p.ExitCode
}

function Regra($nome, $desc, [hashtable]$opc) {
  Get-NetFirewallRule -DisplayName $nome -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  New-NetFirewallRule -DisplayName $nome -Description $desc -Direction Inbound @opc | Out-Null
}

# 1) Banco e serviços internos
Regra 'Vacuum Center - bloquear banco pela rede' `
  'Bloqueia o acesso de outros aparelhos ao banco, ao Supabase Studio e aos serviços internos (portas 55320-55329). O app continua funcionando pela porta 5173.' `
  @{ Action = 'Block'; Protocol = 'TCP'; LocalPort = '55320-55329'; Profile = 'Any' }

# 2) Só a porta do app liberada; liberações amplas do Node e do Docker desligadas
$porta = if ($env:VC_PORT) { $env:VC_PORT } else { '5173' }
Regra 'Vacuum Center - app (porta do sistema)' `
  "Libera a porta $porta, por onde celulares, tablets e filiais abrem o Vacuum Center." `
  @{ Action = 'Allow'; Protocol = 'TCP'; LocalPort = $porta; Profile = 'Any' }
$amplas = @(Get-NetFirewallApplicationFilter | Where-Object { $_.Program -match '\\(node|com\.docker\.backend)\.exe$' } |
  Get-NetFirewallRule | Where-Object { $_.Direction -eq 'Inbound' -and $_.Action -eq 'Allow' -and $_.Enabled -eq 'True' })
foreach ($r in $amplas) { Disable-NetFirewallRule -Name $r.Name }

# 3) Compartilhamento de arquivos em redes públicas
$nomeSmb = 'Vacuum Center - bloquear compartilhamento em rede publica'
Get-NetFirewallRule -DisplayName $nomeSmb -ErrorAction SilentlyContinue | Remove-NetFirewallRule
Get-NetFirewallRule -DisplayName "$nomeSmb (UDP)" -ErrorAction SilentlyContinue | Remove-NetFirewallRule
if (-not $PermitirCompartilhamento) {
  Regra $nomeSmb 'Bloqueia o compartilhamento de arquivos do Windows (139, 445) em redes públicas como o Wi-Fi.' `
    @{ Action = 'Block'; Protocol = 'TCP'; LocalPort = @('139', '445'); Profile = 'Public' }
  Regra "$nomeSmb (UDP)" 'Idem, nomes de rede (NetBIOS 137, 138).' `
    @{ Action = 'Block'; Protocol = 'UDP'; LocalPort = @('137', '138'); Profile = 'Public' }
}

# 4) Hotspot do Windows sem "economia de energia": por padrão ele desliga sozinho depois de
#    5 minutos sem nenhum aparelho conectado, e os celulares perdiam o sistema. Aqui fica sempre ligado.
try {
  $ics = 'HKLM:\SYSTEM\CurrentControlSet\Services\icssvc\Settings'
  if (-not (Test-Path $ics)) { New-Item -Path $ics -Force | Out-Null }
  $antes = (Get-ItemProperty -Path $ics -Name PeerlessTimeoutEnabled -ErrorAction SilentlyContinue).PeerlessTimeoutEnabled
  if ($antes -ne 0) {
    Set-ItemProperty -Path $ics -Name PeerlessTimeoutEnabled -Type DWord -Value 0
    # Vale depois de reiniciar o servico do hotspot (o servidor do Vacuum Center religa o hotspot em ate 1 minuto).
    Restart-Service icssvc -Force -ErrorAction SilentlyContinue
  }
  Write-Host 'Hotspot: nao desliga mais sozinho quando fica sem aparelhos.'
} catch { Write-Host "Hotspot: nao consegui desligar a economia de energia ($($_.Exception.Message))." }

$log = Join-Path $env:ProgramData 'VacuumCenter-firewall.txt'
"$(Get-Date -Format s) regras aplicadas: banco bloqueado, porta $porta liberada, $($amplas.Count) liberacao(oes) ampla(s) desligada(s), compartilhamento $(if ($PermitirCompartilhamento) {'permitido'} else {'bloqueado em rede publica'})" |
  Out-File -FilePath $log -Append -Encoding utf8
Write-Host 'Pronto: Firewall do Vacuum Center ajustado.' -ForegroundColor Green
exit 0
