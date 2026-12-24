/* PokeCatch传说精英 —— 培养目标（宝石缺口核算）。
 *
 * 游戏的升星（培养）规则（Underground.rankOf / rankSplit）：
 *   · 升一级星要「任意一种自己属性的宝石」共 N 颗，N = 目标星级（0→1 要 1 颗，1→2 要 2 颗…）；
 *   · 宝石的稀有度就是宝可梦自己的稀有度：常见宝可梦只能吃常见宝石，稀有宝可梦只能吃稀有宝石；
 *   · 宝石可以同属性 3:1 往上合（普通→少见→稀有），但稀有→传说合不了（GEM_FUSE_TOP = 2）；
 *   · 升星会把等级打回 5 级，所以要练到 100 级才能升。
 *
 * 这里做的是「计划」而不是改存档：把选中的几只宝可梦当成一个整体，
 * 从低稀有度到高稀有度依次分配手上的宝石，低阶用不完的才按 3:1 折上去，
 * 于是「低阶宝石自己也要用」的情况会自动只算剩余部分，并标出来。
 */
(function (root) {
  'use strict';
  const PCC = root.PCC = root.PCC || {};
  const { esc } = PCC.util;
  const dex = PCC.dex, store = PCC.store, ui = PCC.ui, H = PCC.html;
  const arr = (x) => (Array.isArray(x) ? x : []);
  const save = () => PCC.app && PCC.app.save;

  const TIERS = ['常见', '少见', '稀有', '传说', '至尊'];
  const DEF = { uids: [], goal: 'max', fuseMode: 'leftover', allocation:'smart', shown: 30, shinyOnly: true };
  const st = Object.assign({}, DEF);

  function loadCfg() {
    const c = store.get('gemPlanCfg');
    if (!c || typeof c !== 'object') return;
    if (Array.isArray(c.uids)) st.uids = c.uids.map(String).slice(0, 24);
    if (c.goal === 'next' || c.goal === 'max') st.goal = c.goal;
    if (c.fuseMode === 'off' || c.fuseMode === 'leftover') st.fuseMode = c.fuseMode;
    if (c.allocation==='order'||c.allocation==='smart') st.allocation=c.allocation;
    if (typeof c.shinyOnly === 'boolean') st.shinyOnly = c.shinyOnly;
  }
  function saveCfg() {
    store.set('gemPlanCfg', { uids: st.uids.slice(), goal: st.goal, fuseMode: st.fuseMode, allocation:st.allocation, shinyOnly: st.shinyOnly });
  }

  /* ---------- 规则 ---------- */
  function cfg() {
    const u = (PCC.data && PCC.data.under) || {};
    return {
      rankMax: Math.max(1, Math.min(9, Math.floor(+u.rankMax || 5))),
      fuse: Math.max(2, Math.floor(+u.gemFuse || 3)),
      top: Math.max(0, Math.min(3, Math.floor(u.gemFuseTop == null ? 2 : +u.gemFuseTop))),
    };
  }
  /* 玩家手上的全部宝可梦：盒子里、寄养中的、派去地下通道探险的。
   * 派出去的会被 takeOutMon 从 S.mons 里摘走，只留在 S.under.slots[].mons，
   * 所以只读 S.mons 会漏掉「正在队伍里干活」的那些。 */
  function monIndex(s) {
    const by = new Map(), where = new Map();
    const put = (m, tag) => {
      if (!m || m.uid == null) return;
      const uid = String(m.uid);
      if (by.has(uid)) { if (tag && !where.get(uid)) where.set(uid, tag); return; }
      by.set(uid, m);
      if (tag) where.set(uid, tag);
    };
    arr(s && s.mons).forEach((m) => put(m, ''));
    arr(s && s.pension && s.pension.mons).forEach((x) => put(x && x.mon, '寄养中'));
    arr(s && s.under && s.under.slots).forEach((sl) => arr(sl && sl.mons).forEach((m) => { if (m && !m.lent) put(m, '地下通道'); }));
    arr(s && s.team).forEach((u) => {
      const uid = String(u);
      if (by.has(uid) && !where.get(uid)) where.set(uid, '冒险队伍');
    });
    return { by, where };
  }

  const tierOf = (id) => dex.gemTier(id);
  const keyTier = (k) => +String(k).split(':')[1] || 0;
  const keyType = (k) => String(k).split(':')[0];
  const gemName = (k) => dex.gemName(k);

  /* 升星要多少颗：N = 目标星级；'max' 是从现在升到满星的累计 */
  function needOf(rank, goal) {
    const { rankMax } = cfg();
    if (goal === 'next') return rank >= rankMax ? 0 : rank + 1;
    let n = 0;
    for (let k = rank + 1; k <= rankMax; k++) n += k;
    return n;
  }

  /* ---------- 核心：把选中的目标当成一个整体分配宝石 ---------- */
  // 每颗宝石只能分给一个目标。缺少某一属性时，沿双属性目标查找一条可调整的分配链。
  // 调整成功时现有目标的颗数保持不变，所以同一档内始终尊重用户的先后顺序。
  function distributeTier(list,pool,goal,strategy,higher){
    const free=k=>(pool[k]?.own||0)+(pool[k]?.fused||0)-(allocated.get(k)||0);
    const orders=list.map(t=>({keys:[...new Set(t.keys)],need:needOf(t.rank,goal),pay:{}}));
    const allocated=new Map();
    const assign=(r,k,amount)=>{
      r.pay[k]=(r.pay[k]||0)+amount;
      allocated.set(k,(allocated.get(k)||0)+amount);
    };
    const priority=k=>{
      const own=Math.max(0,(pool[k]?.own||0)-(allocated.get(k)||0));
      const unneeded=!(higher.has(keyType(k)));
      return free(k)+(strategy==='native'&&own?1e5:0)+(strategy==='preserve'&&unneeded?1e5:0);
    };
    function augment(r,seen) {
      const keys=r.keys.filter(k=>!seen.has(k)).sort((a,b)=>priority(b)-priority(a));
      for(const k of keys) if(free(k)>0){assign(r,k,1);return true;}
      for(const k of keys){
        if(seen.has(k))continue;
        seen.add(k);
        for(const old of orders) {
          if(old===r||!old.pay[k])continue;
          if(augment(old,seen)){assign(old,k,-1);assign(r,k,1);return true;}
        }
      }
      return false;
    }
    for(const r of orders){
      for(let j=0;j<r.need;j++)if(!augment(r,new Set()))break;
    }
    return orders.map(x=>x.pay);
  }
  function recipesFor(rows,inv,ratio){
    const need={};
    for(const r of rows)for(const [k,n] of Object.entries(r.taken))need[k]=(need[k]||0)+n;
    const steps=[];
    for(let tier=TIERS.length-1;tier>0;tier--){
      for(const k of Object.keys(need))if(keyTier(k)===tier){
        const n=Math.max(0,need[k]-Math.max(0,Math.floor(+inv[k]||0)));
        if(!n)continue;
        const from=keyType(k)+':'+(tier-1),cost=n*ratio;
        steps.push({from,to:k,n,cost});need[from]=(need[from]||0)+cost;
      }
    }
    return steps.reverse();
  }
  function analyze(s,uids,opt={}){
    const distinct=[...new Set(arr(uids).map(String))].slice(0,24);
    const base=allocate(s,distinct,opt||{},'order');
    if(!base.rows.length||opt?.allocation==='order')return base;
    const tests=[base,allocate(s,distinct,opt||{},'native')];
    if(base.mode!=='off'&&base.rows.some(r=>r.keys.length>1)){
      tests.push(allocate(s,distinct,opt||{},'preserve'));
    }
    const cost=x=>x.recipes.reduce((v,t)=>v+t.cost,0);
    tests.sort((a,b)=>{
      const delta=a.totalShort-b.totalShort;
      if(delta)return delta;
      for(let i=0;i<a.rows.length;i++){
        const diff=a.rows[i].short-b.rows[i].short;
        if(diff)return diff;
      }
      return cost(a)-cost(b);
    });
    const best=tests[0];
    best.saved=base.totalShort-best.totalShort;
    best.savedGems=Math.max(0,cost(base)-cost(best));
    return best;
  }


  function allocate(s, uids, opt, strategy) {
    opt = opt || {};
    const C = cfg();
    const goal = opt.goal === 'next' ? 'next' : 'max';
    const mode = opt.fuseMode === 'off' ? 'off' : 'leftover';
    const inv = (s && s.under && s.under.gems) || {};

    const idx = monIndex(s);
    const byUid = idx.by;

    // 只有游戏当前宝石池包含的同属性目标才能合成。关闭折算时不消耗低阶库存。
    const pools = PCC.underground.gemKinds(s);
    const canFuse = (type, next) => mode !== 'off' && next <= C.top && !!pools[next]?.includes(type + ':' + next);
    const picked = [];
    arr(uids).forEach((uid, i) => {
      const m = byUid.get(String(uid));
      if (!m) return;
      const tier = tierOf(m.id);
      picked.push({
        uid: String(uid), id: m.id, name: dex.name(m.id), shiny: !!m.shiny, legend: dex.isLegend(m.id),
        where: idx.where.get(String(uid)) || '', level: +m.level || 1,
        rank: Math.max(0, Math.floor(+m.rank || 0)), tier, types: dex.types(m.id),
        keys: dex.gemKeys(m.id), order: i,
      });
    });

    /* 库存：每个 key 分成「自己本来就有的」和「低阶折上来的」两堆，花的时候先花自己的 */
    const pool = {};
    Object.keys(inv).forEach((k) => { const n = Math.floor(+inv[k] || 0); if (n > 0) pool[k] = { own: n, fused: 0 }; });
    const spent = {};        // key -> [{ uid, n }]
    const rows = [];
    let carry = null;
    const leftovers={};

    for (let tier = 0; tier < TIERS.length; tier++) {
      if (carry) for (const k of Object.keys(carry)) {
        const p = pool[k] || (pool[k] = { own: 0, fused: 0 });
        p.fused += carry[k];
      }
      const list = picked.filter((x) => x.tier === tier);
      const futureTypes=new Set(picked.filter(x=>x.tier>tier&&x.tier<=C.top&&needOf(x.rank,goal)>0).flatMap(x=>x.types));
      const planned=strategy==='order'?null:distributeTier(list,pool,goal,strategy,futureTypes);
      for (const [index,t] of list.entries()) {
        const need = needOf(t.rank, goal);
        const avail = (k) => { const p = pool[k]; return p ? p.own + p.fused : 0; };
        const have = t.keys.reduce((n, k) => n + avail(k), 0);
        let left = need, fusedUsed = 0, ownUsed = 0;
        const taken = {}, srcLeft = {};
        for (const k of t.keys) srcLeft[k] = avail(k);
        /* 游戏自己也是挑数量最多的那种先扣，避免把一种宝石榨干 */
        const order = t.keys.slice().sort((a, b) => avail(b) - avail(a));
        for (const k of order) {
          if (left <= 0) break;
          const p = pool[k];
          if (!p) continue;
          const total = p.own + p.fused;
          if (total <= 0) continue;
          const take = Math.min(left,total,planned?(planned[index][k]||0):left);
          if(!take)continue;
          const ownTake = Math.min(take, p.own);
          const fuseTake = take - ownTake;
          p.own -= ownTake; p.fused -= fuseTake;
          ownUsed += ownTake; fusedUsed += fuseTake;
          taken[k] = (taken[k] || 0) + take;
          (spent[k] = spent[k] || []).push({ uid: t.uid, n: take });
          left -= take;
        }
        rows.push({
          uid: t.uid, id: t.id, name: t.name, shiny: t.shiny, legend: t.legend, where: t.where, level: t.level, rank: t.rank,
          /* 除神兽/幻兽外，非闪光个体不值得投宝石 */ worthless: !t.shiny && !t.legend,
          tier, types: t.types, keys: t.keys, order: t.order, need, have, used: need - left, short: left,
          taken, ownUsed, fusedUsed, srcLeft,
        });
      }
      for(const [k,x] of Object.entries(pool))if(keyTier(k)===tier)leftovers[k]=x.own+x.fused;
      /* 本档用不完的，按 3:1 折到上一档（最多折到 GEM_FUSE_TOP 那档） */
      carry = null;
      const next = tier + 1;
      if (mode !== 'off' && next <= C.top) {
        carry = {};
        for (const k of Object.keys(pool)) {
          if (keyTier(k) !== tier || !canFuse(keyType(k), next)) continue;
          const p = pool[k];
          const rest = p.own + p.fused;
          const n = Math.floor(rest / C.fuse);
          if (n <= 0) continue;
          let cut = n * C.fuse;
          const fromFused = Math.min(cut, p.fused);
          p.fused -= fromFused; cut -= fromFused;
          p.own -= cut;
          const to = keyType(k) + ':' + next;
          carry[to] = (carry[to] || 0) + n;
        }
      }
    }

    /* ---------- 标注：谁抢了谁、哪些低阶宝石被占用而没折算 ---------- */
    const nameOf = new Map(rows.map((r) => [r.uid, r.name]));
    rows.forEach((r) => {
      let possible = r.types.slice();
      r.fuseFrom = [];
      for (let i = r.tier; i > 0; i--) {
        possible = possible.filter(ty => canFuse(ty, i));
        if (!possible.length) break;
        r.fuseFrom.push(i - 1);
      }
      r.reserved = [];       // 本来能折上来、但被低阶目标占用的
      r.rivals = [];         // 同档、属性重叠的目标
      for (const ty of r.types) {
        for (let s = r.tier - 1; s >= 0 && canFuse(ty, s + 1); s--) {
          const k = ty + ':' + s;
          const uses = spent[k];
          if (!uses) continue;
          const others = uses.filter((u) => u.uid !== r.uid);
          if (!others.length) continue;
          const byName = {};
          others.forEach((u) => { byName[nameOf.get(u.uid) || '?'] = (byName[nameOf.get(u.uid) || '?'] || 0) + u.n; });
          r.reserved.push({key:k,by:byName,remaining:leftovers[k]||0});
        }
      }
      rows.forEach((o) => {
        if (o === r || o.tier !== r.tier) return;
        const share = o.types.filter((t) => r.types.indexOf(t) >= 0);
        if (share.length) r.rivals.push({ uid: o.uid, name: o.name, types: share, ahead: o.order < r.order });
      });
    });

    rows.sort((a,b)=>a.order-b.order);
    const totalNeed = rows.reduce((n, r) => n + r.need, 0);
    const totalShort = rows.reduce((n, r) => n + r.short, 0);
    return {ok:true, goal, mode, rows, pool, inv, totalNeed, totalShort, strategy, recipes:recipesFor(rows,inv,C.fuse), rankMax: C.rankMax, fuse: C.fuse, top: C.top };
  }

  function shortText(s) {
    if (!s || !st.uids.length) return null;
    const calc = () => analyze(s, st.uids, { goal: st.goal, fuseMode: st.fuseMode, allocation:st.allocation });
    const out = PCC.app && PCC.app.memo ? PCC.app.memo('gemShort', calc) : calc();
    if (!out.rows.length) return null;
    const bad = out.rows.filter((r) => r.worthless).length;
    return { text: out.rows.length + ' 只待培养' + (bad ? '（' + bad + ' 只非闪光）' : '') + ' · ' +
      (out.totalShort ? '还差 ' + out.totalShort + ' 颗' : '宝石已够') };
  }

  /* ---------- 视图 ---------- */
  PCC.views.gem = function () {
    const s = save();
    if (!s) return H.noSave();
    const out = analyze(s, st.uids, { goal: st.goal, fuseMode: st.fuseMode, allocation:st.allocation });
    /* 存档里已经没有的（放生/换掉了）顺手清掉 */
    if (out.rows.length !== st.uids.length) { st.uids = out.rows.map((r) => r.uid); saveCfg(); }
    const C = cfg();
    const inv = out.inv;

    let h = '<div class="card">';
    h += '<div class="title"><span>培养目标</span><span class="sp"></span><small>' +
      (out.rows.length ? (out.totalShort ? '还差 ' + out.totalShort + ' 颗' : '宝石已够') : '还没选') + '</small></div>';
    h += '<div class="meta">每次升星要先练到 100 级，消耗的宝石数等于目标星级。双属性可以混用。' +
      '同属性 ' + C.fuse + ' 合 1，最高合到' + esc(TIERS[C.top]) + '，只计当前可合成的属性。' +
      '普通超级形态使用常规宝石，至尊形态单独计算。</div>';

    h+='<div class="acts"><button type="button" class="btn small" data-tab="training">练到目标等级需要多少糖果 ›</button></div>';
    h += '<div class="line"><span>算到哪里</span><span style="display:inline-flex;gap:6px">' +
      [['max', '升满 ★' + C.rankMax], ['next', '只算下一星']].map(([k, t]) =>
        '<button class="btn small' + (st.goal === k ? ' main' : '') + '" data-act="gem-goal" data-goal="' + k + '" type="button">' + t + '</button>').join('') +
      '</span></div>';
    h += '<div class="line"><span>低阶宝石</span><span style="display:inline-flex;gap:6px">' +
      [['leftover', '用剩的才折算'], ['off', '完全不折算']].map(([k, t]) =>
        '<button class="btn small' + (st.fuseMode === k ? ' main' : '') + '" data-act="gem-fuse" data-mode="' + k + '" type="button">' + t + '</button>').join('') +
      '</span></div>';

    h+='<div class="line"><span>双属性分配</span><span style="display:inline-flex;gap:6px">'+
      [['smart','协调分配'],['order','先到先选']].map(([k,t])=>'<button class="btn small'+(st.allocation===k?' main':'')+'" data-act="gem-allocate" data-mode="'+k+'" type="button">'+t+'</button>').join('')+'</span></div>';
    if(st.allocation==='smart')h+='<div class="meta">有多个目标共用宝石时，先试着改用另一种属性。比较总缺口、目标顺序和合成用量。'+(out.saved?'这次能少缺 '+out.saved+' 颗。':out.savedGems?'这次可节约 '+out.savedGems+' 颗合成材料。':'')+'</div>';
    if(out.recipes.length)h+='<div class="guide-tip"><b>按需合成 · 从低阶开始</b>'+
      out.recipes.map(x=>'<div style="display:flex;flex-wrap:wrap;align-items:center;gap:5px">'+H.gem(x.from,x.cost)+' → '+H.gem(x.to,x.n)+'</div>').join('')+
      '<div class="meta">只列出本次分配会用到的合成量。升级时按下方数量手选属性，未执行任何消耗。</div></div>';
    const counts = Array(TIERS.length).fill(0);
    Object.keys(inv).forEach((k) => { const n = Math.floor(+inv[k] || 0); if (n > 0 && keyTier(k) in counts) counts[keyTier(k)] += n; });
    h += '<div class="line"><span>宝石库存</span><span>' + counts.map((n, i) => esc(TIERS[i]) + ' ' + n).join(' · ') + '</span></div>';
    h += '</div>';

    if (!out.rows.length) {
      h += '<div class="card"><div class="empty">下面挑一只宝可梦加进来，插件会算它还差多少宝石。</div></div>';
    } else {
      h += targetHtml(out);
    }
    h += pickHtml(s, out);
    return h;
  };

  function targetHtml(out) {
    const C = cfg();
    let h = '<div class="card">';
    h += '<div class="title"><span>今天要养的</span><span class="sp"></span><small>排在前面的先用</small></div>';
    if (out.mode === 'off') h += '<div class="meta">当前按「完全不折算」算：低阶宝石只留给低阶目标。</div>';
    out.rows.forEach((r, i) => {
      const done = r.need === 0;
      h += '<div style="margin-top:9px;padding-top:7px;border-top:1px solid var(--line)">';
      h += '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:5px">' +
        '<b>' + (i + 1) + '.</b>' + (r.id ? H.spr(r.id, r.shiny) : '') + (r.shiny ? '✨' : '') + esc(r.name) +
        '<small>Lv' + r.level + ' · ★' + r.rank + '</small>' + H.tag(TIERS[r.tier], r.tier >= 2 ? 'hot' : '') +
        (r.shiny ? H.tag('闪光', 'gold') : (r.legend ? H.tag('神兽', 'gold') : H.tag('非闪光', 'warn'))) +
        (r.where ? H.tag(r.where, '') : '') +
        '<small>' + r.types.map((t) => esc(dex.typeName(t))).join(' / ') + '</small>' +
        '<span style="margin-left:auto">' + (done ? '<small>已满星</small>' : (r.short ? '还差 <b>' + r.short + '</b> 颗' : '<small>够了</small>')) + '</span>' +
        '</div>';
      if (!done) {
        h += '<div class="meta">要 ' + r.need + ' 颗 · 可用 ' + r.have +
          (r.fusedUsed ? '（其中 ' + r.fusedUsed + ' 颗是低阶折上来的）' : '') + ' · 已备 ' + r.used + ' 颗</div>';
        const keys = Object.keys(r.taken);
        if (keys.length) h += '<div style="display:flex;flex-wrap:wrap;gap:7px;margin-top:3px">' +
          keys.map((k) => H.gem(k, r.taken[k])).join('') + '</div>';
        if (r.short) {
          const alt = r.fuseFrom.map(t => TIERS[t] + ' ' + (r.short * out.fuse ** (r.tier - t)));
          h += '<div class="meta">缺口：' + r.short + ' 颗 ' + esc(TIERS[r.tier]) + '（' +
            r.types.map((t) => esc(dex.typeName(t))).join(' / ') + ' 任一）' +
            (alt.length ? '，等于 ' + alt.join(' 或') : (r.tier > C.top ? '，此档不可合成' : '')) + '</div>';
        }
        if (r.level < 100) h += '<div class="note warn">还没到 100 级，升星前要先练满。</div>';
        if (r.where === '地下通道' || r.where === '寄养中') h += '<div class="note">现在在' + esc(r.where) +
          '，宝石照算，但要等它回来（收回探险队 / 从寄养取回）才升得了星。</div>';
        if (r.worthless) h += '<div class="note warn">这是<b>普通颜色</b>个体。如还要培养同种闪光，记得为它保留共用的宝石。</div>';
      }
      if (r.reserved.length) {
        const fuse = out.fuse;
        h += '<div class="note">' + r.reserved.map((x) => {
          const left=x.remaining;
          const up = out.mode === 'off' ? 0 : Math.floor(left / fuse);
          const who = Object.keys(x.by).map((n) => '「' + n + '」用掉 ' + x.by[n] + ' 颗').join('、');
          return esc(gemName(x.key)) + ' 被 ' + who + '，本档按计划使用后剩下 ' + left + ' 颗' +
            (up > 0 ? '（折上来 ' + up + ' 颗）' : '（不到 ' + fuse + ' 颗，折不上来）');
        }).join('；') + (out.mode === 'off' ? '。当前设成不折算。' : '。') + '</div>';
      }
      if (r.rivals.length) {
        h += '<div class="note">同档同属性 · ' + r.rivals.map((x) =>
          (x.ahead ? '「' + x.name + '」先挑' : '这只先挑，剩下的才轮到「' + x.name + '」') +
          '（抢' + x.types.map((t) => dex.typeName(t)).join('/') + '）').join('；') + '</div>';
      }
      h += '<div class="acts">' +
        '<button class="btn small" data-act="gem-up" data-uid="' + esc(r.uid) + '" type="button"' + (i === 0 ? ' disabled' : '') + '>↑ 提前</button>' +
        '<button class="btn small" data-act="gem-down" data-uid="' + esc(r.uid) + '" type="button"' + (i === out.rows.length - 1 ? ' disabled' : '') + '>↓ 往后</button>' +
        '<button class="btn small" data-act="gem-del" data-uid="' + esc(r.uid) + '" type="button">移除</button>' +
        '</div>';
      h += '</div>';
    });
    h += '<div class="note" style="margin-top:9px">同档目标按列表顺序优先分配，属性相同会共用库存。' +
      (out.mode === 'off' ? '本次仅按现有库存计算。' : '先满足低阶目标，再把剩余的宝石折算到可合成的档位。') +
      '「' + esc(TIERS[Math.min(3, C.top)]) + '」以上的宝石无法合成。</div>';
    h += '</div>';
    return h;
  }

  function pickHtml(s, out) {
    const q = String(ui.query('gemq') || '').trim().toLowerCase();
    const tier = st.tier == null ? -1 : st.tier;
    const chosen = new Set(st.uids);
    const idx = monIndex(s);
    let list = Array.from(idx.by.values());
    if (tier >= 0) list = list.filter((m) => tierOf(m.id) === tier);
    if (st.shinyOnly) list = list.filter((m) => m.shiny || dex.isLegend(m.id));
    if (q) {
      list = list.filter((m) => {
        const name = dex.name(m.id) || '';
        return name.toLowerCase().indexOf(q) >= 0 || String(dex.num(m.id)).indexOf(q) >= 0 ||
          String(m.id) === q || String(dex.no(m.id)).toLowerCase().indexOf(q) >= 0;
      });
    }
    list = list.slice().sort((a, b) => ((b.shiny ? 1 : 0) - (a.shiny ? 1 : 0)) || (tierOf(b.id) - tierOf(a.id)) || ((+b.level || 0) - (+a.level || 0)) ||
      ((+b.rank || 0) - (+a.rank || 0)) || (dex.num(a.id) - dex.num(b.id)));

    let h = '<div class="card">';
    h += '<div class="title"><span>加一只进来</span><span class="sp"></span><small>' + list.length + ' 只可选' +
      (st.shinyOnly ? '' : ' · ✨' + list.filter((m) => m.shiny).length) + '</small></div>';
    h += '<div class="meta">盒子里、寄养中、派去地下通道探险的都会被搜到，行尾标着它现在在哪。</div>';
    h += '<input class="search" style="margin-top:6px" type="text" autocomplete="off" spellcheck="false" data-input="gemq" value="' +
      esc(ui.query('gemq') || '') + '" placeholder="搜名字或图鉴号">';
    h += '<div class="line"><span>只看</span><span style="display:inline-flex;gap:6px">' +
      [['1', '✨闪光 / 神兽'], ['0', '全部个体']].map(([v, t]) =>
        '<button class="btn small' + ((st.shinyOnly ? '1' : '0') === v ? ' main' : '') + '" data-act="gem-shiny" data-on="' + v + '" type="button">' + t + '</button>').join('') +
      '</span></div>';
    h += '<div class="seg compact">' +
      [['-1', '全部']].concat(TIERS.map((t, i) => [String(i), t])).map(([v, t]) =>
        '<button type="button" data-act="gem-tier" data-tier="' + v + '" class="' + (+v === tier ? 'on' : '') + '">' + esc(t) + '</button>').join('') +
      '</div>';
    const C = cfg();
    const shown = list.slice(0, st.shown);
    if (!shown.length) return h + '<div class="empty">' +
      (st.shinyOnly ? '这里没有闪光/神兽个体。点「全部个体」可以看没闪光的。' : '没有符合条件的宝可梦。') + '</div></div>';
    shown.forEach((m) => {
      const rank = Math.max(0, Math.floor(+m.rank || 0));
      const t = tierOf(m.id);
      const next = needOf(rank, 'next'), full = needOf(rank, 'max');
      const loc = idx.where.get(String(m.uid)) || '';
      const has = chosen.has(String(m.uid));
      h += '<div style="display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin-top:7px">' +
        (m.id ? H.spr(m.id, m.shiny) : '') + (m.shiny ? '✨' : '') + esc(dex.name(m.id)) +
        '<small>Lv' + (+m.level || 1) + (rank ? ' · ★' + rank : '') + '</small>' + H.tag(TIERS[t], t >= 2 ? 'hot' : '') +
        (m.shiny ? H.tag('闪光', 'gold') : (dex.isLegend(m.id) ? H.tag('神兽', 'gold') : H.tag('非闪光', 'warn'))) +
        (loc ? H.tag(loc, '') : '') +
        '<small>' + dex.types(m.id).map((k) => esc(dex.typeName(k))).join('/') + '</small>' +
        '<span style="margin-left:auto">' + (rank >= C.rankMax ? '<small>已满星</small>' :
          '<small>下一星 ' + next + ' · 升满 ' + full + '</small> <button class="btn small' + (has ? '' : ' main') +
          '" data-act="gem-add" data-uid="' + esc(String(m.uid)) + '" type="button"' + (has ? ' disabled' : '') + '>' +
          (has ? '已选' : '加入') + '</button>') + '</span></div>';
    });
    if (list.length > shown.length) {
      h += '<div class="acts"><button class="btn small" data-act="gem-more" type="button">再显示 ' +
        Math.min(60, list.length - shown.length) + ' 只</button></div>';
    }
    h += '</div>';
    return h;
  }

  /* ---------- 交互 ---------- */
  function move(uid, dir) {
    const i = st.uids.indexOf(uid);
    if (i < 0) return;
    const j = i + dir;
    if (j < 0 || j >= st.uids.length) return;
    st.uids.splice(j, 0, st.uids.splice(i, 1)[0]);
    saveCfg();
    ui.render(true);
  }

  Object.assign(ui.actions, {
    'gem-add': (d) => {
      const uid = String(d && d.uid);
      if (!uid || st.uids.indexOf(uid) >= 0) return;
      if (st.uids.length >= 24) { ui.toast({ key: 'gem', title: '最多 24 只', text: '先移除几只再选', ttl: 3000 }); return; }
      st.uids.push(uid);
      saveCfg();
      ui.render(true, '[data-input="gemq"]');
    },
    'gem-del': (d) => {
      st.uids = st.uids.filter((x) => x !== String(d && d.uid));
      saveCfg();
      ui.render(true);
    },
    'gem-up': (d) => move(String(d && d.uid), -1),
    'gem-down': (d) => move(String(d && d.uid), 1),
    'gem-goal': (d) => { st.goal = d && d.goal === 'next' ? 'next' : 'max'; saveCfg(); ui.render(true); },
    'gem-allocate': d=>{st.allocation=d?.mode==='order'?'order':'smart';saveCfg();ui.render(true);},
    'gem-fuse': (d) => { st.fuseMode = d && d.mode === 'off' ? 'off' : 'leftover'; saveCfg(); ui.render(true); },
    'gem-tier': (d) => { st.tier = d && d.tier != null ? +d.tier : -1; st.shown = 30; ui.render(true); },
    'gem-more': () => { st.shown = Math.min(300, st.shown + 60); ui.render(true); },
    'gem-shiny': (d) => { st.shinyOnly = !(d && String(d.on) === '0'); st.shown = 30; saveCfg(); ui.render(true); },
  });

  /* 导航磁贴上的那一行 */
  PCC.gems = { analyze, needOf, shortText, cfg, tierOf };

  loadCfg();
  store.ready?.then(loadCfg);
})(window);
