// 总览页在游戏页里的部分：每小时收益的读数、今日待办、打开对应页面、吃树果
(() => {
  'use strict';

  const { add, blocked } = window.SpiderMainOps;
  const accountOf = save => save.trainer.id + ':' + save.trainer.since;

  /* ---------- 收益：读游戏自己的累计数 ---------- */
  const EXP_CANDIES = ['exp-candy-s', 'exp-candy-m', 'exp-candy-xl', 'exp-candy-big'];
  let xpBefore = null;
  // 两次读数之间，每只精灵涨了多少经验。升过阶、刚抓到的不算；吃过糖的那一次整个不算
  function xpGain(game, eaten) {
    const table = Array.from({ length: 6 }, (_, rank) => {
      const sums = [0, 0];
      for (let level = 1; level < 100; level++) sums[level + 1] = sums[level] + game.xpForNext(level, { rank });
      return sums;
    });
    const now = { scale: table[0][100], eaten, mons: new Map() };
    let sum = 0;
    for (const mon of game.S.mons) {
      const rank = game.rankOf(mon), total = table[rank][mon.level] + (mon.xp || 0), old = xpBefore?.mons.get(mon.uid);
      now.mons.set(mon.uid, [rank, total]);
      if (old?.[0] === rank && total > old[1]) sum += total - old[1];
    }
    const usable = xpBefore?.scale === now.scale && xpBefore.eaten === eaten;
    xpBefore = now;
    return usable ? sum : 0;
  }
  function income(_, ns) {
    if (!ns) return { ready: false };
    const game = ns.Game, save = game.S, stats = save.stats || {}, got = stats.itemIn || {}, used = stats.itemOut || {};
    const total = (from, keys) => keys.reduce((sum, key) => sum + (from[key] || 0), 0);
    return {
      ready: true, account: accountOf(save), owner: ns.TabLock?.mine?.() !== false,
      money: stats.earned || 0, xp: xpGain(game, total(used, [...EXP_CANDIES, 'rare-candy'])),
      rare: got['rare-candy'] || 0, candy: total(got, EXP_CANDIES), caught: stats.caught || 0, shiny: stats.shinyGot || 0,
      bought: (stats.spent?.shop || 0) + (stats.spent?.candy || 0),
    };
  }

  /* ---------- 今日待办 ---------- */
  function rowsOf(ns) {
    const { Game, Underground, CandyRun, BlocBoss, Raids, MegaRaid, WorldBoss, Tower, Noel, Fete, Fete15, FriendGifts, LegendZones } = ns;
    const now = Game.time(), tomorrow = Raids.nextDay(), rows = [];
    const push = (id, name, state, text, until, icon) => rows.push({ id, name, state, text, until: until > now ? until : 0, icon });

    if (Underground.unlocked()) {
      const back = Underground.slots().filter(slot => Underground.progress(slot).done).length, left = Underground.left();
      push('underground', '地下通道', left || back ? 'do' : 'done', [left ? `还能派 ${left} 次` : '', back ? `${back} 队等着领取` : ''].filter(Boolean).join('，'), Underground.dayEnds(), 'ui/explorer-kit');
    }
    // 糖果工厂和方块首领的规则一样
    for (const [id, name, boss, icon] of [['candy', '糖果工厂', CandyRun, 'items/rare-candy'], ['bloc', '方块首领', BlocBoss, 'items/mystery-candy']]) {
      const why = boss?.unlocked() ? window.SpiderPeekTeams(Game, () => boss.why()) : 'locked';
      if (why === 'locked') continue;
      const left = boss.perDay() - boss.runsToday();
      if (why === 'running') push(id, name, 'do', `正在打第 ${boss.run().floor} 层`, tomorrow, icon);
      else if (why === 'day') push(id, name, 'wait', '今天的内容还没载入', 0, icon);
      else push(id, name, why === 'played' ? 'done' : 'do', `还有 ${left} 次`, tomorrow, icon);
    }
    if (Raids.unlocked()) {
      const icon = 'ui/shiny-charm';
      if (!Raids.ready()) push('chroma', '异色团体战', 'wait', '今天的内容还没载入', 0, icon);
      else {
        const drawn = Raids.drawing() ? Raids.drawn() : null;
        const open = Raids.lane().filter(region => region.won && (!drawn || region.key === drawn)), left = open.filter(region => !Raids.done(region.key));
        if (Raids.drawing() && !drawn) push('chroma', '异色团体战', 'do', '今天还没抽', tomorrow, icon);
        else if (open.length) push('chroma', '异色团体战', left.length ? 'do' : 'done', left.length > 1 ? `还有 ${left.length} 个没抓` : `${Game.DEX[left[0]?.boss]?.name || ''}还没抓`, tomorrow, icon);
      }
    }
    const boss = MegaRaid?.unlocked() && !MegaRaid.closed() && ((MegaRaid.bosses?.() || []).find(id => MegaRaid.nextStep(id)) || MegaRaid.boss());
    if (boss) {
      const step = MegaRaid.nextStep(boss), name = Game.DEX[boss]?.name || '';
      push('mega', '传说超级团体战', step ? 'do' : 'done', step === 7 ? `${name}可以抓了` : step === 6 ? `${name}可以抓异色了` : `${name}，下一档是精英 ${step}`, MegaRaid.weekEnds(), 'ui/mega-symbol');
    }
    if (WorldBoss?.open()) {
      const state = WorldBoss.state(), left = WorldBoss.left(state), icon = 'items/star-piece';
      if (state.phase === 'shield') push('wb', '世界首领', left ? 'do' : 'done', `还能打 ${left} 次`, state.dayEnd, icon);
      else if (WorldBoss.catchable(state)) push('wb', '世界首领', 'do', '可以捕捉了', state.captureEnd, icon);
      else if (state.phase === 'capture') {
        // 抓到以后还有第二面护盾、精英档、抓异色
        const second = WorldBoss.second?.(), stage = Number(LegendZones.chromaStage?.(493)) || 0, tier = Number(LegendZones.eliteNext?.(493)) || 0, more = second && !second.fallAt ? WorldBoss.left(second) : 0;
        if (second && !second.fallAt) push('wb', '世界首领', more ? 'do' : 'done', `第二面护盾还能打 ${more} 次`, second.dayEnd, icon);
        else if (stage === 2) push('wb', '世界首领', 'do', '可以抓异色了', state.captureEnd, icon);
        else if (tier && LegendZones.eliteOpen?.(LegendZones.get(493))) push('wb', '世界首领', 'do', `下一档是精英 ${tier}`, state.captureEnd, icon);
      }
    }
    if (Noel?.open()) {
      const gifts = Noel.pending().length;
      if (gifts) push('home', '圣诞礼物', 'do', `${gifts} 个还没拆`, Date.parse(ns.CONFIG.NOEL.TO), 'xmas/gift');
    }
    for (const party of [Fete, Fete15]) {
      const ready = party?.open() ? party.ready().length : 0;
      if (ready) push('home', '限时庆典', 'do', `${ready} 份奖励没领`, Date.now() + party.msLeft(), 'ui/relic-gold');
    }
    if (Tower.unlocked()) {
      const run = Tower.run(), best = Tower.best()?.floor || 0, eggs = Tower.eggsWaiting(), icon = 'ui/vs-recorder';
      if (eggs) push('tower', '对战塔', 'do', `${eggs} 颗奖励蛋没开`, 0, icon);
      else push('tower', '对战塔', run || !best ? 'do' : 'done', run ? `正在打第 ${run.floor} 层` : best ? `本周打到第 ${best} 层` : '本周还没打', Tower.weekEnds(), icon);
    }
    const league = LegendZones.leaguePending();
    if (league.length) push('league', '精英联盟', 'do', `${league.length} 份奖励宝石没选`, 0, 'ui/medal-gold');
    const presents = FriendGifts?.ready() || 0, friends = FriendGifts && !FriendGifts.sentToday() ? FriendGifts.sendable().length : 0;
    if (presents || friends) push('friends', '好友礼物', 'do', [presents ? `${presents} 份没拆` : '', friends ? `${friends} 位还没送` : ''].filter(Boolean).join('，'), 0, 'ui/orange-mail');
    const eggs = Game.eggsWaitingN?.() || 0;
    if (eggs) push('pension', '培育屋', 'do', `${eggs} 颗蛋可以领`, 0, 'items/mystery-egg');
    return rows;
  }
  function todo(_, ns) {
    return ns ? { rows: rowsOf(ns), now: ns.Game.time() } : { error: '等待游戏载入。' };
  }
  function go({ id }, ns) {
    if (!ns) return { error: '等待游戏载入。' };
    if (id === 'league') {
      const [next] = ns.LegendZones.leaguePending();
      if (next) void ns.UI.leagueGemPick(next.reg, next.tier);
    } else if (['candy', 'bloc', 'chroma', 'mega', 'wb', 'home'].includes(id)) ns.Screens.raid.open(id);
    else ns.App.show(id);
    return { ok: true };
  }

  /* ---------- 树果 ---------- */
  function berries(_, ns) {
    if (!ns) return { error: '等待游戏载入。' };
    const game = ns.Game, now = game.time();
    const list = Object.entries(ns.CONFIG.BUFF_BERRIES).map(([key, { family, mult, tier, only }]) => {
      const buff = game.buff(family, now);
      return { key, family, mult, tier, only, name: ns.UI.itemName(key), have: game.itemCount(key), left: buff?.key === key ? buff.until - now : 0, busy: !!buff && buff.key !== key ? buff.until - now : 0 };
    });
    return { list, account: accountOf(game.S), owner: ns.TabLock?.mine?.() !== false };
  }
  // 库存少 1、时长变长，才算吃成功
  function eat({ key, keep }, ns) {
    const why = blocked(ns);
    if (why) return { error: why };
    const game = ns.Game, { family } = ns.CONFIG.BUFF_BERRIES[key], until = () => { const buff = game.buff(family, game.time()); return buff?.key === key ? buff.until : 0; };
    const have = game.itemCount(key), before = until();
    if (have <= keep) return { short: true };
    game.useBuffBerry(key);
    const ate = game.itemCount(key) === have - 1 && until() > Math.max(before, game.time());
    if (ate) { game.save(); ns.App.refresh(); }
    return { ate, have: game.itemCount(key), left: until() - game.time() };
  }

  // 物品的中文名，战利品清单用
  const itemNames = (_, ns) => ({ names: { ...ns.ITEM_NAMES } });

  add({ income, todo, go, berries, 'berry-eat': eat, 'item-names': itemNames });
})();
