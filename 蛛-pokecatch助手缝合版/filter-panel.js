(() => {
  'use strict';

  const KEYS = {
    trade: 'spiderTradeFilterEnabled',
    tradeRegion: 'spiderTradeRegionEnabled',
    tradeFav: 'spiderTradeFavEnabled',
    pc: 'spiderPcFilterEnabled',
    pcItems: 'spiderPcFilterItems',
    penItems: 'spiderPenFilterItems',
    berry: 'spiderBerryEffectEnabled',
    familyCaught: 'spiderFamilyCaughtEnabled',
    megaBoxScale: 'spiderMegaBoxScale',
    megaBattleScale: 'spiderMegaBattleScale',
  };

  function setup() {
    const byId = id => document.getElementById(id);
    const tradeToggle = byId('filter-trade-toggle');
    const tradeSub = byId('filter-trade-sub');
    const tradeRegion = byId('filter-trade-region');
    const tradeFav = byId('filter-trade-fav');
    const pcToggle = byId('filter-pc-toggle');
    const pcSubCard = byId('filter-pc-subcard');
    const scopeTabs = [...document.querySelectorAll('[data-filter-scope]')];
    const scopePc = byId('filter-scope-pc');
    const scopePen = byId('filter-scope-pen');
    const pcItemToggles = [...document.querySelectorAll('[data-pc-item]')];
    const penItemToggles = [...document.querySelectorAll('[data-pen-item]')];
    const berryToggle = byId('filter-berry-toggle');
    const familyToggle = byId('filter-family-caught-toggle');
    const megaBoxSel = byId('filter-mega-box-scale');
    const megaBattleSel = byId('filter-mega-battle-scale');
    const note = byId('filter-status');

    function setScope(scope) {
      const isPen = scope === 'pen';
      for (const tab of scopeTabs) tab.setAttribute('aria-pressed', String(tab.dataset.filterScope === scope));
      if (scopePc) scopePc.hidden = isPen;
      if (scopePen) scopePen.hidden = !isPen;
    }

    for (const tab of scopeTabs) {
      tab.onclick = () => setScope(tab.dataset.filterScope);
    }

    function clampScale(v) {
      const n = Number(v);
      return [1, 2, 3, 4, 5].includes(n) ? n : 1;
    }

    function sync(data) {
      const tradeOn = data?.[KEYS.trade] !== false;
      tradeToggle.checked = tradeOn;
      if (tradeSub) tradeSub.hidden = !tradeOn;
      tradeRegion.checked = data?.[KEYS.tradeRegion] !== false;
      tradeFav.checked = data?.[KEYS.tradeFav] !== false;

      const pcOn = data?.[KEYS.pc] !== false;
      pcToggle.checked = pcOn;
      if (pcSubCard) pcSubCard.hidden = !pcOn;

      const pcMap = data?.[KEYS.pcItems] && typeof data[KEYS.pcItems] === 'object' ? data[KEYS.pcItems] : {};
      for (const el of pcItemToggles) el.checked = pcMap[el.dataset.pcItem] !== false;

      const penMap = data?.[KEYS.penItems] && typeof data[KEYS.penItems] === 'object' ? data[KEYS.penItems] : {};
      for (const el of penItemToggles) el.checked = penMap[el.dataset.penItem] !== false;

      berryToggle.checked = data?.[KEYS.berry] !== false;
      familyToggle.checked = data?.[KEYS.familyCaught] !== false;
      megaBoxSel.value = String(clampScale(data?.[KEYS.megaBoxScale]));
      megaBattleSel.value = String(clampScale(data?.[KEYS.megaBattleScale]));
    }

    async function refresh() {
      try {
        const data = await chrome.storage.local.get(Object.values(KEYS));
        sync(data);
      } catch {}
    }

    tradeToggle.onchange = async () => {
      const val = tradeToggle.checked;
      if (tradeSub) tradeSub.hidden = !val;
      await chrome.storage.local.set({ [KEYS.trade]: val }).catch(() => {});
      note.textContent = val ? '已开启交换界面筛选。' : '已关闭交换界面筛选。';
    };

    tradeRegion.onchange = async () => {
      await chrome.storage.local.set({ [KEYS.tradeRegion]: tradeRegion.checked }).catch(() => {});
      note.textContent = (tradeRegion.checked ? '已开启' : '已关闭') + '交换页地区筛选。';
    };

    tradeFav.onchange = async () => {
      await chrome.storage.local.set({ [KEYS.tradeFav]: tradeFav.checked }).catch(() => {});
      note.textContent = (tradeFav.checked ? '已开启' : '已关闭') + '交换页收藏置顶。';
    };

    pcToggle.onchange = async () => {
      const val = pcToggle.checked;
      if (pcSubCard) pcSubCard.hidden = !val;
      await chrome.storage.local.set({ [KEYS.pc]: val }).catch(() => {});
      note.textContent = val ? '已开启蛋屋与电脑页面筛选。' : '已关闭蛋屋与电脑页面筛选。';
    };

    for (const el of pcItemToggles) {
      el.onchange = async () => {
        const map = {};
        for (const item of pcItemToggles) map[item.dataset.pcItem] = item.checked;
        await chrome.storage.local.set({ [KEYS.pcItems]: map }).catch(() => {});
        const name = el.closest('label')?.querySelector('span')?.textContent || el.dataset.pcItem;
        note.textContent = (el.checked ? '已显示' : '已隐藏') + '电脑筛选「' + name + '」。';
      };
    }

    for (const el of penItemToggles) {
      el.onchange = async () => {
        const map = {};
        for (const item of penItemToggles) map[item.dataset.penItem] = item.checked;
        await chrome.storage.local.set({ [KEYS.penItems]: map }).catch(() => {});
        const name = el.closest('label')?.querySelector('span')?.textContent || el.dataset.penItem;
        note.textContent = (el.checked ? '已显示' : '已隐藏') + '培育屋筛选「' + name + '」。';
      };
    }

    berryToggle.onchange = async () => {
      await chrome.storage.local.set({ [KEYS.berry]: berryToggle.checked }).catch(() => {});
      note.textContent = (berryToggle.checked ? '已开启' : '已关闭') + '树果效果显示。';
    };

    familyToggle.onchange = async () => {
      await chrome.storage.local.set({ [KEYS.familyCaught]: familyToggle.checked }).catch(() => {});
      note.textContent = (familyToggle.checked ? '已开启' : '已关闭') + '精灵页面家族获得标记。';
    };

    megaBoxSel.onchange = async () => {
      const v = clampScale(megaBoxSel.value);
      await chrome.storage.local.set({ [KEYS.megaBoxScale]: v }).catch(() => {});
      note.textContent = v > 1 ? `已设置 Box/界面 Mega 图标放大 ${v} 倍。` : '已恢复 Box/界面 Mega 图标默认大小。';
    };

    megaBattleSel.onchange = async () => {
      const v = clampScale(megaBattleSel.value);
      await chrome.storage.local.set({ [KEYS.megaBattleScale]: v }).catch(() => {});
      note.textContent = v > 1 ? `已设置对战页面 Mega 模型放大 ${v} 倍。` : '已恢复对战页面 Mega 模型默认大小。';
    };

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (Object.values(KEYS).some(k => k in changes)) void refresh();
    });

    void refresh();
    return { refresh };
  }

  window.SpiderFilterPanel = { setup };
})();
