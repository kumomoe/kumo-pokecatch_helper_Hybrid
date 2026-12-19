/* 日志文件：把扩展里每一次 console.log / warn / error 同时写进 txt。
 *
 * 规则（按用户要求）：
 *   1) 打开网页就在「选好的保存位置」里新建一个 闪追日志-时间.txt 并自动写；
 *   2) 关掉网页（pagehide）时把缓冲刷完并关闭文件；
 *   3) 单个文件写到 100KB 就收尾，在同一个目录里换一个新文件继续写；
 *   4) 不需要手动点“开始写”，设置里只有一个「自动写日志」开关和一个「选择保存位置」；
 *   5) 随时可以「复制当前日志」把内存里的全量日志拷走。
 *
 * 浏览器限制：第一次必须由用户手势选一次保存位置（目录）；之后句
 *   handle 存在 IndexedDB 里，刷新/重开网页会自动续用。若浏览器要求重新授权，
 *   会在用户下一次点击页面时自动申请一次（不弹我们自己的按钮）。
 */
(() => {
  if (globalThis.PCTLogFile) return;

  const MAX_LINES = 6000;          // 内存保留行数
  const KEEP_SAVED = 2000;         // 存 chrome.storage 的行数
  const FLUSH_MS = 300;            // 合并写入间隔
  const FILE_LIMIT = 100 * 1024;   // 单文件上限 100KB
  const STORE_KEY = 'pctLogBuf';
  const AUTO_KEY = 'pctLogAuto';

  let lines = [];
  let dir = null;                  // FileSystemDirectoryHandle
  let file = null;                 // 当前 FileSystemFileHandle
  let fileName = '';
  let written = 0;                 // 当前文件已写字节
  let pending = [];
  let timer = 0, flushing = false, hooking = false, opening = false;
  let state = 'idle';              // idle | writing | needDir | prompt | error
  let lastError = '';
  let restored = false;
  let auto = true;                 // 自动写日志（默认开）
  let gestureBound = false;

  const pad = (n, w = 2) => String(n).padStart(w, '0');
  function stamp(d = new Date()) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} `
      + `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.${pad(d.getMilliseconds(), 3)}`;
  }
  function fileStamp(d = new Date()) {
    return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-`
      + `${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
  }
  function byteLen(s) {
    try { return new TextEncoder().encode(s).length; } catch (e) { return s.length; }
  }

  /* 安全格式化：对象截断、循环引用不抛错、单行 */
  function fmt(v, depth = 0) {
    try {
      if (v == null) return String(v);
      const t = typeof v;
      if (t === 'string') return v;
      if (t === 'number' || t === 'boolean' || t === 'bigint') return String(v);
      if (t === 'function') return '[fn ' + (v.name || 'anonymous') + ']';
      if (v instanceof Error) return v.message || String(v);
      const seen = new WeakSet();
      const walk = (x, d) => {
        if (x == null) return x;
        const tx = typeof x;
        if (tx !== 'object') return tx === 'function' ? '[fn]' : x;
        if (seen.has(x)) return '[circular]';
        if (d > 3) return '[…]';
        seen.add(x);
        if (Array.isArray(x)) return x.slice(0, 40).map(y => walk(y, d + 1));
        const out = {};
        let n = 0;
        for (const k of Object.keys(x)) {
          if (n++ >= 30) { out['…'] = 'more'; break; }
          out[k] = walk(x[k], d + 1);
        }
        return out;
      };
      const s = JSON.stringify(walk(v, depth));
      return s == null ? String(v) : s;
    } catch (e) {
      try { return String(v); } catch (e2) { return '[unprintable]'; }
    }
  }
  function compose(level, args) {
    const body = Array.from(args || []).map(a => fmt(a)).join(' ').replace(/\s*\n\s*/g, ' ⏎ ');
    return `[${stamp()}] [${level}] ${body}`;
  }

  /* ---------- 内存缓冲 ---------- */
  let saveTimer = 0;
  function saveSoon() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = 0;
      try { chrome.storage.local.set({ [STORE_KEY]: lines.slice(-KEEP_SAVED) }).catch(() => {}); } catch (e) { /* ignore */ }
    }, 1200);
  }
  function record(level, args) {
    const line = compose(level, args);
    lines.push(line);
    if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
    enqueue([line]);
    saveSoon();
    return line;
  }

  /* ---------- 写文件 ---------- */
  function enqueue(batch) {
    if (!file || state !== 'writing') return;
    pending.push(...batch);
    if (timer) return;
    timer = setTimeout(flush, FLUSH_MS);
  }

  function header() {
    let where = '';
    try { where = location.href; } catch (e) { /* ignore */ }
    let build = '';
    try { build = (globalThis.PCTLive && PCTLive.build) || ''; } catch (e) { /* ignore */ }
    return [
      'PokeCatch · 自动闪位追踪 · 助手日志',
      `扩展版本：${build || '?'}`,
      `开始写入：${stamp()}`,
      `文件：${fileName || '?'}（单文件上限 100KB，写满自动换新文件）`,
      `页面：${where}`,
      '每行格式：[日期 时间.毫秒] [级别] 内容',
      '----------------------------------------'
    ].join('\n') + '\n';
  }

  async function newFile() {
    if (!dir) return false;
    if (opening) return false;
    opening = true;
    try {
      const base = `闪追日志-${fileStamp()}`;
      let name = `${base}.txt`;
      for (let n = 2; n < 50; n++) {
        try { await dir.getFileHandle(name); name = `${base}-${n}.txt`; }
        catch (e) { break; }
      }
      const h = await dir.getFileHandle(name, { create: true });
      file = h; fileName = name; written = 0;
      const w = await h.createWritable({ keepExistingData: false });
      const head = header();
      await w.write(head);
      await w.close();
      written = byteLen(head);
      state = 'writing';
      lastError = '';
      return true;
    } finally {
      opening = false;
    }
  }

  async function roll() {
    try {
      await newFile();
    } catch (e) {
      state = 'error';
      lastError = '换新文件失败：' + (e && e.message ? e.message : e);
    }
  }

  async function flush() {
    timer = 0;
    if (flushing || !file || state !== 'writing' || !pending.length) return;
    flushing = true;
    let buf = pending;
    pending = [];
    try {
      /* 按 100KB 切：装不下就先换新文件，这批日志一条都不丢。 */
      while (buf.length && file && state === 'writing') {
        const room = FILE_LIMIT - written;
        const part = [];
        let size = 0;
        while (buf.length) {
          const n = byteLen(buf[0]) + 1;
          if (size + n > room && part.length) break;
          if (size + n > room && !part.length) break;
          part.push(buf.shift());
          size += n;
        }
        if (!part.length) {
          await roll();
          if (!file || state !== 'writing') break;
          continue;
        }
        const chunk = part.join('\n') + '\n';
        const f = await file.getFile();
        const w = await file.createWritable({ keepExistingData: true });
        await w.seek(f.size);
        await w.write(chunk);
        await w.close();
        written = f.size + byteLen(chunk);
      }
    } catch (e) {
      state = 'error';
      lastError = '写文件失败：' + (e && e.message ? e.message : e);
      try { console.warn('[PCT-LOGFILE] ' + lastError); } catch (e2) { /* ignore */ }
    } finally {
      flushing = false;
      if (state === 'writing' && (pending.length || buf.length)) {
        if (buf.length) pending = buf.concat(pending);
        timer = setTimeout(flush, FLUSH_MS);
      }
    }
  }

  /* ---------- IndexedDB ---------- */
  function openDb() {
    return new Promise((resolve, reject) => {
      try {
        const r = indexedDB.open('pctLogFile', 2);
        r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('h')) r.result.createObjectStore('h'); };
        r.onsuccess = () => resolve(r.result);
        r.onerror = () => reject(r.error);
      } catch (e) { reject(e); }
    });
  }
  async function idbGet(key) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('h', 'readonly');
      const q = tx.objectStore('h').get(key);
      q.onsuccess = () => resolve(q.result || null);
      q.onerror = () => reject(q.error);
    });
  }
  async function idbSet(key, val) {
    const db = await openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction('h', 'readwrite');
      if (val == null) tx.objectStore('h').delete(key);
      else tx.objectStore('h').put(val, key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => reject(tx.error);
    });
  }

  /* 第一次选目录（需要用户手势） */
  async function pickDir() {
    try {
      if (typeof window.showDirectoryPicker !== 'function') {
        return { ok: false, text: '浏览器不支持选目录写文件，只能用「复制当前日志」' };
      }
      const d = await window.showDirectoryPicker({ mode: 'readwrite', id: 'pctLogDir' });
      dir = d;
      try { await idbSet('dir', d); } catch (e) { /* ignore */ }
      const p = await d.queryPermission({ mode: 'readwrite' });
      if (p !== 'granted') {
        const q = await d.requestPermission({ mode: 'readwrite' });
        if (q !== 'granted') return { ok: false, text: '未获授权写入该目录' };
      }
      await newFile();
      auto = true;
      try { chrome.storage.local.set({ [AUTO_KEY]: true }); } catch (e) { /* ignore */ }
      return { ok: true, text: `日志目录：${d.name} · 当前文件 ${fileName}` };
    } catch (e) {
      if (e && e.name === 'AbortError') return { ok: false, text: '已取消选择目录', cancelled: true };
      lastError = '选择目录失败：' + (e && e.message ? e.message : e);
      return { ok: false, text: lastError };
    }
  }

  /* 页面加载时自动恢复：有目录 + 已授权 → 直接新建文件开写 */
  async function resume() {
    if (file && state === 'writing') return { ok: true, state };
    if (opening) return { ok: true, state };
    if (!auto) { state = 'idle'; return { ok: true, state }; }
    let d = dir;
    if (!d) {
      try { d = await idbGet('dir'); } catch (e) { d = null; }
    }
    if (!d) { state = 'needDir'; return { ok: true, state }; }
    dir = d;
    try {
      let p = await d.queryPermission({ mode: 'readwrite' });
      if (p === 'granted') {
        await newFile();
        return { ok: true, state: 'writing' };
      }
      state = 'prompt';
      bindGesture();
      return { ok: true, state: 'prompt' };
    } catch (e) {
      state = 'needDir';
      return { ok: false, state: 'needDir' };
    }
  }

  /* 浏览器要求重新授权时：等用户下一次点击/按键自动申请一次，不让用户找按钮 */
  function bindGesture() {
    if (gestureBound) return;
    gestureBound = true;
    const tryGrant = async () => {
      if (state !== 'prompt' || !dir) return;
      try {
        const p = await dir.requestPermission({ mode: 'readwrite' });
        if (p === 'granted') await newFile();
      } catch (e) { /* 等下一次手势 */ }
    };
    document.addEventListener('pointerdown', tryGrant, true);
    document.addEventListener('keydown', tryGrant, true);
  }

  async function stop() {
    if (timer) { clearTimeout(timer); timer = 0; }
    if (file) { try { await flush(); } catch (e) { /* ignore */ } }
    file = null; fileName = ''; pending = []; written = 0;
    if (state === 'writing') state = 'idle';
    return { ok: true, text: '已停止写日志文件' };
  }

  async function setAuto(on) {
    auto = !!on;
    try { chrome.storage.local.set({ [AUTO_KEY]: auto }); } catch (e) { /* ignore */ }
    if (!auto) { await stop(); return { ok: true, text: '已关闭自动写日志' }; }
    const r = await resume();
    return { ok: true, text: r.state === 'writing' ? `已开始写 ${fileName}` : '已开启，等选保存位置' };
  }

  function text() {
    return [header().trimEnd(), ...lines].join('\n') + '\n';
  }

  function status() {
    return {
      state, file: fileName, lines: lines.length, pending: pending.length,
      error: lastError, auto, dir: dir ? (dir.name || '') : '', bytes: written,
      limit: FILE_LIMIT
    };
  }

  /* ---------- 挂 console ---------- */
  function install() {
    if (hooking || globalThis.__PCT_LOG_HOOKED__) return;
    hooking = true;
    globalThis.__PCT_LOG_HOOKED__ = true;
    for (const level of ['log', 'info', 'warn', 'error']) {
      const orig = console[level];
      if (typeof orig !== 'function') continue;
      console[level] = function (...args) {
        try { record(level, args); } catch (e) { /* 日志永不影响主流程 */ }
        try { return orig.apply(console, args); } catch (e) { return undefined; }
      };
    }
    try {
      chrome.storage.local.get([STORE_KEY, AUTO_KEY], v => {
        if (typeof v?.[AUTO_KEY] === 'boolean') auto = v[AUTO_KEY];
        if (restored) return;
        restored = true;
        const old = v && v[STORE_KEY];
        if (Array.isArray(old) && old.length) lines = old.concat(lines).slice(-MAX_LINES);
        resume().catch(() => {});
      });
    } catch (e) { /* ignore */ }
    try { window.addEventListener('pagehide', () => { try { stop(); } catch (e) { /* ignore */ } }); } catch (e) { /* ignore */ }
  }

  globalThis.PCTLogFile = { install, pickDir, resume, stop, setAuto, status, text, record, setDir };

  /* 直接给一个已授权的目录句柄（面板/测试用），立即新建文件开写。 */
  async function setDir(d) {
    if (!d) return { ok: false, text: '没有目录句柄' };
    dir = d;
    await newFile();
    try { await idbSet('dir', d); } catch (e) { /* 存不下也能写 */ }
    auto = true;
    return { ok: true, text: `日志目录：${d.name || ''} · 当前文件 ${fileName}` };
  }

  install();
})();
