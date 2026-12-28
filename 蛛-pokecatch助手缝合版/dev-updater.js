// 开发版安装页：和正式版、测试版的安装页分开打开，装的时候一样是覆盖现在的插件文件夹
(() => {
  'use strict';
  const $ = id => document.getElementById(id), show = window.SpiderUpdateMirrors.showVersion;
  const nameOf = manifest => show(window.SpiderUpdateMirrors.installedVersion(manifest));
  // 文件夹和普通安装页共用同一个记录，选过一次就不用再选
  const core = window.SpiderInstaller, HANDLE_KEY = 'pluginDirHandle', DEV = ' 开发版';
  let dir = null, from = 'cloud', cloud = null, local = null, busy = false;

  const say = (text, tone = '') => { $('say').textContent = text; $('say').className = tone; };
  const found = (text, tone = '') => { $('found').textContent = text; $('found').className = tone; };
  const paint = () => {
    const source = from === 'cloud' ? cloud : local;
    $('install').disabled = busy || !dir || !source;
    $('install').textContent = source ? '覆盖安装 ' + show('v' + source.version) : '覆盖安装';
    $('pick').textContent = dir ? '换一个文件夹' : '选择插件文件夹';
    $('pick').disabled = $('check').disabled = $('zip').disabled = busy;
    $('cloud-row').hidden = from !== 'cloud';
    $('file-row').hidden = from !== 'file';
    for (const button of document.querySelectorAll('[data-from]')) {
      button.disabled = busy;
      button.setAttribute('aria-pressed', String(button.dataset.from === from));
    }
  };
  const showSource = () => {
    const source = from === 'cloud' ? cloud : local;
    found(source ? '找到开发版 ' + show('v' + source.version) + (source.label ? '（' + source.label + '）' : '') : from === 'cloud' ? '云端现在没有开发版。' : '');
    paint();
  };

  async function useDir(handle, remember) {
    let manifest = null;
    try { manifest = JSON.parse(await (await (await handle.getFileHandle('manifest.json')).getFile()).text()); } catch {}
    if (!/^蛛-/.test(manifest?.name || '')) throw Error('「' + handle.name + '」不是插件文件夹，请选里面有 manifest.json 的那一层。');
    dir = handle;
    $('dir').textContent = '「' + handle.name + '」，里面是 v' + nameOf(manifest);
    if (remember) await core.idbSet(HANDLE_KEY, handle);
  }
  // 往文件夹写一个临时文件，再从插件自己的地址读：读得到，说明选的就是正在运行的这一份
  async function isRunning() {
    const name = 'dev-probe.txt', mark = crypto.randomUUID();
    try {
      const file = await (await dir.getFileHandle(name, { create: true })).createWritable();
      await file.write(mark);
      await file.close();
      const text = await fetch(chrome.runtime.getURL(name)).then(r => r.text()).catch(() => '');
      return text === mark;
    } catch { return false; } finally { await dir.removeEntry(name).catch(() => {}); }
  }

  async function check() {
    cloud = null;
    if (from === 'cloud') found('正在检查…');
    try {
      const hit = await window.SpiderUpdateMirrors.fetchUpdateManifest('dev');
      cloud = { version: hit.manifest.version, label: hit.mirror.label, ref: hit.ref, manifest: hit.manifest };
    } catch {}
    if (from === 'cloud') showSource();
    else paint();
  }
  async function install() {
    busy = true;
    paint();
    say('');
    const bar = part => { $('bar').style.width = Math.round(part * 100) + '%'; };
    try {
      if (await core.queryPerm(dir) !== 'granted' && await core.requestPerm(dir) !== 'granted') throw Error('没有拿到写文件夹的权限，请再点一次并选「允许」。');
      await useDir(dir);
      const target = from === 'cloud' ? cloud : local;
      let pack = target.pack;
      if (!pack) {
        say('正在下载…');
        bar(.05);
        const got = await window.SpiderUpdateMirrors.downloadZipWithMirrors(target.ref, target.manifest.zipPath, target.manifest.sha256);
        pack = await core.openPackage(got.buffer);
        if (pack.manifest.version !== target.version || !String(pack.manifest.version_name).endsWith(DEV)) throw Error('下载到的不是开发版。');
      }
      const running = await isRunning();
      const count = await core.writePackage(dir, pack, (done, total, name) => { bar(.2 + .8 * done / total); say('写入 ' + done + ' / ' + total + '：' + name); });
      await useDir(dir, true);
      if (running) {
        say('装好了，共 ' + count + ' 个文件。正在重新载入插件并刷新游戏页…', 'ok');
        const tabs = await chrome.tabs.query({ url: ['https://pokecatch-online.app/*', 'https://pokecatch-online.pages.dev/*', 'https://pokecatch-online.netlify.app/*'] }).catch(() => []);
        chrome.runtime.sendMessage({ type: 'spider-update-reload', tabs: tabs.map(tab => tab.id) });
      } else say('写好了，但「' + dir.name + '」不是浏览器正在用的那一份。请点「换一个文件夹」选对的，再装一次。', 'warn');
    } catch (error) { say(error.message || String(error), 'err'); bar(0); }
    busy = false;
    paint();
  }

  $('pick').onclick = async () => {
    try { await useDir(await showDirectoryPicker({ mode: 'readwrite' }), true); say(''); }
    catch (error) { if (error.name !== 'AbortError') say(error.message, 'err'); }
    paint();
  };
  $('check').onclick = check;
  $('install').onclick = install;
  for (const button of document.querySelectorAll('[data-from]')) button.onclick = () => { from = button.dataset.from; showSource(); };
  $('zip').onchange = async event => {
    const file = event.target.files[0];
    local = null;
    if (!file) return showSource();
    try {
      const pack = await core.openPackage(await file.arrayBuffer());
      if (!/^蛛-/.test(pack.manifest.name || '')) throw Error('这不是「蛛」的安装包。');
      if (!String(pack.manifest.version_name).endsWith(DEV)) throw Error('这是 v' + nameOf(pack.manifest) + '，不是开发版安装包。');
      local = { version: pack.manifest.version, label: file.name, pack };
      showSource();
    } catch (error) { found(error.message, 'err'); paint(); }
  };

  (async () => {
    const manifest = chrome.runtime.getManifest();
    $('cur').textContent = 'v' + nameOf(manifest);
    if (typeof showDirectoryPicker !== 'function') {
      say('这个浏览器不能直接写文件夹。请在电脑版 Chrome 或 Edge 里安装开发版。', 'warn');
      $('pick').disabled = true;
      return;
    }
    const saved = await core.idbGet(HANDLE_KEY);
    if (saved && await core.queryPerm(saved) === 'granted') await useDir(saved).catch(() => {});
    else if (saved) { dir = saved; $('dir').textContent = '「' + saved.name + '」（覆盖安装时会再问一次权限）'; }
    paint();
    void check();
  })();
})();
