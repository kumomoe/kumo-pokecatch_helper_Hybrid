/* 预测核心：当前路线后面每一格会遇到谁、刷某个目标时继续走快还是重开快、哪种树果划算。
 * 数据和规则全部现取游戏自己的，遇敌算法用路闪那一套（road-live.js）。运行在游戏页面里。 */
(function (root) {
  'use strict';
  const core = root.PCTravMain?.core;
  if (root.SpiderPredict || !core) return;
  const {ctx, timeAt, phaseIn, weatherIn, poolOf, drawAt, boostAt, berryMult, shinyRoll, isOpenStep, isOpenPlace,
    isFarSide, nextWild, liking, familyAt, stagesOf, busyReason, zh} = core;
  const Check = root.SpiderPredictCheck;
  const sum = list => list.reduce((total, x) => total + x, 0);
  const special = a => !!(a.zone || a.event || a.league || a.tower);

  /* ---------- 某一格会遇到谁 ---------- */
  const places = c => core.places(c);
  const nodePlaces = new WeakMap();
  function placeOf(c, node) {
    if (!nodePlaces.has(node)) nodePlaces.set(node, places(c).find(x => x.ch === (node.ch ?? c.a.chapter) && x.step.name === node.name &&
      String(x.step.areas) === String(node.areas) && String(x.node.lv) === String(node.lv)) || null);
    return nodePlaces.get(node);
  }
  // 每次进图、重开，游戏都会换一份新的格子，用编号认是不是同一趟
  let routeNodes = null, routeNo = 0;
  function routeId(a) {
    if (a.nodes !== routeNodes) { routeNodes = a.nodes; routeNo++; }
    return routeNo;
  }
  const roamerAt = (c, node) => node.roamer && c.ns.Roaming?.free(node.roamer) ? node.roamer : 0;
  // 按权重抽一只，和游戏一样先抽种类再抽等级
  function pick(list, roll) {
    let left = roll() * sum(list.map(x => x.w));
    const hit = list.find(x => (left -= x.w) <= 0);
    return hit ? {hit, level: hit.min + Math.floor(roll() * (hit.max - hit.min + 1))} : {hit: list[0], level: list[0].min};
  }
  function liked(c, list, ch, like) {
    if (!like) return list;
    const changed = list.map(x => ({...x, w: x.w * sum(stagesOf(c, familyAt(c, x.id, x.max, ch)).map(o => o.p * like(o.id)))}));
    return changed.some(x => x.w > 0) ? changed : list;
  }
  const formHere = (c, id, k) => {
    const {FORMS} = c.ns, real = FORMS.vivillonHere?.(id, k) ?? id;
    return FORMS.femaleHere?.(real, k) ?? real;
  };
  // 少数路段没有出没表，按游戏图鉴页给出的比例还原，顺序和游戏抽的时候一致
  function sparePool(c, node) {
    const rules = c.ns.CONFIG.CONDITIONAL_WILD?.RULES || [], list = c.ns.Adventure.zonePool?.(node, c.a.chapter) || [];
    const order = [...node.species || [], ...rules.flatMap(rule => (rule.add || []).map(([id]) => id))];
    return list.length > 1 && !node.species ? [] : list.sort((x, y) => order.indexOf(x.id) - order.indexOf(y.id));
  }
  // 沙尘、摇动的草丛这类现象格，城镇里偶尔多出来的一只，和没有出没表的路段：抽法和普通草丛不同
  function drawOdd(c, node, place, k, time, boost) {
    const {ns, g} = c, ch = c.a.chapter, reg = ns.STORY.regionOf(ch).key, like = liking(c, reg, boost);
    let step = 0;
    const roll = () => g.fixedRoll('wildsp', k, step++);
    const staged = ({hit, level}) => stagesOf(c, familyAt(c, hit.id, level, ch), like).filter(x => x.p > 0).map(x => ({id: formHere(c, x.id, k), p: x.p}));
    if (node.phenom) return place ? core.phenomenonAt(c,place,node,k,time,boost) : [];
    const now = ns.Adventure.condsNow?.(node);
    const pool = node.special ? node.pool?.filter(x => !x.when || x.when.some(when => now?.has(when))) : sparePool(c, node);
    if (!pool?.length) return [];
    const myth = ns.STORY.regionOf(ch).mythical;
    if (myth && roll() < ns.STORY.MEW_CHANCE) return [{id: myth.id, p: 1}];
    return staged(pick(liked(c, pool, ch, like), roll));
  }
  function meet(c, node, k, time, boost) {
    if (node.way || node.event) return null;
    const place = placeOf(c, node), plain = place && !node.phenom && !node.special && drawAt(c, place, k, time, boost);
    const outs = plain?.length ? plain : drawOdd(c, node, place, k, time, boost);
    if (!outs.length) return null;
    const rate = Math.min(1, c.g.shinyRate(c.ns.STORY.regionOf(c.a.chapter).key) * berryMult(c, 'shiny', c.now));
    return {outs: outs.sort((x, y) => y.p - x.p), shiny: shinyRoll(c, k) < rate};
  }

  /* 影响遇敌的条件合成一串，没变就不用重算 */
  function condKey(c, time) {
    const {s, a, g} = c, buffs = ['rare', 'dex', 'shiny'].map(family => g.buff(family, c.now)?.key || '');
    return [c.account, s.link?.side, a.unlocked, Object.keys(a.gifts || {}).length, time.slot, time.phase, time.low, time.day,
      buffs, buffs[1] ? Object.keys(s.dex || {}).length : ''].join('|');
  }

  /* 当前路线：从现在这格往后，每一格会遇到什么。算不出来的不列 */
  function ahead(c) {
    const {a} = c, rows = [];
    if (special(a)) return rows;
    const time = timeAt(c, c.now), boost = boostAt(c, c.now);
    let k = c.n;
    if (a.battle) {
      const met = a.battle.enemies?.[0];
      if (a.battle.kind === 'wild' && met) rows.push({i: a.node, id: met.id, shiny: a.battle.enemies.some(x => x.shiny), met: true});
    }
    for (let i = a.node + (a.battle ? 1 : 0); i < a.nodes.length; i++) {
      const node = a.nodes[i], find = node.type === 'item' && node.find;
      if (find) rows.push({i, item: find.gem || find.item || (find.egg ? 'egg' : 'money'), egg: find.egg});
      if (node.type !== 'wild' || node.megaRaid && c.ns.MegaChapters?.active?.(node.megaRaid)) continue;
      const roamer = roamerAt(c, node);
      if (roamer) { rows.push({i, id: roamer, roam: true}); continue; }
      const found = meet(c, node, k, time, boost);
      if (found) rows.push({i, k, id: found.outs[0].id, p: found.outs[0].p, others: found.outs.slice(1).map(x => x.id), shiny: found.shiny});
      k++;
    }
    return rows;
  }

  /* ---------- 刷目标：继续走，还是重开 ----------
   * 第几场遇到谁是定死的，只看那一场站在哪片草丛。所以重开的意义是让会出目标的那一场落在目标草丛上。
   * 做法：往后算几百场，倒着推出每个位置最划算的下一步。单位是游戏的「一步」 */
  const COST = {wild: 2.4, trainer: 3.6, roamer: 8, other: 1};
  const RESTART = 1, TRAVEL = 2.5;
  const LOOK = 500, MAPS = 5;
  // 刷石：下一只在这么多场以内才为它换图或重开。试过 3～14，10 最合适：拿到的一样多，进图少三分之一
  const NEAR = 10;

  function targetOf(c, {gem, quest}) {
    const {ns, g} = c;
    if (gem) {
      const rule = ns.Mega?.DROPS?.find(x => [].concat(x.gem).includes(gem));
      return rule && {
        key: 'gem:' + gem, id: id => rule.fam.includes(id),
        place(place, time) {
          const reg = ns.STORY.regionOf(place.ch).key, name = place.step.name;
          if (rule.at && !rule.at.some(at => at === name || at === reg + ':' + name || at === reg + ':*')) return false;
          if (!rule.when) return true;
          const phase = phaseIn(c, place, time), dayPart = phase === 'morning' ? 'day' : phase;
          if (place.indoor) return !!rule.inside && dayPart === rule.when;
          return dayPart === rule.when || weatherIn(c, place, time) === rule.when;
        }
      };
    }
    const {SOULS, CELLS} = ns.CONFIG;
    if (quest === 'soul') return {key: 'soul', id: id => !!g.DEX[id]?.types.includes(SOULS.type), place: place => place.reg === SOULS.region};
    if (quest === 'zygarde-cell') return {key: 'cell', id: () => true, place: place => place.reg === CELLS.region};
    return null;
  }

  // 一章从头走会经过哪些草丛。训练家、道具格和游走神兽的位置每次随机，按平均摊到每格草丛上
  function routeOf(c, ch, time, wanted) {
    const {Roaming, STORY} = c.ns, {steps} = STORY.CHAPTERS[ch], cells = [], phase = phaseIn(c, {ch}, time), roamer = Roaming?.at?.(ch);
    const roam = roamer && Roaming.free(roamer) ? COST.roamer / Math.max(1, sum(steps.map(step => step.kind === 'route' ? step.wild || 0 : 0))) : 0;
    let cost = 0, last = 0;
    for (const step of steps) {
      if (!isOpenStep(step, phase, time.low) || step.once && c.a.gifts?.[step.once]) continue;
      if (step.kind === 'route') {
        const extra = (step.trainers || 0) * COST.trainer + (step.item ? c.ns.CONFIG.ITEM_EVENT_CHANCE || 0 : 0) * COST.other;
        if (!(step.wild > 0)) { cost += extra; continue; }
        const place = wanted.find(x => x.step === step) || null;
        for (let i = 0; i < step.wild; i++) {
          cells.push({cost: cost + COST.wild + roam, place});
          cost = extra / step.wild;
        }
        if (place) last = cells.length;
      }
      // 馆主要到战斗页才会打，礼物要玩家自己选，都不越过去
      else if (step.kind === 'gym' || step.kind === 'gift' && !c.a.gifts?.[step.gift.key] && (!step.badge || c.a.badges?.includes(step.badge)) ||
        step.kind === 'trade' && step.offers.some(([item]) => c.g.keyHeld(item) > 0)) break;
      else cost += step.kind === 'trainer' ? COST.trainer : step.kind === 'static' ? COST.trainer * 2 : COST.other;
    }
    return {ch, cells: cells.slice(0, last)};
  }
  // 目标在这片草丛里平均占多少
  function shareAt(c, target, place, time, boost) {
    const like = liking(c, place.reg, boost);
    const pool = liked(c, poolOf(c, place, phaseIn(c, place, time), weatherIn(c, place, time), time), place.ch, like), all = sum(pool.map(x => x.w));
    return all ? sum(pool.map(x => x.w * sum(stagesOf(c, familyAt(c, x.id, x.max, place.ch), like).map(o => target.id(o.id) ? o.p : 0)))) / all : 0;
  }
  // 挑目标最密的几章；正在走的那一章总是算上
  function mapsFor(c, target, time, boost) {
    const byChapter = new Map(), shares = new Map();
    for (const place of places(c)) {
      if (!isOpenPlace(c, place) || isFarSide(c, place.reg) || !target.place(place, time)) continue;
      const share = shareAt(c, target, place, time, boost);
      if (!(share > 0)) continue;
      shares.set(place, share);
      byChapter.set(place.ch, [...byChapter.get(place.ch) || [], place]);
    }
    const maps = [...byChapter].map(([ch, wanted]) => {
      const route = routeOf(c, ch, time, wanted);
      let cost = RESTART, gain = 0, best = 0;
      for (const cell of route.cells) best = Math.max(best, (gain += cell.place ? shares.get(cell.place) : 0) / (cost += cell.cost));
      return {...route, best};
    }).filter(x => x.best > 0).sort((x, y) => y.best - x.best);
    return maps.filter((x, i) => i < MAPS || x.ch === c.a.chapter);
  }

  // 每一场在各片目标草丛里是不是目标
  function hitsAt(c, target, place, from, size, time, boost) {
    const list = new Float64Array(size);
    for (let i = 0; i < size; i++) for (const out of drawAt(c, place, from + i, time, boost)) if (target.id(out.id)) list[i] += out.p;
    return list;
  }
  // value[图][第几场] = 从这张图开头走起，往后总共赚多少（目标数乘 worth，减去用掉的步数）
  function backward(maps, size, worth) {
    const value = maps.map(() => new Float64Array(size + 1)), top = new Float64Array(size + 1);
    for (let n = size - 1; n >= 0; n--) {
      let best = -Infinity;
      for (let m = 0; m < maps.length; m++) {
        let cost = 0, hits = 0, mine = -Infinity;
        const {cells} = maps[m];
        for (let j = 0, k = n; j < cells.length; j++) {
          cost += cells[j].cost;
          if (cells[j].hits) hits += cells[j].hits[k];
          k++;
          const end = Math.min(k, size), gain = worth * hits - cost + Math.max(value[m][end], top[end] - TRAVEL) - RESTART;
          if (gain > mine) mine = gain;
          if (k >= size) break;
        }
        value[m][n] = mine;
        if (mine > best) best = mine;
      }
      top[n] = best;
    }
    return {value, top};
  }
  // 平均几步遇到一次目标：让总收支刚好打平的那个 worth
  function solve(maps, size) {
    let low = 1, high = 4000;
    if (backward(maps, size, high).top[0] <= 0) return null;
    while (high / low > 1.01) {
      const mid = Math.sqrt(low * high);
      if (backward(maps, size, mid).top[0] > 0) high = mid; else low = mid;
    }
    return {per: high, ...backward(maps, size, high)};
  }

  const tables = new Map();
  const tableKey = (c, target, time, boost) => [target.key, condKey(c, time), boost.rare, boost.dex].join('|');
  function tableReady(c, target, time, boost, k) {
    const old = tables.get(tableKey(c, target, time, boost));
    return old && k >= old.from && k < old.from + LOOK / 2 ? old : null;
  }
  function tableFor(c, target, time, boost, k) {
    const old = tableReady(c, target, time, boost, k);
    if (old) return old;
    if (tables.size > 16) tables.clear();
    const key = tableKey(c, target, time, boost), maps = mapsFor(c, target, time, boost), from = Math.max(0, k - 2), known = new Map();
    // 目标越少见，要看得越远才算得准
    const size = Math.min(1500, Math.max(LOOK, Math.ceil(12 / Math.max(...maps.map(x => x.best), 1e-3) / COST.wild)));
    const longest = Math.max(0, ...maps.map(x => x.cells.length));
    for (const {cells} of maps) for (const cell of cells) {
      if (!cell.place) continue;
      if (!known.has(cell.place)) known.set(cell.place, hitsAt(c, target, cell.place, from, size + longest, time, boost));
      cell.hits = known.get(cell.place);
    }
    const table = {from, size, maps, ...(maps.length ? solve(maps, size) : null)};
    tables.set(key, table);
    return table;
  }

  // 打了一半能不能直接离开：没打完就走，这一场的序号会退回来，不亏；但异色、神兽和还没收集的不丢
  function canLeave(c) {
    const b = c.a.battle;
    if (!b || b.kind === 'trainer') return true;
    if (b.kind !== 'wild' || b.roam || b.boss || b.megaRaid || nextWild(c) !== b.wk) return false;
    const reg = c.ns.STORY.regionOf(c.a.chapter).key;
    return !b.enemies.some(x => x.shiny || c.a.capture?.on && !c.s.dex?.[x.id]?.regs?.[reg]);
  }

  // 同一个序号上重开过几次。重开后运气不好（比如神兽正好挡在前面）最多再试 2 次，不会一直重开
  let track = {route: 0, k: -1, rolls: 0};
  function rolls(a, k) {
    const route = routeId(a);
    if (track.route !== route) track = {route, k, rolls: track.k === k ? track.rolls + 1 : 0};
    else if (track.k !== k) { track.k = k; track.rolls = 0; }
    return track.rolls;
  }

  function plan(c, req) {
    const target = targetOf(c, req), {a} = c;
    goal = target && {target, at: Date.now()};
    if (busyReason(c) === 'tab') return {act: 'lost'};
    if (!target || special(a)) return null;
    const time = timeAt(c, c.now), boost = boostAt(c, c.now), b = a.battle, k0 = nextWild(c), tries = rolls(a, k0);
    const table = tableFor(c, target, time, boost, k0), {maps, from, size, value, top, per} = table;
    // 没有一张图能遇到目标。多半是正在生效的果让它不出现（樱子果只出常见的）
    if (!value) return {act: 'none', blocked: boost.rare && tableFor(c, target, time, {...boost, rare: undefined}, k0).value ? boost.rare : null};
    const route = routeId(a);
    const at = maps.findIndex(x => x.ch === a.chapter);
    const after = k => {
      const n = Math.min(k - from, size);
      return Math.max(at < 0 ? -Infinity : value[at][n], top[n] - TRAVEL) - RESTART;
    };

    // 留在这条路线上：走到哪一格再重开最好
    let stay = -Infinity, cost = 0, hits = 0, k = k0, next = null;
    for (let i = a.node; i < a.nodes.length; i++) {
      const node = a.nodes[i], now = i === a.node && b;
      if (node.type === 'gym' || node.type === 'gift') break;
      if (node.type !== 'wild' || roamerAt(c, node) || node.megaRaid && c.ns.MegaChapters?.active?.(node.megaRaid)) {
        cost += now ? 1.5 : /trainer|static/.test(node.type) ? COST.trainer : node.type === 'wild' ? COST.roamer : COST.other;
        continue;
      }
      cost += now ? 1.1 : COST.wild;
      const place = placeOf(c, node);
      let hit = 0;
      if (place && target.place(place, time)) hit = now ? b.enemies.filter(x => target.id(x.id)).length
        : sum(meet(c, node, k, time, boost)?.outs.map(x => target.id(x.id) ? x.p : 0) || []);
      hits += hit;
      k++;
      if (req.gem ? hit>0 : hit>=0.5) next ??= {steps: cost, fights: k - k0, i, place};
      stay = Math.max(stay, per * hits - cost + after(k));
    }
    const go = after(k0), n = k0 - from, stayHere = at >= 0 && value[at][n] >= top[n] - TRAVEL;
    // 正在去的那张图没差多少就别改主意，免得在两张图之间来回点
    const heading = maps.findIndex((x, m) => x.ch === req.heading && value[m][n] >= top[n] - TRAVEL * 2);
    const to = heading >= 0 ? heading : stayHere ? at : maps.findIndex((x, m) => value[m][n] === top[n]);
    const again = firstHit(table, to, n), steps = x => x ? Math.round(x.steps) : null;
    const info = {route, per, battle: !!b, compare: {stay: steps(next), go: steps(again)}};
    // 刷石和路闪一样走：第几场遇到谁是定死的，没打赢就重开，遇到的还是同一批。
    // 所以这条路上没有目标、离下一只又远时不重开，一场场往下打；近了才进图对上它
    if (req.gem && at >= 0 && k > k0 && !next && (!again || again.fights > NEAR)) return {act: 'stay', ...info, ch: a.chapter, wait: true,
      next: again && {steps: steps(again), fights: again.fights}, place: (again?.place || maps[at].cells.find(x => x.place).place).step.name};
    // 刷石：这条路上还有目标就打过去，不为了少打几个训练家重开。
    // 任务道具的目标到处都是，还是比较着走：试过也这样改，灵魂少三成，细胞少近一半
    // 差不多就不动，免得来回切
    if (req.gem && next || stay >= go - 0.3 || at >= 0 && stay > -Infinity && tries >= 3) return {act: 'stay', ...info, ch: a.chapter, next: next && {steps: steps(next), fights: next.fights, i: next.i},
      place: (next?.place || (maps[at] || maps[0]).cells.find(x => x.place).place).step.name};
    return {act: to === at ? 'restart' : 'go', ...info, ch: maps[to].ch, next: again && {steps: steps(again), fights: again.fights},
      place: (again?.place || maps[to].cells.find(x => x.place).place).step.name, leave: canLeave(c)};
  }
  // 照这套走法，从第 n 场起要多少步才遇到目标
  function firstHit({maps, size, value, top, per}, to, n) {
    let steps = 0, fights = 0;
    for (let turn = 0; turn < 60 && n < size; turn++) {
      const {cells} = maps[to];
      let cost = 0, hits = 0, best = -Infinity, stop = 0;
      for (let j = 0, k = n; j < cells.length && k < size; j++) {
        cost += cells[j].cost;
        if (cells[j].hits) hits += cells[j].hits[k];
        k++;
        const gain = per * hits - cost + Math.max(value[to][k], top[k] - TRAVEL);
        if (gain > best) { best = gain; stop = j + 1; }
      }
      steps += RESTART;
      for (let j = 0; j < stop; j++) {
        steps += cells[j].cost;
        fights++;
        if (cells[j].hits?.[n] >= 0.5) return {steps, fights, place: cells[j].place};
        n++;
      }
      if (top[n] - TRAVEL > value[to][n]) { to = maps.findIndex((x, m) => value[m][n] === top[n]); steps += TRAVEL; }
    }
    return null;
  }

  /* ---------- 树果 ---------- */
  const MINUTE = 6e4;
  const BUSY = Symbol('busy');
  function berries(c, req) {
    try { return weighBerries(c, req); } catch (error) {
      if (error === BUSY) return {busy: true};
      throw error;
    }
  }
  function weighBerries(c, req) {
    const target = targetOf(c, req), {g, ns} = c, all = ns.CONFIG.BUFF_BERRIES, now = c.now;
    if (!target) return null;
    if (busyReason(c) || ns.TabLock?.mine?.()===false) return {deferred:true};
    const time = timeAt(c, now), keep = Math.max(1, +req.keep || 10) * MINUTE, least = req.least || {};
    const left = family => Math.max(0, (g.buff(family, now)?.until || 0) - now), active = family => g.buff(family, now)?.key || null;
    const have = key => g.itemCount(key) - Math.max(0, +least[key] || 0) > 0;
    // 每种吃法都要往后算几百场。一次只算一种，算过的记着，没算完就回 busy，下次接着算，免得卡住游戏
    const began = performance.now(), k = nextWild(c);
    const perOf = boost => {
      if (performance.now() - began > 25 && !tableReady(c, target, time, boost, k)) throw BUSY;
      return tableFor(c, target, time, boost, k).per || Infinity;
    };
    const keys = family => Object.keys(all).filter(key => all[key].family === family && (have(key) || active(family) === key));
    const none = {rare: undefined, dex: undefined}, price = key => key ? ns.CONFIG.SHOP?.find(x => x.id === key)?.price || g.sellPrice?.(key) || 1 : 0;
    // 先用平均出现率粗筛，没用的果不细算
    const {maps} = tableFor(c, target, time, none, k), spots = [...new Set(maps.flatMap(x => x.cells.map(cell => cell.place)).filter(Boolean))];
    const shareOf = boost => Math.max(0, ...spots.map(place => shareAt(c, target, place, time, boost)));
    if (!spots.length) return {eat: [], again: MINUTE, best: {}, none: true};
    const base = shareOf(none), combos = [none];
    const useful = boost => shareOf(boost) > base * 1.03;
    for (const rare of [undefined, ...keys('rare')]) for (const dex of [undefined, ...keys('dex')]) {
      if ((rare || dex) && useful({rare, dex})) combos.push({rare, dex});
    }
    const rows = combos.map(boost => ({...boost, per: perOf(boost), share: shareOf(boost), cost: price(boost.rare) + price(boost.dex)})).sort((x, y) => x.cost - y.cost);
    // 贵的要明显更快才用
    let best = rows[0];
    for (const row of rows) if (row.per < best.per * 0.95) best = row;
    const eat = [];
    for (const family of ['rare', 'dex']) {
      const want = best[family], on = active(family);
      if (!want || on === want && left(family) >= keep || !have(want)) continue;
      // 换掉别的果会浪费，除非它正在碍事
      const blocks = on && on !== want && perOf({...none, [family]: on}) > rows[0].per * 1.05;
      if (on && on !== want && !blocks && left(family) >= keep) continue;
      eat.push(want);
    }
    // 群战一次多打几只，每只都算
    const horde = Object.keys(all).find(key => all[key].family === 'horde'), {HORDE, STORY} = {HORDE: ns.CONFIG.HORDE, STORY: ns.STORY};
    let crowd = null;
    if (horde && HORDE && STORY.regionUnlocked?.(HORDE.REGION, c.s.adv) && req.horde !== false) {
      const extra = HORDE.CHANCE * (HORDE.SIZE - 1), gain = (1 + extra * all[horde].mult) / (1 + extra);
      if (gain >= 1.05 && have(horde)) {
        crowd = {key: horde, gain};
        if (left('horde') < keep) eat.push(horde);
      }
    }
    // 下次什么时候再看：最早的那个果快到补吃时间时，最久 5 分钟
    const again = Math.max(1e4, Math.min(5 * MINUTE, ...['rare', 'dex', 'horde'].filter(left).map(family => left(family) - keep + 1000)));
    return {eat, again, best: {rare: best.rare || null, dex: best.dex || null, horde: crowd?.key || null}, before: {per: rows[0].per, share: rows[0].share}, after: {per: best.per, share: best.share}};
  }
  function eat(c, {key, account, least}) {
    const {g, ns} = c, family=ns.CONFIG.BUFF_BERRIES[key]?.family;
    if (account !== JSON.stringify([c.s.trainer.id,c.s.trainer.since]) || busyReason(c) || ns.TabLock?.mine?.()===false ||
        !['rare','dex','horde'].includes(family) || g.itemCount(key)<=Math.max(0,Number(least)||0)) return {ate:false};
    const done=g.useBuffBerry?.(key);
    if (!done) return {ate:false};
    try { g.save(); ns.App?.refresh?.(); } catch {}
    const active=g.buff(family);
    return {ate:active?.key===key && active.until>=done.until,until:active?.until};
  }

  /* ---------- 任务道具 ---------- */
  // 返回现在为什么拿不到，空字符串就是能拿。等一等就会好的写「等待…」
  function lootReady(c, node, key, rule) {
    const {ns, g, a} = c;
    if (typeof rule === 'number') return '';
    if (rule.upTo && g.itemCount(key) >= rule.upTo || rule.until && a.gifts?.[rule.until]) return '已经拿到';
    if (rule.owns && !rule.owns.every(id => g.owns(id))) return '需要的神兽不在仓库里';
    if (rule.badge && !a.badges?.includes(rule.badge)) return '还没通关这个地区的联盟';
    if (rule.after && !c.s.dex?.[rule.after]) return '前一个任务还没做完';
    if (rule.skies && !rule.skies.includes(ns.WEATHER?.current(node))) return '等待' + rule.skies.map(key => zh(c, ns.WEATHER?.info?.(key)?.name || key)).join('或');
    if (rule.team && !rule.team.every(id => g.activeTeam().some(uid => g.getMon(uid)?.id === id))) return '要先把指定的精灵放进队伍';
    if (rule.day && ns.DAYTIME?.phase().key === 'night') return '等待白天';
    if (rule.eggs && !(g.questEggs(key, rule.badge, rule.after) >= rule.eggs)) return '孵蛋数还不够';
    return '';
  }
  const canGive = (c, node, key) => node.type === 'item' && (node.find ? node.find.item === key : !!node.loot?.[key] && !lootReady(c, node, key, node.loot[key]));
  // 哪条路线拿它最快：平均要花的步数最少的那条
  function questSpots(c, key) {
    const {CHAPTERS} = c.ns.STORY, time = timeAt(c, c.now), event = c.ns.CONFIG.ITEM_EVENT_CHANCE || 1, spots = [];
    CHAPTERS.forEach((chapter, ch) => {
      const phase = phaseIn(c, {ch}, time);
      let cost = 0;
      for (const step of chapter.steps) {
        if (!isOpenStep(step, phase, time.low)) continue;
        const rule = step.loot?.[key], find = step.questFind?.item === key ? step.questFind : null;
        const length = (step.wild || 0) * COST.wild + (step.trainers || 0) * COST.trainer;
        if (rule || find) {
          const chance = find ? find.p : event, drop = find ? 1 : typeof rule === 'number' ? rule : rule.p;
          const why = find ? '' : lootReady(c, {...step, ch}, key, rule);
          spots.push({ch, name: step.name, open: ch <= c.a.unlocked && !isFarSide(c, c.ns.STORY.regionOf(ch).key), why,
            chance: rule?.sure && !why ? 1 : chance, steps: (RESTART / chance + cost + length / 2) / drop});
        }
        cost += step.kind === 'route' ? length : step.kind === 'gym' ? 30 : step.kind === 'trainer' ? COST.trainer : COST.other;
      }
    });
    return spots.sort((x, y) => y.open - x.open || !!x.why - !!y.why || x.steps - y.steps);
  }

  // 一章大约有几格。道具格、馆里的训练家每次不同，按平均算
  function nodesIn(c, ch) {
    const {STORY, CONFIG} = c.ns, time = timeAt(c, c.now), phase = phaseIn(c, {ch}, time);
    return Math.round(sum(STORY.CHAPTERS[ch].steps.map(step => !isOpenStep(step, phase, time.low) || step.once && c.a.gifts?.[step.once] ||
      step.kind === 'gift' && c.a.gifts?.[step.gift.key] || step.kind === 'trade' ? 0
      : step.kind === 'route' ? (step.wild || 0) + (step.trainers || 0) + (step.item ? CONFIG.ITEM_EVENT_CHANCE || 0 : 0) : step.kind === 'gym' && step.badge ? 3 : step.chance ?? 1)));
  }

  // 打赢野怪随机掉的两种：挑目标最密的一章。算一次要几十毫秒，条件没变就用上次的
  const wildSpots = new Map();
  function wildSpot(c, quest) {
    const target = targetOf(c, {quest}), time = timeAt(c, c.now), sign = condKey(c, time), old = wildSpots.get(quest);
    const {owns} = c.ns.CONFIG.CELLS, why = quest === 'zygarde-cell' && !owns.every(id => c.g.owns(id)) ? '需要的神兽不在仓库里' : '';
    if (old?.sign !== sign) {
      const best = mapsFor(c, target, time, boostAt(c, c.now)).sort((x, y) => y.best - x.best)[0];
      const rate = quest === 'soul' ? c.ns.CONFIG.SOULS.rate : c.ns.CONFIG.CELLS.rate;
      wildSpots.set(quest, {sign, spot: best && {ch: best.ch, name: best.cells.find(x => x.place).place.step.name, open: true, steps: 1 / best.best / rate}});
    }
    const {spot} = wildSpots.get(quest);
    return spot ? {...spot, why} : null;
  }

  // 定点石的判定次数、冷却、等着捡的石头，和已经有的这几种。存档慢几秒，刷定点时以这里为准
  function spots(c, {keys}) {
    const mega = c.s.mega || {}, only = box => Object.fromEntries(keys.filter(key => box?.[key]).map(key => [key, box[key]]));
    return {battles: Number(c.s.stats?.battles) || 0, g: only(mega.g), s: only(mega.s),
      mega: {q: mega.q || {}, qb: mega.qb || {}, qd: mega.qd || {}, wait: mega.wait || {}, spot: mega.spot || null}};
  }
  // 只在退潮、白天或夜里才有的草丛：现在有没有，没有的话几点开始有
  function timed(c) {
    const {STORY} = c.ns, half = 18e5;
    return STORY.CHAPTERS.flatMap((chapter, ch) => chapter.steps.filter(step => step.kind === 'route' && step.wild > 0 && (step.tide || step.night || step.day)).map(step => {
      const openAt = at => { const time = timeAt(c, at); return isOpenStep(step, phaseIn(c, {ch}, time), time.low); };
      let next = openAt(c.now) ? 0 : (Math.floor(c.now / half) + 1) * half;
      while (next && !openAt(next) && next < c.now + 2 * 864e5) next += half;
      return {ch, name: step.name, when: step.tide ? step.tide === 'low' ? '退潮' : '涨潮' : step.night ? '夜里' : '白天', open: !next, next};
    }));
  }
  // 现在这条路线，给刷取和定点循环用。存档隔几秒才写一次，这里是实时的
  function route(c, {keys = []}) {
    const {a} = c;
    return {
      chapter: a.chapter, node: a.node, pending: !!a.pending, lost: busyReason(c) === 'tab', leave: canLeave(c),
      battle: a.battle ? {kind: a.battle.kind, trainer: !!a.battle.trainer} : null,
      nodes: a.nodes.map(node => ({name: node.name, type: node.type, id: node.id, gem: node.find?.gem, phenom: !!node.phenom, gives: keys.filter(key => canGive(c, node, key))}))
    };
  }

  /* ---------- 给进度条用 ---------- */
  let goal = null;
  // 没变化就只回 same，画的那边不用重来
  function timeline(last) {
    const c = ctx(), {a} = c;
    const aim = goal && Date.now() - goal.at < 5000 && !special(a) ? goal.target : null;
    const sign = [condKey(c, timeAt(c, c.now)), routeId(a), a.node, a.nodes.length, c.n, !!a.battle, aim?.key, special(a)].join('|');
    if (sign === last) return {same: true};
    const time = timeAt(c, c.now), rows = ahead(c);
    if (aim) for (const row of rows) {
      const place = row.id && !row.roam && placeOf(c, a.nodes[row.i]);
      row.goal = !!place && aim.place(place, time) && (aim.id(row.id) || !!row.others?.some(aim.id));
    }
    return {sign, nodes: a.nodes, at: a.node, rows};
  }

  /* ---------- 每次遭遇都对一遍预测 ---------- */
  let seen = null, seenCond = '';
  function watch() {
    let c;
    try { c = ctx(); } catch { return; }
    const b = c.a.battle, time = timeAt(c, c.now), cond = condKey(c, time), same = cond === seenCond;
    seenCond = cond;
    if (b === seen) return;
    seen = b;
    // 条件刚变过的那一场说不清按哪边算，跳过
    if (!same || !b || b.kind !== 'wild' || !Number.isInteger(b.wk) || b.roam || special(c.a)) return;
    const node = c.a.nodes[c.a.node], met = b.enemies?.[0], found = node && met && meet(c, node, b.wk, time, boostAt(c, c.now));
    if (!found) return;
    const root = id => c.g.famRoot?.(id) ?? id, name = id => zh(c, c.g.DEX[id]?.name) || id, shiny = b.enemies.some(x => x.shiny);
    // 进化到第几阶段是临时抽的，同一家族就算对
    Check?.report('wild', name(found.outs[0].id), name(met.id), found.outs.some(x => root(x.id) === root(met.id)));
    if (shiny || found.shiny) Check?.report('shiny', found.shiny ? '异色' : '普通', shiny ? '异色' : '普通');
  }
  root.setInterval(watch, 300);

  const COMMANDS = {
    ahead, plan, berries, route, spots,
    stone: (c, {key}) => c.ns.Mega?.byKey?.[key]?.mega || 0,
    eat,
    quest: (c, req) => Object.fromEntries(req.keys.map(key => [key, (/^(soul|zygarde-cell)$/.test(key) ? wildSpot(c, key) : questSpots(c, key)[0]) || null])),
    ready: () => true,
    timed: c => timed(c),
    sizes: c => c.ns.STORY.CHAPTERS.map((chapter, ch) => nodesIn(c, ch))
  };
  function command(req) {
    try {
      if (!COMMANDS[req.cmd]) throw Error('未知命令');
      const c = ctx();
      return {ok: true, account: JSON.stringify([c.s.trainer.id, c.s.trainer.since]), data: COMMANDS[req.cmd](c, req)};
    } catch (error) {
      return {ok: false, text: String(error?.message || error)};
    }
  }
  root.SpiderPredict = {command, timeline, watch};
  root.document.addEventListener('spider-predict-request', event => {
    let req;
    try { req = JSON.parse(String(event.detail)); } catch { return; }
    if (typeof req?.rid !== 'string') return;
    root.document.dispatchEvent(new CustomEvent('spider-predict-result', {detail: JSON.stringify({rid: req.rid, ...command(req)})}));
  });
})(typeof window !== 'undefined' ? window : globalThis);
