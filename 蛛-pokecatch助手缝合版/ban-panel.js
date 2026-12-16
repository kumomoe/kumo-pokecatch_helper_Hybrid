(() => {
  'use strict';

  function setup(send) {
    const byId = id => document.getElementById(id);
    const mod = byId('ban-module');
    const searchEl = byId('ban-search');
    const refreshBtn = byId('ban-refresh');
    const clearAllBtn = byId('ban-clear-all');
    const stunSporeBtn = byId('ban-stun-spore');
    const poisonPowderBtn = byId('ban-poison-powder');
    const confuseRayBtn = byId('ban-confuse-ray');
    const actionBtns = [clearAllBtn, stunSporeBtn, poisonPowderBtn, confuseRayBtn].filter(Boolean);
    const setActionsDisabled = v => { for (const b of actionBtns) b.disabled = v; };
    const statusEl = byId('ban-status');
    const detailEl = byId('ban-detail');
    const listEl = byId('ban-list');
    let mons = [];
    let selectedUid = '';
    let busy = false;

    function node(tag, text, cls) {
      const el = document.createElement(tag);
      if (text != null) el.textContent = text;
      if (cls) el.className = cls;
      return el;
    }

    function renderDetail(mon) {
      if (!mon) {
        detailEl.hidden = true;
        detailEl.replaceChildren();
        return;
      }
      detailEl.hidden = false;
      const head = node('div', null, 'ban-detail-head');
      const titleWrap = node('div', null, 'ban-detail-title');
      const nameEl = node('strong', (mon.shiny ? '✦ ' : '') + mon.name, mon.shiny ? 'is-shiny' : '');
      const metaParts = ['Lv.' + mon.level, mon.rank + ' 阶'];
      if (mon.where === 'pension') metaParts.push('培育屋中');
      else if (mon.where === 'mining') metaParts.push('挖矿中');
      titleWrap.append(nameEl, node('span', metaParts.join(' · '), 'ban-card-meta'));
      const openBtn = node('button', '打开精灵页面', 'primary ban-open-btn');
      openBtn.type = 'button';
      openBtn.onclick = async () => {
        const res = await send('mega-ban-open', { options: { uid: mon.uid } });
        if (!res?.opened) statusEl.textContent = res?.error || '无法打开该精灵详情。';
      };
      const closeBtn = node('button', '收起', 'ban-close-btn');
      closeBtn.type = 'button';
      closeBtn.onclick = () => { selectedUid = ''; render(); };
      const actWrap = node('div', null, 'ban-detail-actions');
      actWrap.append(openBtn, closeBtn);
      head.append(titleWrap, actWrap);

      const tags = node('div', null, 'ban-tags');
      for (const b of mon.bans) tags.append(node('span', '禁 ' + b.name, 'ban-tag'));
      detailEl.replaceChildren(head, tags);
    }

    function render() {
      const q = (searchEl.value || '').trim().toLowerCase();
      const shown = q
        ? mons.filter(m =>
            (m.name + ' #' + m.id + ' ' + m.bans.map(b => b.name + ' ' + b.key).join(' '))
              .toLowerCase()
              .includes(q)
          )
        : mons;
      if (!mons.length) {
        statusEl.textContent = '当前没有禁用过技能的宝可梦。';
        selectedUid = '';
        renderDetail(null);
        listEl.replaceChildren();
        return;
      }
      statusEl.textContent = q
        ? '匹配 ' + shown.length + '／' + mons.length + ' 只已禁用技能的宝可梦（点击小方块展开详情）'
        : '共 ' + mons.length + ' 只已禁用技能的宝可梦（点击小方块展开详情）';

      const selectedMon = shown.find(m => m.uid === selectedUid) || null;
      if (!selectedMon) selectedUid = '';
      renderDetail(selectedMon);

      const frag = document.createDocumentFragment();
      for (const m of shown) {
        const tile = document.createElement('button');
        tile.type = 'button';
        tile.className = 'ban-tile' + (m.uid === selectedUid ? ' is-active' : '');
        tile.title = (m.shiny ? '异色 ' : '') + m.name + ' · 已禁 ' + m.bans.map(b => b.name).join('、');
        const nameSpan = node('span', (m.shiny ? '✦ ' : '') + m.name, 'ban-tile-name' + (m.shiny ? ' is-shiny' : ''));
        const badge = node('span', '禁' + m.bans.length, 'ban-tile-count');
        tile.append(nameSpan, badge);
        tile.onclick = () => {
          selectedUid = selectedUid === m.uid ? '' : m.uid;
          render();
        };
        frag.append(tile);
      }
      if (!shown.length) frag.append(node('p', '没有匹配的宝可梦或技能。', 'ban-empty'));
      listEl.replaceChildren(frag);
    }

    async function refresh() {
      if (busy || mod.hidden) return;
      busy = true;
      refreshBtn.disabled = true;
      try {
        const res = await send('mega-ban-list');
        if (res?.error) {
          mons = [];
          selectedUid = '';
          renderDetail(null);
          statusEl.textContent = res.error;
          listEl.replaceChildren();
          return;
        }
        mons = Array.isArray(res?.mons) ? res.mons : [];
        render();
      } catch (e) {
        statusEl.textContent = String(e?.message || e || '读取禁用技能列表失败');
      } finally {
        busy = false;
        refreshBtn.disabled = false;
      }
    }

    clearAllBtn.onclick = async () => {
      if (busy) return;
      const ok = window.spiderConfirm
        ? await window.spiderConfirm('一键打开所有已禁用技能', '确认一键解除所有宝可梦的全部已禁用技能吗？')
        : true;
      if (!ok) return;
      busy = true;
      setActionsDisabled(true);
      try {
        const res = await send('mega-ban-clear-all');
        if (res?.error) {
          statusEl.textContent = res.error;
        } else {
          selectedUid = '';
          const r2 = await send('mega-ban-list');
          mons = Array.isArray(r2?.mons) ? r2.mons : [];
          render();
          statusEl.textContent = res.clearedMons
            ? '已解除 ' + res.clearedMons + ' 只宝可梦共 ' + res.clearedMoves + ' 项禁用技能。'
            : '当前没有任何已禁用的技能。';
        }
      } finally {
        busy = false;
        setActionsDisabled(false);
      }
    };

    const bindBanStatus = (btn, statusType, statusLabel) => {
      if (!btn) return;
      btn.onclick = async () => {
        if (busy) return;
        busy = true;
        setActionsDisabled(true);
        try {
          const res = await send('mega-ban-stun-spore', { options: { statusType } });
          if (res?.error) {
            statusEl.textContent = res.error;
          } else {
            const r2 = await send('mega-ban-list');
            mons = Array.isArray(r2?.mons) ? r2.mons : [];
            render();
            const extra = [];
            if (res.already) extra.push('另有 ' + res.already + ' 项已禁用');
            if (res.skippedOnly) extra.push(res.skippedOnly + ' 只仅剩该类招式无法全禁');
            statusEl.textContent = res.affected
              ? '已为 ' + res.affected + ' 只宝可梦禁用 ' + (res.affectedMoves || res.affected) + ' 项' + statusLabel + (extra.length ? '（' + extra.join('，') + '）' : '') + '。'
              : (extra.length ? '未新增禁用：' + extra.join('，') + '。' : '仓库中没有可禁用的' + statusLabel + '。');
          }
        } finally {
          busy = false;
          setActionsDisabled(false);
        }
      };
    };
    bindBanStatus(stunSporeBtn, 'paralysis', '麻痹变化技能');
    bindBanStatus(poisonPowderBtn, 'poison', '中毒变化技能');
    bindBanStatus(confuseRayBtn, 'confusion', '混乱变化技能');

    searchEl.oninput = () => render();
    refreshBtn.onclick = () => void refresh();
    return { refresh };
  }

  window.SpiderBanPanel = { setup };
})();
