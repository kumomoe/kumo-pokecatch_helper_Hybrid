// 两个安装页共用：记住文件夹、读写权限、解压 ZIP、写文件
(function (root) {
  'use strict';

  var DB_NAME = 'spiderUpdaterDB';
  var DB_STORE = 'kv';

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

  // 取出安装包里属于插件的文件和清单
  async function openPackage(buf) {
    var zip = readZip(buf);
    var prefix = findManifestPrefix(zip);
    var files = zip.entries.filter(function (e) {
      return !e.name.endsWith('/') && e.name.indexOf(prefix) === 0 && e.name.length > prefix.length;
    });
    var entry = files.find(function (e) { return e.name === prefix + 'manifest.json'; });
    if (!entry) throw new Error('ZIP 内没有扩展清单');
    var manifest = JSON.parse(new TextDecoder().decode(await extractEntryBytes(zip, entry)));
    return { zip: zip, prefix: prefix, files: files, manifest: manifest };
  }

  // manifest.json 最后写：中途失败时不会变成「版本号已更新、文件却不全」
  async function writePackage(dir, pack, onFile) {
    var files = pack.files.slice().sort(function (a, b) {
      return (a.name === pack.prefix + 'manifest.json') - (b.name === pack.prefix + 'manifest.json');
    });
    for (var i = 0; i < files.length; i++) {
      var rel = files[i].name.slice(pack.prefix.length);
      await writeEntry(dir, rel, await extractEntryBytes(pack.zip, files[i]));
      if (onFile) onFile(i + 1, files.length, rel);
    }
    return files.length;
  }

  root.SpiderInstaller = { idbGet: idbGet, idbSet: idbSet, queryPerm: queryPerm, requestPerm: requestPerm, openPackage: openPackage, writePackage: writePackage };
})(window);
