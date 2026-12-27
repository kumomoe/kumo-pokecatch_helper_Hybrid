(() => {
  'use strict';

  const STATE_KEY = 'spiderUpdateStateV1';
  const ROLLBACK_LIMIT = 5;
  // Withdrawn or misnumbered releases, not offered as rollback targets
  const ROLLBACK_HIDDEN = new Set(['v12.89', 'v12.90', 'v12.95']);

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

  function setupHistory(onArchive) {
    const box = byId('update-changelog');
    const list = byId('update-changelog-list');
    const status = byId('update-history-status');
    const rows = new Map();
    const recent = new Map();
    const versions = new Intl.Collator(undefined, {numeric:true});
    const times = new Intl.DateTimeFormat('zh-CN',{
      year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hourCycle:'h23'
    });
    let archive;
    let loading = false;

    function render() {
      if (!box.open) return;
      const entries = new Map();
      for (const entry of archive || []) {
        if (/^v\d+(?:\.\d+){1,3}(?:-beta)?$/.test(entry?.tag) && Array.isArray(entry.notes)) {
          entries.set(entry.tag, entry);
        }
      }
      for (const [tag,entry] of recent) {
        entries.set(tag,{notes:entry.notes,releasedAt:entry.releasedAt||entries.get(tag)?.releasedAt});
      }
      const sorted = [...entries].sort(([a],[b]) => versions.compare(b,a));
      let position = list.firstElementChild;
      for (const [tag,{notes,releasedAt}] of sorted) {
        let row = rows.get(tag);
        if (!row) {
          row = document.createElement('details');
          row.className = 'update-history-version';
          const beta = tag.endsWith('-beta');
          row.dataset.channel = beta ? 'beta' : 'stable';
          row.dataset.version = tag;
          const title = document.createElement('summary');
          title.textContent = tag.replace(/-beta$/, '') + (beta ? ' 测试版' : ' 正式版');
          const time = document.createElement('time');
          time.className = 'update-history-time';
          title.append(time);
          row.append(title, document.createElement('ol'));
          rows.set(tag,row);
        }
        const time = row.firstElementChild.lastElementChild;
        const stamp = Date.parse(releasedAt);
        time.hidden = !Number.isFinite(stamp);
        if (!time.hidden && time.dateTime !== releasedAt) {
          time.dateTime = releasedAt;
          time.textContent = times.format(stamp);
        }
        const items = row.lastElementChild;
        if (items.childElementCount !== notes.length ||
            notes.some((text,index) => items.children[index]?.textContent !== text)) {
          items.replaceChildren(...notes.map(text => {
            const item = document.createElement('li');
            item.textContent = text;
            return item;
          }));
        }
        if (row !== position) list.insertBefore(row,position);
        position = row.nextElementSibling;
      }
      status.hidden = !!sorted.length;
      status.textContent = loading ? '正在读取更新记录…' : '暂未读取到更新记录';
    }

    function openInstalledVersion() {
      if (!box.open) return;
      const installed = getManifestVer();
      const number = installed.match(/^\d+(?:\.\d+){1,3}/)?.[0];
      const tag = 'v' + number + (installed.endsWith(' 测试版') ? '-beta' : '');
      const target = rows.get(tag) || list.firstElementChild;
      for (const row of rows.values()) row.open = row === target;
    }

    async function loadHistory() {
      if (loading) return;
      if (archive) { render(); openInstalledVersion(); return; }
      loading = true;
      render();
      try {
        const response = await fetch(chrome.runtime.getURL('release-history.json'));
        if (!response.ok) throw Error('History unavailable');
        const entries = await response.json();
        if (Array.isArray(entries)) {
          archive = entries;
          onArchive(archive);
        }
      } catch { /* Update checks can still supply recent notes. */ }
      finally { loading = false; render(); openInstalledVersion(); }
    }
    box.addEventListener('toggle',loadHistory);
    const update = (state, channel) => {
      const version = String(state?.latest || '');
      const notes = Array.isArray(state?.changelog)
        ? state.changelog.filter(note => typeof note === 'string' && note.trim()) : [];
      if (!/^\d+(?:\.\d+){1,3}$/.test(version) || !notes.length) return;
      const tag = 'v' + version + (channel === 'beta' ? '-beta' : '');
      recent.set(tag,{notes,releasedAt:state.releasedAt});
      render();
    };
    return {update, load:()=>{ if (!archive) void loadHistory(); }};
  }

  function setupBeta(updateHistory) {
    const cur = byId('beta-update-cur-ver');
    const latest = byId('beta-update-latest-ver');
    const status = byId('beta-update-status-text');
    const meta = byId('beta-update-meta-text');
    const checkButton = byId('beta-update-check-btn');
    const install = byId('beta-update-install-btn');
    let busy = false;
    let checked = false;
    let state = {};

    function render() {
      const current = getManifestVer();
      const installedBeta = current.endsWith(' 测试版');
      const hasUpdate = window.SpiderUpdateMirrors.hasChannelUpdate(state.latest, current, 'beta');
      cur.textContent = current ? 'v' + current : '—';
      const suffix = hasUpdate ? '（可更新）' : installedBeta ? '（已是最新）' : '';
      latest.textContent = state.latest ? 'v' + state.latest + suffix : '待检测';
      latest.dataset.state = hasUpdate ? 'new' : state.latest ? 'latest' : 'idle';
      checkButton.disabled = busy;
      checkButton.textContent = busy ? '检测中…' : '检查更新';
      install.disabled = busy || !state.zipPath;
      install.classList.toggle('has-update-btn', hasUpdate);
      const installLabel = hasUpdate ? '一键安装' : installedBeta ? '重新安装测试版' : '安装测试版';
      install.textContent = state.latest ? installLabel + ' v' + state.latest : '安装测试版';
      status.textContent = busy ? '正在检查测试版…'
        : hasUpdate ? '发现新测试版，可手动安装。'
        : state.latest ? (installedBeta ? '当前已是最新测试版，无需更新。' : '可手动安装测试版。')
        : state.status === 'error' ? '暂未获取到测试版，可手动重试。' : '测试更新仅在这里显示。';
      status.dataset.tone = busy ? 'checking' : hasUpdate ? 'new' : state.latest ? 'latest' : state.status || 'idle';
      meta.textContent = '上次检测：' + formatTime(state.checkedAt) + (state.mirrorLabel ? ' · 当前节点：' + state.mirrorLabel : '');
    }

    async function check(force) {
      if (busy || (checked && !force)) return;
      busy = true;
      render();
      const response = await bg({type:'spider-update-check', channel:'beta', force});
      checked = true;
      busy = false;
      state = response.state || {status:'error'};
      render();
      updateHistory(response.state,'beta');
    }
    checkButton.onclick = () => void check(true);
    install.onclick = () => void bg({type:'spider-update-open-page', channel:'beta'});
    render();
    return check;
  }

  function setup() {
    const {update:updateHistory,load:loadHistory} = setupHistory(entries => {
      stableReleases = entries.filter(entry => /^v\d+(?:\.\d+){1,3}$/.test(entry?.tag));
      renderRollback();
    });
    const checkBeta = setupBeta(updateHistory);
    const toggleBtn = byId('toggle-update');
    // 连点五次更新图标，更新页才出现「开发版」一栏
    let taps = [];
    toggleBtn?.addEventListener('click', () => {
      taps = [...taps.filter(at => Date.now() - at < 3000), Date.now()];
      if (taps.length < 5) return;
      taps = [];
      byId('dev-update-card').hidden = false;
      queueMicrotask(() => { if (toggleBtn.getAttribute('aria-expanded') !== 'true') toggleBtn.click(); });
    });
    byId('dev-update-open').onclick = () => { void bg({type:'spider-update-open-page', channel:'dev'}); };
    const curEl = byId('update-cur-ver');
    const latestEl = byId('update-latest-ver');
    const statusEl = byId('update-status-text');
    const metaEl = byId('update-meta-text');
    const checkBtn = byId('update-check-btn');
    const installBtn = byId('update-install-btn');

    const rollbackBtn = byId('update-rollback-btn');
    const rollbackSelect = byId('update-rollback-select');
    let currentState = { current: getManifestVer() };
    let checking = false;
    let stableReleases = [];

    function renderRollbackButton() {
      rollbackBtn.disabled = !rollbackSelect.value;
      rollbackBtn.textContent = rollbackSelect.value ? '回退 ' + rollbackSelect.value : '回退';
    }

    // The newest stable versions below the installed one (for a beta: below the latest stable), newest first
    function renderRollback() {
      if (!rollbackBtn || !rollbackSelect) return;
      const installed = getManifestVer();
      const base = installed.endsWith(' 测试版') ? currentState.latest : installed;
      const compare = window.SpiderUpdateMirrors.cmpVersion;
      const choices = base ? stableReleases.filter(entry => compare(entry.tag, base) < 0 && !ROLLBACK_HIDDEN.has(entry.tag))
        .sort((a,b) => compare(b.tag, a.tag)).slice(0, ROLLBACK_LIMIT) : [];
      // This runs on every update check, so an unchanged list is left alone: an open menu stays open, the pick stays picked
      const tags = choices.map(entry => entry.tag);
      if (tags.join() !== [...rollbackSelect.options].map(option => option.value).join()) {
        const picked = rollbackSelect.value;
        rollbackSelect.replaceChildren(...(choices.length ? choices.map(({tag,releasedAt}) => {
          const stamp = Date.parse(releasedAt);
          const day = Number.isFinite(stamp) ? new Date(stamp).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'}) : '';
          return new Option(day ? tag + '（' + day + '）' : tag, tag);
        }) : [new Option('暂无可选版本', '')]));
        if (tags.includes(picked)) rollbackSelect.value = picked;
      }
      rollbackSelect.disabled = !choices.length;
      renderRollbackButton();
    }

    function render(st) {
      currentState = st || { current: getManifestVer() };
      const cur = currentState.current || getManifestVer() || '—';
      const latest = currentState.latest || '';
      const hasUpdate = currentState.status === 'new';
      const installedBeta = cur.endsWith(' 测试版');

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
          latestEl.textContent = 'v' + latest + (installedBeta ? '' : '（已是最新）');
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
          statusEl.textContent = installedBeta ? '当前安装测试版，可切回正式版。' : '当前已是最新版本，无需更新。';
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
        installBtn.textContent = installedBeta ? '切回正式版' : hasUpdate ? `一键安装 v${latest}` : '一键安装';
      }

      renderRollback();
      updateHistory(currentState,'stable');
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

    async function openInstaller(rollback) {
      const resp = await bg({ type: 'spider-update-open-page', rollback });
      if (!resp || !resp.ok) {
        try {
          const url = new URL(chrome.runtime.getURL('updater.html'));
          if (rollback) url.searchParams.set('rollback', rollback);
          window.open(url.href, '_blank', 'noopener');
        } catch { /* ignore */ }
      }
    }

    if (checkBtn) checkBtn.addEventListener('click', () => { void check(true); });
    if (installBtn) installBtn.addEventListener('click', () => { void openInstaller(); });
    rollbackSelect?.addEventListener('change', renderRollbackButton);
    rollbackBtn?.addEventListener('click', () => {
      if (rollbackSelect?.value) void openInstaller(rollbackSelect.value);
    });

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
      onView: () => { loadHistory(); void checkBeta(false); },
      refresh: () => { void loadCached(); }
    };
  }

  window.SpiderUpdatePanel = { setup };
})();
