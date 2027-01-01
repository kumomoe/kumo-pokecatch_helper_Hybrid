// 「一键扫荡」里的抓捕方式：垫球抓还是反复打；垫球抓时列出每只打一球要多久、排好的先后
(() => {
  'use strict';
  const { GOALS, raidFirst } = globalThis.SpiderPadPlan;
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
  const num = n => n.toLocaleString('en-US');
  const label = one => (one.shiny && one.type !== 'raid' ? '异色' : '') + one.name;
  const span = ms => { const min = Math.max(1, Math.round(ms / 60000)), hours = Math.floor(min / 60); return hours >= 10 ? hours + ' 小时' : hours ? hours + ' 小时' + (min % 60 ? ' ' + min % 60 + ' 分' : '') : min + ' 分钟'; };
  const secs = ms => { const s = Math.round(ms / 1000); return s >= 60 ? Math.floor(s / 60) + ' 分 ' + String(s % 60).padStart(2, '0') + ' 秒' : s + ' 秒'; };
  const stamp = at => new Date(at).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
  // 一行：立绘、名字、类别、打一球多久、右边的字。两页都用
  function row(one, { on = false, dim = false, end = '', tag = 'div' }) {
    const ok = one.cost > 0, el = make(tag, 'pp-pad' + (dim ? ' is-dim' : '') + (on ? ' is-on' : '')), who = make('span', 'pp-who'), face = make('span', 'house-face');
    window.SpiderSprite?.(face, one.foe, one.shiny);
    who.append(make('b', '', label(one)), make('i', 'pp-tag is-' + one.type, GOALS[one.type]));
    if (one.own) who.append(make('small', 'pp-own', '已有，只拿来垫'));
    if (one.type === 'raid' && one.lent && ok) who.append(make('small', one.friends ? 'pp-own' : '', one.friends ? '借 ' + one.friends + ' 只好友' : '没有好友可借'));
    if (one.lost >= .01) who.append(make('small', '', '会输 ' + Math.round(one.lost * 100) + '%'));
    el.append(face, who, make('span', 'pp-secs', ok ? secs(one.secs) : one.pad === false ? '不能垫' : one.bad || '还没算'), make('span', 'pp-pick', end));
    return el;
  }
  /* 「开始计算」：一只一只算，算出一只更新一只；算完存起来，两页共用。再点一次就停 */
  function counter({ button, note, send, measure, view, draw, done, solo = false }) {
    let job = null;
    const show = locked => {
      const now = view(), at = now?.at;
      button.textContent = job ? '停止' : at ? '重新计算' : '开始计算'; button.className = job ? 'danger' : at ? 'ghost' : 'primary'; button.disabled = !job && locked;
      const say = job ? '正在算 ' + (job.at + 1) + ' / ' + job.all + (job.name ? '：' + job.name : '') : at ? stamp(at) + ' 算的，快的在上面' : now?.pads?.length ? '先算一下每只打一球要多久' : '';
      if (note.textContent !== say) note.textContent = say;
    };
    button.onclick = async () => {
      if (job) { job.stop = true; return; }
      const now = view(), rows = {};
      if (!now?.pads?.length) return;
      const list = [...now.pads], { account } = now;
      job = { at: 0, all: list.length, name: '' }; draw();
      const reply = await measure(list, { solo, stopped: () => job.stop, onRow(one, got, at) {
        job.at = at; job.name = one.name;
        if (got) { rows[one.key] = got; const mine = view()?.pads.find(x => x.key === one.key); if (mine) Object.assign(mine, { cost: got.cost || 0, secs: (got.cost || 0) * 1120, bad: got.bad || '', lost: got.lost || 0, known: true, ...got.lent !== undefined ? { lent: got.lent, friends: got.friends } : {} }); }
        draw();
      } });
      job = null;
      if (Object.keys(rows).length) await send('mega-pad', { op: 'pace-save', rows, account });
      await done(reply?.error || '');
    };
    return { show, get busy() { return !!job; } };
  }
  window.SpiderPadKit = { make, num, label, span, secs, row, counter };

  function setup(send, { onChange, goals, measure, busy, doing = () => '' }) {
    const $ = id => document.getElementById(id), box = $('pad-box'), methods = [...document.querySelectorAll('[data-pad-method]')], eat = $('pad-eat'), keep = $('pad-keep'), swap = $('pad-swap'), first = $('pad-raid'), lend = $('pad-lend'), god = $('pad-arceus');
    let view = null, running = null, drawn = {}, message = '';
    const changed = (name, value) => { const key = JSON.stringify(value); if (drawn[name] === key) return false; drawn[name] = key; return true; };
    const method = () => view?.prefs?.method || 'pad';
    const set = async patch => { if (view?.prefs) view.prefs = { ...view.prefs, ...patch }; await send('mega-pad', { op: 'set', patch }); drawn = {}; await refresh(); onChange(); };
    for (const node of methods) node.onclick = () => void set({ method: node.dataset.padMethod });
    eat.onchange = () => void set({ eat: eat.checked });
    // 锁和「垫球」页是同一把：开着就一直锁，关掉就解锁
    keep.onchange = () => void set(keep.checked ? { keep: true } : { keep: false, pick: null });
    first.onchange = () => void set({ raid: first.checked });
    lend.onchange = () => void set({ sweepLend: lend.checked });
    swap.onchange = () => void set({ swap: swap.checked });
    god.onchange = () => void set({ arceus: god.checked });
    const count = counter({ button: $('pad-calc'), note: $('pad-note'), send, measure, view: () => view, draw, done: async text => { message = text; drawn = {}; await refresh(); } });

    function say() {
      if (message) return message;
      if (view.error) return view.error;
      if (!view.capture) return '游戏的「自动捕捉」关着，打赢了也不会抛球。请先在游戏的冒险页打开。';
      if (!view.room) return '电脑满了，抓到也放不下。';
      if (view.hold) return view.hold + '。';
      const { hits, total } = view.plan, find = key => view.all.find(one => one.key === key);
      if (!view.wanted.length) return '勾选的里面，现在没有要抓的。打过挑战、到了开放的时段以后会自动加进来。';
      if (!hits.length) return '后面 2000 球里，要抓的都不会中。';
      let last = view.n;
      const parts = hits.slice(0, 3).map(hit => { const balls = hit.k - last - 1, one = find(hit.key); last = hit.k; return (balls ? '垫 ' + num(balls) + ' 球' : '接着') + '抓' + label(one) + '（K ' + num(hit.k) + (hit.fruit ? '，要吃果' : '') + '）'; });
      return parts.join(' → ') + (hits.length > 3 ? ' → … 一共 ' + hits.length + ' 只' : '') + (view.pads.some(one => one.cost > 0) ? '，约 ' + span(total) : '。开始时会先算时间，次序可能会变') + (hits.length < view.wanted.length ? '。另外 ' + (view.wanted.length - hits.length) + ' 只在后面 2000 球里排不上' : '');
    }
    function draw() {
      for (const node of methods) node.setAttribute('aria-pressed', String(node.dataset.padMethod === method()));
      // 抓法在开始时就定下了，中途改的等这一轮扫完
      $('elite-method-note').hidden = !['pad', 'direct'].includes(doing()) || doing() === method();
      box.hidden = method() !== 'pad';
      if (!view?.prefs) return;
      eat.checked = view.prefs.eat; keep.checked = view.prefs.keep || !!view.prefs.pick;
      first.checked = raidFirst(view.prefs); lend.checked = view.prefs.sweepLend; god.checked = view.prefs.arceus; swap.checked = view.prefs.swap; swap.closest('label').hidden = !keep.checked;
      const { lock } = view, note = lock ? '锁着' + label({ ...lock, type: '' }) + '，' + (lock.away ? '现在没开放，开了就用它垫。' : '只拿来垫，不会抓它。') + '关掉就解锁' + (lock.grown ? '。已经抛过 ' + num(lock.tries) + ' 球，每球 ' + (lock.p * 100).toFixed(1) + '% 会抓到它，会越来越常换别的代垫' : '')
        : view.prefs.keep ? '算完时间就锁住最快的那只。团闪和 Mega 团会换，不锁' : '锁住以后只拿来垫、不抓，您关掉才解锁';
      keep.closest('label').title = note;
      if (!view.all) { $('pad-say').textContent = view.error || ''; return; }
      count.show(busy());
      const at = new Map(view.plan.hits.map(hit => [hit.key, hit.k])), auto = view.auto || [], row0 = one => running?.key === one.key ? 0 : auto.includes(one.key) ? 1 + auto.indexOf(one.key) : view.lock?.key === one.key ? 5 : 6,
        // 只露三排：正在打的、锁着的放最上面，其余快的在前
        list = view.all.filter(one => !one.idle && (one.pad !== false || view.wanted.includes(one.key))).sort((x, y) => row0(x) - row0(y));
      if (changed('pads', [list.map(one => [one.key, one.secs, one.bad, Math.round(one.lost * 100)]), view.wanted, [...at], running?.key, view.lock?.key, auto])) {
        const top = $('pad-pads').scrollTop;
        $('pad-pads').replaceChildren(...list.map(one => {
          const mine = view.wanted.includes(one.key), locked = view.lock?.key === one.key, el = row(one, { on: running?.key === one.key, dim: !mine && !(one.cost > 0) && !auto.includes(one.key), end: running?.key === one.key ? (locked ? '🔒 ' : '') + (running.kind === 'hit' ? '正在抓' : '正在垫') : locked ? '🔒 只垫' : auto.includes(one.key) && !mine ? '🔒 自动' : at.has(one.key) ? '抓 K ' + num(at.get(one.key)) : mine ? '要抓' : '只垫' });
          if (locked) el.title = view.lock.text;
          return el;
        }));
        if (!list.length) $('pad-pads').append(make('p', 'quiet', '现在没有能打的首领。'));
        $('pad-pads').scrollTop = top;
      }
      const says = (view.says || []).join('　');
      $('pad-auto').hidden = !says; if ($('pad-auto').textContent !== says) $('pad-auto').textContent = says;
      const text = say();
      if ($('pad-say').textContent !== text) $('pad-say').textContent = text;
      if (changed('outside', [method(), view.lock?.key])) onChange();
    }
    let asking = false;
    async function refresh() {
      if (asking || count.busy) return;
      asking = true;
      try {
        const reply = await send('mega-pad', { op: 'plan', ...goals() });
        if (count.busy) return;
        if (reply?.all) reply.pads = reply.all.filter(one => one.pad !== false);
        view = reply?.all ? reply : { prefs: reply?.prefs || view?.prefs || null, error: reply?.error || '请打开并刷新 PokeCatch 游戏页。' };
        draw();
      } finally { asking = false; }
    }
    const seen = () => !document.hidden && !box.closest('[data-modes]').hidden && !box.closest('section').hidden;
    let turns = 0;
    setInterval(() => { if (seen() || ++turns % 6 === 0) void refresh(); }, 2500);
    // 扫荡页的其余部分还没建好，等它建完再读
    setTimeout(refresh, 0);
    return { refresh, method, lock: () => view?.lock || null,
      // 正在打谁，由扫荡告诉这里
      now(value) { if (JSON.stringify(value) === JSON.stringify(running)) return; running = value; if (view?.all) draw(); } };
  }
  window.SpiderPadPanel = { setup };
})();
