#requires -Version 7.2
# Build the per-user, offline, x64 installer. Never read a live desktop profile.
[CmdletBinding()]
param([switch]$Offline, [switch]$SkipBuild, [switch]$StageOnly, [switch]$PublicRelease)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if (!$IsWindows -or [Runtime.InteropServices.RuntimeInformation]::ProcessArchitecture -ne 'X64') {
    throw 'Build with x64 PowerShell 7 on Windows.'
}
$root = [IO.Path]::GetFullPath("$PSScriptRoot\..")
$version = [regex]::Match([IO.File]::ReadAllText("$root\Cargo.toml"), '(?m)^version\s*=\s*"(\d+\.\d+\.\d+)"').Groups[1].Value
if (!$version) { throw 'No project version' }
$work = "$root\target\installer"
$flavor = if ($PublicRelease) { '-public' } else { '' }
$filename = if ($PublicRelease) { "nearlyMac-v$version-Setup-x64" } else { "nearlyMac-$version-Setup-x64" }
$cache = "$work\cache"
$stage = "$work\build-$([guid]::NewGuid().ToString('N').Substring(0,10))"
$private = "$stage\app"
$seven = Join-Path $env:ProgramFiles '7-Zip\7z.exe'
$compiler = "$work\Inno7\ISCC.exe"
$pins = Import-PowerShellDataFile -LiteralPath "$PSScriptRoot\dependencies.psd1"
$ProgressPreference = 'SilentlyContinue'
foreach ($dir in $cache,$private,"$stage\temp","$stage\out") {
    [void][IO.Directory]::CreateDirectory($dir)
}

function Assert-Digest([string]$Path, [string]$Expected) {
    $file = Get-Item -Force -LiteralPath $Path
    if ($file.PSIsContainer -or ($file.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash -ne $Expected) {
        throw "Unexpected file or SHA-256 for $Path"
    }
}

function Assert-Signer([string]$Path, [string]$Company) {
    $sig = Get-AuthenticodeSignature -FilePath $Path
    if ($sig.Status -ne 'Valid' -or
        $sig.SignerCertificate.GetNameInfo([Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false) -ne $Company) {
        throw "Unexpected or invalid code signature for $Path ($($sig.Status))"
    }
}

function Get-PinnedAsset([hashtable]$Pin) {
    $path = Join-Path $cache $Pin.Name
    if ($Pin.Name -eq $pins.Scion.Name -and (Test-Path -LiteralPath "$root\$($Pin.Name)")) {
        $path = "$root\$($Pin.Name)"
    }
    if (!(Test-Path -LiteralPath $path)) {
        if ($Offline) { throw "Missing pinned asset $path" }
        $tmp = "$path.$([guid]::NewGuid().ToString('N')).tmp"
        $uri = "$($Pin.Base)/$($Pin.Name)"
        Write-Host "Downloading $uri"
        Invoke-WebRequest -Uri $uri -UserAgent 'nearlyMac-Packaging' -OutFile $tmp -TimeoutSec 900 -MaximumRetryCount 2
        Assert-Digest $tmp $Pin.Hash
        [IO.File]::Move($tmp, $path, $false)
    }
    Assert-Digest $path $Pin.Hash
    if ($Pin.ContainsKey('Signer')) { Assert-Signer $path $Pin.Signer }
    Write-Host "Verified $($Pin.Name)"
    return $path
}

if (!(Test-Path -LiteralPath $seven)) { throw 'Install 64-bit 7-Zip on the build PC.' }
if (!$SkipBuild) {
    $previousOffline = $env:CARGO_NET_OFFLINE
    try {
        if ($Offline) { $env:CARGO_NET_OFFLINE='true' }
        & "$root\build.ps1" -OutputDirectory "$work\app"
    } finally { $env:CARGO_NET_OFFLINE = $previousOffline }
}
$app = Get-Item -LiteralPath "$work\app\nearlyMac.exe"
if ($app.VersionInfo.ProductVersion -ne $version) { throw 'Rebuild the application first.' }
$assets = @{}
foreach ($key in $pins.Keys | Sort-Object) {
    if ($PublicRelease -and $key -in 'AppInstaller','Frameworks') { continue }
    $assets[$key] = Get-PinnedAsset $pins[$key]
}
if (!(Test-Path -LiteralPath $compiler)) {
    $argsInno = '/PORTABLE=1 /CURRENTUSER /NOICONS /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP- /DIR="' + "$work\Inno7" + '"'
    $p = Start-Process -FilePath $assets.Compiler -ArgumentList $argsInno -WindowStyle Hidden -Wait -PassThru
    if ($p.ExitCode -ne 0) { throw "Inno Setup compiler extraction failed $($p.ExitCode)" }
}
Assert-Digest $compiler 'E0F9F1DC32032650C6629F6DEE41EB6D20BA140E4E3C07C25D8A24F9BA781644'
Assert-Signer $compiler 'Pyrsys B.V.'
Assert-Digest "$work\Inno7\Languages\ChineseSimplified.isl" 'E0B0B350E2245F3C5E65586DFE43D574F6E7F06F2261149ABA284954B3FC9A8D'

Copy-Item -LiteralPath $assets.WebView -Destination "$stage\temp"
if (!$PublicRelease) {
    # The optional offline bundle includes App Installer and three x64 frameworks.
    $frameworks = [IO.Compression.ZipFile]::OpenRead($assets.Frameworks)
    try {
        foreach ($name in $pins.Frameworks.X64.Keys) {
            $path = "$stage\temp\$name"
            [IO.Compression.ZipFileExtensions]::ExtractToFile($frameworks.GetEntry("x64/$name"), $path)
            Assert-Digest $path $pins.Frameworks.X64[$name]
            Assert-Signer $path 'Microsoft Corporation'
        }
    } finally { $frameworks.Dispose() }
    Copy-Item -LiteralPath $assets.AppInstaller -Destination "$stage\temp"
}
Copy-Item -LiteralPath $app.FullName,$assets.Scion -Destination $private
Copy-Item -LiteralPath "$root\LICENSE","$root\THIRD_PARTY_NOTICES.txt" -Destination $private
$archiver = "$private\runtimes\7-Zip"
& $seven x -bd -y -bso0 "-o$archiver" $assets.Seven '7z.exe' '7z.dll' 'License.txt' 'readme.txt' 'History.txt'
if ($LASTEXITCODE -ne 0) { throw 'Could not extract 7-Zip' }
Copy-Item -LiteralPath $assets.SevenSource -Destination $archiver
[IO.Compression.ZipFile]::ExtractToDirectory($assets.PowerShell, "$private\runtimes\PowerShell7")
$pwsh7 = "$private\runtimes\PowerShell7\pwsh.exe"
Assert-Signer $pwsh7 'Microsoft Corporation'
if ((& $pwsh7 -NoLogo -NoProfile -NonInteractive -Command '$PSVersionTable.PSVersion.ToString()') -ne '7.6.11') {
    throw 'Bundled PowerShell could not start.'
}
# An unexpected private tool must fail the build, even if a system copy works.
$check = Start-Process -FilePath "$private\nearlyMac.exe" -ArgumentList '--check-dependencies' -WindowStyle Hidden -PassThru -Wait
if ($check.ExitCode -notin 0,1,16,17) { throw "Private runtime self-check failed $($check.ExitCode)" }
$readme = [IO.File]::ReadAllText("$PSScriptRoot\使用说明.txt").Replace('{version}', $version) -replace '\r?\n',"`r`n"
$winGetNote = if ($PublicRelease) { '公开安装包使用系统已有的 WinGet。' } else { '安装器提供可选的离线补装。' }
$readme = $readme.Replace('{winget}', $winGetNote).Replace('{setup}', "$filename.exe")
[IO.File]::WriteAllText("$private\使用说明.txt", $readme, [Text.UTF8Encoding]::new($true))
& "$PSScriptRoot\wizard-art.ps1" -OutputDirectory $stage
$manifest = foreach ($dir in 'temp','app') {
    foreach ($f in Get-ChildItem -LiteralPath "$stage\$dir" -File -Recurse -Force | Sort-Object FullName) {
        if ($f.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw "Unexpected link $f" }
        $rel = [IO.Path]::GetRelativePath($stage, $f.FullName)
        "$((Get-FileHash -LiteralPath $f.FullName).Hash)  $rel"
    }
}
[IO.File]::WriteAllLines("$stage\contents.txt", [string[]]$manifest)
[IO.File]::WriteAllText("$work\last-stage$flavor.txt", $stage)
Write-Host "Staged $($manifest.Count) private and prerequisite files in $stage"
if ($StageOnly) { return }
$defines = @()
if ($PublicRelease) { $defines += '--define=PublicRelease=1' }
& $compiler '--quiet' '--no-ide-signtools' @defines "--define=Root=$root" "--define=Stage=$stage" "--define=Version=$version" `
    "--output-dir=$stage\out" "--output-filename=$filename" "$PSScriptRoot\setup.iss"
if ($LASTEXITCODE -ne 0) { throw 'Failed to compile installer' }
$built = Get-Item -LiteralPath "$stage\out\$filename.exe"
# Prerequisites and the Scion archive are stored uncompressed.
$minBytes = (Get-ChildItem -LiteralPath "$stage\temp" -File | Measure-Object Length -Sum).Sum +
    (Get-Item -LiteralPath $assets.Scion).Length
if ($built.Length -le $minBytes -or $built.VersionInfo.ProductVersion -notlike "$version*") {
    throw 'Installer is incomplete or has the wrong version'
}
$sha = (Get-FileHash -LiteralPath $built.FullName -Algorithm SHA256).Hash
[IO.File]::Move($built.FullName, "$root\$filename.exe", $true)
[IO.File]::WriteAllText("$root\$filename.exe.sha256", "$sha  $filename.exe`r`n", [Text.Encoding]::ASCII)
Write-Host "Single-file setup $root\$filename.exe"
Write-Output "$sha  $filename.exe"
