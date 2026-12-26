/* PokeCatch小助手 —— 自选配队模拟（传说、精英、地下通道）。
 * 用户手动挑选自己的宝可梦（或载入当前/已保存队伍），直接用沙盒里的游戏真实引擎重放 N 次。
 * 纯本地计算，只读存档，不改游戏。
 */
(function (root) {
  'use strict';
  const PCC = root.PCC = root.PCC || {};
  const { arr, esc, span, money } = PCC.util;
  const dex = PCC.dex, engine = PCC.engine, store = PCC.store, ui = PCC.ui, H = PCC.html;
  const { tag, typeChip, empty } = H;

  PCC.titles = PCC.titles || {};
  PCC.titles.sim = '自选模拟';

  const st = {
    mode: '',         // 'battle' | 'under'
    key: '',          // 传说/精英挑战键，如 'zone:150' / 'zone:150:e1' / 'roam:243:12' / 'eliteLeague:kanto:1'
    theme: '',        // 地下通道主题键
    from: 1,          // 地下通道出发层
    team: [],         // 自选的宝可梦 uid 列表
    runs: 40,         // 重放次数
    salt: 0,          // 随机种子批次（同种子配对对比不同队伍）
    pairedSeed: true, // 同挑战使用固定种子序列
    noBuffs: false,   // 忽略当前存档里的临时树果 Buff
    adaptive: false,  // 置信区间足够窄时提前结束
    running: false,
    gen: 0,
    error: '',
    battleRes: null,  // { summary, team, runs, cancelled }
    underSims: [],    // [{ floors, lost, ms, money, value, ... }]
    underWant: 0,
    underSimsKey: '', // underSims 对应的 (paired/salt/theme/from/team) 键
    underGoal: 'floors', // 地下深度优化目标：'floors' | 'valueH'
    underAllMons: true,  // 地下深度优化是否包含今日已出场/探险中的宝可梦
    underDeep: null,  // { running, used, budget, team, theme, from, goal, allMons, out, error }
    underExact: null, // { running, runN, theme, from, team, out, error }
    history: {},      // targetKey -> 最近 5 次模拟记录
  };

  let drawQueued = false;
  const redraw = () => { if (drawQueued) return; drawQueued = true; root.setTimeout(() => { drawQueued = false; ui.render(); }, 100); };

  const save = () => PCC.app && PCC.app.save;
  const targetKey = () => (st.mode === 'under' ? 'under:' + st.theme + ':' + st.from : st.key);
  const underRunKey = (team) => (st.pairedSeed ? 'p:' + st.salt : 'r') + ':' + st.theme + ':' + st.from + ':' + arr(team).join(',');
  function underIdentity(s,ids){
    const by=new Map(allMons(s,true).map(m=>[m.uid,m]));
    return JSON.stringify([PCC.parisDay(PCC.now()),s.trainer?.since,st.theme,st.from,ids.map(u=>{
      const m=by.get(u)||{};return [u,m.id,m.level,m.rank,m.shiny,m.taste,m.ban];
    })]);
  }
  function seedFromKey(k, salt) {
    let h = (2166136261 ^ ((salt || 0) >>> 0)) >>> 0;
    const s = String(k || '');
    for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
    return h >>> 0;
  }

  /* ---------- 挑战规格与名称 ---------- */
  function battleSpec(key) {
    const p = String(key || '').split(':');
    if (p[0] === 'zone') return Object.assign({ kind: 'zone', id: +p[1] }, p[2] ? { tier: +p[2].slice(1) } : {});
    if (p[0] === 'roam') return { kind: 'roam', id: +p[1], ch: +p[2] };
    if (p[0] === 'eliteLeague') return { kind: 'eliteLeague', region: p[1], tier: +p[2] };
    return null;
  }
  function battleInfo(key) {
    const spec = battleSpec(key), ov = PCC.battle && PCC.battle.state && PCC.battle.state.ov;
    if (!spec) return { name: key, max: 6, uniqueSpecies: false, retry: true, roam: false };
    if (spec.kind === 'zone') {
      const z = ov && (ov.zones || []).find((x) => x.id === spec.id);
      const name = (z ? z.name : '传说区域 #' + spec.id) + (spec.tier ? ' · 精英第 ' + spec.tier + ' 档' : '');
      return { name, max: 6, uniqueSpecies: !!spec.tier, retry: true, roam: false, teamKey: 'zone:' + spec.id };
    }
    if (spec.kind === 'roam') {
      const r = ov && (ov.roam || []).find((x) => x.id === spec.id);
      const name = (r ? r.name : dex.name(spec.id)) + '（游走传说）';
      return { name, max: 6, uniqueSpecies: false, retry: true, roam: true, teamKey: null };
    }
    const r = ov && (ov.regions || []).find((x) => x.key === spec.region);
    const name = (r ? r.name : spec.region) + '精英联盟 · 第 ' + spec.tier + ' 档';
    return { name, max: 6, uniqueSpecies: true, retry: true, roam: false, teamKey: 'league:' + spec.region };
  }

  /* 收集玩家拥有的宝可梦（地下通道同时包含正在探险中的队员，沙盒 simulate 支持按 uid 取出） */
  function allMons(s, includeAway) {
    const out = [], seen = new Set();
    const push = (m, away) => {
      if (!m || !m.uid || !dex.has(m.id) || seen.has(m.uid)) return;
      seen.add(m.uid);
      out.push(away ? Object.assign({}, m, { _away: true }) : m);
    };
    // 游戏副本从背包名单按 uid 读取队员。寄养中的个体暂时不在名单内。
    arr(s.mons).forEach((m) => push(m, false));
    if (includeAway) {
      arr(s.under && s.under.slots).forEach((slot) => arr(slot && slot.mons).forEach((m) => { if (m && !m.lent) push(m, true); }));
    }
    return out;
  }

  /* 默认载入当前游戏里对应的队伍（或地下通道推荐队） */
  function defaultTeam(s) {
    if (!s) return [];
    const list = allMons(s, st.mode === 'under');
    const by = new Map(list.map((m) => [m.uid, m]));
    if (st.mode === 'under') {
      const ps = PCC.app && PCC.app.predSearch;
      if (ps && ps.theme === st.theme && ps.out && arr(ps.out.team).length) {
        return ps.out.team.filter((u) => by.has(u)).slice(0, PCC.data.under.team);
      }
      const quick = PCC.underground && PCC.underground.quickTeams
        ? PCC.underground.quickTeams(s, PCC.now()).find((x) => x.theme === st.theme)
        : null;
      if (quick && arr(quick.team).length) {
        return quick.team.map((m) => m.uid).filter((u) => by.has(u)).slice(0, PCC.data.under.team);
      }
      return [];
    }
    const info = battleInfo(st.key);
    const raw = info.teamKey ? arr((s.eventTeams || {})[info.teamKey]) : arr(s.team);
    const out=[];
    for(const uid of raw){
      const m=by.get(uid);if(!m||out.some(k=>PCC.autoUp.conflict(m,by.get(k))))continue;
      if(info.uniqueSpecies&&out.some(k=>by.get(k).id===m.id||dex.isLegend(m.id)&&dex.isLegend(by.get(k).id)))continue;
      out.push(uid);if(out.length>=info.max)break;
    }
    return out;
  }

  function openBattle(key) {
    cancel();
    const s = save();
    st.mode = 'battle';
    st.key = key;
    st.error = '';
    st.battleRes = null;
    st.runs = Math.max(10, Math.min(100, +store.settings.simRuns || 40));
    st.team = defaultTeam(s);
    ui.setTab('sim');
  }

  function openUnder(themeKey, fromFloor) {
    cancel();
    const s = save();
    const U = PCC.data.under;
    const u = s ? PCC.underground.analyze(s, PCC.now()) : null;
    const firstBay = u && u.bays.find((b) => b.next);
    st.mode = 'under';
    st.theme = (themeKey && U.themes.some((t) => t.key === themeKey)) ? themeKey : (firstBay ? firstBay.next.key : U.themes[0].key);
    const starts = u && u.ready ? u.quota.starts : [1];
    const reqFrom = +fromFloor || 0;
    const pref = reqFrom > 0 ? reqFrom : (PCC.app && typeof PCC.app.simFrom === 'function' ? PCC.app.simFrom(st.theme) : 1);
    st.from = starts.indexOf(pref) >= 0 ? pref : starts[0] || 1;
    st.error = '';
    st.underSims = [];
    st.underWant = 0;
    st.underSimsKey = '';
    st.underDeep = null;
    st.underExact = null;
    st.runs = Math.max(10, Math.min(80, +store.settings.simRuns || 20));
    st.team = defaultTeam(s);
    ui.setTab('sim');
  }

  function cancel() {
    if (!st.running) return;
    st.gen++;
    st.running = false;
    if (st.underDeep) st.underDeep.running = false;
    if (st.underExact) st.underExact.running = false;
    try { Promise.resolve(engine.call('cancel', { tag: 'sim' })).catch(() => {}); } catch (e) { /* ignore */ }
    ui.render(true);
  }

  /* ---------- 运行模拟 ---------- */
  async function runSim() {
    const s = save();
    if (!s || st.running) return;
    if (!engine.supported) { st.error = '当前环境没有实战引擎，无法模拟。'; ui.render(true); return; }
    const list = allMons(s, st.mode === 'under');
    const by = new Map(list.map((m) => [m.uid, m]));
    st.team = st.team.filter((u) => by.has(u));

    if (st.mode === 'under') {
      const need = PCC.data.under.team;
      if (st.team.length !== need) { st.error = '地下通道需要选满 ' + need + ' 只宝可梦才能模拟。'; ui.render(true); return; }
    } else {
      if (!st.team.length) { st.error = '请至少选择 1 只宝可梦。'; ui.render(true); return; }
    }

    const gen = ++st.gen;
    const snapTeam = st.team.slice();
    const runs = st.runs;
    st.running = true;
    st.error = '';
    if (st.mode === 'under') { st.underSims = []; st.underWant = runs; st.underSimsKey = underRunKey(snapTeam); st.underDeep = null; }
    else st.battleRes = { summary: null, team: snapTeam, runs, cancelled: false };
    ui.render(true);

    try {
      await engine.ensure();
      if (gen !== st.gen) return;
      await engine.sync();
      if (gen !== st.gen) return;

      if (st.mode === 'under') {
        const out = await engine.call('simulate', {
          uids: snapTeam, theme: st.theme, from: st.from, runs, at: st.pairedSeed ? 0 : null, salt: st.salt, tag: 'sim',
        }, (r) => {
          if (gen !== st.gen) return;
          st.underSims.push(r);
          redraw();
        });
        if (gen !== st.gen) return;
        if (out && !out.cancelled && st.underSims.length) {
          pushHistory(targetKey(), {
            mode: 'under',
            paired: st.pairedSeed ? st.salt + 1 : 0,
            team: snapTeam.map((u) => brief(by.get(u))).filter(Boolean),
            stats: underSummary(st.underSims),
          });
        }
      } else {
        const spec = Object.assign({}, battleSpec(st.key), { team: snapTeam });
        const out = await engine.call('battleRun', {
          spec, runs, fast: PCC.battleFast ? PCC.battleFast() : true, tag: 'sim',
          seed: st.pairedSeed ? seedFromKey(st.key, st.salt) : null,
          noBuffs: !!st.noBuffs,
          adaptive: !!st.adaptive,
        }, (summary) => {
          if (gen !== st.gen) return;
          st.battleRes = { summary, team: snapTeam, runs, cancelled: false };
          redraw();
        });
        if (gen !== st.gen) return;
        st.battleRes = { summary: out.summary, team: snapTeam, runs, cancelled: !!out.cancelled, early: !!out.early };
        if (out && !out.cancelled && out.summary && out.summary.n) {
          pushHistory(targetKey(), {
            mode: 'battle',
            paired: st.pairedSeed ? st.salt + 1 : 0,
            noBuffs: !!st.noBuffs,
            team: snapTeam.map((u) => brief(by.get(u))).filter(Boolean),
            summary: out.summary,
          });
        }
      }
    } catch (e) {
      if (gen === st.gen) st.error = String((e && e.message) || e);
    } finally {
      if (gen === st.gen) { st.running = false; ui.render(true); }
    }
  }

  /* ---------- 地下通道自选：本地模拟下一趟 ---------- */
  async function runUnderExact(compare=false) {
    const s = save();
    if (!s || st.running || st.mode !== 'under') return;
    if (!engine.supported) { st.error = '当前环境没有实战引擎，无法本地模拟。'; ui.render(true); return; }
    const list = allMons(s, true);
    const by = new Map(list.map((m) => [m.uid, m]));
    st.team = st.team.filter((u) => by.has(u));
    const need = PCC.data.under.team;
    if (st.team.length !== need) { st.error = '地下通道需要选满 ' + need + ' 只宝可梦才能本地模拟。'; ui.render(true); return; }

    const gen = ++st.gen;
    const snapTeam = st.team.slice();
    const runN = PCC.underground.nextRunIndex(s) + Math.max(0, Math.min(29, Math.floor(+store.settings.underPredOffset || 0)));
    st.running = true;
    st.error = '';
    st.underExact = { running: true, compare, key:underIdentity(s,snapTeam), count:PCC.floorReview.count(), runN, theme: st.theme, from: st.from, team: snapTeam, out: null, error: '' };
    ui.render(true);
    try {
      await engine.ensure();
      if (gen !== st.gen) return;
      await engine.sync();
      if (gen !== st.gen) return;
      const out = await engine.call(compare?'underCompare':'underExact', { count:st.underExact.count,pool:PCC.floorReview.workers(),uids:snapTeam, theme:st.theme, from:st.from, runN,tag:'sim',poolCount:PCC.floorReview.workers(),reviewCount:st.underExact.count },p=>{
        if(gen===st.gen&&st.underExact){st.underExact.progress=p.used;st.underExact.total=p.total;redraw();}
      });
      if (gen !== st.gen) return;
      st.underExact.out = out;
    } catch (e) {
      if (gen !== st.gen) return;
      st.underExact.error = e.message || String(e);
    } finally {
      if (gen === st.gen) {
        st.running = false;
        if (st.underExact) st.underExact.running = false;
        ui.render(true);
      }
    }
  }

  /* ---------- 地下通道自选：深度优化 ---------- */
  async function runUnderDeep() {
    const s = save();
    if (!s || st.running || st.mode !== 'under') return;
    if (!engine.supported) { st.error = '当前环境没有实战引擎，无法深度优化。'; ui.render(true); return; }
    const list = allMons(s, true);
    const by = new Map(list.map((m) => [m.uid, m]));
    st.team = st.team.filter((u) => by.has(u));
    const need = PCC.data.under.team;
    if (st.team.length !== need) { st.error = '地下通道需要选满 ' + need + ' 只宝可梦作为基准才能深度优化。'; ui.render(true); return; }

    const gen = ++st.gen;
    const snapTeam = st.team.slice();
    const budget = st.runs;
    const salt = st.pairedSeed ? st.salt : 0;
    const reuseRuns = st.pairedSeed && st.underSimsKey === underRunKey(snapTeam)
      ? st.underSims.filter((r) => r && r.k != null && r.k < budget)
      : [];
    const u = PCC.underground.analyze(s, PCC.now());
    const q = u && u.ready ? u.quota : { starts: [st.from || 1], left: 1, slotsMax: 1, resetAt: PCC.now() + 86400000 };
    const deep = st.underDeep = {
      running: true, used: 0, budget, team: snapTeam, theme: st.theme, from: st.from,
      goal: st.underGoal, allMons: !!st.underAllMons, out: null, error: '',
    };
    st.running = true;
    st.error = '';
    ui.render(true);

    try {
      await engine.ensure();
      if (gen !== st.gen) return;
      await engine.sync();
      if (gen !== st.gen) return;

      const out = await engine.call('underSearch', {
        theme: st.theme,
        from: st.from,
        starts: q.starts,
        exclude: [],
        budget,
        salt,
        goal: st.underGoal,
        allMons: !!st.underAllMons,
        allowAnyInc: true,
        tag: 'sim',
        incumbent: { team: snapTeam, runs: reuseRuns },
        left: q.left,
        slots: q.slotsMax,
        minutesLeft: Math.max(1, (q.resetAt - PCC.now()) / 60000),
        pool: PCC.preselect ? PCC.preselect.underPool(st.theme, s) : [],
      }, (p) => {
        if (gen !== st.gen) return;
        if (p && p.used != null) { deep.used = p.used; redraw(); }
      });
      if (gen !== st.gen) return;
      deep.out = out;
      deep.used = out.used;
      deep.running = false;
      if (out.cancelled) {
        deep.error = '已取消（用了 ' + out.used + ' / ' + budget + ' 次）';
      } else if (out.finals && !out.keep && out.finals.chAll) {
        const ch = out.finals.chAll;
        const hrs = ch.ms > 0 ? ch.ms / 3600000 : 0;
        pushHistory(targetKey(), {
          mode: 'under',
          deep: true,
          paired: st.pairedSeed ? st.salt + 1 : 0,
          team: out.finals.challenger.map((u0) => brief(by.get(u0))).filter(Boolean),
          stats: {
            n: ch.n, mean: ch.mean, median: ch.median, p10: ch.p10, p90: ch.p90,
            min: ch.worst, max: ch.best, ms: ch.ms, clear: ch.clear,
            moneyAvg: ch.money || 0, valueAvg: ch.value || 0,
            perHour: hrs > 0 ? ch.mean / hrs : 0, valueH: hrs > 0 ? (ch.value || 0) / hrs : 0,
          },
        });
      }
    } catch (e) {
      if (gen === st.gen) {
        const msg = String((e && e.message) || e);
        deep.error = msg;
        st.error = msg;
      }
    } finally {
      if (gen === st.gen) {
        deep.running = false;
        st.running = false;
        ui.render(true);
      }
    }
  }

  const brief = (m) => (m ? { id: m.id, level: m.level, rank: Math.floor(m.rank || 0), shiny: !!m.shiny } : null);
  function pushHistory(k, entry) {
    const arr0 = st.history[k] || [];
    arr0.unshift(entry);
    st.history[k] = arr0.slice(0, 5);
  }

  /* ---------- 结果格式化 ---------- */
  const pctText = (x) => (x >= 0.995 ? '100%' : x <= 0 ? '0%' : x < 0.01 ? '<1%' : Math.round(x * 100) + '%');
  const rangeText = (s) => (s && typeof s.lo === 'number' ? (s.wins === 0 ? '不到 ' + pctText(s.hi) : s.wins === s.n ? '至少 ' + pctText(s.lo) : '约 ' + Math.round(s.lo * 100) + '–' + Math.round(s.hi * 100) + '%') : '');
  const WHERE = { route: '路上', trainers: '道馆训练家', leader: '馆主', wild: '路上的野生宝可梦', boss: 'Boss', timeout: '没打完', unavailable: '进不去' };

  function battleResultHtml(s, info, running) {
    if (!s || !s.n) return running ? '<div class="meta">正在重放…</div>' : '';
    const v = s.win >= 0.6 ? ['轻松', 'ok'] : s.win >= 0.25 ? ['可以打', 'warn'] : ['困难', 'bad'];
    let h = '<div class="bar' + (s.win >= 0.6 ? ' done' : '') + '"><i style="width:' + Math.round(s.win * 100) + '%"></i></div>' +
      '<div class="title"><span>胜率 ' + pctText(s.win) + '</span>' + tag(v[0], v[1]) + '<span class="sp"></span><small>' + esc(rangeText(s)) + ' · ' + s.n + ' 次重放' + (running ? '…' : '') + '</small></div>';
    const fails = Object.keys(s.where || {}).map((w) => (WHERE[w] || w) + ' ' + s.where[w] + ' 次');
    if (fails.length) h += '<div class="meta">输在：' + esc(fails.join(' · ')) + (s.leaders ? '（' + esc(Object.keys(s.leaders).map((n) => n + ' ' + s.leaders[n]).join('、')) + '）' : '') + '</div>';
    const msN = s.msN || 0;
    const avgT = msN >= 3 && s.ms ? span(s.ms) : '—';
    const minT = msN >= 3 && s.minMs ? span(s.minMs) : '—';
    h += '<div class="meta">场均耗时 ' + esc(avgT) + ' · 最短一场 ' + esc(minT) + '</div>';
    const bits = [];
    if (typeof s.member === 'number' && s.win < 1) bits.push('平均打到第 ' + s.member.toFixed(1) + ' 位');
    if (typeof s.dealt === 'number' && s.win < 1) bits.push('平均打掉 Boss ' + pctText(s.dealt) + ' 的血');
    if (bits.length) h += '<div class="meta">' + esc(bits.join(' · ')) + '</div>';
    if (s.cap > 0 && s.win > 0) {
      const tries = 1 / (s.win * s.cap);
      h += '<div class="meta">捕获率 ' + (s.cap * 100).toFixed(1) + '% → 平均要' + (info.roam ? '遇到' : '进') + ' <b>' + Math.round(tries) + '</b> 次' + (s.ms ? '，约 ' + esc(span(tries * s.ms)) : '') + '</div>';
    }
    return h;
  }

  function underSummary(runs) {
    if (!runs || !runs.length) return null;
    const f = runs.map((r) => r.floors).sort((a, b) => a - b);
    const n = f.length;
    const at = (p) => f[Math.min(n - 1, Math.max(0, Math.round(p * (n - 1))))];
    const mean = f.reduce((a, b) => a + b, 0) / n;
    const ms = runs.reduce((a, r) => a + (r.ms || 0), 0) / n;
    const hrs = ms > 0 ? ms / 3600000 : 0;
    const moneyAvg = runs.reduce((a, r) => a + (r.money || 0), 0) / n;
    const valueAvg = runs.reduce((a, r) => a + (r.value || 0), 0) / n;
    const guard = runs.filter((r) => r.lost === 'guard').length / n;
    const clear = runs.filter((r) => !r.lost).length / n;
    return { n, mean, median: at(0.5), p10: at(0.1), p90: at(0.9), min: f[0], max: f[n - 1], ms, guard, clear,
      moneyAvg, valueAvg, perHour: hrs > 0 ? mean / hrs : 0, valueH: hrs > 0 ? valueAvg / hrs : 0 };
  }

  function underResultHtml(sims, want, running) {
    const x = underSummary(sims);
    if (!x) return running ? '<div class="meta">正在重放…</div>' : '';
    const pct = Math.max(0, Math.min(100, Math.round(100 * x.median / PCC.data.under.floors)));
    let h = '<div class="bar' + (x.clear >= 0.5 ? ' done' : '') + '"><i style="width:' + pct + '%"></i></div>' +
      '<div class="title"><span>中位 <b>' + x.median + '</b> 层（均 ' + x.mean.toFixed(1) + '）</span>' +
      (x.clear >= 0.5 ? tag('多半通关', 'ok') : '') + '<span class="sp"></span><small>' + x.n + (running ? ' / ' + want + '…' : ' 次重放') + '</small></div>';
    h += '<div class="meta">10–90 分位 ' + x.p10 + '–' + x.p90 + ' 层 · 最低 ' + x.min + ' / 最高 ' + x.max + ' · 约 ' + esc(span(x.ms)) + '</div>';
    h += '<div class="meta">通关 ' + Math.round(x.clear * 100) + '% · 止步守卫 ' + Math.round(x.guard * 100) + '% · 每小时推进 ' + x.perHour.toFixed(1) + ' 层</div>';
    h += '<div class="meta">场均金币 ₽ ' + money(Math.round(x.moneyAvg)) + ' · 场均折算收益 ₽ ' + money(Math.round(x.valueAvg)) + '（每小时 ₽ ' + money(Math.round(x.valueH)) + '）</div>';
    return h;
  }

  const distText = (x) => '中位 ' + x.median + ' 层（10–90 分位 ' + x.p10 + '–' + x.p90 + '，最差 ' + x.worst + '）· 走完 ' + Math.round(x.clear * 100) + '% · 约 ' + span(x.ms) + ' · ' + x.n + ' 次';
  function underDeepHtml(d, by) {
    if (!d) return '';
    if (d.running) {
      const pct = d.budget > 0 ? Math.min(100, Math.round(100 * d.used / d.budget)) : 0;
      return '<div class="bar"><i style="width:' + pct + '%"></i></div>' +
        '<div class="meta">深度优化中：已用 ' + d.used + ' / ' + d.budget + ' 次重放…</div>';
    }
    if (d.error && !d.out) return '<div class="note bad">深度优化没算完：' + esc(d.error) + '</div>';
    const o = d.out;
    if (!o) return '';
    const monOf = (uid) => brief(by.get(uid));
    const P = o.plan || {};
    let h = '<div class="meta">深度优化（' + (o.goal === 'valueH' ? '按每小时收益' : '按平均层数') + '）：共 ' + o.used + ' / ' + o.budget + ' 次重放' +
      (P.M ? '（复赛 ' + P.M + ' 组各 ' + P.s2 + ' 次，决赛 ' + (o.finals ? o.finals.n : P.nF) + ' 对' + (P.nS ? '，别的起点 ' + P.nS + ' 次' : '') + '）' : '') +
      ' · 候选 ' + o.candidates + ' 只、' + o.trios + ' 组' + (d.error ? ' · ' + esc(d.error) : '') + '</div>';
    if (!o.finals) return h + '<div class="meta">' + esc(o.why || '') + '</div>';
    const f = o.finals;
    if (o.keep) {
      h += '<div class="meta">' + esc(o.why) + '。</div>';
    } else {
      h += '<div class="note ok"><b>更好的组合</b>：' + esc(o.why) + H.monCards(f.challenger.map(monOf).filter(Boolean)) +
        '<div class="acts"><button class="btn small main" data-act="sim-apply-deep" type="button">采用此队</button>' +
        (o.pick && o.pick !== st.from ? '<button class="btn small" data-act="sim-apply-deep" data-from="' + o.pick + '" type="button">采用此队并切至第 ' + o.pick + ' 层</button>' : '') +
        '</div></div>';
    }
    const finDist = o.keep ? f.incAll : f.chAll;
    if (finDist) h += '<div class="meta">' + (o.keep ? '现队伍' : '新组合') + '在决赛新种子上：' + esc(distText(finDist)) + '</div>';
    if (o.starts && o.starts.length) {
      const gNames = (PCC.data.geodeNames || ['普通晶洞', '少见晶洞', '稀有晶洞', '传说晶洞', '至尊晶洞']).map((x) => x.replace('晶洞', ''));
      const expOf = (r) => {
        if (!Array.isArray(r.geodes)) return '';
        const gs = r.geodes.map((n, t) => (n >= 0.005 ? esc(gNames[t]) + ' ' + n.toFixed(2) : '')).filter(Boolean);
        const parts = [];
        if (gs.length) parts.push('期望晶洞 ' + gs.join(' / '));
        if (r.shards > 0) parts.push('碎片 ' + r.shards.toFixed(1));
        if (r.fossils >= 0.01) parts.push('化石 ' + r.fossils.toFixed(2));
        return parts.length ? '<br><small>' + parts.join(' · ') + '</small>' : '';
      };
      h += '<ul class="rows">' + o.starts.map((r) => '<li><span class="n">第 ' + r.from + ' 层</span><span class="m">' + esc(distText(r)) +
        '<br><small>每小时推进 ' + r.perHour.toFixed(1) + ' 层 · 每小时 ₽ ' + money(Math.round(r.valueH)) +
        ' · 今天还能派 ' + r.trips + ' 趟</small>' + expOf(r) + '</span>' +
        (r.from === o.pick ? tag('推荐起点', 'gold') : '') +
        (r.from !== st.from ? '<button class="btn small" data-act="sim-set-from" data-from="' + r.from + '" type="button" style="margin-left:4px">切到此层</button>' : '') +
        '</li>').join('') + '</ul>';
    }
    if (o.waitFor && o.waitFor.length) {
      h += '<div class="meta">提示：推荐队伍中有 ' + o.waitFor.length + ' 只当前正在探险中（' +
        esc(o.waitFor.map((w) => dex.name(w.id)).join('、')) + '）。</div>';
    }
    return h;
  }

  function historyHtml(k) {
    const list = st.history[k] || [];
    if (!list.length) return '';
    return '<details data-keep="sim-hist"><summary>本次模拟记录（' + list.length + ' 组对比）</summary><div class="card flat"><ul class="rows">' +
      list.map((r, i) => {
        const badge = (r.deep ? ' · 深度优化' : '') + (r.paired ? ' · 同种子#' + r.paired : '') + (r.noBuffs ? ' · 无Buff' : '');
        const stat = r.mode === 'under'
          ? '中位 <b>' + r.stats.median + '</b> 层（均 ' + r.stats.mean.toFixed(1) + '，' + r.stats.p10 + '–' + r.stats.p90 + '）· 每小时 ₽ ' + money(Math.round(r.stats.valueH)) + esc(badge)
          : '胜率 <b>' + pctText(r.summary.win) + '</b>（' + r.summary.n + ' 次）' + (r.summary.msN >= 3 && r.summary.ms ? ' · 场均 ' + esc(span(r.summary.ms)) : '') + esc(badge);
        return '<li><span class="n">#' + (i + 1) + '</span><span class="m">' + stat + H.monCards(r.team, 'mini') + '</span></li>';
      }).join('') + '</ul></div></details>';
  }

  /* ---------- 视图渲染 ---------- */
  PCC.views.sim = function () {
    const s = save();
    if (!s) return H.noSave();
    if (!st.mode) return empty('从「传说」「精英」或「地下通道」点「自选模拟」进入。');

    const isUnder = st.mode === 'under';
    const U = PCC.data.under;
    const u = isUnder ? PCC.underground.analyze(s, PCC.now()) : null;
    const info = isUnder ? null : battleInfo(st.key);
    const maxTeam = isUnder ? U.team : info.max;
    const list = allMons(s, isUnder);
    const by = new Map(list.map((m) => [m.uid, m]));
    const picked = st.team.filter((u0) => by.has(u0));
    if (picked.length !== st.team.length) st.team = picked;
    if(isUnder && st.underExact && !st.underExact.running && st.underExact.key!==underIdentity(s,picked))st.underExact=null;

    let h = '<div class="card">';
    if (isUnder) {
      const theme = U.themes.find((t) => t.key === st.theme) || U.themes[0];
      const starts = u && u.ready ? u.quota.starts : [1];
      if (starts.indexOf(st.from) < 0) st.from = starts[0] || 1;
      h += '<div class="title"><span>地下通道 · 自选模拟</span>' + theme.types.map(typeChip).join('') + '<span class="sp"></span><small>' + picked.length + ' / ' + maxTeam + '</small></div>';
      h += '<div class="line"><span>主题</span><span><select data-sim="theme">' + U.themes.map((t) => '<option value="' + t.key + '"' + (t.key === st.theme ? ' selected' : '') + '>' + esc(t.name) + '</option>').join('') + '</select></span></div>';
      if (starts.length > 1) {
        h += '<div class="line"><span>出发层</span><span><select data-sim="from">' + starts.map((f) => '<option value="' + f + '"' + (f === st.from ? ' selected' : '') + '>第 ' + f + ' 层</option>').join('') + '</select></span></div>';
      }
    } else {
      h += '<div class="title"><span>' + esc(info.name) + '</span><span class="sp"></span><small>' + picked.length + ' / ' + maxTeam + '</small></div>';
      if (info.uniqueSpecies) h += '<div class="meta">每种限一只，超级形态最多一只，传说与幻之宝可梦合计最多一只。</div>';
    }

    // 已选队伍（支持调整顺序与移出）
    if (picked.length) {
      h += '<div class="picked">' + picked.map((uid, idx) => {
        const m = by.get(uid);
        return '<span style="display:inline-flex;align-items:center;gap:2px">' +
          (idx > 0 ? '<button type="button" data-act="sim-move" data-idx="' + idx + '" data-dir="-1" title="往前移" style="padding:2px 5px">←</button>' : '') +
          '<button type="button" data-act="sim-toggle" data-uid="' + esc(uid) + '" title="点一下移出">' +
          '<small>' + (idx + 1) + '.</small>' + H.spr(m.id, m.shiny) + esc(dex.name(m.id)) + ' <small>Lv' + m.level + '</small></button>' +
          (idx < picked.length - 1 ? '<button type="button" data-act="sim-move" data-idx="' + idx + '" data-dir="1" title="往后移" style="padding:2px 5px">→</button>' : '') +
          '</span>';
      }).join('') + '</div>';
    } else {
      h += '<div class="meta" style="margin:6px 0 0">还没选宝可梦，在下方点选加入队伍。</div>';
    }

    // 快捷载入与模拟选项
    const savedTeams = arr(store.get('teams'));
    const runsOpts = isUnder ? [10, 20, 40, 60, 80] : info.uniqueSpecies?[20,40,60,100,128,512,1024]:[20,40,60,100];
    if (runsOpts.indexOf(st.runs) < 0) st.runs = runsOpts[1];
    if (!isUnder) {
      h += '<div class="line" style="margin-top:6px"><span>重放次数</span><span><select data-sim="runs">' +
        runsOpts.map((n) => '<option value="' + n + '"' + (st.runs === n ? ' selected' : '') + '>' + n + ' 次</option>').join('') + '</select></span></div>';
      h += '<div class="line"><span>同种子配对对比</span><span><label style="display:inline-flex;align-items:center;gap:4px"><input type="checkbox" data-sim="paired"' + (st.pairedSeed ? ' checked' : '') + (st.running ? ' disabled' : '') + '> 批次 #' + (st.salt + 1) + '</label> <button class="btn small" data-act="sim-reseed" type="button"' + (st.running || !st.pairedSeed ? ' disabled' : '') + '>换一批种子</button></span></div>';
      h += '<div class="line"><span>模拟选项</span><span style="display:inline-flex;gap:10px;flex-wrap:wrap">' +
        '<label style="display:inline-flex;align-items:center;gap:4px"><input type="checkbox" data-sim="noBuffs"' + (st.noBuffs ? ' checked' : '') + (st.running ? ' disabled' : '') + '> 忽略树果Buff</label>' +
        '<label style="display:inline-flex;align-items:center;gap:4px"><input type="checkbox" data-sim="adaptive"' + (st.adaptive ? ' checked' : '') + (st.running ? ' disabled' : '') + '> 区间稳定早停</label>' +
        '</span></div>';
    }

    if (savedTeams.length) {
      h += '<div class="line"><span>载入已保存队伍</span><span><select data-pick="sim-saved">' +
        savedTeams.map((t, i) => '<option value="' + i + '">' + esc(t.name || '队伍 ' + (i + 1)) + '（' + arr(t.uids).length + ' 只）</option>').join('') +
        '</select> <button class="btn small" data-act="sim-load-saved" type="button"' + (st.running ? ' disabled' : '') + '>载入</button></span></div>';
    }

    if(isUnder)h+=PCC.floorReview.controls(st.running?' disabled':'');
    const canRun = !st.running && (isUnder ? picked.length === maxTeam : picked.length >= 1);
    const nextN = isUnder && PCC.underground && PCC.underground.nextRunIndex
      ? PCC.underground.nextRunIndex(s) + Math.max(0, Math.min(29, Math.floor(+store.settings.underPredOffset || 0)))
      : 0;
    h += '<div class="acts">' +
      (st.running
        ? '<button class="btn small" data-act="sim-cancel" type="button">取消</button>'
        : isUnder
          ? '<button class="btn small main" data-act="sim-under-exact" type="button"' + (canRun ? '' : ' disabled') + ' title="使用本地探险序号 #' + nextN + '，模拟层数、耗时、对手和奖励。队伍或出发顺序变化后需重新计算">复核层数 · ' + PCC.floorReview.count() + ' 次</button>'
          : '<button class="btn small main" data-act="sim-run" type="button"' + (canRun ? '' : ' disabled') + '>开始模拟</button>') +
      (isUnder&&!st.running?'<button class="btn small" data-act="sim-under-compare" type="button"'+(canRun?'':' disabled')+'>对比全部起点</button>':'')+
      '<button class="btn small" data-act="sim-load-cur" type="button"' + (st.running ? ' disabled' : '') + '>' + (isUnder ? '载入推荐队' : '载入当前队') + '</button>' +
      (!isUnder&&info.uniqueSpecies&&!st.running?
        (PCC.battle.recommend53(st.key,s)?'<button type="button" class="btn small" data-act="sim-recommended53">载入配队结果</button>':'')+
        (picked.length?'<button type="button" class="btn small" data-act="sim-include53">加入精英候选</button>':''):'')+
      (picked.length ? '<button class="btn small" data-act="sim-clear"  type="button"' + (st.running ? ' disabled' : '') + '>清空</button>' : '') +
      '</div>';

    if (isUnder) {
      h += '<details data-keep="sim-under-adv" style="margin-top:8px"><summary>随机模拟与深度优化（高级）</summary>' +
        '<div class="line" style="margin-top:4px"><span>重放次数</span><span><select data-sim="runs">' +
          runsOpts.map((n) => '<option value="' + n + '"' + (st.runs === n ? ' selected' : '') + '>' + n + ' 次</option>').join('') + '</select></span></div>' +
        '<div class="line"><span>同种子配对对比</span><span><label style="display:inline-flex;align-items:center;gap:4px"><input type="checkbox" data-sim="paired"' + (st.pairedSeed ? ' checked' : '') + (st.running ? ' disabled' : '') + '> 批次 #' + (st.salt + 1) + '</label> <button class="btn small" data-act="sim-reseed" type="button"' + (st.running || !st.pairedSeed ? ' disabled' : '') + '>换一批种子</button></span></div>' +
        '<div class="line"><span>深度优化选项</span><span style="display:inline-flex;gap:8px;flex-wrap:wrap;align-items:center">' +
          '<select data-sim="underGoal"' + (st.running ? ' disabled' : '') + '>' +
          '<option value="floors"' + (st.underGoal !== 'valueH' ? ' selected' : '') + '>按平均层数</option>' +
          '<option value="valueH"' + (st.underGoal === 'valueH' ? ' selected' : '') + '>按每小时收益</option>' +
          '</select>' +
          '<label style="display:inline-flex;align-items:center;gap:4px"><input type="checkbox" data-sim="underAllMons"' + (st.underAllMons ? ' checked' : '') + (st.running ? ' disabled' : '') + '> 含已出场/探险中</label>' +
        '</span></div>' +
        '<div class="acts" style="margin-top:6px">' +
          '<button class="btn small" data-act="sim-run" type="button"' + (canRun ? '' : ' disabled') + '>随机模拟（' + st.runs + ' 次）</button>' +
          '<button class="btn small" data-act="sim-under-deep" type="button"' + (canRun ? '' : ' disabled') + ' title="以当前自选队伍为基准，用 ' + st.runs + ' 次重放寻找更优组合并比较各出发层">深度优化（' + st.runs + ' 次）</button>' +
        '</div></details>';
    }

    if (st.error) h += '<div class="note bad" style="margin-top:8px">' + esc(st.error) + '</div>';
    if (isUnder && st.underExact) {
      if (st.underExact.running) h += '<div class="meta" style="margin-top:8px">'+(st.underExact.compare?'正在比较同队起点':'正在独立复核层数')+' · ' + (st.underExact.progress||0) + ' / '+(st.underExact.total||st.underExact.count)+' 次</div>';
      else if (st.underExact.error) h += '<div class="note bad" style="margin-top:8px">本地模拟失败：' + esc(st.underExact.error) + '</div>';
      else if (st.underExact.compare && st.underExact.out) h+=PCC.floorReview.compare(st.underExact.out,'sim');
      else if (st.underExact.out && H.exactUnderHtml) h += '<div style="margin-top:8px">' + H.exactUnderHtml(st.underExact.out, s) + '</div>';
    }
    const deepRunning = !!(isUnder && st.underDeep && st.underDeep.running);
    const exactRunning = !!(isUnder && st.underExact && st.underExact.running);
    if (isUnder && (st.underSims.length || (st.running && !deepRunning && !exactRunning))) {
      h += '<div style="margin-top:8px">' + underResultHtml(st.underSims, st.underWant, st.running && !deepRunning && !exactRunning) + '</div>';
    } else if (!isUnder && (st.battleRes || st.running)) {
      h += '<div style="margin-top:8px">' + battleResultHtml(st.battleRes && st.battleRes.summary, info, st.running) + '</div>';
    }
    if (isUnder && st.underDeep) {
      h += '<div style="margin-top:8px">' + underDeepHtml(st.underDeep, by) + '</div>';
    }
    h += '</div>';

    h += historyHtml(targetKey());

    // 宝可梦挑选列表
    const q = PCC.pick.q('sim');
    const usedToday = isUnder && u && u.ready ? u.quota.used : {};
    h += PCC.pick.input('sim');
    const sorted = list.filter((m) => PCC.pick.match(m.id, q))
      .sort((a, b) => (PCC.pick.rank(a.id, q) - PCC.pick.rank(b.id, q)) || (b.level - a.level) || ((b.rank || 0) - (a.rank || 0)) || (dex.num(a.id) - dex.num(b.id)));
    h += H.picks(sorted.map((m) => {
      const i = picked.indexOf(m.uid);
      const flags = [];
      if (m._away) flags.push('探险中');
      else if (usedToday[m.uid]) flags.push('今日已出场');
      return H.pick({
        act: 'data-act="sim-toggle" data-uid="' + esc(m.uid) + '"',
        on: i >= 0,
        n: i >= 0 ? i + 1 : 0,
        img: H.spr(m.id, m.shiny),
        name: (m.shiny ? '✨' : '') + esc(dex.name(m.id)),
        sub: dex.no(m.id) + ' · Lv' + m.level + (m.rank ? ' · ★' + Math.floor(m.rank) : '') + (flags.length ? ' · ' + flags.join('/') : ''),
      });
    }), false, '没有符合的宝可梦。');
    return h;
  };

  /* ---------- 交互 ---------- */
  function toggleMon(uid) {
    if (st.running) return;
    const s = save();
    if (!s) return;
    const isUnder = st.mode === 'under';
    const info = isUnder ? null : battleInfo(st.key);
    const max = isUnder ? PCC.data.under.team : info.max;
    const list = allMons(s, isUnder);
    const by = new Map(list.map((m) => [m.uid, m]));
    const cur = st.team.filter((u) => by.has(u));
    if (cur.indexOf(uid) >= 0) {
      st.team = cur.filter((u) => u !== uid);
      st.error = '';
      ui.render(true);
      return;
    }
    if (cur.length >= max) {
      ui.toast({ key: 'sim', title: '已经选满 ' + max + ' 只了', text: '先点上方已选队员移出一只。' });
      return;
    }
    const m = by.get(uid);
    if (!m) return;
    if (dex.isMega(m.id) && cur.some(u => dex.isMega(by.get(u)?.id))) {
      ui.toast({ key: 'sim', title: '同队只能有一只超级形态', text: '请先换下已选的超级形态。' });
      return;
    }
    if (isUnder) {
      const being = (m.shiny ? 'shiny:' : 'mon:') + m.id;
      if (cur.some((u) => { const x = by.get(u); return x && ((x.shiny ? 'shiny:' : 'mon:') + x.id) === being; })) {
        ui.toast({ key: 'sim', title: '地下通道不能带重复宝可梦', text: '同一种普通/异色只能带一只。' });
        return;
      }
    } else if (info.uniqueSpecies) {
      if(dex.isLegend(m.id)&&cur.some(k=>dex.isLegend(by.get(k)?.id))){
        ui.toast({key:'sim',title:'精英挑战最多一只传说或幻之宝可梦',text:'精英联盟也适用，请先移出原有成员。'});return;
      }
      if (cur.some((u) => { const x = by.get(u); return x && x.id === m.id; })) {
        ui.toast({ key: 'sim', title: '精英挑战不能带同种宝可梦', text: '每个种类只能带一只。' });
        return;
      }
    }
    st.team = cur.concat([uid]);
    st.error = '';
    ui.render(true);
  }

  Object.assign(ui.actions, {
    'sim-open': (d) => openBattle(d.key),
    'sim-under-open': (d) => openUnder(d.theme || '', +d.from || 0),
    'sim-toggle': (d) => toggleMon(d.uid),
    'sim-move': (d) => {
      if (st.running) return;
      const i = +d.idx, j = i + (+d.dir);
      if (i >= 0 && j >= 0 && i < st.team.length && j < st.team.length) {
        const t = st.team.slice();
        const tmp = t[i]; t[i] = t[j]; t[j] = tmp;
        st.team = t;
        ui.render(true);
      }
    },
    'sim-clear': () => { if (!st.running) { st.team = []; st.error = ''; ui.render(true); } },
    'sim-recommended53':()=>{
      if(st.running||st.mode!=='battle')return;
      const team=PCC.battle.recommend53(st.key,save());
      if(team){st.team=team;st.battleRes=null;st.error='';ui.render(true);}
    },
    'sim-include53':()=>{
      if(st.running||st.mode!=='battle')return;
      if(PCC.battle.include53(save(),st.key,st.team))ui.setTab('elite');
      else{st.error='请等精英计算或编队结束。';ui.render(true);}
    },
    'sim-load-cur': () => {
      if (st.running) return;
      st.team = defaultTeam(save());
      st.error = st.team.length ? '' : (st.mode === 'under' ? '没有可载入的推荐队，请手动选择或先在「本地预测」里点模拟搜队。' : '当前没有对应的队伍。');
      ui.render(true);
    },
    'sim-load-saved': () => {
      if (st.running) return;
      const s = save();
      const sel = ui.shadow && ui.shadow.querySelector('[data-pick="sim-saved"]');
      const idx = sel ? +sel.value : 0;
      const saved = arr(store.get('teams'))[idx];
      if (!s || !saved) return;
      const isUnder = st.mode === 'under';
      const info = isUnder ? null : battleInfo(st.key);
      const max = isUnder ? PCC.data.under.team : info.max;
      const by = new Map(allMons(s, isUnder).map((m) => [m.uid, m]));
      const out = [], seen = new Set();
      for (const u of arr(saved.uids)) {
        const m = by.get(u);
        if (!m) continue;
        const k = isUnder ? (m.shiny ? 'shiny:' : 'mon:') + m.id : info.uniqueSpecies ? String(m.id) : u;
        if(seen.has(k)||out.some(t=>PCC.autoUp.conflict(m,by.get(t))))continue;
        if(!isUnder&&info.uniqueSpecies&&dex.isLegend(m.id)&&out.some(t=>dex.isLegend(by.get(t).id)))continue;
        seen.add(k);
        out.push(u);
        if (out.length >= max) break;
      }
      st.team = out;
      st.error = '';
      ui.render(true);
    },
    'sim-run': () => runSim(),
    'sim-under-exact': () => runUnderExact(),
    'sim-under-compare': () => runUnderExact(true),
    'sim-under-deep': () => runUnderDeep(),
    'sim-apply-deep': (d) => {
      if (st.running) return;
      const o = st.underDeep && st.underDeep.out;
      const ch = o && o.finals && arr(o.finals.challenger);
      if (!ch || !ch.length) return;
      st.team = ch.slice();
      if (d && d.from) st.from = +d.from || st.from;
      st.underSims = [];
      st.underSimsKey = '';
      st.error = '';
      ui.render(true);
    },
    'sim-set-from': (d) => {
      if (st.running || !d || !d.from) return;
      st.from = +d.from || 1;
      st.underSims = [];
      st.underSimsKey = '';
      st.error = '';
      ui.render(true);
    },
    'sim-cancel': () => cancel(),
    'sim-reseed': () => { if (!st.running) { st.salt++; ui.render(true); } },
  });

  // 通过 ui.onChange 统一接入（消除 Shadow DOM 竞态挂钩与视图 HTML 正则替换）
  const onChange = (e) => {
    const el = e.target;
    if (!el || !el.dataset || !el.dataset.sim) return;
    const kind = el.dataset.sim;
    if (kind === 'theme') { cancel(); st.theme = el.value; st.underSims = []; st.underSimsKey = ''; st.underDeep = null; st.underExact = null; st.error = ''; ui.render(true); }
    else if (kind === 'from') { cancel(); st.from = +el.value || 1; st.underSims = []; st.underSimsKey = ''; st.underDeep = null; st.underExact = null; st.error = ''; ui.render(true); }
    else if (kind === 'runs') { st.runs = +el.value || 40; ui.render(true); }
    else if (kind === 'paired') { st.pairedSeed = !!el.checked; ui.render(true); }
    else if (kind === 'underGoal') { st.underGoal = el.value === 'valueH' ? 'valueH' : 'floors'; ui.render(true); }
    else if (kind === 'underAllMons') { st.underAllMons = !!el.checked; ui.render(true); }
    else if (kind === 'noBuffs') { st.noBuffs = !!el.checked; ui.render(true); }
    else if (kind === 'adaptive') { st.adaptive = !!el.checked; ui.render(true); }
  };
  if (ui.onChange) ui.onChange(onChange);

  PCC.sim = { state: st, openBattle, openUnder, cancel };
})(typeof globalThis !== 'undefined' ? globalThis : this);
