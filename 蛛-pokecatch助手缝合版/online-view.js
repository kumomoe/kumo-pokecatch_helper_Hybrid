// 点最下面的在线人数弹出的小窗：各版本人数、人数变化。数据由后台去取，这里只画
(() => {
  'use strict';
  const $ = id => document.getElementById(id), box = $('online-view'), open = $('foot-online');
  if (!box || !open) return;
  const SVG = 'http://www.w3.org/2000/svg', RANGES = { day: '24 小时', week: '7 天', month: '30 天' };
  const mine = (() => { try { return chrome.runtime.getManifest().version_name.split('.').slice(0, 3).join('.'); } catch { return ''; } })();
  let data = null, range = 'day', turn = 0;
  const make = (tag, text, name) => { const node = document.createElement(tag); if (text != null) node.textContent = text; if (name) node.className = name; return node; };
  const draw = (tag, attrs, parent, text) => { const node = document.createElementNS(SVG, tag); for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value); if (text != null) node.textContent = text; parent.append(node); return node; };
  const two = n => String(n).padStart(2, '0');
  const newer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); return y[0] - x[0] || y[1] - x[1] || y[2] - x[2]; };

  // 新版本在上。最多列 6 个，再旧的合在一起，自己的版本一定单独列
  function versionRows() {
    const all = Object.entries(data.versions).sort((a, b) => newer(a[0], b[0])), keep = new Set(all.slice(0, 6).map(row => row[0]));
    if (data.versions[mine] && !keep.has(mine)) { keep.delete([...keep].at(-1)); keep.add(mine); }
    const rows = all.filter(row => keep.has(row[0])), rest = all.filter(row => !keep.has(row[0])).reduce((sum, row) => sum + row[1], 0);
    if (rest) rows.push(['更早的', rest]);
    if (data.other) rows.push(['其他', data.other]);
    return rows;
  }
  function drawVersions() {
    const rows = versionRows(), most = Math.max(1, ...rows.map(row => row[1])), list = $('online-versions');
    list.replaceChildren(...rows.map(([name, n]) => {
      const row = make('li'), label = make('span', name, 'ov-name'), track = make('span', null, 'ov-track'), bar = make('i');
      if (name === mine) { row.className = 'is-mine'; label.append(make('small', '您的版本')); }
      bar.style.width = `${n / most * 100}%`; track.append(bar);
      row.title = `${name}：${n} 人，占 ${(n / Math.max(1, data.all) * 100).toFixed(n / data.all < .1 ? 1 : 0)}%`;
      row.append(label, track, make('b', n.toLocaleString('zh-CN')));
      return row;
    }));
  }

  // 刻度取整：0、中间、顶
  function topOf(most) {
    const unit = 10 ** Math.floor(Math.log10(Math.max(4, most)));
    return [1, 2, 3, 4, 5, 6, 8, 10].map(n => n * unit).find(n => n >= Math.max(4, most) && n % 2 === 0) || 10 * unit;
  }
  const say = (at, kind) => { const d = new Date(at * 1000), day = `${d.getMonth() + 1}/${d.getDate()}`, clock = `${two(d.getHours())}:${two(d.getMinutes())}`; return kind === 'day' ? clock : kind === 'date' ? day : `${day} ${clock}`; };
  // 下面的时间刻度：24 小时按 6 小时，7 天按天，30 天按 7 天，都对在整点、零点上
  function ticks({ from, step, n }) {
    if (range === 'month') return n.map((_, i) => from + i * step).filter((_, i) => (n.length - 1 - i) % 7 === 0);
    const out = [], end = from + step * (n.length - 1);
    for (const d = new Date(from * 1000); ; ) {
      d.setMinutes(0, 0, 0);
      if (range === 'day') d.setHours(d.getHours() + 1); else { d.setHours(0); d.setDate(d.getDate() + 1); }
      const at = d.getTime() / 1000;
      if (at > end) break;
      if (range === 'day' ? d.getHours() % 6 === 0 : true) out.push(at);
    }
    return out;
  }
  function drawLine() {
    const plot = $('online-plot'), tip = $('online-tip'), row = data[range], W = Math.max(240, plot.clientWidth), H = 158, left = 34, right = 14, top = 12, low = H - 22;
    plot.replaceChildren(); tip.hidden = true;
    $('online-trend').textContent = range === 'month' ? '每天最高人数' : '人数变化';
    const have = row.n.map((n, i) => [i, n]).filter(x => x[1] !== null);
    $('online-empty').hidden = have.length > 1;
    for (const button of $('online-ranges').children) button.setAttribute('aria-pressed', String(button.dataset.range === range));
    const peak = Math.max(0, ...have.map(x => x[1])), high = topOf(peak), svg = draw('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H }, plot);
    const x = i => left + i / Math.max(1, row.n.length - 1) * (W - left - right), y = n => low - n / high * (low - top);
    for (const n of [0, high / 2, high]) { draw('line', { x1: left, x2: W - right, y1: y(n), y2: y(n), class: n ? 'ov-grid' : 'ov-base' }, svg); draw('text', { x: left - 6, y: y(n) + 4, 'text-anchor': 'end' }, svg, n.toLocaleString('zh-CN')); }
    for (const at of ticks(row)) { const px = x((at - row.from) / row.step); if (px > left + 8 && px < W - 12) draw('text', { x: px, y: H - 5, 'text-anchor': 'middle' }, svg, say(at, range === 'day' ? 'day' : 'date')); }
    plot.setAttribute('aria-label', have.length ? `最近 ${RANGES[range]}在线人数：最高 ${peak} 人，最低 ${Math.min(...have.map(x => x[1]))} 人，最新 ${have.at(-1)[1]} 人。左右方向键查看每个时间` : '还没有记录');
    if (!have.length) return;
    // 没有记录的时间断开，不连过去
    const parts = []; for (const point of have) { if (parts.length && parts.at(-1).at(-1)[0] === point[0] - 1) parts.at(-1).push(point); else parts.push([point]); }
    for (const part of parts) {
      const path = part.map(([i, n], k) => `${k ? 'L' : 'M'}${x(i).toFixed(1)} ${y(n).toFixed(1)}`).join('');
      if (part.length > 1) draw('path', { d: `${path}L${x(part.at(-1)[0]).toFixed(1)} ${low}L${x(part[0][0]).toFixed(1)} ${low}Z`, class: 'ov-area' }, svg);
      draw('path', { d: part.length > 1 ? path : `${path}h.01`, class: 'ov-line' }, svg);
    }
    draw('circle', { cx: x(have.at(-1)[0]), cy: y(have.at(-1)[1]), r: 4, class: 'ov-dot' }, svg);
    const cross = draw('line', { y1: top, y2: low, class: 'ov-cross', visibility: 'hidden' }, svg), dot = draw('circle', { r: 4, class: 'ov-dot', visibility: 'hidden' }, svg);
    let at = have.length - 1;
    const show = k => {
      at = Math.max(0, Math.min(have.length - 1, k)); const [i, n] = have[at], px = x(i);
      for (const [key, value] of [['x1', px], ['x2', px], ['visibility', 'visible']]) cross.setAttribute(key, value);
      for (const [key, value] of [['cx', px], ['cy', y(n)], ['visibility', 'visible']]) dot.setAttribute(key, value);
      tip.replaceChildren(make('b', `${n.toLocaleString('zh-CN')} 人`), make('span', range === 'month' ? say(row.from + i * row.step, 'date') + ' 当天最高' : say(row.from + i * row.step) + (range === 'week' ? ' 这一小时平均' : '')));
      tip.hidden = false; tip.style.left = `${Math.max(2, Math.min(W - tip.offsetWidth - 2, px - tip.offsetWidth / 2))}px`;
    };
    const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); };
    plot.onpointermove = plot.onpointerdown = event => { const px = event.clientX - plot.getBoundingClientRect().left; show(have.reduce((best, point, k) => Math.abs(x(point[0]) - px) < Math.abs(x(have[best][0]) - px) ? k : best, 0)); };
    plot.onpointerleave = plot.onblur = hide;
    plot.onkeydown = event => { const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key]; if (step) { event.preventDefault(); show(tip.hidden ? have.length - 1 : at + step); } };
  }
  function drawAll() {
    $('online-body').hidden = false; $('online-note').hidden = true;
    $('online-all').textContent = data.all.toLocaleString('zh-CN');
    const peak = Math.max(data.all, ...data.day.n.filter(n => n !== null));
    $('online-peak').textContent = `24 小时最高 ${peak.toLocaleString('zh-CN')} 人`;
    drawVersions(); drawLine();
  }
  async function load() {
    const now = ++turn;
    if (!data) { $('online-body').hidden = true; $('online-note').hidden = false; $('online-note').textContent = '正在读取…'; }
    const got = await chrome.runtime.sendMessage({ type: 'spider-online-stats' }).catch(() => null);
    if (now !== turn || !box.open) return;
    if (got?.ok) { data = got.data; drawAll(); } else if (!data) $('online-note').textContent = '暂时连不上统计服务器，过一会儿再打开试试。';
  }
  open.addEventListener('click', () => { if (!box.open) box.showModal(); void load(); });
  $('online-close').addEventListener('click', () => box.close());
  // 点窗外也能关
  box.addEventListener('click', event => { if (event.target === box) box.close(); });
  $('online-ranges').addEventListener('click', event => { const next = event.target.closest('[data-range]')?.dataset.range; if (next && data) { range = next; drawLine(); } });
  addEventListener('resize', () => { if (box.open && data) drawLine(); });
  setInterval(() => { if (box.open && !document.hidden) void load(); }, 60000);
})();
