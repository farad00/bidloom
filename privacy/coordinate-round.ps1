param([switch]$Run)
$ErrorActionPreference='Stop'
$env:VSCMD_SKIP_SENDTELEMETRY='1'
$env:DOTNET_CLI_TELEMETRY_OPTOUT='1'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
 $sale=$env:VEIL_INVITED_SALE
 $state=Get-Content -Raw 'privacy/target/invited-v2.json' | ConvertFrom-Json
 if($state.sale -ne $sale -or $state.close -ne 1798326853 -or $state.expiry -ne 1798366453){throw 'Unexpected round.'}
 $proof='privacy/target/invited-v2.settlement.json'
 $received="privacy/target/mail/$sale.in"
 $manual='privacy/target/invited-v2-submission-WNXCVYUG-0.json'
 $reply="privacy/target/mail/$sale.out"
 $processor=Join-Path $PSScriptRoot 'invited.ps1'
 function Get-VeilUnixSeconds { [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() }
 Write-Output "Stellar Testnet $sale"
 Write-Output ("Proof saved = "+(Test-Path -LiteralPath $proof))
 Write-Output ("Encrypted reply delivered locally = "+(Test-Path -LiteralPath $reply))
 if(!$Run){Write-Output 'Read-only check. No timer started.';return}
 if(Test-Path -LiteralPath $reply){Write-Output 'Already processed.';return}
 Write-Output 'Keep this window open and the PC online. This will submit settlement using the disposable Testnet sponsor.'
 while((Get-VeilUnixSeconds) -lt $state.expiry){
  if(!(Test-Path -LiteralPath $proof)){
   if((Test-Path -LiteralPath $received) -or (Test-Path -LiteralPath $manual)){
    & $processor prove 2
   }else{Start-Sleep -Seconds 15;continue}
  }
  $seconds=$state.close+10-(Get-VeilUnixSeconds)
  if($seconds -gt 0){Start-Sleep -Seconds ([Math]::Min([long]60,[long]$seconds));continue}
  & $processor settle 2
  if(!(Test-Path -LiteralPath $reply)){throw 'Check settlement status before restarting.'}
  Write-Output 'Settlement verified. Refresh the invitation.'
  return
 }
 throw 'Settlement window expired. Check refund eligibility.'
} finally {Pop-Location}
