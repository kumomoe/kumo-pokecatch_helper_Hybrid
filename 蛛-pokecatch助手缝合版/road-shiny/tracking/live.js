/* Real-time snapshot provider.
 *
 * Asks the MAIN-world bridge for a read-only copy of the native save, keeps the
 * capture-validation matrix complete, and exposes the two predictors the panel
 * needs. There is no timer and no game control here: every read is driven by the
 * panel refresh or an explicit 刷新.
 */
(() => {
  if (globalThis.PCTLive) return;

  /* Stamped into every compatibility message so a pasted error always names the
   * build that produced it. Keep in sync with manifest.json and the panel footer. */
  const BUILD = '10.10.2';

  /* ---------- RPC to the MAIN world ---------- */
  const pending = new Map();
  let seq = 0;

  document.addEventListener('spider-road-result', e => {
    let r;
    try { r = JSON.parse(String(e.detail)); } catch { return; }
    const done = r && typeof r.rid === 'string' ? pending.get(r.rid) : null;
    if (!done) return;
    pending.delete(r.rid);
    done(r);
  });

  function rpc(req) {
    return new Promise((resolve, reject) => {
      const rid = 'slots-' + Date.now().toString(36) + '-' + (++seq);
      const timer = setTimeout(() => {
        pending.delete(rid);
        reject(Error('游戏接口未回应，请刷新游戏网页后重试'));
      }, 6000);
      pending.set(rid, r => {
        clearTimeout(timer);
        if (r.ok) resolve(r.data || {});
        else reject(Error(r.text || '游戏拒绝读取'));
      });
      document.dispatchEvent(new CustomEvent('spider-road-request', { detail: JSON.stringify({ ...req, rid }) }));
    });
  }

  /* ---------- armed per-frame watcher (MAIN world) ----------
   * road-live.js 的 rAF 观察器在到点那一帧派发 spider-road-fire；这里把它转给
   * 自动切换层注册的回调。fire 回调只保留一个，重复 arm 会被观察器自己顶掉。 */
  let fireHandler = null;
  document.addEventListener('spider-road-fire', e => {
    let d;
    try { d = JSON.parse(String(e.detail)); } catch { return; }
    if (d && d.ok && fireHandler) { const h = fireHandler; fireHandler = null; try { h(d); } catch (e2) { /* ignore */ } }
  });
  async function armWatch(entryK, ch, onFire) {
    fireHandler = typeof onFire === 'function' ? onFire : null;
    try {
      const r = await rpc({ cmd: 'arm', entryK, ch: ch == null ? null : Number(ch) });
      if (!r || r.ok !== true) fireHandler = null;
      return r;
    } catch (e) {
      fireHandler = null;
      throw e;
    }
  }
  async function disarmWatch() {
    fireHandler = null;
    try { await rpc({ cmd: 'disarm' }); } catch (e) { /* 桥没就绪时无需清理 */ }
  }

  /* ---------- version / structure compatibility ----------
   * The version string alone is not a data break: a patch can bump VERSION while
   * the map, the chapter order and the per-chapter wild-route counts stay the
   * same. What the shiny-slot arithmetic indexes into is the flattened order of
   * wild routes, so that is what we compare — per-chapter route counts plus the
   * route names, position by position.
   *
   * A table that is a strict prefix of the live map is still usable: new content
   * appended behind the last known route cannot shift any existing index. */
  function expectedStructure() {
    const D = PCSP.D;
    return {
      chapters: D.chapters.length,
      /* The table keeps only wild-route steps, tagged with the route index. */
      routeSteps: D.chapters.map(ch => (ch.steps || []).filter(s => typeof s.route === 'number').length),
      routeNames: D.routes.map(r => String(r.name)),
      regions: D.regions.map(r => r.key)
    };
  }

  function checkCompat(structure) {
    const D = PCSP.D;
    const want = expectedStructure();
    if (!structure) {
      return { level: 'error', message: '[' + BUILD + '] 游戏没有返回版本信息。请刷新游戏网页后再打开助手。' };
    }
    const liveCounts = Array.isArray(structure.routeSteps) ? structure.routeSteps : [];
    const liveNames = Array.isArray(structure.routeNames) ? structure.routeNames : [];
    const problems = [];

    /* Every chapter the table knows must still hold the same number of wild routes. */
    if (liveCounts.length < want.chapters) {
      problems.push('游戏只有 ' + liveCounts.length + ' 章，少于数据表的 ' + want.chapters + ' 章');
    } else {
      const bad = [];
      for (let i = 0; i < want.chapters; i++) {
        if (liveCounts[i] !== want.routeSteps[i]) bad.push('第 ' + (i + 1) + ' 章 ' + liveCounts[i] + '/' + want.routeSteps[i]);
      }
      if (bad.length) {
        problems.push('野外路线数不一致：' + bad.slice(0, 3).join('，') + (bad.length > 3 ? ' 等 ' + bad.length + ' 章' : ''));
      }
    }

    /* The table's order is the game's own flattened order, so names must line up too. */
    if (liveNames.length < want.routeNames.length) {
      problems.push('游戏只返回 ' + liveNames.length + ' 条野外路线，少于数据表的 ' + want.routeNames.length + ' 条');
    } else if (!problems.length) {
      const bad = [];
      for (let i = 0; i < want.routeNames.length; i++) {
        if (liveNames[i] !== want.routeNames[i]) {
          bad.push('第 ' + (i + 1) + ' 条「' + (liveNames[i] || '空') + '」/「' + want.routeNames[i] + '」');
        }
      }
      if (bad.length) {
        problems.push('路线名称对不上：' + bad.slice(0, 2).join('，') + (bad.length > 2 ? ' 等 ' + bad.length + ' 条' : ''));
      }
    }

    if (problems.length) {
      return {
        level: 'error',
        message: '[' + BUILD + '] 游戏 ' + structure.version + ' 的地图结构与数据表 ' + D.version + ' 不一致（' + problems.join('；')
          + '）。闪位序号会整体错位，已停止预测。需要重新生成数据表后再使用。'
      };
    }

    /* Everything the table describes still lines up; anything beyond it is new content. */
    const extraChapters = Math.max(0, liveCounts.length - want.chapters);
    const extraRoutes = Math.max(0, liveNames.length - want.routeNames.length);
    const extraRegions = (structure.regions || []).filter(k => !D.regions.some(r => r.key === k));
    if (!extraChapters && !extraRoutes && !extraRegions.length && structure.version === D.version) {
      return { level: 'ok', message: '' };
    }
    const bits = ['[' + BUILD + '] 游戏已是 ' + structure.version + '，数据表按 ' + D.version + ' 生成。'];
    bits.push('已核对原有 ' + want.chapters + ' 章 / ' + want.routeNames.length + ' 条野外路线逐条对齐，'
      + D.regions.length + ' 个地区（' + want.regions.join('/') + '）的闪位预测仍然有效。');
    if (extraChapters || extraRoutes || extraRegions.length) {
      bits.push('游戏多出'
        + (extraRegions.length ? '地区 ' + extraRegions.join('/') + '、' : '')
        + extraChapters + ' 章' + (extraRoutes ? '（' + extraRoutes + ' 条野外路线）' : '')
        + '，这部分数据表没有：闪位候选不包含它；但闪位序列按全局野外序号计算，跨地区仍然有效。');
    }
    bits.push('候选的物种与概率仍取自 ' + D.version + ' 的数据表，若新版本改动过原有路线的出没池或栖息地轮换，结果会偏。');
    return { level: 'warn', message: bits.join('') };
  }

  /* ---------- state ---------- */
  let data = null, error = '', rev = 0, lastAt = 0, lastTry = 0, inflight = null;
  let compat = { level: 'ok', message: '' };
  let cfg = { bonus: 'double', region: 'all' };
  let knownTargets = [];

  function opts() { return { bonus: cfg.bonus, region: cfg.region, rev }; }
  function configure(patch) { if (patch) cfg = { ...cfg, ...patch }; return cfg; }

  /* 32-bit fingerprint of the per-route environment table. Any change to phase,
   * season, weather, tide or region unlock invalidates the cached candidate list. */
  function fingerprint(rows) {
    let h = 2166136261;
    for (const c of rows || []) {
      const s = c.phase + c.season + (c.weather || '') + c.tide + (c.open ? 1 : 0);
      for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
      h ^= 59; h = Math.imul(h, 16777619);
    }
    return (h >>> 0);
  }

  function candidateRows(snapshot) {
    try { return PCTNextSlot.read(snapshot, opts())?.rows || []; } catch { return []; }
  }
  function candidateIds(snapshot) {
    return Array.from(new Set(candidateRows(snapshot).map(r => r.id)));
  }

  /* Species the candidate list needs, but whose duplicate/eligible pair the game
   * has not answered for yet. Undefined is not the same as false: an unasked
   * species must never be reported as "预计能捕获". */
  function missingChecks(snapshot) {
    const cap = snapshot.capture;
    if (!cap) return candidateIds(snapshot);
    const out = [];
    for (const row of candidateRows(snapshot)) {
      const reg = PCSP.D.chapters[row.ch].region;
      if (typeof cap.duplicates?.[reg]?.[row.id] !== 'boolean' ||
          typeof cap.eligible?.[reg]?.[row.id] !== 'boolean') out.push(row.id);
    }
    return Array.from(new Set(out));
  }

  /* Round 1 uses the species set we already know about; the reply names the
   * candidates for that exact save state, so round 2 requests the whole batch.
   * If a species is still unanswered after being explicitly requested, that is a
   * real failure and is surfaced instead of retried forever. */
  /* 请求过的物种只增不减：一次读取飞行中如果搜索又加了新物种，旧读取结束时
   * 不能拿它自己那份旧列表覆盖掉，否则搜索物种会永久丢失（结果就是
   * “捕获校验数据未齐，请刷新助手重试”）。 */
  function addTargets(ids) {
    const add = (Array.isArray(ids) ? ids : [])
      .map(Number)
      .filter(id => Number.isSafeInteger(id) && id > 0);
    if (!add.length) return knownTargets;
    const have = new Set(knownTargets.map(Number));
    const merged = knownTargets.slice();
    for (const id of add) if (!have.has(id)) { have.add(id); merged.push(id); }
    knownTargets = merged;
    return knownTargets;
  }

  async function performRead() {
    lastTry = Date.now();
    let targets = knownTargets;
    let account = null;
    for (let round = 0; round < 3; round++) {
      const r = await rpc({ cmd: 'read', full: true, targets });
      if (!r || !r.live || !r.save) throw Error('游戏接口未返回完整的实时状态，请刷新游戏网页');
      if (account && r.live.account !== account) throw Error('账号已切换，请重新读取');
      account = r.live.account;
      compat = checkCompat(r.structure);
      if (compat.level === 'error') throw Error(compat.message);
      data = r;
      lastAt = Date.now();
      error = '';
      rev = fingerprint(r.contexts);

      const need = missingChecks(r);
      if (!need.length) { r.captureCheckError = ''; addTargets(targets); return r; }
      if (round === 2 || need.every(id => targets.includes(id))) {
        r.captureCheckError = '捕获校验数据不完整，请确认只启用一个旅伴版本，并刷新游戏网页后重试';
        addTargets(targets);
        return r;
      }
      addTargets(candidateIds(r));
      targets = knownTargets;
    }
    return data;
  }

  function ensure(options = {}) {
    if (inflight) return inflight;
    if (data && !error && Date.now() - lastAt < (options.maxAge ?? 1500)) return Promise.resolve(data);
    if (error && Date.now() - lastTry < 2500) return Promise.reject(Error(error));
    inflight = performRead()
      .catch(e => { error = e.message || String(e); throw Error(error); })
      .finally(() => { inflight = null; });
    return inflight;
  }

  /* Search can target a species that is not in the nearest-slot candidate list.
   * Ask the MAIN bridge for its duplicate/eligible pair before predicting capture. */
  async function ensureTargets(ids) {
    /* 先登记，再等飞行中的读取结束；结束后再登记一次——那个读取可能是带旧
       列表发出的，不能让它把这次搜索的物种抹掉。 */
    addTargets(ids);
    if (inflight) { try { await inflight; } catch (e) { /* read again below */ } }
    addTargets(ids);
    return ensure({ maxAge: -1 });
  }

  /* ---------- public ---------- */
  const live = () => data?.live || null;
  const save = () => data?.save || null;
  const version = () => data?.version || '';
  const lastError = () => error;

  /* 闪光树果现状：倍率只由 starf-berry 决定，用了会让整条序列重算 */
  function shinyInfo() {
    if (!data) return null;
    const s = data.save, now = data.live.now;
    const b = s.buffs && s.buffs.shiny;
    const active = !!(b && b.until > now);
    let rateNow = 1 / 2048;
    try { rateNow = PCSP.rate(s, 0, "auto", now); } catch (e) {}
    return {
      active: active,
      key: active ? String(b.key || "") : "",
      until: active ? b.until : 0,
      rateNow: rateNow,
      rateWith: active ? rateNow : Math.min(1, rateNow * 2)
    };
  }
  const BERRY_ZH = {
    "razz-berry": "蔓莓果", "golden-razz-berry": "金色蔓莓果", "cheri-berry": "樱子果",
    "bluk-berry": "墨莓果", "nanab-berry": "蕉香果", "enigma-berry": "谜芝果",
    "pinap-berry": "凤梨果", "lansat-berry": "龙睛果", "starf-berry": "星桃果",
    "rowap-berry": "利木果", "pomeg-berry": "石榴果"
  };
  const FAMILY_ZH = { rare: "稀有", dex: "图鉴", shiny: "闪光", capture: "捕获", xp: "经验", money: "金钱", roam: "游走", horde: "群战" };
  /* 当前生效中的树果（按族） */
  function buffs(snap) {
    const d = snap || data;
    if (!d) return [];
    const B = d.save && d.save.buffs || {};
    const now = (d.live && d.live.now) || Date.now();
    const out = [];
    for (const fam of Object.keys(B)) {
      const b = B[fam];
      if (!b || !(b.until > now) || !b.key) continue;
      out.push({ family: fam, label: FAMILY_ZH[fam] || fam, key: b.key, name: BERRY_ZH[b.key] || b.key, left: Math.max(0, Math.round((b.until - now) / 60000)) });
    }
    return out;
  }
  /* 稀有果三选一：游戏里 rare 族互斥，同一时刻只能生效一个，按目标稀有度档挑：
   *   common   → 樱子果（only:common，把其它档归零，等于只留常见）
   *   uncommon → 墨莓果 ×2
   *   rare     → 蕉香果 ×2
   * tier 读不到就不猜（返回空），避免拿错档的果子去改池子。*/
  const RARE_BERRY_BY_TIER = { common: 'cheri-berry', uncommon: 'bluk-berry', rare: 'nanab-berry' };
  /* 哪些树果能提高这只精灵在当前地区的出现权重（snap 可注入，便于测试） */
  function berryHintsFor(id, regKey, snap) {
    const d = snap || data;
    if (!d) return [];
    const B = (PCSP.D && PCSP.D.buffBerries) || {};
    const sp = d.capture && d.capture.species && d.capture.species[id];
    const tier = sp && sp.tier;
    const buffs = (d.save && d.save.buffs) || {};
    const now = (d.live && d.live.now) || Date.now();
    const on = fam => !!(buffs[fam] && buffs[fam].until > now);
    /* 稀有果族互斥，但“已生效”不等于“已对齐”：如果生效的是另一颗稀有果，
     * 仍然推荐目标档那颗——喂下去会把现有那颗覆盖掉（游戏同族只保留最后吃的）。*/
    if (!tier) return [];
    const rb = buffs.rare;
    const activeKey = rb && rb.until > now && rb.key ? String(rb.key) : '';
    const key = RARE_BERRY_BY_TIER[tier];
    const e = key && B[key];
    if (!e) return [];
    /* 已经吃着自己推荐的这颗，就不用再重复吃 */
    if (activeKey === key) return [];
    const hint = { key, name: BERRY_ZH[key] || key, family: 'rare', tier, mult: e.mult || 1 };
    if (e.only) hint.only = e.only;
    if (activeKey) { hint.replace = activeKey; hint.replaceName = BERRY_ZH[activeKey] || activeKey; }
    return [hint];
  }
  /* 图鉴果（谜芝）只提高未捕获物种的权重，不属于「出现率档」，单独给面板提示；
   * 它不进推荐喂食通道：追踪中喂下去会改变闪位物种预测。*/
  function dexHintFor(id, regKey, snap) {
    const d = snap || data;
    if (!d) return null;
    const B = (PCSP.D && PCSP.D.buffBerries) || {};
    const e = B["enigma-berry"];
    if (!e) return null;
    const buffs = (d.save && d.save.buffs) || {};
    const now = (d.live && d.live.now) || Date.now();
    if (buffs.dex && buffs.dex.until > now) return null;
    const dex = d.save && d.save.dex;
    const caughtHere = !!(regKey && dex && dex[id] && dex[id].regs && dex[id].regs[regKey]);
    if (caughtHere) return null;
    return { key: "enigma-berry", name: BERRY_ZH["enigma-berry"] || "enigma-berry", mult: e.mult || 3 };
  }
  /* 稀有果对照：只统计「预计能捕获」的候选，并只输出与当前的差异 */
  const ALT_LIMIT = 12;
  function altBerries(next, snap) {
    const d = snap || data;
    if (!d || !d.save) return null;
    const B = (PCSP.D && PCSP.D.buffBerries) || {};
    const b = d.save.buffs && d.save.buffs.rare;
    /* 没吃稀有果时也做对照，基准是「不用稀有果」 */
    const activeKey = (b && b.until > d.live.now && B[b.key]) ? b.key : null;
    const now = d.live.now;
    const mk = key => {
      const buffs = { ...(d.save.buffs || {}) };
      if (key === "none") delete buffs.rare;
      else buffs.rare = { key: key, until: now + 3600e3 };
      return { ...d, save: { ...d.save, buffs: buffs } };
    };
    const TIER_ZH = { common: "常见", uncommon: "少见", rare: "稀有" };
    const nameOf = key => {
      const e = B[key] || {};
      const scope = e.only ? ("只留" + (TIER_ZH[e.only] || e.only))
        : (e.tier ? (TIER_ZH[e.tier] || e.tier) : "");
      return (BERRY_ZH[key] || key) + (e.mult > 1 ? " ×" + e.mult : "") + (scope ? " · " + scope : "");
    };
    const keys = [];
    if (activeKey) keys.push(activeKey);
    for (const k of ["none", "bluk-berry", "nanab-berry", "cheri-berry"]) if (!keys.includes(k)) keys.push(k);

    /* 只保留预计能捕获的 */
    const catchable = snapRows => {
      const out = new Map();
      for (const r of snapRows) {
        let cap = null;
        try { cap = PCTCapture.predict(d, r.id, r.k, PCSP.D.chapters[r.ch].region); } catch (e) { cap = null; }
        if (cap && cap.status === 'success') out.set(r.id, r);
      }
      return out;
    };

    const groups = [];
    for (const key of keys) {
      if (key !== "none" && !B[key]) continue;
      let rows = [];
      try {
        const r = PCTNextSlot.calculate(mk(key), { ...opts(), rev: rev + "#alt-" + key });
        rows = r.rows || [];
      } catch (e) { rows = []; }
      const map = catchable(rows);
      groups.push({
        key: key,
        name: key === "none" ? "不用稀有果" : nameOf(key),
        current: key === (activeKey || "none"),
        total: map.size,
        map: map,
        sig: map.size + "|" + [...map.keys()].sort((x, y) => x - y).join(",")
      });
    }

    const currentGroup = groups.find(g => g.current);
    const seen = new Set();
    const kept = [];
    for (const g of groups) {
      if (g.current) {
        kept.push({ key: g.key, name: g.name, current: true, total: g.total, added: [], removed: [], addedCount: 0, removedCount: 0 });
        seen.add(g.sig);
        continue;
      }
      if (currentGroup && g.sig === currentGroup.sig) continue;
      if (seen.has(g.sig)) continue;
      seen.add(g.sig);
      const added = [], removed = [];
      for (const [id, r] of g.map) if (!currentGroup || !currentGroup.map.has(id)) added.push(r.name);
      if (currentGroup) for (const [id, r] of currentGroup.map) if (!g.map.has(id)) removed.push(r.name);
      kept.push({
        key: g.key, name: g.name, current: false, total: g.total,
        addedCount: added.length, removedCount: removed.length,
        added: added.slice(0, ALT_LIMIT), removed: removed.slice(0, ALT_LIMIT)
      });
    }
    return kept.length > 1 ? kept : null;
  }
  /* 取游戏当前的数据指纹（出没池 / 气候 / 关键参数） */
  function digest() { return rpc({ cmd: "digest" }); }
  /* 原始节点快照（含助手不认识的字段 / 临时节点类型），只读 */
  function nodesDump() { return rpc({ cmd: 'nodes' }); }
  /* 校准样本：记录 K / 地点 / 预测 / 实际，攒够后可反推抽签参数 */
  const SAMPLE_KEY = "pctSamplesV1";
  async function addSample(rec) {
    let list = [];
    try { const v = await chrome.storage.local.get(SAMPLE_KEY); list = v[SAMPLE_KEY] || []; } catch (e) { list = []; }
    list.push({ ...rec, at: Date.now() });
    if (list.length > 50) list = list.slice(-50);
    await chrome.storage.local.set({ [SAMPLE_KEY]: list });
    return list.length;
  }
  async function listSamples() {
    try { const v = await chrome.storage.local.get(SAMPLE_KEY); return v[SAMPLE_KEY] || []; } catch (e) { return []; }
  }
  function nextSlotDouble() {
    if (!data) return null;
    const before = cfg;
    configure({ bonus: 'double' });
    try {
      const next = PCTNextSlot.read(data, opts());
      if (!next) return null;
      return { status: next.status, k: next.k, start: next.start, distance: next.distance, mode: next.mode, bonus: 'double' };
    } catch (e) { return null; } finally { cfg = before; }
  }
  function nextSlot(patch) {
    const before = cfg;
    configure(patch);
    const restore = () => { if (patch && patch.transient) cfg = before; };
    if (!data) { restore(); return null; }
    const next = PCTNextSlot.read(data, opts());
    if (!next) { restore(); return null; }
    const note = data.captureCheckError || '';
    const rows = (next.rows || []).map(r => {
      const capture = PCTCapture.predict(data, r.id, r.k, PCSP.D.chapters[r.ch].region);
      return {
        ...r,
        kindLabel: r.kind ? (PCSP.D.phenomLabels?.[r.kind] || '') : '',
        capture: capture.status === 'unknown' && note ? { ...capture, label: note } : capture,
        berryHints: berryHintsFor(r.id, PCSP.D.chapters[r.ch].region),
        dexHint: dexHintFor(r.id, PCSP.D.chapters[r.ch].region),
        /* 换成金色蔓莓果能不能救回来 */
        captureGold: (function () {
          try {
            const alt = PCTCapture.predict(data, r.id, r.k, PCSP.D.chapters[r.ch].region, 1.5);
            return alt && alt.status === 'success' && capture.status !== 'success' ? alt : null;
          } catch (e) { return null; }
        })()
      };
    });
    const out = { ...next, rows, bonus: cfg.bonus, captureCheckError: note, altBerries: altBerries(next) };
    restore();
    return out;
  }

  /* Every wild shiny the save still holds carries the counter it was generated
   * at. 1/512 is the loosest tier, so `hash(wild, wk) < 1/512` is a necessary
   * condition for any wild shiny regardless of the bonus that was active. If a
   * stored wk fails it, no bonus combination could have produced that shiny and
   * the predictors are working from the wrong formula. */
  function hashCheck(snapshot) {
    const snap = snapshot || data;
    const list = (snap && snap.shinyWk) || [];
    if (!snap || !snap.save || !list.length) return { total: list.length, pass: 0, verified: false, fail: [] };
    const rate = 1 / 512, fail = [];
    for (const m of list) {
      let r;
      try { r = PCSP.fixed(snap.save, 'wild', m.wk); } catch (e) { continue; }
      if (!(r < rate)) fail.push({ id: m.id, wk: m.wk, r });
    }
    return { total: list.length, pass: list.length - fail.length, verified: fail.length === 0, fail: fail.slice(0, 8) };
  }

  globalThis.PCTLive = {
    build: BUILD,
    ensure,
    ensureTargets,
    refresh: () => ensure({ maxAge: -1 }),
    configure,
    live, readLive: () => rpc({cmd: 'live'}), save, version, lastError,
    enterChapter: args => rpc({cmd:'enter-exact', ...args}),
    prepareEmptyTeam: account => rpc({cmd:'prepare-empty-team',account}),
    inspectTrial: () => rpc({cmd:'inspect-trial'}),
    cancelTrial: () => rpc({cmd:'cancel-trial'}),
    routeContext: (route, chapter) => rpc({cmd:'route-context',route,chapter}),
    compat: () => compat,
    checkCompat,
    hashCheck,
    nextSlot,
    nextSlotDouble,
    shinyInfo,
    armWatch, disarmWatch,
    digest,
    nodesDump,
    addSample,
    listSamples,
    buffs,
    altBerries,
    berryHintsFor,
    dexHintFor,
    get data() { return data; }
  };
})();
