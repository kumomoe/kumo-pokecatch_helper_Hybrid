/* Based on the read-only Pokéblock predictor in PokeCatch传说精英 v1.38.4. */
(() => {
  'use strict';
  const arr = value => Array.isArray(value) ? value : [];
  const ORDER = ['atk', 'def', 'spa', 'spd', 'spe'];
  const CFG = {
    MAX: 25,
    CAP: 0.2,
    LIN: 0.4,
    LIKE0: 0.1,
    DIS0: 0.2,
    RAISED: 2,
    BP_COLOR: 20,
    BP_RAINBOW: 150,
  };

  const META = {
    atk: { stat: 'atk', name: '攻击', short: '攻', flavor: '辣味', item: 'taste-spicy',  block: '红色宝可方块', color: '#e5534b' },
    def: { stat: 'def', name: '防御', short: '防', flavor: '酸味', item: 'taste-sour',   block: '黄色宝可方块', color: '#d4a72c' },
    spa: { stat: 'spa', name: '特攻', short: '特攻', flavor: '涩味', item: 'taste-dry',    block: '蓝色宝可方块', color: '#3b8fe8' },
    spd: { stat: 'spd', name: '特防', short: '特防', flavor: '苦味', item: 'taste-bitter', block: '绿色宝可方块', color: '#3fb950' },
    spe: { stat: 'spe', name: '速度', short: '速', flavor: '甜味', item: 'taste-sweet',  block: '粉红色宝可方块', color: '#db61a2' },
  };
  const RAINBOW_ITEM = 'mystery-candy';

  const NATURE = {
    atk: { def: '怕寂寞', spa: '固执', spd: '顽皮', spe: '勇敢' },
    def: { atk: '大胆', spa: '淘气', spd: '乐天', spe: '悠闲' },
    spa: { atk: '内敛', def: '慢吞吞', spd: '马虎', spe: '冷静' },
    spd: { atk: '温和', def: '温顺', spa: '慎重', spe: '自大' },
    spe: { atk: '胆小', def: '急躁', spa: '爽朗', spe: '天真' },
  };

  /* ---------- 与游戏 a.TASTES 逐行等价的纯数学函数 ---------- */
  function eff(lv) {
    const m = Math.min(Math.max(+lv || 0, 0), CFG.MAX) / CFG.MAX;
    return CFG.CAP * ((1 - CFG.LIN) * (1 - (1 - m) ** 2) + CFG.LIN * m);
  }

  function finv(target) {
    let lo = 0, hi = CFG.MAX;
    for (let i = 0; i < 50; i++) {
      const mid = (lo + hi) / 2;
      if (eff(mid) < target) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  }

  const BASE = finv(CFG.LIKE0);

  function ups(taste) {
    if (!taste || !taste.up) return [];
    return ORDER.filter((k) => taste.up[k] > 0).sort((a, b) => taste.up[b] - taste.up[a]);
  }

  function mult(taste, stat) {
    if (!taste || !META[stat]) return 1;
    return 1 + eff((taste.up && taste.up[stat]) || 0) - (stat === taste.h ? CFG.DIS0 : 0);
  }

  function natureOf(taste) {
    if (!taste || !taste.h) return null;
    const list = ups(taste);
    const up = list[0] || null;
    return up
      ? { key: up + taste.h, name: (NATURE[up] && NATURE[up][taste.h]) || '', up, dn: taste.h, ups: list }
      : { key: 'none', name: null, up: null, dn: taste.h, ups: [] };
  }

  function valid(taste) {
    if (!taste || typeof taste !== 'object' || !META[taste.h]) return false;
    const up = taste.up || {};
    const keys = Object.keys(up);
    if (keys.some((k) => !META[k] || k === taste.h || !(up[k] > 0) || up[k] > CFG.MAX + 1e-6)) return false;
    return keys.length <= CFG.RAISED && Number.isFinite(+(taste.n || 0));
  }

  /* 对应游戏 a.TASTES.feed(taste, stat) */
  function feed(taste, stat) {
    if (!taste || !taste.h) return { no: 'none' };
    if (!META[stat]) return { no: 'bad' };
    if (stat === taste.h) return { no: 'hate' };
    const up = Object.assign({}, taste.up);
    const sw = Object.assign({}, taste.sw);
    let reset = null;
    const curUps = ups(taste);
    if (!(up[stat] > 0) && curUps.length >= CFG.RAISED) {
      reset = curUps[curUps.length - 1];
      up[reset] = 0;
      delete sw[reset];
    }
    const other = ORDER.filter((k) => k !== stat && up[k] > 0).sort((a, b) => up[b] - up[a])[0];
    if (other) {
      const w = sw[other] || { e0: eff(up[other]), n: Math.max(1, Math.ceil(up[other] - 1e-9)), i: 0 };
      const nextI = w.i + 1;
      if (nextI >= w.n) {
        up[other] = 0;
        delete sw[other];
      } else {
        sw[other] = Object.assign({}, w, { i: nextI });
        up[other] = finv(w.e0 * (1 - nextI / w.n) ** 2);
      }
      const remCap = CFG.CAP - ORDER.filter((k) => k !== stat).reduce((acc, k) => acc + eff(up[k] || 0), 0);
      up[stat] = Math.min(CFG.MAX, (up[stat] || 0) + 1, finv(Math.max(0, remCap)));
    } else {
      if ((up[stat] || 0) >= CFG.MAX - 1e-9) return { no: 'max' };
      up[stat] = Math.min(CFG.MAX, (up[stat] || 0) + 1);
    }
    delete sw[stat];
    for (const k of ORDER) {
      if (up[k] > 1e-9) up[k] = Math.round(up[k] * 1e6) / 1e6;
      else delete up[k];
    }
    return { t: { h: taste.h, up, sw, n: (taste.n || 0) + 1 }, reset };
  }

  /* 对应游戏 a.TASTES.draw(prevTaste, rngFn) */
  function draw(prevTaste, rngFn) {
    const prevHate = prevTaste && prevTaste.h;
    const hatePool = ORDER.filter((k) => k !== prevHate);
    const r0 = rngFn();
    const hate = hatePool[Math.min(hatePool.length - 1, Math.floor(r0 * hatePool.length))];
    const likePool = ORDER.filter((k) => k !== hate);
    const r1 = rngFn();
    const like = likePool[Math.min(likePool.length - 1, Math.floor(r1 * likePool.length))];
    return {
      h: hate,
      up: { [like]: Math.round(BASE * 1e6) / 1e6 },
      sw: {},
      n: 0,
    };
  }

  /* 简短口味描述，如「固执 (+20% 攻 / -20% 特攻)」或「未开口味 (???)」 */
  function formatTaste(taste, short) {
    if (!taste || !taste.h) return short ? '未开' : '未开口味 (???)';
    const nat = natureOf(taste);
    const upParts = ups(taste).map((k) => '+' + Math.round(eff(taste.up[k]) * 1000) / 10 + '%' + (short ? META[k].short : META[k].name));
    const dnPart = '-20%' + (short ? META[taste.h].short : META[taste.h].name);
    const detail = (upParts.length ? upParts.join(' ') + ' / ' : '') + dnPart;
    return (nat && nat.name ? nat.name + ' ' : '') + '(' + detail + ')';
  }

  /* ---------- 彩虹方块确定性预测 ---------- */
  function tdOf(mon) {
    const v = Math.floor(+(mon && mon.td) || 0);
    return Number.isFinite(v) && v >= 0 ? v : 0;
  }

  /* 链式预测未来 count 颗彩虹宝可方块的结果 */
  function forecast(s, mon, count) {
    if (!s || !mon || !mon.uid || typeof s.roll !== 'function') return [];
    const n = Math.max(1, Math.min(500, Math.floor(count || 10)));
    const td0 = tdOf(mon);
    let cur = mon.taste && valid(mon.taste) ? mon.taste : null;
    const rows = [];
    for (let i = 0; i < n; i++) {
      const td = td0 + i;
      let sub = 0;
      const next = draw(cur, () => {
        const r = s.roll('taste', mon.uid + ':' + td, sub);
        sub++;
        return r;
      });
      const like = ups(next)[0];
      const nat = natureOf(next);
      rows.push({
        step: i + 1,
        td,
        hate: next.h,
        like,
        nature: nat ? nat.name : '',
        taste: next,
      });
      cur = next;
    }
    return rows;
  }

  /* 规则匹配：
   * rule = { mode: 'exact' | 'hate', like: 'atk' | '', hates: ['spa', ...] }
   * - exact: 同时匹配喜欢的口味（若指定）和讨厌的口味（若指定）
   * - hate:  实用模式：只需讨厌项落在 hates 中，且讨厌项不是目标 like（喜欢项可吃彩色方块转）
   */
  function matches(row, rule) {
    if (!row || !rule) return false;
    const hates = arr(rule.hates).filter((k) => !!META[k]);
    const like = rule.like && META[rule.like] ? rule.like : '';
    if (hates.length && hates.indexOf(row.hate) < 0) return false;
    if (like && row.hate === like) return false;
    if (rule.mode === 'exact' && like && row.like !== like) return false;
    return true;
  }

  function findMatches(s, mon, rule, limit, maxHits) {
    const cap = Math.max(1, Math.min(500, Math.floor(limit || 200)));
    const want = Math.max(1, Math.min(20, Math.floor(maxHits || 5)));
    const rows = forecast(s, mon, cap);
    const hits = [];
    for (const r of rows) {
      if (matches(r, rule)) {
        hits.push(r);
        if (hits.length >= want) break;
      }
    }
    return { hits, scanned: rows.length, rows };
  }

  /* ---------- 彩色方块喂食与转口味模拟 ---------- */
  function planFeed(taste, targetStat) {
    if (!META[targetStat]) return { ok: false, no: 'bad', steps: 0, bp: 0, curve: [], milestones: {} };
    if (!taste || !taste.h) return { ok: false, no: 'none', steps: 0, bp: 0, curve: [], milestones: {} };
    if (taste.h === targetStat) return { ok: false, no: 'hate', steps: 0, bp: 0, curve: [], milestones: {} };
    let cur = taste;
    const startPct = eff((cur.up && cur.up[targetStat]) || 0) * 100;
    const curve = [];
    const milestones = { p15: startPct >= 15 - 1e-6 ? 0 : null, p18: startPct >= 18 - 1e-6 ? 0 : null, p20: startPct >= 20 - 1e-6 ? 0 : null };
    let step = 0;
    let prevPct = startPct;
    while (step < 80) {
      const r = feed(cur, targetStat);
      if (r.no) break;
      step++;
      cur = r.t;
      const pct = eff((cur.up && cur.up[targetStat]) || 0) * 100;
      const others = ups(cur).filter((k) => k !== targetStat).map((k) => ({ stat: k, pct: eff(cur.up[k]) * 100 }));
      curve.push({
        step,
        pct: Math.round(pct * 100) / 100,
        delta: Math.round((pct - prevPct) * 100) / 100,
        mult: mult(cur, targetStat),
        others,
        reset: r.reset || null,
      });
      if (milestones.p15 == null && pct >= 15 - 1e-6) milestones.p15 = step;
      if (milestones.p18 == null && pct >= 18 - 1e-6) milestones.p18 = step;
      if (milestones.p20 == null && pct >= 20 - 1e-6) milestones.p20 = step;
      prevPct = pct;
    }
    return {
      ok: true,
      no: null,
      startPct: Math.round(startPct * 100) / 100,
      endPct: Math.round(prevPct * 100) / 100,
      steps: step,
      bp: step * CFG.BP_COLOR,
      curve,
      milestones,
      finalTaste: cur,
    };
  }

  /* 综合对比「当前直接喂/转口味」vs「先吃 k 颗彩虹再喂满目标能力」的总 BP 与消耗 */
  function comparePlans(s, mon, targetStat, acceptHates, scanLimit) {
    if (!META[targetStat]) return { direct: null, bestBp: null, bestExact: null, bestFewRainbow: null, candidates: [] };
    const hates = arr(acceptHates).filter((k) => !!META[k] && k !== targetStat);
    const hateOk = (h) => h !== targetStat && (!hates.length || hates.indexOf(h) >= 0);

    let direct = null;
    if (mon && mon.taste && valid(mon.taste) && hateOk(mon.taste.h)) {
      const pf = planFeed(mon.taste, targetStat);
      if (pf.ok) {
        direct = {
          kind: 'direct',
          rainbow: 0,
          color: pf.steps,
          totalBp: pf.bp,
          hate: mon.taste.h,
          like: ups(mon.taste)[0] || targetStat,
          nature: (natureOf(mon.taste) || {}).name || '',
          exact: ups(mon.taste)[0] === targetStat,
          milestones: pf.milestones,
          feed: pf,
        };
      }
    }

    const rows = forecast(s, mon, scanLimit || 60);
    const candidates = [];
    for (const r of rows) {
      if (!hateOk(r.hate)) continue;
      const pf = planFeed(r.taste, targetStat);
      if (!pf.ok) continue;
      const totalBp = r.step * CFG.BP_RAINBOW + pf.bp;
      candidates.push({
        kind: 'rainbow',
        step: r.step,
        td: r.td,
        rainbow: r.step,
        color: pf.steps,
        totalBp,
        hate: r.hate,
        like: r.like,
        nature: r.nature,
        exact: r.like === targetStat,
        milestones: pf.milestones,
        taste: r.taste,
      });
    }

    const all = (direct ? [direct] : []).concat(candidates);
    const bestBp = all.length ? all.reduce((a, b) => (b.totalBp < a.totalBp || (b.totalBp === a.totalBp && b.rainbow < a.rainbow) ? b : a)) : null;
    const bestExact = candidates.find((c) => c.exact) || null;
    const bestFewRainbow = candidates[0] || null;
    return { direct, bestBp, bestExact, bestFewRainbow, candidates: candidates.slice(0, 8) };
  }

  /* 背包库存统计 */
  function inventory(s) {
    const items = (s && s.items) || {};
    const n = (k) => Math.max(0, Math.floor(+items[k] || 0));
    const colors = {};
    for (const k of ORDER) colors[k] = n(META[k].item);
    return {
      rainbow: n(RAINBOW_ITEM),
      colors,
      bp: Math.max(0, Math.floor(+((s && s.tower && s.tower.bp) || (s && s.bp) || 0))),
    };
  }

  /* 全盒/主力扫描：找出未来 maxSteps 颗彩虹内能出「目标精准」或「可用讨厌项」的宝可梦 */
  function scanRoster(s, mons, opts) {
    if (!s || typeof s.roll !== 'function') return [];
    opts = opts || {};
    const maxSteps = Math.max(1, Math.min(20, Math.floor(opts.maxSteps || 3)));
    const like = opts.like && META[opts.like] ? opts.like : '';
    const hates = arr(opts.hates).filter((k) => !!META[k]);
    const mode = opts.mode === 'exact' ? 'exact' : 'hate';
    const onlyUnopened = !!opts.onlyUnopened;
    const out = [];
    for (const m of arr(mons)) {
      if (!m || !m.uid) continue;
      if (onlyUnopened && m.taste && m.taste.h) continue;
      const rows = forecast(s, m, maxSteps);
      const hit = rows.find((r) => matches(r, { mode, like, hates }));
      if (hit) out.push({ mon: m, hit, td: tdOf(m) });
    }
    out.sort((a, b) => (a.hit.step - b.hit.step) || ((b.mon.level || 0) - (a.mon.level || 0)) || ((b.mon.rank || 0) - (a.mon.rank || 0)));
    return out;
  }

  Object.defineProperty(window, Symbol.for('pc.pb.m'), {
    value: {ORDER,META,CFG,eff,planFeed,formatTaste,findMatches,comparePlans,inventory,scanRoster},
    configurable: true,
    enumerable: false,
    writable: false
  });
})();
