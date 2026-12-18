/* PokeCatch小助手 —— 几个小应用：保存的队伍与分享码、日志、形态、游戏城统计、对战塔商店，
 * 以及「有传说区域开放了」的提醒。
 * 这里只读存档、只算；在游戏里动手的（应用队伍）仍然走 ops.js。
 */
(function (root) {
  'use strict';
  const PCC = root.PCC = root.PCC || {};
  const { esc, span, clock, money, arr } = PCC.util;
  const dex = PCC.dex, engine = PCC.engine, store = PCC.store, ui = PCC.ui, H = PCC.html;
  const { tag, mon, line, empty } = H;
  const save = () => PCC.app.save || PCC.save.read();
  const fail = (e) => String((e && e.message) || e);
  let drawQueued = false;
  const redraw = () => { if (drawQueued) return; drawQueued = true; root.setTimeout(() => { drawQueued = false; ui.render(); }, 150); };
  /* 向引擎要一份数据并缓存一阵 */
  const box = {};
  function ask(key, ms, cmd, args) {
    let e = box[key];
    if (!e) e = box[key] = { data: null, at: 0, loading: false, error: '' };
    const ttl = e.error && !e.data ? Math.min(ms, 15000) : ms;
    if (!e.loading && Date.now() - e.at > ttl && engine.supported) {
      e.loading = true;
      PCC.atlas.sync().then(() => engine.call(cmd, args)).then((d) => { e.data = d; e.error = ''; }, (err) => { e.error = fail(err); }).then(() => { e.loading = false; e.at = Date.now(); redraw(); });
    }
    return e;
  }
  const needEngine = () => (engine.supported ? '' : '<div class="note bad">当前环境没有实战引擎，这一页算不了。</div>');
  const X = PCC.extras = { ask, box };

  /* ================= 保存的队伍 ================= */
  const TEAM_MAX = 12;
  const teams = {
    all: () => arr(store.get('teams')).filter((t) => t && Array.isArray(t.uids)),
    put: (list) => store.set('teams', list.slice(0, TEAM_MAX)),
    /* 分享码：VF1: 后面是按出场顺序的「种类编号.等级」，逗号隔开。只带种类和等级，不带个体。 */
    code(uids, s) {
      const by = new Map(PCC.world(s).ownedMons().map((m) => [m.uid, m]));
      return 'VF1:' + uids.map((u) => by.get(u)).filter(Boolean).map((m) => m.id + '.' + m.level).join(',');
    },
    /* 读分享码：每个种类在自己电脑里挑一只没被占用的、等级最高的 */
    parse(text, s) {
      const m = /^\s*VF1:\s*(.+)$/i.exec(String(text || ''));
      if (!m) return { error: '代码认不出来：应该以「VF1:」开头，后面跟着种类。' };
      const ids = m[1].split(',').map((x) => parseInt(x, 10)).filter((x) => x > 0).slice(0, 6);
      if (!ids.length) return { error: '代码里没有读到种类。' };
      const pool = arr(s.mons).slice().sort((a, b) => b.level - a.level), used = new Set(), uids = [], missing = [];
      for (const id of ids) {
        const pick = pool.find((x) => x.id === id && !used.has(x.uid));
        if (pick) { used.add(pick.uid); uids.push(pick.uid); } else missing.push(dex.name(id));
      }
      if (!uids.length) return { error: '代码里的种类你电脑里一只都没有：' + missing.join('、') + '。' };
      return { uids, missing };
    },
  };
  let teamMsg = null;      // { text, bad }
  function teamRow(t, i, s, n) {
    const by = new Map(PCC.world(s).ownedMons().map((m) => [m.uid, m])), home = new Set(arr(s.mons).map((m) => m.uid));
    const mons = t.uids.map((u) => by.get(u)).filter(Boolean), gone = t.uids.length - mons.length, away = mons.filter((m) => !home.has(m.uid)).length;
    const cur = arr(s.team), same = t.uids.length === cur.length && t.uids.every((u, k) => cur[k] === u);
    const busy = !!(PCC.runs && PCC.runs.cur) || !!(PCC.host && PCC.host.on) || !PCC.ops;
    return '<div class="card"><div class="title"><span>' + esc(t.name) + '</span><span class="sp"></span>' + (same ? tag('游戏里正用着', 'ok') : '') + '</div>' +
      H.monCards(mons.map((m) => [{ id: m.id, level: m.level, rank: Math.floor(m.rank || 0), shiny: !!m.shiny }, { dim: !home.has(m.uid) }])) +
      (gone || away ? '<div class="meta warnc">' + (gone ? gone + ' 只已经不在了' : '') + (gone && away ? '，' : '') + (away ? away + ' 只现在不在电脑里（培育屋或探险中），应用时会跳过' : '') + '。</div>' : '') +
      '<div class="acts"><button class="btn small main" data-act="team-apply" data-i="' + i + '" type="button"' + (same || busy || !mons.some((m) => home.has(m.uid)) ? ' disabled' : '') + '>应用到游戏</button>' +
      '<button class="btn small" data-act="team-code" data-i="' + i + '" type="button">分享码</button>' +
      '<button class="btn small" data-act="team-up" data-i="' + i + '" type="button"' + (i ? '' : ' disabled') + ' title="往前挪">↑</button>' +
      '<button class="btn small" data-act="team-del" data-i="' + i + '" type="button">删除</button></div>' +
      (X.shownCode && X.shownCode.i === i ? '<div class="meta" style="margin:8px 0 0;user-select:all;word-break:break-all"><b>' + esc(X.shownCode.code) + '</b><br>' + (X.shownCode.copied ? '已经复制到剪贴板。' : '没能自动复制，手动选中复制一下。') + '</div>' : '') + '</div>';
  }
  PCC.views.teams = function () {
    const s = save();
    if (!s) return H.noSave();
    const list = teams.all(), by = new Map(PCC.world(s).ownedMons().map((m) => [m.uid, m]));
    const cur = arr(s.team).map((u) => by.get(u)).filter(Boolean);
    let h = teamMsg ? '<div class="note ' + (teamMsg.bad ? 'warn' : 'ok') + '">' + esc(teamMsg.text) + '</div>' : '';
    h += '<h2>现在的冒险队伍</h2><div class="card">' + H.monCards(cur.map((m) => ({ id: m.id, level: m.level, rank: Math.floor(m.rank || 0), shiny: !!m.shiny })), 'mini', '空') +
      '<div class="acts"><button class="btn small main" data-act="team-save" type="button"' + (cur.length && list.length < TEAM_MAX ? '' : ' disabled') + '>保存这支队伍</button></div></div>';
    h += '<h2>保存的队伍<small>' + list.length + ' / ' + TEAM_MAX + '</small></h2>' + (list.length ? list.map((t, i) => teamRow(t, i, s)).join('') : '<div class="card"><span class="dim">还没有保存过队伍。</span></div>');
    h += '<h2>导入分享码</h2><div class="card"><input class="search" style="margin-top:0" type="text" autocomplete="off" spellcheck="false" data-input="teamcode" value="' + esc(ui.query('teamcode')) + '" placeholder="VF1:6.50,9.48,…">' +
      '<div class="acts" style="margin-top:0"><button class="btn small" data-act="team-import" type="button"' + (ui.query('teamcode').trim() && list.length < TEAM_MAX ? '' : ' disabled') + '>导入</button></div>' +
      '<div class="meta" style="margin:8px 0 0">分享码只带种类和等级。导入时用你自己等级最高的那只。</div></div>';
    return h + preHtml(s);
  };
  Object.assign(ui.actions, {
    'team-save': () => {
      const s = save(), list = teams.all();
      if (!s || !arr(s.team).length) return;
      let n = list.length + 1;
      while (list.some((t) => t.name === '队伍 ' + n)) n++;
      list.push({ name: '队伍 ' + n, uids: arr(s.team).slice() });
      teams.put(list);
      teamMsg = { text: '已保存为「队伍 ' + n + '」。' };
      ui.render(true);
    },
    'team-del': (d) => { const list = teams.all(); list.splice(+d.i, 1); teams.put(list); X.shownCode = null; teamMsg = null; ui.render(true); },
    'team-up': (d) => { const list = teams.all(), i = +d.i; if (i > 0) { const t = list[i]; list[i] = list[i - 1]; list[i - 1] = t; teams.put(list); X.shownCode = null; } ui.render(true); },
    'team-code': (d) => {
      const s = save(), t = teams.all()[+d.i];
      if (!s || !t) return;
      const code = teams.code(t.uids, s);
      const shown = X.shownCode = { i: +d.i, code, copied: false };
      try { root.navigator.clipboard.writeText(code).then(() => { if (X.shownCode === shown) { shown.copied = true; ui.render(true); } }, () => {}); } catch (e) { /* 复制不了就手抄 */ }
      ui.render(true);
    },
    'team-import': () => {
      const s = save(), list = teams.all();
      if (!s) return;
      const r = teams.parse(ui.query('teamcode'), s);
      if (r.error) { teamMsg = { text: r.error, bad: true }; ui.render(true); return; }
      let n = 1;
      while (list.some((t) => t.name === '导入的队伍 ' + n)) n++;
      list.push({ name: '导入的队伍 ' + n, uids: r.uids });
      teams.put(list);
      teamMsg = { text: '已导入为「导入的队伍 ' + n + '」（' + r.uids.length + ' 只）。' + (r.missing.length ? '你没有的：' + r.missing.join('、') + '。' : ''), bad: r.missing.length > 0 };
      ui.render(true);
    },
    'team-apply': (d) => {
      const s = save(), t = teams.all()[+d.i];
      if (!s || !t || !PCC.ops) return;
      const home = new Set(arr(s.mons).map((m) => m.uid)), uids = t.uids.filter((u) => home.has(u));
      if (!uids.length) return;
      PCC.act({ title: '在游戏里把冒险队伍换成「' + t.name + '」？', text: '一共 ' + uids.length + ' 只，做完回到原来的页面。', yes: '应用', done: '游戏里的队伍已经是「' + t.name + '」',
        run: () => PCC.ops.applyTeam(uids), after: () => { teamMsg = null; } });
    },
  });
  X.teams = teams;

  /* ================= 预选：找最强队伍的池子 =================
   * 每个精英（传说区域的精英档、地区的精英联盟）、每个传说（传说区域、游走传说）、地下通道的每个主题，
   * 都可以预选最多 10 只宝可梦。找最强队伍时它们是候选池之一：先只用预选的建一支起点队伍（凑不满按优化器补），
   * 换队员时也最先试它们；不在预选里的照样会试。存的是宝可梦的编号（uid）。
   * 分享码：PS1: 后面是「类.键=种类.等级,种类.等级…」，几条用分号隔开。类：e 精英、g 传说、u 地下通道。
   *   单个 = 一条；整体 = 一类的全部；一键 = 三类的全部。导入时每个种类用你自己等级最高的那只。 */
  const PRE_MAX = 10;
  const CAT = { elite: { code: 'e', name: '精英' }, legend: { code: 'g', name: '传说' }, under: { code: 'u', name: '地下通道' } };
  const CAT_OF = { e: 'elite', g: 'legend', u: 'under' };
  const BAD_KEYS = { __proto__: 1, constructor: 1, prototype: 1 };
  const validPreKey = (cat, key) => {
    if (!key || BAD_KEYS[key]) return false;
    if (cat === 'elite') return /^(?:z:\d+|l:[a-z0-9_-]+)$/.test(key);
    if (cat === 'legend') return /^[zr]:\d+$/.test(key);
    if (cat === 'under') return PCC.data.under.themes.some((t) => t.key === key);
    return false;
  };
  const PS = PCC.preselect = {
    MAX: PRE_MAX, CAT,
    all() {
      const p = store.get('preselect') || {};
      const clean = (o) => {
        const out = Object.create(null);
        if (o && typeof o === 'object') for (const k of Object.keys(o)) if (!BAD_KEYS[k]) out[k] = o[k];
        return out;
      };
      return { elite: clean(p.elite), legend: clean(p.legend), under: clean(p.under) };
    },
    get(cat, key) { return validPreKey(cat, key) ? arr((PS.all()[cat] || {})[key]) : []; },
    set(cat, key, uids) {
      if (!validPreKey(cat, key)) return;
      const p = PS.all();
      if (uids && uids.length) p[cat][key] = uids.slice(0, PRE_MAX); else delete p[cat][key];
      store.set('preselect', { elite: Object.assign({}, p.elite), legend: Object.assign({}, p.legend), under: Object.assign({}, p.under) });
    },
    /* 某个挑战用哪一份预选（engine 的 spec → 预选的键）；只留现在还在的宝可梦 */
    poolFor(spec, s) {
      if (!spec) return [];
      const cat = spec.kind === 'eliteLeague' || (spec.kind === 'zone' && spec.tier) ? 'elite' : spec.kind === 'zone' || spec.kind === 'roam' ? 'legend' : '';
      const key = spec.kind === 'eliteLeague' ? 'l:' + spec.region : spec.kind === 'zone' ? 'z:' + spec.id : spec.kind === 'roam' ? 'r:' + spec.id : '';
      if (!cat) return [];
      const have = new Set(PCC.world(s || save()).ownedMons().map((m) => m.uid));
      return PS.get(cat, key).filter((u) => have.has(u));
    },
    underPool(theme, s) { const have = new Set(PCC.world(s || save()).ownedMons().map((m) => m.uid)); return PS.get('under', theme).filter((u) => have.has(u)); },
    /* 分享码。list = [[类, 键], …]；只带种类和等级 */
    code(list, s) {
      const by = new Map(PCC.world(s).ownedMons().map((m) => [m.uid, m]));
      const parts = list.map(([cat, key]) => {
        const mons = PS.get(cat, key).map((u) => by.get(u)).filter(Boolean);
        return mons.length ? CAT[cat].code + '.' + key + '=' + mons.map((m) => m.id + '.' + m.level).join(',') : '';
      }).filter(Boolean);
      return parts.length ? 'PS1:' + parts.join(';') : '';
    },
    /* 读分享码：{ entries: [{ cat, key, uids, missing }], error } */
    parse(text, s) {
      const m = /^\s*PS1:\s*(.+?)\s*$/i.exec(String(text || ''));
      if (!m) return { error: '代码认不出来：预选的分享码以「PS1:」开头。' };
      const pool = PCC.world(s).ownedMons().slice().sort((a, b) => b.level - a.level), entries = [];
      for (const part of m[1].split(';')) {
        const x = /^([egu])\.([^=]+)=(.+)$/.exec(part.trim());
        if (!x) continue;
        const cat = CAT_OF[x[1]], key = x[2].trim();
        if (!validPreKey(cat, key)) continue;
        const ids = x[3].split(',').map((y) => parseInt(y, 10)).filter((y) => y > 0).slice(0, PRE_MAX);
        const used = new Set(), uids = [], missing = [];
        for (const id of ids) {
          const pick = pool.find((p) => p.id === id && !used.has(p.uid));
          if (pick) { used.add(pick.uid); uids.push(pick.uid); } else missing.push(dex.name(id));
        }
        entries.push({ cat, key, uids, missing });
      }
      return entries.length ? { entries } : { error: '代码里没有读到预选。' };
    },
  };

  /* 这三类各有哪些可以预选的（精英、传说要先打开过「道馆与联盟」或「传说」「精英」页，概览算好才有） */
  function preTargets() {
    const ov = (PCC.battle && PCC.battle.state && PCC.battle.state.ov) || (box.ov && box.ov.data) || null;
    const out = { elite: [], legend: [], under: PCC.data.under.themes.map((t) => ({ key: t.key, name: t.name + '（' + t.types.map((k) => dex.typeName(k)).join(' / ') + '）' })) };
    if (ov) {
      ov.zones.forEach((z) => {
        if (!z.roamZone) out.legend.push({ key: 'z:' + z.id, name: z.name + ' · 传说区域', id: z.foe });
        if (z.elite && z.elite.able) out.elite.push({ key: 'z:' + z.id, name: z.name + ' · 精英档', id: z.elite.foe || z.foe });
      });
      (ov.roam || []).forEach((r) => out.legend.push({ key: 'r:' + r.id, name: r.name + ' · 游走传说', id: r.id }));
      ov.regions.filter((r) => r.eliteLeague).forEach((r) => out.elite.push({ key: 'l:' + r.key, name: r.name + '精英联盟' }));
    }
    return out;
  }
  let preMsg = null, preCode = null;
  // 折叠：单项默认收起，编辑完回来也收起（点名字展开）；三类的卡片默认展开，点标题手动收起
  const preOpen = new Set(), preFold = new Set();
  const arrow = (open) => '<span class="dim" style="display:inline-block;width:1em">' + (open ? '▾' : '▸') + '</span>';
  function preHtml(s) {
    const T = preTargets(), all = PS.all(), by = new Map(PCC.world(s).ownedMons().map((m) => [m.uid, m]));
    const ov = (PCC.battle && PCC.battle.state && PCC.battle.state.ov) || (box.ov && box.ov.data);
    if (!ov && engine.supported) ask('ov', 600000, 'battleOverview');
    let h = '<h2>预选<small>找最强队伍的候选池，每项最多 ' + PRE_MAX + ' 只 <button class="btn small" data-act="pre-code" data-scope="all" type="button">一键分享码</button></small></h2>';
    if (preMsg) h += '<div class="note ' + (preMsg.bad ? 'warn' : 'ok') + '">' + esc(preMsg.text) + '</div>';
    if (preCode) h += '<div class="note" style="user-select:all;word-break:break-all"><b>' + esc(preCode.code || '（没有可分享的预选）') + '</b><br><small>' + esc(preCode.label) + (preCode.code ? (preCode.copied ? '，已经复制到剪贴板。' : '，没能自动复制，手动选中复制一下。') : '') + '</small></div>';
    for (const cat of ['elite', 'legend', 'under']) {
      const list = T[cat], set = all[cat], keys = Object.keys(set);
      const nameOf = (k) => (list.find((x) => x.key === k) || {}).name || k;
      const catOpen = !preFold.has(cat);
      h += '<div class="card"><div class="title"><span data-act="pre-fold" data-cat="' + cat + '" role="button" style="cursor:pointer">' + arrow(catOpen) + CAT[cat].name + '预选</span><span class="sp"></span><small>' + keys.length + ' 项</small>' +
        '<button class="btn small" data-act="pre-code" data-scope="' + cat + '" type="button"' + (keys.length ? '' : ' disabled') + '>整体分享码</button></div>';
      if (!catOpen) { h += '</div>'; continue; }
      h += keys.length ? '<ul class="rows">' + keys.map((k) => {
        const mons = arr(set[k]).map((u) => by.get(u)).filter(Boolean), open = preOpen.has(cat + '|' + k);
        return '<li><span class="m"><span data-act="pre-fold" data-cat="' + cat + '" data-key="' + esc(k) + '" role="button" style="cursor:pointer">' + arrow(open) + '<b>' + esc(nameOf(k)) + '</b> <small>' + mons.length + ' / ' + PRE_MAX + (mons.length < arr(set[k]).length ? '，有 ' + (arr(set[k]).length - mons.length) + ' 只已经不在了' : '') + '</small></span>' +
          (open ? H.monCards(mons.map((m) => ({ id: m.id, level: m.level, rank: Math.floor(m.rank || 0), shiny: !!m.shiny }))) : '') + '</span>' +
          '<span class="ord"><button class="btn small" data-act="pre-open" data-cat="' + cat + '" data-key="' + esc(k) + '" type="button">编辑</button>' +
          '<button class="btn small" data-act="pre-code" data-scope="one" data-cat="' + cat + '" data-key="' + esc(k) + '" type="button">分享码</button></span></li>';
      }).join('') + '</ul>' : '<div class="meta" style="margin:4px 0 0">还没有。</div>';
      const free = list.filter((x) => !set[x.key]);
      if (free.length) h += '<div class="opt"><span>给 <select data-pick="pre-' + cat + '">' + free.map((x) => '<option value="' + esc(x.key) + '">' + esc(x.name) + '</option>').join('') + '</select> <button class="btn small" data-act="pre-add" data-cat="' + cat + '" type="button">预选</button></span></div>';
      else if (cat !== 'under' && !ov) h += '<div class="meta" style="margin:4px 0 0">' + (box.ov && box.ov.error ? '读取失败：' + esc(box.ov.error) : '正在读有哪些' + CAT[cat].name + '…') + '</div>';
      h += '</div>';
    }
    h += '<div class="card"><input class="search" style="margin-top:0" type="text" autocomplete="off" spellcheck="false" data-input="precode" value="' + esc(ui.query('precode')) + '" placeholder="PS1:e.z:150=6.50,…">' +
      '<div class="acts" style="margin-top:0"><button class="btn small" data-act="pre-import" type="button"' + (ui.query('precode').trim() ? '' : ' disabled') + '>导入预选</button></div>' +
      '<div class="meta" style="margin:8px 0 0">导入会替换代码里那几项；每个种类用你自己等级最高的那只。</div></div>';
    return h;
  }
  X.preHtml = preHtml;
  /* 编辑一项预选（子页面，左上角回到「队伍」） */
  PCC.views.preselect = function () {
    const s = save(), e = PS.edit;
    if (!s) return H.noSave();
    if (!e) return H.empty('从「队伍」里点一项预选来编辑。');
    const T = preTargets(), name = ((T[e.cat] || []).find((x) => x.key === e.key) || {}).name || e.key;
    const owned = PCC.world(s).ownedMons(), by = new Map(owned.map((m) => [m.uid, m]));
    const picked = PS.get(e.cat, e.key).filter((u) => by.has(u));
    const q = PCC.pick.q('preselect');
    let h = '<div class="card"><div class="title"><span>' + esc(CAT[e.cat].name + '预选：' + name) + '</span><span class="sp"></span><small>' + picked.length + ' / ' + PRE_MAX + '</small></div>' +
      (picked.length ? '<div class="picked">' + picked.map((u) => { const m = by.get(u); return '<button type="button" data-act="pre-toggle" data-uid="' + esc(u) + '" title="点一下移出">' + H.spr(m.id, m.shiny) + esc(dex.name(m.id)) + ' <small>Lv' + esc(m.level) + '</small></button>'; }).join('') + '</div>' +
        '<div class="acts"><button class="btn small" data-act="pre-clear" type="button">清空</button></div>' : '<div class="meta" style="margin:6px 0 0">还没选。</div>') + '</div>';
    h += PCC.pick.input('preselect');
    const list = owned.filter((m) => PCC.pick.match(m.id, q)).sort((a, b) => (PCC.pick.rank(a.id, q) - PCC.pick.rank(b.id, q)) || (b.level - a.level) || ((b.rank || 0) - (a.rank || 0)) || (dex.num(a.id) - dex.num(b.id)));
    h += H.picks(list.map((m) => { const i = picked.indexOf(m.uid); return H.pick({ act: 'data-act="pre-toggle" data-uid="' + esc(m.uid) + '"', on: i >= 0, n: i >= 0 ? i + 1 : 0, img: H.spr(m.id, m.shiny),
      name: (m.shiny ? '✨' : '') + esc(dex.name(m.id)), sub: dex.no(m.id) + ' · Lv' + esc(m.level) + (m.rank ? ' · ★' + Math.floor(m.rank) : '') }); }), false, '没有符合的宝可梦。');
    return h;
  };
  Object.assign(ui.actions, {
    'pre-fold': (d) => {
      const set = d.key ? preOpen : preFold, k = d.key ? d.cat + '|' + d.key : d.cat;
      if (set.has(k)) set.delete(k); else set.add(k);
      ui.render(true);
    },
    'pre-open': (d) => { preOpen.delete(d.cat + '|' + d.key); PS.edit = { cat: d.cat, key: d.key }; ui.setTab('preselect'); },
    'pre-add': (d) => {
      const sel = ui.shadow && ui.shadow.querySelector('[data-pick="pre-' + d.cat + '"]');
      if (!sel || !sel.value) return;
      preOpen.delete(d.cat + '|' + sel.value);
      PS.edit = { cat: d.cat, key: sel.value };
      ui.setTab('preselect');
    },
    'pre-toggle': (d) => {
      const e = PS.edit, s = save();
      if (!e || !s) return;
      const have = new Set(PCC.world(s).ownedMons().map((m) => m.uid));
      let list = PS.get(e.cat, e.key).filter((u) => have.has(u));
      if (list.indexOf(d.uid) >= 0) list = list.filter((u) => u !== d.uid);
      else if (list.length >= PRE_MAX) { ui.toast({ key: 'pre', title: '已经选满 ' + PRE_MAX + ' 只了', text: '先点上面的移出一只。' }); return; }
      else list.push(d.uid);
      PS.set(e.cat, e.key, list);
      ui.render(true);
    },
    'pre-clear': () => { const e = PS.edit; if (e) PS.set(e.cat, e.key, []); ui.render(true); },
    'pre-code': (d) => {
      const s = save();
      if (!s) return;
      const all = PS.all();
      const list = d.scope === 'one' ? [[d.cat, d.key]] : (d.scope === 'all' ? ['elite', 'legend', 'under'] : [d.scope]).reduce((l, cat) => l.concat(Object.keys(all[cat]).map((k) => [cat, k])), []);
      const code = PS.code(list, s);
      const shown = preCode = { code, copied: false, label: d.scope === 'one' ? '这一项的分享码' : d.scope === 'all' ? '精英、传说、地下通道全部预选的分享码' : CAT[d.scope].name + '预选的分享码' };
      if (code) { try { root.navigator.clipboard.writeText(code).then(() => { if (preCode === shown) { shown.copied = true; ui.render(true); } }, () => {}); } catch (e) { /* 复制不了就手抄 */ } }
      ui.render(true);
    },
    'pre-import': () => {
      const s = save();
      if (!s) return;
      const r = PS.parse(ui.query('precode'), s);
      if (r.error) { preMsg = { text: r.error, bad: true }; ui.render(true); return; }
      r.entries.forEach((x) => { if (x.cat && x.uids.length) PS.set(x.cat, x.key, x.uids); });
      const miss = [].concat.apply([], r.entries.map((x) => x.missing));
      preMsg = { text: '导入了 ' + r.entries.filter((x) => x.uids.length).length + ' 项预选。' + (miss.length ? '你没有的：' + Array.from(new Set(miss)).join('、') + '。' : ''), bad: miss.length > 0 };
      preCode = null;
      ui.render(true);
    },
  });

  /* ================= 日志 ================= */
  /* 每 10 秒记一次存档里的「累计收入」，只留最近一小时；每天的增量另记 30 天。 */
  const J = X.journal = { samples: [], hist: {}, last: null, at: 0, savedAt: 0 };
  const dayKey = (ms) => { const d = new Date(ms); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const snapOf = (s) => {
    const st = s.stats || {}, dx = s.dex || {};
    return { earned: st.earned || 0, battles: st.battles || 0, wins: st.wins || 0, caught: st.caught || 0, hatched: st.hatched || 0, dex: Object.keys(dx).length, shiny: Object.keys(dx).filter((k) => dx[k] && dx[k].shiny).length };
  };
  J.load = function () {
    J.samples = arr(store.get('earn')).filter((x) => x && Date.now() - x.t < 3600000);
    J.hist = store.get('hist') || {};
  };
  J.step = function () {
    const now = Date.now();
    if (now - J.at < 10000) return;
    J.at = now;
    const s = save();
    if (!s || !s.stats) return;
    const snap = snapOf(s);
    const prev = J.samples[J.samples.length - 1];
    const tid = (s.trainer && s.trainer.id) || '';
    const sameSave = J.last && (!tid || !J.lastTid || J.lastTid === tid);
    if (prev && (snap.earned < prev.v || (tid && J.lastTid && J.lastTid !== tid))) J.samples = [];           // 换了存档：从头量
    J.samples.push({ t: now, v: snap.earned });
    J.samples = J.samples.filter((x) => now - x.t < 3600000);
    if (sameSave && snap.earned >= J.last.earned) {
      const day = J.hist[dayKey(now)] || (J.hist[dayKey(now)] = { earned: 0, battles: 0, wins: 0, caught: 0, hatched: 0, dex: 0, shiny: 0, ms: 0 });
      for (const k of ['earned', 'battles', 'wins', 'caught', 'hatched', 'dex', 'shiny']) day[k] += Math.max(0, snap[k] - J.last[k]);
      if (!root.document.hidden) day.ms += Math.min(15000, now - (J.lastAt || now));
    }
    J.last = snap;
    J.lastTid = tid;
    J.lastAt = now;
    if (now - J.savedAt > 60000) J.flush();
  };
  J.flush = function () {
    if (!J.last) return;
    J.savedAt = Date.now();
    const keys = Object.keys(J.hist).sort();
    while (keys.length > 30) delete J.hist[keys.shift()];
    store.set('earn', J.samples);
    store.set('hist', J.hist);
  };
  try {
    root.addEventListener('pagehide', () => J.flush());
    root.document.addEventListener('visibilitychange', () => { if (root.document.hidden) J.flush(); });
  } catch (e) { /* ignore */ }
  /* 现在每小时挣多少：从最新的样本往回找一段连续的（相邻不超过 2 分钟、最长 30 分钟） */
  J.rate = function () {
    const a = J.samples;
    if (a.length < 2) return { ready: false, need: 90 };
    let i = a.length - 1;
    while (i > 0 && a[i].t - a[i - 1].t <= 120000 && a[a.length - 1].t - a[i - 1].t <= 1800000 && a[i].v >= a[i - 1].v) i--;
    const ms = a[a.length - 1].t - a[i].t;
    if (ms < 90000) return { ready: false, need: Math.ceil((90000 - ms) / 1000) };
    return { ready: true, perHour: Math.round((a[a.length - 1].v - a[i].v) / ms * 3600000), ms, from: i };
  };
  function sparkline() {
    const a = J.samples.filter((x) => Date.now() - x.t < 1800000);
    if (a.length < 3) return '';
    const t0 = a[0].t, t1 = a[a.length - 1].t, v0 = a[0].v, v1 = Math.max(v0 + 1, a[a.length - 1].v);
    const pts = a.map((x) => ((x.t - t0) / Math.max(1, t1 - t0) * 300).toFixed(1) + ',' + (58 - (x.v - v0) / (v1 - v0) * 54).toFixed(1)).join(' ');
    return '<svg viewBox="0 0 300 60" preserveAspectRatio="none" style="display:block;width:100%;height:60px;margin-top:8px" role="img" aria-label="最近半小时的累计收入"><polyline points="' + pts + '" fill="none" stroke="var(--accent)" stroke-width="2" vector-effect="non-scaling-stroke"/></svg>' +
      '<div class="meta" style="display:flex;justify-content:space-between"><span>' + esc(clock(t0, Date.now())) + '</span><span>这段时间 +₽ ' + money(a[a.length - 1].v - v0) + '</span><span>现在</span></div>';
  }
  PCC.views.journal = function () {
    const s = save();
    if (!s) return H.noSave();
    const r = J.rate(), today = J.hist[dayKey(Date.now())];
    let h = '<div class="card hot"><div class="title"><span>' + (r.ready ? '₽ ' + money(r.perHour) + ' / 小时' : '正在量…') + '</span><span class="sp"></span><small>' + (r.ready ? '按最近 ' + esc(span(r.ms)) + ' 算' : '还要 ' + r.need + ' 秒') + '</small></div>' +
      sparkline() + '</div>';
    const row = (k, d) => '<li><span class="n">' + esc(k.slice(5)) + '</span><span class="m"><b>₽ ' + money(d.earned) + '</b><br><small>战斗 ' + d.battles + '（赢 ' + d.wins + '） · 捕获 ' + d.caught + (d.hatched ? ' · 孵蛋 ' + d.hatched : '') + (d.ms > 60000 ? ' · 开着游戏 ' + esc(span(d.ms)) : '') + '</small></span>' +
      (d.shiny ? tag('异色 +' + d.shiny, 'gold') : '') + (d.dex ? tag('图鉴 +' + d.dex, 'ok') : '') + '</li>';
    h += '<h2>今天</h2>' + (today ? '<div class="card flat"><ul class="rows">' + row(dayKey(Date.now()), today) + '</ul></div>' : '<div class="card"><span class="dim">今天还没有记到变化。</span></div>');
    const days = Object.keys(J.hist).sort().reverse().filter((k) => k !== dayKey(Date.now())).slice(0, 7);
    if (days.length) h += '<h2>前几天</h2><div class="card flat"><ul class="rows">' + days.map((k) => row(k, J.hist[k])).join('') + '</ul></div>';
    const st = s.stats || {};
    h += '<h2>存档里的累计</h2><div class="card">' + line('累计收入', '₽ ' + money(st.earned || 0)) + line('战斗', (st.battles || 0).toLocaleString('en-US') + '（赢 ' + (st.wins || 0).toLocaleString('en-US') + '）') +
      line('扔球 / 捕获', (st.throws || 0).toLocaleString('en-US') + ' / ' + (st.caught || 0).toLocaleString('en-US')) + line('孵蛋', String(st.hatched || 0)) + line('进化', String(st.evolutions || 0)) + '</div>';
    h += '<p class="foot">只在游戏页面开着时记；每天的数字留 30 天。</p>';
    return h + (PCC.rec ? PCC.rec.recentHtml() : '');
  };

  /* ================= 形态 ================= */
  const HINT = (r, base) => {
    if (r.appar) return '';
    if (/^(493)$/.test(String(base)) && r.id !== base) return '给阿尔宙斯带上对应的石板（地下通道探险能带回石板）。';
    if (base === 351 && r.id !== base) return '飘浮泡泡的样子由孵蛋那一刻培育屋的天气决定。';
    if (base === 386 && r.id !== base) return '极光岛每周换一种形态（要先在对战塔商店换极光船票）。';
    return '';
  };
  function apparLine(a) {
    const cond = [a.day ? '白天' : '', a.night ? '夜里' : '', a.skies.length ? a.skies.join(' / ') : ''].filter(Boolean).join('、');
    const need = a.need.filter((x) => !x.ok).map((x) => x.name);
    return '「' + a.chapter + '」的' + a.place + (a.fixed ? '，固定遭遇（每走一趟都出，抓到为止）' : '，每走一趟 ' + Math.round(a.chance * 100) + '%') + (cond ? '；要' + cond : '') +
      (a.item && a.item.have < a.item.need ? '；要 ' + a.item.need + ' 个' + a.item.name + '（有 ' + a.item.have + ' 个）' : '') +
      (need.length ? '；要先登记' + need.join('、') : !a.open ? '；这一章还没开放' : a.window ? '；现在就在窗口里' : a.next ? '；下一次 ' + clock(a.next, PCC.now()) : '；四天内没有窗口');
  }
  X.apparLine = apparLine;
  PCC.views.forms = function () {
    const s = save();
    if (!s) return H.noSave();
    let h = needEngine();
    const e = ask('forms', 120000, 'worldForms'), d = e.data;
    if (!d) return h + (e.error ? '<div class="note bad">' + esc(e.error) + '</div>' : engine.supported ? '<div class="card">正在数各个形态…</div>' : '');
    const all = d.list.reduce((n, f) => n + f.total, 0), have = d.list.reduce((n, f) => n + f.have, 0);
    const f = ['todo', 'all'].indexOf(X.formFilter) >= 0 ? X.formFilter : 'todo';
    h += '<div class="card">' + line('形态', '<b>' + have + '</b> / ' + all) +
      '<div class="seg" style="margin:8px 0 0">' + [['todo', '还没齐的'], ['all', '全部']].map((x) => '<button type="button" data-act="form-filter" data-v="' + x[0] + '" class="' + (f === x[0] ? 'on' : '') + '">' + x[1] + '</button>').join('') + '</div></div>';
    const fams = d.list.filter((x) => f === 'all' || x.have < x.total);
    h += fams.length ? fams.map((fam) => '<h2>' + esc(fam.name) + '<small>' + fam.have + ' / ' + fam.total + '</small></h2>' + H.picks(fam.rows.map((r) => {
      const how = r.state === 'caught' ? '' : r.appar ? apparLine(r.appar) : r.how && r.how.kind !== 'none' ? PCC.atlas.howLine({ how: r.how, conds: d.conds }) : HINT(r, fam.base) || '小助手还不知道这个形态怎么拿。';
      return H.pick({ dim: r.state === 'caught', img: H.spr(r.id), name: esc(r.label || (r.id === fam.base ? '普通的样子' : r.name)), sub: esc(how || '已经有了'), title: r.name,
        tags: r.state === 'caught' ? tag('已有', 'ok') : r.appar && r.appar.now ? tag('现在会出', 'gold') : r.state === 'seen' || (s.dex || {})[r.id] ? tag('登记过', 'warn') : tag('没有', '') });
    }), true)).join('') : empty('各个形态都齐了。');
    return h;
  };
  ui.actions['form-filter'] = (d) => { X.formFilter = d.v; ui.render(true); };

  /* ================= 游戏城 ================= */
  const CS_SYM_CLS = { seven: 's7', bar: 'sb', pika: 'sp', magneti: 'sm', psy: 'sy', koki: 'sk', berry: 'sr' };
  const csMiniGrid = (sp) => {
    const winCells = new Set();
    for (const w of sp.wins) for (let col = 0; col < w.n; col++) winCells.add(col + ':' + w.line.rows[col]);
    let h = '<span class="cs-grid">';
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) {
        const k = sp.grid[c][r], sym = PCC.casino.SYMBOLS[k];
        h += '<i class="cs-c ' + (CS_SYM_CLS[k] || '') + (winCells.has(c + ':' + r) ? ' w' : '') + '">' + esc(sym ? sym.short : k) + '</i>';
      }
    }
    return h + '</span>';
  };
  const csTierTag = (sp) => sp.tier === 'jackpot' ? tag('头奖 777', 'gold')
    : sp.tier === 'big' ? tag('大奖 BAR', 'hot')
    : sp.tier === 'good' ? tag('太棒了', 'ok')
    : sp.tier === 'small' ? tag('赢了', 'ok')
    : sp.tier === 'near' ? tag('差一点', 'warn')
    : tag('未中', '');
  const csPass = (sp, f) => f === 'all' ? true
    : f === 'win' ? sp.basePay > 0
    : f === 'good' ? sp.basePay >= 15
    : f === 'big' ? (sp.tier === 'big' || sp.tier === 'jackpot')
    : f === 'jackpot' ? sp.tier === 'jackpot' : true;

  PCC.views.casino = function () {
    const s = save();
    if (!s) return H.noSave();
    const C = PCC.casino;
    const cfg = store.settings.casino || {};
    const tab = cfg.tab === 'pachi' ? 'pachi' : cfg.tab === 'stats' ? 'stats' : 'slots';
    const coins = Math.floor(((s.items || {}).coin || 0));
    const casAuto = PCC.auto && PCC.auto.casino;

    let h = '<div class="seg" style="margin-bottom:8px">' +
      '<button type="button" class="' + (tab === 'slots' ? 'on' : '') + '" data-act="casino-tab" data-v="slots">🎰 老虎机</button>' +
      '<button type="button" class="' + (tab === 'pachi' ? 'on' : '') + '" data-act="casino-tab" data-v="pachi">🎱 弹珠台</button>' +
      '<button type="button" class="' + (tab === 'stats' ? 'on' : '') + '" data-act="casino-tab" data-v="stats">📊 统计</button>' +
    '</div>';

    h += '<div class="card">' +
      line('当前金钱', '<b>₽ ' + money(s.money || 0) + '</b>') +
      line('手上代币', '<b>' + coins.toLocaleString('en-US') + ' 枚</b>') +
    '</div>';

    if (tab === 'slots' && C) {
      const cnt = Math.max(10, Math.min(1000, Math.floor(+cfg.count || 50)));
      const mult = C.MULTS.includes(+cfg.mult) ? +cfg.mult : 250;
      const filter = cfg.filter || 'all';
      const data = PCC.app.memo('casino:slots:' + cnt + ':' + (+cfg.slotFloor || 0), () => C.analyzeSlots(s, cnt, { floorMoney: +cfg.slotFloor || 0 }));

      // 🏆 哪个倍率最赚
      const bp = data.bestPeak, ba = data.bestAffordPeak, bf = data.bestFull, bn = data.bestNext;
      h += '<h2>🏆 哪个倍率最赚（未来 ' + cnt + ' 转）</h2><div class="card cs-best"><div class="cs-best-row">';
      if (bp) {
        const affordNote = data.budget >= bp.cost
          ? '<span class="good">余额足够</span>'
          : ba ? '<span class="warnc">余额内最赚：×' + ba.mult + ' 转 ' + ba.stop + ' 转（' + ba.per10k.toFixed(1) + ' 枚/万₽）</span>'
          : '<span class="warnc">当前可用预算不足</span>';
        h += '<button type="button" class="cs-bi" data-act="casino-mult" data-v="' + bp.mult + '">' +
          '<div class="bk"><span>最赚方案（最佳停手点）</span>' + (bp.hasSeven ? tag('含 777', 'gold') : bp.hasBar ? tag('含 BAR', 'hot') : tag(bp.ratio.toFixed(2) + '× 理论', 'ok')) + '</div>' +
          '<div class="bv">×' + bp.mult + ' 连转 <b>' + bp.stop + '</b> 转后停手</div>' +
          '<div class="bs">花 ₽ ' + money(bp.cost) + ' 得 <b>' + bp.coins.toLocaleString('en-US') + ' 枚</b> · ' + bp.per10k.toFixed(2) + ' 枚/万₽（理论 ' + bp.ratio.toFixed(2) + '×） · ' + affordNote + '</div>' +
        '</button>';
      }
      if (bf) {
        h += '<button type="button" class="cs-bi" data-act="casino-mult" data-v="' + bf.mult + '">' +
          '<div class="bk"><span>跑满 ' + cnt + ' 转最赚</span>' + tag((bf.diffPct >= 0 ? '+' : '') + bf.diffPct.toFixed(1) + '%', bf.diffPct >= 0 ? 'ok' : '') + '</div>' +
          '<div class="bv">×' + bf.mult + ' · 每万₽ ' + bf.per10k.toFixed(2) + ' 枚</div>' +
          '<div class="bs">总花 ₽ ' + money(bf.totalCost) + ' 得 <b>' + bf.totalCoins.toLocaleString('en-US') + ' 枚</b></div>' +
        '</button>';
      }
      if (bn) {
        h += '<button type="button" class="cs-bi" data-act="casino-mult" data-v="' + bn.mult + '">' +
          '<div class="bk"><span>⚡ 下一转立赚</span>' + csTierTag(bn) + '</div>' +
          '<div class="bv">×' + bn.mult + ' 下一转 +' + bn.pay.toLocaleString('en-US') + ' 枚</div>' +
          '<div class="bs">' + esc(bn.wins.map((w) => C.SYMBOLS[w.sym].name + '×' + w.n).join(' + ')) + '</div>' +
        '</button>';
      } else {
        h += '<div class="meta">⚡ 下一转：6 个倍率均未中奖，建议按上方「最佳停手点」连转。</div>';
      }
      h += '</div></div>';

      // 💰 自定义投入金钱 · 收益对比
      const budgetVal = Math.max(0, Math.floor(+cfg.budget || 0));
      const curMoney = Math.max(0, Math.floor(s.money || 0));
      h += '<h2>💰 自定义投入金钱 · 收益对比</h2><div class="card">' +
        '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">' +
          '<input type="number" min="0" step="100000" data-set="casino.budget" data-num value="' + (budgetVal || '') + '" placeholder="输入投入金额（₽）" style="flex:1;min-width:120px;padding:4px 8px;border-radius:7px;border:1px solid var(--line);background:var(--bg);color:var(--text);font-size:12px">' +
          '<button type="button" class="btn small" data-act="casino-budget" data-v="1000000">100万</button>' +
          '<button type="button" class="btn small" data-act="casino-budget" data-v="5000000">500万</button>' +
          '<button type="button" class="btn small" data-act="casino-budget" data-v="10000000">1000万</button>' +
          '<button type="button" class="btn small" data-act="casino-budget" data-v="50000000">5000万</button>' +
          '<button type="button" class="btn small" data-act="casino-budget" data-v="' + curMoney + '">全部余额</button>' +
        '</div>';
      if (budgetVal >= C.BASE_BET) {
        const bd = PCC.app.memo('casino:budget:' + budgetVal + ':' + cnt, () => C.analyzeBudget(s, budgetVal, cnt));
        h += '<ul class="rows" style="margin-top:8px">' + bd.rows.map((r) => {
          const isBest = bd.bestSingle && bd.bestSingle.mult === r.mult && r.coins > 0;
          const bigTxt = (r.sevens ? '777×' + r.sevens : '') + (r.sevens && r.bars ? ' ' : '') + (r.bars ? 'BAR×' + r.bars : '');
          const stopTip = r.peakStop > 0 && r.peakStop < r.spins && r.peakRatio > r.ratio + 0.25
            ? ' · 第' + r.peakStop + '转停更赚(' + r.peakRatio.toFixed(1) + '×)' : '';
          return '<li>' +
            '<span class="m"><b>×' + r.mult + '</b> ' +
              (isBest ? tag('最赚', 'gold') : '') +
              (bigTxt ? ' ' + tag(bigTxt, r.sevens ? 'gold' : 'hot') : '') +
              '<br><small>' + (r.spins > 0
                ? '可转 <b>' + r.spins + '</b> 转' + (r.capped ? '(上限' + bd.cap + ')' : '') + ' · 花 ₽ ' + money(r.cost) + stopTip
                : '预算不足（至少 ₽ ' + money(r.unit) + '）') + '</small></span>' +
            '<span class="num" style="text-align:right">' +
              (r.spins > 0
                ? '<b class="' + (r.ratio >= 1 ? 'good' : 'dim') + '">' + r.coins.toLocaleString('en-US') + ' 枚</b><br><small>' + r.per10k.toFixed(1) + '/万 (' + r.ratio.toFixed(2) + '×)</small>'
                : '<span class="dim">—</span>') +
            '</span>' +
          '</li>';
        }).join('') + '</ul>';
        if (bd.combo.length) {
          const extra = bd.bestSingle ? bd.comboCoins - bd.bestSingle.coins : 0;
          h += '<div class="note" style="margin-top:8px"><b>预算内的代币组合 · </b>' +
            bd.combo.map((c) => '×' + c.mult + ' 转' + c.spins + '转').join(' → ') +
            '<br>共花 <b>₽ ' + money(bd.comboCost) + '</b> 预计得 <b class="good">' + bd.comboCoins.toLocaleString('en-US') + ' 枚</b>（' + bd.comboPer10k.toFixed(1) + ' 枚/万 · ' + bd.comboRatio.toFixed(2) + '×）' +
            (extra > 0 ? ' · 比单档最高多 <b>+' + extra.toLocaleString('en-US') + ' 枚</b>' : '') +
            '<div class="meta">每档至多 '+bd.cap+' 转，同样代币优先省游戏币。仅根据本地序列估算，未进行游戏操作。</div></div>';
        }
        if (casAuto && !casAuto.on) {
          h += '<div class="acts" style="margin-top:8px"><button type="button" class="btn small main" data-act="casino-budget-run" data-v="' + budgetVal + '">只花这笔预算开刷（自动设底仓）</button></div>';
        }
      } else {
        h += '<div class="meta" style="margin-top:6px">输入金额或点击上方快捷预算，即可对比 6 个倍率分别能转几转、各能赢得多少代币。</div>';
      }
      h += '</div>';

      // 🤖 自动老虎机（仅完整版有 PCC.auto.casino）
      if (casAuto) {
        const runningSlots = casAuto.on && casAuto.kind === 'slots';
        const runningOther = casAuto.on && casAuto.kind !== 'slots';
        h += '<h2>🤖 自动老虎机（独立开关）</h2><div class="card' + (runningSlots ? ' hot' : '') + '">' +
          (runningSlots ? '<div class="note hot"><b>运行中：</b>' + esc(casAuto.status || '准备中…') + '</div>' : '') +
          '<div class="cs-form">' +
            '<label>运行策略<select data-set="casino.slotMode">' +
              '<option value="smart"' + (cfg.slotMode === 'smart' ? ' selected' : '') + '>智能最赚停手</option>' +
              '<option value="big"' + (cfg.slotMode === 'big' ? ' selected' : '') + '>追 777 / BAR 大奖</option>' +
              '<option value="fixed"' + (cfg.slotMode === 'fixed' ? ' selected' : '') + '>固定倍率连转</option>' +
            '</select></label>' +
            (cfg.slotMode === 'fixed'
              ? '<label>固定倍率<select data-set="casino.slotMult" data-num>' + C.MULTS.map((m) => '<option value="' + m + '"' + (+cfg.slotMult === m ? ' selected' : '') + '>×' + m + '</option>').join('') + '</select></label>'
              : '<label>最低收益门槛（×理论）<input type="number" step="0.1" min="0.5" max="10" data-set="casino.slotMinRatio" data-num value="' + (+cfg.slotMinRatio || 1.5) + '"></label>') +
            '<label>保留底仓金钱（₽）<input type="number" step="100000" min="0" data-set="casino.slotFloor" data-num value="' + (+cfg.slotFloor || 0) + '"></label>' +
            '<label>目标代币（0=不限）<input type="number" step="1000" min="0" data-set="casino.slotGoal" data-num value="' + (+cfg.slotGoal || 0) + '"></label>' +
            '<label>最大转数（0=不限）<input type="number" step="10" min="0" data-set="casino.slotMax" data-num value="' + (+cfg.slotMax || 0) + '"></label>' +
          '</div>' +
          '<div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:8px;font-size:12px">' +
            '<label><input type="checkbox" data-set="casino.slotFast"' + (cfg.slotFast !== false ? ' checked' : '') + '> 快停跳过动画</label>' +
            (cfg.slotMode !== 'fixed' ? '<label><input type="checkbox" data-set="casino.slotOneRound"' + (cfg.slotOneRound ? ' checked' : '') + '> 吃完一轮即停</label>' : '') +
          '</div>' +
          '<div class="acts" style="margin-top:8px">' +
            (runningSlots
              ? '<button type="button" class="btn main" data-act="casino-stop">停止自动老虎机</button>'
              : '<button type="button" class="btn main" data-act="casino-slot-start"' + (runningOther ? ' disabled' : '') + '>开始自动老虎机</button>') +
          '</div>' +
          '<div class="meta" style="margin-top:6px">每转前校验存档序号与倍率，触及底仓或目标自动停机；不纳入一键托管。</div>' +
        '</div>';
      }

      // 六个倍率总览网格
      h += '<h2>六个倍率总览（点击看逐转明细）</h2><div class="cs-mgrid">' + C.MULTS.map((m) => {
        const d = data.byMult[m];
        const badges = [];
        if (bp && bp.mult === m) badges.push(tag('最赚', 'gold'));
        if (d.firstSeven > 0) badges.push(tag('777 #' + d.firstSeven, 'gold'));
        else if (d.firstBar > 0) badges.push(tag('BAR #' + d.firstBar, 'hot'));
        return '<button type="button" class="cs-mc' + (m === mult ? ' on' : '') + '" data-act="casino-mult" data-v="' + m + '">' +
          '<div class="mh"><span>×' + m + '</span><small>#' + d.start + '</small></div>' +
          '<div class="ms"><span>得币</span><b>' + d.totalCoins.toLocaleString('en-US') + '</b></div>' +
          '<div class="ms"><span>期望</span><b class="' + (d.diffPct >= 0 ? 'good' : 'badc') + '">' + (d.diffPct >= 0 ? '+' : '') + d.diffPct.toFixed(0) + '%</b></div>' +
          '<div class="ms"><span>停手</span><span>' + (d.peakCoins > 0 ? '转' + d.peakStop + '转' : '—') + '</span></div>' +
          (badges.length ? '<div class="mb">' + badges.join('') + '</div>' : '') +
        '</button>';
      }).join('') + '</div>';

      // 逐转明细控制与列表
      const cur = data.byMult[mult];
      const list = cur.spins.filter((sp) => csPass(sp, filter));
      h += '<h2>×' + mult + ' 逐转奖励（#' + cur.start + ' 起 · 共 ' + cnt + ' 转）</h2>' +
        '<div class="card"><div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap;margin-bottom:8px">' +
          '<div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap">' +
            '<div class="seg">' + [50, 100, 200, 500, 1000].map((v) => '<button type="button" class="' + (cnt === v ? 'on' : '') + '" data-act="casino-count" data-v="' + v + '">' + v + '</button>').join('') + '</div>' +
            '<input type="number" min="10" max="1000" step="10" data-set="casino.count" data-num value="' + cnt + '" title="自定义观测转数（10~1000）" style="width:62px;padding:3px 5px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--text);font-size:12px;text-align:center">' +
          '</div>' +
          '<select data-set="casino.filter" style="padding:3px 6px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--text);font-size:12px">' +
            '<option value="all"' + (filter === 'all' ? ' selected' : '') + '>全部</option>' +
            '<option value="win"' + (filter === 'win' ? ' selected' : '') + '>仅中奖</option>' +
            '<option value="good"' + (filter === 'good' ? ' selected' : '') + '>太棒了+</option>' +
            '<option value="big"' + (filter === 'big' ? ' selected' : '') + '>仅大奖</option>' +
            '<option value="jackpot"' + (filter === 'jackpot' ? ' selected' : '') + '>仅 777</option>' +
          '</select>' +
        '</div>' +
        (list.length
          ? '<ul class="rows">' + list.slice(0, 120).map((sp) =>
              '<li>' + csMiniGrid(sp) +
                '<span class="m"><b>+' + sp.step + '</b> <small>#' + sp.seq + '</small> ' + csTierTag(sp) + '<br>' +
                '<small>' + (sp.wins.length ? esc(sp.wins.map((w) => w.line.name + ':' + C.SYMBOLS[w.sym].name + '×' + w.n).join(' · ')) : (sp.near ? (sp.near === 'seven' ? '7-7 听牌' : 'BAR-BAR 听牌') : '未中奖')) + '</small></span>' +
                '<span class="num" style="text-align:right"><b class="' + (sp.pay > 0 ? 'good' : 'dim') + '">' + (sp.pay > 0 ? '+' + sp.pay.toLocaleString('en-US') : '0') + '</b><br><small>累 ' + sp.cumCoins.toLocaleString('en-US') + '</small></span>' +
              '</li>').join('') + '</ul>' + (list.length > 120 ? '<div class="meta" style="margin-top:6px">仅显示前 120 条，可使用上方筛选只看中奖或大奖。</div>' : '')
          : '<div class="meta">当前筛选条件下，未来 ' + cnt + ' 转内没有匹配记录。</div>') +
      '</div>';
      return h;
    }

    if (tab === 'pachi' && C) {
      const stamp=JSON.stringify([s.trainer?.since,s.trainer?.id,s.adv?.unlocked,s.link?.side,s.adv?.chapter,PCC.data.build.bundle]);
      const e=ask('prize:'+stamp,90000,'taskPrizes');
      if(!e.data){
        h+='<div class="card">'+(e.error?'暂时无法核对游戏奖池 · '+esc(e.error):'正在核对当前地区与奖励档位…')+'</div>';
        return h;
      }
      const info=C.analyzePachi(s,50,e.data),active=info.curStage;
      h+='<div class="card"><div class="title">弹珠台进度<span class="sp"></span><small>已得 '+Array.from(info.gotSet).filter(n=>n<info.maxStageCount).length+' / '+info.maxStageCount+' 档</small></div>'+
        (active?'<div class="guide-tip">当前奖励 <b>'+esc(PCC.dex.name(active.id))+'</b> · 还差 '+PCC.util.num(info.leftCoins)+' 代币进度'+
          '<div class="fr-track"><i style="width:'+Math.min(100,100*info.curGauge/active.at).toFixed(1)+'%"></i></div><div class="meta">'+PCC.util.num(info.curGauge)+' / '+PCC.util.num(active.at)+' · 约 '+PCC.util.num(info.leftBalls)+' 颗付费弹珠</div></div>':
          '<div class="meta">当前开放的奖励都已取得。</div>')+
        info.stages.map(x=>'<div class="rq-row"><span>'+esc(PCC.dex.name(x.id))+' · '+PCC.util.num(x.at)+'</span>'+
          (x.idx>=info.maxStageCount?tag(x.need,''):info.gotSet.has(x.idx)?tag('已得','ok'):x.idx===info.curStageIdx?tag('当前','gold'):tag('未取得',''))+'</div>').join('')+'</div>';
      if(!info.ready)return h+'<div class="note">缺少训练家标识，无法推演后续道具。</div>';
      const first=id=>{const n=info.summary[id].first;return n>0?'第 '+n+' 次':'50 次内未见';};
      h+='<div class="card"><div class="title">神秘道具<span class="sp"></span><small>已计 '+PCC.util.num(info.mys)+' 次</small></div>'+
        '<div class="meta">按取得道具的次数推演，与发射弹珠的次数不同。已按当前商店解锁情况核对糖果与进化石。</div>'+
        line('神奇糖果',first('rareCandy'))+line('经验糖果 XL',first('xlCandy'))+line('进化石',first('stone'))+line('星桃果或靛莓果',first('epicBerry'))+
        '<details data-keep="pachi-items"><summary>展开后续 50 次本地推演</summary><ul class="rows">'+
        info.drops.map((x,i)=>'<li><span class="n">'+(i+1)+'</span><span class="m">'+esc(x.name)+'</span><small>'+esc(x.desc)+'</small></li>').join('')+
        '</ul></details></div>';


      return h;
    }

    // 📊 历史统计（保留原有视图）
    const n = (s.casino && s.casino.n) || null;
    if (!n || !(n.spins || n.balls)) return h + '<div class="card"><span class="dim">还没有游戏城的记录。</span></div>';
    const back = n.spent > 0 ? n.won / n.spent : 0;
    h += '<h2>老虎机统计</h2><div class="card">' + line('转了', (n.spins || 0).toLocaleString('en-US') + ' 次') + line('押进去', '₽ ' + money(n.spent || 0)) + line('赢回来', (n.won || 0).toLocaleString('en-US') + ' 枚') +
      (n.spent ? '<div class="meta">平均每万 ₽ 赢回 ' + ((n.won / n.spent) * 10000).toFixed(2) + ' 枚（理论 9.24 枚）</div>' : '') + '</div>';
    if (n.balls || n.paid) h += '<h2>弹珠统计</h2><div class="card">' + line('打出', (n.balls || 0).toLocaleString('en-US') + ' 颗') + line('花掉', (n.paid || 0).toLocaleString('en-US') + ' 枚') + '</div>';
    const items = Object.keys(n.items || {}).filter((k) => n.items[k] > 0);
    if (items.length) h += '<h2>赢到的东西</h2><div class="card">' + items.map((k) => line(esc(dex.itemName(k)), '×' + n.items[k])).join('') + '</div>';
    if (n.prizes) h += '<div class="card">' + line('换过的奖品', (typeof n.prizes === 'number' ? n.prizes : Object.keys(n.prizes).length) + ' 件') + '</div>';
    return h;
  };

  ui.actions['casino-tab'] = (d) => { store.put('casino.tab', d.v); ui.render(true); };
  ui.actions['casino-mult'] = (d) => { store.put('casino.mult', +d.v); ui.render(true); };
  ui.actions['casino-count'] = (d) => { store.put('casino.count', +d.v); ui.render(true); };
  ui.actions['casino-budget'] = (d) => { store.put('casino.budget', Math.max(0, Math.floor(+d.v || 0))); ui.render(true); };
  ui.actions['casino-budget-run'] = (d) => {
    const s = save();
    const b = Math.max(0, Math.floor(+d.v || 0));
    const cur = Math.max(0, Math.floor((s && s.money) || 0));
    store.put('casino.slotFloor', Math.max(0, cur - b));
    store.put('casino.slotMode', 'smart');
    ui.render(true);
    if (PCC.auto && PCC.auto.casino) PCC.auto.casino.start('slots');
  };
  ui.actions['casino-slot-start'] = () => { if (PCC.auto && PCC.auto.casino) PCC.auto.casino.start('slots'); };
  ui.actions['casino-pachi-start'] = () => { if (PCC.auto && PCC.auto.casino) PCC.auto.casino.start('pachi'); };
  ui.actions['casino-stop'] = () => { if (PCC.auto && PCC.auto.casino) PCC.auto.casino.stop('已手动停止'); };

  /* ================= 对战塔商店（放在「每日活动」页里） ================= */
  X.towerCard = function () {
    if (!engine.supported) return '';
    const e = ask('tower', 60000, 'taskTowerShop'), d = e.data;
    if (!d || !d.unlocked) return '';
    const plan = d.plan.map((p) => '<li><span class="m"><b>' + (p.save ? '先攒：' : '买 ' + p.n + ' 个') + esc(p.name) + '</b>' + (p.n ? ' <small>' + p.cost + ' 点</small>' : '') + '<br><small>' + esc(p.why) + '</small></span></li>').join('');
    return '<details data-keep="tower-shop"><summary>对战塔商店：手上 ' + d.bp + ' 战斗点' + (d.plan.length ? '，有建议' : '') + '</summary><div class="card">' +
      line('战斗点', '<b>' + d.bp + '</b>') + line('历史最高', '第 ' + d.top + ' 层' + (d.week != null ? ' · 这周第 ' + d.week + ' 层' : '')) +
      (plan ? '<h2 style="margin-top:10px">现在买什么</h2><ul class="rows">' + plan + '</ul>' : '<div class="meta" style="margin:8px 0 0">现在的战斗点买不了值得买的东西。</div>') +
      '<h2 style="margin-top:10px">货架</h2><ul class="rows">' + d.items.map((x) => '<li class="' + (x.lock || x.held ? 'dimmed' : '') + '"><span class="m"><b>' + esc(x.name) + '</b> <small>' + x.price + ' 点' + (x.xpPerBp ? ' · 每点 ' + x.xpPerBp.toLocaleString('en-US') + ' 经验' : '') + (x.have ? ' · 已有 ' + x.have : '') + '</small>' +
        (x.lock ? '<br><small>' + esc(x.lock) + '</small>' : '') + '</span>' + (x.held ? tag('已经有了', 'ok') : x.lock ? tag('没解锁', '') : x.can ? tag('买得起', 'gold') : '') + '</li>').join('') + '</ul>' +
      '<div class="meta" style="margin:8px 0 0">只给建议，不替你买。</div></div></details>';
  };

  /* ================= 有传说区域开放了：提醒一次 ================= */
  X.zoneAlert = function (tips) {
    if (!tips || !Array.isArray(tips.zones)) return;
    const open = tips.zones.map((z) => z.id), seen = arr(store.get('zonesOpen'));
    const fresh = tips.zones.filter((z) => seen.indexOf(z.id) < 0);
    if (JSON.stringify(open) !== JSON.stringify(seen)) store.set('zonesOpen', open);
    if (!fresh.length || !store.settings.alertZone) return;
    ui.toast({ key: 'zone-open', kind: 'info', ttl: 60000, title: '传说区域开放了：' + fresh.map((z) => z.name).join('、'), text: fresh.map((z) => z.place + (z.when ? '（' + z.when + '）' : '')).join('；') + '。' });
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
