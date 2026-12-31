'use strict';
// 蛋屋：组合怎么挑、双胞胎怎么算、辅助位怎么换
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = name => fs.readFileSync(path.join(__dirname, '..', '蛛-pokecatch助手缝合版', name), 'utf8');
// 辅助的数值直接用配队数据里那份，就是游戏现在的
const kinds = JSON.parse(read('elite-engine/data/game_data.json')).config.PENSION.SUPPORTS;
const mon = (key, rank, more = {}) => ({uid: key + rank, id: key === 'eggs' ? 132 : 1, key, rank, name: key, ...key === 'eggs' && {shiny: true}, ...more});
const pool = [mon('eggs', 5), mon('find', 5), mon('hatch', 5), mon('seek', 5, {of: 'berry-sitrus'}), mon('juice', 5), mon('lift', 0), mon('geode', 5), mon('xp', 3), mon('xp', 1)], plainPal = {uid: 'pal', id: 132, key: '', rank: 0, name: '百变怪', shiny: false};
function combos() { const c = {}; c.globalThis = c; vm.createContext(c); vm.runInContext(read('egg-combos.js'), c); return c.SpiderEggCombos; }
const player = (stock, more = {}) => ({kinds, pool, slots: 4, keep: 20, belue: 10, belueKeep: 5, speed: [5, 15, 30].map(minutes => ({minutes, have: stock})), ...more});
const keys = row => Array.from(row.pair, x => x.key);

test('自动挑：两个辅助位一起算，和把所有两只的搭法都试一遍一样好；禁了的不选；用不上的单独归一类', () => {
  const C = combos();
  for (const stock of [0, 60, 300, 3000]) for (const belue of [0, 10, 300]) {
    const input = player(stock, {belue}), rows = C.rank(input), top = C.choose(rows);
    let best = 0;
    for (const a of pool) for (const b of pool) if (!C.clash(kinds, a, b)) best = Math.max(best, C.yieldOf(kinds, {...input, aides: [a, b]}).shiny);
    assert.ok(top.out.shiny > best * .98, stock + '/' + belue + '：' + top.out.shiny + ' 比 ' + best);
  }
  const poor = C.rank(player(0)), rich = C.rank(player(3000, {belue: 300}));
  assert.ok(keys(C.choose(poor)).includes('find')); assert.deepEqual(keys(C.choose(rich)).sort(), ['eggs', 'hatch']);
  for (const key of ['find', 'seek', 'juice']) assert.ok(rich.find(x => x.key === key).idle, key);
  const banned = C.choose(C.rank(player(0, {ban: ['find']}))); assert.ok(!keys(banned).includes('find'));
  // 现在的只差一点就不换，免得来回倒
  const near = [{key: 'a', out: {shiny: 1.05}}, {key: 'b', out: {shiny: 1}}]; assert.equal(C.choose(near, 'b').key, 'b'); assert.equal(C.choose(near).key, 'a');
  // 只有一个辅助位也能用；没有百变怪时，只有异色百变怪那种能下蛋
  assert.ok(C.rank(player(0, {aideSlots: 1})).every(x => x.pair.length === 1)); assert.deepEqual(Array.from(C.rank(player(0, {ditto: false, pool: pool.filter(x => x.key !== 'eggs')})), x => !!x.why), Array(7).fill(true));
});
test('比克提尼让另一只高一级；差不多时留着现在放着的那只', () => {
  const C = combos(), one = aides => C.yieldOf(kinds, {...player(3000), aides});
  assert.equal(one([mon('eggs', 2), mon('lift', 0)]).odds, kinds.eggs.v[3] / 16); assert.equal(one([mon('eggs', 2)]).odds, kinds.eggs.v[2] / 16); assert.equal(one([]).odds, 1 / 16);
  assert.equal(one([mon('geode', 5), mon('copy', 0)]).geodes, 2 * 24 / kinds.geode.v[5]);
  const only = C.rank(player(0, {pool: [mon('geode', 5), mon('xp', 1), mon('money', 1)], here: ['money1']})).find(x => x.key === 'geode'); assert.deepEqual(keys(only), ['geode', 'money']);
});
test('放不到一起的写明原因，和游戏现在的规则一样', () => {
  const {clash} = combos(), of = (key, more) => mon(key, 0, more);
  assert.ok(clash(kinds, of('copy'), of('hatch'))); assert.equal(clash(kinds, of('copy'), of('geode')), '');
  assert.equal(clash(kinds, of('lift'), of('eggs')), ''); assert.ok(clash(kinds, of('lift'), of('away'))); assert.ok(clash(kinds, of('polish'), of('find'))); assert.equal(clash(kinds, of('polish'), of('geode')), '');
  // 谢米现在不用和百变怪一起放
  assert.equal(clash(kinds, of('spare'), of('xp')), ''); assert.ok(clash(kinds, of('hatch'), {...of('hatch'), uid: 'other'})); assert.equal(clash(kinds, of('xp'), {...of('xp'), uid: 'other'}), '');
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
test('托管：两个辅助位放自动挑的，普通百变怪放到它自己的位置；没到 4 小时的不动，只写还要等多久', async () => {
  const state = world(), {k, did} = await keeper(state, {speed: true, feed: true}); await k.tick();
  const list = did.map(x => [x.act, x.uid]), pair = keys(combos().choose(combos().rank({...player(0), speed: state.speed, belue: 10, belueKeep: 5, slots: 4, lay: 240, hatch: 270})));
  assert.deepEqual(list.slice(0, 2).map(x => x[0]), ['aide', 'aide']); assert.deepEqual(list.slice(0, 2).map(x => x[1].replace(/\d/, '')).sort(), pair.sort());
  if (!pair.includes('eggs')) assert.deepEqual(list[2], ['lay', 'pal']);
  const held = world({layer: plainPal, aides: [{...pool.find(x => x.key === 'geode'), left: 0}, {...pool.find(x => x.key === 'hatch'), left: 36e5}]}), want = {combo: 'own', own: ['geode5', 'find5'], speed: true, feed: true}, later = await keeper(held, want); await later.k.tick();
  assert.equal(later.did.length, 0); assert.match(later.k.note, /1 小时，才能把hatch换成find/);
  held.aides[1].left = 0; const free = await keeper(held, want); await free.k.tick(); assert.deepEqual(free.did.map(x => [x.uid, x.out]), [['find5', 'hatch5']]);
});
test('只有异色百变怪时：组合用不到它就放到百变怪的位置；组合要它就放辅助位，不再占那个位置', async () => {
  const star = pool[0], own = list => ({combo: 'own', own: list});
  const lay = await keeper(world({dittos: [star]}), own(['find5', 'hatch5'])); await lay.k.tick(); assert.deepEqual(lay.did.map(x => x.act), ['aide', 'aide', 'lay']);
  const aide = await keeper(world({dittos: [star]}), own(['eggs5', 'hatch5'])); await aide.k.tick(); assert.deepEqual(aide.did.map(x => [x.act, x.uid]), [['aide', 'eggs5'], ['aide', 'hatch5']]);
});
test('还没挑过组合的，自己放的辅助不动，只补上百变怪；挑了才换', async () => {
  const aides = () => [{...pool.find(x => x.key === 'geode'), left: 0}];
  const keep = await keeper(world({aides: aides()}), {combo: '', speed: true}); await keep.k.tick(); assert.deepEqual(keep.did.map(x => x.act), ['lay']);
  const pick = await keeper(world({aides: aides(), layer: plainPal}), {combo: 'train', speed: true}); await pick.k.tick(); assert.deepEqual(pick.did.map(x => x.uid), ['xp3', 'xp1']);
});
test('愿望单空着、下一颗能闪：普通百变怪直接拿下来；异色百变怪在辅助位上时，把会下蛋的请出来', async () => {
  const parent = {uid: 'g', id: 7, fam: 7, name: '杰尼龟', monName: '杰尼龟', shiny: true, inPen: true, tier: 'rare'}, next = q => q.cmd === 'hot' ? [] : undefined;
  const run = async more => { const state = world({parents: [parent], mons: [{uid: 'g', id: 7, egg: 7, name: '杰尼龟', shiny: true, lays: true, level: 5}], roll: .01, ...more}), w = await keeper(state, {combo: 'own', own: []}, next); await w.k.tick(); return w.did.map(x => [x.act, x.uid]); };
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
test('前一版存的组合：许愿改成自动挑，比克提尼那种改成异色百变怪', async () => {
  const now = async combo => { const {c} = await keeper(world(), {combo, ban: ['wish', 'find']}), {settings} = c.SpiderEggRequest({type: 'mega-egg-read'}); return [settings.combo, ...settings.ban]; };
  assert.deepEqual(await now('wish'), ['auto', 'find']); assert.deepEqual(await now('lift'), ['eggs', 'find']); assert.deepEqual(await now('hatch'), ['hatch', 'find']);
});
test('打开托管时一起选了组合，就用选的那种，不被原来的盖掉', async () => {
  const {c, saved} = await keeper(world(), {on: false, combo: 'auto'});
  await c.SpiderEggRequest({type: 'mega-egg-action', patch: {on: true, combo: 'geode', wish: true}});
  assert.equal(saved.spiderEggKeepV1.combo, 'geode'); assert.equal(saved.spiderEggKeepV1.on, true);
  await c.SpiderEggRequest({type: 'mega-egg-action', patch: {on: true}}); assert.equal(saved.spiderEggKeepV1.combo, 'geode');
});
