(() => {
  'use strict';

  const PAGE_ENABLED_KEY = 'spiderFriendPageEnabled';
  const PIN_ENABLED_KEY = 'spiderFriendPinEnabled';
  const PINS_KEY = 'spiderFriendPinnedUids';
  const ROW_SELECTOR = '.fr-row.fr-tile[data-fr-open]';
  const ROW_CLASS = 'spider-friend-pin-row';
  const BUTTON_CLASS = 'spider-friend-pin';
  const HEART_PATTERN = [
    '.##...##.',
    '#########',
    '#########',
    '#########',
    '.#######.',
    '..#####..',
    '...###...',
    '....#....',
  ];

  function buildHeartSvg() {
    const filled = (x, y) => y >= 0 && y < HEART_PATTERN.length && x >= 0 && x < HEART_PATTERN[y].length && HEART_PATTERN[y][x] === '#';
    let solid = '';
    let outline = '';
    for (let y = 0; y < HEART_PATTERN.length; y++) {
      for (let x = 0; x < HEART_PATTERN[y].length; x++) {
        if (!filled(x, y)) continue;
        const rect = '<rect x="' + x + '" y="' + y + '" width="1" height="1"/>';
        solid += rect;
        if (!filled(x - 1, y) || !filled(x + 1, y) || !filled(x, y - 1) || !filled(x, y + 1)) outline += rect;
      }
    }
    return '<svg class="spider-friend-pin-icon" viewBox="0 0 9 8" width="36" height="32" aria-hidden="true" focusable="false" shape-rendering="crispEdges">' +
      '<g class="spider-heart-outline" fill="currentColor">' + outline + '</g>' +
      '<g class="spider-heart-solid">' +
        '<g fill="currentColor">' + solid + '</g>' +
        '<g fill="#d9ffe8"><rect x="1" y="1" width="1" height="1"/><rect x="2" y="1" width="1" height="1"/><rect x="1" y="2" width="1" height="1"/></g>' +
      '</g></svg>';
  }
  const HEART_SVG = buildHeartSvg();

  let pageEnabled = true;
  let pinEnabled = true;
  let pins = [];
  let ready = false;
  let scheduled = false;
  let observedRoot = null;

  function normalizePins(value) {
    if (!Array.isArray(value)) return [];
    return [...new Set(value.filter(uid => typeof uid === 'string' && uid))];
  }

  function enabled() {
    return pageEnabled && pinEnabled;
  }

  function readName(row) {
    const nm = row.querySelector('.fr-nm');
    if (!nm) return '好友';
    const clone = nm.cloneNode(true);
    for (const extra of clone.querySelectorAll('.fr-note-b, .fr-note')) extra.remove();
    return clone.textContent?.trim() || '好友';
  }

  function updateButton(button, row) {
    const uid = row.dataset.frOpen;
    const pressed = pins.includes(uid);
    const label = (pressed ? '取消亲友标记 ' : '标记为亲友 ') + readName(row);
    if (button.getAttribute('aria-pressed') !== String(pressed)) button.setAttribute('aria-pressed', String(pressed));
    if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
    if (button.title !== label) button.title = label;
  }

  function createButton() {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = BUTTON_CLASS;
    button.innerHTML = HEART_SVG;
    button.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      togglePin(button.closest(ROW_SELECTOR)?.dataset.frOpen);
    });
    return button;
  }

  function togglePin(uid) {
    if (!enabled() || !uid) return;
    if (pins.includes(uid)) pins = pins.filter(id => id !== uid);
    else pins = [uid, ...pins.filter(id => id !== uid)];
    void chrome.storage.local.set({ [PINS_KEY]: pins }).catch(() => {});
    schedule();
  }

  function moveRows(rows, sorted) {
    if (sorted.every((row, index) => row === rows[index])) return;
    const parent = rows[0]?.parentNode;
    if (!parent || rows.some(row => row.parentNode !== parent)) return;
    const marker = document.createComment('spider-friend-pin-anchor');
    parent.insertBefore(marker, rows[0]);
    try {
      for (const row of sorted) parent.insertBefore(row, marker);
    } finally {
      marker.remove();
    }
  }

  function process(root) {
    if (!root) return;
    // 「清理好友」照这份名单跳过亲友，标记关着、按钮没画出来时也一样
    const kin = JSON.stringify(pins);
    if (root.dataset.spiderKin !== kin) root.dataset.spiderKin = kin;
    const rows = [...root.querySelectorAll(ROW_SELECTOR)];
    if (!enabled()) {
      for (const button of root.querySelectorAll('.' + BUTTON_CLASS)) button.remove();
      for (const row of root.querySelectorAll('.' + ROW_CLASS)) row.classList.remove(ROW_CLASS);
      if (rows.length && rows.every(row => row.dataset.spiderFriendOrder)) {
        moveRows(rows, [...rows].sort((a, b) => Number(a.dataset.spiderFriendOrder) - Number(b.dataset.spiderFriendOrder)));
      }
      return;
    }
    if (!rows.length) return;

    let maxOrder = 0;
    for (const row of rows) {
      const order = Number(row.dataset.spiderFriendOrder) || 0;
      if (order > maxOrder) maxOrder = order;
    }
    for (const row of rows) {
      if (!row.dataset.spiderFriendOrder) row.dataset.spiderFriendOrder = String(++maxOrder);
      row.classList.add(ROW_CLASS);
      let button = row.querySelector(':scope > .' + BUTTON_CLASS);
      if (!button) {
        button = createButton();
        row.appendChild(button);
      }
      updateButton(button, row);
    }

    const ranks = new Map(pins.map((uid, index) => [uid, index]));
    const sorted = [...rows].sort((a, b) => {
      const ar = ranks.has(a.dataset.frOpen) ? ranks.get(a.dataset.frOpen) : Infinity;
      const br = ranks.has(b.dataset.frOpen) ? ranks.get(b.dataset.frOpen) : Infinity;
      if (ar !== br) return ar - br;
      return Number(a.dataset.spiderFriendOrder) - Number(b.dataset.spiderFriendOrder);
    });
    moveRows(rows, sorted);
  }

  const observer = new MutationObserver(schedule);
  let waitObserver = null;

  function ensureWaitObserver() {
    if (waitObserver) return;
    const host = document.body || document.documentElement;
    if (!host) return;
    waitObserver = new MutationObserver(() => {
      if (document.getElementById('friends-root')) {
        waitObserver.disconnect();
        waitObserver = null;
        schedule();
      }
    });
    waitObserver.observe(host, { childList: true, subtree: true });
  }

  function observeCurrentRoot() {
    const root = document.getElementById('friends-root');
    if (!root) {
      if (observedRoot) {
        observer.disconnect();
        observedRoot = null;
      }
      ensureWaitObserver();
      return null;
    }
    if (waitObserver) {
      waitObserver.disconnect();
      waitObserver = null;
    }
    if (root === observedRoot) return observedRoot;
    if (observedRoot) observer.disconnect();
    observedRoot = root;
    observer.observe(root, { childList: true, subtree: true });
    return root;
  }

  function schedule() {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (!ready) return;
      const root = observeCurrentRoot();
      if (!root) return;
      observer.disconnect();
      try {
        process(root);
      } finally {
        if (observedRoot && observedRoot.isConnected) {
          observer.observe(observedRoot, { childList: true, subtree: true });
        } else {
          observedRoot = null;
          ensureWaitObserver();
        }
      }
    });
  }

  function start() {
    chrome.storage.local.get([PAGE_ENABLED_KEY, PIN_ENABLED_KEY, PINS_KEY]).then(saved => {
      pageEnabled = saved?.[PAGE_ENABLED_KEY] !== false;
      pinEnabled = saved?.[PIN_ENABLED_KEY] !== false;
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
    if (PIN_ENABLED_KEY in changes) {
      pinEnabled = changes[PIN_ENABLED_KEY].newValue !== false;
      dirty = true;
    }
    if (PINS_KEY in changes) {
      pins = normalizePins(changes[PINS_KEY].newValue);
      dirty = true;
    }
    if (dirty) schedule();
  });

  start();
})();
