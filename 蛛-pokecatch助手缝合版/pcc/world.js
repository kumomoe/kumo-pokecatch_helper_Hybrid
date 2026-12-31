/* PokeCatch小助手 —— 冒险：「图鉴」「天气与时段」「收益」三个应用，以及首页的建议。
 * 数据全部来自沙盒里的游戏副本（engine-world.js）：出没表、天气、图鉴状态都是游戏自己的函数给的，
 * 收益是让游戏的冒险引擎在存档副本里真的走上十几分钟数出来的。
 * 这里只负责界面和调度；要在游戏里动手的（设循环、换章节）交给 ops.js。
 */
(function (root) {
  'use strict';
  const PCC = root.PCC = root.PCC || {};
  const { esc, span, clock, money, arr } = PCC.util;
  const dex = PCC.dex, engine = PCC.engine, store = PCC.store, ui = PCC.ui, H = PCC.html;
  const { tag, typeChip, eta, line, empty } = H;

  const st = {
    status: 'idle', error: '',
    atlas: null, atlasAt: 0, atlasSerial: -1,
    dex: {},              // 地区 → { data, at, serial, loading }
    here: null, hereAt: 0,
    mon: null, monId: 0, monFrom: 'dex',
    fc: {},               // 章节:小时数 → { data, slot, loading }
    loops: null,
    farm: { results: {}, running: false, done: 0, total: 0, error: '', at: 0 },
    tips: null, tipsAt: 0, tipsLoading: false,
  };
  let drawQueued = false;
  const redraw = () => { if (drawQueued) return; drawQueued = true; root.setTimeout(() => { drawQueued = false; ui.render(); }, 100); };

  /* ---------- 引擎 ---------- */
  /* 把当前存档交给引擎；存档没变、引擎也没重启过就不用再交 */
  const sync = () => engine.sync();
  const fail = (e) => String((e && e.message) || e);
  async function loadAtlas() {
    await sync();
    st.atlas = await engine.call('worldAtlas');
    st.atlasAt = Date.now();
    st.atlasSerial = PCC.save.serial;
  }
  function ensure() {
    if (!engine.supported) { st.status = 'failed'; st.error = '当前不是以浏览器扩展方式运行，没有实战引擎。'; return; }
    if (!PCC.app.save || st.status === 'loading') return;
    if (st.status === 'ready') {
      // 进度变了（换章节、抓到新的）隔一会儿刷新；整点也刷新（天气按小时变）
      const stale = (st.atlasSerial !== PCC.save.serial && Date.now() - st.atlasAt > 30000) || Math.floor(st.atlasAt / 3600000) !== Math.floor(Date.now() / 3600000);
      if (stale) { st.atlasAt = Date.now(); loadAtlas().then(redraw, () => {}); }
      return;
    }
    st.status = 'loading';
    st.error = '';
    loadAtlas().then(() => { st.status = 'ready'; }, (e) => { st.status = 'failed'; st.error = fail(e); }).then(() => ui.render(true));
  }
  function gate() {
    if (!PCC.app.save) return H.noSave();
    ensure();
    if (st.status === 'failed') return '<div class="note bad"><b>实战引擎没能启动</b>：' + esc(st.error) + '<div class="acts"><button class="btn small" data-act="world-retry" type="button">重试</button></div></div>';
    if (st.status !== 'ready' || !st.atlas) return '<div class="card">正在启动实战引擎…<br><small>第一次要等几秒。</small></div>';
    return '';
  }
  /* 取一份按「键」缓存的数据；过期了在后台重取，期间先显示旧的 */
  function cached(box, key, fresh, load) {
    let e = box[key];
    if (!e) e = box[key] = { data: null, at: 0, serial: -1, loading: false, error: '' };
    if (!e.loading && (!e.data || !fresh(e))) {
      e.loading = true;
      e.error = '';
      sync().then(load).then((data) => { e.data = data; e.at = Date.now(); e.serial = PCC.save.serial; }, (err) => { e.error = fail(err); e.at = Date.now(); })
        .then(() => { e.loading = false; redraw(); });
    }
    return e;
  }
  const hourOf = (ms) => Math.floor(ms / 3600000);
  /* 存档没变、没跨整点就算新鲜；变了也至少隔 45 秒再重算 */
  const freshEnough = (e) => hourOf(e.at) === hourOf(Date.now()) && (e.serial === PCC.save.serial || Date.now() - e.at < 45000) && !(e.error && Date.now() - e.at > 15000);

  /* ---------- 小部件 ---------- */
  const pctText = (x) => (x >= 0.995 ? '100%' : x >= 0.1 ? Math.round(x * 100) + '%' : x >= 0.01 ? (x * 100).toFixed(1) + '%' : x > 0 ? '<1%' : '0%');
  const hidden = (state) => state === 'unknown';
  const shownName = x => x.name || dex.name(x.id);
  const sprOf = (x, cls) => { const src = ui.sprite(x.id, false); return src ? '<img class="spr' + (hidden(x.state) ? ' dark' : '') + (cls ? ' ' + cls : '') + '" alt="" loading="lazy" decoding="async" src="' + src + '">' : ''; };
  const condText = (conds, keys) => keys.map((k) => { const c = conds[k]; return c ? (c.icon ? c.icon + ' ' : '') + c.name : k; }).join(' + ');
  const condIcons = (conds, keys) => keys.map((k) => (conds[k] && conds[k].icon) || '').join('');
  const STATE = { caught: ['已登记', 'ok'], lost: ['登记过，现在没有', 'warn'], seen: ['见过', ''], unknown: ['没见过', ''] };
  const regionPick = (setting, regions, value) => '<select data-set="' + setting + '">' + regions.map((r) => '<option value="' + r.key + '"' + (value === r.key ? ' selected' : '') + '>' + esc(r.name) + '</option>').join('') + '</select>';
  const seg = (setting, value, options) => '<div class="seg">' + options.map((o) => '<button type="button" data-act="world-set" data-path="' + setting + '" data-value="' + o[0] + '" class="' + (String(value) === String(o[0]) ? 'on' : '') + '">' + esc(o[1]) + '</button>').join('') + '</div>';

  /* ---------- 怎么拿到这一只 ---------- */
  function evoNeed(evo) {
    if (evo.ready) return '现在就能进化';
    if (evo.item) return '用「' + evo.itemName + '」进化' + (evo.have ? '（背包里有）' : '（还没有这个道具）');
    if (evo.level) return '升到 Lv' + evo.level + ' 进化' + (evo.best ? '（现在最高 Lv' + evo.best + '）' : '');
    return '进化';
  }
  function srcText(src, conds, now) {
    let t = src.place + '（' + src.chapter + '）占 ' + pctText(src.pct);
    if (src.on) t += src.battles ? '，约 ' + src.battles + ' 场野生遭遇抓到一只' : '';
    else t += '，只在' + condText(conds, src.when) + '出现' + (src.next ? '，下次 ' + clock(src.next, now) : src.open ? '，这几天没有合适的时段' : '');
    return t;
  }
  const ZONE_STATE = { open: '现在开放', sealed: '被封印，要先解谜', locked: '条件还没满足', closed: '现在不在开放时段', done: '已捕获', wait: '这周的形态已经抓过' };
  function howText(how, conds, now) {
    const o = how.other || {};
    switch (how.kind) {
      case 'evolve': return '由手里的' + how.evo.fromName + evoNeed(how.evo);
      case 'wild': return '野生：' + srcText(how.src, conds, now);
      case 'via': return '先拿到' + how.evo.fromName + '（' + howText(how.pre, conds, now) + '），再' + evoNeed(how.evo);
      case 'zone': return '传说区域：' + o.place + '，' + (ZONE_STATE[o.state] || o.state) + (o.when ? '（' + o.when + '）' : '');
      case 'roam': return o.ch != null ? '游走传说：现在在「' + o.chapter + '」' + (o.until ? '，待到 ' + clock(o.until, now) : '') + (o.free ? '' : '（还没解锁）') : '游走传说（还没解锁）';
      case 'gift': return '礼物：' + o.place + '（' + o.chapter + '）' + (o.pick ? '，几选一' : '') + (o.open ? '' : '，还没到那一章');
      case 'static': return '固定遭遇：' + o.place + '（' + o.chapter + '）' + (o.open ? '' : '，还没到那一章');
      case 'egg': return '蛋：' + o.place + '（' + o.chapter + '）会给一颗' + (o.open ? '' : '，还没到那一章');
      case 'fossil': return '化石复活：' + o.place + '（' + o.chapter + '），需要「' + o.itemName + '」' + (o.have ? '（背包里有）' : '（还没有）');
      case 'npc': return '和城镇里的人交换：在' + o.place + '用' + o.giveName + '换' + (o.have ? '（你有）' : '');
      case 'casino': return '游戏城的奖品：' + o.place + (o.open ? '' : '（还没开放）');
      case 'under': return '地下通道探险带回的化石' + (o.open ? '' : '（地下通道还没开放）');
      case 'phenomenon': return '只在合众的「现象」里出现' + (o.open ? '' : '（合众还没开放）');
      case 'routeEgg': return '路上偶尔捡到的蛋：' + o.place + '（' + o.chapter + '）' + (o.open ? '' : '，还没到那一章');
      case 'breed': return '培育屋：放入' + o.parentName + '和百变怪，生出来的蛋就是它' + (o.open ? '' : '（培育屋还没开放）');
      case 'breedVia': return (how.pre.kind === 'have' ? '把' + how.parentName : '先拿到' + how.parentName + '（' + howText(how.pre, conds, now) + '），再把它') + '和百变怪放进培育屋，生出来的蛋就是它';
      case 'later': return '以后才到得了：' + how.src.place + '（' + how.src.chapter + '）';
      case 'have': return '手里已经有';
      default: return '没有找到常规途径（可能来自团体战或活动）';
    }
  }
  /* 一个词的归类，用来给缺失列表分段 */
  function howGroup(how) {
    if (how.kind === 'evolve') return how.evo.ready ? 'evolve' : 'grow';
    if (how.kind === 'wild') return how.src.on ? 'now' : 'timed';
    if (how.kind === 'none' || how.kind === 'later' || how.score >= 2000) return 'far';
    return 'other';
  }
  const GROUPS = [['evolve', '现在进化就有'], ['now', '现在就能抓'], ['timed', '要等时段或天气'], ['grow', '手里有前一形态'], ['other', '别的途径'], ['far', '暂时拿不到']];

  /* ---------- 图鉴 ---------- */
  function hereHtml(now) {
    const e = cached(st, 'hereBox', freshEnough, () => engine.call('worldHere', {}));
    const d = e.data;
    if (!d) return e.error ? '<div class="note bad">' + esc(e.error) + '</div>' : '<div class="card">正在看这一章出什么…</div>';
    let h = '<div class="meta" style="margin:8px 2px 0">' + esc(d.chapter) + '</div>';
    if (!d.routes.length) return h + empty('这一章没有野生宝可梦。');
    h += d.routes.map((r) => {
      const on = r.list.filter((p) => p.on), off = r.list.filter((p) => !p.on);
      const chip = (p) => H.pick({ act: 'data-act="mon-open" data-id="' + p.id + '" data-from="dex"', go: true, img: sprOf(p), name: esc(shownName(p)), title: shownName(p),
        sub: p.on ? '占 ' + pctText(p.pct) : esc(condText(d.conds, p.when)) || '—', tags: p.state === 'caught' ? tag('已登记', 'ok') : p.on ? tag('现在会出', 'gold') : '' });
      return '<div class="card"><div class="title"><span>' + esc(r.place) + '</span><small>' + (r.indoor ? '室内' : r.weather ? r.weather.icon + ' ' + esc(r.weather.name) : '晴') + '</small><span class="sp"></span>' +
        (r.shut ? tag('现在潮位不对，进不去', 'warn') : '<small>野生 ' + r.wild + ' 场' + (r.trainers ? ' · 训练家 ' + r.trainers : '') + '</small>') + '</div>' +
        H.picks(on.map(chip), 'dense') +
        (off.length ? '<div class="meta">条件满足时才出：</div>' + H.picks(off.map(chip), 'dense') : '') + '</div>';
    }).join('');
    return h;
  }
  /* lost = 只列「登记过、现在手里没有」的；否则只列从没收集过的 */
  function missingHtml(d, now, lost) {
    const miss = d.list.filter((x) => (lost ? x.state === 'lost' : x.state !== 'caught' && x.state !== 'lost')).sort((a, b) => a.score - b.score);
    if (!miss.length) return lost ? '<div class="note ok"><b>这个地区没有「登记过、现在手里没有」的。</b></div>' : '<div class="note ok"><b>这个地区登记过的种类全了。</b>' + (d.list.some((x) => x.state === 'lost') ? '有些登记过、现在手里没有，看「登记过」。' : '') + '</div>';
    const by = {};
    miss.forEach((x) => { const g = howGroup(x.how); (by[g] = by[g] || []).push(x); });
    return GROUPS.filter((g) => by[g[0]]).map(([g, title]) => '<h2>' + title + '<small>' + by[g].length + ' 种</small></h2>' +
      H.picks(by[g].map((x) => {const row=H.pick({ act: 'data-act="mon-open" data-id="' + x.id + '" data-from="dex"', go: true, img: sprOf(x), name: '<span class="no">' + dex.no(x.id) + '</span> ' + esc(shownName(x)),
        sub: esc(howText(x.how, d.conds, now)), title: shownName(x), tags: (x.state === 'lost' ? tag('登记过、现在没有', 'warn') : tag('没收集过', 'ok')) + (x.legend ? tag('传说', 'gold') : '') });
        const act=PCC.hunt51.button(x);
        return act?'<li class="dqpick">'+row.replace('<li ','<div ').replace('</li>','</div>')+act+'</li>':row;
      }), true)).join('');
  }
  function gridHtml(d) {
    return H.picks(d.list.map((x) => {
      const g = x.how ? howGroup(x.how) : '';
      return H.pick({ act: 'data-act="mon-open" data-id="' + x.id + '" data-from="dex"', go: true, img: sprOf(x), name: esc(shownName(x)), sub: dex.no(x.id), title: shownName(x), dim: x.state === 'lost',
        tags: x.state === 'caught' ? '' : g === 'now' ? tag('现在能抓', 'ok') : g === 'evolve' ? tag('进化就有', 'gold') : x.state === 'lost' ? tag('登记过', 'warn') : '' });
    }), 'dense') + '<p class="meta" style="margin:4px 2px">灰的 = 登记过、现在没有 · 黑影 = 没见过</p>';
  }
  PCC.views.dex = function () {
    const g = gate();
    if (g) return g;
    const A = st.atlas, set = store.settings, now = PCC.now();
    const regions = A.regions.filter((r) => r.open && r.total);
    const region = regions.find((r) => r.key === set.dexRegion) || regions.find((r) => r.key === A.region) || regions[0];
    if (!region) return empty('还没有开放的地区。');
    const filter = ['missing', 'lost', 'here', 'all'].indexOf(set.dexFilter) >= 0 ? set.dexFilter : 'missing';
    const sv = PCC.app.save, seen = PCC.dexSeen(sv);
    let h = '<div class="card">' + line('图鉴', '<b>' + seen.n + '</b> / ' + seen.max + ' <small>登记过就算，放生了也算</small>') +
      line('拥有', '<b>' + PCC.dexCount(sv) + '</b> / ' + (PCC.data.dexTotal || '?') + ' <small>登记过、现在手里也有</small>') +
      '<div class="title" style="margin-top:6px"><span>' + regionPick('dexRegion', regions, region.key) + '</span><span class="sp"></span><span class="num"><b>' + region.have + '</b> / ' + region.total + '</span></div>' +
      '<div class="bar' + (region.have >= region.total ? ' done' : '') + '"><i style="width:' + Math.round(100 * region.have / Math.max(1, region.total)) + '%"></i></div>' +
      '<div class="meta" style="margin:0">' + esc(regions.map((r) => r.name + ' ' + r.have + '/' + r.total).join(' · ')) + '</div></div>';
    h += PCC.hunt51.header();
    h += seg('dexFilter', filter, [['missing', '未收集'], ['lost', '登记过'], ['here', '这一章出什么'], ['all', '全部']]);
    if (filter === 'here') return h + hereHtml(now);
    const e = cached(st.dex, region.key, freshEnough, () => engine.call('worldDex', { region: region.key }));
    if (!e.data) return h + (e.error ? '<div class="note bad">' + esc(e.error) + '</div>' : '<div class="card">正在查这个地区的每一只去哪拿…</div>');
    if (filter !== 'all') {
      const L = e.data.list, never = L.filter((x) => x.state !== 'caught' && x.state !== 'lost').length, lost = L.filter((x) => x.state === 'lost').length;
      h += '<div class="meta" style="margin:0 2px 6px">' + (filter === 'lost' ? '<b>登记过</b>：放生或换走了，不算「拥有」。' + lost + ' 种。' : '<b>未收集</b>：从没登记过。' + never + ' 种' + (lost ? '；另有 ' + lost + ' 种在「登记过」里。' : '。')) + '</div>';
    }
    const q=String(ui.query('dexq')||'').trim().toLowerCase();
    h+='<input class="search guide-search" type="search" data-input="dexq" autocomplete="off" value="'+esc(ui.query('dexq'))+'" placeholder="在当前地区查名字、编号或属性">';
    const shown=q ? {...e.data, list:e.data.list.filter(x=>[x.name,dex.no(x.id),...dex.types(x.id).map(dex.typeName)].join(' ').toLowerCase().includes(q))}:e.data;
    const visible=shown.list.filter(x=>filter==='all'||(filter==='lost'?x.state==='lost':x.state!=='caught'&&x.state!=='lost'));
    h += PCC.hunt51.bulk(visible,filter);
    h += q&&!visible.length ? empty('当前条件下没有匹配项，请尝试切换到「全部」。') : filter === 'all' ? gridHtml(shown) : missingHtml(shown, now, filter === 'lost');
    return h;
  };

  /* 一只宝可梦的详情 */
  function openMon(id, from) {
    st.monId = +id;
    st.mon = null;
    st.monFrom = from || 'dex';
    ui.setTab('mon');
    sync().then(() => engine.call('worldSpecies', { id: +id })).then((d) => { if (st.monId === +id) st.mon = d || { missing: true }; }, (e) => { if (st.monId === +id) st.mon = { error: fail(e) }; }).then(() => ui.render(true));
  }
  PCC.views.mon = function () {
    if (!st.monId) return empty('从「图鉴」里点一只宝可梦来看。');
    const d = st.mon, now = PCC.now();
    if (!d) return '<div class="card">正在查…</div>';
    if (d.error || d.missing) return '<div class="note bad">' + esc(d.error || '游戏里没有这个种类。') + '</div>';
    const stt = STATE[d.state] || [d.state, ''];
    const src = ui.sprite(d.id, false);
    let h = '<div class="card"><div class="big' + (hidden(d.state) ? ' unknown' : '') + '">' + (src ? '<span class="pic"><img alt="" src="' + esc(src) + '"></span>' : '') +
      '<div><div class="title"><span style="font-size:16px">' + esc(shownName(d)) + '</span></div><div class="meta">' + dex.no(d.id) + (hidden(d.state) ? '' : ' · ' + d.types.map(typeChip).join(' ')) + '</div>' +
      '<div>' + tag(stt[0], stt[1]) + (d.legend ? ' ' + tag('传说', 'gold') : '') + '</div>' +
      (d.catch ? '<div class="meta" style="margin:6px 0 0">每个球的捕获率 ' + pctText(d.catch) + '</div>' : '') + '</div></div>' +
      (d.how ? '<div class="note' + (howGroup(d.how) === 'now' || howGroup(d.how) === 'evolve' ? ' ok' : '') + '" style="margin-bottom:0"><b>最省事的办法</b><br>' + esc(howText(d.how, d.conds, now)) + '</div>' : '') +
      (PCC.runs && d.wild.length && !d.legend ? '<div class="acts">' + (d.state !== 'caught' ? '<button class="btn small main" data-act="hunt-start" data-id="' + d.id + '" type="button"' + (PCC.runs.cur ? ' disabled' : '') + ' title="进度在「补图鉴」里看">去抓它</button>' : '') +
        '<button class="btn small" data-act="hunt-start" data-id="' + d.id + '" data-shiny="1" type="button"' + (PCC.runs.cur ? ' disabled' : '') + ' title="异色率很低，要很久；进度在「异色狩猎」里看">刷它的异色</button>' +
        (d.state === 'caught' && PCC.pokeblockView ? '<button class="btn small" data-act="pb-open-species" data-id="' + d.id + '" type="button">预测口味</button>' : '') +
        '</div>' : (d.state === 'caught' && PCC.pokeblockView ? '<div class="acts"><button class="btn small" data-act="pb-open-species" data-id="' + d.id + '" type="button">预测口味</button></div>' : '')) + '</div>';
    h+=PCC.hunt51.detail(d);
    if (d.wild.length || d.later.length) {
      h += '<h2>野生<small>' + (d.wild.length ? d.wild.length + ' 处' : '') + '</small></h2><div class="card flat"><ul class="rows">' +
        d.wild.map((s) => '<li><span class="n">' + pctText(s.pct) + '</span><span class="m">' + esc(s.place) + ' <small>' + esc(s.chapter) + ' · Lv' + s.min + (s.max > s.min ? '–' + s.max : '') + '</small><br><small>' +
          (s.on ? '<span class="good">现在会出</span>' + (s.battles ? ' · 约 ' + s.battles + ' 场抓到' : '') : '只在' + esc(condText(d.conds, s.when)) + '出现' + (s.next ? ' · 下次 ' + esc(clock(s.next, now)) : ' · 这几天没有')) +
          '</small></span></li>').join('') +
        d.later.map((s) => '<li class="dimmed"><span class="n">' + pctText(s.pct) + '</span><span class="m">' + esc(s.place) + ' <small>' + esc(s.chapter) + ' · 还没到这一章</small></span></li>').join('') + '</ul></div>';
    }
    const others = d.other.map((o) => howText({ kind: o.kind, other: o, score: 0 }, d.conds, now));
    if (d.evo) others.unshift('由' + d.evo.fromName + evoNeed(d.evo) + (d.evo.owned ? '（手里有）' : '（手里没有）'));
    if (others.length) h += '<h2>别的途径</h2><div class="card flat"><ul class="rows">' + others.map((t) => '<li><span class="m">' + esc(t) + '</span></li>').join('') + '</ul></div>';
    if (d.next.length && !hidden(d.state)) {
      h += '<h2>它能进化成</h2>' + H.picks(d.next.map((e) => H.pick({ act: 'data-act="mon-open" data-id="' + e.to + '" data-from="' + esc(st.monFrom) + '"', go: true, img: sprOf({ id: e.to, state: e.state }),
        name: esc(hidden(e.state) ? '???' : e.name), sub: dex.no(e.to) + (e.level ? ' · Lv' + e.level : e.item ? ' · 用「' + esc(e.item) + '」' : ''), tags: e.state === 'caught' ? tag('已登记', 'ok') : '' })), '');
    }
    if (!d.wild.length && !d.later.length && !others.length) h += '<div class="card"><span class="dim">没有找到常规的获取途径，可能来自团体战或活动。</span></div>';
    return h;
  };

  /* ---------- 天气与时段 ---------- */
  const MOON = { full: '🌕 满月', new: '🌑 新月', wane: '🌘 渐亏', wax: '🌒 渐盈' };
  function timeChips(now) {
    const T = st.atlas && st.atlas.time;
    if (!T) return '';
    const chip = (x, until, label) => (x ? '<span class="chip">' + (x.icon || '') + ' <b>' + esc(x.name) + '</b>' + (until ? ' <span>' + label + ' ' + eta(until, false, '现在') + '</span>' : '') + '</span>' : '');
    return chip(T.phase, T.phase && T.phase.until, '还有') + chip(T.season, T.season && T.season.until, '还有') + chip(T.tide, T.tide && T.tide.until, '还有') +
      (T.moon ? '<span class="chip"><b>' + (MOON[T.moon] || T.moon) + '</b></span>' : '');
  }
  PCC.views.weather = function () {
    const g = gate();
    if (g) return g;
    const A = st.atlas, set = store.settings, now = PCC.now();
    const chapters = [];
    A.regions.filter((r) => r.open).forEach((r) => r.chapters.forEach((c) => chapters.push({ ch: c.ch, name: r.name + ' · ' + c.name })));
    const ch = chapters.some((c) => c.ch === set.wxChapter) ? set.wxChapter : A.here;
    const hours = [12, 24, 48].indexOf(set.wxHours) >= 0 ? set.wxHours : 24;
    let h = '<div class="chips" style="margin:0 0 8px">' + timeChips(now) + '</div>';
    h += '<div class="card"><div class="line"><span>章节</span><span><select data-set="wxChapter" data-num><option value="-1"' + (set.wxChapter < 0 || ch === A.here ? ' selected' : '') + '>正在走的这一章（' + esc(A.hereName) + '）</option>' +
      chapters.filter((c) => c.ch !== A.here).map((c) => '<option value="' + c.ch + '"' + (c.ch === ch && ch !== A.here ? ' selected' : '') + '>' + esc(c.name) + '</option>').join('') + '</select></span></div>' +
      '<div class="line"><span>看多久</span><span><select data-set="wxHours" data-num>' + [12, 24, 48].map((n) => '<option value="' + n + '"' + (n === hours ? ' selected' : '') + '>' + n + ' 小时</option>').join('') + '</select></span></div></div>';
    const e = cached(st.fc, ch + ':' + hours, (x) => hourOf(x.at) === hourOf(Date.now()) && !(x.error && Date.now() - x.at > 15000), () => engine.call('worldForecast', { ch, hours }));
    const d = e.data;
    if (!d) return h + (e.error ? '<div class="note bad">' + esc(e.error) + '</div>' : '<div class="card">正在取预报…</div>');
    const n = d.slots.length;
    const cls = (i, extra) => 'c' + (d.phases[i] === 'night' ? ' night' : '') + (i === 0 ? ' first' : '') + (i === n - 1 ? ' last' : '') + (extra || '');
    let grid = '<div class="tl" style="--n:' + n + '"><span class="lab"></span>' + d.slots.map((s, i) => '<span class="hr">' + (i % 3 === 0 ? new Date(s).getHours() + ':00' : '') + '</span>').join('');
    grid += '<span class="lab">昼夜</span>' + d.phases.map((k, i) => '<span class="' + cls(i) + '" title="' + esc((d.conds[k] || {}).name || '') + '">' + ((d.conds[k] || {}).icon || '') + '</span>').join('');
    if (d.tides) grid += '<span class="lab">潮汐</span>' + d.tides.map((k, i) => '<span class="' + cls(i) + '" title="' + esc((d.conds[k] || {}).name || '') + '">' + ((d.conds[k] || {}).icon || '') + '</span>').join('');
    d.routes.forEach((r) => {
      grid += '<span class="lab" title="' + esc(r.place) + '">' + esc(r.place) + '</span>' + (r.indoor
        ? '<span class="c in">室内，没有天气</span>'
        : r.keys.map((k, i) => '<span class="' + cls(i, k ? '' : ' dry') + '" title="' + esc(k ? ((d.conds[k] || {}).name || k) : '晴') + '">' + (k ? ((d.conds[k] || {}).icon || '') : '·') + '</span>').join(''));
    });
    grid += '</div>';
    h += '<h2>逐小时预报<small>' + esc(d.chapter) + '</small></h2><div class="card"><div class="scroll-x">' + grid + '</div>' +
      '<div class="meta" style="margin:8px 0 0">空白 = 晴。' + esc(Object.keys(d.conds).filter((k) => d.routes.some((r) => r.keys.indexOf(k) >= 0)).map((k) => d.conds[k].icon + ' ' + d.conds[k].name).join(' · ')) + '</div></div>';
    if (d.special.length) {
      h += '<h2>看条件才出的宝可梦<small>' + d.special.length + ' 种</small></h2>' + H.picks(d.special.map((x) => H.pick({ act: 'data-act="mon-open" data-id="' + x.id + '" data-from="weather"', go: true, img: sprOf(x),
        name: esc(shownName(x)), sub: esc(condText(d.conds, x.when)) + '<br>' + esc(x.places.join('、')) + ' · 占 ' + pctText(x.pct), title: shownName(x),
        tags: (x.on ? tag('现在会出', 'ok') : '') + (x.state === 'caught' ? '' : tag('没登记', 'gold')) })), true);
    }
    return h;
  };

  /* ---------- 收益 ---------- */
  const farm = st.farm;
  const loopKey = (k) => (/^\d+$/.test(String(k)) ? +k : String(k));
  async function loadLoops() { await sync(); st.loops = await engine.call('worldLoops'); st.loopsSerial = PCC.save.serial; st.loopsAt = Date.now(); farm.error = ''; }
  async function runFarm(region) {
    if (farm.running || !st.loops) return;
    const set = store.settings;
    const list = st.loops.loops.filter((l) => l.region === region).map((l) => ({ key: String(l.key), loops: [l.key] }));
    // 现在游戏里设着的循环（可能是好几章一起）也算一遍，好做对比
    const cur = st.loops.now.map(loopKey);
    if (cur.length > 1) list.unshift({ key: 'cur', loops: cur });
    if (!list.length) return;
    const sort = ['total', 'money', 'xp'].indexOf(set.farmSort) >= 0 ? set.farmSort : 'total';
    Object.assign(farm, { running: true, done: 0, total: list.length, tried: 0, stage: 'loop', error: '', minutes: set.farmMinutes, region, sort, best: null, applied: '', applyError: '' });
    ui.render(true);
    let out = null;
    try {
      await sync();
      out = await engine.call('worldFarmBest', { list, minutes: set.farmMinutes, sort, ms: PCC.battleCapMs ? PCC.battleCapMs() : 120000, tag: 'farm' }, (p) => {
        if (p.stage === 'loop') { farm.results[p.r.key] = Object.assign(p.r, { at: Date.now() }); farm.done++; }
        else { farm.stage = 'team'; farm.tried = p.tried || farm.tried; }
        redraw();
      });
      farm.at = Date.now();
      farm.best = out.best ? Object.assign(out.best, { safe: out.safe, tried: out.tried, capped: out.capped, sort }) : null;
    } catch (e) { farm.error = fail(e); }
    farm.running = false;
    ui.render(true);
    if (out && !out.cancelled && farm.best && farm.best.safe) await idleWith(farm.best);
  }
  /* 用算出来的队伍挂机：换上冒险队伍，把这个循环设到游戏里并从它开始。
   * 托管或前台流程在跑时不动游戏（它们也在换队伍、换章节），只留一个按钮 */
  async function idleWith(b) {
    if (!PCC.ops || farm.applying) return;
    if ((PCC.host && PCC.host.on) || (PCC.runs && PCC.runs.cur)) { farm.applyError = '有自动流程在跑，没有自动换上。'; ui.render(true); return; }
    const D = PCC.data, k = loopKey(b.key), name = PCC.loopName(k);
    const league = typeof k !== 'number';
    const region = league ? (k === 'L' ? 'kanto' : k.slice(2)) : (D.regions[D.chapters[k]] || {}).key;
    Object.assign(farm, { applying: true, applyError: '', applied: '' });
    ui.render(true);
    try {
      await PCC.ops.batch('用收益最高的队伍挂机', async () => {
        const t = await PCC.ops.applyTeam(b.team);
        await PCC.ops.setLoops([k], { [String(k)]: name });
        await PCC.ops.goChapter(league ? { league: true, region, chapters: (D.leagues && D.leagues[region]) || [], name } : { chapter: k, region, name });
        farm.applied = '已在「' + name + '」挂机' + (t && t.changed ? '，队伍换好了' : '，队伍不用换') + '。';
      });
    } catch (e) {
      farm.applyError = PCC.ops.Stopped && e instanceof PCC.ops.Stopped ? '已停止。队伍可能只换了一部分，请在游戏里看一眼。' : '没有完成：' + fail(e);
    }
    farm.applying = false;
    st.loops = null;
    ui.render(true);
  }
  /* 把某个循环设到游戏里，并从它开始 */
  function applyLoop(key) {
    const D = PCC.data, k = loopKey(key), name = PCC.loopName(k);
    const league = typeof k !== 'number';
    const region = league ? (k === 'L' ? 'kanto' : k.slice(2)) : (D.regions[D.chapters[k]] || {}).key;
    PCC.act({
      title: '把游戏里的循环设成「' + name + '」，并从它开始？',
      text: '别的循环会关掉。',
      yes: '设为循环', done: '已经在循环「' + name + '」',
      run: async () => {
        await PCC.ops.batch('循环「' + name + '」', async () => {
          await PCC.ops.setLoops([k], { [String(k)]: name });
          await PCC.ops.goChapter(league ? { league: true, region, chapters: (D.leagues && D.leagues[region]) || [], name } : { chapter: k, region, name });
        });
        return {};
      },
      after: () => { st.loops = null; },
    });
  }
  function stopLoops() {
    PCC.act({ title: '关掉游戏里的全部循环？', text: '冒险会照常往下走。', yes: '关掉', done: '循环已全部关掉',
      run: () => PCC.ops.setLoops([]), after: () => { st.loops = null; } });
  }
  PCC.views.farm = function () {
    const g = gate();
    if (g) return g;
    const A = st.atlas, set = store.settings, s = PCC.app.save;
    const needLoops = (!st.loops || st.loopsSerial !== PCC.save.serial) && !(farm.error && Date.now() - (st.loopsAt || 0) < 15000);
    if (needLoops && !farm.loading) { farm.loading = true; loadLoops().then(() => {}, (e) => { farm.error = fail(e); st.loopsAt = Date.now(); }).then(() => { farm.loading = false; ui.render(true); }); }
    if (!st.loops) return farm.error ? '<div class="note bad">' + esc(farm.error) + '</div>' : '<div class="card">正在列出可以循环的章节…</div>';
    const regions = A.regions.filter((r) => r.open && st.loops.loops.some((l) => l.region === r.key));
    const region = regions.find((r) => r.key === set.farmRegion) || regions.find((r) => r.key === A.region) || regions[0];
    if (!region) return empty('还没有可以循环的章节。');
    const now = arr(s.adv && s.adv.loops);
    let h = '<div class="card">' + line('现在', now.length ? '循环 ' + esc(now.map(PCC.loopName).join('、')) : '<span class="dim">没有设循环，冒险按顺序往下走</span>') +
      line('地区', regionPick('farmRegion', regions, region.key)) +
      line('每个走', '<select data-set="farmMinutes" data-num>' + [5, 10, 20, 40].map((n) => '<option value="' + n + '"' + (n === set.farmMinutes ? ' selected' : '') + '>' + n + ' 分钟</option>').join('') + '</select> <small>游戏时间；越长越准也越慢</small>') +
      '<div class="acts">' + (farm.running ? '<button class="btn small" data-act="farm-cancel" type="button">取消</button><small style="align-self:center">' + (farm.stage === 'team' ? '在换队员比收益：已试 ' + farm.tried + ' 支…' : '正在走第 ' + Math.min(farm.total, farm.done + 1) + ' / ' + farm.total + ' 个…') + '</small>'
        : '<button class="btn small main" data-act="farm-run" data-region="' + region.key + '" type="button"' + (farm.applying ? ' disabled' : '') + '>找收益最高的队伍并挂机</button>') +
      (now.length && PCC.ops ? '<button class="btn small" data-act="farm-stop-loops" type="button"' + (PCC.ops.busy ? ' disabled' : '') + '>关掉全部循环</button>' : '') + '</div></div>';
    if (farm.error) h += '<div class="note bad">' + esc(farm.error) + '</div>';
    const rows = st.loops.loops.filter((l) => l.region === region.key).map((l) => ({ l, r: farm.results[String(l.key)] })).filter((x) => x.r && x.r.ok);
    const cur = farm.results.cur && farm.results.cur.ok && farm.region === region.key ? farm.results.cur : null;
    if (!rows.length && !farm.running) {
      h += '<div class="card">还没算过这个地区。</div>';
    } else {
      const sort = ['total', 'money', 'xp'].indexOf(set.farmSort) >= 0 ? set.farmSort : 'total';
      // 旧版算出来的结果没有综合收益：按金钱排
      const val = (r) => (sort === 'xp' ? r.xpH + r.dupXpH : sort === 'total' && r.valueH != null ? r.valueH : r.moneyH);
      const totalOf = (r) => (r.valueH != null ? money(r.valueH) : '—');
      const extra = (r) => (r.valueH != null ? '经验折 ₽ ' + money(r.xpValueH) + ' · 糖果 ' + (r.candiesH || 0).toFixed(1) + ' 个（₽ ' + money(r.candyValueH) + '）· 道具 ' + (r.othersH || 0).toFixed(1) + ' 件（₽ ' + money(r.itemValueH) + '）' : '');
      // 每小时输不到半次的算稳，排前面
      const safe = (r) => r.defeatsH < 0.5;
      rows.sort((a, b) => (safe(b.r) - safe(a.r)) || (val(b.r) - val(a.r)));
      const best = rows.find((x) => safe(x.r));
      h += seg('farmSort', sort, [['total', '综合收益'], ['money', '按金钱'], ['xp', '按经验']]);
      const fb = !farm.running && farm.region === region.key ? farm.best : null;
      if (fb) {
        const label = { total: '综合收益', money: '金钱', xp: '经验' }[fb.sort];
        const r = fb.r, n = fb.now;
        const head = (x) => (x.valueH != null ? '折合 ₽ ' + money(x.valueH) + ' · ' : '') + '现钱 ₽ ' + money(x.moneyH) + ' · 经验 ' + money(x.xpH + x.dupXpH);
        h += '<div class="note ' + (fb.safe ? 'ok' : 'warn') + '"><b>' + esc(label) + '最高：' + esc(PCC.loopName(loopKey(fb.key))) + '</b>' + (fb.safe ? '' : ' <small>（每小时会输 ' + r.defeatsH.toFixed(1) + ' 次，没有自动挂机）</small>') +
          H.monCards(fb.mons) + '<small>每小时 ' + esc(head(r)) + (n && fb.from !== 'current' ? '<br>现在的队伍在这里：' + esc(head(n)) : fb.from === 'current' ? '<br>现在的队伍就是最好的' : '') +
          ' · 试了 ' + fb.tried + ' 支' + (fb.capped ? '，到了时间上限' : '') + '</small>' +
          (farm.applying ? '<div class="meta">正在游戏里换队伍、设循环…</div>' : farm.applied ? '<div class="meta good">' + esc(farm.applied) + '</div>' : '') +
          (farm.applyError ? '<div class="meta badc">' + esc(farm.applyError) + '</div>' : '') +
          (PCC.ops && !farm.applying && !farm.applied ? '<div class="acts"><button class="btn small main" data-act="farm-idle" type="button"' + (PCC.ops.busy ? ' disabled' : '') + '>换上并挂机</button></div>' : '') + '</div>';
      } else if (best) {
        const on = now.length === 1 && String(now[0]) === String(best.l.key);
        h += '<div class="note ok"><b>' + (sort === 'xp' ? '最涨经验' : sort === 'total' ? '综合收益最高' : '最赚钱') + '又不翻车的：' + esc(best.l.name) + '</b><br>' +
          (best.r.valueH != null ? '每小时折合 ₽ <b>' + money(best.r.valueH) + '</b>：' : '每小时 ') + '现钱 ₽ ' + money(best.r.moneyH) + ' · 经验 ' + money(best.r.xpH + best.r.dupXpH) +
          (extra(best.r) ? '<br><small>' + esc(extra(best.r)) + '</small>' : '') +
          (cur ? '<br><small>现在的循环：' + (cur.valueH != null ? '折合 ₽ ' + money(cur.valueH) + ' · ' : '') + '现钱 ₽ ' + money(cur.moneyH) + ' · 经验 ' + money(cur.xpH + cur.dupXpH) + (cur.defeatsH >= 0.5 ? ' · 每小时输 ' + cur.defeatsH.toFixed(1) + ' 次' : '') + '</small>' : '') +
          (PCC.ops ? '<div class="acts">' + (on ? '<small>游戏里已经在循环这一章。</small>' : '<button class="btn small main" data-act="farm-apply" data-key="' + best.l.key + '" type="button"' + (PCC.ops.busy ? ' disabled' : '') + '>设为循环</button>') + '</div>' : '') + '</div>';
      } else if (rows.length && !farm.running) h += '<div class="note warn">这个地区的章节现在都会翻车（每小时输半次以上）。先升级或换队伍。</div>';
      if (rows.some((x) => x.r.capped)) h += '<div class="meta" style="margin:8px 2px 0">队伍全员到了等级上限，表里的经验来自新补进队伍的宝可梦。</div>';
      h += '<div class="card flat"><div class="scroll-x" style="margin:0;padding:0"><table><thead><tr><th>循环</th><th class="r">综合 ₽</th><th class="r">现钱 ₽</th><th class="r">经验</th><th class="r">输</th></tr></thead><tbody>' +
        rows.map(({ l, r }) => '<tr class="' + (l.on ? 'cur' : '') + '"><td>' + esc(l.name) + (l.on ? ' <small>循环中</small>' : '') + (r.valueH != null && (r.candiesH || r.othersH) ? '<br><small class="dim">糖果 ' + (r.candiesH || 0).toFixed(1) + ' · 道具 ' + (r.othersH || 0).toFixed(1) + '</small>' : '') +
          (PCC.ops && !l.on ? '<br><button class="btn small" style="margin-top:3px" data-act="farm-apply" data-key="' + l.key + '" type="button"' + (PCC.ops.busy ? ' disabled' : '') + '>设为循环</button>' : '') + '</td>' +
          '<td class="r"><b>' + totalOf(r) + '</b></td><td class="r">' + money(r.moneyH) + '</td><td class="r">' + money(r.xpH + r.dupXpH) + '</td><td class="r ' + (safe(r) ? 'dim' : 'badc') + '">' + (r.defeatsH < 0.05 ? '0' : r.defeatsH.toFixed(1)) + '</td></tr>').join('') + '</tbody></table></div></div>';
    }
    if (rows.length) h += '<p class="foot">都按每小时算，带随机性；「输」是全队倒下的次数。</p>';
    return h;
  };

  /* ---------- 建议 ---------- */
  function loadTips() {
    if (st.tipsLoading || !engine.supported || !PCC.app.save) return;
    st.tipsLoading = true;
    sync().then(() => Promise.all([engine.call('worldTips'), st.atlas && st.atlasSerial === PCC.save.serial ? st.atlas : engine.call('worldAtlas')]))
      .then(([tips, atlas]) => { if (PCC.extras) { try { PCC.extras.zoneAlert(tips); } catch (e) { /* 提醒出错不影响别的 */ } } st.tips = tips; st.tipsAt = Date.now(); st.atlas = atlas; st.atlasAt = Date.now(); st.atlasSerial = PCC.save.serial; if (st.status !== 'ready') st.status = 'ready'; }, () => {})
      .then(() => { st.tipsLoading = false; ui.render(true); });
  }

  Object.assign(ui.actions, {
    'world-retry': () => { st.status = 'idle'; ensure(); ui.render(true); },
    'world-set': (d) => { store.put(d.path, d.value); ui.render(true); },
    'mon-open': (d) => openMon(d.id, d.from),
    'farm-run': (d) => runFarm(d.region),
    'farm-cancel': () => { if (farm.running) { Promise.resolve(engine.call('cancel', { tag: 'farm' })).catch(() => {}); } },
    'farm-apply': (d) => applyLoop(d.key),
    'farm-idle': () => { if (farm.best) idleWith(farm.best); },
    'farm-stop-loops': () => stopLoops(),
    'tips-load': () => loadTips(),
  });

  PCC.atlas = {
    state: st, loadTips, sync,
    /* 一个种类「最省事的办法」那一句（狩猎页的选择器用） */
    howLine: (d) => (d && d.how ? howText(d.how, d.conds || {}, PCC.now()) : ''),
    /* 首页用：引擎算好的建议（没算过返回 null） */
    tips: () => st.tips,
    /* 首页「现在可以做的事」标题右边的小链接 */
    tipsLink() {
      if (st.tipsLoading) return '正在看…';
      return '<button class="icon" style="padding:0 4px" data-act="tips-load" type="button">' + (st.tips ? '刷新' : '再看看能进化的、开放的传说区域') + '</button>';
    },
    /* 首页用：时段、季节、潮汐（引擎启动过才有） */
    chips: () => (st.atlas && hourOf(st.atlasAt) === hourOf(Date.now()) ? timeChips(PCC.now()) : ''),
    nowText() {
      const T = st.atlas && st.atlas.time;
      return T && T.phase ? [T.phase, T.season, T.tide].filter(Boolean).map((x) => x.name).join(' · ') : '';
    },
    /* 主循环每秒调用：引擎已经在跑、首页开着时，隔几分钟把建议刷新一下 */
    tick() {
      if (engine.status !== 'ready' || !store.settings.open || ui.tab !== 'home' || !st.tips) return;
      if (Date.now() - st.tipsAt > 180000 && PCC.save.serial !== st.atlasSerial) loadTips();
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
