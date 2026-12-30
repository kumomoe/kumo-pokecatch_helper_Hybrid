// 每日团闪、世界首领阿尔宙斯、传说超级团体战的游戏侧：看开没开、放队伍、开打、打完一场后离开。
// 开打和离开都走游戏自己的入口；能不能打、谁能上场也都问游戏
(() => {
  'use strict';

  const { add, blocked } = window.SpiderMainOps;
  const ARCEUS = 493, PICKED = 'spiderBossPicked';
  const step = zone => zone.chroma ? 6 : zone.mcap ? 7 : zone.elite || 0;

  /* ---------- 盯着正在打的那一场 ---------- */
  // 游戏输了会自己重来，不留记录。对手的编号每场不同：换了对手而胜场没涨，就是输了一场
  let watch = null;
  function current(ns) {
    const adv = ns.Adventure.state || {}, boss = ns.MegaRaid?.boss?.();
    if (adv.event?.raid && !adv.event.fete) return { kind: 'raid', key: adv.event.reg };
    if (adv.zone && !adv.zone.riddle && adv.zone.id === ARCEUS) return { kind: 'arceus', key: '' };
    if (adv.zone && boss && adv.zone.id === boss) return { kind: 'titan', key: String(step(adv.zone)) };
    return null;
  }
  function look() {
    const ns = window.SpiderMainOps.ready(), now = ns && current(ns);
    if (!now) { watch = null; return; }
    const id = now.kind + now.key, foe = ns.Adventure.state.battle?.enemies?.[0]?.uid || '', wins = Number(ns.Game.S.stats?.wins) || 0;
    if (watch?.id !== id) watch = { id, foe: '', wins, fights: 0, lost: 0 };
    if (!foe || foe === watch.foe) return;
    if (watch.foe) { watch.fights++; watch.lost = wins > watch.wins ? 0 : watch.lost + 1; }
    watch.foe = foe; watch.wins = wins;
  }
  setInterval(() => { try { look(); } catch {} }, 500);

  /* ---------- 放谁上场 ---------- */
  // 和游戏「一键优化」用的是同一个打分：每只对这个首领的价值，再按搭配依次挑
  function choose(ns, { foe, level, size, legends = Infinity, zone = 0, species = false, skip = null }) {
    const { Game, Adventure } = ns, target = { id: foe, level, boss: true }, seen = new Set(), busy = new Set(window.SpiderMineReservedUids?.() || []);
    const valued = Game.allMons().filter(mon => !busy.has(mon.uid) && !(zone && Game.can(mon, 'zone', zone)) && !skip?.(mon))
      .map(mon => ({ mon, parts: Adventure.counterParts(mon, target) })).sort((a, b) => b.parts.value + b.parts.dot - a.parts.value - a.parts.dot)
      .filter(({ mon }) => { const kin = species ? Game.speciesOf(mon) : Game.beingOf(mon); return !seen.has(kin) && seen.add(kin); });
    let list = valued;
    for (let i = 0; i < 6; i++) {
      const uids = Adventure.counterTeam(list.map(({ mon, parts }) => ({ uid: mon.uid, ...parts, legend: Game.isLegend(mon.id) })), size, legends);
      const mons = uids.map(uid => Game.getMon(uid)), clash = mons.find((mon, at) => mons.slice(0, at).some(other => Game.teamApart(mon, other) || Game.isMegaMon(mon) && Game.isMegaMon(other)));
      if (!clash) return uids;
      list = list.filter(({ mon }) => mon.uid !== clash.uid);
    }
    return [];
  }
  const worth = (ns, uids, foe, level) => uids.reduce((sum, uid) => { const mon = ns.Game.getMon(uid); if (!mon) return sum; const parts = ns.Adventure.counterParts(mon, { id: foe, level, boss: true }); return sum + parts.value + parts.dot; }, 0);
  const pickedAt = () => { try { return JSON.parse(localStorage.getItem(PICKED)) || {}; } catch { return {}; } };
  // 玩家自己放的不动；空着的、上次替别的首领放的，换成最合适的。put 返回错误，没有错误返回空
  function fill(ns, team, slot, tag, want) {
    const old = [...team], memo = pickedAt()[slot], ours = memo && JSON.stringify(memo.uids) === JSON.stringify(old);
    if (old.length && !(ours && memo.tag !== tag) && !(want.loose && worth(ns, old, want.foe, want.level) < worth(ns, choose(ns, want), want.foe, want.level) * .85)) return '';
    const uids = choose(ns, want);
    if (!uids.length) return old.length ? '' : '没有能上场的宝可梦';
    team.splice(0, team.length, ...uids);
    if (ns.Game.S.teamAway) delete ns.Game.S.teamAway[slot];
    try { ns.Game.save(); } catch (error) { team.splice(0, team.length, ...old); throw error; }
    try { localStorage.setItem(PICKED, JSON.stringify({ ...pickedAt(), [slot]: { tag, uids } })); } catch {}
    return '';
  }

  /* ---------- 每日团闪 ---------- */
  // 玩家今天在「亲友优化」窗口里自己放好的那支，人还都在
  function byHand(ns, reg) {
    try {
      const saved = JSON.parse(localStorage.getItem('spiderRaidByHand')), team = ns.Game.S.eventTeams?.[ns.Raids.teamKey(reg)] || [];
      return saved.reg === reg && saved.date === ns.Raids.dateKey() && String(saved.uids) === String(team) && team.every(uid => ns.Game.getMon(uid));
    } catch { return false; }
  }
  // 打着的时候自己的精灵可以被派去挖矿。空出来的位置补上剩下里最合适的，不动借来的
  function refill(_, ns) {
    const stop = blocked(ns), event = ns && current(ns)?.kind === 'raid' && ns.Game.S.adv.event;
    if (stop || !event) return { error: stop || '没有在打' };
    const { Raids, Game, CONFIG } = ns, team = Game.eventTeam(Raids.teamKey(event.reg)), own = Raids.mine(event.reg), missing = CONFIG.RAID.MINE - own.length;
    if (missing <= 0) return { ok: true, added: 0 };
    const mates = [...own.map(uid => Game.getMon(uid)), ...Raids.team().map(uid => Raids.allyMon(uid)).filter(Boolean)];
    const legends = mates.filter(mon => Game.isLegend(mon.id)).length;
    const clash = mon => mates.some(other => Game.beingOf(other) === Game.beingOf(mon) || Game.teamApart(mon, other) || Game.isMegaMon(mon) && Game.isMegaMon(other)) || Game.isLegend(mon.id) && legends >= (CONFIG.RAID.LEGENDS || Infinity);
    const uids = choose(ns, { foe: event.id, level: CONFIG.RAID.LEVEL, size: missing, legends: CONFIG.RAID.LEGENDS || Infinity, skip: clash });
    if (!uids.length) return { error: '没有能补的' };
    team.unshift(...uids);
    Game.save();
    return { ok: true, added: uids.length };
  }
  function raidState(ns) {
    const { Raids, Game, CONFIG } = ns, now = current(ns);
    if (!Raids?.regions) return { why: '当前游戏版本没有每日团体战' };
    if (now?.kind === 'raid') {
      const { reg, id, date } = Game.S.adv.event;
      return { running: true, short: Raids.mine(reg).length < CONFIG.RAID.MINE, reg, id, name: Game.DEX[id]?.name || '', tried: Raids.tried(reg, date), pity: Math.max(0, CONFIG.RAID.PITY - Raids.pity(reg, date)), rate: CONFIG.RAID.CATCH, lost: watch?.lost || 0 };
    }
    if (!Raids.unlocked()) return { why: '还没解锁' };
    if (!Raids.ready()) { void Raids.sync(); return { why: '今天的首领还没读到', wait: true }; }
    // 已经有这只异色的地区不打：抓到只换成经验，不值得占几个小时
    const list = Raids.regions(), left = list.filter(({ key }) => Raids.bossOn(key) && !Raids.done(key)), open = left.find(({ key }) => !Game.isDup?.({ id: Raids.bossOn(key), shiny: true }, key));
    if (!list.length) return { why: '还没有能打的地区' };
    if (!open) return { done: true, why: left.length ? '今天是' + left.map(({ key }) => Game.DEX[Raids.bossOn(key)]?.name || '').join('、') + '，异色您已经有了，不打' : '今天的抓到了' };
    const reg = open.key, id = Raids.formOf?.(Raids.bossOn(reg), reg) || Raids.bossOn(reg), block = Raids.block(reg);
    return { reg, id, byHand: byHand(ns, reg), name: Game.DEX[id]?.name || '', tried: Raids.tried(reg), pity: Math.max(0, CONFIG.RAID.PITY - Raids.pity(reg)), rate: CONFIG.RAID.CATCH, next: window.SpiderRaidReroll?.(ns)?.name || '',
      // 队伍空着不算，开打前会自动放
      why: block && Raids.mine(reg).length ? block : '' };
  }
  // borrow 为假：不借好友，以前借在队伍里的也拿掉，免得开打时用掉次数
  function goRaid(ns, borrow = true) {
    const { Raids, Game, CONFIG } = ns, now = raidState(ns);
    if (now.running) return { ok: true };
    if (now.why || !now.reg) return { error: now.why || '没有能打的' };
    const slot = Raids.teamKey(now.reg), team = Game.eventTeam(slot);
    if (!borrow && ns.FriendLend) for (let i = team.length - 1; i >= 0; i--) if (ns.FriendLend.isCopy(team[i])) team.splice(i, 1);
    const lent = team.filter(uid => ns.FriendLend?.isCopy(uid)), own = team.filter(uid => !lent.includes(uid));
    // 玩家自己借了好友的，说明队伍是今天排的，不动
    const trouble = lent.length && own.length ? '' : fill(ns, team, slot, Raids.dateKey(), { foe: now.id, level: CONFIG.RAID.LEVEL, size: CONFIG.RAID.MINE, legends: CONFIG.RAID.LEGENDS || Infinity, loose: true });
    if (trouble) return { error: trouble };
    const block = Raids.block(now.reg);
    if (block) return { error: block };
    window.SpiderGo.raid(ns, now.reg);
    return current(ns)?.kind === 'raid' ? { ok: true } : { error: '游戏没有开始团体战' };
  }

  /* ---------- 世界首领阿尔宙斯 ---------- */
  function arceusState(ns) {
    const { WorldBoss, Game, CONFIG } = ns;
    if (!WorldBoss?.state || !CONFIG.WORLDBOSS) return { why: '当前游戏版本没有世界首领' };
    void WorldBoss.refresh?.();
    const now = WorldBoss.state(), base = { phase: now.phase, next: now.next || 0, tries: WorldBoss.tries(now), rate: CONFIG.WORLDBOSS.CATCH };
    if (current(ns)?.kind === 'arceus') return { ...base, running: true, end: now.captureEnd || 0, lost: watch?.lost || 0 };
    if (!WorldBoss.open()) return { ...base, why: '先赢下神奥联盟' };
    if (now.phase === 'shield') {
      const left = WorldBoss.left(now), ready = left > 0 && WorldBoss.autoTeam(now).length > 0;
      return { ...base, quick: ready, left, perDay: CONFIG.WORLDBOSS.PER_DAY, pct: now.pct, dayEnd: now.dayEnd, done: !ready };
    }
    if (now.phase === 'capture') return WorldBoss.caught(now) ? { ...base, done: true, got: true } : { ...base, end: now.captureEnd, go: WorldBoss.catchable(now), why: WorldBoss.catchable(now) ? '' : '现在不能抓' };
    return { ...base, done: now.phase === 'gone' || now.phase === 'over' };
  }
  // 打护盾：一次派没出手过的最强 6 只，伤害由游戏算、交给服务器
  async function hit(_, ns) {
    const stop = blocked(ns);
    if (stop) return { error: stop };
    const { WorldBoss } = ns, now = WorldBoss.state(), team = now.phase === 'shield' && WorldBoss.left(now) > 0 ? WorldBoss.autoTeam(now) : [];
    if (!team.length) return { error: '今天没有能出手的了' };
    const reply = await WorldBoss.attack(team);
    if (!reply || reply.error) return { error: reply?.error || '服务器没有回应' };
    try { ns.App?.refresh?.(); } catch {}
    return { ok: true, dmg: reply.plan.dmg, wait: Math.round(reply.plan.dur * 1000), left: WorldBoss.left() };
  }

  /* ---------- 传说超级团体战 ---------- */
  function titanState(ns) {
    const { MegaRaid, LegendZones, Game } = ns, now = current(ns);
    if (!MegaRaid?.nextStep || !MegaRaid.on()) return { why: '当前游戏版本没有传说超级团体战' };
    const next = MegaRaid.weekEnds(), soon = MegaRaid.next?.();
    if (now?.kind === 'titan') { const { id, foe } = Game.S.adv.zone; return { running: true, id, foe, name: Game.DEX[foe]?.name || '', tier: Number(now.key), end: next, lost: watch?.lost || 0, tries: Game.S.adv.zone.tries || 1 }; }
    if (!MegaRaid.unlocked()) return { why: '先赢下卡洛斯联盟' };
    if (MegaRaid.closed()) return { closed: true, next, name: soon ? Game.DEX[soon.boss]?.name || '' : '' };
    const id = MegaRaid.boss();
    if (!id) { void MegaRaid.loadWeek(); return { why: '本周的首领还没读到', wait: true }; }
    const why = MegaRaid.why(id), zone = LegendZones.get(id), foe = zone ? Number(LegendZones.eliteFoe(zone)) || id : id, name = Game.DEX[foe]?.name || '';
    if (why === 'done') return { done: true, id, foe, name };
    if (why) return { id, foe, name, why: why === 'base' ? '要先有「' + (Game.DEX[zone?.base]?.name || '它的普通形态') + '」' : '现在不能打' };
    return { id, foe, name, tier: MegaRaid.nextStep(id), end: next };
  }
  function goZone(ns, kind) {
    const { Game, CONFIG } = ns, now = kind === 'arceus' ? arceusState(ns) : titanState(ns);
    if (now.running) return { ok: true };
    const id = kind === 'arceus' ? ARCEUS : now.id, foe = kind === 'arceus' ? ARCEUS : now.foe, tier = kind === 'arceus' ? 0 : now.tier;
    if (now.why || !id || kind === 'arceus' && !now.go || kind === 'titan' && !tier) return { error: now.why || '现在没有能打的' };
    const elite = kind === 'titan', trouble = fill(ns, Game.zoneTeam(id), 'zone:' + id, elite ? 'step' + tier : 'capture',
      { foe, level: CONFIG.MAX_LEVEL, size: CONFIG.TEAM_SIZE, legends: elite ? CONFIG.ELITE.LEGENDS : Infinity, zone: id, species: elite });
    if (trouble) return { error: trouble };
    window.SpiderGo.zone(ns, id, tier);
    const zone = Game.S.adv?.zone;
    return zone?.id === id && step(zone) === tier ? { ok: true } : { error: '游戏没有进入这一场' };
  }

  /* ---------- 对外 ---------- */
  const STATES = { raid: raidState, arceus: arceusState, titan: titanState };
  const safe = (read, ns) => { try { return read(ns); } catch (error) { return { why: '暂时读不到：' + (error?.message || error) }; } };
  add({
    'boss-state': (_, ns) => ns ? { now: ns.Game.time(), ...Object.fromEntries(Object.entries(STATES).map(([kind, read]) => [kind, safe(read, ns)])) } : null,
    'boss-go'({ kind, borrow }, ns) {
      if (ns?.CandyRun?.run?.() || ns?.Screens?.bloc?.playing?.()) return {error:'等待日常战斗结算'};
      const stop = blocked(ns);
      return stop ? { error: stop } : kind === 'raid' ? goRaid(ns, borrow) : goZone(ns, kind);
    },
    'boss-hit': hit,
    'boss-refill': refill,
    // 打完手上这一场再离开：fights 是开口时已经打完的场数
    'boss-leave'({ kind, fights = null, now: force = false }, ns) {
      const on = ns && current(ns);
      if (on?.kind !== kind) return { left: true };
      look();
      if (fights == null) fights = watch?.fights || 0;
      if (!force && ns.Adventure.state.battle && (watch?.fights || 0) === fights) return { left: false, fights };
      if (blocked(ns)) return { left: false, fights };
      if (kind === 'raid') ns.Adventure.leaveEvent(); else ns.Adventure.leaveZone();
      try { ns.App?.refresh?.(); } catch {}
      return { left: current(ns)?.kind !== kind, fights };
    },
  });
})();
