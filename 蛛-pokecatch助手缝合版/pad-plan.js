// 垫球的取舍：第几球会中早就定好，会中的那球给想要的，其余的球用打得最快的去垫。只做算术，不碰游戏
globalThis.SpiderPadPlan = (() => {
  'use strict';
  // 「垫球」页：大师球留给谁，可以选几类，哪一类先会中就停在哪一球前面
  const GOALS = { raid: '每日团闪', mega: 'Mega 团', arceus: '阿尔宙斯', chroma: '精英异色', legend: '普通神兽', roam: '游走神兽' };
  const DEFAULTS = { v: 2, method: 'pad', raid: null, goals: ['raid'], k: 0, pick: null, keep: false, swap: true, there: 0, fit: [], only: {}, eats: {}, ding: true, eat: true, arceus: false, lend: true, sweepLend: true, lendSet: false, noRoam: true };
  // LOW：游戏侧只报抽得比这低的号。SELF：没量过的打一球当作 4 分钟
  const LOW = .12, SELF = 240000;
  const pickTypes = (value, or) => Array.isArray(value) ? Object.keys(GOALS).filter(type => value.includes(type)) : or;
  function clean(value) {
    const text = x => typeof x === 'string' && x.length < 60, whole = x => Math.max(0, Math.floor(Number(x) || 0));
    // 第 1 版存的：团闪那项没法知道是不是玩家自己关的，当作没动过；已经锁着一只的，自动换保持原样，免得一更新就把锁换掉
    const old = value?.v !== 2, first = typeof value?.raid === 'boolean' && !(old && !value.raid) ? value.raid : null, swap = old && text(value?.pick?.key) ? value.swap === true : value?.swap !== false || old;
    return {
      v: 2, method: value?.method === 'direct' ? 'direct' : 'pad', raid: first, ding: value?.ding !== false, eat: value?.eat !== false, keep: value?.keep === true, arceus: value?.arceus === true, swap,
      // 用团闪垫时借不借好友：「垫球」页和一键扫荡各管各的，一键日常另有自己的
      lend: value?.lend !== false, sweepLend: value?.sweepLend !== false, lendSet: value?.lendSet === true,
      // K 值表里只有游走神兽会中的那些行收起来
      noRoam: value?.noRoam !== false,
      // 早一版只能选一类，存的是 goal
      goals: pickTypes(value?.goals, Object.hasOwn(GOALS, value?.goal) ? [value.goal] : [...DEFAULTS.goals]), fit: pickTypes(value?.fit, []), only: Object.fromEntries(Object.entries(value?.only || {}).filter(([type, keys]) => Object.hasOwn(GOALS, type) && Array.isArray(keys)).map(([type, keys]) => [type, keys.filter(text).slice(0, 40)])), eats: Object.fromEntries(Object.entries(value?.eats || {}).filter(([type, mult]) => Object.hasOwn(GOALS, type) && mult > 1 && mult < 5)), k: whole(value?.k), there: whole(value?.there),
      pick: text(value?.pick?.key) ? { key: value.pick.key, foe: Number(value.pick.foe) || 0, name: String(value.pick.name || '').slice(0, 30) } : null,
    };
  }
  // 对它抛第 nth 球时抓到的机会。抛得多了每球加一点，团闪到了保底是必中
  const chance = (one, nth = 1) => one.sure && nth >= one.sure ? 1 : Math.min(1, one.p + Math.max(0, (one.tries || 0) + nth - 1 - (one.from ?? Infinity) + 1) * (one.step || 0));
  // 「锁住最快的来垫」锁哪只：打得最快、能一直留着的。团闪每天换、Mega 团每周换，不锁；抛得太多、每球机会涨过 5% 的也不锁
  const keeper = pads => pads.filter(one => ['legend', 'chroma'].includes(one.type) && one.pad !== false && one.secs > 0 && !(one.lost > .5) && chance(one) <= .05).sort((x, y) => x.secs - y.secs)[0] || null;
  // 「自动换成更快的」：比锁着的快 5% 以上才换，差一点点的是量出来的误差。now：锁着的那只打一球多久，不知道就不换
  const faster = (pads, now) => { const one = now > 0 ? keeper(pads) : null; return one && one.secs < now * .95 ? one : null; };
  // 团闪那个开关没动过时：垫球优先用团闪；一键日常要等您锁了一只来垫，才把团闪留着，不垫球的人照常每天打
  const raidFirst = prefs => prefs.raid !== false, raidKept = prefs => prefs.raid ?? !!prefs.pick;
  /* 用阿尔宙斯垫时，会抓到它的那一球要不要让给它。它一期只开一两天：错过这一次，下一次会中的那球要是赶不上了，就这次抓。
   * lows 里排在后面的第二个会中的号，按一球 secs 算，多留一小时 */
  function lastChance(one, { n, lows, now }) {
    const hits = lows.filter(([k, low]) => k > n && low < one.p).map(([k]) => k).sort((x, y) => x - y), left = (one.end || 0) - now;
    return !one.end || !hits[1] || (hits[1] - n) * (one.secs || 60000) * 1.2 + 3600000 > left;
  }
  // 算「会不会误中」时，把正在生效的蔓莓果也算进去
  // take：会中就让它中（阿尔宙斯再不抓就来不及了），不用换别的代垫
  const risk = (one, nth) => one.take ? 0 : Math.min(1, chance(one, nth) * (one.boost || 1));
  // 表里没有的号，只知道不低于 LOW；机会涨到这么高、或者到了保底，就当作会中
  const misser = lows => { const need = new Map(lows); return (one, at, nth) => need.has(at) ? need.get(at) >= risk(one, nth) : risk(one, nth) < LOW; };

  /* ---------- 「垫球」页 ----------
   * lows：往后每一号里抽得低的，[第几号, 要多少机会才中]；kinds：每一类现在一球多少机会，吃果最多能再乘多少 */
  function table(lows, kinds) {
    return lows.flatMap(([k, low]) => {
      const types = Object.keys(GOALS).filter(type => low < kinds[type].p), fruit = Object.keys(GOALS).filter(type => low >= kinds[type].p && low < kinds[type].p * (kinds[type].fruit || 1));
      return types.length || fruit.length ? [{ k, low, types, fruit }] : [];
    });
  }
  // 表里要列的行。noRoam：只有游走神兽会中的收起来；目标里选了游走神兽、或者自己点中的那一行照列
  const shown = (rows, { goals, noRoam }, k) => !noRoam || goals.includes('roam') ? rows : rows.filter(row => row.k === k || [...row.types, ...row.fruit].some(type => type !== 'roam'));
  // 没点过哪一号，或者那一号已经过了、不中了，就用选的几类里最先会中的那一号。要吃果的，开着「自动吃果」才自动选，关着时自己点的算数
  const goalK = (rows, n, { goals, k, eat }) => {
    const has = types => goals.some(type => types.includes(type));
    return rows.find(row => row.k === k && k > n && (has(row.types) || has(row.fruit)))?.k || rows.find(row => row.k > n && (has(row.types) || eat && has(row.fruit)))?.k || 0;
  };
  // 那一号上，选的几类里谁会中。fruit：其中要吃果才中的；全都要吃果才中、又没开自动吃果时也照列
  function fitOf(rows, k, goals, eat) {
    const row = rows.find(one => one.k === k), sure = goals.filter(type => row?.types.includes(type)), fruit = goals.filter(type => row?.fruit.includes(type));
    return { types: eat || !sure.length ? goals.filter(type => sure.includes(type) || fruit.includes(type)) : sure, fruit: eat || !sure.length ? fruit : [] };
  }
  const names = types => types.map(type => GOALS[type]).join('、');
  /* 表里的每一行，那一类里不是每只都会中的，写出是哪几只（who，编号和名字）。抛得多了机会涨上去的只有它自己，别的照旧 */
  function whoHits(rows, targets) {
    for (const row of rows) for (const type of row.types) {
      const all = targets.filter(one => one.type === type), hit = all.filter(one => row.low < chance(one));
      if (hit.length && hit.length < all.length) (row.who ||= {})[type] = hit.map(({ key, name }) => ({ key, name }));
    }
    return rows;
  }
  // 团闪快到保底了：一直拿它垫，垫到保底那一球它必中。把这一球也列进表里
  function addSure(rows, n, raid) {
    if (!raid?.sure) return rows;
    const k = n + raid.sure, old = rows.find(row => row.k === k);
    if (old) { old.sure = true; if (!old.types.includes('raid')) old.types.unshift('raid'); old.fruit = old.fruit.filter(type => type !== 'raid'); return rows; }
    return [...rows, { k, low: 1, types: ['raid'], fruit: [], sure: true }].sort((x, y) => x.k - y.k);
  }
  const textOf = (types, who = {}) => types.map(type => GOALS[type] + (who[type] ? '里的' + who[type].map(one => one.name).join('、') : '')).join('、');
  /* 从第 n 球垫到第 k 球的前一球。垫的那只自己会中的那一球，换别的代垫一球；没有能代垫的就停。
   * subs 是能代垫的，快的在前。leads：优先用它们垫的（今天的团闪、能抓的阿尔宙斯），它们会中的那一球才轮到 pad */
  function route({ n, lows, pad, leads = [], subs, k }) {
    const miss = misser(lows), main = [...leads, pad].filter(Boolean);
    if (!main.length) return { kind: 'gone', breaks: [] };
    if (!k || n >= k) return { kind: 'past', breaks: [] };
    const breaks = [], turns = [], thrown = new Map();
    for (let at = n + 1; at < k; at++) {
      const one = main.find(x => miss(x, at, (thrown.get(x.key) || 0) + 1));
      if (one) { thrown.set(one.key, (thrown.get(one.key) || 0) + 1); turns.push(one); continue; }
      const sub = subs.find(x => !main.some(y => y.key === x.key) && miss(x, at, 1));
      breaks.push({ k: at, key: sub?.key || '' });
      if (!sub) break;
      turns.push(sub);
    }
    // time：全程多久，有一只没算过就不知道。led：优先的那几只各垫了多少球
    const base = { breaks, balls: k - 1 - n, led: leads.filter(one => thrown.has(one.key)).map(one => ({ key: one.key, balls: thrown.get(one.key) })), time: turns.every(x => x.secs > 0) ? turns.reduce((sum, x) => sum + x.secs, 0) : 0 }, [first] = breaks, [now] = turns;
    if (n === k - 1) return { ...base, kind: 'there' };
    if (first?.k === n + 1) return first.key ? { ...base, kind: 'sub', key: first.key, until: n + 1 } : { ...base, kind: 'stop' };
    const change = turns.findIndex(x => x.key !== now.key);
    return { ...base, kind: 'pad', key: now.key, until: change < 0 ? n + turns.length : n + change };
  }

  /* ---------- 「一键扫荡 → 垫球抓」：第几球给谁、用谁垫，总用时最短 ----------
   * targets 现在能打的，secs 是打一球要多久（没有就是没量过）；wanted 要抓的；fruit 吃果最多能乘多少，1 就是不吃。
   * 每一个会中的号，要么给一只想要的，要么让一只不会中的垫过去。抓到一只，就少一只能垫的。把各种次序都走一遍，取总用时最短的。
   * 机会一样的归一类，类里先抓慢的：谁先谁后总球数不变，快的留着垫才省时间 */
  // 标了 first 的（优先用来垫的团闪）不管快慢都先用它垫。都标了的，快的先
  function best({ n, lows, targets, wanted, fruit = 1 }) {
    const want = targets.filter(one => wanted.has(one.key)), rank = one => one.first ? one.secs - 1e9 : one.secs, pads = targets.filter(one => one.pad !== false && one.secs > 0).sort((x, y) => rank(x) - rank(y)), none = { hits: [], total: 0, now: null };
    if (!want.length) return none;
    const reach = one => Math.min(1, chance(one) * (one.boost ? Math.max(one.boost, fruit) : 1)), miss = misser(lows);
    // 机会一样的归一类。好几只都抛得机会涨了、各不相同时，组合会多到算很久：把差不多的合成一类，按最低的那只算，宁可少算不会多算
    let groups;
    for (const step of [1e-6, .002, .005, .01, .02, .05, .1, 1]) {
      groups = new Map();
      for (const one of want) { const at = x => Math.floor(x / step + 1e-9), key = at(reach(one)) + '|' + at(risk(one)) + '|' + (one.pad !== false); groups.has(key) ? groups.get(key).push(one) : groups.set(key, [one]); }
      if ([...groups.values()].reduce((all, list) => all * (list.length + 1), 1) <= 20000) break;
    }
    const slow = one => one.secs > 0 && one.pad !== false ? rank(one) : Infinity;
    const kinds = [...groups.values()].map(list => ({ list: list.sort((x, y) => slow(y) === slow(x) ? 0 : slow(y) - slow(x)), reach: Math.min(...list.map(reach)) }));
    let states = 1;
    for (const kind of kinds) { kind.stride = states; states *= kind.list.length + 1; }
    const count = (state, kind) => Math.floor(state / kind.stride) % (kind.list.length + 1);
    // 抓到这些以后，还剩哪几只能垫（快的在前）
    const left = Array.from({ length: states }, (_, state) => { const gone = new Set(kinds.flatMap(kind => kind.list.slice(0, count(state, kind)).map(one => one.key))); return pads.filter(one => !gone.has(one.key)); });
    // 只会抓到垫的那只的号也算进来：那一球要换别的代垫
    const top = Math.max(...kinds.map(kind => kind.reach), ...pads.map(one => risk(one))), marks = lows.filter(([k, low]) => k > n && low < top).sort((x, y) => x[0] - y[0]).slice(0, 240);
    let cost = new Float64Array(states).fill(Infinity), before = n, end = null;
    const steps = [];
    cost[0] = 0;
    for (const [k, low] of marks) {
      const next = new Float64Array(states).fill(Infinity), how = new Int16Array(states).fill(-2);
      let least = Infinity;
      for (let state = 0; state < states - 1; state++) {
        if (cost[state] === Infinity) continue;
        const base = cost[state] + (k - before - 1) * (left[state][0]?.secs || SELF);
        let some = false;
        kinds.forEach((kind, at) => {
          const c = count(state, kind);
          if (c >= kind.list.length || low >= kind.reach) return;
          some = true;
          const to = state + kind.stride, value = base + (kind.list[c].secs || SELF);
          if (value < next[to]) { next[to] = value; how[to] = at; }
        });
        // 让过这一球：得有一只这一球不会中的来抛
        const safe = left[state].find(one => low >= risk(one));
        if (safe || !some) { const value = base + (safe?.secs || SELF); if (value < next[state]) { next[state] = value; how[state] = -1; } }
      }
      steps.push({ k, low, how });
      if (next[states - 1] < (end?.total ?? Infinity)) end = { total: next[states - 1], at: steps.length - 1, state: states - 1 };
      for (let state = 0; state < states - 1; state++) least = Math.min(least, next[state]);
      cost = next; before = k;
      if (end && least >= end.total) break;
    }
    // 看得到的 2000 球里排不完：先按抓得最多的来
    if (!end) {
      const size = state => kinds.reduce((sum, kind) => sum + count(state, kind), 0);
      for (let state = 0; state < states; state++) if (cost[state] < Infinity && (!end || size(state) > size(end.state) || size(state) === size(end.state) && cost[state] < end.total)) end = { total: cost[state], at: steps.length - 1, state };
    }
    const hits = [];
    if (end) for (let at = end.at, state = end.state; at >= 0; at--) {
      const { k, low, how } = steps[at];
      if (how[state] < 0) continue;
      const kind = kinds[how[state]], c = count(state, kind) - 1, one = kind.list[c];
      hits.unshift({ k, i: k - n, key: one.key, fruit: low < chance(one) ? 0 : low / chance(one) });
      state -= kind.stride;
    }
    // 每只大概什么时候抓到
    let time = 0, last = n;
    const out = new Set();
    for (const hit of hits) { const fast = pads.find(one => !out.has(one.key)); time += (hit.k - last - 1) * (fast?.secs || SELF) + (targets.find(one => one.key === hit.key).secs || SELF); hit.at = time; last = hit.k; out.add(hit.key); }
    const [first] = hits, total = end?.total || 0;
    if (first?.i === 1) return { hits, total, now: { kind: 'hit', key: first.key, until: first.k, fruit: first.fruit } };
    const limit = first ? first.k - 1 : n + 1, safe = one => { let at = n + 1; while (at <= limit && miss(one, at, at - n)) at++; return at - 1 - n; };
    const pad = pads.find(one => safe(one) > 0) || want.find(one => one.pad !== false && safe(one) > 0);
    if (pad) return { hits, total, now: { kind: 'pad', key: pad.key, until: n + safe(pad), next: first?.key || '' } };
    // 只剩游走的，或者能垫的这一球都会中：让想要的里面不会中的那只自己抛
    const own = want.find(one => safe(one) > 0) || want[0];
    return { hits, total, now: { kind: 'pad', key: own.key, until: n + 1, next: first?.key || '' } };
  }
  return { GOALS, DEFAULTS, clean, chance, keeper, faster, lastChance, raidFirst, raidKept, risk, table, shown, goalK, fitOf, names, textOf, whoHits, addSure, route, best };
})();
