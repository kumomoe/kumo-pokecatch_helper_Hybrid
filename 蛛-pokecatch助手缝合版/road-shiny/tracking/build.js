/* Game-build adaptation.
 *
 * Mirrors the approach used by the Mega-stone helper: identify the bundle the
 * page actually loaded, verify it on demand against the offline table, remember
 * the verdict per build, and let the panel warn without blocking.
 *
 * Why a manual 适配 button instead of only an automatic check: the automatic
 * check needs the live namespace to be readable, which can fail transiently
 * right after a game update. A manual pass lets the player retry once the page
 * settles and stores the result so the banner stays collapsed afterwards.
 */
(() => {
  if (globalThis.PCTBuild) return;

  const STORE = 'pctVerifiedBuildV1';
  /* 适配项一旦增减就递增，旧结论自动失效（例如 3.8.4 新增「出没数据」） */
  const SCHEMA = 2;
  let verified = null;      // {bundle, version, modules:{version,structure}, reasons:{...}, at}
  let busy = false;

  /* The page loads /bundle/app.<hash>.js. Everything else about the build
   * (version string, map layout) is derived from it or from the live game. */
  function nameOf(url) {
    try {
      const m = new URL(url, location.href).pathname.match(/\/bundle\/(app\.[a-f0-9]+\.js)$/i);
      return m ? m[1] : '';
    } catch (e) { return ''; }
  }

  function bundleSeen() {
    const pick = list => {
      for (let i = list.length - 1; i >= 0; i--) {
        const n = nameOf(list[i]);
        if (n) return n;
      }
      return '';
    };
    const sources = [...document.scripts].map(s => s.src).filter(Boolean);
    const loaded = (globalThis.performance?.getEntriesByType?.('resource') || [])
      .filter(e => e.initiatorType === 'script').map(e => e.name);
    return pick(sources) || pick(loaded);
  }

  /* Read the already-downloaded bundle out of the HTTP cache. No new request is
   * issued: cache:'only-if-cached' fails instead of hitting the network. */
  async function cachedSource(bundle) {
    try {
      const url = new URL('/bundle/' + bundle, location.origin);
      const res = await fetch(url, { cache: 'only-if-cached', mode: 'same-origin', redirect: 'error' });
      if (res.ok) return await res.text();
    } catch (e) { /* cache miss */ }
    return '';
  }

  function versionIn(source) {
    const m = source.match(/VERSION\s*[:=]\s*["']([\d.]+)["']/);
    return m ? m[1] : '';
  }

  /* 键顺序无关的规范序列化，避免 JSON 字段顺序差异造成假报警 */
  function canon(v) {
    if (Array.isArray(v)) return "[" + v.map(canon).join(",") + "]";
    if (v && typeof v === "object") {
      return "{" + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ":" + canon(v[k]); }).join(",") + "}";
    }
    return JSON.stringify(v);
  }
  /* 把游戏当前数据指纹与内置快照逐条比对 */
  function compareDigest(live, want) {
    if (!want) return { ok: null, reason: "未内置数据指纹" };
    const miss = [], extra = [], changed = [];
    for (const k of Object.keys(want.habitats || {})) {
      if (!(k in (live.habitats || {}))) miss.push(k);
      else if (live.habitats[k] !== want.habitats[k]) changed.push(k);
    }
    for (const k of Object.keys(live.habitats || {})) if (!(k in (want.habitats || {}))) extra.push(k);
    const kindMiss = [], kindChanged = [];
    for (const k of Object.keys(want.phenKinds || {})) {
      if (!((live.phenKinds || {})[k])) kindMiss.push(k);
      else if (live.phenKinds[k] !== want.phenKinds[k]) kindChanged.push(k);
    }
    const cSame = live.climates == null ? true : (canon(live.climates) === canon(want.climates));
    const constDiff = [];
    for (const k of Object.keys(want.constants || {})) {
      if (canon(live.constants[k]) !== canon(want.constants[k])) constDiff.push(k);
    }
    /* 游戏运行时会给 HABITATS 追加动态区域，这类「多出来」的 key 不算数据变更 */
    const ok = !miss.length && !changed.length && !kindMiss.length && !kindChanged.length && cSame && !constDiff.length;
    const bits = [];
    if (changed.length) bits.push("出没池改动 " + changed.length + " 处（游戏 " + ((live.counts && live.counts.habitats) || "?") + " 项 / 快照 " + Object.keys(want.habitats || {}).length + " 项）" + (changed.length ? "：" + changed.slice(0, 3).join("、") : ""));
    if (miss.length) bits.push("游戏缺少 " + miss.length + " 项");
    if (miss.length) bits.push("游戏缺少 " + miss.length + " 项");
    if (extra.length && (changed.length || miss.length)) bits.push("运行时动态新增 " + extra.length + " 项");
    if (kindChanged.length) bits.push("现象池改动：" + kindChanged.join("/"));
    if (kindMiss.length) bits.push("现象池缺少：" + kindMiss.join("/"));
    if (!cSame) bits.push("气候表变化");
    if (live.climates == null) bits.push("气候表未读到");
    if (constDiff.length) bits.push("参数变化：" + constDiff.join("/"));
    return { ok: ok, reason: ok ? "" : bits.join("、"), changed: changed, miss: miss, extra: extra };
  }
  async function verify() {
    if (busy) return { error: '正在校验，请稍候。' };
    busy = true;
    try {
      const bundle = bundleSeen();
      if (!bundle) return { error: '等待游戏脚本载入后再适配。' };

      const source = await cachedSource(bundle);
      if (!source) return { error: '浏览器缓存中未读到游戏脚本，请刷新游戏后再试。' };
      if (bundleSeen() !== bundle) return { error: '游戏构建已切换，请重新适配。' };

      const D = PCSP.D;
      const gameVersion = versionIn(source);
      /* 0.6.2 and 0.6.231 describe the same series; a trailing build digit is
       * not a data break. Exact equality only decides whether the banner clears. */
      const versionOk = !gameVersion || gameVersion === D.version
        || gameVersion.startsWith(D.version) || D.version.startsWith(gameVersion);
      const versionReason = versionOk ? '' : '游戏 ' + gameVersion + '，数据表 ' + D.version;

      /* Structure is checked against the live game, which is the same source the
       * predictors use — a static parse of the bundle could disagree with what
       * the page actually runs. */
      let structureOk = false, structureReason = '';
      try {
        await PCTLive.refresh();
        const compat = PCTLive.compat();
        structureOk = compat.level !== 'error';
        structureReason = compat.level === 'error' ? compat.message : '';
      } catch (e) {
        structureReason = e.message || String(e);
      }

      let dataOk = null, dataReason = "";
      try {
        const liveDigest = await PCTLive.digest();
        const cmp = compareDigest(liveDigest, globalThis.PCT_DATA_DIGEST);
        dataOk = cmp.ok;
        dataReason = cmp.reason || "";
      } catch (e) { dataReason = "数据比对失败：" + (e.message || e); }
      const result = {
        schema: SCHEMA,
        bundle,
        version: gameVersion || D.version,
        modules: { version: versionOk, structure: structureOk, data: dataOk },
        reasons: { version: versionReason, structure: structureReason, data: dataReason },
        at: Date.now()
      };
      verified = result;
      try { await chrome.storage.local.set({ [STORE]: result }); } catch (e) { /* not fatal */ }
      return result;
    } finally {
      busy = false;
    }
  }

  /* Panel-facing summary. `checked` means this exact bundle has been through 适配. */
  function status() {
    const bundle = bundleSeen();
    const D = globalThis.PCSP?.D;
    const checked = !!verified && verified.bundle === bundle;
    const remaining = [];
    if (!checked) {
      remaining.push('版本', '地图结构', '出没数据');
    } else {
      if (!verified.modules.version) remaining.push('版本');
      if (!verified.modules.structure) remaining.push('地图结构');
      if (!verified.modules.data) remaining.push('出没数据');
    }
    return {
      bundle,
      dataVersion: D ? D.version : '',
      checked,
      remaining,
      reasons: checked ? verified.reasons : {},
      busy
    };
  }

  async function load() {
    try {
      const v = await chrome.storage.local.get(STORE);
      const got = v[STORE] || null;
      if (got && got.schema === SCHEMA) verified = got;
      else if (got) {
        /* 旧版本存下的结论缺少新适配项，直接作废让玩家重新适配 */
        verified = null;
        try { await chrome.storage.local.remove(STORE); } catch (e) {}
      } else verified = null;
    } catch (e) { verified = null; }
  }
  const ready = load();
  /* 没有结论（或结论刚失效）时自动跑一次适配，避免玩家还要手动点 */
  ready.then(async function () {
    const key = 'spiderRoadPredictEnabled';
    const settings = await chrome.storage.local.get(key).catch(() => ({}));
    if (settings[key] !== true || verified || busy) return;
    verify().catch(function () {});
  });

  globalThis.PCTBuild = {
    ready,
    bundleSeen,
    verify,
  compareDigest,
    status,
    /* used by tests */
    _versionIn: versionIn
  };
})();
