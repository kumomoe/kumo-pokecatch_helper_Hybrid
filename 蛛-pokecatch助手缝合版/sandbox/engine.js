/* PokeCatch小助手 —— 沙盒页：收内容脚本发来的指令，用游戏副本计算后回传。
 * 只通过内容脚本交过来的私有通道（MessagePort）通信。
 */
(function () {
  'use strict';
  const Engine = self.PCCEngine, Battle = self.PCCBattle, World = self.PCCWorld, Tasks = self.PCCTasks;
  let challenges=null;
  let port = null, booted = null, engine = null, battles = null, world = null, tasks = null, data = null;
  const jobs = new Map();
  // 两次计算之间让出事件循环，好及时收到「取消」；按 12ms 时间片动态让出给渲染/输入，避免长模拟卡顿游戏帧率
  const perfNow = () => (self.performance && typeof self.performance.now === 'function' ? self.performance.now() : Date.now());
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
  const breathe = (forceYield) => new Promise((resolve) => {
    const elapsed = perfNow() - sliceAt;
    if (elapsed >= 12 || !breatheCh) {
      setTimeout(() => { sliceAt = perfNow(); resolve(); }, 0);
      return;
    }
    if (!forceYield && elapsed < 4) { resolve(); return; }
    breatheQ.push(resolve);
    if (breatheQ.length === 1) breatheCh.port2.postMessage(0);
  });
  // 快照型进度（{ used, total } / summarize）在沙盒侧做 150ms 合并节流，减少跨 iframe 克隆与主页面重绘
  function throttleProgress(fn, ms) {
    let last = 0, timer = 0, pending = null, hasPending = false;
    const emit = (p) => { last = perfNow(); fn(p); };
    const wrapped = (p) => {
      const now = perfNow();
      if (now - last >= ms) {
        if (timer) { clearTimeout(timer); timer = 0; }
        hasPending = false;
        emit(p);
      } else {
        pending = p;
        hasPending = true;
        if (!timer) {
          timer = setTimeout(() => {
            timer = 0;
            if (hasPending) { hasPending = false; emit(pending); }
          }, Math.max(16, ms - (now - last)));
        }
      }
    };
    wrapped.flush = () => {
      if (timer) { clearTimeout(timer); timer = 0; }
      if (hasPending) { hasPending = false; emit(pending); }
    };
    return wrapped;
  }
  const need = () => { if (!engine) throw new Error('引擎还没启动'); return engine; };
  const fights = () => { need(); if (!battles) throw new Error('这个版本的引擎没有对战模块'); return battles; };
  const map = () => { need(); if (!world) throw new Error('这个版本的引擎没有世界模块'); return world; };
  const jobs2 = () => { need(); if (!tasks) throw new Error('这个版本的引擎没有任务模块'); return tasks; };

  /* ---------- 并行重放 ----------
   * 找最强队伍时把一批重放分给几个 Worker（各自启动一份只带对战模块的游戏副本），结果按顺序拼回来。
   * 每次重放只取决于存档副本和种子，所以开不开并行结果都一样，只是更快。Worker 开不起来、出错，就退回单线程。
   * 默认不用：battleBest 传 pool = 几个 Worker（设置 battleWorkers；true = 按 CPU 核数，最多 POOL_AUTO 个）才开，
   * 再按 CPU 核数（留一个核给页面）和 POOL_MAX 封顶。换了数量就关掉旧的、按新数量重开。 */
  const POOL_AUTO = 4, POOL_MAX = 8, POOL_IDLE = 5 * 60000, POOL_COOLDOWN = 60000;
  const P = { ws: null, url: '', broken: false, brokenUntil: 0, timer: 0, seq: 0, snap: null, snapId: 0, clock: 0, boot: null };
  const WORKER = '(' + function () {
    let engine = null, battles = null, snap = null;
    const cancelled = new Set();
    let nextTick = null;
    const tickCh = typeof MessageChannel === 'function' ? new MessageChannel() : null;
    if (tickCh) tickCh.port1.onmessage = () => { const fn = nextTick; nextTick = null; if (fn) fn(); };
    const schedule = (fn) => { if (tickCh) { nextTick = fn; tickCh.port2.postMessage(0); } else setTimeout(fn, 0); };
    self.onmessage = async (e) => {
      const m = e.data;
      try {
        if (m.type === 'cancel') {
          if (m.target != null) { cancelled.add(m.target); if (cancelled.size > 64) cancelled.clear(); }
          return;
        }
        if (m.type === 'boot') {
          if (m.swift) self.SpiderSwift = (0, eval)(m.swift);
          const Engine = (0, eval)('(' + m.core + ')')(), Battle = (0, eval)('(' + m.battle + ')')();
          const booted = Engine.boot(m.src, m.lang || '', { lang: 'zh-Hans' });
          engine = Engine.createEngine(booted);
          battles = Battle.createBattles(booted);
          engine.onLoad(battles.reset);
          if (m.clock != null) engine.setClock(m.clock);
          self.postMessage({ id: m.id, ok: true });
        } else if (m.type === 'ug') {
          if (m.clock != null) engine.setClock(m.clock);
          if (m.snap != null) {snap=m.snap;engine.loadSave(snap);}
          const value=m.task.activity==='factory'?battles.candyReplay(m.task):await engine.runUGTrial(m.task);
          self.postMessage({id:m.id,ok:true,value});
        } else if (m.type === 'runs') {
          if (m.clock != null) engine.setClock(m.clock);
          if (m.snap != null) { snap = m.snap; engine.loadSave(snap); }
          const list = m.list || [], out = [];
          let i = 0;
          const chunk = () => {
            try {
              if (cancelled.has(m.id)) { cancelled.delete(m.id); self.postMessage({ id: m.id, ok: true, cancelled: true, out }); return; }
              const end = Math.min(list.length, i + 4);
              for (; i < end; i++) out.push(battles.runOnce(Object.assign({}, list[i], { snap })));
              if (i < list.length) schedule(chunk);
              else { cancelled.delete(m.id); self.postMessage({ id: m.id, ok: true, out }); }
            } catch (err) { cancelled.delete(m.id); self.postMessage({ id: m.id, ok: false, error: String((err && err.message) || err) }); }
          };
          chunk();
        }
      } catch (err) { self.postMessage({ id: m.id, ok: false, error: String((err && err.message) || err) }); }
    };
  } + ')()';
  function poolSize(want) {
    const hc = (self.navigator && self.navigator.hardwareConcurrency) || 4;
    return Math.max(1, Math.min(hc - 1, want === true ? hc : Math.floor(+want) || hc));
  }
  // 一直不回话的 Worker（卡住、被浏览器停掉）按失败算，退回单线程
  function ask(s, msg, ms) {
    return new Promise((resolve) => {
      const id = ++P.seq;
      const timer = setTimeout(() => { s.wait.delete(id); s.dead = true; try { s.w.terminate(); } catch (e) { /* ignore */ } resolve({ ok: false }); }, ms);
      s.wait.set(id, (r) => { clearTimeout(timer); resolve(r); });
      s.w.postMessage(Object.assign({ id }, msg));
    });
  }
  function kill() {
    clearTimeout(P.timer);
    if (P.ws) {
      P.ws.forEach((s) => {
        s.dead = true;
        for (const f of s.wait.values()) f({ ok: false });
        s.wait.clear();
        try { s.w.terminate(); } catch (e) { /* ignore */ }
      });
    }
    P.ws = null;
    if (P.url) { try { URL.revokeObjectURL(P.url); } catch (e) { /* ignore */ } P.url = ''; }
  }
  function spawn(n) {
    if (P.ws && P.ws.length !== n) kill();
    if (P.ws || P.broken || Date.now() < P.brokenUntil) return P.ws;
    if (n < 2) return null;
    if (typeof Worker !== 'function' || !P.boot || !self.PCCEngineFactory || !self.PCCBattleFactory) { P.broken = true; return null; }
    try {
      const url = URL.createObjectURL(new Blob([WORKER], { type: 'text/javascript' }));
      P.url = url;
      P.ws = [];
      for (let i = 0; i < n; i++) {
        const s = { w: new Worker(url), wait: new Map(), snapId: 0, clock: P.clock, dead: false };
        s.w.onmessage = (e) => { const f = s.wait.get(e.data.id); if (f) { s.wait.delete(e.data.id); f(e.data); } };
        s.w.onerror = () => { s.dead = true; for (const f of s.wait.values()) f({ ok: false }); s.wait.clear(); try { s.w.terminate(); } catch (e) { /* ignore */ } };
        s.ready = ask(s, { type: 'boot', swift: self.SpiderSwift?.source, core: String(self.PCCEngineFactory), battle: String(self.PCCBattleFactory), src: P.boot.src, lang:P.boot.lang, clock: P.clock }, 60000);
        P.ws.push(s);
      }
    } catch (e) { kill(); P.broken = true; }
    return P.ws;
  }
  /* 给 best() 用的 runMany：没有可用的 Worker 时返回 null（best() 自己单线程跑） */
  function pool(job, want) {
    if (!spawn(poolSize(want))) return null;
    const local = async (list, snap) => {
      const B = fights(), out = [];
      for (const s of list) { if (job.cancelled) break; out.push(B.runOnce(Object.assign({}, s, { snap }))); if (out.length % 4 === 0) await breathe(); }
      return out;
    };
    return async (list, snap) => {
      clearTimeout(P.timer);
      if (job.cancelled) return [];
      if (!P.ws && !P.broken && Date.now() >= P.brokenUntil) spawn(poolSize(want));
      if (P.broken || Date.now() < P.brokenUntil || !P.ws) return local(list, snap);
      if (snap !== P.snap) { P.snap = snap; P.snapId++; }
      const live = [];
      for (const s of P.ws) { const r = await s.ready; if (job.cancelled) return []; if (r.ok && !s.dead) live.push(s); }
      if (live.length < 2) { kill(); P.brokenUntil = Date.now() + POOL_COOLDOWN; return local(list, snap); }
      // 轮询步长分片：避免慢队全落到同一个 Worker 造成木桶效应
      const buckets = live.map(() => []);
      const idxMap = live.map(() => []);
      for (let idx = 0; idx < list.length; idx++) {
        const bi = idx % live.length;
        buckets[bi].push(list[idx]);
        idxMap[bi].push(idx);
      }
      const sentIds = [];
      const onCancel = () => {
        // 协作式取消：通知 Worker 停下当前分片，保留已启动的引擎副本避免下次重建开销
        for (const x of sentIds) { try { x.s.w.postMessage({ type: 'cancel', target: x.id }); } catch (e) { /* ignore */ } }
      };
      job.onCancel = onCancel;
      let parts;
      try {
        parts = await Promise.all(live.map((s, i) => {
          const part = buckets[i];
          if (!part.length) return [];
          const msg = { type: 'runs', list: part };
          if (s.snapId !== P.snapId) { msg.snap = snap; s.snapId = P.snapId; }
          if (s.clock !== P.clock) { msg.clock = P.clock; s.clock = P.clock; }
          const reqId = P.seq + 1;
          sentIds.push({ s, id: reqId });
          return ask(s, msg, 120000).then((r) => (r.ok ? r.out : null));
        }));
      } finally {
        if (job.onCancel === onCancel) job.onCancel = null;
      }
      if (job.cancelled) return [];
      if (parts.some((x) => !x)) { kill(); P.brokenUntil = Date.now() + POOL_COOLDOWN; return local(list, snap); }
      P.timer = setTimeout(kill, POOL_IDLE);
      const out = new Array(list.length);
      for (let bi = 0; bi < parts.length; bi++) {
        const res = parts[bi], idxs = idxMap[bi];
        for (let j = 0; j < res.length; j++) out[idxs[j]] = res[j];
      }
      return out;
    };
  }

  /* 与已有战斗线程复用沙盒副本。每个线程一次接一趟，长短任务动态均衡，按输入序号回填。
     工作线程超时、禁用或单次失败时回到本地，不重复并发启动另一批。 */
  // 同速先后手在首次运行和连续重放间可能不同。按同一份存档和时钟单独启动一个副本核对。
  async function independentTrip80(task,raw,clock,job,parallel){
    if(job.cancelled)throw Error('已停止规划');
    if(parallel&&typeof Worker==='function'&&P.boot&&self.PCCEngineFactory&&self.PCCBattleFactory){
      let url,w;
      try{
        url=URL.createObjectURL(new Blob([WORKER],{type:'text/javascript'}));
        w=new Worker(url);
        const s={w,wait:new Map()};
        w.onmessage=e=>{const done=s.wait.get(e.data.id);if(done)done(e.data);};
        const abort=()=>{for(const done of s.wait.values())done({ok:false});s.wait.clear();};
        w.onerror=abort;job.onCancel=abort;
        const ready=await ask(s,{type:'boot',swift:self.SpiderSwift?.source,core:String(self.PCCEngineFactory),battle:String(self.PCCBattleFactory),
          src:P.boot.src,lang:P.boot.lang,clock},15000);
        if(ready.ok&&!job.cancelled){
          const result=await ask(s,{type:'ug',task,snap:raw,clock},30000);
          if(result.ok)return result.value;
        }
      }catch(e){/* 本机不支持独立线程时用沙盒内新副本。 */}
      finally{job.onCancel=null;w?.terminate();if(url)URL.revokeObjectURL(url);}
    }
    if(job.cancelled)throw Error('已停止规划');
    const other=Engine.createEngine(Engine.boot(P.boot.src,P.boot.lang||'',{lang:'zh-Hans'}));
    other.setClock(clock);other.loadSave(raw);
    return other.runUGTrial(task);
  }
  function undergroundIO(job, requested, progress) {
    const opts={cancelled:()=>job.cancelled,pause:breathe,progress};
    const max=poolSize(requested);
    opts.parallel=1;
    if(P.initialSave&&P.boot){
      const record=P.initialSave,clock=P.clock;
      opts.confirm80=task=>independentTrip80(task,record,clock,job,max>=2);
    }
    if(max<2 || !P.initialSave)return opts;
    const raw=P.initialSave;
    let stalled=false;
    opts.distribute=async(specs,onDone)=>{
      if(stalled||job.cancelled||!specs.length)return null;
      const ws=spawn(max);
      if(!ws){
        stalled=true;opts.parallel=1;opts.fallback=true;
        return null;
      }
      clearTimeout(P.timer);
      const cancel=()=>{if(ws===P.ws)kill();};
      job.onCancel=cancel;
      try{
        const ready=await Promise.all(ws.map(s=>s.ready));
        if(job.cancelled)throw Error('已取消地下计算');
        const live=ws.filter((s,i)=>!s.dead&&ready[i]?.ok);
        if(live.length<2)throw Error('计算线程不可用');
        if(P.snap!==raw){P.snap=raw;P.snapId++;}
        const snapId=P.snapId, clock=P.clock, out=Array(specs.length);
        let next=0, done=0, failed=false;
        opts.parallel=live.length;
        async function lane(s) {
          while(!failed&&!job.cancelled&&next<specs.length) {
            const index=next++, m={type:'ug',task:specs[index]};
            if(s.snapId!==snapId)m.snap=raw;
            if(s.clock!==clock)m.clock=clock;
            let result;
            try {result=await ask(s,m,30000);}
            catch {failed=true;return;}
            if(!result?.ok||!Number.isSafeInteger(result.value?.floors)) {failed=true;return;}
            s.snapId=snapId;s.clock=clock;
            out[index]=result.value;
            done++;if(onDone)onDone(done);
          }
        }
        await Promise.all(live.slice(0,specs.length).map(lane));
        if(failed||done!==specs.length||job.cancelled)throw Error('未完成所有计算');
        P.timer=setTimeout(kill,120000);
        return out;
      } catch(e) {
        if(ws===P.ws)kill();
        if(job.cancelled)throw Error('已取消地下计算');
        P.brokenUntil=Date.now()+POOL_COOLDOWN;stalled=true;opts.parallel=1;opts.fallback=true;
        return null;
      } finally { if(job.onCancel===cancel)job.onCancel=null; }
    };
    return opts;
  }

  const handlers = {
    boot(a) {
      booted = Engine.boot(a.src, a.lang || '', { lang: 'zh-Hans' });
      kill();
      Object.assign(P, { boot: { src: a.src, lang:a.lang||'' }, initialSave:null, broken: false, brokenUntil: 0, snap: null });
      data = Engine.extract(booted, { bundle: a.bundle || '', at: new Date().toISOString().slice(0, 10) });
      // extract() 完成后不再需要主沙盒保留多 MB 源码字符串
      booted.src = '';
      engine = Engine.createEngine(booted);
      battles = Battle ? Battle.createBattles(booted) : null;
      if (battles) engine.onLoad(battles.reset);
      world = World ? World.createWorld(booted) : null;
      if (world) engine.onLoad(world.reset);
      tasks = Tasks ? Tasks.createTasks(booted) : null;
      if (tasks) engine.onLoad(tasks.reset);
      challenges=self.PCCChallenges?.create(booted,battles,tasks);
      return { version: data.build.version, bundle: data.build.bundle, seedsOk: data.seedsOk };
    },
    data() { if (!data) throw new Error('引擎还没启动'); return data; },
    load(a) { const E = need(); if (a.clock != null) { P.clock = a.clock; E.setClock(a.clock); } const loaded=E.loadSave(a.save);P.initialSave=a.save;return loaded; },
    /* 页面校准好的游戏时钟偏移（毫秒） */
    clock(a) { P.clock = a.offset; return need().setClock(a.offset); },
    advise(a) { return need().advise(a.theme, a.exclude, a.prefer, a.pool); },
    selfcheck() { return need().selfcheck(); },
    gemPools() { return need().gemPools(); },
    // 使用当前存档副本验证同种重复、跨区、寄养、交换等限制。只调用查询接口。
    megaCheck() {
      need();
      const { Game: G, Mega: M } = booted.ns;
      if (!M?.why || !M?.unwhy) return null;
      const out = [];
      for (const mon of G.S.mons || []) {
        const shiny = !!mon.shiny;
        if (M.byMega[mon.id]) {
          out.push([mon.uid, 'back', M.homeOf?'当前版本不支持手动取回':M.unwhy(mon) || '']);
        } else for (const stone of M.gemsFor(mon.id)) {
          if (M.ready(stone.key, shiny)) out.push([mon.uid, stone.key, M.why(mon, stone.key, shiny) || '']);
        }
      }
      return out;
    },
    dryHatch(a) { return need().dryHatch(a.uid); },
    /* 地下洞窟：跑 runs 次。a.at 给了就用带种子的重放：第 i 次的种子编号是 a.at + i（同主题同编号 = 同一个种子） */
    async simulate(a, job, progress) {
      const E = need(), out = [];
      for (let i = 0; i < a.runs && !job.cancelled; i++) {
        const k = a.at != null ? a.at + i : null;
        const r = await E.simulate(a.uids, a.theme, a.from, k != null ? E.seedOf(a.theme, k, a.salt) : null);
        if (k != null) r.k = k;
        out.push(r);
        progress(r);
        await breathe();
      }
      return { runs: out, cancelled: job.cancelled };
    },
    /* 地下洞窟：使用本地序号 s.under.n 进行推演 */
    async underCompare(a, job, progress) {
      const tp=throttleProgress(progress,160);
      try{return await need().compareStarts(a,undergroundIO(job,a.pool,tp));}
      finally{tp.flush();}
    },
    async floorReview(a, job, progress) {
      const tp = throttleProgress(progress, 120);
      try {return await need().floorReview(a, undergroundIO(job,a.pool,tp));}
      finally{tp.flush();}
    },
    async underExact(a, job, progress) {
      const e=need();
      if(a.blocked72?.length){
        const members=a.uids.map(uid=>booted.ns.Game.getMon(uid));
        return e.runUGTrial({members,theme:a.theme,from:a.from,seq:a.runN,blocked:a.blocked72});
      }
      const r=await e.exactSimulate(a.uids,a.theme,a.from,a.runN);
      if(a.reviewCount&&!job.cancelled){
        r.review=await e.floorReview({uids:a.uids,theme:a.theme,from:a.from,count:a.reviewCount},
          undergroundIO(job,a.poolCount,progress));
      }
      return r;
    },
    /* 地下洞窟：使用本地序号 s.under.n 进行搜队与选起点 */
    async underExactSearch(a, job, progress) {
      const tp = throttleProgress(progress, 150);
      try {
        const e=need(), result=await e.underExactSearch(a,undergroundIO(job,a.poolCount,tp));
        if(!result.cancelled&&!job.cancelled&&result.best&&result.team?.length===3&&a.reviewCount){
          result.best.review=await e.floorReview({uids:result.team,theme:a.theme,from:result.best.from,count:a.reviewCount},
            undergroundIO(job,a.poolCount,x=>tp({review:x.used,reviewTotal:x.total})));
        }
        return result;
      }
      finally { tp.flush(); }
    },
    /* 地下洞窟：在固定预算里找更好的三人组（engine-core.js › underSearch） */
    async underSearch(a, job, progress) {
      const tp = throttleProgress(progress, 150);
      try { return await need().underSearch(a, { cancelled: () => job.cancelled, progress: tp, pause: breathe }); }
      finally { tp.flush(); }
    },
    /* 每日整体规划：把今天剩下的趟次当成一个整体，按晶洞价值分配队伍与出发层（engine-core.js › underPlan） */
    async underPlan(a, job, progress) {
      const tp = throttleProgress(progress, 210);
      const io=undergroundIO(job,a.pool,tp);
      try {
        const result=await need().exactPlan(a,io);
        return {...result,parallel:io.parallel,fallback:!!io.fallback};
      }
      finally { tp.flush(); }
    },
    /* 地下洞窟：仅测算当前队伍的各可选起点与推荐层数（engine-core.js › underStarts） */
    async underStarts(a, job, progress) {
      const tp = throttleProgress(progress, 150);
      try { return await need().underStarts(a, { cancelled: () => job.cancelled, progress: tp, pause: breathe }); }
      finally { tp.flush(); }
    },
    /* 对战：概览 / 重放某个挑战 N 次 / 找最强队伍。a.fast === false：重放不加速（engine-battle.js › attempt） */
    battleOverview() { return fights().overview(); },
    async battleRun(a, job, progress) {
      const B = fights(), runs = [];
      const baseSpec = Object.assign({}, a.spec, a.fast === false ? { fast: false } : {}, a.noBuffs ? { noBuffs: true } : {});
      if (a.tag === 'sim' && Array.isArray(baseSpec.team) && !B.legalTeam(baseSpec, baseSpec.team)) {
        throw new Error('所选队伍不符合挑战条件，请检查队员是否可用、同种与超级形态限制，以及精英传说战的传说名额。');
      }
      const baseSeed = a.seed != null ? (a.seed >>> 0) : null;
      const minAdaptive = Math.min(16, a.runs);
      let early = false;
      const runMany = a.pool && !a.adaptive && a.runs >= 8 ? pool(job, a.pool) : null;
      if (runMany) {
        const list = [];
        for (let i = 0; i < a.runs; i++) list.push(baseSeed != null ? Object.assign({}, baseSpec, { seed: (baseSeed + Math.imul(i + 1, 2654435761)) >>> 0 }) : baseSpec);
        const got = await runMany(list, booted.getSnap ? booted.getSnap() : JSON.stringify(booted.ns.Game.S));
        for (const r of got) runs.push(r);
        if (runs.length) progress(B.summarize(runs));
        return { summary: B.summarize(runs), team: B.teamFor(a.spec), cancelled: job.cancelled, early: false };
      }
      const tp = throttleProgress(progress, 150);
      try {
        for (let i = 0; i < a.runs && !job.cancelled; i++) {
          const s0 = baseSeed != null ? Object.assign({}, baseSpec, { seed: (baseSeed + Math.imul(i + 1, 2654435761)) >>> 0 }) : baseSpec;
          runs.push(B.runOnce(s0));
          if (i % 4 === 3 || i === a.runs - 1 || perfNow() - sliceAt >= 12) {
            const sum = B.summarize(runs);
            tp(sum);
            if (a.adaptive && runs.length >= minAdaptive && typeof sum.lo === 'number' && typeof sum.hi === 'number' && (sum.hi - sum.lo) <= 0.12) {
              early = true;
              break;
            }
            await breathe();
          }
        }
      } finally {
        tp.flush();
      }
      return { summary: B.summarize(runs), team: B.teamFor(a.spec), cancelled: job.cancelled, early };
    },
    async battleBest(a, job, progress) {
      const B = fights();
      const spec = a.fast === false ? Object.assign({}, a.spec, { fast: false }) : a.spec;
      const tp = throttleProgress(progress, 150);
      let out;
      try {
        out = await B.best(spec, { fastMin59:a.fastMin59,eliteN:a.eliteN,eliteForms:a.eliteForms,runs: a.runs, confirm: a.confirm, deep: a.deep, moves: a.moves, ms: a.ms, budget: a.budget, seed: a.seed, off: a.off, teams: a.teams, time: !!a.time, pool: a.pre, noCurrent: !!a.noCurrent },
          { pause: breathe, cancelled: () => job.cancelled, progress: tp, runMany: a.pool ? pool(job, a.pool) : null });
      } finally {
        tp.flush();
      }
      const mons = (team) => team.map((u) => B.brief(u)).filter(Boolean);
      return Object.assign(out, {
        workers: typeof P !== 'undefined' && P.ws && !P.broken ? P.ws.length : 0,
        best: out.best && Object.assign(out.best, { mons: mons(out.best.team) }),
        current: out.current && Object.assign(out.current, { mons: mons(out.current.team) }),
      });
    },
    /* 世界信息：哪里出什么、图鉴、天气、收益、伙伴、建议 */
    upPlan(a,job,progress){
      const tp=throttleProgress(progress,130);
      return map().upPlan(a,{pause:breathe,cancelled:()=>job.cancelled,progress:tp}).finally(()=>tp.flush());
    },
    roadOptions(){return map().roadOptions();},
    upCandy(a){return map().bonusCandy(a,jobs2().xpChoices);},
    coolRoutes(a,job) {return map().coolRoutes(a,{pause:breathe,cancelled:()=>job.cancelled});},
    farmGuide(a) {return map().farmGuide(a);},
    wildGuide(a) { return map().wildGuide(a); },
    stoneGuide(a) { return map().stoneGuide(a); },
    worldAtlas() { return map().atlas(); },
    worldHere(a) { return map().here(a.ch); },
    worldDex(a) { return map().dex(a.region); },
    worldSpecies(a) { return map().species(a.id); },
    worldForecast(a) { return map().forecast(a.ch, a.hours); },
    worldLoops() { return map().loopList(); },
    worldTips() { return map().tips(); },
    async worldFarm(a, job, progress) {
      const Wd = map(), out = [];
      for (const item of a.list) {
        if (job.cancelled) break;
        const r = Object.assign({ key: item.key }, Wd.farm({ loops: item.loops, minutes: a.minutes }));
        out.push(r);
        progress(r);
        await breathe();
      }
      return { list: out, cancelled: job.cancelled };
    },
    /* 整个地区收益最高的循环 + 队伍（队伍候补和合规检查借对战模块的） */
    async worldFarmBest(a, job, progress) {
      const Wd = map(), B = fights();
      const tp = throttleProgress(progress, 150);
      try {
        return await Wd.farmBest(a, { cancelled: () => job.cancelled, progress: tp, pause: breathe, optimizer: (spec) => B.optimizer(spec), legal: (spec, team) => B.legalTeam(spec, team) });
      } finally {
        tp.flush();
      }
    },
    /* 自动流程：狩猎计划、等级上限、每日活动、糖果工厂的队伍、对战塔 */
    worldHunt(a) { return map().huntPlan(a); },
    worldHuntList(a) { return map().huntList(a.region, a.shiny); },
    worldLoot() { return map().lootPlan(); },
    worldAppar() { return map().apparitions(); },
    worldForms() { return map().forms(); },
    worldShinyRank() { return map().shinyRank(); },
    worldBuddy(a) { return map().buddyPlan(a); },
    taskTowerShop() { return jobs2().towerShop(); },
    trainPlan(a) { return jobs2().trainPlan(a); },
    taskLevels(a) { return jobs2().levels(a.uids); },
    taskCandyLevel(a) { return jobs2().candyLevel(a.uid, a.goal, a.max); },
    taskXpSpan(a) { return jobs2().xpSpan(a.list); },
    challengeInfo() {need();return challenges.metadata();},
    async challengePlan(a,job,progress){
      need();const tp=throttleProgress(progress,170),io=undergroundIO(job,a.kind==='factory'?a.workers:1,tp);
      try{
        const r=await (a.kind==='factory'?challenges.factory(a,io):challenges.block(a,io));
        return {...r,parallel:io.parallel||1,fallback:!!io.fallback};
      }finally{tp.flush();}
    },
    taskPrizes() { return jobs2().prizes(); },
    taskDaily() { return jobs2().daily(); },
    taskCandyTeam(a) { return jobs2().candyTeam(a.type, a.exclude, a.prefer); },
    taskTower() { return jobs2().towerRun(); },
    /* 一键托管的情报合并查询：一次 RPC 返回多块数据，省去 8–9 次 MessagePort 往返 */
    hostLook(a) {
      const Wd = map(), Tk = jobs2();
      const all = Wd.huntList('all', false);
      const scope = a.dexRegion && a.dexRegion !== 'all' ? Wd.huntList(a.dexRegion, false) : null;
      return {
        tips: Wd.tips(),
        daily: Tk.daily(),
        all,
        scope,
        levels: a.levelUids ? Tk.levels(a.levelUids) : null,
        ov: a.needElite ? fights().overview() : null,
        loot: a.needLoot ? Wd.lootPlan() : null,
        shiny: a.needShiny ? Wd.huntList('all', true) : null,
        appar: a.needAppar ? Wd.apparitions() : null,
      };
    },
    cancel(a) {
      for (const [id, job] of jobs) {
        if (a.all || id === a.job || (a.tag && job.tag === a.tag)) {
          job.cancelled = true;
          if (job.onCancel) { try { job.onCancel(); } catch (e) { /* ignore */ } }
        }
      }
      return true;
    },
  };

  /* 双通道调度：
   *   · 快查询通道（纯 onCopy 只读查询）：只需等正在进行的 boot/load 完成即可立刻响应，不被长达数分钟的搜队/深优阻塞；
   *   · 重计算通道（boot/load/clock 及异步模拟搜索）：串行执行，避免共享的游戏副本状态（timers/RNG/awayMons）并发交错。 */
  const FAST_CMDS = new Set([
    'data', 'battleOverview', 'worldAtlas', 'worldHere', 'worldDex', 'worldSpecies',
    'worldForecast', 'worldLoops', 'worldTips', 'worldHunt', 'worldHuntList',
    'worldLoot', 'worldAppar', 'worldForms', 'worldShinyRank', 'taskTowerShop',
    'taskLevels', 'taskDaily', 'taskXpSpan', 'hostLook',
  ]);
  let queue = Promise.resolve();
  let stateReady = Promise.resolve();
  let heavyPending = 0;
  let loadedOnce = false;
  // 只在串行队头有真实进度或交接时给尚未执行的请求续时。队头停住后不会有定时空心跳。
  const waiting = new Set();
  const QUEUE_PULSE_MS = 15000;
  let nextQueuePulse = 0;
  function signalQueue() {
    if (!waiting.size) return;
    const now = perfNow();
    if (now < nextQueuePulse) return;
    nextQueuePulse = now + QUEUE_PULSE_MS;
    port.postMessage({ queuePulse: [...waiting] });
  }
  function onMessage(event) {
    const msg = event.data || {};
    const fn = handlers[msg.cmd];
    if (!fn) { port.postMessage({ id: msg.id, ok: false, error: '未知指令 ' + msg.cmd }); return; }
    if (msg.cmd === 'cancel') {
      try { port.postMessage({ id: msg.id, ok: true, result: fn(msg.args || {}) }); }
      catch (e) { port.postMessage({ id: msg.id, ok: false, error: String((e && e.message) || e) }); }
      return;
    }
    const job = { cancelled: false, tag: (msg.args && msg.args.tag) || '', onCancel: null };
    jobs.set(msg.id, job);
    const isStateCmd = msg.cmd === 'boot' || msg.cmd === 'load' || msg.cmd === 'clock';
    const fast = FAST_CMDS.has(msg.cmd);
    const isHeavy = !fast && !isStateCmd;
    const queuedAt = perfNow();
    waiting.add(msg.id);
    const release = () => {
      if (jobs.delete(msg.id) && isHeavy) heavyPending--;
    };
    // 排队时取消立即回执；已经串进 Promise 链的占位随后只会跳过。
    job.onCancel = () => {
      if (!waiting.delete(msg.id)) return;
      release();
      port.postMessage({ id: msg.id, ok: true, result: { cancelled: true } });
    };
    const run = async () => {
      if (!waiting.delete(msg.id)) return;
      job.onCancel = null;
      try {
        // 长时间等待后，执行阶段从领取任务时独立计算空闲超时。
        if (perfNow() - queuedAt >= QUEUE_PULSE_MS) port.postMessage({ queuePulse: [msg.id] });
        const result = await fn(msg.args || {}, job, (p) => {
          if (job.cancelled || !jobs.has(msg.id)) return;
          port.postMessage({ id: msg.id, progress: p });
          if (!fast) signalQueue();
        });
        if (msg.cmd === 'load') loadedOnce = true;
        port.postMessage({ id: msg.id, ok: true, result });
      } catch (e) {
        port.postMessage({ id: msg.id, ok: false, error: String((e && e.message) || e) });
      } finally {
        release();
        if (!fast) signalQueue();
      }
    };
    if (fast) {
      stateReady.then(run, run);
      return;
    }
    if (isHeavy) heavyPending++;
    queue = queue.then(run, run);
    // 仅在首次 boot/load 或当前无重计算排队时更新 stateReady，避免搜队期间增量 sync() 队头阻塞 FAST_CMDS
    if (msg.cmd === 'boot' || (isStateCmd && (!loadedOnce || heavyPending === 0))) stateReady = queue;
  }

  const expectedToken = (self.__PCC_TOKEN || (self.location && self.location.hash ? self.location.hash.slice(1) : '')) || '';
  self.addEventListener('message', (event) => {
    if (port || event.source !== self.parent || !event.data || event.data.type !== 'pcc-port' || !event.ports || !event.ports[0]) return;
    if (!expectedToken || event.data.token !== expectedToken) return;
    port = event.ports[0];
    port.onmessage = onMessage;
    port.postMessage({ hello: Engine.VERSION });
  });
})();
