// 自动任务换图、开打时不动玩家正在看的页面。
// 地图上的按钮换好图后总会跳到战斗页；战斗在后台照样算，所以玩家在别的页面时，只调用换图那一步
(() => {
  'use strict';

  const watching = ns => ns.App.current === 'adventure';
  // 地图页要跟着标出新的位置；别的页面不重画，免得打断玩家
  const mark = ns => { if (ns.App.current === 'map') ns.App.refresh(); else ns.App.refreshHeader?.(); };
  window.SpiderGo = {
    chapter(ns, ch, restart) {
      const { Adventure } = ns, adv = Adventure.state;
      if (watching(ns)) return ns.Screens.adventure[restart ? 'restartChapter' : 'goChapter'](ch);
      if (restart || adv.chapter !== ch || adv.event || adv.zone) Adventure.setChapter(ch);
      mark(ns);
    },
    // tier：0 普通，1–5 精英档，6 异色
    zone(ns, id, tier = 0) {
      const zone = ns.Adventure.state.zone, now = zone?.chroma ? 6 : zone?.mcap ? 7 : zone?.elite || 0;
      if (watching(ns)) return ns.Screens.adventure.goZone(id, tier);
      if (zone?.id !== id || now !== tier) ns.Adventure.startZone(id, tier || undefined);
      // 门上的谜题要玩家自己答，不在战斗页时游戏会当成放弃
      if (ns.Adventure.state.zone?.riddle) ns.App.show('adventure'); else mark(ns);
    },
    league(ns, region, tier) {
      const league = ns.Adventure.state.league;
      if (watching(ns)) return ns.Screens.adventure.goLeague(region, tier);
      if (league?.reg !== region || league.tier !== tier) ns.Adventure.startLeague(region, tier);
      mark(ns);
    },
    raid(ns, region) {
      if (watching(ns)) return ns.Screens.adventure.goRaid(region);
      ns.Adventure.startRaid(region);
      if (!ns.CONFIG.SOLO) ns.Cloud?.pushNow?.();
      mark(ns);
    },
    candy(ns, floor) {
      window.SpiderFactorySwitch?.(ns.Game, true);
      try {
        if (watching(ns)) return ns.Screens.adventure.goCandy(floor);
        ns.Adventure.startTower(!!ns.CandyRun.ignoreLock(), 'candy', floor);
        mark(ns);
      } finally { window.SpiderFactorySwitch?.(ns.Game, !!ns.CandyRun.run()); }
    },
  };

  const cmds = {
    // 进入或重开一章。和地图上的「进入」「重新挑战」是同一个入口
    enter(ns, { ch, restart }) {
      const adv = ns.Adventure.state;
      if (ns.TabLock?.mine?.() === false) return { why: '存档正在别的标签页使用' };
      if (!(ch >= 0 && ch <= adv.unlocked)) return { why: '这一章还没有解锁' };
      if (restart && (adv.event || adv.zone || adv.tower || adv.league)) return { why: '正在打特殊战斗，不能重开' };
      const before = adv.nodes;
      window.SpiderGo.chapter(ns, ch, restart);
      const now = ns.Adventure.state;
      return now.chapter === ch && !now.zone && !now.event && (!restart || now.nodes !== before) ? {} : { why: '游戏没有换到这一章' };
    },
    where: ns => ({ id: ns.App.current || '' }),
    show(ns, { id }) {
      if (ns.App.current !== id) ns.App.show(id);
      return {};
    },
  };
  // 同步问答：事件派发完，结果就已经写回去了
  document.addEventListener('spider-page-request', event => {
    const { rid, cmd, ...args } = JSON.parse(event.detail), ns = window.SpiderMainOps?.ready();
    let data;
    try { data = ns && Object.hasOwn(cmds, cmd) ? cmds[cmd](ns, args) : { why: '等待游戏载入' }; }
    catch (error) { data = { why: String(error?.message || error) }; }
    document.dispatchEvent(new CustomEvent('spider-page-result', { detail: JSON.stringify({ rid, ...data }) }));
  });
})();
