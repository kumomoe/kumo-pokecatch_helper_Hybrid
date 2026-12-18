/* PokeCatch小助手 —— 自动流程要问游戏的几件事：等级上限、每日活动的状态、糖果工厂的队伍、对战塔能爬几层。
 * 和别的引擎模块一样：全部在存档副本里问游戏自己的函数，不改动已载入的存档。
 * 同时用于扩展的沙盒页和 tools/ 下的 Node 脚本。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.PCCTasks = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function createTasks(booted) {
    const ns = booted.ns, G = ns.Game, A = ns.Adventure, S = ns.STORY, C = ns.CONFIG;
    const safe = (fn, fallback) => { try { const v = fn(); return v === undefined ? fallback : v; } catch (e) { return fallback; } };
    const brief = (m) => ({ uid: m.uid, id: m.id, level: m.level, rank: safe(() => G.rankOf(m), 0), shiny: !!m.shiny });
    let snapshot = null;
    function reset(snap) { snapshot = typeof snap === 'string' ? snap : JSON.stringify(G.S); }
    const need = () => { if (!snapshot) reset(); return snapshot; };
    const onCopy = (fn) => G.sandbox(JSON.parse(need()), fn);

    /* 这些宝可梦现在的等级、各自的等级上限、是不是已经到顶 */
    function levels(uids) {
      return onCopy(() => {
        const out = {};
        for (const uid of uids) {
          const m = G.getMon(uid)||G.S.pension?.mons?.find(q=>String(q.mon?.uid)===String(uid))?.mon;
          if (!m) continue;
          out[uid] = { id: m.id, level: m.level, cap: safe(() => G.capFor(m), C.MAX_LEVEL), capped: !!safe(() => G.capped(m), false), blocked: safe(() => G.can(m), null) ? 1 : 0 };
        }
        return { mons: out, cap: safe(() => G.levelCap(), C.MAX_LEVEL), max: C.MAX_LEVEL };
      });
    }

    /* 宝可梦升级：用背包里的经验糖果把一只喂到 goal 级（0 = 等级上限）要按哪几颗。
     * 在副本里真的喂一遍（游戏自己的 useItem），所以经验、等级上限、进化都按游戏的算。
     * 从经验最多的糖果试起，会让它超过目标等级的那种跳过、换小一号的；神奇糖果不用（那是独特道具）。
     * 喂到要进化的那一颗就停：只有一个去向的，那一颗算进去（游戏会自己播进化，喂完再重新算）；
     * 有几个去向的（游戏会弹窗问进化成哪一种），那一颗不喂。一次最多 max 颗。 */
    function candyLevel(uid, goal, max) {
      return onCopy(() => {
        const m = G.getMon(uid);
        if (!m) return { steps: [], n: 0 };
        const cap = safe(() => G.capFor(m), C.MAX_LEVEL), to = Math.min(goal > 0 ? goal : cap, cap), from = m.level;
        const keys = Object.keys(C.EXP_CANDIES || {}).map((key) => ({ key, xp: safe(() => G.expCandyXp(key), 0) })).filter((c) => c.xp > 0).sort((a, b) => b.xp - a.xp);
        const steps = [], limit = Math.max(1, max || 60), have = keys.reduce((s, c) => s + safe(() => G.itemCount(c.key), 0), 0);
        let n = 0, evolve = null, branch = false, xp = 0;
        const add = (key) => { const last = steps[steps.length - 1]; if (last && last.key === key) last.n++; else steps.push({ key, n: 1 }); n++; };
        while (m.level < to && !evolve && !branch && n < limit) {
          let used = false;
          for (const c of keys) {
            if (safe(() => G.itemCount(c.key), 0) <= 0) continue;
            const keep = { level: m.level, xp: m.xp, hp: m.hp };
            const r = safe(() => G.useItem(uid, c.key), null);
            if (!r) continue;
            const undo = () => { Object.assign(m, keep); G.addItem(c.key, 1); };
            if (m.level > to) { undo(); continue; }
            if (r.evolve) {
              const blocked = !!safe(() => G.evoBlocked(m, r.evolve.to), false) || !!m.shiny;
              if (!blocked && safe(() => G.levelEvolutions(m), []).length > 1) { undo(); branch = true; break; }
              if (!blocked) evolve = { to: r.evolve.to, name: (G.DEX[r.evolve.to] || {}).name || '' };
            }
            xp += r.amount || 0;
            add(c.key);
            used = true;
            break;
          }
          if (!used) break;
        }
        return { steps, n, from, level: m.level, goal: to, cap, xp, evolve, branch, have };
      });
    }

    /* 悬浮窗算经验用：这几只从 a 级升到 b 级一共要多少经验（每一级用游戏的 xpForNext）。list：[{ id, a, b }] */
    // 背包里的经验糖果按有界背包求解。先约去公因数，再按同余类维护单调队列。
    // 每种糖果只扫一遍总经验表，库存再多也不展开成单颗。神奇糖果不进入候选。
    function xpChoices(stock,need,money=false){
      const rows=stock.filter(x=>x.xp>0&&x.n>0&&(!money||x.price>0));
      const empty={items:[],xp:0,n:0,cost:0,missing:need,extra:0};
      const out=(counts)=>{
        const items=rows.map((x,i)=>({...x,n:counts[i]})).filter(x=>x.n>0);
        const sum=cb=>items.reduce((v,k)=>v+cb(k),0);
        const xp=sum(k=>k.xp*k.n);
        return {items,xp,n:sum(k=>k.n),cost:sum(k=>(k.price||0)*k.n),missing:Math.max(0,need-xp),extra:Math.max(0,xp-need)};
      };
      if(!(need>0)||!rows.length)return {best:empty,few:empty};
      const total=rows.reduce((v,x)=>v+x.n*x.xp,0);
      if(total<=need){const best=out(rows.map(x=>x.n));return {best,few:best};}
      const gcd=(a,b)=>{while(b){const t=a%b;a=b;b=t;}return a;};
      const unit=rows.reduce((v,x)=>gcd(v,x.xp),0);
      const target=Math.ceil(need/unit),ws=rows.map(x=>x.xp/unit);
      // 第一种足够的组合至多多出一颗最大规格的经验。
      const limit=Math.min(Math.floor(total/unit),target+Math.max(...ws)-1);
      if(!Number.isSafeInteger(limit)||limit>1600000)throw Error('本次经验区间过大，请先选择较近的目标等级。');
      let prev=new Float64Array(limit+1);prev.fill(Infinity);prev[0]=0;
      const choices=[],deque=new Int32Array(limit+1);
      for(const [i,w] of ws.entries()){
        const amount=Math.min(rows[i].n,Math.floor(limit/w)),price=money?rows[i].price:1;
        const next=new Float64Array(limit+1),counts=new Int32Array(limit+1);
        for(let r=0;r<w&&r<=limit;r++){
          let head=0,tail=0;
          for(let idx=r,t=0;idx<=limit;idx+=w,t++){
            while(head<tail&&deque[head]<t-amount)head++;
            if(Number.isFinite(prev[idx])){
              const now=prev[idx]-t*price;
              while(head<tail){
                const k=deque[tail-1];if(prev[r+k*w]-k*price<now)break;
                tail--;
              }
              deque[tail++]=t;
            }
            if(head===tail){next[idx]=Infinity;continue;}
            const k=deque[head];
            counts[idx]=t-k;
            next[idx]=prev[r+k*w]+counts[idx]*price;
          }
        }
        choices.push(counts);prev=next;
      }
      const resolve=idx=>{
        const counts=Array(rows.length).fill(0);
        for(let i=ws.length-1;i>=0;i--){counts[i]=choices[i][idx];idx-=counts[i]*ws[i];}
        return out(counts);
      };
      let first=-1,few=-1;
      for(let q=target;q<=limit;q++){
        if(!Number.isFinite(prev[q]))continue;
        if(first<0)first=q;
        if(few<0||prev[q]<prev[few])few=q;
      }
      if(first<0)throw Error('没有找到合法的糖果组合。');
      return {best:resolve(money?few:first),few:resolve(few)};
    }
    function trainPlan(a={}){
      return onCopy(()=>{
        const m=G.getMon(a.uid);
        if(!m)return {ok:false,reason:'这只队员已不在盒子中。'};
        const cap=G.capFor(m),goal=Math.max(m.level,Math.min(Math.floor(+a.goal||cap),cap));
        let need=0,evolution=null;
        for(let k=m.level;k<goal;k++){
          need+=G.xpForNext(k,{...m,level:k});
          if(!evolution){
            const list=safe(()=>G.levelEvolutions({...m,level:k+1}),[]);
            if(list?.length)evolution={level:k+1,ids:list.map(x=>x.to).filter(Boolean)};
          }
        }
        need=Math.max(0,need-(m.xp||0));
        const stock=Object.keys(C.EXP_CANDIES||{}).map(key=>{
          const xp=G.expCandyXp(key),n=Math.max(0,Math.floor(G.itemCount(key)));
          const item=(C.SHOP||[]).find(x=>x.id===key),open=!!item&&!!safe(()=>G.shopUnlocked(item),false);
          return {key,xp,n,open,price:open?G.shopPrice(item):0};
        }).filter(x=>Number.isSafeInteger(x.xp)&&x.xp>0);
        const reserve=Math.max(0,Math.min(9999,Math.floor(+a.keep||0)));
        const usable=stock.map(x=>({...x,n:Math.max(0,x.n-reserve)}));
        const {best,few}=xpChoices(usable,need);
        const verify=result=>{
          const copy=JSON.parse(JSON.stringify(m));
          if(result.xp>0)G.gainXp(copy,result.xp);
          return {...result,level:copy.level,nextXp:copy.xp||0};
        };
        const buy=best.missing?xpChoices(stock.filter(x=>x.open).map(x=>({...x,n:Math.ceil(best.missing/x.xp)})),best.missing,true).best:null;
        return {ok:true,uid:m.uid,from:m.level,id:m.id,rank:G.rankOf(m),xp:m.xp||0,cap,goal,need,stock,reserve,
          busy:!!G.S.candy?.run?.mons?.some(x=>x.src===m.uid),best:verify(best),few:verify(few),buy,evolution,
          restriction:safe(()=>G.can(m),null)};
      });
    }


    function xpSpan(list) {
      return onCopy(() => list.map((x) => {
        let sum = 0;
        for (let lv = x.a; lv < x.b && lv < (C.MAX_LEVEL || 100); lv++) sum += safe(() => G.xpForNext(lv, { id: x.id, level: lv, xp: 0 }), 0);
        return sum;
      }));
    }

    /* 每日 / 每周活动：开没开放、今天（这周）做没做 */
    function daily() {
      return onCopy(() => {
        const st = G.S, adv = st.adv || {};
        const day = safe(() => ns.Raids.dateKey(), '') || new Date(safe(() => G.time(), Date.now())).toISOString().slice(0, 10);
        const candy = st.candy || {}, bloc = st.bloc || {};
        const tower = ns.Tower, best = tower ? safe(() => tower.best(), null) : null;
        return {
          day,types:[...(ns.CandyRun?.TYPES||[])],
          busy: adv.tower ? (adv.tower.kind === 'candy' ? 'candy' : 'tower') : adv.event && adv.event.raid ? 'raid' : adv.event ? 'event' : adv.zone ? 'zone' : '',
          bloc: { unlocked: !!safe(() => ns.BlocBoss.unlocked(), false), limit:ns.BlocBoss.perDay?.()||1, used:bloc.played===day?(bloc.runs??1):0, played:bloc.played===day&&(bloc.runs??1)>=(ns.BlocBoss.perDay?.()||1), last: bloc.last && bloc.last.day === day ? { step: bloc.last.step, got: bloc.last.got } : null },
          candy: { activeType:candy.run?.type||null,unlocked: !!safe(() => ns.CandyRun.unlocked(), false), limit:ns.CandyRun.perDay?.()||1, used:candy.played===day?(candy.runs??1):0, played:candy.played===day&&(candy.runs??1)>=(ns.CandyRun.perDay?.()||1), running: !!candy.run, floor: candy.run ? candy.run.floor : candy.last && candy.last.day === day ? candy.last.floor : null, best: candy.best || 0, size: C.CANDY_RUN ? C.CANDY_RUN.TEAM : 6 },
          tower: { unlocked: !!safe(() => tower.unlocked(), false), week: safe(() => tower.weekKey(), ''), best: best ? best.floor : null, top: safe(() => tower.top(), 0), running: !!adv.tower && adv.tower.kind !== 'candy', floor: st.tower && st.tower.run ? st.tower.run.floor : null },
          raid: { unlocked: !!safe(() => ns.Raids.unlocked(), false), region: adv.event && adv.event.raid ? adv.event.reg : null, tries: adv.event && adv.event.raid ? (adv.event.loops || 0) + 1 : 0 },
        };
      });
    }

    /* 糖果工厂的队伍：对手是「当天属性」的最终形态。用游戏「一键优化」背后的两个函数
     * （counterParts / counterTeam）对这批对手选 6 只 —— 糖果工厂的编队窗口里没有「一键优化」按钮。 */
    function candyTeam(type, exclude, prefer) {
      return onCopy(() => {
        const CR = ns.CandyRun, size = (C.CANDY_RUN && C.CANDY_RUN.TEAM) || 6;
        const pool = safe(() => CR.poolOf(type), []);
        if (!pool.length) return { team: [], mons: [], foes: 0 };
        const foes = pool.map((p) => ({ id: p.id, level: C.MAX_LEVEL, boss: false }));
        const skip = new Set(exclude || []);
        const boxSet = new Set(G.S.mons || []);
        let cands = [];
        const active=new Set((G.S.candy?.run?.mons||[]).map(x=>x.src));
        for (const m of safe(() => G.allMons(), [])) {
          if (active.has(m.uid)||skip.has(m.uid) || !safe(() => CR.allowed(m), false) || !boxSet.has(m)) continue;
          const sum = { value: 0, dot: 0, para: 0 };
          for (const foe of foes) {
            const p = safe(() => A.counterParts(m, foe, C.MAX_LEVEL), null);
            if (p) { sum.value += p.value / foes.length; sum.dot += p.dot / foes.length; sum.para += p.para / foes.length; }
          }
          cands.push({ m, p: sum });
        }
        cands.sort((a, b) => b.p.value - a.p.value);
        const seen = new Set();
        cands = cands.filter((c) => { const k = safe(() => G.beingOf(c.m), null); return !k || (!seen.has(k) && !!seen.add(k)); });
        let team = [], list = cands;
        // 玩家给这个属性预设的队员：能上场的排在前面，不够的位置用克制值最高的补
        const pref=[];
        for(const u of prefer||[]){
          const m=G.getMon(u);
          if(!m||active.has(u)||skip.has(u)||!safe(()=>CR.allowed(m),false)||!boxSet.has(m)||
            pref.some(x=>x.uid===u||G.beingOf(x)===G.beingOf(m)||G.teamApart(m,x)))continue;
          pref.push(m);
          if(pref.length===size)break;
        }
        if (pref.length) {
          const keys = new Set(pref.map((m) => safe(() => G.beingOf(m), m.uid)));
          team = pref.map((m) => m.uid);
          for (const c of cands) {
            if (team.length >= size) break;
            const k = safe(() => G.beingOf(c.m), c.m.uid);
            if (team.includes(c.m.uid) || keys.has(k) || team.some((u) => G.teamApart(G.getMon(u), c.m))) continue;
            keys.add(k);
            team.push(c.m.uid);
          }
          return { team, mons: team.map((u) => brief(G.getMon(u))), foes: foes.length, size, preset: pref.length };
        }
        for (let i = 0; i < 4; i++) {
          const pick = A.counterTeam(list.map((c) => ({ uid: c.m.uid, value: c.p.value, dot: c.p.dot, para: c.p.para, legend: G.isLegend(c.m.id) })), size, Infinity);
          const mons = pick.map((uid) => G.getMon(uid));
          const clash = mons.find((x, q) => mons.slice(0, q).some((o) => G.teamApart(x, o)));
          if (!clash) { team = pick; break; }
          list = list.filter((c) => c.m.uid !== clash.uid);
        }
        return { team, mons: team.map((u) => brief(G.getMon(u))), foes: foes.length, size };
      });
    }

    /* 对战塔：在副本里把这一周的塔真的爬一遍（游戏的规则：电脑里每个种类最强的一只依次上，不回血），看能到第几层 */
    function towerRun(maxSteps) {
      const state = JSON.parse(need());
      return G.sandbox(state, () => {
        const adv = G.S.adv;
        Object.assign(adv, { event: null, zone: null, league: null, tower: null, battle: null, pending: null });
        if (G.S.tower) G.S.tower.run = null;
        if (!safe(() => A.startTower(true), false)) return { ok: false };
        // 每过 10 层游戏会发一条「动态」，那是界面上的东西，副本里没有界面：这段时间里让它什么都不做
        const news = ns.News, share = news && news.share;
        if (share) { try { news.share = () => {}; } catch (e) { /* 改不了就靠下面的保护 */ } }
        let floor = 1, steps = 0, errors = 0;
        try {
          for (; steps < (maxSteps || 60000) && adv.tower && errors < 5; steps++) {
            if (adv.pending) { adv.pending = null; adv.node++; }
            try { A.step(); } catch (e) { errors++; }
            if (G.S.tower && G.S.tower.run) floor = G.S.tower.run.floor;
          }
        } finally { if (share) { try { news.share = share; } catch (e) { /* ignore */ } } }
        if (errors >= 5) return { ok: false };
        return { ok: true, floor: Math.max(0, floor - 1), finished: !adv.tower, steps, ms: Math.round(steps * C.ACTION_MS / Math.max(1, safe(() => A.speed(), 1))) };
      });
    }

    /* 对战塔的商店：战斗点、每件商品买不买得了，以及按「先攒大件、其余换经验」排的建议 */
    function towerShop() {
      return onCopy(() => {
        const T = ns.Tower, st = G.S, shop = (C.TOWER && C.TOWER.SHOP) || [];
        const bp = (st.tower && st.tower.bp) || 0, top = safe(() => T.top(), 0), adv = st.adv || {};
        const candyUnlocked = (id) => { const it = (C.SHOP || []).find((x) => x.id === id); return !!it && !!safe(() => G.shopUnlocked(it), false); };
        const items = shop.map((it) => {
          const have = safe(() => G.itemCount(it.id), 0), held = it.once ? safe(() => G.keyHeld(it.id), 0) > 0 : false;
          let lock = '';
          if (it.minFloor && top < it.minFloor) lock = '历史最高要到第 ' + it.minFloor + ' 层（现在 ' + top + '）';
          else if (it.region && !safe(() => S.regionUnlocked(it.region, adv), false)) lock = '要先到' + (safe(() => (typeof ns._t === "function" ? ns._t : (x) => x)(S.REGIONS.find((r) => r.key === it.region).name), it.region));
          else if (it.ship && !safe(() => S.regionUnlocked(it.ship, adv), false)) lock = '还没上架';
          else if (it.league && !safe(() => G.regionDone(it.league), false)) lock = '要先打通联盟';
          const xp = C.EXP_CANDIES && C.EXP_CANDIES[it.id] ? safe(() => G.expCandyXp(it.id), 0) : 0;
          return { id: it.id, name: ns.ITEM_NAMES[it.id] || it.id, price: it.price, have, once: !!it.once, held, lock, can: !lock && !held && bp >= it.price, xp, xpPerBp: xp ? Math.round(xp / it.price) : 0,
            moneyPrice: xp && candyUnlocked(it.id) ? safe(() => G.shopPrice((C.SHOP || []).find((x) => x.id === it.id)), 0) : 0 };
        });
        // 建议：极光船票（没有的话，先攒）→ 每个战斗点换到经验最多的经验糖果；钱很多、商店里也卖同一种糖果时，战斗点留给神奇糖果
        const plan = [], by = (id) => items.find((x) => x.id === id);
        const ticket = by('auroraticket');
        let left = bp;
        if (ticket && !ticket.held && !ticket.lock) {
          if (left >= ticket.price) { plan.push({ id: ticket.id, name: ticket.name, n: 1, cost: ticket.price, why: '只卖一次，打开极光岛（代欧奇希斯）' }); left -= ticket.price; }
          else plan.push({ id: ticket.id, name: ticket.name, n: 0, cost: ticket.price, save: ticket.price - left, why: '先攒着：还差 ' + (ticket.price - left) + ' 点。只卖一次，打开极光岛（代欧奇希斯）' });
        }
        if (!plan.some((p) => p.save)) {
          const candies = items.filter((x) => x.xp && !x.lock).sort((a, b) => b.xpPerBp - a.xpPerBp);
          const rich = candies[0] && candies[0].moneyPrice > 0 && (st.money || 0) >= 10 * candies[0].moneyPrice;
          const rare = by('rare-candy');
          const pick = rich && rare && !rare.lock ? rare : candies[0];
          if (pick && left >= pick.price) {
            const n = Math.floor(left / pick.price);
            plan.push({ id: pick.id, name: pick.name, n, cost: n * pick.price, why: pick === rare ? '你的钱足够在商店里买经验糖果，战斗点留给钱买不到的神奇糖果' : '每个战斗点换到的经验最多（' + pick.xpPerBp.toLocaleString('en-US') + '）' });
          }
        }
        const best = safe(() => T.best(), null);
        return { unlocked: !!safe(() => T.unlocked(), false), bp, top, week: best ? best.floor : null, items, plan,
          bpFloor: C.TOWER.BP_FLOOR, bpBoss: C.TOWER.BP_BOSS, bossEvery: C.TOWER.BOSS_EVERY };
      });
    }

    function prizes(){
      return onCopy(()=>{
        const levels=Object.keys(C.EXP_CANDIES||{});
        const items=Object.fromEntries(levels.map((key,i)=>{
          while(i>0&&!G.shopUnlocked({id:levels[i]}))i--;
          const use=levels[i];
          return [key,{id:use,xp:G.expCandyXp(use)}];
        }));
        return {items,stones:G.shopStones(),regions:['johto','sinnoh','unova','kalos'].map(k=>S.firstChapterOf(k))};
      });
    }
    return {reset,prizes,xpChoices, trainPlan, levels, candyLevel, xpSpan, daily, candyTeam, towerRun, towerShop };
  }

  return { createTasks };
});
