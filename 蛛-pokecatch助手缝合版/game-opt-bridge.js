// 把插件面板里的「跳过喂果动画」开关写给游戏页面读取
(() => {
  'use strict';

  const KEY = 'spiderPenSkipFeedAnimEnabled';

  function push(enabled) {
    try { localStorage.setItem(KEY, enabled ? '1' : '0'); } catch {}
  }

  chrome.storage.local.get(KEY).then(saved => push(saved?.[KEY] === true)).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEY]) push(changes[KEY].newValue === true);
  });
})();
