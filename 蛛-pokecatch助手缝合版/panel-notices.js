(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const GUIDE_KEY = 'spiderUndergroundGuideSeenV1';
  const REMINDER_KEY = 'spiderUpdateReminderV1';
  const REMINDER_MS = 30 * 60 * 1000;

  function setupRules(dialog, confirm) {
    const input = byId('risk-warning-text');
    let readyAt = Infinity;
    let saving = false;
    let timer;

    function canConfirm() {
      return dialog.open && !saving && Date.now() >= readyAt && input.value === '我已了解';
    }

    function render() {
      const seconds = Math.ceil((readyAt - Date.now()) / 1000);
      confirm.disabled = !canConfirm();
      confirm.textContent = saving ? '正在保存…' : seconds > 0 ? '请阅读（' + seconds + ' 秒）' : '确认并继续';
      if (seconds <= 0) clearInterval(timer);
    }

    for (const event of ['paste', 'drop']) input.addEventListener(event, e => e.preventDefault());
    input.addEventListener('beforeinput', e => {
      if (['insertFromPaste', 'insertFromDrop', 'insertReplacementText'].includes(e.inputType)) e.preventDefault();
    });
    input.addEventListener('input', render);
    dialog.addEventListener('close', () => clearInterval(timer));

    return {
      canConfirm,
      open() {
        readyAt = Date.now() + 5000;
        input.value = '';
        dialog.showModal();
        render();
        timer = setInterval(render, 200);
      },
      setSaving(value) {
        saving = value;
        render();
      }
    };
  }

  function setup({ isVisible, mineIsOpen, getUpdate, showUpdates }) {
    const guide = byId('mine-guide');
    const zoom = byId('mine-guide-zoom');
    const reminder = byId('update-reminder');
    let guideSeen = false;
    let nextReminderAt = 0;
    let lastVersion = '';
    let checking = false;

    function openGuide() {
      zoom.setAttribute('aria-pressed', 'false');
      zoom.setAttribute('aria-label', '点击放大教程图片');
      byId('mine-guide-hint').textContent = '点击图片放大';
      guide.showModal();
      guide.querySelector('.mine-guide-scroll').scrollTo(0, 0);
    }

    zoom.onclick = () => {
      const enlarged = zoom.getAttribute('aria-pressed') !== 'true';
      zoom.setAttribute('aria-pressed', String(enlarged));
      zoom.setAttribute('aria-label', enlarged ? '点击缩小教程图片' : '点击放大教程图片');
      byId('mine-guide-hint').textContent = enlarged ? '点击图片缩小，可滚动查看' : '点击图片放大';
    };
    byId('mine-guide-close').onclick = () => guide.close();
    byId('mine-guide-open').onclick = openGuide;
    byId('update-reminder-later').onclick = () => reminder.close();
    byId('update-reminder-open').onclick = () => {
      reminder.close();
      showUpdates();
    };

    const canShow = () => isVisible() && !document.querySelector('dialog[open]');
    async function showDueNotice() {
      if (!canShow()) return;
      const update = getUpdate();
      const guideDue = !guideSeen && mineIsOpen();
      const updateDue = update && (lastVersion !== update.latest || Date.now() >= nextReminderAt);
      if (!guideDue && !updateDue) return;
      const saved = await chrome.storage.local.get([GUIDE_KEY, REMINDER_KEY]);
      guideSeen = saved[GUIDE_KEY] === true;
      if (!canShow()) return;
      if (!guideSeen && mineIsOpen()) {
        openGuide();
        guideSeen = true;
        await chrome.storage.local.set({ [GUIDE_KEY]: true });
        return;
      }
      if (!updateDue || getUpdate()?.latest !== update.latest) return;
      const previous = saved[REMINDER_KEY];
      const now = Date.now();
      lastVersion = update.latest;
      nextReminderAt = previous?.version === update.latest ? previous.at + REMINDER_MS : 0;
      if (now < nextReminderAt) return;
      byId('update-reminder-version').textContent = '当前 v' + update.current + '，可更新至 v' + update.latest + '。';
      reminder.showModal();
      nextReminderAt = now + REMINDER_MS;
      await chrome.storage.local.set({ [REMINDER_KEY]: { version: update.latest, at: now } });
    }

    async function check() {
      if (checking || !canShow()) return;
      const update = getUpdate();
      if ((guideSeen || !mineIsOpen()) && (!update || (lastVersion === update.latest && Date.now() < nextReminderAt))) return;
      checking = true;
      try {
        if (navigator.locks) await navigator.locks.request('spider-panel-notices', showDueNotice);
        else await showDueNotice();
      } catch (error) {
        console.warn('[蛛] 无法读取或保存弹窗状态', error);
      } finally {
        checking = false;
      }
    }

    setInterval(check, 1000);
    document.addEventListener('visibilitychange', check);
    return { check };
  }

  window.SpiderPanelNotices = { setup, setupRules };
})();
