; Compiled by build-installer.ps1. The setup executable has no adjacent data files.
#define WebSetup "MicrosoftEdgeWebView2RuntimeInstallerX64.exe"
#define StoreSetup "Microsoft.DesktopAppInstaller_8wekyb3d8bbwe.msixbundle"
#define Vc "Microsoft.VCLibs.140.00_14.0.33519.0_x64.appx"
#define VcDesktop "Microsoft.VCLibs.140.00.UWPDesktop_14.0.33728.0_x64.appx"
#define WinRuntime "Microsoft.WindowsAppRuntime.1.8_8000.616.304.0_x64.appx"

[Setup]
AppId={{E799949D-B405-4B6F-8D35-C1CA1D5939DE}
AppName=nearlyMac
AppVersion={#Version}
AppVerName=nearlyMac {#Version}
AppPublisher=nearlyMac
VersionInfoVersion={#Version}.0
VersionInfoProductVersion={#Version}.0
VersionInfoProductTextVersion={#Version}
VersionInfoProductName=nearlyMac
VersionInfoDescription=nearlyMac 桌面 · 离线安装包
SetupArchitecture=x64
ArchitecturesAllowed=x64os
MinVersion=10.0.17763
PrivilegesRequired=lowest
DefaultDirName={localappdata}\Programs\nearlyMac
DefaultGroupName=nearlyMac
DisableDirPage=yes
DisableProgramGroupPage=yes
AllowNoIcons=yes
AllowNetworkDrive=no
AlwaysShowDirOnReadyPage=yes
DisableWelcomePage=no
UsePreviousAppDir=yes
AppMutex=Local\nearlyMac.PackagedDesktop
SetupMutex=Local\nearlyMac.Installer
CloseApplications=no
RestartApplications=no
UninstallDisplayIcon={app}\nearlyMac.exe
UninstallDisplayName=nearlyMac
WizardStyle=modern dynamic
WizardImageFile={#Stage}\wave.png
WizardImageFileDynamicDark={#Stage}\wave.png
WizardSmallImageFile={#Stage}\badge.png
WizardSmallImageFileDynamicDark={#Stage}\badge.png
SetupIconFile={#Root}\assets\luma.ico
Compression=lzma2/fast
SolidCompression=yes
DiskSpanning=no
OutputBaseFilename=nearlyMac-{#Version}-Setup-x64

[Languages]
Name: "zhcn"; MessagesFile: "compiler:Languages\ChineseSimplified.isl"

[Messages]
WelcomeLabel1=欢迎安装 [name]
WelcomeLabel2=在 Windows 上使用全新的桌面、程序坞和内置应用。%n%n安装向导只为当前用户安装程序。安装包已包含所需组件，缺少 WebView2 时会自动补装。%n%n安装完成后可先在窗口里预览。首次正常启动时默认开启登录自启，可在 nearlyMac 的系统设置中关闭。
SelectTasksDesc=选择快捷方式和可选组件
#ifdef PublicRelease
SelectTasksLabel2=终端和 Mac 应用资料库所需组件随程序安装。App Store 使用系统已有的 WinGet。
#else
SelectTasksLabel2=终端和 Mac 应用资料库所需的组件随程序安装，不更改系统 PATH。
#endif
FinishedHeadingLabel=[name] 已安装
FinishedLabel=从开始菜单打开 nearlyMac 即可进入桌面。也可以先在窗口中预览，不接管登录项或全局快捷键。%n%n退出时，打开启动台并点击右上角的“退出美化层”。
SetupAppRunningError=请先在启动台中点击“退出美化层”，关闭预览和随附终端，再点击“确定”继续安装。
UninstallAppRunningError=请先在启动台中点击“退出美化层”，关闭预览和随附终端，再点击“确定”继续卸载。
ConfirmUninstall=要从这台电脑移除 %1 吗？%n%n个人文件、偏好设置、商店安装的应用和共享的微软运行时会保留。

[Tasks]
Name: "desktopicon"; Description: "在桌面创建 nearlyMac 快捷方式"; GroupDescription: "快捷方式"; Check: OfferDesktopIcon
#ifndef PublicRelease
Name: "winget"; Description: "为当前用户补装微软应用安装程序和所需框架"; GroupDescription: "App Store 需要 WinGet"; Check: OfferWinGet; Flags: unchecked
#endif

[Files]
; Keep each redistributable individually extractable. Do not retain copies in {app}.
Source: "{#Stage}\temp\{#WebSetup}"; Flags: dontcopy nocompression
#ifndef PublicRelease
Source: "{#Stage}\temp\{#StoreSetup}"; Flags: dontcopy nocompression
Source: "{#Stage}\temp\{#Vc}"; Flags: dontcopy nocompression
Source: "{#Stage}\temp\{#VcDesktop}"; Flags: dontcopy nocompression
Source: "{#Stage}\temp\{#WinRuntime}"; Flags: dontcopy nocompression
#endif
Source: "{#Stage}\app\scion-0.2.0-windows-x64.zip"; DestDir: "{app}"; Flags: ignoreversion nocompression
Source: "{#Stage}\app\nearlyMac.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Stage}\app\使用说明.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Stage}\app\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Stage}\app\THIRD_PARTY_NOTICES.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "{#Stage}\app\runtimes\*"; DestDir: "{app}\runtimes"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{group}\nearlyMac"; Filename: "{app}\nearlyMac.exe"; WorkingDir: "{app}"; Comment: "启动 nearlyMac 桌面"
Name: "{group}\nearlyMac 窗口预览"; Filename: "{app}\nearlyMac.exe"; Parameters: "--windowed"; WorkingDir: "{app}"; Comment: "在普通窗口中预览，不启用登录项或全局快捷键"
Name: "{group}\nearlyMac 全屏预览"; Filename: "{app}\nearlyMac.exe"; Parameters: "--preview"; WorkingDir: "{app}"; Comment: "全屏体验桌面与程序坞"
Name: "{group}\nearlyMac 使用说明"; Filename: "{app}\使用说明.txt"; WorkingDir: "{app}"
Name: "{userdesktop}\nearlyMac"; Filename: "{app}\nearlyMac.exe"; WorkingDir: "{app}"; Tasks: desktopicon

[Run]
Filename: "{app}\nearlyMac.exe"; Parameters: "--windowed"; WorkingDir: "{app}"; Description: "打开 nearlyMac 窗口预览"; Flags: nowait postinstall skipifsilent; Check: CanPreview

[Code]
const
  EdgeKey = 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  LoginKey = 'Software\Microsoft\Windows\CurrentVersion\Run';
  PrefKey = 'Software\LumaDesktop';

var
  Progress: TOutputProgressWizardPage;
  CheckFailed: Boolean;
  StoreWarning: Boolean;

function HasWebViewAt(Hive: HKEY): Boolean;
var
  Version: String;
  P: Integer;
begin
  Result := False;
  if RegQueryStringValue(Hive, EdgeKey, 'pv', Version) then begin
    P := Pos('.', Version);
    Result := (P > 1) and (StrToIntDef(Copy(Version, 1, P - 1), 0) >= 120);
    Log('Detected WebView2 version ' + Version);
  end;
end;

function HasWebView: Boolean;
begin
  Result := HasWebViewAt(HKLM32) or HasWebViewAt(HKCU);
end;

#ifndef PublicRelease
function OfferWinGet: Boolean;
begin
  Result := not FileExists(ExpandConstant('{localappdata}\Microsoft\WindowsApps\winget.exe'));
end;
#endif

function OfferDesktopIcon: Boolean;
begin
  { Keep an existing shortcut to the user's portable copy intact. }
  Result := not FileExists(ExpandConstant('{userdesktop}\nearlyMac.lnk'));
end;

function CanPreview: Boolean;
begin
  Result := not CheckFailed;
end;

procedure InitializeWizard;
begin
  Progress := CreateOutputProgressPage('准备运行组件', '使用安装包中的离线文件。请稍候。');
end;

procedure ExtractVerified(Name, Expected: String);
begin
  ExtractTemporaryFile(Name);
  if CompareText(GetSHA256OfFile(ExpandConstant('{tmp}\') + Name), Expected) <> 0 then
    RaiseException('离线组件校验失败，请重新复制安装包。' + #13#10 + Name);
end;

function PrepareWebView: String;
var
  Code: Integer;
  Started: Boolean;
begin
  Result := '';
  if HasWebView then begin
    Log('WebView2 already present. Skipping shared runtime setup.');
    Exit;
  end;
  Progress.SetText('正在准备 Microsoft Edge WebView2', '正在校验离线安装程序…');
  Progress.SetProgress(0, 3);
  ExtractVerified('{#WebSetup}', '{#GetSHA256OfFile(Stage + "\temp\" + WebSetup)}');
  Progress.SetProgress(1, 3);
  Progress.SetText('正在安装 Microsoft Edge WebView2', '此过程可能需要几分钟，请勿关闭安装程序。');
  Started := Exec(ExpandConstant('{tmp}\{#WebSetup}'), '/silent /install',
                  ExpandConstant('{tmp}'), SW_HIDE, ewWaitUntilTerminated, Code);
  Log('WebView2 setup returned ' + IntToStr(Code));
  Progress.SetProgress(2, 3);
  if not Started or not HasWebView then
    Result := '未能安装 WebView2。请检查可用磁盘空间和 Windows 安装策略。' + #13#10 +
              '可以先从微软官网下载并安装 WebView2 常青版 x64 运行时，再重试。' + #13#10 +
              '返回码 ' + IntToStr(Code);
end;

#ifndef PublicRelease
function InstallWinGet: Boolean;
var
  Code: Integer;
  Started: Boolean;
  Command: String;
begin
  Result := False;
  Progress.SetText('正在准备 WinGet', '正在校验微软应用安装程序和三个 x64 框架…');
  Progress.SetProgress(0, 5);
  ExtractVerified('{#StoreSetup}', '{#GetSHA256OfFile(Stage + "\temp\" + StoreSetup)}');
  Progress.SetProgress(1, 5);
  ExtractVerified('{#Vc}', '{#GetSHA256OfFile(Stage + "\temp\" + Vc)}');
  Progress.SetProgress(2, 5);
  ExtractVerified('{#VcDesktop}', '{#GetSHA256OfFile(Stage + "\temp\" + VcDesktop)}');
  Progress.SetProgress(3, 5);
  ExtractVerified('{#WinRuntime}', '{#GetSHA256OfFile(Stage + "\temp\" + WinRuntime)}');
  Progress.SetProgress(4, 5);
  Progress.SetText('正在为当前用户安装 WinGet', '保留现有的同版本或更高版本框架。');
  { Use the inbox x64 Windows PowerShell Appx module. Only constant filenames,
    no shell interpolation of the user name or temp path and no policy changes.
    Respect an existing App Installer with a disabled execution alias. }
  Command :=
    '-NoLogo -NoProfile -NonInteractive -Command "' +
    '$ErrorActionPreference=''Stop''; try { ' +
    '$existing=Get-AppxPackage -Name Microsoft.DesktopAppInstaller; ' +
    'if ($existing -and [version]$existing.Version -ge [version]''1.11.0.0'') { exit 16 }; ' +
    '$deps=@(); foreach($leaf in @(''{#Vc}'',''{#VcDesktop}'',''{#WinRuntime}'')) { ' +
    '$name,$minimum,$arch=$leaf.Split(''_''); ' +
    '$installed=Get-AppxPackage -Name $name -PackageTypeFilter Framework | Where-Object { ' +
    '$_.Architecture -eq ''X64'' -and [version]$_.Version -ge [version]$minimum -and $_.Status -eq ''Ok'' }; ' +
    'if (!$installed) { $deps += [IO.Path]::GetFullPath($leaf) } }; ' +
    '$argsApp=@{ Path=[IO.Path]::GetFullPath(''{#StoreSetup}'') }; ' +
    'if ($deps.Count) { $argsApp.DependencyPath=$deps }; ' +
    'Add-AppxPackage @argsApp; exit 0 } catch { exit 17 }"';
  Started := Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
                  Command, ExpandConstant('{tmp}'), SW_HIDE, ewWaitUntilTerminated, Code);
  Log('WinGet Appx registration returned ' + IntToStr(Code));
  Result := Started and (Code = 0);
end;
#endif

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  Progress.Show;
  try
    try
      Result := PrepareWebView;
      if Result <> '' then Exit;
#ifdef PublicRelease
      Log('Public release uses system WinGet. No packages changed.');
#else
      if WizardIsTaskSelected('winget') and OfferWinGet then
        StoreWarning := not InstallWinGet
      else
        Log('WinGet already present or optional registration not selected. No packages changed.');
#endif
      Progress.SetProgress(5, 5);
    except
      Result := GetExceptionMessage;
    end;
  finally
    Progress.Hide;
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  Code: Integer;
  Started: Boolean;
begin
  if CurStep = ssPostInstall then begin
    Started := Exec(ExpandConstant('{app}\nearlyMac.exe'), '--check-dependencies',
                    ExpandConstant('{app}'), SW_HIDE, ewWaitUntilTerminated, Code);
    Log('nearlyMac dependency check returned ' + IntToStr(Code));
    CheckFailed := not Started or ((Code <> 0) and (Code <> 16));
    StoreWarning := StoreWarning or (Code = 16);
  end;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if CurPageID <> wpFinished then Exit;
  if CheckFailed then begin
    WizardForm.FinishedHeadingLabel.Caption := '需要检查运行组件';
    WizardForm.FinishedLabel.Caption := '安装文件已写入，但运行组件检查未通过。请检查 WebView2 和系统保护记录，参阅开始菜单中的使用说明后重新运行安装包。';
  end else if StoreWarning then
    WizardForm.FinishedLabel.Caption := '可先使用窗口预览。退出时请在启动台点击“退出美化层”。' + #13#10#13#10 +
      '暂未检测到可用的 WinGet，App Store 功能受限。请检查应用执行别名，或通过 Microsoft Store 更新“应用安装程序”。';
end;

function GetCustomSetupExitCode: Integer;
begin
  Result := 0;
  if CheckFailed then Result := 10;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  Owned, Current, Expected: String;
begin
  if CurUninstallStep <> usPostUninstall then Exit;
  Expected := '"' + ExpandConstant('{app}\nearlyMac.exe') + '"';
  { Never delete another portable copy's login item or a user-edited command.
    If the user disabled startup, retain that choice across reinstalls. }
  if RegQueryStringValue(HKCU, PrefKey, 'LoginItemV1', Owned) and
     RegQueryStringValue(HKCU, LoginKey, 'LumaDesktop', Current) and
     (CompareText(Owned, Expected) = 0) and (CompareText(Current, Expected) = 0) then
    if RegDeleteValue(HKCU, LoginKey, 'LumaDesktop') then
      RegDeleteValue(HKCU, PrefKey, 'LoginItemV1');
end;
