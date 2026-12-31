(() => {
  'use strict';

  const PAGE_ENABLED_KEY = 'spiderFriendPageEnabled';
  const SHOW_ENABLED_KEY = 'spiderFriendShowEnabled';
  const PINS_KEY = 'spiderFriendPinnedUids';
  const BUTTON_CLASS = 'spider-friend-only-btn';
  const HIDE_CLASS = 'spider-friend-only-hidden';
  const EMPTY_CLASS = 'spider-friend-only-empty';
  const EVENT_EMPTY = '没有已标记为亲友的好友可借用。';
  const RAID_EMPTY = '没有已标记为亲友的好友助战。';
  const OBSERVE_OPTIONS = { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden'] };

  let pageEnabled = true;
  let showEnabled = true;
  let pins = new Set();
  let onlyFriends = false;
  let ready = false;
  let scheduled = false;
  let busy = false;

  function enabled() {
    return pageEnabled && showEnabled;
  }

  function normalizePins(value) {
    return new Set(Array.isArray(value) ? value.filter(uid => typeof uid === 'string' && uid) : []);
  }

  function createButton() {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chip btn small ghost ' + BUTTON_CLASS;
    button.textContent = '显示亲友';
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      if (!enabled()) return;
      onlyFriends = !onlyFriends;
      schedule();
    });
    return button;
  }

  function syncButton(button) {
    button.classList.toggle('on', onlyFriends);
    button.setAttribute('aria-pressed', String(onlyFriends));
    button.title = onlyFriends ? '取消筛选，显示全部好友助战' : '只显示已标记为亲友的好友助战';
  }

  function updateButton(container, before) {
    if (!container) return null;
    let button = container.querySelector(':scope > .' + BUTTON_CLASS);
    if (!button) {
      button = createButton();
      if (before && before.parentNode === container) container.insertBefore(button, before);
      else container.append(button);
    } else if (before && before.parentNode === container && button.nextElementSibling !== before) {
      container.insertBefore(button, before);
    }
    syncButton(button);
    return button;
  }

  function clearFiltered(root) {
    if (!root) return;
    for (const node of root.querySelectorAll('.' + HIDE_CLASS)) node.classList.remove(HIDE_CLASS);
    for (const node of root.querySelectorAll('.' + EMPTY_CLASS)) node.remove();
  }

  function setEmpty(root, text, show) {
    if (!root) return;
    let empty = root.querySelector(':scope > .' + EMPTY_CLASS);
    if (!show) {
      empty?.remove();
      return;
    }
    if (!empty) {
      empty = document.createElement('p');
      empty.className = 'pg-empty ' + EMPTY_CLASS;
      empty.textContent = text;
      root.append(empty);
    }
  }

  function processEventTeam() {
    const root = document.getElementById('evt-pick');
    if (!root) return;
    const filters = root.querySelector('.rp-search .pc-filters') || root.querySelector('.pc-filters');
    const lend = root.querySelector('#evt-lend');
    const seg = root.querySelector('#evt-seg');
    const active = !!(filters && lend && !lend.hidden && seg && !seg.hidden);

    if (filters && enabled() && active) {
      const before = filters.querySelector('#evt-shiny') || filters.querySelector('#evt-sf');
      updateButton(filters, before);
    } else {
      filters?.querySelector(':scope > .' + BUTTON_CLASS)?.remove();
    }
    if (!lend || !enabled() || !active || !onlyFriends) {
      clearFiltered(lend);
      return;
    }

    const cells = [...lend.querySelectorAll('.pc-cell[data-uid]')];
    for (const cell of cells) {
      const uid = cell.dataset.uid || '';
      const pinned = pins.size > 0 && [...pins].some(friendUid => uid.startsWith('f:' + friendUid + ':'));
      cell.classList.toggle(HIDE_CLASS, !pinned);
    }

    for (const grid of lend.querySelectorAll('.evt-lend-grid')) {
      const inGrid = [...grid.querySelectorAll('.pc-cell[data-uid]')];
      const kept = inGrid.some(cell => !cell.classList.contains(HIDE_CLASS));
      grid.classList.toggle(HIDE_CLASS, !kept);
      const level = grid.previousElementSibling;
      if (level?.classList.contains('evt-lend-lv')) level.classList.toggle(HIDE_CLASS, !kept);
    }

    const visible = cells.filter(cell => !cell.classList.contains(HIDE_CLASS)).length;
    setEmpty(lend, EVENT_EMPTY, cells.length > 0 && visible === 0);
  }

  function processRaidAlly() {
    const dialog = document.querySelector('#modal-root .dexcard-modal.raid-dlg');
    if (!dialog) return;
    const head = dialog.querySelector('.dc-head');
    const scroll = dialog.querySelector('.raid-scroll');
    const allies = [...dialog.querySelectorAll('.raid-allies .raid-pick[data-pick]')];

    if (head && enabled()) updateButton(head, head.querySelector('.dc-sum'));
    else head?.querySelector(':scope > .' + BUTTON_CLASS)?.remove();

    if (!scroll || !enabled() || !onlyFriends) {
      clearFiltered(scroll);
      return;
    }

    for (const ally of allies) {
      const pick = ally.dataset.pick || '';
      const pinned = pick.startsWith('f-') && pins.has(pick.slice(2));
      ally.classList.toggle(HIDE_CLASS, !pinned);
    }
    for (const section of scroll.querySelectorAll('.dc-sec')) {
      const picks = [...section.querySelectorAll('.raid-allies .raid-pick[data-pick]')];
      if (!picks.length) continue;
      section.classList.toggle(HIDE_CLASS, picks.every(ally => ally.classList.contains(HIDE_CLASS)));
    }

    const visible = allies.filter(ally => !ally.classList.contains(HIDE_CLASS)).length;
    setEmpty(scroll, RAID_EMPTY, allies.length > 0 && visible === 0);
  }

  function process() {
    if (!enabled()) {
      onlyFriends = false;
      for (const button of document.querySelectorAll('.' + BUTTON_CLASS)) button.remove();
      for (const node of document.querySelectorAll('.' + HIDE_CLASS)) node.classList.remove(HIDE_CLASS);
      for (const node of document.querySelectorAll('.' + EMPTY_CLASS)) node.remove();
      return;
    }
    processEventTeam();
    processRaidAlly();
  }

  const observer = new MutationObserver(schedule);

  function schedule() {
    if (scheduled || busy) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (!ready) return;
      busy = true;
      observer.disconnect();
      try {
        process();
      } finally {
        busy = false;
        observer.observe(document.documentElement, OBSERVE_OPTIONS);
      }
    });
  }

  function start() {
    chrome.storage.local.get([PAGE_ENABLED_KEY, SHOW_ENABLED_KEY, PINS_KEY]).then(saved => {
      pageEnabled = saved?.[PAGE_ENABLED_KEY] !== false;
      showEnabled = saved?.[SHOW_ENABLED_KEY] !== false;
      pins = normalizePins(saved?.[PINS_KEY]);
    }).catch(() => {}).finally(() => {
      ready = true;
      schedule();
    });
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    let dirty = false;
    if (PAGE_ENABLED_KEY in changes) {
      pageEnabled = changes[PAGE_ENABLED_KEY].newValue !== false;
      dirty = true;
    }
    if (SHOW_ENABLED_KEY in changes) {
      showEnabled = changes[SHOW_ENABLED_KEY].newValue !== false;
      dirty = true;
    }
    if (PINS_KEY in changes) {
      pins = normalizePins(changes[PINS_KEY].newValue);
      dirty = true;
    }
    if (dirty) schedule();
  });

  observer.observe(document.documentElement, OBSERVE_OPTIONS);
  start();
})();
