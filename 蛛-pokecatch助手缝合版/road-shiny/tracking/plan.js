// 给后面每个闪点定下要抓谁：自己选的 → 愿望单 → 都碰不到时的设置
(() => {
  'use strict';
  if (globalThis.PCTPlan) return;
  const SETTINGS = 'spiderRoadPlanV1', PICKS = 'spiderRoadPicksV1', WISH = SpiderWish.KEYS.road, PACE = 'spiderRoadPaceV1', TURN = 'spiderRoadTurnV1', HOUR = 3600000;
  // ahead、ring 是提前提醒的场数和响不响。1.0.15 起所有人重新从默认值开始，换了名字存；旧的 remind、sound 不再用
  const DEFAULTS = {fallback:'new', far:'none', starf:false, catch:false, rare:false, enigma:false, keep:10, young:false, hold:false, turn:true, ahead:20, ring:true};
  let settings = {...DEFAULTS}, wishes = [], picks = {}, owner = null, shelved = {}, hot = {at:0, list:[]};
  // settled 为假时说明玩家刚改过设置或愿望单，要从头重排
  // 轮着抓：每个家族轮到过几次。turning 为假时战斗正让给别的任务，这时不为轮换去打断它
  let turns = {account:null, k:0, times:{}}, turning = true;
  let list = [], stamp = '', dirty = true, settled = false, building = null, pickVersion = 0;
  const dropped = new Set(), avoided = new Set();   // 试过不行的闪点，以及该场刚刚核对过的精灵

  function setSettings(value) {
    const next = {...DEFAULTS, ...value};
    settings = {
      ...Object.fromEntries(['starf','catch','rare','enigma','young','hold','turn','ring'].map(key => [key, next[key] === true])),
      fallback:['new','any','skip'].includes(next.fallback) ? next.fallback : 'new', far:next.far === 'farm' ? 'farm' : 'none',
      keep:Math.min(999, Math.max(0, Math.floor(Number(next.keep)) || 0)), ahead:Math.min(500, Math.max(0, Math.floor(Number(next.ahead)) || 0))
    };
    dirty = true; settled = false; avoided.clear();
  }
  const cleanPicks = value => Object.fromEntries(Object.entries(value || {}).filter(([k, row]) => /^\d+$/.test(k) && Number.isSafeInteger(row?.id))
    .map(([k, row]) => [k, {id:row.id, name:String(row.name || '#' + row.id),placeReg:typeof row.placeReg==='string'?row.placeReg:'',placeCh:Number.isInteger(row.placeCh)?row.placeCh:null}]));
  // 每个存档各记各的：换到别的存档，原来选好的先收着，换回来接着用。最多收 5 个存档的
  function setPicks(value) {
    owner = value?.account || null;
    picks = cleanPicks(value?.picks);
    shelved = Object.fromEntries(Object.entries(value?.others || {}).map(([account, rows]) => [account, cleanPicks(rows)]));
    dirty = true;
  }
  function adopt(account) {
    if (!account || owner === account) return false;
    const mine = shelved[account] || {};
    delete shelved[account];
    if (owner && Object.keys(picks).length) shelved = Object.fromEntries([[owner, picks], ...Object.entries(shelved).filter(([key]) => key !== owner)].slice(0, 5));
    picks = mine; owner = account;
    return true;
  }
  const savePicks = (next=picks) => chrome.storage.local.set({[PICKS]:{account:owner, picks:next, ...Object.keys(shelved).length && {others:shelved}}});
  // 手动选定、取消先写入，再让自动规划使用。写入失败保留原选择并向面板反馈。
  async function changePick(k, value) {
    const account = PCTLive.now?.account;
    if (!owner && !Object.keys(picks).length) owner=account;
    if (!account || account!==owner) throw Error('存档已切换，请重新打开这一场。');
    const before=picks, next={...before};
    if (value) next[k]=value; else delete next[k];
    try { await savePicks(next); }
    catch { throw Error('保存选定目标失败，原选择未变。请检查插件存储空间后重试。'); }
    if (picks!==before || account!==PCTLive.now?.account || account!==owner) throw Error('任务或存档已变化，请重新选择。');
    if (value && k<PCTLive.now.wildN) {
      await savePicks();
      throw Error('这个闪点已过去，请选择下一场。');
    }
    if (value) { picks[k]=value; dropped.delete(k); }
    else delete picks[k];
    pickVersion++;
    immediate=null;
    dirty=true;
  }
  const ready = chrome.storage.local.get([SETTINGS, PICKS, WISH, PACE, TURN, 'pctCustomRoadV1']).then(saved => {
    setSettings(saved[SETTINGS]);
    wishes = SpiderWish.clean(saved[WISH], 'road');
    const old = saved.pctCustomRoadV1;
    if (saved[PICKS]) setPicks(saved[PICKS]);
    else if (old) {
      // 上一版自己选的目标接着用
      setPicks({account:old.account, picks:Object.fromEntries([old.track, ...(old.queue || [])].filter(x => x && !x.auto && !x.done).map(x => [x.k ?? x.K, x]))});
    }
    if (saved[TURN]?.account && saved[TURN].times) turns = {k:0, ...saved[TURN]};
    PCTLive.pace = saved[PACE]?.pace ?? old?.pace;
    PCTLive.places = saved[PACE]?.places;
    PCTLive.grindBook = saved[PACE]?.grindBook;
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[SETTINGS]) setSettings(changes[SETTINGS].newValue);
    if (changes[WISH]) { wishes = SpiderWish.clean(changes[WISH].newValue, 'road'); dirty = true; settled = false; avoided.clear(); }
  });

  /* 等时段：还差几场时就先去联盟。patch 是那片草丛的第一格、最后一格各要打几场才到。
   * 比刚好赶得上早 3 场走，换图慢了、多打掉两三场也还赶得上。草丛够长时停在进图就能落到草丛里的位置，到点直接去；
   * 草丛只有两三格的，照样早走，到点以后先在别的图打掉多出来的几场 */
  const SPARE = 3;
  const holdLeft = ([first, last]) => last - first >= SPARE ? Math.min(first + SPARE, last - 1) : first + SPARE;
  const holds = row => row.capture.status !== 'fail' || !!row.capture.berry && settings.catch;
  // 家族合计的机会里，去掉那几种抓不住的形态（多半是进化以后的），免得写着几乎必抓、去了却抓不住
  function truly(rows, all) {
    const lost = new Set(all.filter(row => !holds(row)).map(row => row.fam));
    return rows.map(row => !lost.has(row.fam) ? row : {...row, pf:Math.max(row.p, Math.min(row.pf,
      rows.filter(x => x.fam === row.fam && x.chapter === row.chapter && x.route === row.route).reduce((sum, x) => sum + x.p, 0)))});
  }
  const catches = row => !row.requirements && !row.late && (row.capture.status === 'success' || !!row.capture.berry && settings.catch);
  const first = row => settings.young && globalThis.SpiderIsFirstStage ? Number(SpiderIsFirstStage(row.id)) : 0;
  const tier = row => SpiderWish.TIER_RANK[row.tier] ?? 3;
  const easy = (x, y) => Number(y.capture.status === 'success') - Number(x.capture.status === 'success') || first(y) - first(x) || y.p - x.p || y.places - x.places || x.id - y.id;
  // 一整类里挑：先看几乎必抓的，再看稀有度
  const likely = (x, y) => Number(y.pf >= 0.7) - Number(x.pf >= 0.7);
  const worth = (x, y) => likely(x, y) || tier(x) - tier(y) || easy(x, y);
  const wanted = (x, y) => likely(x, y) || hot.list.indexOf(x.fam) - hot.list.indexOf(y.fam) || easy(x, y);
  const family = (x, y) => y.pf - x.pf || easy(x, y);
  // 只缺这一只时，看的是碰到它自己的机会，同家族别的不算
  const lacking = (x, y) => Number(y.p >= 0.7) - Number(x.p >= 0.7) || tier(x) - tier(y) || easy(x, y);

  // 要的几种形态合起来的机会。同家族里不要的形态（比如已经有异色的）不算进去
  function chance(row, same, rows) {
    if (same.length < 2) return row.p;
    if (same.length === rows.filter(x => x.fam === row.fam).length) return Math.max(row.p, row.pf);
    return Math.max(row.p, Math.min(row.pf, same.filter(x => x.chapter === row.chapter && x.route === row.route).reduce((all, x) => all + x.p, 0)));
  }
  function bestOf(rows, test, order) {
    const fit = rows.filter(test).sort(order);
    if (!fit.length) return null;
    // 同一处会随机出现不同进化阶段，家族里合要求的都算抓对
    const same = fit.filter(row => row.fam === fit[0].fam);
    return {row:fit[0], ids:same.map(row => row.id), p:chance(fit[0], same, rows)};
  }
  const choice = ({row, ids, p}, by, wish) => ({id:row.id, name:row.name, ids, p, own:row.p, by, wish, berry:row.capture.berry || null,
    chapter:row.chapter, route:row.route, fam:row.fam, berryKeys:row.berryKeys||[], placeReg:row.placeReg,
    sourceNote:row.sourceNote,shaky:row.shaky,startAt:row.startAt,lockReg:row.lockReg || '',lockCh:row.lockCh ?? null});

  function fromWishes(rows, used) {
    for (const fresh of [true, false]) {
      for (const wish of wishes) {
        const pool = wish.reg && !wish.home ? rows.map(x=>x.regionOptions?.[wish.reg] || (x.placeReg===wish.reg ? x : null))
          .filter(row=>row && catches(row)).map(row=>({...row,lockReg:wish.reg})) : rows;
        const found = bestOf(pool, row => SpiderWish.match(wish, row, hot.list) && !(fresh && used.has(row.fam)), wish.hot ? wanted : wish.need === 'box' ? lacking : wish.t === 'rule' ? worth : family);
        if (found) return {...choice(found, 'wish', SpiderWish.label(wish)), named:wish.t!=='rule'};
      }
    }
    return null;
  }
  function fromFallback(rows, used) {
    if (settings.fallback === 'skip') return null;
    const byEntry=wishes.some(w=>w.t==='rule' && w.need==='entry' && !w.home);
    const test = row => settings.fallback === 'any' || !(byEntry ? row.entryCollected ?? row.collected : row.collected);
    const found = bestOf(rows, row => test(row) && !used.has(row.fam), worth) || bestOf(rows, test, worth);
    return found && choice(found, 'fallback');
  }

  // 垫步时，愿望单外的异色也去抓：先挑几乎必抓的，每个家族轮一次，先轮稀有的，再少见，再常见。
  // 抓了会换成经验的不在 rows 里，自然轮到下一个。星桃果这类不为它们吃，除非玩家选了「什么都抓」
  const turnOn = () => settings.turn && settings.far === 'farm' && turning;
  function fromTurn(rows, times) {
    if (!turnOn()) return null;
    const seen = row => times[row.fam] || 0, sure = row => Number(row.pf >= 0.95);
    const found = bestOf(rows, row => settings.fallback === 'any' || !row.berryKeys?.length,
      (x, y) => sure(y) - sure(x) || likely(x, y) || seen(x) - seen(y) || tier(x) - tier(y) || easy(x, y));
    return found && choice(found, 'turn');
  }
  // 「什么都抓」由轮换代替；「抓没收集的」先抓没收集的，没有了才轮
  const others = (rows, used, times) => settings.fallback === 'any' && fromTurn(rows, times) || fromFallback(rows, used) || fromTurn(rows, times);

  function whyNot(info, rows) {
    if (info.hopeless) return '哪只都抓不住';
    if (!info.rows.length) return info.far ? '只在另一边的地区' : '到时没有路线';
    if (rows.length) return settings.fallback === 'skip' ? '愿望单里的碰不到' : '没有想要的';
    if (info.rows.every(row => row.late)) return '来不及了';
    const states = new Set(info.rows.filter(row => !row.late).map(row => row.capture.status));
    if (states.has('full')) return '仓库满了';
    if (states.has('settings')) return '自动捕捉没开';
    if (info.rows.some(row => row.capture.berry)) return '要吃蔓莓果才抓得住';
    return states.has('duplicate') ? '能抓的都放满了，会换成经验' : '都抓不住';
  }

  // 选好的这只现在行不行，不行说明原因
  function pickAt(pick, info) {
    const item=info.rows.find(x=>x.id===pick.id);
    if (!item) return null;
    // 「只看不用换图的」只在还待在那一章时算数。走到别的章以后，就照别的路线去抓
    const row = pick.placeCh!=null && pick.placeCh===PCTLive.now.chapter
      ? [item.hereOption,item,...Object.values(item.regionOptions||{})].find(x=>x?.placeCh===pick.placeCh)
      : pick.placeReg ? item.regionOptions?.[pick.placeReg] || (item.placeReg===pick.placeReg ? item : null) : item;
    return row && {...row, lockCh:pick.placeCh===PCTLive.now.chapter ? pick.placeCh : null,lockReg:pick.placeReg};
  }
  function checkPick(pick, info, noBerry) {
    const row = pickAt(pick,info);
    if (noBerry && !row) return {problem:noBerry};
    if (!row) return {problem:info.far ? '只在另一边的地区' : '到时的天气或时段遇不到它', missing:true};
    if (row.requirements) return {problem:row.requirements};
    if (row.late) return {problem:'来不及去它的路线了'};
    if (row.capture.status === 'fail' && !row.capture.berry) return {problem:row.capture.short ? '蔓莓果不够' : '抓不住'};
    if (row.capture.berry && !settings.catch) return {problem:'要先允许吃蔓莓果'};
    if (row.capture.status === 'duplicate') return {problem:'这个家族放满了，会换成经验'};
    if (row.capture.status === 'full') return {problem:'仓库满了'};
    if (row.capture.status === 'settings') return {problem:'自动捕捉没开'};
    return {choice:choice({row, ids:[row.id], p:row.p}, 'pick')};
  }

  // 快到了就不换来换去：上次定的还抓得到，就还是它
  function stay(k, rows, left) {
    const last = settled && left <= 60 && list.find(x => x.k === k)?.choice;
    if (!last || last.by === 'pick' || last.lockReg || last.lockCh!=null) return null;
    const same = rows.filter(row => last.ids.includes(row.id)), row = same.find(x => x.id === last.id);
    return row ? choice({row, ids:same.map(x => x.id), p:chance(row, same, rows)}, last.by, last.wish) : null;
  }

  /* 全自动也等时段：只为愿望单里指名的（整个家族、只要这一种）等，整类的不等，不然每一场都要停。
   * 快到那一场时才算，算一次要看完后面一整天 */
  const WAIT_MAX = 12*HOUR, NEAR = 60;
  const soonest = (x,y) => Number(y.pf>=0.5)-Number(x.pf>=0.5) || x.from-y.from || family(x,y);
  const named = () => wishes.filter(wish=>wish.t!=='rule');
  const holdOf = (row,at) => ({from:row.from,until:row.until||at+24*HOUR,left:holdLeft(row.patch)});
  // 不等的话，从现在到那个时段开始，后面有没有哪一场到场就会去抓同一家族
  async function comesLater(points, k, fam, from) {
    for (const point of points) {
      if (point.k<=k || point.at>from || dropped.has(point.k)) continue;
      const pick=picks[point.k];
      if (pick) { if (pick.id===fam) return true; continue; }
      const info=await PCTLive.info({...point,forecast:{buffs:{},spent:{}}},{keep:settings.keep,settings});
      const wish=fromWishes(truly(info.rows.filter(row=>catches(row) && !avoided.has(point.k+'|'+row.id)),info.rows),new Set());
      if (wish?.fam===fam && wish.p>=0.5) return true;
    }
    return false;
  }
  async function waitFor(entry, points) {
    const {now}=PCTLive, list=named(), prior=entry.choice;
    // 到场时遇得到，可时段还没开始：估出来的时间会偏，打得快就会早到。先去等着
    const due=prior?.by==='wish' && prior.wish && list.some(wish=>SpiderWish.label(wish)===prior.wish);
    if (!list.length || prior && !due && prior.by==='wish' || due && PCTLive.timeKey(now.now)===PCTLive.timeKey(entry.at)) return null;
    // 看一整天要算几百毫秒，会让游戏顿一下：换了时段、存档有变化、又近了一截才重算
    const left=entry.k-now.wildN, key=JSON.stringify([due && prior.id,PCTLive.revision.split(':')[0],PCTLive.timeKey(now.now),PCTLive.timeKey(entry.at),
      left>12 ? 12+Math.ceil(left/12) : left,list,settings,avoided.size,dropped.size]);
    if (waits.get(entry.k)?.key!==key) {
      if (waits.size>40) waits.clear();
      waits.set(entry.k,{key,value:await seekWait(entry,points,list,due && prior)});
    }
    return waits.get(entry.k)?.value || null;
  }
  const waits = new Map();
  async function seekWait(entry, points, list, prior) {
    const {now}=PCTLive;
    for (const atNow of [true,false]) {
      const info=await PCTLive.info(entry,{keep:settings.keep,full:true,atNow,settings});
      const all=info.rows.filter(row=>catches(row) && !avoided.has(entry.k+'|'+row.id));
      if (prior) {
        const row=all.find(x=>x.id===prior.id);
        return row?.wait && row.from-now.now<=WAIT_MAX ? {...prior,chapter:row.chapter,route:row.route,placeReg:row.placeReg,startAt:row.startAt,hold:holdOf(row,entry.at)} : null;
      }
      const rows=truly(all.filter(row=>row.wait && row.from-now.now<=WAIT_MAX),info.rows);
      // 几只都要等时，先到时段的先去：等别的途中它一出现也会去抓它
      const found=list.map(wish=>({wish,hit:bestOf(rows,row=>SpiderWish.match(wish,row,hot.list),soonest)})).filter(x=>x.hit).sort((x,y)=>x.hit.row.from-y.hit.row.from);
      for (const {wish,hit} of found) {
        if (!await comesLater(points,entry.k,hit.row.fam,hit.row.from))
          return {...choice(hit,'wish',SpiderWish.label(wish)),named:true,hold:holdOf(hit.row,entry.at)};
      }
    }
    return null;
  }

  async function build(auto, points, urgent=false, ahead=points) {
    const {now} = PCTLive, next = [], used = new Set();
    if (turns.account !== now.account) turns = {account:now.account, k:0, times:{}};
    const times = {...turns.times};
    if (wishes.some(wish => wish.hot) && Date.now() - hot.at > 4 * HOUR) hot = {at:Date.now(), list:await PCTLive.call('hot').catch(() => [])};
    // 预算随已排场次推进，前面刚吃的果在时限内复用，不能把同一颗库存排给多个时段。
    const forecast={buffs:{},spent:{}};
    for (const point of points) {
      const missingStar = point.starf==='need' && !(forecast.buffs.shiny?.until>point.at+PCTLive.pace);
      let noBerry = !missingStar ? '' : !settings.starf ? '要先允许吃星桃果' :
        (now.stock['starf-berry']||0)-(forecast.spent['starf-berry']||0) <= settings.keep ? '星桃果不够' : '';
      const entry = {...point,forecast:{buffs:{...forecast.buffs},spent:{...forecast.spent}},eats:missingStar,count:0,choice:null,why:''};
      const info=await PCTLive.info(entry,{keep:settings.keep,settings});
      if (info.rows.length) noBerry='';
      const rows=truly(info.rows.filter(row=>catches(row) && !avoided.has(point.k+'|'+row.id)),info.rows);
      entry.count=rows.length;
      entry.dead=!info.rows.some(row=>!row.late && (row.capture.status==='success'||row.capture.berry));
      const pick=picks[point.k];
      if (pick) {
        const {choice:chosen,problem,missing}=checkPick(pick,info,noBerry);
        entry.pick={...pick,problem:problem||''};
        entry.choice=chosen||null;
        if (settings.hold && (missing || chosen && point.k-now.wildN<=60)) {
          // 估出来的到达时间会偏：打得比估计快，就会在时段开始前走到草丛。现在还遇不到的，一定等到时段真的开始
          const later=async atNow=>pickAt(pick,await PCTLive.info(entry,{keep:settings.keep,full:true,atNow,settings}));
          let row=await later(true);
          if (missing && !(row?.wait && catches(row))) row=await later(false);
          if (row?.wait && catches(row)) {
            entry.choice={...choice({row,ids:[row.id],p:row.p},'pick'),hold:holdOf(row,point.at)};
            entry.pick.problem='';
          }
        }
      }
      if (!entry.choice && !pick && auto && !noBerry && !dropped.has(point.k)) {
        const wish=fromWishes(rows,used), prior=stay(point.k,rows,point.k-now.wildN);
        entry.choice=wish || (prior?.by==='fallback' || prior?.by==='turn' && turnOn() ? prior : null) || others(rows,used,times);
      }
      if (auto && settings.hold && !pick && !noBerry && !dropped.has(point.k) && point.k-now.wildN<=NEAR) entry.choice=await waitFor(entry,ahead) || entry.choice;
      if (!entry.choice) entry.why=entry.pick?.problem || noBerry || (dropped.has(point.k)?'刚才没成功':rows.length&&!auto?'':whyNot(info,rows));
      else {
        const picked=entry.choice;
        if (picked.p>=0.5) used.add(picked.fam);
        if (picked.by==='turn') times[picked.fam]=(times[picked.fam]||0)+1;
        entry.eats=picked.berryKeys.includes('starf-berry');
        if (entry.eats) entry.starf='need';
        const at=picked.hold?.from || point.at;
        for (const key of [...picked.berryKeys,...picked.berry?[picked.berry]:[]]) {
          const group=key==='starf-berry'?'shiny':key==='enigma-berry'?'dex':key.endsWith('razz-berry')?'capture':'rare';
          forecast.spent[key]=(forecast.spent[key]||0)+1;
          forecast.buffs[group]={key,until:at+Math.max(0,(now.buffMinutes||60)*60000 - PCTLive.pace*4)};
        }
      }
      next.push(entry);
      if (urgent && entry.choice) break;
    }
    if (!urgent) settled = true;
    return next;
  }

  // 靠近闪点优先算首个可以执行的选择，面板的远期排表独立完成，避免等几十次跨页面读取。
  let immediate=null, avoidStamp='';
  async function update(auto, urgent=false, protectLeft=0) {
    await ready;
    const {now} = PCTLive;
    if (adopt(now.account)) { list=[]; immediate=null; dropped.clear(); avoided.clear(); dirty=true; }
    const points=await PCTLive.points(), revision=PCTLive.revision;
    if (avoidStamp!==revision) { avoided.clear(); avoidStamp=revision; }
    const version=pickVersion;
    const key=[revision,version,auto,...points.map(x=>x.k+':'+x.starf+':'+PCTLive.timeKey(x.at)+':'+Math.min(60,x.k-now.wildN))].join('|');
    if (!dirty && key===stamp && !building) { immediate=null; return list; }
    if (urgent && points.length && points[0].k-now.wildN<=60) {
      const soon=await build(auto,points.filter(x=>x.k-now.wildN<=60),true,points);
      if (now.account!==PCTLive.now.account || version!==pickVersion) return [];
      if (soon.some(x=>x.choice || x.pick && x.k-now.wildN<=protectLeft)) { immediate=soon; return soon; }
    }
    if (building) await building;
    if (now.account!==PCTLive.now.account || version!==pickVersion) return [];
    if (dirty || key!==stamp) {
      dirty=false;
      const task=build(auto,points).then(next=>{
        if (revision===PCTLive.revision && owner===now.account && version===pickVersion) {
          stamp=key; list=next; immediate=null;
        } else dirty=true;
      },error=>{dirty=true;throw error;}).finally(()=>{ if(building===task) building=null; });
      building=task;
      await task;
    }
    return list;
  }
  const forget = k => { delete picks[k]; dirty = true; return savePicks().catch(()=>{}); };

  globalThis.PCTPlan = { holdLeft,
    ready, update, catches,
    get pickVersion() { return pickVersion; },
    get list() {
      return immediate ? immediate.concat(list.filter(row=>row.k>immediate.at(-1).k)) : list;
    },
    get settings() { return settings; },
    get wishes() { return wishes; },
    set turning(value) { if (turning !== !!value) { turning = !!value; dirty = true; } },
    // 轮到的那只真的遇到了，才算轮过
    turned({k, choice}, met) {
      if (choice.by !== 'turn' || k <= turns.k || turns.account !== PCTLive.now.account || !choice.ids.includes(met?.id)) return;
      turns = {...turns, k, times:{...turns.times, [choice.fam]:(turns.times[choice.fam] || 0) + 1}};
      dirty = true;
      void chrome.storage.local.set({[TURN]:turns}).catch(() => {});
    },
    hasPicks: () => Object.keys(picks).some(k => Number(k) >= (PCTLive.now?.wildN ?? Infinity)),
    async change(patch) { setSettings({...settings, ...patch}); await chrome.storage.local.set({[SETTINGS]:settings}); },
    pick(k, row, locks={}) { return changePick(k,{id:row.id,name:row.name,...locks}); },
    unpick:k=>changePick(k,null),
    clearPicks() { adopt(PCTLive.now?.account); pickVersion++; picks={}; immediate=null; dirty=true; return savePicks().catch(()=>{}); },
    drop(k) { dropped.add(k); if (picks[k]) void forget(k); dirty = true; },
    savePace:() => chrome.storage.local.set({[PACE]:{pace:PCTLive.pace, places:PCTLive.places, grindBook:PCTLive.grindBook}}).catch(() => {}),
    // 只排除本次复核失败的具体形态，不连带跳过同家族的其他精灵。
    avoid(k, id) { avoided.add(k + '|' + id); dirty = true; },
    tidy() { const {wildN} = PCTLive.now; for (const k of Object.keys(picks)) if (Number(k) < wildN) void forget(k); for (const k of dropped) if (k < wildN) dropped.delete(k); for (const key of avoided) if (parseInt(key) < wildN) avoided.delete(key); }
  };
})();
