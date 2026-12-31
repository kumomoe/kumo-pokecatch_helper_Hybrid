/* PokeCatch小助手 —— 离线引擎核心。
 *
 * 把游戏自己的 bundle 放进一个与真实页面完全隔离的环境里运行（DOM、存储、网络全部是空壳），
 * 这样就能用游戏的真实代码做两件事：
 *   1. extract()：读出预测要用的规则与图鉴数据（游戏更新后自动重新同步，不靠手工维护的表）；
 *   2. createEngine()：用真实战斗引擎模拟地下通道探险、按游戏「一键优化」的算法选队。
 *
 * 这里跑的是一份独立副本：读不到、也改不了正在玩的那个游戏页面，更不会联网。
 * 同一个文件在两处使用：扩展的沙盒页（sandbox/engine.html）和 tools/ 下的 Node 脚本。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else { root.PCCEngine = factory(); root.PCCEngineFactory = factory; }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const NULL_PROPS = new Set(['nextSibling', 'previousSibling', 'parentNode', 'parentElement', 'firstChild', 'lastChild',
    'firstElementChild', 'lastElementChild', 'nextElementSibling', 'previousElementSibling', 'offsetParent']);
  const NULL_CALLS = new Set(['nextNode', 'previousNode', 'closest']);

  /* 万能空壳：任何属性都能读、任何方法都能调，遍历类的调用返回 null 以免死循环。 */
  function makeStub() {
    const nil = () => null;
    const stub = new Proxy(function () {}, {
      get(t, k) {
        if (k === Symbol.toPrimitive) return () => '';
        if (k === 'then' || k === 'catch' || k === 'finally') return undefined;
        if (k === Symbol.iterator) return function* () {};
        if (k === 'length' || k === 'size') return 0;
        if (k === 'hidden') return true;
        if (k === 'matches') return false;
        if (k === 'toString' || k === 'valueOf') return () => '';
        // 标题画面用 template.content.firstElementChild 构造卡片。在副本中只返回空元素。
        if (k === 'querySelector') return () => new Proxy(stub, {
          get(el, prop) { return prop === 'parentNode' ? stub : el[prop]; }
        });
        if (k === 'createElement') return (name) => name === 'template' ? { content: { firstElementChild: stub } } : stub;
        if (NULL_PROPS.has(k)) return null;
        if (NULL_CALLS.has(k)) return nil;
        return stub;
      },
      apply() { return stub; },
      construct() { return stub; },
      set() { return true; },
      has() { return true; },
      deleteProperty() { return true; },
    });
    return stub;
  }

  const BUILTINS = ['Object', 'Function', 'Array', 'Number', 'Boolean', 'String', 'Symbol', 'Date', 'Promise', 'RegExp', 'Error',
    'TypeError', 'RangeError', 'SyntaxError', 'EvalError', 'ReferenceError', 'URIError', 'JSON', 'Math', 'Intl', 'ArrayBuffer',
    'Uint8Array', 'Uint8ClampedArray', 'Int8Array', 'Uint16Array', 'Int16Array', 'Uint32Array', 'Int32Array', 'Float32Array',
    'Float64Array', 'BigInt', 'DataView', 'Map', 'Set', 'WeakMap', 'WeakSet', 'WeakRef', 'Proxy', 'Reflect', 'parseInt',
    'parseFloat', 'isNaN', 'isFinite', 'encodeURIComponent', 'decodeURIComponent', 'encodeURI', 'decodeURI', 'escape',
    'unescape', 'URL', 'URLSearchParams', 'TextEncoder', 'TextDecoder', 'AbortController', 'AbortSignal', 'Blob',
    'MessageChannel', 'EventTarget', 'structuredClone', 'atob', 'btoa', 'crypto', 'Infinity', 'NaN'];

  function makeEnv(real, lang) {
    const stub = makeStub();
    const store = new Map();
    const state = { timers: false };
    const noop = () => 0;
    const ctor = function () { return stub; };
    const localStorage = {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => { store.set(k, String(v)); },
      removeItem: (k) => { store.delete(k); },
      clear: () => store.clear(),
      key: (i) => [...store.keys()][i] ?? null,
      get length() { return store.size; },
    };
    const g = {};
    for (const k of BUILTINS) if (real[k] !== undefined) g[k] = real[k];
    // 沙盒页的计算线程不算安全环境，浏览器不给 crypto.randomUUID，游戏副本会启动到一半中断，后面的模块（如好友助战）都没有
    if (g.crypto && typeof g.crypto.randomUUID !== 'function') {
      const native = g.crypto;
      g.crypto = {
        subtle: native.subtle,
        getRandomValues: (list) => native.getRandomValues(list),
        randomUUID: () => {
          const b = native.getRandomValues(new Uint8Array(16));
          b[6] = (b[6] & 15) | 64;
          b[8] = (b[8] & 63) | 128;
          const hex = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
          return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
        },
      };
    }
    // 副本自己的 Math：random 问一个可以临时换掉的来源（对战重放用带种子的随机数）。
    // 游戏启动时会 Object.freeze(Math)，冻住的是这一份，页面上真正的 Math 不受影响。
    const rng = { fn: null };
    g.Math = Object.create(real.Math, { random: { value: () => (rng.fn ? rng.fn() : real.Math.random()) } });
    Object.assign(g, {
      console: { log: noop, info: noop, debug: noop, warn: noop, error: noop, table: noop, group: noop, groupEnd: noop, trace: noop },
      document: stub, localStorage, sessionStorage: localStorage,
      navigator: { language: 'zh-CN', languages: ['zh-CN'], userAgent: 'PCCEngine', onLine: false, maxTouchPoints: 0, clipboard: stub },
      location: { origin: 'https://pokecatch-online.app', href: 'https://pokecatch-online.app/', protocol: 'https:',
        host: 'pokecatch-online.app', hostname: 'pokecatch-online.app', pathname: '/', hash: '', search: '',
        reload: noop, replace: noop, assign: noop },
      history: stub, screen: { width: 1280, height: 800, orientation: stub }, innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
      // 只在模拟期间放行 0 延时的定时器（引擎靠它在长模拟里分段），而且改用微任务：
      // 隐藏的 iframe 里真实定时器会被浏览器降到每秒一次，模拟会慢上百倍。其余定时器一律不执行。
      setTimeout: (fn, ms, ...a) => { if (state.timers && !(ms > 0)) Promise.resolve().then(() => { try { fn(...a); } catch (e) { /* 空壳界面里的错误无关紧要 */ } }); return 0; },
      clearTimeout: noop, setInterval: noop, clearInterval: noop, requestAnimationFrame: noop, cancelAnimationFrame: noop,
      requestIdleCallback: noop, cancelIdleCallback: noop,
      queueMicrotask: (fn) => Promise.resolve().then(fn),
      performance: { now: () => real.performance.now(), mark: noop, measure: noop, getEntriesByType: () => [] },
      matchMedia: () => ({ matches: false, media: '', addEventListener: noop, removeEventListener: noop, addListener: noop, removeListener: noop }),
      addEventListener: noop, removeEventListener: noop, dispatchEvent: noop, postMessage: noop,
      fetch: () => new Promise(() => {}), XMLHttpRequest: ctor, WebSocket: ctor, EventSource: ctor, BroadcastChannel: ctor,
      Worker: undefined, SharedWorker: undefined, indexedDB: undefined, caches: undefined, Notification: undefined,
      visualViewport: undefined, alert: noop, confirm: () => false, prompt: () => null, open: noop, close: noop, focus: noop,
      blur: noop, scrollTo: noop, scroll: noop, scrollBy: noop, print: noop, getComputedStyle: () => stub, getSelection: () => stub,
      Image: ctor, Audio: ctor, AudioContext: undefined, webkitAudioContext: undefined, OffscreenCanvas: undefined, Path2D: ctor,
      ResizeObserver: ctor, MutationObserver: ctor, IntersectionObserver: ctor, PerformanceObserver: ctor, FileReader: ctor,
      DOMParser: ctor, XMLSerializer: ctor, FontFace: ctor,
      Node: function Node() {}, Element: function Element() {}, HTMLElement: function HTMLElement() {},
      HTMLImageElement: function HTMLImageElement() {}, HTMLCanvasElement: function HTMLCanvasElement() {},
      SVGElement: function SVGElement() {}, Event: function Event() {}, CustomEvent: function CustomEvent() {},
      KeyboardEvent: function KeyboardEvent() {}, PointerEvent: function PointerEvent() {}, File: function File() {},
      NodeFilter: { SHOW_TEXT: 4, SHOW_ELEMENT: 1 }, CSS: { escape: (s) => String(s), supports: () => false },
      supabase: stub, onbeforeunload: null, isSecureContext: true,
      LANG_PICK: { pref: lang, lang, LANGS: ['fr', 'en', 'es', 'de', 'zh-Hans', 'zh-Hant', 'ko', 'ja'] },
      LANG_FILES: {}, ADMIN_FILES: [], I18N_DATA: {}, CDN: 'https://pokecatch-online.app/', BUILD: 'sandbox',
      ONLINE: 0, SPREAD: 0, LEAVE: 0, SW_REG: undefined, BOOT_FAIL: noop, GAME_INTRO: '',
      Theme: { PREFS: ['dark', 'light', 'auto'], pref: 'dark', resolved: () => 'dark', set: noop },
    });
    g.window = g.self = g.top = g.parent = g.frames = g.globalThis = g;
    return { g, store, state, stub, setRandom: (fn) => { rng.fn = fn || null; } };
  }

  function run(env, code, extra) {
    const names = Object.keys(env.g);
    const fn = new Function(...names, '__pccEnv', code); // eslint-disable-line no-new-func
    return fn(...names.map((k) => env.g[k]), extra);
  }

  /* 启动一份游戏副本。src：游戏 bundle 的文本；langSrc：语言包文本（可空）。 */
  function boot(src, langSrc, opts) {
    opts = opts || {};
    const real = opts.real || (typeof globalThis !== 'undefined' ? globalThis : self);
    const lang = opts.lang || 'zh-Hans';
    const env = makeEnv(real, lang);
    const slot = { ns: null };
    // 双重挂钩拿到模块表（不依赖模块表的第一个属性名或混淆变量名，游戏新增按字母靠前的模块如 Advent 也不会失效）：
    // 1) 主挂钩：拦截 __seal，直接用 this 捕获模块表并跳过封存（算未开放区域时需临时放开时段限制）；
    // 2) 提前捕获备份：从 get Adventure(){ / get Game(){ 往前找模块表变量名，在 =globalThis 处提前写入，防止初始化中途抛错导致 __seal 未执行。
    let code = src;
    // 露出直接推演要用的内部函数（ug-swift.js）
    if (typeof SpiderSwift !== 'undefined') code = SpiderSwift.expose(code, '__pccEnv');
    let sealedHook = 0;
    code = code.replace(/__seal\s*:\s*function\s*\(\s*\)\s*\{/, () => { sealedHook++; return '__seal:function(){__pccEnv.ns=this;return;'; });
    if (!sealedHook && typeof SpiderSwift !== 'undefined') {
      const opened = SpiderSwift.openTable(code, '__pccEnv');
      if (opened !== code) { code = opened; sealedHook++; }
    }
    let earlyHook = 0;
    const anchor = code.indexOf('get Adventure(){') >= 0 ? code.indexOf('get Adventure(){') : code.indexOf('get Game(){');
    if (anchor >= 0) {
      const head = code.slice(Math.max(0, anchor - 16384), anchor);
      let nsName = null, m;
      const re = /([A-Za-z_$][\w$]*)=\{get [A-Za-z_$][\w$]*\(\)\{/g;
      while ((m = re.exec(head))) nsName = m[1];
      if (nsName) {
        const tail = code.slice(anchor, anchor + 32768);
        const gt = /,([A-Za-z_$][\w$]*)=globalThis,/.exec(tail);
        if (gt) {
          const pos = anchor + gt.index;
          code = code.slice(0, pos) + ',' + gt[1] + '=(__pccEnv.ns=' + nsName + ',globalThis),' + code.slice(pos + gt[0].length);
          earlyHook = 1;
        }
      }
    }
    if (!sealedHook && !earlyHook) throw new Error('这个版本的游戏结构变了：找不到模块表入口');
    if (langSrc) { try { run(env, langSrc, slot); } catch (e) { /* 没有语言包时退回法语原文 */ } }
    let error = null;
    try { run(env, code, slot); } catch (e) { error = e; }
    const ns = slot.ns;
    if (!ns || !ns.Game || !ns.Underground || !ns.Adventure || !ns.CONFIG || !ns.STORY) {
      throw new Error('游戏副本没能启动' + (error ? '：' + (error.message || error) : ''));
    }
    return { ns, env, error, src, inner: slot.inner };
  }

  /* 与游戏相同的固定随机数（存档里的训练师标识 + 场景 + 序号 → [0,1)）。 */
  function hash(text, seeds) {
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

  const DEFAULT_SEEDS = [24348, 41597, 15337, 49222];

  /* 从 bundle 里找出随机数种子，并用游戏自己的 fixedRoll 核对；核对不过说明算法变了。 */
  function findSeeds(ns, src) {
    const G = ns.Game;
    const trainer = { since: 1700000000123, id: '04217', name: 'T', sprite: 'red', tag: '0001' };
    const probes = [['egg', 7, 0], ['egg', 7, 1], ['geode2', 3, 9], ['fossil:lz9x1ab', 55, 1]];
    let realRolls = null;
    try {
      const st = G.freshState();
      st.trainer = trainer;
      realRolls = G.sandbox(st, () => probes.map((p) => G.fixedRoll(p[0], p[1], p[2])));
    } catch (e) { return { seeds: DEFAULT_SEEDS, ok: false }; }
    const key = (p) => trainer.since + ':' + trainer.id + '|' + p[0] + '|' + p[1] + '|' + p[2];
    const fits = (seeds) => probes.every((p, i) => hash(key(p), seeds) === realRolls[i]);
    const cands = [DEFAULT_SEEDS];
    const m = /\[(\d{1,6}),(\d{1,6}),(\d{1,6}),(\d{1,6})\];function [\w$]+\([\w$]+\)\{let [\w$]+=1779033703/.exec(src || '');
    if (m) cands.unshift([+m[1], +m[2], +m[3], +m[4]]);
    for (const seeds of cands) if (fits(seeds)) return { seeds, ok: true };
    return { seeds: cands[0], ok: false };
  }

  /* 异色是否只有最初形态能交换。游戏在 v0.5.141 加了这条限制、v0.5.142 又撤回，
   * 并说之后还会调整，所以不看版本号，直接拿一只进化后的异色问游戏的 tradeBlock。 */
  function probeTradeBaseOnly(ns) {
    const G = ns.Game;
    try {
      const quest = (ns.CONFIG.ONLINE_TRADE && ns.CONFIG.ONLINE_TRADE.QUEST) || [];
      const evolved = ns.POKEDEX.find((m) => m.id <= 649 && !m.legendary && !m.mythical && !m.unique && !quest.includes(m.id) && !G.shinyTradeBase(m.id));
      if (!evolved) return false;
      const mk = (id, shiny) => ({ uid: 'pcc-probe-' + id, id, level: 50, xp: 0, caughtAt: 1, shiny, reg: 'kanto' });
      const target = mk(evolved.id, true), team = [mk(16, false), mk(19, false)];
      const st = G.freshState();
      st.mons = [target].concat(team);
      st.team = team.map((m) => m.uid);
      return G.sandbox(st, () => {
        const asShiny = !!G.tradeBlock(target);
        target.shiny = false;
        return asShiny && !G.tradeBlock(target);
      });
    } catch (e) { return false; }
  }

  /* 读出预测所需的全部规则与数据。必须在载入玩家存档之前调用（地区的开放状态此时还是出厂值）。 */
  function extract(booted, info) {
    const ns = booted.ns, G = ns.Game, C = ns.CONFIG, S = ns.STORY, F = ns.FORMS, P = C.PENSION, U = C.UNDERGROUND;
    const t = typeof ns._t === 'function' ? ns._t : (x) => x;
    const typeKeys = Object.keys(ns.TYPES);
    const sum = (o) => Object.values(o || {}).reduce((s, n) => s + n, 0);

    const species = {};
    const kids = {};
    for (const m of ns.POKEDEX) {
      const prev = G.PREVO[m.id];
      const flags = (m.legendary ? 1 : 0) | (m.mythical ? 2 : 0) | (m.baby ? 4 : 0) | (m.unique ? 8 : 0) | (prev && prev.family ? 16 : 0);
      species[m.id] = [m.name, m.types.map((x) => typeKeys.indexOf(x)), G.tierIndex(m.id), flags, prev ? prev.from : 0, m.num || 0, sum(m.stats)];
      const k = G.familyKids(m.id);
      if (k.length) kids[m.id] = k;
    }

    const forms = { base: {}, female: {}, single: [], egg: {}, plate: {}, weather: [] };
    for (const f of F.LIST) {
      forms.base[f.id] = f.base;
      if(f.female)forms.female[f.base]=f.id;
      if (f.single && !forms.single.includes(f.base)) forms.single.push(f.base);
      if (f.egg != null) forms.egg[f.id] = f.egg;
      if (f.plate) forms.plate[f.plate] = f.id;
      if (f.weather && !forms.weather.includes(f.base)) forms.weather.push(f.base);
    }

    const lastChapter = S.CHAPTERS.length - 1;
    const regions = S.REGIONS.filter((r) => r.key).map((r) => {
      const all = S.chaptersOf(r.key);
      const league = all.filter((i) => S.CHAPTERS[i].league);
      const list = league.length ? league : all;
      const top = list.length ? Math.max(...list) : -1;
      const champ = list.length ? S.CHAPTERS[list[list.length - 1]].steps.find((s) => s.kind === 'gym' && s.champion) : null;
      const gyms = top === lastChapter ? S.CHAPTERS[top].steps.filter((s) => s.kind === 'gym') : [];
      const lastGym = gyms[gyms.length - 1];
      return {
        key: r.key, name: t(r.name), dex: r.dex || null, open: !!r.open, follows: !!r.follows,
        first: S.firstChapterOf(r.key), doneAfter: top, badge: champ ? champ.badge : null,
        leader: lastGym && lastGym.leader ? top + ':' + lastGym.leader : null,
      };
    });
    const regionKeys = regions.map((r) => r.key);
    const chapters = S.CHAPTERS.map((c, i) => regionKeys.indexOf((S.regionOf(i) || {}).key));
    const eggPlaces = {};
    S.CHAPTERS.forEach((c, i) => {
      for (const s of c.steps) {
        if (s.name && (s.kind === 'egg' || Object.keys(s.loot || {}).some((k) => k.startsWith('egg:'))) && !(s.name in eggPlaces)) {
          eggPlaces[s.name] = (S.regionOf(i) || {}).key || null;
        }
      }
    });

    const questKeys = {};
    for (const h of Object.values(ns.HABITATS || {})) {
      for (const [k, v] of Object.entries(h || {})) {
        if (k.startsWith('quest:')) for (const id of Object.keys(v || {})) questKeys[id] = k.slice(6);
      }
    }

    const loot = U.LOOT;
    const seeds = findSeeds(ns, booted.src);
    // 形态和宝石档分开。普通超级形态仍按自身稀有度升阶。
    const megaIds = (ns.KALOS && ns.KALOS.megas || F.LIST.filter(f => f.mega)).map(f => f.id);
    const mega = {
      ids: megaIds,
      open: !!(ns.Mega && ns.Mega.open()),
      supreme: megaIds.filter(id => typeof G.isSupreme === 'function' ? G.isSupreme(id) : G.tierIndex(id) === 5),
      stones: ((ns.Mega && ns.Mega.GEMS) || []).map(g => [g.key, g.mega, forms.base[g.mega], g.region || 'kalos']),
    };
    const data = {
      v: 10, mega,
      giftEggIds:Array.from(new Set(S.CHAPTERS.flatMap(ch=>ch.steps).flatMap(x=>x.kind==='egg'?[].concat(x.id):Object.keys(x.loot||{}).filter(k=>k.startsWith('egg:')).map(k=>parseInt(k.slice(4),10))))),
      solo: C.SOLO===true, build: Object.assign({ bundle: '', version: String(C.VERSION || '?') }, info || {}),
      seeds: seeds.seeds, seedsOk: seeds.ok,
      saveKey: C.SAVE_KEY, shinyRate: C.SHINY_RATE, maxLevel: C.MAX_LEVEL, ditto: G.DITTO,
      questKeys,
      pension: {
        lays: P.LAYS || {}, berries: Object.fromEntries(Object.entries(P.BERRIES).map(([k, v]) => [k, v.minutes])),
        slots: P.SLOTS, incubator: P.INCUBATOR, eggMin: P.EGG_MIN, hatchMin: P.HATCH_MIN, eggLevel: P.EGG_LEVEL,
        shinyRate: P.SHINY_RATE, parentRate: P.SHINY_PARENT_RATE, parentRateOld: P.SHINY_PARENT_RATE_OLD,
        shinyBerry: P.SHINY_BERRY, berryMult: P.SHINY_BERRY_MULT, berryMax: P.SHINY_BERRY_MAX || 1,
        noEgg: P.NO_EGG || [], questEgg: P.QUEST_EGG || [],
        noEggForms:P.NO_EGG_FORMS||[], spiky:P.SPIKY_PICHU||null, nurse:ns.Mega?.NURSE||0, nurseQuota:ns.Mega?.NURSE_EGGS||0,
      },
      under: {
        stoneKeys: U.MEGA_STONES?.KEYS || [], stoneRate: U.MEGA_STONES?.RATE ?? 0, shinyStone: ns.Mega?.SHINY_FIRST ?? 0,
        bossRegion: C.WORLDBOSS?.UNLOCK || null, lootMult: U.LOOT_MULT || 1, foeRanks: U.FOE_RANKS || null, extraFights: U.EXTRA_FIGHTS || null,
        deep2From: U.DEEP2_FROM || null, deep2Over: U.DEEP2_OVER ?? U.DEEP_OVER ?? U.OVER,
        evolutionTargets: Object.fromEntries(Object.entries(ns.EVOLUTIONS || {}).filter(([, list]) => Array.isArray(list) && list.length)
          .map(([id, list]) => [id, [...new Set(list.map(e => e.to))]])),
        team: U.TEAM, perDay: U.PER_DAY, perBought: U.PER_BOUGHT, slots: U.SLOTS, slotBuy: U.SLOT_BUY, lv0: U.LV0, step: U.STEP,
        over: U.OVER, deepFrom: U.DEEP_FROM || 0, deepOver: U.DEEP_OVER != null ? U.DEEP_OVER : U.OVER, floors: U.FLOORS, camp: U.CAMP, guardEvery: U.GUARD_EVERY, guardMult: U.GUARD_MULT, guardPool: U.GUARD_POOL, stepMs: U.STEP_MS,
        floorExtra: U.FLOOR_EXTRA, wallMs: U.WALL_MS, wallFrom: U.WALL_FROM || {}, wallDeep: U.WALL_DEEP || null, wallSlow: U.WALL_SLOW, starts: U.START_FLOORS || [], startBonus: U.START_BONUS || {}, openBadge: U.OPEN_BADGE,
        place: U.PLACE, themes: U.THEMES.map((x) => ({ key: x.key, name: t(x.name), types: x.types })),
        geodeUp: U.GEODE_UP, gemPrice: U.GEM_PRICE || [100, 170, 340, 1000], gemFuse: U.GEM_FUSE, gemFuseTop: U.GEM_FUSE_TOP, rankMax: U.RANK_MAX, rankStat: U.RANK_STAT,
        milestones: (U.MILESTONES || []).map((m) => ({ floor: m.floor, geode: m.geode == null ? null : m.geode })),
        bands: loot.BANDS, plates: Object.keys(loot.PLATES), fossils: loot.FOSSILS, fossilAfter: loot.FOSSIL_AFTER || [],
        loot: {
          money: loot.MONEY || [], fight: loot.FIGHT || [], shards: loot.SHARDS || [], guardShards: loot.GUARD_SHARDS || [],
          guardMult: loot.GUARD_MULT || 3, wallRolls: loot.WALL_ROLLS || 2, guardRolls: loot.GUARD_ROLLS || 2, plateTheme: loot.PLATE_THEME || 4,
          items: (loot.ITEMS || []).map((x) => ({ id: x.id, kind: x.kind, guard: !!x.guard, tier: x.tier == null ? null : x.tier, of: x.of || null, w: x.w, ...(x.g ? { g: x.g } : {}) })),
          itemRegs: (() => {
            const out = {}, evos = Object.values(ns.EVOLUTIONS || {}).reduce((a, l) => a.concat(l || []), []);
            const ids = new Set();
            (loot.ITEMS || []).forEach((x) => { if (x.kind === 'item') (x.of || [x.id]).forEach((id) => ids.add(id)); });
            ids.forEach((id) => {
              if (id.endsWith('-stone') && !/^(fire|water|thunder|leaf|moon)-/.test(id)) {
                out[id] = [id === 'sun-stone' ? 'johto' : 'sinnoh'];
              } else {
                const regs = Array.from(new Set(evos.filter((e) => e.item === id).map((e) => G.regionOfDex(e.to)).filter(Boolean)));
                if (regs.length) out[id] = regs;
              }
            });
            return out;
          })(),
        },
      },
      trade: {
        days: C.ONLINE_TRADE.DAYS, quest: C.ONLINE_TRADE.QUEST || [], noShiny: C.ONLINE_TRADE.NO_SHINY || [],
        questShiny: !!C.ONLINE_TRADE.QUEST_SHINY, baseOnly: probeTradeBaseOnly(ns), adventPlace: (ns.Advent && ns.Advent.PLACE) || '',
      },
      advent: C.ADVENT ? {
        on: !!C.ADVENT.ON, from: C.ADVENT.FROM || '', to: C.ADVENT.TO || '', days: C.ADVENT.DAYS || 24,
      } : null,
      teamApart: C.TEAM_APART || [],
      typeKeys,
      typeNames: typeKeys.map((k) => ns.TYPES[k].fr),
      typeColors: typeKeys.map((k) => ns.TYPES[k].color),
      chart: typeKeys.map((a) => typeKeys.map((d) => (ns.TYPE_CHART[a] && ns.TYPE_CHART[a][d] != null ? ns.TYPE_CHART[a][d] : 1))),
      tierNames: C.TIERS.map((x) => t(x.label)),
      geodeNames: loot.GEODES.map((x) => t(x)),
      gemNames: [0, 1, 2, 3, 4].map((i) => ns.Underground.gemName('{type}:' + i)),
      plateNames: Object.fromEntries(Object.entries(loot.PLATES).map(([k, v]) => [k, t(v)])),
      items: Object.assign({}, ns.ITEM_NAMES),
      regions, chapters, eggPlaces, species, kids, forms,
      // 章节名、各地区的联盟章节、增益树果：首页和「自动化」不启动引擎也要用
      chapterNames: S.CHAPTERS.map((c) => t(c.name)),
      ends73:S.CHAPTERS.map(ch=>ch.league?[]:Array.from(new Set(ch.steps.filter(v=>v.kind==='route'&&v.wild>0&&v.name).map(v=>v.name))).map(k=>[k,t(k)])),
      leagues: Object.fromEntries(regionKeys.map((k) => [k, S.chaptersOf(k).filter((i) => S.CHAPTERS[i].league)])),
      buffs: {
        min: C.BUFF_MIN, stack: C.BUFF_STACK,
        berries: Object.fromEntries(Object.entries(C.BUFF_BERRIES || {}).map(([k, v]) => [k, { family: v.family, mult: v.mult, rank: v.rank || 0 }])),
      },
      // 昼夜（游戏 DAYTIME）：各时段从几点开始；标了 day 的章节在还没通过之前一直是白天。面板的「自动」主题跟着它
      daytime: {
        phases: (ns.DAYTIME && ns.DAYTIME.PHASES ? ns.DAYTIME.PHASES : []).map((p) => [p.key, p.from]),
        dayChapters: S.CHAPTERS.map((c, i) => (c.day ? i : -1)).filter((i) => i >= 0),
      },
      dexTotal: ns.POKEDEX.filter((m) => !(m.num && m.num !== m.id)).length,
      // 训练家卡片上的徽章：各地区道馆徽章的名字（游戏 STORY.BADGE_IMG*，只数这些，联盟冠军之类的标记不算）
      badgeSets: [['kanto', S.BADGE_IMG], ['johto', S.BADGE_IMG_JOHTO], ['hoenn', S.BADGE_IMG_HOENN], ['sinnoh', S.BADGE_IMG_SINNOH], ['unova', S.BADGE_IMG_UNOVA], ['kalos', S.BADGE_IMG_KALOS]]
        .map(([key, img]) => [key, Object.keys(img || {})]).filter((x) => x[1].length),
    };
    return data;
  }

  /* 载入玩家存档后可用的引擎接口：选队与实战模拟。 */
  function createEngine(booted) {
    const ns = booted.ns, env = booted.env, G = ns.Game, A = ns.Adventure, UG = ns.Underground, C = ns.CONFIG;
    // 历史最深层。v0.6.34 起 best 是重新算的纪录，以前的在 deepest 里
    const ugDeepest = () => (UG.deepest ? UG.deepest() : UG.best());
    const U = C.UNDERGROUND;
    let loaded = false;
    // 游戏载入存档时会把去过的地区标成开放，而且不会再改回去；换存档前先恢复出厂值
    const openAtBoot = ns.STORY.REGIONS.map((r) => r.open);

    /* 游戏时钟的偏移：页面那边校准好的「游戏时间 − 本机时间」。副本里游戏的 Clock 连不上服务器，
     * 只会用本机时间；这里让它和页面上的游戏时钟一致（天气、昼夜、开放时段都读它）。 */
    let clockOffset = 0;
    const realNow = () => Date.now();
    function setClock(offset) {
      clockOffset = Math.round(+offset || 0);
      const clock = ns.Clock;
      if (clock && typeof clock.now === 'function') { try { clock.now = () => realNow() + clockOffset; } catch (e) { /* 被封存了：保持原样 */ } }
      return clockOffset;
    }
    const loadHooks = [];
    let saveSnap = null;
    const lootCache = new Map();
    const itemValCache = new Map();
    const themeScoreCache = new Map();
    const shopById = new Map((C.SHOP || []).map((x) => [x.id, x]));
    const evosAll = [];
    for (const l of Object.values(ns.EVOLUTIONS || {})) if (Array.isArray(l)) for (const e of l) evosAll.push(e);
    const getSnap = () => (saveSnap || (saveSnap = JSON.stringify(G.S)));
    booted.getSnap = getSnap;
    function loadSave(json) {
      ns.STORY.REGIONS.forEach((r, i) => { if (openAtBoot[i] === undefined) delete r.open; else r.open = openAtBoot[i]; });
      env.store.clear();
      env.store.set(C.SAVE_KEY, typeof json === 'string' ? json : JSON.stringify(json));
      G.load();
      loaded = true;
      if (swift) swift.reset();
      saveSnap = JSON.stringify(G.S);
      lootCache.clear();
      itemValCache.clear();
      themeScoreCache.clear();
      duel.sides.clear();
      duel.ok = null;
      floorCache.clear();
      loadHooks.forEach((fn) => fn(saveSnap));
      return { mons: G.allMons().length, best: ugDeepest(), starts: UG.starts(), unlocked: UG.unlocked() };
    }
    const need = () => { if (!loaded) throw new Error('还没有载入存档'); };
    const brief = (m) => ({ uid: m.uid, id: m.id, level: m.level, rank: G.rankOf(m), shiny: !!m.shiny });

    /* 实际当前等级的能力值总和（避免 G.statTotal 把刚升阶回 5 级的宝可梦误当成满级主力） */
    function realStat(m) {
      try {
        // 第二个参数要求按真实等级计算，避免主线挑战的临时等级上限污染预选。
        if (typeof G.statsOf === 'function' || typeof G.stats === 'function') {
          const st = typeof G.statsOf === 'function' ? G.statsOf(m,true) : G.stats(m);
          if (st && st.hp) return (st.hp || 0) + (st.atk || 0) + (st.def || 0) + (st.spa || 0) + (st.spd || 0) + (st.spe || 0);
        }
        return G.statTotal(m) * Math.pow(Math.max(1, m.level || 1) / 100, 1.5);
      } catch (e) { return 0; }
    }
    /* 单怪克制值截顶（上限 2.5 倍中位数），避免幽灵/钢系对个别招式免疫时把分母压到 1 导致总分虚高 */
    function capVals(arr) {
      if (!arr.length) return arr;
      const s = arr.slice().sort((a, b) => a - b);
      const hi = Math.max(1, (s[Math.floor(s.length / 2)] || 1) * 2.5);
      return arr.map((v) => Math.min(v, hi));
    }
    const gmean = (arr) => (arr.length ? Math.exp(arr.reduce((s, v) => s + Math.log(Math.max(0.05, v)), 0) / arr.length) : 1);
    function wildSample(theme) {
      const th = UG.themeOf(theme), types = (th && th.types) || [];
      // 与当前存档中已完成的地区保持一致。排除神话、幼年、特殊形态和仍能在范围内进化者。
      const regions = (ns.STORY.REGIONS || []).filter(z => z.dex && !z.follows && G.regionDone(z.key));
      const maxDex = Math.max(151,...regions.map(z => z.dex[1]));
      const wild = Object.values(G.DEX).filter(d => d.id > 0 && d.id <= maxDex && !d.baby && !d.unique &&
        !d.legendary && !d.mythical && d.types?.some(t => types.includes(t)) &&
        !(ns.EVOLUTIONS?.[d.id] || []).some(e => e.to <= maxDex && G.DEX[e.to])).map(d => d.id);
      return wild.length ? wild : UG.guardsOf(theme);
    }
    /* 团队短板校验（检查每个守卫上队内前两名的抗压均值，防止全队被同一个守卫克死） */
    function guardSafetyOf(t, exp) {
      const nG = t.length && t[0].gv ? t[0].gv.length : 0;
      if (!nG) return 1;
      let worst = Infinity, sum = 0;
      for (let i = 0; i < nG; i++) {
        const vs = t.map((x) => x.gv[i] || 0).sort((a, b) => b - a);
        const top2 = vs.length >= 2 ? 0.6 * vs[0] + 0.4 * vs[1] : (vs[0] || 0);
        if (top2 < worst) worst = top2;
        sum += top2 / nG;
      }
      return Math.pow(Math.min(1, Math.max(0.1, worst / Math.max(0.1, sum))), exp || 0.35);
    }

    /* 对某个 Lv.100 对手的克制值，和游戏的 counterParts(m, { id, level: 100 }).value 相同。
     * 上千只精灵要各比一百多个对手，逐次调用游戏的函数要好几秒，所以先把招式和能力值整理好再算。
     * 每份存档先抽几十对和游戏核对，有出入就改回逐次调用。 */
    const duel = { sides: new Map(), ok: null };
    const nativeDuel = (m, id) => A.counterParts(m, { id, level: 100, boss: false }).value;
    function duelSide(key, mon) {
      let side = duel.sides.get(key);
      if (side) return side;
      const types = G.DEX[mon.id].types, stats = G.statsOf(mon), moves = [];
      for (const [level, move] of G.learnOf(mon)) {
        const info = ns.MOVES[move];
        if (level > mon.level || C.MOVE_BLACKLIST.includes(move) || !info) continue;
        const power = G.movePower(move, mon);
        if (power > 0) moves.push({ type: info.type, phys: info.cat === 'phys', power, acc: G.moveAcc(move, mon), stab: types.includes(info.type) ? 1.5 : 1 });
      }
      side = { types, stats, moves, level: mon.level, max: G.maxHp(mon), eff: new Map() };
      duel.sides.set(key, side);
      return side;
    }
    function duelHit(a, b) {
      const kind = b.types.join();
      let eff = a.eff.get(kind);
      if (!eff) a.eff.set(kind, eff = a.moves.map((x) => A.effectiveness(x.type, b.types)));
      let top = 0;
      for (let i = 0; i < a.moves.length; i++) {
        const x = a.moves[i];
        const hit = ((2 * a.level / 5 + 2) * x.power * (x.phys ? a.stats.atk : a.stats.spa) / Math.max(1, x.phys ? b.stats.def : b.stats.spd) / 50 + 2) * x.acc / 100 * x.stab * eff[i];
        if (hit > top) top = hit;
      }
      return top * C.LEVEL_GAP ** (a.level - b.level);
    }
    function quickDuel(m, id) {
      const me = duelSide(m.uid + ':' + m.id, Object.assign({}, m, { level: Math.min(m.level, 100), hp: null, status: null, foe: true, mine: true }));
      const foe = duelSide('foe:' + id, { id, level: 100, boss: false, foe: true });
      return duelHit(me, foe) * me.max / Math.max(1, me.max / 10, duelHit(foe, me));
    }
    function duelValue(m, id) {
      if (m.id === 132 || id === 132 || duel.ok === false) return nativeDuel(m, id);
      if (duel.ok === null) {
        const mons = G.allMons(), ids = UG.guardsOf(U.THEMES[0].key).concat(UG.guardsOf(U.THEMES[3].key));
        duel.ok = true;
        try { for (let i = 0; i < 40 && duel.ok; i++) { const x = mons[(i * 37) % mons.length], y = ids[(i * 7) % ids.length]; if (x.id !== 132 && quickDuel(x, y) !== nativeDuel(x, y)) duel.ok = false; } } catch (e) { duel.ok = false; }
        return duelValue(m, id);
      }
      return quickDuel(m, id);
    }

    /* 单只宝可梦对某主题的守卫/野生克制评分按存档缓存，避免 advise 与 priorOf 重复计算数万次 counterParts */
    function monScoreFor(themeKey, guards, wild, m) {
      let byMon = themeScoreCache.get(themeKey);
      if (!byMon) themeScoreCache.set(themeKey, byMon = new Map());
      const formKey = m.uid + ':' + m.id;
      let hit = byMon.get(formKey);
      if (hit) return hit;
      const read=id=>duelValue(m,id);
      const rawGuard=guards.map(read),rawWild=wild.map(read);
      const gv=capVals(rawGuard),wv=capVals(rawWild);
      const g = gmean(gv), w = gmean(wv), p = realStat(m);
      const v = p * Math.pow(Math.max(0.05, g), 0.55) * Math.pow(Math.max(0.05, w), 0.45);
      // 来自离线阵容对照的轻量初筛。只提名候选，最终结果仍由游戏判定。
      const logv=q=>Math.log(Math.max(1,q)/300);
      const strength=Math.max(-.22,Math.min(.7,Math.log(Math.max(1,p)/2000)));
      const best=rawWild.map(logv).sort((a,b)=>b-a).slice(0,Math.max(1,Math.ceil(rawWild.length/4)));
      const power=30.49+128.36*strength+223.65*strength*strength+27.07*(best.length?average(best):0);
      hit = { gv,g,w,p,v,power,against:rawGuard.map(logv) };
      byMon.set(formKey, hit);
      return hit;
    }

    /* 综合当前等级能力值 × 守卫克制^0.55 × 野生克制^0.45（截顶防免疫虚高），并在前排候选中结合团队守卫短板校验选出最佳三人组。 */
    /* prefer：玩家给这个主题预设的队员（能派的排在前面，不够的位置用综合分最高的补）。
     * pool：玩家给这个主题的预选（最多 10 只）：没有预设队伍时，先只在预选里按同样的算法挑，凑不满再从全部里补 */
    // 当前游戏在检查地下通道资格时会初始化糖果工厂状态，检查只在临时副本里进行。
    function advise(themeKey,exclude,prefer,pool){
      need();
      return onCopy(()=>adviseCopy(themeKey,exclude,prefer,pool));
    }
    function adviseCopy(themeKey, exclude, prefer, pool) {
      need();
      const skip = new Set(exclude || []);
      const guards = UG.guardsOf(themeKey), wild = wildSample(themeKey);
      const blocked = { used: 0, away: 0, picked: 0 };
      let cands = [];
      for (const m of G.allMons()) {
        if (skip.has(m.uid)) { blocked.picked++; continue; }
        if (UG.why(m)) { if (UG.today().used[m.uid]) blocked.used++; else blocked.away++; continue; }
        const sc = monScoreFor(themeKey, guards, wild, m);
        cands.push({ m, v: sc.v, gv: sc.gv, g: sc.g, w: sc.w, p: sc.p });
      }
      cands.sort((a, b) => b.v - a.v);
      const seen = new Set();
      cands = cands.filter((c) => { const k = G.beingOf(c.m); return !k || (!seen.has(k) && !!seen.add(k)); });
      const ranked = cands.slice(0, 12).map((c) => Object.assign(brief(c.m), { value: c.v }));
      const pref=[];
      for(const uid of prefer||[]){
        const m=G.getMon(uid);
        if(!m||skip.has(uid)||UG.why(m)||pref.some(x=>x.uid===uid||G.beingOf(x)===G.beingOf(m)||G.teamApart(m,x)))continue;
        pref.push(m);
        if(pref.length===U.TEAM)break;
      }
      if (pref.length) {
        const keys = new Set(pref.map((m) => G.beingOf(m)));
        const picked = pref.map((m) => m.uid);
        for (const c of cands) {
          if (picked.length >= U.TEAM) break;
          if (picked.includes(c.m.uid) || keys.has(G.beingOf(c.m)) || picked.some((u) => G.teamApart(G.getMon(u), c.m))) continue;
          keys.add(G.beingOf(c.m));
          picked.push(c.m.uid);
        }
        return { theme: themeKey, guards, team: picked, ranked, candidates: cands.length, blocked, preset: pref.length };
      }
      const okTrio = (t) => new Set(t.map((x) => G.beingOf(x.m) || x.m.uid)).size === t.length && !t.some((x, i) => t.some((y, j) => j > i && G.teamApart(x.m, y.m)));
      const pickBest3 = (list) => {
        const top = list.slice(0, 14);
        if (top.length < U.TEAM) return top.map((x) => x.m.uid);
        let best = null, bestSc = -1;
        for (let i = 0; i < top.length; i++) for (let j = i + 1; j < top.length; j++) for (let k = j + 1; k < top.length; k++) {
          const t = [top[i], top[j], top[k]];
          if (!okTrio(t)) continue;
          const sc = t.reduce((s, x) => s + x.v, 0) * guardSafetyOf(t, 0.35);
          if (sc > bestSc) { bestSc = sc; best = t; }
        }
        return best ? best.map((x) => x.m.uid) : [];
      };
      const inPool = new Set(pool || []);
      if (inPool.size) {
        const picked = pickBest3(cands.filter((c) => inPool.has(c.m.uid)));
        if (picked.length) {
          const keys = new Set(picked.map((u) => G.beingOf(G.getMon(u))));
          for (const c of cands) {
            if (picked.length >= U.TEAM) break;
            if (picked.includes(c.m.uid) || keys.has(G.beingOf(c.m)) || picked.some((u) => G.teamApart(G.getMon(u), c.m))) continue;
            keys.add(G.beingOf(c.m));
            picked.push(c.m.uid);
          }
          return { theme: themeKey, guards, team: picked, ranked, candidates: cands.length, blocked, fromPool: picked.filter((u) => inPool.has(u)).length };
        }
      }
      let team = pickBest3(cands);
      if (team.length < U.TEAM) {
        const keys = new Set(team.map((u) => G.beingOf(G.getMon(u))));
        for (const c of cands) {
          if (team.length >= U.TEAM) break;
          if (team.includes(c.m.uid) || keys.has(G.beingOf(c.m)) || team.some((u) => G.teamApart(G.getMon(u), c.m))) continue;
          keys.add(G.beingOf(c.m));
          team.push(c.m.uid);
        }
      }
      return { theme: themeKey, guards, team, ranked, candidates: cands.length, blocked };
    }

    /* 第 k 次重放的种子：同一主题、同一个 k 永远是同一个种子，两支队伍的第 k 次运气相同（配对比较）。
     * salt 换一组完全不同的种子（复核、重复实验用）。 */
    function seedOf(themeKey, k, salt) {
      let h = (2166136261 ^ (salt >>> 0)) >>> 0;
      for (const c of String(themeKey) + ':' + k) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
      return h >>> 0;
    }
    function seeded(seed) {
      let a = seed >>> 0;
      return () => {
        a = (a + 0x6D2B79F5) | 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
    }
    booted.seeded = seeded;
    // 探险战利品精确期望估值（按游戏 Underground.pe + Da 解析计算，零掉落方差）：
    // 金币照算，道具按商店/回收价，碎片按 1,000 ₽/个（与奇异糖果 20,000 ₽ = 20 碎片一致），晶洞按含升档期望的半颗柜台宝石价折算。
    const SHARD_PRICE = 1000;
    function itemValue(k) {
      if (itemValCache.has(k)) return itemValCache.get(k);
      let res = 0;
      const it = shopById.get(k);
      if (it) { try { res = G.shopPrice(it); } catch (e) { res = it.price || 0; } }
      else {
        const v = C.SELL && C.SELL.VALUE && C.SELL.VALUE[k];
        if (v) res = v;
        else { try { res = G.sellPrice(k) / ((C.SELL && C.SELL.RATE) || 1) || 0; } catch (e) { res = 0; } }
      }
      itemValCache.set(k, res);
      return res;
    }
    function geodeTierCount() {
      const names = Array.isArray(U.GEM_NAMES) ? U.GEM_NAMES.length : 4;
      const items = (U.LOOT && U.LOOT.ITEMS) || [];
      const tiers = items.reduce((m, x) => (x && x.kind === 'geode' && Number.isFinite(x.tier) ? Math.max(m, x.tier + 1) : m), 1);
      return Math.max(1, names, tiers);
    }
    function geodeShardVals() {
      const n = geodeTierCount();
      const prices = Array.isArray(U.GEM_PRICE) && U.GEM_PRICE.length >= 4 ? U.GEM_PRICE : [100, 170, 340, 1000];
      const ups = Array.isArray(U.GEODE_UP) ? U.GEODE_UP : [0.1, 0.06, 0.03];
      const out = Array(n).fill(0);
      for (let t = n - 1; t >= 0; t--) {
        const up = t < ups.length ? (+ups[t] || 0) : 0;
        const base = (prices[t] || (t >= prices.length ? (prices[prices.length - 1] || 1000) * 3 : 0)) * 0.5;
        out[t] = (1 - up) * base + up * (t < ups.length ? out[t + 1] : base);
      }
      return out;
    }
    function expectedLootOf(from, to) {
      const L = U.LOOT || {};
      const f0 = Math.max(1, Math.floor(+from || 1));
      const f1 = Math.max(0, Math.min(U.FLOORS || 300, Math.floor(+to || 0)));
      if (f1 < f0 || !Array.isArray(L.ITEMS)) return { money: 0, items: 0, shards: 0, geodes: Array(geodeTierCount()).fill(0), fossils: 0, candy: 0, value: 0 };
      const cacheKey = f0 + ':' + f1;
      const cached = lootCache.get(cacheKey);
      if (cached) return cached;
      const bonus = (+(U.START_BONUS && U.START_BONUS[f0]) || 1) * (+U.LOOT_MULT || 1);
      const regOpen = (k) => !!ns.STORY.regionUnlocked(k, G.S.adv);
      const itemOk = (id) => {
        if (id.endsWith('-stone') && !/^(fire|water|thunder|leaf|moon)-/.test(id)) return regOpen(id === 'sun-stone' ? 'johto' : 'sinnoh');
        const list = evosAll.filter((e) => e.item === id);
        return !list.length || list.some((e) => regOpen(G.regionOfDex(e.to)));
      };
      const dexMap = G.S.dex || {};
      const fossilAfter = Array.isArray(L.FOSSIL_AFTER) ? L.FOSSIL_AFTER : [];
      const fossilPool = [];
      Object.entries(L.FOSSILS || {}).forEach(([reg, list]) => {
        if (!regOpen(reg)) return;
        (list || []).forEach(([id, lv]) => {
          if (fossilAfter.indexOf(reg) >= 0 && !(G.famIds ? G.famIds(id) : [id]).some((x) => dexMap[x])) return;
          fossilPool.push({ id, lv, reg });
        });
      });
      const wb = ns.WorldBoss, wbState = wb && typeof wb.state === 'function' ? wb.state() : null;
      const plateOn = !!(wb && typeof wb.open === 'function' && wb.open() &&
        (!!(G.S.wb && G.S.wb.live) || (wbState && wbState.phase !== 'soon' && !(wbState.phase === 'calm' && !wbState.n)) || !!(G.S.seen && G.S.seen[493]) || !!dexMap[493]));
      const pool = L.ITEMS.map((x) => {
        if (x.kind === 'item') return Object.assign({}, x, { of: (x.of || [x.id]).filter(itemOk) });
        if (x.kind === 'fossil') return Object.assign({}, x, { of: fossilPool });
        return x;
      }).filter((x) => (!x.of || x.of.length) && (x.kind !== 'plate' || plateOn));
      const bands = L.BANDS || [1];
      let money = 0, items = 0, shards = 0, fossils = 0, candy = 0;
      const GTC = geodeTierCount(), geodes = Array(GTC).fill(0);
      const addRoll = (b, isGuard, rolls) => {
        const weight = (x) => ((isGuard && x.g) || x.w)[b] || 0;
        const active = pool.filter((x) => weight(x) > 0 && (!isGuard || x.guard) && (x.tier !== 4 || ns.Mega?.open?.()));
        const sumW = active.reduce((a, x) => a + weight(x), 0);
        if (!(sumW > 0)) return;
        const gMult = isGuard ? (L.GUARD_MULT || 3) : 1;
        for (const x of active) {
          const p = rolls * (weight(x) / sumW);
          if (x.kind === 'money') money += p * (L.MONEY[b] || 0) * gMult;
          else if (x.kind === 'shards') shards += p * (L.SHARDS[b] || 0) * gMult;
          else if (x.kind === 'geode' && x.tier >= 0 && x.tier < GTC) geodes[x.tier] += p;
          else if (x.kind === 'fossil') fossils += p;
          else if (x.kind === 'item' && x.of && x.of.length) {
            const avg = x.of.reduce((a, id) => a + itemValue(id), 0) / x.of.length;
            items += p * avg;
            if (x.id === 'rare-candy' || x.of.indexOf('rare-candy') >= 0) candy += p / x.of.length;
          }
        }
      };
      const wallRolls = (L.WALL_ROLLS || 2) * bonus;
      const guardRolls = (L.GUARD_ROLLS || 2) * bonus;
      // 同一区间内每层掉落表相同，只需统计层数和整十层的守卫数。
      for (let b=0;b<bands.length;b++) {
        const a = Math.max(f0,bands[b]), z = Math.min(f1, (bands[b+1] || (f1+1))-1);
        if (a>z) continue;
        const n=z-a+1, gap=U.GUARD_EVERY;
        const guards=gap?Math.floor(z/gap)-Math.floor((a-1)/gap):0;
        money += (L.FIGHT[b] || 0)*bonus*n;
        addRoll(b, false, wallRolls*n);
        if (guards) {
          shards += (L.GUARD_SHARDS[b] || 0)*bonus*guards;
          addRoll(b, true, guardRolls*guards);
        }
      }
      const gVals = geodeShardVals();
      const geodeVal = geodes.reduce((a, n, t) => a + n * gVals[t] * SHARD_PRICE, 0);
      const res = { money, items, shards, geodes, fossils, candy, value: money + items + shards * SHARD_PRICE + geodeVal };
      lootCache.set(cacheKey, res);
      return res;
    }

    /* 用游戏真实的探险模拟跑一趟。结果带随机性，所以要多跑几趟看分布。
     * seed：这一趟用的种子（游戏的随机全部来自副本自己的 Math.random；模拟只跑微任务，中途不会插进别的指令） */
    // 正在别的探险队里的宝可梦（等它回来再派）：模拟时按 uid 从探险队里取出来用，不改存档
    let awayMons = new Map();
    function awayList() {
      const today = UG.today(), out = [];
      for (const slot of ((G.S.under || {}).slots || [])) for (const m of slot.mons || []) {
        if (!m || m.lent) continue;
        out.push({ m, bay: slot.bay == null ? 0 : slot.bay, end: slot.end, used: !!(today.used || {})[m.uid] });
      }
      return out;
    }
    // 好友借来的队员不在存档里，战斗中游戏按 uid 向 FriendLend.mon 找人，找不到会少一名队员。
    // 页面和各 Worker 各有一份游戏副本，开打前都从这里补上。
    const lentMons = new Map();
    let lentHooked = false;
    function noteLent(mons) {
      for (const m of mons || []) {
        if (!m?.lent) continue;
        if (!lentHooked) {
          const lend = ns.FriendLend, native = lend?.mon;
          if (typeof native !== 'function') throw Error('当前游戏版本没有好友助战。');
          lend.mon = (uid) => lentMons.get(uid) || native(uid);
          lentHooked = true;
        }
        delete m.hp;
        delete m.status;
        lentMons.set(m.uid, m);
      }
    }
    // 固定序号的一趟先用直接推演（ug-swift.js），快几十倍。头两场和游戏原本的算法逐项核对，
    // 之后每次搜队的胜出队伍也核对一遍；有出入就停用，换回原本的算法。
    let swift = null, agreed = 0;
    try { if (booted.inner) swift = SpiderSwift.create(ns, booted.inner); } catch (e) { swift = null; }
    const FIELDS = ['floors', 'end', 'lost', 'guards', 'loot', 'foes', 'gfoes', 'camps', 'at', 'xp'];
    const agrees = (a, b) => JSON.stringify(FIELDS.map((k) => a[k])) === JSON.stringify(FIELDS.map((k) => b[k]));
    const swiftReady = () => !!swift && agreed >= 2;
    async function runUnderground(mons, theme, from, runN, exact) {
      noteLent(mons);
      if (!swift || runN == null) return runNative(mons, theme, from, runN);
      let quick = null;
      try { quick = swift.run(mons, theme, from, runN, true); } catch (e) { swift = null; }
      if (quick && agreed >= 2 && !exact) return quick;
      const native = await runNative(mons, theme, from, runN);
      if (quick && agrees(quick, native)) agreed++;
      else swift = null;
      return native;
    }
    // 单场探险副本里等级上限会被查询上千次。只在相同冒险进度下复用，不更改实际战斗函数。
    async function runNative(mons, theme, from, runN){
      noteLent(mons);
      const args = runN == null ? [mons, theme, from] : [mons, theme, from, runN];
      const story=ns.STORY,base=story.levelCap;
      if(typeof base!=='function')return UG.simulate(...args);
      let last,cap,unlocked,badges;
      function readCap(adv){
        if(this!==story||arguments.length!==1||!adv||!Array.isArray(adv.badges))return base.apply(this,arguments);
        const list=adv.badges;
        if(adv===last&&unlocked===adv.unlocked&&list.length===badges.length&&list.every((v,i)=>v===badges[i]))return cap;
        const value=base.apply(this,arguments);
        cap=value;last=adv;unlocked=adv.unlocked;badges=list.slice();
        return value;
      }
      try{story.levelCap=readCap;}catch{ return UG.simulate(...args); }
      try{return await UG.simulate(...args);}
      finally{if(story.levelCap===readCap)story.levelCap=base;}
    }
    function verifyTrio(mons){
      if(mons.length!==U.TEAM||mons.some(x=>!x)||new Set(mons.map(x=>x.uid)).size!==U.TEAM)
        throw Error('请选满三名不同的可用队员。');
      if(new Set(mons.map(m=>G.beingOf(m))).size!==U.TEAM||mons.some((x,i)=>mons.slice(0,i).some(y=>G.teamApart(x,y))))
        throw Error('请检查同种个体和互斥队员，每队只能有一只 Mega。');
      if(mons.filter(m=>m.lent).length>1)throw Error('每支队伍最多使用一只好友助战。');
    }
    async function simulate(uids, themeKey, from, seed) {
      need();
      const fallbackAway = awayMons.size ? awayMons : new Map(awayList().map((x) => [x.m.uid, x.m]));
      const mons = uids.map((u) => G.getMon(u) || fallbackAway.get(u)).filter(Boolean);
      verifyTrio(mons);
      env.state.timers = true;
      if (seed != null) env.setRandom(seeded(seed));
      try {
        const r = await runUnderground(mons, UG.themeOf(themeKey), from || 1);
        const steps = Math.max(r.end || 0, r.at.length ? r.at[r.at.length - 1] : r.steps);
        const exp = expectedLootOf(from || 1, r.floors);
        return { floors: r.floors, lost: r.lost || null, guards: r.guards, ms: (steps + 1) * U.STEP_MS, from: from || 1,
          money: exp.money, shards: exp.shards, geodes: exp.geodes, fossils: exp.fossils, candy: exp.candy, value: exp.value };
      } finally { env.state.timers = false; if (seed != null) env.setRandom(null); }
    }

    /* 地下洞窟 本地推演：使用游戏真实探险序号 runN（默认存档 s.under.n）运行 Underground.simulate，
     * 路线、守卫、营地、战斗过程与战利品全部走游戏的 awayDice / fixedRoll，联网随机值可能不同。 */
    async function exactSimulate(uids, themeKey, from, runN, members, depthCap, exact) {
      need();
      const fallbackAway = awayMons.size ? awayMons : new Map(awayList().map((x) => [x.m.uid, x.m]));
      const mons = members || uids.map((u) => G.getMon(u) || fallbackAway.get(u)).filter(Boolean);
      verifyTrio(mons);
      const curN = Number.isInteger(G.S.under && G.S.under.n) && G.S.under.n >= 0 ? G.S.under.n : 0;
      const n = Number.isInteger(runN) && runN >= 0 ? runN : curN;
      const f0 = Math.max(1, Math.floor(+from || 1));
      env.state.timers = true;
      try {
        const r = await runUnderground(mons, UG.themeOf(themeKey), f0, n, exact);
        const steps = Math.max(r.end || 0, r.at.length ? r.at[r.at.length - 1] : r.steps);
        // 上限只截断层数与收益；路线照常推演，耗时仍是整趟的
        const cap = Math.max(0, Math.floor(+depthCap || 0));
        const capped = cap > 0 && r.floors > cap;
        const floors = capped ? cap : r.floors;
        const sum = UG.lootSum({ res: r }, floors, r.loot);
        const lostFoe = capped ? null : r.lost === 'guard'
          ? (r.gfoes && r.gfoes[r.floors + 1]) || null
          : r.lost === 'wild'
            ? (Array.isArray(r.foes) ? r.foes[r.floors] || null : null)
            : null;
        const fossils = [], plates = [], geodeFloors = [];
        let candy = 0;
        for (let i = 0; i < floors && i < (r.loot || []).length; i++) {
          for (const e of (r.loot[i] || [])) {
            if (!e || typeof e !== 'object') continue;
            if (e.k === 'fossil') fossils.push({ floor: i + 1, id: e.id, lv: e.lv, reg: e.reg, guard: !!e.guard });
            else if (e.k === 'plate') plates.push({ floor: i + 1, type: e.type, t: e.t, guard: !!e.guard });
            else if (e.k === 'geode') geodeFloors.push({ floor: i + 1, t: e.t, guard: !!e.guard });
            else if (e.k === 'item' && e.id === 'rare-candy') candy++;
          }
        }
        const xp = {};
        for (const m of mons) {
          const arrXp = r.xp && r.xp[m.uid];
          xp[m.uid] = floors && Array.isArray(arrXp) ? (arrXp[floors - 1] || 0) : 0;
        }
        return {
          runN: n, theme: themeKey, from: f0, floors, reached: r.floors, capped, lost: capped ? null : r.lost || null, lostFoe,
          guards: r.guards, ms: (steps + 1) * U.STEP_MS, cleared: floors >= U.FLOORS,
          loot: Object.assign({}, sum, { candy }), fossils, plates, geodeFloors, xp,
          gfoes: r.gfoes || {}, camps: Array.isArray(r.camps) ? r.camps : [],
        };
      } finally { env.state.timers = false; }
    }

    /* 计算单次 exactSimulate 结果的精确战利品评分（与 underground.js › scoreExact 保持一致） */
    function evalExactReward(res, fossilBase, ownedShinySet) {
      const gVals = geodeShardVals();
      const geodes = (res && res.loot && Array.isArray(res.loot.geodes)) ? res.loot.geodes : [0, 0, 0, 0];
      const shards = (res && res.loot && res.loot.shards) || 0;
      const geodeShards = geodes.reduce((a, c, t) => a + (c || 0) * gVals[t], 0);
      const shardEq = shards + geodeShards;
      let shinyCount = 0, freshShiny = 0;
      const gotFresh = new Set();
      const hasTrainer = !!(G.S && G.S.trainer);
      if (hasTrainer && res && Array.isArray(res.fossils)) {
        const base = Number.isInteger(fossilBase) ? fossilBase : (Number.isFinite(G.S.fossilN) ? G.S.fossilN : 0);
        for (let i = 0; i < res.fossils.length; i++) {
          const f = res.fossils[i];
          const rate = G.shinyRate(f.reg);
          if (G.fixedRoll('fossil', base + i) < rate) {
            shinyCount++;
            if (!ownedShinySet.has(f.id) && !gotFresh.has(f.id)) {
              freshShiny++;
              gotFresh.add(f.id);
            }
          }
        }
      }
      const plateCount = (res && Array.isArray(res.plates)) ? res.plates.length : 0;
      const rewardScore = freshShiny * 1e7 + shinyCount * 1e6 + plateCount * 5e5 +
        (geodes[4] || 0) * 5e4 + (geodes[3] || 0) * 2e4 + (geodes[2] || 0) * 3e3 + shardEq;
      return { freshShiny, shinyCount, plateCount, superGeodes: geodes[4] || 0, legendGeodes: geodes[3] || 0, rareGeodes: geodes[2] || 0, shardEq, rewardScore };
    }

    function cmpExactResult(a, b, goal) {
      if (!a) return -1;
      if (!b) return 1;
      if (goal === 'reward') {
        if (a.rewardScore !== b.rewardScore) return a.rewardScore - b.rewardScore;
        if (a.floors !== b.floors) return a.floors - b.floors;
        return b.ms - a.ms;
      }
      if (a.floors !== b.floors) return a.floors - b.floors;
      if (a.rewardScore !== b.rewardScore) return a.rewardScore - b.rewardScore;
      return b.ms - a.ms;
    }

    /* ---------- 地下洞窟：基于真实序号 s.under.n 的 100% 精确搜队与选起点 ----------
     * 每支候选三人组只需调用 1 次 exactSimulate，即可获得 100% 精确的层数、耗时、卡关怪与战利品。
     * goal：'floors' = 精确层数最高优先（平层看收益 → 耗时）；'reward' = 精确综合收益最高优先（同收益看层数 → 耗时）。
     * fixedTeam：若传入完整预设队，则不换人，仅精确测算该队结果（用于跨空闲槽位比较）。 */
    // 搜完把胜出队伍用游戏原本的算法再跑一遍；和直接推演对不上就换回原本的算法重搜
    async function underExactSearch(a, io) {
      const quick = !!swift, found = await underExactFind(a, io);
      if (!quick || !found.best || found.cancelled) return found;
      await exactSimulate(found.best.team, found.theme, found.best.from, found.runN, undefined, 0, true);
      return swift ? found : underExactFind(a, io);
    }
    async function underExactFind(a, io) {
      need();
      io = io || {};
      const theme = a.theme;
      const curN = Number.isInteger(G.S.under && G.S.under.n) && G.S.under.n >= 0 ? G.S.under.n : 0;
      const runN = Number.isInteger(a.runN) && a.runN >= 0 ? a.runN : curN;
      const goal = a.goal === 'reward' ? 'reward' : 'floors';
      const customTarget = Math.max(0, Math.floor(+a.customTargetFloor || 0));
      const depthCap = Math.max(0, Math.floor(+a.depthCap || 0));
      const supremeOnly = !customTarget && !!a.supremeOnly && Math.floor(+a.supremeTargetFloor || 0) > 0;
      const targetMode = customTarget > 0 ? 'custom' : (supremeOnly ? 'supreme' : '');
      const supremeTarget = customTarget > 0 ? customTarget : (supremeOnly ? Math.floor(+a.supremeTargetFloor || 0) : 0);
      const targetGuardLimit = supremeOnly ? supremeTarget + 15 : supremeTarget;
      const requiredSupremes = Math.max(1, Math.floor(+a.supremeTargetCount || 1));
      const reachesSupremeTarget = result => result.floors >= supremeTarget && result.superGeodes >= requiredSupremes;
      const baseFrom = Math.max(1, Math.floor(+a.from || 1));
      const startsRaw = Array.isArray(a.starts) && a.starts.length ? a.starts.map((x) => Math.max(1, Math.floor(+x || 1))) : [baseFrom];
      const starts = Array.from(new Set(startsRaw)).sort((x, y) => x - y);
      const skip = new Set(a.exclude || []);
      const budget = Math.max(4, Math.min(48, Math.round(a.budget || 20)));
      // 本次可借的好友助战：每队最多一只，与自己的候选分开挑选，避免挤掉原有组合
      lentMons.clear();
      const lent = (Array.isArray(a.lent) ? a.lent : []).filter((m) => m?.uid && m.lent && G.DEX[m.id] && !skip.has(m.uid));
      noteLent(lent);
      const lentPool = lent.filter((m) => !UG.why(m));
      const ownedShinySet = new Set(Array.isArray(a.ownedShinyIds) ? a.ownedShinyIds : G.allMons().filter((m) => m.shiny).map((m) => m.id));
      const fossilBase = Number.isInteger(a.fossilBase) ? a.fossilBase : null;
      const stop = () => !!(io.cancelled && io.cancelled());

      let used = 0;
      const evalOne = async (team, from) => {
        used++;
        const route = await exactSimulate(team, theme, from, runN, undefined, depthCap);
        const result = Object.assign(route, evalExactReward(route, fossilBase, ownedShinySet));
        const item = Object.assign({ team: team.slice() }, result);
        if (io.progress) io.progress({ used, budget, theme, bestFloors: item.floors });
        if (io.pause && used % 2 === 0) await io.pause();
        return item;
      };

      // 1. 固定预设队模式：不换人，仅精确测算
      if (Array.isArray(a.fixedTeam) && a.fixedTeam.length === U.TEAM) {
        const res = await evalOne(a.fixedTeam, baseFrom);
        return {
          theme, runN, goal, used, cancelled: stop(), fixed: true,
          team: res.team, from: res.from, best: res, starts: [res], tested: 1,
        };
      }

      // 2. 确定基准队（incumbent）：优先使用传入的，否则用 advise 算一支
      const adv = (Array.isArray(a.incumbent) && a.incumbent.length === U.TEAM)
        ? { team: a.incumbent.slice() }
        : advise(theme, a.exclude, a.prefer, a.pool);
      let inc = adv.team || [];
      if (inc.length < U.TEAM && lentPool.length) {
        const strong = (list) => list.slice().sort((x, y) => realStat(y) - realStat(x));
        const fits = (x, y) => G.beingOf(x) !== G.beingOf(y) && !G.teamApart(x, y);
        const own = strong(G.allMons().filter((m) => !skip.has(m.uid) && !UG.why(m))).slice(0, 12);
        search: for (const m of strong(lentPool)) for (const x of own) for (const y of own) {
          if (x === y || !fits(m, x) || !fits(m, y) || !fits(x, y)) continue;
          inc = [m.uid, x.uid, y.uid];
          break search;
        }
      }
      if (inc.length < U.TEAM) {
        return { theme, runN, goal, used: 0, cancelled: false, team: [], from: baseFrom, best: null, starts: [], tested: 0, why: '可派出的宝可梦不足 ' + U.TEAM + ' 只' };
      }

      // 3. 若需要多起点比较，先用基准队精确测遍各起点，锁定本目标下的最佳起点作为搜队基准层
      let searchFrom = baseFrom;
      let best = null;
      const incByStart = new Map();
      if (starts.length > 1) {
        for (const s0 of starts) {
          if (stop()) break;
          const res = await evalOne(inc, s0);
          incByStart.set(s0, res);
          if (!best || cmpExactResult(res, best, goal) > 0) best = res;
        }
        if (best) searchFrom = best.from;
      } else {
        best = await evalOne(inc, baseFrom);
        incByStart.set(baseFrom, best);
      }
      if (stop() || !best) {
        return { theme, runN, goal, used, cancelled: stop(), team: best ? best.team : inc, from: best ? best.from : baseFrom, best, starts: Array.from(incByStart.values()), tested: used };
      }

      // 4. 构建候选宝可梦与候选三人组（基于本趟实际出现的真实守卫加权先验 + 卡关怪特化对策宠）
      const pool = G.allMons().filter((m) => !skip.has(m.uid) && !UG.why(m)).concat(lentPool);
      const baseSig = priorOf(theme, pool);
      const baseRes = incByStart.get(searchFrom) || best;
      const actualGuards = [];
      if (baseRes && baseRes.gfoes) {
        const gFloors = Object.keys(baseRes.gfoes).map(Number).filter((f) => f >= searchFrom && (!targetGuardLimit || f <= targetGuardLimit) && (!depthCap || f <= depthCap) && isFinite(f)).sort((x, y) => x - y);
        // 聚焦中后程（最近 8 个守卫），按本趟真实出场频次保留，避免为本趟未出现的守卫浪费名额
        const tail = gFloors.slice(Math.max(0, gFloors.length - 8));
        for (const f of tail) {
          const gid = baseRes.gfoes[f];
          if (gid) actualGuards.push(gid);
        }
      }
      if (baseRes && baseRes.lost === 'guard' && baseRes.lostFoe) {
        actualGuards.push(baseRes.lostFoe);
      }
      const sig = actualGuards.length
        ? baseSig.map((x) => {
          const gv = capVals(actualGuards.map((id) => duelValue(x.m, id)));
          return { m: x.m, g: gmean(gv), gv, w: x.w, p: x.p, r: x.r };
        })
        : baseSig;
      const sigPower = new Map(sig.map((x) => [x.m.uid, x.p || 0]));
      const teamPower = (uids) => (uids || []).reduce((s, u) => s + (sigPower.get(u) || 0), 0);
      const cmpCandidate = (x, y) => {
        if (!targetMode) return cmpExactResult(x, y, goal);
        if (targetMode === 'supreme') {
          const xMeets = reachesSupremeTarget(x), yMeets = reachesSupremeTarget(y);
          if (xMeets !== yMeets) return Number(xMeets) - Number(yMeets);
          if (!xMeets && x.superGeodes !== y.superGeodes) return x.superGeodes - y.superGeodes;
        }
        const xHit = x.floors >= supremeTarget ? 1 : 0, yHit = y.floors >= supremeTarget ? 1 : 0;
        if (xHit !== yHit) return xHit - yHit;
        if (xHit && yHit) {
          if (targetMode === 'custom' && x.floors !== y.floors) return y.floors - x.floors;
          const xSafe = x.floors >= targetGuardLimit ? 1 : 0, ySafe = y.floors >= targetGuardLimit ? 1 : 0;
          if (xSafe !== ySafe) return xSafe - ySafe;
          const xp = teamPower(x.team), yp = teamPower(y.team);
          if (Math.abs(xp - yp) > 1e-6) return yp - xp; // 同等稳过目标层：战力越省越优先
          return y.floors - x.floors;
        }
        return x.floors - y.floors;
      };
      const score = PRIORS.pgw;
      const ownSig = sig.filter((x) => !x.m.lent), lentSig = sig.filter((x) => x.m.lent);
      const top = (key, n) => ownSig.slice().sort((x, y) => y[key] - x[key]).slice(0, n);
      const pw1 = (x) => x.p * Math.sqrt(Math.max(0.01, x.g * x.w));
      const byPw1 = ownSig.slice().sort((x, y) => pw1(y) - pw1(x));
      const cand = new Map();
      [
        top('g', 6),
        top('w', 6),
        top('p', 6),
        byPw1.slice(0, 8),
        ownSig.filter((x) => x.r > 0).sort((x, y) => pw1(y) - pw1(x)).slice(0, 3),
        sig.filter((x) => inc.indexOf(x.m.uid) >= 0),
        sig.filter((x) => (a.pool || []).indexOf(x.m.uid) >= 0),
        lentSig.slice().sort((x, y) => pw1(y) - pw1(x)).slice(0, 6),
        lentSig.slice().sort((x, y) => y.p - x.p).slice(0, 3),
      ].forEach((l) => l.forEach((x) => cand.set(x.m.uid, x)));
      // 如果基准队倒在某只具体守卫/野生怪面前，把专门克制它的前 4 只也拉进候选
      if (baseRes && baseRes.lostFoe) {
        const foe = baseRes.lostFoe;
        sig.slice()
          .sort((x, y) => (y.p * duelValue(y.m, foe)) - (x.p * duelValue(x.m, foe)))
          .slice(0, 4)
          .forEach((x) => cand.set(x.m.uid, x));
      }

      const primaryUids = new Set(cand.keys());
      if (targetMode) byPw1.slice(8, 22).forEach(entry => cand.set(entry.m.uid, entry));
      const cl = Array.from(cand.values());
      const beings = cl.map((x) => G.beingOf(x.m) || x.m.uid);
      const keyOf = (uids) => uids.slice().sort().join(',');
      const incKey = keyOf(inc);
      const trios = [];
      for (let i = 0; i < cl.length; i++) {
        const xi = cl[i], bi = beings[i];
        for (let j = i + 1; j < cl.length; j++) {
          const xj = cl[j], bj = beings[j];
          if (bi === bj || G.teamApart(xi.m, xj.m) || (xi.m.lent && xj.m.lent)) continue;
          for (let k = j + 1; k < cl.length; k++) {
            const xk = cl[k], bk = beings[k];
            if (bk === bi || bk === bj || G.teamApart(xi.m, xk.m) || G.teamApart(xj.m, xk.m)) continue;
            if (xk.m.lent && (xi.m.lent || xj.m.lent)) continue;
            const uids = [xi.m.uid, xj.m.uid, xk.m.uid];
            if (keyOf(uids) === incKey) continue;
            trios.push({ lent: !!(xi.m.lent || xj.m.lent || xk.m.lent), team: uids, members: [xi.m, xj.m, xk.m], score: score([xi, xj, xk]), rank: xi.r + xj.r + xk.r,
              primary: uids.every(uid => primaryUids.has(uid)) });
          }
        }
      }
      trios.sort((x, y) => (y.score - x.score) || (y.rank - x.rank));
      const lentTrios = trios.filter((trio) => trio.lent);
      if (lentTrios.length) trios.splice(0, trios.length, ...trios.filter((trio) => !trio.lent));

      // 5. 在 searchFrom 上逐一精确推演前 budget 支候选队
      let evalList = targetMode === 'supreme' ? trios.filter(trio => trio.primary).slice(0, budget) : trios.slice(0, budget);
      if (targetMode === 'custom' && trios.length > budget) {
        // 最强的几支一定要试，免得明明有能到的队却说到不了；其余名额从弱到强隔着取，好找出刚好够用的队
        const head = Math.ceil(budget * 0.4), tail = budget - head;
        const stride = Math.max(1, Math.floor((trios.length - head) / tail));
        evalList = trios.slice(0, head);
        for (let index = trios.length - 1; index >= head && evalList.length < budget; index -= stride) {
          evalList.push(trios[index]);
        }
      }
      if (targetMode === 'supreme') {
        const picked = new Set(evalList);
        const extra = Math.ceil(budget / 2);
        for (let i = 0; i < extra && trios.length; i++) {
          const index = Math.min(trios.length - 1, Math.floor(i * trios.length / extra));
          const trio = trios[index];
          if (!picked.has(trio)) {
            picked.add(trio);
            evalList.push(trio);
          }
        }
      }
      // 助战组合另外加测，不占用自己队伍的场次
      if (lentTrios.length) {
        const extra = Math.min(lentTrios.length, Math.ceil(budget / 2));
        const spread = targetMode === 'custom' ? Math.floor(extra / 2) : 0;
        const picked = new Set(lentTrios.slice(0, extra - spread));
        for (let i = 0; i < spread; i++) picked.add(lentTrios[Math.min(lentTrios.length - 1, Math.floor((i + 1) * lentTrios.length / (spread + 1)))]);
        evalList = evalList.concat([...picked]);
      }
      let tested = incByStart.size;
      let evalIndex = 0;
      // 直接推演一场只要几毫秒，用不着分给别的线程
      if (io.distribute && !swiftReady() && evalList.length > 1 && !stop()) {
        const baseUsed = used;
        const specs = evalList.map(candidate => ({ members: candidate.members, theme, from: searchFrom, seq: runN, depthCap }));
        const compact = await io.distribute(specs, done => {
          used = baseUsed + done;
          if (io.progress) io.progress({ used, budget, theme, bestFloors: best ? best.floors : 0 });
        });
        if (compact) {
          used = baseUsed + compact.length;
          tested += compact.length;
          evalIndex = evalList.length;
          let batchBest = null;
          for (let index = 0; index < compact.length; index++) {
            const raw = compact[index];
            if (!raw) continue;
            const item = Object.assign({ team: evalList[index].team.slice(), from: raw.from || searchFrom }, raw, evalExactReward(raw, fossilBase, ownedShinySet));
            if (!batchBest || cmpCandidate(item, batchBest) > 0) batchBest = item;
          }
          if (batchBest && cmpCandidate(batchBest, best) > 0) {
            // Worker 任务是紧凑结果；胜出队伍在本线程重跑一次，补齐路线、守卫等界面字段。
            const full = await exactSimulate(batchBest.team, theme, searchFrom, runN, undefined, depthCap);
            const winner = Object.assign({ team: batchBest.team.slice(), from: batchBest.from || searchFrom }, full, evalExactReward(full, fossilBase, ownedShinySet));
            if (cmpCandidate(winner, best) > 0) best = winner;
          }
          if (io.progress) io.progress({ used, budget, theme, bestFloors: best ? best.floors : 0 });
        } else used = baseUsed;
      }
      for (; evalIndex < evalList.length; evalIndex++) {
        if (stop()) break;
        const res = await evalOne(evalList[evalIndex].team, searchFrom);
        tested++;
        if (cmpCandidate(res, best) > 0) best = res;
      }
      // 还没到指定的层数：把没试过的强队也试完，不会比不指定层数时找得差
      if (targetMode === 'custom' && !(best.floors >= customTarget)) {
        const seen = new Set(evalList);
        for (const trio of trios.slice(0, budget)) {
          if (stop() || best.floors >= customTarget) break;
          if (seen.has(trio)) continue;
          const res = await evalOne(trio.team, searchFrom);
          tested++;
          if (cmpCandidate(res, best) > 0) best = res;
        }
      }

      // 6. 若最优队换成了新队伍且开启了多起点，再把新队伍在其余起点各精确测 1 次
      const bestStarts = [best];
      if (!stop() && starts.length > 1 && keyOf(best.team) !== incKey) {
        const winTeam = best.team.slice();
        for (const s0 of starts) {
          if (s0 === searchFrom || stop()) continue;
          const res = await evalOne(winTeam, s0);
          bestStarts.push(res);
          if (cmpCandidate(res, best) > 0) best = res;
        }
      }

      return {
        theme, runN, goal, used, cancelled: stop(), fixed: false,
        team: best.team, from: best.from, best,
        incumbent: incByStart.get(searchFrom) || null,
        starts: bestStarts, tested,
        supremeTargetMet: targetMode !== 'supreme' || reachesSupremeTarget(best),
      };
    }

    /* ---------- 地下洞窟：在固定的重放预算里找更好的三人组 ----------
     * a = { theme, from, starts, exclude, incumbent: { team, runs: [{ k, floors, ms, … }] }, budget, salt, left, slots, minutesLeft, prior }
     * 预算 budget = 这次搜索新跑的重放总数，一次不多一次不少。现队伍是平常「每支队伍模拟 N 次」跑过的（种子 0..N-1），这里直接拿来配对，不另算。
     *   先验：不模拟，给候选三人组排名（prior：'pgw' = 每只「满级能力值 × √(对守卫的克制值 × 对这个主题野生宝可梦的克制值)」之和，默认。
     *         在测试存档上和 220 个三人组各 16 次重放的结果比，它排第一的那组离真正最好的不到 0.5 层；只看守卫的 'pg' 有时差 2–3 层）；
     *   复赛：先验前 M 组（最多 3 组；测试存档上真正最好的一组都在先验前 2）各跑种子 0..s2-1，和现队伍同种子配对，
     *         按「比现队伍平均多几层」排（并列看等阶总和）；
     *   决赛：复赛第一名在挑选时没用过的种子上（现队伍已经跑过的那些；不够再两边一起跑新种子）跑满剩下的预算，
     *         配对差的均值减 z 个标准误 > 0 才换（默认 z = 1，单侧约 84%；a.z 可改），否则留现队伍。
     *         决赛种子没参与挑选，挑选偏差进不来；结果里也写了按单侧 95% 会不会换。
     *   起点：留 nS 次给最终队伍在别的起点跑（每个起点至少 3 次），和出发层的结果一起算每个起点的层数、每小时收益，推荐起点。
     * 分配：nS ≈ 15%（只有一个起点时为 0），nF ≈ 40%，其余给复赛；除不尽的零头给决赛。
     * io：{ cancelled(), progress(p), pause() } */
    const T95 = [0, 6.314, 2.92, 2.353, 2.132, 2.015, 1.943, 1.895, 1.86, 1.833, 1.812, 1.796, 1.782, 1.771, 1.761, 1.753, 1.746, 1.74, 1.734, 1.729, 1.725];
    const tCrit = (df) => (df <= 0 ? Infinity : df < T95.length ? T95[df] : 1.645 + 2.4 / df);
    function plan(B, nCh, nStarts) {
      const nS = nStarts > 1 ? Math.min(Math.max(0, Math.round(B * 0.15)), (nStarts - 1) * 4) : 0;
      if (nCh <= 0) return { M: 0, s2: 0, nF: 0, nS, S: 0 };
      const S = Math.max(0, B - nS - Math.max(1, Math.round(B * 0.4)));
      const M = Math.max(1, Math.min(B >= 30 ? 4 : 3, nCh, Math.floor(S / 2) || 1));
      const s2 = Math.floor(S / M);
      return { M, s2, nF: B - nS - M * s2, nS, S };
    }
    function stats(runs) {
      const f = runs.map((r) => r.floors).sort((x, y) => x - y), n = f.length;
      if (!n) return null;
      const at = (p) => f[Math.min(n - 1, Math.max(0, Math.round(p * (n - 1))))];
      const mean = f.reduce((s, x) => s + x, 0) / n;
      const ms = runs.reduce((s, r) => s + r.ms, 0) / n;
      let money = 0, value = 0, shards = 0, fossils = 0;
      const GTCm = geodeTierCount();
      const geodes = Array(GTCm).fill(0);
      for (const r of runs) {
        const e = Array.isArray(r.geodes) ? r : expectedLootOf(r.from || 1, r.floors);
        money += e.money || 0;
        value += e.value || 0;
        shards += e.shards || 0;
        fossils += e.fossils || 0;
        for (let t = 0; t < GTCm; t++) geodes[t] += (e.geodes && e.geodes[t]) || 0;
      }
      return { n, mean, median: at(0.5), p10: at(0.1), p90: at(0.9), worst: f[0], best: f[n - 1], clear: runs.filter((r) => !r.lost).length / n, ms, minMs: Math.min.apply(null, runs.map((r) => r.ms)),
        money: money / n, value: value / n, shards: shards / n, fossils: fossils / n, geodes: geodes.map((x) => x / n) };
    }
    /* 不模拟的打分：克制守卫（截顶防免疫虚高）、克制主题野生（截顶）、当前实际等级能力值总和（p） */
    function priorOf(theme, pool) {
      const guards = UG.guardsOf(theme), wild = wildSample(theme);
      return pool.map((m) => {
        const sc = monScoreFor(theme, guards, wild, m);
        return { m, g: sc.g, gv: sc.gv, w: sc.w, p: sc.p, r: G.rankOf(m) || 0 };
      });
    }
    const guardSafety = (t) => guardSafetyOf(t, 0.35);
    const PRIORS = {
      pgw: (t) => t.reduce((s, x) => s + x.p * Math.sqrt(Math.max(0.01, x.g * x.w)), 0) * guardSafety(t),
      pgw_raw: (t) => t.reduce((s, x) => s + x.p * Math.sqrt(Math.max(0.01, x.g * x.w)), 0),
      pw: (t) => t.reduce((s, x) => s + x.p * Math.max(0.1, x.w), 0),
      pg: (t) => t.reduce((s, x) => s + x.p * Math.max(0.1, x.g), 0),
      w: (t) => t.reduce((s, x) => s + x.w, 0),
      g: (t) => t.reduce((s, x) => s + x.g, 0),
    };
    async function underSearch(a, io) {
      need();
      io = io || {};
      const theme = a.theme, from = a.from || 1, salt = a.salt >>> 0, B = Math.max(0, Math.round(a.budget || 0));
      const skip = new Set(a.exclude || []);
      const inc = (a.incumbent && a.incumbent.team) || [];
      // a.away：可以等它回来的宝可梦（别的探险队里、回来以后今天还能派的）。只在这次搜索里当成能派的
      // a.allMons：忽略今日已出场/探险中限制（自选模拟用）；a.allowAnyInc：允许现队伍包含已出场/探险中宝可梦作为基准
      const allAway = awayList();
      const away = a.allMons
        ? allAway.filter((x) => !skip.has(x.m.uid))
        : allAway.filter((x) => (a.away || []).indexOf(x.m.uid) >= 0 && !x.used && !skip.has(x.m.uid));
      const incAway = (a.allMons || a.allowAnyInc)
        ? allAway.filter((x) => inc.indexOf(x.m.uid) >= 0 && !skip.has(x.m.uid))
        : [];
      awayMons = new Map(away.concat(incAway).map((x) => [x.m.uid, x.m]));
      const poolMap = new Map();
      G.allMons().filter((m) => !skip.has(m.uid) && (a.allMons || !UG.why(m))).forEach((m) => poolMap.set(m.uid, m));
      away.forEach((x) => { if (!poolMap.has(x.m.uid)) poolMap.set(x.m.uid, x.m); });
      const pool = Array.from(poolMap.values());
      const sig = priorOf(theme, pool);
      const score = PRIORS[a.prior] || PRIORS.pgw;
      // 候选：每一项单看排前面的几只，加上升过阶的、现队伍的队员（同种、TEAM_APART 不能同队）
      const top = (key, n) => sig.slice().sort((x, y) => y[key] - x[key]).slice(0, n);
      const pw1 = (x) => x.p * Math.sqrt(Math.max(0.01, x.g * x.w));
      const cand = new Map();
      [top('g', 6), top('w', 6), top('p', 6), sig.slice().sort((x, y) => pw1(y) - pw1(x)).slice(0, 8), sig.filter((x) => x.r > 0).sort((x, y) => pw1(y) - pw1(x)).slice(0, 3), sig.filter((x) => inc.indexOf(x.m.uid) >= 0)]
        .forEach((l) => l.forEach((x) => cand.set(x.m.uid, x)));
      // 玩家给这个主题的预选：都进候选
      sig.filter((x) => (a.pool || []).indexOf(x.m.uid) >= 0).forEach((x) => cand.set(x.m.uid, x));
      const cl = Array.from(cand.values());
      const beings = cl.map((x) => G.beingOf(x.m) || x.m.uid);
      const key = (uids) => uids.slice().sort().join(',');
      const incKey = key(inc), trios = [];
      for (let i = 0; i < cl.length; i++) {
        const xi = cl[i], bi = beings[i];
        for (let j = i + 1; j < cl.length; j++) {
          const xj = cl[j], bj = beings[j];
          if (bi === bj || G.teamApart(xi.m, xj.m)) continue;
          for (let k = j + 1; k < cl.length; k++) {
            const xk = cl[k], bk = beings[k];
            if (bk === bi || bk === bj || G.teamApart(xi.m, xk.m) || G.teamApart(xj.m, xk.m)) continue;
            const uids = [xi.m.uid, xj.m.uid, xk.m.uid];
            if (key(uids) === incKey) continue;
            const t = [xi, xj, xk];
            trios.push({ team: uids, score: score(t), rank: xi.r + xj.r + xk.r, runs: [] });
          }
        }
      }
      trios.sort((x, y) => (y.score - x.score) || (y.rank - x.rank));
      let used = 0;
      const incRuns = new Map(((a.incumbent && a.incumbent.runs) || []).filter((r) => r.k != null && (r.from || 1) === from).map((r) => [r.k, r]));
      const stop = () => !!(io.cancelled && io.cancelled());
      const play = async (team, k, at) => {
        used++;
        const r = await simulate(team, theme, at, seedOf(theme, k, salt));
        r.k = k;
        if (io.progress) io.progress({ used, budget: B });
        if (io.pause && used % 2 === 0) await io.pause();
        return r;
      };
      const incAt = async (k) => { if (!incRuns.has(k)) incRuns.set(k, await play(inc, k, from)); return incRuns.get(k); };
      const incValid = inc.length === U.TEAM && inc.every((u) => {
        if (skip.has(u)) return false;
        const m = G.getMon(u) || ((a.allMons || a.allowAnyInc) ? awayMons.get(u) : null);
        return m && (a.allMons || a.allowAnyInc || !UG.why(m));
      });
      const starts = [from].concat((a.starts || []).filter((x) => x !== from));
      const P = plan(B, incValid ? trios.length : 0, starts.length);
      const goal = a.goal === 'valueH' ? 'valueH' : 'floors';
      const metric = (r) => (goal === 'valueH' ? (r.ms > 0 ? (r.value || 0) / (r.ms / 3600000) : 0) : r.floors);
      const out = { theme, budget: B, plan: P, prior: a.prior || 'pgw', goal, candidates: cl.length, trios: trios.length, screened: [], finals: null, keep: true, why: '', used: 0, cancelled: false };
      const diff = (t) => { const d = t.runs.map((r) => metric(r) - metric(incRuns.get(r.k))); return d.length ? d.reduce((s, x) => s + x, 0) / d.length : -Infinity; };
      const otherStarts = [];
      try {
        if (!incValid) { out.why = '现队伍不完整或有队员不能派出'; return out; }
        let k = 0;
        if (P.M) {
          const semi = trios.slice(0, P.M);
          // 复赛：每组跑种子 0..s2-1；现队伍没跑过的种子要补（算进预算）；留够决赛（至少 2 次）和起点
          const reserve = Math.min(P.nF, 2) + P.nS;
          semiLoop: for (k = 0; k < P.s2 && !stop(); k++) for (const t of semi) {
            if (B - used - (incRuns.has(k) ? 1 : 2) < reserve) break semiLoop;
            await incAt(k);
            t.runs.push(await play(t.team, k, from));
          }
          // 复赛结果只在「比先验第一名多出一个合并标准误以上」时才改先验的排名：几次重放的差距多半是运气
          const dsOf = (t) => t.runs.map((r) => metric(r) - metric(incRuns.get(r.k)));
          const seOf = (d) => {
            if (d.length <= 1) return Infinity;
            const m = d.reduce((u, v) => u + v, 0) / d.length;
            return Math.sqrt(d.reduce((q, x) => q + (x - m) * (x - m), 0) / (d.length - 1) / d.length);
          };
          const lead = semi[0];
          const beats = semi.filter((t) => t !== lead && diff(t) - diff(lead) > Math.sqrt(Math.pow(seOf(dsOf(t)), 2) + Math.pow(seOf(dsOf(lead)), 2)));
          beats.sort((x, y) => diff(y) - diff(x));
          if (beats.length) semi.splice(semi.indexOf(beats[0]), 1), semi.unshift(beats[0]);
          const field = semi;
          out.screened = field.map((t) => ({ team: t.team, n: t.runs.length, diff: diff(t), mean: t.runs.reduce((s, r) => s + r.floors, 0) / Math.max(1, t.runs.length), rank: t.rank }));
          // 决赛：挑选没用过的种子 k..（若复赛在种子 k 中途停下，挑战者可能已跑过 k，需避开以防样本内偏差）
          const ch = semi[0], fin = { inc: [], ch: [], d: [] };
          const chSeen = new Set(ch.runs.map((r) => r.k));
          while (chSeen.has(k)) k++;
          while (!stop() && B - used - P.nS >= (incRuns.has(k) ? 1 : 2)) {
            const x = await incAt(k), y = await play(ch.team, k, from);
            fin.inc.push(x); fin.ch.push(y); fin.d.push(metric(y) - metric(x));
            k++;
          }
          const d = fin.d, n = d.length, mean = n ? d.reduce((s, x) => s + x, 0) / n : 0;
          const sd = n > 1 ? Math.sqrt(d.reduce((s, x) => s + (x - mean) * (x - mean), 0) / (n - 1)) : 0;
          const z = a.z != null ? +a.z : 1;
          const se = n > 1 ? sd / Math.sqrt(n) : Infinity, lo = n > 1 ? mean - z * se : -Infinity, lo95 = n > 1 ? mean - tCrit(n - 1) * se : -Infinity;
          const better = n > 1 && lo > 0;
          out.finals = { challenger: ch.team, n, mean, se: isFinite(se) ? se : null, lo: isFinite(lo) ? lo : null, z, at95: n > 1 && lo95 > 0, incAll: stats(fin.inc), chAll: stats(fin.ch), chRuns: fin.ch };
          out.keep = !better;
          const zt = z === 1 ? '减一个标准误' : '减 ' + z + ' 个标准误';
          const unit = goal === 'valueH' ? ' ₽/时' : ' 层';
          const fmt = (v) => (goal === 'valueH' ? Math.round(v) : v.toFixed(1));
          out.why = better ? '决赛 ' + n + ' 对平均多 ' + fmt(mean) + unit + '（' + zt + '还多 ' + fmt(lo) + unit + '）' : n < 2 ? '决赛次数不够，留现队伍' : '决赛 ' + n + ' 对差 ' + (mean >= 0 ? '+' : '') + fmt(mean) + unit + '（±' + fmt(se) + '），不显著，留现队伍';
        } else {
          // 没有别的合规组合：决赛的那份给现队伍接着往下跑
          while (!stop() && B - used - P.nS > 0) { while (incRuns.has(k)) k++; await incAt(k); }
          out.why = '没有别的合规组合';
        }
        // 起点：最终队伍在别的起点跑；每个起点用同一批种子对齐，每个至少 3 次才有意义（同时考虑高于与低于当前出发层的可达起点）
        const team = out.keep ? inc : out.finals.challenger;
        const reach = (stats(out.keep ? Array.from(incRuns.values()) : (out.finals ? out.finals.chRuns : [])) || { mean: from }).mean;
        const maxTry = Math.max(1, Math.floor(P.nS / 3));
        const higher = starts.slice(1).filter((x) => x > from && x <= reach).sort((x, y) => y - x);
        const lower = starts.slice(1).filter((x) => x < from).sort((x, y) => x - y);
        const pickS = [];
        for (let i = 0; pickS.length < maxTry && (i < higher.length || i < lower.length); i++) {
          if (i < higher.length) pickS.push(higher[i]);
          if (pickS.length < maxTry && i < lower.length) pickS.push(lower[i]);
        }
        const tryS = pickS.length ? pickS : starts.slice(1, 2);
        const nTry = Math.max(1, tryS.length);
        for (let i = 0; used < B && !stop(); i++) otherStarts.push(await play(team, 3000000 + Math.floor(i / nTry), tryS.length ? tryS[i % nTry] : from));
        return out;
      } finally {
        out.used = used;
        out.cancelled = stop();
        out.incRuns = Array.from(incRuns.values());
        out.team = out.keep ? inc : out.finals.challenger;
        // 每个起点：出发层用选中队伍在出发层的全部结果，别的起点用上面轮流跑的
        const here = out.keep ? out.incRuns : (out.finals ? out.finals.chRuns : []);
        if (out.finals) delete out.finals.chRuns;
        const rows = starts.map((s0) => Object.assign({ from: s0 }, stats((s0 === from ? here : []).concat(otherStarts.filter((r) => r.from === s0))))).filter((r) => r.n);
        rows.forEach((r) => {
          const min = r.ms / 60000, trips = Math.min(Math.max(1, a.left || 1), Math.max(1, a.slots || 1) * Math.ceil(Math.max(1, a.minutesLeft || 1440) / Math.max(1, min)));
          r.climbed = Math.max(0, r.mean - r.from + 1);
          r.perHour = r.climbed / (r.ms / 3600000);
          r.valueH = r.value / (r.ms / 3600000);
          r.trips = trips;
          r.total = trips * r.value;
        });
        out.starts = rows;
        // 推荐：今天剩下的探险合计带回最多的起点（优先能打过出发层的）；不到 3 次的起点只列出来，不拿来推荐
        const solid = rows.filter((r) => r.n >= 3);
        const passed = solid.filter((r) => r.mean > r.from);
        const candPick = passed.length ? passed : solid;
        out.pick = candPick.length ? candPick.slice().sort((x, y) => y.total - x.total)[0].from : from;
        // 选中的队伍里有正在别的探险队里的：要等它们回来（end = 那支探险队回来的时刻）
        out.waitFor = (out.team || []).filter((u) => awayMons.has(u)).map((u) => { const x = allAway.find((y) => y.m.uid === u); return x ? { uid: u, id: x.m.id, bay: x.bay, end: x.end } : null; }).filter(Boolean);
        awayMons = new Map();
      }
    }

    /* 仅针对已知队伍测算各可选起点的推荐层数（不做深度换队搜索，速度快） */
    async function underStarts(a, io) {
      need();
      io = io || {};
      const theme = a.theme, from = a.from || 1, salt = a.salt >>> 0, team = a.team || [];
      const per = Math.max(3, Math.min(6, Math.round(a.runsPerStart || 3)));
      const starts = [from].concat((a.starts || []).filter((x) => x !== from));
      const baseRuns = (a.baseRuns || []).filter((r) => (r.from || 1) === from);
      const stop = () => !!(io.cancelled && io.cancelled());
      const otherRuns = [];
      let used = 0;
      const reach = (stats(baseRuns) || { mean: from }).mean;
      const tryS = starts.slice(1).filter((x) => x <= Math.max(from, reach)).sort((x, y) => x - y);
      const totalRuns = tryS.length * per;
      try {
        for (let r = 0; r < per && !stop(); r++) {
          for (const s0 of tryS) {
            if (stop()) break;
            used++;
            const res = await simulate(team, theme, s0, seedOf(theme, 3000000 + r, salt));
            res.k = 3000000 + r;
            otherRuns.push(res);
            if (io.progress) io.progress({ used, total: totalRuns });
            if (io.pause && used % 2 === 0) await io.pause();
          }
        }
      } finally {
        awayMons = new Map();
      }
      const rows = starts.map((s0) => Object.assign({ from: s0 }, stats((s0 === from ? baseRuns : []).concat(otherRuns.filter((r) => r.from === s0))))).filter((r) => r.n);
      rows.forEach((r) => {
        const min = r.ms / 60000, trips = Math.min(Math.max(1, a.left || 1), Math.max(1, a.slots || 1) * Math.ceil(Math.max(1, a.minutesLeft || 1440) / Math.max(1, min)));
        r.climbed = Math.max(0, r.mean - r.from + 1);
        r.perHour = r.climbed / (r.ms / 3600000);
        r.valueH = r.value / (r.ms / 3600000);
        r.trips = trips;
        r.total = trips * r.value;
      });
      const solid = rows.filter((r) => r.n >= 3);
      const passed = solid.filter((r) => r.mean > r.from);
      const candPick = passed.length ? passed : solid;
      const pick = candPick.length ? candPick.slice().sort((x, y) => y.total - x.total)[0].from : from;
      return { starts: rows, pick, used, cancelled: stop() };
    }

/* ================= 每日整体规划 =================
     * 把今天剩下的 N 趟当成一个整体来分配，而不是一趟一趟地各自找最强队。
     *
     * 为什么要整体算：游戏里同一只宝可梦一天只能出发一次（Underground.why 的 "Déjà parti aujourd'hui"），
     * 而「逐趟最优」会为每一趟都挑同一批主力 —— 排到第二趟就没人了。
     * 更糟的是它的优先级是「这一趟的分数」，而不是「这一趟多拿到的东西」：
     * 明明某一趟的随机抽签能出传说晶洞（第 150 层以上每 2 次守卫判定都有一次机会），
     * 却因为另一趟眼前分高，把主力派了过去。
     *
     * 先生成候选并比较多次推演收益，再选择各洞互不冲突的队员并复核起点。
     * 最后仅用本地序号安排顺序和展示一组样本，不能推断服务器派发的随机值。
     * 权重顺序：普通 / 少见 / 稀有 / 传说 / 神奇糖果 / 化石 / 至尊（兼容旧六项）。
     */
    const PLAN_GOALS = {
      high81:[0,0,0,600,0,0],
      supreme:[1,6,60,600,0,0],
      legend: [1, 6, 60, 600, 0, 0],   // 传说优先（1 传说 ≈ 10 稀有）
      rare:   [1, 10, 500, 100, 0, 0], // 稀有优先（1 稀有 ≈ 5 传说，传说仍算分，用来打平）
      candy:  [1, 6, 60, 600, 500, 0], // 神奇糖果优先（糖果权重拉高，晶洞仍计分打平）
    };
    function planWeights(w, goal) {
      const def = PLAN_GOALS[goal] || PLAN_GOALS.legend;
      const read = (i, d) => (Array.isArray(w) && w[i] != null && w[i] !== '' && isFinite(+w[i]) && +w[i] >= 0 ? +w[i] : d);
      const active = def.map((d, i) => read(i, d));
      active.push(read(6,goal==='high81'?active[3]:goal==='supreme'?6000:active[3]*3));
      return active;
    }
    /* 计分：晶洞按权重累加，其余收益看模式——
     *   'tie'（默认）：折算成 0–0.45 的小数，永远小于半个「普通晶洞」，只用来在同分时挑更好的；
     *   'value'：碎片金币也算真金白银，允许为了它们牺牲一个低阶晶洞；
     *   'off'：完全不看。 */
    function planScoreOf(r, W, mode) {
      const g = (r && r.loot && Array.isArray(r.loot.geodes)) ? r.loot.geodes : [0, 0, 0, 0, 0];
      let v = 0;
      for (let i = 0; i < 4; i++) v += (g[i] || 0) * W[i];
      // 第七项是至尊晶洞。使用旧版六项配置时，仍按传说权重的三倍计算。
      v += (g[4] || 0) * W[6];
      const candy = (r.loot && r.loot.candy) || 0;
      v += candy * (W[4] || 0);
      const shards = (r.loot && r.loot.shards) || 0, money = (r.loot && r.loot.money) || 0;
      const fossils = Array.isArray(r.fossils) ? r.fossils.length : (+r.fossils || 0);
      v += fossils * (W[5] || 0);
      const plates = Array.isArray(r.plates) ? r.plates.length : 0;
      const floors = r?.from && r.floors < r.from ? 0 : Math.min(U.FLOORS || 1000, (r && r.floors) || 0);
      if (mode === 'value') {
        v += shards * 0.05 + money / 20000 + fossils * 1 + plates * 2 + floors * 0.002;
      } else if (mode !== 'off') {
        const tb = shards / 500 + money / 500000 + fossils * 0.4 + plates * 0.4 + floors / 800;
        v += 0.45 * (tb / (1 + tb));
      } else {
        v += floors * 0.0001;
      }
      return v;
    }

    // A simulation job contains plain Pokémon records and a seed, never a reference to the live page.
    async function runUGTrial(spec) {
      if(!loaded)throw Error('还没有同步存档');
      const {members,theme,from,seq}=spec;
      if(!Array.isArray(members)||members.length!==U.TEAM||members.some(m=>!m?.uid||!G.DEX[m.id]))throw Error('队伍成员不完整');
      if(typeof seq==='string')return sampledRun(members,theme,from,seq);
      if(!Number.isSafeInteger(seq)||seq<0)throw Error('无效的探险序号');
      const current=G.S.under,previous=current?.plates,extra=spec.blocked;
      let r;
      try{
        if(extra?.length&&current)current.plates={...previous,...Object.fromEntries(extra.map(k=>[k,1]))};
        r=await exactSimulate(members.map(m=>m.uid),theme,from,seq,members,spec.depthCap);
      }finally{
        if(extra?.length&&current)current.plates=previous;
      }
      // Only the planner uses this compact result. Avoid copying the whole map between independent workers.
      return {from:r.from,floors:r.floors,ms:r.ms,lost:r.lost,loot:r.loot,fossils:r.fossils,plates:r.plates,high81:r.geodeFloors.filter(x=>x.t>=3)};
    }
    async function batchUG(specs, io, tick) {
      if(!specs.length)return [];
      const assertRunning=()=>{if(io.cancelled?.())throw Error('已取消地下计算');};
      assertRunning();
      let reported=0;
      const notify=n=>{if(tick&&n>reported&&n<=specs.length){reported=n;tick(n);}};
      if(io.distribute&&specs.length>1){
        const result=await io.distribute(specs,notify);
        assertRunning();
        if(result){
          if(result.length!==specs.length||Array.from(result).some(r=>!r||!Number.isSafeInteger(r.floors)))throw Error('部分计算结果未返回');
          notify(specs.length);
          return result;
        }
      }
      const out=[];
      for(let i=0;i<specs.length;i++){
        assertRunning();
        out.push(await runUGTrial(specs[i]));
        notify(out.length);
        if(io.pause&&i%2===1)await io.pause();
      }
      assertRunning();
      return out;
    }

    // 队伍筛选与最终复核用不同的日样本。重新规划时不会把本地恰巧选中的那趟纳入复核。
    // 游戏 v0.6.33 起地下通道不再受昼夜影响；更早的版本里，一次计算必须完整落在同一昼夜时段内。
    const ugPeriod=()=>typeof ns.WEATHER?.nightHere==='function'?null:ns.DAYTIME.indexAt(new Date(G.time()));
    function ensurePeriod(day,phase){
      if(day!==UG.dayKey()||phase!==ugPeriod())throw Error('游戏日或昼夜时段已变化，请重新规划。');
    }
    const reviewSize = n => globalThis.PCCTripTime.count(n);
    const REVIEW_CHUNK = 48;
    const floorCache = new Map();
    const average = list => list.reduce((n,x)=>n+x,0)/Math.max(1,list.length);
    const quantile = (sorted,p) => sorted[Math.max(0,Math.ceil(sorted.length*p)-1)];
    const byNumber = (a,b)=>a-b;
    const reviewKey = (day,k) => 'cc.' + day + '.' + k;
    const trainingKey = (day,k) => 'pcc.pick.' + day + '.' + k;
    async function sampledRun(members,theme,from,key){
      const old=env.state.timers;
      env.state.timers=true;
      try{
        const r=await runUnderground(members,UG.themeOf(theme),from,key);
        if(!Number.isInteger(r?.floors)||r.floors<from-1||r.floors>U.FLOORS)throw Error('游戏返回的探险层数不完整，请先同步规则。');
        const steps=Math.max(r.end||0,r.at?.length?r.at[r.at.length-1]:r.steps||0);
        return {floors:r.floors,from,ms:(steps+1)*U.STEP_MS,lost:r.lost||null};
      }finally{env.state.timers=old;}
    }
    function summaryOf(list,day,from) {
      const levels=list.map(r=>r.floors), sorted=levels.slice().sort(byNumber);
      const n=list.length, p20=quantile(sorted,.20);
      const loot=list.map(r=>expectedLootOf(from,r.floors));
      const expected={
        geodes:Array.from({length:geodeTierCount()},(_,i)=>average(loot.map(r=>r.geodes[i]||0))),
        candy:average(loot.map(r=>r.candy||0)), shards:average(loot.map(r=>r.shards||0)),
        money:average(loot.map(r=>r.money||0)),fossils:average(loot.map(r=>r.fossils||0))
      };
      const mean=average(levels);
      return {n,day,from,levels,mean,median:(sorted[(n-1)>>1]+sorted[n>>1])/2,
        p10:quantile(sorted,.1),p20,p90:quantile(sorted,.9),min:sorted[0],max:sorted[n-1],
        passes:levels.filter(v=>v>=from).length, atLeast:levels.filter(x=>x>=p20).length,
        meanMs:average(list.map(r=>r.ms)),expected};
    }
    // 缓存不跨引擎载入。缓存键区分单位、形态与位置。按从小到大的序号取前缀，避免不同档位的结果互相污染。
    async function floorReview(a={},io={},members=null) {
      need();
      const day=UG.dayKey(),phase=ugPeriod(),from=Math.max(1,Math.floor(+a.from||1)),theme=a.theme,count=reviewSize(a.count);
      const away=members ? null : new Map(awayList().map(o=>[o.m.uid,o.m]));
      const mons=members || (a.uids||[]).map(u=>G.getMon(u)||away.get(u));
      if(!U.THEMES.some(t=>t.key===theme)||!UG.starts().includes(from))throw Error('主题或出发层尚未开放。');
      if(mons.length!==U.TEAM||mons.some(m=>!m)||new Set(mons.map(m=>m.uid)).size!==U.TEAM)throw Error('需要三名不同的可用队员。');
      if(new Set(mons.map(m=>G.beingOf(m))).size!==mons.length ||mons.some((m,i)=>mons.slice(0,i).some(t=>G.teamApart(t,m))))throw Error('请检查重复队员和单队 Mega 限制。');
      const key=JSON.stringify([day,phase,theme,from,mons.map(m=>[m.uid,m.id,m.rank,m.level,!!m.shiny])]);
      let list=floorCache.get(key);
      if(!list){
        if(floorCache.size>=64){
          let stale=null;
          for(const bucket of floorCache.values())if(!stale||stale.touched>bucket.touched)stale=bucket;
          // 最多保留近期的 64 个队伍/形态/起点组合。换存档仍全部失效。
          floorCache.delete(stale.cacheKey);
        }
        list=[];list.cacheKey=key;floorCache.set(key,list);
      }
      list.touched=Date.now();
      // 每批完成且校验通过后才写入缓存。取消保留早先完整批次，故障回退不重复整轮。
      const guard=()=>{
        if(io.cancelled?.())throw Error('已停止层数复核');
        ensurePeriod(day,phase);
      };
      guard();
      if(list.length)io.progress?.({used:Math.min(count,list.length),total:count});
      while(list.length<count){
        guard();
        const start=list.length,size=Math.min(REVIEW_CHUNK,count-start);
        const todo=Array.from({length:size},(_,i)=>({members:mons,theme,from,seq:reviewKey(day,start+i)}));
        const add=await batchUG(todo,io,i=>io.progress?.({used:start+i,total:count}));
        guard();
        if(add.length!==size||add.some(x=>!x||x.from!==from||x.floors<from-1||x.floors>U.FLOORS||!Number.isFinite(x.ms)||x.ms<0))throw Error('复核样本返回不完整，请重算。');
        if(list.length===start)list.push(...add);
        if(list.length<count&&io.pause)await io.pause();
      }
      guard();
      return summaryOf(list.slice(0,count),day,from);
    }


    // 只在沙盒里准备形态选项。保留个体 uid，配队时和消耗的石头一起去重。
    function formChoices(m, change) {
      const M=ns.Mega;
      const out=[{m,from:m.id,action:null}];
      if(!change || !M?.open?.()) return out;
      const add=(id,kind,key)=>{
        const action={kind,key,uid:m.uid,shiny:!!m.shiny,from:m.id,to:id};
        out.push({m:{...m,id},from:m.id,action});
      };
      const old=M.byMega?.[m.id];
      if(old) {
        if(!M.homeOf&&!M.unwhy(m)) add(ns.FORMS.baseOf(m.id),'off',old.key);
      } else if(!G.isMegaMon(m)) {
        for(const gem of M.gemsFor(m.id)) if(M.ready(gem.key,!!m.shiny)>0 && !M.why(m,gem.key,!!m.shiny)) add(gem.mega,'on',gem.key);
      }
      return out;
    }
    // 固定队员及其实际/拟定形态，对所有已开放的起点使用同一组复核样本。
    async function compareStarts(a={},io={}){
      need();
      const day=UG.dayKey(),phase=ugPeriod(),starts=UG.starts().slice().sort((a,b)=>a-b),count=reviewSize(a.count);
      const ids=a.uids||[], endForms=a.forms||[], selected=[];
      if(ids.length!==U.TEAM)throw Error('请选满三名队员。');
      const away=new Map(awayList().map(x=>[x.m.uid,x.m]));
      for(const [index,id] of ids.entries()){
        const m=G.getMon(id)||away.get(id);
        if(!m)throw Error('队伍成员已变化，请重新选择。');
        if(!endForms.length||m.id===endForms[index])selected.push(m);
        else{
          const found=formChoices(m,true).find(x=>x.m.id===endForms[index]);
          if(!found)throw Error('石头或形态已变化，请重新规划。');
          selected.push(found.m);
        }
      }
      const out=[],total=starts.length*count;
      for(const from of starts){
        if(io.cancelled?.())throw Error('已停止起点复核');
        const notify=used=>io.progress?.({stage:'第 '+from+' 层',used:count*out.length+used,total});
        const review=await floorReview({theme:a.theme,from,count},
           {...io,progress:p=>notify(p.used)},selected);
        notify(count);
        out.push(review);
      }
      ensurePeriod(day,phase);
      return {day,theme:a.theme,count,results:out,parallel:io.parallel||1,fallback:!!io.fallback};
    }


    async function underPlan(a={},io={}) {
      need();
      const phase=ugPeriod();
      const u=G.S.under||{}, n0=Number.isInteger(u.n)?u.n:0, left=UG.left(), perDay=UG.perDay(), day=UG.dayKey();
      const sent=perDay-left, bad=why=>({ok:false,why,runs:0,slots:[],left,sent,perDay});
      if(!UG.unlocked())return bad('尚未取得森林徽章。');
      if(!left)return bad('今日探险次数已用完。');
      const skip=new Set(a.skip||[]), exc=new Set(a.except||[]), occupied=new Set((u.slots||[]).map(x=>x.bay??0));
      const allowed=U.THEMES.map(t=>t.key).filter(k=>!skip.has(k));
      const board=(a.bays||[]).filter((x,i,l)=>x&&!x.busy&&Number.isInteger(x.bay)&&x.bay>=0&&x.bay<UG.slotsMax()&&!occupied.has(x.bay)&&
        allowed.includes(x.theme)&&u.next?.[x.bay]===x.theme&&l.findIndex(q=>q?.bay===x.bay)===i).slice(0,4);
      if(!board.length)return bad('没有符合筛选条件的空闲坑洞。不会改派被排除的主题。');
      // 游戏的派遣资格检查会初始化糖果工厂，仅在副本中查询。
      const eligible=onCopy(()=>G.allMons().filter(m=>!exc.has(m.uid)&&!UG.why(m)).map(m=>m.uid));
      const approved=new Set(eligible),pool=G.allMons().filter(m=>approved.has(m.uid));
      const limitDay=Number.isSafeInteger(a.tripCap)&&a.tripCap>0?Math.min(perDay,a.tripCap):perDay;
      const remaining=Math.min(left,Math.max(0,limitDay-sent));
      if(!remaining)return bad('已达到自动派遣的每日上限。');
      const count=Math.min(remaining,Math.floor(pool.length/U.TEAM));
      if(!count)return bad('不足三名可派队员，检查保留主力、今日出场和寄养状态。');
      const runs=Math.min(count,board.length,Math.max(1,Math.floor(+a.runs||left)));
      const starts=UG.starts().slice().sort((x,y)=>x-y);
      const goal=a.pricing==='balanced'?'balanced':a.goal||'legend';
      const weights=planWeights(a.weights,goal), mode=a.lootMode||'tie';
      const score=r=>{
        if(goal!=='balanced')return planScoreOf(r,weights,mode);
        const loot=r.loot;
        return (loot.shards||0)+(loot.geodes||[]).reduce((s,v,i)=>s+v*(U.GEM_PRICE[i]||0)*.5,0)+20*(loot.candy||0)+(loot.money||0)/1500;
      };
      const meanLoot=r=>expectedLootOf(r.from,r.floors);
      const local72=!!C.SOLO&&!a.online;
      const highPass81=local72&&a.stableDay!==false&&['legend','supreme','high81'].includes(goal);
      const lookAhead82=highPass81&&['adaptive','auto'].includes(a.reserveMode||'adaptive')&&
        (weights[3]>0||weights[6]>0)&&!a.continue81;
      const val=r=>{
        if(local72)return score(r);
        const e=meanLoot(r);
        const avg=score({loot:e,fossils:e.fossils,floors:r.floors,from:r.from});
        return score(r)*.93+.07*avg;
      };
      // 同一人可有多个候选形态，但一天内至多出现一次。绝不把尚未归还的石头当作库存。
      // 最后一趟不再需要为其他队伍预留成员。采用 1.38.4.2 的分轮选层，在联网条件下以平均收益选择队伍和起点。
      const lastTrip=!!a.online && count===1 && (+a.budget||240)>=120;
      // 综合目标默认多预留后续主力。高阶、糖果、自定义目标默认优先已知坑洞。
      const adaptive=!!a.online&&count>1&&a.reserveMode==='adaptive';
      const visible=a.reserveMode==='visible';
      const steady=!adaptive&&!visible&&!!a.online&&!lastTrip&&(a.reserveMode==='day'||(a.reserveMode!=='current'&&goal==='balanced'));
      const forms=pool.flatMap(m=>formChoices(m,a.allowMega===true));
      const perTheme=new Map();
      function ranked(theme) {
        if(!perTheme.has(theme)){
          const guards=UG.guardsOf(theme), wild=wildSample(theme);
          const list=forms.map(f=>({...f,...monScoreFor(theme,guards,wild,f.m)})).sort((x,y)=>y.v-x.v);
          perTheme.set(theme,list);
        }
        return perTheme.get(theme);
      }
      const canJoin=(members,x)=>!members.some(y=>x.m.uid===y.m.uid||G.beingOf(x.m)===G.beingOf(y.m)||G.teamApart(x.m,y.m));
      const indices=new Map();
      function rankIndex(theme){
        if(!indices.has(theme))indices.set(theme,new Map(ranked(theme).map(x=>[x.m.uid+'@'+x.m.id,x])));
        return indices.get(theme);
      }
      function quick(team){
        const weak=team[0].against.map((_,i)=>Math.max(...team.map(z=>z.against[i])));
        const predict=average(team.map(z=>z.power))+(weak.length?15.32*Math.min(...weak):0);
        return Math.max(5,Math.min(380,Math.round(predict)));
      }
      function crew(team) {
        const changes=team.map(x=>x.action).filter(Boolean).sort((x,y)=>Number(x.kind==='on')-Number(y.kind==='on'));
        const stones=changes.filter(x=>x.kind==='on').map(x=>x.key+'|'+Number(x.shiny));
        return {team,ids:team.map(x=>x.m.uid),stones,changes,potential:quick(team),
          key:team.map(x=>x.m.uid+'@'+x.m.id).join(','),quality:team.reduce((v,x)=>v+x.v,0)*guardSafetyOf(team,.35)};
      }
      const fits=(c,ids,stones)=>!c.ids.some(id=>ids.has(id))&&!c.stones.some(k=>{
        const [key,v]=k.split('|');return (stones.get(k)||0)>=ns.Mega.ready(key,v==='1');
      });
      function union(state,c){
        const ids=new Set(state.ids),stones=new Map(state.stones);
        c.ids.forEach(id=>ids.add(id));c.stones.forEach(k=>stones.set(k,(stones.get(k)||0)+1));
        return {ids,stones};
      }
      const fresh=()=>({ids:new Set(),stones:new Map()});
      // 后续坑洞的实际主题会在派出后才出现。先为余下次数预留合法队伍，按已知的下轮主题或均衡轮换的假设估值。
      const futureN=count-runs, possible=[...new Set([...(u.slots||[]).map(s=>u.next?.[s.bay]).filter(k=>allowed.includes(k)),...allowed.filter(k=>!board.some(b=>b.theme===k)),...allowed])];
      const announced=adaptive?(u.slots||[]).slice().sort((a,b)=>a.end-b.end).map(s=>u.next?.[s.bay]).filter(k=>allowed.includes(k)):[];
      const active=board.map(b=>({...b,choices:[]}));
      const future=Array.from({length:futureN},(_,i)=>({bay:null,theme:announced[i]||possible[(i+n0-announced.length)%possible.length],future:true,choices:[]}));
      const rows=[...active,...future];
      const add=(row,team)=>{
        if(team.length!==U.TEAM || team.some((x,i)=>!canJoin(team.slice(0,i),x)))return;
        const c=crew(team), key=c.ids.map((id,i)=>id+'@'+team[i].m.id).sort().join('|');
        if(!row.choices.some(v=>v.set===key))row.choices.push({...c,set:key});
      };
      const addDraft=(order,style)=>{
        const taken=fresh(), teams=order.map(()=>[]);
        const lists=order.map(row=>{
          const list=ranked(row.theme).slice();
          if(style===1)list.sort((x,y)=>y.p*y.g-x.p*x.g);
          if(style===2)list.sort((x,y)=>y.p*y.w-x.p*x.w);
          return list;
        });
        const fill=i=>{
          const t=teams[i],q=lists[i].find(x=>!taken.ids.has(x.m.uid)&&canJoin(t,x)&&
             (x.action?.kind!=='on'||!taken.stones.has(x.action.key+'|'+Number(x.m.shiny))));if(!q)return;
          taken.ids.add(q.m.uid);if(q.action?.kind==='on')taken.stones.set(q.action.key+'|'+Number(q.m.shiny),1);
          t.push(q);
        };
        if(style===0)for(let j=0;j<U.TEAM;j++)order.forEach((_,i)=>fill(i));
        else order.forEach((_,i)=>{for(let j=0;j<U.TEAM;j++)fill(i)});
        order.forEach((row,i)=>add(row,teams[i]));
      };
      const reserve=[...active.slice(0,runs),...future];
      addDraft(reserve,0);addDraft(reserve,1);addDraft([...reserve].reverse(),2);
      if(runs<active.length)for(const b of active.slice(runs))addDraft([b,...future],0);
      for(const row of rows){
        const list=ranked(row.theme), byStat=list.slice().sort((a,b)=>b.power-a.power);
        const top=lastTrip?list.slice(0,14):[...new Set([...list.slice(0,14),...byStat.slice(0,10)])];
        const comps=[];
        for(let i=0;i<top.length;i++)for(let j=i+1;j<top.length;j++){
          const pair=[top[i],top[j]];if(!canJoin([top[i]],top[j]))continue;
          for(let k=j+1;k<top.length;k++)if(canJoin(pair,top[k]))comps.push(crew([...pair,top[k]]));
        }
        comps.sort((x,y)=>y.quality-x.quality);
        if(comps.length){
          add(row,comps[0].team);
          const stable=comps.reduce((a,b)=>b.potential>a.potential?b:a);
          if(!lastTrip)add(row,stable.team);
        }
        if(steady&&!row.future&&comps.length>1){
          const choices=ranked(row.theme),alts=[];
          for(const z of choices.slice().sort((x,y)=>y.p*y.w-x.p*x.w)){
            if(canJoin(alts,z))alts.push(z);
            if(alts.length===3)break;
          }
          add(row,alts);
        }
        if(lastTrip){
          for(const by of [x=>x.p*Math.pow(1.22,G.rankOf(x.m)),x=>x.p*x.w,x=>x.p*x.g]){
            const team=[];
            for(const z of list.slice().sort((x,y)=>by(y)-by(x))) {
              if(canJoin(team,z))team.push(z);
              if(team.length===U.TEAM)break;
            }
            add(row,team);
          }
        }
        if(a.allowMega){
          // 特别比较保留两位不同的超级领队、解除其中一位后同队、给普通个体装备可用石头。
          for(const kind of ['off','on']){
            const alt=comps.find(c=>c.changes.some(q=>q.kind===kind));
            if(alt)add(row,alt.team);
          }
          const leads=list.filter(x=>!x.action&&ns.Mega?.byMega?.[x.m.id]).slice(0,3);
          for(const lead of leads){
            const other=list.find(x=>x.action?.kind==='off'&&x.m.uid!==lead.m.uid&&canJoin([lead],x));
            if(other){const more=list.find(x=>canJoin([lead,other],x));if(more)add(row,[lead,other,more]);}
          }
        }
        for(const team of comps){if(row.choices.length>=12)break;add(row,team.team);}
        if(!row.choices.length){
          const t=[];for(const x of list)if(canJoin(t,x)){t.push(x);if(t.length===3)break;}add(row,t);
        }
      }
      // 候选搜索和定队后的起点评估分别计数。多次期望下，每个已开放起点使用相同的日样本。
      let used=0, reviewUsed=0, sequenceUsed=0, teamUsed=0;
      const reviewN=reviewSize(a.reviewCount);
      const matrixReserve=runs*runs*starts.length, futureReserve=futureN*starts.length;
      const minScreen=6*active.length+futureN;
      const searchLimit=Math.max(matrixReserve+futureReserve+minScreen,Math.min(540,Math.floor(+a.budget||240)));
      let budget=searchLimit+reviewN*runs*(a.online?starts.length:1);
      const space=searchLimit-matrixReserve-futureReserve;
      const screenLimit=lastTrip ? Math.min(Math.max(minScreen,space-76),36*active.length) :
        Math.max(minScreen,Math.floor(space*(steady?(runs<=2 ? .56 : .82):(runs<=2 ? .46 : .67))));
      const stop=()=>!!io.cancelled?.(),memo=new Map();
      const estimated=r=>{
        const e=meanLoot(r);
        return score({loot:e,fossils:e.fossils,floors:r.floors,from:r.from});
      };
      function riskScore(values) {
        const by=values.slice().sort(byNumber);
        return .90*average(values)+.10*quantile(by,.20);
      }
      // 联网时，不让某个起点恰好遇到的几次好路线压倒同队其余证据。
      // 同一起点保留原始样本，其余起点仅作为先验。跳过较高起点一进门就失败的样本，避免抬高低层收益。
      function estimateStarts(byFrom) {
        const all=[...byFrom.values()].flat(),stats=new Map();
        for(const [from,same] of byFrom){
          if(!same.length)continue;
          const own=same.map(estimated), base=riskScore(own);
          const other=all.filter(z=>z.from!==from&&(z.from<from||z.floors>=z.from+9));
          const smooth=other.map(z=>estimated({from,floors:z.floors}));
          const evidence=Math.min(steady?18:10,smooth.length);
          const combine=a.online&&evidence ? Math.min(steady ? .80 : .40,evidence/(same.length+evidence)) : 0;
          const score=base*(1-combine)+(combine?riskScore(smooth)*combine:0);
          stats.set(from,{score,own:base,other:smooth.length});
        }
        return stats;
      }
      const bestAtDepth=new Map();
      function depthScore(floors){
        if(!bestAtDepth.has(floors)){
          // 根据该次到达的层数比较可开放起点的整体潜力，不取一条路线的单次随机奖励。
          const a=starts.map(from=>estimated({from,floors}));
          bestAtDepth.set(floors,Math.max(...a));
        }
        return bestAtDepth.get(floors);
      }
      const token=(row,c,from,seq)=>JSON.stringify([c.key,from,seq,row.theme]);
      async function prepare(calls,label){
        ensurePeriod(day,phase);
        const jobs=new Map();
        for(const [row,c,from,seq] of calls){
          const key=token(row,c,from,seq);
          if(!memo.has(key)&&!jobs.has(key))jobs.set(key,{members:c.team.map(x=>x.m),theme:row.theme,from,seq});
        }
        if(!jobs.size)return;
        if(used+jobs.size>searchLimit)throw Error('超出搜索预算，请调整计算量。');
        const values=await batchUG([...jobs.values()],io,i=>io.progress?.({stage:label,used:used+teamUsed+reviewUsed+sequenceUsed+i,budget,parallel:io.parallel||1}));
        let idx=0;for(const key of jobs.keys())memo.set(key,values[idx++]);
        used+=jobs.size;
      }
      async function simulateOption(row,c,from,seq,label){
        if(stop())throw Error('已停止规划');
        const key=token(row,c,from,seq);
        if(!memo.has(key))await prepare([[row,c,from,seq]],label);
        return memo.get(key);
      }
      const fp=Math.min(4,Math.max(1,Math.floor(screenLimit/(rows.length*(steady?4:3)))));
      const limit=lastTrip?Math.min(12,Math.max(6,Math.floor(screenLimit/(3*active.length)))) :
        Math.min(12,Math.max(6,Math.floor((screenLimit-futureN*fp)/(active.length*(screenLimit>=active.length*12+futureN*fp?2:1)))));
      const futureSlots=Math.max(1,Math.min(fp,Math.floor((screenLimit-limit*active.length)/Math.max(1,futureN))));
      // 不同洞常常看中同样的几只主力。模拟让其他洞先选，给本洞补上不冲突的候选。
      // 所有候选仍使用同一批路线和原搜索预算，不放宽可用性和装卸条件。
      if(runs>1){
        const freeTeam=(row,taken,strength)=>{
          const list=ranked(row.theme),team=[];
          for(const x of strength ? list.slice().sort((a,b)=>b.p-a.p) : list){
            if(taken.ids.has(x.m.uid)||!canJoin(team,x))continue;
            if(x.action?.kind==='on'){
              const key=x.action.key+'|'+Number(x.m.shiny);
              if((taken.stones.get(key)||0)>=ns.Mega.ready(x.action.key,!!x.m.shiny))continue;
            }
            team.push(x);if(team.length===U.TEAM)break;
          }
          return team;
        };
        const heads=['quality','potential'].map(field=>new Map(active.map(r=>
          [r,r.choices.reduce((v,c)=>!v||c[field]>v[field]?c:v,null)])));
        for(const row of active){
          const others=active.filter(x=>x!==row).slice(0,runs-1);
          let insertAt=Math.min(5,limit-2);
          for(const leaders of heads){
            let reserved=fresh();
            for(const q of others){
              const first=leaders.get(q);
              const members=first&&fits(first,reserved.ids,reserved.stones)?first.team:freeTeam(q,reserved,false);
              if(members.length===U.TEAM)reserved=union(reserved,crew(members));
            }
            const viable=c=>fits(c,reserved.ids,reserved.stones);
            if(row.choices.slice(0,limit).filter(viable).length>=2)continue;
            for(const power of [true,false]){
              if(insertAt>=limit)break;
              const team=freeTeam(row,reserved,power);
              if(team.length!==U.TEAM)continue;
              add(row,team);
              const key=team.map(x=>x.m.uid+'@'+x.m.id).sort().join('|');
              const index=row.choices.findIndex(c=>c.set===key);
              if(index<0||index<=insertAt)continue;
              const chosen=row.choices.splice(index,1)[0];
              row.choices.splice(insertAt++,0,chosen);
            }
          }
        }
      }
      // 上次的预留只作为提名，重新检查在库、保留、形态、队员限制和石头。
      let carried82=0;
      if(lookAhead82&&Array.isArray(a.carry82)){
        for(const row of rows){
          const cap=row.future?futureSlots:limit;
          if(cap<2)continue;
          const pos=row.future?runs+future.indexOf(row):0;
          const options=a.carry82.filter(x=>x.runN>=n0&&x.runN<n0+count)
            .sort((x,y)=>Number(y.themes?.includes(row.theme))-Number(x.themes?.includes(row.theme))||
              Math.abs(x.runN-n0-pos)-Math.abs(y.runN-n0-pos));
          for(const candidate of options){
            const team=candidate.team.map(x=>rankIndex(row.theme).get(x.uid+'@'+x.id));
            if(team.length!==U.TEAM||team.some((x,k)=>!x||!canJoin(team.slice(0,k),x)))continue;
            const c=crew(team);
            if(!fits(c,new Set(),new Map()))continue;
            const old=row.choices.findIndex(z=>z.key===c.key);
            const target=Math.min(row.future?1:2,cap-1);
            if(old<0||old>target){
              if(old>=0)row.choices.splice(old,1);
              row.choices.splice(target,0,c);
            }
            carried82++;
            break;
          }
        }
      }
      for(const row of rows) row.choices=row.choices.slice(0,row.future?futureSlots:limit);
      let changesTested=0;
      const all=rows.flatMap(row=>row.choices.map(c=>({row,c})));
      // 首轮全部上场，再给每个洞保留同样多的候选。每轮完整跑完，避免列表靠前者多跑、靠后者少跑。
      const lastSeed=i=>10000000+(n0%1000000)*32+i;
      async function screenBatch(batch,rep){
        const from=!lastTrip&&rep%2===1&&starts.includes(25)?25:1;
        const seq=lastTrip?lastSeed(rep):trainingKey(day,rep);
        await prepare(batch.map(({row,c})=>[row,c,from,seq]),'比较队伍与形态');
        for(const {row,c} of batch){
          const r=memo.get(token(row,c,from,seq));
          if(!rep&&c.changes.length)changesTested++;
          (c.samples??=[]).push(steady?depthScore(r.floors):estimated(r));
          const prior=steady?depthScore(c.potential):estimated({from:1,floors:c.potential});
          const weight=!lastTrip&&c.team.every(x=>x.m.level>=90&&x.p>1500) ? (steady ? .65 : 1) : 0;
          c.rank=(riskScore(c.samples)*c.samples.length+weight*prior)/(c.samples.length+weight);
        }
      }
      await screenBatch(all,0);
      for(let rep=1;rep<(lastTrip?3:6);rep++){
        const k=Math.floor((screenLimit-used)/active.length);
        if(k<2)break;
        const selected=active.flatMap(row=>row.choices.filter(c=>c.samples.length===rep)
          .sort((x,y)=>y.rank-x.rank).slice(0,k).map(c=>({row,c})));
        await screenBatch(selected,rep);
      }
      // 样本不足的备选保留供全日分配兜底，但不让一次高分轻易挤掉已经过复核的队伍。
      for(const row of active) {
        const n=Math.max(1,...row.choices.map(c=>c.samples.length));
        if(n>1)for(const c of row.choices)if(c.samples.length<n)c.rank*=.90;
      }

      // 按天分配个体。搜索时携带完整用过的 UID 和石头计数，并保留每一条可行的整日初选。
      let beam=[{...fresh(),slots:[],priority:0,now:0}];
      function take(state,row,c){
        return {...union(state,c),slots:state.slots.concat({row,c}),now:state.now+Number(!row.future),
          priority:state.priority+c.rank*(row.future ? (visible ? 0 : steady ? .80 : .48) : 1)};
      }
      let present=[];
      for(let i=0;i<rows.length;i++){
        if(i===active.length)present=beam.filter(x=>x.now===runs);
        const row=rows[i],next=[];
        for(const st of beam){
          if(row.future || st.now+active.length-i>runs)next.push(st);
          if(!row.future && st.now>=runs)continue;
          for(const c of row.choices)if(fits(c,st.ids,st.stones))next.push(take(st,row,c));
        }
        const buckets=new Map();
        for(const st of next){
          const k=st.now+'|'+st.slots.length;
          if(!buckets.has(k))buckets.set(k,[]);
          buckets.get(k).push(st);
        }
        beam=[...buckets.values()].flatMap(q=>q.sort((x,y)=>y.priority-x.priority).slice(0,60));
        if(!beam.length)break;
      }
      // 固定预留名单容易让主力被尚未刷出的主题占住。先保留每种完整本轮组合，
      // 再从剩下的人按主题轮流补足未来队，允许替换假设的队员，仍然校验整天的石头和 UID。
      const costOf=c=>c.changes.length;
      const remainingValue=(list,row)=>{
        const a=ranked(row.theme);
        const ref=row.choices.filter(c=>c.samples?.length);
        if(!ref.length||!a.length)return 0;
        const power=t=>t.reduce((v,x)=>v+Math.sqrt(Math.max(1,x.v)),0);
        const base=average(ref.map(x=>x.rank));
        const ratio=power(list)/Math.max(1,average(ref.map(c=>power(c.team))));
        return base*Math.max(.20,Math.min(1.6,ratio));
      };
      function fillRemaining(st,order,concentrate=false,targets=future){
        const taken={ids:new Set(st.ids),stones:new Map(st.stones)}, groups=order.map(()=>[]);
        for(let step=0;step<U.TEAM*order.length;step++){
          const i=concentrate?Math.floor(step/U.TEAM):step%order.length;
          const t=groups[i];
          const found=ranked(order[i].theme).find(x=>{
            if(taken.ids.has(x.m.uid)||!canJoin(t,x))return false;
            const a=x.action;
            return a?.kind!=='on'||(taken.stones.get(a.key+'|'+Number(a.shiny))||0)<ns.Mega.ready(a.key,!!a.shiny);
          });
          if(!found)continue;
          taken.ids.add(found.m.uid);t.push(found);
          if(found.action?.kind==='on'){
            const key=found.action.key+'|'+Number(found.action.shiny);
            taken.stones.set(key,(taken.stones.get(key)||0)+1);
          }
        }
        let next=st;
        for(const row of targets){
          const team=groups[order.indexOf(row)];
          if(team.length!==U.TEAM)continue;
          const c=crew(team);
          c.rank=steady ? .35*remainingValue(team,row)+.65*depthScore(c.potential)
            : .5*remainingValue(team,row)+.5*estimated({from:1,floors:c.potential});
          if(fits(c,next.ids,next.stones))next=take(next,row,c);
        }
        return next;
      }
      for(const st of present){
        beam.push(fillRemaining(st,future));
        if(future.length>1)beam.push(fillRemaining(st,future.slice().reverse()));
        if(adaptive&&future.length>1){
          beam.push(fillRemaining(st,future,true));
          beam.push(fillRemaining(st,future.slice().reverse(),true));
        }
      }
      // 防止有限束宽丢失一套能用满当天次数的解。
      for(let k=0;k<3;k++){
        let st={...fresh(),slots:[],priority:0,now:0};
        for(const row of reserve){
          const c=row.choices[k]||row.choices[0];
          if(c&&fits(c,st.ids,st.stones))st=take(st,row,c);
        }
        if(st.now)beam.push(st);
      }
      // 各种预留强度只负责提名。复核时当天所有未出发趟次按同一个收益目标累加。
      let strategy=null;
      async function compareDay(incumbent){
        const valid=beam.filter(b=>b.now===incumbent.now&&b.slots.length===incumbent.slots.length);
        const n=incumbent.now, tail=incumbent.slots.length-n;
        const briefN=reviewN>=192?8:reviewN>=96?6:4;
        const confirmN=reviewN>=512?36:reviewN>=192?24:reviewN>=96?16:12;
        const nowOf=st=>st.slots.filter(x=>!x.row.future);
        const tailOf=st=>st.slots.filter(x=>x.row.future);
        const cost=st=>st.slots.reduce((v,x)=>v+x.c.changes.length,0);
        const sig=({c,row})=>row.bay+'/'+row.theme+'/'+c.key;
        const primary=(from,f)=>earn(expectedLootOf(from,f),f<from?0:f);
        const sum=xs=>xs.reduce((v,x)=>v+x,0);
        const groups=new Map();
        // 相同的队伍、主题和排列复用样本。预选、确认和最终逐起点复核使用不同随机序列。
        function register(item){
          const key=item.row.theme+'|'+item.c.key;
          if(!groups.has(key))groups.set(key,{members:item.c.team.map(z=>z.m),theme:item.row.theme,key});
          return groups.get(key);
        }
        async function runJobs(jobs,label){
          const values=[];
          budget+=jobs.length;
          for(let i=0;i<jobs.length;i+=REVIEW_CHUNK){
            ensurePeriod(day,phase);
            const part=jobs.slice(i,i+REVIEW_CHUNK);
            const out=await batchUG(part,io,k=>io.progress?.({stage:label,used:used+teamUsed+k,budget,parallel:io.parallel||1}));
            if(out.length!==part.length||out.some((r,j)=>r.from!==part[j].from||r.floors<r.from-1||r.floors>U.FLOORS))throw Error('全天比较结果不完整，请重新规划。');
            values.push(...out);teamUsed+=out.length;
          }
          ensurePeriod(day,phase);
          return values;
        }
        async function trialStarts(){
          const due=[...groups.values()].filter(g=>!g.hint);
          const jobs=due.flatMap(g=>Array.from({length:briefN},(_,i)=>({
            members:g.members,theme:g.theme,from:1,seq:'pcc.all.'+day+'.start.'+i
          })));
          const outcomes=await runJobs(jobs,'比较各队深层晶洞收益');
          due.forEach((g,j)=>{
            const trial=outcomes.slice(j*briefN,(j+1)*briefN);
            g.hint=starts.map(from=>({from,score:average(trial.map(z=>primary(from,z.floors)))}))
              .sort((a,b)=>b.score-a.score||a.from-b.from)[0];
          });
        }
        // 先用相同数量的路线校准本轮，不用某个队恰好掉落的单次晶洞。
        for(const st of valid)nowOf(st).forEach(register);
        await trialStarts();
        const proposals=valid.map(st=>{
          const now=nowOf(st),later=tailOf(st),scores=now.map(x=>register(x).hint.score);
          return {st,now,later,key:now.map(sig).sort().join(';'),cost:cost(st),
            current:sum(scores),peak:Math.max(...scores),after:sum(later.map(x=>x.c.rank))};
        });
        const names=new Map();
        function nominate(name,measure){
          const chosen=proposals.reduce((a,b)=>{
            const diff=measure(b)-measure(a);
            return diff>1e-8||Math.abs(diff)<=1e-8&&(b.current>a.current||b.current===a.current&&b.cost<a.cost)?b:a;
          });
          if(!names.has(chosen.key))names.set(chosen.key,{...chosen,labels:[]});
          names.get(chosen.key).labels.push(name);
        }
        nominate('本轮优先',p=>p.current);
        nominate('集中主力',p=>p.peak);
        if(tail){
          for(const [title,ratio] of [['轻度预留',.2],['兼顾后续',.48],['多留主力',.8],['全天等权',1]])
            nominate(title,p=>p.current+p.after*ratio);
        }
        // 保留原版初筛赢家，防止少量深层样本误排。相同本轮合并，后续会按同一规则重新配队。
        nominate('基础方案',p=>p.st===incumbent?1:0);
        // 预留比例相同结论时也给不同的本轮配队一次独立挑战机会。
        if(names.size===1&&proposals.some(p=>!names.has(p.key))){
          nominate('本轮候补',p=>names.has(p.key)?-Infinity:p.current);
        }
        const plans=[...names.values()];
        const known=announced.slice(0,tail);
        const scenarios=tail>known.length?Math.min(3,possible.length):1;
        const patterns=Array.from({length:scenarios},(_,j)=>Array.from({length:tail},(_,i)=>
          known[i]||possible[(n0+i-known.length+Math.floor(j*possible.length/scenarios))%possible.length]));
        for(const p of plans){
          const locked=p.now.reduce((v,x)=>take(v,x.row,x.c),{...fresh(),slots:[],now:0,priority:0});
          p.lines=patterns.map((themes,j)=>{
            const rows=themes.map(theme=>({theme,future:true,bay:null,choices:future.find(x=>x.theme===theme)?.choices||[]}));
            // 重建剩余名单。按主题轮流取人和逐队取满都试；不能补全时退回已有的合法名单。
            const options=[p.later.map((x,i)=>({row:rows[i],c:x.c}))];
            for(const reverse of [false,true])for(const fill of [false,true]){
              const path=reverse?rows.slice().reverse():rows;
              const z=fillRemaining(locked,path,fill,rows);
              if(z.slots.length===n+tail)options.push(tailOf(z));
            }
            const potential=t=>sum(t.map(({row,c})=>{
              const byId=rankIndex(row.theme);
              const members=c.team.map(x=>byId.get(x.m.uid+'@'+x.m.id));
              return members.every(Boolean)?depthScore(quick(members)):0;
            }));
            const picks=options.map(team=>({team,value:potential(team)})).sort((a,b)=>b.value-a.value);
            const line=p.now.concat(picks[0].team);
            if(!j)p.proposed=line;
            return line.map(register);
          });
        }
        await trialStarts();
        // 每个场景使用相同主题、同趟次相同随机条件。每支队用预选时固定的起点，避免事后逐样本挑最好的一层。
        const jobs=[],index=new Map();
        for(const p of plans){
          p.tests=Array.from({length:confirmN},(_,i)=>p.lines[i%scenarios].map((g,k)=>{
            const key=JSON.stringify([g.key,i,k]);
            if(!index.has(key)){
              index.set(key,jobs.length);
              jobs.push({members:g.members,theme:g.theme,from:g.hint.from,seq:'pcc.all.'+day+'.confirm.'+i+'.'+k});
            }
            return index.get(key);
          }));
        }
        const out=await runJobs(jobs,'同条件比较本轮与后续 · '+plans.length+' 套');
        const values=out.map(r=>primary(r.from,r.floors));
        for(const p of plans){
          p.totals=p.tests.map(line=>sum(line.map(k=>values[k])));
          p.nowScore=average(p.tests.map(line=>sum(line.slice(0,n).map(k=>values[k]))));
          p.total=average(p.totals);
          p.loot=[3,4].map(t=>average(p.tests.map(line=>sum(line.map(k=>expectedLootOf(out[k].from,out[k].floors).geodes[t]||0)))));
        }
        const currentBest=plans.slice().sort((a,b)=>b.nowScore-a.nowScore||b.total-a.total||a.cost-b.cost)[0];
        // 对未知主题按场景检查波动；后续优势小于估计误差时优先兑现眼前收益。
        const se=xs=>{
          const mean=average(xs);
          return Math.sqrt(sum(xs.map(x=>(x-mean)**2))/Math.max(1,xs.length*(xs.length-1)));
        };
        const gap=(p,q)=>{
          const diff=p.totals.map((x,i)=>x-q.totals[i]);
          const byScenario=patterns.map((_,j)=>average(diff.filter((x,i)=>i%scenarios===j)));
          return Math.max(se(diff),se(byScenario));
        };
        const top=plans.slice().sort((a,b)=>b.total-a.total||b.nowScore-a.nowScore||a.cost-b.cost)[0];
        const chosen=plans.filter(p=>top.total-p.total<=gap(top,p)+1e-8)
          .sort((a,b)=>b.nowScore-a.nowScore||b.total-a.total||a.cost-b.cost)[0];
        let result={...fresh(),slots:[],now:0,priority:0};
        for(const {row,c} of chosen.proposed){
          if(!fits(c,result.ids,result.stones))throw Error('全天分配存在重复队员或石头，请重算。');
          result=take(result,row,c);
        }
        strategy={n:confirmN,scenarios,briefN,known:known.length,tail,used:teamUsed,
          selected:plans.indexOf(chosen),bestNow:plans.indexOf(currentBest),bestTotal:plans.indexOf(top),
          entries:plans.map(p=>({labels:p.labels,now:p.nowScore,after:p.total-p.nowScore,total:p.total,
             legend:p.loot[0],supreme:p.loot[1],error:gap(top,p),
             squads:p.now.map(({row,c})=>({bay:row.bay,theme:row.theme,team:c.team.map(x=>brief(x.m))}))}))};
        return result;
      }


      let best=beam.filter(x=>x.now).sort((a,b)=>b.now-a.now||b.slots.length-a.slots.length||b.priority-a.priority || a.slots.reduce((v,x)=>v+costOf(x.c),0)-b.slots.reduce((v,x)=>v+costOf(x.c),0))[0];
      if(!best)return bad('没有合法队伍，请检查可用成员、保留主力与形态限制。');
      if(adaptive)best=await compareDay(best);
      const current=best.slots.filter(x=>!x.row.future), later=best.slots.filter(x=>x.row.future);
      const width=current.length, matrix=[];
      const room=searchLimit-used-width*width*starts.length-later.length*starts.length;
      // 先确定不重用的队伍与形态，再统一复核所有起点。这里的试跑只用于筛选队伍。
      const paired=new Map();
      const aimFor=searchLimit>=400?20:searchLimit>=230?16:10;
      const perCrew=Math.max(0,Math.floor(room/(width*starts.length)));
      const opponents=!adaptive&&perCrew>=10 ? 2 : 1;
      const rounds=Math.min(aimFor,Math.floor(perCrew/opponents));
      let lastBest=null;
      if(lastTrip) {
        const row=current[0].row;
        const candidates=row.choices.slice().sort((x,y)=>y.rank-x.rank).slice(0,2);
        const options=candidates.flatMap(c=>starts.map(from=>({c,from,at:[],points:[],value:0})));
        for(let i=0;i<16;i++){
          const finalists=options.slice().sort((x,y)=>y.value-x.value).slice(0,i<4?options.length:i<7?5:3);
          // 每轮让相同的样本覆盖全部入围选项，避免临近预算上限时只跑一部分。
          const due=finalists.filter(x=>x.at.length===i);
          if(used+due.length+matrixReserve>searchLimit)break;
          await prepare(due.map(x=>[row,x.c,x.from,lastSeed(i)]),'末趟配队与选层');
          for(const x of due){
            const r=await simulateOption(row,x.c,x.from,lastSeed(i),'末趟配队与选层');
            x.at.push(r);x.points.push(estimated(r));
            x.value=.9*average(x.points)+.1*Math.min(...x.points);
          }
        }
        const winner=options.filter(x=>x.at.length).sort((x,y)=>y.value-x.value)[0];
        if(winner && options.filter(x=>x.c===winner.c).every(x=>x.at.length)){
          current[0].c=winner.c;lastBest=winner;
          paired.set(row,new Map(options.filter(x=>x.c===winner.c).map(x=>[x.from,x.at])));
        }
      }
      for(let k=0;k<width&&!lastBest;k++){
        const {row,c}=current[k];
        let others=fresh();
        for (const {c:z} of [...current,...later]) if(z!==c)others=union(others,z);
        const candidates=[c,...row.choices.filter(x=>x!==c&&fits(x,others.ids,others.stones)).sort((x,y)=>y.rank-x.rank)].slice(0,opponents);
        // 只有一队可用时，不再花时间做后面会被全起点评估取代的初筛。
        if(a.online&&candidates.length===1){
          paired.set(row,new Map(starts.map(from=>[from,[]])));
          continue;
        }
        let winner=null;
        await prepare(candidates.flatMap(opt=>starts.flatMap(f=>Array.from({length:rounds},(_,i)=>[row,opt,f,'pcc.start.'+day+'.'+i]))),'比较起点收益');
        for(const opt of candidates) {
          const byFrom=new Map(); let high=-Infinity;
          for(const from of starts){
            const trials=[];
            for(let h=0;h<rounds;h++){
              const r=await simulateOption(row,opt,from,'pcc.start.'+day+'.'+h,'比较起点收益');
              trials.push(r);
            }
            byFrom.set(from,trials);
            if(trials.length)high=Math.max(high,riskScore(trials.map(estimated)));
          }
          if(a.online && rounds>0)high=Math.max(...[...estimateStarts(byFrom).values()].map(x=>x.score));
          if(!winner||high>winner.high)winner={c:opt,high,byFrom};
        }
        current[k].c=winner.c;
        paired.set(row,winner.byFrom);
      }
      // 高档复核可额外比较本轮队伍与洞位的匹配。固定每队成员、形态和全天预留名单。
      let teamPass=null;
      if(a.stableDay===true&&a.online&&reviewN>=96&&width>=2){
        const rounds=reviewN>=512?16:reviewN>=192?12:8;
        const confirm=reviewN>=512?48:reviewN>=192?32:24;
        const options=[];
        const permutations=(path)=>{
          if(path.length===width){options.push(path);return;}
          for(let i=0;i<width;i++)if(!path.includes(i))permutations([...path,i]);
        };
        permutations([]);
        const pairs=Array.from({length:width*width},(_,i)=>{
          const bay=Math.floor(i/width),index=i%width;
          return {row:current[bay].row,c:current[index].c,from:1};
        });
        const at=path=>path.map((k,j)=>pairs[j*width+k]);
        async function testPairs(group,n,phaseName,label){
          const tasks=group.flatMap(x=>Array.from({length:n},(_,i)=>({members:x.c.team.map(v=>v.m),theme:x.row.theme,
            from:x.from,seq:'pcc.match.'+day+'.'+phaseName+'.'+i})));
          const trials=[];
          budget+=tasks.length;
          for(let index=0;index<tasks.length;index+=REVIEW_CHUNK){
            ensurePeriod(day,phase);
            const batch=tasks.slice(index,index+REVIEW_CHUNK);
            const data=await batchUG(batch,io,j=>io.progress?.({stage:label,used:used+teamUsed+j,budget,parallel:io.parallel||1}));
            if(data.some((v,j)=>v.from!==batch[j].from||v.floors<v.from-1||v.floors>U.FLOORS))throw Error('洞位比较样本不完整。');
            teamUsed+=data.length;trials.push(...data);
          }
          group.forEach((item,i)=>{item.trials=trials.slice(i*n,(i+1)*n);});
        }
        // 用相同路线初筛所有分配。第一组结果仅用于挑出候选和估计可取的起点。
        await testPairs(pairs,rounds,'rank','比较 '+options.length+' 种本轮洞位分配');
        for(const p of pairs){
          const pick=starts.map(from=>({from,mean:average(p.trials.map(r=>earn(expectedLootOf(from,r.floors),r.floors<from?0:r.floors)))}))
            .sort((x,y)=>y.mean-x.mean||x.from-y.from)[0];
          p.from=pick.from;p.estimate=pick.mean;
        }
        const potential=path=>at(path).reduce((v,item)=>v+item.estimate,0);
        const base=options[0],top=options.reduce((p,q)=>potential(q)>potential(p)?q:p,base);
        const activeDiff=at(base).filter((_,i)=>top[i]!==base[i]),otherDiff=at(top).filter((_,i)=>top[i]!==base[i]);
        let changed=false;
        if(activeDiff.length){
          // 用另一批真实起点的完整探险来确认。备选与原方案配对，收益优势不够明确就不改。
          await testPairs([...activeDiff,...otherDiff],confirm,'check','再次核对换洞前后的收益');
          const points=(list,i)=>list.reduce((v,p)=>{
            const r=p.trials[i];return v+earn(expectedLootOf(p.from,r.floors),r.floors<p.from?0:r.floors);
          },0);
          const diffs=Array.from({length:confirm},(_,i)=>points(otherDiff,i)-points(activeDiff,i));
          const gain=average(diffs);
          const error=Math.sqrt(diffs.reduce((v,x)=>v+(x-gain)**2,0)/(confirm*(confirm-1)));
          if(gain>Math.max(1e-7,2*error)){
            const next=at(top).map(x=>({row:x.row,c:x.c}));
            current.splice(0,current.length,...next);
            changed=true;
          }
        }
        teamPass={candidates:options.length,used:teamUsed-(strategy?.used||0),reps:rounds,confirm:activeDiff.length?confirm:0,changed};
      }
      // 本地示例需要逐个出发序号计算。联网选层的分数来自下方全起点评估，不混入单次掉落。
      await prepare(current.flatMap(({row,c})=>starts.flatMap(f=>Array.from({length:width},(_,j)=>[row,c,f,n0+j]))),'核对顺序和全部起点');
      for(let j=0;j<width;j++){
        const line=[];
        for(const {row,c} of current){
          const results=[];
          for(const from of starts){
            const r=await simulateOption(row,c,from,n0+j,'核对顺序和全部起点');
            results.push({r});
            if(!a.online&&!lastBest)paired.get(row).get(from).push(r);
          }
          line.push({row,c,results});
        }
        matrix.push(line);
      }
      const tripChoice=globalThis.PCCTripTime;
      const timeRule=tripChoice?.normalize(a.timeRule)||{mode:'off',hours:5};
      function selectStart(items){
        if(!tripChoice||timeRule.mode==='off')return {best:items[0],timeOption:null};
        // 联网分数、用时与通过率都用最终起点评估的数据。本地模式用当前序号的实跑。
        const pick=tripChoice.choose(items.map(x=>({from:x.r.from,score:x.value,
          pass:a.online?x.chance:Number(x.r.floors>=x.r.from),ms:a.online?x.avgMs:x.r.ms})),timeRule);
        return {best:items[pick.index],timeOption:pick.option};
      }
      // 固定投入本轮的实际成员、形态及出场顺序。不要把每个洞的评估再乘一次派遣顺序数。
      const finalRows=new Map();
      function earn(e,floors){
        if(goal==='balanced'||mode==='value')return score({loot:e,fossils:e.fossils,floors});
        return e.geodes.reduce((v,n,i)=>v+n*weights[i===4?6:i],0)+(e.candy||0)*weights[4]+(+e.fossils||0)*weights[5];
      }
      // 在相同的样本序号上比较前两名。此项只解释估分波动，不参与派遣排序。
      function precisionOf(results){
        if(!a.online||results.length<2||reviewN<2)return null;
        const [first,second]=results;
        const at=(x,i)=>{const f=x.review.levels[i];return earn(expectedLootOf(x.r.from,f),f<x.r.from?0:f);};
        const values=first.review.levels.map((_,i)=>at(first,i)-at(second,i));
        const mean=average(values);
        const se=Math.sqrt(values.reduce((v,d)=>v+(d-mean)**2,0)/(reviewN*(reviewN-1)));
        return {top:first.r.from,second:second.r.from,gap:first.value-second.value,se,n:reviewN};
      }
      const evalOne=async(row,c,from,k,rankStarts)=>{
        ensurePeriod(day,phase);
        const base=reviewUsed;
        const notify=n=>io.progress?.({stage:(rankStarts?'逐起点选层':'复核本地方案')+' · 第 '+(k+1)+' / '+width+
          ' 队 · 第 '+from+' 层 · '+n+' / '+reviewN,
          used:used+teamUsed+base+sequenceUsed+n,budget,parallel:io.parallel||1});
        const item=await floorReview({theme:row.theme,from,count:reviewN},{
          cancelled:stop,distribute:io.distribute,pause:io.pause,progress:p=>notify(p.used)
        },c.team.map(x=>x.m));
        if(day!==item.day||item.n!==reviewN||item.from!==from)throw Error('起点复核条件变化，请重新计算。');
        reviewUsed+=item.n;
        notify(item.n);
        return item;
      };
      async function meanScores80(row,c,k){
        const scores=new Map();
        for(const from of starts){
          if(stop())throw Error('已停止规划');
          const review=await evalOne(row,c,from,k,true),e=review.expected;
          const meanPassed=review.passes===review.n?review.mean:average(review.levels.map(f=>f<from?0:f));
          const metrics={loot:e,fossils:e.fossils,floors:meanPassed};
          // 平均晶洞数有小数，次要收益只在主分完全相同时打平，不改变主分或显示舍入。
          const value=earn(e,meanPassed);
          const tie=goal!=='balanced'&&mode==='tie'?score(metrics)-value:0;
          if(!Number.isFinite(value))throw Error('起点收益不完整，未生成派遣方案。');
          scores.set(from,{value,tie,review,chance:review.passes/review.n,avgMs:review.meanMs,
            trials:review.n,avg:review.mean,leg:e.geodes[3]||0,sup:e.geodes[4]||0,support:0});
        }
        return scores;
      }
      if(a.online)for(const [k,{row,c}] of current.entries())finalRows.set(row,await meanScores80(row,c,k));
      const byStart80=(x,y)=>y.value-x.value||(x.value===0&&y.value===0?y.chance-x.chance:0)||(y.tie||0)-(x.tie||0)||y.leg-x.leg||y.sup-x.sup||x.r.from-y.r.from;
      for (const line of matrix) for(const cell of line) {
        for(const x of cell.results) {
          if(a.online){
            Object.assign(x,finalRows.get(cell.row).get(x.r.from));
          }else{
            const group=paired.get(cell.row).get(x.r.from);
            x.value=val(x.r);x.support=0;
            x.chance=group.filter(y=>y.floors>=y.from).length/group.length;
            x.avgMs=average(group.map(y=>y.ms));x.trials=group.length;
            x.avg=average(group.map(y=>y.floors));
            x.leg=average(group.map(y=>meanLoot(y).geodes[3]||0));
            x.sup=average(group.map(y=>meanLoot(y).geodes[4]||0));
          }
        }
        cell.results.sort(byStart80);
        Object.assign(cell,selectStart(cell.results));
      }

      // 每个洞、每个出发序号都独立测试整队。沿用全天初选的成员和石头，避免挤占后续队伍。
      const orders=[];
      const expanded=matrix.map(line=>line.map(cell=>[cell]));
      if(local72&&a.stableDay!==false){
        const pending=[],jobs=[];
        const lineup=width>1?current.map(x=>x.c):
          [[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]].map(idx=>crew(idx.map(i=>current[0].c.team[i])));
        for(let pos=0;pos<width;pos++)for(let bay=0;bay<width;bay++){
          const {row,c}=current[bay];
          for(const alt of lineup){
            if(alt.key===c.key)continue;
            const cell={row,c:alt,results:[]};
            expanded[pos][bay].push(cell);
            for(const from of starts){
              pending.push(cell);
              jobs.push({members:alt.team.map(x=>x.m),theme:row.theme,from,seq:n0+pos});
            }
          }
        }
        budget+=jobs.length;
        for(let off=0;off<jobs.length;off+=REVIEW_CHUNK){
          ensurePeriod(day,phase);
          const result=await batchUG(jobs.slice(off,off+REVIEW_CHUNK),io,i=>io.progress?.({stage:'按出发序号交叉比较队伍和洞位',used:used+teamUsed+i,budget,parallel:io.parallel||1}));
          result.forEach((r,j)=>{const cell=pending[off+j];memo.set(token(cell.row,cell.c,r.from,jobs[off+j].seq),r);cell.results.push({r,value:val(r),avg:r.floors,avgMs:r.ms,chance:Number(r.floors>=r.from),trials:1,leg:r.loot.geodes[3],sup:r.loot.geodes[4]});});
          teamUsed+=result.length;
        }
        for(const line of expanded)for(const choices of line)for(const cell of choices.slice(1)){
          cell.results.sort((x,y)=>y.value-x.value||y.r.floors-x.r.floors||x.r.from-y.r.from);
          Object.assign(cell,selectStart(cell.results));
        }
        teamPass={candidates:lineup.length,used:jobs.length,changed:false,local72:true};
      }
      function perm(path,points,selected){
        if(path.length===width){orders.push({path,points,selected});return;}
        expanded[path.length].forEach((cells,k)=>{
          if(path.includes(k))return;
          for(const cell of cells){
            if(selected.some(x=>x.c.ids.some(id=>cell.c.ids.includes(id))))continue;
            perm([...path,k],points+cell.best.value,[...selected,cell]);
          }
        });
      }
      perm([],0,[]);
      if(teamPass?.local72)teamPass.candidates=orders.length;
      if(a.online){
        // 相同队伍、起点组合的期望与派遣次序无关。仅在分数相同的顺序中用本地示例决胜。
        const common=matrix[0].reduce((v,cell)=>v+cell.best.value,0);
        for(const o of orders){
          o.points=common;
          o.localTie=o.path.reduce((v,k,i)=>v+val(matrix[i][k].best.r),0);
        }
        orders.sort((a,b)=>b.localTie-a.localTie);
      }else orders.sort((a,b)=>b.points-a.points);
      // 石板在各坑洞间共享。某种石板一旦被在途队伍拿到，后队就不能再捡。
      // 对这版游戏而言，石板类型只影响石板本身，数量耗尽才会影响同层其余掉落的随机位置。
      // 在剩余量足够时复用原结果。可能耗尽才用存档副本重跑，并按剩余量共享结果。
      const inFlight=new Set((u.slots||[]).flatMap(z=>(z.res?.loot||[]).flat().filter(x=>x?.k==='plate').map(x=>x.type)));
      const available=Object.keys(U.LOOT?.PLATES||{}).filter(k=>!u.plates?.[k]&&!inFlight.has(k)&&
        !G.owns(ns.FORMS?.plateForm?.(k)));
      const replays=new Map();
      // 多次期望模式只对选定顺序的本地示例做校正，不改变全起点评估。
      const inspect=a.online?[orders[0]]:orders;
      const contexts=inspect.map(order=>({order,blocked:[],points:0,cells:[]}));
      for(let position=0;position<width;position++){
        const tasks=new Map(),plans=[];
        for(const ctx of contexts){
          const index=ctx.order.path[position],cell=ctx.order.selected[position],n=ctx.blocked.length;
          const keys=cell.results.map(x=>{
            if(!n || !x.r.plates.length || (a.online&&x!==cell.best))return null;
            if(n+x.r.plates.length<=available.length&&x!==cell.best)return null;
            const key=JSON.stringify([position,index,cell.c.key,x.r.from,ctx.blocked.slice().sort()]);
            if(!replays.has(key)&&!tasks.has(key))tasks.set(key,{members:cell.c.team.map(m=>m.m),theme:cell.row.theme,
              from:x.r.from,seq:n0+position,blocked:ctx.blocked.slice()});
            return key;
          });
          plans.push({ctx,cell,keys});
        }
        if(tasks.size){
          budget+=tasks.size;
          const values=await batchUG([...tasks.values()],io,i=>io.progress?.({stage:'复核在途石板与其他掉落',used:used+teamUsed+reviewUsed+sequenceUsed+i,budget,parallel:io.parallel||1}));
          let h=0;for(const k of tasks.keys())replays.set(k,values[h++]);
          sequenceUsed+=tasks.size;
        }
        for(const {ctx,cell,keys} of plans){
          let result=cell;
          if(keys.some(Boolean)){
            const list=cell.results.map((x,j)=>{
              if(!keys[j])return x;
              const r=replays.get(keys[j]);
              if(r.floors!==x.r.floors)throw Error('石板复核出现异常，请刷新游戏规则后重算。');
              return {...x,r,value:a.online?x.value:val(r)};
            });
            if(!a.online)list.sort((x,y)=>y.value-x.value||y.leg-x.leg||y.sup-x.sup||x.r.from-y.r.from);
            result={...cell,results:list,...selectStart(list)};
          }
          ctx.blocked.push(...result.best.r.plates.map(z=>z.type));
          ctx.points+=result.best.value;ctx.cells.push(result);
        }
      }
      for(const ctx of contexts){ctx.order.cells=ctx.cells;if(!a.online)ctx.order.points=ctx.points;}
      if(!a.online)orders.sort((a,b)=>b.points-a.points);


      // 洞序初选后再拆队。每个候选按真实序号跑遍起点，其他日样本不参与这里的计分。
      let bank84=null;
      async function refineLocal(){
        const base=orders[0],before=base.points,startUsed=teamUsed;
        // 只看本轮时允许重新分配预留成员。替换后必须仍能补出原有数量的合法后续队伍。
        const reserved=visible?fresh():later.reduce((s,x)=>union(s,x.c),fresh());
        const reserveRows=later.map(x=>x.row);
        const inUse=new Set(base.cells.flatMap(x=>x.c.ids));
        const lists=base.cells.map(()=>new Map());
        const size=searchLimit>=540?4:searchLimit>=400?3:searchLimit>=230?2:1;
        const layouts=[[0,1,2],[0,2,1],[1,0,2],[1,2,0],[2,0,1],[2,1,0]];
        // 单趟且没有预留时，若工作量允许，枚举所有合法个体、形态、站位、洞位与起点。
        const limit=[0,180,400,850,2100][size];
        const exact=width===1&&!later.length&&forms.length*(forms.length-1)*(forms.length-2)*active.length*starts.length<=limit;
        function insert(i,row,team){
          if(team.length!==3||team.some((x,k)=>!x||!canJoin(team.slice(0,k),x)))return;
          const c=crew(team),key=row.bay+'|'+c.key;
          if(!fits(c,reserved.ids,reserved.stones)||lists[i].has(key))return;
          lists[i].set(key,{row,c,i});
        }
        const variant=(row,x)=>rankIndex(row.theme).get(x.m.uid+'@'+x.m.id);
        base.cells.forEach(({row,c},i)=>{
          const rows=width===1?active:[row];
          for(const target of rows){
            const all=ranked(target.theme);
            if(exact){
              for(const u of all)for(const v of all)for(const w of all)insert(i,target,[u,v,w]);
              continue;
            }
            const t=c.team.map(x=>variant(target,x));
            for(const ord of layouts)insert(i,target,ord.map(k=>t[k]));
            // 同时从克制、面板和守卫表现取人，避免同一批高分成员垄断候选。
            const free=all.filter(x=>!reserved.ids.has(x.m.uid)&&!inUse.has(x.m.uid));
            const shortlist=new Set([...free.slice(0,size),...free.slice().sort((a,b)=>b.power-a.power).slice(0,size),
              ...free.slice().sort((a,b)=>b.p*b.g-a.p*a.g).slice(0,size-1)]);
            if(size===4){
              // 兼顾野生和守卫覆盖，尝试两个或三个新成员同时入队。
              for(const x of free.slice().sort((a,b)=>b.p*b.w-a.p*a.w).slice(0,4))shortlist.add(x);
              for(const lead of free.slice(0,9)){
                const group=[lead];
                for(const x of free){
                  if(canJoin(group,x))group.push(x);
                  if(group.length===3)break;
                }
                if(group.length!==3)continue;
                insert(i,target,group);
                for(let j=0;j<3;j++)insert(i,target,[t[j],lead,group[1]]);
              }
            }
            for(const x of shortlist)for(let k=0;k<3;k++)insert(i,target,t.map((v,j)=>j===k?x:v));
            for(const alt of target.choices.slice().sort((x,y)=>y.rank-x.rank).slice(0,2*size))insert(i,target,alt.team);
          }
        });
        // 成对加入单人互换的两侧，最后统一检查 UID 和石头库存。
        for(let i=0;i<width;i++)for(let j=i+1;j<width;j++){
          const a=base.cells[i],b=base.cells[j],pairs=[];
          for(let x=0;x<3;x++)for(let y=0;y<3;y++){
            const left=a.c.team.map((v,k)=>variant(a.row,k===x?b.c.team[y]:v));
            const right=b.c.team.map((v,k)=>variant(b.row,k===y?a.c.team[x]:v));
            if([left,right].some(t=>t.some((v,k)=>!canJoin(t.slice(0,k),v))))continue;
            pairs.push({left,right,q:crew(left).quality+crew(right).quality});
          }
          const dry=cell=>!cell.best.r.loot.geodes.slice(3).some(Boolean);
          const nSwap=highPass81&&(dry(a)||dry(b))?9:[0,2,4,9,9][size];
          for(const {left,right} of pairs.sort((x,y)=>y.q-x.q).slice(0,nSwap)){
            insert(i,a.row,left);insert(j,b.row,right);
          }
        }
        const candidates=lists.map(m=>[...m.values()]);
        const jobs=new Map();
        for(const {i,row,c} of candidates.flat())for(const from of starts){
          const seq=n0+i,key=token(row,c,from,seq);
          if(!memo.has(key))jobs.set(key,{members:c.team.map(x=>x.m),theme:row.theme,from,seq});
        }
        const queue=[...jobs.entries()];
        budget+=queue.length;
        for(let off=0;off<queue.length;off+=REVIEW_CHUNK){
          ensurePeriod(day,phase);
          const chunk=queue.slice(off,off+REVIEW_CHUNK);
          const res=await batchUG(chunk.map(x=>x[1]),io,k=>io.progress?.({stage:exact?'穷举本趟可派组合和全部起点':'按本次掉落比较换人、跨队互换和站位',
            used:used+teamUsed+sequenceUsed+k,budget,parallel:io.parallel||1}));
          res.forEach((r,j)=>memo.set(chunk[j][0],r));
          teamUsed+=res.length;
        }
        function rated(cell,runs){
          const results=runs.map(r=>({r,value:val(r),avg:r.floors,avgMs:r.ms,chance:Number(r.floors>=r.from),
            trials:1,leg:r.loot.geodes[3],sup:r.loot.geodes[4]}));
          results.sort((x,y)=>y.value-x.value||y.r.floors-x.r.floors||x.r.from-y.r.from);
          return {...cell,results,...selectStart(results)};
        }
        const rows=candidates.map(line=>line.map(cell=>rated(cell,starts.map(f=>memo.get(token(cell.row,cell.c,f,n0+cell.i)))))
          .sort((a,b)=>b.best.value-a.best.value||a.c.changes.length-b.c.changes.length||a.best.r.ms-b.best.r.ms));
        if(highPass81)bank84=rows;
        const upper=Array(width+1).fill(0);
        for(let i=width-1;i>=0;i--)upper[i]=upper[i+1]+rows[i][0].best.value;
        // 先以各队独立得分的上界剪枝，再把领先组合按实际出发顺序复跑共享石板。
        const finalists=[],keep=width===1&&(!visible||!later.length)?1:2*size+2;
        function search(path,taken,points){
          const i=path.length;
          if(i===width){
            finalists.push({cells:path,points});
            finalists.sort((a,b)=>b.points-a.points);
            if(finalists.length>keep)finalists.pop();
            return;
          }
          for(const cell of rows[i]){
            const next=points+cell.best.value;
            if(finalists.length===keep&&next+upper[i+1]<=finalists[keep-1].points)break;
            if(fits(cell.c,taken.ids,taken.stones))search(path.concat(cell),union(taken,cell.c),next);
          }
        }
        search([],reserved,0);
        let best=base,backup=later;
        for(const option of finalists){
          let tail=later;
          if(visible&&later.length){
            let state=option.cells.reduce((s,x)=>union(s,x.c),fresh());
            for(const {c} of later){
              if(!fits(c,state.ids,state.stones)){
                const init=option.cells.reduce((s,x)=>union(s,x.c),fresh());
                tail=fillRemaining({...init,slots:[],now:0,priority:0},reserveRows,false,reserveRows).slots;
                break;
              }
              state=union(state,c);
            }
            if(tail.length!==later.length)continue;
          }
          const blocked=[],cells=[];
          for(const cell of option.cells){
            const {c,row,i}=cell,seq=n0+i;
            let checked=cell;
            if(blocked.length&&cell.results.some(x=>x.r.plates.length)){
              const pending=new Map(),keys=cell.results.map(({r})=>{
                if(!r.plates.length)return null;
                const key=JSON.stringify([i,base.path[i],c.key,r.from,blocked.slice().sort()]);
                if(!replays.has(key))pending.set(key,{members:c.team.map(x=>x.m),theme:row.theme,from:r.from,seq,blocked:blocked.slice()});
                return key;
              });
              if(pending.size){
                budget+=pending.size;
                const values=await batchUG([...pending.values()],io,k=>io.progress?.({stage:'核对换队后的共享石板和掉落',
                  used:used+teamUsed+sequenceUsed+k,budget,parallel:io.parallel||1}));
                let k=0;for(const key of pending.keys())replays.set(key,values[k++]);
                sequenceUsed+=values.length;
              }
              checked=rated(cell,cell.results.map((x,k)=>keys[k]?replays.get(keys[k]):x.r));
            }
            blocked.push(...checked.best.r.plates.map(z=>z.type));
            cells.push(checked);
          }
          const points=cells.reduce((v,c)=>v+c.best.value,0);
          if(points>best.points){best={path:base.path,cells,points};backup=tail;}
        }
        if(backup!==later)later.splice(0,later.length,...backup);
        teamPass.refine={exact,candidates:lists.reduce((n,m)=>n+m.size,0),used:teamUsed-startUsed,
          gain:best.points-before,base:before,kept:later.length,starts:starts.length,people:new Set(candidates.flatMap(l=>l.flatMap(c=>c.c.ids))).size};
        teamPass.used+=teamUsed-startUsed;
        if(best!==base)orders.unshift(best);
      }
      if(teamPass?.local72)await refineLocal();
      // 较高预算保留快速初选的另一条搜索路径。到此返回，不再运行预留和独立复核。
      if(io.seed84)return {ok:true,cells:orders[0].cells,spares:later.map(x=>x.c),memo,
        trials:used+teamUsed+sequenceUsed,bank:bank84};

      if(teamPass?.local72){
        const top=orders[0];
        teamPass.changed=top.cells.some((cell,i)=>cell.row!==current[top.path[i]].row||cell.c.key!==current[top.path[i]].c.key);
        teamPass.gain=top.points-Math.max(...orders.filter(o=>o.cells.every((cell,i)=>cell.row===current[o.path[i]].row&&cell.c.key===current[o.path[i]].c.key)).map(o=>o.points));
        // 每种洞序只展示得分最高的队伍分配，第一行与最终派遣保持一致。
        const seen=new Set();
        for(const o of orders){const key=o.path.join(',');o.duplicate72=seen.has(key);seen.add(key);}
      }
      // 先让自动主题正常参加选队。对比派满、留一队和留两队时，同一只队员不能同时算在两趟里。
      const autoKeys=new Set((a.autoThemes||[]).filter(k=>k==='ancient'||k==='dark'));
      const automatic=row=>autoKeys.has(row.theme);
      const autoRows=active.filter(automatic);
      async function decideThemes(){
        const base=orders[0],started=teamUsed+reviewUsed;
        const cache=new Map(),alternates=new Map(),avgCache=new Map(),verified=new Map();
        const checkFirst=local72&&typeof io.confirm80==='function';
        async function confirmCell(cell,pos,blocked){
          if(!checkFirst)return cell;
          const {row,c}=cell,seq=n0+pos;
          const key=JSON.stringify([row.theme,c.key,seq,blocked.slice().sort()]);
          if(verified.has(key))return verified.get(key);
          let result=cell;
          const tested=new Set();
          while(!tested.has(result.best.r.from)){
            if(stop())throw Error('已停止规划');
            ensurePeriod(day,phase);
            const best=result.best,from=best.r.from;
            tested.add(from);budget++;
            io.progress?.({stage:'独立复跑 · 第 '+(pos+1)+' 趟',used:used+teamUsed+reviewUsed+sequenceUsed,budget,parallel:1});
            const r=await io.confirm80({members:c.team.map(x=>x.m),theme:row.theme,from,seq,blocked:blocked.slice()});
            teamUsed++;
            if(stop())throw Error('已停止规划');
            if(!r||r.from!==from||!Number.isSafeInteger(r.floors)||r.floors<from-1||r.floors>U.FLOORS)throw Error('独立复核结果不完整，请重新规划。');
            const score2=val(r);
            if(r.floors===best.r.floors&&score2===best.value&&r.ms===best.r.ms)break;
            const range80={low:Math.min(r.floors,best.r.floors),high:Math.max(r.floors,best.r.floors),
              min:Math.min(score2,best.value),max:Math.max(score2,best.value)};
            const selected=score2<best.value||score2===best.value&&r.ms>best.r.ms?r:best.r;
            const item={r:selected,value:val(selected),avg:selected.floors,avgMs:selected.ms,chance:Number(selected.floors>=from),trials:2,
              leg:selected.loot.geodes[3],sup:selected.loot.geodes[4],range80};
            const results=result.results.map(x=>x===best?item:x).sort(byStart80);
            result={...result,results,...selectStart(results)};
          }
          verified.set(key,result);
          return result;
        }
        if(a.online)for(const {row,c} of current)avgCache.set(row.theme+'|'+c.key,finalRows.get(row));
        // 重新排位后，后面的出发序号和已占用的石板都可能改变。所有起点走同一套选层规则。
        async function measure(row,c,pos,blocked){
          ensurePeriod(day,phase);
          if(stop())throw Error('已停止规划');
          const seq=n0+pos,tag=JSON.stringify([row.theme,row.bay,c.key,seq,blocked.slice().sort()]);
          if(cache.has(tag))return cache.get(tag);
          const results=[],jobs=[],indices=[];
          for(const from of starts){
            const r=memo.get(token(row,c,from,seq));
            if(!r||blocked.length&&r.plates.length){
              indices.push(results.length);
              jobs.push({members:c.team.map(x=>x.m),theme:row.theme,from,seq,blocked:blocked.slice()});
            }
            results.push({r});
          }
          if(jobs.length){
            budget+=jobs.length;
            const data=await batchUG(jobs,io,i=>io.progress?.({stage:'同队换洞和起点对照',
              used:used+teamUsed+reviewUsed+sequenceUsed+i,budget,parallel:io.parallel||1}));
            data.forEach((r,j)=>{
              if(r.from!==jobs[j].from)throw Error('主题对照起点有变化，请重新计算。');
              results[indices[j]].r=r;
              if(!blocked.length)memo.set(token(row,c,r.from,seq),r);
            });
            teamUsed+=data.length;
          }
          if(a.online){
            const key=row.theme+'|'+c.key;
            if(!avgCache.has(key)){
              budget+=starts.length*reviewN;
              avgCache.set(key,await meanScores80(row,c,pos));
            }
            for(const x of results)Object.assign(x,avgCache.get(key).get(x.r.from));
          }else for(const x of results){
            const r=x.r;
            Object.assign(x,{value:val(r),chance:Number(r.floors>=r.from),avg:r.floors,avgMs:r.ms,trials:1,
              leg:r.loot.geodes[3],sup:r.loot.geodes[4],support:0});
          }
          results.sort(byStart80);
          const cell={row,c,results,...selectStart(results)};
          cache.set(tag,cell);
          return cell;
        }
        const pts=cells=>cells.reduce((v,cell)=>v+cell.best.value,0);
        const plates=cells=>cells.flatMap(x=>x.best.r.plates.map(v=>v.type));
        const millis=cell=>a.online?cell.best.avgMs:cell.best.r.ms;
        const report=cell=>{
          const x=cell.best,r=x.r,loot=a.online?x.review.expected:r.loot;
          return {theme:cell.row.theme,bay:cell.row.bay,from:r.from,score:x.value,ms:millis(cell),
            floors:a.online?x.avg:r.floors,range80:x.range80,geodes:loot.geodes,candy:loot.candy||0};
        };
        const canUse=(list,c)=>{
          const locked=list.reduce((t,x)=>union(t,x.c),fresh());
          return fits(c,locked.ids,locked.stones);
        };
        const now=G.time(),until=UG.dayEnds()-now;
        const occupiedNow=(u.slots||[]).map(s=>({bay:s.bay??0,theme:s.theme,ms:Math.max(0,s.end-now)}));
        // 在途队伍的下一主题已经写进存档。尚未派出的洞只能按游戏允许刷出的主题估计。
        const known=occupiedNow.filter(x=>x.ms<until&&allowed.includes(u.next?.[x.bay])&&
          !board.some(b=>b.theme===u.next[x.bay])).map(x=>({ms:x.ms,themes:[u.next[x.bay]],known:true}));
        const shown=new Set([...board,...occupiedNow].map(x=>x.theme));
        const unseen=allowed.filter(t=>!shown.has(t)&&!known.some(x=>x.themes.includes(t)));
        const likely=unseen.length?unseen:allowed.filter(t=>!shown.has(t));
        function windows(cells){
          const options=known.slice();
          if(likely.length)for(const cell of cells)if(millis(cell)<until)
            options.push({ms:millis(cell),themes:likely,known:false});
          return options.sort((a,b)=>a.ms-b.ms);
        }
        async function future(c,pos,blocked,lane){
          const samples=[];
          for(const theme of lane.themes){
            const row={bay:null,theme};
            const measured=await measure(row,c,pos,blocked);
            samples.push(report(lane.known?await confirmCell(measured,pos,blocked):measured));
          }
          const mean=key=>average(samples.map(x=>x[key]));
          return {known:lane.known,themes:lane.themes,range80:lane.known?samples[0].range80:null,wait:lane.ms,score:mean('score'),floors:mean('floors'),
            ms:mean('ms'),geodes:Array.from({length:5},(_,i)=>average(samples.map(x=>x.geodes[i]))),candy:mean('candy'),
            from:samples.length===1?samples[0].from:null};
        }
        // 最后一趟、每轮限额或队员不足时，额外比较同队去未入选洞，以及该主题专长队。
        let full=base.cells;
        if(checkFirst){
          const checked=[];
          for(const [i,original] of full.entries()){
            const prior=plates(checked);
            const cell=String(prior)===String(plates(full.slice(0,i)))?original:await measure(original.row,original.c,i,prior);
            checked.push(await confirmCell(cell,i,prior));
          }
          if(checked.some((cell,i)=>cell!==full[i]))full=checked;
        }
        const entries=[full];
        const leftOut=active.filter(r=>!full.some(x=>x.row===r));
        if(leftOut.length&&(autoRows.length||highPass81)){
          const pos=width-1,prefix=full.slice(0,pos),taken=prefix.concat(later);
          for(const row of leftOut){
            const tested=new Set(),choices=[full[pos].c,...row.choices.slice().sort((a,b)=>b.rank-a.rank)];
            for(const c of choices){
              if(tested.has(c.key)||!canUse(taken,c))continue;
              const blocked=plates(prefix),cell=await measure(row,c,pos,blocked);
              tested.add(c.key);
              if(cell.best.value>full[pos].best.value)entries.push(prefix.concat(await confirmCell(cell,pos,blocked)));
              if(tested.size>=(a.online?1:4))break;
            }
          }
          full=entries.reduce((a,b)=>pts(b)>pts(a)?b:a);
        }
        // 在当前出发序号上复核整队互换。前队变动后按新的石板占用逐趟复算，不能直接相加旧掉落。
        let allocation81=null;
        if(highPass81){
          const high=cells=>[3,4].map(t=>cells.reduce((v,x)=>v+(x.best.r.loot.geodes[t]||0),0));
          const strength=c=>c.team.reduce((v,x)=>v+realStat(x.m),0);
          const amount=cells=>high(cells).reduce((a,b)=>a+b,0);
          const before=high(full),oldPoints=pts(full);
          const pure=goal==='high81'&&mode!=='value'&&weights.every((v,i)=>i===3||i===6||v===0)&&weights[3]>0&&weights[3]===weights[6];
          const countFirst=(a,b)=>pure?amount(a)-amount(b):0;
          const better=(x,y)=>countFirst(x,y)>0||countFirst(x,y)===0&&pts(x)>pts(y)+1e-8;
          const planTrials=[];
          let swaps=0,probes=0;
          async function rerun(cells,assign,confirm){
            const result=[];
            for(const [pos,cell] of cells.entries()){
              const c=assign[pos]||cell.c,blocked=plates(result);
              if(c===cell.c&&String(blocked)===String(plates(cells.slice(0,pos)))){
                result.push(cell);continue;
              }
              const next=await measure(cell.row,c,pos,blocked);
              result.push(confirm?await confirmCell(next,pos,blocked):next);
            }
            return result;
          }
          // 比较相同的洞与出发顺序下，互换两队和单人互换后的收益。单人组合在前一轮复筛。
          const start=full;
          for(let i=0;i<width;i++)for(let j=i+1;j<width;j++){
            const assign={[i]:start[j].c,[j]:start[i].c};
            let cells=await rerun(start,assign,false);
            if(better(cells,full))cells=await rerun(start,assign,true);
            swaps++;
            planTrials.push({a:start[i].row.bay,b:start[j].row.bay,high:high(cells),score:pts(cells)});
            if(better(cells,full))full=cells;
          }
          const swapped=full!==start;
          const releases=[];
          // 零高阶掉落的洞优先测试替补。在合计档也检查提前拿完高阶掉落的路线。
          // 队伍对调后，所有在用个体和石头的总量不变。未开放的后续主题仍须等刷新再评估。
          if(later.length&&!visible&&windows(full).length){
            const limit=searchLimit>=400?4:2;
            for(let i=0;i<width;i++){
              const origin=full[i],r=origin.best.r;
              if(!pure&&amount([origin])>0)continue;
              if(origin.c.changes.length)continue;
              const power=strength(origin.c);
              const subs=later.map((x,j)=>({j,c:x.c,p:strength(x.c)}))
                .filter(x=>!x.c.changes.length&&x.p<power).sort((a,b)=>b.p-a.p);
              const candidates=subs.length<=limit?subs:Array.from({length:limit},(_,h)=>subs[Math.round(h*(subs.length-1)/(limit-1))]);
              let best=null;
              for(const candidate of candidates){
                probes++;
                const assign={[i]:candidate.c};
                let cells=await rerun(full,assign,false);
                const viable=list=>list[i].best.r.floors>=list[i].best.r.from&&
                  (better(list,full)||pure&&amount(list)===amount(full)||Math.abs(pts(list)-pts(full))<1e-8)&&
                  (!best||better(list,best.cells)||pure&&amount(list)===amount(best.cells)&&candidate.p<best.p);
                if(!viable(cells))continue;
                cells=await rerun(full,assign,true);
                if(viable(cells))best={...candidate,cells};
              }
              if(!best)continue;
              releases.push({bay:origin.row.bay,was:r.floors,now:best.cells[i].best.r.floors,
                saved:origin.c.team.map(x=>x.m.id),before:high(full),after:high(best.cells)});
              later[best.j]={row:later[best.j].row,c:origin.c};
              full=best.cells;
            }
          }
          allocation81={before,after:high(full),oldPoints,points:pts(full),swaps,probes,swapped,releases,planTrials,pure};
        }
        // 对照固定本轮的方案和全日重排。候选均为互不重叠的完整队伍，未来洞位只做预留。
        let schedule84=null;
        async function dayPass82(){
          const base=full.slice(),original=later.slice(),map=a.prizeMap82;
          const size=searchLimit>=540?4:searchLimit>=400?3:searchLimit>=230?2:1;
          const check=()=>{if(stop())throw Error('已停止规划');ensurePeriod(day,phase);};
          if(map&&(map.base!==n0||map.runs?.length<width+later.length))throw Error('本地出发序号已改变，请重新生成每日规划。');
          const begin=teamUsed;
          const notify=(stage,extra=0)=>io.progress?.({stage,used:used+teamUsed+sequenceUsed+reviewUsed+extra,budget,parallel:io.parallel||1});
          const batch=async(calls,label)=>{
            check();
            const queue=new Map();
            for(const {row,c,i,from} of calls){
              const seq=n0+i,k=token(row,c,from,seq);
              if(!memo.has(k)&&!queue.has(k))queue.set(k,{theme:row.theme,members:c.team.map(x=>x.m),from,seq});
            }
            const entries=[...queue];budget+=entries.length;
            for(let off=0;off<entries.length;off+=REVIEW_CHUNK){
              check();
              const pack=entries.slice(off,off+REVIEW_CHUNK);
              const values=await batchUG(pack.map(x=>x[1]),io,n=>notify(label,n));
              values.forEach((r,j)=>{
                if(r.from!==pack[j][1].from||!r.high81||!Number.isFinite(val(r)))throw Error('全日试算未收到完整掉落。');
                memo.set(pack[j][0],r);
              });
              teamUsed+=values.length;
              if(io.pause)await io.pause();
            }
            check();
          };
          const objectives=geo=>geo[3]*weights[3]+geo[4]*weights[6];
          const valueOf=x=>mode==='value'?x.value:earn({...x.r.loot,fossils:x.r.fossils.length},x.r.floors);
          const highOf=x=>objectives(x.r.loot.geodes);
          const power=c=>c.team.reduce((z,x)=>z+realStat(x.m),0);
          const same=(a,b)=>a.row.bay===b.row.bay&&a.c.key===b.c.key;
          const hitList=(i,f)=>map?.runs[i]?.[f]||[];
          const gainUntil=(i,f,end)=>{
            let v=0;
            for(const [at,t] of hitList(i,f)){if(at>end)break;v+=weights[t===4?6:3];}
            return v;
          };
          const summarizeRun=(r,i)=>{
            const got=r.high81,chart=hitList(i,r.from),seen=chart.filter(x=>x[0]<=r.floors);
            // 石板耗尽等情况会改变之后的随机判定，以对应队伍的原生复跑为准。
            const agrees=!!map&&seen.length===got.length&&seen.every(([f,t],j)=>f===got[j].floor&&t===got[j].t);
            return {floor:got.at(-1)?.floor||0,next:agrees?chart[got.length]?.[0]||0:0,adjusted:!!map&&!agrees};
          };
          // 同一序号下所有队伍使用同一批主题。只有在途洞已公布的下一主题、当前未派的空洞能视作已知。
          const cycle=Math.max(1,quantile(base.map(millis).sort(byNumber),.5));
          const nextBays=cells=>active.filter(x=>!cells.some(y=>x===y.row)).map(x=>({ms:0,themes:[x.theme],known:true}));
          const together=a.cadence81==='together';
          function timetable(cells){
            const open=windows(cells).concat(nextBays(cells)).map(x=>({...x}));
            const last=Math.max(0,...occupiedNow.map(x=>x.ms),...cells.map(millis));
            if(together)for(const x of open)x.ms=Math.max(x.ms,last);
            open.sort((x,y)=>x.ms-y.ms);
            const lanes=[];
            for(let j=0;j<original.length;j++){
              const lane=open.shift();
              if(!lane||lane.ms>=until)break;
              lanes.push(lane);
              open.push({ms:lane.ms+cycle,known:false,themes:allowed});
              open.sort((x,y)=>x.ms-y.ms);
            }
            return lanes;
          }
          schedule84=timetable;
          const lanes=timetable(base);
          const horizon=width+lanes.length;
          if(!lanes.length)return {count:width,available:width+original.length,reason:'重置前预计没有新洞位，本轮按实际掉落分配。',forecast:[]};
          const cases=lanes.map((lane,j)=>{
            const pool=lane.themes;
            const n=lane.known?1:Math.min(pool.length,[0,2,2,3,4][size]);
            const themes=Array.from({length:n},(_,k)=>pool[(n0+width+j+Math.floor(k*pool.length/n))%pool.length]);
            return {known:lane.known,wait:lane.ms,options:themes.map(theme=>({theme,bay:null}))};
          });
          const roster=base.map(x=>x.c).concat(original.slice(0,lanes.length).map(x=>x.c));
          // 如有闲置成员，另组一支后续高价值序号的专长队。不得挤占原有队伍或额外安装石头。
          const locked=base.concat(original).reduce((state,x)=>union(state,x.c),fresh());
          if(roster.length<12&&pool.length-locked.ids.size>=U.TEAM){
            const richest=cases.map((x,j)=>({x,value:Math.max(...starts.map(f=>gainUntil(width+j,f,Math.max(150,ugDeepest()))))}))
              .sort((x,y)=>y.value-x.value)[0].x;
            const team=[];
            for(const x of ranked(richest.options[0].theme)){
              if(!x.action&&!locked.ids.has(x.m.uid)&&canJoin(team,x))team.push(x);
              if(team.length===U.TEAM)break;
            }
            if(team.length===U.TEAM)roster.push(crew(team));
          }
          const teams=roster.map((c,index)=>({c,index,power:power(c)}));
          const depthCache=new Map();
          function projected(c,row){
            const key=row.theme+'|'+c.key;
            if(!depthCache.has(key)){
              const list=c.team.map(x=>rankIndex(row.theme).get(x.m.uid+'@'+x.m.id));
              const approx=list.every(Boolean)?quick(list):c.potential;
              const found=base.find(x=>x.c.key===c.key);
              const depth=found?Math.round((found.best.r.floors+approx)/2):approx;
              depthCache.set(key,Math.max(1,depth));
            }
            return depthCache.get(key);
          }
          // 本轮及已知主题全部起点实跑。未知主题先按奖励楼层挑起点，入围后再补齐所有起点。
          function shortlist(i,c,row,known){
            if(known||size>=3||!map)return starts;
            const reach=projected(c,row);
            const order=starts.map(from=>({from,v:gainUntil(i,from,reach)*3+gainUntil(i,from,reach+35)+gainUntil(i,from,reach-25)}))
              .sort((x,y)=>y.v-x.v||x.from-y.from);
            return [...new Set([starts[0],...order.slice(0,size).map(x=>x.from)])];
          }
          const cells=[],calls=[];
          for(let i=0;i<horizon;i++){
            const options=i<width?base.map(x=>[x.row]):[cases[i-width].options];
            const line=[];
            for(const [bay,rows] of options.entries())for(const team of teams){
              const c=team.c;
              const probes=rows.map(row=>{
                const all=i<width?(bay===i||size>=3):cases[i-width].known;
                const list=shortlist(i,c,row,all);
                for(const from of list)calls.push({i,c,row,from});
                return {row};
              });
              line.push({i,team,probes,bay:i<width?bay:-1});
            }
            cells.push(line);
          }
          await batch(calls,'按序号比较奖励楼层和可达队伍');
          function estimate(edge){
            const {i,team:{c}}=edge;
            const choices=edge.probes.map(({row})=>{
              const known=i<width&&base[i];
              if(known&&row===known.row&&c.key===known.c.key)return known.best;
              const tests=[];
              for(const from of starts){
                const r=memo.get(token(row,c,from,n0+i));
                if(r)tests.push({r,value:val(r),chance:Number(r.floors>=from),leg:r.loot.geodes[3],sup:r.loot.geodes[4]});
              }
              return selectStart(tests.sort(byStart80)).best;
            });
            edge.points=average(choices.map(valueOf));
            edge.high=average(choices.map(highOf));
            edge.wait=average(choices.map(x=>x.r.ms));
            edge.passed=choices.every(x=>x.r.floors>=x.r.from);
          }
          const eps=1e-7;
          const firstMask=(1<<width)-1;
          const primary=cells=>cells.reduce((sum,x)=>sum+valueOf(x.best),0);
          const premium=cells=>cells.reduce((sum,x)=>sum+highOf(x.best),0);
          const fixedHigh=premium(base);
          const keyOf=p=>p.map(x=>x.bay+'/'+x.team.index).join(',');
          const zero={mask:0,bays:0,score:0,high:0,now:0,usedPower:0,path:[]};
          // 枚举不重复的队伍和本轮洞序。固定本轮作为独立对照，后续允许同样的全日重排。
          function match(fixed){
            let states=[zero];
            for(let i=0;i<horizon;i++){
              check();
              const next=new Map();
              for(const state of states)for(const edge of cells[i]){
                const j=edge.team.index,bit=1<<j,slot=edge.bay>=0?1<<edge.bay:0;
                if(state.mask&bit||state.bays&slot)continue;
                if(i<width&&fixed&&(edge.bay!==i||j!==i))continue;
                if(i<width&&!edge.passed&&j!==i)continue;
                const mask=state.mask|bit,bays=state.bays|slot;
                const score=state.score+edge.points,high=state.high+edge.high;
                if(i===width-1&&(bays!==firstMask||high+eps<fixedHigh))continue;
                const now=state.now+(i<width?edge.points:0);
                const usedPower=state.usedPower+(i<width?edge.team.power:0);
                const key=mask*16+bays,prior=next.get(key);
                if(prior&&(score<prior.score-eps||Math.abs(score-prior.score)<=eps&&
                  (high<prior.high-eps||Math.abs(high-prior.high)<=eps&&
                    (now<prior.now-eps||Math.abs(now-prior.now)<=eps&&usedPower>=prior.usedPower))))continue;
                next.set(key,{mask,bays,score,high,now,usedPower,path:state.path.concat(edge)});
              }
              states=[...next.values()];
            }
            return states.sort((x,y)=>y.score-x.score||y.high-x.high||y.now-x.now||x.usedPower-y.usedPower).map(x=>x.path);
          }
          const originalPath=cells.map((line,i)=>line.find(e=>e.team.index===i&&(i>=width||e.bay===i)));
          const proposals=new Map([[keyOf(originalPath),originalPath]]);
          for(let pass=0;pass<2;pass++){
            for(const line of cells)for(const edge of line)estimate(edge);
            const plans=[...match(true).slice(0,1),...match(false).slice(0,size+1)];
            for(const path of plans)proposals.set(keyOf(path),path);
            const more=[];
            for(const path of proposals.values())for(const {i,team:{c},probes} of path)
              for(const {row} of probes)for(const from of starts)more.push({i,c,row,from});
            await batch(more,'全日入围方案 · 复核所有开放起点');
          }
          const evaluated=[];
          for(const path of proposals.values()){
            check();
            const actual=[];
            for(let i=0;i<width;i++){
              const edge=path[i],c=edge.team.c,row=edge.probes[0].row,blocked=plates(actual);
              const prev=base[i];
              if(c.key===prev.c.key&&row===prev.row&&String(blocked)===String(plates(base.slice(0,i))))actual.push(prev);
              else actual.push(await confirmCell(await measure(row,c,i,blocked),i,blocked));
            }
            if(actual.some((x,i)=>x.best.r.floors<x.best.r.from&&!same(x,base[i]))||
              premium(actual)+eps<fixedHigh||timetable(actual).length<lanes.length)continue;
            const tail=[],paths=Array.from({length:Math.max(...cases.map(x=>x.options.length))},()=>plates(actual));
            let tailPoints=0,tailHigh=0;
            for(let j=0;j<cases.length;j++){
              const i=width+j,edge=path[i],c=edge.team.c,targets=cases[j],tests=[];
              for(const [k,blocks] of paths.entries()){
                const row=targets.options[k%targets.options.length];
                const result=await measure(row,c,i,blocks);
                const x=result.best,r=x.r;
                blocks.push(...r.plates.map(z=>z.type));
                tests.push({...report(result),...summarizeRun(r,i),drops:r.high81,value:valueOf(x),high:highOf(x)});
              }
              const mean=k=>average(tests.map(x=>x[k]));
              const geodes=Array.from({length:5},(_,k)=>average(tests.map(x=>x.geodes[k])));
              tailPoints+=mean('value');tailHigh+=mean('high');
              tail.push({i,runN:n0+i,c,known:targets.known,wait:targets.wait,tests,geodes,candy:mean('candy'),value:mean('value')});
            }
            evaluated.push({actual,tail,fixed:actual.every((x,i)=>same(x,base[i])),
              score:primary(actual)+tailPoints,high:premium(actual)+tailHigh,now:primary(actual),power:actual.reduce((v,x)=>v+power(x.c),0)});
          }
          if(!evaluated.length)throw Error('未完成全日方案复核，请重新规划。');
          const compare=(a,b)=>b.score-a.score||b.high-a.high||b.now-a.now||a.power-b.power;
          const control=evaluated.filter(x=>x.fixed).sort(compare)[0];
          if(!control)throw Error('无法核对本轮对照方案，请重新规划。');
          const final=evaluated.filter(x=>x.high+eps>=control.high&&x.score+eps>=control.score).sort(compare)[0];
          const saved=base.filter(x=>!final.actual.some(y=>y.c.key===x.c.key)).map(x=>{
            const target=final.tail.find(t=>t.c.key===x.c.key);
            return {team:x.c.team.map(z=>brief(z.m)),from:x.row.bay,to:target?.runN??null};
          });
          const forecast=final.tail.map(({i,runN,c,known,wait,tests,geodes,candy,value},j)=>{
            const row={theme:tests[0].theme,bay:null,future:true};
            later[j]={row,c};
            return {index:i,runN,team:c.team.map(x=>brief(x.m)),changes:c.changes,geodes,candy,provisional:true,
              theme:row.theme,from:tests.length===1?tests[0].from:null,day82:{known,wait,tests,value}};
          });
          const rowsNow=final.actual.map((x,i)=>({runN:n0+i,...report(x),...summarizeRun(x.best.r,i),team:x.c.team.map(v=>brief(v.m))}));
          const total=plan=>[3,4].map(t=>plan.actual.reduce((v,x)=>v+x.best.r.loot.geodes[t],0)+plan.tail.reduce((v,x)=>v+x.geodes[t],0));
          if(!final.fixed)full=final.actual;
          return {count:horizon,carried82,cadence:a.cadence81,available:width+original.length,teams:teams.length,reviewed:evaluated.length,
            extra:teamUsed-begin,now:rowsNow,saved,forecast,original:total(evaluated[0]),control:total(control),
            chosen:total(final),gain:final.score-control.score,changed:!final.fixed,nowCount:width,from:n0};
        }
        const day82=lookAhead82&&later.length?await dayPass82():null;
        // 在已有完整方案上追加搜索。保留原定案和每个起点的回放，按出发序号挑选值得复核的三人组。
        async function regroup84(dayPlan){
          const startUsed=teamUsed,original=full.slice(),saved=later.map(z=>z.c);
          const depth=searchLimit>=540?4:searchLimit>=400?3:searchLimit>=230?2:1;
          const n=dayPlan?.forecast?.length||0;
          const eps=1e-7,high=g=>g[3]*weights[3]+g[4]*weights[6];
          const plain=mode!=='value'&&goal==='high81'&&weights.every((x,i)=>i===3||i===6||!x)&&weights[3]===weights[6];
          const scoreOf=x=>mode==='value'?x.value:earn({...x.r.loot,fossils:x.r.fossils.length},x.r.floors);
          const sum=(list,fn)=>list.reduce((v,x)=>v+fn(x),0);
          const bestPts=list=>sum(list,x=>scoreOf(x.best)),premium=list=>sum(list,x=>high(x.best.r.loot.geodes));
          const pair=list=>[3,4].map(t=>sum(list,x=>x.best.r.loot.geodes[t]));
          const before=pair(original),floorScore=premium(original),basis=bestPts(original);
          const map=a.prizeMap82?.base===n0?a.prizeMap82.runs:null;
          const check=()=>{if(stop())throw Error('已停止规划');ensurePeriod(day,phase);};
          const facts={before,now:before,used:0,trios:0,cross:0,people:0,checked:0,groups:0,proposals:0,borrowed:0,reserved:0};
          const taken=original.concat(later).reduce((state,x)=>union(state,x.c),fresh());
          const locked=new Set(saved.flatMap(c=>c.ids));
          const idSet=c=>c.ids.slice().sort().join('|');
          const resolve=(row,x)=>rankIndex(row.theme).get(x.m.uid+'@'+x.m.id);
          const adapt=(row,t)=>t.map(x=>resolve(row,x));
          const legal=t=>t.length===U.TEAM&&t.every((x,i)=>x&&canJoin(t.slice(0,i),x));
          const queue=new Map();
          function request(i,row,c,from){
            const seq=n0+i,key=token(row,c,from,seq);
            if(!memo.has(key)&&!queue.has(key))queue.set(key,{members:c.team.map(x=>x.m),theme:row.theme,from,seq});
          }
          async function flush(stage){
            const work=[...queue];queue.clear();budget+=work.length;
            for(let at=0;at<work.length;at+=REVIEW_CHUNK){
              check();
              const page=work.slice(at,at+REVIEW_CHUNK);
              const runs=await batchUG(page.map(y=>y[1]),io,k=>io.progress?.({stage,
                used:used+teamUsed+sequenceUsed+reviewUsed+k,budget,parallel:io.parallel||1}));
              if(runs.length!==page.length)throw Error('重组试算未完成。');
              runs.forEach((r,j)=>{
                if(r.from!==page[j][1].from||!r.high81||!Number.isFinite(val(r)))throw Error('重组试算掉落不完整。');
                memo.set(page[j][0],r);
              });
              teamUsed+=runs.length;
              if(io.pause)await io.pause();
            }
            check();
          }
          // 未经历共享石板校正的成绩仅用于提名，最后统一交给 measure 和 confirmCell。
          function peek(i,row,c){
            const list=[];
            for(const f of starts){
              const r=memo.get(token(row,c,f,n0+i));
              if(r)list.push({r,value:val(r),chance:Number(r.floors>=r.from),leg:r.loot.geodes[3],sup:r.loot.geodes[4]});
            }
            return list.length?selectStart(list.sort(byStart80)).best:null;
          }
          const reach=Math.min(395,Math.max(125,...original.map(x=>x.best.r.floors),Math.min(355,ugDeepest())));
          function haul(i,from,end){
            let value=0;
            for(const [level,t]of map?.[i]?.[from]||[]){if(level>end)break;value+=weights[t===4?6:3];}
            return value;
          }
          function priorities(i){
            const sorted=starts.map(from=>({from,late:haul(i,from,reach+30),mid:haul(i,from,reach-35),early:haul(i,from,Math.round(reach*.63))}));
            sorted.sort((x,y)=>(y.mid*2+y.late+y.early)-(x.mid*2+x.late+x.early)||y.from-x.from);
            const first=sorted[0];
            const alt=sorted.slice(1).sort((x,y)=>y.late-x.late||y.early-x.early||x.from-y.from)[0];
            const list=[...new Set([first.from,alt?.from,...starts].filter(Boolean))];
            return {list,need:Math.max(...sorted.map(q=>q.late))-Math.max(...sorted.map(q=>q.early)),max:first.late};
          }
          const targets=Array.from({length:width+n},(_,i)=>priorities(i));
          // 区分擅长单个主题的队员与在很多主题都能补位的队员。用同一标尺评估出场机会成本。
          const flex=new Map(),leaders=new Map();
          function rankedRoles(theme){
            if(!leaders.has(theme)){
              const list=ranked(theme);
              const sorted=fn=>list.slice().sort((a,b)=>fn(b)-fn(a));
              const roles=[list,sorted(x=>x.p*x.g),sorted(x=>x.p*x.w),sorted(x=>x.p)];
              const scale=Math.max(1,list[0]?.v||1);
              for(const x of list){
                const key=x.m.uid;
                flex.set(key,(flex.get(key)||0)+Math.min(1,x.v/scale)/allowed.length);
              }
              leaders.set(theme,roles);
            }
            return leaders.get(theme);
          }
          for(const t of allowed)rankedRoles(t);
          const spend=c=>sum(c.ids,k=>flex.get(k)||0)+c.changes.length*.1;
          const quality=t=>sum(t,x=>x.v)*guardSafetyOf(t,.44);
          const poolByBay=new Map(),allTeams=new Set(),allPeople=new Set();
          for(const row of active){
            const trios=new Map(),roles=rankedRoles(row.theme);
            const add=(t,type)=>{
              if(!legal(t))return;
              const c=crew(t);
              if(!fits(c,new Set(),new Map()))return;
              const key=idSet(c)+'/'+t.map(x=>x.m.uid+'@'+x.m.id).sort().join();
              if(!trios.has(key))trios.set(key,{c,type,q:quality(t),fee:spend(c)});
            };
            // 多种起手人选，逐位补上同队在守卫和野生战中的短板，避免一个强者占满顶部候选。
            const menu=[...new Set(roles.flatMap(l=>l.slice(0,6+depth*2)))];
            const anchors=original.map(x=>x.c).concat(n?saved:[]);
            for(const c of anchors)add(adapt(row,c.team),'existing');
            for(const c of row.choices)add(adapt(row,c.team),'draft');
            for(const leader of menu){
              const team=[leader];
              while(team.length<U.TEAM){
                let next,best=-Infinity;
                for(const x of menu)if(canJoin(team,x)){
                  const probe=team.concat(x),fitness=quality(probe)*(1+quick(probe)/500);
                  if(fitness>best){next=x;best=fitness;}
                }
                if(!next)break;
                team.push(next);
              }
              add(team,'coverage');
            }
            // 保留两个核心成员换第三人，或只保留一个，另两人可来自另一队、预留或未上场个体。
            const own=original.find(x=>x.row===row)?.c;
            const starters=own?adapt(row,own.team):[];
            if(starters.length){
              const mix=[...new Set([...menu,...anchors.flatMap(c=>adapt(row,c.team))])].filter(Boolean);
              for(const x of mix)for(let j=0;j<3;j++)add(starters.map((y,k)=>j===k?x:y),'single');
              const mates=[...new Set(roles.flatMap(l=>l.slice(0,3+depth)))];
              for(const x of starters)for(let i=0;i<mates.length;i++)for(let j=0;j<i;j++)add([x,mates[i],mates[j]],'pair');
            }
            const entries=[...trios.values()],top=entries.slice().sort((x,y)=>y.q-x.q);
            const goals=[top.filter(x=>x.type==='coverage'),top.filter(x=>x.type==='pair'),top.filter(x=>x.type==='single'&&x.c.ids.some(k=>locked.has(k))),
              top.filter(x=>x.c.ids.some(k=>!taken.ids.has(k))),entries.slice().sort((a,b)=>b.c.potential-a.c.potential),
              entries.slice().sort((a,b)=>b.q/(.2+b.fee)-a.q/(.2+a.fee)),top.filter(x=>x.type==='draft'),top];
            const pick=[],usedHeads=new Map();
            const limit=[0,7,10,16,22][depth];
            for(let step=0;step<limit*3&&pick.length<limit;step++){
              const line=goals[step%goals.length],bound=step<limit?Math.ceil(limit*.40):limit;
              const entry=line.find(v=>!v.chosen&&v.c.ids.every(k=>(usedHeads.get(k)||0)<bound));
              if(!entry)continue;
              entry.chosen=true;pick.push(entry.c);
              entry.c.ids.forEach(id=>usedHeads.set(id,(usedHeads.get(id)||0)+1));
            }
            poolByBay.set(row,pick);
          }
          // 预算变大时初筛顺序也变。只在奖励层仍有上升空间时补一轮快速候选，比对同一份存档。
          let backup=null;
          const potential=original.some((x,i)=>starts.some(f=>haul(i,f,reach+20)>high(x.best.r.loot.geodes)+eps));
          if(depth>=3&&potential&&width>1&&map){
            const cost=used+teamUsed+sequenceUsed+reviewUsed;
            const res=await underPlan({...a,budget:180},{...io,seed84:true,progress:v=>io.progress?.({...v,
              stage:'快速候选对照 · '+v.stage,used:cost+v.used,budget:budget+v.budget})});
            check();
            if(res?.ok&&res.cells?.length===width&&res.spares.length===saved.length){
              facts.quick=pair(res.cells);facts.quickUsed=res.trials;
              teamUsed+=res.trials;budget+=res.trials;
              for(const [key,value]of res.memo)if(!memo.has(key))memo.set(key,value);
              const mapped=res.cells.map(x=>({...x,row:active.find(row=>row.bay===x.row.bay)}));
              if(mapped.every(x=>x.row))backup={cells:mapped,spares:res.spares,bank:res.bank};
            }
          }
          const edges=original.map((slot,i)=>{
            const options=new Map();
            const record=(row,c,probe=false)=>{
              const k=row.bay+'|'+c.key;
              if(options.has(k))return;
              options.set(k,{row,c,i});
              if(probe){
                const list=targets[i].list;
                const pairs=depth>=3&&targets[i].need>0?2:1;
                for(const from of list.slice(0,pairs))request(i,row,c,from);
                allTeams.add(c.key);c.ids.forEach(id=>allPeople.add(id));
                if(c.ids.some(k=>locked.has(k)))facts.cross++;
              }
            };
            for(const row of active){
              for(const c of poolByBay.get(row))record(row,c,true);
              for(const entry of original)record(row,entry.c,true);
              if(n)for(const c of saved)record(row,c,true);
            }
            record(slot.row,slot.c);
            for(const x of bank84?.[i]||[])record(x.row,x.c);
            if(backup){
              for(const x of backup.bank?.[i]||[]){
                const row=active.find(t=>t.bay===x.row.bay);
                if(row)record(row,x.c);
              }
              record(backup.cells[i].row,backup.cells[i].c);
            }
            return [...options.values()];
          });
          facts.trios=allTeams.size;facts.people=allPeople.size;
          await flush('按掉落层试算新阵容与跨轮换人');
          const tagNow=cells=>cells.map(x=>x.row.bay+'='+x.c.key).join(';');
          const idsNow=cells=>cells.flatMap(x=>x.c.ids).sort().join('|');
          const mustKeep=!n&&saved.length?saved.reduce(union,fresh()):fresh();
          const sortEdges=()=>{
            for(const options of edges)for(const e of options){
              const base=original[e.i];
              e.best=e.c.key===base.c.key&&e.row===base.row?base.best:peek(e.i,e.row,e.c);
              if(!e.best)continue;
              e.points=scoreOf(e.best);e.high=high(e.best.r.loot.geodes);e.fee=spend(e.c);
            }
          };
          const efficient=(x,y)=>y.points-x.points||y.high-x.high||x.fee-y.fee||y.best.value-x.best.value;
          // 每一洞都保有候选。补测当前得分靠前以及能腾出热门队员的选项的全部起点。
          sortEdges();
          for(const choices of edges)for(const row of active){
            const options=choices.filter(e=>e.best&&e.row===row).sort(efficient);
            const keep=options.slice(0,depth+1);
            for(const x of options){
              if(keep.length>=depth*2+1)break;
              if(keep.every(y=>x.c.ids.filter(k=>y.c.ids.includes(k)).length<2))keep.push(x);
            }
            for(const x of keep)for(const f of starts)request(x.i,row,x.c,f);
          }
          await flush('复核入围组合的所有起点');
          sortEdges();
          function combine(){
            let pool=[{...mustKeep,cells:[],mask:0,points:0,high:0,fee:0}];
            const beamWidth=[0,14,24,44,68][depth];
            for(const [idx,line]of edges.entries()){
              check();
              const routes=active.map(row=>line.filter(x=>x.row===row&&x.best?.r.floors>=x.best?.r.from).sort(efficient));
              const buckets=new Map();
              for(const prev of pool)for(const [k,list]of routes.entries()){
                if(prev.mask&(1<<k))continue;
                const mask=prev.mask|(1<<k);
                if(!buckets.has(mask))buckets.set(mask,new Map());
                const offers=buckets.get(mask);let accepted=0;
                for(const e of list){
                  if(!fits(e.c,prev.ids,prev.stones))continue;
                  const h=prev.high+e.high,v=prev.points+e.points;
                  if(idx===width-1&&(h+eps<floorScore||v+eps<basis))continue;
                  const cells=prev.cells.concat(e),state=union(prev,e.c);
                  const key=idsNow(cells)+';'+[...state.stones].sort().join('|');
                  const old=offers.get(key);
                  if(old&&(old.points>v||old.points===v&&old.high>=h))continue;
                  offers.set(key,{...state,mask,cells,points:v,high:h,fee:prev.fee+e.fee});
                  if(++accepted>=6+depth*3)break;
                }
              }
              // 每个洞位组合单独留名额，不让前一个洞的热门队员挤掉其余可行路径。
              pool=[...buckets.values()].flatMap(b=>[...b.values()].sort((a,b)=>b.points-a.points||b.high-a.high||a.fee-b.fee).slice(0,beamWidth));
            }
            return pool.sort((a,b)=>b.points-a.points||b.high-a.high||a.fee-b.fee);
          }
          const lineups=combine(),picked=[];
          for(const x of lineups){
            if(picked.length>=depth+2)break;
            if(picked.length&&picked.every(y=>y.points>=x.points)&&picked.some(y=>x.cells.filter((e,k)=>idSet(e.c)===idSet(y.cells[k].c)).length>=width-1&&
              x.cells.flatMap(e=>e.c.ids).filter(id=>!y.ids.has(id)).length<2))continue;
            picked.push(x);
          }
          if(lineups.length>1&&picked.length<2)picked.push(lineups[1]);
          if(backup)picked.unshift({cells:backup.cells.map((x,i)=>({...x,i}))});
          for(const x of picked)for(const e of x.cells)for(const from of starts)request(e.i,e.row,e.c,from);
          await flush('按顺序核对拆队后的起点');
          const roots=[original],seen=new Set([tagNow(original)]);
          for(const {cells}of picked){
            check();
            if(!n&&saved.length){
              let state=mustKeep;
              if(!cells.every(x=>{if(!fits(x.c,state.ids,state.stones))return false;state=union(state,x.c);return true;}))continue;
            }
            const key=tagNow(cells);if(seen.has(key))continue;
            seen.add(key);facts.checked++;
            const verified=[];
            for(const [i,x]of cells.entries()){
              const blocked=plates(verified),prev=original[i];
              const same=x.row===prev.row&&x.c.key===prev.c.key&&String(blocked)===String(plates(original.slice(0,i)));
              const cell=same?prev:await confirmCell(await measure(x.row,x.c,i,blocked),i,blocked);
              verified.push(cell);
            }
            if(verified.some(x=>x.best.r.floors<x.best.r.from)||premium(verified)+eps<floorScore||bestPts(verified)+eps<basis)continue;
            if(n){
              const prev=schedule84(original),next=schedule84(verified);
              if(next.length<n||prev.some((x,j)=>j<n&&(x.known!==next[j].known||
                 (x.known&&x.themes[0]!==next[j].themes[0]))))continue;
            }
            roots.push(verified);
          }
          const ace=cells=>sum(cells,x=>spend(x.c));
          const order=(x,y)=>bestPts(y)-bestPts(x)||premium(y)-premium(x)||pts(y)-pts(x)||ace(x)-ace(y);
          function finish(cells,reserve){
            facts.now=pair(cells);facts.used=teamUsed-startUsed;
            facts.borrowed=cells.flatMap(x=>x.c.ids).filter(id=>locked.has(id)).length;
            facts.changed=tagNow(cells)!==tagNow(original);
            facts.reserved=reserve.filter((c,j)=>idSet(c)!==idSet(saved[j])).length;
            facts.peopleChanged=cells.flatMap(x=>x.c.ids).filter(id=>!original.some(y=>y.c.ids.includes(id))).length;
            full=cells;
            for(const [i,c]of reserve.entries())later[i]={row:later[i].row,c};
            return facts;
          }
          if(!n)return finish(roots.slice().sort(order)[0],saved);
          // 主题尚未公布时，把同一批刷新出的洞穴一起看。整批领回时，先补齐没出现的主题，
          // 剩余洞位从上一批中无放回补足。零散补派按返程顺序，保留游戏已经公布的下一主题。
          const reservations=dayPlan.forecast;
          const size=UG.slotsMax();
          const cycle=Math.max(1,quantile(original.map(millis).sort(byNumber),.5));
          const simultaneous=a.cadence81==='together'||a.cadence81==='smart'&&
            Math.max(...original.map(millis))+Math.ceil(n/width)*(cycle+120000)<until;
          const joint=simultaneous&&width===size&&active.length===size&&allowed.length===U.THEMES.length&&!occupiedNow.length;
          const groups=[];
          const sets=(options,len)=>{
            let pool=[[]];
            for(const t of options)pool.push(...pool.filter(x=>x.length<len).map(x=>x.concat(t)));
            return pool.filter(x=>x.length===len);
          };
          const allThemes=allowed.slice().sort();
          if(joint){
            let distribution=[{themes:original.map(x=>x.row.theme).sort(),prob:1}];
            for(let j=0;j<n;j+=size){
              const next=new Map();
              for(const branch of distribution){
                const missing=allThemes.filter(t=>!branch.themes.includes(t));
                const possible=missing.length>=size?sets(missing,size):
                  sets(branch.themes,size-missing.length).map(x=>x.concat(missing).sort());
                for(const themes of possible){
                  const key=themes.join('|');
                  if(!next.has(key))next.set(key,{themes,prob:0});
                  next.get(key).prob+=branch.prob/possible.length;
                }
              }
              distribution=[...next.values()];
              groups.push({start:j,len:Math.min(size,n-j),paths:distribution});
            }
          }else{
            for(const [j,x]of reservations.entries()){
              const lane=schedule84(original)[j];
              const options=lane.known?lane.themes:j<size&&likely.length?likely:allThemes;
              groups.push({start:j,len:1,paths:options.map(t=>({themes:[t],prob:1/options.length}))});
            }
          }
          const caveRows=new Map(allowed.map(theme=>[theme,{theme,bay:null}]));
          const cases=[];
          for(const g of groups){
            const exposure=new Map();
            for(const path of g.paths)for(const theme of path.themes)
              exposure.set(theme,(exposure.get(theme)||0)+path.prob/path.themes.length);
            const options=[...exposure].map(([theme,p])=>({row:caveRows.get(theme),p})).sort((x,y)=>y.p-x.p);
            for(let j=0;j<g.len;j++)cases.push(options);
          }
          facts.groups=groups.reduce((v,g)=>v+g.paths.length,0);
          facts.joint=joint;
          const need=Array.from({length:n},(_,j)=>j).sort((x,y)=>{
            const a=targets[x+width],b=targets[y+width];
            return b.need-a.need||b.max-a.max||x-y;
          });
          const merit=new Map();
          function draftOrder(j){
            if(merit.has(j))return merit.get(j);
            const mix=cases[j],leader=mix[0].row.theme;
            const sorted=ranked(leader).map(x=>{
              const values=mix.map(({row,p})=>{
                const v=resolve(row,x);
                return {p,v:v.v/Math.max(1,ranked(row.theme)[0].v)};
              });
              const quality=sum(values,v=>v.v*v.p);
              const score=.72*quality+.18*Math.min(...values.map(t=>t.v))+.1*Math.max(...values.map(t=>t.v));
              return {x,score};
            }).sort((a,b)=>b.score-a.score).map(x=>x.x);
            merit.set(j,sorted);return sorted;
          }
          // 尽量保留原预留队的搭档，给被借走的位置补人。另一路完全拆开，按高阶收益增量轮流选人。
          function reseat(cells,keep){
            let used=cells.reduce((s,x)=>union(s,x.c),fresh());
            const teams=saved.map(()=>[]);
            const put=(j,x)=>{
              if(!canJoin(teams[j],x)||used.ids.has(x.m.uid))return false;
              const stone=x.action?.kind==='on'?x.action.key+'|'+Number(x.m.shiny):null;
              if(stone&&(used.stones.get(stone)||0)>=ns.Mega.ready(x.action.key,x.m.shiny))return false;
              if(stone)used.stones.set(stone,(used.stones.get(stone)||0)+1);
              teams[j].push(x);used.ids.add(x.m.uid);return true;
            };
            const tail=saved.map((_,j)=>j).slice(n),indices=need.concat(tail);
            for(const j of indices){
              if(keep||j>=n)for(const x of saved[j].team)put(j,x);
            }
            for(let k=0;k<U.TEAM;k++)for(const j of indices){
              if(teams[j].length>k)continue;
              if(!(j<n?draftOrder(j):ranked(later[j].row.theme)).some(x=>put(j,x)))return null;
            }
            return teams.map((t,j)=>t.every((x,k)=>x===saved[j].team[k])?saved[j]:crew(t));
          }
          const proposals=[],plans=new Set();
          function propose(cells,reserve){
            if(!reserve||reserve.length!==saved.length)return;
            let state=fresh();
            for(const c of cells.map(x=>x.c).concat(reserve)){
              if(!fits(c,state.ids,state.stones)||!legal(c.team))return;
              state=union(state,c);
            }
            const key=tagNow(cells)+'#'+reserve.map(c=>c.key).join(';');
            if(plans.has(key))return;
            plans.add(key);proposals.push({cells,reserve});
          }
          propose(original,saved);
          if(backup){
            const verified=roots.find(cells=>tagNow(cells)===tagNow(backup.cells));
            if(verified)propose(verified,backup.spares);
          }
          const finalists=roots.slice(1).sort(order).slice(0,depth+1);
          for(const cells of finalists)propose(cells,reseat(cells,true));
          for(const cells of [original,...finalists.slice(0,depth)])propose(cells,reseat(cells,false));
          if(n>=2){
            // 试着互换不同预留队的一名成员，补齐能跨过掉落层的阵容。
            for(const target of need.slice(0,Math.min(n-1,depth))){
              const donor=need.at(-1);
              const ranks=draftOrder(target),prior=saved[target],back=saved[donor];
              const rate=x=>ranks.findIndex(v=>v.m.uid===x.m.uid&&v.m.id===x.m.id);
              const i=prior.team.map(rate),k=back.team.map(rate);
              const a=i.indexOf(Math.max(...i)),b=k.indexOf(Math.min(...k));
              if(i[a]<=k[b])continue;
              const left=prior.team.slice(),right=back.team.slice();
              [left[a],right[b]]=[right[b],left[a]];
              if(!legal(left)||!legal(right))continue;
              const changed=saved.slice();changed[target]=crew(left);changed[donor]=crew(right);
              propose(original,changed);
            }
          }
          facts.proposals=proposals.length;
          async function probe(options,all){
            for(const x of options)for(let j=0;j<n;j++){
              const i=width+j,c=x.reserve[j];
              const floors=all?starts:targets[i].list.slice(0,depth>=3?2:1);
              for(const {row}of cases[j])for(const from of floors)request(i,row,c,from);
            }
            await flush(all?'按主题组合复核预留队与全部起点':'比较预留队在不同洞穴的表现');
          }
          // 遍历一批可用主题的无重复分配。每种刷新结果只计入一份最优可行分配。
          function assign(paths,options){
            let best=null;
            function walk(j,mask,list,p,h){
              if(j===options.length){
                if(!best||p>best.p||p===best.p&&h>best.h)best={list,p,h};
                return;
              }
              for(let k=0;k<paths.themes.length;k++)if(!(mask&(1<<k))){
                const z=options[j].get(paths.themes[k]);
                walk(j+1,mask|(1<<k),list.concat(z),p+z.value,h+z.high);
              }
            }
            walk(0,0,[],0,0);
            return best;
          }
          function testOf(row,c,best,j){
            const r=best.r,i=width+j;
            const chart=map?.[i]?.[r.from]||[],seen=chart.filter(([f])=>f<=r.floors);
            const same=!!map&&r.high81.length===seen.length&&seen.every(([f,t],k)=>r.high81[k].floor===f&&r.high81[k].t===t);
            return {...report({row,c,best}),value:scoreOf(best),high:high(r.loot.geodes),drops:r.high81,
              floor:r.high81.at(-1)?.floor||0,next:same?chart[seen.length]?.[0]||0:0,adjusted:!!map&&!same};
          }
          async function evaluate(x,all){
            check();
            const nowScore=bestPts(x.cells),nowHigh=premium(x.cells);
            let score=nowScore,h=nowHigh,worst=nowHigh;
            const mixed=cases.map(()=>new Map());
            const preceding=plates(x.cells);
            for(const g of groups){
              const options=[];
              for(let j=g.start;j<g.start+g.len;j++){
                const c=x.reserve[j],results=new Map();
                for(const {row}of cases[j]){
                  const b=all?(await measure(row,c,width+j,preceding)).best:peek(width+j,row,c);
                  results.set(row.theme,testOf(row,c,b,j));
                }
                options.push(results);
              }
              let low=Infinity,prob=0;
              for(const path of g.paths){
                const scenario=assign(path,options);
                low=Math.min(low,scenario.h);prob+=path.prob;
                score+=path.prob*scenario.p;h+=path.prob*scenario.h;
                for(const [k,r]of scenario.list.entries()){
                  const map=mixed[g.start+k];
                  if(!map.has(r.theme))map.set(r.theme,{...r,weight:0});
                  map.get(r.theme).weight+=path.prob;
                }
              }
              if(Math.abs(prob-1)>eps)throw Error('主题组合权重异常，请重新规划。');
              worst+=low;
            }
            // 兼顾不利刷新，只有平均得分和高阶收益均不低于对照的方案才能入选。
            const safe=.85*score+.15*worst;
            return {...x,nowScore,nowHigh,score,high:h,safe,worst,mixed};
          }
          const compare=(a,b)=>Math.abs(b.safe-a.safe)>eps?b.safe-a.safe:
            Math.abs(b.score-a.score)>eps?b.score-a.score:b.nowScore-a.nowScore||b.nowHigh-a.nowHigh||ace(a.cells)-ace(b.cells);
          await probe(proposals,false);
          const hints=[];
          for(const x of proposals)hints.push(await evaluate(x,false));
          const leading=hints.slice().sort(compare);
          const chosen=new Set([hints[0],...leading.slice(0,depth>=3?3:2)]);
          const bestNow=hints.slice().sort((x,y)=>y.nowScore-x.nowScore||compare(x,y))[0];
          chosen.add(bestNow);
          await probe([...chosen],true);
          const exact=[];
          for(const x of chosen)exact.push(await evaluate(x,true));
          const control=exact[0],best=exact.filter(z=>z.score+eps>=control.score&&z.high+eps>=control.high).sort(compare)[0];
          const stats=x=>{
            const v=pair(x.cells);
            for(const line of x.mixed)for(const r of line.values())for(let k=0;k<2;k++)v[k]+=r.weight*r.geodes[3+k];
            return v;
          };
          const waits=schedule84(best.cells);
          const forecast=best.mixed.map((line,j)=>{
            const c=best.reserve[j],tests=[...line.values()].sort((a,b)=>b.weight-a.weight),idx=j+width;
            const from=tests[0].from;
            return {index:idx,runN:n0+idx,team:c.team.map(x=>brief(x.m)),changes:c.changes,provisional:true,
              theme:tests[0].theme,from:tests.every(x=>x.from===from)?from:null,
              geodes:Array.from({length:5},(_,i)=>sum(tests,x=>x.weight*x.geodes[i])),candy:sum(tests,x=>x.weight*x.candy),
              day82:{known:!joint&&waits[j].known,wait:waits[j].ms,tests,value:sum(tests,x=>x.weight*x.value)}};
          });
          const nowRows=best.cells.map((x,i)=>{
            const r=x.best.r,chart=map?.[i]?.[r.from]||[],seen=chart.filter(([f])=>f<=r.floors);
            const exact=!!map&&r.high81.length===seen.length&&seen.every(([f,t],k)=>r.high81[k].floor===f&&r.high81[k].t===t);
            return {runN:n0+i,...report(x),team:x.c.team.map(v=>brief(v.m)),floor:r.high81.at(-1)?.floor||0,
              next:exact?chart[seen.length]?.[0]||0:0,adjusted:!!map&&!exact};
          });
          const released=original.filter(x=>!best.cells.some(z=>z.c.ids.some(id=>x.c.ids.includes(id)))).map(x=>{
            const index=best.reserve.slice(0,n).findIndex(c=>idSet(c)===idSet(x.c));
            return {team:x.c.team.map(t=>brief(t.m)),from:x.row.bay,to:index>=0?n0+width+index:null};
          });
          const result=finish(best.cells,best.reserve);
          facts.finalists=exact.length;
          facts.unknown=forecast.filter(x=>!x.day82.known).length;
          facts.worstGain=best.worst-control.worst;
          Object.assign(dayPlan,{now:nowRows,forecast,original:stats(control),control:stats(control),chosen:stats(best),
            saved:released,changed:result.changed,gain:Math.max(0,best.score-control.score),reviewed:exact.length,
            teams:new Set(proposals.flatMap(x=>x.cells.map(t=>t.c.key).concat(x.reserve.map(c=>c.key)))).size,enhanced:true});
          return result;
        }
        const regroup=highPass81&&!a.continue81&&!day82?.reason&&until>60000&&(weights[3]>0||weights[6]>0)&&!teamPass?.refine?.exact
          ?await regroup84(day82):null;
        const choose=(cells,held=[])=>({cells,held,points:pts(cells),total:pts(cells)+held.reduce((s,x)=>s+x.alt.score,0)});
        let winner=choose(full);
        // 还要给后续队留出今日的出发机会。首批返回时间用实测值，更后面的周转按本轮中位时长估算。
        const typical=Math.max(1,quantile(full.map(millis).sort(byNumber),.5));
        function capacity(plan){
          const lanes=windows(plan.cells);
          let trips=full.length;
          for(const [i,lane] of lanes.entries()){
            const next=lane.ms+(plan.held[i]?.alt.ms||0);
            if(next<until)trips+=Math.ceil((until-next)/typical);
          }
          return Math.min(full.length+later.length,trips);
        }
        const baseline=capacity(winner),urgent=new Set();
        const decisions=[];
        const optional=full.filter(x=>automatic(x.row));
        // 只比较同样多的趟次。暂缓的队员按余下序号去下一批洞模拟，每个空位最多承接一趟。
        for(let mask=1;mask<(1<<optional.length);mask++){
          const reserved=optional.filter((x,i)=>mask&(1<<i));
          const picked=full.filter(x=>!reserved.includes(x));
          if(reserved.length>known.length+picked.length)continue;
          const cells=[];
          for(const x of picked){
            const pos=cells.length;
            const blocked=plates(cells);
            cells.push(x===full[pos]?x:await confirmCell(await measure(x.row,x.c,pos,blocked),pos,blocked));
          }
          const lanes=windows(cells);
          if(lanes.length<reserved.length)continue;
          const paths=reserved.length===2?[reserved,reserved.slice().reverse()]:[reserved];
          for(const path of paths){
            const held=[];
            for(const [j,cell] of path.entries()){
              const alt=await future(cell.c,cells.length+j,plates(cells),lanes[j]);
              held.push({cell,alt});
              const prior=alternates.get(cell);
              if(!prior||reserved.length===1)alternates.set(cell,alt);
            }
            const plan=choose(cells,held);
            if(capacity(plan)<baseline){
              if(plan.total>pts(full))for(const {cell} of held)urgent.add(cell);
              continue;
            }
            // 仅有同分小数差异不值得占用等待时间。
            const edge=mode==='tie'&&goal!=='balanced' ? .45 : 1e-7;
            if(plan.total>winner.total+edge||Math.abs(plan.total-winner.total)<=edge&&plan.cells.length>winner.cells.length)winner=plan;
          }
        }
        for(const row of autoRows){
          const cell=full.find(x=>x.row===row);
          if(!cell){
            // 即使当天只剩一趟，也提供同一队在该洞的实测结果。
            const last=full[width-1],blocked=plates(full.slice(0,-1));
            const probe=await confirmCell(await measure(row,last.c,width-1,blocked),width-1,blocked);
            decisions.push({status:'other',...report(probe),team:probe.c.team.map(x=>brief(x.m)),other:report(full[width-1])});
            continue;
          }
          const chosen=winner.cells.find(x=>x.row===row),deferred=winner.held.find(x=>x.cell===cell);
          const here=chosen||cell,alt=deferred?.alt||alternates.get(cell);
          const pos=chosen?winner.cells.indexOf(chosen):full.indexOf(cell);
          const before=(chosen?winner.cells:full).slice(0,pos);
          let other=null;
          for(const route of active)if(route!==row){
            const heldBefore=plates(before),ref=await measure(route,cell.c,pos,heldBefore);
            const compare=report(verified.get(JSON.stringify([route.theme,cell.c.key,n0+pos,heldBefore.slice().sort()]))||ref);
            if(!other||compare.score>other.score)other=compare;
          }
          decisions.push({status:chosen?'send':'hold',urgent:!!chosen&&urgent.has(cell),...report(here),team:cell.c.team.map(x=>brief(x.m)),other,alt});
        }
        const auto80={decisions,confirmed:verified.size,full:pts(full),compared:winner.total,extra:teamUsed+reviewUsed-started,
          held:winner.held.length,wait:winner.held[0]?.alt.wait||0};
        if(day82?.now&&winner.held.length)day82.reduced=winner.held.length;
        return {...winner,auto80:autoRows.length?auto80:null,allocation81,day82,regroup};
      }
      const choice80=autoRows.length||highPass81||local72&&io.confirm80?await decideThemes():null;
      const chosen80=choice80?.cells||orders[0].cells;
      function summary(r){
        return {from:r.from,floors:r.floors,geodes:r.loot.geodes.slice(),candy:r.loot.candy||0,ms:r.ms};
      }
      const total={geodes:[0,0,0,0,0],score:0,shards:0,money:0,candy:0,fossils:0,plates:0,ms:0};
      const slots=[];
      const forecast=[];
      const sum=(o,r)=>{r.geodes.forEach((g,i)=>o.geodes[i]+=g||0);o.candy+=r.candy||0;};
      for(const [i,cell] of chosen80.entries()){
        const {row,c,results,best:b}=cell,r=b.r;
        const steps=results.map(x=>({...summary(x.r),score:Math.round(x.value),rawScore:x.value,avg:x.avg,trials:x.trials,
          expectedLegend:x.leg,expectedSupreme:x.sup,avgMs:x.avgMs,passRate:x.chance,support:x.support})).sort((x,y)=>x.from-y.from);
        const reviews=a.online?starts.map(f=>results.find(x=>x.r.from===f).review):null;
        const review=a.online?b.review:await evalOne(row,c,r.from,i,false);
        if(!review||review.from!==r.from||!steps.some(v=>v.from===r.from&&v.rawScore===b.value))
          throw Error('选层与复核不一致，已停止生成。');
        slots.push({idx:i,runN:n0+i,range80:b.range80,high81:r.high81||[],reviews,precision:precisionOf(results),timeOption:cell.timeOption,theme:row.theme,bay:row.bay,team:c.team.map(x=>brief(x.m)),changes:c.changes,alternatives:steps,
          ...summary(r),plates72:r.plates,fossils72:r.fossils,lost:r.lost||null,shards:r.loot.shards,money:r.loot.money,score:Math.round(b.value),samples:review.n,
          low:review.min,high:review.max,meanFloor:Math.round(review.mean),review});
        sum(total,r.loot);total.score+=b.value;total.ms+=r.ms;total.shards+=r.loot.shards;total.money+=r.loot.money;
        total.fossils+=r.fossils.length;total.plates+=r.plates.length;
      }
      if(a.online)total.score=choice80?.points??orders[0].points;
      const projection={geodes:Array(5).fill(0),candy:0};
      for(const sl of slots)sum(projection,a.online?sl.review.expected:sl);
      for(const {cell,alt} of choice80?.held||[]){
        sum(projection,alt);
        forecast.push({index:slots.length+forecast.length,runN:n0+slots.length+forecast.length,theme:alt.themes[0],from:alt.from,hold80:alt,
          team:cell.c.team.map(x=>brief(x.m)),changes:cell.c.changes,geodes:alt.geodes,candy:alt.candy,provisional:true});
      }
      const future82=choice80?.day82?.forecast||[];
      if(!choice80?.day82)await prepare(later.flatMap(({row,c},i)=>starts.map(f=>[row,c,f,n0+width+i])),'估算剩余趟次');
      for(const [i,{row,c}] of later.entries()){
        if(future82[i]){
          const x=future82[i];
          if(x.runN!==n0+width+i||x.team.some((m,j)=>m.uid!==c.team[j].m.uid||m.id!==c.team[j].m.id))throw Error('预留队伍与出发序号不一致。');
          sum(projection,x);forecast.push(x);continue;
        }
        if(choice80?.day82)continue; // 不把预计重置前派不出的趟次数进今日收益。
        const results=[];
        for(const f of starts){
          const r=await simulateOption(row,c,f,n0+width+i,'估算剩余趟次');
          results.push({r,value:estimated(r)});
        }
        const stats=estimateStarts(new Map(results.map(x=>[x.r.from,[x.r]])));
        for(const x of results)x.value=stats.get(x.r.from).score;
        const top=results.sort((x,y)=>y.value-x.value)[0].r;
        // 预留队实际的主题可能变化。汇总一组终点，不直接把胜出那次的最高层算进全天。
        const valid=results.map(x=>x.r).filter(z=>z.from<=top.from||z.floors>=z.from+9);
        const forecasts=valid.map(z=>expectedLootOf(top.from,z.floors));
        const e={geodes:meanLoot(top).geodes.map((_,i)=>average(forecasts.map(x=>x.geodes[i]||0))),
          candy:average(forecasts.map(x=>x.candy||0))};
        sum(projection,e);
        forecast.push({index:width+i,theme:row.theme,from:top.from,team:c.team.map(x=>brief(x.m)),changes:c.changes,
          geodes:e.geodes,candy:e.candy,provisional:true,samples:valid.length});
      }
      let assigned82=fresh();
      for(const cell of [...chosen80,...(choice80?.held||[]).map(x=>x.cell),...later]){
        if(!fits(cell.c,assigned82.ids,assigned82.stones))throw Error('队员或超级石在全日分配中发生冲突。');
        assigned82=union(assigned82,cell.c);
      }
      const orderList=choice80&&chosen80!==orders[0].cells
        ? (slots.length?[{bays:slots.map(s=>s.bay+1),score:Math.round(total.score),starts:slots.map(s=>s.from)}]:[])
        : orders.filter(o=>!o.duplicate72).map(o=>({bays:o.path.map((k,i)=>(o.cells?.[i]||current[k]).row.bay+1),score:Math.round(o.points),
        starts:o.path.map((k,i)=>(o.cells?.[i]||matrix[i][k]).best.r.from)}));
      if(stop())throw Error('已停止规划');
      ensurePeriod(day,phase);
      return {ok:true,day,phase,perDay,sent,runs:slots.length,left,n0,budget,used:used+teamUsed+reviewUsed+sequenceUsed,sequenceUsed,searchUsed:used,searchLimit,
        regroup:choice80?.regroup,day82:choice80?.day82,allocation81:choice80?.allocation81,auto80:choice80?.auto80,teamUsed,teamPass,reviewUsed,reviewN,pool:pool.length,spare:pool.length-best.ids.size,
        limitDay,remaining,strategy,strategyUsed:strategy?.entries[strategy.selected].labels[0],reserveMode:choice80?.day82?'sequence':adaptive?'adaptive':visible?'visible':steady?'day':'current',
        slots,forecast,projection,timeRule,changesTested,total,starts,weights,goal,lootMode:mode,online:!!a.online,orderList,board,
        themes:slots.map(x=>x.theme),note:count<remaining?'按当前可用队员最多安排 '+count+' 趟，后续如有队员归队会重新计算。':''};
    }


    /* 在存档的副本上跑一段游戏代码；真正载入的那份（以及正在玩的游戏）都不受影响。 */
    const onCopy = (fn, snap) => G.sandbox(JSON.parse(snap || JSON.stringify(G.S)), fn);

    /* 试孵：在副本里用游戏自己的 hatchEgg 把这颗蛋孵出来，看结果是不是「重复 → 换成经验」。 */
    function dryHatch(uid, snap) {
      need();
      return onCopy(() => {
        const egg = (G.pension().eggs || []).find((e) => String(e.uid) === String(uid));
        if (!egg) return { found: false, ok: false };
        egg.hatchAt = 0;
        const r = G.hatchEgg(egg.uid);
        if (!r || r.error) return { found: true, ok: false, error: r ? String(r.error) : '' };
        return { found: true, ok: true, duplicate: !!r.duplicate, shiny: r.mon ? !!r.mon.shiny : null, id: r.mon ? r.mon.id : r.id };
      }, snap);
    }

    /* 试产：在副本里让培育屋立刻生出下一颗蛋（分别按喂 / 不喂靛莓果），返回这颗蛋的真实结果。 */
    function dryLay(berry, snap) {
      return onCopy(() => {
        const pen = G.pension();
        if (!G.pensionHasDitto() || !G.pensionLayers().length) return null;
        const goal = G.pensionEggGoal();
        pen.eggs = [];
        pen.open = Object.assign({}, pen.open, { eggs: C.PENSION.INCUBATOR });
        if (berry) pen.bx = 1; else delete pen.bx;
        Object.assign(pen, { egg: goal, eggGoal: goal, tick: G.time() - 1000 });
        G.pensionTick();
        const egg = pen.eggs[0];
        if (!egg) return null;
        const rate = G.eggRate(egg);
        return { k: egg.k, id: egg.id, sp: egg.sp ? +egg.sp : 0, bx: egg.bx ? 1 : 0, rate, shiny: G.fixedRoll('egg', egg.k) < rate };
      }, snap);
    }

    /* 让内容脚本核对自己的移植是否仍与游戏一致。 */
    function selfcheck() {
      need();
      const S = G.S, snap = JSON.stringify(S);
      const out = { gemKinds: UG.gemKinds(), layers: G.pensionLayers().map((x) => x.mon.uid), dayKey: UG.dayKey() };
      out.checkUnder = [UG.unlocked(), UG.perDay(), UG.slotsMax(), UG.starts(), U.FLOORS, U.LOOT_MULT || 1, U.FOE_RANKS || null, U.EXTRA_FIGHTS || null];
      out.checkMega = [(ns.Mega?.GEMS || []).length, (ns.KALOS?.megas || []).filter(m => G.isSupreme?.(m.id)).map(m => m.id)];
      out.checkGems = Object.fromEntries([...new Set(G.ownedMons().map(m => m.id))].filter(id => G.DEX[id]).map(id => [id, UG.gemKeys(id)]));
      out.eggs = (G.pension().eggs || []).map((e) => {
        try {
          const rate = G.eggRate(e);
          const shiny = 'shiny' in e ? !!e.shiny : (Number.isInteger(e.k) ? G.fixedRoll('egg', e.k) < rate : null);
          const hatch = dryHatch(e.uid, snap);
          return { uid: e.uid, rate, shiny, dup: hatch.ok ? hatch.duplicate : null };
        } catch (err) { return { uid: e.uid, error: String(err && err.message || err) }; }
      });
      try { out.nextEgg = S.trainer ? [dryLay(false, snap), dryLay(true, snap)] : null; } catch (err) { out.nextEgg = null; }
      out.shinyRates = Object.fromEntries(ns.STORY.REGIONS.filter((r) => r.key).map((r) => [r.key, G.shinyRate(r.key)]));
      out.rolls = S.trainer ? [G.fixedRoll('egg', 1, 0), G.fixedRoll('geode0', 0, 9)] : null;
      return out;
    }

    /* 游戏当前存档下的真实宝石池（每档晶洞能开出的宝石 key），供内容脚本预测直接采用 */
    function gemPools() {
      need();
      return UG.gemKinds();
    }

    return { swiftReady, runUGTrial, floorReview, compareStarts, loadSave, setClock, get clockOffset() { return clockOffset; }, advise, simulate, exactSimulate, exactPlan: underPlan, underExactSearch, underSearch, underStarts, seedOf, selfcheck, gemPools, dryHatch, onLoad: (fn) => loadHooks.push(fn), get loaded() { return loaded; } };
  }

  return { VERSION: 1, boot, extract, createEngine, hash, DEFAULT_SEEDS };
});
