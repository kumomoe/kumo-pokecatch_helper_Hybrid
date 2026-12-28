// 喂糖的算法：把要练的几阶放在一起算，找出最省的喂法。只算，不动任何东西
(() => {
  'use strict';

  const EXP_KEYS = ['exp-candy-big', 'exp-candy-xl', 'exp-candy-m', 'exp-candy-s'];
  const MAX = 100, AFTER_RANK_UP = 5;
  const worth = (use, values) => Object.entries(use).reduce((sum, [key, n]) => sum + values[key] * n, 0);

  // 至少凑够 need 点经验：浪费最少，其次颗数最少；凑不出来返回 null
  function combine(need, stock, values) {
    if (need <= 0) return {};
    let best = null;
    const use = {};
    const walk = (i, left, count) => {
      if (left <= 0 || i === EXP_KEYS.length) {
        if (left <= 0 && (!best || -left < best.waste || (-left === best.waste && count < best.count))) best = { waste: -left, count, use: { ...use } };
        return;
      }
      const key = EXP_KEYS[i], value = values[key], max = Math.floor(stock[key] || 0), exact = Math.ceil(left / value);
      const choices = new Set();
      for (const n of [exact, exact - 1, exact - 2, exact - 3]) if (n >= 0) choices.add(Math.min(max, n));
      for (const n of choices) {
        if (n) use[key] = n; else delete use[key];
        walk(i + 1, left - n * value, count + n);
      }
      delete use[key];
    };
    walk(0, need, 0);
    return best?.use || null;
  }

  // 从现在喂到 target 阶满级，要经过哪几段。徽章不够时等级有上限（cap），只喂到上限
  const topOf = mon => Math.min(MAX, mon.cap || MAX);
  function stagesOf(mon, target, table) {
    const top = topOf(mon);
    const stages = [];
    for (let rank = mon.rank; rank <= Math.max(mon.rank, target); rank++) {
      const now = rank === mon.rank, start = now ? mon.level : AFTER_RANK_UP;
      if (start >= top) continue;
      const need = [];
      for (let level = start; level < top; level++) need.push(table[rank][level]);
      if (now) need[0] = Math.max(1, need[0] - (mon.xp || 0));
      stages.push({ rank, start, need, top });
    }
    return stages;
  }

  // 神奇糖果一律用在最费经验的那几级；等级越高、阶数越高越费，所以都落在每一段的末尾
  function withRare(stages, count) {
    const levels = stages.flatMap((stage, i) => stage.need.map((xp, at) => ({ i, at, xp }))).sort((a, b) => b.xp - a.xp || b.i - a.i || b.at - a.at);
    const rare = stages.map(() => 0);
    for (const { i } of levels.slice(0, count)) rare[i]++;
    return stages.map(({ need }, i) => ({ rare: rare[i], xp: need.slice(0, need.length - rare[i]).reduce((sum, xp) => sum + xp, 0) }));
  }

  // 几段一起分经验糖：先后顺序会影响零头浪费多少，几种顺序都试一下
  function share(parts, stock, values) {
    const order = parts.map((_, i) => i), byXp = [...order].sort((a, b) => parts[b].xp - parts[a].xp);
    let best = null;
    for (const line of [byXp, [...byXp].reverse(), order]) {
      const left = { ...stock }, uses = [];
      let total = 0;
      for (const i of line) {
        const use = combine(parts[i].xp, left, values);
        if (!use) { total = Infinity; break; }
        for (const [key, n] of Object.entries(use)) left[key] -= n;
        uses[i] = use;
        total += worth(use, values);
      }
      if (total < (best?.total ?? Infinity)) best = { uses, total };
    }
    return best;
  }

  // mode：'save-rare' 少用神奇糖果，'save-exp' 少用经验糖，'exp-only' 只用经验糖，数字 = 一颗神奇糖果折多少经验（按性价比）
  function plan(mon, target, { table, values, items, mode }) {
    const stages = stagesOf(mon, target, table);
    const stock = Object.fromEntries(EXP_KEYS.map(key => [key, Math.max(0, Math.floor(items[key] || 0))]));
    const rareStock = Math.max(0, Math.floor(items['rare-candy'] || 0)), levels = stages.reduce((sum, stage) => sum + stage.need.length, 0);
    const owned = worth(stock, values), most = Math.min(rareStock, levels);
    const tryWith = count => {
      const parts = withRare(stages, count), shared = share(parts, stock, values);
      return shared && { parts, uses: shared.uses, count };
    };
    let found = null;
    if (typeof mode === 'number') {
      const count = stages.reduce((sum, stage) => sum + stage.need.filter(xp => xp > mode).length, 0);
      const parts = withRare(stages, count), need = parts.reduce((sum, part) => sum + part.xp, 0);
      found = count <= rareStock ? tryWith(count) : null;
      if (!found) return { stages: outline(stages, parts, []), waiting: true, missingXp: Math.max(0, need - owned), missingRare: Math.max(0, count - rareStock), needXp: need };
    } else if (mode === 'save-exp') found = tryWith(most);
    else if (mode === 'exp-only') found = tryWith(0);
    else {
      // 颗数越多越容易凑够，用二分找最少要几颗
      let low = 0, high = most;
      found = tryWith(high);
      while (found && low < high) {
        const middle = low + high >> 1, next = tryWith(middle);
        if (next) { found = next; high = middle; } else low = middle + 1;
      }
    }
    if (found) return { stages: outline(stages, found.parts, found.uses), done: true };
    const limit = mode === 'exp-only' ? 0 : most, needXp = withRare(stages, limit).reduce((sum, part) => sum + part.xp, 0);
    return { stages: [], done: false, missingXp: Math.max(1, needXp - owned) };
  }
  const outline = (stages, parts, uses) => stages.map((stage, i) => ({
    rank: stage.rank, from: stage.start, until: stage.top - parts[i].rare, to: stage.top, rare: parts[i].rare, xp: parts[i].xp, use: uses[i] || {},
  }));

  // 糖果不够喂满：经验糖喂到能到的最高级（凑不满一级的零头留着），再用神奇糖果往上顶
  function partial(mon, { table, values, items, mode }) {
    const stock = Object.fromEntries(EXP_KEYS.map(key => [key, Math.floor(items[key] || 0)])), top = topOf(mon);
    const owned = (mon.xp || 0) + worth(stock, values);
    let level = mon.level, spent = 0;
    while (level < top && owned >= spent + table[mon.rank][level]) spent += table[mon.rank][level++];
    const rare = mode === 'exp-only' ? 0 : Math.min(Math.floor(items['rare-candy'] || 0), top - level);
    return { rank: mon.rank, from: mon.level, until: level, rare, to: level + rare, use: combine(level > mon.level ? spent - (mon.xp || 0) : 0, stock, values) || {} };
  }

  // 游戏自己的「最大」按钮会怎么喂：从小到大或从大到小，直到满级；用来判断能不能直接点它
  function nativePick(mon, { table, values, items }, bigFirst, withRareCandy) {
    const use = {}, top = topOf(mon);
    let level = mon.level, xp = mon.xp || 0;
    for (const key of bigFirst ? EXP_KEYS : [...EXP_KEYS].reverse()) {
      for (let n = 0; n < (items[key] || 0) && level < top; n++) {
        xp += values[key];
        while (level < top && xp >= table[mon.rank][level]) xp -= table[mon.rank][level++];
        use[key] = n + 1;
      }
    }
    if (withRareCandy) for (let n = 0; n < (items['rare-candy'] || 0) && level < top; n++) { level++; use['rare-candy'] = n + 1; }
    return { use, level };
  }

  globalThis.SpiderCandyPlan = { EXP_KEYS, plan, partial, nativePick, combine, worth };
})();
