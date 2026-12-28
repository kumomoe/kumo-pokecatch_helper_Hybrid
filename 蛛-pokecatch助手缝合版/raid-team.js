// 异色团体战「亲友优化」的游戏侧：读当前打开的队伍窗口（一键日常直接给出地区）、收好友借出的精灵、算出候选队伍，确认后放进队伍。
// 规则都问游戏自己的函数，不自己猜
(() => {
  'use strict';

  const { add, blocked } = window.SpiderMainOps;
  const Plan = window.SpiderRaidPlan;
  const BY_HAND = 'spiderRaidByHand';
  const shortName = name => String(name || '好友').split('#')[0];

  // 队伍窗口现在开着的是不是异色团体战。首领编号写在标题的图片上，再和各地区今天的首领对一下
  let lastRegion = '';
  document.addEventListener('click', event => {
    const el = event.target instanceof Element && event.target.closest('[data-raid-edit],[data-raid-lend],[data-raid-go]');
    if (el) lastRegion = el.dataset.raidEdit || el.dataset.raidLend || el.dataset.raidGo;
  }, true);
  function current(ns) {
    const pick = document.querySelector('#evt-pick.open'), line = pick?.querySelector('#evt-lendline');
    if (!line || line.hidden || !pick.querySelector('#evt-opt')) return null;
    const boss = Number(pick.querySelector('.evt-leg [data-id]')?.dataset.id);
    const regions = ns.Raids.regions().map(item => item.key).filter(key => Number(ns.Raids.bossOn(key)) === boss);
    if (!boss || !regions.length) return null;
    return { reg: regions.includes(lastRegion) ? lastRegion : regions[0], boss, name: ns.Game.DEX[boss]?.name || '' };
  }
  // 一键日常不开窗口，直接说是哪个地区
  const target = (ns, reg) => {
    if (!reg) return current(ns);
    const boss = Number(ns.Raids.bossOn(reg));
    return boss ? { reg, boss, name: ns.Game.DEX[boss]?.name || '' } : null;
  };
  const rulesOf = ns => {
    const { RAID, STATUS_TEAM, STATUS_PARA_COST } = ns.CONFIG, { MAX = 3, st } = ns.FriendLend, used = Object.keys(st?.().used || {});
    return { own: RAID.MINE, lent: RAID.LENT, legends: RAID.LEGENDS || Infinity, statusTeam: STATUS_TEAM || [], paraCost: STATUS_PARA_COST || 0,
      room: from => MAX - used.filter(uid => uid.startsWith('f:' + from + ':')).length, apart: (a, b) => ns.Game.teamApart(a.mon, b.mon) };
  };
  function why(ns, now, lend = true) {
    const { Raids, Game, FriendLend } = ns;
    if (!FriendLend?.offers || !Raids?.teamKey || !Game.beingOf || !Game.teamApart || !ns.Adventure.counterParts) return '当前游戏版本不能用亲友优化。';
    if (Raids.done(now.reg)) return '今天的首领已经抓到了。';
    if (Game.S.adv?.event?.raid) return '团体战正在进行，请先结束再配队。';
    return lend && FriendLend.hereLock(now.reg) ? '需要先赢得该地区的联盟，才能在这里借用好友的精灵。' : '';
  }
  function state(_, ns) {
    const now = ns && current(ns);
    return now ? { open: true, ...now, why: why(ns, now) } : { open: false };
  }

  // 候选：分数和游戏「一键优化」用的是同一个函数。友情等级的加成游戏配队时没有算，这里补上
  function gather(ns, now, pins, lend = true) {
    const { Game, Adventure, FriendLend, FriendGifts, Raids, CONFIG } = ns;
    const foe = { id: now.boss, level: CONFIG.RAID.LEVEL, boss: true }, memo = new Map();
    const apartIds = new Set((CONFIG.TEAM_APART || []).flatMap(([id, others]) => [id, ...others]));
    const parts = mon => {
      const key = [mon.id, Math.min(mon.level, foe.level), !!mon.shiny, mon.rank ?? 0, mon.sb ?? '', mon.statMult ?? 1, JSON.stringify(mon.taste ?? 0), String(mon.ban ?? '')].join('|');
      if (!memo.has(key)) memo.set(key, Adventure.counterParts(mon, foe));
      return memo.get(key);
    };
    const card = (mon, extra) => ({ uid: mon.uid, mon, group: Game.beingOf(mon), mega: Game.isMegaMon(mon), legend: Game.isLegend(mon.id), special: apartIds.has(mon.id), ...parts(mon), ...extra });
    const own = Game.allMons().map(mon => card(mon));
    const marked = new Set(pins), friends = new Map(), lent = [], resting = [];
    for (const mon of lend ? FriendLend.offers() : []) {
      const from = mon.lent.from, pin = marked.has(from);
      if (!pin && FriendLend.lock(mon)) continue;
      const friend = FriendLend.friendOf(from), bonus = FriendGifts?.bonus?.(friend ? FriendLend.total(friend) : 0) || 1;
      const name = shortName(friend?.name || mon.lent.name);
      if (pin) friends.set(from, name);
      const { lent: _lent, ...plain } = mon;
      const item = card(bonus > 1 ? { ...plain, statMult: bonus } : plain, { from, pin, friend: name });
      if (FriendLend.lock(mon)) resting.push({ item, text: FriendLend.regionOk(mon.id) ? '今天已经借过' : '它的地区您还没有通关' });
      else lent.push(item);
    }
    // 没借满时由训练家补位，顺序就是游戏里的顺序
    const fill = Raids.bots(now.reg).flatMap(bot => bot.mons.map(mon => card(mon, { from: 'bot', friend: bot.name }))).slice(0, CONFIG.RAID.LENT);
    return { own, lent, fill, resting, friends };
  }

  const show = (ns, item) => ({ uid: item.uid, id: item.mon.id, name: ns.Game.DEX[item.mon.id]?.name || '', shiny: !!item.mon.shiny, level: item.mon.level, rank: ns.Game.rankOf(item.mon), mega: item.mega, from: item.from, friend: item.friend, pin: !!item.pin });
  // 上场时借来的精灵长什么样，照游戏开打那一步的写法：同一位好友的排在一起，训练家在最后
  const allies = team => {
    const count = new Map(), order = [...new Set(team.map(item => item.from))];
    return [...team].sort((a, b) => order.indexOf(a.from) - order.indexOf(b.from)).map(({ mon, from, friend }) => {
      if (from === 'bot') return mon;
      const index = count.get(from) || 0;
      count.set(from, index + 1);
      return { ...mon, uid: `rl-f-${from}-${index}`, xp: 0, bot: true, owner: friend };
    });
  };

  // 绿心好友没借到的每一只，说清楚为什么
  function reasons(ns, { lent, resting }, team, rules) {
    const nameOf = item => ns.Game.DEX[item.mon.id]?.name || '';
    const rest = lent.filter(item => item.pin && !team.lent.includes(item)).map(item => {
      const full = team.lent.length >= rules.lent && team.lent.every(other => other.pin);
      const others = [...team.own, ...team.lent], clash = Plan.why(others, item, rules);
      const rival = clash && (clash.other.from ? clash.other.friend + '的' : '您的') + nameOf(clash.other);
      const text = clash?.kind === 'mega' ? `和${rival}都是 Mega，一队只能有一只`
        : clash?.kind === 'same' ? (clash.other.group === item.group ? `队里已有${rival}，同样的只能上一只` : `不能和${rival}同队`)
          : clash?.kind === 'friend' ? '这位好友今天借满了'
            : clash ? `一队只能有一只传说的宝可梦`
              : full ? `${rules.lent} 个位置已经借满` : '这次不如别的好友';
      return { ...show(ns, item), text, free: true, weak: !clash && !full };
    });
    return [...rest, ...resting.map(({ item, text }) => ({ ...show(ns, item), text }))];
  }

  let refreshedAt = 0;
  async function refresh(ns) {
    const friends = ns.Cloud?.friends;
    if (!friends?.refresh) return '当前游戏版本没有好友助战。';
    if (friends.loaded && Date.now() - refreshedAt < 3000) return '';
    let timer = 0, reply = null;
    try { reply = await Promise.race([friends.refresh(), new Promise(resolve => { timer = setTimeout(resolve, 8000); })]); }
    catch {} finally { clearTimeout(timer); }
    if (reply && !reply.error) { refreshedAt = Date.now(); return ''; }
    return friends.loaded ? '好友名单这次没有刷新成功，用的是刚才的名单。' : '暂时读不到好友名单，请确认游戏已登录。';
  }

  // borrow 为假时一只也不借；一键日常碰上还不能借好友的地区，也按不借来配
  async function plan({ pins = [], reg = '', borrow = true }, ns) {
    const stop = blocked(ns);
    if (stop) return { error: stop };
    const lend = borrow && !(reg && ns.FriendLend?.hereLock?.(reg));
    const before = target(ns, reg);
    if (!before) return { error: reg ? '今天的首领还没读到。' : '请先打开异色团体战的队伍窗口。' };
    const no = why(ns, before, lend);
    if (no) return { error: no };
    const note = lend ? await refresh(ns) : '', now = target(ns, reg);
    if (now?.reg !== before.reg || now.boss !== before.boss) return { error: '队伍窗口已经换了，请重新点一次。' };
    const rules = rulesOf(ns), found = gather(ns, now, pins, lend);
    if (!found.own.length) return { error: '电脑里没有可以上场的宝可梦。' };
    const groups = Plan.solve({ ...found, rules, top: 2 });
    const teams = groups.flatMap(({ lent, teams }) => teams.map(team => {
      const fill = found.fill.slice(0, rules.lent - team.lent.length);
      return { count: lent, score: team.score, own: team.own.map(item => show(ns, item)), lent: team.lent.map(item => show(ns, item)), fill: fill.map(item => show(ns, item)),
        skipped: reasons(ns, found, team, rules), allies: allies([...team.lent, ...fill]) };
    }));
    if (!teams.length) return { error: '配不出能上场的队伍。' };
    const speed = Number(ns.Adventure.speed?.()) || 1;
    return { ...now, note, limit: rules.lent, friends: [...found.friends.values()], ready: found.lent.filter(item => item.pin).length, teams, stepMs: ns.CONFIG.ACTION_MS / speed, save: JSON.stringify(ns.Game.S) };
  }

  // 放进队伍前再照现在的情况核对一遍：精灵还在、没被借走、没有两只 Mega
  function apply({ reg, boss, own, lent, auto = false }, ns) {
    const stop = blocked(ns), now = ns && target(ns, auto ? reg : '');
    if (stop) return { error: stop };
    if (!now || now.reg !== reg || now.boss !== boss) return { error: '队伍窗口已经换了，请重新点一次。' };
    const no = why(ns, now, !auto || lent.length > 0);
    if (no) return { error: no };
    const { Game, FriendLend, Raids } = ns, rules = rulesOf(ns);
    const mine = own.map(uid => Game.allMons().find(mon => mon.uid === uid)), helpers = lent.map(uid => FriendLend.offers().find(mon => mon.uid === uid));
    if (!mine.length || mine.length > rules.own || mine.some(mon => !mon)) return { error: '有精灵已经不在电脑里，请重新算一次。' };
    if (helpers.length > rules.lent || helpers.some(mon => !mon || FriendLend.lock(mon))) return { error: '有精灵现在借不到了，请重新算一次。' };
    const team = [];
    for (const mon of [...mine, ...helpers]) {
      const item = { mon, group: Game.beingOf(mon), mega: Game.isMegaMon(mon), legend: Game.isLegend(mon.id) };
      if (Plan.why(team, item, rules)) return { error: '这支队伍不符合游戏的规则，请重新算一次。' };
      team.push(item);
    }
    const list = Game.eventTeam(Raids.teamKey(reg)), old = [...list];
    list.splice(0, list.length, ...own, ...lent);
    try { Game.save(); } catch (error) { list.splice(0, list.length, ...old); throw error; }
    // 玩家今天自己在窗口里定的，一键日常照用，不再重算
    try { if (!auto) localStorage.setItem(BY_HAND, JSON.stringify({ reg, date: Raids.dateKey(), uids: list })); } catch {}
    if (!auto) document.querySelector('#evt-pick.open [data-evt-close]')?.click();
    const kept = Game.eventTeam(Raids.teamKey(reg));
    return [...own, ...lent].every((uid, i) => kept[i] === uid) ? { ok: true } : { error: '没有确认放好，请到队伍窗口里看一下。' };
  }

  add({ 'raid-team-state': state, 'raid-team-plan': plan, 'raid-team-apply': apply });
})();
