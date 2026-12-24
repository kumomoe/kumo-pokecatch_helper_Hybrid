(() => {
  'use strict';

  const KEYS = {
    skipFeed: 'spiderPenSkipFeedAnimEnabled',
    oldSprites: 'spiderPcRestoreOldSpritesEnabled',
  };
  const EVENT_NAME = 'spider-game-opt-change';
  const POKESPRITE_BASE = 'https://cdn.jsdelivr.net/gh/msikma/pokesprite@master/pokemon-gen8/';
  const ICON_RE = /(?:^|\/)assets\/pokemon\/(shiny\/)?(\d+)\.png(?:\?[^"' )]*)?$/i;

  // PokéSprite 文件名与游戏 DEX key 的少数差异映射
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

  const state = {
    skipFeed: readFlag(KEYS.skipFeed),
    oldSprites: readFlag(KEYS.oldSprites),
  };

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

  // ==================== 2. 还原原版立绘 / 图标与位置数据 ====================
  const oldBounds = window.__SPIDER_OLD_SPRITE_BOUNDS || {};
  const liveBoundsBackup = new Map();
  let boundsPatched = false;
  let observer = null;
  const failedUrls = new Set();
  const slugCache = new Map();
  let formSlugLoaded = false;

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

  function applyBounds(restoreOld) {
    const ns = getNS();
    const sb = ns?.SPRITE_BOUNDS || window.SPRITE_BOUNDS;
    const bbox = ns?.UI?.BBOX;
    if (!sb || typeof sb !== 'object') return;
    if (restoreOld) {
      if (boundsPatched) return;
      for (const id of Object.keys(oldBounds)) {
        const arr = oldBounds[id];
        for (const k of [`assets/pokemon/${id}.png`, `assets/pokemon/shiny/${id}.png`]) {
          if (!liveBoundsBackup.has(k) && k in sb) liveBoundsBackup.set(k, sb[k]);
          try { sb[k] = arr; } catch {}
        }
        if (bbox && id in bbox) {
          try { delete bbox[id]; } catch {}
        }
      }
      boundsPatched = true;
    } else if (boundsPatched) {
      for (const [k, v] of liveBoundsBackup.entries()) {
        try { sb[k] = v; } catch {}
      }
      if (bbox) {
        for (const id of Object.keys(oldBounds)) {
          if (id in bbox) {
            try { delete bbox[id]; } catch {}
          }
        }
      }
      boundsPatched = false;
    }
  }

  function patchImgTransform(img, id, restoreOld) {
    const oldArr = oldBounds[String(id)];
    const liveArr = liveBoundsBackup.get(`assets/pokemon/${id}.png`);
    if (!oldArr || !liveArr) return;
    if (restoreOld) {
      const tr = img.style.transform || '';
      const m = tr.match(/translate\(\s*(-?\d+(?:\.\d+)?)px\s*,\s*(-?\d+(?:\.\d+)?)px\s*\)/);
      if (!m) return;
      if (img.dataset.spiderOrigTransform == null) {
        img.dataset.spiderOrigTransform = tr;
      }
      const liveCx = (liveArr[0] + liveArr[2]) / 2;
      const liveCy = (liveArr[1] + liveArr[3]) / 2;
      const oldCx = (oldArr[0] + oldArr[2]) / 2;
      const oldCy = (oldArr[1] + oldArr[3]) / 2;
      const liveDx = Math.round(34 - liveCx);
      const liveDy = Math.round(28 - liveCy);
      let scale = 1;
      if (liveDx !== 0) scale = Math.round(Number(m[1]) / liveDx) || 1;
      else if (liveDy !== 0) scale = Math.round(Number(m[2]) / liveDy) || 1;
      const newX = Math.round(34 - oldCx) * scale;
      const newY = Math.round(28 - oldCy) * scale;
      img.style.transform = tr.replace(m[0], `translate(${newX}px, ${newY}px)`);
    } else if (img.dataset.spiderOrigTransform != null) {
      img.style.transform = img.dataset.spiderOrigTransform;
      delete img.dataset.spiderOrigTransform;
    }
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
      img.dataset.spiderMonId = id;
      patchImgTransform(img, id, true);
      const onErr = () => {
        failedUrls.add(oldUrl);
        if (img.dataset.spiderOrigSrc) {
          img.setAttribute('src', img.dataset.spiderOrigSrc);
          delete img.dataset.spiderOrigSrc;
        }
        patchImgTransform(img, id, false);
        delete img.dataset.spiderMonId;
      };
      img.addEventListener('error', onErr, { once: true });
      img.setAttribute('src', oldUrl);
    } else if (img.dataset.spiderOrigSrc) {
      const id = img.dataset.spiderMonId;
      img.setAttribute('src', img.dataset.spiderOrigSrc);
      delete img.dataset.spiderOrigSrc;
      if (id) patchImgTransform(img, id, false);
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
    if (typeof d.skipFeed === 'boolean') state.skipFeed = d.skipFeed;
    if (typeof d.oldSprites === 'boolean') state.oldSprites = d.oldSprites;
    if (state.oldSprites !== prevOld) applyOldSprites();
  });
})();
