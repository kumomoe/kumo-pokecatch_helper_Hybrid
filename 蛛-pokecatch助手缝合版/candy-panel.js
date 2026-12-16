(() => {
  'use strict';

  const DEFAULT_RARE_CANDY_XP = 4_000_000;
  const CANDY_ITEMS = [
    ['exp-candy-s', '经验糖果 S'],
    ['exp-candy-m', '经验糖果 M'],
    ['exp-candy-xl', '经验糖果 XL'],
    ['exp-candy-big', '超大经验糖果'],
    ['rare-candy', '神奇糖果'],
  ];
  const EXP_KEYS = ['exp-candy-big', 'exp-candy-xl', 'exp-candy-m', 'exp-candy-s'];
  const STORAGE_KEYS = {
    mode: 'spiderCandyMode',
    pref: 'spiderCandyPref',
    rareXp: 'spiderCandyRareXp',
    rankedOnly: 'spiderCandyRankedOnly',
    shinyOnly: 'spiderCandyShinyOnly',
    legendOnly: 'spiderCandyLegendOnly',
  };
  const numFmt = new Intl.NumberFormat('zh-CN');

  function setup(send) {
    const byId = id => document.getElementById(id);
    const module = byId('candy-module');
    const stockGrid = byId('candy-stock-grid');
    const modeSel = byId('candy-mode');
    const prefWrap = byId('candy-pref-wrap');
    const prefSel = byId('candy-pref');
    const rareWrap = byId('candy-rare-wrap');
    const rareInput = byId('candy-rare-xp');
    const modeNote = byId('candy-mode-note');
    const searchInput = byId('candy-search');
    const rankedOnlyCb = byId('candy-ranked-only');
    const shinyOnlyCb = byId('candy-shiny-only');
    const legendOnlyCb = byId('candy-legend-only');
    const refreshBtn = byId('candy-refresh');
    const summaryEl = byId('candy-summary');
    const statusEl = byId('candy-status');
    const listEl = byId('candy-mon-list');
    const confirmDialog = byId('candy-confirm');
    const confirmSummary = byId('candy-confirm-summary');
    const confirmList = byId('candy-confirm-list');
    const confirmCancel = byId('candy-confirm-cancel');
    const confirmGo = byId('candy-confirm-go');

    let candyMode = 'inventory';
    let candyPref = 'save-rare';
    let rareCandyXpValue = 0;
    let rankedOnly = true;
    let shinyOnly = false;
    let legendOnly = false;
    let latest = null;
    let signature = '';
    let loading = false;
    let feeding = false;
    let pendingConfirm = null;
    const expanded = new Set();

    try {
      if (localStorage.getItem(STORAGE_KEYS.mode) === 'value') candyMode = 'value';
      const p = localStorage.getItem(STORAGE_KEYS.pref);
      if (['save-rare', 'save-exp', 'exp-only'].includes(p)) candyPref = p;
      const rv = Number(localStorage.getItem(STORAGE_KEYS.rareXp));
      if (Number.isSafeInteger(rv) && rv > 0) rareCandyXpValue = rv;
      if (localStorage.getItem(STORAGE_KEYS.rankedOnly) === '0') rankedOnly = false;
      if (localStorage.getItem(STORAGE_KEYS.shinyOnly) === '1') shinyOnly = true;
      if (localStorage.getItem(STORAGE_KEYS.legendOnly) === '1') legendOnly = true;
    } catch {}

    modeSel.value = candyMode;
    prefSel.value = candyPref;
    rareInput.value = rareCandyXpValue || '';
    rankedOnlyCb.checked = rankedOnly;
    shinyOnlyCb.checked = shinyOnly;
    legendOnlyCb.checked = legendOnly;

    function node(tag, text, className) {
      const el = document.createElement(tag);
      if (text !== undefined && text !== null) el.textContent = text;
      if (className) el.className = className;
      return el;
    }

    function levelXpNeed(level, rank) {
      const r = Math.max(0, Math.min((latest?.xp?.length || 1) - 1, Math.floor(+rank || 0)));
      return Number(latest?.xp?.[r]?.[level]) || 1;
    }

    function xpToLevel(mon, targetLevel) {
      const start = Math.max(1, Math.floor(+mon.level || 1));
      let total = -Math.max(0, +mon.xp || 0);
      for (let lv = start; lv < targetLevel; lv++) total += levelXpNeed(lv, mon.rank);
      return Math.max(0, total);
    }

    function simulateCandyXp(mon, amount) {
      let level = Math.max(1, Math.floor(+mon.level || 1));
      let xp = Math.max(0, +mon.xp || 0) + Math.max(0, Math.round(amount));
      while (level < 100) {
        const need = levelXpNeed(level, mon.rank);
        if (xp < need) break;
        xp -= need;
        level++;
      }
      if (level >= 100) xp = 0;
      return { level, xp };
    }

    function planXp(plan, values) {
      return Object.entries(plan).reduce((sum, [key, count]) => sum + (values[key] || 0) * count, 0);
    }

    function bestCandyCombination(requiredXp, limits, values) {
      if (requiredXp <= 0) return { plan: {}, xp: 0, count: 0 };
      let best = null;
      const walk = (index, remaining, plan) => {
        if (index >= EXP_KEYS.length) {
          const xp = planXp(plan, values);
          if (xp < requiredXp) return;
          const count = Object.values(plan).reduce((sum, n) => sum + n, 0);
          const score = [xp - requiredXp, count];
          if (!best || score[0] < best.score[0] || (score[0] === best.score[0] && score[1] < best.score[1])) {
            best = { plan: { ...plan }, xp, count, score };
          }
          return;
        }
        const key = EXP_KEYS[index];
        const value = values[key] || 1;
        const max = Math.max(0, Math.floor(limits[key] ?? Math.ceil(requiredXp / value) + 2));
        const pivot = Math.max(0, Math.ceil(remaining / value));
        const choices = new Set([0, max]);
        for (let d = -2; d <= 2; d++) choices.add(Math.max(0, Math.min(max, pivot + d)));
        for (const count of choices) {
          if (count) plan[key] = count;
          else delete plan[key];
          walk(index + 1, remaining - count * value, plan);
        }
        delete plan[key];
      };
      walk(0, requiredXp, {});
      return best;
    }

    function optimalInventoryCandyPlan(mon, items, values) {
      const rareStock = Math.max(0, Math.floor(+items?.['rare-candy'] || 0));
      const limits = Object.fromEntries(Object.keys(values).map(k => [k, Math.max(0, Math.floor(+items?.[k] || 0))]));
      const maxExpLevel = simulateCandyXp(mon, planXp(limits, values)).level;
      const maxFinalLevel = Math.min(100, maxExpLevel + rareStock);
      const targetBeforeRare = candyPref === 'save-exp'
        ? Math.max(Math.floor(+mon.level || 1), maxFinalLevel - rareStock)
        : maxExpLevel;
      const required = xpToLevel(mon, targetBeforeRare);
      let ownedPlan = bestCandyCombination(required, limits, values);
      if (!ownedPlan) {
        ownedPlan = { plan: { ...limits }, xp: planXp(limits, values) };
      }
      const expXp = ownedPlan?.xp || 0;
      const afterExp = simulateCandyXp(mon, expXp);
      const rareUsed = candyPref === 'exp-only' ? 0 : Math.min(rareStock, Math.max(0, 100 - afterExp.level));
      const finalLevel = Math.min(100, afterExp.level + rareUsed);
      return {
        owned: ownedPlan?.plan || {},
        afterExp: afterExp.level,
        rareUsed,
        finalLevel,
        expXp,
        missingLevels: Math.max(0, 100 - finalLevel),
      };
    }

    function valueCandyPlan(mon, items, values, rareValue) {
      const start = Math.max(1, Math.min(100, Math.floor(+mon.level || 1)));
      let switchLevel = 100, requiredXp = 0, lowestCost = Infinity;
      let xp = -Math.max(0, +mon.xp || 0);
      for (let lv = start; lv <= 100; lv++) {
        const needed = Math.max(0, xp);
        const cost = needed / rareValue + (100 - lv);
        if (cost <= lowestCost) {
          switchLevel = lv;
          requiredXp = needed;
          lowestCost = cost;
        }
        if (lv < 100) xp += levelXpNeed(lv, mon.rank);
      }
      const limits = Object.fromEntries(Object.keys(values).map(k => [k, Math.max(0, Math.floor(+items?.[k] || 0))]));
      const missingXp = Math.max(0, requiredXp - planXp(limits, values));
      const rareStock = Math.max(0, Math.floor(+items?.['rare-candy'] || 0));
      const combination = missingXp ? null : bestCandyCombination(requiredXp, limits, values);
      const expXp = combination?.xp || 0;
      const afterExp = combination ? simulateCandyXp(mon, expXp).level : switchLevel;
      const rareUsed = 100 - afterExp;
      const missingRare = Math.max(0, rareUsed - rareStock);
      return {
        owned: combination?.plan || {},
        afterExp,
        rareUsed,
        finalLevel: 100,
        requiredXp,
        missingXp,
        missingRare,
        switchLevel,
        waiting: !combination || missingRare > 0,
      };
    }

    function planText(plan) {
      const names = Object.fromEntries(CANDY_ITEMS);
      return ['exp-candy-s', 'exp-candy-m', 'exp-candy-xl', 'exp-candy-big']
        .filter(k => plan?.[k] > 0)
        .map(k => names[k] + '×' + plan[k])
        .join('、') || '无';
    }

    function syncModeUI() {
      const isValue = candyMode === 'value';
      prefWrap.hidden = isValue;
      rareWrap.hidden = !isValue;
      modeNote.textContent = isValue
        ? '留空按 ' + numFmt.format(DEFAULT_RARE_CANDY_XP) + ' XP 折算。数值越高，越晚切换神奇糖果；库存不足时列出缺口。'
        : candyPref === 'save-exp'
          ? '在可达到相同等级的前提下，优先保留经验糖果，把神奇糖果用在最高等级。'
          : candyPref === 'exp-only'
            ? '保留全部神奇糖果，仅使用经验糖果升级。'
            : '优先用经验糖果升级，神奇糖果只补剩余等级。';
    }

    function renderStock() {
      if (!latest?.items) {
        stockGrid.replaceChildren();
        return;
      }
      const frag = document.createDocumentFragment();
      for (const [key, label] of CANDY_ITEMS) {
        const card = node('div', '', 'candy-stock-item');
        const xpVal = latest.values?.[key];
        card.append(
          node('span', label),
          node('strong', '×' + numFmt.format(latest.items[key] || 0)),
          node('small', xpVal ? numFmt.format(xpVal) + ' XP' : '直升 1 级')
        );
        frag.append(card);
      }
      stockGrid.replaceChildren(frag);
    }

    function openConfirm(mon, feedingMap, plan) {
      const names = Object.fromEntries(CANDY_ITEMS);
      confirmSummary.textContent = `确认给 ${mon.shiny ? '✨ ' : ''}${mon.name}（Lv.${mon.level} / ${mon.rank} 阶）喂食以下库存糖果？每次最多 1000 颗，满级或点击停止后结束。`;
      const items = [...EXP_KEYS, 'rare-candy'].filter(k => feedingMap[k] > 0);
      confirmList.replaceChildren(...items.map(k => node('li', `${names[k]} × ${feedingMap[k]}`)));
      pendingConfirm = { mon, feedingMap, plan };
      if (!confirmDialog.open) confirmDialog.showModal();
    }

    async function executeFeed({ mon, feedingMap, plan }) {
      if (feeding) return;
      feeding = true;
      setControlsDisabled(true);
      statusEl.textContent = `正在按最新经验值计算并给 ${mon.name} 喂糖…（可随时点击停止）`;
      try {
        let targetMon = mon;
        let liveMap = feedingMap;
        let livePlan = plan;
        const fresh = await send('mega-candy-state');
        if (fresh && !fresh.error && Array.isArray(fresh.mons)) {
          latest = fresh;
          const found = fresh.mons.find(m => m.uid === mon.uid);
          if (!found) {
            statusEl.textContent = `${mon.name} 已满级或当前不可用。`;
            return;
          }
          targetMon = found;
          const rareVal = rareCandyXpValue || DEFAULT_RARE_CANDY_XP;
          livePlan = candyMode === 'value'
            ? valueCandyPlan(targetMon, fresh.items, fresh.values, rareVal)
            : optimalInventoryCandyPlan(targetMon, fresh.items, fresh.values);
          if (livePlan.waiting) {
            statusEl.textContent = '当前库存不足以按方案完成喂食，已停止以避免浪费神奇糖果。';
            return;
          }
          if (Number.isFinite(plan?.rareUsed) && livePlan.rareUsed > plan.rareUsed) {
            statusEl.textContent = `实时重算需消耗 ${livePlan.rareUsed} 颗神奇糖果（高于确认时的 ${plan.rareUsed} 颗），已自动拦截避免误消耗。`;
            return;
          }
          liveMap = { ...livePlan.owned };
          if (livePlan.rareUsed > 0) liveMap['rare-candy'] = livePlan.rareUsed;
          if (!Object.values(liveMap).some(n => n > 0)) {
            statusEl.textContent = `${targetMon.name} 暂无需要喂食的糖果。`;
            return;
          }
        }
        const snapshot = JSON.stringify([targetMon.id, targetMon.rank || 0]);
        const res = await send('mega-candy-feed', {
          options: { uid: targetMon.uid, snapshot, items: liveMap, expTarget: livePlan.afterExp }
        });
        const used = Object.values(res?.used || {}).reduce((s, n) => s + n, 0);
        if (res?.error) {
          statusEl.textContent = `喂糖未完成：${res.error}` + (used ? ` · 已用 ${used} 颗` : '');
        } else if (res?.cancelled) {
          statusEl.textContent = (used ? `已停止喂糖 · 已用 ${used} 颗` : '已取消喂糖') + (res.level ? ` · Lv.${res.level}` : '');
        } else {
          statusEl.textContent = `喂食完成 · 已用 ${used} 颗` + (res?.level ? ` · Lv.${res.level}` : '');
        }
      } finally {
        feeding = false;
        setControlsDisabled(false);
        signature = '';
        void refresh(true);
      }
    }

    function setControlsDisabled(disabled) {
      modeSel.disabled = disabled;
      prefSel.disabled = disabled;
      rareInput.disabled = disabled;
      rankedOnlyCb.disabled = disabled;
      shinyOnlyCb.disabled = disabled;
      legendOnlyCb.disabled = disabled;
      refreshBtn.disabled = disabled;
      for (const btn of listEl.querySelectorAll('.candy-feed-btn')) btn.disabled = disabled;
      for (const btn of listEl.querySelectorAll('.candy-stop-btn')) btn.hidden = !disabled;
    }

    function renderMons() {
      syncModeUI();
      if (!latest?.mons) {
        summaryEl.textContent = '等待游戏载入…';
        listEl.replaceChildren();
        return;
      }
      const query = searchInput.value.trim().toLowerCase();
      const filtered = latest.mons
        .filter(m => (!rankedOnly || m.rank > 0) && (!shinyOnly || m.shiny) && (!legendOnly || m.legendary))
        .filter(m => !query || m.name.toLowerCase().includes(query) || String(m.id) === query)
        .sort((a, b) => (b.rank - a.rank) || (b.level - a.level) || (a.id - b.id));
      summaryEl.textContent = `${filtered.length} 只待培养（未满 100 级）· 每份方案独立核对当前库存`;
      if (!filtered.length) {
        listEl.replaceChildren(node('p', '没有符合当前筛选条件的未满级宝可梦。', 'loop-plan-empty'));
        return;
      }
      const rareValue = rareCandyXpValue || DEFAULT_RARE_CANDY_XP;
      const largestCandyXp = Math.max(...Object.values(latest.values || { a: 1 }));
      const frag = document.createDocumentFragment();
      for (const mon of filtered) {
        const details = document.createElement('details');
        details.className = 'candy-mon-card';
        const summary = document.createElement('summary');
        const left = node('span', (mon.shiny ? '✨ ' : '') + mon.name, 'candy-mon-name');
        const meta = node('span', `${mon.rank} 阶 · Lv.${mon.level}`, 'candy-mon-meta');
        summary.append(left, meta);
        details.append(summary);

        let built = false;
        const buildBody = () => {
          if (built) return;
          built = true;
          const body = node('div', '', 'candy-mon-body');
          const plan = candyMode === 'value'
            ? valueCandyPlan(mon, latest.items, latest.values, rareValue)
            : optimalInventoryCandyPlan(mon, latest.items, latest.values);
          const ownedTxt = planText(plan.owned);
          meta.textContent = plan.waiting
            ? `${mon.rank} 阶 · Lv.${mon.level} → Lv.100（待补齐）`
            : `${mon.rank} 阶 · Lv.${mon.level} → Lv.${plan.finalLevel}`;

          const steps = [];
          if (candyMode === 'value' && plan.requiredXp > 0) {
            steps.push(`经验糖先升到 Lv.${plan.switchLevel}，需 ${numFmt.format(plan.requiredXp)} XP` + (ownedTxt === '无' ? '' : `（${ownedTxt}）`));
          } else if (ownedTxt !== '无') {
            steps.push(`使用库存经验糖：${ownedTxt}`);
          }
          if (plan.rareUsed > 0) steps.push(`从 Lv.${plan.afterExp} 起使用神奇糖果 ×${plan.rareUsed}`);
          if (!steps.length) steps.push('暂无可用糖果库存');

          const ol = document.createElement('ol');
          ol.className = 'candy-step-list';
          for (const s of steps) ol.append(node('li', s));
          body.append(ol);

          if (plan.waiting) {
            const gaps = [];
            if (plan.missingXp) gaps.push(`经验糖果还差 ${numFmt.format(plan.missingXp)} XP（补 ${Math.ceil(plan.missingXp / largestCandyXp)} 颗最大经验糖即可覆盖）`);
            if (plan.missingRare) gaps.push(`神奇糖果还差 ${plan.missingRare} 颗`);
            body.append(node('p', gaps.join('；'), 'candy-gap'));
            details.append(body);
            return;
          }
          if (plan.missingLevels) {
            body.append(node('p', `还差 ${plan.missingLevels} 级满级（可再补神奇糖果 ×${plan.missingLevels}）`, 'candy-gap'));
          }

          const feedingMap = { ...plan.owned };
          if (plan.rareUsed > 0) feedingMap['rare-candy'] = plan.rareUsed;
          const canFeed = Object.values(feedingMap).some(n => n > 0);
          const actions = node('div', '', 'candy-mon-actions');
          const feedBtn = node('button', '一键喂食库存', 'loop-start-btn candy-feed-btn');
          feedBtn.type = 'button';
          feedBtn.disabled = !canFeed || feeding;
          feedBtn.onclick = () => openConfirm(mon, feedingMap, plan);
          const stopBtn = node('button', '停止', 'loop-stop-btn candy-stop-btn');
          stopBtn.type = 'button';
          stopBtn.hidden = !feeding;
          stopBtn.onclick = () => { void send('mega-candy-stop'); };
          actions.append(feedBtn, stopBtn);
          body.append(actions);
          details.append(body);
        };

        details.addEventListener('toggle', () => {
          if (details.open) { expanded.add(mon.uid); buildBody(); }
          else expanded.delete(mon.uid);
        });
        if (expanded.has(mon.uid)) {
          details.open = true;
          buildBody();
        }
        frag.append(details);
      }
      listEl.replaceChildren(frag);
    }

    async function refresh(force = false) {
      if (module.hidden || loading || feeding) return;
      loading = true;
      try {
        const data = await send('mega-candy-state');
        if (!data || data.error) {
          statusEl.textContent = data?.error || '暂未读到游戏糖果数据。';
          return;
        }
        const nextSig = JSON.stringify([data.items, data.mons]);
        if (force || nextSig !== signature) {
          signature = nextSig;
          latest = data;
          renderStock();
          renderMons();
          if (!feeding && statusEl.textContent.startsWith('暂未读到')) statusEl.textContent = '';
        }
      } finally {
        loading = false;
      }
    }

    modeSel.onchange = () => {
      candyMode = modeSel.value === 'value' ? 'value' : 'inventory';
      try { localStorage.setItem(STORAGE_KEYS.mode, candyMode); } catch {}
      renderMons();
    };
    prefSel.onchange = () => {
      candyPref = prefSel.value;
      try { localStorage.setItem(STORAGE_KEYS.pref, candyPref); } catch {}
      renderMons();
    };
    rareInput.onchange = () => {
      const val = Math.floor(Number(rareInput.value));
      rareCandyXpValue = Number.isSafeInteger(val) && val > 0 ? val : 0;
      rareInput.value = rareCandyXpValue || '';
      try { localStorage.setItem(STORAGE_KEYS.rareXp, String(rareCandyXpValue)); } catch {}
      renderMons();
    };
    rankedOnlyCb.onchange = () => {
      rankedOnly = rankedOnlyCb.checked;
      try { localStorage.setItem(STORAGE_KEYS.rankedOnly, rankedOnly ? '1' : '0'); } catch {}
      renderMons();
    };
    shinyOnlyCb.onchange = () => {
      shinyOnly = shinyOnlyCb.checked;
      try { localStorage.setItem(STORAGE_KEYS.shinyOnly, shinyOnly ? '1' : '0'); } catch {}
      renderMons();
    };
    legendOnlyCb.onchange = () => {
      legendOnly = legendOnlyCb.checked;
      try { localStorage.setItem(STORAGE_KEYS.legendOnly, legendOnly ? '1' : '0'); } catch {}
      renderMons();
    };
    searchInput.oninput = () => renderMons();
    refreshBtn.onclick = () => { signature = ''; void refresh(true); };

    confirmCancel.onclick = () => { pendingConfirm = null; confirmDialog.close(); };
    confirmGo.onclick = () => {
      const task = pendingConfirm;
      pendingConfirm = null;
      confirmDialog.close();
      if (task) void executeFeed(task);
    };

    syncModeUI();
    return { refresh };
  }

  window.SpiderCandyPanel = { setup };
})();
