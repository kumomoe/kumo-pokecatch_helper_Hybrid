(() => {
  if(globalThis.SpiderRoadHandle)return;
  const ENABLED_KEY = 'spiderRoadPredictEnabled';
  let enabled = false;
  globalThis.SpiderRoadEnabled = () => enabled;
  function applySetting(value) {
    enabled = value === true;
    if (!enabled) PCTAuto.suspend();
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[ENABLED_KEY]) applySetting(changes[ENABLED_KEY].newValue);
  });
  void chrome.storage.local.get(ENABLED_KEY).then(values => applySetting(values[ENABLED_KEY])).catch(() => {});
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

  async function action(input) {
    const type = input?.type;
    if (type === 'customAdd') {
      await PCTLive.ensure({maxAge:1000});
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
    if (type === 'customRemove') return PCTAuto.customRemove(Number(input.id), Number(input.k));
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
  let ticking = false;
  setInterval(async () => {
    if (ticking || !enabled || document.hidden || globalThis.SpiderLoopActive?.() || !PCTAuto.hasTargets()) return;
    ticking = true;
    try {
      await PCTLive.ensure({maxAge:1000});
      if (enabled && !globalThis.SpiderLoopActive?.()) await PCTAuto.tick();
    } catch { /* 等待实时数据恢复 */ }
    finally { ticking = false; }
  }, 300);
})();
