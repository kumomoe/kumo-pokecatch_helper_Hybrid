// 树果保持：选好的树果效果快到时补上，开着就一直保持。剩下的不够时等着，有了再吃。
// 每颗都是 1 小时，最多存 8 小时。填几小时就保持几小时：剩到少一小时时才补，一颗也不白费
(() => {
  'use strict';

  const KEY = 'spiderBerryKeepV1', EARLY = 5 * 60000, HOUR = 3600000, MOST = 8;
  const DEFAULTS = { on: false, keys: [], keep: 5, hours: 1 };
  const hoursOf = value => Math.min(MOST, Math.max(1, Math.floor(Number(value)) || 1));
  // 剩到多少才补：填 1 小时是快到时补一颗，和以前一样
  const lineOf = hours => hours > 1 ? (hours - 1) * HOUR : EARLY;
  let set = { ...DEFAULTS }, busy = false, stopAll = 0, short = 0;
  // 导入的设置可能是别处来的，格式不对的不要
  const tidy = value => ({ ...value, on: value.on === true, keys: Array.isArray(value.keys) ? value.keys.filter(key => typeof key === 'string') : [], keep: Math.min(9999, Math.max(0, Math.floor(Number(value.keep)) || 0)), hours: hoursOf(value.hours) });
  const save = patch => { set = { ...set, ...patch }; return chrome.storage.local.set({ [KEY]: set }).catch(() => {}); };
  const stop = note => { SpiderLog.note('berry', '树果保持停止：' + note); return save({ on: false, note }); };

  async function tick() {
    if (busy || !set.on) return;
    busy = true;
    try {
      const now = await globalThis.SpiderMain('berries');
      if (!now || now.error || !set.on) return;
      if (now.account !== set.account) return void await stop('换了存档');
      // 存档在别的标签页里玩，由那边来吃
      if (!now.owner) return;
      const chosen = now.list.filter(berry => set.keys.includes(berry.key));
      const empty = chosen.filter(berry => berry.have <= set.keep);
      short = empty.filter(berry => berry.left <= 0).length;
      for (const berry of chosen) {
        // 同一类里别的树果还在生效时先等它结束，不顶掉
        if (berry.busy || berry.left > lineOf(set.hours) || empty.includes(berry)) continue;
        // 一次补到填的小时数；每吃一颗前都再看一眼开关和「至少留」
        let { left } = berry, ate = 0, have = berry.have;
        while (ate < MOST && left <= lineOf(set.hours) && set.on && set.keys.includes(berry.key)) {
          const reply = await globalThis.SpiderMain('berry-eat', { key: berry.key, keep: set.keep });
          if (reply?.error || reply?.short) break;
          if (!reply?.ate) { if (ate) break; return void await stop('「' + berry.name + '」没有吃成功'); }
          ate++; ({ left, have } = reply);
        }
        if (ate) SpiderLog.note('berry', '补了 ' + ate + ' 个「' + berry.name + '」，还剩 ' + have + ' 个' + (set.hours > 1 ? '，效果还有 ' + Math.round(left / 360000) / 10 + ' 小时' : ''));
      }
    } finally { busy = false; }
  }
  // 总览的「后台任务」用
  (globalThis.SpiderTaskHooks ||= {}).berry = {
    name: '树果保持', background: true,
    state: () => ({ on: set.on, note: set.on ? '一直保持 ' + set.keys.length + ' 种效果' + (set.hours > 1 ? '，' + (set.hours - 1) + '～' + set.hours + ' 小时' : '') + (short ? '，' + short + ' 种树果不够，有了再吃' : '') : set.note ? '已停止：' + set.note : set.keys.length ? '选好了 ' + set.keys.length + ' 种效果' : '先在下面点选要保持的效果' }),
    async set(on) {
      if (on && !set.keys.length) return '先在下面点选要保持的效果';
      const reply = await globalThis.SpiderBerryKeep.save({ ...set, on });
      return reply?.error || '';
    },
  };
  globalThis.SpiderBerryKeep = {
    async state() { return { ...await globalThis.SpiderMain('berries'), set }; },
    async save({ on, keys, keep, hours = set.hours }) {
      const now = await globalThis.SpiderMain('berries');
      if (now?.error) return now;
      await save({ on, keys, keep, hours: hoursOf(hours), note: '', ...on ? { account: now.account } : {} });
      await tick();
      return this.state();
    },
  };

  void chrome.storage.local.get([KEY, 'spiderStopAllTasksAt']).then(saved => {
    stopAll = Number(saved.spiderStopAllTasksAt) || 0;
    set = tidy({ ...set, ...saved[KEY] });
    void tick();
    setInterval(() => void tick(), 20000);
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    const at = area === 'local' && Number(changes.spiderStopAllTasksAt?.newValue);
    if (at > stopAll) { stopAll = at; if (set.on) void stop('已全部停止'); }
    else if (area === 'local' && changes[KEY]) set = tidy({ ...DEFAULTS, ...changes[KEY].newValue });
  });
})();
