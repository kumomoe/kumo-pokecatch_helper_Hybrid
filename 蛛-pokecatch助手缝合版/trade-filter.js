(() => {
  'use strict';

  const FAV_PREFIX = 'shiny-favorite:';
  const PC_FILTER_KEY = 'spiderPcFilter';
  const PEN_FILTER_KEY = 'spiderPenFilter';
  const PC_ENABLED_KEY = 'spiderPcFilterEnabled';
  const PC_ITEMS_KEY = 'spiderPcFilterItems';
  const TRADE_ENABLED_KEY = 'spiderTradeFilterEnabled';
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
  let pcEnabled = true;
  let pcFilterItems = {};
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
  const receiveSearchSelector = '#ot-q';

  function baseDexId(rawId) {
    const n = Number(rawId);
    if (!Number.isFinite(n) || n <= 0) return 0;
    if (n >= 70000) return Math.floor((n - 70000) / 10);
    if (n >= 10000) return Math.floor(n / 100);
    return n;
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
  ];
  const PC_FILTER_KEYS = new Set(PC_FILTERS.map(f => f[0]));
  let pcCounts = {};

  function syncPcFilterToPage(next) {
    pcFilter = PC_FILTER_KEYS.has(next) ? next : '';
    try { localStorage.setItem(PC_FILTER_KEY, pcFilter); } catch {}
    document.dispatchEvent(new CustomEvent('spider-pc-filter-change'));
    updatePcBarButtons();
  }

  function syncPenFilterToPage(next) {
    penFilter = next === 'shiny-dup-family' ? 'shiny-dup-family' : '';
    try { localStorage.setItem(PEN_FILTER_KEY, penFilter); } catch {}
    document.dispatchEvent(new CustomEvent('spider-pc-filter-change'));
    updatePcBarButtons();
  }

  function updatePcBarButtons() {
    if (!pcBar) return;
    const isPen = pcBar.dataset.context === 'pension';
    const current = isPen ? penFilter : pcFilter;
    let visibleCount = 0;
    for (const btn of pcBar.querySelectorAll('.spider-pc-filter-btn')) {
      const key = btn.dataset.filter;
      const hidden = !isPen && pcFilterItems[key] === false;
      btn.hidden = hidden;
      if (!hidden) visibleCount++;
      btn.setAttribute('aria-pressed', String(key === current));
      const badge = btn.querySelector('.spider-pc-count');
      if (badge && Object.prototype.hasOwnProperty.call(pcCounts, key)) {
        badge.textContent = String(pcCounts[key]);
      }
    }
    pcBar.hidden = !isPen && visibleCount === 0;
  }

  function ensurePcFilterBar() {
    if (!pcEnabled) {
      pcBar?.remove();
      pcBar = null;
      if (pcFilter) syncPcFilterToPage('');
      if (penFilter) syncPenFilterToPage('');
      return;
    }
    const sticky = document.querySelector('.pc-sticky');
    if (!sticky) return;
    const isPen = sticky.nextElementSibling?.id === 'pen-grid' || !!sticky.closest('#screen-pension');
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
      tip.dataset.tip = '按进化家族统计：筛选出你持有 2 只及以上异色个体的整个进化家族（例如同时拥有闪光皮卡丘与闪光雷丘时，两只都会被筛出）';
      btn.append(txt, tip);
      btn.addEventListener('click', () => {
        const next = penFilter === 'shiny-dup-family' ? '' : 'shiny-dup-family';
        syncPenFilterToPage(next);
        void chrome.storage.local.set({ [PEN_FILTER_KEY]: next }).catch(() => {});
      });
      bar.append(btn);
    } else {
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
          const next = pcFilter === key ? '' : key;
          syncPcFilterToPage(next);
          void chrome.storage.local.set({ [PC_FILTER_KEY]: next }).catch(() => {});
        });
        bar.append(btn);
      }
    }
    sticky.append(bar);
    pcBar = bar;
    updatePcBarButtons();
    if (!isPen) document.dispatchEvent(new CustomEvent('spider-pc-filter-counts-request'));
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
      anchor.before(bar);
      regionBar = bar;
    }
    for (const btn of regionBar.querySelectorAll('button')) {
      btn.setAttribute('aria-pressed', String(btn.dataset.region === tradeRegion));
    }
  }

  function updateMissing(grid, listed) {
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
    const key = JSON.stringify([search, tradeRegion, limit, [...listed].sort(), [...starred].sort()]);
    if (key === missingKey) return;
    missingKey = key;
    const query = search.trim().toLowerCase().replace(/^#/, '').replace(/\s+/g, '-');
    const speciesList = typeof pcShinySpecies !== 'undefined' ? pcShinySpecies : [];
    const options = speciesList.filter(([id, name, slug]) =>
      !listed.has(id) &&
      inRegion(id, tradeRegion) &&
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

  function updateGrid() {
    ensurePcFilterBar();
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
    for (const row of rows) {
      const id = row.dataset.speciesId;
      updateStar(row.lastElementChild, id);
      row.hidden = !inRegion(id, tradeRegion);
    }
    const sorted = [...rows].sort((a, b) =>
      Number(starred.has(b.dataset.speciesId)) - Number(starred.has(a.dataset.speciesId)) ||
      positions.get(a) - positions.get(b)
    );
    for (let index = 0; index < sorted.length; index++) {
      if (grid.children[index] !== sorted[index]) grid.insertBefore(sorted[index], grid.children[index] ?? null);
    }
    syncFromGame();
    updateMissing(grid, new Set(rows.map(row => row.dataset.speciesId)));
  }

  const observer = new MutationObserver(schedule);
  function schedule() {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      observer.disconnect();
      try {
        if (!tradeRoot || !tradeRoot.isConnected) tradeRoot = document.querySelector('#trade-root');
        updateGrid();
      } finally {
        observer.observe(document.documentElement, { childList: true, subtree: true });
      }
    });
  }

  async function start() {
    try {
      const saved = await chrome.storage.local.get(null);
      if (saved[TRADE_ENABLED_KEY] === false) tradeEnabled = false;
      if (saved[PC_ENABLED_KEY] === false) pcEnabled = false;
      if (saved[PC_ITEMS_KEY] && typeof saved[PC_ITEMS_KEY] === 'object') pcFilterItems = saved[PC_ITEMS_KEY];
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
        else if (key === PC_ENABLED_KEY) { pcEnabled = change.newValue !== false; if (!pcEnabled) { syncPcFilterToPage(''); syncPenFilterToPage(''); } dirty = true; }
        else if (key === PC_ITEMS_KEY) {
          pcFilterItems = change.newValue && typeof change.newValue === 'object' ? change.newValue : {};
          if (pcFilter && pcFilterItems[pcFilter] === false) {
            syncPcFilterToPage('');
            void chrome.storage.local.set({ [PC_FILTER_KEY]: '' }).catch(() => {});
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
