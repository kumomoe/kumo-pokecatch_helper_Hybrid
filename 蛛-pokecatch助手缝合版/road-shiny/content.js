(() => {
  if(globalThis.SpiderRoadHandle)return;
  const ENABLED_KEY = 'spiderRoadPredictEnabled';
  const AUTO_RESUME_KEY = 'spider-road-auto-resume';
  function savedAuto() {
    try { return JSON.parse(sessionStorage.getItem(AUTO_RESUME_KEY)); }
    catch { return null; }
  }
  function saveAuto() {
    try {
      if (automatic.on && autoAccount) {
        sessionStorage.setItem(AUTO_RESUME_KEY, JSON.stringify({account:autoAccount, ...automatic, savedAt:Date.now()}));
      } else sessionStorage.removeItem(AUTO_RESUME_KEY);
    } catch { /* 当前页面可能无法写入会话存储。 */ }
  }
  let enabled = false;
  let automatic = {on:false, uncollected:false, young:false, note:''};
  let attemptedKey = '';
  const resume = savedAuto();
  let autoAccount;
  let dispatching = false;
  globalThis.SpiderRoadEnabled = () => enabled;
  function applySetting(value) {
    enabled = value === true;
    if (!enabled) {
      automatic.on = false;
      saveAuto();
      PCTAuto.suspend();
    }
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[ENABLED_KEY]) applySetting(changes[ENABLED_KEY].newValue);
  });
  let stoppedAll = false;
  globalThis.SpiderRoadStopAll = () => {
    stoppedAll = true;
    automatic.on = false;
    automatic.note = '已全任务中止';
    saveAuto();
    PCTAuto.stopAll();
  };
  void chrome.storage.local.get([ENABLED_KEY,'spiderRefreshResume','spiderStopAllTasksAt']).then(values => {
    applySetting(values[ENABLED_KEY]);
    if (!enabled || stoppedAll || values.spiderRefreshResume === false ||
        !(resume?.savedAt > (Number(values.spiderStopAllTasksAt) || 0)) ||
        typeof resume.account !== 'string' || resume.on !== true) {
      if (!automatic.on) saveAuto();
      return;
    }
    autoAccount = resume.account;
    automatic = {on:true, uncollected:resume.uncollected === true, young:resume.young === true, note:'等待恢复实时追踪'};
  }).catch(() => {});
  async function read(force) {
    PCTLive.configure({bonus:'auto'});
    await PCTLive.ensure({maxAge:force ? -1 : 1500});
    const live = PCTLive.live();
    if (!live) throw Error('正在等待游戏实时接口，请刷新游戏网页后重试');
    return {
      at:Date.now(),
      wildN:live.wildN,
      next:exactCandidates(PCTLive.data),
      track: PCTAuto.state(),
      queue: PCTAuto.queueState(),
      automatic,
    };
  }

  let cachedSnapshot;
  let cachedCandidates;
  function exactCandidates(data) {
    if (!data?.save || !data.live) return {rows:[], k:null, distance:null};
    if (data === cachedSnapshot) return cachedCandidates;
    const next = PCTLive.nextSlot({bonus:'auto'});
    if (!Number.isSafeInteger(next?.k)) return {rows:[], k:null, distance:null};
    const plans = PCSPPlans.atK(data, next.k, {everyPatch:true, ordinaryOnly:true});
    const grouped = new Map();
    const roll = PCSP.fixed(data.save, 'wild', next.k);
    for (const plan of plans) {
      if (roll >= PCSP.rate(data.save, plan.ch, 'live', data.live.now)) continue;
      const match = grouped.get(plan.id);
      if (match) match.push(plan);
      else grouped.set(plan.id, [plan]);
    }
    const collected = new Set([...(data.shinyDex || []), ...(data.ownedShiny || [])].map(Number));
    const rows = [...grouped].map(([id, sites]) => {
      const best = sites[0];
      const region = PCSP.D.chapters[best.ch].region;
      const current = PCTCapture.predict(data, id, next.k, region);
      const gold = current.status === 'fail' && PCTCapture.predict(data, id, next.k, region, 1.5).status === 'success';
      return {id, k:next.k, name:best.name, route:best.route, routeName:best.routeName,
        capture:current, captureGold:gold, probability:best.p,
        collected:collected.has(id), rarity:data.capture?.species?.[id]?.tier || 'unknown',
        siteCount:new Set(sites.map(site => site.ch + ':' + site.restart)).size};
    }).sort((a,b) => Number(b.capture.status === 'success') - Number(a.capture.status === 'success') ||
      b.probability - a.probability || b.siteCount - a.siteCount || a.id - b.id);
    cachedSnapshot = data;
    cachedCandidates = {k:next.k, distance:next.distance, rows};
    return cachedCandidates;
  }

  async function launch(input) {
    const live = PCTLive.live();
    const id = Number(input.id), k = Number(input.k);
    const data = PCTLive.data;
    const list = exactCandidates(data);
    if (k !== list.k || !list.rows.some(row => row.id === id)) {
      return {ok:false,text:'当前闪位已变化，请重新选择'};
    }
    const roll = PCSP.fixed(data.save, 'wild', k);
    const valid = PCSPPlans.forSpecies(data, k, id, {everyPatch:true, ordinaryOnly:true})
      .filter(row => roll < PCSP.rate(data.save, row.ch, 'live', live.now));
    const plan = valid.find(row => row.route === Number(input.route)) || valid[0];
    return plan ? PCTAuto.customAdd(plan, live.account) : {ok:false,text:'该目标暂无可用路线'};
  }

  async function autoStep() {
    if (!automatic.on || dispatching || PCTAuto.hasTargets()) return;
    const live = PCTLive.live();
    if (!live?.account) return;
    if (autoAccount && live.account !== autoAccount) {
      automatic.on = false;
      automatic.note = '存档已切换';
      saveAuto();
      return;
    }
    if (!autoAccount) { autoAccount = live.account; saveAuto(); }
    const next = exactCandidates(PCTLive.data);
    const {feedBag} = PCTAuto.queueState();
    const captureBerries = feedBag.filter(item => item.qty > 0 &&
      ['razz-berry', 'golden-razz-berry'].includes(item.key));
    const eligible = next.rows.filter(row => row.capture.status === 'success' ||
      (row.capture.status === 'fail' && captureBerries.some(item => {
        const mult = PCTLive.data.capture.berries?.[item.key]?.mult;
        return mult && PCTCapture.predict(PCTLive.data, row.id, row.k, row.capture.reg, mult).status === 'success';
      })));
    const candidates = automatic.uncollected ? eligible.filter(row => row.collected === false) : eligible;
    const pool = candidates.length ? candidates : eligible;
    if (automatic.young && globalThis.SpiderIsFirstStage) {
      pool.sort((a,b) => {
        const firstA = SpiderIsFirstStage(a.id), firstB = SpiderIsFirstStage(b.id);
        return Number(firstB) - Number(firstA) ||
          (firstA ? 0 : (b.capture.prob ?? 0) - (a.capture.prob ?? 0));
      });
    }
    const target = pool[0];
    if (!target) {
      automatic.note = '等待可捕获且不会转成经验的候选';
      return;
    }
    const key = target.k + ':' + target.id;
    if (key === attemptedKey) return;
    attemptedKey = key;
    dispatching = true;
    try {
      const response = await launch(target);
      automatic.note = response.ok ? '已锁定 · ' + target.name : response.text;
    } catch (error) {
      automatic.note = error.message;
    } finally {
      dispatching = false;
    }
  }

  async function action(input) {
    const type = input?.type;
    if (type === 'automatic') {
      const on = input.on === true;
      if (on && globalThis.SpiderLoopActive?.()) return {ok:false,text:'请先停止定点循环'};
      if (on && !automatic.on) {
        attemptedKey = '';
        autoAccount = PCTLive.live()?.account;
      }
      automatic = {on, uncollected:input.uncollected === true, young:input.young === true, note:on ? '等待实时候选' : ''};
      saveAuto();
      return {ok:true};
    }
    if (type === 'customAdd') {
      if (automatic.on || dispatching) return {ok:false,text:'请先关闭全自动'};
      await PCTLive.ensure({maxAge:1000});
      if (automatic.on || dispatching) return {ok:false,text:'请先关闭全自动'};
      return launch(input);
    }
    if (type === 'customRemove') {
      if (automatic.on) return {ok:false,text:'请先关闭全自动'};
      return PCTAuto.customRemove(Number(input.id), Number(input.k));
    }
    throw Error('未知路闪操作');
  }

  globalThis.SpiderRoadHandle = async request => {
    try {
      if (!enabled) return {error:'路闪预测已关闭'};
      if (request.type === 'mega-road-read') return {data:await read(!!request.force)};
      if (request.type !== 'mega-road-action') return {error:'未知路闪操作'};
      if (globalThis.SpiderLoopActive?.() && request.action?.type === 'customAdd') {
        return {error:'请先停止定点循环，再启动路闪动作。'};
      }
      return {data:await action(request.action)};
    } catch (error) {
      return {error:String(error.message || error)};
    }
  };
  function needsTeamRecovery() {
    try { return sessionStorage.getItem('spiderRoadTrialTeamV1') !== null && !PCTAuto.track?.trialRetry; }
    catch { return false; }
  }
  let ticking = false;
  setInterval(async () => {
    const recovering = needsTeamRecovery();
    if (ticking || document.hidden || (!recovering &&
        (!enabled || globalThis.SpiderLoopActive?.() || (!automatic.on && !PCTAuto.hasTargets())))) return;
    ticking = true;
    try {
      await PCTLive.ensure({maxAge:1000});
      if (recovering && needsTeamRecovery()) {
        await PCTLive.cancelTrial();
        if (needsTeamRecovery()) return;
      }
      if (!enabled || globalThis.SpiderLoopActive?.()) return;
      const live = PCTLive.live();
      if (automatic.on && autoAccount && live?.account && live.account !== autoAccount) {
        automatic.on = false;
        automatic.note = '存档已切换';
        saveAuto();
      }
      if (PCTAuto.hasTargets()) await PCTAuto.tick();
      else await autoStep();
    } catch { /* 等待实时数据恢复 */ }
    finally { ticking = false; }
  }, 300);
})();
