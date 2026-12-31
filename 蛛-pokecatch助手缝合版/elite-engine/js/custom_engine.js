/**
 * 自定义阵容合法性校验、机制提醒、WASM 模拟执行、BOX 自动配队与变化技禁用优化模块。
 */

import { areMonsTeamApart, clampInt, fmtNum, fmtPct, formatDexBadgeCode } from "./utils.js";
import { resolveMonShinyBonus } from "./custom_box.js";

export function validateSquadSlice(
  monsSlice,
  gameData,
  maxLegends,
  blockArceus,
  strictSpeciesDup,
  prefixLabel = ""
) {
  const errors = [];
  let megaCount = 0;
  let legendCount = 0;
  const seenSpecies = new Map();
  const seenSingle = new Map();

  for (let i = 0; i < monsSlice.length; i++) {
    const mon = monsSlice[i];
    const sp = gameData.pokemonById.get(Number(mon.id));
    if (!sp) {
      errors.push(`${prefixLabel}${formatDexBadgeCode(mon.id, gameData)} 不存在于当前图鉴`);
      continue;
    }
    if (blockArceus && (sp.id === 493 || (sp.id >= 49301 && sp.id <= 49317))) {
      errors.push(`${prefixLabel}${sp.name_zh} 无法参加阿尔宙斯世界首领一阶段破盾`);
    }
    if (sp.is_mega) megaCount++;
    if (sp.legendary || sp.mythical) legendCount++;

    const dupKey =
      strictSpeciesDup || sp.is_mega || sp.single_group > 0
        ? String(sp.id)
        : `${sp.id}:${mon.shiny ? 1 : 0}`;
    if (seenSpecies.has(dupKey)) {
      errors.push(`${prefixLabel}${sp.name_zh} 重复上阵`);
    } else {
      seenSpecies.set(dupKey, sp.name_zh);
    }
    if (sp.single_group > 0) {
      if (seenSingle.has(sp.single_group)) {
        errors.push(`${prefixLabel}${sp.name_zh} 与 ${seenSingle.get(sp.single_group)} 属于同一独立形态限制`);
      } else {
        seenSingle.set(sp.single_group, sp.name_zh);
      }
    }
    for (let j = 0; j < i; j++) {
      const prev = monsSlice[j];
      if (areMonsTeamApart(sp.id, prev.id, gameData)) {
        const prevSp = gameData.pokemonById.get(Number(prev.id));
        errors.push(
          `${prefixLabel}${sp.name_zh} 与 ${prevSp?.name_zh || formatDexBadgeCode(prev.id, gameData)} 存在合体互斥`
        );
      }
    }
  }

  if (megaCount > 1) {
    errors.push(`${prefixLabel}单队最多携带 1 只超级进化宝可梦（当前 ${megaCount} 只）`);
  }
  if (maxLegends >= 0 && legendCount > maxLegends) {
    errors.push(
      maxLegends === 0
        ? `${prefixLabel}当前模式不可携带传说或幻之宝可梦（当前 ${legendCount} 只）`
        : `${prefixLabel}当前模式最多携带 ${maxLegends} 只传说或幻之宝可梦（当前 ${legendCount} 只）`
    );
  }
  return errors;
}

export function toEngineMonSpec(mon, customState = null, gameData = null, options = {}) {
  const { fixedShinyBonus = null } = options;
  const out = {
    id: Number(mon.id),
    level: clampInt(mon.level, 1, 100, 100),
    shiny: Boolean(mon.shiny),
    rank: clampInt(mon.rank, 0, 5, 0),
  };
  if (fixedShinyBonus !== null && fixedShinyBonus !== undefined) {
    out.shiny_bonus = Number(fixedShinyBonus);
  } else if (customState && gameData) {
    out.shiny_bonus = resolveMonShinyBonus(mon, customState, gameData);
  }
  if (mon.taste && typeof mon.taste === "object" && mon.taste.h && Object.keys(mon.taste.up || {}).length) {
    out.taste = mon.taste;
  }
  if (Array.isArray(mon.ban) && mon.ban.length) {
    out.ban = [...mon.ban];
  }
  if (mon.boxUid) {
    out.source_uid = String(mon.boxUid);
  }
  if (Number(mon.unequipFromMegaId) > 0) {
    out.unequip_mega = true;
  }
  if (Array.isArray(mon.forms) && mon.forms.length) {
    out.forms = mon.forms.map((fid) => Number(fid)).filter((fid) => Number.isFinite(fid) && fid > 0);
  }
  return out;
}

function getActiveStatusBanKeys(mon) {
  const raw = Array.isArray(mon?.ban)
    ? mon.ban
    : Array.isArray(mon?.banned_moves)
      ? mon.banned_moves
      : [];
  return [...new Set(raw.map(String).filter(Boolean))];
}

function formatSpeciesWithCode(id, gameData) {
  const sp = gameData?.pokemonById?.get(Number(id));
  const code = formatDexBadgeCode(sp || id, gameData);
  const name = sp?.name_zh || sp?.name || "";
  return { sp, code, name, display: name ? `${code} ${name}` : code };
}

function resolveMoveNamesZh(keys, gameData) {
  return keys.map((k) => gameData?.moves?.[k]?.name_zh || k);
}

export function collectTeamStatusBans(team, gameData) {
  if (!Array.isArray(team) || !team.length) return [];
  const items = [];
  for (let i = 0; i < team.length; i++) {
    const mon = team[i];
    const moveKeys = getActiveStatusBanKeys(mon);
    if (!moveKeys.length) continue;
    const { code, name, display } = formatSpeciesWithCode(mon.id, gameData);
    const moveNames = resolveMoveNamesZh(moveKeys, gameData);
    items.push({
      slot: i,
      id: Number(mon.id),
      boxUid: mon.boxUid || mon.source_uid || "",
      code,
      name: name || code,
      display,
      moveKeys,
      moveNames,
      actionLabel: "禁用",
      text: `${display} 禁用 ${moveNames.join("、")}`,
    });
  }
  return items;
}

function computeObjectiveForAlert(r, teamSize = 6, multiNonGauntlet = false, speedFarm = false) {
  let score = Number(r.win_rate || 0) * 100.0 + 35.0 * (1.0 - Number(r.avg_enemy_remaining_hp_pct || 0));
  if (multiNonGauntlet && Array.isArray(r.per_battle) && r.per_battle.length > 1) {
    let minWr = 1.0;
    let maxEhp = 0.0;
    for (const pb of r.per_battle) {
      if (pb.win_rate < minWr) minWr = pb.win_rate;
      if (pb.avg_enemy_remaining_hp_pct > maxEhp) maxEhp = pb.avg_enemy_remaining_hp_pct;
    }
    score += minWr * 20.0 + (1.0 - maxEhp) * 10.0;
  }
  const ts = Math.max(1, teamSize);
  if (speedFarm && Number(r.win_rate || 0) >= 0.95 - 1e-9 && Number(r.stall_rate || 0) <= 1e-9) {
    score += 40.0 + 0.8 * Math.max(0.0, 60.0 - Number(r.avg_rounds || 0));
    score += 0.25 * (Number(r.avg_survivors || 0) / ts) + 0.15 * Number(r.avg_remaining_hp_pct || 0);
    return score;
  }
  score += 1.5 * (Number(r.avg_survivors || 0) / ts);
  score += 1.0 * Number(r.avg_remaining_hp_pct || 0);
  score -= 0.015 * Math.min(Number(r.avg_rounds || 0), 60.0) * Number(r.win_rate || 0);
  score -= 2.0 * Number(r.stall_rate || 0);
  return score;
}

export function compareBanOptimizationGain(modeKey, baseSim, optSim, opts = {}) {
  const mk = String(modeKey || optSim?.mode || "");
  if (!baseSim || !optSim || mk === "world_boss" || optSim.mode === "world_boss") {
    return { improved: false, metricLabel: "", beforeText: "", afterText: "", deltaText: "" };
  }
  if (optSim.avg_floor !== undefined && baseSim.avg_floor !== undefined) {
    const before = Number(baseSim.avg_floor || 0);
    const after = Number(optSim.avg_floor || 0);
    const diff = after - before;
    return {
      improved: diff >= 0.5,
      metricLabel: "期望层数",
      beforeText: `${fmtNum(before, 1)}F`,
      afterText: `${fmtNum(after, 1)}F`,
      deltaText: `${diff >= 0 ? "+" : ""}${fmtNum(diff, 1)}F`,
    };
  }
  if (
    mk === "bloc" ||
    optSim.mode === "simulate_bloc" ||
    (optSim.avg_progress_steps !== undefined && baseSim.avg_progress_steps !== undefined)
  ) {
    const bProg = Number(baseSim.avg_progress_steps || 0);
    const oProg = Number(optSim.avg_progress_steps || 0);
    const bDmg = Number(baseSim.avg_total_damage ?? baseSim.avg_damage ?? 0);
    const oDmg = Number(optSim.avg_total_damage ?? optSim.avg_damage ?? 0);
    const relGain = bDmg > 0 ? (oDmg - bDmg) / bDmg : oDmg > 0 ? 1 : 0;
    const dmgDiff = Math.round(oDmg - bDmg);
    return {
      improved: oProg - bProg >= 0.05 || (dmgDiff > 0 && relGain >= 0.015),
      metricLabel: "平均总伤",
      beforeText: Math.round(bDmg).toLocaleString("en-US"),
      afterText: Math.round(oDmg).toLocaleString("en-US"),
      deltaText: `${dmgDiff >= 0 ? "+" : ""}${dmgDiff.toLocaleString("en-US")}`,
    };
  }
  if (optSim.win_rate !== undefined && baseSim.win_rate !== undefined) {
    const before = Number(baseSim.win_rate || 0);
    const after = Number(optSim.win_rate || 0);
    const diff = after - before;
    if (diff >= 0.015) {
      return {
        improved: true,
        metricLabel: "胜率",
        beforeText: fmtPct(before),
        afterText: fmtPct(after),
        deltaText: `+${(diff * 100).toFixed(1)}%`,
      };
    }
    if (opts?.speedFarm) {
      const beforeStall = Number(baseSim.stall_rate || 0);
      const afterStall = Number(optSim.stall_rate || 0);
      const beforeRounds = Number(baseSim.avg_rounds || 0);
      const afterRounds = Number(optSim.avg_rounds || 0);
      if (
        before >= 0.95 - 1e-9 &&
        after >= 0.95 - 1e-9 &&
        beforeStall <= 1e-9 &&
        afterStall <= 1e-9 &&
        Number.isFinite(beforeRounds) &&
        Number.isFinite(afterRounds)
      ) {
        const saved = beforeRounds - afterRounds;
        const relSaved = beforeRounds > 0 ? saved / beforeRounds : 0;
        const ts = opts.teamSize || 6;
        const mng = Boolean(opts.multiNonGauntlet);
        const baseObj = computeObjectiveForAlert(baseSim, ts, mng, true);
        const optObj = computeObjectiveForAlert(optSim, ts, mng, true);
        if (saved >= 1.0 && relSaved >= 0.1 && optObj > baseObj + 0.35) {
          const wrNote = Math.abs(diff) >= 0.005 ? `，胜率 ${fmtPct(before)} → ${fmtPct(after)}` : "";
          return {
            improved: true,
            metricKind: "avg_rounds",
            metricLabel: "平均回合",
            beforeText: `${fmtNum(beforeRounds, 1)} 回合`,
            afterText: `${fmtNum(afterRounds, 1)} 回合`,
            deltaText: `-${fmtNum(saved, 1)} 回合${wrNote}`,
          };
        }
      }
    }
    return {
      improved: false,
      metricLabel: "胜率",
      beforeText: fmtPct(before),
      afterText: fmtPct(after),
      deltaText: `${diff >= 0 ? "+" : ""}${(diff * 100).toFixed(1)}%`,
    };
  }
  return { improved: false, metricLabel: "", beforeText: "", afterText: "", deltaText: "" };
}

// 让核心把一支队伍打若干场，返回胜率、层数或总伤
export function runCustomSimulation({ roster, customState, modeCtx, cfgSnapshot, gameData, workerPool, runs, seed = 42 }) {
  const { mode } = modeCtx;
  const size = mode === "tower" ? roster.length : mode === "bloc" ? 10 : 6;
  const team = roster.slice(0, size).map((mon) => toEngineMonSpec(mon, customState, gameData));
  const common = { ally_shiny_bonus: Number(customState.allyShinyBonus) || 0, runs, seed };
  if (mode === "bloc") {
    return workerPool.call({ mode: "simulate_bloc", team, boss_id: modeCtx.blocBossId, taste: modeCtx.blocTaste, ...common });
  }
  if (mode === "candy") {
    return workerPool.call({
      mode: "simulate_candy", team, type: cfgSnapshot.candyType, max_floor: cfgSnapshot.candyMaxFloor, max_dex: cfgSnapshot.candyMaxDex,
      ...(modeCtx.candyDayKey ? { day_key: modeCtx.candyDayKey } : {}), ...common,
    });
  }
  if (mode === "tower") {
    return workerPool.call({
      mode: "simulate_tower", box: team, max_floor: cfgSnapshot.towerMaxFloor, max_dex: cfgSnapshot.towerMaxDex, week_key: modeCtx.towerWeekKey,
      ...(modeCtx.autoSwitch === false ? { auto_switch: false } : {}), ...common,
    });
  }
  return simulateRoads({ team, modeCtx, workerPool, runs, seed });
}

// 打一段路。主线里小兵每次不一样，备了几份对手时平摊场数再合起来
export async function simulateRoads({ team, modeCtx, workerPool, runs, seed }) {
  const roads = modeCtx.samples || [modeCtx.battles], each = Math.max(1, Math.round(runs / roads.length));
  const results = await Promise.all(roads.map((battles, index) => workerPool.call({
    mode: "simulate", team, battles: battles.map((battle) => ({ ...battle, ally_shiny_bonus: 0 })),
    gauntlet: Boolean(modeCtx.gauntlet), runs: each, seed: seed + index, capture_replay: false,
  })));
  if (results.length === 1) return results[0];
  const mean = (key) => results.reduce((sum, result) => sum + (Number(result[key]) || 0), 0) / results.length;
  return {
    ...results[0], runs: each * results.length, win_rate: mean("win_rate"), avg_rounds: mean("avg_rounds"), avg_survivors: mean("avg_survivors"),
    avg_enemy_remaining_hp_pct: mean("avg_enemy_remaining_hp_pct"), avg_remaining_hp_pct: mean("avg_remaining_hp_pct"),
  };
}

