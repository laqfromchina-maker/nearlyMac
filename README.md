# nearlyMac [v0.3.6](https://github.com/laqfromchina-maker/nearlyMac/releases/tag/v0.3.6)

**用 Rust 为 Windows 10 / 11 打造的 macOS 风格桌面。由 GPT-6.3 Astra 辅助开发。**

nearlyMac 把常用的窗口、文件和系统控制集中到桌面、访达、悬浮程序坞和顶部菜单栏。原来的 Windows 应用可以继续使用。你可以从一个普通窗口开始体验，退出后回到熟悉的 Windows 桌面。

**下载 Windows x64 版**　[安装包 EXE](https://github.com/laqfromchina-maker/nearlyMac/releases/download/v0.3.6/nearlyMac-v0.3.6-Setup-x64.exe) · [便携版 ZIP](https://github.com/laqfromchina-maker/nearlyMac/releases/download/v0.3.6/nearlyMac-v0.3.6-portable.zip) · [SHA-256 校验值](https://github.com/laqfromchina-maker/nearlyMac/releases/download/v0.3.6/SHA256SUMS.txt) · [全部版本](https://github.com/laqfromchina-maker/nearlyMac/releases)

首次使用建议下载安装包，完成后选择“窗口预览”。便携版需要本机已有 WebView2，解压后运行 `.\nearlyMac.exe --windowed` 即可预览。两个版本的 App Store 都使用系统中的 WinGet。程序尚未签名，运行前请核对下载来源和[文件校验值](docs/安装版.md)。

![nearlyMac 桌面，使用潮汐群岛壁纸，左上角为时钟和日历，下方为悬浮程序坞](docs/previews/ui-desktop.png)

[使用指南](docs/使用指南.md) · [内置应用](docs/内置应用.md) · [壁纸图册](docs/Wallpapers.md) · [应用管理](docs/应用管理.md) · [安装与排错](docs/安装版.md) · [测试记录](docs/验证记录.md) · [MIT 许可证](LICENSE)

## v0.3.6 更新

- 修复悬浮程序坞在启动、图标尺寸或屏幕缩放变化后只显示一部分的问题。
- 处理部分窗口在打开、最小化或还原动画中卡住、变透明的情况。调整漏斗曲线采样，减轻边缘锯齿。
- 在正式桌面点左上角 **「≈」** 可选择 **睡眠、重新启动、关机、锁定屏幕、注销**。重新启动、关机和注销会先提示确认。只想回到 Windows 时，选择 **退出美化层**。

## 桌面功能

| 你想做什么 | 从哪里开始 |
| --- | --- |
| 找到并切换窗口 | 悬浮程序坞、台前调度、调度中心和多桌面 |
| 整理文件 | 访达、空格快速查看、桌面文件和可移动磁盘 |
| 调整桌面 | 四组原创明暗配对壁纸、液态玻璃强度、图标、指针和小组件 |
| 使用内置工具 | 备忘录、文本编辑、日历、活动监视器、地图、天气和终端 |
| 管理 Windows 应用 | 基于 WinGet 的 App Store，显示安装来源和记录 |
| 叠加调节屏幕亮度 | 控制中心和[显示器设置](docs/previews/ui-dual-light.png)同时显示硬件、软件两条滑块。硬件不可用时，软件调光仍可使用 |
| 打开常驻应用 | 点击菜单栏中的托盘图标或“…”列表项目，右键可选择其他可用的打开方式 |

**正式桌面**默认在悬浮程序坞启用期间隐藏 Windows 任务栏，并暂停 Windows 的窗口和客户端动画，减少两套动画重叠。切换至 Windows 或退出后恢复。两项开关位于 **系统设置 → 桌面与程序坞**。旧版设置首次迁移时会启用临时隐藏。窗口预览和全屏预览都保留原有 Windows 设置。

nearlyMac 是独立开发的桌面美化项目，与 Apple、Microsoft 或 OpenAI 没有官方隶属关系。底层仍为 Windows，Explorer 保持运行。实验性的 Mac 应用兼容功能仅支持部分程序。

## 从源码开始

当前公开源码版本为 **0.3.6**，目标平台为 Windows 10 1809 及以上版本和 Windows 11 的 x64 电脑。请在 Windows 上使用 [Rust stable MSVC](https://rustup.rs/)、Visual Studio C++ 构建工具、Windows SDK 和 CMake。运行桌面需要 [Microsoft Edge WebView2](https://developer.microsoft.com/microsoft-edge/webview2/)。安装 Node.js 后，构建脚本还会执行前端测试。

```powershell
git clone https://github.com/laqfromchina-maker/nearlyMac.git
Set-Location nearlyMac
.\build.ps1
.\nearlyMac.exe --windowed
```

| 启动命令 | 适用场景 |
| --- | --- |
| `.\nearlyMac.exe --windowed` | 在普通窗口里预览，不接管登录启动、系统指针和全局快捷键 |
| `.\nearlyMac.exe --preview` | 全屏体验布局与悬浮边栏，不注册登录项或全局快捷键 |
| `.\nearlyMac.exe` | 启动正式桌面，首次正常启动默认启用当前用户的登录自启 |

在全屏预览和正式桌面中，内置窗口与普通 Windows 窗口可以交错摆放。依次打开访达、Windows 记事本、系统设置，点击露出的窗口即可将它单独移到前面。窗口预览只用于体验程序内部的界面。

**退出**时打开启动台，点击右上角的“退出美化层”。在“系统设置 → 通用 → 登录项”可以关闭自启。即使在预览模式，文件操作、显示器设置和软件安装也会影响真实的 Windows 环境。

## 预览

| 墙纸设置 | 台前调度 |
| --- | --- |
| ![光屿 6K 壁纸与设置面板](docs/previews/ui-wallpapers.png) | ![台前调度缩略图与桌面窗口](docs/previews/ui-stage.png) |
| **应用商店** | **通知中心** |
| ![WinGet 应用管理界面](docs/previews/ui-installed.png) | ![菜单栏中的通知中心](docs/previews/ui-notifications.png) |

以上图片由隔离的 WebView2 测试窗口渲染，所用账户、设备、通知和商店记录均为模拟数据。见[界面测试说明](docs/验证记录.md)。

在 **系统设置 → 墙纸** 可以离线使用[光屿系列](docs/Wallpapers.md)的 8 张 6K 壁纸，以及 4 组随主题切换的 SVG 壁纸。

## 组件与数据

- **文件**　桌面、下载、文档、音乐等位于 Windows“文档”下的 `nearlyMacfile`。可直接使用 Windows 文件资源管理器访问。要备份配置和本地资料，请在 **系统设置 → 关于本机** 中选择 **打开应用资料文件夹**。
- **应用**　App Store 调用 WinGet 安装真实的 Windows 软件。Mac 应用资料库可以检查 DMG，并通过可选的 Scion 在受限环境中尝试运行部分应用。导入和执行需要分别操作，兼容性见[已知限制](docs/应用管理.md)。
- **在线服务**　地图、天气和应用下载等功能需要联网。Git 仓库不包含个人数据、用户令牌、第三方安装包或 Apple 原生壁纸。
- **安装包**　在具备上述构建环境、PowerShell 7.2+ 和 64 位 7-Zip 的电脑上运行 `.\installer\build-installer.ps1 -PublicRelease`。脚本从固定上游获取组件，核验散列和适用的发布者签名，生成单文件安装程序。详见[安装版说明](docs/安装版.md)。

## 仓库结构

| 路径 | 内容 |
| --- | --- |
| `src/` | Rust 主程序、Win32 系统接口、窗口与文件管理、应用服务 |
| `ui/` | WebView2 桌面、内置应用、SVG 图标及 WebGL 动画 |
| `assets/` | 壁纸、应用图标与素材说明 |
| `tools/` | 前端测试、WebView2 集成测试、兼容性示例及源码打包工具 |
| `installer/` | Inno Setup 配置、组件版本和校验值、安装与卸载测试 |
| `docs/` | 使用指南、功能限制和跨设备验证清单 |

## 反馈与署名

请通过 [GitHub Issues](https://github.com/laqfromchina-maker/nearlyMac/issues) 反馈问题。注明 Windows 版本、桌面缩放、刷新率、启动方式和复现步骤。提交前请遮盖令牌、个人文件、账户名和通知。

项目由 [laqfromchina-maker](https://github.com/laqfromchina-maker) 维护，**由 GPT-6.3 Astra 辅助开发**。

## 开源许可

nearlyMac 的自有代码和文档采用 [MIT 许可证](LICENSE)。可以使用、修改、分发和商用。分发副本或实质性部分时，请保留版权声明和许可声明。

“光屿”壁纸及其预览图随项目提供，不包含在代码的 MIT 授权中。若要单独转载或打包分发这套壁纸，请先联系维护者。[壁纸图册](docs/Wallpapers.md)记录了素材来源。

第三方组件、名称、商标、图标和在线数据的权利归各自权利人所有。主程序的依赖许可见 [THIRD_PARTY_NOTICES.txt](THIRD_PARTY_NOTICES.txt)，安装包另附的运行组件遵循各自条款。
