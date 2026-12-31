param([Parameter(Mandatory)][ValidateSet('init','deploy','check')][string]$Stage,[switch]$Replacement,[switch]$Escrow)
$ErrorActionPreference='Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
 $path='privacy/target/auction.dpapi'
 if ($Stage -eq 'init' -and !(Test-Path $path)) {
    $bytes=[byte[]]::new(96)
    [Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    $encrypted=[Convert]::ToBase64String($bytes) | ConvertTo-SecureString -AsPlainText -Force | ConvertFrom-SecureString
    [IO.File]::WriteAllText("$PWD\$path",$encrypted)
 }
 $s=Get-Content -Raw $path | ConvertTo-SecureString
 $options = @($Stage)
 if ($Replacement) { $options += '--replacement' }
 if ($Escrow) { $options += '--escrow' }
 [System.Net.NetworkCredential]::new("",$s).Password | node privacy/live.mjs @options
 if ($LASTEXITCODE) { throw 'Testnet auction stopped. Check the saved receipts before resuming.' }
} finally { Pop-Location }
