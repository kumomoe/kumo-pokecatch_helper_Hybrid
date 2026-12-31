// 还原原版立绘：把游戏的精灵小图标换成 v0.6.29 改版前的样子，并按旧版的位置摆放。
// 旧图标随插件打包在 data/old-sprites.bin（来源：msikma/pokesprite，68×56），不联网；
// 游戏从 v0.6.33 起只允许加载自己域名的图片，在线图标会被浏览器拦下。
(() => {
  'use strict';

  const KEYS = {
    on: 'spiderPcRestoreOldSpritesEnabled',
    custom: 'spiderPcOldSpritesCustomEnabled',
    exclude: 'spiderPcOldSpritesExcludeIds',
  };
  const ICON = /(?:^|\/)assets\/pokemon\/(shiny\/)?(\d+)\.png(?:\?[^"' )]*)?$/i;
  const SELECTOR = 'img[src*="assets/pokemon/"]';
  const bounds = globalThis.__SPIDER_OLD_SPRITE_BOUNDS || {};
  const changed = new Map(); // 已替换的图片 → 原来的地址与位置
  const urls = new Map();
  let pack = null, loading = null, enabled = false, kept = new Set(), observer = null;

  function parseIds(text) {
    return new Set(String(text || '').split(/[\s,，、;；]+/).filter(part => /^\d+$/.test(part)).map(part => String(Number(part))));
  }

  // 文件格式：4 字节目录长度，JSON 目录 {icons:{编号:[普通起点,长度,闪光起点,长度]}}，然后是各张图片
  async function loadPack() {
    const response = await fetch(chrome.runtime.getURL('data/old-sprites.bin'));
    if (!response.ok) throw new Error('旧版图标读取失败');
    const buffer = await response.arrayBuffer();
    const size = new DataView(buffer).getUint32(0, true);
    const { icons } = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 4, size)));
    return { buffer, icons, base: 4 + size };
  }

  function oldIcon(id, shiny) {
    const key = id + (shiny ? 's' : '');
    if (!urls.has(key)) {
      const row = pack.icons[id];
      const at = shiny ? 2 : 0;
      urls.set(key, row ? URL.createObjectURL(new Blob([new Uint8Array(pack.buffer, pack.base + row[at], row[at + 1])])) : null);
    }
    return urls.get(key);
  }

  // 游戏把图标按图形中心居中，倍率写在 data-k；换成旧图后按旧图的中心重新算
  function oldPlace(transform, id, scale) {
    const box = bounds[id];
    if (!box || !(scale > 0) || !/translate\([^)]*\)/.test(transform)) return null;
    const x = Math.round(34 - (box[0] + box[2]) / 2) * scale, y = Math.round(28 - (box[1] + box[3]) / 2) * scale;
    return transform.replace(/translate\([^)]*\)/, 'translate(' + x + 'px, ' + y + 'px)');
  }

  function replaceIcon(img) {
    const src = img.getAttribute('src') || '';
    if (changed.get(img)?.now === src) return;
    changed.delete(img);
    const match = src.match(ICON);
    if (!match || kept.has(match[2])) return;
    const url = oldIcon(match[2], !!match[1]);
    if (!url) return;
    const transform = img.style.transform, place = oldPlace(transform, match[2], Number(img.dataset.k));
    changed.set(img, { src, transform, now: url, place });
    img.setAttribute('src', url);
    if (place) img.style.transform = place;
  }

  function restoreAll() {
    for (const [img, { src, transform, now, place }] of changed) {
      if (img.getAttribute('src') !== now) continue;
      img.setAttribute('src', src);
      if (place) img.style.transform = transform;
    }
    changed.clear();
  }

  function scan(root) {
    if (root.nodeType !== 1) return;
    if (root.matches(SELECTOR)) replaceIcon(root);
    root.querySelectorAll(SELECTOR).forEach(replaceIcon);
  }

  // 游戏会不断重画图标，离开页面的图片不再保留记录
  function forget() {
    for (const img of changed.keys()) if (!img.isConnected) changed.delete(img);
  }

  function watch() {
    observer ||= new MutationObserver(records => {
      for (const { type, target, addedNodes } of records) {
        if (type === 'attributes') {
          if (target.tagName === 'IMG') replaceIcon(target);
        } else addedNodes.forEach(scan);
      }
      if (changed.size > 4000) forget();
    });
    observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  }

  async function refresh(settings) {
    enabled = settings[KEYS.on] === true;
    kept = settings[KEYS.custom] === true ? parseIds(settings[KEYS.exclude]) : new Set();
    observer?.disconnect();
    restoreAll();
    if (!enabled) return;
    try {
      pack ||= await (loading ||= loadPack());
    } catch (error) {
      loading = null;
      console.warn('[蛛] ' + error.message);
      return;
    }
    if (!enabled) return;
    watch();
    scan(document.documentElement);
  }

  let settings = {};
  chrome.storage.local.get(Object.values(KEYS)).then(saved => {
    settings = saved || {};
    return refresh(settings);
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !Object.values(KEYS).some(key => key in changes)) return;
    for (const key of Object.values(KEYS)) if (key in changes) settings[key] = changes[key].newValue;
    void refresh(settings);
  });
})();
