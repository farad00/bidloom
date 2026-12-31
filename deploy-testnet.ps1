# No network writes unless a named CLI identity is supplied.
[CmdletBinding(DefaultParameterSetName='Check')]
param(
    [Parameter(ParameterSetName='Check')][switch]$CheckOnly,
    [Parameter(Mandatory,ParameterSetName='Deploy')][ValidatePattern('^[A-Za-z0-9_][A-Za-z0-9_.-]{0,49}$')][string]$Identity
)
$ErrorActionPreference = 'Stop'
function Invoke-StellarChecked {
    $lines = & stellar @args
    if ($LASTEXITCODE -ne 0 -or !$lines) { throw 'Stellar command failed or returned no result' }
    return ($lines | Select-Object -Last 1).Trim()
}
function Get-WasmDigest([string]$Path) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $bytes = [System.IO.File]::ReadAllBytes($Path)
        return [BitConverter]::ToString($sha.ComputeHash($bytes)).Replace('-','').ToLowerInvariant()
    } finally { $sha.Dispose() }
}
function Publish-ChildWasm([string]$Path) {
    $expected = Get-WasmDigest $Path
    $actual = Invoke-StellarChecked contract upload --wasm $Path --source-account $Identity --network testnet
    if ($actual -ne $expected) { throw "Uploaded hash did not match $Path" }
    return $expected
}
Push-Location $PSScriptRoot
try {
    $localRust = Join-Path $PSScriptRoot '.veil-tools/rustup/toolchains/stable-x86_64-pc-windows-msvc/bin'
    if (Test-Path "$localRust/cargo.exe") {
        $env:Path = "$localRust;$env:Path"
        $env:CARGO_HOME = Join-Path $PSScriptRoot '.veil-tools/cargo'
        $env:CARGO_PROFILE_TEST_DEBUG = '0'
        $env:CARGO_BUILD_JOBS = '2'
    }
    $npm = if (Get-Command npm.cmd -ErrorAction SilentlyContinue) {'npm.cmd'} else {'npm'}
    foreach ($task in 'test','test:sdk','build') {
        & $npm run $task
        if ($LASTEXITCODE -ne 0) { throw "npm run $task failed" }
    }
    foreach ($tool in 'cargo','rustc') {
        if (!(Get-Command $tool -ErrorAction SilentlyContinue)) { throw "Missing $tool. Install Rust and add its bin directory to PATH." }
    }
    $lib = & rustc --print target-libdir --target wasm32v1-none
    if ($LASTEXITCODE -ne 0 -or !(Test-Path "$lib/libcore-*.rlib")) {
        throw 'Missing Rust target. Run rustup target add wasm32v1-none.'
    }
    $modules = [ordered]@{fixture='veil_fixture';contract='veil_sale';factory='veil_factory'}
    $wasm = @{}
    foreach ($component in $modules.Keys) {
        $target = Join-Path $PSScriptRoot "$component/target"
        $manifest = "$component/Cargo.toml"
        & cargo build --locked --release --target wasm32v1-none --manifest-path $manifest --target-dir $target
        if ($LASTEXITCODE -ne 0) { throw "$component compilation failed" }
        $wasm[$component] = Join-Path $target "wasm32v1-none/release/$($modules[$component]).wasm"
        Write-Output "$component SHA256 $(Get-WasmDigest $wasm[$component])"
        & cargo test --locked --manifest-path $manifest --target-dir contract/target
        if ($LASTEXITCODE -ne 0) { throw "$component tests failed" }
    }
    if (!$Identity) { Write-Output 'Local checks passed. No transactions sent.'; return }
    # Compare the CLI result with the SDK-derived native asset ID for Testnet.
    $native = Invoke-StellarChecked contract id asset --asset native --network testnet
    if ($native -cne 'CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC') {
        throw 'Unexpected Testnet native asset ID'
    }
    $token = Publish-ChildWasm $wasm.fixture
    $sale = Publish-ChildWasm $wasm.contract
    $factory = Invoke-StellarChecked contract deploy --wasm $wasm.factory --source-account $Identity --network testnet '--' --payment $native --token $token --auction $sale
    if ($factory -cnotmatch '^C[A-Z2-7]{55}$') { throw 'Unexpected factory address' }
    Write-Output "Testnet factory $factory"
    Set-Content web/factory.js "globalThis.VEIL_FACTORY='$factory'" -Encoding ascii
    & $npm run build
    if ($LASTEXITCODE -ne 0) { throw 'Factory deployed. Retry npm run build without redeploying.' }
} finally { Pop-Location }


