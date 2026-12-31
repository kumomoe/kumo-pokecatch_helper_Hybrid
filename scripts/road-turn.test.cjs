'use strict';
// 路闪垫步：愿望单外的异色轮着抓
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..','蛛-pokecatch助手缝合版');
const ok={status:'success'},row=(id,tier,more={})=>({id,fam:id,name:'#'+id,tier,p:1,pf:1,places:1,capture:ok,berryKeys:[],collected:true,chapter:'图',route:'路'+id,...more});
async function world(settings,wishes=[]){
  const heard=[],store={spiderRoadPlanV1:{fallback:'skip',far:'farm',...settings},spiderRoadWishV1:wishes};
  const c={console,setTimeout,clearTimeout,Date,Promise,structuredClone,
    chrome:{storage:{local:{get:async keys=>Object.fromEntries([].concat(keys).filter(k=>k in store).map(k=>[k,structuredClone(store[k])])),set:async o=>{const changes=Object.fromEntries(Object.entries(o).map(([k,v])=>[k,{newValue:structuredClone(v)}]));Object.assign(store,structuredClone(o));for(const f of heard)f(changes,'local');}},onChanged:{addListener:f=>heard.push(f)}}},
    SpiderWish:{KEYS:{road:'spiderRoadWishV1'},TIER_RANK:{rare:0,uncommon:1,common:2},clean:x=>x||[],match:(wish,one)=>one.id===wish.id,label:w=>'愿'+w.id}};
  c.globalThis=c;c.window=c;vm.createContext(c);
  const points=[],rows={};
  c.PCTLive={now:{account:'甲',wildN:0,stock:{},buffMinutes:60},pace:4000,revision:'1',points:async()=>points.filter(x=>x.k>=c.PCTLive.now.wildN),info:async({k})=>({rows:rows[k]||[]}),timeKey:()=>'' ,call:async()=>[]};
  vm.runInContext(fs.readFileSync(path.join(root,'road-shiny/tracking/plan.js'),'utf8'),c);
  await c.PCTPlan.ready;
  let k=100;
  const add=(...list)=>{k+=100;points.push({k,at:Date.now()+k*4000,starf:''});rows[k]=list;return k;};
  const plan=async()=>{const list=await c.PCTPlan.update(true);return Array.from(list,x=>x.choice?.id??null);};
  // 打到这一场，遇到了 id
  const meet=async id=>{const entry=c.PCTPlan.list.find(x=>x.k>=c.PCTLive.now.wildN&&x.choice);c.PCTLive.now.wildN=entry.k+1;c.PCTPlan.turned(entry,id===null?undefined:{id:id??entry.choice.id});return entry.choice.id;};
  return {c,store,add,plan,meet};
}
const pool=()=>[row(16,'common'),row(19,'common'),row(41,'uncommon'),row(43,'uncommon'),row(132,'rare'),row(123,'rare')];

test('稀有的先各轮一次，再少见，再常见，一圈完了从头来；提前排好的几场也不重复',async()=>{
  const w=await world({});for(let i=0;i<7;i++)w.add(...pool());
  const list=await w.plan(),of=id=>pool().find(x=>x.id===id).tier;
  assert.deepEqual(list.map(of),['rare','rare','uncommon','uncommon','common','common','rare']);
  assert.equal(new Set(list.slice(0,6)).size,6);
});
test('轮到哪里记得住：重开以后接着轮；没遇到的不算轮过',async()=>{
  const w=await world({});for(let i=0;i<4;i++)w.add(...pool());
  await w.plan();const first=await w.meet();
  assert.equal(w.store.spiderRoadTurnV1.times[first],1);
  const [next]=await w.plan();assert.notEqual(next,first);
  await w.meet(null);assert.equal(w.store.spiderRoadTurnV1.times[next],undefined);
  assert.equal((await w.plan())[0],next);
});
test('会变成经验的、抓不住的跳到下一个；几乎必抓的排在碰运气的稀有前面',async()=>{
  const w=await world({});
  w.add(row(132,'rare',{capture:{status:'duplicate'}}),row(123,'rare',{capture:{status:'fail'}}),row(41,'uncommon'),row(16,'common'));
  w.add(row(132,'rare',{p:.2,pf:.2}),row(43,'uncommon'));
  assert.deepEqual(await w.plan(),[41,43]);
});
test('进化后的那只抓不住时，不把整个家族算成必抓',async()=>{
  const w=await world({});
  w.add(row(580,'rare',{p:.74,pf:1}),row(581,'rare',{fam:580,p:.26,pf:1,route:'路580',capture:{status:'fail'}}),row(41,'uncommon'));
  assert.deepEqual(await w.plan(),[41]);
});
test('不为它们吃星桃果这类；蔓莓果允许了才吃',async()=>{
  const star=row(132,'rare',{berryKeys:['starf-berry']}),razz=row(123,'rare',{capture:{status:'fail',berry:'razz-berry'}});
  const off=await world({starf:true});off.add(star,razz,row(16,'common'));assert.deepEqual(await off.plan(),[16]);
  const on=await world({starf:true,catch:true});on.add(star,razz,row(16,'common'));assert.deepEqual(await on.plan(),[123]);
});
test('愿望单和「抓没收集的」都排在轮换前面',async()=>{
  const wish=await world({},[{id:16}]);wish.add(...pool());wish.add(...pool().slice(1));const list=await wish.plan();
  assert.equal(list[0],16);assert.equal(wish.c.PCTPlan.list[0].choice.by,'wish');assert.equal(wish.c.PCTPlan.list[1].choice.by,'turn');
  const fresh=await world({fallback:'new'});fresh.add(...pool(),row(21,'common',{collected:false}));assert.deepEqual(await fresh.plan(),[21]);
});
test('关掉、不垫步，或者战斗正让给别的任务时，和原来一样不去抓',async()=>{
  const off=await world({turn:false});off.add(...pool());assert.deepEqual(await off.plan(),[null]);
  const near=await world({far:'none'});near.add(...pool());assert.deepEqual(await near.plan(),[null]);
  const away=await world({});away.add(...pool());away.c.PCTPlan.turning=false;assert.deepEqual(await away.plan(),[null]);
  away.c.PCTPlan.turning=true;assert.equal((await away.plan())[0]!==null,true);
  assert.equal(away.c.PCTPlan.settings.turn,true);
});
