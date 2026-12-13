# 原创壁纸图册

四组 SVG 都有浅色与深色两个版本。在 **系统设置 → 墙纸** 中选取，开启 **跟随深浅外观** 可以随主题自动切换。关闭后，桌面保留你最后手选的版本。

| 系列 | 浅色 | 深色 |
| --- | --- | --- |
| 潮汐群岛 | ![海岛晨光](../assets/wallpapers/islands.svg) | ![海岛夜色](../assets/wallpapers/islands-dark.svg) |
| 棱光 | ![彩色玻璃环带](../assets/wallpapers/prism.svg) | ![夜色中的玻璃环带](../assets/wallpapers/prism-dark.svg) |
| 雪峰映湖 | ![雪山与湖面](../assets/wallpapers/alpine.svg) | ![暮色中的雪峰](../assets/wallpapers/alpine-dark.svg) |
| 绸光 | ![暖杏色绸缎](../assets/wallpapers/silk.svg) | ![暗金色褶皱](../assets/wallpapers/silk-dark.svg) |

## 设计与实现

系列由项目以 SVG 代码绘制，画布比例为 16∶9，标称尺寸为 3840 × 2160。共用矢量图作为桌面背景和设置预览，超宽屏会按比例裁切。图形使用路径、裁剪、渐变和本地引用，不需要外部字体、图像服务或联网请求。

- `assets/wallpapers/` 保存八份源图。`src/wallpapers.rs` 只接受注册的路径，构建时将图像编入程序。
- `ui/wallpapers.js` 定义中文名称和明暗配对。旧版设置中已经下架的壁纸在公开版中回退至“潮汐群岛”。自选照片继续使用本机存储。
- `tools/desktop-fixture.js` 在 WebView2 中解码全部八张图，测试墙纸切换和主题联动。

“更多墙纸与自选照片”还包括项目的海岸暮色、晚潮和两种渐变背景。公开版没有打包来自 Apple 或第三方壁纸档案的桌面图和缩略图。

[返回项目介绍](../README.md) · [打开使用指南](使用指南.md)
