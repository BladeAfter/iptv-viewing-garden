# Sobe portal, provedor, proxy de entrada e tunel publico.
#
#   .\deploy\start.ps1              sobe tudo e abre um endereco https temporario
#   .\deploy\start.ps1 -NoTunnel    sobe so a parte local (rede)
#   .\deploy\start.ps1 -TunnelToken <token>   usa um tunel nomeado do Cloudflare
#
param(
  [int]$PortalPort = 8095,
  [int]$ProviderPort = 8081,
  [int]$ProxyPort = 8098,
  [switch]$NoTunnel,
  [switch]$Publicar,
  [string]$TunnelToken = ''
)

$ErrorActionPreference = 'Stop'
$deploy = $PSScriptRoot
$root = Split-Path -Parent $deploy
$provider = @(
  (Join-Path $root 'provider'),
  (Join-Path (Split-Path -Parent $root) 'lunyx-tv')
) | Where-Object { $_ -and (Test-Path (Join-Path $_ 'server.js')) } | Select-Object -First 1
if (-not $provider) {
  throw 'Pasta do provedor (Lunyx TV) nao encontrada. Coloque em provider/ ou ao lado do portal.'
}
$logs = Join-Path $deploy 'logs'
$cloudflared = Join-Path $deploy 'bin\cloudflared.exe'
$tunnelLog = Join-Path $deploy 'tunnel.log'
New-Item -ItemType Directory -Path $logs -Force | Out-Null

function Test-Listening([int]$port) {
  [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

function Start-Node([string]$name, [string]$workdir, [string[]]$arguments, [int]$port) {
  if (Test-Listening $port) {
    Write-Host ("  {0}: ja rodando na porta {1}" -f $name, $port)
    return
  }
  $node = (Get-Command node).Source
  Start-Process -FilePath $node -ArgumentList $arguments -WorkingDirectory $workdir -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logs "$name.out.log") `
    -RedirectStandardError (Join-Path $logs "$name.err.log") | Out-Null
  for ($i = 0; $i -lt 40; $i++) {
    Start-Sleep -Milliseconds 250
    if (Test-Listening $port) { break }
  }
  if (Test-Listening $port) { Write-Host ("  {0}: porta {1} ok" -f $name, $port) }
  else { Write-Host ("  {0}: NAO subiu, veja deploy\logs\{0}.err.log" -f $name) }
}

Write-Host ''
Write-Host '  LUNYX PLAY - subindo'

if (-not (Test-Path (Join-Path $root 'data\sources.json'))) {
  throw 'Falta data\sources.json. Copie data\sources.example.json e configure as fontes.'
}

$env:PROXY_PORT = $ProxyPort
$env:PORTAL_PORT = $PortalPort
$env:PROVIDER_PORT = $ProviderPort
$env:PORT = "$PortalPort"
Start-Node 'portal' $root @('server.js') $PortalPort

if (-not (Test-Path (Join-Path $provider 'data\catalog.json'))) {
  Write-Host '  catalogo do provedor ausente, gerando com sync.js (pode levar alguns minutos)...'
  $env:PORTAL_DIR = $root
  New-Item -ItemType Directory -Path (Join-Path $provider 'data') -Force | Out-Null
  Push-Location $provider
  try { & node sync.js } finally { Pop-Location }
}

$env:PORT = "$ProviderPort"
Start-Node 'provider' $provider @('--max-old-space-size=6144', 'server.js') $ProviderPort

$env:PORT = "$ProxyPort"
Start-Node 'proxy' $root @('deploy\proxy.mjs') $ProxyPort

$publicUrl = ''
if (-not $NoTunnel) {
  if (-not (Test-Path $cloudflared)) {
    Write-Host '  cloudflared ausente: baixando (53 MB)...'
    New-Item -ItemType Directory -Path (Split-Path -Parent $cloudflared) -Force | Out-Null
    curl.exe -L --retry 3 --max-time 300 -o $cloudflared 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe'
  }

  $running = Get-Process -Name 'cloudflared' -ErrorAction SilentlyContinue
  if (-not $running) {
    Remove-Item $tunnelLog -ErrorAction SilentlyContinue
    $tunnelArgs = @('tunnel', '--no-autoupdate', '--logfile', $tunnelLog, '--loglevel', 'info')
    if ($TunnelToken) { $tunnelArgs += @('run', '--token', $TunnelToken) }
    else { $tunnelArgs += @('--url', "http://127.0.0.1:$ProxyPort") }
    Start-Process -FilePath $cloudflared -ArgumentList $tunnelArgs -WindowStyle Hidden | Out-Null

    for ($i = 0; $i -lt 60; $i++) {
      Start-Sleep -Milliseconds 500
      if (Test-Path $tunnelLog) {
        $match = Select-String -Path $tunnelLog -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue |
          Select-Object -First 1
        if ($match) { $publicUrl = $match.Matches[0].Value; break }
      }
    }
  } elseif (Test-Path $tunnelLog) {
    $match = Select-String -Path $tunnelLog -Pattern 'https://[a-z0-9-]+\.trycloudflare\.com' -ErrorAction SilentlyContinue |
      Select-Object -Last 1
    if ($match) { $publicUrl = $match.Matches[0].Value }
  }

  if ($publicUrl) {
    Set-Content -Path (Join-Path $deploy 'public-url.txt') -Value $publicUrl -Encoding ascii
    $json = @{
      url       = $publicUrl
      updatedAt = (Get-Date).ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ssZ')
      note      = 'Endereco publico do Lunyx Play. O app le este arquivo e segue a URL automaticamente.'
    } | ConvertTo-Json
    [System.IO.File]::WriteAllText(
      (Join-Path $deploy 'public-url.json'), $json, (New-Object System.Text.UTF8Encoding($false)))
    Write-Host ("  tunel: {0}" -f $publicUrl)
    if ($Publicar) { & (Join-Path $deploy 'publica.ps1') -Url $publicUrl }
  } else {
    Write-Host '  tunel: nao consegui ler o endereco, veja deploy\tunnel.log'
  }
}

Write-Host ''
Write-Host ("  portal:    http://localhost:{0}" -f $PortalPort)
Write-Host ("  provedor:  http://localhost:{0}/health" -f $ProviderPort)
Write-Host ("  entrada:   http://localhost:{0}   (portal em /, provedor em /tv)" -f $ProxyPort)
Write-Host ("  rede:      http://{0}:{1}" -f (Get-NetIPAddress -AddressFamily IPv4 |
  Where-Object { $_.IPAddress -like '192.168.*' -or $_.IPAddress -like '10.*' } |
  Select-Object -First 1 -ExpandProperty IPAddress), $PortalPort)
if ($publicUrl) { Write-Host ("  publico:   {0}" -f $publicUrl) }
Write-Host ''
