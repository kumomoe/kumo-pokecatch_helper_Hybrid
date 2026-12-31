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
      return ns.Game.DEX[id] ? [{ id, reg: region.key, name: ns.Game.DEX[id].name, color: region.color, done: !!raids.done?.(region.key) }] : [];
    });
  }

  // 今天还能重抽时，算出会换成哪个地区。抽签在每天的公告文件里就定好了，和游戏用同一套算法；今天抽过、打过的算不了也不用算
  const hash = text => { let n = 2166136261; for (const ch of String(text)) n = Math.imul(n ^ ch.charCodeAt(0), 16777619); return n >>> 0; };
  window.SpiderRaidReroll = ns => {
    try {
      const { Raids, DayFile, Game, Cloud } = ns, file = DayFile?.on?.() && DayFile.file, draw = Game.S.dayDraw, day = Raids.dateKey();
      if (!Raids.canReroll?.() || !file?.raids?.seed || file.day !== day || draw?.day !== day || draw.rerolled || !Array.isArray(draw.regs)) return null;
      const who = Game.S.trainer?.id || Cloud?.user?.id || '', rank = reg => hash(file.raids.seed + '|' + who + '|' + reg + '|reroll');
      const [reg] = draw.regs.filter(x => x !== draw.reg).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
      const boss = reg && Raids.bossOn(reg, day), id = boss && (Raids.formOf?.(boss, reg, day) || boss);
      if (!id || !Game.DEX[id]) return null;
      return { reg, id, name: Game.DEX[id].name, region: ns._t?.(Raids.REGIONS().find(x => x.key === reg)?.name || '') || '', dup: !!Game.isDup?.({ id: boss, shiny: true }, reg) };
    } catch { return null; }
  };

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

  function buildRow(ns, bosses, signature, next) {
    const row = document.createElement('span');
    row.className = ROW;
    row.dataset.sig = signature;
    row.append(...bosses.map(boss => {
      const item = document.createElement('span'), coming = boss.reg === next?.reg;
      item.className = 'srt-mon' + (boss.done ? ' is-done' : '') + (coming ? ' is-next' : '');
      item.style.setProperty('--c', boss.color || 'var(--raid)');
      const label = document.createElement('small');
      label.textContent = (boss.done ? '✓ ' : '') + boss.name;
      item.append(picture(ns, boss), label);
      if (coming) {
        const mark = document.createElement('em');
        mark.className = 'srt-mark';
        mark.textContent = '下一个';
        item.append(mark);
      }
      return item;
    }));
    return row;
  }
  // 「重新抽取」按钮旁边写明会换成谁：活动页的卡片上有一个，每天第一次抽签的画面里也有一个
  function tips(next) {
    for (const button of document.querySelectorAll('#screen-raid [data-raid-reroll], .rd-again button')) {
      const text = next ? '会换成 ' + next.name + (next.dup ? '（异色您已经有了）' : '') : '';
      let tip = button.nextElementSibling?.matches('.spider-reroll-tip') ? button.nextElementSibling : null;
      if (!text) { tip?.remove(); continue; }
      if (!tip) {
        tip = document.createElement('span');
        tip.className = 'spider-reroll-tip';
        button.after(tip);
      }
      if (tip.textContent !== text) tip.textContent = text;
      // 按钮的宽度跟着语言变，提醒紧挨着它右边
      if (button.matches('.rh-reroll')) {
        const left = Math.round(button.offsetLeft + button.offsetWidth + 8) + 'px', top = Math.round(button.offsetTop + button.offsetHeight / 2) + 'px';
        if (tip.style.left !== left) tip.style.left = left;
        if (tip.style.top !== top) tip.style.top = top;
      }
    }
  }

  function render() {
    if (document.querySelector('.rd-again button')) tips(window.SpiderRaidReroll(names()));
    const card = document.querySelector(CARD);
    const body = card?.querySelector(':scope > .in');
    if (!body) return;
    const ns = names();
    let bosses = [];
    try { bosses = todayBosses(ns); } catch {}
    const next = bosses.length ? window.SpiderRaidReroll(ns) : null;
    tips(next);
    const signature = JSON.stringify([bosses, next]);
    const old = body.querySelector(':scope > .' + ROW);
    if (old?.dataset.sig === signature || !old && !bosses.length) return;
    old?.remove();
    if (bosses.length) body.append(buildRow(ns, bosses, signature, next));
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
    // 抽签的画面直接加在网页最外层
    new MutationObserver(records => { if (records.some(({ addedNodes }) => [...addedNodes].some(node => node.querySelector?.('.rd-again')))) schedule(); }).observe(document.body, { childList: true });
    schedule();
    return true;
  }
  function boot() {
    if (!start()) setTimeout(boot, 500);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
