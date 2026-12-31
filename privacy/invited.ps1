param([ValidateSet('prepare','token','open','status','receive','verify','recover','prove','settle')][string]$Stage='status',[ValidateRange(1,2)][int]$Round=1)
$ErrorActionPreference='Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
try {
 $secret=Get-Content -Raw privacy/target/invited-v1.dpapi | ConvertTo-SecureString
 [System.Net.NetworkCredential]::new("",$secret).Password | node --permission --allow-fs-read=node_modules --allow-fs-read=web --allow-fs-read=privacy --allow-fs-read=fixture/target/wasm32v1-none/release/veil_fixture.wasm --allow-fs-write=privacy/target --allow-fs-write=web/invitation.mjs privacy/invited.mjs $Stage $Round
 if($LASTEXITCODE){throw 'Invitation step incomplete.'}
} finally {Pop-Location}
