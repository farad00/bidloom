param([switch]$Escrow)
$ErrorActionPreference = 'Stop'
Push-Location (Split-Path -Parent $PSScriptRoot)
$settings = @{
    VSCMD_SKIP_SENDTELEMETRY = '1'
    VCToolsTelemetryOptOut = '1'
    DOTNET_CLI_TELEMETRY_OPTOUT = '1'
    VS_TELEMETRY_OPTIN = '0'
    CARGO_TARGET_DIR = "$PWD\contract\target"
    CARGO_PROFILE_TEST_DEBUG = '0'
    CARGO_BUILD_JOBS = '2'
    VEIL_AUCTION_WASM = $null
    VEIL_ESCROW_WASM = $null
}
$bin = "$PWD\.veil-tools\rustup\toolchains\stable-x86_64-pc-windows-msvc\bin"
if (Test-Path "$bin\cargo.exe") {
    $settings.Path = "$bin;$env:Path"
    $settings.CARGO_HOME = "$PWD\.veil-tools\cargo"
}
if ($Escrow -and $env:OS -eq 'Windows_NT') {
    # Use Rust's LLVM linker for Windows build scripts and test executables.
    $sysroot = if (Test-Path "$bin\rustc.exe") { Split-Path $bin } else { rustc --print sysroot }
    $lld = Join-Path $sysroot 'lib\rustlib\x86_64-pc-windows-msvc\bin\rust-lld.exe'
    if (!(Test-Path $lld)) { Pop-Location; throw 'Bundled Rust LLVM linker unavailable' }
    $settings.CARGO_TARGET_X86_64_PC_WINDOWS_MSVC_LINKER = $lld
}
$previous = @{}
try {
    foreach ($name in $settings.Keys) {
        $previous[$name] = [Environment]::GetEnvironmentVariable($name)
        Set-Item -Path "Env:$name" -Value $settings[$name]
    }
    $feature = if ($Escrow) { 'escrow' } else { 'auction' }
    $flags = @('--offline','--locked','--manifest-path','privacy/Cargo.toml','--features',$feature)
    $target = "$env:CARGO_TARGET_DIR\$feature"
    cargo build @flags --target-dir $target --release --target wasm32v1-none
    if ($LASTEXITCODE) { throw 'Auction build failed' }
    $wasm = (Resolve-Path "$target\wasm32v1-none\release\veil_batch.wasm").Path
    Get-FileHash -Algorithm SHA256 $wasm | Format-List
    Write-Host 'Checking native auction'
    cargo test @flags --lib
    if ($LASTEXITCODE) { throw 'Native checks failed' }
    if ($Escrow) { $env:VEIL_ESCROW_WASM = $wasm } else { $env:VEIL_AUCTION_WASM = $wasm }
    Write-Host 'Checking compiled auction'
    cargo test @flags --lib
    if ($LASTEXITCODE) { throw 'WASM checks failed' }
    node privacy/check-sdk.mjs
    if ($LASTEXITCODE) { throw 'Auction SDK checks failed' }
} finally {
    foreach ($name in $previous.Keys) {
        Set-Item -Path "Env:$name" -Value $previous[$name]
    }
    Pop-Location
}
