// 「设置 → 这台设备支持哪些功能」：逐项真的试一遍，只说可用还是不可用。结果跟着日志一起导出
(() => {
  'use strict';
  const { SpiderCompat: compat } = window;
  const after = (ms, value) => new Promise(resolve => setTimeout(() => resolve(value), ms));

  // 和地下通道计算同一种沙盒页
  function probeSandbox() {
    return new Promise(resolve => {
      const frame = document.createElement('iframe');
      frame.hidden = true;
      frame.src = chrome.runtime.getURL('compat-probe.html');
      const finish = value => { clearTimeout(timer); removeEventListener('message', hear); frame.remove(); resolve(value); };
      const hear = event => { if (event.source === frame.contentWindow && event.data?.type === 'spider-probe-result') finish(event.data); };
      const timer = setTimeout(() => finish(null), 20000);
      addEventListener('message', hear);
      frame.onload = () => frame.contentWindow?.postMessage({ type: 'spider-probe' }, '*');
      document.body.append(frame);
    });
  }
  // 把真正的配队引擎启动一次，启动完就关
  function probeElite() {
    return new Promise(resolve => {
      let worker;
      const finish = value => { clearTimeout(timer); worker?.terminate(); resolve(value); };
      const timer = setTimeout(() => finish(null), 40000);
      try {
        worker = new Worker(new URL(chrome.runtime.getURL('elite-engine/js/worker.js')), { type: 'module' });
        worker.onmessage = event => finish(event.data?.ok === true);
        worker.onerror = () => finish(false);
        worker.postMessage({ id: 1, type: 'ping' });
      } catch { finish(false); }
    });
  }
  async function probeStorage() {
    const key = 'spiderCompatTest', value = Date.now();
    try {
      await chrome.storage.local.set({ [key]: value });
      const back = (await chrome.storage.local.get(key))[key];
      await chrome.storage.local.remove(key);
      return back === value;
    } catch { return false; }
  }
  const engineName = () => navigator.userAgentData ? 'Chrome 系' : 'GestureEvent' in window || CSS.supports('-webkit-touch-callout', 'none') ? '苹果 WebKit' : CSS.supports('-moz-appearance', 'none') ? '火狐' : '其他';

  // 每项：[编号, 名称, 结果, 说明]；结果 true 可用、false 不可用、null 还不能确定
  async function run(send, progress) {
    const rows = [], add = (id, name, ok, note = '') => { rows.push({ id, name, ok, note }); progress(rows); };
    const page = await Promise.race([Promise.resolve(send('mega-mine-compat')).catch(() => null), after(6000, null)]);
    const connected = !!page && 'script' in page;
    add('game', '读取游戏数据', connected ? page.script && page.save : null,
      !connected ? '没有连上游戏页，先打开游戏再检测'
        : !page.script ? '浏览器不让插件进入游戏页，Mega 石、地下通道、自动重挂等都不能用。请更新浏览器'
          : page.save ? '' : '插件已进入游戏页，但还没读到存档。刷新游戏页再试');
    add('float', '游戏里的悬浮窗', parent !== window ? true : page?.frame === 'ok' ? true : page?.frame === 'blocked' ? false : null,
      parent !== window || page?.frame === 'ok' ? '' : page?.frame === 'blocked' ? '被浏览器拦住了。从浏览器的扩展菜单打开，功能一样' : '还没在游戏页点开过悬浮窗');
    const saved = await probeStorage();
    add('storage', '保存设置', saved, saved ? '' : '关掉页面后设置会丢');
    const elite = await probeElite();
    add('elite', '配队模拟、一键扫荡', elite, elite ? '' : elite === null ? '等太久没有回应。关掉别的程序再检测一次' : '模拟引擎启动不了，这两页不能用');
    const box = await probeSandbox();
    // 没回应可能只是手机太慢，不当成不可用
    const mine = !box || box.worker === null ? null : box.code && box.worker;
    add('mine', '地下通道排班', mine, mine === null ? '等太久没有回应。关掉别的程序再检测一次' : mine ? '同时用 ' + window.SpiderMineCores.threads(window.SpiderMineCores.value()) + ' 个线程计算' : '浏览器不让插件在本机做这种计算，排班不能用');
    add('road', '路闪预测', connected ? page.modules : null, !connected ? '要先连上游戏页' : page.modules ? '' : '路闪的文件载入不了');
    const folder = typeof window.showDirectoryPicker === 'function' && !compat.phone;
    add('install', '一键装新版本', folder, folder ? '' : '手机和火狐没有这个功能。下载压缩包后重新安装即可');
    const alarms = !!chrome.alarms?.create;
    add('alarms', '后台检查新版本', alarms, alarms ? '' : '改成每次打开面板时检查');
    const lens = !!navigator.userAgentData && CSS.supports('backdrop-filter', 'url(#a)');
    add('lens', '边缘折射', lens && !compat.phone, lens && !compat.phone ? '' : '只是少一点装饰，不影响使用');
    return rows;
  }

  function setup(send) {
    const button = document.getElementById('compat-run'), list = document.getElementById('compat-list'), note = document.getElementById('compat-note');
    const WORD = { true: '可用', false: '不可用', null: '未确定' };
    const draw = rows => list.replaceChildren(...rows.map(row => {
      const line = document.createElement('div'), name = document.createElement('span'), result = document.createElement('b'), why = document.createElement('small');
      line.className = 'compat-row'; line.dataset.ok = String(row.ok); line.dataset.id = row.id;
      name.textContent = row.name; result.textContent = WORD[row.ok]; why.textContent = row.note;
      line.append(name, result, why);
      return line;
    }));
    button.onclick = async () => {
      button.disabled = true;
      note.textContent = '正在检测，慢的手机要半分钟…';
      try {
        const rows = await run(send, draw);
        compat.result = { at: new Date().toISOString(), engine: engineName(), touch: compat.touch, phone: compat.phone, screen: [screen.width, screen.height, devicePixelRatio], items: rows };
        note.textContent = '检测完了。导出日志时会带上这份结果。';
      } catch (error) { note.textContent = '检测中断：' + String(error?.message || error); }
      finally { button.disabled = false; button.textContent = '重新检测'; }
    };
  }
  window.SpiderCompatPanel = { setup };
})();
