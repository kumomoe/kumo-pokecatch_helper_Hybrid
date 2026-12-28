(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var rollback = params.get('rollback');
  var channel = rollback === null && params.get('channel') === 'beta' ? 'beta' : 'stable';
  document.documentElement.dataset.channel = channel;
  document.getElementById('installer-channel').textContent = channel === 'beta' ? '测试版' : '正式版';
  document.getElementById('channel-' + channel).setAttribute('aria-current', 'page');

  var core = window.SpiderInstaller;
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
      return window.SpiderUpdateMirrors.installedVersion(m);
    } catch (e) {
      return '';
    }
  }

  var show = window.SpiderUpdateMirrors.showVersion;

  function canOneClick() {
    return typeof window.showDirectoryPicker === 'function';
  }

  async function verifyPluginDir(handle) {
    var fh = await handle.getFileHandle('manifest.json');
    var file = await fh.getFile();
    var m = JSON.parse(await file.text());
    if (!/^蛛-/.test(m.name || '')) throw new Error('「' + handle.name + '」里装的不是这个插件，请选插件自己的文件夹');
    return { name: String(m.name || ''), ver: window.SpiderUpdateMirrors.showVersion(window.SpiderUpdateMirrors.installedVersion(m)) };
  }

  function showPickedDir(text, bad) {
    var el = $('dir-name');
    if (!el) return;
    el.textContent = text || '';
    el.className = 'picked' + (bad ? ' bad' : '');
    if ($('step1')) $('step1').classList.toggle('done', !!text && !bad);
  }

  /* ---------------- UI Paint ---------------- */
  function paint() {
    var cur = getCurVer();
    $('cur-ver').textContent = cur ? show('v' + cur) : '—';

    var latest = state && state.latest ? String(state.latest) : '';
    var installedBeta = cur.endsWith(' 测试版');
    var matchesChannel = installedBeta === (channel === 'beta');
    var hasNew = rollback === null && window.SpiderUpdateMirrors.hasChannelUpdate(latest, cur, channel);
    document.documentElement.toggleAttribute('data-update-available', hasNew);
    $('btn-apply').classList.toggle('primary', hasNew);
    $('btn-download-zip').classList.toggle('primary', hasNew);
    var verEl = $('new-ver');
    if (rollback !== null) {
      verEl.textContent = latest ? '回退目标 ' + show('v' + latest) : (busy ? '正在读取回退版本…' : '暂未获取到回退版本');
      verEl.className = 'ver-to';
    } else if (hasNew) {
      verEl.textContent = '发现新版本 ' + show('v' + latest);
      verEl.className = 'ver-to is-new';
    } else if (latest) {
      verEl.textContent = (matchesChannel ? '已是最新 ' : channel === 'beta' ? '测试版 ' : '正式版 ') + show('v' + latest);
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
    $('btn-apply').textContent = !latest ? '一键覆盖安装' : (!matchesChannel ? (channel === 'beta' ? '覆盖安装测试版 ' : '切回正式版 ') : hasNew ? '一键覆盖安装 ' : '重新覆盖安装 ') + show('v' + latest);
    if (rollback !== null) {
      $('btn-apply').textContent = latest ? '确认回退 ' + show('v' + latest) : '确认回退';
      $('btn-download-zip').textContent = latest ? '下载 ' + show('v' + latest) + ' ZIP' : '下载回退 ZIP';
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
        if (!window.SpiderUpdateMirrors.canRollback(rollback) ||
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
      await core.idbSet(HANDLE_KEY, handle);
      showPickedDir('已选择：' + handle.name + '（v' + (info.ver || '?') + '）', false);
      setMsg('插件文件夹已记住，以后每次更新直接点「一键覆盖安装」即可。', 'ok');
    } catch (e) {
      if (e && e.name === 'AbortError') return;
      showPickedDir('这不是插件文件夹，请选里面有 manifest.json 的那一层', true);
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
      var perm = await core.queryPerm(dirHandle);
      if (perm !== 'granted') perm = await core.requestPerm(dirHandle);
      if (perm !== 'granted') throw new Error('未获得文件夹写入权限，请重新点击并允许修改文件');
      await verifyPluginDir(dirHandle);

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
      var pack = await core.openPackage(dl.buffer);
      var targetBeta = String(pack.manifest.version_name || '').endsWith(' 测试版');
      if (targetBeta !== (channel === 'beta') || pack.manifest.version !== state.latest) {
        throw new Error('安装包版本或通道与更新清单不符');
      }

      logLine('开始覆盖写入 ' + pack.files.length + ' 个文件（manifest.json 最后写入）…');
      await core.writePackage(dirHandle, pack, function (done, total, rel) {
        setBar(35 + Math.round((done / total) * 60), 100, '写入 ' + done + ' / ' + total + '：' + rel);
      });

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
      a.download = state.zipName || ('蛛-重构版-' + show('v' + state.latest) + '.zip');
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
      var saved = await core.idbGet(HANDLE_KEY);
      if (saved) {
        dirHandle = saved;
        try {
          var p = await core.queryPerm(saved);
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
