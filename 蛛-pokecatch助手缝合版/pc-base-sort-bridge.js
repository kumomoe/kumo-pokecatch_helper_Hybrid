// 能力值排序的开关存在扩展里，游戏页读不到，抄一份到 localStorage。快捷筛选整个关掉时，看不见按钮，也就不排序
(() => {
  'use strict';

  const PAGES = [
    { flag: 'spiderPcBaseSortEnabled', all: ['spiderPcFilterEnabled'] },
    // 培育屋的总开关没设过时，跟着队伍页
    { flag: 'spiderPenBaseSortEnabled', all: ['spiderPenFilterEnabled', 'spiderPcFilterEnabled'] },
  ];
  const KEYS = PAGES.flatMap(page => [page.flag, ...page.all]);

  async function apply() {
    try {
      const saved = await chrome.storage.local.get(KEYS);
      for (const { flag, all } of PAGES) {
        const shown = all.map(key => saved[key]).find(value => value != null) !== false;
        localStorage.setItem(flag, shown && saved[flag] !== false ? '1' : '0');
      }
    } catch {}
    document.dispatchEvent(new CustomEvent('spider-pc-base-sort-change'));
  }

  void apply();
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && KEYS.some(key => changes[key])) void apply();
    });
  } catch {}
})();
