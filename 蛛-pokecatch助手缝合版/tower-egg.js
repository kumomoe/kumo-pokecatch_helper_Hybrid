// 对战塔的奖励蛋：算出每一颗会孵出谁，并把闪光立绘放到游戏「对战塔」页面「开始挑战」上面的图片里
(() => {
  'use strict';

  const FLAG = 'spiderTowerEggArtEnabled', ROW = 'spider-tower-eggs';
  const names = () => window.__SPIDER_ROAD_NS__ || null;

  /* ---------- 预测 ---------- */
  // 名单和抽法与游戏一致：先抽从没得过闪光的家族，再抽手里没有闪光的家族，所以结果会随收藏变化
  let memo = null;
  function read(ns) {
    const G = ns?.Game, S = G?.S, tower = ns?.Tower, floors = ns?.CONFIG?.TOWER?.STEPS?.EGGS;
    if (!S || !Array.isArray(floors) || typeof tower?.weekKey !== 'function' || ['fixedRoll', 'isDup', 'famPool', 'famRoot', 'nativeHome', 'regionDone'].some(name => typeof G[name] !== 'function')) {
      return { error: '当前游戏版本无法读取对战塔的蛋。' };
    }
    if (tower.unlocked?.() === false) return { error: '对战塔还没有开放。' };
    const week = tower.weekKey(), waiting = Array.isArray(S.tower?.eggs) ? S.tower.eggs : [], paid = Number(S.tower?.paid?.[week]) || 0;
    const owned = G.ownedMons();
    const key = [S.trainer?.since, S.trainer?.id, week, paid, JSON.stringify(waiting), owned.length, owned.filter(mon => mon.shiny).map(mon => mon.id).join(),
      Object.keys(S.dex || {}).filter(id => S.dex[id]?.shiny).length, (G.tradingMons?.() || []).length].join('|');
    if (memo?.key === key) return memo.data;
    const evolved = new Set(Object.values(ns.EVOLUTIONS).flat().map(item => item.to));
    const regions = ns.STORY.REGIONS.filter(item => item.dex && (item.key === 'kanto' || G.regionDone(item.key)));
    const banned = new Set([...ns.CONFIG.PENSION?.NO_EGG || [], ...ns.CONFIG.ONLINE_TRADE?.QUEST || []]);
    const all = ns.POKEDEX.filter(item => G.DEX[item.id] && !item.legendary && !item.mythical && !evolved.has(item.id) && !banned.has(item.id) &&
      regions.some(({ dex }) => item.id >= dex[0] && item.id <= dex[1])).map(item => item.id);
    const baseOf = id => ns.FORMS?.baseOf?.(id) ?? id; // 别的形态也算抓过这一种
    const pools = new Map(), family = id => {
      const home = G.nativeHome(id, undefined);
      if (!pools.has(home)) {
        const shiny = G.famPool(home, true);
        pools.set(home, { ids: new Set(shiny.map(mon => baseOf(mon.id))), roots: new Set(shiny.map(mon => G.famRoot(baseOf(mon.id)))) });
      }
      return pools.get(home);
    };
    const fresh = all.filter(id => !G.isDup({ id, shiny: true }, G.nativeHome(id, undefined)));
    const unseen = fresh.filter(id => !family(id).ids.has(id));
    const newFamily = unseen.filter(id => !family(id).roots.has(G.famRoot(id)));
    // v0.6.351 起最先抽这一档：整个家族从没得过闪光；没有这样的家族了，就抽自己没得过闪光的
    const unown = new Set(ns.UNOWN?.ids || []), head = id => G.candyFamily(unown.has(+id) ? 201 : baseOf(+id));
    const had = typeof G.neverShiny === 'function' && typeof G.candyFamily === 'function' ? new Set([
      ...Object.keys(S.dex || {}).filter(id => S.dex[id]?.shiny), ...[...owned, ...G.tradingMons?.() || []].filter(mon => mon?.shiny).map(mon => mon.id),
    ].map(head)) : null;
    const never = ids => {
      if (!had) return [];
      const list = ids.filter(id => !had.has(head(id)));
      return list.length ? list : ids.filter(id => !G.shinyGot?.(id));
    };
    // 蛋按顺序打开，前一颗孵出的精灵会从后一颗的名单里去掉
    const got = new Set(), nameOf = id => G.DEX[id]?.name || '#' + id;
    const draw = ({ w, f }) => {
      const list = [never(fresh.filter(id => !got.has(id))), ...[newFamily, unseen, fresh].map(ids => ids.filter(id => !got.has(id)))].find(ids => ids.length) || (all.length ? all : [25]);
      const id = [...list].sort((a, b) => a - b)[Math.floor(G.fixedRoll('tower', w + ':' + f) * list.length)] || 25;
      got.add(id);
      had?.add(head(id));
      return { id, name: nameOf(id) };
    };
    const rows = waiting.map(egg => ({ floor: egg.f, old: egg.w !== week, state: 'waiting', ...draw(egg) }));
    for (const floor of floors) {
      if (waiting.some(egg => egg.w === week && egg.f === floor)) continue;
      if (paid < floor) { rows.push({ floor, state: 'locked', ...draw({ w: week, f: floor }) }); continue; }
      const mon = owned.find(item => item.tw === week + ':' + floor);
      rows.push({ floor, state: 'opened', id: mon?.id || 0, name: mon ? nameOf(mon.id) : '' });
    }
    const order = { opened: 0, waiting: 1, locked: 2 };
    const data = { rows: rows.sort((a, b) => !!b.old - !!a.old || order[a.state] - order[b.state] || a.floor - b.floor) };
    memo = { key, data };
    return data;
  }
  // 蛋的结果要是由游戏服务器决定，就算不出来。和游戏开蛋时看的是同一个开关
  function byServer(ns) {
    try { return !ns.CONFIG?.SOLO && !!ns.Cloud?.eggServer; } catch { return false; }
  }
  window.SpiderTowerEggs = { read, byServer };

  /* ---------- 对战塔页面 ---------- */
  const enabled = () => { try { return localStorage.getItem(FLAG) !== '0'; } catch { return true; } };
  const STATE = { opened: '已孵出', waiting: '待打开', locked: '' };
  function picture(ns, id) {
    const img = document.createElement('img');
    img.alt = '';
    img.decoding = 'async';
    // 没有大图时改用图标
    img.onerror = () => { img.onerror = null; img.src = ns.UI.monSrc(id, true); };
    img.src = ns.UI.artSrc?.(id, true) || ns.UI.monSrc(id, true);
    return img;
  }
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
  function build(ns, rows, server, signature) {
    const box = make('div', ROW);
    box.dataset.sig = signature;
    box.append(make('p', '', server ? '奖励蛋改由游戏服务器决定，暂时无法预测' : rows.some(row => row.old) ? '奖励蛋会孵出' : '本周奖励蛋会孵出'));
    if (server) return box;
    const list = make('div', 'ste-list');
    for (const row of rows) {
      const item = make('figure', 'ste-mon is-' + row.state), name = make('b', '', row.name);
      name.prepend(make('i', 'shiny-ico'));
      item.append(picture(ns, row.id), make('small', '', (row.old ? '以前 ' : '') + row.floor + ' 层' + (STATE[row.state] ? ' · ' + STATE[row.state] : '')), name);
      list.append(item);
    }
    box.append(list);
    return box;
  }
  function render() {
    const hero = document.querySelector('#screen-tower.active .tw-card > .mp-hero');
    if (!hero) return;
    const ns = names(), old = hero.querySelector(':scope > .' + ROW);
    let rows = [], server = false;
    if (enabled()) try {
      server = byServer(ns);
      rows = (read(ns).rows || []).filter(row => row.id);
    } catch {}
    const signature = rows.length ? JSON.stringify([server, rows]) : '';
    if ((old?.dataset.sig || '') === signature) return;
    old?.remove();
    if (signature) hero.append(build(ns, rows, server, signature));
  }

  function start() {
    const screen = document.getElementById('screen-tower');
    if (!screen) return false;
    // 游戏刷新页面时会清掉这一行，当场补上就不会闪
    new MutationObserver(render).observe(screen, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    document.addEventListener('spider-tower-egg-change', render);
    // 收藏变了结果也会变，停在这一页时隔几秒再看一次
    setInterval(() => { if (!document.hidden) render(); }, 5000);
    render();
    return true;
  }
  function boot() { if (!start()) setTimeout(boot, 500); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
})();
