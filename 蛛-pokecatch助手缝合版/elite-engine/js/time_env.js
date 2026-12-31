/**
 * 游戏实时时钟、本地日历季节、UTC 潮汐与巴黎月相计算辅助模块。
 */

import { fnv1a32, makeParkMiller } from "./utils.js";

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

