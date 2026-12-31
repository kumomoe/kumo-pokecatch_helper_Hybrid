'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const src = fs.readFileSync(path.join(__dirname, '..', '蛛-pokecatch助手缝合版', 'road-shiny', 'tracking', 'road-live.js'), 'utf8');
const start = src.indexOf('  function fallbackPool(');
const end = src.indexOf('  function buildPool(', start);
assert.ok(start >= 0 && end > start, '缺少备用遭遇池函数');
const fallback = vm.runInNewContext(src.slice(start, end) + '\nfallbackPool;', {
  sum: list => list.reduce((a,b) => a+b, 0),
  familyAt: (ctx, id, lv) => +id === 7 && lv >= 16 ? [7,8] : [id],
});

function draw({areas=['test'], node={}, rows={}, steps, band=[31,33], phase='night', weather=null, config={}, story={}, types={}, prev={}, indoor=false}) {
  const g = {
    isLegend: id => id === 150,
    DEX: Object.fromEntries(Array.from({length:605}, (_,id)=>[id,{types:types[id] || [],baby:id===172}])),
    PREVO:prev,
  };
  const ns = {
    STORY: {regionOf:()=>({key:'unova',dex:[494,649]}),firstChapterOf:()=>0,bandOf:()=>[21,22],levelAt:(_,lv)=>lv,
      CHAPTERS:[{steps:steps || [{areas}]}],RARE_WILD:{},RARE_SHARE:0.03,...story},
    ENCOUNTERS: rows,
    EVOLUTIONS: {},
    DAYTIME: {indoorArea: key => key==='hall'},
    WEATHER: {info:key=>key==='rain'?{encounters:{water:2,electric:0.5}}:{}},
    CONFIG: config,
  };
  const pool=fallback({ns,g},{ch:0,node:{bg:'pier',lv:band,areas,...node},indoor},phase,weather,{phase});
  return Array.from(pool, ({id,min,max,w})=>[id,min,max,w]);
}

test('帆巴吊桥的桥面遭遇可以进入候选',()=>{
  assert.deepEqual(draw({rows:{test:[[580,22,25,20,'bridge-spots']]}}),[[580,31,33,20]]);
});
test('保持原始重复顺序，排除不可出现条目，渔竿、冲浪与撞树权重不同',()=>{
  const entries=[[10,4,12,20,'old-rod'],[18,4,5,90,'walk'],[10,5,6,12,'surf'],[19,4,5,8,'headbutt'],[20,1,5,6,'gift'],[30,2,2,8,'static'],[172,2,4,3,'walk'],[150,2,7,1,'surf'],[17,9,100,20,'walk']];
  assert.deepEqual(draw({rows:{test:entries}}),[[10,31,33,3],[18,31,33,90],[10,31,33,6],[19,31,33,2]]);
  assert.equal(entries[0][3],20);
});
test('按预计时段取室外权重，室内使用分时最高值，整区只含定点时保留定点',()=>{
  const data={areas:['test','hall'],rows:{test:[[19,1,2,8,'walk',[7,6,1]],[25,3,4,5,'walk']],hall:[[26,1,2,3,'static',[2,8,3]]]},
    config:{TIME_WEIGHTS:{25:[2,1,0]}}};
  assert.deepEqual(draw(data),[[19,31,33,1],[26,31,33,8]]);
  assert.deepEqual(draw({...data,phase:'morning'}),[[19,31,33,7],[25,31,33,10],[26,31,33,8]]);
});
test('稀有追加按原池总量算，家族只拆分一次，缺失的幼体补在末尾',()=>{
  const rows={test:[[19,1,2,15,'walk'],[19,1,2,5,'walk']]};
  assert.deepEqual(draw({rows,prev:{19:{from:18}},story:{RARE_WILD:{test:[{id:7,share:0.1,final:0.25}]}}}),[[19,31,33,7.5],[19,31,33,5],[8,31,33,5],[18,31,33,7.5]]);
});
test('种类表应用天气、地区前置和条件加减，整章兜底不会重复加成',()=>{
  const types={7:['water'],8:['electric']};
  const config={CONDITIONAL_WILD:{DROP:.2,OFF:0,RULES:[{bg:'forest',when:['rain'],drop:[7],add:[[12,.5],[19,.9]]},{area:'test',only:true,when:['rain'],evolve:true,add:[[7,.25]]}]}};
  const rows={other:[[12,1,2,8,'walk']]};
  assert.deepEqual(draw({rows,types,steps:[{areas:['other']}],node:{species:[7,8,172],bg:'forest'},weather:'rain',config}),
    [[7,31,33,.4],[8,31,33,.5],[12,31,33,1.25],[8,31,33,.625]]);
  assert.deepEqual(draw({rows:{other:[[7,1,2,7,'walk']]},types,steps:[{areas:['other']}],weather:'rain',config}),[[7,21,22,7]]);
});
