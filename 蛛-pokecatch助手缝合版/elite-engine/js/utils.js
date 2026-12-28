/**
 * 通用转义、数值格式化、确定性随机、队伍互斥、链接校验与数据索引辅助函数。
 */

const NON_MEGA_70K_FORM_IDS = new Set([71001, 71002, 71003, 71101, 71102, 71103, 72001]);

function unpackSpeciesAndId(spOrId, gameData = null) {
  let sp = null;
  let id = 0;
  if (spOrId && typeof spOrId === "object") {
    sp = spOrId;
    id = Math.trunc(Number(sp.id));
  } else {
    id = Math.trunc(Number(spOrId));
    if (Number.isFinite(id) && gameData?.pokemonById) {
      sp = gameData.pokemonById.get(id) || null;
    }
  }
  return { sp, id };
}

/**
 * 解析物种（或图鉴编号）的基础图鉴编号与形态排序层级：
 * - formGroup 0: 基础形态 (`1 <= id < 10000`)
 * - formGroup 1: 地区形态 / 普通多形态 (`10000 <= id < 90000` 非超级，含 `NON_MEGA_70K_FORM_IDS`)
 * - formGroup 2: 超级进化 / 原始回归 (`is_mega`)
 * - formGroup 3: 特殊变体 (`id >= 90000`)
 */
export function resolveDexSortInfo(spOrId, gameData = null) {
  const { sp, id } = unpackSpeciesAndId(spOrId, gameData);
  if (!Number.isFinite(id) || id <= 0) {
    return { sp, id: 0, baseId: Number.MAX_SAFE_INTEGER, formGroup: 9, isMega: false };
  }
  if (id >= 90000) {
    return { sp, id, baseId: Number(sp?.base_id) || 25, formGroup: 3, isMega: false };
  }
  const isMega = sp
    ? Boolean(sp.is_mega)
    : id >= 70000 && id < 90000 && !NON_MEGA_70K_FORM_IDS.has(id);
  if (isMega) {
    return {
      sp,
      id,
      baseId: Number(sp?.base_id) || Math.floor((id - 70000) / 10),
      formGroup: 2,
      isMega: true,
    };
  }
  if (id >= 10000) {
    return {
      sp,
      id,
      baseId: Number(sp?.base_id) || Math.floor(id / 100),
      formGroup: 1,
      isMega: false,
    };
  }
  return { sp, id, baseId: id, formGroup: 0, isMega: false };
}

export function compareDexOrder(a, b, gameData = null) {
  const ka = resolveDexSortInfo(a, gameData);
  const kb = resolveDexSortInfo(b, gameData);
  return ka.baseId - kb.baseId || ka.formGroup - kb.formGroup || ka.id - kb.id;
}

export function sortByDexOrder(list, getSpOrId = (x) => x, gameData = null) {
  if (!Array.isArray(list) || list.length <= 1) return Array.isArray(list) ? [...list] : [];
  return [...list].sort((a, b) => compareDexOrder(getSpOrId(a), getSpOrId(b), gameData));
}

export function formatDexBadgeCode(spOrId, gameData = null) {
  const { id, baseId, isMega } = resolveDexSortInfo(spOrId, gameData);
  if (id <= 0) return "#000";
  if (id >= 90000) {
    return `#${String(baseId).padStart(3, "0")}-${id}`;
  }
  if (isMega) {
    const tag =
      id === 73821 || id === 73831
        ? "P"
        : id === 70061 || id === 71501
          ? "MX"
          : id === 70062 || id === 71502 || id % 10 === 2
            ? "MY"
            : "M";
    return `#${String(baseId).padStart(3, "0")}-${tag}`;
  }
  if (id >= 10000) {
    const base = Math.floor(id / 100);
    const sub = String(id % 100).padStart(2, "0");
    return `#${String(base).padStart(3, "0")}-${sub}`;
  }
  return `#${String(id).padStart(3, "0")}`;
}

export function fmtPct(v, digits = 1) {
  const num = Number(v);
  const safe = Number.isFinite(num) ? num * 100 : 0;
  return `${safe.toFixed(digits)}%`;
}

export function fmtNum(v, digits = 1) {
  const num = Number(v);
  const safe = Number.isFinite(num) ? num : 0;
  return safe.toLocaleString(undefined, {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function parseFiniteInt(val) {
  if (typeof val === "number") {
    return Number.isFinite(val) ? Math.trunc(val) : null;
  }
  if (typeof val === "string" && val.trim() !== "") {
    const num = Number(val);
    return Number.isFinite(num) ? Math.trunc(num) : null;
  }
  return null;
}

export function clampInt(val, min, max, fallback) {
  const num = parseFiniteInt(val);
  if (num === null) return fallback;
  return Math.min(max, Math.max(min, num));
}

export function fnv1a32(str) {
  const s = String(str ?? "");
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

export function makeParkMiller(seed) {
  let s = Math.trunc(Number(seed) || 0) % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

export function areMonsTeamApart(idA, idB, gameData) {
  const a = Number(idA);
  const b = Number(idB);
  if (!a || !b) return false;
  const rules = gameData?.config?.TEAM_APART || [
    [643, [64602]],
    [644, [64601]],
  ];
  for (const entry of rules) {
    if (!Array.isArray(entry) || entry.length < 2) continue;
    const [first, second] = entry;
    if (Array.isArray(second)) {
      const primary = Number(first);
      const blockedList = second.map(Number);
      if (a === primary && blockedList.includes(b)) return true;
      if (b === primary && blockedList.includes(a)) return true;
    } else {
      const flat = entry.map(Number);
      if (a !== b && flat.includes(a) && flat.includes(b)) return true;
    }
  }
  return false;
}

const CANONICAL_NAME_ZH = {
  17201: "刺刺耳皮丘",
  90025: "小智帽皮卡丘",
};

export function indexGameData(gd) {
  gd.pokemonById = new Map();
  for (const p of gd.pokemon || []) {
    const s = p.stats || {};
    p.bst =
      p.bst ||
      (s.hp || 0) + (s.atk || 0) + (s.def || 0) + (s.spa || 0) + (s.spd || 0) + (s.spe || 0);
    if (CANONICAL_NAME_ZH[Number(p.id)]) {
      p.raw_name_zh = p.name_zh;
      p.name_zh = CANONICAL_NAME_ZH[Number(p.id)];
    }
    p.name = p.name || p.key || p.name_fr || "";
    p.is_mega = Boolean(p.is_mega || Number(p.tier) === 5);
    gd.pokemonById.set(Number(p.id), p);
  }
  gd.shinyLockedSet = new Set(gd.side_modes?.shiny_locked_ids || []);
  gd.regionsByKey = new Map();
  let maxImpl = 0;
  for (const r of gd.story?.regions || []) {
    if (r.key) gd.regionsByKey.set(r.key, r);
    const hi = Number(r?.dex?.[1] || 0);
    if (hi > maxImpl) maxImpl = hi;
  }
  gd.maxImplementedDex = Number(gd.maxImplementedDex) || maxImpl || 721;
  gd.legendZonesById = new Map();
  for (const z of [
    ...(gd.legend_zones?.zones || []),
    ...(gd.legend_zones?.roam_zones || []),
    ...(gd.legend_zones?.mega_zones || []),
    ...(gd.legend_zones?.world_boss ? [gd.legend_zones.world_boss] : []),
  ]) {
    if (z && z.id != null) gd.legendZonesById.set(Number(z.id), z);
  }

  const revMap = new Map();
  for (const [fromStr, list] of Object.entries(gd.evolutions?.forward || {})) {
    const fromId = Number(fromStr);
    for (const br of list || []) {
      const toId = Number(br?.to ?? br);
      if (toId && !revMap.has(toId)) revMap.set(toId, fromId);
    }
  }
  const headCache = new Map();
  gd.familyHead = function familyHead(id) {
    const num = Number(id);
    if (headCache.has(num)) return headCache.get(num);
    const sp = gd.pokemonById.get(num);
    if (sp && sp.is_mega && Number.isInteger(sp.base_id) && sp.base_id > 0 && sp.base_id !== num) {
      const h = familyHead(sp.base_id);
      headCache.set(num, h);
      return h;
    }
    if (sp && Number.isInteger(sp.candy_family) && sp.candy_family > 0) {
      headCache.set(num, sp.candy_family);
      return sp.candy_family;
    }
    let cur = num;
    const seen = new Set();
    while (revMap.has(cur) && !seen.has(cur)) {
      seen.add(cur);
      cur = revMap.get(cur);
    }
    headCache.set(num, cur);
    return cur;
  };
  return gd;
}

