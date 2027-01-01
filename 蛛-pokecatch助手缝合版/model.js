(() => {
  'use strict';
  const D = window.MegaSources;
  const R = window.MegaStoneRules;
  const wild = Object.fromEntries(D.wild.flatMap(rule => [].concat(rule.gem).map(key => [key,rule])));
  const spots = Object.fromEntries(D.spots.map(rule => [rule.gem,rule]));
  const raids = Object.fromEntries(D.raids.map(rule => [rule.key,rule]));
  const geodes = R.geodeKeys;
  const rankSpecies = {gardevoirite:282,salamencite:373,garchompite:445};
  const megaBases={70941:94,71811:181,73081:308,73231:323,73541:354,74751:475,72821:282,73731:373,74451:445};
  const baseSpecies=id=>megaBases[id]??id;
  const weekly = R.weeklyIds;
  const wx = {...R.weather,day:'白天',night:'夜晚',fog:'起雾',sun:'大晴天'};
  const region = {kanto:'关都',johto:'城都',hoenn:'丰缘',sinnoh:'神奥',unova:'合众',kalos:'卡洛斯'};
  const readyEggs = (save,now) => (save.pension?.eggs || []).filter(egg => Number(egg.hatchAt) <= now);
  function hash(text) {
    let a = 1779033703 ^ (24348 << 16 | 41597);
    let b = 3144134277 ^ (15337 << 16 | 49222);
    for (let i=0; i<text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c,2654435761);
      b = Math.imul(b ^ c,1597334677);
    }
    a = Math.imul(a ^ a >>> 16,2246822507) ^ Math.imul(b ^ b >>> 13,3266489909);
    b = Math.imul(b ^ b >>> 16,2246822507) ^ Math.imul(a ^ a >>> 13,3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)) / 9007199254740992;
  }
  function roll(save,key,k,channel) {
    return hash([String(save.trainer?.since ?? '')+':'+String(save.trainer?.id ?? ''),key,k,channel].join('|'));
  }
  function complete(save,key) {
    return !!(R.found(save,key,false) && R.found(save,key,true));
  }
  function hatchProgress(save){
    const goal=D.mega.nurseGoal;
    const count=index=>Math.min(goal,Math.max(0,Math.floor(Number(save.mega?.au?.[index])||0)));
    return {goal,normal:count(0),shiny:count(1)};
  }
  function nextVariant(save,key,prediction,now,{story=true}={}) {
    if(!save?.adv||complete(save,key))return null;
    if(story&&fixedSource(save,key))return 'normal';
    if(prediction?.left!=null&&prediction.pick===key)return prediction.shiny?'shiny':'normal';
    if(raids[key]?.shiny&&!R.found(save,key,true))return 'shiny';
    if(key==='metagrossite')return R.found(save,key,false)?'shiny':'normal';
    if(key==='alakazite'){
      if(R.found(save,key,false))return 'shiny';
      if(R.found(save,key,true))return 'normal';
    }
    if(key==='kangaskhanite'){
      const egg=readyEggs(save,now).find(egg=>Number(egg.id)===115&&!R.found(save,key,!!egg.shiny));
      if(egg)return egg.shiny?'shiny':'normal';
    }
    if(key==='audinite'){
      const earned=unclaimedNurseryVersions(save);
      if(earned.length===1)return earned[0];
      const variants=[...new Set((save.pension?.mons||[]).map(slot=>slot.mon)
        .filter(mon=>mon?.id===531&&!R.found(save,key,!!mon.shiny)).map(mon=>Number(!!mon.shiny)))];
      variants.sort((a,b)=>(save.mega?.au?.[b]||0)-(save.mega?.au?.[a]||0));
      if(variants.length===1||variants.length===2&&(save.mega?.au?.[variants[0]]||0)>(save.mega?.au?.[variants[1]]||0)){
        return variants[0]?'shiny':'normal';
      }
    }
    return null;
  }
  function unclaimedNurseryVersions(save){
    const progress=hatchProgress(save);
    return ['normal','shiny'].filter(variant=>progress[variant]>=progress.goal&&!R.found(save,'audinite',variant==='shiny'));
  }
  let predictionSignature='';
  const predictionCache=new Map();
  const overviewCache=new Map();
  function spotCooldown(save,key){
    const last=Number(save.mega?.qb?.[key]);
    const battles=Number(save.stats?.battles||0);
    return Number.isFinite(last)&&battles>=last?Math.max(0,D.mega.spotGap-(battles-last)):0;
  }
  function refreshPredictionCache(save){
    const signature=JSON.stringify([save.trainer.since,save.trainer.id,save.mega,save.under?.opened?.[4],save.under?.stoneDry]);
    if(signature!==predictionSignature){
      predictionSignature=signature;
      predictionCache.clear();
      overviewCache.clear();
    }
  }
  function predict(save,key){
    if(!save?.trainer)return null;
    refreshPredictionCache(save);
    if(!predictionCache.has(key))predictionCache.set(key,computePrediction(save,key));
    const prediction=predictionCache.get(key);
    return prediction&&spots[key]?{...prediction,cool:spotCooldown(save,key)}:prediction;
  }
  function computePrediction(save,key) {
    if(complete(save,key))return null;
    const source=dropSource(save,key);
    if(!source)return null;
    let firstOther=null;
    for(const drop of simulateDrops(save,key,source)){
      if(drop.pick===key){
        if(spots[key]&&drop.left===0||raids[key])return drop;
        return {...drop,firstOther};
      }
      firstOther??={left:drop.left,pick:drop.pick,shiny:drop.shiny};
    }
    return {left:null,unit:source.unit};
  }
  function dropSource(save,key){
    const m = save.mega || {};
    const rule = wild[key];
    const spotPending = m.wait && Object.hasOwn(m.wait,key) ? m.wait[key] : m.spot?.key === key ? +!!m.spot.shiny : null;
    if(rule)return {tag:'gem:'+(rule.tag||key),base:m.n?.[rule.tag||key],rate:rule.rate,channel:0,unit:'场有效击败',pool:[].concat(rule.gem),pickChannel:1,shinyChannel:2};
    if(raids[key])return {tag:'mraid:'+key,base:m.r?.[key],rate:raids[key].gem??D.mega.chapter.GEM,channel:1,unit:'场胜利'};
    if(spots[key])return {tag:'spot:'+key,base:m.q?.[key],rate:D.mega.spotRate,channel:0,unit:'次地点判定',spotPending,shinyChannel:1};
    if(geodes.includes(key))return {tag:'geode4',base:save.under?.opened?.[4],rate:D.mega.geodes.RATE,channel:20,unit:'个至尊晶洞',pool:geodes,pickChannel:21,shinyChannel:22};
    return null;
  }
  function* simulateDrops(save,key,source,claimNormal=false){
    const {tag,base,rate,channel,unit,pool,pickChannel,shinyChannel,spotPending}=source;
    const start = Math.max(0,Math.floor(Number(base)||0));
    const stock=new Map((pool||[key]).map(id=>[id,[!!R.found(save,id,false),!!R.found(save,id,true)]]));
    const own=stock.get(key);
    if(claimNormal)own[0]=true;
    if(spotPending!=null){
      own[+!!spotPending]=true;
      yield {left:0,pick:key,shiny:!!spotPending,unit};
    }
    const raidRule = raids[key];
    const spotRule = spots[key];
    const wildRule = wild[key];
    const geodeRule = geodes.includes(key);
    const raidPity = raidRule && raidRule.gem == null ? D.mega.chapter.PITY : null;
    const spotPity = spotRule ? (D.mega.spotPity || { FROM: 35, STEP: 0.005 }) : null;
    const wildPityCfg = D.mega.wildPity || { STEP: 0.005, FROM: { '0.01': 100, '0.015': 75, '0.03': 50 } };
    const wildPity = wildRule ? {
      FROM: wildPityCfg.FROM?.[String(rate)] ?? wildPityCfg.FROM?.[rate] ?? Math.round(1.5 / rate),
      STEP: wildPityCfg.STEP ?? 0.005
    } : null;
    const geodePity = geodeRule ? (D.mega.geodes.PITY || { FROM: 10, STEP: 0.025 }) : null;
    const savedDry = save.mega?.dry?.[key];
    const dry = raidRule ? {
      n: savedDry ? Math.max(0, Math.floor(Number(savedDry.n) || 0)) : start,
      s: savedDry ? Math.max(0, Math.floor(Number(savedDry.s) || 0)) : Math.floor(start * D.mega.chapter.SHINY)
    } : null;
    let spotDry = 0;
    if (spotRule) {
      const qd = save.mega?.qd;
      if (qd && Object.hasOwn(qd, key)) spotDry = Math.max(0, Math.floor(Number(qd[key]) || 0));
      else spotDry = (R.found(save, key, false) || R.found(save, key, true)) ? 0 : start;
    }
    let wildDry = 0;
    if (wildRule) {
      const wTag = wildRule.tag || key;
      const nd = save.mega?.nd;
      if (nd && Object.hasOwn(nd, wTag)) wildDry = Math.max(0, Math.floor(Number(nd[wTag]) || 0));
      else wildDry = [].concat(wildRule.gem).some(id => R.found(save, id, false) || R.found(save, id, true)) ? 0 : start;
    }
    let geodeDry = 0;
    if (geodeRule) {
      if (Number.isFinite(save.under?.stoneDry)) geodeDry = Math.max(0, Math.floor(Number(save.under.stoneDry)));
      else geodeDry = geodes.some(id => R.found(save, id, false) || R.found(save, id, true)) ? 0 : start;
    }
    for (let offset=0; offset<6000; offset++) {
      if(own.every(Boolean))return;
      const k = start+offset;
      if (raidRule) {
        const shiny=!!raidRule.shiny||own[0]||roll(save,tag,k,0)<D.mega.chapter.SHINY;
        let chance=rate;
        if(raidPity){
          const v=(shiny?dry.s:dry.n)+1;
          const from=shiny?raidPity.SHINY_FROM:raidPity.FROM;
          const step=shiny?raidPity.SHINY_STEP:raidPity.STEP;
          chance=Math.min(1,rate+Math.max(0,v-from+1)*step);
        }
        const hit=roll(save,tag,k,channel)<chance;
        if(!own[+shiny]){
          if(shiny)dry.s=hit?0:dry.s+1;
          else dry.n=hit?0:dry.n+1;
          if(hit){
            own[+shiny]=true;
            yield {left:offset+1,pick:key,shiny,unit};
          }
        }
        continue;
      }
      const effRate = spotPity
        ? Math.min(1, rate + Math.max(0, spotDry + 2 - spotPity.FROM) * spotPity.STEP)
        : wildPity
          ? Math.min(1, rate + Math.max(0, wildDry + 2 - wildPity.FROM) * wildPity.STEP)
          : geodePity
            ? Math.min(1, rate + Math.max(0, geodeDry + 2 - geodePity.FROM) * geodePity.STEP)
            : rate;
      if (roll(save,tag,k,channel)>=effRate) {
        if (spotPity) spotDry++;
        else if (wildPity) wildDry++;
        else if (geodePity) geodeDry++;
        continue;
      }
      if (spotPity) spotDry = 0;
      else if (wildPity) wildDry = 0;
      else if (geodePity) geodeDry = 0;
      const eligible=pool?.filter(id=>!stock.get(id).every(Boolean));
      const pick=pool?eligible[Math.floor(roll(save,tag,k,pickChannel)*eligible.length)]:key;
      const balance = stock.get(pick);
      const shiny=balance[0]||(!balance[1]&&roll(save,tag,k,shinyChannel)<.1);
      balance[+shiny]=true;
      yield {left:offset+1,pick,shiny,unit};
    }
  }
  function acquisitionOverview(save,key,canFarm){
    if(!save?.trainer)return null;
    const owned={normal:!!R.found(save,key,false),shiny:!!R.found(save,key,true)};
    const result=Object.fromEntries(Object.entries(owned).map(([variant,found])=>[variant,found?{left:0,owned:true}:null]));
    if(owned.normal&&owned.shiny)return result;
    const claimNormal=!!fixedSource(save,key);
    if(claimNormal)result.normal={left:1,unit:'次领取'};
    if(!canFarm)return result;
    if(key==='audinite'){
      const progress=hatchProgress(save);
      for(const variant of Object.keys(owned)){
        if(!owned[variant])result[variant]={left:progress.goal-progress[variant],unit:'枚蛋'};
      }
      return result;
    }
    if(key==='metagrossite'){
      const top=Math.max(Number(save.tower?.top)||0,Number(save.tower?.best?.floor)||0,Number(save.tower?.prev?.floor)||0);
      if(!owned.normal)result.normal={left:Math.max(0,165-top),unit:'层'};
      if(!owned.shiny)result.shiny={left:Math.max(0,200-top),unit:'层'};
      return result;
    }
    if(rankSpecies[key]){
      for(const variant of Object.keys(owned)){
        const rank=bestRank(save,key,variant);
        if(!owned[variant]&&rank!=null)result[variant]={left:Math.max(0,5-rank),unit:'阶'};
      }
      return result;
    }
    if(key==='kangaskhanite'){
      for(const variant of Object.keys(owned)){
        if(!owned[variant]&&(save.pension?.eggs||[]).some(egg=>Number(egg.id)===115&&!!egg.shiny===(variant==='shiny'))){
          result[variant]={left:1,unit:'枚袋兽蛋'};
        }
      }
      return result;
    }
    refreshPredictionCache(save);
    const cacheKey=key+':'+claimNormal;
    if(overviewCache.has(cacheKey))return overviewCache.get(cacheKey);
    const source=dropSource(save,key);
    if(source){
      for(const drop of simulateDrops(save,key,source,claimNormal)){
        if(drop.pick!==key)continue;
        const variant=drop.shiny?'shiny':'normal';
        result[variant]??={left:drop.left,unit:drop.unit,afterGift:claimNormal&&drop.shiny};
      }
    }
    overviewCache.set(cacheKey,result);
    return result;
  }
  function bestRank(save,key,variant){
    const owned=[...(save.mons||[]),...(save.pension?.mons||[]).map(slot=>slot.mon),
      ...(save.under?.slots||[]).flatMap(slot=>slot.mons||[])].filter(mon=>mon&&!mon.lent);
    const ranks=owned.filter(mon=>baseSpecies(mon?.id)===rankSpecies[key]&&(!variant||!!mon.shiny===(variant==='shiny'))&&!R.found(save,key,!!mon.shiny))
      .map(mon=>Number(mon.rank)||0);
    return ranks.length?Math.max(...ranks):null;
  }
  function weatherRoll(text) {
    let result = 2166136261;
    for (const c of text) result = Math.imul(result ^ c.charCodeAt(0),16777619);
    result = Math.imul(result ^ result >>> 16,2246822507);
    result = Math.imul(result ^ result >>> 13,3266489909);
    return ((result ^ result >>> 16) >>> 0)/4294967296;
  }
  function daytime(chapter,save,now) {
    if (chapter.d && !(save.adv.unlocked > chapter.i)) return 'day';
    const hour = new Date(now).getHours();
    return hour < 8 || hour >= 20 ? 'night' : 'day';
  }
  function indoor(node) {
    return node.i ?? (/^(cave|gym|pokecenter)/.test(node.b||'') ||
      !!node.a?.length && node.a.every(area => /cave|tunnel|tower|mansion|silph|power-plant|well|ice-path|whirl|mortar|falls|dragons-den|seafoam|mt-moon|victory-road|-b?\d+f\b|underground|dojo|rocket-hq|house|lab|department|game-corner|pokemon-center/i.test(area)));
  }
  function climate(chapter,node) {
    const config = D.weather;
    const weights = {...((typeof node.c==='string'?config.CLIMATES[node.c]:node.c)||config.CLIMATES[node.b])};
    for (const key of config.REGION_OFF?.[chapter.r]||[]) delete weights[key];
    for (const rules of [config.REGION_WEIGHTS?.[chapter.r]?.all,config.REGION_WEIGHTS?.[chapter.r]?.[node.b]]) {
      for (const [key,multiplier] of Object.entries(rules||{})) if(weights[key]) weights[key]*=multiplier;
    }
    return weights;
  }
  // 目标地点按时段随机出的天气，不含章节 Mega 战带来的天气
  function naturalWeather(chapter,node,save,now) {
    if (indoor(node)) return null;
    const slot=Math.floor(now/R.hour);
    const target=climate(chapter,node);
    if (!Object.keys(target).length) return null;
    let streak=0;
    while(streak<64 && weatherRoll('ch'+chapter.i+'|'+(slot-streak))<D.weather.CHANCE) streak++;
    if (!(streak%2)) return null;
    const weights={};
    for (const step of chapter.steps.filter(x=>!x.i)) {
      for (const [k,v] of Object.entries(climate(chapter,step))) weights[k]=(weights[k]||0)+v;
    }
    const night=daytime(chapter,save,now)==='night';
    const entries=Object.entries(weights).filter(([k])=>!(night&&D.weather.TYPES[k]));
    if (!entries.length) return null;
    let ticket=weatherRoll(slot+'|ch'+chapter.i)*entries.reduce((sum,[,weight])=>sum+weight,0);
    const main=entries.find(([,weight])=>(ticket-=weight)<=0)?.[0]||entries[0][0];
    return [main,...(D.weather.TRANSLATE[main]||[])].find(k=>target[k]&&!(night&&D.weather.TYPES[k]))||null;
  }
  // 雨、雪类章节 Mega 战：目标地点自然下雨、下雪时也会开放（游戏 v0.6.332 起）
  function raidStarts(rule,save,slot) {
    if (R.active(rule.key,slot)) return true;
    if (rule.when!=='rain'&&rule.when!=='snow') return false;
    const chapter=D.chapters.find(item=>item.r===rule.reg&&item.n===rule.chapter);
    const node=chapter?.steps.find(step=>rule.at.includes(step.n));
    return !!node&&naturalWeather(chapter,node,save,slot*R.hour)===rule.when;
  }
  // 雾莲果生效期间开放的章节 Mega 战会多留 1 小时。续过的，接下来那一小时一定关着，两场雨不能接连续下去（游戏 v0.6.40 起）
  function roamBerryAt(save,slot) {
    const berry=save.buffs?.roam;
    if (!berry||berry.side==='from'&&save.link?.side==='to') return false;
    const start=slot*R.hour;
    return [[berry.at??berry.until-8*R.hour,berry.until],berry.was].some(span=>span&&span[0]<start+R.hour&&span[1]>start);
  }
  const raidExtended=(rule,save,slot)=>roamBerryAt(save,slot-1)&&!raidStarts(rule,save,slot)&&raidStarts(rule,save,slot-1)&&!raidExtended(rule,save,slot-2);
  function raidOpen(rule,save,slot) {
    return raidStarts(rule,save,slot)?!raidExtended(rule,save,slot-1):raidExtended(rule,save,slot);
  }
  // 现在开着的这场什么时候关
  function raidCloses(rule,save,slot) {
    let end=slot;
    while(end<slot+12&&raidOpen(rule,save,end))end++;
    return end*R.hour;
  }
  // 现在吃一个雾莲果，能不能让它多留 1 小时
  const raidCanExtend=(rule,save,slot)=>raidOpen(rule,save,slot)&&raidStarts(rule,save,slot)&&!raidStarts(rule,save,slot+1)&&!roamBerryAt(save,slot);
  const nextRaidCache=new Map();
  function nextRaid(rule,save,slot) {
    const cacheKey=[rule.key,slot,save.buffs?.roam?.until||0].join('|');
    if (!nextRaidCache.has(cacheKey)) {
      let found=null;
      for (let offset=1;offset<=720&&found===null;offset++) if (raidOpen(rule,save,slot+offset)) found=(slot+offset)*R.hour;
      if (nextRaidCache.size>64) nextRaidCache.clear();
      nextRaidCache.set(cacheKey,found);
    }
    return nextRaidCache.get(cacheKey);
  }
  // 章节 Mega 战（和它带来的天气）要通关卡洛斯联盟才有，那一章也得去得了
  const raidsOn=(chapter,save)=>((save.adv?.badges||[]).includes('Maître Kalos')||Number(save.adv?.unlocked)>100)&&chapter.i<=(save.adv?.unlocked??-1);
  function weatherAt(chapter,node,save,now) {
    if (indoor(node)) return null;
    const slot=Math.floor(now/R.hour);
    const fixed=Array.isArray(chapter.w)?chapter.w[slot%chapter.w.length]:chapter.w;
    if (fixed) return fixed;
    const roaming = Object.entries(save.roam?.at || {}).find(([,entry])=>entry.ch===chapter.i && entry.until>now);
    const roamWeather = {243:'storm',244:'sun',245:'rain',380:'breeze',381:'breeze',641:'gale',642:'storm'};
    if (roaming && roamWeather[roaming[0]]) return roamWeather[roaming[0]];
    const raid=raidsOn(chapter,save)&&D.raids.find(rule=>rule.reg===chapter.r&&rule.chapter===chapter.n);
    if (raid?.when && raid.at.includes(node.n) && raidOpen(raid,save,slot)) return raid.when;
    let w=naturalWeather(chapter,node,save,now);
    const calm={storm:'rain',blizzard:'snow'};
    if(w&&w in calm&&raid&&raid.when===w&&raid.at.includes(node.n)&&!(raid.shiny&&R.found(save,raid.key,true))){
      w=calm[w];
    }
    return w;
  }
  function matchConditions(candidate,rule,save,now) {
    const condition=rule.when;
    if (!condition) return true;
    const chapter=D.chapters[candidate.i], node=chapter.steps.find(n=>n.n===candidate.n && n.g)||chapter.steps.find(n=>n.n===candidate.n);
    if (!node) return false;
    // 黑鲁加进化石：夜晚时，地下室、广播塔等室内地点也会掉落（游戏 v0.6.331 起）
    if (indoor(node)) return !!rule.inside&&daytime(chapter,save,now)===condition;
    if (condition==='day'||condition==='night') return daytime(chapter,save,now)===condition;
    return weatherAt(chapter,node,save,now)===condition;
  }
  function fixedSource(save,key) {
    if (!save?.adv||R.found(save,key,false)) return null;
    return (D.fixed[key]||[]).find(source=>{
      const gifts=save.adv.gifts||{};
      if(source.i>Number(save.adv.unlocked||0)||gifts[source.gift]||source.once&&gifts[source.once])return false;
      if (!source.starterKey) return true;
      return Number(gifts[source.starterKey])===source.starter;
    })||null;
  }
  function queuePriority(key,decision){
    if(decision.mode==='raid'||decision.mode==='weekly')return 0;
    if(decision.mode!=='wild'&&decision.mode!=='spot')return 2;
    const rule=wild[key]||spots[key];
    if(rule?.when)return rule.when==='day'||rule.when==='night'?2:1;
    const pool=decision.target?.pool;
    if(decision.mode==='wild'&&pool&&rule?.fam.every(id=>!['base','day','night'].some(slot=>pool[slot]?.[id]>0)))return 1;
    return 2;
  }
  function wildScore(candidate,rule,save,now) {
    const chapter=D.chapters[candidate.i], node=chapter.steps[candidate.step], base=candidate.pool.base||{};
    const active={...base};
    const keys=indoor(node)?[]:[daytime(chapter,save,now),weatherAt(chapter,node,save,now)].filter(Boolean);
    for(const [condition,table] of Object.entries(candidate.pool)){
      if(!keys.includes(condition))continue;
      for(const [id,weight] of Object.entries(table)){
        active[id]=base[id]>0?(active[id]||0)*weight/base[id]:weight;
      }
    }
    const limit={kanto:151,johto:251,hoenn:386,sinnoh:493,unova:649,kalos:721}[chapter.r];
    const total=Object.entries(active).reduce((sum,[id,weight])=>sum+(+id<=limit||+id>1000?weight:0),0);
    const odds=total?rule.fam.reduce((sum,id)=>sum+(active[id]||0),0)/total:0;
    const leadingWild=chapter.steps.slice(0,candidate.step).reduce((sum,step)=>sum+(step.g||0),0);
    // Give preference to a fast reset and fewer non-target fights before the pool.
    const efficiency=odds*candidate.g/(3+leadingWild+candidate.step*.75+candidate.g);
    return {...candidate,odds,efficiency};
  }
  // 现在这个时段把目标一家全关在外面的：返回该等的那个时段
  function shutPhase(candidates,rule,save,now) {
    const phase=daytime(D.chapters[candidates[0].i],save,now),other=phase==='night'?'day':'night';
    const has=(route,key)=>rule.fam.some(id=>(route.pool[key]?.[id]??route.pool.base?.[id]??0)>0);
    return candidates.every(route=>daytime(D.chapters[route.i],save,now)===phase&&!has(route,phase))&&candidates.some(route=>has(route,other))?other:'';
  }
  function spotTeamPlan(save,rule,forms,avoid=[]){
    const roster=save.mons||[];
    const team=save.team||[];
    const members=new Map(roster.map(mon=>[mon.uid,mon]));
    const species=mon=>forms?.[mon?.id]??baseSpecies(mon?.id);
    const required=new Set(rule.team);
    const excluded=new Set(avoid);
    const present=new Set(team.map(uid=>species(members.get(uid))));
    const missing=rule.team.filter(id=>!present.has(id));
    const conflicting=team.flatMap((uid,index)=>excluded.has(species(members.get(uid)))?[index]:[]).reverse();
    if(conflicting.includes(0))return null;
    const slots=[...conflicting,...Array.from({length:Math.max(0,6-team.length)},(_,index)=>team.length+index)];
    for(let index=team.length-1;index>=0;index--){
      if(!conflicting.includes(index)&&!required.has(species(members.get(team[index]))))slots.push(index);
    }
    const link=save.link;
    const regionOf=mon=>mon.reg==='kanto2'?'johto':mon.reg||'kanto';
    const used=new Set(team);
    const spare=conflicting.length?roster.filter(mon=>mon.id<1000).sort((a,b)=>(b.level||0)-(a.level||0)):[];
    const replacementIds=[...missing,...Array(Math.max(0,conflicting.length-missing.length)).fill(null)];
    const swaps=replacementIds.map((id,index)=>{
      // 只是换下会抢判定的那只时，补等级最高、队里还没有的普通宝可梦
      const mon=(id===null?spare:roster).find(mon=>mon.uid&&!used.has(mon.uid)&&
        (id===null?!excluded.has(species(mon))&&!present.has(species(mon))&&!required.has(species(mon)):mon.id===id)&&
        (!link||(regionOf(mon)===link.to)===(link.side!=='from')));
      if(!mon||slots[index]==null)return null;
      used.add(mon.uid);
      return {uid:mon.uid,id:mon.id,slot:slots[index]};
    });
    if(swaps.includes(null))return null;
    const road=save.road;
    const roadNeedsHeal=Array.isArray(road)&&road.length>0&&
      (rule.team.some(id=>!road.some(uid=>species(members.get(uid))===id))||road.some(uid=>excluded.has(species(members.get(uid)))));
    return {swaps,roadNeedsHeal,missing:missing.length};
  }
  const weatherForecastCache=new Map();
  let weatherForecastSlot=-1;
  function nextWeatherWindow(key,candidates,rule,mode,save,now){
    const slot=Math.floor(now/R.hour);
    if(slot!==weatherForecastSlot){weatherForecastSlot=slot;weatherForecastCache.clear();}
    const cacheKey=key+'|'+mode+'|'+(rule.when||'')+'|'+candidates.map(c=>c.i+':'+c.n).join(',');
    if(weatherForecastCache.has(cacheKey))return weatherForecastCache.get(cacheKey);
    let found=null;
    const maxHours=168;
    for(let h=1;h<=maxHours;h++){
      const t=(slot+h)*R.hour;
      let ok=candidates.filter(route=>matchConditions(route,rule,save,t));
      if(ok.length&&mode==='wild'){
        if(key==='pinsirite') ok=ok.filter(route=>route.n!=='Safari des Amis');
        ok=ok.filter(route=>wildScore(route,rule,save,t).odds>0);
      }
      if(ok.length){found=t;break;}
    }
    weatherForecastCache.set(cacheKey,found);
    return found;
  }
  function decide(save,key,now,dom={},variant=null,{skipFixed=false,autoSpotTeam=false}={}) {
    if (!save?.adv) return {reason:'等待游戏存档'};
    const done=variant?!!R.found(save,key,variant==='shiny'):complete(save,key);
    if (done) return {done,reason:'对应版本已集齐'};
    const fixed=skipFixed||variant==='shiny'&&raids[key]?.shiny?null:fixedSource(save,key);
    if(fixed) return {ready:true,mode:'fixed',priority:0,target:fixed,location:'卡洛斯 · '+D.placeName(fixed.n),
      reason:variant==='shiny'?'先领取一次性普通石，再继续刷异色':fixed.id?'首次击败固定 Boss · 必得普通版':'一次性剧情赠礼 · 普通版'};
    if (wild[key]||spots[key]||raids[key]) {
      const mode=raids[key]?'raid':spots[key]?'spot':'wild';
      const rule=raids[key]||spots[key]||wild[key];
      if(mode==='raid'&&variant==='normal'&&rule.shiny)return {reason:'此章节战仅掉异色版，普通版来自剧情'};
      const candidates=D.candidates[key].filter(route=>route.i<=save.adv.unlocked);
      if (!candidates.length) return {reason:'目标章节尚未解锁'};
      if(mode==='spot'&&predict(save,key)?.left===0){
        const target=candidates[0];
        return {ready:true,mode,target,location:region[D.chapters[target.i].r]+' · '+D.placeName(target.n),reason:'地点奖励等待拾取'};
      }
      let allowed, closes;
      if(mode==='raid') {
        const slot=Math.floor(now/R.hour), candidate=candidates[0], chapter=D.chapters[candidate.i];
        const node=chapter.steps.find(step=>step.n===candidate.n);
        if(!raidOpen(rule,save,slot)) return {reason:'章节 Mega 战未开放',next:nextRaid(rule,save,slot)};
        closes=raidCloses(rule,save,slot);
        if(rule.when && (!node||weatherAt(chapter,node,save,now)!==rule.when)) {
          return {reason:'目标地点天气未满足 '+wx[rule.when],next:nextRaid(rule,save,slot)};
        }
        allowed=candidates;
      } else {
        allowed=candidates.filter(route=>matchConditions(route,rule,save,now));
        if(mode==='wild'){
          if(key==='pinsirite') allowed=allowed.filter(route=>route.n!=='Safari des Amis');
          allowed=allowed.map(route=>wildScore(route,rule,save,now)).filter(route=>route.odds>0);
        }
        if (!allowed.length){
          const next=nextWeatherWindow(key,candidates,rule,mode,save,now);
          // 规则里没写时段，可那一家夜里（或白天）不出来的，也说清要等什么
          const when=rule.when||mode==='wild'&&next&&shutPhase(candidates,rule,save,now);
          const nextLabel=when?'下次'+(wx[when]||when):'下次检查';
          return {reason:when?'目标地点需要 '+(wx[when]||when):'当前出没池没有已验证的目标路段',...(next?{next,nextLabel}:{})};
        }
      }
      const target=[...allowed].sort((a,b)=>(b.efficiency||0)-(a.efficiency||0)||a.i-b.i)[0];
      const location=region[D.chapters[target.i].r]+' · '+D.placeName(target.n);
      if(mode==='spot'){
        // 同一地点有两条判定时，游戏只算排在前面的那条，哪怕它还在冷却，所以要把那只宝可梦换下
        const earlier=D.spots.slice(0,D.spots.indexOf(rule)).find(other=>other.at===rule.at&&
          matchConditions(target,other,save,now)&&!complete(save,other.gem)&&predict(save,other.gem)?.left!==0);
        const rival=earlier&&window.MEGA_GUIDE[earlier.gem].team;
        const plan=spotTeamPlan(save,rule,dom.forms,earlier?.team);
        if(!plan){
          const lead=(save.mons||[]).find(mon=>mon.uid===save.team?.[0]);
          return {reason:earlier?.team.includes(baseSpecies(lead?.id))?rival+'在队伍第 1 位，会抢走这里的判定，请先换下它':
            '仓库缺少当前可上场的定点宝可梦 · '+window.MEGA_GUIDE[key].team};
        }
        const {swaps:teamPlan,roadNeedsHeal}=plan;
        if(teamPlan.length&&!autoSpotTeam)return {reason:plan.missing?'当前队伍未配齐 · '+window.MEGA_GUIDE[key].team:'队里的'+rival+'会抢走这里的判定，请先换下它'};
        return {ready:true,mode,target,location,teamPlan,roadNeedsHeal,reason:teamPlan.length?'轮到时自动配队':'定点条件满足'};
      }
      return {ready:true,mode,priority:mode==='wild'?2:1,target,location,...closes&&{closes},reason:mode==='wild'?'当前较优路线 · 每个野怪节点约 '+(target.odds*100).toFixed(1)+'% 属于目标家族':'固定事件条件满足'};
    }
    if(geodes.includes(key)){
      const n=Number(save.under?.geodes?.[4]||0);
      return n>0?{ready:true,mode:'geode',reason:'持有 '+n+' 个至尊晶洞'}:{reason:'背包没有至尊晶洞'};
    }
    if(key==='audinite'||key==='kangaskhanite'){
      if(key==='audinite'&&unclaimedNurseryVersions(save).some(earned=>!variant||variant===earned)){
        return {reason:'已达到孵化目标，等待游戏结算发石'};
      }
      const matches=mon=>!variant||!!mon.shiny===(variant==='shiny');
      const nurse=(save.pension?.mons||[]).map(x=>x.mon).filter(x=>x?.id===531&&matches(x)&&!R.found(save,key,!!x.shiny));
      if(key==='audinite'&&!nurse.length) return {reason:'培育屋需要对应颜色的差不多娃娃'};
      const eggs=readyEggs(save,now).filter(egg=>key==='audinite'||Number(egg.id)===115&&matches(egg)&&!R.found(save,key,!!egg.shiny));
      if(!eggs.length) return {reason:key==='audinite'?'等待可孵化的蛋':'等待可孵化的袋兽蛋'};
      return {ready:true,mode:'nursery',reason:'可孵化 '+eggs.length+' 枚',egg:eggs[0].uid};
    }
    if(key==='alakazite') return dom.pusher
      ? {ready:true,mode:'pusher',reason:'推币机可用，使用游戏原生自动投币'}
      : {reason:'等待推币机入口和自动投币按钮可用'};
    if(weekly[key]) return dom.weekly===weekly[key]
      ? {mode:'weekly',reason:'本周精英 Mega 开放 · 游戏没有一键优化，暂不自动挑战'}
      : {reason:'等待对应的每周 Mega 挑战入口开放'};
    if(rankSpecies[key]){
      const rank=bestRank(save,key,variant)??0;
      return {reason:rank>=5?'已满足 5 阶，等待游戏结算发石':'对应宝可梦尚未达到 5 阶（目前 '+rank+' 阶）'};
    }
    if(key==='metagrossite') return dom.tower ? {ready:true,mode:'tower',reason:'对战塔挑战入口可用 · 165 层普通／200 层异色'} : {reason:'对战塔入口未就绪 · 165 层普通／200 层异色'};
    return {reason:'等待对应的获取条件'};
  }
  window.MegaModel={roll,decide,predict,acquisitionOverview,nextVariant,hatchProgress,fixedSource,queuePriority,readyEggs,matchConditions,weatherAt,daytime,raidOpen,raidCloses,raidCanExtend,nextRaid,wx};
})();




