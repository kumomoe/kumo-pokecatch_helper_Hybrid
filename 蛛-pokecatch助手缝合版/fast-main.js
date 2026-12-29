// 「不看战斗打得快」的游戏侧：关掉动画、数每一步用多久。
// 游戏在别的页面推进战斗时，用的是最近在战斗页看着打的平均速度（每看一步按一成计入）。
// 关掉动画后，出招一步约 0.7 秒，但开打、打赢那两步照样要 1.4～2.4 秒。所以预热时只在出招那一步留在战斗页，
// 对手倒下就切走，等下一场开打完再切回来：游戏记住的就都是快的
(() => {
  'use strict';
  const { add, ready } = window.SpiderMainOps, BEFORE = 'spiderFastPerfBefore';
  let on = false, warm = false, tick = 0, at = 0, ema = 1120, watching = false, steps = [];
  const parts = ns => ns.Perf?.ANIM || [];
  const saved = () => { try { return JSON.parse(localStorage.getItem(BEFORE)); } catch { return null; } };
  // 先记下玩家原来开着哪些动画，关的时候照原样还回去
  function calm(ns) {
    const list = parts(ns);
    if (!list.length || typeof ns.Perf.set !== 'function') return '当前游戏版本不能关动画';
    if (!saved()) localStorage.setItem(BEFORE, JSON.stringify(Object.fromEntries(list.map(key => [key, ns.Perf.get(key) !== false]))));
    for (const key of list) if (ns.Perf.get(key) !== false) ns.Perf.set(key, false);
    return '';
  }
  function restore(ns) {
    const before = saved();
    if (before) for (const key of parts(ns)) if (key in before && ns.Perf.get(key) !== before[key]) ns.Perf.set(key, before[key]);
    localStorage.removeItem(BEFORE);
  }
  const alive = battle => !!battle?.enemies?.some(enemy => enemy.hp > 0);
  let fresh = '';
  setInterval(() => {
    const ns = on && ready();
    if (!ns) return;
    const now = performance.now(), here = ns.App.current === 'adventure' && !document.hidden, adv = ns.Game.S.adv || {};
    if (warm && !document.hidden && !(ns.App.current === 'raid' && ns.Screens?.raid?.page?.() === 'bloc')) {
      const foe = alive(adv.battle) ? adv.battle.enemies.map(enemy => enemy.uid).join() : '';
      // 对手刚出现的那一步是开打，等它走完再过去
      if (here && !foe && !adv.pending) ns.App.show('map');
      else if (!here && foe && foe === fresh && ns.Game.S.lastTick !== tick) ns.App.show('adventure');
      if (ns.Game.S.lastTick !== tick) fresh = foe;
    }
    if (ns.Game.S.lastTick === tick) return;
    const gap = now - at;
    tick = ns.Game.S.lastTick; at = now;
    // 和游戏一样，每一步按一成计入平均；切页那一步、停了很久的不算
    if (watching && gap < 15000) ema += (gap - ema) * 0.1;
    watching = ns.App.current === 'adventure' && !document.hidden;
    steps.push(now);
    while (now - steps[0] > 60000) steps.shift();
  }, 40);
  add({
    'fast-warm': ({ go }) => { warm = on && go === true; return { ok: true }; },
    'fast-set'({ on: next }, ns) {
      if (!ns) return { error: '等待游戏载入。' };
      if (next) { const error = calm(ns); if (error) return { error }; } else if (on || saved()) restore(ns);
      if (next && !on) { ema = 1120; steps = []; }
      on = next === true;
      if (!on) warm = false;
      return { ok: true };
    },
    'fast-state': (_, ns) => {
      if (!ns) return { ready: false };
      const span = steps.length > 5 ? steps.at(-1) - steps[0] : 0, adv = ns.Game.S.adv || {};
      return { ready: true, on, warm, page: ns.App.current, step: Math.round(ema), perMinute: span ? Math.round((steps.length - 1) / span * 60000) : 0,
        pending: !!adv.pending, paused: !!adv.paused, hidden: document.hidden, slow: Number(adv.speed) !== Math.max(...ns.CONFIG.SPEEDS || [1]) };
    },
  });
})();
