// 总览里的「战斗任务」「一键日常」和「后台任务」：显示状态，拖动排序，点亮要做的
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
  const ICONS = { daily: 'rare-candy', bloc: 'rare-candy', candy: 'exp-candy-xl', raid: '../ui/shiny-charm', mine: '../ui/explorer-kit', egg: 'mystery-egg', nurse: '../ui/mega-symbol', train: 'exp-candy-xl', team: 'exp-candy-m', trade: '../ui/coin-case', tradeList: '../ui/town-map', berry: 'lansat-berry', fast: '../ui/explorer-kit', road: '../ui/shiny-charm', mega: '../ui/mega-symbol', sweep: '../ui/medal-gold', quest: 'adamant-orb', rotom: 'rotom-fan', loop: '../ui/tallgrass-icon' };
  const PAGES = { daily: 'elite', titan: 'elite', arceus: 'elite', mine: 'ten', egg: 'egg', nurse: 'egg', train: 'train', team: 'train', road: 'road', mega: 'mega', sweep: 'sweep', quest: 'quest', rotom: 'rotom', loop: 'loop' };
  const BOSS = { arceus: 493, titan: 719 };
  function setup(send) {
    const list = $('task-list'), toggle = $('task-queue-on'), say = $('task-queue-note'), daily = $('daily-note'), dailyGo = $('daily-go'), dailyParts = $('daily-parts'), backList = $('back-list');
    let data = null, drawn = '', drag = '', backError = null;
    const set = config => apply(send('mega-tasks', { op: 'set', config }));
    async function apply(reply) { const next = await reply; if (next?.tasks) { data = next; if ('backError' in next) backError = next.backError; draw(); } }
    function draw() {
      if (drag) return;
      const key = JSON.stringify([data, backError]);
      if (key === drawn) return;
      drawn = key;
      // 开没开着要一眼看得出：没开是「开始」，开着是红色「停止」，旁边写明正在做什么
      const doing = data.tasks.find(task => task.key === data.current)?.name, state = $('task-queue-state');
      toggle.textContent = data.on ? '停止' : '开始';
      toggle.classList.toggle('is-on', data.on);
      toggle.setAttribute('aria-label', data.on ? '停止战斗任务' : '开始战斗任务');
      state.textContent = !data.on ? '没有运行' : doing ? '运行中 · ' + doing : '运行中 · 等条件';
      state.classList.toggle('is-on', data.on);
      list.closest('.set-group').classList.toggle('queue-on', data.on);
      say.textContent = data.note || (data.on ? data.current ? '' : '正在找能做的任务…' : '从上到下是优先级。上面的能做时，打完当前这一场就换过去，做完再回来接着做下面的。');
      say.hidden = !say.textContent;
      list.replaceChildren(...data.tasks.map((task, index) => {
        const row = make('li', 'task-item' + (task.key === data.current ? ' is-current' : '') + (task.use ? '' : ' is-off'));
        row.dataset.key = task.key;
        const grip = make('span', 'task-grip', '⠿'), name = make('button', 'task-name', task.name), use = make('input', 'filter-toggle');
        // 首领用它自己的样子；还不知道这周是谁时用蒂安希
        if (BOSS[task.key]) window.SpiderSprite?.(name, task.foe || BOSS[task.key]); else window.SpiderItem?.(name, ICONS[task.key]);
        name.type = 'button'; name.title = '打开这一页';
        name.onclick = () => window.SpiderShell.openPage(PAGES[task.key]);
        use.type = 'checkbox'; use.checked = task.use; use.setAttribute('role', 'switch'); use.setAttribute('aria-label', '参加排队：' + task.name);
        use.onchange = () => set({ use: { ...Object.fromEntries(data.tasks.map(item => [item.key, item.use])), [task.key]: use.checked } });
        const up = make('button', 'task-move', '↑'), down = make('button', 'task-move', '↓');
        up.type = down.type = 'button'; up.disabled = !index; down.disabled = index === data.tasks.length - 1;
        up.setAttribute('aria-label', '提前 ' + task.name); down.setAttribute('aria-label', '推后 ' + task.name);
        up.onclick = () => move(index, index - 1); down.onclick = () => move(index, index + 1);
        row.append(grip, name, make('span', 'task-note', task.key === data.current ? '正在做 · ' + (task.note || '') : task.done ? task.note || '做完了' : task.note || (task.ready ? '现在能做' : '条件没到')), up, down, use);
        return row;
      }));
      $('titan-away').hidden = !data.tasks.find(task => task.key === 'titan')?.use;
      drawDaily();
      drawBack();
    }
    // 普通、异色共用同一开关，和每日团闪互不影响。
    const titanSetting = window.MegaStoneRules.titanAway;
    const titanInput = $('titan-away-on'), titanNote = $('titan-away-note');
    let titanOn = false, savingTitan = false;
    function showTitanNote(text) {
      titanNote.hidden = !text;
      titanNote.textContent = text;
    }
    titanSetting.watch(({on, mixed}) => {
      titanOn = titanInput.checked = on;
      titanInput.disabled = savingTitan;
      showTitanNote(mixed ? '旧版的两个选项不同，暂按在线打处理。如需两种都离线抓，请打开开关。' : '');
    });
    titanInput.onchange = async () => {
      const on = titanInput.checked;
      if (savingTitan) return;
      savingTitan = titanInput.disabled = true;
      titanInput.checked = titanOn;
      try {
        if (on && !await window.SpiderAskOffline()) return;
        await chrome.storage.local.set({ [titanSetting.key]: {on, both:true, at:Date.now()} });
        titanOn = on;
        showTitanNote('');
      } catch {
        showTitanNote('未能保存超级团体战设置，请重试。');
      } finally {
        titanInput.checked = titanOn;
        savingTitan = titanInput.disabled = false;
      }
    };
    // 每日团闪保留原有的在线、离线选择。
    {
      const box = 'raid-away-pick', key = 'spiderRaidAway';
      const buttons = [...$(box).children];
      let awayOn = false;
      const drawAway = () => { for (const button of buttons) button.setAttribute('aria-pressed', String((button.dataset.away === '1') === awayOn)); };
      for (const button of buttons) button.onclick = async () => {
        const on = button.dataset.away === '1';
        if (on === awayOn || on && !await window.SpiderAskOffline()) return;
        awayOn = on; drawAway();
        void chrome.storage.local.set({ [key]: { on, at: Date.now() } }).catch(() => {});
      };
      chrome.storage.local.get(key).then(saved => { awayOn = saved[key]?.on === true; drawAway(); }).catch(() => {});
    }
    function drawDaily() {
      dailyParts.replaceChildren(...data.daily.map(part => {
        const chip = make('button', '', part.name);
        chip.type = 'button'; chip.setAttribute('aria-pressed', String(part.on));
        if (part.note && part.key !== 'raid') chip.append(make('small', '', part.note));
        window.SpiderItem?.(chip, ICONS[part.key]);
        chip.onclick = () => set({ daily: { ...Object.fromEntries(data.daily.map(item => [item.key, item.on])), [part.key]: !part.on } });
        return chip;
      }));
      const raid = data.daily.find(part => part.key === 'raid'), row = data.tasks.find(task => task.key === 'daily');
      daily.textContent = !data.dailyReady ? '正在读取今天的次数…' : row?.note || (raid?.on && raid.note ? '每日团闪：' + raid.note : row?.done ? '点亮的都打完了' : '点亮哪几项就打哪几项');
      drawBorrow(raid);
      $('daily-mine').hidden = !data.back.find(task => task.key === 'mine')?.on || !data.daily.some(part => part.key !== 'raid' && part.on) && !data.tasks.some(task => task.key === 'titan' && task.use);
      for (const button of $('daily-mine-pick').children) button.setAttribute('aria-pressed', String((button.dataset.last === '1') === data.mineLast));
      dailyGo.textContent = data.dailyOn ? '停止' : '现在就打';
      dailyGo.className = data.dailyOn ? 'danger' : 'primary';
      dailyGo.disabled = !data.dailyReady || !data.dailyOn && !row?.ready && !row?.quick;
    }
    // 每日团闪借谁的好友，和别处的「借助战」抢次数时提醒
    const BORROW = {
      hearts: ['先借绿心', '先借点了绿心的好友，不够再借别的好友里最强的。'],
      best: ['借最强的', '直接借所有好友里最强的，不管绿心。'],
      none: ['不借', '只用您自己的两只，其余由游戏的训练家补上，不用好友的借用次数。'],
    };
    let sharing = [];
    function drawBorrow(raid) {
      const box = $('daily-borrow'), seg = $('daily-borrow-pick');
      box.hidden = !raid?.on;
      seg.replaceChildren(...Object.entries(BORROW).map(([key, [name]]) => {
        const button = make('button', '', name);
        button.type = 'button'; button.setAttribute('aria-pressed', String(data.borrow === key));
        button.onclick = () => set({ borrow: key });
        return button;
      }));
      $('daily-borrow-note').textContent = BORROW[data.borrow]?.[1] || '';
      const warn = $('daily-borrow-warn');
      warn.hidden = !sharing.length || data.borrow === 'none' || data.raidDone;
      warn.textContent = warn.hidden ? '' : '您在' + sharing.join('、') + '也开了「借助战」，和团闪共用好友的借用次数：每只每天借一次，每位好友每天最多三只，今天可能不够分。';
    }
    // 地下通道十次、空闲排班的「借助战」，和配队模拟、扫荡的那一个
    const UNDER = ['mineLendTenEnabled', 'mineLendSlotsEnabled'], LEND = [...UNDER, 'spiderEliteLend', 'spiderEliteLendRate'];
    const readSharing = () => chrome.storage.local.get(LEND).then(saved => {
      const elite = saved.spiderEliteLendRate ?? (saved.spiderEliteLend === true ? 100 : 0);
      sharing = [UNDER.some(key => saved[key] === true) && '地下通道', elite > 0 && '精英和扫荡'].filter(Boolean);
      drawn = '';
      if (data) draw();
    }).catch(() => {});
    chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && LEND.some(key => changes[key])) void readSharing(); });
    void readSharing();
    // 后台任务：不排队，各开各的
    const fastSecs = $('fast-secs');
    fastSecs.onchange = () => apply(send('mega-tasks', { op: 'fast', secs: Number(fastSecs.value) }));
    function drawBack() {
      const fast = data.back.find(task => task.key === 'fast');
      $('fast-box').hidden = !fast?.on;
      if (fast && document.activeElement !== fastSecs) fastSecs.value = fast.secs;
      backList.replaceChildren(...data.back.map(task => {
        const row = make('li', 'task-item is-back' + (task.on ? '' : ' is-off')), name = make('button', 'task-name', task.name), use = make('input', 'filter-toggle');
        window.SpiderItem?.(name, ICONS[task.key]);
        if (task.key==='team') name.querySelector('img')?.addEventListener('error',event=>{
          event.currentTarget.remove();
          window.SpiderItem?.(name,'rare-candy');
        },{once:true});
        name.type = 'button'; name.title = '打开它的设置';
        name.onclick = () => PAGES[task.key] ? window.SpiderShell.openPage(PAGES[task.key]) : task.key === 'berry' || task.key === 'fast' ? $(task.key === 'fast' ? 'fast-box' : 'berry-keep-list').scrollIntoView({ block: 'center' }) : void send('mega-home-go', { options: { id: 'trade' } });
        use.type = 'checkbox'; use.checked = !!task.on; use.setAttribute('role', 'switch'); use.setAttribute('aria-label', task.name);
        use.onchange = async () => {
          const on = use.checked;
          if (on && task.key === 'egg' && !await window.SpiderShinyConsent('孵蛋托管')) { use.checked = false; return; }
          use.disabled = true; drawn = '';
          await apply(send('mega-tasks', { op: 'back', key: task.key, on }));
        };
        const error = backError?.key === task.key && !task.on ? backError.text : '', note = make('span', 'task-note' + (error ? ' is-warn' : ''), error || task.note || '');
        note.title = note.textContent;
        row.append(name, note, use);
        return row;
      }));
    }
    function move(from, to) {
      const order = data.tasks.map(task => task.key);
      order.splice(to, 0, order.splice(from, 1)[0]);
      set({ order });
    }
    // 按住左边的点阵拖动换位置，手指和鼠标都行
    list.addEventListener('pointerdown', event => {
      const row = event.target.closest('.task-grip')?.parentElement;
      if (!row) return;
      drag = row.dataset.key; row.classList.add('dragging'); list.setPointerCapture(event.pointerId);
    });
    list.addEventListener('pointermove', event => {
      if (!drag) return;
      const row = list.querySelector('[data-key="' + drag + '"]');
      const over = [...list.children].find(item => { const box = item.getBoundingClientRect(); return item !== row && event.clientY > box.top && event.clientY < box.bottom; });
      if (over) over[row.compareDocumentPosition(over) & Node.DOCUMENT_POSITION_FOLLOWING ? 'after' : 'before'](row);
    });
    const drop = () => { if (!drag) return; drag = ''; drawn = ''; set({ order: [...list.children].map(item => item.dataset.key) }); };
    list.addEventListener('pointerup', drop); list.addEventListener('pointercancel', drop);
    toggle.onclick = async () => {
      const on = !data?.on;
      if (on && !await window.spiderConfirm('开始战斗任务', '插件会按顺序自动开始、暂停和切换点亮的任务，直到您关掉。里面有路闪时，游戏列出的封号理由包含「预测异色并代替玩家游玩的扩展程序」。')) return;
      drawn = '';
      set({ on });
    };
    for (const button of $('daily-mine-pick').children) button.onclick = () => set({ mineLast: button.dataset.last === '1' });
    dailyGo.onclick = () => apply(send('mega-tasks', { op: 'daily', on: !data?.dailyOn }));
    // 扫荡在这个页面里运行：报告它的状态，再照回复去开始或暂停
    async function relaySweep() {
      const hook = window.SpiderTaskHooks?.sweep;
      if (!hook) return;
      const reply = await send('mega-tasks', { op: 'sweep', popup: parent === window, state: hook.state() });
      if (reply?.cmd === 'start') await hook.start();
      if (reply?.cmd === 'pause') await hook.pause();
      if (reply?.prep) void window.SpiderElitePanel.teamForTask(reply.prep.target).catch(error => ({ error: error.message })).then(done => send('mega-tasks', { op: 'prep', id: reply.prep.id, reply: done || {} }));
    }
    setInterval(() => void relaySweep().catch(() => {}), 1000);
    // 总览开着时看得勤一点，别的页只为左边图标上的运行标记，慢慢看
    let turn = 0;
    setInterval(() => { if (document.body.dataset.page === 'home' || turn++ % 6 === 0) apply(send('mega-tasks')); }, 1500);
    // 总览的「正在运行」要用
    Object.assign(window.SpiderTaskPanel, {
      task: key => data?.tasks.find(item => item.key === key),
      bosses: () => (data?.tasks || []).filter(item => item.key === 'daily' ? data.dailyOn : (item.key === 'titan' || item.key === 'arceus') && item.running),
      end: key => void apply(send('mega-tasks', { op: 'end', key })),
    });
    void apply(send('mega-tasks'));
  }
  window.SpiderTaskPanel = { setup, task: () => null, bosses: () => [], end() {} };
})();
