// 每日团闪、世界首领阿尔宙斯、传说超级团体战的游戏侧：看开没开、放队伍、开打、打完一场后离开。
// 开打和离开都走游戏自己的入口；能不能打、谁能上场也都问游戏
(() => {
  'use strict';

  const { add, blocked } = window.SpiderMainOps;
  const ARCEUS = 493, PICKED = 'spiderBossPicked';
  const step = zone => zone.chroma ? 6 : zone.mcap ? 7 : zone.elite || 0;
  // 传说超级团体战一周有两三只，都算
  const weekly = ns => ns.MegaRaid?.bosses?.() || [ns.MegaRaid?.boss?.()].filter(Boolean);
  const ORDER = 'spiderTitanOrder', GEM = 'spiderArceusGem';
  // 「垫球」页选来垫球的那只：zone:编号:第几档。抓普通和抓异色才会抛球，别的档照打
  const lockedStep = (id, tier) => { try { return tier >= 6 && localStorage.getItem('spiderPadLock') === 'zone:' + id + ':' + tier; } catch { return false; } };
  const stored = (key, empty) => { try { return JSON.parse(localStorage.getItem(key)) ?? empty; } catch { return empty; } };

  /* ---------- 盯着正在打的那一场 ---------- */
  // 游戏输了会自己重来，不留记录。对手的编号每场不同：换了对手而胜场没涨，就是输了一场
  let watch = null;
  function current(ns) {
    const adv = ns.Adventure.state || {};
    if (adv.event?.raid && !adv.event.fete) return { kind: 'raid', key: adv.event.reg };
    if (adv.zone && !adv.zone.riddle && adv.zone.id === ARCEUS) return { kind: 'arceus', key: String(step(adv.zone)) };
    if (adv.zone && weekly(ns).includes(adv.zone.id)) return { kind: 'titan', key: String(step(adv.zone)) };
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
    // 上次替玩家配的那支，有人被派去挖矿了：重新配满
    const short = memo && memo.tag === tag && old.length && old.length < memo.uids.length && old.every(uid => memo.uids.includes(uid));
    if (old.length && !short && !(ours && memo.tag !== tag) && !(want.loose && worth(ns, old, want.foe, want.level) < worth(ns, choose(ns, want), want.foe, want.level) * .85)) return '';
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
  // own：拿来垫球的，已经有这只异色也算能打
  function raidState(ns, _tired, own = false) {
    const { Raids, Game, CONFIG } = ns, now = current(ns);
    if (!Raids?.regions) return { why: '当前游戏版本没有每日团体战' };
    if (now?.kind === 'raid') {
      const { reg, id, date } = Game.S.adv.event;
      return { running: true, short: Raids.mine(reg).length < CONFIG.RAID.MINE, reg, id, name: Game.DEX[id]?.name || '', tried: Raids.tried(reg, date), pity: Math.max(0, CONFIG.RAID.PITY - Raids.pity(reg, date)), rate: CONFIG.RAID.CATCH, lost: watch?.lost || 0 };
    }
    const end = Raids.nextDay?.() || 0, clock = Game.time();
    if (!Raids.unlocked()) return { why: '还没解锁' };
    if (!Raids.ready()) { void Raids.sync(); return { why: '今天的首领还没读到', wait: true }; }
    // 已经有这只异色的地区不打：抓到只换成经验，不值得占几个小时
    const list = Raids.regions(), left = list.filter(({ key }) => Raids.bossOn(key) && !Raids.done(key)), open = left.find(({ key }) => !Game.isDup?.({ id: Raids.bossOn(key), shiny: true }, key)) || own && left[0];
    if (!list.length) return { why: '还没有能打的地区' };
    if (!open) return { done: true, why: left.length ? '今天是' + left.map(({ key }) => Game.DEX[Raids.bossOn(key)]?.name || '').join('、') + '，异色您已经有了，不打。可以拿来垫球' : '今天的抓到了' };
    const reg = open.key, id = Raids.formOf?.(Raids.bossOn(reg), reg) || Raids.bossOn(reg), block = Raids.block(reg);
    return { reg, id, end, now: clock, byHand: byHand(ns, reg), name: Game.DEX[id]?.name || '', tried: Raids.tried(reg), pity: Math.max(0, CONFIG.RAID.PITY - Raids.pity(reg)), rate: CONFIG.RAID.CATCH, next: window.SpiderRaidReroll?.(ns)?.name || '',
      // 队伍空着不算，开打前会自动放
      why: block && Raids.mine(reg).length ? block : '' };
  }
  // borrow 为假：不借好友，以前借在队伍里的也拿掉，免得开打时用掉次数
  function goRaid(ns, borrow = true, had = false) {
    const { Raids, Game, CONFIG } = ns, now = raidState(ns, [], had);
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
    const now = WorldBoss.state(), base = { phase: now.phase, next: now.next || 0, tries: WorldBoss.tries(now), rate: CONFIG.WORLDBOSS.CATCH, end: now.captureEnd || 0, gem: stored(GEM, '') };
    const second = WorldBoss.second?.() || null, L = ns.LegendZones, zone = L.get(ARCEUS), best = Number(L.eliteBest?.(ARCEUS)) || 0, stage = Number(L.chromaStage?.(ARCEUS)) || 0, caught = WorldBoss.caught(now);
    const bars = second && { n: second.bars, left: second.barsLeft, pct: second.pct, type: second.type, types: second.types || [second.type], down: !!second.fallAt };
    const picks = (L.wbPicks?.() || []).map(({ ed, t, of }) => ({ ed, t, of }));
    // 走到哪一步：1 第一面护盾，2 抓，3 第二面护盾，4 精英档，5 抓异色
    const at = now.phase === 'shield' ? 1 : now.phase !== 'capture' ? 0 : !caught ? 2 : !second?.fallAt ? 3 : stage >= 3 ? 6 : stage === 2 ? 5 : 4;
    Object.assign(base, { at, best, second: bars, picks, three: (bars?.types || []).length > 1 });
    if (current(ns)?.kind === 'arceus') return { ...base, running: true, tier: step(Game.S.adv.zone), lost: watch?.lost || 0 };
    if (!WorldBoss.open()) return { ...base, why: '先赢下神奥联盟' };
    const hits = (shield, two) => { const left = WorldBoss.left(shield), ready = left > 0 && !WorldBoss.barred?.(shield) && WorldBoss.autoTeam(shield).length > 0; return { ...base, quick: ready, two, left, perDay: CONFIG.WORLDBOSS.PER_DAY, pct: shield.pct, dayEnd: shield.dayEnd, done: !ready }; };
    if (at === 1) return hits(now, false);
    if (at === 2) return { ...base, tier: 0, go: WorldBoss.catchable(now), why: WorldBoss.catchable(now) ? '' : '现在不能抓' };
    if (at === 3) return second ? hits(second, true) : { ...base, done: true, got: true };
    if (at === 4) { const tier = Number(L.eliteNext?.(ARCEUS)) || 0, open = tier && L.eliteOpen?.(zone); return open ? { ...base, tier, go: true } : { ...base, done: true, got: true, why: ns.Underground?.unlocked?.() === false ? '精英档要先开放地下通道' : '' }; }
    if (at === 5) return { ...base, tier: 6, go: true };
    return { ...base, done: true, got: at === 6 };
  }
  // 精英 I 到 IV 给的至尊宝石要自己选属性：按玩家选的来，这次没有就拿第一种
  function takeGems({ type }, ns) {
    if (type !== undefined) { try { localStorage.setItem(GEM, JSON.stringify(type)); } catch {} }
    const got = [];
    for (const { ed, t, of } of ns?.LegendZones?.wbPicks?.()?.slice() || []) { const want = stored(GEM, ''), one = of.includes(want) ? want : of.length === 1 ? of[0] : ''; if (one && ns.LegendZones.wbPick(ed, t, one)) got.push(one); }
    if (got.length) try { ns.App?.refresh?.(); } catch {}
    return { ok: true, got };
  }
  // 打出去的那一下服务器记了，回复却没收到（刚好刷新了网页、断了一下网），游戏就少记一次：
  // 还写着能打几次，再派同一批又被拒绝。问服务器今天到底打过哪几次，照它的补上。第二面护盾服务器不给名单，不管
  async function recount(ns) {
    const { WorldBoss, Cloud, Game } = ns;
    let data = null;
    try { data = (await Cloud?.wb?.state?.())?.data; } catch { /* 没连上，按游戏记的来 */ }
    const now = WorldBoss.state();
    if (now.phase !== 'shield' || !Array.isArray(data?.mine) || data.ed?.n && data.ed.n !== now.n) return null;
    const mine = WorldBoss.mine(now), rows = data.mine.filter(row => row?.day === now.day && Array.isArray(row.uids)), missed = rows.flatMap(row => row.uids).filter(uid => !mine.used?.[uid]);
    if (rows.length > (mine.n || 0) || missed.length) {
      for (const uid of missed) (mine.used ||= {})[uid] = 1;
      mine.n = Math.max(mine.n || 0, rows.length);
      mine.dmg = Math.max(mine.dmg || 0, data.mine.reduce((sum, row) => sum + (Number(row.dmg) || 0), 0));
      Game.save();
    }
    return rows;
  }
  // 打护盾：一次派没出手过的最强 6 只，伤害由游戏算、交给服务器
  let counted = '';
  async function hit(_, ns) {
    const stop = blocked(ns);
    if (stop) return { error: stop };
    const { WorldBoss } = ns, open = WorldBoss.state(), day = open.n + ':' + open.day, RESTED = ns._t?.("A déjà attaqué aujourd'hui.");
    // 每次打开网页后，当天第一次出手前先和服务器对一遍
    if (open.phase === 'shield' && counted !== day && await recount(ns)) counted = day;
    let error = '今天没有能出手的了';
    for (let tries = 0; tries < 4; tries++) {
      // 第二面护盾要自己抓到过才能打，属性相克的伤害 ×1.5，游戏的自动配队已经算进去了
      const first = WorldBoss.state(), two = first.phase === 'capture', shield = () => two ? WorldBoss.second?.() || first : WorldBoss.state(), now = shield(), team = now.phase === 'shield' && WorldBoss.left(now) > 0 && !WorldBoss.barred?.(now) ? WorldBoss.autoTeam(now) : [];
      if (!team.length) break;
      const done = (dmg, wait) => { try { ns.App?.refresh?.(); } catch {} return { ok: true, dmg, wait, two, left: WorldBoss.left(shield()) }; };
      const reply = await WorldBoss.attack(team, two);
      if (reply && !reply.error) return done(reply.plan.dmg, Math.round(reply.plan.dur * 1000));
      error = reply?.error || '服务器没有回应';
      const uids = team.map(mon => mon.uid), rows = two ? null : await recount(ns), mine = rows?.find(row => uids.every(uid => row.uids.includes(uid)));
      // 没收到回复，其实打出去了
      if (mine && error !== RESTED) return done(Number(mine.dmg) || 0, Math.round((WorldBoss.duration?.(team) || 60) * 1000));
      if (!RESTED || error !== RESTED) break;
      // 里面有今天出过手的。对过名单还不知道是哪只，这一批今天都不再派，换下一批
      const used = WorldBoss.mine(shield()).used ||= {};
      if (!uids.some(uid => used[uid])) for (const uid of uids) used[uid] = 1;
    }
    return { error };
  }

  /* ---------- 传说超级团体战 ---------- */
  // tired：刚连输过、先歇着的，[编号, 第几档]。有别的能打就先打别的
  function titanState(ns, tired = []) {
    const { MegaRaid, LegendZones, Game } = ns, now = current(ns);
    if (!MegaRaid?.nextStep || !MegaRaid.on()) return { why: '当前游戏版本没有传说超级团体战' };
    const next = MegaRaid.weekEnds(), soon = MegaRaid.next?.();
    if (now?.kind === 'titan') { const { id, foe } = Game.S.adv.zone; return { running: true, id, foe, name: Game.DEX[foe]?.name || '', tier: Number(now.key), end: next, list: weekly(ns).map(one => { const zone = LegendZones.get(one), form = zone ? Number(LegendZones.eliteFoe(zone)) || one : one; return { id: one, foe: form, name: Game.DEX[form]?.name || '', best: Number(LegendZones.eliteBest(one)) || 0, caught: !!MegaRaid.capDone?.(one), shiny: Number(LegendZones.chromaStage(one)) >= 3, tier: MegaRaid.why(one) ? 0 : Number(MegaRaid.nextStep(one)) || 0, done: MegaRaid.why(one) === 'done', off: stored(ORDER, []).includes(-one) }; }), lost: watch?.lost || 0, tries: Game.S.adv.zone.tries || 1 }; }
    if (!MegaRaid.unlocked()) return { why: '先赢下卡洛斯联盟' };
    if (MegaRaid.closed()) return { closed: true, next, name: soon ? Game.DEX[soon.boss]?.name || '' : '' };
    const all = weekly(ns);
    if (!all.length) { void MegaRaid.loadWeek(); return { why: '本周的首领还没读到', wait: true }; }
    const order = stored(ORDER, []), rank = id => { const at = order.indexOf(id); return at < 0 ? 99 + all.indexOf(id) : at; };
    const list = [...all].sort((x, y) => rank(x) - rank(y)).map(id => {
      const why = MegaRaid.why(id), zone = LegendZones.get(id), foe = zone ? Number(LegendZones.eliteFoe(zone)) || id : id;
      return { id, foe, name: Game.DEX[foe]?.name || '', best: Number(LegendZones.eliteBest(id)) || 0, caught: !!MegaRaid.capDone?.(id), shiny: Number(LegendZones.chromaStage(id)) >= 3, tier: why ? 0 : Number(MegaRaid.nextStep(id)) || 0,
        done: why === 'done', off: order.includes(-id), why: why && why !== 'done' ? why === 'base' ? '要先有「' + (Game.DEX[zone?.base]?.name || '它的普通形态') + '」' : '现在不能打' : '' };
    });
    for (const x of list) { x.locked = lockedStep(x.id, x.tier); x.tired = tired.some(([id, tier]) => id === x.id && tier === x.tier); }
    // 点灭的不打；玩家排的在前。锁住的先跳过，别的都没得打时才写它，由外面说明原因
    const one = list.find(x => x.tier && !x.off && !x.locked && !x.tired) || list.find(x => x.tier && !x.off && !x.locked) || list.find(x => x.tier && !x.off), shown = one || list[0];
    if (list.every(x => x.done)) return { done: true, id: shown.id, foe: shown.foe, name: list.map(x => x.name).join('、'), list };
    if (!one) return { id: shown.id, foe: shown.foe, name: shown.name, list, ...list.some(x => x.tier) ? { done: true } : { why: shown.why || '现在不能打' } };
    return { id: one.id, foe: one.foe, name: one.name, tier: one.tier, end: next, list };
  }
  function goZone(ns, kind, tired) {
    const { Game, CONFIG } = ns, now = kind === 'arceus' ? arceusState(ns) : titanState(ns, tired);
    if (now.running) return { ok: true };
    const id = kind === 'arceus' ? ARCEUS : now.id, tier = now.tier || 0, foe = kind === 'arceus' ? tier ? Number(ns.LegendZones.eliteFoe(ns.LegendZones.get(ARCEUS))) || ARCEUS : ARCEUS : now.foe;
    if (now.why || !id || kind === 'arceus' && !now.go || kind === 'titan' && !tier) return { error: now.why || '现在没有能打的' };
    const elite = tier > 0, trouble = fill(ns, Game.zoneTeam(id), 'zone:' + id, elite ? 'step' + tier : 'capture',
      { foe, level: CONFIG.MAX_LEVEL, size: CONFIG.TEAM_SIZE, legends: elite ? CONFIG.ELITE.LEGENDS : Infinity, zone: id, species: elite });
    if (trouble) return { error: trouble };
    window.SpiderGo.zone(ns, id, tier);
    const zone = Game.S.adv?.zone;
    return zone?.id === id && step(zone) === tier ? { ok: true } : { error: '游戏没有进入这一场' };
  }

  /* ---------- 对外 ---------- */
  const STATES = { raid: raidState, raidPad: ns => raidState(ns, [], true), arceus: arceusState, titan: titanState };
  const safe = (read, ns, tired) => { try { return read(ns, tired); } catch (error) { return { why: '暂时读不到：' + (error?.message || error) }; } };
  add({
    'boss-state': ({ tired } = {}, ns) => ns ? { now: ns.Game.time(), ...Object.fromEntries(Object.entries(STATES).map(([kind, read]) => [kind, safe(read, ns, tired)])) } : null,
    'boss-go'({ kind, borrow, tired, own }, ns) {
      if (ns?.CandyRun?.run?.() || ns?.Screens?.bloc?.playing?.()) return {error:'等待日常战斗结算'};
      const stop = blocked(ns);
      return stop ? { error: stop } : kind === 'raid' ? goRaid(ns, borrow, own) : goZone(ns, kind, tired);
    },
    'boss-hit': hit,
    'boss-gems': takeGems,
    // 这周两三只里先打谁：编号按次序排，负的是不打
    'titan-order'({ order }) { try { localStorage.setItem(ORDER, JSON.stringify((order || []).filter(Number.isInteger).slice(0, 12))); } catch {} return { ok: true }; },
    // 限时 Mega 战快关了还没打完：吃一个雾莲果多留 1 小时
    'raid-berry'({ keep = 0 }, ns) {
      const stop = blocked(ns);
      if (stop) return { error: stop };
      if (ns.Game.itemCount('rowap-berry') <= keep) return { error: '雾莲果不够' };
      if (!ns.Game.useBuffBerry('rowap-berry')) return { error: '雾莲果没吃成' };
      ns.Game.save();
      try { ns.App?.refresh?.(); } catch {}
      return { ok: true, left: ns.Game.itemCount('rowap-berry') };
    },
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
