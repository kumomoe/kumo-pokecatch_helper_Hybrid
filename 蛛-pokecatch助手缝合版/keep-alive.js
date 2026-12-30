// 保活与接续：断线重连、断线刷新、加载失败重试、自动点「继续」、静音保活、反挂机。最小化保持在线的另一半在 keep-main.js
(() => {
  'use strict';

  const KEY = 'spiderKeepAliveV1', LEDGER = 'spiderAutoReloads', MINUTE = 60000;
  const DEFAULTS = { reconnect: true, reload: true, retry: true, update: false, results: false, enter: true, visible: false, audio: false, active: false };
  let set = { ...DEFAULTS }, ready = false;
  const status = {}; // 给设置页显示的一句话：net 连接、audio 声音
  const note = text => globalThis.SpiderLog?.note?.('home', text);

  // 刷新次数记在标签页里，刷新后还在：30 分钟最多 3 次，两次至少隔 45 秒
  function takeReload(kind, most = 3) {
    let list = [];
    try { list = JSON.parse(sessionStorage.getItem(LEDGER)) || []; } catch {}
    list = list.filter(([at]) => Date.now() - at < 30 * MINUTE);
    const same = list.filter(item => item[1] === kind);
    if (same.length >= most || Date.now() - (list.at(-1)?.[0] || 0) < 45000) return false;
    try { sessionStorage.setItem(LEDGER, JSON.stringify([...list, [Date.now(), kind]])); } catch { return false; }
    return true;
  }
  // 插件自己刷新的，正在刷的任务要能接着做，和「刷新网页后接着做」开没开无关
  const markReload = () => { try { sessionStorage.setItem('spiderSelfReload', String(Date.now())); } catch {} };
  function reload() {
    markReload();
    location.reload();
  }
  // 网站真的能打开才值得刷新，否则刷出来是一张白页
  const reachable = () => fetch(location.origin + '/', { method: 'HEAD', cache: 'no-store' }).then(reply => reply.ok, () => false);

  /* ---------- 断线 ---------- */
  let badSince = 0, tries = 0, nextTry = 0, checking = false;
  async function checkNet() {
    if (checking || !set.reconnect && !set.reload && !set.visible) return;
    checking = true;
    try {
      const net = await globalThis.SpiderMain('net-state');
      if (!net?.ready || !net.owner) return;
      if (net.stuck && set.enter && !net.risky && takeReload('stuck')) {
        note('最小化时停在一个特效里，刷新页面');
        await globalThis.SpiderMain('save-now');
        reload();
        return;
      }
      const bad = net.state === 'error' || !navigator.onLine;
      status.net = !navigator.onLine ? '电脑没有联网' : net.state === 'error' ? '云存档没连上，正在重试' : net.state === 'lost' ? '登录过期了，请在游戏里重新登录' : net.state === 'off' ? '没有登录，只存在本机' : '连接正常';
      if (!bad) {
        if (badSince) note('连接已恢复，断了 ' + Math.round((Date.now() - badSince) / 1000) + ' 秒');
        badSince = tries = nextTry = 0;
        return;
      }
      const now = Date.now();
      badSince ||= now;
      if (!navigator.onLine) return;
      if (set.reconnect && now - badSince >= 15000 && now >= nextTry) {
        tries++;
        nextTry = now + Math.min(120000, 8000 + tries * 8000);
        note('断线重连，第 ' + tries + ' 次');
        await globalThis.SpiderMain('net-retry');
      }
      // 断了 3 分钟还没好，才考虑刷新；正在打的内容离开会作废时不刷新
      if (set.reload && now - badSince >= 3 * MINUTE && !net.risky && await reachable() && takeReload('net')) {
        note('断线超过 3 分钟，刷新页面');
        await globalThis.SpiderMain('save-now');
        reload();
      }
    } finally { checking = false; }
  }

  // 只识别已核对的结果页，拒绝通用确认、开蛋、选奖励和交易窗口。
  let checkingDialog = false, lastButton = null, appeared = 0;
  async function checkDialog() {
    if (checkingDialog || !set.update && !set.results) return;
    const modal = document.querySelector('#modal-root.open .dexcard-modal');
    const button = modal?.querySelector('.modal-actions > button:only-child');
    if (!button || button.disabled || !button.getClientRects().length || modal.querySelector('input,select,textarea')) return;
    if (button !== lastButton) { lastButton = button; appeared = Date.now(); return; }
    if (Date.now() - appeared < 1000) return;
    const update = modal.matches('.up-modal') && button.matches('.primary');
    const result = button.matches('.gold') && (modal.matches('.gf-modal,.cr-back:not(.tw-back),.ug-recap') ||
      modal.matches('.oc-modal') && /^(太棒了[！!]|Super\s*!|Great!)$/i.test(button.textContent.trim()) ||
      modal.querySelector('.dc-head .shiny-mk, .dc-head .dc-new') && modal.querySelector('.dc-hero.caught') && /^(继续|繼續|continue|continuer|continuar|weiter|fortfahren|계속|続ける|続行)$/i.test(button.textContent.trim()));
    if (!(update ? set.update : set.results && result)) return;
    checkingDialog = true;
    try {
      const net = await globalThis.SpiderMain('net-state');
      if (!net?.ready || !net.owner) return;
      if (update) {
        if (net.risky || globalThis.SpiderOffline?.busy() || !navigator.onLine) return;
        const saved = await globalThis.SpiderMain('save-now');
        if (!saved?.ok || !set.update || !button.isConnected || !takeReload('update')) return;
        markReload();
      }
      if (button.isConnected && !button.disabled && modal.closest('#modal-root.open') && (update ? set.update : set.results)) {
        note(update ? '游戏更新，点击重新加载' : '确认游戏结算：' + button.textContent.trim());
        button.click();
        lastButton = null;
      }
    } catch (error) { note('等待游戏弹窗就绪：' + error.message); }
    finally { checkingDialog = false; }
  }

  /* ---------- 加载失败 ---------- */
  let failSince = 0;
  async function checkBoot() {
    const box = document.getElementById('boot-fail');
    const blank = document.readyState === 'complete' && !document.getElementById('app');
    if (!box && !blank) { failSince = 0; return; }
    failSince ||= Date.now();
    if (!set.retry || Date.now() - failSince < (box ? 6000 : 30000)) return;
    failSince = Date.now();
    if (!await reachable() || !takeReload('boot', 6)) return;
    note('游戏没有加载出来，自动重试');
    const button = document.querySelector('#boot-fail button');
    // 点它也是整页刷新，要接着做的记号先留好
    if (button) { markReload(); button.click(); }
    else reload();
  }

  /* ---------- 标题页 ---------- */
  let title = null, titleSince = 0, clicks = 0;
  // 离线抓神兽要停在标题页等时间，由它自己点，这边不点；它还没载入时先等一等
  function held() {
    const offline = globalThis.SpiderOffline;
    if (!offline) return performance.now() < 20000;
    const { running, phase } = offline.handle({});
    return running && phase !== 'paused';
  }
  function checkTitle() {
    const box = document.querySelector('.title-fx'), button = box?.querySelector('.ti-go');
    if (!button) { title = null; return; }
    if (title !== box) { title = box; titleSince = Date.now(); clicks = 0; }
    // 没有存档时这个按钮是「新游戏」，不能替玩家点
    if (!set.enter || clicks >= 5 || Date.now() - titleSince < 2500 * (clicks + 1) || held() || !globalThis.SpiderSave?.read()?.trainer?.id) return;
    clicks++;
    button.click();
    if (clicks === 1) note('自动点了标题页的「继续」');
  }

  /* ---------- 静音保活、反挂机 ---------- */
  let audio = null, lastInput = Date.now(), nextMove = 0;
  function startAudio() {
    if (!set.audio) return;
    try {
      if (!audio) {
        audio = new AudioContext();
        const tone = audio.createOscillator(), volume = audio.createGain();
        tone.frequency.value = 25;
        volume.gain.value = 0.001;
        tone.connect(volume).connect(audio.destination);
        tone.start();
      }
      void audio.resume().catch(() => {});
    } catch { audio = null; }
  }
  function stopAudio() {
    void audio?.close().catch(() => {});
    audio = null;
  }
  const touched = event => {
    if (!event.isTrusted) return;
    lastInput = Date.now();
    // 浏览器规定要玩家点过页面才能放声音
    if (set.audio && event.type !== 'pointermove' && audio?.state !== 'running') startAudio();
  };
  for (const type of ['pointerdown', 'keydown', 'pointermove']) window.addEventListener(type, touched, { capture: true, passive: true });
  function checkActive() {
    status.audio = !set.audio ? '' : audio?.state === 'running' ? '正在生效' : '点一下游戏页面后生效';
    const now = Date.now();
    if (!set.active || now - lastInput < MINUTE || now < nextMove) return;
    nextMove = now + 20000 + Math.random() * 20000;
    document.body?.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: Math.random() * innerWidth, clientY: Math.random() * innerHeight }));
  }

  /* ---------- 设置 ---------- */
  // 内容脚本里的 document 和游戏页是两份，刷石、循环这些任务看的是这一份，也要改
  function pretend(on) {
    if (on) {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    } else {
      delete document.hidden;
      delete document.visibilityState;
    }
  }
  function apply(saved) {
    set = { ...DEFAULTS, ...saved };
    try {
      if (set.visible) localStorage.setItem('spiderKeepVisible', '1');
      else localStorage.removeItem('spiderKeepVisible');
    } catch {}
    pretend(set.visible);
    document.dispatchEvent(new CustomEvent('spider-keep-visible'));
    // 刷新后浏览器一般还认之前的点击，先直接试；不行就等玩家下一次点页面
    if (set.audio) startAudio();
    else stopAudio();
  }
  void chrome.storage.local.get(KEY).then(saved => { apply(saved[KEY]); ready = true; }).catch(() => { ready = true; });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[KEY]) apply(changes[KEY].newValue);
  });
  globalThis.SpiderKeepStatus = () => ({ ...status });

  setInterval(() => {
    if (!ready) return;
    checkTitle();
    checkActive();
    void checkBoot();
    void checkDialog();
  }, 1000);
  setInterval(() => { if (ready && globalThis.SpiderMain) void checkNet(); }, 10000);
})();
