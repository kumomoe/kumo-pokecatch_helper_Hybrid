'use strict';
// 队员被派去挖矿：派走补上、回来换回原位；玩家自己改过的不动。自动重挂：直接重挂时不按次数停
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const DIR = path.join(__dirname, '..', '蛛-pokecatch助手缝合版'), read = name => fs.readFileSync(path.join(DIR, name), 'utf8').replace(/\r\n/g, '\n');

// 一个仓库：a～f 在队里，越靠后的越强的补位候选是 s1、s2……；L 开头的是传说
function world({local = {}, team = ['a', 'b', 'c', 'd', 'e', 'f'], box = ['s1', 's2', 's3', 'L1', 'L2'], adv = {}, events = {}} = {}) {
  const ticks = [], said = [], mon = (uid, i) => ({uid, id: uid, level: 100 - i});
  const mons = [...team, ...box].map(mon), S = {trainer: {id: 1, since: 2}, mons, team: [...team], road: [...team], under: {slots: []}, adv, eventTeams: events, teamSets: {list: [[...team], ['s1', 'a'], null], on: 0}, buddy: {uid: ''}};
  const G = {S, DEX: new Proxy({}, {get: (_, id) => ({name: String(id)})}), DITTO: 'x', getMon: uid => S.mons.find(m => m.uid === uid), holdsOne: () => false, can: () => null, isLegend: id => String(id).startsWith('L'), rankOf: () => 0, statTotal: m => m.uid.startsWith('L') ? 900 : 500,
    eliteTeam: list => list, plannedTeam: () => adv.zone ? events['zone:' + adv.zone.id] : S.team, save() {}};
  let now = 1e12; class Clock extends Date { static now() { return now; } }
  const c = {console, Date: Clock, structuredClone, location: {origin: ''}, document: {querySelector: () => null}, setInterval: fn => ticks.push(fn), postMessage: data => said.push(data), localStorage: {getItem: k => local[k] ?? null, setItem: (k, v) => { local[k] = String(v); }, removeItem: k => { delete local[k]; }}, __SPIDER_ROAD_NS__: {Game: G, App: {}, TabLock: {mine: () => true}, Raids: {teamKey: reg => 'raid:' + reg}}};
  c.window = c; vm.createContext(c); vm.runInContext(read('mine-fill.js'), c); c.SpiderMineFill.set(true);
  const send = (...uids) => { c.SpiderMineFill.before(uids); const out = S.mons.filter(m => uids.includes(m.uid)); S.mons = S.mons.filter(m => !uids.includes(m.uid)); S.team = S.team.filter(uid => !uids.includes(uid)); S.under.slots.push({id: uids.join(), mons: out}); c.SpiderMineFill.after(); };
  // 领取：游戏会把回来的塞进有空位的冒险队伍
  const back = index => { const [slot] = S.under.slots.splice(index, 1); for (const m of slot.mons) { S.mons.push(m); if (S.team.length < 6) S.team.push(m.uid); } now += 1000; ticks.forEach(fn => fn()); };
  return {c, S, local, said, send, back, tick: () => { now += 1000; ticks.forEach(fn => fn()); }, rows: () => c.SpiderMineFill.rows.length};
}
test('派走队员：马上补到同一个位置，场上的名单也换；领取后换回原位', () => {
  const w = world(); w.send('b', 'd', 'e'); assert.equal(w.S.team.length, 6); assert.deepEqual([w.S.team[0], w.S.team[2], w.S.team[5]], ['a', 'c', 'f']); assert.ok(!w.S.team.includes('b')); assert.deepEqual([...w.S.road], [...w.S.team]);
  w.back(0); assert.deepEqual([...w.S.team], ['a', 'b', 'c', 'd', 'e', 'f']); assert.deepEqual([...w.S.road], [...w.S.team]); assert.equal(w.rows(), 0);
});
test('先派的后回来、补上的那只又被派走，最后还是原来的队伍', () => {
  const w = world(); w.send('a'); const [sub] = w.S.team; w.send(sub); assert.equal(w.S.team.length, 6); assert.ok(!w.S.team.includes(sub)); w.back(1); w.back(0); assert.deepEqual([...w.S.team], ['a', 'b', 'c', 'd', 'e', 'f']);
});
test('刷新过也接得上，游戏清掉的预设放回去；玩家改过的预设、拿掉的补位不动', () => {
  const w = world(); w.send('a', 'b'); w.S.teamSets.list[0] = ['c', 'd', 'e', 'f']; w.S.teamSets.list[1] = ['s1'];
  const again = world({local: w.local}); Object.assign(again.S, {mons: w.S.mons, team: w.S.team, under: w.S.under, teamSets: w.S.teamSets, road: null}); again.back(0);
  assert.deepEqual([...again.S.team], ['a', 'b', 'c', 'd', 'e', 'f']); assert.deepEqual(again.S.teamSets.list.slice(0, 2).map(x => [...x]), [['a', 'b', 'c', 'd', 'e', 'f'], ['s1', 'a']]);
  const mine = world(); mine.send('a'); const [sub] = mine.S.team; mine.S.team = mine.S.team.map(uid => uid === sub ? 's3' : uid); mine.S.teamSets.list[0] = ['s2', 'c']; const kept = [...mine.S.team]; mine.back(0); assert.deepEqual([...mine.S.team], kept); assert.deepEqual([...mine.S.teamSets.list[0]], ['s2', 'c']);
});
test('正在打首领：专门的队伍也补，一队只有一只传说；关着时不补，但回来照样归位', () => {
  const w = world({adv: {zone: {id: 9}}, events: {'zone:9': ['a', 'L2', 'c']}}); w.send('a', 'c'); const list = w.S.eventTeams['zone:9'].filter(uid => w.S.mons.some(m => m.uid === uid)); w.S.eventTeams['zone:9'] = list; w.tick();
  assert.equal(w.S.eventTeams['zone:9'].filter(uid => uid.startsWith('L')).length, 1); w.back(0); assert.deepEqual([...w.S.eventTeams['zone:9']], ['a', 'L2', 'c']);
  const off = world(); off.c.SpiderMineFill.set(false); off.send('a'); assert.equal(off.S.team.length, 5); off.back(0); assert.deepEqual([...off.S.team], ['a', 'b', 'c', 'd', 'e', 'f']);
});
test('练级认得出是派去挖矿，不当成玩家换过队伍；冒险队伍会被派空时先不派', () => {
  const w = world(), was = [...w.S.team]; w.send('a', 'b'); assert.equal(w.c.SpiderMineFill.moved(was, w.S.team), true); assert.equal(w.c.SpiderMineFill.moved(was, ['s3', ...w.S.team.slice(1)]), w.S.team[0] === 's3'); assert.equal(w.c.SpiderMineFill.moved(was, was), false);
  const few = world({team: ['a', 'b'], box: []}); assert.equal(few.c.SpiderMineFill.enough(['a', 'b']), false); assert.equal(few.c.SpiderMineFill.enough(['a']), true);
});
test('自动重挂：打开直接重挂就不按次数停，只看每日最多损失；没打开时写明怎么接着挂；次数和钱都从早 7 点重新计', () => {
  const c = {}; c.globalThis = c; vm.createContext(c); vm.runInContext(read('trade-auto-model.js'), c); const M = c.SpiderTradeAutoModel, now = 1e12;
  const order = {id: 'world-' + now, shiny: false, species: 1, want: 2, tier: 0, wantTier: 0, demand: 1, demandNow: 1, wait: 55, waitChecked: true, no: true, expires: now + 3600000, paid: 100, fee: 100, money: 1e6}, base = {now: now + 1000, rule: {}, normal: true, low: true, limit: 1000, lost: 0, used: 20};
  assert.equal(M.decide(order, {...base, direct: true}).action, 'relist'); const stop = M.decide(order, base); assert.equal(stop.action, 'wait'); assert.equal(stop.full, true); assert.match(stop.why, /直接重挂.*清零/);
  assert.equal(M.decide(order, {...base, direct: true, lost: 950}).overLimit, true); assert.match(M.decide(order, {...base, direct: true, limit: 120}).why, /比每日上限多/);
  const own = {lost: 5, used: {x: 8}}, seven = Date.parse('2027-01-02T07:00:00+08:00'); M.openDay(own, seven - 1); own.used.x = 8; M.openDay(own, seven - 7200000 * 3.4); assert.equal(own.used.x, 8); M.openDay(own, seven); assert.deepEqual({...own.used}, {}); assert.equal(own.lost, 0);
});
