// 总览页：每小时收益、今日待办、树果保持
(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }
  const short = n => n >= 1e8 ? +(n / 1e8).toFixed(1) + '亿' : n >= 1e4 ? +(n / 1e4).toFixed(n >= 1e6 ? 0 : 1) + '万' : String(Math.round(n));
  function countdown(ms) {
    const minutes = Math.max(1, Math.round(ms / 60000)), hours = Math.floor(minutes / 60);
    return hours >= 48 ? Math.floor(hours / 24) + ' 天' : hours ? hours + ' 小时' + (minutes % 60 ? ' ' + minutes % 60 + ' 分' : '') : minutes + ' 分钟';
  }

  function setup(send) {
    const ask = (op, options) => send('mega-home-' + op, { options });

    /* ---------- 每小时收益 ---------- */
    const income = byId('home-income');
    const PARTS = [['money', '金钱', '₽'], ['xp', '经验', ''], ['rare', '神奇糖果', ''], ['candy', '经验糖果', ''], ['caught', '捕捉', '']];
    async function drawIncome() {
      const data = await ask('income-now');
      if (!data?.today) { income.replaceChildren(el('span', 'quiet', data?.error || '每小时收益：等待游戏载入')); return; }
      const { today, hour, minutes } = data;
      income.replaceChildren(...PARTS.map(([part, name, unit]) => {
        const cell = el('span', 'income-cell');
        cell.append(el('small', '', name), el('b', '', hour[part] == null ? '统计中' : unit + short(hour[part]) + '/时'), el('small', '', '今日 ' + unit + short(today[part])));
        return cell;
      }));
      income.title = minutes >= 3 ? `按最近 ${Math.round(minutes)} 分钟算。卖道具的钱、买来的糖果不算` : '打开游戏 3 分钟后开始显示';
    }

    /* ---------- 今日待办 ---------- */
    const todo = byId('home-todo'), done = byId('home-todo-done');
    async function drawTodo() {
      const data = await ask('todo');
      if (!data?.rows) { todo.replaceChildren(el('p', 'quiet', data?.error || '打开游戏后显示。')); done.textContent = ''; return; }
      const open = data.rows.filter(row => row.state !== 'done'), finished = data.rows.filter(row => row.state === 'done');
      const order = { do: 0, wait: 1 };
      open.sort((a, b) => order[a.state] - order[b.state]);
      todo.replaceChildren(...open.length ? open.map(row => {
        const line = el('div', 'row todo-row'), go = el('button', '', '去');
        go.type = 'button';
        go.setAttribute('aria-label', '打开' + row.name);
        go.onclick = () => void ask('go', { id: row.id });
        const icon = window.SpiderShell?.icon(row.icon);
        if (icon) line.append(icon);
        line.append(el('b', '', row.name), el('span', 'todo-text' + (row.state === 'wait' ? ' quiet' : ''), row.text));
        if (row.until) line.append(el('span', 'quiet', '还有 ' + countdown(row.until - data.now)));
        line.append(go);
        return line;
      }) : [el('p', 'quiet', '今天的都做完了。')]);
      done.textContent = finished.length ? '已完成：' + finished.map(row => row.name).join('、') : '';
    }

    /* ---------- 树果保持 ---------- */
    const keep = byId('berry-keep-stock'), hours = byId('berry-keep-hours'), chips = byId('berry-keep-list'), note = byId('berry-keep-note');
    let berry = null, saving = false;
    // 只写效果，不写树果名字。倍数取游戏现在的设定
    const EFFECT = { capture: '捕获率', dex: '未抓', shiny: '异色', roam: '游走', horde: '群战' }, TIER = { common: '常见', uncommon: '少见', rare: '稀有' };
    const WHAT = { capture: '抓到的机会', rare: '遇到这一档稀有度的机会', dex: '遇到没抓过的机会', xp: '得到的经验', money: '得到的金钱', shiny: '遇到异色的机会', roam: '游走神兽出现的机会', horde: '遇到群战的机会' };
    const effectOf = ({ family, mult, tier, only, name }) => only ? '只出' + (TIER[only] || only) : family === 'rare' ? (TIER[tier] || tier) + '×' + mult
      : family === 'xp' || family === 'money' ? (family === 'xp' ? '经验' : '钱') + '+' + Math.round((mult - 1) * 100) + '%' : EFFECT[family] ? EFFECT[family] + '×' + mult : name;
    function drawBerry() {
      const { set, list } = berry || {};
      const off = !list;
      keep.disabled = hours.disabled = off || saving;
      if (off) { chips.replaceChildren(); note.textContent = berry?.error || '打开游戏后可以设置。'; return; }
      if (document.activeElement !== keep) keep.value = set.keep;
      if (document.activeElement !== hours) hours.value = set.hours || 1;
      byId('berry-keep-when').textContent = set.hours > 1 ? '剩到 ' + (set.hours - 1) + ' 小时就补，一直在 ' + (set.hours - 1) + '～' + set.hours + ' 小时之间' : '快到时补一颗';
      chips.replaceChildren(...list.filter(item => item.have || set.keys.includes(item.key)).map(item => {
        const chip = el('button', '', effectOf(item)), on = set.keys.includes(item.key);
        chip.type = 'button';
        chip.disabled = saving;
        chip.setAttribute('aria-pressed', String(on));
        chip.append(el('small', '', '剩 ' + item.have));
        chip.title = (WHAT[item.family] || '') + '，背包里有 ' + item.have + ' 个';
        window.SpiderItem?.(chip, item.key);
        // 同一类的树果只能有一种在生效
        chip.onclick = () => void saveBerry({ keys: on ? set.keys.filter(key => key !== item.key) : [...set.keys.filter(key => list.find(other => other.key === key)?.family !== item.family), item.key] });
        return chip;
      }));
      if (!chips.childElementCount) chips.append(el('span', 'quiet', '背包里没有能吃的树果。'));
      const active = list.filter(item => set.keys.includes(item.key));
      note.textContent = set.on
        ? active.map(item => effectOf(item) + (item.left > 0 ? ' 还有 ' + countdown(item.left) : item.busy ? ' 等同类树果结束' : item.have <= set.keep ? ' 不够了，有了再吃' : ' 准备吃')).join('，')
        : set.note ? '已停止：' + set.note : '';
    }
    async function saveBerry(patch) {
      const { set } = berry, next = { on: set.on, keys: set.keys, keep: set.keep, hours: set.hours, ...patch };
      if (next.on && !next.keys.length) {
        next.on = false;
      }
      saving = true;
      drawBerry();
      const reply = await ask('berry-save', next);
      saving = false;
      if (reply?.list) berry = reply;
      drawBerry();
      if (!reply?.list) note.textContent = '没有保存：' + (reply?.error || '游戏页没有回应');
    }
    const whole = (input, low, high) => Math.max(low, Math.min(high, Math.floor(Number(input.value) || low)));
    keep.onchange = () => void saveBerry({ keep: whole(keep, 0, 9999) });
    hours.onchange = () => void saveBerry({ hours: whole(hours, 1, 8) });

    let turn = 0, busy = false;
    async function refresh(all) {
      if (busy) return;
      busy = true;
      try {
        if (!saving) { berry = await ask('berry-state'); if (!saving) drawBerry(); }
        // 待办和收益变得慢，隔几次看一眼就够
        if (all || turn++ % 4 === 0) { await drawIncome(); await drawTodo(); }
      } finally { busy = false; }
    }
    return { refresh };
  }

  window.SpiderHomePanel = { setup };
})();
