(() => {
  'use strict';

  const KEY = 'spiderEggPredictEnabled';
  const COLS_KEY = 'spiderEggPredictCols';

  const DOCK_KEY = 'spiderEggPredictDocked';

  function setup(send) {
    const dock = document.getElementById('egg-predict-dock-toggle');
    const previews = [...document.querySelectorAll('.egg-option-preview')];
    const dockStatus = document.getElementById('egg-dock-status');
    let dockVisible = false;
    const details = document.getElementById('egg-predict-details');
    let lastHtml = null;
    let reading = false;
    let generation = 0;

    async function refreshDock() {
      if (reading || !dockVisible || !details.open || details.closest('section').hidden) return;
      reading = true;
      const current = generation;
      try {
        const result = await send('mega-egg-dock');
        if (!dockVisible || generation !== current) return;
        const html = result?.html || '';
        if (html && html === lastHtml) return;
        lastHtml = html;
        if (!html) {
          dockStatus.textContent = '等待游戏存档载入';
          dockStatus.hidden = false;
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
        dockStatus.hidden = true;
        previews.forEach((preview, index) => {
          const column = body.children[index];
          const shown = column?.classList.contains('segg-col') && colToggles[index].checked;
          const scrollTop = preview.scrollTop;
          const content = shown ? [...column.children].filter(node => !node.classList.contains('segg-pill')) : [];
          preview.replaceChildren(...content.map(copy));
          preview.hidden = !shown;
          if (shown) preview.scrollTop = scrollTop;
        });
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

    function render(on, cols, docked = false) {
      dock.checked = docked;
      const showDock = !!on && docked;
      if (dockVisible !== showDock) {
        generation++;
        lastHtml = null;
        dockVisible = showDock;
        dockStatus.hidden = true;
        if (!showDock) {
          for (const preview of previews) {
            preview.hidden = true;
            preview.replaceChildren();
          }
        }
      }
      if (toggle) toggle.checked = !!on;
      if (subWrap) subWrap.hidden = !on;
      const map = cols && typeof cols === 'object' ? cols : {};
      colToggles.forEach((el, index) => {
        el.checked = map[el.dataset.eggCol] !== false;
        previews[index].hidden = !dockVisible || !el.checked || !previews[index].firstElementChild;
      });
      void refreshDock();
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
