(() => {
  'use strict';

  const TRADE_ENABLED_KEY = 'spiderTradeFilterEnabled';
  const PC_ENABLED_KEY = 'spiderPcFilterEnabled';
  const PC_ITEMS_KEY = 'spiderPcFilterItems';

  function setup() {
    const byId = id => document.getElementById(id);
    const tradeToggle = byId('filter-trade-toggle');
    const pcToggle = byId('filter-pc-toggle');
    const pcSubCard = byId('filter-pc-subcard');
    const pcItemToggles = [...document.querySelectorAll('[data-pc-item]')];
    const note = byId('filter-status');

    function sync(data) {
      tradeToggle.checked = data?.[TRADE_ENABLED_KEY] !== false;
      const pcOn = data?.[PC_ENABLED_KEY] !== false;
      pcToggle.checked = pcOn;
      if (pcSubCard) pcSubCard.hidden = !pcOn;
      const items = data?.[PC_ITEMS_KEY] && typeof data[PC_ITEMS_KEY] === 'object' ? data[PC_ITEMS_KEY] : {};
      for (const el of pcItemToggles) {
        el.checked = items[el.dataset.pcItem] !== false;
      }
    }

    async function refresh() {
      try {
        const data = await chrome.storage.local.get([TRADE_ENABLED_KEY, PC_ENABLED_KEY, PC_ITEMS_KEY]);
        sync(data);
      } catch {}
    }

    tradeToggle.onchange = async () => {
      const val = tradeToggle.checked;
      try {
        await chrome.storage.local.set({ [TRADE_ENABLED_KEY]: val });
        note.textContent = val ? '已开启交换页收藏置顶、未列出精灵与地区筛选（直接生效于游戏交换页）。' : '已关闭交换页增强。';
      } catch {}
    };

    pcToggle.onchange = async () => {
      const val = pcToggle.checked;
      if (pcSubCard) pcSubCard.hidden = !val;
      try {
        await chrome.storage.local.set({ [PC_ENABLED_KEY]: val });
        note.textContent = val ? '已开启队伍电脑页快捷筛选按钮。' : '已关闭队伍电脑页自定义筛选。';
      } catch {}
    };

    for (const el of pcItemToggles) {
      el.onchange = async () => {
        const map = {};
        for (const item of pcItemToggles) map[item.dataset.pcItem] = item.checked;
        try {
          await chrome.storage.local.set({ [PC_ITEMS_KEY]: map });
          const name = el.closest('label')?.querySelector('span')?.textContent || el.dataset.pcItem;
          note.textContent = (el.checked ? '已显示' : '已隐藏') + '电脑筛选「' + name + '」。';
        } catch {}
      };
    }

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (TRADE_ENABLED_KEY in changes) tradeToggle.checked = changes[TRADE_ENABLED_KEY].newValue !== false;
      if (PC_ENABLED_KEY in changes) {
        const pcOn = changes[PC_ENABLED_KEY].newValue !== false;
        pcToggle.checked = pcOn;
        if (pcSubCard) pcSubCard.hidden = !pcOn;
      }
      if (PC_ITEMS_KEY in changes) {
        const items = changes[PC_ITEMS_KEY].newValue && typeof changes[PC_ITEMS_KEY].newValue === 'object' ? changes[PC_ITEMS_KEY].newValue : {};
        for (const el of pcItemToggles) el.checked = items[el.dataset.pcItem] !== false;
      }
    });

    void refresh();
    return { refresh };
  }

  window.SpiderFilterPanel = { setup };
})();
