// 地下通道的「晶洞」页：右半边列出每种晶洞接下来会依次开出什么宝石。
// 每颗开出什么由「这种晶洞开过几颗」固定决定，这里照游戏的算法往后数，只读不开
(() => {
  'use strict';
  const FLAG = 'spiderGeodeNextEnabled', BOX = 'spider-geode-next', PAGE = '#screen-underground .ug-pg-geo, .ug .ug-pg-geo', FAR = 300;
  const enabled = () => { try { return localStorage.getItem(FLAG) !== '0'; } catch { return true; } };
  const names = () => window.__SPIDER_ROAD_NS__ || null;
  let tab = null, shown = 24, find = '', kinds = null, memo = null, drawn = '';

  // 各档会开出哪些属性，跟着已开放的地区走；仓库没变就不重算
  function kindsOf(ns) {
    const G = ns.Game, key = [Object.keys(G.S.dex || {}).length, G.S.mons.length, (G.S.adv?.unlocked ?? ''), ns.Mega?.open?.() ? 1 : 0].join('|');
    if (kinds?.key !== key) kinds = { key, list: ns.Underground.gemKinds() };
    return kinds.list;
  }
  // 超级晶洞附带的进化石：和游戏一样逐颗往后推，前面开出过的后面不再重复
  function stoneRun(ns) {
    const { Mega: M, Game: G, CONFIG } = ns, rule = CONFIG.UNDERGROUND.MEGA_STONES, S = G.S.under, got = new Set();
    let dry = S.stoneDry;
    const found = (key, shiny) => got.has(key + shiny) || M.found(key, shiny);
    return (n, roll) => {
      if (!rule || !M?.open?.()) return null;
      if (!G.regionDone('kalos')) { dry = 0; return null; }
      const keys = rule.KEYS.filter(key => M.byKey[key] && !(found(key, false) && found(key, true)));
      if (!keys.length) return null;
      const now = Number.isFinite(dry) ? dry : rule.KEYS.some(key => found(key, false) || found(key, true)) ? 0 : n;
      if (roll(20) >= Math.min(1, rule.RATE + Math.max(0, now + 2 - rule.PITY.FROM) * rule.PITY.STEP)) { dry = now + 1; return null; }
      dry = 0;
      const key = keys[Math.min(keys.length - 1, Math.floor(roll(21) * keys.length))], shiny = found(key, false) ? true : found(key, true) ? false : roll(22) < M.SHINY_FIRST;
      got.add(key + shiny);
      return { key, shiny };
    };
  }
  function next(ns, tier, count) {
    const G = ns.Game, S = G.S.under || {}, up = ns.CONFIG.UNDERGROUND.GEODE_UP, list = kindsOf(ns), from = Number(S.opened?.[tier]) || 0, stone = tier === 4 ? stoneRun(ns) : null, out = [];
    for (let i = 0; i < count; i++) {
      const roll = k => G.fixedRoll('geode' + tier, from + i, k);
      let to = tier;
      while (to < 3 && roll(to) < up[to]) to++;
      let real = to;
      while (real > 0 && !list[real]?.length) real--;
      if (!list[real]?.length) break;
      out.push({ key: list[real][Math.floor(roll(9) * list[real].length)], to: real, up: real > tier, stone: stone?.(from + i, roll) || null });
    }
    return out;
  }

  const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; };
  const button = (text, className, click) => { const node = make('button', className, text); node.type = 'button'; node.onclick = event => { event.stopPropagation(); click(); }; return node; };
  function draw(page) {
    const ns = names(), U = ns?.Underground, S = ns?.Game?.S?.under;
    let box = page.querySelector('#' + BOX);
    if (!enabled() || !S || !['gemKinds', 'gemType', 'gemName', 'gemTier'].every(name => typeof U?.[name] === 'function') || !ns.CONFIG.UNDERGROUND.GEODE_UP || !ns.CONFIG.UNDERGROUND.LOOT?.GEODES) {
      box?.remove();
      page.classList.remove('spider-geode-half');
      drawn = '';
      return;
    }
    const zh = text => ns._t?.(text) || text, have = [0, 1, 2, 3, ...ns.Mega?.open?.() ? [4] : []].map(i => Number(S.geodes?.[i]) || 0);
    // 没选过时先看手里有的里面最好的那种
    if (tab == null || tab >= have.length) tab = Math.max(0, have.findLastIndex(n => n > 0));
    const list = kindsOf(ns), stamp = [tab, shown, find, have.join(), (S.opened || []).join(), kinds.key, S.stoneDry, ns.Game.regionDone('kalos')].join('|');
    if (box && drawn === stamp) return;
    if (!memo || memo.key !== [tab, (S.opened || [])[tab], kinds.key, S.stoneDry].join('|')) memo = { key: [tab, (S.opened || [])[tab], kinds.key, S.stoneDry].join('|'), rows: next(ns, tab, FAR) };
    const rows = memo.rows, typeName = type => zh(ns.TYPES[type]?.fr || type), art = type => ns.UI.itemSrc('gem-' + type), tierName = i => zh(ns.CONFIG.UNDERGROUND.LOOT.GEODES[i]);
    if (!box) {
      box = make('div', 'zone-box');
      box.id = BOX;
      (page.querySelector('[data-ug-geos]') || page.firstElementChild)?.after(box);
      page.classList.add('spider-geode-half');
    }
    const head = make('div', 'zone-head');
    head.append(make('b', '', '接下来开出什么'), make('span', 'muted', ns.Game.regionDone('kalos') ? '顺序早就定好，先开后开都一样'
      : have.length > 4 ? '超级晶洞请等通关卡洛斯再开，现在开没有进化石；传说晶洞开出什么也会变' : '顺序早就定好。通关新地区后，传说晶洞开出什么会变'));
    const tabs = make('div', 'sgn-tabs');
    tabs.append(...have.map((n, i) => {
      const node = button('', 'sgn-tab t' + i, () => { tab = i; shown = 24; tick(); }), native = page.querySelector(`[data-ug-geode="${i}"] img`);
      if (native) { const img = make('img'); img.src = native.src; img.alt = ''; node.append(img); }
      node.append(make('span', '', tierName(i)), make('b', '', '×' + n));
      node.setAttribute('aria-pressed', String(tab === i));
      return node;
    }));
    const line = make('div', 'sgn-find'), select = make('select'), types = [...new Set(rows.map(row => U.gemType(row.key)))].sort((a, b) => typeName(a).localeCompare(typeName(b), 'zh'));
    select.setAttribute('aria-label', '找某种属性');
    select.append(...[['', '找某种属性…'], ...types.map(type => [type, typeName(type)])].map(([value, text]) => { const option = make('option', '', text); option.value = value; option.selected = value === find; return option; }));
    select.onchange = () => { find = select.value; tick(); };
    const spots = find ? rows.flatMap((row, i) => U.gemType(row.key) === find ? [i + 1] : []) : [];
    line.append(select, make('span', 'muted', find ? spots.length ? '在第 ' + spots.slice(0, 6).join('、') + ' 颗' : '往后 ' + FAR + ' 颗里都没有' : have[tab] ? `手里 ${have[tab]} 颗，开到虚线为止` : '手里没有这种，先看着'));
    const grid = make('div', 'sgn-grid');
    rows.slice(0, shown).forEach((row, i) => {
      const type = U.gemType(row.key), cell = make('span', 'sgn-cell t' + U.gemTier(row.key) + (i < have[tab] ? '' : ' is-later') + (find && type === find ? ' is-hit' : '')), img = make('img');
      if (i === have[tab] && i) grid.append(make('i', 'sgn-cut'));
      img.src = art(type); img.alt = ''; img.loading = 'lazy';
      cell.append(make('em', '', i + 1), img, make('small', '', typeName(type)));
      const stone = row.stone && ns.Mega.byKey[row.stone.key];
      if (row.up) cell.append(make('u', '', '升档'));
      if (row.stone) cell.append(make('u', 'is-stone', '进化石'));
      cell.title = `第 ${i + 1} 颗：${U.gemName(row.key)}` + (row.up ? `，升到${tierName(row.to)}` : '') + (row.stone ? `，附带${row.stone.shiny ? '异色' : ''}${zh(stone?.name || stone?.fr || row.stone.key)}` : '');
      grid.append(cell);
    });
    const more = shown < rows.length && shown < 120 ? [button('再看 24 颗', 'btn outline small sgn-more', () => { shown += 24; tick(); })] : [];
    box.replaceChildren(head, tabs, line, grid, ...more);
    drawn = stamp;
  }
  function tick() {
    for (const page of document.querySelectorAll(PAGE)) if (page.offsetParent || page.querySelector('#' + BOX)) { try { draw(page); } catch { page.querySelector('#' + BOX)?.remove(); page.classList.remove('spider-geode-half'); } }
  }
  document.addEventListener('spider-geode-next-change', () => { drawn = ''; tick(); });
  setInterval(() => { if (!document.hidden) tick(); }, 700);
  window.SpiderGeodeNext = { next, draw };
})();
