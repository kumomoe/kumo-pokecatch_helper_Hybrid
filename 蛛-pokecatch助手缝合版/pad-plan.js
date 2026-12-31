// 垫球抓的取舍：第几球会中早就定好，会中的那球留给想要的，其余的球用打得最快的去垫。只做算术，不碰游戏
globalThis.SpiderPadPlan = (() => {
  'use strict';
  const TYPES = { mega: 'Mega 神兽', raid: '今日团闪', chroma: '第 6 阶闪光', legend: '普通神兽', roam: '游走神兽', arceus: '阿尔宙斯' };
  // 「垫球」页：大师球留给谁，可以勾几类，哪一类先会中就停在哪一球前面
  const GOALS = { raid: '每日团闪', mega: 'Mega 团', arceus: '阿尔宙斯', chroma: '精英异色', legend: '普通神兽', roam: '游走神兽' };
  const DEFAULTS = { method: 'pad', keep: ['mega', 'raid', 'chroma', 'legend'], off: [], swaps: {}, warn: true, raid: false, goals: ['raid'], k: 0, pick: null, there: 0, fit: [] };
  const pickTypes = (value, or) => Array.isArray(value) ? Object.keys(GOALS).filter(type => value.includes(type)) : or;
  // LOW：游戏侧只报抽得比这低的号
  const PROBE = 2, LOW = .12;
  function clean(value) {
    const list = (x, ok) => Array.isArray(x) ? [...new Set(x.filter(ok))] : null, text = x => typeof x === 'string' && x.length < 60;
    return {
      method: value?.method === 'direct' ? 'direct' : 'pad', keep: list(value?.keep, x => Object.hasOwn(TYPES, x)) || [...DEFAULTS.keep], off: (list(value?.off, text) || []).slice(-80),
      swaps: Object.fromEntries(Object.entries(value?.swaps || {}).filter(([k, key]) => /^\d+$/.test(k) && text(key)).slice(-20)), warn: value?.warn !== false, raid: value?.raid === true,
      // 早一版只能选一类，存的是 goal
      goals: pickTypes(value?.goals, Object.hasOwn(GOALS, value?.goal) ? [value.goal] : [...DEFAULTS.goals]), fit: pickTypes(value?.fit, []), k: Math.max(0, Math.floor(Number(value?.k) || 0)), there: Math.max(0, Math.floor(Number(value?.there) || 0)),
      pick: text(value?.pick?.key) ? { key: value.pick.key, foe: Number(value.pick.foe) || 0, name: String(value.pick.name || '').slice(0, 30) } : null,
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
  /* ---------- 「垫球」页 ----------
   * lows：往后每一号里抽得低的，[第几号, 要多少机会才中]；kinds：每一类现在一球多少机会、吃着的果子再乘多少 */
  function table(lows, kinds) {
    return lows.flatMap(([k, low]) => {
      const types = Object.keys(GOALS).filter(type => low < kinds[type].p), fruit = Object.keys(GOALS).filter(type => low >= kinds[type].p && low < kinds[type].p * (kinds[type].boost || 1));
      return types.length || fruit.length ? [{ k, types, fruit }] : [];
    });
  }
  // 没点过哪一号，或者那一号已经过了、不中了，就用勾选的几类里最先会中的那一号。要吃着果子才中的不自动选，自己点的算数
  const goalK = (rows, n, { goals, k }) => {
    const has = types => goals.some(type => types.includes(type));
    return rows.find(row => row.k === k && k > n && (has(row.types) || has(row.fruit)))?.k || rows.find(row => row.k > n && has(row.types))?.k || 0;
  };
  // 那一号上，勾选的几类里谁会中。fruit：都要吃着果子才中
  function fitOf(rows, k, goals) {
    const row = rows.find(one => one.k === k), sure = goals.filter(type => row?.types.includes(type));
    return sure.length ? { types: sure, fruit: false } : { types: goals.filter(type => row?.fruit.includes(type)), fruit: true };
  }
  const names = types => types.map(type => GOALS[type]).join('、');
  /* 从第 n 球垫到第 k 球的前一球。垫的那只自己会中的那一球，换别的代垫一球；没有能代垫的就停。
   * subs 是能代垫的，快的在前 */
  function route({ n, lows, pad, subs, k }) {
    // 表里没有的号，只知道不低于 LOW；机会涨到这么高、或者到了保底，就当作会中
    const need = new Map(lows), miss = (one, at, nth) => need.has(at) ? need.get(at) >= risk(one, nth) : risk(one, nth) < LOW;
    if (!pad) return { kind: 'gone', breaks: [] };
    if (!k || n >= k) return { kind: 'past', breaks: [] };
    const breaks = [];
    let thrown = 0;
    for (let at = n + 1; at < k; at++) {
      if (miss(pad, at, thrown + 1)) { thrown++; continue; }
      const sub = subs.find(one => one.key !== pad.key && miss(one, at, 1));
      breaks.push({ k: at, key: sub?.key || '' });
      if (!sub) break;
    }
    const base = { breaks, balls: k - 1 - n }, [first] = breaks;
    if (n === k - 1) return { ...base, kind: 'there' };
    if (first?.k === n + 1) return first.key ? { ...base, kind: 'sub', key: first.key, until: n + 1 } : { ...base, kind: 'stop' };
    return { ...base, kind: 'pad', key: pad.key, until: first ? first.k - 1 : k - 1 };
  }
  return { TYPES, GOALS, DEFAULTS, clean, chance, plan, table, goalK, fitOf, names, route };
})();
