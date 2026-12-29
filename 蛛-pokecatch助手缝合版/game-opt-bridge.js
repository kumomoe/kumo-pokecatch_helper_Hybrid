// 把插件面板里的「跳过喂果动画」「圣诞帽皮卡丘」「进度条画精灵」「对战塔显示奖励蛋」「开塔前提醒」「点家族跳转」开关写给游戏页面读取
(() => {
  'use strict';

  // 开关名 → [没设置过时是否开启, 改动后通知页面的事件]
  const FLAGS = {
    spiderPenSkipFeedAnimEnabled: [false],
    spiderPikachuCapEnabled: [true, 'spider-pikachu-cap-change'],
    spiderTimelineSpritesEnabled: [true, 'spider-timeline-change'],
    spiderBattleOptEnabled: [true, 'spider-timeline-change'],
    spiderTowerEggArtEnabled: [true, 'spider-tower-egg-change'],
    spiderTowerPenEnabled: [true, 'spider-tower-pen-change'],
    spiderFamilyJumpEnabled: [true, 'spider-family-jump-change'],
    spiderTradeKeepEnabled: [true, 'spider-trade-keep-change'],
    spiderGeodeNextEnabled: [true, 'spider-geode-next-change'],
    spiderFriendGiftEnabled: [true, 'spider-friend-gift-change'],
    spiderFriendFoldEnabled: [true, 'spider-friend-fold-change'],
  };

  function push(key, value) {
    const [fallback, event] = FLAGS[key];
    try { localStorage.setItem(key, (value === undefined ? fallback : value === true) ? '1' : '0'); } catch {}
    if (event) document.dispatchEvent(new CustomEvent(event));
  }

  chrome.storage.local.get(Object.keys(FLAGS)).then(saved => {
    for (const key of Object.keys(FLAGS)) push(key, saved?.[key]);
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local') for (const key of Object.keys(FLAGS)) if (changes[key]) push(key, changes[key].newValue);
  });
})();
