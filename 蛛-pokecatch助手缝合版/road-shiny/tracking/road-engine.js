(() => {
  'use strict';
  if (globalThis.PCSP) return;
  const D = globalThis.PCSP_DATA, mons = new Map(D.pokemon.map(p => [p.id, p]));
  const region = ch => D.regions.find(r => r.key === D.chapters[ch].region);
  function hash(text) {
    let a=1779033703^(24348<<16|41597),b=3144134277^(15337<<16|49222);
    for(let i=0;i<text.length;i++){const c=text.charCodeAt(i);a=Math.imul(a^c,2654435761);b=Math.imul(b^c,1597334677);}
    a=Math.imul(a^a>>>16,2246822507)^Math.imul(b^b>>>13,3266489909);
    b=Math.imul(b^b>>>16,2246822507)^Math.imul(a^a>>>13,3266489909);
    return (4294967296*(2097151&b)+(a>>>0))/9007199254740992;
  }
  const fixed=(s,type,k,extra=0)=>hash(`${s.trainer.since}:${s.trainer.id}|${type}|${k}|${extra}`);
  function read() {
    let s;try{s=JSON.parse(localStorage.getItem('gachamon-save-v1'));}catch{}
    if(!s?.trainer||s.trainer.id==null||s.trainer.since==null)throw Error('请先在新网址加载游戏存档，再点「读取并计算」。');
    const start=Number.isFinite(s.wildN)?s.wildN:Math.max(0,Math.floor(+s.stats?.battles||0));
    if(!Number.isSafeInteger(start)||start<0)throw Error('野外计数异常，暂时无法可靠计算。');
    return {s,start,fallback:!Number.isFinite(s.wildN),now:Math.max(Date.now(),+localStorage.getItem('pokecatch.clock')||0)};
  }
  const allowed=(id,ch)=>(mons.get(id)?.base??id)<=region(ch).dex[1];
  function family(id,level,ch) {
    const ids=[id];
    for(let e;ids.length<3&&(e=(D.evos[id]||[]).find(e=>allowed(e.to,ch)&&e.level&&e.level<=level));)ids.push(id=e.to);
    return ids;
  }
  function stages(id,level,ch,mult=()=>1) {
    const ids=family(id,level,ch),weights=ids.map((id,i)=>D.stage[i]*mult(id)),total=weights.reduce((a,b)=>a+b,0);
    if(!(total>0))return ids.map((id,i)=>({id,p:1/ids.length}));
    return ids.map((id,i)=>({id,p:weights[i]/total}));
  }
  function buff(s,key,now,ch) {
    const b=s.buffs?.[key],side=s.link?(region(ch).key===s.link.to?'to':'from'):null;
    return b&&b.until>now&&!(b.side==='from'&&side==='to')?D.buffBerries[b.key]?.mult||1:1;
  }
  /* 浆果条目本身（需要 tier/only 字段，buff() 只返回倍率） */
  function buffEntry(s,key,now,ch) {
    const b=s.buffs?.[key],side=s.link?(region(ch).key===s.link.to?'to':'from'):null;
    if(!b||!(b.until>now)||(b.side==='from'&&side==='to'))return null;
    return D.buffBerries[b.key]||null;
  }
  /* 和游戏的 W(id) 同口径：稀有果只对 tier 匹配的物种生效，
   * only 型（樱子果）对不匹配的物种权重归零。
   * tiers 缺失时退回旧的 rare 布尔判定。 */
  function rarity(s,now,ch,tiers) {
    const entry=buffEntry(s,'rare',now,ch),dex=buff(s,'dex',now,ch),reg=region(ch).key;
    return id=>{
      let r=1;
      if(entry){
        const t=tiers&&tiers[id];
        /* 取不到实时档位时退回 rare 布尔，避免把整池清空 */
        if(entry.only)r=t?(t===entry.only?1:0):(mons.get(id)?.rare?0:1);
        else if(t)r=(t===entry.tier?entry.mult:1);
        else r=(mons.get(id)?.rare?entry.mult:1);
      }
      return r*(s.dex?.[id]?.regs?.[reg]?1:dex);
    };
  }
  function weighted(pool,ch,mult,strict) {
    const out=pool.map(e=>({...e,w:e.w*stages(e.id,e.max,ch).reduce((v,o)=>v+o.p*mult(o.id),0)}));
    const sum=out.reduce((a,b)=>a+(b.w||0),0);
    if(sum>0)return out;
    /* only 型浆果（樱子果）是「只留某一档」的硬过滤，全零就该整池作废，不能退回复活；
       其它情况仍按游戏做法退回原始池，避免空池。 */
    return strict?out:pool.map(e=>({...e}));
  }
  function pick(pool,roll) {
    if(!pool.length)return null;
    const total=pool.reduce((v,e)=>v+(e.w||0),0);
    if(!(total>0))return null;
    let r=roll()*total;
    for(const e of pool)if((r-=e.w)<=0)return {id:e.id,level:e.min+Math.floor(roll()*(e.max-e.min+1))};
    return {id:pool[0].id,level:pool[0].min};
  }
  function outcomes(s,route,raw,k,kind=null,weather=null,now=Date.now(),tiers=null) {
    const rb=s.buffs&&s.buffs.rare,rEntry=rb&&rb.until>now?D.buffBerries[rb.key]:null;
    const strict=!!(rEntry&&rEntry.only);
    const mult=rarity(s,now,route.ch,tiers),pool=weighted(raw,route.ch,mult,strict);let draw=0;
    /* 被抽中那一项在池里的占比，用作确定性预测的置信度 */
    const shareOf=function(id){
      const tot=pool.reduce((a,b)=>a+(b.w||0),0);
      if(!(tot>0))return null;
      const e=pool.find(x=>String(x.id)===String(id));
      return e?(e.w||0)/tot:null;
    };
    const roll=()=>fixed(s,'wildsp',k,draw++),myth=region(route.ch).mythical;
    if(kind){
      const initial=pick(raw,roll);if(!initial)return [];
      const spec=[...Object.entries(D.phenom.KINDS[kind].pool),...Object.entries(route.phenomW?.[weather]||{})];
      let r=roll()*spec.reduce((v,[,w])=>v+w,0),key=spec[0][0];
      for(const [id,w]of spec)if((r-=w)<=0){key=id;break;}
      if(key==='local'){const chosen=pick(pool,roll);if(!chosen)return [];const sh1=shareOf(chosen.id);return stages(chosen.id,chosen.level,route.ch,mult).map(o=>({id:o.id,p:o.p,share:sh1}));}
      if(key==='evolved'){
        const evo=raw.map(e=>(D.evos[e.id]||[]).find(x=>allowed(x.to,route.ch)&&!mons.get(x.to)?.legend)?.to).filter(Boolean);
        return [{id:evo.length?evo[Math.floor(roll()*evo.length)]:+spec[0][0],p:1}];
      }
      return [{id:+key,p:1}];
    }
    if(myth&&roll()<D.mythChance)return [{id:myth.id,p:1}];
    const chosen=pick(pool,roll);
    if(!chosen)return [];
    const sh=shareOf(chosen.id);
    return stages(chosen.id,chosen.level,route.ch,mult).map(o=>({id:o.id,p:o.p,share:sh}));
  }
  // The game's Paris calendar, including the rotating honey-tree schedule.
  const spotCache=new Map,fold=r=>{r=Math.imul(r^r>>>16,2146121005);r=Math.imul(r^r>>>15,2221713035);return((r^r>>>16)>>>0)/4294967296;};
  function spotOn(r,y) {
    const first=r.rare&&Math.floor(Date.parse(r.from)/864e5);
    if(!r.rare||y<first)return r.zones[(Math.imul(y,2654435761)>>>0)%r.zones.length];
    let c=spotCache.get(r);
    if(!c){const[lo,hi]=r.gap;c={days:[],lo,hi,common:r.zones.filter(z=>!r.rare.some(a=>a.includes(z))),round:[],seen:0,at:r.rare.map(()=>0),next:r.rare.map((a,i)=>first+2+i*3)};spotCache.set(r,c);}
    for(;c.days.length<=y-first;){
      const day=first+c.days.length,index=c.next.indexOf(day);
      if(index>=0){const zones=r.rare[index],n=c.at[index]++;c.days.push(zones[n%zones.length]);let next=day+c.lo+Math.floor(fold(index*7919+n*104729+1)*(c.hi-c.lo+1));if(c.next.includes(next))next+=next-day<c.hi?1:-1;c.next[index]=next;}
      else{if(!c.round.length){const n=Math.floor(c.seen/c.common.length),zones=[...c.common];for(let i=zones.length-1;i>0;i--){const j=Math.floor(fold(n*31337+i*7+2)*(i+1));[zones[i],zones[j]]=[zones[j],zones[i]];}if(zones[0]===c.days.at(-1))[zones[0],zones[1]]=[zones[1],zones[0]];c.round=zones;}c.seen++;c.days.push(c.round.shift());}
    }
    return c.days[y-first];
  }
  function parisDay(now){const parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now).map(x=>[x.type,x.value]));return Date.UTC(+parts.year,+parts.month-1,+parts.day)/864e5;}
  const matchSpot=(zone,habitat)=>zone===habitat||habitat?.startsWith(zone+'|');
  function currentVariant(route,day){return route.variants.find(v=>v.spot>=0&&matchSpot(spotOn(D.daily[v.spot],day),route.habitat))||route.variants[0];}
  function resolve(query,exact=false) {
    const q=String(query||'').trim(),num=Number(q.replace(/^#/,''));
    let mon=mons.get(num)||D.pokemon.find(p=>p.name===q)||D.pokemon.find(p=>p.name.toLowerCase()===q.toLowerCase()||p.slug?.toLowerCase()===q.toLowerCase());
    if(!mon){const found=D.pokemon.filter(p=>p.name.includes(q)||p.slug?.includes(q.toLowerCase()));if(q&&found.length===1)mon=found[0];else if(q&&found.length&&found.every(p=>p.base===found[0].base))mon=mons.get(found[0].base)||found[0];}
    if(!mon)throw Error('请选择完整的精灵名称，或输入图鉴／形态编号。');
    return {mon,ids:exact?[mon.id]:D.pokemon.filter(p=>p.base===mon.base).map(p=>p.id)};
  }
  function potential(route,pool,kind=false) {
    const ids=new Set;
    for(const e of pool)if(e.w>0)for(const id of family(e.id,e.max,route.ch))ids.add(id);
    if(!kind){const myth=region(route.ch).mythical;if(myth)ids.add(myth.id);}
    else{
      for(const id of Object.keys(D.phenom.KINDS[kind].pool))if(Number.isFinite(+id))ids.add(+id);
      for(const map of Object.values(route.phenomW||{}))for(const id of Object.keys(map))if(Number.isFinite(+id))ids.add(+id);
      for(const e of pool){const evo=(D.evos[e.id]||[]).find(x=>allowed(x.to,route.ch)&&!mons.get(x.to)?.legend);if(evo)ids.add(evo.to);}
    }
    return ids;
  }
  const allPaths=new Set;
  for(const r of D.routes)if(r.wild&&!D.chapters[r.ch].league)for(const v of r.variants)for(const group of v.pools){for(const id of potential(r,group.pool))allPaths.add(id);if(r.phenom)for(const id of potential(r,group.pool,r.phenom))allPaths.add(id);}
  function rate(s,ch,mode,now){
    if(mode==='double')return 1/512;if(mode==='one')return 1/1024;if(mode==='none')return 1/2048;
    const reg=region(ch),full=Array.from({length:reg.dex[1]-reg.dex[0]+1},(_,i)=>i+reg.dex[0]).every(id=>s.dex?.[id]);
    return Math.min(1,(full?2:1)*buff(s,'shiny',now,ch)/2048);
  }
  function shinyPositions(s,start,rate,count){const ks=[];for(let k=start;k<start+100000&&ks.length<count;k++)if(fixed(s,'wild',k)<rate)ks.push(k);return ks;}
  function prefix(route,phase,tide){
    let total=0;
    for(const step of D.chapters[route.ch].steps){
      if(step.route===D.routes.indexOf(route))break;
      if(step.tide&&step.tide!==tide||step.night&&phase!=='night'||step.day&&phase==='night')continue;
      total+=step.wild;
    }
    return total;
  }
  function fits(r,c){return !((r.night&&c[0]!=='night')||(r.day&&c[0]==='night'));}
  function targetOutcomes(s,r,raw,k,kind,weather,now,targets){
    return outcomes(s,r,raw,k,kind,weather,now).filter(o=>targets.has(o.id)).filter(o=>!r.veil||s.adv?.gifts?.[r.veil.after]||!((r.veil.types||[]).some(t=>mons.get(o.id)?.types.includes(t))||(r.veil.ids||[]).includes(o.id)));
  }
  function compare(a,b){return b.p-a.p||a.distance-b.distance||a.restart-b.restart||a.conditionCost-b.conditionCost||a.ch-b.ch||a.route-b.route;}
  function calculate(snapshot,options={}) {
    const {s,start,now,fallback}=snapshot,{mon,ids}=resolve(options.query,!!options.exact),targets=new Set(ids);
    const formStatus=ids.map(id=>({id,name:mons.get(id).name,available:allPaths.has(id)}));
    const base={target:mon.name,forms:formStatus,start,now,fallback,version:D.version,mode:options.bonus||'double',horizon:Math.min(30,Math.max(1,+options.horizon||12))};
    if(!['double','one','none','auto'].includes(base.mode))throw Error('无法识别所选加成，请重新选择后计算。');
    if(base.mode!=='auto'){
      base.previewRate=rate(s,0,base.mode,now);
      base.preview=shinyPositions(s,start,base.previewRate,3).map(k=>k-start+1);
    }
    if(!formStatus.some(f=>f.available))return {...base,status:'no-route',plans:[]};
    const cache=new Map,plans=[],day=parisDay(now),wanted=id=>targets.has(id),date=new Date(now),hour=date.getHours(),curPhase=hour<8||hour>=20?'night':hour<10?'morning':'day',curSeason=['spring','summer','autumn','winter'][Math.floor(Date.UTC(date.getFullYear(),date.getMonth(),date.getDate())/864e5/3)%4];
    let anyCandidate=false,anyUnlocked=false,questBlocked=false;
    for(const [index,r]of D.routes.entries()){
      if(!r.wild||D.chapters[r.ch].league)continue;
      if(options.region&&options.region!=='all'&&D.chapters[r.ch].region!==options.region)continue;
      const env=options.contexts&&options.contexts[index];
      if(options.contexts&&(!env||!env.open))continue;
      if(options.requireDexBonus){const rg=region(r.ch);if(!Array.from({length:rg.dex[1]-rg.dex[0]+1},(_,i)=>i+rg.dex[0]).every(id=>s.dex?.[id]))continue;}
      const unlocked=r.ch<=(s.adv?.unlocked??0),variant=currentVariant(r,day),ch=D.chapters[r.ch];
      let best=null;
      for(const group of variant.pools){
        const modes=[null,...r.phenom?[r.phenom]:[]];
        for(const kind of modes){
          if(![...potential(r,group.pool,kind)].some(wanted))continue;
          anyCandidate=true;if(unlocked)anyUnlocked=true;if(options.unlockedOnly!==false&&!unlocked)continue;
          const raw=group.pool.filter(e=>!e.requires||e.requires.every(key=>s.adv?.gifts?.[key]));
          if(!raw.length)continue;
          const chance=rate(s,r.ch,base.mode,now);let ks=cache.get(chance);
          if(!ks){ks=shinyPositions(s,start,chance,base.horizon);cache.set(chance,ks);}
          // Phase can change the route order even when its encounter pool is identical.
          for(const k of ks){
            if(options.exclude&&options.exclude.includes(`${index}:${k}:${kind||''}`))continue;
            const distance=k-start+1;
            for(const phase of ['morning','day','night']){
              if(env&&phase!==env.phase)continue;
              if(ch.day&&r.ch===(s.adv?.unlocked??0)&&phase!=='day')continue;
              const eligible=group.conditions.filter(c=>c[0]===phase&&fits(r,c)&&(!env||c[1]===env.season&&(c[2]||null)===(env.weather||null))).sort((a,b)=>(a[1]!==curSeason)-(b[1]!==curSeason)||!!a[2]-!!b[2]);
              const condition=eligible[0];if(!condition)continue;
              for(const tide of r.tide?[r.tide]:['low','high']){
                if(env&&tide!==env.tide)continue;
                const before=prefix(r,phase,tide);if(distance<=before)continue;
                const slot=Math.min(r.wild,distance-before),restart=before+slot;
                // Weather-specific phenomenon additions must be evaluated separately.
                const conditions=kind&&r.phenomW?eligible:[condition];
                for(const cond of conditions){
                  const out=outcomes(s,r,raw,k,kind,cond[2],now).filter(o=>wanted(o.id));
                  const visible=targetOutcomes(s,r,raw,k,kind,cond[2],now,targets);
                  const p=visible.reduce((v,o)=>v+o.p,0);
                  if(out.length&&!p)questBlocked=true;if(!p)continue;
                  const plan={route:index,ch:r.ch,map:r.label,chapter:ch.name,region:region(r.ch).name,kind,probability:p,p,distance,k,restart,entry:slot,burn:distance-restart,before,tide,phase,condition:cond,conditions:group.conditions.filter(c=>fits(r,c)&&prefix(r,c[0],tide)===before&&(!ch.day||r.ch!==(s.adv?.unlocked??0)||c[0]==='day')),conditionCost:(phase!==curPhase?4:0)+(cond[1]!==curSeason?2:0)+(cond[2]?1:0),unlocked,chance,forms:visible.map(o=>({id:o.id,name:mons.get(o.id)?.name||String(o.id),p:o.p})),spot:variant.spot};
                  plan.restartMin=before+1;plan.restartMax=restart;
                  plan.burnMin=distance-plan.restartMax;plan.burnMax=distance-plan.restartMin;
                  plan.poolIndex=variant.pools.indexOf(group);
                  if(!best||compare(plan,best)<0)best=plan;
                }
              }
            }
          }
        }
      }
      if(best)plans.push(best);
    }
    plans.sort(compare);
    const distinct=[],seen=new Set;
    for(const p of plans){const key=`${p.region}|${D.routes[p.route].name}`;if(!seen.has(key)){seen.add(key);distinct.push(p);}}
    const selected=distinct.slice(0,2);
    for(const p of selected){
      const r=D.routes[p.route],raw=currentVariant(r,day).pools[p.poolIndex].pool.filter(e=>!e.requires||e.requires.every(key=>s.adv?.gifts?.[key]));
      const ks=cache.get(p.chance)||[];p.shinyIndex=ks.indexOf(p.k)+1;
      p.skipped=ks.filter(k=>k<p.k).map(k=>({distance:k-start+1,p:targetOutcomes(s,r,raw,k,p.kind,p.condition[2],now,targets).reduce((v,o)=>v+o.p,0)}));
    }
    return {...base,status:selected.length?'ok':!anyUnlocked&&options.unlockedOnly!==false?'locked':questBlocked?'quest':'no-hit',plans:selected,mapsTested:distinct.length,anyCandidate,scanned:100000};
  }
  globalThis.PCSP={D,mons,read,hash,fixed,family,stages,weighted,outcomes,spotOn,parisDay,currentVariant,resolve,potential,allPaths,rate,shinyPositions,prefix,calculate};
})();
