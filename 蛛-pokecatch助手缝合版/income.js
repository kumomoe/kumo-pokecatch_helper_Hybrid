// 每小时收益：每分钟读一次游戏的累计数，和上一次相减。卖道具的钱不算
(() => {
  'use strict';

  const KEY = 'spiderIncomeV1', MINUTE = 60000, PARTS = ['money', 'xp', 'rare', 'candy', 'caught', 'shiny'];
  let data = null, reading = false, xpLeft = 0;
  const dayOf = at => { const date = new Date(at); return date.getFullYear() + '-' + (date.getMonth() + 1) + '-' + date.getDate(); };
  const empty = () => Object.fromEntries(PARTS.map(part => [part, 0]));

  async function sample() {
    if (reading || !data) return;
    reading = true;
    try {
      const now = await globalThis.SpiderMain('income');
      if (!now?.ready || !now.owner) return;
      // 每读一次就从头算，间隔太短没记上的先攒着
      xpLeft += now.xp;
      const at = Date.now(), last = data.last?.account === now.account ? data.last : null, day = dayOf(at);
      if (!last) { data = { recent: [] }; xpLeft = 0; }
      if (data.day !== day) Object.assign(data, { day, today: empty() });
      if (last && at - last.at < 30000) return;
      if (last) {
        const gap = at - last.at, gain = Object.fromEntries(PARTS.map(part => [part, part === 'xp' ? xpLeft : Math.max(0, now[part] - last[part])]));
        // 这一分钟里在商店买过东西，多出来的糖果可能是买的
        if (now.bought !== last.bought) gain.rare = gain.candy = 0;
        for (const part of PARTS) data.today[part] += gain[part];
        // 离开过一阵再回来，那段是离线所得，只算进今天，不算进每小时
        if (gap < 3 * MINUTE) data.recent.push({ at, gap, ...gain });
      }
      xpLeft = 0;
      data.recent = data.recent.filter(item => at - item.at < 60 * MINUTE);
      const { ready, owner, xp, ...totals } = now;
      data.last = { at, ...totals };
      await chrome.storage.local.set({ [KEY]: data });
    } finally { reading = false; }
  }
  globalThis.SpiderIncome = async () => {
    await sample();
    if (!data?.today) return { today: null };
    const minutes = data.recent.reduce((sum, item) => sum + item.gap, 0) / MINUTE;
    const hour = Object.fromEntries(PARTS.map(part => [part, minutes >= 3 ? data.recent.reduce((sum, item) => sum + item[part], 0) / minutes * 60 : null]));
    return { today: data.today, hour, minutes };
  };

  void chrome.storage.local.get(KEY).then(saved => saved[KEY] || {}, () => ({})).then(saved => {
    data = { recent: [], ...saved };
    void sample();
    setInterval(() => void sample(), MINUTE);
  });
})();
