#requires -Version 7.2
# Exercise the exact temporary payload, Inno hash checks and WinGet argument
# construction without installing, registering or removing any shared packages.
[CmdletBinding()]
param([switch]$PublicRelease)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$root = [IO.Path]::GetFullPath("$PSScriptRoot\..")
$work = "$root\target\installer"
$flavor = if ($PublicRelease) { '-public' } else { '' }
$stage = [IO.File]::ReadAllText("$work\last-stage$flavor.txt")
$check = "$stage\prereq-test"
[void][IO.Directory]::CreateDirectory($check)
$src = [IO.File]::ReadAllText("$PSScriptRoot\setup.iss").Replace("`r`n","`n")
$defines = $src.Substring(0,$src.IndexOf('[Setup]'))
$files = [regex]::Matches($src,'(?m)^Source: .+Flags: dontcopy nocompression$')
if ($files.Count -ne 5) { throw 'Expected five redistributables' }
$success = 'PASS: five extracted'
if ($PublicRelease) {
    $payload = @(Get-ChildItem -LiteralPath "$stage\temp" -File -Recurse)
    if ($payload.Count -ne 1 -or $payload[0].Name -ne 'MicrosoftEdgeWebView2RuntimeInstallerX64.exe') {
        throw 'Public setup must stage only the WebView2 prerequisite.'
    }
    $files = @($files | Where-Object { $_.Value.Contains('{#WebSetup}') })
    if ($files.Count -ne 1) { throw 'Missing public WebView2 component.' }
    $defines += "#define PublicRelease 1`n"
    $success = 'PASS: public setup'
}
$code = $src.Substring($src.IndexOf('procedure ExtractVerified'))
$code = $code.Substring(0,$code.IndexOf('function PrepareToInstall'))
# Replace the two state-changing calls in the temporary test compiler input.
# Abort on any mismatch instead of accidentally executing a real deployment.
$code = $code.Replace('Started := Exec(ExpandConstant(''{tmp}\{#WebSetup}''),','Started := SimulatedSetup(ExpandConstant(''{tmp}\{#WebSetup}''),')
$code = $code.Replace('Started := Exec(ExpandConstant(''{sys}\WindowsPowerShell\v1.0\powershell.exe''),','Started := ExerciseCommand(ExpandConstant(''{sys}\WindowsPowerShell\v1.0\powershell.exe''),')
$code = $code.Replace('Get-AppxPackage','Get-TestPackage').Replace('Add-AppxPackage @argsApp','Assert-Deployment @argsApp')
$code = $code.Replace('Log(''WinGet Appx registration returned ''','Log(''Test Appx registration returned ''')
if ($code -match '(?i)\b(?:Exec|ShellExec|Add-AppxPackage|Get-AppxPackage|RegDeleteValue|RegWriteStringValue)\b' -or
    !$code.Contains('SimulatedSetup(ExpandConstant(') -or !$code.Contains('ExerciseCommand(ExpandConstant(') -or
    !$code.Contains('Assert-Deployment @argsApp')) { throw 'Test substitution incomplete, stopping.' }
$testScript = @'
[Setup]
AppName=nearlyMac Prerequisite Tests
AppVersion=1.0
SetupArchitecture=x64
PrivilegesRequired=lowest
CreateAppDir=no
Uninstallable=no
CreateUninstallRegKey=no
DisableWelcomePage=yes
Compression=none
SolidCompression=no
[Files]
'@
$testScript = $defines + $testScript + "`n" + ($files.Value -join "`n") + "`n" + @'
[Code]
var
  Progress: TOutputProgressWizardPage;
  WebReady: Boolean;
  WebCalls: Integer;
  Scenarios: Integer;
function HasWebView: Boolean;
begin
  Result := WebReady;
end;
function SimulatedSetup(ExeName, Params, Dir: String; ShowCmd: Integer; Wait: TExecWait; var Code: Integer): Boolean;
begin
  WebCalls := WebCalls + 1;
  WebReady := FileExists(ExeName) and (Params = '/silent /install') and
              (Wait = ewWaitUntilTerminated) and (Dir = ExpandConstant('{tmp}'));
  Code := 0;
  Result := WebReady;
end;
function ExerciseCommand(ExeName, Params, Dir: String; ShowCmd: Integer; Wait: TExecWait; var Code: Integer): Boolean;
var
  N, Expected: Integer;
  Prelude, Cmd: String;
begin
  Result := False;
  Code := -1;
  for N := 0 to 3 do begin
    { 0: empty system, 1: old VCLibs, 2: newer frameworks, 3: disabled alias. }
    Prelude :=
      '$scenario=' + IntToStr(N) + '; ' +
      'function Get-TestPackage($Name,$PackageTypeFilter){ ' +
      'if ($Name -eq ''Microsoft.DesktopAppInstaller'') {if ($scenario -eq 3) {return @{Version=''1.30.320.0''}};return}; ' +
      'if ($scenario -eq 0) {return}; $v=''9000.0.0.0''; ' +
      'if ($scenario -eq 1 -and $Name -eq ''Microsoft.VCLibs.140.00'') {$v=''1.0.0.0''}; ' +
      'return @{Architecture=''X64'';Version=$v;Status=''Ok''} }; ' +
      'function Assert-Deployment($Path,[string[]]$DependencyPath){ ' +
      'if (![IO.File]::Exists($Path) -or [IO.Path]::GetFileName($Path) -ne ''{#StoreSetup}'') {exit 41}; ' +
      'if ($DependencyPath.Count -ne @(3,1,0,0)[$scenario]) {exit 42}; ' +
      'foreach($item in $DependencyPath){if (![IO.File]::Exists($item)) {exit 43}}; ' +
      'if ($scenario -eq 1 -and [IO.Path]::GetFileName($DependencyPath[0]) -ne ''{#Vc}'') {exit 44}; ' +
      'if ($scenario -eq 3) {exit 45} }; ';
    Cmd := Params;
    Insert(Prelude, Cmd, Pos('$ErrorActionPreference', Cmd));
    if not Exec(ExeName, Cmd, Dir, ShowCmd, Wait, Code) then Exit;
    Expected := 0;
    if N = 3 then Expected := 16;
    Log('PowerShell scenario ' + IntToStr(N) + ' returned ' + IntToStr(Code));
    if Code <> Expected then Exit;
    Scenarios := Scenarios + 1;
  end;
  Code := 0;
  Result := True;
end;
'@ + "`n" + $code + @'
procedure InitializeWizard;
begin
  Progress := CreateOutputProgressPage('Testing offline assets', 'Dry run');
end;
function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := 'Failed to verify WebView2';
  Progress.Show;
  try
    if PrepareWebView <> '' then Exit;
    if PrepareWebView <> '' then Exit;
    if WebCalls <> 1 then Exit;
#ifdef PublicRelease
    Log('PASS: public setup verified WebView2 installation and skip without App Installer.');
#else
    Result := 'Failed to verify WinGet';
    if not InstallWinGet or (Scenarios <> 4) then Exit;
    Log('PASS: five extracted and verified packages, WebView2 skip and four Appx scenarios.');
#endif
    Result := '';
  finally
    Progress.Hide;
  end;
end;
'@
[IO.File]::WriteAllText("$check\dry.iss",$testScript,[Text.UTF8Encoding]::new($true))
& "$work\Inno7\ISCC.exe" '--quiet' '--no-ide-signtools' "--define=Stage=$stage" "--output-dir=$check" '--output-filename=Check' "$check\dry.iss"
if ($LASTEXITCODE -ne 0) { throw 'Unable to compile test harness' }
$log = "$check\dry.log"
$p = Start-Process -FilePath "$check\Check.exe" -WindowStyle Hidden -Wait -PassThru -ArgumentList "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /SP- /LOG=`"$log`""
Get-Content -LiteralPath $log | Select-String 'scenario |PASS:|setup returned'
if ($p.ExitCode -ne 0 -or !([IO.File]::ReadAllText($log).Contains($success))) {
    throw "Prerequisite test failed. See $log"
}
