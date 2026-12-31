// 总览、宝石、保活几个模块的内容脚本入口：面板发来 mega-home-* 请求，能在这边做的就做，要用到游戏的交给 main-ops.js
(() => {
  'use strict';

  let serial = 0;
  const waiting = new Map();
  document.addEventListener('spider-main-result', event => {
    try {
      const { rid, data } = JSON.parse(event.detail);
      waiting.get(rid)?.(data);
    } catch {}
  });
  globalThis.SpiderMain = (op, options, limit = 15000) => new Promise(resolve => {
    const rid = Date.now() + '-' + ++serial;
    const done = data => { clearTimeout(timer); waiting.delete(rid); resolve(data); };
    const timer = setTimeout(() => done({ error: '游戏页没有回应，请刷新后再试。' }), limit);
    waiting.set(rid, done);
    document.dispatchEvent(new CustomEvent('spider-main-request', { detail: JSON.stringify({ rid, op, options }) }));
  });

  const local = {
    'income-now': () => globalThis.SpiderIncome(),
    'berry-state': () => globalThis.SpiderBerryKeep.state(),
    'berry-save': options => globalThis.SpiderBerryKeep.save(options),
    'keep-status': () => globalThis.SpiderKeepStatus?.() || {},
    'casino-shop': () => globalThis.SpiderMain('casino-shop', window.MegaCasino.PACHINKO),
    'backup-now': () => globalThis.SpiderBackupNow().then(() => ({ ok: true })),
  };
  globalThis.SpiderHomeHandle = request => {
    const op = request.type.slice('mega-home-'.length);
    return Object.hasOwn(local, op) ? local[op](request.options || {}) : globalThis.SpiderMain(op, request.options);
  };
})();
