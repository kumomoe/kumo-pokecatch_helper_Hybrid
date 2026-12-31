/* PokeCatch小助手 —— 世界信息：哪里出什么、图鉴还缺什么、天气预报、循环的收益。
 *
 * 和对战计算一样，全部问游戏自己：
 *   · 每条路线出什么、各占多少 —— Adventure.zonePool（游戏「进度」页用的同一个函数）；
 *   · 天气、昼夜、季节、潮汐 —— WEATHER / DAYTIME / STORY 的函数；想知道「之后」的情况，
 *     就在副本里把游戏的时钟拨到那个时刻再问一次；
 *   · 循环的收益 —— 在存档副本里让游戏的冒险引擎照着这个循环真的走上十几分钟，数它挣了多少。
 * 这里没有重写任何出没表、天气算法或收益公式。
 *
 * 同时用于扩展的沙盒页和 tools/ 下的 Node 脚本。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PCCWorld = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const HOUR = 3600000;

  function createWorld(booted) {
    const ns = booted.ns, G = ns.Game, A = ns.Adventure, S = ns.STORY, C = ns.CONFIG, W = ns.WEATHER, D = ns.DAYTIME, LZ = ns.LegendZones;
    const t = typeof ns._t === 'function' ? ns._t : (x) => x;
    const safe = (fn, fallback) => { try { const v = fn(); return v === undefined ? fallback : v; } catch (e) { return fallback; } };
    const name = (id) => (G.DEX[id] ? G.DEX[id].name : '#' + id);
    const place = (s) => (s ? t(s) : '');
    // 游戏的简中道具表将 soul 误译为颜色。保留游戏键，只统一助手内的显示名。
    const itemLabel=k=>k==='soul'?'灵魂':ns.ITEM_NAMES[k]||k;
    const soulRouteOrder=['Tour Perdue','Vieux Château'];
    const soulOrder=raw=>soulRouteOrder.includes(raw)?soulRouteOrder.indexOf(raw):soulRouteOrder.length;
    let snapshot = null;
    let cache = null;

    /* 每次载入存档后调用。出没表只取决于进度（解锁到哪、拿过哪些任务道具、在哪一侧），
     * 这些没变就留着缓存：冒险里每打一场存档都会变，不能每次都从头算。 */
    function reset(snap) {
      snapshot = typeof snap === 'string' ? snap : JSON.stringify(G.S);
      const adv = G.S.adv || {};
      const geoSig = JSON.stringify([G.S.trainer?.since,G.S.trainer?.id,adv.unlocked,adv.gifts,adv.badges,G.S.link?.side,G.S.travel?.to]);
      const sig = geoSig + '|' + JSON.stringify([Object.keys(G.S.dex||{}),G.S.buffs,G.S.team,G.buffMult('dex'),!!G.buff('rare')]);
      if (!cache || cache.sig !== sig) {
        const keepGeo = cache && cache.geoSig === geoSig;
        cache = { sig, geoSig, pools: new Map(), index: null, nodes: keepGeo ? cache.nodes : new Map(), hours: keepGeo ? cache.hours : new Map() };
      }
    }
    const need = () => { if (!snapshot) reset(); return snapshot; };
    /* 一律在存档副本里算：游戏的一些查询会顺手往存档里补字段 */
    const onCopy = (fn) => G.sandbox(JSON.parse(need()), fn);

    /* ---------- 时间 ---------- */
    const now = () => safe(() => G.time(), Date.now());
    /* 把副本里的游戏时钟拨到 ms 再执行 fn；游戏的昼夜、天气、季节、潮汐都读这个时钟 */
    function clockAt(ms, fn) {
      const clock = ns.Clock;
      if (!clock || typeof clock.now !== 'function') return fn();
      const old = clock.now;
      try { clock.now = () => ms; } catch (e) { return fn(); }
      try { return fn(); } finally { try { clock.now = old; } catch (e) { /* ignore */ } }
    }
    /* 此刻满足的条件 ok(时刻) 到几点不再满足：每 step 毫秒看一次，找到以后在那一段里二分到 1 分钟。
     * 一直满足到 maxMs 以后返回 null；此刻就不满足返回 at */
    function untilOff(ok, at, maxMs, step) {
      step = step || 10 * 60000;
      if (!ok(at)) return at;
      let prev = at;
      for (let t = at + step; t <= at + maxMs; t += step) {
        if (!ok(t)) {
          let lo = prev, hi = t;
          while (hi - lo > 60000) { const mid = Math.floor((lo + hi) / 2); if (ok(mid)) lo = mid; else hi = mid; }
          return hi;
        }
        prev = t;
      }
      return null;
    }
    function canTravel() {
      const base = now() + 5 * HOUR;
      return clockAt(base, () => Math.abs(now() - base) < 1000);
    }
    const condInfo = (key) => {
      const c = safe(() => D.cond(key), null) || {};
      return { key, icon: c.icon || '', name: c.name ? t(c.name) : key };
    };

    /* ---------- 地图：地区、章节、路线 ---------- */
    const regionsOpen = () => {
      const adv = G.S.adv || {};
      return S.REGIONS.filter((r) => r.key && S.firstChapterOf(r.key) >= 0).map((r) => ({
        key: r.key, name: t(r.name), dex: r.dex || null,
        open: !!safe(() => S.regionUnlocked(r.key, adv), false) || r.key === 'kanto',
      }));
    };
    const regionOfCh = (ch) => (safe(() => S.regionOf(ch), null) || {}).key || null;
    const playable = (ch) => {
      const adv = G.S.adv || {};
      const reg = regionOfCh(ch);
      return ch <= (adv.unlocked || 0) && !!reg && (reg === 'kanto' || !!safe(() => S.regionUnlocked(reg, adv), false));
    };
    /* 一章里的路线。游戏按「这一章第几条路线」给每条路线分等级段 */
    function nodesOf(ch) {
      if (cache.nodes.has(ch)) return cache.nodes.get(ch);
      const chapter = S.CHAPTERS[ch];
      const routes = chapter ? chapter.steps.filter((s) => s.kind === 'route') : [];
      const list = routes.map((step, i) => {
        const scene = safe(() => ns.SCENES.resolve(step, ch), null);
        const desc = Object.assign({}, step, { ch, indoor: step.indoor != null ? step.indoor : (scene ? scene.indoor : undefined), lv: step.lv || safe(() => S.routeBand(ch, i, routes.length), null) });
        return { key: ch + ':' + i, ch, i, step, desc, name: place(step.name), wild: step.wild !== 0, tide: step.tide || null, indoor: !!safe(() => D.indoorNode(desc), false) };
      });
      cache.nodes.set(ch, list);
      return list;
    }
    const chapterName = (ch) => (S.CHAPTERS[ch] ? t(S.CHAPTERS[ch].name) : '#' + ch);

    /* 某条路线在某个时刻的天气。现在这一格问游戏的 current；之后的用游戏自己的预报 WEATHER.hours
     * （它知道游走传说带来的天气只持续到它离开为止）。 */
    const SLOT = (C.WEATHER && C.WEATHER.SLOT_MS) || HOUR;
    function weatherAt(n, at) {
      if (n.indoor) return null;
      const slot0 = Math.floor(now() / SLOT), slot = Math.floor(at / SLOT);
      if (slot <= slot0) return safe(() => W.current(n.desc), null);
      let h = cache.hours.get(n.key);
      if (!h || h.slot0 !== slot0) {
        const list = safe(() => W.hours(n.desc, 300), null);
        h = { slot0, keys: list ? list.map((x) => x.key || null) : [] };
        cache.hours.set(n.key, h);
      }
      return h.keys[slot - slot0] || null;
    }
    /* 让游戏在 fn 期间认为天气是 key（只在副本里；用来算「到那个时刻」的出没表） */
    function withWeather(key, fn) {
      const old = W.current;
      let swapped = false;
      try { W.current = () => key; swapped = W.current !== old; } catch (e) { swapped = false; }
      try { return fn(); } finally { if (swapped) { try { W.current = old; } catch (e) { /* ignore */ } } }
    }
    /* 某条路线在某个时刻的「条件」：出没表只取决于它 */
    function condKey(n, at, wx) {
      return clockAt(at, () => [safe(() => D.phase().key, ''), wx || '', safe(() => D.season().key, ''),
        Math.floor((at + HOUR) / 86400000), n.tide ? safe(() => S.tide(at).key, '') : ''].join('|'));
    }
    /* 这条路线此刻开不开（只在某个潮汐出现的路线） */
    const tideOk = (n, at) => !n.tide || safe(() => S.tide(at).key, '') === 'tide-' + n.tide;
    /* 某条路线在某个时刻出什么。on = 此刻会出；pct = 占这条路线野生遭遇的比例
     * （on 为 false 时是「条件满足后」会占的比例）。 */
    function poolAt(n, at) {
      if (!n.wild) return [];
      const future = Math.floor(at / SLOT) > Math.floor(now() / SLOT);
      const wx = weatherAt(n, at);
      const key = n.key + '|' + condKey(n, at, wx);
      if (cache.pools.has(key)) return cache.pools.get(key);
      const open = tideOk(n, at);
      const ask = () => safe(() => A.zonePool(n.desc, n.ch, true, null, true), []);
      const raw = clockAt(at, () => (future ? withWeather(wx, ask) : ask()));
      const list = raw.map((p) => ({ id: p.id, pct: p.pct, on: !!p.on && open, when: (p.when || []).concat(n.tide ? ['tide-' + n.tide] : []), min: p.min, max: p.max, evolved: !!p.evolved }));
      cache.pools.set(key, list);
      return list;
    }
    /* 从 from 往后找这个种类第一次在这条路线出现的整点；找不到返回 null */
    function nextWindow(n, id, from, hours) {
      const start = Math.floor(from / HOUR) * HOUR;
      for (let h = 1; h <= hours; h++) {
        const at = start + h * HOUR;
        if (poolAt(n, at).some((p) => p.id === id && p.on)) return at;
      }
      return null;
    }
    const catchProb = (id) => safe(() => A.catchProb({ mon: { id }, level: 1 }), 0);

    /* 全部路线此刻的出没表，按种类建索引。一小时内复用。 */
    function index() {
      const at = now(), slot = Math.floor(at / HOUR);
      if (cache.index && cache.index.slot === slot) return cache.index;
      const by = new Map();
      for (let ch = 0; ch < S.CHAPTERS.length; ch++) {
        if (S.CHAPTERS[ch].league) continue;
        const open = playable(ch);
        for (const n of nodesOf(ch)) {
          for (const p of poolAt(n, at)) {
            if (!by.has(p.id)) by.set(p.id, []);
            by.get(p.id).push({ n, pct: p.pct, on: p.on, when: p.when, min: p.min, max: p.max, open });
          }
        }
      }
      // 每个种类：开着的章节优先，此刻会出的优先，占比高的优先
      for (const list of by.values()) list.sort((a, b) => (b.open - a.open) || (b.on - a.on) || (b.pct - a.pct));
      cache.index = { slot, at, by };
      return cache.index;
    }
    const sourceOut = (s, id, at, withNext) => {
      const cp = catchProb(id);
      const out = {
        node: s.n.key, ch: s.n.ch, chapter: chapterName(s.n.ch), place: s.n.name, pct: s.pct, on: s.on, when: s.when, min: s.min, max: s.max, open: s.open,
        battles: s.pct > 0 && cp > 0 ? Math.ceil(1 / (s.pct * cp)) : null,
      };
      if (withNext && !s.on && s.open) out.next = nextWindow(s.n, id, at, s.when.some((w) => /spring|summer|autumn|winter/.test(w)) ? 288 : 96);
      return out;
    };

    /* ---------- 其它来源：礼物、固定遭遇、蛋、化石、游戏城、城镇交换、地下化石、现象、传说区域、游走传说 ---------- */
    let fixedCache = null;
    function fixedSources() {
      if (fixedCache) return fixedCache;
      const by = new Map();
      const add = (id, src) => { if (!by.has(id)) by.set(id, []); by.get(id).push(src); };
      S.CHAPTERS.forEach((c, ch) => {
        for (const s of c.steps) {
          const base = { ch, place: place(s.name), once: s.once || (s.gift && s.gift.key) || null };
          if (s.kind === 'gift' && s.gift && s.gift.choices) for (const id of s.gift.choices) add(id, Object.assign({ kind: 'gift', pick: s.gift.choices.length > 1 }, base));
          if (s.kind === 'static' && s.id) {
            add(s.id, Object.assign({ kind: 'static' }, base));
            if (s.reward && s.reward.choices) for (const id of s.reward.choices) add(id, Object.assign({ kind: 'gift' }, base, { once: s.reward.key }));
          }
          if (s.kind === 'egg' && s.id) for (const id of [].concat(s.id)) add(id, Object.assign({ kind: 'egg' }, base));
          if (s.kind === 'trade' && s.offers) for (const [item, id] of s.offers) add(id, Object.assign({ kind: 'fossil', item }, base));
          // 路线上偶尔捡到的蛋
          if (s.kind === 'route' && s.loot) for (const k of Object.keys(s.loot)) if (/^egg:\d+$/.test(k)) add(+k.slice(4), Object.assign({ kind: 'routeEgg' }, base, { once: null }));
          // 城镇里的 NPC 交换：用一只换一只
          if (s.kind === 'heal' && S.TOWN_TRADES && S.TOWN_TRADES[s.name]) for (const [give, get] of S.TOWN_TRADES[s.name]) add(get, Object.assign({ kind: 'npc', give }, base, { once: null }));
        }
      });
      // 游戏城的奖品（regions：哪些地区的游戏城）
      for (const c of C.CASINOS || []) for (const p of c.prizes || []) add(p.id, { kind: 'casino', place: place(c.city || c.name), regions: c.regions || [], price: p.price });
      // 地下通道探险带回的化石
      const fossils = (C.UNDERGROUND && C.UNDERGROUND.LOOT && C.UNDERGROUND.LOOT.FOSSILS) || {};
      for (const reg of Object.keys(fossils)) for (const [id] of fossils[reg]) add(id, { kind: 'under', region: reg });
      // 合众的「现象」
      const ph = C.PHENOMENA || {};
      for (const k of Object.keys(ph.KINDS || {})) for (const id of Object.keys(ph.KINDS[k].pool || {})) if (+id > 0) add(+id, { kind: 'phenomenon', regions: ph.REGIONS || [] });
      fixedCache = by;
      return by;
    }
    const regionOpen = (key) => regionsOpen().some((r) => r.key === key && r.open);
    function otherSources(id) {
      const adv = G.S.adv || {}, out = [];
      for (const s of fixedSources().get(id) || []) {
        if (s.kind === 'casino') out.push({ kind: 'casino', place: s.place, price: s.price, open: s.regions.some(regionOpen) });
        else if (s.kind === 'under') out.push({ kind: 'under', region: s.region, open: !!safe(() => ns.Underground.unlocked(), false) });
        else if (s.kind === 'phenomenon') out.push({ kind: 'phenomenon', open: s.regions.some(regionOpen) });
        else if (s.kind === 'routeEgg') out.push({ kind: 'routeEgg', ch: s.ch, chapter: chapterName(s.ch), place: s.place, open: playable(s.ch) });
        else if (s.kind === 'npc') out.push({ kind: 'npc', ch: s.ch, chapter: chapterName(s.ch), place: s.place, open: playable(s.ch), give: s.give, giveName: name(s.give), have: safe(() => G.owns(s.give), false) });
        else out.push({ kind: s.kind, ch: s.ch, chapter: chapterName(s.ch), place: s.place, open: playable(s.ch), done: !!(s.once && adv.gifts && adv.gifts[s.once]), pick: !!s.pick, item: s.item || null, itemName: s.item ? (ns.ITEM_NAMES[s.item] || s.item) : null, have: s.item ? safe(() => G.itemCount(s.item), 0) : null });
      }
      const zone = LZ ? LZ.ZONES.find((z) => safe(() => LZ.foe(z), z.id) === id || z.id === id) : null;
      if (zone) out.push({ kind: 'zone', zone: zone.id, place: place(zone.zone), region: zone.region, state: safe(() => LZ.state(zone), 'locked'), when: safe(() => LZ.whenText(zone), '') || '' });
      const roam = ((C.ROAMING && C.ROAMING.GROUPS) || []).find((g) => g.ids.includes(id));
      if (roam) {
        const at = G.S.roam && G.S.roam.at && G.S.roam.at[id];
        out.push({ kind: 'roam', free: !!safe(() => ns.Roaming.free(id), false), ch: at ? at.ch : null, chapter: at ? chapterName(at.ch) : '', until: at ? at.until : null, open: at ? playable(at.ch) : false });
      }
      // 培育屋：手里有它的进化型，放进培育屋生出来的蛋就是它
      const parent = safe(() => G.allMons(), []).find((m) => m.id !== id && safe(() => G.famHead(m.id), 0) === id && safe(() => G.canLay(m), false));
      if (parent) out.push({ kind: 'breed', parent: parent.id, parentName: name(parent.id), open: !!safe(() => G.pensionUnlocked(), false) });
      return out;
    }
    /* 从前一形态进化得到 id：返回 { from, owned, ready, level, item, have } 或 null */
    function evolveInto(id) {
      const prev = G.PREVO[id];
      if (!prev || !prev.from) return null;
      const rule = (ns.EVOLUTIONS[prev.from] || []).find((e) => e.to === id);
      if (!rule) return null;
      const owned = safe(() => G.allMons(), []).filter((m) => m.id === prev.from);
      const ready = owned.some((m) => safe(() => G.levelEvolutions(m), []).some((e) => e.to === id) ||
        safe(() => G.itemEvolutions(m), []).some((e) => e.to === id && G.itemCount(e.item) > 0));
      return {
        from: prev.from, fromName: name(prev.from), owned: owned.length > 0, ready,
        level: rule.level || null, item: rule.item || null, itemName: rule.item ? (ns.ITEM_NAMES[rule.item] || rule.item) : null,
        have: rule.item ? safe(() => G.itemCount(rule.item), 0) : null,
        best: owned.length ? Math.max.apply(null, owned.map((m) => m.level)) : null,
      };
    }

    /* 怎么拿到这一只：从各种途径里挑最省事的。score 越小越靠前。
     * 手里没有前一形态时，会接着问「前一形态怎么拿」（kind: 'via'）。 */
    function howToGet(id, idx, at, depth) {
      depth = depth || 0;
      const evo = evolveInto(id);
      const wild = (idx.by.get(id) || []).filter((s) => s.open);
      const later = (idx.by.get(id) || []).filter((s) => !s.open);
      const cands = [];
      if (evo && evo.owned) cands.push({ kind: 'evolve', score: evo.ready ? 1 : evo.item ? 6 : 8, evo });
      const wildNow = wild.find((s) => s.on);
      if (wildNow) { const src = sourceOut(wildNow, id, at, false); cands.push({ kind: 'wild', score: 10 + Math.min(900, src.battles || 900), src }); }
      else if (wild.length) { const src = sourceOut(wild[0], id, at, true); cands.push({ kind: 'wild', score: 40 + Math.min(900, src.battles || 900), src }); }
      for (const o of otherSources(id)) {
        const k = o.kind;
        const score = k === 'zone' ? (o.state === 'open' ? 30 : 2000)
          : k === 'roam' ? (o.free && o.open ? 60 : 2500)
            : k === 'breed' ? (o.open ? 35 : 2200)
              : k === 'casino' ? (o.open ? 45 : 2300)
                : k === 'npc' ? (o.open ? (o.have ? 28 : 70) : 2300)
                  : k === 'under' ? (o.open ? 50 : 2400)
                    : k === 'phenomenon' ? (o.open ? 55 : 2400)
                      : k === 'routeEgg' ? (o.open ? 65 : 3000)
                      : o.done ? 8000 : !o.open ? 3000 : k === 'fossil' && !o.have ? 400 : 25;
        cands.push({ kind: k, score, other: o });
      }
      if (evo && !evo.owned && depth < 3) {
        const pre = howToGet(evo.from, idx, at, depth + 1);
        if (pre.kind !== 'none') cands.push({ kind: 'via', score: 100 + pre.score, evo, pre });
      }
      // 幼年形态：先拿到它的进化型，再放进培育屋生蛋
      const d = G.DEX[id];
      if (d && d.baby && depth < 3 && !cands.some((c) => c.kind === 'breed')) {
        const up = (ns.EVOLUTIONS[id] || [])[0];
        if (up) {
          const pre = safe(() => G.owns(up.to), false) ? { kind: 'have', score: 0 } : howToGet(up.to, idx, at, depth + 1);
          if (pre.kind !== 'none') cands.push({ kind: 'breedVia', score: 150 + pre.score, parent: up.to, parentName: name(up.to), pre });
        }
      }
      if (later.length) cands.push({ kind: 'later', score: 5000, src: sourceOut(later[0], id, at, false) });
      if (!cands.length) cands.push({ kind: 'none', score: 9000 });
      cands.sort((a, b) => a.score - b.score);
      // 礼物已经领过、又没有别的途径：算作没有
      return cands[0].score >= 8000 ? { kind: 'none', score: 9000 } : cands[0];
    }

    /* ---------- 对外：概览 ---------- */
    function atlas() {
      return onCopy(() => {
        const adv = G.S.adv || {}, at = now();
        const regions = regionsOpen();
        const here = adv.chapter || 0;
        const phase = safe(() => D.phase(), null), season = safe(() => D.season(), null), tide = safe(() => S.tide(at), null);
        const nextPhase = (() => { const d = new Date(at); const h = safe(() => D.until(), null); if (h == null) return null; const x = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h).getTime(); return x > at ? x : x + 24 * HOUR; })();
        return {
          at, travel: canTravel(), here, hereName: chapterName(here), region: regionOfCh(here),
          regions: regions.map((r) => {
            const ids = r.dex ? safe(() => G.regionDexIds(r), []) : [];
            const have = ids.filter((id) => safe(() => G.dexState(id), '') === 'caught').length;
            return Object.assign({}, r, { total: ids.length, have,
              chapters: S.chaptersOf(r.key).filter((ch) => !S.CHAPTERS[ch].league && playable(ch)).map((ch) => ({ ch, name: chapterName(ch) })) });
          }),
          time: {
            phase: phase ? { key: phase.key, icon: phase.icon, name: t(phase.name), until: nextPhase } : null,
            season: season ? { key: season.key, icon: season.icon, name: t(season.name), until: safe(() => D.seasonUntil(), null) } : null,
            tide: tide ? { key: tide.key, icon: tide.icon, name: t(tide.name), until: tide.until } : null,
            moon: safe(() => LZ.moon(), null),
          },
          zone: adv.zone ? adv.zone.id : null, event: !!adv.event, loops: (adv.loops || []).slice(),
          capture: adv.capture ? { on: !!adv.capture.on, target: adv.capture.target } : null,
        };
      });
    }

    /* 某一章每条路线此刻出什么（默认是正在走的那一章） */
    function here(ch) {
      return onCopy(() => {
        const at = now();
        if (ch == null) ch = (G.S.adv || {}).chapter || 0;
        const conds = {};
        const routes = nodesOf(ch).filter((n) => n.wild).map((n) => {
          const weather = n.indoor ? null : safe(() => W.current(n.desc), null);
          const list = poolAt(n, at).map((p) => {
            p.when.forEach((k) => { if (!conds[k]) conds[k] = condInfo(k); });
            return { id: p.id, name: name(p.id), pct: p.pct, on: p.on, when: p.when, min: p.min, max: p.max, state: safe(() => G.dexState(p.id), ''), catch: catchProb(p.id) };
          });
          return { node: n.key, place: n.name, indoor: n.indoor, weather: weather ? condInfo(weather) : null, shut: !tideOk(n, at), tide: n.tide, wild: n.step.wild || 0, trainers: n.step.trainers || 0, list };
        });
        return { ch, chapter: chapterName(ch), region: regionOfCh(ch), open: playable(ch), routes, conds };
      });
    }

    /* 一个地区的图鉴：每个种类的状态，以及缺的那些怎么拿 */
    function dex(regionKey) {
      return onCopy(() => {
        const at = now(), idx = index();
        const region = S.REGIONS.find((r) => r.key === regionKey);
        if (!region || !region.dex) return { region: regionKey, list: [], conds: {} };
        const conds = {};
        const list = safe(() => G.regionDexIds(region), []).map((id) => {
          const d = G.DEX[id] || {};
          const state = safe(() => G.dexState(id), 'unknown');
          const row = { id, name: name(id), state, legend: !!(d.legendary || d.mythical), types: d.types || [] };
          const grass=(idx.by.get(id)||[]).filter(x=>x.open&&!row.legend);
          row.wildOpen=!!grass.length;row.wildNow=grass.some(x=>x.on);
          row.limited=row.wildNow&&grass.every(x=>x.when?.length);
          if (state !== 'caught') {
            const how = howToGet(id, idx, at);
            row.how = how;
            row.score = how.score;
            if (how.src) how.src.when.forEach((k) => { if (!conds[k]) conds[k] = condInfo(k); });
          }
          return row;
        });
        return { region: regionKey, name: t(region.name), at, list, conds, total: list.length, have: list.filter((x) => x.state === 'caught').length };
      });
    }

    /* 一个种类的全部来源 */
    function species(id) {
      return onCopy(() => {
        const at = now(), idx = index();
        const d = G.DEX[id];
        if (!d) return null;
        const conds = {};
        const all = idx.by.get(id) || [];
        const wild = all.filter((s) => s.open).slice(0, 8).map((s) => sourceOut(s, id, at, true));
        const later = all.filter((s) => !s.open).slice(0, 3).map((s) => sourceOut(s, id, at, false));
        wild.concat(later).forEach((s) => s.when.forEach((k) => { if (!conds[k]) conds[k] = condInfo(k); }));
        const evo = evolveInto(id);
        const next = (ns.EVOLUTIONS[id] || []).map((e) => ({ to: e.to, name: name(e.to), level: e.level || null, item: e.item ? (ns.ITEM_NAMES[e.item] || e.item) : null, state: safe(() => G.dexState(e.to), '') }));
        return {
          id, name: name(id), types: d.types || [], state: safe(() => G.dexState(id), 'unknown'), legend: !!(d.legendary || d.mythical),
          catch: catchProb(id), wild, later, other: otherSources(id), evo, next, conds,
          how: safe(() => G.dexState(id), '') === 'caught' ? null : howToGet(id, idx, at),
        };
      });
    }

    /* 天气预报：一章里每条路线未来 n 小时的天气，以及昼夜 / 潮汐的变化 */
    function forecast(ch, hours) {
      return onCopy(() => {
        if (ch == null) ch = (G.S.adv || {}).chapter || 0;
        hours = Math.max(6, Math.min(72, hours || 24));
        const at = now(), start = Math.floor(at / HOUR) * HOUR;
        const slots = Array.from({ length: hours }, (x, i) => start + i * HOUR);
        const seen = new Set(), conds = {}, routes = [];
        for (const n of nodesOf(ch)) {
          if (seen.has(n.name)) continue;
          seen.add(n.name);
          // 游戏自己的逐小时预报（进度页「预报」用的同一个函数）
          const keys = slots.map((s, i) => weatherAt(n, i ? s : at));
          keys.forEach((k) => { if (k && !conds[k]) conds[k] = condInfo(k); });
          routes.push({ node: n.key, place: n.name, indoor: n.indoor, tide: n.tide, keys });
        }
        const phases = slots.map((s, i) => clockAt(i ? s : at, () => safe(() => D.phase().key, '')));
        phases.forEach((k) => { if (k && !conds[k]) conds[k] = condInfo(k); });
        const tidal = !!safe(() => S.tidal(ch), false);
        const tides = tidal ? slots.map((s, i) => safe(() => S.tide(i ? s : at).key, '')) : null;
        if (tides) tides.forEach((k) => { if (k && !conds[k]) conds[k] = condInfo(k); });
        // 只在某种条件下才出的种类（和游戏预报页列的一样）
        const special = new Map();
        for (const n of nodesOf(ch)) {
          for (const p of poolAt(n, at)) {
            if (!p.when.length || p.evolved) continue;
            const row = special.get(p.id) || { id: p.id, name: name(p.id), when: [], places: [], pct: 0, on: false, state: safe(() => G.dexState(p.id), '') };
            p.when.forEach((k) => { if (row.when.indexOf(k) < 0) row.when.push(k); if (!conds[k]) conds[k] = condInfo(k); });
            if (row.places.indexOf(n.name) < 0) row.places.push(n.name);
            row.pct = Math.max(row.pct, p.pct);
            row.on = row.on || p.on;
            special.set(p.id, row);
          }
        }
        return { ch, chapter: chapterName(ch), at, slots, routes, phases, tides, conds, special: Array.from(special.values()).sort((a, b) => (b.on - a.on) || (b.pct - a.pct)) };
      });
    }

    /* ---------- 循环的收益 ---------- */
    const loopChapters = (key) => {
      if (typeof key === 'number') return [key];
      const reg = key === 'L' ? 'kanto' : String(key).slice(2);
      return S.chaptersOf(reg).filter((ch) => S.CHAPTERS[ch].league);
    };
    const loopName = (key) => (typeof key === 'number' ? chapterName(key) : t((S.REGIONS.find((r) => r.key === (key === 'L' ? 'kanto' : String(key).slice(2))) || {}).name || '') + '联盟');
    /* 可以设成循环的章节 / 联盟（已解锁的） */
    function loopList() {
      return onCopy(() => {
        const adv = G.S.adv || {};
        const out = [];
        for (const r of regionsOpen().filter((x) => x.open)) {
          for (const ch of S.chaptersOf(r.key)) {
            if (S.CHAPTERS[ch].league || !playable(ch)) continue;
            const routes = nodesOf(ch);
            out.push({ key: ch, region: r.key, name: chapterName(ch), cap: safe(() => S.capOf(ch), null), wild: routes.reduce((n, x) => n + (x.step.wild || 0), 0), on: !!safe(() => A.isLooping(ch), false), current: adv.chapter === ch && !adv.zone && !adv.event });
          }
          const league = S.chaptersOf(r.key).filter((ch) => S.CHAPTERS[ch].league);
          if (league.length && league[0] <= (adv.unlocked || 0)) {
            const key = safe(() => A.loopKey(league[0]), null);
            if (key != null) out.push({ key, region: r.key, name: loopName(key), league: true, on: !!safe(() => A.isLooping(key), false), current: league.includes(adv.chapter) && !adv.zone && !adv.event });
          }
        }
        return { loops: out, now: (adv.loops || []).slice(), chapter: adv.chapter, speed: safe(() => A.speed(), 1) };
      });
    }
    /* 1 点经验值多少钱：商店里解锁了的经验糖果，按「价钱 ÷ 它给的经验」取最便宜的；一种都没解锁时看全部 */
    function xpPrice() {
      const list = (C.SHOP || []).filter((it) => C.EXP_CANDIES && C.EXP_CANDIES[it.id]);
      const rate = (it) => { const xp = safe(() => G.expCandyXp(it.id), 0); return xp > 0 ? safe(() => G.shopPrice(it), it.price || 0) / xp : Infinity; };
      const open = list.filter((it) => safe(() => G.shopUnlocked(it), false));
      const best = Math.min.apply(null, (open.length ? open : list).map(rate).concat([Infinity]));
      return isFinite(best) ? best : 0;
    }
    /* 一件道具值多少钱：商店里卖的按商店价，不卖的按游戏的估价（CONFIG.SELL.VALUE，出售时再乘 SELL.RATE） */
    function itemPrice(k) {
      const it = (C.SHOP || []).find((x) => x.id === k);
      if (it) return safe(() => G.shopPrice(it), it.price || 0);
      const v = C.SELL && C.SELL.VALUE && C.SELL.VALUE[k];
      return v || safe(() => G.sellPrice(k) / ((C.SELL && C.SELL.RATE) || 1), 0);
    }
    /* 照着这个循环在副本里真的走 minutes 分钟（游戏时间），返回每小时的收益。
     * 和「胜率」一样带随机性；时间越长越稳。 */
    function farm(spec) {
      const loops = spec.loops.slice();
      const minutes = Math.max(2, Math.min(120, spec.minutes || 10));
      const state = JSON.parse(spec.snap || need());
      const setRandom = booted.env && booted.env.setRandom;
      if (setRandom && spec.seed != null) setRandom(seeded(spec.seed));
      try {
      return G.sandbox(state, () => {
        const adv = G.S.adv;
        Object.assign(adv, { event: null, zone: null, league: null, tower: null, battle: null, pending: null });
        adv.loops = loops.slice();
        if (spec.team && spec.team.length) G.S.team = spec.team.slice();
        if (spec.noBuddy) G.S.buddy = { uid: null, ko: 0 };
        G.S.road = null;
        const first = Math.min.apply(null, loops.map((k) => loopChapters(k)[0]).filter((x) => x != null));
        if (!isFinite(first) || !playable(first)) return { ok: false, why: 'locked' };
        A.buildChapter(first, true);
        G.healTeam();
        const stepMs = C.ACTION_MS / Math.max(1, safe(() => A.speed(), 1));
        const steps = Math.round(minutes * 60000 / stepMs);
        const start = now(), money0 = G.S.money;
        const sum = { battles: 0, defeats: 0, laps: 0, xp: 0, dupXp: 0, buddyXp: 0, caught: 0, fresh: 0, shiny: 0, items: 0, candies: 0, xpBy: {}, itemsBy: {} };
        const team0 = (G.S.team || []).slice();
        const lv0 = Object.fromEntries(team0.map((u) => { const m = G.getMon(u); return [u, m ? m.level : 0]; }));
        try {
          for (let i = 0; i < steps; i++) {
            if (adv.pending) {
              const p = adv.pending;
              if (p.type === 'gift' && p.gift) { const pick = (p.gift.items || p.gift.choices || [])[0]; if (pick != null) safe(() => A.chooseGift(pick)); }
              if (adv.pending === p) { adv.pending = null; adv.node++; }
            }
            // 游戏里有些事按时钟来（城镇事件至少隔两分钟）：让副本里的时钟跟着走
            G.setClock(start + i * stepMs);
            safe(() => A.addTime(C.ACTION_MS));
            for (const e of A.step()) {
              if (e.type === 'victory') sum.battles++;
              else if (e.type === 'defeat' || e.type === 'noTeam') sum.defeats++;
              else if (e.type === 'chapterEnd') sum.laps++;
              else if (e.type === 'xp') { sum.xp += e.amount || 0; if (e.amount) sum.xpBy[e.uid] = (sum.xpBy[e.uid] || 0) + e.amount; }
              // 路上捡到的钱也是 item 事件（带 money、不带 item），钱已经算在存档的金钱变化里了
              else if (e.type === 'item' && e.item) { const n = e.n || 1; sum.items += n; sum.itemsBy[e.item] = (sum.itemsBy[e.item] || 0) + n; if (/candy/.test(String(e.item))) sum.candies += n; }
              else if (e.type === 'buddyCandy') { for (const f of e.fed || []) sum.buddyXp += f.amount || 0; }
              else if (e.type === 'capture' && e.success) {
                if (e.candy) { for (const f of e.candy.fed || []) sum.dupXp += f.xp || f.amount || 0; }
                else { sum.caught++; if (e.isNew) sum.fresh++; }
                if (e.enemy && e.enemy.shiny) sum.shiny++;
              }
            }
          }
        } finally { G.setClock(null); }
        const hoursRun = steps * stepMs / HOUR;
        const per = (x) => x / hoursRun;
        const gains = team0.map((u) => { const m = G.getMon(u); return m ? { uid: u, id: m.id, from: lv0[u], to: m.level, xp: sum.xpBy[u] || 0 } : null; }).filter(Boolean);
        // 综合收益：全部折成钱。经验按「在商店买同样多的经验要花多少」折（解锁了的经验糖果里最便宜的那种）；
        // 糖果和别的道具按游戏给它定的价：商店里卖的按商店价，不卖的按游戏的估价（出售价就是它的 SELL.RATE）
        const xpCost = xpPrice();
        let candyValue = 0, itemValue = 0, candyN = 0, otherN = 0;
        for (const [k, n] of Object.entries(sum.itemsBy)) {
          const value = n * itemPrice(k);
          if (/candy/.test(k)) { candyValue += value; candyN += n; } else { itemValue += value; otherN += n; }
        }
        const xpAll = sum.xp + sum.dupXp + sum.buddyXp;
        const moneyH = per(G.S.money - money0);
        return {
          ok: true, loops, minutes, steps, stepMs,
          moneyH, xpH: per(sum.xp), dupXpH: per(sum.dupXp), buddyXpH: per(sum.buddyXp), battlesH: per(sum.battles), defeatsH: per(sum.defeats), lapsH: per(sum.laps),
          caughtH: per(sum.caught), freshH: per(sum.fresh), itemsH: per(sum.items), shiny: sum.shiny, laps: sum.laps, defeats: sum.defeats, gains,
          candiesH: per(candyN), othersH: per(otherN), xpCost, xpValueH: per(xpAll * xpCost), candyValueH: per(candyValue), itemValueH: per(itemValue),
          valueH: moneyH + per(xpAll * xpCost + candyValue + itemValue),
          itemsBy: Object.fromEntries(Object.entries(sum.itemsBy).map(([k, n]) => [k, { n, name: itemLabel(k), price: itemPrice(k) }])),
          capped: team0.length > 0 && team0.every((u) => { const m = G.getMon(u); return m && safe(() => G.capped(m), false); }),
        };
      });
      } finally { if (setRandom && spec.seed != null) setRandom(null); }
    }
    /* 带种子的随机数（mulberry32，和对战模块同一个） */
    const seeded = booted.seeded || function (seed) {
      let a = seed >>> 0;
      return () => {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    };

    /* ---------- 整个地区收益最高的队伍 ----------
     * a = { list: [{ key, loops }], minutes, sort: 'total' | 'money' | 'xp', ms }
     * io = { cancelled, progress, pause, optimizer(spec), legal(spec, team) }（optimizer / legal 来自对战模块）
     * 1. 每个循环用现在的冒险队伍走一遍（固定种子，同一份存档每次一样；结果照样进表）；
     * 2. 按玩家选的口径取前三个不翻车的循环，各自从「现在的队伍」和「一键优化对这一章道馆的队伍」出发，
     *    逐个位置换候补（优化器排名前 12 只、没到等级上限里等级最高的 6 只），比收益；
     *    每支队伍跑 SEEDS 个种子取平均，候选和当前最好的用同一组种子（运气相同，差别只来自队伍）；
     *    高出 2% 且每小时输不到半次才换。到了 ms 上限就停，用目前最好的。 */
    const FARM_SEEDS = 2, FARM_TOP = 3, FARM_GAIN = 1.02;
    const farmSeed = (k) => (0x5eed1 + Math.imul(k + 1, 2654435761)) >>> 0;
    async function farmBest(a, io) {
      const sort = ['total', 'money', 'xp'].indexOf(a.sort) >= 0 ? a.sort : 'total';
      const val = (r) => (!r || !r.ok ? -Infinity : sort === 'xp' ? r.xpH + r.dupXpH : sort === 'total' ? r.valueH : r.moneyH);
      const safeRun = (r) => r && r.ok && r.defeatsH < 0.5;
      const snap = need();
      const t0 = Date.now(), cap = a.ms > 0 ? a.ms : 864e5;
      let capped = false;
      const late = () => { if (io.cancelled()) return true; if (Date.now() - t0 > cap) { capped = true; return true; } return false; };
      const team0 = (JSON.parse(snap).team || []).slice();
      // 第 1 步：每个循环用现在的队伍走一遍
      const rows = [];
      for (const item of a.list) {
        if (io.cancelled()) break;
        const r = Object.assign({ key: item.key }, farm({ loops: item.loops, minutes: a.minutes, snap, seed: farmSeed(0) }));
        rows.push({ item, r });
        io.progress({ stage: 'loop', r });
        await io.pause();
      }
      const order = rows.filter((x) => x.r.ok).sort((p, q) => (safeRun(q.r) - safeRun(p.r)) || (val(q.r) - val(p.r)));
      const top = order.slice(0, FARM_TOP);
      const search = Math.max(2, Math.min(10, a.minutes || 10));
      // 一支队伍在一个循环里：SEEDS 个种子的平均
      const evalTeam = async (item, team) => {
        const runs = [];
        for (let k = 0; k < FARM_SEEDS; k++) {
          runs.push(farm({ loops: item.loops, minutes: search, team, snap, seed: farmSeed(k) }));
          await io.pause();
          if (io.cancelled()) break;
        }
        const ok = runs.filter((r) => r.ok);
        if (!ok.length) return null;
        const avg = (k) => ok.reduce((n, r) => n + (r[k] || 0), 0) / ok.length;
        const keys = ['moneyH', 'xpH', 'dupXpH', 'buddyXpH', 'battlesH', 'defeatsH', 'valueH', 'xpValueH', 'candyValueH', 'itemValueH', 'candiesH', 'othersH', 'caughtH', 'itemsH'];
        return Object.assign({}, ok[0], Object.fromEntries(keys.map((k) => [k, avg(k)])), { seeds: ok.length, minutes: search });
      };
      const sig = (team) => team.join(',');
      let tried = 0, bestAll = null;
      for (const { item } of top) {
        if (late()) break;
        const loops = item.loops;
        const spec = loops.length === 1 && typeof loops[0] === 'number' ? { kind: 'chapter', chapter: loops[0] } : { kind: 'league', chapters: [].concat.apply([], loops.map(loopChapters)) };
        const opt = safe(() => io.optimizer(spec), null) || { team: [], bench: [] };
        const legal = (team) => team.length > 0 && safe(() => io.legal(spec, team), false) && team.every((u) => { const m = G.getMon(u); return m && !safe(() => G.can(m), null); });
        const seen = new Set();
        let cur = null;
        for (const [from, team] of [['current', team0], ['optimizer', opt.team || []]]) {
          if (!team.length || seen.has(sig(team)) || (from !== 'current' && !legal(team))) continue;
          seen.add(sig(team));
          const r = await evalTeam(item, team);
          tried++;
          io.progress({ stage: 'team', tried });
          if (r && (!cur || (safeRun(r) && !safeRun(cur.r)) || (safeRun(r) === safeRun(cur.r) && val(r) > val(cur.r)))) cur = { team: team.slice(), r, from };
          if (late()) break;
        }
        if (!cur) continue;
        // 候补：优化器的前 12 只 + 没到等级上限里等级最高的 6 只 + 现在的队员
        const fresh = G.allMons().filter((m) => !safe(() => G.capped(m), false) && !safe(() => G.can(m), null)).sort((p, q) => q.level - p.level).slice(0, 6).map((m) => m.uid);
        const bench = [];
        (opt.bench || []).slice(0, 12).concat(fresh, team0).forEach((u) => { if (bench.indexOf(u) < 0) bench.push(u); });
        for (let moved = true; moved && !late();) {
          moved = false;
          for (let slot = 0; slot < Math.max(cur.team.length, 1) && !moved && !late(); slot++) {
            for (const uid of bench) {
              if (late()) break;
              if (cur.team.indexOf(uid) >= 0) continue;
              const team = cur.team.slice();
              if (slot < team.length) team[slot] = uid; else team.push(uid);
              if (seen.has(sig(team)) || !legal(team)) continue;
              seen.add(sig(team));
              const r = await evalTeam(item, team);
              tried++;
              if (tried % 3 === 0) io.progress({ stage: 'team', tried });
              if (r && safeRun(r) && (!safeRun(cur.r) || val(r) > val(cur.r) * FARM_GAIN + (val(cur.r) <= 0 ? 1e-9 : 0))) { cur = { team, r, from: 'search' }; moved = true; io.progress({ stage: 'better', tried, key: item.key, value: val(r) }); break; }
            }
          }
          // 队伍不满 6 只：试着往空位补一只
          if (!moved && cur.team.length < (C.TEAM_SIZE || 6) && !late()) {
            for (const uid of bench) {
              if (late()) break;
              if (cur.team.indexOf(uid) >= 0) continue;
              const team = cur.team.concat([uid]);
              if (seen.has(sig(team)) || !legal(team)) continue;
              seen.add(sig(team));
              const r = await evalTeam(item, team);
              tried++;
              if (r && safeRun(r) && (!safeRun(cur.r) || val(r) > val(cur.r) * FARM_GAIN)) { cur = { team, r, from: 'search' }; moved = true; break; }
            }
          }
        }
        // 当前队伍在这一章的同口径结果（同样的种子和时长），好和最好的比
        const base = sig(cur.team) === sig(team0) ? cur.r : await evalTeam(item, team0);
        const pick = { key: item.key, loops, team: cur.team, r: cur.r, from: cur.from, now: base };
        if (!bestAll || (safeRun(pick.r) && !safeRun(bestAll.r)) || (safeRun(pick.r) === safeRun(bestAll.r) && val(pick.r) > val(bestAll.r))) bestAll = pick;
      }
      const brief = (u) => { const m = G.getMon(u); return m ? { uid: u, id: m.id, level: m.level, rank: m.rank, shiny: !!m.shiny } : null; };
      if (bestAll) bestAll.mons = bestAll.team.map(brief).filter(Boolean);
      return { list: rows.map((x) => x.r), best: bestAll, safe: !!(bestAll && safeRun(bestAll.r)), tried, capped, sort, ms: Date.now() - t0, cancelled: io.cancelled() };
    }

    /* ---------- 伙伴：让谁当伙伴最划算 ----------
     * 游戏的规则（Game.buddyKo / buddyGoal）：伙伴在出战时战斗经验 ×BUDDY_XP_MULT；另外每打赢 buddyGoal 场，
     * 伙伴（在不在队里都算）再得一份「糖果经验」= 它这一级的经验 × CANDY_LEVEL_SHARE，到了等级上限就没有了。
     * 先在副本里照现在的冒险（不设伙伴）走 minutes 分钟，量出队里每只每小时的战斗经验、每小时打赢几场；
     * 再算每个候选当伙伴每小时多升几级。队里有没到上限的就从队里挑；没有就从电脑里挑能力值（练到满级时的
     * 能力值总和）排在前面、离上限还远的。 */
    function buddyPlan(spec) {
      spec = spec || {};
      const adv0 = (JSON.parse(need()).adv) || {};
      const loops = (adv0.loops && adv0.loops.length ? adv0.loops : [adv0.chapter || 0]).map((k) => (/^\d+$/.test(String(k)) ? +k : k));
      const run = farm({ loops, minutes: spec.minutes || 4, noBuddy: true });
      return onCopy(() => {
        const mult = (C.BUDDY_XP_MULT || 1) - 1, share = C.CANDY_LEVEL_SHARE || 0;
        const battlesH = run.ok ? run.battlesH : 0;
        const xpH = {};
        if (run.ok) for (const g of run.gains) xpH[g.uid] = g.xp / (run.steps * run.stepMs / HOUR);
        const team = new Set(G.S.team || []);
        const rate = (m) => {
          if (safe(() => G.capped(m), false)) return { lvH: 0, xpH: 0 };
          const goal = Math.max(1, safe(() => G.buddyGoal(m), 10));
          const bonus = Math.round(safe(() => G.levelXp(m.level), 0) * share);
          const extra = (team.has(m.uid) ? mult * (xpH[m.uid] || 0) : 0) + battlesH / goal * bonus;
          const next = Math.max(1, safe(() => G.xpForNext(m.level, m), 1));
          const room = Math.max(0, safe(() => G.capFor(m), C.MAX_LEVEL) - m.level);
          // 按现在这一级的经验算的「每小时多升几级」；比离上限还多就是一小时内到顶（soon）
          return { lvH: Math.min(room, extra / next), soon: extra / next >= room, xpH: extra, goal, bonus };
        };
        const potential = (m) => safe(() => G.statTotal(Object.assign({}, m, { level: C.MAX_LEVEL, hp: null })), 0);
        const rankOf = (m) => safe(() => G.rankOf(m), +m.rank || 0) || 0;
        // 严格三层，层级优先，层内按「每小时多升几级」排（并列再按能力值）：
        //   1 队伍里没到等级上限的；2 升过阶（rank > 0）、没到上限的（队伍外）；3 能力值（满级时的种族值总和）排前 6、没到上限的。
        // 一层是空的（或者这一层谁当伙伴都升不了级）就看下一层。
        const TIER = { 1: 'team', 2: 'rank', 3: 'pc' };
        const tierOf = (m) => (team.has(m.uid) ? 1 : rankOf(m) > 0 ? 2 : 3);
        const row = (m) => { const t = tierOf(m); return Object.assign({ uid: m.uid, id: m.id, name: name(m.id), level: m.level, shiny: !!m.shiny, rank: rankOf(m), cap: safe(() => G.capFor(m), C.MAX_LEVEL), inTeam: team.has(m.uid), potential: potential(m), tier: t, why: TIER[t] }, rate(m)); };
        const home = (G.S.mons || []).filter((m) => !safe(() => G.capped(m), false));
        const byGain = (a, b) => (b.lvH - a.lvH) || (b.potential - a.potential);
        const tiers = { 1: [], 2: [], 3: [] };
        home.forEach((m) => tiers[tierOf(m)].push(row(m)));
        tiers[3] = tiers[3].sort((a, b) => b.potential - a.potential).slice(0, 6);
        [1, 2, 3].forEach((t) => { tiers[t] = tiers[t].filter((r) => r.lvH > 0).sort(byGain); });
        const first = [1, 2, 3].find((t) => tiers[t].length);
        const list = [].concat(tiers[1], tiers[2], tiers[3]);
        const cur = G.S.buddy && G.S.buddy.uid ? G.getMon(G.S.buddy.uid) : null;
        return { ok: run.ok, from: first ? TIER[first] : 'team', tier: first || 0, best: first ? tiers[first][0] : null, list: list.slice(0, 12),
          counts: { 1: tiers[1].length, 2: tiers[2].length, 3: tiers[3].length }, battlesH, loops, now: cur ? row(cur) : null, mult: C.BUDDY_XP_MULT, share };
      });
    }

    /* ---------- 建议：现在可以做的事 ---------- */
    function tips() {
      return onCopy(() => {
        const at = now(), adv = G.S.adv || {};
        const out = { evolve: [], berries: [], buffs: [], capped: false, zones: [] };
        // 可以马上进化、而且能补图鉴的。fresh = 进化成的种类从没收集过（图鉴里没登记）；
        // 否则是「登记过、现在手里没有」的（进化了游戏的图鉴数也会算回来，但不是新收集）
        const fresh = (id) => !(G.S.dex || {})[id];
        const idCount = new Map();
        for (const x of safe(() => G.allMons(), [])) idCount.set(x.id, (idCount.get(x.id) || 0) + 1);
        const seen = new Set();
        for (const m of (G.S.mons || []).slice().sort((a, b) => b.level - a.level)) {
          const ways = safe(() => G.levelEvolutions(m), []).map((e) => ({ to: e.to, item: null }))
            .concat(safe(() => G.itemEvolutions(m), []).filter((e) => G.itemCount(e.item) > 0).map((e) => ({ to: e.to, item: ns.ITEM_NAMES[e.item] || e.item, itemKey: e.item })));
          for (const w of ways) {
            if (seen.has(w.to) || safe(() => G.dexState(w.to), '') === 'caught') continue;
            seen.add(w.to);
            const only = (idCount.get(m.id) || 0) === 1;
            out.evolve.push({ uid: m.uid, id: m.id, name: name(m.id), level: m.level, shiny: !!m.shiny, to: w.to, toName: name(w.to), item: w.item, itemKey: w.itemKey || null, only, fresh: fresh(w.to) });
          }
        }
        out.evolve = out.evolve.slice(0, 40);
        // 差一件进化道具、而商店里现在买得到的（玩家勾了「买进化道具」才会用）
        out.shop = safe(() => {
          const gifts = adv.gifts || {}, list = [];
          const sells = (id) => {
            const it = (C.SHOP || []).find((x) => x.id === id);
            if (!it || C.EXP_CANDIES[id] || !G.shopUnlocked(it) || (it.region && !S.regionUnlocked(it.region, adv)) || (it.once && !gifts[it.once])) return null;
            return it;
          };
          for (const m of (G.S.mons || []).slice().sort((a, b) => b.level - a.level)) {
            for (const e of safe(() => G.itemEvolutions(m), [])) {
              if (seen.has(e.to) || G.itemCount(e.item) > 0 || safe(() => G.dexState(e.to), '') === 'caught') continue;
              const it = sells(e.item);
              if (!it) continue;
              seen.add(e.to);
              const only = (idCount.get(m.id) || 0) === 1;
              list.push({ uid: m.uid, id: m.id, name: name(m.id), level: m.level, shiny: !!m.shiny, to: e.to, toName: name(e.to), item: ns.ITEM_NAMES[e.item] || e.item, itemKey: e.item, price: G.shopPrice(it), only, fresh: fresh(e.to) });
            }
          }
          return list.sort((a, b) => a.price - b.price).slice(0, 40);
        }, []);
        // 等级还差一点的：喂「商店里已经解锁的最高一级经验糖果」喂到进化，要几颗、多少钱。
        // 在副本里真的喂一遍（游戏自己的 useItem），所以等级上限、进化条件、分支都按游戏的算。
        out.candy = safe(() => {
          const item = (id) => (C.SHOP || []).find((x) => x.id === id);
          const best = Object.keys(C.EXP_CANDIES || {}).filter((id) => item(id) && G.shopUnlocked(item(id))).pop();
          if (!best) return { key: null, list: [] };
          const price = G.shopPrice(item(best)), have = G.itemCount(best), list = [];
          const ready = new Set(out.evolve.map((e) => e.uid));
          for (const m of (G.S.mons || []).slice().sort((a, b) => b.level - a.level)) {
            if (ready.has(m.uid) || !(ns.EVOLUTIONS[m.id] || []).some((e) => e.level && !e.item && !seen.has(e.to) && safe(() => G.dexState(e.to), '') !== 'caught')) continue;
            const from = m.id, level = m.level, keep = { level: m.level, xp: m.xp, hp: m.hp };
            let n = 0, to = 0;
            for (let i = 0; i < 40 && !to; i++) {
              G.addItem(best, 1);
              const r = G.useItem(m.uid, best);
              if (!r) { G.addItem(best, -1); break; }
              n++;
              if (r.evolve) to = r.evolve.to;
            }
            Object.assign(m, keep);        // 只是试算：等级放回去，后面的判断不受影响
            if (!to || seen.has(to) || safe(() => G.dexState(to), '') === 'caught') continue;
            seen.add(to);
            const only = (idCount.get(from) || 0) === 1;
            list.push({ uid: m.uid, id: from, name: name(from), level, shiny: !!m.shiny, to, toName: name(to), n, cost: n * price, only, fresh: fresh(to) });
          }
          list.sort((a, b) => a.cost - b.cost);
          return { key: best, name: ns.ITEM_NAMES[best] || best, price, have, xp: safe(() => G.expCandyXp(best), 0), money: G.S.money || 0, list: list.slice(0, 40) };
        }, { key: null, list: [] });
        // 树果：正在生效的、包里有而没在用的
        const active = safe(() => G.activeBuffs(at), []);
        out.buffs = active.map((b) => ({ key: b.key, family: b.family, name: ns.ITEM_NAMES[b.key] || t(C.BUFF_BERRIES[b.key].name), left: b.left, until: b.until, mult: C.BUFF_BERRIES[b.key].mult }));
        for (const [key, def] of Object.entries(C.BUFF_BERRIES || {})) {
          const n = safe(() => G.itemCount(key), 0);
          if (n > 0) out.berries.push({ key, family: def.family, name: ns.ITEM_NAMES[key] || t(def.name), n, mult: def.mult, rank: def.rank || 0, active: active.some((b) => b.key === key), blocked: active.some((b) => b.family === def.family && b.key !== key) });
        }
        out.buffMin = C.BUFF_MIN;
        out.buffStack = C.BUFF_STACK;
        const team = (G.S.team || []).map((u) => G.getMon(u)).filter(Boolean);
        out.capped = team.length > 0 && team.every((m) => safe(() => G.capped(m), false));
        out.cap = safe(() => G.levelCap(), null);
        // closes：按游戏时钟，这个区域开到几点（24 小时内一直开着就是 null）
        out.zones = (LZ ? LZ.ZONES : []).filter((z) => safe(() => LZ.state(z), '') === 'open' && !safe(() => G.owns(LZ.foe(z)), false)).map((z) => ({ id: z.id, foe: safe(() => LZ.foe(z), z.id), name: name(safe(() => LZ.foe(z), z.id)), place: place(z.zone), region: z.region, when: safe(() => LZ.whenText(z), '') || '',
          closes: untilOff((ms) => clockAt(ms, () => safe(() => LZ.state(z), '') === 'open'), at, 24 * HOUR) }));
        out.roam = Object.keys((G.S.roam && G.S.roam.at) || {}).map(Number).filter((id) => safe(() => ns.Roaming.free(id), false))
          .map((id) => { const x = G.S.roam.at[id]; return { id, name: name(id), ch: x.ch, chapter: chapterName(x.ch), until: x.until, inLoop: (adv.loops || []).includes(x.ch) || adv.chapter === x.ch, open: playable(x.ch) }; });
        return out;
      });
    }

    /* ---------- 狩猎：这些种类现在去哪一章刷最好 ---------- */
    const haveIt = (id, shiny) => safe(() => G.dexState(id, !!shiny), '') === 'caught';
    function huntPlan(spec) {
      return onCopy(() => {
        const at = now(), idx = index(), adv = G.S.adv || {};
        const shiny = !!spec.shiny;
        const ids = (spec.ids || []).filter((id) => G.DEX[id]);
        const left = ids.filter((id) => !haveIt(id, shiny));
        const byCh = new Map();
        for (const id of left) {
          const cp = catchProb(id);
          for (const s of idx.by.get(id) || []) {
            if (!s.open || !s.on) continue;
            const reg = regionOfCh(s.n.ch);
            // 走一趟这一章，期望抓到几只：占比 × 这条路线的野生场数 × 每球捕获率（× 异色率）
            const per = s.pct * (s.n.step.wild || 0) * cp * (shiny ? safe(() => G.shinyRate(reg), C.SHINY_RATE) : 1);
            let c = byCh.get(s.n.ch);
            if (!c) byCh.set(s.n.ch, c = { ch: s.n.ch, chapter: chapterName(s.n.ch), region: reg, places: [], placeNames: [], per: 0, targets: {}, battles: battlesOf(s.n.ch) });
            if (c.places.indexOf(s.n.step.name) < 0) { c.places.push(s.n.step.name); c.placeNames.push(s.n.name); }
            c.per += per;
            c.targets[id] = (c.targets[id] || 0) + per;
          }
        }
        // 路线野生池以外的来源（现象、固定遭遇、礼物）：此刻条件满足、前置都满足的才算
        if (!shiny) {
          const ex = extraIndex(at);
          for (const id of left) {
            for (const x of ex.get(id) || []) {
              // 礼物：游戏会弹出要玩家自己收下的窗口，小助手不替你点，所以不算进自动计划
              if (x.kind === 'gift' || !x.on || !x.ready || !(x.per > 0)) continue;
              let c = byCh.get(x.ch);
              if (!c) byCh.set(x.ch, c = { ch: x.ch, chapter: chapterName(x.ch), region: regionOfCh(x.ch), places: [], placeNames: [], per: 0, targets: {}, battles: battlesOf(x.ch) });
              if (c.placeNames.indexOf(x.place) < 0) { c.places.push(x.place); c.placeNames.push(x.place); }
              c.per += x.per;
              c.targets[id] = (c.targets[id] || 0) + x.per;
              (c.via = c.via || {})[id] = SRC_KIND[x.kind];
            }
          }
        }
        const rate = (c) => (spec.byTime ? c.per / Math.max(1, c.battles) : c.per);
        const list = Array.from(byCh.values()).sort((a, b) => rate(b) - rate(a)).slice(0, 4)
          .map((c) => Object.assign(c, { targets: Object.keys(c.targets).map(Number).sort((a, b) => c.targets[b] - c.targets[a]).map((id) => ({ id, name: name(id), per: c.targets[id] })) }));
        // 现在哪儿都不出：找最早的下一个时段（只看前几个目标，免得太慢）
        let next = null;
        if (!list.length) {
          for (const id of left.slice(0, 8)) {
            for (const s of (idx.by.get(id) || []).filter((x) => x.open && !x.on).slice(0, 2)) {
              // 只在某个季节出的（四季鹿的形态）要往后看得远一些
              const t0 = nextWindow(s.n, id, at, (s.when || []).some((w) => /spring|summer|autumn|winter/.test(w)) ? 288 : 72);
              if (t0 && (!next || t0 < next.at)) next = { at: t0, id, name: name(id), ch: s.n.ch, chapter: chapterName(s.n.ch), place: s.n.name };
            }
          }
        }
        const ex = shiny ? null : extraIndex(at);
        if (!list.length && ex) {
          for (const id of left) for (const x of ex.get(id) || []) if (x.kind !== 'gift' && x.ready && x.next && (!next || x.next < next.at)) next = { at: x.next, id, name: name(id), ch: x.ch, chapter: x.chapter, place: x.place };
        }
        // 前置还没满足的（要道具、要先登记、章节没开）：列出来，不算「此刻不出」
        const pre = !ex ? [] : left.filter((id) => !(idx.by.get(id) || []).some((s) => s.open)).map((id) => {
          const xs = (ex.get(id) || []);
          return xs.length && !xs.some((x) => x.ready) ? { id, name: name(id), need: xs.map((x) => x.chapter + ' ' + x.place + '（' + SRC_KIND[x.kind] + '）：' + x.need.join('，')), item: (xs.find((x) => x.item) || {}).item || null } : null;
        }).filter(Boolean);
        const wild = left.filter((id) => (idx.by.get(id) || []).some((s) => s.open));
        return {
          pre,
          shiny, at, left: left.map((id) => ({ id, name: name(id) })), done: ids.filter((id) => haveIt(id, shiny)).map((id) => ({ id, name: name(id) })),
          // 野外抓不到、也没有能自动去刷的其它来源（现象、固定遭遇）的
          nowild: left.filter((id) => wild.indexOf(id) < 0 && (!ex || !(ex.get(id) || []).some((x) => x.ready && x.kind !== 'gift'))).map((id) => ({ id, name: name(id) })),
          best: list[0] || null, alts: list.slice(1), next,
          capture: adv.capture ? { on: !!adv.capture.on, shiny: !!adv.capture.shiny, target: adv.capture.target } : null,
        };
      });
    }
    /* ---------- 补图鉴：路线野生池以外、可以主动去刷的来源 ----------
     * 都照游戏生成路线节点的规则（Adventure 里 route / static / gift 三段）：
     *   现象（phenom）：合众（PHENOMENA.REGIONS）有野生战斗的路线，每走一趟按 CHANCE（区间取中）把一场野生换成现象，
     *     其中 ITEM 的比例变成道具；现象里按「这一类背景的池（KINDS[类].pool）+ 这条路线在此刻天气下的加成（step.phenom[天气]）」加权抽。
     *   固定遭遇（static）：没拿过（once）、要的道具够（needs × needN）、前置事件做过（after）、昼夜对、天气对、该登记的都登记了，再按 chance（没有 = 每趟都出）。
     *   礼物（gift）：没领过（gift.key）的，按初始宝可梦换（byStarter）。
     * 每个来源：{ kind, ch, chapter, place, open（章节开着）, ready（前置都满足）, on（此刻条件满足）, cond（条件文字）, need（缺什么）, per（走一趟期望抓到几只）, next（下一次满足的整点） }。 */
    const PH_MID = () => { const c = (C.PHENOMENA && C.PHENOMENA.CHANCE) || [0, 0]; return (c[0] + c[1]) / 2; };
    function starterOf(step) {
      // 游戏的做法：手里有的宝可梦往回找到最初形态，落在 byStarter.starter 那个礼物的选项里的那一只
      const key = step.byStarter && step.byStarter.starter;
      if (!key) return null;
      let choices = null;
      S.CHAPTERS.forEach((c) => c.steps.forEach((x) => { if (!choices && x.gift && x.gift.key === key) choices = x.gift.choices; }));
      const root = (id) => { while (G.PREVO && G.PREVO[id]) id = G.PREVO[id].from; return id; };
      return (safe(() => G.ownedMons(), safe(() => G.allMons(), [])) || []).map((m) => root(m.id)).find((id) => (choices || []).indexOf(id) >= 0) || null;
    }
    const pseudoNode = (s, ch, i) => {
      const scene = safe(() => ns.SCENES.resolve(s, ch), null);
      const desc = Object.assign({}, s, { ch, indoor: s.indoor != null ? s.indoor : (scene ? scene.indoor : undefined) });
      return { key: 'x' + ch + ':' + i, ch, desc, indoor: !!safe(() => D.indoorNode(desc), false) };
    };
    const nextHour = (at, ok, hours) => { const start = Math.floor(at / HOUR) * HOUR; for (let h = 1; h <= hours; h++) if (ok(start + h * HOUR)) return start + h * HOUR; return null; };
    let extraCache = null;
    function extraIndex(at) {
      const slot = Math.floor(at / HOUR);
      const itemsSig = JSON.stringify(G.S.items || {});
      if (extraCache && extraCache.slot === slot && extraCache.sig === cache.sig && extraCache.itemsSig === itemsSig) return extraCache.by;
      const by = new Map(), adv = G.S.adv || {}, gifts = adv.gifts || {}, PH = C.PHENOMENA || {};
      const add = (id, src) => { if (!G.DEX[id]) return; if (!by.has(id)) by.set(id, []); by.get(id).push(src); };
      S.CHAPTERS.forEach((c, ch) => {
        if (c.league) return;
        const open = playable(ch), reg = regionOfCh(ch);
        c.steps.forEach((s, i) => {
          // 现象
          if (s.kind === 'route' && s.phenom && s.wild && (PH.REGIONS || []).indexOf(reg) >= 0) {
            const kind = Object.keys(PH.KINDS || {}).find((k) => (PH.KINDS[k].bg || []).indexOf(s.bg) >= 0);
            const n = nodesOf(ch).find((x) => x.step === s);
            if (kind && n) {
              const basePool = PH.KINDS[kind].pool, baseSum = Object.values(basePool).reduce((a, b) => a + b, 0);
              for (const wx of Object.keys(s.phenom)) {
                const extra = s.phenom[wx];
                const total = baseSum + Object.values(extra).reduce((a, b) => a + b, 0);
                const okAt = (ms) => weatherAt(n, ms) === wx;
                const on = okAt(at);
                const nextT = open && !on ? nextHour(at, okAt, 48) : null;
                const condName = condInfo(wx).name;
                for (const k of Object.keys(extra)) {
                  const id = +k, w = extra[k];
                  const enc = PH_MID() * (1 - (PH.ITEM || 0)) * (w / total);
                  add(id, { kind: 'phenomenon', ch, chapter: chapterName(ch), place: n.name, node: n.key, open, ready: open, on: open && on, cond: [condName], need: open ? [] : ['这一章还没开放'],
                    per: enc * catchProb(id), enc, next: nextT, weather: wx });
                }
              }
            }
          }
          // 固定遭遇
          if (s.kind === 'static' && s.id && !(s.once && gifts[s.once])) {
            const n = pseudoNode(s, ch, i);
            const need = [];
            if (!open) need.push('这一章还没开放');
            if (s.needs && safe(() => G.itemCount(s.needs), 0) < (s.needN || 1)) need.push('要 ' + (s.needN || 1) + ' 个' + itemLabel(s.needs) + '（有 ' + safe(() => G.itemCount(s.needs), 0) + ' 个）');
            if (s.after && !gifts[s.after]) need.push('要先做完「' + s.after + '」');
            const lack = (s.caught || []).filter((x) => !(G.S.dex || {})[x]);
            if (lack.length) need.push('要先登记' + lack.map(name).join('、'));
            const okAt = (ms) => {
              const phase = clockAt(ms, () => safe(() => D.phase().key, ''));
              if (s.night && phase !== 'night') return false;
              if (s.day && phase === 'night') return false;
              return !s.skies || s.skies.includes(weatherAt(n, ms));
            };
            const cond = [s.day ? '白天' : '', s.night ? '夜里' : '', s.skies ? s.skies.map((x) => condInfo(x).name).join(' / ') : ''].filter(Boolean);
            const on = okAt(at);
            add(s.id, { kind: 'static', ch, chapter: chapterName(ch), place: place(s.name), open, ready: !need.length, on: !need.length && on, cond, need, item: s.needs ? { key: s.needs, need: s.needN || 1 } : null,
              per: (s.chance || 1) * catchProb(s.id), enc: s.chance || 1, next: !need.length && !on ? nextHour(at, okAt, 96) : null });
          }
          // 礼物（按初始宝可梦换的那种取玩家会拿到的那一只）
          if (s.kind === 'gift' && s.gift && !gifts[s.gift.key]) {
            const st = starterOf(s), g = st && s.byStarter[st] ? s.byStarter[st].gift : s.gift;
            for (const id of g.choices || []) add(id, { kind: 'gift', ch, chapter: chapterName(ch), place: place(s.name), open, ready: open, on: open, cond: [], need: open ? [] : ['这一章还没开放'], per: 1, enc: 1, next: null, pick: (g.choices || []).length > 1 });
          }
        });
      });
      extraCache = { slot, sig: cache.sig, itemsSig, by };
      return by;
    }
    const SRC_KIND = { phenomenon: '现象', static: '固定遭遇', gift: '礼物' };
    const srcOut = (x) => Object.assign({}, x, { what: SRC_KIND[x.kind] || x.kind });

    /* 一章大约有多少场战斗（用来估一趟要多久） */
    const battlesOf = (ch) => nodesOf(ch).reduce((n, x) => n + (x.step.wild || 0) + (x.step.trainers || 0), 0) + S.CHAPTERS[ch].steps.filter((x) => x.kind === 'trainer' || x.kind === 'gym').length;
    /* 一个地区（'all' = 所有开放的地区）里还缺、而且野外抓得到的种类。shiny：缺的是异色 */
    function huntList(regionKey, shiny) {
      return onCopy(() => {
        const idx = index();
        const openRegs = regionKey === 'all' ? new Set(regionsOpen().filter((x) => x.open).map((x) => x.key)) : null;
        const regs = S.REGIONS.filter((r) => r.key && r.dex && (openRegs ? openRegs.has(r.key) : r.key === regionKey));
        const ids = [], idSet = new Set(), at = now(), ex = shiny ? new Map() : extraIndex(at), src = {}, extra = [];
        const wildOpen = (id) => (idx.by.get(id) || []).some((s) => s.open);
        // 野外出没的形态（四季鹿的夏 / 秋 / 冬：编号不同，只在那个季节出）：跟在本体后面一起列
        const formsOf = wildForms(idx);
        for (const region of regs) for (const id of [].concat.apply([], safe(() => G.regionDexIds(region), []).map((x) => [x].concat(formsOf.get(x) || [])))) {
          if (haveIt(id, !!shiny) || idSet.has(id)) continue;
          const xs = ex.get(id) || [];
          if (wildOpen(id)) { ids.push(id); idSet.add(id); if (xs.length) src[id] = xs.map(srcOut); continue; }
          // 野外抓不到：有能主动去刷的来源（前置都满足）就进清单；前置没满足的列进 extra，写明差什么
          if (xs.some((x) => x.ready && x.kind !== 'gift')) { ids.push(id); idSet.add(id); src[id] = xs.map(srcOut); }
          else if (xs.length) extra.push({ id, name: name(id), src: xs.map(srcOut) });
        }
        const exOn = (id) => (ex.get(id) || []).some((x) => x.on && x.ready && x.kind !== 'gift');
        const on = ids.filter((id) => (idx.by.get(id) || []).some((s) => s.open && s.on) || exOn(id));
        // 此刻会出、但只在某个时段 / 天气 / 季节 / 潮位出的（开着的地方没有一处是随时都出的）：托管优先做
        const timed = on.filter((id) => !(idx.by.get(id) || []).some((s) => s.open && !(s.when && s.when.length)) && !(ex.get(id) || []).some((x) => x.ready && !x.cond.length));
        // 受影响的那几种此刻出、到几点就哪儿都不出了（按游戏时钟，最多看 48 小时；野外路线按小时的天气预报、昼夜、季节算）。
        // 只靠现象 / 固定遭遇出的没有逐小时的数，不写
        const until = {};
        for (const id of timed) {
          const spots = (idx.by.get(id) || []).filter((s) => s.open);
          if (!spots.length) continue;
          until[id] = untilOff((ms) => spots.some((s) => tideOk(s.n, ms) && poolAt(s.n, ms).some((p) => p.id === id && p.on)), at, 48 * HOUR, HOUR);
        }
        // 野外抓得到的：最好的那一处（开着的章节里，此刻会出的优先），给清单写一行来源和条件
        const wild = {};
        for (const id of ids) {
          const w = (idx.by.get(id) || []).find((x) => x.open);
          if (w) wild[id] = { ch: w.n.ch, chapter: chapterName(w.n.ch), place: w.n.name, on: !!w.on, cond: (w.when || []).map((k) => (/^tide-/.test(k) ? (k === 'tide-low' ? '退潮' : '涨潮') : condInfo(k).name)), pct: w.pct };
        }
        return { ids, names: ids.map(name), now: on.length, on, timed, until, src, extra, wild };
      });
    }
    /* 本体 → 野外出没的形态编号（不是本体、本体是这个种类、某条路线的野生池里有它）。
     * 只加玩家要的：四季鹿（585）、萌芽鹿（586）的夏 / 秋 / 冬，无壳海兔（422）、海兔兽（423）的东海形态 */
    const HUNT_FORMS = [585, 586, 422, 423];
    function wildForms(idx) {
      const F = ns.FORMS, out = new Map();
      for (const id of idx.by.keys()) {
        const base = safe(() => F.baseOf(id), null);
        if (base == null || base === id || HUNT_FORMS.indexOf(base) < 0 || !G.DEX[base] || !G.DEX[id]) continue;
        if (!out.has(base)) out.set(base, []);
        out.get(base).push(id);
      }
      for (const list of out.values()) list.sort((a, b) => a - b);
      return out;
    }
    /* 一次性的道具：每一章里还没拿到的（和游戏进度页列的是同一批）。
     * sure = 路过就有（固定的发现、固定的神奇糖果）；其余是「道具节点」上按概率掉的。 */
    function lootPlan() {
      return onCopy(() => {
        const adv = G.S.adv || {}, gifts = adv.gifts || {}, out = [], byItem = new Map();
        const chance = C.ITEM_EVENT_CHANCE || 1;
        // 路上捡到的蛋（燃烧虫的蛋等）键是 egg:<种类>：捡到放进培育屋孵化器，孵化器满时排队等待空位
        const eggOf = (k) => +(/^egg:(\d+)(?::shiny)?$/.exec(k)?.[1] || 0);
        const label = (k) => (eggOf(k) ? name(eggOf(k)) + (k.endsWith(':shiny') ? '的异色蛋' : '的蛋') : itemLabel(k));
        const at = now();
        // 要看天气的：此刻那条路线的天气对不对、下一次对是几点（游戏自己的逐小时预报，最多看 48 小时）
        const skiesAt = (ch, st, skies) => {
          const n = nodesOf(ch).find((x) => x.step === st);
          if (!n || !skies) return { on: true, next: null };
          const ok = (ms) => skies.includes(weatherAt(n, ms));
          // 天气对的话，到几点就不对了（逐小时预报）：限时的寻找道具按它判断还来不来得及
          if (ok(at)) return { on: true, next: null, until: untilOff(ok, at, 48 * HOUR, HOUR) };
          const start = Math.floor(at / HOUR) * HOUR;
          for (let h = 1; h <= 48; h++) if (ok(start + h * HOUR)) return { on: false, next: start + h * HOUR };
          return { on: false, next: null };
        };
        // 独特道具：每一种在哪些章节、还差几件、要什么条件。条件不满足的也列出来（标明差什么），但巡回时不去
        const spot = (item, ch, st, sure, p, once, need, cond, sky) => {
          if (!byItem.has(item)) byItem.set(item, Object.assign({ key: item, name: label(item), spots: [] }, eggOf(item) ? { egg: eggOf(item), art: (C.PENSION && C.PENSION.EGG_ART && C.PENSION.EGG_ART[eggOf(item)]) || 'mystery-egg' } : {}));
          byItem.get(item).spots.push(Object.assign({ ch, chapter: chapterName(ch), place: place(st.name),raw59:st.name,open59:st.kind!=='route'||farmNodeOpen(nodesOf(ch).find(x=>x.step===st),at), sure, p, once, open: playable(ch), need, cond, ok: playable(ch) && !need.length }, { on: true, next: null }, sky || {}));
        };
        // 没进清单的都记下原因（已领取 / 条件不满足 / 不是一次性的），不静默丢
        const skipped = [];
        const drop = (key, ch, why) => skipped.push({ key, name: label(key), ch, chapter: ch == null ? '' : chapterName(ch), why });
        for (let ch = 0; ch < S.CHAPTERS.length; ch++) {
          if (S.CHAPTERS[ch].league) continue;
          const open = playable(ch);
          const items = [], seen = new Set();
          const push = (key, item, sure, p, once) => { if (!open || seen.has(key)) return; seen.add(key); items.push({ key, item, name: label(item), sure, p, once }); };
          for (const st of S.CHAPTERS[ch].steps) {
            if (st.kind === 'find' && st.item && st.once) {
              if (!gifts[st.once]) { push(st.item, st.item, true, 1, st.once); spot(st.item, ch, st, true, 1, st.once, [], []); } else drop(st.item, ch, '已领取');
            }
            if (st.candy) {
              if (!gifts[st.candy]) { push('candy:' + st.candy, 'rare-candy', true, 1, st.candy); spot('rare-candy', ch, st, true, 1, st.candy, [], []); } else drop('rare-candy', ch, '已领取');
            }
            // 任务拾取（游戏 questFind）：每走一趟这条路线，按 p 多出一个道具节点，攒到 upTo 个为止；until 那件事做了就不再出（断牙 → 牙牙的巢）
            const q = st.questFind;
            if (q && q.item) {
              const have = safe(() => G.itemCount(q.item), 0);
              if (gifts[q.until]) drop(q.item, ch, '已领取（「' + label(q.item) + '」要换的已经拿到了）');
              else if (have >= q.upTo) drop(q.item, ch, '已经攒够 ' + q.upTo + ' 个');
              else {
                const left = q.upTo - have;
                push('quest:' + q.item, q.item, false, q.p, q.until);
                spot(q.item, ch, st, false, q.p, q.until, [], [], { note: '每趟 ' + Math.round(q.p * 100) + '% 多出一个，攒满 ' + q.upTo + ' 个（还差 ' + left + ' 个）' });
                Object.assign(byItem.get(q.item), { quest: { have, need: q.upTo, left, per: 'trip' } });
              }
            }
            for (const [k, v] of Object.entries(st.loot || {})) {
              if (k.indexOf(':') >= 0 && !eggOf(k)) { drop(k, ch, '不是道具（键里带冒号）'); continue; }
              if (gifts[k]) { drop(k, ch, '已领取'); continue; }
              const o = typeof v === 'object' ? v : { p: v };
              const need = [], cond = [];
              const lack = (o.owns || []).filter((id) => !safe(() => G.owns(id), false));
              if (lack.length) need.push('要先有' + lack.map(name).join('、'));
              // 要放在冒险队伍里的：有这只就不算去不了（寻找道具会自己换进队伍），只是巡回时不去
              const team = (o.team || []).filter((id) => !safe(() => G.activeTeam(), []).some((u) => (G.getMon(u) || {}).id === id));
              const noMon = team.filter((id) => !safe(() => G.owns(id), false) && lack.indexOf(id) < 0);
              if (noMon.length) need.push('要先有' + noMon.map(name).join('、'));
              if (o.badge && (adv.badges || []).indexOf(o.badge) < 0) need.push('要先拿到「' + t(o.badge) + '」');
              if (o.after && !(G.S.dex || {})[o.after]) need.push('要先有' + name(o.after));
              if(o.eggs){
                const n=G.questEggs?G.questEggs(k,o.badge,o.after):Math.max(0,(G.S.stats?.hatched||0)-(adv.questFrom?.[k]??G.S.stats?.hatched??0));
                if(n<o.eggs)need.push('解锁后还需孵 '+(o.eggs-n)+' 颗蛋');
              }
              if (o.day) {cond.push('白天');if(!D.matches('day'))need.push('等待白天');}
              if (o.skies) cond.push(o.skies.map((x) => condInfo(x).name).join(' / '));
              if (st.tide) cond.push(st.tide === 'low' ? '退潮' : '涨潮');
              const sure = !!o.sure, p = sure ? (o.p || 1) : (o.p || 0) * chance;
              if (!need.length && !team.length) push(k, k, sure, p, k);
              spot(k, ch, st, sure, p, k, need, cond, Object.assign(o.skies && open ? Object.assign({ wx: true }, skiesAt(ch, st, o.skies)) : {}, team.length ? { team } : {}));
            }
          }
          if (items.length) out.push({ ch, chapter: chapterName(ch), region: regionOfCh(ch), items, sure: items.filter((x) => x.sure).length, p: items.reduce((n, x) => n + (x.sure ? 0 : x.p), 0) });
        }
        // 战斗掉落（游戏 CONFIG.SOULS，「灵魂」）：在 region 地区的章节里打赢 type 属性的野生宝可梦，按 rate 掉一个，
        // 攒到 need 个；once（花岩怪）拿到了就不再掉；还要先登记花岩怪那一步 caught 里的全部种类。不在任何章节节点上，所以要单独算。
        const SO = C.SOULS;
        if (SO && SO.item) {
          const have = safe(() => G.itemCount(SO.item), 0);
          const gate = S.CHAPTERS.flatMap((c) => c.steps).find((x) => x.once === SO.once);
          const lack = gate ? (gate.caught || []).filter((id) => !(G.S.dex || {})[id]) : [];
          if (gifts[SO.once]) drop(SO.item, null, '已领取（「' + name(gate ? gate.id : 0) + '」已经出现过）');
          else if (have >= SO.need) drop(SO.item, null, '已经攒够 ' + SO.need + ' 个');
          else {
            const need = lack.length ? ['要先登记' + lack.length + ' 种' + (SO.type === 'ghost' ? '幽灵属性' : '') + '宝可梦：' + lack.slice(0, 6).map(name).join('、') + (lack.length > 6 ? ' 等' : '')] : [];
            // 只累计走到终点前实际开放的幽灵遭遇。重开时按该路段的最后一个野战节点定位。
            const best=[];
            for(let ch=0;ch<S.CHAPTERS.length;ch++){
              if(!playable(ch)||regionOfCh(ch)!==SO.region||S.CHAPTERS[ch].league)continue;
              let encounters=0,miss=1,last=null;
              for(const node of nodesOf(ch)){
                if(!node.wild||!farmNodeOpen(node,at))continue;
                const chance=poolAt(node,at).reduce((v,p)=>v+(p.on&&p.pct>0&&G.DEX[p.id]?.types?.includes(SO.type)?p.pct:0),0);
                if(!chance)continue;
                const fights=node.step.wild||1;
                encounters+=chance*fights;
                miss*=Math.pow(1-SO.rate*chance,fights);
                last={ch,st:node.step,encounters,p:1-miss};
                if(soulRouteOrder.includes(node.step.name))break;
              }
              if(last)best.push(last);
            }
            best.sort((a,b)=>soulOrder(a.st.name)-soulOrder(b.st.name)||b.encounters-a.encounters);
            byItem.set(SO.item, { key:SO.item,name:label(SO.item),spots:[],drop:{type:SO.type,rate:SO.rate,region:SO.region},
              quest:{have,need:SO.need,left:SO.need-have,per:'battle'},tour:false });
            for(const {ch,st,encounters,p} of best.slice(0,3)){
              spot(SO.item,ch,st,false,p,SO.once,need,[],{
                note:'每趟约遇 '+encounters.toFixed(1)+' 只野生幽灵属性宝可梦，击败后每只 '+Math.round(SO.rate*100)+'% 掉落灵魂，尚缺 '+(SO.need-have)+' 个',
                per:encounters*SO.rate
              });
            }
            if(!best.length)drop(SO.item,null,need[0]||'神奥暂无开放且能遇到幽灵属性宝可梦的路段');
          }
        }
        out.sort((a, b) => (b.sure - a.sure) || (b.p - a.p));
        // 同类反查：游戏里别的道具来源，逐类写清楚进没进清单、为什么
        const audit = [];
        const inPlan = (k) => byItem.has(k);
        const onRoad = (k) => S.CHAPTERS.some((c) => c.steps.some((st) => (st.kind === 'find' && st.item === k) || (st.loot && k in st.loot) || (st.questFind && st.questFind.item === k)));
        Object.entries((C.ELITE && C.ELITE.ITEMS) || {}).forEach(([k, v]) => audit.push({ key: k, name: label(k), src: '精英档奖励（' + name(v[0]) + ' 第 ' + v[1] + ' 档）', listed: false, why: '打赢那一档就给，由「精英」去打，不用跑章节' }));
        (C.SHOP || []).filter((x) => x.once).forEach((x) => audit.push({ key: x.id, name: label(x.id), src: '商店（先在路上捡到一次才上架）', listed: inPlan(x.id), why: inPlan(x.id) ? '路上那一次在清单里' : gifts[x.once] ? '路上那一次已领取，商店可买' : onRoad(x.id) ? '路上那一次见剔除' : '路上没有，第一件来自地下通道守卫掉落（不是一次性的），拿到后商店上架' }));
        ((C.UNDERGROUND && C.UNDERGROUND.LOOT && C.UNDERGROUND.LOOT.ITEMS) || []).filter((x) => x.guard && x.of).forEach((x) => audit.push({ key: x.of.join('/'), name: x.of.map(label).join('、'), src: '地下通道守卫掉落', listed: false, why: '不是一次性的，探险里随机掉' }));
        if (C.PHENOMENA && C.PHENOMENA.ITEM) audit.push({ key: 'phenomena', name: '现象里的道具', src: (C.PHENOMENA.REGIONS || []).join('、') + ' 的现象', listed: false, why: '不是一次性的，现象遭遇按 ' + Math.round(C.PHENOMENA.ITEM * 100) + '% 换成普通道具节点' });
        S.CHAPTERS.forEach((c, ch) => c.steps.forEach((st) => {
          if (st.kind === 'gift' && st.gift && st.gift.items) audit.push({ key: st.gift.key, name: st.gift.items.map(label).join(' / '), src: '礼物（' + chapterName(ch) + '）', listed: false, why: (st.gift.items.length > 1 ? '几选一，要玩家自己选' : '剧情里自动给') + (gifts[st.gift.key] ? '；已领取' : '') });
          if (st.needs) audit.push({ key: st.needs, name: label(st.needs), src: '「' + name(st.id) + '」要 ' + (st.needN || 1) + ' 个（' + chapterName(ch) + '）', listed: inPlan(st.needs), why: inPlan(st.needs) ? '来源在清单里' : gifts[st.once] ? '已经用掉了' : '来源见剔除' });
        }));
        // 每种道具：能去的排前面（路过就有的先，再按概率）；整张清单：神奇糖果放第一个，路上捡的蛋跟在后面，再是有能去的
        const items = Array.from(byItem.values()).map((it) => {
          it.spots.sort((a, b) => (b.ok - a.ok) || (b.sure - a.sure) || (b.p - a.p) || (a.ch - b.ch));
          const keys = new Set(it.spots.map((s) => s.once));
          // 能去的地方都要先换队伍：巡回时不去，只在点名时去
          const okS = it.spots.filter((s) => s.ok);
          if (okS.length && okS.every((s) => s.team)) it.tour = false;
          return Object.assign(it, { left: it.quest ? it.quest.left : keys.size, can: it.spots.some((s) => s.ok), sure: it.spots.some((s) => s.ok && s.sure), p: Math.max.apply(null, it.spots.filter((s) => s.ok).map((s) => s.p).concat([0])),
            shop: !!(C.SHOP || []).find((x) => x.id === it.key && x.once) });
        }).sort((a, b) => ((b.key === 'rare-candy') - (a.key === 'rare-candy')) || (!!b.egg - !!a.egg) || (b.can - a.can) || (b.sure - a.sure) || (b.p - a.p) || a.name.localeCompare(b.name));
        return { list: out, items, chapters: out.length, total: out.reduce((n, c) => n + c.items.length, 0), sure: out.reduce((n, c) => n + c.sure, 0), best: out[0] || null, skipped, audit };
      });
    }

    /* ---------- 收集洛托姆（稀有显现）：章节里带概率、带条件的固定遭遇（洛托姆的五种形态等） ----------
     * 游戏每走一趟这一章掷一次：没拿过、前置的种类登记过、昼夜对、那一步此刻的天气在名单里，再按 chance。
     * 这些形态的前置种类（caught）和它们的本体（FORMS.baseOf）自己的固定遭遇也列进来：游戏里没有 chance 的
     * 固定遭遇条件满足就每趟都出（chance 记 1，fixed = true），比如森之洋馆电视里的洛托姆本体。 */
    function apparList(at) {
      const adv = G.S.adv || {}, gifts = adv.gifts || {}, out = [];
      const roots = new Set();
      S.CHAPTERS.forEach((c) => c.steps.forEach((s) => {
        if (s.kind !== 'static' || !s.chance || !s.id) return;
        (s.caught || []).forEach((id) => roots.add(id));
        const base = safe(() => ns.FORMS.baseOf(s.id), null);
        if (base != null && base !== s.id) roots.add(base);
      }));
      S.CHAPTERS.forEach((c, ch) => c.steps.forEach((s, i) => {
        if (s.kind !== 'static' || !s.id || !(s.chance || roots.has(s.id))) return;
        const scene = safe(() => ns.SCENES.resolve(s, ch), null);
        const desc = Object.assign({}, s, { ch, indoor: s.indoor != null ? s.indoor : (scene ? scene.indoor : undefined) });
        const n = { key: 's' + ch + ':' + i, ch, desc, indoor: !!safe(() => D.indoorNode(desc), false) };
        const okAt = (ms, wx) => {
          const phase = clockAt(ms, () => safe(() => D.phase().key, ''));
          if (s.night && phase !== 'night') return false;
          if (s.day && phase === 'night') return false;
          return !s.skies || s.skies.includes(wx);
        };
        const need = (s.caught || []).map((id) => ({ id, name: name(id), ok: !!(G.S.dex || {})[id] }));
        const got = !!(s.once && gifts[s.once]) || safe(() => G.dexState(s.id), '') === 'caught';
        const open = playable(ch), ready = open && need.every((x) => x.ok) && !(s.needs && G.itemCount(s.needs) < (s.needN || 1)) && !(s.after && !gifts[s.after]);
        const nowOn = okAt(at, weatherAt(n, at));
        // 窗口开着的话开到几点（游戏时钟，最多看 48 小时）
        const until = nowOn ? untilOff((ms) => okAt(ms, weatherAt(n, ms)), at, 48 * HOUR, HOUR) : null;
        let next = null;
        if (!nowOn) {
          const start = Math.floor(at / HOUR) * HOUR;
          for (let h = 1; h <= 96 && !next; h++) { const ms = start + h * HOUR; if (okAt(ms, weatherAt(n, ms))) next = ms; }
        }
        out.push({
          id: s.id, name: name(s.id), ch, chapter: chapterName(ch), place: place(s.name), region: regionOfCh(ch), chance: s.chance || 1, fixed: !s.chance, once: s.once || null,
          item: s.needs ? { key: s.needs, name: itemLabel(s.needs), need: s.needN || 1, have: safe(() => G.itemCount(s.needs), 0) } : null,
          skies: (s.skies || []).map((k) => condInfo(k).name), day: !!s.day, night: !!s.night, need, got, open, ready, now: ready && nowOn, window: nowOn, next, until,
          battles: battlesOf(ch),
        });
      }));
      // 本体（固定遭遇）排在前面：形态都要先登记它
      return out.sort((a, b) => (b.fixed - a.fixed));
    }
    function apparitions() { return onCopy(() => ({ at: now(), list: apparList(now()) })); }

    /* ---------- 形态：图鉴号相同、样子不同的那些（洛托姆、阿尔宙斯、四季鹿……） ---------- */
    function forms() {
      return onCopy(() => {
        const at = now(), idx = index(), F = ns.FORMS, appar = apparList(at);
        const fam = new Map();
        for (const id of Object.keys(G.DEX).map(Number)) {
          const base = safe(() => F.baseOf(id), id);
          if (base == null || base === id || !G.DEX[base]) continue;
          if (!fam.has(base)) fam.set(base, []);
          fam.get(base).push(id);
        }
        const ownedIds = new Set(safe(() => G.allMons(), []).map((m) => m.id));
        const apparById = new Map(appar.map((a) => [a.id, a]));
        const row = (id) => {
          const state = safe(() => G.dexState(id), 'unknown');
          const ap = apparById.get(id) || null;
          return { id, name: name(id), label: safe(() => t(F.label(id)), '') || '', state, owned: ownedIds.has(id), appar: ap,
            how: state === 'caught' ? null : safe(() => howToGet(id, idx, at), null), other: safe(() => otherSources(id), []) };
        };
        const list = Array.from(fam.entries()).map(([base, ids]) => {
          const rows = [row(base)].concat(ids.sort((a, b) => a - b).map(row));
          return { base, name: name(base), region: safe(() => G.regionOfDex(base).key, null), have: rows.filter((r) => r.state === 'caught').length, total: rows.length, rows };
        }).sort((a, b) => (D2(a.base) - D2(b.base)));
        const conds = {};
        const addCond = (k) => { if (k && !conds[k]) conds[k] = condInfo(k); };
        list.forEach((fam) => fam.rows.forEach((r) => { const w = r.how && ((r.how.src && r.how.src.when) || r.how.when); if (w) w.forEach(addCond); }));
        return { at, list, appar, conds };
      });
    }
    const D2 = (id) => (G.DEX[id] && G.DEX[id].num) || id;

    /* ---------- 异色排行：缺的异色里，哪些最容易 ----------
     * 野外：占比 × 每球捕获率 × 这个地区的异色率 → 平均要打多少场那条路线的野生战斗。
     * 进化：手里已经有它前一形态的异色，进化就有。 */
    function shinyRank() {
      return onCopy(() => {
        const idx = index(), out = [];
        const shinyIds = new Set(safe(() => G.allMons(), []).filter((m) => m.shiny).map((m) => m.id));
        const openKeys = new Set(regionsOpen().filter((x) => x.open).map((x) => x.key));
        const regs = S.REGIONS.filter((r) => r.key && r.dex && openKeys.has(r.key));
        for (const region of regs) {
          for (const id of safe(() => G.regionDexIds(region), [])) {
            if (haveIt(id, true)) continue;
            const prev = G.PREVO[id];
            if (prev && prev.from && shinyIds.has(prev.from)) { out.push({ id, name: name(id), kind: 'evolve', from: prev.from, fromName: name(prev.from), battles: 0, on: true }); continue; }
            const cp = catchProb(id);
            let best = null;
            for (const s of idx.by.get(id) || []) {
              if (!s.open || !(s.pct > 0) || !(cp > 0)) continue;
              const rate = s.pct * cp * safe(() => G.shinyRate(regionOfCh(s.n.ch)), C.SHINY_RATE);
              const battles = Math.ceil(1 / rate);
              if (!best || (s.on && !best.on) || (s.on === best.on && battles < best.battles)) best = { battles, on: !!s.on, ch: s.n.ch, chapter: chapterName(s.n.ch), place: s.n.name, pct: s.pct };
            }
            if (best) out.push(Object.assign({ id, name: name(id), kind: 'wild' }, best));
          }
        }
        out.sort((a, b) => (a.kind === 'evolve' ? -1 : 0) - (b.kind === 'evolve' ? -1 : 0) || (b.on - a.on) || (a.battles - b.battles));
        return { list: out, rate: C.SHINY_RATE, secPerBattle: Math.round(6 * C.ACTION_MS / Math.max(1, safe(() => A.speed(), 1)) / 100) / 10 };
      });
    }

    // 选路与试抓使用独立的存档副本。每次原生捕获都从同一份原始存档开始。
    function prepareFlash78(options,seq,time,regionInfo){
      const state=G.S,a=A.ensure(),id=+options.seek67,trade=id===-1,want=trade?+options.want75||0:0;
      const out={id,seq,time,rows:[],count:0,trade,want};
      const stop=why=>({...out,why});
      const W=ns.WorldTrade,cap=options.capture75;
      if(!state.team?.length||!cap?.on||!a.capture?.on||!G.hasRoom())
        return stop(!state.team?.length?'请先组成冒险队。':!cap?.on||!a.capture?.on?'请先开启游戏自动捕获。':'电脑已满，请先留出空位。');
      if(!A.tryCapture||!A.catchProb||!A.catchCtx)return stop('暂时无法使用游戏原生捕获流程。');
      if(trade&&!W?.delayMin)return stop('当前游戏未提供交换需求规则。');
      const eligible=new Set(S.REGIONS.filter(x=>x.open&&x.dex).map(x=>G.regionOfDex(x.dex[0])));
      const targetOK=m=>m&&!m.legendary&&!m.mythical&&!m.unique&&!m.mega&&eligible.has(G.regionOfDex(m.id))&&
        G.shinyTradeOk(m.id)&&G.questTrade(m.id,true)&&(!state.link||G.onSideWild(m.id,state.link.side));
      if(want&&!targetOK(G.DEX[want]))return stop('想换回的物种不符合当前交换条件。');
      const missing=[[],[],[]],all=[[],[],[]];
      if(trade&&!want)for(const m of ns.POKEDEX){
        if(m.id>=10000||!targetOK(m))continue;
        const i=G.tierIndex(m.id);
        if(!all[i]||!Number.isFinite(W.score(m.id)))continue;
        all[i].push(m.id);
        if(!G.shinyGot(m.id))missing[i].push(m.id);
      }
      if(trade&&!want&&!all.some(l=>l.length))return stop('当前没有符合交换条件的目标。');
      const chapters=trade?S.CHAPTERS.map((_,i)=>i):[...new Set((index().by.get(id)||[]).filter(x=>x.open&&x.on).map(x=>x.n.ch))];
      const start=Math.max(seq,+options.min67||0),ks=[],routes=[];
      for(let k=start;k<start+131072&&out.count<48;k++){
        const roll=G.fixedRoll('wild',k);
        if(roll>=C.SHINY_RATE*4)continue;
        out.count++;
        const needed=Math.max(...[0,1,2,3].map(i=>G.fixedRoll('wildcatch',k,i)));
        if(needed<Math.pow(C.CAPTURE_MAX,.25))ks.push({k,roll,needed});
      }
      for(const ch of chapters){
        const reg=regionOfCh(ch),info=regionInfo.find(r=>r.key===reg);
        if(!info||!playable(ch)||S.CHAPTERS[ch].league||!nodesOf(ch).some(x=>x.wild))continue;
        state.road=null;state.wildN=seq;
        Object.assign(a,{event:null,zone:null,tower:null,league:null,battle:null,pending:null,loops:[]});
        booted.env.setRandom(G.awayDice('flash67|'+ch+'|'+seq));
        try{
          A.buildChapter(ch,true);
          if(a.chapter!==ch)continue;
          let j=0;
          const tested=new Set();
          for(const [i,node] of a.nodes.entries()){
            if(node.type!=='wild'||node.event||node.megaRaid)continue;
            const offset=j++;
            if(node.way||node.phenom||node.roamer)continue;
            const next=a.nodes.slice(i+1).find(v=>v.type==='wild'&&!v.event&&!v.megaRaid);
            const rk=JSON.stringify([node.name,node.lv,node.areas]);
            const flexible=!!next&&!next.phenom&&!next.way&&!next.roamer&&JSON.stringify([next.name,next.lv,next.areas])===rk;
            if(tested.has(rk))continue;
            tested.add(rk);
            routes.push({ch,reg,chapter:chapterName(ch),loc:place(node.name),raw:node.name,offset,flexible,mult:info.mult,nodes:a.nodes,i});
          }
        }finally{booted.env.setRandom(null);}
      }
      return {out,ks,routes,cap,missing,all};
    }

    function demand78(m,ctx){
      const {want}=ctx.out,tier=G.tierIndex(m.id);
      if(!ctx.all[tier]||want&&G.tierIndex(want)!==tier||G.tradeBlock(m)||
          G.S.link&&!G.onSideWild(m.id,G.S.link.side))return null;
      const targets=want?[want]:ctx.missing[tier].length?ctx.missing[tier]:ctx.all[tier];
      let high=0,good=0,n=0;
      for(const x of targets){
        if(m.id===x)continue;
        const d=ns.WorldTrade.delayMin(m,x);
        n++;
        if(d!=null&&d<=20)good++;
        if(d!=null&&d<=5)high++;
      }
      const grade=n&&high*2>=n?3:n&&good*2>=n?2:0;
      return grade?{grade,high,good,n,quality:(2*high+good)/n,all:!want&&!ctx.missing[tier].length}:null;
    }
    // 比较捕获时的真实单球率，不用进化形态的捕获率。只有相同概率才比较需求。
    const priority79=(a,b)=>(b.prob??0)-(a.prob??0)||b.grade-a.grade;
    const tradeOrder78=(a,b)=>priority79(a,b)||b.quality-a.quality||a.items78-b.items78||a.path78.length-b.path78.length||a.train78-b.train78;

    // 只向前走可选的进化分支。每一步都用实际捕获到的个体检查等级上限、道具、阻塞和交换资格。
    function offer78(mon,ctx){
      const caught=mon.id,level=mon.level,used=new Map(),choices=[];
      function visit(path){
        const score=demand78(mon,ctx);
        if(score)choices.push({...score,offer78:mon.id,path78:path,items78:path.filter(x=>x.item).length,train78:mon.level-level});
        const from=mon.id,at=mon.level;
        if(!ns.EVOLUTIONS[from]?.length)return;
        const cap=Math.max(at,G.capFor(mon));
        const raised={...mon,level:cap};
        const branches=[...G.levelEvolutions(raised),...G.itemEvolutions(mon),G.flipEvolution(raised)].filter(Boolean);
        for(const edge of branches){
          const to=edge.to,item=edge.item,n=used.get(item)||0;
          if(!G.DEX[to]||to===caught||path.some(x=>x.to===to)||item&&G.itemCount(item)<=n)continue;
          // 未生成的个体标识无法保证性别或花纹分支，避免凭试算标识选定形态。
          if((ns.FORMS?.baseOf?.(to)??to)===666||ns.FORMS?.LIST?.some(f=>f.female&&(f.base===to||f.id===to)))continue;
          mon.id=to;mon.level=Math.max(at,edge.level||0);
          if(item)used.set(item,n+1);
          try{visit([...path,{to,level:edge.level,item,flip:!!C.FLIP_EVOLUTIONS?.[to]}]);}
          finally{mon.id=from;mon.level=at;if(item)used.set(item,n);}
        }
      }
      visit([]);
      return choices.sort(tradeOrder78)[0]||null;
    }

    // 战斗序号决定投球判定。撤掉副本里的临时捕获加成，拒绝自动换糖、跳过和未真正入库的情况。
    function trial78(candidate,ctx){
      return onCopy(()=>{
        const s=G.S,a=A.ensure(),{route,node,mon,rate}=candidate,{ch,k}=route;
        G.enterRegion(S.regionOf(ch).key);
        s.buffs={...s.buffs,capture:null};s.road=null;s.wildN=k+1;
        Object.assign(a,{chapter:ch,nodes:[node],node:0,event:null,zone:null,league:null,tower:null,pending:null,
          capture:{...a.capture,...ctx.cap},battle:{kind:'wild',wk:k,rate,enemies:[mon]}});
        if(!a.capture?.on||!G.hasRoom()||s.mons.some(m=>m.uid===mon.uid))return null;
        const event=A.tryCapture({...mon});
        if(!event?.success||event.type!=='capture'||event.candy||!event.ball||event.enemy?.uid!==mon.uid)return null;
        const got=s.mons.find(x=>x.uid===mon.uid&&x.id===mon.id&&x.shiny&&x.wk===k);
        if(!got)return null;
        const score=ctx.out.trade?offer78(got,ctx):{grade:0,quality:0,offer78:got.id,path78:[],items78:0,train78:0};
        if(!score)return null;
        return {...route,...score,prob:event.prob,ids:[got.id],safe75:true,retained78:true};
      });
    }

    function track78(ctx){
      const {out,ks,routes}=ctx,{trade,id,seq}=out;
      // 指定交换时可提前排除整条进化链都达不到目标稀有度的物种。
      const tier=out.want?G.tierIndex(out.want):null,possible=new Map();
      function canOffer(species){
        if(tier===null)return true;
        if(!possible.has(species)){
          const seen=new Set([species]);
          for(const n of seen){
            for(const e of ns.EVOLUTIONS[n]||[])if(G.DEX[e.to])seen.add(e.to);
          }
          possible.set(species,[...seen].some(n=>n!==out.want&&G.tierIndex(n)===tier));
        }
        return possible.get(species);
      }
      for(const {k,roll,needed} of ks){
        const previous=trade?out.rows[0]:null;
        const candidates=onCopy(()=>{
          const s=G.S,a=A.ensure(),hits=[];
          s.buffs={...s.buffs,capture:null};
          Object.assign(a,{event:null,zone:null,tower:null,league:null,pending:null,loops:[]});
          try{
            for(const {nodes,i,...route} of routes){
              const {ch,offset,mult}=route;
              if(k-offset<seq||roll>=mult*C.SHINY_RATE)continue;
              G.enterRegion(S.regionOf(ch).key);
              s.road=null;
              let mon=null,rate,good=true;
              for(const mark of [.000001,.999999,.82,.51,.94]){
                let first=true;const dice=G.awayDice('stage75|'+k+'|'+ch+'|'+mark);
                booted.env.setRandom(()=>{if(first){first=false;return mark;}return .5+.49*dice();});
                Object.assign(a,{chapter:ch,nodes,node:i,battle:null,pending:null});s.wildN=k;
                const event=A.step().find(v=>v.type==='battleStart'&&v.kind==='wild');
                const m=a.battle?.enemies?.find(x=>x.shiny&&x.wk===k);
                if(!event||event.roam||!m||a.battle.wk!==k||m.veiled||m.mask||(!trade&&m.id!==id)||!canOffer(m.id)||
                   (mon&&(m.id!==mon.id||a.battle.rate!==rate))){
                  good=false;break;
                }
                const prob=A.catchProb(A.catchCtx(m));
                if(!(needed<Math.pow(prob,.25))||(previous&&(prob<previous.prob||prob===previous.prob&&previous.grade===3))){
                  good=false;break;
                }
                if(!mon||m.level<mon.level)mon={...m};
                rate=a.battle.rate;
              }
              if(good&&mon)hits.push({route:{...route,id:mon.id,k,entry:k-offset,level:mon.level},mon,rate,node:nodes[i]});
            }
          }finally{booted.env.setRandom(null);}
          return hits;
        });
        const rows=candidates.map(c=>trial78(c,ctx)).filter(Boolean).sort((a,b)=>
          tradeOrder78(a,b)||
          Number(b.flexible)-Number(a.flexible)||a.offset-b.offset);
        if(trade){
          // 每个闪位只能去一处。跨闪位同率同档保留较近的一次，到达两项上限才提前结束。
          if(rows.length&&(!previous||priority79(rows[0],previous)<0))out.rows=rows;
          if(out.rows[0]?.prob>=C.CAPTURE_MAX&&out.rows[0].grade===3)break;
        }else{
          out.rows.push(...rows);
          if(out.rows.length>=3)break;
        }
      }
      if(!out.rows.length)out.why=trade?'没有试抓入库且达到有需求的路线。':'没有试抓入库的稳定路线。';
      return out;
    }

    // 仅在引擎副本内预演各章节的普通野外遭遇，不触碰正在玩的页签。
    function wildGuide(options={}) {
      const result=onCopy(() => {
        // ensure 会重建捕获默认值，先取实际配置，不能把玩家关掉的选项在试算中打开。
        const current=G.S.adv?.capture?{...G.S.adv.capture}:null;
        const state = G.S, a = A.ensure(), time = now();
        if (!state.trainer || !state.trainer.id || !state.trainer.since) throw Error('尚未读到训练家标识');
        const base67 = Number.isSafeInteger(state.wildN) ? state.wildN : Math.floor(+state.stats?.battles || 0);
        const seq=options.seek67&&a.battle?.kind==='wild'&&a.battle.wk===base67-1&&
          !a.battle.enemies?.some(m=>m.shiny)?a.battle.wk:base67;
        const owned = new Set([...G.ownedMons(), ...(G.tradingMons?.() || [])].filter(m=>m?.shiny).map(m=>m.id));
        const rates = [1, 2, 4].map(mult=>({mult,rate:Math.min(1,C.SHINY_RATE*mult),hits:[]}));
        for(let i=0;i<65536 && rates[0].hits.length<5;i++) {
          const roll=G.fixedRoll('wild',seq+i);
          for (const r of rates) if (roll<r.rate && r.hits.length<5) r.hits.push(i+1);
        }
        const step=Math.max(1,Math.min(5,Math.floor(+options.step||1)));
        const trials=[6,20,40].includes(+options.trials)?+options.trials:20;
        const preview=['on','off'].includes(options.preview)?options.preview:'live';
        const active=G.buff('shiny')?.until||null,original=G.buffMult('shiny');
        // 只在已复制的存档内比较两种假设。不会使用背包中的树果。
        if(preview!=='live'){
          const key=Object.keys(C.BUFF_BERRIES||{}).find(k=>C.BUFF_BERRIES[k].family==='shiny');
          if(!key)throw Error('没有找到本版本的异色树果规则。');
          (state.buffs||={}).shiny=preview==='off'?null:{key,until:time+3600000,side:state.link?.side};
        }
        const regionInfo=regionsOpen().filter(r=>r.open).map(r=>{
          const mult=G.shinyRate(r.key)*G.buffMult('shiny')/C.SHINY_RATE;
          const distance=rates.find(x=>x.mult===mult)?.hits[step-1] || null;
          return {key:r.key, name:r.name, mult, distance};
        });
        if(options.seek67){
          const capture75={...a.capture,...current,...options.capture75};
          if(current?.on===false)capture75.on=false;
          return prepareFlash78({...options,capture75},seq,time,regionInfo);
        }
        const rows=[],unique=new Map();
        const home=a.chapter;
        let skipped=0, checked=0;
        if(!state.team?.length) return {time,seq,rates,regionInfo,rows,home,active,noTeam:true,step,preview,original,trials};
        const team=state.team.slice();
        for (let ch=0;ch<S.CHAPTERS.length;ch++) {
          const info=regionInfo.find(r=>r.key===regionOfCh(ch));
          if (!info?.distance || !playable(ch) || !nodesOf(ch).some(x=>x.wild)) continue;
          try {
            state.road=null;state.team=team.slice();
            Object.assign(a,{event:null,zone:null,tower:null,league:null,battle:null,pending:null,loops:[]});
            booted.env.setRandom(G.awayDice('guide-map|'+ch+'|'+seq));
            try { A.buildChapter(ch,true); } finally { booted.env.setRandom(null); }
            if(a.chapter!==ch) continue;
            const routes = new Set(), target=seq+info.distance-1;
            for (const [i,node] of a.nodes.entries()) {
              if(node?.type!=='wild'||node.event||node.way||node.phenom||node.megaRaid) continue;
              const rk=JSON.stringify([node.name,node.lv,node.areas]);
              if(routes.has(rk))continue;
              routes.add(rk);
              // 同一闪位可抽中不同进化阶段。仅为副本提供可复现的样本，不改页面随机数或存档。
              const rnd=G.awayDice('guide-v1|'+target+'|'+ch+'|'+rk);
              // 分层取样，确保每个随机维度都覆盖完整范围。进化分支常见 70 / 25 / 5，少量随机重复容易漏掉末段。
              const schedules=[];
              let cursor=0;
              const draw=()=>{
                const dim=cursor++;
                if(!schedules[dim]){
                  const values=Array.from({length:trials},(_,j)=>(j+rnd())/trials);
                  for(let i=values.length-1;i>0;i--){
                    const j=Math.floor(rnd()*(i+1));
                    [values[i],values[j]]=[values[j],values[i]];
                  }
                  schedules[dim]=values;
                }
                return schedules[dim].pop()??rnd();
              };
              booted.env.setRandom(trials>=20?draw:rnd);
              try {
                checked++;
                for(let rep=0;rep<trials;rep++){
                  cursor=0;
                  Object.assign(a,{battle:null,pending:null,node:i});
                  state.wildN=target;
                  const evt=A.step().find(v=>v.type==='battleStart'&&v.kind==='wild');
                  const mon=evt?.enemy;
                  if(!mon?.id || !mon.shiny || evt.roam || a.battle?.wk!==target){skipped++;continue;}
                  const id=mon.id, k=ch+'|'+rk+'|'+id;
                  if(unique.has(k)){unique.get(k).hits++;continue;}
                  const threshold=Math.pow(Math.min(C.CAPTURE_MAX,G.DEX[id].captureRate*C.CAPTURE_BONUS/255),.25);
                    const rollsPass75=[0,1,2,3].every(j=>G.fixedRoll('wildcatch',target,j)<threshold);
                    const item={ch,loc:place(node.name),region:info.key,id,level:mon.level,rollsPass75,owned:owned.has(id),registered:!!state.dex?.[id]?.shiny,distance:info.distance,mult:info.mult,hits:1,trials};
                  unique.set(k,item);rows.push(item);
                }
              } finally {booted.env.setRandom(null);}
            }
          } catch(e) { skipped++; }
        }
        rows.sort((x,y)=>x.distance-y.distance || +x.owned-+y.owned || y.hits-x.hits || x.ch-y.ch);
        return {time,seq,rates,regionInfo,rows,home,active,original,trials,step,preview,checked,skipped};
      });
      return result.ks?track78(result):result;
    }

    // 按当前已有的普通/异色与共享掉落池继续推演。距离以有效判定次数计算，不是经过的战斗数。
    function spotDry70(key){
      const b=G.S.mega||{};
      return Math.max(0,Math.floor(+(b.qd?.[key]??((ns.Mega.found(key,false)||ns.Mega.found(key,true))?0:b.q?.[key]))||0));
    }
    const spotRate70=miss=>Math.min(1,ns.Mega.SPOT_RATE+(ns.MegaChapters?.gemChance?Math.max(0,miss+1-30)*.005:0));
    function colourForecast(key,drop,spot,raid){
      const M=ns.Mega,bag=G.S.mega||{}, own=(k,c)=>!!M.found(k,!!c), marks=[null,null], limit=8000;
      if(own(key,0)&&own(key,1))return marks;
      if(raid){
        const start=Math.max(0,Math.floor(+bag.r?.[key]||0));
        const cfg=C.MEGA_CHAPTER,pity=cfg.PITY,dry=bag.dry?.[key];
        const misses=[dry?.n??start,dry?.s??Math.floor(start*cfg.SHINY)];
        const held=[own(key,0),own(key,1)];
        for(let n=0;n<limit;n++){
          if((raid.shiny||held[0])&&held[1])break;
          const c=+(!!raid.shiny||!!(pity&&held[0])||G.fixedRoll('mraid:'+key,start+n,0)<cfg.SHINY);
          if(held[c])continue;
          const extra=!pity||raid.gem!=null?0:Math.max(0,misses[c]+1-(c?pity.SHINY_FROM:pity.FROM))*(c?pity.SHINY_STEP:pity.STEP);
          if(G.fixedRoll('mraid:'+key,start+n,1)>=Math.min(1,(raid.gem??cfg.GEM)+extra)){misses[c]++;continue;}
          held[c]=true;marks[c]=n+1;
        }
        return marks;
      }
      if(!drop&&!spot)return marks;
      const tag=drop?(drop.tag||drop.gem):key, dest=drop?'gem:':'spot:';
      const start=Math.max(0,Math.floor(+(drop?bag.n?.[tag]:bag.q?.[tag])||0));
      let dry=spot?spotDry70(key):0;
      const group=[].concat(drop?.gem||key).map(k=>({k,held:[own(k,0),own(k,1)]}));
      if(spot&&bag.wait&&Object.hasOwn(bag.wait,key)){
        const c=+!!bag.wait[key];group[0].held[c]=true;marks[c]=0;
      }
      for(let n=0;n<limit;n++){
        if(group.find(x=>x.k===key).held.every(Boolean))break;
        const roll=j=>G.fixedRoll(dest+tag,start+n,j);
        if(roll(0)>=(spot?spotRate70(dry):drop.rate)){dry++;continue;}dry=0;
        const choices=group.filter(x=>!x.held.every(Boolean));
        if(!choices.length)break;
        const item=drop?choices[Math.min(choices.length-1,Math.floor(roll(1)*choices.length))]:choices[0];
        const c=+(item.held[0]||!item.held[1]&&roll(drop?2:1)<M.SHINY_FIRST);
        item.held[c]=true;
        if(item.k===key)marks[c]=n+1;
      }
      return marks;
    }


    // 当前判定和下一段时间共用游戏的昼夜、天气和出现表。所有计算都在存档副本里进行。
    function farmNodeOpen(node,at){
      if(!tideOk(node,at))return false;
      const k=node.step;
      return !(k.day||k.night)||clockAt(at,()=>D.phase().key==='night')===!!k.night;
    }
    function farmWeather(node,when,at){
      if(!when)return true;
      if(node.indoor)return false;
      const phase=clockAt(at,()=>D.phase().key);
      return (phase==='morning'?'day':phase)===when||weatherAt(node,at)===when||clockAt(at,()=>D.season?.().key)===when;
    }
    const onRoute=(r,places)=>!places?.length||places.includes(r.reg+':'+r.raw)||places.includes(r.raw)||places.includes(r.reg+':*');
    const hasEncounter=(n,at,ids)=>poolAt(n,at).some(p=>p.on&&p.pct>0&&ids.includes(p.id));
    const spotBase=m=>ns.FORMS.baseOf(m.id)||m.id;
    function spotMembers(s,spot,opts={}){
      const onTeam=(s.team||[]).map(uid=>G.getMon(uid)).filter(Boolean);
      const active=m=>s.team.includes(m.uid),held=new Set(opts.reserved65||[]);
      const ready=m=>!G.can(m,'adventure')&&!s.candy?.run?.mons?.some(z=>z.src===m.uid)&&
        !held.has(String(m.uid));
      const compare=(x,y)=>G.rankOf(y)-G.rankOf(x)||Number(!!y.shiny)-Number(!!x.shiny)||
        Number(active(y))-Number(active(x))||y.level-x.level||String(x.uid).localeCompare(String(y.uid));
      const members=[];
      for(const id of spot.team){
        const pool=s.mons.filter(m=>spotBase(m)===id&&ready(m)).sort(compare);
        const fixed=(opts.swap===false||opts.preview65)&&pool.find(active);
        const legal=pool.find(m=>!G.isMegaMon(m)||![...onTeam,...members].some(v=>v&&v.uid!==m.uid&&G.isMegaMon(v)));
        members.push(fixed||legal||pool[0]);
      }
      const missing=members.filter(m=>m&&!s.team.includes(m.uid));
      const clash=onTeam.filter(m=>G.isMegaMon(m)).length+missing.filter(m=>G.isMegaMon(m)).length>1;
      return {onTeam,members,missing,clash};
    }
    // 一个地点只判定第一项合格定点，冷却中的前一项也会截住同地点的下一项。
    function priorSpot(s,spot,n,extra,at){
      const M=ns.Mega,party=new Set([...(s.team||[]).map(uid=>G.getMon(uid)).filter(Boolean),...extra].map(spotBase));
      for(const f of M.SPOTS){
        if(f.gem===spot.gem)break;
        if(f.at!==spot.at||Object.hasOwn(s.mega?.wait||{},f.gem)||M.found(f.gem,false)&&M.found(f.gem,true))continue;
        if(f.team.every(x=>party.has(x))&&farmWeather(n,f.when,at))return f.gem;
      }
      return '';
    }
    function farmWindow(row,test,at){
      const base=Math.floor(at/SLOT)*SLOT;
      for(let j=0;j<=72;j++){
        const ms=j===0?at:base+j*SLOT;
        const ready=test(ms);
        if(j===0)row.openNow=!!ready;
        if(ready){
          if(row.window==null){
            row.window=ms;
            if(typeof ready==='object')row.place={ch:ready.ch,loc:ready.node.name};
          }
        }else if(row.window!=null){
          row.until=ms;break;
        }
      }
    }
    function fieldWindow(row,scene,drop,spot,s,at,open,options){
      const locs=spot?[spot.at]:drop.at;
      let dest=scene.filter(z=>z.open&&onRoute(z,locs)&&(spot||z.node.wild));
      row.unlocked=!!dest.length;
      if(spot){
        const {members,missing,clash}=spotMembers(s,spot,options);
        row.required.forEach((q,i)=>{
          const m=members[i];q.available=!!m;q.party=!!m&&s.team.includes(m.uid);
          if(m)q.pick65={id:m.id,rank:G.rankOf(m),level:m.level,shiny:!!m.shiny};
          q.hasShiny65=s.mons.some(x=>spotBase(x)===q.id&&x.shiny);
        });
        row.clash=clash;
        row.sync=members.every(Boolean)&&!missing.length&&spot.team.some(id=>!G.teamMons().some(m=>spotBase(m)===id));
        if(row.waiting){row.wait=0;row.openNow=true;return;}
        if(dest[0])row.blocker=priorSpot(s,spot,dest[0].node,missing,at);
      }
      if(!open||!row.unlocked||row.full)return;
      if(!locs?.length){
        // 没有地图限制时，候选池包含在其他时段才会出现的种类。
        const withSpecies=dest.filter(z=>poolAt(z.node,at).some(p=>drop.fam.includes(p.id)));
        if(withSpecies.length)dest=withSpecies;
      }
      const extra=spot?spotMembers(s,spot,options).missing:[];
      farmWindow(row,ms=>dest.find(z=>farmNodeOpen(z.node,ms)&&farmWeather(z.node,(drop||spot).when,ms)&&
        (spot?!priorSpot(s,spot,z.node,extra,ms):hasEncounter(z.node,ms,drop.fam))),at);
    }

    function stoneGuide(options={}) {
      const keys=(ns.Mega?.GEMS||[]).map(x=>x.key);
      const book=farmGuide({keys,swap:true,route:options.route,reserved65:options.reserved65,preview65:options.swap===false});
      const routes=new Map(book.entries.map(x=>[x.key,x]));
      return onCopy(() => {
        const M=ns.Mega, Q=ns.MegaChapters, time=now(), s=G.S, vault=s.mega||{};
        if(!M?.GEMS?.length || !Q?.RAIDS) throw Error('当前游戏未开放超级石资料');
        const done=G.regionDone('kalos'), scene=[], gate=done&&!!M.open?.();
        const own=new Set(G.ownedMons().map(m=>ns.FORMS.baseOf(m.id) || m.id));
        const label=k=>k ? t(D.cond(k)?.name || k) : '';
        for(let ch=0;ch<S.CHAPTERS.length;ch++)for(const r of nodesOf(ch)){
          const reg=regionOfCh(ch);
          scene.push({ch,reg,node:r,open:playable(ch),raw:r.step.name,text:r.name});
        }
        const locOf=raw=>{
          const a=scene.filter(x=>x.reg+':'+x.raw===raw||x.raw===raw);
          return a.length ? a.map(x=>({ch:x.ch,loc:x.text,open:x.open})) : [{loc:place(raw.split(':').pop())}];
        };
        const next=(id,count,rate,sub,other)=>{
          for(let i=0;i<8000;i++){
            if(G.fixedRoll(id,count+i,sub)<rate) return {distance:i+1,...other(j=>G.fixedRoll(id,count+i,j))};
          }
          return null;
        };
        const rows=M.GEMS.map(({key,mega})=>{
          const norm=M.found(key,false), shiny=M.found(key,true), full=norm&&shiny;
          const drop=M.DROPS.find(x=>[].concat(x.gem).includes(key));
          const spot=M.SPOTS.find(x=>x.gem===key);
          const raid=Q.RAIDS.find(x=>x.key===key);
          const base=ns.FORMS.baseOf(mega);
          const o={key,id:mega,base,norm,shiny,full,source:'其他',locations:[]};
          if(raid){
            const ch=Q.chapterOf(key), rNode=Q.node(key);
            if(raid.shiny){
              o.shinyRaid=true;
              o.hint=key==='lucarionite'?'本团体战只给异色石。普通石来自卡洛斯主线赠礼。':'该团体战仅有异色奖励。';
            }
            o.source='章节团体战';o.when=label(raid.when);o.on=!!Q.active(key);
            o.locations=[{ch,loc:place(rNode?.name||raid.at[0]),open:playable(ch)}];
            o.unlocked=playable(ch);
            if(gate&&o.unlocked&&!(raid.shiny&&shiny))farmWindow(o,ms=>clockAt(ms,()=>!!Q.active(key)),time);
            const cnt=+vault.r?.[key]||0;
            o.attempts=cnt;
            o.nextShiny=!!raid.shiny||!!(Q.gemChance&&norm)||G.fixedRoll('mraid:'+key,cnt,0)<C.MEGA_CHAPTER.SHINY;
            o.rate=Q.gemChance?Q.gemChance(key,o.nextShiny):raid.gem??C.MEGA_CHAPTER.GEM;
            o.boosted=o.rate>(raid.gem??C.MEGA_CHAPTER.GEM);
          }else if(drop){
            o.source='野外';o.when=label(drop.when);o.rate=drop.rate;
            o.family=drop.fam;o.locations=(drop.at||[]).flatMap(locOf);
            const group=[].concat(drop.gem).filter(k=>!(M.found(k,false)&&M.found(k,true)));
            const id=drop.tag||drop.gem; o.attempts=+vault.n?.[id]||0;
            if(!full&&group.length)o.next=next('gem:'+id,o.attempts,drop.rate,0,roll=>{
              const k=group[Math.min(group.length-1,Math.floor(roll(1)*group.length))];
              return {key:k,shiny:M.found(k,false)||(!M.found(k,true)&&roll(2)<M.SHINY_FIRST)};
            });
          }else if(spot){
            o.source='定点';o.when=label(spot.when);o.rate=spotRate70(spotDry70(key));o.boosted=o.rate>M.SPOT_RATE;o.locations=locOf(spot.at);
            o.required=spot.team.map(id=>({id,own:own.has(id)}));o.attempts=+vault.q?.[key]||0;
            const ago=(s.stats?.battles||0)-vault.qb?.[key];
            if(ago>=0&&ago<M.SPOT_GAP)o.wait=M.SPOT_GAP-ago;
            const [reg,title]=spot.at.split(':');
            o.waiting=!!M.waitingAt?.(title,reg)?.includes(key);

          }else if(C.UNDERGROUND.MEGA_STONES?.KEYS?.includes(key)){
            o.hint='卡洛斯联盟后开启至尊晶洞，有机会额外获得。';
          }else if(key==='alakazite')o.hint='游戏城奖品柜台';
          else if(key==='kangaskhanite')o.hint='在培育屋孵出袋兽，颜色跟随孵出的个体。';
          else {
            const goal=M.goalOf(key,false);
            if(goal){
              o.hint=({tower:'对战塔最高层',rank:'同色个体的最高星级',births:'培育屋孵化进度'})[goal.kind]||'目标';
              o.progress=[goal,M.goalOf(key,true)].map(g=>g?[g.n,g.need]:null);
            }
          }
          if(spot||drop)fieldWindow(o,scene,drop,spot,s,time,gate,options);
          if(drop||spot||raid){
            o.forecast=colourForecast(key,drop,spot,raid);
            const r=routes.get(key);
            o.route=r?{ch:r.ch,chapter:r.chapter,options:r.routes,kind:r.kind,pace:r.pace,value:r.value,wait:r.wait,missing:r.missing?.length||0}:null;
          }
          return o;
        });
        rows.sort((x,y)=>+!!y.waiting-+!!x.waiting || +x.full-+y.full || +!!y.on-+!!x.on ||
          (x.window||Infinity)-(y.window||Infinity) || (x.next?.distance||Infinity)-(y.next?.distance||Infinity));
        return {time,done,gate,rows,spanHours:72};
      });
    }


    // 对照当前进度、天气和章节节点计算可执行的路线。仅返回建议，界面层不接触引擎内部对象。
    // 在多份临时副本中，用当前队伍计算完成定点间隔所需的行动数。遇到未完成的选择就停止。
    async function coolRoutes(a={},io={}){
      const state=JSON.parse(need()),gap=+ns.Mega.SPOT_GAP||15;
      if(!state.team?.length)throw Error('请先组成冒险队。');
      const choices=[a.ch,state.adv?.chapter,83,49,84,87,4,1,0];
      const list=[...new Set(choices)].filter(ch=>Number.isInteger(ch)&&ch>=0&&S.CHAPTERS[ch]&&!S.CHAPTERS[ch].league&&playable(ch));
      const rows=[],reps=4,base=state.wildN??state.stats?.battles??0;
      for(const ch of list){
        const good=[];let skipped=0,loss=0;
        for(let j=0;j<reps;j++){
          if(io.cancelled?.())throw Error('已停止路线对比。');
          // 使用同一批普通遭遇的样本，不在真实地图上消耗遭遇序号。
          const sample=JSON.parse(JSON.stringify(state));
          sample.wildN=base+j*gap;
          const result=G.sandbox(sample,()=>{
            const adv=A.ensure();
            Object.assign(adv,{event:null,zone:null,league:null,tower:null,battle:null,pending:null,loops:[],paused:false});
            G.S.road=null;
            booted.env.setRandom(G.awayDice('cool-compare|'+ch+'|'+base+'|'+j));
            try{
              A.buildChapter(ch,true);G.healTeam();
              const nodes=adv.nodes,before=+G.S.stats?.battles||0;
              for(let step=1;step<=320;step++){
                if(adv.chapter!==ch||nodes!==adv.nodes||adv.pending||adv.paused)return 0;
                const events=A.step();
                if(events.some(x=>x.type==='defeat'))return -1;
                if((+G.S.stats?.battles||0)-before>=gap)return step;
              }
              return 0;
            }catch{return 0;}
            finally{booted.env.setRandom(null);}
          });
          if(result>0)good.push(result);else if(result<0)loss++;else skipped++;
          if(io.pause)await io.pause();
        }
        rows.push({ch,chapter:chapterName(ch),steps:good.length?good.reduce((v,x)=>v+x,0)/good.length:null,n:good.length,skipped,loss});
      }
      return {rows:rows.sort((x,y)=>y.n-x.n||x.steps-y.steps||x.ch-y.ch),reps,gap};
    }


    function farmGuide(req) {
      return onCopy(()=>{
        const M=ns.Mega,Q=ns.MegaChapters, s=G.S, at=now(), entries=[], notes=[], opts=req||{};
        const has=(k,sh)=>!!M.found(k,sh);
        const routes=[];
        for(let ch=0;ch<S.CHAPTERS.length;ch++)if(playable(ch)){
          for(const node of nodesOf(ch)) if(farmNodeOpen(node,at))routes.push({node,ch,reg:regionOfCh(ch),raw:node.step.name});
        }
        // 用同一章节内的目标遭遇期望除以累计路程成本。每个候选都保留，便于在界面中复核选择。
        // 成本为相对单位，计算到最后一片目标草丛，含重开和沿途训练家，不声称为实际秒数。
        function choose(ids, places, when) {
          const chapters=new Map();
          for(const {node,ch,reg,raw} of routes){
            if(opts.sameChapter!=null&&ch!==opts.sameChapter)continue;
            if(!node.wild||!onRoute({reg,raw},places)||!farmWeather(node,when,at))continue;
            const rate=poolAt(node,at).reduce((v,x)=>v+(x.on&&ids.includes(x.id)?x.pct:0),0);
            if(!(rate>0))continue;
            if(!chapters.has(ch))chapters.set(ch,[]);
            chapters.get(ch).push({node,reg,raw,rate});
          }
          const choices=[];
          for(const [ch,hits] of chapters){
            const names=[],reg=hits[0].reg;
            let value=0,cost=2,grasses=0,blocks=0;
            const positions=[];
            for(const step of S.CHAPTERS[ch].steps){
              if(step.kind==='route'){
                const wild=Math.max(0,+(step.wild??1)),trainers=Array.isArray(step.trainers)?step.trainers.length:+step.trainers||0;
                cost+=wild+trainers*2.5+(step.item ? .5 : 0);
                const row=hits.find(x=>x.node.step===step);
                if(!row)continue;
                const n=Math.max(1,wild);
                value+=row.rate*n;grasses+=n;blocks++;
                if(!names.includes(row.raw))names.push(row.raw);
                positions.push({ch,reg,chapter:chapterName(ch),names:names.slice(),value,grasses,cost,blocks,pace:value/cost});
              }else cost+=step.kind==='trainer'||step.kind==='gym'?3:step.kind==='static'?1:.5;
            }
            const valid=positions.filter((r,i)=>!positions.slice(i+1).some(x=>x.names.length===r.names.length));
            if(!valid.length)continue;
            choices.push(...(opts.route==='yield'?[valid[valid.length-1]]:valid));
          }
          const fast=opts.route!=='yield';
          choices.sort((a,b)=>(fast?b.pace-a.pace:b.value-a.value)||b.value-a.value||a.ch-b.ch);
          if(!choices.length)return null;
          for(const pt of (opts.prefer||[])){
            const pick=choices.find(x=>x.ch===pt.ch&&x.names.at(-1)===pt.raw);
            if(pick){choices.splice(choices.indexOf(pick),1);choices.unshift(pick);break;}
          }
          const show=r=>({ch:r.ch,loc:r.names.map(place),value:r.value,grasses:r.grasses,cost:r.cost,pace:r.pace});
          return {...choices[0],strategy:fast?'pace':'yield',routes:choices.map(show)};
        }

        if(Array.isArray(opts.wantQueue)){
          const idx=index(),merged=[];
          for(const {id} of opts.wantQueue){
            if(merged.length>=10)break;
            const chapter=opts.sameChapter??merged[0]?.ch;
            if(chapter!=null&&!(idx.by.get(id)||[]).some(x=>x.open&&x.on&&x.n.ch===chapter))continue;
            if(!(idx.by.get(id)||[]).some(x=>x.open&&x.on))continue;
            const r=choose([id]);
            if(r){
              merged.push({...r,kind:'wild',targetId:id,key:'dex'+id,name:name(id)});
              if(!opts.merge59)break;
            }
          }
          return {entries:merged,reason:'抓取队列暂无开放的目标草丛，稍后重新检查。'};
        }
        if(opts.wantWild && G.DEX[opts.wantWild]){
          const id=+opts.wantWild;
          const caught=G.ownedMons().some(m=>m.id===id&&(!opts.shiny||m.shiny));
          if(caught)return {done:true,entries:[],reason:'已经持有目标个体'};
          const r=choose([id]);
          return {entries:r?[{...r,kind:'wild',key:'dex'+id,name:name(id)}]:[],reason:'当前时段没有已开放的目标草丛'};
        }
        if(!M?.open?.()||!G.regionDone('kalos')) return {entries,reason:'通关卡洛斯联盟后可刷超级石。'};
        for(const key of opts.keys||[]){
          if(!M.byKey[key])continue;
          const title=ns.ITEM_NAMES[key]||key, norm=has(key,false), shiny=has(key,true);
          if(opts.colour==='normal'?norm:opts.colour==='shiny'?shiny:norm&&shiny) continue;
          const drop=M.DROPS.find(x=>[].concat(x.gem).includes(key)), spot=M.SPOTS.find(x=>x.gem===key), raid=Q.RAIDS.find(x=>x.key===key);
          if(raid){
            const ch=Q.chapterOf(key);
            if(raid.shiny&&(opts.colour==='normal'||shiny)){notes.push(title+' 普通石来自主线赠礼');continue;}
            if(!Q.active(key)||!playable(ch)){notes.push(title+' 等待活动开放');continue;}
            entries.push({kind:'raid',key,name:title,zone:Q.zoneId(key),ch,reg:regionOfCh(ch),chapter:chapterName(ch),priority:1});continue;
          }
          if(spot){
            const dest=routes.find(r=>r.reg+':'+r.raw===spot.at);
            if(!dest){notes.push(title+' 当前地点尚未开放');continue;}
            const waiting=M.waitingAt(dest.raw,dest.reg).includes(key);
            if(!waiting&&!farmWeather(dest.node,spot.when,at)){notes.push(title+' 等待天气或时段');continue;}
            const {members,missing,clash}=waiting?{members:[],missing:[]}:spotMembers(s,spot,opts);
            if(members.some(m=>!m)){notes.push(title+' 需 '+spot.team.map(name).join('、'));continue;}
            if(clash){notes.push(title+' 队伍中已有其他 Mega，请手动调整');continue;}
            if(missing.length&&!opts.swap){notes.push(title+' 需上阵 '+missing.map(x=>name(x.id)).join('、'));continue;}
            const first=!waiting&&priorSpot(s,spot,dest.node,missing,at);
            if(first){notes.push(title+' 同一地点优先判定'+(ns.ITEM_NAMES[first]||first));continue;}
            const elapsed=(s.stats?.battles||0)-s.mega?.qb?.[key];
            const wait=!waiting&&elapsed>=0?Math.max(0,M.SPOT_GAP-elapsed):0;
            entries.push({kind:'spot',key,name:title,ch:dest.ch,reg:dest.reg,chapter:chapterName(dest.ch),names:[dest.raw],
              required:members.map(m=>m.uid),missing:missing.map(m=>m.uid),wait,waiting,priority:waiting?0:wait?4:2});continue;
          }
          if(drop){
            const r=choose(drop.fam,drop.at,drop.when);
            if(!r){notes.push(title+' 等待目标出现');continue;}
            entries.push({...r,kind:'wild',key,name:title,priority:3,limited:!!drop.when,tag:drop.tag||key});continue;
          }
          notes.push(title+' 需通过其他途径获得');
        }
        entries.sort((x,y)=>x.priority-y.priority||(opts.timed59?Number(!!y.limited)-Number(!!x.limited):0));
        const waiting=entries.filter(x=>x.kind==='spot'&&x.wait>0);
        const route=opts.coolCh,mode=opts.coolMode;
        const ready=entries.some(x=>x.priority<=2);
        if(waiting.length&&!ready){
          const needed=waiting.map(x=>x.wait),first=Math.min(...needed);
          const valid=Number.isInteger(route)&&route>=0&&S.CHAPTERS[route]&&playable(route)&&
            !S.CHAPTERS[route].league&&nodesOf(route).some(q=>q.wild);
          if(['first','all'].includes(mode)&&valid){
            const count=mode==='all'?Math.max(...needed):first;
            entries.unshift({kind:'cool',ch:route,reg:regionOfCh(route),chapter:chapterName(route),
              wait:count,name:'定点间隔',key:waiting[0].key,priority:2,trigger:(+s.stats?.battles||0)+count});
          }else if(entries.length)entries[0].trigger=(+s.stats?.battles||0)+first;
        }
        const done=!!opts.keys?.length&&opts.keys.every(k=>opts.colour==='normal'?has(k,false):opts.colour==='shiny'?has(k,true):(has(k,true)&&has(k,false)));
        return {entries,done,reason:done?'所选超级石已集齐':notes.slice(0,3).join(' · ')||'等待可用路线'};
      });
    }

    // 冒险练级。候选队遵守游戏的同种、互斥、地区限制。已设定的两名带练优先保留。
    function upDraft(a={}){
      return onCopy(()=>{
        const state=G.S,box=G.allMons();
        const held=new Set((state.pension?.mons||[]).map(x=>x.mon?.uid));
        const factory=new Set((state.candy?.run?.mons||[]).map(x=>x.src));
        const excluded=new Set(a.except||[]),crew=[],leaders=[],train=[],pending=[],notes=[];
        const team=state.team||[],limit=C.TEAM_SIZE||6;
        const rows=[],watched=new Set(),items=a.list||[];
        const roster=new Map(box.map(m=>[String(m.uid),m]));
        const summary=m=>({uid:m.uid,id:m.id,level:m.level,rank:G.rankOf(m),shiny:!!m.shiny});
        const why=(uid,m)=>!m?held.has(uid)?'在培育屋':'暂不在电脑':factory.has(m.uid)?'工厂进行中':excluded.has(String(m.uid))?'为培育屋保留':
           G.can(m)?'不在可用地区':'';
        const joins=m=>!!m&&crew.length<limit&&crew.every(x=>x.uid!==m.uid&&G.beingOf(x)!==G.beingOf(m)&&!G.teamApart(x,m));
        const power=m=>{
          const v=G.statsOf(m,true);
          return Math.sqrt((v.hp||1)*Math.sqrt((v.def||1)*(v.spd||1)))*Math.max(v.atk,v.spa)*(1+Math.min(1,v.spe/500)*.15);
        };
        for(const row of items){
          const uid=String(row?.uid??row);
          if(watched.has(uid))continue;watched.add(uid);
          const m=roster.get(uid),goal=Math.min(100,Math.max(1,+row?.goal||+a.goal||100));
          const cap=m?G.capFor(m):100,stop=Math.min(goal,cap);
          const entry={uid,goal,cap,stop,level:m?.level||0,why:why(uid,m),done:false};
          if(m&&m.level>=stop){entry.done=true;entry.why=cap<goal?'达到当前上限':'达到目标';}
          rows.push(entry);
          if(!entry.done&&!entry.why)pending.push(m);
        }
        const left=rows.filter(x=>!x.done);
        const bad=reason=>({ok:false,done:rows.length>0&&!left.length,rows,reason,team:[],train:[],carriers:[]});
        if(!rows.length)return bad('练级队列为空。');
        if(a.wait73&&!pending.length&&rows.some(x=>x.done&&x.level<x.goal&&x.stop<x.goal)){
          const paused=rows.filter(x=>x.done&&x.level<x.goal&&x.stop<x.goal);
          for(const x of paused)x.why='等上限提高 · '+x.stop+' / '+x.goal+' 级';
          return {...bad('等待等级上限提高 · '+paused.length+' 名学员保留在队列，获得徽章后自动复查。'),done:false};
        }
        if(!pending.length)return bad(left.length?'队列中尚未完成的成员正在其他位置，等待可用。':'可练队员已达到目标或地区上限。');
        for(const uid of [...new Set(a.leads||[])].slice(0,2)){
          const leader=roster.get(String(uid)),msg=why(uid,leader);
          if(msg||watched.has(String(uid))||!joins(leader))return bad('带练主力不可用或相互冲突，请检查名单。');
          leaders.push(leader);crew.push(leader);
        }
        // 先预留当前有效定点必需成员。已经是带练者或本批学员的只占一个位置。
        const required=new Set((a.required61||[]).map(String));
        for(const uid of required){
          if(crew.some(m=>String(m.uid)===uid))continue;
          const m=roster.get(uid);
          if(why(uid,m)||!joins(m))return bad('定点成员暂不可用或与主力互斥，等待本次定点结束。');
          crew.push(m);
          if(pending.includes(m))train.push(m);
        }
        const pool=box.filter(m=>!watched.has(String(m.uid))&&!why(m.uid,m)).map(m=>({m,str:power(m)}));
        pool.sort((x,y)=>a.route==='current'?Number(team.includes(y.m.uid))-Number(team.includes(x.m.uid))||y.str-x.str:
          y.str-x.str||Number(team.includes(y.m.uid))-Number(team.includes(x.m.uid)));
        const first=train[0]||pending.find(joins);
        if(!first)return bad(required.size?'其他学员与当前定点成员冲突，等定点结束后轮换。':'所有候选都与指定主力冲突，请更换带练成员。');
        for(const {m} of pool){
          if(a.leads?.length||leaders.length>=2)break;
          if(!joins(m)||G.beingOf(m)===G.beingOf(first)||G.teamApart(m,first))continue;
          crew.push(m);leaders.push(m);
        }
        for(const m of pending){
          if(crew.length>=limit||train.length>=(a.leads?.length===1?5:4))break;
          if(!joins(m))continue;
          train.push(m);crew.push(m);
        }
        if(!train.length)return bad('无法组成合法的练级队伍。');
        // 最后一批未满时优先保留原队其余成员，不把已经到级的队员重新塞回本批。
        for(const u of (a.fill63||team)){
          const m=roster.get(String(u));
          if(m&&!watched.has(String(u))&&!why(u,m)&&joins(m))crew.push(m);
        }
        for(const {m} of pool)if(joins(m))crew.push(m);
        // 主力先行，按手动队列排列可练成员。定点保留名额，未入队列的临时成员放在末尾。
        const order=new Map(items.map((v,i)=>[String(v.uid??v),i]));
        const rank=m=>leaders.includes(m)?leaders.indexOf(m):leaders.length+(order.get(String(m.uid))??items.length);
        crew.sort((x,y)=>rank(x)-rank(y));
        train.sort((x,y)=>rank(x)-rank(y));
        const picked=crew.map(x=>x.uid),learn=train.map(x=>x.uid);
        for(const row of left)if(!row.why)row.why=learn.map(String).includes(row.uid)?'本批练级':'排队';
        const buddy=state.buddy?.uid;
        const best=learn.includes(buddy)?buddy:learn[0];
        return {ok:true,done:false,rows,team:picked,train:learn,carriers:leaders.map(m=>m.uid),
          party:crew.map(summary),buddy:best,cap:G.levelCap(),current:state.adv?.chapter,notes};
      });
    }
        function roadOptions(){
      const data=lootPlan();
      return onCopy(()=>{
        const s=G.S,at=now(),routes=[];
        for(let ch=0;ch<S.CHAPTERS.length;ch++){
          if(!playable(ch)||S.CHAPTERS[ch].league)continue;
          const list=nodesOf(ch);
          for(const node of list)if(node.wild){
            const raw=node.step.name;
            if(list.filter(x=>x.wild&&x.step.name===raw).length>1)continue;
            routes.push({ch,reg:regionOfCh(ch),chapter:chapterName(ch),name:node.name,raw,open:farmNodeOpen(node,at)});
          }
        }
        const goals=['adamant-orb','lustrous-orb','gracidea','egg:490','soul','light-stone','dark-stone','egg:636','reveal-glass','axew-fang','zygarde-cell'];
        const items=goals.map(key=>{
          const it=data.items.find(x=>x.key===key),egg=key.startsWith('egg:')?+key.slice(4):0;
          const soul=key===C.SOULS?.item?C.SOULS:null;
          const name0=egg?name(egg)+'的蛋':it?.name||itemLabel(key);
          let spots=(it?.spots||[]).map(x=>({...x,reg:regionOfCh(x.ch),raw:x.raw59}));
          const need=soul?soul.need:key===C.CELLS?.item?C.CELLS.need:it?.quest?.need||1;
          const have=egg?Number(!!s.dex?.[egg]?.caught||[...(s.pension?.eggs||[]),...(s.pension?.wait||[])].some(e=>e.id===egg)):G.itemCount(key)||0;
          const usedSoul=!!(soul&&s.adv.gifts?.[soul.once]);
          const done=have>=need||usedSoul||!soul&&!!s.adv.gifts?.[key]||key==='axew-fang'&&!!s.adv.gifts?.['axew-nest']||key==='zygarde-cell'&&!!s.dex?.[718]?.caught;
          if(key===C.CELLS?.item){
            const miss=(C.CELLS.owns||[]).filter(id=>!G.owns(id));
            const eligible=routes.filter(x=>x.reg===C.CELLS.region&&x.open);
            const sorted=[...new Set(eligible.map(x=>x.ch))].map(ch=>{
              let fights=0,cost=1,best=null;
              for(const n of nodesOf(ch)){
                const trainers=n.step.trainers;
                cost+=(Array.isArray(trainers)?trainers.length:+trainers||0)*2.5;
                if(!n.wild||!farmNodeOpen(n,at))continue;
                fights+=n.step.wild||1;cost+=n.step.wild||1;
                if(!best||best.p<fights/cost)best={ch,p:fights/cost,chapter:chapterName(ch),place:n.name,raw:n.step.name,reg:regionOfCh(ch),open:true,on:true,need:miss.length?['缺少 '+miss.map(name).join('、')]:[]};
              }return best;
            }).filter(Boolean).sort((a,b)=>b.p-a.p);
            spots=sorted;
          }
          for(const spot of spots){
            const why=[...spot.need||[]];
            if(!spot.open)why.push('章节未开放');
            if(!spot.on||!spot.open59&&spot.open59!==undefined)why.push('等待天气、时段或潮汐');
            if(spot.team?.length)why.push('需上阵 '+spot.team.map(name).join('、'));
            if(egg&&((s.pension?.wait||[]).length||G.pension().eggs.length>=(G.penOpen?.('eggs') ?? G.pension().open?.eggs ?? 1)))why.push('等待空蛋位');
            if(!spot.raw)why.push('地点待核对');
            spot.why=why.join(' · ');
          }
          if(soul)spots.sort((a,b)=>soulOrder(a.raw)-soulOrder(b.raw));
          const selected=spots.find(x=>!x.why);
          const hint=soul&&!done&&selected?'击败野生幽灵属性宝可梦，'+Math.round(soul.rate*100)+'% 掉落 · 还差 '+(need-have)+' 个':'';
          return {key,name:name0,need,have:usedSoul?need:have,done,selected,hint,why:done?(usedSoul?'已完成 · 花岩怪':soul?'已集齐 · 花岩怪':'已完成'):selected?'':spots[0]?.why||data.skipped.find(x=>x.key===key)?.why||'暂无可用路线'};
        });
        return {items,routes};
      });
    }

    function bonusCandy(a={},solver){
      return onCopy(()=>{
        const entries=a.list||[], stock=k=>Math.max(0,Math.floor(G.itemCount(k)||0));
        const cuts=Object.keys(C.EXP_CANDIES||{}).map(k=>({key:k,xp:G.expCandyXp(k)})).sort((x,y)=>y.xp-x.xp);
        const occupied=new Set((G.S.candy?.run?.mons||[]).map(x=>x.src));
        const planned=[],spent={},stockLeft=k=>stock(k)-(spent[k]||0);
        let limit=Math.max(0,a.limit??999);
        for(const uid of new Set(a.uids||[])){
          const m=G.getMon(uid),entry=entries.find(x=>String(x?.uid??x)===String(uid));
          if(!m||!entry||occupied.has(uid)||G.can(m))continue;
          const to=Math.min(G.capFor(m),+entry?.goal||+a.goal||100);
          if(m.level>=to)continue;
          let missing=-(+m.xp||0);
          for(let lv=m.level;lv<to;lv++)missing+=G.xpForNext(lv,{...m,level:lv});
          const ok=(key,xp,keep,rare)=>{
            if(stock(key)<=keep)return null;
            const copy=JSON.parse(JSON.stringify(m));
            const gain=rare?null:G.gainXp(copy,xp);
            if(rare)copy.level++;
            if(copy.level>to)return null;
            const evo=copy.level>m.level&&safe(()=>G.levelEvolutions(copy),[]).some(x=>!G.evoBlocked(copy,x.to));
            if(evo&&!m.shiny)return null;
            return {key,uid:m.uid,id:m.id,level:m.level,to,xpBefore:m.xp||0,after:copy.level,keep,rare,count:stock(key),name:ns.ITEM_NAMES?.[key]||key};
          };
          if(solver&&a.policy&&a.policy!=='classic'){
            const expKeep=Math.max(0,+a.keep||0),rareKeep=Math.max(0,+a.rareKeep||0);
            const bag=a.exp?cuts.map(x=>({...x,n:Math.max(0,stockLeft(x.key)-expKeep)})):[];
            const rare=a.rare&&a.policy!=='only'?Math.max(0,stockLeft('rare-candy')-rareKeep):0;
            const start=Math.max(m.level,+a.rareFrom||95);
            let want=0;
            if(a.policy==='rare')want=Math.min(rare,Math.max(0,to-start));
            if(a.policy==='value'){
              for(let l=to-1;l>=start&&want<rare;l--){
                if(G.xpForNext(l,{...m,level:l})-(l===m.level?(m.xp||0):0)<(+a.price||10000))break;
                want++;
              }
            }
            let target=to-Math.max(0,want),need=-(m.xp||0);
            for(let i=m.level;i<target;i++)need+=G.xpForNext(i,{...m,level:i});
            const combo=solver(bag,Math.max(0,need)).best;
            const copy=JSON.parse(JSON.stringify(m)),used={};
            for(const row of combo.items){
              for(let i=0;i<row.n&&limit&&copy.level<to;i++){
                const temp=JSON.parse(JSON.stringify(copy));G.gainXp(temp,row.xp);
                if(temp.level>to)break;
                const first=ok(row.key,row.xp,expKeep,false);
                if(!first)break;
                if(!a.preview)return first;
                Object.assign(copy,temp);used[row.key]=(used[row.key]||0)+1;limit--;
              }
            }
            if(copy.level>=start&&copy.level<to&&rare&&limit){
              const n=Math.min(rare,limit,to-copy.level);
              if(!a.preview){const first=ok('rare-candy',0,rareKeep,true);if(first)return first;}
              else{used['rare-candy']=n;copy.level+=n;limit-=n;}
            }
            for(const [key,n] of Object.entries(used))spent[key]=(spent[key]||0)+n;
            planned.push({uid,id:m.id,level:m.level,to,after:copy.level,used});
            continue;
          }
          if(a.rare&&m.level>=Math.max(1,+a.rareFrom||95)){
            const next=ok('rare-candy',0,Math.max(0,+a.rareKeep||0),true);if(next)return next;
          }
          if(a.exp){
            const keep=Math.max(0,+a.keep||0);
            // 尽量不溢出。仅当最后不足最小规格时，允许用一颗不会超过目标等级的小糖。
            const viable=cuts.filter(row=>stock(row.key)>keep);
            for(const item of viable){
              if(item.xp>missing&&item!==viable[viable.length-1])continue;
              if(item.xp>missing&&item.xp>Math.max(missing*1.08,cuts.at(-1).xp))continue;
              const next=ok(item.key,item.xp,keep,false);if(next)return next;
            }
          }
        }
        return a.preview?{planned,spent}:null;
      });
    }
    // 只核算队列成员的净经验，包含电脑中的家族经验和伙伴收益。避免用满级带练者的账面数据选章。
    function runTraining(book,draft,ch,minutes,rep,buddy){
      const copy=JSON.parse(book),seed=G.awayDice('autoup-route|'+rep+'|'+(copy.wildN||0));
      copy.wildN=(copy.wildN??copy.stats?.battles??0)+rep*173;
      booted.env.setRandom(seed);
      try{return G.sandbox(copy,()=>{
        const adv=A.ensure();Object.assign(adv,{event:null,zone:null,league:null,tower:null,battle:null,pending:null,loops:[ch],paused:false});
        G.S.road=null;G.S.team=draft.team.slice();
        if(buddy&&draft.buddy&&G.S.buddy?.uid!==draft.buddy)G.S.buddy={uid:draft.buddy,ko:0};
        const members=draft.rows.filter(x=>!x.done&&(!x.why||x.why==='本批练级'||x.why==='排队')).map(x=>{
          const m=G.getMon(x.uid);
          return m?{m,level:m.level,xp:m.xp||0,stop:x.stop,team:draft.train.includes(m.uid)}:null;
        }).filter(Boolean);
        const ms=C.ACTION_MS/Math.max(1,A.speed()),steps=Math.max(35,Math.min(260,Math.ceil(minutes*60000/ms)));
        const time=G.time();let fights=0,failed=0,done=0,blocked='';
        try{
          A.buildChapter(ch,true);G.healTeam();
          if(adv.chapter!==ch)return {ok:false};
          for(let j=0;j<steps;j++){
            if(adv.pending){blocked='剧情选择';break;}
            if(adv.league||adv.event||adv.zone||adv.tower||adv.chapter!==ch){blocked='转场';break;}
            G.setClock(time+j*ms);A.addTime?.(C.ACTION_MS);
            const events=A.step();done++;
            if(events.some(e=>e.type==='defeat'||e.type==='noTeam')){failed++;break;}
            if(events.some(e=>e.type==='victory'))fights++;
          }
        }finally{G.setClock(null);}
        let xp=0,other=0;
        for(const row of members){
          const m=G.getMon(row.m.uid)||row.m;
          let value=-row.xp;
          for(let k=row.level;k<Math.min(row.stop,m.level);k++)value+=G.xpForNext(k,{...m,level:k});
          if(m.level<row.stop)value+=m.xp||0;
          if(row.team)xp+=Math.max(0,value);else other+=Math.max(0,value);
        }
        return {ok:done>0&&!failed&&!blocked,xp,other,perHour:(xp+other)*3600000/(steps*ms),fights,failed,blocked,steps:done};
      });}finally{booted.env.setRandom(null);}
    }
    async function upPlan(a={},io={}){
      const draft=upDraft(a);
      if(!draft.ok)return draft;
      const current=draft.current,route=a.route||'smart';
      const online=loopList().loops.filter(r=>Number.isInteger(r.key)&&!r.league&&r.key>=0&&S.CHAPTERS[r.key]);
      const label=ch=>({ch,reg:regionOfCh(ch),chapter:chapterName(ch)});
      if(route!=='smart'){
        const ch=route==='fixed'?+a.ch:current;
        if(route==='fixed'&&!online.some(x=>x.key===ch))return {...draft,ok:false,reason:'所选章节已关闭或需要联盟队伍。'};
        return {...draft,route,travel:route==='fixed'?label(ch):null};
      }
      const book=need(),limit=Number.isFinite(+a.scan)?Math.max(4,Math.min(16,+a.scan)):10;
      const targetFamilies=new Set(draft.rows.filter(x=>!x.done).map(x=>G.getMon(x.uid)).filter(Boolean).map(m=>G.candyFamily(m.id)));
      const candidates=onCopy(()=>online.map(x=>{
        const ch=x.key,zone=nodesOf(ch);
        let family=0;
        for(const z of zone){
          if(z.wild)for(const o of poolAt(z,now()))if(o.on&&targetFamilies.has(G.candyFamily(o.id)))family+=o.pct*(+z.step.wild||1);
        }
        return {ch,family,lv:+x.cap||0,wild:x.wild,rank:(+x.cap||0)+Math.min(20,x.wild*.45)};
      }));
      const order=[...new Set([current,...candidates.slice().sort((x,y)=>y.family-x.family).filter(t=>t.family>.01).slice(0,3).map(t=>t.ch),
        ...candidates.slice().sort((x,y)=>y.rank-x.rank||y.ch-x.ch).map(t=>t.ch)])].filter(ch=>online.some(x=>x.key===ch)).slice(0,limit);
      const report=order.map(ch=>({...label(ch),values:[]}));
      async function run(items,rep){
        for(const x of items){
          if(io.cancelled?.())throw Error('已停止练级试算');
          x.values.push(runTraining(book,draft,x.ch,2,rep,a.buddy));
          io.progress?.({used:report.reduce((v,r)=>v+r.values.length,0),total:order.length+8});
          if(io.pause)await io.pause();
        }
      }
      const mean=xs=>xs.length?xs.reduce((v,x)=>v+x,0)/xs.length:0;
      await run(report,0);
      const winners=report.filter(x=>x.values[0]?.ok).sort((x,y)=>y.values[0].perHour-x.values[0].perHour).slice(0,4);
      for(let j=1;j<=2;j++)await run(winners,j);
      const rows=report.map(x=>{
        const raw=x.values;
        return {ch:x.ch,chapter:x.chapter,reg:x.reg,perHour:mean(raw.map(z=>z.perHour||0)),n:raw.length,
          ok:raw.length===3&&raw.every(r=>r.ok)&&raw.some(r=>r.perHour>0),family:mean(raw.map(z=>z.other||0)),
          wins:mean(raw.map(z=>z.fights||0)),loss:raw.filter(z=>z.failed).length,blocked:raw.find(r=>r.blocked)?.blocked||''};
      }).sort((x,y)=>Number(y.ok)-Number(x.ok)||y.perHour-x.perHour);
      const best=rows.find(x=>x.ok);
      return {...draft,route,travel:best?label(best.ch):null,paths:rows,
        summary:best?'按练级队列的净经验选择章节':'没有完成全部复测的章节，保留当前路线'};
    }


    return {reset,roadOptions,upDraft,upPlan,bonusCandy,coolRoutes, farmGuide, wildGuide, stoneGuide, atlas, here, dex, species, forecast, loopList, farm, farmBest, tips, loopName, huntPlan, huntList, lootPlan, apparitions, forms, shinyRank, buddyPlan };
  }

  return { createWorld };
});

