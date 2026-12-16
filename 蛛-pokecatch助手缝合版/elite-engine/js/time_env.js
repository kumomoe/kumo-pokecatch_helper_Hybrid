/**
 * 游戏实时时钟、本地日历季节、UTC 潮汐与巴黎月相计算辅助模块。
 */

import { fnv1a32, makeParkMiller } from "./utils.js";

export const SEASONS = ["spring", "summer", "autumn", "winter"];

const parisFmt = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function parisDateKey(tsMs = Date.now()) {
  const parts = parisFmt.formatToParts(new Date(tsMs));
  let y = "1970";
  let m = "01";
  let d = "01";
  for (const p of parts) {
    if (p.type === "year") y = p.value;
    else if (p.type === "month") m = p.value;
    else if (p.type === "day") d = p.value;
  }
  return `${y}-${m}-${d}`;
}

/**
 * 本地日历季节：自 1970-01-01 起每 3 个本地日历日轮换。
 */
export function currentSeason(tsMs = Date.now()) {
  const d = new Date(tsMs);
  const days = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000);
  const idx = (((Math.floor(days / 3)) % 4) + 4) % 4;
  return SEASONS[idx];
}

/**
 * 本地昼夜时段：08:00-10:00 清晨，10:00-20:00 白天，20:00-08:00 夜晚。
 */
export function currentPhase(tsMs = Date.now()) {
  const h = new Date(tsMs).getHours();
  if (h >= 20 || h < 8) return "night";
  if (h >= 10) return "day";
  return "morning";
}

/**
 * UTC 3 小时周期潮汐（退潮 / 涨潮）。
 */
export function currentTide(tsMs = Date.now(), tideMs = 10800000) {
  const step = Math.max(1, Number(tideMs) || 10800000);
  return Math.floor(tsMs / step) % 2 === 0 ? "low" : "high";
}

/**
 * 巴黎时区 8 日月相周期（偏移 -28,800,000 ms 对齐 08:00 分界）。
 */
export function currentMoon(tsMs = Date.now()) {
  const key = parisDateKey(tsMs - 28800000);
  const [y, m, d] = key.split("-").map(Number);
  const days = Math.floor(Date.UTC(y, m - 1, d) / 86400000);
  const idx = ((days % 8) + 8) % 8;
  if (idx === 0 || idx === 1) return "full";
  if (idx === 4 || idx === 5) return "new";
  return idx < 4 ? "wane" : "wax";
}

/**
 * 对战塔每周种子日期键（ISO 周一 00:00 UTC）。
 */
export function currentTowerWeekKey(tsMs = Date.now()) {
  const d = new Date(tsMs);
  const diffFromMon = (d.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - diffFromMon))
    .toISOString()
    .slice(0, 10);
}

/**
 * 宝可方块首领每日口味（周一至周五伪随机抽取，周末固定为 all）。
 */
export function currentBlocTaste(tsMs = Date.now(), bossesLen = 16) {
  const key = parisDateKey(tsMs);
  const rng = makeParkMiller(fnv1a32(`bloc|${key}`));
  Math.floor(rng() * Math.max(1, bossesLen));
  const dow = new Date(`${key}T12:00:00Z`).getUTCDay();
  if (dow === 0 || dow === 6) return "all";
  const tastes = ["atk", "def", "spa", "spd", "spe"];
  return tastes[Math.floor(rng() * tastes.length)] || "atk";
}

export function resolveEnvSnapshot(filters = {}, tsMs = Date.now(), tideMs = 10800000) {
  return {
    season: filters.season === "current" ? currentSeason(tsMs) : (filters.season || "any"),
    phase: filters.phase === "current" ? currentPhase(tsMs) : (filters.phase || "any"),
    tide: filters.tide === "current" ? currentTide(tsMs, tideMs) : (filters.tide || "any"),
    moon: filters.moon === "current" ? currentMoon(tsMs) : (filters.moon || "any"),
  };
}
