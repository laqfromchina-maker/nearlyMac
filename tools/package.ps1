#requires -Version 7.2
# Run after build.ps1. Only distribute files you have rights to share.
[CmdletBinding()]
param([switch]$IncludeScion, [switch]$SourceOnly, [switch]$VersionedSource)
$ErrorActionPreference='Stop'
$root=(Get-Item -LiteralPath (Join-Path $PSScriptRoot '..')).FullName
$utf8=[Text.UTF8Encoding]::new($false)
$targetFiles=[Collections.Generic.List[string]]::new()
$version=[regex]::Match([IO.File]::ReadAllText((Join-Path $root 'Cargo.toml')), '(?m)^version\s*=\s*"([\d.]+)"').Groups[1].Value
if (-not $version) { throw 'No package version' }
$runtime='scion-0.2.0-windows-x64.zip'
$pin='8e74fce35e3a76f7f9c9d8cec28cbc72e6c99333478806dfde55d14b95fb6039'
$docNames='README.md','LICENSE','THIRD_PARTY_NOTICES.txt','docs/Verification.md','docs/Wallpapers.md','docs/内置应用.md','docs/使用指南.md','docs/安装版.md','docs/应用管理.md','docs/验证记录.md'
$previews='motion-sample','ui-desktop','ui-wallpapers','ui-display','ui-dual-light','ui-glass','ui-history','ui-installed','ui-notifications','ui-receipt','ui-selfcheck','ui-stage','ui-store'
foreach ($name in $previews) { $docNames += "docs/previews/$name.png" }

# Do not include target, test logs, machine-specific build configuration, profiles or DMGs.
$source=$docNames + @('.gitignore','.gitattributes','.cargo/config.toml','Cargo.lock','Cargo.toml','build.ps1','build.rs',
    'installer/build-installer.ps1','installer/dependencies.psd1','installer/setup.iss',
    'installer/test-installer.ps1','installer/test-prerequisites.ps1','installer/wizard-art.ps1','installer/使用说明.txt',
    'assets/README.md','assets/coast.png','assets/luma.ico','assets/wave.svg','tools/compat/HelloPanel.macho')
# Include only the reviewed originals, preview sheet and thumbnails.
$source += 'assets/guangyu/preview.jpg'
foreach ($number in 1..8) {
    $id = '{0:D2}' -f $number
    $source += "assets/guangyu/$id.png", "assets/guangyu/thumbs/$id.jpg"
}
foreach ($area in 'src','ui','tools','assets/wallpapers') {
    foreach ($f in Get-ChildItem -LiteralPath (Join-Path $root $area) -File -Recurse) {
        $path=[IO.Path]::GetRelativePath($root,$f.FullName).Replace('\','/')
        if ($path -match '^(src/[\w./-]+\.rs|ui/[\w.-]+\.(js|html|css)|tools/[\w./-]+\.(js|html|cjs|rs|ps1|tbd)|assets/wallpapers/[\w-]+\.svg)$') {
            $source += $path
        }
    }
}

function Get-PackageFile {
    param([string]$Name)
    $f=Get-Item -Force -LiteralPath (Join-Path $root $Name)
    if ($f.PSIsContainer -or ($f.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
        -not $f.FullName.StartsWith($root+'\',[StringComparison]::OrdinalIgnoreCase)) {throw "Invalid entry $Name"}
    return $f
}

function New-VerifiedPackage {
    param([string]$Filename,[string[]]$Names,[switch]$Portable)
    $output=Join-Path $root $Filename
    $temp=Join-Path $root ("." + $Filename + "."+[guid]::NewGuid().ToString("N")+".tmp")
    $expected=@{}
    $files=@($Names|Sort-Object -Unique)
    if ($files.Count -ne $Names.Count) {throw 'Duplicate entry in release list'}
    $zip=[IO.Compression.ZipArchive]::new([IO.File]::Open($temp,[IO.FileMode]::CreateNew),[IO.Compression.ZipArchiveMode]::Create,$false,$utf8)
    try {
        foreach ($name in $files) {
            $f=Get-PackageFile $name
            if ($name.EndsWith('.md')) {
                $body=[IO.File]::ReadAllText($f.FullName)
                # Full-size wallpapers already live inside the executable. Developer files
                # only ship in the separate source archive.
                if ($Portable) {
                    $body=[regex]::Replace($body,'!?\[([^\]]+)\]\((?:\.\./)?(?:assets|tools)/[^)]+\)','$1')
                }
                foreach ($match in [regex]::Matches($body, '\]\(([^)]+)\)')) {
                    $link=$match.Groups[1].Value
                    if ($link -match '^(?:https?://|#)') {continue}
                    $relative=[IO.Path]::GetRelativePath($root,[IO.Path]::GetFullPath($link,$f.DirectoryName)).Replace('\','/')
                    if ($relative -cnotin $files) {throw "Unresolved link $link in $name"}
                }
                if ($Portable) {
                    $data=$utf8.GetBytes($body)
                    $entry=$zip.CreateEntry($name)
                    $dst=$entry.Open()
                    try {$dst.Write($data,0,$data.Length)} finally {$dst.Dispose()}
                    $expected[$name]=[Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($data))
                    continue
                }
            }
            $level=if($f.Extension -in '.jpg','.png','.ico','.zip') {[IO.Compression.CompressionLevel]::NoCompression}
                else {[IO.Compression.CompressionLevel]::Optimal}
            $sha=(Get-FileHash -LiteralPath $f.FullName -Algorithm SHA256).Hash
            if ($name -eq $runtime -and $sha -ne $pin) {throw 'Unexpected Scion archive digest'}
            $expected[$name]=$sha
            [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$f.FullName,$name,$level)
        }
    } finally { $zip.Dispose() }
    $zip=[IO.Compression.ZipFile]::OpenRead($temp)
    try {
        if ($zip.Entries.Count -ne $files.Count) {throw 'Incorrect entry count'}
        foreach ($name in $files) {
            $entry=$zip.GetEntry($name)
            if ($null -eq $entry) {throw "Missing entry $name"}
            $data=$entry.Open()
            try { $hash=(Get-FileHash -InputStream $data -Algorithm SHA256).Hash } finally { $data.Dispose() }
            if ($hash -ne $expected[$name]) {throw "SHA-256 mismatch in $name"}
        }
    } finally { $zip.Dispose() }
    [IO.File]::Move($temp,$output,$true)
    $targetFiles.Add($Filename)
    Write-Output "$Filename  $($files.Count) entries verified"
}
$sourceName=if ($VersionedSource) {"nearlyMac-$version-source.zip"} else {'nearlyMac-source.zip'}
New-VerifiedPackage $sourceName $source
if (-not $SourceOnly) {
    $bin=Get-PackageFile 'nearlyMac.exe'
    if ($bin.VersionInfo.ProductVersion -ne $version) {throw 'Run build.ps1 first to refresh nearlyMac.exe'}
    $targetFiles.Add('nearlyMac.exe')
    $portable=$docNames + @('nearlyMac.exe')
    if ($IncludeScion) {
        $portable += $runtime
        $targetFiles.Add($runtime)
    }
    New-VerifiedPackage "nearlyMac-v$version-portable.zip" $portable -Portable
}
$lines=foreach ($name in $targetFiles) {
    $sha=(Get-FileHash -LiteralPath (Join-Path $root $name) -Algorithm SHA256).Hash
    "$sha  $name"
}
$manifest=if ($SourceOnly -and $VersionedSource) {"$sourceName.sha256"} elseif ($SourceOnly) {'nearlyMac-source.sha256'} else {'nearlyMac-SHA256.txt'}
[IO.File]::WriteAllLines((Join-Path $root $manifest),[string[]]$lines,$utf8)
$lines
