/* 队伍页和培育屋：按能力值排序，按钮在「蛛筛」里（trade-filter.js）。两页的开关和排序方式各存各的。 */
(() => {
  'use strict';

  const STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  // 排序方式只存在插件里：{ key: 'all' 或某一项能力, up: 从低到高, plain: 只看种族值 }
  const PC = { flag: 'spiderPcBaseSortEnabled', sort: 'spiderPcStatSort' };
  const PEN = { flag: 'spiderPenBaseSortEnabled', sort: 'spiderPenStatSort' };
  const PAGES = { 'pc-grid': PC, 'pen-grid': PEN };
  // 搜索栏只有一份，游戏切页时把它搬到当前页的格子前面
  const pageNow = () => PAGES[document.querySelector('.pc-sticky')?.nextElementSibling?.id] || PC;
  // 旧版本写进游戏存档里的排序名
  const OLD_KEYS = { baseStats: 'all', baseAtk: 'atk', baseSpa: 'spa' };
  const nativeFreeze = Object.freeze;
  const nativeDefineProperty = Object.defineProperty;
  const installed = new WeakSet();

  let apiRef = null;
  let sortedUids = [];
  const redraws = [];
  let defineHookActive = true;

  function current(page) {
    try {
      if (localStorage.getItem(page.flag) === '0') return null;
      const sort = JSON.parse(localStorage.getItem(page.sort));
      return sort?.key === 'all' || STATS.includes(sort?.key) ? sort : null;
    } catch {
      return null;
    }
  }

  // 数值直接用游戏算好的，和精灵详情页显示的一致
  function statValue(game, mon, { key, plain }) {
    const stats = plain ? game.DEX?.[mon.id]?.stats : game.cardStats(mon);
    if (!stats) return 0;
    return key === 'all' ? STATS.reduce((sum, stat) => sum + (stats[stat] || 0), 0) : stats[key] || 0;
  }

  const uidsOf = rows => rows.map(row => row?.m?.uid).filter(Boolean);

  // 地区分隔行留在原位，只在每一段里面重排
  function sortRows(game, rows, sort) {
    const values = new Map();
    for (const row of rows) if (row?.m) values.set(row.m, statValue(game, row.m, sort));
    const numberOf = mon => game.DEX[mon.id]?.num ?? mon.id;
    const compare = ({ m: a }, { m: b }) => values.get(b) - values.get(a) || b.level - a.level
      || game.rankOf(b) - game.rankOf(a) || numberOf(a) - numberOf(b);
    const out = [];
    let part = [];
    const flush = () => {
      part.sort(compare);
      if (sort.up) part.reverse();
      out.push(...part);
      part = [];
    };
    for (const row of rows) {
      if (row?.m) part.push(row);
      else { flush(); out.push(row); }
    }
    flush();
    return { rows: out, values };
  }

  // 玩家改用游戏自带的排序时，这边的排序跟着取消
  function wrapSortFilter(orig) {
    const wrapped = function (el, cfg) {
      if (el?.id === 'pc-sf' && cfg?.sort) for (const name of ['set', 'setRev']) {
        const native = cfg.sort[name];
        if (typeof native === 'function') cfg.sort[name] = function () {
          clearSort(pageNow());
          return native.apply(this, arguments);
        };
      }
      return orig.apply(this, arguments);
    };
    wrapped.__baseSortPatched = true;
    return wrapped;
  }
  function clearSort(page) {
    if (!current(page)) return;
    try { localStorage.removeItem(page.sort); } catch {}
    document.dispatchEvent(new CustomEvent('spider-pc-stat-sort'));
  }

  function wrapMonDetail(orig) {
    const wrapped = function (uid, list) {
      // 格子只画眼前几屏，左右翻页要用整份排好的名单
      if (Array.isArray(list) && current(PC) && sortedUids.includes(uid)) {
        const set = new Set(list);
        const ordered = sortedUids.filter(u => set.has(u));
        if (ordered.length) arguments[1] = ordered;
      }
      const opened = window.__SPIDER_ON_DETAIL__?.();
      const result = orig.apply(this, arguments);
      opened?.(uid);
      return result;
    };
    wrapped.__baseSortPatched = true;
    return wrapped;
  }

  // sprite-swap.js 在本脚本之前运行，借同一时机包住取图函数
  const UI_PATCHES = { sortFilter: wrapSortFilter, monDetail: wrapMonDetail, ...window.__SPIDER_SPRITE_WRAPS__ };
  const patchedFns = new Map();

  function definePropertyHook(target, prop, descriptor) {
    const patch = defineHookActive && UI_PATCHES[prop];
    if (patch && descriptor && typeof descriptor.get === 'function') {
      const origGet = descriptor.get;
      descriptor = Object.assign({}, descriptor, {
        get: function () {
          const fn = origGet.call(this);
          if (typeof fn !== 'function' || fn.__baseSortPatched) return fn;
          if (!patchedFns.has(prop)) patchedFns.set(prop, patch(fn));
          return patchedFns.get(prop);
        },
      });
    } else if (patch && descriptor && !('value' in descriptor) && typeof target?.[prop] === 'function' && typeof target.sortFilter === 'function') {
      // v0.6.35 起：封口时函数还是普通属性，只是锁上不让再改。锁之前换成包好的
      if (!patchedFns.has(prop)) patchedFns.set(prop, patch(target[prop]));
      descriptor = Object.assign({}, descriptor, { value: patchedFns.get(prop) });
    }
    return nativeDefineProperty(target, prop, descriptor);
  }

  /* 在游戏 __seal() 锁定 UI 函数前，先换成包装后的函数。 */
  Object.defineProperty = definePropertyHook;

  function install(api) {
    if (!api || installed.has(api) || typeof api.VGrid !== 'function') return null;
    installed.add(api);
    apiRef = api;

    let innerVGrid = api.VGrid;
    let outerActive = false;
    const outerVGrid = function (element) {
      const grid = innerVGrid.apply(this, arguments);
      const page = PAGES[element?.id];
      if (!page) return grid;
      const origSet = grid.set, { pin, rect, nearest } = grid;
      let lastArgs = null, native, before = [], shown = null, held = null;
      // 游戏按原来的顺序说「留住第几个」，拖动时滚远了才不会丢；换成排好以后的位置
      const toShown = index => shown && index >= 0 ? shown.indexOf(before[index]) : index;
      grid.pin = index => { held = index; return pin.call(grid, toShown(index)); };
      // 按能力值排着的时候，在电脑里拖来拖去没有意义，还会盖掉玩家自己排的顺序：放开就回原位。拖进队伍照常
      if (rect && nearest) {
        grid.rect = index => rect.call(grid, toShown(index));
        grid.nearest = (...at) => {
          if (!shown) return nearest.apply(grid, at);
          return held ?? before.indexOf(shown[nearest.apply(grid, at)]);
        };
      }
      grid.set = function (rows, draw) {
        const picked = api.Game?.S?.pcSort;
        if (OLD_KEYS[picked]) setTimeout(moveOldSort, 0);
        else if (page === PC && picked === 'custom' && native !== picked && native !== undefined) clearSort(PC); // 刚用拖动排了自定义顺序
        native = picked || '';
        lastArgs = Array.prototype.slice.call(arguments);
        const args = lastArgs.slice(), sort = Array.isArray(rows) && current(page);
        shown = null;
        if (page === PC) sortedUids = [];
        if (sort) try {
          const sorted = sortRows(api.Game, rows, sort);
          args[0] = sorted.rows;
          args[1] = row => {
            const html = draw(row);
            return row?.m ? html.replace(/<\/div>\s*$/, '<b class="spider-pc-stat">' + sorted.values.get(row.m) + '</b></div>') : html;
          };
          before = uidsOf(rows);
          shown = uidsOf(sorted.rows);
          if (page === PC) sortedUids = shown;
        } catch {}
        return origSet.apply(grid, args);
      };
      redraws.push(() => { if (lastArgs && element.clientWidth) grid.set.apply(grid, lastArgs); });
      return grid;
    };
    try {
      Object.defineProperties(outerVGrid, Object.fromEntries(
        Object.entries(Object.getOwnPropertyDescriptors(innerVGrid))
          .filter(([k]) => !['name', 'length', 'prototype', 'caller', 'arguments'].includes(k))
      ));
    } catch {}
    try {
      const descriptor = Object.getOwnPropertyDescriptor(api, 'VGrid');
      Object.defineProperty(api, 'VGrid', {
        configurable: true,
        enumerable: descriptor ? descriptor.enumerable : true,
        get: () => outerActive ? outerVGrid : innerVGrid,
        set: fn => { if (typeof fn === 'function') innerVGrid = fn; },
      });
      return () => { outerActive = true; };
    } catch {
      api.VGrid = outerVGrid;
      return () => {};
    }
  }

  // 旧版本把排序名写进了游戏存档，游戏自己不认识；换回自带的「能力」，排序方式转存到插件里
  function moveOldSort() {
    const save = apiRef?.Game?.S, key = OLD_KEYS[save?.pcSort];
    if (!key) return;
    save.pcSort = 'stats';
    try {
      if (!current(PC)) localStorage.setItem(PC.sort, JSON.stringify({ key }));
      apiRef.Game.save();
      apiRef.App.refresh();
    } catch {}
    document.dispatchEvent(new CustomEvent('spider-pc-stat-sort'));
  }

  function isNamespace(value) {
    return !!(value && typeof value === 'object'
      && 'STORY' in value && 'Adventure' in value && 'Game' in value && 'Underground' in value);
  }

  /* 捕获游戏命名空间并包住 VGrid；保留其他包装器的外层顺序，激活后由本插件最后重排。 */
  Object.freeze = new Proxy(nativeFreeze, {
    apply(target, receiver, args) {
      const candidate = args[0];
      const namespace = isNamespace(candidate);
      let activate = null;
      if (namespace) {
        try { activate = install(candidate); } catch {}
      }
      const result = Reflect.apply(target, receiver, args);
      if (namespace && defineHookActive) {
        defineHookActive = false;
        Object.defineProperty = nativeDefineProperty;
      }
      activate?.();
      return result;
    },
  });

  const refresh = () => {
    // 正在拖动时先不重画
    if (document.body?.classList.contains('mon-sorting')) setTimeout(refresh, 150);
    else for (const redraw of redraws) redraw();
  };
  document.addEventListener('spider-pc-base-sort-change', refresh);
})();
