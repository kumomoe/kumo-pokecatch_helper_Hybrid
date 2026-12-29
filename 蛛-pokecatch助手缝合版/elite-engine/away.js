// 离线抓：在单独的页面里跑一份游戏当前的程序，用玩家的存档算出「离线多久后会抓到」。
// 游戏的离线结果由存档和离开的那一刻决定，这里照着跑一遍就知道，不碰真正的存档。
(() => {
  'use strict';
  const { bootGame } = module.exports;
  let source = '', running = null;

  // 按「平均多久能抓到」和「重来一次要多久」，算出超过多久就不值得等
  function bestCut(mean, overhead) {
    let best = { cut: mean, cost: Infinity };
    for (let cut = 5000; cut <= 3600000; cut = Math.ceil(cut * 1.06)) {
      const chance = 1 - Math.exp(-cut / mean);
      const cost = overhead * (1 / chance - 1) + mean - cut / Math.expm1(cut / mean);
      if (cost < best.cost) best = { cut, cost };
    }
    return best;
  }

  function boot(src) {
    source = src;
  }

  // target: { zoneId, foe, shiny }，每日团闪是 { raid: 地区, foe }；maxMs 之内没抓到就停。每 100 毫秒让一次路，方便中途取消
  async function away({ save, target, maxMs, now }, breathe = () => new Promise(resolve => setTimeout(resolve, 0))) {
    // 离线结算会记住上一次算到哪，同一份副本不能算两次，每次都重新启动一份
    const { ns, env } = bootGame(source), G = ns.Game, L = ns.LegendZones, token = running = {};
    let clock = now;
    ns.Clock.now = () => clock;
    env.store.set(ns.CONFIG.SAVE_KEY, save);
    G.load();
    ns.Adventure.ensure();
    const tick = Math.round(G.S.lastTick), raid = target.raid || '', zone = !raid && L.get(target.zoneId);
    const here = raid ? () => { const event = G.S.adv?.event; return event?.raid && !event.fete && event.reg === raid ? event : null; } : () => G.S.adv?.zone;
    if (raid ? Number(here()?.id) !== target.foe : !zone || Number(here()?.id) !== target.zoneId || (Number(here().foe) || target.zoneId) !== target.foe
      || !!here().chroma !== target.shiny || !target.shiny && here().elite && !here().mcap) return { state: 'moved', tick };
    const day = raid && here().date;
    const caught = () => raid ? ns.Raids.done(raid, day, target.foe) : target.shiny ? L.cxOf(target.zoneId, target.foe)?.caught === true || L.chromaStage(target.zoneId) === 3 : zone.mega ? !!ns.MegaRaid.capDone(target.zoneId) : !!G.S.dex[target.foe];
    if (caught()) return { state: 'caught', tick };
    const rate = raid ? ns.CONFIG.RAID.CATCH : (target.shiny || here().mcap) ? ns.CONFIG.ELITE.CHROMA.CATCH : ns.Adventure.catchProb({ mon: { id: target.foe, shiny: false }, level: here().level });
    // 团闪有保底：球数攒满必中，平均要扔的球比单看机会少
    const mean = raid ? (1 - (1 - rate) ** Math.max(1, ns.CONFIG.RAID.PITY - ns.Raids.pity(raid, day))) / rate : 1 / rate;
    const thrown = G.S.stats.throws, setClock = G.setClock;
    let hit = null, last = tick, balls = 0, lastBall = tick, left = null;
    G.setClock = at => {
      if (at != null && hit == null) {
        if (caught()) hit = last;
        else if (left == null && !here()) left = last;
        if (left == null && G.S.stats.throws - thrown > balls) { balls = G.S.stats.throws - thrown; lastBall = at; }
        last = at;
      }
      return setClock(at);
    };
    try {
      clock = tick + maxMs;
      const trip = ns.Adventure.offline(maxMs);
      while (!trip.run(performance.now() + 100)) {
        if (hit != null || left != null) break;
        await breathe();
        if (running !== token) return { state: 'cancelled', tick };
      }
      if (hit == null && caught()) hit = last;
      const defeats = Number(trip.sum?.defeats) || 0;
      return { state: hit != null ? 'hit' : left != null ? 'left' : 'miss', tick, ms: hit != null ? hit - tick : null,
        balls, ballMs: balls ? (lastBall - tick) / balls : 0, defeats, rate, mean, simMs: last - tick, leftMs: left != null ? left - tick : null };
    } finally {
      G.setClock = setClock;
      if (running === token) running = null;
    }
  }

  async function handle(port, message) {
    const { id, type } = message || {};
    try {
      let data = null;
      if (type === 'boot') boot(message.src);
      else if (type === 'away') data = await away(message);
      else if (type === 'cut') data = bestCut(message.mean, message.overhead);
      else if (type === 'cancel') running = null;
      port.postMessage({ id, ok: true, data });
    } catch (error) {
      port.postMessage({ id, ok: false, error: String(error?.message || error) });
    }
  }
  module.exports = { ...module.exports, boot, away, bestCut };
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('message', event => {
    const port = event.data?.type === 'spider-away:connect' && event.ports?.[0];
    if (!port) return;
    port.onmessage = e => { void handle(port, e.data); };
    port.postMessage({ type: 'ready' });
  });
})();
