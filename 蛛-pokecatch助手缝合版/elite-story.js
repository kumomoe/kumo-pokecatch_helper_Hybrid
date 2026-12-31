// 主线：下一个道馆、四天王和冠军打不打得过，用哪六只最好，差多少级、怎么练最省，再抓一只什么最有用
(() => {
  'use strict';

  /* ---------- 算 ---------- */
  // 练到某一级时是哪一只
  const formAt = (mon, level) => level <= mon.level ? mon.id : (mon.grow || []).reduce((id, [at, to]) => level >= at ? to : id, mon.id);

  // 一关要用的几样东西。call(op, options) 是模拟引擎
  function stageOf(scan, stage, call) {
    const mons = scan.mons.filter(mon => !mon.why);
    const ask = (op, extra, list) => {
      const groups = new Map();
      return call(op, { mode: 'story', samples: stage.samples, title: stage.leader, bonus: scan.bonus, autoSwitch: scan.autoSwitch, ...extra,
        mons: list.map(({ id, level, rank, shiny, taste, ban }) => ({ id, level, rank, shiny, taste, ban })),
        groups: list.map(({ uid }) => { if (!groups.has(uid)) groups.set(uid, groups.size); return groups.get(uid); }) });
    };
    const winOf = async (team, runs = 1000, seed = 8123) => team.length ? (await ask('measure', { runs, seed }, team)).winRate : 0;
    const bestOf = async (list, quick = false) => {
      const { team, summary } = await ask('run', { runs: quick ? 100 : 300, quick }, list);
      return { win: summary.winRate, team: team.map(mon => list[mon.boxIndex]) };
    };
    return { mons, winOf, bestOf, capOf: mon => Math.max(mon.cap, stage.cap) };
  }

  // 现在的队伍和最好的六只，各有多大把握
  async function look(scan, stage, call) {
    const { mons, winOf, bestOf } = stageOf(scan, stage, call);
    const now = scan.team.map(uid => mons.find(mon => mon.uid === uid)).filter(Boolean);
    const best = (await bestOf(mons)).team, [nowWin, bestWin] = [await winOf(now), await winOf(best)];
    // 挑出来的没有现在的好，就用现在的
    return bestWin >= nowWin ? { now: { win: nowWin, team: now }, best: { win: bestWin, team: best } } : { now: { win: nowWin, team: now }, best: { win: nowWin, team: now } };
  }

  // 最省的练法，借最低养成来算；等级不超过这一关的上限
  function train(scan, stage, call, { target, progress, stopped, plan }) {
    const { mons, winOf, bestOf, capOf } = stageOf(scan, stage, call);
    return plan({ mons, target, xp: scan.xp, capOf, formAt, progress, stopped,
      search: async list => { const { win, team } = await bestOf(list, true); return { win, picks: team.map(mon => list.indexOf(mon)) }; },
      measure: (team, final) => winOf(team, final ? 1000 : 300, final ? 8123 : 5003) });
  }

  // 已经开放的地方里，再抓一只谁最有用。新抓的按练到和队里差不多的等级来比
  async function catches(scan, stage, call, looked) {
    const { mons, winOf, bestOf, capOf } = stageOf(scan, stage, call), cap = Math.max(...mons.map(capOf));
    const lift = (mon, level) => { const to = Math.max(mon.level, Math.min(level, cap)); return { ...mon, src: mon, level: to, id: formAt(mon, to) }; };
    // 现在几乎打不赢时，差别看不出来，就都按练到上限来比
    const hopeless = looked.best.win < 0.05, levels = looked.best.team.map(mon => mon.level).sort((a, b) => a - b);
    const level = hopeless ? cap : levels[Math.floor(levels.length / 2)];
    const own = hopeless ? mons.map(mon => lift(mon, cap)) : mons;
    const base = hopeless ? (await bestOf(own)).team : looked.best.team, before = await winOf(base);
    const wild = scan.wild.filter(one => one.min <= cap).map(one => ({ ...one, uid: 'new' + one.id, level: Math.max(level, one.min), shiny: false, rank: 0, taste: null, ban: [], from: one, id: formAt({ ...one, level: one.min }, Math.max(level, one.min)) }));
    if (!wild.length || before > 0.95) return { before, level, list: [], hopeless };
    const used = (await bestOf([...own, ...wild], true)).team.filter(mon => mon.from);
    const list = [];
    for (const mon of used.slice(0, 4)) {
      const swap = slot => base.map((old, place) => place === slot ? mon : old), tries = [];
      for (let slot = 0; slot < base.length; slot++) tries.push(await winOf(swap(slot), 100, 5003));
      const slot = tries.indexOf(Math.max(...tries)), win = await winOf(swap(slot));
      if (win - before >= 0.03) list.push({ mon, win, team: swap(slot) });
    }
    return { before, level, list: list.sort((a, b) => b.win - a.win).slice(0, 3), hopeless };
  }

  const api = { formAt, look, train, catches };
  if (typeof module === 'object' && module.exports) { module.exports = api; return; }

  /* ---------- 页面 ---------- */
  const WHEN = { day: '白天', night: '夜晚', morning: '清晨', rain: '下雨', sun: '大晴天', storm: '雷雨', snow: '下雪', wind: '刮风', fog: '起雾', sand: '沙暴', psyche: '神秘天气', spring: '春天', summer: '夏天', autumn: '秋天', winter: '冬天' };
  const pct = value => value > 0 && value < .01 ? '不到 1%' : Math.round(value * 100) + '%';
  const bigNumber = value => value >= 1e8 ? (value / 1e8).toFixed(1) + ' 亿' : value >= 1e4 ? Math.round(value / 1e4) + ' 万' : String(Math.round(value));

  function setup(send) {
    const $ = id => document.getElementById(id), make = (tag, className, text) => { const el = document.createElement(tag); if (className) el.className = className; if (text != null) el.textContent = text; return el; };
    const RATE_KEY = 'spiderStoryRate', rates = [...document.querySelectorAll('[data-story-rate]')];
    const runBtn = $('story-run'), status = $('story-status'), list = $('story-stages'), detail = $('story-detail');
    const call = (op, options) => window.SpiderEliteLocalEngine.call(op, options);
    let scan = null, rows = [], open = null, working = false, stop = false, target = 0.75;

    const say = (text, tone = '') => { status.textContent = text; status.hidden = !text; status.dataset.tone = tone; };
    const halt = () => { if (stop) throw Object.assign(Error('已停止。'), { stopped: true }); };
    const setRate = value => { target = [50, 75, 90].includes(Number(value)) ? Number(value) / 100 : 0.75; for (const button of rates) button.setAttribute('aria-pressed', String(Number(button.dataset.storyRate) / 100 === target)); };
    for (const button of rates) button.onclick = () => {
      if (working) return;
      setRate(button.dataset.storyRate);
      void chrome.storage.local.set({ [RATE_KEY]: Number(button.dataset.storyRate) }).catch(() => {});
      if (open) void study(open);
    };
    void chrome.storage.local.get(RATE_KEY).then(data => setRate(data[RATE_KEY])).catch(() => {});

    async function work(job) {
      working = true; stop = false;
      runBtn.textContent = '停止'; runBtn.classList.replace('primary', 'danger');
      try { await job(); }
      catch (error) { say(error.message, 'warn'); }
      finally { working = false; runBtn.disabled = false; runBtn.textContent = scan ? '重新算' : '算胜率'; runBtn.classList.replace('danger', 'primary'); }
    }
    const nameOf = mon => (mon.shiny ? '异色 ' : '') + (scan.names[mon.id] && mon.id !== (mon.src || mon).id ? scan.names[mon.id] : (mon.src || mon).name);
    const rateTag = (label, value) => { const tag = make('span', 'story-rate-tag'); tag.append(make('small', '', label), make('b', '', value == null ? '…' : pct(value))); if (value != null) tag.dataset.band = value >= .75 ? 'good' : value >= .4 ? 'mid' : 'low'; return tag; };

    function drawRow(row) {
      const { stage, el, looked } = row, foe = stage.foes.at(-1), art = make('span', 'story-art'), info = make('span', 'story-info'), side = make('span', 'story-rates');
      window.SpiderSprite?.(art, foe.id, false);
      info.append(make('strong', '', stage.league ? stage.title : stage.leader + (stage.badge ? ' · ' + stage.badge : '')),
        make('small', '', (stage.fights > 1 ? '连打 ' + stage.fights + ' 场不回血，' : '') + '对手最高 ' + Math.max(...stage.foes.map(one => one.level)) + ' 级'));
      side.append(rateTag('现在的队伍', looked?.now.win), rateTag('最好的六只', looked?.best.win));
      el.replaceChildren(art, info, side);
      el.setAttribute('aria-pressed', String(open === row));
    }
    // 六只排成一行，再说清比现在的队伍换了谁
    function lineup(team, now) {
      const box = make('div', 'story-six'), uids = list => new Set(list.map(mon => mon.uid)), had = uids(now), has = uids(team);
      for (const mon of team) {
        const one = make('span', 'story-mon');
        one.dataset.fresh = String(!had.has(mon.uid));
        window.SpiderSprite?.(one, mon.id, mon.shiny);
        one.append(make('small', '', nameOf(mon)), make('small', '', 'Lv.' + mon.level));
        box.append(one);
      }
      const add = team.filter(mon => !had.has(mon.uid)), drop = now.filter(mon => !has.has(mon.uid));
      const text = add.length ? '比现在的队伍：换上' + add.map(nameOf).join('、') + (drop.length ? '，换下' + drop.map(nameOf).join('、') : '') + '。' : '就是您现在的队伍。';
      return [box, make('p', 'quiet', text)];
    }
    function teamList(team, extra) {
      const box = make('ul', 'elite-raise-list');
      for (const mon of team) {
        const src = mon.src || mon, li = make('li'), name = make('span', 'elite-raise-name'), step = make('span', 'elite-raise-step');
        window.SpiderSprite?.(name, mon.id, mon.shiny);
        name.append(make('strong', '', nameOf(mon)));
        step.append(make('span', '', 'Lv.' + src.level));
        if (mon.level > src.level) step.append(make('b', '', '→ Lv.' + mon.level));
        li.append(name, step, make('small', '', extra(mon, src)));
        li.dataset.changed = String(mon.level > src.level);
        box.append(li);
      }
      return box;
    }
    const block = (title, ...parts) => { const box = make('section', 'set-group'), head = make('header'); head.append(make('h3', '', title)); box.append(head, ...parts.filter(Boolean)); return box; };

    function drawTraining(plan) {
      const { costTable } = window.SpiderEliteRaise, cost = costTable(scan.xp), candies = [...scan.candies].sort((a, b) => b.xp - a.xp);
      // 从大到小用手上的糖果，凑够这些经验
      const have = candies.reduce((sum, candy) => sum + candy.xp * candy.have, 0);
      const need = plan.total.xp, unit = candies.filter(candy => candy.xp <= Math.max(need, candies.at(-1).xp))[0] || candies.at(-1);
      const list = teamList(plan.team, (mon, src) => mon.level > src.level ? '要 ' + bigNumber(cost(src, mon.level, mon.rank).xp) + ' 经验' + (mon.id !== src.id ? '，会进化' : '') : '不用练');
      const text = '一共要 ' + bigNumber(need) + '经验，约 ' + Math.ceil(need / unit.xp) + ' 个「' + unit.name + '」。' + (have >= need ? '您手上的经验糖果够用。' : have ? '手上的经验糖果能顶 ' + bigNumber(have) + '，剩下的多打几圈就有。' : '多打几圈就能练到。');
      return [list, make('p', 'quiet', text)];
    }
    function drawCatches({ before, level, list: found, hopeless }) {
      if (!found.length) return [make('p', 'quiet', before > .95 ? (hopeless ? '全队练到 ' + level + ' 级就有约 ' + pct(before) + '，不用另外抓。' : '现在的宝可梦已经够用。') : '已经开放的地方里，没有抓了就明显更好打的。')];
      const team = open.looked.best.team, have = new Set(team.flatMap(mon => scan.types[mon.id] || []));
      const lacks = [...new Set(found.flatMap(({ mon }) => scan.types[mon.id] || []).filter(type => !have.has(type)))].map(type => scan.typeNames[type]);
      const box = make('ul', 'story-catch');
      for (const { mon, win } of found) {
        const { from } = mon, li = make('li'), art = make('span', 'story-art'), info = make('span', 'story-info');
        window.SpiderSprite?.(art, from.id, false);
        const when = (from.when || []).map(key => WHEN[key]).filter(Boolean);
        info.append(make('strong', '', from.name + (mon.id !== from.id ? '（' + mon.level + ' 级是' + scan.names[mon.id] + '）' : '') + ' · ' + (scan.types[mon.id] || []).map(type => scan.typeNames[type]).join('／')),
          make('small', '', from.place + '（' + from.title + '这一章），遇到的机会约 ' + (from.pct * 100).toFixed(from.pct < .1 ? 1 : 0) + '%' + (when.length ? '，只在' + when.join('、') : '')));
        li.append(art, info, rateTag('换上后', win));
        box.append(li);
      }
      return [make('p', 'quiet', (lacks.length ? '队里缺' + lacks.join('、') + '属性。' : '') + (hopeless ? '全队都练到 ' + level + ' 级' : '新抓的练到 ' + level + ' 级') + '时，胜率从 ' + pct(before) + ' 变成：'), box];
    }

    // 点开一关：最好的六只、怎么练、抓谁
    async function study(row) {
      open = row;
      for (const one of rows) drawRow(one);
      const { stage, looked } = row;
      if (!looked) return;
      const id = String(target), head = block(stage.league ? stage.title : stage.leader + (stage.badge ? '（' + stage.badge + '）' : ''),
        make('p', 'quiet', '对手：' + stage.foes.map(foe => foe.name + ' ' + foe.level).join('、') + '。等级上限 ' + stage.cap + '。'), make('b', 'story-sub', '最好的六只 · 胜率 ' + pct(looked.best.win)), ...lineup(looked.best.team, looked.now.team));
      detail.hidden = false;
      detail.replaceChildren(head);
      detail.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      row.plans ||= {};
      if (!row.plans[id] || !row.catches) await work(async () => {
        row.plans[id] ||= await train(scan, stage, call, { target, plan: window.SpiderEliteRaise.plan, stopped: () => stop, progress: text => say(stage.leader + '：' + text) });
        halt();
        say(stage.leader + '：看看抓谁最有用');
        row.catches ||= await catches(scan, stage, call, looked);
        say('');
      });
      if (open !== row) return;
      const plan = row.plans[id];
      if (plan) detail.append(plan.state === 'ready' ? block('不用再练', make('p', 'quiet', '用上面六只，胜率已经不低于 ' + pct(target) + '。'))
        : plan.state === 'plan' ? block('最省的练法 · 练完约 ' + pct(plan.win), ...drawTraining(plan))
        : block('练到上限也不到 ' + pct(target), make('p', 'quiet', '全部练到现在的上限，最好约 ' + pct(plan.win) + '：'), ...drawTraining(plan)));
      if (row.catches) detail.append(block('再抓谁最有用', ...drawCatches(row.catches)));
    }

    async function start() {
      if (working) { stop = true; runBtn.disabled = true; return; }
      await work(async () => {
        rows = []; open = null; list.replaceChildren(); detail.hidden = true; $('story-chain').hidden = true;
        say('正在读取主线进度…');
        const data = await send('mega-story-scan');
        if (!data || data.error) throw Error(data?.error || '暂时读不到游戏，请刷新游戏页再试。');
        if (data.empty) throw Error('您在' + data.empty + '还没有能上场的宝可梦，先领第一只再来算。');
        if (data.done) { scan = null; drawDone(); return; }
        scan = data;
        $('story-region').textContent = scan.region.name + ' · 主线';
        $('story-progress').textContent = '已有 ' + scan.badges + ' 枚徽章';
        rows = scan.stages.map(stage => ({ stage, el: make('button', 'story-stage') }));
        for (const row of rows) { row.el.type = 'button'; row.el.onclick = () => { if (!working) void study(row); }; drawRow(row); const li = make('li'); li.append(row.el); list.append(li); }
        for (const [index, row] of rows.entries()) {
          halt();
          say('正在算 ' + (index + 1) + ' / ' + rows.length + '：' + row.stage.leader);
          row.looked = await look(scan, row.stage, call);
          drawRow(row);
        }
        const rooms = rows.filter(row => row.stage.league), all = rooms.reduce((chance, row) => chance * row.looked.best.win, 1);
        $('story-chain').hidden = !rooms.length;
        $('story-chain').textContent = '四天王和冠军一间一间打：每间连打 5 场，中间不回血，过了一间才回血，输了从第一间重来。' + (all >= .01 ? '照最好的六只，一次打通的机会约 ' + pct(all) + '。' : '');
        say(scan.autoSwitch ? '点一关看怎么打、怎么练。' : '您关着游戏设置里的「自动替换」，胜率会低很多。请到游戏设置里打开再算。', scan.autoSwitch ? '' : 'warn');
      });
      // 停在第一关还没把握的
      const first = rows.find(row => row.looked && row.looked.best.win < target) || rows.find(row => row.looked);
      if (first && !stop) await study(first);
    }
    function drawDone() {
      $('story-region').textContent = '主线';
      $('story-progress').textContent = '';
      say('主线已经打完，没有要准备的了。', 'ok');
    }
    runBtn.onclick = () => { void start(); };
    chrome.storage.onChanged.addListener((changes, area) => { if (area === 'local' && changes.spiderStopAllTasksAt?.newValue && working) stop = true; });
    return { refresh() { if (!scan && !working && !status.dataset.tone) void start(); } };
  }
  window.SpiderStoryPanel = { setup };
})();
