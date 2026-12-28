// 向游戏页面要状态和预测。没变化就用上次的结果，不反复读整个存档
(() => {
  'use strict';
  if (globalThis.PCTLive) return;
  const pending = new Map();
  let seq = 0;
  document.addEventListener('spider-road-result', event => {
    let reply;
    try { reply = JSON.parse(String(event.detail)); } catch { return; }
    pending.get(reply?.rid)?.(reply);
  });
  function call(cmd, args) {
    return new Promise((resolve, reject) => {
      const rid = 'road-' + Date.now().toString(36) + '-' + (++seq);
      const timer = setTimeout(() => { pending.delete(rid); reject(Error('游戏没有回应，请刷新游戏网页')); }, 6000);
      pending.set(rid, reply => {
        clearTimeout(timer);
        pending.delete(rid);
        if (reply.ok) resolve(reply.data);
        else reject(Error(reply.text || '游戏拒绝读取'));
      });
      document.dispatchEvent(new CustomEvent('spider-road-request', {detail:JSON.stringify({...args, cmd, rid})}));
    });
  }

  const LIMIT = 20, HOUR = 3600000;
  let now = null;
  let pace = 12000;      // 平均几毫秒打一场野怪，用来估计到时的天气和昼夜
  let mark = null, places = {};
  let list = null, listPace = 0, listAt = 0;
  const infos = new Map();

  function measurePace(state) {
    const at = Date.now();
    if (mark?.account === state.account && state.wildN === mark.wildN) return;
    const fought = state.wildN - mark?.wildN, each = (at - mark?.at) / fought;
    // 一次跳很多场是离线补算，隔很久是停着没打，都不算
    if (mark?.account === state.account && fought > 0 && fought <= 5 && each < 180000) {
      pace += (Math.max(1000, each) - pace) * 0.1;
      // 每张图各记一份，刷场次时挑最快的
      if (mark.chapter === state.chapter) {
        const old = places[state.chapter], fresh = old && at - old.at < 24 * HOUR ? old : {ms:each, n:0};
        places[state.chapter] = {ms:fresh.ms + (each - fresh.ms) / Math.min(20, fresh.n + 1), n:fresh.n + 1, at};
      }
    }
    mark = {account:state.account, wildN:state.wildN, chapter:state.chapter, at};
  }

  async function refresh() {
    const state = await call('live');
    measurePace(state);
    if (state.stamp !== now?.stamp || state.wildN < now.wildN) { list = null; infos.clear(); }
    now = state;
    return now;
  }

  async function points() {
    // 每分钟重估一次到达时间，免得错过天气和昼夜的分界
    if (!list || Math.abs(pace / listPace - 1) > 0.25 || Date.now() - listAt > 60000) {
      list = await call('points', {limit:LIMIT, pace});
      listPace = pace;
      listAt = Date.now();
    }
    const left = list.filter(point => point.k >= now.wildN);
    if (left.length < list.length) list = null;   // 过了一个，下次往后补
    return left;
  }

  async function info({k, at, starf}, {keep = 0, full = false} = {}) {
    // 快到时，剩几场决定哪些路还来得及
    const key = [k, Math.floor(at / HOUR), starf === 'need', keep, full, Math.min(40, k - now.wildN)].join('|');
    if (!infos.has(key)) {
      // 每个闪点单独算，中间让出主线程
      await new Promise(resolve => setTimeout(resolve));
      infos.set(key, await call('point', {k, at, starf:starf === 'need', keep, full}));
    }
    return infos.get(key);
  }

  globalThis.PCTLive = {
    call, refresh, points, info,
    get now() { return now; },
    get pace() { return pace; },
    set pace(value) { if (value > 0) pace = value; },
    get places() { return places; },
    set places(value) { if (value && typeof value === 'object') places = {...value}; }
  };
})();
