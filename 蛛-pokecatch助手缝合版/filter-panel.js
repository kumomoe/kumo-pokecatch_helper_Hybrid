(() => {
  'use strict';

  const TRADE_ENABLED_KEY = 'spiderTradeFilterEnabled';
  const PC_ENABLED_KEY = 'spiderPcFilterEnabled';

  function setup() {
    const byId = id => document.getElementById(id);
    const tradeToggle = byId('filter-trade-toggle');
    const pcToggle = byId('filter-pc-toggle');
    const note = byId('filter-status');

    function sync(data) {
      tradeToggle.checked = data?.[TRADE_ENABLED_KEY] !== false;
      pcToggle.checked = data?.[PC_ENABLED_KEY] !== false;
    }

    async function refresh() {
      try {
        const data = await chrome.storage.local.get([TRADE_ENABLED_KEY, PC_ENABLED_KEY]);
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
      try {
        await chrome.storage.local.set({ [PC_ENABLED_KEY]: val });
        note.textContent = val ? '已开启队伍电脑页「五阶未吃方块」与「闪光mega」筛选按钮。' : '已关闭队伍电脑页自定义筛选。';
      } catch {}
    };

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (TRADE_ENABLED_KEY in changes) tradeToggle.checked = changes[TRADE_ENABLED_KEY].newValue !== false;
      if (PC_ENABLED_KEY in changes) pcToggle.checked = changes[PC_ENABLED_KEY].newValue !== false;
    });

    void refresh();
    return { refresh };
  }

  window.SpiderFilterPanel = { setup };
})();
