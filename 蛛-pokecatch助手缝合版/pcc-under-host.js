(() => {
  'use strict';
  const root = window;
  const doc = document;
  const PCC = root.PCC = root.PCC || {};
  const { arr } = PCC.util;
  const engine = PCC.engine, store = PCC.store, ui = PCC.ui;
  const COMPUTE_CORE_KEY = 'spiderMineComputeCorePct';
  const COMPUTE_CORE_PCTS = [25, 50, 75, 100];
  const validComputeCorePct = value => COMPUTE_CORE_PCTS.includes(Number(value)) ? Number(value) : 100;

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
  let applyingSearch;
  const predSearches = new Map();
  const customTargets = new Map();
  const DEFAULT_MANUAL_DEPTH = 400;
  const parseManualCap = value => {
    const text = String(value ?? '').trim();
    const depth = /^\d+$/.test(text) ? Number(text) : 0;
    return Number.isSafeInteger(depth) && depth > 0 ? depth : null;
  };
  // to = 对比与掉落算到第几层；cap = 传给搜队的上限，0 表示不限
  app.underManualCap = () => {
    const maxF = Math.max(1, Math.floor(Number(PCC.data.under?.floors) || 500));
    const depth = parseManualCap(store.settings.underManualCap) ?? DEFAULT_MANUAL_DEPTH;
    const on = store.settings.underManualCapOn === true;
    return { on, depth, maxF, to: Math.min(maxF, on ? depth : DEFAULT_MANUAL_DEPTH), cap: on ? Math.min(maxF, depth) : 0 };
  };
  const searchKey = (runN, theme, from, target) =>
    JSON.stringify([runN, theme, from, Number(target) || 0, app.underManualCap().cap, store.settings.underLend === true]);
  const searchScope = save => save && JSON.stringify([
    save.trainer?.id, save.trainer?.since, PCC.underground.nextRunIndex(save), app.bundle,
  ]);
  app.underSearchResult = (runN, theme, from, target) => {
    const key = searchKey(runN, theme, from, target);
    return app.predSearch?.key === key ? app.predSearch : predSearches.get(key);
  };
  app.underTargetValue = (key, suggested) => customTargets.get(key) ?? suggested;
  ui.onChange(event => {
    const input = event.target;
    if (!input.matches?.('[data-under-target]')) return;
    customTargets.set(input.dataset.underTarget, input.value);
    redraw();
  });
  ui.onChange(event => {
    const input = event.target;
    if (!input.matches?.('[data-under-cap]')) return;
    const depth = parseManualCap(input.value);
    if (depth == null) {
      input.setCustomValidity('请输入大于 0 的整数层数');
      input.reportValidity();
      input.value = String(app.underManualCap().depth);
      return;
    }
    input.setCustomValidity('');
    store.put('underManualCap', depth);
    ui.render(true);
  });

  ui.onChange(event => {
    const input = event.target;
    if (!input.matches?.('[data-under-trips]')) return;
    const typed = input.value.trim() === '' ? NaN : Math.floor(Number(input.value));
    if (Number.isFinite(typed)) {
      const trips = Math.max(0, Math.min(30, typed));
      const offset = Math.floor(+store.settings.underPredOffset || 0);
      store.putMany({ underPredTrips: trips, underPredOffset: Math.max(0, Math.min(offset, trips - 1)) });
      store.flush();
    }
    // 结果与原来相同时页面不会重画，这里把超出范围或清空的内容改回实际生效的趟数
    input.value = String(store.settings.underPredTrips);
    ui.render(true);
  });

  const exclusionKey = 'mineManualExcludedUids';
  const reservedTeamKey = 'mineManualReservedTeam';
  const asReservedTeams = value => (Array.isArray(value) ? value : value ? [value] : [])
    .filter(team => Array.isArray(team?.uids) && team.uids.length === 3)
    .map(team => team.id ? team : {...team,id:'legacy'});
  // 按趟次从小到大排列，趟次未知的放最后；同一趟按保留的先后
  const tripOrder = team => Number.isInteger(team.runN) ? team.runN : Infinity;
  app.reservedUnderTeams = () => asReservedTeams(store.get(reservedTeamKey))
    .sort((a, b) => tripOrder(a) === tripOrder(b) ? 0 : tripOrder(a) - tripOrder(b));
  // 「保留配队」默认折叠，按玩家自己点的开合记忆；新保留队伍时临时展开，不改动记住的选择
  let reservedOpen = null;
  const isReservedOpen = () => reservedOpen ?? store.settings.underReservedOpen === true;
  function addReservedTeam(entry) {
    store.set(reservedTeamKey, [...app.reservedUnderTeams(), entry]);
    reservedOpen = true;
  }
  const readExcluded = () => new Set([
    ...arr(store.get(exclusionKey)),
    ...app.reservedUnderTeams().flatMap(team => team.uids),
  ].filter(uid => typeof uid === 'string'));
  app.excludedUnderCount = () => readExcluded().size;

  app.emptyUnderBays = (s, now) => {
    const busy = new Set(arr(s.under?.slots).map(slot => +slot.bay || 0));
    const themes = arr(PCC.data.under?.themes);
    const { slotsMax } = PCC.underground.quota(s, now);
    return Array.from({ length: slotsMax }, (_, bay) => ({
      bay, theme: themes.find(theme => theme.key === s.under?.next?.[bay]),
    })).filter(item => !busy.has(item.bay) && item.theme);
  };

  ui.onChange(event => {
    const picker = event.target.closest('[data-under-reserved-theme]');
    if (!picker || app.underApplying) return;
    const teams = app.reservedUnderTeams();
    const id = picker.dataset.underReservedTheme;
    if (!teams.some(team => team.id === id)) return;
    store.set(reservedTeamKey, teams.map(team => team.id === id ? {...team,theme:picker.value} : team));
    redraw();
  });

  const lentFriend = mon => String(mon?.lent?.name || '好友').split('#')[0];
  // 向游戏页要当前能借的助战。已保留配队占用的名额要先扣掉，免得向同一位好友借超
  async function readLentMons(exclude) {
    const reply = await requestHost('pcc-host:calc-request', {request: {type: 'mega-mine-calc-lend'}}, 45000);
    const lend = reply?.lend;
    if (!lend) return {mons: [], note: reply?.error || '暂时读不到好友助战名单。'};
    const held = from => exclude.filter(uid => uid.startsWith('f:' + from + ':')).length;
    const mons = arr(lend.mons).filter(mon => mon?.uid && mon.lent && !exclude.includes(mon.uid) &&
      held(mon.lent.from) < (Number(lend.room?.[mon.lent.from]) || 0));
    return {mons, note: String(lend.note || '')};
  }

  function reserveUnderTeam(d) {
    if (app.underApplying || app.predSearch?.running) return;
    const search = app.underSearchResult(+d.runn, d.theme, +d.from, +d.target);
    const out = search?.out;
    const uids = arr(out?.team);
    if (!out?.best || search.running || search.error || uids.length !== 3 ||
        new Set(uids).size !== 3 || uids.some(uid => readExcluded().has(uid))) return;
    const roster = new Map(arr(app.save?.mons).map(mon => [mon.uid, mon]));
    const lentMon = search.lentMon || null;
    const entry = {id:crypto.randomUUID(),uids,...(lentMon ? {lentMon} : {}),
      names:uids.map(uid => uid === lentMon?.uid
        ? PCC.dex.name(lentMon.id) + '（借自 ' + lentFriend(lentMon) + '）' : PCC.dex.name(roster.get(uid)?.id) || uid),
      start:out.best.from || search.from, theme:search.theme, runN:search.runN,
      floors:out.best.floors, geodes:out.best.loot?.geodes};
    addReservedTeam(entry);
    invalidatePredSearch();
    ui.render(true);
  }

  async function loadReservationPool() {
    const report = await requestHost('pcc-host:reports-request',{day:''});
    if (!Array.isArray(report?.availableMons)) throw Error(report?.error || '暂时无法读取可派遣精灵');
    const excluded = readExcluded();
    return report.availableMons.filter(mon => mon.uid && !excluded.has(mon.uid));
  }

  function ensureReservationEditor() {
    const save = app.save;
    if (!save) return;
    const account=JSON.stringify([save.trainer?.id,save.trainer?.since]);
    if (app.underReservationDraft?.account === account) return;
    const starts = PCC.underground.quota(save,PCC.now()).starts;
    app.underReservationDraft = {account,uids:['','',''],runN:PCC.underground.nextRunIndex(save),
      theme:arr(PCC.data.under?.themes)[0]?.key || '',start:starts[0],pool:[]};
    void refreshReservationEditor();
  }

  async function refreshReservationEditor() {
    const draft=app.underReservationDraft;
    if (!draft || draft.loading) return;
    draft.loading=true;
    try { draft.pool = await loadReservationPool(); draft.error=''; }
    catch (error) { draft.error = error.message; }
    finally { draft.loading = false; if (app.underReservationDraft === draft) redraw(); }
  }

  ui.onChange(event => {
    const input = event.target.closest('[data-reservation-field]');
    const draft = app.underReservationDraft;
    if (!input || !draft) return;
    const field = input.dataset.reservationField;
    if (/^[0-2]$/.test(field)) draft.uids[Number(field)] = input.value;
    else if (['runN','theme','start'].includes(field)) draft[field] = input.value;
  });

  async function saveManualReservation(_,button) {
    const draft = app.underReservationDraft;
    if (!draft || draft.loading || app.underApplying || app.predSearch?.running) return;
    const form = button.closest('.up-reserve-editor');
    const value = field => form.querySelector('[data-reservation-field="'+field+'"]').value;
    const uids = ['0','1','2'].map(value);
    const rawRun = value('runN');
    const runN = Number(rawRun), start = Number(value('start')), theme = value('theme');
    if (uids.some(uid => !uid) || new Set(uids).size !== 3 || !rawRun || !Number.isSafeInteger(runN) || runN < 0 ||
        !PCC.underground.quota(app.save,PCC.now()).starts.includes(start) ||
        !arr(PCC.data.under?.themes).some(item => item.key === theme)) {
      draft.error = '请选三只不同的精灵，并填写有效的趟次、主题和起始层。';
      redraw();
      return;
    }
    draft.loading = true;
    button.disabled = true;
    try {
      const pool = await loadReservationPool();
      if (app.underReservationDraft !== draft) return;
      draft.pool = pool;
      const byUid = new Map(pool.map(mon => [mon.uid,mon]));
      if (uids.some(uid => !byUid.has(uid))) throw Error('所选精灵的派遣状态已变化，请重新选择。');
      const entry = {id:crypto.randomUUID(),uids,names:uids.map(uid => byUid.get(uid).name),runN,start,theme};
      addReservedTeam(entry);
      draft.uids=['','',''];
      draft.runN=runN+1;
      draft.pool=pool.filter(mon=>!uids.includes(mon.uid));
      draft.error='';
      invalidatePredSearch();
    } catch (error) { draft.error = error.message; }
    finally { draft.loading = false; redraw(); }
  }

  function applyReservedUnderTeam({id}) {
    const team = app.reservedUnderTeams().find(item => item.id === id);
    const s = app.save;
    if (app.underApplying || app.predSearch?.running || !s || team?.uids?.length !== 3) return;
    const now = PCC.now();
    const bays = app.emptyUnderBays(s, now);
    const themeKey = team.theme;
    if (!themeKey) return setSearchMessage('请先选择要应用的主题。');
    const slot = bays.find(item => item.theme.key === themeKey);
    if (!slot) return setSearchMessage('所选主题当前没有空闲栏位。');
    const { bay, theme } = slot;
    if (!PCC.underground.quota(s, now).starts.includes(team.start)) {
      return setSearchMessage('当前未解锁这支队伍的出发层。');
    }
    app.underApplying = 'reserved';
    app.underApplyingTeam = id;
    app.searchMessage = '';
    ui.render(true);
    root.parent.postMessage({
      type: 'pcc-host:apply', bay, theme: theme.key, start: team.start,
      uids: team.uids, runN: PCC.underground.nextRunIndex(s), lentMon: team.lentMon,
    }, '*');
  }

  function invalidatePredSearch() {
    predSearches.clear();
    if(app.predSearch?.running){
      predSearchGen++;
      void engine.call('cancel',{tag:'pred-exact'}).catch(()=>{});
    }
    app.predSearch=null;
    app.searchMessage='';
  }

  function setSearchMessage(message) {
    app.searchMessage = message;
    ui.render(true);
  }

  function applyUnderTeam(runN, theme, from, target, start, uids) {
    if (app.underApplying || app.predSearch?.running) return;
    if (!app.save || runN !== PCC.underground.nextRunIndex(app.save)) {
      return setSearchMessage('请等到 #' + runN + ' 成为下一趟再应用。');
    }
    const search = app.underSearchResult(runN, theme, from, target);
    const team = search?.out?.team;
    if (!search?.out?.best || search.error || (search.out.best.from || search.from) !== start ||
        uids.length !== 3 || !team || !uids.every((uid,index) => uid === team[index])) {
      return setSearchMessage('配队已失效，请重新搜队。');
    }
    const excluded = readExcluded();
    if (uids.some(uid => excluded.has(uid))) {
      return setSearchMessage('这支队伍包含已保留的宝可梦，请重新搜队。');
    }
    const matrix = PCC.underground.nextMatrix(app.save, PCC.now(), { offset: 0, to: start });
    const bay = matrix.bayThemes?.find(item => item.theme.key === theme)?.bay;
    if (!Number.isInteger(bay)) return setSearchMessage('该主题当前没有空闲栏位。');
    app.underApplying = 'search';
    applyingSearch = search;
    app.searchMessage = '';
    search.applying = true;
    ui.render(true);
    window.parent.postMessage({ type: 'pcc-host:apply', bay, start, uids, runN, theme, lentMon: search.lentMon }, '*');
  }
  async function predExactSearch(themeKey, from, runN, goal) {
    const s = app.save;
    if (!s || !engine.supported || app.underApplying || app.predSearch?.running) return;
    app.searchMessage = '';
    const exclude = [...readExcluded()];
    const g = goal === 'reward' ? 'reward' : 'floors';
    const f0 = Math.max(1, Math.floor(+from || 1));
    const n = Number.isInteger(+runN) && +runN >= 0 ? Math.floor(+runN) : PCC.underground.nextRunIndex(s);
    const targetInput = ui.shadow.querySelector('[data-under-target]');
    if (targetInput && !targetInput.reportValidity()) return;
    const customTargetFloor = Number(targetInput?.value || 0);
    const depthCap = app.underManualCap().cap;
    const budget = Math.max(12, Math.min(36, store.settings.simRuns || 20));
    const lendOn = store.settings.underLend === true;
    const gen = ++predSearchGen;
    const key = searchKey(n, themeKey, f0, customTargetFloor);
    const st = app.predSearch = { key, running: true, theme: themeKey, from: f0, runN: n, goal: g, customTargetFloor, used: 0, budget: budget + 1, out: null, error: '', lending: lendOn };
    redraw();
    try {
      let lent = [];
      if (lendOn) {
        const found = await readLentMons(exclude);
        if (gen !== predSearchGen) return;
        lent = found.mons;
        st.lending = false;
        st.lend = { count: lent.length, note: found.note };
        if (lent.length) st.budget += Math.ceil(budget / 2);
        redraw();
      }
      await Promise.resolve(engine.call('cancel', { tag: 'pred-exact' })).catch(() => {});
      await engine.ensure();
      await engine.sync();
      if (gen !== predSearchGen) return;
      const pending = PCC.underground.pendingCounters(s, PCC.now());
      const ownedShinyIds = Array.from(new Set(PCC.world(s).ownedMons().filter((m) => m.shiny).map((m) => m.id)));
      const pool = PCC.preselect ? PCC.preselect.underPool(themeKey, s) : [];
      const out = await engine.call('underExactSearch', {
        theme: themeKey, from: f0, starts: [f0], runN: n, exclude, pool, budget, goal: g,
        customTargetFloor, depthCap, lent,
        fossilBase: pending.fossilBaseAfter, ownedShinyIds, tag: 'pred-exact',
        reviewCount: 0, poolCount: PCC.floorReview.workers(),
      }, (p) => {
        if (gen === predSearchGen && p?.review) { st.review = p.review; st.reviewTotal = p.reviewTotal; redraw(); }
        if (gen === predSearchGen && p && p.used != null) { st.used = p.used; redraw(); }
      });
      if (gen !== predSearchGen) return;
      st.out = out;
      st.lentMon = lent.find(mon => arr(out.team).includes(mon.uid)) || null;
      st.used = out.used || st.used;
      if (out.cancelled) st.error = '已取消精确搜队';
      else if (out.why && !out.best) st.error = out.why;
      if (!st.error && out.best) predSearches.set(key, st);
    } catch (err) {
      if (gen !== predSearchGen) return;
      st.error = err.message || String(err);
    } finally {
      if (gen === predSearchGen) { st.running = false; redraw(); }
    }
  }

  Object.assign(ui.actions, {
    'under-reserve-save': saveManualReservation,
    'under-reserve-pick': ({slot,uid}) => {
      const draft = app.underReservationDraft, index = Number(slot);
      if (!draft || draft.loading || !Number.isInteger(index) || index<0 || index>2 ||
          !draft.pool.some(mon=>mon.uid===uid) || draft.uids.some((value,i)=>value===uid && i!==index)) return;
      draft.uids[index]=uid;
      redraw();
      ui.shadow.querySelectorAll('.up-reserve-picker > summary')[index]?.focus({preventScroll:true});
    },
    'under-reserve-team': reserveUnderTeam,
    'under-reserve-apply': applyReservedUnderTeam,
    'under-reserve-cancel': ({id}) => {
      if (app.underApplying) return;
      store.set(reservedTeamKey,app.reservedUnderTeams().filter(team => team.id !== id));
      invalidatePredSearch();
      redraw();
    },
    'under-fold': ({key}) => {
      const name = { dispatch: 'underDispatchOpen', team: 'underTeamOpen' }[key];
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
    'under-pred-search': (d) => predExactSearch(d.theme, +d.from, +d.runn, d.goal),
    'under-pred-apply': (d) => applyUnderTeam(+d.runn, d.theme, +d.route, +d.target, +d.from, String(d.uids || '').split(',').filter(Boolean)),
    'under-return-time': () => {
      store.set('spiderMineReturnEta', store.get('spiderMineReturnEta', false) !== true);
      ui.render(true);
    },
    'under-pred-search-cancel': () => {
      predSearchGen++;
      Promise.resolve(engine.call('cancel', { tag: 'pred-exact' })).catch(() => {});
      if (app.predSearch) { app.predSearch.running = false; app.predSearch.error = '已取消精确搜队'; }
      ui.render(true);
    },
    'under-pred-pick': (d) => { store.putMany({ underPredTheme: d.theme || '', underPredFrom: +d.from || 0 }); ui.render(true); },
    'under-pred-offset': (d) => { store.put('underPredOffset', Math.max(0, Math.min(29, +d.offset || 0))); ui.render(true); },
    'under-manual-cap': () => {
      if (app.predSearch?.running) return;
      const on = !app.underManualCap().on;
      store.put('underManualCapOn', on);
      ui.render(true);
      if (!on) return;
      const input = ui.shadow.querySelector('[data-under-cap]');
      input?.focus({ preventScroll: true });
      input?.select();
    },
    'under-lend': () => {
      if (app.predSearch?.running) return;
      store.put('underLend', store.settings.underLend !== true);
      ui.render(true);
    },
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
      .up-sc .up-sc-f { display: none !important; }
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

      .under-fold [hidden] { display: none !important; }
      .under-fold .card > .note:first-child { display: none !important; }
      .under-fold-head {
        display: flex; align-items: center; justify-content: space-between;
        gap: 6px; flex-wrap: wrap;
      }
      .under-fold-head .under-return-toggle { flex: none; white-space: nowrap; }
      .under-fold-title {
        display: flex; align-items: center; gap: 6px; flex: 1 1 auto; width: auto; min-width: 0; min-height: 0 !important;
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
      .under-dispatch-status { flex: 0 0 auto; min-width: 0; font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .under-dispatch-tools {
        display: inline-flex;
        align-items: center;
        flex-wrap: wrap;
        justify-content: flex-end;
        gap: 6px;
        min-width: 0;
        flex-shrink: 1;
        margin-inline-start: auto;
        white-space: normal;
      }
      .up-top-pred {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        white-space: nowrap;
        font-size: 11.5px;
        font-weight: 700;
        color: #334155;
      }
      .up-top-pred .up-num {
        width: 50px;
        padding: 2px 5px;
        font-size: 11.5px;
        background: rgba(255, 255, 255, 0.92) !important;
        border-color: rgba(0, 0, 0, 0.16) !important;
        color: #1f2937 !important;
      }
      @media (max-width: 420px) {
        .under-dispatch-tools { gap: 4px; }
        .up-top-pred { font-size: 11px; gap: 3px; }
        .up-top-pred .up-num { width: 48px; }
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
      .up-rcnt .up-num {
        width: 44px;
        padding: 2px 5px;
        font-size: 11.5px;
        background: rgba(255, 255, 255, 0.92) !important;
        border-color: rgba(0, 0, 0, 0.16) !important;
        color: #1f2937 !important;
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
      .up-rt .up-today-attempt {
        flex-shrink: 0;
        padding: 1px 5px;
        border: 1px solid rgba(100, 116, 139, .2);
        border-radius: 999px;
        background: rgba(255, 255, 255, .55);
        color: #495863;
        font-size: 10px;
        font-weight: 600;
        white-space: nowrap;
      }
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
      @media (max-width: 420px) {
        .up-rt .rt-h { flex: none; }
        .up-rt .rb.up-rb-tags { flex-wrap: wrap; justify-content: flex-end; row-gap: 1px; }
      }
      .up-reserve-result{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
      .up-reserve-result>.pks.mini{min-width:0;flex:0 1 246px;grid-template-columns:repeat(3,minmax(0,1fr))}
      .up-reserve-controls{display:inline-flex;align-items:center;gap:6px}
      .up-reserve-target{white-space:nowrap;font-size:11px;color:#495863}
      .up-reserve-result button,.up-reserved-team button{white-space:nowrap}
      .up-reserved-section{margin-top:8px}
      .up-reserved-section h3{margin:0 0 6px}
      .up-reserve-editor input[type=number]{width:48px;height:24px;box-sizing:border-box}
      .up-reserve-editor input,.up-reserve-editor .up-reserve-picks select{padding:2px 5px;min-height:24px;font-size:11px}
      .up-reserve-picks{display:flex;flex-wrap:wrap;align-items:center;gap:4px}
      .up-reserve-picker{position:relative}
      .up-reserve-menu{position:fixed;z-index:1000;inset:auto;margin:0;box-sizing:border-box;width:min(210px,calc(100vw - 12px));padding:6px;border:1px solid #cbd5cf;border-radius:8px;background:#fff;box-shadow:0 4px 13px #0002;color:#22332d}
      .up-reserve-menu input{width:100%;box-sizing:border-box}
      .up-reserve-options{display:grid;gap:3px;max-height:var(--reserve-options-height,130px);overflow:auto;margin-top:4px}
      .up-reserve-options button{text-align:left}
      .up-reserve-options button[hidden],.up-reserve-menu [hidden]{display:none}
      .up-reserve-editor label{white-space:nowrap;font-size:11px}
      .up-reserve-editor p{flex-basis:100%;margin:0}
      .up-reserved-team{display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin-top:7px;padding:3px 5px;
        border:1px solid rgba(255,255,255,.7);border-radius:8px;background:rgba(255,255,255,.25);font-size:12px}
      .up-reserved-team b,.up-reserved-team small{white-space:nowrap}
      .up-reserved-team small{color:#495863}
      .up-reserved-team>span{flex:1 1 130px;min-width:0;overflow-wrap:anywhere}
      .up-reserved-team .btn,.up-reserved-team select{padding:2px 5px;min-height:24px;font-size:11px}
      .up-reserved-team select{max-width:32%;min-width:0}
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
      .up-cap { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
      .up-cap-btn {
        padding: 4px 10px; border: 1px solid; border-radius: 16px;
        font-size: 11.5px; font-weight: 700; line-height: 1.3; cursor: pointer;
      }
      .up-cap .up-num:disabled { opacity: 0.5; }
      .up-lend { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
      .up-lend .info-tip { margin-left: 4px; }
      /* 提示以整行为基准展开，窄窗口里按钮换行后也不会被截断 */
      .up-lend-row { position: relative; }
      .up-lend .btn-has-tip { position: static !important; }
      .up-lend .btn-has-tip .info-tip { position: static; }
      .up-lend .btn-has-tip:hover .info-tip.tip-right::after,
      .up-lend .btn-has-tip:focus-visible .info-tip.tip-right::after {
        left: 0;
        right: auto;
        box-sizing: border-box;
        width: min(100%, 330px);
        max-width: none;
      }
      .up-lend-beta { color: #c81e1e; font-size: 11px; font-weight: 700; }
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
      .root :is(.up-pre,.up-th,.btn,.up-auto-btn,.up-target-wrap,.up-cap-btn) {
        background: linear-gradient(150deg,#ebebeb,#d0d0d0da) !important;
        border-color: var(--mine-rim) !important;
        color: var(--mine-ink) !important;
      }
      .root :is(.up-pre.on,.up-th.on,.up-cap-btn.on) {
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
    const sharedStyle=doc.createElement('link');
    sharedStyle.rel='stylesheet';
    sharedStyle.href=chrome.runtime.getURL('mine-shared.css');
    ui.shadow.appendChild(sharedStyle);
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
  let reports, calculation;
  let requestSeq=0;
  const requests=new Map();
  function requestHost(type, payload, wait = 4000) {
    return new Promise(resolve => {
      const id=++requestSeq;
      const deadline=setTimeout(()=>{
        requests.delete(id);
        resolve({error:'未能连接地下通道。'});
      },wait);
      requests.set(id,data=>{clearTimeout(deadline);requests.delete(id);resolve(data);});
      window.parent.postMessage({type,id,...payload},'*');
    });
  }

  let dayPlanner;
  function mountIntegratedMine(){
    const body=ui.shadow.querySelector('.body');
    if(!body)return;
    const schedule=doc.createElement('section');
    schedule.className='casino-block mine-manual-shared mine-integrated-schedule';
    const title=doc.createElement('h3');
    title.textContent='栏位排班计划';
    const calc=doc.getElementById('mine-integrated-calculation-template').content.firstElementChild.cloneNode(true);
    const auto=doc.createElement('div');
    auto.className='mine-manual-schedule';
    const exclusions=doc.createElement('div');
    exclusions.className='mine-manual-shared';
    const heading=doc.createElement('div');
    heading.className='mine-plan-heading';
    const warning=doc.createElement('span');
    warning.className='mine-plans-warn';
    warning.textContent='【重点】必须按顺序出发，结果才准确';
    const coreLabel=doc.createElement('label');
    coreLabel.className='mine-plan-core';
    const coreText=doc.createElement('span');
    coreText.textContent='计算核心';
    const coreSelect=doc.createElement('select');
    coreSelect.className='mine-core-select';
    coreSelect.setAttribute('aria-label','计算核心');
    coreSelect.title='控制空闲排班、十次排班、手动排班和全天规划使用的核心数量';
    for(const pct of COMPUTE_CORE_PCTS){
      const option=doc.createElement('option');
      option.value=String(pct);
      option.textContent=pct+'%';
      if(pct===100)option.selected=true;
      coreSelect.append(option);
    }
    chrome.storage.local.get([COMPUTE_CORE_KEY]).then(saved=>{
      coreSelect.value=String(validComputeCorePct(saved?.[COMPUTE_CORE_KEY]));
    }).catch(()=>{});
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[COMPUTE_CORE_KEY]) {
        coreSelect.value=String(validComputeCorePct(changes[COMPUTE_CORE_KEY].newValue));
      }
    });
    coreSelect.onchange=()=>{
      const pct=validComputeCorePct(coreSelect.value);
      coreSelect.value=String(pct);
      void chrome.storage.local.set({[COMPUTE_CORE_KEY]:pct}).catch(()=>{});
    };
    coreLabel.append(coreText,coreSelect);
    heading.append(title,warning,coreLabel);
    const day=doc.createElement('div');
    dayPlanner=window.SpiderMineDayPlan.mount(day,{
      fetchSources:(appUrl,langUrl)=>engine.fetchDayPlanSources(appUrl,langUrl),
      apply(node,day){
        if(app.underApplying || app.predSearch?.running)return false;
        app.underApplying='day';
        const {bay,from:start,uids,runN,theme}=node;
        window.parent.postMessage({type:'pcc-host:apply',bay,start,uids,runN,theme,day},'*');
        return true;
      }
    });
    schedule.append(heading,calc,auto,day);

    const reportMount=doc.createElement('div');
    const fossilMount=doc.createElement('div');
    reportMount.className=fossilMount.className='mine-manual-shared';
    const putSections=()=>{
      if(ui.tab!=='under'){
        for(const section of [schedule,reportMount,fossilMount])section.remove();
        auto.replaceChildren();
        return;
      }
      const dispatch=body.querySelector('#under-fold-dispatch')?.parentElement;
      const team=body.querySelector(':scope > .under-fold > #under-fold-team');
      if(team){
        team.parentElement.remove();
        team.hidden=false;
        auto.replaceChildren(team);
      }
      else if(!dispatch)auto.replaceChildren();
      if(schedule.parentNode!==body){
        if(dispatch)dispatch.after(schedule);
        else body.append(schedule);
      }
      const reserved=body.querySelector('.up-reserved-section');
      if(reserved)reserved.open=isReservedOpen();
      if(reserved&&exclusions.parentNode!==reserved)reserved.append(exclusions);
      if(reportMount.parentNode!==body)body.append(reportMount,fossilMount);
    };
    ui.afterBodyRender=putSections;
    putSections();
    calculation=window.SpiderMineCalculation.setup((type,data)=>
      requestHost('pcc-host:calc-request',{request:{type,...data}},data?.options?.lent===true?45000:4000),calc,fossilMount,auto,day);
    reports=window.SpiderMineCalculation.setupReports((_,options)=>
      requestHost('pcc-host:reports-request',{day:options?.day||''}),reportMount,
      ()=>app.predSearch?.running||app.underApplying,exclusions);
  }
  async function boot() {
    await store.ready;
    store.settings.underTab = 'pred';
    store.settings.theme = 'light';
    store.settings.open = true;
    app.history = arr(store.get('history'));
    chrome.storage.onChanged.addListener((changes, area) => {
      if(area!=='local'||!mounted)return;
      const changedTeams=changes[reservedTeamKey];
      const uids=value=>JSON.stringify(asReservedTeams(value).flatMap(team=>team.uids).sort());
      if(changes[exclusionKey] || (changedTeams && uids(changedTeams.oldValue)!==uids(changedTeams.newValue))){
        void refreshReservationEditor();
        invalidatePredSearch();
        redraw();
      }
      if(changes.spiderMineReturnEta)redraw();
    });
    ui.mount();
    ui.shadow.addEventListener('click',event => {
      const summary = event.target.closest?.('.up-reserved-section > summary');
      if (!summary) return;
      reservedOpen = !summary.parentElement.open;
      store.put('underReservedOpen', reservedOpen);
      store.flush();
    });
    ui.shadow.addEventListener('input',event => {
      const input = event.target;
      if (!input.matches?.('[data-reservation-query]')) return;
      const menu = input.closest('.up-reserve-menu');
      const query = input.value.trim().toLowerCase();
      let matches = 0;
      for (const option of menu.querySelectorAll('[data-reservation-search]')) {
        option.hidden = !option.dataset.reservationSearch.includes(query);
        if (!option.hidden) matches++;
      }
      menu.querySelector('[data-reservation-empty]').hidden = matches !== 0;
    });
    const closeReservationPicker = picker => {
      picker.open=false;
      const menu=picker.querySelector('.up-reserve-menu');
      if (menu?.matches(':popover-open')) menu.hidePopover();
    };
    const layoutReservationPicker = picker => {
      const anchor=picker.querySelector('summary').getBoundingClientRect();
      const menu=picker.querySelector('.up-reserve-menu');
      const gap=6, below=innerHeight-anchor.bottom-gap, above=anchor.top-gap;
      const up=below<180 && above>below;
      const width=menu.getBoundingClientRect().width;
      menu.style.left=Math.max(gap,Math.min(anchor.left,innerWidth-width-gap))+'px';
      menu.style.setProperty('--reserve-options-height',Math.max(24,Math.min(130,(up?above:below)-43))+'px');
      menu.style.top=Math.max(gap,up?anchor.top-menu.offsetHeight-3:anchor.bottom+3)+'px';
    };
    ui.shadow.addEventListener('toggle',event => {
      const picker = event.target;
      if (!picker.matches?.('.up-reserve-picker')) return;
      if (!picker.open) { closeReservationPicker(picker); return; }
      for (const other of ui.shadow.querySelectorAll('.up-reserve-picker[open]')) {
        if (other!==picker) closeReservationPicker(other);
      }
      const menu=picker.querySelector('.up-reserve-menu');
      if (menu.showPopover && !menu.matches(':popover-open')) menu.showPopover();
      layoutReservationPicker(picker);
      menu.querySelector('[data-reservation-query]')?.focus({preventScroll:true});
    },true);
    const closeOutsideReservationPicker = event => {
      for (const picker of ui.shadow.querySelectorAll('.up-reserve-picker[open]')) {
        if (!event.composedPath().includes(picker)) closeReservationPicker(picker);
      }
    };
    ui.shadow.addEventListener('pointerdown',closeOutsideReservationPicker,true);
    document.addEventListener('pointerdown',event => {
      if (!event.composedPath().includes(ui.shadow.host)) closeOutsideReservationPicker(event);
    },true);
    window.addEventListener('blur',() => {
      for (const picker of ui.shadow.querySelectorAll('.up-reserve-picker[open]')) closeReservationPicker(picker);
    });
    const syncReservationPicker = () => {
      const picker=ui.shadow.querySelector('.up-reserve-picker[open]');
      if (picker) layoutReservationPicker(picker);
    };
    ui.shadow.addEventListener('scroll',syncReservationPicker,true);
    window.addEventListener('resize',syncReservationPicker);
    ui.shadow.addEventListener('keydown',event => {
      const picker = event.target.closest?.('.up-reserve-picker[open]');
      if (!picker || event.key!=='Escape') return;
      event.stopPropagation();
      closeReservationPicker(picker);
      picker.querySelector('summary')?.focus({preventScroll:true});
    });
    applyEmbeddedChrome();
    ui.el.classList.add('open');
    ui.setTab('under', true);
    updateBackBar();
    mounted = true;
    mountIntegratedMine();
    try { window.parent.postMessage({ type: 'pcc-host:ready' }, '*'); } catch {}
  }

  let lastSaveStr = '';
  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (!msg || event.source !== window.parent) return;
    if(msg.type==='pcc-host:reports-result'||msg.type==='pcc-host:calc-result'){
      requests.get(msg.id)?.(msg.data);
      return;
    }
    if (msg.type === 'pcc-host:apply-result') {
      const action = app.underApplying;
      app.underApplying = '';
      app.underApplyingTeam = '';
      if (action === 'search' && applyingSearch) {
        applyingSearch.applying = false;
        applyingSearch.applyOk = !!msg.ok;
        applyingSearch.applyMsg = String(msg.message || (msg.ok ? '已应用队伍与起始层。' : '应用失败。'));
        applyingSearch = null;
      } else if (action === 'day') {
        dayPlanner?.applied(msg);
      } else if (action === 'reserved') {
        app.searchMessage = String(msg.message || (msg.ok ? '已应用队伍与起始层。' : '应用失败。'));
      }
      if (mounted) ui.render(true);
      return;
    }
    if (msg.type !== 'pcc-host:sync') return;
    dayPlanner?.sync(msg);
    void reports?.refresh();
    void calculation?.refresh();
    if (msg.origin) gameOrigin = msg.origin;
    if (msg.appUrl) updateRefScript('pcc-ref-app', msg.appUrl);
    if (msg.langUrl) updateRefScript('pcc-ref-lang', msg.langUrl);
    const previousScope = searchScope(app.save);
    if (typeof msg.saveJson === 'string' && msg.saveJson && msg.saveJson !== lastSaveStr) {
      lastSaveStr = msg.saveJson;
      try { localStorage.setItem('gachamon-save-v1', msg.saveJson); } catch {}
      app.save = PCC.save.read();
      ensureReservationEditor();
      updateHistory(app.save, PCC.now());
      checkBundle();
      if (previousScope !== searchScope(app.save)) {
        void refreshReservationEditor();
        invalidatePredSearch();
        customTargets.clear();
      }
      if (mounted) { ui.invalidate(); ui.render(true); updateBackBar(); }
    } else if (mounted && !app.save && msg.saveJson) {
      try { localStorage.setItem('gachamon-save-v1', msg.saveJson); } catch {}
      app.save = PCC.save.read();
      ensureReservationEditor();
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
