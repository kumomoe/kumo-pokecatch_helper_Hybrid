// 「自动重挂」的判断和记账：给出每笔挂单会成交还是会退回、要不要撤单重挂、已经损失多少。这里只计算，不操作页面。
// 发布时先付手续费。到期没成交，精灵和手续费一起退回；提前撤回只还精灵，不还手续费。
// 普通交换：发布时当场定下成交时刻 = 等待分钟数 ×（0.8～1.2 的随机数），赶不上 60 分钟就一定不成交。
// 异色交换：发布后每隔一段时间抽一次，抽几次、每次多大机会由需求和市场热度决定，抽签结果发布时已经定下。
(() => {
  'use strict';

  const MINUTE = 60000, HOUR = 60 * MINUTE;
  // 普通交换的数值。变了就停用普通交换；异色交换一律用游戏当前的数值来算
  const RULE = { ON: true, BASE: 8, K: 2.5, MIN: 1, MAX: 60, JITTER: 0.2 };
  const SHINY_LISTS = ['SHINY_TICK', 'SHINY_TICK_FIRST', 'SHINY_TARGET', 'SHINY_SURE'];
  // 游戏在到期前 5 分钟停止抽签
  const LAST_CALL = 5 * MINUTE;
  // 剩余时间不到三分之一（普通 20 分钟、异色 1 小时）就等免费退回：撤单只能省下这点时间，异色重挂后平均也要等约 45 分钟
  const CLOSE_SHARE = 1 / 3;
  // 每次机会低于 25% 时，平均要连付 4 次以上手续费才成交一次，默认不撤
  const LOW_ODDS = 0.25;
  const NO_ODDS = 0.01;
  const HIGH_DEMAND = 3;
  const DEMANDS = ['没人想要', '需求低', '有需求', '需求高'];
  const TIERS = ['常见', '少见', '稀有'];

  const isTime = value => Number.isFinite(value) && value > 0;
  const money = value => Math.round(value).toLocaleString('zh-CN');
  const at = (value, index) => (Array.isArray(value) ? value[index] : value) || 0;

  // 会成交（match）、到期退回（return）、等结算（settling）、判断不了（unknown）
  function verdict(order, now) {
    if (!order?.id || order.sending || !isTime(order.expires)) return { kind: 'unknown', why: '挂单还在提交' };
    if (order.no !== true && isTime(order.ready) && order.ready <= order.expires) {
      return { kind: order.ready <= now ? 'settling' : 'match', at: order.ready };
    }
    if (order.no !== true) return { kind: 'unknown', why: '游戏还没定下结果' };
    if (order.expires <= now) return { kind: 'settling', at: order.expires };
    return { kind: 'return', at: order.expires };
  }

  // ---------- 挂一次能成交的机会和平均要等几分钟 ----------
  // wait 是游戏给这一对算出的等待分钟数，null 表示没人会要
  function normalOutlook(wait) {
    if (!Number.isFinite(wait) || wait <= 0) return { odds: 0, minutes: null };
    const low = 1 - RULE.JITTER, high = Math.min(1 + RULE.JITTER, RULE.MAX / wait);
    if (high <= low) return { odds: 0, minutes: null };
    return { odds: (high - low) / (2 * RULE.JITTER), minutes: wait * (low + high) / 2 };
  }

  const firstDraw = (order, rule) => Math.max(at(rule.SHINY_MIN, order.demandNow), order.wait * (at(rule.SHINY_SLOW, order.demandNow) || 1));

  // 照游戏的抽签时间表算一遍；第一次抽签的时刻带 0.8～1.2 的随机数，取 40 个点平均
  function shinyOutlook(order, rule, speeds, now) {
    const demand = order.demandNow, gap = at(rule.SHINY_TICK, demand), sure = !!at(rule.SHINY_SURE, demand);
    if (!gap || !Number.isFinite(order.wait)) return { odds: 0, minutes: null };
    const speed = time => speeds.list[Math.floor(time / HOUR) - speeds.from] || 1;
    const base = at(rule.SHINY_TICK_P, demand), opening = rule.SHINY_TICK_FIRST[demand] ?? base;
    const end = now + rule.SHINY_LIFE * MINUTE - LAST_CALL, target = now + (at(rule.SHINY_TARGET, demand) || Infinity) * MINUTE;
    const points = 40, last = Math.min(target, end);
    let total = 0, waited = 0;
    for (let point = 0; point < points; point++) {
      const first = firstDraw(order, rule) * (1 - rule.JITTER + 2 * rule.JITTER * (point + 0.5) / points);
      let miss = 1;
      for (let time = now, draw = 0; draw < 1000; draw++) {
        time += (draw ? gap : first) * MINUTE / speed(time);
        if (time > (sure ? last : end)) break;
        const hit = miss * Math.max(base, opening * (rule.SHINY_TICK_DECAY || 0) ** draw) * (time > target ? rule.SHINY_AFTER ?? 1 : 1);
        waited += hit * (time - now);
        miss -= hit;
      }
      // 保底：一直没抽中，到点也会成交
      if (sure) { waited += miss * (last - now); miss = 0; }
      total += 1 - miss;
    }
    return { odds: total / points, minutes: total ? waited / total / MINUTE : null };
  }

  const outlook = (order, rule, speeds, now) => order.shiny ? shinyOutlook(order, rule, speeds, now) : normalOutlook(order.wait);

  // 今天（北京时间）从现在起哪个钟点挂最好。普通交换不受市场热度影响
  function bestHour(order, rule, speeds, now) {
    const midnight = (Math.floor((now + 8 * HOUR) / (24 * HOUR)) + 1) * 24 * HOUR - 8 * HOUR;
    let best = { at: now, ...outlook(order, rule, speeds, now) };
    for (let time = (Math.floor(now / HOUR) + 1) * HOUR; order.shiny && time < midnight; time += HOUR) {
      const next = outlook(order, rule, speeds, time);
      if (next.odds > best.odds + 0.01 || Math.abs(next.odds - best.odds) <= 0.01 && next.minutes < best.minutes - 5) best = { at: time, ...next };
    }
    return best;
  }

  // ---------- 核对这一单确实会退回：对不上就说明规则或资料变了 ----------
  const lifeOf = (order, rule) => (order.shiny ? rule.SHINY_LIFE : RULE.MAX) * MINUTE;

  function provenNormal(order) {
    return order.wait === null || (Number.isFinite(order.wait) && order.wait * (1 + RULE.JITTER) >= RULE.MAX - 0.01);
  }

  function provenShiny(order, rule, posted) {
    const plan = order.plan, demand = order.demand;
    if (!plan || demand !== order.demandNow || plan.at !== posted) return false;
    const base = at(rule.SHINY_TICK_P, demand);
    if (plan.tx !== at(rule.SHINY_TICK, demand) || plan.tp !== base || plan.tf !== (rule.SHINY_TICK_FIRST[demand] ?? base) ||
      plan.tr !== (rule.SHINY_TICK_DECAY || 0) || plan.tt !== at(rule.SHINY_TARGET, demand) || plan.ta !== (rule.SHINY_AFTER ?? 1)) return false;
    if (!plan.tx) return order.wait === null;
    const jitter = plan.t0 / firstDraw(order, rule);
    return Math.abs(jitter - 1) <= rule.JITTER + 1e-6;
  }

  function provenReturn(order, rule) {
    const posted = Number(/^world-(\d{12,})$/.exec(order.id)?.[1]);
    if (!posted || Math.abs(order.expires - posted - lifeOf(order, rule)) > 1000 || order.waitChecked !== true || !DEMANDS[order.demand]) return false;
    return order.shiny ? provenShiny(order, rule, posted) : provenNormal(order);
  }

  // 同一对一天最多重挂几次：试到只剩约八分之一的可能还没成交为止，至少 3 次，机会很低的最多 8 次。
  // 打开「到期退回的直接重挂」的不按次数停，只看「每日最多损失」
  const maxRelists = odds => Math.min(8, Math.max(3, Math.ceil(Math.log(0.13) / Math.log(1 - Math.min(odds, 0.99)))));

  // context: now、rule、speeds（各小时的市场速度）、issue（规则有问题时的说明）、limit（上限）、lost（已损失）、
  // normal、shiny、uncommon、rare、low（玩家的选择）、direct（到期退回的直接重挂：不管稀有度、机会和还剩多久）、used（这一对今天重挂过几次）、
  // room（清单挂的单才有：「每日最多花费」还剩多少）
  function decide(order, context) {
    const result = verdict(order, context.now);
    const wait = why => ({ ...result, action: 'wait', why });
    if (result.kind === 'match') return wait('会成交，不动');
    if (result.kind === 'settling') return wait('等游戏结算');
    if (result.kind !== 'return') return wait((result.why || '判断不了') + '，先不动');

    if (order.shiny !== true && order.shiny !== false) return wait('读不到是不是异色，先不动');
    if (order.want === 0) return wait('神秘异色不自动撤，等退回');
    if (order.sure || order.demand === HIGH_DEMAND) return wait('需求高，不动');
    if (!TIERS[order.tier] || order.wantTier !== order.tier) return wait('这种稀有度不自动撤，等退回');
    if (context.issue) return wait(context.issue + '，先不动');
    if (!provenReturn(order, context.rule)) return wait('和已知规则对不上，先不动');
    const { odds } = outlook(order, context.rule, context.speeds, context.now);
    if (order.demand === 0) return { ...wait('没人想要，重挂也没用，建议换一只'), impossible: true };
    if (!(odds >= NO_ODDS)) return { ...wait('要等的时间比期限还长，重挂也没用，建议换一只'), impossible: true };

    if (!context[order.shiny ? 'shiny' : 'normal']) return wait('没打开「' + (order.shiny ? '异色' : '普通') + '交换」，等退回');
    const direct = !!context.direct;
    if (order.tier === 1 && !context.uncommon && !direct) return wait('没打开「少见」，等退回');
    if (order.tier === 2 && !context.rare && !direct) return wait('没打开「稀有」，等退回');
    if (!(order.paid > 0) || !(order.fee > 0)) return wait('读不到手续费，先不动');
    // 每撤一次损失一笔手续费，平均要撤 1/机会 次
    const cost = order.paid / odds;
    const price = DEMANDS[order.demand] + '，每次约 ' + Math.round(odds * 100) + '% 成交，平均要花约 ' + money(Math.round(cost / 1000) * 1000) + (context.limit > 0 && cost > context.limit ? '（比每日上限多）' : '');
    if (odds < LOW_ODDS && !context.low && !direct) return { ...wait(price + '，不划算，等退回'), poor: true };
    // 直接重挂时也留一分钟：撤到一半正好到期，白忙一趟
    if (result.at - context.now < (direct ? MINUTE : lifeOf(order, context.rule) * CLOSE_SHARE)) return wait('快要免费退回了，等退回');
    if (!direct && context.used >= maxRelists(odds)) return { ...wait('今天已重挂 ' + context.used + ' 次，等退回。想接着挂，打开「到期退回的直接重挂」，或者点「清零」'), full: true };
    if (order.blocked) return wait(order.blocked + '，等退回');
    if (!(order.money >= order.fee)) return wait('金钱不够再付一次手续费，等退回');
    if (!(context.limit > 0) || !(context.lost >= 0) || context.lost + order.paid > context.limit) {
      return { ...wait('再撤会超过上限，等退回'), overLimit: true };
    }
    // 清单挂出去的单还要顾到「每日最多花费」：撤回后这笔算花掉，再挂又要一笔
    if (context.room !== undefined && !(order.fee <= context.room)) return { ...wait('再挂会超过「每日最多花费」，等退回'), overLimit: true };
    return { ...result, action: 'relist', why: '将重挂：' + price, odds, cost, loss: order.paid };
  }

  // ---------- 账本：lost 已损失、day/used 今天每一对重挂的次数、pending 正在处理的一笔 ----------
  const pairOf = order => order.uid + '>' + order.want;
  const titleOf = order => (order.shiny ? '异色' : '') + order.name + ' Lv.' + order.level;

  function openDay(own, now) {
    // 次数和手续费都从北京时间 07:00 重新计。首次升级保留已有金额，不释放挂单占用。
    const feeDay = new Date(now + HOUR).toISOString().slice(0, 10);
    if (own.day !== feeDay) Object.assign(own, { day: feeDay, used: {} });
    if (own.feeDay && own.feeDay < feeDay) {
      own.lost = 0;
      if (own.list) own.list.spent = 0;
    }
    if (!own.feeDay || own.feeDay < feeDay) own.feeDay = feeDay;
    return own;
  }

  function charge(own, order) {
    const pair = pairOf(order);
    own.lost += order.paid;
    own.used[pair] = (own.used[pair] || 0) + 1;
    own.pending = { feeDay: own.feeDay, day: own.day, id: order.id, uid: order.uid, want: order.want, paid: order.paid, name: titleOf(order) };
  }

  // 对照游戏自己的记录，弄清正在处理的那一笔到底怎样了
  function pendingState(state, pending) {
    if (state.orders.some(order => order.id === pending.id)) return 'kept';
    const last = state.steps.findLast(entry => entry.id === pending.id)?.step;
    if (last && last !== 'world-withdraw') return 'ended';
    return state.orders.some(order => pairOf(order) === pairOf(pending)) ? 'relisted' : 'withdrawn';
  }

  // 没有真的撤回就把记的账退掉
  function settle(own, state) {
    const pending = own.pending, result = pendingState(state, pending);
    if (result === 'kept' || result === 'ended') {
      if (!pending.feeDay || pending.feeDay === own.feeDay) own.lost = Math.max(0, own.lost - pending.paid);
      if (!pending.day || pending.day === own.day) own.used[pairOf(pending)] = Math.max(0, (own.used[pairOf(pending)] || 0) - 1);
    }
    delete own.pending;
    return result;
  }

  // ---------- 自动交换清单 ----------
  const FLAGS = { team: '在队伍里', kept: '留作别的队伍', train: '在「只练这几只」里', gem: '替它留了宝石', grow: '留着进化', only: '只有这一只', best: '同种里等级或阶数最高' };
  const flagText = flags => flags.map(flag => FLAGS[flag]).join('、');

  // 这一只为什么先不拿出去。ok 是玩家选它时已经看过的提醒，之后新出现的情况要玩家再选一次
  function giveStop(give, entry) {
    if (give.where === 'out') return '挂着';
    if (give.where === 'away') return '在培育屋或地下';
    if (give.where !== 'here') return '已经不在了';
    const fresh = give.flags.filter(flag => !entry.ok.includes(flag));
    if (fresh.length) return '现在' + flagText(fresh) + '，要换请重新选';
    return give.locked || '';
  }

  const goalKey = goal => (goal.shiny ? 's' : 'n') + goal.id;

  // ---------- 按条件选 ----------
  // 条件：shiny 普通还是异色，tiers 稀有度，reg 地区，type 属性；拿出去的另有等级 low～high、higher 同一条进化链上已有更高形态的、lower 还有更低形态的，想换来的另有 need 只要没有的、hot 市场热门。
  // 名单每次都按现在的仓库和图鉴重新算，所以新抓到的、刚换到的会自动跟着变
  // 「排除」的几种，开关存在名单里。花样的编号是本体编号后面加两位。图腾两边都不碰；多丽米亚、彩粉蝶只是不想再要，手里多的照样能拿出去
  const looksOf = base => id => id === base || id > base * 100 && id < (base + 1) * 100;
  const SKIPS = { noUnown: { name: '未知图腾', hit: looksOf(201), both: true }, noFurfrou: { name: '多丽米亚', hit: looksOf(676) }, noVivillon: { name: '彩粉蝶', hit: looksOf(666) } };
  const skipped = (list, id, giving) => Object.entries(SKIPS).some(([key, skip]) => list[key] && (skip.both || !giving) && skip.hit(id));
  // 3D 龙那三只（多边兽、多边兽２型、多边兽乙型）难再拿到：按条件选、一键加都不碰，只有玩家在格子里亲手点的才拿出去
  const handOnly = item => [137, 233, 474].includes(item.species ?? item.id);
  // 两条条件是不是一回事：存过以后浏览器会把名字重新排序，没选的那几样有时写成空、有时不写
  const ruleKey = rule => JSON.stringify(Object.keys(rule).sort().map(key => [key, rule[key]]).filter(([key, value]) => value && !(key === 'high' && value >= 100) && (!Array.isArray(value) || value.length)));
  const sameRule = (a, b) => ruleKey(a) === ruleKey(b);
  const RULES_MAX = 12, WANT_MAX = 30, WANT_EACH = 6, GIVE_MAX = 90, HOT_MAX = 10;
  const speciesOf = item => item.species ?? item.id;
  const sameKind = (rule, item) => item.shiny === !!rule.shiny && (!rule.tiers?.length || rule.tiers.includes(item.tier)) &&
    (!rule.reg || item.reg === rule.reg) && (!rule.type || !!item.types?.includes(rule.type));
  // 拿出去的：带提醒的（在队伍里、留作别的队伍、只有这一只、同种里最好的）不拿。
  // 选了「有更高形态的」时，低段只剩一只也拿：进化后的已经有了。「有更低形态的」反过来，高段只剩一只也拿：低段的还在，能再进化。升过阶的花过材料，仍然留着
  const SPARE = ['only', 'best'];
  const spare = (item, rule = { higher: true }) => (!!rule.higher && !!item.higher || !!rule.lower && !!item.lower) && !item.rank && item.flags.every(flag => SPARE.includes(flag));
  // 两种一起用时，别把一家都换掉：只剩一只的要拿出去，另一段得有一只不拿的；有重复的也得在同种或另一段里留一只。一只一只看过去，picked 是已经要拿出去的
  function leaveOne(items, picked) {
    const going = new Set(picked), stays = uids => !uids || uids.some(uid => !going.has(uid));
    return items.filter(item => { const near = !!item.higher && stays(item.above) || !!item.lower && stays(item.below), ok = near || !item.flags.length && stays(item.same); if (ok) going.add(item.uid); return ok; });
  }
  const giveHit = (rule, item) => sameKind(rule, item) && (!item.flags.length || spare(item, rule)) && item.level >= (rule.low ?? 0) && item.level <= (rule.high ?? 100) && (!rule.higher || !!item.higher) && (!rule.lower || !!item.lower);
  // 想换来的先后：机会够得上前面那一档的先来，同一档里以后还能进化次数多的先来（换到一只，后面几段都能自己进化），一样多的先挑容易换到的
  const byStages = (...lines) => {
    const rung = item => lines.filter(line => (item.odds ?? -1) >= line).length;
    return (a, b) => rung(b) - rung(a) || (b.ahead || 0) - (a.ahead || 0) || (b.odds ?? -1) - (a.odds ?? -1);
  };
  // 配对时机会低于 25% 的本来就会先跳过，所以这里也分开排，免得名额全被它们占掉
  const wantFirst = byStages(LOW_ODDS, NO_ODDS);
  function hotKeys(dex) {
    const groups = {};
    for (const item of dex) (groups[item.shiny + '|' + item.tier] ||= []).push(item);
    return new Set(Object.values(groups).flatMap(list => list.sort((a, b) => b.hot - a.hot).slice(0, HOT_MAX).map(goalKey)));
  }
  // list 是玩家的名单，box、dex 是游戏现在的情况。返回实际要用的名单：手选的在前，按条件的在后。
  // pool 是看上去一样、也符合条件的全部精灵；found 是两边各有多少符合
  function expand(list, box, dex) {
    const giveRules = list.giveRules || [], wantRules = list.wantRules || [];
    const mine = new Set(list.give.map(entry => entry.uid)), asked = new Set(list.want.map(goalKey)), had = new Set(list.had || []);
    const gives = giveRules.length ? box.filter(item => !mine.has(item.uid) && !handOnly(item) && !skipped(list, item.species, true) && giveRules.some(rule => giveHit(rule, item))) : [];
    // 同一种只留等级最低的一只来配，其余的等它换掉再轮到
    const lowest = new Map();
    for (const item of gives) {
      const key = item.species + '|' + item.shiny, old = lowest.get(key);
      if (!old || item.level < old.level || item.level === old.level && item.rank < old.rank) lowest.set(key, item);
    }
    const hot = wantRules.some(rule => rule.hot) ? hotKeys(dex) : null;
    const wants = wantRules.length ? dex.filter(item => {
      const key = goalKey(item);
      return !asked.has(key) && !had.has(key) && !skipped(list, item.id) && wantRules.some(rule => sameKind(rule, item) && (!rule.need || !item.got) && (!rule.hot || hot.has(key)));
    }).sort((a, b) => Number(a.got) - Number(b.got) || wantFirst(a, b) || b.hot - a.hot || a.id - b.id) : [];
    // 前 WANT_MAX 种之外，每一档稀有度也各带上最前面几种：免得排在前面的全是换不起的那一档
    const seats = {}, near = wants.filter((item, index) => (seats[item.shiny + '|' + item.tier] = (seats[item.shiny + '|' + item.tier] || 0) + 1) <= WANT_EACH || index < WANT_MAX);
    return {
      give: [...list.give, ...leaveOne([...lowest.values()].sort((a, b) => a.level - b.level), mine).slice(0, GIVE_MAX).map(item => ({ uid: item.uid, ok: giveRules.some(rule => (rule.higher || rule.lower) && giveHit(rule, item)) ? SPARE : [], rule: true }))],
      want: [...list.want, ...near.map(({ id, shiny }) => ({ id, shiny, rule: true }))],
      pool: new Set(gives.map(item => item.uid)), found: { give: gives.length, want: wants.length },
    };
  }

  // 按「想换来的」的顺序，给每一种找最合适的一只：机会最高的；差不到两个百分点就用最不抢手的，好的留给后面。
  // 机会低于 25% 的先跳过，前面都挂不了才轮到。返回 pick（下一笔）、gives/goals（每一只、每一种的说明）、stops（挂不了的原因）、need（因花费上限挂不了的，最少要多少手续费）
  function choosePair(desk, list, context) {
    const picked = new Set([...list.give.map(entry => entry.uid), ...list.pool || []]), gives = {}, goals = {}, stops = new Set();
    desk.gives.forEach((give, index) => {
      const stop = giveStop(give, list.give[index]);
      if (stop) gives[give.uid] = stop;
    });
    // 游戏的窗口里分不清一样的几只：有一只没选上，或者选上了但现在要留着，这几只就都先不挂
    const held = new Set(Object.keys(gives));
    const ready = desk.gives.filter(give => {
      if (gives[give.uid]) return false;
      const why = give.twins.some(uid => !picked.has(uid)) ? '有一只看上去一样的没选上，分不清' : give.twins.some(uid => held.has(uid)) ? '有一只看上去一样的要留着，分不清' : '';
      if (why) gives[give.uid] = why;
      return !why;
    });
    let pick = null, poor = null, need = Infinity;
    for (const goal of desk.goals) {
      const key = goalKey(goal);
      if (goal.done) { goals[key] = { why: '换到了' }; continue; }
      if (goal.out) { goals[key] = { why: '挂着' }; continue; }
      if (!goal.open) { goals[key] = { why: '现在不能要' }; continue; }
      const rivals = ready.filter(give => give.shiny === goal.shiny && give.tier === goal.tier && give.species !== goal.id);
      const pairs = rivals.map(give => ({ give, goal, pair: desk.pairs[give.uid + '>' + goal.id] })).filter(item => item.pair?.checked);
      if (pairs.length && pairs.every(item => item.pair.dup)) { goals[key] = { why: '已经有了，换来会变成经验' }; continue; }
      const options = pairs.filter(item => !item.pair.dup)
        .map(item => ({ ...item, demand: item.pair.demand, ...outlook(item.pair, context.rule, context.speeds, context.now) })).filter(item => item.odds >= NO_ODDS);
      if (!options.length) { goals[key] = { why: rivals.length ? '拿出去的都配不上' : '没有同稀有度的可拿' }; continue; }
      // 点过「跳过」的只去掉那一对，别的精灵照样试
      const open = options.filter(item => !context.skipped.has(item.give.uid + '>' + key)), top = Math.max(...(open.length ? open : options).map(item => item.odds));
      if (!open.length) { goals[key] = { odds: top }; stops.add('skip'); continue; }
      const best = open.filter(item => item.odds >= top - 0.02).reduce((low, item) => item.give.strength < low.give.strength ? item : low);
      goals[key] = { odds: best.odds };
      const stop = context.issues[goal.shiny ? 'shiny' : 'normal'] ? 'rules' : best.give.left <= 0 ? 'left'
        : !(best.give.fee > 0 && best.give.money >= best.give.fee) ? 'money' : !(best.give.fee <= context.room) ? 'room' : '';
      if (stop === 'room') need = Math.min(need, best.give.fee);
      if (stop) stops.add(stop);
      else if (best.odds >= LOW_ODDS) pick ||= best;
      else poor ||= best;
    }
    return { pick: pick || poor, gives, goals, stops: [...stops], need };
  }

  // 清单的账：spent 花掉的手续费（换成的和撤回的），orders 清单挂出去还没结果的，posting 正在发布的一笔
  const bookOf = own => own.list ||= { spent: 0, orders: {} };
  const heldOf = book => Object.values(book.orders).reduce((sum, order) => sum + order.paid, 0) + (book.posting?.paid || 0);
  const roomOf = (book, budget) => budget > 0 ? budget - book.spent - heldOf(book) : 0;
  const REFUNDED = ['world-back', 'world-cap', 'world-fail', 'world-none'];

  const samePost = (order, posting) => !posting.known.includes(order.id) && order.want === posting.want && order.species === posting.species &&
    order.level === posting.level && order.shiny === posting.shiny;

  // 对照游戏的记录结算清单的账，返回这次有结果的单：done 换到了、back 退回了、off 被撤回
  function settleBook(own, state) {
    const book = bookOf(own), events = [], posting = book.posting;
    const track = order => { book.orders[order.id] = { uid: order.uid, want: order.want, shiny: order.shiny, name: titleOf(order), paid: order.paid }; };
    if (posting) {
      const order = state.orders.find(item => samePost(item, posting));
      if (order) track(order);
      // 没留下挂单，精灵也不在了：发布后已经换成
      else if (!state.present.includes(posting.uid)) { book.spent += posting.paid; events.push({ ...posting, result: 'done' }); }
      delete book.posting;
    }
    for (const [id, entry] of Object.entries(book.orders)) {
      if (state.orders.some(order => order.id === id)) continue;
      const step = state.steps.findLast(item => item.id === id)?.step;
      const result = step === 'world-done' ? 'done' : step === 'world-withdraw' ? 'off' : REFUNDED.includes(step) ? 'back'
        // 游戏只留最近 8 条记录。查不到时，精灵还在就当作撤回，宁可多算一笔花费
        : state.present.includes(entry.uid) ? 'off' : 'done';
      if (result !== 'back') book.spent += entry.paid;
      delete book.orders[id];
      events.push({ ...entry, result });
    }
    return events;
  }

  // ---------- 核对游戏脚本 ----------
  // ~ 代表压缩后的变量名，其余必须一字不差
  const shape = text => new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/~/g, '[\\w$]+'));
  const SHINY_SHAPES = [
    // 抽签时间表
    'if(!~.tx||!~.at||~.no!=null||~.ready)return;const ~=~.expires-5*6e4;for(let ~=~.at,~=0;~<1e3;~++){~+=(~===0&&~.t0||~.tx)*6e4/(~().speed(~)||1);' +
      'const ~=~.tt?~.at+~.tt*6e4:1/0;if(~.sure&&~>Math.min(~,~)){~.ready=Math.round(Math.min(~,~)),~.no=!1;return}if(~>~){~>=~&&(~.no=!0);return}if(~>~)return;' +
      'if(~(`${~.id}:${~}`)<Math.max(~.tp,(~.tf??~.tp)*(~.tr??0)**~)*(~>~?~.ta??1:1)){~.ready=Math.round(~),~.no=!1;return}}',
    // 抽签用的随机数
    '{let ~=2166136261;for(const ~ of String(~))~=Math.imul(~^~.charCodeAt(0),16777619);return ~^=~>>>15,~=Math.imul(~,2246822507),~^=~>>>13,(~>>>0)/4294967296}',
    // 发布时定下的参数
    'tf:(~.SHINY_TICK_FIRST||[])[~]??~,tr:~.SHINY_TICK_DECAY||0,sure:!!(~.SHINY_SURE||[])[~],tt:(~.SHINY_TARGET||[])[~]||0,ta:~.SHINY_AFTER??1,' +
      't0:~==null?0:Math.max(~(~.SHINY_MIN,~),~*~(~.mon,~))*~}',
    '~?.shiny&&~(~.WORLD_TRADE?.SHINY_SLOW,~)||1',
    // 每天的异色次数：挂着的也算
    '~().shinyLeft(~)-~().filter(~=>~(~)&&~().tier(~.mon.id)===~().tier(~)).length',
  ].map(shape);

  // 返回两种交换各自的问题，空字符串表示和已知规则一致
  function ruleProblems(rule, source) {
    const name = '([\\w$]+)';
    const find = pattern => new RegExp(pattern).exec(source || '');
    const refund = find('[,;\\s]' + name + '=' + name + '=>\\{\\2\\?\\.paid>0&&\\([^}]{0,80}moneyIn\\(\\2\\.paid\\)');
    const back = find('>=' + name + '\\.expires&&\\([\\w$]+\\("world-back",\\1\\),' + name + '\\(\\1\\),' + name + '\\(\\1\\)');
    const withdraw = find('return [\\w$]+\\("world-withdraw",' + name + '\\),' + name + '\\(\\1\\)\\|\\|');
    // 到期：先退手续费再还精灵；撤回：直接还精灵
    if (!rule?.ON || !refund || !back || !withdraw || back[2] !== refund[1] || back[3] !== withdraw[2]) {
      return { normal: '游戏的交换规则变了', shiny: '游戏的交换规则变了' };
    }
    const normalShapes = [
      // 等待分钟数为空或超过期限时，成交时刻记为 0（不成交）
      find('=' + name + '==null\\?0:' + name + '\\+\\1\\*' + name + '\\*6e4'),
      find('=1\\+\\(Math\\.random\\(\\)\\*2-1\\)\\*[\\w$.]+\\.WORLD_TRADE\\.JITTER'),
      find('expires:' + name + ',ready:' + name + '&&\\2<\\1\\?\\2:0,'),
    ];
    const numbers = [rule.JITTER, rule.SHINY_LIFE, rule.SHINY_WAIT];
    return {
      normal: Object.entries(RULE).some(([key, value]) => rule[key] !== value) || normalShapes.some(hit => !hit) ? '普通交换的规则变了' : '',
      shiny: !normalShapes[1] || SHINY_SHAPES.some(pattern => !pattern.test(source)) || !numbers.every(value => value > 0) ||
        SHINY_LISTS.some(key => rule[key]?.length !== DEMANDS.length) || rule.SHINY_DEMAND?.length !== DEMANDS.length - 1 ? '异色交换的规则变了' : '',
    };
  }

  globalThis.SpiderTradeAutoModel = {
    verdict, outlook, bestHour, maxRelists, decide, ruleProblems, titleOf, pairOf, openDay, charge, pendingState, settle, LOW_ODDS, NO_ODDS, DEMANDS, TIERS,
    FLAGS, flagText, goalKey, SKIPS, skipped, byStages, wantFirst, handOnly, RULES_MAX, sameRule, giveHit, spare, leaveOne, expand, choosePair, bookOf, heldOf, roomOf, samePost, settleBook,
  };
})();
