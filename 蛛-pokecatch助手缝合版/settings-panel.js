// 「设置」模块：保活与接续、存档备份、按模块导出日志。日志和备份只存成玩家自己设备上的文件，不会自动上传。
(() => {
  'use strict';

  // 模块、文件名，以及它在插件存储里的设置项。全天规划的存档和断点、好友名单、郊狼脚本不收
  const MODULES = [
    { key: 'mega', name: 'Mega 石自动刷', file: 'Mega石日志', settings: /^mega(Auto|Batch|Berry|Compact|Queue)/ },
    { key: 'casino', name: '游戏城', file: '游戏城日志', settings: /^spiderCasino/ },
    { key: 'mine', name: '地下通道', file: '矿道日志', settings: /^(mine|spiderMine)(?!Day)/ },
    { key: 'pokeblock', name: '宝可方块', file: '宝可方块日志', settings: /^spiderPokeblock/ },
    { key: 'elite', name: '战斗模拟与扫荡', file: '战斗扫荡日志', settings: /^spider(Elite(?!PrepUndo)|Story)/ },
    { key: 'craft', name: '宝石合成', file: '宝石合成日志', settings: /^spiderCraft/ },
    { key: 'sell', name: '道具售卖', file: '道具售卖日志', settings: /^spiderSell/ },
    { key: 'loop', name: '定点循环', file: '定点循环日志', settings: /^spiderLoop/ },
    { key: 'candy', name: '自动喂糖', file: '自动喂糖日志', settings: /^spiderCandy/ },
    { key: 'trade', name: '自动交换与重挂', file: '自动交换日志', settings: /^spiderTrade(Auto|Lists)/ },
    { key: 'tradeList', name: '交换清单', file: '交换清单日志', settings: /^spiderTrade(Auto|Lists)/ },
    { key: 'daily', name: '一键日常与战斗任务', file: '日常任务日志', settings: /^spider(TaskQueue|Raid|Titan|Daily)/ },
    { key: 'offline', name: '离线捕捉与助战', file: '离线捕捉日志', settings: /^spider(Offline|TitanNormalAway|TitanAway|RaidAway|EliteLend|EliteSweep|TaskQueue)/ },
    { key: 'road', name: '路闪与垫步', file: '路闪日志', settings: /^(spiderRoad(?!Trial)|spiderTaskQueue|pct)/ },
    { key: 'pen', name: '孵蛋托管', file: '孵蛋日志', settings: /^spider(Egg|PenTrain|TrainPicks|TeamTrain)/ },
    { key: 'train', name: '队伍与培育屋练级', file: '练级日志', settings: /^spider(EggKeep|PenTrain|TrainPicks|TeamTrain)/ },
    { key: 'filter', name: '优化', file: '优化日志', settings: /^spider(Pc|Pen(?!Train)|Friend(?!PinnedUids)|Filter|Family|Battle|Berry|Timeline|Mega\w+Scale|MineReturnEta)/ },
    { key: 'ban', name: '禁用技能', file: '禁用技能日志', settings: /^spiderBan/ },
    { key: 'egg', name: '异色与路闪', file: '异色日志', settings: /^(spiderEgg|spiderSpiky|spiderRoad(?!Trial)|pct)/ },
    { key: 'home', name: '总览与保活', file: '总览保活日志', settings: /^spider(KeepAlive|SaveBackup|Income|BerryKeep)/ },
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
      timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, support: window.SpiderCompat?.result || '没有检测过',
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

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  /* ---------- 保活与接续 ---------- */
  const KEEP_KEY = 'spiderKeepAliveV1', RESUME_KEY = 'spiderRefreshResume';
  // [设置名, 名称, 说明, 默认]
  const KEEP = [
    ['resume', '刷新网页后接着做', '刷新或重新进入游戏时，没做完的任务自动继续', false],
    ['enter', '进游戏自动继续', '停在标题页时自动点「继续」，不会点「新游戏」', true],
    ['reconnect', '断线重连', '云存档连不上时，每隔十几秒催游戏重连一次', true],
    ['reload', '断线自动刷新', '断了 3 分钟还没好就刷新，30 分钟内最多 3 次。正在打工厂、对战塔、联盟时不刷新', true],
    ['update', '游戏更新自动重新加载', '只点游戏的新版本提示，工厂、联盟等进行中先等结算', false],
    ['results', '自动确认获得和结算', '确认捕获异色、第一次抓到的新精灵、超级石、晶洞和工厂等结果。需要选择或消费的弹窗留给您', false],
    ['retry', '加载失败自动重试', '游戏打不开或白屏时，等网站恢复了再自动重试', true],
    ['visible', '最小化保持在线', '最小化后游戏照常打，不转成离线。要和「静音保活」「刷新网页后接着做」一起开，更费电', false],
    ['audio', '静音保活', '放一段听不见的声音，让浏览器不给后台页面降速', false],
    ['active', '反挂机活跃', '一分钟没动鼠标时，每隔半分钟左右模拟一次移动。游戏现在不检查挂机，一般不用开', false],
  ];
  function setupKeep(send) {
    const box = document.getElementById('keep-list'), status = document.getElementById('keep-status'), inputs = {};
    let set = {}, failed = '';
    async function change(key, on) {
      try {
        if (key === 'resume') await chrome.storage.local.set({ [RESUME_KEY]: on });
        else await chrome.storage.local.set({ [KEEP_KEY]: set = { ...set, [key]: on } });
        failed = '';
      } catch { inputs[key].checked = !on; failed = '没有保存，请重试。'; }
      void refresh();
    }
    box.append(...KEEP.map(([key, name, hint]) => {
      const row = el('label', 'row keep-row'), text = el('span', 'keep-text'), input = el('input', 'filter-toggle');
      input.type = 'checkbox';
      input.setAttribute('role', 'switch');
      input.disabled = true;
      input.onchange = () => void change(key, input.checked);
      inputs[key] = input;
      text.append(el('b', '', name), el('small', '', hint));
      row.append(text, input);
      return row;
    }));
    function show(saved, resume) {
      set = saved || {};
      for (const [key, , , usual] of KEEP) { inputs[key].checked = key === 'resume' ? resume === true : set[key] ?? usual; inputs[key].disabled = false; }
    }
    const read = () => chrome.storage.local.get([KEEP_KEY, RESUME_KEY]).then(values => show(values[KEEP_KEY], values[RESUME_KEY])).catch(() => { failed = '暂时读不到设置。'; });
    void read();
    chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && (changes[KEEP_KEY] || changes[RESUME_KEY])) void read(); });
    async function refresh() {
      const now = await send('mega-home-keep-status');
      const missing = inputs.visible.checked ? [['audio', '静音保活'], ['resume', '刷新网页后接着做']].filter(([key]) => !inputs[key].checked).map(([, name]) => `「${name}」`) : [];
      status.textContent = failed || [missing.length && `最小化保持在线还要打开${missing.join('和')}`, now?.net && '连接：' + now.net, now?.audio && '静音保活：' + now.audio].filter(Boolean).join('　');
    }
    return refresh;
  }

  /* ---------- 存档备份 ---------- */
  function setupBackup() {
    const byId = id => document.getElementById(id), KEY = 'spiderSaveBackup';
    const on = byId('backup-on'), held = byId('backup-held'), summary = byId('backup-summary'), box = byId('backup-list'), status = byId('backup-status');
    const ask = message => chrome.runtime.sendMessage({ type: 'spider-backup', ...message }).catch(() => null);
    const pad = value => String(value).padStart(2, '0');
    const when = at => { const d = new Date(at); return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
    const size = bytes => bytes >= 1048576 ? (bytes / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
    let seen = '';
    async function exportOne(item, button) {
      button.disabled = true;
      const reply = await ask({ op: 'get', id: item.id });
      button.disabled = false;
      if (!reply?.text) { status.textContent = reply?.error || '导出失败，请重试。'; return; }
      const d = new Date(item.at);
      const name = `存档备份-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
      save(reply.text, name);
      status.textContent = `已导出「${name}」。`;
    }
    async function refresh() {
      const data = await ask({ op: 'list' });
      if (!data?.list) { summary.textContent = data?.error || '暂时读不到备份'; return; }
      const stamp = JSON.stringify([data.list.map(item => item.id + item.at), data.held]);
      if (stamp === seen) return;
      seen = stamp;
      const { list, used } = data;
      summary.textContent = list.length ? `${list.length} 份，最近 ${when(list[0].at)}，共占 ${size(used)}` : '还没有备份';
      const stopped = data.held.at(-1);
      held.hidden = !stopped;
      if (stopped) {
        held.querySelector('span').textContent = `${when(stopped.at)} 读到的存档不太对：${stopped.why}。已暂停备份，旧的都还在。`;
        byId('backup-accept').onclick = async () => { await ask({ op: 'accept', account: stopped.account }); seen = ''; void refresh(); };
      }
      box.replaceChildren(...list.map(item => {
        const row = el('div', 'row backup-row'), button = el('button', '', '导出');
        button.type = 'button';
        button.onclick = () => void exportOne(item, button);
        row.append(el('b', '', when(item.at)), el('span', 'chip-note', item.kind === 'day' ? '每天' : '15 分钟'),
          el('span', 'quiet', `精灵 ${item.info.mons}，图鉴 ${item.info.dex}`), el('span', 'quiet', size(item.stored)), button);
        return row;
      }));
    }
    void chrome.storage.local.get(KEY).then(values => { on.checked = values[KEY] !== false; }).catch(() => {});
    on.onchange = () => void chrome.storage.local.set({ [KEY]: on.checked }).catch(() => { on.checked = !on.checked; });
    return refresh;
  }

  function setup(send) {
    const keep = setupKeep(send), backup = setupBackup();
    window.SpiderSettingsFile.setup(send, { save, copy });
    const list = document.getElementById('log-export-list');
    const status = document.getElementById('log-export-status');
    const copyButton = document.getElementById('log-export-copy');
    let text = '';

    async function exportModule(module, button) {
      button.disabled = true;
      status.textContent = '正在整理「' + module.name + '」的日志…';
      try {
        const log = await collect(module, send);
        // 蛋的亲代资料可能嵌有原训练家名字，导出前一并剔除。
        text = JSON.stringify(log,(key,value)=>['ot','nickname','friendName','lentBy'].includes(key)?undefined:value);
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

    const sections = [
      ['日常与战斗', ['daily','offline','elite','mega','loop','mine']],
      ['异色与培养', ['road','pen','train','egg','candy','pokeblock','ban']],
      ['交换与背包', ['trade','tradeList','craft','sell','casino']],
      ['其他', ['home','filter','coyote']],
    ];
    const groups = new Map(sections.map(([name,keys])=>{
      const row=el('div','log-group');
      row.append(el('b','log-group-label',name));
      list.append(row);
      return [name,row];
    }));
    for (const module of MODULES) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'log-export-button';
      button.textContent = module.name;
      button.title = '导出「' + module.name + '」的日志';
      button.onclick = () => exportModule(module, button);
      const group = sections.find(([,keys])=>keys.includes(module.key))?.[0] || '其他';
      groups.get(group).append(button);
    }
    copyButton.onclick = async () => {
      status.textContent = await copy(text) ? '日志已复制，可以直接粘贴发送。' : '复制失败，请重新导出。';
    };
    return { refresh: () => { void keep(); void backup(); } };
  }

  window.SpiderSettingsPanel = { setup };
})();
