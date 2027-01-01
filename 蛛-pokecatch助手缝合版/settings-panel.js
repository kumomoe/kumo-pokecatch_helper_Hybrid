// 「设置」模块：保活与接续、存档备份、按功能导出日志。日志和备份只存成玩家自己设备上的文件，不会自动上传。
(() => {
  'use strict';

  // 分成哪些功能、各带什么，都在 log-map.js
  const Features = globalThis.SpiderLogMap;
  // 单独导出时一项最长这么多字；全部导出时短一些，免得文件大得发不出去
  const LARGEST = 400000, SMALL = 60000;

  async function readSettings(test, most = LARGEST) {
    const all = await chrome.storage.local.get(null);
    return Object.fromEntries(Object.entries(all).filter(([key]) => !Features.PRIVATE.test(key) && test(key)).map(([key, value]) => {
      const size = JSON.stringify(value)?.length || 0;
      return [key, size > most ? '内容过长（' + size + ' 字），未导出' : value];
    }));
  }

  function environment() {
    return {
      userAgent: navigator.userAgent, language: navigator.language, touch: navigator.maxTouchPoints, screen: screen.width + '×' + screen.height + ' @' + devicePixelRatio, skin: document.body.dataset.skin, cores: navigator.hardwareConcurrency, memoryGB: navigator.deviceMemory,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, support: window.SpiderCompat?.result || '没有检测过',
    };
  }

  function fileName(label, version, now) {
    const pad = value => String(value).padStart(2, '0');
    return label.replace(/\s+/g, '') + '-v' + version.replace(/\s*测试版$/, '') + '-' + now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate())
      + '-' + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds()) + '.json';
  }

  const failed = error => ({ error: String(error?.message || error) });
  function head(kind) {
    const manifest = chrome.runtime.getManifest(), now = new Date();
    return { kind, format: 2, version: manifest.version_name || manifest.version, exportedAt: now.toISOString(), time: now.toLocaleString('zh-CN', { hour12: false }), environment: environment() };
  }
  // 一个功能的内容。地下通道排班另有一份计算过程
  async function part(item, send, all) {
    const reply = await send('mega-log-export', { module: item.key, all }).catch(failed), out = reply?.records ? { ...reply } : { error: reply?.error || '游戏页没有回应' };
    if (item.set) out.settings = await readSettings(key => item.set.test(key), all ? SMALL : LARGEST).catch(failed);
    if (item.debug) {
      const debug = await send('mega-mine-calc-debug-log', {}).catch(failed);
      if (debug?.text) { out.calc = JSON.parse(debug.text); out.bridge = debug.bridge; } else out.calcError = debug?.error || '游戏页没有回应';
    }
    return out;
  }
  // 最上面几句话：打开文件先看这里
  function overview(log, items) {
    const running = Object.entries(log.running || {}).filter(([, text]) => /^正在打|^开着/.test(text)), last = items.flatMap(([name, one]) => (one.records || []).slice(-1).map(row => [row.at, name + '：' + row.time + ' ' + row.text])).sort((x, y) => y[0] - x[0]).slice(0, 6);
    return ['插件 v' + log.version + '，游戏 ' + (log.page?.game || '没读到') + '，导出时间 ' + log.time, running.length ? '在跑的：' + running.map(([name, text]) => name + '（' + text + '）').join('；') : '没有任务在跑', '插件报错 ' + (log.errors?.length || 0) + ' 条', ...last.length ? ['最近的记录：', ...last.map(([, text]) => text)] : []];
  }
  async function collect(item, send) {
    const base = head(item.name + '日志'), common = await send('mega-log-export', { module: 'common' }).catch(failed), one = await part(item, send, false), { save, ...rest } = one;
    const log = { ...base, ...common?.page ? common : { gameError: common?.error || '游戏页没有回应' } };
    return { ...base, overview: overview(log, [[item.name, one]]), ...log, ...rest, save };
  }
  // 全部功能装进一个文件：存档只放一份，没归到任何功能的设置也带上
  async function collectAll(send, say) {
    const base = head('全部功能日志'), common = await send('mega-log-export', { module: 'common', all: true }).catch(failed), functions = {}, items = [];
    for (const [i, item] of Features.ITEMS.entries()) {
      say(i + 1, Features.ITEMS.length, item.name);
      const one = await part(item, send, true);
      functions[item.name] = one; items.push([item.name, one]);
    }
    const { save, ...rest } = common?.page ? common : { gameError: common?.error || '游戏页没有回应' }, log = { ...base, ...rest };
    return { ...base, overview: overview(log, items), ...rest, functions, otherSettings: await readSettings(key => !Features.ITEMS.some(item => item.set?.test(key)), 4000).catch(failed), save };
  }

  function save(text, name) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    const area = document.createElement('textarea');
    area.value = text;
    area.style.cssText = 'position:fixed;inset:0;opacity:0';
    document.body.append(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    return copied;
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  /* ---------- 保活与接续 ---------- */
  const KEEP_KEY = 'spiderKeepAliveV1', RESUME_KEY = 'spiderRefreshResume';
  // [设置名, 名称, 说明, 默认]
  const KEEP = [
    ['resume', '刷新网页后接着做', '刷新或重新进入游戏时，没做完的任务自动继续', false],
    ['enter', '进游戏自动继续', '停在标题页时自动点「继续」，不会点「新游戏」', true],
    ['reconnect', '断线重连', '云存档连不上时，每隔十几秒催游戏重连一次', true],
    ['reload', '断线自动刷新', '断了 3 分钟还没好就刷新，30 分钟内最多 3 次。正在打工厂、对战塔、联盟时不刷新', true],
    ['update', '游戏更新自动重新加载', '只点游戏的新版本提示，工厂、联盟等进行中先等结算', true],
    ['results', '自动确认获得和结算', '确认捕获异色、第一次抓到的新精灵、超级石、晶洞和工厂等结果。需要选择或消费的弹窗留给您', false],
    ['retry', '加载失败自动重试', '游戏打不开或白屏时，等网站恢复了再自动重试', true],
    ['visible', '最小化保持在线', '最小化后游戏照常打，不转成离线。要和「静音保活」「刷新网页后接着做」一起开，更费电', false],
    ['audio', '静音保活', '放一段听不见的声音，让浏览器不给后台页面降速', false],
    ['active', '反挂机活跃', '一分钟没动鼠标时，每隔半分钟左右模拟一次移动。游戏现在不检查挂机，一般不用开', false],
  ];
  function setupKeep(send) {
    const box = document.getElementById('keep-list'), status = document.getElementById('keep-status'), inputs = {};
    let set = {}, failed = '';
    async function change(key, on) {
      try {
        if (key === 'resume') await chrome.storage.local.set({ [RESUME_KEY]: on });
        else await chrome.storage.local.set({ [KEEP_KEY]: set = { ...set, [key]: on, v: 2 } });
        failed = '';
      } catch { inputs[key].checked = !on; failed = '没有保存，请重试。'; }
      void refresh();
    }
    box.append(...KEEP.map(([key, name, hint]) => {
      const row = el('label', 'row keep-row'), text = el('span', 'keep-text'), input = el('input', 'filter-toggle');
      input.type = 'checkbox';
      input.setAttribute('role', 'switch');
      input.disabled = true;
      input.onchange = () => void change(key, input.checked);
      inputs[key] = input;
      text.append(el('b', '', name), el('small', '', hint));
      row.append(text, input);
      return row;
    }));
    function show(saved, resume) {
      set = saved || {};
      for (const [key, , , usual] of KEEP) { inputs[key].checked = key === 'resume' ? resume === true : set[key] ?? usual; inputs[key].disabled = false; }
    }
    const read = () => chrome.storage.local.get([KEEP_KEY, RESUME_KEY]).then(values => show(values[KEEP_KEY], values[RESUME_KEY])).catch(() => { failed = '暂时读不到设置。'; });
    void read();
    chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && (changes[KEEP_KEY] || changes[RESUME_KEY])) void read(); });
    async function refresh() {
      const now = await send('mega-home-keep-status');
      const missing = inputs.visible.checked ? [['audio', '静音保活'], ['resume', '刷新网页后接着做']].filter(([key]) => !inputs[key].checked).map(([, name]) => `「${name}」`) : [];
      status.textContent = failed || [missing.length && `最小化保持在线还要打开${missing.join('和')}`, now?.net && '连接：' + now.net, now?.audio && '静音保活：' + now.audio].filter(Boolean).join('　');
    }
    return refresh;
  }

  /* ---------- 存档备份 ---------- */
  function setupBackup(send) {
    const byId = id => document.getElementById(id), KEY = 'spiderSaveBackup';
    const on = byId('backup-on'), held = byId('backup-held'), summary = byId('backup-summary'), box = byId('backup-list'), status = byId('backup-status');
    const ask = message => chrome.runtime.sendMessage({ type: 'spider-backup', ...message }).catch(() => null);
    const pad = value => String(value).padStart(2, '0');
    const when = at => { const d = new Date(at); return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
    const size = bytes => bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
    // 默认只列现在这个账号的；游戏页没开时，按最近备份过的那个算
    let seen = '', others = false;
    async function exportOne(item, button, other) {
      button.disabled = true;
      const reply = await ask({ op: 'get', id: item.id });
      button.disabled = false;
      if (!reply?.text) { status.textContent = reply?.error || '导出失败，请重试。'; return; }
      const d = new Date(item.at);
      const name = `存档备份-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${other ? '-另一个账号' : ''}.json`;
      save(reply.text, name);
      status.textContent = `已导出「${name}」。`;
    }
    async function refresh() {
      const data = await ask({ op: 'list' });
      if (!data?.list) { summary.textContent = data?.error || '暂时读不到备份'; return; }
      const who = (await send('mega-prefs', { op: 'read' }).catch(() => null))?.trainer, me = who ? who.id + ':' + who.since : data.list[0]?.account;
      const stamp = JSON.stringify([data.list.map(item => item.id + item.at), data.held, me, others]);
      if (stamp === seen) return;
      seen = stamp;
      const { used } = data, own = data.list.filter(item => item.account === me), rest = data.list.filter(item => item.account !== me), list = others ? [...own, ...rest] : own;
      summary.textContent = own.length ? `${own.length} 份，最近 ${when(own[0].at)}，共占 ${size(used)}` : rest.length ? '这个账号还没有备份' : '还没有备份';
      const stopped = data.held.find(item => item.account === me) || data.held.at(-1);
      held.hidden = !stopped;
      if (stopped) {
        held.querySelector('span').textContent = (stopped.account === me ? '' : '另一个账号：') + `${when(stopped.at)} 读到的存档不太对：${stopped.why}。已暂停备份，旧的都还在。`;
        byId('backup-accept').onclick = async () => { await ask({ op: 'accept', account: stopped.account }); seen = ''; void refresh(); };
      }
      const more = el('button', 'ghost', others ? '收起另一个账号的' : `另一个账号还有 ${rest.length} 份`);
      more.type = 'button';
      more.onclick = () => { others = !others; void refresh(); };
      box.replaceChildren(...list.map(item => {
        const other = item.account !== me, row = el('div', 'row backup-row'), button = el('button', '', '导出');
        button.type = 'button';
        button.onclick = () => void exportOne(item, button, other);
        row.append(el('b', '', when(item.at)), el('span', 'chip-note', item.kind === 'day' ? '每天' : '15 分钟'),
          el('span', 'quiet', `${other ? '另一个账号，' : ''}精灵 ${item.info.mons}，图鉴 ${item.info.dex}`), el('span', 'quiet', size(item.stored)), button);
        return row;
      }), ...rest.length ? [more] : []);
    }
    void chrome.storage.local.get(KEY).then(values => { on.checked = values[KEY] !== false; }).catch(() => {});
    on.onchange = () => void chrome.storage.local.set({ [KEY]: on.checked }).catch(() => { on.checked = !on.checked; });
    return refresh;
  }

  function setup(send) {
    const keep = setupKeep(send), backup = setupBackup(send);
    window.SpiderSettingsFile.setup(send, { save, copy });
    const list = document.getElementById('log-export-list'), status = document.getElementById('log-export-status');
    const copyButton = document.getElementById('log-export-copy'), allButton = document.getElementById('log-export-all');
    const say = value => { status.textContent = value; };
    let text = '', busy = false;

    // 蛋和精灵的资料里可能带着原训练家、好友的名字，导出前一律去掉
    const NAMES = new Set(['ot', 'nick', 'nickname', 'friendName', 'lentBy', 'lender', 'friend', 'friends', 'pseudo', 'mail', 'email', 'token', 'code']);
    async function run(button, label, get) {
      if (busy) return;
      busy = true; button.disabled = true;
      try {
        const log = await get(), name = fileName(label, log.version, new Date());
        text = JSON.stringify(log, (key, value) => NAMES.has(key) ? undefined : value);
        save(text, name);
        copyButton.hidden = false;
        say((log.gameError ? '游戏页没有回应，只导出了插件设置。请打开游戏页后重试。' : '已导出「' + name + '」，' + (text.length > 1e6 ? (text.length / 1e6).toFixed(1) + ' 兆' : Math.max(1, Math.round(text.length / 1000)) + ' 千字') + '。')
          + '没有看到文件时，请点「复制日志」后粘贴发送。');
      } catch (error) { say('导出失败：' + String(error?.message || error)); }
      finally { busy = false; button.disabled = false; void counts(); }
    }
    allButton.onclick = () => void run(allButton, '全部功能日志', () => collectAll(send, (at, all, name) => say('正在整理 ' + at + ' / ' + all + '：' + name)));

    const badges = new Map();
    list.append(...Features.GROUPS.map(({ name, items }) => {
      const row = el('div', 'log-group');
      row.append(el('b', 'log-group-label', name), ...items.map(item => {
        const button = el('button', 'log-export-button', item.name), badge = el('small');
        button.type = 'button'; button.title = '导出「' + item.name + '」的日志';
        button.onclick = () => { say('正在整理「' + item.name + '」的日志…'); void run(button, item.name + '日志', () => collect(item, send)); };
        button.append(badge); badges.set(item.key, badge);
        return button;
      }));
      return row;
    }));
    // 按钮上写着现在记了几条
    async function counts() {
      const reply = await send('mega-log-export', { module: 'counts' }).catch(() => null);
      if (reply?.counts) for (const [key, badge] of badges) badge.textContent = reply.counts[key] || '';
    }
    copyButton.onclick = async () => say(await copy(text) ? '日志已复制，可以直接粘贴发送。' : '复制失败，请重新导出。');
    return { refresh: () => { void keep(); void backup(); void counts(); } };
  }

  window.SpiderSettingsPanel = { setup };
})();
