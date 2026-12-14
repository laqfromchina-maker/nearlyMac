'use strict';
localStorage.clear();
localStorage.setItem('preferences',JSON.stringify({revision:3,wall:'islands',quiet:false,reduce:true,macPointer:false,widgetWeather:false}));
window.notifyTest=message=>window.ipc.postMessage(String(message));
window.errors=[];
window.addEventListener('error',e=>{
  if(e.message)errors.push([e.message,e.lineno,e.filename,e.error?.stack].join(' '));
});
window.addEventListener('unhandledrejection',e=>errors.push(e.reason?.stack||String(e.reason)));
window.fetch=async()=>{throw new Error('test offline')};
window.calls=[];
window.taskList=[];
window.mockLight={hardware:68,software:82,available:true};
const testModes=[1280,1600,1920,2560,3840].flatMap(w=>(w===3840?[17,30,60]:[60]).map(hz=>({width:w,height:w*9/16,hz})));
let testPreview=null;
const demoReceipt={matched:true,managed:true,scope:'user',version:'1.0',installedAt:1797085500,time:1797085500,operation:'install'};
const demoStore=[
 {name:'Notepad++',id:'Notepad++.Notepad++',version:'8.9',installed:true,available:'9.0'},
 {name:'Obsidian',id:'Obsidian.Obsidian',version:'1.0',installed:true,history:demoReceipt},
 {name:'Blender',id:'BlenderFoundation.Blender',version:'4.5',installed:true,history:{...demoReceipt,managed:false,version:'4.5',operation:'upgrade'}},
 {name:'Visual Studio Code',id:'Microsoft.VisualStudioCode',version:'1.95',installed:true,history:{...demoReceipt,matched:false}},
];
window.mockRpc=async (action,data={})=>{
  calls.push([action,data]);
  switch(action){
    case 'config':return {preview:true,windowed:true,edges:false,layers:true,library:'nearlyMacfile'};
    case 'windows':return JSON.parse(JSON.stringify(taskList));
    case 'brightness.get':case 'brightness.set':
      if(!mockLight.available)throw Error('硬件不可用');
      if(action==='brightness.set')mockLight.hardware=data.level;
      return {level:mockLight.hardware,devices:2};
    case 'dim.get':case 'dim.set':
      if(action==='dim.set')mockLight.software=data.level;
      return {level:mockLight.software};
    case 'display.list':case 'display.preview':case 'display.revert':{
      if(action==='display.list'&&mockLight.modes)await mockLight.modes;
      if(action==='display.preview')testPreview={id:'mock-display',seconds:15,token:123};
      if(action==='display.revert')testPreview=null;
      return {pending:testPreview,displays:[{primary:true,id:'mock-display',name:'4K 显示器',current:testModes[testPreview?6:4],modes:testModes}]};
    }
    case 'apps':case 'mac.discover':case 'finder.volumes':case 'network.wifi':case 'network.radios':return [];
    case 'mac.list':return [{id:'0'.repeat(64),name:'Hello Mac',file:'Hello.dmg',version:'1.0',size:52300000,minOS:'11.0',architectures:['x86_64','arm64'],bundleId:'local.demo.hello',targets:[],dependencies:['/System/Library/Frameworks/Foundation.framework/Foundation']}];
    case 'mac.runtime':return {available:true,version:'0.2.0'};
    case 'mac.selfcheck':return {isolated:true,verified:true,completed:4,ms:190,exitCode:'0x00000000'};
    case 'mac.trial':return {result:'failed',diagnostic:'<script>test</script>',ms:67,exitCode:'0x00000001'};
    case 'store.status':return {version:'v1.30.320'};
    case 'store.list':return demoStore.slice();
    case 'store.history':return demoStore.filter(v=>v.history).map(({id,name,history})=>({...history,id,name,source:'winget',publisher:'演示发布者',hash:'c'.repeat(64),installer:'msi'}));
    case 'store.task':return null;
    case 'store.detail':{
      const item=demoStore.find(i=>i.id===data.id);
      return {...item,installedVersion:item.version,blocked:'当前版本已安装'};
    }
    case 'tray':return [{id:'test-tray',native:true,name:'托盘测试',appId:'app-tray-test'}];
    case 'tray.activate':return true;
    case 'status':return {user:'nearlyMac',online:false,build:22621,os:'Windows 11',battery:84};
    case 'volume':return {level:74,mute:false};
    case 'account':return {user:'nearlyMac',folders:[]};
    case 'finder.list':return {name:'桌面',path:'desktop',entries:[],drives:[],free:1234567890};
    case 'activity.sample':return {processes:[],system:{cpu:5}};
    case 'preferences':return {};
    case 'toggleWindow':case 'focus':case 'windowMotion':return true;
    default:throwIfBad(action);return {};
  }
};
function throwIfBad(name){
  if(/^(?:[a-z]+\.)?(?:delete|shutdown|install|quit|clear|remove|send|transfer|save|launch)$/.test(name))
    throw new Error('unexpected write '+name);
}
