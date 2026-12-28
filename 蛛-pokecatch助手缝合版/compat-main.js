// 跑在游戏页面里的小应答：插件另一半问「在不在」时，回答在不在、读没读到游戏
(() => {
  'use strict';
  window.__SPIDER_MAIN_READY__ = true;
  document.addEventListener('spider-compat-ping', () => {
    const game = window.__SPIDER_ROAD_NS__?.Game;
    document.dispatchEvent(new CustomEvent('spider-compat-pong', { detail: JSON.stringify({ game: !!game, save: !!game?.S }) }));
  });
})();
