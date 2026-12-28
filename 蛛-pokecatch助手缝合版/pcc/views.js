/* PokeCatch小助手 —— 首页，以及地下通道、培育屋、交换、自动化、设置这几个应用的内容。
 * 每个视图返回一段 HTML；随时间变化的文字（倒计时）只放占位，由 ui.tick 填写。
 */
(function (root) {
  'use strict';
  const PCC = root.PCC = root.PCC || {};
  const { esc, span, clock, money, arr } = PCC.util;
  const dex = PCC.dex;
  const views = PCC.views = {};

  /* ---------- 小部件 ---------- */
  const tag = (text, kind) => '<span class="tag ' + (kind || '') + '">' + esc(text) + '</span>';
  const typeChip = (key) => '<i class="type" style="--c:' + dex.typeColor(key) + '">' + esc(dex.typeName(key)) + '</i>';
  const gem = (key, n) => '<span class="gem"><i style="--c:' + dex.typeColor(String(key).split(':')[0]) + '"></i>' + esc(dex.gemName(key)) + (n > 1 ? ' ×' + n : '') + '</span>';
  const eta = (at, sec, zero) => '<span class="num" data-eta="' + Math.round(at) + '"' + (sec ? ' data-sec' : '') + (zero ? ' data-zero="' + esc(zero) + '"' : '') + '></span>';
  /* 游戏的像素图（小号，用在名字前面） */
  // 异色的立绘右上角贴一颗四角星（样式在 shiny-star.css），名字前就不用再写记号
  const spr = (id, shiny) => {
    const src = PCC.ui.sprite(id, shiny), img = src ? '<img class="spr" alt="" loading="lazy" decoding="async" src="' + esc(src) + '">' : '';
    return img && shiny ? '<span class="spider-shiny" title="异色">' + img + '</span>' : img;
  };
  const mon = (m) => '<span class="mon">' + (m.id ? spr(m.id, m.shiny) : m.shiny ? '✨' : '') + esc(m.name || dex.name(m.id)) + (m.level ? ' <small>Lv' + esc(m.level) + (m.rank ? ' <span class="star">★' + esc(m.rank) + '</span>' : '') + '</small>' : '') + '</span>';
  const line = (label, body) => '<div class="line"><span>' + label + '</span><span>' + body + '</span></div>';
  const empty = (text) => '<div class="empty">' + esc(text) + '</div>';
  const opt = (path, label, hint, sub, disabled) => {
    const parts = path.split('.');
    let v = PCC.store.settings;
    for (const p of parts) v = v[p];
    return '<label class="opt' + (sub ? ' sub' : '') + '"><input type="checkbox" data-set="' + path + '"' + (v ? ' checked' : '') + (disabled ? ' disabled' : '') + '><span>' + esc(label) +
      (hint ? '<small>' + esc(hint) + '</small>' : '') + '</span></label>';
  };
  /* 带开关的小标题：「这一类做不做」的开关放在标题前面，不再单独占一张卡片；sub 是 HTML */
  const headOpt = (path, title, sub) => {
    const v = path.split('.').reduce((o, k) => o[k], PCC.store.settings);
    return '<h2 class="hopt"><label><input type="checkbox" data-set="' + path + '"' + (v ? ' checked' : '') + '>' + esc(title) + '</label>' + (sub ? '<small>' + sub + '</small>' : '') + '</h2>';
  };
  const noSave = () => empty('还没读到游戏存档，进入游戏后会自动刷新。');
  /* 游戏的道具图（assets/items/<键>.png），加载不出来时只留底色 */
  const itemImg = (key) => { const src = PCC.ui.itemSprite(key); return src ? '<img class="spr item" alt="" loading="lazy" decoding="async" src="' + src + '">' : ''; };
  /* 点图选中的卡片（代替勾选框）。o = { act: data-* 属性串（没有就点不了）, on, dim, img, name, sub, tags（都是 HTML）, n: 选中时角上的序号, title,
   *   go: 点了是打开（看详情之类），不是选中 —— 不画勾 }
   * 放在 picks(...) 生成的格子里；wide = 一行一张、图在左边，用在说明较长的列表 */
  const pick = (o) => '<li class="pk' + (o.on ? ' on' : '') + (o.dim ? ' dimmed' : '') + (o.act ? (o.go ? ' go' : '') : ' off') + '"' +
    (o.act ? ' ' + o.act + ' role="button" tabindex="0"' + (o.go ? '' : ' aria-pressed="' + !!o.on + '"') : '') + (o.title ? ' title="' + esc(o.title) + '"' : '') + '>' +
    '<span class="pk-img">' + (o.img || '') + '</span><span class="pk-t"><b>' + o.name + '</b>' + (o.sub ? '<small>' + o.sub + '</small>' : '') +
    (o.tags ? '<span class="pk-tags">' + o.tags + '</span>' : '') + '</span>' + ((o.act && !o.go) || o.on ? '<i class="pk-ck">' + (o.n || '') + '</i>' : '') + '</li>';
  /* kind：'' 普通的格子；'wide' 一行一张；'mini' 小一号（队伍、对手这种几只一排的）；'dense' 图鉴 / 出没表
   * 超过一页放不下的切成横向滑页（左右滑动或点按钮翻页；无竖向滚动条，手机端上下滑动始终归外层页面）。 */
  const BOX = { wide: 6, mini: 12, dense: 16, '': 12 };
  const picks = (items, kind, none) => {
    const k = kind === true || kind === 'wide' ? 'wide' : kind || '';
    const cls = 'pks' + (k ? ' ' + k : '');
    const per = BOX[k] != null ? BOX[k] : 12;
    if (items.length <= per) {
      return '<ul class="' + cls + '">' + (items.length ? items.join('') : '<li class="pk-none dim">' + esc(none || '') + '</li>') + '</ul>';
    }
    const pages = [];
    for (let i = 0; i < items.length; i += per) pages.push('<ul class="' + cls + ' pkbox-pg">' + items.slice(i, i + per).join('') + '</ul>');
    const n = pages.length;
    const mid = n <= 7
      ? '<span class="pkbox-dots">' + pages.map((_, i) => '<button type="button" class="pkbox-dot' + (i === 0 ? ' on' : '') + '" data-pk-go="' + i + '" aria-label="第 ' + (i + 1) + ' 页"></button>').join('') + '</span>'
      : '<span class="pkbox-idx">1 / ' + n + '</span>';
    return '<div class="pkbox" data-pages="' + n + '" data-total="' + items.length + '"><div class="pkbox-track">' + pages.join('') + '</div>' +
      '<div class="pkbox-nav"><button type="button" class="pkbox-btn" data-pk-step="-1" aria-label="上一页" disabled>‹</button>' +
      mid + '<button type="button" class="pkbox-btn" data-pk-step="1" aria-label="下一页">›</button></div></div>' +
      '<div class="pkbox-n"><span>← 左右滑翻页</span><span class="pkbox-stat">第 1 / ' + n + ' 页 · 共 ' + items.length + ' 项</span></div>';
  };
  /* 只是展示的宝可梦卡片：和宝可梦升级、补图鉴的格子一样，但不能点选。
   * m = { id, shiny, level, rank, name }；o = { sub（HTML，不给就写等级和等阶）, tags, dim, act + go（点了打开什么）, title, img } */
  const monSub = (m) => [m.level ? 'Lv' + m.level : '', m.rank ? '<span class="star">★' + Math.floor(m.rank) + '</span>' : ''].filter(Boolean).join(' · ');
  const monCard = (m, o) => {
    o = o || {};
    const nm = m.name || dex.name(m.id);
    return pick({ act: o.act || '', go: !!o.act, on: !!o.on, dim: o.dim, img: o.img != null ? o.img : spr(m.id, m.shiny), name: esc(nm),
      sub: o.sub != null ? o.sub : monSub(m), tags: o.tags || '', title: o.title || nm + (m.level ? ' Lv' + m.level : '') });
  };
  /* 一组宝可梦：list 是 [m] 或 [[m, o]]；kind 同 picks，默认 'mini' */
  const monCards = (list, kind, none) => picks(list.map((x) => (Array.isArray(x) ? monCard(x[0], x[1]) : monCard(x))), kind == null ? 'mini' : kind, none);
  /* 其它应用（battle.js 等）共用的小部件 */
  PCC.html = { tag, typeChip, gem, eta, mon, spr, itemImg, pick, picks, monCard, monCards, line, empty, opt, headOpt, noSave, hours: (p, v, d) => PCC.html._hours(p, v, d) };

  /* ---------- 搜索、时长、预设队伍（好几个应用共用） ---------- */
  /* 耗时的功能都用同一组时长选项；0 = 不限 */
  PCC.HOURS = [[0, '不限']].concat(Array.from({ length: 24 }, (x, i) => [i + 1, (i + 1) + ' 小时']));
  const hours = (path, value, disabled) => '<select data-set="' + path + '" data-num' + (disabled ? ' disabled' : '') + '>' + PCC.HOURS.map((x) => '<option value="' + x[0] + '"' + (+value === x[0] ? ' selected' : '') + '>' + x[1] + '</option>').join('') + '</select>';
  PCC.html._hours = hours;
  /* 下拉框：options 是 [值, 文字] 的列表；值是数字时存成数字 */
  PCC.html.sel = (path, value, options, disabled) => '<select data-set="' + path + '"' + (typeof options[0][0] === 'number' ? ' data-num' : '') + (disabled ? ' disabled' : '') + '>' +
    options.map((x) => '<option value="' + x[0] + '"' + (String(x[0]) === String(value) ? ' selected' : '') + '>' + esc(x[1]) + '</option>').join('') + '</select>';
  /* 找最强队伍能开几个线程：2 到「CPU 核数 − 1」（最多 8，和沙盒 engine.js 的 POOL_MAX 一样）；已经选了的总在列表里 */
  const workerCounts = () => {
    const hc = (root.navigator && root.navigator.hardwareConcurrency) || 2, have = +PCC.store.settings.battleWorkers || 0, out = [];
    for (let n = 2; n <= Math.min(8, hc - 1); n++) out.push(n);
    if (have >= 2 && have <= 8 && out.indexOf(have) < 0) out.push(have);
    return out;
  };
  /* 一行「最多多久」 */
  PCC.html.hoursLine = (path, label, hint) => '<div class="opt"><span>' + label + ' ' + hours(path, path.split('.').reduce((o, k) => o[k], PCC.store.settings)) + (hint ? '<small>' + esc(hint) + '</small>' : '') + '</span></div>';
  /* 各个流程页面底下的一句：一键托管用的也是这里的设置 */
  PCC.html.hostNote = (key) => '<div class="meta" style="margin:8px 2px 0">一键托管' + (PCC.store.settings.host.steps[key] ? '会做这一步' : '里没勾这一步') + '，用这一页的设置。 <button class="btn small" data-tab="host" type="button">一键托管…</button></div>';
  PCC.pick = {
    /* 搜索框。搜的是名字里的字，或者图鉴号 */
    input: (name, hint) => '<input class="search" type="search" autocomplete="off" spellcheck="false" data-input="' + name + '" value="' + esc(PCC.ui.query(name)) + '" placeholder="' + esc(hint || '搜名字里的字，或者图鉴号') + '">',
    q: (name) => PCC.ui.query(name).trim(),
    /* 这个种类合不合搜索词：纯数字按图鉴号（完全相同，或者以它开头），否则按名字里含不含 */
    match(id, q) {
      if (!q) return true;
      if (/^\d+$/.test(q)) { const n = String(dex.num(id)); return n === String(+q) || n.indexOf(String(+q)) === 0; }
      return dex.name(id).toLowerCase().indexOf(q.toLowerCase()) >= 0;
    },
    /* 图鉴号完全相同的排最前 */
    rank: (id, q) => (/^\d+$/.test(q) && String(dex.num(id)) === String(+q) ? 0 : 1),
  };
  /* 预设队伍：地下通道按主题各存 3 支（1队 / 2队 / 3队，兼容旧版单支数组），糖果工厂按属性各存 1 支（只存宝可梦的编号）。不设 = 自动选 */
  const UNDER_SLOTS = 3;
  PCC.presets = {
    UNDER_SLOTS,
    slots: (kind) => (kind === 'under' ? UNDER_SLOTS : 1),
    all: () => PCC.store.get('presets') || { under: {}, candy: {} },
    getTeams(kind, key) {
      const p = PCC.presets.all();
      const raw = (p[kind] || {})[key];
      if (kind !== 'under') return [arr(raw).filter((x) => typeof x === 'string')];
      if (!Array.isArray(raw) || !raw.length) return Array.from({ length: UNDER_SLOTS }, () => []);
      if (typeof raw[0] === 'string') {
        const out = [raw.filter((x) => typeof x === 'string')];
        while (out.length < UNDER_SLOTS) out.push([]);
        return out;
      }
      return Array.from({ length: UNDER_SLOTS }, (_, i) => arr(raw[i]).filter((x) => typeof x === 'string'));
    },
    hasAny(kind, key) { return PCC.presets.getTeams(kind, key).some((t) => t.length > 0); },
    get(kind, key, slot) {
      const teams = PCC.presets.getTeams(kind, key);
      const i = kind === 'under' ? Math.max(0, Math.min(UNDER_SLOTS - 1, +slot || 0)) : 0;
      return arr(teams[i]);
    },
    set(kind, key, uids, slot) {
      const p = PCC.presets.all();
      p[kind] = p[kind] || {};
      if (kind === 'under') {
        const i = Math.max(0, Math.min(UNDER_SLOTS - 1, +slot || 0));
        const teams = PCC.presets.getTeams('under', key);
        teams[i] = arr(uids).filter((x) => typeof x === 'string');
        if (teams.some((t) => t.length)) p.under[key] = teams; else delete p.under[key];
      } else {
        if (uids && uids.length) p[kind][key] = uids.slice(); else delete p[kind][key];
      }
      PCC.store.set('presets', p);
    },
    size: (kind) => (kind === 'under' ? PCC.data.under.team : 6),
    edit: null,
  };
  /* 同一种（普通、异色各算一种）只能带一只 */
  const speciesKey = (m) => dex.num(dex.baseOf(m.id)) + (m.shiny ? 's' : '');
  /* 预设队伍的一行摘要 */
  PCC.presets.line = function (kind, key, s, slot) {
    const uids = PCC.presets.get(kind, key, slot);
    if (!uids.length) return '<span class="dim">没有预设，自动选最好的</span>';
    const by = new Map(PCC.world(s).ownedMons().map((m) => [m.uid, m]));
    const mons = uids.map((u) => by.get(u)).filter(Boolean);
    return monCards(mons.map((m) => ({ id: m.id, level: m.level, rank: Math.floor(m.rank || 0), shiny: !!m.shiny }))) +
      (mons.length < uids.length ? ' <small class="warnc">有 ' + (uids.length - mons.length) + ' 只已经不在了</small>' : '') +
      (mons.length < PCC.presets.size(kind) ? ' <small>其余 ' + (PCC.presets.size(kind) - mons.length) + ' 个位置自动补</small>' : '');
  };
  views.preset = function () {
    const s = PCC.app.save, e = PCC.presets.edit;
    if (!s) return noSave();
    if (!e) return empty('从「地下通道」或「每日活动」里点一个主题 / 属性来设预设队伍。');
    const size = PCC.presets.size(e.kind), D = PCC.data;
    const isUnder = e.kind === 'under';
    const slot = isUnder ? Math.max(0, Math.min(UNDER_SLOTS - 1, +e.slot || 0)) : 0;
    const theme = isUnder ? D.under.themes.find((t) => t.key === e.key) : null;
    const title = isUnder ? '地下通道「' + (theme ? theme.name : e.key) + '」· ' + (slot + 1) + '队' : '糖果工厂「' + dex.typeName(e.key) + '」属性那天';
    const owned = PCC.world(s).ownedMons(), home = new Set(arr(s.mons).map((m) => m.uid)), team = new Set(arr(s.team));
    const by = new Map(owned.map((m) => [m.uid, m]));
    const picked = PCC.presets.get(e.kind, e.key, slot).filter((u) => by.has(u));
    const q = PCC.pick.q('preset');
    // 地下通道：标出已经放进其他预设队的宝可梦，方便 6 主题 × 3 队错开配队
    const usedInOther = new Map();
    if (isUnder) {
      D.under.themes.forEach((t) => {
        PCC.presets.getTeams('under', t.key).forEach((uids, i) => {
          if (t.key === e.key && i === slot) return;
          const label = t.key === e.key ? '本主题 ' + (i + 1) + '队' : t.name + ' ' + (i + 1) + '队';
          uids.forEach((u) => { if (!usedInOther.has(u)) usedInOther.set(u, label); });
        });
      });
    }
    const slotBar = isUnder ? '<div class="seg" style="margin:8px 0 6px">' + PCC.presets.getTeams('under', e.key).map((uids, i) => {
      const n = uids.filter((u) => by.has(u)).length;
      return '<button type="button" data-act="preset-slot" data-slot="' + i + '" class="' + (i === slot ? 'on' : '') + '">' + (i + 1) + '队' + (n ? ' (' + n + '/' + size + ')' : '') + '</button>';
    }).join('') + '</div>' : '';
    let h = '<div class="card"><div class="title"><span>' + esc(title) + '</span>' + (theme ? theme.types.map(typeChip).join('') : typeChip(e.key)) + '<span class="sp"></span><small>' + picked.length + ' / ' + size + '</small></div>' +
      slotBar +
      (picked.length ? '<div class="picked">' + picked.map((u) => { const m = by.get(u); return '<button type="button" data-act="preset-toggle" data-uid="' + esc(u) + '" title="点一下移出">' + spr(m.id, m.shiny) + esc(dex.name(m.id)) + ' <small>Lv' + m.level + '</small></button>'; }).join('') + '</div>'
        : '<div class="meta" style="margin:6px 0 0">还没选，到时自动选最好的队伍。</div>') +
      (picked.length ? '<div class="acts"><button class="btn small" data-act="preset-clear" type="button">清空，改回自动</button></div>' : '') +
      '<div class="meta" style="margin:8px 0 0">选不满 ' + size + ' 只时自动补；出发时不在家、' + (isUnder ? '今天下过地下通道、' : '') + '或在冒险队伍里的也自动顶上。' + (isUnder ? '自动探险按 1队 → 2队 → 3队 依次选用可用的预设队伍。' : '') + '</div></div>';
    h += PCC.pick.input('preset');
    const list = owned.filter((m) => PCC.pick.match(m.id, q)).sort((a, b) => (PCC.pick.rank(a.id, q) - PCC.pick.rank(b.id, q)) || (b.level - a.level) || ((b.rank || 0) - (a.rank || 0)) || (dex.num(a.id) - dex.num(b.id)));
    h += picks(list.map((m) => {
      const i = picked.indexOf(m.uid), other = usedInOther.get(m.uid);
      const tgs = (!home.has(m.uid) ? tag('不在家', 'warn') : team.has(m.uid) ? tag('在冒险队伍里', '') : '') + (other ? tag(other, '') : '');
      return pick({ act: 'data-act="preset-toggle" data-uid="' + esc(m.uid) + '"', on: i >= 0, n: i >= 0 ? i + 1 : 0, img: spr(m.id, m.shiny),
        name: esc(dex.name(m.id)), sub: dex.no(m.id) + ' · Lv' + m.level + (m.rank ? ' · ★' + Math.floor(m.rank) : ''),
        tags: tgs });
    }), false, '没有符合的宝可梦。');
    return h;
  };
  PCC.presets.toggle = function (uid) {
    const s = PCC.app.save, e = PCC.presets.edit;
    if (!s || !e) return;
    const slot = e.kind === 'under' ? Math.max(0, Math.min(UNDER_SLOTS - 1, +e.slot || 0)) : 0;
    const by = new Map(PCC.world(s).ownedMons().map((m) => [m.uid, m]));
    let picked = PCC.presets.get(e.kind, e.key, slot).filter((u) => by.has(u));
    if (picked.indexOf(uid) >= 0) picked = picked.filter((u) => u !== uid);
    else {
      const m = by.get(uid);
      if (!m) return;
      if (picked.length >= PCC.presets.size(e.kind)) { PCC.ui.toast({ key: 'preset', title: '已经选满 ' + PCC.presets.size(e.kind) + ' 只了', text: '先点上面的队员移出一只。', ttl: 5000 }); return; }
      if (picked.some((u) => speciesKey(by.get(u)) === speciesKey(m))) { PCC.ui.toast({ key: 'preset', title: '同一种只能带一只', text: '队伍里已经有' + dex.name(m.id) + '了（普通和异色各算一种）。', ttl: 6000 }); return; }
      picked.push(uid);
    }
    PCC.presets.set(e.kind, e.key, picked, slot);
  };

  /* ---------- 导航与首页 ---------- */
  /* 应用图标：24×24 的线稿 */
  const ICONS = {
    snacks:'M12 8c-1-3-2-4-4-5m4 5c1-4 4-6 8-5-1 4-4 6-8 5m0 2c4-3 9-1 9 3 0 4-5 9-9 9s-9-5-9-9c0-4 5-6 9-3m-4 3v1m7-1v1m-4 3v1',
    stageBlock:'M12 2 3 7v10l9 5 9-5V7L12 2Zm-9 5 9 5 9-5m-9 5v10M8 4.25l9 5M6.5 11l2.3 1.3m-2.3 2.1 2.3 1.3',
    stageCandy:'M6 7 2 6v7l4-2M18 13l4-2v7l-4-1M12 5a7 7 0 1 1 0 14 7 7 0 1 1 0-14Zm-6 9 9-8m-6 12 9-8',
    wild:'M11 2l2.5 7L21 12l-7.5 2.5L11 22l-2.5-7.5L1 12l7.5-3zM19 2v4M17 4h4',
    stones:'M4 8l4-5h8l4 5v8l-4 5H8l-4-5zM4 8l12 13m4-13L8 21M8 3l8 18',
    mega:'M6 3c0 7 12 11 12 18M18 3c0 7-12 11-12 18M8 6h8M8 18h8M10 10h4',
    plan:'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4M8 15l2.5 2.5L16 13',
    battle: 'M12 3l7 3v5c0 4.5-3 8-7 10-4-2-7-5.5-7-10V6z',
    legend: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9 6.8 19.6l1-5.8L3.5 9.7l5.9-.8z',
    dex: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h6M15 12h6M12 9a3 3 0 100 6 3 3 0 000-6z',
    weather: 'M7 18h10a4 4 0 00.5-8A6 6 0 006 9.5 4.3 4.3 0 007 18z',
    farm: 'M4 12a8 8 0 0113.7-5.6L20 8M20 4v4h-4M20 12a8 8 0 01-13.7 5.6L4 16M4 20v-4h4',
    under: 'M6 4h12l4 6-10 11L2 10zM2 10h20M9 4l-2 6 5 11 5-11-2-6',
    plan: 'M4 6h16M4 12h10M4 18h7M17 15l3 3 3-4',
    gem: 'M12 3l6 6-6 12-6-12zM6 9h12',
    nursery: 'M12 3c3.5 0 6.5 5.5 6.5 10a6.5 6.5 0 01-13 0C5.5 8.5 8.5 3 12 3z',
    trade: 'M4 8h13l-3-3M20 16H7l3 3',
    auto: 'M12 3a9 9 0 100 18 9 9 0 000-18zM10 8.5l5.5 3.5-5.5 3.5z',
    settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4',
    hunt: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 2v5M12 17v5M2 12h5M17 12h5',
    level: 'M12 20V6M6 12l6-6 6 6M5 20h14',
    daily: 'M5 6h14v14H5zM5 10h14M9 3v4M15 3v4M9 15l2 2 4-4',
    host: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2',
    record: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13l2 2 4-4',
    evolve: 'M6 13l6-6 6 6M6 19l6-6 6 6',
    appar: 'M13 3L5 13h6l-1 8 8-11h-6z',
    wb: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 8a4 4 0 100 8 4 4 0 000-8zM12 3v5M12 16v5M3 12h5M16 12h5',
    teams: 'M8 11a3 3 0 100-6 3 3 0 000 6zM16 11a3 3 0 100-6 3 3 0 000 6zM3 19c0-3 2.5-5 5-5s5 2 5 5M13.5 14.5c.8-.3 1.6-.5 2.5-.5 2.500 0 5 2 5 5',
    forms: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM16.500 13a3.500 3.500 0 100 7 3.500 3.500 0 000-7z',
    journal: 'M4 19h16M6 16l4-5 3 3 5-7',
    casino: 'M5 5h14v14H5zM9 9h.01M15 9h.01M12 12h.01M9 15h.01M15 15h.01',
    elite: 'M4 19h16M5 16L3.5 7l5 4L12 5l3.5 6 5-4L19 16z',
    loot: 'M6 9h12l1 11H5zM9 9V7a3 3 0 016 0v2',
    fill: 'M5 4h14v16H5zM9 4v16M12 9h4M12 13h4',
    shiny: 'M11 3l1.9 5.1L18 10l-5.1 1.9L11 17l-1.9-5.1L4 10l5.1-1.9zM18 15l.9 2.1L21 18l-2.1.9L18 21l-.9-2.1L15 18l2.1-.9z',
    pokeblock: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM12 12l8-4.5M12 12v9M12 12L4 7.5',
  };
  const icon = PCC.html.homeIcon = (id) => '<i class="ic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + (ICONS[id] || ICONS.settings) + '"/></svg></i>';
  /* 分组 → 应用。status(s, now) 返回首页磁贴上的一行现状：{ text, hot }。 */
  PCC.nav = [
    { name: '对战', apps: [
      { id: 'battle', name: '道馆与联盟', desc: '胜率和最强队伍',
        status() { const n = PCC.battle && PCC.battle.nextText(); return n ? { text: n } : null; } },
    ] },
    { name: '冒险', apps: [
      { id: 'dex', name: '图鉴', desc: '还缺哪些、去哪抓',
        status(s) { const d = dexSeen(s); return d.n ? { text: '图鉴 ' + d.n + ' / ' + d.max + ' · 拥有 ' + dexCount(s) } : null; } },
      { id: 'weather', name: '天气与时段', desc: '逐小时预报',
        status() { const w = PCC.atlas && PCC.atlas.nowText(); return w ? { text: w } : null; } },
      { id: 'farm', name: '收益', desc: '哪一章最赚',
        status(s) { const l = arr(s.adv && s.adv.loops); return { text: l.length ? '循环中：' + l.map(loopName).join('、') : '现在没有设循环' }; } },
    ] },
    { name: '自动流程', apps: [
      { id: 'host', name: '一键托管', desc: '按你排的顺序做完一天的事',
        status() { const x = PCC.host; return x && x.on ? { hot: true, text: '托管中：' + (x.step ? PCC.hostPlan.nameOf(x.step) : '准备') } : null; } },
      { id: 'daily', name: '每日活动', desc: '首领、糖果工厂、对战塔、团体战', status: () => runAt('daily') },
      { id: 'evolve', name: '进化', desc: '进化了能补新图鉴的',
        status() { const t = PCC.atlas && PCC.atlas.tips(), n = t ? t.evolve.filter((e) => e.fresh !== false).length : 0; return runAt('evolve') || (n ? { text: n + ' 只现在进化就能补新图鉴' } : null); } },
      { id: 'legend', name: '传说', desc: '还没抓到的传说：胜率、去抓',
        status() { const t = PCC.atlas && PCC.atlas.tips(); return runAt('legend') || (t && t.zones.length ? { text: t.zones.length + ' 个区域开放着' } : null); } },
      { id: 'elite', name: '精英', desc: '精英档的胜率、自动去打', status: () => runAt('elite') },
      { id: 'loot', name: '寻找道具', desc: '独特道具、燃烧虫的蛋', status: () => runAt('loot') },
      { id: 'fill', name: '补图鉴', desc: '列出还缺的，选要补哪些', status: () => runAt('fill') },
      { id: 'shiny', name: '异色狩猎', desc: '挂着刷缺的异色', status: () => runAt('shiny') },
      { id: 'level', name: '宝可梦升级', desc: '挂着轮流练一批', status: () => runAt('level') },
      { id: 'appar', name: '收集洛托姆', desc: '洛托姆的五种形态', status: () => runAt('appar') },
      { id: 'wb', name: '世界首领', desc: '每天的攻击、打阿尔宙斯', status: () => runAt('wb') },
    ] },
    { name: '探险与培育', apps: [
      { id: 'under', name: '地下通道', desc: '探险、化石、晶洞',
        status(s, now) {
          const u = PCC.underground.analyze(s, now);
          if (!u.ready) return null;
          const runs = u.runs.filter((r) => r.ready);
          const hot = runs.some((r) => r.shinyFossils.some((f) => !f.dup));
          if (!runs.length) return { text: '没有队伍在探险 · 今天还能派 ' + u.quota.left + ' 趟' };
          const back = runs.filter((r) => r.done).length;
          return { hot, text: (back ? back + ' 队可领回' : runs.length + ' 队探险中') + (hot ? ' · 有异色化石' : '') };
        } },
      { id: 'nursery', name: '培育屋', desc: '孵蛋与自动喂果',
        status(s, now) {
          const a = PCC.nursery.analyze(s, now);
          if (!a.ready) return null;
          const ripe = a.eggs.filter((e) => e.ready).length;
          if (!a.breeding) return { text: a.why || '现在不会生蛋', hot: ripe > 0 };
          return { hot: ripe > 0, text: ripe ? ripe + ' 颗蛋可以孵化' : '蛋 ' + a.eggs.length + '/' + a.capacity };
        } },
    ] },
    { name: '收藏', apps: [
      { id: 'teams', name: '队伍', desc: '保存、预选、分享码',
        status() { const n = PCC.extras ? PCC.extras.teams.all().length : 0; return n ? { text: '保存了 ' + n + ' 支' } : null; } },
      { id: 'forms', name: '形态', desc: '洛托姆、阿尔宙斯……各种样子' },
      { id: 'trade', name: '交换', desc: '异色的等待期',
        status(s, now) {
          const t = PCC.trade.analyze(s, now);
          const n = t.list.filter((x) => x.status === 'cooling').length;
          return { text: n ? n + ' 只异色还在等待期' : '没有等待中的异色' };
        } },
      { id: 'pokeblock', name: '宝可方块', desc: '彩虹预测与口味规划',
        status(s) {
          if (!PCC.pokeblock) return null;
          const inv = PCC.pokeblock.inventory(s);
          const colorSum = PCC.pokeblock.ORDER.reduce((sum, k) => sum + (inv.colors[k] || 0), 0);
          return { text: '彩虹 ×' + inv.rainbow + ' · 彩块 ×' + colorSum };
        } },
    ] },
    { name: '系统', apps: [
      { id: 'auto', name: '自动化', desc: '节奏与自动操作',
        status() { const n = PCC.running().length; return n ? { hot: true, text: '运行中：' + PCC.running().map((x) => x.name).join('、') } : { text: '全部关闭' }; } },
      { id: 'journal', name: '日志', desc: '每小时挣多少、每天的记录、做过的事',
        status() { const r = PCC.extras && PCC.extras.journal.rate(); return r && r.ready ? { text: '₽ ' + money(r.perHour) + ' / 小时' } : null; } },
      { id: 'casino', name: '游戏城', desc: '老虎机 6 倍率、弹珠台与自动',
        status(s) {
          const ca = PCC.auto && PCC.auto.casino;
          if (ca && ca.on) return { hot: true, text: '运行中：' + (ca.kind === 'pachi' ? '自动弹珠台' : '自动老虎机') };
          if (!PCC.casino || !s) return null;
          const d = PCC.app.memo('casino:tile', () => PCC.casino.analyzeSlots(s, 50));
          if (d.bestPeak) return { text: '最赚 ×' + d.bestPeak.mult + '（转' + d.bestPeak.stop + '转 · ' + d.bestPeak.ratio.toFixed(1) + '×）' };
          return null;
        } },
      { id: 'settings', name: '设置', desc: '显示、提醒、数据' },
    ] },
  ];
  /* 这个应用对应的流程正在跑：磁贴上亮起来 */
  function runAt(tab) {
    const c = PCC.runs && PCC.runs.cur;
    return c && PCC.runs.tabOf(c) === tab ? { hot: true, text: '运行中' + (c.opts.label ? '：' + c.opts.label : '') } : null;
  }
  /* 首页上不占磁贴、但有自己标题的页面 */
  PCC.titles = { mon: '宝可梦', preset: '预设队伍', preselect: '预选' };

  /* 图鉴、徽章的数（core.js，和游戏各处显示的算法一样） */
  const dexCount = (s) => PCC.dexCount(s), dexSeen = (s) => PCC.dexSeen(s), badgeCount = (s) => PCC.badgeCount(s);
  /* 循环的显示名：章节号 → 章节名，'L' / 'L:<地区>' → 某地区联盟 */
  function loopName(key) {
    const D = PCC.data;
    if (/^\d+$/.test(String(key))) return (D.chapterNames && D.chapterNames[+key]) || '第 ' + key + ' 章';
    const reg = String(key) === 'L' ? 'kanto' : String(key).slice(2);
    const r = D.regions.find((x) => x.key === reg);
    return (r ? r.name : reg) + '联盟';
  }
  PCC.loopName = loopName;
  /* 正在运行的自动操作（「自动化」页和首页都要列） */
  PCC.running = function () {
    const st = PCC.store.settings, out = [];
    if (st.auto.on) out.push({ id: 'nursery', name: '培育屋', status: PCC.app.autoStatus || '等待中…' });
    if ((st.renew || []).length) out.push({ id: 'berry', name: '树果续用', status: PCC.app.berryStatus || '等待中…' });
    const c = PCC.runs && PCC.runs.cur, hosting = PCC.host && PCC.host.on;
    if (hosting) out.push({ id: 'host', name: '一键托管' + (PCC.host.step ? '：' + PCC.hostPlan.nameOf(PCC.host.step) + (PCC.host.target ? '（' + PCC.host.target.name + '）' : '') : ''), status: PCC.host.status || '…', tab: 'host' });
    if (c && !(hosting && c.by === 'host')) out.push({ id: 'run', name: PCC.runs.name(c.kind) + (c.opts.label ? '：' + c.opts.label : ''), status: c.status || '…', tab: PCC.runs.tabOf(c) });
    if (st.underAuto) out.push({ id: 'under', name: '自动探险', status: (PCC.runs && PCC.runs.under.status) || '等待中…', tab: 'under' });
    if (st.buddyAuto) out.push({ id: 'buddy', name: '自动伙伴', status: (PCC.runs && PCC.runs.buddy.status) || '等待中…', tab: 'settings' });
    if (PCC.auto && PCC.auto.casino && PCC.auto.casino.on) out.push({ id: 'casino', name: PCC.auto.casino.kind === 'pachi' ? '自动弹珠台' : '自动老虎机', status: PCC.auto.casino.status || '运行中…', tab: 'casino' });
    return out;
  };

  /* 首页的「现在可以做的事」：先用存档就能看出来的，再加上引擎算好的（如果已经启动过） */
  function todo(s, now) {
    const list = [], D = PCC.data;
    const push = (icon, text, tab, hot, sub) => list.push({ icon, text, tab, hot: !!hot, sub: sub || '' });
    const A = D.advent;
    if (A && A.from && A.to) {
      const fromMs = Date.parse(A.from), toMs = Date.parse(A.to);
      const got = (s.advent && s.advent.got) || {};
      const active = (A.on || Object.keys(got).length > 0) && now >= fromMs && now < toMs;
      if (active) {
        const pd = PCC.parisDay ? PCC.parisDay(now) : '';
        const mm = +pd.slice(5, 7), dd = +pd.slice(8, 10);
        const unlocked = mm === 12 ? Math.min(A.days || 24, dd) : 0;
        let left = 0;
        for (let i = 1; i <= unlocked; i++) if (!got[i]) left++;
        if (left > 0) push('🎄', '降临节日历：还有 ' + left + ' 格未打开', PCC.runs ? 'daily' : 'home', true, '12 月 31 日前可在游戏内领取');
      }
    }
    const a = PCC.nursery.analyze(s, now);
    if (a.ready) {
      const ripe = a.eggs.filter((e) => e.ready);
      if (ripe.length) push('🥚', ripe.length + ' 颗蛋可以孵化', 'nursery', false);
    }
    const u = PCC.underground.analyze(s, now);
    if (u.ready) {
      const runs = u.runs.filter((r) => r.ready);
      const win = runs.find((r) => (r.done || r.recalled) && r.shinyFossils.some((f) => !f.dup));
      if (win) push('💎', '领回时有异色化石', 'under', true, (win.bay + 1) + ' 号位 · ' + win.themeName);
      const back = runs.filter((r) => r.done && !r.recalled).length;
      if (back) push('⛏', back + ' 支探险队可以领回', 'under');
    }
    const B = D.buffs && D.buffs.berries;
    if (B) {
      for (const fam of Object.keys(s.buffs || {})) {
        const b = s.buffs[fam];
        if (b && B[b.key] && b.until > now && b.until - now < 20 * 60000) list.push({ icon: '🍓', text: dex.itemName(b.key) + '快到期了', tab: 'auto', hot: false, subHtml: '还剩 ' + eta(b.until) });
      }
    }
    const t = PCC.atlas && PCC.atlas.tips();
    if (t) {
      const evo = t.evolve.filter((e) => e.fresh !== false);
      if (evo.length) push('⬆', evo.length + ' 只现在进化就能补新图鉴', 'evolve', false, evo.slice(0, 3).map((e) => e.name + ' → ' + e.toName).join('、'));
      if (t.zones.length) push('⭐', t.zones.length + ' 个传说区域开放着', 'legend', false, t.zones.slice(0, 3).map((z) => z.name).join('、'));
      const roam = t.roam.filter((r) => r.open);
      if (roam.length) push('🌀', '游走传说：' + roam.slice(0, 2).map((r) => r.name + '在' + r.chapter).join('、'), 'legend');
      if (t.capped && t.cap < PCC.data.maxLevel) push('📈', '队伍全员到了等级上限 ' + (t.cap || ''), 'battle', false, '打下一个道馆才能继续升级');
    }
    return list;
  }
  PCC.todo = todo;

  views.home = function () {
    const s = PCC.app.save, now = PCC.now(), D = PCC.data;
    if (!s) return '<div class="hero">' + (PCC.ui.avatar ? '<span class="ring"><img alt="" src="' + PCC.ui.avatar + '"></span>' : '') + '<div class="who"><b>PokeCatch传说精英</b><small>还没读到游戏存档，进入游戏后会自动刷新。</small></div></div>' + tilesHtml(null, now) + sign();
    const adv = s.adv || {};
    const reg = D.regions[D.chapters[adv.chapter || 0]];
    const where = adv.zone ? '正在挑战传说区域' : adv.event ? '正在参加活动' : (reg ? reg.name + ' · ' : '') + loopName(adv.chapter || 0);
    const ds = dexSeen(s), bc = badgeCount(s);
    let h = '<div class="hero">' + (PCC.ui.avatar ? '<span class="ring"><img alt="" src="' + PCC.ui.avatar + '"></span>' : '') +
      '<div class="who"><b>' + esc((s.trainer && s.trainer.name) || '训练家') + '</b><small>' + esc(where) + '</small>' +
      '<div class="facts"><span>图鉴 <b>' + ds.n + '</b> / ' + ds.max + '</span><span>徽章 <b>' + bc.n + '</b>' + (bc.max ? ' / ' + bc.max : '') + '</span><span>₽ <b>' + money(s.money || 0) + '</b></span></div></div></div>';
    const chips = PCC.atlas ? PCC.atlas.chips() : '';
    if (chips) h += '<div class="chips">' + chips + '</div>';
    if (PCC.host) h += PCC.host.homeCard();
    let list = [];
    try { list = todo(s, now); } catch (e) { list = []; }
    h += '<h2>现在可以做的事' + (PCC.atlas && PCC.engine.supported ? '<small>' + PCC.atlas.tipsLink() + '</small>' : '') + '</h2>';
    h += list.length ? '<div class="card flat">' + list.map((x) => '<button type="button" class="todo' + (x.hot ? ' hot' : '') + '" data-tab="' + esc(x.tab) + '"><i>' + x.icon + '</i><span><b>' + esc(x.text) + '</b>' +
      (x.subHtml ? '<small>' + x.subHtml + '</small>' : x.sub ? '<small>' + esc(x.sub) + '</small>' : '') + '</span><em>›</em></button>').join('') + '</div>'
      : '<div class="card"><span class="dim">现在没有要紧的事。</span></div>';
    return h + tilesHtml(s, now);
  };
  const sign = () => '<p class="sign">PokeCatch传说精英 ' + esc(PCC.app.version || '') + ' · 每日助手</p>';
  /* 按键的颜色，按分组（对战、冒险、自动流程、探险与培育、收藏、系统）：图鉴机上的红、绿、蓝、黄，加上紫和灰 */
  const GROUP_COLORS = ['#e2413f', '#3aa864', '#2b9de6', '#e39a17', '#8f68dc', '#68778f'];
  function tilesHtml(s, now) {
    let h = '';
    PCC.nav.forEach((group, gi) => {
      const c = GROUP_COLORS[gi % GROUP_COLORS.length];
      h += '<h2 class="grp" style="--c:' + c + '">' + esc(group.name) + '</h2><div class="tiles" style="--c:' + c + '">' + group.apps.map((a) => {
        let st = null;
        if (s && a.status) { try { st = a.status(s, now); } catch (e) { st = null; } }
        const sub = st && st.text ? st.text : a.desc;
        return '<button type="button" class="tile' + (st && st.hot ? ' hot' : '') + '" data-tab="' + a.id + '" title="' + esc(a.name + ' · ' + sub) + '">' + icon(a.id) + '<span><b>' + esc(a.name) + '</b><small>' + esc(sub) + '</small></span></button>';
      }).join('') + '</div>';
    });
    return h;
  }

  function lootText(sum) {
    const D = PCC.data, parts = [];
    if (sum.money) parts.push('₽ ' + money(sum.money));
    if (sum.shards) parts.push('碎片 ×' + sum.shards);
    sum.geodes.forEach((n, t) => { if (n) parts.push(D.geodeNames[t] + ' ×' + n); });
    const candyN = (sum.items && sum.items['rare-candy']) || 0;
    if (candyN) parts.push('神奇糖果 ×' + Math.round(candyN));
    const items = Object.keys(sum.items).filter((id) => id !== 'rare-candy');
    items.slice(0, 6).forEach((id) => parts.push(dex.itemName(id) + (sum.items[id] > 1 ? ' ×' + sum.items[id] : '')));
    if (items.length > 6) parts.push('等 ' + items.length + ' 种道具');
    if (sum.plates.length) parts.push('石板 ×' + sum.plates.length + '（' + sum.plates.map((p) => D.plateNames[p.type] || p.type).join('、') + '）');
    if (sum.fossils.length) parts.push('化石 ×' + sum.fossils.length);
    return parts.length ? esc(parts.join(' · ')) : '<span class="dim">暂无</span>';
  }

  /* ---------- 地下通道 ---------- */
  /* 化石是否异色只看领回时取到的计数（存档的 fossilN，每块 +1），和层数、召回时机无关 */
  function fossilNote(run) {
    const shiny = run.shinyFossils;
    if (!shiny.length) return '';
    const names = shiny.map((f) => f.name + (f.dup ? '（已有同种异色，领回会换成经验）' : '')).join('、');
    return '<div class="note hot">✨ <b>' + (run.done || run.recalled ? '领回时' : '回来后领回时') + ' ' + esc(names) + ' 是异色</b></div>';
  }
  function runCard(run, now) {
    const D = PCC.data, U = D.under;
    if (!run.ready) return '<div class="card"><div class="title"><span>' + (run.bay + 1) + ' 号位</span></div><div class="meta">' + esc(run.why) + '</div></div>';
    const theme = U.themes.find((t) => t.key === run.theme);
    const status = run.recalled ? tag('已召回', 'warn') : run.done ? tag('可领回', 'ok') : tag('探险中', 'gold');
    const span0 = Math.max(1, run.finalFloor - (run.from - 1));
    const pct = Math.max(0, Math.min(100, Math.round(100 * (run.current - (run.from - 1)) / span0)));
    const why = run.recalled ? '已召回'
      : run.cleared ? '能走完全部 ' + U.floors + ' 层'
      : run.lost === 'guard' ? '会倒在第 ' + (run.finalFloor + 1) + ' 层的守卫'
      : run.lost === 'wild' ? '会倒在第 ' + (run.finalFloor + 1) + ' 层的野生宝可梦'
      : '最远到第 ' + run.finalFloor + ' 层';
    let h = '<div class="card' + (run.shinyFossils.some((f) => !f.dup) ? ' hot' : '') + '">' +
      '<div class="title"><span>' + (run.bay + 1) + ' 号位 · ' + esc(run.themeName) + '</span>' + (theme ? theme.types.map(typeChip).join('') : '') + '<span class="sp"></span>' + status + '</div>' +
      '<div class="bar' + (run.done ? ' done' : '') + '"><i style="width:' + pct + '%"></i></div>' +
      '<div class="meta">已打完 <b>' + run.current + '</b> 层 / 共 ' + run.finalFloor + ' 层' + (run.from > 1 ? '（从第 ' + run.from + ' 层出发）' : '') + ' · ' + esc(why) + '</div>';
    h += line('返回', run.done ? '<span class="good">队伍已经可以领回</span>' : esc(clock(run.end, now)) + '（还有 ' + eta(run.end, false, '已返回') + '）');
    h += '<div class="meta" style="margin:6px 0 0">队伍</div>' + monCards(run.team);
    if (run.done) h += line('战利品', lootText(run.lootNow));
    else { h += line('目前', lootText(run.lootNow)); h += line('全程', lootText(run.lootFinal)); }
    const miles = run.done ? run.milestonesNow : run.milestonesFinal;
    if (miles.length) {
      h += line('里程碑', esc(miles.map((m) => '首次到第 ' + m.floor + ' 层' + (m.geode != null ? '：' + D.geodeNames[m.geode] + ' ×1' : '：纪念奖励')).join(' · ')));
    }
    const fossils = run.done || run.recalled ? run.fossilsNow : run.fossils;
    if (!fossils.length) h += line('化石', '<span class="dim">这趟没有化石</span>');
    else {
      h += line('化石', fossils.map((f) => esc(f.name) + ' <small>第 ' + f.dropFloor + ' 层获得 · ' +
        (f.shiny ? '<span class="good">异色</span>' : '不是异色') + '</small>').join('<br>'));
    }
    h += fossilNote(run) + '</div>';
    return h;
  }

  /* ---------- 本地模拟（s.under.n + fixedRoll + awayDice） ---------- */
  function geodePillsHtml(geodes, gShort, showLow = true) {
    const out = [];
    const n = Math.max((gShort || []).length, (geodes || []).length, 4);
    const minT = showLow ? 0 : 3;
    for (let t = n - 1; t >= minT; t--) {
      const c = (geodes && geodes[t]) || 0;
      if (c > 0) out.push('<span class="up-g up-g' + t + '">' + c + esc((gShort && gShort[t]) || ('晶洞' + t)) + '</span>');
    }
    return out.length ? '<span class="up-geodes">' + out.join('') + '</span>' : '<span class="up-g up-g0">' + (showLow ? '无晶洞' : '无传说/至尊') + '</span>';
  }

  function exactRunHtml(out, s) {
    if (!out) return '';
    const D = PCC.data, U = D.under;
    const gShort = (D.geodeNames || ['普通', '少见', '稀有', '传说', '至尊']).map((x) => x.replace('晶洞', ''));
    const ex = PCC.underground && PCC.underground.exactLoot
      ? PCC.underground.exactLoot(s, out.theme, out.from, out.floors, out.runN)
      : null;
    const lostText = out.capped
      ? '队伍本地模拟可通过 <b>F' + out.reached + '</b>'
      : out.cleared
      ? '<span class="good">走完全部 F' + U.floors + '</span>'
      : out.lost === 'guard'
        ? '倒在 <b>F' + (out.floors + 1) + '</b> 守卫' + (out.lostFoe ? '（' + esc(dex.name(out.lostFoe)) + '）' : '')
        : out.lost === 'wild'
          ? '倒在 <b>F' + (out.floors + 1) + '</b> 野生' + (out.lostFoe ? '（' + esc(dex.name(out.lostFoe)) + '）' : '')
          : '止步 <b>F' + out.floors + '</b>';
    let h = '<div class="note"><b>本地单次 #' + out.runN + ' </b>（F' + out.from + '出发）' + (out.floors < out.from ? '起始层未通过' : (out.capped ? '按上限计算到 <b>F' : '通过 <b>F') + out.floors + '</b>') + ' · 预计耗时 <b>' + esc(span(out.ms)) + '</b> · ' + lostText;
    h += '<div class="meta">队员、起点、洞穴或出发顺序变化后需重新计算。</div>';
    h += '<div class="up-sum">' + geodePillsHtml(out.loot && out.loot.geodes, gShort) +
      ((out.loot && out.loot.candy) ? '<span>🍬 糖果 <b>' + Math.round(out.loot.candy) + '</b></span>' : '') +
      '<span>碎片 <b>' + ((out.loot && out.loot.shards) || 0) + '</b></span>' +
      (out.loot && out.loot.money ? '<span>₽ <b>' + money(out.loot.money) + '</b></span>' : '') + '</div>';
    if (ex && ex.ready) {
      if (ex.shinyFossils.length) {
        h += '<div class="up-hi ok">✨ <b class="good">异色化石</b>：' +
          ex.shinyFossils.map((f) => '<b>F' + f.floor + '</b> ' + esc(f.name) + (f.dup ? '（已有同种异色）' : '（首次新闪）')).join(' · ') + '</div>';
      }
      if (ex.plates.length) {
        h += '<div class="up-hi gold">石板：' +
          ex.plates.map((p) => '<b>F' + p.floor + '</b> <b>' + esc(p.name) + '</b>').join(' · ') + '</div>';
      }
    }
    h += '</div>';
    return h;
  }
  PCC.html.exactUnderHtml = exactRunHtml;

  function underFold(title, key, open, body, aside) {
    return '<section class="under-fold"><div class="under-fold-head"><button type="button" class="under-fold-title" data-act="under-fold" data-key="' +
      key + '" aria-controls="under-fold-' + key + '" aria-expanded="' + open + '">' + title +
      '<span aria-hidden="true"></span></button>' + (aside || '') +
      '</div><div class="under-fold-content" id="under-fold-' + key + '"' +
      (open ? '' : ' hidden') + '>' + body + '</div></section>';
  }

  function underPredTarget(q) {
    const maxF = (PCC.data.under && PCC.data.under.floors) || 500;
    const raw = PCC.store.settings.underPredTo;
    return { maxF, to: Math.max(1, Math.min(maxF, Math.floor(raw > 0 ? raw : (q.best || 100)))) };
  }

  function underReturnToggleHtml() {
    const enabled = PCC.store.get('spiderMineReturnEta', false) === true;
    return '<button type="button" role="switch" class="up-auto-btn under-return-toggle' + (enabled ? ' on' : '') +
      '" data-act="under-return-time" aria-checked="' + enabled +
      '"><span>显示归来时间</span><span class="up-auto-track" aria-hidden="true"><i class="up-auto-knob"></i></span></button>';
  }

  // 透视看未来几趟：0–30，0 表示不列出后续趟次
  function underPredTrips() {
    const n = Math.floor(+PCC.store.settings.underPredTrips);
    return Number.isFinite(n) ? Math.max(0, Math.min(30, n)) : 10;
  }

  // 透视列表和手动排班共用这个开关
  function underLowValueHtml() {
    const on = !!PCC.store.settings.underPredLowValue;
    return '<button type="button" class="up-auto-btn' + (on ? ' on' : '') + '" data-act="under-pred-low" aria-pressed="' + on +
      '" title="开启后显示稀有、少见、普通晶洞与神奇糖果数量"><span>显示低价值</span><span class="up-auto-track"><i class="up-auto-knob"></i></span></button>';
  }

  function underDispatchMeta(q, showPredInput) {
    let predInput = '';
    if (showPredInput) {
      const { maxF, to } = underPredTarget(q);
      predInput = underLowValueHtml() + '<label class="up-top-pred">设置观看层数 <input class="up-num" type="number" min="1" max="' + maxF +
        '" value="' + to + '" data-set="underPredTo" data-num inputmode="numeric"> 层</label>';
    }
    return '<div class="meta up-top-meta"><span class="under-dispatch-status">今天已派 <b>' + q.sent +
      '</b> / ' + q.perDay + ' 趟' +
      '</span><div class="under-dispatch-tools">' + predInput + '<label class="up-rcnt"><span>透视</span>' +
      '<input class="up-num" type="number" min="0" max="30" step="1" inputmode="numeric" aria-label="透视未来几趟" value="' + underPredTrips() +
      '" data-under-trips><span>趟</span></label></div></div>';
  }

  function exactPredHtml(u, s, topMeta = '') {
    if (!PCC.underground || !PCC.underground.nextMatrix) return '';
    const D = PCC.data, U = D.under, st = PCC.store.settings, q = u.quota;
    const now = PCC.now();
    const radarCount = underPredTrips();
    const offset = Math.max(0, Math.min(radarCount - 1, Math.floor(+st.underPredOffset || 0)));
    const baseN = PCC.underground.nextRunIndex(s);
    const runN = baseN + offset;
    const { to } = underPredTarget(q);
    // 手动排班用自己的上限层数，和顶部只管透视列表的观看层数互不影响
    const manualCap = PCC.app.underManualCap();
    const pending = PCC.underground.pendingCounters(s, now);
    const radar = radarCount && PCC.underground.nextRadar ? PCC.underground.nextRadar(s, now, { count: radarCount, to, pending }) : null;
    const autoTheme = !st.underPredAll;
    const mx = PCC.underground.nextMatrix(s, now, { offset, to: manualCap.to, allThemes: !autoTheme, pending });
    const folded = PCC.caps?.underFolds === true;
    const returnToggle = folded ? underReturnToggleHtml() : '';
    if (!mx.ready) {
      const reason = '<div class="note">' + esc(mx.why) + '</div>';
      return folded ? underFold('派遣与预测', 'dispatch', !!st.underDispatchOpen, topMeta + reason, returnToggle) +
        underFold('自动配队', 'team', !!st.underTeamOpen, reason) : reason;
    }

    const gShort = (D.geodeNames || ['普通', '少见', '稀有', '传说', '至尊']).map((x) => x.replace('晶洞', ''));
    let h = '<div class="card">';

    h += '<div class="note">'+(D.solo?'预览假设每队都能通过第 '+to+' 层。每日规划会按队伍实际能打到的楼层核算收益。':'以下结果按本地探险序号模拟，实际派队时可能不同。')+'</div>';
    const plan82=PCC.planner?.result;
    const assigned82=new Map();
    if(D.solo&&plan82?.day82&&PCC.planner.validPlan(plan82,s)){
      for(const x of plan82.slots)assigned82.set(x.runN,{x,now:true});
      for(const x of plan82.forecast)if(x.day82||x.hold80)assigned82.set(x.runN,{x,now:false});
      const actual=plan82.slots.find(x=>x.runN===runN),reserve=plan82.forecast.find(x=>x.runN===runN);
      const entry=actual||reserve;
      if(entry)h+='<div class="guide-tip"><b>每日规划 · #'+runN+'</b>　'+(actual?
        '第 '+(actual.bay+1)+' 洞 · '+actual.from+' 层起 · '+(actual.floors<actual.from?'未过起点':'预计打完 '+actual.floors+' 层'):
        '后续预留 · 洞位刷新后复核')+'<br>'+entry.team.map(m=>esc((m.shiny?'★':'')+dex.name(m.id))).join(' / ')+
        '<br>预计传说 ×'+Number(entry.geodes[3].toFixed(2))+' · 至尊 ×'+Number(entry.geodes[4].toFixed(2))+'</div>';
    }
    if(D.solo&&!q.left)h+='<div class="meta">今日次数已用完，仍可查看后续序号。重置后按可用队员和实际洞位重新规划。</div>';
    const showLow = !!st.underPredLowValue;
    // 1. 未来 N 趟雷达横条列表
    if (radar && radar.ready && radar.trips.length) {
      if(assigned82.size)h+='<div class="meta">彩色标签为预览。下方「本轮」「预留」显示配队后预计拿到的传说与至尊合计。</div>';
      h += '<div class="up-radar">' + radar.trips.map((tr) => {
        const entry=assigned82.get(tr.runN);
        const line=entry?'<span class="up-yield'+(entry.now?' now':'')+'">'+(entry.now?'本轮 ':'预留 ≈')+
          Number((entry.x.geodes[3]+entry.x.geodes[4]).toFixed(2))+'</span>':'';
        const label = tr.offset === 0 ? '下一趟' : '+' + tr.offset + '趟';
        const todayAttempt = folded && tr.offset < q.left
          ? '<span class="up-today-attempt">今日第' + (q.sent + tr.offset + 1) + '次</span>'
          : '';
        const parts = [];
        if (tr.plateCount) parts.push('<span class="up-g up-g3">' + tr.plateCount + '石板</span>');
        if (tr.superGeodes) {
          const supFl = arr(tr.superFloors).length ? '（F' + arr(tr.superFloors).join('/F') + '）' : '';
          parts.push('<span class="up-g up-g4">' + tr.superGeodes + '至尊' + supFl + '</span>');
        }
        if (tr.legendGeodes) parts.push('<span class="up-g up-g3">' + tr.legendGeodes + '传说</span>');
        if (showLow) {
          if (tr.rareGeodes) parts.push('<span class="up-g up-g2">' + tr.rareGeodes + '稀有</span>');
          if (tr.uncommonGeodes) parts.push('<span class="up-g up-g1">' + tr.uncommonGeodes + '少见</span>');
          if (tr.commonGeodes) parts.push('<span class="up-g up-g0">' + tr.commonGeodes + '普通</span>');
          if (tr.candy) parts.push('<span class="up-g up-g-candy">' + tr.candy + '糖果</span>');
        }
        if (!parts.length && tr.rareGeodes) parts.push('<span class="up-g up-g2">' + tr.rareGeodes + '稀有</span>');
        if (!parts.length) parts.push('<span class="up-g up-g0">无传说/至尊</span>');
        return '<button type="button" class="up-rt' + (tr.superGeodes ? ' has-sup' : '') + (tr.offset === offset ? ' on' : '') + '" data-act="under-pred-offset" data-offset="' + tr.offset + '">' +
          '<span class="rt-h"><b>' + label + '</b><span class="rn">#' + tr.runN + '</span>' + todayAttempt + '</span>' +
          '<span class="rb up-rb-tags">' + parts.join('') + '</span>'+line+'</button>';
      }).join('') + '</div>';
    }

    const dispatch = folded ? underFold('派遣与预测', 'dispatch', !!st.underDispatchOpen, topMeta + h + '</div>', returnToggle) : '';
    if (folded) h = '<div class="card">';

    // 2. 手动排班的上限层数
    const capBusy = !!PCC.app.predSearch?.running;
    h += '<div class="up-bar">' +
      '<span class="up-cap btn-has-tip"><button type="button" class="up-cap-btn' + (manualCap.on ? ' on' : '') +
      '" data-act="under-manual-cap" aria-pressed="' + manualCap.on + '"' + (capBusy ? ' disabled' : '') + '>上限层数</button>' +
      '<input class="up-num" type="number" min="1" step="1" inputmode="numeric" aria-label="手动排班上限层数" value="' + manualCap.depth +
      '" data-under-cap' + (manualCap.on && !capBusy ? '' : ' disabled') + '>' +
      '<span class="info-tip" aria-hidden="true" data-tip="开启后，手动排班的起始层对比、掉落和模拟搜队只计算到所填层数（含）。关闭时按默认 430 层对比，搜队按队伍实际到达层数结算。与顶部观看层数、空闲排班、十次排班互不影响。">ⓘ</span></span></div>';

    // 应用结果放在折叠栏外面，收起「保留配队」时也看得到
    const applyMessage = PCC.app?.searchMessage;
    const reservedSection = folded ? (applyMessage ? '<p class="meta up-apply-message" role="status">' + esc(applyMessage) + '</p>' : '') +
      '<details class="up-reserved-section"><summary>保留配队</summary>' + underReservedTeamHtml(s) + '</details>' : '';
    if (!mx.byStart || !mx.byStart.length) {
      const message = h + '<div class="meta">目标层低于已解锁出发层。</div></div>';
      return folded ? dispatch + underFold('自动配队', 'team', !!st.underTeamOpen, message) + reservedSection : message;
    }

    const curStart = mx.byStart.find((r) => r.from === st.underPredFrom) || mx.byStart[0];
    const remainingThemes = mx.themes;
    const pickableThemes = autoTheme
      ? remainingThemes.filter(item => item.theme.key !== 'ancient' && item.theme.key !== 'dark')
      : remainingThemes;
    const curThemeObj = pickableThemes.find((t) => t.theme.key === st.underPredTheme) || pickableThemes[0];
    const curThemeKey = curThemeObj ? curThemeObj.theme.key : curStart.theme;
    const ex = mx.rows.find((r) => r.theme === curThemeKey && r.from === curStart.from) || curStart;

    // 3. 按出发层去重的对比卡片网格
    h += '<div class="up-sgrid' + (mx.byStart.length === 1 ? ' one' : '') + '">' + mx.byStart.map((r, idx) => {
      const isOn = r.from === curStart.from;
      const isBest = idx === 0 && mx.byStart.length > 1;
      const badges = [];
      const rShiny = Array.isArray(r.shinyFossils) ? r.shinyFossils : [];
      const rPlates = Array.isArray(r.plates) ? r.plates : [];
      if (r.freshShiny) badges.push(tag('✨新闪×' + r.freshShiny, 'ok'));
      else if (rShiny.length) badges.push(tag('✨异色×' + rShiny.length, 'ok'));
      if (rPlates.length) badges.push(tag('石板×' + rPlates.length, 'gold'));
      const rightTag = isBest
        ? tag('推荐', 'gold')
        : (r.bonus > 1 ? '<span class="tag">×' + r.bonus.toFixed(2) + '</span>' : '');
      const rCandy = (r.sum && r.sum.items && r.sum.items['rare-candy']) || 0;
      const rCandyHtml = showLow && rCandy > 0 ? ' <span class="up-g up-g-candy">' + Math.round(rCandy) + '糖果</span>' : '';
      return '<button type="button" class="up-sc' + (isBest ? ' best' : '') + (isOn ? ' on' : '') + '" data-act="under-pred-from" data-from="' + r.from + '">' +
        '<div class="up-sc-h"><b>F' + r.from + ' 起</b>' + rightTag + '</div>' +
        (badges.length ? '<div class="up-sc-b">' + badges.join('') + '</div>' : '') +
        '<div class="up-sc-b">' + geodePillsHtml((r.sum && r.sum.geodes) || [], gShort, showLow) + rCandyHtml + '</div>' +
        '<div class="up-sc-f"><span>折合 <b>' + Math.round(r.shardEq) + '</b> 碎片</span>' +
        (r.peakFloor ? '<span>· 最后大奖@<b>F' + r.peakFloor + '</b></span>' : '') + '</div></button>';
    }).join('') + '</div>';

    // 4. 主题切换条 + 「自动」开关（开=自动判断空闲主题并排除远古/幽暗；关=全部主题横排无序号）
    const hasPlate = curStart.plates.length > 0;
    const themeBtns = pickableThemes.map((item) => {
      const tk = item.theme.key;
      const isOn = tk === curThemeKey;
      const pList = hasPlate && curStart.plateByTheme && curStart.plateByTheme[tk];
      const pHint = pList && pList.length
        ? '<small>→' + esc(pList.map((p) => p.name.replace('石板', '')).join('/')) + '</small>'
        : '';
      const nameTxt = item.theme.name;
      return '<button type="button" class="up-th' + (isOn ? ' on' : '') + '" data-act="under-pred-theme" data-theme="' + esc(tk) + '">' +
        esc(nameTxt) + pHint + '</button>';
    }).join('');
    const autoBlocked = (autoTheme && !mx.usedBayThemes) || !pickableThemes.length;
    const autoEmptyHint = autoBlocked
      ? '<span class="up-auto-empty">' + (!mx.usedBayThemes ? '当前没有空闲槽位（关闭「自动」可自选主题）' :
          '没有符合筛选的空闲主题（关闭「自动」可查看其他主题）') + '</span>'
      : '';
    const excludedCount = folded ? PCC.app.excludedUnderCount() : 0;
    if (excludedCount) h += '<p class="meta">搜队已排除 ' + excludedCount + ' 只已保留宝可梦。</p>';
    h += '<div class="up-themes">' +
      '<button type="button" class="up-auto-btn' + (autoTheme ? ' on' : '') + '" data-act="under-pred-all" aria-pressed="' + (autoTheme ? 'true' : 'false') + '" title="开启：自动筛选当前空闲且非远古/幽暗的主题；关闭：显示全部主题">' +
      '<span>自动</span><span class="up-auto-track"><i class="up-auto-knob"></i></span></button>' +
      (autoBlocked ? '' : themeBtns) + autoEmptyHint + '</div>';

    if (folded && !pickableThemes.length) return dispatch + underFold('自动配队', 'team', !!st.underTeamOpen, h + '</div>') + reservedSection;

    // 5. 当前选中组合的结构化明细区
    const keyDrops = ex.drops.filter((d) => d.k === 'geode' && d.t >= 3);
    const tab = 'drops';

    h += '<div class="up-detail"><div class="up-dh"><b>' + esc(ex.themeName) + ' · F' + ex.from + ' → F' + ex.to + '（#' + ex.runN + '）</b>' +
      (ex.bonus > 1 ? tag('加成 ×' + ex.bonus.toFixed(2), 'gold') : '') + '</div>';

    if (ex.plates.length) {
      h += '<div class="up-hi gold">石板掉落：' +
        ex.plates.map((p) => '<b>F' + p.floor + '</b> <b>' + esc(p.name) + '</b>').join(' · ') + '</div>';
    }

    const predCandy = (ex.sum && ex.sum.items && ex.sum.items['rare-candy']) || 0;
    const supFloors = keyDrops.filter((d) => d.t === 4).map((d) => 'F' + d.floor);
    const legFloors = keyDrops.filter((d) => d.t === 3).map((d) => 'F' + d.floor);
    const lowItems = [];
    if (showLow) {
      for (let t = 2; t >= 0; t--) {
        const c = (ex.sum && ex.sum.geodes && ex.sum.geodes[t]) || 0;
        if (c > 0) lowItems.push('<span class="up-g up-g' + t + '">' + c + esc(gShort[t] || ('晶洞' + t)) + '</span>');
      }
      if (predCandy > 0) lowItems.push('<span class="up-g up-g-candy">' + Math.round(predCandy) + '糖果</span>');
    }

    if (tab === 'drops') {
      if (!supFloors.length && !legFloors.length && !lowItems.length) {
        h += '<div class="meta" style="text-align:center;padding:8px 0">该区间没有传说或至尊晶洞。</div>';
      } else {
        h += '<div class="up-drops-compact">' +
          (supFloors.length ? '<div class="up-drop-line"><span class="up-g up-g4">' + supFloors.length + '至尊</span>（' + supFloors.join('、') + '）</div>' : '') +
          (legFloors.length ? '<div class="up-drop-line"><span class="up-g up-g3">' + legFloors.length + '传说</span>（' + legFloors.join('、') + '）</div>' : '') +
          (lowItems.length ? '<div class="up-drop-line up-geodes">' + lowItems.join('') + '</div>' : '') +
          '</div>';
      }
    } else if (tab === 'geodes') {
      if (!ex.geodeGems.length) {
        h += '<div class="meta" style="text-align:center;padding:8px 0">该区间没有掉落晶洞。</div>';
      } else {
        const onlyHi = !!st.underPredOnlyHi;
        const list = onlyHi ? ex.geodeGems.filter((g) => g.up || g.isNew) : ex.geodeGems;
        h += '<div class="up-subbar"><span>接在库存与在途后 · ' + ups + ' 升档 / ' + news + ' 首次</span>' +
          '<label><input type="checkbox" data-set="underPredOnlyHi"' + (onlyHi ? ' checked' : '') + '> 仅看升档/首次</label></div>';
        if (!list.length) {
          h += '<div class="meta" style="text-align:center;padding:8px 0">本趟晶洞没有升档或首次获得的宝石。</div>';
        } else {
          h += '<div class="up-list"><ul class="rows">' + list.map((g) =>
            '<li><span class="n">F' + g.floor + '</span><span class="m"><span class="up-g up-g' + g.from + '">' + esc(gShort[g.from]) + '</span> → ' + gem(g.key) +
            (g.up ? ' ' + tag('升档', 'gold') : '') + (g.isNew ? ' ' + tag('首次', 'ok') : '') + '</span></li>'
          ).join('') + '</ul></div>';
        }
      }
    } else if (tab === 'route') {
      if (!plan.ready || (!plan.guards.length && !plan.camps.length)) {
        h += '<div class="meta" style="text-align:center;padding:8px 0">' + esc((plan && plan.why) || '该区间没有守卫或回血营地。') + '</div>';
      } else {
        if (plan.guards.length) {
          const tCount = {};
          plan.guards.forEach((g) => g.types.forEach((t) => { tCount[t] = (tCount[t] || 0) + 1; }));
          const topTypes = Object.entries(tCount).sort((a, b) => b[1] - a[1]).slice(0, 5);
          h += '<div class="up-tstat"><span>守卫高频属性：</span>' +
            topTypes.map(([t, c]) => typeChip(t) + '<small>×' + c + '</small>').join(' ') + '</div>';
        }
        h += '<div class="up-list">';
        if (plan.guards.length) {
          h += '<div class="up-guards">' + plan.guards.map((g) =>
            '<div class="up-gd"><span class="gf">F' + g.floor + '</span><span class="gn">' + esc(g.name) + (g.rank ? ' ★' + g.rank : '') + '</span><span class="gt">' + g.types.map(typeChip).join('') + '</span></div>'
          ).join('') + '</div>';
        }
        if (plan.camps.length) {
          h += '<div class="up-camps"><span class="dim" style="font-size:11px;margin-right:2px">营地（' + plan.camps.length + '）：</span>' +
            plan.camps.map((f) => '<span class="up-camp">F' + f + '</span>').join('') + '</div>';
        }
        h += '</div>';
      }
    }

    // 当前路线的配队操作条：模拟搜队与可编辑的目标层。
    const activeSearch = PCC.app?.predSearch;
    const maxSupFloor = keyDrops.filter((d) => d.t === 4).reduce((m, d) => Math.max(m, d.floor || 0), 0);
    const targetKey = [ex.runN, ex.theme, ex.from].join(':');
    const targetMax = manualCap.cap || manualCap.maxF;
    const suggestedTarget = maxSupFloor > 0 ? Math.min(targetMax, maxSupFloor + 5) : '';
    const customTarget = PCC.app?.underTargetValue?.(targetKey, suggestedTarget) ?? suggestedTarget;
    const ps = folded ? PCC.app.underSearchResult(ex.runN, ex.theme, ex.from, customTarget) : activeSearch;
    const psMatch = ps && ps.theme === ex.theme && ps.from === ex.from && ps.runN === ex.runN;
    if (PCC.engine && PCC.engine.supported) {
      const customTargetHtml = '<label class="up-target-wrap btn-has-tip"><span>自选层数</span>' +
        '<span class="info-tip tip-right" aria-hidden="true" data-tip="默认比本趟最深的至尊高 5 层，可手动修改。留空按通常方式搜队。">ⓘ</span>' +
        '<input class="up-target-num" type="number" min="1" max="' + targetMax + '" step="1" placeholder="层数" value="' +
        esc(customTarget) + '" data-under-target="' + esc(targetKey) + '"></label>';
      const lendOn = st.underLend === true;
      const lendHtml = !folded ? '' : '<span class="up-lend"><button type="button" class="up-cap-btn btn-has-tip' + (lendOn ? ' on' : '') +
        '" data-act="under-lend" aria-pressed="' + lendOn + '"' + (activeSearch?.running ? ' disabled' : '') + '>借助战' +
        '<span class="info-tip tip-right" aria-hidden="true" data-tip="开启后，每次搜队前会刷新好友名单，把当前能借的助战精灵加入候选。每队最多一只，每只每天限借一次，每位好友每天最多三只。点「一键应用」时会再核对，好友已撤下或属性有变化时会说明原因，不会自动换人。与空闲排班、十次排班的开关互不影响。">ⓘ</span></button></span>';
      h += '<div class="acts up-lend-row" style="margin-top:8px;align-items:center">' +
        (autoBlocked
          ? '<button type="button" class="btn small" disabled title="当前没有可出发的非远古/幽暗空闲槽位，关闭「自动」可自选主题模拟">模拟搜队 #' + ex.runN + '（无可出发槽位）</button>'
          : activeSearch?.running
            ? '<button type="button" class="btn small" data-act="under-pred-search-cancel">取消搜队（' + (activeSearch.used || 0) + ' / ' + (activeSearch.budget || 20) + '）</button>'
            : '<button type="button" class="btn small main" data-act="under-pred-search" data-theme="' + esc(ex.theme) + '" data-from="' + ex.from + '" data-runn="' + ex.runN + '" data-goal="floors" title="基于 #' + ex.runN + ' 本地路线和出发层，比较候选三人组">模拟搜队 #' + ex.runN + '</button>') +
        customTargetHtml + lendHtml +
        '</div>';
      if (psMatch && !autoBlocked) {
        if (ps.running && ps.lending) {
          h += '<div class="meta" style="margin-top:6px">正在读取好友助战名单…</div>';
        } else if (ps.running && ps.review) {
          h+='<div class="meta">已选定候选队伍，正在独立复核 '+ps.review+' / '+ps.reviewTotal+' 次。</div>';
        } else if (ps.running) {
          h += '<div class="meta" style="margin-top:6px">正在按本趟模拟守卫模拟搜队 #' + ps.runN + '… 已测 ' + (ps.used || 0) + ' / ' + (ps.budget || 20) + ' 组</div>';
        } else if (ps.error) {
          h += '<div class="meta badc" style="margin-top:6px">' + esc(ps.error) + '</div>';
        } else if (ps.out && ps.out.best) {
          const monByUid = new Map(arr(s.mons).map((m) => [m.uid, m]));
          const teamUids = arr(ps.out.team);
          const lentMon = ps.lentMon || null;
          const lentName = lentMon ? String(lentMon.lent.name || '好友').split('#')[0] : '';
          const teamMons = teamUids.map((uid) => uid === lentMon?.uid
            ? [lentMon, { tags: tag('借自 ' + lentName, 'ok') }] : monByUid.get(uid)).filter(Boolean);
          const lendNote = ps.lend ? '<div class="meta">' + (ps.lend.count ? '本次搜队加入了 ' + ps.lend.count + ' 只助战精灵' + (lentMon ? '' : '，入选队伍没有用到') + '。'
            : '本次搜队时没有能借的助战精灵，只用了自己的队伍。') + esc(ps.lend.note || '') + '</div>' : '';
          const matchedBayObj = (mx.bayThemes || []).find((b) => b.theme && b.theme.key === ex.theme);
          const applyBay = matchedBayObj ? matchedBayObj.bay : -1;
          const applyFrom = ps.out.best.from || ex.from;
          const route = ' data-runn="' + ex.runN + '" data-theme="' + esc(ex.theme) + '" data-target="' + (ps.customTargetFloor || 0) + '"';
          const actionBusy = folded && (PCC.app.underApplying || activeSearch?.running);
          const applyBtnHtml = applyBay >= 0 && teamUids.length === 3 && (!folded || ex.runN === baseN)
            ? '<button type="button" class="btn small main" data-act="under-pred-apply" data-bay="' + applyBay + '"' + route + ' data-route="' + ex.from + '" data-from="' + applyFrom + '" data-uids="' + esc(teamUids.join(',')) + '"' + (ps.applying || actionBusy ? ' disabled' : '') + '>' + (ps.applying ? '正在应用…' : '一键应用到 栏位 ' + (applyBay + 1) + '（F' + applyFrom + ' 起）') + '</button>'
            : folded && ex.runN !== baseN ? '<button type="button" class="btn small" disabled>未来趟次 · 轮到后可应用</button>'
            : '<button type="button" class="btn small" disabled title="当前没有空闲的「' + esc(ex.themeName) + '」栏位">当前无空闲「' + esc(ex.themeName) + '」栏位</button>';
          const applyMsgHtml = ps.applyMsg
            ? '<div class="meta' + (ps.applyOk ? '' : ' badc') + '" style="margin-top:4px">' + esc(ps.applyMsg) + '</div>'
            : '';
          if (ps.customTargetFloor > 0 && ps.out.best.floors < ps.customTargetFloor) {
            h += '<div class="note warn">本次候选未达到目标 F' + ps.customTargetFloor + '，模拟最远通过 F' +
              ps.out.best.floors + '。</div>';
          }
          const reserveBtn = folded && teamMons.length === 3
            ? '<div class="up-reserve-controls"><button type="button" class="btn small" data-act="under-reserve-team"' +
              route + ' data-from="' + ex.from + '"' + (actionBusy ? ' disabled' : '') + '>' +
              '保留此队' + '</button>' +
              (ps.customTargetFloor > 0 ? '<span class="up-reserve-target">自选目标' + ps.customTargetFloor + '层</span>' : '') + '</div>' : '';
          h += '<div style="margin-top:8px"><div class="meta" style="margin-bottom:4px"><b>本地序号下的入选队伍</b>（共模拟 ' + (ps.out.tested || ps.out.used || 1) + ' 组）：</div>' +
            (reserveBtn ? '<div class="up-reserve-result">' + monCards(teamMons) + reserveBtn + '</div>' : monCards(teamMons)) +
            lendNote + '<div class="acts" style="margin:6px 0 4px">' + applyBtnHtml + '</div>' +
            applyMsgHtml +
            exactRunHtml(ps.out.best, s) + '</div>';
        }
      }
    } else {
      const quick = PCC.underground.quickTeams(s, now).find((x) => x.theme === ex.theme);
      if (quick && quick.team.length) {
        h += '<div class="meta" style="margin-top:8px">简易推荐（无实战引擎，按属性克制与等级粗排）：</div>' + monCards(quick.team, 'mini');
      }
    }

    h += '</div></div>';
    if (!folded) return h;
    return dispatch + underFold('自动配队', 'team', !!st.underTeamOpen, h) + reservedSection;
  }

  function underReservedTeamHtml(s) {
    const app = PCC.app;
    const teams = app.reservedUnderTeams();
    return teams.map((team,index) => {
    const mons = new Map(arr(s.mons).map(mon => [mon.uid, mon]));
    const names = team.uids.map((uid,i) => {
      const mon = mons.get(uid);
      return mon ? dex.name(mon.id) : team.names?.[i] || '不在仓库';
    }).join('、');
    const themes = arr(PCC.data.under?.themes);
    const selected = team.theme;
    const key = ' data-id="' + esc(team.id) + '"';
    const trip = Number.isInteger(team.runN) ? '第' + team.runN + '趟' : '趟次未知';
    const applying = !!app.underApplying;
    return '<div class="up-reserved-team"><b>队伍 ' + (index+1) + '</b><span title="' + esc(names) + '">' + esc(names) + '</span>' +
      '<small>' + esc(trip) + ' · F' + esc(team.start) + (Number.isFinite(team.floors)?' → F'+team.floors:'') + '</small>' +
      '<button type="button" class="btn small" data-act="under-reserve-cancel"' + key + (applying ? ' disabled' : '') + '>取消保留</button>' +
      '<button type="button" class="btn small main" data-act="under-reserve-apply"' + key +
      (!selected || applying || app.predSearch?.running ? ' disabled' : '') + '>' +
      (app.underApplyingTeam === team.id ? '应用中…' : '一键应用') + '</button>' +
      '<select aria-label="选择主题" data-under-reserved-theme="' + esc(team.id) + '"' +
      (!themes.length || applying ? ' disabled' : '') + '>' +
      (!themes.some(theme => theme.key === selected) ? '<option value="" selected disabled>请选择主题</option>' : '') +
      themes.map(theme => '<option value="' + esc(theme.key) + '"' +
        (theme.key === selected ? ' selected' : '') + '>' + esc(theme.name) + '</option>').join('') +
      '</select></div>';
    }).join('') + underReservationEditor(s);
  }

  function underReservationEditor(s) {
    const app = PCC.app, draft = app.underReservationDraft;
    if (!draft) return '';
    const option = (value,label,selected) => '<option value="' + esc(value) + '"' +
      (String(value) === String(selected) ? ' selected' : '') + '>' + esc(label) + '</option>';
    const teams = draft.uids.map((uid,index) => {
      const label = mon => (mon.shiny?'✦ ':'')+mon.name+' Lv.'+mon.level;
      const picked = draft.pool.find(mon=>mon.uid===uid);
      const entries = draft.pool.filter(mon=>mon.uid===uid||!draft.uids.includes(mon.uid)).map(mon =>
        '<button type="button" class="btn small" data-act="under-reserve-pick" data-slot="' + index +
        '" data-uid="' + esc(mon.uid) + '" data-reservation-search="' + esc((mon.name+' #'+mon.id).toLowerCase()) +
        '" aria-pressed="' + (mon.uid===uid) + '">' + esc(label(mon)) + '</button>').join('');
      return '<details class="up-reserve-picker"><summary class="up-reserve-trigger" aria-label="选择精灵 ' + (index+1) + '">' +
        '<span>' + esc(picked?label(picked):'精灵 '+(index+1)) + '</span></summary><div class="up-reserve-menu" popover="manual">' +
        '<input type="search" data-reservation-query aria-label="搜索精灵 ' + (index+1) + '" placeholder="名称或编号">' +
        '<div class="up-reserve-options">' + entries + '</div><p class="meta" data-reservation-empty hidden>没有可选精灵</p></div>' +
        '<input type="hidden" data-reservation-field="' + index + '" value="' + esc(uid) + '"></details>';
    });
    const themes = arr(PCC.data.under?.themes).map(theme => option(theme.key,theme.name,draft.theme)).join('');
    const starts = PCC.underground.quota(s,PCC.now()).starts.map(start => option(start,'F'+start,draft.start)).join('');
    return '<div class="up-reserved-team up-reserve-editor">' +
      '<button type="button" class="btn small main" data-act="under-reserve-save" aria-label="新增保留配队" title="保存所选队伍"' +
      (draft.loading || draft.pool.length<3 || app.underApplying || app.predSearch?.running ? ' disabled' : '') + '>＋</button>' +
      '<span class="up-reserve-picks">' + teams.join('') + '</span>' +
      '<label>第 <input data-reservation-field="runN" type="number" min="0" step="1" value="' + esc(draft.runN) + '"> 趟</label>' +
      '<select aria-label="起始层" data-reservation-field="start">' + starts + '</select>' +
      '<select aria-label="选择主题" data-reservation-field="theme">' + themes + '</select>' +
      (draft.loading ? '<p class="meta">正在读取可派遣精灵…</p>' : draft.error ? '<p class="meta badc" role="status">'+esc(draft.error)+'</p>' :
      draft.pool.length<3 ? '<p class="meta">当前可派遣精灵不足 3 只。</p>' : '') + '</div>';
  }

  function geodeHtml(s) {
    const D = PCC.data, st = PCC.store.settings;
    const g = PCC.app.memo('geodes', () => PCC.underground.geodes(s, 300));
    if (!g.ready) return '<div class="note bad">' + esc(g.why) + '</div>';
    let h = '';
    h += '<div class="meta">按本地记录预览，不会实际开箱。可按属性筛选，库存外的行仅供参考。</div>';
    const total = g.tiers.reduce((n, t) => n + t.inventory, 0);
    if (total) {
      const all = g.openAll;
      h += '<div class="note"><b>预计全部开启</b>（' + all.total + ' 个）可获得<div class="mons" style="margin-top:4px">' +
        all.gems.slice(0, 12).map((x) => gem(x.key, x.n)).join('') + (all.gems.length > 12 ? '<span class="dim">等 ' + all.gems.length + ' 种</span>' : '') +
        '</div><small>' + (all.ups ? '其中 ' + all.ups + ' 个会升档' : '没有升档') + (all.fresh ? ' · ' + all.fresh + ' 种是第一次获得' : '') + '</small></div>';
    }
    const tier = Math.max(0, Math.min(g.tiers.length - 1, st.geodeTier | 0));
    h += '<div class="seg">' + g.tiers.map((t) => '<button type="button" data-act="geode-tier" data-tier="' + t.tier + '" class="' + (t.tier === tier ? 'on' : '') + '">' +
      esc(D.geodeNames[t.tier].replace('晶洞', '')) + '<small>库存 ' + t.inventory + '</small></button>').join('') + '</div>';
    const t = g.tiers[tier];
    if (t.empty) return h + empty('这一档现在开不出宝石。');
    if(tier===4 && g.stones.length){
      h+='<div class="card"><div class="title">额外超级石</div><div class="meta">假设期间没有从其他途径获得同一颗石头。</div>'+
        g.stones.map(v=>line('第 '+v.n+' 次',esc(dex.itemName(v.key))+(v.shiny?' ✨异色':' · 普通')+' '+tag(v.inStock?'库存内':'库存外',v.inStock?'ok':''))).join('')+'</div>';
    }
    const types = Array.from(new Set(t.rows.map((r) => r.type)));
    const want = types.indexOf(st.geodeType) >= 0 ? st.geodeType : '';
    h += '<div class="meta">找宝石 <select data-set="geodeType"><option value="">全部属性</option>' +
      types.map((k) => '<option value="' + k + '"' + (k === want ? ' selected' : '') + '>' + esc(dex.typeName(k)) + '</option>').join('') + '</select>' +
      (t.nextUp ? ' · 下次升档：第 ' + t.nextUp + ' 次' : ' · ' + t.rows.length + ' 次内没有升档') + '</div>';
    let rows = t.rows;
    if (want) rows = rows.filter((r) => r.type === want);
    const count = Math.max(12, Math.min(300, st.geodeCount | 0));
    const shown = rows.slice(0, count);
    if (!shown.length) h += empty('接下来 ' + t.rows.length + ' 次里没有这个属性的宝石。');
    else {
      h += '<ul class="rows">' + shown.map((r) => '<li class="' + (r.inStock ? '' : 'dimmed') + '"><span class="n">第 ' + r.n + ' 次</span><span class="m">' + gem(r.key) + '</span>' +
        (r.up ? tag('升档', 'gold') : '') + (r.isNew ? tag('首次', 'ok') : '') + (r.inStock ? '' : tag('库存外', '')) + '</li>').join('') + '</ul>';
      if (rows.length > count) h += '<div class="acts"><button class="btn small" data-act="geode-more" type="button">再看 48 次</button></div>';
    }
    return h;
  }

  function historyHtml() {
    const U = PCC.data.under, list = PCC.app.history || [];
    if (!list.length) return '';
    const best = {};
    const ledger=PCC.app.save&&PCC.pilot?.today?.(PCC.app.save)?.rows||[];
    list.forEach((r) => { if (!best[r.theme] || r.floors > best[r.theme]) best[r.theme] = r.floors; });
    return '<details data-keep="history"><summary>探险记录（' + list.length + ' 趟）</summary>' +
      '<div class="meta">各主题最好成绩：' + U.themes.filter((t) => best[t.key]).map((t) => esc(t.name) + ' ' + best[t.key] + ' 层').join(' · ') + '</div>' +
      '<ul class="rows">' + list.slice(0, 20).map((r) => {
        const theme = U.themes.find((t) => t.key === r.theme);
        const teamTxt = Array.isArray(r.team) ? r.team.map((m) => dex.name(m.id) + (m.rank ? '★' + m.rank : '')).join('、') : '';
        const g=r.geodes||ledger.find(x=>x.id===r.id&&x.ms===r.start)?.geodes;
        const high=r.high81?.map(x=>(x.t===4?'至尊':'传说')+' '+x.floor+' 层').join('、');
        const detail=(r.from?'从 '+r.from+' 层 · ':'')+(g?
          (r.recalled?'召回时':r.end>PCC.now()?'在途预计':'全程')+' 传说 ×'+(g[3]||0)+' · 至尊 ×'+(g[4]||0)+(high?' · '+high:''):'旧记录未保存掉落');
        return '<li><span class="n">' + r.floors + ' 层</span><span class="m">' + esc(theme ? theme.name : r.theme) + ' <small>' + esc(clock(r.start, PCC.now())) + (teamTxt ? ' · ' + esc(teamTxt) : '') + '<br>'+esc(detail)+'</small></span></li>';
      }).join('') + '</ul></details>';
  }

  views.under = function () {
    const s = PCC.app.save, now = PCC.now(), st = PCC.store.settings;
    if (!s) return noSave();
    const u = PCC.underground.analyze(s, now);
    if (!u.ready) return empty(u.why);
    const q = u.quota;
    const canAuto = !(PCC.caps && PCC.caps.auto === false);
    const canGeode = !(PCC.caps && PCC.caps.geode === false);
    const tabs = [
      { id: 'runs', label: '探险' + (u.runs.length ? ' (' + u.runs.length + ')' : '') },
      { id: 'pred', label: '本地预测' },
    ];
    if (canGeode) tabs.push({ id: 'geode', label: '晶洞' });
    const curTab = tabs.some((t) => t.id === st.underTab) ? st.underTab : 'runs';

    let h = '';
    if (!u.unlocked) h += '<div class="note warn">地下通道还没开放（要神奥地区的森林徽章）。</div>';
    const foldPrediction = curTab === 'pred' && PCC.caps?.underFolds === true;
    const topMeta = underDispatchMeta(q, foldPrediction);
    if (!foldPrediction) h += topMeta;
    h += '<div class="seg" style="margin:6px 0 8px">' + tabs.map((t) =>
      '<button type="button" data-act="under-tab" data-tab="' + t.id + '" class="' + (t.id === curTab ? 'on' : '') + '">' + esc(t.label) + '</button>'
    ).join('') + '</div>';

    let tabErr = null;
    try {
    if (curTab === 'runs') {
      if (u.orderMatters && u.takeOrder) h += '<div class="note hot">领回先后会改变异色化石：按 ' + u.takeOrder.map((b) => (b + 1) + ' 号位').join(' → ') + ' 顺序领回。</div>';
      if (!u.runs.length) {
        h += '<div class="card"><span class="dim">现在没有队伍在探险。</span><div class="acts"><button class="btn small main" data-act="under-tab" data-tab="pred" type="button">去本地预测 / 搜队 ›</button></div></div>';
      } else {
        u.runs.forEach((run) => { h += runCard(run, now); });
      }
      if (canAuto && PCC.runs && u.unlocked) h += PCC.runs.underCard();
      if (canAuto) {
        let presetCount = 0;
        PCC.data.under.themes.forEach((t) => {
          PCC.presets.getTeams('under', t.key).forEach((uids) => { if (uids.length) presetCount++; });
        });
        h += '<details data-keep="under-presets"><summary>预设队伍（' + (presetCount ? '已设 ' + presetCount + ' 支' : '未设，自动选队') + '）</summary><div class="card flat"><ul class="rows">' +
          PCC.data.under.themes.map((t) => {
            const rows = Array.from({ length: UNDER_SLOTS }, (_, slot) =>
              '<div style="display:flex;align-items:center;gap:6px;margin-top:6px">' +
                '<small class="dim" style="min-width:2.2em">' + (slot + 1) + '队</small>' +
                '<span style="flex:1;min-width:0">' + PCC.presets.line('under', t.key, s, slot) + '</span>' +
                '<button class="btn small" data-act="preset-open" data-kind="under" data-key="' + t.key + '" data-slot="' + slot + '" data-back="under" type="button">设置</button>' +
              '</div>'
            ).join('');
            return '<li><span class="m"><b>' + esc(t.name) + '</b> ' + t.types.map(typeChip).join(' ') + rows + '</span></li>';
          }).join('') + '</ul></div>' +
          '<div class="meta" style="margin:4px 2px">自动探险派队时按 1队 → 2队 → 3队 依次选用可用的预设队伍。</div></details>';
      }
      h += historyHtml();
    } else if (curTab === 'pred') {
      h += exactPredHtml(u, s, foldPrediction ? topMeta : '');
    } else if (curTab === 'geode') {
      h += geodeHtml(s);
    }
    } catch (e) {
      tabErr = e;
      try { console.error('[PCC] under tab error:', curTab, e); } catch (_) {}
      const stack = e && e.stack ? String(e.stack).split('\n').slice(0, 5).join('\n') : '';
      h += '<div class="note bad"><b>「' + (curTab === 'pred' ? '本地预测' : curTab === 'geode' ? '晶洞' : '探险') + '」这一块暂时算不出来</b><br>' +
        esc(e && e.message) +
        (stack ? '<details style="margin-top:6px"><summary style="cursor:pointer">错误详情（可发作者）</summary><pre style="white-space:pre-wrap;font-size:10px;line-height:1.4;overflow:auto;max-height:160px">' + esc(stack) + '</pre></details>' : '') +
        '<div class="acts" style="margin-top:8px"><button class="btn small" data-act="under-reset-tab" type="button">重置地下页标签</button></div></div>';
    }
    return h;
  };

  /* ---------- 培育屋 ---------- */
  views.nursery = function () {
    const s = PCC.app.save, now = PCC.now(), st = PCC.store.settings, P = PCC.data.pension;
    if (!s) return noSave();
    const a = PCC.nursery.analyze(s, now);
    if (!a.ready) return empty(a.why);
    let h = '<div class="card"><div class="title"><span>住客</span><span class="sp"></span>' + (a.hasDitto ? tag('有百变怪', 'ok') : tag('没有百变怪', 'bad')) + '</div>' +
      monCards(a.residents.map((r) => [{ id: r.mon.id, shiny: r.shiny, level: r.mon.level }, { sub: r.eggMaker ? '百变怪（配对）' : r.lays ? (r.ditto ? '百变怪 · ' : '') + '第 ' + (a.layers.indexOf(r) + 1) + ' 位' : '<span class="warnc">' + esc(r.why || '不能生蛋') + '</span>' }]), 'mini', '培育屋是空的');
    if (a.breeding) {
      const pct = Math.round(100 * a.progress / a.goal);
      h += '<div class="bar"><i style="width:' + pct + '%"></i></div><div class="meta">' +
        (a.full ? '孵化器已满（' + a.eggs.length + '/' + a.capacity + '），下一颗蛋已准备 ' + pct + '%' : '下一颗蛋 ' + eta(a.layAt, false, '马上') + '后生成（' + esc(clock(a.layAt, now)) + '）') + '</div>';
    }
    h += line('果子', esc(Object.keys(a.berries).map((id) => dex.itemName(id) + ' ×' + a.berries[id]).join(' · ') + ' · ' + dex.itemName(P.shinyBerry) + ' ×' + a.shinyBerry) +
      (a.bx ? ' ' + tag('靛莓果已喂' + (a.bxCount > 1 ? ' ×' + a.bxCount : ''), 'gold') : '')) + '</div>';

    h += '<h2>孵化器<small>' + a.eggs.length + ' / ' + a.capacity + (a.waitingEggs ? ' · +' + a.waitingEggs + ' 等待中' : '') + '</small></h2>';
    if (a.serverEggs && a.eggs.some((e) => e.ready) && PCC.page && !PCC.page.net) {
      h += '<div class="note warn">已绑定账号，成熟蛋需联网由服务器完成孵化（当前离线）。</div>';
    }
    if (!a.eggs.length) h += '<div class="card"><span class="dim">没有蛋。</span></div>';
    else {
      h += '<ul class="rows">' + a.eggs.map((e) => '<li class="' + (e.shiny ? 'hit' : '') + '"><span class="n">' + e.slot + ' 号</span><span class="m">' + esc(e.name)+(e.weather?'（形态待孵化）':'')+' <small>'+(e.k!=null?'#'+e.k:'')+(e.parentId?' · '+esc(dex.name(e.parentId)):'')+'</small>'+ 
        (!a.serverEggs && e.shiny ? ' ✨<b>异色</b>' : e.shiny===false&&!a.serverEggs?' · 普通':'') + ' <small>' + (e.ready ? '可以孵化' : '还有 ' + eta(e.hatchAt, false, '可以孵化')) + '</small></span></li>').join('') + '</ul>';
      if (a.serverEggs) h += '<div class="meta" style="margin:4px 2px 0">已绑定账号：蛋的异色结果由服务器在孵化时决定。</div>';
    }

    if(!a.breeding && a.why) h += '<div class="note">'+esc(a.why)+'</div>';
    return h;
  };

  /* ---------- 交换 ---------- */
  views.trade = function () {
    const s = PCC.app.save, now = PCC.now();
    if (!s) return noSave();
    const t = PCC.trade.analyze(s, now);
    const cooling = t.list.filter((x) => x.status === 'cooling'), ok = t.list.filter((x) => x.status === 'ok'), rest = t.list.filter((x) => x.status === 'away' || x.status === 'blocked');
    let h = '<div class="card">' + opt('markCooldown', '在队伍和培育屋页面标出等待时间', '异色到手 24 小时后才能交换。') +
      opt('markTradable', '给已经可以交换的异色加蓝框') + '</div>';
    h += '<h2>等待中<small>' + cooling.length + ' 只</small></h2>';
    h += cooling.length ? monCards(cooling.map((x) => [{ id: x.id, shiny: true, level: x.level }, { sub: 'Lv' + x.level + (x.away ? ' · ' + esc(x.away) : '') + '<br>还有 ' + eta(x.readyAt, false, '可以了') + ' · ' + esc(clock(x.readyAt, now)) }]), '') : '<div class="card"><span class="dim">没有还在等待的异色。</span></div>';
    h += '<h2>可以交换<small>' + ok.length + ' 只</small></h2>';
    h += ok.length ? monCards(ok.map((x) => ({ id: x.id, shiny: true, level: x.level })), '') : '<div class="card"><span class="dim">暂时没有。</span></div>';
    if (rest.length) {
      h += '<details data-keep="blocked"><summary>不能交换的异色（' + rest.length + ' 只）</summary>' +
        monCards(rest.map((x) => [{ id: x.id, shiny: true, level: x.level }, { sub: 'Lv' + x.level + '<br>' + esc(x.blocked || x.away), dim: true }]), '') + '</details>';
    }
    h += '<p class="foot">等待时间是估算；服务器还有别的交换限制，以游戏为准。</p>';
    return h;
  };

  /* ---------- 自动化 ---------- */
  /* 增益树果各「类」的效果 */
  const FAMILY = { capture: '捕获率', rare: '稀有种出现率', dex: '没抓过的种类出现率', xp: '经验', money: '金钱', shiny: '野生异色率', roam: '游走传说' };
  PCC.berryEffect = (key) => { const b = PCC.data.buffs && PCC.data.buffs.berries[key]; return PCC.snacks?.effect(key)||(b ? (FAMILY[b.family] || b.family) + ' ×' + b.mult : ''); };
  function berryHtml(s, now) {
    const D = PCC.data, st = PCC.store.settings, B = D.buffs && D.buffs.berries;
    if (!B || !s) return '';
    const keys = Object.keys(B).filter((k) => (s.items && s.items[k] > 0) || st.renew.indexOf(k) >= 0 || (s.buffs && s.buffs[B[k].family] && s.buffs[B[k].family].key === k && s.buffs[B[k].family].until > now));
    let h = '<h2>增益树果<small>效果持续 ' + D.buffs.min + ' 分钟，同一种最多叠到 ' + D.buffs.stack + ' 小时</small></h2>';
    if (!keys.length) return h + '<div class="card"><span class="dim">背包里没有增益树果。</span></div>';
    h += '<div class="card flat"><ul class="rows">' + keys.map((k) => {
      const cur = s.buffs && s.buffs[B[k].family], active = cur && cur.key === k && cur.until > now, other = cur && cur.key !== k && cur.until > now;
      const n = (s.items && s.items[k]) || 0, on = st.renew.indexOf(k) >= 0;
      return '<li><span class="m"><b>' + esc(dex.itemName(k)) + '</b> <small>' + esc(PCC.berryEffect(k)) + ' · 库存 ' + n + '</small><br><small>' +
        (active ? '<span class="good">生效中</span>，还剩 ' + eta(cur.until, false, '已结束') : other ? '同一类的' + esc(dex.itemName(cur.key)) + '还在生效' : '没在生效') + '</small></span>' +
        '<label class="dim" style="display:flex;align-items:center;gap:5px;white-space:nowrap;cursor:pointer"><input type="checkbox" data-act="renew-toggle" data-key="' + k + '"' + (on ? ' checked' : '') + ' style="accent-color:var(--accent)">到期续上</label>' +
        '<button class="btn small" data-act="berry-use" data-key="' + k + '" type="button"' + (n > 0 && !other && !(PCC.ops && PCC.ops.busy) ? '' : ' disabled') + '>吃一颗</button></li>';
    }).join('') + '</ul></div>';
    return h;
  }

  views.auto = function () {
    const st = PCC.store.settings, rule = st.automation, au = st.auto, s = PCC.app.save, now = PCC.now();
    const sel = (path, value, options, num) => '<select data-set="' + path + '"' + (num ? ' data-num' : '') + '>' +
      options.map((o) => '<option value="' + o[0] + '"' + (String(o[0]) === String(value) ? ' selected' : '') + '>' + esc(o[1]) + '</option>').join('') + '</select>';
    let h = '<div class="note">只读取游戏存档、只点游戏里的按钮；游戏有反作弊，是否使用请自行斟酌。</div>';
    const run = PCC.running();
    h += '<h2>正在运行<small>' + (run.length ? run.length + ' 项' : '没有') + '</small></h2>';
    if (run.length) {
      const ran = PCC.auto.running();
      h += run.map((x) => '<div class="card hot"><div class="title"><span>' + esc(x.name) + '</span><span class="sp"></span>' + tag('运行中', 'gold') + '</div>' +
        (x.id === 'nursery' ? '<div class="meta">' + esc([au.shiny && '自动喂靛莓果', au.speed && '喂加速果催蛋', au.collect && '收成熟的蛋'].filter(Boolean).join(' · ') || '没有勾选任何操作') + (ran > 60000 ? ' · 已运行 ' + esc(span(ran)) : '') + '</div>' : '') +
        '<div class="note" style="margin:6px 0 0">' + esc(x.status) + '</div>' +
        '<div class="acts"><button class="btn main" data-act="' + ({ nursery: 'auto-stop', berry: 'renew-stop', run: 'run-stop', under: 'under-stop', host: 'host-stop', buddy: 'buddy-stop', casino: 'casino-stop' })[x.id] + '" type="button">停止</button>' +
        (x.id === 'nursery' ? '<button class="btn" data-act="goto" data-tab="nursery" type="button">调整选项</button>' : x.tab ? '<button class="btn" data-act="goto" data-tab="' + x.tab + '" type="button">打开</button>' : '') + '</div></div>').join('');
    } else {
      h += '<div class="card"><span class="dim">没有自动操作在运行。</span><div class="acts"><button class="btn main" data-act="goto" data-tab="host" type="button">一键托管…</button><button class="btn" data-act="goto" data-tab="fill" type="button">补图鉴…</button><button class="btn" data-act="goto" data-tab="level" type="button">宝可梦升级…</button><button class="btn" data-act="goto" data-tab="daily" type="button">每日活动…</button><button class="btn" data-act="goto" data-tab="nursery" type="button">培育屋…</button><button class="btn" data-act="goto" data-tab="under" type="button">自动探险…</button></div></div>';
    }
    h += berryHtml(s, now);
    h += '<h2>节奏</h2><div class="card">' +
      '<div class="opt"><span>两次操作之间 ' + sel('automation.pace', rule.pace, [['human', '拟人：间隔随机（约 0.7–1.6 秒，偶尔停顿）'], ['fixed', '固定间隔']]) + '</span></div>' +
      (rule.pace === 'fixed' ? '<div class="opt sub"><span>间隔 ' + sel('automation.fixedMs', rule.fixedMs, [[300, '0.3 秒'], [600, '0.6 秒'], [1000, '1 秒'], [2000, '2 秒'], [5000, '5 秒']], true) + '</span></div>' : '') +
      opt('automation.pauseHidden', '标签页在后台时暂停') +
      opt('automation.recover', '游戏更新、刷新以后自动接着跑', '只在有自动操作开着时生效。') +
      opt('automation.confirm', '动手之前先让我确认', '自动续树果不逐次询问。') +
      '<div class="opt"><span>连续运行上限 ' + sel('automation.maxHours', rule.maxHours, [[0, '不限'], [3, '3 小时'], [6, '6 小时'], [12, '12 小时']], true) +
        '<small>自动探险不受这个限制。</small></span></div></div>';
    return h;
  };

  /* ---------- 设置 ---------- */
  views.settings = function () {
    const app = PCC.app, D = PCC.data, st = PCC.store.settings;
    const display = '<div class="card">' + PCC.ui.themeSeg() +
      '<div class="opt size48"><span>电脑面板大小<small>自动按窗口宽度和高度调整。窄屏保留原布局。</small></span>'+
      PCC.html.sel('panelSize',st.panelSize,[['auto','自适应'],['classic','原尺寸'],['roomy','宽松'],['large','大号']])+'</div>'+
      '<div class="opt size48"><span>电脑字体与图标<small>单独调整内屏内容，不扩大外框。</small></span>'+
      PCC.html.sel('panelContent',st.panelContent,[['standard','标准'],['big','加大'],['max','特大']])+'</div>'+ PCC.ui.keyRow() +
      opt('onlyOnScreens', '只在地下通道和培育屋页面显示侧边按钮') +
      opt('hud.on', '悬浮窗：冒险记录', '只算冒险里赚的钱、经验和拿到的道具，还有新宝可梦。') + '</div>';
    const alerts = '<div class="card">' +
      opt('alertFossil', '探险队带回异色化石') +
      opt('alertRun', '探险队返回') +
      opt('alertZone', '传说区域开放时', '打开过需要引擎的页面后才会留意。') +
      opt('alertWild', '野外闪位接近时', '未来 10 次普通遭遇内有闪位时提醒一次，按当前地区和闪光加成估算。') +
      opt('alertEgg', '培育屋有蛋成熟') +
      opt('alertFull', '孵化器满了') +
      opt('sound', '提醒时播放提示音') +
      (PCC.store.extension ? opt('sysNotify', '同时发系统通知') : '') + '</div>';
    const shared='<div class="card menu60"><button data-tab="guard" data-part="resume"><span><b>挂机设置</b><small>重连、定时刷新、节奏与弹窗</small></span><i>›</i></button>'+
      '<button data-tab="elite" data-part="options"><span><b>配队与模拟</b><small>禁招、时限与并行线程</small></span><i>›</i></button></div>';
    const state = { ok: tag('与游戏一致', 'ok'), syncing: tag('正在同步…', 'gold'), stale: tag('版本不一致', 'warn'), failed: tag('同步失败', 'bad') }[app.dataState] || '';
    let h = '<div class="card">' + line('游戏', esc(app.bundle || '还没检测到') + (D.build.version && app.bundle === D.build.bundle ? ' <small>v' + esc(D.build.version) + '</small>' : '')) +
      line('规则数据', esc(D.build.bundle || '?') + ' ' + state) +
      (app.dataNote ? '<div class="note ' + (app.dataState === 'ok' ? 'ok' : 'warn') + '" style="margin-bottom:0">' + esc(app.dataNote) + '</div>' : '') +
      (app.check ? '<div class="note ' + (app.check.ok ? 'ok' : 'bad') + '" style="margin-bottom:0">' + esc(app.check.text) + '</div>' : '') +
      (PCC.engine.supported ? '<div class="acts"><button class="btn small" data-act="data-sync" type="button">重新同步</button><button class="btn small" data-act="self-check" type="button">用游戏引擎自检</button></div>' : '') +
      line('时钟', esc(PCC.gameClock ? PCC.gameClock.text() : '')) +
      (PCC.page ? line('页面', esc(PCC.page.name(PCC.page.state)) + (PCC.page.why && PCC.page.state !== 'ok' ? ' <small>' + esc(PCC.page.why) + '</small>' : '') + (PCC.page.net ? '' : ' <small>没有联网</small>')) : '') + '</div>';
    h += '<h2>关于</h2><div class="card">PokeCatch传说精英 ' + esc(app.version || '') + ' · 每日助手<br><small>' + esc(PCC.ui.keyText(st.hideKey)) + ' 隐藏 / 显示全部界面 · Esc 关闭面板 · 侧边按钮可拖动。</small>' +
      '<p class="meta" style="margin:8px 0 0">只读取游戏存档、不上传数据、只点游戏里的按钮；游戏有反作弊，是否使用请自行斟酌。</p></div>';
    return PCC.ui.panes([['display','显示',display+PCC.daily59.appearance()+shared],['alerts','提醒',alerts],['data','数据自检',h,app.dataState==='failed'||app.check?.drift]]);
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
