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

  /* ---------- 抛到指定那一号就离开 ---------- */
  let guard = null, last = '';
  function tick() {
    const ns = ready();
    if (!ns) return;
    const n = Number(ns.Game.S.bossN) || 0, key = hereKey(ns);
    measure(ns, key, n);
    if (guard && key === guard.key && n >= guard.until) { leave(ns); guard = { ...guard, hit: true }; }
    // 不是垫球抓自己进的，告诉内容脚本一声：可能是玩家要去打最快的那只
    if (key !== last) {
      last = key;
      if (key && guard?.key !== key) document.dispatchEvent(new CustomEvent('spider-pad-enter', { detail: JSON.stringify({ key }) }));
    }
  }
  setInterval(() => { try { tick(); } catch { /* 下一轮再看 */ } }, 150);
  // 页面一切走，游戏回来时会把落下的场次一口气补完，球就抛过头了，所以先离开
  document.addEventListener('visibilitychange', () => {
    const ns = document.hidden && guard && !guard.hit && ready();
    if (ns && hereKey(ns) === guard.key) { leave(ns); guard = { ...guard, away: true }; }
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
    if (M?.on?.() && M.unlocked?.() && !M.closed?.()) for (const id of M.bosses?.() || [M.boss?.()].filter(Boolean)) {
      const step = M.why?.(id) ? 0 : Number(M.nextStep?.(id)) || 0, zone = L.get(id), foe = Number(L.eliteFoe?.(zone)) || id;
      if (step === 7) put({ key: zoneKey(id, 7), type: 'mega', zone: id, step: 7, foe, shiny: false, p: M.odds?.(id, false) ?? cx, tries: Number(s.elite?.[id]?.mc?.tries) || 0 });
      else if (step === 6 && !s.dex?.[foe]?.shiny) put({ key: zoneKey(id, 6), type: 'mega', zone: id, step: 6, foe, shiny: true, p: M.odds?.(id, true) ?? cx });
    }
    if (Raids?.regions && Raids.unlocked?.() && Raids.ready?.()) {
      const open = Raids.regions().find(({ key }) => Raids.bossOn(key) && !Raids.done(key) && !g.isDup?.({ id: Raids.bossOn(key), shiny: true }, key));
      if (open) { const reg = open.key, foe = Raids.formOf?.(Raids.bossOn(reg), reg) || Raids.bossOn(reg), left = Math.max(0, CONFIG.RAID.PITY - Raids.pity(reg)); put({ key: 'raid:' + (s.adv.event?.raid ? s.adv.event.id : foe), type: 'raid', reg, step: 6, foe, shiny: true, p: CONFIG.RAID.CATCH, boost, sure: left || 1, end: Raids.nextDay?.() || 0 }); }
    }
    const world = WorldBoss?.state?.();
    if (world && WorldBoss.open?.() && world.phase === 'capture' && WorldBoss.catchable?.(world) && !WorldBoss.caught?.(world)) put({ key: zoneKey(ARCEUS, 0), type: 'arceus', zone: ARCEUS, step: 0, foe: ARCEUS, shiny: false, p: CONFIG.WORLDBOSS.CATCH });
    else if (world && Number(L.chromaStage?.(ARCEUS)) === 2) put({ key: zoneKey(ARCEUS, 6), type: 'arceus', zone: ARCEUS, step: 6, foe: Number(WorldBoss.shinyId?.()) || ARCEUS, shiny: true, p: cx });
    // 游走的要满地图找，只能当目标，不能拿来垫
    for (const z of L.ROAM_ZONES || []) if (L.state(z) !== 'done' && Roaming?.free?.(Number(z.id)) && throwsAt(Number(z.id))) put({ key: 'roam:' + z.id, type: 'roam', zone: Number(z.id), step: 0, foe: Number(z.id), shiny: false, p: CONFIG.ROAMING.CATCH, boost, pad: false });
    return out;
  }
  function state(_, ns) {
    if (!ns) return { error: '等待游戏载入。' };
    const { Game: g } = ns, n = Number(g.S.bossN) || 0;
    const need = Array.from({ length: AHEAD }, (_x, i) => Math.max(...[0, 1, 2, 3].map(at => g.fixedRoll('bosscatch', n + i + 1, at))) ** 4);
    const targets = targetsOf(ns).map(({ step, grow, ...row }) => ({ ...row, tier: step, step: grow || 0 }));
    return { account: [g.S.trainer.id, g.S.trainer.since].join(':'), n, need, targets, here: hereKey(ns), guard, capture: ns.Adventure.state.capture?.on !== false, shiny: ns.Adventure.state.capture?.shiny !== false, room: g.hasRoom?.() !== false, stop: blocked(ns) || '' };
  }
  add({
    'pad-state': state,
    'pad-guard'({ key = '', until = 0 }) { guard = key ? { key, until } : null; return { ok: true }; },
    'pad-here': (_, ns) => ns ? { n: Number(ns.Game.S.bossN) || 0, here: hereKey(ns), guard, busy: !!ns.Adventure.state.battle } : null,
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
