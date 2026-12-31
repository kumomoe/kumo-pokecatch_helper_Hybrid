/* 进度条画精灵：战斗页上方的进度条，把草丛换成会遇到的精灵。
 * 只给格子加标记，图由样式画在上面，游戏自己的元素、排版和点击都不动；游戏重画后再补上标记。 */
(() => {
  'use strict';
  if (window.__SPIDER_TIMELINE__) return;
  window.__SPIDER_TIMELINE__ = true;
  const KEYS = ['spiderTimelineSpritesEnabled', 'spiderBattleOptEnabled'];
  const MARKS = ['spiderMon', 'spiderShiny', 'spiderGoal', 'spiderItem'];
  const enabled = () => {
    try { return KEYS.every(key => localStorage.getItem(key) !== '0') && window.SpiderPredictCheck?.enabled('wild') !== false; } catch { return false; }
  };
  const BOX = 30;
  // 异色的精灵画小一点、往左下让开，右上角留给星标
  const LUCKY = 26, NUDGE = 2;
  // 和游戏自带的异色标记一样的四角星
  const STAR = `url("data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="#1b1b22" d="M6 0h4v4h2v2h4v4h-4v2h-2v4H6v-4H4v-2H0V6h4V4h2z"/><path fill="#ffe066" d="M7 1h2v4h2v2h4v2h-4v2H9v4H7v-4H5V9H1V7h4V5h2z"/><path fill="#fff" d="M7 5h2v2h2v2H9v2H7V9H5V7h2z"/></svg>')}")`;
  const sheet = document.createElement('style');
  const pictures = new Set();
  let rail = null, sign = '', nodes = null, waiting = false;
  const known = new Map();   // 这一趟每一格是什么，走过的也留着

  function picture(kind, id) {
    const key = kind + '|' + id;
    if (pictures.has(key)) return;
    pictures.add(key);
    const ns = window.__SPIDER_ROAD_NS__, [name, shiny] = String(id).split('*');
    const url = kind === 'mon' ? ns?.UI?.monSrc?.(+name, !!shiny) : ns?.UI?.itemSrc?.(name);
    if (!url) return;
    // 精灵图四周有很多空白，按游戏自带的边界表只露出精灵，居中放好
    const edge = kind === 'mon' && ns.SPRITE_BOUNDS?.[url.replace(/^.*?(assets\/pokemon\/[^?]+).*$/, '$1')];
    let place = '';
    if (edge) {
      const [x0, y0, x1, y1] = edge, scale = Math.min(1, (shiny ? LUCKY : BOX) / Math.max(x1 - x0 + 1, y1 - y0 + 1)), nudge = shiny ? NUDGE : 0;
      place = `;background-size:${68 * scale}px ${56 * scale}px;background-position:${BOX / 2 - nudge - (x0 + x1 + 1) / 2 * scale}px ${BOX / 2 + nudge - (y0 + y1 + 1) / 2 * scale}px`;
    }
    sheet.append(`#timeline .tl-node[data-spider-${kind}="${CSS.escape(String(id))}"]::before{background-image:url("${new URL(url, location.href).href}")${place}}\n`);
  }
  const BASE = `#timeline .tl-node:is([data-spider-mon],[data-spider-item])::before{content:"";position:absolute;left:50%;top:50%;width:${BOX}px;height:${BOX}px;margin:-${BOX / 2}px 0 0 -${BOX / 2}px;background:center/contain no-repeat;image-rendering:pixelated;pointer-events:none}
#timeline .tl-node[data-spider-item]::before{width:20px;height:20px;margin:-10px 0 0 -10px}
#timeline .tl-node[data-spider-mon]>img,#timeline .tl-node[data-spider-item]>*{opacity:0}
#timeline .tl-node[data-spider-item]{color:transparent}
#timeline .tl-node[data-spider-goal]{box-shadow:0 0 0 2px #ffcb05;border-radius:50%}
#timeline .tl-node[data-spider-shiny]::before{filter:drop-shadow(0 0 1px #ffcb05) drop-shadow(0 0 2px #ffcb0599)}
#timeline .tl-node[data-spider-shiny]::after{content:"";position:absolute;left:50%;top:50%;right:auto;bottom:auto;width:12px;height:12px;margin:-13px 0 0 4px;background:${STAR} center/contain no-repeat;pointer-events:none;animation:spider-tl-star 1.8s ease-in-out infinite}
#timeline .tl-node.current[data-spider-shiny]::after{width:10px;height:10px;margin:-11px 0 0 1px}
#timeline .tl-node.done[data-spider-shiny]::after{animation:none}
@keyframes spider-tl-star{50%{transform:scale(.72);opacity:.75}}
#timeline{cursor:grab}
.spider-tl-back{position:absolute;right:2px;top:50%;z-index:3;transform:translateY(-50%);padding:2px 8px;border:1px solid #ffcb05;border-radius:999px;background:#1b1b22e6;color:#ffcb05;font:600 12px/1.5 inherit;cursor:pointer}
.spider-tl-back[hidden]{display:none}
@media (prefers-reduced-motion:reduce){#timeline .tl-node[data-spider-shiny]::after{animation:none}}\n`;

  const set = (el, key, value) => {
    if (value == null || value === false) { if (key in el.dataset) delete el.dataset[key]; }
    else if (el.dataset[key] !== String(value)) el.dataset[key] = String(value);
  };
  function clear() {
    for (const el of rail?.querySelectorAll('.tl-node') || []) for (const key of MARKS) set(el, key, null);
    known.clear();
    sign = '';
  }
  function draw() {
    waiting = false;
    const predict = window.SpiderPredict;
    if (!rail?.isConnected || !predict || document.hidden) return;
    if (!enabled()) { if (sign) clear(); return; }
    let view;
    try { view = predict.timeline(sign); } catch { return; }
    if (view.same) return paint();
    sign = view.sign;
    if (view.nodes !== nodes) { nodes = view.nodes; known.clear(); }
    // 走过的格子只留真的遇到过的
    for (const i of known.keys()) if (i >= view.at) known.delete(i);
    for (const row of view.rows) known.set(row.i, row);
    paint();
  }
  function paint() {
    const cells = rail.querySelectorAll('.tl-node');
    if (cells.length !== nodes?.length) return;
    // 异色预测停用时按普通的画，已经遇到的照实画
    const sure = window.SpiderPredictCheck?.enabled('shiny') !== false;
    cells.forEach((el, i) => {
      const row = known.get(i), shiny = row?.shiny && (sure || row.met), mon = row?.id && !row.roam ? row.id + (shiny ? '*' : '') : null;
      const item = row?.item && row.item !== 'money' && !el.classList.contains('done') ? row.egg ? 'mystery-egg' : row.item : null;
      if (mon) picture('mon', mon);
      if (item) picture('item', item);
      set(el, 'spiderMon', mon);
      set(el, 'spiderShiny', mon && shiny);
      set(el, 'spiderGoal', mon && row.goal && !el.classList.contains('done'));
      set(el, 'spiderItem', item);
    });
  }
  /* ---------- 拖动 ----------
   * 进度条本来就能拖，但游戏过 4 秒就滚回当前格，节点多的关卡看不到后面。玩家拖过、滚过以后先停住 30 秒：
   * 每隔一会儿告诉游戏「刚碰过」，它就不会滚；想早点回去点「回到当前」 */
  const REST = 30000;
  let restUntil = 0, restTimer = 0, back = null, restAt = '';
  const chapterNow = () => String(window.__SPIDER_ROAD_NS__?.Adventure?.state?.chapter);
  function letGo(jump) {
    clearInterval(restTimer);
    restTimer = restUntil = 0;
    if (back) back.hidden = true;
    const now = jump && rail?.querySelector('.tl-node.current');
    if (now) rail.scrollTo({ left: now.getBoundingClientRect().left - rail.getBoundingClientRect().left + rail.scrollLeft + now.offsetWidth / 2 - rail.clientWidth / 2, behavior: 'smooth' });
  }
  function stay() {
    if (rail.scrollWidth <= rail.clientWidth + 4) return;
    restUntil = Date.now() + REST;
    restAt = chapterNow();
    restTimer ||= setInterval(() => rail?.isConnected && Date.now() < restUntil && restAt === chapterNow() ? rail.dispatchEvent(new Event('touchstart')) : letGo(true), 2500);
    if (!back?.isConnected) {
      back = document.createElement('button');
      back.type = 'button';
      back.className = 'spider-tl-back';
      back.textContent = '回到当前';
      back.onclick = event => { event.stopPropagation(); letGo(true); };
      rail.parentElement.append(back);
      if (getComputedStyle(rail.parentElement).position === 'static') rail.parentElement.style.position = 'relative';
    }
    back.hidden = false;
  }
  function draggable() {
    rail.addEventListener('pointermove', () => { if (rail.classList.contains('drag')) stay(); }, { passive: true });
    rail.addEventListener('touchmove', event => { if (event.isTrusted) stay(); }, { passive: true });
    rail.addEventListener('wheel', event => { if (event.isTrusted) stay(); }, { passive: true });
  }
  const later = () => {
    if (waiting) return;
    waiting = true;
    queueMicrotask(draw);
  };
  function attach() {
    const found = document.getElementById('timeline');
    if (!found || found === rail) return;
    rail = found;
    draggable();
    sheet.textContent = BASE;
    pictures.clear();
    (document.head || document.documentElement).append(sheet);
    new MutationObserver(later).observe(rail, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    later();
  }
  for (const event of ['spider-timeline-change', 'spider-predict-check']) document.addEventListener(event, later);
  // 天气、昼夜、树果和正在刷的目标变了，游戏不一定重画进度条，每秒看一眼
  setInterval(() => {
    attach();
    if (rail?.getClientRects().length) later();
  }, 1000);
})();
