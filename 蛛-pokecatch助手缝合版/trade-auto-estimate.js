// 「挂单前预估」：在游戏的挂单确认窗口里写上每次大约多大机会、多久、今天几点挂最好。只看不动
(() => {
  'use strict';

  const KEY = 'spiderTradeEstimateEnabled';
  const Model = SpiderTradeAutoModel, Link = SpiderTradeLink;
  const clock = new Intl.DateTimeFormat('zh-CN', { timeZone: 'Asia/Shanghai', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const percent = odds => odds >= 0.995 ? '一定换成' : !odds ? '不会换成' : odds < 0.01 ? '几乎不会换成' : '约 ' + Math.round(odds * 100) + '% 换成';
  const span = minutes => minutes >= 90 ? '约 ' + (minutes / 60).toFixed(1).replace('.0', '') + ' 小时' : '约 ' + Math.max(1, Math.round(minutes)) + ' 分钟';
  let enabled = true, level = 0;

  const shown = (dialog, side) => Number(dialog.querySelector('.ot-box.' + side + ' img[data-id]')?.dataset.id);

  // 确认窗口只写种类，等级从玩家刚点的那一格里记下来
  document.addEventListener('click', event => {
    const cell = event.target.closest?.('.ot-pickdlg .ot-cell');
    if (cell?.querySelector('.ot-box.give')) level = Number(/(\d+)\s*$/.exec(cell.querySelector('.ot-cell-l')?.textContent || '')?.[1]) || 0;
  }, true);

  function lines(dialog) {
    const species = shown(dialog, 'give'), want = shown(dialog, 'get'), shiny = !!dialog.querySelector('.ot-box.give .shiny-ico');
    if (!species || !want) return null;
    const reply = Link.ask({ cmd: 'estimate', species, level, shiny, want, hours: 24 });
    if (!reply?.pair?.checked || !Link.issues || Link.issues[shiny ? 'shiny' : 'normal']) return null;
    const now = Date.now(), look = Model.outlook(reply.pair, reply.rule, reply.speeds, now);
    const rows = [['这样挂', percent(look.odds) + (look.odds >= 0.01 ? '，' + span(look.minutes) : '')]];
    if (shiny && look.odds >= 0.01) {
      const best = Model.bestHour(reply.pair, reply.rule, reply.speeds, now);
      rows.push(['今天最好', best.at === now ? '就是现在' : clock.format(best.at) + ' 挂，' + percent(best.odds) + '，' + span(best.minutes)]);
    } else if (!shiny && look.odds >= 0.01) rows.push(['今天最好', '几点挂都一样']);
    return rows;
  }

  async function show(dialog) {
    if (!enabled || dialog.querySelector('.spider-trade-estimate')) return;
    if (!Link.issues) await Link.check(Link.ask({})?.rule);
    if (!enabled || !dialog.isConnected || dialog.querySelector('.spider-trade-estimate')) return;
    const rows = lines(dialog), facts = dialog.querySelector('.ot-facts');
    if (!rows || !facts) return;
    for (const [name, text] of rows) {
      const fact = document.createElement('div'), value = document.createElement('b');
      fact.className = 'dc-fact spider-trade-estimate';
      value.textContent = text;
      fact.append(name, value);
      facts.append(fact);
    }
  }

  function scan() {
    // 挂单确认窗口：有拿出和换来两个格子，不是选择窗口，也不是和别人直接换的窗口
    const dialog = [...document.querySelectorAll('#modal-root.open .ot-dlg')].at(-1);
    if (dialog && !dialog.matches('.ot-pickdlg, .ot-dlg-bn') && dialog.querySelector('.ot-box.get') && dialog.querySelector('.btn.primary')) void show(dialog).catch(() => {});
  }

  void chrome.storage.local.get(KEY).then(saved => { enabled = saved[KEY] !== false; }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[KEY]) return;
    enabled = changes[KEY].newValue !== false;
    if (!enabled) for (const line of document.querySelectorAll('.spider-trade-estimate')) line.remove();
  });
  const watch = setInterval(() => {
    const root = document.getElementById('modal-root');
    if (!root) return;
    clearInterval(watch);
    new MutationObserver(scan).observe(root, { childList: true, subtree: true });
  }, 1000);
})();
