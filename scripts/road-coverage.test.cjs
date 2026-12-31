// 路闪回归测试。只载入蛛的代码与下方构造的游戏接口，不读取玩家存档、游戏脚本或参考件。
'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const dir=path.resolve(__dirname,'../蛛-pokecatch助手缝合版');
const src=f=>fs.readFileSync(path.join(dir,f),'utf8');
const baseline=Date.parse('2026-12-29T09:00:00Z');
const allow={starf:true,rare:true,enigma:true,catch:true,keep:0};
const routes=[
 ['sinnoh','森之洋馆',{base:{92:80,93:8},night:{92:60,93:10,200:20,355:15,479:5},'quest:rotom-tv':{479:1}}],
 ['kalos','荒废酒店',{base:{81:2.2,82:2.2,100:2.2,101:2.2,479:1,568:35.6,569:8.9,607:4.4},night:{92:8,607:8.8},'quest:rotom-tv':{479:1}},true],
 ['sinnoh','227号道路',{base:{25:5},sun:{47901:5},ash:{47901:5},'quest:rotom-heat':{47901:1}}],
 ['sinnoh','213号道路',{base:{25:5},rain:{47902:5},storm:{47902:5},'quest:rotom-wash':{47902:1}}],
 ['sinnoh','217号道路',{base:{25:5},blizzard:{47903:5},day:{47903:0},'quest:rotom-frost':{47903:1}}],
 ['sinnoh','山谷发电厂',{base:{25:5},storm:{47904:5},'quest:rotom-fan':{47904:1}}],
 ['sinnoh','自豪的后院',{base:{25:5},day:{47905:5},'quest:rotom-mow':{47905:1}}]
];
function fixture(data=routes) {
  const levels=[20,25], mk=(x,i)=>({name:x[1],habitat:'h'+i,kind:'route',wild:3,lv:levels,indoor:!!x[3]});
  const chapters=data.map((x,i)=>({name:'第'+i+'章',steps:[mk(x,i)]}));
  const regs=data.map(([key])=>({key,open:true,dex:[1,721]}));
  const s={trainer:{id:5,since:42},wildN:77,adv:{chapter:0,unlocked:data.length-1,node:0,gifts:{},nodes:[],capture:{on:true,shiny:true}},mons:[],buffs:{},dex:{}};
  const state={at:baseline,phase:'day',weather:'clear',rates:{},shiny:.005,roll:.97,stock:{},seen:[],balls:0};
  const DEX=Object.fromEntries([...Array.from({length:721},(_,i)=>i+1),47901,47902,47903,47904,47905,42101,55501].map(id=>[id,{types:['electric'],name:'mon-'+id,captureRate:80}]));
  const berries={'starf-berry':{family:'shiny',mult:2},'cheri-berry':{family:'rare',only:'common'},'bluk-berry':{family:'rare',tier:'uncommon',mult:2},'nanab-berry':{family:'rare',tier:'rare',mult:2},'enigma-berry':{family:'dex',mult:3},'razz-berry':{family:'capture',mult:1.25},'golden-razz-berry':{family:'capture',mult:1.5}};
  const addBuff=key=>s.buffs[berries[key].family]={key,until:state.at+3600000};
  const g={S:s,DEX,now:()=>state.at,time:()=>state.at,PREVO:{},famRoot:id=>id,isLegend:()=>false,hasRoom:()=>true,isDup:()=>false,ownedMons:()=>s.mons,canLay:()=>true,
    regionOfDex:id=>id===479?'sinnoh':'kalos',familyOf:id=>[id],tradingMons:()=>[],tierOf:id=>({key:id===479?'rare':'common'}),shinyDex:()=>({ids:[]}),
    shinyGot:id=>!!s.dex[id]?.shiny||id===479&&Object.entries(s.dex).some(([n,x])=>n>47900&&n<=47905&&x.shiny),
    buff:(family,at=state.at)=>s.buffs[family]?.until>at?s.buffs[family]:null,itemCount:key=>state.stock[key]??10,
    useBuffBerry(key){state.stock[key]=g.itemCount(key)-1;return addBuff(key)},save(){},
    shinyRate:reg=>state.rates[reg]??.01,fixedRoll:(name,k,i)=>name==='wild'?state.shiny:name==='wildcatch'?state.balls:name==='wildsp'?(state.rolls?.[i]??state.roll):0};
  const ns={Game:g,STORY:{CHAPTERS:chapters,REGIONS:regs,regionOf:i=>regs[i],lowTide:()=>false,MEW_CHANCE:0},
    DAYTIME:{get forced(){return state.phase},PHASES:['day','night','morning'].map(key=>({key,name:key})),SEASONS:[],season:()=>({key:'winter'})},
    WEATHER:{slot:()=>Math.floor(state.at/3600000),current:n=>n.indoor?null:state.weather,roll:()=>state.weather,info:()=>({name:'天气'})},
    CONFIG:{STAGE_ODDS:[70,25,5],WEATHER:{SLOT_MS:3600000},BUFF_BERRIES:berries,CAPTURE_MAX:1,CAPTURE_BONUS:1,MAX_LEVEL:100,PHENOMENA:{KINDS:{grass:{pool:{531:5,587:5,evolved:15,local:75}}}}},
    Adventure:{habitatKey:n=>n.habitat,setChapter(){}},HABITATS:Object.fromEntries(data.map((x,i)=>['h'+i,x[2]])),
    EVOLUTIONS:{},FORMS:{LIST:[],isForm:id=>id>=10000,baseOf:id=>id>47900&&id<47906?479:id,seasonOf:()=>null,hourOf:()=>null,isMega:()=>false}};
  const storage={spiderRoadPlanV1:{...allow,fallback:'skip'},spiderRoadWishV1:[{t:'rule',need:'dex'}]};
  const c={document:new EventTarget(),console,Intl,Date,CustomEvent,setTimeout,clearTimeout,setInterval(){},addEventListener(){},sessionStorage:{getItem:()=>null},
    __SPIDER_ROAD_NS__:ns,__SPIDER_ROAD_GAME__:()=>g,SpiderGo:{chapter:(ns,ch)=>state.seen.push(ch)},
    chrome:{storage:{local:{get:async()=>storage,set:async values=>Object.assign(storage,values)},onChanged:{addListener(){}}}}};
  c.window=c;vm.createContext(c);
  const load=name=>vm.runInContext(src(name),c,{filename:name});
  load('wishlist.js');load('road-shiny/tracking/road-live.js');
  const ask=(cmd,options={})=>{const got=c.PCTravMain.command({cmd,...options});assert.ok(got.ok,got.text);return got.data};
  const rows=(opts={})=>ask('point',{at:state.at,k:77,allow,...opts}).rows;
  const steer=(ids,opts={})=>ask('steer',{k:77,pace:500,account:'42:5',ids,go:false,eat:allow,...opts});
  const current=i=>{s.adv.chapter=i;s.adv.nodes=[{...mk(data[i],i),type:'wild'}];};
  return {ns,g,s,c,storage,state,ask,rows,steer,load,current};
}
test('已收集家电异色时，洛托姆本体依然属于未收集，任务锁与图鉴互相独立',()=>{
  const {s,state,rows,c,ask}=fixture();s.dex[47901]={shiny:true};state.phase='night';
  assert.equal(rows().some(x=>x.id===479),false);
  s.adv.gifts['rotom-tv']=true;
  const row=rows().find(x=>x.id===479);assert.ok(row);assert.equal(row.collected,false);assert.ok(c.SpiderWish.match({t:'rule',need:'dex'},row));
  s.mons.push({id:479,shiny:true,lent:true});assert.equal(rows().find(x=>x.id===479).collected,false);
  s.mons.push({id:479,shiny:true});assert.equal(rows().find(x=>x.id===479).collected,true);
  assert.ok(ask('catalog').find(x=>x.id===47901).collected);
});
test('森之洋馆仅夜间刷本体，荒废酒店按室内基础池，卡洛斯在本区筛选保留',()=>{
  const {s,state,rows,c}=fixture();s.adv.gifts['rotom-tv']=true;
  state.roll=.16;assert.equal(rows().find(x=>x.id===479).placeReg,'kalos');
  assert.ok(c.SpiderWish.match({t:'rule',reg:'kalos',need:'dex'},rows().find(x=>x.id===479)));
  state.phase='night';assert.equal(rows().find(x=>x.id===479).placeReg,'kalos');
  state.roll=.97;assert.equal(rows().find(x=>x.id===479).placeReg,'sinnoh');
  state.phase='day';assert.ok(!rows().find(x=>x.id===479));
});
test('五种洛托姆形态逐项校验独立前置、昼夜和天气',()=>{
  for (const [index,key,weather,phase] of [[1,'heat','ash','day'],[2,'wash','rain','day'],[3,'frost','blizzard','night'],[4,'fan','storm','day'],[5,'mow','clear','day']]) {
    const {s,state,rows}=fixture(); const id=47900+index;
    state.weather=weather;state.phase=phase;
    assert.ok(!rows().find(x=>x.id===id));s.adv.gifts['rotom-'+key]=true;
    const found=rows().find(x=>x.id===id);assert.ok(found,id+'');assert.equal(found.roadFam,479);
    state.weather=index===3?'blizzard':'clear';state.phase=index===5?'night':'day';assert.ok(!rows().find(x=>x.id===id));
  }
});
test('高闪率地区自然出闪，其他地区可独立使用星桃果，库存保底受保护',()=>{
  const {s,state,ask,rows,steer}=fixture();s.adv.gifts['rotom-tv']=true;state.roll=.16;state.shiny=.015;state.rates.sinnoh=.02;
  assert.equal(ask('points',{limit:1,pace:500})[0].starf,'');
  const found=rows().find(x=>x.id===479);assert.deepEqual([...found.berryKeys],['starf-berry']);
  assert.equal(steer([479]).eat,'starf-berry');assert.equal(steer([479],{go:true}).state,'prepare');
  assert.ok(!rows({keep:10}).find(x=>x.id===479));
  assert.match(rows({keep:10,full:true}).find(x=>x.id===479).requirements,/保留/);
  assert.equal(ask('eat',{account:'42:5',key:'starf-berry',keep:10,k:77,eatTo:state.at+500}).ok,false);
});
test('八种组合能发现基础池抽不到的目标，现有效果优先，不覆盖其他稀有果',()=>{
  const {s,rows,state,steer}=fixture([['sinnoh','森之洋馆',{base:{25:10,479:1}}]]);s.dex[25]={regs:{sinnoh:1}};
  state.roll=.65;
  assert.ok(!rows({allow:{}}).some(x=>x.id===479));assert.ok(!rows({allow:{rare:true}}).some(x=>x.id===479));
  assert.ok(!rows({allow:{enigma:true}}).some(x=>x.id===479));
  assert.deepEqual([...rows().find(x=>x.id===479).berryKeys],['nanab-berry','enigma-berry']);
  assert.equal(steer([479]).eat,'nanab-berry');s.buffs.rare={key:'cheri-berry',until:state.at+60000};
  assert.ok(!rows().some(x=>x.id===479));
});
test('同一物种保留异地和本章备选，已赶不上的高概率路线不会淘汰可行路线',()=>{
  const {ns,s,current,ask,rows,steer}=fixture([['sinnoh','甲',{base:{479:1}}],['kalos','乙',{base:{25:1}}]]);
  ns.EVOLUTIONS[25]=[{to:479,level:15}];current(1);
  const row=rows({full:true}).find(x=>x.id===479);assert.equal(row.placeReg,'sinnoh');assert.equal(row.hereOption.placeReg,'kalos');
  assert.equal(row.regionOptions.kalos.actual,true);
  const fresh=fixture([['sinnoh','甲',{base:{479:1}}],['kalos','乙',{base:{25:1}}]]);
  fresh.ns.STORY.CHAPTERS[0].steps.unshift({kind:'route',name:'前置',habitat:'h2',wild:2,lv:[1,1],indoor:false});
  fresh.ns.HABITATS.h2={base:{92:1}};fresh.ns.EVOLUTIONS[25]=[{to:479,level:15}];
  assert.equal(fresh.steer([479]).chapter,'第1章');
  assert.equal(fresh.steer([479],{placeReg:'sinnoh'}).state,'late');
  assert.equal(steer([479],{placeReg:'kalos'}).state,'stay');
});
test('已生成的合众现象在当前路线可选，跳过道具、有效游走与限时 Mega，不把重开当保证',()=>{
  const {ns,s,state,current,rows,steer}=fixture([['unova','草丛',{base:{25:1}}]]);current(0);
  const route=s.adv.nodes[0];route.phenom='grass';state.rolls=[.1,.2,.01];
  ns.Roaming={free:()=>true};ns.MegaChapters={active:()=>true};
  s.adv.nodes.unshift({type:'item',phenom:'grass'},{type:'wild',roamer:1},{type:'wild',megaRaid:1});
  assert.equal(rows().find(x=>x.id===531).sourceNote,'摇晃草');assert.equal(steer([531]).state,'stay');
  delete route.phenom;assert.equal(rows().some(x=>x.id===531),false);
});
test('贯通游戏页、缓存、愿望单和自动规划，普通洛托姆仅在开关允许后入选',async()=>{
  const {load,c,storage,s,state}=fixture([['sinnoh','甲',{base:{25:1}}],['kalos','乙',{base:{479:1}}]]);
  s.dex[47901]={shiny:true};state.shiny=.015;state.rates.sinnoh=.02;
  storage.spiderRoadWishV1=[{t:'mon',id:479,name:'洛托姆'}];storage.spiderRoadPlanV1.starf=false;
  load('road-shiny/tracking/live.js');load('road-shiny/tracking/plan.js');
  await c.PCTLive.refresh();await c.PCTPlan.ready;
  assert.ok(!(await c.PCTPlan.update(true))[0].choice);
  await c.PCTPlan.change({starf:true});const list=await c.PCTPlan.update(true);
  assert.equal(list[0].choice.id,479);assert.equal(list[0].eats,true);assert.equal(list[1].eats,false);
  assert.equal(list[0].choice.placeReg,'kalos');assert.equal(list[1].choice.id,479);
});
test('执行阶段按顺序核对星桃果、稀有度果、谜芝果与捕获果，继续时不会重复吃',async()=>{
  const {c,g,s,state,storage,load}=fixture([['sinnoh','森之洋馆',{base:{25:10,479:1}}]]);
  state.roll=.65;state.balls=.79;state.shiny=.015;s.dex[25]={regs:{sinnoh:1}};
  storage.spiderRoadWishV1=[{t:'mon',id:479,name:'洛托姆'}];
  const eaten=[],use=g.useBuffBerry;g.useBuffBerry=key=>{eaten.push(key);return use(key)};
  c.SpiderRoadEnabled=()=>true;
  for(const f of ['live','plan','auto'])load('road-shiny/tracking/'+f+'.js');
  c.PCTAuto.auto=true;await c.PCTAuto.tick();
  assert.deepEqual(eaten,['starf-berry','nanab-berry','enigma-berry','razz-berry']);
  assert.equal(c.PCTAuto.target.choice.id,479);
  await c.PCTAuto.tick();assert.equal(eaten.length,4);
});
test('已错过的序号禁止吃树果，装备新任务钥匙后识别同数量的不同解锁状态',()=>{
  const {ask,s,state,rows}=fixture();s.adv.gifts['rotom-fan']=true;state.phase='night';
  const before=ask('live');assert.ok(!rows().find(x=>x.id===479));
  s.adv.gifts={'rotom-tv':true};
  assert.notEqual(ask('live').stamp,before.stamp);assert.ok(rows().find(x=>x.id===479));
  assert.equal(ask('eat',{k:76,key:'starf-berry',account:'42:5',keep:0,eatTo:state.at+10000}).ok,false);
  assert.deepEqual(s.buffs,{});
});
test('问号格只有当前已生成时才能选，重进不能假定还能遇到',()=>{
  const {current,s,rows,steer}=fixture([['sinnoh','路段',{base:{25:1}}]]);current(0);
  s.adv.nodes[0]={name:'城镇',type:'wild',special:true,pool:[{id:587,min:5,max:5,w:1}]};
  const hit=rows().find(x=>x.id===587);assert.equal(hit.actual,true);assert.match(hit.sourceNote,/问号/);
  assert.equal(steer([587]).state,'stay');s.adv.nodes=[];assert.ok(!rows().find(x=>x.id===587));
});
test('按地区或本章手动选择后，跨越重读也保留目标地点',async()=>{
  const {s,c,current,storage,load}=fixture([['sinnoh','甲',{base:{479:1}}],['kalos','乙',{base:{479:1}}]]);
  current(1);storage.spiderRoadPredictEnabled=true;
  for(const f of ['live','plan','auto'])load('road-shiny/tracking/'+f+'.js');
  load('road-shiny/content.js');await c.PCTPlan.ready;await c.PCTLive.refresh();
  const act=action=>c.SpiderRoadRequest({type:'mega-road-action',action:{type:'pick',id:479,k:77,...action}});
  assert.equal((await act({placeReg:'sinnoh'})).data?.ok,true);
  let result=(await c.PCTPlan.update(false))[0].choice;
  assert.equal(result.lockReg,'sinnoh');assert.equal(result.chapter,'第0章');
  assert.equal((await act({here:true})).data?.ok,true);
  result=(await c.PCTPlan.update(false))[0].choice;assert.equal(result.lockCh,1);
});
test('选整个洛托姆家族包含家电，但仅选择本体时不会抓错',()=>{
  const {c,s,state,rows}=fixture();s.adv.gifts['rotom-fan']=true;state.weather='storm';
  const x=rows().find(x=>x.id===47904);assert.ok(x);
  assert.equal(c.SpiderWish.match({t:'fam',fam:479},x),true);
  assert.equal(c.SpiderWish.match({t:'mon',id:479},x),false);
});
test('临近闪点先核对第一个可抓目标，不等待整批排完',async()=>{
  const {load,c,storage}=fixture([['sinnoh','甲',{base:{479:1}}]]);
  storage.spiderRoadWishV1=[{t:'mon',id:479,name:'洛托姆'}];
  load('road-shiny/tracking/live.js');load('road-shiny/tracking/plan.js');
  await c.PCTPlan.ready;await c.PCTLive.refresh();
  let calls=0;const info=c.PCTLive.info;c.PCTLive.info=(...args)=>{calls++;return info(...args)};
  const soon=await c.PCTPlan.update(true,true);
  assert.equal(calls,1);assert.equal(soon[0].choice.id,479);
  const list=await c.PCTPlan.update(true);assert.equal(list.length,32);assert.equal(list[0].choice.id,479);
});
test('连续两场异色都留记录，遇到下一场不会覆盖上一场',async()=>{
  const {load,c}=fixture();let index=0;
  const states=[{k:77,id:479,name:'洛托姆'},{k:78,id:531,name:'差不多娃娃'},null];
  c.PCTPlan={settings:{},hasPicks:()=>false,savePace:async()=>{},update:async()=>[],tidy(){}};
  c.PCTLive={refresh:async()=>({account:'A',wildN:77+index,met:states[index++]}),call:async(cmd,{k})=>({got:k===77?479:531})};
  load('road-shiny/tracking/auto.js');
  for (let n=0;n<3;n++)await c.PCTAuto.tick();
  assert.deepEqual(Array.from(c.PCTAuto.history,x=>x.k),[78,77]);assert.ok(c.PCTAuto.history.every(x=>x.got));
});
test('当前路线已经开战时，不把下一格错当成正在打的同一序号',()=>{
  const {current,s,state,rows}=fixture([['unova','草丛',{base:{25:1}}]]);current(0);
  s.wildN=78;s.adv.battle={kind:'wild',wk:77,enemies:[{id:25}]};
  s.adv.nodes.push({...s.adv.nodes[0],phenom:'grass'});state.rolls=[.1,.1,.01];
  assert.equal(rows({k:77}).some(x=>x.id===531),false);
  assert.equal(rows({k:78}).find(x=>x.id===531).sourceNote,'摇晃草');
});
test('普通形态与已拥有的其他异色独立，战斗预测接口仍能读取果子效果',()=>{
  const {c,s,rows}=fixture([['sinnoh','甲',{base:{421:1}}]]);
  s.dex[42101]={shiny:true};c.__SPIDER_ROAD_NS__.Game.shinyGot=()=>true;
  assert.equal(rows()[0].collected,false);
  const core=c.PCTravMain.core;
  assert.equal(typeof core.boostAt,'function');assert.equal(typeof core.phenomenonAt,'function');
  assert.equal(core.boostAt(core.ctx(),baseline).dex,undefined);
});
test('第 3160 场大岩蛇愿望单可以手动改成已有异色的电击兽，取消后恢复愿望单',async()=>{
  const {c,s,storage,load,g}=fixture([['sinnoh','222号道路',{base:{125:1}}],['kanto','岩石隧道',{base:{95:1}}]]);
  s.dex[125]={shiny:true,caught:1};s.mons.push({id:125,shiny:true});
  const ids=[s.wildN+1204,s.wildN+2236,s.wildN+3159],k=ids[2],original=g.fixedRoll;
  g.fixedRoll=(name,index,slot)=>name==='wild'?(ids.includes(index)?.001:.9):original(name,index,slot);
  storage.spiderRoadPredictEnabled=true;storage.spiderRoadWishV1=[{t:'mon',id:95,name:'大岩蛇'}];
  for(const f of ['live','plan','auto'])load('road-shiny/tracking/'+f+'.js');
  load('road-shiny/content.js');await c.PCTPlan.ready;c.PCTLive.pace=24160;await c.PCTLive.refresh();
  c.PCTAuto.auto=true;
  const current=async()=>(await c.PCTPlan.update(true)).find(e=>e.k===k);
  const act=(type,id)=>c.SpiderRoadRequest({type:'mega-road-action',action:{type,k,id}});
  assert.equal((await current()).choice.id,95);
  const detail=await c.SpiderRoadRequest({type:'mega-road-point',k});
  const row=detail.data.rows.find(x=>x.id===125);assert.equal(row.collected,true);assert.equal(row.capture.status,'success');
  assert.equal((await act('pick',125)).data.ok,true);
  const chosen=await current();assert.equal(chosen.pick.id,125);assert.equal(chosen.choice.by,'pick');
  assert.equal(storage.spiderRoadPicksV1.picks[k].id,125);
  const save=c.chrome.storage.local.set;
  c.chrome.storage.local.set=async()=>{throw Error('quota')};
  assert.match((await act('pick',95)).error,/保存.*失败/);
  assert.match((await act('unpick')).error,/保存.*失败/);
  assert.equal((await current()).choice.id,125);assert.equal(storage.spiderRoadPicksV1.picks[k].id,125);
  c.chrome.storage.local.set=save;
  assert.equal((await act('unpick')).data.ok,true);
  assert.equal((await current()).choice.id,95);assert.equal(storage.spiderRoadPicksV1.picks[k],undefined);
});
test('手选目标暂时不可抓时显示原因，不能被愿望单悄悄替换',async()=>{
  const {c,s,storage,load,g}=fixture([['sinnoh','甲',{base:{125:1}}],['kanto','乙',{base:{95:1}}]]);
  storage.spiderRoadPredictEnabled=true;storage.spiderRoadWishV1=[{t:'mon',id:95,name:'大岩蛇'}];
  for(const f of ['live','plan','auto'])load('road-shiny/tracking/'+f+'.js');
  load('road-shiny/content.js');await c.PCTPlan.ready;await c.PCTLive.refresh();
  const k=s.wildN;
  const response=await c.SpiderRoadRequest({type:'mega-road-action',action:{type:'pick',k,id:125}});
  assert.equal(response.data.ok,true);
  g.isDup=mon=>mon.id===125;
  s.mons.push({id:125,shiny:true});s.dex[125]={shiny:true};await c.PCTLive.refresh();
  const next=(await c.PCTPlan.update(true))[0];assert.equal(next.pick.id,125);assert.match(next.pick.problem,/放满/);assert.equal(next.choice,null);
  s.wildN+=1;
  const expired=await c.SpiderRoadRequest({type:'mega-road-action',action:{type:'pick',k,id:95}});
  assert.equal(expired.data.ok,false);assert.match(expired.data.text,/已过去/);
});
test('006 同章测速缓存命中后，选定与取消不受物种收集状态影响，缓存和自动刷新继续推进',async()=>{
  const {c,s,load,storage,g}=fixture([['sinnoh','222号道路',{base:{125:1}}],['kanto','岩石隧道',{base:{95:1}}]]);
  const k=355838;
  s.wildN=352703;
  s.dex[125]={shiny:true,caught:1};
  g.fixedRoll=(key,index)=>key==='wild'&&index!==k?.98:.001;
  let at=baseline;
  c.Date=class extends Date {static now(){return at;}};
  storage.spiderRoadPredictEnabled=true;
  storage.spiderRoadPaceV1={pace:15000,places:{0:{ms:8266,n:5061,at:at-24*60000}}};
  for(const f of ['live','plan','auto'])load('road-shiny/tracking/'+f+'.js');
  load('road-shiny/content.js');await c.PCTPlan.ready;await c.PCTLive.refresh();
  assert.equal((await c.PCTPlan.update(false))[0].k,k);
  for(const id of [125,95]){
    at+=15000;s.wildN++;
    const got=await c.SpiderRoadRequest({type:'mega-road-action',action:{type:'pick',k,id}});
    assert.equal(got.error,undefined);assert.equal(got.data.ok,true);
    assert.equal(c.PCTLive.now.wildN,s.wildN);assert.equal(storage.spiderRoadPicksV1.picks[k].id,id);
    assert.equal((await c.SpiderRoadRequest({type:'mega-road-action',action:{type:'unpick',k}})).data.ok,true);
  }
  assert.equal(c.PCTLive.now.wildN,352705);assert.equal(c.PCTLive.places[0].n,5063);
  at+=12000;s.wildN++;await c.PCTAuto.tick();
  assert.equal(c.PCTLive.now.wildN,352706);
  assert.notEqual(c.PCTLive.timeKey(baseline),c.PCTLive.timeKey(baseline+1800000));
});
test('过期或损坏的测速记录重新采样，统计失败也不能阻止读取野怪序号',async()=>{
  const {c,s,load}=fixture();
  let at=baseline;
  c.Date=class extends Date {static now(){return at;}};
  load('road-shiny/tracking/live.js');const live=c.PCTLive;
  await live.refresh();
  for(const old of [{ms:5021,n:16,at:at-86400000},{ms:'坏样本',n:12,at},null]){
    live.places={0:old};at+=4100;s.wildN++;
    assert.equal((await live.refresh()).wildN,s.wildN);
    assert.equal(live.places[0].n,1);assert.equal(live.places[0].ms,4100);
  }
  Object.freeze(live.places);
  at+=4500;s.wildN++;assert.equal((await live.refresh()).wildN,s.wildN);
});
function grayWorld(){
  const f=fixture([['kanto','Route 1',{base:{25:1}}],['johto','Route 20',{base:{123:1}}]]);
  const {ns,c,s,state}=f,gray=ns.STORY.CHAPTERS[0];
  gray.name='Badge Roche';
  const route=Object.assign(gray.steps[0],{bg:'prairie',trainers:0,item:true});
  gray.steps=[{kind:'gift',gift:{key:'starter'}},route,{kind:'heal'}, {...route,name:'Route 2',wild:2},{...route,name:'Forêt de Jade',wild:4,trainers:2}];
  ns.STORY.CHAPTERS[1].steps[0].wild=9;
  s.adv.gifts.starter=true;
  const createNodes=()=>[{type:'item'},{type:'wild',name:'Route 1'},{type:'item'},{type:'wild',name:'Route 1'},{type:'wild',name:'Route 1'},{type:'heal'},{type:'wild',name:'Route 2'}];
  s.adv.nodes=createNodes();
  c.SpiderGo.chapter=(ns,ch,restart)=>{
    state.seen.push({ch,restart});
    if(s.adv.battle?.wk!=null)s.wildN=s.adv.battle.wk;
    Object.assign(s.adv,{chapter:ch,node:0,nodes:createNodes(),battle:null});
  };
  f.grind=opts=>f.ask('grind',{account:'42:5',ch:0,go:true,firstThree:true,...opts});
  return f;
}
test('灰色徽章首段固定三战才启用，忽略道具格，第三战尚未结算不重开',()=>{
  const {s,ask,grind,state}=grayWorld();
  const routes=ask('grounds');
  assert.equal(routes[0].firstThree,true);
  assert.ok(routes.find(x=>x.ch===0&&!x.firstThree&&x.wild===9));
  for(const node of [0,1,2,3,4]){s.adv.node=node;assert.equal(grind().state,'stay');}
  s.wildN=80;s.adv.battle={kind:'wild',wk:79,enemies:[{shiny:false}]};
  assert.equal(grind().state,'stay');assert.equal(state.seen.length,0);
  s.adv.battle=null;s.adv.node=5;
  assert.equal(grind({firstThree:false}).state,'stay');assert.equal(grind({go:false}).state,'ready');
  const done=grind();assert.equal(done.state,'entered');assert.equal(done.wildN,80);assert.deepEqual(state.seen,[{ch:0,restart:true}]);
});
test('灰色垫步不会打断闪光、训练家、游戏选择、等待操作和目标切图；地图变化时退回原跑法',()=>{
  const {s,ns,grind,state,ask}=grayWorld();s.adv.node=5;
  assert.equal(grind({returnAt:s.wildN}).state,'near');
  assert.equal(grind({account:'other'}).state,'account');
  s.adv.battle={kind:'wild',wk:s.wildN,enemies:[{shiny:true}]};assert.equal(grind().state,'fight');
  s.adv.battle={kind:'trainer'};assert.equal(grind().state,'fight');
  s.adv.battle=null;s.adv.pending={type:'gift'};assert.equal(grind().state,'busy');
  s.adv.pending=null;s.adv.paused=true;assert.equal(grind().state,'busy');
  s.adv.paused=false;ns.TabLock={mine:()=>false};assert.equal(grind().state,'busy');
  ns.TabLock=null;delete s.adv.gifts.starter;assert.equal(grind().state,'unavailable');
  s.adv.gifts.starter=true;s.adv.nodes[2]={type:'trainer'};assert.equal(grind().state,'unavailable');
  ns.STORY.CHAPTERS[0].steps[1].trainers=1;
  assert.ok(!ask('grounds').some(x=>x.firstThree));assert.equal(state.seen.length,0);
});
test('测速按实际 K 增量计入重开，灰色前三战和整图两种跑法均能胜出',async()=>{
  for(const shortWins of [true,false]){
    const {load,c,storage}=grayWorld();
    let time=baseline, count=100, chapter=1;
    c.Date=class extends Date{static now(){return time;}};
    const routes=[{ch:0,name:'灰色前三战',firstThree:true,wild:3},{ch:0,name:'灰色整图',wild:6}];
    const entry={k:1200,choice:{id:95,ids:[95],name:'大岩蛇'}};
    const calls=[];
    const clock={account:'T',grindScope:'T/1',wildN:count,chapter,met:null};
    c.PCTLive={places:{},now:clock,grindBook:{scope:'',stats:{}},refresh:async()=>Object.assign(clock,{wildN:count,chapter}),
      call:async(cmd,args)=>{
        if(cmd==='grounds')return routes;
        if(cmd==='steer')return {state:'stay',left:5};
        assert.equal(cmd,'grind');calls.push(args.firstThree);chapter=0;
        return {state:'entered',wildN:count};
      }};
    c.PCTPlan={settings:{far:'farm'},list:[entry],hasPicks:()=>false,savePace:async()=>{},update:async()=>[entry],tidy(){}};
    c.SpiderRoadEnabled=()=>true;load('road-shiny/tracking/auto.js');c.PCTAuto.auto=true;
    await c.PCTAuto.tick();
    const shortMs=shortWins?6000:12000;
    for(let i=0;i<4;i++){count+=3;time+=shortMs;await c.PCTAuto.tick();}
    // 切换整图试跑。首轮尚未形成完整同线路样本。
    for(let i=0;i<3;i++){count+=6;time+=13200;await c.PCTAuto.tick();}
    const {gray3:short,'map-0':long}=c.PCTLive.grindBook.stats;
    assert.equal(short.n,12);assert.equal(short.ms,shortMs/3);assert.equal(long.ms,2200);
    time+=3000;await c.PCTAuto.tick();assert.equal(calls.at(-1),shortWins);
    const n=calls.length;entry.k=count+5;await c.PCTAuto.tick();assert.equal(calls.length,n);
    c.PCTPlan.settings.far='none';entry.k=count+200;await c.PCTAuto.tick();assert.equal(calls.length,n);
  }
});

function historyWorld() {
  const ctx=fixture([['kanto','3号道路',{base:{39:1}}]]);
  const {c,g,s,state,current,load}=ctx;
  current(0);
  g.DEX[39].name='胖丁';
  c.Date=class extends Date {static now(){return state.at;}};
  c.SpiderRoadEnabled=()=>true;
  c.PCTPlan={settings:{},hasPicks:()=>false,savePace:async()=>{},update:async()=>[],tidy(){}};
  load('road-shiny/tracking/live.js');
  ctx.restart=()=>{c.PCTAuto=null;load('road-shiny/tracking/auto.js');};
  ctx.restart();
  ctx.wild=k=>({id:39,shiny:true,wk:k,caughtAt:state.at,where:'3号道路'});
  ctx.start=k=>{s.wildN=k+1;s.adv.battle={kind:'wild',wk:k,enemies:[ctx.wild(k)]};};
  return ctx;
}
test('最后一场实际遇到胖丁，开战即存档，刷新后按场次结算且不会记到原计划上',async()=>{
  const {c,s,storage,restart,wild,start,state}=historyWorld();
  const entry={k:77,choice:{id:25,ids:[25],name:'皮卡丘',by:'pick'}};
  c.PCTPlan.update=async()=>[entry];c.PCTAuto.auto=true;
  await c.PCTAuto.tick();start(77);await c.PCTAuto.tick();
  const first=storage.spiderRoadLogV1.list[0];
  assert.equal(first.pending,true);assert.equal(first.name,'胖丁');assert.equal(first.by,'');
  restart();state.at+=1400;s.adv.battle=null;s.mons.push(wild(77));
  await c.PCTAuto.tick();await c.PCTAuto.tick();
  assert.equal(c.PCTAuto.history.length,1);
  const row=c.PCTAuto.history[0];
  assert.equal(row.id,39);assert.equal(row.got,true);assert.equal(row.pending,undefined);assert.equal(row.at,first.at);
});
test('页面休眠跨过闪点，目标被取消也回填实际捕获，排除其他来源、过期和未结算的精灵',async()=>{
  const {c,s,g,ask,state,wild,restart}=historyWorld();
  await c.PCTAuto.tick();
  c.document.hidden=true;s.wildN=86;state.at+=18000;
  const recovered=[wild(79),wild(79),{...wild(77),caughtAt:state.at-1500},{...wild(78),shiny:false},
    {...wild(80),ot:'他人'},{...wild(81),orig:{ot:'他人'}},{...wild(82),lent:true},wild(undefined),
    {...wild(83),caughtAt:state.at-86400001},{...wild(84),foe:true},wild(86)];
  g.ownedMons=()=>recovered;
  assert.equal(ask('caught',{account:'其他账号',k:79,since:0}).changed,true);
  await c.PCTAuto.tick();assert.equal(c.PCTAuto.history.length,0);
  c.document.hidden=false;await c.PCTAuto.tick();
  assert.deepEqual(Array.from(c.PCTAuto.history,x=>x.k),[79,77]);
  assert.ok(c.PCTAuto.history.every(x=>x.got && x.name==='胖丁' && x.place==='3号道路' && !x.by));
  await c.PCTAuto.clearHistory();restart();state.at+=1000;await c.PCTAuto.tick();
  assert.equal(c.PCTAuto.history.length,0);
  g.ownedMons=()=>[wild(86)];s.wildN++;await c.PCTAuto.tick();
  assert.deepEqual(Array.from(c.PCTAuto.history,x=>x.k),[86]);
});
test('清空遇闪记录不会复活上一场，捕获核对失败可以重试，未入库不报抓到',async()=>{
  const {c,s,state,start,wild}=historyWorld();
  start(77);await c.PCTAuto.tick();await c.PCTAuto.clearHistory();state.at+=1000;
  s.mons.push(wild(77));start(78);await c.PCTAuto.tick();
  assert.deepEqual(Array.from(c.PCTAuto.history,x=>x.k),[78]);
  const call=c.PCTLive.call;
  c.PCTLive.call=async (cmd,args)=>{if(cmd==='caught')throw Error('读取失败');return call(cmd,args);};
  s.adv.battle=null;await c.PCTAuto.tick();assert.equal(c.PCTAuto.history[0].pending,true);
  c.PCTLive.call=call;await c.PCTAuto.tick();assert.equal(c.PCTAuto.history[0].got,false);
  state.at+=16000;s.mons.push(wild(78));await c.PCTAuto.tick();
  assert.equal(c.PCTAuto.history.length,1);assert.equal(c.PCTAuto.history[0].got,true);
});

function lastWildWorld() {
  const world=fixture([['kanto','原地',{base:{39:1}}],['kanto','单格',{base:{25:1}}],['sinnoh','连续草丛',{base:{25:1}}],['johto','换选',{base:{123:1}}]]);
  const {c,ns,g,s,current,state,load,storage}=world;
  g.DEX[39].name='胖丁';g.DEX[25].name='皮卡丘';g.DEX[123].name='飞天螳螂';
  ns.STORY.CHAPTERS[1].steps[0].wild=1;
  const original=g.fixedRoll;
  g.fixedRoll=(key,k,i)=>key==='wild'?(k===77||k===150?.001:.95):original(key,k,i);
  current(0);
  s.adv.nodes.push({...s.adv.nodes[0]});
  c.SpiderGo.chapter=(_ns,ch)=>{
    state.seen.push(ch);
    if(s.adv.battle?.wk!=null) s.wildN=s.adv.battle.wk;
    Object.assign(s.adv,{battle:null,node:0});
    current(ch);
    s.adv.nodes=Array.from({length:ns.STORY.CHAPTERS[ch].steps[0].wild},()=>({...s.adv.nodes[0]}));
  };
  storage.spiderRoadPredictEnabled=true;
  storage.spiderRoadWishV1=[{t:'mon',id:25,name:'皮卡丘'}];
  world.start=async()=>{
    for(const f of ['live','plan','auto'])load('road-shiny/tracking/'+f+'.js');
    load('road-shiny/content.js');await c.PCTPlan.ready;await c.PCTLive.refresh();
    c.PCTAuto.auto=true;
  };
  world.pick=id=>c.SpiderRoadRequest({type:'mega-road-action',action:{type:'pick',k:77,id}});
  return world;
}
test('还差一场时优先立即换图，连续草丛足够时再提前一场；不把换图失败报成进图',()=>{
  const {s,steer,state,c}=lastWildWorld();
  s.wildN=76;assert.equal(steer([25]).state,'ready');assert.equal(steer([25]).route,'连续草丛');
  s.wildN=75;assert.equal(steer([25]).state,'ready');
  s.wildN=76;c.SpiderGo.chapter=()=>{};
  assert.equal(steer([25],{go:true}).state,'unchanged');assert.deepEqual(state.seen,[]);
});
test('上一场普通野怪已开战，进图后按退回的野怪序号核对落点，不原地打胖丁',async()=>{
  const {s,c,state,start}=lastWildWorld();
  s.wildN=77;s.adv.battle={kind:'wild',wk:76,enemies:[{id:39,shiny:false}]};
  await start();await c.PCTAuto.tick();
  assert.deepEqual(state.seen,[2]);assert.equal(s.wildN,76);assert.equal(s.adv.battle,null);
  assert.equal(c.PCTAuto.target.choice.id,25);assert.match(c.PCTAuto.note,/已进图/);
  await c.PCTAuto.tick();assert.equal(state.seen.length,1);assert.match(c.PCTAuto.note,/已在路上/);
});
test('面板显示还要 1 场时临时改选，立即放弃旧路线的重进等待，已经出闪则保留实战',async()=>{
  const {s,c,start,state,pick,storage}=lastWildWorld();await start();
  await c.PCTAuto.tick();assert.deepEqual(state.seen,[1]);
  const info=c.PCTLive.info;
  let full=0;
  c.PCTLive.info=(entry,opts)=>{if(opts.full)full++;return info(entry,opts);};
  assert.equal((await pick(123)).data.ok,true);
  await waitUntil(()=>state.seen.length===2);
  assert.deepEqual(state.seen,[1,3]);assert.equal(full,0);assert.equal(c.PCTAuto.target.choice.id,123);
  s.adv.battle={kind:'wild',wk:77,enemies:[{id:39,shiny:true}]};s.wildN=78;
  const denied=await pick(25);assert.equal(denied.data.ok,false);assert.match(denied.data.text,/已遇到异色胖丁/);
  assert.equal(storage.spiderRoadPicksV1.picks[77].id,123);
  await waitUntil(()=>c.PCTAuto.history[0]?.id===39);
  assert.deepEqual(state.seen,[1,3]);assert.equal(c.PCTAuto.history[0].by,'');
});
async function waitUntil(test) {
  for(let i=0;i<100 && !test();i++)await new Promise(resolve=>setTimeout(resolve,5));
  assert.ok(test(),'调度未按预期完成');
}
test('改选与旧调度并发时旧路线不得抢跑，旧响应返回后只执行新目标',async()=>{
  const {c,state,start,pick}=lastWildWorld();await start();
  const call=c.PCTLive.call;
  let resume;
  c.PCTLive.call=async(cmd,args)=>{
    if(cmd==='steer' && args.ids[0]===25 && !args.go) await new Promise(resolve=>{resume=resolve;});
    return call(cmd,args);
  };
  c.document.dispatchEvent(new Event('visibilitychange'));
  await waitUntil(()=>!!resume);
  assert.equal((await pick(123)).data.ok,true);
  resume();await waitUntil(()=>state.seen.length>0);
  assert.deepEqual(state.seen,[3]);assert.equal(c.PCTAuto.target.choice.id,123);
});
test('手选临近闪点临时不可抓，不回垫步图刷掉场次',async()=>{
  const {c,state,s,storage,start}=lastWildWorld();
  storage.spiderRoadPicksV1={account:'42:5',picks:{77:{name:'洛托姆',id:479}}};
  storage.spiderRoadPlanV1.far='farm';s.wildN=76;
  await start();await c.PCTAuto.tick();
  assert.deepEqual(state.seen,[]);assert.match(c.PCTAuto.note,/已选洛托姆.*可临时改选/);
  assert.equal(c.SpiderTaskHooks.road.state().urgent,true);
});

test('换图连续未生效也不删自选，换选后立刻重新核对并进入可走的路线',async()=>{
  const {s,c,state,start,pick,storage}=lastWildWorld();
  storage.spiderRoadPicksV1={account:'42:5',picks:{77:{id:25,name:'皮卡丘'}}};
  c.Date=class extends Date {static now(){return state.at;}};
  const enter=c.SpiderGo.chapter;
  c.SpiderGo.chapter=()=>{};
  await start();
  for(let i=0;i<9;i++){await c.PCTAuto.tick();state.at+=3000;}
  assert.match(c.PCTAuto.note,/可临时改选/);assert.equal(storage.spiderRoadPicksV1.picks[77].id,25);
  assert.equal(s.adv.chapter,0);c.SpiderGo.chapter=enter;
  assert.equal((await pick(123)).data.ok,true);
  await waitUntil(()=>s.adv.chapter===3);
  assert.equal(c.PCTAuto.target.choice.id,123);
});
test('临场改选在任务待命时只刷新紧急状态，获得战斗位后再去新图',async()=>{
  const {c,start,pick,state}=lastWildWorld();await start();
  const task=c.SpiderTaskHooks.road;
  task.arm();assert.equal((await pick(123)).data.ok,true);
  await waitUntil(()=>task.state().urgent);
  assert.deepEqual(state.seen,[]);assert.equal(task.state().running,false);
  task.resume();await c.PCTAuto.tick();
  assert.deepEqual(state.seen,[3]);
});

test('刷石：下一只近就进图对上它，同一场不会一直原地重开',()=>{
  const {s,c,ns,current,load}=fixture([['hoenn','104号道路',{base:{258:1}}],['hoenn','101号道路',{base:{263:1}}]]);
  ns.Mega={DROPS:[{gem:'swampertite',fam:[258,259,260],at:['hoenn:104号道路']}]};
  current(0);s.adv.nodes[0].ch=0;load('predict-core.js');
  const plan=()=>{const result=c.SpiderPredict.command({cmd:'plan',gem:'swampertite'});assert.ok(result.ok,result.text);return result.data};
  assert.equal(plan().act,'stay');
  s.adv.battle={kind:'wild',wk:77,enemies:[{id:259}]};s.wildN=78;
  assert.equal(plan().act,'stay');
  s.adv.battle=null;s.adv.node=1;
  // 后面还剩一格别的草丛
  s.adv.nodes.push({...s.adv.nodes[0],name:'101号道路',ch:1});
  const acts=[];
  for(let i=0;i<8;i++){s.adv.nodes=s.adv.nodes.slice();const result=plan();acts.push(result.act);if(result.act==='restart')assert.equal(result.leave,true);}
  assert.ok(acts.filter(x=>x==='restart').length<=3,acts.join());assert.equal(acts.at(-1),'stay');
  s.adv.node=0;s.adv.battle={kind:'wild',wk:90,enemies:[{id:263,shiny:true}]};s.wildN=91;
  assert.notEqual(plan().leave,true);
});

test('刷石：路上有目标就打过去，不为少打训练家重开；任务道具仍然比较着走',()=>{
  const {s,c,ns,g,current,load}=fixture([['hoenn','104号道路',{base:{258:1}}],['hoenn','101号道路',{base:{263:1}}]]);
  ns.Mega={DROPS:[{gem:'swampertite',fam:[258,259,260],at:['hoenn:104号道路']}]};
  ns.CONFIG.SOULS={type:'ghost',region:'hoenn'};g.DEX[258]={...g.DEX[258],types:['ghost']};
  current(0);s.adv.nodes[0].ch=0;load('predict-core.js');
  s.adv.nodes=[...Array.from({length:6},()=>({type:'trainer',name:'104号道路',ch:0})),s.adv.nodes[0]];
  const plan=req=>{const result=c.SpiderPredict.command({cmd:'plan',...req});assert.ok(result.ok,result.text);return result.data};
  const gem=plan({gem:'swampertite'});assert.equal(gem.act,'stay');assert.equal(gem.next.fights,1);
  assert.equal(plan({quest:'soul'}).act,'restart');
  // 目标已经打过去了，后面没有了，才重开
  s.adv.nodes=[...s.adv.nodes,{type:'trainer',name:'104号道路',ch:0}];s.adv.node=7;assert.equal(plan({gem:'swampertite'}).act,'restart');
});

test('刷石：离下一只还远时不重开也不换图，一场场往下打；路走完了才换',()=>{
  const {s,c,ns,g,current,load}=fixture([['hoenn','104号道路',{base:{263:9,258:1}}],['hoenn','101号道路',{base:{263:1}}]]);
  ns.Mega={DROPS:[{gem:'swampertite',fam:[258,259,260],at:['hoenn:104号道路']}]};
  // 要到第 120 场才出目标
  g.fixedRoll=(kind,k)=>kind==='wildsp' ? k%40===0 ? .01 : .99 : .5;
  current(0);s.adv.nodes[0].ch=0;load('predict-core.js');s.wildN=81;
  const plan=()=>{const result=c.SpiderPredict.command({cmd:'plan',gem:'swampertite'});assert.ok(result.ok,result.text);return result.data};
  for(let i=0;i<6;i++){s.adv.nodes=s.adv.nodes.slice();const result=plan();assert.equal(result.act,'stay');assert.equal(result.wait,true);}
  s.adv.node=1;assert.equal(plan().act,'restart');
});

test('按图鉴排除重复形态只影响新规则，原未收集、手选及不同进化阶段保持独立',()=>{
  const {c,g,s,ns,rows}=fixture([['sinnoh','清洗形态',{base:{47902:1}}],['kalos','草丛',{base:{26:1}}]]);
  s.dex[47901]={shiny:true};s.dex[25]={shiny:true};
  const list=rows(),wash=list.find(x=>x.id===47902);
  const [exact,entry]=c.SpiderWish.clean([{t:'rule',need:'dex'},{t:'rule',need:'entry'}]);
  assert.ok(c.SpiderWish.match(exact,wash));assert.ok(!c.SpiderWish.match(entry,wash));
  assert.ok(c.SpiderWish.match({t:'mon',id:47902},wash));assert.ok(c.SpiderWish.match(entry,list.find(x=>x.id===26)));
});

// 游戏 v0.6.41 起：百变怪有自己的位置，不占寄放位也不占辅助位
const SUPPORTS={eggs:{mons:[132],v:[1.03,1.05,1.08,1.12,1.18,1.25,1.3]}};
const supportsFor=()=>({supportKey:id=>id===132?'eggs':null,supportOf:m=>m.id===132&&m.shiny?'eggs':null,toLay:()=>({}),supportLeft:()=>0,supportRank:()=>0,support:()=>null,pensionDitto:()=>null,wishLeft:()=>null,wishMon:()=>null,wishGifts:()=>[]});
test('亲代在队伍、伙伴或排班中仍可登记借用，不改动原来的位置',()=>{
  const {s,c,g,ns,ask}=fixture();
  const mon={id:70062,uid:'fire',shiny:true,level:82,reg:'kanto'};
  g.DEX[70062]={...g.DEX[6],name:'超级喷火龙Y'};
  Object.assign(g,{DITTO:132,regOf:m=>m.reg,onSide:()=>true,rankOf:()=>0,pension:()=>({mons:[],eggs:[]}),penOpen:()=>4,
    pensionLayers:()=>[],pensionHasDitto:()=>false,pensionEggGoal:()=>0,eggsWaitingN:()=>0,...supportsFor()});
  Object.assign(ns.CONFIG,{PENSION:{BERRIES:{},EGG_MIN:30,HATCH_MIN:10},SOLO:true});
  ns.FORMS.baseOf=id=>id===70062?6:id;g.PREVO={6:{from:5},5:{from:4}};
  ns.STORY.REGIONS[0].dex=[1,721];
  Object.assign(s,{mons:[mon],team:[],eventTeams:{},teamAway:{'zone:150':[['fire',2]]}});
  const view=()=>ask('egg-state',{count:1,parents:true});
  function verify(){
    const state=view();
    assert.ok(state.parents.some(x=>x.id===4&&x.mon===70062&&x.borrow));
    assert.equal(state.taken[4],undefined);
  }
  verify();s.team=['fire'];verify();assert.deepEqual(s.team,['fire']);
  s.team=[];s.buddy={uid:'fire'};verify();
  s.buddy=null;c.SpiderMineReservedUids=()=>['fire'];verify();
  c.SpiderMineReservedUids=()=>[];s.adv.zone={id:150};verify();
  s.adv.zone=null;s.teamAway={};assert.equal(view().parents[0].borrow,false);
});

function wishParentWorld(){
  const {s,c,g,ns,ask,load,storage}=fixture();
  const fire={id:70062,uid:'parent',shiny:true,level:80,reg:'kanto'};
  const mon=(id,uid)=>({id,uid,level:30,reg:'kanto'});
  const water=mon(7,'water'),pen={laid:29,eggs:[],mons:[{mon:mon(132,'ditto'),sup:1,lay:1},{mon:water}]};
  const heroes=['lead','parent'];
  Object.assign(s,{team:[...heroes],road:[...heroes],teamSets:{list:[[...heroes]],on:0},eventTeams:{'zone:150':[...heroes]},teamAway:{},
    mons:[mon(25,'lead'),fire,mon(9,'sub')]});
  g.DEX[70062]={...g.DEX[6],name:'超级喷火龙 Y'};
  Object.assign(g,{DITTO:132,regOf:m=>m.reg,onSide:()=>true,rankOf:()=>0,can:()=>null,holdsOne:()=>false,curHp:()=>5,
    getMon:uid=>s.mons.find(m=>m.uid===uid),pension:()=>pen,penOpen:()=>4,
    pensionLayers:()=>pen.mons.filter(x=>x.mon.id!==132),pensionHasDitto:()=>pen.mons.some(x=>x.mon.id===132),
    ...supportsFor(),pensionDitto:()=>pen.mons.find(x=>x.mon.id===132)?.mon,pensionEggGoal:()=>600000,eggsWaitingN:()=>0,eggReady:()=>false,fixedRoll:()=>.015,eggRate:()=>.0625,
    swapPension(uid,out){
      if(s.team.includes(uid))return {error:'仍在出战队伍'};
      const i=s.mons.findIndex(m=>m.uid===uid),j=pen.mons.findIndex(x=>x.mon.uid===out);
      if(i<0||j<0)return {error:'找不到亲代'};
      [s.mons[i],pen.mons[j].mon]=[pen.mons[j].mon,s.mons[i]];return {};
    },
    fromPension(uid){
      const i=pen.mons.findIndex(x=>x.mon.uid===uid);if(i<0)return {error:'不存在'};
      s.mons.push(pen.mons.splice(i,1)[0].mon);return {};
    }
  });
  Object.assign(ns.CONFIG,{PENSION:{SUPPORTS,BERRIES:{},EGG_MIN:10,HATCH_MIN:10,SHINY_RATE:.001,SHINY_PARENT_RATE:.0625,SHINY_BERRY_MULT:2},SOLO:true});
  ns.FORMS.baseOf=id=>id===70062?6:id;g.PREVO={6:{from:5},5:{from:4}};
  ns.STORY.REGIONS[0].dex=[1,721];
  storage.spiderEggWishV1=[{t:'fam',fam:4,id:4,name:'小火龙'}];storage.spiderEggKeepV1={on:true,back:false};
  const start=async()=>{c.SpiderEggRequest=null;load('egg-combos.js');load('egg-keeper.js');await new Promise(r=>setImmediate(r));return c.SpiderEggKeeper;};
  return {s,c,g,ns,ask,pen,storage,heroes,start};
}
test('愿望单从队伍暂借异色亲代，重载后按蛋序还原本队、预设、冒险队与专属队伍',async()=>{
  const {s,pen,storage,heroes,start}=wishParentWorld();
  const keep=await start();await keep.tick();
  assert.equal(keep.borrowing(),true);assert.equal(pen.mons[1].mon.uid,'parent');
  assert.deepEqual(s.team,['lead','sub']);assert.equal(s.teamSets.on,null);
  assert.ok(storage.spiderEggParentLoansV1['42:5']);assert.deepEqual(s.teamSets.list[0],heroes);
  s.eventTeams['zone:150']=['lead'];s.teamAway['zone:150']=[['parent',1]];
  pen.eggs.push({id:4,shiny:true,uid:'egg',hatchAt:baseline+600000});pen.laid++;
  const resumed=await start();await resumed.tick();
  assert.equal(resumed.borrowing(),false,resumed.note);assert.deepEqual(s.team,heroes);assert.deepEqual(s.road,heroes);
  assert.deepEqual(s.eventTeams['zone:150'],heroes);assert.equal(s.teamAway['zone:150'],undefined);
  assert.equal(s.teamSets.on,0);assert.equal(pen.mons[1].mon.uid,'water');assert.equal(pen.eggs.length,1);
});
test('关闭托管时立即回收临时亲代，不覆盖玩家中途修改的队伍',async()=>{
  const {s,pen,c,start}=wishParentWorld();const keep=await start();await keep.tick();
  assert.ok(keep.borrowing());s.team=['lead'];s.road=['lead'];
  await c.SpiderEggRequest({type:'mega-egg-action',patch:{on:false}});await keep.tick();
  assert.ok(!keep.borrowing());assert.deepEqual(s.team,['lead']);assert.deepEqual(s.road,['lead']);
  assert.ok(s.mons.some(m=>m.uid==='parent'));assert.ok(!pen.mons.some(x=>x.mon.uid==='parent'));
});
test('培育屋里有两只同种亲代时，不会来回换位置',async()=>{
  for(const fill of [false,true]) for(const shiny of [true,false]){
    const {s,g,c,pen,storage,start}=wishParentWorld();
    g.fixedRoll=(kind,k,i)=>i===1?.9:.95;s.team=['lead'];s.road=['lead'];s.teamSets={list:[],on:null};s.eventTeams={};
    s.mons=s.mons.filter(m=>m.uid!=='parent');
    pen.mons=[pen.mons[0],...['one','two'].map(uid=>({mon:{id:7,uid,level:30,reg:'kanto',shiny}}))];
    let moved=0;g.reorderPension=(uid,at)=>{moved++;const i=pen.mons.findIndex(x=>x.mon.uid===uid);pen.mons.splice(at,0,...pen.mons.splice(i,1));};
    g.famPlaces=()=>[7,8,9];g.familyKids=id=>id<9?[id+1]:[];g.famPool=()=>s.mons;
    storage.spiderEggKeepV1={on:true,back:false,fill};storage.spiderEggWishV1=[{t:'fam',fam:4,id:4,name:'小火龙'}];
    const keep=await start();for(let i=0;i<3;i++)await keep.tick();
    assert.ok(moved<=1,(fill?'补家族 ':'')+(shiny?'异色 ':'普通 ')+moved+' 次');
  }
});
test('普通蛋和没有愿望单时不为补家族拆队，无法保存借用记录时队伍不变',async()=>{
  const {s,g,c,heroes,start,storage}=wishParentWorld();
  const roll=g.fixedRoll;g.fixedRoll=()=>.9;
  const keeper=await start();await keeper.tick();assert.ok(!keeper.borrowing());assert.deepEqual(s.team,heroes);
  g.fixedRoll=roll;
  const set=c.chrome.storage.local.set;c.chrome.storage.local.set=async patch=>{
    if(patch.spiderEggParentLoansV1)throw Error('无法保存');
    return set(patch);
  };
  const again=await start();await again.tick();assert.deepEqual(s.team,heroes);assert.ok(!again.borrowing());
  c.chrome.storage.local.set=set;storage.spiderEggWishV1=[];const off=await start();await off.tick();
  assert.ok(!off.borrowing());assert.deepEqual(s.team,heroes);
});

test('任意专属队伍的异色亲代都能按真实蛋种匹配，不能按某几种队伍或某一物种放行',async()=>{
  const {c,g,s,ns,pen,ask,storage,start}=wishParentWorld();
  const pairs=[[409,408],[464,111],[291,290],[414,412],[687,686],[40,174],[426,425]];
  const keys=['candy','bloc','raid','zone:150','league:kanto','card','lend','other-slot'];
  s.team=['lead'];s.road=['lead'];s.teamSets={list:[],on:null};
  const parent=s.mons.find(x=>x.uid==='parent');
  for(const [species,egg] of pairs){
    g.PREVO[species]={from:egg};parent.id=species;
    for(const key of keys){
      s.eventTeams={[key]:['lead',parent.uid]};
      const state=ask('egg-state',{count:1,parents:true});
      const row=state.parents.find(x=>x.uid===parent.uid);
      assert.ok(row?.borrow,key);assert.equal(row.id,egg);assert.equal(state.taken[row.fam],undefined);
      assert.deepEqual(s.eventTeams[key],['lead','parent']);
    }
  }
  parent.id=409;s.eventTeams={candy:['parent'],bloc:['parent']};
  storage.spiderEggWishV1=[{t:'fam',id:408,fam:408,name:'头盖龙'}];
  const k=await start();await k.tick();assert.equal(pen.mons[1].mon.uid,'parent');
  pen.laid++;pen.eggs.push({id:408,uid:'result',shiny:true});
  s.eventTeams.candy=[];s.eventTeams.bloc=[];
  await k.tick();assert.deepEqual(s.eventTeams,{candy:['parent'],bloc:['parent']});assert.equal(k.borrowing(),false);
});
test('前一颗是普通蛋且没有空闲亲代时可以推进，预览不能把普通蛋算作异色愿望',async()=>{
  const {c,g,s,pen,start}=wishParentWorld();
  pen.mons=pen.mons.slice(0,1);
  g.canLay=m=>m.id===70062;
  g.fixedRoll=(type,k,n)=>k===29?.9:.015;
  g.toPension=uid=>{const i=s.mons.findIndex(m=>m.uid===uid);assert.ok(i>=0);
    const mon=s.mons.splice(i,1)[0];pen.mons.push({mon});return {mon}};
  const keep=await start();
  const data=await c.SpiderEggRequest({type:'mega-egg-read'});
  assert.ok(data.plan[0].advance);assert.equal(data.plan[0].wish,undefined);assert.equal(data.plan[1].wish,'小火龙');
  await keep.tick();assert.ok(keep.borrowing());assert.ok(pen.mons.some(row=>row.mon.uid==='parent'));
});
test('可许愿蛋种从可生蛋亲代反推，普通形态、继承形态及特殊蛋分别处理',()=>{
  const {g,ns,ask}=fixture();
  Object.assign(ns.CONFIG,{PENSION:{LAYS:{489:489,490:489}}});
  const origins=[351,35101,710,71001,71101,489,490,409,464];g.DITTO=132;
  g.DEX[35101]=g.DEX[351];g.DEX[71001]=g.DEX[710];g.DEX[71101]=g.DEX[711];
  g.PREVO={409:{from:408},464:{from:112},112:{from:111}};
  g.isLegend=id=>[489,490].includes(id);g.canLay=m=>origins.includes(m.id);
  ns.FORMS.eggOf=id=>[71001,71101].includes(id)?71001:null;
  ns.FORMS.baseOf=id=>id===35101?351:id;
  const catalog=ask('catalog').filter(x=>x.egg);
  const sources=id=>Array.from(catalog.find(x=>x.id===id).eggSources,x=>x.id);
  assert.deepEqual(sources(408),[409]);assert.deepEqual(sources(111),[464]);
  assert.deepEqual(sources(351),[35101]);assert.deepEqual(sources(489),[490]);
  assert.deepEqual(sources(71001),[71101]);assert.ok(!catalog.some(x=>x.id===35101||x.id===490));
});

test('盒子里的超级班基拉斯被多支专属队伍引用时，仍优先排第 4 颗幼基拉斯',async()=>{
  const {s,c,ns,g,pen,storage,start}=wishParentWorld();
  Object.assign(g.DEX,{72481:{...g.DEX[248],name:'超级班基拉斯'}});
  ns.FORMS.baseOf=id=>id===72481?248:id===70062?6:id;
  Object.assign(g.PREVO,{248:{from:247},247:{from:246},3:{from:2},2:{from:1}});
  const tyr={id:72481,uid:'tyr',level:100,rank:5,shiny:true,reg:'johto'};
  s.mons.push(tyr,{...tyr,id:3,uid:'grass'});
  Object.assign(s.eventTeams,{candy:['lead','tyr'],bloc:['tyr'],'zone:64602':['tyr']});
  g.fixedRoll=(key,k,index)=>index===0&&[pen.laid+3,pen.laid+21].includes(k)?.02:.5;
  storage.spiderEggWishV1=[[246,'幼基拉斯'],[1,'妙蛙种子'],[4,'小火龙']].map(([id,name])=>({t:'fam',id,fam:id,name}));
  await start();
  const view=await c.SpiderEggRequest({type:'mega-egg-read'});
  assert.equal(view.taken[246],undefined);assert.ok(view.borrowable.includes(246));
  assert.equal(view.plan[3].id,246);assert.equal(view.plan[3].move.uid,'tyr');assert.equal(view.plan[3].move.borrow,true);
  assert.equal(view.plan[21].id,1);assert.ok(s.mons.includes(tyr));
});

test('亲代资格以电脑和培育屋实物为准，同一只离开电脑后旧名单不能让它继续入选',()=>{
  const {s,pen,ask,g}=wishParentWorld();
  const parent=s.mons.find(m=>m.uid==='parent');
  const read=()=>ask('egg-state',{count:1,parents:true});
  const find=()=>read().parents.find(x=>x.uid===parent.uid);
  assert.equal(find().borrow,true);
  s.mons=s.mons.filter(m=>m!==parent);
  g.underMons=()=>[parent];assert.equal(find(),undefined);assert.match(read().taken[4].text,/地下通道/);
  g.underMons=()=>[];g.tradingMons=()=>[parent];assert.equal(find(),undefined);assert.match(read().taken[4].text,/交换/);
  s.mons.push(parent);assert.ok(find());assert.equal(read().taken[4],undefined);
  parent.lent=true;assert.equal(find(),undefined);parent.lent=false;
  s.mons=s.mons.filter(m=>m!==parent);pen.mons.push({mon:parent});
  assert.equal(find().inPen,true);assert.equal(find().borrow,false);
});
