(() => {
  'use strict';

  const ENABLED_KEY = 'spiderPcBaseSortEnabled';
  const PAGE_KEY = 'spiderPcBaseSortEnabled';
  const EVENT_NAME = 'spider-pc-base-sort-change';

  function apply(value) {
    const on = value !== false;
    try {
      localStorage.setItem(PAGE_KEY, on ? '1' : '0');
    } catch {}
    try {
      document.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: { enabled: on } }));
    } catch {}
  }

  try {
    chrome.storage.local.get([ENABLED_KEY]).then(saved => {
      apply(saved?.[ENABLED_KEY]);
    }).catch(() => {});
  } catch {}

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[ENABLED_KEY]) return;
      apply(changes[ENABLED_KEY].newValue);
    });
  } catch {}
})();
