// 本地运行 node --test scripts/regression.cjs。无需登录、无需游戏存档。
'use strict';
const fs = require('node:fs'), vm = require('node:vm'), path = require('node:path');
const {test} = require('node:test'), assert = require('node:assert/strict');
const dir = path.resolve(__dirname,'../蛛-pokecatch助手缝合版');
const read = name=>fs.readFileSync(path.join(dir,name),'utf8').replace(/\r\n/g,'\n');
function section(file,start,end) {
  const text=read(file), a=text.indexOf(start), b=text.indexOf(end,a+1);
  assert.ok(a>=0 && b>a,file+' '+start);
  return text.slice(a,b);
}
function env(saved={}) {
  const localStorage = new Map();
  const c={console,Date,CustomEvent,addEventListener(){},document:Object.assign(new EventTarget(),{querySelector:()=>null}),setInterval:()=>{},setTimeout:fn=>queueMicrotask(fn),clearTimeout(){},
    chrome:{storage:{local:{get:async()=>saved,set:async values=>Object.assign(saved,values)},onChanged:{addListener(){}}}},
    localStorage:{setItem:(k,v)=>localStorage.set(k,v),getItem:k=>localStorage.get(k),removeItem:k=>localStorage.delete(k)}};
  c.window=c;
  return vm.createContext(c);
}
test('7 点清已损失、已花费和重挂次数，保留挂单和预付',()=>{
  const c=env();vm.runInContext(read('trade-auto-model.js'),c);
  const m=c.SpiderTradeAutoModel, seven=Date.parse('2026-12-29T07:00:00+08:00');
  const own=m.openDay({lost:10,list:{spent:20,orders:{active:{paid:3}},posting:{paid:4}}},seven-1);
  own.used.pair=2;
  assert.equal(own.lost,10);
  m.openDay(own,seven);
  assert.equal(own.lost,0);assert.equal(own.list.spent,0);assert.equal(own.used.pair,undefined);
  assert.equal(m.roomOf(own.list,100),93);
  own.lost=8;m.openDay(own,seven+5000);assert.equal(own.lost,8);
  m.openDay(own,seven+86400000*4);assert.equal(own.lost,0);
});
test('矿道各档线程数与沙盒一致，单核至少一个',()=>{
  for(const cores of [1,2,4,8,16,32]){
    const c=env();Object.assign(c,{screen:{width:1920,height:1080},navigator:{hardwareConcurrency:cores},matchMedia:()=>({matches:false})});
    vm.runInContext(read('mine-cores.js'),c);
    vm.runInContext(section('ug-sandbox.js','function targetWorkerCount','// broken'),c);
    for(const pct of [0,25,50,75,100]){
      const n=c.SpiderMineCores.threads(pct);assert.equal(n,c.targetWorkerCount(pct));
      assert.ok(n>0 && (cores===1||n<cores));if(pct===100)assert.equal(n,Math.max(1,cores-1));
    }
  }
});
test('快速垫步在距目标 32 场时接管，暂停后仍可恢复',()=>{
  const c=env();Object.assign(c,{SpiderRoadEnabled:()=>true,PCTLive:{now:{wildN:100}},PCTPlan:{list:[{k:132,choice:{}}],hasPicks:()=>false,settings:{far:'none'},wishes:[]}});
  vm.runInContext(read('road-shiny/tracking/auto.js'),c);
  const h=c.SpiderTaskHooks.road;c.PCTAuto.auto=true;h.arm();assert.equal(h.state().ready,false);
  c.PCTPlan.settings.far='farm';assert.equal(h.state().ready,true);assert.equal(h.state().running,false);
  h.start();assert.equal(h.state().running,true);c.PCTPlan.list=[];assert.equal(h.state().running,false);
});
test('垫步时轮着抓的，远处不占战斗位；正在垫步、快到了才锁住抓完',()=>{
  const c=env();Object.assign(c,{SpiderRoadEnabled:()=>true,PCTLive:{now:{wildN:100}},PCTPlan:{list:[{k:400,choice:{by:'turn'}}],hasPicks:()=>false,settings:{far:'farm'},wishes:[]}});
  vm.runInContext(read('road-shiny/tracking/auto.js'),c);
  const h=c.SpiderTaskHooks.road;c.PCTAuto.auto=true;
  assert.equal(h.state().running,false);assert.equal(h.state().waiting,true);assert.equal(h.state().ready,false);
  c.PCTLive.now.wildN=390;assert.equal(h.state().running,true);assert.equal(h.state().urgent,true);
  c.PCTPlan.list=[{k:900,choice:{by:'turn'}},{k:1200,choice:{by:'wish'}}];assert.equal(h.state().ready,true);assert.equal(h.state().urgent,false);
});
test('队伍同家族有第二只异色才优先，没替身按默认等级排序',()=>{
  const c=env();Object.assign(c,{keptOf:({s})=>new Set(s.team),busyReason:()=>'',zh:(_,name)=>name});
  c.SpiderTrainHeld=new Set();vm.runInContext(section('road-shiny/tracking/road-live.js','const gradeOf =','/* 队伍自动练级'),c);
  const mon=(uid,id,shiny,rank=0)=>({uid,id,shiny,rank,level:60});
  const s={team:['A'],mons:[mon('A',1,true,5),mon('B',1,false),mon('C',2,true,2),mon('D',3,true)]};
  const g={pension:()=>({mons:[]}),rankOf:m=>m.rank,regOf:()=>1,sideOf:x=>x,candyFamily:x=>x,ownedMons:()=>s.mons,capped:m=>m.level===100,onSide:()=>true,DEX:{1:{name:'甲'},2:{name:'乙'},3:{name:'丙'}},pensionHasDitto:()=>false,penOpen:()=>4};
  const run=()=>c.penTrain({g,s,ns:{FORMS:{}}},{wide:true}).next.enter;
  assert.equal(run(),'C');s.mons.push(mon('E',1,true));assert.equal(run(),'E');assert.deepEqual(s.team,['A']);
});
function trainWorld(){
  const c=env();Object.assign(c,{keptOf:({s})=>new Set([...s.team,...Object.values(s.eventTeams||{}).flat()]),busyReason:()=>'',zh:(_,name)=>name,SpiderTrainHeld:new Set()});
  vm.runInContext(section('road-shiny/tracking/road-live.js','const gradeOf =','/* 队伍自动练级'),c);
  const mon=(uid,id,more={})=>({uid,id,shiny:false,rank:0,level:60,...more}),pen={mons:[],eggs:[]},s={team:[],mons:[],eventTeams:{}};
  const kind=id=>id>=49300&&id<49400||id===493?'arceus':'';
  const back=uid=>{const i=pen.mons.findIndex(x=>x.mon.uid===uid);if(i>=0)s.mons.push(pen.mons.splice(i,1)[0].mon);};
  const put=uid=>{const i=s.mons.findIndex(x=>x.uid===uid),[one]=s.mons.splice(i,1);const same=kind(one.id)&&pen.mons.find(x=>kind(x.mon.id)===kind(one.id));if(same)back(same.mon.uid);pen.mons.push({mon:one});return {};};
  const g={pension:()=>pen,rankOf:m=>m.rank,regOf:()=>1,sideOf:x=>x,candyFamily:id=>id===598?597:id,ownedMons:()=>[...s.mons,...pen.mons.map(x=>x.mon)],capped:m=>m.level>=100,onSide:()=>true,
    DEX:new Proxy({},{get:(_,id)=>({name:'#'+String(id)})}),pensionHasDitto:()=>false,penOpen:()=>2,toPension:put,swapPension:(uid,out)=>{back(out);return put(uid);}};
  const run=(picks=[],more=false)=>c.penTrain({g,s,ns:{FORMS:{single:kind}}},{wide:true,more,picks,apply:true}),inside=()=>pen.mons.map(x=>x.mon.uid).sort().join();
  return {s,pen,mon,run,inside};
}
test('阿尔宙斯这类一次只能放一个形态，不来回换；练满了才换下一个',()=>{
  const {s,pen,mon,run,inside}=trainWorld();
  s.mons.push(mon('a0',493),mon('a1',49301),mon('a2',49302),mon('b',25));
  for(let i=0;i<6;i++)run();
  const first=inside();assert.equal(pen.mons.length,2);assert.ok(first.includes('b'));
  for(let i=0;i<6;i++)assert.equal(run().next,undefined);
  assert.equal(inside(),first);
  pen.mons.find(x=>x.mon.uid.startsWith('a')).mon.level=100;run();const second=inside();assert.notEqual(second,first);
  for(let i=0;i<6;i++)run();assert.equal(inside(),second);
});
test('自选只放选中的那一只：家人不进来，辅助位不动，在队伍里就等着，练满了默认停下',()=>{
  const {s,pen,mon,run,inside}=trainWorld();
  s.mons.push(mon('n',597),mon('S',598,{shiny:true}),mon('other',25));pen.mons.push({mon:mon('mew',151),sup:1},{mon:mon('aud',531,{shiny:true}),sup:1});
  s.team=['n'];const wait=run(['n']);assert.equal(wait.next,undefined);assert.match(wait.stuck[0],/出战队伍/);assert.equal(inside(),'aud,mew');
  s.team=[];assert.equal(run(['n']).next.enter,'n');
  for(let i=0;i<5;i++)assert.equal(run(['n']).next,undefined);
  assert.equal(inside(),'aud,mew,n');
  pen.mons.find(x=>x.mon.uid==='n').mon.level=100;
  const done=run(['n']);assert.equal(done.next,undefined);assert.equal(done.left,0);assert.equal(inside(),'aud,mew,n');
  assert.ok(run(['n'],true).next);assert.ok(inside().includes('mew')&&inside().includes('aud'));
});
test('蛋屋托管：先放百变怪，满了就等，孵好自己开；空愿望单停在会闪的那颗前',async()=>{
  const settings={account:'A',on:true,speed:true,speedKeep:0};
  for(const locked of [false,true]){
    const c=env({spiderEggKeepV1:settings});c.SpiderWish={KEYS:{egg:'wish'},clean:()=>[],TIER_RANK:{},match:()=>false};
    // 普通百变怪放它自己的位置，随时能拿；异色的放辅助位，4 小时内动不了
    const ditto={uid:'d',id:132,key:locked?'eggs':'',shiny:locked,ditto:true,name:'百变怪',rank:0,left:locked?3600000:0}, parent={uid:'p',shiny:true,lays:true,name:'亲代',monName:'亲代',id:1,egg:1};
    // 辅助位由玩家自己放：异色的那只一开始就在那里
    const state={busy:false,server:false,account:'A',slots:2,eggSlots:2,aideSlots:2,left:60000,each:60000,sd:1,sdBest:1,twin:0,mons:[],aides:locked?[ditto]:[],layer:null,eggs:[],base:{plain:.002,parent:.0625},rates:{plain:.002,parent:.0625,berry:2},speed:[{key:'a',minutes:1,have:50}],first:0,bx:0,berries:8};
    c.document.addEventListener('spider-road-request',e=>{
      const q=JSON.parse(e.detail);let data=[];
      if(q.cmd==='aide-kinds')data={eggs:{v:[1.03,1.3]}};
      if(q.cmd==='egg-state')data={...state,room:state.mons.length<2,full:state.eggs.length>=2,ditto:!!state.layer||state.aides.includes(ditto),dittos:state.aides.includes(ditto)?[]:[ditto],pool:locked?[ditto]:[],parents:[{...parent,inPen:state.mons.includes(parent)}],next:Array.from({length:q.count},(_,i)=>({k:i+state.first,roll:i+state.first===3?.01:.9,turn:0}))};
      if(q.cmd==='egg-do'){
        data={ok:true};
        if(q.act==='lay')state.layer=ditto;
        if(q.act==='put')state.mons.push(parent);
        if(q.act==='take'){state.mons=state.mons.filter(x=>x.uid!==q.uid);state.aides=state.aides.filter(x=>x.uid!==q.uid);if(state.layer?.uid===q.uid)state.layer=null;}
        if(q.act==='speed'){state.eggs.push({uid:'e'+state.first++});data={ok:true,fed:1,laid:true,minutes:1};}
        if(q.act==='hatch')state.eggs=state.eggs.filter(x=>x.uid!==q.uid);
      }
      c.document.dispatchEvent(new CustomEvent('spider-road-result',{detail:JSON.stringify({ok:true,rid:q.rid,data})}));
    });
    vm.runInContext(read('egg-keeper.js'),c);await new Promise(resolve=>setImmediate(resolve));
    const k=c.SpiderEggKeeper;await k.tick();assert.equal(state.first,2);assert.deepEqual(locked?state.aides:[state.layer],[ditto]);assert.equal(state.eggs.length,2);
    state.eggs.forEach(x=>x.ready=true);for(let i=0;i<6;i++)await k.tick();
    // 第 4 颗能闪：普通百变怪直接拿下来，异色的在辅助位上就把会下蛋的请出来
    assert.equal(state.first,3);assert.match(k.note,/愿望单/);
    assert.equal(state.aides.length,locked?1:0);assert.equal(state.layer,null);assert.equal(state.mons.length,locked?0:1);
    assert.equal(k.timeline(state,{speed:true,speedKeep:0},1,0).at[0],0);
    assert.equal(k.timeline(state,{speed:false,speedKeep:0},1,0).at[0],60000);
  }
});
test('糖果工厂借用自动替换，跨刷新恢复，保留原来开启的设置',()=>{
  const c=env();c.__SPIDER_ROAD_NS__={};
  vm.runInContext(read('daily-main.js'),c);
  const game={S:{trainer:{id:'a',since:1},autoSwitch:false},save(){}};
  c.SpiderFactorySwitch(game,true);assert.equal(game.S.autoSwitch,true);
  vm.runInContext(read('daily-main.js'),c);c.SpiderFactorySwitch(game,false);assert.equal(game.S.autoSwitch,false);
  game.S.autoSwitch=true;c.SpiderFactorySwitch(game,true);c.SpiderFactorySwitch(game,false);assert.equal(game.S.autoSwitch,true);
});
test('8 个传说团战目标独立显示，未轮到的首领不能进入',()=>{
  const c=env();
  const items=JSON.parse(read('elite-engine/data/reachability_battles.json')).mega_zone_fights;
  c.catalog={legendBosses:[],megaZoneBosses:items.map(x=>({key:x.zone_id+':'+x.foe_id,name:x.desc}))};
  c.cleared={normalState:Object.fromEntries(items.map(x=>[x.zone_id,'locked'])),openElite:{}};
  c.cleared.normalState[73831]='open';c.sweepCatchNormal={checked:true};c.bossShinyCaught=()=>false;
  vm.runInContext(section('elite-panel.js','function getSweepLegendEntries','function getSweepLeagueEntries'),c);
  const targets=c.getSweepLegendEntries();assert.equal(targets.length,8);assert.equal(targets[0].zid,'73831');assert.equal(targets.filter(x=>x.isOpen).length,1);
  const adv={};
  c.NS={Screens:{adventure:{}},Game:{S:{adv}},LegendZones:{get:id=>({id,mega:true}),chromaStage:()=>2},MegaRaid:{open:id=>id===73831,capDone:()=>false,boss:()=>73831,nextStep:()=>7}};
  c.eliteLentGone=()=>false;
  c.SpiderGo={zone(ns,id,tier){adv.zone={id,elite:tier,mcap:tier===7,chroma:tier===6?2:0}}};
  vm.runInContext(section('mine-engine.js','function eliteStartBattle','function ensureCaptureBerry'),c);
  assert.ok(c.eliteStartBattle({mode:'legend_normal',zoneId:73821}).error);
  assert.ok(c.eliteStartBattle({mode:'legend_normal',zoneId:73831}).started);
  assert.equal(adv.zone.mcap,true);
  c.NS.MegaRaid.nextStep=()=>6;
  assert.ok(c.eliteStartBattle({mode:'legend_elite',zoneId:73831,tier:6,allowCatch:true}).started);
  assert.equal(adv.zone.chroma,2);
});
test('先开糖果，工厂打着时把方块两场打完；每场都等原生动画播完，糖果再继续第二轮',async()=>{
  const c=env(); c.sessionStorage=c.localStorage;
  c.SpiderSave={read:()=>({trainer:{id:1,since:1},adv:{}})};
  c.SpiderDailyRaid={state:()=>({ready:false}), refresh:async()=>{}};
  c.SpiderSimTeam=async()=>{};
  let bloc=0, playing=0, factory=0, active=false, actions=[];
  c.document.addEventListener('spider-daily-request',e=>{
    const {id,op}=JSON.parse(e.detail);
    const reply={id,ok:true};
    if(op==='state')reply.state={ready:true,owner:true,free:!active,
      candy:{why:active?'running':factory===2?'played':'',runs:factory,perDay:2},
      bloc:{why:bloc===2?'played':'',runs:bloc,perDay:2,playing:playing-->0}};
    if(op==='bloc'){actions.push(playing>0?'overlap':'bloc');playing=5;bloc++;}
    if(op==='candy'){actions.push('candy');active=true;factory++;}
    c.document.dispatchEvent(new CustomEvent('spider-daily-result',{detail:JSON.stringify(reply)}));
  });
  vm.runInContext(read('task-queue.js').replace('  let sweepState =','  globalThis.test={readDaily, dailyStep, mineWait, step, enable(){dailyAuto=true;}};\n  let sweepState ='),c);
  await new Promise(resolve=>setImmediate(resolve));
  c.test.enable();await c.test.readDaily();await c.SpiderTaskHooks.daily.quick();
  assert.deepEqual(actions,[]);
  await c.test.dailyStep();assert.deepEqual(actions,['candy']);
  await c.SpiderTaskHooks.daily.quick();
  assert.deepEqual(actions,['candy','bloc','bloc']);active=false;
  await c.test.readDaily();await c.test.dailyStep();
  assert.deepEqual(actions,['candy','bloc','bloc','candy']);
  active=false;await c.test.readDaily();
  assert.equal(c.SpiderTaskHooks.daily.state().done,true);
  c.SpiderTaskHooks.titan={state:()=>({running:true})};assert.match(c.test.mineWait(),/传说/);
  c.SpiderTaskHooks.titan={state:()=>({done:true})};assert.equal(c.test.mineWait(),'');
});
test('原生方块按钮仅在动画空闲时点击，菜单没打开先正常打开',()=>{
  const c=env(),base={today:()=>({}),why:()=>'',picked:()=>[],runsToday:()=>0,perDay:()=>2};
  let playing=false, clicked=0, opened=false;
  c.__SPIDER_ROAD_NS__={Game:{S:{mons:[]}},BlocBoss:base,CandyRun:{...base,run:()=>null,best:()=>0},App:{current:'raid'},Screens:{bloc:{playing:()=>playing},raid:{page:()=>opened?'bloc':'home',open(){opened=true}}}};
  c.document.querySelector=s=>s.includes('data-bb-go')?{getClientRects:()=>[1],click(){clicked++;playing=true}}:null;
  vm.runInContext(read('daily-main.js').replace('  function act(op, late)', '  window.act=act;function act(op, late)'),c);
  assert.equal(c.act('bloc').busy,true);assert.equal(clicked,0);
  assert.equal(c.act('bloc').ok,true);assert.equal(c.act('bloc').busy,true);assert.equal(clicked,1);
});
test('只确认单按钮的结果弹窗，更新要先安全保存且有频率限制',async()=>{
  const c=env();let modal, clicked=0, risk=false,saves=0,clock=1000000;
  Object.assign(c,{navigator:{onLine:true},sessionStorage:c.localStorage,Date:{now:()=>clock},SpiderMain:async op=>op==='net-state'?{ready:true,owner:true,risky:risk}:{ok:!!++saves}});
  c.document.querySelector=()=>modal;
  const setModal=(name,cls,label)=>{
    const btn={textContent:label,getClientRects:()=>[1],matches:s=>s===cls,isConnected:true,click:()=>clicked++};
    modal={querySelector:s=>s.startsWith('.modal-actions')?btn:null,matches:s=>s.split(',').includes(name),closest:()=>true};
  };
  vm.runInContext(read('keep-alive.js').replace('  void chrome.storage.local.get(KEY)', '  window.checkDialog=checkDialog;window.setDialogSettings=on=>{set.results=set.update=on};void chrome.storage.local.get(KEY)'),c);
  await new Promise(resolve=>setImmediate(resolve));
  const tick=async()=>{await c.checkDialog();clock+=1300;await c.checkDialog()};
  c.setDialogSettings(false);
  setModal('.up-modal','.primary','重新加载');await tick();assert.equal(clicked,0);
  c.setDialogSettings(true);
  setModal('.ot-dlg','.gold','确认交易');await tick();assert.equal(clicked,0);
  setModal('.oc-modal','.gold','太棒了！');await tick();assert.equal(clicked,1);
  risk=true;setModal('.up-modal','.primary','重新加载');await tick();assert.equal(clicked,1);
  risk=false;await tick();assert.equal(clicked,2);assert.ok(saves);
  setModal('.up-modal','.primary','重新加载');await tick();assert.equal(clicked,2);
});

test('好友门槛和队伍胜率都满足才借，离开前验证助战已存好',async()=>{
  const c=env();
  const own={box:{choices:[{key:'p'}]},indices:[0],value:{team:[{boxIndex:0}]},winRate:0.5};
  const box={mons:[{}, {lent:true}],choices:[{key:'p'},{key:'q'}],lent:{count:1}};
  let winRate=0.4;
  Object.assign(c,{lendSelect:{value:'70'},pctFmt:new Intl.NumberFormat('zh-CN',{style:'percent'}),readBox:async()=>box,
    runTeam:async()=>({indices:[0,1],value:{team:[{boxIndex:1}]},winRate,box})});
  vm.runInContext(section('elite-panel.js','async function considerLent','form.onsubmit='),c);
  const aim={mode:'mega_raid',zoneId:73831};
  assert.equal((await c.considerLent(own,{},aim)).winRate,.5);
  winRate=.85;assert.equal((await c.considerLent(own,{},aim)).winRate,.85);
  c.lendSelect.value='0';assert.equal((await c.considerLent(own,{},aim)).winRate,.5);
});
test('一键日常离线归来只接续同账号的待办，补算中不视作完成',async()=>{
  const c=env();c.sessionStorage=c.localStorage;
  const account='100:25';
  c.sessionStorage.setItem('spiderDailyPending',JSON.stringify({account,at:Date.now()}));
  c.SpiderSave={read:()=>({trainer:{id:25,since:100},adv:{}})};
  c.SpiderDailyRaid={state:()=>({ready:false}),refresh:async()=>{}};
  let ready=false;
  c.document.addEventListener('spider-daily-request',e=>{
    const {id}=JSON.parse(e.detail);
    const state={owner:true,ready,free:true,candy:{why:ready?'':'day',runs:1,perDay:2},bloc:{why:'played'}};
    c.document.dispatchEvent(new CustomEvent('spider-daily-result',{detail:JSON.stringify({id,state})}));
  });
  vm.runInContext(read('task-queue.js').replace('  let sweepState =','  globalThis.resume={readDaily,on:()=>dailyAuto};\n  let sweepState ='),c);
  await new Promise(resolve=>setImmediate(resolve));await c.resume.readDaily();
  assert.equal(c.SpiderTaskHooks.daily.state().done,false);assert.equal(c.resume.on(),false);
  ready=true;await c.resume.readDaily();assert.equal(c.resume.on(),true);
  assert.equal(c.SpiderTaskHooks.daily.state().ready,true);
});
test('每个功能的日志只有自己的记录和存档；以前的记录按内容归好；一个页面没回应不耽误别的',async()=>{
  const c=env();Object.assign(c,{setTimeout:()=>0,innerWidth:1000,innerHeight:800,devicePixelRatio:1,location:{origin:'file://test'},navigator:{onLine:true},performance:{timeOrigin:0},SpiderSave:{read:()=>({money:900,wildN:42,pension:{mons:[]},trainer:{id:'a',since:1}})},SpiderTaskHooks:{trade:{name:'自动重挂',state:()=>({on:true,note:'等着'})}}});
  c.document.querySelectorAll||=()=>[];c.document.documentElement||={lang:'zh'};
  c.chrome.runtime={id:'x',getManifest:()=>({version:'1'})};
  // 上一版存下的：只分了大类
  const {get}=c.chrome.storage.local;c.chrome.storage.local.get=async key=>key==='spiderActivityLogV1'?{spiderActivityLogV1:{log:{home:[{at:1,text:'垫球：锁住了最快的盖欧卡'},{at:2,text:'断线重连'}],egg:[{at:3,text:'自动练级 换上小火龙'}],mine:'坏的'},errors:[]}}:get(key);
  vm.runInContext(read('log-map.js'),c);vm.runInContext(read('activity-log.js'),c);await new Promise(resolve=>setImmediate(resolve));
  c.SpiderLog.note('trade','撤回一笔');c.SpiderLog.note('tradeList','清单');c.SpiderLog.note('home','战斗任务：给糖果工厂配队');c.SpiderLog.note('egg','孵蛋托管 蛋下好了');
  const tools={ask:async request=>{if(request.type==='mega-road-read')throw Error('没打开');return {data:1};},farm:()=>({})};
  const names=async key=>(await c.SpiderLog.exportLog(key,tools)).records.map(x=>x.text);
  assert.deepEqual([...await names('trade')],['撤回一笔']);assert.deepEqual([...await names('tradeList')],['清单']);assert.deepEqual([...await names('pen')],['孵蛋托管 蛋下好了']);
  assert.deepEqual([...await names('pad')],['垫球：锁住了最快的盖欧卡']);assert.equal((await names('keep'))[0],'断线重连');assert.deepEqual([...await names('penTrain')],['自动练级 换上小火龙']);
  const road=await c.SpiderLog.exportLog('road',tools);assert.equal(road.save.money,undefined);assert.equal(road.save.wildN,42);assert.equal(road.now['road-read'].error,'没打开');assert.equal(road.records.length,0);
  const trade=await c.SpiderLog.exportLog('trade',tools);assert.equal(trade.save.money,900);assert.equal(trade.now['任务 trade'].on,true);
  assert.ok(!('save' in await c.SpiderLog.exportLog('trade',tools,true)));
  const all=await c.SpiderLog.exportLog('common',tools,true);assert.equal(all.save.money,900);assert.match(all.running['自动重挂'],/开着：等着/);
});


test('矿道切换昼夜时只收尾已经派发的请求，不再发送旧一轮剩余项',async()=>{
  const c=env();vm.runInContext(section('mine-engine.js','async function ugRunPool','function ugThrees'),c);
  const calls=[], error=new Error('beyond');let settled=false;
  await assert.rejects(c.ugRunPool([0,1,2,3],async i=>{
    calls.push(i);if(i===0)throw error;
    await new Promise(resolve=>setImmediate(resolve));settled=true;
  },{},2),/beyond/);
  assert.deepEqual(calls,[0,1]);assert.equal(settled,true);
});
test('不同算法档位不能沿用另一档的矿道模拟结果',()=>{
  const c=env();Object.assign(c,{NS:{Game:{S:{}}},trainerKey:()=>1,ugLootPool:()=>[],ugMegaOpen:()=>true,ugDepthCapOf:()=>0});
  vm.runInContext(section('mine-engine.js','let ugExact =','// ---- 派出时临时禁招'),c);
  const memo=level=>c.ugExactMemo({U:{n:0}},{},level);
  memo(2).set('1|b',4);assert.equal(memo(2).get('1|b'),4);assert.equal(memo(0).size,0);
});
test('临时轮转时，日常先于远处垫步，临近闪点再交给路闪',()=>{
  const c=env();Object.assign(c,{config:{on:false},together:['loop','road','daily'],rush:'',once:null,padding:()=>false,lentRaid:()=>false,stateOf:()=>({urgent:false})});
  vm.runInContext(section('task-queue.js','const active = () =>','// 单独开着的'),c);
  assert.deepEqual([...vm.runInContext('active()',c)],['daily','loop','road']);
  c.stateOf=()=>({urgent:true});c.rush='daily';
  assert.deepEqual([...vm.runInContext('active()',c)],['road','daily','loop']);
});
test('上个游戏日的单次日常不自动消耗今天的次数',async()=>{
  const c=env();c.sessionStorage=c.localStorage;
  c.sessionStorage.setItem('spiderDailyPending',JSON.stringify({account:'1:a',day:'第一天',at:Date.now()-1000}));
  c.SpiderSave={read:()=>({trainer:{id:'a',since:1},adv:{}})};
  c.document.addEventListener('spider-daily-request',e=>{
    const {id}=JSON.parse(e.detail);
    c.document.dispatchEvent(new CustomEvent('spider-daily-result',{detail:JSON.stringify({id,state:{owner:true,ready:true,day:'第二天',candy:{},bloc:{}}})}));
  });
  vm.runInContext(read('task-queue.js').replace('  let sweepState =','  globalThis.resume={readDaily,on:()=>dailyAuto};\n  let sweepState ='),c);
  await new Promise(resolve=>setImmediate(resolve));await c.resume.readDaily();
  assert.equal(c.resume.on(),false);
});

test('普通蛋只补尚能到达的家族位置，分支重复和异色不占用普通缺口',()=>{
  const c=env();
  vm.runInContext(section('road-shiny/tracking/road-live.js','function openFamilySlots','function eggState('),c);
  const family={172:[172,25,26],133:[133,134,135,136,196,197,470,471,700],710:[710,711],71001:[71001,71101],351:[351],35101:[35101]};
  const root=id=>Number(Object.keys(family).find(k=>family[k].includes(id)));
  const children={172:[25],25:[26],133:family[133].slice(1),710:[711],71001:[71101]};
  const forms={LIST:[{base:351,weather:['sun']}],isMega:()=>false,hatchForm:id=>id===351?35101:id};
  const g={famPlaces:id=>family[root(id)],famRoot:root,familyKids:id=>children[id]||[],famPool:()=>[172,133,134,134,711,71001,351].map(id=>({id})).concat([{id:26,shiny:true},{id:71101,lent:true}])};
  c.roadName=(_,id)=>String(id);
  const counts=eggs=>Array.from(c.familyParents({g,ns:{FORMS:forms}},[172,133,710,71001,351].map(id=>({id})),eggs),r=>r.fill.need);
  assert.deepEqual(counts([]),[2,7,1,1,1]);
  assert.deepEqual(counts([{id:172,here:true},{id:172,here:true},{id:710,shiny:true,here:true},{id:351,here:true}]),[0,7,1,1,0]);
});
test('普通蛋补家族默认关闭，开启时先安排闪光愿望，扣除已规划的普通蛋后改换亲代',()=>{
  const c=env();vm.runInContext(read('wishlist.js'),c);vm.runInContext(read('egg-keeper.js'),c);
  const make=(id,shiny,held,need)=>({id,mon:id,name:'蛋'+id,uid:'p'+id,monName:'亲代'+id,shiny,fam:id,fill:{need,hatch:id,name:'蛋'+id,family:id,held}});
  const state={berries:0,bx:0,room:true,eggs:[],rates:{plain:.001,parent:.0625,berry:2},mons:[],
    parents:[make(4,true,0,5),make(172,false,1,2),make(133,false,1,8)],next:[.02,.7,.7,.7].map((roll,k)=>({roll,k,turn:.1}))};
  const decide=(fill,wishes=[{t:'fam',fam:4}])=>c.SpiderEggKeeper.decide(state,wishes,{feed:false,keep:0,fill},[]);
  assert.deepEqual(Array.from(decide(false),x=>x.id||0),[4,0,0,0]);
  const result=decide(true);
  assert.deepEqual(Array.from(result,x=>x.id),[4,172,172,133]);assert.equal(result[1].remaining,2);assert.equal(result[2].remaining,1);
  assert.ok(result.slice(1).every(x=>x.ordinary&&!x.feed));assert.ok(decide(true,[])[0].hold);
});

function wildBerryTask(guest=false) {
  const calls=[],c=env();
  Object.assign(c,{autoEatBerry:true,berryAt:0,berryRules:{least:{'nanab-berry':7}},berryState:null,
    job:{key:'swampertite',queued:true},message:'',lastStage:'',D:{placeName:x=>x,chapters:[{i:0}]},
    accountOf:()=> 'test',predictState:()=>({state:'on'}),isInterleaveGuest:()=>guest,
    wait:()=>{},liveWildRoute:()=>({chapter:0}),blockingBattle:()=>false,finishGuest:()=>false,
    followBattle:()=>{calls.push('stay');return false},retryChapter:()=>calls.push('restart'),
    ready:{eat:['nanab-berry'],again:300000},current:{act:'restart',leave:true,empty:true,ch:0,route:1,k:1022},
    askPredict(save,cmd,args){
      calls.push(cmd);
      if(cmd==='berries')return c.ready;
      if(cmd==='eat'){assert.equal(args.account,'test');assert.equal(args.least,7);return {ate:!c.failed};}
      if(cmd==='plan')return c.current;
    }});
  vm.runInContext(section('farm.js','function eatBerries(save)','function finishGuest(save)'),c);
  return {c,calls,tick:()=>c.wildJob({adv:{}},{ready:true})};
}
test('野外 Mega 空图先选果，计算中不重开，生效后按新预测走到目标',()=>{
  const {c,calls,tick}=wildBerryTask();
  const ready=c.ready;c.ready={busy:true};tick();assert.deepEqual(calls,['berries']);
  c.ready=ready;tick();assert.deepEqual(calls,['berries','berries','eat']);
  c.current={act:'stay',route:1,ch:0,next:{fights:11}};tick();
  assert.deepEqual(calls,['berries','berries','eat','plan','stay']);
  assert.match(c.message,/11 场/);
});
test('多颗树果逐颗核对，吃完仍无目标才持续重开，失败后不重复扣库存',()=>{
  const {c,calls,tick}=wildBerryTask();
  c.ready.eat.push('enigma-berry');tick();
  c.ready={eat:['nanab-berry'],again:10000};c.failed=true;tick();
  assert.deepEqual(calls,['berries','eat','berries','eat']);
  tick();tick();assert.deepEqual(calls.slice(4),['plan','restart','plan','restart']);
});
test('关闭吃果、没有可用树果或穿插任务已结束时不消费',()=>{
  const {c,calls,tick}=wildBerryTask();
  c.autoEatBerry=false;tick();assert.deepEqual(calls,['plan','restart']);
  c.autoEatBerry=true;c.ready.eat=[];tick();assert.deepEqual(calls.slice(2),['berries','plan','restart']);
  const guest=wildBerryTask(true);guest.c.finishGuest=()=>true;guest.tick();assert.deepEqual(guest.calls,['plan']);
  guest.c.finishGuest=()=>false;guest.tick();assert.deepEqual(guest.calls.slice(1),['plan','berries','eat']);
});
test('自动吃果再次检查存档、保留数和生效结果',()=>{
  const c=env();c.busyReason=()=>'';vm.runInContext(section('predict-core.js','function eat(c, {key, account, least})','/* ---------- 任务道具'),c);
  let n=8,effect=null;const key='nanab-berry',account=JSON.stringify([1,2]),args={key,account,least:7};
  const game={s:{trainer:{id:1,since:2}},g:{itemCount:()=>n,useBuffBerry(){n--;return {until:90}},buff:()=>effect,save(){}},ns:{CONFIG:{BUFF_BERRIES:{[key]:{family:'rare'}}}}};
  assert.equal(c.eat(game,{...args,account:'different'}).ate,false);
  assert.equal(c.eat(game,{...args,least:8}).ate,false);assert.equal(n,8);
  assert.equal(c.eat(game,args).ate,false);assert.equal(n,7);
  n=8;effect={key,until:90};assert.equal(c.eat(game,args).ate,true);assert.equal(n,7);
});
test('定点循环的获得列表：地下回来的、孵的、换的都不算，只算野外抓的；道具都有中文名',()=>{
  const c=env();c.pcShinySpecies=[['133','伊布']];c.loopRun={};
  vm.runInContext('let read_;'+section('farm.js','const ROTOM_FORMS=[','function loopStatus(){')+';globalThis.loot={begin:captureLoopLootBase,list:computeLoopLoot,names:LOOP_ITEM_ZH}',c);
  const now=Date.now(),mon=(uid,more={})=>({uid,id:133,level:30,caughtAt:now-9e8,...more});
  const save={adv:{},money:1000,mons:[mon('a')],items:{'rare-candy':5},under:{slots:[{id:'x'},{id:'y'}]}};
  c.loot.begin(save);
  save.items={'rare-candy':6,'metal-coat':1};save.money=1100;c.loot.list(save);
  // 第一队回来：精灵、道具和钱一起进来
  save.under.slots=[{id:'y'}];save.mons.push(mon('back1'),mon('back2'));save.items={'rare-candy':46,'metal-coat':1,'starf-berry':9};save.money=900000;c.loot.list(save);
  save.mons.push(mon('wild',{caughtAt:Date.now()+5}),mon('egg',{caughtAt:Date.now()+5,egg:true}),mon('npc',{caughtAt:Date.now()+5,how:'npc'}));save.items['starf-berry']=10;save.money+=50;
  const got=c.loot.list(save);
  assert.equal(got.mons.length,1);assert.equal(got.mons[0].name,'伊布');assert.equal(got.money,150);
  assert.equal(got.items.map(x=>x.name+x.count).sort().join(),['神奇糖果1','金属膜1','星桃果1'].sort().join());
  assert.ok(Object.values(c.loot.names).every(name=>/[\u4e00-\u9fff]/.test(name)));
});
test('第 6 阶异色首领按多 15% 属性算，其他阶和别的模式不动；狂怒上限只在游戏还是 8 时改',()=>{
  const src=read('elite-site.js'),from=src.indexOf('  function chromaBoss('),to=src.indexOf('  function pickRunTarget(');
  assert.ok(from>0&&to>from);
  const c={pickRunTarget:options=>({mode:options.mode,modeCtx:{title:'x',battles:[{elite:options.tier,enemies:[{id:1}]}]}})};vm.createContext(c);
  vm.runInContext(src.slice(from,to)+';globalThis.pick=resolveRunTarget',c);
  const gameData={config:{ELITE:{CHROMA:{STAT:.15}}}},foe=(options,data=gameData)=>c.pick(options,{gameData:data}).modeCtx.battles[0].enemies[0].shiny_bonus;
  assert.equal(foe({mode:'legend_elite',tier:6}),.15);assert.equal(foe({mode:'mega_raid',tier:6}),.15);
  for(const options of [{mode:'legend_elite',tier:5},{mode:'league_elite',tier:5},{mode:'candy'}])assert.equal(foe(options),undefined);
  assert.equal(foe({mode:'legend_elite',tier:6},{config:{}}),undefined);
  const line=src.match(/for\(const rule of \[raw\.config\?\.LEGEND_ZONE[^\n]+/)[0],fix=zone=>{const raw={config:{LEGEND_ZONE:zone}};vm.runInNewContext(line,{raw});return zone.RAGE;};
  assert.equal(fix({RAGE:8,RAGE_TEAM:true}),7);assert.equal(fix({RAGE:8}),8);assert.equal(fix({RAGE:10,RAGE_TEAM:true}),10);
});
test('扫荡不再排除糖果工厂里的精灵，挖矿中的照旧排除',()=>{
  const src=read('mine-engine.js'),from=src.indexOf('  function sweepUnavailable('),to=src.indexOf('  // 好友助战能用在传说首领',from),c={};vm.createContext(c);
  vm.runInContext(src.slice(from,to)+';globalThis.make=sweepUnavailable',c);
  const game={S:{under:{slots:[{mons:[{uid:'挖矿'}]}]},candy:{run:{mons:[{src:'工厂'}]}}},can:(mon,kind)=>mon.uid==='不能'?'不行':null};
  const out=c.make(game,{mode:'legend_elite',zoneId:1});
  assert.equal(out({uid:'工厂'}),false);assert.equal(out({uid:'挖矿'}),true);assert.equal(out({uid:'不能'}),true);assert.equal(out({}),true);
});
test('「未收集」把进化后才有的也算进去，按那几种的地区和稀有度筛',()=>{
  const c={};c.window=c.globalThis=c;vm.createContext(c);vm.runInContext(read('wishlist.js'),c);
  const {match}=c.SpiderWish,egg={id:133,fam:133,collected:true,reg:'kanto',tier:'uncommon',types:['normal'],grow:[{id:134,reg:'kanto',tier:'rare',types:['water']},{id:197,reg:'johto',tier:'rare',types:['dark']}]};
  const want=more=>({t:'rule',need:'dex',reg:'',tier:'',type:'',...more});
  assert.ok(match(want({}),egg));assert.ok(match(want({reg:'johto'}),egg));assert.ok(match(want({type:'water'}),egg));
  assert.ok(!match(want({reg:'kanto',type:'dark'}),egg));assert.ok(!match(want({tier:'uncommon'}),egg));
  assert.ok(!match(want({}),{...egg,grow:[]}));assert.ok(match(want({}),{...egg,collected:false,grow:[]}));
  assert.ok(!match(want({}),{id:1,fam:1,collected:true}));
});
test('孵蛋：同一家还缺几种进化就能同时等几颗，先轮别的家族',()=>{
  const c={chrome:{storage:{local:{get:async()=>({}),set:async()=>{}},onChanged:{addListener(){}}}},document:{hidden:true,addEventListener(){}},setInterval(){},setTimeout,Date,Math};
  c.window=c.globalThis=c;vm.createContext(c);vm.runInContext(read('wishlist.js')+';'+read('egg-keeper.js'),c);
  const parent=(id,more)=>({id,fam:id,name:'蛋'+id,monName:'亲'+id,uid:'u'+id,shiny:true,collected:true,more,reg:'kanto',tier:'rare',types:[],grow:Array.from({length:more},(_,i)=>({id:id*10+i,name:'进化'+i,reg:'kanto',tier:'rare',types:[]}))});
  const state={mons:[],eggs:[],parents:[parent(133,3),parent(236,1)],berries:0,bx:0,room:true,left:0,each:1,rates:{plain:.01,parent:.5,berry:2},next:Array.from({length:7},(_,k)=>({k,roll:.2,turn:0}))};
  const wish=[{t:'rule',need:'dex',reg:'',tier:'',type:''}],ids=c.SpiderEggKeeper.decide(state,wish,{feed:false,keep:0},[]).map(row=>row.id);
  assert.deepEqual(ids.slice(0,5),[133,236,133,133,undefined]);
  const fam=c.SpiderEggKeeper.decide(state,[{t:'fam',id:133,fam:133,name:'x'}],{feed:false,keep:0},[]).map(row=>row.id);
  assert.equal(fam.filter(id=>id===133).length,1);
});
test('队伍练级不来回换：自选的在队里就不动；练满了默认停下，选了练别的才轮到别的',()=>{
  const src=read('road-shiny/tracking/road-live.js'),from=src.indexOf('  const trainKey ='),mid=src.indexOf('  function trainLocks('),at=src.indexOf('  function teamTrain('),to=src.indexOf('\n  function trainBox(');
  assert.ok(from>0&&mid>from&&at>mid&&to>at);
  const c={window:{},busyReason:()=>'',gradeOf:()=>1,zh:(_,x)=>x,assert};vm.createContext(c);vm.runInContext(src.slice(from,mid)+src.slice(at,to)+'\n;globalThis.train=teamTrain',c);
  const setup=(king=40)=>{
    const mon=(uid,fam,level)=>({uid,id:fam,level,reg:'k'}),mons=[mon('king',9,king),...['a','b','c','d','e'].map((uid,i)=>mon(uid,i+1,50+i)),mon('kin1',9,29),mon('kin2',9,29)];
    const s={mons,team:['king','a','b','c','d','e'],teamSets:{list:[],on:null},road:null};
    const g={capped:m=>m.level>=100,can:()=>null,holdsOne:()=>false,rankOf:()=>0,sideOf:()=>'',regOf:()=>'',candyFamily:id=>id,DITTO:132,onSide:()=>true,save(){},buddyMon:()=>null,setBuddy(){},ownedMons:()=>mons,getMon:uid=>mons.find(m=>m.uid===uid),DEX:Object.fromEntries(Array.from({length:10},(_,i)=>[i,{name:'x',stats:{hp:50}}]))};
    return {g,s,a:{chapter:1},ns:{CONFIG:{TEAM_SIZE:6}},account:'me'};
  };
  const spin=(ctx,seats,more=false)=>{let run=null,moves=0,late=0;for(let i=0;i<40;i++){const r=c.train(ctx,{seats,more,picks:['king'],buddy:false,run,apply:true});run=r.run;if(r.done){moves++;if(i>20)late++;}}return {moves,late,team:ctx.s.team};};
  for(const seats of [1,2,5])assert.deepEqual(JSON.parse(JSON.stringify(spin(setup(),seats))),{moves:0,late:0,team:['king','a','b','c','d','e']});
  // 队里全满级，只有名单外的还能练：默认停下，选了「练别的」才上场
  const full=()=>{const ctx=setup(100);for(const m of ctx.s.mons)if(!m.uid.startsWith('kin'))m.level=100;return ctx;};
  assert.equal(spin(full(),2).moves,0);
  const later=spin(full(),2,true);assert.equal(later.late,0);assert.ok(later.team.includes('kin1')||later.team.includes('kin2'));
});
test('实打复核：神兽没倒就离开算输，倒了没抓到算赢；场外被请出来不算数',()=>{
  const src=read('elite-engine/battle-sim.js');
  const play=(events,zone=true)=>{
    const S={mons:[],eventTeams:{},adv:{nodes:[{}],node:0,zone:zone?{id:1}:null}};let i=0;
    const ns={CONFIG:{SAVE_KEY:'k'},Game:{S,load(){},healTeam(){},activeTeam:()=>['u'],sandbox:(_,f)=>f()},LegendZones:{get:()=>({})},Adventure:{ensure:()=>S.adv,startZone:()=>{S.adv.zone=zone?{id:1}:null;return true;},tick:()=>events[Math.min(i++,events.length-1)]}};
    const m={exports:{bootGame:()=>({ns,env:{store:new Map()}})}};new Function('module','MessageChannel',src)(m,class{port1={};port2={postMessage(){}}});
    m.exports.boot({src:'',save:'{}'});return m.exports.run({target:{zoneId:1,tier:5},team:[{uid:'u'}],runs:1,ms:1000});
  };
  return Promise.all([[[{type:'fled',enemy:{hp:5}}]],[[{type:'victory'}]],[[{type:'fled',enemy:{hp:0}}]],[[{type:'defeat'}]]].map(list=>play(list))).then(async rows=>{
    assert.deepEqual(rows.map(row=>[row.runs,row.win]),[[1,0],[1,1],[1,1],[1,0]]);
    assert.equal((await play([[]],false)).blocked,true);
  });
});
test('规则变动的红字各写各页，战斗规则有对照值；换了插件版本要重新校验',()=>{
  const html=read('panel.html'),src=read('panel.js'),rules=read('battle-rules.js');
  for(const [rule,page] of [['mega','mega-module'],['casino','casino-module'],['battle','elite-module']]){
    const start=html.indexOf('<section id="'+page+'"'),next=html.indexOf('<section id="',start+10),at=html.indexOf('data-rule="'+rule+'"');
    assert.ok(at>start&&at<next+4000&&at-start<500,rule);
  }
  assert.ok(!html.includes('build-warning'));assert.match(src,/verifiedBuild\.plugin===pluginVersion/);
  const known=JSON.parse(rules.match(/const KNOWN = (\{[^}]*\});/)[1]);
  assert.ok(Object.keys(known).length>=9&&Object.values(known).every(Boolean));
});
// 地下通道的计算线程悄悄没了（浏览器不会通知）：不能干等，也不能因此换成最慢的算法
function minePool(dies){
  let listen=null,made=0;
  const lost=new Set(),seen=[];
  // 时间走快一百倍，等几十秒的地方不用真等
  const fast=(fn,ms,...rest)=>setTimeout(fn,(ms||0)/100,...rest);
  class FakeWorker{
    constructor(){this.no=made++;}
    terminate(){lost.add(this.no);}
    postMessage({id,type,list}){
      seen.push([this.no,type]);
      if(lost.has(this.no)||dies(this.no,type,seen)){lost.add(this.no);return;}
      const data=type==='check'?2:type==='sims'?list.map(one=>({id:one.id,ok:true,floors:9})):type==='search'?{states:[]}:{ok:true};
      setTimeout(()=>{if(!lost.has(this.no))this.onmessage({data:{id,ok:true,data}});},1);
    }
  }
  const box={navigator:{hardwareConcurrency:8},Worker:FakeWorker,Blob:class{},URL:{createObjectURL:()=>'blob:x',revokeObjectURL(){}},MessageChannel:undefined,setTimeout:fast,clearTimeout,Date,Math,Map,Set,Promise,JSON,console,performance};
  box.window=box.globalThis=box;box.addEventListener=(name,fn)=>{if(name==='message')listen=fn;};
  vm.createContext(box);vm.runInContext(read('ug-sandbox.js'),box);
  let serial=0;const waits=new Map(),sims=new Map();
  const port={postMessage(msg){if(msg.type==='sims')for(const one of msg.list)sims.get(one.id)?.(one);else waits.get(msg.id)?.(msg);}};
  listen({data:{type:'spider-ug-sandbox:connect'},ports:[port]});
  const ask=msg=>new Promise(resolve=>{const id='q'+(++serial);waits.set(id,resolve);port.onmessage({data:{...msg,id}});});
  const fights=n=>Promise.all(Array.from({length:n},(_,i)=>new Promise(resolve=>{sims.set('s'+i,resolve);})).concat((port.onmessage({data:{type:'sims',list:Array.from({length:n},(_,i)=>({id:'s'+i,seed:i,themeKey:'a',start:1,sky:'day'}))}}),[])));
  return {ask,fights,seen,start:async()=>{const boot=await ask({type:'boot',src:'x',bundle:'b',corePct:50});assert.equal(boot.data.workers,4);return ask({type:'sync',saveJson:'{}',lent:[]});}};
}
test('地下通道：自检的线程没了就换一个检，不降到最慢的算法',async()=>{
  const pool=minePool((no,type)=>no===0&&type==='check'),ready=await pool.start();
  assert.equal(ready.ok,true);assert.equal(ready.data.level,2);
});
test('地下通道：模拟和排先后的线程没了，换线程接着算，下次计算前补齐',async()=>{
  const pool=minePool((no,type)=>no===1&&type==='sims'||no===0&&type==='search');
  await pool.start();
  const list=await pool.fights(200);
  assert.equal(list.length,200);assert.ok(list.every(one=>one.ok));
  const found=await Promise.all([1,2,3].map(n=>pool.ask({type:'search',kit:'k',input:{},how:{n}})));
  assert.ok(found.every(one=>one.ok));
  const again=await pool.ask({type:'sync',saveJson:'{}',lent:[]});
  assert.equal(again.ok,true);assert.equal(again.data.workers,4);
});
test('地下通道：线程全都没了要报错退出，不能一直不回话',async()=>{
  const pool=minePool((no,type)=>type==='check'),ready=await pool.start();
  assert.equal(ready.ok,false);
});
test('路闪提前提醒：以前存的一律回到提前 20 场、响一声，之后改了就记住',async()=>{
  const saved={spiderRoadPlanV1:{far:'farm',keep:33,remind:0,sound:false}};
  const load=async()=>{const c=env(saved);Object.assign(c,{SpiderWish:{KEYS:{road:'w'},clean:()=>[]},PCTLive:{}});vm.runInContext(read('road-shiny/tracking/plan.js'),c);await c.PCTPlan.ready;return c.PCTPlan;};
  let plan=await load();
  assert.equal(plan.settings.ahead,20);assert.equal(plan.settings.ring,true);
  assert.equal(plan.settings.far,'farm');assert.equal(plan.settings.keep,33);   // 别的设置不动
  await plan.change({ring:false});await plan.change({ahead:0});
  plan=await load();assert.equal(plan.settings.ahead,0);assert.equal(plan.settings.ring,false);
  await plan.change({ahead:7});
  plan=await load();assert.equal(plan.settings.ahead,7);assert.equal(plan.settings.ring,false);assert.equal(plan.settings.far,'farm');
});
test('路闪提前提醒：还差 20 场时响一次，并提醒别切走',async()=>{
  const c=env();let rings=0;const shown=[],now={wildN:100,account:'a',now:0};
  const tone={connect(){},frequency:{},start(){},stop(){}},gain={connect(){},gain:{setValueAtTime(){},exponentialRampToValueAtTime(){}}};
  c.AudioContext=class{constructor(){rings++;}get destination(){return {};}get currentTime(){return 0;}createGain(){return gain;}createOscillator(){return tone;}close(){}};
  Object.assign(c.document,{hidden:false,getElementById:()=>null,createElement:()=>({style:{},setAttribute(){},remove(){}}),body:{append:box=>shown.push(box.textContent)}});
  Object.assign(c,{PCTLive:{get now(){return now;},refresh:async()=>now,call:async()=>({recent:[]})},
    PCTPlan:{list:[{k:120,choice:{name:'拉鲁拉丝',ids:[280]}}],settings:{ahead:20,ring:true,far:'none'},wishes:[],hasPicks:()=>false,update:async()=>c.PCTPlan.list,tidy(){},savePace(){},turned(){}}});
  vm.runInContext(read('road-shiny/tracking/auto.js'),c);
  await c.PCTAuto.tick();assert.equal(rings,0);
  now.wildN=101;await c.PCTAuto.tick();now.wildN=102;await c.PCTAuto.tick();
  assert.equal(rings,1);assert.equal(shown.length,1);
  assert.match(shown[0],/^再打 20 场就是异色：准备抓拉鲁拉丝。/);assert.match(shown[0],/别切走或最小化/);
  c.PCTPlan.list=[{k:125,choice:{name:'波波',ids:[16]}}];now.wildN=121;c.PCTPlan.settings.ring=false;await c.PCTAuto.tick();
  assert.equal(rings,1);assert.equal(shown.length,2);
  c.PCTPlan.list=[{k:140,choice:{name:'波波',ids:[16]}}];now.wildN=139;c.PCTPlan.settings.ahead=0;await c.PCTAuto.tick();assert.equal(shown.length,2);
});
// 洛托姆循环的一步。forms：每只现在能不能抓、抓到没有；nodes：这条路上有什么
function rotomStep(forms,nodes,{node=0,battle=null,restart=false}={}) {
  const calls=[],c=env(),snap=forms.map(([id,ready=true,done=false])=>({id,ready,done,name:'洛'+id}));
  Object.assign(c,{calls,pausing:false,cooldown:0,job:null,queueTimer:null,slotRun:null,sellRun:null,gained:null,loopExecution:{},
    loopRun:{mode:'rotom',bundle:'b',account:'a',routeIndex:0,rounds:0,restart,routes:forms.map(([id])=>({ch:52,rotomId:id,label:'洛'+id}))},
    read:()=>({adv:{chapter:52}}),bundleSeen:()=>'b',accountOf:()=>'a',wakeGame(){},skipMineLoot(){},rotomSnapshot:()=>snap,soonestRotom:()=>'',
    askPredict:()=>({chapter:52,node,nodes,battle,pending:false,leave:true}),D:{chapters:{52:{i:52}},placeName:x=>x},
    stopLoopRun:text=>{calls.push('停：'+text);c.loopRun=null;},retryChapter:(ch,again)=>{calls.push(again?'重开':'进图');return true;},
    followBattle:()=>false,wait(){},clickAdvance:()=>calls.push('打过去')});
  Object.assign(c.document,{hidden:false});
  vm.runInContext(section('farm.js','function runLoopStep(){','const questLeft='),c);
  return {c,step:()=>{calls.length=0;c.runLoopStep();return c.loopRun?.routes[c.loopRun.routeIndex]?.rotomId;}};
}
const rotomNode=id=>({type:'static',id}),grass={type:'wild'};
test('洛托姆：路上有要抓的就打过去，不为排在前面的那只重开',()=>{
  const other=rotomStep([[47902],[47905]],[grass,rotomNode(47905),grass]);
  assert.equal(other.step(),47905);assert.deepEqual(other.c.calls,['打过去']);assert.equal(other.c.loopRun.restart,false);
  // 第一只刚抓到，第二只就在后面：接着走
  const second=rotomStep([[47902,true,true],[47905]],[rotomNode(47902),grass,rotomNode(47905)],{node:1});
  assert.equal(second.step(),47905);assert.deepEqual(second.c.calls,['打过去']);
  // 等着的时候天气过了，已经排进这条路的照样打
  const late=rotomStep([[47902,false]],[grass,rotomNode(47902)]);
  assert.equal(late.step(),47902);assert.deepEqual(late.c.calls,['打过去']);
});
test('洛托姆：路上没有、打过了或已经抓到，还是照常重开或结束',()=>{
  const none=rotomStep([[47902],[47905]],[grass,grass]);
  assert.equal(none.step(),47902);assert.equal(none.c.loopRun.restart,true);none.step();assert.deepEqual(none.c.calls,['重开']);
  const passed=rotomStep([[47902]],[rotomNode(47902),grass],{node:1});
  passed.step();assert.equal(passed.c.loopRun.restart,true);
  const got=rotomStep([[47902,true,true],[47905]],[rotomNode(47902),grass],{node:0});
  assert.equal(got.step(),47905);assert.deepEqual(got.c.calls,['重开']);
  const over=rotomStep([[47902,false]],[grass,grass]);
  over.step();assert.match(over.c.calls[0],/^停：时段或天气已过/);
});
