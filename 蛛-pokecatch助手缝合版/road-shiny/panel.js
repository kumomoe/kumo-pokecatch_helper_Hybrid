(() => {
  'use strict';
  const {TIER_RANK, TIERS, REGIONS} = SpiderWish, SORT_KEY = 'spiderRoadPickSort', ACK_KEY = 'spiderShinyAutoAck', PAGE = 8;
  const BERRIES = {'razz-berry':'蔓莓果', 'golden-razz-berry':'金色蔓莓果'}, STARF = 'starf-berry';
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
  const button = (text, className, click) => { const el = make('button', className, text); el.type = 'button'; if (click) el.onclick = click; return el; };
  const count = new Intl.NumberFormat('zh-CN'), percent = p => (p >= 0.995 ? 100 : Math.round(p * 100)) + '%';
  const about = ms => ms < 90000 ? '马上' : ms < 5400000 ? '约 ' + Math.round(ms / 60000) + ' 分钟后' : '约 ' + (ms / 3600000).toFixed(1) + ' 小时后';
  const clock = at => (new Date(at).toDateString() === new Date().toDateString() ? '' : '明天 ') + new Date(at).toLocaleTimeString('zh-CN', {hour:'2-digit', minute:'2-digit', hour12:false});

  // 第一次打开会替玩家操作的开关时问一次，路闪和孵蛋共用
  window.SpiderShinyConsent = async what => {
    const saved = await chrome.storage.local.get(ACK_KEY).catch(() => ({}));
    if (saved[ACK_KEY] === true) return true;
    const ok = await window.spiderConfirm('打开「' + what + '」前请看清', '游戏的规则写明：预测异色并代替玩家游玩的扩展程序，是封号的理由之一。打开后，插件会按预测自己操作游戏。确定要打开吗？');
    if (ok) await chrome.storage.local.set({[ACK_KEY]:true}).catch(() => {});
    return ok;
  };

  function create(host, {read, action, point, regions, catalog}) {
    host.innerHTML = `
      <section class="set-group">
        <header><h3>全自动</h3><input id="road-auto-on" type="checkbox" class="filter-toggle" role="switch" aria-label="路闪全自动"></header>
        <div id="road-now" class="road-now" hidden></div>
        <p id="road-status" class="quiet" role="status"></p>
      </section>
      <section class="set-group">
        <header><h3>接下来的异色</h3><span id="road-stock" class="road-stock"></span></header>
        <div id="road-points" class="road-points"></div>
        <button id="road-more" class="ghost" type="button" hidden></button>
      </section>
      <section id="road-pick" class="set-group" hidden>
        <header><h3 id="road-pick-title"></h3><button id="road-pick-close" class="ghost" type="button">收起</button></header>
        <div class="line"><div id="road-pick-region" class="seg" role="group" aria-label="地区"></div><input id="road-pick-search" type="search" placeholder="搜名字或编号" aria-label="搜名字或编号"></div>
        <div id="road-pick-sort" class="chips">
          <label class="chip-check"><input type="checkbox" data-sort="sure"><span>几乎必抓在前</span></label>
          <label class="chip-check"><input type="checkbox" data-sort="fresh"><span>未收集在前</span></label>
          <label class="chip-check" title="图鉴里有过异色，但整个家族现在一只异色都没留"><input type="checkbox" data-sort="gone"><span>有图鉴但没留的家族在前</span></label>
          <label class="chip-check"><input type="checkbox" data-sort="rare"><span>稀有在前</span></label>
          <label class="chip-check"><input type="checkbox" data-sort="here"><span>只看不用换图的</span></label>
        </div>
        <div id="road-pick-rows"></div>
        <div id="road-pager" class="road-pager"><button type="button" aria-label="上一页">‹</button><span></span><button type="button" aria-label="下一页">›</button></div>
        <p id="road-pick-note" class="quiet" role="status"></p>
        <details id="road-misses" class="wish-more"><summary></summary><div></div></details>
      </section>
      <section class="set-group">
        <header><h3>愿望单</h3><span class="quiet">排在前面的先抓</span></header>
        <div id="road-wish" class="wish"></div>
        <div id="road-dex" class="chips road-dex"></div>
      </section>
      <section class="set-group">
        <header><h3>怎么抓</h3></header>
        <div class="opt-grid">
          <span class="opt-name">愿望单碰不到时</span><div id="road-fallback" class="seg"></div>
          <span class="opt-name">离得远时</span><div id="road-far" class="seg"></div>
          <span class="opt-name">可以吃</span><div class="chips road-berries">
            <label class="chip-check" title="有些场次只有星桃果生效时才会闪，快到时吃 1 个"><input type="checkbox" data-set="starf"><span>星桃果</span></label>
            <label class="chip-check" title="吃了才抓得住时，快到时吃 1 个蔓莓果或金色蔓莓果"><input type="checkbox" data-set="catch"><span>蔓莓果</span></label>
            <label class="chip-check" title="能让想要的那只更常出现时，吃 1 个樱子果、墨莓果或蕉香果"><input type="checkbox" data-set="rare"><span>稀有度果子</span></label>
            <label class="road-number"><span>每种至少留</span><input id="road-keep" type="number" min="0" max="999" inputmode="numeric"><span>个</span></label>
          </div>
          <span class="opt-name">其他</span><div class="chips">
            <label class="chip-check" title="同样抓得到时，先抓还没进化的"><input type="checkbox" data-set="young"><span>先抓幼崽</span></label>
            <label class="chip-check" title="自己选的那只要到某个时段才遇得到时，离它只剩 2 场就先去联盟等。联盟里不会用掉场次"><input type="checkbox" data-set="hold"><span>等时段</span></label>
          </div>
          <span class="opt-name">提前提醒</span><div class="chips">
            <label class="road-number"><span>还差</span><input id="road-remind" type="number" min="0" max="500" inputmode="numeric"><span>场时提醒，0 为不提醒</span></label>
            <label class="chip-check"><input type="checkbox" data-set="sound"><span>响一声</span></label>
          </div>
        </div>
      </section>
      <section class="set-group">
        <header><h3>遇闪记录</h3><button id="road-log-clear" class="ghost" type="button" hidden>清空</button></header>
        <p id="road-log-sum" class="quiet"></p>
        <div id="road-log"></div>
      </section>`;
    const $ = id => host.querySelector('#' + id);
    const auto = $('road-auto-on'), status = $('road-status'), pointsBox = $('road-points'), more = $('road-more'), pickBox = $('road-pick'), pickNote = $('road-pick-note');
    let data = null, reading = false, sending = false, showing = 6, openK = null, detail = null, page = 0, region = '', query = '', drawn = {};
    let sort = {sure:true, fresh:true, gone:false, rare:false, here:false};
    // 内容没变就不重画，免得打断点击和键盘焦点
    const changed = (name, value) => { const key = JSON.stringify(value); if (drawn[name] === key) return false; drawn[name] = key; return true; };

    /* ---------- 开关和设置 ---------- */
    // 弹窗开着时页面照常刷新，会把开关改回原样，所以先记下玩家点的是开还是关
    auto.onchange = async () => {
      const on = auto.checked;
      if (on && !await window.SpiderShinyConsent('路闪全自动')) { auto.checked = false; return; }
      await send({type:'automatic', on});
    };
    const choices = (id, key, list) => $(id).append(...list.map(([value, text, title]) => {
      const el = button(text, '', () => void send({type:'settings', patch:{[key]:value}}));
      el.dataset.value = value; el.title = title;
      return el;
    }));
    choices('road-fallback', 'fallback', [['new', '抓没收集的', '挑一只还没有异色的'], ['any', '什么都抓', '挑一只抓得到的'], ['skip', '跳过', '这一场不管，照常打']]);
    choices('road-far', 'far', [['none', '照常打', '不换图，离得近了才出发'], ['farm', '去最快的图刷场次', '先试三张图各打一会儿，之后一直在最快的那张打，场次涨得最快']]);
    const toggles = [...host.querySelectorAll('[data-set]')], numbers = [[$('road-keep'), 'keep'], [$('road-remind'), 'remind']];
    for (const input of toggles) input.onchange = () => void send({type:'settings', patch:{[input.dataset.set]:input.checked}});
    for (const [input, key] of numbers) input.onchange = () => void send({type:'settings', patch:{[key]:Number(input.value)}});
    function drawSettings({settings}) {
      for (const [id, key] of [['road-fallback', 'fallback'], ['road-far', 'far']]) for (const el of $(id).children) el.setAttribute('aria-pressed', String(el.dataset.value === settings[key]));
      for (const input of toggles) input.checked = settings[input.dataset.set];
      for (const [input, key] of numbers) if (document.activeElement !== input) input.value = settings[key];
    }

    /* ---------- 现在在做什么 ---------- */
    const BY = {pick:'自己选的', wish:'愿望单', fallback:'顺便抓'};
    const spriteOf = (el, id) => window.SpiderSprite?.(el, id, true);
    function drawNow() {
      const next = data.points.find(x => x.choice), box = $('road-now');
      const lines = [!data.capture && '游戏的自动捕捉没开，遇到异色也不会抓', data.side && '只看' + data.side + '这边的路线，不会自动跨到另一边', data.note].filter(Boolean);
      status.textContent = lines.join('。') || (data.auto ? '正在安排' : '打开后，每一只异色都会自动安排：先抓您为那一场选定的，再按愿望单。用现在的队伍去，不改动队伍。');
      box.hidden = !next;
      if (!next || !changed('now', [next.k, next.left, next.choice, about(next.at - data.at)])) return;
      const {choice} = next, text = make('div'), title = make('b', '', choice.name + ' ');
      title.append(make('small', '', BY[choice.by] + (choice.p < 0.95 ? ' · 出现 ' + percent(choice.p) : ' · 几乎必抓')));
      text.append(title, make('span', '', '还要 ' + count.format(next.left + 1) + ' 场 · ' + about(next.at - data.at) + ' · ' + choice.place));
      box.replaceChildren(text);
      spriteOf(box, choice.id);
    }

    /* ---------- 接下来的异色 ---------- */
    more.onclick = () => { showing += 6; draw(); };
    function drawPoints() {
      const stock = $('road-stock'), left = data.stock[STARF] || 0;
      if (changed('stock', left)) { stock.replaceChildren('星桃果 ×' + left); window.SpiderItem?.(stock, STARF); }
      const list = data.points.slice(0, showing);
      more.hidden = data.points.length <= showing;
      more.textContent = '再看后面 ' + Math.min(6, data.points.length - showing) + ' 场';
      if (!changed('points', [list.map(x => [x.k, x.left, about(x.at - data.at), x.eats, x.starf, x.choice, x.pick, x.why, x.count, x.dead]), openK])) return;
      const focus = pointsBox.contains(document.activeElement) ? document.activeElement.dataset.k : '';
      pointsBox.replaceChildren(...list.length ? list.map(x => {
        const el = button('', 'road-point', () => void openPoint(openK === x.k ? null : x.k)), {choice, pick} = x;
        el.dataset.k = x.k;
        el.setAttribute('aria-expanded', String(openK === x.k));
        const head = make('span', 'road-left'), when = make('span', 'road-when', about(x.at - data.at) + (x.eats ? '吃' : '')), who = make('span', 'road-who');
        head.append('还要 ', make('b', '', count.format(x.left + 1)), ' 场');
        if (x.starf) { window.SpiderItem?.(when, STARF); when.title = x.eats ? '这一场要吃了星桃果才会闪' : '生效中的星桃果管得到这一场'; }
        if (choice) {
          who.append(make('span', 'road-name', choice.name), make('small', '', choice.hold ? '等到 ' + clock(choice.hold.from) : BY[choice.by] + (choice.berry ? ' · 吃' + BERRIES[choice.berry] : '')));
          spriteOf(who, choice.id);
        } else who.append(make('small', '', pick ? pick.name + '：' + pick.problem : x.why || '没选 · ' + x.count + ' 种可抓'));
        if (pick?.problem) who.title = '选了' + pick.name + '，但' + pick.problem;
        el.classList.toggle('is-off', !choice && x.dead);
        el.append(head, when, who);
        return el;
      }) : [make('p', 'quiet', '24 小时内没有会闪的场次。')]);
      if (focus) [...pointsBox.children].find(el => el.dataset.k === focus)?.focus();
    }

    /* ---------- 这一场抓谁 ---------- */
    async function openPoint(k) {
      openK = k; detail = null; page = 0; pickNote.textContent = '';
      drawPoints(); drawPick();
      if (k === null) return;
      try { detail = await point(k); } catch (error) { pickNote.textContent = error.message; }
      if (openK !== k) return;
      drawPick();
      pickBox.scrollIntoView({block:'nearest', behavior:'smooth'});
    }
    $('road-pick-close').onclick = () => void openPoint(null);
    $('road-pick-region').append(...[['', '全部'], ...Object.entries(REGIONS)].map(([key, name]) => {
      const el = button(name, '', () => { region = key; page = 0; drawPick(); });
      el.dataset.region = key;
      return el;
    }));
    $('road-pick-search').oninput = event => { query = event.target.value.trim().toLowerCase(); page = 0; drawPick(); };
    const sorts = [...host.querySelectorAll('[data-sort]')], [back, pageText, forward] = $('road-pager').children;
    for (const input of sorts) input.onchange = () => { sort = Object.fromEntries(sorts.map(x => [x.dataset.sort, x.checked])); page = 0; drawPick(); void chrome.storage.local.set({[SORT_KEY]:sort}).catch(() => {}); };
    void chrome.storage.local.get(SORT_KEY).then(saved => { sort = {...sort, ...saved[SORT_KEY]}; drawPick(); }).catch(() => {});
    back.onclick = () => { page--; drawPick(); };
    forward.onclick = () => { page++; drawPick(); };

    const catches = row => !row.late && (row.capture.status === 'success' || row.capture.berry);
    const isSure = row => row.p >= 0.95 && !row.wait && !!catches(row);
    function order(x, y) {
      return Number(!!catches(y)) - Number(!!catches(x)) || Number(!!x.wait) - Number(!!y.wait) || (sort.sure ? Number(isSure(y)) - Number(isSure(x)) : 0) ||
        (sort.fresh ? Number(x.collected) - Number(y.collected) : 0) || (sort.gone ? Number(!!y.famGone) - Number(!!x.famGone) : 0) || (sort.rare ? (TIER_RANK[x.tier] ?? 3) - (TIER_RANK[y.tier] ?? 3) : 0) || y.p - x.p || x.id - y.id;
    }
    function verdict(row) {
      const {status, berry, short} = row.capture;
      if (row.late) return ['来不及去了', 'is-no'];
      if (berry) return ['吃' + BERRIES[berry] + (row.p >= 0.95 ? '必抓' : '抓得到'), 'is-berry'];
      if (status === 'success') return row.p >= 0.95 ? ['几乎必抓', 'is-sure'] : ['遇到就抓得到', 'is-ok'];
      return [{duplicate:'这个家族放满了，会换成经验', full:'仓库满了', settings:'自动捕捉的设置不抓它'}[status] || (short ? BERRIES[short] + '不够' : '抓不住'), 'is-no'];
    }
    function drawPick() {
      pickBox.hidden = openK === null;
      if (openK === null || !data) return;
      const entry = data.points.find(x => x.k === openK);
      if (!entry) return void openPoint(null);
      $('road-pick-title').textContent = '还要 ' + count.format(entry.left + 1) + ' 场的这只，抓谁';
      for (const el of $('road-pick-region').children) el.setAttribute('aria-pressed', String(el.dataset.region === region));
      for (const input of sorts) input.checked = !!sort[input.dataset.sort];
      const all = detail?.rows || [], number = Number(query);
      const rows = all.filter(row => (!region || row.reg === region) && (!sort.here || row.here && !row.wait) && (!query || (number ? row.id === number : row.name.toLowerCase().includes(query)))).sort(order);
      const pages = Math.max(1, Math.ceil(rows.length / PAGE));
      page = Math.min(page, pages - 1);
      back.disabled = page === 0; forward.disabled = page >= pages - 1;
      pageText.textContent = '第 ' + (page + 1) + ' / ' + pages + ' 页 · ' + rows.length + ' 种';
      const shown = rows.slice(page * PAGE, (page + 1) * PAGE);
      if (changed('pick', [openK, shown, entry.pick?.id, entry.choice?.id, sending, !detail])) {
        $('road-pick-rows').replaceChildren(...shown.length ? shown.map(row => pickRow(row, entry)) : [make('p', 'quiet', detail ? '没有符合的，换个条件看看。' : '正在算这一场能遇到谁…')]);
      }
      const groups = detail ? [['这一场在它出没的地方，都是别的宝可梦', detail.misses.draw], ['现在没有道路能遇到', detail.misses.none], ['要等它的时段或天气', detail.misses.time], ['遇得到，但投球抓不住', detail.misses.ball]].filter(([, names]) => names.length) : [];
      const misses = $('road-misses');
      misses.hidden = !groups.length;
      if (changed('misses', [openK, groups])) {
        misses.firstElementChild.textContent = '为什么有的抓不到（' + groups.reduce((n, [, names]) => n + names.length, 0) + ' 种）';
        misses.lastElementChild.replaceChildren(...groups.map(([why, names]) => { const p = make('p', 'quiet'); p.append(make('b', '', why + '：'), names.join('、')); return p; }));
      }
    }
    function pickRow(row, entry) {
      const el = make('div', 'row road-row'), body = make('div', 'road-row-body'), title = make('div', 'road-row-title'), [text, tone] = verdict(row);
      const name = make('b', '', row.name);
      name.dataset.tier = row.tier || '';
      title.append(name, make('span', 'road-tag ' + tone, text));
      if (row.p < 0.95) title.append(make('span', 'road-tag', '出现 ' + percent(row.p)));
      if (row.tier === 'rare') title.append(make('span', 'road-tag is-rare', TIERS.rare));
      if (row.mega) title.append(make('span', 'road-tag', '可 Mega'));
      if (row.dex?.gain.length) {
        const more = make('span', 'road-tag is-sure', '异色图鉴进度 +' + row.dex.gain.length);
        more.title = '抓到后，连同进化能点亮：' + row.dex.gain.join('、') + '。地区异色图鉴点亮得越多，全队加成越高';
        title.append(more);
      } else if (row.dex?.mine.length) {
        const mine = make('span', 'road-tag', '手里的能进化补 ' + row.dex.mine.length + ' 种');
        mine.title = '已有的异色进化后就能点亮：' + row.dex.mine.join('、') + '，不用再抓';
        title.append(mine);
      }
      const [from, to] = row.patch, time = row.wait ? '要等 ' + clock(row.from) + '–' + clock(row.until) : row.until ? '到 ' + clock(row.until) + ' 为止' : '';
      const where = make('small', '', [row.chapter + ' · ' + row.route + (row.places > 1 ? ' 等 ' + row.places + ' 处' : ''), '重开后第 ' + from + (to > from ? '–' + to : '') + ' 场', [row.when, time].filter(Boolean).join(' ')].filter(Boolean).join(' · '));
      if (row.wait) where.classList.add('is-wait');
      const own = make('span', 'road-own' + (row.collected ? row.famGone ? ' is-gone' : '' : ' is-new'), row.famGone ? row.collected ? '有图鉴，家族没留' : '没收集，家族也没留' : row.collected ? '已有异色' : row.owned ? '只有普通的' : '还没抓过');
      const picked = entry.pick?.id === row.id;
      const choose = button(picked ? '取消' : '选定', picked ? 'ghost' : '', async () => {
        if (picked) return void send({type:'unpick', k:entry.k});
        if (!await window.SpiderShinyConsent('选定后自动去抓')) return;
        const done = await send({type:'pick', k:entry.k, id:row.id});
        pickNote.textContent = !done?.ok ? done?.text || '' : row.wait && !data.settings.hold ? row.name + '要等到 ' + clock(row.from) + ' 才遇得到。在下面「怎么抓」里打开「等时段」，才会去联盟等它。' :
          row.capture.berry && !data.settings.catch ? '它要吃' + BERRIES[row.capture.berry] + '才抓得住。请在下面「可以吃」里点亮「蔓莓果」。' :
          entry.eats && !data.settings.starf ? '这一场要吃星桃果才会闪。请在下面「可以吃」里点亮「星桃果」。' : done.text + '，到时会自动出发。';
      });
      choose.disabled = sending;
      choose.setAttribute('aria-label', (picked ? '取消' : '选定') + row.name);
      body.append(title, where);
      el.append(body, own, choose);
      if (picked) el.classList.add('is-picked');
      spriteOf(el, row.id);
      return el;
    }

    /* ---------- 愿望单 ---------- */
    const wish = SpiderWish.create($('road-wish'), {
      kind:'road', catalog,
      empty:'还没有愿望。搜名字加入，或点下面的按钮加一整类。',
      quick:[
        {text:'全部未收集', title:'所有还没有异色的，图鉴更新后自动跟着变', wish:{t:'rule', need:'dex'}},
        {text:'当前地区未收集', title:'您现在所在地区里还没有异色的', wish:() => ({t:'rule', need:'dex', reg:data?.reg})},
        {text:'有图鉴但没留的家族', title:'图鉴里有过异色，但整个家族现在一只异色都没留的。抓回来一只留着，对战塔的奖励蛋就先出别的家族', wish:{t:'rule', need:'gone'}},
        {text:'市场热门', title:'今天异色交换里最抢手的 30 个家族，每天自动更新。放满了、会换成经验的自动跳过', wish:{t:'rule', hot:true}}
      ],
      note(item) {
        const next = data?.points.find(x => x.choice?.by === 'wish' && x.choice.wish === SpiderWish.label(item));
        return next ? {text:'还要 ' + count.format(next.left + 1) + ' 场', good:true} : data?.auto && item.t !== 'rule' ? {text:'24 小时内碰不到'} : null;
      }
    });
    let dexAt = 0;
    async function drawDex() {
      if (Date.now() - dexAt < 60000) return;
      dexAt = Date.now();
      const list = await regions().catch(() => null);
      if (!list) { dexAt = 0; return; }
      $('road-dex').replaceChildren(...list.filter(x => x.all).map(x => {
        const el = button('', '', () => void wish.add([{t:'rule', need:'dex', reg:x.key}]));
        el.append(REGIONS[x.key] + ' ', make('b', '', x.got + '/' + x.all));
        el.title = (x.need ? '再收 ' + x.need + ' 种，' + REGIONS[x.key] + '异色的能力就再加 ' + Math.round(x.per * 100) + '%。' : '加成已满。') + '点一下，把' + REGIONS[x.key] + '没收集的加进愿望单';
        return el;
      }));
    }

    /* ---------- 遇闪记录 ---------- */
    $('road-log-clear').onclick = () => void send({type:'clear-history'});
    function drawLog() {
      const {history} = data, today = history.filter(x => new Date(x.at).toDateString() === new Date().toDateString());
      $('road-log-clear').hidden = !history.length;
      $('road-log-sum').textContent = history.length ? '今天遇到 ' + today.length + ' 只，抓到 ' + today.filter(x => x.got).length + ' 只' : '打开路闪预测后，遇到的每一只异色都会记在这里，没抓到也会写原因。';
      if (!changed('log', history)) return;
      $('road-log').replaceChildren(...history.slice(0, 12).map(x => {
        const el = make('div', 'row road-row'), body = make('div', 'road-row-body');
        body.append(make('b', '', x.name), make('small', '', new Date(x.at).toLocaleString('zh-CN', {month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false}) + ' · ' + x.place + (x.by ? ' · ' + BY[x.by] : '')));
        el.append(body, make('span', 'road-tag ' + (x.got ? 'is-sure' : 'is-no'), x.got ? '抓到了' : x.why || '没抓到'));
        spriteOf(el, x.id);
        return el;
      }));
    }

    function draw() {
      if (!data) return;
      if (!sending) auto.checked = data.auto;
      drawNow(); drawPoints(); drawPick(); drawLog(); drawSettings(data); wish.refresh();
    }
    async function refresh() {
      if (reading) return;
      reading = true;
      try { data = await read(); draw(); void drawDex(); }
      catch (error) { status.textContent = error.message; }
      finally { reading = false; }
    }
    // 连着点几下时排队，一个都不丢
    let line = Promise.resolve();
    const send = request => line = line.then(() => deliver(request));
    async function deliver(request) {
      sending = true;
      try {
        const reply = await action(request);
        if (reply?.text && !reply.ok) status.textContent = reply.text;
        sending = false;
        while (reading) await new Promise(resolve => setTimeout(resolve, 60));
        await refresh();
        return reply;
      } catch (error) { status.textContent = error.message; return null; }
      finally { sending = false; draw(); }
    }
    return {refresh};
  }
  globalThis.PCPanel = {create};
})();
