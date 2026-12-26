/* PokeCatch小助手 —— 核心：存档只读层、固定随机数、图鉴与收藏规则。
 *
 * 这里的每个函数都对应游戏 bundle 里的一段逻辑（注释里写了游戏导出的函数名），
 * 并由 tools/verify.js 拿游戏真实代码逐项核对。全程只读游戏存档，不写游戏域名下的任何数据。
 */
(function (root) {
  'use strict';
  const PCC = root.PCC = root.PCC || {};

  /* ---------- 数据（随包快照，游戏更新后由沙盒重新同步） ---------- */
  let D = root.PCC_DATA;
  const caches = { head: new Map() };
  PCC.setData = function (data) {
    if (!data || !data.species || !data.regions) return false;
    D = PCC.data = data;
    caches.head.clear();
    return true;
  };
  PCC.data = D;

  /* ---------- 小工具 ---------- */
  const arr = (a) => (Array.isArray(a) ? a : []);
  const num = (v, d) => (typeof v === 'number' && isFinite(v) ? v : d);
  const pad2 = (n) => String(n).padStart(2, '0');
  const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  const util = PCC.util = {
    arr, num,
    esc: (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ESC[c]),
    /* 时长：3天2小时 / 2小时05分 / 12分 / 45秒 */
    span(ms, withSeconds) {
      ms = Math.max(0, ms);
      const s = Math.ceil(ms / 1000);
      if (withSeconds && s < 120) return s + '秒';
      const m = Math.ceil(ms / 60000);
      const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), mm = m % 60;
      if (d) return d + '天' + (h ? h + '小时' : '');
      if (h) return h + '小时' + (mm ? pad2(mm) + '分' : '');
      return mm + '分';
    },
    /* 时刻：今天 14:32 / 明天 02:10 / 11月26日 08:00 */
    clock(at, now, withSeconds) {
      const d = new Date(at), n = new Date(now == null ? Date.now() : now);
      const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
      const diff = Math.round((day(d) - day(n)) / 86400000);
      const label = diff === 0 ? '今天' : diff === 1 ? '明天' : diff === -1 ? '昨天' : (d.getMonth() + 1) + '月' + d.getDate() + '日';
      return label + ' ' + pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + (withSeconds ? ':' + pad2(d.getSeconds()) : '');
    },
    money: (n) => Math.round(n).toLocaleString('en-US'),
    pct(p) {
      if (!(p > 0)) return '0';
      return p >= 0.1 ? Math.round(p * 100) + '%' : '1/' + Math.round(1 / p);
    },
  };

  /* ---------- 存档（游戏的 SaveWire.unpack / Game.load） ---------- */
  const b36 = (uid) => (typeof uid === 'string' && /^[0-9a-z]{8}/.test(uid) ? parseInt(uid.slice(0, 8), 36) : NaN);
  const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

  function unpackMon(v, regs, wheres) {
    if (!Array.isArray(v)) return v;
    const m = { shiny: false };
    if (v[0] != null) m.uid = v[0];
    if (v[1] != null) m.id = v[1];
    if (v[2] != null) m.level = v[2];
    if (v[3] != null) m.xp = v[3];
    if (v[4] != null) m.reg = regs[v[4]];
    if (v[5] != null) m.where = wheres[v[5]];
    if (Number.isSafeInteger(v[6]) && Math.abs(v[6]) < 1e15 && Number.isSafeInteger(b36(v[0]))) m.caughtAt = b36(v[0]) + v[6];
    if (isObj(v[7])) Object.assign(m, v[7]);
    return m;
  }
  function unpackDex(v, regs) {
    if (!Array.isArray(v)) return v;
    const o = {};
    if (Number.isSafeInteger(v[2]) && v[2] >= 0) {
      o.regs = {};
      for (let i = 0; i < regs.length; i++) if (v[2] & (1 << i)) o.regs[regs[i]] = 1;
    }
    if (v[0] != null) o.caught = v[0];
    if (v[1] != null) o.firstAt = v[1];
    if (v.length > 3 && v[3] !== null) o.shiny = v[3];
    if (v.length > 4 && v[4] !== null) o.n = v[4];
    return o;
  }
  /* 云同步刚拉下来的存档是压缩格式（fmt 2），游戏下次存盘才写回普通 JSON；两种都要能读。 */
  function unpack(v) {
    if (!isObj(v) || v.fmt !== 2 || !isObj(v.mz)) return v;
    const z = v.mz, out = Object.assign({}, v);
    const regs = arr(z.r), wheres = arr(z.w);
    delete out.mz;
    delete out.fmt;
    out.mons = arr(z.m).map((m) => unpackMon(m, regs, wheres));
    if (z.dx === 1 && isObj(v.dex)) {
      out.dex = {};
      for (const k of Object.keys(v.dex)) out.dex[k] = unpackDex(v.dex[k], regs);
    }
    if (Array.isArray(z.s)) {
      out.seen = {};
      for (const k of Object.keys(isObj(out.dex) ? out.dex : {}).concat(z.s)) out.seen[k] = true;
    }
    if (Array.isArray(z.o)) out.pcOrder = z.o.map((x) => (Number.isSafeInteger(x) ? (out.mons[x] || {}).uid : x));
    return out;
  }
  function parseSave(raw) {
    if (typeof raw !== 'string' || !raw) return null;
    let v;
    try { v = JSON.parse(raw); } catch (e) { return null; }
    if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { return null; } }
    if (!isObj(v)) return null;
    v = unpack(v);
    if (!Array.isArray(v.mons)) v.mons = [];
    return v;
  }

  const saveCache = { raw: null, state: null, at: 0, changedAt: 0, serial: 0 };
  const save = PCC.save = {
    key: () => (D && D.saveKey) || 'gachamon-save-v1',
    parse: parseSave,
    unpack,
    /* 读当前存档；字符串没变就复用上次解析的对象。 */
    read() {
      let raw = null;
      try { raw = root.localStorage.getItem(save.key()); } catch (e) { raw = null; }
      if (raw === saveCache.raw) return saveCache.state;
      const now = Date.now();
      const first = saveCache.serial === 0;
      saveCache.raw = raw;
      saveCache.state = parseSave(raw);
      saveCache.changedAt = now;
      saveCache.serial++;
      // 第一次读到的可能是上次游戏留下的旧存档，只有「眼看着它变」的那几次才算数
      if (!first) trackClock(saveCache.state, now);
      return saveCache.state;
    },
    get raw() { return saveCache.raw; },
    get serial() { return saveCache.serial; },
    get changedAt() { return saveCache.changedAt; },
    get bytes() { return saveCache.raw ? saveCache.raw.length : 0; },
  };

  /* ---------- 会校准的游戏时钟 ----------
   * 游戏的时钟（Clock.now）= 本机时间 + 偏移：本机和服务器差 30 秒以上时偏移是两者之差，否则是 0；
   * 而且它只往前走（存在 localStorage 的 pokecatch.clock 里，游戏每 5 秒写一次读数）。
   * 这里看两样东西来估偏移，都只读：
   *   · pokecatch.clock 的读数一变，那一刻（每秒看一次）读数 − 本机时间 ≈ 偏移（最多旧 1 秒）；
   *   · 存档刚变化时的 lastTick（旧版的办法，作补充）。
   * 样本 = 真实偏移 − 读数的陈旧程度（≥ 0），所以最近 10 分钟里最大的那个最接近真实偏移。
   * 本机时间被拨过（和 performance.now 走的不一致）时游戏会重新对时，这边的样本也作废重来。
   * 偏移不到 1 秒当 0。sure = 最近一分钟里从游戏时钟读到过、前后对得上。 */
  const CLOCK_KEY = 'pokecatch.clock', WINDOW = 10 * 60000;
  const clock = { offset: 0, samples: [], raw: null, sure: false, at: 0, source: '', jumps: 0, mark: null };
  function sample(value, now, source) {
    if (!(value > 0)) return;
    clock.samples.push({ d: value - now, at: now, source });
    clock.samples = clock.samples.filter((x) => now - x.at < WINDOW).slice(-60);
    const fromGame = clock.samples.filter((x) => x.source === 'game');
    // 游戏时钟的读数优先；还没有时才用 lastTick（它可能旧好几秒，只在偏移明显时采用）
    const pool = fromGame.length ? fromGame : clock.samples;
    const best = Math.max.apply(null, pool.map((x) => x.d));
    if (fromGame.length) clock.offset = Math.abs(best) < 1000 ? 0 : Math.round(best);
    else if (best > 30000) clock.offset = Math.round(best);
    else if (best >= -30000) clock.offset = 0;
    else if (pool.length >= 6) clock.offset = Math.round(best);
    const recent = fromGame.filter((x) => now - x.at < 60000);
    clock.sure = recent.length >= 2 && Math.max.apply(null, recent.map((x) => x.d)) - Math.min.apply(null, recent.map((x) => x.d)) < 2500;
    clock.at = now;
    clock.source = fromGame.length ? 'game' : 'save';
  }
  function trackClock(state, now) { sample(state && num(state.lastTick, 0), now, 'save'); }
  /* 每秒看一次游戏时钟的读数（main.js 调用） */
  function watchClock() {
    const now = Date.now(), perf = root.performance ? root.performance.now() : now;
    const prev = clock.mark;
    // 本机时间被拨过或休眠唤醒：作废旧样本并重置偏移
    const jumped = prev && Math.abs((now - prev[0]) - (perf - prev[1])) > 30000;
    const throttled = prev && (now - prev[0]) > 15000;
    if (jumped) { clock.samples = []; clock.offset = 0; clock.sure = false; clock.jumps++; }
    clock.mark = [now, perf];
    let raw = null;
    try { raw = root.localStorage.getItem(CLOCK_KEY); } catch (e) { raw = null; }
    if (raw === clock.raw) return;
    const first = clock.raw === null;
    clock.raw = raw;
    // 游戏每 5 秒写一次：最近一次看到它变的时刻（page.js 拿它判断游戏脚本还活着没有）
    if (raw != null) clock.changedAt = now;
    // 第一次读到、或刚经历休眠/后台长节流时读到的可能是陈旧值，不作为校准样本
    if (!first && !jumped && !throttled) sample(Math.round(+raw || 0), now, 'game');
  }
  PCC.now = () => Date.now() + clock.offset;
  PCC.clockOffset = () => clock.offset;
  PCC.gameClock = {
    watch: watchClock,
    get offset() { return clock.offset; },
    get sure() { return clock.sure; },
    get source() { return clock.source; },
    get at() { return clock.at; },
    get jumps() { return clock.jumps; },
    get changedAt() { return clock.changedAt || 0; },
    get samples() { return clock.samples.length; },
    /* 给设置页的一句话 */
    text() {
      const o = clock.offset, d = Math.abs(o) < 1000 ? '和本机一致' : (o > 0 ? '比本机快 ' : '比本机慢 ') + util.span(Math.abs(o), true);
      return '游戏时钟' + d + (clock.sure ? '（已按游戏的读数校准）' : clock.samples.length ? '（校准中）' : '（还没读到游戏的读数）');
    },
  };

  /* ---------- 固定随机数（Game.fixedRoll） ---------- */
  function hash(text) {
    const seeds = D.seeds;
    let a = 1779033703 ^ (seeds[0] << 16 | seeds[1]);
    let b = 3144134277 ^ (seeds[2] << 16 | seeds[3]);
    for (let i = 0; i < text.length; i++) {
      const ch = text.charCodeAt(i);
      a = Math.imul(a ^ ch, 2654435761);
      b = Math.imul(b ^ ch, 1597334677);
    }
    a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909);
    b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)) / 9007199254740992;
  }
  const trainerKey = (s) => {
    const t = (s && s.trainer) || {};
    return (t.since == null ? '' : t.since) + ':' + (t.id == null ? '' : t.id);
  };
  PCC.rng = {
    hash,
    hasTrainer: (s) => !!(s && s.trainer && s.trainer.id != null && s.trainer.since != null),
    roll: (s, context, index, sub) => hash(trainerKey(s) + '|' + context + '|' + index + '|' + (sub || 0)),
    /* Game.awayDice：基于 fixedRoll('away', key, 0..3) 的 SFC32 确定性随机数发生器 */
    awayDice(s, key) {
      const st = [0, 1, 2, 3].map((i) => Math.floor(PCC.rng.roll(s, 'away', key, i) * 4294967296) | 0);
      return () => {
        const t = ((st[0] + st[1]) | 0) + st[3] | 0;
        st[3] = (st[3] + 1) | 0;
        st[0] = st[1] ^ (st[1] >>> 9);
        st[1] = (st[2] + (st[2] << 3)) | 0;
        st[2] = (((st[2] << 21) | (st[2] >>> 11)) + t) | 0;
        return (t >>> 0) / 4294967296;
      };
    },
  };

  /* ---------- 图鉴 ---------- */
  const F_LEGEND = 1, F_MYTH = 2, F_BABY = 4, F_UNIQUE = 8, F_FAMILY = 16;
  const sp = (id) => D.species[id];
  const dex = PCC.dex = {
    has: (id) => !!sp(id),
    name(id) {
      const s = sp(id);
      if (s) return s[0];
      const base = sp(Math.floor(id / 100));
      return base ? base[0] : '#' + id;
    },
    types: (id) => (sp(id) ? sp(id)[1].map((i) => D.typeKeys[i]) : []),
    tier: (id) => (sp(id) ? sp(id)[2] : 0),
    bst: (id) => (sp(id) ? sp(id)[6] : 0),
    isLegend: (id) => !!sp(id) && !!(sp(id)[3] & (F_LEGEND | F_MYTH)),   // Game.isLegend
    isUnique: (id) => !!sp(id) && !!(sp(id)[3] & F_UNIQUE),
    isBaby: (id) => !!sp(id) && !!(sp(id)[3] & F_BABY),
    prevo: (id) => (sp(id) ? sp(id)[4] : 0),                              // Game.PREVO[id].from
    familyLink: (id) => !!sp(id) && !!(sp(id)[3] & F_FAMILY),             // Game.PREVO[id].family
    num: (id) => (sp(id) && sp(id)[5]) || id,                             // DEX[id].num ?? id
    no: (id) => 'No.' + String((sp(id) && sp(id)[5]) || id).padStart(3, '0'), // 显示用的图鉴号：No.025
    baseOf: (id) => (D.forms.base[id] != null ? D.forms.base[id] : id),   // FORMS.baseOf
    kids: (id) => D.kids[id] || [],                                       // Game.familyKids
    /* Game.candyFamily：沿进化链往回走到最初形态 */
    head(id) {
      if (caches.head.has(id)) return caches.head.get(id);
      let w = id, guard = 0;
      while (dex.prevo(w) && guard++ < 12) w = dex.prevo(w);
      caches.head.set(id, w);
      return w;
    },
    typeName: (key) => { const i = typeIdx(key); return i >= 0 ? D.typeNames[i] : key; },
    typeColor: (key) => { const i = typeIdx(key); return i >= 0 ? D.typeColors[i] : '#888'; },
    eff(att, def) {
      const a = typeIdx(att), d = typeIdx(def);
      return a < 0 || d < 0 ? 1 : D.chart[a][d];
    },
    isMega: (id) => !!(D.mega && arr(D.mega.ids).includes(+id)),
    gemTier(id) {
      const t = dex.tier(id);
      return t === 5 ? 4 : Math.max(0, Math.min(3, t));
    },
    /* Underground.gemKeys：一只宝可梦对应的宝石种类（属性:稀有度） */
    gemKeys(id) {
      const tier = dex.gemTier(id);
      return Array.from(new Set(dex.types(id).map((ty) => ty + ':' + tier)));
    },
    gemName(key) {
      const parts = String(key).split(':');
      return (D.gemNames[+parts[1] || 0] || '{type}').replace('{type}', dex.typeName(parts[0]));
    },
    itemName: (id) => id === 'soul' ? '灵魂' : D.items[id] || id,
  };

  /* ---------- 与某份存档绑定的世界规则 ---------- */
  const ALIAS = { kanto2: 'johto' };
  const worldCache = { state: null, world: null };
  let typeIdxData = null, typeIdxMap = null;
  function typeIdx(key) {
    if (typeIdxData !== D) {
      typeIdxData = D;
      typeIdxMap = new Map();
      for (let i = 0; i < D.typeKeys.length; i++) typeIdxMap.set(D.typeKeys[i], i);
    }
    const v = typeIdxMap.get(key);
    return v === undefined ? -1 : v;
  }

  function makeWorld(s) {
    const adv = s.adv || null;
    const travel = arr(s.travel && s.travel.to).map((k) => ALIAS[k] || k);
    const regions = D.regions;
    const regionMap = new Map(regions.map((r) => [r.key, r]));
    const byKey = (key) => regionMap.get(key);
    const link = s.link || null;
    const linkTo = link ? homeKey(link.to) : null;

    function homeKey(reg) {                                               // Game.homeKey
      if (!reg) return 'kanto';
      reg = ALIAS[reg] || reg;
      return byKey(reg) ? reg : 'kanto';
    }
    const isOpen = (r) => !!r && (r.open || travel.indexOf(r.key) >= 0);
    const unlockedCh = num(adv && adv.unlocked, 0);
    const badges = arr(adv && adv.badges);
    function regionUnlocked(key) {                                        // STORY.regionUnlocked
      const r = byKey(key);
      return !!r && r.first >= 0 && !!adv && unlockedCh >= r.first && isOpen(r);
    }
    function regionDone(key) {                                            // Game.regionDone
      const r = byKey(key);
      if (!r || r.doneAfter < 0) return false;
      return unlockedCh > r.doneAfter || (!!r.badge && badges.indexOf(r.badge) >= 0) ||
        (!!r.leader && !!(adv && adv.paidLeaders && adv.paidLeaders[r.leader]));
    }
    function reached(id) {                                                // Game.reached
      const w = dex.num(dex.baseOf(id));
      return regions.some((r) => isOpen(r) && r.dex && w >= r.dex[0] && w <= r.dex[1]);
    }
    function homeHere() {                                                 // Game.homeHere
      const ch = num(adv && adv.chapter, 0);
      const r = regions[D.chapters[ch]];
      return homeKey(r && r.key);
    }
    const groupOf = (reg) => (link ? (homeKey(reg) === linkTo ? 'to' : 'from') : 'all');   // Game.groupOf
    let _owned = null, _trading = null;
    const _famPools = new Map();
    const _dexDone = new Map();
    // v0.6.231 的 dexAny 将非超级形态的登记计入基础种。
    let registered;
    function registeredIds() {
      if (!registered) {
        registered = new Set();
        for (const [key, entry] of Object.entries(s.dex || {})) if (entry) {
          const id = +key;
          registered.add(id);
          if (!dex.isMega(id)) registered.add(dex.baseOf(id));
        }
      }
      return registered;
    }
    const laysSet = new Set(Object.values(D.pension.lays || {}).map(Number));
    function ownedMons() {                                                // Game.ownedMons
      if (_owned) return _owned;
      return (_owned = arr(s.mons)
        .concat(arr(s.pension && s.pension.mons).map((x) => x && x.mon))
        .concat(arr(s.under && s.under.slots).reduce((all, slot) => all.concat(arr(slot && slot.mons)), []))
        .filter((m) => m && !m.lent));
    }
    function tradingMons() {                                              // Game.tradingMons
      if (_trading) return _trading;
      return (_trading = [s.tradeOut && s.tradeOut.mon, s.tradeIn && s.tradeIn.mon].concat(arr(s.worldOuts).concat(arr(s.mktOut)).map((x) => x && x.mon)).filter(Boolean));
    }
    function famPool(reg, shiny) {                                        // Game.famPool
      const g = groupOf(reg || homeHere());
      const k = g + ':' + (shiny ? 1 : 0);
      let hit = _famPools.get(k);
      if (hit) return hit;
      hit = ownedMons().concat(tradingMons()).filter((m) => groupOf(m.reg) === g && !m.shiny === !shiny);
      _famPools.set(k, hit);
      return hit;
    }
    const keepOn = (id) => dex.head(id) === D.ditto || !!(s.keepDup && s.keepDup[dex.head(id)]); // Game.keepOn

    /* Game.unplaced：一个进化家族在收藏里超出了几个位置（重复判定的核心）。
     * 游戏 v0.5.142 起的规则：家族里每个种类一个位置；strict 为 false 时最初形态再多一个
     * （异色，或开了「+1 最初形态」选项的家族）。多出来的个体可以占用自己进化型的空位。 */
    function unplaced(id, list, strict) {
      const head = dex.head(id), count = {};
      for (const m of list) if (dex.head(m.id) === head) count[m.id] = (count[m.id] || 0) + 1;
      let anchor = head;
      while (!reached(anchor) && dex.kids(anchor).length === 1) anchor = dex.kids(anchor)[0];
      let missing = 0;
      const walk = (x) => {
        const free = dex.kids(x).reduce((n, k) => n + walk(k), 0) + (reached(x) || count[x] ? 1 : 0) + (x === anchor && !strict ? 1 : 0) - (count[x] || 0);
        if (free < 0) missing -= free;
        return Math.max(0, free);
      };
      walk(head);
      if (!strict && !reached(anchor) && !count[anchor]) missing = Math.max(0, missing - 1);
      return missing;
    }
    function fitsFamily(m, home) {                                        // Game.fitsFamily
      const pool = famPool(home || m.reg, m.shiny);
      const plus = pool.concat([m]);
      return m.shiny || keepOn(m.id)
        ? unplaced(m.id, plus) === unplaced(m.id, pool)
        : unplaced(m.id, plus, true) === unplaced(m.id, pool, true);
    }
    const laysOnly = (id) => laysSet.has(+id);
    /* Game.isDup：新到手的这只会不会被当成重复、直接换成经验 */
    function isDup(m, home) {
      return (laysOnly(m.id) || (!dex.isLegend(m.id) && !fitsFamily(m, home))) &&
        famPool(home || m.reg || homeHere(), m.shiny).some((x) => x.id === m.id);
    }
    function dexComplete(reg) {                                           // Game.shinyDone
      const hk = homeKey(reg);
      if (_dexDone.has(hk)) return _dexDone.get(hk);
      const r = byKey(hk);
      let ok = false;
      if (r && r.dex) {
        const got = registeredIds();
        ok = true;
        for (let id = r.dex[0]; id <= r.dex[1]; id++) if (sp(id) && !got.has(id)) { ok = false; break; }
      }
      _dexDone.set(hk, ok);
      return ok;
    }
    const shinyRate = (reg) => Math.min(1, D.shinyRate * (dexComplete(reg) ? 2 : 1));    // Game.shinyRate
    /* Game.famHead：蛋的种类 = 进化链里已经开放地区的最初形态 */
    function famHead(id) {
      let w = dex.baseOf(id), guard = 0;
      while (dex.prevo(w) && reached(dex.prevo(w)) && guard++ < 12) w = dex.prevo(w);
      return w;
    }
    const regionOfDex = (id) => {                                         // Game.regionOfDex
      const n = dex.num(id);
      const r = regions.find((x) => x.dex && n >= x.dex[0] && n <= x.dex[1]);
      return r ? r.key : undefined;
    };

    return { s, regions, byKey, homeKey, isOpen, regionUnlocked, regionDone, reached, homeHere, groupOf, ownedMons, tradingMons,
      famPool, keepOn, unplaced, fitsFamily, isDup, registeredIds, dexComplete, shinyRate, famHead, regionOfDex };
  }
  /* 同一份存档对象只建一次。 */
  PCC.world = function (s) {
    if (worldCache.state === s && worldCache.world && worldCache.data === D) return worldCache.world;
    worldCache.state = s;
    worldCache.data = D;
    worldCache.world = makeWorld(s);
    return worldCache.world;
  };

  /* 巴黎时区的日期（地下通道按这个日期重置每日次数；Underground.dayKey） */
  let parisFmt = null;
  let parisEndCache = { key: '', lo: 0, hi: 0 };
  PCC.parisDay = function (at) {
    try {
      parisFmt = parisFmt || new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
      const p = {};
      for (const x of parisFmt.formatToParts(at)) p[x.type] = x.value;
      return p.year + '-' + p.month + '-' + p.day;
    } catch (e) { return ''; }
  };
  /* 下一次每日重置的时刻（按天缓存，省去每秒 28 次 Intl 二分） */
  PCC.parisDayEnds = function (at) {
    if (parisEndCache.hi && at >= parisEndCache.lo && at < parisEndCache.hi) return parisEndCache.hi;
    const key = PCC.parisDay(at);
    if (!key) return null;
    if (parisEndCache.key === key && parisEndCache.hi > at) return parisEndCache.hi;
    let lo = at, hi = at + 26 * 3600000;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (PCC.parisDay(mid) === key) lo = mid; else hi = mid;
    }
    parisEndCache = { key, lo: at, hi };
    return hi;
  };

  /* ---------- 图鉴、徽章的数：和游戏里各处显示的一样（tools/verify.js 核对） ---------- */
  /* 图鉴的数字，和游戏图鉴页一样算：各地区图鉴范围里的种类（不算形态），登记过、而且现在手里有一只
   * （电脑、队伍、培育屋、探险中、交换中都算；阿尔宙斯的各个属性算阿尔宙斯）。登记过、后来放生或换走了的不算 —— 游戏里那一格是灰的。 */
  function dexCount(s) {
    const W = PCC.world(s), D = PCC.data, dx = s.dex || {};
    const caught = new Set();
    for (const mon of W.ownedMons().concat(W.tradingMons())) {
      const id = +mon.id;
      if (dex.isMega(id)) continue;
      const base = dex.baseOf(id);
      if ((dx[id] || (base === 493 && dx[base])) && D.species[base] &&
          D.regions.some(r => r.dex && base >= r.dex[0] && base <= r.dex[1])) caught.add(base);
    }
    return caught.size;
  }
  PCC.dexCount = dexCount;
  /* 游戏左边栏、训练家卡片上的图鉴数：登记过的种类（放生了也算）里图鉴号不超过 max 的有几个，
   * max = 关都 151 和已经走到的地区里最大的图鉴号（游戏 TrainerCard 里的 je(adv.unlocked)）。 */
  function dexSeen(s) {
    const D = PCC.data, unlocked = (s.adv && s.adv.unlocked) || 0;
    const max = Math.max(151, ...D.regions.filter((r) => r.dex && (r.key === 'kanto' || unlocked >= r.first)).map((r) => r.dex[1]));
    return { n: [...PCC.world(s).registeredIds()].filter(id => id > 0 && id <= max && D.species[id]).length, max };
  }
  PCC.dexSeen = dexSeen;
  /* 训练家卡片上的徽章：只数各地区道馆徽章（STORY.BADGE_IMG*），联盟冠军之类的记号不算；
   * 分母是走到了的地区（或者已经拿到其中一枚）的道馆数。 */
  function badgeCount(s) {
    const D = PCC.data, got = arr(s.adv && s.adv.badges), unlocked = (s.adv && s.adv.unlocked) || 0;
    const sets = (D.badgeSets || []).filter(([key, names]) => {
      const r = D.regions.find((x) => x.key === key);
      return key === 'kanto' || (r && unlocked >= r.first) || names.some((n) => got.indexOf(n) >= 0);
    });
    if (!sets.length) return { n: got.length, max: 0 };
    const names = sets.reduce((a, x) => a.concat(x[1]), []);
    return { n: names.filter((n) => got.indexOf(n) >= 0).length, max: names.length };
  }
  PCC.badgeCount = badgeCount;

  /* 游戏里此刻的时段：'morning' / 'day' / 'night'（游戏 DAYTIME.index）。
   * 按游戏时钟的钟点分段（早晨 8 点、白天 10 点、夜晚 20 点）；正在走、还没通过的「白天章节」一直算白天。 */
  const PHASES = [['morning', 8], ['day', 10], ['night', 20]];
  function dayPhase(s, now) {
    const T = PCC.data.daytime || {}, P = T.phases && T.phases.length === 3 ? T.phases : PHASES;
    const adv = (s && s.adv) || {}, ch = adv.chapter || 0;
    if (s && (T.dayChapters || [0]).indexOf(ch) >= 0 && !((adv.unlocked || 0) > ch)) return P[1][0];
    const h = new Date(now == null ? PCC.now() : now).getHours();
    return h >= P[2][1] || h < P[0][1] ? P[2][0] : h >= P[1][1] ? P[1][0] : P[0][0];
  }
  PCC.dayPhase = dayPhase;
})(typeof globalThis !== 'undefined' ? globalThis : this);
