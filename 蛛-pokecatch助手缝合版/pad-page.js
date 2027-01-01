// 「战斗 → 垫球」：K 值表、大师球留给谁、用谁垫；开始后垫到选的那一号的前一球停下来
(() => {
  'use strict';
  const { GOALS, names } = globalThis.SpiderPadPlan;
  const { make, num, span, row: padRow, counter } = window.SpiderPadKit, { faster, raidFirst } = globalThis.SpiderPadPlan;

  function setup(send, host) {
    const $ = id => document.getElementById(id), section = $('pad-module');
    let view = null, drawn = {}, message = '';
    const changed = (name, value) => { const key = JSON.stringify(value); if (drawn[name] === key) return false; drawn[name] = key; return true; };
    const text = (id, value) => { const el = $(id); if (el.textContent !== value) el.textContent = value; };
    const set = async patch => { message = ''; host.forget(); if (view) view.prefs = { ...view.prefs, ...patch }; await send('mega-pad', { op: 'set', patch }); drawn = {}; await refresh(); if ('pick' in patch) host.locked(); };
    const running = () => host.running();

    // 点哪个就选哪个，可以选几类：哪一类先会中，就停在那一球前面
    $('pp-goals').replaceChildren(...Object.entries(GOALS).map(([type, name]) => {
      const button = make('button', 'pp-goal', name);
      button.type = 'button'; button.dataset.goal = type;
      button.onclick = () => { const on = view?.prefs?.goals || []; void set({ goals: on.includes(type) ? on.filter(x => x !== type) : [...on, type], k: 0, there: 0 }); };
      return button;
    }));
    $('pp-noroam').onchange = event => void set({ noRoam: event.target.checked });
    // 已经停在必中的前一球时，只改吃不吃果，停着的那一球不动
    $('pp-eat').onchange = event => void set({ eat: event.target.checked, ...view?.prefs?.there && view.n === view.prefs.there - 1 ? {} : { k: 0, there: 0 } });
    $('pp-ding').onchange = event => { void set({ ding: event.target.checked }); if (event.target.checked) void send('mega-pad', { op: 'ding' }); };
    $('pp-raid').onchange = event => void set({ raid: event.target.checked });
    $('pp-lend').onchange = event => void set({ lend: event.target.checked });
    $('pp-arceus').onchange = event => void set({ arceus: event.target.checked });
    $('pp-swap').onchange = event => void set({ swap: event.target.checked });
    const count = counter({ solo: true, button: $('pp-calc'), note: $('pp-calc-note'), send, measure: host.measure, view: () => view, draw, done: async text => { message = text; drawn = {}; await refresh(); } });

    function drawTable() {
      const { rows, prefs, k, n } = view, busy = !!running();
      $('pp-now').replaceChildren('现在 ', make('b', '', num(n)), ' · 下一球 ', make('b', '', num(n + 1)));
      const { goals } = prefs;
      for (const button of $('pp-goals').children) { button.setAttribute('aria-pressed', String(goals.includes(button.dataset.goal))); button.disabled = busy; }
      $('pp-eat').checked = prefs.eat; $('pp-eat').disabled = busy; $('pp-ding').checked = prefs.ding;
      if (!changed('table', [rows.map(row => [row.k, row.types.length, row.fruit.length, row.sure, Object.values(row.who || {}).flat().length]), goals, k, n, busy])) return;
      $('pp-noroam').checked = prefs.noRoam;
      const list = $('pp-table'), top = list.scrollTop, before = list.dataset.k;
      list.replaceChildren(...rows.map(row => {
        const mine = type => goals.includes(type), on = row.types.some(mine) || row.fruit.some(mine), el = make('button', 'pp-row' + (on || !goals.length ? '' : ' is-dim')), tags = make('span', 'pp-tags');
        el.type = 'button'; el.disabled = busy || !on; el.setAttribute('aria-pressed', String(row.k === k));
        el.title = on ? '垫到 K ' + num(row.k - 1) + ' 停下' : goals.length ? '选的几类，这一球都不会中' : '先在上面选大师球留给谁';
        tags.append(...row.types.map(type => make('i', 'pp-tag is-' + type + (mine(type) ? ' is-goal' : ''), GOALS[type] + (row.who?.[type] ? '：' + row.who[type].map(one => one.name).join('、') : '') + (row.sure && type === 'raid' ? '（保底）' : ''))), ...row.fruit.map(type => make('i', 'pp-tag is-fruit' + (mine(type) ? ' is-mine' : ''), GOALS[type] + '（要吃果）')));
        el.append(make('b', '', 'K ' + num(row.k)), tags, make('small', '', row.k === n + 1 ? '下一球' : '差 ' + num(row.k - n - 1) + ' 球'));
        el.onclick = () => void set({ k: row.k, there: 0 });
        return el;
      }));
      if (!rows.length) list.append(make('p', 'quiet', '后面 2000 球里没有会中的。'));
      list.scrollTop = top;
      // 换了一类或一号时，把选中的那行带进来看
      if (before !== String(k)) { const row = list.querySelector('[aria-pressed=true]'); if (row) list.scrollTop = Math.max(0, row.offsetTop - list.offsetTop - 34); list.dataset.k = k; }
    }
    function drawPads() {
      $('pp-raid').checked = raidFirst(view.prefs); $('pp-lend').checked = view.prefs.lend; $('pp-raid').disabled = $('pp-lend').disabled = $('pp-arceus').disabled = !!running(); $('pp-arceus').checked = view.prefs.arceus; $('pp-swap').checked = view.prefs.swap;
      // 优先用的团闪、阿尔宙斯自动放在最上面，不用选
      const { prefs, pad, away, here } = view, auto = view.auto || [], at = one => auto.indexOf(one.key) >= 0 ? auto.indexOf(one.key) : one === away ? 8 : 9, pads = (away ? [away, ...view.pads] : [...view.pads]).sort((x, y) => at(x) - at(y)), busy = !!running();
      count.show(busy);
      const says = (view.says || []).join('　');
      $('pp-auto').hidden = !says; text('pp-auto', says);
      if (!changed('pads', [pads.map(one => [one.key, one.secs, one.known, one.bad, Math.round(one.lost * 100)]), prefs.pick?.key, busy, count.busy, here, auto])) return;
      $('pp-pads').replaceChildren(...pads.map(one => {
        const mine = prefs.pick?.key === one.key, self = !mine && auto.includes(one.key), ok = one.cost > 0, row = padRow(one, { tag: 'button', on: self, dim: !ok && !self, end: mine ? one === away ? '🔒 锁着' : '🔒 用它垫' : self ? '🔒 自动' : ok ? '用它垫' : '' });
        row.type = 'button'; row.disabled = busy || count.busy || !ok && !mine && !self; row.setAttribute('aria-pressed', String(mine));
        row.onclick = async () => {
          if (self) { message = one.name + '是「' + (one.type === 'raid' ? '优先用团闪垫' : '优先用阿尔宙斯垫') + '」自动放上的，关掉那个开关就不用它。'; draw(); return; }
          // 自己选了一只不是最快的：以您选的为准，不然马上又被换掉
          const stay = !mine && prefs.swap && !!faster(view.pads.filter(x => x.key !== one.key), one.secs);
          await set({ pick: mine ? null : { key: one.key, foe: one.foe, name: one.name }, ...mine && { keep: false }, ...stay && { swap: false } });
          if (stay) { message = '您选的不是最快的，已经把「自动换成更快的」关掉，一直锁着' + one.name + '。'; draw(); }
        };
        return row;
      }));
      if (!pads.length) $('pp-pads').append(make('p', 'quiet', '现在没有能拿来垫的。要有还没抓到的神兽、今天的团闪，或者开着的第 6 阶。'));
      $('pp-lock').hidden = !pad && !away;
      if (pad || away) text('pp-lock', '🔒 ' + (pad || away).name + (away ? '现在没开放，锁一直留着。' : '') + '一键扫荡只拿它来垫，不会抓；限时首领、一键日常也不打它。您自己去打会先弹窗问。再点一下它就解锁。');
    }
    function drawGo() {
      const { pad, leads, way, k, n, prefs, pads, room, capture } = view, busy = running(), go = $('pp-go'), goal = (view.fit.text || names(view.fit.types)) + (view.fit.fruit.length ? prefs.eat ? '，到时候自动吃果' : '，要先吃果再去打' : '');
      let say = message || host.said(), ready = false;
      if (busy) say = busy;
      else if (host.busy()) say = host.busy();
      else if (!capture) say = '游戏的「自动捕捉」关着，打赢了也不会抛球。请先在游戏的冒险页打开。';
      else if (!room) say = '电脑满了，游戏不会抛球。';
      else if (!prefs.goals.length) say = '先在上面选大师球留给谁。';
      else if (!k) say = '后面 2000 球里，选的几类都不会中。';
      else if (n === k - 1) say = '下一球 K ' + num(k) + ' 必中，留给' + goal + '。' + (view.fit.types.includes('raid') && pads.some(one => one.own) ? '今天的团闪您已经有了，要等换下一只再抓。' : '');
      else if (!pad && !leads.length && view.leadNew) { ready = true; say = say || '用' + (pads.find(one => one.key === view.leadNew)?.name || '它') + '垫 ' + num(k - 1 - n) + ' 球，停在 K ' + num(k - 1) + '。开始后先算打一球要多久。'; }
      else if (!pad && !leads.length) say = say || (view.away ? view.away.name + '现在没开放，等它开了再垫，或者换一只。' : '在上面选一只来垫。');
      else {
        const swaps = way.breaks.filter(x => x.key).map(x => 'K ' + num(x.k) + ' 换' + (pads.find(one => one.key === x.key)?.name || '别的') + '代垫一球'), halt = way.breaks.find(x => !x.key), balls = (halt ? halt.k : k) - 1 - n;
        ready = balls > 0;
        const main = pad || leads[0], led = way.led.map(({ key }) => leads.find(one => one.key === key)).map(one => (one.type === 'raid' ? '团闪' : '') + one.name).join('、'), sum = way.led.reduce((all, one) => all + one.balls, 0);
        const who = !sum ? '用' + main.name + '垫 ' + num(balls) + ' 球' : sum >= balls ? '用' + led + '垫 ' + num(balls) + ' 球' : '先用' + led + '，会抓到它的球换' + (pad ? pad.name : '别的') + '，一共垫 ' + num(balls) + ' 球';
        say = say || who + '，停在 K ' + num(n + balls) + (way.time ? '，约 ' + span(way.time) : '') + '。' + (swaps.length ? '途中会抓到' + main.name + '的球：' + swaps.slice(0, 3).join('，') + (swaps.length > 3 ? ' 等 ' + swaps.length + ' 处' : '') + '。' : '')
          + (halt ? (ready ? '' : '现在垫不了：') + 'K ' + num(halt.k) + ' 谁抛都会中，只能垫到它前面。' : '');
      }
      // 人在打能抛球的首领，可没有在垫：到了那一球不会停，先说清楚
      if (!busy && view.here) { const foe = pads.find(one => one.key === view.here)?.name || '首领', left = view.left?.key === view.here ? view.left.until : 0; say = '您正在打' + foe + '，但现在没有在垫' + (left > n ? '。刷新前说好的 K ' + num(left) + ' 到了会先退出来。' : '，到了 K 也不会停。') + say; }
      text('pp-say', say); go.textContent = busy ? '停止' : '开始垫步'; go.className = busy ? 'danger' : 'primary'; go.disabled = !busy && (!ready || !!host.busy() || count.busy);
    }
    function draw() {
      const { error } = view || { error: '' };
      $('pp-error').hidden = !error; text('pp-error', error || '');
      if (error || !view?.rows) return;
      drawTable(); drawPads(); drawGo();
    }
    $('pp-go').onclick = async () => { if (running()) host.stop(); else { message = ''; drawGo(); message = await host.start() || ''; } drawn = {}; await refresh(); };
    let asking = false;
    async function refresh() {
      if (asking || count.busy) return;
      asking = true;
      try {
        const reply = await send('mega-pad', { op: 'solo' });
        if (count.busy) return;
        view = reply?.rows ? reply : { ...view, error: reply?.error || '请打开并刷新 PokeCatch 游戏页。' };
        // 选的那只抓到了、或者换天了：放开锁
        if (view.gone && !running()) { await send('mega-pad', { op: 'set', patch: { pick: null } }); view.prefs.pick = null; view.gone = null; host.locked(); }
        draw();
      } finally { asking = false; }
    }
    setInterval(() => { if (!document.hidden && !section.hidden && !section.querySelector('button:active')) void refresh(); }, 2500);
    return { refresh, changed() { drawn = {}; if (!section.hidden) void refresh(); } };
  }
  window.SpiderPadPage = { setup };
})();
