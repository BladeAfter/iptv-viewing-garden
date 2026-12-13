# Para os servicos e o tunel.
#
#   .\deploy\stop.ps1
#
param(
  [int[]]$Ports = @(8095, 8081, 8098)
)

$ErrorActionPreference = 'SilentlyContinue'
$root = Split-Path -Parent $PSScriptRoot

foreach ($port in $Ports) {
  $conns = Get-NetTCPConnection -LocalPort $port -State Listen
  foreach ($conn in $conns) {
    Stop-Process -Id $conn.OwningProcess -Force
    Write-Host ("  porta {0}: processo {1} encerrado" -f $port, $conn.OwningProcess)
  }
}

Get-Process -Name 'cloudflared' | Stop-Process -Force
Write-Host '  tunel encerrado'

# Limpa o endereco publico antigo: o proximo start gera outro.
$pub = Join-Path $PSScriptRoot 'public-url.txt'
if (Test-Path $pub) { Remove-Item $pub -Force }
