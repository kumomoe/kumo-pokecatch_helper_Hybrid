// 保活用到的游戏信息：云存档连得上吗、现在能不能刷新
(() => {
  'use strict';

  const { add, blocked, ready } = window.SpiderMainOps;
  // 这些进度离开就作废，不能为了重连去刷新
  function risky({ Game }) {
    const { adv, candy, tower } = Game.S;
    return !!(candy?.run || tower?.run || adv?.tower || adv?.league || adv?.event || adv?.zone);
  }
  add({
    'net-state': (_, ns) => ns ? { ready: true, state: ns.Cloud?.saveState || 'off', owner: ns.TabLock?.mine?.() !== false, risky: risky(ns), stuck: stuck(ns) } : { ready: false },
    // 让游戏自己的重连立刻跑一次，不用等它的倒计时
    'net-retry': async (_, ns) => {
      if (!ns) return { error: '等待游戏载入。' };
      window.dispatchEvent(new Event('online'));
      return { ok: await ns.Cloud?.pushNow?.() === true };
    },
    'save-now': (_, ns) => {
      const error = blocked(ns);
      if (error) return { error };
      ns.Game.save();
      return { ok: true };
    },
  });

  /* ---------- 最小化保持在线 ---------- */
  // 告诉游戏页面一直可见。只改这两个标记，不碰任何计时函数（游戏会检查计时函数并记进存档）。
  // 窗口真的看不见时浏览器不再画面，战斗页的动画永远放不完，游戏就卡在那一步。所以那时要离开战斗页：
  // 停在「进度」页时游戏只算结果、不放动画。还没离开的一瞬间照实说看不见，免得又开始放动画
  const native = name => Object.getOwnPropertyDescriptor(Document.prototype, name).get;
  const reallyHidden = () => native('hidden').call(document);
  const wanted = () => { try { return localStorage.getItem('spiderKeepVisible') === '1'; } catch { return false; } };
  const onBattle = () => ready()?.App.current === 'adventure';
  const hidden = () => reallyHidden() && onBattle();
  let on = false, away = false;
  // 记在页面上，定点循环据此知道不是玩家自己切走的
  function leave(value) {
    away = value;
    if (value) document.documentElement.dataset.spiderAway = '1';
    else delete document.documentElement.dataset.spiderAway;
  }
  function pretend() {
    if (on === wanted()) return;
    on = !on;
    if (on) {
      Object.defineProperty(document, 'hidden', { configurable: true, get: hidden });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => hidden() ? 'hidden' : 'visible' });
    } else {
      delete document.hidden;
      delete document.visibilityState;
    }
  }
  function follow() {
    const ns = (on || away) && ready();
    if (!ns) return;
    if (on && reallyHidden()) {
      if (onBattle()) {
        leave(true);
        ns.App.show('map');
        // 游戏可能正等着「重新可见」
        setTimeout(() => document.dispatchEvent(new Event('visibilitychange')), 0);
      }
      // 最小化时正放到一半的动画直接跳到结尾
      for (const animation of document.getAnimations()) try { animation.finish(); } catch {}
    } else if (away) {
      leave(false);
      if (ns.App.current === 'map') ns.App.show('adventure');
    }
  }
  pretend();
  document.addEventListener('visibilitychange', follow);
  document.addEventListener('spider-keep-visible', () => {
    const before = document.hidden;
    pretend();
    follow();
    // 开关变了而窗口正好在后台，补一次通知，游戏才会重新看一眼
    if (document.hidden !== before) document.dispatchEvent(new Event('visibilitychange'));
  });
  setInterval(follow, 1000);
  // 有几种特效只认浏览器的画面帧，正好在那一刻最小化就会停住，只能刷新。暂停、等玩家选择、等着打馆主都不算
  function stuck({ Game, Adventure, CatchUp }) {
    if (!on || !reallyHidden() || CatchUp?.held) return false;
    const state = Adventure.state, waiting = state.paused || state.pending || !state.battle && !state.event && state.nodes?.[state.node]?.type === 'gym';
    return !waiting && Game.time() - Game.S.lastTick > 20000;
  }
})();
