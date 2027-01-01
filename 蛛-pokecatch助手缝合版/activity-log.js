// 各功能的运行记录，供「设置 → 导出日志」使用。只存在玩家自己的浏览器里，不会自动上传。分成哪些功能见 log-map.js
(() => {
  'use strict';

  const STORE = 'spiderActivityLogV1', FORMAT = 2, LIMIT = 300, Features = globalThis.SpiderLogMap;
  // 玩家点出来的操作逐条记录；其余是面板定时查询，只在提示变化时记录
  const ACTION = /-(start|stop|apply|apply-ten|apply-preset|feed|edit|cycle|resume|verify|action|open|clear-all|stun-spore|enter|bans|catch|battle|berry|plan|plan-ten|plan-next|recommend|preset|schedule|check|make|rank-up|release|go|save|picks|team|wish-now|reset)$/;
  const DOES = new Set(['set', 'order', 'gem', 'start', 'leave', 'free', 'arrive', 'solo-on', 'solo-off', 'eat', 'write', 'daily', 'back', 'fast', 'end', 'prep']);

  let log = {}, errors = [], dirty = false;
  const lastText = new Map();
  const two = n => String(n).padStart(2, '0');
  const stamp = at => { const d = new Date(at); return two(d.getMonth() + 1) + '-' + two(d.getDate()) + ' ' + two(d.getHours()) + ':' + two(d.getMinutes()) + ':' + two(d.getSeconds()); };

  function short(value, size = 300) {
    let text;
    try { text = typeof value === 'string' ? value : JSON.stringify(value); } catch { text = String(value); }
    return text && text.length > size ? text.slice(0, size) + '…' : text;
  }
  function put(module, row) {
    const list = log[module] ||= [], last = list.at(-1);
    if (last && last.text === row.text && last.detail === row.detail) { last.times = (last.times || 1) + 1; last.until = row.at; }
    else list.push(row);
    if (list.length > LIMIT) list.splice(0, list.length - LIMIT);
    dirty = true;
  }
  const note = (module, text, detail) => put(Features.at(module) ? module : Features.oldOwner(module, String(text)), { at: Date.now(), text: short(text, 600), ...detail === undefined ? {} : { detail: short(detail, 1200) } });

  // 倒数每次都变，只在话变了的时候记
  function noteChange(module, source, text) {
    const key = module + '|' + source, shape = String(text || '').replace(/[\d.,]+/g, '#');
    if (!text || lastText.get(key) === shape) return;
    lastText.set(key, shape);
    note(module, text);
  }

  const acts = request => DOES.has(request.op) || !request.op && ACTION.test(request.type);
  function finish(module, request, result) {
    const text = result?.error || result?.message || result?.execution?.message || result?.slotExecution?.message ||
      (request.type === 'mega-road-action' ? result?.data?.text : '');
    if (!acts(request)) return noteChange(module, request.type + (request.op || ''), text && (result.error ? '提示：' : '') + text);
    const { type, byQueue, ...rest } = request;
    note(module, '操作 ' + type.replace(/^mega-/, '') + (request.op ? ' ' + request.op : '') + (byQueue ? '（战斗任务叫的）' : '') + (text ? ' → ' + short(text) : ''), Object.keys(rest).length ? short(rest, 500) : undefined);
  }

  // 包住统一的请求入口，顺带记录每个功能的操作和结果
  function track(handle) {
    return request => {
      const type = request?.type || '';
      if (/^mega-log-/.test(type)) return handle(request);
      const module = Features.ownerOf(request, !!globalThis.SpiderSweepRunning?.()), result = handle(request);
      if (!module) return result;
      if (result?.then) result.then(value => finish(module, request, value), error => finish(module, request, { error: String(error?.message || error) }));
      else finish(module, request, result);
      return result;
    };
  }

  // 面板关着时任务也在跑，所以每秒看一次各任务的提示；排着队的那些五秒看一次
  const HOOKS = { daily: 'daily', titan: 'boss', arceus: 'boss', road: 'road', sweep: 'sweep', quest: 'quest', rotom: 'rotom', loop: 'loop', fast: 'fast', mine: 'mineAuto', egg: 'pen', train: 'penTrain', team: 'team', trade: 'trade', tradeList: 'tradeList', berry: 'berry' };
  const hookOf = key => { try { const hook = globalThis.SpiderTaskHooks?.[key]; return hook?.state ? { name: hook.name, ...hook.state() } : null; } catch (error) { return { error: String(error?.message || error) }; } };
  const wasOn = {};
  function watch(readMessages) {
    let turns = 0;
    setInterval(() => {
      for (const [module, text] of Object.entries(readMessages())) noteChange(module, 'task', text);
      if (++turns % 5) return;
      for (const [key, module] of Object.entries(HOOKS)) {
        const now = hookOf(key), on = !!(now?.running || now?.on);
        if (!now) continue;
        if (wasOn[key] !== undefined && wasOn[key] !== on) note(module, (now.name || Features.at(module).name) + (on ? '开始了' : '停了') + (now.note ? '：' + now.note : ''));
        wasOn[key] = on;
        if (on && now.note) noteChange(module, 'hook', now.note);
      }
    }, 1000);
  }

  // 设置改了什么，记在它所属的功能里
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.spiderStopAllTasksAt?.newValue) note('tasks', '按了「全部停止」');
    for (const [key, { oldValue, newValue }] of Object.entries(changes)) {
      const module = Features.settingOwner(key), text = module && Features.changed(oldValue, newValue);
      if (text) note(module, '设置变了 ' + key, short(text, 500));
    }
  });

  /* ---------- 导出 ---------- */
  // 太长的名单只留前面，太深的不展开，免得文件大得发不出去
  function fit(value, rows = 80, depth = 0) {
    if (typeof value === 'string') return value.length > 3000 ? value.slice(0, 3000) + '…（共 ' + value.length + ' 字）' : value;
    if (value === null || typeof value !== 'object') return typeof value === 'function' ? undefined : value;
    if (depth > 9) return '（更深的没有展开）';
    if (Array.isArray(value)) { const list = value.slice(0, rows).map(item => fit(item, rows, depth + 1)); if (value.length > rows) list.push('（还有 ' + (value.length - rows) + ' 项）'); return list; }
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fit(item, rows, depth + 1)]));
  }
  const limit = (job, ms = 9000) => Promise.race([Promise.resolve().then(job), new Promise(resolve => setTimeout(resolve, ms, { error: '等了 ' + ms / 1000 + ' 秒没有回应' }))]).catch(error => ({ error: String(error?.message || error) }));
  const pickOf = (item, reply) => {
    if (!reply || typeof reply !== 'object' || reply.error) return reply;
    if (item.pick) return Array.isArray(item.pick) ? Object.fromEntries(item.pick.filter(key => key in reply).map(key => [key, reply[key]])) : reply[item.pick];
    return item.drop ? Object.fromEntries(Object.entries(reply).filter(([key]) => !item.drop.includes(key))) : reply;
  };

  function savePart(keys, save = SpiderSave.read()) {
    if (!save) return null;
    const part = {};
    for (const key of keys) { const [top, sub] = key.split('.'), value = sub ? save[top]?.[sub] : save[top]; if (value !== undefined) part[key] = value; }
    return part;
  }
  function records(key) {
    return (log[key] || []).map(({ at, until, ...row }) => ({ time: stamp(at), ...row, ...until ? { until: stamp(until) } : {}, at }));
  }
  // 一个功能：记录、那一页当时的内容、任务状态、存档里相关的部分
  async function one(key, { ask, farm }, withSave) {
    const item = Features.at(key);
    if (!item) return { error: '没有这个功能' };
    const now = {};
    for (const request of item.ask || []) now[request.type.replace(/^mega-/, '') + (request.op ? ' ' + request.op : '')] = fit(pickOf(item, await limit(() => ask(request))));
    for (const op of item.main || []) now[op] = fit(pickOf(item, await limit(() => globalThis.SpiderMain(op, {}))));
    if (item.farm) { const all = farm(); for (const part of item.farm) now[part] = fit(all[part], 200); }
    for (const hook of item.hooks || []) now['任务 ' + hook] = fit(hookOf(hook));
    for (const name of item.local || []) { const text = localStorage.getItem(name); if (text) { let value = text; try { value = JSON.parse(text); } catch { /* 就是文字 */ } now[name] = fit(value); } }
    if (item.road) now.debug = await limit(() => globalThis.PCTAuto?.debugLog?.());
    if (item.parents) now.parents = await limit(() => globalThis.SpiderEggKeeper?.parentsLog?.());
    if (item.marks) now.marks = [...document.querySelectorAll('[id^="spider"],[id^="mega-"],[class*="spider-"]')].slice(0, 400).reduce((all, el) => { const name = el.id ? '#' + el.id : '.' + String(el.className?.baseVal ?? el.className).split(/\s+/).find(x => x.startsWith('spider-')); all[name] = (all[name] || 0) + 1; return all; }, {});
    if (item.backup) now.list = fit(await limit(() => chrome.runtime.sendMessage({ type: 'spider-backup', op: 'list' })));
    return { records: records(key), now, ...withSave && item.save ? { save: savePart(item.save) } : {} };
  }
  // 每份日志都带的：页面、存档概况、哪些任务在跑、报过什么错
  function common(all) {
    const save = SpiderSave.read(), { adv, trainer, stats } = save || {};
    const keys = [...new Set(Features.ITEMS.flatMap(item => item.save || []))];
    return {
      page: {
        origin: location.origin, hidden: document.hidden, online: navigator.onLine, game: document.querySelector('script[src*="/bundle/app."]')?.src.split('/').pop() || '', screen: document.querySelector('.screen.active')?.id || '',
        size: innerWidth + '×' + innerHeight + ' @' + devicePixelRatio, zoom: globalThis.visualViewport?.scale || 1, openedAt: stamp(performance.timeOrigin), language: document.documentElement.lang,
      },
      running: Object.fromEntries(Object.keys(globalThis.SpiderTaskHooks || {}).map(key => [key, hookOf(key)]).filter(([, now]) => now).map(([key, now]) => [now.name || key, (now.running ? '正在打' : now.on ? '开着' : now.ready ? '能做，没在跑' : now.done ? '做完了' : '没在跑') + (now.note ? '：' + now.note : '') + (now.error ? '：' + now.error : '')])),
      trainer: trainer && { id: trainer.id, since: trainer.since },
      adv: adv && { ...adv, gifts: undefined, nodes: adv.nodes?.length > 40 ? adv.nodes.slice(0, 40) : adv.nodes },
      battles: stats?.battles, errors: errors.map(row => ({ time: stamp(row.at), ...row })),
      ...all ? { save: savePart(keys, save) } : {},
    };
  }
  async function exportLog(key, tools, all) {
    try { return key === 'common' ? common(all) : key === 'counts' ? { counts: Object.fromEntries(Object.entries(log).map(([name, list]) => [name, list.length])) } : await one(key, tools, !all); }
    catch (error) { return { error: String(error?.message || error) }; }
  }

  function noteError(message, where, from = '') {
    if (!String(where || '').includes(chrome.runtime.id)) return;
    const row = { at: Date.now(), message: short(message), where: short(where, 600), ...from && { from } }, last = errors.at(-1);
    if (last && last.message === row.message && last.where === row.where) { last.times = (last.times || 1) + 1; last.until = stamp(row.at); } else errors.push(row);
    if (errors.length > 50) errors.shift();
    dirty = true;
  }
  window.addEventListener('error', event => noteError(event.message, event.error?.stack || event.filename));
  window.addEventListener('unhandledrejection', event => noteError(event.reason?.message || event.reason, event.reason?.stack));

  // 刷新页面后仍保留之前的记录；以前只分大类的（没有格式号），按内容归到现在的功能里。新的存时就分好了，不再动
  chrome.storage.local.get(STORE).then(({ [STORE]: saved }) => {
    if (!saved) return;
    const old = {};
    for (const [module, list] of Object.entries(saved.log || {})) for (const row of Array.isArray(list) ? list : []) if (row?.text) (old[saved.v === FORMAT && Features.at(module) ? module : Features.oldOwner(module, row.text)] ||= []).push(row);
    for (const [module, list] of Object.entries(old)) log[module] = [...list.sort((x, y) => x.at - y.at), ...log[module] || []].slice(-LIMIT);
    errors = [...saved.errors || [], ...errors].slice(-50);
  }).catch(() => {}).finally(() => {
    note('keep', '打开游戏页，插件 v' + (chrome.runtime.getManifest().version_name || chrome.runtime.getManifest().version));
    setInterval(store, 60000);
    window.addEventListener('pagehide', store);
  });
  function store() {
    if (!dirty) return;
    dirty = false;
    try { void chrome.storage.local.set({ [STORE]: { v: FORMAT, log, errors } }).catch(() => {}); } catch {}
  }

  globalThis.SpiderLog = { track, watch, note, noteError, exportLog };
})();
