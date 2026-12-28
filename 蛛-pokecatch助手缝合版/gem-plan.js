// 升阶宝石的算法：缺几颗、用哪些宝石合、替谁留着。面板、内容脚本和游戏页共用这一份，不读也不改任何东西
(() => {
  'use strict';

  const TYPE_NAMES = { normal: '一般', fire: '火', water: '水', grass: '草', electric: '电', ice: '冰', fighting: '格斗', poison: '毒', ground: '地面', flying: '飞行', psychic: '超能力', bug: '虫', rock: '岩石', ghost: '幽灵', dragon: '龙', dark: '恶', steel: '钢', fairy: '妖精' };
  const TIER_NAMES = ['常见', '少见', '稀有', '传说', '至尊'];
  const COST = 3; // 几颗低一档的合一颗
  const HOLD_KEY = 'spiderGemHoldV1';

  const split = key => { const [type, tier] = String(key).split(':'); return { type, tier: Number(tier) }; };
  const nameOf = key => { const { type, tier } = split(key); return (TIER_NAMES[tier] || '') + (TYPE_NAMES[type] || type) + '宝石'; };
  // 升到第 r 阶要 r 颗
  const need = (from, to) => { let sum = 0; for (let r = from + 1; r <= to; r++) sum += r; return sum; };

  // keys：这只精灵能用的宝石，例如 ['fire:2','flying:2']；stock：还能动用的数量；canFuse：哪些宝石能往上合
  // 先用现成的，再拿低一档的合，最后才动常见的
  function plan(keys, count, stock, canFuse) {
    const have = key => Math.max(0, Math.floor(stock[key] || 0));
    const use = {}, make = [], spend = {};
    let left = count;
    const take = (key, n) => { if (n > 0) { use[key] = (use[key] || 0) + n; left -= n; } };
    for (const key of [...keys].sort((a, b) => have(b) - have(a))) take(key, Math.min(left, have(key)));
    const crafts = keys.map(key => {
      const { type, tier } = split(key), low = type + ':' + (tier - 1), base = type + ':' + (tier - 2);
      if (tier < 1 || !canFuse(low)) return null;
      const commons = tier > 1 && canFuse(base) ? have(base) : 0;
      return { key, low, base, lowHave: have(low), plain: Math.floor(have(low) / COST), most: Math.floor((have(low) + Math.floor(commons / COST)) / COST), n: 0 };
    }).filter(Boolean);
    for (const limit of ['plain', 'most']) for (const craft of [...crafts].sort((a, b) => b[limit] - a[limit])) {
      const n = Math.min(left, craft[limit] - craft.n);
      craft.n += Math.max(0, n);
      take(craft.key, n);
    }
    for (const { base, low, lowHave, n } of crafts) {
      const missing = Math.max(0, n * COST - lowHave);
      if (missing) { make.push({ key: base, to: low, n: missing }); spend[base] = missing * COST; }
      if (n && lowHave) spend[low] = Math.min(lowHave, n * COST);
    }
    for (const { key, low, n } of crafts) if (n) make.push({ key: low, to: key, n });
    return { use, make, spend, lack: left };
  }

  /* 已经为某只精灵合好、还没用掉的宝石，要替它留着，别的操作不能动 */
  function readHolds(account) {
    try {
      const saved = JSON.parse(localStorage.getItem(HOLD_KEY));
      // 每个存档各留各的；以前只记一个存档的写法也认
      if (saved?.all?.[account]) return saved.all[account];
      if (saved?.account === account && saved.list) return saved.list;
    } catch {}
    return {};
  }
  function writeHolds(account, list) {
    try {
      let saved = null;
      try { saved = JSON.parse(localStorage.getItem(HOLD_KEY)); } catch {}
      const all = { ...saved?.account ? { [saved.account]: saved.list } : {}, ...saved?.all, [account]: list };
      if (!Object.keys(list || {}).length) delete all[account];
      localStorage.setItem(HOLD_KEY, JSON.stringify({ all }));
    } catch {}
  }
  // 这一只现在还要留多少。它已经升上去的部分不用再留
  function holdNow(hold, rank) {
    let left = need(rank, hold.target);
    const keep = {};
    for (const [key, n] of Object.entries(hold.use).sort((a, b) => b[1] - a[1])) {
      const k = Math.min(left, n);
      if (k > 0) { keep[key] = k; left -= k; }
    }
    return keep;
  }
  // 除了 except 以外，一共要留多少；rankOf 查不到的（已经放走）不算
  function reserved(holds, rankOf, except) {
    const sum = {};
    for (const [uid, hold] of Object.entries(holds)) {
      const rank = uid === except ? null : rankOf(uid);
      if (rank == null) continue;
      for (const [key, n] of Object.entries(holdNow(hold, rank))) sum[key] = (sum[key] || 0) + n;
    }
    return sum;
  }
  const minus = (gems, held) => Object.fromEntries(Object.entries(gems).map(([key, n]) => [key, Math.max(0, n - (held[key] || 0))]));

  globalThis.SpiderGemPlan = { TYPE_NAMES, TIER_NAMES, COST, HOLD_KEY, nameOf, need, plan, readHolds, writeHolds, holdNow, reserved, minus };
})();
