# Prepara uma maquina nova para rodar o Vacuum Center com a Supabase CLI.
# Uso (na pasta do projeto):  powershell -ExecutionPolicy Bypass -File scripts\setup-maquina.ps1
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

function Need($cmd, $dica) {
  if (-not (Get-Command $cmd -ErrorAction SilentlyContinue)) { Write-Host "FALTA: $cmd -> $dica" -ForegroundColor Red; $script:falta = $true }
  else { Write-Host "OK: $cmd" -ForegroundColor Green }
}
Need 'node'   'instale o Node.js 20+ em https://nodejs.org'
Need 'npm'    'vem com o Node.js'
Need 'docker' 'instale o Docker Desktop (so e preciso para "supabase start" local)'
if ($falta) { Write-Host 'Instale o que falta e rode de novo.'; exit 1 }

# libera scripts (npx.ps1) so para o usuario atual
if ((Get-ExecutionPolicy -Scope CurrentUser) -in 'Undefined','Restricted','AllSigned') {
  Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned -Force
}

npm.cmd install   # instala o site e a Supabase CLI (devDependency)
if (-not (Test-Path .env.local)) { Copy-Item .env.example .env.local; Write-Host 'Criado .env.local - preencha VITE_SUPABASE_URL e VITE_SUPABASE_ANON_KEY.' -ForegroundColor Yellow }

npx.cmd supabase --version

Write-Host @'

Proximos passos (manuais, pedem a sua conta):
  1) npx.cmd supabase login                      (abre o navegador; cole o codigo de verificacao)
  2) npx.cmd supabase link --project-ref SEU_ID  (projeto na nuvem)   -- OU --
     npx.cmd supabase start                      (banco local, usa Docker)
  3) npm.cmd run dev                             (site em http://localhost:5173)
'@
