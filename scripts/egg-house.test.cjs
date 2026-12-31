'use strict';
// 蛋屋：组合怎么挑、双胞胎怎么算、辅助位怎么换
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', '蛛-pokecatch助手缝合版', name), 'utf8');
const kinds = {
  eggs: {v: [1.03, 1.05, 1.08, 1.12, 1.18, 1.25, 1.3]}, hatch: {v: [265, 260, 250, 240, 230, 210, 210], two: [5, 7, 10, 13, 16, 20, 25]}, juice: {v: [.15, .3, .5, .75, 1.1, 1.75, 2.25], every: 20, max: 48},
  find: {each: 1, v: [60, 50, 40, 30, 20, 15, 12], odds: [[62, 28, 10], [58, 30, 12], [54, 31, 15], [50, 32, 18], [45, 33, 22], [38, 34, 28], [30, 35, 35]], shiny: [0, 0, 0, 1, 1.5, 2, 2.5]},
  seek: {each: 1, v: {'berry-sitrus': [180, 140, 105, 75, 48, 30, 24]}}, xp: {add: 1, v: [.05, .1, .15, .25, .35, .5, .65]}, geode: {each: 1, v: [20, 16, 12, 8, 6, 3.5, 3]}, copy: {v: 1}, wish: {v: 24}, spare: {v: [10]}, lift: {v: 1}, polish: {v: 1}
};
const mon = (key, rank, more = {}) => ({uid: key + rank, id: key === 'eggs' ? 132 : 1, key, rank, name: key, ...more});
const pool = [mon('eggs', 5, {shiny: true}), mon('find', 5), mon('hatch', 5), mon('seek', 5, {of: 'berry-sitrus'}), mon('juice', 5), mon('lift', 0), mon('wish', 5), mon('geode', 5), mon('xp', 3), mon('xp', 1)];
function combos() { const c = {}; c.globalThis = c; vm.createContext(c); vm.runInContext(read('egg-combos.js'), c); return c.SpiderEggCombos; }
const player = (stock, more = {}) => ({kinds, pool, pal: pool[0], sd: 1.25, slots: 4, keep: 20, belue: 10, belueKeep: 5, speed: [[5, stock], [15, stock], [30, stock]].map(([minutes, have]) => ({minutes, have})), ...more});

test('自动挑：没库存用捡果子的，果子用不完用吉利蛋；禁了的不选；用不上的单独归一类', () => {
  const C = combos(), poor = C.rank(player(0)), rich = C.rank(player(3000, {belue: 300}));
  assert.equal(C.choose(poor).key, 'find');
  assert.equal(C.choose(rich).key, 'hatch');
  // 加速果多、靛莓果少时，蛇纹熊捡的靛莓果一个换一只异色，还是它多
  assert.equal(C.choose(C.rank(player(3000))).key, 'find');
  for (const key of ['find', 'seek', 'juice']) assert.ok(rich.find(x => x.key === key).idle, key);
  assert.equal(C.choose(C.rank(player(0, {ban: ['find']}))).key, 'seek');
  assert.notEqual(C.choose(C.rank(player(3000, {belue: 300, ban: ['hatch']}))).key, 'hatch');
  // 现在的只差一点就不换，免得每 6 小时来回倒
  const near = [{key: 'a', lays: true, out: {shiny: 1.05}}, {key: 'b', lays: true, out: {shiny: 1}}];
  assert.equal(C.choose(near, 'b').key, 'b'); assert.equal(C.choose(near).key, 'a');
  // 只有一个辅助位、没有百变怪时都不能用
  assert.ok(C.rank(player(0, {aideSlots: 1})).every(x => x.why)); assert.ok(C.rank(player(0, {pal: null})).filter(x => x.lays).every(x => x.why));
});
test('放不到一起的写明原因：梦幻配基拉祈、比克提尼配普通百变怪、蒂安希配别的、谢米配别的', () => {
  const {clash} = combos(), of = (key, more) => mon(key, 0, more);
  assert.ok(clash(kinds, of('copy'), of('wish'))); assert.equal(clash(kinds, of('copy'), of('geode')), '');
  assert.ok(clash(kinds, of('lift'), of('eggs'))); assert.equal(clash(kinds, of('lift'), of('eggs', {shiny: true})), ''); assert.equal(clash(kinds, of('lift'), of('wish')), '');
  assert.ok(clash(kinds, of('polish'), of('find'))); assert.equal(clash(kinds, of('polish'), of('geode')), '');
  assert.ok(clash(kinds, of('spare'), of('xp'))); assert.ok(clash(kinds, of('hatch'), {...of('hatch'), uid: 'other'})); assert.equal(clash(kinds, of('xp'), {...of('xp'), uid: 'other'}), '');
});
async function keeper(state, settings = {}, extra = () => undefined) {
  const saved = {spiderEggKeepV1: {on: true, account: 'A', combo: 'auto', ...settings}}, did = [], doc = new EventTarget();
  doc.hidden = false;
  const c = {console, Date, Math, JSON, Promise, CustomEvent: class extends Event { constructor(type, {detail}) { super(type); this.detail = detail; } }, setTimeout, clearTimeout, setInterval() {}, document: doc,
    chrome: {storage: {local: {get: async () => saved, set: async patch => { Object.assign(saved, patch); }}, onChanged: {addListener() {}}}}};
  c.globalThis = c.window = c; vm.createContext(c);
  vm.runInContext(read('wishlist.js') + ';' + read('egg-combos.js'), c);
  doc.addEventListener('spider-road-request', event => {
    const q = JSON.parse(event.detail);
    let data = extra(q, state) ?? [];
    if (q.cmd === 'aide-kinds') data = kinds;
    if (q.cmd === 'egg-state') data = {...state, ditto: state.aides.some(x => x.ditto), room: state.mons.length < 4, full: false, next: Array.from({length: q.count}, (_, i) => ({k: i, roll: .9, turn: 0}))};
    if (q.cmd === 'egg-do') {
      did.push(q); data = {ok: true};
      if (q.act === 'aide') { state.aides = state.aides.filter(x => x.uid !== q.out); state.aides.push({...pool.find(x => x.uid === q.uid), ditto: q.uid.startsWith('eggs'), left: 216e5}); }
    }
    doc.dispatchEvent(new c.CustomEvent('spider-road-result', {detail: JSON.stringify({ok: true, rid: q.rid, data})}));
  });
  vm.runInContext(read('egg-keeper.js'), c);
  await new Promise(resolve => setImmediate(resolve));
  return {k: c.SpiderEggKeeper, c, did, saved};
}
const world = (more = {}) => ({account: 'A', first: 0, bx: 0, berries: 10, speed: [{key: 'x', minutes: 5, have: 0}], sd: 1.25, sdBest: 1.25, twin: 0, slots: 4, aideSlots: 2, eggSlots: 4, left: 6e6, each: 144e5, hatch: 162e5, eggs: [], aides: [], pool, parents: [], wishEggs: {}, mons: [{uid: 'g', id: 7, egg: 7, name: '杰尼龟', lays: true, level: 5}], base: {plain: 1 / 512, parent: 1 / 16}, rates: {plain: 1.25 / 512, parent: 1.25 / 16, berry: 2}, ...more});
test('辅助位：先放异色百变怪，再放自动挑的；没到 6 小时的不动，只写还要等多久', async () => {
  const state = world(), {k, did} = await keeper(state, {speed: true, feed: true});
  await k.tick();
  assert.deepEqual(did.map(x => [x.act, x.uid]), [['aide', 'eggs5'], ['aide', 'find5']]);
  const held = world({aides: [{...pool[0], ditto: true, left: 0}, {...pool[2], left: 36e5}]}), later = await keeper(held, {speed: true, feed: true});
  await later.k.tick();
  assert.equal(later.did.length, 0); assert.match(later.k.note, /1 小时，才能把hatch换成find/);
  held.aides[1].left = 0;
  const free = await keeper(held, {speed: true, feed: true}); await free.k.tick();
  assert.deepEqual(free.did.map(x => [x.uid, x.out]), [['find5', 'hatch5']]);
});
test('还没挑过组合的，第二个位置上自己放的不动；挑了才换', async () => {
  const aides = () => [{...pool[0], ditto: true, left: 0}, {...pool[7], left: 0}];
  const keep = await keeper(world({aides: aides()}), {combo: '', speed: true}); await keep.k.tick(); assert.equal(keep.did.length, 0);
  const pick = await keeper(world({aides: aides()}), {combo: 'wish', speed: true}, q => q.cmd === 'wish-state' ? {left: 1, rows: []} : undefined); await pick.k.tick(); assert.deepEqual(pick.did.map(x => x.uid), ['wish5']);
});
test('双胞胎：第二只会闪也算会闪；只有第二只差一点时要喂两个靛莓果', async () => {
  const {k, c} = await keeper(world()), wish = c.SpiderWish.clean([{t: 'fam', id: 4, fam: 4, name: '小火龙'}]);
  const parent = {uid: 'p', id: 4, fam: 4, name: '小火龙', monName: '小火龙', shiny: true, tier: 'rare', inPen: false};
  const rates = {plain: 1 / 512, parent: 1 / 16, berry: 2}, plan = (roll, twin, more) => k.decide({bx: 0, berries: 9, left: 0, each: 1, eggs: [], mons: [], parents: [parent], room: true, rates, next: [{k: 5, roll, turn: 0, twin: {k: 6, roll: twin}}], ...more}, wish, {feed: true, keep: 0}, [])[0];
  assert.equal(plan(.5, .03).result, 'yes'); assert.equal(plan(.5, .03).second, true); assert.equal(plan(.5, .03).name, '小火龙');
  assert.equal(plan(.1, .03).feed, false); assert.equal(plan(.5, .1).feed, true);
  assert.equal(plan(.5, .1, {berries: 1}).name, ''); assert.equal(plan(.5, .1, {berries: 1, bx: 1}).feed, true); assert.equal(plan(.5, .1, {bx: 2}).feed, false);
  const cells = k.cellsOf({base: {plain: 1 / 512, parent: 1 / 16}, sdBest: 1.25, rates, next: [{k: 5, roll: .03, turn: 0, twin: {k: 6, roll: .07}}, {k: 7, roll: .14, turn: 0}, {k: 8, roll: .2, turn: 0}]});
  assert.deepEqual(Array.from(cells, x => [x.n, x.kind, !!x.twin]), [[1, 'sure', false], [2, 'pal', true], [3, 'berry', false], [4, '', false]]);
});
test('许愿：到点就许；比克提尼能换来至尊晶洞或必闪蛋时先等它放上', async () => {
  const aides = [{...pool[0], ditto: true, left: 0}, {...pool[6], left: 0}], info = more => q => q.cmd === 'wish-state' ? {left: 0, made: 3, helper: pool[5], helperIn: false, rows: [{n: 4, own: {key: 'rare-candy'}, up: {key: 'geode', t: 4}}], ...more} : q.cmd === 'wish-make' ? {ok: true, gift: {key: 'geode', t: 4, n: 1}} : undefined;
  const boost = await keeper(world({aides: [...aides]}), {combo: 'wish', wish: true, boost: true}, info()); await boost.k.tick();
  assert.deepEqual(boost.did.map(x => [x.uid, x.out]), [['lift0', 'eggs5']]);
  const plain = await keeper(world({aides: [...aides]}), {combo: 'wish', wish: true}, info()); await plain.k.tick();
  assert.equal(plain.did.length, 0); assert.ok(plain.k.log.some(x => /许愿得到/.test(x.text)));
});
test('打开托管时一起选了组合，就用选的那种，不被原来的盖掉', async () => {
  const {c, saved} = await keeper(world(), {on: false, combo: 'auto'});
  await c.SpiderEggRequest({type: 'mega-egg-action', patch: {on: true, combo: 'wish', wish: true}});
  assert.equal(saved.spiderEggKeepV1.combo, 'wish'); assert.equal(saved.spiderEggKeepV1.on, true);
  await c.SpiderEggRequest({type: 'mega-egg-action', patch: {on: true}}); assert.equal(saved.spiderEggKeepV1.combo, 'wish');
});
