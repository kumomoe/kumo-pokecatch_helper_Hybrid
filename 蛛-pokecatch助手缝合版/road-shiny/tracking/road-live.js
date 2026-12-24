/* Read game snapshots and request the native chapter action at an exact encounter count. */
(function (root) {
  'use strict';
  if (root.PCTravMain) return;
  var encode = JSON.stringify, decode = JSON.parse;
  function copy(v) { return v == null ? v : decode(encode(v)); }

  function ctx() {
    var ns = root.__SPIDER_ROAD_NS__ || null;
    var g = root.__SPIDER_ROAD_GAME__ ? root.__SPIDER_ROAD_GAME__() : null;
    var s = g && g.S;
    if (!ns || !g || !s || !s.trainer || s.trainer.id == null || s.trainer.since == null) {
      throw Error('游戏接口或训练家存档尚未就绪，请刷新游戏并加载存档');
    }
    var a = s.adv;
    if (!a || !Array.isArray(a.nodes)) throw Error('冒险节点尚未加载');
    var n = Number.isFinite(s.wildN) ? s.wildN : Math.max(0, Math.floor(+s.stats?.battles || 0));
    if (!Number.isSafeInteger(n) || n < 0) throw Error('野外序号异常');
    return {
      ns: ns, g: g, s: s, a: a, n: n,
      account: String(s.trainer.since) + ':' + String(s.trainer.id),
      now: typeof g.now === 'function' ? g.now() : Date.now()
    };
  }

  /* Regions come from the game: a hardcoded list silently drops any region
   * added later (kalos), which then never gets a duplicate/eligible entry. */
  function regionKeys(c) {
    var r = (c.ns.STORY.REGIONS || []).filter(function (x) { return !!x.key; }).map(function (x) { return x.key; });
    return r.length ? r : ['kanto', 'johto', 'hoenn', 'sinnoh', 'unova'];
  }

  function phase(c, ch) {
    var d = c.ns.DAYTIME, chapter = c.ns.STORY.CHAPTERS[ch];
    if (d && d.forced) return d.forced;
    if (chapter.day && !(c.a.unlocked > ch)) return 'day';
    if (d && d.indexAt && d.PHASES) return d.PHASES[d.indexAt(new Date(c.now))].key;
    return d && d.phase ? d.phase().key : 'day';
  }

  /* Cheap fingerprint of the state the predictor depends on. */
  function proof(c) {
    var keys = regionKeys(c);
    var dex = 0;
    Object.keys(c.s.dex || {}).forEach(function (k) {
      var regs = c.s.dex[k]?.regs || {}, mask = 0;
      keys.forEach(function (r, i) { if (regs[r]) mask |= 1 << i; });
      dex = (dex + Math.imul(+k + 1, 31 + mask)) >>> 0;
    });
    return encode([c.account, dex, c.s.buffs || {}, c.s.adv.gifts || {},
      ['rare', 'dex', 'shiny'].map(function (k) { return c.g.buffMult(k); })]);
  }

  function chapterAction(c, ch) {
    const screen = c.ns.Screens?.adventure;
    const method = c.a.chapter === ch ? 'restartChapter' : 'goChapter';
    return typeof screen?.[method] === 'function' ? () => screen[method](ch) : null;
  }

  function routeContext(c, index, chapter) {
    if (!Number.isSafeInteger(index) || index < 0 || !Number.isSafeInteger(chapter) || chapter < 0) return null;
    const story = c.ns.STORY;
    const steps = story.CHAPTERS[chapter]?.steps?.filter(node => node.kind === 'route');
    if (!steps) return null;
    let offset = 0;
    for (let ch = 0; ch < chapter; ch++) {
      offset += story.CHAPTERS[ch].steps.filter(node => node.kind === 'route').length;
    }
    const i = index - offset, route = steps[i];
    if (!route) return null;
    const node = {...route, ch:chapter, lv:route.lv || story.routeBand(chapter, i, steps.length)};
    return {
      name: String(route.name ?? ''),
      phase: phase(c, chapter),
      season: c.ns.DAYTIME.season().key,
      tide: story.lowTide() ? 'low' : 'high',
      weather: c.ns.WEATHER.current(node) || null,
      open: !!story.regionOf(chapter)?.open
    };
  }

  function sameEnvironment(current, expected) {
    return !!(current?.open && expected &&
      ['phase','season','weather','tide'].every(key => current[key] === expected[key]));
  }

  function checkGeneratedPath(c, req, context) {
    const nodes = c.a.nodes.filter(node => node?.type === 'wild').slice(0, req.patch);
    if (nodes.length !== req.patch) return '特殊节点改变了普通草丛数量';
    if (nodes.some(node => node.phenom || node.roamer || node.event || node.way)) {
      return '目标草丛前出现特殊遇怪';
    }
    const target = nodes[nodes.length - 1];
    if (target.name !== context.name) return '实际草丛不在计划路线';
    if ((c.ns.WEATHER.current(target) || null) !== context.weather) return '实际草丛的天气已变化';
    return '';
  }

  const TRIAL_KEY = 'spiderRoadTrialTeamV1';
  let trial = null;

  function writeTrialBackup(saved) {
    root.sessionStorage.setItem(TRIAL_KEY, encode(saved));
  }

  function readTrialBackup() {
    try { return decode(root.sessionStorage.getItem(TRIAL_KEY) || 'null'); }
    catch { return null; }
  }

  function restoreTrial(c) {
    const saved = trial || readTrialBackup();
    if (!saved) return false;
    const sets = c.s.teamSets;
    const sameSave = c.account === saved.account && (c.s.link?.side || null) === saved.side;
    if (!sameSave || (sets && (sets.on !== 4 || c.s.team?.length || c.s.road?.length))) {
      trial = null;
      root.sessionStorage.removeItem(TRIAL_KEY);
      return false;
    }
    if (!sets) return false;
    const previous = saved.original;
    const preset = Number.isInteger(previous) && previous >= 0 && previous < 4 ? sets.list[previous] : null;
    const isOriginalTeam = members => Array.isArray(members) && members.length === saved.team.length &&
      members.every((uid, index) => uid === saved.team[index]);
    if (isOriginalTeam(preset)) {
      const button = root.document.querySelector('#team-sets button[data-set="' + previous + '"]');
      if (button && !button.disabled) {
        try { button.click(); } catch {}
      }
    }
    // An unsaved lineup or a missing button still needs the exact pre-trial lineup restored.
    if (!isOriginalTeam(c.s.team)) c.s.team = saved.team.slice();
    c.s.road = saved.road == null ? null : saved.road.slice();
    sets.on = previous;
    if (previous === 4) sets.list[4] = saved.team.slice();
    c.g.save();
    trial = null;
    root.sessionStorage.removeItem(TRIAL_KEY);
    return true;
  }

  function prepareEmptyTeam(req) {
    const c = ctx();
    if (trial || readTrialBackup() || c.account !== req.account || !Array.isArray(c.s.team) ||
        typeof c.g.save !== 'function') return {ok:false,text:'当前队伍状态无法确认'};
    const sets = c.s.teamSets ??= {list:[c.s.team.slice()],on:0};
    if (!Array.isArray(sets.list)) return {ok:false,text:'五号队伍预设不可用'};
    while (sets.list.length < 5) sets.list.push(null);
    // Detach the active lineup before clearing its preset; leave active Pokémon in battle.
    if (sets.on === 4) sets.on = null;
    sets.list[4] = [];
    c.g.save();
    return {ok:true};
  }

  function beginTrial(c, req) {
    if (trial || !Array.isArray(c.s.team) || !c.s.team.length || typeof c.g.save !== 'function') return false;
    const sets = c.s.teamSets ??= {list:[c.s.team.slice()],on:0};
    if (!Array.isArray(sets.list?.[4]) || sets.list[4].length) return false;
    const saved = {
      account:c.account, side:c.s.link?.side || null, chapter:req.chapter, route:req.route, patch:req.patch,
      entryK:req.entryK, environment:req.environment, proof:req.proof,
      original:sets.on ?? null, team:c.s.team.slice(), road:Array.isArray(c.s.road) ? c.s.road.slice() : null
    };
    writeTrialBackup(saved);
    trial = saved;
    sets.on = 4;
    c.s.team = [];
    c.s.road = [];
    c.g.save();
    return true;
  }

  function inspectTrial() {
    const c = ctx();
    if (!trial || c.account !== trial.account || (c.s.link?.side || null) !== trial.side) return {status:'stale'};
    const entry = trial;
    const env = routeContext(c, entry.route, entry.chapter);
    if (c.s.teamSets?.on !== 4 || c.s.team?.length || c.s.road?.length || c.n !== entry.entryK ||
        c.a.chapter !== entry.chapter || Number(c.a.node) !== 0 || c.a.battle || c.a.pending ||
        c.a.event || c.a.zone || c.a.tower || c.a.league || !sameEnvironment(env, entry.environment) ||
        proof(c) !== entry.proof) {
      restoreTrial(c);
      return {status:'conditions-changed'};
    }
    const reason = checkGeneratedPath(c, entry, env);
    if (reason) return {status:'retry', reason};
    const landed = live(c);
    if (!restoreTrial(c)) return {status:'uncertain'};
    return {status:'entered', landed};
  }

  function enterChapter(req) {
    const c = ctx();
    const chapter = req.chapter;
    if (!Number.isSafeInteger(chapter) || chapter < 0 || !Number.isSafeInteger(c.a.unlocked) || chapter > c.a.unlocked ||
        !c.ns.STORY?.CHAPTERS?.[chapter] || c.ns.STORY.CHAPTERS[chapter].league) {
      return {status:'blocked'};
    }
    if (root.document.hidden || root.document.querySelector('#modal-root.open') ||
        c.account !== req.account || c.a.chapter !== req.fromChapter || c.n !== req.entryK ||
        c.a.battle || c.a.pending || c.a.event || c.a.zone || c.a.tower || c.a.league) {
      return {status:'stale'};
    }
    const env = routeContext(c, req.route, chapter);
    if (!Number.isSafeInteger(req.patch) || req.patch < 1 ||
        !sameEnvironment(env, req.environment) || proof(c) !== req.proof) {
      return {status:'conditions-changed'};
    }
    const enter = chapterAction(c, chapter);
    if (!enter) return {status:'unavailable'};
    try {
      if (!beginTrial(c, req)) return {status:'team-changed'};
      enter();
      const context = ctx();
      const landed = live(context);
      const exact = landed.account === c.account && landed.chapter === chapter &&
        Number(landed.node) === 0 && landed.wildN === req.entryK &&
        !landed.battle && !landed.pending && !landed.special;
      if (!exact) { restoreTrial(context); return {status:'misaligned', landed}; }
      return inspectTrial();
    } catch (error) {
      try { restoreTrial(ctx()); } catch {}
      return {status:'uncertain', message:String(error.message || error)};
    }
  }

  function live(c) {
    return {
      account: c.account,
      now: c.now,
      wildN: c.n,
      fallback: !Number.isFinite(c.s.wildN),
      chapter: c.a.chapter,
      node: c.a.node,
      nativeChapter: !!chapterAction(c, c.a.chapter) && typeof c.ns.Screens?.adventure?.goChapter === 'function',
      paused: !!c.a.paused,
      battle: !!c.a.battle,
      pending: c.a.pending ? c.a.pending.type || true : false,
      special: !!(c.a.event || c.a.zone || c.a.tower || c.a.league),
      /* 朋友狩猎每天只开放一个属性区，游戏自己算好了今天的属性 */
      safariType: (function () { try { return String(c.ns.Adventure?.safariType?.() || ''); } catch (e) { return ''; } })(),
      proof: proof(c)
    };
  }

  /* Duplicate-keep and auto-capture eligibility per region, for the requested
   * species only. The game itself owns these rules; we only ask it. */
  function captureMeta(c, ids) {
    var cfg = c.ns.CONFIG, species = {}, duplicates = {}, eligible = {};
    Object.keys(c.g.DEX).forEach(function (id) {
      var d = c.g.DEX[id];
      species[id] = { rate: d.captureRate, legend: !!(d.legendary || d.mythical), tier: c.g.tierOf(+id)?.key || 'unknown' };
    });
    ids = Array.isArray(ids)
      ? Array.from(new Set(ids.map(Number))).filter(function (id) { return Number.isSafeInteger(id) && !!c.g.DEX[id]; })
      : [];
    regionKeys(c).forEach(function (reg) {
      duplicates[reg] = {}; eligible[reg] = {};
      ids.forEach(function (id) {
        if (!c.g.DEX[id]) return;
        var mon = { id: id, shiny: true, reg: reg };
        duplicates[reg][id] = !!c.g.isDup(mon, reg);
        eligible[reg][id] = !!c.a.capture?.on && (
          !!c.a.capture?.shiny ||
          !['new', 'missing'].includes(c.a.capture?.target) ||
          !c.s.dex?.[id]?.regs?.[reg] ||
          c.g.fitsFamily(mon, reg)
        );
      });
    });
    return {
      species: species,
      config: { bonus: cfg.CAPTURE_BONUS, max: cfg.CAPTURE_MAX, legendary: cfg.LEGENDARY_CAPTURE_RATE },
      berries: copy(cfg.BUFF_BERRIES),
      duplicates: duplicates,
      eligible: eligible,
      room: c.g.hasRoom(),
      auto: copy(c.a.capture || {})
    };
  }

  /* The route context table: current phase / season / weather / tide / open
   * flag for every chapter that has wild encounter routes. */
  function contexts(c) {
    var rows = [], ns = c.ns;
    var season = ns.DAYTIME.season().key, tide = ns.STORY.lowTide() ? 'low' : 'high';
    ns.STORY.CHAPTERS.forEach(function (ch, index) {
      var routes = ch.steps.filter(function (n) { return n.kind === 'route'; });
      routes.forEach(function (n, i) {
        var row = Object.assign({}, n, { ch: index, lv: n.lv || ns.STORY.routeBand(index, i, routes.length) });
        rows.push({
          phase: phase(c, index),
          season: season,
          weather: ns.WEATHER.current(row) || null,
          tide: tide,
          open: !!ns.STORY.regionOf(index)?.open
        });
      });
    });
    return rows;
  }

  /* Structural fingerprint of the live game, used to decide whether the offline
   * data table still describes this build. Counts and names, not a version
   * string: a patch that only bumps VERSION must not be treated as a data break,
   * and a patch that appends new chapters must not shift existing route indexes. */
  function structure(c) {
    var S = c.ns.STORY, routeSteps = [], routeNames = [];
    (S.CHAPTERS || []).forEach(function (ch) {
      var routes = (ch.steps || []).filter(function (n) { return n.kind === 'route'; });
      routeSteps.push(routes.length);
      routes.forEach(function (n) { routeNames.push(String(n.name == null ? '' : n.name)); });
    });
    var dex = 0;
    try { dex = Object.keys(c.g.DEX || {}).length; } catch (e) { dex = 0; }
    return {
      version: String(c.ns.CONFIG.VERSION),
      chapters: routeSteps.length,
      routeSteps: routeSteps,
      routeNames: routeNames,
      regions: regionKeys(c),
      dex: dex
    };
  }

  function nodeLite(n) {
    if (!n || typeof n !== 'object') return n;
    var o = {};
    ['type', 'kind', 'name', 'bg', 'areas', 'area', 'species', 'pool', 'spawns', 'mons', 'lv', 'level', 'phenom', 'roamer', 'event', 'way']
      .forEach(function (k) { if (n[k] !== undefined) o[k] = copy(n[k]); });
    return o;
  }

  function full(c, req) {
    var a = c.a, s = c.s, ns = c.ns;
    var save = {
      trainer: { id: s.trainer.id, since: s.trainer.since },
      wildN: c.n,
      stats: { battles: +s.stats?.battles || 0, caught: +s.stats?.caught || 0 },
      dex: s.dex || {},
      buffs: s.buffs || {},
      link: s.link ? { to: s.link.to, from: s.link.from, side: s.link.side } : null,
      /* adv.nodes / adv.node are needed by the auto-switch verifier: after a
       * restart it checks that the target shiny slot really landed on the
       * expected wild node. Keep only read-only fields, not the whole save. */
      adv: {
        capture: a.capture || {},
        chapter: a.chapter,
        unlocked: a.unlocked,
        gifts: a.gifts || {},
        node: a.node,
        nodes: Array.isArray(a.nodes) ? a.nodes.map(nodeLite) : []
      }
    };

    var shinyMons = [].concat(
      s.mons || [],
      (s.pension?.mons || []).map(function (x) { return x.mon; }),
      ...(s.under?.slots || []).map(function (x) { return x.mons || []; }),
      s.link?.stash?.mons || [],
      s.tradeOut?.mon || [],
      s.tradeIn?.mon || [],
      (s.mktOut || []).map(function (x) { return x.mon; })
    ).filter(function (m) { return m && m.shiny && !m.lent; });

    return {
      live: live(c),
      save: copy(save),
      contexts: contexts(c),
      /* 当前实际持有的闪光，用于“已持有”展示。 */
      ownedShiny: Array.from(new Set(shinyMons.map(function (m) { return m.id; }))),
      /* 存档闪光图鉴。筛选“只看还没有的闪光”以这里为准：
       * 放生/交换后当前队伍里没有，但图鉴已经收录，仍算已有。 */
      shinyDex: Object.keys(s.dex || {}).reduce(function (out, id) {
        var n = Number(id);
        if (s.dex[id] && s.dex[id].shiny && Number.isSafeInteger(n)) out.push(n);
        return out;
      }, []),
      /* A wild shiny carries the counter value it was generated at. Recomputing
       * the hash for that counter is a direct check that this build still uses
       * the same formula the sequence prediction relies on. */
      shinyWk: shinyMons
        .filter(function (m) { return Number.isSafeInteger(m.wk); })
        .map(function (m) { return { id: m.id, wk: m.wk }; }),
      version: String(ns.CONFIG.VERSION),
      structure: structure(c),
      capture: captureMeta(c, req && req.targets)
    };
  }

  /* 数据指纹：出没池表压成 {key: hash}，供助手自动比对新版是否改动过。
   * 只读，不改任何东西。 */
  function fnv(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(36);
  }
  function cmpId(a, b) {
    var na = +a, nb = +b;
    if (!isNaN(na) && !isNaN(nb)) return na - nb;
    return String(a) < String(b) ? -1 : (String(a) > String(b) ? 1 : 0);
  }
  function habitatDigest(h) {
    var res = {};
    Object.keys(h || {}).forEach(function (key) {
      var mods = h[key] || {}, parts = [];
      Object.keys(mods).sort().forEach(function (m) {
        var v = mods[m];
        if (v && typeof v === "object" && !Array.isArray(v)) {
          parts.push(m + ":" + Object.keys(v).sort(cmpId).map(function (k) { return k + "=" + v[k]; }).join(","));
        } else parts.push(m + ":" + JSON.stringify(v));
      });
      res[key] = fnv(parts.join("|"));
    });
    return res;
  }
  function kindsDigest(K) {
    var res = {};
    Object.keys(K || {}).forEach(function (k) {
      var v = K[k] || {};
      var bg = (v.bg || []).slice().sort().join(",");
      var pool = Object.keys(v.pool || {}).sort().map(function (id) { return id + "=" + v.pool[id]; }).join(",");
      res[k] = fnv(bg + "|" + pool);
    });
    return res;
  }
  function digest(c) {
    var cfg = c.ns.CONFIG;
    var ph = cfg.PHENOMENA || {};
    return {
      version: String(cfg.VERSION),
      habitats: habitatDigest(c.ns.HABITATS || {}),
      phenKinds: kindsDigest(ph.KINDS || {}),
      climates: copy((cfg.WEATHER && cfg.WEATHER.CLIMATES) || null),
      counts: { habitats: Object.keys(c.ns.HABITATS || {}).length, kinds: Object.keys(ph.KINDS || {}).length, climates: Object.keys((cfg.WEATHER && cfg.WEATHER.CLIMATES) || {}).length },
      constants: {
        STAGE_ODDS: copy(cfg.STAGE_ODDS || null),
        PHEN_CHANCE: copy(ph.CHANCE || null),
        PHEN_ITEM: ph.ITEM,
        PHEN_REGIONS: copy(ph.REGIONS || null),
        CAP_BONUS: cfg.CAPTURE_BONUS,
        CAP_MAX: cfg.CAPTURE_MAX,
        CAP_LEGEND: cfg.LEGENDARY_CAPTURE_RATE
      }
    };
  }
  /* ---------- 武装式 rAF 观察器（只读，未武装时零开销） ----------
   * 预切换窗口（need≤2）由助手武装：之后每一帧直接读游戏活对象 g.S 的
   * wildN / adv.battle / adv.chapter，到点（wildN≥entryK 且不在战斗中）
   * 瞬间派发 spider-road-fire。没有定时器、没有快照拷贝——检测延迟就是一帧。
   * 任何一路读到失败都只跳过本帧，下一帧再试。 */
  var armed = null;
  function armWatch(req) {
    var entryK = Number(req && req.entryK);
    if (!Number.isSafeInteger(entryK)) return { ok: false, text: 'entryK 无效' };
    var ch = Number(req && req.ch);
    armed = {
      entryK: entryK,
      ch: Number.isSafeInteger(ch) ? ch : null,
      gen: (armed && armed.gen || 0) + 1
    };
    var gen = armed.gen;
    (function loop() {
      if (!armed || armed.gen !== gen) return;
      var fire = false, wildN = -1, chapter = null;
      try {
        var g = root.__SPIDER_ROAD_GAME__ ? root.__SPIDER_ROAD_GAME__() : null;
        var s = g && g.S;
        if (s && s.trainer && s.trainer.id != null) {
          var a = s.adv || {};
          wildN = Number.isFinite(s.wildN) ? s.wildN : Math.max(0, Math.floor(+s.stats?.battles || 0));
          if (wildN >= armed.entryK && !a.battle) {
            chapter = a.chapter;
            fire = armed.ch == null || Number(chapter) === armed.ch;
          }
        }
      } catch (e) { /* 本帧读不到就下一帧再试 */ }
      if (fire) {
        var payload = encode({ ok: true, wildN: wildN, chapter: chapter, entryK: armed.entryK });
        armed = null;
        root.document.dispatchEvent(new CustomEvent('spider-road-fire', { detail: payload }));
        return;
      }
      if (root.requestAnimationFrame) root.requestAnimationFrame(loop);
      else setTimeout(loop, 16);
    })();
    return { ok: true };
  }
  function disarmWatch() { armed = null; return { ok: true }; }

  /* 原始节点快照：不经过 nodeLite 的白名单，把游戏里每个节点的所有字段都拷出来，
   * 包括助手不认识的新 type（例如临时的“摇晃草丛”）。只读。 */
  function rawCopy(v, depth) {
    depth = depth || 0;
    if (v == null) return v;
    var tv = typeof v;
    if (tv === 'number' || tv === 'string' || tv === 'boolean') return v;
    if (tv === 'function') return '[function]';
    if (tv === 'symbol' || tv === 'bigint') return String(v);
    if (depth > 3) return Array.isArray(v) ? '[array]' : '[object]';
    if (Array.isArray(v)) {
      return v.slice(0, 40).map(function (x) { try { return rawCopy(x, depth + 1); } catch (e) { return '[unreadable]'; } });
    }
    if (tv === 'object') {
      var o = {};
      Object.keys(v).slice(0, 50).forEach(function (k) {
        try { o[k] = rawCopy(v[k], depth + 1); } catch (e) { o[k] = '[unreadable]'; }
      });
      return o;
    }
    return String(v);
  }
  function rawNodes(c) {
    var a = (c && c.a) || {};
    var nodes = Array.isArray(a.nodes) ? a.nodes : [];
    var steps = null;
    try {
      var st = c && c.ns && c.ns.STORY && (c.ns.STORY.CHAPTERS || [])[Number(a.chapter)];
      steps = st && Array.isArray(st.steps) ? st.steps.length : null;
    } catch (e) { steps = null; }
    var snap = {
      chapter: a.chapter,
      node: a.node,
      wildN: c && c.n,
      count: nodes.length,
      steps: steps,
      nodes: nodes.map(function (n, i) {
        var o = { i: i };
        if (n && typeof n === 'object') {
          Object.keys(n).forEach(function (k) {
            try { o[k] = rawCopy(n[k], 1); } catch (e) { o[k] = '[unreadable]'; }
          });
        } else {
          o.value = rawCopy(n, 1);
        }
        return o;
      })
    };
    try { console.log('[PCT-RAWNODE-PAGE]', snap); } catch (e) { /* ignore */ }
    return snap;
  }

  // Replay the NPC scheduler from the saved order without changing game state.
  function predictTrade(order, market) {
    const { id, ready, expires, at, tx, tp, tf, tr, tt, ta, t0, sure, ask, roll } = order;
    if (order.no === true) return { no: true };
    if (ask != null && order.no == null && ready > 0) {
      if (!market?.mood || !Number.isFinite(roll)) return {};
      return { no: roll >= Math.min(.95, ask * market.mood(ready)), ready };
    }
    if (ready > 0 || order.no != null) return { no: order.no, ready };
    if (!tx) return ready === 0 && expires > 0 ? { no: true } : {};
    if (!market?.speed || !id || ![at, tx, tp, expires].every(Number.isFinite) || at <= 0 || tx <= 0) return {};

    const cutoff = expires - 5 * 60000;
    const target = tt ? at + tt * 60000 : Infinity;
    let time = at;
    for (let tick = 0; tick < 1000; tick++) {
      time += (tick === 0 && t0 || tx) * 60000 / (market.speed(time) || 1);
      if (sure && time > Math.min(target, cutoff)) return { no: false, ready: Math.round(Math.min(target, cutoff)) };
      if (time > cutoff) return { no: true };
      let draw = 2166136261;
      for (const char of id + ':' + tick) draw = Math.imul(draw ^ char.charCodeAt(0), 16777619);
      draw = Math.imul(draw ^ (draw >>> 15), 2246822507);
      draw ^= draw >>> 13;
      const chance = Math.max(tp, (tf ?? tp) * (tr ?? 0) ** tick) * (time > target ? ta ?? 1 : 1);
      if ((draw >>> 0) / 4294967296 < chance) return { no: false, ready: Math.round(time) };
    }
    return {};
  }

  function tradeVerdicts() {
    const ns = root.__SPIDER_ROAD_NS__;
    const save = (ns?.Game || root.__SPIDER_ROAD_GAME__?.())?.S;
    if (!save) return null;
    function summary(order, npc = false) {
      if (!order) return null;
      const world = npc || order.world === true;
      return {
        id: order.id == null ? null : String(order.id), world,
        expires: order.expires, sending: order.sending === true,
        ...(world ? predictTrade(order, ns?.WorldTrade) : {}),
      };
    }
    return {
      worldOuts: (Array.isArray(save.worldOuts) ? save.worldOuts : []).map(order => summary(order, true)).filter(Boolean),
      tradeOut: summary(save.tradeOut),
    };
  }

  function tradeMarketSchedule(day) {
    const market = root.__SPIDER_ROAD_NS__?.WorldTrade;
    if (typeof market?.moodLevel !== 'function' || typeof market.speed !== 'function') return null;
    const now = Date.now();
    const hourMs = 3600000;
    const dayMs = 24 * hourMs;
    const offset = 8 * hourMs;
    // Market changes on the hour. Display the calendar day in Beijing time.
    const todayStart = Math.floor((now + offset) / dayMs) * dayMs;
    const today = new Date(todayStart).toISOString().slice(0,10);
    const selected = day ?? today;
    const localStart = typeof selected === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(selected)
      ? Date.parse(selected + 'T00:00:00Z') : NaN;
    if (!Number.isFinite(localStart) || new Date(localStart).toISOString().slice(0,10) !== selected) return null;
    const start = localStart - offset;
    const hours = Array.from({length:24}, (_, hour) => {
      const at = start + hour * hourMs;
      const level = market.moodLevel(at);
      const speed = market.speed(at);
      return Number.isInteger(level) && level >= 0 && level <= 3 && Number.isFinite(speed) && speed > 0
        ? {level, speed} : null;
    });
    if (hours.every(hour => hour === null)) return null;
    return {day:selected, today, current:selected === today ? Math.floor((now - start) / hourMs) : null, hours};
  }

  function command(req) {
    try {
      if (req.cmd === 'trade-market-schedule') return {ok:true,data:tradeMarketSchedule(req.day)};
      if (req.cmd === 'trade-verdicts') return {ok:true,data:tradeVerdicts()};
      if (req.cmd === 'mega-farm-progress') {
        var c = ctx(), a = c.a;
        return {ok:true,data:{
          account:encode([c.s.trainer.id,c.s.trainer.since]),chapter:a.chapter,node:a.node,pending:!!a.pending,
          zone:!!a.zone,league:!!a.league,tower:!!a.tower,
          battle:a.battle ? {kind:a.battle.kind,trainer:!!a.battle.trainer} : null,
          nodes:a.nodes.map(function(node){return {name:node?.name,type:node?.type};})
        }};
      }
      if (req.cmd === 'arm') return armWatch(req);
      if (req.cmd === 'disarm') return disarmWatch();
      if (req.cmd === 'prepare-empty-team') return {ok:true,data:prepareEmptyTeam(req)};
      if (req.cmd === 'inspect-trial') return {ok:true,data:inspectTrial()};
      if (req.cmd === 'cancel-trial') return {ok:true,data:{restored:restoreTrial(ctx())}};
      if (req.cmd === 'enter-exact') return {ok:true,data:enterChapter(req)};
      if (req.cmd === 'route-context') return {ok:true,data:routeContext(ctx(),req.route,req.chapter)};
      if (req.cmd === 'live') return {ok:true,data:live(ctx())};
      if (req.cmd === 'nodes') { var nc = ctx(); return { ok: true, data: rawNodes(nc) }; }
      if (req.cmd === 'digest') { var dc = ctx(); return { ok: true, data: digest(dc) }; }
      if (req.cmd !== 'read') throw Error('未知读取命令');
      var c = ctx();
      if (!trial && readTrialBackup()) restoreTrial(c);
      return { ok: true, data: full(ctx(), req) };
    } catch (e) {
      return { ok: false, text: e.message };
    }
  }

  root.PCTravMain = { command: command };

  root.document.addEventListener('spider-road-request', function (e) {
    var req;
    try { req = decode(String(e.detail)); } catch (x) { return; }
    if (!req || typeof req.rid !== 'string') return;
    var result = command(req);
    result.rid = req.rid;
    root.document.dispatchEvent(new CustomEvent('spider-road-result', { detail: encode(result) }));
  });
})(typeof window !== 'undefined' ? window : globalThis);
