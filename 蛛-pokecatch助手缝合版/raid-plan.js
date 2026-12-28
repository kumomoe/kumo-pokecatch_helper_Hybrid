// 异色团体战的配队算法：自己的精灵加上借来的，找出最强的几支队伍。只算，不读也不改任何东西
(() => {
  'use strict';

  // 每只精灵：{ uid, group, mega, legend, value, dot, para, from, pin }，pin 是点了绿心的好友借出的
  //   group：游戏里同队只能有一只的分组；所有 Mega 是同一组
  //   value 伤害，dot 中毒灼伤的额外伤害，para 中毒灼伤挤掉麻痹的损失，都是游戏自己「一键优化」用的数
  // rules：{ own, lent, legends, statusTeam, paraCost, apart(a, b), room(from) }，room 是这位好友今天还能借几只；fill：没借满时按顺序补位的训练家精灵
  function score(team, { statusTeam, paraCost }) {
    let sum = 0, first = 0, second = 0, para = 0;
    for (const mon of team) {
      sum += mon.value;
      para += mon.para;
      if (mon.dot > first) { second = first; first = mon.dot; } else if (mon.dot > second) second = mon.dot;
    }
    const status = first * (statusTeam[0] || 0) + second * (statusTeam[1] || 0);
    return status > 0 ? sum + status - paraCost * para : sum;
  }

  const clash = (a, b, rules) => a.group === b.group || !!rules.apart?.(a, b);
  // 不能同队的原因，能同队时为空
  function why(team, mon, rules) {
    for (const other of team) if (other.mega && mon.mega) return { kind: 'mega', other };
    for (const other of team) if (clash(other, mon, rules)) return { kind: 'same', other };
    if (mon.legend) {
      const legends = team.filter(other => other.legend);
      if (legends.length >= rules.legends) return { kind: 'legend', other: legends[0] };
    }
    if (mon.from && rules.room) {
      const same = team.filter(other => other.from === mon.from);
      if (same.length && same.length >= rules.room(mon.from)) return { kind: 'friend', other: same[0] };
    }
    return null;
  }
  const fits = (team, mon, rules) => !why(team, mon, rules);

  // 去掉用不上的：同一类里已有足够多只样样不比它差，换成其中一只总不会更弱。
  // 一支队伍最多 6 只，加上不能同队的特殊组合，留 10 只就够挑
  function trim(list, keep = 10) {
    const sorted = [...list].sort((a, b) => b.value - a.value || b.dot - a.dot || a.para - b.para);
    const left = [];
    for (const mon of sorted) {
      const better = new Set(), rivals = new Set();
      for (const other of left) {
        if (other.mega !== mon.mega || other.legend !== mon.legend) continue;
        if (other.value >= mon.value && other.dot >= mon.dot && other.para <= mon.para && !other.dot === !mon.dot) {
          // 同组的那只比它强，就不用再看它。是别的好友的就再多留一只：那位好友可能借满了
          if (other.group === mon.group && !other.special === !mon.special) { rivals.add(other.from); if (!mon.from || other.from === mon.from || rivals.size > 1) { better.clear(); better.add('same'); break; } }
          better.add(other.group);
        }
      }
      // 全部 Mega 是同一组，所以 Mega 只留样样最好的那几只
      if (better.has('same') || better.size >= keep) continue;
      left.push(mon);
    }
    return left;
  }

  // 先借绿心好友的，剩下的位置由别的好友补满，实在补不满才轮到训练家。
  // 绿心的每种借用数量各留最强的 top 支。返回按数量分组的列表：[{ lent, teams: [{ own, lent, score }] }]，lent 是绿心的只数
  function solve({ own, lent, fill = [], rules, top = 4 }) {
    const mine = trim(own), hearts = trim(lent.filter(mon => mon.pin)), others = trim(lent.filter(mon => !mon.pin)), out = [];
    const { statusTeam } = rules, w1 = statusTeam[0] || 0, w2 = statusTeam[1] || 0;
    // 每只最多能带来多少，用来提前放弃没希望的组合
    const most = mon => mon.value + mon.dot * Math.max(w1, w2);
    const sorted = list => [...list].sort((a, b) => most(b) - most(a)), pool = sorted(mine), pinned = sorted(hearts), helpers = sorted(others);
    const peak = list => { const best = list.map(most); return n => best.slice(0, n).reduce((sum, x) => sum + x, 0); };
    const ownPeak = peak(pool), pinPeak = peak(pinned), lentPeak = peak(helpers);
    for (let count = 0; count <= Math.min(rules.lent, pinned.length); count++) {
      let best = [];
      for (let more = Math.min(rules.lent - count, helpers.length); more >= 0 && !best.length; more--) best = search(count, more);
      if (best.length) out.push({ lent: count, teams: best });
    }
    return out;

    function search(count, more) {
      const extra = fill.slice(0, rules.lent - count - more), extraMost = extra.reduce((sum, mon) => sum + most(mon), 0);
      const best = [];
      const floor = () => best.length < top ? -Infinity : best[best.length - 1].score;
      const add = team => {
        const value = score([...team, ...extra], rules);
        if (value <= floor()) return;
        best.push({ own: team.filter(mon => !mon.from), lent: team.filter(mon => mon.from), score: value });
        best.sort((a, b) => b.score - a.score);
        if (best.length > top) best.pop();
      };
      // 先定借来的，再定自己的；自己的能放满就放满，放不满也算
      const pickOwn = (team, start, sum, number) => {
        for (let i = start; i < pool.length && number < rules.own; i++) {
          const mon = pool[i];
          if (sum + most(mon) + ownPeakRest(rules.own - number - 1) + extraMost <= floor()) break;
          if (!fits(team, mon, rules)) continue;
          pickOwn([...team, mon], i + 1, sum + most(mon), number + 1);
        }
        // 没放满的，只有真的再也放不进别的时候才算
        if (number === rules.own || number && !pool.some(mon => !team.includes(mon) && fits(team, mon, rules))) add(team);
      };
      const ownPeakRest = n => n > 0 ? ownPeak(n) : 0;
      // 从 list 里挑 number 只，挑够了接着做 next；rest 是后面几步最多还能带来多少
      const pick = (list, top, number, rest, next) => {
        const go = (team, start, sum, missing) => {
          if (!missing) { next(team, sum); return; }
          for (let i = start; i <= list.length - missing; i++) {
            const mon = list[i];
            if (sum + most(mon) + (missing > 1 ? top(missing - 1) : 0) + rest <= floor()) break;
            if (fits(team, mon, rules)) go([...team, mon], i + 1, sum + most(mon), missing - 1);
          }
        };
        return (team, sum) => go(team, 0, sum, number);
      };
      const last = ownPeak(rules.own) + extraMost;
      const pickMore = pick(helpers, lentPeak, more, last, (team, sum) => pickOwn(team, 0, sum, 0));
      pick(pinned, pinPeak, count, (more ? lentPeak(more) : 0) + last, pickMore)([], 0);
      return best;
    }
  }

  globalThis.SpiderRaidPlan = { score, why, fits, trim, solve };
})();
