// 异色团体战的模拟：在单独的页面里跑一份游戏当前的程序，用玩家存档的副本打若干场，数出胜率和用时。不碰真正的存档
(() => {
  'use strict';
  const { bootGame } = module.exports;
  let game = null, copy = null, turn = 0;

  function boot({ src, save }) {
    const { ns, env } = bootGame(src);
    env.store.set(ns.CONFIG.SAVE_KEY, save);
    ns.Game.load();
    ns.Adventure.ensure();
    game = ns;
    // 游戏自带的「试跑」要一份另外的存档，里面打的都不算数
    copy = JSON.parse(JSON.stringify(ns.Game.S));
  }

  // 打一场，返回赢没赢和用了几步。赢了就停，不管扔球抓没抓到
  function fight(ns, { reg, boss, own, allies }) {
    const { Game, Raids, Adventure } = ns, adv = Adventure.ensure(), date = Raids.dateKey(), raids = Raids.state;
    const event = { raid: true, reg, date, id: boss, seq: `R:${reg}:${date}`, level: ns.CONFIG.RAID.LEVEL, back: adv.chapter, loops: 0, loopMs: 0, loopSteps: 0, loopAway: 0, runMs: 0 };
    raids.allies = allies.map(mon => ({ ...mon }));
    raids.allyFrom = [];
    raids.pity = {};
    raids.tried = {};
    raids.done = {};
    const team = Game.eventTeam(Raids.teamKey(reg));
    team.splice(0, team.length, ...own);
    Object.assign(adv, { event, zone: null, league: null, tower: null, nodes: Raids.buildRun(event), node: 0, battle: null, pending: null });
    Game.healTeam();
    for (let steps = 1; steps <= 3000; steps++) {
      for (const { type } of Adventure.tick()) if (type === 'victory' || type === 'defeat') return { win: type === 'victory', steps };
      if (!adv.event) break;
    }
    return { win: false, steps: 3000 };
  }

  async function run({ reg, boss, teams, runs }) {
    if (!game) throw Error('还没有载入游戏');
    const token = ++turn, out = [];
    for (const { own, allies } of teams) {
      // 打赢会涨经验，每场都从原来的等级开始
      const before = copy.mons.filter(mon => own.includes(mon.uid)).map(mon => [mon, { ...mon }]);
      if (before.length !== own.length) throw Error('有精灵不在存档里');
      const reset = () => { for (const [mon, saved] of before) { for (const key of Object.keys(mon)) if (!(key in saved)) delete mon[key]; Object.assign(mon, saved); } };
      const row = { runs, win: 0, steps: 0 };
      for (let i = 0; i < runs; i++) {
        const { win, steps } = game.Game.sandbox(copy, () => fight(game, { reg, boss, own, allies }));
        reset();
        row.win += win;
        row.steps += steps;
        if (i % 4 === 3) {
          await new Promise(resolve => setTimeout(resolve, 0));
          if (token !== turn) return { cancelled: true };
        }
      }
      out.push(row);
    }
    return { rows: out };
  }

  async function handle(port, message) {
    const { id, type } = message || {};
    try {
      let data = null;
      if (type === 'boot') boot(message);
      else if (type === 'run') data = await run(message);
      else if (type === 'cancel') turn++;
      port.postMessage({ id, ok: true, data });
    } catch (error) {
      port.postMessage({ id, ok: false, error: String(error?.message || error) });
    }
  }
  module.exports = { ...module.exports, boot, run };
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('message', event => {
    const port = event.data?.type === 'spider-raid-sim:connect' && event.ports?.[0];
    if (!port) return;
    port.onmessage = e => { void handle(port, e.data); };
    port.postMessage({ type: 'ready' });
  });
})();
