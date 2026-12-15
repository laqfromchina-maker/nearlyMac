#requires -Version 7.2
# Real round trip on a test PC with WebView2 and WinGet already installed.
# Never touch an existing installation or enable startup. The uninstaller removes
# its temporary registration. Leave the isolated logs and sentinel for inspection.
[CmdletBinding()]
param([string]$SetupPath, [switch]$PublicRelease)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$root = [IO.Path]::GetFullPath("$PSScriptRoot\..")
$version = [regex]::Match([IO.File]::ReadAllText("$root\Cargo.toml"), '(?m)^version\s*=\s*"(\d+\.\d+\.\d+)"').Groups[1].Value
$work = "$root\target\installer"
$flavor = if ($PublicRelease) { '-public' } else { '' }
$stage = [IO.File]::ReadAllText("$work\last-stage$flavor.txt")
$expected = [IO.File]::ReadAllLines("$stage\contents.txt")
if (!$SetupPath) {
    $prefix = if ($PublicRelease) { 'nearlyMac-v' } else { 'nearlyMac-' }
    $SetupPath = "$root\$prefix$version-Setup-x64.exe"
}
$setup = Get-Item -LiteralPath $SetupPath
$minBytes = (Get-ChildItem -LiteralPath "$stage\temp" -File | Measure-Object Length -Sum).Sum +
    (Get-Item -LiteralPath "$stage\app\scion-0.2.0-windows-x64.zip").Length
if ($setup.VersionInfo.ProductVersion.Trim() -ne $version -or $setup.Length -le $minBytes) { throw 'Incorrect setup file' }
if (Test-Path -LiteralPath "$($setup.FullName).sha256") {
    $sha = [IO.File]::ReadAllText("$($setup.FullName).sha256").Split(' ')[0]
    if ($sha -ne (Get-FileHash -LiteralPath $setup.FullName).Hash) { throw 'Setup SHA-256 mismatch.' }
}
$uninstallKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\{E799949D-B405-4B6F-8D35-C1CA1D5939DE}_is1'
if (Test-Path -LiteralPath $uninstallKey) { throw 'This account has an installed copy. Use a separate test account.' }
if (Test-Path -LiteralPath "$env:LOCALAPPDATA\Programs\nearlyMac") { throw 'The default installation folder is in use.' }
if (Test-Path -LiteralPath (Join-Path ([Environment]::GetFolderPath('Programs')) 'nearlyMac')) { throw 'A Start menu folder is already in use.' }
if (Test-Path -LiteralPath (Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'nearlyMac.lnk')) { throw 'A desktop shortcut is already in use.' }
$g = '{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
function Get-SharedRuntimeState {
    $versions = foreach ($key in "HKCU:\Software\Microsoft\EdgeUpdate\Clients\$g", "HKLM:\Software\WOW6432Node\Microsoft\EdgeUpdate\Clients\$g") {
        Get-ItemPropertyValue -LiteralPath $key -Name pv -ErrorAction SilentlyContinue
    }
    if (!($versions | Where-Object { [Version]$_ -ge [Version]'120.0.0.0' })) { throw 'Preinstall WebView2 on this test account.' }
    $aliasPath = "$env:LOCALAPPDATA\Microsoft\WindowsApps\winget.exe"
    if (!(Test-Path -LiteralPath $aliasPath)) { throw 'Preinstall WinGet on this test account.' }
    $runKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Run'
    $runValue = Get-ItemPropertyValue -LiteralPath $runKey -Name LumaDesktop -ErrorAction SilentlyContinue
    $ownedValue = Get-ItemPropertyValue -LiteralPath 'HKCU:\Software\LumaDesktop' -Name LoginItemV1 -ErrorAction SilentlyContinue
    return "$($versions -join '|')|$((Get-Item -LiteralPath $aliasPath).LastWriteTimeUtc.Ticks)|$runValue|$ownedValue"
}
$before = Get-SharedRuntimeState
$tag = [guid]::NewGuid().ToString('N').Substring(0,8)
$testDir = "$work\test-$tag"
$dest = "$testDir\中文 测试\nearlyMac"
$group = 'nearlyMac'   # The program group page is fixed in the shipping installer.
$groupPath = Join-Path ([Environment]::GetFolderPath('Programs')) $group
if ((Test-Path -LiteralPath $testDir) -or (Test-Path -LiteralPath $groupPath)) { throw 'Unexpected collision' }
[void][IO.Directory]::CreateDirectory($testDir)
$quiet = '/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP- /NOCLOSEAPPLICATIONS'
function Invoke-SetupStep([string]$Label) {
    $log = "$testDir\$Label.log"
    $arguments = "$quiet /DIR=`"$dest`" /TASKS=`"!desktopicon,!winget`" /LOG=`"$log`""
    $p = Start-Process -FilePath $setup.FullName -ArgumentList $arguments -WindowStyle Hidden -Wait -PassThru
    if ($p.ExitCode -ne 0) { throw "Setup failed $($p.ExitCode) - see $log" }
    $events = Get-Content -LiteralPath $log -Raw
    $expectedStore = if ($PublicRelease) { 'Public release uses system WinGet' } else { 'WinGet already present or optional registration not selected' }
    foreach ($event in 'WebView2 already present',$expectedStore,'nearlyMac dependency check returned 0') {
        if (!$events.Contains($event)) { throw "Missing $event in $log" }
    }
    if ($PublicRelease -and $events.Contains('WinGet Appx registration returned')) {
        throw 'Unexpected App Installer deployment in public setup.'
    }
    if ((Get-ItemPropertyValue -LiteralPath $uninstallKey -Name InstallLocation).TrimEnd('\') -ne $dest) {
        throw 'Unexpected install location in uninstall registration'
    }
    $count = 0
    foreach ($line in $expected) {
        if ($line -notmatch '^([0-9A-F]{64})  app\\(.+)$') { continue }
        $digest = $Matches[1]
        $item = $Matches[2]
        if ((Get-FileHash -LiteralPath "$dest\$item").Hash -ne $digest) { throw "SHA-256 mismatch $item" }
        $count++
    }
    if ($count -lt 660) { throw 'Unexpectedly few files in installation' }
    Write-Output "$Label verified $count installed files and shared runtime checks"
}

function Assert-DependencyCode([int]$ExpectedCode) {
    $p = Start-Process -FilePath "$dest\nearlyMac.exe" -WorkingDirectory $testDir -ArgumentList '--check-dependencies' -WindowStyle Hidden -Wait -PassThru
    if ($p.ExitCode -ne $ExpectedCode) { throw "Dependency code $($p.ExitCode), expected $ExpectedCode" }
}
$sentinel = "$dest\保留 用户文件.txt"
Write-Output "Testing $($setup.Name) in $testDir"
try {
    Invoke-SetupStep 'first'
    Assert-DependencyCode 0
    $shortcuts = @{
        'nearlyMac' = ''; 'nearlyMac 窗口预览' = '--windowed'; 'nearlyMac 全屏预览' = '--preview'; 'nearlyMac 使用说明' = ''
    }
    $shell = New-Object -ComObject WScript.Shell
    foreach ($name in $shortcuts.Keys) {
        $path = "$groupPath\$name.lnk"
        if (!(Test-Path -LiteralPath $path)) { throw "Missing $path" }
        $lnk = $shell.CreateShortcut($path)
        $file = if ($name -like '*使用说明') { '使用说明.txt' } else { 'nearlyMac.exe' }
        if ($lnk.TargetPath -ne "$dest\$file" -or $lnk.Arguments -ne $shortcuts[$name]) { throw "Bad shortcut $name" }
    }
    $psVersion = & "$dest\runtimes\PowerShell7\pwsh.exe" -NoLogo -NoProfile -NonInteractive -Command '$PSVersionTable.PSVersion.ToString()'
    if ($psVersion -ne '7.6.11') { throw 'Private PowerShell failed' }
    & "$dest\runtimes\7-Zip\7z.exe" t -bso0 -bd -- "$dest\scion-0.2.0-windows-x64.zip"
    if ($LASTEXITCODE -ne 0) { throw 'Private archive test failed' }
    Write-Output 'Start menu, private PowerShell and 7-Zip / Scion test passed'
    [IO.File]::WriteAllText($sentinel, $tag)
    # This file was created by this exact installation, in the new test folder.
    $dll = [IO.Path]::GetFullPath("$dest\runtimes\7-Zip\7z.dll")
    if (!$dll.StartsWith("$testDir\", [StringComparison]::OrdinalIgnoreCase)) { throw 'Unexpected test directory' }
    [IO.File]::Move($dll, "$testDir\removed-runtime.test")
    Assert-DependencyCode 4
    Invoke-SetupStep 'repair'
    Assert-DependencyCode 0
    if ([IO.File]::ReadAllText($sentinel) -ne $tag) { throw 'Repair disturbed the sentinel.' }
} finally {
    $uninstaller = "$dest\unins000.exe"
    if ((Test-Path -LiteralPath $uninstaller) -and (Test-Path -LiteralPath $uninstallKey) -and
        (Get-ItemPropertyValue -LiteralPath $uninstallKey -Name InstallLocation).TrimEnd('\') -eq $dest) {
        $p = Start-Process -FilePath $uninstaller -ArgumentList "$quiet /LOG=`"$testDir\uninstall.log`"" -WindowStyle Hidden -Wait -PassThru
        if ($p.ExitCode -ne 0) { throw "Uninstall failed $($p.ExitCode)" }
    }
}
if ((Test-Path -LiteralPath $uninstallKey) -or (Test-Path -LiteralPath $groupPath) -or
    (Test-Path -LiteralPath (Join-Path ([Environment]::GetFolderPath('DesktopDirectory')) 'nearlyMac.lnk'))) {
    throw 'Unexpected installer registration or shortcut remains.'
}
if ((Get-ChildItem -LiteralPath $dest -Recurse -File -Force | Measure-Object).Count -ne 1 -or
    [IO.File]::ReadAllText($sentinel) -ne $tag) { throw 'Uninstall should leave only the sentinel' }
if ((Get-SharedRuntimeState) -cne $before) { throw 'Existing runtime or startup state changed.' }
Write-Output 'PASS: uninstall removed only the installed files, registration and shortcuts. Startup and shared runtimes unchanged.'
