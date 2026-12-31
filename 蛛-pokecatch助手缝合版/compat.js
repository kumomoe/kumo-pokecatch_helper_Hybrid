// 各浏览器和手机的差异都放在这里：扩展网址的写法、缺少的功能、手机上看说明。
// 游戏页里的内容脚本和插件自己的页面都会载入；只看浏览器有没有某个功能，不看浏览器名字
(() => {
  'use strict';
  const root = globalThis;
  if (!root.chrome?.runtime?.getURL && root.browser?.runtime?.getURL) try { root.chrome = root.browser; } catch {}
  const runtime = root.chrome?.runtime;
  const home = (() => { try { return runtime.getURL(''); } catch { return ''; } })();
  // 有的浏览器给扩展的编号带大写字母，消息里的来源却全是小写，比较前要统一
  const origin = (/^[a-z-]+:\/\/[^/]+/i.exec(home)?.[0] || location.origin).toLowerCase();
  const isOwn = value => String(value).toLowerCase() === origin;
  const ownPage = !!home && location.href.toLowerCase().startsWith(home.toLowerCase());
  const matches = query => { try { return matchMedia(query).matches; } catch { return false; } };
  const touch = matches('(pointer:coarse)');
  const side = Math.min(Number(screen?.width) || Infinity, Number(screen?.height) || Infinity);
  const phone = touch && side <= 600;

  // 只发给插件自己的页面；个别浏览器不认扩展网址当收件地址，那时靠发送对象本身就是我们的框架来保证
  function post(target, data, ports) {
    try { target.postMessage(data, origin, ports); }
    catch (error) { if (error?.name !== 'SyntaxError') throw error; target.postMessage(data, '*', ports); }
  }

  window.SpiderCompat = { origin, isOwn, post, touch, phone };
  if (ownPage) { setupTips(); setupKeyboard(); }
  else if (runtime) setupPage();

  /* ---------- 游戏页 ---------- */
  function setupPage() {
    let injected = '';
    // 问页面里的那一半在不在。事件是当场送达的，不用等
    function ask() {
      let answer = null;
      const hear = event => { try { answer = JSON.parse(event.detail); } catch {} };
      document.addEventListener('spider-compat-pong', hear);
      document.dispatchEvent(new CustomEvent('spider-compat-ping'));
      document.removeEventListener('spider-compat-pong', hear);
      return answer;
    }
    // 老浏览器不认「在页面里运行」的写法，会把脚本放错地方或者干脆不跑。能补就自己把脚本插进页面。
    // Chrome 系和火狐允许插件这样做；苹果内核会被游戏的安全策略拦下，没有别的办法
    function inject() {
      const entry = runtime.getManifest().content_scripts?.find(item => item.world === 'MAIN' && item.matches.some(match => match.includes('//' + location.hostname + '/')));
      if (!entry || injected) return;
      injected = 'trying';
      const place = document.head || document.documentElement;
      for (const file of entry.js) {
        const script = document.createElement('script');
        script.async = false;
        script.src = runtime.getURL(file);
        script.onload = () => { if (injected === 'trying') injected = 'ok'; script.remove(); };
        script.onerror = () => { injected = 'blocked'; script.remove(); };
        place.append(script);
      }
    }
    if (document.readyState === 'loading') {
      let tries = 3;
      (function check() {
        if (window.__SPIDER_MAIN_READY__ === true) return look(Date.now() + 3000);
        if (ask()) return;
        if (--tries) setTimeout(check, 15); else inject();
      })();
    }
    // 能直接看到那边的变量，说明两边在同一个环境。游戏自己的变量也看得到，才是真的在页面里
    function look(until) {
      if (typeof window.BOOT_FAIL === 'function') return;
      if (document.querySelector('script[src*="boot.js"]') || Date.now() > until) return inject();
      setTimeout(() => look(until), 15);
    }
    // 「设置 → 这台设备支持哪些功能」来问的
    window.SpiderCompat.report = async () => {
      const answer = ask();
      let modules = false;
      try { modules = !!await import(runtime.getURL('elite-engine/js/time_env.js')); } catch {}
      return { script: !!answer, game: !!answer?.game, save: !!answer?.save, injected, modules, frame: window.SpiderCompat.frame || '' };
    };
  }

  /* ---------- 插件自己的页面：没有鼠标时怎么看说明 ---------- */
  function setupTips() {
    let bubble, timer, start = null, eat = false, finger = touch;
    const hide = () => { bubble?.remove(); bubble = null; };
    function show(text, x, y) {
      hide();
      bubble = document.createElement('div');
      bubble.style.cssText = 'position:fixed;z-index:9;left:0;top:0;box-sizing:border-box;width:max-content;max-width:min(300px,calc(100vw - 16px));max-height:60vh;overflow:auto;padding:9px 12px;'
        + 'border-radius:9px;border:1px solid var(--line,#ffffff33);background:var(--tip,#141824);color:var(--tip-ink,#fafbfe);font:14px/1.55 system-ui,sans-serif;text-align:left;box-shadow:0 8px 24px #0008';
      bubble.setAttribute('role', 'tooltip');
      bubble.textContent = text;
      (document.querySelector('dialog[open]') || document.body).append(bubble);
      const box = bubble.getBoundingClientRect(), up = y - box.height - 14;
      bubble.style.left = Math.max(8, Math.min(x - box.width / 2, innerWidth - box.width - 8)) + 'px';
      bubble.style.top = (up > 8 ? up : Math.min(y + 22, Math.max(8, innerHeight - box.height - 8))) + 'px';
    }
    const find = (event, test) => event.composedPath().find(item => item instanceof Element && test(item));
    // 点 ⓘ 只看说明，不触发它所在的按钮
    document.addEventListener('click', event => {
      if (eat) { eat = false; event.preventDefault(); event.stopImmediatePropagation(); return; }
      const mark = find(event, item => item.classList.contains('info-tip') && item.dataset.tip);
      if (mark && finger) {
        event.preventDefault(); event.stopImmediatePropagation();
        const box = mark.getBoundingClientRect();
        show(mark.dataset.tip, box.left + box.width / 2, box.top);
      } else if (bubble && !event.composedPath().includes(bubble)) hide();
    }, true);
    // 其余写在鼠标提示里的说明，长按显示
    document.addEventListener('pointerdown', event => {
      eat = false; clearTimeout(timer);
      finger = touch || event.pointerType !== 'mouse';
      if (event.pointerType === 'mouse') return;
      if (bubble && !event.composedPath().includes(bubble)) hide();
      const item = find(event, one => one.title || one.dataset.tip || one.querySelector?.(':scope>.info-tip[data-tip]'));
      const text = item && (item.title || item.dataset.tip || item.querySelector(':scope>.info-tip').dataset.tip);
      if (!text) return;
      start = [event.clientX, event.clientY];
      timer = setTimeout(() => { eat = true; show(text, ...start); }, 520);
    }, true);
    document.addEventListener('pointermove', event => { if (start && Math.hypot(event.clientX - start[0], event.clientY - start[1]) > 9) { clearTimeout(timer); start = null; } }, { capture: true, passive: true });
    for (const type of ['pointerup', 'pointercancel']) document.addEventListener(type, () => { clearTimeout(timer); start = null; setTimeout(() => { eat = false; }, 350); }, true);
    document.addEventListener('contextmenu', event => { if (eat) event.preventDefault(); }, true);
    document.addEventListener('scroll', hide, { capture: true, passive: true });
  }

  /* ---------- 手机键盘弹出后，把正在填的格子移到看得见的地方 ---------- */
  function setupKeyboard() {
    if (!touch) return;
    const typing = () => { const el = document.activeElement; return el?.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=range]),textarea,select') ? el : null; };
    let timer;
    const reveal = () => { clearTimeout(timer); timer = setTimeout(() => typing()?.scrollIntoView({ block: 'center', inline: 'nearest' }), 120); };
    addEventListener('resize', reveal);
    document.addEventListener('focusin', reveal);
    // 不在悬浮窗里（从扩展菜单打开）时，页面高度要自己让出键盘
    if (window.parent === window && window.visualViewport) visualViewport.addEventListener('resize', () => {
      const covered = innerHeight - visualViewport.height * visualViewport.scale;
      document.body.style.height = covered > 80 ? visualViewport.height + 'px' : '';
      reveal();
    });
  }
})();
