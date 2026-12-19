(() => {
  'use strict';

  const ORDER_KEY = 'spiderRailOrderV1';
  const HIDDEN_KEY = 'spiderRailHiddenV1';
  const DEFAULT_ORDER = ['mega', 'casino', 'mine', 'pokeblock', 'elite', 'spiky', 'craft', 'sell', 'loop', 'candy', 'filter', 'ban', 'egg'];
  const HIDEABLE_KEYS = new Set([...DEFAULT_ORDER, 'coyote']);
  const LABELS = {
    mega: 'Mega 石自动刷',
    casino: '游戏城预测',
    mine: '地下通道',
    pokeblock: '宝可方块预测',
    elite: '传说精英联盟模拟',
    spiky: '刺刺耳预测',
    craft: '宝石自动合成',
    sell: '道具自动售卖',
    loop: '定点循环',
    candy: '自动喂糖',
    filter: '原生筛选增强',
    ban: '禁用技能精灵',
    egg: '异色',
    coyote: '郊狼联动',
  };

  function setup(modules) {
    const rail = document.querySelector('.module-rail');
    const editMod = document.getElementById('rail-edit-module');
    const dropZone = document.getElementById('rail-hide-zone');
    const hiddenList = document.getElementById('rail-hidden-list');
    const resetBtn = document.getElementById('rail-reset-btn');
    const statusEl = document.getElementById('rail-edit-status');
    const buttonByKey = new Map(modules.map(m => [m.key, m.button]));
    const penBtn = buttonByKey.get('railEdit');
    const coyoteBtn = buttonByKey.get('coyote');
    const updateBtn = buttonByKey.get('update');
    const totalPlanBtn = buttonByKey.get('totalPlan');

    let order = [...DEFAULT_ORDER];
    let hidden = new Set();
    let drag = null;

    function normalizeOrder(raw) {
      const seen = new Set();
      const out = [];
      if (Array.isArray(raw)) {
        for (const k of raw) {
          if (DEFAULT_ORDER.includes(k) && !seen.has(k)) {
            seen.add(k);
            out.push(k);
          }
        }
      }
      for (const k of DEFAULT_ORDER) {
        if (!seen.has(k)) out.push(k);
      }
      return out;
    }

    function save() {
      void chrome.storage.local.set({
        [ORDER_KEY]: order,
        [HIDDEN_KEY]: [...hidden],
      }).catch(() => {});
    }

    function applyLayout(animateKeys) {
      const before = new Map();
      if (animateKeys) {
        for (const k of animateKeys) {
          const btn = buttonByKey.get(k);
          if (btn && !btn.hidden) before.set(k, btn.getBoundingClientRect().top);
        }
      }
      if (updateBtn && rail.firstElementChild !== updateBtn) {
        rail.prepend(updateBtn);
      }
      if (updateBtn && totalPlanBtn && updateBtn.nextElementSibling !== totalPlanBtn) updateBtn.after(totalPlanBtn);
      const anchor = coyoteBtn || penBtn;
      for (const k of order) {
        const btn = buttonByKey.get(k);
        if (!btn) continue;
        btn.hidden = hidden.has(k);
        if (anchor && btn.nextElementSibling !== anchor) {
          rail.insertBefore(btn, anchor);
        }
      }
      if (coyoteBtn) coyoteBtn.hidden = hidden.has('coyote');
      if (penBtn) penBtn.classList.toggle('is-bottom-anchor', hidden.has('coyote'));

      if (animateKeys && before.size) {
        for (const [k, oldTop] of before.entries()) {
          const btn = buttonByKey.get(k);
          if (!btn || btn.hidden || btn.classList.contains('is-dragging')) continue;
          const dy = oldTop - btn.getBoundingClientRect().top;
          if (Math.abs(dy) < 0.5) continue;
          btn.style.transition = 'none';
          btn.style.transform = `translateY(${dy}px)`;
          btn.getBoundingClientRect();
          btn.style.transition = 'transform 190ms cubic-bezier(.2,.8,.2,1)';
          btn.style.transform = '';
        }
      }
      renderHiddenTray();
    }

    function renderHiddenTray() {
      if (!hiddenList) return;
      const items = [...DEFAULT_ORDER, 'coyote'].filter(k => hidden.has(k));
      if (!items.length) {
        const empty = document.createElement('p');
        empty.className = 'rail-empty';
        empty.textContent = '暂无隐藏图标。直接把左侧栏的任意模块图标拖到这里即可隐藏。';
        hiddenList.replaceChildren(empty);
        return;
      }
      const frag = document.createDocumentFragment();
      for (const k of items) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'rail-hidden-chip';
        card.title = '点击恢复到侧边栏';
        const srcBtn = buttonByKey.get(k);
        const iconWrap = document.createElement('span');
        iconWrap.className = 'rail-chip-icon';
        if (srcBtn) {
          for (const child of srcBtn.childNodes) iconWrap.append(child.cloneNode(true));
        }
        const name = document.createElement('span');
        name.textContent = LABELS[k] || k;
        const restore = document.createElement('small');
        restore.textContent = '恢复';
        card.append(iconWrap, name, restore);
        card.onclick = () => {
          hidden.delete(k);
          applyLayout(order);
          const restored = buttonByKey.get(k);
          if (restored) {
            restored.classList.remove('rail-pop-in');
            restored.getBoundingClientRect();
            restored.classList.add('rail-pop-in');
            setTimeout(() => restored.classList.remove('rail-pop-in'), 320);
          }
          save();
          if (statusEl) statusEl.textContent = '已恢复「' + (LABELS[k] || k) + '」到侧边栏。';
        };
        frag.append(card);
      }
      hiddenList.replaceChildren(frag);
    }

    function setEditing(active) {
      rail.classList.toggle('is-rail-editing', !!active);
    }

    function rectHit(rect, x, y, pad = 0) {
      return x >= rect.left - pad && x <= rect.right + pad && y >= rect.top - pad && y <= rect.bottom + pad;
    }

    function startPointerDrag(key, btn, ev) {
      if (ev.button !== 0 || editMod.hidden || !HIDEABLE_KEYS.has(key)) return;
      ev.preventDefault();
      const startX = ev.clientX;
      const startY = ev.clientY;
      const btnRect = btn.getBoundingClientRect();
      const offsetX = startX - btnRect.left;
      const offsetY = startY - btnRect.top;
      let started = false;
      let ghost = null;
      const sortable = DEFAULT_ORDER.includes(key);

      function beginDrag() {
        started = true;
        btn.classList.add('is-dragging');
        ghost = btn.cloneNode(true);
        ghost.className = 'module-shortcut rail-drag-ghost';
        ghost.style.width = btnRect.width + 'px';
        ghost.style.height = btnRect.height + 'px';
        ghost.style.left = '0px';
        ghost.style.top = '0px';
        ghost.style.transform = `translate3d(${btnRect.left}px, ${btnRect.top}px, 0) scale(1.12)`;
        document.body.append(ghost);
        dropZone.classList.add('is-drag-active');
      }

      function onMove(e) {
        const dx = e.clientX - startX;
        const dy = e.clientY - startY;
        if (!started) {
          if (Math.hypot(dx, dy) < 5) return;
          beginDrag();
        }
        e.preventDefault();
        const gx = e.clientX - offsetX;
        const gy = e.clientY - offsetY;
        ghost.style.transform = `translate3d(${gx}px, ${gy}px, 0) scale(1.12)`;

        const dzRect = dropZone.getBoundingClientRect();
        const overDrop = rectHit(dzRect, e.clientX, e.clientY, 10);
        dropZone.classList.toggle('is-drag-over', overDrop);
        ghost.classList.toggle('is-over-hide', overDrop);

        if (!overDrop && sortable) {
          const railRect = rail.getBoundingClientRect();
          if (e.clientX <= railRect.right + 42) {
            const visibleOrder = order.filter(k => !hidden.has(k));
            const curIdx = visibleOrder.indexOf(key);
            let targetIdx = curIdx;
            for (let i = 0; i < visibleOrder.length; i++) {
              const otherKey = visibleOrder[i];
              if (otherKey === key) continue;
              const r = buttonByKey.get(otherKey).getBoundingClientRect();
              const mid = r.top + r.height / 2;
              if (i < curIdx && e.clientY < mid) { targetIdx = i; break; }
              if (i > curIdx && e.clientY > mid) { targetIdx = i; }
            }
            if (targetIdx !== curIdx && targetIdx >= 0) {
              const targetKey = visibleOrder[targetIdx];
              const fromPos = order.indexOf(key);
              const toPos = order.indexOf(targetKey);
              order.splice(fromPos, 1);
              order.splice(toPos, 0, key);
              applyLayout(visibleOrder);
            }
          }
        }
      }

      function onUp(e) {
        window.removeEventListener('pointermove', onMove, true);
        window.removeEventListener('pointerup', onUp, true);
        window.removeEventListener('pointercancel', onUp, true);
        drag = null;
        if (!started) return;
        btn.classList.remove('is-dragging');
        dropZone.classList.remove('is-drag-active', 'is-drag-over');
        if (ghost) ghost.remove();
        // Prevent the trailing click from switching away from customizer
        btn.dataset.justDragged = '1';
        setTimeout(() => { delete btn.dataset.justDragged; }, 80);

        const dzRect = dropZone.getBoundingClientRect();
        if (rectHit(dzRect, e.clientX, e.clientY, 10)) {
          hidden.add(key);
          applyLayout(order);
          save();
          if (statusEl) statusEl.textContent = '已隐藏「' + (LABELS[key] || key) + '」，随时可在下方点击恢复。';
        } else {
          save();
          if (statusEl) statusEl.textContent = '已保存新的侧边栏排序。';
        }
      }

      drag = { key };
      window.addEventListener('pointermove', onMove, true);
      window.addEventListener('pointerup', onUp, true);
      window.addEventListener('pointercancel', onUp, true);
    }

    for (const k of HIDEABLE_KEYS) {
      const btn = buttonByKey.get(k);
      if (!btn) continue;
      btn.setAttribute('draggable', 'false');
      for (const img of btn.querySelectorAll('img')) img.setAttribute('draggable', 'false');
      btn.addEventListener('dragstart', ev => { if (!editMod.hidden) ev.preventDefault(); });
      btn.addEventListener('pointerdown', ev => startPointerDrag(k, btn, ev));
      btn.addEventListener('click', ev => {
        if (btn.dataset.justDragged) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
        }
      }, true);
    }

    if (resetBtn) {
      resetBtn.onclick = () => {
        order = [...DEFAULT_ORDER];
        hidden.clear();
        applyLayout(order);
        save();
        if (statusEl) statusEl.textContent = '已恢复默认图标顺序与全部显示。';
      };
    }

    chrome.storage.local.get([ORDER_KEY, HIDDEN_KEY]).then(data => {
      order = normalizeOrder(data[ORDER_KEY]);
      hidden = new Set(Array.isArray(data[HIDDEN_KEY]) ? data[HIDDEN_KEY].filter(k => HIDEABLE_KEYS.has(k)) : []);
      applyLayout();
    }).catch(() => applyLayout());

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      let dirty = false;
      if (changes[ORDER_KEY]) { order = normalizeOrder(changes[ORDER_KEY].newValue); dirty = true; }
      if (changes[HIDDEN_KEY]) {
        const raw = changes[HIDDEN_KEY].newValue;
        hidden = new Set(Array.isArray(raw) ? raw.filter(k => HIDEABLE_KEYS.has(k)) : []);
        dirty = true;
      }
      if (dirty) applyLayout();
    });

    return { setEditing, isHidden: key => hidden.has(key) };
  }

  window.SpiderRailCustom = { setup };
})();
