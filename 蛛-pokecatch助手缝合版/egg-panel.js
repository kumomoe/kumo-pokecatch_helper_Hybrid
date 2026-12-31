(() => {
  'use strict';

  const KEY = 'spiderEggPredictEnabled';
  const COLS_KEY = 'spiderEggPredictCols';

  const DOCK_KEY = 'spiderEggPredictDocked';
  const TOWER_KEY = 'spiderTowerEggArtEnabled';

  function setup(send) {
    const dock = document.getElementById('egg-predict-dock-toggle');
    const previews = [...document.querySelectorAll('.egg-option-preview')];
    const dockStatus = document.getElementById('egg-dock-status');
    let dockVisible = false;
    const details = document.getElementById('egg-predict-details');
    let lastHtml = null;
    let reading = false;
    let generation = 0;

    async function refreshDock() {
      if (reading || !dockVisible || !details.open || details.closest('section').hidden) return;
      reading = true;
      const current = generation;
      try {
        const result = await send('mega-egg-dock');
        if (!dockVisible || generation !== current) return;
        const html = result?.html || '';
        if (html && html === lastHtml) return;
        lastHtml = html;
        if (!html) {
          dockStatus.textContent = '等待游戏存档载入';
          dockStatus.hidden = false;
          return;
        }
        const body = new DOMParser().parseFromString(html, 'text/html').body;
        const allowed = new Set(['DIV', 'SPAN', 'B', 'STRONG', 'SMALL', 'BR']);
        function copy(source) {
          if (source.nodeType === Node.TEXT_NODE) return document.createTextNode(source.textContent);
          if (!allowed.has(source.tagName)) return document.createDocumentFragment();
          const node = document.createElement(source.tagName);
          node.className = source.className;
          if (source.title) node.title = source.title;
          node.append(...Array.from(source.childNodes, copy));
          return node;
        }
        dockStatus.hidden = true;
        previews.forEach((preview, index) => {
          const column = body.children[index];
          const shown = column?.classList.contains('segg-col') && colToggles[index].checked;
          const scrollTop = preview.scrollTop;
          const content = shown ? [...column.children].filter(node => !node.classList.contains('segg-pill')) : [];
          preview.replaceChildren(...content.map(copy));
          preview.hidden = !shown;
          if (shown) preview.scrollTop = scrollTop;
        });
      } finally {
        reading = false;
      }
    }

    dock.addEventListener('change', () => {
      void chrome.storage.local.set({[DOCK_KEY]:dock.checked});
    });
    details.addEventListener('toggle', () => { void refreshDock(); void refreshKeeper(); });

    const toggle = document.getElementById('egg-predict-toggle');
    const subWrap = document.getElementById('egg-predict-sub');
    const colToggles = [...document.querySelectorAll('[data-egg-col]')];
    /* ---------- 孵蛋托管 ---------- */
    const $ = id => document.getElementById(id), make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
    const keepOn = $('egg-keep-on'), keepNote = $('egg-keep-note'), chips = [...document.querySelectorAll('[data-egg-set]')], keepLeft = $('egg-keep-left'), speedLeft = $('egg-speed-left');
    let keeper = null, drawn = {}, marketAt = 0;
    const changed = (name, value) => { const key = JSON.stringify(value); if (drawn[name] === key) return false; drawn[name] = key; return true; };
    const change = async patch => { await send('mega-egg-action', {patch}); await refreshKeeper(); };
    // 弹窗开着时页面照常刷新，会把开关改回原样，所以先记下玩家点的是开还是关
    keepOn.onchange = async () => {
      const on = keepOn.checked;
      if (on && !await window.SpiderShinyConsent('孵蛋托管')) { keepOn.checked = false; return; }
      await change({on});
    };
    for (const input of chips) input.onchange = () => void change({[input.dataset.eggSet]:input.checked});
    keepLeft.onchange = () => void change({keep:Number(keepLeft.value)});
    speedLeft.onchange = () => void change({speedKeep:Number(speedLeft.value)});
    /* ---------- 收蛋带上差不多娃娃 ---------- */
    const nurseOn = $('egg-nurse-on'), nurseNote = $('egg-nurse-note');
    nurseOn.onchange = async () => { await send('mega-egg-nurse-action', {patch:{on:nurseOn.checked}}); await refreshKeeper(); };
    const wish = SpiderWish.create($('egg-wish'), {
      kind:'egg', catalog:async () => (await send('mega-egg-catalog'))?.list,
      empty:'还没有愿望。搜名字加入，或在下面的市场热门里点一只。',
      quick:[{text:'全部未收集', title:'所有还没有异色的，先孵稀有的。蛋里那只有了、进化后的还没有，也会孵', wish:{t:'rule', need:'dex'}}],
      note(item) {
        if (!keeper?.plan) return null;
        const next=keeper.plan.find(row=>row.wish && (row.wishKey ? row.wishKey===SpiderWish.keyOf(item) : row.wish===SpiderWish.label(item)));
        if(next) {
          const when=next.index?'预计第 '+(next.index+1)+' 颗':'下一颗就是';
          return {text:when+(next.move?.borrow?' · 临时借用'+next.move.name:''),good:true};
        }
        if (item.t==='rule') return null;
        const egg=keeper.state?.wishEggs?.[item.id];
        if (egg && item.t==='mon') return {text:'游戏下出的是'+egg.name+'的蛋，不能直接指定此形态'};
        const fam=egg?.fam??item.fam, unavailable=keeper.taken?.[fam];
        if (keeper.full.includes(fam)) return {text:'异色已集齐'};
        if (keeper.borrowable?.includes(fam)) return {text:'可临时借用异色亲代，等合适的蛋'};
        if (keeper.shinyParents.includes(fam)) return {text:'有异色亲代，等合适的蛋'};
        if (unavailable) return {text:'异色'+unavailable.name+unavailable.text};
        return {text:keeper.have.includes(fam)?'缺异色亲代，很少能闪':'仓库里没有能当亲代的'};
      }
    });
    const RESULT = {none:['不闪', ''], berry:['喂果才闪', 'is-berry'], yes:['会闪', 'is-sure']};
    // 喂加速果时可能几分钟就一颗，一小时内的写分钟
    const later = at => { const hours = (at - Date.now()) / 3600000; return hours < 1 / 30 ? '马上' : hours < 1 ? '约 ' + Math.round(hours * 60) + ' 分钟后' : hours < 48 ? '约 ' + Math.round(hours) + ' 小时后' : '约 ' + Math.round(hours / 24) + ' 天后'; };
    function todo(row) {
      if (row.advance) return '没有空闲亲代，暂借下普通蛋，之后归还';
      if (row.ordinary) return '补家族 · 还需 '+row.remaining+' 颗'+(row.weather?' · 形态看孵化天气':'');
      if (row.result === 'none') return '不动亲代';
      if (!row.name) return row.why || '不动亲代';
      const {move} = row;
      const grow = row.grow && '孵出来进化能补 ' + row.grow.slice(0, 2).join('、') + (row.grow.length > 2 ? ' 等 ' + row.grow.length + ' 种' : '');
      return [grow, move && (move.inPen ? '把' + move.name + '排到这一颗' : move.borrow ? '暂借'+move.name+'，下蛋后归还' : '换上' + (move.shiny ? '异色' : '') + move.name), row.feed && '喂 1 个靛莓果'].filter(Boolean).join('，') || '现在的亲代正好';
    }
    // 上面的时间是怎么算的
    function paceText({settings:chosen, pace, state, nurse}) {
      if (!pace) return '';
      // 收蛋带差不多娃娃时，孵好的也会自动打开
      const settings = {...chosen, hatch:chosen.hatch || !!nurse?.on};
      const idle = state.ditto ? '' : '培育屋里没有百变怪，现在不下蛋，时间从' + (settings.on ? '换上' : '放进') + '百变怪后算起。';
      const full = pace.waits ? '孵化器 ' + pace.slots + ' 格放满后，要等孵好的' + (settings.hatch ? '自动打开' : '打开') + '才会下下一颗' + (settings.hatch ? '。' : '；这里按孵好马上打开算，没打开就会往后推。') : '';
      if (settings.speed && !pace.feeds) return idle + full;
      if (settings.speed && !pace.used) return idle + '加速果没有超过保留数的，不会喂，现在按自然下蛋算。' + full;
      if (pace.used) return idle + '预计按喂加速果计算，实际喂果需开启托管。' + (pace.fed >= pace.count ? '后面 ' + pace.count + ' 颗都够喂' : '库存喂到第 ' + pace.fed + ' 颗，之后每颗约 4 小时') + '。' + full;
      return idle + full;
    }
    function drawKeeper() {
      const {settings, plan, state, error, note, log} = keeper;
      const pace = paceText(keeper);
      if ($('egg-pace').textContent !== pace) $('egg-pace').textContent = pace;
      keepOn.checked = settings.on;
      $('egg-fill-hint').hidden=!settings.fill;
      if (keeper.nurse) {
        nurseOn.checked = keeper.nurse.on;
        nurseNote.textContent = keeper.nurse.on ? keeper.nurse.note || '正在看培育屋' : '蛋孵好时，先换上普通和异色的差不多娃娃，再打开蛋，进度涨了马上换回原来的。';
      }
      for (const input of chips) input.checked = settings[input.dataset.eggSet];
      if (document.activeElement !== keepLeft) keepLeft.value = settings.keep;
      if (document.activeElement !== speedLeft) speedLeft.value = settings.speedKeep;
      keepNote.textContent = error || (settings.on ? note || '正在看下一颗蛋' : '打开后，只在会闪的蛋之前换亲代、喂靛莓果，让它落到愿望单上。不用打开培育屋，不影响战斗。');
      wish.refresh();
      const stock = $('egg-stock');
      if (state && changed('stock', state.berries)) { stock.replaceChildren('靛莓果 ×' + state.berries); window.SpiderItem?.(stock, 'belue-berry'); }
      if (state?.speed && changed('speed', state.speed)) $('egg-speed-stock').replaceChildren(...state.speed.map(({key, minutes, have}) => {
        const el = make('span', 'egg-speed', '−' + minutes + ' 分 ×' + have);
        window.SpiderItem?.(el, '../ui/' + key); // 这三种树果的图在 ui 目录
        return el;
      }));
      if (!plan) return;
      // 近的 6 颗都列出来，后面的只列能闪的
      const rows = [...plan.slice(0, 6), ...plan.slice(6).filter(row => row.result !== 'none').slice(0, 4)];
      if (changed('plan', rows.map(row => [row.k, row.index, row.twin, row.result, row.name, row.id, todo(row), later(row.at)]))) {
        $('egg-plan').replaceChildren(...rows.map(row => {
          const el = make('div', 'row egg-row'), [text, tone] = RESULT[row.result], who = make('span', 'egg-who');
          if (row.name) { who.append(row.name); window.SpiderSprite?.(who, row.id, !row.ordinary); }
          el.append(make('span', 'egg-no', (row.index ? '再过 ' + row.index + ' 次' : '下一次') + (row.twin ? ' ×2' : '')), make('small', '', later(row.at)), make('span', 'road-tag ' + tone, text), who, make('small', 'egg-todo', todo(row)));
          return el;
        }));
      }
      drawGot(keeper.got || []);
      if (changed('log', log)) $('egg-log').replaceChildren(...log.slice(0, 5).map(x => make('p', 'quiet', new Date(x.at).toLocaleTimeString('zh-CN', {hour:'2-digit', minute:'2-digit', hour12:false}) + ' ' + x.text)));
    }
    /* ---------- 出闪记录 ---------- */
    $('egg-got-clear').onclick = async () => { await send('mega-egg-got-clear'); await refreshKeeper(); };
    function drawGot(list) {
      const today = list.filter(row => new Date(row.at).toDateString() === new Date().toDateString()).length;
      const sum = list.length ? '今天孵出 ' + today + ' 只异色' + (list.length > 12 ? '，下面是最近 12 只' : '') : '从蛋里孵出来的每一只异色都会记在这里，自己孵的也算。';
      if ($('egg-got-sum').textContent !== sum) $('egg-got-sum').textContent = sum;
      $('egg-got-clear').hidden = !list.length;
      if (!changed('got', list.slice(0, 12))) return;
      $('egg-got').replaceChildren(...list.slice(0, 12).map(({id, name, from, at, place}) => {
        const el = make('div', 'row road-row'), body = make('div', 'road-row-body');
        body.append(make('b', '', name), make('small', '', new Date(at).toLocaleString('zh-CN', {month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false}) + ' · ' + (place || (from === name ? '自家的蛋' : from + '的蛋'))));
        el.append(body, make('span', 'road-tag is-sure', '孵出来了'));
        window.SpiderSprite?.(el, id, true);
        return el;
      }));
    }
    // 需求排名跟着游戏版本走，最新地区的加成每天才变一次，4 小时重算一次足够
    async function drawMarket() {
      if (Date.now() - marketAt < 4 * 3600000) return;
      const {at, tiers} = await send('mega-egg-market') || {};
      if (!tiers) return;
      marketAt = Date.now();
      $('egg-market-hot').replaceChildren(...tiers.flatMap(({tier, list}) => {
        const box = make('div', 'chips');
        box.append(...list.map(row => {
          const el = make('button', 'wish-hit', row.name);
          el.type = 'button';
          el.title = '加入孵蛋愿望单' + (row.collected ? '。您已有它的异色' : '');
          el.onclick = () => void wish.add([{t:'fam', id:row.fam, fam:row.fam, name:row.name}]);
          window.SpiderSprite?.(el, row.id, true);
          return el;
        }));
        return [make('span', 'opt-name', SpiderWish.TIERS[tier]), box];
      }));
      $('egg-market-time').textContent = new Date(at).toLocaleString('zh-CN', {month:'numeric', day:'numeric', hour:'2-digit', minute:'2-digit', hour12:false}) + ' 更新';
    }
    let asking = false;
    async function refreshKeeper() {
      if (asking || !details.open) return;
      asking = true;
      try {
        const reply = await send('mega-egg-read');
        if (reply?.settings) { keeper = reply; drawKeeper(); void drawMarket(); }
        else keepNote.textContent = reply?.error || '请打开并刷新 PokeCatch 游戏页。';
      } finally { asking = false; }
    }

    function render(on, cols, docked = false) {
      dock.checked = docked;
      const showDock = !!on && docked;
      if (dockVisible !== showDock) {
        generation++;
        lastHtml = null;
        dockVisible = showDock;
        dockStatus.hidden = true;
        if (!showDock) {
          for (const preview of previews) {
            preview.hidden = true;
            preview.replaceChildren();
          }
        }
      }
      if (toggle) toggle.checked = !!on;
      if (subWrap) subWrap.hidden = !on;
      const map = cols && typeof cols === 'object' ? cols : {};
      colToggles.forEach((el, index) => {
        el.checked = map[el.dataset.eggCol] !== false;
        previews[index].hidden = !dockVisible || !el.checked || !previews[index].firstElementChild;
      });
      void refreshDock();
    }

    function readColsFromDom() {
      const out = {};
      for (const el of colToggles) out[el.dataset.eggCol] = !!el.checked;
      return out;
    }

    async function refresh() {
      void refreshKeeper();
      try {
        const data = await chrome.storage.local.get([KEY, COLS_KEY, DOCK_KEY]);
        render(data?.[KEY] === true, data?.[COLS_KEY], data?.[DOCK_KEY] === true);
      } catch {
        render(false, null);
      }
    }

    if (toggle) {
      toggle.addEventListener('change', async () => {
        const on = toggle.checked;
        render(on, readColsFromDom(), dock.checked);
        try {
          await chrome.storage.local.set({ [KEY]: on });
        } catch {}
      });
    }

    for (const el of colToggles) {
      el.addEventListener('change', async () => {
        const cols = readColsFromDom();
        try {
          await chrome.storage.local.set({ [COLS_KEY]: cols });
        } catch {}
      });
    }

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || (!changes[KEY] && !changes[COLS_KEY] && !changes[DOCK_KEY])) return;
      void refresh();
    });

    // 对战塔页面的立绘，由 game-opt-bridge.js 转告游戏页
    const towerArt = $('tower-egg-art-toggle');
    towerArt.onchange = () => { void chrome.storage.local.set({[TOWER_KEY]:towerArt.checked}).catch(() => {}); };
    chrome.storage.local.get(TOWER_KEY).then(saved => { towerArt.checked = saved?.[TOWER_KEY] !== false; }).catch(() => {});

    void refresh();
    // 蛋页打开时每 3 秒看一次；在别的页面时慢一些，只为总览里的「正在运行」
    let turns = 0;
    setInterval(() => { if (!document.hidden && (!details.closest('section').hidden && document.body.dataset.page !== 'road' || keeper?.settings.on && ++turns % 5 === 0)) void refreshKeeper(); }, 3000);
    return { refresh, refreshDock };
  }

  window.SpiderEggPanel = { setup };
})();
