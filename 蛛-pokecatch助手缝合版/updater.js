(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var rollback = params.get('rollback');
  var channel = rollback === null && params.get('channel') === 'beta' ? 'beta' : 'stable';
  document.documentElement.dataset.channel = channel;
  document.getElementById('installer-channel').textContent = channel === 'beta' ? '测试版' : '正式版';
  document.getElementById('channel-' + channel).setAttribute('aria-current', 'page');

  var DB_NAME = 'spiderUpdaterDB';
  var DB_STORE = 'kv';
  var HANDLE_KEY = 'pluginDirHandle';

  var dirHandle = null;
  var state = null;
  var busy = false;

  function $(id) { return document.getElementById(id); }

  function logLine(text, tone) {
    var box = $('log');
    if (!box) return;
    var li = document.createElement('li');
    li.textContent = text;
    if (tone) li.className = tone;
    box.appendChild(li);
    box.scrollTop = box.scrollHeight;
  }

  function setMsg(text, tone) {
    var el = $('msg');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'msg' + (tone ? ' ' + tone : '');
  }

  function setBar(done, total, label) {
    var pct = total > 0 ? Math.max(0, Math.min(100, Math.round(done * 100 / total))) : 0;
    if ($('bar')) $('bar').style.width = pct + '%';
    if ($('bar-t')) $('bar-t').textContent = label || (total > 0 ? done + ' / ' + total + '（' + pct + '%）' : '待开始');
  }

  function bg(msg) {
    return new Promise(function (resolve) {
      try {
        chrome.runtime.sendMessage(msg, function (r) {
          void chrome.runtime.lastError;
          resolve(r || {});
        });
      } catch (e) {
        resolve({});
      }
    });
  }

  function getCurVer() {
    try {
      var m = chrome.runtime.getManifest();
      return String(m.version_name || m.version || '');
    } catch (e) {
      return '';
    }
  }

  function canOneClick() {
    return typeof window.showDirectoryPicker === 'function';
  }

  /* ---------------- IndexedDB ---------------- */
  function openDb() {
    return new Promise(function (resolve, reject) {
      var req;
      try { req = indexedDB.open(DB_NAME, 1); } catch (e) { reject(e); return; }
      req.onupgradeneeded = function () {
        try { req.result.createObjectStore(DB_STORE); } catch (e) { /* exists */ }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error || new Error('IndexedDB 打开失败')); };
    });
  }

  function idbGet(key) {
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(DB_STORE, 'readonly');
          var req = tx.objectStore(DB_STORE).get(key);
          req.onsuccess = function () { resolve(req.result || null); };
          req.onerror = function () { resolve(null); };
        } catch (e) { resolve(null); }
      });
    }).catch(function () { return null; });
  }

  function idbSet(key, val) {
    return openDb().then(function (db) {
      return new Promise(function (resolve) {
        try {
          var tx = db.transaction(DB_STORE, 'readwrite');
          tx.objectStore(DB_STORE).put(val, key);
          tx.oncomplete = function () { resolve(true); };
          tx.onerror = function () { resolve(false); };
        } catch (e) { resolve(false); }
      });
    }).catch(function () { return false; });
  }

  /* ---------------- File System Access ---------------- */
  async function queryPerm(handle) {
    try {
      if (typeof handle.queryPermission !== 'function') return 'granted';
      return await handle.queryPermission({ mode: 'readwrite' });
    } catch (e) { return 'prompt'; }
  }

  async function requestPerm(handle) {
    try {
      if (typeof handle.requestPermission !== 'function') return 'granted';
      return await handle.requestPermission({ mode: 'readwrite' });
    } catch (e) { return 'denied'; }
  }

  async function verifyPluginDir(handle) {
    var fh = await handle.getFileHandle('manifest.json');
    var file = await fh.getFile();
    var m = JSON.parse(await file.text());
    return { name: String(m.name || ''), ver: String(m.version_name || m.version || '') };
  }

  function showPickedDir(text, bad) {
    var el = $('dir-name');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'picked' + (bad ? ' bad' : '');
    if ($('step1')) $('step1').classList.toggle('done', !!text && !bad);
  }

  /* ---------------- Pure-JS ZIP Reader ---------------- */
  function readZip(buf) {
    var u8 = new Uint8Array(buf);
    var dv = new DataView(buf);
    var eocd = -1;
    var low = Math.max(0, u8.length - 22 - 65535);
    for (var i = u8.length - 22; i >= low; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error('下载的文件不是有效 ZIP');
    var count = dv.getUint16(eocd + 10, true);
    var p = dv.getUint32(eocd + 16, true);
    var dec = new TextDecoder('utf-8');
    var entries = [];
    for (var n = 0; n < count; n++) {
      if (p + 46 > u8.length || dv.getUint32(p, true) !== 0x02014b50) {
        throw new Error('ZIP 中央目录损坏（第 ' + (n + 1) + ' 条）');
      }
      var e = {
        method: dv.getUint16(p + 10, true),
        csize: dv.getUint32(p + 20, true),
        nlen: dv.getUint16(p + 28, true),
        elen: dv.getUint16(p + 30, true),
        clen: dv.getUint16(p + 32, true),
        lho: dv.getUint32(p + 42, true)
      };
      e.name = dec.decode(u8.subarray(p + 46, p + 46 + e.nlen)).replace(/\\/g, '/');
      p += 46 + e.nlen + e.elen + e.clen;
      entries.push(e);
    }
    return { u8: u8, dv: dv, entries: entries };
  }

  async function extractEntryBytes(z, e) {
    if (z.dv.getUint32(e.lho, true) !== 0x04034b50) throw new Error('ZIP 条目损坏：' + e.name);
    var lnlen = z.dv.getUint16(e.lho + 26, true);
    var lelen = z.dv.getUint16(e.lho + 28, true);
    var off = e.lho + 30 + lnlen + lelen;
    var raw = z.u8.subarray(off, off + e.csize);
    if (e.method === 0) return raw;
    if (e.method !== 8) throw new Error('不支持的压缩方法 ' + e.method + '：' + e.name);
    if (typeof DecompressionStream !== 'function') {
      throw new Error('当前浏览器不支持内置解压（缺少 DecompressionStream），请使用下方下载 ZIP 手动导入');
    }
    var stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  function findManifestPrefix(z) {
    var best = null;
    for (var i = 0; i < z.entries.length; i++) {
      var name = z.entries[i].name;
      if (!/(^|\/)manifest\.json$/.test(name)) continue;
      var pre = name.slice(0, name.length - 'manifest.json'.length);
      if (best === null || pre.length < best.length) best = pre;
    }
    if (best === null) throw new Error('ZIP 包内未找到 manifest.json');
    return best;
  }

  async function writeEntry(rootDir, relPath, bytes) {
    var parts = relPath.split('/').filter(function (s) { return s && s !== '.'; });
    var dir = rootDir;
    for (var i = 0; i < parts.length - 1; i++) {
      dir = await dir.getDirectoryHandle(parts[i], { create: true });
    }
    var fh = await dir.getFileHandle(parts[parts.length - 1], { create: true });
    var w = await fh.createWritable();
    try {
      await w.write(bytes);
      await w.close();
    } catch (e) {
      try { await w.abort(); } catch (e2) { /* ignore */ }
      throw e;
    }
  }

  /* ---------------- UI Paint ---------------- */
  function paint() {
    var cur = getCurVer();
    $('cur-ver').textContent = cur ? ('v' + cur) : '—';

    var latest = state && state.latest ? String(state.latest) : '';
    var installedBeta = cur.endsWith(' 测试版');
    var matchesChannel = installedBeta === (channel === 'beta');
    var hasNew = rollback === null && window.SpiderUpdateMirrors.hasChannelUpdate(latest, cur, channel);
    document.documentElement.toggleAttribute('data-update-available', hasNew);
    $('btn-apply').classList.toggle('primary', hasNew);
    $('btn-download-zip').classList.toggle('primary', hasNew);
    var verEl = $('new-ver');
    if (rollback !== null) {
      verEl.textContent = latest ? '回退目标 v' + latest : (busy ? '正在读取回退版本…' : '暂未获取到回退版本');
      verEl.className = 'ver-to';
    } else if (hasNew) {
      verEl.textContent = '发现新版本 v' + latest;
      verEl.className = 'ver-to is-new';
    } else if (latest) {
      verEl.textContent = matchesChannel ? '已是最新 v' + latest : (channel === 'beta' ? '测试版 v' : '正式版 v') + latest;
      verEl.className = 'ver-to';
    } else {
      verEl.textContent = '暂未检测到云端版本';
      verEl.className = 'ver-to';
    }

    var meta = [];
    if (state && state.mirrorLabel) meta.push('当前最快节点：' + state.mirrorLabel);
    if (state && state.sha256) meta.push('SHA-256：' + state.sha256.slice(0, 12) + '…');
    if (state && state.error && !latest) meta.push('错误：' + state.error);
    $('meta-line').textContent = meta.length ? meta.join(' · ') : '点击「重新检查更新」获取云端版本信息。';

    var notesEl = $('notes');
    var items = (state && Array.isArray(state.changelog)) ? state.changelog.filter(Boolean) : [];
    notesEl.replaceChildren.apply(notesEl, items.map(function (line) {
      var li = document.createElement('li');
      li.textContent = line;
      return li;
    }));

    var link = $('zip-link');
    if (state && state.downloadUrl) {
      link.href = state.downloadUrl;
      link.textContent = state.downloadUrl;
    } else {
      link.href = '#';
      link.textContent = '尚未获取到下载链接';
    }

    var fsaOk = canOneClick();
    var hasZip = !!(state && state.zipPath);
    $('btn-pick').disabled = busy || !fsaOk;
    $('btn-apply').disabled = busy || !fsaOk || !dirHandle || !hasZip;
    $('btn-apply').textContent = latest && !matchesChannel ? (channel === 'beta' ? '覆盖安装测试版 v' : '切回正式版 v') + latest : hasNew ? ('一键覆盖安装 v' + latest) : (latest ? ('重新覆盖安装 v' + latest) : '一键覆盖安装');
    if (rollback !== null) {
      $('btn-apply').textContent = latest ? '确认回退 v' + latest : '确认回退';
      $('btn-download-zip').textContent = latest ? '下载 v' + latest + ' ZIP' : '下载回退 ZIP';
      $('btn-recheck').textContent = '重新读取回退版本';
    }
    $('btn-download-zip').disabled = busy || !hasZip;
    $('btn-recheck').disabled = busy;

    var note = $('unsupported-note');
    if (!fsaOk) {
      note.style.display = '';
      note.textContent = '当前浏览器未开放「网页写文件夹」权限（File System Access API），属于手机浏览器或精简内核的正常表现。请直接使用上方的「一键下载新版 ZIP」+「打开扩展管理」两步安装。';
    } else {
      note.style.display = 'none';
    }
  }

  /* ---------------- Actions ---------------- */
  async function loadState(force) {
    busy = true;
    paint();
    try {
      if (rollback !== null) {
        var current = getCurVer();
        if (!/^v\d+(?:\.\d+){1,3}$/.test(rollback) ||
            (!current.endsWith(' 测试版') && window.SpiderUpdateMirrors.cmpVersion(rollback, current) >= 0)) {
          state = {error:'请选择低于当前版本的正式版'};
          return;
        }
        try {
          var hit = await window.SpiderUpdateMirrors.fetchUpdateManifest('stable', rollback);
          var manifest = hit.manifest;
          state = {
            latest:manifest.version, tag:manifest.tag, zipPath:manifest.zipPath,
            zipName:manifest.zipName, sha256:manifest.sha256, changelog:manifest.changelog,
            mirrorLabel:hit.mirror.label,
            downloadUrl:window.SpiderUpdateMirrors.buildUrl(hit.mirror, hit.ref, manifest.zipPath, '')
          };
        } catch (error) {
          state = {error:'无法读取 ' + rollback + ' 的回退清单，请重新检查。'};
        }
        return;
      }
      var r = await bg({ type: force || channel === 'beta' ? 'spider-update-check' : 'spider-update-state', force: !!force, channel: channel });
      state = (r && r.state) || {};
      if (channel === 'stable' && !force && !state.latest) {
        var r2 = await bg({ type: 'spider-update-check', force: true });
        state = (r2 && r2.state) || state;
      }
    } finally {
      busy = false;
      paint();
    }
  }

  async function pickFolder() {
    if (!canOneClick()) return;
    try {
      var handle = await window.showDirectoryPicker({ mode: 'readwrite' });
      var info = await verifyPluginDir(handle);
      dirHandle = handle;
      await idbSet(HANDLE_KEY, handle);
      showPickedDir('已选择：' + handle.name + '（v' + (info.ver || '?') + '）', false);
      setMsg('插件文件夹已记住，以后每次更新直接点「一键覆盖安装」即可。', 'ok');
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      showPickedDir('所选目录缺少 manifest.json，请选 蛛-pokecatch助手缝合版 文件夹本身', true);
      setMsg('选择失败：' + (e && e.message ? e.message : String(e)), 'err');
    }
    paint();
  }

  async function applyOneClick() {
    if (busy || !dirHandle || !state || !state.zipPath) return;
    busy = true;
    $('log').replaceChildren();
    setMsg('', '');
    setBar(0, 100, '准备下载…');
    paint();

    try {
      var perm = await queryPerm(dirHandle);
      if (perm !== 'granted') perm = await requestPerm(dirHandle);
      if (perm !== 'granted') throw new Error('未获得文件夹写入权限，请重新点击并允许修改文件');

      var ref = state.tag || window.SpiderUpdateMirrors.DEFAULT_BRANCH;
      logLine('开始多节点测速下载 ' + state.zipPath + '（ref: ' + ref + '）…');
      setBar(10, 100, '多节点自动择优下载 ZIP…');

      var dl = await window.SpiderUpdateMirrors.downloadZipWithMirrors(
        ref,
        state.zipPath,
        state.sha256 || '',
        function (mirror) { logLine('尝试节点：' + mirror.label); }
      );
      logLine('下载并校验成功！命中节点：' + dl.mirror.label + '（' + dl.buffer.byteLength.toLocaleString() + ' 字节）', 'ok');

      setBar(35, 100, '正在解析 ZIP…');
      var zip = readZip(dl.buffer);
      var prefix = findManifestPrefix(zip);
      var fileEntries = zip.entries.filter(function (e) {
        return !e.name.endsWith('/') && e.name.indexOf(prefix) === 0 && e.name.length > prefix.length;
      });
      var manifestEntry = fileEntries.find(function (entry) { return entry.name === prefix + 'manifest.json'; });
      if (!manifestEntry) throw new Error('ZIP 内没有扩展清单');
      var target = JSON.parse(new TextDecoder().decode(await extractEntryBytes(zip, manifestEntry)));
      var targetBeta = String(target.version_name || '').endsWith(' 测试版');
      if (targetBeta !== (channel === 'beta') || target.version !== state.latest) {
        throw new Error('安装包版本或通道与更新清单不符');
      }

      // Put manifest.json LAST so partial failure never fakes an upgraded version
      fileEntries.sort(function (a, b) {
        var am = a.name.slice(prefix.length) === 'manifest.json' ? 1 : 0;
        var bm = b.name.slice(prefix.length) === 'manifest.json' ? 1 : 0;
        return am - bm;
      });

      logLine('开始覆盖写入 ' + fileEntries.length + ' 个文件（manifest.json 最后写入）…');
      for (var i = 0; i < fileEntries.length; i++) {
        var entry = fileEntries[i];
        var rel = entry.name.slice(prefix.length);
        var bytes = await extractEntryBytes(zip, entry);
        await writeEntry(dirHandle, rel, bytes);
        setBar(35 + Math.round(((i + 1) / fileEntries.length) * 60), 100, '写入 ' + (i + 1) + ' / ' + fileEntries.length + '：' + rel);
      }

      setBar(100, 100, '全部文件写入完成，正在重载插件并刷新游戏页…');
      logLine('写入完成！正在重载插件并自动刷新已打开的游戏页面…', 'ok');
      setMsg((rollback === null ? '更新安装完成！' : '回退安装完成！') + '即将自动重载插件并刷新游戏页。', 'ok');

      var gameTabIds = [];
      try {
        var tabs = await chrome.tabs.query({
          url: [
            'https://pokecatch-online.app/*',
            'https://pokecatch-online.pages.dev/*',
            'https://pokecatch-online.netlify.app/*'
          ]
        });
        gameTabIds = (tabs || []).map(function (t) { return t.id; }).filter(function (id) { return typeof id === 'number'; });
      } catch (e) { /* ignore */ }

      await bg({ type: 'spider-update-reload', tabs: gameTabIds });
    } catch (err) {
      logLine('安装失败：' + (err && err.message ? err.message : String(err)), 'err');
      setMsg('覆盖安装未完成：' + (err && err.message ? err.message : String(err)), 'err');
      setBar(0, 100, '已中止');
    } finally {
      busy = false;
      paint();
    }
  }

  async function downloadZipForMobile() {
    if (busy || !state || !state.zipPath) return;
    busy = true;
    paint();
    setMsg('正在通过多线路加速节点下载新版 ZIP…', '');
    try {
      var ref = state.tag || window.SpiderUpdateMirrors.DEFAULT_BRANCH;
      var dl = await window.SpiderUpdateMirrors.downloadZipWithMirrors(ref, state.zipPath, state.sha256 || '');
      var blob = new Blob([dl.buffer], { type: 'application/zip' });
      var objUrl = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = objUrl;
      a.download = state.zipName || ('蛛-v' + (state.latest || 'latest') + '-缝合版.zip');
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(objUrl); }, 30000);
      setMsg('已通过 ' + dl.mirror.label + ' 下载完成！请点击「打开扩展管理」导入刚下载的 ZIP。', 'ok');
    } catch (err) {
      setMsg('多节点下载失败：' + (err && err.message ? err.message : String(err)) + '，可尝试直接点击上方直链。', 'err');
    } finally {
      busy = false;
      paint();
    }
  }

  function openExtensionsPage() {
    try {
      chrome.tabs.create({ url: 'chrome://extensions/' }, function () {
        void chrome.runtime.lastError;
      });
      setMsg('已尝试打开扩展管理；若浏览器未自动跳转，请在地址栏输入 chrome://extensions。', 'ok');
    } catch (e) {
      setMsg('当前浏览器不允许扩展代开管理页，请手动打开浏览器的「扩展程序」页面。', 'warn');
    }
  }

  async function init() {
    $('btn-recheck').addEventListener('click', function () { void loadState(true); });
    $('btn-pick').addEventListener('click', function () { void pickFolder(); });
    $('btn-apply').addEventListener('click', function () { void applyOneClick(); });
    $('btn-download-zip').addEventListener('click', function () { void downloadZipForMobile(); });
    $('btn-open-ext').addEventListener('click', openExtensionsPage);

    if (canOneClick()) {
      var saved = await idbGet(HANDLE_KEY);
      if (saved) {
        dirHandle = saved;
        try {
          var p = await queryPerm(saved);
          if (p === 'granted') {
            var info = await verifyPluginDir(saved);
            showPickedDir('已记住：' + saved.name + '（v' + (info.ver || '?') + '）', false);
          } else {
            showPickedDir('已记住：' + saved.name + '（点击覆盖安装时将确认写入权限）', false);
          }
        } catch (e) {
          showPickedDir('已记住：' + saved.name, false);
        }
      }
    }

    await loadState(false);
  }

  void init();
})();
