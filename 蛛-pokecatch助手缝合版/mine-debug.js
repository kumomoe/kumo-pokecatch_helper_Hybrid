// 地下通道调试日志：只在测试版显示红色导出按钮，正式版（版本名不带「测试版」）什么也不做。
// 日志只存成玩家自己设备上的文件，不会自动上传。
(() => {
  'use strict';
  const isBeta = () => {
    try { return /测试版$/.test(chrome.runtime.getManifest().version_name || ''); } catch { return false; }
  };
  // 地下通道的选项；全天规划的存档和断点不收
  const settingKey = /^(mine|spiderMine)(?!Day)/;
  const largest = 400000;

  async function readSettings() {
    const all = await chrome.storage.local.get(null);
    return Object.fromEntries(Object.entries(all).filter(([key]) => settingKey.test(key)).map(([key, value]) => {
      const size = JSON.stringify(value)?.length || 0;
      return [key, size > largest ? '内容过长（' + size + ' 字），未导出' : value];
    }));
  }

  function environment() {
    const nav = navigator;
    return {
      userAgent: nav.userAgent, cores: nav.hardwareConcurrency, memoryGB: nav.deviceMemory,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
  }

  function fileName(version, now) {
    const pad = value => String(value).padStart(2, '0');
    return '矿道日志-v' + version.replace(/\s*测试版$/, '') + '-' + now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate()) +
      '-' + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds()) + '.json';
  }

  async function collect(send) {
    const manifest = chrome.runtime.getManifest();
    const log = { kind: '地下通道调试日志', format: 1, version: manifest.version_name || manifest.version, exportedAt: new Date().toISOString(), environment: environment() };
    try { log.settings = await readSettings(); } catch (error) { log.settings = { error: String(error?.message || error) }; }
    const reply = await send('mega-mine-calc-debug-log', {}).catch(error => ({ error: String(error?.message || error) }));
    if (reply?.text) {
      log.game = JSON.parse(reply.text);
      log.bridge = reply.bridge;
    } else log.gameError = reply?.error || '游戏页没有回应';
    return log;
  }

  function save(text, name) {
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch {}
    const area = document.createElement('textarea');
    area.value = text;
    area.style.cssText = 'position:fixed;inset:0;opacity:0';
    document.body.append(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    return copied;
  }

  function setup(send) {
    if (!isBeta()) return;
    const bar = document.createElement('div');
    bar.className = 'mine-debug-bar';
    const button = document.createElement('button');
    button.id = 'mine-debug-export';
    button.type = 'button';
    button.textContent = '导出日志';
    const status = document.createElement('span');
    status.setAttribute('role', 'status');
    const intro = '配队有问题时点这里，把文件发给作者。只含地下通道配队数据，不含昵称和好友名字。';
    status.textContent = intro;
    const copyButton = document.createElement('button');
    copyButton.id = 'mine-debug-copy';
    copyButton.type = 'button';
    copyButton.textContent = '复制日志';
    copyButton.hidden = true;
    let text = '';
    button.onclick = async () => {
      button.disabled = true;
      status.textContent = '正在整理日志…';
      try {
        const log = await collect(send);
        text = JSON.stringify(log);
        const name = fileName(log.version, new Date());
        save(text, name);
        copyButton.hidden = false;
        status.textContent = (log.gameError ? '游戏页没有回应，只导出了插件设置。请打开游戏页后重试。' : '已导出「' + name + '」。') + '没有看到文件时，请点「复制日志」。';
      } catch (error) {
        status.textContent = '导出失败：' + String(error?.message || error);
      } finally {
        button.disabled = false;
      }
    };
    copyButton.onclick = async () => {
      status.textContent = await copy(text) ? '日志已复制，可以直接粘贴发送。' : '复制失败，请重新导出。';
    };
    bar.append(button, copyButton, status);
    document.querySelector('#mine-module > .module-header').after(bar);
  }

  window.SpiderMineDebug = { setup };
})();
