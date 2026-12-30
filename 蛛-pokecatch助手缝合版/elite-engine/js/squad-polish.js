// 本项目自己写的一步：引擎给出几支队伍后，再逐只换人试打，挑出更好的一支。
// 只管挑人，怎么试打（play）和能不能同队（legal）由调用的地方传进来，方便单独测试。

// 稳定：先看胜率，再看对手剩多少血；速杀：胜率到 95% 之后只比回合数
export const FAST_WIN = 0.95;
export function scoreOf(result, fast, baseRounds = 0) {
  const win = Number(result?.win_rate) || 0, rounds = Number(result?.avg_rounds) || 0;
  if (fast && win >= FAST_WIN - 1e-9 && baseRounds > 0) return 200 + 100 * (1 - rounds / baseRounds) + 20 * (win - 1);
  // 胜率一样时，回合少的优先，再看自己剩多少血
  return 100 * win + 35 * (1 - (Number(result?.avg_enemy_remaining_hp_pct) || 0))
    + (Number(result?.avg_remaining_hp_pct) || 0) - (baseRounds > 0 ? 3 * win * rounds / baseRounds : 0);
}

const keyOf = (team) => team.map((mon) => mon.cand_idx).sort().join("|");

/**
 * teams：引擎给的队伍；bench：替补；play(team, runs, seed) 返回试打结果；legal(team) 判断能否同队。
 * screen 为真时，先让每只替补顶掉出力最少的那只试打几场，再决定留哪些替补（多场连战用）。
 */
export async function polish({ teams, bench, play, legal, fast = false, screen = false, rounds = 3, keep = 24 }) {
  const unique = [...new Map(teams.filter((team) => team?.length).map((team) => [keyOf(team), team])).values()];
  if (!unique.length) return null;
  // 同一批随机数上比较，差距才可信
  const first = await Promise.all(unique.map((team) => play(team, 300, 555)));
  const base = Math.min(...first.filter((r) => r.win_rate >= FAST_WIN - 1e-9).map((r) => r.avg_rounds));
  const ref = Number.isFinite(base) ? base : 0;
  const score = (result) => scoreOf(result, fast, ref || Number(result?.avg_rounds) || 1);
  let at = 0;
  first.forEach((result, index) => { if (score(result) > score(first[at])) at = index; });
  let best = unique[at], sim = first[at];
  // 打过 300 场的都记下，最后除了最好的，再交出几支接近的，由游戏程序实打时一起比
  const tried = new Map(unique.map((team, index) => [keyOf(team), { team, value: score(first[index]) }]));
  const done = () => ({ team: best, sim, others: [...tried].filter(([key]) => key !== keyOf(best)).map(([, one]) => one).sort((a, b) => b.value - a.value).slice(0, 2).map(({ team }) => team) });
  const settled = () => !fast && sim.win_rate >= 0.997 || !fast && sim.win_rate <= 0 && sim.avg_enemy_remaining_hp_pct > 0.5;
  if (!rounds || settled()) return done();

  const swaps = (list) => {
    const seen = new Set([keyOf(best)]), out = [];
    for (const mon of list) for (let i = 0; i < best.length; i++) {
      const team = best.map((old, j) => (j === i ? mon : old)), key = keyOf(team);
      if (seen.has(key) || !legal(team)) continue;
      seen.add(key);
      out.push(team);
    }
    return out;
  };
  const top = async (list, runs, seed, count) => {
    const results = await Promise.all(list.map((team) => play(team, runs, seed)));
    return results.map((result, index) => ({ result, team: list[index], value: score(result) }))
      .sort((a, b) => b.value - a.value).slice(0, count);
  };

  let list = bench;
  if (screen) {
    const share = sim.per_mon_stats?.map((mon) => mon.damage_share) || [];
    const weak = share.length === best.length ? share.indexOf(Math.min(...share)) : best.length - 1;
    const tries = bench.map((mon) => best.map((old, j) => (j === weak ? mon : old))).filter(legal);
    list = (await top(tries, 14, 71, keep)).map(({ team }) => team[weak]);
  }
  // 几乎打不赢的，再换也没多大用，只试一轮
  const most = sim.win_rate < 0.01 ? 1 : rounds;
  for (let round = 0; round < most; round++) {
    const quick = await top(swaps(list), 16, 100 + round, 10);
    if (!quick.length) break;
    const some = await top(quick.map(({ team }) => team), 100, 200 + round, 3);
    const [now, ...rivals] = await Promise.all([best, ...some.map(({ team }) => team)].map((team) => play(team, 300, 300 + round)));
    let pick = -1;
    rivals.forEach((result, index) => { tried.set(keyOf(some[index].team), { team: some[index].team, value: score(result) }); });
    rivals.forEach((result, index) => { if (score(result) > score(pick < 0 ? now : rivals[pick])) pick = index; });
    // 差一点点多半是运气，不换
    if (pick < 0 || score(rivals[pick]) - score(now) < (fast && now.win_rate >= FAST_WIN ? 1.5 : 1)) break;
    best = some[pick].team;
    sim = rivals[pick];
    if (settled()) break;
  }
  return done();
}
