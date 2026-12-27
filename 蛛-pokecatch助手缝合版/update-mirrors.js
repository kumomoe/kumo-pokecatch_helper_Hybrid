(function (root) {
  'use strict';

  var REPO_OWNER = 'kumomoe';
  var REPO_NAME = 'kumo-pokecatch_helper_Hybrid';
  var DEFAULT_BRANCH = 'main';
  var LAST_MIRROR_KEY = 'spiderUpdateLastMirrorV1';

  var MIRRORS = [
    { id: 'raw-github', label: 'raw.githubusercontent.com', type: 'raw', base: 'https://raw.githubusercontent.com/' },
    { id: 'github-raw', label: 'github.com (原生)', type: 'github-raw', base: 'https://github.com/' },
    { id: 'fastly-jsdelivr', label: 'fastly.jsdelivr.net', type: 'jsdelivr', base: 'https://fastly.jsdelivr.net/' },
    { id: 'testingcf-jsdelivr', label: 'testingcf.jsdelivr.net', type: 'jsdelivr', base: 'https://testingcf.jsdelivr.net/' },
    { id: 'cdn-jsdelivr', label: 'cdn.jsdelivr.net', type: 'jsdelivr', base: 'https://cdn.jsdelivr.net/' },
    { id: 'ghfast', label: 'ghfast.top', type: 'ghproxy', base: 'https://ghfast.top/' },
    { id: 'gh-proxy', label: 'gh-proxy.com', type: 'ghproxy', base: 'https://gh-proxy.com/' },
    { id: 'chenc', label: 'github.chenc.dev', type: 'ghproxy', base: 'https://github.chenc.dev/' },
    { id: 'keleyaa', label: 'ghp.keleyaa.com', type: 'ghproxy', base: 'https://ghp.keleyaa.com/' },
    { id: 'z321-g', label: 'g.z321.cc.cd', type: 'ghproxy', base: 'https://g.z321.cc.cd/' },
    { id: 'z321-777', label: '777.z321.cc.cd', type: 'ghproxy', base: 'https://777.z321.cc.cd/' },
    { id: 'xsadwsd', label: 'xsadwsd.kdns.fr', type: 'ghproxy', base: 'https://xsadwsd.kdns.fr/' },
    { id: 'yylx', label: 'git.yylx.win', type: 'ghproxy', base: 'https://git.yylx.win/' },
    { id: 'acmsz', label: 'gh.acmsz.top', type: 'ghproxy', base: 'https://gh.acmsz.top/' },
    { id: 'jjj', label: 'gh.jjj.gv.uy', type: 'ghproxy', base: 'https://gh.jjj.gv.uy/' },
    { id: 'blfrp', label: 'g.blfrp.cn', type: 'ghproxy', base: 'https://g.blfrp.cn/' }
  ];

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
    } else if (mirror.type === 'github-raw') {
      url = mirror.base + REPO_OWNER + '/' + REPO_NAME + '/raw/' + safeRef + '/' + safePath;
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

  function fetchWithTimeout(url, timeoutMs, outerSignal) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs);
    var onOuterAbort = function () { ctrl.abort(); };
    if (outerSignal) {
      if (outerSignal.aborted) {
        clearTimeout(timer);
        ctrl.abort();
      } else {
        outerSignal.addEventListener('abort', onOuterAbort, { once: true });
      }
    }
    return fetch(url, {
      cache: 'no-store',
      credentials: 'omit',
      signal: ctrl.signal
    }).finally(function () {
      clearTimeout(timer);
      if (outerSignal) outerSignal.removeEventListener('abort', onOuterAbort);
    });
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

  async function fetchAcrossList(list, runner, opts) {
    var batchSize = (opts && opts.batchSize) || 4;
    var timeoutMs = (opts && opts.timeoutMs) || 6500;
    var saveWinner = !(opts && opts.saveWinner === false);
    var lastErr = null;
    for (var i = 0; i < list.length; i += batchSize) {
      var batch = list.slice(i, i + batchSize);
      try {
        var hit = await raceBatch(batch, runner, timeoutMs);
        if (saveWinner) saveLastMirrorId(hit.mirror.id);
        return hit;
      } catch (err) {
        lastErr = err;
      }
    }
    throw lastErr || new Error('所有更新节点均无法连通');
  }

  async function fetchAcrossMirrors(runner, opts) {
    var list = await orderedMirrors();
    return fetchAcrossList(list, runner, opts);
  }

  async function fetchUpdateManifest(channel, pinnedTag) {
    var beta = channel === 'beta', dev = channel === 'dev';
    if (pinnedTag && (beta || dev || !/^v\d+(?:\.\d+){1,3}$/.test(pinnedTag))) {
      throw new Error('无效的正式版回退版本');
    }
    var branch = pinnedTag || (dev ? 'dev' : beta ? 'beta' : DEFAULT_BRANCH);
    var bust = Date.now();
    // For update.json on main, prioritize live non-CDN-cached origins (native GitHub + ghproxy)
    // so new releases appear immediately without waiting for jsDelivr @main CDN cache expiry.
    var liveMirrors = MIRRORS.filter(function (m) { return m.type !== 'jsdelivr'; });
    var cdnMirrors = MIRRORS.filter(function (m) { return m.type === 'jsdelivr'; });
    var ordered = liveMirrors.concat(cdnMirrors);
    var hit = await fetchAcrossList(ordered, async function (mirror, timeoutMs, signal) {
      var url = buildUrl(mirror, branch, 'update.json', bust);
      var resp = await fetchWithTimeout(url, timeoutMs, signal);
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      var text = await resp.text();
      var json = JSON.parse(text);
      if (!json || !json.version || !json.zipPath) {
        throw new Error('清单字段不完整');
      }
      if (beta || dev) {
        if (json.channel !== channel || !/^\d+\.\d+\.\d+\.\d+$/.test(json.version) ||
            json.tag !== 'v' + json.version + '-' + channel ||
            json.zipPath !== 'releases/kumo-pokecatch-' + json.tag + '.zip' ||
            !/^[a-f0-9]{64}$/i.test(json.sha256 || '')) {
          throw new Error((dev ? '开发版' : '测试版') + '清单无效');
        }
      } else if (json.channel && json.channel !== 'stable') {
        throw new Error('正式版清单无效');
      } else if (pinnedTag && (json.tag !== pinnedTag || 'v' + json.version !== pinnedTag ||
          json.zipPath !== 'releases/kumo-pokecatch-' + pinnedTag + '.zip' ||
          !/^[a-f0-9]{64}$/i.test(json.sha256 || ''))) {
        throw new Error('回退版本清单无效');
      }
      return { data: json, url: url, ref: String(json.tag || branch) };
    }, { batchSize: 4, timeoutMs: 6500, saveWinner: !beta && !dev });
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

  async function downloadZipWithMirrors(ref, zipPath, expectedSha256, onAttempt) {
    var safeRef = ref || DEFAULT_BRANCH;
    var hit = await fetchAcrossMirrors(async function (mirror, timeoutMs, signal) {
      var url = buildUrl(mirror, safeRef, zipPath, '');
      if (typeof onAttempt === 'function') onAttempt(mirror, url);
      var resp = await fetchWithTimeout(url, timeoutMs, signal);
      if (!resp.ok) throw new Error('HTTP ' + resp.status);
      var buf = await resp.arrayBuffer();
      var u8 = new Uint8Array(buf);
      if (u8.length < 22 || u8[0] !== 0x50 || u8[1] !== 0x4b || u8[2] !== 0x03 || u8[3] !== 0x04) {
        throw new Error('返回内容不是有效 ZIP');
      }
      if (expectedSha256) {
        var actual = await sha256Hex(buf);
        if (actual && actual.toLowerCase() !== String(expectedSha256).toLowerCase()) {
          throw new Error('SHA-256 校验不一致');
        }
      }
      return { buffer: buf, url: url };
    }, { batchSize: 3, timeoutMs: 22000 });
    return {
      buffer: hit.result.buffer,
      url: hit.result.url,
      mirror: hit.mirror
    };
  }

  function hasChannelUpdate(latest, current, channel) {
    if (!latest || !current) return false;
    var installedBeta = current.endsWith(' 测试版');
    return installedBeta === (channel === 'beta') && cmpVersion(latest, current.replace(' 测试版', '')) > 0;
  }

  root.SpiderUpdateMirrors = {
    hasChannelUpdate: hasChannelUpdate,
    REPO_OWNER: REPO_OWNER,
    REPO_NAME: REPO_NAME,
    DEFAULT_BRANCH: DEFAULT_BRANCH,
    MIRRORS: MIRRORS,
    buildUrl: buildUrl,
    cmpVersion: cmpVersion,
    sha256Hex: sha256Hex,
    orderedMirrors: orderedMirrors,
    fetchUpdateManifest: fetchUpdateManifest,
    downloadZipWithMirrors: downloadZipWithMirrors
  };
})(typeof self !== 'undefined' ? self : window);
