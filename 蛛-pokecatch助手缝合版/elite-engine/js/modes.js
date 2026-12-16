/**
 * 玩法配置默认值、参数白名单归一化与各模式战斗数据构建模块。
 */

import { currentBlocTaste, currentTowerWeekKey, parisDateKey } from "./time_env.js";
import {
  areMonsTeamApart,
  clampInt,
  COSMETIC_BASE_OF,
  fnv1a32,
  formatDexBadgeCode,
  makeParkMiller,
  parseFiniteInt,
  sortByDexOrder,
} from "./utils.js";

export const TOP_TABS = [
  { key: "progression", label: "地区开荒演进" },
  { key: "custom", label: "自定义阵容模拟" },
  { key: "recommend", label: "阵容推荐" },
];

export const CUSTOM_BOX_MODE_KEY = "box_manager";

export const CUSTOM_SUB_MODES = [
  { key: "story_single", label: "主线单战" },
  { key: "story_gauntlet", label: "主线连战" },
  { key: "league_elite", label: "精英联盟 I–V" },
  { key: "legend_capture", label: "传说/游走捕获" },
  { key: "legend_elite", label: "传说精英战 I–V" },
  { key: "raid", label: "异色/庆典团战" },
  { key: "mega_raid", label: "超级团体战" },
  { key: "candy", label: "糖果工厂" },
  { key: "tower", label: "对战塔" },
  { key: "underground", label: "地下通道" },
  { key: "realtime_boss", label: "宝可方块 & 世界首领" },
];

export const CUSTOM_NAV_TABS = [
  { key: CUSTOM_BOX_MODE_KEY, label: "BOX 管理" },
  ...CUSTOM_SUB_MODES,
];

export const RECOMMEND_SUB_MODES = CUSTOM_SUB_MODES.filter(
  (m) => m.key !== "story_single" && m.key !== "story_gauntlet"
);

export const MODE_TABS = [
  { key: "progression", label: "地区开荒演进" },
  ...CUSTOM_SUB_MODES,
];

export const ALL_TYPES = [
  "normal", "fire", "water", "grass", "electric", "ice",
  "fighting", "poison", "ground", "flying", "psychic", "bug",
  "rock", "ghost", "dragon", "dark", "steel", "fairy",
];

export const TYPE_LABELS_ZH = {
  normal: "一般", fire: "火", water: "水", grass: "草", electric: "电", ice: "冰",
  fighting: "格斗", poison: "毒", ground: "地面", flying: "飞行", psychic: "超能力", bug: "虫",
  rock: "岩石", ghost: "幽灵", dragon: "龙", dark: "恶", steel: "钢", fairy: "妖精",
};

export const REGION_LABELS_ZH = {
  kanto: "关都",
  johto: "城都",
  hoenn: "丰缘",
  sinnoh: "神奥",
  unova: "合众",
  kalos: "卡洛斯",
};

export const TASTE_LABELS_ZH = {
  atk: "辣味 (+物攻)",
  def: "酸味 (+物防)",
  spa: "涩味 (+特攻)",
  spd: "苦味 (+特防)",
  spe: "甜味 (+速度)",
  all: "周末多彩日 (5彩虹上限)",
};

const DEFAULT_BLOC_BOSS_IDS = [
  143, 217, 463, 631, 317, 89, 518, 321, 71, 450, 306, 604, 473, 297, 214, 279,
];

export function stripLegendZoneTag(desc) {
  return String(desc ?? "").replace(/\s*\[常规(?:神兽|传说)区\]/g, "");
}

export function getBlocBossIds(gameData) {
  const raw =
    gameData?.config?.BLOC_BOSS?.BOSSES ||
    gameData?.side_modes?.bloc_boss_ids ||
    DEFAULT_BLOC_BOSS_IDS;
  const ids = raw.map(Number).filter((n) => Number.isFinite(n) && n > 0);
  return sortByDexOrder(ids, (id) => id, gameData);
}

function pmShuffle(arr, rng) {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = out[i];
    out[i] = out[j];
    out[j] = tmp;
  }
  return out;
}

export function buildStageSearchParams(battlesOrCount) {
  const battles = Array.isArray(battlesOrCount) ? battlesOrCount : null;
  const bCount = Math.max(1, battles ? battles.length : Number(battlesOrCount) || 1);
  const totalEnemies = battles
    ? battles.reduce((sum, b) => sum + (Array.isArray(b?.enemies) ? b.enemies.length : 1), 0)
    : bCount;
  if (bCount >= 24 || totalEnemies >= 60) {
    return { shortlist_size: 22, eval_runs: 18, final_runs: 84, swap_rounds: 1 };
  }
  if (bCount >= 12 || totalEnemies >= 32) {
    return { shortlist_size: 28, eval_runs: 22, final_runs: 96, swap_rounds: 1 };
  }
  if (bCount >= 5 || totalEnemies >= 16) {
    return { shortlist_size: 34, eval_runs: 30, final_runs: 120, swap_rounds: 1 };
  }
  return { shortlist_size: 38, eval_runs: 48, final_runs: 150, swap_rounds: 2 };
}

export function buildCustomBoxSearchParams(battlesOrCount, searchMode = "standard") {
  const deep = searchMode === "deep";
  const battles = Array.isArray(battlesOrCount) ? battlesOrCount : null;
  const bCount = Math.max(1, battles ? battles.length : Number(battlesOrCount) || 1);
  const totalEnemies = battles
    ? battles.reduce((sum, b) => sum + (Array.isArray(b?.enemies) ? b.enemies.length : 1), 0)
    : bCount;
  if (bCount >= 24 || totalEnemies >= 60) {
    return deep
      ? {
          shortlist_size: 38,
          eval_runs: 32,
          final_runs: 120,
          swap_rounds: 2,
          two_swap: true,
          two_swap_rounds: 1,
          beam_width: 4,
          prescore_ban_aware: true,
        }
      : {
          shortlist_size: 28,
          eval_runs: 20,
          final_runs: 84,
          swap_rounds: 1,
          two_swap: true,
          two_swap_rounds: 1,
          beam_width: 2,
          prescore_ban_aware: true,
        };
  }
  if (bCount >= 12 || totalEnemies >= 32) {
    return deep
      ? {
          shortlist_size: 46,
          eval_runs: 42,
          final_runs: 140,
          swap_rounds: 2,
          two_swap: true,
          two_swap_rounds: 2,
          beam_width: 4,
          prescore_ban_aware: true,
        }
      : {
          shortlist_size: 36,
          eval_runs: 26,
          final_runs: 96,
          swap_rounds: 2,
          two_swap: true,
          two_swap_rounds: 1,
          beam_width: 3,
          prescore_ban_aware: true,
        };
  }
  if (bCount >= 5 || totalEnemies >= 16) {
    return deep
      ? {
          shortlist_size: 52,
          eval_runs: 56,
          final_runs: 180,
          swap_rounds: 3,
          two_swap: true,
          two_swap_rounds: 2,
          beam_width: 5,
          prescore_ban_aware: true,
        }
      : {
          shortlist_size: 40,
          eval_runs: 34,
          final_runs: 120,
          swap_rounds: 2,
          two_swap: true,
          two_swap_rounds: 1,
          beam_width: 3,
          prescore_ban_aware: true,
        };
  }
  return deep
    ? {
        shortlist_size: 58,
        eval_runs: 80,
        final_runs: 240,
        swap_rounds: 3,
        two_swap: true,
        two_swap_rounds: 2,
        beam_width: 5,
        prescore_ban_aware: true,
      }
    : {
        shortlist_size: 44,
        eval_runs: 44,
        final_runs: 150,
        swap_rounds: 2,
        two_swap: true,
        two_swap_rounds: 1,
        beam_width: 3,
        prescore_ban_aware: true,
      };
}

function findLegendFightByKey(fights, rawKey) {
  if (!Array.isArray(fights) || !fights.length) return null;
  const s = String(rawKey ?? "").trim();
  if (!s) return null;
  const exact = fights.find((f) => `${f.zone_id}:${f.foe_id}` === s);
  if (exact) return exact;
  const tail = s.includes(":") ? s.slice(s.lastIndexOf(":") + 1) : s;
  const foeId = parseFiniteInt(tail);
  if (foeId !== null && foeId > 0) {
    return fights.find((f) => Number(f.foe_id) === foeId) || null;
  }
  return null;
}

function findMegaChapterFightByKey(fights, rawKey) {
  if (!Array.isArray(fights) || !fights.length) return null;
  const s = String(rawKey ?? "").trim();
  if (!s) return null;
  const exact = fights.find((f) => `${f.key}:${f.mega_id}` === s || f.key === s);
  if (exact) return exact;
  const tail = s.includes(":") ? s.slice(s.lastIndexOf(":") + 1) : s;
  const megaId = parseFiniteInt(tail);
  if (megaId !== null && megaId > 0) {
    return fights.find((f) => Number(f.mega_id) === megaId) || null;
  }
  return null;
}

export function isLegendChromaCapable(gameData, lf) {
  if (!lf) return false;
  if (lf.has_chroma || Number(lf.chroma_stage) > 0) return true;
  const z = gameData?.legendZonesById?.get(Number(lf.zone_id));
  return Boolean(z?.has_chroma);
}

export function getDefaultModeConfig(gameData = null) {
  const ugFloors = Number(gameData?.config?.UNDERGROUND?.FLOORS) || 1000;
  const maxDex = Number(gameData?.maxImplementedDex) || 721;
  return {
    progRegion: "kanto",
    progStarterId: 1,
    progStyle: "f2p",
    progSearchDepth: "standard",
    progIncludePostLeague: true,
    chapterIdx: 48,
    gauntletKind: "pre_gym",
    storyRegion: "sinnoh",
    levelOverride: null,
    eliteLeagueRegion: "sinnoh",
    eliteLeagueTier: 1,
    legendKey: "150:150",
    legendEliteKey: "487:487",
    legendEliteTier: 1,
    raidSubMode: "shiny",
    raidType: "water",
    raidBossId: 0,
    raidNight: false,
    raidBotDexMax: maxDex,
    megaSubMode: "mega_zone",
    megaZoneKey: "71501:71501",
    megaZoneTier: 1,
    megaChapterKey: "slowbronite:70801",
    candyType: "dragon",
    candyMaxFloor: 120,
    candyMaxDex: maxDex,
    towerSubMode: "single",
    towerFloor: 80,
    towerTheme1: "dragon",
    towerTheme2: "ice",
    towerMaxFloor: 200,
    towerMaxDex: maxDex,
    underground: undefined,
    ugTheme: "galleries",
    ugStartFloor: 1,
    ugMaxFloor: ugFloors,
    ugMaxDex: maxDex,
    ugNight: false,
    ugArceusOut: true,
    rtSubMode: "bloc",
    blocBossId: 143,
    blocTaste: currentBlocTaste(),
  };
}

const raidBossesCache = new WeakMap();

export function getRaidBossesForType(gameData, typeKey, subMode = "shiny") {
  if (!gameData?.pokemon) return [];
  let gdMap = raidBossesCache.get(gameData);
  if (!gdMap) {
    gdMap = new Map();
    raidBossesCache.set(gameData, gdMap);
  }
  const cacheKey = `${subMode}:${typeKey}`;
  if (gdMap.has(cacheKey)) return gdMap.get(cacheKey);

  const raidCfg = gameData.config?.RAID || {};
  if (subMode === "fete15") {
    const startersObj = gameData.config?.FETE15?.STARTERS || {};
    const baseIds = [...new Set(Object.values(startersObj).flat().map(Number))];
    const allBaseStarters = baseIds
      .map((id) => gameData.pokemonById?.get(id))
      .filter(Boolean);
    const matching = allBaseStarters.filter((sp) => sp.types.includes(typeKey));
    const res = sortByDexOrder(matching.length > 0 ? matching : allBaseStarters, (sp) => sp, gameData);
    gdMap.set(cacheKey, res);
    return res;
  }

  const noBoss = new Set(raidCfg.NO_BOSS || []);
  const noSpecial = new Set(raidCfg.NO_SPECIAL || []);
  const rareOut = new Set((raidCfg.RARE_OUT || []).flatMap((x) => x.ids || []));

  const list = [];
  const maxDex = gameData.maxImplementedDex || 721;
  for (const sp of gameData.pokemon) {
    if (sp.id < 1 || sp.id > maxDex) continue;
    if (sp.legendary || sp.mythical || sp.unique) continue;
    if ((sp.captureRate ?? 255) <= 45) continue;
    if (noBoss.has(sp.id) || noSpecial.has(sp.id) || rareOut.has(sp.id)) continue;
    if (sp.types.includes(typeKey)) {
      list.push(sp);
    }
  }
  const sortedList = sortByDexOrder(list, (sp) => sp, gameData);
  gdMap.set(cacheKey, sortedList);
  return sortedList;
}

export function sanitizeModeConfig(rawCfg, gameData = null, reachIndex = null) {
  const def = getDefaultModeConfig(gameData);
  delete def.underground;
  if (!rawCfg || typeof rawCfg !== "object" || Array.isArray(rawCfg)) {
    return def;
  }

  const regList =
    reachIndex?.region_order ||
    Object.keys(reachIndex?.regions || REGION_LABELS_ZH);
  const validRegions = new Set(regList.length ? regList : Object.keys(REGION_LABELS_ZH));
  const validTypes = new Set(ALL_TYPES);
  const validTastes = new Set(Object.keys(TASTE_LABELS_ZH));
  const maxImplDex = Number(gameData?.maxImplementedDex) || 721;
  const chCount = Array.isArray(reachIndex?.chapters) ? reachIndex.chapters.length : 102;
  const ugCeil = Number(gameData?.config?.UNDERGROUND?.FLOORS) || 1000;

  const progRegion = validRegions.has(rawCfg.progRegion) ? rawCfg.progRegion : def.progRegion;
  const regStarters = (
    reachIndex?.regions?.[progRegion]?.starters?.length
      ? reachIndex.regions[progRegion].starters
      : gameData?.config?.FETE15?.STARTERS?.[progRegion] || []
  ).map(Number);
  const rawProgStarter = parseFiniteInt(rawCfg.progStarterId);
  let progStarterId = regStarters[0] ?? def.progStarterId;
  if (rawProgStarter === 0) {
    progStarterId = 0;
  } else if (rawProgStarter !== null && regStarters.length > 0) {
    const head = gameData?.familyHead ? gameData.familyHead(rawProgStarter) : rawProgStarter;
    if (regStarters.includes(head)) {
      progStarterId = head;
    }
  }

  const progStyle =
    rawCfg.progStyle === "f2p" || rawCfg.progStyle === "full" ? rawCfg.progStyle : def.progStyle;
  const progSearchDepth = rawCfg.progSearchDepth === "deep" ? "deep" : def.progSearchDepth;
  const progIncludePostLeague =
    rawCfg.progIncludePostLeague !== undefined
      ? Boolean(rawCfg.progIncludePostLeague)
      : def.progIncludePostLeague;

  const rawChIdx = parseFiniteInt(rawCfg.chapterIdx);
  const chapterIdx =
    rawChIdx !== null && rawChIdx >= 0 && rawChIdx < chCount ? rawChIdx : def.chapterIdx;

  const validGauntletKinds = new Set([
    "pre_gym",
    "joint",
    "road",
    "league_unhealed",
    "league_healed",
  ]);
  const gauntletKind = validGauntletKinds.has(rawCfg.gauntletKind)
    ? rawCfg.gauntletKind
    : def.gauntletKind;
  const storyRegion = validRegions.has(rawCfg.storyRegion) ? rawCfg.storyRegion : def.storyRegion;

  let levelOverride = null;
  if (rawCfg.levelOverride !== null && rawCfg.levelOverride !== undefined && rawCfg.levelOverride !== "") {
    const lv = parseFiniteInt(rawCfg.levelOverride);
    if (lv !== null && lv >= 1 && lv <= 100) {
      levelOverride = lv;
    }
  }

  const eliteLeagueRegion = validRegions.has(rawCfg.eliteLeagueRegion)
    ? rawCfg.eliteLeagueRegion
    : def.eliteLeagueRegion;
  const rawElt = parseFiniteInt(rawCfg.eliteLeagueTier);
  const eliteLeagueTier =
    rawElt !== null && rawElt >= 1 && rawElt <= 5 ? rawElt : def.eliteLeagueTier;

  const legendFights = Array.isArray(reachIndex?.legend_fights) ? reachIndex.legend_fights : [];
  const matchedLegend = findLegendFightByKey(legendFights, rawCfg.legendKey);
  const validLegendKeys = new Set(legendFights.map((f) => `${f.zone_id}:${f.foe_id}`));
  const legendKey =
    validLegendKeys.size === 0
      ? typeof rawCfg.legendKey === "string" && rawCfg.legendKey
        ? rawCfg.legendKey
        : def.legendKey
      : matchedLegend
        ? `${matchedLegend.zone_id}:${matchedLegend.foe_id}`
        : validLegendKeys.has(def.legendKey)
          ? def.legendKey
          : [...validLegendKeys][0];

  const eliteFights = legendFights.filter((f) => f.elite_template != null);
  const matchedElite = findLegendFightByKey(eliteFights, rawCfg.legendEliteKey);
  const validEliteKeys = new Set(eliteFights.map((f) => `${f.zone_id}:${f.foe_id}`));
  const legendEliteKey =
    validEliteKeys.size === 0
      ? typeof rawCfg.legendEliteKey === "string" && rawCfg.legendEliteKey
        ? rawCfg.legendEliteKey
        : def.legendEliteKey
      : matchedElite
        ? `${matchedElite.zone_id}:${matchedElite.foe_id}`
        : validEliteKeys.has(def.legendEliteKey)
          ? def.legendEliteKey
          : [...validEliteKeys][0];

  const resolvedEliteTarget =
    matchedElite || eliteFights.find((f) => `${f.zone_id}:${f.foe_id}` === legendEliteKey);
  const maxEliteTier = resolvedEliteTarget && isLegendChromaCapable(gameData, resolvedEliteTarget) ? 6 : 5;
  const rawLet = parseFiniteInt(rawCfg.legendEliteTier);
  const legendEliteTier =
    rawLet !== null ? Math.min(maxEliteTier, Math.max(1, rawLet)) : def.legendEliteTier;

  const validRaidSubs = new Set(["shiny", "fete15"]);
  const raidSubMode = validRaidSubs.has(rawCfg.raidSubMode) ? rawCfg.raidSubMode : def.raidSubMode;
  const legacyMegaSub =
    rawCfg.raidSubMode === "mega_zone" || rawCfg.raidSubMode === "mega_chapter"
      ? rawCfg.raidSubMode
      : null;
  const megaSubMode =
    rawCfg.megaSubMode === "mega_chapter" || rawCfg.megaSubMode === "mega_zone"
      ? rawCfg.megaSubMode
      : legacyMegaSub || def.megaSubMode;
  const raidType = validTypes.has(rawCfg.raidType) ? rawCfg.raidType : def.raidType;
  const rawRaidBoss = parseFiniteInt(rawCfg.raidBossId);
  let raidBossId = 0;
  if (rawRaidBoss !== null && rawRaidBoss > 0) {
    if (!gameData?.pokemon) {
      raidBossId = rawRaidBoss;
    } else {
      const validBosses = getRaidBossesForType(gameData, raidType, raidSubMode);
      if (validBosses.some((b) => b.id === rawRaidBoss)) {
        raidBossId = rawRaidBoss;
      }
    }
  }
  const raidNight = rawCfg.raidNight !== undefined ? Boolean(rawCfg.raidNight) : def.raidNight;
  const raidBotDexMax = clampInt(rawCfg.raidBotDexMax, 151, maxImplDex, def.raidBotDexMax);

  const megaZones = Array.isArray(reachIndex?.mega_zone_fights) ? reachIndex.mega_zone_fights : [];
  const matchedMegaZone = findLegendFightByKey(megaZones, rawCfg.megaZoneKey);
  const defMegaZone = findLegendFightByKey(megaZones, def.megaZoneKey);
  const megaZoneKey = !megaZones.length
    ? typeof rawCfg.megaZoneKey === "string" && rawCfg.megaZoneKey
      ? rawCfg.megaZoneKey
      : def.megaZoneKey
    : matchedMegaZone
      ? `${matchedMegaZone.zone_id}:${matchedMegaZone.foe_id}`
      : defMegaZone
        ? `${defMegaZone.zone_id}:${defMegaZone.foe_id}`
        : `${megaZones[0].zone_id}:${megaZones[0].foe_id}`;
  const resolvedMegaZone =
    matchedMegaZone || megaZones.find((f) => `${f.zone_id}:${f.foe_id}` === megaZoneKey) || megaZones[0];
  const maxMegaTier = resolvedMegaZone && isLegendChromaCapable(gameData, resolvedMegaZone) ? 6 : 5;
  const rawMzt = parseFiniteInt(rawCfg.megaZoneTier);
  const megaZoneTier =
    rawMzt !== null ? Math.min(maxMegaTier, Math.max(1, rawMzt)) : Math.min(maxMegaTier, def.megaZoneTier);

  const megaChapters = Array.isArray(reachIndex?.mega_chapter_fights) ? reachIndex.mega_chapter_fights : [];
  const matchedMegaChapter = findMegaChapterFightByKey(megaChapters, rawCfg.megaChapterKey);
  const defMegaChapter = findMegaChapterFightByKey(megaChapters, def.megaChapterKey);
  const megaChapterKey = !megaChapters.length
    ? typeof rawCfg.megaChapterKey === "string" && rawCfg.megaChapterKey
      ? rawCfg.megaChapterKey
      : def.megaChapterKey
    : matchedMegaChapter
      ? `${matchedMegaChapter.key}:${matchedMegaChapter.mega_id}`
      : defMegaChapter
        ? `${defMegaChapter.key}:${defMegaChapter.mega_id}`
        : `${megaChapters[0].key}:${megaChapters[0].mega_id}`;

  const candyType = validTypes.has(rawCfg.candyType) ? rawCfg.candyType : def.candyType;
  const candyMaxFloor = clampInt(rawCfg.candyMaxFloor, 20, 200, def.candyMaxFloor);
  const candyMaxDex = clampInt(rawCfg.candyMaxDex, 151, maxImplDex, def.candyMaxDex);

  const towerSubMode =
    rawCfg.towerSubMode === "single" || rawCfg.towerSubMode === "climb"
      ? rawCfg.towerSubMode
      : def.towerSubMode;
  const towerFloor = clampInt(rawCfg.towerFloor, 1, 250, def.towerFloor);
  const towerTheme1 = validTypes.has(rawCfg.towerTheme1) ? rawCfg.towerTheme1 : def.towerTheme1;
  const towerTheme2 = validTypes.has(rawCfg.towerTheme2) ? rawCfg.towerTheme2 : def.towerTheme2;
  const towerMaxFloor = clampInt(rawCfg.towerMaxFloor, 50, 500, def.towerMaxFloor);
  const towerMaxDex = clampInt(rawCfg.towerMaxDex, 151, maxImplDex, def.towerMaxDex);

  const ugThemes = (gameData?.side_modes?.underground_themes || []).map((u) => u.key);
  const validUgThemes = new Set(
    ugThemes.length ? ugThemes : ["galleries", "crystal", "volcanic", "meadow", "glacier", "swamp"]
  );
  const ugTheme = validUgThemes.has(rawCfg.ugTheme)
    ? rawCfg.ugTheme
    : validUgThemes.has(def.ugTheme)
      ? def.ugTheme
      : [...validUgThemes][0];
  const ugStartFloor = clampInt(rawCfg.ugStartFloor, 1, ugCeil, def.ugStartFloor);
  const ugMaxFloor = Math.max(
    ugStartFloor,
    clampInt(rawCfg.ugMaxFloor, 50, ugCeil, def.ugMaxFloor)
  );
  const ugMaxDex = clampInt(rawCfg.ugMaxDex, 151, maxImplDex, def.ugMaxDex);
  const ugNight = rawCfg.ugNight !== undefined ? Boolean(rawCfg.ugNight) : def.ugNight;
  const ugArceusOut =
    rawCfg.ugArceusOut !== undefined ? Boolean(rawCfg.ugArceusOut) : def.ugArceusOut;

  const rtSubMode = rawCfg.rtSubMode === "world_boss" ? "world_boss" : "bloc";
  const blocIds = getBlocBossIds(gameData);
  const validBlocSet = new Set(blocIds);
  const rawBlocId = parseFiniteInt(rawCfg.blocBossId);
  const blocBossId =
    rawBlocId !== null && validBlocSet.has(rawBlocId)
      ? rawBlocId
      : validBlocSet.has(def.blocBossId)
        ? def.blocBossId
        : blocIds[0];
  const blocTaste = validTastes.has(rawCfg.blocTaste) ? rawCfg.blocTaste : def.blocTaste;

  return {
    progRegion,
    progStarterId,
    progStyle,
    progSearchDepth,
    progIncludePostLeague,
    chapterIdx,
    gauntletKind,
    storyRegion,
    levelOverride,
    eliteLeagueRegion,
    eliteLeagueTier,
    legendKey,
    legendEliteKey,
    legendEliteTier,
    raidSubMode,
    raidType,
    raidBossId,
    raidNight,
    raidBotDexMax,
    megaSubMode,
    megaZoneKey,
    megaZoneTier,
    megaChapterKey,
    candyType,
    candyMaxFloor,
    candyMaxDex,
    towerSubMode,
    towerFloor,
    towerTheme1,
    towerTheme2,
    towerMaxFloor,
    towerMaxDex,
    ugTheme,
    ugStartFloor,
    ugMaxFloor,
    ugMaxDex,
    ugNight,
    ugArceusOut,
    rtSubMode,
    blocBossId,
    blocTaste,
  };
}

export function makeRaidBattleSpec(gameData, bossSp, typeKey, isNight = false, subMode = "shiny") {
  const raidCfg = gameData.config?.RAID || {};
  const bossCfg = raidCfg.BOSS || { HP: 3.3, POWER: 0.7, BST_REF: 500, HP_EXP: 1.8, POWER_EXP: 1.0, ADJ: {} };
  const bst = Math.max(180, bossSp.bst || 500);
  const adj = Number(bossCfg.ADJ?.[String(bossSp.id)] ?? 1.0);
  const hpPower = bossCfg.HP * Math.pow(bossCfg.BST_REF / bst, bossCfg.HP_EXP) * adj;
  const atkPower = bossCfg.POWER * Math.pow(bossCfg.BST_REF / bst, bossCfg.POWER_EXP) * adj;

  const bossTypes = Array.isArray(bossSp.types) ? bossSp.types : [];
  const placeWeather = bossTypes.map((t) => raidCfg.PLACES?.[t]?.weather).find(Boolean) || null;
  const weatherDamage = {};
  if (placeWeather) {
    const baseDmg = gameData.config?.WEATHER?.TYPES?.[placeWeather]?.damage || {};
    Object.assign(weatherDamage, baseDmg);
    const wBoost = Number(raidCfg.WEATHER_BOOST) || 1.2;
    for (const bt of bossTypes) {
      weatherDamage[bt] = Number(((weatherDamage[bt] ?? 1) * wBoost).toFixed(4));
    }
  }

  return {
    id: `raid_${subMode === "fete15" ? "fete15" : typeKey}_${bossSp.id}`,
    kind: "static",
    enemies: [{ id: bossSp.id, level: 100, shiny: true }],
    is_boss: true,
    in_zone: false,
    slots: 6,
    hp_power: Number(hpPower.toFixed(4)),
    power: Number(atkPower.toFixed(4)),
    weather: placeWeather,
    weather_damage: Object.keys(weatherDamage).length ? weatherDamage : undefined,
    is_night: Boolean(isNight),
    level_cap: 100,
    heal_before: true,
  };
}

function isFinalNonLegend(gameData, sp, maxDex = 721, excludeUnique = false) {
  if (!sp || sp.id < 1 || sp.id > maxDex) return false;
  if (sp.legendary || sp.mythical || sp.baby || (excludeUnique && sp.unique)) return false;
  const evos = gameData.evolutions?.forward?.[String(sp.id)] || [];
  return !evos.some((e) => Number(e.to) <= maxDex);
}

export function buildSingleTowerFloorBattle(gameData, floor, theme1, theme2, maxDex = 721) {
  const tw = gameData.config?.TOWER || {};
  const levelStart = Number(tw.LEVEL_START) || 50;
  const levelStep = Number(tw.LEVEL_STEP) || 1.5;
  const bossEvery = Number(tw.BOSS_EVERY) || 10;
  const bossTop = Number(tw.BOSS_TOP) || 8;

  const F = Math.max(1, Math.min(250, Number(floor) || 80));
  const isBoss = F % bossEvery === 0;
  const baseLv = Math.min(100, Math.floor(levelStart + levelStep * (F - 1)));
  const flv = Math.min(100, baseLv + (isBoss ? 3 : 0));

  let pts = 0;
  if (F > 35) {
    let bp = 0;
    if (F <= 65) bp = Math.floor((3 * (F - 35)) / 30);
    else if (F <= 85) bp = 3 + Math.floor((3 * (F - 65)) / 20);
    else bp = 6 + Math.floor((9 * (F - 85)) / 75);
    pts = Math.max(0, bp) + (isBoss ? 2 : 0);
  }

  let cands = gameData.pokemon.filter(
    (sp) => isFinalNonLegend(gameData, sp, maxDex) && (sp.types.includes(theme1) || sp.types.includes(theme2))
  );
  if (isBoss && cands.length > bossTop) {
    cands = [...cands].sort((a, b) => b.bst - a.bst).slice(0, bossTop);
  }
  const wk = currentTowerWeekKey();
  const rng = makeParkMiller(fnv1a32(`${wk}|floor|${F}`));
  const picked = pmShuffle(cands, rng).slice(0, 3);
  const nFoes = picked.length || 1;
  const capPts = Math.min(pts, nFoes * 5);
  const statMult = 1 + 0.1 * Math.max(0, pts - nFoes * 5);

  return {
    id: `tower_F${F}`,
    kind: "trainer",
    region: "",
    level_cap: 100,
    heal_before: true,
    enemies: picked.map((sp, i) => ({
      id: sp.id,
      level: flv,
      rank: Math.floor(capPts / nFoes) + (i < capPts % nFoes ? 1 : 0),
      stat_mult: Number(statMult.toFixed(4)),
    })),
  };
}

export function buildCandyBenchmarkBattles(gameData, typeKey, startFloor = 46, maxDex = 721) {
  const cr = gameData.config?.CANDY_RUN || {};
  const rankFrom = Number(cr.RANK_FROM) || 60;
  const rankEvery = Number(cr.RANK_EVERY) || 5;
  const overAfter = Number(cr.OVER_AFTER) || 0.04;

  let cands = gameData.pokemon.filter(
    (sp) => isFinalNonLegend(gameData, sp, maxDex) && sp.types.includes(typeKey)
  );
  if (cands.length < 6) {
    cands = gameData.pokemon.filter(
      (sp) => sp.id >= 1 && sp.id <= maxDex && !sp.legendary && !sp.mythical && !sp.baby && !sp.unique && sp.types.includes(typeKey)
    );
  }
  const dayKey = parisDateKey();
  const battles = [];
  for (let offset = 0; offset < 4; offset++) {
    const F = startFloor + offset;
    const lvAt = F <= 56 ? 80 + (20 * (F - 1)) / 55 : 100;
    const flv = Math.min(100, Math.floor(lvAt));
    const frk = F < rankFrom ? 0 : Math.min(5, 1 + Math.floor((F - rankFrom) / rankEvery));
    const sm = 1 + overAfter * Math.max(0, F - 80);
    const rng = makeParkMiller(fnv1a32(`candy|${dayKey}|${F}`));
    const enemies = [];
    for (let i = 0; i < 6; i++) {
      const sp = cands[Math.floor(rng() * cands.length)] || gameData.pokemon[0];
      enemies.push({ id: sp.id, level: flv, rank: frk, stat_mult: Number(sm.toFixed(4)) });
    }
    battles.push({
      id: `candy_F${F}`,
      kind: "trainer",
      level_cap: 100,
      heal_before: offset === 0,
      enemies,
    });
  }
  return battles;
}

export function buildUndergroundBenchmarkBattles(gameData, themeTypes, targetFloor = 100, isNight = false) {
  const ug = gameData.config?.UNDERGROUND || {};
  const lv0 = Number(ug.LV0) || 30;
  const step = Number(ug.STEP) || 0.7;
  const over = Number(ug.OVER) || 0.007;
  const deepFrom = Number(ug.DEEP_FROM) || 200;
  const deepOver = Number(ug.DEEP_OVER) || 0.002;
  const guardMult = Number(ug.GUARD_MULT) || 2.0;
  const rankMax = Number(ug.RANK_MAX ?? gameData.config?.RANK_MAX) || 5;
  const foeRanks = ug.FOE_RANKS;

  const guards = gameData.pokemon
    .filter((sp) => isFinalNonLegend(gameData, sp, 493, true) && sp.id >= 387 && sp.types.some((t) => themeTypes.includes(t)))
    .sort((a, b) => b.bst - a.bst)
    .slice(0, 10);
  const flv = Math.min(100, Math.round(lv0 + step * (targetFloor - 1)));
  const capFl = Math.ceil((100 - lv0) / step) + 1;
  let wildSm = 1.0;
  let guardRank = 0;
  if (foeRanks) {
    const fullAt = Number(foeRanks.FROM) + rankMax * Number(foeRanks.EVERY);
    wildSm = 1 + Math.max(0, targetFloor - fullAt) * (Number(foeRanks.AFTER) || 0);
    if (targetFloor >= Number(foeRanks.FROM)) {
      const t = (targetFloor - Number(foeRanks.FROM)) / Number(foeRanks.EVERY);
      guardRank = t >= rankMax ? rankMax : Math.min(rankMax, Math.floor(t) + 1);
    }
  } else {
    wildSm =
      1 +
      over * Math.max(0, Math.min(targetFloor, deepFrom) - capFl) +
      deepOver * Math.max(0, targetFloor - deepFrom);
  }
  const sm = guardMult * wildSm;
  const used = guards.length ? guards.slice(0, 5) : gameData.pokemon.slice(0, 3);
  return used.map((sp, idx) => ({
    id: `ug_guard_${sp.id}_F${targetFloor}`,
    kind: "trainer",
    is_night: Boolean(isNight),
    level_cap: 100,
    heal_before: true,
    weight: idx === 0 ? 1.2 : 1.0,
    enemies: [{ id: sp.id, level: flv, rank: guardRank, stat_mult: Number(sm.toFixed(4)) }],
  }));
}

const SPEED_STRATEGY_MIN_WIN_RATE = 0.95;

export function resolveModeSupportsSpeedFarm(mode, cfg = {}) {
  if (
    mode === "story_single" ||
    mode === "story_gauntlet" ||
    mode === "league_elite" ||
    mode === "legend_capture" ||
    mode === "legend_elite" ||
    mode === "mega_raid" ||
    mode === "raid"
  ) {
    return true;
  }
  if (mode === "tower") {
    return (cfg?.towerSubMode || "single") !== "climb";
  }
  return false;
}

export function evaluateSpeedStrategyState({
  supportsSpeedFarm = false,
  loading = false,
  quickChecked = false,
  quickWinRate = 0,
  quickStallRate = 0,
  currentWinRate = null,
  hasBox = true,
} = {}) {
  if (!supportsSpeedFarm) {
    return {
      allowed: false,
      reason: "该模式以层数/伤害为目标，不适用胜率速杀策略",
    };
  }
  if (loading && !quickChecked) {
    return {
      allowed: false,
      reason: "正在进行标准搜索，完成后判断是否存在 ≥95% 胜率解法",
    };
  }
  if (!quickChecked) {
    if (hasBox === false) {
      return {
        allowed: false,
        reason: "请先导入 PC BOX 并执行标准搜索，存在 ≥95% 胜率解法时解锁速杀策略",
      };
    }
    if (currentWinRate != null && Number(currentWinRate) < SPEED_STRATEGY_MIN_WIN_RATE - 1e-9) {
      return {
        allowed: false,
        reason: `当前搜索最高胜率仅 ${(Number(currentWinRate) * 100).toFixed(1)}%（低于 95%），未解锁速杀策略`,
      };
    }
    return {
      allowed: false,
      reason: "需先完成一次标准搜索，存在 ≥95% 胜率解法时解锁速杀策略",
    };
  }
  const wr = Number(quickWinRate) || 0;
  const sr = Number(quickStallRate) || 0;
  if (wr >= SPEED_STRATEGY_MIN_WIN_RATE - 1e-9 && sr <= 1e-9) {
    return {
      allowed: true,
      reason: `标准搜索最高胜率 ${(wr * 100).toFixed(1)}%，可切换速杀（≥95% 胜率下优先压低回合数）`,
    };
  }
  if (wr >= SPEED_STRATEGY_MIN_WIN_RATE - 1e-9 && sr > 1e-9) {
    return {
      allowed: false,
      reason: `标准搜索存在 ${(sr * 100).toFixed(1)}% 平局风险，未解锁速杀策略`,
    };
  }
  if (wr > 0) {
    return {
      allowed: false,
      reason: `标准搜索最高胜率仅 ${(wr * 100).toFixed(1)}%（低于 95%），未解锁速杀策略`,
    };
  }
  return {
    allowed: false,
    reason: "标准搜索未找到可获胜阵容（0.0%），未解锁速杀策略",
  };
}

export function resolveModeContext(mode, cfg, gameData, reachIndex, starterId = 0) {
  const maxImplDex = gameData.maxImplementedDex || 721;
  const normStarter = Number(starterId) || 0;
  const starterHead =
    normStarter && gameData?.familyHead ? gameData.familyHead(normStarter) : normStarter;

  if (mode === CUSTOM_BOX_MODE_KEY) {
    return {
      mode: CUSTOM_BOX_MODE_KEY,
      isBoxManager: true,
      isStoryChapter: false,
      teamSize: 0,
      levelCap: 100,
      maxDexId: maxImplDex,
      maxLegends: -1,
      hasRankAura: false,
      gauntlet: false,
      supportsSpeedFarm: false,
      speedFarm: false,
      battles: [],
      title: "BOX 管理",
    };
  }

  if (mode === "progression") {
    const reg = cfg.progRegion || "kanto";
    const regObj = reachIndex.regions[reg] || reachIndex.regions.kanto;
    const nextZh = regObj.next_region
      ? (reachIndex.regions[regObj.next_region]?.name_zh || REGION_LABELS_ZH[regObj.next_region] || regObj.next_region)
      : "当前全部主线终章";
    const firstTitle = reachIndex.chapters?.[regObj.first_chapter]?.title || regObj.name_zh || REGION_LABELS_ZH[reg] || reg;
    const unlockTitle = reachIndex.chapters?.[regObj.unlock_chapter]?.title || "";
    const spanTxt = unlockTitle && unlockTitle !== firstTitle ? `${firstTitle} → ${unlockTitle}` : firstTitle;
    return {
      mode: "progression",
      isProgression: true,
      region: reg,
      teamSize: 6,
      levelCap: 100,
      maxDexId: maxImplDex,
      maxLegends: 0,
      hasRankAura: false,
      gauntlet: true,
      supportsSpeedFarm: false,
      speedFarm: false,
      battles: [],
      title: `${regObj.name_zh || REGION_LABELS_ZH[reg] || reg}地区开荒演进（${spanTxt} · 解锁${nextZh}）`,
    };
  }

  if (mode === "story_single") {
    const ch = reachIndex.chapters[cfg.chapterIdx] || reachIndex.chapters[0];
    let battles = ch.single_battles;
    if (starterHead && ch.by_starter_battles) {
      for (const [k, v] of Object.entries(ch.by_starter_battles)) {
        const kHead = gameData?.familyHead ? gameData.familyHead(Number(k)) : Number(k);
        if (kHead === starterHead) {
          battles = v;
          break;
        }
      }
    }
    const levelCap = Number(cfg.levelOverride) || ch.level_cap;
    return {
      mode,
      isStoryChapter: true,
      chapterIdx: ch.index,
      region: ch.region,
      teamSize: 6,
      levelCap,
      maxDexId: ch.max_dex_id,
      maxLegends: -1,
      hasRankAura: false,
      gauntlet: false,
      supportsSpeedFarm: true,
      speedFarm: false,
      battles: battles.map((b) => ({ ...b, level_cap: levelCap })),
      title: `${ch.title} · ${ch.single_desc}`,
    };
  }

  if (mode === "story_gauntlet") {
    const gk = cfg.gauntletKind || "pre_gym";
    const sKey = String(starterHead || 0);
    if (gk === "league_healed" || gk === "league_unhealed") {
      const reg = cfg.storyRegion || "sinnoh";
      const rObj = reachIndex.regions[reg] || reachIndex.regions.sinnoh;
      const regChs = reachIndex.chapters.filter((c) => c.region === reg);
      const leagueChs = regChs.filter((c) => c.league);
      const firstLeagueCh = leagueChs[0] || regChs[regChs.length - 1] || reachIndex.chapters[9];
      const lastLeagueCh = leagueChs[leagueChs.length - 1] || regChs[regChs.length - 1] || reachIndex.chapters[13];
      const levelCap = Number(cfg.levelOverride) || lastLeagueCh.level_cap;
      const rawLeagueBattles =
        gk === "league_healed"
          ? rObj.healed_battles
          : rObj.by_starter_league_unhealed?.[sKey] || rObj.unhealed_battles;
      const battles = Number(cfg.levelOverride)
        ? rawLeagueBattles.map((b) => ({ ...b, level_cap: levelCap }))
        : rawLeagueBattles;
      return {
        mode,
        isStoryChapter: true,
        chapterIdx: lastLeagueCh.index,
        poolChapterIdx: firstLeagueCh.index,
        region: reg,
        teamSize: 6,
        levelCap,
        levelCapMin: Number(firstLeagueCh.level_cap || levelCap),
        levelCapMax: Number(lastLeagueCh.level_cap || levelCap),
        maxDexId: lastLeagueCh.max_dex_id,
        maxLegends: -1,
        hasRankAura: false,
        gauntlet: true,
        supportsSpeedFarm: true,
        speedFarm: false,
        battles,
        title: gk === "league_healed" ? rObj.healed_desc : rObj.unhealed_desc,
      };
    }

    const ch = reachIndex.chapters[cfg.chapterIdx] || reachIndex.chapters[48];
    const levelCap = Number(cfg.levelOverride) || ch.level_cap;
    let battles;
    let title;
    if (gk === "road" && ch.road_battles?.length) {
      battles = ch.road_battles;
      title = `${ch.title} · 道路最长无回血段 (${battles.length}战)`;
    } else if (gk === "joint") {
      battles = ch.by_starter_joint?.[sKey] || ch.joint_battles || ch.pre_gym_battles;
      title = `${ch.title} · ${ch.joint_desc || `长途+馆前联合 (${battles.length}战)`}`;
    } else {
      battles = ch.by_starter_pre_gym?.[sKey] || ch.pre_gym_battles;
      title = `${ch.title} · ${ch.pre_gym_desc}`;
    }
    const scopedBattles = Number(cfg.levelOverride)
      ? battles.map((b) => ({ ...b, level_cap: levelCap }))
      : battles;
    return {
      mode,
      isStoryChapter: true,
      chapterIdx: ch.index,
      region: ch.region,
      teamSize: 6,
      levelCap,
      maxDexId: ch.max_dex_id,
      maxLegends: -1,
      hasRankAura: false,
      gauntlet: true,
      supportsSpeedFarm: true,
      speedFarm: false,
      battles: scopedBattles,
      title,
    };
  }

  if (mode === "league_elite") {
    const reg = cfg.eliteLeagueRegion || "sinnoh";
    const tier = Math.max(1, Math.min(5, Number(cfg.eliteLeagueTier) || 1));
    const rObj = reachIndex.regions[reg] || reachIndex.regions.sinnoh;
    const battles = (rObj.elite_rooms || []).map((rm) => ({
      ...rm.battle,
      kind: "league_elite",
      elite: tier,
      level_cap: 100,
    }));
    return {
      mode,
      isStoryChapter: false,
      region: reg,
      teamSize: 6,
      levelCap: 100,
      maxDexId: maxImplDex,
      maxLegends: gameData.config?.ELITE?.LEGENDS ?? 1,
      eliteTier: tier,
      hasRankAura: false,
      gauntlet: true,
      supportsSpeedFarm: true,
      speedFarm: false,
      battles,
      title: `${rObj.name_zh || REGION_LABELS_ZH[reg] || reg} 精英联盟 · 精英 ${["I", "II", "III", "IV", "V"][tier - 1]}（${battles.length}连战 · 限带 1 只传说宝可梦）`,
    };
  }

  if (mode === "legend_capture") {
    const lf =
      findLegendFightByKey(reachIndex.legend_fights, cfg.legendKey) ||
      reachIndex.legend_fights[0];
    const b = { ...lf.battle };
    const hasRankAura = !lf.is_roam && Boolean(b.in_zone);
    return {
      mode,
      isStoryChapter: false,
      region: lf.region,
      teamSize: 6,
      levelCap: b.level_cap || 100,
      maxDexId: maxImplDex,
      maxLegends: -1,
      hasRankAura,
      isArceusCapture: lf.foe_id === 493,
      zoneId: lf.zone_id,
      foeId: lf.foe_id,
      gauntlet: false,
      supportsSpeedFarm: true,
      speedFarm: false,
      battles: [b],
      legendFight: lf,
      title: lf.desc,
    };
  }

  if (mode === "legend_elite") {
    const eliteList = reachIndex.legend_fights.filter((f) => f.elite_template != null);
    const lf =
      findLegendFightByKey(eliteList, cfg.legendEliteKey) ||
      eliteList[0];
    const maxTier = isLegendChromaCapable(gameData, lf) ? 6 : 5;
    const tier = Math.max(1, Math.min(maxTier, Number(cfg.legendEliteTier) || 1));
    const { power: _ignoredPower, hp_power: _ignoredHpPower, ...eliteTpl } = lf.elite_template;
    const b = {
      ...eliteTpl,
      elite: tier,
      level_cap: 100,
    };
    const tierLabel = tier === 6 ? "✦" : ["I", "II", "III", "IV", "V"][tier - 1];
    const cleanDesc = stripLegendZoneTag(lf.desc);
    return {
      mode,
      isStoryChapter: false,
      region: lf.region,
      teamSize: 6,
      levelCap: 100,
      maxDexId: maxImplDex,
      maxLegends: gameData.config?.ELITE?.LEGENDS ?? 1,
      eliteTier: tier,
      hasRankAura: false,
      zoneId: lf.zone_id,
      foeId: lf.foe_id,
      gauntlet: false,
      supportsSpeedFarm: true,
      speedFarm: false,
      battles: [b],
      legendFight: lf,
      title: `${cleanDesc} · 精英 ${tierLabel}（限带 1 只传说宝可梦）`,
    };
  }

  if (mode === "mega_raid" || (mode === "raid" && (cfg.raidSubMode === "mega_zone" || cfg.raidSubMode === "mega_chapter"))) {
    const subMode =
      mode === "mega_raid"
        ? cfg.megaSubMode || "mega_zone"
        : cfg.raidSubMode;
    if (subMode === "mega_chapter") {
      const mChapters = reachIndex.mega_chapter_fights || [];
      const mc = findMegaChapterFightByKey(mChapters, cfg.megaChapterKey) || mChapters[0];
      if (mc) {
        const atTxt = Array.isArray(mc.at_zh) && mc.at_zh.length ? mc.at_zh.join("/") : "";
        const regZh = REGION_LABELS_ZH[mc.region] || mc.region;
        return {
          mode: "mega_raid",
          megaSubMode: subMode,
          isStoryChapter: false,
          region: "kalos",
          teamSize: 6,
          levelCap: 100,
          maxDexId: maxImplDex,
          maxLegends: -1,
          hasRankAura: true,
          gauntlet: false,
          supportsSpeedFarm: true,
          speedFarm: false,
          battles: [{ ...mc.battle, level_cap: 100 }],
          megaChapterFight: mc,
          title: `道路天气超级战 · ${formatDexBadgeCode(mc.mega_id, gameData)} ${mc.mega_name_zh} (${regZh} · ${mc.chapter_zh}${atTxt ? ` · ${atTxt}` : ""})`,
        };
      }
    }
    const mZones = reachIndex.mega_zone_fights || [];
    const mf = findLegendFightByKey(mZones, cfg.megaZoneKey) || mZones[0];
    if (mf) {
      const maxT = isLegendChromaCapable(gameData, mf) ? 6 : 5;
      const mTier = Math.max(1, Math.min(maxT, Number(cfg.megaZoneTier ?? 1)));
      const { power: _ignoredPower, hp_power: _ignoredHpPower, ...eliteTpl } =
        mf.elite_template || mf.battle || {};
      const b = { ...eliteTpl, elite: mTier, level_cap: 100 };
      const tierLabel = mTier === 6 ? "✦" : ["I", "II", "III", "IV", "V"][Math.max(0, mTier - 1)];
      const cleanDesc = stripLegendZoneTag(mf.desc);
      return {
        mode: "mega_raid",
        megaSubMode: "mega_zone",
        isStoryChapter: false,
        region: mf.region || "kalos",
        teamSize: 6,
        levelCap: 100,
        maxDexId: maxImplDex,
        maxLegends: gameData.config?.ELITE?.LEGENDS ?? 1,
        hasRankAura: false,
        zoneId: mf.zone_id,
        foeId: mf.foe_id,
        eliteTier: mTier,
        gauntlet: false,
        supportsSpeedFarm: true,
        speedFarm: false,
        battles: [b],
        legendFight: mf,
        title: `周二传说超级团体战 · ${cleanDesc} · 精英 ${tierLabel}（限带 1 只传说宝可梦）`,
      };
    }
  }

  if (mode === "raid") {
    const subMode = cfg.raidSubMode === "fete15" ? "fete15" : "shiny";
    const rType = cfg.raidType || "water";
    const bosses = getRaidBossesForType(gameData, rType, subMode);
    let chosenBoss = bosses.find((b) => b.id === Number(cfg.raidBossId));
    if (!chosenBoss) {
      const sorted = [...bosses].sort((a, b) => b.bst - a.bst);
      chosenBoss = sorted[Math.floor(sorted.length * 0.35)] || sorted[0] || gameData.pokemon[0];
    }
    const battle = makeRaidBattleSpec(gameData, chosenBoss, rType, cfg.raidNight, subMode);
    return {
      mode,
      isStoryChapter: false,
      region: "unova",
      teamSize: 2,
      levelCap: 100,
      maxDexId: maxImplDex,
      maxLegends: -1,
      hasRankAura: false,
      gauntlet: false,
      supportsSpeedFarm: true,
      speedFarm: false,
      battles: [battle],
      raidBoss: chosenBoss,
      raidBossPool: bosses,
      title:
        subMode === "fete15"
          ? `庆典御三家团战 · ${formatDexBadgeCode(chosenBoss, gameData)} ${chosenBoss.name_zh} (2 只己方 + 4 只随机助战)`
          : `异色团体战 [${TYPE_LABELS_ZH[rType]}] · ${formatDexBadgeCode(chosenBoss, gameData)} ${chosenBoss.name_zh}`,
    };
  }

  if (mode === "candy") {
    const cType = cfg.candyType || "dragon";
    const benchBattles = buildCandyBenchmarkBattles(gameData, cType, 46, cfg.candyMaxDex || maxImplDex);
    return {
      mode,
      isStoryChapter: false,
      region: "unova",
      teamSize: 6,
      levelCap: 100,
      maxDexId: cfg.candyMaxDex || maxImplDex,
      maxLegends: -1,
      hasRankAura: false,
      gauntlet: true,
      supportsSpeedFarm: false,
      speedFarm: false,
      battles: benchBattles,
      title: `糖果工厂 [${TYPE_LABELS_ZH[cType]}属性日] · F1 → F${cfg.candyMaxFloor || 120}`,
    };
  }

  if (mode === "tower") {
    const sub = cfg.towerSubMode || "single";
    const F = Number(cfg.towerFloor) || 80;
    const t1 = cfg.towerTheme1 || "dragon";
    const t2 = cfg.towerTheme2 || "ice";
    const singleBattle = buildSingleTowerFloorBattle(gameData, F, t1, t2, cfg.towerMaxDex || maxImplDex);
    return {
      mode,
      towerSubMode: sub,
      isStoryChapter: false,
      region: "unova",
      teamSize: 6,
      levelCap: 100,
      maxDexId: cfg.towerMaxDex || maxImplDex,
      maxLegends: -1,
      hasRankAura: false,
      gauntlet: false,
      supportsSpeedFarm: sub !== "climb",
      speedFarm: false,
      battles: [singleBattle],
      title:
        sub === "climb"
          ? `对战塔 · 全盒自动接力冲层 (上限 F${cfg.towerMaxFloor || 200})`
          : `对战塔单层 · F${F}${F % 10 === 0 ? " 开拓头脑" : ""} [${TYPE_LABELS_ZH[t1]}+${TYPE_LABELS_ZH[t2]}]`,
    };
  }

  if (mode === "underground") {
    const ugFloors = Number(gameData?.config?.UNDERGROUND?.FLOORS) || 1000;
    const ugList = gameData.side_modes?.underground_themes || [];
    const ugObj = ugList.find((u) => u.key === cfg.ugTheme) || ugList[0] || { key: "galleries", name_zh: "坑道", types: ["normal", "bug", "flying"] };
    const maxF = Math.min(ugFloors, Math.max(Number(cfg.ugStartFloor) || 1, Number(cfg.ugMaxFloor) || ugFloors));
    const bench = buildUndergroundBenchmarkBattles(gameData, ugObj.types, Math.max(100, Number(cfg.ugStartFloor) || 100), cfg.ugNight);
    return {
      mode,
      isStoryChapter: false,
      region: "sinnoh",
      teamSize: 3,
      levelCap: 100,
      maxDexId: cfg.ugMaxDex || maxImplDex,
      maxLegends: -1,
      hasRankAura: false,
      gauntlet: false,
      supportsSpeedFarm: false,
      speedFarm: false,
      battles: bench,
      ugThemeObj: ugObj,
      ugMaxFloorResolved: maxF,
      title: `神奥地下通道 [${ugObj.name_zh} · ${ugObj.types.map((t) => TYPE_LABELS_ZH[t]).join("/")}] · ${cfg.ugStartFloor || 1}F → ${maxF}F`,
    };
  }

  // realtime_boss
  const sub = cfg.rtSubMode || "bloc";
  if (sub === "world_boss") {
    return {
      mode: "world_boss",
      rtSubMode: "world_boss",
      isStoryChapter: false,
      region: "sinnoh",
      teamSize: 18,
      levelCap: 100,
      maxDexId: maxImplDex,
      maxLegends: -1,
      hasRankAura: false,
      zoneId: 493,
      foeId: 493,
      gauntlet: false,
      supportsSpeedFarm: false,
      speedFarm: false,
      battles: [],
      title: `世界首领 #493 阿尔宙斯 · 一阶段破盾战 (3 队 × 6 只不重复)`,
    };
  }
  const bossId = Number(cfg.blocBossId) || 143;
  const bsp = gameData.pokemonById.get(bossId);
  const taste = cfg.blocTaste || "atk";
  return {
    mode: "bloc",
    rtSubMode: "bloc",
    isStoryChapter: false,
    region: "unova",
    teamSize: 10,
    levelCap: 100,
    maxDexId: maxImplDex,
    maxLegends: -1,
    hasRankAura: false,
    gauntlet: false,
    supportsSpeedFarm: false,
    speedFarm: false,
    battles: [],
    blocBossId: bossId,
    blocTaste: taste,
    title: `宝可方块首领 · ${formatDexBadgeCode(bsp || bossId, gameData)} ${bsp?.name_zh || ""} [${TASTE_LABELS_ZH[taste] || taste}] (10 只 150s 实时战)`,
  };
}

export function calcWorldBossMonPower(mon, gameData, allyShinyBonus = 0.1) {
  const sp = gameData.pokemonById.get(mon.id);
  if (!sp) return 0;
  const L = Math.min(100, Math.max(1, Number(mon.level) || 100));
  const shinyBonus = Number.isFinite(Number(allyShinyBonus)) && Number(allyShinyBonus) >= 0 ? Number(allyShinyBonus) : 0.1;
  const shinyMult = mon.shiny ? 1 + shinyBonus : 1.0;
  const effRank = Math.max(0, Number(mon.rank) || 0);
  const rankMult = Math.pow(1.15, effRank);
  const atk = Math.floor((Math.floor((2 * sp.stats.atk * L) / 100) + 5) * shinyMult * rankMult);
  const spa = Math.floor((Math.floor((2 * sp.stats.spa * L) / 100) + 5) * shinyMult * rankMult);
  return Math.max(atk, spa);
}

export function evalWorldBossTeam6(team6, gameData, allyShinyBonus = 0.1) {
  const perMon = (team6 || []).map((m) => ({
    ...m,
    wbPower: calcWorldBossMonPower(m, gameData, allyShinyBonus),
  }));
  const sumPower = perMon.reduce((acc, x) => acc + x.wbPower, 0);
  const rawDur = !perMon.length || sumPower <= 0 ? 0 : 60 * Math.sqrt(sumPower / 1300);
  const durationS = !perMon.length || sumPower <= 0 ? 0 : Math.min(80, Math.max(20, rawDur));
  const expectedDamage = perMon.reduce((acc, x) => acc + Math.round(x.wbPower * durationS), 0);
  return {
    mons: perMon,
    sumPower,
    durationS: Number(durationS.toFixed(2)),
    capped80: durationS > 0 && rawDur >= 80,
    expectedDamage,
    minDamage: perMon.reduce((acc, x) => acc + Math.round(x.wbPower * durationS * 0.9), 0),
    maxDamage: perMon.reduce((acc, x) => acc + Math.round(x.wbPower * durationS * 1.1), 0),
  };
}

export function simulateWorldBoss18(team18, gameData, allyShinyBonus = 0.1) {
  const padded = [...team18].slice(0, 18);
  const teams = [
    padded.slice(0, 6),
    padded.slice(6, 12),
    padded.slice(12, 18),
  ];
  const evals = teams.map((t) => evalWorldBossTeam6(t, gameData, allyShinyBonus));
  const dailyExpected = evals.reduce((s, e) => s + e.expectedDamage, 0);
  return {
    mode: "world_boss",
    teams: evals,
    dailyExpectedDamage: dailyExpected,
    threeDayExpectedDamage: dailyExpected * 3,
    minShieldPct: Number(((dailyExpected * 3) / 500000 * 100).toFixed(1)),
  };
}

function monBeingKey(mon, sp) {
  if (sp && sp.is_mega) return "mega";
  if (sp && sp.single_group > 0) return `sg_${sp.single_group}`;
  const canonId = COSMETIC_BASE_OF.get(Number(mon.id)) ?? Number(mon.id);
  return `sp_${canonId}_${mon.shiny ? 1 : 0}`;
}

function canFitInWbTeam6(teamSlice, candItem, gameData, excludeIdx = -1) {
  for (let idx = 0; idx < teamSlice.length; idx++) {
    if (idx === excludeIdx) continue;
    const other = teamSlice[idx];
    if (!other) continue;
    if (other.beingKey === candItem.beingKey) return false;
    if (other.sourceUid && candItem.sourceUid && other.sourceUid === candItem.sourceUid) return false;
    if (areMonsTeamApart(other.mon.id, candItem.mon.id, gameData)) return false;
  }
  return true;
}

export function optimizeWorldBoss18(candidatePool, gameData, maxLegends = -1, allyShinyBonus = 0.1) {
  const byId = new Map();
  for (const m of candidatePool) {
    const sp = gameData.pokemonById.get(m.id);
    if (!sp) continue;
    if (maxLegends === 0 && (sp.legendary || sp.mythical)) continue;
    const power = calcWorldBossMonPower(m, gameData, allyShinyBonus);
    const isSingle = Boolean(sp.single_group > 0);
    const canonId = COSMETIC_BASE_OF.get(Number(m.id)) ?? Number(m.id);
    const poolKey = m.uid
      ? `uid_${m.uid}`
      : isSingle
        ? `id_${Number(m.id)}`
        : `sp_${canonId}_${m.shiny ? 1 : 0}`;
    const beingKey = monBeingKey(m, sp);
    const sourceUid =
      typeof m.source_uid === "string" && m.source_uid
        ? m.source_uid
        : typeof m.uid === "string"
          ? m.uid
          : "";
    const acrossKey = `${Number(m.id)}:${m.shiny ? 1 : 0}`;
    const prev = byId.get(poolKey);
    if (!prev || power > prev.power) {
      byId.set(poolKey, { mon: m, sp, beingKey, sourceUid, acrossKey, power });
    }
  }
  const scored = Array.from(byId.values()).sort((a, b) => b.power - a.power);

  const teams = [[], [], []];
  const usedSourceUids = new Set();
  const usedAcrossKeys = new Set();
  let legCount = 0;
  for (const item of scored) {
    if (teams[0].length + teams[1].length + teams[2].length >= 18) break;
    if (item.sourceUid && usedSourceUids.has(item.sourceUid)) continue;
    if (usedAcrossKeys.has(item.acrossKey)) continue;
    const isLeg = item.sp.legendary || item.sp.mythical;
    if (isLeg && maxLegends >= 0 && legCount >= maxLegends) continue;
    let placed = false;
    for (let t = 0; t < 3; t++) {
      if (teams[t].length < 6 && canFitInWbTeam6(teams[t], item, gameData)) {
        teams[t].push(item);
        placed = true;
        break;
      }
    }
    if (placed) {
      if (item.sourceUid) usedSourceUids.add(item.sourceUid);
      usedAcrossKeys.add(item.acrossKey);
      if (isLeg) legCount++;
    }
  }

  const calcTeamsScore = (ts) => {
    let total = 0;
    for (let t = 0; t < 3; t++) {
      const sumP = ts[t].reduce((s, x) => s + x.power, 0);
      const dur = sumP > 0 ? Math.min(80, Math.max(20, 60 * Math.sqrt(sumP / 1300))) : 0;
      total += sumP * dur;
    }
    return total;
  };

  let bestScore = calcTeamsScore(teams);
  let improved = true;
  let guard = 0;
  while (improved && guard++ < 80) {
    improved = false;
    for (let tA = 0; tA < 3; tA++) {
      for (let tB = tA + 1; tB < 3; tB++) {
        for (let i = 0; i < teams[tA].length; i++) {
          for (let j = 0; j < teams[tB].length; j++) {
            const itemA = teams[tA][i];
            const itemB = teams[tB][j];
            if (!canFitInWbTeam6(teams[tA], itemB, gameData, i)) continue;
            if (!canFitInWbTeam6(teams[tB], itemA, gameData, j)) continue;
            teams[tA][i] = itemB;
            teams[tB][j] = itemA;
            const sc = calcTeamsScore(teams);
            if (sc > bestScore + 0.5) {
              bestScore = sc;
              improved = true;
            } else {
              teams[tA][i] = itemA;
              teams[tB][j] = itemB;
            }
          }
        }
      }
    }
  }

  teams.sort((a, b) => {
    const sa = a.reduce((s, x) => s + x.power, 0);
    const sb = b.reduce((s, x) => s + x.power, 0);
    return sb - sa;
  });
  const final18 = teams.flat().map((x) => ({ ...x.mon }));
  return {
    team: final18,
    sim: simulateWorldBoss18(final18, gameData, allyShinyBonus),
  };
}
