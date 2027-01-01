// 游戏「好友」页：今天谁还没送礼、上次什么时候送的；还能按送礼、徽章、游戏时间、多久没上线挑出好友，勾选后一起删掉。
// 游戏的规则：每天送一次，对方第二天（巴黎时间零点）收到，所以「明天会到」的就是今天送过的
(() => {
  'use strict';
  const FLAG = 'spiderFriendGiftEnabled', LOG = 'spiderFriendGiftV1', COND = 'spiderFriendCleanV1', ROW = '.fr-tile[data-fr-open]', HOUR = 36e5;
  const enabled = () => { try { return localStorage.getItem(FLAG) !== '0'; } catch { return true; } };
  const names = () => window.__SPIDER_ROAD_NS__ || null;
  const dayOf = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' });
  const clock = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const now = () => names()?.Game?.time?.() ?? Date.now(), today = () => dayOf.format(now());
  const daysAgo = day => Math.round((Date.parse(today()) - Date.parse(day)) / 864e5);
  function leftText() {
    const [h, m] = clock.format(now()).split(':').map(Number), left = 1440 - h * 60 - m;
    return left >= 60 ? Math.floor(left / 60) + ' 小时 ' + (left % 60) + ' 分' : left + ' 分钟';
  }
  let only = false, working = '', seenList = null, seenDay = '', asked = 0, log = null;

  /* 每位好友最近一次是哪天送的。游戏只告诉今天的，所以要自己一天天记下来 */
  function records(account) {
    if (log?.account !== account) {
      try { log = JSON.parse(localStorage.getItem(LOG)); } catch { log = null; }
      if (log?.account !== account) log = { account, since: today(), last: {} };
    }
    return log;
  }
  function watch() {
    const ns = names(), C = ns?.Cloud?.friends, who = ns?.Game?.S?.trainer;
    if (!C?.loaded || !who) return null;
    if (C.list !== seenList) { seenList = C.list; seenDay = today(); }
    const friends = C.list.filter(friend => friend.status === 'accepted'), book = records(who.since + ':' + who.id);
    let changed = false;
    // 名单是今天读到的，「明天会到」才是今天送的
    if (seenDay === today()) for (const friend of friends) if (friend.gsoon && book.last[friend.uid] !== seenDay) { book.last[friend.uid] = seenDay; changed = true; }
    for (const uid of Object.keys(book.last)) if (!C.list.some(friend => friend.uid === uid)) { delete book.last[uid]; changed = true; }
    if (changed || !localStorage.getItem(LOG)) try { localStorage.setItem(LOG, JSON.stringify(book)); } catch {}
    return { C, friends, book, fresh: seenDay === today() };
  }
  const lastText = (book, friend) => {
    const day = book.last[friend.uid];
    if (day) { const n = daysAgo(day); return '上次送：' + Number(day.slice(5, 7)) + '月' + Number(day.slice(8)) + '日' + (n > 0 ? '（' + n + ' 天前）' : ''); }
    // 有没拆的礼物，说明前几天送过
    return friend.gin ? '前几天送过，还没拆' : '从 ' + Number(book.since.slice(5, 7)) + '月' + Number(book.since.slice(8)) + '日 开始记，还没见送过';
  };
  // 刚加的好友，游戏规定过一阵才能删
  const lockedFor = (ns, friend) => friend.acc ? Math.max(0, friend.acc * 1000 + (ns.CONFIG.FRIENDS.KEEP_H || 0) * HOUR - now()) : 0;
  const nameOf = friend => String(friend.name || '好友').split('#')[0];
  // 点过绿心的名单，由 friend-pin.js 写在好友页上。还没写好时返回 null，谁都先不勾
  const hearts = () => { try { return new Set(JSON.parse(document.querySelector('#friends-root').dataset.spiderKin)); } catch { return null; } };

  const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; };
  const button = (text, className, click) => { const node = make('button', className, text); node.type = 'button'; node.onclick = event => { event.stopPropagation(); click(); }; return node; };

  /* ---------- 按条件挑出好友 ---------- */
  const DEFAULTS = { gift: true, badge: false, hoursOn: false, hours: 50, daysOn: false, days: 7, all: true };
  const whole = (value, fallback) => Math.min(99999, Math.max(1, Math.floor(Number(value)) || fallback));
  function readCond() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(COND)); } catch {}
    const next = { ...DEFAULTS, ...saved && typeof saved === 'object' ? saved : {} };
    return { gift: next.gift === true, badge: next.badge === true, hoursOn: next.hoursOn === true, daysOn: next.daysOn === true, all: next.all !== false, hours: whole(next.hours, 50), days: whole(next.days, 7) };
  }
  // 名片：游戏时间和徽章光泽在好友自己的名片里，一位一位读，游戏会记住半小时
  const cards = new Map(), known = friend => { const card = cards.get(friend.uid); return card && now() - card.at < (card.data ? 30 : 2) * 60000; };
  async function loadCards(friends, step, alive) {
    let done = 0;
    for (const friend of friends) {
      if (!alive()) return;
      if (!known(friend)) {
        const reply = await names().Cloud.friends.card(friend.uid).catch(() => null);
        cards.set(friend.uid, { at: now(), data: !reply?.error && reply?.data || null });
        await new Promise(resolve => setTimeout(resolve, 120));
      }
      step(++done);
    }
  }
  // 没擦过的徽章只会自己变暗，数值只有 59、24、0 三种；有别的数值就是最近擦过。
  // 两三周没再擦的会退回这三个数，看不出以前擦过，也算没擦
  function badgeOf(ns, card) {
    if (!card) return null;
    const from = ns.STORY.firstChapterOf?.('sinnoh') ?? 0;
    if ((Number(card.unlocked) || 0) < from) return { can: false };
    const values = (card.badges || []).map(name => Math.floor(Number(card.badgeShine?.[name] ?? 59)));
    return { can: values.length > 0, rubbed: values.some(value => ![59, 24, 0].includes(value)) };
  }
  // 每个条件的结果：true 符合，false 不符合，null 读不到
  function judge(ns, friend, cond) {
    const card = cards.get(friend.uid)?.data, hours = card && Number.isFinite(Number(card.stats?.playMs)) ? Number(card.stats.playMs) / HOUR : null, badge = badgeOf(ns, card), seen = Date.parse(friend.seen);
    const checks = [];
    if (cond.gift) checks.push(!friend.gsoon);
    if (cond.badge) checks.push(badge ? badge.can && !badge.rubbed : null);
    if (cond.hoursOn) checks.push(hours == null ? null : hours < cond.hours);
    if (cond.daysOn) checks.push(Number.isFinite(seen) ? now() - seen > cond.days * 24 * HOUR : null);
    return { hit: checks.length > 0 && (cond.all ? checks.every(check => check === true) : checks.includes(true)), hours, badge, seen, card };
  }
  const needCards = cond => cond.badge || cond.hoursOn;
  const chosen = cond => [cond.gift, cond.badge, cond.hoursOn, cond.daysOn].filter(Boolean).length;
  let cond = readCond(), loading = '';
  function rowsOf(ns, state) {
    const pinned = hearts();
    return state.friends.map(friend => ({ friend, lock: lockedFor(ns, friend), pin: !!pinned?.has(friend.uid), unsure: !pinned, ...judge(ns, friend, cond) }));
  }
  // 每位好友下面写的几样：送礼总写，别的在点了那个条件时才写
  function factsOf(book, row, all) {
    const { friend, hours, badge, seen } = row, days = Number.isFinite(seen) ? Math.floor((now() - seen) / 24 / HOUR) : null, list = [friend.gsoon ? '今天送了' : '今天没送 · ' + lastText(book, friend)];
    if ((all || cond.hoursOn) && hours != null) list.push('玩了 ' + (hours >= 10 ? Math.round(hours) : hours.toFixed(1).replace(/\.0$/, '')) + ' 小时');
    if ((all || cond.badge) && badge) list.push(badge.can ? badge.rubbed ? '徽章擦过' : '徽章没擦过' : '还没到能擦徽章的地区');
    if (needCards(cond) && !loading && !row.card) list.push('名片读不到');
    if (all && days != null) list.push(days ? days + ' 天没上线' : '今天上过线');
    return list.join(' · ');
  }
  // 点了徽章或游戏时间，就把还没看过的名片读一遍
  let reading = false;
  async function readCards(state) {
    if (reading || !needCards(cond) || state.friends.every(known)) return;
    reading = true;
    loading = `正在看每位好友的名片 0 / ${state.friends.length}…`;
    draw();
    try { await loadCards(state.friends, done => { loading = `正在看每位好友的名片 ${done} / ${state.friends.length}…`; const small = bar?.querySelector('.spider-fg-note'); if (small) small.textContent = loading; }, () => !!document.querySelector('#friends-root')?.offsetParent && enabled()); }
    finally { reading = false; loading = ''; }
    draw();
  }

  async function removeAll(uids, cond) {
    const ns = names(), C = ns.Cloud.friends;
    let done = 0, changed = 0, wrong = '';
    for (const uid of uids) {
      const friend = C.list.find(item => item.uid === uid && item.status === 'accepted');
      if (!friend) continue;
      if (!judge(ns, friend, cond).hit) { changed++; continue; }   // 刚刚送了礼之类，已经不符合了，留着
      working = `正在删除 ${done + 1} / ${uids.length}…`;
      draw();
      const reply = await C.remove(uid).catch(error => ({ error }));
      if (reply?.error) { wrong = '连不上服务器，先停在这里'; break; }
      done++;
      await new Promise(resolve => setTimeout(resolve, 400));
    }
    working = '';
    ns.UI.toast?.(`已删除 ${done} 位好友` + (changed ? `，${changed} 位刚刚不符合条件了，留着没删` : '') + (wrong ? '。' + wrong : ''));
    draw();
  }

  /* ---------- 删之前的名单 ---------- */
  async function choose() {
    const ns = names(), state = watch();
    if (!state || working || loading) return;
    const hits = rowsOf(ns, state).filter(row => row.hit).sort((a, b) => (state.book.last[a.friend.uid] || '').localeCompare(state.book.last[b.friend.uid] || '') || (a.seen || 0) - (b.seen || 0));
    if (!hits.length) return;
    // 默认全勾；绿心的要自己勾，刚加的游戏不让删
    const picked = new Set(hits.filter(row => !row.lock && !row.pin && !row.unsure).map(row => row.friend.uid)), used = { ...cond };
    const answer = ns.UI.modal({ className: 'dexcard-modal spider-fg-modal', body: '<div class="dc-head"><h2>删除这些好友？</h2></div><div data-fg-body></div>', actions: [{ label: '取消', cls: 'ghost', value: false }, { label: '删除', cls: 'danger', value: true }] });
    // 窗口要等上一个收起来才画出来
    let host = null;
    for (let i = 0; i < 40 && !(host = document.querySelector('#modal-root [data-fg-body]')); i++) await new Promise(resolve => setTimeout(resolve, 50));
    if (!host) return;
    const go = host.closest('#modal-root').querySelector('.modal-actions .danger'), list = make('div', 'spider-fg-pick'), free = hits.filter(row => !row.lock), boxes = [];
    host.append(make('p', 'fr-confirm', '点灭想留下的。删掉后要重新加，好感度也会重新算。' + (used.gift ? `今天还剩 ${leftText()}，没送礼的之后还可能送。` : '')), list);
    const all = make('label', 'spider-fg-all'), allBox = make('input');
    const show = () => { if (go) { go.textContent = `删除这 ${picked.size} 位`; go.disabled = !picked.size; } allBox.checked = free.length > 0 && picked.size === free.length; for (const box of boxes) box.checked = picked.has(box.dataset.uid); };
    allBox.type = 'checkbox';
    allBox.onchange = () => { for (const { friend } of free) if (allBox.checked) picked.add(friend.uid); else picked.delete(friend.uid); show(); };
    all.append(allBox, make('span', '', '全选'));
    list.append(all, ...hits.map(row => {
      const node = make('label'), box = make('input'), info = make('span');
      box.type = 'checkbox'; box.dataset.uid = row.friend.uid; box.disabled = row.lock > 0;
      box.onchange = () => { if (box.checked) picked.add(row.friend.uid); else picked.delete(row.friend.uid); show(); };
      boxes.push(box);
      info.append(make('b', '', nameOf(row.friend)), ...row.pin ? [make('i', '', '绿心')] : [], make('small', '', row.lock ? '刚加的，' + Math.ceil(row.lock / HOUR) + ' 小时后才能删' : factsOf(state.book, row, true)));
      node.append(box, info);
      return node;
    }));
    show();
    if (await answer === true && picked.size) await removeAll([...picked], used);
  }

  /* ---------- 好友页上的那一栏 ---------- */
  // 游戏一刷新名单就把整页重画，这一栏自己留着，画完再放回去，正在填的数字才不会丢
  let bar = null;
  function buildBar() {
    bar = make('div', 'fr-gifts spider-fg');
    const art = make('img'), info = make('span', 't'), side = make('span', 'fr-gifts-btns'), conds = make('div', 'spider-fg-conds'), mode = make('div', 'spider-fg-mode');
    art.src = 'assets/items/heart-mail.png'; art.alt = '';
    info.append(make('b', '', '清理好友'), make('small', 'spider-fg-note'));
    side.append(button('只看符合的', 'btn small outline spider-fg-only-btn', () => { only = !only; draw(); }), button('删除', 'btn small danger spider-fg-del', () => void choose()));
    const change = () => { try { localStorage.setItem(COND, JSON.stringify(cond)); } catch {} draw(); };
    const toggle = (key, before, field, after) => {
      const node = make('label', 'spider-fg-cond'), box = make('input');
      box.type = 'checkbox'; box.checked = cond[key];
      box.onchange = () => { cond[key] = box.checked; change(); };
      node.append(box, make('span', '', before));
      if (field) {
        const input = make('input');
        input.type = 'number'; input.min = 1; input.step = 1; input.inputMode = 'numeric'; input.value = cond[field]; input.setAttribute('aria-label', before + '多少' + after);
        // 填数字时顺手把这一条点亮
        input.onchange = () => { cond[field] = whole(input.value, DEFAULTS[field]); input.value = cond[field]; cond[key] = box.checked = true; change(); };
        node.append(input, make('span', '', after));
      }
      return node;
    };
    mode.append(...[['全部符合才算', true], ['符合一条就算', false]].map(([text, value]) => { const node = button(text, '', () => { cond.all = value; change(); }); node.dataset.all = value; return node; }));
    conds.append(toggle('gift', '今天没送礼'), toggle('badge', '徽章没擦过'), toggle('hoursOn', '游戏时间少于', 'hours', '小时'), toggle('daysOn', '超过', 'days', '天没上线'), mode);
    bar.append(art, info, side, conds);
  }

  function clear(root) {
    bar?.remove();
    root.querySelectorAll('.spider-fg-mark').forEach(node => node.remove());
    root.classList.remove('spider-fg-only');
  }
  function draw() {
    const root = document.querySelector('#friends-root');
    if (!root) return;
    const ns = names(), state = enabled() ? watch() : null, gifts = root.querySelector('.fr-gifts:not(.fr-lend):not(.spider-fg)');
    if (!state || !gifts || !state.friends.length || !root.offsetParent) { if (!state || !gifts) clear(root); return; }
    // 隔了一天没刷新的名单不能当今天的看，请游戏重新读一次
    if (!state.fresh && Date.now() - asked > 60000) { asked = Date.now(); void Promise.resolve(state.C.refresh()).catch(() => {}); }
    if (!bar) buildBar();
    if (bar.previousElementSibling !== gifts) { const focus = bar.contains(document.activeElement) ? document.activeElement : null; gifts.after(bar); focus?.focus?.({ preventScroll: true }); }
    const put = (node, text) => { if (node.textContent !== text) node.textContent = text; };
    const sent = state.friends.filter(friend => friend.gsoon).length, rows = state.fresh ? rowsOf(ns, state) : [], hits = rows.filter(row => row.hit), some = chosen(cond), byId = new Map(rows.map(row => [row.friend.uid, row]));
    put(bar.querySelector('.spider-fg-note'), working || loading || (!state.fresh ? '正在重新读取今天的名单…' : `今天没送礼 ${state.friends.length - sent} 人，送了 ${sent} 人，还剩 ${leftText()} · ` + (some ? `符合下面条件的 ${hits.length} 人` : '选一个条件，挑出想删的')));
    const onlyButton = bar.querySelector('.spider-fg-only-btn'), del = bar.querySelector('.spider-fg-del'), idle = !working && !loading && state.fresh;
    put(onlyButton, only ? '显示全部' : '只看符合的');
    put(del, hits.length ? `删除符合的 ${hits.length} 人` : '删除符合的');
    onlyButton.disabled = !idle || !hits.length && !only;
    del.disabled = !idle || !hits.length;
    const mode = bar.querySelector('.spider-fg-mode');
    mode.hidden = some < 2;
    for (const node of mode.children) node.setAttribute('aria-pressed', String(String(cond.all) === node.dataset.all));
    root.classList.toggle('spider-fg-only', only && some > 0 && !loading);
    for (const tile of root.querySelectorAll(ROW)) {
      const row = byId.get(tile.dataset.frOpen), meta = tile.querySelector('.fr-meta');
      let mark = tile.querySelector('.spider-fg-mark');
      if (!row || !meta) { mark?.remove(); continue; }
      if (!mark) meta.append(mark = make('span', 'spider-fg-mark'));
      put(mark, factsOf(state.book, row));
      mark.classList.toggle('is-sent', !!row.friend.gsoon);
      tile.classList.toggle('spider-fg-miss', !row.hit);
    }
    void readCards(state);
  }
  document.addEventListener('spider-friend-gift-change', () => { const root = document.querySelector('#friends-root'); if (root && !enabled()) clear(root); draw(); });
  // 不在好友页时也每隔一会儿记一下今天谁送了
  setInterval(() => { try { if (document.querySelector('#friends-root')?.offsetParent) draw(); } catch {} }, 700);
  setInterval(() => { try { if (enabled()) watch(); } catch {} }, 30000);
})();
