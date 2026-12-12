(() => {
  'use strict';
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
      // Key speedup: run 0ms timers during Underground.simulate as microtasks (0ms delay, no browser throttling).
      setTimeout: (fn, ms, ...a) => {
        if (state.timers && !(ms > 0)) {
          Promise.resolve().then(() => { try { fn(...a); } catch {} });
        }
        return 0;
      },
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

  let booted = null;
  let bootedBundle = '';
  let loaded = false;
  let simQueue = Promise.resolve();

  function loadSave(saveJson) {
    if (!booted) throw new Error('沙盒未启动');
    const { ns, env } = booted;
    env.store.clear();
    env.store.set(ns.CONFIG.SAVE_KEY, typeof saveJson === 'string' ? saveJson : JSON.stringify(saveJson));
    ns.Game.load();
    loaded = true;
    return { ok: true };
  }

  async function runSim(uids, themeKey, start, seed) {
    if (!booted || !loaded) throw new Error('沙盒未就绪');
    await breathe();
    const { ns, env } = booted;
    const G = ns.Game, UG = ns.Underground;
    const mons = uids.map((u) => G.getMon(u)).filter(Boolean);
    if (mons.length !== uids.length) throw new Error('队伍成员未找到');
    env.state.timers = true;
    try {
      const r = await UG.simulate(mons, UG.themeOf(themeKey), start, seed);
      return Math.max(0, Math.floor(+r?.floors || 0));
    } finally {
      env.state.timers = false;
    }
  }

  function handleMessage(port, msg) {
    const { id, type } = msg || {};
    const reply = (ok, data, error) => port.postMessage({ id, ok, data, error });
    if (type === 'boot') {
      try {
        if (!booted || (msg.bundle && msg.bundle !== bootedBundle)) {
          booted = bootGame(msg.src);
          bootedBundle = msg.bundle || '';
          loaded = false;
        }
        reply(true, { bundle: bootedBundle });
      } catch (e) {
        reply(false, null, String(e?.message || e));
      }
      return;
    }
    if (type === 'sync') {
      simQueue = simQueue.then(() => {
        try {
          const res = loadSave(msg.saveJson);
          reply(true, res);
        } catch (e) {
          reply(false, null, String(e?.message || e));
        }
      });
      return;
    }
    if (type === 'sim') {
      simQueue = simQueue.then(async () => {
        try {
          const floors = await runSim(msg.uids, msg.themeKey, msg.start, msg.seed);
          reply(true, { floors });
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
        port.onmessage = (e) => handleMessage(port, e.data);
        port.postMessage({ type: 'ready' });
      }
    });
  }
  if (typeof module === 'object' && module.exports) {
    module.exports = { bootGame, loadSave, runSim };
  }
})();
