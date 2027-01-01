// 「自动重挂」：预计到期退回的交换（普通和异色），替玩家撤回再挂一次；打开「自动交换清单」后，有空的交换位就从清单里配一对挂上。
// 看挂单、算要不要重挂，在哪一页都行；只有撤回和挂单要用交换页：有活才借来，做完马上送回去。一次只处理一笔。
(() => {
  'use strict';

  const Model = SpiderTradeAutoModel, Link = SpiderTradeLink, List = SpiderTradeList;
  const SETTINGS_KEY = 'spiderTradeAuto';
  const LEDGER_KEY = 'spiderTradeAutoLedger';
  // 玩家刚点过页面时先不动手
  const QUIET_MS = 5000;
  // 清单里下一笔要挂什么，先给玩家看这么久
  const SHOW_MS = 7000;
  // 清单和配对结果隔这么久重新读一次
  const DESK_MS = 30000;
  // normal/shiny 处理哪种交换，uncommon/rare 稀有度，low 每次机会很低的也重挂；
  // direct 到期退回的直接重挂：不管稀有度、机会高低、还剩多久，所以打开后 COVERED 这几项都算选上
  const COVERED = ['uncommon', 'rare', 'low'];
  const CHOICES = ['normal', 'shiny', ...COVERED, 'direct'];
  // list 自动交换清单，budget 最多花费手续费，open 清单展开着
  const DEFAULTS = { on: false, limit: null, normal: true, shiny: true, uncommon: false, rare: false, low: false, direct: false, account: '', list: false, budget: null, open: false };

  let settings = { ...DEFAULTS };
  // 每个账号一份账本，内容见 trade-auto-model.js；另有 halted：停下的原因
  let ledgers = {}, checkedFeeDay = '';
  let loaded = false, live = null, busy = false;
  let step = '', hint = '', touchedAt = 0, nextAt = 0, editing = null;
  // desk 清单在游戏里的最新情况，choice 配对结果，shown 正在给玩家看的下一笔，skipped 玩家跳过的，misses 连续没挂上几次
  // planned 手选的加上按条件选出来的，配对用的就是它；eager 刚选好、等填了花费上限就自动开始
  let planned = null, eager = false;
  let desk = null, choice = null, deskAt = 0, shown = null, misses = 0, arrivedAt = 0;
  const skipped = new Set();
  let ui = null, root = null;

  const q = (selector, from = document) => from.querySelector(selector);
  const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
  const pause = () => sleep(700 + Math.random() * 700);
  const money = value => Math.round(value).toLocaleString('zh-CN');
  const clock = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const { pairOf, titleOf } = Model;
  const log = (text, detail) => globalThis.SpiderLog?.note(text.includes('清单') ? 'tradeList' : 'trade', text, detail && JSON.stringify(detail));

  // 清单挂出去的单也一起问：它们的精灵还在不在
  const look = uid => {
    const book = live && ledgers[live.account]?.list;
    return Link.ask({ uid, track: book ? [...Object.values(book.orders), ...book.posting ? [book.posting] : []].map(order => order.uid) : [] });
  };

  // ---------- 账本 ----------
  const ledger = () => {
    const own = ledgers[live.account] ||= { lost: 0, used: {} }, prev = own.feeDay;
    Model.openDay(own, Date.now());
    if (live.tabOwner && prev !== own.feeDay) {
      if (prev) { deskAt = 0; choice = null; }
      if (prev) log('北京时间 07:00，重挂损失和清单已花费清零', {day:own.feeDay});
      void saveLedger().catch(error => log('保存账期失败', error.message));
    }
    return own;
  };

  const saveSettings = change => {
    Object.assign(settings, change);
    return chrome.storage.local.set({ [SETTINGS_KEY]: settings });
  };
  const saveLedger = () => chrome.storage.local.set({ [LEDGER_KEY]: ledgers });

  async function settlePending(state = live) {
    const own = ledger(), pending = own.pending;
    if (!pending) return;
    const result = Model.settle(own, state);
    if (result === 'withdrawn') own.halted ||= '已撤回' + pending.name + '，但没有重新挂上。请手动挂单，再点「继续」。';
    log('这一笔的结果：' + ({ kept: '没有撤回', ended: '撤回前游戏已结算', relisted: '已重新挂上', withdrawn: '撤回后没有挂上' })[result],
      { paid: pending.paid, lost: own.lost, limit: settings.limit });
    await saveLedger();
  }

  const judge = (order, state = live) => {
    const own = ledger(), listed = own.list?.orders[order.id];
    return Model.decide(order, {
      ...settings, now: Date.now(), rule: state.rule, speeds: state.speeds, lost: own.lost, used: own.used[pairOf(order)] || 0,
      issue: Link.issues ? Link.issues[order.shiny ? 'shiny' : 'normal'] : '正在核对交换规则',
      room: listed ? Model.roomOf(own.list, settings.budget) : undefined,
    });
  };

  // 现在不能操作的原因；空字符串表示可以
  function pageBlocker() {
    if (!live) return '读不到游戏，请刷新页面';
    if (!live.tabOwner) return '请到正在使用的那个游戏页面操作';
    if (live.account !== settings.account) return '换了账号，请重新打开开关';
    if (!Link.issues) return '正在核对交换规则…';
    return Link.issues.normal && Link.issues.shiny;
  }

  function blocker() {
    if (!(settings.limit > 0)) return '先填「最多可损失手续费」';
    if (!settings.normal && !settings.shiny) return '「普通交换」和「异色交换」都没打开';
    return pageBlocker();
  }

  // ---------- 点按钮 ----------
  async function until(find, what, ms = 6000) {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
      const found = find();
      if (found) return found;
    }
    throw new Error(what);
  }

  const dialog = () => [...document.querySelectorAll('#modal-root.open .ot-dlg')].at(-1);
  const shownIn = (from, side) => Number(q('.ot-box.' + side + ' img[data-id]', from)?.dataset.id);
  const closeDialog = () => dialog()?.querySelector('.dc-x')?.click();

  async function openTab(key) {
    const tab = () => q('#trade-root .ot-tabs [data-ot-tab="' + key + '"]');
    if (tab()?.classList.contains('on')) return;
    (await until(tab, '交换页没有显示出来')).click();
    await until(() => tab()?.classList.contains('on'), '没能切换标签');
    await pause();
  }

  // same：清单里把看上去一样的几只都选上了，拿哪只都行
  async function chooseCell(picker, id, level, same) {
    const cells = [...picker.querySelectorAll('.ot-grid .ot-cell:not(.ot-wait)')].filter(cell =>
      Number(q('.ot-box img[data-id]', cell)?.dataset.id) === id &&
      (level === undefined || Number(/(\d+)\s*$/.exec(q('.ot-cell-l', cell)?.textContent || '')?.[1]) === level));
    if (!cells.length || cells.length > 1 && !same) throw new Error('列表里没找到要选的宝可梦');
    await pause();
    cells[0].click();
  }

  // 返回 true 表示已经撤回
  async function withdraw(order) {
    await openTab('mine');
    (await until(() => q('.ot-mine [data-wd="' + order.id + '"]'), '没找到这笔交换')).click();
    const ask = await until(() => dialog()?.querySelector('.btn.danger') && dialog(), '没有弹出撤回确认');
    if (shownIn(ask, 'give') !== order.species) throw new Error('撤回确认里的宝可梦不对');
    await pause();
    // 临点下去前全部重新核对一遍
    const state = look();
    const current = state?.orders.find(item => item.id === order.id);
    if (state) live = state;
    if (!settings.on || blocker() || !current || judge(current).action !== 'relist' || dialog() !== ask) {
      closeDialog();
      return false;
    }
    // 先记账再撤单：中途断电或关页面也不会少算
    Model.charge(ledger(), current);
    await saveLedger();
    log('撤回一笔', { shiny: current.shiny, tier: current.tier, demand: current.demand, wait: current.wait, paid: current.paid, lost: ledger().lost, limit: settings.limit });
    q('.btn.danger', ask).click();
    const after = await until(() => {
      const next = look();
      return next && !next.orders.some(item => item.id === order.id) && next;
    }, '没能撤回');
    if (Model.pendingState(after, ledger().pending) !== 'withdrawn') {
      await settlePending(after);
      return false;
    }
    return true;
  }

  // 挂出 order 这一只。twins 是清单里看上去一样、也可以拿出去的几只；listed 表示要记进清单的账
  async function post(order, { twins = [], listed = false } = {}) {
    // 必须是要挂的那一只在，而且没有别的看上去一样的，才去挂单
    const isBack = () => {
      const self = look(order.uid)?.self;
      if (self?.twins.some(uid => !twins.includes(uid))) throw new Error('多了一只看上去一样的，怕挂错');
      return self?.where === 'here';
    };
    await until(isBack, '它没有回来');
    await pause();
    // 「我的交换」里自己就有挂单的框，停在那里就不用切标签；没有才去「异色」或「普通」
    const mine = () => q('#trade-root .ot-tabs [data-ot-tab="mine"].on') && q('#trade-root .ot-mine .ot-box.give.add:not(:disabled)');
    const box = await until(mine, '', 1500).catch(() => null);
    if (box) box.click();
    else {
      await openTab(order.shiny ? '1' : '');
      (await until(() => q('#trade-root .ot-linkbox .ot-box.give.add:not(:disabled)'), '没有空的交换位')).click();
    }
    const own = await until(() => dialog()?.matches('.ot-pickdlg') && dialog(), '没有弹出选择窗口');
    // 窗口里的「异色」键和要挂的不一样，先点一下
    const kind = q('[data-shiny]', own);
    if (kind && (kind.getAttribute('aria-pressed') === 'true') !== !!order.shiny) {
      await pause();
      kind.click();
      await until(() => (q('[data-shiny]', own)?.getAttribute('aria-pressed') === 'true') === !!order.shiny, '选择窗口没能切到' + (order.shiny ? '异色' : '普通'));
    }
    if (!isBack()) throw new Error('它不见了');
    await chooseCell(own, order.species, order.level, twins.length > 0);
    const wanted = await until(() => dialog()?.matches('.ot-pickdlg') && dialog() !== own && dialog(), '没有弹出想要的种类');
    await chooseCell(wanted, order.want);
    const ask = await until(() => dialog() && !dialog().matches('.ot-pickdlg') && dialog(), '没有弹出发布确认');
    const go = q('.btn.primary', ask);
    if (shownIn(ask, 'give') !== order.species || shownIn(ask, 'get') !== order.want || !go || go.disabled) throw new Error('发布确认里的内容不对');
    // 游戏规定确认窗口出现 0.7 秒后才接受点击
    await sleep(1000);
    await pause();
    const state = look();
    if (!state?.tabOwner || state.account !== live.account || dialog() !== ask || !isBack()) throw new Error('页面有变化');
    const posting = { uid: order.uid, want: order.want, species: order.species, level: order.level, shiny: order.shiny, name: titleOf(order), paid: order.fee, known: state.orders.map(item => item.id) };
    if (listed) {
      // 先记账再发布：中途关页面，下次打开也对得上
      Model.bookOf(ledger()).posting = posting;
      await saveLedger();
    }
    go.click();
    live = await until(() => {
      const next = look();
      return next?.orders.some(item => Model.samePost(item, posting) && !item.sending) && next;
    }, '没有发布成功');
    if (listed) await settleList();
  }

  async function relist(order) {
    busy = true;
    SpiderPage.lock(ME, 90000);
    const title = titleOf(order);
    const show = text => { step = text; render(); };
    try {
      show('正在撤回' + title + '…');
      if (!await withdraw(order)) return;
      show('正在重新挂上' + title + '…');
      await post(order, { listed: !!ledger().list?.orders[order.id] });
      await settlePending();
      await sleep(500);
      await openTab('mine');
    } catch (error) {
      closeDialog();
      log('停下：' + error.message);
      live = look(order.uid) || live;
      // 存档已归别的页面管时不动账本，由那个页面接着结算
      if (live.tabOwner) {
        const own = ledger(), withdrawn = own.pending && Model.pendingState(live, own.pending) === 'withdrawn';
        own.halted = !withdrawn ? '已停下：' + error.message + '。'
          : '已撤回' + title + '，但没有重新挂上（' + error.message + '）。' +
            (live.self?.where === 'here' ? '它已回到您的队伍或电脑，请手动挂单' : '队伍和电脑里没找到它，请先检查') + '，再点「继续」。';
        await (own.pending ? settlePending() : saveLedger());
      }
    } finally {
      busy = false;
      SpiderPage.unlock(ME);
      step = '';
      nextAt = Date.now() + 4000 + Math.random() * 4000;
      render();
    }
  }

  const pageBusy = () => document.hidden || !!editing || Date.now() - touchedAt < QUIET_MS || Date.now() < nextAt ||
    !q('#screen-trade.active') || !!q('#modal-root.open, .rc-fx, dialog[open]');

  // ---------- 自动交换清单 ----------
  const myList = () => List.listOf(live.account);
  const book = () => Model.bookOf(ledger());

  async function stopList(text) {
    book().note = text;
    log('清单停下：' + text);
    await saveLedger();
    await saveSettings({ list: false });
  }

  // 清单挂出去的单有结果了：换到的打勾，拿出去的划掉
  async function settleList() {
    const own = ledger();
    if (!own.list || !live.tabOwner) return;
    const had = !!own.list.posting, events = Model.settleBook(own, live);
    if (!events.length && !had) return;
    deskAt = 0;
    for (const event of events) {
      log('清单的一笔：' + ({ done: '换到了', back: '到期退回', off: '已撤回' })[event.result], { shiny: event.shiny, paid: event.paid, spent: own.list.spent, budget: settings.budget });
      if (event.result !== 'done') continue;
      const list = myList(), goal = list.want.find(entry => entry.id === event.want && entry.shiny === event.shiny && !entry.done);
      // 按条件换到的记下来，不会反复换同一种
      if (!goal) list.had = [...(list.had || []).slice(-400), Model.goalKey({ id: event.want, shiny: event.shiny })];
      list.give = list.give.filter(entry => entry.uid !== event.uid);
      if (goal) goal.done = true;
      arrivedAt = Date.now();
      await List.save();
    }
    await saveLedger();
  }

  // 把条件换成现在符合的精灵和种类
  function planNow() {
    const list = myList(), giveRules = list.giveRules?.length, wantRules = list.wantRules?.length;
    if (!giveRules && !wantRules) return Model.expand(list, [], []);
    const box = giveRules ? (Link.ask({ cmd: 'box' })?.box || []).map(List.withKept) : [];
    const uids = Model.expand({ ...list, wantRules: [] }, box, []).give.map(entry => entry.uid);
    const reply = wantRules ? Link.ask({ cmd: 'dex', uids }) : null, now = Date.now();
    return Model.expand(list, box, (reply?.dex || []).map(item => ({ ...item, odds: item.pair?.checked ? Model.outlook(item.pair, reply.rule, reply.speeds, now).odds : null })));
  }

  function readDesk() {
    const list = planned = planNow();
    deskAt = Date.now();
    const reply = Link.ask({ cmd: 'desk', uids: list.give.map(entry => entry.uid), wants: list.want });
    if (!reply) return;
    desk = reply.desk;
    desk.gives = desk.gives.map(List.withKept);
    desk.goals.forEach(goal => { goal.done = !!list.want.find(entry => Model.goalKey(entry) === Model.goalKey(goal))?.done; });
    choice = Link.issues && Model.choosePair(desk, list, {
      rule: reply.rule, speeds: reply.speeds, now: Date.now(), issues: Link.issues, room: Model.roomOf(book(), settings.budget), skipped,
    });
  }

  // 清单用完了就停下并说明
  async function listState() {
    const list = myList(), open = Object.keys(book().orders).length, left = list.want.filter(entry => !entry.done).length;
    // 有条件的名单一直开着：以后有了符合的会接着换
    if (list.want.length && !left && !list.wantRules?.length) return stopList('想换来的都换到了，清单已停');
    if (!open && !list.giveRules?.length && !desk.gives.some(give => give.where !== 'gone')) return stopList('拿出去的已经换完，还有 ' + left + ' 种没换到，清单已停');
    // 手续费额度用尽只等待下个账期，不改动清单开关。
  }

  const roomText = () => '再挂一笔要 ' + money(choice.need) + '，会超过手续费上限，等北京时间早 7 点清零';
  const STOPS = { left: '今天的异色次数用完了，明天接着换', money: '金钱不够付手续费', rules: '游戏的交换规则变了，先不动', skip: '剩下的都跳过了，重新打开开关再试' };

  function listText() {
    if (!settings.list) return book().note || '';
    const stop = pageBlocker();
    if (stop) return stop;
    if (ledger().halted) return '先处理好上面那一笔，清单再接着挂';
    if (!choice || !desk) return '正在看清单…';
    if (desk.blocked) return desk.blocked + '，先不挂';
    if (!desk.free) return '交换位都占着，等有了结果再挂';
    if (choice.pick) return '';
    if (!desk.gives.length) return '现在没有符合条件、可以拿出去的精灵，有了自动接着换';
    if (!desk.goals.some(goal => !goal.done)) return '符合条件的种类现在都有了，图鉴更新后自动接着换';
    if (choice.stops.length) return choice.stops.map(key => key === 'room' ? roomText() : STOPS[key]).join('；');
    // 说清楚剩下的为什么挂不了：先看拿出去的，再看想换来的里最常见的原因
    const held = desk.gives.map(give => [give, choice.gives[give.uid]]).filter(([, why]) => why && why !== '挂着');
    const again = held.find(([give, why]) => give.name && why.includes('重新选')), ask = again ? titleOf(again[0]) + ' ' + again[1] : '';
    if (held.length && held.length === desk.gives.length) return '拿出去的 ' + held.length + ' 只都先不换' + (ask && '。' + ask);
    const reasons = Object.values(choice.goals).map(goal => goal.why).filter(why => why && why !== '挂着' && why !== '换到了');
    const common = [...new Set(reasons)].sort((a, b) => reasons.filter(why => why === b).length - reasons.filter(why => why === a).length)[0];
    return (common ? '剩下的先挂不了：' + common : '先等挂着的结果') + (ask && '。' + ask);
  }

  const pickKey = pick => pick.give.uid + '>' + Model.goalKey(pick.goal);

  async function postNext(pick) {
    busy = true;
    SpiderPage.lock(ME, 60000);
    step = '正在挂上' + titleOf(pick.give) + '…';
    render();
    try {
      const picked = new Set([...planned.give.map(entry => entry.uid), ...planned.pool]);
      await post({ ...pick.give, want: pick.goal.id }, { twins: pick.give.twins.filter(uid => picked.has(uid)), listed: true });
      misses = 0;
      log('清单挂上一笔', { shiny: pick.give.shiny, tier: pick.give.tier, demand: pick.demand, odds: Math.round(pick.odds * 100), paid: pick.give.fee, spent: book().spent, budget: settings.budget });
      await sleep(500);
      await openTab('mine');
    } catch (error) {
      closeDialog();
      live = look() || live;
      log('清单没挂上：' + error.message);
      await settleList();
      if (++misses >= 3) { misses = 0; await stopList('连续 3 次没挂上（' + error.message + '），清单已停'); }
    } finally {
      busy = false;
      SpiderPage.unlock(ME);
      step = '';
      shown = null;
      deskAt = 0;
      nextAt = Date.now() + 4000 + Math.random() * 4000;
      render();
    }
  }

  // 清单换到时游戏会放动画、弹出图鉴卡，要点一下才会继续结算。没人在操作时替玩家点掉
  function passArrival() {
    if (!settings.list || Date.now() - arrivedAt > 120000 || Date.now() - touchedAt < QUIET_MS || document.hidden) return;
    const effect = q('.rc-fx.tx-fx, .rc-fx.lk-evo'), cards = document.querySelectorAll('#modal-root.open .dexcard-modal:not(.ot-dlg)');
    // 只认「换到了」那张图鉴卡：别的窗口（精灵详情里的「进化」、存档冲突的提示）也只有一个金色按钮，不能替玩家点
    const card = !effect && cards.length === 1 && !cards[0].matches('.mon-modal') && q('.dc-hero.caught', cards[0]) ? cards[0] : null, seen = effect || card;
    if (!seen) return;
    seen.spiderSeenAt ||= Date.now();
    if (Date.now() - seen.spiderSeenAt < 6000) return;
    if (card) {
      const buttons = card.querySelectorAll('.modal-actions .btn');
      if (buttons.length === 1 && buttons[0].matches('.gold')) buttons[0].click();
    } else {
      const skip = q('.fx-skip:not(:disabled)', effect);
      if (skip) skip.click(); else effect.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
    }
  }

  // 不在交换页时隔多久看一次；要借页面时先等玩家停手 CALM_MS，一直没停也最多等 WAIT_MS
  const PEEK_MS = 10000, CALM_MS = 5000, WAIT_MS = 120000, STAY_MS = 12000, LEAVE_MS = 1500, ME = 'trade';
  let peekAt = 0, wantAt = 0, workedAt = 0, waiting = '', more = false;
  const onPage = () => !!q('#screen-trade.active');

  // 现在有没有要动手的：到期会退回的，或清单里能挂的下一对
  const nextRelist = () => settings.on && !blocker()
    ? live.orders.map(order => ({ order, ...judge(order) })).filter(item => item.action === 'relist').sort((a, b) => a.cost - b.cost)[0] : null;
  const nextPick = () => settings.list && !pageBlocker() && !desk?.blocked && desk?.free > 0 ? choice?.pick : null;

  // 有活要做才去交换页。玩家手上忙、别的任务正用着页面、战斗里有选择要处理时先等
  function goThere() {
    wantAt ||= Date.now();
    SpiderPage.want(ME);
    if (live.choosing) waiting = '战斗里有选择要处理，处理完再去';
    else if (SpiderPage.inUse(ME)) waiting = '别的任务正用着页面，等它用完';
    else if (SpiderPage.idle() < CALM_MS && Date.now() - wantAt < WAIT_MS) waiting = '等您停一下手，就去交换页';
    else if (!SpiderPage.borrow('trade', ME)) waiting = '等您关掉窗口或打完字，就去交换页';
    else { waiting = ''; wantAt = 0; workedAt = Date.now(); SpiderPage.want(''); return; }
    peekAt = Date.now() + 1000;
  }
  function leavePage() {
    if (busy || shown) workedAt = Date.now();
    else if (SpiderPage.mine(ME) && SpiderPage.here() === 'trade' && Date.now() - workedAt > (more ? STAY_MS : LEAVE_MS)) SpiderPage.giveBack(false, ME);
  }

  async function tick() {
    if (!loaded || busy) return;
    // 即使两个开关都关着，游戏页仍负责在北京时间早 7 点更新账本。
    const now = Date.now(), day = new Date(now + 3600000).toISOString().slice(0, 10);
    if (day !== checkedFeeDay && Object.keys(ledgers).length) {
      const owner = look();
      if (owner?.tabOwner) {
        checkedFeeDay = day;
        live = owner;
        const expired = Object.values(ledgers).filter(own => !own.feeDay || own.feeDay < day);
        if (expired.length) {
          for (const own of expired) Model.openDay(own, now);
          deskAt = 0; choice = null;
          await saveLedger();
          log('已核对早 7 点交换账期', {day});
          render();
        }
      }
    }
    if (document.hidden) return;
    const here = onPage();
    if (!here && (!settings.on && !settings.list || Date.now() < peekAt)) return;
    peekAt = Date.now() + PEEK_MS;
    live = look();
    if (!live) return render();
    if (live.tabOwner && ledger().pending) await settlePending();
    await settleList();
    if ((settings.on || settings.list) && live.account !== settings.account) {
      hint = '换了账号，自动重挂已关闭';
      if (settings.list) book().note = '换了账号，自动交换清单已关闭';
      await saveSettings({ on: false, list: false });
    }
    const listing = settings.list || here && settings.open;
    if (settings.on || listing) void Link.check(live.rule).then(render);
    if (listing && (Date.now() - deskAt >= DESK_MS || !choice && Link.issues) && !q('dialog[open]')) readDesk();
    if (settings.list && desk && choice && !pageBlocker()) await listState();
    if (here) passArrival();
    render();
    more = !ledger().halted && live.tabOwner && !!(nextRelist() || nextPick());
    if (!here) {
      if (more) return goThere();
      waiting = ''; wantAt = 0; SpiderPage.want('');
      return;
    }
    waiting = ''; wantAt = 0;
    if (ledger().halted || !live.open) return;
    if (settings.on && !blocker() && !pageBusy() && await relistNext()) return;
    const pick = nextPick();
    if (!pick) { shown = null; return render(); }
    if (shown?.key !== pickKey(pick)) shown = { key: pickKey(pick), at: Date.now() };
    render();
    // 挂之前重新读一次，情况变了就换一对重新给玩家看。借来的页面没人在等着看，少停一会儿
    if (pageBusy() || Date.now() - shown.at < (SpiderPage.mine(ME) ? 2500 : SHOW_MS)) return;
    readDesk();
    if (desk.free > 0 && choice?.pick && pickKey(choice.pick) === shown.key) await postNext(choice.pick);
  }

  async function relistNext() {
    // 有几笔要重挂时，先处理平均花费最少的
    const next = nextRelist();
    if (!next) return false;
    await relist(next.order);
    deskAt = 0;
    return true;
  }

  // ---------- 界面 ----------
  const CHOICE_NAMES = { normal: '普通交换', shiny: '异色交换', uncommon: '少见', rare: '稀有', low: '机会低也重挂', direct: '到期退回的直接重挂' };
  const CHOICE_TIPS = { direct: '显示「预计到期退回」的，不管稀有度、机会高低、还剩多久，马上撤回再挂。等到期会退还手续费，提前撤回不退：每重挂一次多花一笔手续费，计入「最多可损失手续费」，到上限就停。不限次数，没人想要的不重挂' };
  const chip = name => `<label${CHOICE_TIPS[name] ? ` title="${CHOICE_TIPS[name]}"` : ''}><input id="spider-trade-auto-${name}" type="checkbox" role="switch">${CHOICE_NAMES[name]}</label>`;

  function build() {
    const box = document.createElement('section');
    box.id = 'spider-trade-auto';
    box.innerHTML = `
      <label class="spider-ta-main"><input id="spider-trade-auto-on" type="checkbox" role="switch"><b>自动重挂</b></label>
      <label>每日最多损失（早 7 点清零）<input id="spider-trade-auto-limit" type="text" inputmode="numeric" autocomplete="off" placeholder="必填"></label>
      <span class="spider-ta-group">${['normal', 'shiny'].map(chip).join('')}</span>
      <span class="spider-ta-group">${COVERED.map(chip).join('')}</span>
      <span class="spider-ta-group">${chip('direct')}</span>
      <span class="spider-ta-lost"><span id="spider-trade-auto-lost"></span><button id="spider-trade-auto-reset" type="button">清零</button></span>
      <p id="spider-trade-auto-status" role="status"></p>
      <button id="spider-trade-auto-resume" type="button" hidden>继续</button>
      <div class="spider-tl">
        <label class="spider-ta-main"><input id="spider-trade-list-on" type="checkbox" role="switch"><b>自动交换清单</b></label>
        <label>每日最多花费（早 7 点清零）<input id="spider-trade-list-budget" type="text" inputmode="numeric" autocomplete="off" placeholder="必填"></label>
        <span class="spider-ta-lost"><span id="spider-trade-list-spent"></span><button id="spider-trade-list-reset" type="button">清零</button></span>
        <button id="spider-trade-list-fold" type="button"></button>
        <div id="spider-trade-list-next" hidden><img alt=""><i>→</i><img alt=""><span></span><button id="spider-trade-list-skip" type="button">跳过</button></div>
        <p id="spider-trade-list-status" role="status"></p>
      </div>`;
    ui = { box, names: List.create({ account: () => live?.account, busy: () => busy, changed: listChanged, redraw: render }) };
    q('#spider-trade-list-fold', box).after(ui.names.body);
    for (const name of ['on', 'budget', 'spent', 'reset', 'fold', 'next', 'skip', 'status']) ui['list_' + name] = q('#spider-trade-list-' + name, box);
    for (const name of ['on', 'limit', ...CHOICES, 'lost', 'reset', 'status', 'resume']) ui[name] = q('#spider-trade-auto-' + name, box);
    ui.on.onchange = () => toggle(ui.on.checked);
    for (const name of CHOICES) ui[name].onchange = () => {
      void saveSettings({ [name]: ui[name].checked });
      if (name === 'direct') hint = !settings.direct || settings.on ? '' : settings.limit > 0 ? '再打开「自动重挂」就开始' : '先填「最多可损失手续费」，再打开「自动重挂」';
      render();
    };
    FIELDS.limit.input = ui.limit;
    FIELDS.budget.input = ui.list_budget;
    for (const [name, { input }] of Object.entries(FIELDS)) {
      input.onfocus = () => { editing = name; };
      // 游戏重画交换页会把输入框一起拿掉，光标随后由 render 放回来，这不算玩家离开输入框
      input.onblur = () => setTimeout(() => {
        if (document.activeElement === input && document.hasFocus()) return;
        if (editing === name) editing = null;
        commitField(name);
      });
      input.onkeydown = event => { if (event.key === 'Enter') input.blur(); };
    }
    ui.list_on.onchange = () => toggleList(ui.list_on.checked);
    ui.list_fold.onclick = () => { deskAt = 0; if (!settings.open && live) readDesk(); void saveSettings({ open: !settings.open }); render(); };
    ui.list_skip.onclick = () => { if (shown && !busy) { skipped.add(shown.key); shown = null; readDesk(); render(); } };
    ui.list_reset.onclick = () => {
      if (!live?.tabOwner || busy) return;
      log('清单花费清零', { spent: book().spent });
      book().spent = 0;
      deskAt = 0;
      void saveLedger();
      render();
    };
    ui.reset.onclick = () => {
      if (!live?.tabOwner || busy) return;
      log('已损失和次数清零', { lost: ledger().lost, used: { ...ledger().used } });
      Object.assign(ledger(), { lost: 0, used: {} });
      void saveLedger();
      render();
    };
    ui.resume.onclick = () => {
      if (!live?.tabOwner || busy) return;
      delete ledger().halted;
      void saveLedger();
      render();
    };
  }

  // 两个必填的上限，各管一个开关
  const FIELDS = {
    limit: { gate: 'on', name: '自动重挂', say: text => { hint = text; } },
    budget: { gate: 'list', name: '自动交换清单', say: text => { if (live) { book().note = text; void saveLedger(); } } },
  };

  function commitField(name) {
    const { gate, input, say, name: title } = FIELDS[name], text = input.value.replace(/[\s,，]/g, '');
    const value = /^\d{1,12}$/.test(text) && Number(text) > 0 ? Number(text) : null;
    if (value === settings[name] && value) return render();
    say(value ? '' : settings[gate] ? '没有填上限，' + title + '已关闭' : text ? '上限要填大于 0 的整数' : '');
    deskAt = 0;
    void saveSettings({ [name]: value, ...value ? {} : { [gate]: false } });
    if (name === 'budget' && value && eager && live && listReady()) return toggleList(true);
    render();
  }

  // 名单改过：马上重新配对
  function listChanged(added) {
    skipped.clear();
    if (live) { delete book().note; readDesk(); }
    // 选好就自动开始；还没填花费上限时，填上马上开始
    if (added && live && !settings.list && listReady()) {
      eager = !(settings.budget > 0);
      if (!eager) return toggleList(true);
      book().note = '选好了。填上「最多花费手续费」就自动开始换';
      void saveSettings({ open: true });
    }
    render();
  }
  const listReady = () => {
    const list = myList();
    return !!((list.give.length || list.giveRules?.length) && (list.want.some(entry => !entry.done) || list.wantRules?.length));
  };

  function toggleList(on) {
    live = look() || live;
    if (!live) return render();
    eager = false;
    const list = myList(), refuse = !on ? '' : !(settings.budget > 0) ? '先填「最多花费手续费」，再打开开关'
      : !listReady() ? '先选好拿出去的精灵和想换来的种类' : '';
    book().note = refuse;
    void saveLedger();
    if (!refuse) {
      skipped.clear();
      misses = deskAt = 0;
      void saveSettings(on ? { list: true, account: live.account } : { list: false });
      log('清单' + (on ? '打开' : '关闭'), { give: list.give.length, want: list.want.length, budget: settings.budget });
    } else void saveSettings({ open: true });
    render();
  }

  function toggle(on) {
    hint = '';
    live = look() || live;
    if (on && !(settings.limit > 0)) hint = '先填「最多可损失手续费」，再打开开关';
    else if (on && !live) hint = '读不到游戏，请刷新页面';
    else {
      void saveSettings(on ? { on, account: live.account } : { on });
      log(on ? '打开' : '关闭', { ...settings, account: undefined });
    }
    render();
  }

  // 总览的「后台任务」用
  const hooks = globalThis.SpiderTaskHooks ||= {};
  hooks.trade = {
    name: '自动重挂', background: true,
    state: () => ({ on: settings.on, note: !settings.on ? hint || (settings.limit > 0 ? '预计到期退回的自动撤回再挂' : '先到交换页填「最多可损失手续费」') : live && ledger().halted || (busy ? step : waiting) || (live ? '挂着 ' + live.orders.length + ' 笔，' + (fullCount ? fullCount + ' 笔今天重挂满次数了，等退回' : '会到期退回的自动重挂') : '正在读取') }),
    set(on) { toggle(on); return settings.on === on ? '' : hint; },
  };
  hooks.tradeList = {
    name: '自动交换清单', background: true,
    state() {
      const own = live && book();
      return { on: settings.list, note: own?.note || (settings.list ? '花了 ' + money(own?.spent || 0) + ' / 上限 ' + money(settings.budget || 0) : settings.budget > 0 ? '按清单自动挂新的单' : '先到交换页选好，再填「最多花费手续费」') };
    },
    set(on) { toggleList(on); return settings.list === on ? '' : live ? book().note || '' : '读不到游戏，请刷新页面'; },
  };

  function put(node, text) {
    if (node.textContent !== text) node.textContent = text;
  }

  function lineOf(result) {
    const at = result.kind === 'match' ? '预计 ' + clock.format(result.at) + ' 成交 · '
      : result.kind === 'return' ? '预计 ' + clock.format(result.at) + ' 退回 · ' : '';
    return at + result.why;
  }

  let fullCount = 0;
  function statusText(results) {
    fullCount = 0;
    const halted = live && ledger().halted;
    if (halted) return halted;
    if (busy) return step;
    if (!settings.on) return hint;
    const stop = blocker();
    if (stop) return stop;
    const count = results.filter(result => result.action === 'relist').length;
    if (count) return count + ' 笔将重挂，马上自动处理';
    if (results.some(result => result.overLimit)) return '再撤会超过上限，改为等免费退回';
    const full = fullCount = results.filter(result => result.full).length;
    if (full) return '有 ' + full + ' 笔今天重挂满次数了，等免费退回。想接着挂，打开「到期退回的直接重挂」，或者点「清零」';
    return '运行中，没有要重挂的交换' + (settings.direct ? '。到期退回的会马上重挂，每次多花一笔手续费' : '');
  }

  function render() {
    if (!root?.isConnected) return;
    if (!ui) build();
    const own = live && ledger(), results = [];
    // 平时只放在「我的交换」里；正在操作或停下时，换到别的标签也要看得见
    const mine = q(':scope > .ot-mine', root);
    const place = mine || ((busy || own?.halted) && q(':scope > .ot-linkbox, :scope > .ot-boardwrap', root));
    if (!place) return ui.box.remove();
    if (ui.box.nextElementSibling !== place) place.before(ui.box);
    const field = editing && FIELDS[editing].input;
    if (field && document.activeElement !== field) {
      field.focus({ preventScroll: true });
      field.setSelectionRange(field.value.length, field.value.length);
    }

    ui.box.dataset.state = own?.halted ? 'halted' : settings.on ? 'on' : 'off';
    ui.on.checked = settings.on;
    for (const name of CHOICES) ui[name].checked = settings[name] || settings.direct && COVERED.includes(name);
    for (const name of COVERED) ui[name].disabled = settings.direct;
    for (const [name, { input }] of Object.entries(FIELDS)) if (editing !== name) input.value = settings[name] ?? '';
    put(ui.lost, '已损失 ' + money(own?.lost || 0) + ' / 上限 ' + (settings.limit > 0 ? money(settings.limit) : '未填'));
    ui.reset.disabled = busy || !own?.lost || !live.tabOwner;
    ui.resume.hidden = !own?.halted;

    for (const button of mine?.querySelectorAll('[data-wd]') || []) {
      const link = button.closest('.ot-link'), order = live?.orders.find(item => item.id === button.dataset.wd);
      let line = q('.spider-trade-auto-line', link);
      if (!settings.on || !order) { line?.remove(); continue; }
      if (!line) {
        line = document.createElement('div');
        line.className = 'spider-trade-auto-line';
        link.append(line);
      }
      const result = judge(order);
      results.push(result);
      line.dataset.state = result.impossible ? 'impossible' : result.action;
      put(line, lineOf(result));
    }
    put(ui.status, statusText(results));
    renderList();
  }

  const spanText = minutes => minutes >= 90 ? (minutes / 60).toFixed(1).replace('.0', '') + ' 小时' : Math.max(1, Math.round(minutes)) + ' 分钟';

  function renderList() {
    const list = live ? myList() : { give: [], want: [] }, spent = live ? book() : { spent: 0, orders: {} }, held = Model.heldOf(spent);
    ui.list_on.checked = settings.list;
    put(ui.list_spent, '已花 ' + money(spent.spent) + (held ? '（挂着的另有 ' + money(held) + '）' : '') + ' / 上限 ' + (settings.budget > 0 ? money(settings.budget) : '未填'));
    ui.list_reset.disabled = busy || !spent.spent || !live?.tabOwner;
    ui.names.body.hidden = !settings.open;
    put(ui.list_fold, settings.open ? '收起名单' : list.giveRules?.length || list.wantRules?.length ? '名单：能拿出 ' + ((planned?.found.give ?? 0) + list.give.length) + ' 只，想换 ' + ((planned?.found.want ?? 0) + list.want.filter(entry => !entry.done).length) + ' 种' : list.give.length || list.want.length ? '名单：拿出 ' + list.give.length + ' 只，想换 ' + list.want.filter(entry => !entry.done).length + ' 种' : '选精灵和种类');
    ui.list_fold.setAttribute('aria-expanded', settings.open);
    if (settings.open && live) ui.names.render(live.account, desk, choice, planned?.found);
    const pick = shown && !busy && settings.list ? choice?.pick : null;
    ui.list_next.hidden = !pick;
    if (pick) {
      const [from, to] = ui.list_next.querySelectorAll('img');
      for (const [image, src] of [[from, pick.give.img], [to, pick.goal.img]]) if (image.getAttribute('src') !== src) image.src = src;
      put(q('span', ui.list_next), '拿' + titleOf(pick.give) + ' 换' + (pick.goal.shiny ? '异色' : '') + pick.goal.name + '：' + Model.DEMANDS[pick.demand] + '，每次约 ' +
        Math.round(pick.odds * 100) + '% 换到，约 ' + spanText(pick.minutes) + '，手续费 ' + money(pick.give.fee));
    }
    put(ui.list_status, pick || busy ? '' : listText());
  }

  const redraw = new MutationObserver(render);
  function follow() {
    const found = q('#trade-root');
    if (found === root) return;
    root = found;
    redraw.disconnect();
    if (root) redraw.observe(root, { childList: true });
  }

  async function start() {
    const saved = await chrome.storage.local.get([SETTINGS_KEY, LEDGER_KEY, ...List.keys]);
    List.load(saved);
    settings = { ...DEFAULTS, ...saved[SETTINGS_KEY] };
    ledgers = saved[LEDGER_KEY] || {};
    loaded = true;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes[SETTINGS_KEY]) {
        settings = { ...DEFAULTS, ...changes[SETTINGS_KEY].newValue };
        deskAt = 0;
      }
      // 账本只由正在使用的页面改写，其他页面跟着更新
      if (changes[LEDGER_KEY] && !live?.tabOwner) ledgers = changes[LEDGER_KEY].newValue || {};
      // 「全部停止」：正在进行的一笔做完，之后不再动
      if (changes.spiderStopAllTasksAt?.newValue && (settings.on || settings.list)) {
        hint = '已全部停止';
        void saveSettings({ on: false, list: false });
        render();
      }
    });
    for (const type of ['pointerdown', 'keydown']) {
      document.addEventListener(type, event => { if (event.isTrusted) touchedAt = Date.now(); }, true);
    }
    let running = false;
    setInterval(async () => {
      follow();
      if (running) return;
      running = true;
      try { await tick(); } catch (error) { log('出错：' + error?.message); } finally { running = false; leavePage(); }
    }, 1000);
  }

  start().catch(() => {});
})();
