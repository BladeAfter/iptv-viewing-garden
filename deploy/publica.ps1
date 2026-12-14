# Publica o endereco publico atual para o app e para o repositorio.
#
#   .\deploy\publica.ps1                    usa o endereco de deploy\public-url.txt
#   .\deploy\publica.ps1 -Url https://...   publica um endereco especifico
#   .\deploy\publica.ps1 -NoPush            so atualiza os arquivos locais
#
param(
  [string]$Url = '',
  [string]$Repo = 'C:\Users\Allan\AppData\Local\Temp\opencode\iptv-viewing-garden',
  [string]$GistId = 'ef24c7174c2574dd9ed99bbe931f5a84',
  [string]$Topic = 'lunyx-play-endpoint',
  [switch]$NoPush
)

$ErrorActionPreference = 'Stop'
$deploy = $PSScriptRoot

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

$utf8 = New-Object System.Text.UTF8Encoding($false)
Set-Content -Path (Join-Path $deploy 'public-url.txt') -Value $Url -Encoding ascii
[System.IO.File]::WriteAllText((Join-Path $deploy 'public-url.json'), $json, $utf8)
Write-Host ("  local:     {0}" -f $Url)

if ($NoPush) {
  Write-Host '  publicacao: pulada (-NoPush)'
  return
}

$tmp = Join-Path $env:TEMP 'lunyx-publica.json'

# 1. Gist publico (o app le primeiro daqui).
try {
  $payload = @{ description = 'Lunyx Play - endereco publico do portal'; files = @{ 'public-url.json' = @{ content = [string]$json } } } | ConvertTo-Json -Depth 5
  [System.IO.File]::WriteAllText($tmp, $payload, $utf8)
  gh api --method PATCH "/gists/$GistId" --input $tmp 2>&1 | Out-Null
  if ($LASTEXITCODE -eq 0) { Write-Host '  gist:      atualizado' }
  else { Write-Host '  gist:      falhou (veja a saida do gh)' }
} catch {
  Write-Host ("  gist:      falhou ({0})" -f $_.Exception.Message)
}

# 2. ntfy (reserva, caso o gist esteja fora).
try {
  Invoke-WebRequest -Uri "https://ntfy.sh/$Topic" -Method Post -Body $Url -TimeoutSec 20 -UseBasicParsing | Out-Null
  Write-Host '  ntfy:      atualizado'
} catch {
  Write-Host ("  ntfy:      falhou ({0})" -f $_.Exception.Message)
}

# 3. Repositorio (historico e copia offline).
if (Test-Path (Join-Path $Repo '.git')) {
  Copy-Item (Join-Path $deploy 'public-url.json') (Join-Path $Repo 'deploy\public-url.json') -Force
  Push-Location $Repo
  $ErrorActionPreference = 'Continue'
  try {
    git add deploy/public-url.json 2>$null | Out-Null
    git -c user.name='BladeAfter' -c user.email='104870270+BladeAfter@users.noreply.github.com' `
      commit -m "Atualiza endereco publico do portal: $Url" 2>$null | Out-Null
    git push origin main 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { Write-Host '  git:       enviado' }
    else { Write-Host ("  git:       push nao concluido (exit {0})" -f $LASTEXITCODE) }
  } finally {
    Pop-Location
    $ErrorActionPreference = 'Stop'
  }
} else {
  Write-Host '  git:       repositorio nao encontrado, sem push'
}
