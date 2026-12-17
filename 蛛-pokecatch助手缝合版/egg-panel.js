(() => {
  'use strict';

  const KEY = 'spiderEggPredictEnabled';
  const COLS_KEY = 'spiderEggPredictCols';

  function setup() {
    const toggle = document.getElementById('egg-predict-toggle');
    const subWrap = document.getElementById('egg-predict-sub');
    const colToggles = [...document.querySelectorAll('[data-egg-col]')];
    const status = document.getElementById('egg-predict-status');

    function render(on, cols) {
      if (toggle) toggle.checked = !!on;
      if (subWrap) subWrap.hidden = !on;
      const map = cols && typeof cols === 'object' ? cols : {};
      for (const el of colToggles) {
        el.checked = map[el.dataset.eggCol] !== false;
      }
      if (status) {
        status.textContent = on
          ? '已开启：打开游戏「培育屋」页面即可实时查看蛋闪预测与左右高亮，可在下方分别开关各栏。'
          : '已关闭：打开上方「蛋闪预测」开关后，将在培育屋页面显示内置预测 UI。';
      }
    }

    function readColsFromDom() {
      const out = {};
      for (const el of colToggles) out[el.dataset.eggCol] = !!el.checked;
      return out;
    }

    async function refresh() {
      try {
        const data = await chrome.storage.local.get([KEY, COLS_KEY]);
        render(data?.[KEY] === true, data?.[COLS_KEY]);
      } catch {
        render(false, null);
      }
    }

    if (toggle) {
      toggle.addEventListener('change', async () => {
        const on = toggle.checked;
        render(on, readColsFromDom());
        try {
          await chrome.storage.local.set({ [KEY]: on });
        } catch {}
      });
    }

    for (const el of colToggles) {
      el.addEventListener('change', async () => {
        const cols = readColsFromDom();
        try {
          await chrome.storage.local.set({ [COLS_KEY]: cols });
        } catch {}
      });
    }

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || (!changes[KEY] && !changes[COLS_KEY])) return;
      void refresh();
    });

    void refresh();
    return { refresh };
  }

  window.SpiderEggPanel = { setup };
})();
