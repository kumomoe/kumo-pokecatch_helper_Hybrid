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

  const LIMIT = 32, HOUR = 3600000, SLICE = HOUR / 2, DAY = 24 * HOUR;
  let now = null, revision = 0, routeRevision = 0;
  // 电脑的时间可能不准，游戏自己校正过。时段、天气都按游戏的时间算
  let skew = 0;
  let pace = 12000;      // 平均几毫秒打一场野怪，用来估计到时的天气和昼夜
  let mark = null, places = {}, grindBook = {scope:'',stats:{}}, shortLap = false;
  let list = null, listPace = 0, listAt = 0;
  const infos = new Map();

  const validPace = (record, at) => Number.isFinite(record?.ms) && record.ms > 0 &&
    Number.isSafeInteger(record.n) && record.n > 0 && Number.isFinite(record.at) && at >= record.at && at-record.at < DAY;
  function measurePace(state) {
    const at = Date.now();
    // 在联盟里等时段时场次不动，这段时间不能算成打得慢
    if (state.league) { mark = null; return; }
    if (mark?.account === state.account && state.wildN === mark.wildN) return;
    const fought = state.wildN - mark?.wildN, each = (at - mark?.at) / fought;
    // 一次跳很多场是离线补算，隔很久是停着没打，都不算
    if (mark?.account === state.account && fought > 0 && fought <= 5 && each > 0 && each < 180000) {
      pace += (Math.max(1000, each) - pace) * 0.1;
      // 每张图各记一份，刷场次时挑最快的
      if (mark.chapter === state.chapter && !mark.shortLap && !shortLap) {
        const old = places[state.chapter], fresh = validPace(old,at) ? old : {ms:each,n:0};
        places[state.chapter] = {ms:fresh.ms + (each - fresh.ms) / Math.min(20, fresh.n + 1), n:fresh.n + 1, at};
      }
    }
    mark = {account:state.account, wildN:state.wildN, chapter:state.chapter, at, shortLap};
  }

  async function refresh() {
    const state = await call('live');
    if (Number.isFinite(state.now)) skew = state.now - Date.now();
    // 测速只是估算，不能让坏缓存中断读状态、自动调度或手动选定。
    try { measurePace(state); }
    catch (error) {
      mark=null;
      globalThis.SpiderLog?.note?.('road','测速样本无效，重新计时',String(error?.message || error));
    }
    if (state.stamp !== now?.stamp || state.wildN < now.wildN) { list = null; infos.clear(); revision++; }
    if (state.routeStamp !== now?.routeStamp) routeRevision++;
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
    return left.map(x=>x.k-now.wildN<=60 ? {...x,at:now.now+(x.k-now.wildN)*pace} : x);
  }

  const revisionOf = () => revision + ':' + routeRevision;
  const timeKey = at => Math.floor(at/SLICE);
  async function info({k, at, forecast}, {keep = 0, full = false, atNow = false, settings = globalThis.PCTPlan?.settings || {}} = {}) {
    const allow={starf:!!settings.starf, rare:!!settings.rare, enigma:!!settings.enigma, catch:!!settings.catch};
    const left=k-now.wildN, near=left<=60;
    // atNow：按现在这一刻看，不按估出来的到达时间看
    const eta = atNow ? now.now : near ? now.now + Math.max(0,left)*pace : Math.max(now.now,at);
    const effects=forecast?.buffs || {};
    const buffs=Object.fromEntries(Object.entries(effects).map(([family,b])=>[family,[b.key,b.until>eta+pace, full ? timeKey(b.until):0]]));
    const key=JSON.stringify([revision,near||full?routeRevision:null,k,timeKey(eta),keep,full,allow,buffs,forecast?.spent,Math.min(60,left)]);
    if (!infos.has(key)) {
      await new Promise(resolve => setTimeout(resolve));
      const result = await call('point',{k,at:eta,keep,full,allow,forecast,pace});
      if (infos.size >= 128) infos.delete(infos.keys().next().value);
      infos.set(key,result);
    }
    return infos.get(key);
  }

  globalThis.PCTLive = {
    call, refresh, points, info, timeKey, get revision() { return revisionOf(); },
    get now() { return now; },
    time:() => Date.now() + skew,
    get pace() { return pace; },
    set pace(value) { if (Number.isFinite(value) && value > 0 && value < 180000) pace = value; },
    get grindBook() { return grindBook; },
    set grindBook(value) {
      if (typeof value?.scope==='string' && value.stats && typeof value.stats==='object' && !Array.isArray(value.stats)) grindBook=value;
    },
    set shortLap(value) { shortLap=!!value; },
    get places() { return places; },
    set places(value) { if (value && typeof value === 'object') places = {...value}; }
  };
})();
