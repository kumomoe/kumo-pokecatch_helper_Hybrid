// 悬浮窗的玻璃边：四条窄边用位移图弯折背后的游戏画面。只做窄边，不做整块，弱显卡也不掉帧。
// 只有 Chromium 内核支持；其余浏览器没有折射，其他外观不受影响。苹果内核会说支持但画不出来，所以另看 userAgentData。
(() => {
  'use strict';
  const NS = 'http://www.w3.org/2000/svg';
  const supported = !!navigator.userAgentData && CSS.supports('backdrop-filter', 'url(#a)');
  let seq = 0;
  // 位移图：红通道管左右、绿通道管上下；越靠近外缘弯得越厉害。只算 [ox, oy, w, h] 这一条
  function map(W, H, radius, edge, [ox, oy, w, h]) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const x = c.getContext('2d'), img = x.createImageData(w, h), d = img.data;
    const hw = W / 2, hh = H / 2;
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const px = ox + i + .5 - hw, py = oy + j + .5 - hh;
      const qx = Math.abs(px) - hw + radius, qy = Math.abs(py) - hh + radius;
      const ax = Math.max(qx, 0), ay = Math.max(qy, 0), len = Math.hypot(ax, ay);
      const dist = -(len + Math.min(Math.max(qx, qy), 0) - radius);
      let nx = 0, ny = 0;
      if (len > 0) { nx = ax / len * Math.sign(px); ny = ay / len * Math.sign(py); }
      else if (qx > qy) nx = Math.sign(px); else ny = Math.sign(py);
      const t = dist <= 0 ? 0 : Math.max(0, 1 - dist / edge), k = t * t * (3 - 2 * t);
      const o = (j * w + i) * 4;
      d[o] = 128 - nx * k * 127; d[o + 1] = 128 - ny * k * 127; d[o + 2] = 128; d[o + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    return c.toDataURL();
  }
  function attach(shell, { edge = 14, depth = 30 } = {}) {
    if (!supported) return { refresh() {}, remove() {}, supported };
    const id = 'spider-lens-' + ++seq;
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', 0); svg.setAttribute('height', 0); svg.style.cssText = 'position:absolute;pointer-events:none';
    const bars = Array.from({ length: 4 }, () => {
      const bar = document.createElement('div');
      bar.style.cssText = 'position:absolute;pointer-events:none';
      return bar;
    });
    shell.prepend(svg, ...bars);
    let done = '';
    const refresh = () => {
      const w = shell.clientWidth, h = shell.clientHeight;
      if (!w || !h || done === w + 'x' + h) return;
      done = w + 'x' + h;
      const radius = Math.min(parseFloat(getComputedStyle(shell).borderRadius) || 0, w / 2, h / 2);
      const boxes = [[0, 0, w, edge], [0, h - edge, w, edge], [0, edge, edge, h - 2 * edge], [w - edge, edge, edge, h - 2 * edge]];
      svg.innerHTML = boxes.map(([x, y, bw, bh], n) => `<filter id="${id}-${n}" x="0" y="0" width="${bw}" height="${bh}" filterUnits="userSpaceOnUse" primitiveUnits="userSpaceOnUse" color-interpolation-filters="sRGB">
        <feImage href="${map(w, h, radius, edge, [x, y, bw, bh])}" x="0" y="0" width="${bw}" height="${bh}" result="m"/>
        <feDisplacementMap in="SourceGraphic" in2="m" scale="${depth}" xChannelSelector="R" yChannelSelector="G"/></filter>`).join('');
      bars.forEach((bar, n) => {
        const [x, y, bw, bh] = boxes[n];
        Object.assign(bar.style, { left: x + 'px', top: y + 'px', width: bw + 'px', height: bh + 'px', backdropFilter: `url(#${id}-${n})` });
      });
    };
    refresh();
    return { refresh, supported, remove() { svg.remove(); bars.forEach(bar => bar.remove()); } };
  }
  window.SpiderFloatLens = { attach, supported };
})();
