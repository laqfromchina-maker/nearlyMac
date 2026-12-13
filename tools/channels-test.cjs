'use strict';
// Entirely synthetic data. No WebView, external resources, drive enumeration,
// actual media playback, real user files or device access.
const assert=require('node:assert/strict');
global.window={};
global.esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
const f=require('../ui/channels.js');
const apps=window.channelApps;
assert.deepEqual(Object.keys(apps),['news','podcasts','stocks','tv','dvd']);
const all=new Set();
for(const entry of Object.values(apps)){
  assert.ok(entry.name&&entry.width>500&&entry.height>300&&entry.keywords);
  assert.equal(typeof entry.mount,'function');
  for(let i=0;i<2;i++){
    const svg=entry.icon(),own=new Set();
    assert.match(svg,/^<svg/);assert.doesNotMatch(svg,/NaN|undefined|<script|<image/);
    for(const [,key] of svg.matchAll(/id="([^"]+)"/g)){
      assert.ok(!all.has(key));own.add(key);all.add(key);
    }
    for(const [,key] of svg.matchAll(/url\(#([^)]+)\)/g))assert.ok(own.has(key));
  }
}
assert.equal(f.address('/post','https://sample.invalid/a'),'https://sample.invalid/post');
for(const invalid of ['javascript:alert(1)','data:text/html,test','file:///c:/x','//test.invalid/a','https://user:pass@sample.invalid','blob:data','https:\\test.invalid','https://site.invalid/\nfoo'])assert.equal(f.address(invalid),'');
assert.equal(f.decode(Buffer.from('\ufeff測試','utf16le')),'測試');
assert.equal(f.unescapeText('caff&egrave; &amp; &#x4e2d;&#25991; &#128640; &copy;'),'caffè & 中文 🚀 ©');
assert.equal(f.unescapeText('&#x110000; &#xD800;'),'� �');
const rss='<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>测试 &amp; test</title><link>https://sample.invalid/</link>'+
  '<item><title>标题 &#x1F680;</title><description><![CDATA[<p>A&nbsp;&amp; B</p><img src="https://invalid.invalid/pixel">]]></description>'+
  '<link>/x</link><enclosure type="audio/mpeg" url="https://sample.invalid/song.mp3?a=1&amp;b=2"/><itunes:duration>01:40</itunes:duration></item>'+
  '<item><title>另一个标题</title><description>&amp;lt;img src=x onerror=alert()&amp;gt;</description><link>javascript:alert(1)</link></item></channel></rss>';
const items=f.parseFeed(rss);
assert.equal(items.length,2);
assert.equal(items[0].source,'测试 & test');assert.equal(items[0].title,'标题 🚀');
assert.equal(items[0].audio,'https://sample.invalid/song.mp3?a=1&b=2');
assert.equal(items[0].url,'https://sample.invalid/x');
assert.equal(items[0].duration,'01:40');
assert.doesNotMatch(items[0].body,/img|pixel/);assert.equal(items[1].url,'');
const atom='<feed xmlns="http://www.w3.org/2005/Atom" xml:base="https://sample.invalid/items/"><title>你好</title><entry><id>urn:abc</id><title>Résumé</title>'+
  '<link rel="alternate" href="12"/><link rel="enclosure" href="12.mp3"/><summary>שלום</summary></entry></feed>';
const [atomRow]=f.parseFeed(atom);
assert.equal(atomRow.url,'https://sample.invalid/items/12');
assert.equal(atomRow.audio,'https://sample.invalid/items/12.mp3');
assert.equal(atomRow.body,'שלום');
assert.equal(f.parseFeed(atom.replace('שלום','甲<em>乙</em>丙'))[0].body,'甲乙丙');
assert.equal(f.textOnly('a &lt; 2, b &gt; 3'),'a < 2, b > 3');
const opml='<opml><body><outline><outline text="作者" xmlUrl="https://sample.invalid/feed.xml" htmlUrl="https://sample.invalid/"/>'+
  '<outline title="拒绝" xmlUrl="file:///C:/test"/></outline></body></opml>';
const [sub]=f.parseFeed(opml);assert.equal(f.parseFeed(opml).length,1);assert.equal(sub.kind,'subscription');assert.equal(sub.title,'作者');
for(const bad of ['<!DOCTYPE a [<!ENTITY x SYSTEM "file:///test">]><rss>&x;</rss>','<rss><abc></rss>','<rss><channel/></rss>','<rss>'.repeat(41),'<rss bad=1>','<rss>'])assert.throws(()=>f.parseFeed(bad));
assert.equal(f.amount('1,223.50'),1223.5);
for(const value of ['1,23','NaN','0x17','','Infinity'])assert.equal(f.amount(value),null);
assert.equal(f.marketDay('2024年2月29日'),'2024-02-29');assert.equal(f.marketDay('20230229'),'');
const market='日期,代码,开盘价,最高价,最低价,收盘价,成交量\r\n2024/01/01,CODE,10,14,9,13,"1,250"\r\n20240102,CODE,13,16,12,15,2300\r\n20240231,ERR,200,300,1,100,0';
const {groups,skipped}=f.parsePrices(market);
const data=[...groups.get('CODE').values()];
assert.equal(data.length,2);assert.equal(data[0].v,1250);assert.equal(skipped,1);
for(const candle of [true,false]){
  const svg=f.chartSVG(data,candle);assert.match(svg,/<svg /);assert.doesNotMatch(svg,/NaN|Infinity|undefined/);
}
const close=f.parsePrices('Date,Close\n2024-01-03,7.5\n2024-01-03,7.7','test').groups.get('TEST').get('2024-01-03');
assert.equal(close.c,7.7);assert.equal(close.o,null);assert.doesNotMatch(f.chartSVG([close],false),/NaN|Infinity/);
assert.throws(()=>f.parsePrices('Code,Close\nABC,23'));
assert.throws(()=>f.parsePrices('Date,Price\n2024-02-01,"NaN'));
assert.equal(f.episodeName('旅行记 第2季 第7集 海边.mkv').season,2);
assert.equal(f.episodeName('Season.S02E12.mp4').episode,12);
assert.equal(f.episodeName('film.webm').series,'');
const caps=f.subtitles('1\r\n00:01:05,100 --> 00:01:08,994\r\n<b>字幕</b>\r\n\r\n2\r\n00:03:00,000 --> 00:02:00,000\r\ninvalid');
assert.deepEqual(caps,[{start:65.1,end:68.994,text:'字幕'}]);
assert.equal(f.subtitles('WEBVTT\n\n00:15.800 --> 00:19.900 position:10%\nJ’aime').length,1);
assert.throws(()=>f.subtitles('WEBVTT\n\nbad'));

const stores=new Map(),settings=new Map(),calls=[],opened=[],blobs=new Set();
global.save=(key,value)=>{settings.set(key,structuredClone(value));return true;};
global.read=(key,fallback)=>settings.has(key)?structuredClone(settings.get(key)):fallback;
global.indexedDB={open(name){
  if(!stores.has(name))stores.set(name,new Map());
  const rows=stores.get(name);
  const object={getAll:()=>({result:[...rows.values()]}),put:row=>rows.set(row.id,row),delete:key=>rows.delete(key)};
  const req={result:{
    close(){},
    transaction(){const tx={objectStore:()=>object};queueMicrotask(()=>tx.oncomplete());return tx;},
  }};queueMicrotask(()=>req.onsuccess());return req;
}};
if(!global.crypto)global.crypto=require('node:crypto').webcrypto;
global.traffic=global.icon=()=>'<svg/>';
global.openApp=(...args)=>opened.push(args);
global.rpc=async name=>{calls.push(name);return [{kind:'光盘驱动器',path:'M:\\'},{kind:'固定磁盘',path:'C:\\'}];};
URL.createObjectURL=file=>{const url='blob:mock/'+file.name;blobs.add(url);return url;};
URL.revokeObjectURL=url=>blobs.delete(url);
class Fake{
  constructor(){this.nodes=new Map();this.value='';this.dataset={};this.currentTime=0;this.paused=true;this.duration=240;}
  addEventListener(type,fn){this['on'+type]=fn;}
  replaceChildren(owner){this.owner=owner;}
  querySelector(key){if(!this.nodes.has(key))this.nodes.set(key,new Fake());return this.nodes.get(key);}
  setAttribute(name,value){this[name]=value;}
  removeAttribute(name){delete this[name];}
  canPlayType(){return '';}
  play(){this.paused=false;this.onloadedmetadata?.();return Promise.resolve();}
  pause(){this.paused=true;}
  load(){this.currentTime=0;}
  click(){}
}
global.document={createElement:()=>new Fake()};
const wait=()=>new Promise(resolve=>setImmediate(resolve));
function file(name,text='audio bytes'){return {name,lastModified:100,size:text.length,arrayBuffer:async()=>Buffer.from(text)};}
async function mount(name){
  const root=new Fake();
  apps[name].mount(root);
  await wait();
  root.q=k=>root.owner.querySelector(k);
  root.send=(cn,data={})=>root.owner.onclick({target:{closest:()=>({dataset:{cn,...data}})}});
  root.files=async(key,...files)=>{const input=root.q(key);input.files=files;await input.onchange();};
  return root;
}
async function test(){
  const news=await mount('news');
  await news.files('.cn-feeds',file('feed.xml',rss));
  assert.equal(stores.get('nearlyMac.channels.news').size,2);
  assert.equal(opened.length,0);
  await news.send('star');await news.send('later');await news.send('web');
  assert.deepEqual(opened,[['safari','https://sample.invalid/x']]);
  assert.equal(read('news.stars').length,1);assert.equal(read('news.queue').length,1);
  await news.send('select',{i:1});await news.send('web');
  assert.doesNotMatch(news.q('article').innerHTML,/<img|<script/);
  assert.equal(opened.length,1);
  const pod=await mount('podcasts');
  await pod.files('.cn-feeds',file('show.xml',rss));
  await pod.send('attach');await pod.files('.cn-audio',file('sample.mp3'));
  await pod.send('later');await pod.send('play');await pod.send('speed');
  const media=pod.q('audio');assert.equal(media.playbackRate,1.25);
  media.currentTime=70;media.ontimeupdate();await pod.send('back');assert.equal(media.currentTime,55);
  pod.ondispose();assert.equal(blobs.size,0);
  const reopened=await mount('podcasts');await reopened.send('saved');await reopened.send('play');
  assert.equal(reopened.q('audio').currentTime,55);
  const stocks=await mount('stocks');
  await stocks.files('.cn-csv',file('prices.csv',market));
  stocks.q('.cn-qty').value='15';stocks.q('.cn-cost').value='10';
  await stocks.send('position');
  assert.equal(stores.get('nearlyMac.channels.stocks').get('CODE').qty,15);
  const video=await mount('tv');
  await video.files('.cn-files',file('Series.S01E01.mp4'),file('Series.S01E02.webm'));
  await video.send('series');await video.send('open',{i:0});await video.send('next');
  assert.match(video.q('.cn-film h2').textContent,/E02/);
  video.q('video').currentTime=99;await video.send('history');
  assert.match(video.q('.cn-gallery').innerHTML,/E02/);
  const dvd=await mount('dvd');
  assert.deepEqual(calls,['utilities.disks']);
  assert.match(dvd.q('.cn-results').innerHTML,/M:/);
  assert.doesNotMatch(dvd.q('.cn-results').innerHTML,/C:/);
  await dvd.send('finder',{i:0});
  assert.deepEqual(opened.at(-1),['finder','M:\\']);
  for(const root of [news,reopened,stocks,video,dvd])root.ondispose();
  assert.equal(blobs.size,0);
  console.log('Channels: RSS, Atom, OPML, safety, offline media, queue, plots, holdings, subtitles, TV, drive mocks and icons passed.');
}
global.toast=()=>{};
test().catch(error=>{console.error(error);process.exitCode=1;});
