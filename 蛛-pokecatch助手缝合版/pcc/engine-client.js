/* PokeCatch小助手 —— 实战引擎的页面一侧：把游戏 bundle 交给沙盒 iframe，再向它提问。
 * bundle 取的是页面正在运行的那一份（浏览器缓存里就有），语言包固定用简体中文。
 */
(function (root) {
  'use strict';
  const PCC = root.PCC = root.PCC || {};
  const doc = root.document;
  const BUNDLE_RE = /\/bundle\/(app\.[0-9a-f]+\.js)(?:[?#]|$)/;
  const LANG_RE = /\/bundle\/(lang-zh-Hans\.[0-9a-f]+\.js)(?:[?#]|$)/;

  const runtime = (() => { try { return root.chrome && root.chrome.runtime && root.chrome.runtime.getURL ? root.chrome.runtime : null; } catch (e) { return null; } })();
  /* 用户脚本版本没有扩展页面：引擎的几个文件作为字符串带在脚本里，放进一个 sandbox 的 iframe */
  const embed = (() => { try { return root.PCC_EMBED && Array.isArray(root.PCC_EMBED.engine) ? root.PCC_EMBED : null; } catch (e) { return null; } })();
  let frame = null, port = null, seq = 0, booting = null, bootSeq = 0, idleTimer = null, frameTimer = null;
  const pending = new Map();
  const BOOT_TIMEOUT = 45000;
  function randToken() {
    try {
      const a = new Uint32Array(4);
      root.crypto.getRandomValues(a);
      return Array.from(a, (x) => x.toString(16).padStart(8, '0')).join('');
    } catch (e) { return Math.random().toString(36).slice(2) + Date.now().toString(36); }
  }

  function scriptUrl(re) {
    // 取最后一个匹配：游戏脚本第一次加载失败（CDN 返回了网页）时会带 ?r=… 再插一个，后面那个才是真正跑起来的
    let last = '';
    for (const s of Array.from(doc.scripts || [])) if (re.test(s.src || '')) last = s.src;
    if (last) return last;
    try {
      const entries = root.performance.getEntriesByType('resource');
      for (let i = entries.length - 1; i >= 0; i--) if (re.test(entries[i].name)) return entries[i].name;
    } catch (e) { /* ignore */ }
    return '';
  }
  const MIRRORS = ['https://pokecatch-online.app', 'https://pokecatch-online.pages.dev', 'https://pokecatch-online.netlify.app'];
  function sameOrigin(url) {
    try { return !!(root.location && new URL(url, root.location.href).origin === root.location.origin); } catch (e) { return false; }
  }
  /* 有的 CDN 边缘会把游戏包的地址缓存成首页网页，或 credentials: 'omit' 丢掉 Cookie 被过盾拦成网页：
   * 同源请求保留 Cookie，失败时用动态时间戳 + no-store 绕过缓存，仍不行则回退到另外两个官方镜像域名。 */
  function bustUrl(url) {
    try { const u = new URL(url, root.location && root.location.href); u.searchParams.set('pcc', String(Date.now())); return u.href; }
    catch (e) { return url + (url.indexOf('?') < 0 ? '?' : '&') + 'pcc=' + Date.now(); }
  }
  function candidates(url) {
    const list = [{ url, noStore: false }, { url: bustUrl(url), noStore: true }];
    try {
      const u = new URL(url, root.location && root.location.href);
      const curOrigin = root.location && root.location.origin;
      const others = MIRRORS.filter((o) => o !== u.origin);
      if (curOrigin && others.includes(curOrigin)) others.sort((a, b) => (a === curOrigin ? -1 : b === curOrigin ? 1 : 0));
      for (const origin of others) list.push({ url: origin + u.pathname, noStore: true });
    } catch (e) { /* ignore */ }
    return list;
  }
  const looksHtml = (res, body) => /text\/html/i.test((res.headers && res.headers.get('content-type')) || '') || /^\s*<(!doctype|html)/i.test(body);
  const FETCH_TIMEOUT = 15000;
  async function fetchOne(url, noStore) {
    const opts = { credentials: sameOrigin(url) ? 'same-origin' : 'omit' };
    if (noStore) opts.cache = 'no-store';
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    if (ctrl) opts.signal = ctrl.signal;
    const timer = ctrl ? root.setTimeout(() => ctrl.abort(), FETCH_TIMEOUT) : 0;
    try {
      const res = await root.fetch(url, opts);
      if (!res.ok) throw new Error('下载失败（HTTP ' + res.status + '）');
      const body = await res.text();
      if (looksHtml(res, body)) throw new Error('下载到的不是游戏脚本（CDN 返回了网页）');
      return body;
    } catch (e) {
      if (e && e.name === 'AbortError') throw new Error('下载超时（' + url + '）');
      throw e;
    } finally {
      if (timer) root.clearTimeout(timer);
    }
  }
  async function fetchWithFallback(url, validate) {
    let lastErr = null;
    for (const c of candidates(url)) {
      try {
        const body = await fetchOne(c.url, c.noStore);
        if (validate && !validate(body)) throw new Error('下载到的不是游戏脚本（' + body.length + ' 字符，' + c.url + '）');
        return body;
      } catch (e) {
        lastErr = e;
      }
    }
    throw lastErr || new Error('下载失败（' + url + '）');
  }
  const text = (url) => fetchWithFallback(url);
  /* 游戏脚本里的固定标记（模块表里的核心 getter，不依赖排在第一位的模块名）。 */
  const BUNDLE_MARK = /\bget Adventure\(\)\{/;
  const BUNDLE_MARK2 = /\bget Game\(\)\{/;
  const bundleText = (url) => fetchWithFallback(url, (body) => BUNDLE_MARK.test(body) && BUNDLE_MARK2.test(body));

  const engine = PCC.engine = {
    supported: !!runtime || !!embed,
    status: 'idle',          // idle | loading | ready | failed
    error: '',
    info: null,
    /* 页面正在运行的游戏版本文件名，例如 app.bda39e5105.js；游戏脚本还没插入时返回空串 */
    fetchDayPlanSources(appUrl,langUrl) {
      return Promise.all([bundleText(appUrl), langUrl ? text(langUrl).catch(() => '') : '']);
    },
    bundleName() { const m = BUNDLE_RE.exec(scriptUrl(BUNDLE_RE)); return m ? m[1] : ''; },

    /* 启动失败后的有限自动重试：隔 15 秒、1 分钟、3 分钟、10 分钟各再试一次，之后等玩家点「重试引擎」。
     * 冷却期间调用会马上失败（说明几秒后再试），不会一次次地重新下载游戏脚本。 */
    tries: 0, maxTries: 4, retryAt: 0,
    /* 玩家手动点「重新同步」「重试引擎」时清掉失败状态和自动重试的计数 */
    reset() { engine.tries = 0; engine.retryAt = 0; if (engine.status === 'failed') engine.status = 'idle'; },
    retry() { if (engine.status === 'loading') engine.dispose(); engine.reset(); return engine.ensure().catch(() => null); },
    ensure() {
      if (!runtime && !embed) return Promise.reject(new Error('当前环境没有实战引擎'));
      if (engine.status === 'ready') { touch(); return Promise.resolve(engine.info); }
      if (booting) return booting;
      if (engine.status === 'failed' && (Date.now() < engine.retryAt || engine.tries >= engine.maxTries)) {
        return Promise.reject(new Error('实战引擎没有起来（' + engine.error + '）' + (engine.tries >= engine.maxTries ? '，自动重试用完了，在面板顶上点「重试引擎」' : '，' + Math.ceil((engine.retryAt - Date.now()) / 1000) + ' 秒后自动再试')));
      }
      engine.status = 'loading';
      engine.error = '';
      const myBoot = ++bootSeq;
      const run = (async () => {
        const appUrl = scriptUrl(BUNDLE_RE);
        if (!appUrl) throw new Error('还没找到游戏脚本，等游戏加载完再试');
        let langUrl = scriptUrl(LANG_RE);
        if (!langUrl) {
          // 游戏当前不是简体中文界面：从启动脚本里查语言包地址
          try { const boot = await text(new URL('../boot.js', appUrl).href); const m = /"zh-Hans":\["(https:\/\/[^"]+)"\]/.exec(boot); if (m) langUrl = m[1]; } catch (e) { langUrl = ''; }
        }
        const [src, lang] = await Promise.all([bundleText(appUrl), langUrl ? text(langUrl).catch(() => '') : '']);
        if (myBoot !== bootSeq) throw new Error('引擎已关闭');
        await openFrame();
        if (myBoot !== bootSeq) throw new Error('引擎已关闭');
        let bootTimer = null;
        const info = await Promise.race([
          call('boot', { src, lang, bundle: BUNDLE_RE.exec(appUrl)[1] }),
          new Promise((_, rej) => { bootTimer = root.setTimeout(() => rej(new Error('引擎启动超时')), BOOT_TIMEOUT); }),
        ]).finally(() => { if (bootTimer) root.clearTimeout(bootTimer); });
        if (myBoot !== bootSeq) throw new Error('引擎已关闭');
        engine.info = info;
        engine.status = 'ready';
        engine.tries = 0;
        engine.retryAt = 0;
        touch();
        return info;
      })().catch((e) => {
        if (myBoot !== bootSeq) throw e;
        engine.status = 'failed';
        engine.error = String((e && e.message) || e);
        // 游戏脚本还没插进页面不算一次失败（页面还在加载），隔 5 秒再看
        const notYet = /还没找到游戏脚本/.test(engine.error);
        if (!notYet) engine.tries++;
        engine.retryAt = Date.now() + (notYet ? 5000 : [15000, 60000, 180000, 600000][Math.min(engine.tries - 1, 3)]);
        if (PCC.rec && !notYet) PCC.rec.log('sys', '实战引擎没有起来（第 ' + engine.tries + ' 次）：' + engine.error, false);
        closeFrame();
        throw e;
      }).finally(() => { if (booting === run) booting = null; });
      booting = run;
      return run;
    },
    async call(cmd, args, onProgress) {
      await engine.ensure();
      touch();
      // 载入存档时顺带把校准好的游戏时钟偏移交给副本
      if (cmd === 'load' && PCC.clockOffset) { args = Object.assign({}, args, { clock: PCC.clockOffset() }); engine.clockSent = args.clock; }
      return call(cmd, args, onProgress);
    },
    /* 把当前存档同步给沙盒；存档没变、引擎也没重启过就跳过，并发调用共享同一次 in-flight load */
    async sync() {
      await engine.ensure();
      if (!PCC.save || !PCC.save.raw) return;
      const serial = PCC.save.serial;
      if (loadedFor === engine.info && loadedSerial === serial) {
        if (PCC.clockOffset && engine.clockSent !== PCC.clockOffset()) {
          engine.clockSent = PCC.clockOffset();
          await engine.call('clock', { offset: engine.clockSent });
        }
        return;
      }
      if (syncing && syncing.serial === serial && syncing.info === engine.info) return syncing.p;
      const info = engine.info;
      const p = engine.call('load', { save: PCC.save.raw }).then(() => {
        loadedFor = info;
        loadedSerial = serial;
        // 拉取游戏真实宝石池，让地下预测与当前版本完全一致（失败则静默回退静态规则）
        engine.call('gemPools').then((pools) => {
          if (PCC.underground && PCC.underground.setLivePools) PCC.underground.setLivePools(pools, serial);
        }).catch(() => {});
      }).finally(() => { if (syncing && syncing.p === p) syncing = null; });
      syncing = { serial, info, p };
      return p;
    },
    cancelAll() { if (port) { try { port.postMessage({ id: ++seq, cmd: 'cancel', args: { all: true } }); } catch (e) { /* ignore */ } } },
    dispose() { bootSeq++; booting = null; loadedFor = null; loadedSerial = -1; syncing = null; closeFrame(); if (engine.status !== 'failed') engine.status = 'idle'; engine.info = null; },
  };
  let loadedFor = null, loadedSerial = -1, syncing = null;

  const CALL_IDLE_MS = 180000;
  function call(cmd, args, onProgress) {
    return new Promise((resolve, reject) => {
      if (!port) { reject(new Error('引擎已关闭')); return; }
      const id = ++seq;
      const entry = { resolve, reject, onProgress, timer: null };
      const arm = () => {
        if (entry.timer) root.clearTimeout(entry.timer);
        if (cmd === 'boot' || cmd === 'cancel') return;
        entry.timer = root.setTimeout(() => {
          if (!pending.delete(id)) return;
          if (port) { try { port.postMessage({ id: ++seq, cmd: 'cancel', args: { job: id } }); } catch (e) { /* ignore */ } }
          reject(new Error('引擎指令超时：' + cmd));
        }, CALL_IDLE_MS);
      };
      entry.arm = arm;
      arm();
      pending.set(id, entry);
      try {
        port.postMessage({ id, cmd, args });
      } catch (e) {
        if (entry.timer) root.clearTimeout(entry.timer);
        pending.delete(id);
        reject(e);
      }
    });
  }
  function openFrame() {
    closeFrame();
    return new Promise((resolve, reject) => {
      const token = randToken();
      const host = doc.createElement('div');
      host.id = 'pcc-engine';
      host.style.cssText = 'display:none!important';
      const shadow = host.attachShadow({ mode: 'closed' });
      const iframe = doc.createElement('iframe');
      iframe.setAttribute('aria-hidden', 'true');
      iframe.tabIndex = -1;
      if (runtime) iframe.src = runtime.getURL('sandbox/engine.html') + '#' + token;
      else {
        // 独立的源、只能跑脚本；页面策略不许联网、不许加载任何外部资源
        iframe.setAttribute('sandbox', 'allow-scripts');
        iframe.srcdoc = '<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\' \'unsafe-eval\'; worker-src blob:"><script>self.__PCC_TOKEN=' + JSON.stringify(token) + ';</' + 'script>' +
          embed.engine.map((src) => '<script>' + src.replace(/<\/script/gi, '<\\/script') + '</' + 'script>').join('') + '</head><body></body></html>';
      }
      frameTimer = root.setTimeout(() => { frameTimer = null; reject(new Error('引擎沙盒没有响应')); }, 15000);
      iframe.addEventListener('load', () => {
        const channel = new MessageChannel();
        channel.port1.onmessage = (event) => {
          const msg = event.data || {};
          if (msg.hello) { root.clearTimeout(frameTimer); frameTimer = null; port = channel.port1; resolve(); return; }
          // 队列通知没有业务数据。只给仍存在的请求重置空闲计时，不完成请求或调用页面进度回调。
          if (Array.isArray(msg.queuePulse)) {
            for (const id of msg.queuePulse) pending.get(id)?.arm();
            return;
          }
          const p = pending.get(msg.id);
          if (!p) return;
          if ('progress' in msg) { if (p.arm) p.arm(); if (p.onProgress) { try { p.onProgress(msg.progress); } catch (e) { /* ignore */ } } return; }
          if (p.timer) root.clearTimeout(p.timer);
          pending.delete(msg.id);
          if (msg.ok) p.resolve(msg.result); else p.reject(new Error(msg.error || '引擎出错'));
        };
        try { iframe.contentWindow.postMessage({ type: 'pcc-port', token }, '*', [channel.port2]); } catch (e) { root.clearTimeout(frameTimer); frameTimer = null; reject(e); }
      }, { once: true });
      iframe.addEventListener('error', () => { root.clearTimeout(frameTimer); frameTimer = null; reject(new Error('引擎沙盒加载失败')); }, { once: true });
      shadow.appendChild(iframe);
      doc.documentElement.appendChild(host);
      frame = host;
    });
  }
  function closeFrame() {
    root.clearTimeout(idleTimer);
    root.clearTimeout(frameTimer);
    frameTimer = null;
    for (const p of pending.values()) { if (p.timer) root.clearTimeout(p.timer); p.reject(new Error('引擎已关闭')); }
    pending.clear();
    if (port) { try { port.close(); } catch (e) { /* ignore */ } }
    port = null;
    if (frame) frame.remove();
    frame = null;
  }
  /* 闲置 8 分钟后释放（那份游戏副本要占几十 MB 内存） */
  function touch() {
    root.clearTimeout(idleTimer);
    idleTimer = root.setTimeout(() => { if (!pending.size) engine.dispose(); else touch(); }, 8 * 60000);
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
