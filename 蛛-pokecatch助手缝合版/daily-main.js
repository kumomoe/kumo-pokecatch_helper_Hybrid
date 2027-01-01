// 一键日常的游戏侧：糖果工厂和方块首领。只调用游戏自己的入口，不碰存档
(() => {
  'use strict';
  const ns = () => window.__SPIDER_ROAD_NS__;
  const WHY = { locked: '还没解锁', day: '今天的内容还没读到', played: '今天打完了', team: '还没选队伍', away: '有队员不在电脑里（在地下通道、培育屋或挂着交换），等它回来或换一只', running: '正在打' };
  // 游戏的 why()、picked() 会顺手把这会儿不在电脑里的队员从队伍里删掉，回来了也不会补。只是看一眼，不能动玩家的队伍：看完照原样放回
  function peek(game, read) {
    const teams = game?.S?.eventTeams || {}, before = ['candy', 'bloc'].filter(key => Array.isArray(teams[key])).map(key => [teams[key], [...teams[key]]]);
    try { return read(); } finally { for (const [list, old] of before) if (list.length !== old.length) list.splice(0, list.length, ...old); }
  }
  window.SpiderPeekTeams = peek;
  // 队伍里有几只现在不在电脑里
  const awayIn = (game, key) => { const here = new Set(game.S.mons.map(mon => mon.uid)); return (game.S.eventTeams?.[key] || []).filter(uid => !here.has(uid)).length; };
  const team = list => list.map(mon => ({ id: mon.id, shiny: !!mon.shiny, level: mon.level }));
  // 只有原先关着才借用开关。按存档记录，刷新后仍能收尾。
  function factorySwitch(game, running) {
    const s = game?.S, trainer = s?.trainer;
    if (trainer?.id == null || ns().TabLock?.mine?.() === false) return;
    const key = 'spiderFactorySwitch:' + trainer.since + ':' + trainer.id;
    try {
      if (running && s.autoSwitch === false && !localStorage.getItem(key)) {
        localStorage.setItem(key, 'off');
        s.autoSwitch = true;
      } else if (!running && localStorage.getItem(key) === 'off') {
        if (s.autoSwitch === true) { s.autoSwitch = false; game.save(); }
        localStorage.removeItem(key);
      }
    } catch { /* 无法保存恢复标记时不接管 */ }
  }
  window.SpiderFactorySwitch = factorySwitch;
  function state() {
    const all = ns();
    return all?.Game?.S ? peek(all.Game, look) : null;
  }
  function look() {
    const { Game, CandyRun, BlocBoss, Cloud, TabLock, CatchUp, Adventure } = ns() || {};
    if (!CandyRun || !BlocBoss) return null;
    if (!CandyRun.today()) void CandyRun.loadDay?.();
    if (!BlocBoss.today()) void BlocBoss.loadDay?.();
    // 缺了人就去打，会白用掉一次。要在 why() 之前数
    const whyOf = (boss, away) => { const why = boss.why(); return away && (!why || why === 'team') ? 'away' : why; };
    const missing = ['candy', 'bloc'].map(key => awayIn(Game, key)), candyWhy = whyOf(CandyRun, missing[0]), blocWhy = whyOf(BlocBoss, missing[1]);
    const run = CandyRun.run(), adv = Adventure?.state || {};
    const inFactory = !!run || adv.tower?.kind === 'candy';
    const blocked = key => typeof CatchUp?.[key] === 'function' ? CatchUp[key]() : CatchUp?.[key];
    factorySwitch(Game, inFactory);
    return {
      day: CandyRun.today()?.day || BlocBoss.today()?.day || '',
      owner: TabLock?.mine?.() !== false,
      ready: TabLock?.mine?.() !== false && !Cloud?.checking && !['busy','held','pending','launching'].some(blocked) && !document.querySelector('.ti-go,.title-fx'),
      // 正在联盟、区域、团体战里时不能开工厂
      free: !(adv.league || adv.zone || adv.tower || adv.event),
      place: inFactory ? '' : adv.league ? '精英联盟' : adv.tower ? '对战塔' : adv.zone ? '神兽' : adv.event && !adv.event.raid ? '活动' : '',
      candy: { why: inFactory ? 'running' : candyWhy, text: WHY[candyWhy] || '', type: CandyRun.today()?.type || '', runs: CandyRun.runsToday(), perDay: CandyRun.perDay(), team: team(CandyRun.picked()), floor: run?.floor || 0, best: CandyRun.best() },
      bloc: { playing: !!ns().Screens.bloc?.playing?.(), why: blocWhy, text: WHY[blocWhy] || '', boss: BlocBoss.today()?.boss || 0, taste: BlocBoss.today()?.taste || '', runs: BlocBoss.runsToday(), perDay: BlocBoss.perDay(), team: team(BlocBoss.picked()) },
    };
  }
  function act(op, late) {
    const { CandyRun, BlocBoss } = ns();
    const now = state();
    if (!now?.ready) return { error: '游戏还没准备好，或者存档在别的标签页里' };
    // 打完一场会出一张结算卡，点了「OK」才能打下一场
    const card = document.querySelector('#screen-raid.active .bb-recap .mp-go');
    if (op === 'bloc-close') { card?.click(); return { ok: true }; }
    if (op === 'bloc') {
      if (card) { card.click(); return { busy: true }; }
      if (now.bloc.why) return { error: '方块首领：' + now.bloc.text };
      const { Screens, App } = ns();
      // 说清楚在等什么：以前只回「忙」，挡了一夜也看不出是哪个窗口
      const box = document.querySelector('#modal-root.open');
      if (box) return { busy: true, why: '游戏里开着窗口' + ((box.querySelector('h2,h3')?.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24).replace(/^(.+)$/, '「$1」')) };
      if (Screens.bloc.playing()) return { busy: true, why: '上一场的动画还没放完' };
      // 看不见时放不了动画，先等；等太久就照样开打，免得当天这一次作废
      if (document.hidden && !late) return { busy: true, why: '游戏页面没有显示在屏幕上' };
      if (App.current !== 'raid' || Screens.raid.page() !== 'bloc') {
        Screens.raid.open('bloc');
        return { busy: true, why: '正在打开方块首领的页面' };
      }
      const go = document.querySelector('#screen-raid.active [data-bb-go]');
      if (!go || go.disabled || !go.getClientRects().length) return { busy: true, why: '「攻击」按钮还不能点' };
      go.click();
      return BlocBoss.runsToday() === now.bloc.runs + 1 || Screens.bloc.playing() ? {ok:true} : { error:'方块首领：没有确认开战，请查看游戏页面' };
    }
    if (op === 'candy') {
      if (now.candy.why) return { error: '糖果工厂：' + now.candy.text };
      if (!now.free) return { busy: true };
      window.SpiderGo.candy(ns(), 1);
      return CandyRun.run() ? { ok: true } : { error: '糖果工厂：游戏没有开始，请到游戏里看一下' };
    }
    return { error: '不认识的操作' };
  }
  setInterval(() => {
    const game = ns()?.Game;
    if (game?.S?.trainer && ns().CandyRun) factorySwitch(game, !!game.S.candy?.run || ns().Adventure?.state?.tower?.kind === 'candy');
  }, 1000);
  document.addEventListener('spider-daily-request', event => {
    const { id, op, late } = JSON.parse(event.detail);
    let reply;
    try { reply = { id, ...(op === 'state' ? { state: state() } : act(op, late)) }; }
    catch (error) { reply = { id, error: String(error?.message || error) }; }
    document.dispatchEvent(new CustomEvent('spider-daily-result', { detail: JSON.stringify(reply) }));
  });
})();
