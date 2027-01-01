// 亲友优化：异色团体战的队伍窗口里，在「一键优化」旁边加一个按钮。先借点了绿心的好友，空位由别的好友补满，算出最强的队伍，
// 先给玩家看，点「放进队伍」才放；一键日常打每日团闪前也用它配队，那时直接放。借用的机会要到团体战开打时才会用掉
(() => {
  'use strict';

  const KEYS = { page: 'spiderFriendPageEnabled', raid: 'spiderFriendRaidEnabled', pins: 'spiderFriendPinnedUids' };
  const BUTTON = 'spider-fr-open', FIRST = 16, MORE = 44, FINAL = 3;
  const HEART = '<svg viewBox="0 0 9 8" width="18" height="16" aria-hidden="true" shape-rendering="crispEdges" fill="#22c55e"><path d="M1 0h2v1h1v1h1V1h1V0h2v1h1v3H8v1H7v1H6v1H5v1H4V7H3V6H2V5H1V4H0V1h1z"/><path fill="#d9ffe8" d="M1 1h2v1H2v1H1z"/></svg>';
  let enabled = true, pins = [], view = null, job = 0;

  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
  const percent = value => Math.round(value * 100) + '%';

  /* ---------- 按钮 ---------- */
  function clean() { document.querySelector('.' + BUTTON)?.remove(); }
  async function place() {
    const optimize = document.querySelector('#evt-pick.open #evt-opt');
    if (!enabled || !optimize) { clean(); if (!optimize) close(); return; }
    if (optimize.parentNode.querySelector('.' + BUTTON)) return;
    const state = await SpiderMain('raid-team-state');
    if (!state?.open || !optimize.isConnected || optimize.parentNode.querySelector('.' + BUTTON)) return;
    const button = make('button', 'btn small ' + BUTTON);
    button.type = 'button';
    button.innerHTML = HEART;
    button.append('亲友优化');
    button.title = '先借点了绿心的好友，不够再借别的好友，算出最强的队伍';
    button.addEventListener('click', event => { event.stopPropagation(); void open(); });
    optimize.after(button);
  }
  let waiting = false;
  const soon = () => { if (waiting) return; waiting = true; queueMicrotask(() => { waiting = false; void place(); }); };
  // 队伍窗口第一次打开时才会加到页面里，加进来以后只看它自己
  function watch() {
    const pick = document.getElementById('evt-pick');
    if (!pick) return false;
    new MutationObserver(soon).observe(pick, { attributes: true, attributeFilter: ['class'] });
    new MutationObserver(soon).observe(pick.querySelector('#evt-pick-head'), { childList: true });
    soon();
    return true;
  }

  /* ---------- 模拟页 ---------- */
  async function engine() {
    const url = [...document.scripts].map(el => el.src).filter(src => /\/bundle\/app\.[0-9a-f]+\.js/.test(src)).pop();
    if (!url) throw Error('没有找到游戏程序');
    const source = await (await fetch(url, { credentials: 'same-origin' })).text();
    const frame = make('iframe'), calls = new Map();
    let port = null, serial = 0;
    frame.src = chrome.runtime.getURL('elite-engine/raid-sim.html');
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;left:-9999px';
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { frame.remove(); reject(Error('模拟页没有打开')); }, 30000);
      frame.onload = () => {
        const channel = new MessageChannel();
        channel.port1.onmessage = ({ data }) => {
          if (data?.type === 'ready') { clearTimeout(timer); port = channel.port1; resolve(); return; }
          calls.get(data?.id)?.(data);
        };
        frame.contentWindow.postMessage({ type: 'spider-raid-sim:connect' }, '*', [channel.port2]);
      };
      document.documentElement.append(frame);
    });
    const ask = (message, limit = 90000) => new Promise((resolve, reject) => {
      const id = ++serial, timer = setTimeout(() => { calls.delete(id); reject(Error('模拟太久没有结果')); }, limit);
      calls.set(id, reply => { clearTimeout(timer); calls.delete(id); reply.ok ? resolve(reply.data) : reject(Error(reply.error)); });
      port.postMessage({ ...message, id });
    });
    return { ask, boot: save => ask({ type: 'boot', src: source, save }), close: () => { port?.close(); frame.remove(); } };
  }

  /* ---------- 挑选 ---------- */
  // 平均打几步能赢一场，越少越好；一场都没赢过的排最后，再看配队分数
  const cost = team => team.win ? team.steps / team.win : Infinity;
  const byBest = (a, b) => cost(a) === cost(b) ? b.score - a.score : cost(a) - cost(b);
  // 绿心优先：只要慢不到三成、胜率也差不多，就选绿心借得多的那支
  function choose(teams) {
    const [best] = [...teams].sort(byBest);
    const near = best.win ? team => cost(team) <= cost(best) * 1.3 && team.win / team.runs >= best.win / best.runs - 0.05 : team => team.score >= best.score * .8;
    return teams.filter(near).sort((a, b) => b.count - a.count || byBest(a, b))[0];
  }
  async function simulate(plan, tell, alive, holder) {
    const { teams, reg, boss } = plan;
    for (const team of teams) Object.assign(team, { runs: 0, win: 0, steps: 0 });
    tell('正在准备模拟…');
    const sim = holder.sim = await engine();
    if (!alive()) { sim.close(); return; }
    await sim.boot(plan.save);
    let done = 0;
    const total = teams.length * FIRST + Math.min(FINAL, teams.length) * MORE;
    const play = async (team, runs) => {
      if (!alive()) return;
      tell('正在模拟 ' + done + ' / ' + total + ' 场');
      const { rows } = await sim.ask({ type: 'run', reg, boss, runs, teams: [{ own: team.own.map(mon => mon.uid), allies: team.allies }] });
      if (!rows) return;
      team.runs += rows[0].runs; team.win += rows[0].win; team.steps += rows[0].steps;
      done += runs;
    };
    for (const team of teams) await play(team, FIRST);
    for (const team of [...teams].sort(byBest).slice(0, FINAL)) await play(team, MORE);
    // 推荐的那支也要打够场数，胜率才说得准
    const best = choose(teams);
    if (alive() && best.runs < FIRST + MORE) await play(best, MORE);
  }

  /* ---------- 预览窗口 ---------- */
  function close() {
    if (!view) return;
    job++;
    view.sim?.close();
    view.host.remove();
    view = null;
  }
  function monTile(mon, kind) {
    const tile = make('figure', 'sfr-mon is-' + kind), art = make('img');
    art.src = '/assets/pokemon/' + (mon.shiny ? 'shiny/' : '') + mon.id + '.png';
    art.alt = '';
    tile.append(art);
    if (mon.shiny) tile.append(make('i', 'shiny-ico'));
    tile.append(make('b', '', mon.name), make('small', '', mon.level + ' 级' + (mon.rank ? ' · ' + mon.rank + ' 阶' : '')));
    const owner = make('em', '', kind === 'own' ? '我的' : kind === 'fill' ? '训练家补位' : mon.friend);
    if (mon.pin) owner.insertAdjacentHTML('afterbegin', HEART);
    tile.append(owner);
    return tile;
  }
  const seconds = (team, plan) => Math.max(1, Math.round(cost(team) * plan.stepMs / 1000));
  function lines(team, plan) {
    const reason = mon => mon.name + '（' + (mon.weak && team.count < plan.best.count ? '您选了只借 ' + team.count + ' 只绿心的' : mon.text) + '）';
    const out = [], used = [...new Set(team.lent.map(mon => mon.friend))];
    out.push(!team.lent.length ? '没有借用好友的精灵。' : '借用：' + team.lent.map(mon => mon.friend + '的' + mon.name).join('、') + '。');
    // 整位好友一只都没借，就是放弃了这位好友的机会
    const gone = new Map();
    for (const mon of team.skipped) if (!used.includes(mon.friend)) gone.set(mon.friend, [...gone.get(mon.friend) || [], mon]);
    for (const [friend, mons] of gone) out.push((mons.some(mon => mon.free) ? '这次放弃了' + friend + '，借用机会还留着：' : '没有借' + friend + '：') + mons.map(reason).join('、') + '。');
    const rest = team.skipped.filter(mon => used.includes(mon.friend));
    if (rest.length) out.push('没有借的还有：' + rest.map(mon => mon.friend + '的' + reason(mon)).join('、') + '。');
    if (!pins.length) out.push('您还没有给好友点绿心，这次按全部好友里最强的借。到「好友」页点一下名字右边的绿心，会先向他们借。');
    else if (!plan.ready && !team.skipped.length) out.push('点了绿心的好友现在没有借出精灵，由别的好友补上。');
    if (team.fill.length) out.push('能借的好友不够，' + team.fill.length + ' 个位置由训练家补上。');
    if (plan.note) out.push(plan.note);
    return out;
  }
  function draw(plan, picked) {
    const { body } = view, best = plan.best;
    const tiles = make('div', 'sfr-team');
    tiles.append(...picked.own.map(mon => monTile(mon, 'own')), ...picked.lent.map(mon => monTile(mon, 'lent')), ...picked.fill.map(mon => monTile(mon, 'fill')));
    const result = make('p', 'sfr-result');
    if (!picked.runs) result.append('没有模拟出胜率：' + plan.simError + '。队伍按游戏「一键优化」的算法排出。');
    else if (picked.win) result.append('胜率 ', make('b', '', percent(picked.win / picked.runs)), '，按现在的战斗速度约 ', make('b', '', seconds(picked, plan) + ' 秒'), '打赢一场（模拟了 ' + picked.runs + ' 场）');
    else result.append('模拟 ' + picked.runs + ' 场都没有打赢，建议先提升等级和阶级。');
    // 每种借用数量里最强的一支，可以改选
    const options = make('div', 'sfr-counts');
    for (const count of [...new Set(plan.teams.map(team => team.count))]) {
      const team = plan.teams.filter(item => item.count === count).sort(byBest)[0], button = make('button', picked.count === count ? 'on' : '');
      button.type = 'button';
      button.setAttribute('aria-pressed', String(picked.count === count));
      button.append(make('b', '', (count ? '绿心 ' + count + ' 只' : '不借绿心') + (best.count === count ? ' · 推荐' : '')), make('small', '', !team.runs ? '' : team.win ? percent(team.win / team.runs) + ' · ' + seconds(team, plan) + ' 秒' : '打不赢'));
      button.onclick = () => draw(plan, count === best.count ? best : team);
      options.append(button);
    }
    const notes = make('ul', 'sfr-notes');
    notes.append(...lines(picked, plan).map(text => make('li', '', text)));
    const put = make('button', 'btn gold', '放进队伍');
    put.type = 'button';
    put.onclick = async () => {
      put.disabled = true;
      const token = job, reply = await SpiderMain('raid-team-apply', { reg: plan.reg, boss: plan.boss, own: picked.own.map(mon => mon.uid), lent: picked.lent.map(mon => mon.uid) });
      if (reply?.ok) { globalThis.SpiderLog?.note?.('friend', '亲友优化 放进队伍，借 ' + picked.count + ' 只'); close(); return; }
      if (token === job) fail(reply?.error || '没有放好，请重试。');
    };
    const foot = make('div', 'sfr-foot');
    foot.append(make('p', '', picked.lent.length ? '现在还没有借用。开始团体战时才会用掉今天的机会。' : ''), put);
    body.replaceChildren(tiles, result, ...(options.children.length > 1 ? [options] : []), notes, foot);
    put.focus({ preventScroll: true });
  }
  function fail(text) { view?.body.replaceChildren(make('p', 'sfr-wait is-bad', text)); }
  function frame() {
    const host = make('div', 'spider-fr'), box = make('section', 'sfr-box'), head = make('header'), title = make('h2'), x = make('button', 'btn small ghost', '关闭'), body = make('div', 'sfr-body');
    title.innerHTML = HEART;
    title.append('亲友优化');
    x.type = 'button';
    x.onclick = close;
    head.append(title, x);
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    box.setAttribute('aria-label', '亲友优化');
    box.append(head, body);
    host.append(box);
    host.addEventListener('click', event => { if (event.target === host) close(); });
    document.body.append(host);
    x.focus({ preventScroll: true });
    return { host, body, title, sim: null };
  }
  async function open() {
    close();
    view = frame();
    const token = ++job, alive = () => token === job;
    const wait = make('p', 'sfr-wait', '正在读取好友名单…');
    wait.setAttribute('role', 'status');
    view.body.append(wait);
    const tell = text => { if (alive()) wait.textContent = text; };
    const plan = await SpiderMain('raid-team-plan', { pins }, 40000);
    if (!alive()) return;
    if (!plan || plan.error) { fail(plan?.error || '游戏页没有回应，请刷新后再试。'); return; }
    view.title.append(' · 对 ' + plan.name);
    try { await simulate(plan, tell, alive, view); }
    catch (error) { plan.simError = error.message; for (const team of plan.teams) team.runs = team.win = 0; }
    if (!alive()) return;
    view.sim?.close();
    view.sim = null;
    plan.best = choose(plan.teams);
    draw(plan, plan.best);
  }
  // 一键日常、垫球：不开窗口，算好最合适的那支。borrow：hearts 先借绿心好友，best 直接借最强的，none 不借
  async function pick({ reg, borrow }) {
    const plan = await SpiderMain('raid-team-plan', { pins: borrow === 'hearts' ? pins : [], reg, borrow: borrow !== 'none' }, 40000);
    if (!plan || plan.error) return { error: plan?.error || '游戏页没有回应' };
    const holder = {};
    try { await simulate(plan, () => {}, () => true, holder); }
    catch { for (const team of plan.teams) team.runs = team.win = 0; }
    holder.sim?.close();
    const team = choose(plan.teams);
    return { plan, team, count: { hearts: team.count, friends: team.lent.length - team.count, fill: team.fill.length, note: plan.note || '' } };
  }
  async function auto({ reg, borrow }) {
    const { error, plan, team, count } = await pick({ reg, borrow });
    if (error) return { error };
    const reply = await SpiderMain('raid-team-apply', { reg: plan.reg, boss: plan.boss, own: team.own.map(mon => mon.uid), lent: team.lent.map(mon => mon.uid), auto: true });
    return reply?.ok ? { ok: true, name: plan.name, ...count, rate: team.runs ? team.win / team.runs : null } : { error: reply?.error || '没有放好' };
  }
  // 只关自己的窗口，不让游戏把队伍窗口一起关掉
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && view) { event.stopImmediatePropagation(); event.preventDefault(); close(); } }, true);

  /* ---------- 开关 ---------- */
  const read = saved => {
    enabled = saved?.[KEYS.page] !== false && saved?.[KEYS.raid] !== false;
    pins = (Array.isArray(saved?.[KEYS.pins]) ? saved[KEYS.pins] : []).filter(uid => typeof uid === 'string' && uid);
    if (!enabled) close();
    soon();
  };
  const load = () => chrome.storage.local.get(Object.values(KEYS)).then(read).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.spiderStopAllTasksAt?.newValue) close();
    if (Object.values(KEYS).some(key => changes[key])) void load();
  });
  void load();
  if (!watch()) {
    const observer = new MutationObserver(() => { if (watch()) observer.disconnect(); });
    observer.observe(document.body, { childList: true });
  }
  globalThis.SpiderFriendRaid = { choose, close, auto, pick };
})();
