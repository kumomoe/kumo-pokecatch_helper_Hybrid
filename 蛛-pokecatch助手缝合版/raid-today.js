// 在游戏「活动」页的每日异色团体战卡片里，列出今天各地区的闪光首领立绘
(() => {
  'use strict';

  const CARD = '#screen-raid .rh-hb[data-raid-draw], #screen-raid .rh-hb[data-raid-page="chroma"]';
  const ROW = 'spider-raid-today';
  const names = () => window.__SPIDER_ROAD_NS__ || null;

  function todayBosses(ns) {
    const raids = ns?.Raids;
    if (!raids?.ready?.()) return [];
    const day = raids.dateKey();
    return raids.REGIONS().flatMap(region => {
      const boss = raids.bossOn(region.key, day);
      if (!boss) return [];
      const id = raids.formOf?.(boss, region.key, day) || boss;
      return ns.Game.DEX[id] ? [{ id, name: ns.Game.DEX[id].name, color: region.color, done: !!raids.done?.(region.key) }] : [];
    });
  }

  function picture(ns, boss) {
    const img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    // 没有大图时改用图标
    img.onerror = () => {
      img.onerror = null;
      img.src = ns.UI.monSrc(boss.id, true);
    };
    img.src = ns.UI.artSrc?.(boss.id, true) || ns.UI.monSrc(boss.id, true);
    return img;
  }

  function buildRow(ns, bosses, signature) {
    const row = document.createElement('span');
    row.className = ROW;
    row.dataset.sig = signature;
    row.append(...bosses.map(boss => {
      const item = document.createElement('span');
      item.className = 'srt-mon' + (boss.done ? ' is-done' : '');
      item.style.setProperty('--c', boss.color || 'var(--raid)');
      const label = document.createElement('small');
      label.textContent = (boss.done ? '✓ ' : '') + boss.name;
      item.append(picture(ns, boss), label);
      return item;
    }));
    return row;
  }

  function render() {
    const card = document.querySelector(CARD);
    const body = card?.querySelector(':scope > .in');
    if (!body) return;
    const ns = names();
    let bosses = [];
    try { bosses = todayBosses(ns); } catch {}
    const signature = JSON.stringify(bosses);
    const old = body.querySelector(':scope > .' + ROW);
    if (old?.dataset.sig === signature || !old && !bosses.length) return;
    old?.remove();
    if (bosses.length) body.append(buildRow(ns, bosses, signature));
  }

  let waiting = 0;
  function schedule() {
    if (waiting) return;
    waiting = requestAnimationFrame(() => {
      waiting = 0;
      render();
    });
  }

  function start() {
    const screen = document.getElementById('screen-raid');
    if (!screen) return false;
    // 游戏刷新卡片时会清掉这一行，跟着补上
    new MutationObserver(schedule).observe(screen, { childList: true, subtree: true });
    window.addEventListener('dayfile', schedule);
    schedule();
    return true;
  }
  function boot() {
    if (!start()) setTimeout(boot, 500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
