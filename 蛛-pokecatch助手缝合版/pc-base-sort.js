/* 电脑队伍页面：原生「能力」排序旁追加按基础种族值 × 个体倍率排序的选项。 */
(() => {
  'use strict';

  const SORTS = [
    { key: 'baseStats', label: '基础能力', stat: 'all' },
    { key: 'baseAtk', label: '攻击', stat: 'atk' },
    { key: 'baseSpa', label: '特攻', stat: 'spa' },
  ];
  const SORT_KEYS = new Set(SORTS.map(s => s.key));
  const FLAG_KEY = 'spiderPcBaseSortEnabled';
  const nativeFreeze = Object.freeze;
  const nativeDefineProperty = Object.defineProperty;
  const installed = new WeakSet();

  let apiRef = null;
  let sortRevRef = null;
  let defineHookActive = true;
  let cachedSortFilter = null;
  let cachedMonDetail = null;
  let resetting = false;

  function enabled() {
    try {
      return localStorage.getItem(FLAG_KEY) !== '0';
    } catch {
      return true;
    }
  }

  /* 与游戏原生 statTotal 同源，仅剔除异色图鉴加成与等阶加成。 */
  function baseStatValue(api, mon, stat) {
    const stats = api?.Game?.DEX?.[mon?.id]?.stats;
    if (!stats) return 0;
    const raw = stat === 'all'
      ? (Number(stats.hp) || 0) + (Number(stats.atk) || 0) + (Number(stats.def) || 0)
        + (Number(stats.spa) || 0) + (Number(stats.spd) || 0) + (Number(stats.spe) || 0)
      : (Number(stats[stat]) || 0);
    return Math.round(raw * (Number(mon?.statMult) || 1));
  }

  function sortPcRows(api, rows, sortKey) {
    const rankOf = api.Game?.rankOf;
    const dexOf = api.Game?.DEX;
    const sortDef = SORTS.find(s => s.key === sortKey) || SORTS[0];
    const cmp = (x, y) => {
      const a = x && x.m;
      const b = y && y.m;
      if (!a || !b) return 0;
      const diff = baseStatValue(api, b, sortDef.stat) - baseStatValue(api, a, sortDef.stat);
      if (diff) return diff;
      const lv = (Number(b.level) || 0) - (Number(a.level) || 0);
      if (lv) return lv;
      const rk = (Number(rankOf?.(b) ?? b.rank) || 0) - (Number(rankOf?.(a) ?? a.rank) || 0);
      if (rk) return rk;
      return (dexOf?.[a.id]?.num ?? a.id) - (dexOf?.[b.id]?.num ?? b.id);
    };
    const desc = !!(sortRevRef && sortRevRef());
    const buckets = [];
    let bucket = null;
    for (const row of rows) {
      if (row && !row.m && row.sep) {
        bucket = { sep: row, items: [] };
        buckets.push(bucket);
      } else {
        if (!bucket) {
          bucket = { sep: null, items: [] };
          buckets.push(bucket);
        }
        bucket.items.push(row);
      }
    }
    const out = [];
    for (const b of buckets) {
      b.items.sort(cmp);
      if (desc) b.items.reverse();
      if (b.sep) out.push(b.sep);
      for (const item of b.items) out.push(item);
    }
    return out;
  }

  function sortRowsForCurrent(api, rows) {
    if (!enabled()) return rows;
    const sortKey = api.Game?.S?.pcSort;
    if (!SORT_KEYS.has(sortKey)) return rows;
    return sortPcRows(api, rows, sortKey);
  }

  function wrapSortFilter(orig) {
    const wrapped = function (el, cfg) {
      if (el && el.id === 'pc-sf' && cfg && typeof cfg.sorts === 'function') {
        const origSorts = cfg.sorts;
        cfg.sorts = function () {
          const groups = origSorts.apply(this, arguments);
          if (!enabled()) return groups;
          for (const group of groups) {
            if (!group || !Array.isArray(group.items)) continue;
            const idx = group.items.findIndex(item => Array.isArray(item) && item[0] === 'stats');
            if (idx < 0) continue;
            let at = idx + 1;
            for (const s of SORTS) {
              if (!group.items.some(item => Array.isArray(item) && item[0] === s.key)) {
                group.items.splice(at++, 0, [s.key, s.label]);
              }
            }
            break;
          }
          return groups;
        };
        sortRevRef = cfg.sort && typeof cfg.sort.rev === 'function' ? cfg.sort.rev : null;
      }
      return orig.apply(this, arguments);
    };
    wrapped.__baseSortPatched = true;
    return wrapped;
  }

  function wrapMonDetail(orig) {
    const wrapped = function (uid, list) {
      if (Array.isArray(list) && enabled() && apiRef && SORT_KEYS.has(apiRef.Game?.S?.pcSort)) {
        const grid = document.getElementById('pc-grid');
        if (grid) {
          const visible = Array.from(grid.querySelectorAll('.pc-cell[data-uid]'))
            .filter(el => getComputedStyle(el).display !== 'none')
            .map(el => el.dataset.uid);
          if (visible.includes(uid)) {
            const set = new Set(list);
            const ordered = visible.filter(u => set.has(u));
            if (ordered.length) arguments[1] = ordered;
          }
        }
      }
      return orig.apply(this, arguments);
    };
    wrapped.__baseSortPatched = true;
    return wrapped;
  }

  const UI_PATCHES = { sortFilter: wrapSortFilter, monDetail: wrapMonDetail };

  function definePropertyHook(target, prop, descriptor) {
    const patch = defineHookActive && UI_PATCHES[prop];
    if (patch && descriptor && typeof descriptor.get === 'function') {
      const origGet = descriptor.get;
      descriptor = Object.assign({}, descriptor, {
        get: function () {
          const fn = origGet.call(this);
          if (typeof fn !== 'function' || fn.__baseSortPatched) return fn;
          if (prop === 'sortFilter') {
            if (!cachedSortFilter) cachedSortFilter = wrapSortFilter(fn);
            return cachedSortFilter;
          }
          if (!cachedMonDetail) cachedMonDetail = wrapMonDetail(fn);
          return cachedMonDetail;
        },
      });
    }
    return nativeDefineProperty(target, prop, descriptor);
  }

  /* 在游戏 __seal() 锁定 UI 函数前，先拦截其 getter 的定义并返回包装后的函数。 */
  Object.defineProperty = definePropertyHook;

  function install(api) {
    if (!api || installed.has(api) || typeof api.VGrid !== 'function') return null;
    installed.add(api);
    apiRef = api;

    let innerVGrid = api.VGrid;
    let outerActive = false;
    const outerVGrid = function (element) {
      const grid = innerVGrid.apply(this, arguments);
      if (!element || element.id !== 'pc-grid') return grid;
      const origSet = grid.set;
      grid.set = function (rows) {
        let next = rows;
        if (Array.isArray(rows)) {
          try {
            if (!enabled() && apiRef && SORT_KEYS.has(apiRef.Game?.S?.pcSort)) {
              queueMicrotask(() => resetCustomSortIfDisabled(apiRef));
            }
            next = sortRowsForCurrent(api, rows);
          } catch {}
        }
        if (next === rows) return origSet.apply(grid, arguments);
        const args = Array.prototype.slice.call(arguments);
        args[0] = next;
        return origSet.apply(grid, args);
      };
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

  function resetCustomSortIfDisabled(api) {
    if (!api || resetting || enabled()) return false;
    const state = api.Game?.S;
    if (!state || !SORT_KEYS.has(state.pcSort)) return false;
    resetting = true;
    try {
      state.pcSort = 'stats';
      try { api.Game?.save?.(); } catch {}
      try { api.App?.refresh?.(); } catch {}
    } finally {
      resetting = false;
    }
    return true;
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
      if (activate) {
        activate();
        setTimeout(() => { try { resetCustomSortIfDisabled(apiRef); } catch {} }, 0);
        setTimeout(() => { try { resetCustomSortIfDisabled(apiRef); } catch {} }, 1200);
      }
      return result;
    },
  });

  document.addEventListener('spider-pc-base-sort-change', () => {
    try { resetCustomSortIfDisabled(apiRef); } catch {}
  });
})();
