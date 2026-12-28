// 跳过治疗、开晶洞、升阶的动画：替玩家点游戏自己的「跳过」。结果窗口照常留着，等玩家自己关
(() => {
  'use strict';

  const KEYS = { heal: 'spiderSkipHealFxEnabled', geode: 'spiderSkipGeodeFxEnabled', rank: 'spiderSkipRankFxEnabled' }, BATTLE = 'spiderBattleOptEnabled';
  const on = { heal: false, geode: false, rank: false };
  let saved = {};
  const apply = changes => {
    saved = { ...saved, ...changes };
    for (const [kind, key] of Object.entries(KEYS)) on[kind] = saved[key] === true && (kind !== 'heal' || saved[BATTLE] !== false);
  };
  chrome.storage.local.get([...Object.values(KEYS), BATTLE]).then(apply).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local') apply(Object.fromEntries(Object.entries(changes).map(([key, { newValue }]) => [key, newValue])));
  });

  const shown = el => el && !el.hidden && !el.disabled;
  // 先看清是什么再点，像人点的一样快
  async function skip(layer, kind) {
    for (let tries = 0; tries < 20 && layer.isConnected && on[kind]; tries++) {
      await new Promise(resolve => setTimeout(resolve, 160 + Math.random() * 120));
      const button = layer.querySelector('.fx-skip,.gd-skip');
      if (shown(layer.querySelector('.gd-ok'))) return;
      if (shown(button)) return void button.click();
      // 晶洞要先敲一下，才会出现「跳过」
      if (kind === 'geode') layer.querySelector('canvas')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    }
  }
  const kindOf = el => el.classList?.contains('heal-fx') ? 'heal' : el.classList?.contains('rk-fx') ? 'rank' : el.classList?.contains('gd-fx') ? 'geode' : '';
  const observer = new MutationObserver(records => {
    for (const { addedNodes } of records) for (const el of addedNodes) {
      const kind = kindOf(el);
      if (kind && on[kind]) void skip(el, kind);
    }
  });
  // 晶洞和升阶的画面直接加在网页最外层，治疗的加在战斗画面里
  observer.observe(document.body, { childList: true });
  (function watchArena() {
    const arena = document.getElementById('arena');
    if (arena) observer.observe(arena, { childList: true }); else setTimeout(watchArena, 1000);
  })();
})();
