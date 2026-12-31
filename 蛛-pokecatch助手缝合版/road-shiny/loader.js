// 路闪脚本只在打开「路闪预测」后才加载；没开时只留这个小入口
(() => {
  'use strict';
  const KEY = 'spiderRoadPredictEnabled';
  const FILES = ['tracking/live.js', 'tracking/plan.js', 'tracking/auto.js', 'content.js'];
  let loading = null;
  const load = () => loading ||= (async () => {
    for (const file of FILES) await import(chrome.runtime.getURL('road-shiny/' + file));
  })().catch(error => { loading = null; throw error; });
  globalThis.SpiderRoadHandle = async request => {
    const enabled = (await chrome.storage.local.get(KEY))[KEY] === true;
    if (!enabled) return { error: '路闪预测已关闭' };
    await load();
    return globalThis.SpiderRoadRequest(request);
  };
  void chrome.storage.local.get(KEY).then(values => values[KEY] === true && load()).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEY]?.newValue === true) void load().catch(() => {});
  });
})();
