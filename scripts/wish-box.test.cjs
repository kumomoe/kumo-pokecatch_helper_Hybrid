'use strict';
// 路闪和孵蛋愿望单「盒子里没有的闪」：一家每种都要能有一只，进化能得到的也算，缺几只抓几只
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const DIR = path.join(__dirname, '..', '蛛-pokecatch助手缝合版');
const read = name => fs.readFileSync(path.join(DIR, name), 'utf8').replace(/\r\n/g, '\n');
const cut = (name, from, to) => { const text = read(name), i = text.indexOf(from), j = text.indexOf(to, i + from.length); assert.ok(i >= 0 && j > i, from); return text.slice(i, j); };
const wishes = () => { const c = vm.createContext({document: {createElement: () => ({})}}); c.globalThis = c; vm.runInContext(read('wishlist.js'), c); return c.SpiderWish; };
const rule = need => ({t: 'rule', need, reg: '', tier: '', type: ''});

test('以前加的「有图鉴但没留的家族」换成新规则，两条并成一条；路闪和孵蛋一样', () => {
  const W = wishes(); assert.deepEqual([...W.clean([rule('dex'), rule('gone'), rule('box')])].map(x => x.need), ['dex', 'box']);
  assert.equal(W.label(W.clean([rule('gone')])[0]), '盒子里没有的闪'); assert.match(W.label(W.clean([{...rule('box'), type: 'grass'}])[0]), /^.*属性，盒子里没有的闪$/);
});
test('看还差几只，不看图鉴：差的去抓，补齐了的不抓', () => {
  const W = wishes(), [wish] = W.clean([rule('gone')]), row = (boxGain, more) => ({id: 43, fam: 43, collected: true, boxGain, ...more});
  assert.equal(W.match(wish, row(3)), true); assert.equal(W.match(wish, row(0)), false); assert.equal(W.match(wish, row(1, {collected: false, famNew: true})), true);
});
// 照游戏的样子：走路草 43→44→45/182；皮丘 172→25→26；幼基拉斯 246→247→248（有 Mega）；洛托姆 479 和家电 47901 互不相干；
// 粉蝶虫 664→665→666，花纹 66601～66603 只有前两种在这个时区；豆豆鸽 519→520→521，雌的 52101；轻飘飘 592→593，雌的 59201→59301
const KIDS = {43: [44], 44: [45, 182], 172: [25], 25: [26], 246: [247], 247: [248], 664: [665], 665: [666], 519: [520], 520: [521], 592: [593], 59201: [59301]};
const LIST = [[47901, 479], [66601, 666], [66602, 666], [66603, 666], [52101, 521, true], [59201, 592, true], [59301, 593, true], [72481, 248, false, true], [35101, 351, false, false, ['sun']], [35102, 351, false, false, ['rain']]].map(([id, base, female, mega, weather]) => ({id, base, female, mega, weather}));
const UP = Object.fromEntries(Object.entries(KIDS).flatMap(([from, to]) => to.map(id => [id, Number(from)]))), baseOf = id => LIST.find(x => x.id === id)?.base ?? id, isMega = id => !!LIST.find(x => x.id === id)?.mega, root = id => { let at = isMega(id) ? baseOf(id) : id; while (UP[at]) at = UP[at]; return at; };
const tree = id => [id, ...(KIDS[id] || []).flatMap(tree)];
function gain(held, trading = []) {
  const c = vm.createContext({famOf: (_, id) => root(id), roadName: () => '', dexReg: () => '', hasShiny: () => true, entryCollected: () => true, famShiny: () => true, megaIds: () => new Set()});
  vm.runInContext(cut('road-shiny/tracking/road-live.js', '  /* 「盒子里没有的闪」：', '  /* 抓到这只异色，地区异色图鉴能多点亮几种') + cut('road-shiny/tracking/road-live.js', '  function openFamilySlots', '  // 按游戏实际蛋种分组'), c);
  const mon = x => typeof x === 'object' ? x : {id: x, shiny: true}, g = {ownedMons: () => held.map(mon), tradingMons: () => trading.map(mon), tierOf: () => null, DEX: new Proxy({}, {get: () => ({types: []})}), familyKids: id => KIDS[id] || [], famPlaces: id => [...tree(root(id)), ...root(id) === 246 ? [72481] : []]};
  const ctx = {g, s: {dex: {}}, ns: {FORMS: {LIST, isMega, baseOf, vivillonPool: () => [66601, 66602]}}};
  const each = (...ids) => ids.map(id => vm.runInContext('describe', c)(ctx, id).boxGain);
  each.egg = (...ids) => ids.map(id => vm.runInContext('eggGain', c)(ctx, id));
  return each;
}
test('只有一只走路草：再抓三只，一共四只；抓回来一只少一只，四只就够', () => {
  assert.deepEqual([1, 2, 3, 4].map(n => gain(Array(n).fill(43))(43)[0]), [3, 2, 1, 0]); assert.deepEqual(gain(Array(4).fill(43))(43, 44, 45, 182), [0, 0, 0, 0]); assert.deepEqual(gain([])(43, 44, 45), [4, 3, 1]);
});
test('走路草、霸王花、美丽花都有：还差一只，走路草臭臭花都行；四种齐了一只不抓', () => {
  assert.deepEqual(gain([43, 45, 182])(43, 44, 45, 182), [1, 1, 0, 0]); assert.deepEqual(gain([43, 44, 45, 182])(43, 44, 45, 182), [0, 0, 0, 0]);
});
test('进化回不去的不算：只有霸王花时去抓前面的；缺皮丘时，野外的皮卡丘补不上就不抓', () => {
  assert.deepEqual(gain([45])(43, 44, 45), [3, 2, 0]); assert.deepEqual(gain([25, 26])(25, 26, 172), [0, 0, 1]);
});
test('洛托姆和家电互相变不了：各缺各的，本体抓一只就够', () => {
  assert.deepEqual(gain([])(479, 47901), [1, 1]); assert.deepEqual(gain([479])(479, 47901), [0, 1]); assert.deepEqual(gain([479, 479, 47901])(479, 47901), [0, 0]);
});
test('彩粉蝶：只算这个时区能进化出来的花纹，别的花纹碰到了才算；花纹变不回粉蝶虫', () => {
  assert.deepEqual(gain([])(664, 665, 66601, 66603, 666), [4, 3, 1, 1, 1]); assert.deepEqual(gain([664, 665, 66601])(664, 66601, 66602, 66603), [1, 0, 1, 1]); assert.deepEqual(gain([664, 665, 66601, 66602])(664, 665, 66601, 66602, 66603), [0, 0, 0, 0, 1]); assert.deepEqual(gain([66601])(664), [3]);
});
test('分雌雄的：进化时才分的算在一起，一抓到就分好的各算各的', () => {
  assert.deepEqual(gain([])(519, 521, 52101), [4, 1, 1]); assert.deepEqual(gain([519, 520, 52101])(519, 521, 52101), [1, 1, 0]); assert.deepEqual(gain([592, 593])(592, 593, 59201, 59301), [0, 0, 2, 1]);
});
test('手里的都算：培育屋、地下、挂着交换的；好友借来的和普通的不算；存成 Mega 样子的当本体，Mega 不另算一种', () => {
  assert.deepEqual(gain([{id: 43}, {id: 43, shiny: true, lent: 1}])(43), [4]); assert.deepEqual(gain([], [43])(43), [3]); assert.deepEqual(gain([246, 247, 72481])(246, 247, 248), [0, 0, 0]);
});
test('蛋：孵出来才定的样子都算上，飘浮泡泡看天气、轻飘飘分雌雄；别的和路闪一样', () => {
  assert.deepEqual(gain([]).egg(43, 351, 592), [4, 3, 4]); assert.deepEqual(gain([45]).egg(43), [3]); assert.deepEqual(gain([351, 35101]).egg(351), [1]); assert.deepEqual(gain([351, 35101, 35102, 592, 593, 59201, 59301]).egg(351, 592), [0, 0]); assert.deepEqual(gain([479]).egg(47901), [1]);
});
