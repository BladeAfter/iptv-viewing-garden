# Publica o endereco publico atual no repositorio e no portal.
#
#   .\deploy\publica.ps1            usa o endereco do tunel em deploy\public-url.txt
#   .\deploy\publica.ps1 -Url https://xxx.trycloudflare.com
#   .\deploy\publica.ps1 -NoPush    so atualiza localmente, sem git
#
param(
  [string]$Url = '',
  [string]$Repo = 'C:\Users\Allan\AppData\Local\Temp\opencode\iptv-viewing-garden',
  [switch]$NoPush
)

$ErrorActionPreference = 'Stop'
$deploy = $PSScriptRoot
$root = Split-Path -Parent $deploy

if (-not $Url) {
  $file = Join-Path $deploy 'public-url.txt'
  if (-not (Test-Path $file)) { throw 'Sem endereco: rode deploy\start.ps1 ou passe -Url.' }
  $Url = (Get-Content $file -Raw).Trim()
}
$Url = $Url.TrimEnd('/')
if ($Url -notmatch '^https?://') { throw "Endereco invalido: $Url" }

$json = @{
  url       = $Url
  updatedAt = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
  note      = 'Endereco publico do Lunyx Play. O app le este arquivo e segue a URL automaticamente.'
} | ConvertTo-Json

Set-Content -Path (Join-Path $deploy 'public-url.txt') -Value $Url -Encoding ascii
Set-Content -Path (Join-Path $deploy 'public-url.json') -Value $json -Encoding utf8
Write-Host ("  local:     {0}" -f (Join-Path $deploy 'public-url.json'))

if ($NoPush) { Write-Host '  push:      pulado (-NoPush)'; return }
if (-not (Test-Path (Join-Path $Repo '.git'))) {
  Write-Host ("  aviso:     repositorio nao encontrado em {0}, sem push" -f $Repo)
  return
}

Copy-Item (Join-Path $deploy 'public-url.json') (Join-Path $Repo 'deploy\public-url.json') -Force
Push-Location $Repo
try {
  git add deploy/public-url.json | Out-Null
  git -c user.name='BladeAfter' -c user.email='104870270+BladeAfter@users.noreply.github.com' `
    commit -m "Atualiza endereco publico do portal: $Url" | Out-Null
  git push origin main 2>&1 | Out-Null
  Write-Host '  push:      enviado'
} catch {
  Write-Host ("  push:      falhou ({0}) - arquivo local atualizado" -f $_.Exception.Message)
} finally {
  Pop-Location
}
