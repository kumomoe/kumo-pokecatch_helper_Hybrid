// 精灵详情页的「家族」里点另一只，直接打开自己那只的详情。
// 有重复的先挑等阶最高的，再挑等级最高的；左右箭头可以接着翻其余几只。打开用的是游戏自己的入口
(() => {
  'use strict';
  if (window.__SPIDER_FAMILY_JUMP__) return;
  window.__SPIDER_FAMILY_JUMP__ = true;
  const FLAG = 'spiderFamilyJumpEnabled', CELL = '.mon-modal .evo[data-evo]:not(.cur)';
  const enabled = () => { try { return localStorage.getItem(FLAG) !== '0'; } catch { return true; } };
  // 「不全在电脑里」这类小图标点了是看说明，不跳
  const cellOf = event => { const cell = event.target.closest?.(CELL); return cell && !event.target.closest('.fam-away, .evo-pause') ? cell : null; };

  // 只有详情页里的家族能点，手指也看得出来
  const sheet = document.createElement('style');
  sheet.textContent = 'html:not([data-spider-family-jump="0"]) ' + CELL + '{cursor:pointer}@media(hover:hover){html:not([data-spider-family-jump="0"]) ' + CELL + ':hover{filter:brightness(1.18)}}';
  document.documentElement.append(sheet);
  const mark = () => { document.documentElement.dataset.spiderFamilyJump = enabled() ? '1' : '0'; };
  document.addEventListener('spider-family-jump-change', mark);
  mark();

  function pick(Game, id, shiny) {
    const all = (Game.ownedMons?.() || Game.S.mons).filter(mon => mon.id === id && !mon.lent);
    const best = list => list.sort((a, b) => (b.rank || 0) - (a.rank || 0) || b.level - a.level);
    // 看异色时先找异色的那只，没有再给普通的，反过来也一样
    const same = best(all.filter(mon => !!mon.shiny === shiny)), rest = best(all.filter(mon => !!mon.shiny !== shiny));
    const open = list => list.filter(mon => Game.getMon(mon.uid));
    return { list: open(same).length ? open(same) : open(rest), owned: all.length };
  }
  document.addEventListener('click', event => {
    const cell = enabled() && cellOf(event), ns = cell && window.__SPIDER_ROAD_NS__;
    if (!ns?.UI?.monDetail || !ns.Game?.getMon) return;
    const id = Number(cell.dataset.evo), shiny = /\/shiny\//.test(cell.querySelector('img')?.src || ''), { list, owned } = pick(ns.Game, id, shiny);
    const name = ns.Game.DEX[id]?.name || '';
    if (!list.length) { ns.UI.toast?.(owned ? name + '现在不在电脑里，领回来才能看' : '您还没有' + name); return; }
    event.preventDefault(); event.stopPropagation();
    // 先关掉现在这页，游戏才会把没喂完的糖果结算好
    document.querySelector('.mon-modal .dc-x')?.click();
    setTimeout(() => ns.UI.monDetail(list[0].uid, list.map(mon => mon.uid), true), 0);
  }, true);
})();
