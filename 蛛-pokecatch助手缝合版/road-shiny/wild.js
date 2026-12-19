/* Shiny slot sequence for the three bonus tiers.
 * Pure prediction: never touches the game, only the deterministic hash. */
globalThis.pokeWildPredict = function (live, snapshot) {
  const s = snapshot || PCRead.save();
  const fallback = live ? !!live.fallback : !Number.isFinite(s.wildN);
  const start = live && Number.isSafeInteger(live.wildN)
    ? live.wildN
    : (fallback ? Math.max(0, Math.floor(+s.stats?.battles || 0)) : s.wildN);
  if (!Number.isSafeInteger(start) || start < 0) throw new Error('野外序号异常，无法可靠预测。');
  const rates = [1 / 2048, 1 / 1024, 1 / 512], lists = rates.map(() => []);
  for (let k = start; k < start + 100000 && lists.some(x => x.length < 10); k++) {
    const r = PCRead.fixed(s, 'wild', k);
    for (let i = 0; i < rates.length; i++) if (r < rates[i] && lists[i].length < 10) lists[i].push(k - start + 1);
  }
  return { start, fallback, rates, lists };
};
