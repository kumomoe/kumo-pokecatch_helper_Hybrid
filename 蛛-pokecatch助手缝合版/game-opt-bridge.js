(() => {
  'use strict';

  const KEYS = {
    skipFeed: 'spiderPenSkipFeedAnimEnabled',
    oldSprites: 'spiderPcRestoreOldSpritesEnabled',
  };
  const EVENT_NAME = 'spider-game-opt-change';

  function push(state) {
    const detail = {
      skipFeed: state.skipFeed === true,
      oldSprites: state.oldSprites === true,
    };
    try {
      localStorage.setItem(KEYS.skipFeed, detail.skipFeed ? '1' : '0');
      localStorage.setItem(KEYS.oldSprites, detail.oldSprites ? '1' : '0');
    } catch {}
    try {
      document.dispatchEvent(new CustomEvent(EVENT_NAME, { detail }));
    } catch {}
  }

  let current = { skipFeed: false, oldSprites: false };
  try {
    chrome.storage.local.get(Object.values(KEYS)).then(saved => {
      current = {
        skipFeed: saved?.[KEYS.skipFeed] === true,
        oldSprites: saved?.[KEYS.oldSprites] === true,
      };
      push(current);
    }).catch(() => {});
  } catch {}

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      let dirty = false;
      if (KEYS.skipFeed in changes) {
        current.skipFeed = changes[KEYS.skipFeed].newValue === true;
        dirty = true;
      }
      if (KEYS.oldSprites in changes) {
        current.oldSprites = changes[KEYS.oldSprites].newValue === true;
        dirty = true;
      }
      if (dirty) push(current);
    });
  } catch {}
})();
