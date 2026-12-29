// 离线抓神兽：进到捕捉区域后刷新页面，停在标题页，用游戏当前的程序算出离线多久会抓到。
// 要等太久就进游戏再离开一次，换一个结果；很快能抓到就等到那时自动点「继续」。
// 每一步先把任务存好再动作；情况对不上就停下来等玩家处理，不重复点。
(() => {
  'use strict';
  const KEY = 'spiderOfflineLegend', WAIT = 'spiderOfflineWait', GAP = 'spiderOfflineGap', LAST = 'spiderOfflineLast', TAB = 'spiderOfflineTab', SAVE = 'gachamon-save-v1';
  const LIMIT = 300, MARGIN = 6000, MIN_AWAY = 21000;
  // 换结果的那一圈能快就快。ROUND：两次刷新至少隔这么久，玩家可以自己填得更久；SETTLE：进游戏后等多久再离开，太早离开游戏不会记下新的时刻，那时自动加长
  const ROUND = 2500, SETTLE = 300, SETTLE_MAX = 3000;
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const visible = el => !!el?.getClientRects().length;
  const accountOf = save => JSON.stringify([save?.trainer?.id, save?.trainer?.since]);
  const goButton = () => [...document.querySelectorAll('.ti-go')].find(el => visible(el) && !el.disabled);
  const minutes = ms => ms >= 90000 ? (ms / 60000).toFixed(1) + ' 分钟' : Math.round(ms / 1000) + ' 秒';
  let job = null, ended = false, view = null, turn = 0, done;
  const settled = new Promise(resolve => { done = resolve; });

  /* ---------- 任务存取 ---------- */
  function tabId() {
    let id = sessionStorage.getItem(TAB);
    if (!id) sessionStorage.setItem(TAB, id = crypto.randomUUID());
    return id;
  }
  // 存完再读回来核对，没存好就不往下走
  async function keep(change) {
    const token = turn;
    const next = { ...job, ...change, step: (job?.step || 0) + 1, at: Date.now() };
    await chrome.storage.local.set({ [KEY]: next });
    const { [KEY]: back } = await chrome.storage.local.get(KEY);
    if (turn !== token) throw Error('离线抓已停止');
    if (back?.step !== next.step || back.phase !== next.phase) throw Error('任务没有存好，先停下');
    job = next;
  }
  const engine = async (target, save) => {
    const reply = await window.MegaMineRequest?.({ type: 'mega-elite-battle-state', options: { offline: { ...target, save } } }, true);
    return reply?.offline || null;
  };
  const lastKey = ({ owner }) => LAST + (owner ? ':' + owner : '');
  const targetOf = ({ zoneId, raid, foe, shiny }) => ({ zoneId, raid, foe, shiny });
  // 存档里还在不在要抓的那一场：神兽看区域，每日团闪看团体战
  const placed = save => job.raid ? !!save?.adv?.event?.raid && save.adv.event.reg === job.raid && Number(save.adv.event.id) === job.foe : Number(save?.adv?.zone?.id) === job.zoneId;

  /* ---------- 计算页 ---------- */
  let port = null, calls = 0;
  const waiting = new Map();
  function ask(message, limit = 120000) {
    return new Promise((resolve, reject) => {
      const id = ++calls, timer = setTimeout(() => { waiting.delete(id); reject(Error('计算太久没有结果')); }, limit);
      waiting.set(id, reply => { clearTimeout(timer); reply.ok ? resolve(reply.data) : reject(Error('计算出错：' + reply.error)); });
      port.postMessage({ ...message, id });
    });
  }
  let opening = null;
  const openEngine = () => opening ||= bootEngine().catch(error => { opening = null; throw error; });
  async function bootEngine() {
    const url = [...document.scripts].map(el => el.src).filter(src => /\/bundle\/app\.[0-9a-f]+\.js/.test(src)).pop();
    if (!url) throw Error('没有找到游戏程序');
    const source = await (await fetch(url, { credentials: 'same-origin' })).text();
    const frame = document.createElement('iframe');
    frame.src = chrome.runtime.getURL('elite-engine/away.html');
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;left:-9999px';
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('计算页没有打开')), 30000);
      frame.onload = () => {
        const channel = new MessageChannel();
        channel.port1.onmessage = event => {
          if (event.data?.type === 'ready') { clearTimeout(timer); port = channel.port1; resolve(); return; }
          waiting.get(event.data?.id)?.(event.data);
          waiting.delete(event.data?.id);
        };
        frame.contentWindow.postMessage({ type: 'spider-away:connect' }, '*', [channel.port2]);
      };
      document.documentElement.append(frame);
    });
    await ask({ type: 'boot', src: source }, 60000);
  }

  /* ---------- 标题页上的进度卡 ---------- */
  function card() {
    if (view?.host.isConnected) return view;
    const host = document.createElement('div');
    host.id = 'spider-offline';
    host.style.cssText = 'position:fixed;z-index:2147483646;right:18px;top:50%;transform:translateY(-50%);width:min(320px,calc(100vw - 36px))';
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>
      article{box-sizing:border-box;padding:14px 16px;border:1px solid #ffffff26;border-radius:14px;background:#10131e;color:#eef1fa;font:14px/1.55 "Microsoft YaHei UI",system-ui,sans-serif;box-shadow:0 18px 50px #0009}
      header{display:flex;align-items:center;gap:10px;margin-bottom:8px}
      header img{width:48px;height:48px;object-fit:contain;image-rendering:pixelated}
      header strong{display:block;font-size:15px}header small{color:#a9b2c8;font-size:12.5px}
      time{display:block;font-size:30px;font-weight:700;line-height:1.2;font-variant-numeric:tabular-nums}
      p{margin:0 0 8px;color:#cfd6e6;font-size:13px}p.bad{color:#ff8f8f}
      dl{display:grid;grid-template-columns:auto 1fr;gap:2px 12px;margin:0 0 10px;font-size:12.5px}dt{color:#a9b2c8}dd{margin:0;text-align:right}
      div{display:flex;gap:8px}button{flex:1;min-height:32px;border:1px solid #ffffff2b;border-radius:8px;background:#ffffff12;color:inherit;font:inherit;cursor:pointer}
      button.stop{border-color:#ff7d7d88;color:#ff9c9c}button:focus-visible{outline:2px solid #e2ee4e;outline-offset:1px}[hidden]{display:none!important}
    </style><article role="status"><header><img alt=""><span><strong></strong><small></small></span></header><time hidden></time><p></p><dl></dl><div><button class="go" type="button" hidden>继续</button><button class="stop" type="button">停止</button></div></article>`;
    const find = selector => root.querySelector(selector);
    find('.stop').onclick = () => { void stop(); };
    find('.go').onclick = () => { void again(); };
    document.documentElement.append(host);
    view = { host, find };
    return view;
  }
  function show({ text = '', bad = false, left = null, rows = [], resume = false, closed = false }) {
    const { find } = card(), art = find('img'), src = '/assets/pokemon/' + (job.shiny ? 'shiny/' : '') + job.foe + '.png';
    if (art.getAttribute('src') !== src) art.src = src;
    find('strong').textContent = '离线抓 · ' + (job.shiny ? '异色 ' : '') + job.name;
    find('small').textContent = job.rolls ? '已经换过 ' + job.rolls + ' 次结果' : '第一次计算';
    const time = find('time'), seconds = Math.ceil((left || 0) / 1000);
    time.hidden = left == null;
    time.textContent = Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
    find('p').textContent = text;
    find('p').className = bad ? 'bad' : '';
    find('dl').replaceChildren(...rows.flatMap(([name, value]) => {
      const dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = name; dd.textContent = value;
      return [dt, dd];
    }));
    find('.go').hidden = !resume;
    find('.stop').textContent = closed ? '关闭' : resume ? '放弃' : '停止';
  }
  const facts = () => [
    job.rate && ['每个球抓到', (job.rate * 100).toFixed(2) + '%'],
    job.ballMs && ['大约多久扔一个球', minutes(job.ballMs)],
    job.cut && ['超过多久就换一次', minutes(job.cut) + (job.own ? '（您设的）' : '')],
    job.lost && ['离开时的存档', job.lost]
  ].filter(Boolean);

  /* ---------- 开始、停止、结束 ---------- */
  // owner：谁要抓的，结果分开记。空着是一键扫荡
  async function start({ zoneId, raid = '', foe, shiny, name, owner = '' }) {
    if (job) return { error: '已经有一个离线抓在进行' };
    const attempt = ++turn, stopped = () => attempt !== turn;
    const save = SpiderSave.read(), target = { zoneId: Number(zoneId) || 0, raid: String(raid), foe: Number(foe), shiny: !!shiny };
    if (!save?.trainer || !target.zoneId && !target.raid || !target.foe) return { error: '读不到存档' };
    const state = await engine(target, true);
    if (stopped()) return {error:'离线抓已停止'};
    if (!state?.here) return { error: state?.error || '还没有进到要抓的区域' };
    if (state.lent?.length) {
      // 保存可能稍后才落盘。只能用游戏已保存的借用记录，没保存就保持在线。
      let confirmed = false;
      for (let i=0;i<8;i++) {
        if (stopped()) return {error:'离线抓已停止'};
        const fresh = SpiderSave.read();
        if (accountOf(fresh) !== accountOf(save)) return {error:'存档已切换'};
        if (state.lent.every(uid => fresh.fl?.copies?.[uid])) { confirmed = true; break; }
        await sleep(250);
      }
      if (!confirmed) return {error:'好友助战还未保存，暂不离开游戏'};
      if (job) return {error:'已有离线任务在进行'};
      const verified = await engine(target);
      if (stopped()) return {error:'离线抓已停止'};
      if (!verified?.here || verified.caught || state.lent.some(uid=>!verified.lent?.includes(uid))) return {error:'队伍或捕捉目标已变化，请重新配队'};
    }
    globalThis.SpiderLog?.note('offline','准备离线捕捉',{...target,lent:state.lent?.length || 0});
    if (state.caught) return { error: '已经抓到了' };
    ended = false;
    job = { ...target, owner: String(owner), name: String(name || '#' + foe), account: accountOf(save), tab: tabId(), lent: state.lent || [], rolls: 0, wrong: 0, cycles: [], startedAt: Date.now(), step: 0 };
    try {
      await keep({ phase: 'leaving', mark: state.mark, leftAt: Date.now() });
    } catch (error) { if (!stopped()) job = null; return { error: error.message }; }
    if (stopped()) return {error:'离线抓已停止'};
    setTimeout(() => { if (!stopped() && job?.phase === 'leaving') location.reload(); }, 100);
    // 页面没能刷新时别一直占着，让玩家看到
    setTimeout(() => { if (!stopped() && job?.phase === 'leaving') void pause('页面没有刷新'); }, 15000);
    return { leaving: true };
  }
  async function finish(result) {
    const last = { ...result, zoneId: job.zoneId, raid: job.raid || '', foe: job.foe, shiny: job.shiny, name: job.name, rolls: job.rolls, ms: Date.now() - job.startedAt, at: Date.now() };
    show({ text: result.caught ? '抓到了！换了 ' + job.rolls + ' 次结果，一共用了 ' + minutes(last.ms) + '。' : result.reason, bad: !result.caught, closed: true });
    globalThis.SpiderLog?.note('offline',result.caught?'捕捉成功':'结束离线捕捉',last);
    await chrome.storage.local.set({ [lastKey(job)]: last });
    await chrome.storage.local.remove(KEY);
    job = null;
    ended = true;
    done();
    const shown = view;
    setTimeout(() => { if (!job && view === shown) closeCard(); }, 8000);
  }
  function closeCard() { view?.host.remove(); view = null; }
  async function stop() {
    turn++;
    const had = job;
    job = null;
    closeCard();
    if (!had) return;
    try {
      // 玩家自己停的也记下，不然战斗任务会马上再开一次
      if (had.owner) await chrome.storage.local.set({ [lastKey(had)]: { caught: false, reason: '您停下了离线抓', zoneId: had.zoneId, raid: had.raid || '', foe: had.foe, shiny: had.shiny, name: had.name, rolls: had.rolls, ms: Date.now() - had.startedAt, at: Date.now() } });
      await chrome.storage.local.remove(KEY);
    } catch {}
    if (!had.owner) globalThis.SpiderSweepDrop?.();
    done();
  }
  async function pause(reason) {
    if (!job) return;
    try { await keep({ phase: 'paused', reason }); } catch { job = { ...job, phase: 'paused', reason }; }
    showPaused();
  }
  const showPaused = () => show({ text: job.reason + '。先停在这里，看清楚后再决定。', bad: true, rows: facts(), resume: true });
  async function again() {
    if (job?.phase !== 'paused') return;
    await keep({ phase: goButton() ? 'waiting' : 'entering', reason: '' });
    void run();
  }

  /* ---------- 每次打开页面后接着走 ---------- */
  async function run() {
    const mine = ++turn, alive = () => job && mine === turn;
    try {
      if (job.phase === 'paused') { showPaused(); return; }
      if (job.phase !== 'entering') await onTitle(alive);
      if (alive()) await afterEnter(alive);
    } catch (error) { if (alive()) await pause(String(error?.message || error)); }
  }
  async function onTitle(alive) {
    show({ text: '等标题页准备好…', rows: facts() });
    // 标题页还在载入时就先把计算页准备好
    void (async () => { while (alive() && !document.querySelector('script[src*="/bundle/app."]')) await sleep(50); if (alive()) await openEngine(); })().catch(() => {});
    for (const from = Date.now(); !goButton();) {
      await sleep(80);
      if (!alive()) return;
      const waited = Date.now() - from;
      // 游戏更新后重新载入时没有标题页，会直接进去
      if (waited > 10000 && !document.querySelector('.ti-go,.title-fx') && (await engine(targetOf(job)))?.ready) { await keep({ phase: 'entering' }); return; }
      if (waited > 90000) throw Error('一直没有看到标题页的「继续」');
    }
    while (alive()) {
      const raw = localStorage.getItem(SAVE), save = SpiderSave.read();
      if (accountOf(save) !== job.account) throw Error('现在的存档不是离开时的那一份');
      if (!placed(save)) throw Error('存档里已经不在要抓的' + (job.raid ? '团体战' : '区域'));
      const lost = job.lostAt === job.leftAt ? job.lost : compare(save);
      if (job.lostAt !== job.leftAt) {
        // 离开的时刻没变，结果也不会变：上次走得太早了，之后在游戏里多待一会儿
        const tick = Math.round(Number(save.lastTick) || 0), settle = job.tick === tick ? Math.min(SETTLE_MAX, (job.settle || SETTLE) + 500) : job.settle || SETTLE;
        await keep({ lost, lostAt: job.leftAt, tick, settle });
      }
      show({ text: '正在用游戏自己的程序算离线结果…', rows: facts() });
      await openEngine();
      const known = job.ballMs && job.rate, overhead = job.cycles.length ? [...job.cycles].sort((a, b) => a - b)[job.cycles.length >> 1] : 8000;
      // 玩家设了最多等多久就照玩家的，没设才估算
      const own = Math.min(480, Number((await chrome.storage.local.get(WAIT))[WAIT]) || 0) * 60000;
      const cutOf = async () => own || (await ask({ type: 'cut', mean: job.ballMs * (job.mean || 1 / job.rate), overhead })).cut;
      const look = maxMs => ask({ type: 'away', save: raw, target: targetOf(job), maxMs, now: Date.now() });
      let cut = known ? await cutOf() : 0, result = await look(known ? cut + 1000 : Math.max(1800000, own + 1000));
      if (!alive()) return;
      if (result.state === 'moved') throw Error('存档里的战斗和要抓的不一样');
      if (result.state === 'miss' && !result.balls && !known) {
        if (result.defeats >= 8) { await enter(alive, raw, '离线打了 ' + result.defeats + ' 场全输，这支队伍打不赢，先不抓了'); return; }
        result = await look(7200000);
        if (!alive()) return;
      }
      if (result.balls >= 3 || !known && result.balls) await keep({ ballMs: result.ballMs, rate: result.rate, mean: result.mean });
      if (!job.ballMs) { await enter(alive, raw, '离线两小时都扔不出球，这支队伍打不赢，先不抓了'); return; }
      cut = await cutOf();
      await keep({ cut, own: !!own });
      if (result.state === 'left' && result.leftMs <= cut) { await enter(alive, raw, job.raid ? '今天的团体战马上要换了，来不及抓' : '区域马上要关闭，来不及抓了'); return; }
      const hit = result.state === 'hit' && result.ms <= cut;
      const wait = Math.max(MIN_AWAY, hit ? result.ms + MARGIN : 0);
      const skew = ((await engine(targetOf(job)))?.clock ?? Date.now()) - Date.now();
      const due = hit ? result.tick + wait - skew : Date.now() + 150;
      await keep({ phase: 'waiting', expect: hit });
      if (await countdown(alive, raw, due, hit, result)) return;
    }
  }
  // 离开前强制存过档，这里核对刷新后有没有少东西，把结果写给玩家看
  function compare(save) {
    const { mark } = job, less = [];
    if (!mark) return '';
    const battles = mark.battles - ((Number(save.stats?.battles) || 0) + (Number(save.stats?.wins) || 0));
    const mons = mark.mons - (save.mons || []).length, money = mark.money - (Number(save.money) || 0);
    if (mons > 0) throw Error('刷新后仓库少了 ' + mons + ' 只');
    if (battles > 0) less.push(battles + ' 场战斗');
    if (money > 0) less.push('₽' + Math.round(money).toLocaleString());
    const seconds = Math.round((mark.tick - (Number(save.lastTick) || 0)) / 1000);
    if (seconds > 60) throw Error('刷新后的存档比离开时早了 ' + seconds + ' 秒');
    if (seconds > 0) less.push(seconds + ' 秒');
    return less.length ? '少了 ' + less.join('、') : '完整，没有丢东西';
  }
  // 等到时间就点「继续」。返回真表示已经进去或玩家自己进去了；存档变了返回假，重新算
  async function countdown(alive, raw, due, hit, result) {
    while (alive()) {
      if (!goButton()) {
        await sleep(400);
        if (!goButton()) { await keep({ phase: 'entering', expect: hit && Date.now() >= due - 1000 }); return true; }
      }
      if (localStorage.getItem(SAVE) !== raw) return false;
      const left = due - Date.now();
      if (left <= 0) {
        await keep({ phase: 'entering' });
        if (!alive()) return true;
        goButton()?.click();
        return true;
      }
      show(hit ? { text: '算出 ' + minutes(result.ms) + '后抓到。到时间自动上线，请不要关这个页面。', left, rows: facts() }
        : { text: result.state === 'hit' ? '这次要等 ' + minutes(result.ms) + '，太久了，换一个结果。' : '这段时间里抓不到，换一个结果。', rows: facts() });
      await sleep(hit ? 500 : 80);
    }
    return true;
  }
  async function enter(alive, raw, reason) {
    await keep({ phase: 'entering', giveUp: reason });
    if (alive() && localStorage.getItem(SAVE) === raw) goButton()?.click();
  }
  async function afterEnter(alive) {
    show({ text: '正在进游戏，核对有没有抓到…', rows: facts() });
    let state = null;
    // 知道这次抓不到、只是进来换一个结果的，不用等离线小结
    const pass = !job.expect && !job.giveUp;
    // 「继续」那一下没点进去（网慢，或刚好又刷新了一次）：保活那边让着这里不会点，所以自己再点，不能两边都干等
    let pressed = Date.now();
    for (const from = Date.now(); ;) {
      await sleep(pass ? 80 : 700);
      if (!alive()) return;
      if (Date.now() - pressed > 3500 && goButton()) { pressed = Date.now(); goButton().click(); }
      if (!document.querySelector('.ti-go,.title-fx')) {
        state = await engine(targetOf(job));
        // 游戏还在和服务器核对存档时先等一等，最多 8 秒
        if (state?.ready && (!state.syncing || Date.now() - from > 8000)) break;
      }
      if (Date.now() - from > 120000) throw Error('进游戏后一直没有准备好');
    }
    if (!pass) await sleep(1200);
    // 离线小结挡在前面时，替玩家点一下确认
    const modal = !pass && document.querySelector('#modal-root.open .oc-modal');
    const buttons = modal ? [...modal.querySelectorAll('.modal-actions button')].filter(visible) : [];
    if (buttons.length === 1) buttons[0].click();
    state = await engine(targetOf(job)) || state;
    if (!alive()) return;
    if (accountOf(SpiderSave.read()) !== job.account) throw Error('现在的存档不是离开时的那一份');
    if (state.caught) { await finish({ caught: true }); return; }
    if (job.giveUp) { await finish({ caught: false, reason: job.giveUp }); return; }
    if (!state.here) { await finish({ caught: false, reason: '没有抓到，而且已经不在那一场里了' }); return; }
    // 好友把借出来的那只换走了：队伍少了人，别再白刷，回去重新配队
    if (job.lent?.some(uid => !state.lent?.includes(uid))) { await finish({ caught: false, again: true, reason: '借来的精灵被好友收回了，重新配队再抓' }); return; }
    const wrong = job.wrong + (job.expect ? 1 : 0);
    if (wrong >= 2) { await finish({ caught: false, reason: '两次算出会抓到，实际都没有，预测不准，先停用' }); return; }
    if (job.rolls + 1 >= LIMIT) { await finish({ caught: false, reason: '换了 ' + LIMIT + ' 次结果还没抓到，先停下' }); return; }
    const gap = Math.max(ROUND, Math.min(600, Number((await chrome.storage.local.get(GAP))[GAP]) || 0) * 1000);
    if (gap > ROUND) show({ text: '两次刷新至少隔 ' + gap / 1000 + ' 秒，等一下再走…', rows: facts() });
    await sleep(Math.max(pass ? job.settle || SETTLE : 1800, gap - (Date.now() - job.leftAt)));
    if (!alive()) return;
    const fresh = await engine(targetOf(job), true);
    if (!fresh?.here) throw Error('读不到游戏现在的状态');
    const cycles = job.expect ? job.cycles : [...job.cycles, Date.now() - job.leftAt].slice(-9);
    await keep({ phase: 'leaving', mark: fresh.mark, leftAt: Date.now(), rolls: job.rolls + 1, wrong, cycles, expect: false });
    if (alive()) location.reload();
  }

  /* ---------- 对外 ---------- */
  const titanSetting = globalThis.MegaStoneRules.titanAway;
  const isTitan = owner => owner === 'titan' || owner === 'titanNormal';
  let startingOwner = '';
  const ready = (async () => {
    try {
      const storage = await chrome.storage.local.get([KEY,titanSetting.key,titanSetting.legacy]);
      const saved = storage[KEY];
      if (!saved) return;
      // 别的标签页刚开始的任务不去碰；那个标签页没了，过一会儿再开游戏时让玩家自己决定
      if (saved.tab !== tabId()) {
        if (Date.now() - saved.at < 600000) return;
        job = { ...saved, tab: tabId(), phase: 'paused', reason: '上次离线抓 ' + saved.name + ' 没有做完' };
      } else job = saved;
      if (isTitan(job.owner) && !titanSetting.read(storage).on) { await stop(); return; }
      setTimeout(() => { if (job) void run(); }, 0);
    } catch {}
  })();
  void ready.then(() => { if (!job) done(); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const turnedOff = changes[titanSetting.key] && changes[titanSetting.key].newValue?.on !== true;
    if (changes.spiderStopAllTasksAt?.newValue || (turnedOff && isTitan(job?.owner || startingOwner))) void stop();
  });
  globalThis.SpiderOffline = {
    ready, settled,
    busy: () => !!job,
    // 刷新是自己做的，所以没开「刷新接续」时扫荡也要能接着跑
    holding: () => !!job || ended,
    handle(request) {
      if (request.type === 'mega-offline-start') {
        const options = request.options || {};
        if (startingOwner || job) return Promise.resolve({error:'已经有一个离线抓在进行'});
        startingOwner = options.owner || 'sweep';
        return start(options).finally(()=>{startingOwner='';});
      }
      if (request.type === 'mega-offline-stop') return stop().then(() => ({ stopped: true }));
      return { running: !!job, name: job?.name || '', phase: job?.phase || '', rolls: job?.rolls || 0 };
    }
  };
})();
