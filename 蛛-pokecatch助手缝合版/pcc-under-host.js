(() => {
  'use strict';
  const root = window;
  const doc = document;
  const PCC = root.PCC = root.PCC || {};
  const { arr } = PCC.util;
  const engine = PCC.engine, store = PCC.store, ui = PCC.ui;

  let gameOrigin = 'https://pokecatch-online.app';
  const spriteBase = () => gameOrigin.replace(/\/+$/, '') + '/assets/pokemon/';
  ui.sprite = (id, shiny) => spriteBase() + (shiny ? 'shiny/' : '') + encodeURIComponent(String(id)) + '.png';
  ui.itemSprite = (key) => gameOrigin.replace(/\/+$/, '') + '/assets/items/' + encodeURIComponent(key) + '.png';

  PCC.caps = { auto: false, geode: true, underFolds: true };
  PCC.AUTHOR = 'Chtholly';

  const memo = { serial: -1, map: new Map() };
  const app = PCC.app = {
    save: null,
    screen: 'under',
    bundle: '',
    version: '1.38.4.41',
    dataState: 'ok',
    dataNote: '',
    check: null,
    autoStatus: '',
    berryStatus: '',
    history: [],
    memo(key, fn) {
      if (memo.serial !== PCC.save.serial) { memo.serial = PCC.save.serial; memo.map.clear(); }
      if (!memo.map.has(key)) memo.map.set(key, fn());
      return memo.map.get(key);
    },
    simFrom: () => 1,
  };

  let renderQueued = false;
  const redraw = () => {
    if (renderQueued) return;
    renderQueued = true;
    root.setTimeout(() => { renderQueued = false; ui.render(true); }, 120);
  };

  function updateHistory(s, now) {
    if (!s || !PCC.underground?.analyze) return;
    const u = PCC.underground.analyze(s, now);
    if (!u.ready) return;
    let changed = false;
    u.runs.forEach((run) => {
      if (!run.ready) return;
      const rec = {
        id: run.id, theme: run.theme, from: run.from,
        floors: run.recalled ? run.current : run.finalFloor,
        lost: run.lost, start: run.start, end: run.end, recalled: run.recalled,
        team: run.team.map((m) => ({ id: m.id, level: m.level, rank: m.rank, shiny: m.shiny })),
      };
      const slot = arr(s.under?.slots).find((v) => PCC.underground.slotId(v) === run.id);
      const loot = run.recalled ? run.lootNow : run.lootFinal;
      if (slot && loot) {
        rec.geodes = loot.geodes.slice();
        rec.high81 = arr(slot.res?.loot).slice(0, rec.floors).flatMap((xs, j) =>
          arr(xs).filter((e) => e?.k === 'geode' && (e.t === 3 || e.t === 4)).map((e) => ({ t: e.t, floor: j + 1 }))
        );
      }
      const i = app.history.findIndex((x) => x.id === rec.id);
      if (i < 0) { app.history.push(rec); changed = true; }
      else if (app.history[i].floors !== rec.floors || app.history[i].recalled !== rec.recalled || (!app.history[i].geodes && rec.geodes)) {
        app.history[i] = rec; changed = true;
      }
    });
    if (changed) {
      app.history.sort((x, y) => y.start - x.start);
      app.history = app.history.slice(0, 60);
      store.set('history', app.history);
    }
  }

  async function syncData() {
    if (app.dataState === 'syncing') return;
    app.dataState = 'syncing';
    app.dataNote = '正在按游戏当前版本同步规则数据…';
    redraw();
    try {
      await engine.ensure();
      const data = await engine.call('data');
      if (!data.seedsOk) throw new Error('游戏的固定随机算法变了，需要更新');
      if (!PCC.setData(data)) throw new Error('取回的数据不完整');
      store.set('data', data);
      app.dataState = 'ok';
      app.dataNote = '已按游戏当前版本（' + data.build.bundle + '）同步规则数据。';
    } catch (e) {
      app.dataState = 'failed';
      app.dataNote = '同步失败：' + String(e.message || e);
    }
    ui.render(true);
  }

  function checkBundle() {
    const bundle = engine.bundleName();
    if (!bundle) return false;
    app.bundle = bundle;
    if (PCC.data.build.bundle === bundle) { app.dataState = 'ok'; return true; }
    const cached = store.get('data');
    if (cached && cached.v === PCC.data.v && cached.build && cached.build.bundle === bundle && PCC.setData(cached)) {
      app.dataState = 'ok';
      return true;
    }
    if (engine.supported) void syncData();
    return true;
  }

  let predSearchGen = 0;

  function trainerReservationKey() {
    const trainer = app.save?.trainer;
    return trainer?.id != null && trainer.since != null ? JSON.stringify([trainer.id, trainer.since]) : '';
  }

  function reservations() {
    const trainer = trainerReservationKey();
    if (!trainer) return [];
    const next = PCC.underground.nextRunIndex(app.save);
    const entries = new Map();
    for (const entry of arr(store.settings.underReservations)) {
      if (entry?.trainer !== trainer || !entry.theme || (entry.runN != null && entry.runN < next)) continue;
      const {runN, ...plan} = entry;
      entries.set(plan.theme, plan);
    }
    return [...entries.values()];
  }

  function saveReservation(theme, value) {
    const trainer = trainerReservationKey();
    if (!trainer) return;
    const entries = arr(store.settings.underReservations).filter(entry => entry?.trainer !== trainer);
    entries.push(...reservations().filter(entry => entry.theme !== theme));
    if (value) entries.push({ ...value, trainer, theme });
    store.put('underReservations', entries);
    store.flush();
    if (app.predSearch) {
      if (app.predSearch.running) {
        predSearchGen++;
        void engine.call('cancel', { tag: 'pred-exact' }).catch(() => {});
      }
      app.predSearch = null;
    }
    app.reservationMessage = '';
    ui.render(true);
  }

  function reservationStatus(message) {
    app.reservationMessage = message;
    ui.render(true);
  }

  app.underReservations = reservations;
  app.canReserveUnder = () => !!trainerReservationKey();
  app.isReserveSearchForTrainer = job => !!job && job.trainer === trainerReservationKey();

  function applyUnderTeam(runN, theme, start, uids, reserved = false) {
    if (app.underApplying) return;
    if (!app.save || runN !== PCC.underground.nextRunIndex(app.save)) {
      return reservationStatus('这支队伍对应 #' + runN + '，请等到该趟成为下一趟再应用。');
    }
    const active = reservations();
    const blocked = reserved ? active.filter(entry => entry.theme !== theme) : active;
    if (blocked.some(entry => entry.theme === theme || entry.uids?.some(uid => uids.includes(uid)))) {
      return reservationStatus('这个主题或队员已预留，请换一套方案或解除预留。');
    }
    const matrix = PCC.underground.nextMatrix(app.save, PCC.now(), { offset: 0, to: start });
    const bay = matrix.bayThemes?.find(item => item.theme.key === theme)?.bay;
    if (!Number.isInteger(bay)) return reservationStatus('预留主题当前没有空闲栏位。');
    if (uids.length !== 3) return;
    app.underApplying = reserved ? 'reservation' : 'search';
    app.reservationMessage = '';
    if (app.predSearch) app.predSearch.applying = !reserved;
    ui.render(true);
    window.parent.postMessage({ type: 'pcc-host:apply', bay, start, uids, runN, theme }, '*');
  }
  async function searchReserveThemes() {
    const s = app.save;
    const trainer = trainerReservationKey();
    if (!trainer || !engine.supported || app.reserveSearch?.running || app.predSearch?.running) return;
    const starts = PCC.underground.analyze(s, PCC.now()).quota?.starts;
    if (!starts?.length) return reservationStatus('暂未读到已解锁的起始层。');
    const from = Math.max(...starts);
    const themes = PCC.data.under.themes.slice();
    const budget = Math.max(12, Math.min(36, store.settings.simRuns || 20));
    const job = app.reserveSearch = { trainer, from, running: true, done: 0,
      total: themes.length, results: [], cancelled: false };
    app.reservationMessage = '';
    redraw();
    try {
      await engine.ensure();
      await engine.sync();
      for (const theme of themes) {
        if (job.cancelled || trainerReservationKey() !== trainer) break;
        job.themeName = theme.name;
        redraw();
        try {
          const exclude = reservations().filter(entry => entry.theme !== theme.key).flatMap(entry => entry.uids || []);
          const result = await engine.call('underExactSearch', {
            theme: theme.key, from, exclude, budget, topTeams: 2, goal: 'supreme', referenceRoutes: true,
            pool: PCC.preselect?.underPool(theme.key, s) || [], tag: 'under-reserve'
          });
          if (job.cancelled || result.cancelled || trainerReservationKey() !== trainer) break;
          job.results.push({ key: theme.key, name: theme.name, teams: arr(result.ranked), error: result.why || '' });
        } catch (error) {
          if (job.cancelled) break;
          job.results.push({ key: theme.key, name: theme.name, teams: [], error: error.message || String(error) });
        }
        job.done++;
        redraw();
      }
    } catch (error) {
      if (!job.cancelled) job.error = error.message || String(error);
    } finally {
      job.running = false;
      redraw();
    }
  }

  async function predExactSearch(themeKey, from, runN, goal, supFloor) {
    const s = app.save;
    if (!s || !engine.supported) return;
    if (app.reserveSearch?.running) return reservationStatus('请先等待六主题搜队完成，或停止搜队。');
    const active = reservations();
    if (active.some(entry => entry.theme === themeKey)) return reservationStatus('该主题已经预留。');
    const exclude = active.flatMap(entry => entry.uids || []);
    const g = goal === 'reward' ? 'reward' : 'floors';
    const f0 = Math.max(1, Math.floor(+from || 1));
    const n = Number.isInteger(+runN) && +runN >= 0 ? Math.floor(+runN) : PCC.underground.nextRunIndex(s);
    const customTargetFloor = store.settings.underPredCustomOn ? Math.max(0, Math.floor(+store.settings.underPredCustomTarget || 0)) : 0;
    const supremeOnly = !store.settings.underPredCustomOn && store.settings.underPredSupremeOnly !== false && Math.floor(+supFloor || 0) > 0;
    const supremeTargetFloor = supremeOnly ? Math.floor(+supFloor || 0) : 0;
    const budget = Math.max(12, Math.min(36, store.settings.simRuns || 20));
    const gen = ++predSearchGen;
    const st = app.predSearch = { running: true, theme: themeKey, from: f0, runN: n, goal: g, supremeOnly, supremeTargetFloor, customTargetFloor, used: 0, budget, out: null, error: '' };
    redraw();
    try {
      await Promise.resolve(engine.call('cancel', { tag: 'pred-exact' })).catch(() => {});
      await engine.ensure();
      await engine.sync();
      if (gen !== predSearchGen) return;
      const pending = PCC.underground.pendingCounters(s, PCC.now());
      const ownedShinyIds = Array.from(new Set(PCC.world(s).ownedMons().filter((m) => m.shiny).map((m) => m.id)));
      const pool = PCC.preselect ? PCC.preselect.underPool(themeKey, s) : [];
      const out = await engine.call('underExactSearch', {
        theme: themeKey, from: f0, starts: [f0], runN: n, exclude, pool, budget, goal: g,
        supremeOnly, supremeTargetFloor, customTargetFloor,
        fossilBase: pending.fossilBaseAfter, ownedShinyIds, tag: 'pred-exact',
        reviewCount: 0, poolCount: PCC.floorReview.workers(),
      }, (p) => {
        if (gen === predSearchGen && p?.review) { st.review = p.review; st.reviewTotal = p.reviewTotal; redraw(); }
        if (gen === predSearchGen && p && p.used != null) { st.used = p.used; redraw(); }
      });
      if (gen !== predSearchGen) return;
      st.out = out;
      st.used = out.used || st.used;
      if (out.cancelled) st.error = '已取消精确搜队';
      else if (out.why && !out.best) st.error = out.why;
    } catch (err) {
      if (gen !== predSearchGen) return;
      st.error = err.message || String(err);
    } finally {
      if (gen === predSearchGen) { st.running = false; redraw(); }
    }
  }

  Object.assign(ui.actions, {
    'under-fold': ({key}) => {
      const name = { dispatch: 'underDispatchOpen', team: 'underTeamOpen', reserve: 'underReserveOpen' }[key];
      if (!name) return;
      store.put(name, !store.settings[name]);
      store.flush();
      ui.render(true);
      ui.shadow.querySelector('.under-fold-title[data-key="' + key + '"]')?.focus({ preventScroll: true });
    },
    'under-tab': () => {
      store.put('underTab', 'pred');
      ui.setTab('under', true);
      updateBackBar();
    },
    'under-reset-tab': () => {
      store.put('underTab', 'pred');
      ui.setTab('under', true);
      updateBackBar();
    },
    'under-pred-search': (d) => predExactSearch(d.theme, +d.from, +d.runn, d.goal, +d.supfloor || 0),
    'under-pred-supreme-only': () => {
      const curOn = store.settings.underPredSupremeOnly !== false && !store.settings.underPredCustomOn;
      store.putMany({ underPredSupremeOnly: !curOn, underPredCustomOn: false });
      ui.render(true);
    },
    'under-pred-custom-toggle': () => {
      const next = !store.settings.underPredCustomOn;
      store.putMany({ underPredCustomOn: next });
      ui.render(true);
    },
    'under-pred-apply': (d) => applyUnderTeam(+d.runn, d.theme, +d.from, String(d.uids || '').split(',').filter(Boolean)),
    'under-return-time': () => {
      store.set('spiderMineReturnEta', store.get('spiderMineReturnEta', false) !== true);
      ui.render(true);
    },
    'under-reserve-search': () => searchReserveThemes(),
    'under-reserve-stop': () => {
      const job = app.reserveSearch;
      if (!job?.running) return;
      job.cancelled = true;
      void Promise.resolve(engine.call('cancel', { tag: 'under-reserve' })).catch(() => {});
      redraw();
    },
    'under-reserve-pick': d => {
      const job = app.reserveSearch;
      if (!app.isReserveSearchForTrainer(job)) return;
      const team = job.results.find(theme => theme.key === d.theme)?.teams[+d.index];
      if (!team || team.team?.length !== 3) return;
      const conflict = reservations().find(entry => entry.theme !== d.theme &&
        entry.uids?.some(uid => team.team.includes(uid)));
      if (conflict) return reservationStatus('这支队伍含有其他主题已预留的队员，请换一组。');
      saveReservation(d.theme, { from: team.from, uids: team.team.slice(),
        floors: team.floors, supreme: team.superGeodes });
    },
    'under-reserve-release': d => saveReservation(d.theme, null),
    'under-reserve-apply': d => {
      const entry = reservations().find(item => item.theme === d.theme);
      if (entry?.uids?.length === 3) {
        applyUnderTeam(PCC.underground.nextRunIndex(app.save), entry.theme, entry.from, entry.uids, true);
      }
    },
    'under-pred-search-cancel': () => {
      predSearchGen++;
      Promise.resolve(engine.call('cancel', { tag: 'pred-exact' })).catch(() => {});
      if (app.predSearch) { app.predSearch.running = false; app.predSearch.error = '已取消精确搜队'; }
      ui.render(true);
    },
    'under-pred-pick': (d) => { store.putMany({ underPredTheme: d.theme || '', underPredFrom: +d.from || 0 }); ui.render(true); },
    'under-pred-offset': (d) => { store.put('underPredOffset', Math.max(0, Math.min(11, +d.offset || 0))); ui.render(true); },
    'under-pred-count': (d) => {
      const n = [3, 5, 10].includes(+d.n) ? +d.n : 5;
      const curOff = Math.floor(+store.settings.underPredOffset || 0);
      store.putMany({ underPredCount: n, underPredOffset: Math.min(curOff, n - 1) });
      ui.render(true);
    },
    'under-pred-to': (d) => { store.put('underPredTo', Math.max(1, +d.to || 0)); ui.render(true); },
    'under-pred-from': (d) => { store.put('underPredFrom', +d.from || 0); ui.render(true); },
    'under-pred-theme': (d) => { store.put('underPredTheme', d.theme || ''); ui.render(true); },
    'under-pred-all': () => { store.put('underPredAll', !store.settings.underPredAll); ui.render(true); },
    'under-pred-low': () => { store.put('underPredLowValue', !store.settings.underPredLowValue); ui.render(true); },
    'under-pred-tab': (d) => { store.put('underPredTab', d.tab || 'drops'); ui.render(true); },
    'under-pred-hi': () => { store.put('underPredOnlyHi', !store.settings.underPredOnlyHi); ui.render(true); },
    'preset-open': (d) => { PCC.presets.edit = { kind: d.kind, key: d.key, slot: d.kind === 'under' ? (+d.slot || 0) : 0, back: 'under' }; ui.setTab('preset'); updateBackBar(); },
    'preset-slot': (d) => { const e = PCC.presets.edit; if (e && e.kind === 'under') { e.slot = +d.slot || 0; ui.render(true); } },
    'preset-toggle': (d) => { PCC.presets.toggle(d.uid); ui.render(true); },
    'preset-clear': () => { const e = PCC.presets.edit; if (e) PCC.presets.set(e.kind, e.key, [], e.slot || 0); },
    goto: (d) => {
      const target = d.tab || 'under';
      if (target === 'under') store.put('underTab', 'pred');
      ui.setTab(target, true);
      updateBackBar();
    },
    'data-sync': () => { void syncData(); },
    'host-back': () => {
      store.put('underTab', 'pred');
      ui.setTab('under', true);
      updateBackBar();
    },
  });

  function updateRefScript(id, url) {
    let el = doc.getElementById(id);
    if (!url) { if (el) el.remove(); return; }
    if (!el) {
      el = doc.createElement('script');
      el.type = 'text/plain';
      el.id = id;
      doc.head.appendChild(el);
    }
    if (el.src !== url) el.src = url;
  }

  let backBar = null;
  function updateBackBar() {
    if (!backBar) return;
    backBar.hidden = ui.tab === 'under';
  }

  function applyEmbeddedChrome() {
    if (!ui.shadow) return;
    const style = doc.createElement('style');
    style.textContent = `
      .root {
        position: fixed !important; inset: 0 !important; width: 100% !important; height: 100% !important;
        --bg: transparent !important;
        --bg2: rgba(255, 255, 255, 0.56) !important;
        --card: rgba(255, 255, 255, 0.68) !important;
        --card2: rgba(255, 255, 255, 0.72) !important;
        --surface: rgba(255, 255, 255, 0.72) !important;
        --line: rgba(0, 0, 0, 0.09) !important;
        --border: rgba(0, 0, 0, 0.09) !important;
        --fg: #1f2937 !important;
        --text: #1f2937 !important;
        --dim: #55606e !important;
        --muted: #55606e !important;
        --accent: #1d6947 !important;
        --ok: #1d6947 !important;
        --gold: #b45309 !important;
        --accent-bg: rgba(29, 105, 71, 0.12) !important;
        --accent-soft: rgba(29, 105, 71, 0.12) !important;
      }
      .launcher, .restore, .panel > .head, .screen > .base { display: none !important; }
      .panel::before, .panel::after, .screen::before, .screen::after, .display::before, .display::after {
        display: none !important;
        content: none !important;
      }
      .panel {
        position: fixed !important; inset: 0 !important; width: 100% !important; height: 100% !important;
        max-width: none !important; max-height: none !important; border-radius: 0 !important;
        box-shadow: none !important; padding: 0 !important; background: transparent !important;
        display: flex !important; flex-direction: column !important; opacity: 1 !important;
        transform: none !important; pointer-events: auto !important; border: none !important;
      }
      .screen {
        flex: 1 1 auto !important; min-height: 0 !important; height: 100% !important;
        padding: 0 !important; border-radius: 0 !important; background: transparent !important;
        box-shadow: none !important; display: flex !important; flex-direction: column !important;
      }
      .display {
        flex: 1 1 auto !important; min-height: 0 !important; height: 100% !important;
        border-radius: 0 !important; background: transparent !important;
        display: flex !important; flex-direction: column !important;
      }
      .body {
        flex: 1 1 auto !important; min-height: 0 !important; overflow-y: auto !important;
        background: transparent !important; padding: 2px 2px 10px !important;
      }
      /* 隐藏原「探险 / 本地预测 / 晶洞」内层切换条，只保留本地预测 */
      .body > .seg { display: none !important; }
      /* 精简本地预测冗余提示、快捷层数按钮及卡片底部碎片/最后大奖行 */
      .body > .card > .note:first-child { display: none !important; }
      .up-bar .up-presets { display: none !important; }
      .up-sc .up-sc-f { display: none !important; }
      .root.outer-scroll, .root.outer-scroll .panel {
        position: relative !important; inset: auto !important; height: auto !important;
      }
      .root.outer-scroll :is(.panel,.screen,.display,.body) {
        height: auto !important; min-height: 0 !important; flex: none !important;
      }
      .root.outer-scroll .body { overflow: visible !important; padding: 0 0 3px !important; }
      .root {
        --mine-rim: #f3f3f3a3; --mine-well: #78787813; --mine-ink: #202020; --mine-muted: #454545;
        font: 13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei UI",sans-serif;
      }
      .under-fold {
        margin: 7px 0; padding: 7px 8px; border: 1px solid var(--mine-rim); border-radius: 11px;
        overflow: hidden; background: var(--mine-well);
      }
      .under-fold-content { padding: 6px 0 0; }
      .under-fold-content > .card { margin: 0 !important; padding: 0 !important;
        background: transparent !important; border: 0 !important; border-radius: 0 !important; }

      .under-reserve-row { padding: 8px 0; border-top: 1px solid #242d391e; }
      .under-reserve-row small { display: block; margin: 4px 0; }
      .under-reserve-theme { margin-top: 9px; border-top: 1px solid #35445a24; padding-top: 8px; }
      .under-reserve-grid { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(180px,100%),1fr)); gap: 6px; margin-top: 6px; }
      .under-reserve-pick { display: grid; align-content: start; gap: 3px; text-align: left; white-space: normal; }
      .under-reserve-pick[aria-pressed=true], .under-reserve-row.is-picked {
        border: 1px solid #4b8e72 !important; color: #134e37 !important;
        background: linear-gradient(145deg,#e4f3e9,#cee7d9) !important;
        box-shadow: inset 3px 0 #31815d !important;
      }
      .under-reserve-row.is-picked { border-radius: 8px; padding: 8px 10px; margin-top: 7px; }
      .under-reserve-badge { display: inline-block; padding: 2px 6px; margin-inline: 5px;
        border-radius: 8px; background: #1e6c4c; color: #fff; font-size: 10.5px; }
      .under-reserve-pick small { font-weight: 500; }
      .under-fold [hidden] { display: none !important; }
      .under-fold .card > .note:first-child { display: none !important; }
      .under-fold-title {
        display: flex; align-items: center; gap: 6px; width: 100%; min-height: 0 !important;
        padding: 0; border: 0 !important; border-radius: 0; background: transparent !important;
        box-shadow: none !important; color: var(--mine-ink);
        font-family: inherit; font-size: 13.5px; font-weight: 700; line-height: 1.5;
        text-align: left; cursor: pointer;
      }
      .under-fold-title span { display: none; }
      .under-fold-title::before { content: '▸'; color: var(--mine-muted); margin-right: 4px; }
      .under-fold-title[aria-expanded="true"]::before { transform: rotate(90deg); }
      .under-fold-title:focus-visible { outline-offset: 2px; }
      .up-top-meta {
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        flex-wrap: wrap !important;
        gap: 4px 8px !important;
        margin: 0 0 6px !important;
        padding: 5px 8px !important;
        border: 1px solid #00000014 !important;
        border-radius: 8px !important;
        background: #ffffffa6 !important;
        color: #334155 !important;
      }
      .under-dispatch-status { font-size: 11.5px; }
      .under-dispatch-tools {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        margin-inline-start: auto;
        white-space: nowrap;
      }
      .up-rcnt {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        margin-left: auto;
        font-size: 11px;
        font-weight: 700;
        color: #475569;
        white-space: nowrap;
      }
      .up-rcnt-btn {
        min-width: 24px;
        padding: 1px 6px !important;
        border-radius: 999px !important;
        border: 1px solid rgba(0, 0, 0, 0.14) !important;
        background: rgba(255, 255, 255, 0.85) !important;
        color: #334155 !important;
        font-size: 11px !important;
        font-weight: 700 !important;
        line-height: 1.35 !important;
        cursor: pointer !important;
      }
      .up-rcnt-btn.on {
        background: #1d6947 !important;
        border-color: #18583b !important;
        color: #fff !important;
      }
      .card {
        background: rgba(255, 255, 255, 0.52) !important;
        border: 1px solid rgba(0, 0, 0, 0.08) !important;
        border-radius: 10px !important;
        box-shadow: none !important;
        padding: 8px !important;
      }
      .note, .guide-tip {
        background: rgba(255, 255, 255, 0.66) !important;
        border: 1px solid rgba(0, 0, 0, 0.08) !important;
        border-radius: 8px !important;
        color: #334155 !important;
        font-size: 11.5px !important;
        padding: 6px 9px !important;
        box-shadow: none !important;
      }
      /* 第几趟改为旧版同款横条列表（一行一趟） */
      .up-radar {
        display: flex !important;
        flex-direction: column !important;
        gap: 3px !important;
        margin: 6px 0 8px !important;
      }
      .up-rt {
        display: flex !important;
        flex-direction: row !important;
        align-items: center !important;
        justify-content: space-between !important;
        gap: 8px !important;
        padding: 4px 9px !important;
        border-radius: 6px !important;
        border: 1px solid rgba(0, 0, 0, 0.07) !important;
        background: rgba(255, 255, 255, 0.64) !important;
        box-shadow: none !important;
        width: 100% !important;
        box-sizing: border-box !important;
      }
      .up-rt.has-sup {
        background: linear-gradient(90deg, rgba(254, 243, 199, 0.62), rgba(253, 230, 138, 0.25)) !important;
        border-color: rgba(245, 158, 11, 0.4) !important;
      }
      .up-rt .rb.up-rb-tags {
        display: inline-flex !important;
        align-items: center !important;
        gap: 6px !important;
      }
      .up-rt:hover {
        background: rgba(255, 255, 255, 0.88) !important;
        border-color: rgba(29, 105, 71, 0.45) !important;
      }
      .up-rt.on {
        border-color: #1d6947 !important;
        background: rgba(29, 105, 71, 0.13) !important;
        box-shadow: inset 3px 0 0 #1d6947 !important;
      }
      .up-rt .rt-h {
        display: inline-flex !important;
        align-items: baseline !important;
        justify-content: flex-start !important;
        gap: 6px !important;
      }
      .up-rt b { font-size: 11.5px !important; color: #1f2937 !important; }
      .up-rt .rn { font-size: 10.5px !important; color: #64748b !important; }
      .up-rt .rb {
        margin-left: auto !important;
        background: transparent !important;
        padding: 0 !important;
        border-radius: 0 !important;
        font-size: 11.5px !important;
        font-weight: 700 !important;
      }
      .up-rt .rb.hot {
        background: linear-gradient(90deg, #ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6) !important;
        -webkit-background-clip: text !important;
        background-clip: text !important;
        color: transparent !important;
      }
      .up-rt .rb.gold { color: #b45309 !important; }
      .up-rt .rb.ok { color: #1d6947 !important; }
      /* 起步层卡片：干净毛玻璃 + 去花哨色块，保留清晰文字色 */
      .up-sgrid {
        display: grid !important;
        grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
        gap: 5px !important;
        margin: 6px 0 8px !important;
      }
      .up-sc {
        padding: 6px 8px !important;
        border-radius: 8px !important;
        border: 1px solid rgba(0, 0, 0, 0.09) !important;
        background: rgba(255, 255, 255, 0.72) !important;
        box-shadow: none !important;
        gap: 3px !important;
      }
      .up-sc.best {
        background: rgba(254, 249, 231, 0.72) !important;
        border-color: rgba(217, 119, 6, 0.35) !important;
      }
      .up-sc.on {
        border-color: #1d6947 !important;
        background: rgba(29, 105, 71, 0.11) !important;
        box-shadow: 0 0 0 1px rgba(29, 105, 71, 0.25) !important;
      }
      .up-sc-h b { font-size: 12px !important; color: #1f2937 !important; }
      .up-sc-b, .up-geodes { gap: 6px !important; }
      .up-g {
        background: transparent !important;
        box-shadow: none !important;
        padding: 0 !important;
        border-radius: 0 !important;
        font-size: 11px !important;
        font-weight: 700 !important;
      }
      .up-g4 {
        background: linear-gradient(90deg, #ef4444, #f59e0b, #10b981, #3b82f6, #8b5cf6) !important;
        -webkit-background-clip: text !important;
        background-clip: text !important;
        color: transparent !important;
      }
      .up-g3 { color: #b45309 !important; }
      .up-g2 { color: #7c3aed !important; }
      .up-g1 { color: #2563eb !important; }
      .up-g0 { color: #64748b !important; font-weight: 600 !important; }
      .up-g-candy { color: #0d9488 !important; }
      .tag, .chip, .pill {
        background: rgba(0, 0, 0, 0.06) !important;
        color: #334155 !important;
        border: none !important;
        box-shadow: none !important;
      }
      .up-pre, .up-th, .btn {
        background: rgba(255, 255, 255, 0.82) !important;
        border: 1px solid rgba(0, 0, 0, 0.13) !important;
        color: #1f2937 !important;
      }
      .btn.main, .seg button.on, .up-pre.on, .up-th.on {
        background: #1d6947 !important;
        border-color: #18583b !important;
        color: #fff !important;
      }
      .up-auto-btn {
        display: inline-flex !important;
        align-items: center !important;
        gap: 5px !important;
        padding: 3px 8px !important;
        border-radius: 999px !important;
        border: 1px solid rgba(0, 0, 0, 0.14) !important;
        background: rgba(255, 255, 255, 0.85) !important;
        color: #334155 !important;
        font-size: 11.5px !important;
        font-weight: 700 !important;
        cursor: pointer !important;
        line-height: 1.2 !important;
      }
      .up-auto-btn.on {
        border-color: rgba(29, 105, 71, 0.45) !important;
        background: rgba(29, 105, 71, 0.12) !important;
        color: #166534 !important;
      }
      .up-auto-track {
        position: relative;
        display: inline-block;
        width: 26px;
        height: 14px;
        border-radius: 999px;
        background: #cbd5e1;
        transition: background 0.15s;
      }
      .up-auto-btn.on .up-auto-track {
        background: #1d6947;
      }
      .up-auto-knob {
        position: absolute;
        top: 2px;
        left: 2px;
        width: 10px;
        height: 10px;
        border-radius: 50%;
        background: #fff;
        transition: transform 0.15s;
      }
      .up-auto-btn.on .up-auto-knob {
        transform: translateX(12px);
      }
      .up-auto-empty {
        font-size: 11px;
        color: #64748b;
        font-weight: 600;
      }
      .up-drops-compact {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 4px 2px 2px;
        font-size: 11.5px;
        line-height: 1.45;
        color: #334155;
      }
      .up-drop-line {
        word-break: break-word;
      }
      .btn-has-tip {
        position: relative !important;
      }
      .info-tip {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-size: 11px;
        line-height: 1;
        opacity: 0.76;
        position: relative;
      }
      .btn-has-tip:hover .info-tip,
      .btn-has-tip:focus-visible .info-tip {
        opacity: 1;
      }
      .btn-has-tip:hover .info-tip::after,
      .btn-has-tip:focus-visible .info-tip::after {
        content: attr(data-tip);
        position: absolute;
        bottom: calc(100% + 7px);
        left: 50%;
        transform: translateX(-50%);
        width: 210px;
        max-width: 68vw;
        padding: 6px 8px;
        border-radius: 8px;
        background: #262626f2;
        color: #f5f5f5;
        font-size: 11.5px;
        font-weight: 400;
        line-height: 1.4;
        white-space: normal;
        text-align: left;
        box-shadow: 0 4px 12px #0004;
        pointer-events: none;
        z-index: 9999;
      }
      .btn-has-tip:hover .info-tip.tip-right::after,
      .btn-has-tip:focus-visible .info-tip.tip-right::after {
        left: auto;
        right: -6px;
        transform: none;
      }
      .up-target-wrap {
        display: inline-flex !important;
        align-items: center !important;
        gap: 5px !important;
        padding: 2px 7px !important;
        border-radius: 999px !important;
        border: 1px solid rgba(0, 0, 0, 0.14) !important;
        background: rgba(255, 255, 255, 0.85) !important;
        color: #334155 !important;
        font-size: 11.5px !important;
        font-weight: 700 !important;
        line-height: 1.2 !important;
      }
      .up-target-wrap.on {
        border-color: rgba(29, 105, 71, 0.5) !important;
        background: rgba(29, 105, 71, 0.12) !important;
        color: #166534 !important;
      }
      .up-target-toggle {
        display: inline-flex !important;
        align-items: center !important;
        gap: 5px !important;
        padding: 1px 0 !important;
        border: none !important;
        background: transparent !important;
        color: inherit !important;
        font: inherit !important;
        cursor: pointer !important;
      }
      .up-target-wrap.on .up-auto-track {
        background: #1d6947 !important;
      }
      .up-target-wrap.on .up-auto-knob {
        transform: translateX(12px) !important;
      }
      .up-target-num {
        width: 46px !important;
        padding: 1px 4px !important;
        border-radius: 6px !important;
        border: 1px solid rgba(0, 0, 0, 0.16) !important;
        background: rgba(255, 255, 255, 0.92) !important;
        color: #1f2937 !important;
        font-size: 11.5px !important;
        font-weight: 700 !important;
        text-align: center !important;
      }
      .up-target-num:focus {
        outline: none !important;
        border-color: #1d6947 !important;
      }
      /* Match the calculation panel's neutral control colors and reward labels. */
      .root .under-fold {
        color: var(--mine-ink);
      }
      .root :is(.meta,.up-rcnt,.up-rt .rn,.up-auto-empty,.up-rt b,.up-sc-h b) {
        color: var(--mine-muted) !important;
      }
      .root :is(.up-rcnt-btn,.up-pre,.up-th,.btn,.up-auto-btn,.up-target-wrap) {
        background: linear-gradient(150deg,#ebebeb,#d0d0d0da) !important;
        border-color: var(--mine-rim) !important;
        color: var(--mine-ink) !important;
      }
      .root :is(.up-rcnt-btn.on,.up-pre.on,.up-th.on) {
        background: #505050 !important; border-color: #454545 !important; color: #fff !important;
      }
      .root .up-sc, .root .up-detail, .root .up-top-meta {
        background: #ffffff55 !important; color: var(--mine-ink) !important;
        border-color: var(--mine-rim) !important;
      }
      .root :is(.up-rt.on,.up-sc.on) {
        border-color: #858585 !important; background: #9a9a9a22 !important;
        box-shadow: inset 2px 0 #696969 !important;
      }
      .root .under-reserve-pick[aria-pressed=true] {
        border: 1px solid #4b8e72 !important; color: #134e37 !important;
        background: linear-gradient(145deg,#e4f3e9,#cee7d9) !important;
        box-shadow: inset 3px 0 #31815d !important;
      }
      .root .up-g3 { color: #b87708 !important; }
      .root .up-g2 { color: #7c3aed !important; }
      .root .up-g1 { color: #2563eb !important; }
      .root .up-g0 { color: var(--mine-muted) !important; }
      .pcc-embed-back {
        display: flex; align-items: center; gap: 6px; padding: 4px 2px 6px;
        flex: none;
      }
      .pcc-embed-back[hidden] { display: none !important; }
      .pcc-embed-back button {
        padding: 4px 10px; border-radius: 8px; font: 700 12px/1.2 system-ui, sans-serif;
        border: 1px solid rgba(15, 23, 42, 0.14);
        background: rgba(255, 255, 255, 0.85); color: #1f2937; cursor: pointer;
      }
      .pcc-embed-back button:hover { background: #fff; }
    `;
    ui.shadow.appendChild(style);
    const display = ui.shadow.querySelector('.display');
    if (display) {
      backBar = doc.createElement('div');
      backBar.className = 'pcc-embed-back';
      backBar.hidden = true;
      backBar.innerHTML = '<button type="button" data-act="host-back">‹ 返回本地预测</button>';
      display.prepend(backBar);
    }
  }

  let mounted = false;
  let heightObserver;
  function setOuterScroll() {
    if (!mounted) return;
    if (!heightObserver) {
      ui.el.classList.add('outer-scroll');
      const panel = ui.shadow.querySelector('.panel');
      if (!panel) return;
      heightObserver = new ResizeObserver(() => {
        const height=Math.ceil(panel.getBoundingClientRect().height);
        if(height>0) window.parent.postMessage({type:'pcc-host:height',height},'*');
      });
      heightObserver.observe(panel);
    }
    const height=Math.ceil(ui.shadow.querySelector('.panel')?.getBoundingClientRect().height||0);
    if(height>0) window.parent.postMessage({type:'pcc-host:height',height},'*');
  }
  async function boot() {
    await store.ready;
    store.settings.underTab = 'pred';
    store.settings.theme = 'light';
    store.settings.open = true;
    app.history = arr(store.get('history'));
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes.spiderMineReturnEta && mounted) redraw();
    });
    ui.mount();
    applyEmbeddedChrome();
    ui.el.classList.add('open');
    ui.setTab('under', true);
    updateBackBar();
    mounted = true;
    try { window.parent.postMessage({ type: 'pcc-host:ready' }, '*'); } catch {}
  }

  let lastSaveStr = '';
  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || event.source !== window.parent) return;
    if (msg.type === 'pcc-host:layout' && msg.autoHeight === true) {
      setOuterScroll();
      return;
    }
    if (msg.type === 'pcc-host:apply-result') {
      const action = app.underApplying;
      app.underApplying = '';
      if (action === 'reservation') app.reservationMessage = String(msg.message || '');
      if (action === 'search' && app.predSearch) {
        app.predSearch.applying = false;
        app.predSearch.applyOk = !!msg.ok;
        app.predSearch.applyMsg = String(msg.message || (msg.ok ? '已应用队伍与起始层。' : '应用失败。'));
      }
      if (mounted) ui.render(true);
      return;
    }
    if (msg.type !== 'pcc-host:sync') return;
    if (msg.origin) gameOrigin = msg.origin;
    if (msg.appUrl) updateRefScript('pcc-ref-app', msg.appUrl);
    if (msg.langUrl) updateRefScript('pcc-ref-lang', msg.langUrl);
    if (typeof msg.saveJson === 'string' && msg.saveJson && msg.saveJson !== lastSaveStr) {
      lastSaveStr = msg.saveJson;
      try { localStorage.setItem('gachamon-save-v1', msg.saveJson); } catch {}
      app.save = PCC.save.read();
      updateHistory(app.save, PCC.now());
      checkBundle();
      if (mounted) { ui.invalidate(); ui.render(true); updateBackBar(); }
    } else if (mounted && !app.save && msg.saveJson) {
      try { localStorage.setItem('gachamon-save-v1', msg.saveJson); } catch {}
      app.save = PCC.save.read();
      checkBundle();
      ui.invalidate();
      ui.render(true);
      updateBackBar();
    }
  });

  // 定时刷新在途倒计时
  root.setInterval(() => {
    if (!mounted || !app.save) return;
    if (ui.tab === 'under' && store.settings.underTab === 'runs') ui.render();
  }, 15000);

  void boot();
})();
