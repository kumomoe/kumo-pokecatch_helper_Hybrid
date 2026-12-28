(function (root) {
  'use strict';

  var REPO_OWNER = 'kumomoe';
  var REPO_NAME = 'kumo-pokecatch_helper_Hybrid';
  var DEFAULT_BRANCH = 'main';
  var NO_BETA = '现在没有测试版';
  var LAST_MIRROR_KEY = 'spiderUpdateLastMirrorV1';

  var MIRRORS = [
    { id: 'raw-github', label: 'raw.githubusercontent.com', type: 'raw', base: 'https://raw.githubusercontent.com/' },
    { id: 'fastly-jsdelivr', label: 'fastly.jsdelivr.net', type: 'jsdelivr', base: 'https://fastly.jsdelivr.net/' },
    { id: 'testingcf-jsdelivr', label: 'testingcf.jsdelivr.net', type: 'jsdelivr', base: 'https://testingcf.jsdelivr.net/' },
    { id: 'cdn-jsdelivr', label: 'cdn.jsdelivr.net', type: 'jsdelivr', base: 'https://cdn.jsdelivr.net/' },
    { id: 'ghfast', label: 'ghfast.top', type: 'ghproxy', base: 'https://ghfast.top/' },
    { id: 'gh-proxy', label: 'gh-proxy.com', type: 'ghproxy', base: 'https://gh-proxy.com/' },
    { id: 'chenc', label: 'github.chenc.dev', type: 'ghproxy', base: 'https://github.chenc.dev/' },
    { id: 'keleyaa', label: 'ghp.keleyaa.com', type: 'ghproxy', base: 'https://ghp.keleyaa.com/' },
    { id: 'z321-g', label: 'g.z321.cc.cd', type: 'ghproxy', owner: 'z321', base: 'https://g.z321.cc.cd/' },
    { id: 'z321-777', label: '777.z321.cc.cd', type: 'ghproxy', owner: 'z321', base: 'https://777.z321.cc.cd/' },
    { id: 'xsadwsd', label: 'xsadwsd.kdns.fr', type: 'ghproxy', base: 'https://xsadwsd.kdns.fr/' },
    { id: 'yylx', label: 'git.yylx.win', type: 'ghproxy', base: 'https://git.yylx.win/' },
    { id: 'acmsz', label: 'gh.acmsz.top', type: 'ghproxy', base: 'https://gh.acmsz.top/' },
    { id: 'jjj', label: 'gh.jjj.gv.uy', type: 'ghproxy', base: 'https://gh.jjj.gv.uy/' },
    { id: 'blfrp', label: 'g.blfrp.cn', type: 'ghproxy', base: 'https://g.blfrp.cn/' }
  ];

  // 更新清单要带签名：私钥只在作者手里，这里是公钥。镜像站改了清单或换了安装包，签名就对不上
  var SIGN_KEY = 'MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEcXMvhOXcovYQOHc/k9whkxrP+xzV7sqr1qQKWQLAolKR4WOUCuiOt5erVgyTBlp4ldFr66M1QPsFH9nuclZ+Zw==';
  // 开始签名以前发的版本，认安装包的指纹
  var UNSIGNED = {
    'v13.15': 'f81045947b91c95f1c96bc2d76913520c5efaabab4faf7dcfc2b38ddbfe23970',
    'v12.96': '479af55f93bc69ea0df64eb6eb20f1226c7564180c8aef0db41fdde8ed914364',
    'v12.95': 'a087131f28b5a3061b7ebf08208f2387e8c4f3c31fb4a752f215402c45e6d58d',
    'v12.90': 'a88b7b610e38fa967a7bbed876a21b07e20f69a5f3a5e553686719e23983158e',
    'v12.89': '551737d60178daeb71e8367c03a8276a2d2b116b1ee61d48ef22306e218e329f',
    'v12.88': 'b7424f72167df794dfaaf2d831d2fe1462fadbe55807d7ca8876c6f2afeb84f4',
    'v12.50': 'ff5bcd90c68a2747bba4b4c9f981cc5db4aa91c5727847f78edcd4d3e4f25123',
    'v12.44': 'a4633a4cbf2e5116c2510d641bc64c425eca467e9d0c2bf3f17c54269e60e48c',
    'v12.43': 'ebe227fc5311299d2579c0068717fcd64e49735faa1ac45500df432eba7a19a3',
    'v12.42': '0ac048201dd2e3246bb784b37f277ed06824c7db79882afe5fb3c896487057ea',
    'v12.41': '64ec3fec3b9090a785a296038c14d0244ab0690170ec6c5e31c598c774ca36b0',
    'v12.40': 'e80b8b66419c011eb0add2b3784d259f33a632d617c61620ec0bc8dd46884d49',
    'v12.39': '89fd4e411698a6453aa4060ff5433b7da5f2b4937eac6583766d63cf16009b00',
    'v12.38': 'd758eaec457bf76438bf0e1e5c23737201922070540b45a8a161eb37fd9a2384',
    'v13.15.0.1-beta': '4469b19553f7d1d3f41ed3a4d12ac9ca772e89f3bdbbf016d2050bb635b57118'
  };
  var signKey = null;
  async function checkSigned(data) {
    if (UNSIGNED[data.tag]) {
      if (UNSIGNED[data.tag] !== String(data.sha256).toLowerCase()) throw new Error('安装包指纹不对');
      return;
    }
    var bytes = function (text) { return Uint8Array.from(atob(text), function (c) { return c.charCodeAt(0); }); };
    var curve = { name: 'ECDSA', namedCurve: 'P-256' }, subtle = root.crypto.subtle;
    signKey = signKey || subtle.importKey('spki', bytes(SIGN_KEY), curve, false, ['verify']);
    // 除签名以外的每一项都算在内，和 scripts/update-sign.js 里的写法必须一致
    var text = JSON.stringify(Object.keys(data).filter(function (key) { return key !== 'signature'; }).sort().map(function (key) { return [key, data[key]]; }));
    var ok = false;
    try { ok = await subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, await signKey, bytes(String(data.signature || '')), new TextEncoder().encode(text)); } catch (e) { /* 签名写法不对也算不对 */ }
    if (!ok) throw new Error('签名不对，不是作者发的');
  }

  function encodePath(relPath) {
    return String(relPath || '')
      .replace(/^\/+/, '')
      .split('/')
      .map(function (seg) { return encodeURIComponent(seg); })
      .join('/');
  }

  function buildUrl(mirror, ref, relPath, bust) {
    var safeRef = encodeURIComponent(String(ref || DEFAULT_BRANCH));
    var safePath = encodePath(relPath);
    var rawUrl = 'https://raw.githubusercontent.com/' + REPO_OWNER + '/' + REPO_NAME + '/' + safeRef + '/' + safePath;
    var url = '';
    if (mirror.type === 'jsdelivr') {
      url = mirror.base + 'gh/' + REPO_OWNER + '/' + REPO_NAME + '@' + safeRef + '/' + safePath;
    } else if (mirror.type === 'ghproxy') {
      url = mirror.base + rawUrl;
    } else {
      url = rawUrl;
    }
    if (bust) {
      url += (url.indexOf('?') >= 0 ? '&' : '?') + '_t=' + encodeURIComponent(String(bust));
    }
    return url;
  }

  // 重构版从 1.0 重新计数。内部编号都加 100（1.0 记成 101.0），装着旧版 13.x 的人比较大小时才认得出这是新版本
  function showVersion(version) {
    return String(version || '').replace(/^(v?)(\d+)/, function (all, v, major) { return Number(major) > 100 ? v + (major - 100) : all; });
  }
  // 只能退回重构版（内部编号从 101 起）；旧缝合版 13.x 不再提供
  function canRollback(tag) {
    var hit = /^v(\d+)(?:\.\d+){1,3}$/.exec(String(tag || ''));
    return !!hit && Number(hit[1]) > 100;
  }
  // 已装版本：内部编号，测试版和开发版带后缀
  function installedVersion(manifest) {
    var channel = / (?:测试版|开发版)$/.exec(manifest.version_name || '');
    return String(manifest.version || '') + (channel ? channel[0] : '');
  }

  function cmpVersion(a, b) {
    var pa = String(a || '').replace(/^v/i, '').split('.');
    var pb = String(b || '').replace(/^v/i, '').split('.');
    var len = Math.max(pa.length, pb.length);
    for (var i = 0; i < len; i++) {
      var x = parseInt(pa[i], 10) || 0;
      var y = parseInt(pb[i], 10) || 0;
      if (x !== y) return x - y;
    }
    return 0;
  }

  function readLastMirrorId() {
    return new Promise(function (resolve) {
      try {
        chrome.storage.local.get([LAST_MIRROR_KEY], function (o) {
          void chrome.runtime.lastError;
          resolve((o && o[LAST_MIRROR_KEY]) || '');
        });
      } catch (e) {
        resolve('');
      }
    });
  }

  function saveLastMirrorId(id) {
    if (!id) return;
    try {
      var o = {};
      o[LAST_MIRROR_KEY] = id;
      chrome.storage.local.set(o, function () { void chrome.runtime.lastError; });
    } catch (e) { /* ignore */ }
  }

  async function orderedMirrors() {
    var lastId = await readLastMirrorId();
    if (!lastId) return MIRRORS.slice();
    var first = [];
    var rest = [];
    for (var i = 0; i < MIRRORS.length; i++) {
      if (MIRRORS[i].id === lastId) first.push(MIRRORS[i]);
      else rest.push(MIRRORS[i]);
    }
    return first.concat(rest);
  }

  // 超时和取消一直管到内容读完为止：以前收到响应头就撤掉，内容卡住时会一直停在「检测中」。
  // idle 为真时按「多久没有新数据」计时，用于下载安装包
  async function request(url, opts, read) {
    var ctrl = new AbortController(), timer;
    var arm = function () { clearTimeout(timer); timer = setTimeout(function () { ctrl.abort(); }, opts.timeoutMs); };
    var stop = function () { ctrl.abort(); };
    if (opts.signal) {
      if (opts.signal.aborted) throw new Error('已取消');
      opts.signal.addEventListener('abort', stop, { once: true });
    }
    arm();
    try {
      var resp = await fetch(url, { cache: 'no-store', credentials: 'omit', signal: ctrl.signal });
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      return await read(resp, opts.idle ? arm : function () {});
    } finally {
      clearTimeout(timer);
      if (opts.signal) opts.signal.removeEventListener('abort', stop);
    }
  }

  async function readBytes(resp, alive) {
    if (!resp.body || !resp.body.getReader) return resp.arrayBuffer();
    var reader = resp.body.getReader(), parts = [], size = 0;
    for (;;) {
      var step = await reader.read();
      if (step.done) break;
      alive();
      parts.push(step.value);
      size += step.value.length;
    }
    var out = new Uint8Array(size), at = 0;
    parts.forEach(function (part) { out.set(part, at); at += part.length; });
    return out.buffer;
  }

  async function raceBatch(batch, runner, timeoutMs) {
    var batchCtrl = new AbortController();
    var errors = [];
    return new Promise(function (resolve, reject) {
      var pending = batch.length;
      var settled = false;
      if (!pending) {
        reject(new Error('empty batch'));
        return;
      }
      batch.forEach(function (mirror) {
        Promise.resolve()
          .then(function () { return runner(mirror, timeoutMs, batchCtrl.signal); })
          .then(function (result) {
            if (settled) return;
            settled = true;
            batchCtrl.abort();
            resolve({ mirror: mirror, result: result });
          })
          .catch(function (err) {
            errors.push(mirror.label + ': ' + (err && err.message ? err.message : String(err)));
            pending -= 1;
            if (!settled && pending === 0) {
              reject(new Error(errors.join(' | ')));
            }
          });
      });
    });
  }

  // 清单都验过签名。第三方镜像可能还是旧的：两家说得一样就用，否则等都有了回应，取最新的那份
  function agreeOn(list, runner, timeoutMs) {
    var owner = function (mirror) { return mirror.type === 'jsdelivr' ? 'jsdelivr' : mirror.owner || mirror.id; };
    return new Promise(function (resolve, reject) {
      var ctrl = new AbortController(), groups = new Map(), errors = [], left = list.length, settled = false;
      var finish = function (group) { settled = true; ctrl.abort(); resolve({ mirror: group.mirror, result: group.result }); };
      list.forEach(function (mirror) {
        Promise.resolve().then(function () { return runner(mirror, timeoutMs, ctrl.signal); }).then(function (result) {
          if (settled) return;
          var data = result.data, key = [data.version, data.tag, data.zipPath, String(data.sha256).toLowerCase()].join('|');
          var group = groups.get(key) || { mirror: mirror, result: result, owners: new Set() };
          groups.set(key, group.owners.add(owner(mirror)) && group);
          if (group.owners.size > 1) finish(group);
        }, function (err) { errors.push(mirror.label + ': ' + (err && err.message ? err.message : String(err))); }).then(function () {
          left -= 1;
          if (settled || left) return;
          var newest = Array.from(groups.values()).sort(function (a, b) { return cmpVersion(b.result.data.version, a.result.data.version); })[0];
          if (newest) finish(newest);
          else reject(new Error(errors.some(function (text) { return /签名不对|指纹不对/.test(text); }) ? '下载到的更新清单签名不对，不是作者发的，没有更新' : errors.join(' | ')));
        });
      });
    });
  }

  async function fetchUpdateManifest(channel, pinnedTag) {
    var beta = channel === 'beta', dev = channel === 'dev';
    if (pinnedTag && (beta || dev || !canRollback(pinnedTag))) {
      throw new Error('无效的正式版回退版本');
    }
    var branch = pinnedTag || (dev ? 'dev' : beta ? 'beta' : DEFAULT_BRANCH);
    var bust = Date.now();
    // For update.json on main, prioritize live non-CDN-cached origins (native GitHub + ghproxy)
    // so new releases appear immediately without waiting for jsDelivr @main CDN cache expiry.
    var official = MIRRORS.filter(function (m) { return m.type === 'raw'; });
    var others = MIRRORS.filter(function (m) { return m.type !== 'raw'; });
    var read = async function (mirror, timeoutMs, signal) {
      var url = buildUrl(mirror, branch, 'update.json', bust);
      var json = JSON.parse(await request(url, { timeoutMs: timeoutMs, signal: signal }, function (resp) { return resp.text(); }));
      if (!json || !json.version || !json.zipPath) {
        throw new Error('清单字段不完整');
      }
      if (beta && !canRollback('v' + json.version)) throw new Error(NO_BETA);
      if (beta || dev) {
        if (json.channel !== channel || !/^\d+\.\d+\.\d+\.\d+$/.test(json.version) ||
            json.tag !== 'v' + json.version + '-' + channel ||
            json.zipPath !== 'releases/kumo-pokecatch-' + json.tag + '.zip' ||
            !/^[a-f0-9]{64}$/i.test(json.sha256 || '')) {
          throw new Error((dev ? '开发版' : '测试版') + '清单无效');
        }
      } else if ((json.channel && json.channel !== 'stable') || !/^\d+(?:\.\d+){1,3}$/.test(json.version) ||
          json.tag !== 'v' + json.version || json.zipPath !== 'releases/kumo-pokecatch-' + json.tag + '.zip' ||
          !/^[a-f0-9]{64}$/i.test(json.sha256 || '')) {
        throw new Error('正式版清单无效');
      } else if (pinnedTag && (json.tag !== pinnedTag || 'v' + json.version !== pinnedTag ||
          json.zipPath !== 'releases/kumo-pokecatch-' + pinnedTag + '.zip' ||
          !/^[a-f0-9]{64}$/i.test(json.sha256 || ''))) {
        throw new Error('回退版本清单无效');
      }
      await checkSigned(json);
      return { data: json, url: url, ref: String(json.tag || branch) };
    };
    // 先单独连 GitHub，连不上才去问第三方
    var hit = await raceBatch(official, read, 6500).catch(function (err) {
      if (String(err && err.message).indexOf(NO_BETA) >= 0) throw new Error(NO_BETA);
      return agreeOn(others, read, 9000); });
    if (!beta && !dev) saveLastMirrorId(hit.mirror.id);
    return {
      manifest: hit.result.data,
      mirror: hit.mirror,
      url: hit.result.url,
      ref: hit.result.ref
    };
  }

  async function sha256Hex(buf) {
    if (!(root.crypto && root.crypto.subtle)) return '';
    var digest = await root.crypto.subtle.digest('SHA-256', buf);
    var u8 = new Uint8Array(digest);
    var out = '';
    for (var i = 0; i < u8.length; i++) {
      out += (u8[i] < 16 ? '0' : '') + u8[i].toString(16);
    }
    return out;
  }

  // 安装包约 4 MB：先比谁先响应，只让最快的那个下载，其余立即取消；它没下好再换下一批
  async function downloadZipWithMirrors(ref, zipPath, expectedSha256, onAttempt) {
    if (!expectedSha256) throw new Error('清单缺少校验值');
    var safeRef = ref || DEFAULT_BRANCH, rest = await orderedMirrors(), lastErr = null;
    while (rest.length) {
      var batch = rest.slice(0, 3), winner = null;
      try {
        var hit = await raceBatch(batch, function (mirror, timeoutMs, signal) {
          var url = buildUrl(mirror, safeRef, zipPath, '');
          return request(url, { timeoutMs: timeoutMs, signal: signal }, async function (resp) {
            if (resp.body && resp.body.cancel) await resp.body.cancel().catch(function () {});
            return url;
          });
        }, 8000);
        winner = hit.mirror;
        if (typeof onAttempt === 'function') onAttempt(winner, hit.result);
        var buf = await request(hit.result, { timeoutMs: 15000, idle: true }, readBytes);
        var u8 = new Uint8Array(buf);
        if (u8.length < 22 || u8[0] !== 0x50 || u8[1] !== 0x4b || u8[2] !== 0x03 || u8[3] !== 0x04) throw new Error('返回内容不是有效 ZIP');
        if ((await sha256Hex(buf)).toLowerCase() !== String(expectedSha256).toLowerCase()) throw new Error('SHA-256 校验不一致');
        saveLastMirrorId(winner.id);
        return { buffer: buf, url: hit.result, mirror: winner };
      } catch (err) {
        lastErr = err;
        // 这一批都没响应就整批跳过；响应了但没下好，只排除那一个
        rest = winner ? rest.filter(function (m) { return m !== winner; }) : rest.slice(3);
      }
    }
    throw lastErr || new Error('所有更新节点均无法连通');
  }

  // 开发版 1.0.0.x 是正式版 1.0 之前的试做，1.0 出来时也算有新版本
  function isNewer(latest, current) {
    var dev = / 开发版$/.test(current);
    return cmpVersion(latest, dev ? current.split('.').slice(0, 2).join('.') : current) >= (dev ? 0 : 1);
  }

  function hasChannelUpdate(latest, current, channel) {
    if (!latest || !current) return false;
    if (current.endsWith(' 开发版')) return channel !== 'beta' && isNewer(latest, current);
    var installedBeta = current.endsWith(' 测试版');
    return installedBeta === (channel === 'beta') && isNewer(latest, current);
  }

  root.SpiderUpdateMirrors = {
    hasChannelUpdate: hasChannelUpdate,
    REPO_OWNER: REPO_OWNER,
    REPO_NAME: REPO_NAME,
    DEFAULT_BRANCH: DEFAULT_BRANCH,
    MIRRORS: MIRRORS,
    buildUrl: buildUrl,
    cmpVersion: cmpVersion,
    isNewer: isNewer,
    showVersion: showVersion,
    canRollback: canRollback,
    installedVersion: installedVersion,
    sha256Hex: sha256Hex,
    orderedMirrors: orderedMirrors,
    fetchUpdateManifest: fetchUpdateManifest,
    downloadZipWithMirrors: downloadZipWithMirrors
  };
})(typeof self !== 'undefined' ? self : window);
