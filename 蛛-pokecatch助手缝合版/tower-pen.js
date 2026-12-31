// 开塔前的提醒：培育屋里练到 90 级以上、又没跟着上塔的精灵。只提醒，拿不拿出来由玩家自己决定
(() => {
  'use strict';

  const FLAG = 'spiderTowerPenEnabled', GAIN = 'spiderTowerPenGain', ROW = 'spider-tower-pen', LEVEL = 90, SHOW = 6;
  const names = () => window.__SPIDER_ROAD_NS__ || null;
  const enabled = () => { try { return localStorage.getItem(FLAG) !== '0'; } catch { return true; } };
  const NEEDS = ['allMons', 'underMons', 'groupOf', 'singleOf', 'statsOf'];

  // 上塔的是电脑、队伍和地下通道里的精灵，同一种只上最强的一只；培育屋里的不上
  function read(ns) {
    const G = ns?.Game, S = G?.S, tower = ns?.Tower;
    if (!S || NEEDS.some(name => typeof G[name] !== 'function') || typeof tower?.weekKey !== 'function') return { mons: [] };
    const week = tower.weekKey();
    // 已经在打的这一次，名单早就定好了
    if (!enabled() || tower.unlocked?.() === false || S.tower?.run?.week === week) return { mons: [] };
    const fits = mon => mon && G.DEX[mon.id] && !G.DEX[mon.id].unique && G.groupOf(mon.reg) !== 'to';
    const kindOf = mon => G.singleOf(mon.id) || mon.id;
    const power = mon => { const stats = G.statsOf(mon); return stats.hp + stats.atk + stats.def + stats.spa + stats.spd + stats.spe; };
    const strong = (S.pension?.mons || []).map(slot => slot?.mon).filter(mon => fits(mon) && mon.level >= LEVEL).map(mon => ({ mon, kind: kindOf(mon), power: power(mon) }));
    if (!strong.length) return { mons: [] };
    const kinds = new Set(strong.map(item => item.kind)), best = new Map(), climbers = [...G.allMons(), ...G.underMons()].filter(fits);
    for (const mon of climbers) if (kinds.has(kindOf(mon))) best.set(kindOf(mon), Math.max(best.get(kindOf(mon)) || 0, power(mon)));
    const mons = [];
    for (const item of strong.sort((a, b) => b.power - a.power)) {
      if (item.power <= (best.get(item.kind) || 0)) continue;
      best.set(item.kind, item.power);
      const { mon } = item, rank = Number(G.rankOf?.(mon) ?? mon.rank) || 0;
      mons.push({
        id: mon.id, name: G.DEX[mon.id].name || '#' + mon.id, shiny: !!mon.shiny, level: mon.level, rank,
        taste: mon.taste ? { h: mon.taste.h, up: mon.taste.up, n: mon.taste.n } : null, ...mon.ban?.length ? { ban: [...mon.ban] } : {},
      });
    }
    const sign = JSON.stringify([week, climbers.length, mons.map(mon => [mon.id, mon.shiny, mon.level, mon.rank])]);
    let gain = null;
    try { const kept = JSON.parse(localStorage.getItem(GAIN)); if (kept?.sign === sign) gain = kept.gain; } catch {}
    return { mons, sign, gain };
  }
  const headline = ({ mons, gain }) => `培育屋里有 ${mons.length} 只 ${LEVEL} 级以上的，没有上塔` + (gain == null ? '' : gain >= 1 ? `，带上平均多打约 ${Math.round(gain)} 层` : '，带上也差不多');

  /* ---------- 对战塔页面 ---------- */
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
  function build(ns, data, signature) {
    const box = make('div', ROW), list = make('span', 'stp-mons'), text = make('p'), go = make('button', 'btn ghost', '去培育屋');
    box.dataset.sig = signature;
    for (const mon of data.mons.slice(0, SHOW)) {
      const pic = make('span', mon.shiny ? 'spider-shiny' : ''), img = make('img');
      img.alt = '';
      img.src = ns.UI.monSrc(mon.id, mon.shiny);
      pic.append(img);
      list.append(pic);
    }
    text.append(make('b', '', headline(data)), make('small', '', data.mons.slice(0, SHOW).map(mon => mon.name).join('、') + (data.mons.length > SHOW ? ' 等' : '')));
    go.type = 'button';
    go.onclick = () => ns.App.show('pension');
    box.append(list, text, go);
    return box;
  }
  function render() {
    const card = document.querySelector('#screen-tower.active .tw-card > .tw-in');
    if (!card) return;
    const ns = names(), old = card.querySelector(':scope > .' + ROW);
    let data = { mons: [] };
    try { data = read(ns); } catch {}
    const signature = data.mons.length ? JSON.stringify(data) : '';
    if ((old?.dataset.sig || '') === signature) return;
    old?.remove();
    // 放在最后面，游戏重画这一块时才不会弄混；显示位置由样式挪到按钮上面
    if (signature) card.append(build(ns, data, signature));
  }

  window.SpiderMainOps.add({
    'tower-pen': (_, ns) => ({ ...read(ns), level: LEVEL }),
    // 面板算出来能多打几层，记下来给游戏页一起用
    'tower-pen-gain': ({ sign, gain }) => {
      try { localStorage.setItem(GAIN, JSON.stringify({ sign, gain })); } catch {}
      render();
      return { ok: true };
    },
  });
  function boot() {
    const screen = document.getElementById('screen-tower');
    if (!screen) return void setTimeout(boot, 500);
    new MutationObserver(render).observe(screen, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    document.addEventListener('spider-tower-pen-change', render);
    render();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true }); else boot();
})();
