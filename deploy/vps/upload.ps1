# Envia o Lunyx Play para um servidor Linux e instala.
#
#   .\deploy\vps\upload.ps1 -Server 203.0.113.10
#   .\deploy\vps\upload.ps1 -Server 203.0.113.10 -Domain lunyxplay.pp.ua
#   .\deploy\vps\upload.ps1 -Server 203.0.113.10 -Key C:\Users\Allan\.ssh\id_ed25519
#
# Requer OpenSSH (ssh/scp/tar) no Windows. Sem -Key, pede a senha do servidor.
param(
  [Parameter(Mandatory = $true)][string]$Server,
  [string]$User = 'root',
  [string]$Key = '',
  [string]$Domain = '',
  [switch]$SkipUpload
)

$ErrorActionPreference = 'Stop'

$deploy = $PSScriptRoot
$project = Split-Path -Parent (Split-Path -Parent $deploy)
$base = Split-Path -Parent $project
$archive = Join-Path $env:TEMP 'lunyx-deploy.tar.gz'
$remote = '/tmp/lunyx-deploy.tar.gz'

foreach ($tool in @('ssh', 'scp', 'tar')) {
  if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) { throw "Ferramenta ausente: $tool" }
}

$sshArgs = @('-o', 'StrictHostKeyChecking=accept-new', '-o', 'ServerAliveInterval=30')
if ($Key) { $sshArgs += @('-i', $Key) }

function Invoke-Remote([string]$command) {
  & ssh @sshArgs "$User@$Server" $command
  if ($LASTEXITCODE -ne 0) { throw "falhou no servidor: $command" }
}

if (-not $SkipUpload) {
  if (Test-Path $archive) { Remove-Item $archive -Force }
  Write-Host "  empacotando projeto..."
  & tar -czf $archive `
    --exclude 'node_modules' `
    --exclude '*/node_modules' `
    --exclude 'build' `
    --exclude '*/build' `
    --exclude '.git' `
    --exclude 'deploy/logs' `
    --exclude 'deploy/bin' `
    --exclude '*/deploy/bin' `
    --exclude '*.log' `
    -C $base 'iptv-premium' 'lunyx-tv'
  if ($LASTEXITCODE -ne 0) { throw 'tar falhou' }
  $mb = [math]::Round((Get-Item $archive).Length / 1MB, 1)
  Write-Host "  pacote: $mb MB"

  Write-Host "  enviando para ${User}@${Server}..."
  & scp @sshArgs $archive "${User}@${Server}:$remote"
  if ($LASTEXITCODE -ne 0) { throw 'scp falhou' }
}

$domainArg = if ($Domain) { "--domain '$Domain'" } else { '' }

Write-Host '  instalando no servidor...'
Invoke-Remote "rm -rf /tmp/lunyx-upload && mkdir -p /tmp/lunyx-upload && tar -xzf $remote -C /tmp/lunyx-upload && bash /tmp/lunyx-upload/iptv-premium/deploy/vps/install.sh --source /tmp/lunyx-upload $domainArg"

Write-Host ''
if ($Domain) {
  Write-Host "  portal:   https://$Domain"
  Write-Host "  provedor: https://$Domain/tv"
} else {
  Write-Host "  portal:   http://$Server"
  Write-Host "  provedor: http://$Server/tv"
}
Write-Host ''
