(() => {
  if (globalThis.SpiderRoadRequest) return;
  const ENABLED_KEY = 'spiderRoadPredictEnabled';
  const RESUME_KEY = 'spider-road-auto-resume';
  // 玩家自己开着的全自动：关掉网页、重开浏览器以后也照原样接着。替战斗任务临时开的不记在这里
  const LAST_KEY = 'spiderRoadAutoLast';
  const remember = on => chrome.storage.local.set({[LAST_KEY]:{on, account:on ? PCTLive.now?.account : undefined, at:Date.now()}}).catch(() => {});
  let enabled = false, stopped = false, account;
  const saved = (() => { try { return JSON.parse(sessionStorage.getItem(RESUME_KEY)); } catch { return null; } })();
  function setAuto(on) {
    PCTAuto.auto = on;
    account = on ? PCTLive.now?.account : undefined;
    try {
      if (on) sessionStorage.setItem(RESUME_KEY, JSON.stringify({account, on, savedAt:Date.now()}));
      else sessionStorage.removeItem(RESUME_KEY);
    } catch { /* 当前页面可能无法写入会话存储。 */ }
  }

  globalThis.SpiderRoadEnabled = () => enabled;
  globalThis.SpiderRoadStart = () => { stopped = false; if (enabled) setAuto(true); };
  globalThis.SpiderRoadOff = () => setAuto(false);
  function applySetting(value) {
    enabled = value === true;
    if (!enabled) { if (PCTAuto.auto) void remember(false); setAuto(false); }
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[ENABLED_KEY]) applySetting(changes[ENABLED_KEY].newValue);
  });
  globalThis.SpiderRoadStopAll = () => {
    stopped = true;
    if (PCTAuto.auto) void remember(false);
    setAuto(false);
    void PCTPlan.clearPicks();
  };
  void chrome.storage.local.get([ENABLED_KEY, LAST_KEY, 'spiderRefreshResume', 'spiderStopAllTasksAt']).then(async values => {
    enabled = values[ENABLED_KEY] === true;
    const last = values[LAST_KEY], stoppedAt = Number(values.spiderStopAllTasksAt) || 0;
    const mine = last?.on === true && last.at > stoppedAt, again = saved?.on === true && (values.spiderRefreshResume === true || globalThis.SpiderSelfReload) && saved.savedAt > stoppedAt;
    if (!enabled || stopped || !mine && !again) return;
    // 上次开着全自动：等游戏载入、确认是同一个存档再接着来
    const from = mine ? last : saved;
    while (enabled && !stopped && !PCTLive.now) await new Promise(resolve => setTimeout(resolve, 500));
    if (enabled && !stopped && !PCTAuto.auto && PCTLive.now.account === from.account) setAuto(true);
  }).catch(() => {});

  const show = (now, {k, at, starf, eats, count, dead, choice, pick, why}) => ({k, left:k - now.wildN, at, starf, eats, count, dead, why,
    pick:pick && {id:pick.id, name:pick.name, problem:pick.problem},
    choice:choice && {berryKeys:choice.berryKeys, sourceNote:choice.sourceNote, placeReg:choice.placeReg, id:choice.id, name:choice.name, p:choice.p, by:choice.by, wish:choice.wish, berry:choice.berry, place:choice.chapter + ' · ' + choice.route, hold:choice.hold || null}});
  async function read() {
    const now = PCTLive.now || await PCTLive.refresh(), {target} = PCTAuto;
    const list = await PCTPlan.update(PCTAuto.auto);
    return {
      at:Date.now(), chapter:now.chapter, revision:PCTLive.revision, auto:PCTAuto.auto, wildN:now.wildN, pace:PCTLive.pace, stock:now.stock, starfUntil:now.starfUntil, capture:now.capture, met:now.met, reg:now.reg,
      // 只有新地区旅程还没结束时才分两边
      side:now.side && (now.onNew ? now.side : '原来地区'),
      points:list.filter(x => x.k >= now.wildN).map(x => show(now, x)), target:target && {k:target.k, name:target.choice.name, id:target.choice.id}, note:PCTAuto.note,
      settings:PCTPlan.settings, history:PCTAuto.history.slice(0, 40)
    };
  }

  async function action(input) {
    const {type} = input || {}, k = Number(input?.k), id = Number(input?.id);
    if (type === 'automatic') {
      if (input.on) { stopped = false; await PCTLive.refresh(); }
      setAuto(input.on === true);
      await remember(input.on === true);
      return {ok:true};
    }
    if (type === 'settings') { await PCTPlan.change(input.patch || {}); return {ok:true}; }
    if (type === 'pick') {
      await PCTLive.refresh();
      // 核对玩家按下的野怪序号，不等待整批愿望单重排，也不会错用刷新后同一位置的别场。
      await PCTPlan.ready;
      const entry = (await PCTLive.points()).find(x=>x.k===k);
      if (!entry) return {ok:false,text:k<PCTLive.now.wildN?'这个闪点已过去，请选下一场。':'这个闪点已超出当前预测范围，请重新选择。'};
      const forecast=PCTPlan.list.find(x=>x.k===k)?.forecast;
      const item=(await PCTLive.info({...entry,forecast},{keep:PCTPlan.settings.keep,full:true})).rows.find(x=>x.id===id);
      const row = input.here ? item?.hereOption : input.placeReg ? Object.hasOwn(item?.regionOptions || {},input.placeReg) && item.regionOptions[input.placeReg] : item;
      if (!row) return {ok:false, text:'这一场的情况变了，请重新选'};
      if (row.requirements) return {ok:false,text:row.requirements};
      await PCTPlan.pick(k,row,{placeReg:input.placeReg || '',placeCh:input.here ? row.placeCh : null});
      return {ok:true, text:'这一场抓' + row.name};
    }
    if (type === 'unpick') { await PCTPlan.unpick(k); return {ok:true, text:'已取消'}; }
    if (type === 'clear-history') { await PCTAuto.clearHistory(); return {ok:true}; }
    throw Error('未知路闪操作');
  }

  globalThis.SpiderRoadRequest = async request => {
    try {
      if (!enabled) return {error:'路闪预测已关闭'};
      if (request.type === 'mega-road-read') return {data:await read()};
      if (request.type === 'mega-road-point') {
        const entry = PCTPlan.list.find(x => x.k === Number(request.k));
        return entry ? {data:await PCTLive.info(entry, {keep:PCTPlan.settings.keep, full:true})} : {error:'这一场已经过去了'};
      }
      if (request.type === 'mega-road-regions') return {data:await PCTLive.call('regions')};
      if (request.type !== 'mega-road-action') return {error:'未知路闪操作'};
      return {data:await action(request.action)};
    } catch (error) {
      return {error:String(error.message || error)};
    }
  };

  let ticking = false, lastRun = 0;
  setInterval(async () => {
    if (ticking || document.hidden || !enabled || Date.now() - lastRun < PCTAuto.rest) return;
    ticking = true;
    lastRun = Date.now();
    try {
      await PCTAuto.tick();
      if (PCTAuto.auto && account && PCTLive.now.account !== account) setAuto(false);
      account ??= PCTAuto.auto ? PCTLive.now.account : undefined;
    } catch { /* 等游戏准备好 */ }
    finally { ticking = false; }
  }, 300);
})();
