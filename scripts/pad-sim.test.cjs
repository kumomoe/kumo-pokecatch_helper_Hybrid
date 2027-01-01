'use strict';
// 垫着球、扫着荡的时候也能模拟：两边的仓库名单分开记，提示分开写，正在用的队伍不让换
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const DIR = path.join(__dirname, '..', '蛛-pokecatch助手缝合版');
const read = name => fs.readFileSync(path.join(DIR, name), 'utf8').replace(/\r\n/g, '\n');
const cut = (name, from, to) => { const text = read(name), i = text.indexOf(from), j = text.indexOf(to, i + from.length); assert.ok(i >= 0 && j > i, from); return text.slice(i, j); };

test('玩家模拟读一次仓库，不作废垫球那份；垫球再读，也不作废玩家算好的阵容；换了存档都不认', () => {
  let who = 'a';
  const c = vm.createContext({trainerKey: () => who, NS: {Game: {S: {mons: [{uid: 'u1', level: 5}, {uid: 'u2', level: 6}]}}}, eliteSimWeather: () => ({}), ugLentOffers: () => []});
  vm.runInContext(cut('mine-engine.js', '  let eliteRoster=null', '  const ELITE_TEMP_BANS_KEY') + cut('mine-engine.js', '  function eliteSimTeam', '  let lastWeekRequest') +
    `const box=(rosterId,uid,options)=>{const snap={rosterId,trainer:trainerKey(),entries:[{uid}]};${cut('mine-engine.js', '    if(options?.byHand)eliteHandRoster', '    const choices=roster.map')}};const team=id=>eliteSimTeam({rosterId:id,teams:[[{index:0}]]});`, c);
  const team = id => { const got = vm.runInContext(`team('${id}')`, c); return got.error || got.teams[0][0].uid; };
  vm.runInContext(`box('垫','u1',{});box('手','u2',{byHand:true})`, c); assert.equal(team('垫'), 'u1'); assert.equal(team('手'), 'u2');
  vm.runInContext(`for(let i=0;i<5;i++)box('垫'+i,'u1',{})`, c); assert.equal(team('手'), 'u2'); assert.equal(team('垫4'), 'u1'); assert.equal(team('垫'), '仓库快照已失效');
  who = 'b'; assert.equal(team('手'), '仓库快照已失效');
});

// 「一键应用」和两行提示
function panel(state) {
  const sent = [], el = () => ({textContent: '', hidden: true, disabled: false, dataset: {}}), c = vm.createContext({
    applyMsg: el(), status: el(), applyBtn: el(), autoBanToggle: {checked: true}, activeMode: 'legend_elite', simulating: false, autoGoRunning: true, soloOn: true, padZone: 150, padReady: new Set(['zone:144:0', 'zone:150:6']), sweepMsg: null, pendingApply: {mode: 'legend_elite', zoneId: 144, slots: [{banKeys: ['x']}]},
    window: {}, send: async (type, {options}) => { sent.push(options); return {applied: true, count: 6, opened: false}; }, ...state});
  vm.runInContext(cut('elite-panel.js', '    function setApplyMsg', '    function setStreakLimit') + cut('elite-panel.js', '    applyBtn.onclick=async', '    search.oninput'), c);
  return {c, sent, press: () => c.applyBtn.onclick()};
}
test('垫球时应用别的首领：照常放进去，不翻游戏页面、先不动招式；等会儿要用它垫就重新配', async () => {
  const {c, sent, press} = panel({}); await press(); assert.equal(sent.length, 1); assert.equal(sent[0].silent, true); assert.equal(sent[0].autoBan, false);
  assert.match(c.applyMsg.textContent, /没有自动禁招/); assert.equal(c.status.textContent, '', '最上面那行留给垫球'); assert.deepEqual([...c.padReady], ['zone:150:6']);
});
test('正在用来垫的那只、一键扫荡时：不应用，阵容留着，说明白', async () => {
  const same = panel({pendingApply: {mode: 'mega_raid', zoneId: 150, slots: []}}); await same.press(); assert.equal(same.sent.length, 0); assert.match(same.c.applyMsg.textContent, /正在用它垫球/); assert.ok(same.c.pendingApply);
  const arceus = panel({padZone: 493, pendingApply: {mode: 'world_boss', slots: []}}); await arceus.press(); assert.equal(arceus.sent.length, 0);
  const sweep = panel({soloOn: false}); await sweep.press(); assert.equal(sweep.sent.length, 0); assert.match(sweep.c.applyMsg.textContent, /正在一键扫荡/);
  const free = panel({autoGoRunning: false, soloOn: false, padZone: 0, padReady: null}); await free.press(); assert.equal(free.sent[0].silent, undefined); assert.equal(free.sent[0].autoBan, true); assert.match(free.c.status.textContent, /已将 6 只/);
});
test('翻到别的模式时，扫荡的提示不盖掉玩家那次模拟的；垫完了接着写回最上面', () => {
  const {c} = panel({}), run = code => vm.runInContext(code, c); run(`setApplyMsg('扫荡的话','ok')`); assert.equal(c.applyMsg.textContent, ''); assert.deepEqual([...c.sweepMsg], ['扫荡的话', 'ok']);
  run(`handSay('正在搜索')`); assert.equal(c.applyMsg.textContent, '正在搜索'); assert.equal(c.status.textContent, '');
  c.autoGoRunning = false; c.status.textContent = '到了'; run(`handSay('')`); assert.equal(c.status.textContent, '到了'); assert.equal(c.applyMsg.textContent, '');
  c.activeMode = 'sweep'; c.autoGoRunning = true; run(`setApplyMsg('扫荡的话','ok')`); assert.equal(c.applyMsg.textContent, '扫荡的话');
});
