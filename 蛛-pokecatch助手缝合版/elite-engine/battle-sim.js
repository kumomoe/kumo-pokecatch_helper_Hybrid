// 实打复核：在单独的页面里跑一份游戏当前的程序，用玩家存档的副本把同一支队伍打几百场，数出真正的胜率。
// 天气、昼夜、狂怒、异色加成、好友助战都由游戏自己算，规则变了也不用跟着改。不碰真正的存档
(() => {
  'use strict';
  const { bootGame } = module.exports, SURE = 120;
  let ns = null, copy = null, turn = 0;

  function boot({ src, save }) {
    const booted = bootGame(src);
    ns = booted.ns;
    booted.env.store.set(ns.CONFIG.SAVE_KEY, save);
    ns.Game.load();
    ns.Adventure.ensure();
    copy = JSON.parse(JSON.stringify(ns.Game.S));
    // 只看打不打得赢，进不进得去由玩家的进度决定，这里一律放行
    const { LegendZones: zones, MegaRaid } = ns;
    let chroma = 0;
    ns.simTier = tier => { chroma = tier === 6 ? 2 : 0; };
    const yes = () => true, no = () => false;
    Object.assign(zones, { state: () => 'open', shut: no, over: no, eliteOpen: yes, eliteCan: yes, eliteReplay: no, chromaStage: () => chroma, leagueOpen: yes, leagueCan: yes, histAdd: no });
    // 7 是超级团体战抓普通的那一档，只有没抓过时才进得去
    let capture = false;
    ns.simCapture = on => { capture = on; };
    if (MegaRaid) Object.assign(MegaRaid, { capDone: () => !capture, open: yes, gone: no });
  }

  // 进场，返回要连赢几场才算过
  function enter({ zoneId, region, tier, weather }) {
    const { Game, Adventure } = ns, adv = Adventure.ensure();
    Object.assign(adv, { event: null, zone: null, league: null, tower: null, battle: null, pending: null });
    ns.simTier(tier);
    if (region) return Adventure.startLeague(region, tier) ? adv.nodes.filter(node => node.type === 'gym').length : 0;
    // 游走的神兽普通捕捉是在野外遇到的，不在区域里打；它们的精英战照常
    if (!tier && ns.LegendZones.get(zoneId)?.roam || !Adventure.startZone(zoneId, tier)) return 0;
    // 普通捕捉前面有几只小兵，直接到首领跟前
    adv.node = adv.nodes.length - 1;
    // 天气用玩家游戏里真实的那个，副本自己算的不一定一样
    if (weather !== undefined) adv.nodes[adv.node].weather = weather;
    Game.healTeam();
    return 1;
  }
  function fight(target, mons) {
    const { Game, Adventure } = ns, S = Game.S, key = target.region ? 'league:' + target.region : 'zone:' + target.zoneId;
    const uids = mons.map(mon => mon.uid), kept = S.mons;
    // 打赢会涨经验，每场都用新的一份
    S.mons = [...mons.map(mon => structuredClone(mon)), ...kept.filter(mon => !uids.includes(mon.uid))];
    S.eventTeams[key] = [...uids];
    S.road = null;
    try {
      const need = enter(target);
      if (!need || Game.activeTeam().length !== mons.length) return null;
      for (let step = 0, won = 0; step < 6000; step++) {
        for (const { type, enemy } of Adventure.tick()) {
          if (type === 'victory' && ++won >= need) return true;
          // 神兽没倒下就离开，是我方全军覆没；倒下了还走的是没抓到，算打赢
          if (type === 'defeat' || type === 'fled' && enemy?.hp > 0) return false;
          if (type === 'fled' && !target.region) return true;
        }
        // 游戏把人请出场了，这一场不能算数
        if (!(target.region ? Game.S.adv.league : Game.S.adv.zone)) return null;
      }
      return false;
    } finally { S.mons = kept; }
  }

  // 让一次路。页面在后台时定时器会被浏览器放慢到一秒一次，消息不会
  const lane = new MessageChannel(), waiting = [];
  lane.port1.onmessage = () => waiting.shift()?.();
  const breathe = () => new Promise(resolve => { waiting.push(resolve); lane.port2.postMessage(0); });

  // 打到 runs 场或者 ms 毫秒为止。前 120 场全赢或全输就不用再打
  async function run({ target, team, runs = 400, ms = 6000 }, token = ++turn) {
    if (!ns) throw Error('还没有载入游戏');
    const { Game } = ns, from = performance.now(), out = { runs: 0, win: 0 };
    let rest = from;
    while (out.runs < runs && performance.now() - from < ms) {
      const won = Game.sandbox(copy, () => fight(target, team));
      if (won === null) return { runs: 0, win: 0, blocked: true };
      out.runs++;
      out.win += won;
      if (out.runs === SURE && (!out.win || out.win === SURE)) break;
      if (performance.now() - rest > 40) {
        await breathe();
        if (token !== turn) return { cancelled: true };
        rest = performance.now();
      }
    }
    return out;
  }
  const rate = row => row.runs ? row.win / row.runs : 0;
  // 第一支是选好的队伍，后面是备选。第一支不稳时才比，差得明显才换。最后的胜率另打一批，不算挑选时的运气
  async function pick({ target, teams, runs = 400, ms = 6000 }) {
    const token = ++turn, first = await run({ target, team: teams[0], runs, ms }, token);
    if (!first.runs || rate(first) >= .97) return { index: 0, ...first };
    let index = 0, best = rate(first);
    for (let i = 1; i < teams.length; i++) {
      const row = await run({ target, team: teams[i], runs: SURE, ms: ms / 3 }, token);
      if (row.cancelled) return row;
      if (row.runs && rate(row) > best + .05) { index = i; best = rate(row); }
    }
    if (!index) return { index, ...first };
    const last = await run({ target, team: teams[index], runs, ms }, token);
    return last.cancelled || rate(last) > rate(first) ? { index, ...last } : { index: 0, ...first };
  }
  /* ---------- 垫球：多久抛一球 ----------
   * 照真的来：从进场起打完前面的小兵和首领，抛完一球接着打下一轮，打输了重来的时间也算进去。返回步数，一步多少秒由外面换算 */
  function laps(target, mons, balls) {
    const { Game, Adventure, Raids } = ns, S = Game.S, adv = Adventure.ensure(), uids = mons.map(mon => mon.uid), kept = S.mons, out = { balls: 0, steps: 0, lost: 0 };
    // 副本里抓到了也要接着抛
    adv.capture = { ...adv.capture, on: true, target: 'all', shiny: true };
    S.mons = [...mons.map(mon => structuredClone(mon)), ...kept.filter(mon => !uids.includes(mon.uid))];
    S.road = null;
    const go = () => {
      Object.assign(adv, { event: null, zone: null, league: null, tower: null, battle: null, pending: null });
      if (target.raid) {
        // 今天是谁由服务器定，副本里问不到，照外面读到的那只拼一场
        const state = Raids.state, date = Raids.dateKey(), team = Game.eventTeam(Raids.teamKey(target.raid));
        // allies：打算借来的那几只，照开打时的样子给过来
        Object.assign(state, { pity: {}, tried: {}, done: {}, allies: (target.allies || state.allies || []).map(mon => ({ ...mon })), allyFrom: [] });
        if (uids.length) team.splice(0, team.length, ...uids);
        if (!team.some(uid => Game.getMon(uid))) team.splice(0, team.length, ...S.team.slice(0, 2));
        adv.event = { raid: true, reg: target.raid, date, id: target.foe, seq: `R:${target.raid}:${date}`, level: ns.CONFIG.RAID.LEVEL, back: adv.chapter, loops: 0, loopMs: 0, loopSteps: 0, loopAway: 0, runMs: 0 };
        Object.assign(adv, { nodes: Raids.buildRun(adv.event), node: 0 });
        Game.healTeam();
        return true;
      }
      ns.simCapture(target.tier === 7);
      ns.simTier(target.tier === 7 ? 0 : target.tier);
      S.eventTeams['zone:' + target.zoneId] = [...uids];
      return !!Adventure.startZone(target.zoneId, target.tier) && !!adv.zone;
    };
    try {
      if (!go()) return null;
      while (out.balls < balls && out.steps < 4000) {
        out.steps++;
        let again = false;
        for (const event of Adventure.tick()) {
          if (event.type === 'defeat' || event.type === 'fled' && event.enemy?.hp > 0) { out.lost++; if (!out.balls && out.lost >= 6) return out; }
          if (event.type === 'capture' && event.ball) { out.balls++; again ||= event.success; }
        }
        if (again || !(adv.zone || adv.event)) { if (out.balls < balls && !go()) break; }
      }
      return out;
    } finally { S.mons = kept; ns.simCapture(false); }
  }
  // teams 里挑一支抛球最快的。先各打两轮，慢的不用再打
  async function pace({ target, teams, ms = 5000 }) {
    if (!ns) throw Error('还没有载入游戏');
    const token = ++turn, { Game } = ns, rows = teams.map((_, index) => ({ index, balls: 0, steps: 0, lost: 0 }));
    const cost = row => row.balls ? row.steps / row.balls : Infinity, limit = performance.now() + ms;
    let left = [...rows];
    for (let round = 0; round < 6 && left.length && performance.now() < limit; round++) {
      for (const row of left) {
        const got = Game.sandbox(copy, () => laps(target, teams[row.index], 3));
        if (!got) return { blocked: true };
        for (const key of ['balls', 'steps', 'lost']) row[key] += got[key];
        await breathe();
        if (token !== turn) return { cancelled: true };
      }
      if (round === 0) { const best = Math.min(...left.map(cost)); left = left.filter(row => cost(row) <= best * 1.15 && row.balls); }
    }
    const [best] = rows.sort((x, y) => cost(x) - cost(y));
    return best;
  }
  // 方块首领：游戏一次算完整场，换不同的随机数各算一遍取平均
  function bloc({ day, boss, taste, team, runs = 300 }) {
    const { Game, BlocBoss } = ns, out = { runs, steps: 0, damage: 0 };
    return Game.sandbox(copy, () => {
      const kept = Game.S.mons;
      Game.S.mons = [...team, ...kept];
      try {
        for (let i = 0; i < runs; i++) {
          const one = BlocBoss.plan(team, { day, boss, taste }, (i * 2654435761 + 97) >>> 0);
          out.steps += (one.step + Math.min(1, Math.max(0, 1 - one.pct))) / runs;
          out.damage += one.dmg / runs;
        }
      } finally { Game.S.mons = kept; }
      return out;
    });
  }

  async function handle(port, message) {
    const { id, type } = message || {};
    try {
      let data = null;
      if (type === 'boot') boot(message);
      else if (type === 'pick') data = await pick(message);
      else if (type === 'pace') data = await pace(message);
      else if (type === 'bloc') data = bloc(message);
      else if (type === 'cancel') turn++;
      port.postMessage({ id, ok: true, data });
    } catch (error) {
      port.postMessage({ id, ok: false, error: String(error?.message || error) });
    }
  }
  module.exports = { ...module.exports, boot, run, pick, pace, bloc };
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('message', event => {
    const port = event.data?.type === 'spider-battle-sim:connect' && event.ports?.[0];
    if (!port) return;
    port.onmessage = e => { void handle(port, e.data); };
    port.postMessage({ type: 'ready' });
  });
})();
