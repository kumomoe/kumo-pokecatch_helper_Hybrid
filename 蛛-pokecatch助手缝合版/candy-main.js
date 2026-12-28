// 喂糖：方案和游戏「最大」按钮喂的一样时，直接点那个按钮
(() => {
  'use strict';

  const { add, blocked } = window.SpiderMainOps;
  const until = async (find, ms = 3000) => {
    for (const end = Date.now() + ms; Date.now() < end;) {
      const found = find();
      if (found) return found;
      await new Promise(resolve => setTimeout(resolve, 80));
    }
    return null;
  };
  const root = selector => document.querySelector('#modal-root.open ' + selector);
  // 游戏里大数字的缩写：1.2k
  const short = n => n >= 1e6 ? +(n / 1e6).toFixed(1) + 'M' : n >= 1e3 ? +(n / 1e3).toFixed(1) + 'k' : String(n);

  // 糖果还没动就出问题时返回 skipped，面板会改用普通喂法
  add({
    async 'candy-native'({ uid, use, level, bigFirst, rare }, ns) {
      const game = ns?.Game, keys = Object.keys(ns?.CONFIG?.EXP_CANDIES || {}).concat('rare-candy');
      if (blocked(ns) || root('.modal')) return { skipped: true };
      ns.UI.monDetail(uid);
      const leave = () => { root('.dc-x')?.click(); return { skipped: true }; };
      const max = await until(() => root('.mon-card .dc-candy-max'));
      if (!max || max.hidden) return leave();
      max.click();
      const box = await until(() => root('.cmax-modal'));
      if (!box) return leave();
      box.querySelector('[data-big="' + (bigFirst ? 1 : 0) + '"]').click();
      const toggle = box.querySelector('.cmax-rare');
      if (!toggle && rare) return leave();
      if (toggle && (toggle.getAttribute('aria-checked') === 'true') !== rare) toggle.click();
      // 窗口里写的必须和方案一样才确认
      const order = keys.filter(key => key !== 'rare-candy').sort((a, b) => game.expCandyXp(a) - game.expCandyXp(b));
      if (toggle) order.push('rare-candy');
      const listed = [...box.querySelectorAll('.cmax-list .dc-candy>span')].map(item => item.textContent);
      const same = box.querySelector('.cmax-to')?.textContent === String(level) && order.every((key, i) => listed[i] === (use[key] ? '−' + short(use[key]) : '—'));
      const go = [...box.querySelectorAll('button')].find(button => button.classList.contains('gold'));
      if (!same || !go || go.disabled) return leave();
      const before = Object.fromEntries(keys.map(key => [key, game.itemCount(key)]));
      await new Promise(resolve => setTimeout(resolve, 500));
      go.click();
      await until(() => keys.some(key => game.itemCount(key) < before[key]));
      await new Promise(resolve => setTimeout(resolve, 600));
      root('.mon-card .dc-x')?.click();
      return { level: game.getMon(uid)?.level, used: Object.fromEntries(keys.filter(key => game.itemCount(key) < before[key]).map(key => [key, before[key] - game.itemCount(key)])) };
    },
  });
})();
