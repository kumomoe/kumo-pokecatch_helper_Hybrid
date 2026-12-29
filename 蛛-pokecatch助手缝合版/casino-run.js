// 游戏城全自动：照选好的方案一转一转按游戏自己的按钮，每转都和预测对一遍，对不上就停。
// 转到第几次以存档里的转数为准，所以刷新、中途离开都能接着转；换页交给 page-turn.js
(() => {
  'use strict';

  const REST = 15000, BATCH = 10, AWAKE = 60000;
  const q = selector => document.querySelector(selector);
  const seen = el => !!el?.getClientRects().length;
  const yuan = value => '₽ ' + Number(value).toLocaleString('zh-CN');
  const count = value => Number(value).toLocaleString('zh-CN');
  let touched = 0;
  for (const type of ['pointerdown', 'keydown', 'wheel']) addEventListener(type, event => { if (event.isTrusted) touched = Date.now(); }, { capture: true, passive: true });

  /* ---------- 老虎机页面 ---------- */
  function machine() {
    const page = q('#screen-casino.active'), box = page?.querySelector('.cs-slots');
    const part = name => box?.querySelector(name);
    const [mult, start, auto, bet] = ['.cs-mult', '.cs-start', '.cs-auto', '.cs-betv'].map(part);
    return { page, mult, start, auto, bet, open: page?.dataset.tab === 'slots' && seen(mult) && seen(start) };
  }
  // 转盘停在哪一格：读每条转盘现在移动了几格
  function reels() {
    const size = window.MegaCasino.REEL_LEN;
    const stops = [...document.querySelectorAll('#screen-casino .cs-reel .cs-strip')].map(strip => {
      const moved = /translateY\((-?[\d.]+)px\)/.exec(strip.style.transform), cell = strip.children[1]?.offsetTop - strip.children[0]?.offsetTop;
      const at = moved && cell > 0 ? -moved[1] / cell : NaN;
      return Math.abs(at - Math.round(at)) < .02 ? Math.round(at) % size : NaN;
    });
    return stops.length === 3 && stops.every(Number.isInteger) ? stops : null;
  }

  /* ---------- 一次全自动 ---------- */
  const { MULTS, BASE_BET, expect } = window.MegaCasino;
  const doneOf = (step, sq) => Math.min(step.spins, Math.max(0, Math.floor(sq[step.mult + 'x3'] || 0) - step.start));
  const payOf = (run, step, n) => { let sum = 0; for (let i = 0; i < n; i++) sum += expect(run.save, step.mult, step.start + i).pay; return sum; };

  function create(plan, save, account, build) {
    const steps = (Array.isArray(plan?.steps) ? plan.steps : []).map(({ mult, spins, start }) => ({ mult, spins, start }));
    const fine = steps.length && new Set(steps.map(step => step.mult)).size === steps.length
      && steps.every(step => MULTS.includes(step.mult) && [step.spins, step.start].every(Number.isInteger) && step.spins > 0 && step.spins <= 5000 && step.start >= 0);
    if (!fine) return '这个方案不能用，请重新选一个。';
    const cost = steps.reduce((sum, step) => sum + step.spins * step.mult * BASE_BET, 0);
    if (Number(save.money) < cost) return `钱不够：这个方案要花 ${yuan(cost)}，您现在有 ${yuan(Math.floor(save.money))}。`;
    // 预测只用得到训练家编号，不把整个存档带着走
    return { name: String(plan.name || '方案'), steps, total: steps.reduce((sum, step) => sum + step.spins, 0), cost, account, build, save: { trainer: { id: save.trainer.id, since: save.trainer.since } } };
  }
  const state = (run, sq) => {
    const done = run.steps.map(step => sq ? doneOf(step, sq) : 0), now = run.steps[done.findIndex((n, i) => n < run.steps[i].spins)];
    return {
      name: run.name, count: run.total, cost: run.cost, done: done.reduce((sum, n) => sum + n, 0), mult: now?.mult || 0, step: now,
      spent: run.steps.reduce((sum, step, i) => sum + done[i] * step.mult * BASE_BET, 0), coins: run.steps.reduce((sum, step, i) => sum + payOf(run, step, done[i]), 0),
    };
  };

  // 走一步，最多点一下。返回 stop 就结束；fire 是要点的按钮，由外面先记好进度再点；rest 是下一步之前歇多久
  async function step(run) {
    const live = await globalThis.SpiderMain('slots-now', null, 4000), now = Date.now();
    if (run.restoring) Object.assign(run, { restoring: false, press: null, look: null, here: false, away: false, lostAt: 0, spinAt: 0, stuckAt: 0 });
    if (live.error) {
      run.lostAt ||= now;
      return now - run.lostAt > 20000 ? { stop: '读不到游戏的数据，已停止。' } : { note: '正在等游戏载入' };
    }
    run.lostAt = 0;
    if (live.account !== run.account) return { stop: '存档换了，已停止。' };
    if (live.taken) return { stop: '另一个标签页正在玩这个存档，已停止。' };
    if (live.held) return { note: '游戏正在补算离线进度，稍等' };
    if (!run.begun) {
      if (run.steps.some(item => Math.floor(live.sq[item.mult + 'x3'] || 0) !== item.start)) return { stop: '您刚刚又转过几次，预测已经往后走了。请看一眼新的方案再开始。' };
      run.begun = true;
    }

    // 上一转：花的钱、中的代币、转数都要和预测一样
    const at = { ...state(run, live.sq), money: live.money, owned: live.coins };
    if (run.press) {
      const { mult, seq, before, at: pressedAt } = run.press, unit = mult * BASE_BET, want = expect(run.save, mult, seq);
      if (live.spins === before.spins) return now - pressedAt > 6000 ? { stop: '点了「转」没有反应，已停止。' } : {};
      run.press = null;
      const pay = live.won - before.won, moved = Math.floor(live.sq[mult + 'x3'] || 0) - seq;
      if (live.spins - before.spins !== 1 || moved !== 1 || live.spent - before.spent !== unit || pay !== want.pay) {
        SpiderLog.note('casino', '和预测不一样', JSON.stringify({ mult, seq, want: want.pay, stops: [...want.stops], before, after: { spins: live.spins, spent: live.spent, won: live.won, moved } }));
        return { state: at, stop: `×${mult} 这一转和预测不一样，已停止：预测得 ${count(want.pay)} 枚，实际得 ${count(pay)} 枚。` };
      }
      run.look = { mult, stops: want.stops };
      run.batch = (run.batch || 0) + 1;
    }
    const over = !at.step, wait = (note, rest) => ({ state: at, note, rest }), end = text => ({ state: at, stop: text });
    const finished = `转完了：共 ${count(at.done)} 转，花了 ${yuan(at.spent)}，得到 ${count(at.coins)} 枚代币。`;
    let slots = machine();
    if (over && (!run.look || !slots.open)) return end(finished);
    if (document.hidden) return wait('网页在后台，切回来后接着转');

    // 玩家自己去了别的页面：先不打扰，过一会儿再去转几次
    if (!slots.open) {
      if (run.here) Object.assign(run, { here: false, away: false, batch: 0, restUntil: now + REST });
      run.spinAt = 0;
      if (now < (run.restUntil || 0)) return wait('您在看别的页面，过一会儿再去转', 900);
      if (q('#screen-casino [aria-pressed=true]:is(.cs-uauto,.cs-pauto)')) return wait('推币机或弹珠机正在自动玩，等它停下', 2000);
      if (!slots.page || !run.away) {
        const from = !slots.page;
        if (!globalThis.SpiderPage.borrow('casino')) {
          if (q('#modal-root.open')) return wait('游戏里有弹窗，关掉后接着转', 900);
          const idle = now - touched > 5000;
          run.stuckAt = idle ? run.stuckAt || now : 0;
          return idle && now - run.stuckAt > 25000 ? end('打不开游戏城的老虎机，已停止。') : wait('等您停手后再去转', 700);
        }
        run.away = from;
      }
      run.stuckAt ||= now;
      slots = machine();
      if (!slots.open) {
        if (now - run.stuckAt > 25000) return end('打不开游戏城的老虎机，已停止。');
        const tab = q('#screen-casino.active [data-cs-tab="slots"]');
        if (seen(tab)) tab.click();
        return wait('正在打开老虎机');
      }
    }
    run.here = true;
    run.stuckAt = 0;
    if (slots.auto?.getAttribute('aria-pressed') === 'true') return end('游戏自己的自动转打开了，全自动先停下。');
    if (slots.mult.disabled) {
      // 和玩家一样点一下转盘让它早点停；转盘没在转时，点它不会有任何作用
      if (run.spinAt) document.querySelector('#screen-casino .cs-reels')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
      run.spinAt ||= now;
      return now - run.spinAt > 30000 ? end('老虎机一直没有停下来，已停止。') : wait('');
    }
    run.spinAt = 0;
    if (run.look) {
      const { mult, stops } = run.look, shown = reels();
      run.look = null;
      const same = !shown || shown.join() === [...stops].join();
      if (!same) SpiderLog.note('casino', '图案和预测不一样', JSON.stringify({ mult, want: [...stops], shown }));
      if (!same) return end(`×${mult} 这一转停的图案和预测不一样，已停止。`);
      return over ? end(finished) : wait('', 620);
    }
    if (over) return end(finished);
    if (q('#modal-root.open')) return wait('游戏里有弹窗，关掉后接着转', 900);
    // 自动重挂在等页面：这一转已经完了，让它先用一会儿
    if (globalThis.SpiderPage.wanted('task')) {
      if (run.away) globalThis.SpiderPage.giveBack();
      Object.assign(run, { here: false, away: false, batch: 0, restUntil: now + 25000 });
      return wait('自动重挂要用一下交换页，弄完接着转');
    }
    if (run.away && run.batch >= BATCH && now - touched < AWAKE) {
      globalThis.SpiderPage.giveBack();
      Object.assign(run, { here: false, away: false, batch: 0, restUntil: now + REST });
      return wait('先还给您用，过一会儿再去转');
    }

    const { mult, spins, start } = at.step, unit = mult * BASE_BET;
    if (live.money < unit) return end(`钱不够了：再转一次 ×${mult} 要 ${yuan(unit)}，现在有 ${yuan(live.money)}。已转 ${count(at.done)} / ${count(at.count)} 次。`);
    const chosen = Number(/^×\s*(\d+)$/.exec(slots.mult.textContent.trim())?.[1]);
    if (chosen !== mult) {
      run.clicks = (run.clicks || 0) + 1;
      return run.clicks > 8 ? end(`没能换到 ×${mult}，已停止。`) : { state: at, fire: slots.mult, rest: 300 };
    }
    run.clicks = 0;
    const price = Number(slots.bet?.textContent.replace(/\D/g, ''));
    if (price && price !== unit) return end(`转一次的价钱和预测时不一样（现在 ${yuan(price)}），已停止。`);
    run.press = { mult, seq: Math.floor(live.sq[mult + 'x3'] || 0), at: now, before: { spins: live.spins, spent: live.spent, won: live.won } };
    return { state: at, note: '', fire: slots.start, rest: 420 };
  }
  // 停下时，把借来的页面还给玩家
  const leave = run => { if (run?.away) globalThis.SpiderPage?.giveBack(); };

  globalThis.SpiderSlotRun = { create, state, step, leave };
})();
