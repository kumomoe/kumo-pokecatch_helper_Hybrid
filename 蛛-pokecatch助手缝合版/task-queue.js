// 战斗任务：每打完一场，从上往下找第一个「现在能做」的任务。各任务自己提供状态和开始、暂停，这里只负责问和切换。
// 任务的接口：state() 返回 { ready, running, waiting, done, note }，waiting 是开着但在干等天气或时段；start()；pause() 在打完当前这场后停下；resume()（可省略）
// 不占用战斗的在「后台任务」里，接口是 background、state() 返回 { on, note }、set(on)，出错时返回原因
(() => {
  'use strict';
  const KEY = 'spiderTaskQueueV1', DWELL = 120000, HOUR = 3600000;
  const TASKS = { daily: '一键日常', titan: '传说超级团体战', arceus: '阿尔宙斯', road: '路闪', mega: 'Mega 石', sweep: '一键扫荡', quest: '任务道具', rotom: '洛托姆', loop: '定点循环' };
  const DAILY = { bloc: '方块首领', candy: '糖果工厂', raid: '每日团闪' }, BACK = ['fast', 'mine', 'egg', 'train', 'team', 'trade', 'tradeList', 'berry'];
  // 每日团闪借谁的：先借绿心、直接借最强的、不借
  const BORROW = ['hearts', 'best', 'none'];
  const hooks = globalThis.SpiderTaskHooks ||= {};
  let config = { on: false, order: Object.keys(TASKS), use: {}, daily: { bloc: true, candy: true, raid: true }, borrow: 'hearts', mineLast: true, account: '' };
  let current = '', startedAt = 0, note = '', switching = false, loaded = false;
  // armed：需要先在一旁等的任务（路闪），已经让它等着了；paused：打到一半让出来的
  const paused = new Set(), armed = new Set();
  // adopt：刷新前正在做的，刷新后它会自己接上；failed：没开始成功的，过两分钟再试；idleAt、waitAt：从什么时候起停着、干等着
  let adopt = '', adoptAt = Date.now(), sweepLeft = null, idleAt = 0, waitAt = 0;
  // together：没开战斗任务，但玩家单独开了不止一件（例如路闪全自动 + 刷石头）。排在前面的先做，后点的排最前；只剩一件就散
  let together = null, rush = '', aloneAt = 0;
  const SOLO = ['mega', 'sweep', 'quest', 'rotom', 'loop'];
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
    daily: Object.fromEntries(Object.keys(DAILY).map(key => [key, saved?.daily?.[key] !== false])), borrow: BORROW.includes(saved?.borrow) ? saved.borrow : saved?.hearts === false ? 'best' : 'hearts', mineLast: saved?.mineLast !== false,
  });

  /* ---------- 一键日常：只打点亮的。先开糖果工厂，它自己打的时候把方块首领两场打完（方块不占用战斗）；最后打每日团闪（最费时间） ---------- */
  let seq = 0, dailyState = null, dailyNote = '', dailyStop = '', dailyStopAt = 0;
  // dailyAuto：玩家点了「现在就打」，按点亮的一项接一项打完
  let dailyAuto = false, dailyBusy = false, dailyIdleAt = 0;
  const dailyKey = 'spiderDailyPending';
  let resumed = false, hint = '', hintAt = 0;
  function rememberDaily(on) {
    try {
      if (on && accountNow()) sessionStorage.setItem(dailyKey, JSON.stringify({account:accountNow(), day:dailyState?.day, at:Date.now()}));
      else sessionStorage.removeItem(dailyKey);
    } catch {}
  }
  const stopDaily = text => { dailyStop = text; dailyStopAt = Date.now(); };
  // 方块首领自己一条线：出了错只停它，不耽误糖果和团闪
  const BLOC_MS = 300000;
  let blocBusy = false, blocStop = '', blocStopAt = 0, blocRetryAt = 0, blocWaitAt = 0;
  // blocWhy：开不了打在等什么，从什么时候开始等。等满十分钟，页面看不见也照样开打
  let blocWhy = '', blocSince = 0, blocSeen = 0;
  const LATE_MS = 600000;
  const blocWaits = why => {
    const now = Date.now();
    // 隔了三分钟以上没再等过，就是另一回事了，重新计时
    if (now - blocSeen > 180000) { blocSince = now; blocWhy = ''; }
    blocSeen = now;
    // 获得卡片一两秒就点掉了，等满半分钟才值得写
    if (why && why !== blocWhy && now - blocSince >= 30000) { blocWhy = why; log('方块首领等着打第 ' + ((dailyState?.bloc.runs || 0) + 1) + ' 次：' + why); }
  };
  const blocFree = () => { if (blocWhy) log('方块首领不用等了，等了 ' + Math.max(1, Math.round((Date.now() - blocSince) / 60000)) + ' 分钟'); blocWhy = ''; blocSince = blocSeen = 0; };
  // 开着窗口就开不了打，先别去配队：以前每 80 秒白算一支
  const openWindow = () => { const box = document.querySelector('#modal-root.open'); return box ? '游戏里开着窗口' + (box.querySelector('h2,h3')?.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24).replace(/^(.+)$/, '「$1」') : ''; };
  const dailyAllowed = () => dailyAuto || uses('daily') && !(failed.get('daily') > Date.now());
  const blocReady = () => {
    if (!config.daily.bloc || Date.now() < blocRetryAt || blocStop || !dailyState?.ready || !fightable(dailyState.bloc)) return false;
    // 糖果还能打就等它先开，同时打省时间。两分钟还没开成（别的任务占着战斗），方块就先打
    if (!config.daily.candy || dailyStop || dailyState.candy.why === 'running' || !fightable(dailyState.candy)) { blocWaitAt = 0; return true; }
    blocWaitAt ||= Date.now();
    return Date.now() - blocWaitAt > 120000;
  };
  async function simTeam(key) { dailyNote = '正在给' + DAILY[key] + '配队'; try { await globalThis.SpiderSimTeam(key); await readDaily(); } finally { dailyNote = ''; } }
  const ask = (op, more) => new Promise(resolve => {
    const id = ++seq, done = event => { const reply = JSON.parse(event.detail); if (reply.id === id) { finish(reply); } };
    const finish = reply => { clearTimeout(timer); document.removeEventListener('spider-daily-result', done); resolve(reply); };
    const timer = setTimeout(() => finish({ error: '游戏没有回应' }), 4000);
    document.addEventListener('spider-daily-result', done);
    document.dispatchEvent(new CustomEvent('spider-daily-request', { detail: JSON.stringify({ ...more, id, op }) }));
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
      if (!s) return { pending:true, note: '正在读取今天的次数' };
      const { daily: lit } = config, raid = raidNow(), candy = s.candy.why === 'running', running = candy || raid.running;
      const pending = !s.ready || lit.raid && raid.pending || lit.candy && s.candy.why === 'day' || lit.bloc && s.bloc.why === 'day';
      const wants = lit.candy && fightable(s.candy) || lit.raid && raid.ready, bloc = lit.bloc && fightable(s.bloc), none = !Object.values(lit).some(Boolean);
      return {
        running, ready: !dailyStop && !!(running || (s.ready && wants)), pending, done: !pending && !none && !running && !wants && !bloc && !blocBusy, quick: blocBusy || blocReady(),
        note: candy ? '糖果工厂第 ' + s.candy.floor + ' 层' : raid.running ? '每日团闪 ' + raid.note : dailyStop || (Date.now() - hintAt < 15000 ? hint : '') || (none ? '先点亮要打的' : dailyNote || blocStop || (blocWhy && '方块首领等着：' + blocWhy)),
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
      if (!dailyState?.ready || dailyState.candy.why === 'running' || blocBusy || !dailyAllowed()) return;
      if (lit.candy && fightable(dailyState?.candy)) {
        await simTeam('candy');
        if (!config.daily.candy || !dailyAllowed() || !dailyState?.ready || !dailyState.free || dailyState.candy.why === 'running' || dailyState.candy.why === 'played') return;
        const result = leftOf(dailyState?.candy) ? await ask('candy') : { error: '糖果工厂：' + (dailyState?.candy?.text || '现在配不出能上的队伍') };
        if (result.error) stopDaily(result.error);
      } else if (lit.raid && dailyState?.ready && dailyState.candy.why !== 'running' && raidNow().ready) {
        const result = await globalThis.SpiderDailyRaid.start({ borrow: config.borrow });
        if (result.error) stopDaily('每日团闪：' + result.error);
      }
      await readDaily();
    },
    // 方块使用游戏原生战斗动画。次数变化且动画播完，才允许下一次。
    async quick() {
      if (blocBusy || !dailyAllowed() || !blocReady()) return;
      const shut = openWindow();
      if (shut) { blocWaits(shut); blocRetryAt = Date.now() + 5000; return; }
      blocBusy = true;
      const page = globalThis.SpiderPage, who = 'daily-bloc';
      const fail = text => { blocStop = text; blocStopAt = Date.now(); log(text); };
      try {
        await simTeam('bloc');
        if (!leftOf(dailyState?.bloc)) return fail('方块首领：' + (dailyState?.bloc?.text || '现在打不了'));
        for (let attempt = 0; attempt < 2 && config.daily.bloc && leftOf(dailyState?.bloc); attempt++) {
          const before = dailyState.bloc.runs;
          let result;
          for (let i = 0; i < 30; i++) {
            if (!config.daily.bloc || !dailyAllowed()) return;
            if (page && (page.inUse(who) || !page.borrow('raid',who))) {
              if (i === 29) blocWaits(page.inUse(who) ? '别的任务正用着游戏页面' : openWindow() || '您正在操作游戏页面');
              page.want(who);
              await new Promise(resolve => setTimeout(resolve,600));
              continue;
            }
            page?.lock(who,6000);
            result = await ask('bloc', { late: Date.now() - blocSeen < 180000 && Date.now() - blocSince > LATE_MS });
            if (!result.busy) break;
            if (i === 29) blocWaits(result.why);
            await new Promise(resolve => setTimeout(resolve, 600));
          }
          if (!result || result.busy) {
            // 隔一分钟再试，这段时间让糖果工厂先打，不互相卡着
            blocRetryAt = Date.now() + 60000;
            say('等游戏页面空闲后继续方块首领');
            return;
          }
          if (!result.ok) return fail(result.error || '方块首领：未能确认开战');
          blocFree();
          log('方块首领开始第 ' + (before + 1) + ' 次');
          // 一场动画固定两分半，网页卡时更久。玩家中途走开，动画就结束，次数开打时已经记上
          for (const until = Date.now() + BLOC_MS; Date.now() < until;) {
            await new Promise(resolve => setTimeout(resolve, 600));
            await readDaily();
            page?.lock(who,6000);
            if (!dailyState.bloc.playing && dailyState.bloc.runs > before) break;
          }
          if (dailyState.bloc.runs <= before) return fail('方块首领：没有确认打成，先停下，请到游戏里看一下');
          // 结算卡留几秒给玩家看，再替他点掉
          await new Promise(resolve => setTimeout(resolve, 5000));
          await ask('bloc-close');
          await readDaily();
        }
      } finally {
        page?.unlock(who);
        page?.giveBack(false,who);
        blocBusy = false;
      }
    },
    // 工厂中途离开等于这次作废，所以一定等它打完；团闪随时能离开，球数和保底游戏都记着
    async pause() {
      while (dailyState?.candy.why === 'running') await new Promise(resolve => setTimeout(resolve, 1000));
      if (raidNow().running) await globalThis.SpiderDailyRaid.leave();
    },
  };
  // 地下通道自动派出来问：要不要等糖果工厂和方块首领先打完。它俩要用最强的几只，先派去挖矿就少拿糖果。
  // 只在日常确实会自动打的时候才让它等；二十分钟没有一点进展就不等了，免得一整天派不出去
  let mineMark = '', mineSince = 0, titanWaitAt = 0, titanMark = '', titanSince = 0;
  function mineWait() {
    const s = dailyState, { daily: lit } = config, now = Date.now();
    const titan = stateOf('titan'), enabled = uses('titan') && !(failed.get('titan') > now);
    if (config.mineLast && enabled && titan.pending) {
      titanWaitAt ||= now;
      if (now - titanWaitAt < 300000) return '正在核对本周传说超级团体战';
    } else titanWaitAt = 0;
    // 每一档都要重新挑最强的六只，先不派。到了抓异色这一步队伍已经定下，可能要打几个小时，
    // 就照常派，排班时避开正在打的这支队伍。排不上号、一直没动静的也不干等
    if (config.mineLast && titan.tier !== 6 && (titan.reserved || titan.running || enabled && titan.ready)) {
      const mark = [titan.foe, titan.tier, !!titan.running, titan.note].join();
      if (mark !== titanMark) { titanMark = mark; titanSince = now; }
      if (now - titanSince < 1200000) return '等传说超级团体战打到抓异色再派，先留着强的队员';
    } else titanMark = '';
    const above = config.on ? config.order.slice(0, config.order.indexOf('daily')) : [];
    const will = config.on ? config.use.daily && !above.some(key => key !== 'road' && config.use[key] && (stateOf(key).running || stateOf(key).ready)) : dailyAuto || !!together?.includes('daily');
    if (!config.mineLast || !will || !dailyAllowed() || !lit.candy && !lit.bloc || s?.owner === false) { mineMark = ''; return ''; }
    const unread = !s || s.candy.why === 'day' || s.bloc.why === 'day';
    const names = unread ? [] : [lit.bloc && !blocStop && (blocBusy || fightable(s.bloc)) && '方块首领', lit.candy && !dailyStop && (s.candy.why === 'running' || fightable(s.candy)) && '糖果工厂'].filter(Boolean);
    if (!unread && !names.length) { mineMark = ''; return ''; }
    const mark = unread ? 'unread' : [s.candy.runs, s.candy.floor, s.bloc.runs].join();
    if (mark !== mineMark) { mineMark = mark; mineSince = now; }
    if (now - mineSince > (unread ? 300000 : 1200000)) return '';
    return unread ? '先看今天的糖果和方块打了没有' : '等今天的' + names.join('、') + '打完再派，免得占用强的精灵';
  }
  // 不开战斗任务，单独点「现在就打」
  async function dailyStep() {
    if (!dailyAuto || dailyBusy || config.on || together || document.querySelector('.ti-go,.title-fx')) return;
    const s = stateOf('daily');
    if (s.quick) { dailyIdleAt = 0; void hooks.daily.quick(); }
    if (s.quick || s.pending && !s.ready || s.running) { dailyIdleAt = 0; return; }
    if (s.ready) {
      dailyBusy = true; dailyIdleAt = 0;
      try { await hooks.daily.start(); } finally { dailyBusy = false; }
      return;
    }
    // 刚打完一项时状态会空一下，等满 15 秒还没得打才算完
    dailyIdleAt ||= Date.now();
    if (Date.now() - dailyIdleAt > 15000) { dailyAuto = false; dailyIdleAt = 0; rememberDaily(false); }
  }
  async function readDaily() {
    const reply = await ask('state');
    if (reply.state) {
      const before = dailyState;
      dailyState = reply.state;
      if (before && (before.candy.why !== dailyState.candy.why || before.candy.runs !== dailyState.candy.runs)) {
        log('糖果工厂 ' + dailyState.candy.runs + '/' + dailyState.candy.perDay + ' · ' + (dailyState.candy.text || '可以继续'));
      }
      if (loaded && !resumed && dailyState.ready && accountNow() && (dailyState.day || dailyState.candy.why !== 'day' && dailyState.bloc.why !== 'day')) {
        resumed = true;
        try {
          const saved = JSON.parse(sessionStorage.getItem(dailyKey));
          if (saved && saved.account === accountNow() && (saved.day ? saved.day === dailyState.day : Math.floor((saved.at + HOUR) / (24 * HOUR)) === Math.floor((Date.now() + HOUR) / (24 * HOUR))) && Date.now() - saved.at < 24 * HOUR && !config.on) {
            dailyAuto = true; log('离线归来，重新核对今天剩余次数');
          } else if (saved) rememberDaily(false);
        } catch {}
      }
      if (dailyState.ready && !dailyState.candy.why && dailyStop.startsWith('糖果工厂') && Date.now() - dailyStopAt > 15000) dailyStop = '';
    }
  }

  /* ---------- 排队 ---------- */
  /* 垫球是借「一键扫荡」的位子跑的，只做这一回：停下来就把位子让出来，不会接着去扫荡。
   * had：扫荡本来就排着，垫完照旧排它；first：玩家刚点的垫球，排最前 */
  let once = null;
  function settlePad() {
    const s = stateOf('sweep');
    if (s.pad) { if (once) once.seen = true; else once = { at: Date.now(), seen: true, had: config.on && config.use.sweep === true, first: false }; return; }
    // 刚点完，面板的报告还没到
    if (!once || !once.seen && Date.now() - once.at < 20000) return;
    const { had } = once;
    once = null;
    paused.delete('sweep'); failed.delete('sweep');
    if (rush === 'sweep') rush = '';
    if (!had) { if (together) together = together.filter(key => key !== 'sweep'); if (current === 'sweep') current = ''; }
    idleAt = waitAt = 0;
    log('垫球停了，接着做原来的');
  }
  // 正在垫球（一直到必中的那一球抛完）：一轮打到底，中途谁也不让。借来的好友离开那一场就没了；路闪的场次只有打野怪才走，等一等不会错过
  const padding = () => { const s = sweepNow(); return !!(s?.running && s.lock); };
  const uses = key => key === 'sweep' && once ? true : config.on ? config.use[key] : !!together?.includes(key);
  // 单独启动多项时，临近闪点才抢占。远处的垫步可以让给日常或刚点的任务。
  const active = () => {
    const keys = lined();
    if (padding()) return ['sweep', ...keys.filter(key => key !== 'sweep')];
    if (!once) return keys;
    const rest = keys.filter(key => key !== 'sweep');
    if (!once.first) return keys.includes('sweep') ? keys : [...rest, 'sweep'];
    return rest.includes('road') && stateOf('road').urgent ? ['road', 'sweep', ...rest.filter(key => key !== 'road')] : ['sweep', ...rest];
  };
  const lined = () => {
    if (config.on) return config.order.filter(key => config.use[key]);
    const urgent = stateOf('road').urgent;
    const priority = key => key === 'road' && urgent ? 0 : key === rush ? 1 : key === 'daily' ? 2 : key === 'road' ? 3 : 4;
    return [...together || []].sort((a,b) => priority(a) - priority(b));
  };
  // 单独开着的：正在跑的，加上在等场次的路闪。玩家自己进去打的团体战之类不算，不去动它
  const alive = () => ['road', ...dailyAuto ? ['daily'] : [], ...SOLO].filter(key => { const s = stateOf(key); return s.running || key === 'road' && s.waiting || key === 'daily' && s.ready; });
  function dissolve(reason) {
    if (!together) return;
    if (reason) log(reason);
    together = null; rush = ''; aloneAt = 0;
    for (const item of armed) hooks[item]?.disarm?.();
    for (const set of [armed, paused, failed]) set.clear();
    current = held = note = '';
    idleAt = waitAt = 0;
  }
  // 玩家停掉扫荡时，人还留在神兽或联盟里，别的接不上：等手上这一场打完，替他退出来
  let clearing = null;
  function clearZone() {
    const adv = globalThis.SpiderSave?.read()?.adv, place = adv?.zone?.id != null ? { zoneId: adv.zone.id } : adv?.league?.reg ? { region: adv.league.reg } : null, spent = Date.now() - clearing.at;
    if (!place || spent > 60000) { clearing = null; note = ''; return; }
    const foe = adv.battle?.enemies?.[0]?.uid || '';
    clearing.foe ??= foe;
    note = '打完这一场就退出来，换下一个';
    if (foe && foe === clearing.foe && spent < 45000) return;
    void Promise.resolve(globalThis.MegaMineRequest?.({ type: 'mega-elite-leave-catch', options: place }, true)).catch(() => {});
  }
  // 每一秒看一次：该不该排在一起、谁做完了、是不是只剩一件。返回真表示接着往下排
  async function gather() {
    if (!together) {
      const list = alive();
      if (list.length < 2 || dailyState?.owner === false) return false;
      together = config.order.filter(key => list.includes(key));
      if (dailyAuto) rush = 'daily';
      dailyAuto = false;
      log('没开列表，单独开的几件替您轮着来：' + together.map(key => TASKS[key]).join('、'));
    }
    for (const key of [...together]) {
      const s = stateOf(key);
      if (key === 'road' ? !s.on : s.done && !s.running) { if (key === 'daily') rememberDaily(false); together = together.filter(item => item !== key); armed.delete(key); paused.delete(key); if (current === key) current = ''; }
    }
    if (together.length > 1) { aloneAt = 0; return true; }
    const [only] = together;
    if (only === 'daily') {
      // 只剩日常时把任务交回单独执行器。第一趟运行中也保留，结束后还要检查第二趟。
      dailyAuto = true;
      dailyIdleAt = 0;
      dissolve('只剩一键日常，接着核对剩余次数');
      return false;
    }
    // 让开的那件还没接上，先接上再散；五分钟都接不上就算了
    if (only && only !== 'road' && !stateOf(only).running) {
      aloneAt ||= Date.now();
      if (Date.now() - aloneAt < 300000) {
        if (!(failed.get(only) > Date.now())) {
          switching = true;
          try { const reply = await (hooks[only].resume || hooks[only].start).call(hooks[only]); if (reply?.error) failed.set(only, Date.now() + 15000); else current = only; } catch { failed.set(only, Date.now() + 15000); } finally { switching = false; }
        }
        return false;
      }
    }
    dissolve('只剩一件了，不用再轮');
    return false;
  }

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
    globalThis.SpiderLog?.note('tasks', reason);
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
  const log = text => globalThis.SpiderLog?.note('tasks', text);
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
    if (switching) return;
    settlePad();
    if (clearing) return clearZone();
    if (!config.on && !await gather()) return;
    const account = accountNow();
    if (!account) return;
    if (config.on && !config.account) { config.account = account; void save(); }
    // 打开以后只有玩家能关：别的情况都是先等着，条件好了接着排
    if (config.on && config.account !== account) return hold('现在是另一个存档，换回来会接着排。要在这个存档里用，请关掉再打开');
    if (dailyState?.owner === false) { note = '这个存档正在别的标签页里玩，这里先不动'; return; }
    // 路闪全自动开着却没点亮：两边会抢着换图，替玩家点亮，一起排
    if (config.on && !config.use.road && (stateOf('road').running || stateOf('road').waiting)) { config = { ...config, use: { ...config.use, road: true } }; log('路闪全自动开着，已替您点亮它一起排'); void save(); }
    if (dailyState?.candy.why === 'running' || blocBusy) {
      const candy = dailyState?.candy.why === 'running' ? '糖果工厂第 ' + dailyState.candy.floor + ' 层' : '';
      // 工厂自己在打，趁这会儿把方块首领打完
      if (candy) void hooks.daily.quick();
      note = [candy, blocBusy && '方块首领正在打'].filter(Boolean).join('，') + '，打完再换任务';
      return;
    }
    const keys = active();
    for (const key of keys) if (key !== current && !armed.has(key) && hooks[key]?.arm) { hooks[key].arm(); armed.add(key); }
    if (adopt && adopting()) return;
    // 正在做的被玩家点灭了：打完手上这一场就停，不用等两分钟，马上换下一项
    if (current && !uses(current)) {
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
    if (blocBusy) return;
    // 同时在跑的不止一件：留最前面的，其余打完手上这一场先让开
    const live = keys.filter(key => states[key].running);
    if (live.length > 1) {
      const [first, ...rest] = live;
      switching = true;
      note = '打完这一场，先做「' + TASKS[first] + '」';
      log(note);
      try { for (const key of rest) { await hooks[key].pause(); paused.add(key); } } catch {} finally { switching = false; }
      current = first; startedAt = Date.now(); idleAt = waitAt = 0; note = '';
      return;
    }
    const manual = Object.keys(TASKS).find(key => key !== current && stateOf(key).running);
    // 有别的任务在跑：点亮的直接当成正在做；没点亮的是玩家自己开的，等它停了再接着排
    // 垫球这一轮没打完：刚点开的先停一停，等垫完再轮到它
    if (manual && current === 'sweep' && padding()) { if (hooks[manual]?.pause) { switching = true; paused.add(manual); note = '正在垫球，垫完这一轮再做「' + TASKS[manual] + '」'; log(note); try { await hooks[manual].pause(); } catch {} finally { switching = false; } } return; }
    if (manual && !uses(manual)) return hold('您在做「' + TASKS[manual] + '」，等它停了再接着排');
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
    else if (current && !waited && best !== 'road' && best !== rush && at - startedAt < DWELL) return;
    switching = true;
    idleAt = 0;
    try {
      if (current && current !== best) { note = '等「' + TASKS[current] + '」打完这一场，再换成「' + TASKS[best] + '」'; await hooks[current].pause(); paused.add(current); }
      if (!config.on && !together) return;
      await readDaily();
      // 等上一场结束或读取日常期间，玩家可能已经取消了正要切换的任务。
      if (!uses(best) || failed.get(best)>Date.now() || dailyState && !dailyState.ready || dailyState?.candy.why === 'running' || blocBusy) return;
      const reply = await (paused.delete(best) && hooks[best].resume ? hooks[best].resume() : hooks[best].start());
      if (reply?.error) throw Error(reply.error);
      if (current !== best) log('开始「' + TASKS[best] + '」');
      current = best;
      if (rush === best) rush = '';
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
    get on() { return config.on; },
    uses: key => config.use[key] === true,
    get borrow() { return config.borrow; },
    mineWait: () => loaded ? mineWait() : '先看今天的糖果和方块打了没有',
    // 玩家在任务自己的页面上按了停止：这一项先放一小时，列表接着做别的。想马上再做，把它点灭再点亮
    // 玩家单独点了开始。返回空表示没有别的在忙，照常开始；返回文字表示已经排上，由这里换过去
    join(key, pad) {
      const busy = alive().filter(item => item !== key && (item !== 'road' || stateOf(item).running));
      if (!busy.length && !(together && current && current !== key && current !== 'road')) return '';
      failed.delete(key); byHand.delete(key);
      const [first] = busy, name = TASKS[first || current], after = !pad && key !== 'sweep' && padding() ? '正在垫球，中途换走的话借来的好友就没了。这一轮垫完就开始「' + TASKS[key] + '」。' : '';
      if (pad) once = { at: Date.now(), seen: false, had: config.on ? config.use.sweep === true : !!together?.includes('sweep'), first: true };
      if (config.on && pad) { rush = key; startedAt = 0; return '「' + name + '」打完这一场就换过来垫球，垫完再接着它。'; }
      if (config.on) {
        if (!config.use[key]) { config = { ...config, use: { ...config.use, [key]: true } }; void save(); }
        return after || '战斗任务开着，已替您点亮「' + TASKS[key] + '」，按「总览」里的顺序轮到它就做。';
      }
      together = [key, ...(together || [...alive(), ...dailyAuto ? ['daily'] : []]).filter(item => item !== key)];
      together = [...new Set(together)];
      dailyAuto = false;
      rush = key; startedAt = 0;
      return after ? after : first === 'road' && stateOf('road').urgent ? '离异色只差几场，先让路闪抓，抓完马上开始。' : '「' + name + '」打完这一场就换过来，这个做完再接着它。';
    },
    // 只表示实际加入临时轮转的任务，路闪待命提示不等于其他任务在排队。
    queued(key) { return !config.on && !!together?.includes(key); },
    // 在某一页上说明它和别的怎么轮着来
    side(keys) {
      const s = stateOf('road');
      if (!together) return !config.on && s.on && s.waiting ? '路闪全自动开着，不影响：平时照常刷，快到异色时自动换过去抓，抓完接着刷。' : '';
      const mine = together.find(key => keys.includes(key));
      if (!mine) return '';
      if (stateOf(mine).running) {
        const others = together.filter(key => key !== mine && key !== 'road').map(key => '「' + TASKS[key] + '」');
        const parts = [together.includes('road') && '路闪在旁边等着' + (s.note ? '：' + s.note : '') + '，快到时自动换过去', others.length && others.join('') + '等这个做完再接着做'].filter(Boolean);
        return parts.length ? parts.join('；') + '。' : '';
      }
      return current === 'road' ? '正在让路闪抓异色，抓完接着做这个。' : current ? '正在做「' + TASKS[current] + '」，轮到时接着做这个。' : '排着队，马上接着做。';
    },
    halted(keys) {
      if (together && keys.some(key => together.includes(key))) {
        together = together.filter(key => !keys.includes(key));
        for (const key of keys) paused.delete(key);
        if (keys.includes(current)) current = '';
        if (keys.includes('sweep') && together.length) clearing = { at: Date.now() };
        return;
      }
      if (!config.on || !keys.includes(current)) return;
      log('您停了「' + TASKS[current] + '」，一小时后再排它');
      failed.set(current, Date.now() + HOUR);
      if (current === 'sweep') clearing = { at: Date.now() };
      byHand.add(current);
      current = '';
    },
    handle(request) {
      if (request.op === 'set' && request.config.on === true) { dailyAuto = false; rememberDaily(false); }
      if (request.op === 'set') { const was = config.on; for (const key of Object.keys(TASKS)) if (request.config.use && request.config.use[key] !== config.use[key]) { failed.delete(key); byHand.delete(key); } config = merge({ ...config, ...request.config }); if (config.on !== was) log(config.on ? '打开' : '您关掉了'); if (config.on && !was) config.account = accountNow(); if (config.on) note = ''; else if (request.config.on === false) release(); void save(); }
      // 总览「正在运行」里按了停止：列表正在做它的话，列表也停
      if (request.op === 'end' && ['daily', 'titan', 'arceus'].includes(request.key)) {
        const { key } = request;
        this.halted([key]);
        if (key === 'daily') return this.handle({ op: 'daily', on: false });
        void hooks[key].pause();
      }
      if (request.op === 'join') return { wait: this.join(request.key, request.pad === true) };
      if (request.op === 'daily') {
        const doing = ['titan', 'arceus', 'mega', 'sweep', 'quest', 'rotom', 'loop'].find(key => stateOf(key).running), big = config.daily.candy && fightable(dailyState?.candy) || config.daily.raid && raidNow().ready;
        dailyStop = blocStop = ''; blocRetryAt = 0;
        if (request.on === false) rememberDaily(false);
        if (request.on === false) {
          dailyAuto = false;
          this.halted(['daily']);
          if (raidNow().running) void globalThis.SpiderDailyRaid.leave();
          say(dailyState?.candy.why === 'running' ? '糖果工厂打完这一趟就停' : '打完手上这一场就停');
        } else if (config.on) say(config.use.daily ? '战斗任务开着，轮到时会自动打' : '战斗任务开着。把「一键日常」点亮，或者先关掉战斗任务');
        // 正在刷别的：排在一起，等它打完手上这一场再打日常
        else if (doing && big && SOLO.includes(doing)) { rememberDaily(true); say(this.join('daily')); }
        else if (doing && big) say('「' + TASKS[doing] + '」正在打，等它打完再点');
        else { rememberDaily(true); dailyAuto = true; dailyIdleAt = 0; void dailyStep(); }
      }
      if (request.op === 'fast') { void hooks.fast?.secs(request.secs); }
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
        if (sweepState.halted && current === 'sweep' && !once) this.halted(['sweep']);
        const cmd = sweepCmd;
        sweepCmd = '';
        return { cmd, prep: globalThis.SpiderBossPrep.take() };
      }
      const raid = raidNow(), partNote = part => part ? part.why === 'running' ? '第 ' + part.floor + ' 层' : part.why === 'played' ? '打完了' : part.why && part.why !== 'team' && part.why !== 'away' ? part.text : part.runs + '/' + part.perDay : '';
      return { on: config.on, current, note, dailyOn: dailyAuto || !!together?.includes('daily') || raid.running || dailyState?.candy.why === 'running', dailyReady: !!dailyState, borrow: config.borrow, mineLast: config.mineLast, raidDone: !!raid.done,
        daily: Object.entries(DAILY).map(([key, name]) => ({ key, name, on: config.daily[key], note: key === 'raid' ? raid.note : partNote(dailyState?.[key]), ...key === 'raid' && raid.foe && { foe: raid.foe } })),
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
    // 停在必中的前一球时，扫荡不许自己开起来把那一球用掉
    state: () => {
      const s = sweepNow(), keep = s && !s.running && !s.pad && globalThis.SpiderPad?.holds('sweep');
      return keep ? { ...s, ready: false, done: false, note: keep } : s || { note: '打开面板后可用' };
    },
    start() { sweepCmd = 'start'; },
    pause: () => new Promise(resolve => { sweepCmd = 'pause'; const timer = setInterval(() => { if (!sweepNow()?.running) { clearInterval(timer); resolve(); } }, 500); }),
  };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.spiderStopAllTasksAt?.newValue) { rememberDaily(false); dailyAuto = false; if (together) { for (const key of armed) armed.delete(key); dissolve(''); } if (config.on) stop('已全部停止'); else if (raidNow().running) void globalThis.SpiderDailyRaid.leave(); }
    // 在别的标签页里改了，这边跟上，不拿旧的盖回去
    // 设置被整个删掉（导入的文件里它是默认的）也算改了，不然存着的已经关了，这里还在跑
    const next = changes[KEY] && merge(changes[KEY].newValue);
    if (next && JSON.stringify(next) !== JSON.stringify(config)) {
      const off = config.on && !next.on;
      config = next;
      if (off) { release(); note = '设置改了，已经停下'; globalThis.SpiderLog?.note('tasks', note); }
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
