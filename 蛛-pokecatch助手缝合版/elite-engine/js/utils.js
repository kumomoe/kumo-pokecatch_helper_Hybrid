/**
 * 通用转义、数值格式化、确定性随机、队伍互斥、链接校验与数据索引辅助函数。
 */

export function esc(s) {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function formatDexId(id) {
  const n = Math.trunc(Number(id));
  return Number.isFinite(n) && n >= 0 && n < 10000 ? `#${String(n).padStart(3, "0")}` : `#${id}`;
}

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

/**
 * 抑制系统浅/深色主题切换瞬间的全局过渡拖影。
 */
export function installThemeTransitionGuard() {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
  const mql = window.matchMedia("(prefers-color-scheme: dark)");
  if (!mql || typeof mql.addEventListener !== "function") return;
  mql.addEventListener("change", () => {
    const style = document.createElement("style");
    style.append(document.createTextNode("*,*::before,*::after{transition:none !important}"));
    document.head.appendChild(style);
    void document.body?.offsetHeight;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => style.remove());
    });
  });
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

const copyFeedbackTimers = new WeakMap();

export async function copyTextToClipboard(text) {
  if (!text) return false;
  const canTryAsyncClipboard =
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === "function" &&
    (typeof document.hasFocus !== "function" || document.hasFocus());
  if (canTryAsyncClipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 非安全上下文或权限受限时回退隐藏 textarea 复制
    }
  }
  const prevFocus = document.activeElement;
  let ta = null;
  try {
    ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.setAttribute("aria-hidden", "true");
    ta.style.position = "fixed";
    ta.style.top = "-9999px";
    ta.style.left = "-9999px";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    if (document.execCommand && document.execCommand("copy")) {
      return true;
    }
  } catch {
    // 继续尝试异步剪贴板兜底
  } finally {
    ta?.remove();
    if (prevFocus && typeof prevFocus.focus === "function") {
      try {
        prevFocus.focus({ preventScroll: true });
      } catch {
        prevFocus.focus();
      }
    }
  }
  if (!canTryAsyncClipboard && navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function flashCopyButtonFeedback(btn) {
  if (!btn) return;
  const prev = copyFeedbackTimers.get(btn);
  const origText = prev ? prev.origText : btn.textContent.trim();
  if (prev?.timerId) {
    clearTimeout(prev.timerId);
  }
  btn.textContent = "已复制";
  btn.classList.add("is-copied");
  const timerId = setTimeout(() => {
    copyFeedbackTimers.delete(btn);
    if (btn.isConnected) {
      btn.textContent = origText;
      btn.classList.remove("is-copied");
    }
  }, 1500);
  copyFeedbackTimers.set(btn, { timerId, origText });
}

export function scrollElementNearest(el) {
  if (!el || typeof el.scrollIntoView !== "function") return;
  try {
    el.scrollIntoView({ block: "nearest", inline: "nearest", container: "nearest" });
  } catch {
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
}

export function bindTabKeyboardNav(tablistEl, { isDisabled = () => false } = {}) {
  if (!tablistEl || Object.hasOwn(HTMLElement.prototype, "focusGroup")) return;
  tablistEl.addEventListener("keydown", (ev) => {
    if (isDisabled()) return;
    if (!["ArrowRight", "ArrowLeft", "Home", "End"].includes(ev.key)) return;
    const tabs = [...tablistEl.querySelectorAll('[role="tab"]')];
    const curIdx = tabs.indexOf(document.activeElement);
    if (curIdx < 0) return;
    ev.preventDefault();
    let nextIdx = curIdx;
    if (ev.key === "ArrowRight") nextIdx = (curIdx + 1) % tabs.length;
    else if (ev.key === "ArrowLeft") nextIdx = (curIdx - 1 + tabs.length) % tabs.length;
    else if (ev.key === "Home") nextIdx = 0;
    else if (ev.key === "End") nextIdx = tabs.length - 1;
    tabs[nextIdx].focus();
    tabs[nextIdx].click();
  });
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

export function isSafeHref(rawHref) {
  if (typeof rawHref !== "string") return false;
  const trimmed = rawHref.trim();
  if (!trimmed || /[\u0000-\u001F\u007F]/.test(trimmed)) return false;
  if (trimmed.startsWith("//")) return false;
  try {
    const parsed = new URL(trimmed, "https://pokecatch.local/");
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

function normalizeNavHref(rawHref) {
  if (typeof rawHref !== "string") return "";
  try {
    const base = typeof window !== "undefined" && window.location ? window.location.href : "https://pokecatch.local/";
    const parsed = new URL(rawHref.trim(), base);
    let pathname = parsed.pathname;
    if (pathname.endsWith("/index.html")) pathname = pathname.slice(0, -10) || "/";
    else if (pathname.length > 1 && pathname.endsWith("/")) pathname = pathname.slice(0, -1);
    return `${parsed.origin}${pathname}${parsed.search}`;
  } catch {
    return rawHref.trim();
  }
}

export async function loadOptionalCustomNav(navId = "custom-nav", jsonPath = "./custom/links.json") {
  const nav = document.getElementById(navId);
  if (!nav) return;

  try {
    const res = await fetch(jsonPath, { cache: "no-store" });
    if (!res.ok) return;
    const links = await res.json();
    if (!Array.isArray(links) || !links.length) return;

    const existing = new Set(
      Array.from(nav.querySelectorAll("a[href]")).map((a) => normalizeNavHref(a.getAttribute("href") || "")),
    );

    for (const item of links) {
      if (!item || typeof item !== "object") continue;
      const href = String(item.href || "").trim();
      const label = String(item.label || item.text || "").trim();
      if (!label || !isSafeHref(href)) continue;

      const key = normalizeNavHref(href);
      if (existing.has(key)) continue;
      existing.add(key);

      const a = document.createElement("a");
      a.href = href;
      a.textContent = label;
      if (typeof item.title === "string" && item.title.trim()) {
        a.title = item.title.trim();
      }
      if (item.external || /^https?:/i.test(href)) {
        a.target = "_blank";
        a.rel = "noopener noreferrer";
      }
      nav.appendChild(a);
    }

    if (nav.children.length > 0) {
      nav.hidden = false;
    }
  } catch {
    // custom/links.json is optional; preserve existing nav links on failure
  }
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

export const COSMETIC_DUP_PAIRS = [
  [17201, 172],
  [42101, 421],
  [42201, 422],
  [42301, 423],
  [52101, 521],
  [55001, 550],
  [58501, 585],
  [58502, 585],
  [58503, 585],
  [58601, 586],
  [58602, 586],
  [58603, 586],
  [59201, 592],
  [59301, 593],
  [66801, 668],
  [67801, 678],
  ...Array.from({ length: 19 }, (_, i) => [66601 + i, 666]),
  ...Array.from({ length: 4 }, (_, i) => [66901 + i, 669]),
  ...Array.from({ length: 4 }, (_, i) => [67001 + i, 670]),
  ...Array.from({ length: 4 }, (_, i) => [67101 + i, 671]),
  ...Array.from({ length: 9 }, (_, i) => [67601 + i, 676]),
];

export const COSMETIC_BASE_OF = new Map(COSMETIC_DUP_PAIRS);

const BLOC_ROMAN_NUMERALS = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];

/**
 * 将宝可方块首领的数值阶位格式化为游戏罗马数字阶位（含半阶 `+` 后缀）。
 */
export function formatBlocRomanRank(rank) {
  const r = Number(rank);
  if (!Number.isFinite(r) || r <= 0) return "";
  const base = Math.floor(r);
  const numeral = BLOC_ROMAN_NUMERALS[base - 1] || String(base);
  return Math.abs(r - base) >= 1e-6 ? `${numeral}+` : numeral;
}

/**
 * 将宝可方块首领单步配置格式化为游戏内展示标签（`Lv.XX` 或 `等阶 I / I+ / ...`）。
 */
export function formatBlocStepLabel(lv, rank) {
  const r = Number(rank);
  if (Number.isFinite(r) && r > 0) {
    return `等阶 ${formatBlocRomanRank(r)}`;
  }
  const level = Number(lv);
  return `Lv.${Number.isFinite(level) && level > 0 ? Math.round(level) : 50}`;
}

/**
 * 将宝可方块首领模拟结果格式化为实际等阶及当前阶剩余血量百分比。
 */
export function formatBlocProgress(sim, gameData = null) {
  if (!sim || !Number.isFinite(Number(sim.avg_progress_steps))) return "—";
  const progress = Math.max(0, Number(sim.avg_progress_steps));
  const bc = gameData?.config?.BLOC_BOSS;
  const multiTaste = bc?.MULTI?.TASTE || "all";
  const isMulti = sim.taste === multiTaste;
  const cfgSteps = isMulti ? bc?.MULTI?.STEPS : bc?.STEPS;
  const simMaxIdx = Number(sim.max_step_idx);
  const maxStepIdx =
    Number.isInteger(simMaxIdx) && simMaxIdx >= 0
      ? simMaxIdx
      : Array.isArray(cfgSteps) && cfgSteps.length > 0
        ? cfgSteps.length - 1
        : isMulti
          ? 17
          : 13;

  const rawIdx =
    sim.avg_step_idx !== undefined && sim.avg_step_idx !== null
      ? Math.trunc(Number(sim.avg_step_idx))
      : Math.floor(progress);
  const stepIdx = Number.isFinite(rawIdx) ? Math.min(maxStepIdx, Math.max(0, rawIdx)) : 0;

  const cfgStep = Array.isArray(cfgSteps) ? cfgSteps[stepIdx] : null;
  const stepLv =
    sim.avg_step_lv !== undefined && sim.avg_step_lv !== null
      ? Number(sim.avg_step_lv)
      : Number(cfgStep?.lv ?? 50);
  const stepRank =
    sim.avg_step_rank !== undefined && sim.avg_step_rank !== null
      ? Number(sim.avg_step_rank)
      : Number(cfgStep?.r ?? 0);

  const baseLabel = formatBlocStepLabel(stepLv, stepRank);
  if (stepIdx >= maxStepIdx) {
    return baseLabel;
  }

  const rawFrac =
    sim.avg_step_progress !== undefined && sim.avg_step_progress !== null
      ? Number(sim.avg_step_progress)
      : progress - stepIdx;
  const frac = Number.isFinite(rawFrac) ? Math.min(1, Math.max(0, rawFrac)) : 0;
  const remainPct = Math.min(100, Math.max(1, Math.ceil((1 - frac) * 100 - 1e-9)));
  return `${baseLabel}（剩 ${remainPct}%）`;
}
