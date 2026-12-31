param([ValidateSet('setup','buy','sell','verify','refund','wallet-open','wallet-status','wallet-settle')][string]$Stage='verify',[string]$Wallet='')
$ErrorActionPreference='Stop'
$env:VSCMD_SKIP_SENDTELEMETRY='1'
$env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
 $file='privacy/target/traders-v1.dpapi'
 if(!(Test-Path $file)){
  if($Stage -ne 'setup' -or (Test-Path 'privacy/target/traders-v1.json')){throw 'Missing original disposable account backup'}
  $bytes=New-Object byte[] 64
  $rng=[Security.Cryptography.RandomNumberGenerator]::Create()
  $rng.GetBytes($bytes)
  $rng.Dispose()
  ConvertTo-SecureString ([Convert]::ToBase64String($bytes)) -AsPlainText -Force | ConvertFrom-SecureString | Out-File $file -Encoding ascii -NoClobber
  [Array]::Clear($bytes,0,64)
 }
 $s=(Get-Content -Raw $file).Trim() | ConvertTo-SecureString
 [System.Net.NetworkCredential]::new("",$s).Password | node --permission --allow-fs-read=node_modules --allow-fs-read=privacy --allow-fs-read=web --allow-fs-write=privacy/target privacy/trade-live.mjs $Stage $Wallet
 if($LASTEXITCODE){throw 'Check traders-v1.json before resuming.'}
} finally {Pop-Location}

