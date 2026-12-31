// 仅运行蛛自己的路闪函数，测试数据由本文件构造，不加载游戏或第三方插件。
'use strict';
const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = fs.readFileSync(path.join(__dirname, '../蛛-pokecatch助手缝合版/road-shiny/tracking/road-live.js'), 'utf8');
const section = (start, end) => {
  const a = source.indexOf(start), b = source.indexOf(end, a + 1);
  assert.ok(a >= 0 && b > a, start);
  return source.slice(a,b);
};
const api = {
  sum: xs => xs.reduce((a,b) => a+b, 0),
  phaseIn: () => 'day', weatherIn: (c,p,t) => t.weather,
  poolOf: c => c.pool
};
vm.runInNewContext(section('function familyAt(', 'function drawAt(') +
  '\n' + section('function phenomenonAt(', '// 幽灵要先拿到'), api);

function predict({kind = 'grass', type = 'wild', bonus, weather, branch, pick, level, boost, pool, evolutions, forms, dex} = {}) {
  const KINDS = {
    grass:{pool:{531:5,587:5,evolved:15,local:75}},
    dust:{pool:{529:5,530:1,evolved:15,local:79}},
    shadow:{pool:{580:5,581:1,evolved:15,local:79}},
    ripple:{pool:{594:5,evolved:15,local:80}}
  };
  const c = {
    pool:(pool || [1,4]).map(id => ({id, min:10, max:20, w:1})),
    ns:{
      CONFIG:{PHENOMENA:{KINDS}, STAGE_ODDS:[3,1,1], BUFF_BERRIES:{rare:{only:'rare'},dex:{mult:4}}},
      STORY:{regionOf:() => ({dex:[494,649]})},
      EVOLUTIONS:evolutions || {}, FORMS:{baseOf:id=>id,...forms}
    },
    g:{
      fixedRoll:(key,k,index) => {
        assert.equal(key, 'wildsp'); assert.equal(k, 100);
        const value = [0.6,0.5,branch,pick,level][index];
        assert.ok(Number.isFinite(value), '不应读取第 ' + index + ' 号值');
        return value;
      },
      isLegend:id => id === 144, tierOf:id=>({key:id===4?'rare':'common'})
    },
    s:{dex:{1:{regs:{unova:1}}}}
  };
  const rows = api.phenomenonAt(c, {ch:66,reg:'unova'}, {type,phenom:kind,phenomW:bonus,dex}, 100, {weather}, boost);
  return Array.from(rows, x => [x.id,x.p]);
}

test('合众四类现象使用独立候选，物品格和无现象格不产生野怪', () => {
  for (const [kind,id] of [['grass',531],['dust',529],['shadow',580],['ripple',594]]) {
    assert.deepEqual(predict({kind,branch:0.01}), [[id,1]]);
  }
  assert.deepEqual(predict({kind:'grass',branch:0.06}), [[587,1]]);
  assert.deepEqual(predict({kind:'dust',branch:0.055}), [[530,1]]);
  assert.deepEqual(predict({kind:'shadow',branch:0.055}), [[581,1]]);
  assert.deepEqual(predict({type:'item'}), []);
  assert.deepEqual(predict({kind:null}), []);
});

test('现象天气池按顺序追加，已有编号再次加权不能挤动中间分支', () => {
  const bonus = {fog:{511:5,531:5}};
  assert.deepEqual(predict({bonus,weather:'fog',branch:0.93}), [[511,1]]);
  assert.deepEqual(predict({bonus,weather:'fog',branch:0.99}), [[531,1]]);
  assert.deepEqual(predict({bonus,weather:'fog',branch:0.05}), [[587,1]]);
  assert.deepEqual(predict({bonus,weather:'clear',branch:0.93,pick:0.75,level:0}), [[4,1]]);
});

test('直接进化分支不依赖等级，过滤未开放世代和传说，无进化时回退首项', () => {
  const opts = {branch:0.15,pick:0.75};
  const evolutions = {1:[{to:2}],4:[{to:777},{to:144},{to:5,level:90}]};
  assert.deepEqual(predict({...opts,evolutions}), [[5,1]]);
  assert.deepEqual(predict({...opts,evolutions,pick:0}), [[2,1]]);
  assert.deepEqual(predict({branch:0.15}), [[531,1]]);
});

test('本地分支重新抽取物种和等级，并计算进化阶段、稀有果和谜芝果', () => {
  const opts = {branch:0.75,pick:0.3,level:0.95,evolutions:{1:[{to:2,level:18}]}};
  assert.deepEqual(predict(opts), [[1,0.75],[2,0.25]]);
  assert.deepEqual(predict({...opts,level:0}), [[1,1]]);
  assert.deepEqual(predict({...opts,boost:{rare:'rare'}}), [[4,1]]);
  assert.deepEqual(predict({...opts,evolutions:{},boost:{dex:'dex'}}), [[4,1]]);
  assert.deepEqual(predict({...opts,forms:{femaleHere:()=>9}}), [[9,1]]);
});
