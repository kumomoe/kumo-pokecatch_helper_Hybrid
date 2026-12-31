// 垫球抓的取舍：第几球会中早就定好，会中的那球留给想要的，其余的球用打得最快的去垫。只做算术，不碰游戏
globalThis.SpiderPadPlan = (() => {
  'use strict';
  const TYPES = { mega: 'Mega 神兽', raid: '今日团闪', chroma: '第 6 阶闪光', legend: '普通神兽', roam: '游走神兽', arceus: '阿尔宙斯' };
  const DEFAULTS = { method: 'pad', keep: ['mega', 'raid', 'chroma', 'legend'], off: [], swaps: {}, warn: true, raid: false };
  const PROBE = 2;
  function clean(value) {
    const list = (x, ok) => Array.isArray(x) ? [...new Set(x.filter(ok))] : null, text = x => typeof x === 'string' && x.length < 60;
    return {
      method: value?.method === 'direct' ? 'direct' : 'pad', keep: list(value?.keep, x => Object.hasOwn(TYPES, x)) || [...DEFAULTS.keep], off: (list(value?.off, text) || []).slice(-80),
      swaps: Object.fromEntries(Object.entries(value?.swaps || {}).filter(([k, key]) => /^\d+$/.test(k) && text(key)).slice(-20)), warn: value?.warn !== false, raid: value?.raid === true,
    };
  }
  // 对它抛第 nth 球时抓到的机会。抛得多了每球加一点，团闪到了保底是必中
  const chance = (one, nth = 1) => one.sure && nth >= one.sure ? 1 : Math.min(1, one.p + Math.max(0, (one.tries || 0) + nth - 1 - (one.from ?? Infinity) + 1) * (one.step || 0));
  // 算「会不会误中」时，把正在生效的蔓莓果也算进去
  const risk = (one, nth) => Math.min(1, chance(one, nth) * (one.boost || 1));
  /* data: n 已经抛到第几球；need 往后每球要多少机会才中；targets 现在能打的；prefs 玩家的选择；skip 刚才打不过的 */
  function plan({ n, need, targets }, prefs, skip = []) {
    const usable = targets.filter(one => !skip.includes(one.key)), timed = one => one.ms > 0;
    const pads = usable.filter(one => one.pad !== false).sort((x, y) => Number(timed(y)) - Number(timed(x)) || (x.ms || 0) - (y.ms || 0));
    const lit = pads.filter(one => !prefs.off.includes(one.key)), fastest = lit.find(timed) || null;
    // 每颗会中的球分给谁：先看玩家指定的，再按「留给谁」的次序；同一类里把最快的留着垫球，先抓慢的
    const hits = [], left = new Set(usable);
    for (let i = 0; i < need.length && hits.length < 8 && left.size; i++) {
      const k = n + i + 1, able = [...left].filter(one => need[i] < one.p);
      const wanted = able.filter(one => prefs.keep.includes(one.type));
      const chosen = able.find(one => one.key === prefs.swaps[k]);
      if (!wanted.length && !chosen) continue;
      const pick = chosen || wanted.sort((x, y) => prefs.keep.indexOf(x.type) - prefs.keep.indexOf(y.type) || Number(x.key === fastest?.key) - Number(y.key === fastest?.key) || (y.ms || 0) - (x.ms || 0))[0];
      hits.push({ i: i + 1, k, key: pick.key, swapped: !!chosen, alts: able.map(one => one.key), only: [...new Set(able.map(one => one.type))].length === 1 ? pick.type : '' });
      left.delete(pick);
    }
    const [first] = hits;
    if (!usable.length) return { hits, pads, fastest, now: null };
    if (first?.i === 1) return { hits, pads, fastest, now: { kind: 'hit', key: first.key, until: first.k } };
    // 用谁垫：这一球不会中它的里面最快的；一直垫到它会中、或者轮到要抓的那球之前
    const limit = first ? first.i - 1 : need.length;
    const safe = one => { let i = 0; while (i < limit && need[i] >= risk(one, i + 1)) i++; return i; };
    const from = lit.length ? lit : pads, ok = from.map(one => ({ one, balls: safe(one) })).filter(x => x.balls > 0);
    if (!ok.length) {
      // 这一球谁抛都会中，又不是想要的：让给最慢的那只，快的留着
      const [slow] = [...from].sort((x, y) => (y.ms || Infinity) - (x.ms || Infinity));
      return { hits, pads, fastest, now: slow ? { kind: 'spare', key: slow.key, until: n + 1 } : null };
    }
    // 没打过的先各打两球，量一下快慢；快到要中的球了就不试了
    const fresh = ok.filter(x => !timed(x.one) && x.balls >= PROBE);
    if (fresh.length && limit > PROBE * fresh.length + 4) return { hits, pads, fastest, now: { kind: 'pad', key: fresh[0].one.key, until: n + PROBE, probe: true } };
    const { one, balls } = ok.sort((x, y) => Number(timed(y.one)) - Number(timed(x.one)) || (x.one.ms || 0) - (y.one.ms || 0))[0];
    return { hits, pads, fastest, now: { kind: 'pad', key: one.key, until: n + balls } };
  }
  return { TYPES, DEFAULTS, clean, chance, plan };
})();
