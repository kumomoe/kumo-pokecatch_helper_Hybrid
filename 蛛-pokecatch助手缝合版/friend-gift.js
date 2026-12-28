// 游戏「好友」页：今天谁还没送礼、上次什么时候送的，可以勾选后一起删掉。
// 游戏的规则：每天送一次，对方第二天（巴黎时间零点）收到，所以「明天会到」的就是今天送过的
(() => {
  'use strict';
  const FLAG = 'spiderFriendGiftEnabled', LOG = 'spiderFriendGiftV1', ROW = '.fr-tile[data-fr-open]', HOUR = 36e5;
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
  const hearts = () => new Set([...document.querySelectorAll('#friends-root ' + ROW)].filter(row => row.querySelector('.spider-friend-pin[aria-pressed=true]')).map(row => row.dataset.frOpen));

  const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; };
  const button = (text, className, click) => { const node = make('button', className, text); node.type = 'button'; node.onclick = event => { event.stopPropagation(); click(); }; return node; };

  async function removeAll(uids) {
    const ns = names(), C = ns.Cloud.friends;
    let done = 0, sent = 0, wrong = '';
    for (const uid of uids) {
      const friend = C.list.find(item => item.uid === uid && item.status === 'accepted');
      if (!friend) continue;
      if (friend.gsoon) { sent++; continue; }   // 刚刚送来了，留着
      working = `正在删除 ${done + 1} / ${uids.length}…`;
      draw();
      const reply = await C.remove(uid).catch(error => ({ error }));
      if (reply?.error) { wrong = '连不上服务器，先停在这里'; break; }
      done++;
      await new Promise(resolve => setTimeout(resolve, 400));
    }
    working = '';
    ns.UI.toast?.(`已删除 ${done} 位好友` + (sent ? `，${sent} 位刚送了礼，留着没删` : '') + (wrong ? '。' + wrong : ''));
    draw();
  }
  async function choose() {
    const ns = names(), state = watch();
    if (!state || working) return;
    const pinned = hearts(), rows = state.friends.filter(friend => !friend.gsoon).map(friend => ({ friend, lock: lockedFor(ns, friend), pin: pinned.has(friend.uid) }))
      .sort((a, b) => (state.book.last[a.friend.uid] || '').localeCompare(state.book.last[b.friend.uid] || '') || (Date.parse(a.friend.seen) || 0) - (Date.parse(b.friend.seen) || 0));
    const picked = new Set(rows.filter(row => !row.lock && !row.pin).map(row => row.friend.uid)), esc = ns.UI.esc;
    const body = `<div class="dc-head"><h2>删除今天没送礼的好友</h2></div><p class="fr-confirm">点灭想留下的。今天还剩 ${esc(leftText())}，他们之后还可能送。删掉后要重新加，好感度也会重新算。</p>
      <div class="spider-fg-pick"><label class="spider-fg-all"><input type="checkbox" data-all checked><span>全选</span></label>${rows.map(({ friend, lock, pin }) => `<label><input type="checkbox" data-uid="${esc(friend.uid)}"${lock ? ' disabled' : pin ? '' : ' checked'}><span><b>${esc(nameOf(friend))}</b>${pin ? '<i>绿心</i>' : ''}<small>${esc(lock ? '刚加的，' + Math.ceil(lock / HOUR) + ' 小时后才能删' : lastText(state.book, friend))}</small></span></label>`).join('')}</div>`;
    const answer = ns.UI.modal({ className: 'dexcard-modal spider-fg-modal', body, actions: [{ label: '取消', cls: 'ghost', value: false }, { label: '删除', cls: 'danger', value: true }] });
    // 窗口要等上一个收起来才画出来
    let root = null;
    for (let i = 0; i < 40 && !(root = document.querySelector('#modal-root [data-all]')?.closest('#modal-root')); i++) await new Promise(resolve => setTimeout(resolve, 50));
    if (!root) return;
    const boxes = [...root.querySelectorAll('[data-uid]')], all = root.querySelector('[data-all]'), go = root.querySelector('.modal-actions .danger');
    const show = () => { if (go) { go.textContent = `删除这 ${picked.size} 位`; go.disabled = !picked.size; } all.checked = boxes.every(box => box.disabled || box.checked); };
    for (const box of boxes) box.onchange = () => { if (box.checked) picked.add(box.dataset.uid); else picked.delete(box.dataset.uid); show(); };
    all.onchange = () => { for (const box of boxes) if (!box.disabled) { box.checked = all.checked; if (all.checked) picked.add(box.dataset.uid); else picked.delete(box.dataset.uid); } show(); };
    show();
    if (await answer === true && picked.size) await removeAll([...picked]);
  }

  function clear(root) {
    root.querySelector('.spider-fg')?.remove();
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
    const missing = state.fresh ? state.friends.filter(friend => !friend.gsoon) : [], byId = new Map(state.friends.map(friend => [friend.uid, friend]));
    const text = working || (!state.fresh ? '正在重新读取今天的名单…' : (missing.length ? `没送 ${missing.length} 人 · 送了 ${state.friends.length - missing.length} 人` : `${state.friends.length} 人都送了`) + ` · 今天还剩 ${leftText()}`);
    let bar = root.querySelector('.spider-fg');
    if (!bar) {
      bar = make('div', 'fr-gifts spider-fg');
      const art = make('img'), info = make('span', 't');
      art.src = 'assets/items/heart-mail.png'; art.alt = '';
      info.append(make('b', '', '今天谁没送礼'), make('small'));
      const side = make('span', 'fr-gifts-btns');
      side.append(button('只看没送的', 'btn small outline spider-fg-only-btn', () => { only = !only; draw(); }), button('删除没送的', 'btn small danger spider-fg-del', () => void choose()));
      bar.append(art, info, side);
      gifts.after(bar);
    }
    const small = bar.querySelector('small'), onlyButton = bar.querySelector('.spider-fg-only-btn'), del = bar.querySelector('.spider-fg-del');
    if (small.textContent !== text) small.textContent = text;
    onlyButton.textContent = only ? '显示全部' : '只看没送的';
    onlyButton.disabled = del.disabled = !!working || !missing.length;
    root.classList.toggle('spider-fg-only', only && missing.length > 0);
    for (const row of root.querySelectorAll(ROW)) {
      const friend = byId.get(row.dataset.frOpen), meta = row.querySelector('.fr-meta');
      let mark = row.querySelector('.spider-fg-mark');
      if (!friend || !meta || !state.fresh) { mark?.remove(); continue; }
      if (!mark) meta.append(mark = make('span', 'spider-fg-mark'));
      const sent = !!friend.gsoon, label = sent ? '今天送了' : '今天没送 · ' + lastText(state.book, friend);
      if (mark.textContent !== label) mark.textContent = label;
      mark.classList.toggle('is-sent', sent);
      row.classList.toggle('spider-fg-sent', sent);
    }
  }
  document.addEventListener('spider-friend-gift-change', () => { const root = document.querySelector('#friends-root'); if (root && !enabled()) clear(root); draw(); });
  // 不在好友页时也每隔一会儿记一下今天谁送了
  setInterval(() => { try { if (document.querySelector('#friends-root')?.offsetParent) draw(); } catch {} }, 700);
  setInterval(() => { try { if (enabled()) watch(); } catch {} }, 30000);
})();
