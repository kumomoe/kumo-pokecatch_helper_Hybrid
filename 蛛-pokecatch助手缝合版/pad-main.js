// 垫球抓的游戏侧：读下一颗首领球是第几号、谁能打；抛到指定那一号就马上离开；记下每只多久抛一球
(() => {
  'use strict';
  const { add, ready, blocked } = window.SpiderMainOps, ARCEUS = 493, SPEED = 'spiderPadSpeed', AHEAD = 420;
  const zoneKey = (id, step) => 'zone:' + id + ':' + step;
  const stepOf = zone => zone.chroma ? 6 : zone.mcap ? 7 : zone.elite || 0;
  // 现在正在打谁。打精英档不抛球，不算
  function hereKey(ns) {
    const adv = ns.Adventure.state || {};
    if (adv.event?.raid && !adv.event.fete) return 'raid:' + adv.event.id;
    if (adv.zone && !adv.zone.riddle) { const step = stepOf(adv.zone); return step >= 1 && step <= 5 ? '' : zoneKey(adv.zone.id, step); }
    return '';
  }
  function leave(ns) {
    const adv = ns.Adventure.state || {};
    if (adv.event) ns.Adventure.leaveEvent(); else if (adv.zone) ns.Adventure.leaveZone();
    try { ns.App?.refresh?.(); } catch {}
  }

  /* ---------- 多久抛一球 ---------- */
  let speeds = {};
  try { speeds = JSON.parse(localStorage.getItem(SPEED)) || {}; } catch { /* 从头记 */ }
  const seen = { key: '', n: 0, at: 0 };
  function measure(ns, key, n) {
    const now = Date.now();
    if (key !== seen.key || !key) { Object.assign(seen, { key, n, at: now }); return; }
    if (n === seen.n) return;
    const balls = n - seen.n, ms = now - seen.at, old = speeds[key];
    Object.assign(seen, { n, at: now });
    // 切走、休息、离线补算的不算
    if (balls !== 1 || ms < 300 || ms > 300000) return;
    speeds[key] = old ? { ms: old.ms + (ms - old.ms) * (old.n < 4 ? 1 / (old.n + 1) : .25), n: Math.min(999, old.n + 1), at: now } : { ms, n: 1, at: now };
    const kept = Object.entries(speeds).sort((x, y) => y[1].at - x[1].at).slice(0, 80);
    speeds = Object.fromEntries(kept);
    try { localStorage.setItem(SPEED, JSON.stringify(speeds)); } catch { /* 存不下就只记在这一次 */ }
  }

  /* ---------- 停在必中的前一球以后 ----------
   * 路上的定点（卡比兽、洛托姆这些）没抓过时也用同一个编号，打赢就把必中的那球用掉了。碰到时先停住，去打首领了再放开 */
  let park = 0, parked = '', eats = {}, ate = '', kept = [];
  // 加捕捉机会的果子：手上有的，加得少的在前
  const fruitsOf = ns => Object.entries(ns.CONFIG.BUFF_BERRIES || {}).filter(([, row]) => row.family === 'capture').map(([key, row]) => ({ key, mult: Number(row.mult) || 1, have: Number(ns.Game.itemCount?.(key)) || 0 })).filter(one => one.have > 0).sort((x, y) => x.mult - y.mult);
  // 吃到至少乘 mult。已经够、还有三分钟以上就不再吃
  function eat(ns, mult) {
    const { Game: g } = ns, enough = () => (g.buffMult?.('capture') || 1) >= mult - 1e-9, active = g.buff?.('capture');
    if (enough() && active && active.until - g.time() > 180000) return { ok: true };
    for (const one of fruitsOf(ns)) if (one.mult >= mult - 1e-9 && g.useBuffBerry?.(one.key) && enough()) { try { g.save(); ns.App?.refresh?.(); } catch {} return { ok: true, ate: one.key }; }
    return { ok: enough() };
  }
  function keepBall(ns, n, key) {
    const { Game: g } = ns, adv = ns.Adventure.state || {}, foe = adv.battle?.enemies?.[0], cap = adv.capture || {};
    if (!park || n >= park) { park = 0; if (parked) { parked = ''; adv.paused = false; } return; }
    if (key || adv.zone || adv.event) {
      if (parked) { parked = ''; adv.paused = false; }
      // 这一球要吃果才中：玩家进去打的时候替他吃上
      if (key && n === park - 1 && ate !== key + n) {
        ate = key + n;
        const mult = eats[targetsOf(ns).find(one => one.key === key)?.type] || 0, got = mult && eat(ns, mult);
        if (got) document.dispatchEvent(new CustomEvent('spider-pad-ate', { detail: JSON.stringify({ ok: got.ok, ate: got.ate || '', k: park }) }));
      }
      return;
    }
    // 路上会用掉这一球的有两种：游走神兽（打赢一定抛），和没抓过的定点。这一球本来就留给游走神兽的，不拦
    const roam = !!adv.battle?.roam;
    if (n !== park - 1 || !roam && adv.battle?.kind !== 'static' || !foe || parked === String(foe.uid) || roam && kept.includes('roam')) return;
    // 自己已经有一只、但同家族还有空位的，游戏照样抛球
    const wants = () => !['new', 'missing'].includes(cap.target) || foe.shiny && cap.shiny || !g.ownsHere?.(foe.id) || !!g.fitsFamily?.(foe, null);
    if (!(roam || cap.on !== false && !g.isDup?.(foe, null) && !g.overRoom?.(foe, null) && wants()) || g.hasRoom?.() === false) return;
    // 每只只停一次：玩家自己点了继续就不再拦
    parked = String(foe.uid); adv.paused = true;
    try { ns.App?.refresh?.(); } catch {}
    document.dispatchEvent(new CustomEvent('spider-pad-parked', { detail: JSON.stringify({ name: g.DEX[foe.id]?.name || '', foe: foe.id, shiny: !!foe.shiny, k: park }) }));
  }

  /* ---------- 抛到指定那一号就离开 ----------
   * 「对谁抛、到第几球走」存一份：网页中途刷新、崩溃过，垫球任务没了，人还在打或者又进去打时，照样到那一球就走。
   * left：上一次打开网页时留下来的，没有任务在看着它 */
  const GUARD = 'spiderPadGuard', KEEP = 6 * 3600000;
  const whoOf = ({ S }) => [S.trainer.id, S.trainer.since].join(':');
  let guard = null, last = '', looked = false;
  const forget = () => { try { localStorage.removeItem(GUARD); } catch { /* 没存过 */ } };
  const setGuard = (ns, value) => {
    guard = value; looked = true;
    if (!value) return forget();
    try { localStorage.setItem(GUARD, JSON.stringify({ ...value, who: ns ? whoOf(ns.Game) : '', at: Date.now() })); } catch { /* 存不下就只管这一次打开 */ }
  };
  function findGuard(ns) {
    looked = true;
    let old = null;
    try { old = JSON.parse(localStorage.getItem(GUARD)); } catch { /* 当作没有 */ }
    if (!old?.key || !(old.until > 0)) return;
    if (old.who !== whoOf(ns.Game) || !(Date.now() - old.at < KEEP) || Number(ns.Game.S.bossN) > old.until) return forget();
    guard = { key: old.key, until: old.until, ms: old.ms || 0, steps: old.steps || 0, stay: !!old.stay, at: old.at, left: true };
  }
  const isRaid = key => key.startsWith('raid:');
  // 离开了一阵，游戏回来会把落下的时间一口气补打：最多可能抛几球。
  // 补打时一步多久是游戏定好的，乘上打一球要几步就是一球的时间，再多留两成半；没算过几步的按平时的一半时间算
  // stay：就是要对它抛中的那一球，抓到了那一场自己会结束，不会抛过头
  function mayThrow(ns, { key, ms, steps, stay }) {
    const gap = (ns.Game.time?.() || Date.now()) - (Number(ns.Game.S.lastTick) || Date.now()), { ACTION_MS: act = 2800, OFFLINE_STEP_MS: off = 1120, SPEED_PACE: pace } = ns.CONFIG, speed = Number(ns.Adventure.state.speed) || 1;
    if (gap < 3000 || stay) return 0;
    return steps > 0 ? Math.ceil(gap / (steps * act / Math.max(pace?.[speed] ?? speed, act / off)) * 1.25 + 1) : Math.ceil(gap / Math.max(4000, (speeds[key]?.ms || ms || 20000) / 2));
  }
  // 开着「最小化保持在线」时，切走、最小化游戏照样在走，不会攒着回来一口气补打，所以不用退出来
  const awake = () => { try { return localStorage.getItem('spiderKeepVisible') === '1'; } catch { return false; } };
  const stays = key => isRaid(key) || awake();
  const tell = detail => document.dispatchEvent(new CustomEvent('spider-pad-kept', { detail: JSON.stringify(detail) }));
  // 留下来的那一份：到了就走；过期、换了存档就不管了。网页关了一阵的，游戏马上要把落下的场次一口气补打，会抛过头的先退出来
  function watchLeft(ns, n, key) {
    if (Date.now() - guard.at > KEEP || n > guard.until) { guard = null; return forget(); }
    if (key !== guard.key || ns.TabLock?.mine?.() === false) return;
    const gap = (ns.Game.time?.() || Date.now()) - (Number(ns.Game.S.lastTick) || Date.now()), late = !ns.CatchUp?.busy && (stays(key) ? n + mayThrow(ns, guard) >= guard.until && gap > 3000 : gap > 15000);
    if (n < guard.until && !late) return;
    leave(ns);
    tell({ name: ns.Game.DEX[Number(key.split(':')[1])]?.name || '', n, until: guard.until, late: n < guard.until });
    if (n >= guard.until) { guard = null; forget(); }
  }
  function tick() {
    const ns = ready();
    if (!ns) return;
    const n = Number(ns.Game.S.bossN) || 0, key = hereKey(ns);
    measure(ns, key, n);
    keepBall(ns, n, key);
    if (!looked) findGuard(ns);
    if (guard?.left) watchLeft(ns, n, key);
    else if (guard && !guard.hit && key === guard.key && n >= guard.until) { leave(ns); guard = { ...guard, hit: true }; forget(); }
    // 不是垫球抓自己进的，告诉内容脚本一声：可能是玩家要去打最快的那只
    if (key !== last) {
      last = key;
      if (key && guard?.key !== key) document.dispatchEvent(new CustomEvent('spider-pad-enter', { detail: JSON.stringify({ key }) }));
    }
  }
  setInterval(() => { try { tick(); } catch { /* 下一轮再看 */ } }, 150);
  // 页面一切走，游戏回来时会把落下的场次一口气补完，球会抛过头，所以先离开。
  // 团闪一离开，借来的好友就没了：切走、刷新时先留在里面，回来的那一下再看，补打会抛过头才离开（这一句排在游戏补打之前）。开着保持在线的也一样
  document.addEventListener('visibilitychange', () => {
    const ns = guard && !guard.hit && ready();
    if (!ns || hereKey(ns) !== guard.key || ns.TabLock?.mine?.() === false) return;
    if (document.hidden ? stays(guard.key) : !stays(guard.key) || (Number(ns.Game.S.bossN) || 0) + mayThrow(ns, guard) < guard.until) return;
    leave(ns);
    if (guard.left) tell({ name: ns.Game.DEX[Number(guard.key.split(':')[1])]?.name || '', n: Number(ns.Game.S.bossN) || 0, until: guard.until, hidden: true });
    else { if (!document.hidden) tell({ name: ns.Game.DEX[Number(guard.key.split(':')[1])]?.name || '', n: Number(ns.Game.S.bossN) || 0, until: guard.until, back: true }); guard = { ...guard, away: true }; }
  });

  /* ---------- 现在能打谁 ---------- */
  function targetsOf(ns) {
    const { Game: g, LegendZones: L, MegaRaid: M, Raids, Roaming, WorldBoss, CONFIG } = ns, s = g.S, out = [], pity = CONFIG.LEGEND_PITY, cx = CONFIG.ELITE?.CHROMA?.CATCH || .01;
    const boost = g.buffMult?.('capture') || 1, dexOf = id => g.DEX[id] || {}, name = id => dexOf(id).name || '#' + id, cap = ns.Adventure.state.capture || {};
    const put = row => { const seenAt = speeds[row.key], old = !seenAt && row.zone ? (L.histOf?.(row.zone, row.step) || []).map(x => x.t).filter(t => t > 0) : [];
      out.push({ ...row, name: name(row.foe), ms: seenAt?.n >= 2 ? Math.round(seenAt.ms) : 0, best: old.length ? Math.min(...old) : 0 }); };
    // 游戏的自动捕捉只抓没有的时候，已经有的这只不会抛球
    const throwsAt = id => cap.on !== false && (!['new', 'missing'].includes(cap.target) || !g.ownsHere?.(id) || !!g.fitsFamily?.({ id }, L.get(id)?.region || null));
    for (const z of L.ZONES || []) {
      const id = Number(z.id);
      if (!id || z.mega || z.wb) continue;
      const foe = Number(L.foe?.(z)) || id, stage = Number(L.chromaStage?.(id)) || 0, elite = Number(L.eliteFoe?.(z)) || foe;
      if (L.state(z) === 'open') {
        const row = dexOf(foe), rate = row.legendary || row.mythical ? CONFIG.LEGENDARY_CAPTURE_RATE / 255 : (row.captureRate || 3) * CONFIG.CAPTURE_BONUS / 255;
        if (throwsAt(foe)) put({ key: zoneKey(id, 0), type: 'legend', zone: id, step: 0, foe, shiny: false, p: rate, tries: Number(s.legTries?.[foe]) || 0, from: pity?.FROM, grow: pity?.STEP || 0, boost });
      }
      if (stage === 2 && !s.dex?.[elite]?.shiny) put({ key: zoneKey(id, 6), type: 'chroma', zone: id, step: 6, foe: elite, shiny: true, p: cx });
    }
    // 游走的那几只（三狗、拉帝兄妹这些）另有一张表。普通的要满地图找，抓异色的第 6 阶和别的神兽一样，随时能进去打
    for (const z of L.ROAM_ZONES || []) { const id = Number(z.id), elite = Number(L.eliteFoe?.(z)) || id; if (Number(L.chromaStage?.(id)) === 2 && !s.dex?.[elite]?.shiny) put({ key: zoneKey(id, 6), type: 'chroma', zone: id, step: 6, foe: elite, shiny: true, p: cx }); }
    if (M?.on?.() && M.unlocked?.() && !M.closed?.()) for (const id of M.bosses?.() || [M.boss?.()].filter(Boolean)) {
      const step = M.why?.(id) ? 0 : Number(M.nextStep?.(id)) || 0, zone = L.get(id), foe = Number(L.eliteFoe?.(zone)) || id;
      // 抛满 250 球以后每球加一点，和普通神兽一样。从最开始的机会算起，不然会加两遍
      const more = CONFIG.MEGA_RAID?.PITY, grow = shiny => ({ p: cx, tries: Number(s.elite?.[id]?.[shiny ? 'cx' : 'mc']?.tries) || 0, from: more?.FROM, grow: more?.STEP || 0 });
      if (step === 7) put({ key: zoneKey(id, 7), type: 'mega', zone: id, step: 7, foe, shiny: false, ...grow(false) });
      else if (step === 6 && !s.dex?.[foe]?.shiny) put({ key: zoneKey(id, 6), type: 'mega', zone: id, step: 6, foe, shiny: true, ...grow(true) });
    }
    if (Raids?.regions && Raids.unlocked?.() && Raids.ready?.()) {
      // own：这只异色已经有了。照样能打、照样抛球，抓到只换成经验，最适合拿来垫；还没有的排前面
      const left = Raids.regions().filter(({ key }) => Raids.bossOn(key) && !Raids.done(key)), owned = ({ key }) => !!g.isDup?.({ id: Raids.bossOn(key), shiny: true }, key), open = left.find(one => !owned(one)) || left[0];
      if (open) { const reg = open.key, foe = Raids.formOf?.(Raids.bossOn(reg), reg) || Raids.bossOn(reg), rest = Math.max(0, CONFIG.RAID.PITY - Raids.pity(reg)); put({ key: 'raid:' + (s.adv.event?.raid ? s.adv.event.id : foe), type: 'raid', reg, step: 6, foe, shiny: true, p: CONFIG.RAID.CATCH, boost, sure: rest || 1, end: Raids.nextDay?.() || 0, ...owned(open) ? { own: true } : {} }); }
    }
    const world = WorldBoss?.state?.();
    if (world && WorldBoss.open?.() && world.phase === 'capture' && WorldBoss.catchable?.(world) && !WorldBoss.caught?.(world)) put({ key: zoneKey(ARCEUS, 0), type: 'arceus', zone: ARCEUS, step: 0, foe: ARCEUS, shiny: false, p: CONFIG.WORLDBOSS.CATCH, end: world.captureEnd || 0 });
    else if (world?.phase === 'capture' && WorldBoss.open?.() && Number(L.chromaStage?.(ARCEUS)) === 2) put({ key: zoneKey(ARCEUS, 6), type: 'arceus', zone: ARCEUS, step: 6, foe: Number(WorldBoss.shinyId?.()) || ARCEUS, shiny: true, p: cx, end: world.captureEnd || 0 });
    // 游走的要满地图找，只能当目标，不能拿来垫
    for (const z of L.ROAM_ZONES || []) if (L.state(z) !== 'done' && Roaming?.free?.(Number(z.id)) && throwsAt(Number(z.id))) put({ key: 'roam:' + z.id, type: 'roam', zone: Number(z.id), step: 0, foe: Number(z.id), shiny: false, p: CONFIG.ROAMING.CATCH, boost, pad: false });
    return out;
  }
  // 现在没有团闪、阿尔宙斯可以拿来垫，是因为什么
  const when = at => new Date(at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  function leadWhy(ns) {
    const { Raids, WorldBoss } = ns, world = WorldBoss?.state?.(), list = Raids?.ready?.() ? Raids.regions() : [];
    return {
      raid: !Raids?.regions || !Raids.unlocked?.() ? '还没解锁' : !Raids.ready?.() ? '今天的首领还没读到' : list.some(({ key }) => Raids.bossOn(key) && Raids.done(key)) ? '今天的已经抓到了' : '今天没有能打的',
      arceus: !world ? '现在没有' : !WorldBoss.open?.() ? '先赢下神奥联盟' : world.phase === 'capture' ? '这一期的已经抓到了' : world.phase === 'shield' ? '还在打护盾，破了才能抓' : world.next ? when(world.next) + ' 开放' : '还没公布时间',
    };
  }
  // 锁着的那只是不是真没了：抓到了，或者换天、换周了。只是没到开放的时段不算
  function pickGone(ns, key, targets) {
    if (!key || targets.some(one => one.key === key)) return false;
    const { Game: g, LegendZones: L, MegaRaid: M, Raids, WorldBoss } = ns, [kind, id, step] = key.split(':'), zone = Number(id);
    if (kind === 'raid') return !!Raids?.ready?.();
    if (zone === ARCEUS) { const world = WorldBoss?.state?.(); return !!world && (step === '6' ? !!g.S.dex?.[Number(WorldBoss.shinyId?.()) || ARCEUS]?.shiny : world.phase !== 'capture' || !!WorldBoss.caught?.(world)); }
    const z = L.get(zone);
    if (!z) return true;
    if (z.mega) return !!M?.unlocked?.() && !M.closed?.() && !(M.bosses?.() || [M.boss?.()]).includes(zone) || Number(M?.nextStep?.(zone)) !== Number(step) && !M?.why?.(zone);
    return step === '6' ? !!g.S.dex?.[Number(L.eliteFoe?.(z)) || Number(L.foe?.(z)) || zone]?.shiny : L.state(z) === 'done';
  }
  function state(_, ns) {
    if (!ns) return { error: '等待游戏载入。' };
    const { Game: g } = ns, n = Number(g.S.bossN) || 0;
    const need = Array.from({ length: AHEAD }, (_x, i) => Math.max(...[0, 1, 2, 3].map(at => g.fixedRoll('bosscatch', n + i + 1, at))) ** 4);
    const targets = targetsOf(ns).map(({ step, grow, ...row }) => ({ ...row, tier: step, step: grow || 0 }));
    return { account: [g.S.trainer.id, g.S.trainer.since].join(':'), n, need, targets, here: hereKey(ns), guard, capture: ns.Adventure.state.capture?.on !== false, shiny: ns.Adventure.state.capture?.shiny !== false, room: g.hasRoom?.() !== false, stop: blocked(ns) || '' };
  }
  /* ---------- 「垫球」页要的：后面 2000 球里抽得低的 ---------- */
  const SPAN = 2000, LOW = .12;
  let rolled = { who: '', lows: new Map(), to: 0 };
  function lowsOf(g, n) {
    const who = [g.S.trainer.id, g.S.trainer.since].join(':');
    if (rolled.who !== who || rolled.to < n) rolled = { who, lows: new Map(), to: n };
    for (let k = rolled.to + 1; k <= n + SPAN; k++) { const low = Math.max(g.fixedRoll('bosscatch', k, 0), g.fixedRoll('bosscatch', k, 1), g.fixedRoll('bosscatch', k, 2), g.fixedRoll('bosscatch', k, 3)) ** 4; if (low < LOW) rolled.lows.set(k, low); rolled.to = k; }
    for (const k of rolled.lows.keys()) if (k <= n) rolled.lows.delete(k);
    return [...rolled.lows];
  }
  function soloState({ pick = '' }, ns) {
    if (!ns) return { error: '等待游戏载入。' };
    const { Game: g, CONFIG: C } = ns, n = Number(g.S.bossN) || 0, boost = g.buffMult?.('capture') || 1, one = C.ELITE?.CHROMA?.CATCH || .01;
    const kinds = { raid: { p: C.RAID.CATCH, boost }, mega: { p: one }, arceus: { p: C.WORLDBOSS.CATCH }, chroma: { p: one }, legend: { p: C.LEGENDARY_CAPTURE_RATE / 255, boost }, roam: { p: C.ROAMING.CATCH, boost } };
    const targets = targetsOf(ns).map(({ step, grow, ...row }) => ({ ...row, tier: step, step: grow || 0 }));
    return { account: [g.S.trainer.id, g.S.trainer.since].join(':'), n, lows: lowsOf(g, n), kinds, boost, fruits: fruitsOf(ns), why: leadWhy(ns), gone: pickGone(ns, pick, targets), now: g.time?.() || Date.now(), targets, here: hereKey(ns), guard, capture: ns.Adventure.state.capture?.on !== false, room: g.hasRoom?.() !== false, stop: blocked(ns) || '' };
  }
  add({
    'pad-state': state,
    'pad-solo': soloState,
    'pad-guard'({ key = '', until = 0, ms = 0, steps = 0, stay = false }, ns) { setGuard(ns, key ? { key, until, ms, steps, stay } : null); return { ok: true }; },
    'pad-here': (_, ns) => ns ? { n: Number(ns.Game.S.bossN) || 0, here: hereKey(ns), guard, hidden: document.hidden && !awake(), busy: !!ns.Adventure.state.battle, friends: (ns.Game.S.raids?.allies || []).filter(mon => String(mon?.uid).startsWith('rl-f-')).length } : null,
    'pad-park'({ k = 0, eats: need = {}, types = [] }) { park = k; eats = need; kept = types; ate = ''; return { ok: true }; },
    'pad-eat': ({ mult = 1 }, ns) => ns ? eat(ns, mult) : { ok: false },
    'pad-leave'(_, ns) { if (ns && hereKey(ns)) leave(ns); return { ok: true }; },
    // 弹窗问玩家的时候先停住，免得还没点就抓到了
    'pad-hold'({ on, out }, ns) {
      if (!ns) return { ok: false };
      const adv = ns.Adventure.state;
      adv.paused = !!on;
      if (out && hereKey(ns)) leave(ns);
      try { ns.Game.save(); ns.App?.refresh?.(); } catch {}
      return { ok: true };
    },
  });
})();
