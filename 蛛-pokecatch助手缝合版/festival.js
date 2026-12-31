// 节日当天给游戏顶栏换装：彩灯、积雪、灯笼、烟花……过了节自己变回去。
// 像素图都是现画的，拼成 SVG 交给样式去铺；动的部分只动透明度和位置，不占处理器。
// 全部垫在按钮和数字下面，两边的小摆件只放在空着的那一段
(() => {
  'use strict';
  const KEY = 'spiderFestivalEnabled', PREVIEW = 'spiderFestivalPreview';
  const DAY = 864e5;

  /* ---------- 哪天过什么节 ---------- */
  // 农历的日子每年不同：春节、端午、中秋（北京时间）
  const LUNAR = {
    2026: ['02-17', '06-19', '09-25'], 2027: ['02-06', '06-09', '09-15'], 2028: ['01-26', '05-28', '10-03'], 2029: ['02-13', '06-16', '09-22'],
    2030: ['02-03', '06-05', '09-12'], 2031: ['01-23', '06-24', '10-01'], 2032: ['02-11', '06-12', '09-19'], 2033: ['01-31', '06-01', '09-08'],
    2034: ['02-19', '06-20', '09-27'], 2035: ['02-08', '06-10', '09-16'], 2036: ['01-28', '05-30', '10-04'],
  };
  function lookOn(date) {
    const year = date.getFullYear(), today = Date.UTC(year, date.getMonth(), date.getDate());
    const within = (day, before, after) => { const away = (today - Date.parse(`${year}-${day}T00:00:00Z`)) / DAY; return away >= -before && away <= after; };
    const [spring, boat, moon] = LUNAR[year] || [];
    if (spring && (within(spring, 1, 6) || within(spring, -14, 14))) return 'spring';   // 除夕到初七，再加元宵
    if (boat && within(boat, 1, 0)) return 'boat';
    if (moon && within(moon, 1, 0)) return 'moon';
    if (within('01-01', 0, 2)) return 'newyear';
    if (within('10-31', 2, 0)) return 'halloween';
    if (within('12-20', 0, 11)) return 'christmas';
    return '';
  }

  /* ---------- 像素画 ---------- */
  // 一个字符一格。小摆件：左、右各一个
  const ART = {
    bell: [{ g: '#1f7a4d', G: '#43b36f', r: '#c22238', R: '#ff6b78', y: '#ffd24a', Y: '#fff0a8', o: '#c47a1c', d: '#8a4c10' },
      '..gg..rr..gg..', '.gGGgrRRrgGGg.', '..gGGgrrgGGg..', '...g.gyyg.g...', '.....yYyy.....', '....yYYyyo....', '....yYyyyo....', '....yYyyyo....', '...yYYyyyyo...', '...yYyyyyyo...', '..yyyyyyyyyo..', '..oooooooooo..', '......dd......'],
    hat: [{ r: '#a5182c', R: '#e33a4c', w: '#cfe3f5', W: '#ffffff' },
      '.........rrrr....', '.......rrRRRRr...', '.....rrRRRRRRRr..', '...wwrRRRRRRRRr..', '..wWWwrRRRRRRRRr.', '..wWWwrRRRRRRRRr.', '...ww.rRRRRRRRRRr', '.....wwwwwwwwwwww', '....wWWWWWWWWWWWW', '.....wwwwwwwwwwww'],
    burst: [{ a: 'var-a', b: 'var-b', w: '#ffffff' },
      '.......a.......', '.......a.......', '..b....a....b..', '...b.......b...', '....b..a..b....', '.......a.......', '......awa......', 'aaa.aawwwaa.aaa', '......awa......', '.......a.......', '....b..a..b....', '...b.......b...', '..b....a....b..', '.......a.......', '.......a.......'],
    lantern: [{ y: '#ffd24a', r: '#b3182b', R: '#e8364a', o: '#d9822b' },
      '......y......', '....yyyyy....', '...rrRrRrr...', '..rRrRRRrRr..', '.rRRrRRRrRRr.', '.rRRrRyRrRRr.', '.rRRryyyrRRr.', '.rRRrRyRrRRr.', '.rRRrRRRrRRr.', '..rRrRRRrRr..', '...rrRrRrr...', '....yyyyy....', '......o......', '.....o.o.....', '.....o.o.....', '.....o.o.....'],
    crackers: [{ y: '#ffd24a', r: '#b3182b', R: '#e8364a', g: '#8a4c10', Y: '#fff0a8' },
      '.....g.....', '.yyy.g.yyy.', '.rRr.g.rRr.', '.rRr.g.rRr.', '..yyygyyy..', '.yyy.g.yyy.', '.rRr.g.rRr.', '.rRr.g.rRr.', '..yyygyyy..', '.yyy.g.yyy.', '.rRr.g.rRr.', '.rRr.g.rRr.', '..yyygyyy..', '....yYy....', '...y.Y.y...', '..y..y..y..'],
    zongzi: [{ g: '#1f6b3a', G: '#3f9e58', l: '#77c98a', w: '#f3ead0' },
      '......g......', '.....gGg.....', '.....glGg....', '....gGlGg....', '....gGGlGg...', '...gGlGGlGg..', '..wwwwwwwwww.', '..gGlGGlGGGg.', '.gGGGlGGlGGg.', '.gGlGGGlGGlGg', 'gGGGlGGGlGGGg', 'ggggggggggggg'],
    dragonboat: [{ g: '#1f7a4d', G: '#3fb36f', y: '#ffd24a', r: '#e8364a', k: '#5b3a1e', b: '#ffcf9e', o: '#f08a3c', e: '#1b1b22', w: '#c98f4a' },
      '..................yy...', '...................ggy.', '.....oo..oo..oo...gGGg.', '.....bb..bb..bb...gGeGg', 'g....oow.oow.oow.gGGGGr', 'gg...oo.woo.woo.wgGg...', '.gGkkkkkkkkkkkkkkgGg...', '.gGGGGGGGGGGGGGGGGg....', '..gyGyGyGyGyGyGyGg.....', '...rrrrrrrrrrrrrr......'],
    moon: [{ y: '#e8b93e', Y: '#ffe38a', c: '#f3cc5c', W: '#fff6cf' },
      '....yyyyyyy....', '..yyYYYYYYYyy..', '.yYYWWYYYYYYYy.', '.yYWWYYYccYYYy.', 'yYYWYYYYccYYYYy', 'yYYYYYYYYYYYYYy', 'yYYYccYYYYYYYYy', 'yYYccccYYYYcYYy', 'yYYccccYYYYYYYy', 'yYYYccYYYYYYYYy', 'yYYYYYYYccYYYYy', '.yYYYYYYccYYYy.', '.yYcYYYYYYYYYy.', '..yyYYYYYYYyy..', '....yyyyyyy....'],
    rabbit: [{ w: '#ffffff', p: '#ffb3c6', e: '#d6304a', n: '#ff8fa8', s: '#d5dcef', m: '#c47a1c', M: '#f0b04a' },
      '..ww...ww....', '..wp...pw....', '..wp...pw....', '..wp...pw....', '..www.www....', '.wwwwwwwww...', '.wwewwweww...', '.wwwwnwwww...', '..wwwwwwws...', '.wwmmmmmwwws.', '.wwmMMMmwwwww', '.wwmmmmmwwws.', '..www..wwws..'],
    pumpkin: [{ g: '#3f9e58', o: '#c4560f', O: '#f58a2a', y: '#ffe066' },
      '.......gg......', '......gg.......', '...ooOOoOOoo...', '..oOOoOOOoOOo..', '.oOOyoOOOoyOOo.', '.oOyyyOOOyyyOo.', '.oOOOoOyOoOOOo.', '.oOyOOOOOOOyOo.', '.oOyyyOyOyyyOo.', '..oOOyyyyyOOo..', '...oooooooooo..'],
    ghost: [{ w: '#f4f6ff', s: '#c3c9e6', k: '#2a2440' },
      '....wwww....', '..wwwwwwww..', '.wwwwwwwwws.', '.wwkkwwkkws.', '.wwkkwwkkws.', '.wwwwwwwwws.', 'wwwwwkkwwwws', '.wwwwkkwwws.', '.wwwwwwwwws.', '.wwwwwwwwws.', '.wwswwswwss.', '..w..ww..s..'],
  };
  const svg = (w, h, body) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" shape-rendering="crispEdges">${body}</svg>`)}")`;
  function picture(name, swap = {}) {
    const [colors, ...rows] = ART[name], width = Math.max(...rows.map(row => row.length));
    let body = '';
    rows.forEach((row, y) => {
      for (const { 0: run, index } of row.matchAll(/([^.])\1*/g)) {
        const color = colors[run[0]];
        body += `<path fill="${swap[color] || color}" d="M${index} ${y}h${run.length}v1h-${run.length}z"/>`;
      }
    });
    return { image: svg(width, rows.length, body), width, height: rows.length };
  }
  // 横着铺满顶栏的长条
  function tile(w, h, paint) {
    let body = '';
    paint((color, x, y, width = 1, height = 1, opacity) => { body += `<path fill="${color}"${opacity ? ` opacity="${opacity}"` : ''} d="M${x} ${y}h${width}v${height}h-${width}z"/>`; });
    return { image: svg(w, h, body), width: w, height: h };
  }
  const wave = (x, period, size) => size * Math.sin(2 * Math.PI * x / period);
  const LONG = 104, BULBS = [13, 39, 65, 91];
  const sag = x => Math.round(1.5 + wave(x + 13, 52, 1.4));
  // 一根线，下面隔一段挂一样东西；one、two 两层轮流亮
  const cord = (color, hang) => tile(LONG, 16, px => { for (let x = 0; x < LONG; x++) px(color, x, sag(x)); BULBS.forEach((x, i) => hang?.(px, x, sag(x) + 1, i)); });
  const glow = (colors, which) => tile(LONG, 16, px => BULBS.forEach((x, i) => {
    if (i % 2 !== which) return;
    px(colors[i], x - 3, sag(x) - 1, 8, 8, .22);
    px(colors[i], x - 1, sag(x), 4, 6, .38);
  }));
  const bulbs = colors => (px, x, y, i) => { px('#1d3b30', x, y, 2); px(colors[i], x, y + 1, 2, 3); px('#fff', x, y + 1); };
  const pennants = colors => (px, x, y, i) => { for (let k = 0; k < 4; k++) px(colors[i], x - 3 + k, y + k, 8 - 2 * k); };
  const lanterns = (px, x, y) => { px('#ffd24a', x - 1, y, 4); px('#b3182b', x - 2, y + 1, 6, 4); px('#e8364a', x - 1, y + 1, 4, 4); px('#ffd24a', x - 1, y + 5, 4); px('#d9822b', x, y + 6, 1, 2); px('#d9822b', x + 1, y + 6, 1, 2); };
  const leaves = (px, x, y) => { px('#1f6b3a', x, y, 1, 7); for (const [dx, dy, l] of [[1, 1, 3], [-3, 2, 3], [1, 3, 4], [-4, 4, 4], [1, 5, 3]]) { px('#3f9e58', x + dx, y + dy, l); px('#77c98a', x + dx + (dx < 0 ? 0 : l - 1), y + dy); } };
  // 飘的东西：上下能接上，往下挪一整张就是一圈
  const falling = (colors, sizes, count) => tile(160, 32, px => {
    for (let i = 0; i < count; i++) { const [w, h] = sizes[i % sizes.length]; px(colors[i % colors.length], (i * 47 + 5) % 156, (i * 19 + 3) % 30, w, h); }
  });
  const ground = (h, paint) => tile(160, h, px => { for (let x = 0; x < 160; x++) paint(px, x, h); });
  const drift = (px, x, h) => { const high = Math.round(2.6 + wave(x, 80, 1.6) + wave(x, 32, 1.1)); px('#e9f4ff', x, h - high, 1, high); px('#9cc7ea', x, h - 1); };
  const water = (px, x, h) => { const high = Math.round(3 + wave(x, 20, 1.2)); px('#3aa7d8', x, h - high, 1, high); px('#c4ecff', x, h - high); };
  const cloud = (px, x, h) => { const high = Math.max(1, Math.round(1.5 + wave(x, 53.4, 2.2) + Math.abs(wave(x, 40, 1.5)))); px('#8c96d8', x, h - high, 1, high, .55); };
  const graveyard = (px, x, h) => { px('#2b1f42', x, h - 2 - (x * 7 % 3 === 0 ? 1 : 0), 1, 3); if (x % 80 === 30) { px('#5a4f7a', x, h - 7, 6, 6); px('#5a4f7a', x + 1, h - 8, 4); px('#2b1f42', x + 2, h - 6, 2, 3); } };
  const meander = (px, x, h) => { px('#e0a92e', x, h - 1); if (x % 8 < 5) px('#e0a92e', x, h - 5, 1); if (x % 8 === 0) px('#e0a92e', x, h - 5, 1, 4); if (x % 8 === 4) px('#e0a92e', x, h - 5, 1, 3); if (x % 8 === 2 || x % 8 === 3) px('#e0a92e', x, h - 3); };

  const LIGHTS = ['#ff5468', '#ffc83c', '#43e08c', '#4da6ff'], SPOOKY = ['#ff9430', '#a864f0', '#ff9430', '#7ad05a'], PARTY = ['#ffd24a', '#ff6b8b', '#5cc8ff', '#b48cff'];
  const stars = which => tile(LONG, 24, px => [[8, 4], [31, 11], [52, 3], [74, 9], [95, 5]].forEach(([x, y], i) => { if (i % 2 !== which) return; px('#ffe9a8', x + 1, y, 1, 3); px('#ffe9a8', x, y + 1, 3); px('#fff', x + 1, y + 1); }));
  // top 挂在上边，one / two 轮流亮，fall 往下飘，base 铺在底边，left / right 小摆件
  const LOOKS = {
    christmas: () => ({ top: cord('#2c7c60', bulbs(LIGHTS)), one: glow(LIGHTS, 0), two: glow(LIGHTS, 1), fall: falling(['#d9ecff', '#fff'], [[1, 1], [1, 1], [2, 2]], 15), base: ground(8, drift), left: picture('bell'), right: picture('hat') }),
    newyear: () => ({ top: cord('#c9a227', pennants(PARTY)), fall: falling(PARTY, [[2, 1], [1, 2]], 16), left: picture('burst', { 'var-a': '#ffd24a', 'var-b': '#ff6b8b' }), right: picture('burst', { 'var-a': '#5cc8ff', 'var-b': '#b48cff' }) }),
    spring: () => ({ top: cord('#c22238', lanterns), one: glow(['#ffb347', '', '#ffb347', ''], 0), two: glow(['', '#ffb347', '', '#ffb347'], 1), fall: falling(['#ff9db5', '#ffc4d3'], [[2, 1], [1, 1], [1, 2]], 12), base: ground(6, meander), left: picture('lantern'), right: picture('crackers') }),
    boat: () => ({ top: cord('#8a6a3a', leaves), base: ground(6, water), left: picture('zongzi'), right: picture('dragonboat') }),
    moon: () => ({ one: stars(0), two: stars(1), fall: falling(['#ffcf5c', '#ffe6a0'], [[1, 1], [2, 1]], 11), base: ground(8, cloud), left: picture('moon'), right: picture('rabbit') }),
    halloween: () => ({ top: cord('#4a3a66', bulbs(SPOOKY)), one: glow(SPOOKY, 0), two: glow(SPOOKY, 1), base: ground(9, graveyard), left: picture('pumpkin'), right: picture('ghost') }),
  };

  /* ---------- 摆上去 ---------- */
  let enabled = true, preview = null, box = null, timer = 0;
  // 小摆件放在头像、钱包和右边按钮之间空着的那一段，放不下就少放。手机上头像那块会撑满，所以看里面的字到哪
  function place() {
    const bar = document.getElementById('topbar'), acts = bar?.querySelector('.tb-acts');
    if (!box || !acts) return;
    const rect = bar.getBoundingClientRect(), to = acts.getBoundingClientRect().left;
    const from = Math.max(rect.left, ...[...bar.querySelectorAll('.tb-prof :not(:has(*)), .side-wallet > *')].map(el => el.getBoundingClientRect()).filter(x => x.width).map(x => x.right));
    let room = to - from - 16;
    for (const side of ['right', 'left']) {
      const el = box.querySelector('.' + side), width = el.offsetWidth + 10;
      el.style.visibility = room >= width ? '' : 'hidden';
      if (room >= width) room -= width;
    }
    box.style.setProperty('--from', from - rect.left + 10 + 'px');
    box.style.setProperty('--to', rect.right - to + 10 + 'px');
  }
  const watcher = new ResizeObserver(place);
  function clear() { watcher.disconnect(); box?.remove(); box = null; }
  function show(look) {
    const bar = document.getElementById('topbar');
    if (!bar || !look) return clear();
    if (box?.dataset.look === look && box.parentElement === bar) return;
    clear();
    box = document.createElement('div');
    box.id = 'spider-festival';
    box.dataset.look = look;
    box.setAttribute('aria-hidden', 'true');
    for (const [name, { image, width, height }] of Object.entries(LOOKS[look]())) {
      const el = document.createElement('i');
      el.className = name;
      el.style.cssText = `--w:${width * 2}px;--h:${height * 2}px;background-image:${image}`;
      box.append(el);
    }
    bar.append(box);
    place();
    watcher.observe(bar);
    for (const el of bar.querySelectorAll(':scope > :not(#spider-festival), .tb-prof *, .side-wallet *')) watcher.observe(el);
  }
  function refresh() {
    clearTimeout(timer);
    const left = preview ? preview.until - Date.now() : 0, now = new Date();
    show(left > 0 && Object.hasOwn(LOOKS, preview.look) ? preview.look : enabled ? lookOn(now) : '');
    // 预览到点、或过了零点再看一次；页面还没画出顶栏时过一会再来
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5) - now;
    timer = setTimeout(refresh, !document.getElementById('topbar') ? 1000 : left > 0 ? left : Math.min(midnight, 36e5));
  }
  const load = () => chrome.storage.local.get([KEY, PREVIEW]).then(saved => { enabled = saved[KEY] !== false; preview = saved[PREVIEW] || null; refresh(); }).catch(() => {});
  void load();
  chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && (changes[KEY] || changes[PREVIEW])) void load(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  globalThis.SpiderFestival = { lookOn };
})();
