'use strict';
// 蛋屋：双胞胎怎么算、哪颗要几阶的异色百变怪、托管只管百变怪和亲代
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', '蛛-pokecatch助手缝合版', name), 'utf8');
// 辅助的数值直接用配队数据里那份，就是游戏现在的
const kinds = JSON.parse(read('elite-engine/data/game_data.json')).config.PENSION.SUPPORTS;
const mon = (key, rank, more = {}) => ({uid: key + rank, id: key === 'eggs' ? 132 : 1, key, rank, name: key, ...key === 'eggs' && {shiny: true}, ...more});
const pool = [mon('eggs', 5), mon('find', 5), mon('hatch', 5), mon('seek', 5, {of: 'berry-sitrus'}), mon('juice', 5), mon('lift', 0), mon('geode', 5), mon('xp', 3), mon('xp', 1)], plainPal = {uid: 'pal', id: 132, key: '', rank: 0, name: '百变怪', shiny: false};
async function keeper(state, settings = {}, extra = () => undefined, more = {}) {
  const saved = {spiderEggKeepV1: {on: true, account: 'A', ...settings}, ...more}, did = [], doc = new EventTarget();
  doc.hidden = false;
  const c = {console, Date, Math, JSON, Promise, CustomEvent: class extends Event { constructor(type, {detail}) { super(type); this.detail = detail; } }, setTimeout, clearTimeout, setInterval() {}, document: doc,
    chrome: {storage: {local: {get: async () => saved, set: async patch => { Object.assign(saved, patch); }}, onChanged: {addListener() {}}}}};
  c.globalThis = c.window = c; vm.createContext(c);
  vm.runInContext(read('wishlist.js'), c);
  doc.addEventListener('spider-road-request', event => {
    const q = JSON.parse(event.detail);
    let data = extra(q, state) ?? [];
    if (q.cmd === 'aide-kinds') data = kinds;
    if (q.cmd === 'egg-state') data = {...state, ditto: !!state.layer || state.aides.some(x => x.ditto), room: state.mons.length < 4, full: false, next: Array.from({length: q.count}, (_, i) => ({k: i, roll: state.roll ?? .9, turn: 0}))};
    if (q.cmd === 'egg-do') {
      did.push(q); data = {ok: true};
      if (q.act === 'aide') { state.aides = state.aides.filter(x => x.uid !== q.out); state.aides.push({...pool.find(x => x.uid === q.uid), ditto: q.uid.startsWith('eggs'), left: 144e5}); }
      if (q.act === 'lay') state.layer = state.dittos.find(x => x.uid === q.uid);
      if (q.act === 'take') { if (state.layer?.uid === q.uid) state.layer = null; else state.mons = state.mons.filter(x => x.uid !== q.uid); }
    }
    doc.dispatchEvent(new c.CustomEvent('spider-road-result', {detail: JSON.stringify({ok: true, rid: q.rid, data})}));
  });
  vm.runInContext(read('egg-keeper.js'), c);
  await new Promise(resolve => setImmediate(resolve));
  return {k: c.SpiderEggKeeper, c, did, saved};
}
const world = (more = {}) => ({account: 'A', first: 0, bx: 0, berries: 10, speed: [{key: 'x', minutes: 5, have: 0}], sd: 1.25, sdBest: 1.25, twin: 0, slots: 4, aideSlots: 2, eggSlots: 4, left: 6e6, each: 144e5, hatch: 162e5, eggs: [], aides: [], layer: null, dittos: [plainPal], pool, parents: [], wishEggs: {}, mons: [{uid: 'g', id: 7, egg: 7, name: '杰尼龟', lays: true, level: 5}], base: {plain: 1 / 512, parent: 1 / 16}, rates: {plain: 1.25 / 512, parent: 1.25 / 16, berry: 2}, ...more});
test('托管不动辅助位：以前存过组合的也不换，只补上百变怪', async () => {
  const aides = [{...pool.find(x => x.key === 'geode'), left: 0}];
  for (const old of [{}, {combo: 'auto'}, {combo: 'hatch'}, {combo: 'own', own: ['eggs5', 'find5']}]) {
    const {did} = await (async () => { const w = await keeper(world({aides: [...aides]}), {...old, speed: true}); await w.k.tick(); return w; })();
    assert.deepEqual(did.map(x => [x.act, x.uid]), [['lay', 'pal']]);
  }
  const star = await keeper(world({dittos: [pool[0]]})); await star.k.tick(); assert.deepEqual(star.did.map(x => [x.act, x.uid]), [['lay', 'eggs5']]);
});
test('托管和练级都关着：以前版本留下的「原来在里面的几只」不再拿来清人，培育屋一只也不动', async () => {
  const mons = [{uid: 'n1', id: 248, name: '班基拉斯', shiny: true, lays: true, level: 80}, {uid: 'n2', id: 229, name: '黑鲁加', shiny: true, lays: true, level: 80}], star = {...pool[0], ditto: true, left: 36e5};
  const {k, did, saved} = await keeper(world({mons, aides: [star], dittos: []}), {on: false}); saved.spiderEggStayV1 = {account: 'A', before: ['a', 'b', 'c'], k: 0, name: 'x'};
  const again = await keeper(world({mons, aides: [star], dittos: []}), {on: false}, () => undefined, {spiderEggStayV1: saved.spiderEggStayV1});
  for (let i = 0; i < 3; i++) { await k.tick(); await again.k.tick(); } assert.deepEqual([did, again.did], [[], []]);
});
test('哪颗要几阶的异色百变怪：够用的最低那一阶；喂靛莓果也行的，和两样都要的，分开写', async () => {
  const {k} = await keeper(world()), sdRanks = kinds.eggs.v.slice(0, 6), base = {plain: 1 / 512, parent: 1 / 16}, rates = {...base, berry: 2};
  const at = roll => { const [x] = k.cellsOf({base, rates, sdRanks, sdBest: 1.25, next: [{k: 1, roll, turn: 0}]}); return [x.kind, x.need]; };
  assert.deepEqual(at(.99 / 16), ['sure', -1]);
  sdRanks.forEach((mult, rank) => { assert.deepEqual(at((mult - .001) / 16), ['pal', rank]); assert.deepEqual(at((mult - .001) / 8), ['berry', rank]); });
  assert.deepEqual(at(sdRanks[5] / 16), ['berry', -1]); assert.deepEqual(at(.99 / 8), ['berry', -1]); assert.deepEqual(at(sdRanks[5] / 8), ['', -1]);
});
test('愿望单「有图鉴但没留的家族」：只认那些家族；没有异色亲代，所以只排谁来下都闪的那颗', async () => {
  const {k, c} = await keeper(world()), wish = c.SpiderWish.clean([{t: 'rule', need: 'gone'}]);
  const p = (id, famGone, shiny) => ({uid: 'p' + id, id, fam: id, name: '第' + id, monName: '第' + id, shiny, tier: 'rare', inPen: false, collected: true, famGone});
  const plan = roll => k.decide({bx: 0, berries: 0, left: 0, each: 1, eggs: [], mons: [], parents: [p(1, false, true), p(4, true, false)], room: true, rates: {plain: 1 / 512, parent: 1 / 16, berry: 2}, next: [{k: 5, roll, turn: 0}]}, wish, {feed: false, keep: 0}, [])[0];
  assert.equal(plan(1 / 600).name, '第4'); assert.equal(plan(1 / 600).result, 'yes'); assert.equal(plan(1 / 40).name, '');
});
test('愿望单空着、下一颗能闪：普通百变怪直接拿下来；异色百变怪在辅助位上时，把会下蛋的请出来', async () => {
  const parent = {uid: 'g', id: 7, fam: 7, name: '杰尼龟', monName: '杰尼龟', shiny: true, inPen: true, tier: 'rare'}, next = q => q.cmd === 'hot' ? [] : undefined;
  const run = async more => { const state = world({parents: [parent], mons: [{uid: 'g', id: 7, egg: 7, name: '杰尼龟', shiny: true, lays: true, level: 5}], roll: .01, ...more}), w = await keeper(state, {}, next); await w.k.tick(); return w.did.map(x => [x.act, x.uid]); };
  assert.deepEqual(await run({layer: plainPal}), [['take', 'pal']]);
  assert.deepEqual(await run({aides: [{...pool[0], ditto: true, left: 36e5}]}), [['take', 'g']]);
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
test('许愿：手里有基拉祈就每天许，不看辅助位、没开托管也许；今天许过了、没有基拉祈就不许', async () => {
  const info = more => q => q.cmd === 'wish-state' ? {account: 'A', star: {id: 385}, left: 0, made: 3, rows: [], ...more} : q.cmd === 'wish-make' ? (assert.equal(q.made, 3), {ok: true, gift: {key: 'geode', t: 4, n: 1}}) : undefined;
  const said = async (settings, more) => { const {k} = await keeper(world(), {on: false, ...settings}, info(more)); await k.tick(); return k.log.some(x => /许愿得到/.test(x.text)); };
  assert.equal(await said({wish: true}), true); assert.equal(await said({wish: false}), false); assert.equal(await said({wish: true}, {left: 36e5}), false); assert.equal(await said({wish: true}, {star: null, left: null}), false);
});
