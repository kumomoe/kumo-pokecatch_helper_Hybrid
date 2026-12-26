// 「设置」模块：按模块导出日志。日志只存成玩家自己设备上的文件，不会自动上传。
(() => {
  'use strict';

  // 模块、文件名，以及它在插件存储里的设置项。全天规划的存档和断点、好友名单、郊狼脚本不收
  const MODULES = [
    { key: 'mega', name: 'Mega 石自动刷', file: 'Mega石日志', settings: /^mega(Auto|Batch|Compact|Queue)/ },
    { key: 'casino', name: '游戏城', file: '游戏城日志', settings: /^spiderCasino/ },
    { key: 'mine', name: '地下通道', file: '矿道日志', settings: /^(mine|spiderMine)(?!Day)/ },
    { key: 'pokeblock', name: '宝可方块', file: '宝可方块日志', settings: /^spiderPokeblock/ },
    { key: 'elite', name: '战斗模拟与扫荡', file: '战斗扫荡日志', settings: /^spiderElite/ },
    { key: 'craft', name: '宝石合成', file: '宝石合成日志', settings: /^spiderCraft/ },
    { key: 'sell', name: '道具售卖', file: '道具售卖日志', settings: /^spiderSell/ },
    { key: 'loop', name: '定点循环', file: '定点循环日志', settings: /^spiderLoop/ },
    { key: 'candy', name: '自动喂糖', file: '自动喂糖日志', settings: /^spiderCandy/ },
    { key: 'filter', name: '优化', file: '优化日志', settings: /^spider(Trade|Pc|Pen|Friend(?!PinnedUids)|Filter|Family|Battle|Berry|Mega\w+Scale|MineReturnEta)/ },
    { key: 'ban', name: '禁用技能', file: '禁用技能日志', settings: /^spiderBan/ },
    { key: 'egg', name: '异色与路闪', file: '异色日志', settings: /^(spiderEgg|spiderSpiky|spiderRoad(?!Trial)|pct)/ },
    { key: 'coyote', name: '郊狼联动', file: '郊狼日志', settings: /^spiderCoyote(?!Script)/ },
  ];
  const COMMON = /^(megaFloating|megaOpenModule|spiderRefreshResume|spiderRail|megaVerifiedStaticBuild)/;
  const LARGEST = 400000;

  async function readSettings(pattern) {
    const all = await chrome.storage.local.get(null);
    return Object.fromEntries(Object.entries(all).filter(([key]) => pattern.test(key) || COMMON.test(key)).map(([key, value]) => {
      const size = JSON.stringify(value)?.length || 0;
      return [key, size > LARGEST ? '内容过长（' + size + ' 字），未导出' : value];
    }));
  }

  function environment() {
    return {
      userAgent: navigator.userAgent, cores: navigator.hardwareConcurrency, memoryGB: navigator.deviceMemory,
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
  }

  function fileName(label, version, now) {
    const pad = value => String(value).padStart(2, '0');
    return label + '-v' + version.replace(/\s*测试版$/, '') + '-' + now.getFullYear() + pad(now.getMonth() + 1) + pad(now.getDate())
      + '-' + pad(now.getHours()) + pad(now.getMinutes()) + pad(now.getSeconds()) + '.json';
  }

  async function collect(module, send) {
    const manifest = chrome.runtime.getManifest();
    const log = {
      kind: module.key === 'mine' ? '地下通道调试日志' : module.name + '日志', format: 1,
      version: manifest.version_name || manifest.version, exportedAt: new Date().toISOString(), environment: environment(),
    };
    const failed = error => ({ error: String(error?.message || error) });
    log.settings = await readSettings(module.settings).catch(failed);
    if (module.key === 'mine') {
      const reply = await send('mega-mine-calc-debug-log', {}).catch(failed);
      if (reply?.text) {
        log.game = JSON.parse(reply.text);
        log.bridge = reply.bridge;
      } else log.gameError = reply?.error || '游戏页没有回应';
    } else {
      const reply = await send('mega-log-export', { module: module.key }).catch(failed);
      if (reply?.records) Object.assign(log, reply);
      else log.gameError = reply?.error || '游戏页没有回应';
    }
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
    const list = document.getElementById('log-export-list');
    const status = document.getElementById('log-export-status');
    const copyButton = document.getElementById('log-export-copy');
    let text = '';

    async function exportModule(module, button) {
      button.disabled = true;
      status.textContent = '正在整理「' + module.name + '」的日志…';
      try {
        const log = await collect(module, send);
        text = JSON.stringify(log);
        const name = fileName(module.file, log.version, new Date());
        save(text, name);
        copyButton.hidden = false;
        status.textContent = (log.gameError ? '游戏页没有回应，只导出了插件设置。请打开游戏页后重试。' : '已导出「' + name + '」。')
          + '没有看到文件时，请点「复制日志」后粘贴发送。';
      } catch (error) {
        status.textContent = '导出失败：' + String(error?.message || error);
      } finally {
        button.disabled = false;
      }
    }

    list.append(...MODULES.map(module => {
      const row = document.createElement('div');
      row.className = 'log-export-row';
      const name = document.createElement('span');
      name.textContent = module.name;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = '导出';
      button.setAttribute('aria-label', '导出' + module.name + '日志');
      button.onclick = () => exportModule(module, button);
      row.append(name, button);
      return row;
    }));
    copyButton.onclick = async () => {
      status.textContent = await copy(text) ? '日志已复制，可以直接粘贴发送。' : '复制失败，请重新导出。';
    };
  }

  window.SpiderSettingsPanel = { setup };
})();
