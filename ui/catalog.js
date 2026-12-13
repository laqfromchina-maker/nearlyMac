'use strict';
const bundledApps = Object.freeze({
  ...window.mapApps,...window.storeApps,
  ...window.workbenchApps,...window.creativeApps,...window.studioApps,
  ...window.assistantApps,...window.leisureApps,...window.workflowApps,...window.serviceApps,...window.channelApps
});
for(const [id,app] of Object.entries(bundledApps)) {
  builtin[id]=titles[id]=names[id]=app.name;
}
const searchAliases = {
  activity:'资源监视器 任务管理器 进程 cpu 内存 磁盘 网络 activity monitor task manager system monitor',
  diskutility:'磁盘管理 分区 存储 外接硬盘 空间 disk utility storage',
  finder:'finder 文件管理器 访达',spaces:'mission control 多桌面 多任务',
  settings:'system settings 偏好设置 台前调度 stage manager 系统设置 分辨率',
  text:'记事本 textedit 文本编辑器',notes:'笔记 notes',mail:'邮件 邮箱 email',
  terminal:'控制台 终端 pwsh powershell',clock:'倒计时 秒表 计时器 世界时钟',
  macapps:'dmg macos 应用管理',calculator:'计算器 计算',safari:'浏览器 网页'
};
function matchesApp(id,query) {
  const clean = text=>String(text).normalize('NFKC').toLowerCase().replace(/\s+/g,'');
  return clean([names[id],id,searchAliases[id],bundledApps[id]?.keywords].join(' ')).includes(clean(query));
}
