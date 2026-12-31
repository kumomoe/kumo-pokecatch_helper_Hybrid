// 垫球抓：记着玩家的选择，把游戏里读到的配上取舍；玩家自己要去打最快的那只时，先弹窗问一声
(() => {
  'use strict';
  if (globalThis.SpiderPad) return;
  const KEY = 'spiderPadV1', Plan = globalThis.SpiderPadPlan, HOUR = 3600000;
  const main = (op, options) => globalThis.SpiderMain(op, options);
  let prefs = Plan.clean(), okay = {}, asking = false;
  const ready = chrome.storage.local.get(KEY).then(saved => { prefs = Plan.clean(saved[KEY]); }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes[KEY]) prefs = Plan.clean(changes[KEY].newValue); });
  const day = () => new Date().toDateString();
  const save = patch => { prefs = Plan.clean({ ...prefs, ...patch }); return chrome.storage.local.set({ [KEY]: prefs }); };

  async function read(skip = []) {
    await ready;
    const data = await main('pad-state');
    if (!data || data.error) return { prefs, error: data?.error || '请打开并刷新游戏页。' };
    // 过了的球上的指定就不留着了
    const old = Object.keys(prefs.swaps).filter(k => Number(k) <= data.n);
    if (old.length) void save({ swaps: Object.fromEntries(Object.entries(prefs.swaps).filter(([k]) => Number(k) > data.n)) });
    const { need, ...rest } = data;
    return { prefs, ...rest, plan: Plan.plan(data, prefs, skip), wanted: data.targets.filter(one => prefs.keep.includes(one.type) && !skip.includes(one.key)).map(one => one.key) };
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
    if (!prefs.warn || prefs.method !== 'pad' || okay[key] === day() || globalThis.SpiderSweepRunning?.()) return;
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
  function popup({ title, name, foe, shiny, text, risk }) {
    return new Promise(resolve => {
      const host = document.createElement('div'), root = host.attachShadow({ mode: 'open' }), make = (tag, cls, value) => { const el = document.createElement(tag); if (cls) el.className = cls; if (value) el.textContent = value; return el; };
      const css = make('style', '', `dialog{box-sizing:border-box;width:min(430px,calc(100vw - 28px));padding:22px 20px 18px;border:3px solid #ff5a5f;border-radius:18px;background:#1b1418;color:#fff;font:400 15px/1.55 system-ui,"Microsoft YaHei UI","PingFang SC",sans-serif;text-align:center;box-shadow:0 0 0 6px #ff5a5f33,0 24px 80px #000c;animation:in .25s ease-out}dialog::backdrop{background:#000a;backdrop-filter:blur(3px)}
        img{height:104px;image-rendering:pixelated;filter:drop-shadow(0 0 14px #ff5a5f99)}h2{margin:8px 0 8px;font-size:21px;line-height:1.3;color:#ffd95a}p{margin:0 0 8px}.risk{color:#ff9b9e;font-weight:700}.row{display:flex;gap:10px;margin-top:14px}button{flex:1;min-height:46px;border:1px solid #ffffff3a;border-radius:11px;background:#ffffff14;color:#fff;font:600 14.5px/1.25 inherit;font-family:inherit;cursor:pointer}button.main{border-color:#e3ee4e;background:#e3ee4e;color:#1a1d08}button:focus-visible{outline:3px solid #fff;outline-offset:2px}small{display:block;margin-top:10px;color:#ffffffa8}@keyframes in{from{transform:scale(.9);opacity:0}}@media(prefers-reduced-motion:reduce){dialog{animation:none}}`);
      const box = make('dialog'), pic = make('img'), row = make('div', 'row'), stay = make('button', 'main', '先不打，退出来'), go = make('button', '', '照样打' + name);
      pic.src = location.origin + '/assets/pokemon/' + (shiny ? 'shiny/' : '') + foe + '.png'; pic.alt = ''; pic.onerror = () => pic.remove();
      row.append(stay, go); box.setAttribute('aria-labelledby', 't');
      const head = make('h2', '', title); head.id = 't';
      box.append(pic, head, make('p', '', text), ...risk ? [make('p', 'risk', risk)] : [], row, make('small', '', '战斗已经暂停，等您选。选「照样打」今天不再问；可以在「一键扫荡 → 垫球抓」里关掉这个提醒。'));
      const done = value => { box.close(); host.remove(); resolve(value); };
      stay.onclick = () => done(false); go.onclick = () => done(true); box.oncancel = event => { event.preventDefault(); done(false); };
      root.append(css, box); document.documentElement.append(host); box.showModal(); stay.focus();
    });
  }
  document.addEventListener('spider-pad-enter', event => { try { void entered(JSON.parse(event.detail).key).catch(() => { asking = false; }); } catch { /* 别人的消息 */ } });

  async function handle(request) {
    const { op } = request;
    if (op === 'set') { await ready; await save(request.patch || {}); return { ok: true }; }
    if (op === 'guard') return main('pad-guard', { key: request.key, until: request.until });
    if (op === 'leave') return main('pad-leave');
    if (op === 'here') { const data = await main('pad-here'); return data || { error: '请打开并刷新游戏页。' }; }
    // 团闪第二次以后进去、阿尔宙斯：用已经放好的队伍
    if (op === 'go') return main('boss-go', { kind: request.kind, borrow: true });
    if (op === 'okay') { okay[request.key] = day(); return { ok: true }; }
    return read(Array.isArray(request.skip) ? request.skip.slice(0, 60) : []);
  }
  globalThis.SpiderPad = {
    handle, read, get prefs() { return prefs; },
    // 一键日常问：今天的团闪要不要留着垫球。离换下一只不到一小时还没抓到，就不留了，直接打
    keepsRaid: raid => prefs.raid && !!raid?.end && raid.end - (raid.now || Date.now()) > HOUR,
  };
})();
