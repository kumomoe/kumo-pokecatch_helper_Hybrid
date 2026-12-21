/* Multi-plan expansion for a selected species at one shiny slot K.
 *
 * The new project's next-slot list is intentionally de-duplicated by species.
 * This module keeps the v9.2 routing view: all routes / phases / tides /
 * phenomenon kinds that can produce the selected species at the same K.
 * Pure read-only calculation.
 */
(() => {
  'use strict';
  if (globalThis.PCSPPlans) return;
  const D = globalThis.PCSP && PCSP.D;
  if (!D) { console.warn('[PCSPPlans] 缺少 PCSP'); return; }
  const mons = PCSP.mons;

  /* 实测定标：只对指定目标 K 强制入口值；不做对错校正。
   * entryOffset 是相对 K - restart 的偏移：-1 / 0 / +1 / +2。 */
  function forcedEntryFor(K, restart) {
    const c = globalThis.PCT_ENTRY_TEST;
    if (!c || !c.enabled || Number(c.K) !== Number(K)) return null;
    const off = Number(c.entryOffset);
    return Number.isFinite(off) ? Number(K) - Number(restart) + off : null;
  }

  function regionName(ch) {
    const r = D.regions.find(x => x.key === D.chapters[ch].region);
    return r ? r.name : D.chapters[ch].region;
  }
  function areasOf(r) {
    if (Array.isArray(r.areas) && r.areas.length) return r.areas.slice();
    const h = String(r.habitat || ''), bar = h.indexOf('|');
    return bar < 0 ? [] : h.slice(bar + 1).split('+').filter(Boolean);
  }
  function veilOk(s, r, id) {
    if (!r.veil) return true;
    if (s.adv && s.adv.gifts && s.adv.gifts[r.veil.after]) return true;
    const m = mons.get(id);
    const types = r.veil.types || [];
    return !(types.some(t => m && m.types.includes(t)) || (r.veil.ids || []).includes(id));
  }
  function phenomNodeChance(r) {
    const P = D.phenom || {};
    if (!P.CHANCE || !D.chapters[r.ch]) return 0;
    const reg = D.chapters[r.ch].region;
    if ((P.REGIONS || []).length && P.REGIONS.indexOf(reg) < 0) return 0;
    const n = (D.chapters[r.ch].steps || []).filter(s => typeof s.route === 'number').length;
    const c0 = Number(P.CHANCE[0]) || 0, c1 = Number(P.CHANCE[1]) || 0;
    const item = P.ITEM == null ? 0 : Number(P.ITEM);
    return Math.max(0, ((c0 + c1) / 2) / Math.max(1, n) * (1 - item));
  }
  function currentClock(now) {
    const d = new Date(now), h = d.getHours();
    return {
      phase: (h >= 20 || h < 8) ? 'night' : (h >= 10 ? 'day' : 'morning'),
      season: ['spring', 'summer', 'autumn', 'winter'][Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5 / 3) % 4]
    };
  }
  function conditionCost(cond, cur) {
    let n = 0;
    if (cond[0] !== cur.phase) n += 4;
    if (cond[1] !== cur.season) n += 2;
    if (cond[2]) n += 1;
    return n;
  }
  function atK(data, K, opts = {}) {
    if (!data || !data.save || !Number.isSafeInteger(K)) return [];
    const s = data.save;
    const live = data.live || {};
    const now = live.now || Date.now();
    const start = Number.isFinite(live.wildN) ? live.wildN : 0;
    const distance = K - start + 1;
    if (!(distance > 0)) return [];
    const contexts = data.contexts || [];
    const only = opts.onlyIds ? new Set([...opts.onlyIds].map(Number)) : null;
    const tiers = {};
    for (const [id, v] of Object.entries((data.capture && data.capture.species) || {})) {
      if (v && v.tier) tiers[id] = v.tier;
    }
    const day = PCSP.parisDay(now);
    const cur = currentClock(now);
    const unlocked = s.adv && s.adv.unlocked != null ? Number(s.adv.unlocked) : 0;
    const out = new Map();

    for (const [i, r] of D.routes.entries()) {
      if (!r.wild || D.chapters[r.ch].league) continue;
      if (opts.region && opts.region !== 'all' && D.chapters[r.ch].region !== opts.region) continue;
      if (opts.unlockedOnly !== false && r.ch > unlocked) continue;
      const env = contexts[i];
      if (!env || env.open === false) continue;
      const variant = PCSP.currentVariant(r, day);
      for (const group of variant.pools) {
        const raw = group.pool.filter(e => !e.requires || e.requires.every(key => s.adv && s.adv.gifts && s.adv.gifts[key]));
        if (!raw.length) continue;
        const kinds = [null, ...(!opts.ordinaryOnly && r.phenom ? [r.phenom] : [])];
        for (const kind of kinds) {
          if (only) {
            const pot = PCSP.potential(r, raw, kind);
            let hit = false;
            for (const id of only) if (pot.has(id)) { hit = true; break; }
            if (!hit) continue;
          }
          for (const cond of group.conditions) {
            if (cond[1] !== env.season) continue;
            if ((cond[2] || null) !== (env.weather || null)) continue;
            const phase = cond[0];
            if (env.phase && phase !== env.phase) continue;
            if (r.night && phase !== 'night') continue;
            if (r.day && phase === 'night') continue;
            if (D.chapters[r.ch].day && r.ch === unlocked && phase !== 'day') continue;
            const tides = r.tide ? [r.tide] : (env.tide ? [env.tide] : ['low', 'high']);
            for (const tide of tides) {
              if (env.tide && tide !== env.tide) continue;
              const before = PCSP.prefix(r, phase, tide);
              const reachable = distance + (opts.everyPatch ? 1 : 0) - before;
              if (reachable <= 0) continue;
              const lastSlot = Math.min(r.wild, reachable);
              let outs;
              try { outs = PCSP.outcomes(s, r, raw, K, kind, cond[2], now, tiers); }
              catch (e) { continue; }
              const pn = kind ? phenomNodeChance(r) : 1;
              for (const o of outs) {
                if (!(o.p > 0)) continue;
                if (only && !only.has(o.id)) continue;
                const mon = mons.get(o.id);
                if (!mon) continue;
                if (!veilOk(s, r, o.id)) continue;
                const p = o.p * pn;
                if (!(p > 0)) continue;
                const slot = lastSlot;
                const restart = before + slot;
                const burn = distance - restart;
                const key = `${i}|${phase}|${tide}|${kind || ''}|${o.id}`;
                const prev = out.get(key);
                if (prev && prev.p >= p) continue;
                out.set(key, {
                  id: o.id,
                  name: mon.name,
                  types: mon.types ? [...mon.types] : [],
                  p,
                  share: o.share == null ? null : o.share,
                  ch: r.ch,
                  chapter: D.chapters[r.ch].name,
                  route: i,
                  routeName: r.label || r.name,
                  map: r.label || r.name,
                  regionKey: D.chapters[r.ch].region,
                  regionName: regionName(r.ch),
                  phase,
                  season: cond[1],
                  weather: cond[2] || null,
                  tide,
                  kind: kind || null,
                  kindLabel: kind ? ((D.phenomLabels && D.phenomLabels[kind]) || kind) : '',
                  before,
                  slot,
                  restart,
                  burn,
                  distance,
                  K,
                  /* 追踪卡展示的 K+1 才是闪点；入口按展示闪点减 restart 算，
                     再晚 1 场（restart 切换判定点 +1，10.4.19 实测 +2 进晚一场）：
                     entryK = (K+2) - restart。
                     实测定标版本直接使用指定入口值，entryShift 归零。*/
                  entryK: forcedEntryFor(K, restart) == null ? (K + 2) - restart : forcedEntryFor(K, restart),
                  entryShift: forcedEntryFor(K, restart) == null ? 1 : 0,
                  areas: areasOf(r),
                  areaName: r.label || r.name,
                  spot: variant.spot,
                  phenomNode: kind ? pn : 0,
                  conditionCost: conditionCost(cond, cur),
                  conditions: [phase, cond[1], cond[2]].filter(Boolean).map(c => D.conditions[c] || c).join(' · ')
                });
              }
            }
          }
        }
      }
    }
    const candidates = [...out.values()];
    if (opts.everyPatch) {
      return candidates.flatMap(plan => {
        const sites = [];
        for (let slot = 1; slot <= plan.slot; slot++) {
          const restart = plan.before + slot;
          const entryK = K + 2 - restart;
          if (entryK < start || entryK > K) continue;
          sites.push({...plan, slot, restart, entryK, entryShift:1, burn:distance - restart});
        }
        return sites;
      }).sort((a,b) => b.p-a.p || a.entryK-b.entryK || a.ch-b.ch);
    }
    return candidates.sort((a, b) =>
      (b.p - a.p) || (a.restart - b.restart) || (a.conditionCost - b.conditionCost) || (a.ch - b.ch) || (a.id - b.id)
    );
  }
  function forSpecies(data, K, id, opts = {}) {
    return atK(data, K, { ...opts, onlyIds: new Set([Number(id)]) });
  }
  globalThis.PCSPPlans = { atK, forSpecies };
})();
