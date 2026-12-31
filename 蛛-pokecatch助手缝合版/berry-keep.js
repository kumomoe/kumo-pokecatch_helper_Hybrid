// 树果保持：选好的树果效果快到时补一个，开着就一直保持。剩下的不够时等着，有了再吃
(() => {
  'use strict';

  const KEY = 'spiderBerryKeepV1', EARLY = 5 * 60000;
  const DEFAULTS = { on: false, keys: [], keep: 5 };
  let set = { ...DEFAULTS }, busy = false, stopAll = 0, short = 0;
  // 导入的设置可能是别处来的，格式不对的不要
  const tidy = value => ({ ...value, on: value.on === true, keys: Array.isArray(value.keys) ? value.keys.filter(key => typeof key === 'string') : [], keep: Math.min(9999, Math.max(0, Math.floor(Number(value.keep)) || 0)) });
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
        if (berry.busy || berry.left > EARLY || empty.includes(berry)) continue;
        const reply = await globalThis.SpiderMain('berry-eat', { key: berry.key, keep: set.keep });
        if (reply?.error) return;
        if (!reply?.ate) return void await stop('「' + berry.name + '」没有吃成功');
        SpiderLog.note('berry', '补了一个「' + berry.name + '」，还剩 ' + reply.have + ' 个');
      }
    } finally { busy = false; }
  }
  // 总览的「后台任务」用
  (globalThis.SpiderTaskHooks ||= {}).berry = {
    name: '树果保持', background: true,
    state: () => ({ on: set.on, note: set.on ? '一直保持 ' + set.keys.length + ' 种效果' + (short ? '，' + short + ' 种树果不够，有了再吃' : '') : set.note ? '已停止：' + set.note : set.keys.length ? '选好了 ' + set.keys.length + ' 种效果' : '先在下面点选要保持的效果' }),
    async set(on) {
      if (on && !set.keys.length) return '先在下面点选要保持的效果';
      const reply = await globalThis.SpiderBerryKeep.save({ ...set, on });
      return reply?.error || '';
    },
  };
  globalThis.SpiderBerryKeep = {
    async state() { return { ...await globalThis.SpiderMain('berries'), set }; },
    async save({ on, keys, keep }) {
      const now = await globalThis.SpiderMain('berries');
      if (now?.error) return now;
      await save({ on, keys, keep, note: '', ...on ? { account: now.account } : {} });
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
