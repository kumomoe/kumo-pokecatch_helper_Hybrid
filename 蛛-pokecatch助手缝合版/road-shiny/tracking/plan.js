// 给后面每个闪点定下要抓谁：自己选的 → 愿望单 → 都碰不到时的设置
(() => {
  'use strict';
  if (globalThis.PCTPlan) return;
  const SETTINGS = 'spiderRoadPlanV1', PICKS = 'spiderRoadPicksV1', WISH = SpiderWish.KEYS.road, PACE = 'spiderRoadPaceV1', HOUR = 3600000;
  const DEFAULTS = {fallback:'new', far:'none', starf:false, catch:false, rare:false, keep:10, young:false, hold:false, remind:0, sound:false};
  let settings = {...DEFAULTS}, wishes = [], picks = {}, owner = null, hot = {at:0, list:[]};
  // settled 为假时说明玩家刚改过设置或愿望单，要从头重排
  let list = [], stamp = '', dirty = true, settled = false, building = null;
  const dropped = new Set(), avoided = new Set();   // 试过不行的闪点；某个闪点里试过不行的家族

  function setSettings(value) {
    const next = {...DEFAULTS, ...value};
    settings = {
      ...Object.fromEntries(['starf','catch','rare','young','hold','sound'].map(key => [key, next[key] === true])),
      fallback:['new','any','skip'].includes(next.fallback) ? next.fallback : 'new', far:next.far === 'farm' ? 'farm' : 'none',
      keep:Math.min(999, Math.max(0, Math.floor(Number(next.keep)) || 0)), remind:Math.min(500, Math.max(0, Math.floor(Number(next.remind)) || 0))
    };
    dirty = true; settled = false;
  }
  function setPicks(value) {
    owner = value?.account || null;
    picks = Object.fromEntries(Object.entries(value?.picks || {}).filter(([k, row]) => /^\d+$/.test(k) && Number.isSafeInteger(row?.id))
      .map(([k, row]) => [k, {id:row.id, name:String(row.name || '#' + row.id)}]));
    dirty = true;
  }
  const savePicks = () => chrome.storage.local.set({[PICKS]:{account:owner, picks}}).catch(() => {});
  const ready = chrome.storage.local.get([SETTINGS, PICKS, WISH, PACE, 'pctCustomRoadV1']).then(saved => {
    setSettings(saved[SETTINGS]);
    wishes = SpiderWish.clean(saved[WISH]);
    const old = saved.pctCustomRoadV1;
    if (saved[PICKS]) setPicks(saved[PICKS]);
    else if (old) {
      // 上一版自己选的目标接着用
      setPicks({account:old.account, picks:Object.fromEntries([old.track, ...(old.queue || [])].filter(x => x && !x.auto && !x.done).map(x => [x.k ?? x.K, x]))});
    }
    PCTLive.pace = saved[PACE]?.pace ?? old?.pace;
    PCTLive.places = saved[PACE]?.places;
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[SETTINGS]) setSettings(changes[SETTINGS].newValue);
    if (changes[WISH]) { wishes = SpiderWish.clean(changes[WISH].newValue); dirty = true; settled = false; }
  });

  const catches = row => !row.late && (row.capture.status === 'success' || !!row.capture.berry && settings.catch);
  const first = row => settings.young && globalThis.SpiderIsFirstStage ? Number(SpiderIsFirstStage(row.id)) : 0;
  const tier = row => SpiderWish.TIER_RANK[row.tier] ?? 3;
  const easy = (x, y) => Number(y.capture.status === 'success') - Number(x.capture.status === 'success') || first(y) - first(x) || y.p - x.p || y.places - x.places || x.id - y.id;
  // 一整类里挑：先看几乎必抓的，再看稀有度
  const likely = (x, y) => Number(y.pf >= 0.7) - Number(x.pf >= 0.7);
  const worth = (x, y) => likely(x, y) || tier(x) - tier(y) || easy(x, y);
  const wanted = (x, y) => likely(x, y) || hot.list.indexOf(x.fam) - hot.list.indexOf(y.fam) || easy(x, y);
  const family = (x, y) => y.pf - x.pf || easy(x, y);

  function bestOf(rows, test, order) {
    const fit = rows.filter(test).sort(order);
    if (!fit.length) return null;
    // 同一处会随机出现不同进化阶段，家族里合要求的都算抓对
    const same = fit.filter(row => row.fam === fit[0].fam);
    return {row:fit[0], ids:same.map(row => row.id), p:same.length > 1 ? Math.max(fit[0].p, fit[0].pf) : fit[0].p};
  }
  const choice = ({row, ids, p}, by, wish) => ({id:row.id, name:row.name, ids, p, by, wish, berry:row.capture.berry || null,
    chapter:row.chapter, route:row.route, fam:row.fam});

  function fromWishes(rows, used) {
    for (const fresh of [true, false]) {
      for (const wish of wishes) {
        const found = bestOf(rows, row => SpiderWish.match(wish, row, hot.list) && !(fresh && used.has(row.fam)), wish.hot ? wanted : wish.t === 'rule' ? worth : family);
        if (found) return choice(found, 'wish', SpiderWish.label(wish));
      }
    }
    return null;
  }
  function fromFallback(rows, used) {
    if (settings.fallback === 'skip') return null;
    const test = row => settings.fallback === 'any' || !row.collected;
    const found = bestOf(rows, row => test(row) && !used.has(row.fam), worth) || bestOf(rows, test, worth);
    return found && choice(found, 'fallback');
  }

  function whyNot(info, rows) {
    if (info.hopeless) return '哪只都抓不住';
    if (!info.rows.length) return info.far ? '只在另一边的地区' : '到时没有路线';
    if (rows.length) return settings.fallback === 'skip' ? '愿望单里的碰不到' : '没有想要的';
    if (info.rows.every(row => row.late)) return '来不及了';
    const states = new Set(info.rows.filter(row => !row.late).map(row => row.capture.status));
    if (states.has('full')) return '仓库满了';
    if (states.has('settings')) return '自动捕捉没开';
    if (info.rows.some(row => row.capture.berry)) return '要吃蔓莓果才抓得住';
    return states.has('duplicate') ? '能抓的都放满了，会换成经验' : '都抓不住';
  }

  // 选好的这只现在行不行，不行说明原因
  function checkPick(pick, info, noBerry) {
    const row = info.rows.find(x => x.id === pick.id);
    if (noBerry) return {problem:noBerry};
    if (!row) return {problem:info.far ? '只在另一边的地区' : '到时的天气或时段遇不到它', missing:true};
    if (row.late) return {problem:'来不及去它的路线了'};
    if (row.capture.status === 'fail' && !row.capture.berry) return {problem:row.capture.short ? '蔓莓果不够' : '抓不住'};
    if (row.capture.berry && !settings.catch) return {problem:'要先允许吃蔓莓果'};
    if (row.capture.status === 'duplicate') return {problem:'这个家族放满了，会换成经验'};
    if (row.capture.status === 'full') return {problem:'仓库满了'};
    if (row.capture.status === 'settings') return {problem:'自动捕捉没开'};
    return {choice:choice({row, ids:[row.id], p:row.p}, 'pick')};
  }

  // 快到了就不换来换去：上次定的还抓得到，就还是它
  function stay(k, rows, left) {
    const last = settled && left <= 60 && list.find(x => x.k === k)?.choice;
    if (!last || last.by === 'pick') return null;
    const same = rows.filter(row => last.ids.includes(row.id)), row = same.find(x => x.id === last.id);
    return row ? choice({row, ids:same.map(x => x.id), p:last.ids.length > 1 ? Math.max(row.p, row.pf) : row.p}, last.by, last.wish) : null;
  }

  async function build(auto) {
    const {now} = PCTLive, next = [], used = new Set();
    if (wishes.some(wish => wish.hot) && Date.now() - hot.at > 4 * HOUR) hot = {at:Date.now(), list:await PCTLive.call('hot').catch(() => [])};
    let berries = (now.stock['starf-berry'] || 0) - settings.keep, cover = now.starfUntil;
    for (const point of await PCTLive.points()) {
      const need = point.starf === 'need', eats = need && !(cover > point.at + 60000);
      const noBerry = !eats ? '' : !settings.starf ? '要先允许吃星桃果' : berries <= 0 ? '星桃果不够' : '';
      const info = await PCTLive.info(point, {keep:settings.keep});
      const rows = info.rows.filter(row => catches(row) && !avoided.has(point.k + '|' + row.fam)), entry = {k:point.k, at:point.at, starf:point.starf, eats, count:rows.length, choice:null, why:'',
        dead:!info.rows.some(row => !row.late && (row.capture.status === 'success' || row.capture.berry))};
      const pick = picks[point.k];
      if (pick) {
        const {choice:chosen, problem, missing} = checkPick(pick, info, noBerry);
        entry.pick = {...pick, problem:problem || ''};
        entry.choice = chosen || null;
        if (missing && settings.hold) {
          // 等得到的话，记下它的时段，快到时先去联盟等。它的草丛在第几场，就要留几场
          const row = (await PCTLive.info(point, {keep:settings.keep, full:true})).rows.find(x => x.id === pick.id && x.wait && catches(x));
          if (row) entry.choice = {...choice({row, ids:[row.id], p:row.p}, 'pick'), hold:{from:row.from, until:row.until, left:Math.max(2, row.patch[0])}};
        }
      }
      if (!entry.choice && auto && !noBerry && !dropped.has(point.k)) entry.choice = stay(point.k, rows, point.k - now.wildN) || fromWishes(rows, used) || fromFallback(rows, used);
      if (!entry.choice) entry.why = noBerry || (dropped.has(point.k) ? '刚才没成功' : rows.length && !auto ? '' : whyNot(info, rows));
      else {
        if (entry.choice.p >= 0.5) used.add(entry.choice.fam);
        if (eats) { berries--; cover = Math.max(cover, point.at) + 0.9 * HOUR; }
      }
      next.push(entry);
    }
    settled = true;
    return next;
  }

  // 有变化才重算；auto 是全自动开着没有
  async function update(auto) {
    await ready;
    const {now} = PCTLive;
    if (owner !== now.account) { picks = {}; owner = now.account; dropped.clear(); avoided.clear(); dirty = true; }
    const key = [now.stamp, auto, ...(await PCTLive.points()).map(x => x.k + x.starf + Math.floor(x.at / HOUR) + ':' + Math.min(40, x.k - now.wildN))].join('|');
    if (!dirty && key === stamp) return list;
    if (!building) {
      dirty = false; stamp = key;
      building = build(auto).then(next => { list = next; }, error => { dirty = true; throw error; }).finally(() => { building = null; });
    }
    await building;
    return list;
  }
  const forget = k => { delete picks[k]; dirty = true; return savePicks(); };

  globalThis.PCTPlan = {
    ready, update, catches,
    get list() { return list; },
    get settings() { return settings; },
    get wishes() { return wishes; },
    hasPicks: () => Object.keys(picks).some(k => Number(k) >= (PCTLive.now?.wildN ?? Infinity)),
    async change(patch) { setSettings({...settings, ...patch}); await chrome.storage.local.set({[SETTINGS]:settings}); },
    pick(k, row) { owner = PCTLive.now.account; dropped.delete(k); picks[k] = {id:row.id, name:row.name}; dirty = true; return savePicks(); },
    unpick:forget,
    clearPicks() { picks = {}; dirty = true; return savePicks(); },
    drop(k) { dropped.add(k); if (picks[k]) void forget(k); dirty = true; },
    savePace:() => chrome.storage.local.set({[PACE]:{pace:PCTLive.pace, places:PCTLive.places}}).catch(() => {}),
    // 情况变了抓不成这一家，同一场换一家
    avoid(k, fam) { avoided.add(k + '|' + fam); dirty = true; },
    tidy() { const {wildN} = PCTLive.now; for (const k of Object.keys(picks)) if (Number(k) < wildN) void forget(k); for (const k of dropped) if (k < wildN) dropped.delete(k); for (const key of avoided) if (parseInt(key) < wildN) avoided.delete(key); }
  };
})();
