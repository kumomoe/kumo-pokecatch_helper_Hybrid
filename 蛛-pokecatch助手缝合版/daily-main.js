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
    return {
      owner: TabLock?.mine?.() !== false,
      ready: TabLock?.mine?.() !== false && !(typeof CatchUp?.busy === 'function' ? CatchUp.busy() : CatchUp?.busy),
      // 正在联盟、区域、团体战里时不能开工厂
      free: !(adv.league || adv.zone || adv.tower || adv.event),
      candy: { why: candyWhy, text: WHY[candyWhy] || '', type: CandyRun.today()?.type || '', runs: CandyRun.runsToday(), perDay: CandyRun.perDay(), team: team(CandyRun.picked()), floor: run?.floor || 0, best: CandyRun.best() },
      bloc: { why: blocWhy, text: WHY[blocWhy] || '', boss: BlocBoss.today()?.boss || 0, taste: BlocBoss.today()?.taste || '', runs: BlocBoss.runsToday(), perDay: BlocBoss.perDay(), team: team(BlocBoss.picked()) },
    };
  }
  function act(op) {
    const { CandyRun, BlocBoss } = ns();
    const now = state();
    if (!now?.ready) return { error: '游戏还没准备好，或者存档在别的标签页里' };
    if (op === 'bloc') {
      if (now.bloc.why) return { error: '方块首领：' + now.bloc.text };
      const result = BlocBoss.attack();
      return result && BlocBoss.runsToday() === now.bloc.runs + 1 ? { ok: true, step: result.step, record: !!result.record } : { error: '方块首领：没有确认打成，请到游戏里看一下' };
    }
    if (op === 'candy') {
      if (now.candy.why) return { error: '糖果工厂：' + now.candy.text };
      if (!now.free) return { busy: true };
      window.SpiderGo.candy(ns(), 1);
      return CandyRun.run() ? { ok: true } : { error: '糖果工厂：游戏没有开始，请到游戏里看一下' };
    }
    return { error: '不认识的操作' };
  }
  document.addEventListener('spider-daily-request', event => {
    const { id, op } = JSON.parse(event.detail);
    let reply;
    try { reply = { id, ...(op === 'state' ? { state: state() } : act(op)) }; }
    catch (error) { reply = { id, error: String(error?.message || error) }; }
    document.dispatchEvent(new CustomEvent('spider-daily-result', { detail: JSON.stringify(reply) }));
  });
})();
