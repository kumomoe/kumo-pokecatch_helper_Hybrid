(() => {
  'use strict';
  const {TIER_RANK, TIERS, REGIONS} = SpiderWish, SORT_KEY = 'spiderRoadPickSort', ACK_KEY = 'spiderShinyAutoAck', PAGE = 8;
  const STARF = 'starf-berry', ENIGMA = 'enigma-berry';
  const BERRIES = {[STARF]:'星桃果', [ENIGMA]:'谜芝果', 'cheri-berry':'樱子果', 'bluk-berry':'墨莓果', 'nanab-berry':'蕉香果',
    'razz-berry':'蔓莓果', 'golden-razz-berry':'金色蔓莓果'};
  const berryNames = row => [...new Set(row.berryKeys || [])].map(key => BERRIES[key] || key).join(' + ');
  const planText = row => [REGIONS[row.placeReg], row.sourceNote, berryNames(row), row.berry && '捕捉用' + BERRIES[row.berry]].filter(Boolean).join(' · ');
  const requirement = row => Array.isArray(row.requirements) ? row.requirements.filter(Boolean).join('，') : row.requirements || '';
  // 地区按图鉴归属筛：选卡洛斯就只看卡洛斯图鉴里的，不管去哪里遇到它。本章按实际地点筛
  function optionAt(row, region, here) {
    if (region && row.reg !== region) return null;
    const picked = here ? row.hereOption || (row.here ? row : null) : row;
    return !picked || here && picked.wait ? null : picked;
  }
  function matchesSearch(row, query) {
    if (!query) return true;
    const code = query.replace(/^#/, '');
    if (/^\d+$/.test(code)) {
      const id = Number(code);
      return row.id === id || row.baseId === id || row.roadFam === id;
    }
    const clean = text => text.toLowerCase().replace(/[\s·()（）]/g, '').replace(/^rotom/, '洛托姆');
    return clean(row.name).includes(clean(query));
  }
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
        <div class="line"><div id="road-pick-region" class="seg" role="group" aria-label="只看这个地区图鉴里的精灵"></div><input id="road-pick-search" type="search" placeholder="搜名字、形态或编号" aria-label="搜名字、形态或编号"></div>
        <p class="quiet">选地区只看那个地区图鉴里的精灵，会去最合适的地方抓，不一定在当地。</p>
        <div id="road-pick-sort" class="chips">
          <label class="chip-check"><input type="checkbox" data-sort="sure"><span>几乎必抓在前</span></label>
          <label class="chip-check"><input type="checkbox" data-sort="fresh"><span>未收集在前</span></label>
          <label class="chip-check" title="盒子里没有它，或者还缺它进化后的，图鉴里有没有过都算。培育屋、地下通道里的和挂着交换的算有"><input type="checkbox" data-sort="gone"><span>盒子里没有的闪在前</span></label>
          <label class="chip-check"><input type="checkbox" data-sort="rare"><span>稀有在前</span></label>
          <label class="chip-check"><input type="checkbox" data-sort="here"><span>只看不用换图的</span></label>
        </div>
        <div id="road-rotom-hints" class="quiet" hidden></div>
        <div id="road-pick-existing" class="line" hidden></div>
        <p id="road-pick-note" class="quiet" role="status" aria-live="polite" hidden></p>
        <div id="road-pick-rows"></div>
        <div id="road-pager" class="road-pager"><button type="button" aria-label="上一页">‹</button><span></span><button type="button" aria-label="下一页">›</button></div>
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
          <span class="opt-name" data-farm>垫步时</span><div class="chips" data-farm>
            <label class="chip-check" title="愿望单里碰不到的那一场，也换图去抓，不留给灰色徽章的波波和拉达。先挑几乎必抓的，每个家族轮一次：先轮稀有的，再少见，再常见。放满了会换成经验的自动跳过。可以吃的里点亮了蔓莓果才为它们吃，别的果子不吃"><input type="checkbox" data-set="turn"><span>愿望单外的也抓，稀有的先轮着来</span></label>
          </div>
          <span class="opt-name">可以吃</span><div class="chips road-berries">
            <label class="chip-check" title="同一场在不同地区的闪光率可能不同，按目标路线判断是否需要星桃果"><input type="checkbox" data-set="starf"><span>星桃果</span></label>
            <label class="chip-check" title="吃了才抓得住时，快到时吃 1 个蔓莓果或金色蔓莓果"><input type="checkbox" data-set="catch"><span>蔓莓果</span></label>
            <label class="chip-check" title="允许使用樱子果、墨莓果或蕉香果改变本场的遭遇结果"><input type="checkbox" data-set="rare"><span>稀有度果子</span></label>
            <label class="chip-check" title="允许使用谜芝果提高当地未收集精灵的遇见机会，也可配合稀有度果子使用"><input type="checkbox" data-set="enigma"><span>谜芝果</span></label>
            <label class="road-number"><span>每种至少留</span><input id="road-keep" type="number" min="0" max="999" inputmode="numeric"><span>个</span></label>
          </div>
          <span class="opt-name">其他</span><div class="chips">
            <label class="chip-check" title="同样抓得到时，先抓还没进化的"><input type="checkbox" data-set="young"><span>先抓幼崽</span></label>
            <label class="chip-check" title="您选的，和愿望单里指名的那只，要到某个时段才遇得到时，快到它时先去联盟等，联盟里不会用掉场次。这时不打野怪的任务照样做。愿望单里的最多等 12 小时；按条件加的整类不等"><input type="checkbox" data-set="hold"><span>等时段</span></label>
          </div>
          <span class="opt-name">提前提醒</span><div class="chips">
            <label class="road-number"><span>还差</span><input id="road-remind" type="number" min="0" max="500" inputmode="numeric"><span>场时提醒，0 为不提醒</span></label>
            <label class="chip-check"><input type="checkbox" data-set="ring"><span>响一声</span></label>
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
    let detailSeq = 0, detailStamp = '', savingPick = null;
    const pickRows = $('road-pick-rows');
    function pickMessage(text='', error=false) {
      pickNote.textContent = text;
      pickNote.hidden = !text;
      pickNote.classList.toggle('road-plan-blocked',error);
    }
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
    choices('road-far', 'far', [['none', '照常打', '不换图，离得近了才出发'], ['farm', '去最快的图刷场次', '优先试灰色徽章前三战，与整图跑法比较每增加 1 K 的实际用时，计入重开耗时，自动用更快的路线']]);
    const toggles = [...host.querySelectorAll('[data-set]')], numbers = [[$('road-keep'), 'keep'], [$('road-remind'), 'ahead']];
    for (const input of toggles) input.onchange = () => void send({type:'settings', patch:{[input.dataset.set]:input.checked}});
    for (const [input, key] of numbers) input.onchange = () => void send({type:'settings', patch:{[key]:Number(input.value)}});
    function drawSettings({settings}) {
      for (const [id, key] of [['road-fallback', 'fallback'], ['road-far', 'far']]) for (const el of $(id).children) el.setAttribute('aria-pressed', String(el.dataset.value === settings[key]));
      for (const input of toggles) input.checked = settings[input.dataset.set];
      for (const el of host.querySelectorAll('[data-farm]')) el.hidden = settings.far !== 'farm';
      for (const [input, key] of numbers) if (document.activeElement !== input) input.value = settings[key];
    }

    /* ---------- 现在在做什么 ---------- */
    const BY = {pick:'自己选的', wish:'愿望单', fallback:'顺便抓', turn:'轮着抓'};
    const SHAKY = '路上抓到新的可能会变';
    const spriteOf = (el, id) => window.SpiderSprite?.(el, id, true);
    // 写的是这一只本身的出现率。同一处还会随机出它的进化型，不能把整个家族的算在它头上
    const ownRate = choice => choice.own ?? choice.p;
    function drawNow() {
      const next = data.points.find(x => x.choice), box = $('road-now');
      const lines = [!data.capture && '游戏的自动捕捉没开，遇到异色也不会抓', data.side && '只看' + data.side + '这边的路线，不会自动跨到另一边', data.note].filter(Boolean);
      status.textContent = lines.join('。') || (data.auto ? '正在安排' : '打开后，每一只异色都会自动安排：先抓您为那一场选定的，再按愿望单。用现在的队伍去，不改动队伍。');
      box.hidden = !next;
      if (!next || !changed('now', [next.k, next.left, next.choice, about(next.at - data.at)])) return;
      const {choice} = next, text = make('div'), title = make('b', '', choice.name + ' ');
      title.append(make('small', '', BY[choice.by] + (choice.shaky ? ' · ' + SHAKY : ownRate(choice) >= 0.95 ? ' · 几乎必抓' : ' · 出现 ' + percent(ownRate(choice)) + (choice.p > ownRate(choice) + 0.01 ? '，同家族合计 ' + percent(choice.p) : ''))));
      text.append(title, make('span', '', '还要 ' + count.format(next.left + 1) + ' 场 · ' + about(next.at - data.at) + ' · ' + choice.place + (choice.hold ? ' · 等到 ' + clock(choice.hold.from) + ' 才出现' : '')));
      const plan = planText(choice);
      if (plan) text.append(make('small', 'road-plan-text', plan));
      box.replaceChildren(text);
      spriteOf(box, choice.id);
    }

    /* ---------- 接下来的异色 ---------- */
    more.onclick = () => { showing += 6; draw(); };
    function drawPoints() {
      const stock = $('road-stock'), fruits = [STARF, ENIGMA];
      if (changed('stock', fruits.map(key => data.stock[key]))) {
        stock.replaceChildren(...fruits.map(key => {
          const label = make('span', '', BERRIES[key] + ' ×' + (data.stock[key] || 0));
          window.SpiderItem?.(label, key);
          return label;
        }));
      }
      const list = data.points.slice(0, showing);
      more.hidden = data.points.length <= showing;
      more.textContent = '再看后面 ' + Math.min(6, data.points.length - showing) + ' 场';
      if (!changed('points', [list.map(x => [x.k, x.left, about(x.at - data.at), x.eats, x.starf, x.choice, x.pick, x.why, x.count, x.dead]), openK])) return;
      const focus = pointsBox.contains(document.activeElement) ? document.activeElement.dataset.k : '';
      pointsBox.replaceChildren(...list.length ? list.map(x => {
        const el = button('', 'road-point', () => void openPoint(openK === x.k ? null : x.k)), {choice, pick} = x;
        el.dataset.k = x.k;
        el.setAttribute('aria-expanded', String(openK === x.k));
        const head = make('span', 'road-left'), when = make('span', 'road-when', about(x.at - data.at)), who = make('span', 'road-who');
        head.append('还要 ', make('b', '', count.format(x.left + 1)), ' 场');
        if (x.starf || x.eats) { window.SpiderItem?.(when, STARF); when.title = x.eats ? '这条路线需要吃星桃果' : '星桃果预计仍在生效'; }
        if (choice) {
          who.append(make('span', 'road-name', choice.name), make('small', '', choice.hold ? '等到 ' + clock(choice.hold.from) : choice.shaky ? '可能会变' : BY[choice.by] + (ownRate(choice) < 0.95 ? ' · 出现 ' + percent(ownRate(choice)) : '')));
          spriteOf(who, choice.id);
        } else who.append(make('small', '', pick ? pick.name + '：' + pick.problem : x.why || '没选 · ' + x.count + ' 种可抓'));
        if (pick?.problem) who.title = '选了' + pick.name + '，但' + pick.problem;
        el.classList.toggle('is-off', !choice && x.dead);
        el.append(head, when, who);
        if (choice && (choice.sourceNote || choice.berryKeys?.length || choice.berry)) el.append(make('small', 'road-plan-text', planText(choice)));
        return el;
      }) : [make('p', 'quiet', '当前预测范围内没有闪点。')]);
      if (focus) [...pointsBox.children].find(el => el.dataset.k === focus)?.focus({preventScroll:true});
    }

    /* ---------- 这一场抓谁 ---------- */
    async function openPoint(k) {
      detailSeq++; detailStamp = '';
      openK = k; detail = null; page = 0; pickMessage();
      drawPoints(); drawPick();
      if (k === null) return;
      // 展开只更新内容，保留玩家正在看的位置。
      await updateDetail();
    }
    // 切换章节或树果选项时同步刷新展开项。较早发出的请求不得覆盖新场次。
    async function updateDetail() {
      if (!data || openK === null) return;
      const k = openK, entry = data.points.find(x => x.k === k);
      if (!entry) return;
      // 算一次要几百毫秒，会让游戏画面顿一下：离得远时隔几场才更新，选定时还会再核对
      const near = entry.left <= 6 ? entry.left : 6 + Math.ceil(Math.min(40, entry.left) / 6);
      const stamp = JSON.stringify([k, near, Math.floor(entry.at / 3600000), data.chapter,
        data.revision, data.reg, data.capture, data.stock, data.starfUntil, data.settings, entry.starf, entry.count, entry.choice]);
      if (detailStamp === stamp) return;
      detailStamp = stamp;
      const seq = ++detailSeq;
      try {
        const result = await point(k);
        if (openK !== k || seq !== detailSeq) return;
        detail = result;
        drawPick();
      } catch (error) {
        if (openK !== k || seq !== detailSeq) return;
        detailStamp = '';
        pickMessage(error.message || '候选读取失败，请重新展开这一场。',true);
      }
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

    const catches = row => !row.late && !requirement(row) && (row.capture.status === 'success' || row.capture.berry && data.settings.catch);
    const isSure = row => row.p >= 0.95 && !row.shaky && !row.wait && !!catches(row);
    function order(x, y) {
      return Number(!!catches(y)) - Number(!!catches(x)) || Number(!!x.wait) - Number(!!y.wait) || (sort.sure ? Number(isSure(y)) - Number(isSure(x)) : 0) ||
        (sort.fresh ? Number(x.collected) - Number(y.collected) : 0) || (sort.gone ? Number(y.boxGain > 0) - Number(x.boxGain > 0) : 0) || (sort.rare ? (TIER_RANK[x.tier] ?? 3) - (TIER_RANK[y.tier] ?? 3) : 0) || y.p - x.p || x.id - y.id;
    }
    function verdict(row) {
      const {status, berry, short} = row.capture;
      if (row.late) return ['来不及去了', 'is-no'];
      if (requirement(row)) return ['条件未满足', 'is-no'];
      if (berry) return ['需' + BERRIES[berry], 'is-berry'];
      if (status === 'success') return row.shaky ? [SHAKY, 'is-ok'] : row.p >= 0.95 ? ['几乎必抓', 'is-sure'] : ['遇到就抓得到', 'is-ok'];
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
      const all = detail?.rows || [];
      const matches = all.filter(row => matchesSearch(row, query));
      const rows = matches.map(row => optionAt(row, region, sort.here)).filter(Boolean).sort(order);
      const rotom = /洛托姆|^rotom|^#?0*479(?:0[1-5])?$|^(加热|清洗|结冰|旋转|切割)(形态)?$/.test(query);
      const hints = rotom && Array.isArray(detail?.rotomHints) ? detail.rotomHints : [];
      const hintBox = $('road-rotom-hints');
      hintBox.hidden = !hints.length;
      if (changed('rotom', hints)) {
        hintBox.replaceChildren(make('b', '', '洛托姆出没条件'), ...hints.map(text => {
          const [name, where, unlock] = text.split(' · ');
          const line = make('div');
          line.append(make('span', '', name), make('span', '', where));
          if (unlock) line.append(make('span', unlock === '已解锁' ? 'is-open' : 'is-locked', unlock));
          return line;
        }));
      }
      const pages = Math.max(1, Math.ceil(rows.length / PAGE));
      page = Math.min(page, pages - 1);
      back.disabled = page === 0; forward.disabled = page >= pages - 1;
      pageText.textContent = '第 ' + (page + 1) + ' / ' + pages + ' 页 · ' + rows.length + ' 种';
      const shown = rows.slice(page * PAGE, (page + 1) * PAGE);
      const existing = $('road-pick-existing'), pick = entry.pick;
      existing.hidden = !pick || shown.some(row => row.id === pick.id);
      if (!existing.hidden && changed('existing', [openK, pick, sending, savingPick])) {
        const cancel = button('取消选定', 'ghost', () => void selectTarget(entry,pick,true));
        cancel.disabled = sending || !!savingPick;
        existing.replaceChildren(make('span', 'quiet', ['已选 ' + pick.name, pick.problem].filter(Boolean).join(' · ')), cancel);
      }
      // 仅用可见字段判变。预估时间的毫秒变化、其他地区的备选不应重建按钮。
      const visible = shown.map(({regionOptions,hereOption,from,...row})=>({...row,from:row.wait?clock(from):''}));
      if (changed('pick', [openK,region,sort.here,rotom,visible,matches.length,entry.pick?.id,sending,savingPick,!detail])) {
        const empty = matches.length && (region || sort.here) ? '当前筛选没有符合条件的精灵，切换到「全部」并取消「只看不用换图的」可查看。'
          : rotom ? '这一场没有符合条件的洛托姆。' : '没有符合的，换个条件看看。';
        // 保持相同场次、相同精灵的按钮节点，避免按下和松开之间刷新导致 click 丢失。
        if (!shown.length) pickRows.replaceChildren(make('p','quiet',detail ? empty : '正在算这一场能遇到谁…'));
        else {
          const existing = new Map([...pickRows.children].map(el=>[el.dataset.candidate,el]));
          for (const [index,row] of shown.entries()) {
            const key = entry.k+'|'+row.id;
            const el = pickRow(row,entry,existing.get(key));
            el.dataset.candidate=key;
            if (pickRows.children[index]!==el) pickRows.insertBefore(el,pickRows.children[index]||null);
          }
          while (pickRows.children.length>shown.length) pickRows.lastElementChild.remove();
        }
      }
      const groups = detail?.misses ? [['这一场在它出没的地方，都是别的宝可梦', detail.misses.draw], ['现在没有道路能遇到', detail.misses.none], ['要等它的时段或天气', detail.misses.time], ['遇得到，但投球抓不住', detail.misses.ball]].filter(([, names]) => names?.length) : [];
      const misses = $('road-misses');
      misses.hidden = !groups.length;
      if (changed('misses', [openK, groups])) {
        misses.firstElementChild.textContent = '为什么有的抓不到（' + groups.reduce((n, [, names]) => n + names.length, 0) + ' 种）';
        misses.lastElementChild.replaceChildren(...groups.map(([why, names]) => { const p = make('p', 'quiet'); p.append(make('b', '', why + '：'), names.join('、')); return p; }));
      }
    }
    async function selectTarget(entry,row,cancel) {
      if (savingPick || sending || openK!==entry.k) return;
      const scope=sort.here ? {here:true} : {};
      const k=entry.k,id=row.id;
      savingPick={k,id};
      try {
        if (!cancel && !await window.SpiderShinyConsent('选定后自动去抓')) return;
        if (openK!==k) return;
        pickMessage(cancel?'正在取消选定…':'正在核对并保存 '+row.name+'…');
        drawPick();
        const reply=await send(cancel ? {type:'unpick',k} : {type:'pick',k,id,...scope});
        if (openK!==k) return;
        if (!reply?.ok) { pickMessage(reply?.text || '游戏页未确认操作，请重试。',true);return; }
        if (cancel) {pickMessage('已取消手动选定。');return;}
        const pick=data.points.find(x=>x.k===k)?.pick;
        if (pick?.id===id && pick.problem) pickMessage('已选 '+row.name+'，'+pick.problem,true);
        else if (row.wait && !data.settings.hold) pickMessage(row.name+'要等到 '+clock(row.from)+' 才遇得到，请打开「等时段」。',true);
        else if (row.capture.berry && !data.settings.catch) pickMessage('请允许使用蔓莓果，才能抓到'+row.name+'。',true);
        else pickMessage('已选定 '+row.name+'，优先于愿望单。');
      } catch(error) {
        if(openK===k)pickMessage(error.message||'操作没有完成，请重试。',true);
      } finally {
        savingPick=null;drawPick();
      }
    }
    function pickRow(row, entry, previous) {
      const el = previous || make('div', 'row road-row'), body = make('div', 'road-row-body'), title = make('div', 'road-row-title'), [text, tone] = verdict(row);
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
      const [from, to] = row.patch || [], time = row.wait ? '要等到 ' + clock(row.from) + (row.until ? '–' + clock(row.until) : '') : row.until ? '到 ' + clock(row.until) + ' 为止' : '';
      const position = row.sourceNote || (row.actual ? '沿当前路线' : from && '重开后第 ' + from + (to > from ? '–' + to : '') + ' 场');
      const where = make('small', '', [REGIONS[row.placeReg], row.chapter, row.route + (row.places > 1 ? ' 等 ' + row.places + ' 处' : ''), position, [row.when, time].filter(Boolean).join(' ')].filter(Boolean).join(' · '));
      if (row.wait) where.classList.add('is-wait');
      const own = make('span', 'road-own' + (row.collected ? row.boxGain > 0 ? ' is-gone' : '' : ' is-new'), row.collected ? row.boxGain > 0 ? row.inBox ? '有了，还差 ' + row.boxGain + ' 只去进化' : '有图鉴，盒子里没有' : row.inBox ? '已有异色' : '手里的能进化成它' : row.owned ? '只有普通的' : '还没抓过');
      const picked = entry.pick?.id === row.id;
      const choose = previous?.querySelector('button') || button('', '');
      const pending = savingPick?.k===entry.k && savingPick.id===row.id;
      choose.textContent = pending ? '处理中' : picked ? '取消' : '选定';
      choose.classList.toggle('ghost',picked);
      choose.onclick = () => void selectTarget(entry,row,picked);
      choose.disabled = sending || !!savingPick;
      choose.setAttribute('aria-label', (picked ? '取消' : '选定') + row.name);
      body.append(title, where);
      const needed = berryNames(row);
      if (needed) body.append(make('small', 'road-plan-text', '遭遇需 ' + needed));
      if (requirement(row)) body.append(make('small', 'road-plan-blocked', requirement(row)));
      if (previous) {
        el.querySelector('.road-row-body').replaceWith(body);
        el.querySelector('.road-own').replaceWith(own);
      } else {
        el.append(body,own,choose);
        spriteOf(el,row.id);
      }
      el.classList.toggle('is-picked',picked);
      return el;
    }

    /* ---------- 愿望单 ---------- */
    const wish = SpiderWish.create($('road-wish'), {
      kind:'road', catalog,
      empty:'还没有愿望。搜名字加入，或点下面的按钮加一整类。',
      quick:[
        {text:'全部未收集', title:'所有还没有异色的，图鉴更新后自动跟着变', wish:{t:'rule', need:'dex'}},
        {text:'全部未收集（排除已开图鉴形态）',title:'同一条异色图鉴已点亮，就不再追其他花纹、字母或形态。仍可手选或单独许愿。',wish:{t:'rule',need:'entry'}},
        {text:'当前地区未收集', title:'您现在所在地区里还没有异色的', wish:() => ({t:'rule', need:'dex', reg:data?.reg})},
        {text:'盒子里没有的闪', title:'让盒子里每种都能有一只，缺几只抓几只，进化能得到的也算。比如只有一只走路草，会再抓三只，留着进化成臭臭花、霸王花、美丽花。洛托姆这类互相变不了的形态各算各的。图鉴里有没有过都算；家族放满了、会换成经验的自动跳过', wish:{t:'rule', need:'box'}},
        {text:'市场热门', title:'今天异色交换里最抢手的 30 个家族，每天自动更新。放满了、会换成经验的自动跳过', wish:{t:'rule', hot:true}}
      ],
      note(item) {
        const next = data?.points.find(x => x.choice?.by === 'wish' && x.choice.wish === SpiderWish.label(item));
        return next ? {text:'还要 ' + count.format(next.left + 1) + ' 场', good:true} : data?.auto && item.t !== 'rule' ? {text:'本轮暂未排到'} : null;
      }
    });
    let dexAt = 0;
    async function drawDex() {
      if (Date.now() - dexAt < 60000) return;
      dexAt = Date.now();
      const list = await regions().catch(() => null);
      if (!list) { dexAt = 0; return; }
      $('road-dex').replaceChildren(...list.filter(x => x.all).map(x => {
        const el = button('', '', () => void wish.add([{t:'rule', need:'entry', reg:x.key, home:true}]));
        el.append(REGIONS[x.key] + ' ', make('b', '', x.got + '/' + x.all));
        el.title = (x.need ? '再收 ' + x.need + ' 种，' + REGIONS[x.key] + '异色的能力就再加 ' + Math.round(x.per * 100) + '%。' : '加成已满。') + '点一下，把' + REGIONS[x.key] + '图鉴里没收集的加进愿望单，不管在哪里遇到都抓';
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
        el.append(body, x.pending ? make('span','road-tag is-berry','待结算') :
          make('span', 'road-tag ' + (x.got ? 'is-sure' : 'is-no'), x.got ? '抓到了' : x.why || '没抓到'));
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
      try { data = await read(); draw(); void drawDex(); void updateDetail(); }
      catch (error) { status.textContent = error.message; }
      finally { reading = false; }
    }
    // 连着点几下时排队，一个都不丢
    let line = Promise.resolve();
    const send = request => line = line.catch(()=>{}).then(() => deliver(request));
    async function deliver(request) {
      sending = true;
      try {
        const reply = await action(request);
        if (reply?.text && !reply.ok) status.textContent = reply.text;
        sending = false;
        while (reading) await new Promise(resolve => setTimeout(resolve, 60));
        await refresh();
        return reply;
      } catch (error) { status.textContent = error.message; return {ok:false,text:error.message || '保存失败，请重试。'}; }
      finally { sending = false; draw(); }
    }
    return {refresh};
  }
  globalThis.PCPanel = {create};
})();
