// 「自动重挂」在游戏页里的部分：只读。把挂单、手续费、能换的精灵和规则数值交给 trade-auto*.js，成交判断沿用 road-live.js 的重放结果
(() => {
  'use strict';

  const round = value => Math.round(value * 1e6);

  // 按已知公式自己算一遍等待分钟数（异色还有需求档位），和游戏给的对得上才算核对过
  function waitChecked(market, rule, mon, want, given, demand) {
    const wanted = { id: want, level: mon.level, ivs: null };
    if (mon.shiny) {
      const extra = one => market.monScore(one) / market.score(one.id);
      const ratio = market.shinyScore(mon.id) / market.shinyScore(want) * extra(mon) / extra(wanted);
      if (demand !== rule.SHINY_DEMAND.filter(line => ratio >= line).length) return false;
      if (!demand) return given === null;
      return round(given) === round(Math.max(rule.MIN, rule.BASE * Math.pow(rule.SHINY_WAIT / 1.2 / ratio, rule.K)));
    }
    const minutes = Math.max(rule.MIN, rule.BASE * Math.pow(market.monScore(wanted) / market.monScore(mon), rule.K));
    return given === null ? minutes > rule.MAX : round(minutes) === round(given);
  }

  // 除了 mon 自己以外，游戏的选择窗口里还有没有看上去一样的。收藏的等不能换的，窗口里点不了，不算
  function twinsOf(game, mon) {
    const same = other => other.uid !== mon.uid && other.id === mon.id && !!other.shiny === !!mon.shiny && other.level === mon.level;
    const last = game.roadLastUid();
    return [...game.S.mons.filter(other => same(other) && !game.tradeBlock(other, { last })), ...game.pension().mons.map(slot => slot.mon).filter(same)].map(other => other.uid);
  }

  // 撤回后会挂不出去、或挂出去不划算的情形
  function blockedBy(ns, order) {
    const game = ns.Game, save = game.S, market = ns.WorldTrade, rule = ns.CONFIG.WORLD_TRADE, mon = order.mon, want = order.want;
    if (save.link) return '两边地区分开时不自动操作';
    if (ns.Cloud?.hold) return '游戏暂停了您的交换';
    if (twinsOf(game, mon).length) return '有同种同等级的另一只，分不清';
    // 队里没有能战斗的时，撤回来的这只会顶上去，就挂不出去了
    if (!game.teamMons().some(member => game.curHp(member) > 0)) return '队伍全倒下了';
    const others = [save.tradeOut, ...save.worldOuts].filter(other => other && other !== order);
    if (others.length >= (rule.OFFERS || 1)) return '没有空的交换位';
    if (!canWant(ns, want, !!mon.shiny)) return '这一种现在不能再要';
    if (!mon.shiny) return '';
    if (game.tradePreview(want, true, mon.reg, mon.uid, mon.level)?.dup) return '想要的异色已经有了，再换来会变成经验';
    return shinyLeft(ns, mon.id, others) > 0 ? '' : '今天这种稀有度的异色次数用完了';
  }

  // 每种稀有度每天能换几只异色，今天挂着的也占次数
  function shinyLeft(ns, id, orders) {
    const market = ns.WorldTrade, today = market.day().d, tier = market.tier(id);
    return market.shinyLeft(id) - orders.filter(other => other.mon?.shiny && (other.day || today) === today && market.tier(other.mon.id) === tier).length;
  }

  // 游戏挂单时肯不肯让您要这一种
  function canWant(ns, id, shiny) {
    const game = ns.Game, dex = game.DEX[id], forms = ns.FORMS;
    if (!dex || dex.legendary || dex.mythical || dex.unique || dex.mega || !game.questTrade(id, shiny)) return false;
    if (forms?.baseOf?.(id) === 666 && id !== 666 && forms.vivillonAll && !forms.vivillonAll().includes(id)) return false;
    return !shiny || !!game.shinyTradeOk(id);
  }

  // 需求档位：异色由游戏直接给，普通按等待分钟数分
  function pairInfo(ns, mon, want) {
    const market = ns.WorldTrade, wait = market.delayMin(mon, want), shiny = !!mon.shiny;
    const demand = shiny ? market.shinyDemand(mon, want) : wait === null ? 0 : wait <= 5 ? 3 : wait <= 20 ? 2 : 1;
    return { shiny, wait, demand, demandNow: demand, checked: waitChecked(market, ns.CONFIG.WORLD_TRADE, mon, want, wait, demand) };
  }

  function readOrder(ns, order, result) {
    const game = ns.Game, market = ns.WorldTrade, mon = order.mon, want = order.want, known = !!game.DEX[want];
    const wait = known ? market.delayMin(mon, want) : null;
    const demandNow = known && mon.shiny ? market.shinyDemand(mon, want) : order.dem;
    const { at, tx, tp, tf, tr, tt, ta, t0 } = order;
    return {
      id: String(order.id), uid: mon.uid, species: mon.id, level: mon.level, shiny: !!mon.shiny, want,
      name: game.DEX[mon.id].name, tier: game.tierIndex(mon.id), wantTier: known ? game.tierIndex(want) : -1,
      sending: order.sending === true, expires: order.expires, no: result?.no, ready: result?.ready,
      sure: order.sure === true, demand: order.dem, demandNow, plan: { at, tx, tp, tf, tr, tt, ta, t0 },
      wait, waitChecked: known && waitChecked(market, ns.CONFIG.WORLD_TRADE, mon, want, wait, demandNow),
      paid: order.paid, fee: Math.round(game.tradeFee(mon) / 2), money: game.walletMoney(game.groupOf(mon.reg)),
      blocked: known ? blockedBy(ns, order) : '',
    };
  }

  const allOrders = save => [save.tradeOut, ...(Array.isArray(save.worldOuts) ? save.worldOuts : [])].filter(Boolean);

  // 这一只现在在哪：here 在队伍或电脑，out 挂着，away 在培育屋或地下，gone 找不到
  function whereIs(game, uid) {
    const save = game.S, mon = save.mons.find(item => item.uid === uid);
    if (mon) return { where: 'here', mon, twins: twinsOf(game, mon) };
    const order = allOrders(save).find(item => item.mon?.uid === uid);
    if (order) return { where: 'out', mon: order.mon };
    const other = game.ownedMons().find(item => item?.uid === uid);
    return { where: other ? 'away' : 'gone', mon: other };
  }

  // 要留意的理由：team 在队伍里，kept 留作别的队伍（含存好的预设队伍），gem 宝石页替它留着宝石，grow 图鉴里还有没点亮的要靠它进化，only 只有这一只，best 同种里没有等级和阶数都不比它低的
  function flagger(ns) {
    const game = ns.Game, save = game.S, grows = window.SpiderTradeKeep?.grower?.(ns) || (() => false), holds = window.SpiderGemPlan?.readHolds?.(save.trainer.id + ':' + save.trainer.since) || {}, team = new Set(save.team), presets = [save.teamSets, save.link?.stash?.teamSets].flatMap(sets => Array.isArray(sets?.list) ? sets.list.flat() : []);
    const kept = new Set([...window.SpiderTrainHeld || [], ...window.SpiderEggHeld || [], ...window.SpiderRoamTeam?.() || [], ...Object.values(save.eventTeams || {}).flat(), ...Object.values(save.teamAway || {}).flat().map(row => row?.[0]), ...presets, save.buddy?.uid, ...window.SpiderMineReservedUids?.() || []]);
    const kin = {}, kinOf = mon => kin[mon.id + (mon.shiny ? 's' : '')] ||= [];
    for (const mon of game.ownedMons()) if (mon) kinOf(mon).push(mon);
    return mon => {
      const others = kinOf(mon).filter(other => other.uid !== mon.uid);
      const flags = [];
      if (team.has(mon.uid)) flags.push('team');
      if (kept.has(mon.uid)) flags.push('kept');
      if (holds[mon.uid]?.target > (mon.rank || 0)) flags.push('gem');
      if (grows(mon)) flags.push('grow');
      if (!others.length) flags.push('only');
      else if (!others.some(other => other.level >= mon.level && (other.rank || 0) >= (mon.rank || 0))) flags.push('best');
      return flags;
    };
  }

  // ---------- 进化链 ----------
  // 每一种由哪几种进化来。多边兽那样在游戏里不能进化、但算一家的也接上
  let parents = null;
  function parentsOf(ns, id) {
    if (!parents) {
      parents = {};
      const link = (from, to) => { const list = parents[to] ||= []; if (!list.includes(from)) list.push(from); };
      for (const [from, ways] of Object.entries(ns.EVOLUTIONS || {})) for (const way of ways) link(Number(from), way.to);
      for (const [to, way] of Object.entries(ns.Game.PREVO || {})) if (way?.from) link(way.from, Number(to));
    }
    // 彩粉蝶的花纹、雌雄的样子没有单独写由谁进化来，按本体的算
    return parents[id] || parents[ns.FORMS?.baseOf?.(id)] || [];
  }

  // 同一条进化链上，手里更高的（above）和更低的（below）是哪几只：有异色雷丘才算异色皮卡丘，普通和异色各算各的。挂着的那几只要换出去了，不算有
  function kinOf(ns) {
    const groups = new Map(), above = new Map(), below = new Map(), push = (map, key, uids) => map.set(key, [...map.get(key) || [], ...uids]);
    for (const mon of ns.Game.ownedMons()) if (mon) push(groups, mon.id + (mon.shiny ? 's' : ''), [mon.uid]);
    for (const [kind, uids] of groups) {
      const tail = kind.endsWith('s') ? 's' : '', found = new Set();
      const climb = id => { for (const from of parentsOf(ns, id)) if (!found.has(from + tail)) { found.add(from + tail); climb(from); } };
      climb(parseInt(kind, 10));
      for (const low of found) { push(above, low, uids); if (groups.has(low)) push(below, kind, groups.get(low)); }
    }
    return mon => { const key = mon.id + (mon.shiny ? 's' : ''), up = above.get(key) || [], down = below.get(key) || []; return { higher: up.length > 0, lower: down.length > 0, above: up, below: down, same: groups.get(key)?.filter(uid => uid !== mon.uid) || [] }; };
  }

  // 以后还能进化几次：呱呱泡蛙 2，冰伊布 0
  const ahead = {};
  const stagesAhead = (ns, id) => ahead[id] ??= Math.max(0, ...(ns.EVOLUTIONS?.[id] || []).filter(way => way.to !== id && ns.Game.DEX[way.to]).map(way => 1 + stagesAhead(ns, way.to)));

  const strengthOf = (market, mon) => mon.shiny ? market.shinyScore(mon.id) * market.monScore(mon) / market.score(mon.id) : market.monScore(mon);

  function card(ns, mon) {
    const game = ns.Game;
    return {
      uid: mon.uid, species: mon.id, name: game.DEX[mon.id].name, level: mon.level, rank: mon.rank || 0, shiny: !!mon.shiny,
      tier: game.tierIndex(mon.id), img: ns.UI.monSrc(mon.id, !!mon.shiny), reg: game.regionOfDex(mon.id), types: game.DEX[mon.id].types,
    };
  }

  // 能拿出去换的全部精灵
  function readBox(ns) {
    const game = ns.Game, last = game.roadLastUid(), flagsOf = flagger(ns), kin = kinOf(ns);
    return game.S.mons.filter(mon => !game.tradeBlock(mon, { last }) && game.tierIndex(mon.id) < 3).map(mon => ({ ...card(ns, mon), flags: flagsOf(mon), ...kin(mon) }));
  }

  // 能要的全部种类；uids 是选好要拿出去的，用其中最抢手的一只估算换到的机会
  function readDex(ns, uids) {
    const game = ns.Game, market = ns.WorldTrade, best = {};
    const open = new Set(ns.STORY.REGIONS.filter(region => region.open && region.dex).map(region => game.regionOfDex(region.dex[0])));
    for (const mon of game.S.mons) {
      if (!uids.includes(mon.uid)) continue;
      const key = game.tierIndex(mon.id) + (mon.shiny ? 's' : ''), strength = strengthOf(market, mon);
      if (!(best[key]?.strength >= strength)) best[key] = { mon, strength };
    }
    return ns.POKEDEX.flatMap(({ id }) => [false, true].filter(shiny => game.tierIndex(id) < 3 && open.has(game.regionOfDex(id)) && canWant(ns, id, shiny)).map(shiny => {
      const tier = game.tierIndex(id), giver = best[tier + (shiny ? 's' : '')]?.mon;
      return {
        id, shiny, name: game.DEX[id].name, tier, img: ns.UI.monSrc(id, shiny), reg: game.regionOfDex(id), types: game.DEX[id].types, got: shiny ? !!game.shinyGot(id) : !!game.S.dex[id],
        ahead: stagesAhead(ns, id), hot: shiny ? market.shinyScore(id) : market.score(id), pair: giver && giver.id !== id ? pairInfo(ns, giver, id) : null,
      };
    }));
  }

  // 清单里选好的精灵和种类现在的情况，以及两两相配的结果
  function readDesk(ns, uids, wants) {
    const game = ns.Game, market = ns.WorldTrade, save = game.S, rule = ns.CONFIG.WORLD_TRADE, orders = allOrders(save), flagsOf = flagger(ns);
    const last = game.roadLastUid(), pairs = {};
    const gives = uids.map(uid => {
      const { where, mon, twins } = whereIs(game, uid);
      if (!mon) return { uid, where };
      const give = { ...card(ns, mon), where, twins: twins || [], strength: strengthOf(market, mon) };
      if (where !== 'here') return give;
      return {
        ...give, flags: flagsOf(mon), locked: game.tradeBlock(mon, { last }) || '',
        fee: Math.round(game.tradeFee(mon) / 2), money: game.walletMoney(game.groupOf(mon.reg)), left: mon.shiny ? shinyLeft(ns, mon.id, orders) : 1,
      };
    });
    const goals = wants.filter(({ id }) => game.DEX[id]).map(({ id, shiny }) => ({
      id, shiny, name: game.DEX[id].name, tier: game.tierIndex(id), img: ns.UI.monSrc(id, shiny), open: canWant(ns, id, shiny),
      out: orders.some(order => order.want === id && !!order.mon?.shiny === shiny),
    }));
    // 换来会不会变成经验：同一种只查一次；查出会的，再按「先拿走这一只」细查
    const full = {}, dupOf = (mon, goal) => {
      const preview = uid => !!game.tradePreview(goal.id, goal.shiny, mon.reg, uid, mon.level)?.dup;
      return (full[goal.id + '|' + goal.shiny + '|' + mon.reg] ??= preview()) && preview(mon.uid);
    };
    for (const give of gives) {
      if (give.where !== 'here') continue;
      const mon = save.mons.find(item => item.uid === give.uid);
      for (const goal of goals) {
        if (goal.tier !== give.tier || goal.shiny !== give.shiny || goal.id === give.species || !goal.open) continue;
        pairs[give.uid + '>' + goal.id] = { ...pairInfo(ns, mon, goal.id), dup: dupOf(mon, goal) };
      }
    }
    const blocked = save.link ? '两边地区分开时不自动操作' : ns.Cloud?.hold ? '游戏暂停了您的交换'
      : !game.teamMons().some(member => game.curHp(member) > 0) ? '队伍全倒下了' : '';
    return { gives, goals, pairs, blocked, free: Math.max(0, (rule.OFFERS || 1) - orders.length) };
  }

  // 挂单确认窗口里的那一对。窗口只写种类和等级，有几只一样的就取最不抢手的那只来估
  function readEstimate(ns, { species, level, shiny, want }) {
    const game = ns.Game, market = ns.WorldTrade;
    const mons = [...game.S.mons, ...game.pension().mons.map(slot => slot.mon)].filter(mon => mon.id === species && !!mon.shiny === shiny && (!level || mon.level === level));
    if (!mons.length || !game.DEX[want]) return null;
    return pairInfo(ns, mons.reduce((low, mon) => strengthOf(market, mon) < strengthOf(market, low) ? mon : low), want);
  }

  // 市场热度每小时变一次，热度越高异色抽签越快。hours 是还要往后看几个小时
  function speedsOf(ns, hours) {
    const from = Math.floor(Date.now() / 3600000), length = hours + Math.ceil((ns.CONFIG.WORLD_TRADE.SHINY_LIFE || 0) / 60) + 2;
    return { from, list: Array.from({ length }, (_, index) => ns.WorldTrade.speed((from + index) * 3600000)) };
  }

  function readState(ns, { uid, track = [] }) {
    const game = ns.Game, save = game.S;
    const results = window.PCTravMain?.command({ cmd: 'trade-verdicts' })?.data?.worldOuts || [];
    const orders = (Array.isArray(save.worldOuts) ? save.worldOuts : []).filter(order => order?.id && order.mon);
    const self = uid && whereIs(game, uid);
    return {
      open: ns.App?.current === 'trade',
      // 战斗里有选择等着处理，这时不去换页
      choosing: !!save.adv?.pending,
      orders: orders.map(order => readOrder(ns, order, results.find(result => result.id === String(order.id)))),
      self: self && { where: self.where, twins: self.twins || [] },
      present: track.filter(item => whereIs(game, item).where !== 'gone'),
      // 游戏自己的交换记录：撤回、成交、到期各记一条
      steps: (save.tradeLog || []).map(entry => ({ id: String(entry.tid), step: entry.step })),
    };
  }

  const READERS = {
    state: readState,
    box: ns => ({ box: readBox(ns) }),
    dex: (ns, request) => ({ dex: readDex(ns, request.uids) }),
    desk: (ns, request) => ({ desk: readDesk(ns, request.uids, request.wants) }),
    estimate: (ns, request) => ({ pair: readEstimate(ns, request) }),
  };

  function read(request) {
    const ns = window.__SPIDER_ROAD_NS__, save = ns?.Game?.S, rule = ns?.CONFIG?.WORLD_TRADE;
    if (!save?.trainer?.id || !ns.WorldTrade || !rule) return null;
    return {
      account: save.trainer.id + ':' + save.trainer.since,
      tabOwner: ns.TabLock?.mine?.() !== false,
      rule: JSON.parse(JSON.stringify(rule)),
      speeds: speedsOf(ns, request.hours || 0),
      ...READERS[request.cmd || 'state'](ns, request),
    };
  }

  document.addEventListener('spider-trade-auto-request', event => {
    let rid, data = null;
    try {
      const request = JSON.parse(event.detail);
      rid = request.rid;
      data = read(request);
    } catch {}
    document.dispatchEvent(new CustomEvent('spider-trade-auto-result', { detail: JSON.stringify({ rid, data }) }));
  });
})();
