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

  function predictSpin(s, mult, seq) {
    const id = mult + 'x' + LINE_TIER + ':' + seq;
    const stops = [0, 1, 2].map((col) => Math.min(REEL_LEN - 1, Math.floor(roll(s, 'slot', id, col) * REEL_LEN)));
    const ev = evalStops(stops);
    return Object.assign({ seq, mult, pay: ev.basePay * mult }, ev);
  }

  function analyzeSlots(s, count, opts) {
    opts = opts || {};
    const n = Math.max(1, Math.min(1000, Math.floor(count || 50)));
    const curMoney = Math.max(0, Math.floor((s && s.money) || 0));
    const floorMoney = Math.max(0, Math.floor(opts.floorMoney || 0));
    const budget = Math.max(0, curMoney - floorMoney);
    const byMult = {};
    let bestFull = null;
    let bestPeak = null;
    let bestAffordPeak = null;
    let bestNext = null;
    let bestBig = null; // 最近且预算够的大奖（777 优先，其次 BAR）

    for (const m of MULTS) {
      const start = seqOf(s, m);
      const spins = [];
      let totalCoins = 0, hits = 0, firstSeven = -1, firstBar = -1, sevenCount = 0, barCount = 0;
      let peakStop = 0, peakCoins = 0, peakCost = 0, peakPer10k = -1, peakHasSeven = false, peakHasBar = false;
      let seenSeven = false, seenBar = false;

      for (let i = 0; i < n; i++) {
        const sp = predictSpin(s, m, start + i);
        sp.step = i + 1;
        totalCoins += sp.pay;
        sp.cumCoins = totalCoins;
        sp.cumCost = (i + 1) * BASE_BET * m;
        if (sp.basePay > 0) hits++;
        if (sp.tier === 'jackpot') { sevenCount++; seenSeven = true; if (firstSeven < 0) firstSeven = i + 1; }
        else if (sp.tier === 'big') { barCount++; seenBar = true; if (firstBar < 0) firstBar = i + 1; }

        const per10k = (sp.cumCoins / sp.cumCost) * 10000;
        if (per10k > peakPer10k || (per10k === peakPer10k && sp.cumCoins > peakCoins)) {
          peakPer10k = per10k; peakStop = i + 1; peakCoins = sp.cumCoins; peakCost = sp.cumCost;
          peakHasSeven = seenSeven; peakHasBar = seenBar;
        }
        if (sp.cumCost <= budget && sp.cumCoins > 0) {
          if (!bestAffordPeak || per10k > bestAffordPeak.per10k || (per10k === bestAffordPeak.per10k && sp.cumCoins > bestAffordPeak.coins)) {
            bestAffordPeak = { mult: m, stop: i + 1, coins: sp.cumCoins, cost: sp.cumCost, per10k, ratio: per10k / EXACT_EV.per10k, hasSeven: seenSeven, hasBar: seenBar };
          }
        }
        spins.push(sp);
      }

      const totalCost = n * BASE_BET * m;
      const expected = EXACT_EV.baseCoins * m * n;
      const diffPct = expected > 0 ? ((totalCoins - expected) / expected) * 100 : 0;
      const per10k = totalCost > 0 ? (totalCoins / totalCost) * 10000 : 0;
      const info = {
        mult: m, start, spins, totalCoins, totalCost, diffPct, per10k,
        ratio: per10k / EXACT_EV.per10k,
        hits, hitRate: (hits / n) * 100,
        firstSeven, firstBar, sevenCount, barCount,
        peakStop, peakCoins, peakCost, peakPer10k, peakRatio: peakPer10k / EXACT_EV.per10k,
        peakHasSeven, peakHasBar,
      };
      byMult[m] = info;

      if (!bestFull || info.per10k > bestFull.per10k || (info.per10k === bestFull.per10k && m > bestFull.mult)) bestFull = info;
      if (peakCoins > 0 && (!bestPeak || peakPer10k > bestPeak.per10k || (peakPer10k === bestPeak.per10k && peakCoins > bestPeak.coins))) {
        bestPeak = { mult: m, stop: peakStop, coins: peakCoins, cost: peakCost, per10k: peakPer10k, ratio: peakPer10k / EXACT_EV.per10k, hasSeven: peakHasSeven, hasBar: peakHasBar };
      }
      if (spins[0] && spins[0].basePay > 0) {
        if (!bestNext || spins[0].basePay > bestNext.basePay || (spins[0].basePay === bestNext.basePay && m > bestNext.mult)) bestNext = spins[0];
      }
      // 追大奖候选（预算够用；若 777 超预算，回退评估预算内的 BAR）
      const sevenCost = firstSeven > 0 ? firstSeven * BASE_BET * m : Infinity;
      const bigStep = sevenCost <= budget ? firstSeven : firstBar;
      if (bigStep > 0) {
        const bigCost = bigStep * BASE_BET * m;
        const isSeven = bigStep === firstSeven && sevenCost <= budget;
        if (bigCost <= budget) {
          const cand = { mult: m, stop: bigStep, isSeven, cost: bigCost, coins: spins[bigStep - 1].cumCoins };
          cand.per10k = (cand.coins / cand.cost) * 10000;
          cand.ratio = cand.per10k / EXACT_EV.per10k;
          if (!bestBig || (cand.isSeven && !bestBig.isSeven) || (cand.isSeven === bestBig.isSeven && cand.per10k > bestBig.per10k)) {
            bestBig = cand;
          }
        }
      }
    }

    return {
      ready: hasTrainer(s),
      count: n,
      money: curMoney,
      budget,
      coins: Math.floor(((s && s.items && s.items.coin) || 0)),
      theoryPer10k: EXACT_EV.per10k,
      byMult,
      bestFull,
      bestPeak,
      bestAffordPeak,
      bestNext,
      bestBig,
    };
  }

  function analyzeBudget(s, budgetMoney, capSpins) {
    const budget = Math.max(0, Math.floor(+budgetMoney || 0));
    const cap = Math.max(10, Math.min(1000, Math.floor(+capSpins || 1000)));
    const rows = [];
    let bestSingle = null;
    for (const m of MULTS) {
      const unit = BASE_BET * m;
      const rawSpins = Math.floor(budget / unit);
      const spins = Math.min(rawSpins, cap);
      const capped = rawSpins > cap;
      const start = seqOf(s, m);
      let coins = 0, sevens = 0, bars = 0;
      let peakStop = 0, peakCoins = 0, peakCost = 0, peakPer10k = -1;
      for (let i = 0; i < spins; i++) {
        const sp = predictSpin(s, m, start + i);
        coins += sp.pay;
        if (sp.tier === 'jackpot') sevens++;
        else if (sp.tier === 'big') bars++;
        const c = (i + 1) * unit;
        const p10k = (coins / c) * 10000;
        if (p10k > peakPer10k || (p10k === peakPer10k && coins > peakCoins)) {
          peakPer10k = p10k; peakStop = i + 1; peakCoins = coins; peakCost = c;
        }
      }
      const cost = spins * unit;
      const per10k = cost > 0 ? (coins / cost) * 10000 : 0;
      const ratio = per10k / EXACT_EV.per10k;
      const row = {
        mult: m, unit, rawSpins, spins, capped, cost, coins, per10k, ratio, sevens, bars,
        peakStop, peakCoins, peakCost, peakPer10k, peakRatio: peakPer10k > 0 ? peakPer10k / EXACT_EV.per10k : 0,
      };
      rows.push(row);
      if (spins > 0 && (!bestSingle || coins > bestSingle.coins || (coins === bestSingle.coins && cost < bestSingle.cost))) {
        bestSingle = row;
      }
    }

    // 组合分配建议：按性价比贪心拆分预算（各倍率互不影响）
    const vsq = {};
    for (const m of MULTS) vsq[m] = seqOf(s, m);
    let rem = budget, comboCost = 0, comboCoins = 0;
    const combo = [];
    for (let stepIdx = 0; stepIdx < 6 && rem >= BASE_BET; stepIdx++) {
      let best = null;
      for (const m of MULTS) {
        const unit = BASE_BET * m;
        const maxK = Math.min(Math.floor(rem / unit), 200);
        if (maxK < 1) continue;
        let acc = 0, has7 = false, hasB = false;
        for (let k = 1; k <= maxK; k++) {
          const sp = predictSpin(s, m, vsq[m] + k - 1);
          acc += sp.pay;
          if (sp.tier === 'jackpot') has7 = true;
          else if (sp.tier === 'big') hasB = true;
          const c = k * unit;
          const p10k = (acc / c) * 10000;
          const ratio = p10k / EXACT_EV.per10k;
          if (acc > 0 && (!best || p10k > best.per10k || (p10k === best.per10k && acc > best.coins))) {
            best = { mult: m, spins: k, cost: c, coins: acc, per10k: p10k, ratio, has7, hasB };
          }
        }
      }
      if (!best || best.ratio < 1.2) break;
      vsq[best.mult] += best.spins;
      rem -= best.cost;
      comboCost += best.cost;
      comboCoins += best.coins;
      combo.push(best);
    }

    return {
      budget,
      cap,
      rows,
      bestSingle,
      combo,
      comboCost,
      comboCoins,
      comboPer10k: comboCost > 0 ? (comboCoins / comboCost) * 10000 : 0,
      comboRatio: comboCost > 0 ? ((comboCoins / comboCost) * 10000) / EXACT_EV.per10k : 0,
    };
  }

  const nonnegative=value=>Math.max(0,Math.floor(Number(value)||0));
  const PUSHER_GOAL=3300;
  const PUSHER_GAUGE=100;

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
  function inspect(save,request){
    if(request.mode==='pusher')return {pusher:pusherStatus(save)};
    if(!hasTrainer(save))return {error:'本地存档缺少老虎机序列所需的数据'};
    const count=Math.max(1,Math.min(1000,nonnegative(request.count)||50));
    const money=nonnegative(save.money);
    const budget=request.budget==null?money:Math.min(money,nonnegative(request.budget));
    const selected=MULTS.includes(request.mult)?request.mult:null;
    const coins=nonnegative(save.items?.coin);
    const signature=JSON.stringify([save.trainer.id,save.trainer.since,money,coins,budget,count,selected,
      MULTS.map(mult=>seqOf(save,mult))]);
    if(signature===cachedSlots?.signature){
      const result=cachedSlots.result;
      return request.revision===result.revision?{unchanged:true}:result;
    }
    const prediction=analyzeSlots(save,count,{floorMoney:money-budget});
    const plan=analyzeBudget(save,budget,1000);
    const bestFull=prediction.bestFull;
    const result={
      revision:++revision,money,coins,budget,count,
      outlook:Object.values(prediction.byMult).map(({spins,...summary})=>summary),
      bestBig:prediction.bestBig,plan,
      recommendation:{
        peak:prediction.bestPeak,affordable:prediction.bestAffordPeak,next:prediction.bestNext,
        full:{mult:bestFull.mult,totalCost:bestFull.totalCost,totalCoins:bestFull.totalCoins,
          per10k:bestFull.per10k,diffPct:bestFull.diffPct}
      },
      spins:prediction.byMult[selected??prediction.bestPeak?.mult??bestFull.mult].spins
    };
    cachedSlots={signature,result};
    return result;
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
    return '';
  }
  window.MegaCasino={inspect,verifyContent,seqOf,BASE_BET,MULTS};
})();
