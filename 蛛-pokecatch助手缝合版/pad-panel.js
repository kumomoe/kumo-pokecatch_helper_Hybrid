// 「一键扫荡」页里的垫球抓：接下来第几球谁中、中的球留给谁、用谁垫
(() => {
  'use strict';
  const { TYPES } = globalThis.SpiderPadPlan;
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
  const TONE = { mega: 'is-on', raid: 'is-gold', chroma: 'is-violet', legend: 'is-blue', roam: 'is-blue', arceus: 'is-gold' };
  const secs = ms => (ms / 1000).toFixed(ms < 9950 ? 1 : 0).replace('.0', '') + ' 秒一球';
  const span = ms => { const min = Math.max(1, Math.round(ms / 60000)); return min >= 120 ? Math.round(min / 60) + ' 小时' : min >= 60 ? '1 小时' + (min % 60 ? ' ' + min % 60 + ' 分' : '') : min + ' 分钟'; };

  function setup(send, { onChange = () => {} } = {}) {
    const $ = id => document.getElementById(id), box = $('pad-box'), methods = [...document.querySelectorAll('[data-pad-method]')];
    let view = null, running = null, drawn = {};
    const changed = (name, value) => { const key = JSON.stringify(value); if (drawn[name] === key) return false; drawn[name] = key; return true; };
    const text = (id, value) => { const el = $(id); if (el.textContent !== value) el.textContent = value; };
    const set = async patch => { if (view) view.prefs = { ...view.prefs, ...patch }; await send('mega-pad', { op: 'set', patch }); drawn = {}; await refresh(); onChange(); };
    for (const node of methods) node.onclick = () => void set({ method: node.dataset.padMethod });
    const more = $('pad-more');
    more.onclick = () => { const open = more.getAttribute('aria-expanded') !== 'true'; more.setAttribute('aria-expanded', String(open)); more.textContent = open ? '收起选项 ▾' : '更多选项 ▸'; paint(); };
    $('pad-warn').onchange = event => void set({ warn: event.target.checked });
    // 垫球抓时，原来那一大片勾选收在「更多选项」里
    function paint() {
      const pad = method() === 'pad', form = $('elite-form'), open = more.getAttribute('aria-expanded') === 'true';
      for (const node of methods) node.setAttribute('aria-pressed', String((node.dataset.padMethod === 'pad') === pad));
      $('pad-pane').hidden = !pad;
      form.classList.toggle('is-pad', pad); form.classList.toggle('is-pad-shut', pad && !open);
    }
    const method = () => view?.prefs?.method || 'pad';
    const find = key => view.targets.find(one => one.key === key), label = one => (one.shiny && one.type !== 'raid' ? '异色' : '') + one.name;
    function pic(one, big) { const el = make('span', 'house-face' + (big ? ' is-big' : '')); window.SpiderSprite?.(el, one.foe, one.shiny); return el; }

    function drawHero() {
      const { plan, targets, prefs } = view, [first] = plan.hits, title = $('pad-title'), goal = first && find(first.key), now = plan.now && find(plan.now.key), fast = plan.fastest;
      const face = $('pad-pic');
      if (changed('face', goal?.key)) { face.replaceChildren(); if (goal) window.SpiderSprite?.(face, goal.foe, goal.shiny); }
      if (!targets.length) { title.textContent = '现在没有能抛球的首领'; text('pad-sub', '还没抓到的神兽、今日团闪、第 6 阶闪光开放以后，这里会列出来。'); }
      else if (!first) { title.textContent = '想留的都抓到了'; text('pad-sub', '在下面「中的球留给谁」里点亮别的，或者等新的首领开放。'); }
      else {
        if (first.i === 1) title.textContent = '下一球必中';
        else title.replaceChildren('先垫 ', make('em', '', first.i - 1), ' 球，第 ' + first.i + ' 球必中');
        const busy = running?.name, left = first.i - 1, ms = fast?.ms;
        text('pad-sub', (busy ? '现在' + (running.kind === 'hit' ? '去抓' : '垫') + '：' + busy : first.i === 1 ? '去抓' + label(goal) : now ? '会用' + now.name + (now.ms ? '垫，' + secs(now.ms) : '试两球，看多快') : '没有能拿来垫的') + (left && ms ? '，还要约 ' + span(left * ms) : ''));
      }
      const marks = plan.hits.slice(0, 4), end = Math.max(20, (marks.at(-1)?.i || 0) * 1.08);
      $('pad-track').hidden = !marks.length;
      if (changed('track', marks.map(x => [x.i, x.key]))) {
        let past = -99;
        $('pad-track').replaceChildren(make('i', 'pad-line'), make('span', 'pad-here', '现在'), ...marks.flatMap(hit => {
          const at = hit.i / end * 100, one = find(hit.key);
          // 挨得太近的只画第一只，下面的名单里都有
          if (!one || at - past < 15 || at < 9) return [];
          past = at;
          const mark = make('span', 'pad-mark ' + TONE[one.type]);
          mark.style.left = at + '%'; mark.append(pic(one), make('u', '', '第 ' + hit.i + ' 球'));
          return [mark];
        }));
      }
    }
    async function swap(hit, key) {
      const one = find(key), { fastest, pads } = view.plan;
      if (key === fastest?.key) {
        const next = pads.find(x => x.key !== key && x.ms && !view.prefs.off.includes(x.key));
        const go = await window.spiderConfirm('抓了它，最快的垫步精灵就没了', one.name + '是现在垫球最快的，' + secs(one.ms) + '。抓到以后它就从名单里消失，' + (next ? '下一只最快的是' + next.name + '，' + secs(next.ms) + '，垫球会变慢。' : '之后就没有打过的能拿来垫了。') + '还是要把第 ' + hit.i + ' 球留给它吗？');
        if (!go) { drawn.hits = ''; drawHits(); return; }
      }
      await set({ swaps: { ...view.prefs.swaps, [hit.k]: key } });
    }
    function drawHits() {
      const { plan, prefs, targets } = view, { hits, fastest } = plan;
      if (!changed('hits', [hits, fastest?.key, targets.map(x => [x.key, x.sure])])) return;
      const list = $('pad-hits');
      list.replaceChildren(...hits.map(hit => {
        const one = find(hit.key), row = make('div', 'pad-hit'), n = make('div', 'pad-n'), body = make('div', 'pad-who'), head = make('div'), notes = [];
        n.append('第 ', make('b', '', hit.i), ' 球', make('small', '', 'K ' + hit.k.toLocaleString('en-US')));
        head.append(make('b', '', label(one)), make('span', 'house-tag ' + TONE[one.type], one.type === 'mega' && one.shiny ? 'Mega 异色' : TYPES[one.type]));
        if (hit.swapped) notes.push('您指定的');
        if (one.type === 'raid' && one.sure) notes.push('保底还差 ' + one.sure + ' 球');
        if (hit.only) notes.push('这一球只有' + TYPES[hit.only] + '能中');
        const last = one.key === fastest?.key && targets.length > 1;
        body.append(head, make('small', last ? 'is-warn' : '', last ? '抓了它，最快的垫步精灵就没了' : notes.join('，')));
        const pick = make('select');
        pick.setAttribute('aria-label', '第 ' + hit.i + ' 球换给谁');
        pick.append(...hit.alts.map(key => new Option(label(find(key)) + '（' + TYPES[find(key).type] + '）', key)));
        pick.value = hit.key; pick.disabled = hit.alts.length < 2;
        pick.onchange = () => void swap(hit, pick.value);
        const swapper = make('label', 'pad-swap' + (pick.disabled ? ' is-only' : ''), '换');
        swapper.append(pick);
        row.append(n, pic(one), body, swapper);
        return row;
      }));
      if (!hits.length) list.append(make('p', 'quiet', '没有要留的球。'));
      const picked = Object.keys(prefs.swaps).length;
      $('pad-reset').hidden = !picked;
    }
    $('pad-reset').onclick = () => void set({ swaps: {} });
    function drawKeep() {
      const { prefs, targets } = view;
      if (!changed('keep', [prefs.keep, targets.map(x => x.type)])) return;
      const names = [...prefs.keep, ...Object.keys(TYPES).filter(key => !prefs.keep.includes(key))];
      $('pad-keep').replaceChildren(...names.map(key => {
        const at = prefs.keep.indexOf(key), many = targets.filter(one => one.type === key).length, chip = make('button', 'pad-chip');
        chip.type = 'button'; chip.setAttribute('aria-pressed', String(at >= 0));
        chip.append(make('i', '', at >= 0 ? at + 1 : '−'), TYPES[key], make('small', '', many || ''));
        chip.title = many ? '现在有 ' + many + ' 只能打' : '现在没有能打的';
        chip.onclick = () => void set({ keep: at >= 0 ? prefs.keep.filter(x => x !== key) : [...prefs.keep, key] });
        return chip;
      }));
    }
    function drawPads() {
      const { plan, prefs, targets } = view, { pads, fastest } = plan;
      if (!changed('pads', [pads.map(x => [x.key, Math.round(x.ms / 200)]), prefs.off, running?.key, fastest?.key, view.lock?.key])) return;
      const { lock } = view, held = () => { const row = make('div', 'pad-pad is-held'), body = make('div', 'pad-who'), head = make('div'); head.append(make('b', '', '🔒 ' + lock.name)); body.append(head, make('small', '', lock.text)); row.append(pic(lock), body); return row; };
      $('pad-pads').replaceChildren(...lock ? [held()] : [], ...pads.map(one => {
        const row = make('label', 'pad-pad'), body = make('div', 'pad-who'), head = make('div'), use = make('input', 'filter-toggle');
        head.append(make('b', '', label(one) + (one.type === 'raid' ? '（今日团闪）' : '')), ...running?.key === one.key ? [make('span', 'house-tag is-ok', running.kind === 'hit' ? '正在抓' : '正在垫')] : one.key === fastest?.key ? [make('span', 'house-tag is-on', '最快')] : []);
        body.append(head, make('small', '', one.ms ? secs(one.ms) : one.best ? '还没量过，赢得最快的一场 ' + Math.round(one.best / (one.best > 1000 ? 1000 : 1)) + ' 秒' : '还没打过，会先试两球'));
        use.type = 'checkbox'; use.setAttribute('role', 'switch'); use.checked = !prefs.off.includes(one.key); use.setAttribute('aria-label', '用' + one.name + '垫球');
        use.onchange = () => void set({ off: use.checked ? prefs.off.filter(x => x !== one.key) : [...prefs.off, one.key] });
        row.append(pic(one), body, use);
        return row;
      }));
      if (!pads.length) $('pad-pads').append(make('p', 'quiet', targets.length ? '只剩游走的了，没有能拿来垫的。' : '现在没有能打的首领。'));
    }
    function draw() {
      paint();
      if (!view) return;
      $('pad-error').hidden = !view.error; text('pad-error', view.error || (view.capture ? '' : ''));
      if (view.error || !view.plan) return;
      const stop = !view.capture ? '游戏的「自动捕捉」关着，打赢了也不会抛球。请先在游戏的冒险页打开。' : !view.room ? '电脑满了，抓到也放不下。' : '';
      if (stop) { $('pad-error').hidden = false; text('pad-error', stop); }
      $('pad-warn').checked = view.prefs.warn;
      drawHero(); drawHits(); drawKeep(); drawPads();
      if (changed('wanted', [view.wanted?.length, view.capture, view.prefs.method, view.lock?.key])) onChange();
    }
    let asking = false;
    async function refresh() {
      if (asking) return;
      asking = true;
      try { const reply = await send('mega-pad', { op: 'read' }); if (reply?.prefs) view = { ...reply, targets: reply.targets || [] }; else view = { ...view || { prefs: null, targets: [] }, error: reply?.error || '请打开并刷新 PokeCatch 游戏页。' }; draw(); } finally { asking = false; }
    }
    const seen = () => !document.hidden && !box.hidden && !box.closest('section').hidden;
    let turns = 0;
    setInterval(() => { if ((seen() && !box.querySelector('select:focus,button:active')) || ++turns % 6 === 0) void refresh(); }, 2500);
    void refresh();
    return { refresh, method, lock: () => view?.lock || null, get view() { return view; }, wanted: () => method() === 'pad' ? view?.wanted || [] : [], usable: () => method() === 'pad' && !view?.error && !!view?.capture && !!view?.wanted?.length,
      // 正在打谁，由扫荡告诉这里
      now(value) { if (JSON.stringify(value) === JSON.stringify(running)) return; running = value; if (view && !view.error) draw(); } };
  }
  window.SpiderPadPanel = { setup };
})();
