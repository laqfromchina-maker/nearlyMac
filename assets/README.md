# 桌面素材

[壁纸图册](../docs/Wallpapers.md)收录光屿 6K 系列，以及由 SVG 路径和渐变绘制的棱光、潮汐群岛、绸光、雪峰映湖四组明暗版本。程序菜单使用与项目图标对应的双波纹图形。

`guangyu/` 包含维护者提供的 8 张 PNG 原图及全套预览。光屿原图与预览图不在代码的 MIT 授权范围内。需要重新生成设置缩略图时，在 Windows 上从仓库根目录运行 `pwsh -File tools/wallpaper-thumbnails.ps1`，脚本只写入 `guangyu/thumbs/`。

[海岸暮色](coast.png) 由内置 image_gen 生成。原始提示词如下。

> Ultra wide 16:9 2560x1440. Original photorealistic desktop wallpaper. Breathtaking iconic aerial view looking south down the Big Sur California coast in the style of an impeccably art directed premium desktop OS nature wallpaper. Majestic high rugged cascading coastal mountain ridges on the LEFT in deep navy blue shadow, tips and sloping faces dramatically lit with glowing copper and peach warm sunset light. Mountains receding into soft violet haze in the distance at center right. A narrow curving road traces the crags. Turquoise coves with white surf in lower center amidst rocky promontories in the deep rich cobalt blue Pacific on the RIGHT. Smooth serene offshore water continues to a perfectly level horizon across the upper right fifth of the frame. Narrow strip of clean pastel coral pink and lavender sky, no visible sun. Staggering depth, strong cinematic diagonal shapes, luminous clear color, crisp fine detail, gallery-quality landscape photograph. Natural, beautiful, serene, quietly luxurious. Pure edge to edge photograph only. No UI, no lettering or graphics, no border, no people, no devices or icons.

[晚潮](wave.svg) 是手绘 SVG。程序图标由 [生成脚本](../tools/icon.cjs) 绘制，可在项目根目录运行 `node tools/icon.cjs` 重新生成。其他界面图标位于 [icons.js](../ui/icons.js) 和各个界面组件中。Windows 应用图标按需读取，未打包进发行文件。
