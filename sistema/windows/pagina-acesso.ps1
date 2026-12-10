# Gera "Acesso-Celulares.html": endereco do sistema, rede do hotspot e QR code.
$ErrorActionPreference = 'Continue'
$base = $PSScriptRoot

Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType = WindowsRuntime]
$null = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager, Windows.Networking.NetworkOperators, ContentType = WindowsRuntime]
$ssid = ''; $senha = ''; $ligado = $false
try {
    $p = [Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile()
    $tm = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]::CreateFromConnectionProfile($p)
    $c = $tm.GetCurrentAccessPointConfiguration()
    $ssid = $c.Ssid; $senha = $c.Passphrase; $ligado = ($tm.TetheringOperationalState -eq 'On')
} catch { }

$ipHot = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -like '192.168.137.*' } | Select-Object -First 1).IPAddress
$ip = if ($ipHot) { $ipHot } else {
    (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -match '^(192\.168|10\.)' -and $_.InterfaceAlias -notmatch 'vEthernet|WSL' } | Select-Object -First 1).IPAddress
}
$url = "http://$ip`:5173"

# QR codes gerados pelo proprio sistema (qr.mjs): nao precisa de Python nem de internet.
$sistema = Split-Path -Parent $base
$node = if (Test-Path (Join-Path $sistema 'node\node.exe')) { Join-Path $sistema 'node\node.exe' } else { 'node' }
$qrMod = ([Uri](Join-Path $sistema 'qr.mjs')).AbsoluteUri
function Get-QrSvg([string]$texto) {
    $env:VC_QR_TEXTO = $texto
    $svg = & $node -e "import('$qrMod').then(m => process.stdout.write(m.qrSvg(process.env.VC_QR_TEXTO)))" 2>$null
    Remove-Item Env:VC_QR_TEXTO -ErrorAction SilentlyContinue
    return ($svg -join '')
}
Remove-Item (Join-Path $base 'Acesso-Celular-QR.png'), (Join-Path $base 'Acesso-Wifi-QR.png') -ErrorAction SilentlyContinue

# Link da internet (Tailscale Funnel), se estiver ligado: funciona em qualquer rede e instala o app.
$publico = $null
$ts = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
if (Test-Path $ts) {
    try {
        $f = & $ts funnel status --json 2>$null | ConvertFrom-Json
        $nome = ($f.AllowFunnel.PSObject.Properties | Where-Object { $_.Value } | Select-Object -First 1).Name
        if ($nome) { $publico = 'https://' + ($nome -replace ':443$', '') }
    } catch { }
}
$qr = Get-QrSvg $url

# QR do Wi-Fi: o celular le com a camera e conecta sem digitar a senha.
$qrWifi = ''
if ($ipHot -and $ligado -and $ssid) {
    $esc = { param($v) ([string]$v) -replace '([\\;,:"])', '\$1' }
    $wifiTxt = "WIFI:T:WPA;S:$(& $esc $ssid);P:$(& $esc $senha);;"
    $qrWifi = Get-QrSvg $wifiTxt
}

function Format-Html($s) { [System.Net.WebUtility]::HtmlEncode([string]$s) }
$blocoInternet = if ($publico) {
    "<div class='destaque'><p class='passo'><b>Pela internet (recomendado)</b>: aponte a camera do celular, toque no link e entre. Funciona em qualquer Wi-Fi ou no 4G e instala como app.</p>$(Get-QrSvg $publico)<p class='url'>$(Format-Html $publico)</p></div><p class='sub'>Ou, sem internet, pela rede local:</p>"
} else { '' }
$wifi = if ($ipHot -and $ligado) {
    "<p class='passo'>1. Leia este QR code com a camera do celular e toque em <b>Conectar</b>:</p>$qrWifi<p class='nota'>Ou entre no Wi-Fi <b>$(Format-Html $ssid)</b> com a senha <b class='code'>$(Format-Html $senha)</b></p><hr>"
} else { "<p class='passo'>1. Conecte o celular na mesma rede Wi-Fi deste computador.</p>" }

$html = @"
<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Vacuum Center - acesso pelo celular</title>
<style>body{font-family:Segoe UI,Arial,sans-serif;background:#0f1b2d;color:#fff;display:flex;justify-content:center;padding:32px}
.card{background:#fff;color:#0f1b2d;border-radius:16px;padding:32px;max-width:520px;text-align:center;box-shadow:0 10px 40px #0006}
h1{margin:0 0 4px;font-size:26px}.sub{color:#5b6b80;margin:0 0 20px}.passo{font-size:18px;line-height:1.5;margin:14px 0}
.code{font-family:Consolas,monospace;background:#eef2f7;padding:2px 8px;border-radius:6px}.url{font-size:24px;font-weight:700;color:#1d4ed8}
svg{width:280px;height:280px;margin:8px auto;display:block}.destaque{border:2px solid #1d4ed8;border-radius:14px;padding:16px;margin-bottom:16px}.nota{color:#5b6b80;font-size:13px;margin-top:8px}hr{border:0;border-top:1px solid #e2e8f0;margin:20px 0}</style></head>
<body><div class="card"><h1>Vacuum Center</h1><p class="sub">Acesso pelo celular, tablet ou outro computador</p>
$blocoInternet
$wifi
<p class="passo">2. Leia o QR code ou abra no navegador:<br><span class="url">$(Format-Html $url)</span></p>
$qr
<p class="nota">Este computador precisa ficar ligado. Atualizado em $(Get-Date -Format 'dd/MM/yyyy HH:mm').</p>
</div></body></html>
"@
[IO.File]::WriteAllText((Join-Path $base 'Acesso-Celulares.html'), $html, (New-Object Text.UTF8Encoding($false)))
"Pagina de acesso atualizada: $url"
