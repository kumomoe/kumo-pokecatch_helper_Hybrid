(() => {
  'use strict';

  const STATE_KEY = 'spiderUpdateStateV1';

  function byId(id) {
    return document.getElementById(id);
  }

  function bg(msg) {
    return new Promise(resolve => {
      try {
        chrome.runtime.sendMessage(msg, resp => {
          void chrome.runtime.lastError;
          resolve(resp || {});
        });
      } catch {
        resolve({});
      }
    });
  }

  function formatTime(ts) {
    if (!ts) return '尚未检测';
    const diff = Date.now() - ts;
    if (diff < 60000) return '刚刚';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前';
    const d = new Date(ts);
    const pad = n => (n < 10 ? '0' : '') + n;
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function getManifestVer() {
    try {
      const m = chrome.runtime.getManifest();
      return String(m.version_name || m.version || '');
    } catch {
      return '';
    }
  }

  function setup() {
    const toggleBtn = byId('toggle-update');
    const curEl = byId('update-cur-ver');
    const latestEl = byId('update-latest-ver');
    const statusEl = byId('update-status-text');
    const metaEl = byId('update-meta-text');
    const checkBtn = byId('update-check-btn');
    const installBtn = byId('update-install-btn');
    const notesBox = byId('update-changelog');
    const notesList = byId('update-changelog-list');

    let currentState = { current: getManifestVer() };
    let checking = false;

    function render(st) {
      currentState = st || { current: getManifestVer() };
      const cur = currentState.current || getManifestVer() || '—';
      const latest = currentState.latest || '';
      const hasUpdate = currentState.status === 'new';

      if (toggleBtn) {
        toggleBtn.classList.toggle('has-update', hasUpdate);
        toggleBtn.title = hasUpdate ? `发现新版本 v${latest}，点击更新` : '检查更新';
        toggleBtn.setAttribute('aria-label', toggleBtn.title);
      }

      if (curEl) curEl.textContent = 'v' + cur;
      if (latestEl) {
        if (hasUpdate) {
          latestEl.textContent = 'v' + latest + '（可更新）';
          latestEl.dataset.state = 'new';
        } else if (latest) {
          latestEl.textContent = 'v' + latest + '（已是最新）';
          latestEl.dataset.state = 'latest';
        } else {
          latestEl.textContent = '待检测';
          latestEl.dataset.state = 'idle';
        }
      }

      if (statusEl) {
        if (checking || currentState.status === 'checking') {
          statusEl.textContent = '正在自动测速并检查云端版本…';
          statusEl.dataset.tone = 'checking';
        } else if (hasUpdate) {
          statusEl.textContent = `发现新版本 v${latest}！点击下方「一键安装」即可升级。`;
          statusEl.dataset.tone = 'new';
        } else if (currentState.status === 'latest') {
          statusEl.textContent = '当前已是最新版本，无需更新。';
          statusEl.dataset.tone = 'latest';
        } else if (currentState.status === 'error') {
          statusEl.textContent = '检测失败：' + (currentState.error || '当前网络暂时无法连通更新节点');
          statusEl.dataset.tone = 'error';
        } else {
          statusEl.textContent = '每 30 分钟及每次打开插件时检查更新。';
          statusEl.dataset.tone = 'idle';
        }
      }

      if (metaEl) {
        const parts = ['上次检测：' + formatTime(currentState.checkedAt)];
        if (currentState.mirrorLabel) parts.push('当前节点：' + currentState.mirrorLabel);
        metaEl.textContent = parts.join(' · ');
      }

      if (checkBtn) {
        checkBtn.disabled = checking || currentState.status === 'checking';
        checkBtn.textContent = checkBtn.disabled ? '检测中…' : '检查更新';
      }

      if (installBtn) {
        installBtn.classList.toggle('has-update-btn', hasUpdate);
        installBtn.textContent = hasUpdate ? `一键安装 v${latest}` : '一键安装';
      }

      if (notesBox && notesList) {
        const items = Array.isArray(currentState.changelog) ? currentState.changelog.filter(Boolean) : [];
        if (items.length) {
          notesBox.hidden = false;
          notesList.replaceChildren(...items.map(text => {
            const li = document.createElement('li');
            li.textContent = text;
            return li;
          }));
        } else {
          notesBox.hidden = true;
          notesList.replaceChildren();
        }
      }
    }

    async function loadCached() {
      const resp = await bg({ type: 'spider-update-state' });
      if (resp && resp.state) render(resp.state);
      else render({ current: getManifestVer() });
    }

    async function check(force) {
      if (checking) return;
      checking = true;
      render(currentState);
      try {
        const resp = await bg({ type: 'spider-update-check', force: !!force });
        if (resp && resp.state) render(resp.state);
      } finally {
        checking = false;
        render(currentState);
      }
    }

    async function openInstaller() {
      const resp = await bg({ type: 'spider-update-open-page' });
      if (!resp || !resp.ok) {
        try {
          window.open(chrome.runtime.getURL('updater.html'), '_blank', 'noopener');
        } catch { /* ignore */ }
      }
    }

    if (checkBtn) checkBtn.addEventListener('click', () => { void check(true); });
    if (installBtn) installBtn.addEventListener('click', () => { void openInstaller(); });

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes[STATE_KEY]) return;
      render(changes[STATE_KEY].newValue || { current: getManifestVer() });
    });

    async function init() {
      await loadCached();
      void check(false);
    }

    return {
      init,
      getAvailableUpdate: () => currentState.current === getManifestVer()
        && currentState.status === 'new'
        && currentState.latest && currentState.latest !== currentState.current ? currentState : null,
      onOpen: () => { void check(false); },
      refresh: () => { void loadCached(); }
    };
  }

  window.SpiderUpdatePanel = { setup };
})();
