// 最低养成：现在的仓库打不过时，算出最省的练法。先只练等级，满级还不够才升阶。
// 只管算，怎么跑模拟由调用的地方传进来，方便单独测试。
(() => {
  'use strict';
  const MAX = 100, TOP_RANK = 5, RESET = 5; // 每升一阶，等级回到 5

  // xp[阶][等级]：升到下一级要多少经验
  function costTable(xp) {
    const need = (rank, from, to) => {
      let sum = 0;
      for (let level = from; level < to; level++) sum += xp[rank][level] || 0;
      return sum;
    };
    return (mon, level, rank) => {
      const from = mon.rank || 0;
      if (rank === from) return { xp: Math.max(0, need(from, mon.level, level) - (level > mon.level ? mon.xp || 0 : 0)), gems: 0 };
      let sum = Math.max(0, need(from, mon.level, MAX) - (mon.level < MAX ? mon.xp || 0 : 0)), gems = 0;
      for (let step = from; step < rank; step++) {
        gems += step + 1;
        if (step > from) sum += need(step, RESET, MAX);
      }
      return { xp: sum + need(rank, RESET, level), gems };
    };
  }

  // mons 是仓库；search(仓库) 挑队伍并返回 { win, picks }；measure(队员) 返回胜率。
  // 主线里用：capOf(队员) 是现在最高能练到几级，formAt(队员, 等级) 是练到那一级会变成谁；有 capOf 时不升阶
  async function plan({ mons, target, xp, search, measure, capOf = null, formAt = null, progress = () => {}, stopped = () => false }) {
    const cost = costTable(xp);
    const halt = () => { if (stopped()) throw Object.assign(Error('已停止'), { stopped: true }); };
    const topOf = src => capOf ? Math.max(src.level, capOf(src)) : MAX;
    const shape = (mon, change) => {
      const next = { ...mon, src: mon.src || mon, ...change };
      return formAt ? { ...next, id: formAt(next.src, next.level) } : next;
    };
    const raised = (list, level, rank) => list.map(mon => {
      const next = Math.max(mon.rank || 0, rank);
      return shape(mon, { rank: next, level: next > (mon.rank || 0) ? MAX : Math.max(mon.level, Math.min(level, topOf(mon.src || mon))) });
    });
    const winOf = async team => { halt(); return measure(team); };
    // 挑队伍时的胜率带着运气，挑好后另打一批才算数
    const find = async list => { halt(); const team = (await search(list)).picks.map(index => list[index]); return { win: await winOf(team), team }; };
    const price = team => team.reduce((sum, mon) => {
      const one = cost(mon.src, mon.level, mon.rank);
      return { xp: sum.xp + one.xp, gems: sum.gems + one.gems };
    }, { xp: 0, gems: 0 });
    const cheaper = (a, b) => !b || a.gems !== b.gems ? !b || a.gems < b.gems : a.xp < b.xp;

    progress('先看现在的仓库能打多少');
    const now = await find(raised(mons, 1, 0));
    if (now.win >= target) return { state: 'ready', win: now.win, team: now.team };

    // 把练好的一队逐只往回降，降到刚好够
    async function trim(team, label, biggestFirst) {
      const order = team.map((_, index) => index).sort((a, b) => {
        const x = cost(team[a].src, team[a].level, team[a].rank), y = cost(team[b].src, team[b].level, team[b].rank);
        return (y.gems - x.gems || y.xp - x.xp) * (biggestFirst ? 1 : -1);
      });
      const swap = (index, change) => team.map((mon, i) => i === index ? shape(mon, change) : mon);
      for (const [step, index] of order.entries()) {
        progress(label + ' · 精简第 ' + (step + 1) + ' / ' + team.length + ' 只');
        while (team[index].rank > (team[index].src.rank || 0)) {
          const rank = team[index].rank - 1, same = rank === (team[index].src.rank || 0);
          const next = swap(index, { rank, level: same ? Math.max(team[index].src.level, MAX) : MAX });
          if (await winOf(next) < target) break;
          team = next;
        }
        let low = team[index].rank === (team[index].src.rank || 0) ? team[index].src.level : RESET, high = team[index].level;
        while (low < high) {
          const middle = Math.floor((low + high) / 2);
          if (await winOf(swap(index, { level: middle })) >= target) high = middle; else low = middle + 1;
        }
        team = swap(index, { level: high });
      }
      return team;
    }

    let best = null;
    // 先降贵的和先降便宜的结果不一样，两种都试，留花得少的
    async function consider(start, label) {
      for (const biggestFirst of [true, false]) {
        const team = await trim(start, label, biggestFirst), total = price(team);
        if (cheaper(total, best?.total)) best = { team, total };
      }
    }
    const top = Math.max(...mons.map(topOf));
    progress('全部练到 ' + top + ' 级够不够');
    const full = await find(raised(mons, MAX, 0));
    if (full.win < target && capOf) return { state: 'short', win: full.win, now: now.win, nowTeam: now.team, team: full.team, total: price(full.team) };
    if (full.win >= target) {
      // 从低等级练起很费经验，所以也试试只在练过的里面挑，最后取花得最少的
      for (const floor of [1, 0.5, 0.75, 0.9].map(part => part === 1 ? 1 : Math.round(top * part))) {
        const list = mons.filter(mon => mon.level >= floor);
        if (list.length < 6) continue;
        const label = floor === 1 ? '只练等级' : '只练 ' + floor + ' 级以上的';
        let found = floor === 1 ? full : await find(raised(list, MAX, 0));
        if (found.win < target) continue;
        let low = Math.max(1, floor), high = top;
        while (low < high) {
          const middle = Math.floor((low + high) / 2);
          progress(label + ' · 试 ' + middle + ' 级');
          const trial = await find(raised(list, middle, 0));
          if (trial.win >= target) { high = middle; found = trial; } else low = middle + 1;
        }
        await consider(found.team, label);
      }
    } else {
      let found = null;
      for (let rank = 1; rank <= TOP_RANK && !found; rank++) {
        progress('满级不够，试全部升到 ' + rank + ' 阶');
        const trial = await find(raised(mons, MAX, rank));
        if (trial.win >= target) found = trial;
        else if (rank === TOP_RANK) return { state: 'impossible', win: trial.win, now: now.win };
      }
      await consider(found.team, '升阶');
      // 只用已经升过阶的，常常更省宝石
      const seasoned = mons.filter(mon => (mon.rank || 0) >= 1);
      if (seasoned.length >= 6) for (let rank = 1; rank <= TOP_RANK; rank++) {
        progress('只用升过阶的，试 ' + rank + ' 阶');
        const trial = await find(raised(seasoned, MAX, rank));
        if (trial.win < target) continue;
        await consider(trial.team, '升过阶的');
        break;
      }
    }
    // 换一批随机数再验一次，不够就把要练的各加几级
    progress('最后验证');
    for (let round = 0; ; round++) {
      halt();
      best.win = await measure(best.team, true);
      if (best.win >= target - 0.01) break;
      const low = best.team.filter(mon => mon.level < topOf(mon.src) && (capOf || mon.level > mon.src.level || mon.rank > (mon.src.rank || 0)));
      const next = [...best.team].filter(mon => !capOf && mon.rank < TOP_RANK).sort((a, b) => a.rank - b.rank)[0];
      if (capOf) {
        if (!low.length) return { state: 'short', win: best.win, now: now.win, team: best.team, total: price(best.team) };
        // 主线里差一级就差很多，一次只补一只、只补一级，挑最省经验的
        const price1 = mon => cost(mon.src, mon.level + 1, mon.rank).xp - cost(mon.src, mon.level, mon.rank).xp;
        const pick = low.reduce((a, b) => price1(b) < price1(a) ? b : a);
        best.team = best.team.map(mon => mon === pick ? shape(mon, { level: mon.level + 1 }) : mon);
        continue;
      }
      if (round > 11 || !low.length && !next) return { state: 'impossible', win: best.win, now: now.win };
      best.team = best.team.map(mon => low.includes(mon) ? shape(mon, { level: Math.min(topOf(mon.src), mon.level + 2) })
        : !low.length && mon === next ? { ...mon, rank: mon.rank + 1, level: MAX } : mon);
    }
    return { state: 'plan', win: best.win, now: now.win, nowTeam: now.team, team: best.team, total: price(best.team) };
  }

  const api = { plan, costTable };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.SpiderEliteRaise = api;
})();
