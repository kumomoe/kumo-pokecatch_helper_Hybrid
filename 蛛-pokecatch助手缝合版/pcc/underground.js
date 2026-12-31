/* PokeCatch小助手 —— 地下通道：探险进度、化石异色、晶洞预测、简易选队。
 * 纯计算，只读存档。对应游戏的 Underground 模块（progress / collect / openGeode / gemPool）。
 */
(function (root) {
  'use strict';
  const PCC = root.PCC = root.PCC || {};
  const { arr, num } = PCC.util;
  const dex = PCC.dex;

  const slotId = (slot) => String(slot.id == null ? slot.start : slot.id);
  const cfg = () => PCC.data.under;
  // 守卫另有一张掉落表（g）；没有时和普通层一样
  const weightOf = (x, band, guard) => ((guard && x.g) || x.w)[band] || 0;
  const fossilCache = new WeakMap();

  /* Underground.bandOf：楼层所在的奖励档 */
  function band(floor) {
    let n = 0;
    cfg().bands.forEach((f, i) => { if (floor >= f) n = i; });
    return n;
  }

  /* Underground.collect 里的结构校验：一层至少要花的步数（按出发层取 WALL_FROM，缺省 WALL_MS；很深的楼层另按 WALL_DEEP），不足说明记录被截断 */
  function validFloors(slot) {
    const U = cfg(), res = slot.res || {}, at = arr(res.at);
    const from = Math.max(1, Math.floor(num(slot.from, 1)));
    let floors = Math.max(0, Math.min(Math.floor(num(res.floors, 0)), U.floors, at.length));
    const wall = (U.wallFrom || {})[from] ?? U.wallMs;
    const deep = U.wallDeep;
    const minStep = (f) => Math.floor(U.floorExtra + (deep && f >= deep.FROM ? deep.MS : wall) * Math.min.apply(null, U.wallSlow) / U.stepMs);
    for (let f = from; f <= floors; f++) {
      if (!(at[f - 1] - (f > from ? at[f - 2] : 0) >= minStep(f))) { floors = f - 1; break; }
    }
    return floors;
  }

  /* Underground.lootSum：前 through 层的战利品合计 */
  function lootSum(loot, through) {
    const sum = { money: 0, shards: 0, items: {}, geodes: [0, 0, 0, 0, 0], plates: [], fossils: [] };
    arr(loot).slice(0, through).forEach((entries) => {
      arr(entries).forEach((e) => {
        if (!e || typeof e !== 'object') return;
        if (e.k === 'money') sum.money += num(e.n, 0);
        else if (e.k === 'shards') sum.shards += num(e.n, 0);
        else if (e.k === 'item') sum.items[e.id] = (sum.items[e.id] || 0) + 1;
        else if (e.k === 'geode') sum.geodes[e.t] = (sum.geodes[e.t] || 0) + 1;
        else if (e.k === 'plate') sum.plates.push(e);
        else if (e.k === 'fossil') sum.fossils.push(e);
      });
    });
    return sum;
  }

  /* Game.nextFossil：存档里的化石计数，没有时从 0 开始 */
  const fossilBase = (s) => (s && Number.isFinite(s.fossilN) ? s.fossilN : 0);

  /* 一趟探险的全部信息。now 用游戏时钟。base：领回这一趟时的化石计数，缺省 = 下一个领回它 */
  function analyzeRun(s, slot, now, base0) {
    const U = cfg(), W = PCC.world(s);
    const res = slot && slot.res;
    if (!slot || !res || !Array.isArray(res.at) || !Array.isArray(res.loot) || !isFinite(slot.start) || !isFinite(slot.end)) {
      return { ready: false, id: slot ? slotId(slot) : '', bay: num(slot && slot.bay, 0), why: '这趟探险的记录不完整' };
    }
    const at = res.at;
    const from = Math.max(1, Math.floor(num(slot.from, 1)));
    const finalFloor = validFloors(slot);
    // Underground.progress
    const when = slot.recalled == null ? now : slot.recalled;
    const elapsed = (when - slot.start) / U.stepMs;
    let current = 0;
    while (current < at.length && at[current] <= elapsed) current++;
    const done = when >= slot.end || slot.recalled != null;
    if (done && slot.recalled == null) current = num(res.floors, 0);
    current = Math.max(0, Math.min(current, finalFloor));
    const floorAt = (f) => slot.start + at[f - 1] * U.stepMs;           // 第 f 层打完的时刻
    const nextAt = !done && current < finalFloor ? floorAt(current + 1) : null;

    // 化石：领取时每块化石按顺序取存档里的全局计数 fossilN（取完 +1），fixedRoll('fossil', 计数) < 异色率 就是异色。
    // 和在第几层领、什么时候召回都无关；只看领回之前计数到了几（base：下一个领回这一趟时的计数）
    const base = base0 == null ? fossilBase(s) : base0;
    const cache = fossilCache.get(slot) || {};
    let fossils = cache[base];
    if (!fossils) {
      fossils = [];
      const roll = PCC.rng.hasTrainer(s);
      arr(res.loot).slice(0, finalFloor).forEach((entries, i) => {
        arr(entries).forEach((e) => {
          if (!e || e.k !== 'fossil') return;
          const index = fossils.length, rate = W.shinyRate(e.reg), n = base + index;
          fossils.push({
            index, id: e.id, lv: e.lv, reg: e.reg, name: dex.name(e.id), dropFloor: i + 1, rate, n,
            shiny: roll && PCC.rng.roll(s, 'fossil', n) < rate,
            dup: W.isDup({ uid: 'pcc-fossil', id: e.id, shiny: true, reg: W.homeKey(e.reg) }),
          });
        });
      });
      cache[base] = fossils;
      fossilCache.set(slot, cache);
    }
    // 现在召回能带回的化石（已打完的层里掉的）
    const fossilsNow = fossils.filter((f) => f.dropFloor <= current);

    const miles = (s.under && s.under.miles) || {};
    const milestone = (floor) => U.milestones.filter((m) => floor >= m.floor && !miles[m.floor]);
    const team = arr(slot.mons).map((m) => ({
      uid: m.uid, id: m.id, name: dex.name(m.id), level: m.level, rank: Math.max(0, Math.floor(num(m.rank, 0))), shiny: !!m.shiny,
      xpNow: current && res.xp && res.xp[m.uid] ? res.xp[m.uid][current - 1] || 0 : 0,
      xpFinal: finalFloor && res.xp && res.xp[m.uid] ? res.xp[m.uid][finalFloor - 1] || 0 : 0,
    }));
    const theme = U.themes.find((x) => x.key === slot.theme) || U.themes[0];
    return {
      ready: true, id: slotId(slot), bay: num(slot.bay, 0), theme: theme.key, themeName: theme.name,
      start: slot.start, end: slot.end, from, current, finalFloor, done, recalled: slot.recalled != null,
      lost: res.lost || null, cleared: finalFloor >= U.floors, nextAt, floorAt, team, loot: res.loot,
      lootNow: lootSum(res.loot, current), lootFinal: lootSum(res.loot, finalFloor),
      fossils, fossilsNow, fossilBase: base,
      shinyFossils: (done ? fossilsNow : fossils).filter((f) => f.shiny),
      milestonesNow: milestone(current), milestonesFinal: milestone(finalFloor),
      truncated: finalFloor !== num(res.floors, 0),
    };
  }

  /* 晶洞/宝石档位：0 普通 … 3 传说、4 至尊晶洞。
     档位数取「宝石名」与「掉落池里出现的最大晶洞档位」的较大者，
     避免快照缺第 5 档时 gemPools[4] 为 undefined 而在打开至尊晶洞时报错。 */
  function gemTierCount() {
    const names = arr(PCC.data.gemNames).length;
    const items = arr(cfg() && cfg().loot && cfg().loot.items);
    const tiers = items.reduce((m, x) => (x && x.kind === 'geode' && Number.isFinite(x.tier) ? Math.max(m, x.tier + 1) : m), 1);
    return Math.max(1, names, tiers);
  }

  /* 引擎从真实游戏同步来的宝石池（权威），按存档序号缓存；为空时回退静态移植 */
  let livePools = null, liveSerial = null;
  function saveSerial() {
    try { return PCC.save && PCC.save.serial != null ? String(PCC.save.serial) : null; } catch (e) { return null; }
  }
  function setLivePools(pools, serial) {
    if (!Array.isArray(pools) || !pools.length) return;
    livePools = pools.map((p) => (Array.isArray(p) ? p.slice() : []));
    liveSerial = serial == null ? saveSerial() : String(serial);
  }

  /* Underground.gemPool + gemKinds：每档晶洞能开出的宝石种类，顺序与游戏一致（顺序决定开出哪一颗） */
  function gemKinds(s, staticOnly = false) {
    const ser = saveSerial();
    if (!staticOnly && livePools && (liveSerial == null || ser == null || liveSerial === ser)) {
      return livePools.map((p) => Array.from(new Set(p)));
    }
    const W = PCC.world(s), D = PCC.data;
    let regions = D.regions.filter((r) => r.dex && !r.follows && W.regionDone(r.key));
    if (!regions.length) regions = D.regions.filter((r) => r.dex && !r.follows && W.regionUnlocked(r.key));
    const GT = gemTierCount(), seen = new Set(), pools = Array.from({ length: GT }, () => []);
    regions.forEach((r) => {
      for (let id = r.dex[0]; id <= r.dex[1]; id++) {
        if (!dex.has(id) || seen.has(id)) continue;
        seen.add(id);
        const tier = dex.tier(id);
        if (tier >= 0 && tier <= 3) pools[tier].push(id);
      }
    });
    // 使用游戏指定的至尊形态顺序，第五档不包含普通超级形态。
    if (GT > 4 && D.mega?.open) arr(D.mega.supreme).forEach((id) => { if (dex.has(id) && !seen.has(id)) { seen.add(id); pools[4].push(id); } });
    // 拥有的阿尔宙斯石板形态也会进传说池
    const plateForms = new Set(Object.values(D.forms.plate).filter((id) => dex.has(id) && !seen.has(id)));
    new Set(W.ownedMons().map((m) => m.id)).forEach((id) => { if (plateForms.has(id)) pools[3].push(id); });
    return pools.map((pool) => Array.from(new Set(pool.reduce((keys, id) => keys.concat(dex.gemKeys(id)), []))));
  }

  /* Underground.openGeode：第 index 次开 tier 档晶洞的结果 */
  function geodeAt(s, tier, index, pools) {
    const U = cfg();
    const roll = (sub) => PCC.rng.roll(s, 'geode' + tier, index, sub);
    let to = tier;
    const upMax = Math.min(3, arr(U.geodeUp).length);
    while (to < upMax && to + 1 < pools.length && roll(to) < U.geodeUp[to]) to++;
    // 池子可能比档位少（快照缺档），先夹到有效下标再逐档回退
    let poolTier = Math.min(to, pools.length - 1);
    while (poolTier > 0 && !(pools[poolTier] && pools[poolTier].length)) poolTier--;
    if (!pools[poolTier] || !pools[poolTier].length) return null;
    const key = pools[poolTier][Math.floor(roll(9) * pools[poolTier].length)];
    return { index, from: tier, to, poolTier, key, type: key.split(':')[0], gemTier: +key.split(':')[1] || 0, up: to > tier };
  }

  function geodes(s, horizon) {
    if (!PCC.rng.hasTrainer(s)) return { ready: false, why: '存档里还没有训练师标识' };
    horizon = Math.max(1, Math.min(300, Math.floor(num(horizon, 48))));
    const under = s.under || {}, pools = gemKinds(s), GT = gemTierCount();
    // 至尊晶洞也可能额外掉超级石。按开箱顺序更新临时集合，不改游戏的持有数。
    const U = cfg(), stones = [], found = new Map();
    const canDrop = !!PCC.data.mega?.open && PCC.world(s).regionDone('kalos');
    if (canDrop) for (const key of arr(U.stoneKeys)) {
      found.set(key,['g','s'].map(color => arr(s.mega?.[color]?.[key]).some(n=>+n>0)));
    }
    const tiers = [];
    for (let tier = 0; tier < GT; tier++) {
      const opened = num(under.opened && under.opened[tier], 0);
      const inventory = Math.max(0, Math.floor(num(under.geodes && under.geodes[tier], 0)));
      const rows = [];
      const have = Object.assign({}, under.gems || {});
      let nextUp = null;
      if (Number.isSafeInteger(opened) && opened >= 0) {
        for (let n = 0; n < Math.max(horizon, inventory); n++) {
          const row = geodeAt(s, tier, opened + n, pools);
          if (!row) break;
          row.n = n + 1;
          row.inStock = n < inventory;
          if (tier === 4 && found.size) {
            const roll = sub=>PCC.rng.roll(s,'geode4',opened+n,sub);
            const choices=[...found.keys()].filter(k=>!found.get(k).every(Boolean));
            if(choices.length && roll(20)<U.stoneRate){
              const key=choices[Math.floor(roll(21)*choices.length)], pair=found.get(key);
              const shiny=pair[0] || (!pair[1] && roll(22)<U.shinyStone);
              pair[+shiny]=true;
              row.stone={key,shiny};
              stones.push({n:row.n, key, shiny, inStock:row.inStock});
            }
          }
          row.isNew = !have[row.key];
          have[row.key] = (have[row.key] || 0) + 1;
          if (row.up && nextUp == null) nextUp = row.n;
          rows.push(row);
        }
      }
      tiers.push({ tier, opened, inventory, rows, nextUp, empty: !rows.length });
    }
    // 「全部打开」：游戏从最高档往普通档依次开完库存（Underground.openAll）
    const all = {}, order = [];
    const have = Object.assign({}, under.gems || {});
    let total = 0, ups = 0, fresh = 0;
    for (let tier = GT - 1; tier >= 0; tier--) {
      tiers[tier].rows.slice(0, tiers[tier].inventory).forEach((row) => {
        if (!all[row.key]) { all[row.key] = 0; order.push(row.key); }
        all[row.key]++;
        total++;
        if (row.up) ups++;
        if (!have[row.key]) { fresh++; have[row.key] = 1; }
      });
    }
    order.sort((a, b) => (+b.split(':')[1] - +a.split(':')[1]) || (all[b] - all[a]) || a.localeCompare(b));
    return { ready: true, horizon, pools, tiers, stones, openAll: { total, ups, fresh, gems: order.map((key) => ({ key, n: all[key] })) }, gems: under.gems || {} };
  }

  /* 每日次数与槽位（Underground.perDay / left / slotsMax） */
  function quota(s, now) {
    const U = cfg(), under = s.under || {};
    const extra = Math.min(num(under.extra, 0), U.slotBuy.length);
    const perDay = U.perBought.reduce((n, add, i) => n + (i < extra ? add : 0), U.perDay);
    const today = PCC.parisDay(now);
    const sameDay = !!today && under.day === today;
    const sent = sameDay ? num(under.sent, 0) : 0;
    const used = sameDay && under.used && typeof under.used === 'object' ? under.used : {};
    // 游戏 v0.6.34 起「纪录」从零重新算，以前到过的最深层改记在 top，出发层按两者里深的那个开放
    const best = Math.max(num(under.top, 0), num(under.best, 0));
    return {
      perDay, sent, left: Math.max(0, perDay - sent), used, resetAt: PCC.parisDayEnds(now),
      slotsMax: Math.max(U.slots + extra, arr(under.slots).length), best,
      starts: [1].concat(U.starts.filter((f) => best >= f)),
    };
  }

  const unlocked = (s) => arr(s.adv && s.adv.badges).indexOf(cfg().openBadge) >= 0;
  let prefCache = { raw: null, val: {} };
  function readFromPref() {
    let raw = null;
    try { raw = root.localStorage.getItem('pc-ug-from'); } catch (e) { raw = null; }
    if (raw === prefCache.raw) return prefCache.val;
    let val = {};
    try { val = (raw && JSON.parse(raw)) || {}; } catch (e) { val = {}; }
    prefCache = { raw, val };
    return val;
  }
  let analyzeCache = { s: null, data: null, pref: null, from: 0, until: 0, out: null };

  function analyze(s, now) {
    if (!s || typeof s !== 'object') return { ready: false, why: '还没读到游戏存档' };
    const fromPref = readFromPref();
    if (analyzeCache.out && analyzeCache.s === s && analyzeCache.data === PCC.data && analyzeCache.pref === fromPref && now >= analyzeCache.from && now < analyzeCache.until) {
      return analyzeCache.out;
    }
    const U = cfg(), under = s.under || {};
    const q = quota(s, now);
    const slots = arr(under.slots).slice(0, 8);
    const one = (slot, base) => {
      try { return analyzeRun(s, slot, now, base); } catch (e) { return { ready: false, id: slot ? slotId(slot) : '', bay: num(slot && slot.bay, 0), why: '这趟探险的数据读不出来：' + e.message }; }
    };
    let runs = slots.map((slot) => one(slot));
    // 领回的先后决定每块化石取到哪个计数：已经能领回的几趟挑异色（不重复）最多的顺序，
    // 每趟按这个顺序算；还在探险的排在它们后面，按回来的先后
    const order = takeOrder(s, now, slots, runs);
    let base = fossilBase(s);
    const byIdx = {};
    for (const i of order.idx) { byIdx[i] = one(slots[i], base); base += arr(byIdx[i].fossilsNow).length; }
    const away = runs.map((r, i) => i).filter((i) => runs[i].ready && !runs[i].done && !runs[i].recalled).sort((a, b) => runs[a].end - runs[b].end);
    for (const i of away) { byIdx[i] = one(slots[i], base); base += arr(byIdx[i].fossils).length; }
    runs = runs.map((r, i) => byIdx[i] || r);
    // 每个槽位下一趟的主题（派出时就已经抽好，存在 under.next 里）
    const bays = [];
    for (let bay = 0; bay < q.slotsMax; bay++) {
      const run = runs.find((r) => r.bay === bay) || null;
      const key = under.next && under.next[bay];
      const theme = U.themes.find((x) => x.key === key) || null;
      bays.push({ bay, run, next: theme });
    }
    let until = q.resetAt > now ? q.resetAt : Infinity;
    for (const r of runs) {
      if (!r || !r.ready || r.done) continue;
      if (r.nextAt && r.nextAt > now && r.nextAt < until) until = r.nextAt;
      if (r.end > now && r.end < until) until = r.end;
    }
    const out = { ready: true, unlocked: unlocked(s), quota: q, runs, bays, fromPref, fossilN: fossilBase(s),
      takeOrder: order.idx.map((i) => runs[i].bay), orderMatters: order.matters, nextChangeAt: until };
    analyzeCache = { s, data: PCC.data, pref: fromPref, from: now, until, out };
    return out;
  }

  /* 已经能领回的几趟（结束了或召回了）按什么顺序领：异色而且不会被换成经验的化石最多，其次异色最多，再其次号位小的先。
   * 最多 6 趟时试遍所有顺序，更多就按号位。返回 { idx: slots 里的下标, matters: 换个顺序结果会不同 } */
  function takeOrder(s, now, slots, runs) {
    const ready = runs.map((r, i) => i).filter((i) => runs[i].ready && (runs[i].done || runs[i].recalled))
      .sort((a, b) => runs[a].bay - runs[b].bay);
    if (ready.length < 2 || ready.length > 6 || !PCC.rng.hasTrainer(s)) return { idx: ready, matters: false };
    const memo = {};
    const at = (i, base) => (memo[i + ':' + base] = memo[i + ':' + base] || analyzeRun(s, slots[i], now, base));
    const score = (perm) => {
      let base = fossilBase(s), good = 0, shiny = 0;
      const got = new Set();
      for (const i of perm) {
        const list = at(i, base).fossilsNow;
        for (const f of list) {
          if (!f.shiny) continue;
          shiny++;
          if (!f.dup && !got.has(f.id)) { good++; got.add(f.id); }
        }
        base += list.length;
      }
      return good * 1000 + shiny;
    };
    const perms = [];
    const walk = (left, cur) => {
      if (!left.length) { perms.push(cur); return; }
      left.forEach((x, k) => walk(left.slice(0, k).concat(left.slice(k + 1)), cur.concat([x])));
    };
    walk(ready, []);
    let best = ready, top = score(ready), low = top;
    for (const p of perms) {
      const v = score(p);
      if (v > top) { top = v; best = p; }
      if (v < low) low = v;
    }
    return { idx: best, matters: top !== low };
  }

  /* 没有实战引擎时的后备：按属性克制、等级、等阶粗排，只用于提示方向，不估楼层。 */
  function quickTeams(s, now, exclude) {
    const U = cfg(), W = PCC.world(s), q = quota(s, now);
    const skip = new Set(exclude || []);
    const mult = (m) => Math.pow(U.rankStat, Math.min(U.rankMax, Math.max(0, Math.floor(num(m.rank, 0))))) * (m.shiny ? 1.1 : 1);
    const pool = arr(s.mons).filter((m) => m && m.uid && dex.has(m.id) && !q.used[m.uid] && !skip.has(m.uid));
    return U.themes.map((theme) => {
      const scored = pool.map((m) => {
        const types = dex.types(m.id);
        // 进攻：自己本系属性打主题属性的平均倍率里最好的一种；防守：主题属性打自己的最坏倍率
        let off = 0, offType = types[0];
        types.forEach((t) => {
          const avg = theme.types.reduce((n, d) => n + Math.min(2, dex.eff(t, d)), 0) / theme.types.length;
          if (avg > off) { off = avg; offType = t; }
        });
        const hurt = theme.types.reduce((n, a) => n + types.reduce((x, d) => x * dex.eff(a, d), 1), 0) / theme.types.length;
        const power = dex.bst(m.id) * mult(m) * Math.pow(num(m.level, 1) / 100, 1.5);
        return { mon: m, id: m.id, uid: m.uid, level: m.level, rank: Math.floor(num(m.rank, 0)), shiny: !!m.shiny,
          type: offType, off, value: power * (0.4 + off) / Math.max(0.5, Math.sqrt(Math.max(0.25, hurt))) };
      }).sort((a, b) => b.value - a.value);
      const seen = new Set(), team = [];
      for (const x of scored) {
        const being = (x.shiny ? 'shiny:' : 'mon:') + x.id;
        if (seen.has(being)) continue;
        seen.add(being);
        team.push(x);
        if (team.length >= U.team) break;
      }
      return { theme: theme.key, team };
    });
  }

  /* 按游戏 Underground.pe() + Da() 解析计算从第 from 层打到第 to 层的精确期望掉落（零方差）。 */
  function familyIds(id) {
    const out = [], seen = new Set();
    const walk = (x) => {
      if (seen.has(x)) return;
      seen.add(x); out.push(x);
      dex.kids(x).forEach(walk);
    };
    walk(id);
    return out;
  }
  function geodeShardVals() {
    const U = cfg(), n = gemTierCount(), prices = arr(U.gemPrice).length >= 4 ? U.gemPrice : [100, 170, 340, 1000], ups = arr(U.geodeUp);
    const out = Array(n).fill(0);
    for (let t = n - 1; t >= 0; t--) {
      const up = t < ups.length ? num(ups[t], 0) : 0;
      // 使用当前档位的标价，缺失的旧快照沿用原有估价方式
      const base = (prices[t] || (t >= prices.length ? (prices[prices.length - 1] || 1000) * 3 : 0)) * 0.5;
      out[t] = (1 - up) * base + up * (t < ups.length ? out[t + 1] : base);
    }
    return out;
  }
  function expectedLoot(s, from, to) {
    const U = cfg(), L = U && U.loot;
    if (!L || !Array.isArray(L.items) || !L.items.length) return { ready: false, why: '规则数据尚未同步，请等待自动同步' };
    const W = PCC.world(s);
    const maxF = Math.max(1, num(U.floors, 300));
    from = Math.max(1, Math.min(maxF, Math.floor(num(from, 1))));
    to = Math.max(0, Math.min(maxF, Math.floor(num(to, from))));
    const bonus = (+((U.startBonus || {})[from]) || 1) * (+U.lootMult || 1);
    const regOpen = (k) => W.regionUnlocked(k);
    const itemRegs = L.itemRegs || {};
    const itemOk = (id) => { const regs = itemRegs[id]; return !regs || !regs.length || regs.some(regOpen); };
    const dexMap = (s && s.dex) || {};
    const fossilAfter = arr(U.fossilAfter);
    const fossilPool = [];
    Object.entries(U.fossils || {}).forEach(([reg, list]) => {
      if (!regOpen(reg)) return;
      arr(list).forEach(([id, lv]) => {
        if (fossilAfter.indexOf(reg) >= 0 && !familyIds(id).some((x) => dexMap[x])) return;
        fossilPool.push({ id, lv, reg });
      });
    });
    const under = (s && s.under) || {};
    const plateOn = (!U.bossRegion || W.regionDone(U.bossRegion)) && !!(s.wb?.live || s.seen?.[493] || dexMap[493]);
    const ownedForms = new Set(W.ownedMons().map((m) => m.id));
    const slotPlates = new Set(arr(under.slots).reduce((a, sl) => a.concat(arr(sl && sl.res && sl.res.loot).reduce((b, r) => b.concat(arr(r)), [])), [])
      .filter((e) => e && e.k === 'plate').map((e) => e.type));
    const plateForms = (PCC.data.forms && PCC.data.forms.plate) || {};
    const platesLeft = arr(U.plates).filter((p) => !(under.plates && under.plates[p]) && !(plateForms[p] && ownedForms.has(plateForms[p])) && !slotPlates.has(p)).length;
    const pool = L.items.map((x) => {
      if (x.kind === 'item') return Object.assign({}, x, { of: (x.of || [x.id]).filter(itemOk) });
      if (x.kind === 'fossil') return Object.assign({}, x, { of: fossilPool });
      return x;
    }).filter((x) => (!x.of || x.of.length) && (x.kind !== 'plate' || plateOn) && (x.tier !== 4 || PCC.data.mega?.open));

    let money = 0, shards = 0, fossils = 0, plates = 0, itemsTotal = 0;
    const GTC = gemTierCount(), geodes = Array(GTC).fill(0), items = {};
    const addRoll = (b, isGuard, rolls) => {
      const weight = (x) => weightOf(x, b, isGuard);
      const active = pool.filter((x) => weight(x) > 0 && (!isGuard || x.guard));
      const sumW = active.reduce((a, x) => a + weight(x), 0);
      if (!(sumW > 0)) return;
      const gMult = isGuard ? (L.guardMult || 3) : 1;
      for (const x of active) {
        const p = rolls * (weight(x) / sumW);
        if (x.kind === 'money') money += p * (L.money[b] || 0) * gMult;
        else if (x.kind === 'shards') shards += p * (L.shards[b] || 0) * gMult;
        else if (x.kind === 'geode' && x.tier >= 0 && x.tier < GTC) geodes[x.tier] += p;
        else if (x.kind === 'fossil') fossils += p;
        else if (x.kind === 'plate') plates += p;
        else if (x.kind === 'item' && x.of && x.of.length) {
          itemsTotal += p;
          const each = p / x.of.length;
          x.of.forEach((id) => { items[id] = (items[id] || 0) + each; });
        }
      }
    };
    const wallRolls = (L.wallRolls || 2) * bonus;
    const guardRolls = (L.guardRolls || 2) * bonus;
    let guardFloors = 0;
    for (let f = from; f <= to; f++) {
      const b = band(f);
      money += (L.fight[b] || 0) * bonus;
      addRoll(b, false, wallRolls);
      if (U.guardEvery && f % U.guardEvery === 0) {
        guardFloors++;
        shards += (L.guardShards[b] || 0) * bonus;
        addRoll(b, true, guardRolls);
      }
    }
    const gVals = geodeShardVals();
    const geodeShards = geodes.reduce((a, n, t) => a + n * gVals[t], 0);
    return {
      ready: true, from, to, floors: Math.max(0, to - from + 1), bonus, guardFloors,
      money, shards, geodes, geodeTotal: geodes.reduce((a, n) => a + n, 0),
      fossils, plates: platesLeft > 0 ? Math.min(plates, platesLeft) : 0, platesRaw: plates, platesLeft, plateOn,
      items, itemsTotal, geodeShards, shardEq: shards + geodeShards,
    };
  }

  /* ---------- 100% 确定性预测（游戏 v0.5.21：s.under.n + fixedRoll('under', n:floor, k) + awayDice） ---------- */
  const nextRunIndex = (s) => (s && s.under && Number.isInteger(s.under.n) && s.under.n >= 0 ? s.under.n : 0);

  /* 计算当前在途/待领探险领完后的化石计数与晶洞开启计数，用于串联预测下一趟掉落的异色化石与晶洞宝石 */
  function pendingCounters(s, now) {
    const under = (s && s.under) || {};
    const slots = arr(under.slots).slice(0, 8);
    let inFlightFossils = 0;
    const GTC = gemTierCount(), inFlightGeodes = Array(GTC).fill(0);
    for (const slot of slots) {
      const r = analyzeRun(s, slot, now);
      if (!r.ready) continue;
      const sum = (r.done || r.recalled) ? r.lootNow : r.lootFinal;
      inFlightFossils += arr(sum.fossils).length;
      for (let t = 0; t < GTC; t++) inFlightGeodes[t] += num(sum.geodes && sum.geodes[t], 0);
    }
    const fossilBaseNow = fossilBase(s);
    const geodeOpenedNow = Array.from({ length: GTC }, (x, t) => Math.max(0, Math.floor(num(under.opened && under.opened[t], 0))));
    const geodeOpenedAfter = geodeOpenedNow.map((v, t) =>
      v + Math.max(0, Math.floor(num(under.geodes && under.geodes[t], 0))) + inFlightGeodes[t]
    );
    const haveGemsAfter = Object.assign({}, under.gems || {});
    const pools = PCC.rng.hasTrainer(s) ? gemKinds(s) : Array.from({ length: GTC }, () => []);
    if (PCC.rng.hasTrainer(s)) {
      for (let t = GTC - 1; t >= 0; t--) {
        const inv = Math.max(0, Math.floor(num(under.geodes && under.geodes[t], 0))) + inFlightGeodes[t];
        for (let k = 0; k < inv; k++) {
          const row = geodeAt(s, t, geodeOpenedNow[t] + k, pools);
          if (row) haveGemsAfter[row.key] = (haveGemsAfter[row.key] || 0) + 1;
        }
      }
    }
    return {
      fossilBaseNow,
      fossilBaseAfter: fossilBaseNow + inFlightFossils,
      inFlightFossils,
      inFlightGeodes,
      geodeOpenedNow,
      geodeOpenedAfter,
      haveGemsAfter,
      pools,
    };
  }

  /* 构建当前存档生效的掉落池与剩余石板列表（与游戏 Underground.j / N 一致） */
  function buildLootContext(s) {
    const U = cfg(), L = U && U.loot;
    if (!L || !Array.isArray(L.items) || !L.items.length) return null;
    const W = PCC.world(s);
    const regOpen = (k) => W.regionUnlocked(k);
    const itemRegs = L.itemRegs || {};
    const itemOk = (id) => { const regs = itemRegs[id]; return !regs || !regs.length || regs.some(regOpen); };
    const dexMap = (s && s.dex) || {};
    const fossilAfter = arr(U.fossilAfter);
    const fossilPool = [];
    Object.entries(U.fossils || {}).forEach(([reg, list]) => {
      if (!regOpen(reg)) return;
      arr(list).forEach(([id, lv]) => {
        if (fossilAfter.indexOf(reg) >= 0 && !familyIds(id).some((x) => dexMap[x])) return;
        fossilPool.push({ id, lv, reg });
      });
    });
    const under = (s && s.under) || {};
    const plateOn = (!U.bossRegion || W.regionDone(U.bossRegion)) && !!(s.wb?.live || s.seen?.[493] || dexMap[493]);
    const ownedForms = new Set(W.ownedMons().map((m) => m.id));
    const slotPlates = new Set(arr(under.slots).reduce((a, sl) => a.concat(arr(sl && sl.res && sl.res.loot).reduce((b, r) => b.concat(arr(r)), [])), [])
      .filter((e) => e && e.k === 'plate').map((e) => e.type));
    const plateForms = (PCC.data.forms && PCC.data.forms.plate) || {};
    const platesLeft = arr(U.plates).filter((p) => !(under.plates && under.plates[p]) && !(plateForms[p] && ownedForms.has(plateForms[p])) && !slotPlates.has(p));
    const pool = L.items.map((x) => {
      if (x.kind === 'item') return Object.assign({}, x, { of: (x.of || [x.id]).filter(itemOk) });
      if (x.kind === 'fossil') return Object.assign({}, x, { of: fossilPool });
      return x;
    }).filter((x) => (!x.of || x.of.length) && (x.kind !== 'plate' || plateOn) && (x.tier !== 4 || PCC.data.mega?.open));
    return { U, L, W, pool, platesLeft, plateOn, fossilPool };
  }

  /* 精确预测第 runN 趟探险从 from 到 to 层的全部战利品（按本地序号模拟） */
  function exactLoot(s, themeKey, from, to, runN, opts) {
    if (!PCC.rng.hasTrainer(s)) return { ready: false, why: '存档里还没有训练师标识' };
    const ctx = opts?.context82 || buildLootContext(s);
    if (!ctx) return { ready: false, why: '规则数据尚未同步，请等待自动同步' };
    const { U, L, W, pool, plateOn } = ctx;
    const theme = U.themes.find((x) => x.key === themeKey) || U.themes[0];
    const maxF = Math.max(1, num(U.floors, 500));
    const f0 = Math.max(1, Math.min(maxF, Math.floor(num(from, 1))));
    const f1 = Math.max(0, Math.min(maxF, Math.floor(num(to, f0))));
    const n = Number.isInteger(runN) && runN >= 0 ? runN : nextRunIndex(s);
    const bonus = (+((U.startBonus || {})[f0]) || 1) * (+U.lootMult || 1);
    const plateTheme = num(L.plateTheme, 4);
    const platesLeft = ctx.platesLeft.slice();
    const pending = (opts && opts.pending) || pendingCounters(s, PCC.now());
    const fossilStart = opts && Number.isInteger(opts.fossilBase) ? opts.fossilBase : pending.fossilBaseAfter;
    const geodeCursor = pending.geodeOpenedAfter.slice();
    const haveGems = Object.assign({}, pending.haveGemsAfter);
    const gemPools = pending.pools;

    const sum = { money: 0, shards: 0, items: {}, geodes: [0, 0, 0, 0, 0], plates: [], fossils: [] };
    const drops = [];
    const geodeGems = [];
    let fossilIdx = 0;

    const pickW = (list, wFn, fa) => {
      let r = fa() * list.reduce((a, x) => a + wFn(x), 0);
      for (const x of list) { if ((r -= wFn(x)) < 0) return x; }
      return list[list.length - 1];
    };
    const wa = (val, mult, fa) => {
      const t = val * mult;
      return Math.floor(t) + (fa() < t % 1 ? 1 : 0);
    };
    const rollOne = (b, isGuard, fa, floor) => {
      const weight = (x) => weightOf(x, b, isGuard);
      const active = pool.filter((x) => weight(x) > 0 && (!isGuard || x.guard));
      if (!active.length) return;
      const picked = pickW(active, weight, fa);
      const gMult = isGuard ? (L.guardMult || 3) : 1;
      if (picked.kind === 'money') {
        sum.money += (L.money[b] || 0) * gMult;
      } else if (picked.kind === 'shards') {
        sum.shards += (L.shards[b] || 0) * gMult;
      } else if (picked.kind === 'item') {
        const id = picked.of[Math.floor(fa() * picked.of.length)];
        sum.items[id] = (sum.items[id] || 0) + 1;
      } else if (picked.kind === 'geode') {
        const t = picked.tier;
        sum.geodes[t] = (sum.geodes[t] || 0) + 1;
        if(opts?.highOnly82){
          if(t>=3)drops.push({floor,t});
          return;
        }
        const openRow = geodeAt(s, t, geodeCursor[t]++, gemPools);
        let gemInfo = null;
        if (openRow) {
          const isNew = !haveGems[openRow.key];
          haveGems[openRow.key] = (haveGems[openRow.key] || 0) + 1;
          gemInfo = Object.assign({}, openRow, { isNew, floor, guard: isGuard });
          geodeGems.push(gemInfo);
        }
        drops.push({ floor, guard: isGuard, k: 'geode', t, gem: gemInfo });
      } else if (picked.kind === 'fossil') {
        const f = picked.of[Math.floor(fa() * picked.of.length)];
        if(opts?.highOnly82)return; // 已消耗物种抽取；化石颜色另用独立序列。
        const fn = fossilStart + fossilIdx++;
        const rate = W.shinyRate(f.reg);
        const entry = {
          floor, guard: isGuard, k: 'fossil', id: f.id, lv: f.lv, reg: f.reg, name: dex.name(f.id),
          n: fn, rate, shiny: PCC.rng.roll(s, 'fossil', fn) < rate,
          dup: W.isDup({ uid: 'pcc-fossil', id: f.id, shiny: true, reg: W.homeKey(f.reg) }),
        };
        sum.fossils.push(entry);
        drops.push(entry);
      } else if (picked.kind === 'plate') {
        if (!platesLeft.length) return;
        const pType = pickW(platesLeft, (p) => (theme.types.indexOf(p) >= 0 ? plateTheme : 1), fa);
        platesLeft.splice(platesLeft.indexOf(pType), 1);
        const geoAct = active.filter((x) => x.kind === 'geode');
        const gt = geoAct.length ? pickW(geoAct, weight, fa).tier : 0;
        if(opts?.highOnly82)return; // 石板的备用晶洞档位不计作直接掉落。
        const entry = { floor, guard: isGuard, k: 'plate', type: pType, name: (PCC.data.plateNames && PCC.data.plateNames[pType]) || pType, t: gt };
        sum.plates.push(entry);
        drops.push(entry);
      }
    };
    const rollBatch = (b, isGuard, count, fa, floor) => {
      for (let i = 0; i < count; i++) {
        for (let sn = 0; sn < (fa() < bonus - 1 ? 2 : 1); sn++) rollOne(b, isGuard, fa, floor);
      }
    };

    const wallRolls = L.wallRolls || 2;
    const guardRolls = L.guardRolls || 2;
    for (let f = f0; f <= f1; f++) {
      let step = 0;
      const fa = () => PCC.rng.roll(s, 'under', n + ':' + f, step++);
      const b = band(f);
      sum.money += wa(L.fight[b] || 0, bonus, fa);
      rollBatch(b, false, wallRolls, fa, f);
      if (U.guardEvery && f % U.guardEvery === 0) {
        sum.shards += wa(L.guardShards[b] || 0, bonus, fa);
        rollBatch(b, true, guardRolls, fa, f);
      }
    }

    if(opts?.highOnly82)return {ready:true,drops};
    const shinyFossils = sum.fossils.filter((x) => x.shiny);
    const gVals = geodeShardVals();
    const geodeShards = sum.geodes.reduce((a, c, t) => a + c * gVals[t], 0);
    return {
      ready: true, runN: n, theme: theme.key, themeName: theme.name, from: f0, to: f1,
      floors: Math.max(0, f1 - f0 + 1), bonus, plateOn, sum, drops,
      fossils: sum.fossils, shinyFossils, plates: sum.plates, geodeGems,
      geodeTotal: sum.geodes.reduce((a, c) => a + c, 0),
      shardEq: sum.shards + geodeShards,
      fossilBase: fossilStart,
    };
  }

  /* 精确预测第 runN 趟探险的路线：每 10 层守卫、回血营地层与野生池（与游戏 Underground.he + _e + awayDice 完全一致） */
  function exactPlan(s, themeKey, from, to, runN) {
    if (!PCC.rng.hasTrainer(s)) return { ready: false, why: '存档里还没有训练师标识' };
    const D = PCC.data, U = cfg(), W = PCC.world(s);
    const theme = U.themes.find((x) => x.key === themeKey) || U.themes[0];
    const maxF = Math.max(1, num(U.floors, 500));
    const f0 = Math.max(1, Math.min(maxF, Math.floor(num(from, 1))));
    const f1 = Math.max(0, Math.min(maxF, Math.floor(num(to, maxF))));
    const n = Number.isInteger(runN) && runN >= 0 ? runN : nextRunIndex(s);
    if (f1 < f0) return { ready: true, runN: n, theme: theme.key, themeName: theme.name, from: f0, to: f1, guards: [], camps: [] };

    const allIds = Object.keys(D.species).map(Number).filter((id) => id > 0 && isFinite(id)).sort((a, b) => a - b);
    const poolOf = (minId, maxId) => allIds.filter((id) =>
      id >= minId && id <= maxId &&
      !dex.isLegend(id) && !dex.isBaby(id) && !dex.isUnique(id) &&
      dex.types(id).some((t) => theme.types.indexOf(t) >= 0) &&
      !(U.evolutionTargets?.[id] || []).some((k) => k <= maxId && dex.has(k))
    );
    const doneRegs = D.regions.filter((r) => r.dex && !r.follows && W.regionDone(r.key));
    const maxWild = Math.max.apply(null, [151].concat(doneRegs.map((r) => r.dex[1])));
    const sinnoh = (D.regions.find((r) => r.key === 'sinnoh') || {}).dex || [387, 493];
    const wildList = poolOf(1, maxWild);
    const guardList = poolOf(sinnoh[0], sinnoh[1]).sort((a, b) => dex.bst(b) - dex.bst(a)).slice(0, num(U.guardPool, 10));
    const wildPool = wildList.length ? wildList : guardList;
    const guardPool = guardList.length ? guardList : wildList;
    if (!wildPool.length) return { ready: false, why: '找不到这个主题的怪物池' };

    const dice = PCC.rng.awayDice(s, 'under|' + n + '|plan');
    const campRate = num(U.camp, 0.17);
    const guardEvery = num(U.guardEvery, 10);
    const guards = [], camps = [], ranks = U.foeRanks, extra = U.extraFights;
    // 与实际路线保持相同的抽取顺序。整阶封顶和整数场次不会消耗额外随机数。
    for (let f = f0; f <= f1; f++) {
      const progress = ranks && f >= ranks.FROM && ranks.EVERY > 0 ? (f - ranks.FROM) / ranks.EVERY : -1;
      const cap = num(U.rankMax, 5);
      const wild = () => {
        dice(); // 野生种类
        if (progress >= 0 && progress < cap) dice(); // 本层个体的等阶
      };
      wild();
      if (extra && f > extra.FROM && extra.TO > extra.FROM) {
        const expected = extra.MAX * Math.min(1, (f - extra.FROM) / (extra.TO - extra.FROM));
        const tail = expected % 1;
        const fights = Math.floor(expected) + (tail && dice() < tail ? 1 : 0);
        for (let j = 0; j < fights; j++) wild();
      }
      if (dice() < campRate) camps.push(f);
      if (guardEvery && f % guardEvery === 0) {
        const gid = guardPool[Math.floor(dice() * guardPool.length)];
        const rank = progress < 0 ? 0 : Math.min(cap, Math.floor(progress) + 1);
        guards.push({ floor: f, id: gid, rank, name: dex.name(gid), types: dex.types(gid) });
      }
    }
    return { ready: true, runN: n, theme: theme.key, themeName: theme.name, from: f0, to: f1, guards, camps };
  }

  /* 下一趟（第 n + offset 趟）多槽位主题 × 多出发层 本地模拟对比矩阵（含按出发层聚合与主题石板映射） */
  function scoreExact(res) {
    const sf = arr(res.shinyFossils), pl = arr(res.plates), drops = arr(res.drops);
    const geo = (res.sum && Array.isArray(res.sum.geodes)) ? res.sum.geodes : [];
    const freshShiny = sf.filter((x) => x && !x.dup).length;
    const score = freshShiny * 1e7 + sf.length * 1e6 + pl.length * 5e5 +
      (geo[4] || 0) * 5e6 + (geo[3] || 0) * 2e4 + (geo[2] || 0) * 3e3 + (res.shardEq || 0);
    let peakFloor = 0;
    for (const f of sf) if (f && f.floor > peakFloor) peakFloor = f.floor;
    for (const p of pl) if (p && p.floor > peakFloor) peakFloor = p.floor;
    for (const d of drops) if (d && d.k === 'geode' && d.t >= 3 && d.floor > peakFloor) peakFloor = d.floor;
    return { freshShiny, score, peakFloor };
  }

  function nextMatrix(s, now, opts) {
    if (!PCC.rng.hasTrainer(s)) return { ready: false, why: '存档里还没有训练师标识' };
    const U = cfg(), q = quota(s, now);
    const offset = Math.max(0, Math.min(20, Math.floor(num(opts && opts.offset, 0))));
    const runN = nextRunIndex(s) + offset;
    const maxF = Math.max(1, num(U.floors, 500));
    const to = Math.max(1, Math.min(maxF, Math.floor(num(opts && opts.to, q.best || 100))));
    const starts = (opts && opts.allStarts ? [1].concat(arr(U.starts)) : q.starts).filter((f) => f <= to);
    const under = (s && s.under) || {};
    const busyBays = new Set(arr(under.slots).map((sl) => num(sl && sl.bay, 0)));
    const bayByTheme = {};
    const bayThemes = [];
    const seenTheme = new Set();
    for (let bay = 0; bay < q.slotsMax; bay++) {
      if (busyBays.has(bay)) continue;
      const key = under.next && under.next[bay];
      const th = U.themes.find((x) => x.key === key);
      if (th && !seenTheme.has(th.key)) {
        seenTheme.add(th.key);
        bayByTheme[th.key] = bay;
        bayThemes.push({ bay, theme: th });
      }
    }
    const allThemesList = U.themes.map((th) => ({ bay: bayByTheme[th.key] != null ? bayByTheme[th.key] : null, theme: th }));
    const themes = (!(opts && opts.allThemes) && bayThemes.length) ? bayThemes : allThemesList;
    const pending = (opts && opts.pending) || pendingCounters(s, now);
    const rows = [];
    const byStart = [];
    const baseThemeKey = themes[0] ? themes[0].theme.key : (U.themes[0] && U.themes[0].key);
    for (const from of starts) {
      const baseRes = exactLoot(s, baseThemeKey, from, to, runN, { pending });
      if (!baseRes.ready) continue;
      const meta = scoreExact(baseRes);
      const plateByTheme = {};
      const hasPlate = baseRes.plates.length > 0;
      for (const item of themes) {
        const res = (item.theme.key === baseThemeKey || !hasPlate)
          ? (item.theme.key === baseThemeKey ? baseRes : Object.assign({}, baseRes, { theme: item.theme.key, themeName: item.theme.name }))
          : exactLoot(s, item.theme.key, from, to, runN, { pending });
        if (!res.ready) continue;
        if (hasPlate) plateByTheme[item.theme.key] = res.plates;
        rows.push(Object.assign({ bay: item.bay, score: meta.score, freshShiny: meta.freshShiny, peakFloor: meta.peakFloor }, res));
      }
      byStart.push(Object.assign({ score: meta.score, freshShiny: meta.freshShiny, peakFloor: meta.peakFloor, plateByTheme }, baseRes));
    }
    rows.sort((a, b) => (b.score - a.score) || (b.from - a.from));
    byStart.sort((a, b) => (b.score - a.score) || (b.from - a.from));
    return {
      ready: true, runN, offset, to, starts, usedBayThemes: bayThemes.length > 0,
      themes, bayThemes, allThemesList, pending, rows, byStart, best: byStart[0] || rows[0] || null,
    };
  }

  /* 未来 N 趟（默认 12 趟）轻量精确雷达：每趟取最优出发层的最高光摘要 */
  let radarCache = { s: null, data: null, key: '', out: null };
  function nextRadar(s, now, opts) {
    if (!PCC.rng.hasTrainer(s)) return { ready: false, why: '存档里还没有训练师标识' };
    const U = cfg(), q = quota(s, now);
    const count = Math.max(1, Math.min(30, Math.floor(num(opts && opts.count, 12))));
    const baseN = nextRunIndex(s);
    const maxF = Math.max(1, num(U.floors, 500));
    const to = Math.max(1, Math.min(maxF, Math.floor(num(opts && opts.to, q.best || 100))));
    const starts = (opts && opts.allStarts ? [1].concat(arr(U.starts)) : q.starts).filter((f) => f <= to);
    const themeKey = (U.themes[0] && U.themes[0].key) || 'cave';
    const pending = (opts && opts.pending) || pendingCounters(s, now);
    const cacheKey = baseN + '|' + count + '|' + to + '|' + starts.join(',') + '|' + pending.fossilBaseAfter + '|' + pending.geodeOpenedAfter.join(',');
    if (radarCache.out && radarCache.s === s && radarCache.data === PCC.data && radarCache.key === cacheKey) {
      return radarCache.out;
    }
    const trips = [];
    for (let o = 0; o < count; o++) {
      const runN = baseN + o;
      let best = null;
      for (const from of starts) {
        const res = exactLoot(s, themeKey, from, to, runN, { pending });
        if (!res.ready) continue;
        const meta = scoreExact(res);
        if (!best || meta.score > best.score || (meta.score === best.score && from > best.from)) {
          const geo = (res.sum && Array.isArray(res.sum.geodes)) ? res.sum.geodes : [];
          best = {
            offset: o, runN, from, to, score: meta.score, freshShiny: meta.freshShiny,
            shinyCount: arr(res.shinyFossils).length, plateCount: arr(res.plates).length,
            legendGeodes: geo[3] || 0, rareGeodes: geo[2] || 0, uncommonGeodes: geo[1] || 0, commonGeodes: geo[0] || 0,
            superGeodes: geo[4] || 0,
            candy: Math.round((res.sum && res.sum.items && res.sum.items['rare-candy']) || 0),
            superFloors: arr(res.drops).filter((d) => d && d.k === 'geode' && d.t === 4).map((d) => d.floor),
            shardEq: res.shardEq || 0, peakFloor: meta.peakFloor,
          };
        }
      }
      trips.push(best || {
        offset: o, runN, from: starts[0] || 1, to, score: 0, freshShiny: 0,
        shinyCount: 0, plateCount: 0, legendGeodes: 0, rareGeodes: 0, uncommonGeodes: 0, commonGeodes: 0, superGeodes: 0, candy: 0, superFloors: [], shardEq: 0, peakFloor: 0,
      });
    }
    const out = { ready: true, baseN, to, trips };
    radarCache = { s, data: PCC.data, key: cacheKey, out };
    return out;
  }

  // 和本地预测共用逐层抽取规则。只向规划器传楼层与稀有度，不使用预览页手填的终点。
  async function prizeMap82(s,now,limit,pause){
    const q=quota(s,now),base=nextRunIndex(s),ctx=buildLootContext(s);
    if(!ctx||!PCC.rng.hasTrainer(s))return null;
    const count=Math.max(0,Math.min(q.left,(limit||q.perDay)-q.sent));
    const pending={geodeOpenedAfter:[],haveGemsAfter:{},fossilBaseAfter:0,pools:{}};
    const runs=[];
    for(let i=0;i<count;i++){
      const byStart={};
      for(const from of q.starts){
        if(pause&&!await pause(i,count,from))return null;
        const r=exactLoot(s,ctx.U.themes[0].key,from,ctx.U.floors,base+i,{context82:ctx,highOnly82:true,pending});
        if(!r.ready)return null;
        byStart[from]=r.drops.map(x=>[x.floor,x.t]);
      }
      runs.push(byStart);
    }
    return {base,runs};
  }

  PCC.underground = {
    analyze, analyzeRun, geodes, gemKinds, geodeAt, quota, quickTeams, lootSum, band, validFloors, unlocked, slotId, fossilBase,
    expectedLoot, geodeShardVals,
    nextRunIndex, pendingCounters, exactLoot, prizeMap82, exactPlan, nextMatrix, nextRadar, setLivePools,
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
