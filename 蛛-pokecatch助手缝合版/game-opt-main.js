(() => {
  'use strict';

  const KEYS = {
    skipFeed: 'spiderPenSkipFeedAnimEnabled',
    oldSprites: 'spiderPcRestoreOldSpritesEnabled',
  };
  const EVENT_NAME = 'spider-game-opt-change';
  const POKESPRITE_BASE = 'https://cdn.jsdelivr.net/gh/msikma/pokesprite@master/pokemon-gen8/';
  const ICON_RE = /(?:^|\/)assets\/pokemon\/(shiny\/)?(\d+)\.png(?:\?[^"' )]*)?$/i;

  const state = {
    skipFeed: readFlag(KEYS.skipFeed),
    oldSprites: readFlag(KEYS.oldSprites),
  };

  function readFlag(key) {
    try { return localStorage.getItem(key) === '1'; } catch { return false; }
  }

  // ==================== 1. 跳过培育屋喂果动画 ====================
  // 包装 window.PensionBerryFX（不触碰任何原生定时器函数）
  function createFastPensionBerryFX() {
    let idx = 0;
    let closed = false;
    let resolveDone;
    const finished = new Promise(res => { resolveDone = res; });
    const fx = {
      open: true,
      onclose: null,
      oneaten: null,
      finished,
      add() {
        if (!fx.open) return false;
        const cur = idx++;
        Promise.resolve().then(() => {
          try { fx.oneaten?.(cur); } catch {}
          if (!closed && cur === idx - 1) {
            closed = true;
            fx.open = false;
            try { fx.onclose?.(); } catch {}
            resolveDone();
          }
        });
        return true;
      },
    };
    return fx;
  }

  let origPensionBerryFX = typeof window.PensionBerryFX === 'function' ? window.PensionBerryFX : null;
  function wrappedPensionBerryFX(scene, walkers) {
    if (state.skipFeed) return createFastPensionBerryFX();
    return origPensionBerryFX ? origPensionBerryFX.call(this, scene, walkers) : createFastPensionBerryFX();
  }
  try {
    const desc = Object.getOwnPropertyDescriptor(window, 'PensionBerryFX');
    if (!desc || desc.configurable) {
      Object.defineProperty(window, 'PensionBerryFX', {
        configurable: true,
        enumerable: true,
        get() { return origPensionBerryFX ? wrappedPensionBerryFX : undefined; },
        set(fn) { origPensionBerryFX = typeof fn === 'function' ? fn : null; },
      });
    }
  } catch {}

  // ==================== 2. 还原原版立绘 / 图标与位置数据 ====================
  const oldBounds = window.__SPIDER_OLD_SPRITE_BOUNDS || {};
  const liveBoundsBackup = new Map();
  let boundsPatched = false;
  let origMonSrc = null;
  let uiHooked = false;
  let observer = null;
  const failedUrls = new Set();

  function slugForId(rawId) {
    const id = Number(rawId);
    if (!id) return null;
    try {
      const dex = window.Game?.DEX?.[id];
      const key = dex?.key || dex?.slug;
      if (typeof key === 'string' && key) {
        return key.toLowerCase().replace(/[^a-z0-9-]/g, '-');
      }
    } catch {}
    return null;
  }

  function oldIconUrlFor(rawId, shiny) {
    const slug = slugForId(rawId);
    if (!slug) return null;
    const url = `${POKESPRITE_BASE}${shiny ? 'shiny' : 'regular'}/${slug}.png`;
    return failedUrls.has(url) ? null : url;
  }

  function applyBounds(restoreOld) {
    const sb = window.SPRITE_BOUNDS;
    if (!sb || typeof sb !== 'object') return;
    if (restoreOld) {
      if (boundsPatched) return;
      for (const id of Object.keys(oldBounds)) {
        const arr = oldBounds[id];
        for (const k of [`assets/pokemon/${id}.png`, `assets/pokemon/shiny/${id}.png`]) {
          if (!liveBoundsBackup.has(k) && k in sb) liveBoundsBackup.set(k, sb[k]);
          try { sb[k] = arr; } catch {}
        }
      }
      boundsPatched = true;
    } else if (boundsPatched) {
      for (const [k, v] of liveBoundsBackup.entries()) {
        try { sb[k] = v; } catch {}
      }
      boundsPatched = false;
    }
  }

  function hookUI() {
    if (uiHooked) return;
    const ui = window.UI;
    if (!ui || typeof ui.monSrc !== 'function') return;
    origMonSrc = ui.monSrc;
    try {
      ui.monSrc = function (id, shiny) {
        const liveUrl = origMonSrc.call(this, id, shiny);
        if (!state.oldSprites) return liveUrl;
        return oldIconUrlFor(id, !!shiny) || liveUrl;
      };
      uiHooked = true;
    } catch {}
  }

  function patchImg(img) {
    if (!img || img.tagName !== 'IMG') return;
    const src = img.getAttribute('src') || '';
    if (state.oldSprites) {
      if (img.dataset.spiderOrigSrc) return;
      const m = src.match(ICON_RE);
      if (!m) return;
      const shiny = !!m[1];
      const id = m[2];
      const oldUrl = oldIconUrlFor(id, shiny);
      if (!oldUrl) return;
      img.dataset.spiderOrigSrc = src;
      const onErr = () => {
        failedUrls.add(oldUrl);
        if (img.dataset.spiderOrigSrc) {
          img.setAttribute('src', img.dataset.spiderOrigSrc);
          delete img.dataset.spiderOrigSrc;
        }
      };
      img.addEventListener('error', onErr, { once: true });
      img.setAttribute('src', oldUrl);
    } else if (img.dataset.spiderOrigSrc) {
      img.setAttribute('src', img.dataset.spiderOrigSrc);
      delete img.dataset.spiderOrigSrc;
    }
  }

  function scanTree(root) {
    if (!root) return;
    if (root.tagName === 'IMG') {
      patchImg(root);
      return;
    }
    if (typeof root.querySelectorAll !== 'function') return;
    const list = root.querySelectorAll(state.oldSprites ? 'img[src*="assets/pokemon/"]' : 'img[data-spider-orig-src]');
    for (const img of list) patchImg(img);
  }

  function ensureObserver() {
    if (observer || !document.body) return;
    observer = new MutationObserver(records => {
      if (!state.oldSprites) return;
      for (const rec of records) {
        if (rec.type === 'attributes' && rec.target.tagName === 'IMG') {
          patchImg(rec.target);
        } else if (rec.type === 'childList') {
          for (const node of rec.addedNodes) {
            if (node.nodeType === 1) scanTree(node);
          }
        }
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['src'],
    });
  }

  function applyOldSprites(triggerRender) {
    hookUI();
    applyBounds(state.oldSprites);
    if (document.body) {
      ensureObserver();
      scanTree(document.body);
    }
    if (triggerRender) {
      try {
        if (typeof window.UI?.renderPC === 'function') window.UI.renderPC();
        else if (typeof window.App?.render === 'function') window.App.render();
      } catch {}
    }
  }

  // 等待游戏加载完成自动挂载 SPRITE_BOUNDS / UI.monSrc
  let bootChecks = 0;
  function waitForGame() {
    hookUI();
    if (window.SPRITE_BOUNDS && window.UI?.monSrc && window.Game?.DEX) {
      if (state.oldSprites) applyOldSprites(false);
      return;
    }
    if (++bootChecks < 120) setTimeout(waitForGame, 250);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', waitForGame, { once: true });
  } else {
    waitForGame();
  }

  document.addEventListener(EVENT_NAME, ev => {
    const d = ev?.detail || {};
    const prevOld = state.oldSprites;
    if (typeof d.skipFeed === 'boolean') state.skipFeed = d.skipFeed;
    if (typeof d.oldSprites === 'boolean') state.oldSprites = d.oldSprites;
    if (state.oldSprites !== prevOld) applyOldSprites(true);
  });
})();
