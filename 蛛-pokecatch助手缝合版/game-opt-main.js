(() => {
  'use strict';

  const KEYS = {
    skipFeed: 'spiderPenSkipFeedAnimEnabled',
    oldSprites: 'spiderPcRestoreOldSpritesEnabled',
    oldSpritesCustom: 'spiderPcOldSpritesCustomEnabled',
    oldSpritesExclude: 'spiderPcOldSpritesExcludeIds',
  };
  const EVENT_NAME = 'spider-game-opt-change';
  const POKESPRITE_BASE = 'https://cdn.jsdelivr.net/gh/msikma/pokesprite@master/pokemon-gen8/';
  const ICON_RE = /(?:^|\/)assets\/pokemon\/(shiny\/)?(\d+)\.png(?:\?[^"' )]*)?$/i;

  const SLUG_ALIAS = {
    'deoxys-normal': 'deoxys',
    'wormadam-plant': 'wormadam',
    'giratina-altered': 'giratina',
    'shaymin-land': 'shaymin',
    'basculin-red-striped': 'basculin',
    'darmanitan-standard': 'darmanitan',
    'tornadus-incarnate': 'tornadus',
    'thundurus-incarnate': 'thundurus',
    'landorus-incarnate': 'landorus',
    'keldeo-ordinary': 'keldeo',
    'meloetta-aria': 'meloetta',
    'meowstic-male': 'meowstic',
    'aegislash-shield': 'aegislash',
    'pumpkaboo-average': 'pumpkaboo',
    'gourgeist-average': 'gourgeist',
    'zygarde-50': 'zygarde',
    'hoopa-confined': 'hoopa',
    'nidoranf': 'nidoran-f',
    'nidoranm': 'nidoran-m',
    'mrmime': 'mr-mime',
    'mimejr': 'mime-jr',
    'hooh': 'ho-oh',
    'porygonz': 'porygon-z',
    'flabebe': 'flabebe',
  };

  function readText(key) {
    try { return localStorage.getItem(key) || ''; } catch { return ''; }
  }

  function parseExcludeSet(raw) {
    const set = new Set();
    for (const part of String(raw || '').split(/[\s,，、;；]+/)) {
      const n = Number(part.trim());
      if (Number.isInteger(n) && n > 0) set.add(String(n));
    }
    return set;
  }

  const state = {
    skipFeed: readFlag(KEYS.skipFeed),
    oldSprites: readFlag(KEYS.oldSprites),
    oldSpritesCustom: readFlag(KEYS.oldSpritesCustom),
    oldSpritesExclude: readText(KEYS.oldSpritesExclude),
  };
  let excludedSet = parseExcludeSet(state.oldSpritesExclude);

  function isExcludedId(id) {
    return state.oldSpritesCustom && excludedSet.has(String(id));
  }

  function readFlag(key) {
    try { return localStorage.getItem(key) === '1'; } catch { return false; }
  }

  function getNS() {
    return window.__SPIDER_ROAD_NS__ || null;
  }

  // ==================== 1. 跳过培育屋喂果动画 ====================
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
  window.__SPIDER_FAST_PENSION_FX__ = createFastPensionBerryFX;

  // ==================== 2. 还原原版立绘 / 图标与像素级精准位置 ====================
  const oldBounds = window.__SPIDER_OLD_SPRITE_BOUNDS || {};
  const liveBoundsBackup = new Map();
  const liveBboxBackup = new Map();
  const measuredBounds = new Map(); // id -> [x0, y0, x1, y1]
  let boundsPatched = false;
  let observer = null;
  const failedUrls = new Set();
  const slugCache = new Map();
  let formSlugLoaded = false;
  let measureCtx = null;

  function getMeasureCtx() {
    if (measureCtx !== null) return measureCtx;
    try {
      const c = document.createElement('canvas');
      c.width = 68;
      c.height = 56;
      measureCtx = c.getContext('2d', { willReadFrequently: true }) || false;
    } catch {
      measureCtx = false;
    }
    return measureCtx;
  }

  function boundsToBox(arr) {
    return {
      cx: (arr[0] + arr[2]) / 2,
      cy: (arr[1] + arr[3]) / 2,
      x0: arr[0],
      x1: arr[2],
      y0: arr[1],
      y1: arr[3],
    };
  }

  function getEffectiveOldBounds(id) {
    const key = String(id);
    return measuredBounds.get(key) || oldBounds[key] || null;
  }

  function measureLoadedIcon(img, id) {
    const key = String(id);
    if (measuredBounds.has(key)) return;
    const ctx = getMeasureCtx();
    if (!ctx) return;
    try {
      const w = img.naturalWidth || 68;
      const h = img.naturalHeight || 56;
      if (w !== 68 || h !== 56) return;
      ctx.clearRect(0, 0, 68, 56);
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, 68, 56).data;
      let x0 = 68, x1 = 0, y0 = 56, y1 = 0;
      for (let y = 0; y < 56; y++) {
        for (let x = 0; x < 68; x++) {
          if (data[(y * 68 + x) * 4 + 3] > 10) {
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          }
        }
      }
      if (x1 >= x0 && y1 >= y0) {
        const arr = [x0, y0, x1, y1];
        measuredBounds.set(key, arr);
        if (state.oldSprites) {
          applySingleBound(key, arr);
          refreshIconsForId(key);
        }
      }
    } catch {}
  }

  function applySingleBound(id, arr) {
    const ns = getNS();
    const sb = ns?.SPRITE_BOUNDS || window.SPRITE_BOUNDS;
    const bbox = ns?.UI?.BBOX;
    if (sb) {
      for (const k of [`assets/pokemon/${id}.png`, `assets/pokemon/shiny/${id}.png`]) {
        if (!liveBoundsBackup.has(k) && k in sb) liveBoundsBackup.set(k, sb[k]);
        try { sb[k] = arr; } catch {}
      }
    }
    if (bbox) {
      const numId = Number(id);
      if (!liveBboxBackup.has(numId) && numId in bbox) liveBboxBackup.set(numId, bbox[numId]);
      try { bbox[numId] = boundsToBox(arr); } catch {}
    }
  }

  function loadFormSlugs(ns) {
    if (formSlugLoaded || !ns) return;
    const list = ns.FORMS?.LIST;
    if (Array.isArray(list) && list.length) {
      for (const f of list) {
        if (f && f.id != null && typeof f.slug === 'string' && f.slug) {
          slugCache.set(Number(f.id), normalizeSlug(f.slug));
        }
      }
      formSlugLoaded = true;
    }
  }

  function normalizeSlug(raw) {
    const s = String(raw || '').toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
    return SLUG_ALIAS[s] || s;
  }

  function slugForId(rawId) {
    const id = Number(rawId);
    if (!id) return null;
    if (slugCache.has(id)) return slugCache.get(id);
    const ns = getNS();
    if (!ns) return null;
    loadFormSlugs(ns);
    if (slugCache.has(id)) return slugCache.get(id);
    try {
      const dex = ns.Game?.DEX?.[id];
      const key = dex?.slug || dex?.key;
      if (typeof key === 'string' && key) {
        const slug = normalizeSlug(key);
        slugCache.set(id, slug);
        return slug;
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

  function restoreSingleBound(id) {
    const ns = getNS();
    const sb = ns?.SPRITE_BOUNDS || window.SPRITE_BOUNDS;
    const bbox = ns?.UI?.BBOX;
    if (sb) {
      for (const k of [`assets/pokemon/${id}.png`, `assets/pokemon/shiny/${id}.png`]) {
        if (liveBoundsBackup.has(k)) {
          try { sb[k] = liveBoundsBackup.get(k); } catch {}
        }
      }
    }
    if (bbox) {
      const numId = Number(id);
      if (liveBboxBackup.has(numId)) {
        try { bbox[numId] = liveBboxBackup.get(numId); } catch {}
      }
    }
  }

  function applyBounds(restoreOld) {
    const ns = getNS();
    const sb = ns?.SPRITE_BOUNDS || window.SPRITE_BOUNDS;
    const bbox = ns?.UI?.BBOX;
    if (!sb || typeof sb !== 'object') return;
    if (restoreOld) {
      for (const id of Object.keys(oldBounds)) {
        if (isExcludedId(id)) {
          restoreSingleBound(id);
        } else {
          const arr = measuredBounds.get(id) || oldBounds[id];
          applySingleBound(id, arr);
        }
      }
      for (const [id, arr] of measuredBounds.entries()) {
        if (isExcludedId(id)) restoreSingleBound(id);
        else applySingleBound(id, arr);
      }
      boundsPatched = true;
    } else if (boundsPatched) {
      for (const [k, v] of liveBoundsBackup.entries()) {
        try { sb[k] = v; } catch {}
      }
      if (bbox) {
        for (const [numId, v] of liveBboxBackup.entries()) {
          try { bbox[numId] = v; } catch {}
        }
      }
      boundsPatched = false;
    }
  }

  function applyImgTransform(img, id, restoreOld) {
    if (restoreOld) {
      const arr = getEffectiveOldBounds(id);
      if (!arr) return;
      const k = Number(img.dataset.k);
      if (!Number.isFinite(k) || k <= 0) return;
      if (img.dataset.spiderOrigTransform == null) {
        img.dataset.spiderOrigTransform = img.style.transform || '';
      }
      const cx = (arr[0] + arr[2]) / 2;
      const cy = (arr[1] + arr[3]) / 2;
      const dx = Math.round(34 - cx) * k;
      const dy = Math.round(28 - cy) * k;
      const orig = img.dataset.spiderOrigTransform;
      const m = orig.match(/translate\([^)]*\)/);
      img.style.transform = m
        ? orig.replace(m[0], `translate(${dx}px, ${dy}px)`)
        : `translate(${dx}px, ${dy}px)`;
    } else if (img.dataset.spiderOrigTransform != null) {
      img.style.transform = img.dataset.spiderOrigTransform;
      delete img.dataset.spiderOrigTransform;
    }
  }

  function refreshIconsForId(id) {
    if (!document.body) return;
    const list = document.body.querySelectorAll(`img[data-spider-mon-id="${id}"]`);
    for (const img of list) applyImgTransform(img, id, state.oldSprites);
  }

  function patchImg(img) {
    if (!img || img.tagName !== 'IMG') return;
    const src = img.getAttribute('src') || '';
    if (state.oldSprites) {
      if (img.dataset.spiderOrigSrc) {
        const existingId = img.dataset.spiderMonId;
        if (existingId && isExcludedId(existingId)) {
          img.setAttribute('src', img.dataset.spiderOrigSrc);
          delete img.dataset.spiderOrigSrc;
          applyImgTransform(img, existingId, false);
          delete img.dataset.spiderMonId;
          return;
        }
        if (existingId) applyImgTransform(img, existingId, true);
        return;
      }
      const m = src.match(ICON_RE);
      if (!m) return;
      const shiny = !!m[1];
      const id = m[2];
      if (isExcludedId(id)) return;
      const oldUrl = oldIconUrlFor(id, shiny);
      if (!oldUrl) return;
      img.dataset.spiderOrigSrc = src;
      img.dataset.spiderMonId = id;
      applyImgTransform(img, id, true);
      if (!img.crossOrigin) img.crossOrigin = 'anonymous';
      const onLoad = () => {
        if (state.oldSprites && !isExcludedId(id) && img.dataset.spiderMonId === id) {
          measureLoadedIcon(img, id);
        }
      };
      const onErr = () => {
        failedUrls.add(oldUrl);
        if (img.dataset.spiderOrigSrc) {
          img.setAttribute('src', img.dataset.spiderOrigSrc);
          delete img.dataset.spiderOrigSrc;
        }
        applyImgTransform(img, id, false);
        delete img.dataset.spiderMonId;
      };
      img.addEventListener('load', onLoad, { once: true });
      img.addEventListener('error', onErr, { once: true });
      img.setAttribute('src', oldUrl);
    } else if (img.dataset.spiderOrigSrc) {
      const id = img.dataset.spiderMonId;
      img.setAttribute('src', img.dataset.spiderOrigSrc);
      delete img.dataset.spiderOrigSrc;
      if (id) applyImgTransform(img, id, false);
      delete img.dataset.spiderMonId;
    }
  }

  function scanTree(root) {
    if (!root) return;
    if (root.tagName === 'IMG') {
      patchImg(root);
      return;
    }
    if (typeof root.querySelectorAll !== 'function') return;
    const list = root.querySelectorAll('img[src*="assets/pokemon/"], img[data-spider-orig-src]');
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

  function applyOldSprites() {
    applyBounds(state.oldSprites);
    if (document.body) {
      ensureObserver();
      scanTree(document.body);
    }
  }

  let bootChecks = 0;
  function waitForGame() {
    const ns = getNS();
    if (ns?.Game?.DEX) {
      loadFormSlugs(ns);
      if (state.oldSprites) applyOldSprites();
      return;
    }
    if (++bootChecks < 160) setTimeout(waitForGame, 250);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', waitForGame, { once: true });
  } else {
    waitForGame();
  }

  document.addEventListener(EVENT_NAME, ev => {
    const d = ev?.detail || {};
    const prevOld = state.oldSprites;
    const prevCustom = state.oldSpritesCustom;
    const prevExclude = state.oldSpritesExclude;
    if (typeof d.skipFeed === 'boolean') state.skipFeed = d.skipFeed;
    if (typeof d.oldSprites === 'boolean') state.oldSprites = d.oldSprites;
    if (typeof d.oldSpritesCustom === 'boolean') state.oldSpritesCustom = d.oldSpritesCustom;
    if (typeof d.oldSpritesExclude === 'string') {
      state.oldSpritesExclude = d.oldSpritesExclude;
      excludedSet = parseExcludeSet(state.oldSpritesExclude);
    }
    if (state.oldSprites !== prevOld || state.oldSpritesCustom !== prevCustom || state.oldSpritesExclude !== prevExclude) {
      applyOldSprites();
    }
  });
})();
