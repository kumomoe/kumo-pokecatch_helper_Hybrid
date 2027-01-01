// 更新页：最上面只回答「要不要更新」，下面一条时间线列出各个版本，能退回的旧版直接在那一行退
(() => {
  'use strict';

  const STATE_KEY = 'spiderUpdateStateV1', TAPS = 5;
  const byId = id => document.getElementById(id);
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
  const mirrors = () => window.SpiderUpdateMirrors;
  const shown = version => mirrors().showVersion(version);

  function bg(msg) {
    return new Promise(resolve => {
      try {
        chrome.runtime.sendMessage(msg, resp => { void chrome.runtime.lastError; resolve(resp || {}); });
      } catch { resolve({}); }
    });
  }
  function installed() {
    try { return mirrors().installedVersion(chrome.runtime.getManifest()); } catch { return ''; }
  }
  function ago(ts) {
    if (!ts) return '还没查过';
    const diff = Date.now() - ts;
    if (diff < 60000) return '刚刚查过';
    if (diff < 3600000) return Math.floor(diff / 60000) + ' 分钟前查过';
    return new Date(ts).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) + ' 查过';
  }
  const dayOf = date => { const stamp = Date.parse(date); return Number.isFinite(stamp) ? new Date(stamp).toLocaleDateString('zh-CN', { month: 'numeric', day: 'numeric' }) : ''; };

  async function openInstaller(options = {}) {
    const resp = await bg({ type: 'spider-update-open-page', ...options });
    if (resp?.ok) return;
    try {
      const url = new URL(chrome.runtime.getURL('updater.html'));
      if (options.rollback) url.searchParams.set('rollback', options.rollback);
      if (options.channel) url.searchParams.set('channel', options.channel);
      window.open(url.href, '_blank', 'noopener');
    } catch { /* 打不开就算了，按钮还在 */ }
  }

  /* ---------- 版本时间线 ---------- */
  function setupLine() {
    const list = byId('up-line'), hint = byId('up-line-note');
    let archive = null, loading = false, latest = null, open = null;

    function rows() {
      const current = installed(), number = current.replace(/ .*$/, ''), all = new Map();
      for (const entry of archive || []) if (/^v\d+(?:\.\d+){1,3}(?:-beta)?$/.test(entry?.tag) && Array.isArray(entry.notes)) all.set(entry.tag, entry);
      if (latest) all.set(latest.tag, { ...latest, releasedAt: latest.releasedAt || all.get(latest.tag)?.releasedAt });
      // 装着的版本不在记录里时（例如自己打的包），也给它一行，知道自己在哪
      if (current && !all.has('v' + number)) all.set('v' + number, { tag: 'v' + number, notes: [], name: shown(current) });
      const order = new Intl.Collator(undefined, { numeric: true }), back = new Set(mirrors().rollbackChoices([...all.values()], current).map(entry => entry.tag));
      return [...all.values()].sort((a, b) => order.compare(b.tag, a.tag)).map(entry => ({
        ...entry, back: back.has(entry.tag), here: entry.tag === 'v' + number,
        fresh: !!latest && entry.tag === latest.tag && mirrors().isNewer(latest.tag.slice(1), current),
      }));
    }
    function draw() {
      const items = rows();
      if (open === null && items.length) open = (items.find(row => row.fresh) || items.find(row => row.here) || items[0]).tag;
      list.replaceChildren(...items.map(row => {
        const li = make('li', 'up-row' + (row.here ? ' is-here' : '') + (row.fresh ? ' is-fresh' : '')), beta = row.tag.endsWith('-beta');
        const head = make('button', 'up-row-head');
        head.type = 'button';
        head.setAttribute('aria-expanded', String(open === row.tag));
        head.append(make('b', '', row.name || shown(row.tag.replace(/-beta$/, '')).slice(1)));
        if (row.here) head.append(make('span', 'up-tag', '现在装的'));
        if (row.fresh) head.append(make('span', 'up-tag is-new', '新版'));
        if (beta) head.append(make('span', 'up-tag is-old', '测试版'));
        head.append(make('time', '', dayOf(row.releasedAt)), make('span', 'up-row-first', open === row.tag ? '' : row.notes[0] || ''));
        head.onclick = () => { open = open === row.tag ? '' : row.tag; draw(); };
        li.append(head);
        if (row.back) {
          const back = make('button', 'up-back', '退回');
          back.type = 'button';
          back.title = '退回 ' + shown(row.tag);
          back.onclick = () => void openInstaller({ rollback: row.tag });
          li.append(back);
        }
        if (open === row.tag) {
          const notes = make('ul', 'up-notes');
          notes.append(...(row.notes.length ? row.notes : ['这一版没有写更新内容。']).map(text => make('li', '', text)));
          li.append(notes);
        }
        return li;
      }));
      hint.textContent = items.length ? '点一行看改了什么。最近 8 个旧版可以退回。' : loading ? '正在读取…' : '暂时读不到版本记录。';
    }
    async function load() {
      if (loading || archive) return;
      loading = true;
      try {
        const entries = await fetch(chrome.runtime.getURL('release-history.json')).then(r => r.ok ? r.json() : null);
        if (Array.isArray(entries)) archive = entries;
      } catch { /* 联网查到的那一版仍会显示 */ } finally { loading = false; draw(); }
    }
    return {
      load, draw,
      update(state) {
        const notes = Array.isArray(state?.changelog) ? state.changelog.filter(note => typeof note === 'string' && note.trim()) : [];
        if (!/^\d+(?:\.\d+){1,3}$/.test(String(state?.latest || '')) || !notes.length) return;
        const next = { tag: 'v' + state.latest, notes, releasedAt: state.releasedAt };
        if (JSON.stringify(next) !== JSON.stringify(latest)) { latest = next; open = null; }
        draw();
      },
    };
  }

  /* ---------- 开发版 ---------- */
  function setupLab() {
    const card = byId('up-lab');
    let busy = false, found = null, taps = [];
    async function look() {
      if (busy) return;
      busy = true;
      const say = make('p', '', '正在看有没有新的…'), go = make('button', 'primary', '安装');
      go.type = 'button'; go.disabled = true;
      card.replaceChildren(make('b', '', '开发版'), say, go);
      go.onclick = () => void openInstaller({ channel: 'dev' });
      try { found = (await mirrors().fetchUpdateManifest('dev')).manifest; } catch { found = null; }
      const current = installed(), mine = current.endsWith(' 开发版'), newer = found && mirrors().cmpVersion(found.version, current) > 0;
      say.textContent = !found ? '暂时读不到，点「安装」可以选电脑里的安装包。' : mine && !newer ? '已经是最新的 ' + shown(found.version) + '。' : '可以装 ' + shown(found.version) + '，设置都会保留。';
      go.textContent = mine && !newer ? '重新安装' : '安装';
      go.disabled = false;
      busy = false;
    }
    const show = () => { card.hidden = false; void look(); };
    document.addEventListener('click', event => {
      if (!event.target.closest?.('.dock-item[data-group=help]')) return;
      taps = [...taps.filter(at => Date.now() - at < 3000), Date.now()];
      if (taps.length < TAPS) return;
      taps = [];
      window.SpiderShell?.openPage('update');
      show();
    });
    // 装着开发版的人不用再点
    return { view: () => { if (!card.hidden || installed().endsWith(' 开发版')) show(); } };
  }

  function setup() {
    const line = setupLine(), lab = setupLab();
    const hero = byId('up-hero'), title = byId('up-title'), sub = byId('up-sub'), ver = byId('up-ver'), go = byId('up-go'), again = byId('up-check'), shortcut = byId('toggle-update');
    let current = { current: installed() }, checking = false;
    // 超过一分钟还没结果，多半是后台被浏览器关掉了，不再显示检测中
    const pending = () => checking || Date.now() - (Number(current.checkingSince) || 0) < 60000;

    function render(state) {
      current = state || { current: installed() };
      const mine = current.current || installed(), latest = current.latest || '', fresh = current.status === 'new', dev = mine.endsWith(' 开发版'), wait = pending();
      const tone = fresh ? 'new' : wait ? 'wait' : current.status === 'latest' ? 'ok' : ['error', 'stale'].includes(current.status) ? 'bad' : 'idle';
      hero.dataset.state = tone;
      ver.textContent = shown(fresh ? latest : mine).replace(/ .*$/, '') || '—';
      title.textContent = { new: '有新版本', wait: '正在检查', ok: dev ? '开发版' : '已经是最新', bad: current.status === 'stale' ? '更新源还没同步' : '没连上', idle: dev ? '开发版' : '还没检查' }[tone];
      const from = current.mirrorLabel ? '，来自 ' + current.mirrorLabel : '';
      sub.textContent = fresh ? '现在装的是 ' + shown(mine) + '。更新后设置都会保留。'
        : current.status === 'stale' && tone === 'bad' ? '更新源给的是 ' + shown(current.stale) + '，比现在装的旧。过一会儿再查。现在装的照常能用。'
        : tone === 'bad' ? '连不上更新服务器，过一会儿再试。现在装的照常能用。'
        : ago(current.checkedAt) + (current.checkedAt ? from : '') + '。每 3 小时自动检查一次。';
      go.textContent = fresh ? '更新到 ' + shown(latest) : dev && latest ? '换回正式版 ' + shown(latest) : '重新安装';
      go.classList.toggle('primary', fresh);
      again.disabled = wait;
      again.textContent = wait ? '检查中…' : '再查一次';
      shortcut?.classList.toggle('has-update', fresh);
      if (shortcut) { shortcut.title = fresh ? '发现新版本 ' + shown(latest) + '，点击更新' : '检查更新'; shortcut.setAttribute('aria-label', shortcut.title); }
      line.update(current);
    }
    async function loadCached() { render((await bg({ type: 'spider-update-state' })).state); }
    async function check(force) {
      if (checking) return;
      checking = true;
      render(current);
      let state = null;
      try { state = (await bg({ type: 'spider-update-check', force: !!force })).state; } finally { checking = false; render(state || current); }
    }
    go.onclick = () => void openInstaller();
    again.onclick = () => void check(true);
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[STATE_KEY]) render({ ...changes[STATE_KEY].newValue, current: installed() });
    });
    return {
      async init() { await loadCached(); void check(false); },
      getAvailableUpdate: () => current.current === installed() && current.status === 'new' && current.latest && current.latest !== current.current ? current : null,
      onOpen: () => { void check(false); },
      onView: () => { line.draw(); void line.load(); lab.view(); },
      refresh: () => { void loadCached(); },
    };
  }

  window.SpiderUpdatePanel = { setup };
})();
