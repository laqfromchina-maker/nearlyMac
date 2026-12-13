$ErrorActionPreference='Stop'
$root=(New-Item -ItemType Directory -Force -Path .\target\compat-check).FullName
$lld=Join-Path (rustc --print sysroot) 'lib\rustlib\x86_64-pc-windows-msvc\bin\rust-lld.exe'
$src=Join-Path (Get-Location) 'tools\compat\HelloMac.rs'
$lib=Join-Path (Get-Location) 'tools\compat'
rustc --edition 2021 --target x86_64-apple-darwin -C panic=abort -C opt-level=s --emit=obj -o "$root\HelloMac.o" $src
if($LASTEXITCODE -ne 0){throw "cannot build test"}
& $lld -flavor darwin -platform_version macos 11.0 11.0 -arch x86_64 -L $lib -lSystem -o "$root\HelloMac" "$root\HelloMac.o"
if($LASTEXITCODE -ne 0){throw "cannot link test"}
Get-FileHash -LiteralPath "$root\HelloMac"
rustc --edition 2021 --target x86_64-apple-darwin -C panic=abort -C opt-level=s --emit=obj -o "$root\HelloPanel.o" (Join-Path $lib 'HelloPanel.rs')
if($LASTEXITCODE -ne 0){throw "cannot build AppKit self-check"}
& $lld -flavor darwin -platform_version macos 11.0 11.0 -arch x86_64 -L $lib -lSystem -lobjc -lAppKit -o "$root\HelloPanel" "$root\HelloPanel.o"
if($LASTEXITCODE -ne 0){throw "cannot link AppKit self-check"}
Get-FileHash -LiteralPath "$root\HelloPanel"
