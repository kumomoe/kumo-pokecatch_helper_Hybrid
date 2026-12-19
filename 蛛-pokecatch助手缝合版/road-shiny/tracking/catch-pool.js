/* 遇怪池复刻 · 屁嗝球
   把游戏里 ce()（区域遇怪表 → 权重池）+ ee()（天气加成 / 昼夜·天气条件追加）
   的算法在本地重算一遍，这样就能知道「第 k 次野外遭遇」抽到的是哪一只。
   纯计算，不碰游戏、不写存档。 */
(function (root) {
  'use strict';
  const D = root.PC_CATCH;
  if (!D) return;

  const NOTWILD = /gift|static|npc-trade|pokeflute|squirt-bottle|roaming|honey-tree|pokemon-ranger|feebas-tile/;
  const INDOOR = /cave|tunnel|tower|mansion|silph|power-plant|well|ruins-of-alph-interior|ice-path|whirl|mortar|falls|dragons-den|seafoam|mt-moon|victory-road|-b?\d+f\b|underground|dojo|rocket-hq|house|lab|department|game-corner|pokemon-center|mt-silver-(?!outside)/;
  const LEG = new Set(D.leg || []);
  const BABY = new Set(D.baby || []);
  const NM = D.nm || {};
  const PHASES = ['清晨', '白天', '夜晚'];

  const nm = id => NM[id] || ('#' + id);

  /* 昼夜：8-9 清晨、10-19 白天、20-7 夜晚（跟游戏 DAYTIME 一致） */
  function phaseAt(h) { return (h >= 20 || h < 8) ? 2 : (h >= 10 ? 1 : 0); }

  /* 季节：游戏按 3 天一轮 spring/summer/autumn/winter */
  const SEASON_ZH = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' };
  function seasonNow(now) {
    const d = new Date(now || Date.now());
    const day = Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
    return ['spring', 'summer', 'autumn', 'winter'][Math.floor(day / 3) % 4];
  }

  function wxMult(wx, id) {
    const w = wx && D.wxwx[wx];
    if (!w) return 1;
    return (D.ty[id] || []).reduce((m, t) => m * (w[t] == null ? 1 : w[t]), 1);
  }

  /* 区域池：对应游戏 ce() 的权重计算 */
  function areaRows(areaId, ctx) {
    const list = D.enc[areaId] || [];
    const allStatic = list.length > 0 && list.every(r => /static/.test(r[4] || ''));
    const indoor = INDOOR.test(areaId);
    const rows = [];
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      const id = r[0], mn = r[1], mx = r[2], w0 = r[3], meth = String(r[4] || ''), tw = r[5];
      if (mx >= 100) continue;
      const walk = /walk/.test(meth);
      if (NOTWILD.test(meth) && !/walk|surf|rod/.test(meth) && !(allStatic && /static/.test(meth))) continue;
      let w = w0;
      if (indoor) {
        if (tw) w = Math.max.apply(null, tw);
      } else if (tw) {
        w = tw[ctx.pi] || 0;
      } else if (D.tw[id]) {
        w = w0 * (D.tw[id][ctx.pi] || 0);
      }
      if (!w) continue;
      if (/rod/.test(meth) && !walk && !/surf/.test(meth)) w *= .15;
      else if (/surf/.test(meth) && !walk) w *= .5;
      else if (/headbutt|rock-smash/.test(meth) && !walk) w *= .25;
      if (LEG.has(id) || BABY.has(id)) continue;
      w *= wxMult(ctx.wx, id);
      if (w > 0) rows.push({ id: id, w: w, min: mn, max: mx });
    }
    return rows;
  }

  /* 条件遇怪（昼夜/天气限定）——对应游戏 ee() 里的 CONDITIONAL_WILD */
  function applyConditional(rows, step, ctx) {
    const areas = step.areas || [];
    if (!rows.length) return rows;
    const total = rows.reduce((s, r) => s + r.w, 0);
    let min = Math.min.apply(null, rows.map(r => r.min));
    let max = Math.max.apply(null, rows.map(r => r.max));
    const set = new Set([ctx.phase, ctx.season]);
    if (ctx.wx) set.add(ctx.wx);
    for (const rule of D.cw || []) {
      if (rule.a) { if (areas.indexOf(rule.a) < 0) continue; }
      else if (rule.p) { if (step.name !== rule.p) continue; }
      else { if (step.bg && rule.bg && rule.bg !== step.bg) continue; }
      const on = rule.w.every(x => set.has(x));
      if (on && rule.dr) rows = rows.map(r => (rule.dr.indexOf(r.id) >= 0 ? { id: r.id, w: r.w * D.drop, min: r.min, max: r.max } : r));
      for (const add of rule.ad || []) {
        const id = add[0], p = add[1];
        if (LEG.has(id) || BABY.has(id)) continue;
        rows.push({ id: id, w: total * p * (on ? 1 : D.off), min: min, max: max });
      }
    }
    return rows.filter(r => r.w > 0);
  }

  /* 预进化补位（游戏里会把初阶以半权重塞进池子） */
  function addPreEvo(rows) {
    const have = new Set(rows.map(r => r.id));
    for (const r of rows.slice()) {
      let base = r.id;
      let guard = 0;
      while (D.prevo[base] && !BABY.has(D.prevo[base]) && guard++ < 5) base = D.prevo[base];
      if (base === r.id || have.has(base) || LEG.has(base)) continue;
      have.add(base);
      r.w /= 2;
      rows.push({ id: base, w: r.w, min: r.min, max: r.max });
    }
    return rows;
  }

  /* 章节可用物种集合（游戏 k()），用于条件追加的 id 过滤 */
  const setCache = {};
  function chapterSet(chIdx, ctx) {
    if (setCache[chIdx]) return setCache[chIdx];
    const ch = D.ch[chIdx];
    const set = new Set();
    if (!ch) return set;
    for (const st of ch.st) {
      if (!st[4] || !st[4].length) continue;
      const step = { name: st[1], bg: st[2], areas: st[4] };
      for (const r of addPreEvo(applyConditional((function () {
        let out = [];
        for (const a of st[4]) out = out.concat(areaRows(a, ctx));
        return out;
      })(), step, ctx))) set.add(r.id);
    }
    setCache[chIdx] = set;
    return set;
  }

  /* 完整池：直接给一个节点（存档 adv.nodes 里的节点对象，最准） */
  function poolOfNode(nd, ctx) {
    if (!nd) return { ok: false, msg: '拿不到当前节点' };
    const areas = nd.areas || [];
    const step = { kind: nd.type || nd.kind || 'route', name: nd.name || '', bg: nd.bg || '', areas: areas };
    if (!areas.length) return { ok: false, msg: '这块不是野生区（事件 / 道馆 / 城镇）', step: step };
    let rows = [];
    for (const a of areas) rows = rows.concat(areaRows(a, ctx));
    if (!rows.length) return { ok: false, msg: '这块没有可遇的野生宝可梦', step: step };
    rows = applyConditional(rows, step, ctx);
    /* 稀有追加 */
    const total = rows.reduce((s, r) => s + r.w, 0);
    for (const a of areas) {
      const rw = D.rare[a];
      if (!rw) continue;
      for (const it of rw) {
        const id = typeof it === 'number' ? it : it.id;
        if (LEG.has(id)) continue;
        const share = typeof it === 'number' ? D.rs : (it.final != null ? it.final : (it.share != null ? it.share : D.rs));
        rows.push({ id: id, w: total * share, min: 1, max: 100, rare: 1 });
      }
    }
    rows = addPreEvo(rows);
    /* 同名合并，方便看百分比 */
    const agg = {};
    for (const r of rows) {
      if (!agg[r.id]) agg[r.id] = { id: r.id, w: 0, rare: !!r.rare };
      agg[r.id].w += r.w;
      if (r.rare) agg[r.id].rare = true;
    }
    const sum = rows.reduce((s, r) => s + r.w, 0);
    const list = Object.keys(agg).map(k => agg[k]).map(r => ({ id: r.id, w: r.w, p: r.w / sum, rare: r.rare }))
      .sort((x, y) => y.p - x.p);
    return { ok: true, step: step, list: list, sum: sum };
  }

  /* 完整池：章节第 nodeI 个 step（备用，存档里没有节点对象时用） */
  function poolOf(chIdx, nodeI, ctx) {
    const ch = D.ch[chIdx];
    if (!ch) return { ok: false, msg: '章节数据缺失' };
    const st = ch.st[nodeI];
    if (!st) return { ok: false, msg: '节点 ' + nodeI + ' 超出本章' };
    return poolOfNode({ type: st[0], name: st[1], bg: st[2], areas: st[4] || [] }, ctx);
  }

  /* 按 roll 抽（跟游戏同顺序：逐条相减，第一个 ≤0 的胜出） */
  function pickFrom(list, roll) {
    if (!list || !list.length) return null;
    const sum = list.reduce((s, r) => s + r.w, 0);
    let v = roll * sum;
    for (const r of list) { v -= r.w; if (v <= 0) return r; }
    return list[list.length - 1];
  }

  function pool(chIdx, ctx) {
    const ch = D.ch[chIdx];
    const out = [];
    if (!ch) return out;
    for (let i = 0; i < ch.st.length; i++) {
      const r = poolOf(chIdx, i, ctx);
      out.push({ i: i, ok: !!r.ok, msg: r.msg || '', name: ch.st[i][1], kind: ch.st[i][0], list: r.list || [] });
    }
    return out;
  }

  root.PCShiny = {
    data: D, nm: nm, phaseAt: phaseAt, phaseName: PHASES, seasonNow: seasonNow,
    seasonZh: k => SEASON_ZH[k] || k, poolOf: poolOf, poolOfNode: poolOfNode, pool: pool, pickFrom: pickFrom,
    chapterName: i => (D.ch[i] ? D.ch[i].n : ''), chapterCount: () => D.ch.length
  };
})(typeof window !== 'undefined' ? window : globalThis);