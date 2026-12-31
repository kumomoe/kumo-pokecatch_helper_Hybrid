// 「战斗 → 垫球」：K 值表、大师球留给谁、用谁垫；开始后垫到选的那一号的前一球停下来
(() => {
  'use strict';
  const { GOALS, names } = globalThis.SpiderPadPlan;
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
  const num = n => n.toLocaleString('en-US');
  const span = ms => { const min = Math.max(1, Math.round(ms / 60000)), hours = Math.floor(min / 60); return hours >= 10 ? hours + ' 小时' : hours ? hours + ' 小时' + (min % 60 ? ' ' + min % 60 + ' 分' : '') : min + ' 分钟'; };
  const secs = ms => { const s = Math.round(ms / 1000); return s >= 60 ? Math.floor(s / 60) + ' 分 ' + String(s % 60).padStart(2, '0') + ' 秒' : s + ' 秒'; };

  function setup(send, host) {
    const $ = id => document.getElementById(id), section = $('pad-module');
    let view = null, drawn = {}, calc = null, message = '';
    const changed = (name, value) => { const key = JSON.stringify(value); if (drawn[name] === key) return false; drawn[name] = key; return true; };
    const text = (id, value) => { const el = $(id); if (el.textContent !== value) el.textContent = value; };
    const label = one => (one.shiny && one.type !== 'raid' ? '异色' : '') + one.name;
    const set = async patch => { message = ''; host.forget(); if (view) view.prefs = { ...view.prefs, ...patch }; await send('mega-pad', { op: 'set', patch }); drawn = {}; await refresh(); if ('pick' in patch) host.locked(); };
    const running = () => host.running();

    // 勾几类都行：哪一类先会中，就停在那一球前面
    const stop = $('pp-stop');
    $('pp-goals').replaceChildren(...Object.entries(GOALS).map(([type, name]) => {
      const row = make('label'), box = make('input');
      box.type = 'checkbox'; box.dataset.goal = type;
      box.onchange = () => { const goals = Object.keys(GOALS).filter(key => $('pp-goals').querySelector('[data-goal=' + key + ']').checked); void set({ goals, k: 0, there: 0 }); };
      row.append(box, make('span', '', name));
      return row;
    }));
    document.addEventListener('pointerdown', event => { if (stop.open && !stop.contains(event.target)) stop.open = false; });
    stop.addEventListener('keydown', event => { if (event.key === 'Escape' && stop.open) { stop.open = false; stop.querySelector('summary').focus(); event.stopPropagation(); } });
    function drawTable() {
      const { rows, prefs, k, n } = view, busy = !!running();
      $('pp-now').replaceChildren('现在 ', make('b', '', num(n)), ' · 下一球 ', make('b', '', num(n + 1)));
      const { goals } = prefs;
      for (const box of $('pp-goals').querySelectorAll('input')) { box.checked = goals.includes(box.dataset.goal); box.disabled = busy; }
      text('pp-stop-sum', !goals.length ? '未选择' : goals.length > 3 ? '已选 ' + goals.length + ' 类' : names(goals));
      if (!changed('table', [rows.map(row => [row.k, row.types.length, row.fruit.length]), goals, k, n, busy])) return;
      const list = $('pp-table'), top = list.scrollTop, before = list.dataset.k;
      list.replaceChildren(...rows.map(row => {
        const mine = type => goals.includes(type), on = row.types.some(mine) || row.fruit.some(mine), el = make('button', 'pp-row' + (on || !goals.length ? '' : ' is-dim')), tags = make('span', 'pp-tags');
        el.type = 'button'; el.disabled = busy || !on; el.setAttribute('aria-pressed', String(row.k === k));
        el.title = on ? '垫到 K ' + num(row.k - 1) + ' 停下' : goals.length ? '勾选的几类，这一球都不会中' : '先在上面勾选大师球留给谁';
        tags.append(...row.types.map(type => make('i', 'pp-tag is-' + type + (mine(type) ? ' is-goal' : ''), GOALS[type])), ...row.fruit.map(type => make('i', 'pp-tag is-fruit' + (mine(type) ? ' is-mine' : ''), GOALS[type] + '（要吃着果）')));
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
      const { pads, prefs, pad, at, here } = view, busy = !!running();
      const go = $('pp-calc');
      go.textContent = calc ? '停止' : at ? '重新计算' : '开始计算'; go.className = calc ? 'danger' : at ? 'ghost' : 'primary'; go.disabled = busy && !calc;
      text('pp-calc-note', calc ? '正在算 ' + (calc.at + 1) + ' / ' + calc.all + (calc.name ? '：' + calc.name : '') : at ? new Date(at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' 算的，快的在上面' : pads.length ? '先算一下每只打一球要多久' : '');
      if (!changed('pads', [pads.map(one => [one.key, one.secs, one.known, one.bad, Math.round(one.lost * 100)]), prefs.pick?.key, busy, !!calc, here])) return;
      $('pp-pads').replaceChildren(...pads.map(one => {
        const mine = pad?.key === one.key, ok = one.cost > 0, row = make('button', 'pp-pad' + (ok ? '' : ' is-dim')), who = make('span', 'pp-who'), face = make('span', 'house-face');
        row.type = 'button'; row.disabled = busy || !!calc || !ok && !mine; row.setAttribute('aria-pressed', String(mine));
        window.SpiderSprite?.(face, one.foe, one.shiny);
        who.append(make('b', '', label(one)), make('i', 'pp-tag is-' + one.type, GOALS[one.type]));
        if (one.lost >= .01) who.append(make('small', '', '会输 ' + Math.round(one.lost * 100) + '%'));
        row.append(face, who, make('span', 'pp-secs', ok ? secs(one.secs) : one.bad || '还没算'), make('span', 'pp-pick', mine ? '🔒 用它垫' : ok ? '用它垫' : ''));
        row.onclick = () => void set({ pick: mine ? null : { key: one.key, foe: one.foe, name: one.name }, there: 0 });
        return row;
      }));
      if (!pads.length) $('pp-pads').append(make('p', 'quiet', '现在没有能拿来垫的。要有还没抓到的神兽、今天的团闪，或者开着的第 6 阶。'));
      $('pp-lock').hidden = !pad;
      if (pad) text('pp-lock', '🔒 ' + pad.name + '在一键扫荡、限时首领、一键日常里都锁住了，因为抓到它就没法再垫。您自己去打也会先弹窗问。再点一下它就解锁。');
    }
    function drawGo() {
      const { pad, way, k, n, prefs, pads, room, capture } = view, busy = running(), go = $('pp-go'), goal = names(view.fit.types) + (view.fit.fruit ? '，要吃着加捕捉机会的果子去打' : '');
      let say = message || host.said(), ready = false;
      if (busy) say = busy;
      else if (host.busy()) say = host.busy();
      else if (!capture) say = '游戏的「自动捕捉」关着，打赢了也不会抛球。请先在游戏的冒险页打开。';
      else if (!room) say = '电脑满了，游戏不会抛球。';
      else if (!prefs.goals.length) say = '先在上面勾选大师球留给谁。';
      else if (!k) say = '后面 2000 球里，勾选的几类都不会中。';
      else if (n === k - 1) say = '下一球 K ' + num(k) + ' 必中，留给' + goal + '。';
      else if (!pad) say = say || '在上面选一只来垫。';
      else {
        const swaps = way.breaks.filter(x => x.key).map(x => 'K ' + num(x.k) + ' 换' + (pads.find(one => one.key === x.key)?.name || '别的') + '代垫一球'), halt = way.breaks.find(x => !x.key), balls = (halt ? halt.k : k) - 1 - n;
        ready = balls > 0;
        say = say || '用' + pad.name + '垫 ' + num(balls) + ' 球，停在 K ' + num(n + balls) + (pad.secs ? '，约 ' + span(balls * pad.secs) : '') + '。' + (swaps.length ? '途中会抓到' + pad.name + '的球：' + swaps.slice(0, 3).join('，') + (swaps.length > 3 ? ' 等 ' + swaps.length + ' 处' : '') + '。' : '')
          + (halt ? (ready ? '' : '现在垫不了：') + 'K ' + num(halt.k) + ' 谁抛都会中，只能垫到它前面。' : '');
      }
      text('pp-say', say); go.textContent = busy ? '停止' : '开始垫步'; go.className = busy ? 'danger' : 'primary'; go.disabled = !busy && (!ready || !!host.busy() || !!calc);
    }
    function draw() {
      const { error } = view || { error: '' };
      $('pp-error').hidden = !error; text('pp-error', error || '');
      if (error || !view?.rows) return;
      drawTable(); drawPads(); drawGo();
    }
    $('pp-go').onclick = async () => { if (running()) host.stop(); else { message = ''; drawGo(); message = await host.start() || ''; } drawn = {}; await refresh(); };
    $('pp-calc').onclick = async () => {
      if (calc) { calc.stop = true; return; }
      if (!view?.pads?.length) return;
      const { account } = view, list = [...view.pads], rows = {};
      calc = { at: 0, all: list.length, name: '' }; draw();
      const reply = await host.measure(list, { stopped: () => calc.stop, onRow(one, row, at) { calc.at = at; calc.name = one.name; if (row) { rows[one.key] = row; const mine = view.pads.find(x => x.key === one.key); if (mine) Object.assign(mine, { cost: row.cost || 0, secs: (row.cost || 0) * 1120, bad: row.bad || '', lost: row.lost || 0, known: true }); } draw(); } });
      calc = null; message = reply?.error || '';
      if (Object.keys(rows).length) await send('mega-pad', { op: 'pace-save', rows, account });
      drawn = {}; await refresh();
    };
    let asking = false;
    async function refresh() {
      if (asking || calc) return;
      asking = true;
      try {
        const reply = await send('mega-pad', { op: 'solo' });
        if (calc) return;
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
