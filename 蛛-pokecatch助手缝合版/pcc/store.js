/* PokeCatch小助手 —— 设置与本地记录。
 * 写在扩展自己的 chrome.storage 里；没有扩展环境（用户脚本）时退回到带前缀的 localStorage。
 */
(function (root) {
  'use strict';
  const PCC = root.PCC = root.PCC || {};

  const DEFAULTS = {
    open: false, tab: '', hidden: false, side: 'right', top: 0.56,
    // 手机上悬浮按钮的上沿（占屏幕高度的比例）；-1 = 默认（贴着底部）
    mTop: -1, onlyOnScreens: false,
    // 面板拖到的位置：电脑上左上角（px），手机上上沿（占屏幕高度的比例）；-1 = 默认摆法
    winWidth59:0,winHeight59:0,opacity59:100,board59:false,boardX59:10,boardY59:70,panelX: -1, panelY: -1, mPanelTop: -1, panelSize: 'auto', panelContent:'big',
    // 隐藏 / 显示全部界面的快捷键：修饰键（ctrl / alt / shift / meta，按这个顺序）+ 按键的 code，用 + 连起来
    hideKey: 'ctrl+shift+KeyU',
    // 面板配色：'auto' 跟着游戏里的时段（夜晚深色，早晨和白天浅色）/ 'light' / 'dark'
    theme: 'auto',
    markEggs: false, markCooldown: true, markTradable: false,
    alertFossil: true, alertRun: true, alertEgg: false, alertFull: false, alertWild: false, sound: true, sysNotify: false,
    geodeTier: 0, geodeCount: 48, geodeType: '', eggRows: 30, simRuns: 20, simFrom: 0, advTheme: '', lootFrom: 0, lootTo: 0,
    underDispatchOpen: false, underTeamOpen: false, underReservedOpen: false,
    underTab: 'runs', underPredTrips: 10, underPredOffset: 0, underPredTheme: '', underPredFrom: 0, underPredTo: 0, underManualCapOn: false, underManualCap: 400, underLend: false, underPredAll: false, underPredTab: 'drops', underPredOnlyHi: false, underPredLowValue: false,
    fastMin59:0,eliteRuns53: 128, eliteForms53: true, battleRuns: 40, battleCapSec: 120, battleWorkers: 0, battleFast: true, battleLevels: 'now', battleMoves: false, battleTime: false, battleRegion: '', legendRegion: '', legendFilter: 'todo',
    dexRegion: '', dexFilter: 'missing', wxChapter: -1, wxHours: 24, farmRegion: '', farmSort: 'total', farmMinutes: 10,
    // 自动让一只宝可梦当伙伴（runs.js › buddyStep）
    buddyAuto: false,
    // 到期自动续用的增益树果（道具键的列表）
    renew: [],
    // 自动流程
    huntRegion: '', hunt: { back: true, hours: 0, shinyBerry: false },
    // 补图鉴 / 异色狩猎里玩家勾的种类（空 = 全部）
    dexPick: [], shinyPick: [], apparPick: [], lootPick: [], lootEggSlot: true, alertZone: true,
    levelQueue: [], level: { carriers: 2, goal: 0, restore: true, hours: 0, place: 'stay', buddy: false, candy: false, berry: false },
    daily: { bloc: true, candy: true, tower: true, raid: false, raidConfirm: false, raidOwned: false, raidHours: 2 },
    // 一键托管（各项的含义见 host-plan.js）
    host: { steps: { daily: true, evo: true, legends: true, elite: false, loot: false, dex: true, shiny: false, level: false, appar: false, wb: false },
      order: ['daily', 'evo', 'legends', 'elite', 'loot', 'dex', 'shiny', 'level', 'appar', 'wb'],
      apparHours: 2, wbHours: 2, wbCapture: true, evoBuyItems: false,
      evoOnly: false, evoItems: true, evoCandy: false, evoNew: true, evoLost: false, evoKeep: 200000, levelAuto: 10, legendScope: 'all', legendHours: 2,
      eliteMin: 0.3, eliteHours: 2, eliteLater: false, eliteHard: false,
      // 传说 / 精英的打抓顺序：玩家编排的目标键（zone:<id> / roam:<id> / ez:<id>:<档> / el:<地区>:<档>），空 = 默认顺序；旧设置里没有就按空的算
      legendOrder: [], eliteOrder: [],
      // 传说 / 精英只打勾了的（基本键 zone:<id> / roam:<id> / ez:<id> / el:<地区>）；空 = 全部
      legendPick: [], elitePick: [], lootHours: 2, dexRegion: 'all', dexHours: 0, shinyHours: 2, levelHours: 0,
      timedFirst: true, filler: 'total', end: 'none', endTime: 7, endHours: 8, bgUnder: true, bgNursery: false, restore: true },
    // 悬浮窗（hud.js）：开没开、收没收起、位置（-1 = 默认）、下面的框看道具还是宝可梦
    hud: { on: false, fold: false, x: -1, y: -1, tab: 'items' },
    underAuto: false,
    // 自动探险从深度优化/精确预测推荐的起点出发（改游戏里这个号位的「出发层」）；关 = 用游戏里选好的
    underStart: true,
    // 自动探险使用 100% 精确推演（基于 s.under.n），在空闲槽位间自动选择最优主题与队伍
    underExactAuto: true,
    // 精确自动探险的目标：'floors' = 精确层数最高优先，'reward' = 精确收益最高优先
    underExactGoal: 'floors',
    auto: { on: false, shiny: false, speed: false, collect: false, kind: 'auto', overflow: false, guard: false, visit: true, spare: 0 },
    // 所有自动操作共用的规则：节奏（拟人 / 固定间隔）、后台是否暂停、最长连续运行几小时（0 = 不限）
    automation: { pace: 'human', fixedMs: 600, pauseHidden: false, maxHours: 0, confirm: true, recover: true },
    // 挂机守护：游戏页崩溃 / 失联超过阈值时自动重载
    watchdog: { on: true },
    // 游戏城观测与独立自动化（不纳入一键托管）
    casino: {
      tab: 'slots', mult: 250, count: 50, filter: 'all', budget: 0,
      slotMode: 'smart', slotMult: 250, slotFast: true, slotMinRatio: 1.5, slotOneRound: false, slotFloor: 1000000, slotGoal: 0, slotMax: 200,
      pachiQty: 0, pachiStopGauge: true, pachiStopItem: '', pachiStopItemQty: 1, pachiFloor: 0, pachiMax: 500,
    },
  };
  const PREFIX = 'pccle:';
  const area = (() => {
    try { return root.chrome && root.chrome.storage && root.chrome.storage.local ? root.chrome.storage.local : null; } catch (e) { return null; }
  })();
  const mem = {};
  const listeners = [];

  function merge(base, over) {
    const out = {};
    for (const k of Object.keys(base)) {
      const bv = base[k];
      const has = over && typeof over === 'object' && Object.prototype.hasOwnProperty.call(over, k);
      const ov = has ? over[k] : undefined;
      if (Array.isArray(bv)) out[k] = Array.isArray(ov) ? ov.slice() : bv.slice();
      else if (bv && typeof bv === 'object') out[k] = merge(bv, has && ov && typeof ov === 'object' && !Array.isArray(ov) ? ov : null);
      else out[k] = has ? ov : bv;
    }
    return out;
  }

  let selfWrites = 0, saveTimer = 0, saveDirty = false;
  function writeNow(key, value) {
    try {
      if (area) {
        if (key === 'settings') selfWrites++;
        area.set({ [key]: value }, () => {
          if (key === 'settings' && selfWrites > 0) selfWrites--;
          void (root.chrome.runtime && root.chrome.runtime.lastError);
        });
      } else root.localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch (e) { /* 存不下就只留在内存里 */ }
  }
  function flushSettings() {
    if (saveTimer) { root.clearTimeout(saveTimer); saveTimer = 0; }
    if (!saveDirty) return;
    saveDirty = false;
    writeNow('settings', store.settings);
  }
  const store = PCC.store = {
    settings: merge(DEFAULTS, null),
    extension: !!area,
    get(key, fallback) { return key in mem ? mem[key] : fallback; },
    set(key, value) {
      mem[key] = value;
      if (key === 'settings') {
        if (saveTimer) { root.clearTimeout(saveTimer); saveTimer = 0; }
        saveDirty = false;
      }
      writeNow(key, value);
    },
    remove(key) {
      delete mem[key];
      try {
        if (area) area.remove(key, () => { void (root.chrome.runtime && root.chrome.runtime.lastError); });
        else root.localStorage.removeItem(PREFIX + key);
      } catch (e) { /* ignore */ }
    },
    flush: flushSettings,
    save() {
      mem.settings = store.settings;
      saveDirty = true;
      if (!saveTimer) saveTimer = root.setTimeout(flushSettings, 200);
      listeners.forEach((fn) => { try { fn(store.settings); } catch (e) { /* ignore */ } });
    },
    /* 改一项设置；路径形如 'auto.on' */
    put(path, value) {
      const parts = path.split('.');
      let o = store.settings;
      for (let i = 0; i < parts.length - 1; i++) {
        if (!o[parts[i]] || typeof o[parts[i]] !== 'object') o[parts[i]] = {};
        o = o[parts[i]];
      }
      o[parts[parts.length - 1]] = value;
      store.save();
    },
    /* 一次改多项设置，合并为单次写入与通知 */
    putMany(map) {
      for (const path of Object.keys(map || {})) {
        const parts = path.split('.');
        let o = store.settings;
        for (let i = 0; i < parts.length - 1; i++) {
          if (!o[parts[i]] || typeof o[parts[i]] !== 'object') o[parts[i]] = {};
          o = o[parts[i]];
        }
        o[parts[parts.length - 1]] = map[path];
      }
      store.save();
    },
    onChange(fn) { listeners.push(fn); return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); }; },
    ready: null,
  };

  if (area && root.chrome && root.chrome.storage && root.chrome.storage.onChanged) {
    try {
      root.chrome.storage.onChanged.addListener((changes, ns) => {
        if (ns !== 'local') return;
        let settingsChanged = false;
        for (const k of Object.keys(changes)) {
          if ('newValue' in changes[k]) mem[k] = changes[k].newValue;
          else delete mem[k];
          if (k === 'settings') settingsChanged = true;
        }
        if (settingsChanged) {
          // 忽略本标签页自己刚刚写入的回声，避免重复深合并与二次触发监听器
          if (selfWrites > 0) return;
          store.settings = merge(DEFAULTS, mem.settings);
          listeners.forEach((fn) => { try { fn(store.settings); } catch (e) { /* ignore */ } });
        }
      });
    } catch (e) { /* ignore */ }
  }

  if (root.addEventListener) {
    root.addEventListener('pagehide', flushSettings);
    root.addEventListener('beforeunload', flushSettings);
  }
  store.ready = new Promise((resolve) => {
    const done = (all) => {
      Object.assign(mem, all || {});
      store.settings = merge(DEFAULTS, mem.settings);
      // 找最强队伍的时间上限只剩 1–5 分钟和不限：旧版的 90 秒 / 10 分钟 / 30 分钟按分钟进位，最多 5 分钟
      const cap = +store.settings.battleCapSec;
      if (cap > 0 && (cap % 60 || cap > 300)) store.settings.battleCapSec = Math.min(300, Math.ceil(cap / 60) * 60);
      resolve(store);
    };
    if (area) {
      try { area.get(null, (all) => done(root.chrome.runtime && root.chrome.runtime.lastError ? {} : all)); } catch (e) { done({}); }
      return;
    }
    const all = {};
    try {
      for (let i = 0; i < root.localStorage.length; i++) {
        const k = root.localStorage.key(i);
        if (k && k.indexOf(PREFIX) === 0) { try { all[k.slice(PREFIX.length)] = JSON.parse(root.localStorage.getItem(k)); } catch (e) { /* 跳过坏数据 */ } }
      }
    } catch (e) { /* 存储被禁用 */ }
    done(all);
  });
})(typeof globalThis !== 'undefined' ? globalThis : this);
