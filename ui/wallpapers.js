// Only the SVG collection switches variants with the desktop appearance.
const guangyuNames = Object.freeze({
  'guangyu-01': '海岬晨光',
  'guangyu-02': '松岭暮色',
  'guangyu-03': '熔霞',
  'guangyu-04': '深海回声',
  'guangyu-05': '薄荷琉璃',
  'guangyu-06': '金沙晨曦',
  'guangyu-07': '极光丝弦',
  'guangyu-08': '香槟绸光',
});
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
