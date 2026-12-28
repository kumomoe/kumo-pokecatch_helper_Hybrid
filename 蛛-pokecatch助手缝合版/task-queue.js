// 战斗任务：每打完一场，从上往下找第一个「现在能做」的任务。各任务自己提供状态和开始、暂停，这里只负责问和切换。
// 任务的接口：state() 返回 { ready, running, waiting, done, note }，waiting 是开着但在干等天气或时段；start()；pause() 在打完当前这场后停下；resume()（可省略）
// 不占用战斗的在「后台任务」里，接口是 background、state() 返回 { on, note }、set(on)，出错时返回原因
(() => {
  'use strict';
  const KEY = 'spiderTaskQueueV1', DWELL = 120000, HOUR = 3600000;
  const TASKS = { daily: '一键日常', titan: '传说超级团体战', arceus: '阿尔宙斯', road: '路闪', mega: 'Mega 石', sweep: '一键扫荡', quest: '任务道具', rotom: '洛托姆', loop: '定点循环' };
  const DAILY = { bloc: '方块首领', candy: '糖果工厂', raid: '每日团闪' }, BACK = ['mine', 'egg', 'trade', 'tradeList', 'berry'];
  // 每日团闪借谁的：先借绿心、直接借最强的、不借
  const BORROW = ['hearts', 'best', 'none'];
  const hooks = globalThis.SpiderTaskHooks ||= {};
  let config = { on: false, order: Object.keys(TASKS), use: {}, daily: { bloc: true, candy: true, raid: true }, borrow: 'hearts', account: '' };
  let current = '', startedAt = 0, note = '', switching = false, loaded = false;
  // armed：需要先在一旁等的任务（路闪），已经让它等着了；paused：打到一半让出来的
  const paused = new Set(), armed = new Set();
  // adopt：刷新前正在做的，刷新后它会自己接上；failed：没开始成功的，过两分钟再试；idleAt、waitAt：从什么时候起停着、干等着
  let adopt = '', adoptAt = Date.now(), sweepLeft = null, idleAt = 0, waitAt = 0;
  // byHand：玩家按停的那几项
  const failed = new Map(), byHand = new Set();
  const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
  const stateOf = key => key === 'road' && (!hooks.road || safe(() => hooks.road.state().off, false)) ? { note: '先到「路闪」页打开路闪预测' } : hooks[key] ? safe(() => hooks[key].state(), null) || { note: '暂时读不到' } : { note: '还没载入' };
  const save = () => chrome.storage.local.set({ [KEY]: { ...config, doing: config.on ? current || adopt : '' } }).catch(() => {});
  // 新加的任务排在它平常的位置，不打乱玩家拖好的顺序
  function orderOf(saved) {
    const names = Object.keys(TASKS);
    for (const [at, key] of names.entries()) if (!saved.includes(key)) saved.splice(at ? saved.indexOf(names[at - 1]) + 1 : 0, 0, key);
    return saved;
  }
  const merge = saved => ({
    on: saved?.on === true, account: typeof saved?.account === 'string' ? saved.account : '',
    order: orderOf(Array.isArray(saved?.order) ? [...new Set(saved.order)].filter(key => TASKS[key]) : []),
    use: Object.fromEntries(Object.keys(TASKS).map(key => [key, saved?.use?.[key] === true])),
    daily: Object.fromEntries(Object.keys(DAILY).map(key => [key, saved?.daily?.[key] !== false])), borrow: BORROW.includes(saved?.borrow) ? saved.borrow : saved?.hearts === false ? 'best' : 'hearts',
  });

  /* ---------- 一键日常：只打点亮的。方块首领马上有结果、不占用战斗，和别的同时打；糖果工厂打完再打每日团闪（最费时间） ---------- */
  let seq = 0, dailyState = null, dailyNote = '', dailyStop = '', dailyStopAt = 0;
  // dailyAuto：玩家点了「现在就打」，按点亮的一项接一项打完
  let dailyAuto = false, dailyBusy = false, dailyIdleAt = 0;
  let hint = '', hintAt = 0;
  const stopDaily = text => { dailyStop = text; dailyStopAt = Date.now(); };
  // 方块首领自己一条线：出了错只停它，不耽误糖果和团闪
  let blocBusy = false, blocStop = '', blocStopAt = 0;
  const blocReady = () => config.daily.bloc && !blocStop && !!dailyState?.ready && fightable(dailyState.bloc);
  async function simTeam(key) { dailyNote = '正在给' + DAILY[key] + '配队'; try { await globalThis.SpiderSimTeam(key); await readDaily(); } finally { dailyNote = ''; } }
  const ask = op => new Promise(resolve => {
    const id = ++seq, done = event => { const reply = JSON.parse(event.detail); if (reply.id === id) { finish(reply); } };
    const finish = reply => { clearTimeout(timer); document.removeEventListener('spider-daily-result', done); resolve(reply); };
    const timer = setTimeout(() => finish({ error: '游戏没有回应' }), 4000);
    document.addEventListener('spider-daily-result', done);
    document.dispatchEvent(new CustomEvent('spider-daily-request', { detail: JSON.stringify({ id, op }) }));
  });
  const leftOf = part => part && !part.why;
  // 没选队伍、有队员在外面都不要紧：开打前会先模拟一支现在能上的队伍放进去
  const fightable = part => part && (!part.why || part.why === 'team' || part.why === 'away');
  const raidNow = () => globalThis.SpiderDailyRaid.state();
  const say = text => { hint = text; hintAt = Date.now(); };
  hooks.daily = {
    name: TASKS.daily,
    state() {
      const s = dailyState;
      // 出过错就先停着，一小时后再试
      if (dailyStop && Date.now() - dailyStopAt > HOUR) dailyStop = '';
      if (blocStop && Date.now() - blocStopAt > HOUR) blocStop = '';
      if (!s) return { note: '正在读取今天的次数' };
      const { daily: lit } = config, raid = raidNow(), candy = s.candy.why === 'running', running = candy || raid.running;
      const wants = lit.candy && fightable(s.candy) || lit.raid && raid.ready, bloc = lit.bloc && fightable(s.bloc), none = !Object.values(lit).some(Boolean);
      return {
        running, ready: !dailyStop && !!(running || (s.ready && wants)), done: !none && !running && !wants && !bloc && !blocBusy, quick: blocBusy || blocReady(),
        note: candy ? '糖果工厂第 ' + s.candy.floor + ' 层' : raid.running ? '每日团闪 ' + raid.note : dailyStop || (Date.now() - hintAt < 15000 ? hint : '') || (none ? '先点亮要打的' : dailyNote || blocStop),
      };
    },
    async start() {
      dailyStop = '';
      // 每次都按最新的来：刚选好队伍、刚进游戏时，手上的可能是旧的
      for (let tries = 0; tries < 6; tries++) {
        await readDaily();
        await globalThis.SpiderDailyRaid.refresh();
        if (dailyState && dailyState.candy.why !== 'day' && dailyState.bloc.why !== 'day') break;
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
      const { daily: lit } = config;
      if (lit.candy && fightable(dailyState?.candy)) {
        await simTeam('candy');
        const result = leftOf(dailyState?.candy) ? await ask('candy') : { error: '糖果工厂：' + (dailyState?.candy?.text || '现在配不出能上的队伍') };
        if (result.error) stopDaily(result.error);
      } else if (lit.raid && dailyState?.ready && dailyState.candy.why !== 'running' && raidNow().ready) {
        const result = await globalThis.SpiderDailyRaid.start({ borrow: config.borrow });
        if (result.error) stopDaily('每日团闪：' + result.error);
      }
      await readDaily();
    },
    // 方块首领：配好队把今天的次数一口气打完。糖果工厂、别的任务正打着也不影响
    async quick() {
      if (blocBusy || !blocReady()) return;
      blocBusy = true;
      const fail = text => { blocStop = text; blocStopAt = Date.now(); log(text); };
      try {
        await simTeam('bloc');
        if (!leftOf(dailyState?.bloc)) return fail('方块首领：' + (dailyState?.bloc?.text || '现在打不了'));
        for (let i = 0; i < 9 && config.daily.bloc && leftOf(dailyState?.bloc); i++) {
          const result = await ask('bloc');
          // 结果不明就停下，不重复点
          if (!result.ok) return fail(result.error);
          await new Promise(resolve => setTimeout(resolve, 1500));
          await readDaily();
        }
      } finally { blocBusy = false; }
    },
    // 工厂中途离开等于这次作废，所以一定等它打完；团闪随时能离开，球数和保底游戏都记着
    async pause() {
      while (dailyState?.candy.why === 'running') await new Promise(resolve => setTimeout(resolve, 1000));
      if (raidNow().running) await globalThis.SpiderDailyRaid.leave();
    },
  };
  // 不开战斗任务，单独点「现在就打」
  async function dailyStep() {
    if (!dailyAuto || dailyBusy || config.on) return;
    const s = stateOf('daily');
    if (s.quick) { dailyIdleAt = 0; void hooks.daily.quick(); }
    if (s.running) { dailyIdleAt = 0; return; }
    if (s.ready) {
      dailyBusy = true; dailyIdleAt = 0;
      try { await hooks.daily.start(); } finally { dailyBusy = false; }
      return;
    }
    // 刚打完一项时状态会空一下，等满 15 秒还没得打才算完
    dailyIdleAt ||= Date.now();
    if (s.quick) dailyIdleAt = 0;
    else if (s.done || Date.now() - dailyIdleAt > 15000) { dailyAuto = false; dailyIdleAt = 0; }
  }
  async function readDaily() {
    const reply = await ask('state');
    if (reply.state) dailyState = reply.state;
  }

  /* ---------- 排队 ---------- */
  const active = () => config.order.filter(key => config.use[key]);
  // 关列表：让出战斗，待命的任务恢复成原来的样子
  function release() {
    const key = current;
    current = adopt = '';
    idleAt = waitAt = 0;
    failed.clear();
    paused.clear();
    const back = [...armed];
    armed.clear();
    byHand.clear();
    held = '';
    const rest = () => { for (const item of back) hooks[item]?.disarm?.(); };
    if (key && hooks[key]?.pause && !hooks[key].disarm) { note = '打完当前这一场就停'; void Promise.resolve(hooks[key].pause()).then(rest, rest).then(() => { if (!config.on && note === '打完当前这一场就停') note = ''; }); } else rest();
  }
  // 列表是在哪个存档里开的。换了存档就停，不拿那边的选择来刷这边
  const accountNow = () => { const trainer = globalThis.SpiderSave?.read()?.trainer; return trainer?.id == null ? '' : trainer.since + ':' + trainer.id; };
  function stop(reason) {
    config.on = false;
    globalThis.SpiderLog?.note('home', '战斗任务：' + reason);
    release();
    note = reason;
    void save();
  }
  // 刷新后先等原来在做的任务自己接上，免得当成玩家手动开的；它没有要接的，就照常挑任务
  function adopting() {
    const now = Date.now();
    if (!globalThis.SpiderSave?.read()?.adv || document.querySelector('.ti-go,.title-fx')) { adoptAt = now; note = '等待游戏载入'; return true; }
    if (stateOf(adopt).running) { current = adopt; adopt = ''; startedAt = now; note = ''; void save(); return false; }
    if (now - adoptAt > (adopt === 'sweep' && sweepLeft !== false ? 90000 : 12000)) { adopt = ''; note = ''; return false; }
    note = '等「' + TASKS[adopt] + '」接上…';
    return true;
  }
  const log = text => globalThis.SpiderLog?.note('home', '战斗任务：' + text);
  // 先让开：手上有在做的就停下它，写明在等什么
  let held = '';
  function hold(reason) {
    note = reason;
    if (held === reason) return;
    held = reason;
    log(reason);
    const key = current;
    current = '';
    idleAt = waitAt = 0;
    if (key && stateOf(key).running && hooks[key]?.pause) { switching = true; void Promise.resolve(hooks[key].pause()).catch(() => {}).then(() => { switching = false; }); }
  }
  async function step() {
    if (!config.on || switching) return;
    const account = accountNow();
    if (!account) return;
    if (!config.account) { config.account = account; void save(); }
    // 打开以后只有玩家能关：别的情况都是先等着，条件好了接着排
    if (config.account !== account) return hold('现在是另一个存档，换回来会接着排。要在这个存档里用，请关掉再打开');
    if (dailyState?.owner === false) { note = '这个存档正在别的标签页里玩，这里先不动'; return; }
    // 离线抓会自己刷新页面，抓完再继续
    if (globalThis.SpiderOffline?.busy()) { adopt ||= current || 'sweep'; adoptAt = Date.now(); note = '等离线抓结束…'; return; }
    // 路闪全自动开着却没点亮：两边会抢着换图，替玩家点亮，一起排
    if (!config.use.road && (stateOf('road').running || stateOf('road').waiting)) { config = { ...config, use: { ...config.use, road: true } }; log('路闪全自动开着，已替您点亮它一起排'); void save(); }
    const keys = active();
    for (const key of keys) if (key !== current && !armed.has(key) && hooks[key]?.arm) { hooks[key].arm(); armed.add(key); }
    if (adopt && adopting()) return;
    // 正在做的被玩家点灭了：打完手上这一场就停，不用等两分钟，马上换下一项
    if (current && !config.use[current]) {
      const key = current;
      current = '';
      idleAt = waitAt = 0;
      if (!stateOf(key).running || !hooks[key]?.pause) return;
      switching = true;
      note = '「' + TASKS[key] + '」点灭了，打完这一场就停';
      log(note);
      try { await hooks[key].pause(); } catch {} finally { switching = false; }
      return;
    }
    const states = Object.fromEntries(keys.map(key => [key, stateOf(key)]));
    // 不占用战斗、马上能做完的（打阿尔宙斯的护盾），不用等别的停下
    for (const key of keys) if (states[key].quick) void hooks[key].quick();
    const manual = Object.keys(TASKS).find(key => key !== current && stateOf(key).running);
    // 有别的任务在跑：点亮的直接当成正在做；没点亮的是玩家自己开的，等它停了再接着排
    if (manual && !config.use[manual]) return hold('您在做「' + TASKS[manual] + '」，等它停了再接着排');
    if (manual) { current = manual; startedAt = Date.now(); idleAt = waitAt = 0; held = note = ''; log('接着做「' + TASKS[manual] + '」'); void save(); return; }
    held = '';
    const now = states[current], at = Date.now();
    // 做完了但还没真正停下时先别松手，不然下一秒会把它当成玩家开的
    if (now && !now.running && (now.done || !now.ready)) { if (hooks[current]?.arm) hooks[current].arm(); paused.delete(current); current = ''; }
    // 正在做的干等着天气或时段：等满半分钟，下面有能做的就先让给它
    waitAt = current && now?.waiting ? waitAt || at : 0;
    const waited = waitAt && at - waitAt >= 30000;
    const able = key => !states[key].done && !(failed.get(key) > at) && (key === current && states[key].running ? !waited : states[key].ready);
    const best = keys.find(able) || (states[current]?.running ? current : '');
    if (!best) {
      note = keys.length ? keys.every(key => states[key].done) ? '列表里的都做完了' : '现在没有能做的，等条件满足' : '还没选任务';
      return;
    }
    if (best === current) {
      if (states[best].running || hooks[best].arm) { idleAt = 0; return; }
      // 自己停了（切走过页面、打完了一轮）但还能做：停满几秒就再开始
      idleAt ||= at;
      if (at - idleAt < 5000 || at - startedAt < 20000) return;
    }
    // 刚切换过的先做满两分钟，免得来回换图；路闪要赶场次，不受限
    else if (current && !waited && best !== 'road' && at - startedAt < DWELL) return;
    switching = true;
    idleAt = 0;
    try {
      if (current && current !== best) { note = '等「' + TASKS[current] + '」打完这一场，再换成「' + TASKS[best] + '」'; await hooks[current].pause(); paused.add(current); }
      if (!config.on) return;
      const reply = await (paused.delete(best) && hooks[best].resume ? hooks[best].resume() : hooks[best].start());
      if (reply?.error) throw Error(reply.error);
      if (current !== best) log('开始「' + TASKS[best] + '」');
      current = best;
      startedAt = Date.now();
      note = '';
      void save();
    } catch (error) {
      // 这一项先放两分钟，换下一项做
      note = '「' + TASKS[best] + '」没有开始：' + (error?.message || error);
      log(note);
      failed.set(best, Date.now() + DWELL);
      current = '';
    }
    finally { switching = false; }
  }
  globalThis.SpiderTasks = {
    // 玩家在任务自己的页面上按了停止：这一项先放一小时，列表接着做别的。想马上再做，把它点灭再点亮
    halted(keys) {
      if (!config.on || !keys.includes(current)) return;
      log('您停了「' + TASKS[current] + '」，一小时后再排它');
      failed.set(current, Date.now() + HOUR);
      byHand.add(current);
      current = '';
    },
    handle(request) {
      if (request.op === 'set') { const was = config.on; for (const key of Object.keys(TASKS)) if (request.config.use && request.config.use[key] !== config.use[key]) { failed.delete(key); byHand.delete(key); } config = merge({ ...config, ...request.config }); if (config.on !== was) log(config.on ? '打开' : '您关掉了'); if (config.on && !was) config.account = accountNow(); if (config.on) note = ''; else if (request.config.on === false) release(); void save(); }
      // 总览「正在运行」里按了停止：列表正在做它的话，列表也停
      if (request.op === 'end' && ['daily', 'titan', 'arceus'].includes(request.key)) {
        const { key } = request;
        this.halted([key]);
        if (key === 'daily') return this.handle({ op: 'daily', on: false });
        void hooks[key].pause();
      }
      if (request.op === 'daily') {
        const doing = ['titan', 'arceus', 'mega', 'sweep', 'quest', 'rotom', 'loop'].find(key => stateOf(key).running), big = config.daily.candy && fightable(dailyState?.candy) || config.daily.raid && raidNow().ready;
        dailyStop = blocStop = '';
        if (request.on === false) {
          dailyAuto = false;
          if (raidNow().running) void globalThis.SpiderDailyRaid.leave();
          say(dailyState?.candy.why === 'running' ? '糖果工厂打完这一趟就停' : '打完手上这一场就停');
        } else if (config.on) say(config.use.daily ? '战斗任务开着，轮到时会自动打' : '战斗任务开着。把「一键日常」点亮，或者先关掉战斗任务');
        // 正在刷的会抢着换图，把打到一半的工厂丢掉
        else if (doing && big) say('「' + TASKS[doing] + '」正在做，先停下它，或者用战斗任务自动排队');
        else { dailyAuto = true; dailyIdleAt = 0; void dailyStep(); }
      }
      if (request.op === 'back' && hooks[request.key]?.background) {
        return Promise.resolve(safe(() => hooks[request.key].set(request.on === true), '没有成功')).then(error => ({ ...this.handle({}), backError: error ? { key: request.key, text: error } : null }));
      }
      // 面板替「传说超级团体战」算好队伍后来交差
      if (request.op === 'prep') { globalThis.SpiderBossPrep.done(request.id, request.reply); return {}; }
      // 扫荡在面板页里运行，由面板定期报告状态，再从回复里拿到要做的事
      if (request.op === 'sweep') {
        // 工具栏弹窗和悬浮窗都会来报告，以悬浮窗为准：扫荡是在它里面跑的
        if (!request.popup) frameAt = Date.now();
        else if (Date.now() - frameAt < 70000) {
          if (request.state?.running) { sweepState = request.state; sweepAt = Date.now(); }
          return {};
        }
        sweepState = request.state;
        sweepAt = Date.now();
        if (sweepState.halted && current === 'sweep') this.halted(['sweep']);
        const cmd = sweepCmd;
        sweepCmd = '';
        return { cmd, prep: globalThis.SpiderBossPrep.take() };
      }
      const raid = raidNow(), partNote = part => part ? part.why === 'running' ? '第 ' + part.floor + ' 层' : part.why === 'played' ? '打完了' : part.why && part.why !== 'team' && part.why !== 'away' ? part.text : part.runs + '/' + part.perDay : '';
      return { on: config.on, current, note, dailyOn: dailyAuto || raid.running || dailyState?.candy.why === 'running', dailyReady: !!dailyState, borrow: config.borrow, raidDone: !!raid.done,
        daily: Object.entries(DAILY).map(([key, name]) => ({ key, name, on: config.daily[key], note: key === 'raid' ? raid.note : partNote(dailyState?.[key]) })),
        back: BACK.filter(key => hooks[key]?.background).map(key => ({ key, name: hooks[key].name, ...safe(() => hooks[key].state(), { note: '暂时读不到' }) })),
        tasks: config.order.map(key => ({ key, name: TASKS[key], use: config.use[key], ...stateOf(key), ...config.on && byHand.has(key) && failed.get(key) > Date.now() ? { note: '您停了它，' + Math.ceil((failed.get(key) - Date.now()) / 60000) + ' 分钟后再排' } : {} })) };
    },
  };
  let sweepState = null, sweepCmd = '', frameAt = 0, sweepAt = 0;
  // 悬浮窗里的面板最近来报告过，可以请它帮忙算队伍
  globalThis.SpiderPanelAlive = () => Date.now() - frameAt < 5000;
  // 面板关掉（弹窗收起、页面刷新）后就没有报告了，不拿旧的当真
  const sweepNow = () => Date.now() - sweepAt < 90000 ? sweepState : null;
  hooks.sweep = {
    name: TASKS.sweep,
    state: () => sweepNow() || { note: '打开面板后可用' },
    start() { sweepCmd = 'start'; },
    pause: () => new Promise(resolve => { sweepCmd = 'pause'; const timer = setInterval(() => { if (!sweepNow()?.running) { clearInterval(timer); resolve(); } }, 500); }),
  };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.spiderStopAllTasksAt?.newValue) { dailyAuto = false; if (config.on) stop('已全部停止'); else if (raidNow().running) void globalThis.SpiderDailyRaid.leave(); }
    // 在别的标签页里改了，这边跟上，不拿旧的盖回去
    const next = changes[KEY]?.newValue;
    if (next && JSON.stringify(merge(next)) !== JSON.stringify(config)) {
      const off = config.on && !next.on;
      config = merge(next);
      if (off) { release(); note = '已在别的标签页里关掉'; }
    }
  });
  void chrome.storage.local.get(KEY).then(saved => {
    config = merge(saved[KEY]);
    if (config.on && TASKS[saved[KEY]?.doing]) adopt = saved[KEY].doing;
    if (adopt === 'sweep') void globalThis.SpiderSweepPending?.().then(left => { sweepLeft = left; });
    loaded = true;
  }).catch(() => { loaded = true; });
  setInterval(() => { if (loaded) { void readDaily().catch(() => {}); } }, 5000);
  setInterval(() => { if (loaded) { void step(); void dailyStep(); } }, 1000);
})();
