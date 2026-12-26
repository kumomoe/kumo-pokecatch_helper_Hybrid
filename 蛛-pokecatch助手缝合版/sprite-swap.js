// 圣诞皮卡丘换成戴帽子的皮卡丘。两张图都是游戏自己的，这里只改自己看到的画面，不动存档。
// 战斗画面由游戏的取图函数出图，在函数返回处替换；其余直接写在页面里的图片，由观察器替换。
// 游戏用后台缓存程序打包返回小图，网络请求层看不到这些图，所以不能用请求重定向。
(() => {
  'use strict';

  const FROM = 90125, TO = 90025;
  const FLAG = 'spiderPikachuCapEnabled';
  const URL_RE = /(assets\/pokemon\/(?:art\/)?(?:shiny\/)?(?:still\/)?)90125(\.(?:png|gif))/;
  const BACK_RE = /(assets\/pokemon\/(?:art\/)?(?:shiny\/)?(?:still\/)?)90025(\.(?:png|gif))/;
  const swapped = new Set();

  function enabled() {
    try { return localStorage.getItem(FLAG) !== '0'; } catch { return true; }
  }
  const swap = url => typeof url === 'string' && enabled() ? url.replace(URL_RE, '$1' + TO + '$2') : url;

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
        if (BACK_RE.test(src)) img.setAttribute('src', src.replace(BACK_RE, '$1' + FROM + '$2'));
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
