(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const TIER_LABELS = { 0: '常见', 1: '少见', 2: '稀有' };
  const TARGET_LABELS = { 0: '少见', 1: '稀有' };

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null && text !== '') node.textContent = String(text);
    if (className) node.className = className;
    return node;
  }

  function setup(send) {
    const statusEl = byId('craft-status');
    const stopBtn = byId('craft-stop');
    const btnCommon = byId('craft-common-btn');
    const btnUncommon = byId('craft-uncommon-btn');
    const selectEl = byId('craft-gem-select');
    const countInput = byId('craft-count');
    const maxBtn = byId('craft-max-btn');
    const customBtn = byId('craft-custom-btn');
    const stockEl = byId('craft-stock');
    const stockSummaryCount = byId('craft-stock-summary-count');
    const rankTargetEl = byId('craft-rank-target');
    const rankSearchEl = byId('craft-rank-search');
    const rankTypeEl = byId('craft-rank-type');
    const rankShinyBtn = byId('craft-rank-shiny');
    const rankLegendBtn = byId('craft-rank-legend');
    const rankFavBtn = byId('craft-rank-fav');
    const rankRefreshBtn = byId('craft-rank-refresh');
    const rankStatusEl = byId('craft-rank-status');
    const rankListEl = byId('craft-rank-list');
    const TIER_ALL = ['常见', '少见', '稀有', '传说', '至尊'];
    const TYPE_ZH = { normal:'一般',fire:'火',water:'水',grass:'草',electric:'电',ice:'冰',fighting:'格斗',poison:'毒',ground:'地面',flying:'飞行',psychic:'超能力',bug:'虫',rock:'岩石',ghost:'幽灵',dragon:'龙',dark:'恶',steel:'钢',fairy:'妖精' };
    let rankData = null;
    let rankFilters = { shiny: false, legend: false, fav: false };
    const dialog = byId('craft-confirm');
    const dialogTitle = byId('craft-confirm-title');
    const dialogSummary = byId('craft-confirm-summary');
    const dialogList = byId('craft-confirm-list');
    const dialogCancel = byId('craft-confirm-cancel');
    const dialogGo = byId('craft-confirm-go');

    let latest = null;
    let busy = false;
    let pendingPlan = null;
    let pollTimer = null;

    function schedulePoll() {
      clearTimeout(pollTimer);
      if (latest?.execution?.running) {
        pollTimer = setTimeout(() => void refresh(), 800);
      }
    }

    function fusableOf(tier) {
      return (latest?.gems || []).filter(g => g.tier === tier && g.maxCraft > 0);
    }

    function selectedGem() {
      const key = selectEl.value;
      return (latest?.gems || []).find(g => g.key === key) || null;
    }

    function openConfirm(title, items) {
      if (!items.length) return;
      pendingPlan = items;
      dialogTitle.textContent = title;
      const totalTimes = items.reduce((s, x) => s + x.count, 0);
      const totalCost = items.reduce((s, x) => s + x.count * x.cost, 0);
      dialogSummary.textContent = `共 ${items.length} 种宝石，合计消耗 ${totalCost} 颗 → 合成 ${totalTimes} 颗高阶宝石。确认后将在游戏内自动点击完成：`;
      dialogList.replaceChildren();
      for (const item of items) {
        const li = el('li', `${item.name}：消耗 ${item.count * item.cost} 颗 → 合成 ${item.count} 颗${item.toName}`);
        dialogList.append(li);
      }
      if (!dialog.open) dialog.showModal();
    }

    function render() {
      const data = latest;
      const exec = data?.execution || { running: false, message: '' };
      const running = !!exec.running;
      const connected = !!(data && !data.error);
      stopBtn.hidden = !running;
      stopBtn.disabled = busy;

      if (!data) {
        statusEl.textContent = '等待读取游戏存档…';
      } else if (data.error) {
        statusEl.textContent = data.error;
      } else if (running) {
        statusEl.textContent = exec.message || '正在自动合成宝石…';
      } else if (exec.message) {
        statusEl.textContent = exec.message;
      } else {
        statusEl.textContent = '就绪 · 3 颗同属性同稀有度宝石可合成 1 颗高一阶宝石。';
      }

      const commonList = fusableOf(0);
      const uncommonList = fusableOf(1);
      const commonTotal = commonList.reduce((s, g) => s + g.maxCraft, 0);
      const uncommonTotal = uncommonList.reduce((s, g) => s + g.maxCraft, 0);

      btnCommon.textContent = commonTotal > 0 ? `常见 → 少见（可合 ${commonTotal} 次）` : '常见 → 少见（暂无可合）';
      btnUncommon.textContent = uncommonTotal > 0 ? `少见 → 稀有（可合 ${uncommonTotal} 次）` : '少见 → 稀有（暂无可合）';
      btnCommon.disabled = busy || running || !connected || commonTotal <= 0;
      btnUncommon.disabled = busy || running || !connected || uncommonTotal <= 0;

      // Update select options preserving current selection
      const fusable = [...commonList, ...uncommonList];
      const prevKey = selectEl.value;
      const sig = fusable.map(g => `${g.key}:${g.have}:${g.maxCraft}`).join('|');
      if (selectEl.dataset.sig !== sig) {
        selectEl.dataset.sig = sig;
        selectEl.replaceChildren();
        if (!fusable.length) {
          const opt = el('option', '暂无可合成的宝石（库存均不足 3 颗）');
          opt.value = '';
          selectEl.append(opt);
        } else {
          for (const tier of [0, 1]) {
            const groupItems = fusable.filter(g => g.tier === tier);
            if (!groupItems.length) continue;
            const grp = document.createElement('optgroup');
            grp.label = `${TIER_LABELS[tier]} → ${TARGET_LABELS[tier]}`;
            for (const g of groupItems) {
              const opt = el('option', `${g.name}（库存 ${g.have}，最多合 ${g.maxCraft} 次）`);
              opt.value = g.key;
              grp.append(opt);
            }
            selectEl.append(grp);
          }
          if (fusable.some(g => g.key === prevKey)) selectEl.value = prevKey;
        }
      }

      const cur = selectedGem();
      selectEl.disabled = busy || running || !connected || !fusable.length;
      countInput.disabled = busy || running || !connected || !cur;
      maxBtn.disabled = busy || running || !connected || !cur;
      if (cur) {
        countInput.max = String(cur.maxCraft);
        const curVal = Math.floor(Number(countInput.value) || 0);
        if (curVal < 1) countInput.value = '1';
        else if (curVal > cur.maxCraft) countInput.value = String(cur.maxCraft);
      } else {
        countInput.max = '1';
        countInput.value = '1';
      }
      const wantCount = Math.floor(Number(countInput.value) || 0);
      customBtn.disabled = busy || running || !connected || !cur || wantCount < 1 || wantCount > cur.maxCraft;

      // Render compact stock overview
      stockEl.replaceChildren();
      if (stockSummaryCount) {
        const totalKinds = (data?.gems || []).filter(g => g.tier <= 1).length;
        const totalCraft = commonTotal + uncommonTotal;
        stockSummaryCount.textContent = connected ? `可合 ${totalCraft} 次 · ${totalKinds} 种` : '';
      }
      if (!connected) return;
      const allGems = data.gems || [];
      if (!allGems.length) {
        stockEl.append(el('p', '地下通道宝石库存为空。'));
        return;
      }
      for (const tier of [0, 1]) {
        const rows = allGems.filter(g => g.tier === tier);
        if (!rows.length) continue;
        const sec = el('div', '', 'craft-stock-group');
        sec.append(el('h4', `${TIER_LABELS[tier]}宝石（${rows.length} 种）`));
        const chips = el('div', '', 'craft-chips');
        for (const g of rows) {
          const chip = el('span', `${g.typeName} ×${g.have}${g.maxCraft > 0 ? `（可合${g.maxCraft}）` : ''}`, 'craft-chip' + (g.maxCraft > 0 ? ' ready' : ''));
          chips.append(chip);
        }
        sec.append(chips);
        stockEl.append(sec);
      }
    }

    btnCommon.onclick = () => {
      const items = fusableOf(0).map(g => ({ key: g.key, name: g.name, toName: g.toName, cost: g.cost, count: g.maxCraft }));
      openConfirm('确认批量合成：常见 → 少见', items);
    };

    btnUncommon.onclick = () => {
      const items = fusableOf(1).map(g => ({ key: g.key, name: g.name, toName: g.toName, cost: g.cost, count: g.maxCraft }));
      openConfirm('确认批量合成：少见 → 稀有', items);
    };

    selectEl.onchange = () => {
      const cur = selectedGem();
      if (cur) {
        const v = Math.floor(Number(countInput.value) || 1);
        countInput.value = String(Math.max(1, Math.min(v, cur.maxCraft)));
      }
      render();
    };

    countInput.oninput = () => render();

    maxBtn.onclick = () => {
      const cur = selectedGem();
      if (cur) {
        countInput.value = String(cur.maxCraft);
        render();
      }
    };

    customBtn.onclick = () => {
      const cur = selectedGem();
      if (!cur) return;
      const count = Math.max(1, Math.min(cur.maxCraft, Math.floor(Number(countInput.value) || 0)));
      if (count < 1) return;
      openConfirm('确认自选合成宝石', [{ key: cur.key, name: cur.name, toName: cur.toName, cost: cur.cost, count }]);
    };

    dialogCancel.onclick = () => {
      pendingPlan = null;
      dialog.close();
    };

    dialogGo.onclick = async () => {
      if (!pendingPlan?.length || busy) return;
      const plan = pendingPlan.map(({ key, count }) => ({ key, count }));
      pendingPlan = null;
      dialog.close();
      busy = true;
      render();
      const res = await send('mega-craft-start', { items: plan });
      busy = false;
      if (res) latest = res;
      render();
      schedulePoll();
    };

    stopBtn.onclick = async () => {
      busy = true;
      render();
      const res = await send('mega-craft-stop');
      busy = false;
      if (res) latest = res;
      render();
      schedulePoll();
    };

    function needBetween(fromRank, toRank) {
      let sum = 0;
      for (let r = fromRank + 1; r <= toRank; r++) sum += r;
      return sum;
    }

    function renderRankCheck() {
      if (!rankListEl) return;
      if (!rankData) {
        rankStatusEl.textContent = '点击「刷新」或打开本模块后自动加载升阶宝石查询。';
        rankListEl.replaceChildren();
        return;
      }
      if (rankData.error) {
        rankStatusEl.textContent = rankData.error;
        rankListEl.replaceChildren();
        return;
      }
      const target = Math.max(1, Math.min(5, Number(rankTargetEl.value) || 5));
      const q = (rankSearchEl.value || '').trim().toLowerCase();
      const typeFilter = (rankTypeEl && rankTypeEl.value) || '';
      const filtered = (rankData.mons || []).filter(m => {
        if ((Number(m.rank) || 0) >= 5) return false;
        if (typeFilter && (!Array.isArray(m.types) || !m.types.includes(typeFilter))) return false;
        if (rankFilters.shiny && !m.shiny) return false;
        if (rankFilters.legend && !m.legend) return false;
        if (rankFilters.fav && !m.fav) return false;
        if (q && !(m.name + ' #' + m.id).toLowerCase().includes(q)) return false;
        return true;
      });
      const shown = filtered.slice(0, 80);
      const enoughCnt = filtered.filter(m => m.rank >= target || m.total >= needBetween(m.rank, target)).length;
      rankStatusEl.textContent = `匹配 ${filtered.length} 只（可升至 ${target} 阶：${enoughCnt} 只）` + (filtered.length > 80 ? ' · 仅显示前 80 只，可输入关键字筛选' : '');
      function buildGemPlan(mon, need) {
        const tierName = TIER_ALL[mon.tier] || '';
        const list = Array.isArray(mon.byType) ? mon.byType : [];
        if (!list.length) return '';
        let rem = need;
        const parts = [];
        for (const item of list) {
          if (rem <= 0) break;
          const tp = TYPE_ZH[item.type] || item.type;
          const useDirect = Math.min(rem, item.direct);
          rem -= useDirect;
          const sub = [];
          if (useDirect > 0) sub.push(`${useDirect} 颗${tierName}`);
          if (rem > 0 && mon.tier === 1 && item.g0 >= 3) {
            const c1 = Math.min(rem, Math.floor(item.g0 / 3));
            if (c1 > 0) { rem -= c1; sub.push(`${c1 * 3} 颗常见(合${c1}少见)`); }
          } else if (rem > 0 && mon.tier === 2) {
            const direct1 = Math.min(rem, Math.floor(item.g1 / 3));
            let rem1 = item.g1 - direct1 * 3;
            let rem0 = item.g0;
            if (direct1 > 0) { rem -= direct1; sub.push(`${direct1 * 3} 颗少见(合${direct1}稀有)`); }
            if (rem > 0 && rem0 >= 3) {
              const from0to1 = Math.floor(rem0 / 3);
              const extra2 = Math.min(rem, Math.floor((rem1 + from0to1) / 3));
              if (extra2 > 0) {
                const need1Total = extra2 * 3;
                const useRem1 = Math.min(rem1, need1Total);
                const use0 = (need1Total - useRem1) * 3;
                rem -= extra2;
                const mix = [];
                if (useRem1 > 0) mix.push(`${useRem1}少见`);
                if (use0 > 0) mix.push(`${use0}常见`);
                sub.push(`${mix.join('+')}(合${extra2}稀有)`);
              }
            }
          }
          if (sub.length) parts.push(`${tp}：${sub.join(' + ')}`);
        }
        if (rem <= 0) return '方案：' + parts.join('；') + ' → 可升阶';
        return (parts.length ? '可用：' + parts.join('；') + ' · ' : '') + `还差 ${rem} 颗${tierName}`;
      }

      const frag = document.createDocumentFragment();
      for (const m of shown) {
        const row = el('div', '', 'craft-rank-row');
        const need = needBetween(m.rank, target);
        const already = m.rank >= target;
        const ok = already || m.total >= need;
        const left = el('div', '', 'craft-rank-left');
        const title = el('strong', (m.fav ? '★ ' : '') + (m.shiny ? '✦ ' : '') + m.name, m.shiny ? 'is-shiny' : '');
        const sub = el('small', `Lv.${m.level} · 当前 ${m.rank} 阶 · ${TIER_ALL[m.tier] || ''}（${m.types.map(t => TYPE_ZH[t] || t).join('／')}）`);
        left.append(title, sub);
        if (!already) {
          const planText = buildGemPlan(m, need);
          if (planText) left.append(el('small', planText, 'craft-rank-plan' + (ok ? ' is-ok' : '')));
        }
        const right = el('div', '', 'craft-rank-right');
        if (already) {
          right.append(el('span', `已达 ${target} 阶`, 'craft-rank-badge is-done'));
        } else {
          const badge = el('span', ok ? `足够（${m.total}/${need}）` : `差 ${need - m.total} 颗（${m.total}/${need}）`, 'craft-rank-badge ' + (ok ? 'is-ok' : 'is-lack'));
          right.append(badge);
          if (m.craftable > 0) right.append(el('small', `现${m.direct}+可合${m.craftable}`));
        }
        row.append(left, right);
        frag.append(row);
      }
      if (!shown.length) frag.append(el('p', '没有符合筛选条件的精灵。', 'craft-rank-empty'));
      rankListEl.replaceChildren(frag);
    }

    async function refreshRankCheck() {
      if (!rankRefreshBtn) return;
      rankRefreshBtn.disabled = true;
      try {
        rankData = await send('mega-craft-rank-check');
        renderRankCheck();
      } finally {
        rankRefreshBtn.disabled = false;
      }
    }

    if (rankTargetEl) rankTargetEl.onchange = () => renderRankCheck();
    if (rankSearchEl) rankSearchEl.oninput = () => renderRankCheck();
    if (rankTypeEl) rankTypeEl.onchange = () => renderRankCheck();
    for (const [btn, key] of [[rankShinyBtn, 'shiny'], [rankLegendBtn, 'legend'], [rankFavBtn, 'fav']]) {
      if (!btn) continue;
      btn.onclick = () => {
        rankFilters[key] = !rankFilters[key];
        btn.setAttribute('aria-pressed', String(rankFilters[key]));
        renderRankCheck();
      };
    }
    if (rankRefreshBtn) rankRefreshBtn.onclick = () => void refreshRankCheck();

    async function refresh() {
      const res = await send('mega-craft-status');
      if (res) latest = res;
      render();
      schedulePoll();
      if (!rankData || rankData.error) void refreshRankCheck();
    }

    return { refresh };
  }

  window.SpiderCraftPanel = { setup };
})();
