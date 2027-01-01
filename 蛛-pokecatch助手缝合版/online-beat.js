// 在线人数：游戏页开着才算在线。到点叫后台报一次，真正发送在 online-count.js
(() => {
  'use strict';
  if (window !== window.top) return;
  const beat = () => { try { chrome.runtime.sendMessage({ type: 'spider-online' })?.catch?.(() => {}); } catch { /* 插件刚更新，等网页刷新 */ } };
  setTimeout(beat, 4000);
  setInterval(beat, 240000);
})();
