// 「自动练级」页：培育屋和队伍的开关，以及共用的自选名单
(() => {
  'use strict';
  const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; };
  const button = (text, className, click) => { const node = make('button', className, text); node.type = 'button'; node.onclick = click; return node; };
  const ROMAN = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ'], AT = { pen: '在培育屋', aide: '在辅助位', team: '在队伍里', under: '在地下' }, PAGE = 40;

  function setup(send) {
    const $ = id => document.getElementById(id), module = $('train-module');
    let box = [], slots = null, picks = [], filter = { text: '', shiny: false, rank: false, fav: false }, shown = PAGE, busy = false, stamp = '';
    const seats = [...document.querySelectorAll('#team-train-seats button')], after = [...document.querySelectorAll('#pen-train-wide button')];
    const team = async patch => { await send('mega-train-team', { patch }); await refresh(); };
    const pen = async patch => { await send('mega-egg-train-action', { patch }); await refresh(); };
    $('team-train-on').onchange = event => void team({ on: event.target.checked });
    $('pen-train-on').onchange = event => void pen({ on: event.target.checked });
    $('team-train-buddy').onchange = event => void team({ buddy: event.target.checked });
    for (const node of seats) node.onclick = () => void team({ seats: Number(node.dataset.seats) });
    // 有名单时管「名单练满以后」，没有名单时管「有等阶的异色练完后」
    for (const node of after) node.onclick = () => void pen({ [picks.length ? 'more' : 'wide']: node.dataset.wide === '1' });
    const change = async next => { picks = next; draw(true); await send('mega-train-picks', { uids: picks }); };
    $('train-search').oninput = event => { filter.text = event.target.value.trim().toLowerCase(); shown = PAGE; draw(true); };
    for (const node of document.querySelectorAll('[data-train-only]')) node.onchange = () => { filter[node.dataset.trainOnly] = node.checked; shown = PAGE; draw(true); };
    $('train-clear').onclick = () => void change(picks.filter(uid => !doneOf(box.find(x => x.uid === uid))));

    function face(mon) {
      const name = make('span', 'train-name');
      name.append(make('b', '', mon.name));
      window.SpiderSprite?.(name, mon.id, mon.shiny);
      if (mon.rank) name.append(make('i', 'train-rank', (ROMAN[mon.rank] || mon.rank) + ' 阶'));
      if (mon.full) name.append(make('small', 'is-full', '练满了')); else if (AT[mon.at]) name.append(make('small', '', AT[mon.at]));
      return name;
    }
    const doneOf = mon => !mon || mon.full;
    const bar = level => { const box = make('span', 'train-bar'), fill = make('i'); fill.style.width = Math.min(100, level) + '%'; box.append(fill); return box; };
    // 培育屋的两种位置：寄放位练级用，辅助位只看不动
    function drawSlots() {
      const host = $('train-slots');
      host.hidden = !slots;
      if (!slots) return;
      const cell = (mon, locked) => { const node = make('span', 'train-cell' + (locked ? ' is-aide' : '')); if (mon) { window.SpiderSprite?.(node, mon.id, mon.shiny); node.append(make('small', '', locked ? mon.name : mon.full ? '满级' : mon.level + ' 级')); node.title = mon.name; } else node.append(make('b', '', '＋'), make('small', '', '空')); return node; };
      const part = (title, list, open, locked) => { const node = make('div', 'train-part'), row = make('div', 'train-cells'); row.append(...Array.from({ length: Math.max(open, list.length) }, (_, i) => cell(list[i], locked))); node.append(make('small', 'quiet', title), row); return node; };
      host.replaceChildren(part('寄放位，练级用', slots.guests, slots.open, false), ...slots.aideOpen || slots.aides.length ? [part('辅助位，不动它', slots.aides, slots.aideOpen, true)] : []);
    }
    function draw(force) {
      const mark = JSON.stringify([picks, filter, shown, slots, box.map(mon => [mon.uid, mon.level, mon.at, mon.full])]);
      if (!force && mark === stamp) return;
      stamp = mark;
      const byId = new Map(box.map(mon => [mon.uid, mon])), list = $('train-picks'), top = list.scrollTop;
      const move = (at, to) => { const next = [...picks]; next.splice(to, 0, ...next.splice(at, 1)); return change(next); };
      list.replaceChildren(...picks.map((uid, at) => {
        const mon = byId.get(uid), row = make('div', 'row train-row');
        const up = button('▲', 'ghost', () => void move(at, at - 1)), down = button('▼', 'ghost', () => void move(at, at + 1)), drop = button('✕', 'ghost', () => void change(picks.filter(x => x !== uid)));
        up.disabled = !at; down.disabled = at === picks.length - 1;
        const name = mon?.name || '这只';
        up.setAttribute('aria-label', name + '往前排'); down.setAttribute('aria-label', name + '往后排'); drop.setAttribute('aria-label', '不练' + name + '了');
        row.append(make('i', 'wish-order', at + 1), mon ? face(mon) : make('span', 'train-name', box.length ? '已经不在了' : '读取中…'), mon ? bar(mon.level) : make('span', 'train-bar'), make('span', 'train-level', mon ? mon.level + ' 级' : ''), up, down, drop);
        return row;
      }));
      list.scrollTop = top;
      $('train-count').textContent = picks.length ? picks.length + ' 只' : '';
      $('train-empty').hidden = picks.length > 0;
      $('train-after').textContent = picks.length ? '名单练满以后' : '有等阶的异色练完后';
      drawSlots();
      const done = picks.filter(uid => box.length && doneOf(byId.get(uid))).length;
      $('train-clear').hidden = !done;
      $('train-clear').textContent = '清掉练满的 ' + done + ' 只';
      const chosen = new Set(picks), found = box.filter(mon => !mon.full && !chosen.has(mon.uid) && (!filter.shiny || mon.shiny) && (!filter.rank || mon.rank) && (!filter.fav || mon.fav) && (!filter.text || mon.name.toLowerCase().includes(filter.text) || String(mon.id) === filter.text));
      $('train-box').replaceChildren(...found.slice(0, shown).map(mon => {
        const node = button('', 'train-add', () => void change([...picks, mon.uid]));
        node.append(face(mon), make('span', 'train-level', mon.level + ' 级'));
        node.setAttribute('aria-label', '加入名单：' + mon.name);
        return node;
      }));
      $('train-more').hidden = found.length <= shown;
      $('train-more').textContent = '再看 ' + Math.min(PAGE, found.length - shown) + ' 只（还有 ' + (found.length - shown) + '）';
      $('train-none').hidden = found.length > 0;
      $('train-none').textContent = box.length ? '没有符合的，换个条件看看。' : '正在读取仓库…';
    }
    $('train-more').onclick = () => { shown += PAGE; draw(true); };

    let boxAt = 0;
    async function refresh(whole) {
      if (busy) return;
      busy = true;
      try {
        const reply = await send('mega-train-read');
        if (!reply?.team) { $('team-train-note').textContent = reply?.error || '请打开并刷新 PokeCatch 游戏页。'; return; }
        $('team-train-on').checked = reply.team.on;
        $('team-train-buddy').checked = reply.team.buddy;
        $('team-train-note').textContent = reply.team.on ? reply.team.note || '正在看队伍' : reply.team.away ? reply.team.note || '打完这一场，把原来的队伍放回去' : '野外打赢一场，队里每只都拿一整份经验。留几个位置给要练的，练满一只换下一只；关掉就把原来的队伍放回去。';
        for (const node of seats) node.setAttribute('aria-pressed', String(Number(node.dataset.seats) === reply.team.seats));
        for (const node of after) node.setAttribute('aria-pressed', String((node.dataset.wide === '1') === (reply.picks.length ? reply.more : reply.wide)));
        $('pen-train-on').checked = !!reply.pen?.on;
        $('pen-train-note').textContent = reply.pen?.on ? reply.pen.note || '正在看培育屋' : '里面练满的自动换出来，换上还没满级的。';
        if (whole || Date.now() - boxAt > 6000 || JSON.stringify(reply.picks) !== JSON.stringify(picks)) {
          const all = await send('mega-train-box');
          if (all?.ok) { box = all.box; slots = all.slots; boxAt = Date.now(); picks = reply.account && reply.account !== all.account ? [] : reply.picks; }
        }
        draw();
      } finally { busy = false; }
    }
    setInterval(() => { if (!document.hidden && !module.hidden && !module.querySelector('button:active')) void refresh(); }, 3000);
    return { refresh: () => refresh(true) };
  }
  window.SpiderTrainPanel = { setup };
})();
