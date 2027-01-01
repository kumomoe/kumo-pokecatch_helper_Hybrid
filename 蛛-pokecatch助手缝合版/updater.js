// 安装页：正式版更新、退回旧版共用。最大的那个按钮永远是「下一步」
(() => {
  'use strict';
  const $ = id => document.getElementById(id), api = window.SpiderUpdateMirrors, core = window.SpiderInstaller;
  const params = new URLSearchParams(location.search), rollback = params.get('rollback'), dev = rollback === null && params.get('channel') === 'dev';
  const HANDLE_KEY = 'pluginDirHandle', DEV = ' 开发版', canWrite = typeof window.showDirectoryPicker === 'function';
  const GAME = ['https://pokecatch-online.app/*', 'https://pokecatch-online.pages.dev/*', 'https://pokecatch-online.netlify.app/*'];
  const show = version => api.showVersion(String(version || '')).replace(/^v/, '');
  let dir = null, target = null, busy = false, done = false, fault = '', wrong = false;

  const bg = msg => new Promise(resolve => {
    try { chrome.runtime.sendMessage(msg, resp => { void chrome.runtime.lastError; resolve(resp || {}); }); } catch { resolve({}); }
  });
  const installed = () => { try { return api.installedVersion(chrome.runtime.getManifest()); } catch { return ''; } };
  // 正式版只往新的装。更新源没同步时会给旧的，要装旧版只能从更新记录里选（rollback）
  const older = version => rollback === null && !dev && api.cmpVersion(version, api.stableOf(installed())) < 0;
  const STALE = version => '更新源还没同步，给的是 ' + show(version) + '，比现在装的旧。过一会儿再试。想退回旧版，请到「更新」页的更新记录里选。';
  const say = (text, tone = '') => { $('say').textContent = text; $('say').className = tone; };
  function log(text, tone = '') {
    const item = document.createElement('li');
    item.textContent = text; item.className = tone;
    $('log').append(item);
    $('log').scrollTop = $('log').scrollHeight;
  }
  const bar = part => { $('bar-box').hidden = part < 0; $('bar').style.width = Math.round(Math.max(0, part) * 100) + '%'; };

  function paint() {
    const now = installed(), fresh = !!target && !dev && rollback === null && api.isNewer(target.version, now);
    $('cur-ver').textContent = show(now) || '—';
    $('new-ver').textContent = target ? show(target.version) : busy ? '…' : '—';
    $('to-name').textContent = !target ? (busy ? '正在查' : '没查到') : dev ? '开发版' : rollback !== null ? '退回到' : fresh ? '新版本' : '正式版';
    $('head').textContent = rollback !== null ? '退回旧版' : dev ? '安装开发版' : '安装更新';
    const verb = rollback !== null ? '退回 ' : fresh ? '更新到 ' : target && !dev && api.cmpVersion(target.version, now) === 0 ? '重新安装 ' : '安装 ';
    const next = done ? '装好了' : !target ? (busy ? '请稍等' : '再查一次') : !canWrite ? '下载安装包' : !dir ? '选择插件文件夹' : wrong ? '仍然写到这里' : verb + show(target.version);
    $('go').textContent = next;
    $('go').disabled = busy || done;
    $('btn-pick').hidden = !dir;
    $('btn-pick').disabled = $('zip').disabled = busy || done;
    $('btn-download-zip').disabled = busy || !target?.zipPath;
    $('folder-box').hidden = !canWrite;
    $('phone-guide').hidden = canWrite;
    $('file-box').hidden = !dev || !canWrite;
    const at = done ? 3 : !target ? 0 : canWrite && !dir ? 1 : 2;
    [...$('steps').children].forEach((step, i) => { step.className = i < at ? 'done' : i === at ? 'now' : ''; });
    $('steps').hidden = !canWrite;
    const notes = target?.notes || [];
    $('notes-box').hidden = !notes.length;
    $('notes').replaceChildren(...notes.map(text => { const li = document.createElement('li'); li.textContent = text; return li; }));
    if (!busy && !done && !fault) say(target ? '设置都会保留。装好后自动重启插件，并刷新游戏页。' : '');
  }

  // 只收三种来源：最新正式版、指定的旧正式版、开发版。清单都验过签名
  async function find(force) {
    busy = true; target = null; fault = '';
    say('正在查…');
    paint();
    try {
      if (rollback !== null && (!api.canRollback(rollback) || api.cmpVersion(rollback, installed()) >= 0)) throw Error('只能退回比现在更早的正式版。');
      const hit = rollback !== null || dev ? await api.fetchUpdateManifest(dev ? 'dev' : 'stable', rollback || undefined) : null;
      let info = hit?.manifest;
      if (!hit) {
        // 正式版用后台查到的结果；没有就让它现在查
        let state = force ? null : (await bg({ type: 'spider-update-state' })).state;
        if (!state?.latest) state = (await bg({ type: 'spider-update-check', force: true })).state;
        if (!state?.latest && state?.stale) throw Error(STALE(state.stale));
        if (!state?.latest || !api.canRollback(state.tag) || state.tag !== 'v' + state.latest) throw Error(state?.error ? '连不上更新服务器，过一会儿再试。' : '没有查到正式版，请再试一次。');
        info = { ...state, version: state.latest };
      }
      if (older(info.version)) throw Error(STALE(info.version));
      target = { version: info.version, tag: info.tag, zipPath: info.zipPath, zipName: info.zipName, sha256: info.sha256, notes: (info.changelog || []).filter(Boolean) };
      log('查到 ' + target.tag + (hit ? '，来自 ' + hit.mirror.label : info.mirrorLabel ? '，来自 ' + info.mirrorLabel : ''));
    } catch (error) {
      fault = /正式版|连不上|没有查到|更新源/.test(error.message) ? error.message : rollback !== null ? '读不到这个旧版，请再试一次。' : '连不上更新服务器，过一会儿再试。';
      log('没查到：' + error.message, 'err');
      say(fault, 'err');
    }
    busy = false;
    paint();
  }

  async function useDir(handle, remember) {
    let manifest = null;
    try { manifest = JSON.parse(await (await (await handle.getFileHandle('manifest.json')).getFile()).text()); } catch { /* 下面一起说 */ }
    if (!/^蛛-/.test(manifest?.name || '')) throw Error('「' + handle.name + '」不是这个插件的文件夹，请选里面有 manifest.json 的那一层。');
    dir = handle;
    $('dir-name').textContent = '「' + handle.name + '」，里面是 ' + show(api.installedVersion(manifest));
    if (remember) await core.idbSet(HANDLE_KEY, handle);
  }
  async function pick() {
    wrong = false;
    try { await useDir(await window.showDirectoryPicker({ mode: 'readwrite' }), true); fault = ''; }
    catch (error) { if (error?.name !== 'AbortError') { fault = error.message; say(fault, 'err'); } }
    paint();
  }
  // 往文件夹写一个临时文件，再从插件自己的地址读：读得到，说明选的就是正在运行的这一份
  async function isRunning() {
    const name = 'install-probe.txt', mark = crypto.randomUUID();
    try {
      const file = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await file.write(mark);
      await file.close();
      return await fetch(chrome.runtime.getURL(name)).then(r => r.text()).catch(() => '') === mark;
    } catch { return false; } finally { await dir.removeEntry(name).catch(() => {}); }
  }
  const download = () => api.downloadZipWithMirrors(target.tag, target.zipPath, target.sha256, mirror => log('正在从 ' + mirror.label + ' 下载'));

  async function install() {
    busy = true; fault = '';
    paint();
    try {
      if (await core.queryPerm(dir) !== 'granted' && await core.requestPerm(dir) !== 'granted') throw Error('没有拿到写文件夹的许可，请再点一次并选「允许」。');
      await useDir(dir);
      if (older(target.version)) throw Error(STALE(target.version));
      // 选的不是浏览器正在用的那一份：先问，写进去会把那一份盖掉
      const running = await isRunning();
      if (!running && !wrong) {
        wrong = true; busy = false;
        fault = '浏览器用的不是「' + dir.name + '」这一份，还没有写入。点「换一个」选对的；要是就想把这一份换成 ' + show(target.version) + '，点「仍然写到这里」。';
        say(fault, 'warn');
        return paint();
      }
      bar(.05);
      let pack = target.pack;
      if (!pack) {
        say('正在下载…');
        const got = await download();
        log('下载好了，' + Math.round(got.buffer.byteLength / 1024) + ' KB，核对无误', 'ok');
        pack = await core.openPackage(got.buffer);
      }
      if (pack.manifest.version !== target.version || String(pack.manifest.version_name || '').endsWith(DEV) !== dev) throw Error('安装包和要装的版本对不上，没有写入。');
      await core.writePackage(dir, pack, (count, total, name) => { bar(.3 + .7 * count / total); say('正在写入 ' + count + ' / ' + total); if (count === total) log('最后写入 ' + name); });
      await useDir(dir, true);
      if (!running) {
        wrong = false;
        fault = '「' + dir.name + '」这一份写好了。浏览器用的不是它，要更新正在用的，点「换一个」选对的再装一次。';
        say(fault, 'warn');
      } else {
        done = true;
        say('装好了，正在重启插件并刷新游戏页…', 'ok');
        const tabs = await chrome.tabs.query({ url: GAME }).catch(() => []);
        await bg({ type: 'spider-update-reload', tabs: tabs.map(tab => tab.id) });
      }
    } catch (error) {
      fault = error?.message || String(error);
      log('没装成：' + fault, 'err');
      say(fault, 'err');
      bar(-1);
    }
    busy = false;
    paint();
  }
  async function saveZip() {
    if (busy || !target?.zipPath) return;
    busy = true; fault = '';
    say('正在下载…');
    paint();
    try {
      const got = await download(), url = URL.createObjectURL(new Blob([got.buffer], { type: 'application/zip' })), link = document.createElement('a');
      link.href = url;
      link.download = target.zipName || '蛛-重构版-v' + show(target.version) + '.zip';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      fault = '下载好了，到扩展管理里导入这个 ZIP。';
      say(fault, 'ok');
    } catch (error) { fault = '没下载成：' + error.message; log(fault, 'err'); say(fault, 'err'); }
    busy = false;
    paint();
  }
  function openExtensions() {
    try { chrome.tabs.create({ url: 'chrome://extensions/' }, () => { if (chrome.runtime.lastError) say('浏览器不让打开，请自己进「扩展程序」页面。', 'warn'); }); }
    catch { say('浏览器不让打开，请自己进「扩展程序」页面。', 'warn'); }
  }

  $('go').onclick = () => void (!target ? find(true) : !canWrite ? saveZip() : !dir ? pick() : install());
  $('btn-pick').onclick = () => void pick();
  $('btn-download-zip').onclick = () => void saveZip();
  $('btn-open-ext').onclick = openExtensions;
  $('zip').onchange = async event => {
    const [file] = event.target.files;
    if (!file) return;
    try {
      const pack = await core.openPackage(await file.arrayBuffer());
      if (!/^蛛-/.test(pack.manifest.name || '')) throw Error('这不是「蛛」的安装包。');
      if (!String(pack.manifest.version_name || '').endsWith(DEV)) throw Error('这不是开发版安装包。');
      target = { version: pack.manifest.version, pack, notes: [] };
      $('file-name').textContent = file.name;
      fault = '';
    } catch (error) { fault = error.message; say(fault, 'err'); }
    paint();
  };

  (async () => {
    if (canWrite) {
      const saved = await core.idbGet(HANDLE_KEY);
      if (saved && await core.queryPerm(saved) === 'granted') await useDir(saved).catch(() => {});
      else if (saved) { dir = saved; $('dir-name').textContent = '「' + saved.name + '」。安装时浏览器会再问一次许可。'; }
    }
    await find(false);
  })();
})();
