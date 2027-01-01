// 背包类模块在游戏页里的部分：读老虎机的累计数、代币能换的奖品、卖一种道具。卖道具用游戏自己的函数，它会扣数量、加钱并保存
(() => {
  'use strict';

  const { add, blocked } = window.SpiderMainOps;
  const accountOf = save => JSON.stringify([save.trainer.id, save.trainer.since]);
  const whole = value => Math.max(0, Math.floor(Number(value) || 0));

  // 存档要过几秒才落盘，这里读的是当下的数
  function slots(_, ns) {
    if (!ns) return { error: blocked(ns) };
    const { Game: game, CatchUp, TabLock } = ns, n = game.S.casino?.n || {};
    return {
      account: accountOf(game.S), taken: TabLock?.mine?.() === false, held: !!CatchUp?.held,
      money: whole(game.S.money), coins: whole(game.itemCount('coin')), sq: { ...n.sq }, spins: whole(n.spins), spent: whole(n.spent), won: whole(n.won),
    };
  }
  // 代币能换到什么。只读，不替玩家换
  function shop({ gauge, cup, ball }, ns) {
    if (!ns) return { error: blocked(ns) };
    const { Game: game, CONFIG, STORY, UI } = ns, save = game.S, casino = save.casino || {}, n = casino.n || {};
    const reached = region => { const first = STORY.firstChapterOf(region); return first >= 0 && (save.adv?.unlocked ?? 0) >= first; };
    const card = id => ({ id, name: game.DEX[id]?.name || '#' + id });
    // 奖品精灵：走到哪个地区，那里和之前的游戏城都能换。同一只在几处都有时留便宜的
    const here = CONFIG.CASINOS.findIndex(place => place.regions.includes(game.shopRegion().key)), now = STORY.regionOf(save.adv?.chapter || 0)?.key, best = new Map();
    CONFIG.CASINOS.forEach((place, i) => {
      if (i > here && !place.regions.includes(now)) return;
      for (const { id, level, price } of place.prizes) if (!(best.get(id)?.price <= price)) best.set(id, { ...card(id), level, price, have: !!save.dex?.[id] });
    });
    // 弹珠台：投进去的代币攒满一档，送一只异色
    const tiers = casino.kFrom != null || reached('kalos') ? 5 : casino.mFrom != null || reached('unova') ? 4 : casino.zFrom != null || reached('sinnoh') ? 3 : 2;
    const got = Array.isArray(casino.got) ? casino.got : n.paid ? null : [];
    const left = got ? [...Array(tiers).keys()].filter(i => !got.includes(i)) : [], stage = (casino.stage || 0) % tiers;
    const first = left.includes(stage) ? stage : left.find(i => i > stage) ?? left[0], order = [...left.filter(i => i >= first), ...left.filter(i => i < first)];
    let sum = -(first === stage ? Math.min(casino.gauge || 0, gauge[first]?.[0] || 0) : 0);
    const shinies = order.map(i => ({ ...card(gauge[i][1]), shiny: true, price: sum += gauge[i][0], have: !!save.dex?.[gauge[i][1]]?.shiny }));
    // 神秘杯的奖品按顺序排好了，打进杯子就拿下一个
    const stones = game.shopStones(), candies = Object.keys(CONFIG.EXP_CANDIES), start = whole(n.mys);
    const cups = Array.from({ length: 6 }, (_, i) => {
      let roll = game.fixedRoll('mys', start + i) * 100, id = (cup.find(([, odds]) => (roll -= odds) < 0) || cup[0])[0];
      if (id === 'stone') id = stones[Math.floor(game.fixedRoll('mys', start + i, 1) * stones.length)];
      let size = candies.indexOf(id);
      while (size > 0 && !game.shopUnlocked({ id: candies[size] })) size--;
      if (size >= 0) id = candies[size];
      // 有几种树果的图放在 ui 文件夹里，不在 items
      const [, folder, file] = /(\w+)\/([\w-]+)\.png/.exec(UI.itemSrc(id)) || [];
      return { name: UI.itemName(id), icon: folder && folder !== 'items' ? '../' + folder + '/' + file : file || id };
    });
    return {
      prizes: [...best.values()], locked: CONFIG.CASINOS.length - 1 - here,
      pachinko: game.regionDone('kanto') ? { ball, shinies, cups } : null,
      pusher: game.regionDone('kalos') ? { cost: ns.CoinPusher?.DEF?.COIN || 10 } : null,
    };
  }
  function sell({ id, qty, keep, account }, ns) {
    const why = blocked(ns);
    if (why) return { error: why };
    const game = ns.Game;
    if (accountOf(game.S) !== account) return { error: '存档换了。' };
    const have = game.itemCount(id), n = Math.min(qty ?? have, have - whole(keep));
    if (!(n > 0)) return { sold: 0, got: 0, have };
    // 没复活过的化石游戏不收，价钱是 0：跳过它，别的照卖
    if (!(game.sellPrice(id) > 0)) return { sold: 0, got: 0, have, refused: true };
    const money = game.S.money, got = game.sell(id, n);
    if (!got || game.itemCount(id) !== have - n || game.S.money !== money + got) return { error: '游戏没有卖成功。' };
    ns.App.refresh();
    return { sold: n, got, have: have - n };
  }
  add({ 'slots-now': slots, 'casino-shop': shop, 'sell-item': sell });
})();
