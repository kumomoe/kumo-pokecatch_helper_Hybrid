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
  /* 面板数据入口：实时快照 -> 闪位序列 + 闪位候选，外加构建适配状态。
   * 读取失败但已有旧数据时，保留旧数据并把原因作为软提示返回。 */
  async function read(force){
    /* 预测统一固定双加成口径（图鉴＋树果 1/512）：不吃果子也按双加成算「下一闪」；
     * 双加成需要的星桃果由「星桃果接力」在剩 ≤50 场时自动补上，让实际序列跟上预测。 */
    PCTLive.configure({bonus:'double'});
    let soft='';
    try{
      if(force)await PCTLive.refresh();
      else await PCTLive.ensure({maxAge:1500});
    }catch(e){soft=e.message||String(e);}
    const live=PCTLive.live(),snapshot=PCTLive.save();
    if(!live||!snapshot)throw Error(soft||'正在等待游戏实时接口，请刷新游戏网页后重试');
    return {
      at:Date.now(),
      wildN:live.wildN,
      next:PCTLive.nextSlot({bonus:'double'}),
      /* 顶部“下一闪”固定按双加成展示；下面的候选列表仍按筛选口径。 */
      nextDefault:PCTLive.nextSlotDouble?PCTLive.nextSlotDouble():null,
      build:PCTBuild?PCTBuild.status():null,
      buffs:PCTLive.buffs(),
      soft,
      track:globalThis.PCTAuto?PCTAuto.state():null,
      queue:globalThis.PCTAuto?PCTAuto.queueState():null,
      fast:globalThis.PCTAuto?PCTAuto.fastState():null,
      /* 追踪路线当前的环境（追踪卡显示天气/时段用，不参与预测）。 */
      trackEnv:(function(){try{const t=globalThis.PCTAuto?PCTAuto.state():null;const cs=PCTLive.data&&PCTLive.data.contexts;const c=t&&Array.isArray(cs)?cs[Number(t.route)]:null;return c?{phase:c.phase||null,season:c.season||null,weather:c.weather||null,tide:c.tide||''}:null;}catch(e){return null;}})(),
      auto:globalThis.PCTAuto?PCTAuto.auto:true,
      prepLead:globalThis.PCTAuto?PCTAuto.PREP_LEAD:2,
      testTargets:testTargetList(snapshot),
      labels:{conditions:PCSP.D.conditions, phenomLabels:PCSP.D.phenomLabels,
        chapters:PCSP.D.chapters.map(ch=>({name:ch.name,region:PCSP.D.regions.find(r=>r.key===ch.region)?.name||''}))},
      /* 筛选下拉用的未来闪位（绝对 K，含当前 K）；固定按双加成序列，
         与顶部「下一闪」和喂食/接力同一个口径，不受筛选影响。 */
      ks:(function(){try{const rate=PCSP.rate(snapshot,0,'double',live.now);return PCSP.shinyPositions(snapshot,live.wildN,rate,12);}catch(e){return [];}})()
    };
  }

  /* 测试栏的定点目标：只列已解锁、有野生节点的路线，附带该路线在本章里的草丛起点。 */
  function testTargetList(snapshot) {
    const D = PCSP.D;
    if (!D || !Array.isArray(D.routes)) return [];
    const save = (snapshot && snapshot.adv) ? snapshot : (PCTLive.save() || {});
    const unlocked = Number(save && save.adv && save.adv.unlocked);
    const out = [];
    D.routes.forEach((r, routeIndex) => {
      const wild = Number(r && r.wild) || 0;
      if (!wild || !r || r.ch == null) return;
      if (!Number.isFinite(unlocked) || Number(r.ch) > unlocked) return;
      const chapter = D.chapters[r.ch] || {};
      let offset = 0, found = null;
      for (const step of (chapter.steps || [])) {
        if (typeof step.route !== 'number') continue;
        if (step.route === routeIndex) { found = offset; break; }
        const rr = D.routes[step.route];
        offset += Number(rr && rr.wild) || 0;
      }
      if (found == null) return;
      const region = D.regions.find(x => x.key === chapter.region);
      out.push({
        route: routeIndex,
        name: r.label || r.name || ('路线 ' + routeIndex),
        label: r.label || r.name || ('路线 ' + routeIndex),
        ch: r.ch,
        chapter: chapter.name || ('第 ' + (r.ch + 1) + ' 章'),
        region: region ? region.name : chapter.region,
        regionKey: chapter.region,
        wild,
        offset
      });
    });
    return out;
  }

  function rowFromPlan(data, plan, mon, plans) {
    const id = Number(mon && mon.id != null ? mon.id : plan.forms?.[0]?.id);
    const reg = PCSP.D.chapters[plan.ch].region;
    const K = Number.isSafeInteger(plan.K) ? plan.K : plan.k;
    const start = Number(data && data.live && data.live.wildN);
    const entry = Number(plan.entryK);
    const wait = Number.isFinite(start) && Number.isFinite(entry) ? entry - start : null;
    const cap = (() => { try { return PCTCapture.predict(data, id, K, reg); } catch (e) { return null; } })();
    const own = new Set([...(data.shinyDex || []), ...(data.ownedShiny || [])].map(Number).filter(Number.isSafeInteger));
    return {
      id, name: mon ? mon.name : (plan.forms?.[0]?.name || String(id)),
      types: mon && mon.types ? [...mon.types] : [],
      rarity: data.capture?.species?.[id]?.tier || 'unknown',
      owned: own.has(id), chance: plan.p, share: plan.share == null ? null : plan.share, k: K, distance: plan.distance, wait,
      route: plan.route, map: plan.map, chapter: plan.chapter, ch: plan.ch,
      region: plan.region, conditions: (plan.condition || []).filter(Boolean).map(c => PCSP.D.conditions[c] || c).join(' · '),
      kind: plan.kind, kindLabel: plan.kind ? (PCSP.D.phenomLabels?.[plan.kind] || plan.kind) : '',
      restart: plan.restart, burn: plan.burn, capture: cap,
      berryHints: PCTLive.berryHintsFor(id, reg),
      dexHint: PCTLive.dexHintFor(id, reg),
      plans: plans || PCSPPlans.forSpecies(data, plan.k, id)
    };
  }

  function searchMatches(query) {
    const D = PCSP.D || {};
    const q = String(query || '').trim();
    if (!q) return [];
    const bare = q.replace(/^#/, '');
    if (!bare) return [];
    const qLower = bare.toLowerCase();
    const qNum = /^\d+$/.test(bare) ? Number(bare) : null;
    const groups = { exact: [], prefix: [], contains: [] };
    for (const mon of (D.pokemon || [])) {
      const name = String(mon.name || '');
      const slug = String(mon.slug || '').toLowerCase();
      if ((qNum != null && Number(mon.id) === qNum) || name === q || name.toLowerCase() === qLower || (slug && slug === qLower)) {
        groups.exact.push(mon);
      } else if (name.startsWith(q) || name.toLowerCase().startsWith(qLower) || (slug && slug.startsWith(qLower))) {
        groups.prefix.push(mon);
      } else if (name.includes(q) || name.toLowerCase().includes(qLower) || (slug && slug.includes(qLower))) {
        groups.contains.push(mon);
      }
    }
    const out = [], seen = new Set();
    for (const mon of [...groups.exact, ...groups.prefix, ...groups.contains]) {
      const id = Number(mon.id);
      if (!Number.isSafeInteger(id) || seen.has(id)) continue;
      seen.add(id); out.push(mon);
      if (out.length >= 20) break;
    }
    return out;
  }

  /* 按闪位序号 K 列出所有可达精灵（面板的 K 下拉用）。 */
  function rowsAtK(data, K) {
    let plans = [];
    try { plans = PCSPPlans.atK(data, K, {}); } catch (e) { plans = []; }
    if (!plans.length) return [];
    const byId = new Map();
    for (const p of plans) {
      if (!byId.has(p.id)) byId.set(p.id, []);
      byId.get(p.id).push(p);
    }
    const rows = [];
    for (const [id, list] of byId) {
      list.sort((a, b) => (Number(a.entryK) - Number(b.entryK)) || (b.p - a.p));
      const first = list[0];
      rows.push(rowFromPlan(data, first, { id, name: first.name, types: first.types || [] }, list));
    }
    rows.sort((a, b) => (a.wait == null ? Infinity : a.wait) - (b.wait == null ? Infinity : b.wait) ||
      (b.chance - a.chance) || (a.id - b.id));
    return rows;
  }

  async function searchTarget(q) {
    const query = String(q || '').trim();
    if (!query) return { rows: [], text: '输入精灵名称或编号' };
    const targets = searchMatches(query);
    if (!targets.length) return { rows: [], text: `未找到匹配“${query}”的精灵，支持中文名、英文名、编号或 #编号` };
    const ids = [...new Set(targets.map(mon => Number(mon.id)).filter(Number.isSafeInteger))];
    try { await PCTLive.ensureTargets(ids); } catch (e) { /* prediction can still use unknown capture */ }
    const data = PCTLive.data;
    if (!data || !data.live) return { rows: [], text: '实时数据未就绪，请刷新游戏页' };
    const snap = { s: data.save, start: data.live.wildN, now: data.live.now, fallback: data.live.fallback };
    let rate;
    /* 搜索的未来 12 个闪位固定按双加成序列，与「看哪个闪位」下拉一致。 */
    try { rate = PCSP.rate(data.save, 0, 'double', data.live.now); } catch (e) { rate = 1 / 512; }
    const ks = PCSP.shinyPositions(data.save, data.live.wildN, rate, 12);
    const rows = [];
    for (const mon of targets) {
      const id = Number(mon.id);
      /* 同一个物种在 12 个未来闪位里可能各自有方案。搜索卡片按物种合并，
       * 把各 K 的方案全部放进同一张卡的方案列表，而不是每个 K 一张卡。 */
      const all = [];
      for (const K of ks) {
        let plans = [];
        try { plans = PCSPPlans.forSpecies(data, K, id); } catch (e) { plans = []; }
        for (const plan of plans) all.push(plan);
      }
      if (!all.length) continue;
      const byPlan = new Map();
      for (const plan of all) {
        const key = [plan.ch, plan.route, plan.phase, plan.tide, plan.kind || '', plan.K, plan.entryK, plan.id].join('|');
        const prev = byPlan.get(key);
        if (!prev || (Number(plan.p) || 0) > (Number(prev.p) || 0)) byPlan.set(key, plan);
      }
      /* 卡片代表“最近的那个闪位”，不是“最近能进入的方案”：先按 K 升序，
       * 否则后面闪位如果进入点更近，卡片会显示成后面那个区域的点位。 */
      const plans = [...byPlan.values()].sort((a, b) =>
        (Number(a.K) - Number(b.K)) || (Number(a.entryK) - Number(b.entryK)) || (b.p - a.p) ||
        (a.conditionCost - b.conditionCost) || (a.route - b.route)
      );
      rows.push(rowFromPlan(data, plans[0], mon, plans));
    }
    rows.sort((a, b) => (a.wait == null ? Infinity : a.wait) - (b.wait == null ? Infinity : b.wait) ||
      (b.chance - a.chance) || (a.id - b.id));
    const matched = targets.length;
    const planCount = rows.reduce((n, r) => n + (Array.isArray(r.plans) ? r.plans.length : 0), 0);
    return {
      rows,
      text: rows.length
        ? `找到 ${rows.length} 个精灵 · ${planCount} 个未来方案${matched > 1 ? `（匹配 ${matched} 个精灵）` : ''}`
        : `匹配到 ${matched} 个精灵，但未来 12 个闪位内没有可达方案`,
      meta: { start: snap.start, rate, ks, matched, planCount }
    };
  }

  /* 唯一的面板动作：按当前游戏构建做一次适配校验。 */
  async function action(input){
    const type = typeof input === 'string' ? input : input && input.type;
    if (type === 'customAdd') {
      await PCTLive.ensure({maxAge:1000});
      const live = PCTLive.live();
      const id = Number(input.id), k = Number(input.k);
      const plans = PCSPPlans.forSpecies(PCTLive.data, k, id);
      const valid = plans.filter(row => Number(row.entryK) >= Number(live?.wildN));
      const plan = valid.find(row => Number(row.route) === Number(input.route)) || valid[0];
      return plan ? PCTAuto.customAdd(plan, live?.account) : {ok:false,text:'该目标暂无可用路线'};
    }
    if (type === 'customRemove') return PCTAuto.customRemove(Number(input.id), Number(input.k));
    if(type==='track'){
      if(!globalThis.PCTAuto) throw Error('自动切换模块未加载');
      /* 点「追踪」直接入队：整个追踪是一个按 K 升序的队列，队首最接近。*/
      return PCTAuto.trackOrQueue(input.plan || input);
    }
    if(type==='queueAdd'){
      if(!globalThis.PCTAuto) throw Error('自动切换模块未加载');
      const pdata=PCTLive.data;
      if(!pdata) throw Error('实时数据未就绪，请刷新游戏页');
      const k=Number(input.plan?input.plan.k:input.k), qid=Number(input.plan?input.plan.id:input.id);
      if(!Number.isSafeInteger(k)||!Number.isSafeInteger(qid)) throw Error('队列参数无效');
      const plans=PCSPPlans.forSpecies(pdata,k,qid);
      if(!plans.length) throw Error('这个闪位没有可达方案，无法加入队列');
      return PCTAuto.queueAdd(plans[0]);
    }
    if(type==='queueRemove'){
      if(!globalThis.PCTAuto) throw Error('自动切换模块未加载');
      return PCTAuto.queueRemove(input.index);
    }
    if(type==='queueClear'){
      if(!globalThis.PCTAuto) throw Error('自动切换模块未加载');
      return PCTAuto.queueClear();
    }
    if(type==='relay'){
      if(!globalThis.PCTAuto) throw Error('自动切换模块未加载');
      return PCTAuto.setRelay(!!input.value);
    }
    if(type==='feed'){
      if(!globalThis.PCTAuto) throw Error('自动切换模块未加载');
      return PCTAuto.setFeed({ on: input.value, items: input.items, starfKeep: input.starfKeep, hintFeed: input.hintFeed });
    }
    if(type==='feedTest'){
      if(!globalThis.PCTAuto) throw Error('自动切换模块未加载');
      return PCTAuto.testFeed(input.key);
    }
    if(type==='fast'){
      if(!globalThis.PCTAuto) throw Error('自动切换模块未加载');
      const p={ch:input.ch};
      if(Object.prototype.hasOwnProperty.call(input,'value'))p.on=!!input.value;
      return PCTAuto.setFast(p);
    }
    if(type==='nodeProbe'){
      if(!globalThis.PCTAuto) throw Error('自动切换模块未加载');
      return PCTAuto.nodeProbe();
    }
    if(type==='nodesDump'){
      if(!globalThis.PCTAuto) throw Error('自动切换模块未加载');
      return PCTAuto.dumpNodes();
    }
    if(type==='nodeProbeWatch'){
      if(!globalThis.PCTAuto) throw Error('自动切换模块未加载');
      return PCTAuto.setProbe(!!input.value);
    }
    if(type==='poolProbe'){
      if(!globalThis.PCTAuto) throw Error('自动切换模块未加载');
      return PCTAuto.poolProbe();
    }
    if(type==='stop'){
      if(!globalThis.PCTAuto) throw Error('自动切换模块未加载');
      return PCTAuto.stop();
    }
    if(type==='auto'){
      if(!globalThis.PCTAuto) throw Error('自动切换模块未加载');
      return PCTAuto.setAuto(!!input.value);
    }
    if(type==='listSamples') return PCTLive.listSamples();
    if(type==='addSample') return PCTLive.addSample(input.sample);
    if(type==='plans'){
      const data = PCTLive.data;
      if(!data) return { plans: [] };
      const k = Number(input.k);
      if(!Number.isSafeInteger(k)) return { plans: [] };
      return { plans: PCSPPlans.forSpecies(data, k, Number(input.id)) };
    }
    if(type==='search'){
      return searchTarget(input.q);
    }
    if(type==='searchK'){
      const data = PCTLive.data;
      if(!data || !data.live) throw Error('实时数据未就绪，请刷新游戏页');
      const k = Number(input.k);
      if(!Number.isSafeInteger(k)) throw Error('闪位序号无效');
      const rows = rowsAtK(data, k);
      return { ok:true, k, rows, text:`K=${k}：${rows.length} 个精灵可以遇到` };
    }
    if(type==='debug'){
      if(!globalThis.PCTAuto) throw Error('自动切换模块未加载');
      return { ok:true, text:(PCTAuto.debugLog?PCTAuto.debugLog().join('\n'):'日志未就绪') };
    }
    if(type==='test'){
      if(!globalThis.PCTAuto) throw Error('自动切换模块未加载');
      let tid=0;
      const raw=String(input.id==null?'':input.id).trim();
      if(raw){
        if(/^\d+$/.test(raw)) tid=Number(raw);
        else { try{ tid=PCSP.resolve(raw).mon.id; }catch(e){ throw Error('测试精灵没找到：'+raw); } }
      }
      return PCTAuto.testStart(tid, Number(input.lead)||15);
    }
    if(type==='testTarget'){
      if(!globalThis.PCTAuto) throw Error('自动切换模块未加载');
      return PCTAuto.testTarget(input.route != null ? input.route : input.city, input.lead, input.grass);
    }
    if(type!=='verify')throw Error('未知操作');
    if(!globalThis.PCTBuild)throw Error('适配模块未加载，请刷新游戏网页');
    const result=await PCTBuild.verify();
    if(result.error)throw Error(result.error);
    const ok=result.modules&&Object.values(result.modules).every(Boolean);
    return {ok:true,text:ok?'适配完成':'仍需适配',result};
  }


  const readOnly = new Set(['plans', 'search', 'searchK', 'debug', 'verify', 'nodeProbe', 'nodesDump', 'nodeProbeWatch', 'poolProbe', 'listSamples', 'addSample', 'stop', 'queueRemove', 'queueClear', 'customRemove']);
  globalThis.SpiderRoadHandle = async request => {
    try {
      if (!enabled) return {error:'路闪预测已关闭'};
      if (request.type === 'mega-road-read') return {data:await read(!!request.force)};
      if (request.type !== 'mega-road-action') return {error:'未知路闪操作'};
      if (globalThis.SpiderLoopActive?.() && !readOnly.has(request.action?.type) && request.action?.value !== false) {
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
