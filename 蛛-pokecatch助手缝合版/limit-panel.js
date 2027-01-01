// 「战斗 → 限时首领」：传说超级团体战、阿尔宙斯
(() => {
  'use strict';
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
  const TYPES = { normal: '一般', fire: '火', water: '水', grass: '草', electric: '电', ice: '冰', fighting: '格斗', poison: '毒', ground: '地面', flying: '飞行', psychic: '超能力', bug: '虫', rock: '岩石', ghost: '幽灵', dragon: '龙', dark: '恶', steel: '钢', fairy: '妖精' };
  const STEPS = ['普通', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ', '异色'], ARC = ['第一面护盾', '捕获', '第二面护盾', '精英Ⅰ–Ⅴ', '抓异色'];

  function setup(send) {
    const $ = id => document.getElementById(id), module = $('limit-module');
    let view = null, drawn = {};
    const changed = (name, value) => { const key = JSON.stringify(value); if (drawn[name] === key) return false; drawn[name] = key; return true; };
    const text = (id, value) => { const el = $(id); if (el.textContent !== value) el.textContent = value; };
    // 开关就是「总览 → 战斗任务」里的那两项。列表没在跑时不替玩家开始，只在下面给一个按钮
    async function use(key, on) {
      const data = await send('mega-tasks');
      if (!data?.tasks) return;
      await send('mega-tasks', { op: 'set', config: { use: { ...Object.fromEntries(data.tasks.map(task => [task.key, task.use])), [key]: on } } });
      drawn = {}; await refresh();
    }
    for (const key of ['titan', 'arceus']) $('limit-' + key + '-on').onchange = event => void use(key, event.target.checked);
    $('limit-start').onclick = async () => { await send('mega-tasks', { op: 'set', config: { on: true } }); await refresh(); };

    const steps = (names, at, done) => { const el = make('div', 'limit-steps'); el.append(...names.map((name, i) => make('span', i < at || done ? 'is-ok' : i === at ? 'is-now' : '', name))); return el; };
    function drawTitan() {
      const s = view.titan, list = s?.list || [];
      $('limit-titan-on').checked = view.uses.titan;
      text('limit-titan-note', !s ? '正在读取' : view.notes.titan || (s.closed ? '周二开放' : s.why || ''));
      if (!changed('titan', [list, s?.running && s.id])) return;
      $('limit-titan-list').replaceChildren(...list.map((one, i) => {
        const card = make('div', 'limit-boss' + (one.off || one.locked ? ' is-off' : s.running && s.id === one.id ? ' is-on' : '')), head = make('button', 'limit-boss-head'), at = one.done || one.shiny ? 7 : one.tier === 7 ? 0 : one.tier === 6 ? 6 : one.tier || (one.caught ? one.best + 1 : 0);
        head.type = 'button'; head.setAttribute('aria-pressed', String(!one.off)); head.title = one.off ? '点一下加回来' : '点一下不打它';
        window.SpiderSprite?.(head, one.foe, false);
        head.append(make('i', '', one.off ? '−' : i + 1), make('b', '', one.name));
        head.onclick = () => void order(list.map(x => x.id === one.id ? { ...x, off: !x.off } : x));
        card.append(head, steps(STEPS, at, one.done), make('small', '', one.off ? '不打' : one.locked ? '🔒 留着垫球，抓到就没了。到「战斗 → 垫球」里点掉就解锁' : one.done ? '全打完了' : one.why || (one.tired ? '刚才打不过，先歇两小时，换别的打' : s.running && s.id === one.id ? '正在打' : one.tier === 7 ? '该抓普通的' : one.tier === 6 ? '该抓异色' : one.tier ? '该打精英 ' + STEPS[one.tier] : '')));
        if (i && !one.off && !one.done) { const up = make('button', 'ghost', '先打它'); up.type = 'button'; up.onclick = () => void order([one, ...list.filter(x => x !== one)]); card.append(up); }
        return card;
      }));
    }
    const order = list => send('mega-limit', { op: 'order', order: list.map(x => x.off ? -x.id : x.id) }).then(() => { drawn = {}; return refresh(); });
    function drawArceus() {
      const s = view.arceus, two = s?.second;
      $('limit-arceus-on').checked = view.uses.arceus;
      text('limit-arceus-note', view.notes.arceus || '正在读取');
      if (!changed('arceus', [s?.at, s?.pct, s?.best, two, s?.gem, s?.picks])) return;
      const bars = !s ? [] : s.at === 1 ? [{ name: '护盾', left: s.pct ?? 1 }] : two && !two.down ? Array.from({ length: Math.max(1, two.types.length) }, (_, i, all = Math.max(1, two.types.length)) => {
        const gone = i < all - two.left, now = i === all - two.left; return { name: two.types[i] ? TYPES[two.types[i]] || two.types[i] : '？', left: gone ? 0 : now ? Math.min(1, two.pct * all - (two.left - 1)) : 1, note: gone ? '已打破' : now ? '正在打' : '打破才知道' };
      }) : [];
      $('limit-arceus-bars').replaceChildren(...bars.map(bar => { const el = make('div', 'limit-bar'), track = make('span'), fill = make('i'); fill.style.width = Math.max(0, Math.min(100, bar.left * 100)) + '%'; track.append(fill); el.append(make('b', '', bar.name), make('small', '', bar.note || Math.ceil(bar.left * 100) + '%'), track); return el; }));
      const at = s?.at || 0; $('limit-arceus-steps').replaceChildren(steps(ARC, at === 6 ? 5 : at - 1, at === 6 || !!s?.done && s?.got && at > 3));
      const kinds = two?.types?.filter(Boolean) || [], choose = $('limit-gem');
      choose.hidden = kinds.length < 2; $('limit-gem-note').hidden = choose.hidden || kinds.includes(s.gem);
      $('limit-gem-pick').replaceChildren(...kinds.map(type => { const el = make('button', '', TYPES[type] || type); el.type = 'button'; el.setAttribute('aria-pressed', String(s.gem === type)); el.onclick = () => void send('mega-limit', { op: 'gem', gem: type }).then(() => { drawn = {}; return refresh(); }); return el; }));
    }
    function draw() {
      $('limit-error').hidden = !view?.error; text('limit-error', view?.error || '');
      if (view?.error || !view) return;
      $('limit-idle').hidden = view.on || !view.uses.titan && !view.uses.arceus;
      drawTitan(); drawArceus();
    }
    let asking = false;
    async function refresh() {
      if (asking) return;
      asking = true;
      try { const reply = await send('mega-limit'); view = reply?.uses ? reply : { error: reply?.error || '' }; draw(); } finally { asking = false; }
    }
    setInterval(() => { if (!document.hidden && !module.hidden && !module.querySelector('button:active')) void refresh(); }, 3000);
    void refresh();
    return { refresh };
  }
  window.SpiderLimitPanel = { setup };
})();
