/* All possible species at the nearest selected-rate wild shiny slot. */
(() => {
  if(globalThis.PCTNextSlot)return;
  let cached=null,stamp='';
  /* 屁嗝球的遇怪池引擎（复刻游戏 ce()/ee()）。拿不到池就返回 null，
   * 由调用方退回静态表，保证模块缺失时不会少出候选。
   * ctx 需要 pi（数字，时段权重表用）和 phase（中文，条件追加用）两套字段。 */
  const POOL_PHASE=[[0,'清晨'],[1,'白天'],[2,'夜晚']];
  const PHASE_INDEX={morning:0,day:1,night:2};
  function poolRows(r,env,safari){
    const C=globalThis.PCShiny;
    if(!C||!globalThis.PC_CATCH)return null;
    const habitat=String(r.habitat||''),bar=habitat.indexOf('|');
    if(bar<0)return null;
    let areas=habitat.slice(bar+1).split('+').filter(Boolean);
    if(!areas.length)return null;
    /* 朋友狩猎每天只开放一个属性区：只保留今天那一区 */
    if(areas.every(a=>a.indexOf('xy:friend-safari-')===0)&&safari){
      const today='xy:friend-safari-'+safari;
      if(areas.indexOf(today)>=0)areas=[today];
    }
    const idx=PHASE_INDEX[env.phase]==null?1:PHASE_INDEX[env.phase];
    let pool;
    try{
      pool=C.poolOfNode({type:'route',name:r.name,bg:r.bg,areas:areas},
        {pi:idx,phase:POOL_PHASE[idx][1],wx:env.weather||null,season:env.season});
    }catch(e){return null;}
    if(!pool||!pool.ok||!pool.list||!pool.list.length)return null;
    return pool.list;
  }
  /* 现象节点是章节生成时掷出来的：
   *   每章最多一个，从全部野生节点里随机挑，挑中后 20% 变成道具节点。
   * 所以「遇到该精灵」是条件概率，要再乘上「这一格确实是现象节点」。 */
  function phenomNodeChance(r){
    const DD=PCSP.D||{};
    const P=DD.phenom||{};
    if(!P.CHANCE||!DD.chapters[r.ch])return 0;
    const reg=DD.chapters[r.ch].region;
    if((P.REGIONS||[]).length&&P.REGIONS.indexOf(reg)<0)return 0;
    const n=(DD.chapters[r.ch].steps||[]).filter(function(s){return typeof s.route==='number';}).length;
    const c0=Number(P.CHANCE[0])||0,c1=Number(P.CHANCE[1])||0;
    const item=P.ITEM==null?0:Number(P.ITEM);
    return Math.max(0,((c0+c1)/2)/Math.max(1,n)*(1-item));
  }
  /* 属性中文名，用于「今日区」显示 */
  const TYPE_ZH={normal:'一般',fire:'火',water:'水',electric:'电',grass:'草',ice:'冰',fighting:'格斗',poison:'毒',ground:'地面',flying:'飞行',psychic:'超能',bug:'虫',rock:'岩石',ghost:'幽灵',dragon:'龙',dark:'恶',steel:'钢',fairy:'妖精'};
  /* 本章现象节点被道具化（type="item"）的概率：该节点不再是野生节点，
   * 若它排在目标格之前，后续闪位在路线上的位置会整体前移一格。 */
  function phenomItemRisk(r){
    const DD=PCSP.D||{};
    const P=DD.phenom||{};
    if(!P.CHANCE||!DD.chapters[r.ch])return 0;
    const reg=DD.chapters[r.ch].region;
    if((P.REGIONS||[]).length&&P.REGIONS.indexOf(reg)<0)return 0;
    const n=(DD.chapters[r.ch].steps||[]).filter(function(s){return typeof s.route==="number";}).length;
    const c0=Number(P.CHANCE[0])||0,c1=Number(P.CHANCE[1])||0;
    const item=P.ITEM==null?0:Number(P.ITEM);
    return Math.max(0,((c0+c1)/2)/Math.max(1,n)*item);
  }
  function calculate(data,opts={}){
    const E=PCSP,D=E.D,s=data.save,now=data.live.now,start=data.live.wildN,mode=opts.bonus||'double';
    /* 是否有闪光以存档闪光图鉴为准，并合并当前队伍/箱子里的实体闪光。
     * 这样图鉴已点亮但已经放生/交换掉的精灵也不会再出现在“还没有”里。 */
    const own=new Set([...(data.shinyDex||[]),...(data.ownedShiny||[])].map(Number).filter(Number.isSafeInteger)),eligible=[];
    /* 实时稀有度档，供浆果判定（墨莓/蕉香/樱桃按档生效） */
    const tiers={};
    for(const k of Object.keys((data.capture&&data.capture.species)||{})){const t=data.capture.species[k]&&data.capture.species[k].tier;if(t)tiers[k]=t;}
    for(const [i,r] of D.routes.entries()){
      const env=data.contexts[i],ch=D.chapters[r.ch];
      if(!r.wild||ch.league||!env?.open||r.ch>(s.adv?.unlocked??0)||opts.region&&opts.region!=='all'&&ch.region!==opts.region)continue;
      if(mode==='double'){
        const reg=D.regions.find(x=>x.key===ch.region);
        if(!Array.from({length:reg.dex[1]-reg.dex[0]+1},(_,i)=>i+reg.dex[0]).every(id=>s.dex?.[id]))continue;
      }
      eligible.push({i,r,env,ch,rate:E.rate(s,r.ch,mode,now)});
    }
    /* 池兜底路径原本不套浆果权重，这里补上同一套档位规则 */
    const rareB=s.buffs&&s.buffs.rare, dexB=s.buffs&&s.buffs.dex;
    const rareOk=!!(rareB&&rareB.until>now), dexOk=!!(dexB&&dexB.until>now);
    const rareEntry=rareOk?(D.buffBerries&&D.buffBerries[rareB.key])||null:null;
    const dexMult=dexOk?((D.buffBerries&&D.buffBerries[dexB.key]&&D.buffBerries[dexB.key].mult)||1):1;
    function scalePool(list,regKey){
      if(!rareEntry&&dexMult<=1)return list;
      const out=[];
      for(const it of list){
        const t=tiers[it.id];
        let f=1;
        if(rareEntry){
          if(rareEntry.only)f=(t===rareEntry.only?1:0);
          else if(t)f=(t===rareEntry.tier?rareEntry.mult:1);
        }
        if(dexMult>1&&!(s.dex&&s.dex[it.id]&&s.dex[it.id].regs&&s.dex[it.id].regs[regKey]))f*=dexMult;
        if(f>0)out.push({id:it.id,w:(it.w||it.p||1)*f});
      }
      const sum=out.reduce((a,b)=>a+b.w,0);
      if(!(sum>0))return list;
      return out.map(x=>({id:x.id,p:x.w/sum}));
    }
    const rates=[...new Set(eligible.map(x=>x.rate))],near=new Map(rates.map(rate=>[rate,E.shinyPositions(s,start,rate,1)[0]]));
    let k=Math.min(...[...near.values()].filter(Number.isSafeInteger));
    if(!Number.isFinite(k)&&mode!=='auto')k=E.shinyPositions(s,start,E.rate(s,0,mode,now),1)[0];
    if(!Number.isSafeInteger(k))return {status:'no-slot',rows:[],start,mode,note:'暂无已解锁的普通野外候选地图'};
    const distance=k-start+1,day=E.parisDay(now),byId=new Map;
    for(const {i,r,env,ch,rate} of eligible){
      if(near.get(rate)!==k)continue;
      if(r.night&&env.phase!=='night'||r.day&&env.phase==='night'||r.tide&&r.tide!==env.tide)continue;
      if(ch.day&&r.ch===(s.adv?.unlocked??0)&&env.phase!=='day')continue;
      const before=E.prefix(r,env.phase,env.tide);if(distance<=before)continue;
      const restart=before+Math.min(r.wild,distance-before),variant=E.currentVariant(r,day);
      /* 静态表来自游戏自己的 HABITATS（按时段/天气分池覆盖），优先用它。
         屁嗝球的池引擎按连续权重近似，缺时段分池且把钓竿/现象/摇草都算进
         普通遭遇，只在静态表没有对应条件时才兜底。 */
      const hasStatic=variant.pools.some(g=>g.conditions.some(c=>c[0]===env.phase&&c[1]===env.season&&(c[2]||null)===(env.weather||null)));
      const itemRisk=phenomItemRisk(r);
      let fromPool=hasStatic?null:poolRows(r,env,data.live&&data.live.safariType);
      if(fromPool)fromPool=scalePool(fromPool,ch.region);
      if(fromPool){
        /* 确定性口径：该闪位的物种由 wildsp 抽签唯一确定，不再输出整池分布。
           与静态表 outcomes 完全同序：先消费幻兽判定，再抽物种。*/
        const reg=D.regions.find(x=>x.key===ch.region);
        const myth=reg&&reg.mythical;
        let draw=0;
        const roll=()=>PCSP.fixed(s,"wildsp",k,draw++);
        if(myth&&roll()<D.mythChance){
          fromPool=[{id:myth.id,p:1}];
        }else{
          let total=0;for(const it of fromPool)total+=(it.w||it.p||1);
          let acc=roll()*total,one=null;
          for(const it of fromPool){acc-=(it.w||it.p||1);if(acc<=0){one=it;break;}}
          fromPool=one?[{id:one.id,p:1}]:[];
        }
      }
      if(fromPool){
        const safari=data.live&&data.live.safariType;
        const safariZone=!!safari&&String(r.habitat||'').indexOf('xy:friend-safari-')>0;
        const label=[env.phase,env.season,env.weather].filter(Boolean).map(c=>D.conditions[c]||c).join(' · ')+(safariZone?' · 今日区 '+(TYPE_ZH[safari]||safari):'');
        for(const item of fromPool){
          const m=E.mons.get(item.id);if(!m||!item.p)continue;
          if(r.veil&&!s.adv?.gifts?.[r.veil.after]&&((r.veil.types||[]).some(t=>m.types.includes(t))||(r.veil.ids||[]).includes(item.id)))continue;
          const row={id:item.id,name:m.name,types:[...m.types],rarity:data.capture?.species?.[item.id]?.tier||'unknown',owned:own.has(item.id),chance:item.p,k,distance,route:i,map:r.label,chapter:ch.name,ch:r.ch,region:D.regions.find(x=>x.key===ch.region).name,restart,burn:distance-restart,rate,kind:null,src:'pool',itemRisk,conditions:label};
          const old=byId.get(item.id);if(!old||row.chance>old.chance||row.chance===old.chance&&row.restart<old.restart)byId.set(item.id,row);
        }
        continue;
      }
      const pn=phenomNodeChance(r);
      for(const group of variant.pools){
        const condition=group.conditions.find(c=>c[0]===env.phase&&c[1]===env.season&&(c[2]||null)===(env.weather||null));if(!condition)continue;
        const raw=group.pool.filter(e=>!e.requires||e.requires.every(key=>s.adv?.gifts?.[key]));if(!raw.length)continue;
        for(const kind of [null,...r.phenom?[r.phenom]:[]]){
          for(const out of E.outcomes(s,r,raw,k,kind,env.weather,now,tiers)){
            const m=E.mons.get(out.id);if(!m||!out.p)continue;
            if(r.veil&&!s.adv?.gifts?.[r.veil.after]&&((r.veil.types||[]).some(t=>m.types.includes(t))||(r.veil.ids||[]).includes(out.id)))continue;
            const pnNow=kind?pn:1;
            const row={id:out.id,name:m.name,types:[...m.types],rarity:data.capture?.species?.[out.id]?.tier||'unknown',owned:own.has(out.id),chance:out.p*pnNow,share:out.share==null?null:out.share,phenomNode:kind?pn:0,k,distance,route:i,map:r.label,chapter:ch.name,ch:r.ch,region:D.regions.find(x=>x.key===ch.region).name,restart,burn:distance-restart,rate,kind,itemRisk,conditions:[env.phase,env.season,env.weather].filter(Boolean).map(c=>D.conditions[c]||c).join(' · ')};
            const old=byId.get(out.id);if(!old||row.chance>old.chance||row.chance===old.chance&&row.restart<old.restart)byId.set(out.id,row);
          }
        }
      }
    }
    const rows=[...byId.values()].sort((a,b)=>Number(a.owned)-Number(b.owned)||b.chance-a.chance||a.id-b.id);
    return {status:'ok',k,start,distance,mode,rows,total:rows.length,missing:rows.filter(r=>!r.owned).length,note:rows.length?'按当前时段、季节、天气与已解锁章节计算；地图节点须在重开后实际核对。':mode==='double'?'已解锁地图暂不满足双加成图鉴或章节对齐条件。':'该闪位暂无可从章节开头对齐的候选地图。'};
  }
  function read(data,opts){
    /* opts.rev is the caller's fingerprint of the per-route environment table.
     * Pass it instead of the whole contexts array so this check stays cheap. */
    const key=JSON.stringify([data?.live.wildN,data?.live.proof,data?.shinyDex,data?.ownedShiny,opts,Math.floor((data?.live.now||0)/60000)]);
    if(!data)return null;
    if(key!==stamp){cached=calculate(data,opts);stamp=key;}return cached;
  }
  globalThis.PCTNextSlot={calculate,read};
})();
