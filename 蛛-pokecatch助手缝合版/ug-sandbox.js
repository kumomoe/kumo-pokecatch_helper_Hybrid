(() => {
  'use strict';

  function createEngineRuntime(swiftKit) {
    const noop = () => {};
    const ctor = function () {};
    const BUILTINS = [
      'Array', 'Object', 'Number', 'String', 'Boolean', 'Symbol', 'BigInt', 'Function',
      'Date', 'RegExp', 'Error', 'TypeError', 'RangeError', 'SyntaxError', 'ReferenceError',
      'Map', 'Set', 'WeakMap', 'WeakSet', 'Promise', 'Proxy', 'Reflect', 'JSON', 'Intl',
      'ArrayBuffer', 'SharedArrayBuffer', 'DataView', 'Int8Array', 'Uint8Array', 'Uint8ClampedArray',
      'Int16Array', 'Uint16Array', 'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array',
      'BigInt64Array', 'BigUint64Array', 'URL', 'URLSearchParams', 'TextEncoder', 'TextDecoder',
      'AbortController', 'AbortSignal', 'crypto', 'structuredClone',
      'isNaN', 'isFinite', 'parseInt', 'parseFloat', 'encodeURI', 'decodeURI',
      'encodeURIComponent', 'decodeURIComponent', 'atob', 'btoa', 'Infinity', 'NaN', 'undefined',
    ];
    const NULL_PROPS = new Set([
      'nextSibling', 'previousSibling', 'parentNode', 'parentElement', 'firstChild', 'lastChild',
      'firstElementChild', 'lastElementChild', 'nextElementSibling', 'previousElementSibling', 'offsetParent',
    ]);
    const NULL_CALLS = new Set(['nextNode', 'previousNode', 'closest']);

    function makeStub() {
      const nil = () => null;
      const stub = new Proxy(function () {}, {
        get(_t, prop) {
          if (prop === Symbol.toPrimitive) return () => '';
          if (prop === 'then' || prop === 'catch' || prop === 'finally') return undefined;
          if (prop === Symbol.iterator) return function* () {};
          if (prop === 'length' || prop === 'size') return 0;
          if (prop === 'hidden') return true;
          if (prop === 'matches') return false;
          if (prop === 'toString' || prop === 'valueOf') return () => '';
          // 标题页会从 template 取节点，并读取查询结果的父节点。
          if (prop === 'querySelector') return () => new Proxy(stub, {
            get(target, key) { return key === 'parentNode' ? stub : target[key]; }
          });
          if (prop === 'createElement') return name => name === 'template' ? { content: { firstElementChild: stub } } : stub;
          if (NULL_PROPS.has(prop)) return null;
          if (NULL_CALLS.has(prop)) return nil;
          return stub;
        },
        set: () => true,
        has: () => true,
        deleteProperty: () => true,
        apply: () => stub,
        construct: () => stub,
      });
      return stub;
    }

    function makeEnv(real, lang) {
      const stub = makeStub();
      const store = new Map();
      const state = { timers: false };
      const localStorage = {
        getItem: (k) => (store.has(String(k)) ? store.get(String(k)) : null),
        setItem: (k, v) => { store.set(String(k), String(v)); },
        removeItem: (k) => { store.delete(String(k)); },
        clear: () => { store.clear(); },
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
      g.Math = Object.create(real.Math);
      Object.assign(g, {
        console: { log: noop, info: noop, debug: noop, warn: noop, error: noop, table: noop, group: noop, groupEnd: noop, trace: noop },
        document: stub, localStorage, sessionStorage: localStorage,
        navigator: { language: 'zh-CN', languages: ['zh-CN'], userAgent: 'SpiderUGSandbox', onLine: false, maxTouchPoints: 0, clipboard: stub },
        location: {
          origin: 'https://pokecatch-online.app', href: 'https://pokecatch-online.app/', protocol: 'https:',
          host: 'pokecatch-online.app', hostname: 'pokecatch-online.app', pathname: '/', hash: '', search: '',
          reload: noop, replace: noop, assign: noop,
        },
        history: stub, screen: { width: 1280, height: 800, orientation: stub }, innerWidth: 1280, innerHeight: 800, devicePixelRatio: 1,
        setTimeout: (fn, ms, ...a) => {
          if (state.timers && !(ms > 0)) {
            Promise.resolve().then(() => { try { fn(...a); } catch {} });
          }
          return 0;
        },
        clearTimeout: noop, setInterval: noop, clearInterval: noop, requestAnimationFrame: noop, cancelAnimationFrame: noop,
        requestIdleCallback: noop, cancelIdleCallback: noop,
        queueMicrotask: (fn) => Promise.resolve().then(fn),
        performance: { now: () => (real.performance ? real.performance.now() : Date.now()), mark: noop, measure: noop, getEntriesByType: () => [] },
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
      return { g, store, state };
    }

    function runInEnv(env, code, slot) {
      const names = Object.keys(env.g);
      const fn = new Function(...names, '__ugSlot', code);
      return fn(...names.map((k) => env.g[k]), slot);
    }

    // ---- 加速：一场模拟里不会变的数值只算一次 ----
    // 游戏每走一步都会重算等级上限、能力值和招式，并整理一遍存档，占了绝大部分时间。
    // 这里只记住这些函数自己算出的结果，不改任何规则。找不到对应函数时照原样运行。
    function hookFast(code) {
      const W = '[\\w$]+';
      const detour = (hook, f, a, b, head) => 'function ' + f + '(' + a + ',' + b + '){return __ugSlot.' + hook
        + '?__ugSlot.' + hook + '(' + f + '__ug,' + a + ',' + b + '):' + f + '__ug(' + a + ',' + b + ')}'
        + head.replace('function ' + f + '(', () => 'function ' + f + '__ug(');
      return code
        // 每步开头的存档整理
        .replace(new RegExp('function ' + W + '\\(\\)\\{(' + W + ')\\.S\\.adv\\|\\|\\(\\1\\.S\\.adv=' + W + '\\(\\),' + W + '\\(0\\)\\);const '),
          (m, n) => m.replace('{', () => '{if(__ugSlot.tidy&&__ugSlot.tidy(' + n + '.S.adv))return ' + n + '.S.adv;'))
        // 对某个对手的最佳招式
        .replace(new RegExp('function (' + W + ')\\((' + W + '),(' + W + ')\\)\\{Array\\.isArray\\(\\3\\)\\|\\|\\(\\3=\\[\\3\\]\\);const '),
          (m, f, a, b) => detour('best', f, a, b, m))
        // 换人时的对阵评分
        .replace(new RegExp('function (' + W + ')\\((' + W + '),(' + W + ')\\)\\{const (' + W + ')=' + W + '\\(\\)\\?\\.battle;' + W + '\\.b!==\\4&&'),
          (m, f, a, b) => detour('match', f, a, b, m))
        // 同一趟每层会遇到什么也与队伍无关
        .replace(new RegExp('=(' + W + '\\((' + W + '),' + W + '\\(\\2\\),(' + W + '),' + W + '\\?' + W + '\\.awayDice\\(`under\\|\\$\\{(' + W + ')\\}\\|plan`\\):Math\\.random\\))'),
          (m, call, theme, start, seed) => '=(__ugSlot.route?__ugSlot.route(()=>' + call + ',' + [theme, start, seed].join() + '):' + call + ')')
        // 同一趟的掉落与队伍无关，按到达层数截取即可
        .replace(new RegExp('loot:(' + W + ')\\((' + W + '),(' + W + '),(' + W + '),(' + W + ')\\),foes:'),
          (m, f, a, b, c, d) => 'loot:__ugSlot.loot?__ugSlot.loot(' + [f, a, b, c, d].join() + '):' + f + '(' + [a, b, c, d].join() + '),foes:');
    }

    function makeFast(ns, slot) {
      const G = ns.Game, story = ns.STORY, weather = ns.WEATHER;
      const fast = { on: false, dead: false };
      let stats, hps, learns, keys, names, scenes, loots, routes, scene, cave, tidied, tidyCount;
      fast.reset = () => {
        stats = new WeakMap(); hps = new WeakMap(); learns = new WeakMap(); keys = new WeakMap();
        names = new Map(); scenes = new Map(); loots = new Map(); routes = new Map();
        fast.begin();
      };
      fast.begin = () => { scene = cave = tidied = null; tidyCount = 0; };
      const undo = [];
      const wrap = (owner, key, make) => {
        const native = owner?.[key];
        if (typeof native !== 'function') throw new Error('缺少 ' + key);
        owner[key] = make(native);
        undo.push(() => { owner[key] = native; });
      };
      fast.off = () => {
        fast.on = false;
        fast.dead = true;
        for (const restore of undo) restore();
        slot.tidy = slot.best = slot.match = slot.route = slot.loot = null;
      };
      const same = (c, m) => c && c.id === m.id && c.level === m.level && c.rank === m.rank && c.mult === m.statMult
        && c.hpMult === m.hpMult && c.taste === m.taste && c.shiny === m.shiny && c.foe === m.foe && c.ban === m.ban;
      const note = (m, value) => ({ id: m.id, level: m.level, rank: m.rank, mult: m.statMult, hpMult: m.hpMult, taste: m.taste, shiny: m.shiny, foe: m.foe, ban: m.ban, value });
      const perMon = (cache, m, make) => {
        const seen = cache().get(m);
        if (same(seen, m)) return seen.value;
        const value = make();
        cache().set(m, note(m, value));
        return value;
      };
      try {
        let cap = null;
        wrap(story, 'levelCap', (native) => function (adv) {
          if (!fast.on || !adv) return native.call(this, adv);
          const count = adv.badges?.length || 0;
          if (!cap || cap.badges !== adv.badges || cap.count !== count || cap.unlocked !== adv.unlocked) {
            cap = { badges: adv.badges, count, unlocked: adv.unlocked, value: native.call(this, adv) };
          }
          return cap.value;
        });
        wrap(G, 'statsOf', (native) => (m, raw) => (!fast.on || raw ? native(m, raw) : perMon(() => stats, m, () => native(m, raw))));
        wrap(G, 'maxHp', (native) => (m) => (fast.on ? perMon(() => hps, m, () => native(m)) : native(m)));
        wrap(G, 'curHp', (native) => (m) => {
          if (!fast.on) return native(m);
          const max = G.maxHp(m);
          return m.hp == null ? max : Math.min(m.hp, max);
        });
        wrap(G, 'learnOf', (native) => (m) => (fast.on ? perMon(() => learns, m, () => native(m).filter(([level]) => level <= m.level)) : native(m)));
        for (const key of ['movePower', 'moveAcc', 'minPower']) wrap(G, key, (native) => {
          const seen = new Map();
          return (move, m) => {
            if (!fast.on || m?.learn) return native(move, m);
            let value = seen.get(move);
            if (value === undefined) seen.set(move, value = native(move, m));
            return value;
          };
        });

        // 下面几项按「谁对谁」记：同样的两只精灵在不同队伍、不同场次里结果相同。
        // 天气和昼夜会影响伤害，分开存放；地下通道的节点同属一处场景，遇到例外就照原样算。
        const inCave = () => {
          const adv = G.S.adv, node = adv?.nodes?.[adv.node];
          if (!node || node.weatherDamage || adv.zone || adv.event) return false;
          if (cave) return node === cave || (node.name === cave.name && node.scene === cave.scene && node.bg === cave.bg);
          const id = ns.DAYTIME.phase().key + '|' + weather.current(node);
          cave = node;
          scene = scenes.get(id);
          if (!scene) scenes.set(id, scene = { best: new Map(), match: new Map(), mult: new Map() });
          return true;
        };
        const keyOf = (m) => {
          const seen = keys.get(m);
          if (same(seen, m)) return seen.value;
          const name = JSON.stringify([m.id, m.level, m.rank || 0, m.shiny ? [m.uid, m.src] : 0, m.taste ?? 0, m.statMult ?? 1, m.hpMult ?? 1, !!m.foe,
            m.ban || 0, /^[tc]:/.test(m.uid || '') ? m.uid : 0]);
          let id = names.get(name);
          if (id === undefined) names.set(name, id = names.size + 1);
          keys.set(m, note(m, id));
          return id;
        };
        const pairOf = (a, b) => keyOf(a) * 2097152 + keyOf(b);
        const ailments = [];
        const ailment = (m) => {
          if (!m.status) return 0;
          const at = ailments.indexOf(m.status);
          return at < 0 ? ailments.push(m.status) : at + 1;
        };
        const recall = (map, key, make) => {
          let value = map.get(key);
          if (value === undefined) map.set(key, value = make());
          return value;
        };
        wrap(weather, 'damageMult', (native) => function (node, type) {
          return fast.on && inCave() ? recall(scene.mult, type, () => native.call(this, node, type)) : native.call(this, node, type);
        });
        // 威力看血量的招式（v0.6.40 起），每次出手都可能换一招，不能记住
        const lives = new Map();
        const live = (m) => {
          const key = m.id + '|' + m.level + '|' + (m.ban ? JSON.stringify(m.ban) : ''), C = ns.CONFIG;
          return recall(lives, key, () => !!(C.POWER_HP || C.POWER_IF) && ns.Game.learnOf(m).some(([level, move]) => level <= m.level && (C.POWER_HP?.[move] || C.POWER_IF?.[move]?.half)));
        };
        slot.best = (native, a, b) => (fast.on && !Array.isArray(b) && !live(a) && inCave()
          ? recall(scene.best, (pairOf(a, b) * 16 + ailment(a)) * 16 + ailment(b), () => Object.freeze(native(a, b))) : native(a, b));
        slot.match = (native, a, b) => (fast.on && inCave() ? recall(scene.match, pairOf(a, b), () => native(a, b)) : native(a, b));
        // 存档整理做过几遍后不会再有变化
        slot.tidy = (adv) => {
          if (!fast.on || !adv) return false;
          if (tidied !== adv) { tidied = adv; tidyCount = 0; }
          return ++tidyCount > 3;
        };
        slot.route = (make, theme, start, seed) => {
          if (!fast.on || !theme?.key || seed == null) return make();
          const key = seed + '|' + start + '|' + theme.key, route = routes.get(key) || make();
          // 路线较占内存，只留最近几条
          routes.delete(key);
          routes.set(key, route);
          if (routes.size > 6) routes.delete(routes.keys().next().value);
          return route;
        };
        slot.loot = (native, floors, theme, start, seed) => {
          if (!fast.on || !theme?.key) return native(floors, theme, start, seed);
          const key = seed + '|' + start + '|' + theme.key;
          let list = loots.get(key);
          if (!list || list.length < floors) loots.set(key, list = native(Math.max(floors, Math.min(ns.CONFIG.UNDERGROUND.FLOORS, floors + 30)), theme, start, seed));
          return list.slice(0, floors);
        };
        fast.reset();
      } catch {
        fast.off();
      }
      return fast;
    }

    function bootGame(src) {
      const env = makeEnv(globalThis, 'zh-Hans');
      const slot = { ns: null };
      let code = hookFast(swiftKit ? swiftKit.expose(String(src || ''), '__ugSlot') : String(src || ''));
      let hooked = 0;
      code = code.replace(/__seal\s*:\s*function\s*\(\s*\)\s*\{/, () => {
        hooked++;
        return '__seal:function(){__ugSlot.ns=this;return;';
      });
      const opened = !hooked && swiftKit?.openTable(code, '__ugSlot');
      if (opened && opened !== code) { code = opened; hooked++; }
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
            code = code.slice(0, pos) + ',' + gt[1] + '=(__ugSlot.ns=' + nsName + ',globalThis),' + code.slice(pos + gt[0].length);
            hooked++;
          }
        }
      }
      if (!hooked) throw new Error('无法识别游戏脚本模块入口');
      let err = null;
      try { runInEnv(env, code, slot); } catch (e) { err = e; }
      const ns = slot.ns;
      if (!ns || !ns.Game || !ns.Underground || !ns.Adventure || !ns.CONFIG) {
        throw new Error('游戏副本启动失败' + (err ? '：' + (err.message || err) : ''));
      }
      let swift = null;
      try { if (slot.inner) swift = swiftKit.create(ns, slot.inner); } catch {}
      return { ns, env, swift, fast: makeFast(ns, slot) };
    }

    let booted = null;
    let bootedBundle = '';
    let loaded = false;
    let lentMons = new Map();
    let lentHooked = null;

    // 好友借来的队员不在存档里。战斗中游戏按 uid 向 FriendLend.mon 找人，找不到会直接少一名队员，
    // 因此由这里补上。只改沙盒里的游戏副本。
    function useLent(ns, list) {
      lentMons = new Map((Array.isArray(list) ? list : []).filter((m) => m?.uid && m.lent).map((m) => [m.uid, m]));
      if (!lentMons.size || lentHooked === ns.FriendLend) return;
      const lend = ns.FriendLend;
      if (typeof lend?.mon !== 'function') throw new Error('游戏副本没有好友助战');
      const native = lend.mon;
      lend.mon = (uid) => lentMons.get(uid) || native(uid);
      lentHooked = lend;
    }

    function loadSave(saveJson, lent) {
      if (!booted) throw new Error('沙盒未启动');
      const { ns, env } = booted;
      useLent(ns, lent);
      // 游戏读存档时会逐只整理仓库，上千只要几百毫秒。页面里的存档早已整理过，先空着仓库读入，再把精灵放回去
      const { mons, team, ...rest } = typeof saveJson === 'string' ? JSON.parse(saveJson) : saveJson;
      env.store.clear();
      env.store.set(ns.CONFIG.SAVE_KEY, JSON.stringify({ ...rest, mons: [], team: [] }));
      ns.Game.load();
      Object.assign(ns.Game.S, { mons, team });
      booted.fast.reset();
      booted.swift?.reset();
      loaded = true;
      return { ok: true };
    }

    // 2 直接推演，1 游戏原本的算法（记住算过的数值），0 完全原样
    const level = () => (booted.swift ? 2 : booted.fast.dead ? 0 : 1);

    async function runSim(...args) {
      if (!booted || !loaded) throw new Error('沙盒未就绪');
      return simulate(level(), ...args);
    }

    async function runList(list) {
      const out = [];
      for (const m of list) {
        try {
          const res = await runSim(m.uids, m.themeKey, m.start, m.seed, m.withLoot, m.depthCap, m.sky, m.bans);
          out.push({ ...typeof res === 'object' && res !== null ? res : { floors: res }, id: m.id, ok: true });
        } catch (e) { out.push({ id: m.id, ok: false, error: String(e?.message || e) }); }
        globalThis.spiderBeat?.();
      }
      return out;
    }

    // 开始计算前的自检：用存档里的精灵打几场，结果必须和游戏原本的算法完全相同，否则降一档再比。
    // 同一场最多比两次，两次都有出入才算不合格。返回可用的档位
    async function check(from, count) {
      if (!booted || !loaded) return 0;
      const startedAt = Date.now(), { ns } = booted, G = ns.Game;
      const power = (m) => G.statTotal(m);
      const own = [...(G.S.mons || [])].sort((a, b) => power(b) - power(a)).map((m) => m.uid);
      const lent = [...lentMons.keys()], themes = ns.CONFIG.UNDERGROUND.THEMES;
      if (own.length < 3) return level();
      for (let k = from; level() && k < from + count; k++) {
        const team = [0, 1, 2].map((i) => own[(k * 3 + i) % Math.min(own.length, 30)]);
        if (lent.length && k % 2) team[2] = lent[k % lent.length];
        if (new Set(team).size < 3 || G.isArceus && team.filter((uid) => G.isArceus(G.getMon(uid)?.id ?? lentMons.get(uid)?.id)).length > 1) continue;
        if (k > from && Date.now() - startedAt > 1500) break;
        const args = [team, themes[k % themes.length].key, k % 3 ? 1 : 100, 'check:' + k, 'detail', 0, k % 4 < 2 ? 'night' : 'day'];
        for (let round = 0, same = false; level() && !same;) {
          const native = await simulate(0, ...args);
          try { same = JSON.stringify(await simulate(level(), ...args)) === JSON.stringify(native); } catch {}
          if (!same && ++round > 1) { round = 0; lower(level() - 1); }
          globalThis.spiderBeat?.();
        }
      }
      return level();
    }

    function lower(to) {
      if (!booted) return;
      if (to < 2) booted.swift = null;
      if (to < 1) booted.fast.off();
    }

    async function simulate(quick, uids, themeKey, start, seed, withLoot = false, depthCap = 0, sky = null, bans = null) {
      const { ns, env, fast, swift } = booted;
      const G = ns.Game, UG = ns.Underground;
      // 借来的精灵每场都用全新的一份：战斗会在精灵身上留下痕迹，沿用同一份会影响下一场
      if (lentMons.size) lentMons = new Map([...lentMons].map(([uid, { hp, status, ...mon }]) => [uid, mon]));
      const mons = uids.map((u) => G.getMon(u)).filter(Boolean);
      if (mons.length !== uids.length) throw new Error('队伍成员未找到');
      // bans：这一场临时用的禁招，打完换回
      const usual = bans ? mons.filter((m) => bans[m.uid]).map((m) => [m, m.ban]) : [];
      for (const [m] of usual) m.ban = bans[m.uid];
      env.state.timers = true;
      fast.on = quick > 0;
      fast.begin();
      // 昼夜会影响幽灵、恶系招式的伤害：按预计派出的时段模拟，不受计算时刻影响
      if (sky) ns.DAYTIME?.force?.(sky);
      try {
        const r = quick === 2 ? swift.run(mons, UG.themeOf(themeKey), start, seed) : await UG.simulate(mons, UG.themeOf(themeKey), start, seed);
        const rawFloors = Math.max(0, Math.floor(+r?.floors || 0));
        const cap = Math.max(0, Math.floor(Number(depthCap) || 0));
        const floors = cap > 0 ? Math.min(rawFloors, cap) : rawFloors;
        if (!withLoot) return floors;
        let legend = 0, supreme = 0;
        const detail = withLoot === 'detail';
        const rewards = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        const items = {}, fossils = {};
        let plates = 0;
        const supremeFloors = [];
        const U = G.S?.under || {};
        const megaOpen = !!ns.Mega?.open?.();
        const loot = Array.isArray(r?.loot) ? r.loot.slice(0, floors) : [];
        const addGeode = (tier, floor) => {
          if (tier === 4 && megaOpen) {
            supreme++;
            if (detail) supremeFloors.push(floor);
          } else if (tier === 3) legend++;
          else if (detail && tier >= 0 && tier <= 2) rewards[4 - tier]++;
        };
        for (const [index, entries] of loot.entries()) {
          if (!Array.isArray(entries)) continue;
          for (const e of entries) {
            if (!e) continue;
            if (e.k === 'geode') {
              addGeode(e.t, index + 1);
            } else if (e.k === 'plate' && e.type) {
              const owned = !!(U.plates?.[e.type] || (ns.FORMS?.plateForm && G.owns?.(ns.FORMS.plateForm(e.type))));
              if (!owned) plates++;
              if (owned) {
                if (e.t === 4 && megaOpen) { supreme++; if (detail) supremeFloors.push(index + 1); }
                else if (e.t === 3) legend++;
              else if (detail && e.t >= 0 && e.t <= 2) rewards[4 - e.t]++;
              }
            } else if (detail) {
              if (e.k === 'item') {
                if (e.id === 'rare-candy') rewards[5]++;
                else { rewards[8]++; items[e.id] = (items[e.id] || 0) + 1; }
              }
              else if (e.k === 'fossil') { rewards[6]++; fossils[e.id] = (fossils[e.id] || 0) + 1; }
              else if (e.k === 'shards') rewards[7] += Number(e.n) || 0;
              else if (e.k === 'money') rewards[9] += Number(e.n) || 0;
            }
          }
        }
        if (!detail) return { floors, supreme, legend };
        rewards[0] = supreme;
        rewards[1] = legend;
        const steps = Math.max(r.end ?? 0, r.at?.[r.at.length - 1] ?? r.steps ?? 0) + 1;
        return { floors, supreme, legend, rewards, items, fossils, plates, supremeFloors, duration: steps * ns.CONFIG.UNDERGROUND.STEP_MS };
      } finally {
        for (const [m, was] of usual) if (was === undefined) delete m.ban; else m.ban = was;
        env.state.timers = false;
        fast.on = false;
        if (sky) ns.DAYTIME?.force?.(null);
      }
    }

    function boot(src, bundle) {
      if (!booted || (bundle && bundle !== bootedBundle)) {
        booted = bootGame(src);
        bootedBundle = bundle || '';
        loaded = false;
      }
      return { bundle: bootedBundle };
    }

    return { bootGame, boot, loadSave, runSim, runList, check, lower, level: () => booted && level(), simulate };
  }

  function workerEntry(factorySource, swiftSource) {
    'use strict';
    const runtime = (0, eval)('(' + factorySource + ')')(swiftSource && (0, eval)(swiftSource));
    self.addEventListener('unhandledrejection', (e) => { try { e.preventDefault(); } catch {} });
    let kit = '', search = null, beatAt = 0;
    // 干活时每秒报一次平安。线程被浏览器停掉时不会有任何通知，页面那边靠这个知道它还在
    self.spiderBeat = () => { const now = Date.now(); if (now - beatAt >= 1000) { beatAt = now; self.postMessage({ beat: true }); } };
    self.onmessage = async (event) => {
      const msg = event.data || {};
      const { id, type } = msg;
      try {
        if (type === 'boot') {
          const data = runtime.boot(msg.src, msg.bundle);
          self.postMessage({ id, ok: true, data });
        } else if (type === 'sync') {
          const data = runtime.loadSave(msg.saveJson, msg.lent);
          self.postMessage({ id, ok: true, data });
        } else if (type === 'check') {
          self.postMessage({ id, ok: true, data: await runtime.check(msg.from, msg.count) });
        } else if (type === 'lower') {
          runtime.lower(msg.level);
          self.postMessage({ id, ok: true });
        } else if (type === 'search') {
          if (kit !== msg.kit) { kit = msg.kit; search = new Function(kit)(); }
          self.postMessage({ id, ok: true, data: await search(msg.input, msg.how) });
        } else if (type === 'sims') {
          self.postMessage({ id, ok: true, data: await runtime.runList(msg.list) });
        } else {
          self.postMessage({ id, ok: false, error: 'unknown type' });
        }
      } catch (e) {
        self.postMessage({ id, ok: false, error: String(e?.message || e) });
      }
    };
  }

  // ---- Multi-core Web Worker pool with graceful single-thread fallback ----
  const swiftKit = globalThis.SpiderSwift || (typeof module === 'object' && typeof require === 'function' ? require('./ug-swift.js') : null);
  const localRuntime = createEngineRuntime(swiftKit);
  let workers = [];
  let workerBlobUrl = '';
  let poolBundle = '';
  let usePool = false;
  let workerSeq = 0;
  let lastBoot = null, lastSync = null, poolLevel = 2, wantWorkers = 0;
  // 供测试版的调试日志读取
  const stats = { sims: 0, busyMs: 0, maxMs: 0, failed: 0, renewed: [], checks: [] };
  const taskQueue = [];
  let localQueue = Promise.resolve();

  function targetWorkerCount(corePct) {
    const cores = Math.max(1, Number(globalThis.navigator?.hardwareConcurrency) || 4);
    // 0 是手机上的「自动」
    if (corePct === 0) return Math.max(1, Math.min(2, cores - 1));
    const pct = [100, 75, 50, 25].includes(Number(corePct)) ? Number(corePct) : 100;
    return Math.max(1, Math.min(cores - 1, Math.round((cores * pct) / 100)));
  }

  // broken 表示线程本身出了问题，换一个线程还能接着算
  const brokenError = (text) => Object.assign(new Error(text), { broken: true });
  // 多久没动静就当线程没了。直接推演一场只要几毫秒，用游戏原本的算法一场可能要好几秒
  const QUIET = { sims: () => poolLevel === 2 ? 15000 : 45000, search: 20000, check: 45000 }, HEDGE = 8000;

  function callWorker(slot, payload, timeoutMs) {
    return new Promise((resolve, reject) => {
      const id = ++workerSeq;
      // 按秒累计，熄屏或切到后台时整段只算一秒。中途报过平安的重新计
      let left = timeoutMs / 1000, beats = slot.beats, timer = setTimeout(function tick() {
        if (beats !== slot.beats) { beats = slot.beats; left = timeoutMs / 1000; }
        if (--left > 0) { timer = setTimeout(tick, 1000); return; }
        slot.pending.delete(id);
        reject(brokenError('worker timeout'));
      }, 1000);
      slot.pending.set(id, {
        resolve: (data) => { clearTimeout(timer); resolve(data); },
        reject: (err) => { clearTimeout(timer); reject(err); },
      });
      try {
        slot.worker.postMessage({ ...payload, id });
      } catch (e) {
        clearTimeout(timer);
        slot.pending.delete(id);
        reject(e);
      }
    });
  }

  function destroyPool() {
    for (const slot of workers) {
      try { slot.worker.terminate(); } catch {}
      for (const cb of slot.pending.values()) cb.reject(new Error('pool reset'));
      slot.pending.clear();
    }
    for (const task of taskQueue.splice(0)) task.port.postMessage({ type:'sims', list:failed([task], 'pool reset') });
    for (const { reply } of searchQueue.splice(0)) reply(false, null, 'pool reset');
    workers = [];
    usePool = false;
    if (workerBlobUrl) {
      try { URL.revokeObjectURL(workerBlobUrl); } catch {}
      workerBlobUrl = '';
    }
  }

  function attachWorker(slot) {
    const worker = slot.worker = new Worker(workerBlobUrl);
    worker.onmessage = (event) => {
      const msg = event.data || {};
      if (msg.beat) { slot.beats++; return; }
      const cb = slot.pending.get(msg.id);
      if (!cb) return;
      slot.pending.delete(msg.id);
      if (msg.ok) cb.resolve(msg.data);
      else cb.reject(new Error(msg.error || 'worker error'));
    };
    worker.onerror = (err) => {
      if (slot.worker !== worker) return;
      const error = brokenError(err?.message || 'worker crash');
      for (const cb of slot.pending.values()) cb.reject(error);
      slot.pending.clear();
    };
  }

  function noteLost(phase, error, ms) {
    stats.failed++;
    if (stats.renewed.length < 40) stats.renewed.push({ at: Date.now(), phase, ms, error: error.message });
  }

  // 线程崩溃或卡死时换一个新的，读入同一份存档。换不成就少用一个线程
  function retire(slot) {
    try { slot.worker.terminate(); } catch {}
    workers = workers.filter(other => other !== slot);
    for (const cb of slot.pending.values()) cb.reject(brokenError('worker retired'));
    slot.pending.clear();
    if (workers.length) return;
    for (const task of taskQueue.splice(0)) task.port.postMessage({type:'sims', list:failed([task], 'no worker')});
    for (const {reply} of searchQueue.splice(0)) reply(false, null, 'no worker');
  }
  async function renewWorker(slot) {
    if (workers.length > 2) { retire(slot); return; }
    try { slot.worker.terminate(); } catch {}
    try {
      if (!workerBlobUrl) throw new Error('pool closed');
      attachWorker(slot);
      await callWorker(slot, { type: 'boot', ...lastBoot }, 60000);
      await callWorker(slot, { type: 'sync', ...lastSync }, 60000);
      if (poolLevel < 2) await callWorker(slot, { type: 'lower', level: poolLevel }, 60000);
      slot.scene = null;
    } catch {
      try { slot.worker.terminate(); } catch {}
      retire(slot);
    }
  }

  function addWorker() {
    const slot = { worker: null, busy: false, pending: new Map(), beats: 0 };
    attachWorker(slot);
    workers.push(slot);
    return slot;
  }
  // 上一次计算里没了的线程，这一次开始前补齐，不然会越算越慢，直到刷新网页
  async function refill() {
    const fresh = [];
    try { while (workers.length < wantWorkers) fresh.push(addWorker()); } catch { /* 开不了新线程就用剩下的 */ }
    await Promise.all(fresh.map(async slot => {
      try {
        await callWorker(slot, { type: 'boot', ...lastBoot }, 30000);
        if (poolLevel < 2) await callWorker(slot, { type: 'lower', level: poolLevel }, 15000);
      } catch { retire(slot); }
    }));
  }

  function spawnPool(corePct) {
    if (typeof Worker !== 'function' || typeof Blob !== 'function' || typeof URL?.createObjectURL !== 'function') {
      return false;
    }
    destroyPool();
    const factorySrc = createEngineRuntime.toString();
    const code = '(' + workerEntry.toString() + ')(' + JSON.stringify(factorySrc) + ',' + JSON.stringify(swiftKit?.source || '') + ');';
    const blob = new Blob([code], { type: 'application/javascript' });
    workerBlobUrl = URL.createObjectURL(blob);
    wantWorkers = targetWorkerCount(corePct);
    try {
      for (let i = 0; i < wantWorkers; i++) addWorker();
      return workers.length > 0;
    } catch {
      destroyPool();
      return false;
    }
  }

  // 同一趟、同一主题、同一起步层遇到的对手相同，尽量交给同一个线程，省去重复计算。
  // 一场只要一两毫秒，来回传话反而更费时间，所以一次交给线程一批，算完一起送回
  function nextTasks(slot) {
    const most = Math.max(1, Math.min(poolLevel === 2 ? 24 : 2, Math.ceil(taskQueue.length / workers.length / 2)));
    let at = taskQueue.findIndex((task) => task.scene === slot.scene);
    if (at < 0) at = taskQueue.findIndex((task) => !workers.some((other) => other.scene === task.scene));
    const list = taskQueue.splice(Math.max(0, at), 1), { scene } = list[0];
    for (let i = 0; i < taskQueue.length && list.length < most;) {
      if (taskQueue[i].scene === scene) list.push(...taskQueue.splice(i, 1));
      else i++;
    }
    if (list.length < most) list.push(...taskQueue.splice(0, most - list.length));
    slot.scene = list.at(-1).scene;
    return list;
  }

  const failed = (list, error) => list.map(({ payload }) => ({ id: payload.id, ok: false, error: String(error?.message || error) }));

  // 分小批初始化完整游戏副本，避免同一时刻解析十几份脚本和存档。
  async function initPool(payload) {
    const slots = [...workers], started = Date.now();
    for (let i = 0; i < slots.length; i += 4) {
      // 外层还要留时间给存档校验。已经等过完整一批时，优先使用就绪的线程。
      if (i && Date.now() - started >= 30000) {
        for (const pending of slots.slice(i)) retire(pending);
        break;
      }
      await Promise.all(slots.slice(i, i + 4).map(async slot => {
        try { await callWorker(slot, payload, 30000); }
        catch (error) {
          stats.failed++;
          if (stats.renewed.length < 40) stats.renewed.push({at:Date.now(), phase:payload.type, error:error.message});
          retire(slot);
        }
      }));
    }
    if (!workers.length) throw new Error('计算线程未能启动');
  }

  // 排班搜索：一个线程搜一种走法
  const searchQueue = [];
  function pumpSearches() {
    for (const slot of workers) {
      if (slot.busy || !searchQueue.length) continue;
      const task = searchQueue.shift(), { payload, reply } = task;
      slot.busy = true;
      callWorker(slot, payload, QUIET.search).then((data) => reply(true, data), async (error) => {
        if (!error?.broken) return reply(false, null, String(error?.message || error));
        noteLost('search', error);
        if (workers.includes(slot)) await renewWorker(slot);
        // 换一个线程再搜一次，还不行才交回页面自己搜
        if (task.retried || !workers.length) return reply(false, null, String(error?.message || error));
        task.retried = true;
        searchQueue.unshift(task);
      }).finally(() => { slot.busy = false; pumpQueue(); });
    }
  }

  function pumpQueue() {
    if (!usePool) return;
    pumpSearches();
    if (!taskQueue.length) return;
    for (const slot of workers) {
      if (slot.busy || !taskQueue.length) continue;
      const list = nextTasks(slot), { port } = list[0], startedAt = Date.now();
      slot.busy = true;
      callWorker(slot, { type: 'sims', list: list.map((task) => task.payload) }, QUIET.sims())
        .then((data) => {
          const ms = Date.now() - startedAt;
          stats.sims += list.length;
          stats.busyMs += ms;
          stats.maxMs = Math.max(stats.maxMs, ms);
          port.postMessage({ type: 'sims', list: data });
        }, async (error) => {
          if (!error?.broken) { stats.failed++; return port.postMessage({ type: 'sims', list: failed(list, error) }); }
          noteLost('sims', error, Date.now() - startedAt);
          if (workers.includes(slot)) await renewWorker(slot);
          const again = workers.length ? list.filter((task) => !task.retried) : [];
          for (const task of again) task.retried = true;
          taskQueue.unshift(...again);
          const lost = list.filter((task) => !again.includes(task));
          if (lost.length) port.postMessage({ type: 'sims', list: failed(lost, error) });
        })
        .finally(() => {
          slot.busy = false;
          pumpQueue();
        });
    }
  }

  const perfNow = () => (globalThis.performance && typeof performance.now === 'function' ? performance.now() : Date.now());
  let sliceAt = perfNow();
  const breatheQ = [];
  const breatheCh = typeof MessageChannel === 'function' ? new MessageChannel() : null;
  if (breatheCh) {
    breatheCh.port1.onmessage = () => {
      sliceAt = perfNow();
      const fns = breatheQ.splice(0, breatheQ.length);
      for (const fn of fns) fn();
    };
  }
  const breathe = () => {
    const elapsed = perfNow() - sliceAt;
    if (elapsed < 12) return Promise.resolve();
    if (!breatheCh) return new Promise((resolve) => setTimeout(() => { sliceAt = perfNow(); resolve(); }, 0));
    return new Promise((resolve) => {
      breatheQ.push(resolve);
      if (breatheQ.length === 1) breatheCh.port2.postMessage(null);
    });
  };

  // 先用一个线程校验，再统一所有线程的算法。
  let checked = false, checking = null;
  async function checkWith(slot) {
    const count = checked ? 1 : 4, startedAt = Date.now();
    slot.busy = true;
    try {
      let level = 0;
      try { level = await callWorker(slot, { type: 'check', from: checked ? stats.checks.length % 6 : 0, count }, QUIET.check); }
      catch (error) {
        // 线程没了不等于算法对不上：换一个线程再校验。降到最慢的算法会让整轮慢上许多倍
        if (error?.broken) { noteLost('check', error); retire(slot); return null; }
      }
      if (level < poolLevel) {
        await Promise.all([...workers].map(other => callWorker(other, {type:'lower',level}, 15000).catch(() => retire(other))));
        if (!workers.length) throw new Error('模拟校验失败');
        poolLevel = level;
      } else level = poolLevel;
      checked = true;
      stats.checks.push({ at: Date.now(), ms: Date.now() - startedAt, level, workers: workers.length });
      if (stats.checks.length > 20) stats.checks.shift();
      return level;
    } finally { if (workers.includes(slot)) { slot.busy = false; pumpQueue(); } }
  }
  // 等了几秒还没结果，就让下一个线程也校验一遍，谁先出结果用谁，不干等一个可能已经没了的线程
  function checkPool() {
    return checking = new Promise((resolve, reject) => {
      const tried = new Set();
      let running = 0, over = false, timer = 0;
      const next = () => {
        clearTimeout(timer);
        const slot = !over && workers.find(one => !tried.has(one) && !one.busy);
        if (!slot) { if (!running && !over) { over = true; reject(new Error('模拟校验失败')); } return; }
        tried.add(slot);
        running++;
        timer = setTimeout(next, HEDGE);
        checkWith(slot).then(level => {
          running--;
          if (over) return;
          if (level === null) return next();
          over = true;
          clearTimeout(timer);
          resolve(level);
        }, error => {
          running--;
          if (over) return;
          over = true;
          clearTimeout(timer);
          reject(error);
        });
      };
      next();
    });
  }

  async function handleMessage(port, msg) {
    const { id, type } = msg || {};
    const reply = (ok, data, error) => port.postMessage({ id, ok, data, error });
    if (type === 'boot') {
      try {
        const wantCount = targetWorkerCount(msg.corePct);
        if (usePool && workers.length === wantCount && msg.bundle && msg.bundle === poolBundle) {
          reply(true, { bundle: poolBundle, workers: workers.length });
          return;
        }
        if (spawnPool(msg.corePct)) {
          try {
            lastBoot = { src: msg.src, bundle: msg.bundle };
            poolLevel = 2;
            await initPool({type:'boot', ...lastBoot});
            poolBundle = msg.bundle || '';
            usePool = true;
            checked = false;
            reply(true, { bundle: poolBundle, workers: workers.length });
            return;
          } catch {
            destroyPool();
          }
        }
        const res = localRuntime.boot(msg.src, msg.bundle);
        poolBundle = res.bundle;
        usePool = false;
        reply(true, { bundle: res.bundle, workers: 1 });
      } catch (e) {
        reply(false, null, String(e?.message || e));
      }
      return;
    }
    if (type === 'search') {
      if (!usePool || !workers.length) return reply(false, null, 'no worker');
      searchQueue.push({ payload: { type, kit: msg.kit, input: msg.input, how: msg.how }, reply });
      return pumpQueue();
    }
    if (type === 'verdict') {
      reply(true, { level: !usePool ? localRuntime.level() : checking ? await checking : poolLevel });
      return;
    }
    if (type === 'stats') {
      reply(true, { ...stats, cores: globalThis.navigator?.hardwareConcurrency, pool: usePool, workers: workers.length, busy: workers.filter((slot) => slot.busy).length, searches:searchQueue.length, queued: taskQueue.length, level: poolLevel });
      return;
    }
    if (type === 'sync') {
      if (usePool && workers.length) {
        try {
          lastSync = { saveJson: msg.saveJson, lent: msg.lent };
          await refill();
          await initPool({type:'sync', ...lastSync});
          // 先确认本次存档可用的算法，再发第一批模拟，避免完成后才推翻整轮结果。
          await checkPool();
          reply(true, { ok: true, workers: workers.length, level: poolLevel });
        } catch (e) {
          destroyPool();
          reply(false, null, String(e?.message || e));
        }
        return;
      }
      localQueue = localQueue.then(async () => {
        try {
          const res = localRuntime.loadSave(msg.saveJson, msg.lent);
          await localRuntime.check(0, 2).catch(() => localRuntime.lower(0));
          reply(true, { ...res, workers: 1, level: localRuntime.level() });
        } catch (e) {
          reply(false, null, String(e?.message || e));
        }
      });
      return;
    }
    if (type === 'sims') {
      if (usePool && workers.length) {
        for (const m of msg.list) taskQueue.push({ payload: m, port, scene: [m.seed, m.themeKey, m.start, m.sky].join('|') });
        pumpQueue();
        return;
      }
      if (usePool) {
        port.postMessage({type:'sims', list:msg.list.map(({id})=>({id,ok:false,error:'no worker'}))});
        return;
      }
      localQueue = localQueue.catch(()=>{}).then(async () => {
        for (const m of msg.list) {
          await breathe();
          try { port.postMessage({ type: 'sims', list: await localRuntime.runList([m]) }); }
          catch (error) { port.postMessage({type:'sims', list:[{id:m.id,ok:false,error:error.message}]}); }
        }
      });
    }
  }

  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('unhandledrejection', (e) => { try { e.preventDefault(); } catch {} });
    window.addEventListener('message', (event) => {
      if (event.data?.type === 'spider-ug-sandbox:connect' && event.ports?.[0]) {
        const port = event.ports[0];
        port.onmessage = (e) => { void handleMessage(port, e.data); };
        port.postMessage({ type: 'ready' });
      }
    });
  }
  if (typeof module === 'object' && module.exports) {
    module.exports = { targetWorkerCount, bootGame: localRuntime.bootGame, boot: localRuntime.boot, loadSave: localRuntime.loadSave, runSim: localRuntime.runSim, runList: localRuntime.runList, check: localRuntime.check, lower: localRuntime.lower, level: localRuntime.level, simulate: localRuntime.simulate };
  }
})();
