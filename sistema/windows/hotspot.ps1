# Liga o Hotspot Movel do Windows (compartilha a internet deste PC por Wi-Fi).
# Uso: powershell -File hotspot.ps1 [ligar|desligar|status]
param([string]$acao = 'ligar')
$ErrorActionPreference = 'Stop'

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, [Type]$t) {
    $task = $asTaskGeneric.MakeGenericMethod($t).Invoke($null, @($op))
    $task.Wait(-1) | Out-Null
    $task.Result
}

$null = [Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType = WindowsRuntime]
$null = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager, Windows.Networking.NetworkOperators, ContentType = WindowsRuntime]

$profile = [Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile()
if (-not $profile) { Write-Host 'Este PC nao esta conectado a nenhuma rede. Conecte no Wi-Fi ou cabo e tente de novo.' -ForegroundColor Red; exit 1 }
$tm = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]::CreateFromConnectionProfile($profile)
$cfg = $tm.GetCurrentAccessPointConfiguration()

switch ($acao) {
    'desligar' {
        if ($tm.TetheringOperationalState -eq 'On') {
            $r = Await ($tm.StopTetheringAsync()) ([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult])
            Write-Host "Hotspot desligado ($($r.Status))."
        } else { Write-Host 'Hotspot ja estava desligado.' }
    }
    'json' {
        [pscustomobject]@{
            estado   = [string]$tm.TetheringOperationalState
            ssid     = $cfg.Ssid
            senha    = $cfg.Passphrase
            aparelhos = $tm.ClientCount
            maximo   = $tm.MaxClientCount
        } | ConvertTo-Json -Compress
    }
    'status' {
        Write-Host "Estado: $($tm.TetheringOperationalState) | Rede: $($cfg.Ssid) | Banda: $($cfg.Band) | Aparelhos: $($tm.ClientCount)/$($tm.MaxClientCount)"
    }
    default {
        if ($tm.TetheringOperationalState -ne 'On') {
            $r = Await ($tm.StartTetheringAsync()) ([Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult])
            if ($r.Status -ne 'Success') {
                Write-Host "Nao foi possivel ligar o hotspot: $($r.Status) $($r.AdditionalErrorMessage)" -ForegroundColor Red
                Write-Host 'Tente ligar manualmente em Configuracoes > Rede e Internet > Hotspot movel.'
                exit 1
            }
            Write-Host 'Hotspot foi religado agora (RELIGADO).'
        }
        Write-Host ''
        Write-Host '=== Hotspot Movel ligado ===' -ForegroundColor Green
        Write-Host "Nome da rede (Wi-Fi): $($cfg.Ssid)"
        Write-Host "Senha da rede:        $($cfg.Passphrase)"
        Write-Host 'Conecte o celular/tablet nessa rede e abra o endereco do hotspot mostrado pelo servidor.'
    }
}
