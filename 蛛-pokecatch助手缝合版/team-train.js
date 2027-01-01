// 自动练级：队伍里留几个位置给要练的，练满一只换下一只，伙伴跟着换；自选名单和培育屋共用。算和换都在 road-live.js，这里管什么时候做
(() => {
  'use strict';
  if (globalThis.SpiderTrainRequest) return;
  const KEY = 'spiderTeamTrainV1', RUN = 'spiderTeamTrainRunV1', PICKS = 'spiderTrainPicksV1', PEN = 'spiderPenTrainV1', LOOK = 10000, WATCH = 600000;
  const clean = saved => ({ on: saved?.on === true, account: saved?.account || null, seats: Math.min(5, Math.max(1, Math.floor(Number(saved?.seats)) || 2)), buddy: saved?.buddy !== false });
  const cleanPicks = saved => ({ account: saved?.account || null, uids: Array.isArray(saved?.uids) ? [...new Set(saved.uids.filter(uid => typeof uid === 'string' && uid.length < 40))].slice(0, 300) : [] });
  let set = clean(), run = null, picks = cleanPicks(), wide = true, more = false, note = '', nextAt = 0, busy = false, loaded = false, ease = 0, watch = null, view = null;
  const store = data => chrome.storage.local.set(data).catch(() => {});
  const log = text => globalThis.SpiderLog?.note?.('team', text);
  const ROMAN = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ'], who = x => (x.rank ? (ROMAN[x.rank] || x.rank) + ' 阶' : '') + (x.shiny ? '异色' : '') + x.name + ' ' + x.level + ' 级';

  let seq = 0;
  function call(cmd, args) {
    const rid = 'team-train-' + (++seq);
    let reply = null;
    const receive = event => { try { const data = JSON.parse(String(event.detail)); if (data?.rid === rid) reply = data; } catch { /* 别人的消息 */ } };
    document.addEventListener('spider-road-result', receive);
    document.dispatchEvent(new CustomEvent('spider-road-request', { detail: JSON.stringify({ ...args, cmd, rid }) }));
    document.removeEventListener('spider-road-result', receive);
    if (!reply?.ok) throw Error(reply?.text || '请先打开游戏');
    return reply.data;
  }
  const keepRun = next => { if (JSON.stringify(next) === JSON.stringify(run)) return; run = next || null; void store({ [RUN]: run }); };
  const save = patch => { set = clean({ ...set, ...patch }); nextAt = 0; ease = 0; watch = null; return store({ [KEY]: set }); };
  // 别的存档的名单不拿来用；导入的还没写是哪个存档，先照用
  const picksOf = account => !picks.account || !account || picks.account === account ? picks.uids : [];

  // 打输得多，说明带的新手太多：十分钟里输两次就少带一只
  function easeOff({ chapter, deaths }) {
    if (!watch || watch.chapter !== chapter || Date.now() - watch.at > WATCH || !run) { watch = { chapter, deaths, at: Date.now() }; return; }
    if (deaths - watch.deaths < 2 || ease >= set.seats) return;
    ease++;
    watch = { chapter, deaths, at: Date.now() };
    log('十分钟里打输了两次，先少带 1 只');
    nextAt = 0;
  }
  async function step() {
    const stopping = !set.on;
    if (globalThis.SpiderEggKeeper?.borrowing?.()) { note='孵蛋托管暂借队员，归还后恢复练级'; nextAt=Date.now()+1000; return; }
    if (globalThis.SpiderFarmTeamBusy?.()) { note = '正在为石头换队员，换完再接着练'; nextAt = Date.now() + LOOK; return; }
    const ask = apply => call('team-train', { account: stopping ? undefined : set.account || undefined, seats: Math.max(0, set.seats - ease), wide, more, picks: picksOf(set.account), buddy: set.buddy, run, stop: stopping, apply });
    const reply = ask(true);
    if (!stopping && set.account && reply.account !== set.account) { note = '换了存档，队伍练级已关'; await save({ on: false }); return; }
    // 导入的名单没写是哪个存档的：里面有这个存档的精灵就认下来
    if (picks.uids.length && !picks.account) { const own = new Set(call('train-box', { uids: picks.uids }).box.map(x => x.uid)); if (picks.uids.some(uid => own.has(uid))) { picks = { ...picks, account: reply.account }; void store({ [PICKS]: picks }); nextAt = 0; } }
    if (!stopping && !set.account) { set.account = reply.account; void store({ [KEY]: set }); }
    keepRun(reply.run);
    view = reply;
    nextAt = Date.now() + (reply.done ? 600 : LOOK);
    if (reply.moved) log('您自己换过队伍，按现在的队伍接着练');
    // 关掉以后只放回一次。原来的队员都不在电脑里，就不再惦记着，免得过几小时突然换队
    if (reply.error && stopping) { keepRun(run?.parked || null); note = ''; log('没换回原来的队伍：' + reply.error); return; }
    if (reply.error) { note = reply.error; nextAt = Date.now() + 60000; return; }
    if (reply.done) {
      const text = reply.back ? '原来的队伍放回去了' + (reply.lost ? '，有 ' + reply.lost + ' 只现在不在电脑里' : '') : reply.pal ? '伙伴换成' + who(reply.pal) : who(reply.next.in) + (reply.next.back ? '回到队伍' : '上场') + (reply.next.out ? '，换下' + who(reply.next.out) : '');
      log(text);
      note = text;
      return;
    }
    if (reply.busy) { note = { tab: '游戏已在别的页面打开，这里先停着', catchup: '游戏正在补算离开期间的进度', special: '正在打神兽、联盟或活动，那里不给经验，回到野外再接着练', roam: '正在打游走的神兽，打完再接着练', mine: '原来的队员都去挖矿了，回来就换回去' }[reply.busy]; return; }
    if (stopping) { note = reply.parked ? '另一边的队伍，等回到那边再放回去' : ''; return; }
    easeOff(reply);
    const { learners = [], left } = reply, soon = learners.filter(x => x.soon);
    note = reply.missing && !learners.length ? '名单里的现在都不在手里，先停着。' : reply.over && !learners.length ? '名单里的都练满了。' : (learners.length ? '正在练：' + learners.map(who).join('、') + (soon.length ? '（' + (soon.length < learners.length ? soon.map(x => x.name).join('、') : '') + '到下个宝可梦中心或重开这一章时上场）' : '') : '队伍里没有要练的') + (reply.buddy && set.buddy ? '。伙伴：' + reply.buddy.name : '') + (left ? '。还有 ' + left + ' 只排着' : learners.length ? '' : '，也没有排着的了') + (ease ? '。打输过，先少带 ' + ease + ' 只' : '') + '。';
  }
  async function tick() {
    if (!loaded || busy || !set.on && !run || Date.now() < nextAt || document.querySelector('.ti-go,.title-fx')) return;
    busy = true;
    try { await step(); } catch (error) { note = error.message; nextAt = Date.now() + LOOK; } finally { busy = false; }
  }
  setInterval(() => void tick(), 1000);

  void chrome.storage.local.get([KEY, RUN, PICKS, PEN]).then(saved => {
    set = clean(saved[KEY]); picks = cleanPicks(saved[PICKS]); wide = saved[PEN]?.wide !== false; more = saved[PEN]?.more === true;
    run = Array.isArray(saved[RUN]?.team) ? saved[RUN] : null;
    loaded = true;
    // 网页刚打开时马上告诉游戏页：换下来的打手先别拿去交换
    void tick();
  }).catch(() => { loaded = true; });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[KEY]) { set = clean(changes[KEY].newValue); nextAt = 0; }
    if (changes[PICKS]) { picks = cleanPicks(changes[PICKS].newValue); nextAt = 0; }
    if (changes[PEN]) { wide = changes[PEN].newValue?.wide !== false; more = changes[PEN].newValue?.more === true; nextAt = 0; }
    if (changes.spiderStopAllTasksAt?.newValue && set.on) void save({ on: false });
  });

  globalThis.SpiderTrainRequest = async request => {
    try {
      if (request.type === 'mega-train-read') return { team: { ...set, note, away: run ? view?.away || 0 : 0 }, wide, more, pen: globalThis.SpiderEggKeeper?.training?.() || null, picks: picks.uids, account: picks.account };
      if (request.type === 'mega-train-box') return { ok: true, ...call('train-box', { uids: picks.uids }) };
      if (request.type === 'mega-train-team') { await save({ ...request.patch, ...typeof request.patch?.on === 'boolean' ? { account: null } : {} }); void tick(); return { ok: true }; }
      if (request.type === 'mega-train-picks') {
        const { account } = call('train-box', {});
        picks = cleanPicks({ account, uids: request.uids });
        nextAt = 0;
        await store({ [PICKS]: picks });
        return { ok: true };
      }
    } catch (error) { return { error: error.message }; }
    return { error: '未知操作' };
  };
  (globalThis.SpiderTaskHooks ||= {}).team = {
    name: '队伍自动练级', background: true,
    state: () => ({ on: set.on, note: set.on ? note || '正在看队伍' : run ? note || '正在把原来的队伍放回去' : '队里留几个位置，练满一只换下一只' }),
    set: on => save({ on, account: null }).then(() => ''),
  };
})();
