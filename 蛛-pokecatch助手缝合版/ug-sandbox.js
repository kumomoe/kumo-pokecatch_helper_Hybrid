(() => {
  'use strict';

  function createEngineRuntime() {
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

    function bootGame(src) {
      const env = makeEnv(globalThis, 'zh-Hans');
      const slot = { ns: null };
      let code = String(src || '');
      let hooked = 0;
      code = code.replace(/__seal\s*:\s*function\s*\(\s*\)\s*\{/, () => {
        hooked++;
        return '__seal:function(){__ugSlot.ns=this;return;';
      });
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
      return { ns, env };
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
      env.store.clear();
      env.store.set(ns.CONFIG.SAVE_KEY, typeof saveJson === 'string' ? saveJson : JSON.stringify(saveJson));
      ns.Game.load();
      loaded = true;
      return { ok: true };
    }

    async function runSim(uids, themeKey, start, seed, withLoot = false, depthCap = 0, sky = null) {
      if (!booted || !loaded) throw new Error('沙盒未就绪');
      const { ns, env } = booted;
      const G = ns.Game, UG = ns.Underground;
      // 借来的精灵每场都用全新的一份：战斗会在精灵身上留下痕迹，沿用同一份会影响下一场
      if (lentMons.size) lentMons = new Map([...lentMons].map(([uid, { hp, status, ...mon }]) => [uid, mon]));
      const mons = uids.map((u) => G.getMon(u)).filter(Boolean);
      if (mons.length !== uids.length) throw new Error('队伍成员未找到');
      env.state.timers = true;
      // 昼夜会影响幽灵、恶系招式的伤害：按预计派出的时段模拟，不受计算时刻影响
      if (sky) ns.DAYTIME?.force?.(sky);
      try {
        const r = await UG.simulate(mons, UG.themeOf(themeKey), start, seed);
        const rawFloors = Math.max(0, Math.floor(+r?.floors || 0));
        const cap = Math.max(0, Math.floor(Number(depthCap) || 0));
        const floors = cap > 0 ? Math.min(rawFloors, cap) : rawFloors;
        if (!withLoot) return floors;
        let legend = 0, supreme = 0;
        const detail = withLoot === 'detail';
        const rewards = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
        const items = {};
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
              else if (e.k === 'fossil') rewards[6]++;
              else if (e.k === 'shards') rewards[7] += Number(e.n) || 0;
              else if (e.k === 'money') rewards[9] += Number(e.n) || 0;
            }
          }
        }
        if (!detail) return { floors, supreme, legend };
        rewards[0] = supreme;
        rewards[1] = legend;
        const steps = Math.max(r.end ?? 0, r.at?.[r.at.length - 1] ?? r.steps ?? 0) + 1;
        return { floors, supreme, legend, rewards, items, supremeFloors, duration: steps * ns.CONFIG.UNDERGROUND.STEP_MS };
      } finally {
        env.state.timers = false;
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

    return { bootGame, boot, loadSave, runSim };
  }

  function workerEntry(factorySource) {
    'use strict';
    const runtime = (0, eval)('(' + factorySource + ')()');
    self.addEventListener('unhandledrejection', (e) => { try { e.preventDefault(); } catch {} });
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
        } else if (type === 'sim') {
          const res = await runtime.runSim(msg.uids, msg.themeKey, msg.start, msg.seed, msg.withLoot, msg.depthCap, msg.sky);
          const data = typeof res === 'object' && res !== null ? res : { floors: res };
          self.postMessage({ id, ok: true, data });
        } else {
          self.postMessage({ id, ok: false, error: 'unknown type' });
        }
      } catch (e) {
        self.postMessage({ id, ok: false, error: String(e?.message || e) });
      }
    };
  }

  // ---- Multi-core Web Worker pool with graceful single-thread fallback ----
  const localRuntime = createEngineRuntime();
  let workers = [];
  let workerBlobUrl = '';
  let poolBundle = '';
  let usePool = false;
  let workerSeq = 0;
  const taskQueue = [];
  let localQueue = Promise.resolve();

  function targetWorkerCount(corePct) {
    const cores = Math.max(1, Number(globalThis.navigator?.hardwareConcurrency) || 4);
    const pct = [100, 75, 50, 25].includes(Number(corePct)) ? Number(corePct) : 100;
    return Math.max(1, Math.min(cores, Math.round((cores * pct) / 100)));
  }

  function callWorker(slot, payload, timeoutMs) {
    return new Promise((resolve, reject) => {
      const id = ++workerSeq;
      const timer = setTimeout(() => {
        slot.pending.delete(id);
        reject(new Error('worker timeout'));
      }, timeoutMs);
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
    workers = [];
    usePool = false;
    if (workerBlobUrl) {
      try { URL.revokeObjectURL(workerBlobUrl); } catch {}
      workerBlobUrl = '';
    }
  }

  function spawnPool(corePct) {
    if (typeof Worker !== 'function' || typeof Blob !== 'function' || typeof URL?.createObjectURL !== 'function') {
      return false;
    }
    destroyPool();
    const factorySrc = createEngineRuntime.toString();
    const code = '(' + workerEntry.toString() + ')(' + JSON.stringify(factorySrc) + ');';
    const blob = new Blob([code], { type: 'application/javascript' });
    workerBlobUrl = URL.createObjectURL(blob);
    const count = targetWorkerCount(corePct);
    try {
      for (let i = 0; i < count; i++) {
        const worker = new Worker(workerBlobUrl);
        const slot = { worker, busy: false, pending: new Map() };
        worker.onmessage = (event) => {
          const msg = event.data || {};
          const cb = slot.pending.get(msg.id);
          if (!cb) return;
          slot.pending.delete(msg.id);
          if (msg.ok) cb.resolve(msg.data);
          else cb.reject(new Error(msg.error || 'worker error'));
        };
        worker.onerror = (err) => {
          const error = new Error(err?.message || 'worker crash');
          for (const cb of slot.pending.values()) cb.reject(error);
          slot.pending.clear();
        };
        workers.push(slot);
      }
      return workers.length > 0;
    } catch {
      destroyPool();
      return false;
    }
  }

  function pumpQueue() {
    if (!usePool || !taskQueue.length) return;
    for (const slot of workers) {
      if (slot.busy || !taskQueue.length) continue;
      const task = taskQueue.shift();
      slot.busy = true;
      callWorker(slot, task.payload, 20000)
        .then(task.resolve, task.reject)
        .finally(() => {
          slot.busy = false;
          pumpQueue();
        });
    }
  }

  function dispatchSim(payload) {
    return new Promise((resolve, reject) => {
      taskQueue.push({ payload, resolve, reject });
      pumpQueue();
    });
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
            await Promise.all(workers.map((slot) => callWorker(slot, { type: 'boot', src: msg.src, bundle: msg.bundle }, 30000)));
            poolBundle = msg.bundle || '';
            usePool = true;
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
    if (type === 'sync') {
      if (usePool && workers.length) {
        try {
          await Promise.all(workers.map((slot) => callWorker(slot, { type: 'sync', saveJson: msg.saveJson, lent: msg.lent }, 15000)));
          reply(true, { ok: true, workers: workers.length });
        } catch (e) {
          reply(false, null, String(e?.message || e));
        }
        return;
      }
      localQueue = localQueue.then(() => {
        try {
          const res = localRuntime.loadSave(msg.saveJson, msg.lent);
          reply(true, { ...res, workers: 1 });
        } catch (e) {
          reply(false, null, String(e?.message || e));
        }
      });
      return;
    }
    if (type === 'sim') {
      if (usePool && workers.length) {
        dispatchSim({ type: 'sim', uids: msg.uids, themeKey: msg.themeKey, start: msg.start, seed: msg.seed, withLoot: msg.withLoot, depthCap: msg.depthCap, sky: msg.sky })
          .then((data) => reply(true, data))
          .catch((e) => reply(false, null, String(e?.message || e)));
        return;
      }
      localQueue = localQueue.then(async () => {
        try {
          await breathe();
          const res = await localRuntime.runSim(msg.uids, msg.themeKey, msg.start, msg.seed, msg.withLoot, msg.depthCap, msg.sky);
          reply(true, typeof res === 'object' && res !== null ? res : { floors: res });
        } catch (e) {
          reply(false, null, String(e?.message || e));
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
    module.exports = { bootGame: localRuntime.bootGame, boot: localRuntime.boot, loadSave: localRuntime.loadSave, runSim: localRuntime.runSim };
  }
})();
