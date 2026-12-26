(() => {
  'use strict';

  const KEYS = {
    friend: 'spiderFriendPageEnabled',
    friendPin: 'spiderFriendPinEnabled',
    friendShow: 'spiderFriendShowEnabled',
    trade: 'spiderTradeFilterEnabled',
    tradeRegion: 'spiderTradeRegionEnabled',
    tradeFav: 'spiderTradeFavEnabled',
    tradeHeat: 'spiderTradeHeatEnabled',
    tradeUncollected: 'spiderTradeUncollectedEnabled',
    tradeFirstStage: 'spiderTradeFirstStageEnabled',
    tradeVerdict: 'spiderTradeVerdictEnabled',
    tradeMarket: 'spiderTradeMarketEnabled',
    battle: 'spiderBattleOptEnabled',
    pc: 'spiderPcFilterEnabled',
    pcBaseSort: 'spiderPcBaseSortEnabled',
    pcTaste: 'spiderPcTasteEnabled',
    pcNoSingle: 'spiderPcNoSingleEnabled',
    pcOldSprites: 'spiderPcRestoreOldSpritesEnabled',
    pcOldSpritesCustom: 'spiderPcOldSpritesCustomEnabled',
    pcOldSpritesExclude: 'spiderPcOldSpritesExcludeIds',
    pikachuCap: 'spiderPikachuCapEnabled',
    pcMerge: 'spiderPcMergeEnabled',
    pen: 'spiderPenFilterEnabled',
    penXpEta: 'spiderPenXpEtaPerVisitEnabled',
    penSkipFeed: 'spiderPenSkipFeedAnimEnabled',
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
    folds: 'spiderFilterFolds',
  };

  function setup() {
    const byId = id => document.getElementById(id);
    const friendToggle = byId('filter-friend-toggle');
    const friendSub = byId('filter-friend-sub');
    const friendPinToggle = byId('filter-friend-pin');
    const friendShowToggle = byId('filter-friend-show');
    const tradeToggle = byId('filter-trade-toggle');
    const tradeSub = byId('filter-trade-sub');
    const tradeRegion = byId('filter-trade-region');
    const tradeFav = byId('filter-trade-fav');
    const tradeHeat = byId('filter-trade-heat');
    const tradeVerdict = byId('filter-trade-verdict');
    const tradeMarket = byId('filter-trade-market');
    const wantedFilters = [
      [byId('filter-trade-uncollected'), KEYS.tradeUncollected, '「想要的异色」里的「未收集」'],
      [byId('filter-trade-first-stage'), KEYS.tradeFirstStage, '交换页和「想要的异色」里的「初始形态」'],
    ];
    const battleToggle = byId('filter-battle-toggle');
    const battleSub = byId('filter-battle-sub');
    const pcToggle = byId('filter-pc-toggle');
    const pcSubCard = byId('filter-pc-subcard');
    const pcBaseSortToggle = byId('filter-pc-base-sort');
    const pcTasteToggle = byId('filter-pc-taste');
    const pcNoSingleToggle = byId('filter-pc-no-single');
    const pcOldSpritesToggle = byId('filter-pc-old-sprites');
    const pikachuCapToggle = byId('filter-pikachu-cap');
    const pcOldSpritesCustomToggle = byId('filter-pc-old-sprites-custom');
    const pcOldSpritesCustomBox = byId('filter-pc-old-sprites-custom-box');
    const pcOldSpritesExcludeInput = byId('filter-pc-old-sprites-exclude');
    const pcMergeToggle = byId('filter-pc-merge');
    const penToggle = byId('filter-pen-toggle');
    const penSubCard = byId('filter-pen-subcard');
    const penXpEtaToggle = byId('filter-pen-xp-eta');
    const penSkipFeedToggle = byId('filter-pen-skip-feed');
    const foldEls = [...document.querySelectorAll('[data-filter-fold]')];
    const pcItemToggles = [...document.querySelectorAll('[data-pc-item]')];
    const penItemToggles = [...document.querySelectorAll('[data-pen-item]')];
    const berryToggle = byId('filter-berry-toggle');
    const familyToggle = byId('filter-family-caught-toggle');
    const megaTeamSel = byId('filter-mega-team-scale');
    const megaPcSel = byId('filter-mega-pc-scale');
    const megaAllySel = byId('filter-mega-ally-scale');
    const megaEnemySel = byId('filter-mega-enemy-scale');
    const note = byId('filter-status');

    // Prevent clicking switches inside <summary> from toggling fold
    for (const sw of [friendToggle, tradeToggle, battleToggle, pcToggle, penToggle, pcOldSpritesToggle]) {
      if (sw) sw.onclick = e => e.stopPropagation();
    }

    for (const det of foldEls) {
      det.addEventListener('toggle', () => {
        const map = {};
        for (const el of foldEls) map[el.dataset.filterFold] = el.open;
        void chrome.storage.local.set({ [KEYS.folds]: map }).catch(() => {});
      });
    }

    function clampScale(v) {
      const n = Number(v);
      return [1, 2, 3, 4, 5].includes(n) ? n : 1;
    }

    function sync(data) {
      const friendOn = data?.[KEYS.friend] !== false;
      if (friendToggle) friendToggle.checked = friendOn;
      if (friendSub) friendSub.hidden = !friendOn;
      if (friendPinToggle) friendPinToggle.checked = data?.[KEYS.friendPin] !== false;
      if (friendShowToggle) friendShowToggle.checked = data?.[KEYS.friendShow] !== false;

      const tradeOn = data?.[KEYS.trade] !== false;
      tradeToggle.checked = tradeOn;
      if (tradeSub) tradeSub.hidden = !tradeOn;
      tradeRegion.checked = data?.[KEYS.tradeRegion] !== false;
      tradeFav.checked = data?.[KEYS.tradeFav] !== false;
      if (tradeHeat) tradeHeat.checked = data?.[KEYS.tradeHeat] !== false;
      tradeVerdict.checked = data?.[KEYS.tradeVerdict] !== false;
      tradeMarket.checked = data?.[KEYS.tradeMarket] !== false;
      for (const [toggle, key] of wantedFilters) toggle.checked = data?.[key] !== false;

      const battleOn = data?.[KEYS.battle] !== false;
      if (battleToggle) battleToggle.checked = battleOn;
      if (battleSub) battleSub.hidden = !battleOn;

      const pcOn = data?.[KEYS.pc] !== false;
      pcToggle.checked = pcOn;
      if (pcSubCard) pcSubCard.hidden = !pcOn;
      if (pcBaseSortToggle) pcBaseSortToggle.checked = data?.[KEYS.pcBaseSort] !== false;
      pcTasteToggle.checked = data?.[KEYS.pcTaste] !== false;
      pcNoSingleToggle.checked = data?.[KEYS.pcNoSingle] === true;
      if (pcOldSpritesToggle) pcOldSpritesToggle.checked = data?.[KEYS.pcOldSprites] === true;
      if (pikachuCapToggle) pikachuCapToggle.checked = data?.[KEYS.pikachuCap] !== false;
      const customOn = data?.[KEYS.pcOldSpritesCustom] === true;
      if (pcOldSpritesCustomToggle) pcOldSpritesCustomToggle.checked = customOn;
      if (pcOldSpritesCustomBox) pcOldSpritesCustomBox.hidden = !customOn;
      if (pcOldSpritesExcludeInput && document.activeElement !== pcOldSpritesExcludeInput) {
        pcOldSpritesExcludeInput.value = typeof data?.[KEYS.pcOldSpritesExclude] === 'string' ? data[KEYS.pcOldSpritesExclude] : '';
      }
      pcMergeToggle.checked = data?.[KEYS.pcMerge] !== false;

      const penOn = data?.[KEYS.pen] != null ? data[KEYS.pen] !== false : pcOn;
      if (penToggle) penToggle.checked = penOn;
      if (penSubCard) penSubCard.hidden = !penOn;
      if (penXpEtaToggle) penXpEtaToggle.checked = data?.[KEYS.penXpEta] !== false;
      if (penSkipFeedToggle) penSkipFeedToggle.checked = data?.[KEYS.penSkipFeed] === true;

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

      const foldMap = data?.[KEYS.folds] && typeof data[KEYS.folds] === 'object' ? data[KEYS.folds] : null;
      if (foldMap) {
        for (const el of foldEls) {
          const k = el.dataset.filterFold;
          if (k in foldMap) el.open = foldMap[k] === true;
        }
      }
    }

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[KEYS.tradeVerdict]) {
        tradeVerdict.checked = changes[KEYS.tradeVerdict].newValue !== false;
      }
    });

    async function refresh() {
      try {
        const data = await chrome.storage.local.get(Object.values(KEYS));
        sync(data);
      } catch {}
    }

    if (friendToggle) {
      friendToggle.onchange = async () => {
        const val = friendToggle.checked;
        if (friendSub) friendSub.hidden = !val;
        await chrome.storage.local.set({ [KEYS.friend]: val }).catch(() => {});
        note.textContent = val ? '已开启好友页面优化。' : '已关闭好友页面优化。';
      };
    }

    if (friendPinToggle) {
      friendPinToggle.onchange = async () => {
        await chrome.storage.local.set({ [KEYS.friendPin]: friendPinToggle.checked }).catch(() => {});
        note.textContent = (friendPinToggle.checked ? '已开启' : '已关闭') + '亲友标记。';
      };
    }

    if (friendShowToggle) {
      friendShowToggle.onchange = async () => {
        await chrome.storage.local.set({ [KEYS.friendShow]: friendShowToggle.checked }).catch(() => {});
        note.textContent = (friendShowToggle.checked ? '已开启' : '已关闭') + '显示亲友。';
      };
    }

    tradeToggle.onchange = async () => {
      const val = tradeToggle.checked;
      if (tradeSub) tradeSub.hidden = !val;
      await chrome.storage.local.set({ [KEYS.trade]: val }).catch(() => {});
      note.textContent = val ? '已开启交换界面优化。' : '已关闭交换界面优化。';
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

    tradeMarket.onchange = async () => {
      await chrome.storage.local.set({ [KEYS.tradeMarket]: tradeMarket.checked }).catch(() => {});
    };

    tradeVerdict.onchange = async () => {
      await chrome.storage.local.set({ [KEYS.tradeVerdict]: tradeVerdict.checked }).catch(() => {});
      note.textContent = (tradeVerdict.checked ? '已开启' : '已关闭') + '交换判定显示。';
    };

    for (const [toggle, key, name] of wantedFilters) {
      toggle.onchange = async () => {
        await chrome.storage.local.set({ [key]: toggle.checked }).catch(() => {});
        note.textContent = (toggle.checked ? '已显示' : '已隐藏') + name + '按钮。';
      };
    }

    if (battleToggle) {
      battleToggle.onchange = async () => {
        const val = battleToggle.checked;
        if (battleSub) battleSub.hidden = !val;
        await chrome.storage.local.set({ [KEYS.battle]: val }).catch(() => {});
        note.textContent = val ? '已开启战斗页面优化。' : '已关闭战斗页面优化。';
      };
    }

    pcToggle.onchange = async () => {
      const val = pcToggle.checked;
      if (pcSubCard) pcSubCard.hidden = !val;
      await chrome.storage.local.set({ [KEYS.pc]: val }).catch(() => {});
      note.textContent = val ? '已开启电脑快捷筛选。' : '已关闭电脑快捷筛选。';
    };

    if (pcBaseSortToggle) {
      pcBaseSortToggle.onchange = async () => {
        await chrome.storage.local.set({ [KEYS.pcBaseSort]: pcBaseSortToggle.checked }).catch(() => {});
        note.textContent = (pcBaseSortToggle.checked ? '已开启' : '已关闭') + '能力值排序。';
      };
    }

    pcTasteToggle.onchange = async () => {
      await chrome.storage.local.set({ [KEYS.pcTaste]: pcTasteToggle.checked }).catch(() => {});
      note.textContent = (pcTasteToggle.checked ? '已开启' : '已关闭') + '显示当前口味数据。';
    };

    pcMergeToggle.onchange = async () => {
      await chrome.storage.local.set({ [KEYS.pcMerge]: pcMergeToggle.checked }).catch(() => {});
      note.textContent = pcMergeToggle.checked ? '已把电脑快捷筛选整合进「蛛筛」。' : '电脑快捷筛选已恢复为整排按钮。';
    };

    pcNoSingleToggle.onchange = async () => {
      await chrome.storage.local.set({ [KEYS.pcNoSingle]: pcNoSingleToggle.checked }).catch(() => {});
      note.textContent = (pcNoSingleToggle.checked ? '已开启' : '已关闭') + '排除单段进化。';
    };

    if (pcOldSpritesToggle) {
      pcOldSpritesToggle.onchange = async () => {
        await chrome.storage.local.set({ [KEYS.pcOldSprites]: pcOldSpritesToggle.checked }).catch(() => {});
        note.textContent = pcOldSpritesToggle.checked ? '已开启还原原版立绘与图标位置。' : '已恢复游戏新版图标与位置。';
      };
    }

    if (pikachuCapToggle) {
      pikachuCapToggle.onchange = async () => {
        await chrome.storage.local.set({ [KEYS.pikachuCap]: pikachuCapToggle.checked }).catch(() => {});
        note.textContent = pikachuCapToggle.checked ? '圣诞皮卡丘已换成帽子皮卡丘。' : '已恢复圣诞皮卡丘原来的样子。';
      };
    }
    if (pcOldSpritesCustomToggle) {
      pcOldSpritesCustomToggle.onchange = async () => {
        const val = pcOldSpritesCustomToggle.checked;
        if (pcOldSpritesCustomBox) pcOldSpritesCustomBox.hidden = !val;
        await chrome.storage.local.set({ [KEYS.pcOldSpritesCustom]: val }).catch(() => {});
        note.textContent = val ? '已开启自定义还原（填入编号将保留新版图标）。' : '已关闭自定义还原（全部使用原版立绘）。';
      };
    }

    if (pcOldSpritesExcludeInput) {
      let saveTimer = null;
      const saveExclude = () => {
        clearTimeout(saveTimer);
        saveTimer = setTimeout(() => {
          void chrome.storage.local.set({ [KEYS.pcOldSpritesExclude]: pcOldSpritesExcludeInput.value }).catch(() => {});
        }, 200);
      };
      pcOldSpritesExcludeInput.oninput = saveExclude;
      pcOldSpritesExcludeInput.onchange = () => {
        clearTimeout(saveTimer);
        void chrome.storage.local.set({ [KEYS.pcOldSpritesExclude]: pcOldSpritesExcludeInput.value }).catch(() => {});
      };
    }

    if (penToggle) {
      penToggle.onchange = async () => {
        const val = penToggle.checked;
        if (penSubCard) penSubCard.hidden = !val;
        await chrome.storage.local.set({ [KEYS.pen]: val }).catch(() => {});
        note.textContent = val ? '已开启培育屋快捷筛选。' : '已关闭培育屋快捷筛选。';
      };
    }

    if (penXpEtaToggle) {
      penXpEtaToggle.onchange = async () => {
        await chrome.storage.local.set({ [KEYS.penXpEta]: penXpEtaToggle.checked }).catch(() => {});
        note.textContent = (penXpEtaToggle.checked ? '已开启' : '已关闭') + '寄养中满级时间显示。';
      };
    }

    if (penSkipFeedToggle) {
      penSkipFeedToggle.onchange = async () => {
        await chrome.storage.local.set({ [KEYS.penSkipFeed]: penSkipFeedToggle.checked }).catch(() => {});
        note.textContent = (penSkipFeedToggle.checked ? '已开启' : '已关闭') + '培育屋跳过喂果动画。';
      };
    }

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
