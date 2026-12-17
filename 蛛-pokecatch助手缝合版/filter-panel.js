(() => {
  'use strict';

  const KEYS = {
    trade: 'spiderTradeFilterEnabled',
    tradeRegion: 'spiderTradeRegionEnabled',
    tradeFav: 'spiderTradeFavEnabled',
    tradeHeat: 'spiderTradeHeatEnabled',
    pc: 'spiderPcFilterEnabled',
    pcItems: 'spiderPcFilterItems',
    penItems: 'spiderPenFilterItems',
    berry: 'spiderBerryEffectEnabled',
    familyCaught: 'spiderFamilyCaughtEnabled',
    megaTeamScale: 'spiderMegaTeamScale',
    megaPcScale: 'spiderMegaPcScale',
    megaAllyScale: 'spiderMegaAllyScale',
    megaEnemyScale: 'spiderMegaEnemyScale',
    legacyMegaBoxScale: 'spiderMegaBoxScale',
    legacyMegaBattleScale: 'spiderMegaBattleScale',
  };

  function setup() {
    const byId = id => document.getElementById(id);
    const tradeToggle = byId('filter-trade-toggle');
    const tradeSub = byId('filter-trade-sub');
    const tradeRegion = byId('filter-trade-region');
    const tradeFav = byId('filter-trade-fav');
    const tradeHeat = byId('filter-trade-heat');
    const pcToggle = byId('filter-pc-toggle');
    const pcSubCard = byId('filter-pc-subcard');
    const scopeTabs = [...document.querySelectorAll('[data-filter-scope]')];
    const scopePc = byId('filter-scope-pc');
    const scopePen = byId('filter-scope-pen');
    const pcItemToggles = [...document.querySelectorAll('[data-pc-item]')];
    const penItemToggles = [...document.querySelectorAll('[data-pen-item]')];
    const berryToggle = byId('filter-berry-toggle');
    const familyToggle = byId('filter-family-caught-toggle');
    const megaTeamSel = byId('filter-mega-team-scale');
    const megaPcSel = byId('filter-mega-pc-scale');
    const megaAllySel = byId('filter-mega-ally-scale');
    const megaEnemySel = byId('filter-mega-enemy-scale');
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
      if (tradeHeat) tradeHeat.checked = data?.[KEYS.tradeHeat] !== false;

      const pcOn = data?.[KEYS.pc] !== false;
      pcToggle.checked = pcOn;
      if (pcSubCard) pcSubCard.hidden = !pcOn;

      const pcMap = data?.[KEYS.pcItems] && typeof data[KEYS.pcItems] === 'object' ? data[KEYS.pcItems] : {};
      for (const el of pcItemToggles) el.checked = pcMap[el.dataset.pcItem] !== false;

      const penMap = data?.[KEYS.penItems] && typeof data[KEYS.penItems] === 'object' ? data[KEYS.penItems] : {};
      for (const el of penItemToggles) el.checked = penMap[el.dataset.penItem] !== false;

      berryToggle.checked = data?.[KEYS.berry] !== false;
      familyToggle.checked = data?.[KEYS.familyCaught] !== false;
      const legacyBox = clampScale(data?.[KEYS.legacyMegaBoxScale]);
      const legacyBattle = clampScale(data?.[KEYS.legacyMegaBattleScale]);
      megaTeamSel.value = String(data?.[KEYS.megaTeamScale] != null ? clampScale(data[KEYS.megaTeamScale]) : legacyBox);
      megaPcSel.value = String(data?.[KEYS.megaPcScale] != null ? clampScale(data[KEYS.megaPcScale]) : legacyBox);
      megaAllySel.value = String(data?.[KEYS.megaAllyScale] != null ? clampScale(data[KEYS.megaAllyScale]) : legacyBattle);
      megaEnemySel.value = String(data?.[KEYS.megaEnemyScale] != null ? clampScale(data[KEYS.megaEnemyScale]) : legacyBattle);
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

    if (tradeHeat) {
      tradeHeat.onchange = async () => {
        await chrome.storage.local.set({ [KEYS.tradeHeat]: tradeHeat.checked }).catch(() => {});
        note.textContent = (tradeHeat.checked ? '已开启' : '已关闭') + '交换页按热门程度排序。';
      };
    }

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

    const bindMegaScale = (sel, key, label) => {
      sel.onchange = async () => {
        const v = clampScale(sel.value);
        await chrome.storage.local.set({ [key]: v }).catch(() => {});
        note.textContent = v > 1 ? `已设置${label}放大 ${v} 倍。` : `已恢复${label}默认大小。`;
      };
    };
    bindMegaScale(megaTeamSel, KEYS.megaTeamScale, 'box队伍图标');
    bindMegaScale(megaPcSel, KEYS.megaPcScale, 'box下方图标');
    bindMegaScale(megaAllySel, KEYS.megaAllyScale, '对战页面队友模型');
    bindMegaScale(megaEnemySel, KEYS.megaEnemyScale, '对战页面敌人模型');

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (Object.values(KEYS).some(k => k in changes)) void refresh();
    });

    void refresh();
    return { refresh };
  }

  window.SpiderFilterPanel = { setup };
})();
