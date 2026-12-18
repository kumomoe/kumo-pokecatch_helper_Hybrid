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

  PCC.caps = { auto: false, geode: true };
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
  async function predExactSearch(themeKey, from, runN, goal) {
    const s = app.save;
    if (!s || !engine.supported) return;
    const g = goal === 'reward' ? 'reward' : 'floors';
    const f0 = Math.max(1, Math.floor(+from || 1));
    const n = Number.isInteger(+runN) && +runN >= 0 ? Math.floor(+runN) : PCC.underground.nextRunIndex(s);
    const budget = Math.max(12, Math.min(36, store.settings.simRuns || 20));
    const gen = ++predSearchGen;
    const st = app.predSearch = { running: true, theme: themeKey, from: f0, runN: n, goal: g, used: 0, budget, out: null, error: '' };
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
        theme: themeKey, from: f0, starts: [f0], runN: n, exclude: [], pool, budget, goal: g,
        fossilBase: pending.fossilBaseAfter, ownedShinyIds, tag: 'pred-exact',
        reviewCount: PCC.floorReview.count(), poolCount: PCC.floorReview.workers(),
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
    'under-tab': (d) => {
      const t = (d.tab === 'pred' || d.tab === 'geode') ? d.tab : 'runs';
      store.put('underTab', t);
      ui.setTab('under', true);
      updateNavActive();
    },
    'under-reset-tab': () => {
      store.put('underTab', 'pred');
      ui.setTab('under', true);
      updateNavActive();
    },
    'under-pred-search': (d) => predExactSearch(d.theme, +d.from, +d.runn, d.goal),
    'under-pred-search-cancel': () => {
      predSearchGen++;
      Promise.resolve(engine.call('cancel', { tag: 'pred-exact' })).catch(() => {});
      if (app.predSearch) { app.predSearch.running = false; app.predSearch.error = '已取消精确搜队'; }
      ui.render(true);
    },
    'under-pred-pick': (d) => { store.putMany({ underPredTheme: d.theme || '', underPredFrom: +d.from || 0 }); ui.render(true); },
    'under-pred-offset': (d) => { store.put('underPredOffset', Math.max(0, Math.min(11, +d.offset || 0))); ui.render(true); },
    'under-pred-to': (d) => { store.put('underPredTo', Math.max(1, +d.to || 0)); ui.render(true); },
    'under-pred-from': (d) => { store.put('underPredFrom', +d.from || 0); ui.render(true); },
    'under-pred-theme': (d) => { store.put('underPredTheme', d.theme || ''); ui.render(true); },
    'under-pred-all': () => { store.put('underPredAll', !store.settings.underPredAll); ui.render(true); },
    'under-pred-tab': (d) => { store.put('underPredTab', d.tab || 'drops'); ui.render(true); },
    'under-pred-hi': () => { store.put('underPredOnlyHi', !store.settings.underPredOnlyHi); ui.render(true); },
    'geode-tier': (d) => { store.putMany({ geodeTier: +d.tier, geodeCount: 48 }); ui.render(true); },
    'geode-more': () => { store.put('geodeCount', Math.min(300, store.settings.geodeCount + 48)); ui.render(true); },
    'preset-open': (d) => { PCC.presets.edit = { kind: d.kind, key: d.key, slot: d.kind === 'under' ? (+d.slot || 0) : 0, back: d.back || 'under' }; ui.setTab('preset'); updateNavActive(); },
    'preset-slot': (d) => { const e = PCC.presets.edit; if (e && e.kind === 'under') { e.slot = +d.slot || 0; ui.render(true); } },
    'preset-toggle': (d) => { PCC.presets.toggle(d.uid); ui.render(true); },
    'preset-clear': () => { const e = PCC.presets.edit; if (e) PCC.presets.set(e.kind, e.key, [], e.slot || 0); },
    goto: (d) => { ui.setTab(d.tab || 'under', true); updateNavActive(); },
    'data-sync': () => { void syncData(); },
    'host-nav': (d) => {
      const k = d.k;
      if (k === 'pred' || k === 'runs' || k === 'geode') {
        store.put('underTab', k);
        ui.setTab('under', true);
      } else if (k === 'plan') {
        ui.setTab('plan', true);
      } else if (k === 'sim') {
        ui.setTab('sim', true);
      }
      updateNavActive();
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

  let navBar = null;
  function updateNavActive() {
    if (!navBar) return;
    const cur = ui.tab === 'plan' ? 'plan'
      : ui.tab === 'sim' ? 'sim'
      : ui.tab === 'under' ? (store.settings.underTab || 'pred')
      : '';
    for (const btn of navBar.querySelectorAll('button[data-k]')) {
      btn.classList.toggle('on', btn.dataset.k === cur);
    }
  }

  function applyEmbeddedChrome() {
    if (!ui.shadow) return;
    const style = doc.createElement('style');
    style.textContent = `
      .root { position: fixed !important; inset: 0 !important; width: 100% !important; height: 100% !important; }
      .launcher, .restore, .panel > .head, .screen > .base { display: none !important; }
      .panel {
        position: fixed !important; inset: 0 !important; width: 100% !important; height: 100% !important;
        max-width: none !important; max-height: none !important; border-radius: 10px !important;
        box-shadow: none !important; padding: 0 !important; background: transparent !important;
        display: flex !important; flex-direction: column !important; opacity: 1 !important;
        transform: none !important; pointer-events: auto !important; border: none !important;
      }
      .screen {
        flex: 1 1 auto !important; min-height: 0 !important; height: 100% !important;
        padding: 0 !important; border-radius: 10px !important; background: transparent !important;
        box-shadow: none !important; display: flex !important; flex-direction: column !important;
      }
      .display {
        flex: 1 1 auto !important; min-height: 0 !important; height: 100% !important;
        border-radius: 10px !important; display: flex !important; flex-direction: column !important;
      }
      .pcc-embed-nav {
        display: flex; align-items: center; gap: 4px; padding: 6px 8px;
        border-bottom: 1px solid var(--line, rgba(128,128,128,0.22));
        background: var(--bg2, var(--bg, transparent)); flex: none; flex-wrap: wrap;
      }
      .pcc-embed-nav button {
        padding: 4px 9px; border-radius: 7px; font: 700 12px/1.2 system-ui, sans-serif;
        border: 1px solid var(--line, rgba(128,128,128,0.28));
        background: transparent; color: var(--fg, inherit); cursor: pointer;
      }
      .pcc-embed-nav button.on {
        background: var(--accent, #2563eb); color: #fff; border-color: transparent;
      }
      .pcc-embed-nav .sp { flex: 1; }
      .pcc-embed-nav button.sub { font-weight: 600; font-size: 11px; opacity: 0.85; padding: 3px 7px; }
      .body { flex: 1 1 auto !important; min-height: 0 !important; overflow-y: auto !important; }
    `;
    ui.shadow.appendChild(style);
    const display = ui.shadow.querySelector('.display');
    if (display) {
      navBar = doc.createElement('div');
      navBar.className = 'pcc-embed-nav';
      navBar.innerHTML =
        '<button type="button" data-act="host-nav" data-k="pred">本地预测</button>' +
        '<button type="button" data-act="host-nav" data-k="plan">每日规划</button>' +
        '<button type="button" data-act="host-nav" data-k="runs">探险</button>' +
        '<button type="button" data-act="host-nav" data-k="geode">晶洞</button>' +
        '<button type="button" data-act="host-nav" data-k="sim">模拟搜队</button>' +
        '<span class="sp"></span>' +
        '<button type="button" class="sub" data-act="theme" title="切换浅色/深色主题">浅/深</button>' +
        '<button type="button" class="sub" data-act="data-sync" title="按当前游戏脚本重新同步规则">同步</button>';
      display.prepend(navBar);
    }
  }

  let mounted = false;
  async function boot() {
    await store.ready;
    if (!store.settings.underTab) store.settings.underTab = 'pred';
    store.settings.open = true;
    app.history = arr(store.get('history'));
    ui.mount();
    applyEmbeddedChrome();
    ui.el.classList.add('open');
    ui.setTab('under', true);
    updateNavActive();
    mounted = true;
    try { window.parent.postMessage({ type: 'pcc-host:ready' }, '*'); } catch {}
  }

  let lastSaveStr = '';
  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || msg.type !== 'pcc-host:sync') return;
    if (msg.origin) gameOrigin = msg.origin;
    if (msg.appUrl) updateRefScript('pcc-ref-app', msg.appUrl);
    if (msg.langUrl) updateRefScript('pcc-ref-lang', msg.langUrl);
    if (typeof msg.saveJson === 'string' && msg.saveJson && msg.saveJson !== lastSaveStr) {
      lastSaveStr = msg.saveJson;
      try { localStorage.setItem('gachamon-save-v1', msg.saveJson); } catch {}
      app.save = PCC.save.read();
      updateHistory(app.save, PCC.now());
      checkBundle();
      if (mounted) { ui.invalidate(); ui.render(true); updateNavActive(); }
    } else if (mounted && !app.save && msg.saveJson) {
      try { localStorage.setItem('gachamon-save-v1', msg.saveJson); } catch {}
      app.save = PCC.save.read();
      checkBundle();
      ui.invalidate();
      ui.render(true);
      updateNavActive();
    }
  });

  // 定时刷新在途倒计时
  root.setInterval(() => {
    if (!mounted || !app.save) return;
    if (ui.tab === 'under' && store.settings.underTab === 'runs') ui.render();
  }, 15000);

  void boot();
})();
