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
    const Plan = window.SpiderGemPlan, { TIER_NAMES: TIER_ALL, TYPE_NAMES: TYPE_ZH } = Plan;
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
          const chip = el('span', `${g.typeName} ×${g.have}${g.held ? `（留 ${g.held}）` : ''}${g.maxCraft > 0 ? `（可合${g.maxCraft}）` : ''}`, 'craft-chip' + (g.maxCraft > 0 ? ' ready' : ''));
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

    /* ---------- 升阶还差多少宝石 ---------- */
    let rankBusy = false, rankNote = '', gemsSeen = '';
    const rankOf = uid => rankData.mons.find(mon => mon.uid === uid)?.rank ?? null;
    // 留给别的精灵的宝石不能动
    const freeFor = uid => Plan.minus(rankData.gems, Plan.reserved(rankData.holds, rankOf, uid));
    const listOf = gems => Object.entries(gems).map(([key, n]) => `${n} 颗${Plan.nameOf(key)}`).join('、');
    const tierOf = mon => TIER_ALL[Number(mon.keys[0].split(':')[1])];

    function planFor(mon, target) {
      const fusable = new Set(rankData.fusable);
      return Plan.plan(mon.keys, Plan.need(mon.rank, target), freeFor(mon.uid), key => fusable.has(key));
    }
    function changes(plan) {
      const after = { ...rankData.gems }, touched = new Set();
      const move = (key, n) => { after[key] = (after[key] || 0) + n; touched.add(key); };
      for (const { key, to, n } of plan.make) { move(key, -n * Plan.COST); move(to, n); }
      return [...touched].map(key => `${Plan.nameOf(key)}　${rankData.gems[key] || 0} → ${after[key]} 颗`).join('\n');
    }

    // 同一时间只做一件事；做完重新读一次仓库
    async function act(op, options, working, finished) {
      rankBusy = true;
      rankNote = working;
      renderRankCheck();
      const reply = await send('mega-home-' + op, { options });
      rankNote = reply?.error || !reply ? '没有完成：' + (reply?.error || '游戏页没有回应') : finished(reply);
      rankBusy = false;
      await refreshRankCheck();
      void refresh();
    }
    async function makeFor(mon, target, plan) {
      const text = `要合成的：\n${plan.make.map(({ key, to, n }) => `${n * Plan.COST} 颗${Plan.nameOf(key)} → ${n} 颗${Plan.nameOf(to)}`).join('\n')}\n\n合成后的数量：\n${changes(plan)}\n\n升到 ${target} 阶一共要用 ${listOf(plan.use)}。合好后会替它留着，别的合成不会用到。`;
      if (!await window.spiderConfirm(`给${mon.name}合成宝石？`, text)) return;
      await act('gem-make', { uid: mon.uid, target, make: plan.make.map(({ key, n }) => ({ key, n })) }, `正在给${mon.name}合成宝石…`, reply => `已给${mon.name}合成 ${reply.made} 颗，够升到 ${target} 阶了。`);
    }
    async function rankUp(mon, plan) {
      const next = mon.rank + 1, after = { ...rankData.gems };
      for (const [key, n] of Object.entries(plan.use)) after[key] -= n;
      const text = `用掉：${listOf(plan.use)}\n用完还剩：${Object.keys(plan.use).map(key => `${Plan.nameOf(key)} ${after[key]} 颗`).join('、')}\n\n升阶后同等级的能力是现在的 ${rankData.stat} 倍，等级从 ${mon.level} 回到 5。${mon.evolves ? '\n它还能进化，升阶后就不能再进化了。' : ''}`;
      if (!await window.spiderConfirm(`${mon.name}升到 ${next} 阶？`, text)) return;
      await act('gem-rank-up', { uid: mon.uid, rank: mon.rank, use: plan.use }, `正在给${mon.name}升阶…`, reply => `${mon.name}升到了 ${reply.rank} 阶。`);
    }

    function smallButton(text, className, click) {
      const button = el('button', text, 'craft-rank-go ' + className);
      button.type = 'button';
      button.disabled = rankBusy || !!latest?.execution?.running || !click;
      button.onclick = click;
      return button;
    }
    function rankRow(mon, target) {
      const row = el('div', '', 'craft-rank-row'), left = el('div', '', 'craft-rank-left'), right = el('div', '', 'craft-rank-right');
      left.append(el('strong', (mon.fav ? '★ ' : '') + mon.name, mon.shiny ? 'is-shiny' : ''),
        el('small', `${mon.rank} 阶 · Lv.${mon.level} · ${tierOf(mon)} ${mon.types.map(type => TYPE_ZH[type] || type).join('／')}`));
      window.SpiderSprite?.(row, mon.id, mon.shiny);
      row.append(left, right);
      const hold = rankData.holds[mon.uid];
      if (mon.rank >= target) {
        right.append(el('span', `已达 ${target} 阶`, 'craft-rank-badge is-done'));
        return row;
      }
      const plan = planFor(mon, target);
      right.append(el('span', plan.lack ? `还差 ${plan.lack} 颗` : plan.make.length ? '合成后够用' : '够用', 'craft-rank-badge ' + (plan.lack ? 'is-lack' : 'is-ok')));
      // 不够升到目标时，改看最多能升到几阶
      let reach = target, best = plan;
      while (best.lack && reach > mon.rank + 1) best = planFor(mon, --reach);
      const say = [];
      if (!best.lack) {
        if (reach < target) say.push(`现在最多够升到 ${reach} 阶`);
        say.push(best.make.length ? '用 ' + best.make.filter(({ key }) => best.spend[key]).map(({ key }) => `${best.spend[key]} 颗${Plan.nameOf(key)}`).join('、') + ' 合成'
          : '用 ' + listOf(best.use));
        if (best.make.length) right.append(smallButton(reach < target ? `合成到 ${reach} 阶` : '合成', 'primary', () => void makeFor(mon, reach, best)));
      }
      if (hold) say.push(`已替它留 ${Object.values(Plan.holdNow(hold, mon.rank)).reduce((sum, n) => sum + n, 0)} 颗`);
      if (say.length) left.append(el('small', say.join('；'), 'craft-rank-plan'));
      const next = planFor(mon, mon.rank + 1);
      if (!next.lack && !next.make.length) {
        const why = mon.away ? '不在电脑或队伍里' : mon.level < rankData.maxLevel ? '满级后可升阶' : '';
        right.append(smallButton(why || '升阶', why ? '' : 'primary', why ? null : () => void rankUp(mon, next)));
      }
      if (hold) right.append(smallButton('不留了', 'ghost', () => void act('gem-release', { uid: mon.uid }, '正在取消…', () => `不再替${mon.name}留宝石。`)));
      return row;
    }

    function renderRankCheck() {
      if (!rankListEl) return;
      if (!rankData || rankData.error) {
        rankStatusEl.textContent = rankData?.error || '正在读取仓库…';
        rankListEl.replaceChildren();
        return;
      }
      const target = Math.max(1, Math.min(rankData.maxRank, Number(rankTargetEl.value) || 5));
      const q = rankSearchEl.value.trim().toLowerCase(), type = rankTypeEl.value;
      const filtered = rankData.mons.filter(mon => mon.rank < rankData.maxRank && (!type || mon.types.includes(type))
        && (!rankFilters.shiny || mon.shiny) && (!rankFilters.legend || mon.legend) && (!rankFilters.fav || mon.fav)
        && (!q || (mon.name + ' #' + mon.id).toLowerCase().includes(q)));
      const enough = filtered.filter(mon => mon.rank >= target || !planFor(mon, target).lack).length;
      rankStatusEl.textContent = rankNote || `匹配 ${filtered.length} 只，${enough} 只够升到 ${target} 阶` + (filtered.length > 80 ? '。只显示前 80 只，可以输入名字找' : '');
      const rows = filtered.slice(0, 80).map(mon => rankRow(mon, target));
      rankListEl.replaceChildren(...rows.length ? rows : [el('p', '没有符合条件的精灵。', 'craft-rank-empty')]);
    }

    async function refreshRankCheck() {
      rankRefreshBtn.disabled = true;
      try {
        rankData = await send('mega-home-gem-list') || { error: '游戏页没有回应，请刷新。' };
        renderRankCheck();
      } finally {
        rankRefreshBtn.disabled = rankBusy;
      }
    }

    // 换了筛选条件，上一次操作的提示就不留了
    const redraw = () => { if (!rankBusy) rankNote = ''; renderRankCheck(); };
    rankTargetEl.onchange = rankSearchEl.oninput = rankTypeEl.onchange = redraw;
    for (const [btn, key] of [[rankShinyBtn, 'shiny'], [rankLegendBtn, 'legend'], [rankFavBtn, 'fav']]) {
      if (!btn) continue;
      btn.onclick = () => {
        rankFilters[key] = !rankFilters[key];
        btn.setAttribute('aria-pressed', String(rankFilters[key]));
        redraw();
      };
    }
    rankRefreshBtn.onclick = () => { rankNote = ''; void refreshRankCheck(); };

    async function refresh() {
      const res = await send('mega-craft-status');
      if (res) latest = res;
      render();
      schedulePoll();
      // 宝石数量变了，下面的升阶列表跟着更新
      const seen = JSON.stringify((latest?.gems || []).map(({ key, have }) => [key, have]));
      // 批量合成时每合一次数量都变，先不重读仓库，合完再读
      if (!rankBusy && !latest?.execution?.running && (!rankData || rankData.error || seen !== gemsSeen)) { gemsSeen = seen; void refreshRankCheck(); }
    }

    return { refresh };
  }

  window.SpiderCraftPanel = { setup };
})();
