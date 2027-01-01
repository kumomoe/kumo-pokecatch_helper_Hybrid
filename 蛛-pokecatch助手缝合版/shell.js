// 新界面外壳：把 17 个模块并成 9 组，同组用页内标签切换；换肤和小图标也在这里。
// 只负责摆放和切换，各模块的功能仍由原来的按钮和脚本完成。
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const site = /^https?:$/.test(location.protocol) ? '/assets/' : 'https://pokecatch-online.app/assets/';
  const body = document.body, params = new URLSearchParams(location.search);
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
  const svg = path => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${path}</svg>`;

  /* ---------- 小图：裁掉像素图四周的透明边 ---------- */
  const trimmed = new Map();
  function trim(url) {
    if (!trimmed.has(url)) trimmed.set(url, new Promise(resolve => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onerror = () => resolve(url);
      image.onload = () => {
        try {
          const c = document.createElement('canvas'), w = c.width = image.naturalWidth, h = c.height = image.naturalHeight;
          const x = c.getContext('2d', { willReadFrequently: true });
          x.drawImage(image, 0, 0);
          const d = x.getImageData(0, 0, w, h).data;
          let l = w, t = h, r = 0, b = 0;
          for (let i = 3, n = 0; i < d.length; i += 4, n++) if (d[i] > 20) {
            const px = n % w, py = (n / w) | 0;
            if (px < l) l = px; if (px > r) r = px; if (py < t) t = py; if (py > b) b = py;
          }
          if (r < l) return resolve(url);
          const o = document.createElement('canvas');
          o.width = r - l + 1; o.height = b - t + 1;
          o.getContext('2d').drawImage(c, l, t, o.width, o.height, 0, 0, o.width, o.height);
          resolve(o.toDataURL());
        } catch { resolve(url); }
      };
      image.src = url;
    }));
    return trimmed.get(url);
  }
  function picture(url, className) {
    const image = make('img', className);
    image.alt = ''; image.draggable = false;
    void trim(url).then(src => { image.src = src; });
    return image;
  }
  const spriteUrl = (id, shiny) => site + 'pokemon/' + (shiny ? 'shiny/' : '') + id + '.png';
  // 异色的立绘右上角贴一颗四角星（样式在 shiny-star.css）
  const starred = pic => { const box = make('span', 'spider-shiny'); box.title = '异色'; box.append(pic); return box; };
  window.SpiderSprite = (el, id, shiny) => { const pic = picture(spriteUrl(id, shiny), 'mini'); el.prepend(shiny ? starred(pic) : pic); };
  window.SpiderItem = (el, name) => el.prepend(picture(site + 'items/' + name + '.png', 'mini'));
  // 页面里写死的小图：data-item 是道具，data-sprite 是精灵
  for (const pic of document.querySelectorAll('img[data-item]')) { pic.src = site + 'items/' + pic.dataset.item + '.png'; pic.onerror = () => { pic.hidden = true; }; }
  for (const el of document.querySelectorAll('[data-sprite]')) window.SpiderSprite(el, Number(el.dataset.sprite), false);

  /* ---------- 分组 ---------- */
  // 每一页：[编号, 名称, 所属模块, 模块里要点的按钮]。编号也用来记住隐藏设置
  const GROUPS = [
    ['home', '总览', 'ui/town-map', [['home', '总览', 'total-plan']]],
    ['farm', '刷取', 'ui/mega-symbol', [['mega', 'Mega 石', 'mega'], ['loop', '定点循环', 'loop', '[data-loop-tab=custom]'], ['quest', '任务道具', 'loop', '[data-loop-tab=quest]'], ['rotom', '洛托姆', 'loop', '[data-loop-tab=rotom]']]],
    ['mine', '地下', 'ui/explorer-kit', [['ten', '十次排班', 'mine'], ['slots', '空闲排班', 'mine'], ['manual', '手动排班', 'mine']]],
    ['battle', '战斗', 'ui/vs-recorder', [['elite', '配队模拟', 'elite', '.elite-mode-tab:not(.elite-mode-sweep)'], ['pad', '垫球', 'pad'], ['sweep', '一键扫荡', 'elite', '.elite-mode-sweep'], ['limit', '限时首领', 'limit'], ['story', '主线', 'story'], ['ban', '禁用技能', 'ban']]],
    ['shiny', '异色', 'ui/shiny-charm', [['egg', '蛋屋', 'house'], ['road', '路闪', 'egg'], ['dex', '闪光图鉴', 'dex'], ['special', '特殊预测', 'egg']]],
    ['raise', '培养', 'items/rare-candy', [['candy', '喂糖', 'candy'], ['train', '自动练级', 'train'], ['craft', '宝石', 'craft'], ['pokeblock', '方块口味', 'pokeblock']]],
    ['bag', '背包', 'ui/coin-case', [['sell', '卖道具', 'sell'], ['casino', '游戏城', 'casino']]],
    ['page', '页面', 'items/up-grade', [['filter', '页面优化', 'filter']]],
    ['coyote', '郊狼', 'local:icons/coyote-gold.png', [['coyote', '郊狼联动', 'coyote']]],
    ['help', '指南', 'items/adventure-guide', [['help', '使用指南', 'help']]],
    ['update', '更新', svg('<path d="M20 11a8 8 0 0 0-14.3-4.3L3 9.5"/><path d="M3 4.5v5h5"/><path d="M4 13a8 8 0 0 0 14.3 4.3l2.7-2.8"/><path d="M21 19.5v-5h-5"/>'), [['update', '插件更新', 'update']]],
    ['settings', '设置', svg('<circle cx="12" cy="12" r="3.2"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-2.88 1.2V21a2 2 0 0 1-4 0v-.09a1.7 1.7 0 0 0-2.9-1.2l-.05.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 3.1 14H3a2 2 0 0 1 0-4h.09a1.7 1.7 0 0 0 1.2-2.9l-.06-.05a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 10 3.1V3a2 2 0 0 1 4 0v.09a1.7 1.7 0 0 0 2.9 1.2l.05-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 20.9 10H21a2 2 0 0 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z"/>'), [['settings', '设置', 'settings']]],
  ].map(([key, name, icon, pages]) => ({ key, name, icon, pages: pages.map(([id, label, module, press]) => ({ id, label, module, press })) }));
  // 总览里每一页自己的图标；没写的用所在分组的图标
  const PAGE_ICONS = { train: 'items/exp-candy-xl', slots: 'items/friend-ball', manual: 'ui/box-link', loop: 'ui/tallgrass-icon', quest: 'items/adamant-orb', rotom: 'items/rotom-fan', sweep: 'ui/medal-gold', story: 'ui/medal-silver', ban: 'ui/calcium', egg: 'items/mystery-egg', dex: 'ui/pokedex', special: 'items/silph-scope', craft: 'items/gem-dragon', pokeblock: 'items/mystery-candy', sell: 'ui/pokemart' };
  const FIXED = new Set(['home', 'help', 'update', 'settings']);
  const pageOf = new Map(GROUPS.flatMap(group => group.pages.map(page => [page.id, { group, page }])));
  const HIDDEN_KEY = 'spiderDockHiddenV2', ORDER_KEY = 'spiderDockOrderV2', LAST_KEY = 'spiderDockLastV2', SKIN_KEY = 'spiderSkinV1';
  let hidden = new Set(), last = {}, current = 'home', openedAt = 0;
  const store = data => { try { void chrome.storage.local.set(data).catch(() => {}); } catch {} };

  const workspace = document.querySelector('.module-workspace');
  const dock = make('nav', 'dock'), main = make('div', 'dock-main'), end = make('div', 'dock-end'), tabs = make('div', 'page-tabs');
  dock.setAttribute('aria-label', '功能分组');
  tabs.setAttribute('role', 'tablist');
  dock.append(main, end);
  workspace.prepend(dock);
  document.querySelector('.panel-bar').append(tabs);
  const title = $('panel-name');

  for (const group of GROUPS) {
    const button = make('button', 'dock-item');
    const icon = make('span', 'dock-icon');
    if (group.icon.startsWith('<svg')) icon.innerHTML = group.icon;
    else icon.append(group.icon.startsWith('local:') ? picture(group.icon.slice(6)) : picture(site + group.icon + '.png'));
    button.type = 'button'; button.dataset.group = group.key;
    button.setAttribute('aria-label', group.name);
    button.append(icon, make('span', 'dock-name', group.name));
    button.onclick = () => { if (button.dataset.dragged) return; openGroup(group.key); };
    group.button = button;
    (['help', 'update', 'settings'].includes(group.key) ? end : main).append(button);
  }

  const visiblePages = group => group.pages.filter(page => !hidden.has(page.id));
  function openGroup(key) {
    const group = GROUPS.find(item => item.key === key), pages = visiblePages(group);
    if (pages.length) openPage((pages.find(page => page.id === last[key]) || pages[0]).id);
  }
  function openPage(id) {
    const found = pageOf.get(id);
    if (!found) return;
    const { group, page } = found, toggle = $('toggle-' + page.module);
    current = id; last[group.key] = id; openedAt = Date.now();
    body.dataset.page = id; body.dataset.group = group.key;
    if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
    if (page.press) {
      const section = $(page.module + '-module');
      const pressed = section.querySelector(page.press + '[aria-pressed=true]');
      if (!pressed) (section.querySelector(page.press + '[data-last]') || section.querySelector(page.press))?.click();
    }
    // 异色三页各是一个折叠块，切到哪页就展开哪块
    if (group.key === 'mine') tellMine();
    const fold = { road: 'road-predict-details', special: 'spiky-predict-details' }[id];
    if (fold) $(fold).open = true;
    store({ [LAST_KEY]: { ...last, page: id } });
    draw();
  }
  // 地下通道在单独的子页面里，排班标签在这里点、在那边切
  function tellMine() {
    const frame = $('mine-frame');
    if (['ten', 'slots', 'manual'].includes(current)) frame?.contentWindow?.postMessage({ type: 'spider-mine-tab', tab: current }, '*');
  }
  function draw() {
    const { group } = pageOf.get(current);
    for (const item of GROUPS) {
      item.button.hidden = !visiblePages(item).length;
      item.button.setAttribute('aria-current', String(item === group));
    }
    title.textContent = group.name;
    const pages = visiblePages(group);
    tabs.replaceChildren(...(pages.length > 1 ? pages : []).map(page => {
      const tab = make('button', 'page-tab', page.label);
      tab.type = 'button'; tab.setAttribute('role', 'tab');
      tab.setAttribute('aria-selected', String(page.id === current));
      tab.onclick = () => openPage(page.id);
      return tab;
    }));
    tabs.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  // 其他脚本（恢复上次打开的模块、扫荡接续）直接打开某个模块时，外壳跟着切过去
  let restored = false;
  const follow = () => {
    // 上次停在哪一页还没读到时先不跟，免得被模块的第一页盖掉
    if (!restored) return;
    const open = document.querySelector('.module-rail .module-shortcut[aria-expanded=true]');
    if (!open) { if (body.dataset.page) openPage('home'); return; }
    const module = open.id.replace('toggle-', '');
    if (pageOf.get(current)?.page.module === module) return;
    const candidates = [...pageOf.values()].filter(item => item.page.module === module);
    const hit = candidates.find(({ page }) => page.press && $(module + '-module').querySelector(page.press + '[aria-pressed=true]')) || candidates[0];
    if (hit) openPage(hit.page.id);
  };
  new MutationObserver(follow).observe(document.querySelector('.module-rail'), { subtree: true, attributes: true, attributeFilter: ['aria-expanded'] });
  // 模拟模块会晚一点恢复上次的模式。刚切页时以玩家点的页为准，之后（例如接续扫荡）跟着模块走
  new MutationObserver(() => {
    if (current !== 'elite' && current !== 'sweep') return;
    const sweeping = document.querySelector('.elite-mode-sweep').getAttribute('aria-pressed') === 'true';
    if (sweeping === (current === 'sweep')) return;
    const running = $('elite-autogo-btn').classList.contains('is-running');
    openPage(!running && Date.now() - openedAt < 3000 ? current : sweeping ? 'sweep' : 'elite');
  }).observe(document.querySelector('.elite-mode-tabs'), { subtree: true, attributes: true, attributeFilter: ['aria-pressed'] });
  // 记住配队模拟里上次用的是哪一种，切回来时还是它
  for (const tab of document.querySelectorAll('.elite-mode-tab')) tab.addEventListener('click', () => {
    if (!tab.classList.contains('elite-mode-sweep')) for (const other of document.querySelectorAll('.elite-mode-tab')) other.toggleAttribute('data-last', other === tab);
  });

  /* ---------- 总览：哪些任务在跑 ---------- */
  // 刷石和三种循环按任务的实际执行状态显示；停止按钮还会用于取消排队，不能当作运行标记。
  const task = key => window.SpiderTaskPanel?.task(key);
  const loop = (key, stop) => [key, () => !!task(key)?.running, () => task(key).note, stop];
  const TASKS = [
    ['mega', () => !!window.SpiderMegaRunning?.(), () => text('task'), 'stop'], loop('loop', 'loop-custom-stop'), loop('quest', 'loop-quest-stop'), loop('rotom', 'loop-rotom-stop'),
    ['pad', () => $('pp-go').className === 'danger', () => text('pp-say'), 'pp-go'],
    ['sweep', () => $('pp-go').className !== 'danger' && $('elite-autogo-btn').classList.contains('is-running') || /停止/.test(text('elite-autogo-btn')), () => text('elite-status'), 'elite-autogo-btn'],
    ['road', () => !!$('road-auto-on')?.checked, () => text('road-status'), 'road-auto-on'], ['egg', () => !!$('egg-keep-on')?.checked, () => text('egg-keep-note'), 'egg-keep-on'],
    ['candy', () => shown('candy-stop'), () => text('candy-status'), 'candy-stop'], ['craft', () => shown('craft-stop'), () => text('craft-status'), 'craft-stop'], ['sell', () => shown('sell-stop'), () => text('sell-status'), 'sell-stop'], ['casino', () => shown('casino-auto-stop'), () => text('casino-auto-status'), 'casino-auto-stop'],
  ];
  const shown = id => { const el = $(id); return !!el && !el.hidden; };
  const text = id => $(id)?.textContent.trim() || '';
  const tiles = $('home-tiles');
  function drawTiles() {
    tiles?.replaceChildren(...GROUPS.filter(group => !FIXED.has(group.key)).flatMap(group => visiblePages(group).map(page => {
      const tile = make('button', 'tile'), icon = make('span', 'dock-icon');
      tile.type = 'button';
      if (PAGE_ICONS[page.id]) icon.append(picture(site + PAGE_ICONS[page.id] + '.png'));
      tile.append(PAGE_ICONS[page.id] ? icon : group.button.querySelector('.dock-icon').cloneNode(true), make('span', '', page.label));
      tile.onclick = () => openPage(page.id);
      return tile;
    })));
  }
  const board = $('home-tasks');
  let boardKey = '';
  function drawBoard() {
    const running = TASKS.filter(([, on]) => on()).map(([id, , say, stop]) => [id, say(), stop]), bosses = window.SpiderTaskPanel?.bosses() || [];
    const key = JSON.stringify([running, bosses]);
    for (const group of GROUPS) group.button.classList.toggle('is-busy', running.some(([id]) => group.pages.some(page => page.id === id)));
    if (key === boardKey || !board) return;
    boardKey = key;
    // 一键日常和两种首领没有自己的页面，名字和停止由任务面板给
    board.replaceChildren(...running.length + bosses.length ? [...running, ...bosses.map(({ key, name, note }) => ['elite', note, null, key, name])].map(([id, say, stop, boss, name]) => {
      const { group, page } = pageOf.get(id), row = make('div', 'row task-row'), info = make('button', 'task-open'), end = make('button', 'danger', '停止');
      info.type = end.type = 'button';
      info.append(make('b', '', name || page.label), make('span', '', say || '进行中'));
      info.onclick = () => openPage(id);
      end.onclick = () => boss ? window.SpiderTaskPanel.end(boss) : $(stop).click();
      row.append(group.button.querySelector('.dock-icon').cloneNode(true), info, end);
      return row;
    }) : [make('p', 'quiet', '现在没有任务在运行。')]);
  }
  setInterval(drawBoard, 1000);

  /* ---------- 外观 ---------- */
  const SKINS = [['game', '游戏同款', '#1c2030'], ['frost', '磨砂玻璃', '#6d7794'], ['clear', '全透明', 'transparent'], ['dark', '石墨黑', '#121418'], ['light', '纸白', '#f6f7f9']];
  const NAVS = [['side', '左侧栏'], ['top', '顶部栏']];
  let skin = { skin: 'clear', nav: 'side', veil: 60, lens: true };
  function applySkin(save) {
    body.dataset.skin = skin.skin; body.dataset.nav = skin.nav;
    for (const button of document.querySelectorAll('[data-pick-skin]')) button.setAttribute('aria-pressed', String(button.dataset.pickSkin === skin.skin));
    for (const button of document.querySelectorAll('[data-pick-nav]')) button.setAttribute('aria-pressed', String(button.dataset.pickNav === skin.nav));
    const veil = $('skin-veil'), row = $('skin-veil-row');
    if (veil) { veil.value = skin.veil; $('skin-veil-value').textContent = skin.veil + '%'; row.hidden = !['clear', 'frost'].includes(skin.skin); }
    if ($('skin-lens')) { $('skin-lens').checked = skin.lens; $('skin-lens').disabled = !['clear', 'frost'].includes(skin.skin); }
    if (parent !== window) parent.postMessage({ type: 'mega-frame-skin', skin }, '*');
    const mine = $('mine-frame');
    mine?.contentWindow?.postMessage({ type: 'spider-skin', skin: skin.skin }, '*');
    if (save) store({ [SKIN_KEY]: skin });
  }
  const pick = $('skin-picker'), navPick = $('nav-picker');
  pick?.append(...SKINS.map(([id, name, color]) => {
    const button = make('button', 'skin-option', name), dot = make('i');
    button.type = 'button'; button.dataset.pickSkin = id; dot.style.background = color;
    button.prepend(dot);
    button.onclick = () => { skin.skin = id; applySkin(true); };
    return button;
  }));
  navPick?.append(...NAVS.map(([id, name]) => {
    const button = make('button', '', name);
    button.type = 'button'; button.dataset.pickNav = id;
    button.onclick = () => { skin.nav = id; applySkin(true); };
    return button;
  }));
  $('skin-veil')?.addEventListener('input', event => { skin.veil = Number(event.target.value); applySkin(true); });
  $('skin-lens')?.addEventListener('change', event => { skin.lens = event.target.checked; applySkin(true); });
  $('mine-frame')?.addEventListener('load', () => { applySkin(false); tellMine(); });
  // 子页面刚载入时还收不到消息，等它说准备好了再发一次外观和标签，不然刷新后会停在默认颜色
  window.addEventListener('message', event => {
    if (event.data?.type !== 'pcc-host:ready' || event.source !== $('mine-frame')?.contentWindow) return;
    applySkin(false); tellMine();
  });

  /* ---------- 显示哪些功能、分组顺序 ---------- */
  const pagesBox = $('dock-pages');
  function drawPages() {
    pagesBox?.replaceChildren(...GROUPS.filter(group => !FIXED.has(group.key)).map(group => {
      const row = make('div', 'pick-row');
      row.append(make('b', '', group.name));
      for (const page of group.pages) {
        const chip = make('button', 'chip', page.label);
        chip.type = 'button'; chip.setAttribute('aria-pressed', String(!hidden.has(page.id)));
        chip.onclick = () => { if (!hidden.delete(page.id)) hidden.add(page.id); store({ [HIDDEN_KEY]: [...hidden] }); drawPages(); drawTiles(); draw(); };
        row.append(chip);
      }
      return row;
    }));
  }
  function applyOrder(order) {
    for (const key of order) { const group = GROUPS.find(item => item.key === key); if (group && !FIXED.has(key)) main.append(group.button); }
  }
  const orderNow = () => [...main.children].map(item => item.dataset.group).filter(key => !FIXED.has(key));
  // 按住图标拖动可以换位置；「总览」固定在第一个。手指要先按住一会儿，不然左右滑动导航会变成拖图标
  let drag = null, hold;
  main.addEventListener('pointerdown', event => {
    const button = event.target.closest('.dock-item');
    if (!button || FIXED.has(button.dataset.group) || event.button) return;
    drag = { button, x: event.clientX, y: event.clientY, id: event.pointerId, on: false, wait: event.pointerType === 'touch' };
    clearTimeout(hold);
    if (drag.wait) hold = setTimeout(() => { if (drag) { drag.wait = false; button.classList.add('dragging'); } }, 380);
  });
  main.addEventListener('touchmove', event => { if (drag && !drag.wait) event.preventDefault(); }, { passive: false });
  main.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    if (!drag.on) {
      if (Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 8) return;
      if (drag.wait) { drag = null; clearTimeout(hold); return; }
      drag.on = true; drag.button.dataset.dragged = '1'; drag.button.classList.add('dragging'); main.setPointerCapture(drag.id);
    }
    const over = [...main.children].find(item => {
      const box = item.getBoundingClientRect();
      return item !== drag.button && !item.hidden && !FIXED.has(item.dataset.group) && event.clientX > box.left && event.clientX < box.right && event.clientY > box.top && event.clientY < box.bottom;
    });
    if (over) over[drag.button.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING ? 'after' : 'before'](drag.button);
  });
  const drop = event => {
    if (!drag || event.pointerId !== drag.id) return;
    const { button, on } = drag;
    drag = null;
    clearTimeout(hold);
    button.classList.remove('dragging');
    if (!on) return;
    setTimeout(() => { delete button.dataset.dragged; }, 0);
    store({ [ORDER_KEY]: orderNow() });
  };
  main.addEventListener('pointerup', drop); main.addEventListener('pointercancel', drop);
  $('dock-reset')?.addEventListener('click', () => {
    hidden = new Set(); applyOrder(GROUPS.map(group => group.key));
    store({ [HIDDEN_KEY]: [], [ORDER_KEY]: orderNow() }); drawPages(); drawTiles(); draw();
  });

  const version = (() => { try { return chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version; } catch { return ''; } })();
  // 最下面那行：版本，和现在有多少人在用。超过 10 分钟没问到就不写人数
  let online = null;
  $('foot-version').textContent = '蛛重构版' + version;
  const drawFoot = () => {
    const live = online?.at > Date.now() - 600000 && online.all > 0;
    $('foot-online').hidden = !live;
    if (live) $('foot-online').textContent = '在线 ' + online.all + ' 人 · 本版本 ' + online.ver + ' 人';
  };
  drawFoot(); setInterval(drawFoot, 60000);
  void chrome.storage.local.get('spiderOnlineNow').then(saved => { online = saved.spiderOnlineNow; drawFoot(); }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.spiderOnlineNow) { online = changes.spiderOnlineNow.newValue; drawFoot(); } });

  body.classList.add('ui');
  for (const name of ['skin', 'nav']) if (params.get(name)) skin[name] = params.get(name);
  if (params.get('veil')) skin.veil = Number(params.get('veil'));
  applySkin(false); drawPages(); draw(); drawBoard();
  // 图标要等分组按钮里的小图载入后再复制
  setTimeout(drawTiles, 400);
  window.SpiderShell = { openPage, picture, spriteUrl, icon: path => picture(site + path + '.png', 'mini') };
  // 旧版侧栏里隐藏过的模块，第一次用新界面时沿用
  const OLD = { 'spiderRailHiddenV1': value => Array.isArray(value) ? value.flatMap(key => [...pageOf.values()].filter(item => item.page.module === key).map(item => item.page.id)) : [] };
  void (async () => {
    let data = {};
    try { data = await chrome.storage.local.get([HIDDEN_KEY, ORDER_KEY, LAST_KEY, SKIN_KEY, ...Object.keys(OLD)]); } catch {}
    hidden = new Set(Array.isArray(data[HIDDEN_KEY]) ? data[HIDDEN_KEY] : OLD.spiderRailHiddenV1(data.spiderRailHiddenV1));
    if (Array.isArray(data[ORDER_KEY])) applyOrder(data[ORDER_KEY]);
    const { page, ...rest } = data[LAST_KEY] || {};
    last = { ...rest, ...last };
    if (data[SKIN_KEY] && !params.get('skin')) skin = { ...skin, ...data[SKIN_KEY] };
    applySkin(false); drawPages(); setTimeout(drawTiles, 400);
    restored = true;
    const open = document.querySelector('.module-rail .module-shortcut[aria-expanded=true]')?.id.replace('toggle-', '');
    const back = pageOf.has(page) && !hidden.has(page) ? page : '';
    if (current === 'home' && (!open || back && pageOf.get(back).page.module === open)) openPage(back || 'home');
    else { follow(); draw(); }
  })();
})();
