(() => {
  'use strict';

  const byId = id => document.getElementById(id);
  const REMINDER_KEY = 'spiderUpdateReminderV1';
  const REMINDER_MS = 7 * 24 * 60 * 60 * 1000;

  function setup({ isVisible, getUpdate, showUpdates }) {
    const reminder = byId('update-reminder');
    let nextReminderAt = 0;
    let lastVersion = '';
    let checking = false;

    byId('update-reminder-later').onclick = () => reminder.close();
    byId('update-reminder-open').onclick = () => {
      reminder.close();
      showUpdates();
    };

    const canShow = () => isVisible() && !document.querySelector('dialog[open]');
    async function showDueNotice() {
      if (!canShow()) return;
      const update = getUpdate();
      const updateDue = update && (lastVersion !== update.latest || Date.now() >= nextReminderAt);
      if (!updateDue) return;
      const saved = await chrome.storage.local.get(REMINDER_KEY);
      if (!canShow()) return;
      if (getUpdate()?.latest !== update.latest) return;
      const previous = saved[REMINDER_KEY];
      const now = Date.now();
      lastVersion = update.latest;
      nextReminderAt = previous?.version === update.latest ? previous.at + REMINDER_MS : 0;
      if (now < nextReminderAt) return;
      byId('update-reminder-version').textContent = '当前 ' + window.SpiderUpdateMirrors.showVersion('v' + update.current) + '，可更新至 ' + window.SpiderUpdateMirrors.showVersion('v' + update.latest) + '。';
      reminder.showModal();
      nextReminderAt = now + REMINDER_MS;
      await chrome.storage.local.set({ [REMINDER_KEY]: { version: update.latest, at: now } });
    }

    async function check() {
      if (checking || !canShow()) return;
      const update = getUpdate();
      if (!update || (lastVersion === update.latest && Date.now() < nextReminderAt)) return;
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

  window.SpiderPanelNotices = { setup };
})();
