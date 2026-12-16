/**
 * 自定义模拟数据模型、油猴 Markdown BOX 解析、地区异色图鉴加成与本地持久化模块。
 */

import { ALL_TYPES } from "./modes.js";
import { clampInt } from "./utils.js";

export const CUSTOM_STORAGE_KEY = "pkc_sim_custom_v1";
export const GREASYFORK_HELPER_URL =
  "https://greasyfork.org/zh-CN/scripts/609205-poke-catch%E8%BE%85%E5%8A%A9%E5%B7%A5%E5%85%B7";

export const TASTE_STAT_KEYS = ["atk", "def", "spa", "spd", "spe"];
export const TASTE_STAT_LABELS = {
  atk: "物攻",
  def: "物防",
  spa: "特攻",
  spd: "特防",
  spe: "速度",
};

// 周二传说超级团体战直捕的 8 只永久超级/原始传说与幻之形态（不可卸石还原普通形态）
export const PERMANENT_MEGA_IDS = new Set([
  71501, 71502, 73801, 73811, 73821, 73831, 73841, 77191,
]);

export function canUnequipMegaMon(monOrId, gameData) {
  if (!gameData?.pokemonById) return false;
  const rawId =
    typeof monOrId === "object" && monOrId !== null ? Number(monOrId.id) : Number(monOrId);
  const sp = gameData.pokemonById.get(rawId);
  if (!sp || !sp.is_mega) return false;
  if (PERMANENT_MEGA_IDS.has(Number(sp.id)) || sp.legendary || sp.mythical) return false;
  const baseId = Number(sp.base_id || sp.num || 0);
  return baseId > 0 && baseId !== Number(sp.id) && gameData.pokemonById.has(baseId);
}

export function getUnequippedBaseId(monOrId, gameData) {
  if (!canUnequipMegaMon(monOrId, gameData)) return null;
  const rawId =
    typeof monOrId === "object" && monOrId !== null ? Number(monOrId.id) : Number(monOrId);
  const sp = gameData.pokemonById.get(rawId);
  const baseId = Number(sp?.base_id || sp?.num || 0);
  return baseId > 0 && gameData?.pokemonById?.has(baseId) ? baseId : null;
}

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

const BOX_TASTE_STAT_ALIASES = {
  攻击: "atk",
  物攻: "atk",
  防御: "def",
  物防: "def",
  特攻: "spa",
  特防: "spd",
  速度: "spe",
};

const ROMAN_RANK_MAP = {
  I: 1,
  II: 2,
  III: 3,
  IV: 4,
  V: 5,
  "Ⅰ": 1,
  "Ⅱ": 2,
  "Ⅲ": 3,
  "Ⅳ": 4,
  "Ⅴ": 5,
};

export const ROMAN_RANKS = ["0", "I", "II", "III", "IV", "V"];

export const TIER_KEY_LABELS = {
  common: "常见",
  uncommon: "少见",
  rare: "稀有",
  legendary: "传说",
  mega: "超级",
  unique: "独特",
};

export const BOX_SORT_OPTIONS = [
  { value: "box_order", label: "按导入顺序" },
  { value: "level_desc", label: "等级从高到低" },
  { value: "rank_desc", label: "等阶从高到低" },
  { value: "bst_desc", label: "种族值从高到低" },
  { value: "dex_asc", label: "图鉴编号升序" },
];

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

export function formatShinyBonusSummary(customState) {
  const fallback = clampShinyBonus(customState?.allyShinyBonus ?? 0.2, 0.2);
  const byReg = normalizeShinyBonusByRegion(customState?.allyShinyBonusByRegion, fallback);
  const vals = SHINY_DEX_REGIONS.map((r) => Math.round(byReg[r.key] * 100));
  if (vals.every((v) => v === vals[0])) {
    return `异色图鉴 +${vals[0]}%`;
  }
  return `地区异色加成 ${SHINY_DEX_REGIONS.map((r, i) => `${r.label[0]}${vals[i]}%`).join("/")}`;
}

let uidSeq = 1;
function nextCustomUid(prefix = "cm") {
  return `${prefix}_${uidSeq++}_${Math.random().toString(36).slice(2, 6)}`;
}

export function createDefaultBoxFilter() {
  return {
    q: "",
    type: "",
    rarity: "",
    minRank: 0,
    sort: "box_order",
    onlyShiny: false,
    onlyMega: false,
    onlyLegend: false,
    onlyTaste: false,
    onlySelected: false,
    onlyUnselected: false,
    pageSize: 60,
    page: 1,
  };
}

export function normalizeBoxFilter(raw) {
  const def = createDefaultBoxFilter();
  if (!raw || typeof raw !== "object") return def;
  const sortValid = BOX_SORT_OPTIONS.some((o) => o.value === raw.sort) ? raw.sort : def.sort;
  const pageSize = Number(raw.pageSize) === 120 ? 120 : 60;
  return {
    q: typeof raw.q === "string" ? raw.q : "",
    type: typeof raw.type === "string" && ALL_TYPES.includes(raw.type) ? raw.type : "",
    rarity: typeof raw.rarity === "string" && raw.rarity in TIER_KEY_LABELS ? raw.rarity : "",
    minRank: clampInt(raw.minRank ?? 0, 0, 5, 0),
    sort: sortValid,
    onlyShiny: Boolean(raw.onlyShiny),
    onlyMega: Boolean(raw.onlyMega),
    onlyLegend: Boolean(raw.onlyLegend),
    onlyTaste: Boolean(raw.onlyTaste),
    onlySelected: Boolean(raw.onlySelected),
    onlyUnselected: Boolean(raw.onlyUnselected) && !raw.onlySelected,
    pageSize,
    page: Math.max(1, clampInt(raw.page ?? 1, 1, 9999, 1)),
  };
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
const damagingMoveCache = new WeakMap();
const lookupMapCache = new WeakMap();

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

export function hasEffectiveDamagingMove(sp, level, bans, gameData) {
  if (!sp || !gameData?.moves) return true;
  const lvCap = clampInt(level, 1, 100, 100);
  const banArr = Array.isArray(bans) && bans.length ? [...new Set(bans.map(String))].sort() : [];
  let gdMap = damagingMoveCache.get(gameData);
  if (!gdMap) {
    gdMap = new Map();
    damagingMoveCache.set(gameData, gdMap);
  }
  const cacheKey = `${sp.id}:${lvCap}:${banArr.join(",")}`;
  if (gdMap.has(cacheKey)) return gdMap.get(cacheKey);

  const banSet = new Set(banArr);
  let ok = false;
  for (const row of sp.learnAll || sp.learn_all || []) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const reqLv = Math.trunc(Number(row[0]) || 1);
    const key = String(row[1] || "");
    if (reqLv > lvCap || banSet.has(key)) continue;
    const mv = gameData.moves[key];
    if (mv && !mv.blacklisted && Number(mv.power || 0) > 0) {
      ok = true;
      break;
    }
  }
  gdMap.set(cacheKey, ok);
  return ok;
}

export function pruneInvalidBansForLevel(mon, gameData) {
  if (!mon || !Array.isArray(mon.ban) || !mon.ban.length || !gameData?.pokemonById) return;
  const sp = gameData.pokemonById.get(Number(mon.id));
  if (!sp) return;
  const validKeys = new Set(getLearnableStatusMoves(sp, mon.level, gameData).map((m) => m.key));
  mon.ban = mon.ban.filter((k) => validKeys.has(k));
}

/**
 * 将油猴脚本输出的百分比增益（`0..20%`）反解回方块点数（`0..25`）。
 * 原公式：pct = 20 * (0.6 * (1 - (1 - m)^2) + 0.4 * m), m = v / 25。
 */
function invertTastePctToPoints(pct) {
  const y = Math.min(1, Math.max(0, Number(pct) / 20));
  if (y <= 0) return 0;
  if (y >= 1) return 25;
  const disc = Math.max(0, 2.56 - 2.4 * y);
  const m = (1.6 - Math.sqrt(disc)) / 1.2;
  return Math.min(25, Math.max(0.1, Number((25 * m).toFixed(1))));
}

function buildPokemonLookupMaps(gameData) {
  if (gameData && lookupMapCache.has(gameData)) {
    return lookupMapCache.get(gameData);
  }
  const byName = new Map();
  const megaByBaseAndTag = new Map();
  for (const sp of gameData?.pokemon || []) {
    const names = [sp.name_zh, sp.raw_name_zh, sp.name_en, sp.name_fr, sp.name, sp.key];
    for (const raw of names) {
      if (typeof raw === "string" && raw.trim()) {
        const clean = raw.replace(/\s+/g, "").toLowerCase();
        if (!byName.has(clean)) byName.set(clean, sp.id);
        const noPunct = raw.replace(/[#\s·()（）.\-_]+/g, "").toLowerCase();
        if (noPunct && !byName.has(noPunct)) byName.set(noPunct, sp.id);
      }
    }
    if (sp.is_mega && sp.base_id) {
      const id = Number(sp.id);
      const tag =
        id === 73821 || id === 73831
          ? "P"
          : id === 70061 || id === 71501
            ? "MX"
            : id === 70062 || id === 71502 || id % 10 === 2
              ? "MY"
              : "M";
      megaByBaseAndTag.set(`${sp.base_id}:${tag}`, id);
      if (sp.name_zh) {
        const cleanZh = sp.name_zh.replace(/[#\s·()（）]+/g, "").toLowerCase();
        if (!byName.has(cleanZh)) byName.set(cleanZh, id);
      }
    }
  }
  const result = { byName, megaByBaseAndTag };
  if (gameData) lookupMapCache.set(gameData, result);
  return result;
}

function resolveSpeciesIdFromCells(codeCell, nameCell, gameData, maps) {
  const code = String(codeCell || "").trim().replace(/\s+/g, "");
  if (code) {
    const specialPika = /^#?25-(\d{5})$/.exec(code);
    if (specialPika) {
      const id = Number(specialPika[1]);
      if (gameData.pokemonById.has(id)) return id;
    }
    const megaMatch = /^#?(\d+)-(MX|MY|M|P)$/i.exec(code);
    if (megaMatch) {
      const base = Number(megaMatch[1]);
      const tag = megaMatch[2].toUpperCase();
      const found = maps.megaByBaseAndTag.get(`${base}:${tag}`);
      if (found) return found;
    }
    const formMatch = /^#?(\d+)-(\d{1,2})$/.exec(code);
    if (formMatch) {
      const base = Number(formMatch[1]);
      const sub = Number(formMatch[2]);
      const id = base * 100 + sub;
      if (gameData.pokemonById.has(id)) return id;
    }
    const unownMatch = /^#?201-([A-Z!?])$/i.exec(code);
    if (unownMatch) {
      const ch = unownMatch[1].toUpperCase();
      const idx = "ABCDEFGHIJKLMNOPQRSTUVWXYZ!?".indexOf(ch);
      if (idx === 0 && gameData.pokemonById.has(201)) return 201;
      if (idx > 0 && gameData.pokemonById.has(20100 + idx)) return 20100 + idx;
    }
    const direct = /^#?(\d+)$/.exec(code);
    if (direct) {
      const id = Number(direct[1]);
      if (gameData.pokemonById.has(id)) return id;
    }
  }

  const rawName = String(nameCell || "").trim();
  if (rawName) {
    const clean = rawName.replace(/\s+/g, "").toLowerCase();
    if (maps.byName.has(clean)) return maps.byName.get(clean);
    const noPunct = rawName.replace(/[#\s·()（）.\-_]+/g, "").toLowerCase();
    if (maps.byName.has(noPunct)) return maps.byName.get(noPunct);
  }
  return null;
}

function parseRankValue(rawRank) {
  const s = String(rawRank ?? "").trim().replace(/阶$/u, "");
  if (s in ROMAN_RANK_MAP) return ROMAN_RANK_MAP[s];
  const m = /\d+/.exec(s);
  return m ? clampInt(Number(m[0]), 0, 5, 0) : 0;
}

function parseTasteCells(hasTasteCell, incCell, decCell) {
  const incStr = String(incCell || "").trim();
  const decStr = String(decCell || "").trim();
  if (!incStr && !decStr) return null;
  if (hasTasteCell && /^(否|false|0|-|无)$/i.test(String(hasTasteCell).trim())) return null;

  let h = "";
  for (const [alias, key] of Object.entries(BOX_TASTE_STAT_ALIASES)) {
    if (decStr.includes(alias)) {
      h = key;
      break;
    }
  }
  if (!h) {
    const lowDec = decStr.toLowerCase();
    h = TASTE_STAT_KEYS.find((k) => lowDec.includes(k)) || "";
  }
  const up = {};
  for (const seg of incStr.split(/[\/,，]+/)) {
    const s = seg.trim();
    if (!s) continue;
    let statKey = "";
    for (const [alias, key] of Object.entries(BOX_TASTE_STAT_ALIASES)) {
      if (s.includes(alias)) {
        statKey = key;
        break;
      }
    }
    if (!statKey) {
      const lowS = s.toLowerCase();
      statKey = TASTE_STAT_KEYS.find((k) => lowS.includes(k)) || "";
    }
    if (!statKey || statKey === h) continue;
    const pctMatch = /([0-9]+(?:\.[0-9]+)?)\s*%/.exec(s);
    up[statKey] = pctMatch ? invertTastePctToPoints(Number(pctMatch[1])) : 25;
  }
  if (!h || !Object.keys(up).length) return null;
  return { h, up, n: 0 };
}

export function normalizeOwnedMegaStones(raw) {
  if (!raw || typeof raw !== "object" || !raw.known) return null;
  const toIdArr = (arr) =>
    Array.isArray(arr)
      ? [...new Set(arr.map((x) => Math.trunc(Number(x))).filter((n) => Number.isFinite(n) && n > 0))]
      : [];
  return {
    known: true,
    knownIds: toIdArr(raw.knownIds),
    normal: toIdArr(raw.normal),
    shiny: toIdArr(raw.shiny),
  };
}

export function hasMegaStoneForMon(mon, customState, gameData) {
  if (!mon || !gameData?.pokemonById) return true;
  const sp = gameData.pokemonById.get(Number(mon.id));
  if (!sp || !sp.is_mega) return true;
  const stones = customState?.known ? customState : customState?.ownedMegaStones;
  if (!stones?.known) return true;
  const knownSet = new Set(stones.knownIds || []);
  if (knownSet.size > 0 && !knownSet.has(Number(sp.id))) return true;
  const ownedList = mon.shiny ? stones.shiny : stones.normal;
  return Array.isArray(ownedList) && ownedList.includes(Number(sp.id));
}

function makeTableColReader(headers, cells) {
  return (name, fallbackIdx) => {
    if (headers) {
      const idx = headers.indexOf(name);
      if (idx >= 0) return cells[idx] ?? "";
    }
    return fallbackIdx < cells.length ? cells[fallbackIdx] : "";
  };
}

/**
 * 解析油猴脚本剪贴板 `# 练度信息` / `## BOX` Markdown 表格，
 * 并同步解析 `### 超级石` / `### 超级进化石` 与 `### 异色图鉴加成` 表格（若存在）。
 */
export function parseUserscriptBoxMarkdown(rawText, gameData) {
  if (!rawText || !gameData?.pokemonById) {
    return {
      items: [],
      skipped: 0,
      error: "请粘贴油猴脚本导出的 Markdown 文本",
      ownedMegaStones: null,
      shinyBonusByRegion: null,
    };
  }
  const lines = String(rawText).replace(/\r\n/g, "\n").split("\n");
  const maps = buildPokemonLookupMaps(gameData);

  const hasHeadings = lines.some((l) => /^##\s+/i.test(l.trim()));
  let section = hasHeadings && lines.some((l) => /^##\s*BOX\b/i.test(l.trim())) ? "" : "box";

  let boxHeaders = null;
  let megaHeaders = null;
  let shinyDexHeaders = null;
  const items = [];
  let skipped = 0;

  let sawMegaSection = false;
  const megaKnownIds = new Set();
  const megaNormalOwned = new Set();
  const megaShinyOwned = new Set();

  let sawShinyDexSection = false;
  const parsedShinyBonus = {};

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    if (/^###\s+/i.test(line)) {
      if (/^###\s*超级(?:进化)?石/i.test(line)) {
        section = "mega";
        sawMegaSection = true;
        megaHeaders = null;
      } else if (/^###\s*异色图鉴加成/i.test(line)) {
        section = "shiny_dex";
        sawShinyDexSection = true;
        shinyDexHeaders = null;
      } else if (section === "mega" || section === "shiny_dex") {
        section = "";
      }
      continue;
    }
    if (/^##\s+/i.test(line)) {
      if (/^##\s*BOX\b/i.test(line)) {
        section = "box";
        boxHeaders = null;
      } else {
        section = "";
      }
      continue;
    }
    if (!line.startsWith("|")) continue;

    const cells = line
      .slice(1, line.endsWith("|") ? -1 : line.length)
      .split(/(?<!\\)\|/)
      .map((c) => c.replace(/\\\|/g, "|").trim());

    if (cells.every((c) => /^:?-+:?$/.test(c))) continue;

    if (section === "box") {
      if (!boxHeaders && cells.some((c) => c.includes("编号") || c.includes("名称") || c.includes("等级"))) {
        boxHeaders = cells;
        continue;
      }
      const col = makeTableColReader(boxHeaders, cells);
      const codeCell = col("编号", 0);
      const nameCell = col("名称", 1);
      const lvCell = col("等级", 2);
      const rankCell = col("等阶", 3);
      const shinyCell = boxHeaders
        ? boxHeaders.indexOf("异色") >= 0
          ? col("异色", 4)
          : col("闪光", 4)
        : col("闪光", 4);
      const tasteFlagCell = col("宝可方块", 5);
      const incCell = col("增益属性", 6);
      const decCell = col("减益属性", 7);

      const id = resolveSpeciesIdFromCells(codeCell, nameCell, gameData, maps);
      if (!id || !gameData.pokemonById.has(id)) {
        skipped++;
        continue;
      }
      const lvMatch = /\d+/.exec(String(lvCell));
      const level = lvMatch ? clampInt(Number(lvMatch[0]), 1, 100, 100) : 100;
      const rank = parseRankValue(rankCell);
      const shiny = /^(是|true|yes|y|1|✨)$/i.test(String(shinyCell).trim());
      const taste = parseTasteCells(tasteFlagCell, incCell, decCell);

      items.push(
        createCustomMonEntry(id, {
          uid: `box_${items.length + 1}_${id}_${shiny ? 1 : 0}`,
          level,
          rank,
          shiny,
          taste,
          ban: [],
          enabled: true,
        })
      );
    } else if (section === "mega") {
      if (!megaHeaders && cells.some((c) => c.includes("超级宝可梦") || c.includes("普通石"))) {
        megaHeaders = cells;
        continue;
      }
      const mCol = makeTableColReader(megaHeaders, cells);
      const monCell = mCol("超级宝可梦", 1);
      const normCell = mCol("普通石", 3);
      const shinyCell = mCol("异色石", 4);
      const firstTok = monCell.split(/\s+/)[0] || "";
      const restName = monCell.slice(firstTok.length).trim();
      const megaId = resolveSpeciesIdFromCells(firstTok, restName || monCell, gameData, maps);
      if (!megaId || !gameData.pokemonById.has(megaId)) continue;
      megaKnownIds.add(megaId);
      const isOwnedStone = (txt) => /已使用|已持有|已解锁|已有|是|true|1/i.test(String(txt || "").trim());
      if (isOwnedStone(normCell)) megaNormalOwned.add(megaId);
      if (isOwnedStone(shinyCell)) megaShinyOwned.add(megaId);
    } else if (section === "shiny_dex") {
      if (!shinyDexHeaders && cells.some((c) => c.includes("地区") || c.includes("加成"))) {
        shinyDexHeaders = cells;
        continue;
      }
      const sCol = makeTableColReader(shinyDexHeaders, cells);
      const regRaw = String(sCol("地区", 0) || "").trim().toLowerCase();
      const bonusRaw = String(sCol("属性加成", 2) || sCol("加成", 2) || "").trim();
      const regKey = SHINY_REGION_ALIASES[regRaw] || SHINY_REGION_ALIASES[String(sCol("地区", 0) || "").trim()];
      const pctMatch = /([0-9]+(?:\.[0-9]+)?)\s*%/.exec(bonusRaw);
      if (regKey && pctMatch) {
        parsedShinyBonus[regKey] = clampShinyBonus(Number(pctMatch[1]) / 100, 0);
      }
    }
  }

  const ownedMegaStones =
    sawMegaSection && megaKnownIds.size > 0
      ? {
          known: true,
          knownIds: [...megaKnownIds],
          normal: [...megaNormalOwned],
          shiny: [...megaShinyOwned],
        }
      : null;

  const shinyBonusByRegion =
    sawShinyDexSection && Object.keys(parsedShinyBonus).length > 0
      ? normalizeShinyBonusByRegion(parsedShinyBonus, 0)
      : null;

  if (!items.length) {
    return {
      items: [],
      skipped,
      error: "未识别到有效的 BOX 宝可梦表格行（需包含编号、名称、等级等字段）",
      ownedMegaStones,
      shinyBonusByRegion,
    };
  }
  return { items, skipped, error: "", ownedMegaStones, shinyBonusByRegion };
}

export function getDefaultCustomRoster(gameData) {
  const candidates = [6, 130, 94, 445, 376, 248];
  const list = [];
  for (const id of candidates) {
    if (gameData?.pokemonById?.has(id)) {
      list.push(createCustomMonEntry(id, { level: 100, rank: 3, shiny: false }));
    }
  }
  return list.length ? list : [createCustomMonEntry(gameData?.pokemon?.[0]?.id || 6, { level: 100 })];
}

function normalizeTowerBansMap(rawMap, validBoxUidSet = null) {
  if (!rawMap || typeof rawMap !== "object" || Array.isArray(rawMap)) return {};
  const out = {};
  for (const [uid, rawList] of Object.entries(rawMap)) {
    const cleanUid = String(uid || "").trim();
    if (!cleanUid) continue;
    if (validBoxUidSet && !validBoxUidSet.has(cleanUid)) continue;
    if (!Array.isArray(rawList)) continue;
    const cleaned = [...new Set(rawList.map(String).filter(Boolean))];
    if (cleaned.length > 0) out[cleanUid] = cleaned;
  }
  return out;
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
export function buildTowerClimbRoster(customState, gameData, options = {}) {
  const { lv100 = Boolean(customState?.autoTeamLv100), includeBans = true } = options;
  const importedBox = Array.isArray(customState?.importedBox) ? customState.importedBox : [];
  const fromImportedBox = importedBox.length > 0;
  const sourceList = fromImportedBox
    ? importedBox.filter((m) => hasMegaStoneForMon(m, customState, gameData))
    : (customState?.roster || []).filter((m) => m.enabled !== false);
  const towerBans = normalizeTowerBansMap(customState?.towerBans);

  const arceusFormsSet = new Set();
  const entries = [];
  for (let i = 0; i < sourceList.length; i++) {
    const src = sourceList[i];
    const sp = gameData?.pokemonById?.get(Number(src?.id));
    if (!sp) continue;
    const effLv = fromImportedBox && lv100 ? 100 : clampInt(src.level, 1, 100, 100);
    const uid = String(src.boxUid || src.uid || `tw_${i}`);
    const gkey = sp.single_group > 0 ? Number(sp.single_group) : Number(sp.id);
    if (gkey === 493) {
      arceusFormsSet.add(Number(sp.id));
      for (const fid of src.forms || []) arceusFormsSet.add(Number(fid));
    }
    const rawBans = includeBans
      ? fromImportedBox
        ? towerBans[uid] || src.ban || []
        : src.ban || []
      : [];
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

  return {
    fullBox,
    rawEligibleCount: entries.length,
    fromImportedBox,
  };
}

export function normalizeCustomState(raw, gameData = null) {
  const bonusRaw = Number(raw?.allyShinyBonus);
  const allyShinyBonus = Number.isFinite(bonusRaw) ? clampShinyBonus(bonusRaw, 0.2) : 0.2;
  const allyShinyBonusByRegion = normalizeShinyBonusByRegion(raw?.allyShinyBonusByRegion, allyShinyBonus);
  const ignoreLegality = Boolean(raw?.ignoreLegality);
  const simRuns = clampInt(raw?.simRuns ?? 200, 20, 1000, 200);
  const autoTeamLv100 = Boolean(raw?.autoTeamLv100);
  const autoTeamAllowUnequipMega = Boolean(raw?.autoTeamAllowUnequipMega);
  const autoTeamSearchMode = raw?.autoTeamSearchMode === "deep" ? "deep" : "standard";

  let importedBox = Array.isArray(raw?.importedBox)
    ? raw.importedBox
        .map((m) => createCustomMonEntry(m?.id, m))
        .filter((m) => !gameData?.pokemonById || gameData.pokemonById.has(m.id))
    : [];

  let roster = Array.isArray(raw?.roster)
    ? raw.roster
        .map((m) => createCustomMonEntry(m?.id, m))
        .filter((m) => !gameData?.pokemonById || gameData.pokemonById.has(m.id))
    : [];

  // 旧版缓存迁移：若曾整盒导入进 roster（>18 只）且尚无 importedBox，则迁入 importedBox 并默认 0 选
  if (!importedBox.length && roster.length > 18) {
    importedBox = roster.map((m, i) => ({ ...m, uid: m.uid || `box_${i + 1}_${m.id}`, boxUid: "" }));
    roster = [];
  }

  // 仅当既没有 BOX 也没有已选阵容、且并非用户主动清空时，才回填默认示例队
  if (!roster.length && !importedBox.length && !raw?.explicitEmpty && gameData?.pokemonById) {
    roster = getDefaultCustomRoster(gameData);
  }

  const rawUgExcluded = Array.isArray(raw?.ugExcludedUids)
    ? [...new Set(raw.ugExcludedUids.map((u) => String(u || "").trim()).filter(Boolean))]
    : [];
  const validBoxUidSet = new Set(importedBox.map((m) => m.uid).filter(Boolean));
  const ugExcludedUids =
    importedBox.length > 0 ? rawUgExcluded.filter((u) => validBoxUidSet.has(u)) : rawUgExcluded;
  const towerBans = normalizeTowerBansMap(
    raw?.towerBans,
    importedBox.length > 0 ? validBoxUidSet : null
  );

  return {
    roster,
    importedBox,
    ownedMegaStones: normalizeOwnedMegaStones(raw?.ownedMegaStones),
    ugExcludedUids,
    towerBans,
    boxFilter: normalizeBoxFilter(raw?.boxFilter),
    allyShinyBonus,
    allyShinyBonusByRegion,
    ignoreLegality,
    simRuns,
    autoTeamLv100,
    autoTeamAllowUnequipMega,
    autoTeamSearchMode,
    pasteText: typeof raw?.pasteText === "string" ? raw.pasteText : "",
    pickerQuery: typeof raw?.pickerQuery === "string" ? raw.pickerQuery : "",
  };
}

export function loadCustomSimState(gameData = null) {
  try {
    if (typeof localStorage === "undefined") return normalizeCustomState({}, gameData);
    const rawStr = localStorage.getItem(CUSTOM_STORAGE_KEY);
    if (!rawStr) return normalizeCustomState({}, gameData);
    return normalizeCustomState(JSON.parse(rawStr), gameData);
  } catch {
    return normalizeCustomState({}, gameData);
  }
}

let pendingSaveTimer = null;
let pendingSaveState = null;

function writeCustomSimStateNow(customState) {
  try {
    if (typeof localStorage === "undefined" || !customState) return;
    localStorage.setItem(
      CUSTOM_STORAGE_KEY,
      JSON.stringify({
        roster: customState.roster || [],
        importedBox: customState.importedBox || [],
        ownedMegaStones: customState.ownedMegaStones || null,
        ugExcludedUids: Array.isArray(customState.ugExcludedUids) ? customState.ugExcludedUids : [],
        towerBans: normalizeTowerBansMap(customState.towerBans),
        allyShinyBonus: customState.allyShinyBonus ?? 0.2,
        allyShinyBonusByRegion: normalizeShinyBonusByRegion(
          customState.allyShinyBonusByRegion,
          customState.allyShinyBonus ?? 0.2
        ),
        ignoreLegality: Boolean(customState.ignoreLegality),
        simRuns: customState.simRuns ?? 200,
        autoTeamLv100: Boolean(customState.autoTeamLv100),
        autoTeamAllowUnequipMega: Boolean(customState.autoTeamAllowUnequipMega),
        autoTeamSearchMode: customState.autoTeamSearchMode === "deep" ? "deep" : "standard",
        explicitEmpty:
          (customState.roster?.length || 0) === 0 && (customState.importedBox?.length || 0) === 0,
      })
    );
  } catch {
    // 忽略隐私模式或配额异常
  }
}

export function saveCustomSimState(customState) {
  if (!customState) return;
  pendingSaveState = customState;
  if (typeof setTimeout !== "function") {
    writeCustomSimStateNow(customState);
    pendingSaveState = null;
    return;
  }
  if (pendingSaveTimer) clearTimeout(pendingSaveTimer);
  pendingSaveTimer = setTimeout(() => {
    pendingSaveTimer = null;
    if (pendingSaveState) {
      writeCustomSimStateNow(pendingSaveState);
      pendingSaveState = null;
    }
  }, 250);
}

export function flushSaveCustomSimState(customState = null) {
  if (pendingSaveTimer) {
    clearTimeout(pendingSaveTimer);
    pendingSaveTimer = null;
  }
  const target = customState || pendingSaveState;
  pendingSaveState = null;
  if (target) writeCustomSimStateNow(target);
}

export function resolveSpeciesInputText(rawInput, gameData) {
  const txt = String(rawInput || "").trim();
  if (!txt || !gameData?.pokemonById) return null;
  const maps = buildPokemonLookupMaps(gameData);
  // 优先完整串匹配，避免带空格物种名（如 Mr. Mime、未知图腾 A）被截断
  const exactClean = txt.replace(/\s+/g, "").toLowerCase();
  if (maps.byName.has(exactClean)) return maps.byName.get(exactClean);
  const exactNoPunct = txt.replace(/[#\s·()（）.\-_]+/g, "").toLowerCase();
  if (maps.byName.has(exactNoPunct)) return maps.byName.get(exactNoPunct);

  const firstToken = txt.split(/\s+/)[0];
  const restName = txt.slice(firstToken.length).trim();
  return resolveSpeciesIdFromCells(firstToken, restName || txt, gameData, maps);
}
