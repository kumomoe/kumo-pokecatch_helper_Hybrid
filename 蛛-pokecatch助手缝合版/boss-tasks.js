// 每日团闪、阿尔宙斯、传说超级团体战：把游戏侧的状态变成战斗任务能用的样子，并看着连输、开打和离开
(() => {
  'use strict';
  const hooks = globalThis.SpiderTaskHooks ||= {}, HOUR = 3600000, LOSE = 5;
  const main = (op, options) => globalThis.SpiderMain(op, options);
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const STEPS = { 1: '精英 I', 2: '精英 II', 3: '精英 III', 4: '精英 IV', 5: '精英 V', 6: '抓异色', 7: '抓普通的' };
  // rest：连输或出错以后先放着，过一阵再试；换了队伍目标（下一档、下一天）就重新来
  const rest = new Map();
  let now = null, readAt = 0, reading = null, hitting = '';

  const when = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const span = ms => { const minutes = Math.max(1, Math.round(ms / 60000)), hours = Math.floor(minutes / 60); return hours ? hours + ' 小时' : minutes + ' 分钟'; };
  const opens = at => at ? when.format(at) + ' 开放' : '还没有公布时间';
  const keyOf = (kind, s) => kind + '|' + (s.reg || s.id || '') + '|' + (s.tier ?? '');
  const resting = (kind, s) => { const item = rest.get(kind); return item && item.key === keyOf(kind, s) && item.until > Date.now() ? item.text : ''; };
  const giveUp = (kind, s, text) => { rest.set(kind, { key: keyOf(kind, s), until: Date.now() + 2 * HOUR, text }); globalThis.SpiderLog?.note('home', '战斗任务：' + text); };

  const read = () => reading ||= main('boss-state').then(data => { if (data && !data.error) { now = data; readAt = Date.now(); } }, () => {}).finally(() => { reading = null; });
  const state = kind => now && Date.now() - readAt < 60000 ? now[kind] : null;

  async function leave(kind, force) {
    let fights = null;
    for (let i = 0; i < 1800; i++) {
      const reply = await main('boss-leave', { kind, fights, now: force });
      if (reply?.left) break;
      fights ??= reply?.fights ?? null;
      await sleep(700);
    }
    await read();
  }
  async function go(kind, options) {
    rest.delete(kind);
    const reply = await main('boss-go', { kind, ...options });
    await read();
    if (!reply?.ok) return { error: reply?.error || '游戏没有回应' };
    return {};
  }
  // 在打的时候盯着连输。连着输就离开，免得一直白打
  const sweepOwns = (kind,s) => kind === 'titan' && !!globalThis.SpiderSweepOwnsZone?.(s?.id);
  async function guard() {
    if (!globalThis.SpiderSave?.read()?.adv) return;
    await read();
    // 自己的那两只被派去挖矿了，从剩下的里面补上最合适的
    if (state('raid')?.running && state('raid').short && ours.has('raid')) await main('boss-refill', {});
    for (const kind of ['raid', 'arceus', 'titan']) {
      const s = state(kind);
      if (sweepOwns(kind,s) || !s?.running || s.lost < LOSE || !ours.has(kind)) continue;
      ours.delete(kind);
      giveUp(kind, s, '连输 ' + s.lost + ' 场，先停下。换支更强的队伍再试');
      await leave(kind);
    }
    for (const kind of ['titan', 'raid']) if (ours.has(kind)) await goAway(kind);
  }
  // 只管自己开打的；玩家自己进去打的不插手
  const ours = new Set();
  const enter = (kind, options) => go(kind, options).then(reply => { if (!reply.error) ours.add(kind); return reply; });

  /* ---------- 每日团闪：归在一键日常里 ---------- */
  let preparing = '';
  // 一键扫荡也会打团闪：是它开的，一键日常就先不管，免得两边抢
  const BY = 'spiderRaidBySweep';
  // 扫荡一直在来问状态；两分钟没来问，又不是在离线抓，就当它不管了
  const bySweep = on => { try { if (on === undefined) return Date.now() - Number(sessionStorage.getItem(BY)) < 120000 || !!sessionStorage.getItem(BY) && !!globalThis.SpiderOffline?.busy(); if (on) sessionStorage.setItem(BY, String(Date.now())); else sessionStorage.removeItem(BY); } catch {} return !!on; };
  globalThis.SpiderDailyRaid = {
    refresh: read,
    bySweep,
    state(who = 'daily') {
      const s = state('raid');
      if (!s) return { pending:true, note: '正在读取' };
      if (who === 'daily' && bySweep()) return { done: !!s.done, note: s.running || preparing ? '一键扫荡正在打' : s.done ? s.why : '等一键扫荡去打' };
      if (preparing) return { ready: true, note: preparing };
      const stop = !s.running && resting('raid', s), ball = s.name + ' 第 ' + ((s.tried || 0) + 1) + ' 球，最多再 ' + s.pity + ' 球必中';
      return { pending:!!s.wait, running: !!s.running, ready: !s.running && !s.why && !s.done && !stop, done: !!s.done, reg: s.reg, foe: s.id, name: s.name, note: s.running ? ball + (AWAYS.raid.on && failed('raid', s) ? '（离线没抓到，改在线）' : '') : stop || (s.done || s.why ? s.why : s.tried ? ball : s.name + '，约 1% 一球' + (s.next ? '。重抽会换成 ' + s.next : '')) };
    },
    // 开打前先配队：自己最强的，加上借好友的。玩家今天自己在窗口里定过的就照用
    async start({ borrow = 'hearts' } = {}) {
      const s = state('raid');
      if (s?.reg && !s.running && (!s.byHand || borrow === 'none')) {
        preparing = '正在给每日团闪配队';
        try {
          const got = await globalThis.SpiderFriendRaid.auto({ reg: s.reg, borrow });
          globalThis.SpiderLog?.note('home', '每日团闪配队：' + (got.ok ? (borrow === 'none' ? '不借好友，' : '') + (got.hearts ? '绿心好友 ' + got.hearts + ' 只，' : '') + '好友 ' + got.friends + ' 只' + (got.fill ? '，训练家补 ' + got.fill + ' 只' : '') + (got.rate == null ? '' : '，模拟胜率 ' + Math.round(got.rate * 100) + '%') : '没借到好友的：' + got.error));
        } catch (error) { globalThis.SpiderLog?.note('home', '每日团闪配队没成功：' + error.message); }
        finally { preparing = ''; }
      }
      const reply = await enter('raid', { borrow: borrow !== 'none' });
      if (!reply.error) await goAway('raid');
      return reply;
    },
    leave: () => { ours.delete('raid'); return leave('raid'); },
    // 一键扫荡用：先占住，一键日常就不会来抢；打完或不打了再放开
    async handle({ op }) {
      if (op === 'start') {
        bySweep(true);
        const reply = await this.start({ borrow: globalThis.SpiderTasks?.borrow });
        if (reply.error) bySweep(false);
        return { ...reply, ...this.state('sweep') };
      }
      if (op === 'leave') { await this.leave(); bySweep(false); return {}; }
      if (op === 'free') { bySweep(false); return {}; }
      await read();
      if (bySweep()) bySweep(true);
      return this.state('sweep');
    },
  };

  /* ---------- 世界首领阿尔宙斯 ---------- */
  hooks.arceus = {
    name: '阿尔宙斯',
    state() {
      const s = state('arceus');
      if (!s) return { note: '正在读取' };
      const stop = !s.running && resting('arceus', s), end = s.end ? '，还剩 ' + span(s.end - now.now) : '';
      if (s.running) return { running: true, note: '第 ' + ((s.tries || 0) + 1) + ' 球' + end };
      if (hitting && s.phase === 'shield') return { note: hitting };
      if (stop) return { note: stop };
      if (s.why) return { note: s.why };
      if (s.phase === 'shield') return { quick: s.quick, ready: false, done: !!s.done, note: '护盾还剩 ' + Math.ceil(s.pct * 100) + '%，今天' + (s.left ? '还能打 ' + s.left + ' 次' : '打完了') };
      if (s.phase === 'capture') return { ready: !s.done, done: !!s.done, note: s.got ? '这一期抓到了' : '可以抓了' + end };
      return { done: !!s.done, note: s.phase === 'soon' ? '还没有公布开始时间' : opens(s.next) };
    },
    // 打护盾不占用战斗，战斗任务不用等别的停下就能做
    async quick() {
      if (hitting) return;
      try {
        for (let i = 0; i < 6; i++) {
          hitting = '正在打护盾' + (i ? '，第 ' + (i + 1) + ' 次' : '');
          const reply = await main('boss-hit', {});
          if (reply?.error) { if (i === 0 || !/没有能出手/.test(reply.error)) giveUp('arceus', state('arceus') || {}, '打护盾没成功：' + reply.error); break; }
          globalThis.SpiderLog?.note('home', '阿尔宙斯护盾：打了 ' + reply.dmg);
          if (!reply.left) break;
          // 等这一次的动画时间过去再打下一次；护盾提前破了就不等了
          for (const until = Date.now() + Math.max(5000, reply.wait || 0); Date.now() < until && state('arceus')?.phase === 'shield';) await sleep(1000);
        }
      } finally { hitting = ''; await read(); }
    },
    async start() { if (!state('arceus')?.running) await simulate({ mode: 'world_boss' }); return enter('arceus'); },
    pause: () => { ours.delete('arceus'); return leave('arceus'); },
  };

  /* ---------- 传说超级团体战 ---------- */
  // 请面板模拟一支最合适的队伍放进去；面板没打开过就在后台悄悄打开。实在算不了就用现在的队伍，空着由游戏的「一键优化」算法选
  let prep = null, prepSeq = 0;
  globalThis.SpiderBossPrep = {
    take: () => prep && !prep.taken ? (prep.taken = true, prep.job) : null,
    done(id, reply) { if (prep?.job.id === id) prep.resolve(reply); },
  };
  // 方块首领和糖果工厂会同时来要队伍：排好队，一个算完再算下一个
  let line = Promise.resolve();
  const simulate = target => { const mine = line.then(() => simulateOne(target)); line = mine.catch(() => {}); return mine; };
  async function simulateOne(target) {
    if (!globalThis.SpiderPanelAlive?.()) {
      globalThis.SpiderPanelWake?.();
      for (let i = 0; i < 24 && !globalThis.SpiderPanelAlive?.(); i++) await sleep(500);
      if (!globalThis.SpiderPanelAlive?.()) return { error: '模拟页没有打开' };
    }
    const reply = await new Promise(resolve => {
      const timer = setTimeout(() => resolve({ error: '模拟太久没有结果' }), 120000);
      const mine = prep = { job: { id: ++prepSeq, target }, resolve: got => { clearTimeout(timer); resolve(got || {}); } };
      setTimeout(() => { if (prep === mine && !mine.taken) mine.resolve({ error: '模拟页正忙' }); }, 30000);
    });
    prep = null;
    globalThis.SpiderLog?.note('home', '战斗任务：给' + (LABELS[target.mode] || target.mode) + '配队' + (reply.applied ? '，换上了算好的' + (reply.count ? ' ' + reply.count + ' 只' : '') : reply.kept ? '，现在的已经够好' : '没成功：' + (reply.error || '没有回应')));
    return reply;
  }
  const LABELS = { mega_raid: '传说超级团体战', world_boss: '阿尔宙斯', candy: '糖果工厂', bloc: '方块首领' };
  globalThis.SpiderSimTeam = mode => simulate({ mode });
  // 超级团战两次捕捉共用开关，失败记录按阶段分开，避免普通捕捉失败后压住异色。
  const AWAYS = { titan: { on:false, at:0, name:'传说超级团体战' }, raid: { on:false, at:0, name:'每日团闪' } };
  const LAST = { titanNormal:'spiderOfflineLast:titanNormal', titan:'spiderOfflineLast:titan', raid:'spiderOfflineLast:raid' };
  const outcomes = { titanNormal:{}, titan:{}, raid:{} };
  let awayBusy = false;
  globalThis.MegaStoneRules.titanAway.watch(({on,at}) => {
    Object.assign(AWAYS.titan,{on,at});
  });
  chrome.storage.local.get(['spiderRaidAway', ...Object.values(LAST)]).then(saved => {
    Object.assign(AWAYS.raid, saved.spiderRaidAway);
    for (const [owner,key] of Object.entries(LAST)) {
      const last = outcomes[owner].last = saved[key] || null;
      if (last && Date.now() - last.at < 180000) ours.add(owner === 'titanNormal' ? 'titan' : owner);
    }
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.spiderRaidAway) Object.assign(AWAYS.raid, { on:false, at:0, ...changes.spiderRaidAway.newValue });
    for (const [owner,key] of Object.entries(LAST)) {
      if (changes[key]) outcomes[owner].last = changes[key].newValue || null;
    }
  });
  const failed = (owner, s) => {
    const {last} = outcomes[owner], {at} = AWAYS[owner === 'titanNormal' ? 'titan' : owner];
    return !!last && !last.caught && !last.again && (owner === 'raid' ? last.raid === s.reg && last.foe === s.id : last.zoneId === Number(s.id)) && last.at > at && Date.now() - last.at < 6 * HOUR;
  };
  async function goAway(kind) {
    const s = state(kind), offline = globalThis.SpiderOffline, normal = kind === 'titan' && s?.tier === 7;
    const owner = normal ? 'titanNormal' : kind, away = AWAYS[kind], result = outcomes[owner];
    if (sweepOwns(kind,s) || kind === 'raid' && bySweep() || kind === 'titan' && !normal && s?.tier !== 6) return;
    if (away.on && !awayBusy && s?.running && result.last?.again && !offline?.busy() &&
        Date.now() - result.last.at < 180000 && (kind === 'raid' ? result.last.raid === s.reg : result.last.zoneId === Number(s.id)) && result.replanned !== result.last.at) {
      result.replanned = result.last.at;
      awayBusy = true;
      try {
        // 只消费一次撤回记录，防止新队伍离线刷新后又因同一条记录被退出。
        await chrome.storage.local.remove(LAST[owner]);
        if (!away.on || sweepOwns(kind,state(kind)) || kind === 'raid' && bySweep() || !ours.has(kind)) return;
        globalThis.SpiderLog?.note('offline','原助战已离开，打完当前场再重新配队');
        await leave(kind);
      } finally { awayBusy = false; }
      return;
    }
    if (!away.on || awayBusy || !s?.running || failed(owner, s) || !offline || offline.busy()) return;
    awayBusy = true;
    try {
      const reply = await offline.handle({ type: 'mega-offline-start', options: { ...kind === 'raid' ? { raid: s.reg, foe: s.id } : { zoneId: s.id, foe: s.foe }, shiny: !normal, name: s.name, owner } });
      if (reply?.leaving) globalThis.SpiderLog?.note('home', away.name + '：改用离线抓，页面会自己刷新');
      else { result.last = { caught: false, zoneId: Number(s.id), raid: s.reg || '', foe: s.id, at: Date.now() }; globalThis.SpiderLog?.note('home', away.name + '：离线抓没有开始，在线接着打：' + (reply?.error || '没有回应')); }
    } finally { awayBusy = false; }
  }
  hooks.titan = {
    name: '传说超级团体战',
    state() {
      const s = state('titan');
      if (!s) return { pending:true, note: '正在读取' };
      if (sweepOwns('titan',s)) return { foe:s.foe, tier:s.tier, reserved:!!(s.running || !s.why && !s.done && !s.closed), note:'一键扫荡正在处理该首领' };
      const stop = !s.running && resting('titan', s), tier = s.name + ' · ' + (STEPS[s.tier] || '');
      const { foe } = s;
      if (s.running) return { foe, tier: s.tier, running: true, note: tier + ' · 第 ' + s.tries + ' 场' + (AWAYS.titan.on && [6,7].includes(s.tier) && failed(s.tier===7?'titanNormal':'titan', s) ? '（离线没抓到，改在线）' : '') };
      if (stop) return { foe, note: stop };
      if (s.closed) return { note: opens(s.next) + (s.name ? '，下一只是' + s.name : '') };
      if (s.done) return { foe, done: true, note: s.name + '这周全打完了' };
      return s.why ? { foe, pending:!!s.wait, note: s.why } : { foe, tier: s.tier, ready: true, note: tier + (s.end ? '，还剩 ' + span(s.end - now.now) : '') };
    },
    async start() {
      const s = state('titan');
      if (sweepOwns('titan',s)) return {error:'一键扫荡正在处理该首领'};
      if (prep) return { error: '正在算队伍' };
      if (s?.id && !s.running) {
        const { win } = await simulate({ mode: 'mega_raid', zoneId: s.id, foe: s.foe, tier: s.tier === 7 ? 0 : s.tier });
        if (win === 0) { giveUp('titan', s, '模拟一场都赢不了，先练级或升阶'); return { error: '模拟一场都赢不了，先练级或升阶' }; }
      }
      const reply = await enter('titan');
      if (!reply.error) await goAway('titan');
      return reply;
    },
    pause: () => { ours.delete('titan'); if (!sweepOwns('titan',state('titan'))) return leave('titan'); },
  };

  // 刷新后接着打的，也算自己开的，照样盯着连输
  chrome.storage.local.get('spiderTaskQueueV1').then(saved => {
    const doing = saved.spiderTaskQueueV1?.on && saved.spiderTaskQueueV1.doing;
    if (doing === 'daily') ours.add('raid'); else if (doing === 'arceus' || doing === 'titan') ours.add(doing);
  }).catch(() => {});
  setInterval(() => void guard().catch(() => {}), 4000);
})();
