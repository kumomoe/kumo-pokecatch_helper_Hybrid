/**
 * 自定义阵容合法性校验、机制提醒、WASM 模拟执行、BOX 自动配队与变化技禁用优化模块。
 */

import { buildCustomBoxSearchParams, optimizeWorldBoss18, simulateWorldBoss18 } from "./modes.js";
import { areMonsTeamApart, clampInt, fmtNum, fmtPct, formatDexBadgeCode } from "./utils.js";
import {
  buildTowerClimbRoster,
  createCustomMonEntry,
  formatShinyBonusSummary,
  getLearnableStatusMoves,
  getUnequippedBaseId,
  hasEffectiveDamagingMove,
  hasMegaStoneForMon,
  resolveMonShinyBonus,
} from "./custom_box.js";

export function resolveCustomModeTeamPlan(customState, modeCtx, gameData) {
  const enabledAll = (customState?.roster || []).filter((m) => m.enabled !== false);
  const mode = modeCtx?.mode || "story_single";
  const isClimb = mode === "tower" && modeCtx?.towerSubMode === "climb";
  const hasImportedBox = (customState?.importedBox?.length || 0) > 0;
  if (isClimb && hasImportedBox && gameData?.pokemonById) {
    const lv100 = Boolean(customState?.autoTeamLv100);
    const { fullBox, rawEligibleCount } = buildTowerClimbRoster(customState, gameData, { lv100 });
    const frontlinePreview = fullBox.filter((m, idx) => idx < 12 || (Array.isArray(m.ban) && m.ban.length > 0));
    return {
      targetCount: fullBox.length,
      enabledTotal: fullBox.length,
      rawEligibleCount,
      selectedMons: fullBox,
      frontlinePreview,
      isClimbBox: true,
      isClimbFullBox: true,
      isWorldBoss: false,
      worldBossWaves: [],
      teamLabel: `全盒自动接力（已导入 BOX 经官方规则去重后共 ${fullBox.length} 只入塔，前 6 只首发，战败自动顺位递补）`,
    };
  }

  const isWorldBoss = mode === "world_boss";
  const targetCount = isClimb
    ? enabledAll.length
    : mode === "raid"
      ? 2
      : mode === "underground"
        ? 3
        : mode === "bloc"
          ? 10
          : isWorldBoss
            ? 18
            : 6;

  const selectedMons = isClimb ? enabledAll : enabledAll.slice(0, targetCount);
  const teamLabel = isClimb
    ? `接力池（当前手动配置 ${enabledAll.length} 只；导入 BOX 后自动全盒出战）`
    : mode === "raid"
      ? `前 2 只己方 + 4 随机助战（已选 ${selectedMons.length}/2）`
      : mode === "underground"
        ? `前 3 只探险队（已选 ${selectedMons.length}/3）`
        : mode === "bloc"
          ? `前 10 只实时输出队（已选 ${selectedMons.length}/10）`
          : isWorldBoss
            ? `3 队 × 6 只破盾队（已选 ${selectedMons.length}/18）`
            : `前 6 只常规队伍（已选 ${selectedMons.length}/6）`;

  return {
    targetCount,
    enabledTotal: enabledAll.length,
    selectedMons,
    frontlinePreview: [],
    isClimbBox: isClimb,
    isClimbFullBox: false,
    isWorldBoss,
    worldBossWaves: isWorldBoss
      ? [selectedMons.slice(0, 6), selectedMons.slice(6, 12), selectedMons.slice(12, 18)]
      : [],
    teamLabel,
  };
}

function validateSquadSlice(
  monsSlice,
  gameData,
  maxLegends,
  blockArceus,
  strictSpeciesDup,
  prefixLabel = "",
  options = {}
) {
  const { allowMultiMega = false, allowTeamApart = false } = options;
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
    if (!allowTeamApart) {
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
  }

  if (!allowMultiMega && megaCount > 1) {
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

export function validateCustomRoster(customState, modeCtx, gameData) {
  const plan = resolveCustomModeTeamPlan(customState, modeCtx, gameData);
  const errors = [];
  const warnings = [];
  const mons = plan.selectedMons;

  if (!mons.length) {
    const hasBox = (customState?.importedBox?.length || 0) > 0;
    errors.push(
      hasBox
        ? "当前尚未勾选出战宝可梦：可点击「从 BOX 选人」点选，或点击左侧「基于 BOX 自动配队」"
        : "请至少保留并启用 1 只宝可梦"
    );
    return { legal: false, effectiveLegal: false, errors, warnings, plan };
  }

  if (plan.isWorldBoss) {
    const waveNames = ["第 1 队：", "第 2 队：", "第 3 队："];
    plan.worldBossWaves.forEach((wave, wi) => {
      if (wave.length) {
        errors.push(...validateSquadSlice(wave, gameData, -1, false, false, waveNames[wi]));
      }
    });
    const seenAcross = new Set();
    for (const mon of mons) {
      const sp = gameData.pokemonById.get(Number(mon.id));
      const key = `${Number(mon.id)}:${mon.shiny ? 1 : 0}`;
      if (seenAcross.has(key)) {
        errors.push(`世界首领 3 队 18 位中存在重复出战：${sp?.name_zh || formatDexBadgeCode(mon.id, gameData)}`);
      } else {
        seenAcross.add(key);
      }
    }
  } else if (plan.isClimbBox) {
    const bad = mons.filter((m) => !gameData.pokemonById.has(Number(m.id)));
    if (bad.length) errors.push(`当前接力池含 ${bad.length} 条未知编号`);
  } else {
    const mKey = modeCtx?.mode || "story_single";
    const isTowerSingle = mKey === "tower";
    const strictSpeciesDup =
      mKey === "league_elite" ||
      mKey === "legend_elite" ||
      isTowerSingle ||
      (mKey === "mega_raid" && modeCtx?.megaSubMode !== "mega_chapter");
    errors.push(
      ...validateSquadSlice(mons, gameData, modeCtx?.maxLegends ?? -1, false, strictSpeciesDup, "", {
        allowMultiMega: isTowerSingle,
        allowTeamApart: isTowerSingle,
      })
    );
  }

  const seenBoxUids = new Set();
  for (const mon of mons) {
    if (mon.boxUid) {
      if (seenBoxUids.has(mon.boxUid)) {
        const sp = gameData.pokemonById.get(Number(mon.id));
        errors.push(`同一只 BOX 宝可梦（${sp?.name_zh || formatDexBadgeCode(mon.id, gameData)}）不可同时以多种形态重复上阵`);
      } else {
        seenBoxUids.add(mon.boxUid);
      }
    }
  }

  // 若已导入含超级石清单的 BOX，校验出战 Mega 宝可梦是否持有对应普通/异色超级石
  if (customState?.ownedMegaStones?.known) {
    for (const mon of mons) {
      if (!hasMegaStoneForMon(mon, customState, gameData)) {
        const sp = gameData.pokemonById.get(Number(mon.id));
        errors.push(
          `${sp?.name_zh || formatDexBadgeCode(mon.id, gameData)} 尚未持有对应的${mon.shiny ? "异色" : "普通"}超级石`
        );
      }
    }
  }

  if (!plan.isClimbBox && plan.enabledTotal > plan.targetCount) {
    warnings.push(`当前共启用 ${plan.enabledTotal} 只，本模式将截取前 ${plan.targetCount} 只出战。`);
  }
  if (!plan.isClimbBox && !plan.isWorldBoss && mons.length < plan.targetCount) {
    warnings.push(`当前出战人数为 ${mons.length}/${plan.targetCount}，可继续添加队员。`);
  }
  if (modeCtx?.mode === "underground" && Array.isArray(customState?.ugExcludedUids) && customState.ugExcludedUids.length) {
    const ugExcludedSet = new Set(customState.ugExcludedUids);
    const hitExcluded = mons.filter((m) => m.boxUid && ugExcludedSet.has(m.boxUid));
    if (hitExcluded.length > 0) {
      warnings.push("当前阵容包含已标记「今日已出战」的地下探险精灵，建议更换或取消标记。");
    }
  }

  const legal = errors.length === 0;
  const effectiveLegal = mons.length > 0 && (legal || Boolean(customState?.ignoreLegality));
  return { legal, effectiveLegal, errors, warnings, plan };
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

export function buildCustomMechWarnings(team, modeCtx, gameData) {
  const notices = [];
  if (!Array.isArray(team) || !team.length || !modeCtx) return notices;
  const formatNames = (list) => {
    const names = list.slice(0, 3).map((m) => {
      const sp = gameData?.pokemonById?.get(Number(m.id));
      const code = formatDexBadgeCode(sp || m.id, gameData);
      return sp?.name_zh ? `${code} ${sp.name_zh}` : code;
    });
    return list.length > 3 ? `${names.join("、")} 等 ${list.length} 只` : names.join("、");
  };

  if (modeCtx.hasRankAura) {
    const auraHits = team.filter((m) => Number(m.rank || 0) > 0 && !m.shiny);
    if (auraHits.length > 0) {
      notices.push(
        `升阶光环提醒：当前关卡启用升阶光环，队内非异色升阶成员（${formatNames(auraHits)}）会触发敌方倍率强化；异色宝可梦不受此影响，建议改用异色或 0 阶。`
      );
    }
  } else if (Number(modeCtx.eliteTier) > 0) {
    const cap = Number(modeCtx.eliteTier);
    const overHits = team.filter((m) => Number(m.rank || 0) > cap);
    if (overHits.length > 0) {
      notices.push(
        `精英阶数上限提醒：本阶常规上限为 ${cap} 阶，队内超阶成员（${formatNames(overHits)}）超出部分按 0.1 倍边际收益折算。`
      );
    }
  }
  return notices;
}

function resolveEffectiveCustomRuns(customState, modeKey, modeCtx, overrideRuns = null) {
  if (overrideRuns !== null && overrideRuns !== undefined) {
    return Math.max(1, Math.trunc(Number(overrideRuns) || 1));
  }
  const runs = clampInt(customState?.simRuns ?? 200, 20, 1000, 200);
  if (modeKey === "bloc") return Math.min(runs, 100);
  if (modeKey === "candy") return Math.min(runs, 120);
  if (modeKey === "tower" && modeCtx?.towerSubMode === "climb") return Math.min(runs, 80);
  if (modeKey === "underground") return Math.min(runs, 100);
  return runs;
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

export function diffTeamStatusBanChanges(beforeTeam, afterTeam, gameData) {
  if (!Array.isArray(afterTeam) || !afterTeam.length) return [];
  const beforeByKey = new Map();
  (beforeTeam || []).forEach((m, idx) => {
    const key = m?.boxUid || m?.source_uid || `${idx}:${Number(m?.id || 0)}:${m?.shiny ? 1 : 0}`;
    beforeByKey.set(key, new Set(getActiveStatusBanKeys(m)));
  });
  const changes = [];
  afterTeam.forEach((m, idx) => {
    const key = m?.boxUid || m?.source_uid || `${idx}:${Number(m?.id || 0)}:${m?.shiny ? 1 : 0}`;
    const prevSet = beforeByKey.get(key) || new Set();
    const curKeys = getActiveStatusBanKeys(m);
    const curSet = new Set(curKeys);
    const added = curKeys.filter((k) => !prevSet.has(k));
    const removed = [...prevSet].filter((k) => !curSet.has(k));
    if (!added.length && !removed.length) return;
    const { code, name, display } = formatSpeciesWithCode(m.id, gameData);
    if (added.length) {
      const moveNames = resolveMoveNamesZh(added, gameData);
      changes.push({
        slot: idx,
        id: Number(m.id),
        code,
        name: name || code,
        display,
        moveKeys: added,
        moveNames,
        actionLabel: "禁用",
        text: `${display} 禁用 ${moveNames.join("、")}`,
      });
    }
    if (removed.length) {
      const moveNames = resolveMoveNamesZh(removed, gameData);
      changes.push({
        slot: idx,
        id: Number(m.id),
        code,
        name: name || code,
        display,
        moveKeys: removed,
        moveNames,
        actionLabel: "开启",
        text: `${display} 开启 ${moveNames.join("、")}`,
      });
    }
  });
  return changes;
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

async function executeCustomSimCall({
  team,
  modeCtx,
  cfgSnapshot,
  customState,
  gameData,
  workerPool,
  runs,
  captureReplay = true,
}) {
  const shinyBonus = Number(customState?.allyShinyBonus ?? 0.2);
  const maxDex = gameData.maxImplementedDex || 721;
  const modeKey = modeCtx.mode;
  const effRuns = resolveEffectiveCustomRuns(customState, modeKey, modeCtx, runs);

  if (modeKey === "world_boss") {
    return simulateWorldBoss18(team, gameData, 0.1);
  }
  if (modeKey === "bloc") {
    return workerPool.call({
      mode: "simulate_bloc",
      boss_id: modeCtx.blocBossId,
      taste: modeCtx.blocTaste,
      team,
      ally_shiny_bonus: shinyBonus,
      runs: effRuns,
      seed: 42,
    });
  }
  if (modeKey === "raid" && modeCtx.teamSize === 2) {
    return workerPool.call({
      mode: "simulate_raid",
      mine: team.slice(0, 2),
      battle: { ...modeCtx.battles[0], ally_shiny_bonus: 0.1 },
      bot_dex_max: cfgSnapshot?.raidBotDexMax || maxDex,
      runs: effRuns,
      seed: 42,
      capture_replay: captureReplay,
    });
  }
  if (modeKey === "candy") {
    return workerPool.call({
      mode: "simulate_candy",
      team,
      type: cfgSnapshot?.candyType || "dragon",
      max_floor: Number(cfgSnapshot?.candyMaxFloor) || 120,
      max_dex: Number(cfgSnapshot?.candyMaxDex) || maxDex,
      ally_shiny_bonus: shinyBonus,
      runs: effRuns,
      seed: 42,
    });
  }
  if (modeKey === "tower" && modeCtx.towerSubMode === "climb") {
    return workerPool.call({
      mode: "simulate_tower",
      box: team,
      max_floor: Number(cfgSnapshot?.towerMaxFloor) || 200,
      max_dex: Number(cfgSnapshot?.towerMaxDex) || maxDex,
      ally_shiny_bonus: shinyBonus,
      runs: effRuns,
      seed: 42,
    });
  }
  if (modeKey === "underground") {
    return workerPool.call({
      mode: "simulate_underground",
      team: team.slice(0, 3),
      theme_types: modeCtx.ugThemeObj?.types || ["normal", "bug", "flying"],
      start_floor: Number(cfgSnapshot?.ugStartFloor) || 1,
      max_floor: modeCtx.ugMaxFloorResolved || 1000,
      max_dex: Number(cfgSnapshot?.ugMaxDex) || maxDex,
      is_night: Boolean(cfgSnapshot?.ugNight),
      arceus_unlocked: Boolean(cfgSnapshot?.ugArceusOut),
      ally_shiny_bonus: shinyBonus,
      runs: effRuns,
      seed: 42,
    });
  }

  const reqBattles = (modeCtx.battles || []).map((b) => ({ ...b, ally_shiny_bonus: shinyBonus }));
  return workerPool.call({
    mode: "simulate",
    team,
    battles: reqBattles,
    gauntlet: Boolean(modeCtx.gauntlet),
    runs: effRuns,
    seed: 42,
    capture_replay: captureReplay,
  });
}

export async function evaluateCustomBanOptimizationAlert({
  team,
  sim,
  modeCtx,
  cfgSnapshot,
  customState,
  gameData,
  workerPool,
  runs = null,
  baselineTeam = null,
  baselineSim = null,
}) {
  if (!modeCtx || modeCtx.mode === "world_boss" || !sim || !Array.isArray(team) || !team.length) {
    return null;
  }
  const activeBans = collectTeamStatusBans(team, gameData);
  const diffChanges = baselineTeam ? diffTeamStatusBanChanges(baselineTeam, team, gameData) : [];
  if (!activeBans.length && !diffChanges.length) {
    return null;
  }

  let refSim = baselineSim;
  if (!refSim && workerPool) {
    const compareTeam = baselineTeam
      ? baselineTeam
      : team.map((m) => ({ ...m, ban: [] }));
    refSim = await executeCustomSimCall({
      team: compareTeam,
      modeCtx,
      cfgSnapshot,
      customState,
      gameData,
      workerPool,
      runs,
      captureReplay: false,
    });
  }
  const gain = compareBanOptimizationGain(modeCtx.mode, refSim, sim, {
    speedFarm: Boolean(modeCtx.speedFarm),
    teamSize: modeCtx.mode === "raid" ? 6 : team.length || 6,
    multiNonGauntlet: !modeCtx.gauntlet && (modeCtx.battles?.length || 0) > 1,
  });
  if (!gain.improved) {
    return null;
  }

  const items = diffChanges.length ? diffChanges : activeBans;
  return {
    title: "变化技优化提醒",
    modeKey: modeCtx.mode,
    comparedLabel: baselineTeam ? "较优化前" : "较不禁用变化技",
    metricLabel: gain.metricLabel,
    beforeText: gain.beforeText,
    afterText: gain.afterText,
    deltaText: gain.deltaText,
    items,
    activeBans,
    summary: items.map((x) => x.text).join("；"),
  };
}

export async function runCustomSimulation({
  customState,
  modeCtx,
  cfgSnapshot,
  gameData,
  workerPool,
  runs: runsOverride = null,
  skipBanCheck = false,
  baselineTeam = null,
}) {
  const plan = resolveCustomModeTeamPlan(customState, modeCtx, gameData);
  const modeKey = modeCtx.mode;
  const specOpts = {};
  const team = plan.selectedMons.map((m) => toEngineMonSpec(m, customState, gameData, specOpts));
  const shinySummary = formatShinyBonusSummary(customState);
  const runs = resolveEffectiveCustomRuns(customState, modeKey, modeCtx, runsOverride);
  const mechWarnings = buildCustomMechWarnings(team, modeCtx, gameData);

  const simTeam =
    modeKey === "raid" && modeCtx.teamSize === 2
      ? team.slice(0, 2)
      : modeKey === "underground"
        ? team.slice(0, 3)
        : team;

  const baseBundle = {
    tier: "custom",
    label: modeCtx.mode === "tower" && modeCtx.towerSubMode === "climb" && plan.isClimbFullBox
      ? "对战塔全盒模拟"
      : "自定义阵容模拟",
    subLabel:
      modeKey === "world_boss"
        ? `${plan.teamLabel} · 固定异色加成 +10%`
        : `${plan.teamLabel} · ${shinySummary}`,
    title: modeCtx.title,
    modeKey,
    poolCount: plan.enabledTotal,
    origins: [],
    ugMaxFloor: modeCtx.ugMaxFloorResolved,
    mechWarnings,
    banOptAlert: null,
    team: simTeam,
    sim: null,
  };

  const sim = await executeCustomSimCall({
    team: simTeam,
    modeCtx,
    cfgSnapshot,
    customState,
    gameData,
    workerPool,
    runs,
    captureReplay: true,
  });

  let banOptAlert = null;
  if (!skipBanCheck && modeKey !== "world_boss") {
    try {
      banOptAlert = await evaluateCustomBanOptimizationAlert({
        team: simTeam,
        sim,
        modeCtx,
        cfgSnapshot,
        customState,
        gameData,
        workerPool,
        runs,
        baselineTeam,
      });
    } catch {
      // 对照计算被取消或异常时不影响主战报展示
    }
  }

  return { ...baseBundle, banOptAlert, sim };
}

/**
 * 基于已导入的 PC BOX 自动为当前 11 种模式挑选最优出战阵容并生成战报。
 * 当 `customState.autoTeamLv100` 为真时，以临时满级 100 级副本推演，不篡改原 BOX 等级。
 */
export async function autoBuildTeamFromBox({
  customState,
  modeCtx,
  cfgSnapshot,
  gameData,
  workerPool,
  onProgress,
}) {
  const box = Array.isArray(customState?.importedBox) ? customState.importedBox : [];
  if (!box.length) {
    throw new Error("请先从油猴脚本导入个人 BOX，再使用基于 BOX 自动配队");
  }
  const lv100 = Boolean(customState.autoTeamLv100);
  const modeKey = modeCtx.mode;
  const isTowerClimb = modeKey === "tower" && modeCtx.towerSubMode === "climb";
  const specOpts = {};
  const allowUnequipMega = !isTowerClimb && Boolean(customState.autoTeamAllowUnequipMega);
  const searchMode = customState.autoTeamSearchMode === "deep" ? "deep" : "standard";
  const deep = searchMode === "deep";
  const isSpeedFarm = Boolean(modeCtx?.speedFarm && modeCtx?.supportsSpeedFarm !== false);
  const shinyBonus = Number(customState.allyShinyBonus ?? 0.2);
  const runs = clampInt(customState.simRuns ?? 200, 20, 1000, 200);
  const maxDex = gameData.maxImplementedDex || 721;

  const candidatePool = [];
  const candMeta = [];
  let distinctPhysicalCount = 0;
  // sourceUid 相同的候选视为同一只，一支队伍最多带一只（好友助战每队只能借一只）
  const sharedSources = new Set();
  for (let idx = 0; idx < box.length; idx++) {
    const m = box[idx];
    if (!hasMegaStoneForMon(m, customState, gameData)) continue;
    if (!m.sourceUid || !sharedSources.has(m.sourceUid)) distinctPhysicalCount++;
    if (m.sourceUid) sharedSources.add(m.sourceUid);
    const effLv = lv100 ? 100 : clampInt(m.level, 1, 100, 100);
    const physUid = m.uid || `box_${idx}`;
    const origSpec = toEngineMonSpec(
      {
        ...m,
        level: effLv,
        ban: [],
        boxUid: physUid,
        unequipFromMegaId: 0,
      },
      customState,
      gameData,
      specOpts
    );
    candidatePool.push({
      ...origSpec,
      uid: physUid,
      source_uid: m.sourceUid || physUid,
      cand_idx: candidatePool.length,
    });
    candMeta.push({ boxMon: m, unequipFromMegaId: 0 });

    if (allowUnequipMega) {
      const baseId = getUnequippedBaseId(m, gameData);
      if (baseId) {
        const unequipSpec = toEngineMonSpec(
          {
            ...m,
            id: baseId,
            level: effLv,
            ban: [],
            boxUid: physUid,
            unequipFromMegaId: Number(m.id),
          },
          customState,
          gameData
        );
        candidatePool.push({
          ...unequipSpec,
          uid: `${physUid}:unequip`,
          source_uid: physUid,
          unequip_mega: true,
          cand_idx: candidatePool.length,
        });
        candMeta.push({ boxMon: m, unequipFromMegaId: Number(m.id) });
      }
    }
  }
  if (!candidatePool.length) {
    throw new Error("当前 BOX 中没有满足超级石与出战条件的可用宝可梦");
  }

  onProgress?.(
    `正在从 BOX（${box.length} 只 · ${deep ? "深度搜索" : "标准搜索"}${isSpeedFarm ? " · 速杀" : ""}${lv100 ? " · 满级 100 推演" : ""}${allowUnequipMega ? " · 含卸石普通形态" : ""}）为「${modeCtx.title}」搜索最优阵容...`
  );

  let rawTeam = [];
  let sim = null;
  let resolvedFinalRuns = runs;

  if (modeKey === "world_boss") {
    const wb = optimizeWorldBoss18(candidatePool, gameData, -1, 0.1);
    rawTeam = wb.team || [];
    sim = wb.sim || null;
  } else if (modeKey === "bloc") {
    resolvedFinalRuns = deep ? Math.max(runs, 100) : Math.min(runs, 60);
    const res = await workerPool.call({
      mode: "recommend_bloc",
      boss_id: modeCtx.blocBossId,
      taste: modeCtx.blocTaste,
      candidate_pool: candidatePool,
      max_legends: -1,
      base_only: false,
      allow_shiny_pair: true,
      ally_shiny_bonus: shinyBonus,
      search_depth: searchMode,
      final_runs: resolvedFinalRuns,
      seed: 42,
    });
    rawTeam = res.team || [];
    sim = res.sim || null;
  } else if (modeKey === "raid" && modeCtx.teamSize === 2) {
    resolvedFinalRuns = deep ? Math.max(runs, 240) : Math.min(runs, 180);
    const res = await workerPool.call({
      mode: "recommend_raid",
      battle: { ...modeCtx.battles[0], ally_shiny_bonus: 0.1 },
      candidate_pool: candidatePool,
      bot_dex_max: cfgSnapshot?.raidBotDexMax || maxDex,
      max_legends: -1,
      base_only: false,
      allow_shiny_pair: true,
      speed_farm: isSpeedFarm,
      search_depth: searchMode,
      top_k: 1,
      final_runs: resolvedFinalRuns,
      seed: 42,
    });
    const top = res.recommendations?.[0];
    rawTeam = top?.team || [];
    sim = top?.sim || null;
  } else if (modeKey === "candy") {
    resolvedFinalRuns = deep ? Math.max(runs, 120) : Math.min(runs, 80);
    const res = await workerPool.call({
      mode: "recommend_candy",
      candidate_pool: candidatePool,
      type: cfgSnapshot?.candyType || "dragon",
      max_floor: Number(cfgSnapshot?.candyMaxFloor) || 120,
      max_dex: Number(cfgSnapshot?.candyMaxDex) || maxDex,
      ally_shiny_bonus: shinyBonus,
      max_legends: -1,
      max_megas: 1,
      respect_team_apart: true,
      allow_shiny_pair: true,
      base_only: false,
      optimize_bans: true,
      search_depth: searchMode,
      final_runs: resolvedFinalRuns,
      seed: 42,
    });
    rawTeam = res.team || [];
    sim = res.sim || null;
  } else if (modeKey === "underground") {
    const ugExcludedUids = Array.isArray(customState?.ugExcludedUids)
      ? [...new Set(customState.ugExcludedUids.map((u) => String(u || "").trim()).filter(Boolean))]
      : [];
    const ugExcludedSet = new Set(ugExcludedUids);
    const ugEligiblePhys = new Set(
      candidatePool.filter((c) => !ugExcludedSet.has(c.source_uid)).map((c) => c.source_uid)
    );
    if (!ugEligiblePhys.size) {
      throw new Error("当前 BOX 中未标记已用的可用宝可梦为空，请先取消部分地下探险已用标记或一键清空");
    }
    resolvedFinalRuns = deep ? Math.max(runs, 160) : Math.min(runs, 100);
    const res = await workerPool.call({
      mode: "recommend_underground",
      candidate_pool: candidatePool,
      excluded_uids: ugExcludedUids,
      theme_types: modeCtx.ugThemeObj?.types || ["normal", "bug", "flying"],
      start_floor: Number(cfgSnapshot?.ugStartFloor) || 1,
      max_floor: modeCtx.ugMaxFloorResolved || 1000,
      max_dex: Number(cfgSnapshot?.ugMaxDex) || maxDex,
      is_night: Boolean(cfgSnapshot?.ugNight),
      arceus_unlocked: Boolean(cfgSnapshot?.ugArceusOut),
      ally_shiny_bonus: shinyBonus,
      max_legends: -1,
      max_megas: 1,
      respect_team_apart: true,
      allow_shiny_pair: true,
      base_only: false,
      optimize_bans: true,
      search_depth: searchMode,
      final_runs: resolvedFinalRuns,
      seed: 42,
    });
    rawTeam = res.team || [];
    sim = res.sim || null;
  } else if (isTowerClimb) {
    // 统一与手动「开始模拟」完全一致的 runs/seed/fullBox 口径，避免两者期望层数不一致
    resolvedFinalRuns = resolveEffectiveCustomRuns(customState, modeKey, modeCtx);
    const res = await workerPool.call({
      mode: "recommend_tower",
      candidate_pool: candidatePool,
      max_floor: Number(cfgSnapshot?.towerMaxFloor) || 200,
      max_dex: Number(cfgSnapshot?.towerMaxDex) || maxDex,
      ally_shiny_bonus: shinyBonus,
      optimize_bans: true,
      search_depth: searchMode,
      final_runs: resolvedFinalRuns,
      seed: 42,
    });
    rawTeam = res.team || [];
    sim = res.sim || null;
  } else {
    const isTowerSingle = modeKey === "tower";
    const strictNoShinyPair =
      modeKey === "league_elite" ||
      modeKey === "legend_elite" ||
      isTowerSingle ||
      (modeKey === "mega_raid" && modeCtx.megaSubMode !== "mega_chapter");
    const searchSpec = buildCustomBoxSearchParams(modeCtx.battles, searchMode);
    const effTeamSize = Math.min(modeCtx.teamSize || 6, distinctPhysicalCount);
    const reqBattles = modeCtx.battles.map((b) => ({ ...b, ally_shiny_bonus: shinyBonus }));
    resolvedFinalRuns = deep
      ? Math.max(runs, searchSpec.final_runs)
      : Math.min(runs, searchSpec.final_runs);
    const rec = await workerPool.call({
      mode: "recommend",
      battles: reqBattles,
      gauntlet: Boolean(modeCtx.gauntlet),
      default_level: lv100 ? 100 : modeCtx.levelCap || 100,
      candidate_pool: candidatePool,
      speed_farm: isSpeedFarm,
      constraints: {
        team_size: effTeamSize,
        max_legends: modeCtx.maxLegends ?? -1,
        max_megas: isTowerSingle ? -1 : 1,
        respect_team_apart: !isTowerSingle,
        allow_shiny_pair: !strictNoShinyPair,
        base_only: false,
      },
      search: {
        ...searchSpec,
        search_depth: searchMode,
        speed_farm: isSpeedFarm,
        final_runs: resolvedFinalRuns,
        top_k: 1,
        two_swap: searchSpec.two_swap,
        two_swap_rounds: searchSpec.two_swap_rounds,
        beam_width: searchSpec.beam_width,
        prescore_ban_aware: searchSpec.prescore_ban_aware,
        optimize_bans: true,
        optimize_bans_all: true,
        seed: 42,
      },
      capture_replay: true,
    });
    const top = rec.recommendations?.[0];
    rawTeam = top?.team || [];
    sim = top?.sim || null;
  }

  if (!rawTeam.length) {
    throw new Error("当前 BOX 在该模式限制下未能组成合法阵容");
  }

  const boxByUid = new Map(box.map((m) => [m.uid, m]));
  if (isTowerClimb) {
    const towerBans = {};
    for (const tm of rawTeam) {
      const meta =
        Number.isInteger(tm.cand_idx) && tm.cand_idx >= 0 && tm.cand_idx < candMeta.length
          ? candMeta[tm.cand_idx]
          : null;
      const uid =
        meta?.boxMon?.uid ||
        tm.source_uid ||
        (typeof tm.uid === "string" ? tm.uid : "");
      if (uid && Array.isArray(tm.ban) && tm.ban.length > 0) {
        towerBans[uid] = [...new Set(tm.ban.map(String).filter(Boolean))];
      }
    }
    const nextStateForTower = { ...customState, autoTeamLv100: lv100, towerBans };
    const { fullBox } = buildTowerClimbRoster(nextStateForTower, gameData, { lv100 });
    const fullEngineTeam = fullBox.map((m) =>
      toEngineMonSpec(m, nextStateForTower, gameData)
    );
    let banOptAlert = null;
    try {
      banOptAlert = await evaluateCustomBanOptimizationAlert({
        team: fullEngineTeam,
        sim,
        modeCtx,
        cfgSnapshot,
        customState: nextStateForTower,
        gameData,
        workerPool,
        runs: resolvedFinalRuns,
      });
    } catch {
      // 忽略对照异常，保持主配队结果输出
    }
    const mechWarnings = buildCustomMechWarnings(fullEngineTeam, modeCtx, gameData);
    const depthTag = ` · ${deep ? "深度搜索" : "标准搜索"}`;
    const subSuffix = lv100 ? " · 按 100 级满级推演" : "";
    const shinySummary = formatShinyBonusSummary(customState);
    const rosterCount = sim?.roster_count || fullBox.length;
    const bundle = {
      tier: "custom",
      label: "对战塔全盒自动配队结果",
      subLabel: `全盒自动接力（去重后共 ${rosterCount} 只入塔）${depthTag}${subSuffix} · ${shinySummary}`,
      title: modeCtx.title,
      modeKey,
      poolCount: rosterCount,
      origins: [],
      ugMaxFloor: modeCtx.ugMaxFloorResolved,
      mechWarnings,
      banOptAlert,
      team: fullEngineTeam,
      sim,
    };
    return {
      roster: fullBox,
      towerBans,
      isTowerFullBox: true,
      bundle,
      lv100,
      searchMode,
    };
  }

  const usedBoxUids = new Set();
  const enrichedTeam = [];
  const nextRoster = rawTeam.map((tm) => {
    const meta =
      Number.isInteger(tm.cand_idx) && tm.cand_idx >= 0 && tm.cand_idx < candMeta.length
        ? candMeta[tm.cand_idx]
        : null;
    let src = meta?.boxMon || null;
    let unequipFromMegaId = Number(meta?.unequipFromMegaId || 0);
    if (!src) {
      const physUid =
        tm.source_uid || (typeof tm.uid === "string" ? tm.uid.replace(/:unequip$/, "") : "");
      if (physUid && boxByUid.has(physUid)) {
        src = boxByUid.get(physUid);
      } else {
        src =
          box.find(
            (b) =>
              !usedBoxUids.has(b.uid) &&
              Number(b.id) === Number(tm.id) &&
              Boolean(b.shiny) === Boolean(tm.shiny)
          ) ||
          box.find((b) => !usedBoxUids.has(b.uid) && Number(b.id) === Number(tm.id)) ||
          null;
      }
      if (!unequipFromMegaId && tm.unequip_mega && src && getUnequippedBaseId(src, gameData) === Number(tm.id)) {
        unequipFromMegaId = Number(src.id);
      }
    }
    if (src) usedBoxUids.add(src.uid);
    const entry = createCustomMonEntry(tm.id, {
      boxUid: src?.uid || "",
      unequipFromMegaId,
      level: lv100 ? 100 : src?.level ?? tm.level ?? 100,
      rank: src?.rank ?? tm.rank ?? 0,
      shiny: Boolean(src ? src.shiny : tm.shiny),
      taste: src?.taste ?? tm.taste ?? null,
      ban: Array.isArray(tm.ban) ? [...tm.ban] : [],
      enabled: true,
    });
    enrichedTeam.push({
      ...tm,
      unequip_mega: Boolean(tm.unequip_mega || unequipFromMegaId > 0),
      unequipFromMegaId,
    });
    return entry;
  });

  let banOptAlert = null;
  if (modeKey !== "world_boss") {
    try {
      banOptAlert = await evaluateCustomBanOptimizationAlert({
        team: enrichedTeam,
        sim,
        modeCtx,
        cfgSnapshot,
        customState,
        gameData,
        workerPool,
        runs: resolvedFinalRuns,
      });
    } catch {
      // 忽略对照异常，保持主配队结果输出
    }
  }

  const mechWarnings = buildCustomMechWarnings(enrichedTeam, modeCtx, gameData);
  const depthTag = ` · ${deep ? "深度搜索" : "标准搜索"}`;
  const stratTag = isSpeedFarm ? " · 速杀" : "";
  const subSuffix = lv100 ? " · 按 100 级满级推演" : "";
  const shinySummary = formatShinyBonusSummary(customState);
  const bundle = {
    tier: "custom",
    label: "BOX 自动配队结果",
    subLabel:
      modeKey === "world_boss"
        ? `BOX 自动配队（${nextRoster.length} 只）${depthTag}${subSuffix} · 固定异色加成 +10%`
        : `BOX 自动配队（${nextRoster.length} 只）${depthTag}${stratTag}${subSuffix} · ${shinySummary}`,
    title: modeCtx.title,
    modeKey,
    poolCount: box.length,
    origins: [],
    ugMaxFloor: modeCtx.ugMaxFloorResolved,
    mechWarnings,
    banOptAlert,
    team: enrichedTeam,
    sim,
  };

  return {
    roster: nextRoster,
    bundle,
    lv100,
    searchMode,
    strategy: isSpeedFarm ? "speed" : "stable",
  };
}

function scoreSimResult(sim, speedFarm = false, teamSize = 6, multiNonGauntlet = false) {
  if (!sim) return -1e9;
  if (sim.avg_floor !== undefined) {
    return (
      Number(sim.avg_floor || 0) * 100 +
      Number(sim.milestones?.F1000 ?? sim.milestones?.F200 ?? sim.milestones?.F50 ?? 0)
    );
  }
  if (sim.avg_progress_steps !== undefined) {
    return Number(sim.avg_progress_steps || 0) * 1e6 + Number(sim.avg_total_damage ?? sim.avg_damage ?? 0);
  }
  if (speedFarm) {
    return computeObjectiveForAlert(sim, teamSize, multiNonGauntlet, true);
  }
  const wr = Number(sim.win_rate || 0);
  const surv = Number(sim.avg_survivors || 0);
  const rds = Number(sim.avg_rounds || 100);
  return wr * 10000 + surv * 10 - rds * 0.1;
}

export async function autoOptimizeCustomBans({
  customState,
  modeCtx,
  cfgSnapshot,
  gameData,
  workerPool,
  onProgress,
}) {
  if (modeCtx.mode === "world_boss") {
    return { roster: customState.roster, changedCount: 0, changedDetails: [], note: "世界首领破盾阶段不使用变化技能。" };
  }

  const plan = resolveCustomModeTeamPlan(customState, modeCtx, gameData);
  if (plan.isClimbFullBox) {
    if (!plan.selectedMons.length) {
      return { roster: customState.roster, towerBans: customState.towerBans || {}, isTowerFullBox: true, changedCount: 0, changedDetails: [] };
    }
    const maxDex = gameData.maxImplementedDex || 721;
    const searchMode = customState.autoTeamSearchMode === "deep" ? "deep" : "standard";
    const towerRuns = resolveEffectiveCustomRuns(customState, "tower", modeCtx);
    const shinyBonus = Number(customState.allyShinyBonus ?? 0.2);
    onProgress?.(`正在优化对战塔全盒前排变化技禁用（共 ${plan.selectedMons.length} 只入塔）...`);
    const beforeTeam = plan.selectedMons.map((m) =>
      toEngineMonSpec(m, customState, gameData)
    );
    const pool = plan.selectedMons.map((m, idx) => ({
      ...toEngineMonSpec(m, customState, gameData),
      uid: m.boxUid || m.uid || `tw_${idx}`,
      source_uid: m.boxUid || m.source_uid || m.uid || `tw_${idx}`,
      cand_idx: idx,
    }));
    const res = await workerPool.call({
      mode: "recommend_tower",
      candidate_pool: pool,
      max_floor: Number(cfgSnapshot?.towerMaxFloor) || 200,
      max_dex: Number(cfgSnapshot?.towerMaxDex) || maxDex,
      ally_shiny_bonus: shinyBonus,
      optimize_bans: true,
      search_depth: searchMode,
      final_runs: towerRuns,
      seed: 42,
    });
    const nextTowerBans = { ...(customState.towerBans || {}) };
    const topIds = new Set();
    for (const tm of res.team || []) {
      const uid =
        tm.source_uid ||
        (Number.isInteger(tm.cand_idx) ? plan.selectedMons[tm.cand_idx]?.boxUid : "") ||
        tm.uid ||
        "";
      if (!uid) continue;
      topIds.add(uid);
      const nextBan = Array.isArray(tm.ban) ? [...new Set(tm.ban.map(String).filter(Boolean))] : [];
      if (nextBan.length > 0) nextTowerBans[uid] = nextBan;
      else delete nextTowerBans[uid];
    }
    const afterTeam = plan.selectedMons.map((m) => ({
      ...m,
      ban: topIds.has(m.boxUid) ? nextTowerBans[m.boxUid] || [] : [...(m.ban || [])],
    }));
    const changedDetails = diffTeamStatusBanChanges(beforeTeam, afterTeam, gameData);
    return {
      roster: customState.roster,
      towerBans: nextTowerBans,
      isTowerFullBox: true,
      changedCount: changedDetails.reduce((s, d) => s + (d.moveKeys?.length || 1), 0),
      changedDetails,
    };
  }

  const workRoster = customState.roster.map((m) => ({ ...m, ban: [...(m.ban || [])] }));
  const activeIndices = [];
  for (let i = 0; i < workRoster.length; i++) {
    if (workRoster[i].enabled !== false) {
      activeIndices.push(i);
      if (!plan.isClimbBox && activeIndices.length >= plan.targetCount) break;
    }
  }
  if (!activeIndices.length) return { roster: workRoster, changedCount: 0, changedDetails: [] };

  const beforeActiveTeam = activeIndices.map((i) => ({ ...workRoster[i], ban: [...(workRoster[i].ban || [])] }));
  const evalFast = (rList) =>
    runCustomSimulation({
      customState: { ...customState, roster: rList, simRuns: 48 },
      modeCtx,
      cfgSnapshot,
      gameData,
      workerPool,
      runs: 48,
      skipBanCheck: true,
    });

  const isSpeedFarm = Boolean(modeCtx.speedFarm);
  const scoreTeamSize = modeCtx.mode === "raid" ? 6 : Math.max(1, activeIndices.length);
  const scoreMultiNonGauntlet = !modeCtx.gauntlet && (modeCtx.battles?.length || 0) > 1;
  let bestBundle = await evalFast(workRoster);
  let bestScore = scoreSimResult(bestBundle.sim, isSpeedFarm, scoreTeamSize, scoreMultiNonGauntlet);
  let changedCount = 0;

  for (let ai = 0; ai < activeIndices.length; ai++) {
    const rIdx = activeIndices[ai];
    const mon = workRoster[rIdx];
    const sp = gameData.pokemonById.get(Number(mon.id));
    if (!sp) continue;
    const effLv = modeCtx.isStoryChapter ? Math.min(mon.level, modeCtx.levelCap || 100) : mon.level;
    const cands = getLearnableStatusMoves(sp, effLv, gameData);
    if (!cands.length) continue;

    onProgress?.(`正在优化变化技禁用（${ai + 1}/${activeIndices.length}：${sp.name_zh}）...`);
    for (let ci = cands.length - 1; ci >= 0; ci--) {
      const mKey = cands[ci].key;
      const curBan = new Set(mon.ban || []);
      const trialBan = curBan.has(mKey)
        ? [...curBan].filter((k) => k !== mKey)
        : [...curBan, mKey];
      if (!hasEffectiveDamagingMove(sp, effLv, trialBan, gameData)) continue;

      const trialRoster = workRoster.map((x, idx) => (idx === rIdx ? { ...x, ban: trialBan } : x));
      const resBundle = await evalFast(trialRoster);
      const sc = scoreSimResult(resBundle.sim, isSpeedFarm, scoreTeamSize, scoreMultiNonGauntlet);
      if (sc > bestScore + (isSpeedFarm ? 0.05 : 1e-4)) {
        workRoster[rIdx].ban = trialBan;
        bestScore = sc;
        bestBundle = resBundle;
        changedCount++;
      }
    }
  }

  const afterActiveTeam = activeIndices.map((i) => workRoster[i]);
  const changedDetails = diffTeamStatusBanChanges(beforeActiveTeam, afterActiveTeam, gameData);
  return { roster: workRoster, changedCount, changedDetails };
}
