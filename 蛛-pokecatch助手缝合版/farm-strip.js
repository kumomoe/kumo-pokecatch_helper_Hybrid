// 刷石、定点循环、任务道具、路闪在跑时，战斗页的战场下面显示一条进度：在刷什么、打了几场、还差几场。
// 只看 farm.js 和路闪的状态，不操作游戏。在后台刷时看不到战斗，也就不用看它，所以只放在战斗页
(() => {
  'use strict';
  const KEY = 'spiderFarmStripEnabled', PAGE_KEY = 'spiderBattleOptEnabled', TALLY = 'spider-farm-tally';
  const GOLD_MS = 12000;
  let enabled = true, strip = null, drawn = '', gold = null;

  /* ---------- 打了几场：每个目标各记各的，刷新页面也接着数 ---------- */
  let tally = {}, last = null, dirty = false;
  try { tally = JSON.parse(sessionStorage.getItem(TALLY)) || {}; } catch {}
  function count(id, battles) {
    if (last?.id === id && battles > last.battles) { tally[id] = (tally[id] || 0) + battles - last.battles; dirty = true; }
    last = { id, battles };
    if (dirty) try { sessionStorage.setItem(TALLY, JSON.stringify(tally)); dirty = false; } catch {}
    return tally[id] || 0;
  }
  // 还差几场的进度：以这一轮见过的最大数当全程
  let peak = { id: '', most: 0, left: 0 };
  function share(id, left) {
    if (peak.id !== id || left > peak.left) peak = { id, most: left, left };
    peak.left = left;
    return peak.most ? 1 - left / peak.most : 1;
  }

  const spriteOf = (id, shiny) => id ? `assets/pokemon/${shiny ? 'shiny/' : ''}${id}.png` : '';
  const itemOf = key => key ? `assets/items/${key}.png` : '';
  const soon = left => left > 0 ? `再 ${left} 场遇到目标` : '下一场就是目标';
  const win = (text, mon, icon, shiny) => { gold = { text, mon, icon, shiny, until: Date.now() + GOLD_MS }; };

  /* ---------- 三种来源换成同一种样子 ---------- */
  let gainedAt = Date.now(), had = null;
  function fromFarm(now) {
    const { gained } = now;
    if (gained && gained.at > gainedAt) {
      gainedAt = gained.at;
      win(gained.key ? `拿到${gained.shiny ? '异色' : ''}${gained.name}！` : `抓到${gained.name}！`, spriteOf(gained.mon, gained.shiny), itemOf(gained.key), gained.shiny);
    }
    if (now.kind === 'mega') {
      if (!now.key) return { id: 'mega', name: '刷取超级石', battles: now.battles, main: now.message };
      const id = now.key + (now.shiny ? '*' : ''), view = { id, name: (now.shiny ? '异色' : '') + now.name, mon: spriteOf(now.mon, now.shiny), icon: itemOf(now.key), battles: now.battles };
      if (now.waiting) return { ...view, main: '石头已经出现，正在去捡', part: 1 };
      if (now.ahead !== null) return { ...view, main: soon(now.ahead), part: share(id, now.ahead) };
      if (now.cool > 0) return { ...view, main: `冷却还差 ${now.cool} 场`, part: 1 - now.cool / now.gap };
      return { ...view, main: now.place && now.message === now.place ? `正在${now.place}刷` : now.message };
    }
    if (now.kind !== 'loop') return null;
    // 任务道具多了一个
    const have = Object.fromEntries((now.items || []).map(item => [item.key, item.have]));
    for (const item of now.items) if (item.have > (had?.[item.key] ?? item.have)) win(`拿到${item.name}${item.need > 1 ? `（${item.have}/${item.need}）` : ''}！`, '', itemOf(item.key));
    had = { ...had, ...have };
    const left = now.items.filter(item => !item.done), first = left[0] || now.items[0], id = 'loop' + now.mode + (first?.key || now.mon || now.label);
    const view = { id, battles: now.battles, mon: spriteOf(now.mon), icon: itemOf(first?.key),
      name: first ? first.name + (first.need > 1 ? ` ${first.have}/${first.need}` : '') + (left.length > 1 ? ` 等 ${left.length} 样` : '') : now.label };
    if (!first && !now.mon) view.mon = 'assets/ui/tallgrass-icon.png';
    if (now.ahead !== null) return { ...view, main: soon(now.ahead), part: share(id, now.ahead) };
    if (now.misses) return { ...view, main: `这次没有目标，已重开 ${now.misses} 次` };
    return { ...view, main: now.mode === 'custom' ? `第 ${now.rounds + 1} 轮` : now.message };
  }
  let caught = null;
  function fromRoad() {
    const auto = globalThis.PCTAuto, live = globalThis.PCTLive?.now, top = auto?.history?.[0];
    if (top) {
      if (caught !== null && top.k !== caught && top.got) win(`抓到异色${top.name}！`, spriteOf(top.id, true), '', true);
      caught = top.k;
    } else if (auto) caught ??= -1;
    if (!auto?.isActing() || !live) return null;
    const { target } = auto;
    // 路闪自己有野怪场次的编号，用它数打了几场
    if (!target) return { id: 'road', name: '路闪', mon: '', battles: live.wildN, main: auto.note || '正在找下一只异色' };
    const left = target.k - live.wildN, view = { id: 'road' + target.k, name: '异色' + target.choice.name, mon: spriteOf(target.choice.id, true), battles: live.wildN };
    if (live.met) return { ...view, main: auto.note, part: 1 };
    return left >= 0 ? { ...view, main: left ? `再 ${left} 场遇到它` : '下一场就是它', part: share('road' + target.k, left) } : { ...view, main: auto.note };
  }

  /* ---------- 画 ---------- */
  const el = (tag, cls, text) => { const node = document.createElement(tag); if (cls) node.className = cls; if (text) node.textContent = text; return node; };
  const picture = (src, cls) => { const img = el('img', cls); img.src = src; img.alt = ''; return img; };
  function draw(view) {
    const arena = document.getElementById('arena');
    if (!view || !arena) { strip?.remove(); strip = null; drawn = ''; return; }
    strip ||= Object.assign(el('div'), { id: 'spider-farm-strip' });
    if (strip.previousElementSibling !== arena) arena.after(strip);
    // 图和名字没变时只改文字和长度，进度条才会平滑地走
    const look = [view.gold, view.mon, view.icon, view.shiny, view.part === undefined].join('|');
    if (look !== drawn) {
      drawn = look;
      const art = el('span', 'art'), what = el('span', 'what'), next = el('span', 'next');
      if (view.mon) art.append(picture(view.mon, 'mon'));
      if (view.icon) art.append(picture(view.icon, view.mon ? 'stone' : 'mon item'));
      what.append(el('strong'), el('small'));
      next.append(el('b'));
      if (view.part !== undefined) next.append(el('i', 'meter'));
      next.querySelector('.meter')?.append(el('i'));
      if (view.gold) next.append(el('i', 'spider-star'));
      strip.classList.toggle('is-gold', !!view.gold);
      strip.replaceChildren(...art.childNodes.length ? [art] : [], ...view.gold ? [] : [what], next);
    }
    const put = (selector, text) => { const node = strip.querySelector(selector); if (node && node.textContent !== text) node.textContent = text; };
    put('strong', view.name || '');
    put('small', view.capture ? view.info : `已打 ${view.fought} 场`);
    put('b', view.main);
    const bar = strip.querySelector('.meter > i');
    if (bar) bar.style.width = Math.round(Math.max(0, Math.min(1, view.part)) * 100) + '%';
  }

  // 捕获战复用战场下方的唯一进度条。路闪计数与捕获进度互不影响。
  let capture = null, pending = false, peakBalls = 0;
  async function updateCapture() {
    if (pending || document.hidden || !enabled || !document.querySelector('#screen-adventure.active')) return;
    pending = true;
    try {
      const row = await globalThis.SpiderMain('boss-capture-strip', {}, 1500);
      if (!row?.id) {
        if (capture) { capture = null; peakBalls = 0; tick(); }
        return;
      }
      const id = 'capture-' + row.id + '-' + row.shiny + '-' + row.raid;
      const n = row.count;
      if (capture?.id !== id || !n || n > peakBalls) peakBalls = n || 0;
      capture = { id, capture: true, mon: spriteOf(row.id, row.shiny),
        name: (row.shiny ? '异色' : '') + row.name,
        info: n ? row.info : '捕获预测',
        main: !n ? row.info : n === 1 ? '预计下球捕获' : n > 3000 ? '3000 球内未命中' : `预计还需 ${n} 球`,
        part: !n || n > 3000 ? undefined : 1 - (n - 1) / Math.max(1, peakBalls - 1) };
      tick();
    } catch { if (capture) { capture = null; tick(); } }
    finally { pending = false; }
  }

  function tick() {
    if (document.hidden) return;
    if (enabled && capture) {
      last = null;
      if (document.querySelector('#screen-adventure.active')) draw(capture);
      return;
    }
    let view = null;
    try {
      const farm = globalThis.SpiderFarmNow?.();
      view = farm && fromFarm(farm) || fromRoad();
      if (view) view.fought = count(view.id, view.battles);
      else if (!farm?.kind) { last = null; had = null; }
    } catch { /* 等游戏准备好 */ }
    if (gold && gold.until < Date.now()) gold = null;
    if (!enabled || !gold && !view) return draw(null);
    // 不在战斗页时留着不动，回来马上看得到
    if (document.querySelector('#screen-adventure.active')) draw(gold ? { ...gold, gold: true, main: gold.text } : view);
  }

  const read = saved => { enabled = saved[KEY] !== false && saved[PAGE_KEY] !== false; tick(); };
  const load = () => chrome.storage.local.get([KEY, PAGE_KEY]).then(read).catch(() => {});
  void load();
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && (changes[KEY] || changes[PAGE_KEY])) void load(); });
  setInterval(tick, 1000);
  setInterval(updateCapture, 400);
  document.addEventListener('visibilitychange', updateCapture);
  void updateCapture();
})();
