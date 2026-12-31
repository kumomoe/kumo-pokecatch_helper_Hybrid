(() => {
  'use strict';

  const DEFAULT_RARE_CANDY_XP = 4_000_000;
  const CANDY_ITEMS = [
    ['exp-candy-s', '经验糖果 S'],
    ['exp-candy-m', '经验糖果 M'],
    ['exp-candy-xl', '经验糖果 XL'],
    ['exp-candy-big', '超大经验糖果'],
    ['rare-candy', '神奇糖果'],
  ];
  const Candy = window.SpiderCandyPlan, Gem = window.SpiderGemPlan, EXP_KEYS = Candy.EXP_KEYS;
  const MAX_LEVEL = 100;
  const STORAGE_KEYS = {
    mode: 'spiderCandyMode',
    pref: 'spiderCandyPref',
    rareXp: 'spiderCandyRareXp',
    rankedOnly: 'spiderCandyRankedOnly',
    shinyOnly: 'spiderCandyShinyOnly',
    legendOnly: 'spiderCandyLegendOnly',
    target: 'spiderCandyTarget',
  };
  const numFmt = new Intl.NumberFormat('zh-CN');

  function setup(send) {
    const byId = id => document.getElementById(id);
    const module = byId('candy-module');
    const stockGrid = byId('candy-stock-grid');
    const modeSel = byId('candy-mode');
    const targetSel = byId('candy-target');
    const prefWrap = byId('candy-pref-wrap');
    const prefSel = byId('candy-pref');
    const rareWrap = byId('candy-rare-wrap');
    const rareInput = byId('candy-rare-xp');
    const modeNote = byId('candy-mode-note');
    const searchInput = byId('candy-search');
    const rankedOnlyCb = byId('candy-ranked-only');
    const shinyOnlyCb = byId('candy-shiny-only');
    const legendOnlyCb = byId('candy-legend-only');
    const refreshBtn = byId('candy-refresh');
    const summaryEl = byId('candy-summary');
    const statusEl = byId('candy-status');
    const listEl = byId('candy-mon-list');
    const stopBtn = byId('candy-stop');
    const confirmDialog = byId('candy-confirm');
    const confirmSummary = byId('candy-confirm-summary');
    const confirmList = byId('candy-confirm-list');
    const confirmCancel = byId('candy-confirm-cancel');
    const confirmGo = byId('candy-confirm-go');

    let candyMode = 'inventory';
    let candyPref = 'save-rare';
    let rareCandyXpValue = 0;
    let rankedOnly = true;
    let shinyOnly = false;
    let legendOnly = false;
    let targetRank = 0; // 0 = 只喂到这一阶满级
    let latest = null, gems = null;
    let signature = '';
    let loading = false;
    let feeding = false, stopping = false;
    let pendingConfirm = null;
    const expanded = new Set();

    try {
      if (localStorage.getItem(STORAGE_KEYS.mode) === 'value') candyMode = 'value';
      const p = localStorage.getItem(STORAGE_KEYS.pref);
      if (['save-rare', 'save-exp', 'exp-only'].includes(p)) candyPref = p;
      targetRank = Math.max(0, Math.min(5, Number(localStorage.getItem(STORAGE_KEYS.target)) || 0));
      const rv = Number(localStorage.getItem(STORAGE_KEYS.rareXp));
      if (Number.isSafeInteger(rv) && rv > 0) rareCandyXpValue = rv;
      if (localStorage.getItem(STORAGE_KEYS.rankedOnly) === '0') rankedOnly = false;
      if (localStorage.getItem(STORAGE_KEYS.shinyOnly) === '1') shinyOnly = true;
      if (localStorage.getItem(STORAGE_KEYS.legendOnly) === '1') legendOnly = true;
    } catch {}

    modeSel.value = candyMode;
    prefSel.value = candyPref;
    targetSel.value = String(targetRank);
    rareInput.value = rareCandyXpValue || '';
    rankedOnlyCb.checked = rankedOnly;
    shinyOnlyCb.checked = shinyOnly;
    legendOnlyCb.checked = legendOnly;

    function node(tag, text, className) {
      const el = document.createElement(tag);
      if (text !== undefined && text !== null) el.textContent = text;
      if (className) el.className = className;
      return el;
    }

    const mode = () => candyMode === 'value' ? rareCandyXpValue || DEFAULT_RARE_CANDY_XP : candyPref;
    const context = () => ({ table: latest.xp, values: latest.values, items: latest.items, mode: mode() });
    const totalOf = stages => {
      const use = {};
      let rare = 0;
      for (const stage of stages) {
        rare += stage.rare;
        for (const [key, n] of Object.entries(stage.use)) use[key] = (use[key] || 0) + n;
      }
      return { use, rare };
    };

    // 够不够一路喂到想要的阶数；不够就退到最多能喂到的那一阶，再不够就有多少喂多少
    function solve(mon) {
      const wanted = mon.cap < MAX_LEVEL ? mon.rank : Math.max(mon.rank, targetRank);
      let gap = null;
      for (let target = wanted; target >= mon.rank; target--) {
        const plan = Candy.plan(mon, target, context());
        if (plan.done) return { ...plan, target, wanted, gap };
        gap ||= plan;
        if (plan.waiting && target === mon.rank) return { ...plan, target, wanted, gap };
      }
      return { stages: [Candy.partial(mon, context())], target: mon.rank, wanted, gap, partial: true };
    }
    // 升到 target 阶要的宝石
    function gemsFor(mon, target) {
      const own = gems?.mons?.find(item => item.uid === mon.uid);
      if (!own || target <= mon.rank) return null;
      const rankOf = uid => gems.mons.find(item => item.uid === uid)?.rank ?? null, fusable = new Set(gems.fusable);
      const free = Gem.minus(gems.gems, Gem.reserved(gems.holds, rankOf, mon.uid));
      return { ...Gem.plan(own.keys, Gem.need(mon.rank, target), free, key => fusable.has(key)), away: own.away };
    }

    function planText(plan) {
      const names = Object.fromEntries(CANDY_ITEMS);
      return ['exp-candy-s', 'exp-candy-m', 'exp-candy-xl', 'exp-candy-big']
        .filter(k => plan?.[k] > 0)
        .map(k => names[k] + '×' + plan[k])
        .join('、') || '无';
    }

    function syncModeUI() {
      const isValue = candyMode === 'value';
      prefWrap.hidden = isValue;
      rareWrap.hidden = !isValue;
      modeNote.textContent = isValue
        ? '一颗神奇糖果按多少经验算，留空是 ' + numFmt.format(DEFAULT_RARE_CANDY_XP) + '。哪一级要的经验比它多，就用神奇糖果。'
        : candyPref === 'save-exp'
          ? '神奇糖果能用就用，用在最费经验的那几级，留下经验糖果。'
          : candyPref === 'exp-only'
            ? '只用经验糖果，神奇糖果一颗不动。'
            : '先用经验糖果，不够的才用神奇糖果，并且用在最费经验的那几级。';
    }

    function renderStock() {
      if (!latest?.items) {
        stockGrid.replaceChildren();
        return;
      }
      const frag = document.createDocumentFragment();
      for (const [key, label] of CANDY_ITEMS) {
        const card = node('div', '', 'candy-stock-item');
        const xpVal = latest.values?.[key];
        card.append(
          node('span', label),
          node('strong', '×' + numFmt.format(latest.items[key] || 0)),
          node('small', xpVal ? numFmt.format(xpVal) + ' XP' : '直升 1 级')
        );
        frag.append(card);
      }
      stockGrid.replaceChildren(frag);
    }

    const names = Object.fromEntries(CANDY_ITEMS);
    const candyLines = ({ use, rare }) => EXP_KEYS.filter(key => use[key] > 0).map(key => `${names[key]} ×${use[key]}`).concat(rare ? `神奇糖果 ×${rare}` : []);
    const gemText = list => Object.entries(list).map(([key, n]) => `${n} 颗${Gem.nameOf(key)}`).join('、');

    // whole：一路喂到 plan.target 阶；否则只喂现在这一阶
    function openConfirm(mon, plan, whole) {
      const stages = whole ? plan.stages : plan.stages.slice(0, 1), need = whole ? gemsFor(mon, plan.target) : null;
      const total = totalOf(stages);
      confirmSummary.textContent = whole
        ? `给${mon.name}（${mon.rank} 阶 Lv.${mon.level}）喂到 ${plan.target} 阶满级？中间会自动升阶，每次升阶等级回到 5 再喂。一共用掉：`
        : `给${mon.name}（${mon.rank} 阶 Lv.${mon.level}）喂到 Lv.${stages[0].to}？用掉：`;
      const items = candyLines(total);
      if (need) {
        if (need.make.length) items.push('先合成宝石：' + need.make.map(({ key, to, n }) => `${n * Gem.COST} 颗${Gem.nameOf(key)} → ${n} 颗${Gem.nameOf(to)}`).join('，'));
        items.push('升阶用宝石：' + gemText(need.use));
      }
      if (whole && !mon.rank && plan.target > 0 && mon.evolves) items.push('注意：它还能进化，升阶以后就再也不能进化了。想让它进化，请先取消，进化完再来。');
      confirmList.replaceChildren(...items.map(text => node('li', text)));
      pendingConfirm = { mon, whole, target: whole ? plan.target : mon.rank, total, need };
      if (!confirmDialog.open) confirmDialog.showModal();
    }

    // 喂现在这一阶。能用游戏自己的「最大」按钮就点它
    async function feedStage(mon, stage) {
      const items = { ...stage.use };
      if (stage.rare) items['rare-candy'] = stage.rare;
      const text = JSON.stringify(Object.entries(items).sort());
      for (const bigFirst of [false, true]) for (const rare of [false, true]) {
        const native = Candy.nativePick(mon, context(), bigFirst, rare);
        if (JSON.stringify(Object.entries(native.use).sort()) !== text) continue;
        const reply = await send('mega-home-candy-native', { options: { uid: mon.uid, use: native.use, level: native.level, bigFirst, rare } });
        if (!reply?.skipped) return reply;
      }
      return send('mega-candy-feed', { options: { uid: mon.uid, snapshot: JSON.stringify([mon.id, mon.rank || 0]), items, expTarget: stage.until } });
    }
    async function ask(type, data) {
      const reply = await send(type, data);
      if (!reply || reply.error) throw Error(reply?.error || '游戏页没有回应');
      return reply;
    }

    async function executeFeed({ mon, whole, target, total, need }) {
      if (feeding) return;
      feeding = true;
      stopping = false;
      setControlsDisabled(true);
      const spent = { xp: 0, rare: 0 }, allowed = Candy.worth(total.use, latest.values);
      const say = text => { statusEl.textContent = text; };
      const done = text => say(`${text}（经验糖用了 ${numFmt.format(spent.xp)} 经验，神奇糖果用了 ${spent.rare} 颗）`);
      try {
        if (need?.make.length) {
          say(`正在给${mon.name}合成宝石…`);
          await ask('mega-home-gem-make', { options: { uid: mon.uid, target, make: need.make.map(({ key, n }) => ({ key, n })) } });
        }
        for (;;) {
          if (stopping) return done('已停止');
          latest = await ask('mega-candy-state');
          const now = latest.mons.find(item => item.uid === mon.uid);
          if (now) {
            const plan = whole ? Candy.plan(now, target, context()) : solve(now), stage = plan.stages[0];
            if (!stage || plan.waiting || whole && !plan.done) throw Error('糖果数量变了，不够按原来的方案喂');
            // 只会比确认时少，不会多
            const next = totalOf(whole ? plan.stages : [stage]);
            if (spent.rare + next.rare > total.rare || spent.xp + Candy.worth(next.use, latest.values) > allowed) throw Error('重新算出来的用量比确认时多，已停止');
            say(`正在喂${mon.name}：${now.rank} 阶 Lv.${now.level}…`);
            const reply = await feedStage(now, stage), used = reply?.used || {}, count = Object.keys(used).length;
            spent.rare += used['rare-candy'] || 0;
            spent.xp += Object.entries(used).reduce((sum, [key, n]) => sum + (latest.values[key] || 0) * n, 0);
            if (!reply || reply.error) throw Error(reply?.error || '游戏页没有回应');
            // 一次最多喂 1000 颗，喂满了就接着喂；不到 1000 就停下的，是玩家点了停止
            const eaten = Object.values(used).reduce((sum, n) => sum + n, 0);
            if (stopping || !count || reply.cancelled && eaten < 1000) return done('已停止');
            if (!whole && !reply.cancelled) return done(`${mon.name}喂到了 Lv.${reply.level}`);
            continue;
          }
          gems = await ask('mega-home-gem-list');
          const full = gems.mons.find(item => item.uid === mon.uid);
          if (!full) throw Error('没有找到这只精灵');
          if (!whole || full.rank >= target) return done(`${mon.name}已经 ${full.rank} 阶满级`);
          if (stopping) return done('已停止');
          say(`正在给${mon.name}升到 ${full.rank + 1} 阶…`);
          const pay = gemsFor(full, full.rank + 1);
          if (pay.lack || pay.make.length) throw Error('升阶的宝石不够了');
          await ask('mega-home-gem-rank-up', { options: { uid: mon.uid, rank: full.rank, use: pay.use } });
          await new Promise(resolve => setTimeout(resolve, 700));
        }
      } catch (error) {
        done('没有喂完：' + String(error?.message || error));
      } finally {
        feeding = false;
        setControlsDisabled(false);
        signature = '';
        void refresh(true);
      }
    }

    function setControlsDisabled(disabled) {
      modeSel.disabled = disabled;
      prefSel.disabled = disabled;
      targetSel.disabled = disabled;
      rareInput.disabled = disabled;
      rankedOnlyCb.disabled = disabled;
      shinyOnlyCb.disabled = disabled;
      legendOnlyCb.disabled = disabled;
      refreshBtn.disabled = disabled;
      for (const btn of listEl.querySelectorAll('.candy-feed-btn')) btn.disabled = disabled || btn.dataset.off === 'true';
      stopBtn.hidden = !disabled;
    }

    function renderMons() {
      syncModeUI();
      if (!latest?.mons) {
        summaryEl.textContent = '等待游戏载入…';
        listEl.replaceChildren();
        return;
      }
      const query = searchInput.value.trim().toLowerCase();
      const filtered = latest.mons
        .filter(m => (!rankedOnly || m.rank > 0) && (!shinyOnly || m.shiny) && (!legendOnly || m.legendary))
        .filter(m => !query || m.name.toLowerCase().includes(query) || String(m.id) === query)
        .sort((a, b) => (b.rank - a.rank) || (b.level - a.level) || (a.id - b.id));
      summaryEl.textContent = `${filtered.length} 只待培养（未满 100 级）· 每份方案独立核对当前库存`;
      if (!filtered.length) {
        listEl.replaceChildren(node('p', '没有符合当前筛选条件的未满级宝可梦。', 'loop-plan-empty'));
        return;
      }
      const frag = document.createDocumentFragment();
      for (const mon of filtered) {
        const details = document.createElement('details');
        details.className = 'candy-mon-card';
        const summary = document.createElement('summary');
        const left = node('span', mon.name, 'candy-mon-name'); window.SpiderSprite?.(left, mon.id, mon.shiny);
        const meta = node('span', `${mon.rank} 阶 · Lv.${mon.level}`, 'candy-mon-meta');
        summary.append(left, meta);
        details.append(summary);

        let built = false;
        const buildBody = () => {
          if (built) return;
          built = true;
          const body = node('div', '', 'candy-mon-body');
          const plan = solve(mon), several = plan.stages.length > 1, last = plan.stages.at(-1);
          const goal = last?.to || mon.cap || MAX_LEVEL, up = plan.target > mon.rank;
          // 已经到了现在的等级上限，就不写目标
          meta.textContent = `${mon.rank} 阶 · Lv.${mon.level}` + (up || goal > mon.level ? ' → ' + (up ? `${plan.target} 阶 ` : '') + `Lv.${goal}` : '');
          const ol = document.createElement('ol');
          ol.className = 'candy-step-list';
          plan.stages.forEach((stage, i) => {
            if (i) ol.append(node('li', `升到 ${stage.rank} 阶，用 ${stage.rank} 颗宝石`));
            const eaten = planText(stage.use), how = [];
            if (eaten !== '无') how.push(eaten);
            else if (plan.waiting && stage.xp) how.push(`经验糖 ${numFmt.format(stage.xp)} 经验`);
            if (stage.rare) how.push(`${stage.until} 级起用神奇糖果 ×${stage.rare}`);
            ol.append(node('li', `${stage.rank} 阶 ${stage.from} → ${stage.to} 级：${how.join('，') || '没有可用的糖果'}`));
          });
          body.append(ol);
          if (several && !plan.waiting) body.append(node('p', '一共：' + candyLines(totalOf(plan.stages)).join('、'), 'candy-total'));

          if (mon.cap < MAX_LEVEL) body.append(node('p', `现在最高只能到 ${mon.cap} 级，要先拿到下一个徽章`, 'candy-gap'));
          const { gap } = plan;
          if (gap) {
            const lacks = [gap.missingXp ? `经验糖还差 ${numFmt.format(gap.missingXp)} 经验` : '', gap.missingRare ? `神奇糖果还差 ${gap.missingRare} 颗` : ''].filter(Boolean).join('，');
            body.append(node('p', `喂到 ${plan.wanted} 阶满级：${lacks || '现有的糖果凑不出来'}`, 'candy-gap'));
          }
          const need = gemsFor(mon, plan.target), gemsReady = !!need && !need.lack && !need.away;
          if (plan.target > mon.rank) {
            body.append(node('p', !need ? '升阶宝石：正在读取' : need.away ? '它不在电脑或队伍里，不能升阶'
              : need.lack ? `升到 ${plan.target} 阶的宝石还差 ${need.lack} 颗`
                : `升阶宝石：${gemText(need.use)}` + (need.make.length ? '（会先合成）' : ''), gemsReady ? 'candy-total' : 'candy-gap'));
          }

          const first = plan.stages[0], canFeed = !!first && !plan.waiting && (first.rare > 0 || Object.keys(first.use).length > 0);
          const actions = node('div', '', 'candy-mon-actions');
          const add = (text, className, off, whole) => {
            const button = node('button', text, className + ' candy-feed-btn');
            button.type = 'button';
            button.dataset.off = String(off);
            button.disabled = feeding || off;
            button.onclick = () => openConfirm(mon, plan, whole);
            actions.append(button);
          };
          add(several ? '只喂这一阶' : '喂糖', several ? '' : 'primary', !canFeed, false);
          if (several && plan.done) add(`一路喂到 ${plan.target} 阶满级`, 'primary', !gemsReady, true);
          body.append(actions);
          details.append(body);
        };

        details.addEventListener('toggle', () => {
          if (details.open) { expanded.add(mon.uid); buildBody(); }
          else expanded.delete(mon.uid);
        });
        if (expanded.has(mon.uid)) {
          details.open = true;
          buildBody();
        }
        frag.append(details);
      }
      listEl.replaceChildren(frag);
    }

    async function refresh(force = false) {
      if (module.hidden || loading || feeding) return;
      loading = true;
      try {
        const data = await send('mega-candy-state');
        if (!data || data.error) {
          statusEl.textContent = data?.error || '暂未读到游戏糖果数据。';
          return;
        }
        const nextSig = JSON.stringify([data.items, data.mons]);
        if (force || nextSig !== signature) {
          signature = nextSig;
          latest = data;
          if (targetRank) gems = await send('mega-home-gem-list');
          renderStock();
          renderMons();
          if (!feeding && statusEl.textContent.startsWith('暂未读到')) statusEl.textContent = '';
        }
      } finally {
        loading = false;
      }
    }

    modeSel.onchange = () => {
      candyMode = modeSel.value === 'value' ? 'value' : 'inventory';
      try { localStorage.setItem(STORAGE_KEYS.mode, candyMode); } catch {}
      renderMons();
    };
    targetSel.onchange = () => {
      targetRank = Number(targetSel.value) || 0;
      try { localStorage.setItem(STORAGE_KEYS.target, String(targetRank)); } catch {}
      void refresh(true);
    };
    prefSel.onchange = () => {
      candyPref = prefSel.value;
      try { localStorage.setItem(STORAGE_KEYS.pref, candyPref); } catch {}
      renderMons();
    };
    rareInput.onchange = () => {
      const val = Math.floor(Number(rareInput.value));
      rareCandyXpValue = Number.isSafeInteger(val) && val > 0 ? val : 0;
      rareInput.value = rareCandyXpValue || '';
      try { localStorage.setItem(STORAGE_KEYS.rareXp, String(rareCandyXpValue)); } catch {}
      renderMons();
    };
    rankedOnlyCb.onchange = () => {
      rankedOnly = rankedOnlyCb.checked;
      try { localStorage.setItem(STORAGE_KEYS.rankedOnly, rankedOnly ? '1' : '0'); } catch {}
      renderMons();
    };
    shinyOnlyCb.onchange = () => {
      shinyOnly = shinyOnlyCb.checked;
      try { localStorage.setItem(STORAGE_KEYS.shinyOnly, shinyOnly ? '1' : '0'); } catch {}
      renderMons();
    };
    legendOnlyCb.onchange = () => {
      legendOnly = legendOnlyCb.checked;
      try { localStorage.setItem(STORAGE_KEYS.legendOnly, legendOnly ? '1' : '0'); } catch {}
      renderMons();
    };
    searchInput.oninput = () => renderMons();
    refreshBtn.onclick = () => { signature = ''; void refresh(true); };

    confirmCancel.onclick = () => { pendingConfirm = null; confirmDialog.close(); };
    confirmGo.onclick = () => {
      const task = pendingConfirm;
      pendingConfirm = null;
      confirmDialog.close();
      if (task) void executeFeed(task);
    };

    stopBtn.onclick = () => { stopping = true; statusEl.textContent = '正在停下…'; void send('mega-candy-stop'); };
    chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.spiderStopAllTasksAt) stopping = true; });

    syncModeUI();
    return { refresh };
  }

  window.SpiderCandyPanel = { setup };
})();
