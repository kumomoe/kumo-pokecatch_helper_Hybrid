(() => {
  'use strict';

  const KEYS = {
    skipFeed: 'spiderPenSkipFeedAnimEnabled',
    oldSprites: 'spiderPcRestoreOldSpritesEnabled',
    oldSpritesCustom: 'spiderPcOldSpritesCustomEnabled',
    oldSpritesExclude: 'spiderPcOldSpritesExcludeIds',
  };
  const EVENT_NAME = 'spider-game-opt-change';

  function push(state) {
    const detail = {
      skipFeed: state.skipFeed === true,
      oldSprites: state.oldSprites === true,
      oldSpritesCustom: state.oldSpritesCustom === true,
      oldSpritesExclude: typeof state.oldSpritesExclude === 'string' ? state.oldSpritesExclude : '',
    };
    try {
      localStorage.setItem(KEYS.skipFeed, detail.skipFeed ? '1' : '0');
      localStorage.setItem(KEYS.oldSprites, detail.oldSprites ? '1' : '0');
      localStorage.setItem(KEYS.oldSpritesCustom, detail.oldSpritesCustom ? '1' : '0');
      localStorage.setItem(KEYS.oldSpritesExclude, detail.oldSpritesExclude);
    } catch {}
    try {
      document.dispatchEvent(new CustomEvent(EVENT_NAME, { detail }));
    } catch {}
  }

  let current = { skipFeed: false, oldSprites: false, oldSpritesCustom: false, oldSpritesExclude: '' };
  try {
    chrome.storage.local.get(Object.values(KEYS)).then(saved => {
      current = {
        skipFeed: saved?.[KEYS.skipFeed] === true,
        oldSprites: saved?.[KEYS.oldSprites] === true,
        oldSpritesCustom: saved?.[KEYS.oldSpritesCustom] === true,
        oldSpritesExclude: typeof saved?.[KEYS.oldSpritesExclude] === 'string' ? saved[KEYS.oldSpritesExclude] : '',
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
      if (KEYS.oldSpritesCustom in changes) {
        current.oldSpritesCustom = changes[KEYS.oldSpritesCustom].newValue === true;
        dirty = true;
      }
      if (KEYS.oldSpritesExclude in changes) {
        current.oldSpritesExclude = typeof changes[KEYS.oldSpritesExclude].newValue === 'string' ? changes[KEYS.oldSpritesExclude].newValue : '';
        dirty = true;
      }
      if (dirty) push(current);
    });
  } catch {}
})();
