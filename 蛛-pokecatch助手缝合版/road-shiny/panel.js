(() => {
  'use strict';

  function create(host, {read, action}) {
    host.innerHTML = `
      <section class="road-custom-card">
        <div class="road-custom-head"><h3>下一闪</h3><button class="road-custom-refresh" type="button">刷新</button></div>
        <div class="road-custom-head"><strong class="road-custom-next">等待实时预测</strong><span class="road-custom-capture"></span></div>
        <p class="road-custom-route road-custom-message"></p>
      </section>
      <section class="road-custom-card">
        <div class="road-custom-head"><h3>定制闪列表</h3><span class="road-custom-count"></span></div>
        <form class="road-custom-search"><input type="search" aria-label="搜索精灵" placeholder="搜索精灵名或图鉴编号"><button type="submit">搜索</button></form>
        <div class="road-custom-rows"></div>
        <p class="road-custom-progress road-custom-message" role="status"></p>
        <div class="road-custom-message" role="status"></div>
      </section>`;
    const $ = selector => host.querySelector(selector);
    const field = $('input');
    const list = $('.road-custom-rows');
    const message = host.lastElementChild.lastElementChild;
    let data;
    let found = null;
    let reading = false;
    let selecting = false;
    let renderKey = '';
    let searchRevision = 0;
    const rowKey = row => Number(row.k ?? row.K) + ':' + Number(row.id);
    const count = k => Number.isFinite(data?.wildN) ? Math.max(0, Number(k) - data.wildN + 1) : null;
    const capture = row => row?.captureGold ? '用金色蔓莓果预计可捕捉' : ({
      success: '预计可捕捉',
      fail: '预计捕捉失败',
      duplicate: '按重复精灵结算',
      full: '仓库已满',
      settings: '自动捕获条件未满足'
    })[row?.capture?.status] || '捕获情况未知';

    function render() {
      if (!data) return;
      const active = data.track && !data.track.done ? data.track : null;
      const selected = [active, ...(data.queue?.queue || [])].filter(Boolean);
      const selectedKeys = new Set(selected.map(rowKey));
      const currentRows = data.next?.rows || [];
      const latest = [...currentRows, ...(found || [])];
      const findLatest = target => latest.find(item => rowKey(item) === rowKey(target));
      const next = active || selected[0] || currentRows[0];
      if (next) {
        const rounds = count(next.k ?? next.K);
        $('.road-custom-next').textContent = (rounds == null ? '剩余场次未知' : '再打 ' + rounds + ' 场') + ' · ' + next.name;
        $('.road-custom-capture').textContent = capture(findLatest(next));
        $('.road-custom-route').textContent = next.routeName || next.map || next.chapter || '';
      } else {
        $('.road-custom-next').textContent = data.next?.distance ? '再打 ' + data.next.distance + ' 场 · 暂无路线候选' : '暂无可预测的野外闪位';
        $('.road-custom-capture').textContent = '';
        $('.road-custom-route').textContent = '';
      }
      $('.road-custom-count').textContent = '已定制 ' + selected.length + ' 只';
      $('.road-custom-progress').textContent = active ?
        (count(active.K) <= 30 ? '准备中 · ' : '等待准备 · ') + active.name +
        (active.note ? ' · ' + active.note : '') +
        (count(active.K) <= 30 && active.feedNote ? ' · ' + active.feedNote : '') :
        '选定目标后，剩 30 场开始准备并按需自动吃果。';
      const rows = [...selected.map(target => ({...target, ...findLatest(target)})), ...(found ?? currentRows)];
      const unique = [...new Map(rows.map(row => [rowKey(row), row])).values()];
      const key = JSON.stringify([unique.map(row => [rowKey(row), row.name, row.routeName || row.map, capture(row), count(row.k ?? row.K), selectedKeys.has(rowKey(row))]), selecting]);
      if (key === renderKey) return;
      const focus = list.contains(document.activeElement) ? document.activeElement.dataset.key : '';
      renderKey = key;
      list.replaceChildren(...unique.map(row => {
        const chosen = selectedKeys.has(rowKey(row));
        const item = document.createElement('div');
        item.className = 'road-custom-row';
        item.toggleAttribute('data-selected', chosen);
        const description = document.createElement('div');
        const name = document.createElement('strong');
        name.textContent = row.name;
        const detail = document.createElement('small');
        const rounds = count(row.k ?? row.K);
        detail.textContent = [rounds == null ? '' : rounds + ' 场后', row.routeName || row.map, capture(row)].filter(Boolean).join(' · ');
        description.append(name, detail);
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.key = rowKey(row);
        button.textContent = chosen ? '取消定制' : '定制';
        button.disabled = selecting || (!chosen && rounds === 0);
        button.onclick = () => void select(row, chosen);
        item.append(description, button);
        return item;
      }));
      if (focus) [...list.querySelectorAll('button')].find(button => button.dataset.key === focus)?.focus();
    }

    async function refresh(force = false) {
      if (reading) return;
      reading = true;
      try {
        data = await read(force);
        render();
      } catch (error) {
        message.textContent = error.message;
      } finally {
        reading = false;
      }
    }

    async function select(row, chosen) {
      if (selecting) return;
      selecting = true;
      render();
      try {
        const result = await action({type: chosen ? 'customRemove' : 'customAdd', id:row.id, k:row.k ?? row.K, route:row.route});
        message.textContent = result?.text || '';
        await refresh(true);
      } catch (error) {
        message.textContent = error.message;
      } finally {
        selecting = false;
        render();
      }
    }

    $('.road-custom-refresh').onclick = () => void refresh(true);
    field.oninput = () => {
      searchRevision++;
      if (!field.value.trim()) { found = null; render(); }
    };
    $('form').onsubmit = async event => {
      event.preventDefault();
      const q = field.value.trim();
      if (!q) return;
      const revision = ++searchRevision;
      message.textContent = '正在搜索…';
      try {
        const response = await action({type:'search',q});
        if (revision !== searchRevision) return;
        found = response.rows || [];
        message.textContent = response.text || '';
        render();
      } catch (error) {
        if (revision === searchRevision) message.textContent = error.message;
      }
    };
    return {refresh};
  }

  globalThis.PCPanel = {create};
})();
