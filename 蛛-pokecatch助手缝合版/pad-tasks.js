// 垫球抓：记着玩家的选择，把游戏里读到的配上取舍；玩家自己要去打最快的那只时，先弹窗问一声
(() => {
  'use strict';
  if (globalThis.SpiderPad) return;
  const KEY = 'spiderPadV1', PACE = 'spiderPadPaceV1', LOCK = 'spiderPadLock', Plan = globalThis.SpiderPadPlan, HOUR = 3600000;
  const main = (op, options) => globalThis.SpiderMain(op, options);
  let prefs = Plan.clean(), okay = {}, asking = false, pace = null, going = false;
  const use = value => {
    prefs = Plan.clean(value);
    // 限时首领是游戏侧在挑，留一份它读得到的
    try { if (prefs.pick) localStorage.setItem(LOCK, prefs.pick.key); else localStorage.removeItem(LOCK); } catch { /* 存不下就只在开打前拦 */ }
  };
  const ready = chrome.storage.local.get([KEY, PACE]).then(saved => { use(saved[KEY]); pace = saved[PACE] || null; if (prefs.there) void main('pad-park', { k: prefs.there }); }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => { if (area !== 'local') return; if (changes[KEY]) use(changes[KEY].newValue); if (changes[PACE]) pace = changes[PACE].newValue || null; });
  const day = () => new Date().toDateString();
  const save = patch => { use({ ...prefs, ...patch }); return chrome.storage.local.set({ [KEY]: prefs }); };

  async function read(skip = []) {
    await ready;
    const data = await main('pad-state');
    if (!data || data.error) return { prefs, error: data?.error || '请打开并刷新游戏页。' };
    // 过了的球上的指定就不留着了
    const old = Object.keys(prefs.swaps).filter(k => Number(k) <= data.n);
    if (old.length) void save({ swaps: Object.fromEntries(Object.entries(prefs.swaps).filter(([k]) => Number(k) > data.n)) });
    kinds = new Map(data.targets.map(one => [one.key, one.type]));
    // 停在必中的前一球时，那一球先给勾选的几类
    const mine = waiting() ? { ...prefs, keep: [...new Set([...kept(), ...prefs.keep])] } : prefs;
    const { need, ...rest } = data, locked = data.targets.find(one => one.key === prefs.pick?.key), out = locked ? [...skip, locked.key] : skip;
    return { prefs, ...rest, plan: Plan.plan(data, mine, out), lock: locked ? { key: locked.key, zone: locked.zone || 0, name: locked.name, foe: locked.foe, shiny: locked.shiny, text: WHY } : null, wanted: data.targets.filter(one => prefs.keep.includes(one.type) && !out.includes(one.key)).map(one => one.key) };
  }

  /* ---------- 「垫球」页：选一类、选一号、选一只去垫 ---------- */
  const WHY = '在「战斗 → 垫球」里选了它来垫球，抓到就没了，所以锁住。到那一页点掉它就解锁';
  const STEP = 1120;
  // 算出来的是步数。真打过的拿来换算一步多少秒，没有就按游戏自己的 1.12 秒
  function stepMs(targets, rows) {
    const seen = targets.filter(one => one.ms > 0 && rows[one.key]?.cost > 0).map(one => one.ms / rows[one.key].cost).filter(ms => ms > 80 && ms < 8000).sort((x, y) => x - y);
    return seen.length ? seen[seen.length >> 1] : STEP;
  }
  async function solo() {
    await ready;
    const data = await main('pad-solo');
    if (!data || data.error) return { prefs, error: data?.error || '请打开并刷新游戏页。' };
    const { lows, kinds: odds, targets, n } = data, rows = pace?.account === data.account ? pace.rows || {} : {};
    // 抛得多了机会会涨、团闪到了保底必中：按现在能打的那只算
    for (const one of targets) odds[one.type].p = Math.max(odds[one.type].p, Plan.chance(one, 1));
    kinds = new Map(targets.map(one => [one.key, one.type]));
    const list = Plan.table(lows, odds), unit = stepMs(targets, rows);
    const pads = targets.filter(one => one.pad !== false).map(one => { const row = rows[one.key]?.foe === one.foe ? rows[one.key] : null; return { ...one, secs: row?.cost ? Math.round(row.cost * unit) : 0, cost: row?.cost || 0, lost: row?.lost || 0, team: row?.team || null, bad: row?.bad || '', known: !!row }; })
      .sort((x, y) => Number(y.cost > 0) - Number(x.cost > 0) || x.cost - y.cost);
    const pad = pads.find(one => one.key === prefs.pick?.key && one.foe === prefs.pick.foe) || null;
    // 选的那只抓到了、换天了，就不再锁着
    const gone = !pad && prefs.pick && !data.stop ? prefs.pick : null;
    const k = Plan.goalK(list, n, prefs), way = Plan.route({ n, lows, pad, subs: pads.filter(one => one.cost > 0), k });
    if (going && (n >= k || !k)) going = false;
    return { prefs, n, k, fit: Plan.fitOf(list, k, prefs.goals), boost: data.boost, rows: list.slice(0, 90), count: Object.fromEntries(Object.keys(Plan.GOALS).map(type => [type, targets.filter(one => one.type === type).length])), pads, pad, gone, way, at: rows && Object.keys(rows).length ? pace.at : 0,
      here: data.here, capture: data.capture, room: data.room, stop: data.stop, account: data.account };
  }
  const bossN = () => Number(globalThis.SpiderSave?.read()?.bossN) || 0;
  // 这一场是不是选来垫球的那只：zone 和第几档，或者团闪
  const isPick = ({ zone, tier, raid }) => !!prefs.pick && (raid ? prefs.pick.key.startsWith('raid:') : prefs.pick.key === 'zone:' + Number(zone) + ':' + Number(tier || 0));
  // 停在必中的前一球时，别的自动任务想对谁抛球：不是留给它的就拦下。kinds 是最近读到的每只属于哪一类
  let kinds = new Map();
  const waiting = () => prefs.there > 0 && bossN() === prefs.there - 1;
  function denies(key) {
    if (prefs.pick?.key === key) return '锁住了。' + WHY;
    const type = key.startsWith('raid:') ? 'raid' : kinds.get(key);
    return waiting() && type && !kept().includes(type) ? '下一球 K ' + prefs.there + ' 必中，留给' + Plan.names(kept()) + '，先不打它。改主意了就到「战斗 → 垫球」重新勾选' : '';
  }
  // 停下来的那一球留给谁：勾选的几类里，那一球真会中的
  const kept = () => prefs.fit.length ? prefs.fit : prefs.goals;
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

  /* ---------- 要去打最快的那只：弹窗 ---------- */
  const secs = ms => (ms / 1000).toFixed(ms < 9950 ? 1 : 0) + ' 秒一球';
  function words(view, key) {
    const { fastest, pads, hits } = view.plan, next = pads.find(one => one.key !== key && !prefs.off.includes(one.key) && one.ms), hit = view.balls;
    return { title: '抓了它，最快的垫步精灵就没了', name: fastest.name, foe: fastest.foe, shiny: fastest.shiny,
      text: fastest.name + '是现在垫球最快的，' + secs(fastest.ms) + '。一抓到它就从名单里消失，' + (next ? '下一只最快的是' + next.name + '，' + secs(next.ms) + '，垫球会变慢。' : '之后就没有打过的能拿来垫了。'),
      risk: hit ? '接下来第 ' + hit + ' 球就会抓到它。' : '', hits: hits.length };
  }
  // 现在开始对它一直抛，第几球会抓到（近 60 球里没有就是空）
  const ballsTo = (data, one) => { for (let i = 0; i < 60; i++) if (data.need[i] < Math.min(1, Plan.chance(one, i + 1) * (one.boost || 1))) return i + 1; return 0; };
  async function entered(key) {
    if (asking || document.hidden) return;
    await ready;
    if (globalThis.SpiderSweepRunning?.()) return;
    if (prefs.pick) { if (prefs.pick.key === key) await guardPick(key); return; }
    if (!prefs.warn || prefs.method !== 'pad' || okay[key] === day()) return;
    const data = await main('pad-state');
    if (!data || data.error || data.here !== key) return;
    const view = { ...data, plan: Plan.plan(data, prefs) }, { fastest } = view.plan;
    if (!fastest || fastest.key !== key || data.targets.length < 2) return;
    asking = true;
    await main('pad-hold', { on: true });
    try {
      const go = await popup(words({ ...view, balls: ballsTo(data, fastest) }, key));
      if (go) okay[key] = day();
      await main('pad-hold', { on: false, out: !go });
      globalThis.SpiderLog?.note?.('home', '垫球抓：提醒过最快的垫步精灵是' + fastest.name + (go ? '，玩家选了照打' : '，退出来了'));
    } finally { asking = false; }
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
      globalThis.SpiderLog?.note?.('home', '垫球：提醒过' + one.name + '是选来垫球的' + (go ? '，玩家选了照打' : '，退出来了'));
    } finally { asking = false; }
  }
  function popup({ title, name, foe, shiny, text, risk, tip }) {
    return new Promise(resolve => {
      const host = document.createElement('div'), root = host.attachShadow({ mode: 'open' }), make = (tag, cls, value) => { const el = document.createElement(tag); if (cls) el.className = cls; if (value) el.textContent = value; return el; };
      const css = make('style', '', `dialog{box-sizing:border-box;width:min(430px,calc(100vw - 28px));padding:22px 20px 18px;border:3px solid #ff5a5f;border-radius:18px;background:#1b1418;color:#fff;font:400 15px/1.55 system-ui,"Microsoft YaHei UI","PingFang SC",sans-serif;text-align:center;box-shadow:0 0 0 6px #ff5a5f33,0 24px 80px #000c;animation:in .25s ease-out}dialog::backdrop{background:#000a;backdrop-filter:blur(3px)}
        img{height:104px;image-rendering:pixelated;filter:drop-shadow(0 0 14px #ff5a5f99)}h2{margin:8px 0 8px;font-size:21px;line-height:1.3;color:#ffd95a}p{margin:0 0 8px}.risk{color:#ff9b9e;font-weight:700}.row{display:flex;gap:10px;margin-top:14px}button{flex:1;min-height:46px;border:1px solid #ffffff3a;border-radius:11px;background:#ffffff14;color:#fff;font:600 14.5px/1.25 inherit;font-family:inherit;cursor:pointer}button.main{border-color:#e3ee4e;background:#e3ee4e;color:#1a1d08}button:focus-visible{outline:3px solid #fff;outline-offset:2px}small{display:block;margin-top:10px;color:#ffffffa8}@keyframes in{from{transform:scale(.9);opacity:0}}@media(prefers-reduced-motion:reduce){dialog{animation:none}}`);
      const box = make('dialog'), pic = make('img'), row = make('div', 'row'), stay = make('button', 'main', '先不打，退出来'), go = make('button', '', '照样打' + name);
      pic.src = location.origin + '/assets/pokemon/' + (shiny ? 'shiny/' : '') + foe + '.png'; pic.alt = ''; pic.onerror = () => pic.remove();
      row.append(stay, go); box.setAttribute('aria-labelledby', 't');
      const head = make('h2', '', title); head.id = 't';
      box.append(pic, head, make('p', '', text), ...risk ? [make('p', 'risk', risk)] : [], row, make('small', '', tip || '战斗已经暂停，等您选。选「照样打」今天不再问；可以在「一键扫荡 → 垫球抓」里关掉这个提醒。'));
      const done = value => { box.close(); host.remove(); resolve(value); };
      stay.onclick = () => done(false); go.onclick = () => done(true); box.oncancel = event => { event.preventDefault(); done(false); };
      root.append(css, box); document.documentElement.append(host); box.showModal(); stay.focus();
    });
  }
  document.addEventListener('spider-pad-parked', event => { try { const { name, k } = JSON.parse(event.detail); toast('路上碰到' + name + '，打赢它会用掉必中的 K ' + k + '，先把战斗停住了。去打' + Plan.names(kept()) + '就会接着动；想先打它，在冒险页点继续'); ding(); } catch { /* 别人的消息 */ } });
  document.addEventListener('spider-pad-enter', event => { try { void entered(JSON.parse(event.detail).key).catch(() => { asking = false; }); } catch { /* 别人的消息 */ } });

  async function handle(request) {
    const { op } = request;
    if (op === 'set') { await ready; await save(request.patch || {}); if (request.patch?.there === 0) void main('pad-park', { k: 0 }); return { ok: true }; }
    if (op === 'guard') return main('pad-guard', { key: request.key, until: request.until });
    if (op === 'leave') return main('pad-leave');
    if (op === 'here') { const data = await main('pad-here'); return data || { error: '请打开并刷新游戏页。' }; }
    // 团闪第二次以后进去、阿尔宙斯：用已经放好的队伍
    if (op === 'go') return main('boss-go', { kind: request.kind, borrow: true });
    if (op === 'solo') return solo();
    if (op === 'pace') return globalThis.SpiderTrueRate.handle({ options: { rosterId: request.rosterId, target: request.target, teams: request.teams, ms: request.ms, pace: true } });
    if (op === 'pace-save') { await ready; pace = { account: request.account, at: Date.now(), rows: request.rows }; await chrome.storage.local.set({ [PACE]: pace }); return { ok: true }; }
    if (op === 'solo-on') { await ready; going = true; await save({ k: request.k, there: 0 }); void main('pad-park', { k: 0 }); return { ok: true }; }
    if (op === 'solo-off') { going = false; return { ok: true }; }
    // 停在必中的前一球：叮一声，并记着这一球留给谁
    if (op === 'arrive') { going = false; await save({ there: request.k || 0, fit: request.fit || [] }); void main('pad-park', { k: request.k || 0 }); toast(request.text); globalThis.SpiderLog?.note?.('home', '垫球：' + request.text); return { ok: true, sound: ding() }; }
    if (op === 'okay') { okay[request.key] = day(); return { ok: true }; }
    return read(Array.isArray(request.skip) ? request.skip.slice(0, 60) : []);
  }
  globalThis.SpiderPad = {
    handle, read, holds, denies, pickedRaid: () => !!prefs.pick?.key.startsWith('raid:'), get prefs() { return prefs; },
    // 一键日常问：今天的团闪要不要留着垫球。离换下一只不到一小时还没抓到，就不留了，直接打
    keepsRaid: raid => prefs.raid && !!raid?.end && raid.end - (raid.now || Date.now()) > HOUR,
  };
})();
