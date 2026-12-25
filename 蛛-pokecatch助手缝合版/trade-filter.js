(() => {
  'use strict';

  const FAV_PREFIX = 'shiny-favorite:';
  const PC_FILTER_KEY = 'spiderPcFilter';
  const PEN_FILTER_KEY = 'spiderPenFilter';
  const PC_ENABLED_KEY = 'spiderPcFilterEnabled';
  const PEN_ENABLED_KEY = 'spiderPenFilterEnabled';
  const PEN_XP_ETA_KEY = 'spiderPenXpEtaPerVisitEnabled';
  const PC_ITEMS_KEY = 'spiderPcFilterItems';
  const PEN_ITEMS_KEY = 'spiderPenFilterItems';
  const TRADE_ENABLED_KEY = 'spiderTradeFilterEnabled';
  const TRADE_REGION_EN_KEY = 'spiderTradeRegionEnabled';
  const TRADE_FAV_EN_KEY = 'spiderTradeFavEnabled';
  const TRADE_HEAT_EN_KEY = 'spiderTradeHeatEnabled';
  const TRADE_UNCOLLECTED_EN_KEY = 'spiderTradeUncollectedEnabled';
  const TRADE_FIRST_STAGE_EN_KEY = 'spiderTradeFirstStageEnabled';
  const TRADE_VERDICT_EN_KEY = 'spiderTradeVerdictEnabled';
  const TRADE_MARKET_EN_KEY = 'spiderTradeMarketEnabled';
  const TRADE_MARKET_RESET_KEY = 'spiderTradeMarketResetV1';
  const MARKET_LEVELS = ['冷清', '平稳', '活跃', '火爆'];
  const marketSwipeLayout = window.matchMedia('(max-width: 720px), (max-width: 960px) and (hover: none) and (pointer: coarse)');
  const BERRY_EFFECT_KEY = 'spiderBerryEffectEnabled';
  const BATTLE_OPT_KEY = 'spiderBattleOptEnabled';
  const FAMILY_CAUGHT_KEY = 'spiderFamilyCaughtEnabled';
  const PC_TASTE_KEY = 'spiderPcTasteEnabled';
  const PC_NO_SINGLE_KEY = 'spiderPcNoSingleEnabled';
  const PC_MERGE_KEY = 'spiderPcMergeEnabled';
  const MEGA_TEAM_SCALE_KEY = 'spiderMegaTeamScale';
  const MEGA_PC_SCALE_KEY = 'spiderMegaPcScale';
  const MEGA_ALLY_SCALE_KEY = 'spiderMegaAllyScale';
  const MEGA_ENEMY_SCALE_KEY = 'spiderMegaEnemyScale';
  const MEGA_BOX_SCALE_KEY = 'spiderMegaBoxScale';
  const MEGA_BATTLE_SCALE_KEY = 'spiderMegaBattleScale';
  const TRADE_REGION_KEY = 'spiderTradeRegion';
  const REGIONS = [
    ['', '全部地区', 0, 999999],
    ['kanto', '关都', 1, 151],
    ['johto', '城都', 152, 251],
    ['hoenn', '丰缘', 252, 386],
    ['sinnoh', '神奥', 387, 493],
    ['unova', '合众', 494, 649],
    ['kalos', '卡洛斯', 650, 721],
  ];
  const REGION_BY_KEY = Object.fromEntries(REGIONS.map(r => [r[0], r]));
  const starred = new Set();
  const positions = new WeakMap();
  const writing = new Set();
  let tradeEnabled = true;
  let tradeRegionEnabled = true;
  let tradeFavEnabled = true;
  let tradeHeatEnabled = true;
  let tradeVerdictEnabled = true;
  let tradeMarketEnabled = true;
  let tradeMarketPanel;
  let tradeMarketData;
  let tradeMarketHour;
  let tradeMarketDay;
  let pcEnabled = true;
  let penEnabled = true;
  let penXpEtaEnabled = true;
  let pcFilterItems = {};
  let penFilterItems = {};
  let berryEffectEnabled = true;
  let battleOptEnabled = true;
  let familyCaughtEnabled = true;
  let megaTeamScale = 1;
  let megaPcScale = 1;
  let megaAllyScale = 1;
  let megaEnemyScale = 1;
  let tradeWantedUncollectedOnly = false;
  let tradeWantedFirstStageOnly = false;
  let tradeWantedUncollectedEnabled = true;
  let tradeWantedFirstStageEnabled = true;
  let tradeWantedRegion = '';
  let lastPickDlg = null;
  let tradeRegion = '';
  let pcFilter = '';
  let penFilter = '';
  let tradeRoot = null;
  let scheduled = false;
  let showMissing = false;
  let search = '';
  let limit = 48;
  let regionBar = null;
  let missingPanel = null;
  let missingKey = null;
  let editingSearch = false;
  let pcBar = null;
  // 「整合按钮」：队伍页的快捷筛选收进搜索栏里的「蛛筛」
  let pcMerge = true;
  let pcMenu = null;
  const receiveSearchSelector = '#ot-q';

  function baseDexId(rawId) {
    const n = Number(rawId);
    if (!Number.isFinite(n) || n <= 0) return 0;
    if (n >= 70000) return Math.floor((n - 70000) / 10);
    if (n >= 10000) return Math.floor(n / 100);
    return n;
  }

  const evolvedSpecies = new Set();
  for (const [from, targets] of Object.entries(globalThis.PCC_DATA?.under?.evolutionTargets || {})) {
    for (const target of targets) {
      const species = baseDexId(target);
      if (species && species !== baseDexId(from)) evolvedSpecies.add(species);
    }
  }

  function inRegion(rawId, regionKey) {
    if (!regionKey) return true;
    const reg = REGION_BY_KEY[regionKey];
    if (!reg) return true;
    const id = baseDexId(rawId);
    return id >= reg[2] && id <= reg[3];
  }

  const PC_FILTERS = [
    ['rank5-no-block', '五阶无性格'],
    ['shiny-mega', '闪光mega'],
    ['ranked-under-100', '已升阶未满级'],
    ['has-nature', '已有性格'],
    ['rankable', '可升阶精灵'],
    ['ranked-no-nature', '已升阶无性格'],
    ['ignore-max-lv', '忽略满级'],
    ['unfav-only', '只看未收藏'],
  ];
  const PC_FILTER_KEYS = new Set(PC_FILTERS.map(f => f[0]));
  let pcCounts = {};

  function syncPcFilterToPage(next) {
    pcFilter = PC_FILTER_KEYS.has(next) ? next : '';
    try { localStorage.setItem(PC_FILTER_KEY, pcFilter); } catch {}
    document.dispatchEvent(new CustomEvent('spider-pc-filter-change'));
    updatePcBarButtons();
  }

  // 游戏页脚本读不到扩展存储，开关经由 localStorage 传过去，再让格子重画
  function syncPcSwitchToPage(key, value, initial) {
    const flag = on => on ? '1' : '0';
    const next = flag(value ?? initial);
    try {
      if ((localStorage.getItem(key) ?? flag(initial)) === next) return;
      localStorage.setItem(key, next);
    } catch {}
    document.dispatchEvent(new CustomEvent('spider-pc-filter-change'));
  }

  function syncPenFilterToPage(next) {
    penFilter = next === 'shiny-dup-family' || PC_FILTER_KEYS.has(next) ? next : '';
    try { localStorage.setItem(PEN_FILTER_KEY, penFilter); } catch {}
    document.dispatchEvent(new CustomEvent('spider-pc-filter-change'));
    updatePcBarButtons();
  }

  function updatePcBarButtons() {
    updatePcMenu();
    if (!pcBar) return;
    const isPen = pcBar.dataset.context === 'pension';
    const current = isPen ? penFilter : pcFilter;
    const itemsMap = isPen ? penFilterItems : pcFilterItems;
    let visibleCount = 0;
    for (const btn of pcBar.querySelectorAll('.spider-pc-filter-btn')) {
      const key = btn.dataset.filter;
      const hidden = itemsMap[key] === false || (isPen && key === 'ignore-max-lv');
      btn.hidden = hidden;
      if (!hidden) visibleCount++;
      btn.setAttribute('aria-pressed', String(key === current));
      const badge = btn.querySelector('.spider-pc-count');
      if (badge && Object.prototype.hasOwnProperty.call(pcCounts, key)) {
        badge.textContent = String(pcCounts[key]);
      }
    }
    pcBar.hidden = visibleCount === 0;
  }

  function choosePcFilter(key) {
    const next = pcFilter === key ? '' : key;
    syncPcFilterToPage(next);
    void chrome.storage.local.set({ [PC_FILTER_KEY]: next }).catch(() => {});
  }

  // 沿用游戏自带「筛选」的类名，外观跟随游戏主题
  function updatePcMenu() {
    if (!pcMenu) return;
    const { button, panel, open } = pcMenu;
    const items = PC_FILTERS.filter(([key]) => pcFilterItems[key] !== false);
    button.hidden = !items.length;
    button.classList.toggle('on', open || !!pcFilter);
    button.setAttribute('aria-expanded', String(open));
    const active = button.querySelector('.sf-n');
    active.hidden = !pcFilter;
    active.textContent = pcFilter ? '1' : '';
    panel.hidden = !open || !items.length;
    for (const btn of panel.querySelectorAll('.sf-t')) {
      const key = btn.dataset.spiderFilter;
      btn.hidden = pcFilterItems[key] === false;
      btn.classList.toggle('on', key === pcFilter);
      btn.setAttribute('aria-pressed', String(key === pcFilter));
      btn.querySelector('.spider-pc-count').textContent = String(pcCounts[key] ?? 0);
    }
    panel.querySelector('.sf-clr').disabled = !pcFilter;
  }

  function closePcMenu() {
    if (!pcMenu?.open) return;
    pcMenu.open = false;
    updatePcMenu();
  }

  function removePcMenu() {
    pcMenu?.button.remove();
    pcMenu?.panel.remove();
    pcMenu = null;
  }

  function ensurePcMenu(sticky) {
    const shiny = sticky.querySelector('#pc-shiny');
    if (!shiny) return false;
    if (pcMenu?.button.nextElementSibling === shiny && pcMenu.panel.isConnected) {
      updatePcMenu();
      return true;
    }
    removePcMenu();
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chip btn small ghost spider-pc-menu-btn';
    button.setAttribute('aria-label', '蛛筛');
    const text = document.createElement('span');
    text.textContent = '蛛筛';
    const active = document.createElement('b');
    active.className = 'sf-n';
    button.append(text, active);
    const panel = document.createElement('div');
    panel.className = 'sf-pan spider-pc-menu';
    panel.innerHTML = '<div class="sf-h"><span>快捷筛选</span></div><div class="sf-tog"></div>' +
      '<div class="sf-foot"><button type="button" class="sf-clr">清除筛选</button><button type="button" class="sf-ok">关闭</button></div>';
    for (const [key, label] of PC_FILTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'sf-t';
      btn.dataset.spiderFilter = key;
      const count = document.createElement('span');
      count.className = 'spider-pc-count';
      btn.append(label, count);
      btn.addEventListener('click', () => choosePcFilter(key));
      panel.querySelector('.sf-tog').append(btn);
    }
    panel.querySelector('.sf-clr').addEventListener('click', () => { if (pcFilter) choosePcFilter(pcFilter); });
    panel.querySelector('.sf-ok').addEventListener('click', closePcMenu);
    button.addEventListener('click', () => {
      pcMenu.open = !pcMenu.open;
      updatePcMenu();
    });
    shiny.before(button);
    shiny.parentElement.append(panel);
    pcMenu = { button, panel, open: false };
    updatePcMenu();
    document.dispatchEvent(new CustomEvent('spider-pc-filter-counts-request'));
    return true;
  }

  // 点别处或按 Esc 收起；用捕获阶段，自带筛选的按钮会拦下冒泡
  document.addEventListener('click', event => {
    if (pcMenu?.open && !pcMenu.button.contains(event.target) && !pcMenu.panel.contains(event.target)) closePcMenu();
  }, true);
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closePcMenu(); });

  function ensurePcFilterBar() {
    const sticky = document.querySelector('.pc-sticky');
    if (!sticky) return;
    const isPen = sticky.nextElementSibling?.id === 'pen-grid' || !!sticky.closest('#screen-pension');
    if (!isPen && pcEnabled && pcMerge && ensurePcMenu(sticky)) {
      pcBar?.remove();
      pcBar = null;
      return;
    }
    removePcMenu();
    if (isPen ? !penEnabled : !pcEnabled) {
      pcBar?.remove();
      pcBar = null;
      if (!pcEnabled && pcFilter) syncPcFilterToPage('');
      if (!penEnabled && penFilter) syncPenFilterToPage('');
      return;
    }
    const context = isPen ? 'pension' : 'pc';
    if (pcBar?.isConnected && pcBar.parentElement === sticky && pcBar.dataset.context === context) {
      updatePcBarButtons();
      return;
    }
    pcBar?.remove();
    const bar = document.createElement('div');
    bar.className = 'spider-pc-filter-bar';
    bar.dataset.context = context;
    if (isPen) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'spider-pc-filter-btn spider-pc-has-tip';
      btn.dataset.filter = 'shiny-dup-family';
      const txt = document.createElement('span');
      txt.textContent = '异色重复精灵';
      const tip = document.createElement('span');
      tip.className = 'spider-pc-tip';
      tip.textContent = 'ⓘ';
      tip.setAttribute('aria-hidden', 'true');
      tip.dataset.tip = '按进化家族统计：筛选出你持有 2 只及以上异色个体的整个进化家族（自动隐藏已收藏个体，同家族未收藏个体仍会显示）';
      btn.append(txt, tip);
      btn.addEventListener('click', () => {
        const next = penFilter === 'shiny-dup-family' ? '' : 'shiny-dup-family';
        syncPenFilterToPage(next);
        void chrome.storage.local.set({ [PEN_FILTER_KEY]: next }).catch(() => {});
      });
      bar.append(btn);
    }
    for (const [key, label] of PC_FILTERS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'spider-pc-filter-btn';
      btn.dataset.filter = key;
      const txt = document.createElement('span');
      txt.textContent = label;
      const badge = document.createElement('span');
      badge.className = 'spider-pc-count';
      badge.textContent = Object.prototype.hasOwnProperty.call(pcCounts, key) ? String(pcCounts[key]) : '0';
      btn.append(txt, badge);
      btn.addEventListener('click', () => {
        if (isPen) {
          const next = penFilter === key ? '' : key;
          syncPenFilterToPage(next);
          void chrome.storage.local.set({ [PEN_FILTER_KEY]: next }).catch(() => {});
        } else {
          choosePcFilter(key);
        }
      });
      bar.append(btn);
    }
    sticky.append(bar);
    pcBar = bar;
    updatePcBarButtons();
    document.dispatchEvent(new CustomEvent('spider-pc-filter-counts-request'));
  }

  function syncFromGame() {
    const field = tradeRoot?.querySelector(receiveSearchSelector);
    if (!field || field.value === search) return;
    search = field.value;
    limit = 48;
  }

  function speciesId(card) {
    const image = card.querySelector('.ot-box.get img[data-id]');
    const id = image?.dataset.id;
    return /^[1-9][0-9]*$/.test(id ?? '') ? id : null;
  }

  function updateStar(mark, id) {
    const active = starred.has(id);
    const label = active ? '取消收藏' : '收藏并置顶';
    mark.title = label;
    mark.setAttribute('aria-label', label + ' · ' + mark.dataset.speciesName);
    mark.setAttribute('aria-pressed', String(active));
    const symbol = active ? '★' : '☆';
    if (mark.textContent !== symbol) mark.textContent = symbol;
  }

  function makeStar(id, name) {
    const mark = document.createElement('button');
    mark.type = 'button';
    mark.className = 'pc-shiny-favorite-star';
    mark.dataset.speciesName = name;
    mark.addEventListener('click', async event => {
      event.preventDefault();
      event.stopPropagation();
      if (writing.has(id)) return;
      writing.add(id);
      try {
        const key = FAV_PREFIX + id;
        if (starred.has(id)) await chrome.storage.local.remove(key);
        else await chrome.storage.local.set({ [key]: true });
      } catch {
        mark.title = '本机收藏保存失败，请重试';
      } finally {
        writing.delete(id);
      }
    });
    updateStar(mark, id);
    return mark;
  }

  function wrap(card, id, position) {
    const container = document.createElement('div');
    container.className = 'pc-shiny-favorite-card';
    container.dataset.speciesId = id;
    positions.set(container, position);
    const name = card.querySelector('.ot-cell-l')?.textContent.trim() || '#' + id;
    card.replaceWith(container);
    container.append(card, makeStar(id, name));
    return container;
  }

  function isFirstStage(rawId) {
    const id = Number(rawId);
    return id < 70000 && !evolvedSpecies.has(baseDexId(id));
  }

  globalThis.SpiderIsFirstStage = isFirstStage;

  function collectedShinyIds() {
    let save = null;
    try { save = JSON.parse(localStorage.getItem('gachamon-save-v1') || 'null'); } catch {}
    const ids = new Set(Object.keys(save?.dex || {}).filter(id => save.dex[id]?.shiny).map(Number));
    for (const m of save?.mons || []) if (m?.shiny) ids.add(Number(m.id));
    for (const p of save?.pension?.mons || []) if (p?.mon?.shiny) ids.add(Number(p.mon.id));
    for (const s of save?.under?.slots || []) for (const m of s?.mons || []) if (m?.shiny && !m.lent) ids.add(Number(m.id));
    return ids;
  }

  function toggleTradeFilter(key) {
    if (key === 'first-stage') tradeWantedFirstStageOnly = !tradeWantedFirstStageOnly;
    else tradeWantedUncollectedOnly = !tradeWantedUncollectedOnly;
    limit = 48;
    schedule();
  }

  function ensureRegionBar(anchor) {
    if (!regionBar?.isConnected || regionBar.nextElementSibling !== anchor) {
      regionBar?.remove();
      const bar = document.createElement('div');
      bar.className = 'pc-trade-region-bar';
      for (const [key, label] of REGIONS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.dataset.region = key;
        btn.textContent = label;
        btn.addEventListener('click', () => {
          tradeRegion = key;
          limit = 48;
          void chrome.storage.local.set({ [TRADE_REGION_KEY]: key }).catch(() => {});
          schedule();
        });
        bar.append(btn);
      }
      const firstStage = document.createElement('button');
      firstStage.type = 'button';
      firstStage.dataset.filter = 'first-stage';
      firstStage.textContent = '初始形态';
      firstStage.onclick = () => toggleTradeFilter('first-stage');
      bar.append(firstStage);
      anchor.before(bar);
      regionBar = bar;
    }
    for (const btn of regionBar.querySelectorAll('[data-region]')) {
      btn.hidden = !tradeRegionEnabled;
      btn.setAttribute('aria-pressed', String(btn.dataset.region === tradeRegion));
    }
    const first = regionBar.querySelector('[data-filter="first-stage"]');
    first.hidden = !tradeWantedFirstStageEnabled || !evolvedSpecies.size;
    first.setAttribute('aria-pressed', String(tradeWantedFirstStageOnly));
    regionBar.hidden = !tradeRegionEnabled && first.hidden;
  }

  function updateMissing(grid, listed, filterFirstStage) {
    if (!missingPanel?.isConnected || missingPanel.nextElementSibling !== grid) {
      missingPanel?.remove();
      const root = document.createElement('details');
      root.className = 'pc-shiny-missing';
      root.open = showMissing;
      const heading = document.createElement('summary');
      heading.textContent = '显示未列出精灵';
      const input = document.createElement('input');
      input.type = 'search';
      input.placeholder = '搜中文名、英文名或编号';
      input.setAttribute('aria-label', '搜索未列出精灵');
      input.value = search;
      const hint = document.createElement('p');
      hint.textContent = '以下精灵未出现在当前列表，可按地区筛选并提前收藏置顶。';
      const cards = document.createElement('div');
      cards.className = 'pc-shiny-missing-grid';
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'pc-shiny-missing-more';
      more.addEventListener('click', () => { limit += 48; schedule(); });
      root.addEventListener('toggle', () => {
        if (showMissing === root.open) return;
        showMissing = root.open;
        schedule();
      });
      const syncToGame = () => {
        if (search === input.value) return;
        search = input.value;
        limit = 48;
        const field = tradeRoot?.querySelector(receiveSearchSelector);
        if (field && field.value !== search) {
          field.value = search;
          field.dispatchEvent(new Event('input', { bubbles: true }));
        }
        schedule();
      };
      input.addEventListener('compositionstart', () => { editingSearch = true; });
      input.addEventListener('compositionend', () => {
        editingSearch = false;
        syncToGame();
      });
      input.addEventListener('input', event => {
        if (!event.isComposing && !editingSearch) syncToGame();
      });
      root.append(heading, hint, input, cards, more);
      grid.before(root);
      missingPanel = root;
      missingKey = null;
    }
    ensureRegionBar(missingPanel);
    const input = missingPanel.querySelector('input');
    if (!editingSearch && input.value !== search) input.value = search;
    if (!missingPanel.open) return;
    const key = JSON.stringify([search, tradeRegionEnabled, tradeRegion, filterFirstStage, limit, [...listed].sort(), [...starred].sort()]);
    if (key === missingKey) return;
    missingKey = key;
    const query = search.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, '-');
    const speciesList = typeof pcShinySpecies !== 'undefined' ? pcShinySpecies : [];
    const options = speciesList.filter(([id, name, slug]) =>
      !listed.has(id) &&
      (!tradeRegionEnabled || inRegion(id, tradeRegion)) &&
      (!filterFirstStage || isFirstStage(id)) &&
      (!query || id.includes(query) || name.toLowerCase().includes(query) || slug.includes(query))
    ).sort(([a], [b]) => Number(starred.has(b)) - Number(starred.has(a)));
    const cards = missingPanel.querySelector('.pc-shiny-missing-grid');
    cards.replaceChildren(...options.slice(0, limit).map(([id, name]) => {
      const item = document.createElement('div');
      item.className = 'pc-shiny-missing-item';
      const caption = document.createElement('span');
      caption.textContent = name + ' · #' + id;
      item.append(caption, makeStar(id, name));
      return item;
    }));
    if (!options.length) cards.textContent = '没有符合条件的未列出精灵。';
    const more = missingPanel.querySelector('.pc-shiny-missing-more');
    more.hidden = options.length <= limit;
    more.textContent = '显示更多（剩余 ' + Math.max(0, options.length - limit) + ' 个）';
  }

  function cleanupTrade() {
    regionBar?.remove();
    missingPanel?.remove();
    const grid = tradeRoot?.querySelector('#ot-offers.ot-spgrid');
    if (grid) {
      for (const child of [...grid.children]) {
        if (child.classList?.contains('pc-shiny-favorite-card')) {
          child.hidden = false;
        }
      }
    }
  }

  function applyVisualSettings() {
    const root = document.documentElement;
    const effBerry = battleOptEnabled && berryEffectEnabled;
    const effAlly = battleOptEnabled ? megaAllyScale : 1;
    const effEnemy = battleOptEnabled ? megaEnemyScale : 1;
    root.dataset.spiderBerryTags = effBerry ? '1' : '0';
    root.dataset.spiderMegaTeam = megaTeamScale > 1 ? String(megaTeamScale) : '1';
    root.dataset.spiderMegaPc = megaPcScale > 1 ? String(megaPcScale) : '1';
    root.dataset.spiderMegaAlly = effAlly > 1 ? String(effAlly) : '1';
    root.dataset.spiderMegaEnemy = effEnemy > 1 ? String(effEnemy) : '1';
    root.style.setProperty('--spider-mega-team-scale', String(megaTeamScale));
    root.style.setProperty('--spider-mega-pc-scale', String(megaPcScale));
    root.style.setProperty('--spider-mega-ally-scale', String(effAlly));
    root.style.setProperty('--spider-mega-enemy-scale', String(effEnemy));
  }

  function tagMegaSprites() {
    if (megaTeamScale <= 1 && megaPcScale <= 1 && megaAllyScale <= 1 && megaEnemyScale <= 1) return;
    const isMegaId = id => Number(id) >= 70000;
    const isMegaSrc = src => /\/(7\d{4})[._-]|-mega\b|-primal\b/i.test(src || '');
    for (const box of document.querySelectorAll('.sprbox')) {
      const img = box.querySelector('img');
      if (!img) continue;
      const mega = isMegaId(img.dataset.id) || isMegaSrc(img.src);
      box.classList.toggle('spider-mega-box', mega);
    }
    for (const unit of document.querySelectorAll('#screen-adventure .ally, #screen-adventure .enemy')) {
      const img = unit.querySelector('.wrap > img');
      if (!img) continue;
      const mega = !!unit.querySelector('img[src*="mega-symbol"], .mega-mk, [class*="mega-ico"]') ||
        isMegaId(img.dataset.id) || isMegaSrc(img.src);
      img.classList.toggle('spider-mega-battle-img', mega);
    }
  }

  function wantedFilterButton(row, before, key, label, show, active, toggle) {
    let button = row.querySelector('[data-spider-wanted-filter="' + key + '"]');
    if (!show) {
      button?.remove();
      return;
    }
    if (!button) {
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'chip btn small ghost spider-ot-wanted-btn';
      button.dataset.spiderWantedFilter = key;
      button.textContent = label;
      button.onclick = toggle;
      row.insertBefore(button, before);
    } else if (button.nextElementSibling !== before) {
      row.insertBefore(button, before);
    }
    button.classList.toggle('on', active);
    button.setAttribute('aria-pressed', String(active));
    return button;
  }

  function updateTradeWantedShiny() {
    const dlg = document.querySelector('#modal-root .dexcard-modal.ot-dlg.ot-pickdlg');
    if (!dlg) {
      lastPickDlg = null;
      tradeWantedRegion = '';
      return;
    }
    if (dlg !== lastPickDlg) {
      lastPickDlg = dlg;
      tradeWantedRegion = '';
    }
    const searchRow = dlg.querySelector('.pc-filters.ot-pick-search');
    if (!searchRow) return;
    const titleText = dlg.querySelector('.dc-head h2')?.textContent || '';
    const firstTier = searchRow.querySelector('[data-tier]');
    const isWantedShiny = !!firstTier && !dlg.classList.contains('ot-wishdlg') &&
      !searchRow.querySelector('[data-shiny]') &&
      (/异色|shiny|chromatique/i.test(titleText) ||
        !!dlg.querySelector('.ot-grid img[src*="/shiny/"]'));
    const isWantedModal = isWantedShiny || dlg.classList.contains('ot-wishdlg') ||
      /想要|心愿|许愿|cherché|souhait|wanted|wish/i.test(titleText);

    const showUncollected = isWantedShiny && tradeEnabled && tradeWantedUncollectedEnabled;
    const showFirstStage = isWantedShiny && tradeEnabled && tradeWantedFirstStageEnabled && evolvedSpecies.size > 0;
    const uncollected = wantedFilterButton(searchRow, firstTier, 'uncollected', '未收集',
      showUncollected, tradeWantedUncollectedOnly, () => toggleTradeFilter('uncollected'));
    wantedFilterButton(searchRow, uncollected || firstTier, 'first-stage', '初始形态',
      showFirstStage, tradeWantedFirstStageOnly, () => toggleTradeFilter('first-stage'));
    searchRow.classList.toggle('spider-has-wanted-filters', showUncollected || showFirstStage);

    const showRegionBar = isWantedModal && tradeEnabled && tradeRegionEnabled;
    let wantedRegionBar = dlg.querySelector('.spider-wanted-region-bar');
    if (showRegionBar) {
      if (!wantedRegionBar) {
        wantedRegionBar = document.createElement('div');
        wantedRegionBar.className = 'spider-wanted-region-bar';
        for (const [key, label] of REGIONS) {
          const rBtn = document.createElement('button');
          rBtn.type = 'button';
          rBtn.dataset.region = key;
          rBtn.textContent = label;
          rBtn.addEventListener('click', () => {
            tradeWantedRegion = (key && tradeWantedRegion === key) ? '' : key;
            updateTradeWantedShiny();
          });
          wantedRegionBar.append(rBtn);
        }
        searchRow.after(wantedRegionBar);
      }
      for (const rBtn of wantedRegionBar.querySelectorAll('button')) {
        rBtn.setAttribute('aria-pressed', String(rBtn.dataset.region === tradeWantedRegion));
      }
    } else if (wantedRegionBar) {
      wantedRegionBar.remove();
      tradeWantedRegion = '';
    }

    const grid = dlg.querySelector('.ot-grid');
    if (!grid) return;

    const filterUncollected = showUncollected && tradeWantedUncollectedOnly;
    const filterFirstStage = showFirstStage && tradeWantedFirstStageOnly;
    const filterRegion = showRegionBar && !!tradeWantedRegion;
    if (!filterUncollected && !filterFirstStage && !filterRegion) {
      for (const cell of grid.querySelectorAll('.spider-wanted-filtered-out')) {
        cell.classList.remove('spider-wanted-filtered-out');
      }
      return;
    }

    const collected = filterUncollected ? collectedShinyIds() : null;

    for (const cell of grid.querySelectorAll('.ot-cell')) {
      if (cell.classList.contains('ot-any-cell')) {
        cell.classList.remove('spider-wanted-filtered-out');
        continue;
      }
      const img = cell.querySelector('img[data-id], img[src*="/pokemon/"]');
      let id = Number(img?.dataset?.id || 0);
      if (!id && img?.src) {
        const m = img.src.match(/\/pokemon\/(?:shiny\/)?(\d+)\.png/i);
        if (m) id = Number(m[1]);
      }
      const hide = id > 0 && (
        collected?.has(id) ||
        (filterFirstStage && !isFirstStage(id)) ||
        (filterRegion && !inRegion(id, tradeWantedRegion))
      );
      cell.classList.toggle('spider-wanted-filtered-out', hide);
    }
  }

  function updateFamilyCaughtBadges() {
    const modal = document.querySelector('#modal-root .dexcard-modal');
    if (!modal) return;
    if (!familyCaughtEnabled) {
      modal.querySelectorAll('.spider-fam-caught').forEach(el => el.remove());
      return;
    }
    let save = null;
    try { save = JSON.parse(localStorage.getItem('gachamon-save-v1') || 'null'); } catch {}
    if (!save) return;
    const dex = save.dex || {};
    const ownedShiny = new Set();
    for (const m of save.mons || []) if (m?.shiny) ownedShiny.add(Number(m.id));
    for (const p of save.pension?.mons || []) if (p?.mon?.shiny) ownedShiny.add(Number(p.mon.id));
    for (const s of save.under?.slots || []) for (const m of s?.mons || []) if (m?.shiny && !m.lent) ownedShiny.add(Number(m.id));
    for (const card of modal.querySelectorAll('.evo[data-evo]')) {
      const id = Number(card.dataset.evo);
      if (!id) continue;
      // 仅按闪光图鉴/拥有过的闪光判断：未收录闪光的不标，收录过/拥有过的标发光闪光精灵球
      const caught = !!dex[id]?.shiny || ownedShiny.has(id);
      const existing = card.querySelector('.spider-fam-caught');
      if (!caught || card.classList.contains('cur') || card.querySelector('.evo-got, .caught-ic, .dc-got')) {
        if (existing) existing.remove();
        continue;
      }
      if (!existing) {
        const badge = document.createElement('span');
        badge.className = 'spider-fam-caught is-shiny';
        badge.title = '闪光图鉴已收录';
        card.append(badge);
      }
    }
  }

  function readTradePage(cmd, day) {
    let live;
    const rid = 'trade-' + crypto.randomUUID();
    const receive = event => {
      try {
        const reply = JSON.parse(event.detail);
        if (reply.rid === rid && reply.ok) live = reply.data;
      } catch {}
    };
    document.addEventListener('spider-road-result',receive);
    try {
      document.dispatchEvent(new CustomEvent('spider-road-request',{
        detail:JSON.stringify({cmd,rid,day})
      }));
    } finally {
      document.removeEventListener('spider-road-result',receive);
    }
    return live;
  }

  function readTradeVerdicts() {
    const live = readTradePage('trade-verdicts');
    try {
      let save = JSON.parse(localStorage.getItem('gachamon-save-v1') || 'null');
      if (typeof save === 'string') save = JSON.parse(save);
      const stored = save?.data || save;
      return { live, stored };
    } catch { return { live }; }
  }

  function tradeVerdict(order) {
    if (!order) return 'unknown';
    if (order.sending) return 'sending';
    if (order.world !== true) return 'player';
    if (order.no === true) return 'failed';
    if (order.ask != null && order.no == null) return 'pending';
    if (Number.isFinite(order.ready) && order.ready > 0 &&
        Number.isFinite(order.expires) && order.ready <= order.expires) return 'passed';
    return 'pending';
  }

  const tradeOrderButtons = '.ot-mine .ot-link-act button[data-wd], .ot-link-act #ot-withdraw';
  const tradeTimeFormat = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });

  function updateTradeCountdown(button, order, state) {
    let countdown = button.closest('.ot-link')?.querySelector('.spider-trade-countdown');
    const time = state === 'passed' ? order?.ready : order?.expires;
    if (!Number.isFinite(time) || time <= 0) {
      countdown?.remove();
      return;
    }
    const seconds = Math.max(0, Math.ceil((time - Date.now()) / 1000));
    const label = state === 'passed' ? '距预计成交' : state === 'failed' ? '距到期退回' : '距挂单到期';
    const remaining = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
      .map(value => String(value).padStart(2, '0')).join(':');
    if (!countdown) {
      countdown = document.createElement('div');
      countdown.className = 'spider-trade-countdown';
      countdown.append(document.createElement('span'), document.createElement('strong'));
      button.closest('.ot-link')?.append(countdown);
    }
    countdown.firstElementChild.textContent = seconds ? label + ' · ' + tradeTimeFormat.format(time) + '（北京时间）' : '等待游戏结算';
    countdown.lastElementChild.textContent = remaining;
  }

  function updateTradeVerdicts() {
    if (!tradeRoot) return;
    if (!tradeEnabled || !tradeVerdictEnabled) {
      tradeRoot.querySelectorAll('.spider-trade-verdict, .spider-trade-countdown').forEach(badge => badge.remove());
      return;
    }
    const rows = tradeRoot.querySelectorAll(tradeOrderButtons);
    if (!rows.length) return;
    const { live, stored } = readTradeVerdicts();
    const ordersById = new Map();
    for (const save of [stored, live]) {
      const orders = Array.isArray(save?.worldOuts) ? save.worldOuts : [];
      for (const order of orders) {
        if (order?.id != null) ordersById.set(String(order.id), { ...order, world: true });
      }
      if (save?.tradeOut?.id != null) ordersById.set(String(save.tradeOut.id), save.tradeOut);
    }
    for (const button of rows) {
      const order = button.hasAttribute('data-wd')
        ? ordersById.get(button.dataset.wd)
        : live ? live.tradeOut : stored?.tradeOut;
      const state = tradeVerdict(order);
      updateTradeCountdown(button, order, state);
      const presentation = {
        passed: ['预计成交', '已通过接受判定，是否成交以游戏实际结算为准。'],
        failed: ['预计到期退回', '当前挂单参数下没有可成交的时点，以游戏结算为准。'],
        pending: ['等待判定', '挂单已读到，游戏还没有记录接受结果。'],
        sending: ['正在挂单', '游戏还在提交这笔挂单。'],
        player: ['玩家交换', '等待对方接受，由游戏确认是否成交。'],
        unknown: ['暂无判定', '目前没有读到与此卡片对应的挂单。'],
      }[state];
      let badge = button.nextElementSibling;
      if (!badge?.classList.contains('spider-trade-verdict')) {
        badge = document.createElement('span');
        badge.className = 'spider-trade-verdict';
        button.after(badge);
      }
      badge.dataset.state = state;
      if (badge.textContent !== presentation[0]) badge.textContent = presentation[0];
      badge.title = presentation[1];
    }
  }

  function positionMarketHours(list) {
    if (!list) return;
    list.tabIndex = marketSwipeLayout.matches ? 0 : -1;
    const current = list.querySelector('[aria-current="time"]');
    if (!marketSwipeLayout.matches || !current) return;
    list.scrollLeft += current.getBoundingClientRect().left - list.getBoundingClientRect().left;
  }

  function updateTradeMarket() {
    const banner = tradeRoot?.querySelector('.mkt-fx');
    const tabs = tradeRoot?.querySelector('.ot-tabs');
    if (!tradeEnabled || !tradeMarketEnabled || (!banner && !tabs)) {
      tradeMarketPanel?.remove();
      tradeMarketPanel = tradeMarketData = tradeMarketHour = tradeMarketDay = undefined;
      return;
    }
    if (!tradeMarketPanel) {
      tradeMarketPanel = document.createElement('section');
      tradeMarketPanel.className = 'spider-market-schedule';
      tradeMarketPanel.setAttribute('aria-label', '当日市场热度');
    }
    if (banner && tradeMarketPanel.parentElement !== banner) banner.append(tradeMarketPanel);
    else if (!banner && tabs.previousElementSibling !== tradeMarketPanel) tabs.before(tradeMarketPanel);

    const hour = Math.floor(Date.now() / 3600000);
    if (tradeMarketHour === hour) return;
    const data = readTradePage('trade-market-schedule', tradeMarketDay);
    const valid = Array.isArray(data?.hours) && data.hours.length === 24;
    if (valid) tradeMarketHour = hour;
    if (data === tradeMarketData && tradeMarketPanel.childElementCount) return;
    tradeMarketData = data;

    const title = document.createElement('div');
    title.className = 'spider-market-title';
    title.textContent = !valid || data.day === data.today ? '当日市场热度' : '市场热度';
    if (!valid) {
      const message = document.createElement('span');
      message.textContent = '市场热度暂不可用';
      tradeMarketPanel.replaceChildren(title, message);
      return;
    }

    const dates = document.createElement('div');
    dates.className = 'spider-market-dates';
    const date = document.createElement('span');
    date.textContent = data.day + ' · 北京时间';
    date.setAttribute('aria-live', 'polite');
    function dayButton(label, text, shift) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = text;
      button.setAttribute('aria-label', label);
      button.dataset.shift = shift;
      button.onclick = () => {
        const target = new Date(data.day + 'T00:00:00Z');
        target.setUTCDate(target.getUTCDate() + shift);
        const day = target.toISOString().slice(0,10);
        if (shift && !/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
        tradeMarketDay = shift && day !== data.today ? day : undefined;
        tradeMarketHour = undefined;
        const focused = document.activeElement === button;
        updateTradeMarket();
        if (focused) tradeMarketPanel?.querySelector('[data-shift="' + (shift || 1) + '"]')?.focus({preventScroll:true});
      };
      return button;
    }
    dates.append(dayButton('上一天', '‹', -1), date, dayButton('下一天', '›', 1));
    if (data.day !== data.today) dates.append(dayButton('返回今天', '今天', 0));
    const swipeHint = document.createElement('span');
    swipeHint.className = 'spider-market-swipe-hint';
    swipeHint.textContent = '左右滑动';
    title.append(dates, swipeHint);
    const list = document.createElement('ol');
    list.className = 'spider-market-hours';
    for (const [hour, slot] of data.hours.entries()) {
      const cell = document.createElement('li');
      const time = document.createElement('time');
      time.textContent = String(hour).padStart(2, '0') + ':00';
      time.dateTime = time.textContent;
      const mood = document.createElement('strong');
      mood.textContent = MARKET_LEVELS[slot?.level] || '未知';
      if (slot && MARKET_LEVELS[slot.level] && Number.isFinite(slot.speed)) {
        cell.className = 'heat-' + slot.level;
        const speed = document.createElement('small');
        speed.textContent = '×' + slot.speed;
        mood.append(speed);
      }
      if (hour === data.current) cell.setAttribute('aria-current', 'time');
      cell.append(time, mood);
      list.append(cell);
    }
    tradeMarketPanel.replaceChildren(title, list);
    positionMarketHours(list);
  }

  function updateGrid() {
    ensurePcFilterBar();
    tagMegaSprites();
    updateFamilyCaughtBadges();
    updateTradeWantedShiny();
    updateTradeVerdicts();
    updateTradeMarket();
    if (!tradeRoot) return;
    if (!tradeEnabled || !tradeRoot.querySelector('.ot-tabs button[data-ot-tab="1"].on')) {
      cleanupTrade();
      return;
    }
    const grid = tradeRoot.querySelector('#ot-offers.ot-spgrid');
    if (!grid) {
      cleanupTrade();
      return;
    }
    const rows = [...grid.children].flatMap((child, position) => {
      if (positions.has(child)) return [child];
      if (!child.matches('button.ot-sp')) return [];
      const id = speciesId(child);
      return id ? [wrap(child, id, position)] : [];
    });
    const filterFirstStage = tradeWantedFirstStageEnabled && tradeWantedFirstStageOnly && evolvedSpecies.size > 0;
    for (const row of rows) {
      const id = row.dataset.speciesId;
      const starBtn = row.lastElementChild;
      if (starBtn) starBtn.hidden = !tradeFavEnabled;
      updateStar(starBtn, id);
      row.hidden = (tradeRegionEnabled && !inRegion(id, tradeRegion)) ||
        (filterFirstStage && !isFirstStage(id));
    }
    const sorted = [...rows].sort((a, b) =>
      (tradeFavEnabled ? Number(starred.has(b.dataset.speciesId)) - Number(starred.has(a.dataset.speciesId)) : 0) ||
      positions.get(a) - positions.get(b)
    );
    for (let index = 0; index < sorted.length; index++) {
      if (grid.children[index] !== sorted[index]) grid.insertBefore(sorted[index], grid.children[index] ?? null);
    }
    syncFromGame();
    updateMissing(grid, new Set(rows.map(row => row.dataset.speciesId)), filterFirstStage);
  }

  const observer = new MutationObserver(schedule);
  function readHeatLevel(cell) {
    const dem = cell?.querySelector?.('.ot-dem');
    if (!dem) return -1;
    if (dem.classList.contains('d3')) return 3;
    if (dem.classList.contains('d2')) return 2;
    if (dem.classList.contains('d1')) return 1;
    if (dem.classList.contains('d0')) return 0;
    return -1;
  }

  function applyTradeHeatSort(grid, active) {
    if (!grid) return;
    const cells = [...grid.querySelectorAll(':scope > .ot-cell')];
    if (!cells.length) return;
    for (let i = 0; i < cells.length; i++) {
      if (cells[i].dataset.spiderOrigIdx == null) cells[i].dataset.spiderOrigIdx = String(i);
    }
    const sorted = [...cells].sort((a, b) => {
      if (active) {
        const diff = readHeatLevel(b) - readHeatLevel(a);
        if (diff !== 0) return diff;
      }
      return Number(a.dataset.spiderOrigIdx) - Number(b.dataset.spiderOrigIdx);
    });
    let changed = false;
    for (let i = 0; i < sorted.length; i++) {
      if (sorted[i] !== cells[i]) { changed = true; break; }
    }
    if (!changed) return;
    const frag = document.createDocumentFragment();
    for (const c of sorted) frag.appendChild(c);
    grid.appendChild(frag);
  }

  function ensureTradeHeatSort() {
    const dlgs = document.querySelectorAll('.ot-pickdlg');
    for (const dlg of dlgs) {
      const searchBar = dlg.querySelector('.ot-pick-search');
      const grid = dlg.querySelector('.ot-grid');
      if (!searchBar || !grid) continue;
      let btn = searchBar.querySelector('.spider-trade-heat-btn');
      const hasHeat = !!grid.querySelector('.ot-dem');
      if (!tradeEnabled || !tradeHeatEnabled || !hasHeat) {
        if (btn) {
          if (btn.getAttribute('aria-pressed') === 'true') applyTradeHeatSort(grid, false);
          btn.remove();
        }
        searchBar.classList.remove('spider-has-heat-btn');
        continue;
      }
      searchBar.classList.add('spider-has-heat-btn');
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'spider-trade-heat-btn';
        btn.textContent = '按热度从大到小排序';
        btn.setAttribute('aria-pressed', 'false');
        btn.onclick = () => {
          const next = btn.getAttribute('aria-pressed') !== 'true';
          btn.setAttribute('aria-pressed', String(next));
          applyTradeHeatSort(grid, next);
        };
        searchBar.appendChild(btn);
      }
      if (btn.getAttribute('aria-pressed') === 'true') {
        applyTradeHeatSort(grid, true);
      }
    }
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      observer.disconnect();
      try {
        if (!tradeRoot || !tradeRoot.isConnected) tradeRoot = document.querySelector('#trade-root');
        updateGrid();
        ensureTradeHeatSort();
      } finally {
        observer.observe(document.documentElement, { childList: true, subtree: true });
      }
    });
  }

  async function start() {
    try {
      const saved = await chrome.storage.local.get(null);
      if (saved[TRADE_ENABLED_KEY] === false) tradeEnabled = false;
      if (saved[TRADE_REGION_EN_KEY] === false) tradeRegionEnabled = false;
      if (saved[TRADE_FAV_EN_KEY] === false) tradeFavEnabled = false;
      if (saved[TRADE_HEAT_EN_KEY] === false) tradeHeatEnabled = false;
      tradeWantedUncollectedEnabled = saved[TRADE_UNCOLLECTED_EN_KEY] !== false;
      tradeWantedFirstStageEnabled = saved[TRADE_FIRST_STAGE_EN_KEY] !== false;
      tradeVerdictEnabled = saved[TRADE_VERDICT_EN_KEY] !== false;
      // 热度时间表统一重新打开一次，之后按各人的开关记住
      if (saved[TRADE_MARKET_RESET_KEY] === true) tradeMarketEnabled = saved[TRADE_MARKET_EN_KEY] !== false;
      else await chrome.storage.local.set({ [TRADE_MARKET_EN_KEY]: true, [TRADE_MARKET_RESET_KEY]: true });
      if (saved[PC_ENABLED_KEY] === false) pcEnabled = false;
      penEnabled = saved[PEN_ENABLED_KEY] != null ? saved[PEN_ENABLED_KEY] !== false : pcEnabled;
      penXpEtaEnabled = saved[PEN_XP_ETA_KEY] !== false;
      document.documentElement.dataset.spiderPenXpEta = penXpEtaEnabled ? '1' : '0';
      window.dispatchEvent(new CustomEvent('spider-pen-eta-toggle'));
      if (saved[PC_ITEMS_KEY] && typeof saved[PC_ITEMS_KEY] === 'object') pcFilterItems = saved[PC_ITEMS_KEY];
      if (saved[PEN_ITEMS_KEY] && typeof saved[PEN_ITEMS_KEY] === 'object') penFilterItems = saved[PEN_ITEMS_KEY];
      if (saved[BERRY_EFFECT_KEY] === false) berryEffectEnabled = false;
      if (saved[BATTLE_OPT_KEY] === false) battleOptEnabled = false;
      if (saved[FAMILY_CAUGHT_KEY] === false) familyCaughtEnabled = false;
      syncPcSwitchToPage(PC_TASTE_KEY, saved[PC_TASTE_KEY], true);
      syncPcSwitchToPage(PC_NO_SINGLE_KEY, saved[PC_NO_SINGLE_KEY], false);
      pcMerge = saved[PC_MERGE_KEY] !== false;
      const clampS = v => [1, 2, 3, 4, 5].includes(Number(v)) ? Number(v) : 1;
      const legacyBox = clampS(saved[MEGA_BOX_SCALE_KEY]);
      const legacyBattle = clampS(saved[MEGA_BATTLE_SCALE_KEY]);
      megaTeamScale = saved[MEGA_TEAM_SCALE_KEY] != null ? clampS(saved[MEGA_TEAM_SCALE_KEY]) : legacyBox;
      megaPcScale = saved[MEGA_PC_SCALE_KEY] != null ? clampS(saved[MEGA_PC_SCALE_KEY]) : legacyBox;
      megaAllyScale = saved[MEGA_ALLY_SCALE_KEY] != null ? clampS(saved[MEGA_ALLY_SCALE_KEY]) : legacyBattle;
      megaEnemyScale = saved[MEGA_ENEMY_SCALE_KEY] != null ? clampS(saved[MEGA_ENEMY_SCALE_KEY]) : legacyBattle;
      applyVisualSettings();
      if (typeof saved[TRADE_REGION_KEY] === 'string' && REGION_BY_KEY[saved[TRADE_REGION_KEY]]) {
        tradeRegion = saved[TRADE_REGION_KEY];
      }
      if (!pcEnabled) {
        syncPcFilterToPage('');
        syncPenFilterToPage('');
      } else {
        if (typeof saved[PC_FILTER_KEY] === 'string') syncPcFilterToPage(saved[PC_FILTER_KEY]);
        else { try { syncPcFilterToPage(localStorage.getItem(PC_FILTER_KEY) || ''); } catch {} }
        if (typeof saved[PEN_FILTER_KEY] === 'string') syncPenFilterToPage(saved[PEN_FILTER_KEY]);
        else { try { syncPenFilterToPage(localStorage.getItem(PEN_FILTER_KEY) || ''); } catch {} }
      }
      for (const [key, value] of Object.entries(saved)) {
        if (key.startsWith(FAV_PREFIX) && value === true) starred.add(key.slice(FAV_PREFIX.length));
      }
    } catch {}

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      let dirty = false;
      for (const [key, change] of Object.entries(changes)) {
        if (key === TRADE_ENABLED_KEY) { tradeEnabled = change.newValue !== false; dirty = true; }
        else if (key === TRADE_REGION_EN_KEY) { tradeRegionEnabled = change.newValue !== false; dirty = true; }
        else if (key === TRADE_FAV_EN_KEY) { tradeFavEnabled = change.newValue !== false; dirty = true; }
        else if (key === TRADE_HEAT_EN_KEY) { tradeHeatEnabled = change.newValue !== false; dirty = true; }
        else if (key === TRADE_MARKET_EN_KEY) { tradeMarketEnabled = change.newValue !== false; dirty = true; }
        else if (key === TRADE_VERDICT_EN_KEY) { tradeVerdictEnabled = change.newValue !== false; dirty = true; }
        else if (key === TRADE_UNCOLLECTED_EN_KEY) {
          tradeWantedUncollectedEnabled = change.newValue !== false;
          if (!tradeWantedUncollectedEnabled) tradeWantedUncollectedOnly = false;
          dirty = true;
        }
        else if (key === TRADE_FIRST_STAGE_EN_KEY) {
          tradeWantedFirstStageEnabled = change.newValue !== false;
          if (!tradeWantedFirstStageEnabled) tradeWantedFirstStageOnly = false;
          dirty = true;
        }
        else if (key === BERRY_EFFECT_KEY) { berryEffectEnabled = change.newValue !== false; applyVisualSettings(); }
        else if (key === BATTLE_OPT_KEY) { battleOptEnabled = change.newValue !== false; applyVisualSettings(); dirty = true; }
        else if (key === FAMILY_CAUGHT_KEY) { familyCaughtEnabled = change.newValue !== false; dirty = true; }
        else if (key === PC_TASTE_KEY) syncPcSwitchToPage(key, change.newValue, true);
        else if (key === PC_NO_SINGLE_KEY) syncPcSwitchToPage(key, change.newValue, false);
        else if (key === PC_MERGE_KEY) { pcMerge = change.newValue !== false; dirty = true; }
        else if (key === PEN_ENABLED_KEY) { penEnabled = change.newValue !== false; dirty = true; }
        else if (key === PEN_XP_ETA_KEY) {
          penXpEtaEnabled = change.newValue !== false;
          document.documentElement.dataset.spiderPenXpEta = penXpEtaEnabled ? '1' : '0';
          window.dispatchEvent(new CustomEvent('spider-pen-eta-toggle'));
        }
        else if (key === MEGA_TEAM_SCALE_KEY) { megaTeamScale = [1, 2, 3, 4, 5].includes(Number(change.newValue)) ? Number(change.newValue) : 1; applyVisualSettings(); dirty = true; }
        else if (key === MEGA_PC_SCALE_KEY) { megaPcScale = [1, 2, 3, 4, 5].includes(Number(change.newValue)) ? Number(change.newValue) : 1; applyVisualSettings(); dirty = true; }
        else if (key === MEGA_ALLY_SCALE_KEY) { megaAllyScale = [1, 2, 3, 4, 5].includes(Number(change.newValue)) ? Number(change.newValue) : 1; applyVisualSettings(); dirty = true; }
        else if (key === MEGA_ENEMY_SCALE_KEY) { megaEnemyScale = [1, 2, 3, 4, 5].includes(Number(change.newValue)) ? Number(change.newValue) : 1; applyVisualSettings(); dirty = true; }
        else if (key === PC_ENABLED_KEY) { pcEnabled = change.newValue !== false; if (!pcEnabled) { syncPcFilterToPage(''); syncPenFilterToPage(''); } dirty = true; }
        else if (key === PC_ITEMS_KEY) {
          pcFilterItems = change.newValue && typeof change.newValue === 'object' ? change.newValue : {};
          if (pcFilter && pcFilterItems[pcFilter] === false) {
            syncPcFilterToPage('');
            void chrome.storage.local.set({ [PC_FILTER_KEY]: '' }).catch(() => {});
          }
          updatePcBarButtons();
        }
        else if (key === PEN_ITEMS_KEY) {
          penFilterItems = change.newValue && typeof change.newValue === 'object' ? change.newValue : {};
          if (penFilter && penFilterItems[penFilter] === false) {
            syncPenFilterToPage('');
            void chrome.storage.local.set({ [PEN_FILTER_KEY]: '' }).catch(() => {});
          }
          updatePcBarButtons();
        }
        else if (key === TRADE_REGION_KEY) { tradeRegion = REGION_BY_KEY[change.newValue] ? change.newValue : ''; dirty = true; }
        else if (key === PC_FILTER_KEY) { syncPcFilterToPage(change.newValue || ''); }
        else if (key === PEN_FILTER_KEY) { syncPenFilterToPage(change.newValue || ''); }
        else if (key.startsWith(FAV_PREFIX)) {
          const id = key.slice(FAV_PREFIX.length);
          if (change.newValue === true) starred.add(id);
          else starred.delete(id);
          dirty = true;
        }
      }
      if (dirty) schedule();
    });

    setInterval(() => {
      if (!document.hidden && tradeEnabled && tradeVerdictEnabled &&
          tradeRoot?.querySelector(tradeOrderButtons)) schedule();
    }, 1000);
    setInterval(() => {
      if (!document.hidden && tradeEnabled && tradeMarketEnabled && tradeRoot?.isConnected &&
          !tradeRoot.closest('[hidden], [aria-hidden="true"]')) updateTradeMarket();
    }, 15000);
    marketSwipeLayout.addEventListener('change', () => {
      positionMarketHours(tradeMarketPanel?.querySelector('.spider-market-hours'));
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && tradeMarketEnabled) schedule();
    });
    window.addEventListener('storage', event => {
      if (event.key === 'gachamon-save-v1' && tradeRoot?.querySelector('.ot-mine')) schedule();
    });
    document.addEventListener('spider-pc-filter-counts', event => {
      if (event.detail && typeof event.detail === 'object') {
        pcCounts = event.detail;
        updatePcBarButtons();
      }
    });
    document.addEventListener('input', event => {
      if (!event.isComposing && event.target?.matches?.(receiveSearchSelector)) schedule();
    }, true);
    document.addEventListener('compositionend', event => {
      if (event.target?.matches?.(receiveSearchSelector)) schedule();
    }, true);

    schedule();
  }

  void start();
})();

// ==================== 宝可方块弹窗一键「吃满」按钮 ====================
(() => {
  'use strict';

  const QUICK_MAX_KEY = 'spiderPokeblockQuickMaxEnabled';
  let enabled = true;
  let activeKey = '';
  let stopRequested = false;

  const sleep = ms => new Promise(res => setTimeout(res, ms));

  function isSquareMaxed(sq) {
    if (!sq) return true;
    if (sq.disabled || sq.classList.contains('no')) return true;
    // 游戏把「最大」单独放在最后一个标签里，和口味名之间没有空格，要逐个标签比对
    return [...sq.querySelectorAll('*')].some(el => !el.children.length && /^(最大|max\.?|máx\.?|最高|최대)$/i.test((el.textContent || '').trim()));
  }

  function removeRow(modal) {
    const row = modal?.querySelector?.('.spider-pb-max-row');
    if (row) row.remove();
  }

  async function runFeedMax(modal, key) {
    if (activeKey) {
      if (activeKey === key) stopRequested = true;
      return;
    }
    activeKey = key;
    stopRequested = false;
    syncModal(modal);
    try {
      for (let i = 0; i < 60; i++) {
        if (stopRequested || !enabled || !modal.isConnected) break;
        const sq = modal.querySelector(`.gt-sqs .gt-sq[data-k="${key}"]`);
        if (!sq || sq.disabled || sq.classList.contains('no')) break;
        if (!sq.classList.contains('cur')) {
          sq.click();
          await sleep(25);
        }
        if (stopRequested || !modal.isConnected) break;
        const give = modal.querySelector('.gt-give');
        if (!give || give.disabled) break;
        give.click();
        await sleep(65);
      }
    } finally {
      activeKey = '';
      stopRequested = false;
      if (modal.isConnected) syncModal(modal);
    }
  }

  function syncModal(modal) {
    if (!modal || !modal.isConnected) return;
    const sqs = modal.querySelector('.gt-sqs');
    if (!enabled || !sqs || sqs.classList.contains('locked')) {
      removeRow(modal);
      return;
    }
    const items = [...sqs.querySelectorAll('.gt-sq[data-k]')];
    if (!items.length) {
      removeRow(modal);
      return;
    }
    let row = modal.querySelector('.spider-pb-max-row');
    const keysSig = items.map(el => el.dataset.k || '').join(',');
    if (!row || row.dataset.keys !== keysSig) {
      if (row) row.remove();
      row = document.createElement('div');
      row.className = 'spider-pb-max-row';
      row.dataset.keys = keysSig;
      row.style.gridTemplateColumns = `repeat(${items.length}, minmax(0, 1fr))`;
      for (const sq of items) {
        const k = sq.dataset.k || '';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'spider-pb-max-btn';
        btn.dataset.k = k;
        btn.textContent = '吃满';
        btn.addEventListener('click', e => {
          e.preventDefault();
          e.stopPropagation();
          void runFeedMax(modal, k);
        });
        row.appendChild(btn);
      }
      sqs.insertAdjacentElement('afterend', row);
    }
    for (const sq of items) {
      const k = sq.dataset.k || '';
      const btn = row.querySelector(`.spider-pb-max-btn[data-k="${k}"]`);
      if (!btn) continue;
      const runningThis = activeKey === k;
      const busyOther = !!activeKey && activeKey !== k;
      const blocked = !runningThis && (busyOther || isSquareMaxed(sq));
      btn.disabled = blocked;
      btn.classList.toggle('is-running', runningThis);
      btn.textContent = runningThis ? '停止' : '吃满';
    }
  }

  function syncAll() {
    const modals = document.querySelectorAll('.gt-modal');
    if (!modals.length) {
      if (activeKey) stopRequested = true;
      return;
    }
    for (const m of modals) syncModal(m);
  }

  let scheduled = false;
  function scheduleSync() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      syncAll();
    });
  }

  try {
    chrome.storage.local.get([QUICK_MAX_KEY]).then(saved => {
      enabled = saved?.[QUICK_MAX_KEY] !== false;
      scheduleSync();
    }).catch(() => {});
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !(QUICK_MAX_KEY in changes)) return;
      enabled = changes[QUICK_MAX_KEY].newValue !== false;
      if (!enabled && activeKey) stopRequested = true;
      scheduleSync();
    });
  } catch {}

  const root = document.getElementById('modal-root') || document.body || document.documentElement;
  if (root) {
    const mo = new MutationObserver(() => {
      if (document.querySelector('.gt-modal')) scheduleSync();
    });
    mo.observe(root, { childList: true, subtree: true });
  }
  scheduleSync();
})();
