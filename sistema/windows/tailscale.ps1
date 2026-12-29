# Tailscale deste computador: instala (se faltar), entra na conta e liga o link https da internet (Funnel).
# Chamado pelo INSTALAR.cmd e por Configuracoes > Rede e celulares. Pode rodar de novo quantas vezes quiser.
#   VC_TS_EXE  outro caminho do tailscale.exe (testes)
param([int]$Porta = 5173, [switch]$Janela)
$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
function Ok($t)    { Write-Host "  OK  $t" -ForegroundColor Green }
function Info($t)  { Write-Host "      $t" }
function Aviso($t) { Write-Host "  !   $t" -ForegroundColor Yellow }
function Fim([int]$codigo) { if ($Janela) { Write-Host ''; Read-Host '  Aperte Enter para fechar' | Out-Null }; exit $codigo }
function Achar-Exe {
    if ($env:VC_TS_EXE) { return $env:VC_TS_EXE }
    $c = Join-Path $env:ProgramFiles 'Tailscale\tailscale.exe'
    if (Test-Path $c) { return $c }
    return (Get-Command tailscale.exe -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)
}
# Roda um comando do Tailscale sem travar: devolve o texto assim que ele termina, mostra um link ou estoura o tempo.
function Rodar([string]$argumentos, [int]$segundos = 20) {
    $s1 = [IO.Path]::GetTempFileName(); $s2 = [IO.Path]::GetTempFileName()
    $txt = ''
    try {
        $p = Start-Process -FilePath $script:exe -ArgumentList $argumentos -NoNewWindow -PassThru -RedirectStandardOutput $s1 -RedirectStandardError $s2
        $ate = (Get-Date).AddSeconds($segundos)
        while ($true) {
            $acabou = $p.HasExited
            $txt = (@($s1, $s2) | ForEach-Object { try { $f = [IO.File]::Open($_, 'Open', 'Read', 'ReadWrite'); $l = New-Object IO.StreamReader($f, [Text.Encoding]::UTF8); $l.ReadToEnd(); $l.Close() } catch { '' } }) -join "`n"
            if ($acabou -or $txt -match 'https://login\.tailscale\.com/\S+' -or (Get-Date) -gt $ate) { break }
            Start-Sleep -Milliseconds 400
        }
        if (-not $p.HasExited) { $script:aberto = $p } else { $script:aberto = $null }
    } catch { $txt = "$($_.Exception.Message)" }
    Remove-Item $s1, $s2 -Force -ErrorAction SilentlyContinue
    return $txt
}
function Encerrar { if ($script:aberto -and -not $script:aberto.HasExited) { Stop-Process -Id $script:aberto.Id -Force -ErrorAction SilentlyContinue }; $script:aberto = $null }
function Ler-Json([string]$txt) { $i = $txt.IndexOf('{'); if ($i -lt 0) { return $null }; try { return ($txt.Substring($i) | ConvertFrom-Json) } catch { return $null } }
function Estado { $t = Rodar 'status --json'; Encerrar; $j = Ler-Json $t; if ($j) { return "$($j.BackendState)" }; return '' }
function Link-Publico {
    $f = Ler-Json (Rodar 'funnel status --json'); Encerrar
    $on = $f -and $f.AllowFunnel -and @($f.AllowFunnel.PSObject.Properties | Where-Object { $_.Value }).Count -gt 0
    if (-not $on) { return '' }
    $j = Ler-Json (Rodar 'status --json'); Encerrar
    if ($j -and $j.Self.DNSName) { return "https://$("$($j.Self.DNSName)".TrimEnd('.'))" }
    return ''
}
# Espera algo acontecer no navegador (ate 10 minutos). Enter pula.
function Esperar([scriptblock]$pronto, [string]$texto) {
    Write-Host "      $texto (aperte Enter para deixar para depois)" -NoNewline
    for ($i = 0; $i -lt 200; $i++) {
        if (& $pronto) { Write-Host ''; return $true }
        Write-Host '.' -NoNewline
        for ($k = 0; $k -lt 6; $k++) { Start-Sleep -Milliseconds 500; try { if ([Console]::KeyAvailable -and [Console]::ReadKey($true).Key -eq 'Enter') { Write-Host ''; return $false } } catch { } }
        if ($env:VC_TS_TENTATIVAS -and $i -ge [int]$env:VC_TS_TENTATIVAS) { break }
    }
    Write-Host ''
    return $false
}
function Abrir([string]$link) { Info "Se o navegador nao abrir, copie este endereco: $link"; if (-not $env:VC_TS_EXE) { Start-Process $link } }

# 1) Programa
$script:exe = Achar-Exe
if (-not $script:exe) {
    Info 'Baixando o Tailscale do site oficial (cerca de 170 MB)...'
    $tmp = Join-Path $env:TEMP 'vc-tailscale'; New-Item -ItemType Directory -Force $tmp | Out-Null
    $msi = Join-Path $tmp 'tailscale-setup.msi'
    $arq = if ($env:PROCESSOR_ARCHITECTURE -eq 'ARM64') { 'arm64' } else { 'amd64' }
    try { Invoke-WebRequest -UseBasicParsing "https://pkgs.tailscale.com/stable/tailscale-setup-latest-$arq.msi" -OutFile $msi -ErrorAction Stop }
    catch { Aviso 'Nao consegui baixar o Tailscale. Confira a internet e tente de novo.'; Fim 1 }
    $assin = Get-AuthenticodeSignature $msi
    if ($assin.Status -ne 'Valid' -or $assin.SignerCertificate.Subject -notmatch 'O=Tailscale Inc') { Remove-Item $msi -Force; Aviso 'O instalador do Tailscale nao tem a assinatura oficial, entao nao foi usado.'; Fim 1 }
    Aviso 'O Windows vai pedir autorizacao para instalar o Tailscale. Clique em SIM.'
    try { $p = Start-Process msiexec.exe -Verb RunAs -Wait -PassThru -ArgumentList '/i', "`"$msi`"", '/qn', '/norestart' } catch { Aviso 'A autorizacao do Windows foi recusada: o Tailscale nao foi instalado.'; Fim 1 }
    Remove-Item $msi -Force -ErrorAction SilentlyContinue
    $script:exe = Achar-Exe
    if ($p.ExitCode -notin 0, 3010 -or -not $script:exe) { Aviso "O Tailscale nao instalou (codigo $($p.ExitCode))."; Fim 1 }
    Ok 'Tailscale instalado'
}

# 2) Conta
$e = Estado
for ($i = 0; $i -lt 15 -and ($e -eq '' -or $e -in 'NoState', 'Starting'); $i++) {
    if ($i -eq 0 -and $e -eq '') { try { Start-Service Tailscale -ErrorAction Stop } catch { } }
    Start-Sleep -Seconds 2; $e = Estado
}
if ($e -eq '') { Aviso 'O Tailscale nao respondeu. Abra o Tailscale pelo menu Iniciar e tente de novo.'; Fim 1 }
if ($e -eq 'Stopped') { Rodar 'up' 20 | Out-Null; Encerrar; $e = Estado }
if ($e -ne 'Running') {
    $t = Rodar 'login' 30
    $link = [regex]::Match($t, 'https://login\.tailscale\.com/\S+').Value
    if ($link) { Info 'Entre na sua conta do Tailscale na pagina que vai abrir (gratuito; pode usar a conta do Google).'; Abrir $link }
    $ok = Esperar { (Estado) -eq 'Running' } 'Aguardando voce entrar na conta'
    Encerrar
    if (-not $ok) { Aviso 'O Tailscale ainda nao entrou na conta. Depois: Configuracoes > Rede e celulares.'; Fim 2 }
}
Ok 'Tailscale conectado'

# 3) Link da internet
$pub = Link-Publico
if (-not $pub) {
    $t = Rodar "funnel --bg $Porta" 30
    $link = [regex]::Match($t, 'https://login\.tailscale\.com/\S+').Value
    if ($link) {
        Info 'Falta autorizar o link da internet na sua conta: na pagina que vai abrir, confirme a ativacao do Funnel.'
        Abrir $link
        $script:vez = 0
        $ok = Esperar { if (Link-Publico) { return $true }; $script:vez++; if ($script:vez % 4 -eq 0) { Rodar "funnel --bg $Porta" 10 | Out-Null; Encerrar }; return $false } 'Aguardando a autorizacao'
    }
    Encerrar
    $pub = Link-Publico
    if (-not $pub) {
        Aviso 'O link da internet ainda nao foi ligado. Tente de novo em Configuracoes > Rede e celulares > Ativar link publico.'
        if (-not $link -and $t.Trim()) { Info "O Tailscale respondeu: $($t.Trim() -replace '\s+', ' ')" }
        Fim 3
    }
}
# O sistema passa a religar o link sozinho se ele cair.
$vc = Join-Path (Split-Path -Parent $PSScriptRoot) '.vc'
if (Test-Path $vc) { [IO.File]::WriteAllText((Join-Path $vc 'internet.json'), '{"manter_link_publico":true}') }
Ok "Link da internet ligado: $pub"
Fim 0
