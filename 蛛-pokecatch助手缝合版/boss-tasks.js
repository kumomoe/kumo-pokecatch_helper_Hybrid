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
  const TIERS = ['', '精英 I', '精英 II', '精英 III', '精英 IV', '精英 V', '抓异色'];
  const keyOf = (kind, s) => kind + '|' + (s.reg || s.id || '') + '|' + (s.tier ?? '');
  // 传说超级团体战一周有几只，各歇各的：一只打不过不耽误打别的
  const slotOf = (kind, s) => kind === 'titan' ? 'titan:' + (s?.id || 0) : kind;
  const tired = () => [...rest].flatMap(([slot, item]) => slot.startsWith('titan:') && item.until > Date.now() ? [[Number(slot.slice(6)), item.tier]] : []);
  const resting = (kind, s) => { const item = rest.get(slotOf(kind, s)); return item && item.key === keyOf(kind, s) && item.until > Date.now() ? item.text : ''; };
  const giveUp = (kind, s, text) => { rest.set(slotOf(kind, s), { key: keyOf(kind, s), tier: s.tier || 0, until: Date.now() + 2 * HOUR, text }); globalThis.SpiderLog?.note(kind === 'raid' ? 'raid' : 'boss', text); };

  const read = () => reading ||= main('boss-state', { tired: tired() }).then(data => { if (data && !data.error) { now = data; readAt = Date.now(); } }, () => {}).finally(() => { reading = null; });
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
    rest.delete(slotOf(kind, state(kind)));
    const reply = await main('boss-go', { kind, tired: tired(), ...options });
    await read();
    if (!reply?.ok) return { error: reply?.error || '游戏没有回应' };
    return {};
  }
  // 在打的时候盯着连输。连着输就离开，免得一直白打
  const ARCEUS = 493, sweepOwns = (kind,s) => ['titan','arceus'].includes(kind) && !!globalThis.SpiderSweepOwnsZone?.(kind === 'arceus' ? ARCEUS : s?.id);
  async function guard() {
    if (!globalThis.SpiderSave?.read()?.adv) return;
    await read();
    await gems();
    // 自己的那两只被派去挖矿了，从剩下的里面补上最合适的
    if (state('raid')?.running && state('raid').short && ours.has('raid')) await main('boss-refill', {});
    for (const kind of ['raid', 'arceus', 'titan']) {
      const s = state(kind);
      if (sweepOwns(kind,s) || !s?.running || s.lost < LOSE || !ours.has(kind)) continue;
      ours.delete(kind);
      giveUp(kind, s, (kind === 'titan' ? s.name : '') + '连输 ' + s.lost + ' 场，先停下。换支更强的队伍再试');
      await leave(kind);
    }
  }
  // 限时首领那一块要看的
  globalThis.SpiderBosses = { get now() { return now; }, refresh: read, main };
  // 阿尔宙斯精英档的宝石：战斗任务里打开了阿尔宙斯，就按玩家选的属性领
  const gems = async () => { if (now?.arceus?.picks?.length && now.arceus.gem && globalThis.SpiderTasks?.on && globalThis.SpiderTasks.uses('arceus')) { const reply = await main('boss-gems', {}); if (reply?.got?.length) globalThis.SpiderLog?.note('boss', '阿尔宙斯：领了 ' + reply.got.length + ' 颗至尊宝石'); } };
  // 只管自己开打的；玩家自己进去打的不插手
  // 哪几场是自己开的。存在标签页里：刷新后接着打的也照样盯着连输
  const OURS = 'spiderBossOurs', kept = (() => { try { return JSON.parse(sessionStorage.getItem(OURS)) || []; } catch { return []; } })();
  const ours = new class extends Set {
    keep() { try { sessionStorage.setItem(OURS, JSON.stringify([...this])); } catch {} }
    add(kind) { super.add(kind); this.keep?.(); return this; }
    delete(kind) { const had = super.delete(kind); this.keep(); return had; }
  }(kept);
  // 配队要十几秒。真要进去前再问一次：玩家这时可能已经停了、点灭了
  const halted = (kind, own) => !own && !!globalThis.SpiderTasks?.wants && !globalThis.SpiderTasks.wants(kind === 'raid' ? 'daily' : kind);
  const enter = (kind, options) => { if (halted(kind, options?.own)) { globalThis.SpiderLog?.note(kind === 'raid' ? 'raid' : 'boss', '配队时停了，不进去打'); return Promise.resolve({ stopped: true }); } return go(kind, options).then(reply => { if (!reply.error) ours.add(kind); return reply; }); };

  /* ---------- 每日团闪：归在一键日常里 ---------- */
  let preparing = '';
  // 一轮垫球借一波，打到目标的前一球为止。好好垫完的不计；半路退出来又进去的，连着能借 3 次，以后每半小时多 1 次，只拦一会儿一进出
  const LENDS = 'spiderRaidLends', TIMES = 3, MORE = 1800000;
  const lends = s => { let old = null; try { old = JSON.parse(localStorage.getItem(LENDS)); } catch {} const key = s.reg + '|' + s.id + '|' + (s.end || 0), now = Date.now(); return old?.key === key && old.at <= now ? { key, left: Math.min(TIMES, old.left + (now - old.at) / MORE), at: now } : { key, left: TIMES, at: now }; };
  const lendWait = s => Math.max(0, 1 - lends(s).left) * MORE, lendUse = (s, n = 1) => { const now = lends(s); try { localStorage.setItem(LENDS, JSON.stringify({ ...now, left: Math.min(TIMES, now.left - n) })); } catch {} };
  // 一键扫荡也会打团闪：是它开的，一键日常就先不管，免得两边抢
  const BY = 'spiderRaidBySweep';
  // 扫荡一直在来问状态；两分钟没来问，就当它不管了
  const bySweep = on => { try { if (on === undefined) return Date.now() - Number(sessionStorage.getItem(BY)) < 120000; if (on) sessionStorage.setItem(BY, String(Date.now())); else sessionStorage.removeItem(BY); } catch {} return !!on; };
  globalThis.SpiderDailyRaid = {
    refresh: read,
    bySweep,
    state(who = 'daily') {
      const s = state('raid');
      if (!s) return { pending:true, note: '正在读取' };
      if (who === 'daily' && bySweep()) return { done: !!s.done, note: s.running || preparing ? '一键扫荡正在打' : s.done ? s.why : '等一键扫荡去打' };
      if (preparing) return { ready: true, note: preparing };
      // 选来垫球了，或者正在垫球：当它不用打
      const held = !s.running && !s.done && globalThis.SpiderPad?.holds('raid');
      if (held && s.reg) return { done: true, kept: true, locked: true, foe: s.id, name: s.name, note: held };
      // 留着垫球：日常当它不用打
      if (who === 'daily' && s.reg && !s.running && !s.done && globalThis.SpiderPad?.keepsRaid(s)) return { done: true, kept: true, foe: s.id, name: s.name, note: s.name + '留着垫球，离换下一只还有 ' + span(s.end - s.now) };
      const stop = !s.running && resting('raid', s), ball = s.name + ' 第 ' + ((s.tried || 0) + 1) + ' 球，最多再 ' + s.pity + ' 球必中';
      return { pending:!!s.wait, running: !!s.running, ready: !s.running && !s.why && !s.done && !stop, done: !!s.done, reg: s.reg, foe: s.id, name: s.name, note: s.running ? ball : stop || (s.done || s.why ? s.why : s.tried ? ball : s.name + '，约 1% 一球' + (s.next ? '。重抽会换成 ' + s.next : '')) };
    },
    // 开打前先配队：自己最强的，加上借好友的。玩家今天自己在窗口里定过的就照用
    // own：拿来垫球的，已经有这只异色也打
    async start({ borrow = 'hearts', own = false } = {}) {
      const s = state(own ? 'raidPad' : 'raid');
      // 借来的四只离开这一场就没了，所以每次进场都重新借。一会儿一进出的先不借，免得把好友的次数用光
      const wait = borrow !== 'none' && s?.reg && !s.running ? lendWait(s) : 0, tell = text => { globalThis.SpiderLog?.note('raid', text); if (own) globalThis.SpiderPad?.remind(text); };
      if (wait) { borrow = 'none'; tell('刚才进出' + s.name + '太勤，这次先用训练家补位，免得把好友的次数借光。' + Math.ceil(wait / 60000) + ' 分钟后再进会接着借'); }
      let lentNow = 0;
      if (s?.reg && !s.running && (!s.byHand || borrow === 'none')) {
        preparing = '正在给每日团闪配队';
        try {
          const got = await globalThis.SpiderFriendRaid.auto({ reg: s.reg, borrow });
          if (got.ok && borrow !== 'none') { const lent = lentNow = got.hearts + got.friends; if (lent) { lendUse(s); if (own && !got.fill) globalThis.SpiderPad?.remind('借到 ' + lent + ' 只好友，这一轮垫完之前一直用它们。中途退出这一场，借来的就没了'); } if (got.fill) tell((lent ? '好友的精灵只借到 ' + lent + ' 只，其余由训练家补位，会慢一些' : '没有好友的精灵可借了，由训练家补位，会慢很多') + (got.note ? '。' + got.note : '')); }
          globalThis.SpiderLog?.note('raid', '每日团闪配队：' + (got.ok ? (borrow === 'none' ? '不借好友，' : '') + (got.hearts ? '绿心好友 ' + got.hearts + ' 只，' : '') + '好友 ' + got.friends + ' 只' + (got.fill ? '，训练家补 ' + got.fill + ' 只' : '') + (got.rate == null ? '' : '，模拟胜率 ' + Math.round(got.rate * 100) + '%') : '没借到好友的：' + got.error));
        } catch (error) { globalThis.SpiderLog?.note('raid', '每日团闪配队没成功：' + error.message); }
        finally { preparing = ''; }
      }
      const reply = await enter('raid', { borrow: borrow !== 'none', own });
      // 没进去成：这一波没用上，不算
      if ((reply.stopped || reply.error) && lentNow) lendUse(s, -1);
      return reply;
    },
    // 垫球算打一球要多久：先照真的去借、配好队，再拿那支去打。正在打的就用场上那几只
    async pace({ reg, foe, lend, ms }) {
      const save = globalThis.SpiderSave?.read(), event = save?.adv?.event, target = { raid: reg, foe };
      let friends = 0, note = '';
      if (event?.raid && !event.fete) { target.own = (save.eventTeams?.['raid:' + event.reg] || []).filter(uid => save.mons.some(mon => mon.uid === uid)); target.allies = save.raids?.allies || []; friends = target.allies.filter(mon => String(mon?.uid).startsWith('rl-f-')).length; }
      else {
        const got = await globalThis.SpiderFriendRaid.pick({ reg, borrow: lend ? 'hearts' : 'none' });
        if (got.error) return { error: got.error, lent: !!lend };
        target.own = got.team.own.map(mon => mon.uid); target.allies = got.team.allies; friends = got.count.hearts + got.count.friends; note = got.count.note;
      }
      return { ...await globalThis.SpiderTrueRate.handle({ options: { target, ms, pace: true } }), friends, lent: !!lend, note };
    },
    leave: () => { ours.delete('raid'); return leave('raid'); },
    // 一键扫荡用：先占住，一键日常就不会来抢；打完或不打了再放开
    async handle({ op, solo }) {
      // 垫球时不问状态，靠这一句一直占着，不然过两分钟就被当成一键日常在打
      if (op === 'keep') { bySweep(true); return {}; }
      // 这一轮垫完了：刚才借的那一波不算进「进出太勤」里
      if (op === 'round') { await read(); const s = state('raidPad'); if (s?.reg && !s.running) lendUse(s, -1); return {}; }
      if (op === 'start') {
        bySweep(true);
        // 「垫球」页和一键扫荡各有各的开关；总览里那个只管一键日常
        const { lend, sweepLend } = globalThis.SpiderPad?.prefs || {};
        const reply = await this.start({ borrow: (solo ? lend : sweepLend) === false ? 'none' : 'hearts', own: true });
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
      const more = { foe: s.foe, detail: s };
      // 是垫球、扫荡在打它，不是这一项自己在做：报成「正在做」会把那边打断
      if (s.running && sweepOwns('arceus', s)) return { ...more, reserved: true, note: '一键扫荡、垫球正在打它' + end };
      if (s.running) return { ...more, running: true, note: (s.tier ? TIERS[s.tier] || '' : '第 ' + ((s.tries || 0) + 1) + ' 球') + end };
      if (hitting && s.quick !== undefined) return { ...more, note: hitting };
      const held = s.phase === 'capture' && !s.done && s.at !== 3 && globalThis.SpiderPad?.holds('arceus', { zone: 493, tier: s.tier });
      if (held) return { ...more, locked: true, note: held };
      if (stop) return { note: stop };
      if (s.why) return { note: s.why };
      if (s.at === 3 || s.phase === 'shield') return { ...more, quick: s.quick, ready: false, done: !!s.done, note: (s.two ? '第二面护盾还剩 ' : '护盾还剩 ') + Math.ceil(s.pct * 100) + '%，今天' + (s.left ? '还能打 ' + s.left + ' 次' : '打完了') };
      if (s.phase === 'capture') return { ...more, ready: !s.done, done: !!s.done, note: s.done ? '这一期都打完了' : s.tier ? '该打' + TIERS[s.tier] + end : '可以抓了' + end };
      return { done: !!s.done, note: s.phase === 'soon' ? '还没有公布开始时间' : opens(s.next) };
    },
    // 打护盾不占用战斗，战斗任务不用等别的停下就能做
    async quick() {
      if (hitting) return;
      try {
        for (let i = 0; i < 6 && !halted('arceus'); i++) {
          hitting = '正在打护盾' + (i ? '，第 ' + (i + 1) + ' 次' : '');
          const reply = await main('boss-hit', {});
          if (reply?.error) { if (i === 0 || !/没有能出手/.test(reply.error)) giveUp('arceus', state('arceus') || {}, '打护盾没成功：' + reply.error); break; }
          globalThis.SpiderLog?.note('boss', '阿尔宙斯' + (reply.two ? '第二面' : '') + '护盾：打了 ' + reply.dmg);
          if (!reply.left) break;
          // 等这一次的动画时间过去再打下一次；护盾提前破了就不等了
          for (const until = Date.now() + Math.max(5000, reply.wait || 0); Date.now() < until && state('arceus')?.quick !== undefined && !halted('arceus');) await sleep(1000);
        }
      } finally { hitting = ''; await read(); }
    },
    // 精英档和异色用游戏「一键优化」的打法挑人，抓普通的先模拟
    async start() { const s = state('arceus'); if (s && !s.running && !s.tier) await simulate({ mode: 'world_boss' }); return enter('arceus'); },
    pause: () => { ours.delete('arceus'); if (!sweepOwns('arceus',state('arceus'))) return leave('arceus'); },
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
    globalThis.SpiderLog?.note(['candy', 'bloc'].includes(target.mode) ? 'daily' : 'boss', '给' + (LABELS[target.mode] || target.mode) + '配队' + (reply.applied ? '，换上了算好的' + (reply.count ? ' ' + reply.count + ' 只' : '') : reply.kept ? '，现在的已经够好' : '没成功：' + (reply.error || '没有回应')));
    return reply;
  }
  const LABELS = { mega_raid: '传说超级团体战', world_boss: '阿尔宙斯', candy: '糖果工厂', bloc: '方块首领' };
  globalThis.SpiderSimTeam = mode => simulate({ mode });
  hooks.titan = {
    name: '传说超级团体战',
    state() {
      const s = state('titan');
      if (!s) return { pending:true, note: '正在读取' };
      if (sweepOwns('titan',s)) return { foe:s.foe, tier:s.tier, reserved:!!(s.running || !s.why && !s.done && !s.closed), note:globalThis.SpiderPad?.holds('titan', { zone: s.id, tier: s.tier }) || '一键扫荡正在处理该首领' };
      const stop = !s.running && resting('titan', s), tier = s.name + ' · ' + (STEPS[s.tier] || '');
      const { foe } = s;
      if (s.running) return { foe, tier: s.tier, running: true, note: tier + ' · 第 ' + s.tries + ' 场' };
      const held = s.id && !s.closed && !s.done && globalThis.SpiderPad?.holds('titan', { zone: s.id, tier: s.tier });
      if (held) return { foe, locked: true, note: held };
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
        if (win === 0) { giveUp('titan', s, s.name + '模拟一场都赢不了，先练级或升阶'); await read(); return { error: '模拟一场都赢不了，先练级或升阶' }; }
      }
      return enter('titan');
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
