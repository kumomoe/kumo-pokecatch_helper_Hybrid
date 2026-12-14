(() => {
  'use strict';

  function setup(send) {
    const byId = id => document.getElementById(id);
    const mod = byId('ban-module');
    const searchEl = byId('ban-search');
    const refreshBtn = byId('ban-refresh');
    const statusEl = byId('ban-status');
    const listEl = byId('ban-list');
    let mons = [];
    let busy = false;

    function node(tag, text, cls) {
      const el = document.createElement(tag);
      if (text != null) el.textContent = text;
      if (cls) el.className = cls;
      return el;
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
        listEl.replaceChildren();
        return;
      }
      statusEl.textContent = q
        ? '匹配 ' + shown.length + '／' + mons.length + ' 只已禁用技能的宝可梦（点击跳转到精灵页面）'
        : '共 ' + mons.length + ' 只已禁用技能的宝可梦（点击跳转到精灵页面）';
      const frag = document.createDocumentFragment();
      for (const m of shown) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'ban-card';
        const top = node('div', null, 'ban-card-top');
        const title = node('strong', (m.shiny ? '✦ ' : '') + m.name, m.shiny ? 'is-shiny' : '');
        const metaParts = ['Lv.' + m.level, m.rank + ' 阶'];
        if (m.where === 'pension') metaParts.push('培育屋中');
        else if (m.where === 'mining') metaParts.push('挖矿中');
        const meta = node('span', metaParts.join(' · '), 'ban-card-meta');
        top.append(title, meta);
        const tags = node('div', null, 'ban-tags');
        for (const b of m.bans) tags.append(node('span', '禁 ' + b.name, 'ban-tag'));
        card.append(top, tags);
        card.onclick = async () => {
          const res = await send('mega-ban-open', { options: { uid: m.uid } });
          if (!res?.opened) statusEl.textContent = res?.error || '无法打开该精灵详情。';
        };
        frag.append(card);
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

    searchEl.oninput = () => render();
    refreshBtn.onclick = () => void refresh();
    return { refresh };
  }

  window.SpiderBanPanel = { setup };
})();
