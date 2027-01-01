'use strict';
// 阿尔宙斯护盾：打出去了、回复没收到，也要接着打满；蛋屋给每家算还能放几颗，不能把整个仓库来回翻
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const DIR = path.join(__dirname, '..', '蛛-pokecatch助手缝合版');
const read = name => fs.readFileSync(path.join(DIR, name), 'utf8').replace(/\r\n/g, '\n');
const cut = (name, from, to) => { const text = read(name), i = text.indexOf(from), j = text.indexOf(to, i + from.length); assert.ok(i >= 0 && j > i, from); return text.slice(i, j); };
const RESTED = '今天已经攻击过了。', DAILY = 3;

// 服务器：一天三次，今天出过手的那只不收
function world({lose = -1, down = false, list = true, phase = 'shield'} = {}) {
  const rows = [], mine = {used: {}, n: 0, dmg: 0}, mons = Array.from({length: 24}, (_, i) => ({uid: 'm' + i})), log = {asked: 0, sent: 0, saved: 0};
  const state = () => ({phase, n: 1, day: 0});
  const server = uids => { log.sent++; const used = new Set(rows.flatMap(row => row.uids)); if (rows.length >= DAILY) return '次数用完'; if (uids.some(uid => used.has(uid))) return RESTED; rows.push({day: 0, uids, dmg: 100}); return rows.length - 1 === lose ? '没有网络连接' : ''; };
  const ns = {_t: text => text === "A déjà attaqué aujourd'hui." ? RESTED : text, App: {refresh() {}}, Game: {save: () => { log.saved++; }},
    Cloud: {wb: {state: async () => { log.asked++; if (down) throw Error('断网'); return {data: {ed: {n: 1}, ...list ? {mine: rows.map(row => ({...row}))} : {}}}; }}},
    WorldBoss: {state, second: () => null, mine: () => mine, left: () => Math.max(0, DAILY - mine.n), barred: () => null, duration: () => 20, autoTeam: () => mons.filter(mon => !mine.used[mon.uid]).slice(0, 6),
      async attack(team) { const uids = team.map(mon => mon.uid), error = server(uids); if (error) return {error}; for (const uid of uids) mine.used[uid] = 1; mine.n++; return {plan: {dmg: 100, dur: 20}}; }}};
  const c = vm.createContext({blocked: () => '', Object, Math, Number, Array});
  vm.runInContext(cut('boss-main.js', '  async function recount', '  /* ---------- 传说超级团体战'), c);
  return {rows, mine, log, hit: () => vm.runInContext('hit', c)({}, ns), direct: () => server(mons.filter(mon => !mine.used[mon.uid]).slice(0, 6).map(mon => mon.uid))};
}
async function all(w) { const out = []; for (let i = 0; i < 4; i++) { const reply = await w.hit(); out.push(reply.error || reply.left); if (reply.error || !reply.left) break; } return out; }

test('平常一天打满三次，只在第一次出手前问一次服务器', async () => {
  const w = world(); assert.deepEqual(await all(w), [2, 1, 0]); assert.equal(w.rows.length, 3); assert.equal(w.log.asked, 1); assert.equal(w.log.saved, 0);
});
test('打出去以后刷新了网页、游戏没记上：先补记，再派没出过手的，接着打满', async () => {
  const w = world(); await w.hit(); assert.equal(w.direct(), ''); assert.equal(w.mine.n, 1);
  const fresh = world(); fresh.rows.push(...w.rows); Object.assign(fresh.mine.used, w.mine.used); fresh.mine.n = 1;
  assert.deepEqual(await all(fresh), [0]); assert.equal(fresh.rows.length, 3); assert.equal(fresh.mine.n, 3); assert.equal(Object.keys(fresh.mine.used).length, 18);
});
test('打出去的当口断了网：看服务器记上没有，记上了就算打过，不重复派', async () => {
  const w = world({lose: 1}); assert.deepEqual(await all(w), [2, 1, 0]); assert.equal(w.rows.length, 3); assert.equal(w.log.sent, 3);
});
test('问不到名单时，被拒绝的那一批不再派，换下一批', async () => {
  for (const more of [{down: true}, {list: false}]) { const w = world(more); await w.hit(); w.direct(); const reply = await w.hit(); assert.equal(reply.ok, true, JSON.stringify(more)); assert.equal(w.rows.length, 3); }
});
test('别的原因没打成：照实说，不换人硬打', async () => {
  const w = world({down: true}); for (let i = 0; i < 3; i++) w.rows.push({day: 0, uids: ['x' + i], dmg: 1}); const reply = await w.hit(); assert.equal(reply.error, '次数用完'); assert.equal(w.log.sent, 1);
});

test('给每家算还能放几颗：结果照游戏的规矩，仓库只翻一遍', () => {
  let read = 0; const mons = Array.from({length: 1500}, (_, i) => ({uid: 'u' + i, id: i % 300, reg: 'kanto', shiny: i % 3 > 0})); mons.push({...mons[1]});
  const famRoot = id => Math.floor(id / 3), g = {famRoot, groupOf: () => 'all', collection: () => { read++; return mons; }, tradingMons: () => [{uid: 't', id: 1, reg: 'kanto', shiny: true}], famFree: (egg, list) => Math.max(0, 20 - list.filter(mon => famRoot(mon.id) === famRoot(egg)).length)};
  const c = vm.createContext({isDup: () => false, famOf: (_, id) => famRoot(id), Map, Set});
  vm.runInContext(cut('road-shiny/tracking/road-live.js', '  const shinyRoom = ', '  function parentsOf'), c);
  const owned = new Map(), room = vm.runInContext('shinyRoom', c), shinies = [...new Map([...mons, {uid: 't', id: 1, shiny: true}].filter(mon => mon.shiny).map(mon => [mon.uid, mon])).values()];
  for (let egg = 0; egg < 300; egg += 3) assert.equal(room({g}, egg, 'kanto', owned), g.famFree(egg, shinies), '第 ' + egg + ' 家');
  assert.equal(read, 1); assert.equal(room({g: {}}, 1, 'kanto', owned), 1);
});
