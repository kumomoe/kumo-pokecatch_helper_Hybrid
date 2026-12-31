// 自动任务和玩家共用一个游戏页面：能在后台做的不换页；非用某一页不可时借过来，做完送回玩家原来那页
(() => {
  'use strict';
  const QUIET = 2500, PATIENCE = 12000;
  let touched = 0, home = null, shown = '', asked = 0, seq = 0;
  // 页面同一时间只给一个任务用：owner 正借着的，usedAt 它上次动页面的时间；guard 有人正做到一半，别的都先等
  let owner = '', usedAt = 0, guard = null, wish = null;
  const HOLD = 4000, guarded = who => !!guard && guard.who !== who && Date.now() < guard.until;
  const mark = who => { owner = who; usedAt = Date.now(); };

  // 仓库、图鉴、背包、地下通道这几页不带「当前页」的记号，要问游戏；认不出来的话，借走以后就送不回去
  const here = () => document.querySelector('.screen.active')?.id.slice(7) || ask('where').id || '';
  // 插件自己的点击不是真人操作，isTrusted 为假
  for (const type of ['pointerdown', 'keydown', 'wheel', 'touchmove']) {
    window.addEventListener(type, event => { if (event.isTrusted) touched = Date.now(); }, { capture: true, passive: true });
  }
  const typing = () => !!document.activeElement?.closest?.('input:not([type=checkbox],[type=radio],[type=range]),textarea,[contenteditable=true]');
  const dialog = () => !!document.querySelector('#modal-root.open, .dexcard-modal, dialog[open]');
  const busy = () => Date.now() - touched < QUIET || typing() || dialog();

  function ask(cmd, args) {
    const rid = ++seq;
    let reply = { why: '游戏没有回应，请刷新游戏页' };
    const receive = event => { const data = JSON.parse(event.detail); if (data.rid === rid) reply = data; };
    document.addEventListener('spider-page-result', receive);
    try { document.dispatchEvent(new CustomEvent('spider-page-request', { detail: JSON.stringify({ ...args, rid, cmd }) })); }
    finally { document.removeEventListener('spider-page-result', receive); }
    return reply;
  }
  function show(id) {
    ask('show', { id });
    shown = here();
    return shown === id;
  }

  globalThis.SpiderPage = {
    here, busy,
    // 玩家停手多久了；正被别的任务借着时不换页
    idle: () => Date.now() - touched,
    show: id => !home && !guarded('') && show(id),
    get away() { return !!home; },
    // 别的任务正用着页面
    inUse: who => guarded(who) || owner !== who && !!owner && (!!home || Date.now() - usedAt < HOLD),
    mine: who => !!home && owner === who,
    // 不借页也在点页面的任务，点的时候说一声
    mark(who = 'task') { if (!home || owner === who) mark(who); },
    // 做到一半不能被打断的，先占住；最多占到 ms 为止，免得出错后一直占着
    lock(who, ms) { guard = { who, until: Date.now() + ms }; },
    unlock(who) { if (guard?.who === who) guard = null; },
    get locked() { return guarded(''); },
    // 排队等着用页面的。长时间占着页面的任务看到有人等，做完手上这一下就让一让
    want(who) { wish = who ? { who, at: Date.now() } : null; },
    wanted: who => !!wish && wish.who !== who && Date.now() - wish.at < 5000,
    // 进入或重开一章，页面不动。返回空表示成功，否则是原因
    enter: (ch, restart) => ask('enter', { ch, restart: !!restart }).why || '',
    // 借用一页。返回 true 才能动手；玩家正忙时先等，最多等十几秒
    borrow(id, who = 'task') {
      if (guarded(who)) return false;
      const now = here();
      // 玩家自己就在这一页：等手停下来再用
      if (now === id && !home && (typing() || Date.now() - touched < QUIET)) return false;
      if (now === id) { if (home) shown = id; asked = 0; mark(who); return true; }
      // 借用途中玩家自己又点去了别处：以后送回新的那页
      if (home && now !== shown) home = null;
      if (busy()) {
        asked ||= Date.now();
        // 正在打字或开着窗口就一直等，不抢
        if (typing() || dialog() || Date.now() - asked < PATIENCE) return false;
      }
      asked = 0;
      // 待机画面盖着时，切页不会生效
      document.querySelector('.sleep-fx')?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
      home ||= { id: now, y: scrollY };
      mark(who);
      return show(id);
    },
    // moved：游戏自己又跳了一次（开打后跳到战斗页），不是玩家点的
    giveBack(moved, who = 'task') {
      // 别人借的页面不替它还
      if (home && owner !== who || guarded(who)) return;
      owner = '';
      if (moved) shown = here();
      const back = home;
      home = null;
      asked = 0;
      if (!back || !back.id || here() !== shown || back.id === shown) return;
      show(back.id);
      scrollTo({ top: back.y, behavior: 'instant' });
    },
  };
})();
