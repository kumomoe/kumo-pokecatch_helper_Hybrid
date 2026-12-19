/* Fold the Kalos supplement into the base data table.
 *
 * Must run after tracking/road-catalog.js (base table) and
 * tracking/kalos-data.js (supplement), and BEFORE tracking/road-engine.js,
 * which indexes the final table at load.
 *
 * Route numbering is global: the supplement numbers its own routes from 0, so
 * both `routes[].index` and every chapter step's `route` pointer are shifted by
 * the number of routes already present. Chapter indices already carry their
 * final value (the supplement starts at chapter 84).
 */
(() => {
  if (globalThis.PCSP_KALOS_MERGED) return;
  const D = globalThis.PCSP_DATA, K = globalThis.PCSP_KALOS;
  if (!D || !K) return;
  if (!Array.isArray(D.routes) || !Array.isArray(D.chapters)) return;

  const offset = D.routes.length;

  for (const r of K.regions || []) {
    if (!D.regions.some(x => x.key === r.key)) D.regions.push(r);
  }

  for (const c of K.chapters || []) {
    if (D.chapters.length !== c.chIndex && c.chIndex != null) continue;
    D.chapters.push({
      name: c.name,
      region: c.region,
      league: !!c.league,
      day: !!c.day,
      steps: (c.steps || []).map(s => ({ ...s, route: s.route + offset }))
    });
  }

  /* routes[].index is the route's ordinal *within its chapter*, not a global
   * position: the engine resolves global order with D.routes.indexOf(). */
  const perChapter = new Map();
  for (const r of K.routes || []) {
    const n = perChapter.get(r.ch) || 0;
    perChapter.set(r.ch, n + 1);
    D.routes.push({ ...r, index: n });
  }

  for (const p of K.pokemon || []) {
    if (!D.pokemon.some(x => x.id === p.id)) D.pokemon.push(p);
  }

  for (const id of Object.keys(K.evos || {})) D.evos[id] = K.evos[id];

  D.version = K.version || D.version;
  D.kalos = true;
  globalThis.PCSP_KALOS_MERGED = true;
})();
