/**
 * 玩法配置默认值、参数白名单归一化与各模式战斗数据构建模块。
 */

import { currentBlocTaste, currentTowerWeekKey } from "./time_env.js";
import { formatDexBadgeCode, parseFiniteInt, sortByDexOrder } from "./utils.js";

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

export function isLegendChromaCapable(gameData, lf) {
  if (!lf) return false;
  if (lf.has_chroma || Number(lf.chroma_stage) > 0) return true;
  const z = gameData?.legendZonesById?.get(Number(lf.zone_id));
  return Boolean(z?.has_chroma);
}

export function getDefaultModeConfig(gameData = null) {
  const maxDex = Number(gameData?.maxImplementedDex) || 721;
  return {
    candyMaxDex: maxDex,
    towerWeekKey: currentTowerWeekKey(),
    towerMaxFloor: 500,
    towerMaxDex: maxDex,
    blocTaste: currentBlocTaste(),
  };
}

export function resolveModeContext(mode, cfg, gameData, reachIndex) {
  const maxImplDex = gameData.maxImplementedDex || 721;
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

  if (mode === "mega_raid") {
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

  if (mode === "candy") {
    const cType = cfg.candyType || "dragon";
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
      battles: [],
      title: `糖果工厂 · ${TYPE_LABELS_ZH[cType]}属性日`,
    };
  }

  if (mode === "tower") {
    // 每周一换一批对手，这一周里每层的对手是固定的；层数没有上限，500 只是防止算不完
    const weekKey = cfg.towerWeekKey || currentTowerWeekKey();
    return {
      mode,
      towerWeekKey: weekKey,
      isStoryChapter: false,
      region: "unova",
      teamSize: 6,
      levelCap: 100,
      maxDexId: cfg.towerMaxDex || maxImplDex,
      maxLegends: -1,
      hasRankAura: false,
      gauntlet: false,
      supportsSpeedFarm: false,
      speedFarm: false,
      battles: [],
      title: `对战塔 · 全盒冲刺（${weekKey.slice(5)} 这一周）`,
    };
  }

  // 宝可方块首领
  const bossId = Number(cfg.blocBossId) || 143;
  const bsp = gameData.pokemonById.get(bossId);
  const taste = cfg.blocTaste || "atk";
  return {
    mode: "bloc",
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

