// 垫球：记着玩家的选择，把游戏里读到的配上取舍；玩家自己要去打选来垫球的那只时，先弹窗问一声
(() => {
  'use strict';
  if (globalThis.SpiderPad) return;
  const KEY = 'spiderPadV1', PACE = 'spiderPadPaceV1', LOCK = 'spiderPadLock', Plan = globalThis.SpiderPadPlan, HOUR = 3600000;
  const main = (op, options) => globalThis.SpiderMain(op, options);
  let prefs = Plan.clean(), asking = false, pace = null, going = false;
  const use = value => {
    prefs = Plan.clean(value);
    // 限时首领是游戏侧在挑，留一份它读得到的
    try { if (prefs.pick) localStorage.setItem(LOCK, prefs.pick.key); else localStorage.removeItem(LOCK); } catch { /* 存不下就只在开打前拦 */ }
  };
  const ready = chrome.storage.local.get([KEY, PACE]).then(saved => {
    use(saved[KEY]); pace = saved[PACE] || null;
    // 垫球默认都借：不借的话打一球慢很多。1.1.2 以前按总览的「不借」关上的，打开一次，以后按玩家自己改的记
    if (!prefs.lendSet) void save({ lend: true, sweepLend: true, lendSet: true }); if (prefs.there) void park(); }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => { if (area !== 'local') return; if (changes[KEY]) use(changes[KEY].newValue); if (changes[PACE]) pace = changes[PACE].newValue || null; });
  const save = patch => { use({ ...prefs, ...patch }); return chrome.storage.local.set({ [KEY]: prefs }); };

  /* ---------- 「垫球」页：选一类、选一号、选一只去垫 ---------- */
  const WHY = '它留着一直垫球，抓到就没了，所以锁住。到「战斗 → 垫球」点一下它，或者在「一键扫荡」关掉「锁住最快的来垫」，就解锁';
  const STEP = 1120;
  // 算出来的是步数。真打过的拿来换算一步多少秒，没有就按游戏自己的 1.12 秒
  function stepMs(targets, rows) {
    const seen = targets.filter(one => one.ms > 0 && rows[one.key]?.cost > 0).map(one => one.ms / rows[one.key].cost).filter(ms => ms > 80 && ms < 8000).sort((x, y) => x - y);
    return seen.length ? seen[seen.length >> 1] : STEP;
  }
  // 两页都要的：能打的每一只、多久抛一球、果子最多能乘多少
  // who：「垫球」页还是一键扫荡，两处借不借好友各有开关
  async function look(who) {
    await ready;
    const data = await main('pad-solo', { pick: prefs.pick?.key || '' });
    if (!data || data.error) return { error: data?.error || '请打开并刷新游戏页。' };
    const { targets, fruits, boost } = data, rows = pace?.account === data.account ? pace.rows || {} : {}, unit = stepMs(targets, rows);
    kinds = new Map(targets.map(one => [one.key, one.type]));
    // 团闪：按借好友算的和按不借算的差很多，和现在的开关对不上就当没算过
    const lend = prefs[who], fits = (one, row) => row?.foe === one.foe && (one.type !== 'raid' || row.lent === lend);
    const all = targets.map(one => { const row = fits(one, rows[one.key]) ? rows[one.key] : null; return { ...one, secs: row?.cost ? Math.round(row.cost * unit) : 0, cost: row?.cost || 0, lost: row?.lost || 0, team: row?.team || null, bad: row?.bad || '', known: !!row, ...row?.lent !== undefined ? { lent: row.lent, friends: row.friends || 0 } : {} }; })
      .sort((x, y) => Number(y.cost > 0) - Number(x.cost > 0) || x.cost - y.cost);
    // 开着自动吃果：手上有的果子都算能吃到；关着就只看现在正吃着的
    const fruit = prefs.eat ? Math.max(boost, ...fruits.map(one => one.mult)) : boost;
    // 锁着的那只打一球多久：现在没开放的，用上次算的
    const mine = prefs.pick && rows[prefs.pick.key], held = mine?.cost ? Math.round(mine.cost * unit) : 0;
    return { ...data, held, all, pads: all.filter(one => one.pad !== false), fruit, at: Object.keys(rows).length ? pace.at : 0, base: { prefs, n: data.n, account: data.account, here: data.here, left: data.guard?.left ? { key: data.guard.key, until: data.guard.until } : null, capture: data.capture, room: data.room, stop: data.stop } };
  }
  // 「优先用团闪垫」：和一键日常的「团闪留着垫球」是同一个开关。今天的团闪没抓到、打得过，就先用它垫；锁着的神兽不动
  const raidLead = (pads, skip = []) => Plan.raidFirst(prefs) && pads.find(one => one.type === 'raid' && !skip.includes(one.key) && !one.bad && !(one.lost > .5)) || null;
  // 「优先用阿尔宙斯垫」：到了能抓它的那一两天才有，打得过就用
  const godLead = (pads, skip = []) => prefs.arceus && pads.find(one => one.type === 'arceus' && one.key !== prefs.pick?.key && !skip.includes(one.key) && !one.bad && !(one.lost > .5)) || null;
  /* 优先用来垫的几只，快的在前。团闪不管快慢都先用；阿尔宙斯比锁着的慢就不用。
   * fresh：还没算过打一球要多久的那只，算完才知道用不用得上 */
  function leadsOf(pads, pad, skip) {
    const raid = raidLead(pads, skip), god = godLead(pads, skip), fits = god?.known && !(pad?.secs > 0 && pad.secs <= god.secs);
    return { list: [raid?.known && raid, fits && god].filter(Boolean).sort((x, y) => x.secs - y.secs), fresh: [raid, god].find(one => one && !one.known)?.key || '' };
  }
  // 会抓到阿尔宙斯的那一球：战斗任务里开着它、或者错过就赶不上下一次了，就让它抓到；不然换别的代垫，接着用它
  const freeGod = data => one => one.type === 'arceus' && prefs.arceus && one.key !== prefs.pick?.key && (globalThis.SpiderTasks?.on && globalThis.SpiderTasks.uses('arceus') || Plan.lastChance(one, data)) ? { ...one, take: true } : one;
  // 没打算抓团闪、也没锁它：对它抛满 150 球保底那一下照抛，白得一只，再接着用下一个地区的垫。已经有的那只更不用让
  const freeRaid = one => one.type === 'raid' && (one.own || one.key !== prefs.pick?.key) ? { ...one, sure: 0 } : one;
  // 自动放在最上面的：优先用的团闪、阿尔宙斯，还没算过时间的也算。开关开着却没有的，写明为什么
  function autoOf(data, leads, fresh) {
    const auto = [...leads.map(one => one.key), fresh].filter(Boolean), has = type => data.pads.find(one => one.type === type), says = [];
    const why = (type, one) => one.bad || (one.lost > .5 ? '打不过' : '打一球比锁着的慢，先不用');
    if (Plan.raidFirst(prefs) && !auto.some(key => key.startsWith('raid:'))) { const one = has('raid'); says.push('团闪：' + (one ? one.name + why('raid', one) : data.why?.raid || '现在没有') + (!one && prefs.raid === null && /抓到/.test(data.why?.raid || '') ? '。一键日常会先打它，想留着垫球，就在总览打开「团闪留着垫球」' : '')); }
    if (prefs.arceus && !auto.some(key => key.startsWith('zone:493:'))) { const one = has('arceus'); says.push('阿尔宙斯：' + (one ? why('arceus', one) : data.why?.arceus || '现在没有')); }
    // 没人可借了也要说一声
    const raid = has('raid');
    if (raid?.lent && raid.known && auto.includes(raid.key) && raid.friends < 4) says.unshift(raid.friends ? '团闪：好友的精灵只借得到 ' + raid.friends + ' 只，其余由训练家补位' : '团闪：没有好友的精灵可借了，只能用训练家补位，会慢很多');
    return { auto, says };
  }
  async function solo({ skip = [] } = {}) {
    const data = await look('lend');
    if (data.error) return { prefs, error: data.error };
    if (!data.stop) await swapLock(data);
    const { lows, kinds: odds, targets, n, fruit } = data, pads = data.pads.map(one => one.own || !prefs.goals.includes('raid') ? freeRaid(one) : one).map(freeGod(data)), base = { ...data.base, prefs };
    // 抛得多了机会会涨：按现在能抓的里面最高的算。锁着来垫的那只不抓，不算进去
    const goal = targets.filter(one => one.key !== prefs.pick?.key);
    for (const one of goal) odds[one.type].p = Math.max(odds[one.type].p, Plan.chance({ ...one, sure: 0 }, 1));
    for (const kind of Object.values(odds)) kind.fruit = kind.boost ? fruit : 1;
    const pad = pads.find(one => one.key === prefs.pick?.key) || null, { list: leads, fresh } = leadsOf(pads, pad, skip);
    // 大师球留给团闪、又拿团闪来垫：垫到保底那一球它必中
    const raid = prefs.goals.includes('raid') && (leads[0]?.type === 'raid' || fresh.startsWith('raid:')) && goal.find(one => one.type === 'raid' && !one.own);
    const list = Plan.addSure(Plan.whoHits(Plan.table(lows, odds), goal), n, raid);
    // 选的那只真的抓到了、换天了，才不再锁着；只是没到开放的时段，锁留着
    const gone = !pad && prefs.pick && data.gone && !data.stop ? prefs.pick : null;
    const k = Plan.goalK(list, n, prefs), way = Plan.route({ n, lows, pad, leads, subs: pads.filter(one => one.cost > 0 && !one.bad && !(one.lost > .5) && !skip.includes(one.key)), k }), fit = Plan.fitOf(list, k, prefs.goals, prefs.eat), row = list.find(one => one.k === k), low = row?.low || 0;
    fit.who = Object.fromEntries(Object.entries(row?.who || {}).filter(([type]) => fit.types.includes(type))); fit.text = Plan.textOf(fit.types, fit.who) + (row?.sure && fit.types.includes('raid') ? '（到保底了）' : '');
    // 每一类到时候至少要乘多少才中
    fit.eats = Object.fromEntries(fit.fruit.map(type => [type, low / odds[type].p + 1e-6]));
    if (going && (n >= k || !k)) going = false;
    return { ...base, k, fit, rows: Plan.shown(list, prefs, k).slice(0, 90), pads, pad, gone, ...autoOf(data, leads, fresh), away: !pad && !gone ? awayPick() : null, leads, leadNew: fresh, way, at: data.at };
  }
  /* ---------- 「一键扫荡 → 垫球抓」：勾选的怎么排最快 ---------- */
  // 锁着、但现在不开放的那只：也要列出来，才点得到解锁
  const zoneOf = key => key.startsWith('zone:') ? Number(key.split(':')[1]) : 0, isShiny = key => key.startsWith('raid:') || key.endsWith(':6');
  const awayPick = () => prefs.pick && { ...prefs.pick, type: kinds.get(prefs.pick.key) || (prefs.pick.key.startsWith('raid:') ? 'raid' : prefs.pick.key.endsWith(':6') ? 'chroma' : 'legend'), shiny: isShiny(prefs.pick.key), pad: true, secs: 0, cost: 0, lost: 0, bad: '现在没开放', known: true };
  const free = (data, skip) => data.pads.filter(one => !skip.includes(one.key) && !(fight.kind === 'hit' && fight.key === one.key));
  // 「自动换成更快的」：正在垫的时候不换，垫完再说
  async function swapLock(data, skip = []) {
    if (!prefs.swap || !prefs.pick || data.gone || going) return;
    const old = prefs.pick, one = Plan.faster(free(data, skip).filter(row => row.key !== old.key), data.held);
    if (one) { await save({ pick: { key: one.key, foe: one.foe, name: one.name } }); globalThis.SpiderLog?.note?.('pad', one.name + '更快，改锁它，放开' + old.name); }
  }
  // 「锁住最快的来垫」：每只都算过时间以后，锁住最快的那只。已经锁着一只的，不管是不是最快都不换
  async function keepFastest(data, skip) {
    if (data.gone && prefs.pick) await save({ pick: null });
    await swapLock(data, skip);
    if (!prefs.keep || prefs.pick || prefs.method !== 'pad') return;
    const pads = free(data, skip);
    if (pads.some(one => !one.known && ['legend', 'chroma'].includes(one.type))) return;
    const one = Plan.keeper(pads);
    if (one) { await save({ pick: { key: one.key, foe: one.foe, name: one.name } }); globalThis.SpiderLog?.note?.('pad', '锁住了最快的' + one.name); }
  }
  // 扫荡现在在对谁抛、抛到第几球为止。锁着的那只只有这时候能拿来垫
  let fight = { key: '', until: 0, kind: '' };
  const lending = key => fight.kind === 'pad' && !!prefs.pick && fight.key === prefs.pick.key && (key === fight.key || key === 'raid:' && fight.key.startsWith(key)) && bossN() < fight.until;
  let memo = { key: '', value: null };
  async function plan({ wanted = [], skip = [], fruitOff = false }) {
    const data = await look('sweepLend');
    if (data.error) return { prefs, error: data.error };
    if (!data.stop) await keepFastest(data, skip);
    const { lows, n } = data, base = { ...data.base, prefs };
    const { all } = data, locked = all.find(one => one.key === prefs.pick?.key) || awayPick(), 
      // 没开「优先用阿尔宙斯垫」就不拿它来垫
      idle = one => one.type === 'arceus' && !prefs.arceus && one.key !== prefs.pick?.key, usable = all.filter(one => !skip.includes(one.key) && !idle(one)).map(freeRaid).map(freeGod(data));
    // 锁着的那只照样拿来垫，但绝不排进要抓的里面
    let want = usable.filter(one => one.key !== prefs.pick?.key && wanted.includes(one.key)).map(one => one.key), hold = '';
    // 「垫球」页留好的那一球：只给那边选的几类
    if (waiting() && want.length) {
      const mine = want.filter(key => kept().includes(kinds.get(key)));
      if (!mine.length) hold = '下一球 K ' + prefs.there + ' 必中，在「垫球」页留给了' + Plan.names(kept()) + '。先抓了它，或者到那一页重新选';
      want = mine;
    }
    const raid = raidLead(data.pads, skip), { list: leads, fresh } = leadsOf(data.pads, locked, skip);
    // 团闪不管快慢都先用；阿尔宙斯比团闪还快的，排它前面
    for (const [at, one] of usable.entries()) if (one.key === raid?.key || raid && one.type === 'arceus' && one.secs > 0 && one.secs < raid.secs) usable[at] = { ...one, first: true };
    const fruit = prefs.eat && !fruitOff ? data.fruit : 1, input = { n, lows, targets: usable, wanted: new Set(want), fruit };
    const key = JSON.stringify([n, fruit, want, prefs.pick?.key, usable.map(one => [one.key, one.secs, one.p, one.tries, one.sure, one.boost, one.first, one.take])]);
    if (memo.key !== key) memo = { key, value: Plan.best(input) };
    return { ...base, all: all.map(one => idle(one) ? { ...one, idle: true } : one), leads: leads.filter(one => one.secs > 0).map(one => one.key), ...autoOf(data, leads, fresh), wanted: want, hold, plan: memo.value, at: data.at, missing: data.pads.filter(one => !one.known && !idle(one) && !skip.includes(one.key)).map(one => one.key),
      lock: locked ? { key: locked.key, zone: zoneOf(locked.key), name: locked.name, foe: locked.foe, shiny: locked.shiny, text: WHY, away: !!locked.bad && !locked.cost, tries: locked.tries || 0, p: locked.p ? Plan.chance(locked) : 0, grown: !!locked.step && Plan.chance(locked) > locked.p } : null };
  }
  const park = () => main('pad-park', { k: prefs.there, eats: prefs.eat ? prefs.eats : {}, types: kept() });
  const bossN = () => Number(globalThis.SpiderSave?.read()?.bossN) || 0;
  // 这一场是不是选来垫球的那只：zone 和第几档，或者团闪
  const isPick = ({ zone, tier, raid }) => !!prefs.pick && (raid ? prefs.pick.key.startsWith('raid:') : prefs.pick.key === 'zone:' + Number(zone) + ':' + Number(tier || 0));
  // 停在必中的前一球时，别的自动任务想对谁抛球：不是留给它的就拦下。kinds 是最近读到的每只属于哪一类
  let kinds = new Map();
  const waiting = () => prefs.there > 0 && bossN() === prefs.there - 1;
  function denies(key) {
    if (prefs.pick?.key === key && !lending(key)) return '锁住了。' + WHY;
    const type = key.startsWith('raid:') ? 'raid' : kinds.get(key);
    if (waiting() && type && kept().includes(type) && prefs.only[type]?.length && !prefs.only[type].includes(key)) return '下一球 K ' + prefs.there + ' 只有您抛得多的那只会中，它不会中，先不打它。改主意了就到「战斗 → 垫球」重新勾选';
    return waiting() && type && !kept().includes(type) ? '下一球 K ' + prefs.there + ' 必中，留给' + Plan.names(kept()) + '，先不打它。改主意了就到「战斗 → 垫球」重新勾选' : '';
  }
  // 停下来的那一球留给谁：勾选的几类里，那一球真会中的
  const kept = () => prefs.fit.length ? prefs.fit : prefs.goals, onlyOf = fit => Object.fromEntries(Object.entries(fit.who || {}).map(([type, list]) => [type, list.map(one => one.key)]));
  const KIND = { raid: 'raid', titan: 'mega', arceus: 'arceus' };
  // 自动打的那几样来问能不能打：锁住的不打；正在垫球、或者已经停在必中的前一球时，也不去抛球
  function holds(kind, one = {}) {
    if (kind !== 'raid' && ![0, 6, 7].includes(Number(one.tier) || 0)) return '';
    if (isPick({ raid: kind === 'raid', ...one })) return prefs.pick.name + '留着垫球：' + WHY;
    if (going) return '正在垫球，先不打，免得把必中的那一球用掉';
    if (waiting() && !kept().includes(KIND[kind])) return '下一球 K ' + prefs.there + ' 必中，留给' + Plan.names(kept());
    return '';
  }
  function ding() {
    try {
      const audio = new AudioContext(), gain = audio.createGain();
      gain.connect(audio.destination);
      gain.gain.setValueAtTime(.3, audio.currentTime); gain.gain.exponentialRampToValueAtTime(.001, audio.currentTime + 1.6);
      for (const [frequency, at] of [[1568, 0], [2093, .16]]) { const tone = audio.createOscillator(); tone.type = 'triangle'; tone.frequency.value = frequency; tone.connect(gain); tone.start(audio.currentTime + at); tone.stop(audio.currentTime + 1.6); }
      setTimeout(() => void audio.close(), 2000);
      return audio.state;
    } catch { return ''; }
  }
  function toast(text) {
    document.getElementById('spider-pad-toast')?.remove();
    const box = document.createElement('div');
    box.id = 'spider-pad-toast'; box.setAttribute('role', 'status'); box.textContent = text;
    box.style.cssText = 'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:2147483000;max-width:min(92vw,460px);padding:11px 18px;border:2px solid #e3ee4e;border-radius:12px;background:#141824f5;color:#fff;font:600 15px/1.5 system-ui,"Microsoft YaHei UI","PingFang SC",sans-serif;cursor:pointer;box-shadow:0 10px 40px #000a';
    box.onclick = () => box.remove();
    document.body?.append(box);
    setTimeout(() => box.remove(), 60000);
  }

  /* ---------- 要去打选来垫球的那只：弹窗 ---------- */
  // 现在开始对它一直抛，第几球会抓到（近 60 球里没有就是空）
  const ballsTo = (data, one) => { for (let i = 0; i < 60; i++) if (data.need[i] < Plan.risk(one, i + 1)) return i + 1; return 0; };
  async function entered(key) {
    if (asking) return;
    await ready;
    if (globalThis.SpiderSweepRunning?.()) return;
    // 页面在后台没法问，锁着的先退出来，免得没人看着就抓到了
    if (document.hidden) { if (prefs.pick?.key === key) await main('pad-leave'); return; }
    if (prefs.pick?.key === key) await guardPick(key);
  }
  // 选来垫球的那只，玩家自己去打也要问一声，每次进去都问
  async function guardPick(key) {
    const data = await main('pad-state'), one = data?.targets?.find(row => row.key === key);
    if (!one || data.here !== key) return;
    asking = true;
    await main('pad-hold', { on: true });
    try {
      const balls = ballsTo(data, one);
      const go = await popup({ title: one.name + '是您选来垫球的', name: one.name, foe: one.foe, shiny: one.shiny, text: '一抓到它，就不能再用它垫球了。', risk: balls ? '接下来第 ' + balls + ' 球就会抓到它。' : '',
        tip: '战斗已经暂停，等您选。不想再锁它，到「战斗 → 垫球」里点掉。' });
      await main('pad-hold', { on: false, out: !go });
      globalThis.SpiderLog?.note?.('pad', '提醒过' + one.name + '是选来垫球的' + (go ? '，玩家选了照打' : '，退出来了'));
    } finally { asking = false; }
  }
  function popup({ title, name, foe, shiny, text, risk, tip, stayText = '先不打，退出来', goText = '' }) {
    return new Promise(resolve => {
      const host = document.createElement('div'), root = host.attachShadow({ mode: 'open' }), make = (tag, cls, value) => { const el = document.createElement(tag); if (cls) el.className = cls; if (value) el.textContent = value; return el; };
      const css = make('style', '', `dialog{box-sizing:border-box;width:min(430px,calc(100vw - 28px));padding:22px 20px 18px;border:3px solid #ff5a5f;border-radius:18px;background:#1b1418;color:#fff;font:400 15px/1.55 system-ui,"Microsoft YaHei UI","PingFang SC",sans-serif;text-align:center;box-shadow:0 0 0 6px #ff5a5f33,0 24px 80px #000c;animation:in .25s ease-out}dialog::backdrop{background:#000a;backdrop-filter:blur(3px)}
        img{height:104px;image-rendering:pixelated;filter:drop-shadow(0 0 14px #ff5a5f99)}h2{margin:8px 0 8px;font-size:21px;line-height:1.3;color:#ffd95a}p{margin:0 0 8px}.risk{color:#ff9b9e;font-weight:700}.row{display:flex;gap:10px;margin-top:14px}button{flex:1;min-height:46px;border:1px solid #ffffff3a;border-radius:11px;background:#ffffff14;color:#fff;font:600 14.5px/1.25 inherit;font-family:inherit;cursor:pointer}button.main{border-color:#e3ee4e;background:#e3ee4e;color:#1a1d08}button:focus-visible{outline:3px solid #fff;outline-offset:2px}small{display:block;margin-top:10px;color:#ffffffa8}@keyframes in{from{transform:scale(.9);opacity:0}}@media(prefers-reduced-motion:reduce){dialog{animation:none}}`);
      const box = make('dialog'), pic = make('img'), row = make('div', 'row'), stay = make('button', 'main', stayText), go = make('button', '', goText || '照样打' + name);
      pic.src = location.origin + '/assets/pokemon/' + (shiny ? 'shiny/' : '') + foe + '.png'; pic.alt = ''; pic.onerror = () => pic.remove();
      row.append(stay, go); box.setAttribute('aria-labelledby', 't');
      const head = make('h2', '', title); head.id = 't';
      box.append(pic, head, make('p', '', text), ...risk ? [make('p', 'risk', risk)] : [], row, make('small', '', tip));
      const done = value => { box.close(); host.remove(); resolve(value); };
      stay.onclick = () => done(false); go.onclick = () => done(true); box.oncancel = event => { event.preventDefault(); done(false); };
      root.append(css, box); document.documentElement.append(host); box.showModal(); stay.focus();
    });
  }
  async function askParked({ name, foe, shiny, k }) {
    if (prefs.ding) ding();
    if (asking) return;
    asking = true;
    try {
      const go = await popup({ title: '路上碰到' + name, name, foe, shiny, text: '打赢它会用掉必中的 K ' + k + '，已经先停住了。', risk: '', tip: '这一球留给' + Plan.names(kept()) + '，去打它就会接着动。', stayText: '继续停着', goText: '先打它' });
      if (go) await main('pad-hold', { on: false }); else toast('先停着了。去打' + Plan.names(kept()) + '就会接着动。想先打' + name + '，刷新一下网页会再问您');
      globalThis.SpiderLog?.note?.('pad', '路上碰到' + name + '，' + (go ? '玩家选了先打它' : '先停着，留住 K ' + k));
    } finally { asking = false; }
  }
  document.addEventListener('spider-pad-parked', event => { try { void askParked(JSON.parse(event.detail)).catch(() => { asking = false; }); } catch { /* 别人的消息 */ } });
  // 网页刷新、崩溃过，垫球任务没接上，可人还在打或者又进去打：游戏侧到那一球替玩家退出来了
  async function leftOver({ name, n, until, late, hidden }) {
    await ready;
    const next = n + 1, left = until - n;
    if (late || hidden) {
      const text = (hidden ? '页面切走了' : '网页关过一阵') + '，先替您从' + name + '退了出来，免得一口气补打，把要停的 K ' + (until + 1) + ' 抛过头。还差 ' + left + ' 球，想接着垫就到「战斗 → 垫球」点「开始垫步」';
      toast(text); globalThis.SpiderLog?.note?.('pad', text);
      return;
    }
    const data = await solo().catch(() => null), mine = data?.k === next && !prefs.there;
    if (mine) { await save({ k: next, there: next, fit: data.fit.types, only: onlyOf(data.fit), eats: prefs.eat ? data.fit.eats : {} }); void park(); }
    const text = '网页刷新过，垫球没有接上。已经到 K ' + n + '，先替您从' + name + '退了出来' + (mine ? '：下一球 K ' + next + ' 必中，留给' + Plan.names(kept()) : '，下一球要给谁由您定');
    toast(text); globalThis.SpiderLog?.note?.('pad', text);
    if (prefs.ding) ding();
  }
  document.addEventListener('spider-pad-kept', event => { try { const got = JSON.parse(event.detail); if (got.back) toast('您离开得有点久，游戏会一口气补打，可能把 K ' + (got.until + 1) + ' 那一球抛掉，所以先从' + got.name + '退了出来，马上重新借好友接着垫。下次垫球时尽量别离开这个页面太久'); else void leftOver(got).catch(() => {}); } catch { /* 别人的消息 */ } });
  document.addEventListener('spider-pad-ate', event => { try { const { ok, ate, k } = JSON.parse(event.detail); toast(ok ? (ate ? '已经替您吃了果子' : '果子还够用') + '，K ' + k + ' 这一球会中' : '这一球要吃果才中，但果子没吃上，先别打。看看背包里还有没有蔓莓果'); } catch { /* 别人的消息 */ } });
  document.addEventListener('spider-pad-enter', event => { try { void entered(JSON.parse(event.detail).key).catch(() => { asking = false; }); } catch { /* 别人的消息 */ } });

  async function handle(request) {
    const { op } = request;
    if (op === 'set') { await ready; await save(request.patch || {}); if (request.patch?.there === 0 || 'eat' in (request.patch || {})) void park(); return { ok: true }; }
    if (op === 'guard') { fight = { key: request.key || '', until: request.until || 0, kind: request.kind || '', name: request.name || '', foe: request.foe || 0, shiny: !!request.shiny, goal: request.goal || 0 }; if (!fight.key) live = null; return main('pad-guard', { key: request.key, until: request.until, ms: request.ms || 0, steps: request.steps || 0, stay: request.kind === 'hit' && !request.own }); }
    if (op === 'leave') return main('pad-leave');
    // 面板上点停止：借着好友的先问一声
    if (op === 'sure') { const now = lentNow(); return { go: !now || await sure(now, '仍然停止') }; }
    if (op === 'here') { const data = await main('pad-here'); return data || { error: '请打开并刷新游戏页。' }; }
    // 团闪第二次以后进去、阿尔宙斯：用已经放好的队伍
    if (op === 'go') return main('boss-go', { kind: request.kind, borrow: true, own: true });
    if (op === 'solo') return solo(request);
    // 团闪先照真的去借、配好队再算；别的用给过来的队伍算
    if (op === 'pace' && request.target?.raid) { await ready; return globalThis.SpiderDailyRaid.pace({ reg: request.target.raid, foe: request.target.foe, lend: prefs[request.solo ? 'lend' : 'sweepLend'], ms: request.ms }); }
    if (op === 'pace') return globalThis.SpiderTrueRate.handle({ options: { rosterId: request.rosterId, target: request.target, teams: request.teams, ms: request.ms, pace: true } });
    if (op === 'pace-save') { await ready; pace = { account: request.account, at: Date.now(), rows: { ...pace?.account === request.account ? pace.rows : {}, ...request.rows } }; await chrome.storage.local.set({ [PACE]: pace }); return { ok: true }; }
    if (op === 'solo-on') {
      await ready; going = true;
      // 开关一直没动过的人，第一次来垫球才算真的打开：一键日常从这时起把团闪留着
      const first = prefs.raid === null && !!request.raid;
      await save({ k: request.k, there: 0, ...first ? { raid: true } : {} });
      if (first) { const text = '用团闪垫球，已经替您打开「团闪留着垫球」，一键日常先不打它。不想留就在总览关掉'; toast(text); globalThis.SpiderLog?.note?.('pad', text); }
      void main('pad-park', { k: 0 }); return { ok: true };
    }
    if (op === 'solo-off') { going = false; return { ok: true }; }
    // 停在必中的前一球：叮一声，并记着这一球留给谁、哪几类要吃果
    if (op === 'arrive') { going = false; await save({ there: request.k || 0, fit: request.fit || [], only: onlyOf({ who: request.who }), eats: request.eats || {} }); void park(); toast(request.text); globalThis.SpiderLog?.note?.('pad', request.text); return { ok: true, sound: prefs.ding ? ding() : 'off' }; }
    if (op === 'ding') return { sound: ding() };
    if (op === 'eat') return main('pad-eat', { mult: request.mult });
    if (op === 'plan') return plan(request);
    await ready;
    return { prefs };
  }
  /* ---------- 正在垫：战斗页上写一行，退出之前先提醒 ---------- */
  let live = null, alone = 0;
  // 垫球是扫荡那边在做：它不在了（小弹窗关掉、中途断了），几秒后就不再当成正在垫球，不然别的任务一直被拦着
  setInterval(() => { if (!going && !fight.key || globalThis.SpiderSweepRunning?.()) { alone = 0; return; } if (++alone < 5) return; alone = 0; going = false; live = null; fight = { key: '', until: 0, kind: '' }; }, 1500);
  // 团闪是玩家自己进的也看着：借着好友的，走之前一样先问
  const inRaid = () => !!globalThis.SpiderSave?.read()?.adv?.event?.raid;
  setInterval(() => { if (!fight.key && !inRaid()) { live = null; return; } if (document.hidden) return; void main('pad-here').then(now => { live = now?.here && (now.here === fight.key || now.here.startsWith('raid:')) ? { n: now.n, friends: now.friends || 0, key: now.here } : null; }).catch(() => {}); }, 1500);
  const nowPad = () => live && fight.kind === 'pad' && live.key === fight.key ? { ...fight, ...live } : null;
  const lentNow = () => {
    if (asking || !live?.friends || !live.key.startsWith('raid:')) return null;
    const raid = globalThis.SpiderBosses?.now?.raid || {};
    return nowPad() || { ...live, name: raid.name || '今天的团闪', foe: raid.id || Number(live.key.slice(5)) || 0, shiny: true, tried: raid.tried || 0 };
  };
  // 借着好友时要退出来，先问一声。返回真就是真的要走
  function sure(now, goText) {
    asking = true;
    return popup({ title: now.goal ? '正在用它垫球' : '现在走，借来的好友就没了', name: now.name, foe: now.foe, shiny: now.shiny, text: '现在退出，借来的 ' + now.friends + ' 只好友就没了，今天的借用次数也已经用掉。', risk: now.goal ? '这一轮要垫到 K ' + (now.goal - 1) + '，还差 ' + Math.max(0, now.goal - 1 - now.n) + ' 球。' : now.tried ? '已经对它抛了 ' + now.tried + ' 球，下次进去接着算。' : '', tip: '战斗还在继续，不用急着选。', stayText: now.goal ? '留下来接着垫' : '留下来接着打', goText }).finally(() => { asking = false; });
  }
  // 游戏里点「离开团体战」。直接去开糖果工厂、对战塔也会离开，游戏自己不提醒
  document.addEventListener('click', event => {
    const button = event.isTrusted && event.target?.closest?.('[data-raid-leave],[data-cr-go],[data-tw-go]'), now = button && lentNow();
    if (!now) return;
    event.stopImmediatePropagation(); event.preventDefault();
    const same = ['[data-cr-go]', '[data-tw-go]'].find(x => button.matches(x)), other = same && (same === '[data-cr-go]' ? '仍然去糖果工厂' : '仍然去对战塔');
    void sure(now, other || '仍然退出').then(go => { if (!go) return; if (other) (button.isConnected ? button : document.querySelector(same))?.click(); else void main('pad-leave'); });
  }, true);
  // 借不到人、进出太勤，弹一句。同一句半小时里只弹一次
  const said = new Map();
  function remind(text) { const key = text.replace(/\d+/g, '#'); if (Date.now() - (said.get(key) || 0) < 1800000) return; said.set(key, Date.now()); toast(text); }
  globalThis.SpiderPad = {
    handle, remind, now: nowPad, holds, denies, lending, pickedRaid: () => !!prefs.pick?.key.startsWith('raid:'), get prefs() { return prefs; },
    // 一键日常问：今天的团闪要不要留着垫球。离换下一只不到一小时还没抓到，就不留了，直接打
    keepsRaid: raid => Plan.raidKept(prefs) && !!raid?.end && raid.end - (raid.now || Date.now()) > HOUR,
  };
})();
