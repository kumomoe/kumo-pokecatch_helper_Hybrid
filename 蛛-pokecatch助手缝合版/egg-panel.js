(() => {
  'use strict';

  const KEY = 'spiderEggPredictEnabled';
  const COLS_KEY = 'spiderEggPredictCols';

  const DOCK_KEY = 'spiderEggPredictDocked';

  function setup(send) {
    const dock = document.getElementById('egg-predict-dock-toggle');
    const grid = document.getElementById('egg-dock-grid');
    const details = document.getElementById('egg-predict-details');
    let lastHtml = null;
    let reading = false;
    let generation = 0;

    async function refreshDock() {
      if (reading || grid.hidden || !details.open || details.closest('section').hidden) return;
      reading = true;
      const current = generation;
      try {
        const result = await send('mega-egg-dock');
        if (grid.hidden || generation !== current) return;
        const html = result?.html || '';
        if (html && html === lastHtml) return;
        lastHtml = html;
        if (!html) {
          grid.textContent = '等待游戏存档载入';
          return;
        }
        const body = new DOMParser().parseFromString(html, 'text/html').body;
        const allowed = new Set(['DIV', 'SPAN', 'B', 'STRONG', 'SMALL', 'BR']);
        function copy(source) {
          if (source.nodeType === Node.TEXT_NODE) return document.createTextNode(source.textContent);
          if (!allowed.has(source.tagName)) return document.createDocumentFragment();
          const node = document.createElement(source.tagName);
          node.className = source.className;
          if (source.title) node.title = source.title;
          node.append(...Array.from(source.childNodes, copy));
          return node;
        }
        grid.replaceChildren(...Array.from(body.childNodes, copy));
      } finally {
        reading = false;
      }
    }

    dock.addEventListener('change', () => {
      void chrome.storage.local.set({[DOCK_KEY]:dock.checked});
    });
    details.addEventListener('toggle', () => void refreshDock());

    const toggle = document.getElementById('egg-predict-toggle');
    const subWrap = document.getElementById('egg-predict-sub');
    const colToggles = [...document.querySelectorAll('[data-egg-col]')];
    const status = document.getElementById('egg-predict-status');

    function render(on, cols, docked = false) {
      dock.checked = docked;
      const hidden = !on || !docked;
      if (grid.hidden !== hidden) {
        generation++;
        lastHtml = null;
        grid.hidden = hidden;
        if (hidden) grid.replaceChildren();
      }
      void refreshDock();
      if (toggle) toggle.checked = !!on;
      if (subWrap) subWrap.hidden = !on;
      const map = cols && typeof cols === 'object' ? cols : {};
      for (const el of colToggles) {
        el.checked = map[el.dataset.eggCol] !== false;
      }
      if (status) {
        status.textContent = on
          ? docked ? '已收回到悬浮窗，预测随存档更新。' : '已开启：打开游戏「培育屋」页面即可实时查看蛋闪预测与左右高亮，可在下方分别开关各栏。'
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
        const data = await chrome.storage.local.get([KEY, COLS_KEY, DOCK_KEY]);
        render(data?.[KEY] === true, data?.[COLS_KEY], data?.[DOCK_KEY] === true);
      } catch {
        render(false, null);
      }
    }

    if (toggle) {
      toggle.addEventListener('change', async () => {
        const on = toggle.checked;
        render(on, readColsFromDom(), dock.checked);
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
      if (area !== 'local' || (!changes[KEY] && !changes[COLS_KEY] && !changes[DOCK_KEY])) return;
      void refresh();
    });

    void refresh();
    return { refresh, refreshDock };
  }

  window.SpiderEggPanel = { setup };
})();
