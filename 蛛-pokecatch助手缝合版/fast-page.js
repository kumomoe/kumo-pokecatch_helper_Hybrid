// 「不看战斗打得快」：关掉战斗动画，先在战斗页停一会儿让游戏记住快的速度，再切到进度页接着打。
// 想看哪一页都能点；回到战斗页又停手几秒，就替玩家切回进度页（只有战斗页会慢，别的页一样快，不去动）
(() => {
  'use strict';
  // 一步的平均用时（毫秒）：降到 GOOD 以下就算记住了；被看慢到 BAD 以上再来一次
  const KEY = 'spiderFastPage', GOOD = 760, BAD = 950, WARM_MOST = 150000, REST = 600000;
  let set = { on: false, secs: 5 }, note = '', warming = 0, restUntil = 0, busy = false, applied = null;
  const clean = saved => ({ on: saved?.on === true, secs: Math.min(300, Math.max(2, Math.round(Number(saved?.secs)) || 5)) });
  const log = text => globalThis.SpiderLog?.note('home', '不看战斗打得快：' + text);
  const main = (op, options) => globalThis.SpiderMain(op, options);
  async function warm(go) { warming = go ? Date.now() : 0; await main('fast-warm', { go }); }
  async function tick() {
    if (busy) return;
    busy = true;
    try {
      if (applied !== set.on) {
        const reply = await main('fast-set', { on: set.on });
        if (reply?.error || !reply) { note = reply?.error || '等待游戏载入'; return; }
        applied = set.on;
        warming = restUntil = 0;
      }
      if (!set.on || document.querySelector('.ti-go,.title-fx')) return;
      const now = await main('fast-state'), page = globalThis.SpiderPage;
      if (!now?.ready || now.hidden) return;
      const free = !page.busy() && !page.away && !page.locked, idle = free && page.idle() >= set.secs * 1000;
      if (warming) {
        const spent = Date.now() - warming;
        note = '正在让游戏记住快的速度，画面会来回切一两分钟，动一下就先停';
        // 玩家动了、别的任务要用页面、有选择要处理：先让开
        if (!free || now.pending) return void await warm(false);
        if (now.step > GOOD && spent < WARM_MOST) return;
        await warm(false);
        restUntil = now.step > GOOD ? Date.now() + REST : 0;
        log('用了 ' + Math.round(spent / 1000) + ' 秒，一步约 ' + now.step + ' 毫秒');
        page.show('map');
        return;
      }
      const speed = now.perMinute ? '每分钟约 ' + now.perMinute + ' 步' : '', slow = now.slow ? '。把战斗速度调到最快效果更好' : '';
      if (now.pending) { note = '战斗页有选择要处理'; return; }
      // 只有战斗页和进度页才动；玩家停在别的页面看东西时不打扰
      if (now.page === 'adventure' || now.page === 'map') {
        if (idle && now.step > (restUntil ? Infinity : BAD) || idle && restUntil && Date.now() > restUntil && now.step > BAD) { restUntil = 0; await warm(true); return; }
        if (now.page === 'adventure') { note = '停手 ' + set.secs + ' 秒就回进度页'; if (idle) page.show('map'); return; }
      }
      note = (now.step <= BAD ? '正在快速打，' : '') + speed + slow || '正在数速度';
    } catch {} finally { busy = false; }
  }
  const save = next => { set = clean({ ...set, ...next }); if (!set.on) note = ''; return chrome.storage.local.set({ [KEY]: set }).catch(() => {}); };
  (globalThis.SpiderTaskHooks ||= {}).fast = {
    name: '不看战斗打得快', background: true,
    state: () => ({ on: set.on, secs: set.secs, note: set.on ? note || '正在启动…' : '关掉战斗动画、停在进度页，约快五成' }),
    async set(on) { log(on ? '打开' : '关闭'); await save({ on }); await tick(); return ''; },
    secs: value => save({ secs: value }),
  };
  chrome.storage.local.get(KEY).then(saved => { set = clean(saved[KEY]); if (!set.on) applied = false; setInterval(() => void tick(), 1000); }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[KEY]) set = clean(changes[KEY].newValue);
    if (changes.spiderStopAllTasksAt?.newValue && set.on) void save({ on: false });
  });
})();
