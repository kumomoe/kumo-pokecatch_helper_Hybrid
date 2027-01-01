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
  const {k} = await keeper(world()), sdRanks = kinds.eggs.v, base = {plain: 1 / 512, parent: 1 / 16}, rates = {...base, berry: 2};
  const at = roll => { const [x] = k.cellsOf({base, rates, sdRanks, sdBest: 1.25, next: [{k: 1, roll, turn: 0}]}); return [x.kind, x.need]; };
  assert.deepEqual(at(.99 / 16), ['sure', -1]);
  sdRanks.forEach((mult, rank) => { assert.deepEqual(at((mult - .001) / 16), ['pal', rank]); assert.deepEqual(at((mult - .001) / 8), ['berry', rank]); });
  // 第 7 档是五阶的再加比克提尼，以前漏了，写成「不闪」
  assert.equal(sdRanks.length, 7); assert.deepEqual(at(sdRanks[6] / 16), ['berry', -1]); assert.deepEqual(at(.99 / 8), ['berry', -1]); assert.deepEqual(at(sdRanks[6] / 8), ['', -1]);
});
test('愿望单「盒子里没有的闪」：差几只孵几只，孵化器里等着的和前面排好的闪蛋也算有了；不差的不孵', async () => {
  const {k, c} = await keeper(world()), wish = c.SpiderWish.clean([{t: 'rule', need: 'gone'}]);
  const p = (id, boxGain, more) => ({uid: 'p' + id, id, fam: id, name: '第' + id, monName: '第' + id, shiny: true, tier: 'rare', inPen: false, collected: true, boxGain, ...more});
  const plan = (parents, roll = 1 / 40, eggs = [], n = 5) => Array.from(k.decide({bx: 0, berries: 0, left: 0, each: 1, eggs, mons: [], parents, room: true, rates: {plain: 1 / 512, parent: 1 / 16, berry: 2}, next: Array.from({length: n}, (_, i) => ({k: i, roll, turn: 0}))}, wish, {feed: false, keep: 0}, []), x => x.name);
  assert.deepEqual(plan([p(1, 0), p(4, 3)]), ['第4', '第4', '第4', '', '']); assert.deepEqual(plan([p(4, 3)], 1 / 40, [{fam: 4, shiny: true}, {fam: 4, shiny: false}]), ['第4', '第4', '', '', '']);
  // 两家都缺的轮着来；家族放满、会换成糖的不孵
  assert.deepEqual(plan([p(1, 2), p(4, 2)]), ['第1', '第4', '第1', '第4', '']); assert.deepEqual(plan([p(4, 3, {dup: true})]), ['', '', '', '', '']);
  // 没有异色亲代的，只有谁来下都闪的那颗才能孵到
  assert.deepEqual(plan([p(4, 1, {shiny: false})], 1 / 600, [], 1), ['第4']); assert.deepEqual(plan([p(4, 1, {shiny: false})], 1 / 40, [], 1), ['']);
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
// 自动上闪百和比克提尼：game 记着游戏那边收到了什么，辅助位跟着变
const VIC = {uid: 'vic', id: 494, key: 'lift', rank: 0, name: '比克提尼'}, lucky = {uid: 'lucky', id: 113, key: 'hatch', kind: 'hatch', rank: 2, name: '吉利蛋', left: 0}, cat = {uid: 'cat', id: 52, key: 'money', kind: 'money', rank: 1, name: '喵喵', left: 0};
const DAD = {uid: 'p', id: 7, fam: 7, name: '杰尼龟', monName: '杰尼龟', shiny: true, tier: 'rare', inPen: true}, WISHED = {spiderEggWishV1: [{t: 'fam', id: 7, fam: 7, name: '杰尼龟'}]};
function lifts(more = {}) {
  const game = [], state = world({layer: plainPal, sd: 1, rates: {plain: 1 / 512, parent: 1 / 16, berry: 2}, sdRanks: kinds.eggs.v, aides: [{...lucky}, {...cat}], pool: [pool[0], VIC], parents: [DAD], mons: [{uid: 'p', id: 7, egg: 7, name: '杰尼龟', shiny: true, lays: true, level: 5}], roll: 1.28 / 8, ...more});
  const reply = q => {
    if (q.cmd !== 'egg-aide' && q.cmd !== 'egg-hold') return q.cmd === 'hot' ? [] : undefined;
    game.push(q); if (q.cmd === 'egg-hold') return {ok: true}; if (q.phase === 'check') return {ok: true, out: q.out};
    if (q.phase === 'in') { q.put.forEach((uid, i) => { const mon = state.pool.find(x => x.uid === uid), row = {...mon, kind: mon.key, ditto: mon.key === 'eggs', left: 144e5}, at = state.aides.findIndex(x => x.uid === q.out[i]); if (at < 0) state.aides.push(row); else state.aides[at] = row; }); state.sd = 1.3; state.rates = {plain: 1.3 / 512, parent: 1.3 / 16, berry: 2}; return {ok: true}; }
    state.aides = [{...lucky}, {...cat}]; state.sd = 1; return {ok: true, changed: false};
  };
  return {state, game, reply, start: (settings = {}, saved = {}) => keeper(state, {feed: true, boost: true, ...settings}, reply, {...WISHED, ...saved})};
}
const phases = list => list.filter(q => q.cmd === 'egg-aide').map(q => q.phase);
test('自动上闪百：默认不动；打开以后只为愿望单要的那颗换，先存好原来的两只，锁满了换回', async () => {
  const off = lifts(); await (await off.start({boost: undefined})).k.tick(); assert.deepEqual(phases(off.game), []);
  const w = lifts(), {k, saved, did} = await w.start(); await k.tick();
  const put = w.game.find(q => q.phase === 'in'); assert.deepEqual([...put.put].sort(), ['eggs5', 'vic']); assert.deepEqual([...put.out].sort(), ['cat', 'lucky']);
  const run = saved.spiderEggBoostRunV1.A; assert.deepEqual([...run.out].sort(), ['cat', 'lucky']); assert.equal(run.sd, 1); assert.deepEqual([...w.game.filter(q => q.cmd === 'egg-hold').at(-1).uids], [...run.out]); assert.ok(did.some(x => x.act === 'feed'));
  // 还锁着时一直不换回；能动了、后面也用不着了才换
  w.state.roll = .9; await k.tick(); assert.ok(!phases(w.game).includes('back'));
  for (const x of w.state.aides) x.left = 0;
  const again = await keeper(w.state, {on: false, boost: true}, w.reply, {...WISHED, spiderEggBoostRunV1: saved.spiderEggBoostRunV1}); await again.k.tick();
  assert.equal(phases(w.game).at(-1), 'back'); assert.equal(Object.keys(again.saved.spiderEggBoostRunV1).length, 0); assert.deepEqual(w.game.at(-1).uids, []);
});
test('自动上闪百：喂果就够、不合愿望单、没有异色百变怪的都不换；没开喂果又只差一档时只上闪百，留着吉利蛋', async () => {
  const none = async (more, settings) => { const w = lifts(more); await (await w.start(settings)).k.tick(); return phases(w.game); };
  assert.deepEqual(await none({roll: .99 / 8}), []); assert.deepEqual(await none({parents: [{...DAD, id: 1, fam: 1}], mons: [{uid: 'z', id: 1, egg: 1, name: 'z', shiny: true, lays: true, level: 5}]}), []); assert.deepEqual(await none({pool: [VIC]}), []); assert.deepEqual(await none({roll: 1.31 / 8}), []);
  const one = lifts({roll: 1.24 / 16}); await (await one.start({feed: false})).k.tick(); const put = one.game.find(q => q.phase === 'in'); assert.deepEqual(put.put, ['eggs5']); assert.deepEqual(put.out, ['cat']);
});
test('自动上闪百：梦幻不能和闪百放在一起，就换下梦幻；空位放不进去也一样。怎么换都放不下的不换', async () => {
  const mew = {uid: 'mew', id: 151, key: 'copy', kind: 'copy', rank: 0, name: '梦幻', left: 0}, doll = {uid: 'doll', id: 531, key: 'xp', kind: 'xp', rank: 5, name: '差不多娃娃', left: 0};
  const run = async more => { const w = lifts({roll: 1.24 / 8, aideSlots: 2, ...more}); await (await w.start()).k.tick(); const put = w.game.find(q => q.phase === 'in'); return put ? [Array.from(put.put), Array.from(put.out)] : null; };
  assert.deepEqual(await run({aides: [doll, mew], sits: {eggs5: ['mew'], vic: []}}), [['eggs5'], ['mew']]);
  assert.deepEqual(await run({aides: [mew], sits: {eggs5: ['mew'], vic: []}}), [['eggs5'], ['mew']]);
  assert.deepEqual(await run({aides: [doll], sits: {eggs5: ['', 'doll'], vic: ['']}}), [['eggs5'], ['']]);
  assert.equal(await run({aides: [doll, mew], sits: {eggs5: [], vic: []}, pool: [pool[0]]}), null);
});
test('排班表写明手里的闪百够不够：不用开关也算得出来，闪不了的不写', async () => {
  const could = async (more, settings = {boost: false}) => { const {c} = await lifts(more).start({on: false, ...settings}), view = await c.SpiderEggRequest({type: 'mega-egg-read'}); return view.plan?.[0].could && {...view.plan[0].could}; };
  assert.deepEqual(await could({roll: 1.24 / 8}), {name: '杰尼龟', by: 'Ⅴ 阶闪百'}); assert.deepEqual(await could({roll: 1.28 / 8}), {name: '杰尼龟', by: 'Ⅴ 阶闪百加比克提尼'});
  assert.equal(await could({roll: 1.31 / 8}), undefined); assert.equal(await could({roll: .99 / 16}), undefined); assert.equal(await could({roll: 1.24 / 8, pool: [VIC]}), undefined);
});
test('自动上闪百：原来的还锁着就等，快下来时才停住；说了不等就照常下', async () => {
  const locked = [{...lucky, left: 7e6}, {...cat}], far = lifts({aides: locked}), a = await far.start(); await a.k.tick(); assert.match(a.k.note, /等辅助位的吉利蛋能换/); assert.deepEqual(a.did, []); assert.deepEqual(phases(far.game), []);
  const near = lifts({aides: locked, left: 1e5}), b = await near.start(); await b.k.tick(); assert.deepEqual(b.did.map(x => [x.act, x.uid]), [['take', 'pal']]);
  const go = lifts({aides: locked}), d = await go.start(); await d.k.tick(); await d.c.SpiderEggRequest({type: 'mega-egg-skip'}); assert.doesNotMatch(d.k.note, /等辅助位/); assert.deepEqual(phases(go.game), []);
});
test('收蛋带上差不多娃娃：换上、打开、换回一口气做完；两颗都拿到自动关；带不了就照常打开', async () => {
  const run = async ({settings = {on: false}, kinds: list, fail = false, saved = {}} = {}) => {
    const eggs = [{uid: 'e1', ready: true, fam: 1}, {uid: 'e2', ready: true, fam: 2}], state = world({eggs, layer: plainPal}), said = [], rows = list || [{shiny: false, n: 3, need: 25, got: false, uid: 'a', inside: ''}, {shiny: true, n: 0, need: 25, got: false, uid: 'b', inside: ''}];
    const reply = q => { if (!/^nurse|^hot|^egg-do/.test(q.cmd)) return undefined; if (q.cmd === 'hot') return []; if (q.cmd === 'egg-do') { if (q.act === 'hatch') { said.push('开' + q.uid); state.eggs = state.eggs.filter(x => x.uid !== q.uid); rows.forEach(x => x.n++); } return undefined; }
      said.push(q.cmd); if (q.cmd === 'nurse-state') { said.pop(); return {account: 'A', busy: '', open: true, kinds: structuredClone(rows), order: ['g'], lay: 'pal', ripe: state.eggs.map(x => x.uid)}; } return q.cmd === 'nurse-in' ? {ok: !fail, text: '腾不出来'} : {ok: true, text: '', kinds: structuredClone(rows)}; };
    const w = await keeper(state, settings, reply, {spiderEggNurseV1: {on: true}, ...saved}); await w.k.tick(); return {said, ...w};
  };
  const one = await run(); assert.deepEqual(one.said, ['nurse-in', '开e1', '开e2', 'nurse-back']); assert.equal(one.saved.spiderEggNurseRunV1, null); assert.match(one.k.log[0].text, /打开了 2 颗蛋，普通 \+2，异色 \+2/);
  assert.deepEqual((await run({settings: {on: true}})).said.slice(0, 4), ['nurse-in', '开e1', '开e2', 'nurse-back']);
  const got = [{shiny: false, n: 25, need: 25, got: true, uid: '', inside: ''}, {shiny: true, n: 25, need: 25, got: true, uid: '', inside: ''}], all = await run({kinds: got}); assert.deepEqual(all.said, []); assert.equal(all.saved.spiderEggNurseV1.on, false);
  const full = await run({settings: {on: true}, fail: true}); assert.deepEqual(full.said.slice(0, 2), ['nurse-in', '开e1']);
  // 收到一半网页没了：关着也先换回来
  const back = await run({saved: {spiderEggNurseV1: {on: false}, spiderEggNurseRunV1: {account: 'A', before: ['g'], lay: 'pal', kinds: [{n: 0}, {n: 0}], at: 1}}}); assert.deepEqual(back.said, ['nurse-back']); assert.equal(back.saved.spiderEggNurseRunV1, null);
});
test('抽到全部升级那次先换上四只：默认开，关掉就照现在寄放的升；日志写明升了谁', async () => {
  const run = async raise => { let sent; const {k} = await keeper(world(), {on: false, wish: true, ...raise !== undefined && {raise}}, q => q.cmd === 'wish-state' ? {account: 'A', star: {id: 385}, left: 0, made: 3, rows: []} : q.cmd === 'wish-make' ? (sent = q.raise, {ok: true, gift: {key: 'levels', n: 100}, ...q.raise && {lifted: [{name: '甲', shiny: true, from: 20, level: 100}]}}) : undefined); await k.tick(); return [sent, k.log.find(x => /许愿得到/.test(x.text)).text]; };
  const [on, text] = await run(); assert.equal(on, true); assert.match(text, /先换上异色甲 20→100 级，已经换回原来的/); const [off, plain] = await run(false); assert.equal(off, false); assert.doesNotMatch(plain, /换上/);
});

/* ---------- 第 11.5 版：蛋屋和练级 ---------- */
const rates = {plain: 1 / 512, parent: 1 / 16, berry: 2}, wishOf = c => c.SpiderWish.clean([{t: 'fam', id: 4, fam: 4, name: '小火龙'}, {t: 'fam', id: 7, fam: 7, name: '杰尼龟'}]);
const shinyOf = (id, name) => ({uid: 'p' + id, id, fam: id, name, monName: name, shiny: true, tier: 'rare', inPen: false});
const room = more => ({bx: 0, berries: 0, left: 0, each: 1, eggs: [], mons: [], parents: [shinyOf(4, '小火龙'), shinyOf(7, '杰尼龟')], room: true, rates, ...more});
test('双胞胎第二只闪的也算有了：不再给同一家族；两颗都不用喂果时取谁下都闪的那颗', async () => {
  const {k, c} = await keeper(world()), wish = wishOf(c), set = {feed: false, keep: 0};
  const egg = two => ({uid: 'e', id: 4, fam: 4, shiny: false, two: {shiny: two}});
  assert.equal(k.decide(room({eggs: [egg(true)], next: [{k: 5, roll: .03, turn: 0}]}), wish, set, [])[0].name, '杰尼龟');
  assert.equal(k.decide(room({eggs: [egg(false)], next: [{k: 5, roll: .03, turn: 0}]}), wish, set, [])[0].name, '小火龙');
  // 一次来两只闪的，也只占这一家
  assert.deepEqual(Array.from(k.decide(room({next: [{k: 5, roll: .03, turn: 0, twin: {k: 6, roll: .04}}, {k: 7, roll: .03, turn: 0}]}), wish, set, []), x => x.name), ['小火龙', '杰尼龟']);
  const plain = {...shinyOf(4, '小火龙'), shiny: false}, row = k.decide(room({parents: [plain], next: [{k: 5, roll: .03, turn: 0, twin: {k: 6, roll: .001}}]}), wish, set, [])[0];
  assert.deepEqual([row.level, row.second, row.name], ['any', true, '小火龙']);
});
test('愿望单空着：手里有异色亲代、不喂果就能闪的也停下；没有异色亲代又没允许喂果的照常下', async () => {
  const {k} = await keeper(world()), at = (parents, feed) => k.decide(room({parents, next: [{k: 5, roll: 1 / 300, turn: 0}]}), [], {feed, keep: 0}, [])[0].hold;
  assert.equal(at([shinyOf(4, '小火龙')], false), true); assert.ok(!at([{...shinyOf(4, '小火龙'), shiny: false}], false));
});
test('下蛋时间：热带龙攒着的加成算进去，一次用掉一份，走着走着还会再攒', async () => {
  const {k} = await keeper(world()), H = 36e5, state = {left: 4 * H, each: 4 * H, hatch: H, eggs: [], eggSlots: 99, speed: [{key: 'big', minutes: 60, have: 4}]};
  const at = (juice, count = 2) => Array.from(k.timeline({...state, juice}, {speed: true, speedKeep: 0}, count, 0).at, x => x / H);
  assert.deepEqual(at(undefined), [0, 4]); assert.deepEqual(at({left: 9, value: 1}), [0, 0]);
  assert.deepEqual(at({left: 2, value: 1}), [0, 2]);
  // 库存 6 个、每小时攒一份：第 1 颗吃 2 个，第 2 颗吃 2 个，第 3 颗也够
  assert.deepEqual(Array.from(k.timeline({...state, speed: [{key: 'big', minutes: 60, have: 6}], juice: {left: 6, value: 1, max: 9, every: H}}, {speed: true, speedKeep: 0}, 4, 0).at, x => x / H), [0, 0, 0, 4]);
});
test('停在闪蛋前时关掉托管：撤下的百变怪放回去；没放成的先记着，换了存档不丢', async () => {
  const hot = q => q.cmd === 'hot' ? [] : undefined, state = world({parents: [{...shinyOf(7, '杰尼龟'), uid: 'g', inPen: true}], mons: [{uid: 'g', id: 7, egg: 7, name: '杰尼龟', shiny: true, lays: true, level: 5}], roll: .01, layer: plainPal});
  const w = await keeper(state, {}, hot); await w.k.tick(); assert.equal(w.saved.spiderEggStayV1.lay, 'pal'); assert.equal(state.layer, null);
  const other = await keeper(world({account: 'B'}), {on: false}, hot, {spiderEggStayV1: w.saved.spiderEggStayV1}); await other.k.tick(); assert.equal(other.saved.spiderEggStayV1.lay, 'pal'); assert.deepEqual(other.did, []);
  const off = await keeper(state, {on: false}, hot, {spiderEggStayV1: w.saved.spiderEggStayV1}); await off.k.tick(); await off.k.tick();
  assert.deepEqual(off.did.map(x => [x.act, x.uid]), [['lay', 'pal']]); assert.equal(off.saved.spiderEggStayV1, null); assert.equal(state.layer, plainPal);
  // 请出来的亲代：没有空位时先记着
  const full = world({mons: [1, 2, 3, 4].map(n => ({uid: 'm' + n, id: n, name: 'x', lays: true, level: 5})), layer: plainPal}), stay = {account: 'A', uids: ['out'], at: Date.now()};
  const wait = await keeper(full, {on: false}, hot, {spiderEggStayV1: stay}); await wait.k.tick(); assert.deepEqual(Array.from(wait.saved.spiderEggStayV1.uids), ['out']);
});
test('练级：双胞胎第二颗会闪也先不换；导入的名单没写是哪个存档的，里面有这个存档的精灵就认下来', async () => {
  const mons = [{uid: 'g', id: 7, egg: 7, name: '杰尼龟', shiny: true, lays: true, level: 5}], asked = [];
  const reply = q => { if (q.cmd === 'pen-train') { asked.push(Array.from(q.picks)); return {list: true, all: 1, left: 1, working: [], best: 1}; } if (q.cmd === 'train-box') return {box: [{uid: 'u1'}]}; if (q.cmd === 'hot') return []; return q.cmd === 'pen-sign' ? 's' : undefined; };
  const train = {spiderPenTrainV1: {on: true, account: 'A'}, spiderTrainPicksV1: {uids: ['u1']}};
  const w = await keeper(world({mons, layer: plainPal}), {on: false}, reply, train); await w.k.tick(); assert.deepEqual(asked, [['u1']]); assert.equal(w.saved.spiderTrainPicksV1.account, 'A');
  const c = await keeper(world({mons, layer: plainPal, roll: .9}), {on: false}, reply, train), state = {next: [{k: 1, roll: .9, turn: 0, twin: {k: 2, roll: .03}}], mons, rates, bx: 0};
  assert.equal(c.k.willShine(state).uid, 'g'); assert.equal(c.k.willShine({...state, next: [{k: 1, roll: .9, turn: 0}]}), null); assert.equal(c.k.willShine({...state, next: [{k: 1, roll: .9, turn: 0, twin: {k: 2, roll: .1}}], bx: 1}), null);
});
test('借着队员去了另一边：不归还也不卡住，蛋照开；回到那边才还', async () => {
  const ticket = {account: 'A', uid: 'b', out: null, sub: null, first: 0, name: '水箭龟', side: 'from'}, calls = [];
  const reply = q => { if (q.cmd === 'hot') return []; if (q.cmd === 'egg-parent-loan') { calls.push(q.phase); return {ok: true}; } return undefined; };
  const state = world({side: 'to', first: 3, layer: plainPal, mons: [{uid: 'b', id: 7, egg: 7, name: '水箭龟', shiny: true, lays: true, level: 5}], eggs: [{uid: 'e1', id: 1, fam: 1, ready: true, at: 0}]});
  const w = await keeper(state, {}, reply, {spiderEggParentLoansV1: {A: {ticket, wish: 'x', egg: 7}}}); await w.k.tick();
  assert.deepEqual(calls, []); assert.ok(w.did.some(x => x.act === 'hatch')); assert.equal(w.k.borrowing(), false);
  state.side = 'from'; await w.k.tick(); assert.deepEqual(calls, ['return']); assert.equal(w.saved.spiderEggParentLoansV1.A, undefined);
});
test('指名要的：每个愿望先各孵一颗，都有了从头再轮，直到那一家放满；整类的照旧只孵一颗', async () => {
  const {k} = await keeper(world()), set = {feed: false, keep: 0}, wish = (id, name) => ({t: 'fam', id, fam: id, name}), rowAt = i => ({k: 5 + i, roll: .03, turn: 0});
  const names = (wishes, parents, eggs = []) => Array.from(k.decide(room({parents, eggs, next: [0, 1, 2, 3].map(rowAt), mons: [{uid: 'w', id: 88, egg: 88, fam: 88, name: '臭泥', lays: true, shiny: true}]}), wishes, set, []), x => x.name);
  const wood = {...shinyOf(708, '小木灵'), room: 2}, onix = {...shinyOf(95, '大岩蛇'), room: 1};
  assert.deepEqual(names([wish(708, '小木灵')], [wood]), ['小木灵', '小木灵', '臭泥', '臭泥']);
  assert.deepEqual(names([wish(708, '小木灵'), wish(95, '大岩蛇')], [wood, onix]), ['小木灵', '大岩蛇', '小木灵', '臭泥']);
  assert.deepEqual(names([wish(708, '小木灵')], [wood], [{uid: 'e', id: 708, fam: 708, shiny: true}]), ['小木灵', '臭泥', '臭泥', '臭泥']);
  assert.deepEqual(names([{t: 'rule', need: 'entry'}], [{...wood, collected: false}]), ['小木灵', '臭泥', '臭泥', '臭泥']);
});
