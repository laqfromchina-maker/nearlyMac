# nearlyMac 壁纸图册

在 **系统设置 → 墙纸** 中选取壁纸。下列两套作品都随程序提供，可离线使用。

## 光屿 · 6K

八张静态壁纸保留原色，不随主题切换。每张原图均为 6016 × 3384 像素的 sRGB PNG。点击名称可查看原图，也可以[查看整套预览](../assets/guangyu/preview.jpg)。

| 01 · [海岬晨光](../assets/guangyu/01.png) | 02 · [松岭暮色](../assets/guangyu/02.png) |
| --- | --- |
| ![海岬晨光](../assets/guangyu/thumbs/01.jpg) | ![松岭暮色](../assets/guangyu/thumbs/02.jpg) |
| **03 · [熔霞](../assets/guangyu/03.png)** | **04 · [深海回声](../assets/guangyu/04.png)** |
| ![熔霞](../assets/guangyu/thumbs/03.jpg) | ![深海回声](../assets/guangyu/thumbs/04.jpg) |
| **05 · [薄荷琉璃](../assets/guangyu/05.png)** | **06 · [金沙晨曦](../assets/guangyu/06.png)** |
| ![薄荷琉璃](../assets/guangyu/thumbs/05.jpg) | ![金沙晨曦](../assets/guangyu/thumbs/06.jpg) |
| **07 · [极光丝弦](../assets/guangyu/07.png)** | **08 · [香槟绸光](../assets/guangyu/08.png)** |
| ![极光丝弦](../assets/guangyu/thumbs/07.jpg) | ![香槟绸光](../assets/guangyu/thumbs/08.jpg) |

这套作品由项目维护者提供。根据随附创作说明，前六张由 imagegen 生成，经 Real-ESRGAN 超分辨率处理和重采样输出，后两张直接在 6K 画布上计算生成。仓库中的八张 PNG 保留原始文件内容，设置列表使用单独的 480 × 270 缩略图。光屿原图和预览图不包含在代码的 [MIT 许可](../LICENSE)中，单独转载或打包分发前请联系维护者。

## nearlyMac · 明暗配对

四组 SVG 都有浅色与深色两个版本。在 **系统设置 → 墙纸** 中选取，开启 **跟随深浅外观** 可以随主题自动切换。关闭后，桌面保留你最后手选的版本。

| 系列 | 浅色 | 深色 |
| --- | --- | --- |
| 潮汐群岛 | ![海岛晨光](../assets/wallpapers/islands.svg) | ![海岛夜色](../assets/wallpapers/islands-dark.svg) |
| 棱光 | ![彩色玻璃环带](../assets/wallpapers/prism.svg) | ![夜色中的玻璃环带](../assets/wallpapers/prism-dark.svg) |
| 雪峰映湖 | ![雪山与湖面](../assets/wallpapers/alpine.svg) | ![暮色中的雪峰](../assets/wallpapers/alpine-dark.svg) |
| 绸光 | ![暖杏色绸缎](../assets/wallpapers/silk.svg) | ![暗金色褶皱](../assets/wallpapers/silk-dark.svg) |

### 设计与实现

系列由项目以 SVG 代码绘制，画布比例为 16∶9，标称尺寸为 3840 × 2160。共用矢量图作为桌面背景和设置预览，超宽屏会按比例裁切。图形使用路径、裁剪、渐变和本地引用，不需要外部字体、图像服务或联网请求。

- `assets/wallpapers/` 保存八份 SVG 源图，`assets/guangyu/` 保存光屿原图及预览。`src/wallpapers.rs` 只接受注册的路径，构建时将桌面用图编入程序。
- `ui/wallpapers.js` 定义中文名称和明暗配对。旧版设置中已经下架的壁纸在公开版中回退至“潮汐群岛”。自选照片继续使用本机存储。
- `tools/desktop-fixture.js` 在 WebView2 中测试 SVG、光屿缩略图与 6K 壁纸的显示和主题切换。

“更多墙纸与自选照片”还包括项目的海岸暮色、晚潮和两种渐变背景。公开版没有打包来自 Apple 或第三方壁纸档案的桌面图和缩略图。

[返回项目介绍](../README.md) · [打开使用指南](使用指南.md)
