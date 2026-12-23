(() => {
  'use strict';
  const SORT_KEY = 'spiderRoadCustomSort';
  const RARITY_ORDER = {rare:0, uncommon:1, common:2};
  const capturePercent = new Intl.NumberFormat('zh-CN', {style:'percent', maximumFractionDigits:2});

  function create(host, {read, action}) {
    host.innerHTML = `
      <section class="road-custom-card road-custom-summary">
        <div class="road-custom-head"><strong class="road-custom-next">等待实时预测</strong><span class="road-custom-capture"></span></div>
        <div class="road-custom-selected" hidden>
          <span class="road-custom-selection"></span><span class="road-custom-capture"></span>
        </div>
      </section>
      <section class="road-custom-card road-auto-card">
        <div class="road-custom-sorts" aria-label="全自动捕捉">
          <label><span>全自动</span><input type="checkbox" class="filter-toggle filter-toggle-sm" data-road-auto="on" role="switch"></label>
          <label><span>未收集</span><input type="checkbox" class="filter-toggle filter-toggle-sm" data-road-auto="uncollected" role="switch"></label>
          <label><span>幼崽</span><input type="checkbox" class="filter-toggle filter-toggle-sm" data-road-auto="young" role="switch"></label>
        </div>
        <div class="road-auto-status" role="status"></div>
      </section>
      <section class="road-custom-card">
        <div class="road-custom-head road-custom-toolbar">
          <h3>定制闪列表</h3>
          <div class="road-custom-sorts" aria-label="候选排序">
            <label><span>未收集</span><input type="checkbox" class="filter-toggle filter-toggle-sm" data-road-sort="uncollected" role="switch"></label>
            <label><span>稀有度</span><input type="checkbox" class="filter-toggle filter-toggle-sm" data-road-sort="rarity" role="switch"></label>
          </div>
          <button class="road-custom-depart" type="button" disabled>清空五号队伍并出发</button>
        </div>
        <div class="road-custom-rows"></div>
        <p class="road-custom-progress road-custom-message" role="status"></p>
        <p class="road-custom-result road-custom-message" role="status"></p>
      </section>`;

    const $ = selector => host.querySelector(selector);
    const list = $('.road-custom-rows');
    const result = $('.road-custom-result');
    const selectedSummary = $('.road-custom-selected');
    const selectedInfo = selectedSummary.firstElementChild;
    const selectedCapture = selectedSummary.lastElementChild;
    const depart = $('.road-custom-depart');
    const auto = $('[data-road-auto="on"]');
    const preferNew = $('[data-road-auto="uncollected"]');
    const preferYoung = $('[data-road-auto="young"]');
    const autoStatus = $('.road-auto-status');
    auto.onchange = preferNew.onchange = preferYoung.onchange = () => {
      void send({type:'automatic', on:auto.checked, uncollected:preferNew.checked, young:preferYoung.checked});
    };
    let data;
    let draft = null;
    let reading = false;
    let sending = false;
    let renderKey = '';
    const sorts = Object.fromEntries([...host.querySelectorAll('[data-road-sort]')].map(input => [input.dataset.roadSort,input]));
    let sortChanged = false;
    chrome.storage.local.get(SORT_KEY).then(saved => {
      if (sortChanged) return;
      for (const key of Object.keys(sorts)) sorts[key].checked = saved[SORT_KEY]?.[key] === true;
      render();
    }).catch(() => {});
    for (const input of Object.values(sorts)) input.onchange = () => {
      sortChanged = true;
      const prefs = Object.fromEntries(Object.entries(sorts).map(([key, toggle]) => [key,toggle.checked]));
      void chrome.storage.local.set({[SORT_KEY]:prefs}).catch(() => {});
      render();
    };

    const keyOf = row => Number(row.k ?? row.K) + ':' + Number(row.id);
    const rounds = k => Number.isFinite(data?.wildN) ? Math.max(0, Number(k) - data.wildN + 1) : null;
    const capture = row => row?.captureGold ? '用金色果预计可捕捉' : ({
      success: '预计可捕捉',
      fail: '预计捕捉失败',
      duplicate: '按重复精灵结算',
      full: '仓库已满',
      settings: '自动捕获条件未满足'
    })[row?.capture?.status] || '捕获情况未知';

    function render() {
      if (!data) return;
      const active = data.track && !data.track.done ? data.track : null;
      const queued = [active, ...(data.queue?.queue || [])].filter(Boolean);
      const queuedKeys = new Set(queued.map(keyOf));
      const candidates = data.next?.rows || [];
      const selected = draft ? candidates.find(row => keyOf(row) === draft) : null;
      if (!selected) draft = null;
      const first = candidates[0];
      const queuedInfo = queued[0] ? (candidates.find(row => keyOf(row) === keyOf(queued[0])) || queued[0]) : null;
      const shown = selected || queuedInfo;
      const shownPrefix = selected ? '已选 ' : active ? '已出发 ' : '队列中 ';
      $('.road-custom-next').textContent = first ? '再打 ' + rounds(first.k) + ' 场 · ' + first.name :
        (Number.isFinite(data.next?.distance) ? '再打 ' + data.next.distance + ' 场 · 暂无可定制候选' : '暂无可预测的野外闪位');
      $('.road-custom-head .road-custom-capture').textContent = first ? capture(first) : '';
      selectedSummary.hidden = !shown;
      if (shown) {
        const remaining = rounds(shown.k ?? shown.K);
        const text = [shownPrefix + shown.name];
        if (remaining !== null) text.push('再打 ' + remaining + ' 场');
        if (shown.routeName) text.push(shown.routeName);
        selectedInfo.textContent = text.join(' · ');
        const rate = shown.capture?.prob;
        const hasCapture = !!(shown.capture?.status || shown.captureGold);
        selectedCapture.textContent = hasCapture ? capture(shown) + (Number.isFinite(rate) ? ' · 捕获率 ' + capturePercent.format(rate) : '') : '';
      }
      auto.disabled = preferNew.disabled = preferYoung.disabled = sending;
      if (!sending) {
        auto.checked = data.automatic?.on === true;
        preferNew.checked = data.automatic?.uncollected === true;
        preferYoung.checked = data.automatic?.young === true;
      }
      autoStatus.textContent = data.automatic?.on
        ? (active ? '当前目标 · ' + active.name : data.automatic.note || '等待实时候选')
        : '全自动已关闭';
      depart.disabled = sending || auto.checked || !draft;
      $('.road-custom-progress').textContent = active ?
        '队列 · ' + active.name + ' · ' + (active.routeName || '等待路线') +
        (active.restart ? ' · 第 ' + active.restart + ' 片草丛' : '') + (active.note ? ' · ' + active.note : '') :
        (draft ? '已选 1 只，点击后清空五号队伍并加入队列。' : '同一个闪位可定制一只。');

      const rows = [...new Map([...queued, ...candidates].map(row => [keyOf(row), row])).values()];
      rows.sort((a,b) =>
        (sorts.uncollected.checked ? Number(b.collected === false) - Number(a.collected === false) : 0) ||
        (sorts.rarity.checked ? (RARITY_ORDER[a.rarity] ?? 3) - (RARITY_ORDER[b.rarity] ?? 3) : 0));
      const signature = JSON.stringify([rows.map(row => [keyOf(row), row.name, row.siteCount, row.rarity, row.collected, row.capture?.prob, capture(row)]), [...queuedKeys], draft, sending]);
      if (signature === renderKey) return;
      renderKey = signature;
      const focus = list.contains(document.activeElement) ? document.activeElement.dataset.key : '';
      list.replaceChildren(...rows.map(row => {
        const key = keyOf(row), queued = queuedKeys.has(key);
        const tile = document.createElement('button');
        tile.className = 'road-custom-tile';
        tile.type = 'button';
        tile.dataset.key = key;
        tile.setAttribute('aria-pressed', String(queued || draft === key));
        tile.disabled = sending;
        const title = document.createElement('span');
        title.className = 'road-custom-tile-line';
        const name = document.createElement('strong');
        name.textContent = row.name;
        name.dataset.rarity = Object.hasOwn(RARITY_ORDER, row.rarity) ? row.rarity : 'unknown';
        title.append(name);
        if (row.collected === false) {
          const badge = document.createElement('span');
          badge.className = 'road-custom-uncollected';
          badge.textContent = '未收集';
          title.append(badge);
        }
        const meta = document.createElement('span');
        meta.className = 'road-custom-tile-line';
        const detail = document.createElement('small');
        detail.textContent = queued ? '已出发 · 点击取消' : (row.siteCount ?? 0) + ' 处草丛';
        const rate = document.createElement('small');
        rate.className = 'road-custom-rate';
        rate.textContent = '捕获率 ' + (Number.isFinite(row.capture?.prob) ? capturePercent.format(row.capture.prob) : '—');
        meta.append(detail, rate);
        tile.append(title, meta);
        tile.onclick = () => {
          if (queued) { void send({type:'customRemove',id:row.id,k:row.k ?? row.K}); return; }
          draft = draft === key ? null : key;
          render();
        };
        return tile;
      }));
      if (focus) [...list.children].find(tile => tile.dataset.key === focus)?.focus();
    }

    async function refresh(force = false) {
      if (reading) return;
      reading = true;
      try {
        data = await read(force);
        render();
      } catch (error) {
        result.textContent = error.message;
      } finally {
        reading = false;
      }
    }

    async function send(request) {
      if (sending) return;
      sending = true;
      render();
      try {
        const response = await action(request);
        result.textContent = response?.text || '';
        if (response?.ok && request.type === 'customAdd') draft = null;
        await refresh(true);
      } catch (error) {
        result.textContent = error.message;
      } finally {
        sending = false;
        render();
      }
    }

    depart.onclick = () => {
      const row = data?.next?.rows?.find(candidate => keyOf(candidate) === draft);
      if (row) void send({type:'customAdd', id:row.id, k:row.k, route:row.route});
    };
    return {refresh};
  }

  globalThis.PCPanel = {create};
})();
