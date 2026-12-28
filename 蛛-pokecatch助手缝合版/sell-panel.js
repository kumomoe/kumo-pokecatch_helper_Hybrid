(() => {
  'use strict';
  const byId = id => document.getElementById(id);

  function el(tag, text, className) {
    const node = document.createElement(tag);
    if (text != null && text !== '') node.textContent = String(text);
    if (className) node.className = className;
    return node;
  }

  const fmt = n => Number(n || 0).toLocaleString('zh-CN');

  function setup(send) {
    const statusEl = byId('sell-status');
    const stopBtn = byId('sell-stop');
    const searchEl = byId('sell-search');
    const selectAllBtn = byId('sell-select-all');
    const clearBtn = byId('sell-clear');
    const allMaxBtn = byId('sell-all-max');
    const refreshBtn = byId('sell-refresh');
    const startBtn = byId('sell-start');
    const listEl = byId('sell-list');
    const keepEl = byId('sell-keep10');
    const sumEl = byId('sell-sum');
    void chrome.storage.local.get('spiderSellKeep10').then(saved => { keepEl.checked = saved.spiderSellKeep10 === true; render(); }).catch(() => {});
    keepEl.onchange = () => { void chrome.storage.local.set({ spiderSellKeep10: keepEl.checked }).catch(() => {}); render(); };
    const keepOf = item => keepEl.checked ? item.keep || 0 : 0;
    const canSell = item => item.have - keepOf(item);
    const qtyOf = (item, p) => p.mode === 'all' ? canSell(item) : Math.min(canSell(item), Math.max(1, Math.floor(Number(p.qty) || 1)));

    let latest = null;
    let busy = false;
    let pollTimer = null;
    let lastListSig = '';
    // id -> { selected: boolean, mode: 'all' | 'qty', qty: number }
    const picks = new Map();

    function schedulePoll() {
      clearTimeout(pollTimer);
      if (latest?.execution?.running) {
        pollTimer = setTimeout(() => void refresh(), 800);
      }
    }

    function pickOf(item) {
      let p = picks.get(item.id);
      if (!p) {
        p = { selected: false, mode: 'all', qty: item.have };
        picks.set(item.id, p);
      } else {
        if (p.mode === 'all') p.qty = item.have;
        else p.qty = Math.max(1, Math.min(item.have, Math.floor(Number(p.qty) || 1)));
      }
      return p;
    }

    function filteredItems() {
      const q = (searchEl.value || '').trim().toLowerCase();
      return (latest?.items || []).filter(item =>
        !q || item.name.toLowerCase().includes(q) || item.id.toLowerCase().includes(q) || item.category.toLowerCase().includes(q)
      );
    }

    function selectedPlan() {
      const plan = [];
      for (const item of (latest?.items || [])) {
        const p = picks.get(item.id);
        const qty = p?.selected ? qtyOf(item, p) : 0;
        if (qty > 0) plan.push({ id: item.id, name: item.name, mode: p.mode, qty, left: item.have - qty, price: item.price, total: qty * item.price });
      }
      return plan;
    }

    function updateStartButton() {
      const running = !!latest?.execution?.running;
      const connected = !!(latest && !latest.error);
      const plan = selectedPlan();
      const totalEarned = plan.reduce((s, x) => s + x.total, 0);
      startBtn.textContent = plan.length ? `开始售卖（${plan.length} 项 · +${fmt(totalEarned)} ₽）` : '开始售卖';
      const count = key => fmt(plan.reduce((sum, x) => sum + x[key], 0));
      sumEl.textContent = plan.length ? `卖 ${count('qty')} 个，留 ${count('left')} 个` : '';
      keepEl.disabled = busy || running;
      startBtn.disabled = busy || running || !connected || !plan.length;
      stopBtn.hidden = !running;
      stopBtn.disabled = busy;
      const hasItems = connected && (latest?.items?.length || 0) > 0;
      selectAllBtn.disabled = busy || running || !hasItems;
      clearBtn.disabled = busy || running || !plan.length;
      allMaxBtn.disabled = busy || running || !hasItems;
      refreshBtn.disabled = busy || running;
    }

    function render() {
      const data = latest;
      const exec = data?.execution || { running: false, message: '' };
      const running = !!exec.running;
      const connected = !!(data && !data.error);

      if (!data) {
        statusEl.textContent = '等待读取背包道具…';
      } else if (data.error) {
        statusEl.textContent = data.error;
      } else if (running) {
        statusEl.textContent = exec.message || '正在自动售卖道具…';
      } else if (exec.message) {
        statusEl.textContent = exec.message;
      } else {
        const totalKinds = (data.items || []).length;
        statusEl.textContent = totalKinds ? `当前可售道具 ${totalKinds} 种 · 勾选后设置数量或点「全部」，再点「开始售卖」。` : '当前没有可售卖的道具。';
      }

      // Clean stale picks
      const liveIds = new Set((data?.items || []).map(x => x.id));
      for (const id of [...picks.keys()]) {
        if (!liveIds.has(id)) picks.delete(id);
      }

      updateStartButton();

      const visible = connected ? filteredItems() : [];
      const listSig = JSON.stringify([connected, running, busy, searchEl.value, keepEl.checked, visible.map(x => [x.id, x.have, x.price, x.keep])]);
      if (listSig === lastListSig) return;
      lastListSig = listSig;

      listEl.replaceChildren();
      if (!connected) return;
      if (!visible.length) {
        listEl.append(el('p', (data.items || []).length ? '没有匹配搜索条件的可售道具。' : '背包里暂无可售道具。'));
        return;
      }

      const groups = new Map();
      for (const item of visible) {
        if (!groups.has(item.category)) groups.set(item.category, []);
        groups.get(item.category).push(item);
      }

      for (const [cat, rows] of groups) {
        const sec = el('section', '', 'casino-block sell-group');
        sec.append(el('h3', `${cat}（${rows.length}）`));
        for (const item of rows) {
          const p = pickOf(item);
          const row = el('div', '', 'sell-row' + (p.selected ? ' is-selected' : ''));

          const checkWrap = el('label', '', 'sell-check');
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.checked = p.selected;
          cb.disabled = busy || running;
          cb.onchange = () => {
            p.selected = cb.checked;
            row.classList.toggle('is-selected', p.selected);
            updateStartButton();
          };
          const info = el('span', '', 'sell-info'), most = canSell(item);
          info.append(el('strong', item.name), el('small', `库存 ×${fmt(item.have)} · 单价 ${fmt(item.price)} ₽${keepOf(item) ? ' · 留 ' + fmt(keepOf(item)) : ''}`));
          checkWrap.append(cb, info);

          const controls = el('div', '', 'sell-controls');
          if (most <= 0) {
            cb.checked = false;
            cb.disabled = true;
            row.classList.remove('is-selected');
            controls.append(el('span', '都留着', 'quiet'));
            row.append(checkWrap, controls);
            sec.append(row);
            continue;
          }
          const qtyInput = document.createElement('input');
          qtyInput.type = 'number';
          qtyInput.className = 'sell-qty';
          qtyInput.min = '1';
          qtyInput.max = String(most);
          qtyInput.step = '1';
          qtyInput.value = String(qtyOf(item, p));
          qtyInput.disabled = busy || running;
          qtyInput.setAttribute('aria-label', `${item.name} 售卖数量`);

          const allBtn = el('button', '全部', 'sell-all-btn');
          allBtn.type = 'button';
          allBtn.setAttribute('aria-pressed', String(p.mode === 'all'));
          allBtn.disabled = busy || running;

          const subEl = el('span', `+${fmt(qtyOf(item, p) * item.price)} ₽`, 'sell-sub');

          qtyInput.oninput = () => {
            const v = Math.max(1, Math.min(most, Math.floor(Number(qtyInput.value) || 1)));
            p.qty = v;
            p.mode = v >= most ? 'all' : 'qty';
            p.selected = true;
            cb.checked = true;
            row.classList.add('is-selected');
            allBtn.setAttribute('aria-pressed', String(p.mode === 'all'));
            subEl.textContent = `+${fmt(v * item.price)} ₽`;
            updateStartButton();
          };
          qtyInput.onblur = () => {
            qtyInput.value = String(qtyOf(item, p));
          };

          allBtn.onclick = () => {
            p.mode = 'all';
            p.qty = item.have;
            p.selected = true;
            cb.checked = true;
            row.classList.add('is-selected');
            qtyInput.value = String(most);
            allBtn.setAttribute('aria-pressed', 'true');
            subEl.textContent = `+${fmt(most * item.price)} ₽`;
            updateStartButton();
          };

          controls.append(qtyInput, allBtn, subEl);
          row.append(checkWrap, controls);
          sec.append(row);
        }
        listEl.append(sec);
      }
    }

    searchEl.oninput = () => render();

    selectAllBtn.onclick = () => {
      for (const item of filteredItems()) {
        const p = pickOf(item);
        p.selected = true;
      }
      lastListSig = '';
      render();
    };

    clearBtn.onclick = () => {
      for (const p of picks.values()) p.selected = false;
      lastListSig = '';
      render();
    };

    allMaxBtn.onclick = () => {
      for (const item of filteredItems()) {
        const p = pickOf(item);
        p.mode = 'all';
        p.qty = item.have;
      }
      lastListSig = '';
      render();
    };

    refreshBtn.onclick = () => void refresh();

    startBtn.onclick = async () => {
      const plan = selectedPlan().map(({ id, mode, qty }) => ({ id, mode, qty }));
      if (!plan.length || busy) return;
      busy = true;
      render();
      const res = await send('mega-sell-start', { items: plan, keep10: keepEl.checked });
      busy = false;
      if (res) latest = res;
      render();
      schedulePoll();
    };

    stopBtn.onclick = async () => {
      busy = true;
      render();
      const res = await send('mega-sell-stop');
      busy = false;
      if (res) latest = res;
      render();
      schedulePoll();
    };

    async function refresh() {
      const res = await send('mega-sell-status');
      if (res) latest = res;
      render();
      schedulePoll();
    }

    return { refresh };
  }

  window.SpiderSellPanel = { setup };
})();
