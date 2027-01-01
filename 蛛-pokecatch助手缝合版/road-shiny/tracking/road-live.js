/* 路闪在游戏页面里的部分：读状态、预测、进图并核对。
 * 物种表、闪光率、天气都直接用游戏自己的，游戏更新后不用改表；全程不动队伍和队伍预设。 */
(function (root) {
  'use strict';
  if (root.PCTravMain) return;
  var encode = JSON.stringify, decode = JSON.parse;

  function ctx() {
    var ns = root.__SPIDER_ROAD_NS__ || null;
    var g = root.__SPIDER_ROAD_GAME__ ? root.__SPIDER_ROAD_GAME__() : null;
    var s = g && g.S;
    if (!ns || !g || !s || !s.trainer || s.trainer.id == null || s.trainer.since == null) {
      throw Error('游戏接口或训练家存档尚未就绪，请刷新游戏并加载存档');
    }
    var a = s.adv;
    if (!a || !Array.isArray(a.nodes)) throw Error('冒险节点尚未加载');
    var n = Number.isFinite(s.wildN) ? s.wildN : Math.max(0, Math.floor(+s.stats?.battles || 0));
    if (!Number.isSafeInteger(n) || n < 0) throw Error('野外序号异常');
    return {
      ns: ns, g: g, s: s, a: a, n: n,
      account: String(s.trainer.since) + ':' + String(s.trainer.id),
      now: typeof g.now === 'function' ? g.now() : Date.now()
    };
  }

  /* ---------- 路线、时间、天气 ---------- */
  let placeCache = null;
  function places({ns}) {
    const {CHAPTERS} = ns.STORY;
    if (placeCache?.from === CHAPTERS) return placeCache.list;
    const list = [];
    CHAPTERS.forEach((chapter, ch) => {
      if (chapter.league) return;
      const routes = chapter.steps.filter(step => step.kind === 'route');
      chapter.steps.forEach((step, at) => {
        if (step.kind !== 'route' || !(step.wild > 0)) return;
        const node = {
          type: 'wild', ch, name: step.name, bg: step.bg, fallback: step.fallback, scene: step.scene,
          indoor: step.indoor, climate: step.climate, pool: step.pool, dex: step.dex, habitat: step.habitat, areas: step.areas, species: step.species,
          lv: step.lv || ns.STORY.routeBand(ch, routes.indexOf(step), routes.length)
        };
        // 游戏按玩家当前所在章认室内外，同名路段会认错，这里按路段自己的章定下来
        node.indoor ??= ns.SCENES?.resolve(node, ch)?.indoor ?? ns.DAYTIME.indoorNode(node);
        const earlier = chapter.steps.slice(0, at);
        list.push({
          index: list.length, ch, step, node, earlier, reg: ns.STORY.regionOf(ch).key,
          indoor: node.indoor, habitat: ns.Adventure.habitatKey(node),
          fights: (step.trainers || 0) + earlier.reduce((sum, x) => sum + (x.kind === 'route' ? x.trainers || 0 : /trainer|gym|static/.test(x.kind) ? 1 : 0), 0)
        });
      });
    });
    placeCache = {from: CHAPTERS, list};
    return list;
  }

  const parisDate = new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit'});
  function timeAt(c, at) {
    const {DAYTIME, STORY, WEATHER, CONFIG} = c.ns;
    const slot = Math.floor(at / CONFIG.WEATHER.SLOT_MS);
    return {
      at, slot, current: slot === WEATHER.slot(),
      phase: DAYTIME.forced || DAYTIME.PHASES[DAYTIME.indexAt(new Date(at))].key,
      season: DAYTIME.season(at).key, low: STORY.lowTide(at),
      day: Date.parse(parisDate.format(at)) / 864e5
    };
  }
  // 还没打通的白天章节，游戏固定按白天算
  const phaseIn = (c, place, time) => c.ns.STORY.CHAPTERS[place.ch].day && !(c.a.unlocked > place.ch) ? 'day' : time.phase;
  function weatherIn(c, place, time) {
    const {WEATHER, STORY, Roaming, MegaChapters, CONFIG} = c.ns, {node, ch} = place;
    if (time.current) return WEATHER.current(node) || null;
    if (place.indoor) return null;
    const fixed = STORY.CHAPTERS[ch].weather;
    if (fixed) return Array.isArray(fixed) ? fixed[time.slot % fixed.length] : fixed;
    const roamer = Roaming?.here?.(ch);
    if (roamer?.until > time.at && CONFIG.ROAMING.WEATHER[roamer.id]) return CONFIG.ROAMING.WEATHER[roamer.id];
    const natural = WEATHER.roll(node, time.slot);
    return MegaChapters?.weatherAt?.(node, time.slot) || (MegaChapters?.calm ? MegaChapters.calm(node, natural) : natural) || null;
  }
  // 涨潮退潮、昼夜会让一些路段不出现
  const isOpenStep = (step, phase, low) => !(step.tide && (step.tide === 'low') !== low) &&
    !((step.night || step.day) && (phase === 'night') !== !!step.night);
  const isOpenPlace = (c, place) => place.ch <= c.a.unlocked && !!c.ns.STORY.regionOf(place.ch)?.open;
  // 新地区旅程没结束时，两边的队伍、钱和背包是分开的
  const isFarSide = (c, reg) => !!c.s.link && c.g.sideOf(reg) !== c.s.link.side;

  /* ---------- 每条路线会遇到谁 ---------- */
  const sum = list => list.reduce((total, x) => total + x, 0);
  const covers = (zone, key) => zone === key || !!key?.startsWith(zone + '|');
  const round2 = x => Math.round(x * 100) / 100;

  // 每日大量出现、朋友狩猎区这类按日期变的内容
  function habitatOn(c, place, day) {
    const {ns, g} = c, {CONFIG, Adventure} = ns, key = place.habitat;
    let table = ns.HABITATS?.[key];
    if (!table) return null;
    if (Adventure.isSafari?.(place.node)) {
      const type = Adventure.safariType(day);
      table = Object.fromEntries(Object.entries(table).map(([name, list]) => [name,
        list && typeof list === 'object' && !Array.isArray(list) && name !== 'lv'
          ? Object.fromEntries(Object.entries(list).filter(([id]) => g.DEX[id]?.types?.includes(type))) : list]));
    }
    const extras = [
      ...(CONFIG.DAILY_SPOTS || []).filter(spot => covers(Adventure.spotOn(spot, day), key)),
      ...Object.entries(CONFIG.ZONE_EXTRAS || {}).filter(([zone]) => covers(zone, key)).map(([, extra]) => extra)
    ];
    if (!extras.length) return table;
    const base = {...table.base}, total = sum(Object.values(table.base || {})), babies = [], added = {};
    for (const extra of extras) {
      const pool = extra.pool || {[extra.id]: 1}, share = total * extra.share / (1 - extra.share), all = sum(Object.values(pool));
      for (const [id, weight] of Object.entries(pool)) {
        const real = Adventure.capeOf(id, place.node);
        base[real] = round2((base[real] || 0) + share * weight / all);
        if (extra.babies) babies.push(+real);
      }
      for (const [when, list] of Object.entries(extra.when || {})) {
        const target = added[when] ||= {...table[when]};
        for (const [id, weight] of Object.entries(list)) target[id] = round2((target[id] || 0) + share * weight / all);
      }
    }
    return {...table, ...added, base, allow: babies};
  }

  const giftStamp = c => c.giftStamp ??= Object.keys(c.a.gifts || {}).filter(key => c.a.gifts[key]).sort().join(',');
  const pools = new Map();
  function poolOf(c, place, phase, weather, time) {
    const gifts = giftStamp(c);
    const key = [place.index, phase, weather, time.season, time.day, gifts, c.account, place.node.dex].join('|');
    if (pools.has(key)) return pools.get(key);
    if (pools.size > 3000) pools.clear();
    let pool = buildPool(c, place, phase, weather, time);
    if (place.node.dex) pool = pool.filter(x => x.id >= place.node.dex[0] && x.id <= place.node.dex[1]);
    pools.set(key, pool);
    return pool;
  }
  function fallbackPool(c, place, phase, weather, time) {
    // zonePool 是展示表，已经按概率排序。实际抽取必须保持地段顺序和重复条目。
    const {ns, g} = c, {STORY, DAYTIME, CONFIG, ENCOUNTERS, EVOLUTIONS} = ns;
    const {ch, node} = place, period = phase || time?.phase || 'day';
    const slot = period === 'night' ? 2 : period === 'morning' ? 0 : 1;
    const excluded = /gift|static|npc-trade|pokeflute|squirt-bottle|roaming|honey-tree|pokemon-ranger|feebas-tile/;
    const evolved = (id, level, chapter) => familyAt(c, id, level, chapter).at(-1);
    const direct = step => step.pool || (step.species && step.lv
      ? step.species.filter(id => !g.DEX[id]?.baby).map(id => ({id, min:step.lv[0], max:step.lv[1], w:1}))
      : null);
    function fromAreas(areas, chapter, band) {
      const pool = [];
      for (const area of areas || []) {
        const rows = ENCOUNTERS?.[area] || [], indoor = DAYTIME?.indoorArea?.(area);
        const allStatic = rows.every(row => /static/.test(row[4]));
        for (const [id, low, high, weight, kind, phases] of rows) {
          if (high >= 100 || g.isLegend(id) || g.DEX[id]?.baby) continue;
          const walk = /walk/.test(kind), surf = /surf/.test(kind), rod = /rod/.test(kind);
          if (excluded.test(kind) && !walk && !surf && !rod && !(allStatic && /static/.test(kind))) continue;
          // 室内有分时权重时用三者最高值，室外用预计到达时段。
          const w = indoor ? (phases ? Math.max(...phases) : weight)
            : phases ? phases[slot] : weight * (CONFIG.TIME_WEIGHTS?.[id]?.[slot] ?? 1);
          if (!(w > 0)) continue;
          const factor = walk ? 1 : surf ? 0.5 : rod ? 0.15 : /headbutt|rock-smash/.test(kind) ? 0.25 : 1;
          const cap = rod && !walk && !surf ? Math.min(high, low + 10) : high;
          pool.push({id, w:w * factor, min:band?.[0] ?? STORY.levelAt(chapter, low), max:band?.[1] ?? STORY.levelAt(chapter, cap)});
        }
      }
      if (!pool.length) return pool;
      const rare = (areas || []).flatMap(area => STORY.RARE_WILD?.[area] || []);
      if (rare.length) {
        const total = sum(pool.map(x => x.w)), min = Math.min(...pool.map(x => x.min)), max = Math.max(...pool.map(x => x.max));
        for (const entry of rare) {
          const spec = typeof entry === 'number' ? {id:entry} : entry;
          const id = band ? evolved(spec.id, (min + max) / 2, chapter) : spec.id;
          const final = id !== spec.id && !EVOLUTIONS?.[id]?.length && spec.final != null;
          pool.push({id, min, max, w:total * (final ? spec.final : spec.share ?? STORY.RARE_SHARE)});
        }
      }
      // 家族的初始阶段缺席时，只拆分该家族第一次出现的条目，统一追加在末尾。
      const seen = new Set(pool.map(x => x.id)), extra = [];
      for (const entry of pool) {
        let base = entry.id;
        while (g.PREVO[base] && !g.DEX[g.PREVO[base].from]?.baby) base = g.PREVO[base].from;
        if (seen.has(base) || g.isLegend(base)) continue;
        seen.add(base);
        entry.w /= 2;
        extra.push({...entry, id:base});
      }
      return pool.concat(extra);
    }
    // 条件追加物种限本地区到该章为止已经出现过的。不同预计时段分别求集合。
    function seenHere(id) {
      const cache = c.fallbackSeen ??= new Map(), key = ch + '|' + period;
      if (!cache.has(key)) {
        const ids = new Set(), reg = STORY.regionOf(ch)?.key || 'kanto';
        const first = Math.max(0, STORY.firstChapterOf?.(reg) ?? 0);
        for (let index = first; index <= ch; index++) {
          for (const step of STORY.CHAPTERS[index]?.steps || []) {
            const rows = direct(step) || (step.areas ? fromAreas(step.areas, index, step.lv) : []);
            for (const row of rows) ids.add(row.id);
          }
        }
        cache.set(key, ids);
      }
      return cache.get(key).has(id);
    }
    let rows = direct(node) || fromAreas(node.areas, ch, node.lv);
    if (!rows.length) {
      const areas = STORY.CHAPTERS[ch]?.steps.flatMap(step => step.areas || []) || [];
      return fromAreas(areas, ch, STORY.bandOf?.(ch));
    }
    if (ns.WEATHER) {
      const changes = weather && ns.WEATHER.info(weather)?.encounters || {};
      rows = rows.map(row => ({...row, w:row.w * g.DEX[row.id].types.reduce((w, type) => w * (changes[type] ?? 1), 1)}));
      if (node.bg) {
        const limit = node.dex?.[1] ?? STORY.regionOf(ch)?.dex?.[1] ?? 151;
        const {RULES = [], DROP = 1, OFF = 0} = CONFIG.CONDITIONAL_WILD || {};
        const total = sum(rows.map(x => x.w)), min = Math.min(...rows.map(x => x.min)), max = Math.max(...rows.map(x => x.max));
        for (const rule of RULES) {
          if (rule.area ? !node.areas?.includes(rule.area) : rule.place ? node.name !== rule.place : place.indoor || rule.bg && node.bg !== rule.bg) continue;
          const active = rule.when.every(tag => tag === period || tag === weather);
          if (active && rule.drop) for (const row of rows) if (rule.drop.includes(row.id)) row.w *= DROP;
          if (!active && !OFF) continue;
          for (const [species, share] of rule.add || []) {
            const id = rule.evolve ? evolved(species, (min + max) / 2, ch) : species;
            if (id > limit || g.isLegend(id) || g.DEX[id]?.baby || !rule.only && !seenHere(id)) continue;
            rows.push({id, min, max, w:total * share * (active ? 1 : OFF)});
          }
        }
      }
    }
    return rows.filter(row => row.w > 0 && (!node.dex || row.id >= node.dex[0] && row.id <= node.dex[1]));
  }
  function buildPool(c, place, phase, weather, time) {
    const {ns, g, a} = c, {FORMS, CONFIG, UNOWN} = ns;
    const table = habitatOn(c, place, time.day);
    if (!table) return fallbackPool(c, place, phase, weather, time);
    const {base = {}} = table, active = new Set(place.indoor ? [] : [phase, weather, time.season]);
    if (active.has('morning')) active.add('day');
    const seasons = ns.DAYTIME.SEASONS.map(x => x.key), hour = phase === 'night' ? 'night' : 'day';
    const seasonFor = id => FORMS.seasonOf(+id) ? time.season : null;
    const applies = (when, id) => active.has(when) || seasons.includes(when) && when === seasonFor(id) ||
      when === hour && !!FORMS.hourOf(+id);
    const weights = {...base}, off = new Set(), hidden = new Set(), seasonal = {};
    for (const [when, list] of Object.entries(table)) {
      if (['base', 'lv', 'allow'].includes(when)) continue;
      if (when.startsWith('quest:')) {
        if (!a.gifts?.[when.slice(6)]) for (const id of Object.keys(list)) hidden.add(id);
        continue;
      }
      for (const [id, weight] of Object.entries(list)) {
        if (weight > 0 && seasons.includes(when)) (seasonal[id] ||= []).push(when);
        if (!applies(when, id)) continue;
        if (weight === 0) off.add(id);
        weights[id] = base[id] > 0 ? weights[id] * weight / base[id] : weight;
      }
    }
    const season = place.indoor ? null : time.season;
    for (const [id, list] of Object.entries(seasonal)) {
      const now = season || seasonFor(id);
      if (now && !list.includes(now)) off.add(id);
    }

    const dexMax = ns.STORY.regionOf(place.ch)?.dex?.[1] ?? 151, {DEX, PREVO} = g;
    const allowed = id => (id <= dexMax || UNOWN?.isUnown(id) && dexMax >= 201 || FORMS.isForm(id) && FORMS.baseOf(id) <= dexMax) &&
      !g.isLegend(id) && (!DEX[id]?.baby || !!table.allow?.includes(id));
    const range = id => {
      let stage = 0;
      for (let x = id; PREVO[x] && !DEX[PREVO[x].from]?.baby; x = PREVO[x].from) stage++;
      const add = table.lv?.[id] ?? stage * (CONFIG.WILD_EVOLVED_LEVELS || 0);
      return {min: Math.min(CONFIG.MAX_LEVEL, place.node.lv[0] + add), max: Math.min(CONFIG.MAX_LEVEL, place.node.lv[1] + add)};
    };
    const pool = new Map();
    for (const [key, w] of Object.entries(weights)) {
      let id = +key;
      if (!(w > 0) || off.has(key) || hidden.has(key) || !allowed(id)) continue;
      // 等级还不够进化的，退回前一阶段
      for (let from; (from = PREVO[id]) && from.level > 1 && DEX[from.from] && !DEX[from.from].baby && range(id).max < from.level;) id = from.from;
      const found = pool.get(id), {min, max} = range(id);
      if (found) Object.assign(found, {w: found.w + w, min: Math.min(found.min, min), max: Math.max(found.max, max)});
      else pool.set(id, {id, min, max, w});
    }
    // 任务锁住的物种不能通过备用表重新混进来。
    if (!pool.size) return fallbackPool(c,place,phase,weather,time).filter(x => !hidden.has(String(x.id)));
    return [...pool.values()];
  }

  function familyAt(c, id, level, ch) {
    const {EVOLUTIONS, FORMS, STORY} = c.ns, dexMax = STORY.regionOf(ch)?.dex?.[1] ?? 151, list = [id];
    for (let next; list.length < 3 && (next = (EVOLUTIONS[id] || []).find(x => (FORMS.baseOf(x.to) ?? x.to) <= dexMax && x.level && x.level <= level));) list.push(id = next.to);
    return list;
  }
  // 稀有果、谜芝果会改每种精灵的权重
  function liking(c, reg, boost) {
    const rare = c.ns.CONFIG.BUFF_BERRIES[boost.rare], dex = c.ns.CONFIG.BUFF_BERRIES[boost.dex]?.mult || 1;
    if (!rare && dex === 1) return null;
    return id => {
      const tier = rare && c.g.tierOf(id).key;
      return (!rare ? 1 : rare.only ? (tier === rare.only ? 1 : 0) : tier === rare.tier ? rare.mult : 1) *
        (c.s.dex?.[id]?.regs?.[reg] ? 1 : dex);
    };
  }
  function stagesOf(c, ids, like) {
    const odds = c.ns.CONFIG.STAGE_ODDS.slice(0, ids.length), plain = ids.map((id, i) => ({id, p: odds[i] / sum(odds)}));
    if (!like) return plain;
    const weighted = plain.map(x => ({id: x.id, p: x.p * like(x.id)})), total = sum(weighted.map(x => x.p));
    return total > 0 ? weighted.map(x => ({id: x.id, p: x.p / total})) : plain;
  }
  // 第 k 场在这条路线上会是谁。只有进化阶段是随机的，所以带概率
  // 同一路段在不同闪点重复出现。果子权重和进化概率可以复用，场次抽取必须单独计算。
  const weighted = new WeakMap();
  function weightedPool(c, place, pool, boost, like) {
    if (!like) return pool;
    let cache = weighted.get(pool);
    const stamp = boost.dex ? (c.dexStamp ??= dexStamp(c)) : '';
    if (!cache) weighted.set(pool, cache = new Map());
    const key = [place.reg, boost.rare, boost.dex, stamp].join('|');
    if (cache.has(key)) return cache.get(key);
    const changed = pool.map(x => ({...x, w: x.w * sum(stagesOf(c, familyAt(c, x.id, x.max, place.ch)).map(o => o.p * like(o.id)))}));
    const list = changed.some(x => x.w > 0) ? changed : pool;
    if (cache.size >= 16) cache.clear();
    cache.set(key, list);
    return list;
  }
  function drawAt(c, place, k, time, boost, explicitPool) {
    const {ns, g} = c, phase = phaseIn(c, place, time);
    const pool = explicitPool || poolOf(c, place, phase, weatherIn(c, place, time), time);
    if (!pool.length) return [];
    let step = 0;
    // 同一场次的随机数与地图、树果组合无关。
    if (c.rollK !== k) { c.rollK=k; c.wildRolls=[]; }
    const roll = () => { const index=step++; return c.wildRolls[index] ??= g.fixedRoll('wildsp',k,index); };
    const myth = ns.STORY.regionOf(place.ch).mythical;
    if (myth && roll() < ns.STORY.MEW_CHANCE) return [{id: myth.id, p: 1}];
    const like = liking(c, place.reg, boost);
    const list = weightedPool(c, place, pool, boost, like);
    let left = roll() * sum(list.map(x => x.w)), hit = list[0], level = hit.min;
    const found = list.find(x => (left -= x.w) <= 0);
    if (found) { hit = found; level = hit.min + Math.floor(roll() * (hit.max - hit.min + 1)); }
    return stagesOf(c, familyAt(c, hit.id, level, place.ch), like).filter(x => x.p > 0).map(x => {
      let picked = x.id;
      while (place.node.dex && (picked < place.node.dex[0] || picked > place.node.dex[1]) && g.PREVO[picked]) picked = g.PREVO[picked].from;
      const id = ns.FORMS.vivillonHere?.(picked, k) ?? picked;
      return {id: ns.FORMS.femaleHere?.(id, k) ?? id, p: x.p};
    });
  }
  // 合众现象只认本次路线已经生成的野怪格。重进地图可能换格或变成道具。
  function phenomenonAt(c, place, node, k, time, boost = {}) {
    if (node?.type !== 'wild' || !node.phenom) return [];
    const {ns, g} = c, kind = ns.CONFIG.PHENOMENA?.KINDS?.[node.phenom];
    if (!kind?.pool) return [];
    const weather = weatherIn(c, place, time), phase = phaseIn(c, place, time);
    const inRange = id => !node.dex || id >= node.dex[0] && id <= node.dex[1];
    const pool = poolOf(c, place, phase, weather, time).filter(x => inRange(x.id));
    if (!pool.length) return [];
    // 游戏先用 wildsp 的 0、1 号抽取基础等级，第 2 号决定现象分支。
    // 天气加权追加在原池末尾，不能和原有的同编号条目合并，否则会改变抽取区间。
    const branches = [...Object.entries(kind.pool), ...Object.entries(weather && node.phenomW?.[weather] || {})];
    if (!branches.length) return [];
    const roll = index => g.fixedRoll('wildsp', k, index);
    let cursor = roll(2) * sum(branches.map(([, weight]) => weight));
    const branch = (branches.find(([, weight]) => (cursor -= weight) <= 0) || branches[0])[0];
    let outcomes;
    if (branch === 'local') {
      // 只有本地分支重新抽取普通物种和等级，沿用稀有度果与谜芝果对家族及进化阶段的权重。
      const like = liking(c, place.reg, boost);
      const weights = like && pool.map(x => x.w * sum(stagesOf(c, familyAt(c, x.id, x.max, place.ch)).map(o => o.p * like(o.id))));
      const odds = weights?.some(w => w > 0) ? weights : pool.map(x => x.w);
      let left = roll(3) * sum(odds);
      const index = odds.findIndex(w => (left -= w) <= 0), hit = pool[Math.max(0, index)];
      const level = hit.min + (index < 0 ? 0 : Math.floor(roll(4) * (hit.max - hit.min + 1)));
      outcomes = stagesOf(c, familyAt(c, hit.id, level, place.ch), like);
    } else if (branch === 'evolved') {
      // 每种本地精灵只看第一个合规进化，不检查等级；没有进化可选时回退到现象池首项。
      const max = ns.STORY.regionOf(place.ch)?.dex?.[1] ?? 151;
      const evolved = pool.map(({id}) => (ns.EVOLUTIONS[id] || [])
        .find(x => (ns.FORMS.baseOf(x.to) ?? x.to) <= max && !g.isLegend(x.to))?.to).filter(Boolean);
      outcomes = [{id:evolved.length ? evolved[Math.floor(roll(3) * evolved.length)] : Number(branches[0][0]), p:1}];
    } else outcomes = [{id:Number(branch), p:1}];
    const result = new Map();
    for (const row of outcomes) {
      if (!(row.id > 0 && row.p > 0)) continue;
      let id = row.id;
      while (!inRange(id) && g.PREVO?.[id]) id = g.PREVO[id].from;
      id = ns.FORMS.vivillonHere?.(id, k) ?? id;
      id = ns.FORMS.femaleHere?.(id, k) ?? id;
      result.set(id, (result.get(id) || 0) + row.p);
    }
    return [...result].map(([id,p]) => ({id,p}));
  }
  // 幽灵要先拿到西尔佛检视镜才能抓
  const isVeiled = (c, place, id) => {
    const veil = place.step.veil;
    return !!veil && !c.a.gifts?.[veil.after] && (!!veil.types?.some(type => c.g.DEX[id]?.types.includes(type)) || !!veil.ids?.includes(id));
  };

  /* ---------- 闪光场次和捕获 ---------- */
  const boostAt = (c, at) => ({rare:c.g.buff('rare',at)?.key, dex:c.g.buff('dex',at)?.key});
  const berryMult = (c, family, at) => c.ns.CONFIG.BUFF_BERRIES[c.g.buff(family, at)?.key]?.mult || 1;
  const shinyRolls = new Map();
  function shinyRoll(c, k) {
    const key = c.account + '|' + k;
    if (!shinyRolls.has(key)) {
      if (shinyRolls.size > 60000) shinyRolls.clear();
      shinyRolls.set(key, c.g.fixedRoll('wild', k));
    }
    return shinyRolls.get(key);
  }
  function catchRoll(c, k) {
    if (c.catchK !== k) {
      c.catchK = k;
      c.catchRoll = Math.max(...[0, 1, 2, 3].map(i => c.g.fixedRoll('wildcatch', k, i))) ** 4;
    }
    return c.catchRoll;
  }
  function catchChance(c, id, mult) {
    const {CONFIG} = c.ns, mon = c.g.DEX[id];
    const base = mon.legendary || mon.mythical ? CONFIG.LEGENDARY_CAPTURE_RATE / 255 : mon.captureRate * CONFIG.CAPTURE_BONUS / 255;
    return Math.min(CONFIG.CAPTURE_MAX * mult, base * mult);
  }
  // 交换是一进一出，总数不变，所以还要看手上有哪些异色
  const boxOf = ({s}) => [Object.keys(s.dex || {}).length, s.stats?.caught, s.stats?.evolutions, s.stats?.hatched, s.mons?.length,
    (s.mons || []).reduce((total, mon) => mon.shiny ? total + mon.id * mon.id : total, 0)].join();
  // 游戏判断重复要翻遍整个仓库，仓库没变就记住答案
  let dupCache = {};
  function isDup(c, id, reg, shiny = true) {
    const box = c.box ??= c.account + '|' + boxOf(c);
    if (dupCache.box !== box) dupCache = {box, known: new Map()};
    const key = id + reg + shiny;
    if (!dupCache.known.has(key)) dupCache.known.set(key, c.g.isDup({id, shiny, reg}, reg));
    return dupCache.known.get(key);
  }
  const CATCH_BERRIES = ['razz-berry', 'golden-razz-berry'], STARF = 'starf-berry';
  // 库存要多于保底数才算有果可吃
  const hasBerry = (c, key, keep) => c.g.itemCount(key) > (keep || 0);
  // 换掉正在生效的果，游戏会弹窗问，也浪费，所以同类的别种果没过期就不吃
  const canEat = (c, family, key) => { const on = c.g.buff(family); return !on || on.key === key; };
  function captureAt(c, id, reg, k, at, keep, forecast) {
    const {g, a} = c, set = a.capture || {};
    const projected = forecast?.buffs?.capture;
    const mult = projected?.until > at ? c.ns.CONFIG.BUFF_BERRIES[projected.key]?.mult || 1 : berryMult(c, 'capture', at), need = catchRoll(c, k), prob = catchChance(c, id, mult);
    let status = 'success', berry, short;
    if (!set.on || !set.shiny && ['new', 'missing'].includes(set.target) && c.s.dex?.[id]?.regs?.[reg] && !g.fitsFamily({id, shiny: true, reg}, reg)) status = 'settings';
    else if (isDup(c, id, reg)) status = 'duplicate';
    else if (!g.hasRoom()) status = 'full';
    else if (prob <= need) {
      status = 'fail';
      const active = projected?.until > at ? projected.key : g.buff('capture',at)?.key;
      const enough = CATCH_BERRIES.filter(key => (!active || active === key) && catchChance(c, id, c.ns.CONFIG.BUFF_BERRIES[key].mult) > need);
      berry = enough.find(key => hasBerry(c, key, (keep || 0) + (forecast?.spent?.[key] || 0)));
      if (!berry) short = enough[0];
    }
    return {status, prob, berry, short};
  }
  const captureRank = ({status, berry}) => status === 'success' ? 4 : berry ? 3 : status === 'duplicate' ? 2 : status === 'fail' ? 0 : 1;

  function wildBefore(place, phase, low) {
    return sum(place.earlier.map(step => step.kind === 'route' && isOpenStep(step, phase, low) ? step.wild || 0 : 0));
  }
  // 查 24 小时时，天气和昼夜没变的路段不用重抽
  function drawsFor(c, place, time, draws) {
    const key = [place.index, phaseIn(c, place, time), weatherIn(c, place, time), time.season, time.day].join('|');
    if (!draws.has(key)) draws.set(key, new Map());
    return draws.get(key);
  }
  const RARE_KEYS = ['cheri-berry','bluk-berry','nanab-berry'], ENIGMA = 'enigma-berry';
  const FRUIT = {[STARF]:'星桃果', [ENIGMA]:'谜芝果', 'cheri-berry':'樱子果','bluk-berry':'墨莓果','nanab-berry':'蕉香果'};
  const PHENOM = {grass:'摇晃草',dust:'沙尘',shadow:'桥影',ripple:'水坑'};
  // 只枚举不会覆盖现有效果的组合。详情保留缺库存或开关未开的条件，执行只用当前可行组合。
  function variants(c, at, allow, keep, full, forecast) {
    const buff = family => {
      const projected = forecast?.buffs?.[family];
      return projected?.until > at ? projected.key : c.g.buff(family, at)?.key;
    };
    const current = {rare:buff('rare'),dex:buff('dex'),shiny:buff('shiny')};
    const issue = key => {
      const permission = key === STARF ? 'starf' : key === ENIGMA ? 'enigma' : 'rare';
      if (!allow[permission]) return '未允许吃' + FRUIT[key];
      if (c.g.itemCount(key) - (forecast?.spent?.[key] || 0) <= keep) return FRUIT[key] + '库存不足或已到保留量';
      return '';
    };
    const rareKeys = current.rare ? [current.rare] : ['',...RARE_KEYS];
    const dexKeys = current.dex ? [current.dex] : ['',ENIGMA];
    const combos = [], starIssue = issue(STARF);
    for (const rare of rareKeys) for (const dex of dexKeys) {
      const keys = [rare !== current.rare && rare, dex !== current.dex && dex].filter(Boolean);
      const problems = keys.map(issue).filter(Boolean);
      if (full || !problems.length) combos.push({boost:{rare,dex},tag:rare + '|' + dex,
        // 每种吃法只拼一次字，几万次比较都用同一份
        plain:{berryKeys:keys, requirements:problems.join('、')},
        star:{berryKeys:[STARF,...keys], requirements:[starIssue,...problems].filter(Boolean).join('、')}});
    }
    return {combos, starIssue, shiny: c.ns.CONFIG.BUFF_BERRIES[current.shiny]?.mult || 1};
  }
  // 星桃果按路段所属地区判断。某一地区自然能闪时，仍保留其他地区吃果后才会闪的候选。
  function sitesAt(c, k, time, {only, allow={}, keep=0, full=false, draws, forecast, landingHere, margin=0} = {}) {
    const roll = shinyRoll(c, k), rates = {}, sites = [], far = [];
    const {combos, starIssue, shiny} = variants(c,time.at + margin,allow,keep,full,forecast);
    const star = starfMult(c), all=places(c);
    // 已生成的城镇问号格有独立物种池，换图即失效。传说区域前的 way 格没有野怪序号。
    const odd=landingHere?.node?.special && landingHere.node.pool?.length && landingHere.place;
    for (const place of odd ? [...all,odd] : all) {
      if (!isOpenPlace(c, place)) continue;
      const rate = rates[place.reg] ??= c.g.shinyRate(place.reg);
      const need = roll >= Math.min(1,rate*shiny);
      if (need && (roll >= Math.min(1,rate*star) || !full && starIssue)) continue;
      const phase = phaseIn(c, place, time), open = isOpenStep(place.step,phase,time.low);
      const landed = landingHere?.place === place ? landingHere : null;
      if (!open && !landed) continue;
      const before = wildBefore(place,phase,time.low), known = draws && place!==odd && drawsFor(c,place,time,draws);
      let specialPool;
      if (place===odd) {
        const tags = place.indoor ? [] : [phase==='morning'?'day':phase,time.season,weatherIn(c,place,time)];
        specialPool=place.node.pool.filter(row=>!row.when || row.when.some(x=>tags.includes(x)));
      }
      for (const combo of combos) {
        const add = (outcomes, actual, sourceNote='') => {
          const outs = outcomes.filter(x => (!only || only.includes(x.id)) && !isVeiled(c,place,x.id));
          if (!outs.length) return;
          if (isFarSide(c,place.reg)) { far.push(...outs.map(x=>x.id)); return; }
          const {berryKeys,requirements} = need ? combo.star : combo.plain;
          sites.push({place,before,wild:place.step.wild,outs,actual,sourceNote,berryKeys,requirements,boost:combo.boost});
        };
        if (specialPool) { add(drawAt(c,place,k,time,combo.boost,specialPool),true,'当前问号格'); continue; }
        if (open || landed?.plain) {
          let outs = known && known.get(combo.tag);
          if (!outs) { outs = drawAt(c,place,k,time,combo.boost); if (known) known.set(combo.tag,outs); }
          add(outs,!!landed?.plain);
        }
        if (landed?.node.phenom) {
          const node = landed.node;
          add(phenomenonAt(c,place,node,k,time,combo.boost),true,PHENOM[node.phenom] || '特殊现象');
        }
      }
    }
    return {sites, far};
  }

  const zh = (c, text) => c.ns._t?.(text) || text || '';
  function placeText(c, place) {
    return {chapter: zh(c, c.ns.STORY.CHAPTERS[place.ch].name), route: zh(c, place.step.name)};
  }

  const nextWild = c => {
    const b = c.a.battle;
    // 没打完就离开，这一场的序号会退回来
    return b?.kind === 'wild' && Number.isInteger(b.wk) && c.n === b.wk + 1 ? b.wk : c.n;
  };

  const DAY_MS = 864e5;
  const starfMult = c => c.ns.CONFIG.BUFF_BERRIES[STARF]?.mult || 1;
  // 往后找会出闪的场次。pace 是平均每场毫秒数，用来估计到时的天气和昼夜。
  // starf：'need' 要吃星桃果才会闪，'on' 靠正在生效的星桃果，空的不用吃
  function points(c, {limit = 12, pace}) {
    const w = nextWild(c), base = Math.max(0, ...c.ns.STORY.REGIONS
      .filter(r => r.key && r.open && !isFarSide(c, r.key)).map(r => c.g.shinyRate(r.key)));
    const list = [], last = w + Math.min(50000, Math.ceil(DAY_MS / pace)), top = Math.max(starfMult(c), berryMult(c, 'shiny', c.now));
    for (let k = w; k < last && list.length < limit; k++) {
      const roll = shinyRoll(c, k);
      if (roll >= base * top) continue;
      const at = c.now + (k - w) * pace;
      list.push({k, at, starf: roll < base ? '' : roll < base * berryMult(c, 'shiny', at + pace) ? 'on' : 'need'});
    }
    return list;
  }

  const famOf = (c, id) => c.g.famRoot(id);
  const megaIds = c => c.megas ??= new Set((c.ns.FORMS.LIST || []).filter(x => x.mega && c.g.DEX[x.id]).map(x => famOf(c, x.base)));
  const dexReg = (c, id) => c.g.regionOfDex(c.ns.FORMS.baseOf(id) ?? id);
  // 游戏的 shinyGot 用于地区图鉴加成，会把家电洛托姆算进本体。定向捕获必须用精确编号。
  const ROTOM = new Map([
    [479, ['普通', 'rotom-tv', '森之洋馆夜间、荒废酒店']],
    [47901, ['加热', 'rotom-heat', '227号道路，晴天或火山灰']],
    [47902, ['清洗', 'rotom-wash', '213号道路，下雨或雷暴']],
    [47903, ['结冰', 'rotom-frost', '217号道路，夜间暴风雪']],
    [47904, ['旋转', 'rotom-fan', '山谷发电厂，雷暴']],
    [47905, ['切割', 'rotom-mow', '自豪的后院，白天']]
  ]);
  const exactShiny = c => c.exactShiny ??= new Set([...(c.g.ownedMons?.() || c.s.mons || []), ...(c.g.tradingMons?.() || [])]
    .filter(mon => mon?.shiny && !mon.lent).map(mon => Number(mon.id)));
  const separate = id => ROTOM.has(id) || id === 421 || id === 555 || id === 42101 || id === 55501;
  const hasShiny = (c, id) => !!c.s.dex?.[id]?.shiny || (separate(id) ? exactShiny(c).has(id) : !!c.g.shinyGot?.(id));
  // 图鉴的一个条目可以涵盖多种形态；手选和原来的逐形态愿望仍按精确编号匹配。
  const dexEntry = (c,id) => c.ns.UNOWN?.isUnown?.(id) ? 201 : c.ns.FORMS.baseOf(id) ?? id;
  function entryCollected(c,id) {
    const base=dexEntry(c,id);
    return !!c.g.shinyGot?.(base) || hasShiny(c,id) || hasShiny(c,base);
  }
  const roadName = (c, id) => ROTOM.has(id) ? '洛托姆·' + ROTOM.get(id)[0] + '形态' : zh(c, c.g.DEX[id].name);
  const rotomHints = c => [...ROTOM].map(([id,[form,key,place]]) =>
    form + '形态（' + id + '） · ' + place + (c.a.gifts?.[key] ? ' · 已解锁' : ' · 需先完成对应定点捕获'));
  const rotomState = c => [...ROTOM].map(([id,[,key]])=>({id, unlocked:!!c.a.gifts?.[key], collected:hasShiny(c,id)}));
  function famShiny(c, id) {
    const fam = famOf(c, id), known = c.famShiny ??= new Map();
    if (!known.has(fam)) known.set(fam, c.g.familyOf(fam).some(x => hasShiny(c, x)));
    return known.get(fam);
  }
  /* 「盒子里没有的闪」：一种都要能有一只，手里一只顶一种——它自己，或者它真能进化成的。
   * 特殊形态照游戏的来：洛托姆和家电、花蓓蓓的颜色这些互相变不了，各算各的。
   * 彩粉蝶的花纹、高傲雉鸡和火炎狮的雌雄，进化时由游戏定，同一种有两只以后才改给别的；花纹只有所在时区的那几种 */
  const growInto = ({g, ns:{FORMS}}, id) => (g.familyKids?.(id) || []).flatMap(to => {
    if (to === 666 && FORMS?.vivillonPool) return FORMS.vivillonPool();
    const she = FORMS?.LIST?.find(x => x.female && x.base === to)?.id;
    return she && !FORMS.LIST.some(x => x.female && (x.base === id || x.id === id)) ? [to, she] : [to];
  });
  const baseId = (c, id) => c.ns.FORMS?.baseOf?.(id) ?? id;
  // 一只异色算在哪一伙里：花纹、雌雄要和进化成它们的算在一起
  function crewOf(c, id) {
    const crews = c.crews ??= new Map(), build = root => {
      if (crews.has(root)) return crews.get(root);
      const kinds = new Set([root]);
      for (const at of kinds) for (const to of growInto(c, at)) kinds.add(to);
      // 去不了的地区才有的进化不算
      const open = new Set(c.g.famPlaces?.(root) || kinds);
      for (const at of kinds) if (at !== root && !open.has(at) && !open.has(baseId(c, at))) kinds.delete(at);
      const crew = {kinds, held: []};
      crews.set(root, crew);
      return crew;
    };
    const wide = build(famOf(c, baseId(c, id)));
    return wide.kinds.has(id) ? wide : build(famOf(c, id));
  }
  // 手里留着的异色。变成 Mega 样子存着的，当成它的本体
  function keptShiny(c) {
    if (c.keptShiny) return c.keptShiny;
    c.keptShiny = new Set();
    for (const mon of [...c.g.ownedMons?.() || c.s.mons, ...c.g.tradingMons?.() || []]) {
      if (!mon?.shiny || mon.lent || !c.g.DEX[mon.id]) continue;
      const id = c.ns.FORMS?.isMega?.(mon.id) ? baseId(c, mon.id) : mon.id;
      c.keptShiny.add(id);
      crewOf(c, id).held.push(id);
    }
    return c.keptShiny;
  }
  // 再抓几只这个，还能多补上几种。都顶满了是 0。Mega 样子不算一种
  function boxGain(c, id) {
    const known = c.boxGain ??= new Map(), own = keptShiny(c);
    if (!known.has(id)) {
      const {kinds, held} = crewOf(c, id);
      known.set(id, !kinds.has(id) ? Number(!own.has(id)) : openFamilySlots({famPlaces: () => [...kinds], familyKids: at => growInto(c, at)}, {isMega: () => false}, id, held));
    }
    return known.get(id);
  }
  // 蛋孵出来可能是哪几种：飘浮泡泡看孵化时的天气，轻飘飘分雌雄，别的就是它自己
  const hatchesOf = ({ns:{FORMS}}, egg) => [egg, ...(FORMS?.LIST || []).filter(x => x.base === egg && (x.female || x.weather?.length)).map(x => x.id)];
  const eggGain = (c, egg) => hatchesOf(c, Number(egg)).reduce((sum, id) => sum + boxGain(c, id), 0);
  // 挑选和筛选要用到的精灵资料。boxGain：再抓几只还有用；inBox：手里就有这一只
  const describe = (c, id) => ({
    id, fam: famOf(c, id), name: roadName(c, id), reg: dexReg(c, id), tier: c.g.tierOf(id)?.key, types: c.g.DEX[id].types,
    collected: hasShiny(c, id), entryCollected:entryCollected(c,id), famNew: !famShiny(c, id), boxGain: boxGain(c, Number(id)), inBox: keptShiny(c).has(Number(id)), owned: c.s.dex?.[id]?.caught > 0, mega: megaIds(c).has(famOf(c, id))
  });

  /* 抓到这只异色，地区异色图鉴能多点亮几种：它自己和往上进化的，还没点亮的都算。一只只能走一条进化路，分支取最多的那条。
   * 名单用游戏算图鉴加成的那份。手里已有的异色本来就能进化补上的不算，另外写明 */
  let gainCache = {};
  function dexGain(c, id) {
    const {g, s, ns} = c, box = c.account + '|' + boxOf(c);
    if (gainCache.box !== box) {
      const next = new Map();
      for (const [to, row] of Object.entries(g.PREVO)) if (row?.from != null && g.DEX[to] && !ns.FORMS.isForm?.(+to) && !ns.FORMS.isMega?.(+to)) (next.get(row.from) || next.set(row.from, []).get(row.from)).push(+to);
      const counted = new Set(ns.STORY.REGIONS.filter(region => region.key && region.open && region.dex).flatMap(region => g.shinyDex(region.key).ids || []));
      const lacks = x => counted.has(x) && !g.shinyGot(x), best = (x, used, seen = []) => {
        if (seen.includes(x)) return [];
        const tails = (next.get(x) || []).map(to => best(to, used, [...seen, x])).sort((a, b) => b.length - a.length);
        return [...lacks(x) && !used.has(x) ? [x] : [], ...tails[0] || []];
      };
      gainCache = {box, best, held: (g.ownedMons?.() || s.mons).filter(mon => mon.shiny && !mon.lent).map(mon => ns.FORMS.baseOf(mon.id) ?? mon.id), known: new Map()};
    }
    const {best, held, known} = gainCache, base = ns.FORMS.baseOf(id) ?? id;
    if (known.has(base)) return known.get(base);
    // 同家族已有的异色各走各的路，先把它们能补的划掉
    const fam = famOf(c, base), used = new Set();
    for (const mine of held.filter(x => famOf(c, x) === fam)) for (const x of best(mine, used)) used.add(x);
    const mine = [...used], path = best(base, used);
    // 孵蛋用：进化后才有的那几种，一颗蛋只补得上一条路。more 是还值得孵几颗，grow 是进化后能补上的
    const grow = new Set();
    let more = 0;
    for (let road = path; road.length && more < 12; road = best(base, used), more++) for (const x of road) { used.add(x); if (x !== base) grow.add(x); }
    const result = {gain: path.map(x => zh(c, g.DEX[x].name)), mine: mine.map(x => zh(c, g.DEX[x].name)), more, grow: [...grow]};
    known.set(base, result);
    return result;
  }

  // 从 from 起的 24 小时，按天气、昼夜、潮汐切成一段段
  function spans(c, from) {
    const step = 18e5, list = [];
    for (let at = from; at < from + DAY_MS; at = (Math.floor(at / step) + 1) * step) {
      const time = timeAt(c, at), key = [time.slot, time.phase, time.season, time.low, time.day].join();
      if (list.at(-1)?.key === key) continue;
      if (list.length) list.at(-1).until = at;
      list.push({at, key, time, until: from + DAY_MS});
    }
    return list;
  }
  const spanText = (c, place, time) => {
    const phase = c.ns.DAYTIME.PHASES.find(x => x.key === phaseIn(c, place, time)), weather = !place.indoor && weatherIn(c, place, time);
    return [phase && zh(c, phase.name), weather && zh(c, c.ns.WEATHER.info(weather)?.name)].filter(Boolean).join('·');
  };

  // 先按可达性、捕获条件挑路线，再看概率和成本。独立保留本章及各地区的最佳结果。
  function point(c, {k, at, keep=0, full=false, allow={}, forecast, pace=0}) {
    const time = timeAt(c, Math.max(at, c.now)), left = k - nextWild(c);
    const land = left < c.a.nodes.length ? landing(c,k) : null;
    const rows = new Map(), caps = new Map(), draws = full ? new Map() : null;
    const capture = (id,reg,t,stamp) => {
      const key = id + '|' + reg + stamp;
      if (!caps.has(key)) caps.set(key, captureAt(c,id,reg,k,t,keep,forecast));
      return caps.get(key);
    };
    const viable = cap => cap.status === 'success' || !!cap.berry && allow.catch;
    function better(a,b) {
      if (!b) return true;
      if (a.rank>=9 && b.rank>=9 && a.wait!==b.wait) return !a.wait;
      if (a.rank!==b.rank) return a.rank>b.rank;
      if (a.wait!==b.wait) return !a.wait;
      if (a.wait && a.from!==b.from) return a.from<b.from;
      if (a.p!==b.p) return a.p>b.p;
      if (a.berryKeys.length!==b.berryKeys.length) return a.berryKeys.length<b.berryKeys.length;
      if (a.actual!==b.actual) return a.actual;
      return a.place.fights<b.place.fights;
    }
    const sameKeys = (a,b) => a === b || a.length === b.length && a.every((key,i) => key === b[i]);
    let far = false;
    // 详情还会检查未来天气。只沿相同的可用窗口延长，不能把中间不可用的空档补成可用。
    const collect = (t, span, current) => {
      const found = sitesAt(c,k,t,{allow,keep,full,draws,forecast,margin:pace,landingHere:current?land:null});
      if (current) far = !!found.far.length;
      const when = t.at + pace, stamp = '|' + c.g.buff('capture',when)?.key + '|' + (forecast?.buffs?.capture?.until > when);
      for (const site of found.sites) {
        const {place,before,wild,actual,sourceNote,berryKeys,requirements} = site;
        const late = !actual && before > left, here = place.ch === c.a.chapter;
        const caught = site.outs.map(x=>({id:x.id,p:x.p,cap:capture(x.id,place.reg,when,stamp)}));
        const pf = late ? 0 : sum(caught.filter(x=>viable(x.cap)).map(x=>x.p));
        for (const {id,p,cap} of caught) {
          const rank = (late ? -30 : 0) + (requirements ? -12 : 0) + (viable(cap) ? 6 : 0) + captureRank(cap);
          let group=rows.get(id);
          if (!group) rows.set(id,group={regions:new Map(), places:new Set()});
          const update = previous => {
            if (previous && span && previous.until===span.at && previous.place===place &&
                previous.sourceNote===sourceNote && previous.requirements===requirements &&
                previous.rank===rank && previous.p===p && sameKeys(previous.berryKeys,berryKeys)) {
              previous.until=span.until;
              return previous;
            }
            if (previous && previous.rank > rank) return previous;
            // 现在就能去的，不会被「要等」的顶掉
            if (previous && !current && !previous.wait && (previous.rank === rank || previous.rank >= 9 && rank >= 9)) return previous;
            const row={id,p,pf,capture:cap,place,rank,before,wild,actual,here,sourceNote,berryKeys,requirements,boost:site.boost,
              late,wait:!current,from:t.at,until:span?.until,time:t};
            return better(row,previous) ? row : previous;
          };
          if (current) group.places.add(place.index);
          group.best=update(group.best);
          group.regions.set(place.reg,update(group.regions.get(place.reg)));
          if (here) group.here=update(group.here);
        }
      }
    };
    if (full) {
      const periods=spans(c,time.at);
      for (let i=0; i<periods.length;i++) collect(periods[i].time,periods[i],i===0);
    } else collect(time,null,true);

    const result = new Map();
    for (const [id,group] of rows) {
      const data={...describe(c,id), ...ROTOM.has(id) && {roadFam:479}, ...full && {dex:dexGain(c,id)}};
      const render = ({rank,place,before,wild,time:t,boost,...row}) => ({
        ...data,...row,...shaky(c,{place,boost,...row},k,t) && {shaky:true},...placeText(c,place),placeReg:place.reg,placeCh:place.ch,startAt:before+2,places:group.places.size||1,
        ...(row.until >= time.at + DAY_MS && {until:undefined}),
        ...full && {patch:[before+1,before+wild],when:spanText(c,place,t)}
      });
      const row=render(group.best);
      if (full || group.regions.size>1) row.regionOptions=Object.fromEntries([...group.regions].map(([reg,item])=>[reg,render(item)]));
      if (group.here && (full || !row.here)) row.hereOption=render(group.here);
      result.set(id,row);
    }
    const {BUFF_BERRIES,CAPTURE_MAX}=c.ns.CONFIG;
    const best=Math.max(berryMult(c,'capture',time.at),...CATCH_BERRIES.map(key=>hasBerry(c,key,keep)?BUFF_BERRIES[key].mult:1));
    return {k,hopeless:CAPTURE_MAX*best<=catchRoll(c,k),far,rows:[...result.values()],
      ...full && {misses:missesAt(c,time,result),rotomHints:rotomHints(c)}};
  }
  // 靠谜芝果才遇得到的。谜芝果按「当地抓没抓过」加权，路上抓到一只当地新的，这一场就可能换成别的
  const shaky = (c, {id, place, boost, berryKeys, sourceNote}, k, time) => berryKeys.includes(ENIGMA) ||
    !!boost.dex && !sourceNote && !drawAt(c, place, k, time, {...boost, dex:''}).some(x => x.id === id);
  // 这一场遇不到的精灵，按原因分开
  function missesAt(c, time, rows) {
    const inPool = new Set(), inTable = new Set();
    for (const place of places(c)) {
      if (!isOpenPlace(c, place) || isFarSide(c, place.reg)) continue;
      const phase = phaseIn(c, place, time), dexMax = c.ns.STORY.regionOf(place.ch).dex[1];
      if (isOpenStep(place.step, phase, time.low)) for (const x of poolOf(c, place, phase, weatherIn(c, place, time), time)) inPool.add(x.id);
      for (const [when, list] of Object.entries(c.ns.HABITATS?.[place.habitat] || {})) {
        if (when === 'lv' || when.startsWith('quest:') || !list || typeof list !== 'object') continue;
        for (const [id, weight] of Object.entries(list)) if (weight > 0 && c.g.DEX[id] && (c.ns.FORMS.baseOf(+id) ?? +id) <= dexMax && !c.g.isLegend(+id)) inTable.add(+id);
      }
    }
    const names = list => [...new Set(list.sort((x, y) => x - y).map(id => roadName(c,id)))];
    const all = [...rows.values()];
    return {
      draw: names([...inPool].filter(id => !rows.has(id))),
      none: names([...inTable].filter(id => !inPool.has(id) && !rows.has(id))),
      time: names(all.filter(x => x.wait).map(x => x.id)),
      ball: names(all.filter(x => x.capture.status === 'fail' && !x.capture.berry).map(x => x.id))
    };
  }
  // 可以加进愿望单的精灵：野外遇得到的，加上培育屋下得出的
  function catalog(c) {
    const wild = new Set(), {g, ns} = c, open = new Set(ns.STORY.REGIONS.filter(r => r.open).map(r => r.key));
    for (const table of Object.values(ns.HABITATS || {})) {
      for (const [when, list] of Object.entries(table || {})) if (when !== 'lv' && list && typeof list === 'object') for (const id of Object.keys(list)) wild.add(+id);
    }
    for (const place of places(c)) {
      for (const id of place.node.species || []) wild.add(+id);
      for (const row of place.node.pool || []) wild.add(+row.id);
      for (const list of Object.values(place.step.phenom || {})) for (const id of Object.keys(list || {})) if (+id > 0) wild.add(+id);
    }
    for (const group of Object.values(ns.CONFIG.PHENOMENA?.KINDS || {})) {
      for (const id of Object.keys(group.pool || {})) if (+id > 0) wild.add(+id);
    }
    for (const bonus of [...(ns.CONFIG.DAILY_SPOTS || []), ...Object.values(ns.CONFIG.ZONE_EXTRAS || {})]) {
      for (const list of [bonus.pool, ...Object.values(bonus.when || {})]) for (const id of Object.keys(list || {})) if (+id > 0) wild.add(+id);
    }
    for (const id of [...wild]) if (g.DEX[id] && !ns.FORMS.isForm(id)) for (const x of g.familyOf(id)) if (!ns.FORMS.isMega(x)) wild.add(x);
    const score = id => ns.WorldTrade?.shinyScore?.(id) || 0;
    const ids=Object.keys(g.DEX).map(Number), eggs=new Map();
    // 亲代的图鉴编号不一定是蛋的编号。按实际产蛋结果去重，保留进化型和特殊形态的搜索名。
    for (const id of ids) {
      if (id===g.DITTO || !open.has(dexReg(c,id)) || !g.canLay({id})) continue;
      const egg=eggOf(c,id);
      if (!g.DEX[egg]) continue;
      if (!eggs.has(egg)) eggs.set(egg,[]);
      if (egg!==id) eggs.get(egg).push({id,name:zh(c,g.DEX[id].name)});
    }
    // 共用目录仍保留亲代形态的资料供图鉴判断，只有真正能产出的蛋才进入孵蛋候选。
    const sources=new Set([...eggs.values()].flat().map(x=>x.id));
    return ids.filter(id => !ns.FORMS.isMega(id) && open.has(dexReg(c,id)) &&
        (eggs.has(id) || !g.isLegend(id) && (wild.has(id) || sources.has(id) && !g.PREVO[id])))
      .map(id => ({...describe(c,id),...ROTOM.has(id) && {roadFam:479},form:ns.FORMS.isForm(id),
        wild:!g.isLegend(id)&&wild.has(id),egg:eggs.has(id),eggSources:eggs.get(id),score:score(id)}));
  }
  const regions = c => c.ns.STORY.REGIONS.filter(r => r.key && r.open).map(r => {
    const dex = c.g.shinyDex(r.key);
    return {key: r.key, name: zh(c, r.name), got: dex.n, all: dex.all, need: dex.need, bonus: dex.bonus, per: dex.per};
  });

  /* ---------- 状态和进图 ---------- */
  function busyReason(c) {
    const {ns, g, a} = c;
    if (ns.TabLock?.lost) return 'tab';
    if ((ns.CatchUp?.held ?? ns.CatchUp?.pending) || ns.Adventure.simulating || g.inSandbox?.()) return 'catchup';
    if (a.event || a.zone || a.tower || a.league) return 'special';
    return a.pending ? 'pending' : '';
  }
  // 影响预测的东西合成一串，变了才需要重算
  // 谜芝果按捕获地区加权。不能只用图鉴总数作为缓存键。
  function dexStamp(c) {
    let hash = 0;
    for (const [id, row] of Object.entries(c.s.dex || {})) {
      let bits = row?.shiny ? 1 : 0;
      for (const region of c.ns.STORY.REGIONS) if (region.key) bits = bits*2 + Number(!!row?.regs?.[region.key]);
      hash = (Math.imul(hash, 31) + Number(id)*256 + bits) | 0;
    }
    return hash;
  }
  function stampOf(c) {
    const {s, a, g} = c, time = timeAt(c, c.now);
    // 队伍变化、地区图鉴、任务解锁和库存都能改变候选。
    const box = s.buffs?.dex || !a.capture?.shiny ? boxOf(c) : s.mons.reduce((total, mon) => mon.shiny ? total + mon.id + 1e6 : total, 0);
    return encode([c.account, s.link?.side, a.unlocked, giftStamp(c), s.buffs, a.capture, s.roam?.at,
      box, g.hasRoom(), time.slot, time.phase, time.low, time.day, c.dexStamp ??= dexStamp(c),
      c.ns.STORY.REGIONS.filter(r => r.open && r.key).map(r=>[r.key,g.shinyRate(r.key)]),
      BERRY_KEYS.map(key=>g.itemCount(key))]);
  }
  // 正在打的异色
  function shinyFight(c) {
    const b = c.a.battle, mon = b?.kind === 'wild' && Number.isInteger(b.wk) && b.enemies?.find(x => x.shiny);
    if (!mon) return null;
    const reg = c.ns.STORY.regionOf(c.a.chapter).key, node = c.a.nodes[c.a.node];
    return {k: b.wk, id: mon.id, name: roadName(c, mon.id), chapter: zh(c, c.ns.STORY.CHAPTERS[c.a.chapter].name),
      route: zh(c, node?.name), status: captureAt(c, mon.id, reg, b.wk, c.now).status};
  }
  const BERRY_KEYS = [STARF, ...CATCH_BERRIES, ...RARE_KEYS, ENIGMA];
  function live(c) {
    return {
      account: c.account, wildN: nextWild(c), stamp: stampOf(c), busy: busyReason(c), now: c.now,
      routeStamp:encode([c.a.chapter, c.a.nodes.map(n=>[n.type,n.name,n.phenom,n.special,n.way,n.roamer,n.megaRaid])]),
      rotom:rotomState(c), buffMinutes:c.ns.CONFIG.BUFF_MIN || 60,
      grindScope: encode([c.account,c.s.link?.side,c.a.speed,c.a.unlocked,c.ns.CONFIG.VERSION]),
      chapter: c.a.chapter, league: !!c.ns.STORY.CHAPTERS[c.a.chapter]?.league, met: shinyFight(c), capture: !!c.a.capture?.on, reg: c.ns.STORY.regionOf(c.a.chapter).key,
      stock: Object.fromEntries(BERRY_KEYS.map(key => [key, c.g.itemCount(key)])), starfUntil: c.g.buff('shiny')?.until || 0,
      side: c.s.link ? zh(c, c.ns.STORY.REGIONS.find(r => r.key === c.s.link.to)?.name) : '',
      onNew: c.s.link?.side === 'to'
    };
  }

  // 按游戏实际生成的节点数，看第 k 场落在哪一格
  function landing(c, k) {
    const {a, ns} = c, b = a.battle;
    if (k<c.n || a.zone || a.event || a.tower || a.league) return null;
    let n = c.n;
    for (let i = a.node + (b ? 1 : 0); i < a.nodes.length; i++) {
      const node = a.nodes[i];
      // 游走和激活的限时 Mega 战都不推进普通野怪序号。现象变成道具时也跳过。
      if (node.type !== 'wild' || !node.event && node.roamer && ns.Roaming?.free(node.roamer) ||
          node.megaRaid && ns.MegaChapters?.active?.(node.megaRaid)) continue;
      if (n++ < k) continue;
      if (node.special && node.pool?.length && !node.event && !node.way) {
        const ch=a.chapter, step={...node,kind:'route',wild:1};
        const special={...node,bg:'prairie',climate:null,ch};
        const place={ch,step,node:special,index:-1,reg:ns.STORY.regionOf(ch).key,earlier:[],fights:0,indoor:node.indoor ?? ns.DAYTIME.indoorNode?.(node)};
        return {place,node,plain:false};
      }
      const possible = places(c).filter(x=>x.ch===a.chapter && x.step.name===node.name);
      const place = possible.find(x => String(x.step.areas)===String(node.areas) && String(x.node.lv)===String(node.lv)) ||
        (possible.length===1 ? possible[0] : null);
      return {place, node, plain: !node.phenom && !node.special && !node.way && !node.event};
    }
    return null;
  }

  // 章里有没领的礼物时，走到那里游戏会停下来等玩家选
  function waitsForPlayer(c, ch) {
    return c.ns.STORY.CHAPTERS[ch].steps.some(step =>
      step.kind === 'gift' && !c.a.gifts?.[step.gift.key] && (!step.badge || c.a.badges?.includes(step.badge)) ||
      step.kind === 'trade' && step.offers.some(([item]) => c.g.keyHeld(item) > 0));
  }

  function approach(c, site, left, now) {
    if (site.actual) return {site, before:0, wait:0, stops:false};
    const phase=phaseIn(c,site.place,now), before=wildBefore(site.place,phase,now.low);
    // 有连续草丛时在第 3 格前就能入图，给重排和临时改选留出一场。在联盟里等着时不走场次，落在草丛里哪一格都马上去
    const parked=!!c.ns.STORY.CHAPTERS[c.a.chapter]?.league;
    const patch=Math.min(left+1,before+(parked ? site.wild : Math.min(3,site.wild))), wait=left+1-patch;
    if (before>left || !isOpenStep(site.place.step,phase,now.low) && !wait) return null;
    return {site,before,wait,stops:waitsForPlayer(c,site.place.ch)};
  }

  // 靠谜芝果才遇得到的：从这一章开头走到第 patch 格，路上那几场会抓到谁也先算好，
  // 照抓到以后的图鉴再算一遍，第 k 场还是它才行
  function keeps(c, {place, boost, outs}, k, patch, time) {
    const phase=phaseIn(c,place,time), mult=berryMult(c,'capture',time.at), regs=new Set();
    const way=places(c).filter(x=>x.ch===place.ch && isOpenStep(x.step,phase,time.low)).flatMap(x=>Array(x.step.wild).fill(x));
    if (!c.a.capture?.on) return true;
    // 家族放满了的直接换成经验，一定算抓到，图鉴也会记
    const gets = (id,n) => isDup(c,id,place.reg,false) || c.g.hasRoom() && catchChance(c,id,mult)>catchRoll(c,n);
    for (let i=0;i<patch-1;i++) {
      const from=k-patch+1+i;
      for (const {id} of way[i] ? drawAt(c,way[i],from,time,boost) : []) {
        if (!c.s.dex?.[id]?.regs?.[place.reg] && gets(id,from)) regs.add(id);
      }
    }
    if (!regs.size) return true;
    const dex={...c.s.dex};
    for (const id of regs) dex[id]={...dex[id],regs:{...dex[id]?.regs,[place.reg]:1}};
    const after=drawAt({...c,s:{...c.s,dex},dexStamp:undefined},place,k,time,boost);
    return outs.every(x=>after.some(y=>y.id===x.id && y.p>=x.p-0.05));
  }
  // 换成晚几格再进图，少打几场就少几个变数。都会变时等到这一场再进，前面一场都不打
  function steady(c, path, k, left, time) {
    const {site,before,wait}=path;
    if (site.actual || !site.boost.dex || site.sourceNote) return path;
    for (let patch=left+1-wait; patch>before+1; patch--) if (keeps(c,site,k,patch,time)) return {...path,wait:left+1-patch};
    return {...path,wait:left-before,loose:before>0 && !keeps(c,site,k,before+1,time)};
  }

  // 换到某一章，或重开这一章。返回空表示已经进去了
  function enter(c, ch, go) {
    const b = c.a.battle;
    // 训练家战和游走神兽没有序号可退，等它打完；别的异色也不丢
    if (b && (b.kind !== 'wild' || b.wk !== nextWild(c) || b.enemies.some(x => x.shiny))) return 'fight';
    // 游戏在弹窗后面照常打，所以有弹窗也照样进图，不然会错过
    if (typeof c.ns.Adventure?.setChapter !== 'function') return 'unavailable';
    if (!go) return 'ready';
    window.SpiderGo.chapter(c.ns, ch, c.a.chapter === ch);
    return '';
  }

  // k 场要遇到 ids 里的任何一只，现在该留下、等着，还是进图。go 为真才真的进
  function steer(c, {account, k, ids, go, pace, eat, placeReg, placeCh}) {
    if (c.account !== account) return {state: 'account'};
    const busy = busyReason(c);
    if (busy === 'tab' || busy === 'catchup') return {state: 'busy', busy};
    const w = nextWild(c), left = k - w, met = shinyFight(c);
    if (met?.k === k) return {state: 'met', met};
    if (left < 0) return {state: 'passed'};
    if (busy) return {state: 'busy', busy};
    // 遇到谁看打到第 k 场时的天气和昼夜；草丛怎么排看进图这一刻
    const time = timeAt(c, c.now + left * pace), now = timeAt(c, c.now);
    // 果子要管到开打那一刻，多算一场的时间
    const eatTo=time.at+pace, land=landing(c,k);
    const {sites,far}=sitesAt(c,k,time,{only:ids,allow:eat,keep:eat.keep,landingHere:land,margin:pace});
    const chosen=sites.filter(site=>(!placeReg || placeReg===site.place.reg) && (placeCh == null || placeCh===site.place.ch));
    if (!chosen.length) return {state:'none',left,far:far.length>0};

    // 先剔除来不及到达的路段，再比较可抓概率，避免高概率但已错过的路线挡住备用路线。
    const caps=new Map();
    const options=[];
    for (const site of chosen) {
      const found=approach(c,site,left,now), path=found && steady(c,found,k,left,time);
      if (!path) continue;
      const hits=[];
      for (const x of site.outs) {
        const key=x.id+'|'+site.place.reg;
        if (!caps.has(key)) caps.set(key,captureAt(c,x.id,site.place.reg,k,eatTo,eat.keep));
        const cap=caps.get(key);
        if (cap.status==='success' || cap.berry && eat.catch) hits.push({...x,cap});
      }
      if (!hits.length) continue;
      const ball=hits.some(x=>x.cap.berry==='golden-razz-berry')?'golden-razz-berry':hits.find(x=>x.cap.berry)?.cap.berry;
      const fruits=[...site.berryKeys,...ball?[ball]:[]];
      options.push({...path,fruits,p:sum(hits.map(x=>x.p))});
    }
    if (!options.length) return {state:chosen.some(site=>approach(c,site,left,now))?'blocked':'late',left};
    const best=Math.max(...options.map(x=>x.p));
    const [pick]=options.filter(x=>x.p>best-0.05).sort((x,y)=>
      Number(!!x.loose)-Number(!!y.loose) ||
      Number(y.site.actual)-Number(x.site.actual) ||
      Number(x.stops)-Number(y.stops) || (left<=2 ? Number(!!x.wait)-Number(!!y.wait) : 0) ||
      x.fruits.length-y.fruits.length || y.p-x.p || x.site.place.fights-y.site.place.fights ||
      Number(y.site.place.ch===c.a.chapter)-Number(x.site.place.ch===c.a.chapter));
    const {place}=pick.site, info={left,wait:pick.wait,eatTo,eat:pick.fruits[0]||null,berryKeys:pick.fruits,loose:!!pick.loose,...placeText(c,place)};
    if (pick.site.actual) return {state:'stay',...info};
    if (pick.wait>0) return {state:'wait',...info};
    // 同一闪点可能需要连续吃多种不同类别的果。全部生效再进图。
    if (info.eat && left<=4) return {state:'prepare',...info};
    const previous=c.a.nodes, stop=enter(c,place.ch,go);
    if (stop) return {state:stop,...info};
    const after=ctx();
    if (after.account!==account) return {state:'account'};
    if (nextWild(after)>k) return {state:'passed'};
    if (after.a.chapter!==place.ch || after.a.nodes===previous) return {state:'unchanged',...info};
    const result=landing(after,k);
    return {state:'entered',...info,fits:nextWild(after)===w && !!result?.plain && result.place===place};
  }

  const restLeague = c => c.ns.STORY.CHAPTERS.findIndex((x, i) => x.league && i <= c.a.unlocked && c.ns.STORY.regionOf(i)?.open && !isFarSide(c, c.ns.STORY.regionOf(i).key));
  // 联盟里只有训练家，不会用掉场次，适合等时段
  function park(c, {account, go}) {
    if (c.account !== account) return {state: 'account'};
    const busy = busyReason(c), {CHAPTERS} = c.ns.STORY;
    if (busy) return {state: 'busy', busy};
    if (CHAPTERS[c.a.chapter]?.league) return {state: 'parked', place: zh(c, CHAPTERS[c.a.chapter].name)};
    const ch = restLeague(c);
    if (ch < 0) return {state: 'nowhere'};
    const stop = enter(c, ch, go);
    return {state: stop || 'entered', place: zh(c, CHAPTERS[ch].name)};
  }

  /* 切走页面、最小化、关掉网页再回来，游戏会在原来那张图上把落下的场次一口气补打完，手选的、愿望单里指名的那一场就这样过去了。
   * 内容脚本先说好护着第几场（k）。回来时先估一下会不会打过它：会的话先去联盟，补打的这段时间场次不动，回来接着去抓 */
  const SHELTER = 'spiderRoadGuard', SHELTER_KEEP = 12*3600000, SHELTER_SPARE = 15;
  let sheltered = null, shelterLooked = false;
  function shield(c, {account, k = 0, pace = 0, name = ''}) {
    shelterLooked = true;
    sheltered = k > 0 && c.account === account ? {account, k, pace, name, at:Date.now()} : null;
    try { if (sheltered) localStorage.setItem(SHELTER, JSON.stringify(sheltered)); else localStorage.removeItem(SHELTER); } catch { /* 存不下就只管这一次打开 */ }
    return {ok:true};
  }
  function takeShelter() {
    if (!shelterLooked) { shelterLooked = true; try { sheltered = JSON.parse(localStorage.getItem(SHELTER)); } catch { /* 当作没有 */ } }
    if (!(sheltered?.k > 0) || document.hidden || !window.__SPIDER_ROAD_NS__?.Game?.S?.adv) return;
    const c = ctx(), {ns, a, g} = c, n = nextWild(c), gap = Math.min(ns.CONFIG.OFFLINE_MAX_MS || 8*3600000, g.time() - (Number(c.s.lastTick) || g.time()));
    if (c.account !== sheltered.account || Date.now() - sheltered.at > SHELTER_KEEP || n > sheltered.k || gap < 15000) return;
    if (busyReason(c) || ns.TabLock?.mine?.() === false || ns.STORY.CHAPTERS[a.chapter]?.league) return;
    // 补打不会比平时快：按平时一场多久估，再多留两成半
    if (n + gap / Math.min(3500, sheltered.pace || 3500) * 1.25 + SHELTER_SPARE < sheltered.k) return;
    // 正在打异色、游走神兽的不走
    if (a.battle && (a.battle.roam || (a.battle.enemies || []).some(x => x.shiny))) return;
    const ch = restLeague(c);
    if (ch < 0) return;
    window.SpiderGo.chapter(ns, ch);
    document.dispatchEvent(new CustomEvent('spider-road-sheltered', {detail:JSON.stringify({k:sheltered.k, name:sheltered.name, left:sheltered.k - n, minutes:Math.round(gap/60000)})}));
  }
  const tryShelter = () => { try { takeShelter(); } catch { /* 游戏还没准备好，下一次再看 */ } };
  // 这一句排在游戏补打之前；网页重新打开的，在标题页那几秒里看
  document.addEventListener('visibilitychange', tryShelter);
  setInterval(tryShelter, 400);

  // 灰色徽章的第一条路线固定有三场野怪。只在游戏仍符合这一布局时加入候选。
  function grayStart(c) {
    const ch=c.ns.STORY.CHAPTERS[0], first=ch?.steps.find(x=>x.kind==='route');
    return c.ns.STORY.regionOf(0)?.key==='kanto' && ch.name==='Badge Roche' &&
      first?.wild===3 && !first.trainers && first.bg==='prairie' ? first : null;
  }
  function grounds(c) {
    const now = timeAt(c, c.now), byCh = new Map();
    for (const place of places(c)) {
      if (!isOpenPlace(c, place) || isFarSide(c, place.reg) || !isOpenStep(place.step, phaseIn(c, place, now), now.low) || waitsForPlayer(c, place.ch)) continue;
      const row = byCh.get(place.ch) || {ch: place.ch, name: placeText(c, place).chapter, wild: 0, other: 0};
      row.wild += place.step.wild;
      row.other = Math.max(row.other, place.fights);
      byCh.set(place.ch, row);
    }
    const list = [...byCh.values()].filter(x => x.wild >= 6).sort((x, y) => x.other / x.wild - y.other / y.wild || x.ch - y.ch).slice(0, 8);
    if (byCh.has(0) && grayStart(c)) list.unshift({ch:0,firstThree:true,name:'灰色徽章前三战',wild:3,other:0});
    return list;
  }

  // 游戏开战就预占一个 K，中途离开会退还。用已走过的野怪格判断第三战是否已结算。
  function grind(c, {account, ch, go, firstThree=false, returnAt}) {
    if (c.account !== account) return {state:'account'};
    const busy = busyReason(c), {a,ns}=c, w=nextWild(c);
    if (busy || ns.TabLock?.mine?.()===false || a.paused) return {state:'busy',busy:busy || (a.paused?'paused':'tab')};
    if (Number.isSafeInteger(returnAt) && w>=returnAt) return {state:'near'};
    if (a.battle?.enemies?.some(mon=>mon.shiny)) return {state:'fight'};
    const place=places(c).find(x=>x.ch===ch);
    if (!place || !isOpenPlace(c,place) || isFarSide(c,place.reg) || waitsForPlayer(c,ch)) return {state:'unavailable'};
    const gray=firstThree && ch===0 && grayStart(c);
    if (firstThree && !gray) return {state:'unavailable'};
    if (a.chapter===ch) {
      if (gray) {
        let count=0, end=-1;
        for (const [i,node] of a.nodes.entries()) {
          if (node.type==='item') continue;
          if (node.type!=='wild' || node.name!==gray.name || node.special || node.way || node.event ||
              node.roamer && ns.Roaming?.free?.(node.roamer) || node.megaRaid && ns.MegaChapters?.active?.(node.megaRaid)) break;
          if (++count===3) {end=i;break;}
        }
        if (end<0) return {state:'unavailable'};
        if (a.node<=end) return {state:'stay'};
      } else if (a.nodes.some((node,i)=>node.type==='wild' && i>=a.node)) return {state:'stay'};
    }
    const before=a.nodes;
    const stop=enter(c,ch,go);
    if (stop) return {state:stop};
    const after=ctx();
    if (after.a.chapter!==ch || after.a.nodes===before) return {state:'unavailable'};
    return {state:'entered',wildN:nextWild(after)};
  }

  // 吃一颗，和背包里点一下是同一个功能。成不成看库存和生效时间。
  // eatTo 是要管到的时刻：上一颗已经管得到就不吃，同一条命令重复来也只会吃一颗
  function eatBerry(c, {account, k, key, keep, eatTo}) {
    const {g, ns} = c, family = ns.CONFIG.BUFF_BERRIES[key]?.family;
    if (c.account !== account || !Number.isSafeInteger(k) || k < nextWild(c) || k - nextWild(c) > 4 || !BERRY_KEYS.includes(key) || busyReason(c)) return {ok: false};
    if (!family || !hasBerry(c, key, keep) || !canEat(c, family, key)) return {ok: false};
    const before = g.itemCount(key), until = g.buff(family)?.until || 0;
    if (!(eatTo > until)) return {ok: false, enough: true, before, left: before, was: until};
    const used = g.useBuffBerry(key);
    if (!used) return {ok: false};
    g.save();
    try { ns.App?.refresh?.(); } catch {}
    return {ok: g.itemCount(key) === before - 1 && g.buff(family)?.until > until, before, left: g.itemCount(key), was: until};
  }
  // 野生异色捕获后保留 wk。只回传本存档自己的路闪，不把交换、借用、蛋闪等计入。
  function caughtAt(c, {k, account, since}) {
    if (account && c.account!==account) return {changed:true};
    const end=nextWild(c), recent=[], scan=Number.isFinite(since);
    let got=null, actual=null;
    for (const mon of c.g.ownedMons?.() || c.s.mons) {
      if (!mon?.shiny || mon.lent || mon.foe || mon.ot || mon.orig?.ot ||
          !Number.isSafeInteger(mon.wk) || mon.wk<0 || mon.wk>=end || !Number.isSafeInteger(mon.id)) continue;
      const exact=mon.wk===k, at=mon.caughtAt;
      if (!exact && !(scan && Number.isFinite(at) && at>since)) continue;
      const row={k:mon.wk,id:mon.id,name:c.g.DEX?.[mon.id]?roadName(c,mon.id):'#'+mon.id,
        at,place:typeof mon.where==='string' ? zh(c,mon.where) : ''};
      if (exact) { got=mon.id; actual=row; }
      if (scan && Number.isFinite(at) && at>since) recent.push(row);
    }
    return {got, actual, recent:recent.sort((a,b)=>b.k-a.k).slice(0,80)};
  }

  /* ---------- 旧版留下的队伍备份 ----------
   * 旧版会先清空队伍再进图。更新后备份还在就还原一次，之后再也不动队伍。 */
  const TRIAL_KEY = 'spiderRoadTrialTeamV1';
  function restoreOldTeam() {
    let saved;
    try { saved = decode(root.sessionStorage.getItem(TRIAL_KEY)); } catch { return true; }
    if (!saved) return true;
    let c;
    try { c = ctx(); } catch { return false; }
    root.sessionStorage.removeItem(TRIAL_KEY);
    const {s, g} = c, sets = s.teamSets, team = (saved.team || []).filter(uid => g.getMon(uid));
    // 队里已经有原来的队员，说明玩家自己换回来了
    if (saved.account !== c.account || (s.link?.side || null) !== saved.side || sets?.on !== 4 || !team.length ||
        s.team.some(uid => team.includes(uid))) return true;
    s.team = team;
    s.road = null;
    sets.on = saved.original;
    if (saved.original === 4) sets.list[4] = team.slice();
    g.save();
    return true;
  }
  if (!restoreOldTeam()) {
    const timer = setInterval(() => { if (restoreOldTeam()) clearInterval(timer); }, 1000);
  }

  /* 「神秘异色」挂单（游戏 v0.6.34 起）：什么时候、换来哪只，由游戏自己的函数往后抽，这里拿复制品抽到底，不动存档。
   * 和现在还缺哪些异色有关，中途收到新的异色，结果可能会变 */
  function mysteryPool({Game: g, STORY, FORMS}, mon) {
    const base = id => FORMS?.baseOf?.(id) ?? id, had = new Set();
    for (const own of [...g.S.mons, ...g.pension().mons.map(x => x.mon), ...g.underMons(), mon]) if (own?.shiny) had.add(own.id).add(base(own.id));
    // 同一条进化线上的都算有了，往后分支的不算
    for (const id of [...had]) {
      for (let from = id; (from = g.PREVO[from]?.from) != null;) had.add(from);
      for (let kids = g.familyKids(id); kids.length === 1; kids = g.familyKids(kids[0])) had.add(kids[0]);
    }
    const open = new Set(STORY.REGIONS.filter(r => r.open && r.dex).map(r => g.regionOfDex(r.dex[0]))), tier = g.tierIndex(mon.id);
    const pool = Object.values(g.DEX).filter(d => d.id < 1e4 && d.id !== mon.id && base(d.id) === d.id && g.tierIndex(d.id) === tier && open.has(g.regionOfDex(d.id)) &&
      !d.legendary && !d.mythical && !d.unique && !d.mega && g.questTrade(d.id, true)).map(d => d.id).sort((a, b) => a - b);
    const lack = pool.filter(id => !had.has(id));
    return lack.length ? lack : pool;
  }
  const mysteries = new Map();
  function predictMystery(order, ns) {
    const market = ns?.WorldTrade, {ready, no, expires, id} = order;
    if (ready > 0 || no != null) return {no, ready, gets: order.anyId};
    if (typeof market?.mystTick !== 'function' || !id || !(expires > 0)) return {};
    const key = [order.mk, ns.Game.S.mons.length, Object.keys(ns.Game.S.dex).length].join('|');
    if (mysteries.get(id)?.key !== key) {
      const copy = {...order}, pool = mysteryPool(ns, order.mon);
      market.mystTick(copy, expires, () => pool);
      if (mysteries.size > 20) mysteries.clear();
      mysteries.set(id, {key, result: copy.ready > 0 ? {no: false, ready: copy.ready, gets: copy.anyId} : copy.no === true ? {no: true} : {}});
    }
    return mysteries.get(id).result;
  }

  // Replay the NPC scheduler from the saved order without changing game state.
  function predictTrade(order, market) {
    const { id, ready, expires, at, tx, tp, tf, tr, tt, ta, t0, sure, ask, roll } = order;
    if (order.no === true) return { no: true };
    if (ask != null && order.no == null && ready > 0) {
      if (!market?.mood || !Number.isFinite(roll)) return {};
      return { no: roll >= Math.min(.95, ask * market.mood(ready)), ready };
    }
    if (ready > 0 || order.no != null) return { no: order.no, ready };
    if (!tx) return ready === 0 && expires > 0 ? { no: true } : {};
    if (!market?.speed || !id || ![at, tx, tp, expires].every(Number.isFinite) || at <= 0 || tx <= 0) return {};

    const cutoff = expires - 5 * 60000;
    const target = tt ? at + tt * 60000 : Infinity;
    let time = at;
    for (let tick = 0; tick < 1000; tick++) {
      time += (tick === 0 && t0 || tx) * 60000 / (market.speed(time) || 1);
      if (sure && time > Math.min(target, cutoff)) return { no: false, ready: Math.round(Math.min(target, cutoff)) };
      if (time > cutoff) return { no: true };
      let draw = 2166136261;
      for (const char of id + ':' + tick) draw = Math.imul(draw ^ char.charCodeAt(0), 16777619);
      draw = Math.imul(draw ^ (draw >>> 15), 2246822507);
      draw ^= draw >>> 13;
      const chance = Math.max(tp, (tf ?? tp) * (tr ?? 0) ** tick) * (time > target ? ta ?? 1 : 1);
      if ((draw >>> 0) / 4294967296 < chance) return { no: false, ready: Math.round(time) };
    }
    return {};
  }

  const withName = (result, ns) => result.gets ? {...result, getsName: zh({ns}, ns.Game.DEX[result.gets]?.name)} : result;

  function tradeVerdicts() {
    const ns = root.__SPIDER_ROAD_NS__;
    const save = (ns?.Game || root.__SPIDER_ROAD_GAME__?.())?.S;
    if (!save) return null;
    function summary(order, npc = false) {
      if (!order) return null;
      const world = npc || order.world === true;
      return {
        id: order.id == null ? null : String(order.id), world,
        expires: order.expires, sending: order.sending === true,
        ...(!world ? {} : order.myst ? withName(predictMystery(order, ns), ns) : predictTrade(order, ns?.WorldTrade)),
      };
    }
    return {
      worldOuts: (Array.isArray(save.worldOuts) ? save.worldOuts : []).map(order => summary(order, true)).filter(Boolean),
      tradeOut: summary(save.tradeOut),
    };
  }

  function tradeMarketSchedule(day) {
    const market = root.__SPIDER_ROAD_NS__?.WorldTrade;
    if (typeof market?.moodLevel !== 'function' || typeof market.speed !== 'function') return null;
    const now = Date.now();
    const hourMs = 3600000;
    const dayMs = 24 * hourMs;
    const offset = 8 * hourMs;
    // Market changes on the hour. Display the calendar day in Beijing time.
    const todayStart = Math.floor((now + offset) / dayMs) * dayMs;
    const today = new Date(todayStart).toISOString().slice(0,10);
    const selected = day ?? today;
    const localStart = typeof selected === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(selected)
      ? Date.parse(selected + 'T00:00:00Z') : NaN;
    if (!Number.isFinite(localStart) || new Date(localStart).toISOString().slice(0,10) !== selected) return null;
    const start = localStart - offset;
    const hours = Array.from({length:24}, (_, hour) => {
      const at = start + hour * hourMs;
      const level = market.moodLevel(at);
      const speed = market.speed(at);
      return Number.isInteger(level) && level >= 0 && level <= 3 && Number.isFinite(speed) && speed > 0
        ? {level, speed} : null;
    });
    if (hours.every(hour => hour === null)) return null;
    return {day:selected, today, current:selected === today ? Math.floor((now - start) / hourMs) : null, hours};
  }

  // 培育屋里真正会下蛋的，由游戏自己判断（任务蛋的精灵要做完任务才会下）
  function eggLayers() {
    const g = root.__SPIDER_ROAD_NS__?.Game;
    return g?.S?.trainer && typeof g.pensionLayers === 'function' ? g.pensionLayers().map(x => x.mon.uid) : null;
  }
  // 蛋闪标记要的：谁会下蛋、异色百变怪把机会乘了多少、双胞胎的机会
  function eggOdds(c) {
    const pal = palOf(c);
    return {layers: eggLayers() || [], sd: pal?.sd || 1, ranks: dittoRanks(c), lifter: c.g.ownedMons().some(mon => isLifter(c, mon)), twin: twinOf(c)};
  }

  /* 异色在交换市场的抢手程度写在游戏脚本里，读它不用联网。
   * 每档稀有度各列最抢手的几种，only 限定野外遇得到或能孵的 */
  const market = (c, {only, limit = 8}) => {
    const rows = catalog(c).filter(x => x[only] && !x.form && x.id !== c.g.DITTO && !c.g.PREVO[x.id]).sort((x, y) => y.score - x.score);
    return ['common', 'uncommon', 'rare'].map(tier => ({tier, list: rows.filter(x => x.tier === tier).slice(0, limit)}));
  };
  const hot = c => catalog(c).filter(x => x.wild && !x.form && x.id !== c.g.DITTO).sort((x, y) => y.score - x.score).map(x => x.fam)
    .filter((fam, i, all) => all.indexOf(fam) === i).slice(0, 30);

  /* ---------- 培育屋 ----------
   * 第几颗蛋由谁下、会不会闪，点数都早就定了；亲代和靛莓果决定闪不闪得成 */
  const isRegionOpen = (c, id) => c.ns.STORY.REGIONS.some(r => r.open && r.dex && id >= r.dex[0] && id <= r.dex[1]);
  function eggOf(c, id) {
    const {FORMS, CONFIG} = c.ns, own = CONFIG.PENSION?.LAYS?.[id] ?? FORMS.eggOf?.(id);
    if (own != null) return own;
    let base = FORMS.baseOf(id) ?? id;
    for (let from; (from = c.g.PREVO[base]?.from) && isRegionOpen(c, c.g.DEX[from]?.num ?? from);) base = from;
    return base;
  }
  let parentCache = {};
  // 常规练级、普通蛋和收蛋保留原有占用保护。仅愿望单选定的亲代可临时借用。
  // 托管上闪百时从辅助位换下来的那几只，过几小时要放回去
  const heldKey = 'spiderEggHeldV1';
  try { root.SpiderEggHeld = new Set(JSON.parse(root.localStorage?.getItem(heldKey)) || []); } catch { root.SpiderEggHeld = new Set(); }
  function eggHold(c, {uids = []}) {
    root.SpiderEggHeld = new Set(uids);
    try { if (uids.length) root.localStorage.setItem(heldKey, JSON.stringify(uids)); else root.localStorage.removeItem(heldKey); } catch { /* 存不下就只管这一次打开 */ }
    return {ok: true};
  }
  function keptOf({s}) {
    const sets = [s.teamSets, s.link?.stash?.teamSets].flatMap(x => x?.list || []).flat();
    return new Set([...s.team, ...window.SpiderTrainHeld || [], ...window.SpiderEggHeld || [], ...sets, ...Object.values(s.eventTeams || {}).flat(), ...Object.values(s.teamAway || {}).flat().map(row => row?.[0]), ...(s.road || []), ...(s.link?.stash?.team || []), s.buddy?.uid, ...window.SpiderMineReservedUids?.() || []].filter(Boolean));
  }
  /* 神兽、联盟的专属队伍：精灵进了培育屋，游戏会记住它的位置，出来后自己放回去，所以里面的异色可以借来当亲代
   * （超级形态的闪光常常只在这种队伍里）。正在打的那一场除外 */
  function loanOf({s}) {
    const now = [s.adv?.zone && 'zone:' + s.adv.zone.id, s.adv?.league && 'league:' + s.adv.league.reg], fighting = s.adv?.league ? /^league:/ : null;
    const free = Object.entries(s.eventTeams || {}).filter(([key]) => /^(zone|league):/.test(key) && !now.includes(key) && !fighting?.test(key)).flatMap(([, team]) => team || []);
    const others = [...s.team, ...[s.teamSets, s.link?.stash?.teamSets].flatMap(x => x?.list || []).flat(), ...Object.entries(s.eventTeams || {}).filter(([key]) => !/^(zone|league):/.test(key) || now.includes(key) || fighting?.test(key)).flatMap(([, team]) => team || []),
      ...(s.road || []), ...(s.link?.stash?.team || []), s.buddy?.uid, ...window.SpiderEggHeld || [], ...window.SpiderMineReservedUids?.() || []];
    const held = new Set(others);
    return new Set(free.filter(uid => uid && !held.has(uid)));
  }
  // 所有队伍共用同一条借用规则。占用只影响是否要保存原位，不决定能否当亲代。
  function parentSeats(c) {
    const reserved=keptOf(c);
    for (const uid of c.a.league?.team||[]) reserved.add(uid);
    return reserved;
  }
  // 候选只取电脑和培育屋的真实个体。存档里的队伍引用本身不能证明精灵还在电脑。
  const canParent=(c,mon)=>!!mon?.uid && !!c.g.DEX[mon.id] && mon.id!==c.g.DITTO &&
    !mon.lent && c.g.onSide(mon) && c.g.canLay(mon);
  const pcParent=(c,uid)=>c.s.mons.find(m=>m.uid===uid && canParent(c,m));
  // 有异色却不能当亲代的原因，写给玩家看。数字小的先写（最容易腾出来的）
  function whyNot({g, ns}, mon, place) {
    if (g.noEgg?.(mon)) return [5, mon.noEgg ? '是赌场奖品，游戏不让它下蛋' : '不能下蛋'];
    if (!g.canLay(mon) && !ns.Mega?.nurseWaits?.(mon)) return [5, '不能下蛋'];
    if (place === 'under') return [2, '在地下通道里，回来后就能当亲代'];
    if (place === 'trade') return [3, '在交换里，拿回来才能当亲代'];
    if (!g.onSide(mon)) return [4, '在另一个地区，到那边才能当亲代'];
    if (!g.canLay(mon)) return [5, '现在还不能下蛋'];
    return [1,'暂时无法借作亲代，稍后再核对'];
  }
  // 蛋里那只已经有异色了，但进化后的还没有（伊布、无畏小子、珍珠贝这些），孵出来进化一下就能补上
  function growthOf(c, egg) {
    const {more, grow} = dexGain(c, egg);
    return {more, grow: grow.map(id => { const {name, reg, tier, types} = describe(c, id); return {id, name, reg, tier, types}; })};
  }
  // 手里从蛋里孵出来的异色，新的在前。进化过的按现在的样子写
  const eggShinies = c => c.g.ownedMons().filter(mon => mon.shiny && mon.egg && !mon.lent && c.g.DEX[mon.id])
    .map(mon => ({uid: mon.uid, id: mon.id, name: roadName(c, mon.id), from: roadName(c, eggOf(c, mon.id)), at: Number(mon.caughtAt) || 0, place: mon.where && mon.where !== 'Pension' ? zh(c, mon.where) : ''}))
    .sort((a, b) => b.at - a.at).slice(0, 80);
  // 这一家还收几只异色：游戏给每家留的位置是各个形态加一只，超出的才换成经验。
  // owned：手里的异色按家族分好的名单，整张亲代表只分一次。每个亲代都翻一遍仓库的话，一千多只时要卡一秒
  const shinyRoom = (c, egg, reg, owned) => {
    const {g} = c;
    if (isDup(c, egg, reg)) return 0;
    // 游戏版本里没有这几样时，照旧一家只孵一颗
    if (!g.famFree || !g.collection || !g.groupOf) return 1;
    const group = g.groupOf(reg);
    let fams = owned.get(group);
    if (!fams) {
      const seen = new Set();
      owned.set(group, fams = new Map());
      for (const mon of [...g.collection(reg), ...g.tradingMons().filter(mon => g.groupOf(mon.reg) === group)]) {
        if (!mon.shiny || seen.has(mon.uid)) continue;
        seen.add(mon.uid);
        const fam = famOf(c, mon.id);
        if (fams.has(fam)) fams.get(fam).push(mon); else fams.set(fam, [mon]);
      }
    }
    return g.famFree(egg, fams.get(famOf(c, egg)) || []);
  };
  function parentsOf(c) {
    // 辅助位上的占着位置不能当亲代，不算进来
    const {g,s}=c, pen={mons:guestsOf(g.pension())}, inPen=new Set(pen.mons.map(x=>x.mon.uid));
    const stored=new Map(s.mons.map(m=>[m.uid,m]));
    for(const {mon} of pen.mons) stored.set(mon.uid,mon);
    const local=[...stored.values()];
    const under=g.underMons?.() || g.ownedMons().filter(m=>!stored.has(m.uid));
    const trading=g.tradingMons();
    const stamp=m=>[m.uid,m.id,!!m.shiny,!!m.noEgg,!!m.lent,m.reg];
    const eligible=new Set(local.filter(m=>canParent(c,m)));
    // 名单确定后，才标注哪些个体取用时需要记住原位。
    const kept=parentSeats(c);
    const key=JSON.stringify([c.account,boxOf(c),[...inPen],[...kept],s.link?.side,giftStamp(c),[...eligible].map(m=>m.uid),
      c.ns.STORY.REGIONS.map(r=>!!r.open),local.map(stamp),under.map(stamp),trading.map(stamp)]);
    if (parentCache.key === key) return parentCache.list;
    // 同一种蛋先选在培育屋的亲代，其次选空闲的，愿望单最后才借用队员。
    const best = new Map(), taken = {}, rank = mon => Number(inPen.has(mon.uid)) * 1e6 - (kept.has(mon.uid) ? 1e5 : 0) - (mon.fav ? 1e4 : 0) - (mon.level || 0) - g.rankOf(mon) * 100;
    const miss = (mon, place) => {
      if (!mon?.shiny || mon.lent || mon.id === g.DITTO || !g.DEX[mon.id]) return;
      const fam = famOf(c, eggOf(c, mon.id)), [order, text] = whyNot(c, mon, place);
      if (!taken[fam] || order < taken[fam].order) taken[fam] = {name: zh(c, g.DEX[mon.id].name), order, text};
    };
    for (const mon of local) {
      if (!eligible.has(mon)) { miss(mon); continue; }
      const egg = eggOf(c, mon.id), slot = egg + (mon.shiny ? 's' : 'n');
      if (!best.has(slot) || rank(mon) > rank(best.get(slot).mon)) best.set(slot, {egg, mon});
    }
    for (const mon of under) if(!stored.has(mon.uid)) miss(mon,'under');
    for (const mon of trading) if(!stored.has(mon.uid)) miss(mon,'trade');
    const owned = new Map(), list = [...best.values()].map(({egg, mon}) => ({
      ...describe(c, egg), boxGain: eggGain(c, egg), ...growthOf(c, egg), uid: mon.uid, mon: mon.id, monName: zh(c, g.DEX[mon.id].name), shiny: !!mon.shiny, inPen: inPen.has(mon.uid),
      borrow:kept.has(mon.uid) && !inPen.has(mon.uid),
      dup: isDup(c, egg, g.regOf(mon)), room: mon.shiny ? shinyRoom(c, egg, g.regOf(mon), owned) : 0
    }));
    for (const parent of list) if (parent.shiny) delete taken[parent.fam];
    parentCache = {key, list, taken};
    return list;
  }
  // 只统计普通个体。每只最多补一个位置，已经进化的个体不能再回填前置阶段或另一条分支。
  function openFamilySlots(g,forms,id,owned) {
    const slots=new Set(g.famPlaces(id)), children=new Map(), assigned=new Map();
    for (const slot of slots) if (forms.isMega(slot)) {
      const base=forms.baseOf(slot);
      if (!children.has(base)) children.set(base,[]);
      children.get(base).push(slot);
    }
    const paths=new Map();
    function possible(from) {
      if (paths.has(from)) return paths.get(from);
      const order=[],seen=new Set(),queue=[from];
      for (const node of queue) {
        if (seen.has(node)) continue;
        seen.add(node);
        if (slots.has(node)) order.push(node);
        if (!forms.isMega(node)) queue.push(...g.familyKids(node),...children.get(node)||[]);
      }
      paths.set(from,order);
      return order;
    }
    function seat(from,seen) {
      for (const slot of possible(from)) {
        if (seen.has(slot)) continue;
        seen.add(slot);
        if (!assigned.has(slot) || seat(assigned.get(slot),seen)) {
          assigned.set(slot,from);return true;
        }
      }
      return false;
    }
    for (const mon of owned) seat(mon,new Set());
    let missing=0;
    while (assigned.size<slots.size && seat(id,new Set())) missing++;
    return missing;
  }
  // 按游戏实际蛋种分组。南瓜尺寸等继承形态各自核算，天气形态以孵化时为准。
  function familyParents(c,list,eggs) {
    const {g,ns}=c, forms=ns.FORMS, owned=new Map(), demand=new Map(), pendingWeather=new Set();
    const remember=id=>{
      const fam=g.famRoot(id);
      if (!owned.has(fam)) owned.set(fam,[]);
      owned.get(fam).push(id);
    };
    const weatherBases=new Set(forms.LIST.filter(row=>row.weather?.length).map(row=>row.base));
    for (const mon of g.famPool(undefined,false)) if (!mon.lent && !mon.shiny) remember(mon.id);
    // 双胞胎一颗里有两只，普通的那只才占普通的位置
    for (const egg of eggs) for (const one of [egg,...egg.two?[{...egg,...egg.two,uid:egg.two.uid||egg.uid+'b'}]:[]]) {
      if (one.shiny || !egg.here) continue;
      if (weatherBases.has(egg.id)) pendingWeather.add(egg.id);
      const hatch=forms.hatchForm?.(egg.id) ?? egg.id;
      remember(forms.femaleHere?.(hatch,'h'+one.uid) ?? hatch);
    }
    return list.map(row=>{
      const hatch=forms.hatchForm?.(row.id) ?? row.id, fam=g.famRoot(hatch);
      if (!demand.has(hatch)) {
        const held=owned.get(fam)||[];
        const need=pendingWeather.has(row.id) ? 0 : openFamilySlots(g,forms,hatch,held);
        demand.set(hatch,{need,family:fam,held:held.length,hatch,name:roadName(c,hatch),weather:weatherBases.has(row.id)});
      }
      return {...row,fill:demand.get(hatch)};
    });
  }
  /* 辅助位（游戏 v0.6.41 起）：两个都能放别的。影响蛋的几种放上以后 4 小时内动不了，其余随时能取，但正在找的东西从头算。
   * 异色百变怪放在辅助位才加异色机会，也照样能让大家下蛋；普通的只能放它自己的位置 */
  const kinds = c => c.ns.CONFIG.PENSION.SUPPORTS || {};
  const fresh = g => { if (typeof g.toLay !== 'function' || typeof g.wishLeft !== 'function') throw Error('游戏更新过了，请刷新游戏页'); };
  const aideCard = (c, mon) => ({uid: mon.uid, id: mon.id, name: zh(c, c.g.DEX[mon.id].name), shiny: !!mon.shiny, rank: c.g.rankOf(mon), key: c.g.supportOf(mon) || ''});
  // 异色百变怪按等阶把闪光机会乘上去。前 6 档是 0 到 5 阶，第 7 档只有 5 阶的再加比克提尼才到得了（它让另一只高一阶）
  const dittoRanks = c => [...kinds(c).eggs?.v || []];
  const isLifter = (c, mon) => c.g.supportKey(mon.id) === 'lift' && !mon.lent;
  const ditto2sd = (c, mon) => mon?.shiny ? kinds(c).eggs.v[Math.min(kinds(c).eggs.v.length - 1, mon.rank || 0)] : 1;
  function palOf(c) {
    const mon = c.g.pensionDitto?.();
    return mon ? {...aideCard(c, mon), sd: c.g.support('eggs') || 1} : null;
  }
  // 双胞胎：放着吉利蛋这类时，按编号定好哪几颗是两只，百分之几
  function twinOf(c) {
    const one = aidesOf(c.g.pension()).find(x => c.g.supportKey(x.mon.id) === 'hatch');
    return one ? kinds(c).hatch.two[c.g.supportRank(one.mon)] || 0 : 0;
  }
  // 手里能放上辅助位的：每种精灵留等阶最高的一只，百变怪只有异色的算。在队伍、预设、排班里的不拿。dittos：能放到百变怪那个位置的，普通的在前
  function aidePool(c) {
    const {g, s} = c, kept = keptOf(c), lay = layOf(g.pension()), here = new Set(aidesOf(g.pension()).map(x => x.mon.uid)), best = new Map();
    const guests = guestsOf(g.pension()).map(x => x.mon);
    const score = mon => Number(here.has(mon.uid)) + g.rankOf(mon) * 10 + Number(!!mon.shiny);
    const able = mon => !mon.lent && (here.has(mon.uid) || mon === lay || !kept.has(mon.uid) && g.onSide(mon)), all = [...s.mons, ...aidesOf(g.pension()).map(x => x.mon), ...lay ? [lay] : []].filter(able);
    for (const mon of all) {
      if (!g.supportOf(mon)) continue;
      best.set(mon.id, [...best.get(mon.id) || [], mon]);
    }
    // 能叠加的（差不多娃娃、地鼠这些）留两只，别的一种一只就够
    const most = ([mon]) => kinds(c)[g.supportKey(mon.id)]?.each || kinds(c)[g.supportKey(mon.id)]?.add ? 2 : 1;
    return {list: [...best.values()].flatMap(all => all.sort((x, y) => score(y) - score(x)).slice(0, most(all))).sort((x, y) => score(y) - score(x)).map(mon => ({...aideCard(c, mon), of: kinds(c)[g.supportKey(mon.id)]?.of?.[mon.id] || null})), guests: guests.length,
      dittos: all.filter(mon => mon.id === g.DITTO && !here.has(mon.uid)).sort((x, y) => Number(y === lay) - Number(x === lay) || Number(!!x.shiny) - Number(!!y.shiny) || g.rankOf(x) - g.rankOf(y)).map(mon => aideCard(c, mon))};
  }
  // 接下来每次下蛋：用第几号、轮到谁、闪不闪的点数。双胞胎会多用掉后面一号
  function laysAhead(c, first, count, fill) {
    const {g, ns} = c, P = ns.CONFIG.PENSION, twin = twinOf(c), out = [], layers = g.pensionLayers().map(x => x.mon.id), spiky = P.SPIKY_PICHU;
    for (let k = first; out.length < count; k++) {
      const row = {k, roll: g.fixedRoll('egg', k, 0), turn: g.fixedRoll('egg', k, 1), ...(fill && P.SPIKY_PICHU && g.fixedRoll('egg', k, 2) < P.SPIKY_PICHU.rate && {spikyParents: P.SPIKY_PICHU.parents})};
      // 下的是刺刺耳时不会有双胞胎
      const prick = twin && spiky && layers.length && spiky.parents.includes(layers[Math.floor(row.turn * layers.length)]) && g.fixedRoll('egg', k, 2) < spiky.rate;
      if (twin && !prick && g.fixedRoll('two', k) * 100 < twin) { k++; row.twin = {k, roll: g.fixedRoll('egg', k, 0)}; }
      out.push(row);
    }
    return out;
  }
  function eggState(c, {count = 24, parents, fill=false, wishIds=[]}) {
    fresh(c.g);
    const {g, s, ns} = c, P = ns.CONFIG.PENSION, pen = g.pension(), kept = parents ? keptOf(c) : null, lays = new Set(g.pensionLayers().map(x => x.mon.uid)), now = c.now;
    const laid = Number.isFinite(pen.laid) ? pen.laid : (+s.stats?.hatched || 0) + pen.eggs.length, first = laid + g.eggsWaitingN(), guests = guestsOf(pen);
    const oddsOf=egg=>g.eggRate(egg);
    const shines=egg=>'shiny' in egg ? !!egg.shiny : !P.SHINY_LOCK?.includes(+egg.id) && (Number.isInteger(egg.so) ? egg.so===1 : Number.isInteger(egg.k) && g.fixedRoll('egg',egg.k,0)<oddsOf(egg));
    const eggs=pen.eggs.map(egg=>({uid:egg.uid,id:egg.id,here:!s.link || g.onSide(egg),ready:g.eggReady(egg,now),at:egg.hatchAt,fam:famOf(c,egg.id),
      shiny:shines(egg), ...(egg.two && {two:{uid:egg.two.uid,shiny:shines({...egg,bx:0,...egg.two,two:undefined})}})}));
    const options=parents ? parentsOf(c) : [];
    // 曾按特殊形态编号保存的家族愿望也按游戏实际产蛋种类核对。
    const wishEggs={};
    for (const id of wishIds) if (Number.isSafeInteger(id) && g.DEX[id]) {
      const egg=eggOf(c,id);
      if (egg!==id && g.DEX[egg]) wishEggs[id]={id:egg,fam:famOf(c,egg),name:roadName(c,egg)};
    }
    // 指名要的、手里其实已经留着异色的。游戏让每家多留一只，所以照旧孵，只写明。form：这个形态自成一家
    const wishKept={};
    const keeping=parents && wishIds.length ? new Set([...exactShiny(c)].map(id=>famOf(c,id))) : null;
    if (keeping) for (const id of wishIds) if (Number.isSafeInteger(id) && g.DEX[id] && keeping.has(famOf(c,eggOf(c,id))))
      wishKept[id]=famOf(c,id)!==famOf(c,ns.FORMS.baseOf(id) ?? id) ? 'form' : 'mon';
    // 换上闪百、比克提尼时能换掉哪几只（空位写成空的）。有的辅助不能和它们放在一起，比如梦幻和闪百。只是还锁着的也算能换
    const sits = pool => Object.fromEntries(pool.filter(x => ['eggs', 'lift'].includes(x.key) && !aidesOf(pen).some(one => one.mon.uid === x.uid)).map(x => {
      const mon = s.mons.find(one => one.uid === x.uid) || [layOf(pen)].find(one => one?.uid === x.uid), rows = aidesOf(pen), why = row => mon ? g.supportBlock(mon, row) : '没有';
      return [x.uid, [...rows.length < g.penOpen('support') && !why(null) ? [''] : [], ...rows.filter(row => { const said = why(row); return !said || g.supportLeft(row.mon.uid) > 0 && said === g.supportHeld?.(row.mon.uid); }).map(row => row.mon.uid)]];
    }));
    const pal = palOf(c), layer = layOf(pen), {list: pool, dittos} = parents ? aidePool(c) : {list: [], dittos: []}, star = pool.find(x => x.id === g.DITTO), sdBest = star ? ditto2sd(c, star) : 1;
    // 百变怪还没放上去时，按马上要放的那只算
    const sd = pal ? pal.sd : dittos.some(x => !x.shiny) ? 1 : sdBest;
    return {
      account: c.account, side: s.link?.side || '', busy: busyReason(c) === 'tab' ? 'tab' : busyReason(c) === 'catchup' ? 'catchup' : '',
      // 以后要是又改回由服务器抽，这里就停手
      server: !ns.CONFIG.SOLO && !!ns.Cloud?.eggServer, first, bx: Math.max(0, Math.floor(+pen.bx || 0)), berries: g.itemCount(P.SHINY_BERRY),
      // 喂了马上缩短下蛋时间的几种树果
      speed: Object.entries(P.BERRIES || {}).map(([key, {minutes}]) => ({key, minutes, have: g.itemCount(key)})),
      ditto: g.pensionHasDitto(), pal, layer: layer && aideCard(c, layer), sd, sdBest, twin: twinOf(c), slots: g.penOpen('slots'),
      aides: aidesOf(pen).map(x => ({...aideCard(c, x.mon), kind: g.supportKey(x.mon.id) || '', ditto: x.mon.id === g.DITTO, left: g.supportLeft(x.mon.uid)})), aideSlots: g.penOpen('support'),
      // 能放到百变怪那个位置的
      dittos,
      room: guests.length < g.penOpen('slots'), full: pen.eggs.length >= g.penOpen('eggs'), // 没有会下蛋的亲代时游戏给的是 0，按一整颗算，不然会当成马上要下蛋
      left: Math.max(0, (g.pensionEggGoal() || P.EGG_MIN * 6e4) - (pen.egg || 0)), each: P.EGG_MIN * 6e4,
      eggSlots: g.penOpen('eggs'), hatch: Math.min(P.HATCH_MIN, g.support('hatch') ?? P.HATCH_MIN) * 6e4,
      // 热带龙攒着的加成：还有几次、一次多多少、最多攒几次、多久攒一次
      juice: {left: Math.floor(+pen.prep?.juice || 0), value: g.penJuiceValue?.() || g.support('juice') || 0, ...g.support('juice') && P.SUPPORTS?.juice && {max: P.SUPPORTS.juice.max, every: P.SUPPORTS.juice.every * 6e4}},
      eggs,
      mons: guests.map(({mon}) => ({uid: mon.uid, id: mon.id, ditto: mon.id === g.DITTO, egg: eggOf(c, mon.id), name: zh(c, g.DEX[mon.id].name), shiny: !!mon.shiny, lays: lays.has(mon.uid), level: g.lvl?.(mon) ?? mon.level, top: !!g.capped?.(mon),
        dup: lays.has(mon.uid) && isDup(c, eggOf(c, mon.id), g.regOf(mon))})),
      rates: {plain: P.SHINY_RATE * sd, parent: P.SHINY_PARENT_RATE * sd, berry: P.SHINY_BERRY_MULT}, base: {plain: P.SHINY_RATE, parent: P.SHINY_PARENT_RATE}, sdRanks: dittoRanks(c), lifter: g.ownedMons().some(mon => isLifter(c, mon)),
      next: laysAhead(c, first, count, fill),
      ...parents && {parents:fill ? familyParents(c,options,eggs) : options, taken:parentCache.taken||{},wishEggs,wishKept, pool, sits: sits(pool)}
    };
  }
  /* ---------- 基拉祈许愿 ----------
   * 有基拉祈就能许，一天一次，不用放进培育屋。第几次得什么早就定好，只看它是第几次和基拉祈的等阶 */
  const wishesMade = s => Math.max(+s.wish?.n || 0, +s.pension?.prep?.wishes || 0);
  function wishState(c, {count = 20} = {}) {
    fresh(c.g);
    const {g, s, ns} = c, one = g.wishMon(), made = wishesMade(s), eggs = ns.Tower?.eggList?.() || [];
    if (!one) return {account: c.account, star: null, left: null, made, rows: []};
    const tier = g.wishRank(one), gifts = g.wishGifts(tier), all = gifts.reduce((sum, x) => sum + x.w, 0);
    const pick = n => {
      if (!gifts.length) return null;
      let left = g.fixedRoll('wish', n) * all;
      const {key, n: many, t} = gifts.find(x => (left -= x.w) < 0) || gifts[0], id = key === 'egg' && eggs.length ? eggs[Math.floor(g.fixedRoll('wish', n, 1) * eggs.length)] : 0;
      return {key, n: many, ...t != null && {t}, ...id && {id, name: roadName(c, id)}};
    };
    const rows = Array.from({length: count}, (_, i) => ({n: made + 1 + i, own: pick(made + 1 + i)}));
    return {account: c.account, star: {uid: one.uid, id: one.id, name: zh(c, g.DEX[one.id].name), shiny: !!one.shiny, rank: tier}, left: g.wishLeft(),
      // 离游戏换天还有多久：今天还没许时，后面几次从那时起算
      reset: Math.max(0, (Number(ns.Raids?.nextDay?.()) || 0) - c.now), made, rows, ...rows.some(x => x.own?.key === 'levels') && {lift: wishLift(c).want.map(mon => liftCard(c, mon))}};
  }
  // 抽到「寄放的各升几级」那一次：挑等阶最高、等级最低的，许愿那一下才放进寄放位。出战的、地下要用的不动
  const liftCard = (c, mon) => ({name: zh(c, c.g.DEX[mon.id].name), shiny: !!mon.shiny, rank: c.g.rankOf(mon), level: mon.level});
  function wishLift(c) {
    const {g, s, ns} = c, pen = g.pension(), guests = guestsOf(pen).map(x => x.mon), locks = trainLocks(c), used = new Set(window.SpiderMineReservedUids?.() || []), only = mon => ns.FORMS.single?.(mon.id) || '';
    const taken = new Set(aidesOf(pen).map(x => only(x.mon)).filter(Boolean)), want = [];
    const free = mon => !mon.lent && g.onSide(mon) && !used.has(mon.uid) && !['出战队伍', '伙伴位置', '正在打的队伍'].includes(locks.get(mon.uid));
    for (const mon of [...guests, ...s.mons.filter(free)].filter(mon => mon.id !== g.DITTO && !g.capped(mon)).sort((a, b) => g.rankOf(b) - g.rankOf(a) || a.level - b.level)) {
      if (want.length >= g.penOpen('slots')) break;
      // 洛托姆、阿尔宙斯这类，屋里一次只能有一个形态
      if (only(mon) && taken.has(only(mon))) continue;
      if (only(mon)) taken.add(only(mon));
      want.push(mon);
    }
    return {guests, want, only};
  }
  // 换上 → 做事 → 原样换回，一口气做完，中间不会下蛋
  function withLift(c, act) {
    const {g} = c, {guests, want, only} = wishLift(c), before = guests.map(mon => mon.uid), moves = [], stay = new Set(want.map(mon => mon.uid));
    const spare = guests.filter(mon => !stay.has(mon.uid));
    for (const mon of want) {
      if (before.includes(mon.uid)) continue;
      const same = only(mon) ? spare.findIndex(other => only(other) === only(mon)) : -1, room = guestsOf(g.pension()).length < g.penOpen('slots');
      const out = same >= 0 ? spare.splice(same, 1)[0] : room ? null : spare.pop();
      if (!out && !room) break;
      const result = out ? g.swapPension(mon.uid, out.uid) : g.toPension(mon.uid);
      if (result?.error) { if (out) spare.push(out); continue; }
      moves.push([mon, out]);
    }
    const level = new Map(want.map(mon => [mon.uid, mon.level])), got = act();
    let error = '';
    for (const [mon, out] of moves.reverse()) { const result = out ? g.swapPension(out.uid, mon.uid) : g.fromPension(mon.uid); if (result?.error) error = result.error; }
    const now = () => guestsOf(g.pension()).map(x => x.mon.uid);
    if (!error && now().length === before.length && now().some((uid, i) => uid !== before[i])) before.forEach((uid, at) => g.reorderPension(uid, at));
    return {got, error, lifted: want.filter(mon => mon.level > level.get(mon.uid)).map(mon => ({...liftCard(c, mon), from: level.get(mon.uid)}))};
  }
  function wishMake(c, {account, made, raise = false}) {
    fresh(c.g);
    const {g, s, ns} = c;
    if (account !== c.account || wishesMade(s) !== made || busyReason(c) === 'tab' || busyReason(c) === 'catchup') return {ok: false, text: '许愿次数有变化，重新看过再做'};
    if (g.wishLeft() !== 0) return {ok: false, text: '今天已经许过了'};
    const levels = raise && wishState(c, {count: 1}).rows[0]?.own?.key === 'levels', {got: gift, error, lifted} = levels ? withLift(c, () => g.makeWish()) : {got: g.makeWish()};
    try { ns.App?.refresh?.(); } catch {}
    return gift ? {ok: true, ...lifted && {lifted}, ...error && {error}, gift: {key: gift.key, n: gift.n, t: gift.t ?? null, name: gift.egg ? roadName(c, gift.egg.mon?.id ?? gift.egg.id) : ''}} : {ok: false, text: '没许成'};
  }
  // 愿望单临时借用。先把受影响的席位交给扩展保存，拿到回执后再核对并操作。
  const sameSeats=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((x,i)=>x===b[i]);
  function planParentLoan(c,{account,first,uid,out},preflight=false) {
    const {g,s,a,ns}=c, state=eggState(c,{count:0});
    if (account!==c.account || state.first!==first || state.busy || state.server || state.full && !state.eggs.some(egg=>egg.ready) || !preflight && !state.ditto ||
        ns.TabLock?.mine?.()===false) return {error:'培育屋状态变化，稍后重试'};
    const mon=pcParent(c,uid);
    if (!mon) return {error:'亲代已离开电脑或现在不能下蛋'};
    const pen=g.pension(), single=ns.FORMS.single?.(mon.id);
    const conflict=single && guestsOf(pen).find(x=>ns.FORMS.single(x.mon.id)===single);
    if (conflict) out=conflict.mon.uid;
    if (!preflight && (out ? !state.mons.some(m=>m.uid===out&&!m.ditto) : !state.room)) return {error:'培育屋的位置已变化'};
    const member=list=>Array.isArray(list)&&list.includes(uid);
    const seats=list=>member(list)?[...list]:null;
    // 还没出发时，游戏第一次检查存活成员就会从计划队伍生成 road。
    const team=seats(s.team), road=seats(s.road?.length ? s.road : g.plannedTeam?.()||s.team);
    const saved={account,first,uid,out:out||null,id:mon.id,name:zh(c,g.DEX[mon.id].name),side:s.link?.side||'',
      team,road,zone:a.zone?.id??null,league:a.league?.reg||'',event:a.event?.id??null,
      preset:team?s.teamSets?.on??null:null,sets:[],events:[],leagueTeam:seats(a.league?.team),
      buddy:s.buddy?.uid===uid?{uid,ko:s.buddy.ko||0}:null,sub:null};
    for(const [i,list] of (s.teamSets?.list||[]).entries())if(member(list))saved.sets.push([i,[...list]]);
    for(const [key,list] of Object.entries(s.eventTeams||{}))if(member(list))saved.events.push([key,[...list]]);
    // 队伍只剩一只时先找合法替补。其余情况也优先填上空位，避免捕获入队占用原位。
    if (team || road) {
      const busy=parentSeats(c), other=ids=>(ids||[]).filter(x=>x!==uid);
      const usable=m=>m && m.uid!==uid && !m.lent && m.id!==g.DITTO && g.onSide(m) && g.curHp(m)>0 &&
        (!team || !g.can(m)&&!g.holdsOne(other(team),m)) &&
        (!road || !g.holdsOne(other(road),m) && (a.zone ? !g.can(m,'zone',a.zone.id) : a.league ?
          !g.can(m,'region',a.league.reg) : !g.can(m)) &&
          (!(a.zone?.elite||a.league) || g.eliteTeam([...other(road),m.uid]).length===road.length));
      const last=team?.length===1 || road && !other(road).some(x=>{
        const otherMon=g.getMon(x);return otherMon && g.curHp(otherMon)>0;
      });
      // 没有闲置替补时，盒子里仅被预设引用的精灵也能临时顶上，不改它原来的预设。
      const sub=s.mons.filter(m=>(last||!busy.has(m.uid))&&usable(m)).sort((x,y)=>
        Number(busy.has(x.uid))-Number(busy.has(y.uid)) || y.level-x.level || g.rankOf(y)-g.rankOf(x))[0];
      saved.sub=sub?.uid||null;
      if(!sub && last)return {error:'亲代是队伍最后可用的队员，暂无合法替补'};
    }
    return {ticket:saved};
  }

  function returnParent(c,ticket) {
    const {s,g,a,ns}=c,{uid,out,sub}=ticket;
    const busy=busyReason(c);
    // 卡洛斯没打完时两边队伍是分开的：人在另一边，得回去才能还
    // 借的时候还没分开的，算出发前那一边；打完以后又合成一支，哪边借的都能还
    if(c.account===ticket.account && s.link && s.link.side!==(ticket.side||'from'))return {error:ticket.name+'等回到那边再还'};
    if(c.account!==ticket.account || busy==='tab' || busy==='catchup' || ns.TabLock?.mine?.()===false)
      return {error:'等待原存档恢复后归还亲代'};
    const pen=g.pension();
    if (pen.mons.some(x=>x.mon.uid===uid)) {
      const swap=out && s.mons.some(m=>m.uid===out) && !s.team.includes(out) && !s.road?.includes(out);
      let result=swap?g.swapPension(out,uid):g.fromPension(uid);
      if(swap && result?.error)result=g.fromPension(uid);
      if(result?.error)return {error:'亲代尚未取回，稍后重试'};
    }
    const mon=s.mons.find(m=>m.uid===uid);
    if(!mon)return {error:'等待原亲代回到盒子后归位'};
    let changed=false;
    // 只还借出的那一个位置。队伍被玩家重新编排时不把旧快照整队写回。
    // evicted：神兽战、联盟里游戏会把不在专属队伍的替补清掉，那不是玩家改的，照样放回原位
    function restore(list,before,hadSub=false,evicted=false) {
      if(!before || !Array.isArray(list) || list.includes(uid))return true;
      const at=before.indexOf(uid), rest=before.filter(x=>x!==uid);
      const vacant=(!hadSub || !sub || !list.length || evicted)&&sameSeats(list,rest);
      const replaced=hadSub && sub && list[at]===sub;
      if(at<0 || !vacant&&!replaced || g.holdsOne(replaced?list.filter(x=>x!==sub):list,mon))return false;
      list.splice(at,replaced?1:0,uid);
      return true;
    }
    // 扫荡追游走神兽时，原来的队伍收在一边：那支里放回去了，眼前这支不用管
    const own=window.SpiderRoamTeam?.();
    if(!(own && ticket.team && own!==s.team && (own.includes(uid) || restore(own,ticket.team,true)) || restore(s.team,ticket.team,true)))changed=true;
    if(!own && ticket.zone===(a.zone?.id??null)&&ticket.league===(a.league?.reg||'')&&ticket.event===(a.event?.id??null))
      changed=!restore(s.road,ticket.road,true,ticket.zone!=null||!!ticket.league)||changed;
    if(ticket.league&&ticket.league===a.league?.reg)changed=!restore(a.league.team,ticket.leagueTeam)||changed;
    for(const [i,ids] of ticket.sets)changed=!restore(s.teamSets?.list?.[i],ids)||changed;
    for(const [key,ids] of ticket.events) {
      const current=s.eventTeams?.[key];
      changed=!restore(current,ids)||changed;
      if(current?.includes(uid)&&Array.isArray(s.teamAway?.[key])){
        const left=s.teamAway[key].filter(pair=>pair[0]!==uid);
        if(left.length)s.teamAway[key]=left;else delete s.teamAway[key];
      }
    }
    if(ticket.preset!=null && s.teamSets?.on==null && sameSeats(s.teamSets?.list?.[ticket.preset],s.team))
      s.teamSets.on=ticket.preset;
    if(ticket.buddy && !s.buddy?.uid)s.buddy={uid,ko:ticket.buddy.ko};
    g.save();
    try{ns.App?.refresh?.();}catch{}
    return {ok:true,changed};
  }

  // 刷定点石换上的那支还在队里，可它已经收工了：换回原来的队伍
  function teamBack(c,{account,team,now,on,side}) {
    const {s,g,ns}=c, here=uid=>s.mons.some(m=>m.uid===uid), left=now.filter(here);
    if(c.account!==account || (s.link?.side||'all')!==side || ['tab','catchup'].includes(busyReason(c)) || window.SpiderRoamTeam?.())return {done:false,wait:true};
    if(!left.length || left.some((uid,i)=>s.team[i]!==uid) || s.team.length>left.length)return {done:false};
    const back=team.filter(here);
    if(!back.length)return {done:false};
    s.team=back;
    if(s.teamSets)s.teamSets.on=on!=null&&sameSeats(s.teamSets.list?.[on],back)?on:null;
    g.save();
    try{ns.App?.refresh?.();}catch{}
    return {done:true};
  }
  function borrowParent(c,req) {
    const {s,g,ns}=c,{ticket}=req;
    if(req.phase==='check')return planParentLoan(c,req,true);
    if(req.phase==='plan')return planParentLoan(c,req);
    if(!ticket || ticket.account!==c.account)return {error:'存档已切换'};
    if(req.phase==='return')return returnParent(c,ticket);
    const check=planParentLoan(c,ticket);
    if(req.phase!=='take' || !check.ticket || encode(check.ticket)!==encode(ticket))return {error:check.error||'队伍已变化，重新安排'};
    const {uid,sub,out}=ticket;
    const remove=list=>{
      const i=list.indexOf(uid);
      if(i>=0)list.splice(i,1,...(sub?[sub]:[]));
    };
    try{
      if(ticket.team){
        if(s.teamSets)s.teamSets.on=null;
        remove(s.team);
      }
      if(ticket.road){
        if(!s.road?.length)s.road=ticket.road.slice();
        remove(s.road);
      }
      const result=out?g.swapPension(uid,out):g.toPension(uid);
      if(result?.error || !g.pension().mons.some(x=>x.mon.uid===uid))throw Error(result?.error||'亲代没有进入培育屋');
      try{ns.App?.refresh?.();}catch{}
      return {ok:true};
    }catch(e){
      const back=returnParent(c,ticket);
      return {error:back.error||String(e.message||e),returned:!!back.ok};
    }
  }

  // 一次只做一步，用的都是培育屋页面里同样的功能。first 对不上说明情况变了，不做
  function eggDo(c, {account, first, act, uid, out, at, keep = 0}) {
    const {g, ns} = c, state = eggState(c, {count: 0});
    if (c.account !== account || state.busy || act !== 'hatch' && state.first !== first) return {ok: false, text: '培育屋有变化，重新看过再做'};
    let result;
    if (act === 'put') result = g.toPension(uid);
    else if (act === 'swap') result = g.swapPension(uid, out);
    else if (act === 'aide') result = out ? g.swapPension(uid, out) : g.toPension(uid, 1 / 0, true);
    else if (act === 'lay') result = g.toLay(uid);
    else if (act === 'take') result = g.fromPension(uid);
    else if (act === 'order') { g.reorderPension(uid, at); result = {}; }
    else if (act === 'feed') result = g.feedDittoBerry() ? {} : {error: '靛莓果没喂成'};
    else if (act === 'speed') {
      // 一口气喂完这一颗要的；蛋一下来就停手，下一颗要不要换亲代得重新看
      const P = c.ns.CONFIG.PENSION, all = Object.entries(P.BERRIES || {}).map(([key, {minutes}]) => ({key, ms: minutes * 6e4})).sort((x, y) => x.ms - y.ms);
      let fed = 0, laid = false, minutes = 0;
      while (fed < 200) {
        const goal = g.pensionEggGoal(), left = goal - (g.pension().egg || 0), boost = g.penJuice?.() ? 1 + (g.penJuiceValue?.() || 0) : 1;
        if (!goal || left <= 0) break;
        const has = all.filter(x => g.itemCount(x.key) > keep), fits = has.filter(x => x.ms * boost <= left);
        // 有热带龙的加成时先喂大的，没有时先用便宜的；最后不到一个的零头喂一个最小的
        const berry = fits.length ? boost > 1 ? fits.at(-1) : fits[0] : has[0], got = berry && g.usePensionBerry(berry.key);
        if (!got) break;
        fed++; minutes += Math.min(left, berry.ms * boost) / 6e4;
        if (got.eggs?.length) { laid = true; break; }
      }
      result = fed ? {fed, laid, minutes} : {error: '加速果没喂成'};
      if (fed) g.save?.();
    }
    else if (act === 'hatch') {
      if (!state.eggs.some(egg => egg.uid === uid && egg.ready)) return {ok: false, text: '这颗蛋还没孵好'};
      void Promise.resolve(g.openEgg(uid)).then(opened => { if (opened?.ok) g.hatchEgg(uid); ns.App?.refresh?.(); }).catch(() => {});
      return {ok: true};
    } else return {ok: false, text: '未知操作'};
    try { ns.App?.refresh?.(); } catch {}
    return result?.error ? {ok: false, text: result.error} : {ok: true, fed: result?.fed, laid: result?.laid, minutes: result?.minutes};
  }

  /* 托管临时换辅助位，动手前后都由扩展先存好记录。
   * check：看能不能换，顺便定好谁换谁（有的辅助和闪百不能同时在，就先换掉那只）
   * in：put 里每一只换掉 out 里对应的那只，out 是空的就放进空位。一次做完，中间不会下蛋
   * back：到点把原来的放回原位。put 里已经不在辅助位上的，是玩家自己换过了，那个位置不动。lay：闪百原来就在百变怪的位置上 */
  function eggAide(c, {account, first, phase, put = [], out = [], lay = ''}) {
    const {g, s, ns} = c, pen = g.pension(), busy = busyReason(c), aide = uid => aidesOf(pen).find(x => x.mon.uid === uid), home = uid => s.mons.some(mon => mon.uid === uid);
    if (c.account !== account || busy === 'tab' || busy === 'catchup' || ns.TabLock?.mine?.() === false || phase !== 'back' && eggState(c, {count: 0}).first !== first) return {ok: false, text: '培育屋有变化，重新看过再做'};
    const refresh = () => { try { ns.App?.refresh?.(); } catch {} };
    if (phase === 'check') {
      const monOf = uid => s.mons.find(mon => mon.uid === uid) || (layOf(pen)?.uid === uid ? layOf(pen) : null);
      if (put.some(uid => !monOf(uid) || s.team.includes(uid))) return {ok: false, text: '要换上的已经不在仓库里'};
      if (out.some(uid => uid && (!aide(uid) || g.supportLeft(uid)))) return {ok: false, text: '辅助位上的还不能换'};
      for (const order of out.length > 1 ? [out, [...out].reverse()] : [out]) if (!g.supportBlock(monOf(put[0]), order[0] ? aide(order[0]) : null)) return {ok: true, out: order};
      return {ok: false, text: '和辅助位上的那只不能同时放'};
    }
    if (phase === 'in') {
      for (const [i, uid] of put.entries()) {
        const result = out[i] ? g.swapPension(uid, out[i]) : g.toPension(uid, 1 / 0, true);
        if (result?.error || !aide(uid)) { refresh(); return {ok: false, done: i, text: result?.error || '没放上辅助位'}; }
      }
      refresh();
      return {ok: true, done: put.length};
    }
    const waits = put.filter(uid => aide(uid) && g.supportLeft(uid) > 0);
    if (waits.length) return {ok: false, wait: Math.max(...waits.map(uid => g.supportLeft(uid))), text: '还锁着'};
    let changed = false;
    // 比克提尼先走：它在的时候，有的辅助放不进来。两只互相顶着换不了的，都拿下来再放
    const stuck = [], rows = put.map((uid, i) => ({uid, from: out[i] || ''})).sort((x, y) => Number(mainKind(c, y.uid) === 'lift') - Number(mainKind(c, x.uid) === 'lift'));
    for (const {uid, from} of rows) {
      if (!aide(uid)) { changed = true; continue; }
      const mine = from && home(from) && !s.team.includes(from);
      if (mine && !g.swapPension(from, uid)?.error) continue;
      if (mine) stuck.push(from); else if (from) changed = true;
      g.fromPension(uid);
    }
    for (const from of stuck) if (g.toPension(from, 1 / 0, true)?.error) changed = true;
    if (lay && !layOf(pen) && home(lay)) g.toLay(lay);
    refresh();
    return {ok: true, changed};
  }
  const mainKind = (c, uid) => { const mon = aidesOf(c.g.pension()).find(x => x.mon.uid === uid)?.mon; return mon ? c.g.supportKey(mon.id) || '' : ''; };

  /* ---------- 收蛋时带上差不多娃娃 ----------
   * 点开蛋的那一刻它在培育屋里，超级石的进度就加 1，普通和异色各算各的。只用寄放位，辅助位一律不碰；有空位就直接放。
   * 收蛋会空出一格，下蛋进度满着的话游戏马上再下一颗，所以换走寄放的之前，要保证那颗还是由原来那只来下 */
  const NURSE_OF = c => c.ns.Mega?.NURSE || 531, isNurse = (c, mon) => (c.ns.FORMS.baseOf(mon.id) ?? mon.id) === NURSE_OF(c);
  function nurseState(c) {
    const {g, s, ns} = c, M = ns.Mega, busy = busyReason(c), pen = g.pension(), kept = keptOf(c), loan = loanOf(c);
    const open = !!M?.open?.() && !!g.regionDone('kalos') && typeof M.nurseCount === 'function';
    const kinds = [false, true].map(shiny => {
      const {n = 0, need = 25} = M?.nurseCount?.(shiny) || {}, got = !!M?.found?.('audinite', shiny), inside = pen.mons.find(x => isNurse(c, x.mon) && !!x.mon.shiny === shiny)?.mon;
      const all = s.mons.filter(mon => isNurse(c, mon) && !!mon.shiny === shiny && !mon.lent && g.onSide(mon)), able = all.find(mon => !kept.has(mon.uid) || loan.has(mon.uid));
      return {shiny, n, need, got, inside: inside?.uid || '', uid: able?.uid || '', held: !able && all.length > 0};
    });
    return {account: c.account, busy: busy === 'tab' || busy === 'catchup' ? busy : '', open, kinds, order: guestsOf(pen).map(x => x.mon.uid), lay: layOf(pen)?.uid || '', ripe: pen.eggs.filter(egg => g.eggReady(egg, c.now)).map(egg => egg.uid)};
  }
  // 下一颗轮到谁
  function nextLayer(c) {
    const layers = c.g.pensionLayers().map(x => x.mon), [row] = laysAhead(c, eggState(c, {count: 0}).first, 1);
    return layers.length ? layers[Math.floor(row.turn * layers.length)]?.uid || '' : '';
  }
  function nurseIn(c, {account}) {
    const {g} = c, state = nurseState(c), pen = g.pension(), now = () => guestsOf(pen).map(x => x.mon);
    if (state.account !== account || state.busy || !state.ripe.length) return {ok: false, text: '培育屋有变化，重新看过再做'};
    const {order: before, lay} = state, parent = nextLayer(c), egg = eggState(c, {count: 0}), want = state.kinds.filter(kind => !kind.got && !kind.inside && kind.uid).map(kind => kind.uid);
    // soon：收蛋这一会儿会有蛋下来。stop：辅助位上没有百变怪，拿下它自己位置上的那只就能先停住
    const soon = egg.ditto && egg.left < 60000, stop = soon && !aidesOf(pen).some(x => x.mon.id === g.DITTO);
    const fail = text => { nurseBack(c, {account, before, lay}); return {ok: false, text}; };
    let put = 0;
    for (const uid of want) {
      if (now().length < g.penOpen('slots')) { const result = g.toPension(uid); if (result?.error) return fail(result.error); put++; continue; }
      let done = false;
      for (const mon of now().filter(mon => !isNurse(c, mon)).reverse()) {
        if (soon && !stop && mon.uid === parent) continue;
        if (stop && layOf(pen)) { const result = g.fromPension(lay); if (result?.error) return fail(result.error); }
        const result = g.swapPension(uid, mon.uid);
        if (result?.error) return fail(result.error);
        // 换走它以后，下一颗还是原来那只来下才行
        if (!soon || stop || nextLayer(c) === parent) { done = true; put++; break; }
        g.swapPension(mon.uid, uid);
      }
      if (!done) break;
    }
    if (soon && !stop && nextLayer(c) !== parent) return fail('下一颗蛋马上要下，现在换人会换掉它的亲代');
    try { c.ns.App?.refresh?.(); } catch {}
    return put || state.kinds.some(kind => !kind.got && kind.inside) ? {ok: true} : {ok: false, text: '寄放位腾不出来，这次照常收蛋'};
  }
  // 换回来：把放进去的差不多娃娃请出来，原来的几只按原来的次序放回去，百变怪最后放：它一回去，满着的进度马上就下蛋
  function nurseBack(c, {account, before, lay}) {
    const {g, s, ns} = c, pen = g.pension(), inside = uid => guestsOf(pen).some(x => x.mon.uid === uid), home = uid => s.mons.some(mon => mon.uid === uid);
    if (c.account !== account) return {ok: false, text: '换了存档'};
    if (['tab', 'catchup'].includes(busyReason(c))) return {ok: false, wait: true, text: '等游戏准备好'};
    const extra = guestsOf(pen).map(x => x.mon).filter(mon => isNurse(c, mon) && !before.includes(mon.uid)), missing = before.filter(uid => !inside(uid) && home(uid) && !s.team.includes(uid));
    let error = '';
    for (const mon of extra) { const from = missing.shift(), result = from ? g.swapPension(from, mon.uid) : g.fromPension(mon.uid); if (result?.error) error = result.error; }
    const order = before.filter(inside);
    if (order.length === guestsOf(pen).length && guestsOf(pen).some((x, i) => x.mon.uid !== order[i])) order.forEach((uid, at) => g.reorderPension(uid, at));
    if (lay && !layOf(pen) && home(lay)) { const result = g.toLay(lay); if (result?.error) error = result.error; }
    try { ns.App?.refresh?.(); } catch {}
    return {ok: !error, text: error, kinds: nurseState(c).kinds};
  }

  const gradeOf = (c, mon) => (mon.shiny ? 0 : 2) + (c.g.rankOf(mon) > 0 ? 0 : 1);
  // 先练谁：自选的按玩家排的次序，然后有等阶的异色、其他异色、有等阶的普通、其余；同一档阶数高、等级高的在前
  // 自选只认选中的那一只，同家族的其他成员不会跟着排上来
  const trainKey = (c, mon) => c.g.sideOf(c.g.regOf(mon)) + '|' + c.g.candyFamily(mon.id);
  function trainOrder(c, picks) {
    const {g} = c, at = new Map(picks.map((uid, i) => [uid, i])), pickOf = mon => at.get(mon.uid) ?? Infinity, gap = (a, b) => a === b ? 0 : a - b;
    return {pickOf, first: (a, b) => gap(pickOf(a), pickOf(b)) || gradeOf(c, a) - gradeOf(c, b) || g.rankOf(b) - g.rankOf(a) || b.level - a.level || Number(!!b.fav) - Number(!!a.fav)};
  }
  // 寄放位和辅助位分开看（v0.6.40 起）：练级只用寄放位，辅助位上的一律不动
  const guestsOf = pen => pen.mons.filter(x => !x.sup), aidesOf = pen => pen.mons.filter(x => x.sup && !x.lay);
  // 游戏 v0.6.41 起，百变怪有自己的位置，不占辅助位
  const layOf = pen => pen.mons.find(x => x.lay)?.mon || null;
  // 真正腾不出来的：在出战、预设、排班这些地方。神兽、工厂这类专属队伍里闲着的不算，游戏会替它留着位置
  function trainLocks({s}) {
    const {adv = {}} = s, sets = [s.teamSets, s.link?.stash?.teamSets].flatMap(x => x?.list || []).flat(), locks = new Map();
    const lock = (list, why) => { for (const uid of list || []) if (uid && !locks.has(uid)) locks.set(uid, why); };
    lock(s.team, '出战队伍'); lock(s.road, '出战队伍'); lock([s.buddy?.uid], '伙伴位置'); lock(window.SpiderTrainHeld, '练级时收起来的原队伍'); lock(window.SpiderEggHeld, '托管从辅助位换下来的，等着放回去');
    if (adv.zone) lock(s.eventTeams?.['zone:' + adv.zone.id], '正在打的队伍');
    if (adv.league) { lock(adv.league.team, '正在打的队伍'); lock(s.eventTeams?.['league:' + adv.league.reg], '正在打的队伍'); }
    if (adv.tower) lock(s.eventTeams?.candy, '正在打的队伍');
    if (adv.event) lock(Object.entries(s.eventTeams || {}).filter(([key]) => !/^(zone|league):|^(candy|bloc|card)$/.test(key)).flatMap(([, list]) => list || []), '正在打的队伍');
    lock(sets, '预设队伍'); lock(s.link?.stash?.team, '另一边的队伍'); lock(window.SpiderMineReservedUids?.(), '地下通道的排班');
    return locks;
  }
  // 有自选名单时：按名单的次序，把还没满级的那几只放进寄放位
  function penList(c, {mine, guard, picks, apply}) {
    const {g, s, ns} = c, pen = g.pension(), held = new Set(guard), locks = trainLocks(c), at = new Map(picks.map((uid, i) => [uid, i]));
    const tell = mon => ({uid: mon.uid, name: zh(c, g.DEX[mon.id].name), shiny: !!mon.shiny, rank: g.rankOf(mon), level: mon.level});
    const all = picks.map(uid => g.ownedMons().find(mon => mon.uid === uid)).filter(mon => mon && !mon.lent && mon.id !== g.DITTO), left = all.filter(mon => !g.capped(mon));
    const guests = guestsOf(pen).map(x => x.mon), aides = aidesOf(pen).map(x => x.mon), inside = new Set(guests.map(mon => mon.uid)), working = left.filter(mon => inside.has(mon.uid));
    // 阿尔宙斯、洛托姆这类，屋里一次只能有一个形态：另一个在屋里没练满就先等着
    const only = mon => ns.FORMS.single?.(mon.id) || '';
    const why = new Map(), line = [], wait = [], swaps = new Map();
    const full = mon => !!g.capped(mon) && !held.has(mon.uid) && !ns.Mega?.nurseWaits?.(mon);
    for (const mon of left) {
      if (inside.has(mon.uid)) continue;
      const other = [...guests, ...aides].find(x => x.uid !== mon.uid && only(mon) && only(x) === only(mon));
      const reason = aides.some(x => x.uid === mon.uid) ? '辅助位' : !s.mons.some(x => x.uid === mon.uid) ? '地下通道' : locks.get(mon.uid) || (held.has(mon.uid) ? '孵蛋托管' : !g.onSide(mon) ? '另一个地区' : other ? '' : null);
      // 挡路的那只练满了、没人要用：直接和它换；没练满就写明在等谁
      if (reason === '' && guests.includes(other) && full(other)) { swaps.set(mon.uid, other); line.push(mon); }
      else if (reason === '') { why.set(mon.uid, ''); wait.push(zh(c, g.DEX[mon.id].name) + (guests.includes(other) ? '等' + zh(c, g.DEX[other.id].name) + '练满' : '等辅助位的' + zh(c, g.DEX[other.id].name) + '拿下来')); }
      else if (reason === null) line.push(mon); else why.set(mon.uid, reason);
    }
    const state = {account: c.account, list: true, all: all.length, left: left.length, working: working.map(mon => ({...tell(mon), by: ''})), best: line.length, stuck: left.filter(mon => why.get(mon.uid)).map(mon => zh(c, g.DEX[mon.id].name) + '在' + why.get(mon.uid)), dull: [], wait};
    const [into] = line;
    if (!into) return state;
    // 没有空位时只换下寄放位里不用再练的：插件放的、满级的先换；名单里还没练满的不换
    const free = guests.filter(mon => !held.has(mon.uid) && !ns.Mega?.nurseWaits?.(mon) && !(at.has(mon.uid) && !g.capped(mon)));
    const rate = mon => Number(!!g.capped(mon)) * 2 + Number(mine.includes(mon.uid)), room = guests.length < g.penOpen('slots'), out = swaps.get(into.uid) || (room ? null : free.sort((a, b) => rate(b) - rate(a))[0]);
    if (!room && !out) return state;
    state.next = {...tell(into), enter: into.uid, by: '', out: out ? zh(c, g.DEX[out.id].name) : ''};
    if (apply) {
      const result = out ? g.swapPension(into.uid, out.uid) : g.toPension(into.uid);
      state.done = !result?.error;
      if (result?.error) state.error = result.error;
      try { ns.App?.refresh?.(); } catch {}
    }
    return state;
  }
  function penTrain(c, {account, wide, more = false, mine = [], guard = [], picks = [], apply}) {
    const {g, s, ns} = c, pen = g.pension(), kept = keptOf(c), held = new Set(guard), busy = busyReason(c);
    if (busy === 'tab' || busy === 'catchup') return {account: c.account, busy};
    if (account && account !== c.account) return {account: c.account};
    if (picks.length) {
      const reply = penList(c, {mine, guard, picks, apply});
      // 名单练满以后，玩家选了「练别的」才接着按默认的次序练
      if (reply.left || !reply.all || !more) return reply;
      wide = true;
    }
    const guests = () => guestsOf(pen), aides = new Set(aidesOf(pen).map(x => x.mon.uid));
    const keyOf = mon => trainKey(c, mon), grade = mon => gradeOf(c, mon), {pickOf, first} = trainOrder(c, []), picked = mon => pickOf(mon) < Infinity;
    const tell = mon => ({uid: mon.uid, name: zh(c, g.DEX[mon.id].name), shiny: !!mon.shiny, rank: g.rankOf(mon), level: mon.level});
    // 每一家最该练的那只
    const want = new Map(), team = new Set(s.team), linked = new Map(), locks = trainLocks(c);
    for (const mon of g.ownedMons()) {
      if (mon.lent || mon.id === g.DITTO || g.capped(mon) || aides.has(mon.uid)) continue;
      const key = keyOf(mon), old = want.get(key);
      if (team.has(mon.uid)) { if (!linked.has(key) || first(mon,linked.get(key)) < 0) linked.set(key,mon); continue; }
      // 分不出先后时练已经在屋里的那只，不然两只会一直互相换
      if (!old || (first(mon, old) || Number(guests().some(x => x.mon.uid === old.uid)) - Number(guests().some(x => x.mon.uid === mon.uid))) < 0) want.set(key, mon);
    }
    // 队员自己留在队伍。同家族只有可用的异色才享受联动优先级。
    for (const [key, mon] of linked) if (!want.has(key)) want.set(key, mon);
    const workers = guests().map(x => x.mon).filter(mon => mon.id !== g.DITTO), inside = new Map();
    for (const mon of workers) {
      const key = keyOf(mon), goal = want.get(key);
      // 老版本放进来的普通替身不再占着训练位。它自己需要练级时仍可按默认顺序入选。
      if (goal && (mon.shiny || !linked.has(key) || mon.uid === goal.uid && !g.capped(mon)) && (!inside.has(key) || mon.shiny && !inside.get(key).shiny)) inside.set(key, mon);
    }
    const working = new Set(inside.keys()), free = mon => !held.has(mon.uid) && !ns.Mega?.nurseWaits?.(mon);
    // 阿尔宙斯、酋雷姆、洛托姆这类，培育屋里一次只能放一个形态，放第二个会把前一个顶出来：等前一个练满再换
    const onlyOf = mon => ns.FORMS.single?.(mon.id) || '', rival = mon => { const kind = onlyOf(mon); return kind && workers.find(x => x.uid !== mon.uid && onlyOf(x) === kind); };
    const waits = mon => { const other = rival(mon); return !!other && (!free(other) || inside.get(keyOf(other)) === other && keyOf(other) !== keyOf(mon)); };
    // 放谁进去：异色的给得多，满级了也一样给；一样时放要练的那只自己。自选的家族，异色在闲着的专属队伍里也拿来用
    const helper = new Map(), dull = new Map(), better = (a, b, goal) => Number(!!b.shiny) - Number(!!a.shiny) || Number(b === goal) - Number(a === goal) || Number(kept.has(a.uid)) - Number(kept.has(b.uid)) || Number(g.capped(a)) - Number(g.capped(b));
    for (const mon of s.mons) {
      const key = keyOf(mon), goal = want.get(key), now = inside.get(key);
      // 里面已经是异色的不用动；是普通的，有异色就换上异色
      if (!goal || now && (now.shiny || !mon.shiny) || mon.lent || mon.id === g.DITTO || held.has(mon.uid) || !g.onSide(mon)) continue;
      if (locks.has(mon.uid) || kept.has(mon.uid) && !(mon.shiny && picked(goal))) { if (mon.shiny && picked(goal)) dull.set(key, {name: zh(c, g.DEX[mon.id].name), why: locks.get(mon.uid) || '别的队伍'}); continue; }
      if (!mon.shiny && (team.has(goal.uid) || goal.shiny || linked.has(key) && mon.uid !== goal.uid) || waits(mon)) continue;
      if (!helper.has(key) || better(mon, helper.get(key), goal) < 0) helper.set(key, mon);
    }
    for (const key of [...dull.keys()]) if (helper.get(key)?.shiny || inside.get(key)?.shiny) dull.delete(key);
    const pair = key => linked.has(key) && !!helper.get(key)?.shiny;
    const line = [...want].filter(([key, mon]) => !working.has(key) && (wide || picked(mon) || pair(key) || grade(mon) === 0))
      // 自选优先，其次同家族异色，再按默认档位排序
      .sort(([x, a], [y, b]) => (picked(a) || picked(b) ? first(a, b) : 0) || Number(pair(y)) - Number(pair(x)) || grade(a) - grade(b) || Number(!helper.get(x)?.shiny) - Number(!helper.get(y)?.shiny) || first(a, b));
    const state = {
      account: c.account, working: [...inside].map(([key, mon]) => ({...tell(want.get(key)), by: want.get(key) === mon ? '' : (mon.shiny ? '异色' : '') + zh(c, g.DEX[mon.id].name)})),
      best: line.filter(([key, mon]) => (picked(mon) || grade(mon) === 0) && helper.has(key)).length, stuck: line.filter(([key, mon]) => (picked(mon) || grade(mon) === 0) && !helper.has(key) && !rival(mon)).map(([, mon]) => zh(c, g.DEX[mon.id].name)),
      dull: [...dull].filter(([key]) => inside.has(key)).map(([, one]) => one), ditto: g.pensionHasDitto()
    };
    // 里面挂着普通的、手里有异色能用：直接换成异色
    const [lift] = [...helper].filter(([key]) => inside.has(key) && free(inside.get(key))).sort(([x], [y]) => first(want.get(x), want.get(y)));
    const top = lift ? [lift[0], want.get(lift[0])] : line.find(([key]) => helper.has(key));
    if (!top) return state;
    // 有空位直接放；没有就换下已经没人可练的、或者和异色重复的普通那只；自选的在排队时，不是自选的让位；有等阶的异色在排队时，先前替补进来的也让位
    const goalOf = mon => want.get(keyOf(mon)), last = (a, b) => first(goalOf(b), goalOf(a)), mon = helper.get(top[0]), other = rival(mon);
    const spare = workers.find(x => free(x) && inside.get(keyOf(x)) !== x), room = !lift && !other && guests().length < g.penOpen('slots');
    const out = lift ? inside.get(lift[0]) : other ? other : room ? null : spare ||
      (picked(top[1]) ? workers.filter(x => free(x) && !picked(goalOf(x))).sort(last)[0] : pair(top[0]) ? workers.filter(x => free(x) && mine.includes(x.uid) && !picked(goalOf(x)) && !linked.has(keyOf(x))).sort(last)[0] : grade(top[1]) === 0 ? workers.filter(x => free(x) && mine.includes(x.uid) && !picked(goalOf(x)) && !(linked.has(keyOf(x)) && x.shiny) && grade(goalOf(x)) > 0).sort(last)[0] : null);
    if (!room && !out) return state;
    const goal = top[1];
    state.next = {...tell(goal), enter: mon.uid, by: mon === goal ? '' : (mon.shiny ? '异色' : '') + zh(c, g.DEX[mon.id].name), out: out ? zh(c, g.DEX[out.id].name) : ''};
    if (apply) {
      const result = out ? g.swapPension(mon.uid, out.uid) : g.toPension(mon.uid);
      state.done = !result?.error;
      if (result?.error) state.error = result.error;
      try { ns.App?.refresh?.(); } catch {}
    }
    return state;
  }
  // 培育屋现在是什么样，合成一串。里面有谁练满了、被玩家换过，马上就知道
  function penSign(c) {
    const {g, s} = c, pen = g.pension();
    return [c.account, pen.mons.map(({mon}) => mon.uid + (g.capped(mon) ? '!' : '')), pen.eggs.length >= g.penOpen('eggs'), s.team, busyReason(c)].join('|');
  }

  /* 队伍自动练级。野外打赢一场，队里每只都拿一整份经验，所以留几个位置给要练的，打手不动。
   * 照游戏的规则，路上换的队员到下个宝可梦中心或重开这一章才上场（s.road 是正在路上的队伍），在那之前换下来的照常打
   * run 记着原来的队伍、预设和伙伴，关掉时照原样放回去；玩家自己换过队伍，就从那时的队伍重新算起 */
  // 卡洛斯没打完时两边各有一支队伍，各练各的、各还各的：另一边的记录先放着（parked），回到那边再接着
  function teamTrain(c, req) {
    const side = c.s.link?.side || 'all', runs = [req.run, req.run?.parked].filter(Boolean).map(({parked, ...run}) => c.s.link && run.side === 'all' ? {...run, side: 'from'} : run), same = (x, y) => x.length === y.length && x.every((uid, i) => uid === y[i]);
    // 卡洛斯打完了，两边合成一支：认得出是现在这支的接着用，另一支不用还了
    const mine = c.s.link ? runs.find(run => run.side === side) : runs.find(run => run.side === side || same(run.now || [], c.s.team)), rest = c.s.link && runs.find(run => run.side !== side && run.account === c.account) || null;
    const reply = trainTeam(c, {...req, run: mine ? {...mine, side} : runs.find(run => run.account !== c.account) || null});
    if (!rest) return reply;
    const held = window.SpiderTrainHeld || new Set(), stash = c.s.link.stash?.team || [];
    window.SpiderTrainHeld = new Set([...held, ...rest.team.filter(uid => !stash.includes(uid))]);
    return {...reply, run: reply.run ? {...reply.run, parked: rest} : rest, parked: true};
  }
  function trainTeam(c, {account, seats = 2, wide = true, more = false, picks = [], buddy = true, run = null, stop, apply}) {
    const {g, s, a, ns} = c, busy = busyReason(c), size = ns.CONFIG.TEAM_SIZE || 6;
    const side = s.link?.side || 'all', same = (x, y) => x.length === y.length && x.every((uid, i) => uid === y[i]);
    if (account && account !== c.account) return {account: c.account, run};
    if (run && (run.account !== c.account || run.side !== side)) run = null;
    const hold = () => { window.SpiderTrainHeld = new Set(run ? run.team.filter(uid => !s.team.includes(uid)) : []); window.SpiderTrainTeam = run ? [...run.team] : null; };
    hold();
    const state = {account: c.account, run, busy: busy === 'tab' || busy === 'catchup' || busy === 'special' ? busy : window.SpiderTeamBusy?.() ? 'roam' : '', deaths: Number(a.deaths?.[a.chapter]) || 0, chapter: a.chapter};
    if (state.busy) return state;
    // 队伍不满 6 只时，路上抓到的会自动排到队尾：不算玩家自己换过，一起记进去。可能正好碰上挖矿补位，所以先把它们分出来再看
    if (run && !same(s.team, run.now)) {
      const base = [...s.team], fresh = [], at = uid => s.mons.find(mon => mon.uid === uid)?.caughtAt || 0;
      while (base.length > 1 && !run.now.includes(base.at(-1)) && !run.team.includes(base.at(-1)) && at(base.at(-1)) >= run.at) fresh.unshift(base.pop());
      if (fresh.length && (same(base, run.now) || window.SpiderMineFill?.moved(run.now, base))) { run = {...run, now: [...s.team], mine: run.mine.filter(uid => base.includes(uid)), team: [...run.team, ...fresh].slice(0, size)}; state.run = run; hold(); }
    }
    // 队员被派去挖矿、换了一只来补，不算玩家自己换过
    if (run && !same(s.team, run.now) && window.SpiderMineFill?.moved(run.now, s.team)) { run = { ...run, now: [...s.team], mine: run.mine.filter(uid => s.team.includes(uid)) }; state.run = run; state.kept = true; }
    if (run && !same(s.team, run.now)) { run = null; state.run = null; state.moved = true; hold(); }
    const monOf = uid => s.mons.find(mon => mon.uid === uid), tell = mon => ({uid: mon.uid, name: zh(c, g.DEX[mon.id].name), shiny: !!mon.shiny, rank: g.rankOf(mon), level: mon.level});
    const fits = (team, mon) => !!mon && !g.can?.(mon) && !g.holdsOne(team, mon) && !team.includes(mon.uid);
    const write = (team, next) => {
      s.team = team;
      // 预设槽先放开，免得把练级的队伍存进玩家的预设
      if (s.teamSets) s.teamSets.on = next ? null : run?.on != null && s.teamSets.list?.[run.on] && same(s.teamSets.list[run.on], team) ? run.on : null;
      run = next; state.run = run; hold();
    };
    const finish = () => { g.save(); try { ns.App?.refresh?.(); } catch {} };
    if (stop) {
      if (!run) return state;
      if (!apply) return state;
      const team = [];
      for (const uid of run.team) if (fits(team, monOf(uid))) team.push(uid);
      const lost = run.team.length - team.length;
      // 都派去挖矿了：等有人回来再换回去
      if (!team.length && (s.under?.slots || []).some(slot => (slot.mons || []).some(mon => run.team.includes(mon?.uid)))) return {...state, busy: 'mine'};
      if (!team.length) return {...state, error: '原来的队员现在都不在电脑里'};
      if (run.buddy !== undefined && s.buddy?.uid === run.gave && (run.buddy === null || monOf(run.buddy))) g.setBuddy(run.buddy);
      write(team, null);
      finish();
      return {...state, done: true, lost, back: true};
    }

    const {pickOf, first} = trainOrder(c, picks), team = s.team.filter(uid => monOf(uid) || g.getMon(uid)), mons = team.map(uid => monOf(uid) || g.getMon(uid));
    const learns = mon => !mon.lent && !g.capped(mon), mine = run?.mine.filter(uid => team.includes(uid)) || [];
    const learners = mons.filter(learns), reserved = new Set(window.SpiderMineReservedUids?.() || []);
    // 有自选名单时只上名单里的那几只；都练满了，玩家选了「练别的」才轮到别的
    const listed = new Set(picks), owned = g.ownedMons().filter(mon => listed.has(mon.uid)), listLeft = owned.some(learns), listOver = owned.length > 0 && !listLeft;
    // 填了名单、可一只都不在手里：先停着，不拿别的来练
    state.missing = picks.length > 0 && !owned.length;
    const allowed = mon => state.missing ? false : !owned.length ? wide || gradeOf(c, mon) === 0 : listLeft ? listed.has(mon.uid) : more;
    const line = s.mons.filter(mon => learns(mon) && !s.team.includes(mon.uid) && mon.id !== g.DITTO && !reserved.has(mon.uid) && g.onSide(mon) && !g.can?.(mon) && allowed(mon)).sort(first);
    const strength = mon => Object.values(g.DEX[mon.id].stats || {}).reduce((sum, value) => sum + value, 0) * 1.15 ** g.rankOf(mon) * mon.level;
    const old = run?.team || team, away = old.filter(uid => !team.includes(uid));
    Object.assign(state, {learners: learners.sort(first).map(mon => ({...tell(mon), soon: !!s.road?.length && !s.road.includes(mon.uid)})), left: line.length, over: listOver && !more, line: line.slice(0, 3).map(tell), away: away.length});

    // 换一只：out 出，into 进。练级的排在后面，打手的次序不变
    const swap = (out, into) => {
      const rest = team.filter(uid => uid !== out), next = [...rest, into.uid];
      const base = run || {account: c.account, side, team: [...team], on: s.teamSets?.on ?? null, mine: [], at: Date.now()};
      return {next, base};
    };
    const plan = () => {
      const maxed = mons.filter(mon => !mon.lent && g.capped(mon)), mineMaxed = maxed.filter(mon => mine.includes(mon.uid)), can = (out, mon) => fits(team.filter(uid => uid !== out), mon);
      // 位置收窄了（打输过）或自选的在排队：先动插件自己放进来的
      const mineLearn = learners.filter(mon => mine.includes(mon.uid)).sort((x, y) => first(y, x)), bring = out => away.map(monOf).find(mon => mon && can(out, mon));
      // 换回来的要是也没满级，要练的一只没少，下一轮又会被换下去。只有插件自己放多了，或者换回来的是满级的，才换
      if (learners.length > seats && mineLearn.length) {
        const [out] = mineLearn, into = mineLearn.length > seats ? bring(out.uid) : away.map(monOf).find(mon => mon && !learns(mon) && can(out.uid, mon));
        if (into) return {out, into, back: true};
      }
      const urgent = mon => listed.has(mon.uid);
      for (const into of line) {
        if (learners.length < seats) {
          if (team.length < size && can('', into)) return {out: null, into};
          const out = mineMaxed.find(mon => can(mon.uid, into)) || maxed.filter(mon => !mine.includes(mon.uid)).sort((x, y) => strength(x) - strength(y)).find(mon => can(mon.uid, into));
          // 至少留一只能打的
          if (out && maxed.length + mons.filter(mon => mon.lent).length > 1) return {out, into};
        } else if (urgent(into)) {
          // 先顶插件放进来的，再顶玩家队里最弱的那只没满级的；插件放进来的不超过玩家定的只数
          const out = mineLearn.find(mon => !urgent(mon) && can(mon.uid, into)) || mineLearn.length < seats && learners.filter(mon => pickOf(mon) === Infinity && !mine.includes(mon.uid)).sort((x, y) => strength(x) - strength(y)).find(mon => can(mon.uid, into));
          if (out) return {out, into};
        }
        if (learners.length >= seats && !urgent(into)) break;
      }
      // 没有可练的了：练满的下来，原来的打手回来
      if (!line.length && mineMaxed.length) { const [out] = mineMaxed, into = bring(out.uid); if (into) return {out, into, back: true}; }
      return null;
    };
    const step = plan();
    if (step) {
      state.next = {in: tell(step.into), out: step.out ? tell(step.out) : null, back: !!step.back};
      if (!apply) return state;
      const {next, base} = swap(step.out?.uid || '', step.into);
      const keep = base.mine.filter(uid => uid !== step.out?.uid);
      if (step.back && !keep.length && base.team.every(uid => next.includes(uid))) {
        if (base.buddy !== undefined && s.buddy?.uid === base.gave && (base.buddy === null || monOf(base.buddy))) g.setBuddy(base.buddy);
        write([...base.team], null);
      } else write(next, {...base, now: [...next], mine: step.back ? keep : [...keep, step.into.uid]});
      finish();
      return {...state, done: true};
    }
    // 伙伴：在队里多拿三成，每打倒几只还单独得一份。还能吃的不动，吃满了换给队里最该练的
    const pal = g.buddyMon();
    if (buddy && learners.length && (!pal || g.capped(pal))) {
      const goal = learners.filter(mon => monOf(mon.uid) && (!listLeft || listed.has(mon.uid))).sort(first)[0];
      if (goal && goal.uid !== pal?.uid) {
        if (!apply) return {...state, pal: tell(goal)};
        const base = run || {account: c.account, side, team: [...team], on: s.teamSets?.on ?? null, mine: [], at: Date.now(), now: [...s.team]};
        g.setBuddy(goal.uid);
        run = {...base, buddy: base.buddy !== undefined ? base.buddy : pal?.uid ?? null, gave: goal.uid};
        state.run = run; hold(); finish();
        return {...state, done: true, pal: tell(goal)};
      }
    }
    state.buddy = pal ? tell(pal) : null;
    return state;
  }
  // 自选列表用：能练的全部、它们现在在哪，还有培育屋的两种位置
  function trainBox(c, {uids = []}) {
    const {g, s} = c, pen = g.pension(), guests = new Set(guestsOf(pen).map(x => x.mon.uid)), aides = new Set(aidesOf(pen).map(x => x.mon.uid)), here = new Set(s.mons.map(mon => mon.uid)), wanted = new Set(uids), order = trainOrder(c, []);
    const card = mon => ({uid: mon.uid, id: mon.id, name: zh(c, g.DEX[mon.id].name), shiny: !!mon.shiny, rank: g.rankOf(mon), level: mon.level, full: !!g.capped(mon), fav: !!mon.fav,
      at: guests.has(mon.uid) ? 'pen' : aides.has(mon.uid) ? 'aide' : s.team.includes(mon.uid) ? 'team' : here.has(mon.uid) ? '' : 'under'});
    const all = g.ownedMons().filter(mon => !mon.lent && mon.id !== g.DITTO);
    const slots = {guests: guestsOf(pen).map(x => card(x.mon)), open: g.penOpen('slots'), aides: aidesOf(pen).map(x => card(x.mon)), aideOpen: g.penOpen('support')};
    return {account: c.account, box: all.filter(mon => !g.capped(mon) || wanted.has(mon.uid)).sort(order.first).map(card), buddy: s.buddy?.uid || '', slots};
  }

  const FARM_PROGRESS = c => ({
    account:encode([c.s.trainer.id,c.s.trainer.since]),chapter:c.a.chapter,node:c.a.node,pending:!!c.a.pending,
    zone:!!c.a.zone,league:!!c.a.league,tower:!!c.a.tower,
    battle:c.a.battle ? {kind:c.a.battle.kind,trainer:!!c.a.battle.trainer} : null,
    nodes:c.a.nodes.map(node => ({name:node?.name,type:node?.type}))
  });

  function command(req) {
    try {
      if (req.cmd === 'trade-market-schedule') return {ok:true,data:tradeMarketSchedule(req.day)};
      if (req.cmd === 'trade-verdicts') return {ok:true,data:tradeVerdicts()};
      if (req.cmd === 'mega-farm-progress') return {ok:true,data:FARM_PROGRESS(ctx())};
      if (req.cmd === 'egg-layers') return {ok:true,data:eggLayers()};
      const run = {live, points, point, steer, park, shield, grounds, grind, catalog, regions, eat: eatBerry, caught: caughtAt,
        hot, market, 'egg-state': eggState, 'egg-got': c => ({account: c.account, list: eggShinies(c)}), 'egg-do': eggDo, 'egg-aide': eggAide, 'team-back': teamBack, 'egg-hold': eggHold, 'nurse-state': nurseState, 'nurse-in': nurseIn, 'nurse-back': nurseBack, 'egg-parent-loan': borrowParent, 'pen-train': penTrain, 'pen-sign': penSign, 'team-train': teamTrain, 'train-box': trainBox, 'egg-odds': eggOdds, 'aide-kinds': c => kinds(c), 'wish-state': wishState, 'wish-make': wishMake}[req.cmd] || root.PCTravMain.more?.[req.cmd];
      if (run) return {ok:true,data:run(ctx(),req)};
      throw Error('未知读取命令');
    } catch (e) {
      return { ok: false, text: e.message };
    }
  }

  // core 给 predict-core.js 用
  root.PCTravMain = { command: command, core: { ctx, places, timeAt, phaseIn, weatherIn, poolOf, drawAt, phenomenonAt, boostAt, berryMult, shinyRoll, isOpenStep, isOpenPlace, isFarSide, nextWild, liking, familyAt, stagesOf, busyReason, zh, habitatOn, isDup, placeText } };

  root.document.addEventListener('spider-road-request', function (e) {
    var req;
    try { req = decode(String(e.detail)); } catch (x) { return; }
    if (!req || typeof req.rid !== 'string') return;
    var result = command(req);
    result.rid = req.rid;
    root.document.dispatchEvent(new CustomEvent('spider-road-result', { detail: encode(result) }));
  });
})(typeof window !== 'undefined' ? window : globalThis);
