param([switch]$Flow)
$ErrorActionPreference='Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
$old=$env:VEIL_POOL_WASM
try {
 $rust="$PWD\.veil-tools\rustup\toolchains\stable-x86_64-pc-windows-msvc"
 $sdkroot="$PWD\contract\target"
 $flags=@('--edition=2021','--crate-name','veil_batch','--cfg','feature="pool"')
 if($Flow){
  node privacy/pool-vectors.mjs
  if($LASTEXITCODE){throw 'Integration proof generation failed'}
  $flags+=@('--cfg','feature="flow"')
 }
 $out="$PWD\privacy\target\pool.wasm"
 $test="$PWD\privacy\target\pool-test.exe"
 foreach($native in @($false,$true)){
  $cache=if($native){"$sdkroot\debug"}else{"$sdkroot\auction\wasm32v1-none\release"}
  $macroPath=if($native){$cache}else{"$sdkroot\auction\release"}
  $files=@(Get-ChildItem $cache -Recurse -Filter '*.rlib')+@(Get-ChildItem $macroPath -Recurse -Filter '*.dll')
  $sdk=@($files|Where-Object Name -Like 'libsoroban_sdk-*.rlib')
  if ($sdk.Count -ne 1) {throw 'Expected one cached Soroban library'}
  $opts=$flags+@('--extern',"soroban_sdk=$($sdk[0].FullName)")
  foreach($folder in ($files.DirectoryName|Sort-Object -Unique)){$opts+=@('-L',"dependency=$folder")}
  if($native){
   $lld="$rust\lib\rustlib\x86_64-pc-windows-msvc\bin\rust-lld.exe"
   $opts+=@('--test','-C',"linker=$lld",'-C','debuginfo=0','-o',$test)
  }else{
   $opts+=@('--crate-type','cdylib','--target','wasm32v1-none','-C','opt-level=z','-C','lto=fat','-C','codegen-units=1','-C','overflow-checks=yes','-C','panic=abort','-o',$out)
  }
  $rsp="$PWD\privacy\target\pool.rsp"
  [IO.File]::WriteAllLines($rsp,[string[]]$opts,[Text.UTF8Encoding]::new($false))
  & "$rust\bin\rustc.exe" "@$rsp" privacy/src/lib.rs
  if($LASTEXITCODE){throw 'Compilation failed'}
 }
 Get-FileHash $out | Format-List
 Push-Location privacy
 try {
  $env:VEIL_POOL_WASM=$null
  & $test --test-threads=1
  if($LASTEXITCODE){throw 'Native checks failed'}
  $env:VEIL_POOL_WASM=$out
  & $test --test-threads=1
  if($LASTEXITCODE){throw 'WASM checks failed'}
 } finally {Pop-Location}

} finally {
 $env:VEIL_POOL_WASM=$old
 Pop-Location
}
