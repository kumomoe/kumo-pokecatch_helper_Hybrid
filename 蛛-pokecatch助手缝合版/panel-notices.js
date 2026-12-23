(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const GUIDE_KEY = 'spiderUndergroundGuideSeenV1';
  const REMINDER_KEY = 'spiderUpdateReminderV1';
  const REMINDER_MS = 7 * 24 * 60 * 60 * 1000;

  function setupRules(dialog, confirm) {
    const acknowledge = byId('risk-warning-acknowledge');
    let saving = false;

    function canConfirm() {
      return dialog.open && !saving && acknowledge.checked;
    }

    function render() {
      acknowledge.disabled = saving;
      confirm.disabled = !canConfirm();
      confirm.textContent = saving ? '正在保存…' : '确定';
    }

    acknowledge.addEventListener('change', render);

    return {
      canConfirm,
      open() {
        acknowledge.checked = false;
        dialog.showModal();
        render();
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
