(() => {
  'use strict';

  const REGIONS = [
    ['kanto', '关都'], ['johto', '城都'], ['hoenn', '丰缘'],
    ['sinnoh', '神奥'], ['unova', '合众'], ['kalos', '卡洛斯']
  ];
  const REGION_NAME = Object.fromEntries(REGIONS);
  const zh = window.MegaSources.placeName;

  function setup(send) {
    const byId = id => document.getElementById(id);
    const module = byId('loop-module');
    const tabs = [...module.querySelectorAll('.loop-tab')];
    const customPane = byId('loop-custom-pane');
    const questPane = byId('loop-quest-pane');
    const rotomPane = byId('loop-rotom-pane');
    const rotomList = byId('loop-rotom-list');
    const rotomPlan = byId('loop-rotom-plan');
    const rotomStart = byId('loop-rotom-start');
    const rotomStop = byId('loop-rotom-stop');
    const regionSel = byId('loop-region');
    const chapterSel = byId('loop-chapter');
    const stepSel = byId('loop-step');
    const stepName = byId('loop-step-name');
    const rangeButtons = [...module.querySelectorAll('[data-loop-range]')];
    const firstBox = byId('loop-first-box');
    const firstInput = byId('loop-first');
    const sizeText = byId('loop-size');
    const customStart = byId('loop-custom-start');
    const customStop = byId('loop-custom-stop');
    const questList = byId('loop-quest-list');
    const questPlan = byId('loop-quest-plan');
    const questAll = byId('loop-quest-all');
    const questClear = byId('loop-quest-clear');
    const questRefresh = byId('loop-quest-refresh');
    const questStart = byId('loop-quest-start');
    const questStop = byId('loop-quest-stop');
    const statusEl = byId('loop-status');
    const lootSummaryEl = byId('loop-loot-summary');
    const lootBodyEl = byId('loop-loot-body');
    const speciesById = new Map((window.SPECIES || []).map(([id, name]) => [Number(id), name]));
    let pollTimer = null;

    const chapters = (window.MegaSources?.chapters || []).filter(ch => (ch.steps || []).some(st => st.g > 0));
    const selectedQuests = new Set();
    let activeTab = 'custom';
    let range = 'bush';
    let lastState = null;
    let loading = false;

    function node(tag, text, className) {
      const el = document.createElement(tag);
      if (text !== undefined && text !== null) el.textContent = text;
      if (className) el.className = className;
      return el;
    }

    function setTab(tab) {
      activeTab = tab === 'quest' ? 'quest' : tab === 'rotom' ? 'rotom' : 'custom';
      for (const btn of tabs) btn.setAttribute('aria-pressed', String(btn.dataset.loopTab === activeTab));
      customPane.hidden = activeTab !== 'custom';
      questPane.hidden = activeTab !== 'quest';
      rotomPane.hidden = activeTab !== 'rotom';
    }
    for (const btn of tabs) btn.onclick = () => setTab(btn.dataset.loopTab);

    regionSel.replaceChildren(...REGIONS.map(([key, label]) => new Option(label, key)));

    // 刷到哪里再重开：选定的草丛、整条路线，或只刷前几格
    function showRange() {
      for (const button of rangeButtons) button.setAttribute('aria-pressed', String(button.dataset.loopRange === range));
      stepSel.hidden = stepName.hidden = range !== 'bush';
      firstBox.hidden = range !== 'first';
      const size = lastState?.sizes?.[Number(chapterSel.value)];
      sizeText.textContent = size ? '，本章约 ' + size + ' 格' : '';
    }
    for (const button of rangeButtons) button.onclick = () => { range = button.dataset.loopRange; showRange(); };
    firstInput.onchange = () => { firstInput.value = Math.min(99, Math.max(1, Math.floor(Number(firstInput.value)) || 1)); };
    // 接着上次的选择
    chrome.storage.local.get(['spiderLoopCustom', 'spiderLoopQuests']).then(data => {
      const last = data.spiderLoopCustom, chapter = chapters.find(ch => ch.i === last?.chapter);
      for (const key of data.spiderLoopQuests || []) selectedQuests.add(key);
      if (chapter) {
        regionSel.value = chapter.r || 'kanto';
        renderChapters();
        chapterSel.value = String(chapter.i);
        renderSteps();
        stepSel.value = last.stepName + '|' + (last.bushIndex || 1);
        range = last.first ? 'first' : last.whole ? 'whole' : 'bush';
        if (last.first) firstInput.value = last.first;
        showRange();
      }
    }).catch(() => {});
    const rememberQuests = () => void chrome.storage.local.set({ spiderLoopQuests: [...selectedQuests] }).catch(() => {});

    function renderChapters() {
      const reg = regionSel.value || 'kanto';
      const unlocked = lastState?.unlocked ?? 999;
      const list = chapters.filter(ch => (ch.r || 'kanto') === reg);
      const prev = chapterSel.value;
      chapterSel.replaceChildren(...list.map(ch => {
        const lock = ch.i > unlocked ? '（未解锁）' : '';
        const opt = new Option((ch.i + 1) + '. ' + zh(ch.n) + lock, String(ch.i));
        opt.disabled = ch.i > unlocked;
        return opt;
      }));
      if ([...chapterSel.options].some(o => o.value === prev && !o.disabled)) chapterSel.value = prev;
      else {
        const firstEnabled = [...chapterSel.options].find(o => !o.disabled);
        if (firstEnabled) chapterSel.value = firstEnabled.value;
      }
      renderSteps();
      showRange();
    }

    const clock = at => new Date(at).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
    function renderSteps() {
      const ch = chapterSel.value === '' ? null : chapters.find(c => c.i === Number(chapterSel.value));
      const prev = stepSel.value;
      if (!ch) {
        stepSel.replaceChildren(new Option('这个地区还没解锁', ''));
        lockStart();
        return;
      }
      const opts = [];
      // 同一章可能有两段同名的路，草丛序号按名字接着往下数，和路线里的顺序一致
      const total = {}, used = {};
      for (const st of ch.steps || []) total[st.n] = (total[st.n] || 0) + Math.max(0, Number(st.g) || 0);
      let seq = 0;
      for (const st of ch.steps || []) {
        const g = Math.max(0, Number(st.g) || 0);
        if (!g) continue;
        for (let i = 0; i < g; i++) {
          seq++;
          const k = used[st.n] = (used[st.n] || 0) + 1;
          const val = st.n + '|' + k;
          const text = seq + '. ' + zh(st.n) + (total[st.n] > 1 ? ' (' + k + '/' + total[st.n] + ')' : '');
          const timed = lastState?.timed?.find(row => row.ch === ch.i && row.name === st.n);
          const opt = new Option(text + (timed ? '（' + timed.when + '才有' + (timed.open || !timed.next ? '' : '，' + clock(timed.next) + ' 起') + '）' : ''), val);
          opt.dataset.label = text;
          opts.push(opt);
        }
      }
      if (!opts.length) opts.push(new Option('暂无草丛', ''));
      stepSel.replaceChildren(...opts);
      if ([...stepSel.options].some(o => o.value === prev)) stepSel.value = prev;
      lockStart();
    }
    // 哪一页的循环在跑，就只锁哪一页的开始；别的页照样能点，会按轮着来的规则排
    const runs = mode => !!lastState?.execution?.running && lastState.execution.mode === mode;
    const lockStart = () => { customStart.disabled = lastState?.connected === false || runs('custom') || !stepSel.value; };

    regionSel.onchange = renderChapters;
    chapterSel.onchange = () => { renderSteps(); showRange(); };

    function buildQuestPlan(quests) {
      const picked = quests.filter(q => selectedQuests.has(q.key) && !q.done && q.prereqOk);
      const byCh = new Map();
      for (const item of picked) {
        const r = item.route, id = item.wild ? item.key : r.ch;
        if (!byCh.has(id)) {
          byCh.set(id, {
            ch: r.ch, zhCh: r.zhCh, region: item.region,
            stepName: r.stepName, zhStep: r.zhStep, stepIndex: r.stepIndex, steps: r.steps, wait: r.wait, wild: item.wild,
            unlocked: r.unlocked, names: [item.name]
          });
        } else {
          const g = byCh.get(id);
          g.names.push(item.name);
          if (r.stepIndex > g.stepIndex) {
            g.stepIndex = r.stepIndex;
            g.stepName = r.stepName;
            g.zhStep = r.zhStep;
          }
        }
      }
      return [...byCh.values()].sort((a, b) => (Number(b.unlocked) - Number(a.unlocked)) || (a.steps ?? 1e4) - (b.steps ?? 1e4) || (a.stepIndex - b.stepIndex) || (a.ch - b.ch));
    }

    function renderQuestPlan() {
      const quests = lastState?.quests || [];
      const plan = buildQuestPlan(quests);
      const waiting = quests.filter(q => selectedQuests.has(q.key) && !q.done && !q.prereqOk);
      const notes = waiting.map(q => node('p', q.name + '现在刷不到，会跳过：' + q.prereqHint, 'loop-plan-empty loop-warn'));
      if (!plan.length) {
        questPlan.replaceChildren(...(notes.length ? notes : [node('p', '勾选上方未完成的任务道具后，自动规划并合并同章节最优刷取路线。', 'loop-plan-empty')]));
        questStart.disabled = !lastState?.connected || runs('quest');
        return;
      }
      const frag = document.createDocumentFragment();
      frag.append(node('strong', '最优路线规划（共 ' + plan.length + ' 条，同章自动合并）', 'loop-plan-title'));
      const ol = document.createElement('ol');
      ol.className = 'loop-plan-list';
      for (const route of plan) {
        const li = document.createElement('li');
        const regZh = REGION_NAME[route.region] || route.region;
        li.append(node('span', regZh + ' · ' + route.zhCh + ' → ' + route.zhStep + '（刷：' + route.names.join('、') + '）'));
        if (!route.unlocked) li.append(node('small', ' 章节未解锁，将跳过', 'loop-warn'));
        else if (route.wait) li.append(node('small', ' ' + route.wait + '，条件到了再去', 'loop-warn'));
        else if (route.wild) li.append(node('small', ' 按预测选最快的一章'));
        ol.append(li);
      }
      frag.append(ol, ...notes);
      questPlan.replaceChildren(frag);
      const runnable = plan.some(r => r.unlocked);
      questStart.disabled = !runnable || !lastState?.connected || runs('quest');
    }

    function renderQuests() {
      const quests = lastState?.quests || [];
      if (!quests.length) {
        questList.replaceChildren(node('p', '等待游戏载入后读取 Boss 任务道具进度…', 'loop-plan-empty'));
        renderQuestPlan();
        return;
      }
      const frag = document.createDocumentFragment();
      for (const item of quests) {
        const label = document.createElement('label');
        label.className = 'loop-quest-item' + (item.done ? ' is-done' : '') + (!item.prereqOk && !item.done ? ' is-locked' : '');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = !item.done && selectedQuests.has(item.key);
        cb.disabled = item.done || runs('quest');
        cb.onchange = () => {
          if (cb.checked) selectedQuests.add(item.key);
          else selectedQuests.delete(item.key);
          rememberQuests();
          renderQuestPlan();
        };
        const info = node('div', '', 'loop-quest-info');
        const top = node('div', '', 'loop-quest-top');
        top.append(
          node('strong', item.name),
          node('span', item.boss, 'loop-quest-boss'),
          node('span', item.done ? '已完成' : (item.have + ' / ' + item.need), 'loop-quest-badge' + (item.done ? ' is-done' : ''))
        );
        const sub = node('small', item.prereqHint && !item.done ? ('前置未满：' + item.prereqHint + ' · ' + item.note) : (item.note + ' · 掉率 ' + item.rate), 'loop-quest-note');
        info.append(top, sub);
        label.append(cb, info);
        frag.append(label);
      }
      questList.replaceChildren(frag);
      renderQuestPlan();
    }

    function renderRotom() {
      if (!rotomList || !rotomPlan) return;
      const items = lastState?.rotom || [];
      const running = runs('rotom');
      if (!items.length) {
        rotomList.replaceChildren(node('p', '等待游戏载入后自动检测洛托姆各变体进度与当前天气…', 'loop-plan-empty'));
        rotomPlan.replaceChildren();
        rotomStart.disabled = true;
        return;
      }
      const frag = document.createDocumentFragment();
      for (const item of items) {
        const row = node('div', '', 'loop-quest-item' + (item.done ? ' is-done' : '') + (!item.ready && !item.done ? ' is-locked' : ''));
        const info = node('div', '', 'loop-quest-info');
        const top = node('div', '', 'loop-quest-top');
        const badgeText = item.done ? '已捕获' : item.ready ? '当前可刷' : item.reason;
        top.append(
          node('strong', item.name),
          node('span', item.where, 'loop-quest-boss'),
          node('span', badgeText, 'loop-quest-badge' + (item.done ? ' is-done' : ''))
        );
        info.append(top, node('small', '条件：' + item.cond, 'loop-quest-note'));
        if (item.when) info.append(node('small', item.when, 'loop-quest-note loop-rotom-when'));
        row.append(info);
        frag.append(row);
      }
      rotomList.replaceChildren(frag);
      const runnable = items.filter(x => !x.done && x.ready);
      const allDone = items.every(x => x.done);
      if (allDone) {
        rotomPlan.replaceChildren(node('p', '全部 6 种洛托姆形态均已收集完成！', 'loop-plan-empty'));
      } else if (runnable.length) {
        const ol = document.createElement('ol');
        ol.className = 'loop-plan-list';
        for (const r of runnable) ol.append(node('li', r.name + ' · ' + r.where + '（' + r.cond + '）'));
        rotomPlan.replaceChildren(node('strong', '当前最优捕捉顺序（共 ' + runnable.length + ' 只就绪）', 'loop-plan-title'), ol);
      } else {
        const [soon] = items.filter(x => !x.done && x.open && x.next).sort((a, b) => a.next.from - b.next.from);
        rotomPlan.replaceChildren(node('p', '现在没有能刷的。' + (soon ? '最快的是' + soon.name + '，' + soon.when + '。' : '先把上面写的条件补齐。'), 'loop-plan-empty'));
      }
      rotomStart.disabled = !lastState?.connected || running || !runnable.length;
    }

    function renderLoot(loot) {
      if (!lootBodyEl || !lootSummaryEl) return;
      if (!loot) {
        lootSummaryEl.textContent = '开启循环后自动统计';
        lootBodyEl.replaceChildren(node('p', '暂无战利品记录。', 'loop-loot-empty'));
        return;
      }
      const items = loot.items || [];
      const mons = loot.mons || [];
      const money = Number(loot.money) || 0;
      const itemTotal = items.reduce((s, it) => s + (Number(it.count) || 0), 0);
      const shinyCount = mons.filter(m => m.shiny).length;
      const parts = [];
      if (money > 0) parts.push('+₽' + money.toLocaleString());
      if (itemTotal > 0) parts.push('道具 ' + itemTotal + ' 个');
      if (mons.length > 0) parts.push('捕获 ' + mons.length + ' 只' + (shinyCount ? '（含异色 ' + shinyCount + '）' : ''));
      lootSummaryEl.textContent = parts.length ? parts.join(' · ') : (loot.active ? '统计中…' : '本轮暂无新增战利品');

      const frag = document.createDocumentFragment();
      if (money > 0) frag.append(node('span', '+₽ ' + money.toLocaleString(), 'loop-loot-chip is-money'));
      for (const m of mons) {
        const name = m.name || ('#' + m.id);
        frag.append(node('span', (m.shiny ? '✦ 异色 ' : '') + name + ' Lv.' + m.level, 'loop-loot-chip ' + (m.shiny ? 'is-shiny' : 'is-mon')));
      }
      for (const it of items) {
        frag.append(node('span', it.name + ' ×' + it.count, 'loop-loot-chip'));
      }
      if (!frag.childNodes.length) {
        frag.append(node('p', loot.active ? '等待本轮掉落道具或捕获精灵…' : '本轮未获得新道具或精灵。', 'loop-loot-empty'));
      }
      lootBodyEl.replaceChildren(frag);
    }

    let missed = 0;
    function applyState(state) {
      // 电脑忙的时候偶尔收不到回应：先留着原来的样子，过一会儿自己再问，不把按钮锁死
      if (!state && lastState?.connected && ++missed < 4) { again(2000); return; }
      if (state) missed = 0;
      lastState = state || { connected: false };
      state = lastState;
      const exec = state?.execution || {};
      const running = !!exec.running;
      const connected = !!state?.connected;
      statusEl.textContent = connected
        ? state.error || (exec.message || '待机') + (state.side ? ' · ' + state.side : '')
        : '还没连上游戏，载入完会自动恢复。';
      // 三页共用一个循环，只在正在跑的那一页给停止按钮
      customStop.hidden = !running || exec.mode !== 'custom';
      questStop.hidden = !running || exec.mode !== 'quest';
      if (rotomStop) rotomStop.hidden = !running || exec.mode !== 'rotom';
      const mine = runs('custom');
      regionSel.disabled = mine;
      chapterSel.disabled = mine;
      stepSel.disabled = mine;
      firstInput.disabled = mine;
      for (const button of rangeButtons) button.disabled = mine;
      questAll.disabled = runs('quest') || !connected;
      questClear.disabled = runs('quest') || !connected;
      renderChapters();
      renderQuests();
      renderRotom();
      renderLoot(state?.loot);
      again(running ? 2500 : connected ? 8000 : 2000);
    }
    // 停在这一页就隔一会儿再看一次，状态变了按钮跟着变
    function again(ms) {
      clearTimeout(pollTimer);
      pollTimer = setTimeout(() => { if (module.hidden) return; if (document.hidden || loading) again(ms); else void refresh(); }, ms);
    }

    async function refresh() {
      if (module.hidden || loading) return;
      loading = true;
      try {
        const state = await send('mega-loop-status');
        applyState(state);
      } finally {
        loading = false;
      }
    }

    customStart.onclick = async () => {
      const chIdx = Number(chapterSel.value);
      const ch = chapters.find(c => c.i === chIdx);
      const raw = stepSel.value || '';
      const sep = raw.lastIndexOf('|');
      const stepName = sep > 0 ? raw.slice(0, sep) : raw;
      const bushIndex = sep > 0 ? Math.max(1, Number(raw.slice(sep + 1)) || 1) : 0;
      if (!ch || !stepName) return;
      const optText = stepSel.selectedOptions?.[0]?.dataset.label || zh(stepName);
      const first = range === 'first' ? Number(firstInput.value) || 1 : 0;
      const label = zh(ch.n) + ' → ' + (first ? '前 ' + first + ' 格' : range === 'whole' ? '整条路线' : optText);
      const state = await send('mega-loop-start', { mode: 'custom', chapter: chIdx, stepName, bushIndex, first, whole: range === 'whole', label });
      applyState(state);
    };
    if (rotomStart) {
      rotomStart.onclick = async () => {
        const state = await send('mega-loop-start', { mode: 'rotom' });
        applyState(state);
      };
    }
    questStart.onclick = async () => {
      const keys = [...selectedQuests];
      if (!keys.length) return;
      const state = await send('mega-loop-start', { mode: 'quest', keys });
      applyState(state);
    };
    const stopHandler = async () => {
      const state = await send('mega-loop-stop');
      applyState(state);
    };
    customStop.onclick = stopHandler;
    questStop.onclick = stopHandler;
    if (rotomStop) rotomStop.onclick = stopHandler;

    questAll.onclick = () => {
      for (const q of lastState?.quests || []) {
        if (!q.done && q.route?.unlocked) selectedQuests.add(q.key);
      }
      rememberQuests();
      renderQuests();
    };
    questClear.onclick = () => {
      selectedQuests.clear();
      rememberQuests();
      renderQuests();
    };
    questRefresh.onclick = () => void refresh();

    setTab('custom');
    renderChapters();
    return { refresh };
  }

  window.SpiderLoopPanel = { setup };
})();
