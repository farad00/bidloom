param([Parameter(Mandatory)][ValidateSet('prepare','deploy','finish')][string]$Stage)
$ErrorActionPreference='Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
 $env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
 $env:VSCMD_SKIP_SENDTELEMETRY='1'
 $s=Get-Content -Raw privacy/target/auction.dpapi | ConvertTo-SecureString
 [System.Net.NetworkCredential]::new("",$s).Password | node privacy/live-claims.mjs $Stage
 if ($LASTEXITCODE) { throw 'Check live-claims.json before resuming.' }
} finally { Pop-Location }
