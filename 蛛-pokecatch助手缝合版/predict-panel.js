// 面板里和遇敌预测有关的两块：Mega 石「设置」里的吃树果，「设置」页的预测校验
(() => {
  'use strict';
  const BERRIES = [['cheri-berry', '樱子果'], ['bluk-berry', '墨莓果'], ['nanab-berry', '蕉香果'], ['enigma-berry', '谜芝果'], ['pomeg-berry', '榴石果']];
  const NAMES = Object.fromEntries(BERRIES);
  const RULES = 'megaBerryRules';
  const $ = id => document.getElementById(id);
  const make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
  const percent = value => (value * 100).toFixed(value < 0.1 ? 1 : 0) + '%';
  const whole = (value, low, high, fallback) => { const n = Math.floor(Number(value)); return Number.isFinite(n) ? Math.min(high, Math.max(low, n)) : fallback; };

  function setupBerries() {
    const warning = $('predict-warning');
    warning.querySelector('button').onclick = () => {
      window.SpiderShell?.openPage('settings');
      setTimeout(() => $('predict-check-list').scrollIntoView({ block: 'center' }), 300);
    };
    // 限时 Mega 战快关时吃雾莲果
    const RAID = 'spiderRaidBerryV1', raidOn = $('raid-berry-on'), raidKeep = $('raid-berry-keep');
    const showRaid = value => { raidOn.checked = value?.on !== false; if (document.activeElement !== raidKeep) raidKeep.value = value?.keep ?? 3; };
    raidOn.onchange = raidKeep.onchange = () => void chrome.storage.local.set({ [RAID]: { on: raidOn.checked, keep: Math.min(999, Math.max(0, Math.floor(Number(raidKeep.value)) || 0)) } }).catch(() => {});
    chrome.storage.local.get(RAID).then(saved => showRaid(saved[RAID])).catch(() => {});
    chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes[RAID]) showRaid(changes[RAID].newValue); });
    const keep = $('berry-keep'), least = $('berry-least'), note = $('berry-note'), more = $('berry-more'), button = $('auto-eat-berry');
    let rules = {};
    const save = change => {
      rules = { ...rules, ...change };
      void chrome.storage.local.set({ [RULES]: rules }).catch(() => {});
    };
    const inputs = BERRIES.map(([key, name]) => {
      const label = make('label', 'berry-cell'), input = make('input');
      input.type = 'number'; input.min = 0; input.max = 9999; input.value = 0;
      input.setAttribute('aria-label', name + '至少留几个');
      input.onchange = () => { input.value = whole(input.value, 0, 9999, 0); save({ least: { ...rules.least, [key]: Number(input.value) } }); };
      label.append(make('span', '', name), input);
      // 画图标的函数在 shell.js，比这里晚载入
      document.addEventListener('DOMContentLoaded', () => window.SpiderItem?.(label, key));
      least.append(label);
      return [key, input];
    });
    keep.onchange = () => { keep.value = whole(keep.value, 1, 400, 10); save({ keep: Number(keep.value) }); };
    function show(value) {
      rules = value || {};
      keep.value = rules.keep || 10;
      for (const [key, input] of inputs) input.value = rules.least?.[key] || 0;
    }
    chrome.storage.local.get(RULES).then(data => show(data[RULES])).catch(() => {});
    chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes[RULES]) show(changes[RULES].newValue); });
    const follow = () => { more.hidden = button.getAttribute('aria-pressed') !== 'true'; };
    new MutationObserver(follow).observe(button, { attributes: true, attributeFilter: ['aria-pressed'] });
    follow();
    return state => {
      const { berry, predictNote } = state || {};
      warning.hidden = !predictNote;
      if (predictNote) warning.querySelector('span').textContent = predictNote;
      if (!berry) { note.textContent = '开始刷野外的石头后，这里显示选了哪种、能快多少。'; return; }
      const used = [berry.best.rare, berry.best.dex, berry.best.horde].filter(Boolean).map(key => NAMES[key]);
      note.textContent = !used.length ? '现在的目标吃什么果都差不多，先不吃。'
        : '现在用' + used.join('加') + (berry.best.rare || berry.best.dex ? '：目标出现率 ' + percent(berry.before.share) + ' → ' + percent(berry.after.share)
          + '，约 ' + Math.round(berry.after.per) + ' 步遇到一次（不吃要 ' + Math.round(berry.before.per) + ' 步）' : '：更容易遇到五人群战');
    };
  }

  function setupChecks(send) {
    const list = $('predict-check-list');
    const NOTE = {
      on: item => item.ok ? '正常，已核对 ' + item.ok + ' 次' : '正常',
      proving: item => '核对中，对上 ' + item.ok + ' / ' + item.need + ' 次后启用',
      off: item => item.own ? '已停用：连续 2 次和实际不符' + (item.last ? '（预测 ' + item.last.predicted + '，实际 ' + item.last.actual + '）' : '') : '已停用：野外遇敌的预测不准',
    };
    function draw(kinds) {
      list.replaceChildren(...!kinds?.length ? [make('p', 'quiet', '打开游戏页后显示。')] : kinds.map(item => {
        const row = make('div', 'row check-row'), dot = make('i', 'check-dot');
        dot.dataset.state = item.state;
        row.append(dot, make('b', '', item.name), make('span', 'quiet', NOTE[item.state](item)));
        if (item.state === 'off' && item.own) {
          const button = make('button', '', '重新启用');
          button.type = 'button';
          button.onclick = async () => draw((await send('mega-predict-reset', { kind: item.kind }))?.kinds);
          row.append(button);
        }
        return row;
      }));
    }
    async function refresh() {
      if ($('settings-module').hidden || document.hidden) return;
      draw((await send('mega-predict-status').catch(() => null))?.kinds);
    }
    new MutationObserver(refresh).observe($('settings-module'), { attributes: true, attributeFilter: ['hidden'] });
    setInterval(refresh, 3000);
    void refresh();
  }

  window.SpiderPredictPanel = {
    setup(send) {
      const berries = setupBerries();
      setupChecks(send);
      return { update: berries };
    },
  };
})();
