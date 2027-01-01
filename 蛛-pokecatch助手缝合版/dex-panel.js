// 「闪光图鉴」页：还缺哪些异色、哪些手里就能进化补上、哪些要再抓以及去哪抓。数据由 shiny-dex.js 在游戏页面里算好
(() => {
  'use strict';
  const { REGIONS, TIERS, TIER_RANK } = window.SpiderWish, WISH = window.SpiderWish.KEYS, STEP = 30;
  const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; };
  const button = (text, className, click) => { const node = make('button', className, text); node.type = 'button'; node.onclick = click; return node; };
  const percent = share => share >= .1 ? Math.round(share * 100) + '%' : (share * 100).toFixed(1).replace(/\.0$/, '') + '%';
  // [名字, 说明, 选谁]
  const VIEWS = {
    lack: ['还缺的', '图鉴里没点亮的都在这里', row => row.kind === 'dex' && row.state !== 'done'],
    evolve: ['进化就能补', '手里有前一阶的异色，进化就点亮', row => row.kind === 'dex' && row.evolve],
    get: ['要再抓', '手里没有能进化的，要再拿一只', row => row.kind === 'dex' && row.state === 'get'],
    never: ['整个家族都没有', '这个家族从没点亮过', row => row.kind === 'dex' && row.never && row.state !== 'done'],
    legend: ['神兽和任务', '不算进图鉴数量，单独列出', row => row.kind !== 'dex' && row.state !== 'done'],
    done: ['已经齐了', '整个家族都点亮了', row => row.state === 'done'],
  };
  const WAYS = { wild: ['路闪', '野外遇得到'], egg: ['孵蛋', '手里有这个家族的，能当亲代'], raid: ['今天的团闪', '今天的每日团闪就是它'], tower: ['对战塔的蛋', '本周对战塔的奖励蛋会孵出它'] };
  const has = (row, way) => row.from.some(item => item.kind === way && (way !== 'egg' || item.parent) && (way !== 'raid' || !item.done) && (way !== 'wild' || item.open));

  function setup(send) {
    const byId = id => document.getElementById(id), list = byId('dex-list'), status = byId('dex-status'), bulk = byId('dex-wish');
    let data = null, view = 'lack', region = '', way = '', order = 'rare', query = '', shown = STEP, stamp = '', busy = false;
    const wishes = { road: [], egg: [] };
    const wished = (kind, row) => wishes[kind].some(wish => wish.t === 'fam' && wish.fam === row.fam || wish.t === 'mon' && row.rest.includes(wish.id));
    const toWish = row => { const mon = row.mons.find(item => row.rest.includes(item.id)) || row.mons[0]; return { t: 'fam', id: row.mons[0].id, fam: row.fam, name: row.mons[0].name || mon.name }; };
    async function addWish(kind, rows) {
      const key = WISH[kind], old = window.SpiderWish.clean((await chrome.storage.local.get(key))[key], kind), next = window.SpiderWish.clean([...old, ...rows.map(row => row.t ? row : toWish(row))], kind);
      await chrome.storage.local.set({ [key]: next });
      wishes[kind] = next;
      return next.length - old.length;
    }
    // 一条都没加进去，多半是满了：说一声，不然像没反应
    async function wishOne(kind, row) {
      const added = await addWish(kind, [row]);
      status.textContent = added > 0 || wished(kind, row) ? '' : (kind === 'egg' ? '孵蛋' : '路闪') + '愿望单满了（' + wishes[kind].length + ' 条），先删掉几条再加';
      draw(true);
    }

    const names = ids => ids.map(item => item.name).join('、');
    // 一只能连着进化几次的，写成一条
    function evolveLines(row) {
      const groups = new Map();
      for (const mon of row.mons) if (mon.by) (groups.get(mon.by.uid) || groups.set(mon.by.uid, []).get(mon.by.uid)).push(mon);
      return [...groups.values()].map(mons => {
        mons.sort((a, b) => a.by.via - b.by.via);
        const first = mons[0].by, from = row.mons.find(mon => mon.id === first.from), line = make('div', 'dex-line');
        line.append(make('b', 'dex-tag is-evolve', '进化'), make('span', '', `手里的异色${from?.name || ''}（${first.level} 级）${mons.map(mon => mon.by.step.text + ' → ' + mon.name).join('；再')}`));
        line.append(button('看这只', 'ghost', async () => { const reply = await send('mega-dex-show', { uid: first.uid }); if (!reply?.ok) status.textContent = reply?.text || reply?.error || '游戏页没有回应'; }));
        return line;
      });
    }
    function getLines(row) {
      if (!row.rest.length) return [];
      const lines = [], line = (tag, text, tone, ...more) => { const node = make('div', 'dex-line'); node.append(make('b', 'dex-tag' + (tone ? ' is-' + tone : ''), tag), make('span', '', text), ...more); lines.push(node); };
      const lack = row.mons.filter(mon => row.rest.includes(mon.id));
      if (row.kind === 'dex') line('要再拿', `${names(lack)}：${row.again > 1 ? `分支进化，一只只能走一条，要 ${row.again} 只` : lack.length > 1 ? '拿到一只低阶的，往上进化就都有了' : '1 只'}`);
      for (const from of row.from) {
        if (from.kind === 'raid') line('团闪', `今天${REGIONS[from.reg] || ''}的每日团闪就是${row.mons.find(mon => mon.id === from.id)?.name || '它'}` + (from.done ? '，今天已经打过了' : ''), 'hot');
        if (from.kind === 'tower') line('对战塔', `第 ${from.floor} 层的奖励蛋会孵出${row.mons.find(mon => mon.id === from.id)?.name || '它'}` + (from.state === 'waiting' ? '，蛋已经拿到了' : ''), 'hot');
        if (from.kind === 'wild') {
          const spots = from.spots.map(spot => `${REGIONS[spot.reg] || ''}${spot.route}${spot.id !== lack[0]?.id || lack.length > 1 ? '的' + (row.mons.find(mon => mon.id === spot.id)?.name || '') : ''}（占 ${percent(spot.share)}${spot.when ? '，' + spot.when : ''}${spot.open ? '' : '，还没走到'}）`);
          const add = button(wished('road', row) ? '已在愿望单' : '加进路闪愿望单', 'ghost', async () => { add.disabled = true; await wishOne('road', row); });
          add.disabled = wished('road', row);
          line('路闪', spots.join('、'), from.open ? 'wild' : '', add);
        }
        if (from.kind === 'egg' && from.parent) {
          const add = button(wished('egg', row) ? '已在愿望单' : '加进孵蛋愿望单', 'ghost', async () => { add.disabled = true; await wishOne('egg', row); });
          add.disabled = wished('egg', row);
          line('孵蛋', '手里有这个家族的精灵，能当亲代', '', add);
        } else if (from.kind === 'egg') line('孵蛋', '要先有这个家族的一只当亲代');
        if (from.kind === 'zone') line('扫荡', '「一键扫荡」打开捕捉异色，过了精英前五阶再打闪光挑战', '', button('去扫荡', 'ghost', () => window.SpiderShell.openPage('sweep')));
        if (from.kind === 'roam') line('游走', '在野外游走，遇到时才能打');
        if (from.kind === 'quest') line('任务', `先做完它的任务，之后在${from.routes.join('、')}能遇到`);
        if (from.kind === 'event') line('活动', '只在游戏活动或任务里出现');
        if (from.kind === 'trade' && row.from.length === 1) line('交换', '野外和蛋里都没有，只能和别人交换');
      }
      if (row.full) line('放满了', '这个家族的异色已经放到上限，再抓会变成经验，先换走或进化一只', 'warn');
      return lines;
    }
    function family(row) {
      const node = make('div', 'dex-row'), head = make('div', 'dex-mons');
      head.append(...row.mons.map(mon => {
        const cell = make('span', 'dex-mon' + (mon.lit ? ' is-lit' : mon.by ? ' is-soon' : ''));
        cell.title = mon.name + (mon.lit ? '：已点亮' : mon.by ? '：进化就能补' : '：没有') + (mon.held ? `，手里 ${mon.held} 只` : '');
        window.SpiderSprite?.(cell, mon.id, true);
        cell.append(make('small', '', mon.name), make('i', '', mon.held ? '手里 ' + mon.held : mon.lit ? '有图鉴' : mon.by ? '可进化' : '缺'));
        return cell;
      }));
      node.append(head, ...evolveLines(row), ...getLines(row));
      return node;
    }
    const rank = row => Math.min(...row.mons.filter(mon => !mon.lit).map(mon => TIER_RANK[mon.tier] ?? 3), 9);
    function picked() {
      const text = query.trim().toLowerCase(), number = Number(text);
      // 搜名字时不管现在选的是哪一类
      const rows = data.families.filter(row => text ? row.mons.some(mon => number ? mon.id === number : mon.name.toLowerCase().includes(text)) : VIEWS[view][2](row))
        .filter(row => (!region || row.mons.some(mon => mon.reg === region && (view === 'done' || text || !mon.lit))) && (!way || has(row, way)));
      const ways = row => Number(has(row, 'raid')) * 4 + Number(has(row, 'tower')) * 3 + Number(row.evolve) * 2;
      return rows.sort((a, b) => (order === 'easy' ? ways(b) - ways(a) || share(b) - share(a) : order === 'rare' ? rank(a) - rank(b) : 0) || a.mons[0].id - b.mons[0].id);
    }
    const share = row => { const wild = row.from.find(item => item.kind === 'wild' && item.open); return wild ? wild.spots[0].share : 0; };
    let drawn = '';
    function draw(force) {
      if (!data) return;
      const key = JSON.stringify([stamp, view, region, way, order, query, shown, wishes]);
      if (!force && key === drawn) return;
      drawn = key;
      const got = data.regions.reduce((n, item) => n + item.got, 0), all = data.regions.reduce((n, item) => n + item.all, 0), dex = data.families.filter(row => row.kind === 'dex');
      byId('dex-got').textContent = `已点亮 ${got} / ${all}`;
      byId('dex-bar').value = all ? got / all : 0;
      byId('dex-sub').textContent = `${dex.filter(row => row.evolve).length} 个家族进化就能补，${dex.filter(row => row.state === 'get').length} 个要再抓，其中 ${dex.filter(row => row.never).length} 个整个家族都没有`;
      byId('dex-regions').replaceChildren(...data.regions.map(item => {
        const node = button('', 'dex-region', () => { region = region === item.key ? '' : item.key; shown = STEP; draw(); }), bar = make('progress');
        bar.value = item.all ? item.got / item.all : 0; bar.setAttribute('aria-hidden', 'true');
        node.setAttribute('aria-pressed', String(region === item.key));
        node.append(make('b', '', REGIONS[item.key] || item.name), make('span', '', `${item.got}/${item.all}`), bar, make('small', '', item.need ? `再收 ${item.need} 种 +${Math.round(item.per * 100)}%` : '加成已满'));
        node.title = item.need ? `再收 ${item.need} 种，${REGIONS[item.key]}异色的能力就再加 ${Math.round(item.per * 100)}%` : '';
        return node;
      }));
      byId('dex-view').replaceChildren(...Object.entries(VIEWS).map(([name, [label, title, test]]) => {
        const node = button(label + ' ' + data.families.filter(test).length, '', () => { view = name; query = byId('dex-search').value = ''; shown = STEP; draw(); });
        node.title = title; node.setAttribute('aria-pressed', String(!query && view === name));
        return node;
      }));
      const canWay = !['evolve', 'done'].includes(view) || !!query;
      byId('dex-way').hidden = !canWay;
      if (!canWay) way = '';
      byId('dex-way').replaceChildren(...Object.entries(WAYS).map(([name, [label, title]]) => {
        const node = button(label, 'chip', () => { way = way === name ? '' : name; shown = STEP; draw(); });
        node.title = title; node.setAttribute('aria-pressed', String(way === name));
        return node;
      }));
      const rows = picked(), wild = rows.filter(row => row.rest.length && !row.full && has(row, 'wild') && !wished('road', row)), room = 60 - wishes.road.length;
      // 看的是「缺的」这类时，加一条规则就够了，以后点亮的自动不算；挑过的才一个个家族加
      const need = { lack: 'dex', get: 'dex', never: 'fam' }[view], rule = need && !query && !way ? { t: 'rule', need, reg: region, tier: '', type: '' } : null;
      const already = rule && wishes.road.some(wish => window.SpiderWish.keyOf(wish) === window.SpiderWish.keyOf(rule)), what = (region ? REGIONS[region] : '') + (need === 'fam' ? '全新家族' : '没收集的');
      bulk.hidden = view === 'done' || !(rule ? rows.length : wild.length);
      bulk.disabled = room <= 0 || already;
      bulk.textContent = already ? `「${what}」已在路闪愿望单` : room <= 0 ? '路闪愿望单满了（60 条）' : rule ? `把「${what}」加进路闪愿望单` : `把这里能路闪的 ${Math.min(room, wild.length)} 个家族加进愿望单`;
      bulk.onclick = async () => {
        bulk.disabled = true;
        const n = await addWish('road', rule ? [rule] : wild.slice(0, room));
        status.textContent = rule ? '已加进路闪愿望单，以后点亮的会自动不算。到「路闪」页可以调先后。' : `已加进路闪愿望单 ${n} 个家族。到「路闪」页可以调先后。`;
        draw(true);
      };
      list.replaceChildren(...rows.slice(0, shown).map(family), ...rows.length > shown ? [button(`再显示 ${Math.min(STEP, rows.length - shown)} 个（还有 ${rows.length - shown} 个）`, 'dex-more', () => { shown += STEP; draw(); })] : [],
        ...rows.length ? [] : [make('p', 'quiet', query ? '没有找到，换个名字或编号试试。' : '这一类没有了。')]);
    }
    async function refresh() {
      if (busy) return;
      busy = true;
      try {
        const reply = await send('mega-dex-read');
        if (!reply?.data) { if (!data) status.textContent = reply?.error || '请打开并刷新 PokeCatch 游戏页。'; return; }
        const next = JSON.stringify(reply.data);
        if (next !== stamp) { if (!data) status.textContent = ''; stamp = next; data = reply.data; }
        draw();
      } finally { busy = false; }
    }
    byId('dex-search').oninput = event => { query = event.target.value; shown = STEP; draw(); };
    byId('dex-order').onchange = event => { order = event.target.value; shown = STEP; draw(); };
    const keys = Object.values(WISH);
    void chrome.storage.local.get(keys).then(saved => { for (const [kind, key] of Object.entries(WISH)) wishes[kind] = window.SpiderWish.clean(saved[key], kind); draw(); }).catch(() => {});
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      for (const [kind, key] of Object.entries(WISH)) if (changes[key]) wishes[kind] = window.SpiderWish.clean(changes[key].newValue, kind);
      if (keys.some(key => changes[key]) && !byId('dex-module').hidden) draw();
    });
    // 开着这一页时跟着游戏更新；鼠标正按着或在打字时先不重画
    setInterval(() => { if (!document.hidden && !byId('dex-module').hidden && !list.matches(':active')) void refresh(); }, 5000);
    return { refresh };
  }
  window.SpiderDexPanel = { setup };
})();
