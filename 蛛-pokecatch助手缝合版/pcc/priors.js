'use strict';
/* 服务器先验（可选）：读取随扩展打包的 data/priors.json。
 * 只做两件事：
 *   1. poolFor(spec)：把先验里的种类映射成「你拥有的」宝可梦，当预选；
 *   2. teamsFor(spec)：把先验候选队映射成 uid；缺任何一只就整队跳过。
 * 最终队伍和胜率仍由本地真实引擎复核；这里只提供起点，不报数。 */
(() => {
  const PCC = globalThis.PCC = globalThis.PCC || {};

  const CACHE = { data: null, loading: null, error: '', rankKeys: null };
  const saveCache = new WeakMap();
  const URL = () => {
    try { return chrome.runtime.getURL('data/priors.json'); } catch (e) { return ''; }
  };

  const version = () => {
    try { return chrome.runtime.getManifest().version; } catch (e) { return globalThis.PCC_VERSION || ''; }
  };
  function usable(d) {
    if (!d || (!d.targets && !d.ranks)) return null;
    if (d.schema && d.schema !== 2 && d.schema !== 3) { CACHE.error = '不支持的先验格式 schema=' + d.schema; return null; }
    CACHE.rankKeys = d.ranks ? Object.keys(d.ranks).map(Number).filter((x) => !isNaN(x)).sort((a, b) => a - b) : null;
    return d;
  }

  function load() {
    if (CACHE.data) return Promise.resolve(CACHE.data);
    // 用户脚本版会内嵌 globalThis.PCC_PRIORS；若已内嵌但格式不可用则不再重复 fetch
    if (globalThis.PCC_PRIORS) {
      const inline = usable(globalThis.PCC_PRIORS);
      if (inline) CACHE.data = inline;
      return Promise.resolve(CACHE.data);
    }
    if (CACHE.loading) return CACHE.loading;
    const url = URL();
    if (!url) return Promise.resolve(null);
    CACHE.loading = fetch(url).then((r) => (r.ok ? r.json() : null)).then((d) => {
      CACHE.data = usable(d);
      CACHE.error = CACHE.data ? '' : (CACHE.error || '没有可用的先验数据');
      if (!CACHE.data) CACHE.loading = null;
      return CACHE.data;
    }).catch((e) => {
      CACHE.loading = null;
      CACHE.error = String(e && e.message || e);
      return null;
    });
    return CACHE.loading;
  }
  // 按需懒加载：只在 battleBest 真正用到先验时再 fetch + JSON.parse（2.7 MB），不阻塞页面启动

  function keyOf(spec) {
    if (!spec) return '';
    if (spec.kind === 'chapter') return 'c:' + spec.chapter;
    if (spec.kind === 'league') return 'l:' + spec.region;
    if (spec.kind === 'zone') return 'z:' + spec.id + (spec.tier ? ':' + spec.tier : '');
    if (spec.kind === 'eliteLeague') return 'e:' + spec.region + ':' + spec.tier;
    if (spec.kind === 'roam') return 'r:' + spec.id;
    return '';
  }

  function forSave(save) {
    const s = save || (PCC.app && PCC.app.save);
    if (!s || typeof s !== 'object') return null;
    let entry = saveCache.get(s);
    if (!entry) { entry = { owned: null, rank: null }; saveCache.set(s, entry); }
    return { s, entry };
  }

  function ownedBySpecies(save, preferRank) {
    const ctx = forSave(save);
    if (!ctx) return new Map();
    const slot = preferRank ? 'ownedRank' : 'owned';
    if (ctx.entry[slot]) return ctx.entry[slot];
    const map = new Map();
    if (!Array.isArray(ctx.s.mons)) return (ctx.entry[slot] = map);
    // 只看 s.mons（在电脑/队伍中可参战的个体），与战斗引擎 G.getMon 一致
    for (const m of ctx.s.mons) {
      const old = map.get(m.id);
      const better = !old || (preferRank
        ? ((m.rank || 0) > (old.rank || 0) || ((m.rank || 0) === (old.rank || 0) && m.level > old.level))
        : (m.level > old.level || (m.level === old.level && (m.rank || 0) > (old.rank || 0))));
      if (better) map.set(m.id, m);
    }
    ctx.entry[slot] = map;
    return map;
  }

  /* 队伍等阶：优先看当前 6 只队伍的中位等阶；队伍不完整时看全部持有宝可梦。
   * 混合等阶时取中位数，避免一只低阶把整队拖到最低档。 */
  function rankOf(save) {
    const ctx = forSave(save);
    if (!ctx || !PCC.world) return 4;
    if (ctx.entry.rank != null) return ctx.entry.rank;
    const s = ctx.s;
    const all = PCC.world(s).ownedMons();
    const by = new Map(all.map((m) => [m.uid, m]));
    const team = (s.team || []).map((u) => by.get(u)).filter(Boolean);
    const list = team.length >= 6 ? team : all;
    const ranks = list.map((m) => +m.rank || 0).sort((a, b) => a - b);
    ctx.entry.rank = ranks.length ? ranks[Math.floor((ranks.length - 1) / 2)] : 4;
    return ctx.entry.rank;
  }

  function rowOf(spec, save) {
    const d = CACHE.data;
    if (!d) return null;
    const key = keyOf(spec);
    if (!key) return null;
    if (d.ranks) {
      const r = rankOf(save);
      // 按等阶距离从近到远回退查找，避免高阶玩家打低阶精英目标返回 null
      const keys = (CACHE.rankKeys || []).slice().sort((a, b) => Math.abs(a - r) - Math.abs(b - r));
      for (const k of keys) {
        const set = d.ranks[String(k)];
        const row = set && (set.targets ? set.targets[key] : set[key]);
        if (row) return row;
      }
      return null;
    }
    return (d.targets && d.targets[key]) || null;
  }

  /* 兼容 schema v2（对象数组）与 schema v3（紧缩元组 [speciesIds, teamIds[]]） */
  function speciesIdsOf(row) {
    if (Array.isArray(row)) return Array.isArray(row[0]) ? row[0] : [];
    return (row.species || []).map((s) => (typeof s === 'number' ? s : s && s.id)).filter(Boolean);
  }
  function teamEntriesOf(row) {
    if (Array.isArray(row)) return (Array.isArray(row[1]) ? row[1] : []).map((ids) => ({ ids, label: '' }));
    return (row.teams || []).map((t) => ({ ids: (t.team || []).map((s) => (typeof s === 'number' ? s : s && s.id)).filter(Boolean), label: t.label || '' }));
  }

  /* 先验种类 → 你拥有的 uid；最多 10 只，按先验顺序。
   * 用户自己的预选由调用方放在前面，先验只补空位。 */
  function poolFor(spec, save) {
    const row = rowOf(spec, save);
    if (!row) return [];
    const owned = ownedBySpecies(save, !!(spec && spec.levels && spec.levels !== 'real'));
    const out = [], seen = new Set();
    const add = (id) => {
      if (seen.has(id) || out.length >= 10) return;
      const m = owned.get(id);
      if (!m) return;
      seen.add(id);
      out.push(m.uid);
    };
    for (const id of speciesIdsOf(row)) add(id);
    for (const t of teamEntriesOf(row)) for (const id of t.ids) add(id);
    return out;
  }

  /* 先验候选队 → uid；缺任何一只就跳过；最多 2 队，避免挤掉「上次最强」。 */
  function teamsFor(spec, save) {
    const row = rowOf(spec, save);
    if (!row) return [];
    const owned = ownedBySpecies(save, !!(spec && spec.levels && spec.levels !== 'real'));
    const out = [];
    for (const t of teamEntriesOf(row)) {
      const uids = [];
      let ok = true;
      for (const id of t.ids) {
        const m = owned.get(id);
        if (!m) { ok = false; break; }
        uids.push(m.uid);
      }
      if (!ok || uids.length !== 6 || new Set(uids).size !== uids.length) continue;
      out.push({ team: uids, prev: false, label: 'prior:' + t.label });
      if (out.length >= 2) break;
    }
    return out;
  }

  PCC.priors = {
    load, keyOf, poolFor, teamsFor, rankOf,
    data: () => CACHE.data,
    error: () => CACHE.error,
  };
})();
