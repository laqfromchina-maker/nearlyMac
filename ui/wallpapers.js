// Public collection. Each SVG is both the full desktop and the settings preview.
const wallpaperSets = Object.freeze({
  prism: '棱光',
  islands: '潮汐群岛',
  silk: '绸光',
  alpine: '雪峰映湖',
});
const wallpaperNames = Object.freeze(Object.fromEntries(
  Object.entries(wallpaperSets).flatMap(([name, label]) => [
    [name, label + ' · 浅色'], [name + '-dark', label + ' · 深色']
  ])
));
function pairedWallpaper(name, dark) {
  if (!Object.hasOwn(wallpaperNames, name)) return name;
  return name.replace(/-dark$/, '') + (dark ? '-dark' : '');
}
