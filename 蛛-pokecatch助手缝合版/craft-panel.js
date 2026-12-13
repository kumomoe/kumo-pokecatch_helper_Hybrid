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

    async function refresh() {
      const res = await send('mega-craft-status');
      if (res) latest = res;
      render();
      schedulePoll();
    }

    return { refresh };
  }

  window.SpiderCraftPanel = { setup };
})();
