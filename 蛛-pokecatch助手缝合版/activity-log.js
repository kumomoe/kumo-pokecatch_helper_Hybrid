// 各模块的运行记录，供「设置 → 导出日志」使用。只存在玩家自己的浏览器里，不会自动上传。
(() => {
  'use strict';

  const STORE = 'spiderActivityLogV1';
  const LIMIT = 300;
  // 请求名开头 → 所属模块；写在前面的优先
  const OWNERS = [
    [/^mega-(task|boss|daily)/, 'daily'], [/^mega-offline/, 'offline'],
    [/^mega-(casino|slot)/, 'casino'], [/^mega-mine-/, 'mine'], [/^mega-pokeblock/, 'pokeblock'],
    [/^mega-(elite|sweep|zone)/, 'elite'], [/^mega-craft/, 'craft'], [/^mega-sell/, 'sell'], [/^mega-loop/, 'loop'],
    [/^mega-home-gem/, 'craft'], [/^mega-home-candy/, 'candy'], [/^mega-home-/, 'home'],
    [/^mega-candy/, 'candy'], [/^mega-ban/, 'ban'], [/^mega-(egg|spiky|road|train)/, 'egg'], [/^mega-coyote/, 'coyote'], [/^mega-/, 'mega'],
  ];
  // 玩家点出来的操作逐条记录；其余是面板定时查询，只在提示变化时记录
  const ACTION = /-(start|stop|apply|feed|edit|cycle|resume|verify|action|open|clear-all|stun-spore|enter|bans|catch|battle|berry|plan|plan-ten|plan-next|recommend|preset|schedule|check|make|rank-up|release|go|save)$/;
  // 导出时附带的存档内容。不含昵称、好友和交换记录
  const SAVE_PARTS = {
    mega: ['mega', 'wildN', 'buffs', 'team', 'link', 'roam'], casino: ['casino', 'money'], pokeblock: ['tastes', 'bloc'],
    elite: ['elite', 'eliteLeague', 'legTries', 'eventTeams', 'tower'], loop: ['wildN', 'rotomForms'], candy: ['candy'],
    egg: ['pension', 'wildN', 'legTries'], road: ['wildN','buffs'], pen: ['pension'], train: ['pension','team'],
    daily: ['candy','bloc','eventTeams'], offline: ['legTries','eventTeams'], trade: ['money'], tradeList: ['money'],
  };
  const ITEM_MODULES = new Set(['candy', 'sell', 'pokeblock', 'egg', 'mega']);

  let log = {}, errors = [], dirty = false;
  const lastText = new Map();

  function short(value, size = 300) {
    let text;
    try { text = typeof value === 'string' ? value : JSON.stringify(value); } catch { text = String(value); }
    return text && text.length > size ? text.slice(0, size) + '…' : text;
  }

  function note(module, text, detail) {
    const list = log[module] ||= [];
    const last = list.at(-1);
    if (last && last.text === text && last.detail === detail) {
      last.times = (last.times || 1) + 1;
      last.until = Date.now();
    } else list.push({ at: Date.now(), text, ...detail === undefined ? {} : { detail } });
    if (list.length > LIMIT) list.splice(0, list.length - LIMIT);
    dirty = true;
  }

  function noteChange(module, source, text) {
    const key = module + '|' + source;
    if (!text || lastText.get(key) === text) return;
    lastText.set(key, text);
    note(module, short(text));
  }

  function finish(module, request, result) {
    const text = result?.error || result?.message || result?.execution?.message || result?.slotExecution?.message ||
      (request.type === 'mega-road-action' ? result?.data?.text : '');
    if (!ACTION.test(request.type)) {
      noteChange(module, request.type, text && (result.error ? '提示：' : '') + text);
      return;
    }
    const { type, ...rest } = request;
    note(module, '操作 ' + type + (text ? ' → ' + short(text) : ''), Object.keys(rest).length ? short(rest) : undefined);
  }

  // 包住统一的请求入口，顺带记录每个模块的操作和结果
  function track(handle) {
    return request => {
      const result = handle(request);
      const module = OWNERS.find(([name]) => name.test(request?.type || ''))?.[1];
      if (!module || request.type === 'mega-log-export') return result;
      if (result?.then) result.then(value => finish(module, request, value), error => finish(module, request, { error: String(error?.message || error) }));
      else finish(module, request, result);
      return result;
    };
  }

  // 面板关着时任务也在跑，所以每秒看一次各任务的提示
  function watch(readMessages) {
    setInterval(() => {
      for (const [module, text] of Object.entries(readMessages())) noteChange(module, 'task', text);
    }, 1000);
  }

  function savePart(module) {
    const save = SpiderSave.read();
    if (!save) return null;
    const { adv, trainer, stats } = save;
    const part = {
      trainer: trainer && { id: trainer.id, since: trainer.since },
      adv: adv && { ...adv, gifts: undefined },
      battles: stats?.battles,
    };
    for (const key of SAVE_PARTS[module] || []) if (save[key] !== undefined) part[key] = save[key];
    if (module === 'craft') part.gems = save.under?.gems;
    if (ITEM_MODULES.has(module)) part.items = save.items;
    return part;
  }

  function exportLog(module, status) {
    const matching = {
      trade: [['tradeList'], ['filter', /自动重挂|自动交换/]],
      tradeList: [['trade', /清单|挂单|出错/], ['filter', /清单/]],
      daily: [['home', /战斗任务|糖果工厂|团闪|方块|团体战/]],
      offline: [['home', /团闪|团体战|助战|离线抓/], ['elite', /离线|助战|offline/]],
      road: [['egg', /road|路闪/], ['home', /战斗任务/]],
      pen: [['egg', /孵蛋|收蛋|egg|练级/]], train: [['egg', /train|练级|孵蛋/]],
    };
    const records = [...log[module] || []];
    for (const [key, test] of matching[module] || []) records.push(...(log[key] || []).filter(x => !test || test.test(x.text)));
    return {
      page: { origin: location.origin, hidden: document.hidden, game: document.querySelector('script[src*="/bundle/app."]')?.src.split('/').pop() || '' },
      status, records: records.sort((a,b) => a.at - b.at).slice(-LIMIT), errors, save: savePart(module),
      ...['road','egg'].includes(module) ? {road:globalThis.PCTAuto?.debugLog?.(), roadTask:globalThis.SpiderTaskHooks?.road?.state?.()} : {},
      ...['pen','train','egg'].includes(module) ? {parents:globalThis.SpiderEggKeeper?.parentsLog?.(), penTask:globalThis.SpiderTaskHooks?.egg?.state?.(), trainTask:globalThis.SpiderTaskHooks?.train?.state?.()} : {},
    };
  }

  function noteError(message, where) {
    if (!String(where || '').includes(chrome.runtime.id)) return;
    errors.push({ at: Date.now(), message: short(message), where: short(where, 600) });
    if (errors.length > 50) errors.shift();
    dirty = true;
  }
  window.addEventListener('error', event => noteError(event.message, event.error?.stack || event.filename));
  window.addEventListener('unhandledrejection', event => noteError(event.reason?.message || event.reason, event.reason?.stack));

  // 刷新页面后仍保留之前的记录
  chrome.storage.local.get(STORE).then(({ [STORE]: saved }) => {
    if (!saved) return;
    for (const [module, list] of Object.entries(saved.log || {})) log[module] = [...list, ...log[module] || []].slice(-LIMIT);
    errors = [...saved.errors || [], ...errors].slice(-50);
  }).catch(() => {}).finally(() => {
    note('mega', '打开游戏页');
    setInterval(store, 60000);
    window.addEventListener('pagehide', store);
  });
  function store() {
    if (!dirty) return;
    dirty = false;
    try { void chrome.storage.local.set({ [STORE]: { log, errors } }).catch(() => {}); } catch {}
  }

  globalThis.SpiderLog = { track, watch, note, exportLog };
})();
