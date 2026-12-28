// 圣诞皮卡丘换成戴圣诞帽的黄色皮卡丘（图在 santa-pikachu.js）。只改自己看到的画面，不动存档。
// 战斗画面由游戏的取图函数出图，在函数返回处替换；其余直接写在页面里的图片，由观察器替换。
// 游戏用后台缓存程序打包返回小图，网络请求层看不到这些图，所以不能用请求重定向。
(() => {
  'use strict';

  const FROM = 90125;
  const FLAG = 'spiderPikachuCapEnabled';
  const URL_RE = /assets\/pokemon\/(art\/)?(?:shiny\/)?(still\/)?90125\.(?:png|gif)/;
  const ours = {};
  const swapped = new Set();

  function enabled() {
    try { return localStorage.getItem(FLAG) !== '0'; } catch { return true; }
  }
  // 用 blob 地址，游戏把图画进画布量尺寸时才读得到。原地址跟在 # 后面：游戏靠结尾的 .gif 分辨动图，关掉开关时也靠它换回来
  function urlOf(kind) {
    if (ours[kind]) return ours[kind];
    const [type, data] = window.__SPIDER_SANTA__[kind].split(';');
    return ours[kind] = URL.createObjectURL(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type }));
  }
  function swap(url) {
    const [found, art, still] = typeof url === 'string' && !url.startsWith('blob:') && URL_RE.exec(url) || [];
    return found && enabled() ? urlOf(!art ? 'small' : still ? 'still' : 'art') + '#' + url : url;
  }

  // 供 pc-base-sort.js 在游戏锁定界面函数之前包住取图函数
  window.__SPIDER_SPRITE_WRAPS__ = {
    setSprite: fn => function (img, url, ...rest) { return fn.call(this, img, swap(url), ...rest); },
  };

  function fix(img) {
    const src = img.getAttribute('src');
    const next = swap(src);
    if (!next || next === src) return;
    swapped.add(img);
    img.setAttribute('src', next);
  }
  function scan(root) {
    if (root.nodeType !== 1) return;
    if (root.tagName === 'IMG') fix(root);
    root.querySelectorAll('img[src*="/' + FROM + '."]').forEach(fix);
  }
  const observer = new MutationObserver(records => {
    for (const { type, target, addedNodes } of records) {
      if (type === 'attributes') { if (target.tagName === 'IMG') fix(target); }
      else addedNodes.forEach(scan);
    }
    if (swapped.size > 500) for (const img of swapped) if (!img.isConnected) swapped.delete(img);
  });

  function refresh() {
    observer.disconnect();
    if (!enabled()) {
      for (const img of swapped) {
        const src = img.getAttribute('src') || '';
        if (src.startsWith('blob:') && URL_RE.test(src)) img.setAttribute('src', src.slice(src.indexOf('#') + 1));
      }
      swapped.clear();
      return;
    }
    observer.observe(document, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
    if (document.documentElement) scan(document.documentElement);
  }
  document.addEventListener('spider-pikachu-cap-change', refresh);
  refresh();
})();
