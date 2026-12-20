/* v11.90 (d7b2aba) Toolbox Underground planner. The host supplies the live game and sandbox bridge. */
window.SpiderCreateLegacyMine = function (NS, dependencies) {
  'use strict';
  const { ADV, trainerKey, shinyBase, store, ugSbCall } = dependencies;
  const UGC = () => NS.CONFIG?.UNDERGROUND;
  const UG_GEODES = ['common', 'uncommon', 'rare', 'legendary', 'mega'];
  const ugOpen = () => { try { return (ADV()?.badges || []).includes(UGC().OPEN_BADGE); } catch { return false; } };
  const ugBand = (floor) => { let band = 0; UGC().LOOT.BANDS.forEach((from, i) => { if (floor >= from) band = i; }); return band; };
  // The Supreme Geode (the Mega Geode before v0.6.2) drops only while Mega Evolution is open in the game (Mega.open, a pure getter)
  const ugMegaOpen = () => { try { return !!NS.Mega?.open?.(); } catch { return false; } };
  // What a start floor multiplies the loot by: its bonus times the game's LOOT_MULT
  const ugBonus = (start) => (+UGC().START_BONUS?.[start] || 1) * (+UGC().LOOT_MULT || 1);
  // S.under as the game reads it today: on a new day (midnight in Paris) the count and who went start over, which the
  // game writes only on its next look
  function ugState() {
    const C = UGC(), G = NS.Game, U = G?.S?.under;
    if (!C || !U || typeof U !== 'object' || Array.isArray(U)) return null;
    let day;
    try { day = NS.Underground.dayKey(G.time()); } catch { return null; }
    const fresh = U.day !== day, extra = Math.min(Math.max(0, Math.floor(+U.extra || 0)), C.SLOT_BUY.length);
    const slots = Array.isArray(U.slots) ? U.slots.filter((s) => s && typeof s === 'object') : [];
    const perDay = C.PER_BOUGHT.reduce((sum, x, i) => sum + (i < extra ? x : 0), C.PER_DAY), sent = fresh ? 0 : Math.max(0, +U.sent || 0);
    return {
      C, U, day, slots, perDay, sent, left: Math.max(0, perDay - sent), used: fresh ? {} : U.used || {},
      best: +U.best || 0, miles: U.miles || {},
      bayCount: Math.max(C.SLOTS + extra, slots.length, ...slots.map((s) => (Number.isInteger(s.bay) ? s.bay : -1) + 1)),
    };
  }
  const ugStarts = (st) => [1, ...(st.C.START_FLOORS || []).filter((f) => st.best >= f)];
  const UG_FIXED_START = 150;
  const ugTheme = (key) => UGC().THEMES.find((x) => x.key === key) || null;
  // Each bay with its expedition and the tunnel its next one gets when that is known: the game draws again a free bay's
  // tunnel that a busy bay, or a free one before it, already shows
  function ugBays(st) {
    const next = st.U.next || {}, at = (b) => st.slots.find((s) => s.bay === b) || null, shown = (b) => at(b)?.theme || next[b] || null;
    const all = Array.from({ length: st.bayCount }, (_, b) => b);
    return all.map((b) => {
      const slot = at(b), key = ugTheme(next[b]) ? next[b] : null;
      const redraw = !slot && key != null && all.some((m) => m !== b && shown(m) === key && (at(m) || m < b));
      let prog = null;
      if (slot?.res) { try { prog = NS.Underground.progress(slot); } catch {} }
      return { bay: b, slot, prog, next: redraw ? null : key };
    });
  }
  // What the game's loot draws from now, as Underground's own pool: items of opened regions, fossils (a region's after
  // its League only once its family is in your Pokédex), plates while Arceus is out and not had yet, the Supreme Geode
  // while Mega Evolution is open
  function ugLootPool() {
    const G = NS.Game, L = UGC().LOOT, S = G.S, U = S.under || {};
    const regionOk = (reg) => { try { return !!NS.STORY.regionUnlocked(reg, S.adv); } catch { return false; } };
    const itemOk = (id) => {
      if (id.endsWith('-stone') && !/^(fire|water|thunder|leaf|moon)-/.test(id)) return regionOk(id === 'sun-stone' ? 'johto' : 'sinnoh');
      const evos = Object.values(NS.EVOLUTIONS || {}).flatMap((list) => list.filter((e) => e.item === id));
      return !evos.length || evos.some((e) => regionOk(G.regionOfDex(e.to)));
    };
    const fam = (id) => G.famIds(id).some((m) => S.dex?.[m]);
    const fossils = Object.entries(L.FOSSILS).filter(([reg]) => regionOk(reg))
      .flatMap(([reg, list]) => list.filter(([id]) => !L.FOSSIL_AFTER?.includes(reg) || fam(id)).map(([id, lv]) => ({ id, lv, reg })));
    let arceus = false;
    try { arceus = !!NS.Underground.arceusOut(); } catch {}
    const mega = ugMegaOpen();
    const items = L.ITEMS.map((x) => ({ ...x, of: x.kind === 'item' ? (x.of || [x.id]).filter(itemOk) : x.kind === 'fossil' ? fossils : null }))
      .filter((x) => (!x.of || x.of.length) && (x.kind !== 'plate' || arceus) && (x.tier !== 4 || mega));
    const pending = new Set((Array.isArray(U.slots) ? U.slots : []).flatMap((s) => (s?.res?.loot || []).flat()).filter((x) => x?.k === 'plate').map((x) => x.type));
    const plates = Object.keys(L.PLATES).filter((p) => !U.plates?.[p] && !G.owns(NS.FORMS?.plateForm(p)) && !pending.has(p));
    return { items, plates };
  }
  // What a geode counts for: the shard price of the gem it opens into, a tier higher by chance as the game rolls it. A
  // plate the game already gave turns into its geode, so it counts as that geode. A Supreme Geode opens into a Supreme
  // Gem (an Opal before v0.6.2), worth its GEM_PRICE, though the counter no longer offers one since v0.6.21.
  function ugGeodeW() {
    const U = UGC();
    return [0, 1, 2, 3, 4].map((t) => {
      if (t > 3) return +U.GEM_PRICE?.[4] || 0;
      let reach = 1, gems = 0;
      for (let k = t; k <= 3; k++) { const stay = k < 3 ? 1 - (+U.GEODE_UP?.[k] || 0) : 1; gems += reach * stay * (+U.GEM_PRICE?.[k] || 0); reach *= 1 - stay; }
      return gems;
    });
  }
  // An item's price in the game (sell value, else Exp. Candy or shop price), only to show the dearest loot first
  // The loot each floor brings on average from a start floor, by the game's own odds, added up by floor: geodes by
  // tier, their worth (ugGeodeW) and the legendary and Mega ones. Each roll draws once, and again by the loot multiplier's
  // chance (the game checks it before every pass: 1 + (multiplier − 1) draws on average); a plate, while one is left to
  // find, comes with a geode of its band, so it counts as one. Cached a minute (what the game can give follows the save
  // slowly).
  let ugCache = { stamp: '', map: new Map() };
  function ugExpect(start) {
    const U = NS.Game.S.under || {}, stamp = [Math.floor(Date.now() / 60000), ADV()?.unlocked, (U.slots || []).length, Object.keys(U.plates || {}).length, ugMegaOpen()].join('|');
    if (ugCache.stamp !== stamp) ugCache = { stamp, map: new Map() };
    if (ugCache.map.has(start)) return ugCache.map.get(start);
    const C = UGC(), L = C.LOOT, { items, plates } = ugLootPool(), W = ugGeodeW(), passes = 1 + Math.min(1, Math.max(0, ugBonus(start) - 1));
    const sum = [0, 0, 0, 0, 0], tiers = [], geodes = [], legend = [];
    let worth = 0, best = 0;
    const roll = (band, guard, count) => {
      const pool = items.filter((x) => x.w[band] > 0 && (!guard || x.guard)), all = pool.reduce((s, x) => s + x.w[band], 0);
      if (!all) return;
      const geo = pool.filter((x) => x.kind === 'geode'), geoAll = geo.reduce((s, x) => s + x.w[band], 0);
      const plate = plates.length ? pool.filter((x) => x.kind === 'plate').reduce((s, x) => s + x.w[band], 0) / all : 0;
      for (const x of geo) {
        const p = count * passes * (x.w[band] / all + (geoAll ? (plate * x.w[band]) / geoAll : 0));
        sum[x.tier] += p; worth += p * (W[x.tier] || 0); if (x.tier >= 3) best += p;
      }
    };
    for (let f = 1; f <= (+C.FLOORS || 1000); f++) {
      if (f >= start) {
        const band = ugBand(f);
        roll(band, false, L.WALL_ROLLS);
        if (C.GUARD_EVERY && f % C.GUARD_EVERY === 0) roll(band, true, L.GUARD_ROLLS);
      }
      tiers.push([...sum]); geodes.push(worth); legend.push(best);
    }
    const e = { start, tiers, geodes, legend };
    ugCache.map.set(start, e);
    return e;
  }
  // What a run to a floor brings, on average: its legendary and Supreme geodes, the worth of all its geodes (ugGeodeW) and
  // the floors it clears
  function ugGain(start, floors) {
    if (floors < start) return { legend: 0, geodes: 0, floors: 0 };
    const e = ugExpect(start), i = Math.min(floors, e.legend.length) - 1;
    return { legend: e.legend[i], geodes: e.geodes[i], floors: floors - start + 1 };
  }
  // A start floor brings more than another: more legendary and Supreme geodes, but within UG_NEAR of as many, geodes worth
  // more (a hair more of the first is not worth far fewer geodes), then more floors
  const UG_NEAR = 0.05;
  const ugMore = (a, b, legendPriority = true) => (legendPriority && Math.abs(a.legend - b.legend) >= UG_NEAR ? a.legend > b.legend : a.geodes !== b.geodes ? a.geodes > b.geodes : a.floors > b.floors);
  const UG_LEGEND = 1e12, UG_GEODE = 1e4;
  const ugValue = (g, legendPriority = true) => (legendPriority ? g.legend * UG_LEGEND : 0) + g.geodes * UG_GEODE + g.floors;
  // The loot of floors from..to added up as the game pays it out
  function ugTally(floors, to) {
    const sum = { money: 0, shards: 0, items: {}, geodes: [0, 0, 0, 0, 0], fossils: [], plates: [] };
    for (const list of floors.slice(0, Math.max(0, to))) {
      for (const x of list) {
        if (x.k === 'money') sum.money += x.n;
        else if (x.k === 'shards') sum.shards += x.n;
        else if (x.k === 'item') sum.items[x.id] = (sum.items[x.id] || 0) + 1;
        else if (x.k === 'geode') sum.geodes[x.t]++;
        else if (x.k === 'fossil') sum.fossils.push(x.id);
        else if (x.k === 'plate') sum.plates.push(x);
      }
    }
    return sum;
  }
  // Who is on a Candy Factory run now, by uid, read from the save as Underground.inCandy reads it (CandyRun.run() may
  // write it): the game keeps them from going
  const ugCandy = () => new Set((Array.isArray(NS.Game.S.candy?.run?.mons) ? NS.Game.S.candy.run.mons : []).map((m) => m?.src));
  // Who can go, as Underground.why has it: in your PC, party and buddy included, not on a Candy Factory run, allowed in
  // Sinnoh while the regions are apart, and not gone yet today. With their stats now and the sum of them, and how their
  // types fare in each tunnel (ugFit), which pick who goes alone first there.
  function ugPool(st) {
    const G = NS.Game, out = [], themes = st.C.THEMES.map((x) => x.key), candy = ugCandy();
    for (const mon of G.S.mons || []) {
      if (!mon?.uid || st.used[mon.uid] || candy.has(mon.uid)) continue;
      try { if (G.can(mon, 'region', 'sinnoh')) continue; } catch { continue; }
      let stats = {};
      try { stats = G.statsOf(mon) || {}; } catch {}
      const power = Object.values(stats).reduce((s, v) => s + (+v || 0), 0);
      out.push({ mon, stats, power, fit: Object.fromEntries(themes.map((th) => [th, ugFit(mon, th)])) });
    }
    return out;
  }
  // Of some Pokémon, those worth a try: none that another of its kind the game's team picker keeps it from going with
  // (Game.holdsOne, a shiny one and a plain one counting apart) beats or matches in level and in every stat, as it goes
  // no deeper in its place, and a copy the simulation cannot tell apart would only be played for nothing. Of two alike,
  // the one with more experience, else the first.
  const UG_STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  const ugCovers = (q, p) => q.mon.id === p.mon.id && (+q.mon.level || 0) >= (+p.mon.level || 0) && UG_STATS.every((k) => (+q.stats[k] || 0) >= (+p.stats[k] || 0)) && NS.Game.holdsOne([q.mon.uid], p.mon);
  const ugField = (list) => list.filter((p, i) => !list.some((q, j) => j !== i && ugCovers(q, p)
    && (!ugCovers(p, q) || (+q.mon.xp || 0) > (+p.mon.xp || 0) || ((+q.mon.xp || 0) === (+p.mon.xp || 0) && j < i))));
  // How a Pokémon's types fare in a tunnel by the game's type chart: the wild Pokémon and guards there all share one of
  // the tunnel's types, and each side attacks with its best move, its own types getting a bonus. So: the best of its
  // types against the tunnel's, over what the tunnel's types do to it; 1 when either side's types are unknown.
  function ugFit(mon, th) {
    const chart = NS.TYPE_CHART || {}, mine = NS.Game.DEX?.[mon.id]?.types || [], theirs = ugTheme(th)?.types || [];
    if (!mine.length || !theirs.length) return 1;
    const eff = (a, d) => chart[a]?.[d] ?? 1;
    const hit = theirs.reduce((sum, d) => sum + Math.max(...mine.map((a) => eff(a, d))), 0) / theirs.length;
    const take = theirs.reduce((sum, a) => sum + mine.reduce((p, d) => p * eff(a, d), 1), 0) / theirs.length;
    return (hit + 0.5) / (take + 0.5);
  }
  // ---- Teams for each tunnel: the first team, and the second from the Pokémon left ----
  // Found by the game's own simulate, in the game's sandbox, which saves nothing. How deep three go together is no sum
  // of how deep each goes alone (alone, nearly all fall to the same guard): it turns on how their types meet the
  // tunnel's foes and on each run's dice, so threes are played, never guessed. Each is played on the same UG_NUMS sample
  // runs (ugSeeds), so how deep a team gets is an estimate. The candidates are the UG_CANDS strongest by stats and the
  // UG_CANDS strongest by stats and types (ugFit) of those with UG_FLOOR of the strongest one's stats at least (a weaker
  // one, however its types fare, goes down far sooner), less those not worth a try (ugField). A search starts from the
  // threes already played that those Pokémon can make and the UG_SEEDS threes of the candidates strongest by either
  // measure: the UG_KEEP deepest of them on the first sample go on the others too, and the deepest on average is where
  // it starts. Then, up to UG_ROUNDS times, each place of that three tries a shortlist ranked by strength and type fit.
  // The UG_KEEP deepest of those on the first sample go on the others too, and the deepest on
  // average takes over when it gets deeper by more than UG_STEP (a smaller step is well within one run's swing, and each
  // step plays a new set of threes). The UG_FINAL deepest threes on those runs then go on as many runs again, and the
  // deeper half of them on as many more; the deepest on average is the team: one run swings by 20 floors and more
  // (strong threes at Rank V: 15 to 30 from one run to the next), so of threes close on UG_NUMS runs, the one ahead is
  // often behind on more. The second team is found the same way among the Pokémon left, so both can leave together, and
  // the bays' plan (ugPlanBays) searches the same way among the Pokémon its other picks leave. Each team then starts
  // from the floor you have opened that brings the most on average: each is played on the first sample run, and the
  // UG_TRY bringing the most there on the search's others too; legendary and Supreme geodes count first, or within UG_NEAR
  // of as many, the geodes' worth, then floors (ugMore). From there it plays all UG_SURE. A team's Pokémon go strongest
  // first: the order hardly matters, as they fight one at a time.
  const UG_FLOOR = 0.6, UG_STEP = 0.01;
  const UG_PRESETS = {
    fast: { cands: 8, seeds: 6, keep: 2, rounds: 2, swaps: 4, nums: 2, final: 2, tryStarts: 1, sure: 6, twoWayRedo: false },
    precise: { cands: 10, seeds: 12, keep: 3, rounds: 3, swaps: 6, nums: 3, final: 4, tryStarts: 2, sure: 12, twoWayRedo: true },
  };
  const ugPresetOf = (fastMode) => (fastMode ? UG_PRESETS.fast : UG_PRESETS.precise);
  const ugOne = (starts, P) => {
    const pick = P.seeds + 3 * P.keep * (P.nums - 1) + P.rounds * 3 * P.swaps + (P.final + Math.max(1, Math.floor(P.final / 2))) * P.nums;
    return pick + starts.length - 1 + P.tryStarts * (P.nums - 1) + Math.max(0, P.sure - P.nums);
  };
  const ugResults = { plan: null, recommend: null };
  let ugJob = null, ugCompleted = null;
  const ugSeeds = (day, sure = UG_PRESETS.precise.sure) => Array.from({ length: sure }, (_, k) => `cc.${day}.${k}`);
  // A team's floors in a tunnel from a start floor on a sample run, whatever order its Pokémon go in (the game's
  // simulate gets as deep in any), kept for the game day by what sets them: each one's species, level and rank
  let ugMemo = { day: null, map: new Map() };
  const ugMemoOf = (day) => (ugMemo.day === day ? ugMemo.map : (ugMemo = { day, map: new Map() }).map);
  // Isolated MV3 sandbox bridge: runs Underground.simulate() inside ug-sandbox.html where 0ms timers
  // execute as microtasks (30x-80x faster than main-page setTimeout throttling) without touching
  // window.setTimeout or changing any pairing logic, seeds, or ranking order. Automatically falls
  // back to main-page NS.Underground.simulate() if the sandbox is unavailable.
  async function ugPrepareSandbox(job) {
    try {
      const saveJson = JSON.stringify(NS.Game.S);
      const res = await ugSbCall('pc-ch:s', { saveJson, corePct: job.scope?.corePct ?? 100 }, 35000);
      job.useSandbox = !!res?.ok;
      job.workers = job.useSandbox ? Math.max(1, Number(res?.workers) || 1) : 0;
      job.sbErrors = 0;
    } catch {
      job.useSandbox = false;
      job.workers = 0;
    }
  }
  const UG_SLICE_MS = 12, UG_CONCURRENCY = 8;
  const ugPerfNow = () => (globalThis.performance && typeof performance.now === 'function' ? performance.now() : Date.now());
  let ugSliceAt = ugPerfNow();
  const ugBreatheQ = [];
  const ugBreatheCh = typeof MessageChannel === 'function' ? new MessageChannel() : null;
  if (ugBreatheCh) {
    ugBreatheCh.port1.onmessage = () => {
      ugSliceAt = ugPerfNow();
      const fns = ugBreatheQ.splice(0, ugBreatheQ.length);
      for (const fn of fns) fn();
    };
  }
  const ugBreathe = () => {
    const elapsed = ugPerfNow() - ugSliceAt;
    if (elapsed < UG_SLICE_MS) return Promise.resolve();
    if (!ugBreatheCh) return new Promise((resolve) => setTimeout(() => { ugSliceAt = ugPerfNow(); resolve(); }, 0));
    return new Promise((resolve) => {
      ugBreatheQ.push(resolve);
      if (ugBreatheQ.length === 1) ugBreatheCh.port2.postMessage(null);
    });
  };
  async function ugRunPool(items, fn, job, limit) {
    if (!items.length) return [];
    const effLimit = limit || (job?.useSandbox ? Math.max(4, (job.workers || 1) * 2) : UG_CONCURRENCY);
    const out = new Array(items.length);
    let nextIdx = 0;
    const workers = Math.min(effLimit, items.length);
    await Promise.all(Array.from({ length: workers }, async () => {
      while (nextIdx < items.length) {
        if (job?.stop) throw new Error('stopped');
        const idx = nextIdx++;
        out[idx] = await fn(items[idx], idx);
      }
    }));
    return out;
  }
  async function ugSim(team, themeKey, start, n, job) {
    const key = `${team.map((m) => `${m.uid}:${m.id}:${m.level}:${m.rank || 0}`).sort().join(',')}|${themeKey}|${start}|${n}`, memo = (job.memo ||= new Map());
    if (memo.has(key)) return memo.get(key);
    const inflight = (job.inflight ||= new Map());
    if (inflight.has(key)) return inflight.get(key);
    const run = (async () => {
      if (job.stop) throw new Error('stopped');
      const at = Date.now();
      let floors = null;
      if (job.useSandbox) {
        const res = await ugSbCall('pc-ch:m', { uids: team.map((m) => m.uid), themeKey, start, seed: n }, 20000);
        if (res?.ok && Number.isFinite(res.floors)) {
          floors = Math.max(0, Math.floor(res.floors));
          job.sbErrors = 0;
        } else if (++job.sbErrors >= 3) {
          job.useSandbox = false;
          job.workers = 0;
        }
      }
      if (floors === null) {
        await ugBreathe();
        if (job.stop) throw new Error('stopped');
        let r = null;
        try { r = await NS.Underground.simulate(team, NS.Underground.themeOf(themeKey), start, n); } catch {}
        floors = Math.max(0, Math.floor(+r?.floors || 0));
      }
      job.last = Date.now() - at;
      job.done++;
      memo.set(key, floors);
      return floors;
    })();
    inflight.set(key, run);
    try { return await run; } finally { inflight.delete(key); }
  }
  const ugMean = (list) => list.reduce((sum, v) => sum + v, 0) / Math.max(1, list.length);
  function ugThrees(list) {
    const out = [];
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) for (let c = b + 1; c < list.length; c++) out.push([list[a], list[b], list[c]]);
    return out;
  }
  // A three the game's team picker lets go together, as Game.holdsOne has it: no two of one Pokémon (a shiny one and a
  // plain one of a kind count apart) and no pair it keeps apart (Reshiram with Kyurem or White Kyurem, Zekrom with
  // Kyurem or Black Kyurem)
  const ugCanGo = (ps) => ps.every((p, i) => !NS.Game.holdsOne(ps.slice(0, i).map((q) => q.mon.uid), p.mon));
  async function ugTunnel(th, pool, starts, nums, job) {
    const P = job.preset;
    const firstStart = starts[0];
    const score = (p) => p.power * p.fit[th], power = (p) => p.power;
    const played = new Map(), found = [];
    const three = (ps) => {
      const key = ps.map((p) => p.mon.uid).sort().join('|');
      if (!played.has(key)) played.set(key, { ps, by: new Map() });
      return played.get(key);
    };
    const on = async (x, n) => { if (!x.by.has(n)) x.by.set(n, await ugSim(x.ps.map((p) => p.mon), th, firstStart, n, job)); return x.by.get(n); };
    const mean = (x, ns) => ugMean(ns.map((n) => x.by.get(n)));
    const deepest = async (list, ns) => {
      const few = [...new Set(list)];
      await ugRunPool(few, (x) => on(x, ns[0]), job);
      few.sort((a, b) => b.by.get(ns[0]) - a.by.get(ns[0])).splice(P.keep);
      const restTasks = [];
      for (const x of few) for (const n of ns.slice(1)) restTasks.push([x, n]);
      await ugRunPool(restTasks, ([x, n]) => on(x, n), job);
      return few.sort((a, b) => mean(b, ns) - mean(a, ns) || b.by.get(ns[0]) - a.by.get(ns[0]))[0] || null;
    };
    const look = nums.slice(0, P.nums);
    const pick = async (taken, ns = look) => {
      const free = pool.filter((p) => !taken.has(p.mon.uid)), top = (list, f) => [...list].sort((a, b) => f(b) - f(a)).slice(0, P.cands);
      const floor = UG_FLOOR * Math.max(0, ...free.map(power)), sum = (f) => (ps) => ps.reduce((s, p) => s + f(p), 0);
      const cands = ugField([...new Set([...top(free, power), ...top(free.filter((p) => p.power >= floor), score)])]);
      const seeds = [...new Set([...found, ...played.values()])].filter((x) => x.ps.every((p) => !taken.has(p.mon.uid)) && (found.includes(x) || x.by.has(ns[0])));
      const swapByFit = [...cands].sort((a, b) => score(b) - score(a));
      const swapByPower = [...cands].sort((a, b) => power(b) - power(a));
      const swapOrder = [...new Set(swapByFit.flatMap((p, i) => [p, swapByPower[i]]))];
      const seen = new Set(seeds), all = ugThrees(cands).filter(ugCanGo);
      const byScore = [...all].sort((a, b) => sum(score)(b) - sum(score)(a)), byPower = [...all].sort((a, b) => sum(power)(b) - sum(power)(a));
      for (let i = 0, fresh = 0; fresh < P.seeds && i < all.length; i++) {
        for (const ps of [byScore[i], byPower[i]]) {
          const x = fresh < P.seeds && three(ps);
          if (x && !seen.has(x)) { seen.add(x); seeds.push(x); fresh++; }
        }
      }
      let cur = await deepest(seeds, ns);
      for (let r = 0; cur && r < P.rounds; r++) {
        const next = [];
        for (let i = 0; i < 3; i++) {
          let tried = 0;
          for (const p of swapOrder) {
            if (cur.ps.includes(p)) continue;
            const ps = cur.ps.map((q, j) => (j === i ? p : q));
            if (!ugCanGo(ps)) continue;
            next.push(three(ps));
            if (++tried === P.swaps) break;
          }
        }
        const won = await deepest(next, ns);
        if (!won || mean(won, ns) <= mean(cur, ns) * (1 + UG_STEP)) break;
        cur = won;
      }
      const close = [...played.values()].filter((x) => x.ps.every((p) => !taken.has(p.mon.uid)) && ns.every((n) => x.by.has(n)))
        .sort((a, b) => mean(b, ns) - mean(a, ns)).slice(0, P.final);
      const more = nums.slice(0, Math.min(nums.length, 2 * P.nums)), most = nums.slice(0, Math.min(nums.length, 3 * P.nums));
      const moreTasks = [];
      for (const x of close) for (const n of more) moreTasks.push([x, n]);
      await ugRunPool(moreTasks, ([x, n]) => on(x, n), job);
      const last = close.sort((a, b) => mean(b, more) - mean(a, more) || mean(b, ns) - mean(a, ns)).slice(0, Math.max(1, Math.floor(P.final / 2)));
      const mostTasks = [];
      for (const x of last) for (const n of most) mostTasks.push([x, n]);
      await ugRunPool(mostTasks, ([x, n]) => on(x, n), job);
      if (last.length) cur = last.sort((a, b) => mean(b, most) - mean(a, most) || mean(b, more) - mean(a, more))[0];
      if (cur && !found.includes(cur)) found.push(cur);
      return cur && { ps: [...cur.ps].sort((a, b) => b.power - a.power), at: nums.filter((n) => cur.by.has(n)).map((n) => cur.by.get(n)) };
    };
    const team = async (x) => {
      const mons = x.ps.map((p) => p.mon), gain = (s, at) => {
        const all = at.map((r) => ugGain(s, r)), mean = (k) => ugMean(all.map((g) => g[k]));
        return { legend: mean('legend'), geodes: mean('geodes'), floors: mean('floors') };
      };
      let best = { start: firstStart, at: x.at.slice(0, P.nums) };
      best.gain = gain(firstStart, best.at);
      const legendPri = job.scope?.legendPriority !== false;
      const tried = [];
      const minAdvance = 5;
      for (const s of starts.slice(1)) {
        const r = await ugSim(mons, th, s, look[0], job);
        if (r < s + minAdvance - 1) break;
        tried.push({ start: s, at: [r], gain: gain(s, [r]) });
      }
      tried.sort((a, b) => ugMore(b.gain, a.gain, legendPri) - ugMore(a.gain, b.gain, legendPri));
      const topTried = tried.slice(0, P.tryStarts);
      const tryTasks = [];
      for (const c of topTried) for (const [i, n] of look.slice(1).entries()) tryTasks.push([c, i, n]);
      const tryRes = await ugRunPool(tryTasks, ([c, , n]) => ugSim(mons, th, c.start, n, job), job);
      for (let i = 0; i < tryTasks.length; i++) tryTasks[i][0].at.push(tryRes[i]);
      for (const c of topTried) {
        c.gain = gain(c.start, c.at);
        const safe = c.at.every((r) => r >= c.start) && c.gain.floors >= minAdvance;
        if (safe && ugMore(c.gain, best.gain, legendPri)) best = c;
      }
      const at = best.start === firstStart ? [...x.at] : [...best.at];
      const remNums = nums.slice(at.length);
      const remVals = await ugRunPool(remNums, (n) => ugSim(mons, th, best.start, n, job), job);
      for (const v of remVals) at.push(v);
      const startMap = new Map();
      const addOpt = (s, samples) => {
        const depth = Math.round(ugMean(samples));
        if (depth < s) return;
        const g = expectedGeodes({ start: s, floors: depth });
        startMap.set(s, { start: s, depth, legend: g[3] || 0, supreme: g[4] || 0 });
      };
      addOpt(firstStart, x.at.slice(0, P.nums));
      for (const c of tried) addOpt(c.start, c.at);
      addOpt(best.start, at);
      const startOptions = [...startMap.values()].sort((a, b) => a.start - b.start);
      return { mons, start: best.start, nums, at, floors: Math.round(ugMean(at)), value: ugValue(gain(best.start, at), legendPri), startOptions };
    };
    const first = await pick(new Set()), second = first && await pick(new Set(first.ps.map((p) => p.mon.uid)));
    const teams = [];
    for (const x of [first, second].filter(Boolean)) teams.push(await team(x));
    teams.sort((a, b) => b.value - a.value);
    return { teams, pick, team };
  }
  const ugAllowedTheme = (theme, excludeDeep) => !excludeDeep || (theme !== 'ancient' && theme !== 'dark');
  const ugMatches = (result, scope) => result?.scope.excludeDeep === scope.excludeDeep && result.scope.start150 === scope.start150 && !!result.scope.fastMode === !!scope.fastMode && (result.scope.legendPriority !== false) === (scope.legendPriority !== false);
  let ugXrayCache = { key: '', data: null };
  function ugXrayLoot(runN, start, maxFloor, lootPool) {
    const G = NS.Game, U = UGC(), L = U.LOOT;
    const items = lootPool.items;
    const plates = [...lootPool.plates];
    const bonus = (Number(U.START_BONUS?.[start]) || 1) * (Number(U.LOOT_MULT) || 1);
    const megaOpen = ugMegaOpen();
    const guardEvery = Number(U.GUARD_EVERY) || 10;
    const wallRolls = Number(L.WALL_ROLLS) || 0;
    const guardRolls = Number(L.GUARD_ROLLS) || 0;
    const bandOf = (f) => NS.Underground.bandOf(f);
    const supremeFloors = [];
    const legendFloors = [];
    let rare = 0, uncommon = 0, rareCandy = 0;
    for (let fl = 1; fl <= maxFloor; fl++) {
      if (fl < start) continue;
      let seq = 0;
      const rng = () => G.fixedRoll('under', `${runN}:${fl}`, seq++);
      const pickW = (list, wFn) => {
        let r = rng() * list.reduce((s, x) => s + wFn(x), 0);
        for (const x of list) if ((r -= wFn(x)) < 0) return x;
        return list[list.length - 1];
      };
      const band = bandOf(fl);
      rng(); // fight money
      const doRolls = (isGuard, count) => {
        for (let i = 0; i < count; i++) {
          for (let rep = 0; rep < (rng() < bonus - 1 ? 2 : 1); rep++) {
            const avail = items.filter((x) => x.w[band] > 0 && (!isGuard || x.guard) && (x.tier !== 4 || megaOpen));
            if (!avail.length) continue;
            const picked = pickW(avail, (x) => x.w[band]);
            if (picked.kind === 'item' || picked.kind === 'fossil') {
              rng();
              if (picked.kind === 'item' && picked.id === 'rare-candy') rareCandy++;
            } else if (picked.kind === 'geode') {
              if (picked.tier === 4 && megaOpen) supremeFloors.push(fl);
              else if (picked.tier === 3) legendFloors.push(fl);
              else if (picked.tier === 2) rare++;
              else if (picked.tier === 1) uncommon++;
            } else if (picked.kind === 'plate') {
              if (!plates.length) continue;
              const pType = pickW(plates, () => 1);
              plates.splice(plates.indexOf(pType), 1);
              const geoAvail = avail.filter((x) => x.kind === 'geode');
              if (geoAvail.length) pickW(geoAvail, (x) => x.w[band]);
            }
          }
        }
      };
      doRolls(false, wallRolls);
      if (guardEvery && fl % guardEvery === 0) {
        rng(); // guard shards
        doRolls(true, guardRolls);
      }
    }
    return { supremeFloors, legendFloors, rare, uncommon, rareCandy };
  }
  function ugXray10(st, wantDepth) {
    const baseRunN = Number.isInteger(st.U?.n) && st.U.n >= 0 ? st.U.n : 0;
    const starts = ugStarts(st);
    const validDepths = [200, 250, 300, 350, 400];
    const scanDepth = validDepths.includes(Number(wantDepth)) ? Number(wantDepth) : 400;
    const megaOpen = ugMegaOpen() ? 1 : 0;
    const cacheKey = `${trainerKey()}|${baseRunN}|${scanDepth}|${starts.join(',')}|${megaOpen}|${st.left}`;
    if (ugXrayCache.key === cacheKey && ugXrayCache.data) return ugXrayCache.data;
    const lootPool = ugLootPool();
    const trips = [];
    for (let offset = 0; offset < 10; offset++) {
      const runN = baseRunN + offset;
      const byStart = [];
      let bestOpt = null, bestScore = -1;
      for (const s of starts) {
        const res = ugXrayLoot(runN, s, scanDepth, lootPool);
        const opt = {
          start: s,
          supreme: res.supremeFloors.length,
          supremeFloors: res.supremeFloors,
          legend: res.legendFloors.length,
          rare: res.rare,
          uncommon: res.uncommon,
          rareCandy: res.rareCandy,
        };
        byStart.push(opt);
        const sc = opt.supreme * 1e6 + opt.legend * 1e3 + s;
        if (sc > bestScore) { bestScore = sc; bestOpt = opt; }
      }
      trips.push({
        offset,
        runN,
        isToday: offset < st.left,
        bestStart: bestOpt?.start ?? starts[0],
        supreme: bestOpt?.supreme || 0,
        supremeFloors: bestOpt?.supremeFloors || [],
        legend: bestOpt?.legend || 0,
        rare: bestOpt?.rare || 0,
        uncommon: bestOpt?.uncommon || 0,
        rareCandy: bestOpt?.rareCandy || 0,
        byStart,
      });
    }
    const data = { baseRunN, scanDepth, trips };
    ugXrayCache = { key: cacheKey, data };
    return data;
  }
  async function ugSimExact(team, themeKey, start, runN, job) {
    const key = `${team.map((m) => `${m.uid}:${m.id}:${m.level}:${m.rank || 0}`).sort().join(',')}|${themeKey}|${start}|${runN}`;
    const memo = (job.exactMemo ||= new Map());
    if (memo.has(key)) return memo.get(key);
    const inflight = (job.exactInflight ||= new Map());
    if (inflight.has(key)) return inflight.get(key);
    const run = (async () => {
      if (job.stop) throw new Error('stopped');
      const at = Date.now();
      let result = null;
      if (job.useSandbox) {
        const res = await ugSbCall('pc-ch:m', { uids: team.map((m) => m.uid), themeKey, start, seed: runN, withLoot: true }, 20000);
        if (res?.ok && Number.isFinite(res.floors)) {
          const depth = Math.max(0, Math.floor(res.floors));
          result = { start, depth, passed: depth >= start, supreme: Math.max(0, Math.floor(+res.supreme || 0)), legend: Math.max(0, Math.floor(+res.legend || 0)) };
          job.sbErrors = 0;
        } else if (++job.sbErrors >= 3) {
          job.useSandbox = false;
          job.workers = 0;
        }
      }
      if (!result) {
        await ugBreathe();
        if (job.stop) throw new Error('stopped');
        let sim = null;
        try { sim = await NS.Underground.simulate(team, NS.Underground.themeOf(themeKey), start, runN); } catch {}
        const depth = Math.max(0, Math.floor(Number(sim?.floors) || 0));
        const tally = ugTally(Array.isArray(sim?.loot) ? sim.loot : [], depth);
        const G = NS.Game, U = G.S?.under || {};
        const g = [...tally.geodes];
        for (const p of tally.plates) if (U.plates?.[p.type] || (NS.FORMS?.plateForm && G.owns?.(NS.FORMS.plateForm(p.type)))) g[p.t]++;
        if (!ugMegaOpen()) g[4] = 0;
        result = { start, depth, passed: depth >= start, supreme: Math.max(0, Math.floor(Number(g[4]) || 0)), legend: Math.max(0, Math.floor(Number(g[3]) || 0)) };
      }
      job.last = Date.now() - at;
      job.done++;
      memo.set(key, result);
      return result;
    })();
    inflight.set(key, run);
    try { return await run; } finally { inflight.delete(key); }
  }
  async function ugPlanLocal(st, job) {
    const { scope } = job;
    const excludedSet = new Set(Array.isArray(scope.excludedUids) ? scope.excludedUids.map(String) : []);
    const pool = ugPool(st).filter((p) => !excludedSet.has(String(p.mon.uid)));
    const starts = ugStarts(st);
    const outEnd = (b) => (b.slot && !b.prog?.done ? +b.slot.end || 0 : 0);
    const maxToday = Math.min(st.left, 10);
    const deepMode = ['auto', 'allow', 'exclude'].includes(scope.deepMode) ? scope.deepMode : 'exclude';
    const isDeepTheme = (k) => k === 'ancient' || k === 'dark';
    let visibleBays = ugBays(st)
      .filter((b) => b.next && (deepMode !== 'exclude' || !isDeepTheme(b.next)))
      .sort((a, b) => outEnd(a) - outEnd(b) || a.bay - b.bay)
      .slice(0, maxToday);
    const out = { day: st.day, ids: st.slots.map(ugSlotId).filter(Boolean), pool: pool.length, rows: [], plan: null, scope };
    if (pool.length < 3 || !visibleBays.length) return out;

    const allowedThemes = st.C.THEMES.map((x) => x.key).filter((k) => deepMode !== 'exclude' || !isDeepTheme(k));
    const baseRunN = Number.isInteger(st.U?.n) && st.U.n >= 0 ? st.U.n : 0;
    const xray = ugXray10(st, scope.scanDepth);

    // 透视剪枝：仅搜索能拿满至尊（或传说最多）的起步层，定队后再补齐全部 6 个起步层展示
    const searchStartsOf = (stepIdx) => {
      const trip = xray.trips[stepIdx];
      if (!trip?.byStart?.length) return starts;
      const maxSup = Math.max(0, ...trip.byStart.map((o) => o.supreme));
      let picked;
      if (maxSup > 0) {
        picked = trip.byStart.filter((o) => o.supreme === maxSup).map((o) => o.start);
      } else {
        picked = [...trip.byStart].sort((a, b) => b.legend - a.legend || b.start - a.start).slice(0, 2).map((o) => o.start);
      }
      return picked.length ? picked : starts;
    };

    // 收益最大化且「够用就好」：优先吃满至尊与传说；含至尊趟次优先高起步层（倍率高、耗时短），同等收益下再选总战力更省的队伍
    const scoreOpt = (r) => r.supreme * 1e6 + r.legend * 1e3 + r.start * 2 + r.depth * 0.1;
    const compareEntry = (a, b) => {
      const oa = a.bestOpt, ob = b.bestOpt;
      if (!oa && !ob) return 0;
      if (!oa) return 1;
      if (!ob) return -1;
      if (ob.supreme !== oa.supreme) return ob.supreme - oa.supreme;
      if (ob.legend !== oa.legend) return ob.legend - oa.legend;
      if (oa.supreme > 0 && ob.start !== oa.start) return ob.start - oa.start;
      if (Math.abs(a.powerSum - b.powerSum) > 1e-6) return a.powerSum - b.powerSum;
      return ob.depth - oa.depth;
    };

    const keyOf = (ps) => ps.map((p) => p.mon.uid).sort().join('|');
    const sum = (f) => (ps) => ps.reduce((s, p) => s + f(p), 0);
    const avgFitOf = (p) => allowedThemes.length
      ? allowedThemes.reduce((acc, th) => acc + (Number(p.fit?.[th]) || 1), 0) / allowedThemes.length
      : 1;

    const buildSeedTeams = (freeList, th, cfg, isFuture) => {
      // 未来虚拟趟次因为真实主题未抽，按「泛用平均克制 × 战力」选候选；当前可见栏位按真实主题克制选候选
      const scoreMon = isFuture ? ((p) => p.power * avgFitOf(p)) : ((p) => p.power * p.fit[th]);
      const powerMon = (p) => p.power;
      const top = (list, f) => [...list].sort((a, b) => f(b) - f(a)).slice(0, cfg.cands);
      const floor = UG_FLOOR * Math.max(0, ...freeList.map(powerMon));
      const cands = ugField([...new Set([...top(freeList, powerMon), ...top(freeList.filter((p) => p.power >= floor), scoreMon)])]);
      if (cands.length < 3) return { swapOrder: [], seedTeams: [] };
      const swapByFit = [...cands].sort((a, b) => scoreMon(b) - scoreMon(a));
      const swapByPower = [...cands].sort((a, b) => powerMon(b) - powerMon(a));
      const swapByLow = [...cands].sort((a, b) => powerMon(a) - powerMon(b));
      const swapOrder = [...new Set(swapByFit.flatMap((p, i) => [p, swapByPower[i], swapByLow[i]]))].filter(Boolean);
      const all = ugThrees(cands).filter(ugCanGo);
      const byScore = [...all].sort((a, b) => sum(scoreMon)(b) - sum(scoreMon)(a));
      const byPower = [...all].sort((a, b) => sum(powerMon)(b) - sum(powerMon)(a));
      const midStart = Math.floor(byScore.length * 0.35);
      const seedTeams = [];
      const seenKeys = new Set();
      for (let i = 0; seedTeams.length < cfg.seeds && i < all.length; i++) {
        for (const ps of [byScore[i], byPower[i], byScore[midStart + i]]) {
          if (!ps || seedTeams.length >= cfg.seeds) continue;
          const k = keyOf(ps);
          if (!seenKeys.has(k)) { seenKeys.add(k); seedTeams.push(ps); }
        }
      }
      return { swapOrder, seedTeams };
    };

    // 高效精准参数：结合透视剪枝 + 多核并发，单栏仅需极少场次即可达到无损精度
    const LVis = { cands: 12, seeds: 16, rounds: 2, swaps: 8 };
    const LFut = { cands: 10, seeds: 8, rounds: 1, swaps: 5 };
    job.exactMemo = new Map();
    await ugPrepareSandbox(job);

    // 0-A. 远古/幽暗「自动判断」：若存在普通洞可替代，探测远古/幽暗栏位能否吃下该趟的至尊（或半数以上传说）；
    // 打不穿至尊或收益远低于普通洞时自动跳过该远古/幽暗栏位，留给普通洞吃满收益！
    const autoSkippedDeep = [];
    if (deepMode === 'auto') {
      const nonDeepCount = visibleBays.filter((b) => !isDeepTheme(b.next)).length;
      if (nonDeepCount > 0) {
        const deepChecks = [];
        for (let i = 0; i < visibleBays.length; i++) {
          const b = visibleBays[i];
          if (!isDeepTheme(b.next)) continue;
          const { seedTeams } = buildSeedTeams(pool, b.next, { cands: 10, seeds: 2 }, false);
          if (!seedTeams.length) continue;
          const t = xray.trips[i];
          const runN = baseRunN + i;
          const probeStarts = searchStartsOf(i);
          for (const ps of seedTeams) {
            const mons = [...ps].sort((a, b) => b.power - a.power).map((p) => p.mon);
            for (const s of probeStarts) deepChecks.push({ bayIdx: i, bay: b, mons, th: b.next, start: s, runN, targetSup: t?.supreme || 0, targetLeg: t?.legend || 0 });
          }
        }
        if (deepChecks.length) {
          job.total = deepChecks.length + visibleBays.length * 60;
          const resList = await ugRunPool(deepChecks, (c) => ugSimExact(c.mons, c.th, c.start, c.runN, job), job);
          const bestByBay = new Map();
          for (let i = 0; i < deepChecks.length; i++) {
            const c = deepChecks[i], r = resList[i];
            if (!r) continue;
            const prev = bestByBay.get(c.bay.bay);
            if (!prev || scoreOpt(r) > scoreOpt(prev.r)) bestByBay.set(c.bay.bay, { r, c });
          }
          const dropBays = new Set();
          for (const [bayId, { r, c }] of bestByBay.entries()) {
            if (c.targetSup > 0 && r.supreme < c.targetSup) {
              dropBays.add(bayId);
              autoSkippedDeep.push({ bay: bayId, theme: labelTheme(c.th), reason: `未能打穿本趟至尊（仅到 ${r.depth} 层）` });
            } else if (c.targetSup === 0 && c.targetLeg >= 3 && r.legend < Math.ceil(c.targetLeg * 0.5)) {
              dropBays.add(bayId);
              autoSkippedDeep.push({ bay: bayId, theme: labelTheme(c.th), reason: `收益偏低（传说 ×${r.legend}/${c.targetLeg}）` });
            }
          }
          if (dropBays.size && visibleBays.length - dropBays.size > 0) {
            visibleBays = visibleBays.filter((b) => !dropBays.has(b.bay));
          }
        }
      }
    }

    // 0-B. 多空闲栏位自动择优排序：同时有多个空闲洞时，快速探测每个空闲洞打第 1..F 趟的收益，
    // 穷举 F! 种出发顺位（F <= 4 最多 24 种），把最容易吃满至尊/传说的空闲洞自动排到最前面先出发！
    const freeCount = visibleBays.filter((b) => outEnd(b) === 0).length;
    if (freeCount >= 2) {
      const freeSlice = visibleBays.slice(0, freeCount);
      const distinctThemes = new Set(freeSlice.map((b) => b.next));
      if (distinctThemes.size >= 2) {
        const probeTasks = [];
        const probeBest = Array.from({ length: freeCount }, () => new Array(freeCount).fill(0));
        for (let bi = 0; bi < freeCount; bi++) {
          const th = freeSlice[bi].next;
          const { seedTeams } = buildSeedTeams(pool, th, { cands: 10, seeds: 1 }, false);
          if (!seedTeams.length) continue;
          const mons = [...seedTeams[0]].sort((a, b) => b.power - a.power).map((p) => p.mon);
          for (let slot = 0; slot < freeCount; slot++) {
            const runN = baseRunN + slot;
            for (const s of searchStartsOf(slot)) {
              probeTasks.push({ bi, slot, mons, th, start: s, runN });
            }
          }
        }
        if (probeTasks.length) {
          job.total = probeTasks.length + visibleBays.length * 60;
          const probeRes = await ugRunPool(probeTasks, (t) => ugSimExact(t.mons, t.th, t.start, t.runN, job), job);
          for (let i = 0; i < probeTasks.length; i++) {
            const t = probeTasks[i], r = probeRes[i];
            if (!r) continue;
            const sc = scoreOpt(r);
            if (sc > probeBest[t.bi][t.slot]) probeBest[t.bi][t.slot] = sc;
          }
          let bestPerm = null, bestTotal = -1;
          const usedIdx = new Array(freeCount).fill(false);
          const curPerm = [];
          const dfsPerm = (slot, acc) => {
            if (slot === freeCount) {
              if (acc > bestTotal) { bestTotal = acc; bestPerm = [...curPerm]; }
              return;
            }
            for (let bi = 0; bi < freeCount; bi++) {
              if (usedIdx[bi]) continue;
              usedIdx[bi] = true;
              curPerm.push(bi);
              dfsPerm(slot + 1, acc + probeBest[bi][slot]);
              curPerm.pop();
              usedIdx[bi] = false;
            }
          };
          dfsPerm(0, 0);
          if (bestPerm) {
            for (let slot = 0; slot < freeCount; slot++) visibleBays[slot] = freeSlice[bestPerm[slot]];
          }
        }
      }
    }

    // 1. 构建「全日趟次表」：已择优排序的可见栏位 + 今日剩余的未来虚拟趟次（仅对含至尊的未来趟次做实体强队预留）
    const visThemes = new Set(visibleBays.map((b) => b.next));
    const futureThemePool = [...allowedThemes.filter((k) => !visThemes.has(k)), ...allowedThemes];
    const dayTrips = [];
    for (let i = 0; i < visibleBays.length; i++) {
      const t = xray.trips[i];
      dayTrips.push({
        stepIdx: i,
        bay: visibleBays[i].bay,
        th: visibleBays[i].next,
        runN: baseRunN + i,
        future: false,
        maxSup: t?.supreme || 0,
        maxSupFloor: t?.supremeFloors?.length ? Math.max(...t.supremeFloors) : 0,
        maxLeg: t?.legend || 0,
      });
    }
    for (let i = visibleBays.length; i < maxToday; i++) {
      const t = xray.trips[i];
      if (!t || !(t.supreme > 0)) continue; // 未来无至尊趟次无需预留王牌
      const th = futureThemePool.length ? futureThemePool[(i - visibleBays.length) % futureThemePool.length] : allowedThemes[0];
      if (!th) continue;
      dayTrips.push({
        stepIdx: i,
        bay: null,
        th,
        runN: baseRunN + i,
        future: true,
        maxSup: t.supreme,
        maxSupFloor: t.supremeFloors?.length ? Math.max(...t.supremeFloors) : 0,
        maxLeg: t.legend || 0,
      });
    }

    const estVis = (LVis.seeds + LVis.rounds * 3 * LVis.swaps) * 2 + starts.length;
    const estFut = (LFut.seeds + LFut.rounds * 3 * LFut.swaps) * 2;
    job.total = job.done + dayTrips.reduce((acc, tr) => acc + (tr.future ? estFut : estVis), 0) + dayTrips.length * 4;

    // 2. 分层优先级排序：
    //    Tier 0: 当前可见的含至尊栏位（马上要出发的至尊洞绝不被未知主题的未来虚拟趟次抢走主力）
    //    Tier 1: 未来虚拟含至尊趟次（用剩余主力为后续至尊趟次做预留）
    //    Tier 2: 当前可见的无至尊栏位（用剩余二队/三队打，不浪费主力）
    const allocTier = (tr) => (!tr.future && tr.maxSup > 0 ? 0 : tr.future ? 1 : 2);
    const allocOrder = [...dayTrips].sort((a, b) =>
      (allocTier(a) - allocTier(b))
      || (b.maxSup - a.maxSup)
      || (b.maxSupFloor - a.maxSupFloor)
      || (b.maxLeg - a.maxLeg)
      || (a.stepIdx - b.stepIdx)
    );

    const taken = new Set();
    const assigned = new Map(); // trip -> { ps, mons, powerSum, startOptions, bestOpt, bestScore, searchStarts }

    for (const trip of allocOrder) {
      if (job.stop) throw new Error('stopped');
      const free = pool.filter((p) => !taken.has(p.mon.uid));
      if (free.length < 3) continue;
      const cfg = trip.future ? LFut : LVis;
      const searchStarts = searchStartsOf(trip.stepIdx);
      const { swapOrder, seedTeams } = buildSeedTeams(free, trip.th, cfg, trip.future);
      if (!seedTeams.length) continue;

      const evaluated = new Map();
      const evalTeams = async (teamList) => {
        const fresh = [];
        for (const ps of teamList) {
          const k = keyOf(ps);
          if (!evaluated.has(k)) {
            const entry = {
              key: k,
              ps,
              mons: [...ps].sort((a, b) => b.power - a.power).map((p) => p.mon),
              powerSum: ps.reduce((s, p) => s + p.power, 0),
              startOptions: [],
              bestOpt: null,
              bestScore: -1,
            };
            evaluated.set(k, entry);
            fresh.push(entry);
          }
        }
        if (fresh.length) {
          const tasks = [];
          for (const entry of fresh) for (const s of searchStarts) tasks.push({ entry, start: s });
          const results = await ugRunPool(tasks, ({ entry, start }) => ugSimExact(entry.mons, trip.th, start, trip.runN, job), job);
          for (let i = 0; i < tasks.length; i++) tasks[i].entry.startOptions.push(results[i]);
          for (const entry of fresh) {
            entry.startOptions.sort((a, b) => a.start - b.start);
            let bestOpt = entry.startOptions[0], bestScore = -1;
            for (const opt of entry.startOptions) {
              const sc = scoreOpt(opt);
              if (sc > bestScore) { bestScore = sc; bestOpt = opt; }
            }
            entry.bestOpt = bestOpt;
            entry.bestScore = bestScore;
          }
        }
        return teamList.map((ps) => evaluated.get(keyOf(ps))).filter(Boolean);
      };

      const initRes = await evalTeams(seedTeams);
      initRes.sort(compareEntry);
      let cur = initRes[0] || null;

      for (let r = 0; cur && r < cfg.rounds; r++) {
        const neighbors = [];
        const nSeen = new Set([cur.key]);
        for (let slot = 0; slot < 3; slot++) {
          let tried = 0;
          for (const p of swapOrder) {
            if (cur.ps.includes(p)) continue;
            const ps = cur.ps.map((q, j) => (j === slot ? p : q));
            if (!ugCanGo(ps)) continue;
            const k = keyOf(ps);
            if (nSeen.has(k)) continue;
            nSeen.add(k);
            neighbors.push(ps);
            if (++tried >= cfg.swaps) break;
          }
        }
        if (!neighbors.length) break;
        const nRes = await evalTeams(neighbors);
        nRes.sort(compareEntry);
        const won = nRes[0];
        if (!won || compareEntry(won, cur) >= 0) break;
        cur = won;
      }

      if (cur && cur.bestOpt) {
        for (const m of cur.mons) taken.add(m.uid);
        assigned.set(trip, { ...cur, searchStarts });
      }
    }

    // 3. 全日重排（DayPass 精英对调优化）：把所有「可见栏位 ↔ 其他可见/未来预留强队」两两对调，
    // 在单次并发批次里核验对调后全天总至尊/传说收益是否更高，若更优则直接互换！
    const assignedTrips = dayTrips.filter((tr) => assigned.has(tr));
    if (assignedTrips.length >= 2) {
      const swapPairs = [];
      const swapTasks = [];
      for (let i = 0; i < assignedTrips.length; i++) {
        for (let j = i + 1; j < assignedTrips.length; j++) {
          const A = assignedTrips[i], B = assignedTrips[j];
          if (A.future && B.future) continue;
          const teamA = assigned.get(A), teamB = assigned.get(B);
          const pair = { A, B, optsAWithB: [], optsBWithA: [] };
          swapPairs.push(pair);
          for (const s of teamA.searchStarts) swapTasks.push({ pair, side: 'A', mons: teamB.mons, th: A.th, start: s, runN: A.runN });
          for (const s of teamB.searchStarts) swapTasks.push({ pair, side: 'B', mons: teamA.mons, th: B.th, start: s, runN: B.runN });
        }
      }
      if (swapTasks.length) {
        job.total = Math.max(job.total, job.done + swapTasks.length + visibleBays.length * starts.length);
        const swapRes = await ugRunPool(swapTasks, (t) => ugSimExact(t.mons, t.th, t.start, t.runN, job), job);
        for (let i = 0; i < swapTasks.length; i++) {
          const t = swapTasks[i];
          if (t.side === 'A') t.pair.optsAWithB.push(swapRes[i]);
          else t.pair.optsBWithA.push(swapRes[i]);
        }
        const bestOf = (opts) => opts.reduce((best, o) => (!best || scoreOpt(o) > scoreOpt(best) ? o : best), null);
        // 贪心采纳带来最高全日总收益提升的互换
        let bestGain = 0, winPair = null, winBestA = null, winBestB = null;
        for (const p of swapPairs) {
          const curA = assigned.get(p.A), curB = assigned.get(p.B);
          const newBestA = bestOf(p.optsAWithB), newBestB = bestOf(p.optsBWithA);
          if (!newBestA || !newBestB) continue;
          const beforeSum = curA.bestOpt.supreme * 1e6 + curA.bestOpt.legend * 1e3 + curB.bestOpt.supreme * 1e6 + curB.bestOpt.legend * 1e3;
          const afterSum = newBestA.supreme * 1e6 + newBestA.legend * 1e3 + newBestB.supreme * 1e6 + newBestB.legend * 1e3;
          const gain = afterSum - beforeSum;
          if (gain > bestGain) { bestGain = gain; winPair = p; winBestA = newBestA; winBestB = newBestB; }
        }
        if (winPair) {
          const oldA = assigned.get(winPair.A), oldB = assigned.get(winPair.B);
          assigned.set(winPair.A, {
            ...oldB,
            startOptions: winPair.optsAWithB.sort((a, b) => a.start - b.start),
            bestOpt: winBestA,
            bestScore: scoreOpt(winBestA),
            searchStarts: oldA.searchStarts,
          });
          assigned.set(winPair.B, {
            ...oldA,
            startOptions: winPair.optsBWithA.sort((a, b) => a.start - b.start),
            bestOpt: winBestB,
            bestScore: scoreOpt(winBestB),
            searchStarts: oldB.searchStarts,
          });
        }
      }
    }

    // 4. 为所有可见栏位补齐全部 6 个起步层的精确模拟结果，并按原始出发顺位输出（与顺序锁严格一致）
    const fillTasks = [];
    const visTrips = dayTrips.filter((tr) => !tr.future && assigned.has(tr));
    for (const tr of visTrips) {
      const cur = assigned.get(tr);
      const missing = starts.filter((s) => !cur.startOptions.some((o) => o.start === s));
      for (const s of missing) fillTasks.push({ tr, cur, start: s });
    }
    if (fillTasks.length) {
      job.total = Math.max(job.total, job.done + fillTasks.length);
      const extra = await ugRunPool(fillTasks, ({ tr, cur, start }) => ugSimExact(cur.mons, tr.th, start, tr.runN, job), job);
      for (let i = 0; i < fillTasks.length; i++) fillTasks[i].cur.startOptions.push(extra[i]);
      for (const tr of visTrips) {
        const cur = assigned.get(tr);
        cur.startOptions.sort((a, b) => a.start - b.start);
        let bestOpt = cur.startOptions[0], bestScore = -1;
        for (const opt of cur.startOptions) {
          const sc = scoreOpt(opt);
          if (sc > bestScore) { bestScore = sc; bestOpt = opt; }
        }
        cur.bestOpt = bestOpt;
        cur.bestScore = bestScore;
      }
    }

    const steps = visTrips.map((tr) => {
      const cur = assigned.get(tr);
      return {
        bay: tr.bay,
        th: tr.th,
        k: 0,
        mons: cur.mons,
        start: cur.bestOpt.start,
        floors: cur.bestOpt.depth,
        at: [cur.bestOpt.depth],
        startOptions: cur.startOptions,
      };
    });

    const reservedTrips = dayTrips
      .filter((tr) => tr.future && assigned.has(tr))
      .sort((a, b) => a.stepIdx - b.stepIdx)
      .map((tr) => {
        const cur = assigned.get(tr);
        return {
          tripNum: tr.stepIdx + 1,
          mons: safeTeam(cur.mons),
          supreme: cur.bestOpt?.supreme || 0,
          legend: cur.bestOpt?.legend || 0,
        };
      });

    out.plan = {
      steps,
      autoSkippedDeep,
      reserveInfo: reservedTrips.length
        ? {
            futureTrips: reservedTrips.map((r) => r.tripNum),
            reservedCount: reservedTrips.reduce((acc, r) => acc + r.mons.length, 0),
            mons: reservedTrips.flatMap((r) => r.mons),
            trips: reservedTrips,
          }
        : null,
    };
    return out;
  }
  async function ugFindTeams(st, job, show = () => {}) {
    if (job.mode === 'plan') return ugPlanLocal(st, job);
    const planning = job.mode === 'plan';
    const {scope}=job;
    const P = ugPresetOf(scope.fastMode);
    job.preset = P;
    const bays = planning ? ugBays(st).filter(b => b.next && ugAllowedTheme(b.next, scope.excludeDeep)) : [];
    const themes = st.C.THEMES.map(x => x.key).filter(key => ugAllowedTheme(key, scope.excludeDeep)
      && (!planning || bays.some(b => b.next === key)));
    const pool = ugPool(st), starts = scope.start150 ? [UG_FIXED_START] : ugStarts(st);
    const out = { day: st.day, ids: st.slots.map(ugSlotId).filter(Boolean), pool: pool.length, rows: [], plan: null, scope };
    if (pool.length < 3) return out;
    const one = ugOne(starts, P), per = 2 * one, seeds = ugSeeds(st.day, P.sure);
    job.total = themes.length * per + bays.length * one;
    job.memo = ugMemoOf(st.day);
    await ugPrepareSandbox(job);
    const searches = new Map();
    for (const th of themes) {
      const from = job.done, { teams, pick, team } = await ugTunnel(th, pool, starts, seeds, job);
      out.rows.push({ th, teams });
      job.done = Math.max(job.done, from + per);
      if (planning) searches.set(th, { pick, team });
      else show(out);
    }
    if (planning) out.plan = await ugPlanBays(st, out.rows, searches, starts, job);
    return out;
  }
  // ---- What to send: a team for each bay's known tunnel ----
  // No expedition is known before it leaves (the server draws its seed then), so no run is worth more than another and
  // no bay waits: each bay free now sends now, each bay out sends once back, and the runs after go as bays come back,
  // to tunnels drawn as they leave. Each bay whose next tunnel is known sends that tunnel's first or second team, from
  // its start floor, or (free now, so it goes either way) the best three the others leave. A run the plan leaves still
  // goes later today from a bay come back with a team like most, so a team counts for what it brings on average beyond
  // what most of these teams bring (ugValue). The plan is the choice counting the most in all (of two alike, the one
  // bringing more) with no Pokémon going twice, every free bay going and at most UG_HOLD bays, and no more than the
  // runs left today.
  const UG_HOLD = 6;
  async function ugPlanBays(st, rows, searches, starts, job) {
    const K = Math.min(st.left, UG_HOLD), teamsOf = (th) => rows.find((r) => r.th === th)?.teams || [];
    const out = (b) => (b.slot && !b.prog?.done ? +b.slot.end || 0 : 0);
    const bays = ugBays(st).filter(b => searches.has(b.next)).sort((a, b) => out(a) - out(b) || a.bay - b.bay)
      .map((b) => ({ bay: b.bay, th: b.next, free: !out(b), teams: teamsOf(b.next) }));
    if (!K || !bays.length) return null;
    // What a team like most of these brings: the lower middle of what they bring
    const vs = bays.flatMap((b) => b.teams.map((t) => t.value)).sort((a, b) => a - b), usual = vs.length ? vs[(vs.length - 1) >> 1] : 0;
    const taken = new Set(), picks = [];
    let best = null;
    const keep = (score, sum) => { if (!best || score > best.score + 0.5 || (score > best.score - 0.5 && sum > best.sum)) best = { score, sum, picks: [...picks] }; };
    // In turn: the bays free now (each goes), then the bays out (each may wait)
    const walk = (i, score, sum) => {
      if (i === bays.length) return keep(score, sum);
      const b = bays[i], full = picks.length >= K;
      if (!b.free || full) walk(i + 1, score, sum);
      if (full) return;
      if (b.free) { picks.push({ i, k: null, value: 0 }); walk(i + 1, score, sum); picks.pop(); }
      for (const [k, team] of b.teams.entries()) {
        const uids = team.mons.map((m) => m.uid);
        if (uids.some((u) => taken.has(u))) continue;
        uids.forEach((u) => taken.add(u)); picks.push({ i, k, value: team.value, start: team.start, floors: team.floors, at: team.at, startOptions: team.startOptions || [] });
        walk(i + 1, score + team.value - usual, sum + team.value);
        picks.pop(); uids.forEach((u) => taken.delete(u));
      }
    };
    walk(0, 0, 0);
    // Then each pick but a tunnel's first team (which stays: it is the deepest three of all, and no other pick takes its
    // Pokémon) sends the three going deepest in its tunnel of the Pokémon the other picks leave, from the start floor
    // bringing the most, when they bring more than the team picked (a free bay picked with none, always). They choose in
    // turn. Compare the bay order and its reverse to give both ends first choice, then keep the better plan.
    // The same tunnel and set of unavailable Pokémon are searched only once.
    const chosen = best?.picks || [], one = ugOne(starts, job.preset), redo = chosen.filter((x) => x.k !== 0);
    const key = (ms) => ms.map((m) => m.uid).sort().join('|'), found = new Map();
    const find = (th, taken) => {
      const id = `${th}|${[...taken].sort().join(',')}`;
      if (!found.has(id)) found.set(id, (async () => { const s = searches.get(th), got = await s?.pick(taken); return got ? s.team(got) : null; })());
      return found.get(id);
    };
    const turns = job.preset.twoWayRedo && redo.length > 1 ? [redo, [...redo].reverse()] : redo.length ? [redo] : [];
    let sent = null;
    for (const [n, turn] of turns.entries()) {
      const alt = new Map(chosen.map((x) => [x, { ...x }]));
      const uidsOf = (x) => { const y = alt.get(x); return (y.k == null ? y.rest || [] : bays[y.i].teams[y.k].mons).map((m) => m.uid); };
      for (const [j, x] of turn.entries()) {
        job.total = job.done + ((turns.length - n) * turn.length - j) * one;
        const y = alt.get(x), b = bays[x.i], top = await find(b.th, new Set(chosen.filter((z) => z !== x).flatMap(uidsOf)));
        if (!top || (y.k != null && y.value >= top.value)) continue;
        // Those three may be a team of its tunnel after all, named so
        const k = b.teams.findIndex((t) => key(t.mons) === key(top.mons));
        Object.assign(y, { value: top.value, start: top.start, floors: top.floors, at: top.at, startOptions: top.startOptions || [] }, k >= 0 ? { k, rest: null } : { k: null, rest: top.mons });
      }
      const sum = redo.reduce((s, x) => s + alt.get(x).value, 0);
      if (!sent || sum > sent.sum) sent = { sum, alt };
    }
    if (sent) for (const x of chosen) Object.assign(x, sent.alt.get(x));
    // Free bays first, then those out in the order they come back
    const baseRunN = Number.isInteger(st.U?.n) && st.U.n >= 0 ? st.U.n : 0;
    const allUnlockedStarts = ugStarts(st);
    const steps = chosen.map((x) => {
      const b = bays[x.i];
      const mons = x.k == null ? x.rest || null : b.teams[x.k].mons;
      const startOptions = x.startOptions || (x.k != null ? b.teams[x.k]?.startOptions || [] : []);
      return { bay: b.bay, th: b.th, k: x.k, mons, start: x.start || starts[0], floors: x.floors || 0, at: x.at || [], startOptions };
    });
    if (!job.scope.start150 && steps.length) {
      const tasks = [];
      for (const [stepIdx, step] of steps.entries()) {
        if (!step.mons || step.mons.length !== 3) continue;
        const runN = String(baseRunN + stepIdx);
        for (const s of allUnlockedStarts) tasks.push({ step, start: s, runN });
      }
      const simOneLocal = async ({ step, start: s, runN }) => {
        if (job.useSandbox) {
          const res = await ugSbCall('pc-ch:m', { uids: step.mons.map((m) => m.uid), themeKey: step.th, start: s, seed: runN, withLoot: true }, 20000);
          if (res?.ok && Number.isFinite(res.floors)) {
            const depth = Math.max(0, Math.floor(res.floors));
            return { start: s, depth, passed: depth >= s, supreme: Math.max(0, Math.floor(+res.supreme || 0)), legend: Math.max(0, Math.floor(+res.legend || 0)) };
          }
        }
        if (typeof NS.Underground?.simulate === 'function') {
          try {
            const sim = await NS.Underground.simulate(step.mons, ugTheme(step.th), s, runN);
            const depth = Math.max(0, Math.floor(Number(sim?.floors) || 0));
            const tally = ugTally(sim?.loot || [], depth);
            return { start: s, depth, passed: depth >= s, supreme: Math.max(0, Math.floor(Number(tally.geodes?.[4]) || 0)), legend: Math.max(0, Math.floor(Number(tally.geodes?.[3]) || 0)) };
          } catch {}
        }
        return null;
      };
      const results = await ugRunPool(tasks, simOneLocal, job);
      const byStep = new Map();
      for (let i = 0; i < tasks.length; i++) {
        const r = results[i];
        if (!r) continue;
        const list = byStep.get(tasks[i].step) || [];
        list.push(r);
        byStep.set(tasks[i].step, list);
      }
      for (const [step, list] of byStep.entries()) {
        list.sort((a, b) => a.start - b.start);
        step.startOptions = list;
      }
    }
    return { steps };
  }
  // The plan's bays still to send, at most as many as the runs left today. A bay leaves the plan once it has gone since
  // the plan was worked out (it holds an expedition it did not hold then, or its next tunnel is not the one planned);
  // since says an expedition has left since, and so a bay has drawn a tunnel the plan does not know.
  function ugLive(st, best = ugResults.plan) {
    const out = { steps: [], by: new Map(), more: 0, since: false }, plan = best?.plan;
    if (!plan || best.day !== st.day) return out;
    const had = new Set(best.ids || []), next = new Map(ugBays(st).map((b) => [b.bay, b.next]));
    out.since = st.slots.some((s) => !had.has(ugSlotId(s)));
    const gone = (x) => next.get(x.bay) !== x.th || st.slots.some((s) => s.bay === x.bay && !had.has(ugSlotId(s)));
    for (const x of plan.steps) {
      if (out.steps.length >= st.left || gone(x)) continue;
      out.steps.push(x);
      out.by.set(x.bay, x);
    }
    out.more = Math.max(0, st.left - out.steps.length);
    return out;
  }
  // The plan's bays still to send, by bay
  // Whether a bay's three can still go together: in the PC, not gone today or on a Candy Factory run, allowed in
  // Sinnoh, kept apart by nothing (any three the plan leaves always can)
  function ugStepOk(st, x) {
    if (!x.mons) return true;
    const G = NS.Game, candy = ugCandy(), mons = x.mons.map((m) => G.getMon(m.uid));
    const allowed = (m) => { try { return G.can(m, 'region', 'sinnoh') == null; } catch { return false; } };
    return !mons.some((m) => !m || st.used[m.uid] || candy.has(m.uid) || !allowed(m)) && ugCanGo(mons.map((mon) => ({ mon })));
  }
  // The plan's bays that send now: each free now (or back) whose three can still go, whatever the others do
  const ugGoNow = (st, bays, live) => live.steps.filter((x) => { const b = bays.find((y) => y.bay === x.bay); return !!b && !(b.slot && !b.prog?.done) && ugStepOk(st, x); });
  // ---- Apply: a bay's planned team put in it, as the Underground screen's team picker does; never sent ----
  // A bay's team lives in the save (S.eventTeams['under:<bay>']), a Pokémon in one bay's team at most. Only Apply goes
  // through Game.eventTeam, which makes the team in the save when missing; anything shown reads S.eventTeams. Its start
  // floor lives in that screen, which reads pc-ug-from as the game loads and keeps it in hand: so it is picked through
  // the screen's own start-floor picker, at once while the screen is on the page, else once it is (ugFromSync).
  const ugTeamKey = (bay) => `under:${bay}`;
  // A bay's team as the save holds it, read only
  const ugTeamOf = (bay) => { const team = NS.Game.S.eventTeams?.[ugTeamKey(bay)]; return Array.isArray(team) ? team : []; };
  // The start floor the game sends a bay from: the screen's pick for it, as saved, while still open to you
  function ugFromOf(st, bay) {
    let from = 1;
    try { from = +JSON.parse(localStorage.getItem('pc-ug-from'))?.[bay] || 1; } catch {}
    return ugStarts(st).includes(from) ? from : 1;
  }
  // Whether a bay's team is a step's three, in any order
  function ugHolds(x) {
    const team = ugTeamOf(x.bay);
    return team.length === x.mons.length && x.mons.every((m) => team.includes(m.uid));
  }
  // Start floors Apply could not pick yet, by bay (the Underground screen was not on the page): each is picked once, as
  // the screen shows, so a floor picked there after stays
  const ugFromWant = new Map();
  // Picks a bay's start floor through the screen's own picker, which saves it and draws the screen again (a floor it
  // does not offer is left); false while the screen is not on the page
  function ugPickFrom(st, bay, start) {
    const pick = document.querySelector(`#ug-root select[data-ug-from="${bay}"]`);
    if (!pick) return false;
    if (ugFromOf(st, bay) !== start && [...pick.options].some((o) => +o.value === start)) {
      pick.value = String(start);
      pick.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  }
  // Puts a bay's planned team in it when the bay is free or back and its three can still go together
  function ugApply(bay, scope, customStart) {
    const best = ugMatches(ugResults.plan,scope) ? ugResults.plan : null;
    const G = NS.Game, st = ugState(), x = st && ugLive(st,best).by.get(bay);
    const b = x?.mons && ugBays(st).find((y) => y.bay === x.bay);
    const allowedStarts = st ? ugStarts(st) : [];
    const targetStart = Number.isInteger(customStart) && allowedStarts.includes(customStart) ? customStart : x?.start;
    if (!b || !allowedStarts.includes(targetStart) || (b.slot && !b.prog?.done) || !ugStepOk(st, x)) return false;
    x.start = targetStart;
    const uids = x.mons.map((m) => m.uid);
    for (const y of ugBays(st)) {
      const team = y.bay === x.bay ? null : G.S.eventTeams?.[ugTeamKey(y.bay)];
      if (Array.isArray(team)) for (let i = team.length - 1; i >= 0; i--) if (uids.includes(team[i])) team.splice(i, 1);
    }
    const team = G.eventTeam(ugTeamKey(x.bay));
    team.splice(0, team.length, ...uids);
    G.save();
    // Its start floor: now on the Underground screen, else once that is on the page
    ugFromWant.delete(x.bay);
    if (!ugPickFrom(st, x.bay, targetStart) && ugFromOf(st, x.bay) !== targetStart) ugFromWant.set(x.bay, targetStart);
    try { NS.App.refresh(); } catch {}
    return true;
  }
  // Each start floor Apply left to pick, as the Underground screen shows (on each look); dropped once its bay is out,
  // holds another team or is planned from another floor
  function ugFromSync() {
    if (!ugFromWant.size) return;
    const st = ugState(), live = st && ugLive(st);
    for (const [bay, start] of [...ugFromWant]) {
      const x = live?.by.get(bay), b = x?.mons && ugBays(st).find((y) => y.bay === bay);
      if (!b || (b.slot && !b.prog?.done) || x.start !== start || !ugHolds(x) || ugPickFrom(st, bay, start)) ugFromWant.delete(bay);
    }
  }
  // ---- Mining record: every expedition by the game day it left on, and each team's deepest ----
  // An expedition counts once it is over (back, or recalled), by its id, with the floors the game credits it as it is
  // collected (ugSettled). It is kept as a run under the game day it left on (Underground.dayKey: days turn at midnight
  // Paris time, as the day's expeditions do) with its Pokémon, floors, tunnel, start floor and time, the last
  // UG_LOG_RUNS of them; and its Pokémon as a team (by their uids, in any order, for this trainer) keep that team's
  // deepest floor, with the tunnel, start floor and day of that run, and how many times the team went. Collecting takes
  // it out of its bay, so it is read on each look and once more just before the game's Collect button acts. A record
  // from before runs were kept starts them from each team's deepest run.
  const UG_LOG_TEAMS = 40, UG_LOG_SEEN = 50, UG_LOG_RUNS = 300;
  // The game day of a time, '' while the game cannot tell
  const ugDayOf = (ms) => { try { const d = NS.Underground.dayKey(ms); return typeof d === 'string' ? d : ''; } catch { return ''; } };
  function ugLogOf(v) {
    const ok = !!v && typeof v === 'object' && Array.isArray(v.teams) && Array.isArray(v.seen), int = (x, min) => Number.isInteger(x) && x >= min;
    const str = (x) => (typeof x === 'string' ? x : ''), monsOk = (ms) => Array.isArray(ms) && ms.length > 0 && ms.every((m) => m && int(m.id, 1));
    const mons = (ms) => ms.slice(0, 3).map((m) => ({ id: m.id, s: m.s === true })), from = (x) => (int(x, 1) ? x : 1), at = (x) => (Number.isFinite(x) ? x : 0);
    // The geodes a run brought, by tier as UG_GEODES counts them; none kept for a run recorded before they were
    const geodes = (g) => (Array.isArray(g) && g.length === UG_GEODES.length && g.every((n) => int(n, 0)) ? [...g] : null);
    const teams = ok ? v.teams.filter((e) => e && typeof e.k === 'string' && monsOk(e.mons) && int(e.best, 0) && int(e.runs, 1)) : [];
    const out = {
      teams: teams.slice(0, UG_LOG_TEAMS).map((e) => ({ k: e.k, who: str(e.who), mons: mons(e.mons), best: e.best, runs: e.runs, th: str(e.th), from: from(e.from), at: at(e.at) })),
      seen: ok ? v.seen.filter((x) => typeof x === 'string').slice(-UG_LOG_SEEN) : [],
    };
    // A run read before the game is up may have no day yet: ugLogDays asks again
    const runs = !ok ? [] : Array.isArray(v.runs) ? v.runs.filter((r) => r && typeof r.k === 'string' && monsOk(r.mons) && int(r.floors, 0))
      : out.teams.filter((e) => e.at > 0).sort((a, b) => a.at - b.at).map((e) => ({ d: ugDayOf(e.at), who: e.who, k: e.k, mons: e.mons, floors: e.best, th: e.th, from: e.from, at: e.at }));
    out.runs = runs.slice(-UG_LOG_RUNS).map((r) => ({ d: str(r.d), who: str(r.who), k: r.k, mons: mons(r.mons), floors: r.floors, th: str(r.th), from: from(r.from), at: at(r.at), g: geodes(r.g) }));
    return out;
  }
  let ugLog = ugLogOf(store.get('ugLog', null));
  // A trainer's runs by the game day they left on, the latest day first, each day's deepest first
  function ugLogDays(who) {
    const by = new Map();
    for (const r of ugLog.runs) {
      const d = r.who === who && (r.d || ugDayOf(r.at));
      if (d) by.set(d, [...(by.get(d) || []), r]);
    }
    return [...by].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([d, runs]) => ({ d, runs: runs.sort((a, b) => b.floors - a.floors || a.at - b.at) }));
  }
  const ugSlotId = (s) => (s && (typeof s.id === 'string' || typeof s.id === 'number') ? String(s.id) : null);
  // How deep an expedition's result goes as Underground.collect checks it: its floors, within FLOORS and the floors it
  // has times for, cut at the first floor from its start one reached sooner after the one before than a wall allows
  function ugTop(s) {
    const C = UGC(), r = s.res, at = Array.isArray(r.at) ? r.at : [], from = Math.max(1, s.from || 1);
    const gap = Math.floor(C.FLOOR_EXTRA + (NS.Underground.wallMs(0, from) / C.WALL_SLOW[0]) * Math.min(...C.WALL_SLOW) / C.STEP_MS);
    let top = Math.max(0, Math.min(Math.floor(+r.floors || 0), C.FLOORS, at.length));
    for (let f = from; f <= top; f++) if (!(at[f - 1] - (f > from ? at[f - 2] : 0) >= gap)) { top = f - 1; break; }
    return top;
  }
  // The floors the game credits an expedition with as it is collected: those reached by the time it was back or
  // recalled (Underground.progress), within its checked result (ugTop). null while it is under way, for a void result
  // (the game hands the day's expedition back) and when one of its Pokémon is in the PC already (collecting gives
  // nothing then).
  function ugSettled(s) {
    const r = s?.res;
    if (!r || !Array.isArray(s.mons) || (!r.floors && r.steps > 2e5)) return null;
    const p = NS.Underground.progress(s);
    if (!p?.done || s.mons.some((m) => NS.Game.getMon(m?.uid))) return null;
    const floors = Math.min(p.floor, ugTop(s));
    return Number.isInteger(floors) && floors >= 0 ? floors : null;
  }
  // The fossils' next shiny. An expedition's fossils are revived as it is collected, in the order of its floors, each
  // taking the next number of the save's fossil count (Game.nextFossil, which counts as it reads: S.fossilN from 0).
  // fixedRoll('fossil', n) under the shiny rate of the fossil's region (Game.shinyRate: doubled once that region's
  // Pokédex is complete; no berry counts) makes it shiny, so which revival from now is the next shiny is known: for
  // each rate among the regions whose fossils can come (the loot pool's and those of the expeditions out), the highest
  // first. What the expeditions out bring back comes first, in the order they are collected: all the floors they get
  // to, those the game credits once back (none when collecting gives nothing: ugSettled).
  const FOSSIL_SCAN = 50000, fossilCache = new Map();
  function fossilShiny(st) {
    const G = NS.Game;
    if (typeof G.fixedRoll !== 'function') return null;
    const out = st.slots.flatMap((s) => {
      if (!s.res || !Array.isArray(s.res.loot)) return [];
      let floors = 0;
      try { floors = NS.Underground.progress(s)?.done ? ugSettled(s) ?? 0 : ugTop(s); } catch {}
      return s.res.loot.slice(0, floors).flat().filter((x) => x?.k === 'fossil');
    });
    let pool = [];
    try { pool = ugLootPool().items.filter((x) => x.kind === 'fossil').flatMap((x) => x.of); } catch {}
    const byRate = new Map();
    for (const reg of new Set([...pool, ...out].map((x) => x.reg))) { const r = shinyBase(reg); if (r > 0) byRate.set(r, [...(byRate.get(r) || []), reg]); }
    const n = Number.isFinite(G.S.fossilN) ? G.S.fossilN : 0, who = trainerKey();
    const groups = [...byRate].sort((a, b) => b[0] - a[0]).map(([rate, regs]) => {
      const key = `${who}|${n}|${rate}`;
      if (!fossilCache.has(key)) {
        let k = null;
        try { for (let i = 0; i < FOSSIL_SCAN; i++) if (G.fixedRoll('fossil', n + i) < rate) { k = i + 1; break; } } catch {}
        if (fossilCache.size > 30) fossilCache.clear();
        fossilCache.set(key, k);
      }
      return { rate, regs, k: fossilCache.get(key) };
    }).filter((x) => x.k);
    return groups.length ? { n, out: out.length, groups } : null;
  }
  // The geodes an expedition pays out as collecting it does (Underground.collect): those of the floors it is credited
  // with, and each plate of a kind you have already as a geode of its tier; Mega ones only while Mega Evolution is open
  function ugGeodesOf(s, floors) {
    const G = NS.Game, U = G.S.under || {}, sum = ugTally(Array.isArray(s.res?.loot) ? s.res.loot : [], floors), g = [...sum.geodes];
    for (const p of sum.plates) if (U.plates?.[p.type] || G.owns(NS.FORMS?.plateForm(p.type))) g[p.t]++;
    if (!ugMegaOpen()) g[4] = 0;
    return g;
  }
  function ugRecord() {
    const slots = NS?.Game?.S?.under?.slots;
    if (!Array.isArray(slots)) return;
    const over = [];
    for (const s of slots) {
      const id = ugSlotId(s);
      if (!id || ugLog.seen.includes(id)) continue;
      let floors = null;
      try { floors = ugSettled(s); } catch {}
      if (floors != null) over.push({ s, id, floors });
    }
    if (!over.length) return;
    ugLog = ugLogOf(store.get('ugLog', null));   // another tab may have written it since
    const who = trainerKey();
    let changed = false;
    for (const { s, id, floors } of over) {
      const mons = s.mons.filter((m) => m && m.uid != null && Number.isInteger(m.id) && m.id > 0).slice(0, 3);
      if (ugLog.seen.includes(id) || !mons.length) continue;
      const k = mons.map((m) => String(m.uid)).sort().join('|');
      let e = ugLog.teams.find((x) => x.k === k && x.who === who);
      if (!e) ugLog.teams.push((e = { k, who, mons: [], best: -1, runs: 0, th: '', from: 1, at: 0 }));
      e.mons = mons.map((m) => ({ id: m.id, s: !!m.shiny }));
      e.runs++;
      const run = { th: typeof s.theme === 'string' ? s.theme : '', from: Math.max(1, Math.floor(+s.from || 1)), at: Number.isFinite(+s.start) && +s.start > 0 ? +s.start : 0 };
      if (floors > e.best) Object.assign(e, { best: floors, ...run });
      let g = null;
      try { g = ugGeodesOf(s, floors); } catch {}
      ugLog.runs.push({ d: ugDayOf(run.at || undefined), who, k, mons: e.mons, floors, ...run, g });
      ugLog.seen.push(id);
      changed = true;
    }
    if (!changed) return;
    ugLog.teams.sort((a, b) => b.best - a.best);
    ugLog = { teams: ugLog.teams.slice(0, UG_LOG_TEAMS), seen: ugLog.seen.slice(-UG_LOG_SEEN), runs: ugLog.runs.slice(-UG_LOG_RUNS) };
    store.set('ugLog', ugLog);
  }

  const themeLabels={flooded:'水淹洞窟',volcanic:'火山洞窟',crystal:'晶石洞窟',dark:'幽暗洞窟',ancient:'古代洞窟',galleries:'矿坑通道'};
  const labelTheme=key=>{
    if(!key)return '待抽取';
    const name=ugTheme(key)?.name;
    const translated=name&&NS._t?.(name);
    return translated&&translated!==name?translated:themeLabels[key]||name||key;
  };
  const monInfo=mon=>({name:NS.Game.DEX?.[mon.id]?.name||'#'+mon.id,shiny:!!(mon.shiny??mon.s),level:mon.level,rank:mon.rank||0});
  const itemInfo=id=>NS._t?.(NS.ITEM_NAMES?.[id]||id)||id;
  const nativeReady=()=>!!NS?.Game?.S?.trainer;
  const safeTeam=team=>(team||[]).map(monInfo);
  let owner='',notice='';
  const UG_SAVED_PLAN_KEY='spiderUgToolboxPlanV1';
  function ugSavePlan(who,res){
    if(!who||!res?.plan?.steps?.length)return;
    try{
      const payload={
        who,
        day:res.day,
        savedAt:Date.now(),
        ids:Array.isArray(res.ids)?res.ids:[],
        pool:res.pool||0,
        scope:res.scope||{},
        plan:{
          steps:res.plan.steps.map(s=>({
            bay:s.bay,th:s.th,k:s.k||0,
            uids:(s.mons||[]).map(m=>m.uid),
            start:s.start,floors:s.floors,at:s.at||[],
            startOptions:s.startOptions||[]
          })),
          autoSkippedDeep:res.plan.autoSkippedDeep||[],
          reserveInfo:res.plan.reserveInfo||null
        }
      };
      localStorage.setItem(UG_SAVED_PLAN_KEY,JSON.stringify(payload));
    }catch{}
  }
  function ugLoadSavedPlan(who){
    if(!who||!nativeReady())return null;
    try{
      const raw=JSON.parse(localStorage.getItem(UG_SAVED_PLAN_KEY)||localStorage.getItem('spiderUgSavedPlanV1')||'null');
      if(!raw||raw.who!==who||!Array.isArray(raw.plan?.steps)||!raw.plan.steps.length)return null;
      const st=ugState();
      if(!st||raw.day!==st.day)return null;
      const G=NS.Game;
      const steps=raw.plan.steps.map(s=>{
        const mons=(s.uids||[]).map(u=>G.getMon(u)).filter(Boolean);
        return mons.length===3?{bay:s.bay,th:s.th,k:s.k||0,mons,start:s.start,floors:s.floors,at:s.at||[],startOptions:s.startOptions||[]}:null;
      }).filter(Boolean);
      if(!steps.length)return null;
      return {day:raw.day,savedAt:Number(raw.savedAt)||0,restored:true,ids:raw.ids||[],pool:raw.pool||0,rows:[],scope:raw.scope||{},plan:{steps,autoSkippedDeep:raw.plan.autoSkippedDeep||[],reserveInfo:raw.plan.reserveInfo||null}};
    }catch{return null;}
  }
  function selectOwner(){
    const current=trainerKey();
    if(current===owner)return;
    if(ugJob){ugJob.stop=true;ugJob=null;}
    owner=current;ugResults.plan=ugResults.recommend=ugCompleted=null;notice='';ugFromWant.clear();
    ugMemo={day:null,map:new Map()};
    ugCache={stamp:'',map:new Map()};
    ugLog=ugLogOf(store.get('ugLog',null));
    ugResults.plan=ugLoadSavedPlan(owner);
  }
  function monitor(){
    if(!nativeReady())return;
    selectOwner();
    ugRecord();
    ugFromSync();
  }
  async function startSearch(mode,scope){
    const st=ugState();
    if(ugJob||!st||(mode==='plan'&&!st.left))return;
    if(scope.start150&&!ugStarts(st).includes(UG_FIXED_START))return;
    const job={done:0,total:1,stop:false,mode,scope,startedAt:Date.now()};
    ugJob=job;ugResults[mode]=null;ugCompleted=null;notice='';
    try{
      const result=await ugFindTeams(st,job,partial=>{
        if(ugJob===job)ugResults[mode]={...partial,rows:[...partial.rows],partial:true};
      });
      if(ugJob===job){
        ugResults[mode]=result;
        if(mode==='plan')ugSavePlan(owner,result);
        ugCompleted={scope,elapsedMs:Math.max(0,Date.now()-job.startedAt)};
        if(result.pool<3)notice='目前凑不出三只可出发的宝可梦。';
      }
    }catch{
      if(ugJob===job)notice=job.stop?'已停止计算。':'模拟未完成，请重新计算。';
    }finally{if(ugJob===job)ugJob=null;}
  }
  function expectedGeodes(team){
    return (ugExpect(team.start).tiers[team.floors-1]||[]).map(n=>Math.round(n*100)/100);
  }
  function snapshot(day,scope){
    if(!ugOpen())return {error:'地下通道尚未开放，需要先取得'+(UGC()?.OPEN_BADGE||'对应')+'徽章。'};
    const st=ugState();
    if(!st)return {error:'请先打开一次游戏内的地下通道页面。'};
    const start150Locked=scope.start150&&!ugStarts(st).includes(UG_FIXED_START);
    const best=!start150Locked&&ugMatches(ugResults.plan,scope)?ugResults.plan:null;
    const recommendations=!start150Locked&&ugMatches(ugResults.recommend,scope)?ugResults.recommend:null;
    const bays=ugBays(st),live=ugLive(st,best),go=ugGoNow(st,bays,live),now=NS.Game.time();
    const summaries=bays.map(({bay,slot,prog,next})=>({
      bay,theme:labelTheme(slot?.theme||next),themeKey:slot?.theme||next||'',next:slot?labelTheme(next):null,nextKey:next||'',
      free:!slot||!!prog?.done,
      status:!slot?'空闲':prog?.done?'已归来':'探险中',
      floor:slot?prog?.floor??0:null,endFloor:slot?.res?.floors??null,mins:slot&&!prog?.done?Math.max(0,Math.ceil((slot.end-now)/60000)):null
    }));
    const plans=live.steps.map(step=>{
      const bay=bays.find(b=>b.bay===step.bay),occupied=!!bay?.slot&&!bay.prog?.done;
      const held=!!step.mons&&ugHolds(step);
      return {bay:step.bay,theme:labelTheme(step.th),ready:go.includes(step),occupied,start:step.start,depth:step.floors,
        team:safeTeam(step.mons),samples:step.at,geodes:step.mons?expectedGeodes(step):[],
        startOptions:step.startOptions||[],
        applied:held&&ugFromOf(st,step.bay)===step.start,floorPending:ugFromWant.has(step.bay)};
    });
    const teams=(recommendations?.rows||[]).map(row=>({theme:labelTheme(row.th),types:ugTheme(row.th)?.types||[],
      assigned:bays.filter(b=>b.next===row.th).map(b=>b.bay),groups:row.teams.map(team=>({start:team.start,depth:team.floors,
        samples:team.at,team:safeTeam(team.mons),geodes:expectedGeodes(team)}))}));
    const active=bays.filter(b=>b.slot?.res).map(({bay,slot,prog})=>{
      const depth=ugTop(slot);
      const current=Math.min(prog?.floor??0,depth);
      const loot=(slot.res.loot||[]).slice(0,depth);
      const outstanding=prog?.done?loot.slice(0,current):loot.slice(current);
      const sum=ugTally(outstanding,outstanding.length);
      const valuable=[];
      if(!prog?.done)for(let i=current;i<loot.length;i++){
        for(const reward of loot[i])if((reward.k==='geode'||reward.k==='plate')&&reward.t>=3)valuable.push({floor:i+1,tier:reward.t});
      }
      return {bay,theme:labelTheme(slot.theme),team:safeTeam(slot.mons),current,depth,back:!!prog?.done,valuable,
        loot:{...sum,items:Object.entries(sum.items).map(([id,count])=>({name:itemInfo(id),count})),
          fossils:sum.fossils.map(id=>monInfo({id}).name),plates:sum.plates.map(p=>NS._t?.(UGC().LOOT.PLATES?.[p.type]||p.type)||p.type)}};
    });
    const fossils=fossilShiny(st);
    if(fossils)fossils.groups=fossils.groups.map(g=>({...g,regs:g.regs.map(r=>({kanto:'关都',johto:'城都',hoenn:'丰缘',sinnoh:'神奥',unova:'合众',kalos:'卡洛斯'})[r]||r)}));
    const days=ugLogDays(owner),selected=days.find(x=>x.d===day)||days[0];
    const log={days:days.map(x=>x.d),day:selected?.d||'',runs:(selected?.runs||[]).map(x=>({
      theme:labelTheme(x.th),from:x.from,at:x.at,depth:x.floors,team:safeTeam(x.mons),geodes:x.g
    }))};
    const availPool=ugPool(st).map(({mon})=>({
      uid:mon.uid,id:mon.id,name:NS.Game.DEX?.[mon.id]?.name||'#'+mon.id,
      shiny:!!mon.shiny,level:Number(mon.level)||1,rank:Number(NS.Game.rankOf?.(mon)??mon.rank)||0
    })).sort((a,b)=>(b.rank-a.rank)||(b.level-a.level)||(b.shiny-a.shiny)||(a.id-b.id));
    const usedUids=Object.keys(st.used||{}).filter(u=>st.used[u]);
    const xray=ugXray10(st,scope.scanDepth);
    const reserveInfo=best?.plan?.reserveInfo||null;
    const autoSkippedDeep=best?.plan?.autoSkippedDeep||[];
    return {day:st.day,left:st.left,perDay:st.perDay,best:st.best,bays:summaries,plans,unplanned:live.more,teams,active,fossils,log,notice,
      xray,reserveInfo,autoSkippedDeep,savedPlanAt:best?.restored&&best?.savedAt?best.savedAt:null,
      starts:ugStarts(st),availableMons:availPool,usedUids,
      partial:!!recommendations?.partial,stale:!!best&&(best.day!==st.day||live.since)||!!recommendations&&recommendations.day!==st.day,
      planCalculated:!!best,start150Locked,elapsedMs:!start150Locked&&ugMatches(ugCompleted,scope)?ugCompleted.elapsedMs:null,
      startedAt:ugJob?.startedAt??null,workers:ugJob?.workers??0,runningFast:ugJob?!!ugJob.scope?.fastMode:null,
      progress:ugJob?Math.max(0,Math.min(99,Math.round(100*ugJob.done/Math.max(1,ugJob.total)))):null};
  }
  function ugApplyPreset(bay,uids,start){
    const G=NS.Game, st=ugState();
    if(!st||!Array.isArray(uids)||uids.length!==3)return false;
    const b=ugBays(st).find(y=>y.bay===bay);
    const candy=ugCandy();
    const mons=uids.map(u=>G.getMon(u));
    const effStart=ugStarts(st).includes(Number(start))?Number(start):1;
    if(!b||(b.slot&&!b.prog?.done)||mons.some(m=>!m||st.used[m.uid]||candy.has(m.uid)))return false;
    if(!ugCanGo(mons.map(mon=>({mon}))))return false;
    for(const y of ugBays(st)){
      const team=y.bay===bay?null:G.S.eventTeams?.[ugTeamKey(y.bay)];
      if(Array.isArray(team))for(let i=team.length-1;i>=0;i--)if(uids.includes(team[i]))team.splice(i,1);
    }
    const team=G.eventTeam(ugTeamKey(bay));
    team.splice(0,team.length,...uids);
    G.save();
    ugFromWant.delete(bay);
    if(!ugPickFrom(st,bay,effStart)&&ugFromOf(st,bay)!==effStart)ugFromWant.set(bay,effStart);
    try{NS.App.refresh();}catch{}
    return true;
  }

  function handle(request, calculationBusy) {
    const { op, bay, day, options } = request;
    monitor();
    const corePct = [100, 75, 50, 25].includes(Number(request.corePct)) ? Number(request.corePct) : 100;
    const scanDepth = [200, 250, 300, 350, 400].includes(Number(request.scanDepth)) ? Number(request.scanDepth) : 400;
    const deepMode = ['auto', 'allow', 'exclude'].includes(request.deepMode) ? request.deepMode : 'exclude';
    const excludedUids = Array.isArray(request.excludedUids) ? request.excludedUids.map(String) : [];
    const scope = { deepMode, excludeDeep: deepMode === 'exclude', start150: false, fastMode: false, legendPriority: true, corePct, scanDepth, excludedUids };

    if (op === 'stop') stop();
    if (op === 'plan' || op === 'recommend') {
      if (calculationBusy) notice = '计算版正在运行，请停止或等待计算结束。';
      else if (ugOpen()) void startSearch(op, scope);
    }
    if (op === 'apply' || op === 'apply-preset') {
      const allowed = !calculationBusy && !ugJob && Number.isInteger(bay) && bay >= 0 && bay < 12 && NS.TabLock?.mine?.() !== false;
      const start = Number(request.start);
      const applied = allowed && (op === 'apply'
        ? ugApply(bay, scope, Number.isInteger(start) && start > 0 ? start : null)
        : ugApplyPreset(bay, options?.uids, options?.start));
      notice = applied ? '已应用队伍与起始层，出发仍由你确认。' : '无法应用队伍，请检查栏位和精灵状态。';
    }
    return snapshot(typeof day === 'string' ? day : '', scope);
  }

  function stop() {
    if (ugJob) ugJob.stop = true;
  }

  return { handle, monitor, stop, busy: () => !!ugJob };
};
