/* Slot planning adapted from the supplied PokeCatch 传说精英 v1.38.4. */
(() => {
  'use strict';
  const {roll}=window.MegaModel;
  const hasTrainer=save=>save?.trainer?.id!=null&&save.trainer.since!=null;
  const MULTS = [1, 5, 10, 50, 100, 250];
  const LINE_TIER = 3; // 游戏固定押注全部 5 条线
  const BASE_BET = 2500;
  const REELS = [
    'seven berry psy koki pika bar magneti berry psy koki seven pika magneti berry koki psy bar pika magneti berry',
    'bar psy seven koki berry magneti pika koki psy bar berry magneti seven pika koki psy berry magneti pika koki',
    'koki seven psy berry magneti pika bar koki psy berry magneti psy pika koki bar berry magneti psy pika koki',
  ].map((s) => s.split(' '));
  const REEL_LEN = REELS[0].length; // 20

  const SYMBOLS = {
    seven:   { key: 'seven',   name: '7',      short: '7',   pay3: 220, pay2: 0 },
    bar:     { key: 'bar',     name: 'BAR',    short: 'BAR', pay3: 66,  pay2: 0 },
    pika:    { key: 'pika',    name: '皮卡丘', short: '皮',  pay3: 15,  pay2: 0 },
    magneti: { key: 'magneti', name: '小磁怪', short: '磁',  pay3: 12,  pay2: 0 },
    psy:     { key: 'psy',     name: '可达鸭', short: '鸭',  pay3: 10,  pay2: 0 },
    koki:    { key: 'koki',    name: '大舌贝', short: '贝',  pay3: 8,   pay2: 1 },
    berry:   { key: 'berry',   name: '蔓莓果', short: '莓',  pay3: 6,   pay2: 2 },
  };

  const LINES = [
    { id: 1, name: '中横', rows: [1, 1, 1] },
    { id: 2, name: '上横', rows: [0, 0, 0] },
    { id: 3, name: '下横', rows: [2, 2, 2] },
    { id: 4, name: '主斜', rows: [0, 1, 2] },
    { id: 5, name: '副斜', rows: [2, 1, 0] },
  ];

  const mod = (a, b) => ((a % b) + b) % b;

  function evalStops(stops) {
    const grid = stops.map((s, col) => [0, 1, 2].map((r) => REELS[col][mod(s + r, REEL_LEN)]));
    const wins = [];
    let near = null;
    for (const line of LINES) {
      const s0 = grid[0][line.rows[0]];
      const s1 = grid[1][line.rows[1]];
      const s2 = grid[2][line.rows[2]];
      if (s0 === s1 && s1 === s2) {
        wins.push({ line, sym: s0, n: 3, pay: SYMBOLS[s0].pay3 });
      } else if (s0 === 'berry' && s1 === 'berry') {
        wins.push({ line, sym: 'berry', n: 2, pay: SYMBOLS.berry.pay2 });
      } else if (s0 === 'koki' && s1 === 'koki') {
        wins.push({ line, sym: 'koki', n: 2, pay: SYMBOLS.koki.pay2 });
      }
      if (!near && s0 === s1 && (s0 === 'seven' || s0 === 'bar')) near = s0;
    }
    const basePay = wins.reduce((sum, w) => sum + w.pay, 0);
    let tier = 'miss';
    if (basePay >= SYMBOLS.seven.pay3) tier = 'jackpot';
    else if (basePay >= SYMBOLS.bar.pay3) tier = 'big';
    else if (basePay >= 15) tier = 'good';
    else if (basePay > 0) tier = 'small';
    else if (near) tier = 'near';
    return { stops, grid, wins, basePay, near, tier };
  }

  const EXACT_EV = (() => {
    let sum = 0, hits = 0, sevens = 0, bars = 0;
    for (let a = 0; a < REEL_LEN; a++) {
      for (let b = 0; b < REEL_LEN; b++) {
        for (let c = 0; c < REEL_LEN; c++) {
          const ev = evalStops([a, b, c]);
          sum += ev.basePay;
          if (ev.basePay > 0) hits++;
          if (ev.tier === 'jackpot') sevens++;
          else if (ev.tier === 'big') bars++;
        }
      }
    }
    const total = REEL_LEN ** 3;
    return {
      baseCoins: sum / total, // 2.310625
      per10k: (sum / total / BASE_BET) * 10000, // 9.2425
      hitRate: hits / total,
      sevenRate: sevens / total,
      barRate: bars / total,
    };
  })();

  function seqOf(s, mult) {
    const sq = (s && s.casino && s.casino.n && s.casino.n.sq) || {};
    const v = Math.floor(+(sq[mult + 'x' + LINE_TIER] || 0));
    return Number.isFinite(v) && v >= 0 ? v : 0;
  }

  // 每一转的结果只由训练家、倍率和序号决定，与余额无关，算过就记住
  const spinCache = new Map();
  let spinOwner = '';
  function spinResult(s, mult, seq) {
    const owner = s.trainer?.id + ':' + s.trainer?.since;
    if (owner !== spinOwner || spinCache.size > 60000) { spinOwner = owner; spinCache.clear(); }
    const id = mult + 'x' + LINE_TIER + ':' + seq;
    let ev = spinCache.get(id);
    if (!ev) spinCache.set(id, ev = spinValue(s, id));
    return ev;
  }
  function spinValue(s, id) {
    const stops = [0, 1, 2].map((col) => Math.min(REEL_LEN - 1, Math.floor(roll(s, 'slot', id, col) * REEL_LEN)));
    return evalStops(stops);
  }
  function predictSpin(s, mult, seq) {
    const ev = spinResult(s, mult, seq);
    return Object.assign({ seq, mult, pay: ev.basePay * mult }, ev);
  }

  // 一个倍率从现在起连转 n 次的逐转结果，和它自己的几个停手点
  function lookAhead(s, m, n, budget) {
    const unit = BASE_BET * m, spins = [];
    let coins = 0, hits = 0, sevens = 0, bars = 0, best = null, afford = null, seven = null, bar = null;
    for (let i = 0; i < n; i++) {
      const sp = predictSpin(s, m, seqOf(s, m) + i);
      sp.step = i + 1;
      coins += sp.pay;
      sp.cumCoins = coins;
      sp.cumCost = (i + 1) * unit;
      if (sp.basePay > 0) hits++;
      const stop = { mult: m, stop: i + 1, coins, cost: sp.cumCost, per10k: coins / sp.cumCost * 10000 };
      if (sp.tier === 'jackpot') { sevens++; seven ||= stop; }
      else if (sp.tier === 'big') { bars++; bar ||= stop; }
      if (coins > 0 && better(stop, best)) best = stop;
      if (coins > 0 && stop.cost <= budget && better(stop, afford)) afford = stop;
      spins.push(sp);
    }
    const totalCost = n * unit;
    return {
      mult: m, spins, totalCoins: coins, totalCost, per10k: coins / totalCost * 10000,
      diffPct: (coins / (EXACT_EV.baseCoins * m * n) - 1) * 100, hits, sevens, bars,
      firstSeven: seven?.stop || 0, firstBar: bar?.stop || 0, best, afford, seven, bar,
    };
  }
  // 每万元换到的代币多的好；一样多时要总数多的
  const better = (a, b) => !b || a.per10k > b.per10k || a.per10k === b.per10k && a.coins > b.coins;

  // 每多花一笔钱，换来的代币至少要有平均水平的几倍才值得
  const WORTH_RATIO = 1.2;
  const WORTH_PRICE = WORTH_RATIO * EXACT_EV.per10k / 10000 * BASE_BET;

  // 预算内的最优组合：参与的倍率各转前几次，使「代币 − 花费 × 每注底价」最大。
  // 花费都是底注的整数倍，按 1、5、10、50 逐级合并余下的预算，每一级只留用得到的那几种余额，算出来就是精确最优
  function bestMix(s, budget, cap, price, use = MULTS) {
    const total = Math.floor(budget / BASE_BET);
    const tie = 1e-7; // 代币一样多时选更省的
    const picks = [];
    let unit = 1, best = new Float64Array(1);
    for (const m of MULTS) {
      const step = m === 1 ? 1 : m < 50 ? m : 50, rest = total % step, share = step / unit, size = m / step;
      const room = Math.floor(total / step), oldEnd = best.length - 1, oldRest = Math.floor(rest / unit);
      const spins = use.includes(m) ? Math.min(cap, Math.floor(total / m)) : 0, start = seqOf(s, m);
      // 只有刚中奖、总值创新高的那几转才可能是停手点
      const stops = [0], values = [0];
      for (let k = 1, sum = 0; k <= spins; k++) {
        sum += (spinResult(s, m, start + k - 1).basePay - price - tie) * m;
        if (sum > values.at(-1)) { stops.push(k); values.push(sum); }
      }
      const end = Math.min(room, Math.ceil(oldEnd / share) + stops.at(-1) * size);
      const base = Float64Array.from({ length: end + 1 }, (_, j) => best[Math.min(oldEnd, j * share + oldRest)]);
      const next = base.slice(), chosen = new Uint16Array(end + 1), last = m === MULTS.at(-1);
      for (let i = 1; i < stops.length; i++) {
        const used = stops[i] * size, gain = values[i];
        for (let j = last ? Math.max(end, used) : used; j <= end; j++) {
          const value = gain + base[j - used];
          if (value > next[j]) { next[j] = value; chosen[j] = stops[i]; }
        }
      }
      picks.push({ m, chosen, size, share, oldRest, oldEnd });
      best = next; unit = step;
    }
    const result = {};
    let j = best.length - 1;
    for (const { m, chosen, size, share, oldRest, oldEnd } of picks.reverse()) {
      result[m] = chosen[j];
      j = Math.min(oldEnd, (j - chosen[j] * size) * share + oldRest);
    }
    return result;
  }
  function describeMix(s, spinsOf) {
    const steps = MULTS.filter(m => spinsOf[m]).map(m => {
      const start = seqOf(s, m);
      let coins = 0;
      for (let k = 0; k < spinsOf[m]; k++) coins += spinResult(s, m, start + k).basePay * m;
      return { mult: m, spins: spinsOf[m], start, cost: spinsOf[m] * m * BASE_BET, coins };
    });
    const sum = key => steps.reduce((all, step) => all + step[key], 0), cost = sum('cost'), coins = sum('coins');
    return { steps, spins: sum('spins'), cost, coins, per10k: cost ? coins / cost * 10000 : 0 };
  }

  // 至少拿到 need 枚代币，最少花多少：预算越多拿得越多，所以对半缩小预算就能找到。和手上的钱无关，转过才重算
  const goalMemo = new Map();
  function cheapest(s, need, cap, use) {
    const key = JSON.stringify([s.trainer.id, s.trainer.since, need, use, use.map(m => seqOf(s, m))]);
    if (goalMemo.has(key)) return goalMemo.get(key);
    const within = units => describeMix(s, bestMix(s, units * BASE_BET, cap, 0, use));
    // 上限：只用一个倍率就够的最便宜那种；都不够时把每个倍率转满
    let hi = Infinity, lo = 0;
    for (const m of use) for (let k = 0, sum = 0; k < cap && (k + 1) * m < hi; k++) {
      sum += spinResult(s, m, seqOf(s, m) + k).basePay * m;
      if (sum >= need) { hi = (k + 1) * m; break; }
    }
    let best = within(Number.isFinite(hi) ? hi : use.reduce((sum, m) => sum + cap * m, 0));
    if (best.coins < need) best = null;
    else {
      hi = best.cost / BASE_BET;
      // 很大的数目差千分之二就停，免得算太久
      while (hi - lo > Math.max(1, hi / 500)) {
        const mid = Math.floor((lo + hi) / 2), mix = within(mid);
        if (mix.coins >= need) { best = mix; hi = Math.min(mid, mix.cost / BASE_BET); } else lo = mid;
      }
    }
    if (goalMemo.size > 8) goalMemo.clear();
    goalMemo.set(key, best);
    return best;
  }
  // 想换的东西：凑够代币最省钱的方案。ready 是现在就够，never 是转很多次也凑不够，short 是钱不够
  function goalPlan(s, need, use, budget, cap) {
    const none = describeMix(s, {}), mix = need > 0 && cheapest(s, need, cap, use);
    if (!mix) return { id: 'goal', ...none, [need > 0 ? 'never' : 'ready']: true };
    return mix.cost <= budget ? { id: 'goal', ...mix } : { id: 'goal', ...none, short: mix };
  }

  // 可以选的几个方案。做不到的也列出来：steps 是空的，far 是最近的那个（钱不够时），没有就是预测范围内没有
  function plansOf(s, looks, use, budget, cap) {
    const mine = use.map(m => looks[m]);
    const pick = (list, ok) => list.filter(ok || (() => true)).reduce((best, stop) => better(stop, best) ? stop : best, null);
    const single = (id, stop, far) => ({ id, ...describeMix(s, stop ? { [stop.mult]: stop.stop } : {}), far: stop ? null : far || null });
    const affordable = stop => stop.cost <= budget;
    const chase = (id, key) => {
      const all = mine.map(look => look[key]).filter(Boolean);
      return single(id, pick(all, affordable), all.sort((a, b) => a.cost - b.cost)[0]);
    };
    const next = mine.map(look => look.spins[0]).filter(sp => sp.basePay > 0)
      .map(sp => ({ mult: sp.mult, stop: 1, coins: sp.pay, cost: sp.cumCost, per10k: sp.pay / sp.cumCost * 10000 }));
    const full = mine.map(look => ({ mult: look.mult, stop: look.spins.length, coins: look.totalCoins, cost: look.totalCost, per10k: look.per10k }));
    return [
      { ...single('peak', pick(mine.map(look => look.afford).filter(Boolean)), pick(mine.map(look => look.best).filter(Boolean))), top: pick(mine.map(look => look.best).filter(Boolean)) },
      { id: 'worth', ...describeMix(s, bestMix(s, budget, cap, WORTH_PRICE, use)) },
      { id: 'most', ...describeMix(s, bestMix(s, budget, cap, 0, use)) },
      chase('seven', 'seven'), chase('bar', 'bar'),
      single('next', pick(next, affordable), pick(next)),
      single('full', pick(full, affordable), full.sort((a, b) => a.cost - b.cost)[0]),
    ];
  }

  const nonnegative=value=>Math.max(0,Math.floor(Number(value)||0));
  const PUSHER_GOAL=3300;
  const PUSHER_GAUGE=50;

  function pusherStatus(save){
    const goal=PUSHER_GOAL;
    const push=save.casino?.push;
    const ownedNormal=!!window.MegaStoneRules.found(save,'alakazite',false);
    const ownedShiny=!!window.MegaStoneRules.found(save,'alakazite',true);
    const completed=ownedNormal&&ownedShiny;
    const onBoard=[...(push?.tb?.a||[]),...(push?.tb?.c||[])].some(piece=>String(piece?.[2]||'').startsWith('it:mega:')||piece?.[2]==='it:mega');
    const count=completed||onBoard?goal:Math.min(goal-1,nonnegative(push?.mc));
    const gauge=Math.min(PUSHER_GAUGE-1,nonnegative(push?.tb?.gg));
    const left=goal-count;
    const throws=left?left+Math.floor((gauge+left-1)/(PUSHER_GAUGE-1)):0;
    return {goal,count,left,throws,onBoard,ownedNormal,ownedShiny,completed};
  }

  let cachedSlots;
  let revision=0;
  const SPIN_CAP=1000;
  function inspect(save,request){
    if(request.mode==='pusher')return {pusher:pusherStatus(save)};
    if(request.brief)return {unchanged:true};
    if(!hasTrainer(save))return {error:'本地存档缺少老虎机序列所需的数据'};
    const count=Math.max(1,Math.min(5000,nonnegative(request.count)||50));
    const money=nonnegative(save.money);
    const budget=request.budget==null?money:Math.min(money,nonnegative(request.budget));
    const picked=MULTS.filter(mult=>request.use?.includes(mult)),use=picked.length?picked:MULTS;
    const selected=MULTS.includes(request.mult)?request.mult:null;
    const coins=nonnegative(save.items?.coin);
    const lack=request.goal>0?Math.max(0,nonnegative(request.goal)-coins):null;
    const signature=JSON.stringify([save.trainer.id,save.trainer.since,money,coins,budget,count,use,selected,lack,
      MULTS.map(mult=>seqOf(save,mult))]);
    if(signature===cachedSlots?.signature){
      const result=cachedSlots.result;
      return request.revision===result.revision?{unchanged:true}:result;
    }
    const looks=Object.fromEntries(MULTS.map(mult=>[mult,lookAhead(save,mult,count,budget)]));
    const listOf=mults=>[...(lack==null?[]:[goalPlan(save,lack,mults,budget,SPIN_CAP)]),...plansOf(save,looks,mults,budget,SPIN_CAP)];
    const plans=listOf(use);
    // 去掉了几个倍率时，再按全部倍率算一遍，告诉玩家差在哪
    if(use.length<MULTS.length){
      const all=listOf(MULTS);
      plans.forEach((plan,i)=>{if(JSON.stringify(plan.steps)!==JSON.stringify(all[i].steps))plan.all=all[i];});
    }
    const result={
      revision:++revision,money,coins,budget,count,use,plans,theory:EXACT_EV.per10k,
      outlook:use.map(mult=>{
        const {firstSeven,firstBar,totalCost,totalCoins,per10k}=looks[mult],fits=Math.min(SPIN_CAP,Math.floor(budget/BASE_BET/mult));
        return {mult,firstSeven,firstBar,totalCost,totalCoins,per10k,fits};
      }),
      spins:looks[selected??plans.find(plan=>plan.id==='peak').steps[0]?.mult??use[0]].spins
    };
    cachedSlots={signature,result};
    return result;
  }
  // 某一转停在哪、赢多少代币：全自动转完一次就拿来对
  function expect(save,mult,seq){
    const {stops,basePay}=spinResult(save,mult,seq);
    return {stops,pay:basePay*mult};
  }
  // 弹珠台：几枚代币一颗、投满多少送哪只异色、神秘杯各种奖品的机会（百分比）
  const PACHINKO={
    ball:5,gauge:[[25000,137],[50000,233],[100000,474],[150000,556],[200000,707]],
    cup:[['exp-candy-s',19],['berry-oran',17],['berry-pecha',9],['cheri-berry',8.5],['exp-candy-m',10],['pinap-berry',5],['lansat-berry',5],['berry-sitrus',5],
      ['stone',4],['golden-razz-berry',3],['nanab-berry',3],['enigma-berry',3],['rowap-berry',3],['rare-candy',1],['exp-candy-xl',.5],['starf-berry',1.5],['belue-berry',2.5]]
  };
  function verifyPachinko(source){
    const list=(text,pattern)=>[...(text||'').matchAll(pattern)].map(m=>[m[1],m[2]].map(v=>Number.isFinite(Number(v))?Number(v):v));
    const gauge=list(source.match(/\[\{at:[\d.e]+,id:\d+\}(?:,\{at:[\d.e]+,id:\d+\})+\]/)?.[0],/at:([\d.e]+),id:(\d+)/g);
    const cup=list(source.match(/\[\[\["exp-candy-s",[\s\S]{0,900}?\]\]\]/)?.[0],/\["([\w-]+)",([\d.]+)\]/g);
    const ball=/=\{1:(\d+),5:\d+,10:\d+,50:\d+,100:\d+\},[\w$]+=\[\[\["exp-candy-s"/.exec(source)?.[1];
    return JSON.stringify([gauge,cup,Number(ball)])===JSON.stringify([PACHINKO.gauge,PACHINKO.cup,PACHINKO.ball]);
  }
  function verifyContent(source){
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    const reelList=source.match(/\[\s*["'][a-z]+(?: [a-z]+){19}["']\s*,\s*["'][a-z]+(?: [a-z]+){19}["']\s*,\s*["'][a-z]+(?: [a-z]+){19}["']\s*\]/)?.[0];
    const lines=[...source.matchAll(/\{id:(\d),rows:\[([0-2],[0-2],[0-2])\]\}/g)].map(m=>({id:Number(m[1]),rows:m[2].split(',').map(Number)}));
    const table=source.match(/seven:\{pay:\d+,[\s\S]{0,1000}?berry:\{pay:\d+,[^}]*\}\}/)?.[0];
    if(!reelList||!table||!lines.length)return '未识别到老虎机规则表';
    const reels=[...reelList.matchAll(/["']([a-z ]+)["']/g)].map(m=>m[1].split(' '));
    const payouts=Object.fromEntries([...table.matchAll(/(\w+):\{pay:(\d+)/g)].map(m=>[m[1],Number(m[2])]));
    const pairs=source.slice(source.indexOf(table)+table.length).match(/^,([\w$]+)=(\d+),([\w$]+)=(\d+),/);
    const pairPayout=(symbol,name)=>source.includes('pay:'+name+',sym:"'+symbol+'",n:2');
    const slotCost=source.match(/\.bet\|\|(\d+),[\w$]+=\[([\d,]+)\]/);
    if(!same(reels,REELS)||!same(lines,LINES.map(({id,rows})=>({id,rows})))
      ||!Object.entries(SYMBOLS).every(([key,value])=>payouts[key]===value.pay3)
      ||!pairs||Number(pairs[2])!==SYMBOLS.berry.pay2||!pairPayout('berry',pairs[1])
      ||Number(pairs[4])!==SYMBOLS.koki.pay2||!pairPayout('koki',pairs[3])
      ||Number(slotCost?.[1])!==BASE_BET||!same(slotCost?.[2].split(',').map(Number),MULTS)){
      return '老虎机的转盘、赔率、线路或花费与当前数据不同';
    }
    const threshold=source.match(/\.mc\s*>=\s*([\w$]+)\s*&&/);
    if(!threshold||!source.includes('"alakazite"'))return '未识别到推币机的超级石规则';
    const assignment=new RegExp('(?:^|[^\\w$])'+threshold[1].replaceAll('$','\\$')+'=(\\d+)(?:[,;])','g');
    const value=[...source.slice(Math.max(0,threshold.index-15000),threshold.index).matchAll(assignment)].at(-1);
    const gauge=source.match(/SKY:\{every:(\d+),slots:\[/);
    if(Number(value?.[1])!==PUSHER_GOAL||Number(gauge?.[1])!==PUSHER_GAUGE){
      return '推币机超级石的上台次数或计量槽规则不同';
    }
    if(!verifyPachinko(source))return '弹珠台的奖品或代币数不同';
    return '';
  }
  window.MegaCasino={inspect,expect,verifyContent,PACHINKO,seqOf,BASE_BET,MULTS,REEL_LEN};
})();
