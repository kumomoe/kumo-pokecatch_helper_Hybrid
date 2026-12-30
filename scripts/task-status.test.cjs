// 只加载插件脚本，用模拟状态复现总览误报、团战接续与旧版设置兼容。
'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const dir=path.resolve(__dirname,'../蛛-pokecatch助手缝合版');
const read=name=>fs.readFileSync(path.join(dir,name),'utf8').replace(/\r\n/g,'\n');
function section(name,start,end){
  const s=read(name),a=s.indexOf(start),b=s.indexOf(end,a+1);
  assert.ok(a>=0&&b>a,name+' '+start);
  return s.slice(a,b);
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(saved={}){
  const listeners=[],storage=new Map();
  const local={
    async get(keys){
      const names=keys==null?Object.keys(saved):[keys].flat();
      return Object.fromEntries(names.filter(key=>key in saved).map(key=>[key,saved[key]]));
    },
    async set(items){
      Object.assign(saved,items);
      const change=Object.fromEntries(Object.entries(items).map(([key,newValue])=>[key,{newValue}]));
      for(const listen of listeners)listen(change,'local');
    },
    async remove(items){
      const change={};
      for(const key of [items].flat()){delete saved[key];change[key]={};}
      for(const listen of listeners)listen(change,'local');
    }
  };
  const c={console,Date,Intl,CustomEvent,document:Object.assign(new EventTarget(),{querySelector:()=>null}),
    setInterval(){},clearInterval(){},setTimeout,clearTimeout,addEventListener(){},
    localStorage:{getItem:key=>storage.get(key),setItem:(key,v)=>storage.set(key,v),removeItem:key=>storage.delete(key)},
    MegaSources:{raids:[],mega:{geodes:{KEYS:[]}}},chrome:{runtime:{getManifest:()=>({version:'101.0.0.6'})},
      storage:{local,onChanged:{addListener:fn=>listeners.push(fn)}}}};
  c.window=c;c.sessionStorage=c.localStorage;
  vm.createContext(c);
  c.load=name=>vm.runInContext(read(name),c,{filename:name});
  c.load('rules.js');
  return c;
}
function megaFixture(){
  const c=fixture(),road={on:true,waiting:true,running:false};
  Object.assign(c,{SpiderTaskHooks:{road:{state:()=>road}},read:()=>null,environment:()=>({}),bundleSeen:()=>'',gameLoaded:()=>false,gate:()=>false,
    R:{},message:'已停止',job:null,turns:0,queueTimer:null,queueTargets:[],spotCycle:null,autoEatBerry:false,stones:[]});
  c.load('task-queue.js');
  vm.runInContext(section('farm.js','function status(includeOverview=false)','function clearJob()'),c);
  vm.runInContext(section('panel.js','let state, megaRevision','let fingerprint=')+
    'globalThis.updatePanel=value=>{state=value;'+section('panel.js',"byId('stop').hidden=",'predictPanel.update(state);')+'};',c);
  const stop={hidden:false};
  c.byId=()=>stop;
  vm.runInContext(section('shell.js','const task = key =>','const tiles =')+'globalThis.showMega=TASKS.find(x=>x[0]==="mega")[1];',c);
  return {c,road,stop};
}
test('路闪待命的“抓完接着刷”不再导致 Mega 石停止按钮和总览绿点误亮',()=>{
  const {c,stop}=megaFixture(),side=c.SpiderTasks.side(['mega']);
  assert.match(side,/抓完接着刷/);
  for(const note of [side,'轮到时接着做','排着队','']){
    const result=c.status();
    assert.equal(result.queue.queued,false);
    assert.equal(result.side,'');
    c.updatePanel({...result,side:note});
    assert.equal(stop.hidden,true);
    assert.equal(c.showMega(),false);
    stop.hidden=false; // 其他 UI 改变按钮可见性时，总览仍不能误报。
    assert.equal(c.showMega(),false);
  }
});
test('独立刷一颗、队列和地点循环能显示，停止后移除',()=>{
  const {c,stop}=megaFixture();
  for(const [job,timer,spot] of [[{key:'test'},null,null],[null,0,null],[null,12,{}]]){
    Object.assign(c,{job,queueTimer:timer,spotCycle:spot});
    c.updatePanel(c.status());assert.equal(c.showMega(),true);assert.equal(stop.hidden,false);
    Object.assign(c,{job:null,queueTimer:null,spotCycle:null});
    c.updatePanel(c.status());assert.equal(c.showMega(),false);assert.equal(stop.hidden,true);
  }
});
test('真正排队中的 Mega 石可以取消，取消后不再是待执行任务',()=>{
  const {c,road,stop}=megaFixture();
  Object.assign(road,{waiting:false,running:true,urgent:true});
  c.SpiderTasks.join('mega');
  c.updatePanel(c.status());assert.equal(c.status().queue.queued,true);
  assert.equal(c.showMega(),false);assert.equal(stop.hidden,false);
  c.SpiderTasks.halted(['mega']);c.updatePanel(c.status());
  assert.equal(c.status().queue.queued,false);assert.equal(stop.hidden,true);
  assert.equal(road.running,true);
});
test('只保留一个超级团体战开关，两个旧开关都开时才沿用离线授权',()=>{
  const c=fixture(),rule=c.MegaStoneRules.titanAway,html=read('panel.html');
  assert.equal((html.match(/id="titan-away-on"/g)||[]).length,1);
  assert.doesNotMatch(html,/id="titan-(?:normal|away)-pick"/);
  assert.match(html,/id="raid-away-pick"/);
  for(const normal of [false,true])for(const shiny of [false,true]){
    const migrated=rule.read({spiderTitanNormalAway:{on:normal},spiderTitanAway:{on:shiny}});
    assert.equal(migrated.on,normal&&shiny);
    assert.equal(migrated.mixed,normal!==shiny);
  }
  assert.equal(rule.read({spiderTitanAway:{on:true}}).on,false);
  assert.equal(rule.read({spiderTitanAway:{on:true,both:true},spiderTitanNormalAway:{on:false}}).on,true);
});
test('超级团体战普通和异色共用开关，失败记录互不干扰，精英与每日团闪独立',async()=>{
  const c=fixture(),requests=[];
  const titan={id:73831,foe:73831,name:'原始固拉多',running:true,tier:7};
  const raid={id:4,reg:'kanto',name:'每日团闪',running:true};
  Object.assign(c,{SpiderMain:async()=>({titan,raid}),SpiderOffline:{busy:()=>false,handle:async req=>{requests.push(req.options);return {leaving:true}}}});
  vm.runInContext(read('boss-tasks.js').replace('  let awayBusy = false;', '  globalThis.tryAway=goAway; globalThis.readBoss=read;let awayBusy = false;'),c);
  await settle();await c.readBoss();
  await c.tryAway('titan');assert.equal(requests.length,0);
  const change=items=>c.chrome.storage.local.set(items).then(settle);
  await change({spiderTitanAway:{on:true,both:true,at:Date.now()-100}});
  await c.tryAway('titan');
  assert.equal(requests[0].owner,'titanNormal');assert.equal(requests[0].shiny,false);
  await change({'spiderOfflineLast:titanNormal':{zoneId:73831,at:Date.now(),caught:false}});
  for(const tier of [7,1,2,3,4,5]){titan.tier=tier;await c.tryAway('titan');}
  await c.tryAway('raid');assert.equal(requests.length,1);
  titan.tier=6;await c.tryAway('titan');
  assert.equal(requests[1].owner,'titan');assert.equal(requests[1].shiny,true);
  await change({spiderTitanAway:{on:false,both:true},spiderRaidAway:{on:true}});
  for(const tier of [7,6]){titan.tier=tier;await c.tryAway('titan');}
  await c.tryAway('raid');assert.equal(requests.length,3);assert.equal(requests[2].owner,'raid');
});
test('旧版设置导出只保留一份，导入后离线抓仍要手动开启',async()=>{
  const c=fixture({spiderTitanNormalAway:{on:true},spiderTitanAway:{on:true}});
  c.load('settings-file.js');
  const ops=c.SpiderSettingsFile,send=async()=>({});
  const {data}=await ops.build(send);
  assert.equal(data.set.spiderTitanAway.on,true);assert.equal(data.set.spiderTitanNormalAway,undefined);
  for(const saved of [data.set,{spiderTitanNormalAway:{on:true}},{spiderTitanAway:{on:true}}]){
    const file=ops.read(JSON.stringify({...data,set:saved}));
    const result=await ops.apply(send,file,['总览任务']);
    assert.ok(result.rested.includes('超级团体战离线抓'));
    assert.equal((await c.chrome.storage.local.get('spiderTitanAway')).spiderTitanAway.on,false);
  }
});
test('关闭超级团战离线抓会取消正在准备的两种捕捉，不会干扰扫荡或每日团闪',async()=>{
  for (const owner of ['titan','titanNormal','raid','']) {
    const c=fixture({spiderTitanAway:{both:true,on:true}});
    c.SpiderSave={read:()=>({trainer:{id:7,since:1}})};
    let finish;
    c.MegaMineRequest=()=>new Promise(resolve=>{finish=resolve});
    c.load('offline-legend.js');
    const offline=c.SpiderOffline;await offline.ready;
    const starting=offline.handle({type:'mega-offline-start',options:{zoneId:73831,foe:73831,owner}});
    await c.chrome.storage.local.set({spiderTitanAway:{both:true,on:false}});
    finish({offline:{here:false,error:'目标区域未就绪'}});
    const result=await starting;
    assert.equal(result.error,owner.startsWith('titan')?'离线抓已停止':'目标区域未就绪');
  }
});
test('停止后才返回的旧 Mega 石状态不能重新点亮总览',async()=>{
  const c=fixture();let finish;
  c.busy=false;c.filter='all';c.render=()=>{};c.send=()=>new Promise(resolve=>{finish=resolve});
  vm.runInContext(section('panel.js','let state, megaRevision','let fingerprint=')+
    'async function pollOnce(){'+section('panel.js','const requestedOverview=', '// 没能开始的原因')+
    'globalThis.pollOnce=pollOnce;globalThis.mark=sync;',c);
  c.mark({job:'x'});
  const pending=c.pollOnce();c.mark({job:'',queue:{running:false}});finish({job:'x'});await pending;
  assert.equal(c.SpiderMegaRunning(),false);
});

test('战斗任务一次只给当前目标配队，读取团体战旧队时遵循游戏上阵限制',async()=>{
  const c=fixture();
  const prior=['a','b','c','d','e','f'];
  const received=[];
  Object.assign(c,{
    options:{taskRaidId:71501},save:{eventTeams:{'zone:71501':prior,'zone:71502':['other']}},
    seenUids:new Set(['a','b','c','d','e','other']),
    game:{eliteTeam:uids=>{received.push([...uids]);return uids.slice(0,3)}}
  });
  vm.runInContext(section('mine-engine.js','const taskRaidId=options?.taskRaidId;','return {mons,bonus,rosterId,choices,lent,')+
    'globalThis.selected=currentTeam;',c);
  assert.deepEqual(received,[['a','b','c','d','e']]);
  assert.deepEqual(c.selected,['a','b','c']);
  assert.deepEqual(prior,['a','b','c','d','e','f']);
  const calls=[];
  Object.assign(c,{
    SpiderElitePanel:{},simulating:false,rosterBusy:false,autoGoRunning:false,raising:false,
    catalog:{megaZoneBosses:[{key:'71501:71501'}]},strategy:'stable',
    readBox:async (scope,lend,target)=>{calls.push(target.mode);return {currentTeam:c.selected,rosterId:'active',choices:prior.map(key=>({key})),mons:prior.map((uid,i)=>({id:i+1}))}},
    runTeam:async()=>({value:{team:[{id:4,boxIndex:0}]},indices:[3]}),
    request:async (op,args)=>{calls.push([op,args.mons.length]);return {winRate:args.mons.length===1?.9:.3}},
    askTrue:async (box,target,[team])=>{calls.push(['实打',target.zoneId,target.tier,team.length]);return {runs:400,win:team.length===1?380:100}},
    lendTargetOf:()=>null,send:async(op,{options:o})=>{calls.push([op,o.zoneId,o.slots[0].index]);return {applied:true}},
    pendingApply:null,applyBtn:{},boss:{},tier:{},megaBoss:{},megaTier:{},updateChromaTier(){},updateLeagueTier(){},updateSweepStartLabel(){}
  });
  vm.runInContext(section('elite-panel.js','const taskSlots=found=>','// 扫荡中也能改'),c);
  const result=await c.SpiderElitePanel.teamForTask({mode:'mega_raid',zoneId:71501,foe:71501,tier:1});
  assert.equal(result.applied,true);assert.equal(c.simulating,false);
  assert.deepEqual(calls,['mega_raid',['measure',1],['measure',3],['实打',71501,1,1],['实打',71501,1,3],['mega-elite-apply',71501,3]]);
  assert.equal(result.win,.95);
  assert.ok((await c.SpiderElitePanel.teamForTask({mode:'legend_elite'})).error);
  assert.equal(calls.length,6);
});
