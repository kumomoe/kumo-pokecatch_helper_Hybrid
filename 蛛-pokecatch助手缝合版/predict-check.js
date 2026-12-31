/* 预测校验：每次遭遇、开蛋都和预测对一遍，连续 2 次不符就停用那一种预测。
 * 游戏页面和插件脚本各加载一份，结果存在 localStorage，两边看到的一样。 */
(() => {
  'use strict';
  if (window.SpiderPredictCheck) return;
  const KEY = 'spiderPredictCheck';
  const NAMES = { wild: '野外遇敌', shiny: '野外异色', road: '路闪', egg: '蛋闪' };
  const MISSES = 2;
  // 游戏更新后，野外遇敌要先对上这么多次才重新启用。别的预测和它用同一套随机数，跟着它走
  const PROOF = 3;

  const bundle = () => [...document.scripts].map(script => /\/bundle\/(app\.[a-f0-9]+\.js)/i.exec(script.src || '')?.[1]).findLast(Boolean) || '';
  function load() {
    let saved;
    try { saved = JSON.parse(localStorage.getItem(KEY)); } catch {}
    const build = bundle() || saved?.build || '';
    // 换了游戏版本，以前的结果都不算
    return saved?.build === build && saved.kinds ? saved : { build, kinds: {} };
  }
  function store(state) {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch {}
    document.dispatchEvent(new CustomEvent('spider-predict-check'));
  }
  const text = value => String(value ?? '').slice(0, 60);

  function report(kind, predicted, actual, same = predicted === actual) {
    const state = load(), entry = state.kinds[kind] ||= { ok: 0, miss: 0, off: 0 };
    if (entry.off) return false;
    if (same) {
      entry.ok++;
      // 还在核对时，对上一次不能抵掉前面的不符
      if (kind !== 'wild' || entry.ok >= PROOF) entry.miss = 0;
    } else {
      if (kind === 'wild' && entry.ok < PROOF) entry.ok = 0;
      entry.miss++;
      entry.last = { predicted: text(predicted), actual: text(actual), at: Date.now() };
      if (entry.miss >= MISSES) entry.off = Date.now();
    }
    store(state);
    return !entry.off;
  }
  function stateOf(state, kind) {
    const wild = state.kinds.wild, entry = state.kinds[kind];
    if (entry?.off) return 'off';
    if (wild?.off) return 'off';
    return kind === 'wild' && !(wild?.ok >= PROOF) ? 'proving' : 'on';
  }
  const enabled = kind => stateOf(load(), kind) === 'on';
  function reset(kind) {
    const state = load();
    delete state.kinds[kind];
    store(state);
  }
  function list() {
    const state = load();
    return [...new Set([...Object.keys(NAMES), ...Object.keys(state.kinds)])].map(kind => {
      const { ok = 0, last = null, off = 0 } = state.kinds[kind] || {};
      return { kind, name: NAMES[kind] || kind, state: stateOf(state, kind), ok, need: PROOF, last, own: !!off };
    });
  }

  window.SpiderPredictCheck = { report, enabled, reset, list };
})();
