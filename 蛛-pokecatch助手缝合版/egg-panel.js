(() => {
  'use strict';

  const KEY = 'spiderEggPredictEnabled';

  function setup() {
    const toggle = document.getElementById('egg-predict-toggle');
    const status = document.getElementById('egg-predict-status');

    function render(on) {
      if (toggle) toggle.checked = !!on;
      if (status) {
        status.textContent = on
          ? '已开启：打开游戏「培育屋」页面即可在草地四栏实时查看蛋闪预测与连闪提醒。'
          : '已关闭：打开上方「蛋闪预测」开关后，将在培育屋页面显示四栏内置预测 UI。';
      }
    }

    async function refresh() {
      try {
        const data = await chrome.storage.local.get([KEY]);
        render(data?.[KEY] === true);
      } catch {
        render(false);
      }
    }

    if (toggle) {
      toggle.addEventListener('change', async () => {
        const on = toggle.checked;
        render(on);
        try {
          await chrome.storage.local.set({ [KEY]: on });
        } catch {}
      });
    }

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[KEY]) return;
      render(changes[KEY].newValue === true);
    });

    void refresh();
    return { refresh };
  }

  window.SpiderEggPanel = { setup };
})();
