/**
 * 自定义模拟数据模型、油猴 Markdown BOX 解析、地区异色图鉴加成与本地持久化模块。
 */

import { clampInt } from "./utils.js";

export const TASTE_STAT_KEYS = ["atk", "def", "spa", "spd", "spe"];
export const SHINY_DEX_REGIONS = [
  { key: "kanto", label: "关都", min: 1, max: 151 },
  { key: "johto", label: "城都", min: 152, max: 251 },
  { key: "hoenn", label: "丰缘", min: 252, max: 386 },
  { key: "sinnoh", label: "神奥", min: 387, max: 493 },
  { key: "unova", label: "合众", min: 494, max: 649 },
  { key: "kalos", label: "卡洛斯", min: 650, max: 721 },
];

const SHINY_REGION_ALIASES = {
  kanto: "kanto",
  关都: "kanto",
  johto: "johto",
  城都: "johto",
  hoenn: "hoenn",
  丰缘: "hoenn",
  sinnoh: "sinnoh",
  神奥: "sinnoh",
  unova: "unova",
  合众: "unova",
  kalos: "kalos",
  卡洛斯: "kalos",
};

function clampShinyBonus(val, fallback = 0.2) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(0.2, Math.max(0, Math.round(n * 50) / 50));
}

export function normalizeShinyBonusByRegion(rawMap, fallbackBonus = 0.2) {
  const fb = clampShinyBonus(fallbackBonus, 0.2);
  const out = {};
  for (const reg of SHINY_DEX_REGIONS) {
    const rawVal = rawMap && typeof rawMap === "object" ? rawMap[reg.key] : undefined;
    out[reg.key] = rawVal !== undefined && rawVal !== null ? clampShinyBonus(rawVal, fb) : fb;
  }
  return out;
}

export function getSpeciesShinyDexRegion(monOrId, gameData) {
  const rawId = typeof monOrId === "object" && monOrId !== null ? Number(monOrId.id) : Number(monOrId);
  const sp = gameData?.pokemonById?.get(rawId);
  const effId = sp?.is_mega && sp?.base_id ? Number(sp.base_id) : rawId;
  const effSp = gameData?.pokemonById?.get(effId) || sp;
  if (effSp?.region && SHINY_REGION_ALIASES[effSp.region]) return SHINY_REGION_ALIASES[effSp.region];
  const dexNum = Number(effSp?.num || effSp?.base_id || effSp?.id || effId);
  const found = SHINY_DEX_REGIONS.find((r) => dexNum >= r.min && dexNum <= r.max);
  return found ? found.key : "kanto";
}

export function resolveMonShinyBonus(mon, customState, gameData) {
  const fallback = clampShinyBonus(customState?.allyShinyBonus ?? 0.2, 0.2);
  const byReg = customState?.allyShinyBonusByRegion;
  if (!byReg || typeof byReg !== "object") return fallback;
  const regKey = getSpeciesShinyDexRegion(mon, gameData);
  return regKey in byReg ? clampShinyBonus(byReg[regKey], fallback) : fallback;
}

let uidSeq = 1;
function nextCustomUid(prefix = "cm") {
  return `${prefix}_${uidSeq++}_${Math.random().toString(36).slice(2, 6)}`;
}

export function normalizeCustomTaste(rawTaste) {
  if (!rawTaste || typeof rawTaste !== "object") return null;
  const h = TASTE_STAT_KEYS.includes(rawTaste.h) ? rawTaste.h : "";
  if (!h) return null;
  const up = {};
  if (Array.isArray(rawTaste.up)) {
    for (const k of rawTaste.up) {
      if (TASTE_STAT_KEYS.includes(k) && k !== h) up[k] = 25;
    }
  } else if (rawTaste.up && typeof rawTaste.up === "object") {
    for (const [k, rawVal] of Object.entries(rawTaste.up)) {
      const val = Number(rawVal);
      if (TASTE_STAT_KEYS.includes(k) && k !== h && Number.isFinite(val) && val > 0) {
        up[k] = Math.min(25, Math.max(0.1, Number(val.toFixed(1))));
      }
    }
  }
  if (!Object.keys(up).length) return null;
  return { h, up, n: Math.max(0, Math.trunc(Number(rawTaste.n) || 0)) };
}

export function createCustomMonEntry(id, overrides = {}) {
  const rawUnequip = Math.trunc(Number(overrides.unequipFromMegaId) || 0);
  return {
    uid: typeof overrides.uid === "string" && overrides.uid ? overrides.uid : nextCustomUid(),
    boxUid: typeof overrides.boxUid === "string" ? overrides.boxUid : "",
    unequipFromMegaId: rawUnequip > 0 ? rawUnequip : 0,
    id: Math.trunc(Number(id)) || 6,
    level: clampInt(overrides.level ?? 100, 1, 100, 100),
    rank: clampInt(overrides.rank ?? 0, 0, 5, 0),
    shiny: Boolean(overrides.shiny),
    taste: normalizeCustomTaste(overrides.taste),
    ban: Array.isArray(overrides.ban) ? [...new Set(overrides.ban.map(String).filter(Boolean))] : [],
    enabled: overrides.enabled !== false,
  };
}

const statusMoveCache = new WeakMap();
export function getLearnableStatusMoves(sp, level, gameData) {
  if (!sp || !gameData?.moves) return [];
  const lvCap = clampInt(level, 1, 100, 100);
  let gdMap = statusMoveCache.get(gameData);
  if (!gdMap) {
    gdMap = new Map();
    statusMoveCache.set(gameData, gdMap);
  }
  const cacheKey = `${sp.id}:${lvCap}`;
  const cached = gdMap.get(cacheKey);
  if (cached) return cached;

  const rawLearn = sp.learnAll || sp.learn_all || [];
  const statusMovesObj = gameData.status?.moves || {};
  const seen = new Set();
  const list = [];
  for (const row of rawLearn) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const reqLv = Math.trunc(Number(row[0]) || 1);
    const key = String(row[1] || "");
    if (!key || reqLv > lvCap || seen.has(key)) continue;
    const mv = gameData.moves[key];
    if (!mv) continue;
    const isStatus = (mv.power ?? 0) <= 0 && (mv.status_effect != null || statusMovesObj[key] != null);
    if (isStatus) {
      seen.add(key);
      list.push({
        key,
        name_zh: mv.name_zh || key,
        level: reqLv,
        status: mv.status_effect?.status || statusMovesObj[key]?.[0] || "",
      });
    }
  }
  gdMap.set(cacheKey, list);
  return list;
}

export function pruneInvalidBansForLevel(mon, gameData) {
  if (!mon || !Array.isArray(mon.ban) || !mon.ban.length || !gameData?.pokemonById) return;
  const sp = gameData.pokemonById.get(Number(mon.id));
  if (!sp) return;
  const validKeys = new Set(getLearnableStatusMoves(sp, mon.level, gameData).map((m) => m.key));
  mon.ban = mon.ban.filter((k) => validKeys.has(k));
}

/**
 * 与 C++ `calc_six_stat_total`（含 battle_sim.hpp `calc_stats` 与 `taste_mult`）保持 1:1 一致的 6 项面板总和计算，
 * 用于对战塔入塔顺位排序与同单品去重（v0.6.24 起按个体所属地区异色图鉴加成计算）。
 */
export function calcTowerMonSixStatSum(mon, gameData, allyShinyBonus = 0.1) {
  const sp = gameData?.pokemonById?.get(Number(mon?.id));
  if (!sp || !sp.stats) return 0;
  const flv = clampInt(mon?.level ?? 100, 1, 100, 100);
  const rankMax = Number(gameData?.config?.RANK_MAX ?? 5);
  const rankStat = Number(gameData?.config?.RANK_STAT ?? 1.15);
  const rank = Math.min(rankMax, Math.max(0, Math.trunc(Number(mon?.rank) || 0)));
  const rankMult = Math.pow(rankStat, rank);
  const shinyLocked = Boolean(gameData?.shinyLockedSet?.has(Number(sp.id)));
  const effShiny = Boolean(mon?.shiny) && !shinyLocked;
  const shinyBonus =
    Number.isFinite(Number(allyShinyBonus)) && Number(allyShinyBonus) >= 0
      ? Number(allyShinyBonus)
      : 0.1;
  const mult = (effShiny ? 1 + shinyBonus : 1) * rankMult;

  const tCfg = gameData?.config?.TASTE || {};
  const tasteMax = Number(tCfg.MAX ?? 25.0);
  const tasteCap = Number(tCfg.CAP ?? 0.2);
  const tasteLin = Number(tCfg.LIN ?? 0.4);
  const tasteDis0 = Number(tCfg.DIS0 ?? 0.2);
  const taste = mon?.taste && typeof mon.taste === "object" ? mon.taste : null;
  const tasteActive = Boolean(taste && taste.h && taste.up && Object.keys(taste.up).length);

  const calcOther = (base, key) => {
    let tm = 1.0;
    if (tasteActive) {
      const rawUp = Number(taste.up?.[key] || 0);
      const m = Math.min(Math.max(rawUp, 0), tasteMax) / tasteMax;
      const eff = tasteCap * ((1 - tasteLin) * (1 - (1 - m) * (1 - m)) + tasteLin * m);
      tm = 1 + eff - (taste.h === key ? tasteDis0 : 0);
    }
    return Math.max(1, Math.floor((Math.floor((2 * base * flv) / 100) + 5) * mult * tm));
  };

  const hp = Math.max(1, Math.floor((Math.floor((2 * sp.stats.hp * flv) / 100) + flv + 10) * mult));
  return (
    hp +
    calcOther(sp.stats.atk, "atk") +
    calcOther(sp.stats.def, "def") +
    calcOther(sp.stats.spa, "spa") +
    calcOther(sp.stats.spd, "spd") +
    calcOther(sp.stats.spe, "spe")
  );
}

/**
 * 按官方 `Tower.newRun` / C++ `handle_simulate_tower` 完全一致规则构建对战塔全盒顺位名单：
 * 对满足条件的精灵计算 6 项面板总和（按个体基础物种所属地区异色图鉴加成计算），按面板总和降序稳定排序并按 `single_group || id` 去重，
 * 同时汇总全部 `#493` 阿尔宙斯石板形态到对应出战位的 `forms` 数组。
 */
export function buildTowerClimbRoster(customState, gameData) {
  const sourceList = customState.importedBox;
  const arceusFormsSet = new Set();
  const entries = [];
  for (let i = 0; i < sourceList.length; i++) {
    const src = sourceList[i];
    const sp = gameData?.pokemonById?.get(Number(src?.id));
    // 专属精灵（插画家皮卡丘这类）游戏不让进塔
    if (!sp || sp.unique) continue;
    const effLv = clampInt(src.level, 1, 100, 100);
    const uid = String(src.boxUid || src.uid || `tw_${i}`);
    const gkey = sp.single_group > 0 ? Number(sp.single_group) : Number(sp.id);
    if (gkey === 493) {
      arceusFormsSet.add(Number(sp.id));
      for (const fid of src.forms || []) arceusFormsSet.add(Number(fid));
    }
    const rawBans = src.ban || [];
    const mon = {
      ...createCustomMonEntry(sp.id, {
        uid: src.uid || uid,
        boxUid: uid,
        level: effLv,
        rank: src.rank,
        shiny: src.shiny,
        taste: src.taste,
        ban: rawBans,
        enabled: true,
      }),
      boxUid: uid,
      source_uid: uid,
    };
    if (rawBans.length) pruneInvalidBansForLevel(mon, gameData);
    const monShinyBonus = resolveMonShinyBonus(mon, customState, gameData);
    entries.push({
      mon,
      statSum: calcTowerMonSixStatSum(mon, gameData, monShinyBonus),
      gkey,
      origIdx: i,
    });
  }

  entries.sort((a, b) => b.statSum - a.statSum || a.origIdx - b.origIdx);

  const arceusForms = [...arceusFormsSet].filter((x) => Number.isFinite(x) && x > 0).sort((a, b) => a - b);
  const seenGrp = new Set();
  const seenSourceUid = new Set();
  const fullBox = [];
  for (const e of entries) {
    if (e.mon.source_uid && seenSourceUid.has(e.mon.source_uid)) continue;
    if (seenGrp.has(e.gkey)) continue;
    seenGrp.add(e.gkey);
    if (e.mon.source_uid) seenSourceUid.add(e.mon.source_uid);
    const outMon = { ...e.mon, statSum: e.statSum };
    if (e.gkey === 493 && arceusForms.length > 1) {
      outMon.forms = [...arceusForms];
    }
    fullBox.push(outMon);
  }

  return fullBox;
}

// 仓库里核心认得的宝可梦，加上各地区的异色图鉴加成
export function normalizeCustomState(raw, gameData) {
  const allyShinyBonus = clampShinyBonus(Number(raw.allyShinyBonus) || 0, 0);
  return {
    importedBox: raw.importedBox.map((mon) => createCustomMonEntry(mon.id, mon)).filter((mon) => gameData.pokemonById.has(mon.id)),
    allyShinyBonus,
    allyShinyBonusByRegion: normalizeShinyBonusByRegion(raw.allyShinyBonusByRegion, allyShinyBonus),
  };
}
