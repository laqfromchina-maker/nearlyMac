# Rebuild the portable x64 release from a Windows PowerShell or pwsh session.
[CmdletBinding()]
param([string]$OutputDirectory = $PSScriptRoot)
$ErrorActionPreference = 'Stop'
$out = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputDirectory)
Push-Location -LiteralPath $PSScriptRoot
$oldCargoHome = $env:CARGO_HOME
$oldRustupHome = $env:RUSTUP_HOME
$oldPath = $env:PATH
try {
    if (-not (Get-Command cargo -ErrorAction SilentlyContinue)) {
        $toolsDir = Join-Path $env:LOCALAPPDATA 'Luma-build'
        if (-not (Test-Path -LiteralPath "$toolsDir\cargo\bin\cargo.exe")) {
            throw 'Rust with the x86_64-pc-windows-msvc toolchain is required.'
        }
        $env:CARGO_HOME = "$toolsDir\cargo"
        $env:RUSTUP_HOME = "$toolsDir\rustup"
        $env:PATH = "$env:CARGO_HOME\bin;$env:PATH"
    }
    if (Get-Command node -ErrorAction SilentlyContinue) {
        foreach ($script in Get-ChildItem -LiteralPath ui,tools -Filter '*.js') {
            node --check $script.FullName
            if ($LASTEXITCODE -ne 0) { throw "Invalid JavaScript in $($script.Name)" }
        }
        foreach ($test in Get-ChildItem -LiteralPath tools -Filter '*-test.cjs' | Sort-Object Name) {
            node $test.FullName
            if ($LASTEXITCODE -ne 0) { throw "Test failed in $($test.Name)" }
        }
    }
    $target = 'x86_64-pc-windows-msvc'
    cargo test --locked --release --target $target
    if ($LASTEXITCODE -ne 0) { throw 'Tests failed.' }
    cargo build --locked --release --target $target
    if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
    [void][IO.Directory]::CreateDirectory($out)
    $exe = Join-Path $out 'nearlyMac.exe'
    Copy-Item -LiteralPath "target\$target\release\nearly-mac.exe" -Destination $exe -Force
    Get-FileHash -LiteralPath $exe -Algorithm SHA256
} finally {
    $env:PATH = $oldPath
    $env:CARGO_HOME = $oldCargoHome
    $env:RUSTUP_HOME = $oldRustupHome
    Pop-Location
}
