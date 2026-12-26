// PokeCatch Tools (PokeCatch 工具箱), original author SeaL773: https://github.com/SeaL773/pokecatch-tools
// You may use, copy, modify, share and sell this script under the MIT License below. Every copy and every modified
// version must keep the copyright notice and the license text; please also name the original author with a link to
// the repository above. If it helps you, a star on GitHub is appreciated.
// 原作者 SeaL773，原版见上方链接。本脚本按下面的 MIT 许可证开源，可以使用、复制、修改、转发和出售；任何副本和改版都
// 必须保留版权声明和许可证全文，也请注明原作者并附上原版链接。觉得好用的话，请到 GitHub 给原作者点个 Star。
//
// MIT License
//
// Copyright (c) 2026 SeaL773
//
// Permission is hereby granted, free of charge, to any person obtaining a copy
// of this software and associated documentation files (the "Software"), to deal
// in the Software without restriction, including without limitation the rights
// to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
// copies of the Software, and to permit persons to whom the Software is
// furnished to do so, subject to the following conditions:
//
// The above copyright notice and this permission notice shall be included in all
// copies or substantial portions of the Software.
//
// THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
// IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
// FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
// AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
// LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
// OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
// SOFTWARE.

(() => {
  'use strict';
  if(location.origin!=='https://pokecatch-online.app')return;
  let NS;
  Object.defineProperty(window, "__SPIDER_ROAD_NS__", { get: () => NS || null });
  window.__SPIDER_ROAD_GAME__ = () => NS?.Game || window.Game || null;
  const nativeFreeze=Object.freeze;
  const NativeProxy=window.Proxy;
  const isBundle=url=>url.origin===location.origin&&/^\/bundle\/app\.[a-f0-9]+\.js$/.test(url.pathname);
  if(typeof NativeProxy==='function'){
    const watch=new NativeProxy(NativeProxy,{
      construct(target,args,newTarget){
        const result=Reflect.construct(target,args,newTarget);
        const [backing,handler]=args;
        const src=document.currentScript?.src;
        if(!NS&&src&&isBundle(new URL(src,location.href))&&backing&&Object.getPrototypeOf(backing)===null&&
          ['get','set','has','deleteProperty'].every(name=>typeof handler?.[name]==='function')){
          NS=result;
          try{
            const origFx=backing.PensionBerryFX;
            if(typeof origFx==='function'){
              backing.PensionBerryFX=function(scene,walkers){
                if(typeof window.__SPIDER_FAST_PENSION_FX__==='function'&&localStorage.getItem('spiderPenSkipFeedAnimEnabled')==='1'){
                  return window.__SPIDER_FAST_PENSION_FX__(scene,walkers);
                }
                return origFx.call(this,scene,walkers);
              };
            }
          }catch{}
          if(window.Proxy===watch)window.Proxy=NativeProxy;
        }
        return result;
      }
    });
    window.Proxy=watch;
  }
  let pcMegaFamily=null;
  function getMegaFamilySet(api){
    if(pcMegaFamily)return pcMegaFamily;
    const set=new Set();
    const byMega=api?.Mega?.byMega||{};
    const baseOf=api?.FORMS?.baseOf;
    const evos=api?.EVOLUTIONS||{};
    const adj=new Map();
    const link=(a,b)=>{
      a=Number(a);b=Number(b);
      if(!a||!b)return;
      if(!adj.has(a))adj.set(a,new Set());
      if(!adj.has(b))adj.set(b,new Set());
      adj.get(a).add(b);adj.get(b).add(a);
    };
    for(const [from,list] of Object.entries(evos)){
      for(const entry of Array.isArray(list)?list:[])link(from,entry?.to);
    }
    const queue=[];
    for(const megaKey of Object.keys(byMega)){
      const mid=Number(megaKey);
      if(!mid)continue;
      set.add(mid);
      const base=Number(baseOf?.(mid)||0);
      if(base){set.add(base);queue.push(base);}
    }
    while(queue.length){
      const cur=queue.shift();
      for(const nxt of adj.get(cur)||[]){
        if(!set.has(nxt)){set.add(nxt);queue.push(nxt);}
      }
    }
    pcMegaFamily=set;
    return set;
  }
  function getFamilyKey(api,rawId){
    const raw=Number(rawId);
    if(!raw)return 0;
    const base=Number(api?.FORMS?.baseOf?.(raw)||0)||(raw>=70000?Math.floor((raw-70000)/10):raw>=10000?Math.floor(raw/100):raw);
    try{
      const fam=api?.Game?.famIds?.(base);
      if(Array.isArray(fam)&&fam.length){
        let min=base;
        for(const id of fam){const n=Number(id);if(n>0&&n<min)min=n;}
        return min;
      }
    }catch{}
    return base;
  }
  function getShinyDupFamilySet(api){
    const counts=new Map();
    const seenUids=new Set();
    const save=api?.Game?.S;
    const add=mon=>{
      if(!mon||!mon.shiny)return;
      if(mon.uid){if(seenUids.has(mon.uid))return;seenUids.add(mon.uid);}
      const fk=getFamilyKey(api,mon.id);
      if(fk)counts.set(fk,(counts.get(fk)||0)+1);
    };
    for(const m of save?.mons||[])add(m);
    for(const p of save?.pension?.mons||[])add(p?.mon);
    for(const s of save?.under?.slots||[])for(const m of s?.mons||[])if(m&&!m.lent)add(m);
    const dups=new Set();
    for(const [fk,n] of counts.entries())if(n>=2)dups.add(fk);
    return dups;
  }
  function hasNature(mon){
    const t=mon&&mon.taste;
    if(!t||!t.h)return false;
    if(t.up&&typeof t.up==='object')return Object.values(t.up).some(v=>Number(v)>0);
    return true;
  }
  function effectiveGemStock(gems,type,tier,fuseCount,fuseTop){
    const raw=g=>Math.max(0,Math.floor(Number(gems?.[type+':'+g])||0));
    const target=Math.max(0,Math.min(4,Math.floor(Number(tier)||0)));
    if(target===0||target>fuseTop)return raw(target);
    let acc=raw(0);
    for(let g=1;g<=target;g++)acc=raw(g)+Math.floor(acc/fuseCount);
    return acc;
  }
  function canRankUp(api,mon,rank){
    if((Number(mon?.level)||0)<100||rank<1||rank>4)return false;
    const keys=api?.Underground?.gemKeys?.(Number(mon.id));
    if(!Array.isArray(keys)||!keys.length)return false;
    const tier=Number(String(keys[0]).split(':')[1]);
    if(!Number.isInteger(tier)||tier<0)return false;
    const types=[...new Set(keys.map(k=>String(k).split(':')[0]).filter(Boolean))];
    if(!types.length)return false;
    const gems=api?.Game?.S?.under?.gems||{};
    const fuseCount=Math.max(1,Number(api?.CONFIG?.UNDERGROUND?.GEM_FUSE)||3);
    const fuseTop=Number.isFinite(Number(api?.CONFIG?.UNDERGROUND?.GEM_FUSE_TOP))?Number(api.CONFIG.UNDERGROUND.GEM_FUSE_TOP):2;
    let total=0;
    for(const type of types)total+=effectiveGemStock(gems,type,tier,fuseCount,fuseTop);
    return total>=rank+1;
  }
  // 没有进化前后形态的单段宝可梦。同一本体的其他样子（形态、性别）不算进化，形态也按本体的家族判断
  const singleStageCache=new Map();
  function isSingleStage(api,rawId){
    const id=Number(rawId);
    if(!singleStageCache.has(id)){
      const baseOf=value=>Number(api.FORMS?.baseOf?.(value))||Number(value);
      const family=new Set([id,baseOf(id)].flatMap(value=>api.Game?.famIds?.(value)||[]).map(baseOf));
      if(!family.size)return false;
      singleStageCache.set(id,family.size===1);
    }
    return singleStageCache.get(id);
  }
  // 用名称搜索时不隐藏，免得搜不到想找的宝可梦，也不影响自动配队按编号找精灵
  function hidesSingleStage(){
    try{return localStorage.getItem('spiderPcNoSingleEnabled')==='1'&&!document.querySelector('#pc-search')?.value.trim();}catch{return false;}
  }
  const PC_FILTER_MODES=new Set(['rank5-no-block','shiny-mega','ranked-under-100','has-nature','rankable','ranked-no-nature','ignore-max-lv','unfav-only']);
  let lastPcCountsSig='', lastPcCounts=null;
  const detailMonUids = new WeakMap();
  const openOwnedMonCard = () => document.querySelector('#modal-root.open .mon-modal .mon-card');
  function openOwnedMonUid(card,owned){
    if(!card)return '';
    const linked=detailMonUids.get(card);
    if(linked&&owned.some(mon=>mon.uid===linked))return linked;
    const textKey=text=>String(text||'').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
    const title=textKey(card.querySelector('.dc-head h2')?.textContent);
    const dexNo=Number(card.querySelector('.dc-head .dc-sum span b')?.textContent?.match(/\d+/)?.[0])||0;
    const label=textKey((card.querySelector('.dc-id .genus')?.textContent||'').split('·').slice(1).join('·'));
    const level=Number(card.querySelector('.dc-facts .lvl')?.textContent?.match(/\d+/)?.[0])||0;
    const sprite=card.querySelector('.dc-hero .art')?.getAttribute('src')||'';
    const formId=Number(/\/pokemon\/(?:[\w-]+\/)*(\d+)\.[a-z]+(?:[?#]|$)/i.exec(sprite)?.[1])||0;
    const shiny=!!card.querySelector('.dc-head .shiny-mk, .dc-head .shiny-ico')||/\/shiny\//i.test(sprite);
    const baseOf=id=>Number(NS.FORMS?.baseOf?.(id))||Number(id);
    const eligible=owned.filter(mon=>!!mon.shiny===shiny&&(!level||Number(mon.level)===level));
    let candidates=formId?eligible.filter(mon=>Number(mon.id)===formId):[];
    if(label){
      const family=eligibility=>{
        const id=Number(eligibility.id), base=baseOf(id);
        const baseName=NS.Game.DEX?.[base]?.name;
        return (formId&&base===baseOf(formId))||(dexNo&&(id===dexNo||base===dexNo))||
          (title&&[baseName,NS._t?.(baseName||'')].some(name=>textKey(name)===title));
      };
      const named=eligible.filter(mon=>textKey(NS.FORMS?.label?.(mon.id))===label&&family(mon));
      if(named.length){
        if(formId&&baseOf(formId)!==formId)candidates=named.filter(mon=>Number(mon.id)===formId);
        else candidates=named;
      }else if(!formId||baseOf(formId)===formId)return '';
    }else if(!formId&&title){
      candidates=eligible.filter(mon=>{
        const id=Number(mon.id), name=NS.Game.DEX?.[id]?.name;
        return !!name&&[name,NS._t?.(name)].some(value=>textKey(value)===title);
      });
      // 原生详情标题可能把形态写成基础种名，缺少形态证据时不能拿它猜。
      if(dexNo&&owned.some(mon=>Number(mon.id)!==dexNo&&baseOf(mon.id)===dexNo))return '';
    }
    return candidates.length===1?candidates[0].uid:'';
  }
  // 「显示当前口味数据」：在电脑格子的等级上方写出口味对能力的加减，算法与游戏一致
  function tasteTag(mon){
    const model=pokeblockModel,taste=mon?.taste;
    if(!model?.META[taste?.h])return '';
    const line=(kind,stat,sign,share)=>'<span class="spider-taste-'+kind+'">'+model.META[stat].short+sign+Math.round(share*1000)/10+'<i>%</i></span>';
    const ups=model.ORDER.filter(stat=>Number(taste.up?.[stat])>0).sort((a,b)=>taste.up[b]-taste.up[a]);
    return '<span class="spider-taste"><span class="spider-taste-ups">'+ups.map(stat=>line('up',stat,'+',model.eff(taste.up[stat]))).join('')+
      '</span>'+line('down',taste.h,'-',model.CFG.DIS0)+'</span>';
  }
  const withTasteTag=render=>row=>{
    const html=render(row),tag=row?.m?tasteTag(row.m):'';
    return tag?html.replace(/<span class="lvl[^>]*>/,open=>open+tag):html;
  };
  function installPcGridFilter(api){
    if(api?.UI&&typeof api.UI.monDetail==='function'){
      const origDetail=api.UI.monDetail;
      api.UI.monDetail=function(uid){
        const before=openOwnedMonCard();
        const result=origDetail.apply(this,arguments);
        const card=openOwnedMonCard();
        const resolvedUid=typeof uid==='string'?uid:uid?.uid;
        if(typeof resolvedUid==='string'&&card&&card!==before)detailMonUids.set(card,resolvedUid);
        return result;
      };
    }
    if(!api||typeof api.VGrid!=='function')return;
    const original=api.VGrid;
    const grids=[];
    api.VGrid=function(element){
      const grid=original.apply(this,arguments);
      const id=element&&element.id;
      if(id!=='pc-grid'&&id!=='pen-grid')return grid;
      const isPen=id==='pen-grid';
      const set=grid.set,pin=grid.pin,rect=grid.rect,nearest=grid.nearest,offset=grid.offset,cells=grid.cells;
      let lastArgs=null,indices=[],filterActive=false;
      const toOriginal=index=>!filterActive||index==null||index<0?index:(indices[index]??-1);
      const toVisible=index=>{
        if(!filterActive||index==null||index<0)return index;
        const exact=indices.indexOf(index);
        if(exact>=0)return exact;
        if(!indices.length)return -1;
        let closest=0;
        indices.forEach((value,i)=>{if(Math.abs(value-index)<Math.abs(indices[closest]-index))closest=i;});
        return closest;
      };
      grid.set=function(rows){
        let mode='';
        try{mode=localStorage.getItem(isPen?'spiderPenFilter':'spiderPcFilter')||'';}catch{}
        lastArgs=Array.prototype.slice.call(arguments);
        let showTaste=!isPen&&typeof lastArgs[1]==='function';
        if(showTaste)try{showTaste=localStorage.getItem('spiderPcTasteEnabled')!=='0';}catch{}
        const drawArgs=lastArgs.slice();
        if(showTaste)drawArgs[1]=withTasteTag(drawArgs[1]);
        indices=[];
        const modeActive=PC_FILTER_MODES.has(mode)||(isPen&&mode==='shiny-dup-family');
        const noSingle=!isPen&&hidesSingleStage();
        const isHidden=mon=>noSingle&&isSingleStage(api,mon.id);
        filterActive=Array.isArray(rows)&&(modeActive||noSingle);
        if(Array.isArray(rows)){
          const game=api.Game;
          const megaSet=getMegaFamilySet(api);
          const maxLv=Number(api?.CONFIG?.LEVEL_MAX)||100;
          const counts={'rank5-no-block':0,'shiny-mega':0,'ranked-under-100':0,'has-nature':0,'rankable':0,'ranked-no-nature':0,'ignore-max-lv':0,'unfav-only':0};
          for(const row of rows){
            const mon=row&&row.m;
            if(!mon||isHidden(mon))continue;
            const rank=Number(game?.rankOf?.(mon)??mon.rank)||0;
            const level=Number(mon.level)||0;
            const nat=hasNature(mon);
            if(rank>=5&&!nat)counts['rank5-no-block']++;
            if(mon.shiny&&megaSet.has(Number(mon.id)))counts['shiny-mega']++;
            if(rank>0&&level<maxLv)counts['ranked-under-100']++;
            if(nat)counts['has-nature']++;
            if(canRankUp(api,mon,rank))counts['rankable']++;
            if(rank>0&&!nat)counts['ranked-no-nature']++;
            if(level<maxLv)counts['ignore-max-lv']++;
            if(!mon.fav)counts['unfav-only']++;
          }
          const sig=JSON.stringify(counts);
          lastPcCounts=counts;
          if(sig!==lastPcCountsSig){
            lastPcCountsSig=sig;
            document.dispatchEvent(new CustomEvent('spider-pc-filter-counts',{detail:counts}));
          }
        }
        if(!filterActive)return set.apply(grid,drawArgs);
        const game=api.Game;
        const megaSet=mode==='shiny-mega'?getMegaFamilySet(api):null;
        const dupFamilies=isPen&&mode==='shiny-dup-family'?getShinyDupFamilySet(api):null;
        let monIndex=0,separator=null;
        const filtered=[];
        rows.forEach(row=>{
          const mon=row&&row.m;
          // 只隐藏单段时保留地区分隔行，空的地区不留
          if(!mon){if(!modeActive&&row?.sep)separator=row;return;}
          const idx=monIndex++;
          let match=!modeActive;
          if(isHidden(mon))return;
          if(isPen&&mode==='shiny-dup-family'){
            match=!!mon.shiny&&!mon.fav&&dupFamilies.has(getFamilyKey(api,mon.id));
          }else{
            const rank=Number(game?.rankOf?.(mon)??mon.rank)||0;
            const level=Number(mon.level)||0;
            const maxLv=Number(api?.CONFIG?.LEVEL_MAX)||100;
            if(mode==='rank5-no-block')match=rank>=5&&!hasNature(mon);
            else if(mode==='shiny-mega')match=!!mon.shiny&&megaSet.has(Number(mon.id));
            else if(mode==='ranked-under-100')match=rank>0&&level<maxLv;
            else if(mode==='has-nature')match=hasNature(mon);
            else if(mode==='rankable')match=canRankUp(api,mon,rank);
            else if(mode==='ranked-no-nature')match=rank>0&&!hasNature(mon);
            else if(mode==='ignore-max-lv')match=level<maxLv;
            else if(mode==='unfav-only')match=!mon.fav;
          }
          if(match){
            if(separator){filtered.push(separator);separator=null;}
            indices.push(idx);filtered.push(row);
          }
        });
        drawArgs[0]=filtered;
        return set.apply(grid,drawArgs);
      };
      if(typeof pin==='function')grid.pin=function(index){return pin.call(grid,toVisible(index));};
      if(typeof rect==='function')grid.rect=function(index){return rect.call(grid,toVisible(index));};
      if(typeof nearest==='function')grid.nearest=function(){return toOriginal(nearest.apply(grid,arguments));};
      if(typeof offset==='function')grid.offset=function(from,to){return offset.call(grid,toVisible(from),toVisible(to));};
      if(typeof cells==='function')grid.cells=function(callback){return cells.call(grid,function(cell,index){callback(cell,toOriginal(index));});};
      let onadd=grid.onadd;
      Object.defineProperty(grid,'onadd',{configurable:true,enumerable:true,get:()=>onadd,set:cb=>{onadd=typeof cb==='function'?(cell,index)=>cb(cell,toOriginal(index)):cb;}});
      grids.push(()=>{if(lastArgs)grid.set.apply(grid,lastArgs);});
      return grid;
    };
    try{
      Object.defineProperties(api.VGrid,Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(original)).filter(([k])=>!['name','length','prototype','caller','arguments'].includes(k))));
    }catch{}
    let timer=0;
    document.addEventListener('spider-pc-filter-counts-request',()=>{
      if(lastPcCounts)document.dispatchEvent(new CustomEvent('spider-pc-filter-counts',{detail:lastPcCounts}));
    });
    document.addEventListener('spider-pc-filter-change',()=>{
      clearTimeout(timer);
      const refresh=()=>{
        if(document.body&&document.body.classList.contains('mon-sorting')){timer=setTimeout(refresh,150);return;}
        grids.forEach(fn=>{try{fn();}catch{}});
      };
      timer=setTimeout(refresh,0);
    });
  }
  const freezeHook=new Proxy(nativeFreeze,{
    apply(target,receiver,args){
      const candidate=args[0];
      if(candidate&&typeof candidate==='object'&&'STORY' in candidate&&'Adventure' in candidate&&'Game' in candidate&&'Underground' in candidate){
        try{installPcGridFilter(candidate);}catch{}
      }
      const value=Reflect.apply(target,receiver,args);
      if(value&&typeof value==='object'&&'STORY' in value&&'Adventure' in value&&'Game' in value&&'Underground' in value){
        NS=value;
        if(Object.freeze===freezeHook)Object.freeze=nativeFreeze;
      }
      return value;
    }
  });
  Object.freeze=freezeHook;
  const ADV=()=>NS?.Game?.S?.adv;
  const trainerKey=()=>{const trainer=NS?.Game?.S?.trainer;return trainer?trainer.since+':'+trainer.id:'';};
  const shinyBase=region=>Math.max(0,Math.min(1,Number(NS.Game.shinyRate(region))||0));
  const pbSym=Symbol.for('pc.pb.m');
  const pokeblockModel=window[pbSym];
  try{delete window[pbSym];}catch{}
  const store={
    get(key,fallback){
      try{
        const cur=localStorage.getItem('pc_c_'+key);
        if(cur!==null)return JSON.parse(cur);
        const legacy=localStorage.getItem('spider-mine-'+key);
        if(legacy!==null){
          localStorage.setItem('pc_c_'+key,legacy);
          localStorage.removeItem('spider-mine-'+key);
          return JSON.parse(legacy);
        }
        return fallback;
      }catch{return fallback;}
    },
    set(key,value){
      try{
        localStorage.setItem('pc_c_'+key,JSON.stringify(value));
        localStorage.removeItem('spider-mine-'+key);
      }catch{}
    }
  };
  // ---------- Underground (game v0.6.1) ----------
  // An expedition is settled when it leaves: Underground.send asks the server for a seed (Cloud.underSeed: the number
  // and a secret; you must be signed in), plays simulate(team, tunnel, start, seed), keeps the result and moves the
  // number S.under.n on. Its fights run on awayDice('under|<seed>|…') and each floor's loot on fixedRoll('under',
  // '<seed>:<floor>'), so nothing of an expedition is known before it leaves. Here simulate runs on sample seeds of the
  // panel's own (ugSeeds), as sample runs of how deep a team gets (an estimate), and what a run brings is the game's
  // average loot by floor (ugExpect). simulate plays in the game's sandbox, where nothing is saved, and runs here only
  // when asked. A bay's next tunnel is drawn by chance (Math.random) when its expedition leaves, so one tunnel per bay
  // is known ahead.
  const UGC = () => NS.CONFIG?.UNDERGROUND;
  const UG_GEODES = ['common', 'uncommon', 'rare', 'legendary', 'mega'];
  const ugOpen = () => { try { return (ADV()?.badges || []).includes(UGC().OPEN_BADGE); } catch { return false; } };
  const ugBand = (floor) => { let band = 0; UGC().LOOT.BANDS.forEach((from, i) => { if (floor >= from) band = i; }); return band; };
  // The Supreme Geode (the Mega Geode before v0.6.2) drops only while Mega Evolution is open in the game (Mega.open, a pure getter)
  const ugMegaOpen = () => { try { return !!NS.Mega?.open?.(); } catch { return false; } };
  // What a start floor multiplies the loot by: its bonus times the game's LOOT_MULT
  const ugBonus = (start) => (+UGC().START_BONUS?.[start] || 1) * (+UGC().LOOT_MULT || 1);
  // S.under as the game reads it today: on a new day (midnight in Paris) the count and who went start over, which the
  // game writes only on its next look
  function ugState() {
    const C = UGC(), G = NS.Game, U = G?.S?.under;
    if (!C || !U || typeof U !== 'object' || Array.isArray(U)) return null;
    let day;
    try { day = NS.Underground.dayKey(G.time()); } catch { return null; }
    const fresh = U.day !== day, extra = Math.min(Math.max(0, Math.floor(+U.extra || 0)), C.SLOT_BUY.length);
    const slots = Array.isArray(U.slots) ? U.slots.filter((s) => s && typeof s === 'object') : [];
    const perDay = C.PER_BOUGHT.reduce((sum, x, i) => sum + (i < extra ? x : 0), C.PER_DAY), sent = fresh ? 0 : Math.max(0, +U.sent || 0);
    return {
      C, U, day, slots, perDay, sent, left: Math.max(0, perDay - sent), used: fresh ? {} : U.used || {},
      best: +U.best || 0, miles: U.miles || {},
      bayCount: Math.max(C.SLOTS + extra, slots.length, ...slots.map((s) => (Number.isInteger(s.bay) ? s.bay : -1) + 1)),
    };
  }
  // 今天的次数用完后，提前按下一个游戏日刚开始时的样子排班：次数和出战名单重新计算，到时已经回来的队伍视为领取完毕。
  // save 是当时的存档样子（回来的精灵已回到仓库），计算线程和选人都用它；at 是新一天开始的时刻
  function ugNextDay(st) {
    if (!st || st.left > 0) return null;
    let at, day;
    try { at = NS.Underground.dayEnds(ugNow()) + 1000; day = NS.Underground.dayKey(at); } catch { return null; }
    if (!Number.isFinite(at) || day === st.day) return null;
    const slots = st.slots.filter((s) => +s.end > at), S = NS.Game.S;
    const home = st.slots.filter((s) => !slots.includes(s)).flatMap((s) => s.mons || []).filter((m) => m?.uid && !m.lent);
    const mons = [...(S.mons || []), ...home.filter((m) => !(S.mons || []).some((x) => x.uid === m.uid))];
    return { ...st, day, at, slots, sent: 0, left: st.perDay, used: {}, save: { ...S, mons, under: { ...st.U, day, sent: 0, used: {}, slots } } };
  }
  const ugStarts = (st) => [1, ...(st.C.START_FLOORS || []).filter((f) => st.best >= f)];
  const UG_DEFAULT_SCAN_DEPTH = 400;
  function ugScanDepthOf(value) {
    const gameFloors = Math.max(1, Math.floor(Number(UGC()?.FLOORS) || 1000));
    const depth = Math.floor(Number(value));
    return Number.isFinite(depth) && depth > 0 ? Math.min(depth, gameFloors) : Math.min(UG_DEFAULT_SCAN_DEPTH, gameFloors);
  }
  const ugDepthCapOf = (scope) => scope?.capDepth ? ugScanDepthOf(scope.scanDepth) : 0;
  const UG_FIXED_START = 150;
  const ugTheme = (key) => UGC().THEMES.find((x) => x.key === key) || null;
  // Each bay with its expedition and the tunnel its next one gets when that is known: the game draws again a free bay's
  // tunnel that a busy bay, or a free one before it, already shows
  function ugBays(st) {
    const next = st.U.next || {}, at = (b) => st.slots.find((s) => s.bay === b) || null, shown = (b) => at(b)?.theme || next[b] || null;
    const all = Array.from({ length: st.bayCount }, (_, b) => b);
    return all.map((b) => {
      const slot = at(b), key = ugTheme(next[b]) ? next[b] : null;
      const redraw = !slot && key != null && all.some((m) => m !== b && shown(m) === key && (at(m) || m < b));
      let prog = null;
      if (slot?.res) { try { prog = NS.Underground.progress(slot); } catch {} }
      return { bay: b, slot, prog, next: redraw ? null : key };
    });
  }
  // What the game's loot draws from now, as Underground's own pool: items of opened regions, fossils (a region's after
  // its League only once its family is in your Pokédex), plates while Arceus is out and not had yet, the Supreme Geode
  // while Mega Evolution is open
  function ugLootPool() {
    const G = NS.Game, L = UGC().LOOT, S = G.S, U = S.under || {};
    const regionOk = (reg) => { try { return !!NS.STORY.regionUnlocked(reg, S.adv); } catch { return false; } };
    const itemOk = (id) => {
      if (id.endsWith('-stone') && !/^(fire|water|thunder|leaf|moon)-/.test(id)) return regionOk(id === 'sun-stone' ? 'johto' : 'sinnoh');
      const evos = Object.values(NS.EVOLUTIONS || {}).flatMap((list) => list.filter((e) => e.item === id));
      return !evos.length || evos.some((e) => regionOk(G.regionOfDex(e.to)));
    };
    const fam = (id) => G.famIds(id).some((m) => S.dex?.[m]);
    const fossils = Object.entries(L.FOSSILS).filter(([reg]) => regionOk(reg))
      .flatMap(([reg, list]) => list.filter(([id]) => !L.FOSSIL_AFTER?.includes(reg) || fam(id)).map(([id, lv]) => ({ id, lv, reg })));
    let arceus = false;
    try { arceus = !!NS.Underground.arceusOut(); } catch {}
    const mega = ugMegaOpen();
    const items = L.ITEMS.map((x) => ({ ...x, of: x.kind === 'item' ? (x.of || [x.id]).filter(itemOk) : x.kind === 'fossil' ? fossils : null }))
      .filter((x) => (!x.of || x.of.length) && (x.kind !== 'plate' || arceus) && (x.tier !== 4 || mega));
    const pending = new Set((Array.isArray(U.slots) ? U.slots : []).flatMap((s) => (s?.res?.loot || []).flat()).filter((x) => x?.k === 'plate').map((x) => x.type));
    const plates = Object.keys(L.PLATES).filter((p) => !U.plates?.[p] && !G.owns(NS.FORMS?.plateForm(p)) && !pending.has(p));
    return { items, plates };
  }
  // What a geode counts for: the shard price of the gem it opens into, a tier higher by chance as the game rolls it. A
  // plate the game already gave turns into its geode, so it counts as that geode. A Supreme Geode opens into a Supreme
  // Gem (an Opal before v0.6.2), worth its GEM_PRICE, though the counter no longer offers one since v0.6.21.
  function ugGeodeW() {
    const U = UGC();
    return [0, 1, 2, 3, 4].map((t) => {
      if (t > 3) return +U.GEM_PRICE?.[4] || 0;
      let reach = 1, gems = 0;
      for (let k = t; k <= 3; k++) { const stay = k < 3 ? 1 - (+U.GEODE_UP?.[k] || 0) : 1; gems += reach * stay * (+U.GEM_PRICE?.[k] || 0); reach *= 1 - stay; }
      return gems;
    });
  }
  // An item's price in the game (sell value, else Exp. Candy or shop price), only to show the dearest loot first
  // The loot each floor brings on average from a start floor, by the game's own odds, added up by floor: geodes by
  // tier, their worth (ugGeodeW) and the legendary and Mega ones. Each roll draws once, and again by the loot multiplier's
  // chance (the game checks it before every pass: 1 + (multiplier − 1) draws on average); a plate, while one is left to
  // find, comes with a geode of its band, so it counts as one. Cached a minute (what the game can give follows the save
  // slowly).
  let ugCache = { stamp: '', map: new Map() };
  function ugExpect(start) {
    const U = NS.Game.S.under || {}, stamp = [Math.floor(Date.now() / 60000), ADV()?.unlocked, (U.slots || []).length, Object.keys(U.plates || {}).length, ugMegaOpen()].join('|');
    if (ugCache.stamp !== stamp) ugCache = { stamp, map: new Map() };
    if (ugCache.map.has(start)) return ugCache.map.get(start);
    const C = UGC(), L = C.LOOT, { items, plates } = ugLootPool(), W = ugGeodeW(), passes = 1 + Math.min(1, Math.max(0, ugBonus(start) - 1));
    const sum = [0, 0, 0, 0, 0], tiers = [], geodes = [], legend = [];
    let worth = 0, best = 0;
    const roll = (band, guard, count) => {
      const pool = items.filter((x) => x.w[band] > 0 && (!guard || x.guard)), all = pool.reduce((s, x) => s + x.w[band], 0);
      if (!all) return;
      const geo = pool.filter((x) => x.kind === 'geode'), geoAll = geo.reduce((s, x) => s + x.w[band], 0);
      const plate = plates.length ? pool.filter((x) => x.kind === 'plate').reduce((s, x) => s + x.w[band], 0) / all : 0;
      for (const x of geo) {
        const p = count * passes * (x.w[band] / all + (geoAll ? (plate * x.w[band]) / geoAll : 0));
        sum[x.tier] += p; worth += p * (W[x.tier] || 0); if (x.tier >= 3) best += p;
      }
    };
    for (let f = 1; f <= (+C.FLOORS || 1000); f++) {
      if (f >= start) {
        const band = ugBand(f);
        roll(band, false, L.WALL_ROLLS);
        if (C.GUARD_EVERY && f % C.GUARD_EVERY === 0) roll(band, true, L.GUARD_ROLLS);
      }
      tiers.push([...sum]); geodes.push(worth); legend.push(best);
    }
    const e = { start, tiers, geodes, legend };
    ugCache.map.set(start, e);
    return e;
  }
  // What a run to a floor brings, on average: its legendary and Supreme geodes, the worth of all its geodes (ugGeodeW) and
  // the floors it clears
  function ugGain(start, floors) {
    if (floors < start) return { legend: 0, geodes: 0, floors: 0 };
    const e = ugExpect(start), i = Math.min(floors, e.legend.length) - 1;
    return { legend: e.legend[i], geodes: e.geodes[i], floors: floors - start + 1 };
  }
  // A start floor brings more than another: more legendary and Supreme geodes, but within UG_NEAR of as many, geodes worth
  // more (a hair more of the first is not worth far fewer geodes), then more floors
  const UG_NEAR = 0.05;
  const ugMore = (a, b, legendPriority = true) => (legendPriority && Math.abs(a.legend - b.legend) >= UG_NEAR ? a.legend > b.legend : a.geodes !== b.geodes ? a.geodes > b.geodes : a.floors > b.floors);
  const UG_LEGEND = 1e12, UG_GEODE = 1e4;
  const ugValue = (g, legendPriority = true) => (legendPriority ? g.legend * UG_LEGEND : 0) + g.geodes * UG_GEODE + g.floors;
  // The loot of floors from..to added up as the game pays it out
  function ugTally(floors, to) {
    const sum = { money: 0, shards: 0, items: {}, geodes: [0, 0, 0, 0, 0], fossils: [], plates: [] };
    for (const list of floors.slice(0, Math.max(0, to))) {
      for (const x of list) {
        if (x.k === 'money') sum.money += x.n;
        else if (x.k === 'shards') sum.shards += x.n;
        else if (x.k === 'item') sum.items[x.id] = (sum.items[x.id] || 0) + 1;
        else if (x.k === 'geode') sum.geodes[x.t]++;
        else if (x.k === 'fossil') sum.fossils.push(x.id);
        else if (x.k === 'plate') sum.plates.push(x);
      }
    }
    return sum;
  }
  // Who is on a Candy Factory run now, by uid, read from the save as Underground.inCandy reads it (CandyRun.run() may
  // write it): the game keeps them from going
  const ugCandy = () => new Set((Array.isArray(NS.Game.S.candy?.run?.mons) ? NS.Game.S.candy.run.mons : []).map((m) => m?.src));
  // Who can go, as Underground.why has it: in your PC, party and buddy included, not on a Candy Factory run, allowed in
  // Sinnoh while the regions are apart, and not gone yet today. With their stats now and the sum of them, and how their
  // types fare in each tunnel (ugFit), which pick who goes alone first there.
  function ugEntry(st, mon) {
    let stats = {};
    try { stats = NS.Game.statsOf(mon) || {}; } catch {}
    const power = Object.values(stats).reduce((s, v) => s + (+v || 0), 0);
    return { mon, stats, power, fit: Object.fromEntries(st.C.THEMES.map(({ key }) => [key, ugFit(mon, key)])) };
  }
  function ugPool(st) {
    const G = NS.Game, out = [], candy = ugCandy();
    for (const mon of (st.save || G.S).mons || []) {
      if (!mon?.uid || st.used[mon.uid] || candy.has(mon.uid)) continue;
      try { if (G.can(mon, 'region', 'sinnoh')) continue; } catch { continue; }
      out.push(ugEntry(st, mon));
    }
    return out;
  }
  // ---- 好友助战 ----
  // 游戏规则：每队最多一只；每只每天只能借一次；每位好友每天最多借 FriendLend.MAX 只，其他玩法借走的也算在内；
  // 出发时才算借用。好友撤下助战或自己派走后，这只会立刻从名单里消失，等级、阶级等也会跟着好友变。
  // 所以计算前和应用前都要重新读名单，计划里另存一份当时的属性用来比对。
  const ugIsLent = (uid) => String(uid).startsWith('f:');
  const ugLentIn = (mons) => (mons || []).find((m) => m?.lent) || null;
  const ugLentFriend = (mon) => String(mon?.lent?.name || '好友').split('#')[0];
  const ugLentCopy = (m) => ({
    uid: m.uid, id: m.id, level: m.level, xp: 0, shiny: !!m.shiny,
    ...(m.rank ? { rank: m.rank } : {}), ...(m.taste ? { taste: m.taste } : {}),
    lent: { from: m.lent.from, name: m.lent.name || '', u: m.lent.u },
  });
  const ugLentKey = (m) => [m.uid, m.id, m.level, m.rank || 0, m.shiny ? 1 : 0, JSON.stringify(m.taste ?? 0)].join('|');
  const ugLentLoaded = () => typeof NS.FriendLend?.offers === 'function' && !!NS.Cloud?.friends?.loaded;
  // 今天还能向这位好友借几只
  function ugLentRoom(from) {
    const used = NS.FriendLend.st().used || {}, max = Number(NS.FriendLend.MAX) || 3;
    return Math.max(0, max - Object.keys(used).filter((uid) => uid.startsWith(`f:${from}:`)).length);
  }
  // 这只助战现在不能去地下通道的原因，能去时为空
  function ugLentWhy(st, mon) {
    const F = NS.FriendLend;
    if (F.hereLock?.('sinnoh')) return '需要先赢得神奥联盟，才能在地下通道借用好友的精灵';
    // 提前排下一天时，今天借过的到时都能再借
    if (!st.at) {
      const used = F.st().used || {};
      if (st.used[mon.uid] || used[mon.uid]) return '今天已经借用过';
      if (!ugLentRoom(mon.lent.from)) return '今天向这位好友借用的数量已满';
    }
    if (st.at ? F.regionOk && !F.regionOk(mon.id) : F.lock(mon)) return '它所属的地区还没有通关';
    try { if (NS.Game.can(mon, 'region', 'sinnoh')) return '目前不能进入神奥地区'; } catch { return '暂时无法确认能否出发'; }
    return '';
  }
  const ugLentOffers = () => {
    if (!ugLentLoaded()) return [];
    try { return (NS.FriendLend.offers() || []).filter((m) => m?.uid && m.lent && NS.Game.DEX?.[m.id]).map(ugLentCopy); } catch { return []; }
  };
  const ugLentReady = (st) => ugLentOffers().filter((m) => !ugLentWhy(st, m));
  // 计划里的那只和现在的名单比对：ok 可用，changed 属性变了，gone 不能用，unknown 名单还没读到
  function ugLentCheck(st, was, offers = ugLentOffers()) {
    if (!ugLentLoaded()) return { state: 'unknown', reason: '暂时读不到好友名单' };
    const mon = offers.find((m) => m.uid === was.uid);
    if (!mon) return { state: 'gone', reason: '好友已经撤下这只助战' };
    const why = ugLentWhy(st, mon);
    if (why) return { state: 'gone', reason: why };
    const diff = [];
    if (mon.id !== was.id) diff.push(`变成了${monInfo(mon).name}`);
    if (mon.level !== was.level) diff.push(`等级 ${was.level}→${mon.level}`);
    if ((mon.rank || 0) !== (was.rank || 0)) diff.push(`${was.rank || 0} 阶→${mon.rank || 0} 阶`);
    if (!!mon.shiny !== !!was.shiny) diff.push('异色状态不同');
    if (JSON.stringify(mon.taste ?? 0) !== JSON.stringify(was.taste ?? 0)) diff.push('口味不同');
    return diff.length ? { state: 'changed', reason: diff.join('、'), mon } : { state: 'ok', reason: '', mon };
  }
  // 用游戏自己的接口刷新好友名单。刷新不了时沿用最近一次的名单，并返回说明
  let ugLentAt = 0;
  async function ugLentRefresh() {
    const friends = NS.Cloud?.friends;
    if (typeof NS.FriendLend?.offers !== 'function' || !friends) return '当前游戏版本没有好友助战。';
    if (friends.loaded && Date.now() - ugLentAt < 3000) return '';
    let timer = 0, ok = false;
    try {
      const res = await Promise.race([friends.refresh(), new Promise((resolve) => { timer = setTimeout(resolve, 8000); })]);
      ok = !!res && !res.error;
    } catch {} finally { clearTimeout(timer); }
    if (ok) { ugLentAt = Date.now(); return ''; }
    return friends.loaded ? '好友名单这次没有刷新成功，已沿用最近一次的名单。' : '暂时读不到好友名单，请确认游戏已登录。';
  }
  // Of some Pokémon, those worth a try: none that another of its kind the game's team picker keeps it from going with
  // (Game.holdsOne, a shiny one and a plain one counting apart) beats or matches in level and in every stat, as it goes
  // no deeper in its place, and a copy the simulation cannot tell apart would only be played for nothing. Of two alike,
  // the one with more experience, else the first.
  const UG_STATS = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  // 两只能不能同队。好友的精灵随时可能从名单里消失，按 uid 查不到，所以直接比较记录
  function ugClash(q, p) {
    const G = NS.Game;
    if ((q.lent || p.lent || !G.getMon(q.uid)) && G.beingOf && G.teamApart) return G.beingOf(q) === G.beingOf(p) || G.teamApart(q, p);
    return G.holdsOne([q.uid], p);
  }
  // 助战每队只能有一只，不能用它淘汰自己的同种精灵
  const ugCovers = (q, p) => !(q.mon.lent && !p.mon.lent) && q.mon.id === p.mon.id && (+q.mon.level || 0) >= (+p.mon.level || 0) && UG_STATS.every((k) => (+q.stats[k] || 0) >= (+p.stats[k] || 0)) && ugClash(q.mon, p.mon);
  const ugField = (list) => list.filter((p, i) => !list.some((q, j) => j !== i && ugCovers(q, p)
    && (!ugCovers(p, q) || (+q.mon.xp || 0) > (+p.mon.xp || 0) || ((+q.mon.xp || 0) === (+p.mon.xp || 0) && j < i))));
  // How a Pokémon's types fare in a tunnel by the game's type chart: the wild Pokémon and guards there all share one of
  // the tunnel's types, and each side attacks with its best move, its own types getting a bonus. So: the best of its
  // types against the tunnel's, over what the tunnel's types do to it; 1 when either side's types are unknown.
  function ugFit(mon, th) {
    const chart = NS.TYPE_CHART || {}, mine = NS.Game.DEX?.[mon.id]?.types || [], theirs = ugTheme(th)?.types || [];
    if (!mine.length || !theirs.length) return 1;
    const eff = (a, d) => chart[a]?.[d] ?? 1;
    const hit = theirs.reduce((sum, d) => sum + Math.max(...mine.map((a) => eff(a, d))), 0) / theirs.length;
    const take = theirs.reduce((sum, a) => sum + mine.reduce((p, d) => p * eff(a, d), 1), 0) / theirs.length;
    return (hit + 0.5) / (take + 0.5);
  }
  // ---- Teams for each tunnel: the first team, and the second from the Pokémon left ----
  // Found by the game's own simulate, in the game's sandbox, which saves nothing. How deep three go together is no sum
  // of how deep each goes alone (alone, nearly all fall to the same guard): it turns on how their types meet the
  // tunnel's foes and on each run's dice, so threes are played, never guessed. Each is played on the same UG_NUMS sample
  // runs (ugSeeds), so how deep a team gets is an estimate. The candidates are the UG_CANDS strongest by stats and the
  // UG_CANDS strongest by stats and types (ugFit) of those with UG_FLOOR of the strongest one's stats at least (a weaker
  // one, however its types fare, goes down far sooner), less those not worth a try (ugField). A search starts from the
  // threes already played that those Pokémon can make and the UG_SEEDS threes of the candidates strongest by either
  // measure: the UG_KEEP deepest of them on the first sample go on the others too, and the deepest on average is where
  // it starts. Then, up to UG_ROUNDS times, each place of that three tries a shortlist ranked by strength and type fit.
  // The UG_KEEP deepest of those on the first sample go on the others too, and the deepest on
  // average takes over when it gets deeper by more than UG_STEP (a smaller step is well within one run's swing, and each
  // step plays a new set of threes). The UG_FINAL deepest threes on those runs then go on as many runs again, and the
  // deeper half of them on as many more; the deepest on average is the team: one run swings by 20 floors and more
  // (strong threes at Rank V: 15 to 30 from one run to the next), so of threes close on UG_NUMS runs, the one ahead is
  // often behind on more. The second team is found the same way among the Pokémon left, so both can leave together, and
  // the bays' plan (ugPlanBays) searches the same way among the Pokémon its other picks leave. Each team then starts
  // from the floor you have opened that brings the most on average: each is played on the first sample run, and the
  // UG_TRY bringing the most there on the search's others too; legendary and Supreme geodes count first, or within UG_NEAR
  // of as many, the geodes' worth, then floors (ugMore). From there it plays all UG_SURE. A team's Pokémon go strongest
  // first: the order hardly matters, as they fight one at a time.
  const UG_FLOOR = 0.6, UG_STEP = 0.01;
  const UG_PRESETS = {
    fast: { cands: 8, seeds: 6, keep: 2, rounds: 2, swaps: 4, nums: 2, final: 2, tryStarts: 1, sure: 6, twoWayRedo: false },
    precise: { cands: 10, seeds: 12, keep: 3, rounds: 3, swaps: 6, nums: 3, final: 4, tryStarts: 2, sure: 12, twoWayRedo: true },
  };
  const ugPresetOf = (fastMode) => (fastMode ? UG_PRESETS.fast : UG_PRESETS.precise);
  const ugOne = (starts, P) => {
    const pick = P.seeds + 3 * P.keep * (P.nums - 1) + P.rounds * 3 * P.swaps + (P.final + Math.max(1, Math.floor(P.final / 2))) * P.nums;
    return pick + starts.length - 1 + P.tryStarts * (P.nums - 1) + Math.max(0, P.sure - P.nums);
  };
  const ugResults = { plan: null, ten: null, recommend: null };
  let ugJob = null, ugCompleted = null;
  const ugSeeds = (day, sure = UG_PRESETS.precise.sure) => Array.from({ length: sure }, (_, k) => `cc.${day}.${k}`);
  // A team's floors in a tunnel from a start floor on a sample run, whatever order its Pokémon go in (the game's
  // simulate gets as deep in any), kept for the game day by what sets them: each one's species, level and rank
  let ugMemo = { day: null, map: new Map() };
  // 游戏 v0.6.33 起，地下通道不再受现实昼夜影响，统一按白天计算。
  // 更早的版本：结果在派出那一刻定下，夜间（20:00 到次日 8:00）幽灵、恶系招式伤害更高，层数可能不同
  const ugSkyAt = (time) => {
    if (typeof NS.WEATHER?.nightHere === 'function') return 'day';
    const day = NS.DAYTIME;
    try {
      const index = day.index() === day.indexAt() ? day.indexAt(new Date(time)) : day.index();
      return day.PHASES[index].key === 'night' ? 'night' : 'day';
    } catch { return null; }
  };
  const ugNow = () => (typeof NS.Game.time === 'function' ? NS.Game.time() : Date.now());
  // 从现在到 until 之间第一次昼夜切换的时刻
  const ugSkyTurn = (now, until) => {
    const sky = ugSkyAt(now), hour = new Date(now);
    if (!sky) return Infinity;
    hour.setMinutes(0, 0, 0);
    for (let at = hour.getTime() + 36e5; at < until && at < now + 864e5; at += 36e5) if (ugSkyAt(at) !== sky) return at;
    return Infinity;
  };
  const ugMemoOf = (day) => (ugMemo.day === day ? ugMemo.map : (ugMemo = { day, map: new Map() }).map);
  // Isolated MV3 sandbox bridge: runs Underground.simulate() inside ug-sandbox.html where 0ms timers
  // execute as microtasks (30x-80x faster than main-page setTimeout throttling) without touching
  // window.setTimeout or changing any pairing logic, seeds, or ranking order. Automatically falls
  // back to main-page NS.Underground.simulate() if the sandbox is unavailable.
  // ---- 调试日志：由 mine-bridge.js 告知开启，测试版和正式版都记录 ----
  const ugTrace = { on: false, events: [], runs: [] };
  const ugErrorText = (error) => String(error?.stack || error?.message || error).slice(0, 1500);
  function ugNote(event, detail) {
    if (!ugTrace.on) return;
    ugTrace.events.push({ at: Date.now(), event, ...detail });
    if (ugTrace.events.length > 500) ugTrace.events.splice(0, 100);
  }
  // 记下一次计算走到哪一步、用了多久、已算多少场
  function ugMark(job, step, detail) {
    job?.log?.steps.push({ step, ms: Date.now() - job.startedAt, done: job.done, ...detail?.() });
  }
  function ugTraceStart(job, st, recheck) {
    if (!ugTrace.on) return;
    job.log = { startedAt: job.startedAt, mode: job.mode, ten: !!job.ten, recheck: !!recheck, scope: { ...job.scope },
      gameTime: ugNow(), ...ugTraceState(st), steps: [], fails: [], failCount: 0 };
    // 存档较大，只留最近两次计算的
    for (const run of ugTrace.runs.slice(0, -1)) run.saveJson = null;
    ugTrace.runs.push(job.log);
    if (ugTrace.runs.length > 5) ugTrace.runs.shift();
  }
  const ugTraceState = (st) => st ? { day: st.day, runN: st.U.n || 0, sent: st.sent, left: st.left, best: st.best, starts: ugStarts(st),
    bays: ugBays(st).map(({ bay, slot, prog, next }) => ({ bay, next, theme: slot?.theme || null, end: slot?.end || null, done: !!prog?.done })) } : null;
  const ugTraceAction = (a) => a.kind === 'send'
    ? { send: a.runN, trip: a.tripNum, bay: a.bay, at: a.at, th: a.th, team: a.teamKey, start: a.result.start, depth: a.result.depth, ms: a.result.duration, rewards: a.result.rewards, next: a.next, guess: !!a.guess, sky: a.sky, lent: !!a.lent, backup: a.backup?.teamKey }
    : { collect: a.tripNum, bay: a.bay, at: a.at };
  function ugTraceFinish(job, result, error) {
    const run = job.log;
    if (!run) return;
    Object.assign(run, { ms: Date.now() - job.startedAt, sims: job.done, stopped: !!job.stop, workers: job.workers, sandbox: !!job.useSandbox, reopened: job.reopened || 0, notice, sky: job.sky });
    if (error) run.error = ugErrorText(error);
    const plan = result?.plan;
    if (!plan) return;
    run.autoSkippedDeep = plan.autoSkippedDeep;
    run.teams = (plan.steps || []).map((s) => ({ runN: s.runN ?? s.trip, bay: s.bay, th: s.th, team: s.mons?.map((m) => m.uid).join('|') || null, start: s.start, depth: s.floors }));
    if (plan.schedules) run.schedules = { explored: plan.schedules.explored, trimmed: plan.schedules.trimmed, found: plan.schedules.found, count: plan.schedules.scenarios.length,
      scenarios: plan.schedules.scenarios.slice(0, 6).map((s) => ({ sent: s.sent, coverage: s.coverage, rewards: s.rewards, at: s.at, actions: s.actions.map(ugTraceAction) })) };
  }
  // 存档只收地下通道配队用得到的内容，其余一概不写；昵称也去掉。
  // 掉落由训练家编号和注册时间决定，化石还看图鉴，等级上限看剧情进度，缺了就没法照原样重算
  const UG_TRACE_PRIVATE = /^(nick|nickname|name|tag|pseudo|owner|ot|user|username|email|note)$/i;
  function ugTraceSave(json) {
    if (!json) return null;
    try {
      const save = JSON.parse(json, function (key, value) { return UG_TRACE_PRIVATE.test(key) && !Array.isArray(this) ? undefined : value; });
      const pick = (source, keys) => source ? Object.fromEntries(keys.filter((key) => key in source).map((key) => [key, source[key]])) : source;
      const candy = save.candy?.run?.mons;
      return {
        ...pick(save, ['v', 'mons', 'team', 'under', 'dex']),
        trainer: pick(save.trainer, ['id', 'since']), adv: pick(save.adv, ['unlocked', 'chapter', 'badges']),
        ...(save.link ? { link: pick(save.link, ['from', 'to', 'side', 'at']) } : {}),
        ...(Array.isArray(candy) ? { candy: { run: { mons: candy.map((m) => ({ src: m?.src })) } } } : {}),
        eventTeams: Object.fromEntries(Object.entries(save.eventTeams || {}).filter(([key]) => key.startsWith('under:'))),
      };
    } catch (error) { return { error: ugErrorText(error) }; }
  }
  function ugTraceExport() {
    if (!ugTrace.on) return { error: '调试日志还没有开启，请刷新游戏页后重试。' };
    const attempt = (read) => { try { return read(); } catch (error) { return { error: ugErrorText(error) }; } };
    const live = attempt(() => JSON.stringify(NS?.Game?.S) || null);
    const text = JSON.stringify({
      at: Date.now(), gameTime: attempt(() => ugNow()), sky: attempt(() => ugSkyAt(ugNow())), ready: !!NS?.Game?.S?.trainer, visible: document.visibilityState,
      gameScript: attempt(() => [...document.scripts].map((s) => s.src).filter((src) => /\/bundle\//.test(src))),
      job: ugJob && { mode: ugJob.mode, ten: ugJob.ten, startedAt: ugJob.startedAt, done: ugJob.done, total: ugJob.total, reopened: ugJob.reopened || 0, workers: ugJob.workers },
      notice, state: attempt(() => ugTraceState(ugState())),
      progress: attempt(() => ({ megaOpen: ugMegaOpen(), levelCap: NS.STORY?.levelCap?.(ADV()) })),
      xray: attempt(() => ugXray10(ugState(), UG_DEFAULT_SCAN_DEPTH).trips.map((t) => t.byStart?.map((o) => ({ start: o.start, supreme: o.supremeFloors, legend: o.legend })))),
      events: ugTrace.events,
      runs: ugTrace.runs.map(({ saveJson, ...run }) => ({ ...run, save: saveJson === live ? '与当前存档相同' : ugTraceSave(saveJson) })),
      save: ugTraceSave(typeof live === 'string' ? live : null),
    }, (key, value) => typeof value === 'bigint' ? String(value) : value);
    // 好友编号换成代号，同一位好友在全文中保持一致
    const friends = new Map();
    const alias = (id) => { if (!friends.has(id)) friends.set(id, '好友' + (friends.size + 1)); return friends.get(id); };
    return { ok: true, text: text.replace(/\bf:([^:"|\\]+):/g, (_, id) => 'f:' + alias(id) + ':').replace(/"from":"([^"\\]+)"/g, (_, id) => '"from":"' + alias(id) + '"') };
  }

  const ugSbPending = new Map();
  let ugSbSeq = 0, ugSbBeat = 0;
  // 只计页面醒着、沙盒又毫无动静的时间：排队、熄屏或切到后台都不算超时
  function ugSbLimit(ms, expire) {
    let beat = ugSbBeat, left = ms / 1000, timer = setTimeout(function tick() {
      if (beat !== ugSbBeat) { beat = ugSbBeat; left = ms / 1000; }
      if (--left <= 0) expire();
      else timer = setTimeout(tick, 1000);
    }, 1000);
    return () => clearTimeout(timer);
  }
  if (typeof window !== 'undefined' && window.addEventListener) {
    window.addEventListener('message', (event) => {
      if (event.source !== window || event.origin !== location.origin || !event.data) return;
      const msg = event.data;
      if (msg.type === 'pc-ch:sr' || msg.type === 'pc-ch:mr') {
        ugSbBeat++;
        const cb = ugSbPending.get(msg.id);
        if (cb) {
          ugSbPending.delete(msg.id);
          cb(msg);
        }
      }
    });
  }
  function ugSbCall(type, payload, timeoutMs) {
    if (typeof window === 'undefined' || typeof window.postMessage !== 'function') return Promise.resolve({ ok: false });
    return new Promise((resolve) => {
      const id = ++ugSbSeq;
      const clear = ugSbLimit(timeoutMs, () => { ugSbPending.delete(id); resolve({ ok: false, error: 'timeout' }); });
      ugSbPending.set(id, (msg) => { clear(); resolve(msg); });
      try {
        window.postMessage({ ...payload, type, id }, location.origin);
      } catch {
        clear();
        ugSbPending.delete(id);
        resolve({ ok: false });
      }
    });
  }
  async function ugOpenSandbox(job, fresh) {
    try {
      const res = await ugSbCall('pc-ch:s', { saveJson: job.saveJson, lent: job.lent || [], corePct: job.scope?.corePct ?? 100, fresh }, 300000);
      job.useSandbox = !!res?.ok;
      job.workers = job.useSandbox ? Math.max(1, Number(res?.workers) || 1) : 0;
      job.sbErrors = 0;
      ugMark(job, fresh ? '重建沙盒' : '打开沙盒', () => ({ ok: job.useSandbox, workers: job.workers, error: res?.error }));
    } catch {
      job.useSandbox = false;
      job.workers = 0;
    }
  }
  async function ugPrepareSandbox(job) {
    job.sky = ugSkyAt(job.next?.at ?? ugNow());
    job.saveJson = JSON.stringify(job.next?.save || NS.Game.S);
    if (job.log) job.log.saveJson = job.saveJson;
    await ugOpenSandbox(job, false);
    if (!job.useSandbox && !job.stop) await ugOpenSandbox(job, true);
  }
  // 单场中断时重试；仍不行就用同一份存档重建沙盒，接着算没算完的，已算好的不作废
  async function ugSbSim(job, payload) {
    for (let round = 0; round < 3; round++) {
      if (round === 2 && !job.reopening && (job.reopened || 0) < 2) {
        job.reopened = (job.reopened || 0) + 1;
        job.reopening = ugOpenSandbox(job, true).finally(() => { job.reopening = null; });
      }
      if (job.reopening) await job.reopening;
      if (job.stop) throw new Error('stopped');
      const res = await ugSbCall('pc-ch:m', payload, 120000);
      if (res?.ok && Number.isFinite(res.floors)) return res;
      if (job.log && ++job.log.failCount <= 40) job.log.fails.push({ ms: Date.now() - job.startedAt, round, error: res?.error || '没有结果', sim: [payload.themeKey, payload.start, payload.seed, payload.sky, payload.uids.join('|')].join(' ') });
    }
    return null;
  }
  const UG_SLICE_MS = 12, UG_CONCURRENCY = 8;
  const ugPerfNow = () => (globalThis.performance && typeof performance.now === 'function' ? performance.now() : Date.now());
  let ugSliceAt = ugPerfNow();
  const ugBreatheQ = [];
  const ugBreatheCh = typeof MessageChannel === 'function' ? new MessageChannel() : null;
  if (ugBreatheCh) {
    ugBreatheCh.port1.onmessage = () => {
      ugSliceAt = ugPerfNow();
      const fns = ugBreatheQ.splice(0, ugBreatheQ.length);
      for (const fn of fns) fn();
    };
  }
  const ugBreathe = () => {
    const elapsed = ugPerfNow() - ugSliceAt;
    if (elapsed < UG_SLICE_MS) return Promise.resolve();
    if (!ugBreatheCh) return new Promise((resolve) => setTimeout(() => { ugSliceAt = ugPerfNow(); resolve(); }, 0));
    return new Promise((resolve) => {
      ugBreatheQ.push(resolve);
      if (ugBreatheQ.length === 1) ugBreatheCh.port2.postMessage(null);
    });
  };
  async function ugRunPool(items, fn, job, limit) {
    if (!items.length) return [];
    const effLimit = limit || (job?.useSandbox ? Math.max(4, (job.workers || 1) * 6) : UG_CONCURRENCY);
    const out = new Array(items.length);
    let nextIdx = 0;
    const workers = Math.min(effLimit, items.length);
    await Promise.all(Array.from({ length: workers }, async () => {
      while (nextIdx < items.length) {
        if (job?.stop) throw new Error('stopped');
        const idx = nextIdx++;
        out[idx] = await fn(items[idx], idx);
      }
    }));
    return out;
  }
  async function ugSim(team, themeKey, start, n, job) {
    const key = `${team.map((m) => `${m.uid}:${m.id}:${m.level}:${m.rank || 0}`).sort().join(',')}|${themeKey}|${start}|${n}`, memo = (job.memo ||= new Map());
    if (memo.has(key)) return memo.get(key);
    const inflight = (job.inflight ||= new Map());
    const depthCap = ugDepthCapOf(job.scope);
    if (inflight.has(key)) return inflight.get(key);
    const run = (async () => {
      if (job.stop) throw new Error('stopped');
      const at = Date.now();
      let floors = null;
      if (job.useSandbox) {
        const res = await ugSbSim(job, { uids: team.map((m) => m.uid), themeKey, start, seed: n, depthCap, sky: job.sky });
        if (res) {
          floors = Math.max(0, Math.floor(res.floors));
          job.sbErrors = 0;
        } else if (++job.sbErrors >= 3) {
          job.useSandbox = false;
          job.workers = 0;
        }
      }
      if (floors === null) {
        await ugBreathe();
        if (job.stop) throw new Error('stopped');
        let r = null;
        try { r = await NS.Underground.simulate(team, NS.Underground.themeOf(themeKey), start, n); } catch {}
        floors = Math.max(0, Math.floor(+r?.floors || 0));
        if (depthCap > 0) floors = Math.min(floors, depthCap);
      }
      job.last = Date.now() - at;
      job.done++;
      memo.set(key, floors);
      return floors;
    })();
    inflight.set(key, run);
    try { return await run; } finally { inflight.delete(key); }
  }
  const ugMean = (list) => list.reduce((sum, v) => sum + v, 0) / Math.max(1, list.length);
  function ugThrees(list) {
    const out = [];
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) for (let c = b + 1; c < list.length; c++) out.push([list[a], list[b], list[c]]);
    return out;
  }
  // A three the game's team picker lets go together, as Game.holdsOne has it: no two of one Pokémon (a shiny one and a
  // plain one of a kind count apart) and no pair it keeps apart (Reshiram with Kyurem or White Kyurem, Zekrom with
  // Kyurem or Black Kyurem)
  const ugCanGo = (ps) => ps.filter((p) => p.mon.lent).length < 2 && (ps.some((p) => p.mon.lent)
    ? ps.every((p, i) => !ps.slice(0, i).some((q) => ugClash(q.mon, p.mon)))
    : ps.every((p, i) => !NS.Game.holdsOne(ps.slice(0, i).map((q) => q.mon.uid), p.mon)));
  async function ugTunnel(th, pool, starts, nums, job) {
    const P = job.preset;
    const firstStart = starts[0];
    const score = (p) => p.power * p.fit[th], power = (p) => p.power;
    const played = new Map(), found = [];
    const three = (ps) => {
      const key = ps.map((p) => p.mon.uid).sort().join('|');
      if (!played.has(key)) played.set(key, { ps, by: new Map() });
      return played.get(key);
    };
    const on = async (x, n) => { if (!x.by.has(n)) x.by.set(n, await ugSim(x.ps.map((p) => p.mon), th, firstStart, n, job)); return x.by.get(n); };
    const mean = (x, ns) => ugMean(ns.map((n) => x.by.get(n)));
    const deepest = async (list, ns) => {
      const few = [...new Set(list)];
      await ugRunPool(few, (x) => on(x, ns[0]), job);
      few.sort((a, b) => b.by.get(ns[0]) - a.by.get(ns[0])).splice(P.keep);
      const restTasks = [];
      for (const x of few) for (const n of ns.slice(1)) restTasks.push([x, n]);
      await ugRunPool(restTasks, ([x, n]) => on(x, n), job);
      return few.sort((a, b) => mean(b, ns) - mean(a, ns) || b.by.get(ns[0]) - a.by.get(ns[0]))[0] || null;
    };
    const look = nums.slice(0, P.nums);
    const pick = async (taken, ns = look) => {
      const free = pool.filter((p) => !taken.has(p.mon.uid)), top = (list, f) => [...list].sort((a, b) => f(b) - f(a)).slice(0, P.cands);
      const floor = UG_FLOOR * Math.max(0, ...free.map(power)), sum = (f) => (ps) => ps.reduce((s, p) => s + f(p), 0);
      const cands = ugField([...new Set([...top(free, power), ...top(free.filter((p) => p.power >= floor), score)])]);
      const seeds = [...new Set([...found, ...played.values()])].filter((x) => x.ps.every((p) => !taken.has(p.mon.uid)) && (found.includes(x) || x.by.has(ns[0])));
      const swapByFit = [...cands].sort((a, b) => score(b) - score(a));
      const swapByPower = [...cands].sort((a, b) => power(b) - power(a));
      const swapOrder = [...new Set(swapByFit.flatMap((p, i) => [p, swapByPower[i]]))];
      const seen = new Set(seeds), all = ugThrees(cands).filter(ugCanGo);
      const byScore = [...all].sort((a, b) => sum(score)(b) - sum(score)(a)), byPower = [...all].sort((a, b) => sum(power)(b) - sum(power)(a));
      for (let i = 0, fresh = 0; fresh < P.seeds && i < all.length; i++) {
        for (const ps of [byScore[i], byPower[i]]) {
          const x = fresh < P.seeds && three(ps);
          if (x && !seen.has(x)) { seen.add(x); seeds.push(x); fresh++; }
        }
      }
      let cur = await deepest(seeds, ns);
      for (let r = 0; cur && r < P.rounds; r++) {
        const next = [];
        for (let i = 0; i < 3; i++) {
          let tried = 0;
          for (const p of swapOrder) {
            if (cur.ps.includes(p)) continue;
            const ps = cur.ps.map((q, j) => (j === i ? p : q));
            if (!ugCanGo(ps)) continue;
            next.push(three(ps));
            if (++tried === P.swaps) break;
          }
        }
        const won = await deepest(next, ns);
        if (!won || mean(won, ns) <= mean(cur, ns) * (1 + UG_STEP)) break;
        cur = won;
      }
      const close = [...played.values()].filter((x) => x.ps.every((p) => !taken.has(p.mon.uid)) && ns.every((n) => x.by.has(n)))
        .sort((a, b) => mean(b, ns) - mean(a, ns)).slice(0, P.final);
      const more = nums.slice(0, Math.min(nums.length, 2 * P.nums)), most = nums.slice(0, Math.min(nums.length, 3 * P.nums));
      const moreTasks = [];
      for (const x of close) for (const n of more) moreTasks.push([x, n]);
      await ugRunPool(moreTasks, ([x, n]) => on(x, n), job);
      const last = close.sort((a, b) => mean(b, more) - mean(a, more) || mean(b, ns) - mean(a, ns)).slice(0, Math.max(1, Math.floor(P.final / 2)));
      const mostTasks = [];
      for (const x of last) for (const n of most) mostTasks.push([x, n]);
      await ugRunPool(mostTasks, ([x, n]) => on(x, n), job);
      if (last.length) cur = last.sort((a, b) => mean(b, most) - mean(a, most) || mean(b, more) - mean(a, more))[0];
      if (cur && !found.includes(cur)) found.push(cur);
      return cur && { ps: [...cur.ps].sort((a, b) => b.power - a.power), at: nums.filter((n) => cur.by.has(n)).map((n) => cur.by.get(n)) };
    };
    const team = async (x) => {
      const mons = x.ps.map((p) => p.mon), gain = (s, at) => {
        const all = at.map((r) => ugGain(s, r)), mean = (k) => ugMean(all.map((g) => g[k]));
        return { legend: mean('legend'), geodes: mean('geodes'), floors: mean('floors') };
      };
      let best = { start: firstStart, at: x.at.slice(0, P.nums) };
      best.gain = gain(firstStart, best.at);
      const legendPri = job.scope?.legendPriority !== false;
      const tried = [];
      const minAdvance = 5;
      for (const s of starts.slice(1)) {
        const r = await ugSim(mons, th, s, look[0], job);
        if (r < s + minAdvance - 1) break;
        tried.push({ start: s, at: [r], gain: gain(s, [r]) });
      }
      tried.sort((a, b) => ugMore(b.gain, a.gain, legendPri) - ugMore(a.gain, b.gain, legendPri));
      const topTried = tried.slice(0, P.tryStarts);
      const tryTasks = [];
      for (const c of topTried) for (const [i, n] of look.slice(1).entries()) tryTasks.push([c, i, n]);
      const tryRes = await ugRunPool(tryTasks, ([c, , n]) => ugSim(mons, th, c.start, n, job), job);
      for (let i = 0; i < tryTasks.length; i++) tryTasks[i][0].at.push(tryRes[i]);
      for (const c of topTried) {
        c.gain = gain(c.start, c.at);
        const safe = c.at.every((r) => r >= c.start) && c.gain.floors >= minAdvance;
        if (safe && ugMore(c.gain, best.gain, legendPri)) best = c;
      }
      const at = best.start === firstStart ? [...x.at] : [...best.at];
      const remNums = nums.slice(at.length);
      const remVals = await ugRunPool(remNums, (n) => ugSim(mons, th, best.start, n, job), job);
      for (const v of remVals) at.push(v);
      const startMap = new Map();
      const addOpt = (s, samples) => {
        const depth = Math.round(ugMean(samples));
        if (depth < s) return;
        const g = expectedGeodes({ start: s, floors: depth });
        startMap.set(s, { start: s, depth, legend: g[3] || 0, supreme: g[4] || 0 });
      };
      addOpt(firstStart, x.at.slice(0, P.nums));
      for (const c of tried) addOpt(c.start, c.at);
      addOpt(best.start, at);
      const startOptions = [...startMap.values()].sort((a, b) => a.start - b.start);
      return { mons, start: best.start, nums, at, floors: Math.round(ugMean(at)), value: ugValue(gain(best.start, at), legendPri), startOptions };
    };
    const first = await pick(new Set()), second = first && await pick(new Set(first.ps.map((p) => p.mon.uid)));
    const teams = [];
    for (const x of [first, second].filter(Boolean)) teams.push(await team(x));
    teams.sort((a, b) => b.value - a.value);
    return { teams, pick, team };
  }
  const ugAllowedTheme = (theme, excludeDeep) => !excludeDeep || (theme !== 'ancient' && theme !== 'dark');
  const ugMatches = (result, scope) => result?.scope.excludeDeep === scope.excludeDeep && (result.scope.deepMode || scope.deepMode) === scope.deepMode && result.scope.start150 === scope.start150 && !!result.scope.fastMode === !!scope.fastMode && (result.scope.legendPriority !== false) === (scope.legendPriority !== false)
    && ugScanDepthOf(result.scope.scanDepth) === ugScanDepthOf(scope.scanDepth)
    && !!result.scope.capDepth === !!scope.capDepth
    && !!result.scope.lend === !!scope.lend
    && JSON.stringify([...(result.scope.excludedUids || [])].sort()) === JSON.stringify([...(scope.excludedUids || [])].sort());
  let ugXrayCache = { key: '', data: null };
  function ugXrayLoot(runN, start, maxFloor, lootPool) {
    const G = NS.Game, U = UGC(), L = U.LOOT;
    const items = lootPool.items;
    const plates = [...lootPool.plates];
    const bonus = (Number(U.START_BONUS?.[start]) || 1) * (Number(U.LOOT_MULT) || 1);
    const megaOpen = ugMegaOpen();
    const guardEvery = Number(U.GUARD_EVERY) || 10;
    const wallRolls = Number(L.WALL_ROLLS) || 0;
    const guardRolls = Number(L.GUARD_ROLLS) || 0;
    const bandOf = (f) => NS.Underground.bandOf(f);
    const supremeFloors = [];
    const legendFloors = [];
    let rare = 0, uncommon = 0, rareCandy = 0;
    for (let fl = 1; fl <= maxFloor; fl++) {
      if (fl < start) continue;
      let seq = 0;
      const rng = () => G.fixedRoll('under', `${runN}:${fl}`, seq++);
      const pickW = (list, wFn) => {
        let r = rng() * list.reduce((s, x) => s + wFn(x), 0);
        for (const x of list) if ((r -= wFn(x)) < 0) return x;
        return list[list.length - 1];
      };
      const band = bandOf(fl);
      rng(); // fight money
      const doRolls = (isGuard, count) => {
        for (let i = 0; i < count; i++) {
          for (let rep = 0; rep < (rng() < bonus - 1 ? 2 : 1); rep++) {
            const avail = items.filter((x) => x.w[band] > 0 && (!isGuard || x.guard) && (x.tier !== 4 || megaOpen));
            if (!avail.length) continue;
            const picked = pickW(avail, (x) => x.w[band]);
            if (picked.kind === 'item' || picked.kind === 'fossil') {
              rng();
              if (picked.kind === 'item' && picked.id === 'rare-candy') rareCandy++;
            } else if (picked.kind === 'geode') {
              if (picked.tier === 4 && megaOpen) supremeFloors.push(fl);
              else if (picked.tier === 3) legendFloors.push(fl);
              else if (picked.tier === 2) rare++;
              else if (picked.tier === 1) uncommon++;
            } else if (picked.kind === 'plate') {
              if (!plates.length) continue;
              const pType = pickW(plates, () => 1);
              plates.splice(plates.indexOf(pType), 1);
              const geoAvail = avail.filter((x) => x.kind === 'geode');
              if (geoAvail.length) pickW(geoAvail, (x) => x.w[band]);
            }
          }
        }
      };
      doRolls(false, wallRolls);
      if (guardEvery && fl % guardEvery === 0) {
        rng(); // guard shards
        doRolls(true, guardRolls);
      }
    }
    return { supremeFloors, legendFloors, rare, uncommon, rareCandy };
  }
  function ugXray10(st, wantDepth) {
    const baseRunN = Number.isInteger(st.U?.n) && st.U.n >= 0 ? st.U.n : 0;
    const scanDepth = ugScanDepthOf(wantDepth);
    const starts = ugStarts(st).filter((s) => s <= scanDepth);
    const megaOpen = ugMegaOpen() ? 1 : 0;
    const cacheKey = `${trainerKey()}|${baseRunN}|${scanDepth}|${starts.join(',')}|${megaOpen}|${st.left}`;
    if (ugXrayCache.key === cacheKey && ugXrayCache.data) return ugXrayCache.data;
    const lootPool = ugLootPool();
    const trips = [];
    for (let offset = 0; offset < 10; offset++) {
      const runN = baseRunN + offset;
      const byStart = [];
      let bestOpt = null, bestScore = -1;
      for (const s of starts) {
        const res = ugXrayLoot(runN, s, scanDepth, lootPool);
        const opt = {
          start: s,
          supreme: res.supremeFloors.length,
          supremeFloors: res.supremeFloors,
          legend: res.legendFloors.length,
          rare: res.rare,
          uncommon: res.uncommon,
          rareCandy: res.rareCandy,
        };
        byStart.push(opt);
        const sc = opt.supreme * 1e6 + opt.legend * 1e3 + s;
        if (sc > bestScore) { bestScore = sc; bestOpt = opt; }
      }
      trips.push({
        offset,
        runN,
        isToday: offset < st.left,
        bestStart: bestOpt?.start ?? starts[0],
        supreme: bestOpt?.supreme || 0,
        supremeFloors: bestOpt?.supremeFloors || [],
        legend: bestOpt?.legend || 0,
        rare: bestOpt?.rare || 0,
        uncommon: bestOpt?.uncommon || 0,
        rareCandy: bestOpt?.rareCandy || 0,
        byStart,
      });
    }
    const data = { baseRunN, scanDepth, trips };
    ugXrayCache = { key: cacheKey, data };
    return data;
  }
  async function ugSimExact(team, themeKey, start, runN, job, sky = job.skyByRun?.get(runN) || job.sky) {
    const key = `${team.map((m) => `${m.uid}:${m.id}:${m.level}:${m.rank || 0}`).sort().join(',')}|${themeKey}|${start}|${runN}|${sky}`;
    const memo = (job.exactMemo ||= new Map());
    if (memo.has(key)) return memo.get(key);
    const inflight = (job.exactInflight ||= new Map());
    const depthCap = ugDepthCapOf(job.scope);
    if (inflight.has(key)) return inflight.get(key);
    const run = (async () => {
      if (job.stop) throw new Error('stopped');
      const at = Date.now();
      let result = null;
      if (job.useSandbox) {
        const res = await ugSbSim(job, { uids: team.map((m) => m.uid), themeKey, start, seed: runN, withLoot: job.ten ? 'detail' : true, depthCap, sky });
        if (res) {
          const depth = Math.max(0, Math.floor(res.floors));
          result = { start, depth, passed: depth >= start, supreme: Math.max(0, Math.floor(+res.supreme || 0)), legend: Math.max(0, Math.floor(+res.legend || 0)), duration: res.duration, supremeFloors: res.supremeFloors, rewards: res.rewards, items: res.items };
          job.sbErrors = 0;
        } else if (++job.sbErrors >= 3) {
          job.useSandbox = false;
          job.workers = 0;
        }
      }
      if (!result) {
        if (job.ten) throw new Error('sandbox unavailable');
        await ugBreathe();
        if (job.stop) throw new Error('stopped');
        let sim = null;
        try { sim = await NS.Underground.simulate(team, NS.Underground.themeOf(themeKey), start, runN); } catch {}
        let depth = Math.max(0, Math.floor(Number(sim?.floors) || 0));
        if (depthCap > 0) depth = Math.min(depth, depthCap);
        const tally = ugTally(Array.isArray(sim?.loot) ? sim.loot.slice(0, depth) : [], depth);
        const G = NS.Game, U = G.S?.under || {};
        const g = [...tally.geodes];
        for (const p of tally.plates) if (U.plates?.[p.type] || (NS.FORMS?.plateForm && G.owns?.(NS.FORMS.plateForm(p.type)))) g[p.t]++;
        if (!ugMegaOpen()) g[4] = 0;
        result = { start, depth, passed: depth >= start, supreme: Math.max(0, Math.floor(Number(g[4]) || 0)), legend: Math.max(0, Math.floor(Number(g[3]) || 0)) };
      }
      job.last = Date.now() - at;
      job.done++;
      memo.set(key, result);
      return result;
    })();
    inflight.set(key, run);
    try { return await run; } finally { inflight.delete(key); }
  }
  const ugScoreOpt = (r) => r.supreme * 1e6 + r.legend * 1e3 + r.start * 2 + r.depth * 0.1;
  const ugTripDetail = (outcome) => ({ ...outcome, items: Object.entries(outcome.items || {}).map(([id, count]) => ({ name: itemInfo(id), count })) });
  async function ugPlanLocal(st, job) {
    const { scope, ten } = job;
    const excludedSet = new Set(Array.isArray(scope.excludedUids) ? scope.excludedUids.map(String) : []);
    // 每位好友还能借几只：今天用掉的和手动保留配队里占用的都要扣掉
    const lentRoom = new Map();
    const lentLeft = (mon) => {
      const { from } = mon.lent;
      if (!lentRoom.has(from)) lentRoom.set(from, (st.at ? Number(NS.FriendLend.MAX) || 3 : ugLentRoom(from)) - [...excludedSet].filter((uid) => uid.startsWith(`f:${from}:`)).length);
      return lentRoom.get(from);
    };
    job.lentRoom = lentLeft;
    const lentPool = (job.lent || []).filter((mon) => !excludedSet.has(mon.uid) && lentLeft(mon) > 0).map((mon) => ugEntry(st, mon));
    const pool = [...ugPool(st).filter((p) => !excludedSet.has(String(p.mon.uid))), ...lentPool];
    const scanDepth = ugScanDepthOf(scope.scanDepth);
    const starts = ugStarts(st).filter((s) => s <= scanDepth);
    const outEnd = (b) => (b.slot && !b.prog?.done ? +b.slot.end || 0 : 0);
    const maxToday = Math.min(st.left, 10);
    const deepMode = ['auto', 'allow', 'exclude', 'fill'].includes(scope.deepMode) ? scope.deepMode : 'exclude';
    const isDeepTheme = (k) => k === 'ancient' || k === 'dark';
    // 「排不满时才派」按普通主题找队，远古、幽暗留到排班时再决定用不用
    const avoidDeep = deepMode === 'exclude' || deepMode === 'fill';
    let visibleBays = ugBays(st)
      .filter((b) => b.next && (!avoidDeep || !isDeepTheme(b.next)))
      .sort((a, b) => outEnd(a) - outEnd(b) || a.bay - b.bay)
      .slice(0, maxToday);
    const out = { day: st.day, ids: st.slots.map(ugSlotId).filter(Boolean), pool: pool.length, rows: [], plan: null, scope };
    if (!ten && (pool.length < 3 || !visibleBays.length)) return out;

    const allowedThemes = st.C.THEMES.map((x) => x.key).filter((k) => !avoidDeep || !isDeepTheme(k));
    const baseRunN = Number.isInteger(st.U?.n) && st.U.n >= 0 ? st.U.n : 0;
    const xray = ugXray10(st, scanDepth);
    // 队伍还没归来的栏位，按归来后派出的昼夜计算
    job.skyByRun = new Map(visibleBays.map((b, i) => [baseRunN + i, ugSkyAt(Math.max(st.at ?? ugNow(), outEnd(b)))]));

    // 透视剪枝：仅搜索能拿满至尊（或传说最多）的起步层，定队后再补齐全部 6 个起步层展示
    const searchStartsOf = (stepIdx) => {
      const trip = xray.trips[stepIdx];
      if (!trip?.byStart?.length) return starts;
      const maxSup = Math.max(0, ...trip.byStart.map((o) => o.supreme));
      let picked;
      if (maxSup > 0) {
        picked = trip.byStart.filter((o) => o.supreme === maxSup).map((o) => o.start);
      } else {
        picked = [...trip.byStart].sort((a, b) => b.legend - a.legend || b.start - a.start).slice(0, 2).map((o) => o.start);
      }
      return picked.length ? picked : starts;
    };

    // 收益最大化且「够用就好」：优先吃满至尊与传说；含至尊趟次优先高起步层（倍率高、耗时短），同等收益下再选总战力更省的队伍
    const scoreOpt = ugScoreOpt;
    const compareEntry = (a, b) => {
      const oa = a.bestOpt, ob = b.bestOpt;
      if (!oa && !ob) return 0;
      if (!oa) return 1;
      if (!ob) return -1;
      if (ob.supreme !== oa.supreme) return ob.supreme - oa.supreme;
      if (ob.legend !== oa.legend) return ob.legend - oa.legend;
      if (oa.supreme > 0 && ob.start !== oa.start) return ob.start - oa.start;
      if (Math.abs(a.powerSum - b.powerSum) > 1e-6) return a.powerSum - b.powerSum;
      return ob.depth - oa.depth;
    };

    const keyOf = (ps) => ps.map((p) => p.mon.uid).sort().join('|');
    const sum = (f) => (ps) => ps.reduce((s, p) => s + f(p), 0);
    const avgFitOf = (p) => allowedThemes.length
      ? allowedThemes.reduce((acc, th) => acc + (Number(p.fit?.[th]) || 1), 0) / allowedThemes.length
      : 1;

    // 自己的队伍照原样挑选；借来的精灵另外加名额，所以开启助战不会挤掉原有组合
    const buildSeedTeams = (everyone, th, cfg, isFuture) => {
      const freeList = lentPool.length ? everyone.filter((p) => !p.mon.lent) : everyone;
      // 未来虚拟趟次因为真实主题未抽，按「泛用平均克制 × 战力」选候选；当前可见栏位按真实主题克制选候选
      const scoreMon = isFuture ? ((p) => p.power * avgFitOf(p)) : ((p) => p.power * p.fit[th]);
      const powerMon = (p) => p.power;
      const top = (list, f) => [...list].sort((a, b) => f(b) - f(a)).slice(0, cfg.cands);
      const floor = UG_FLOOR * Math.max(0, ...freeList.map(powerMon));
      const cands = ugField([...new Set([...top(freeList, powerMon), ...top(freeList.filter((p) => p.power >= floor), scoreMon)])]);
      const lentTeams = [], lentOrder = [];
      const lentFree = lentPool.length && cfg.lentSeeds ? everyone.filter((p) => p.mon.lent) : [];
      if (lentFree.length && cands.length >= 2) {
        const pick = (f) => [...lentFree].sort((a, b) => f(b) - f(a)).slice(0, 5);
        const picked = new Set([...pick(scoreMon), ...pick(powerMon)]);
        const lentCands = ugField([...cands, ...picked]).filter((p) => p.mon.lent);
        lentOrder.push(...lentCands.sort((a, b) => scoreMon(b) - scoreMon(a)));
        const trios = [];
        for (const p of lentCands) for (let i = 0; i < cands.length; i++) for (let j = i + 1; j < cands.length; j++) {
          const ps = [p, cands[i], cands[j]];
          if (ugCanGo(ps)) trios.push(ps);
        }
        const first = [...trios].sort((a, b) => sum(scoreMon)(b) - sum(scoreMon)(a)), second = [...trios].sort((a, b) => sum(powerMon)(b) - sum(powerMon)(a));
        const seen = new Set(), step = Math.max(1, Math.floor(trios.length / cfg.lentSeeds));
        for (let i = 0; lentTeams.length < cfg.lentSeeds && i < trios.length; i++) {
          for (const ps of [first[i], second[i], first[(i * step) % trios.length]]) {
            const k = keyOf(ps);
            if (lentTeams.length < cfg.lentSeeds && !seen.has(k)) { seen.add(k); lentTeams.push(ps); }
          }
        }
      }
      if (cands.length < 3) return { swapOrder: cands, seedTeams: lentTeams, lentOrder };
      const swapByFit = [...cands].sort((a, b) => scoreMon(b) - scoreMon(a));
      const swapByPower = [...cands].sort((a, b) => powerMon(b) - powerMon(a));
      const swapByLow = [...cands].sort((a, b) => powerMon(a) - powerMon(b));
      const swapOrder = [...new Set(swapByFit.flatMap((p, i) => [p, swapByPower[i], swapByLow[i]]))].filter(Boolean);
      const all = ugThrees(cands).filter(ugCanGo);
      const byScore = [...all].sort((a, b) => sum(scoreMon)(b) - sum(scoreMon)(a));
      const byPower = [...all].sort((a, b) => sum(powerMon)(b) - sum(powerMon)(a));
      const midStart = Math.floor(byScore.length * 0.35);
      const seedTeams = [];
      const seenKeys = new Set();
      for (let i = 0; seedTeams.length < cfg.seeds && i < all.length; i++) {
        for (const ps of [byScore[i], byPower[i], byScore[midStart + i]]) {
          if (!ps || seedTeams.length >= cfg.seeds) continue;
          const k = keyOf(ps);
          if (!seenKeys.has(k)) { seenKeys.add(k); seedTeams.push(ps); }
        }
      }
      return { swapOrder, seedTeams: [...seedTeams, ...lentTeams], lentOrder };
    };

    // 高效精准参数：结合透视剪枝 + 多核并发，单栏仅需极少场次即可达到无损精度
    const LVis = { cands: 12, seeds: 16, rounds: 2, swaps: 8, lentSeeds: 9, lentSwaps: 4 };
    const LFut = { cands: 10, seeds: 8, rounds: 1, swaps: 5, lentSeeds: 6, lentSwaps: 3 };
    job.exactMemo = new Map();
    if (pool.length >= 3) await ugPrepareSandbox(job);
    if (ten && pool.length >= 3 && !job.useSandbox) throw new Error('sandbox unavailable');

    // 0-A. 远古/幽暗「自动判断」：若存在普通洞可替代，探测远古/幽暗栏位能否吃下该趟的至尊（或半数以上传说）；
    // 打不穿至尊或收益远低于普通洞时自动跳过该远古/幽暗栏位，留给普通洞吃满收益！
    const autoSkippedDeep = [];
    if (deepMode === 'auto') {
      const nonDeepCount = visibleBays.filter((b) => !isDeepTheme(b.next)).length;
      if (nonDeepCount > 0) {
        const deepChecks = [];
        for (let i = 0; i < visibleBays.length; i++) {
          const b = visibleBays[i];
          if (!isDeepTheme(b.next)) continue;
          const { seedTeams } = buildSeedTeams(pool, b.next, { cands: 10, seeds: 2, lentSeeds: 1 }, false);
          if (!seedTeams.length) continue;
          const t = xray.trips[i];
          const runN = baseRunN + i;
          const probeStarts = searchStartsOf(i);
          for (const ps of seedTeams) {
            const mons = [...ps].sort((a, b) => b.power - a.power).map((p) => p.mon);
            for (const s of probeStarts) deepChecks.push({ bayIdx: i, bay: b, mons, th: b.next, start: s, runN, targetSup: t?.supreme || 0, targetLeg: t?.legend || 0 });
          }
        }
        if (deepChecks.length) {
          job.total = deepChecks.length + visibleBays.length * 60;
          const resList = await ugRunPool(deepChecks, (c) => ugSimExact(c.mons, c.th, c.start, c.runN, job), job);
          const bestByBay = new Map();
          for (let i = 0; i < deepChecks.length; i++) {
            const c = deepChecks[i], r = resList[i];
            if (!r) continue;
            const prev = bestByBay.get(c.bay.bay);
            if (!prev || scoreOpt(r) > scoreOpt(prev.r)) bestByBay.set(c.bay.bay, { r, c });
          }
          const dropBays = new Set();
          for (const [bayId, { r, c }] of bestByBay.entries()) {
            if (c.targetSup > 0 && r.supreme < c.targetSup) {
              dropBays.add(bayId);
              autoSkippedDeep.push({ bay: bayId, theme: labelTheme(c.th), reason: `未能打穿本趟至尊（仅到 ${r.depth} 层）` });
            } else if (c.targetSup === 0 && c.targetLeg >= 3 && r.legend < Math.ceil(c.targetLeg * 0.5)) {
              dropBays.add(bayId);
              autoSkippedDeep.push({ bay: bayId, theme: labelTheme(c.th), reason: `收益偏低（传说 ×${r.legend}/${c.targetLeg}）` });
            }
          }
          if (dropBays.size && visibleBays.length - dropBays.size > 0) {
            visibleBays = visibleBays.filter((b) => !dropBays.has(b.bay));
          }
        }
      }
    }

    // 0-B. 多空闲栏位自动择优排序：同时有多个空闲洞时，快速探测每个空闲洞打第 1..F 趟的收益，
    // 穷举 F! 种出发顺位（F <= 4 最多 24 种），把最容易吃满至尊/传说的空闲洞自动排到最前面先出发！
    const freeCount = visibleBays.filter((b) => outEnd(b) === 0).length;
    if (freeCount >= 2) {
      const freeSlice = visibleBays.slice(0, freeCount);
      const distinctThemes = new Set(freeSlice.map((b) => b.next));
      if (distinctThemes.size >= 2) {
        const probeTasks = [];
        const probeBest = Array.from({ length: freeCount }, () => new Array(freeCount).fill(0));
        for (let bi = 0; bi < freeCount; bi++) {
          const th = freeSlice[bi].next;
          const { seedTeams } = buildSeedTeams(pool, th, { cands: 10, seeds: 1 }, false);
          if (!seedTeams.length) continue;
          const mons = [...seedTeams[0]].sort((a, b) => b.power - a.power).map((p) => p.mon);
          for (let slot = 0; slot < freeCount; slot++) {
            const runN = baseRunN + slot;
            for (const s of searchStartsOf(slot)) {
              probeTasks.push({ bi, slot, mons, th, start: s, runN });
            }
          }
        }
        if (probeTasks.length) {
          job.total = probeTasks.length + visibleBays.length * 60;
          const probeRes = await ugRunPool(probeTasks, (t) => ugSimExact(t.mons, t.th, t.start, t.runN, job), job);
          for (let i = 0; i < probeTasks.length; i++) {
            const t = probeTasks[i], r = probeRes[i];
            if (!r) continue;
            const sc = scoreOpt(r);
            if (sc > probeBest[t.bi][t.slot]) probeBest[t.bi][t.slot] = sc;
          }
          let bestPerm = null, bestTotal = -1;
          const usedIdx = new Array(freeCount).fill(false);
          const curPerm = [];
          const dfsPerm = (slot, acc) => {
            if (slot === freeCount) {
              if (acc > bestTotal) { bestTotal = acc; bestPerm = [...curPerm]; }
              return;
            }
            for (let bi = 0; bi < freeCount; bi++) {
              if (usedIdx[bi]) continue;
              usedIdx[bi] = true;
              curPerm.push(bi);
              dfsPerm(slot + 1, acc + probeBest[bi][slot]);
              curPerm.pop();
              usedIdx[bi] = false;
            }
          };
          dfsPerm(0, 0);
          if (bestPerm) {
            for (let slot = 0; slot < freeCount; slot++) visibleBays[slot] = freeSlice[bestPerm[slot]];
          }
        }
      }
    }

    // 1. 构建「全日趟次表」：已择优排序的可见栏位 + 今日剩余的未来虚拟趟次（仅对含至尊的未来趟次做实体强队预留）
    const visThemes = new Set(visibleBays.map((b) => b.next));
    const futureThemePool = [...allowedThemes.filter((k) => !visThemes.has(k)), ...allowedThemes];
    const dayTrips = [];
    for (let i = 0; i < visibleBays.length; i++) {
      const t = xray.trips[i];
      dayTrips.push({
        stepIdx: i,
        bay: visibleBays[i].bay,
        th: visibleBays[i].next,
        runN: baseRunN + i,
        future: false,
        maxSup: t?.supreme || 0,
        maxSupFloor: t?.supremeFloors?.length ? Math.max(...t.supremeFloors) : 0,
        maxLeg: t?.legend || 0,
      });
    }
    for (let i = visibleBays.length; i < maxToday; i++) {
      const t = xray.trips[i];
      if (!t || (!ten && !(t.supreme > 0))) continue;
      const th = futureThemePool.length ? futureThemePool[(i - visibleBays.length) % futureThemePool.length] : allowedThemes[0];
      if (!th) continue;
      dayTrips.push({
        stepIdx: i,
        bay: null,
        th,
        runN: baseRunN + i,
        future: true,
        maxSup: t.supreme,
        maxSupFloor: t.supremeFloors?.length ? Math.max(...t.supremeFloors) : 0,
        maxLeg: t.legend || 0,
      });
    }

    const estLent = (cfg) => lentPool.length ? cfg.lentSeeds + cfg.rounds * 3 * cfg.lentSwaps : 0;
    const estVis = (LVis.seeds + LVis.rounds * 3 * LVis.swaps + estLent(LVis)) * 2 + starts.length;
    const estFut = (LFut.seeds + LFut.rounds * 3 * LFut.swaps + estLent(LFut)) * 2;
    // 十次排班还要按主题找队、逐一核对各趟的候选队伍，一并估进进度
    const estTrips = (trips) => trips.reduce((acc, tr) => acc + (tr.future ? estFut : estVis), 0) + dayTrips.length * (ten ? 90 : 4);
    job.total = job.done + estTrips(dayTrips) + (ten ? dayTrips.filter((tr) => tr.maxSup > 0).length * 160 : 0);

    // 2. 分层优先级排序：
    //    Tier 0: 当前可见的含至尊栏位（马上要出发的至尊洞绝不被未知主题的未来虚拟趟次抢走主力）
    //    Tier 1: 未来虚拟含至尊趟次（用剩余主力为后续至尊趟次做预留）
    //    Tier 2: 当前可见的无至尊栏位（用剩余二队/三队打，不浪费主力）
    const allocTier = (tr) => tr.maxSup > 0 ? (tr.future ? 1 : 0) : (tr.future ? 3 : 2);
    const allocOrder = [...dayTrips].sort((a, b) =>
      (allocTier(a) - allocTier(b))
      || (b.maxSup - a.maxSup)
      || (b.maxSupFloor - a.maxSupFloor)
      || (b.maxLeg - a.maxLeg)
      || (a.stepIdx - b.stepIdx)
    );

    const taken = new Set();
    const lentTaken = new Map();
    const lentOk = (mon) => !mon.lent || (lentTaken.get(mon.lent.from) || 0) < lentLeft(mon);
    const assigned = new Map();
    const jointCandidates = new Map();

    // 今天剩下的人手还能不能让后面每趟都凑齐三只：每趟最多借一只，还受每位好友的次数限制
    const enoughOwn = (rest, ownLeft) => {
      const byFriend = new Map();
      for (const { mon } of lentPool) if (!taken.has(mon.uid)) byFriend.set(mon.lent.from, (byFriend.get(mon.lent.from) || 0) + 1);
      let lentLeftOver = 0;
      for (const [from, count] of byFriend) lentLeftOver += Math.min(count, Math.max(0, lentRoom.get(from) - (lentTaken.get(from) || 0)));
      return ownLeft >= 3 * rest - Math.min(rest, lentLeftOver);
    };

    // 归来后抽到哪个主题事先不知道：有至尊的趟次按每个主题各找一遍，记下打得到至尊的队伍
    const findThemed = async () => {
      const shown = new Set(ugBays(st).map((b) => b.next));
      const cases = [];
      for (const trip of dayTrips) {
        const options = (xray.trips[trip.stepIdx]?.byStart || []).filter((o) => o.supreme > 0)
          .map((o) => ({ start: o.start, first: Math.min(...o.supremeFloors), best: Infinity }))
          .sort((a, b) => a.first - b.first || b.start - a.start).slice(0, 3);
        // 第一趟只能用现在就摆着的主题
        const themes = options.length ? allowedThemes.filter((th) => trip.stepIdx || shown.has(th)) : [];
        for (const th of themes) {
          const { seedTeams, swapOrder } = buildSeedTeams(pool, th, { cands: 12, seeds: 27, lentSeeds: 6 }, false);
          cases.push({ trip, th, options, seedTeams, swapOrder, tried: new Set(), hits: 0, short: Infinity, top: null });
        }
      }
      const found = new Map();
      const run = async (margin, pick) => {
        const tasks = cases.flatMap((c) => {
          const near = c.options.filter((o) => margin == null || o.best <= margin);
          return !near.length ? [] : pick(c).filter((ps) => ugCanGo(ps) && !c.tried.has(keyOf(ps))).flatMap((ps) => {
            c.tried.add(keyOf(ps));
            const mons = [...ps].sort((a, b) => b.power - a.power).map((p) => p.mon);
            return near.map((option) => ({ c, ps, mons, option }));
          });
        });
        if (!tasks.length) return;
        job.total = Math.max(job.total, job.done + tasks.length);
        const results = await ugRunPool(tasks, ({ c, mons, option }) => ugSimExact(mons, c.th, option.start, c.trip.runN, job), job);
        for (const [index, { c, ps, mons, option }] of tasks.entries()) {
          const result = results[index];
          if (!result) continue;
          const short = option.first - result.depth;
          option.best = Math.min(option.best, short);
          if (short < c.short) { c.short = short; c.top = ps; }
          if (!result.passed || !(result.supreme > 0)) continue;
          c.hits++;
          const teams = found.get(c.trip) || new Map();
          const key = keyOf(ps);
          const hit = teams.get(key) || { key, ps, mons, powerSum: sum((p) => p.power)(ps), themes: new Set(), startOptions: [], bestOpt: null, starts: c.options.map((o) => o.start) };
          hit.themes.add(c.th);
          hit.startOptions.push(result);
          if (!hit.bestOpt || scoreOpt(result) > scoreOpt(hit.bestOpt)) hit.bestOpt = result;
          teams.set(key, hit);
          found.set(c.trip, teams);
        }
      };
      // 先用最强的几队试探，离至尊层太远的主题和起步层不再继续找
      await run(null, (c) => c.seedTeams.slice(0, 3));
      await run(60, (c) => c.seedTeams.slice(3));
      await run(40, (c) => c.hits ? [] : [0, 1, 2].flatMap((slot) => c.swapOrder.filter((p) => !c.top.includes(p)).slice(0, 8)
        .map((p) => c.top.map((q, index) => (index === slot ? p : q)))));
      // 已经摆着的主题比以后才抽的可靠；同样可靠时用战力低的队
      const worth = (hit) => [...hit.themes].reduce((n, th) => n + (shown.has(th) ? 3 : 1), 0);
      return new Map([...found].map(([trip, teams]) => [trip, [...teams.values()].sort((a, b) => worth(b) - worth(a) || b.bestOpt.supreme - a.bestOpt.supreme || a.powerSum - b.powerSum)]));
    };
    // 给有至尊的趟次先各留一支互不重人的队伍：先求留住的趟数最多
    const reserveThemed = (found) => {
      const trips = [...found.keys()];
      let best = [], visits = 0;
      const walk = (index, picked, used) => {
        if (picked.length > best.length) best = [...picked];
        if (index === trips.length || picked.length + trips.length - index <= best.length || visits++ > 20000) return;
        for (const hit of found.get(trips[index])) {
          if (hit.mons.some((m) => used.has(m.uid))) continue;
          const lent = ugLentIn(hit.mons);
          if (lent && picked.filter((p) => ugLentIn(p.hit.mons)?.lent.from === lent.lent.from).length >= lentLeft(lent)) continue;
          walk(index + 1, [...picked, { trip: trips[index], hit }], new Set([...used, ...hit.mons.map((m) => m.uid)]));
        }
        walk(index + 1, picked, used);
      };
      walk(0, [], new Set());
      return new Map(best.map(({ trip, hit }) => [trip, hit]));
    };
    const themed = ten ? await findThemed() : new Map();
    const reserved = reserveThemed(themed);
    if (ten) ugMark(job, '预留至尊队伍', () => ({
      trips: dayTrips.map((tr) => ({ runN: tr.runN, th: tr.th, supreme: tr.maxSup, floors: xray.trips[tr.stepIdx]?.supremeFloors, legend: tr.maxLeg,
        reserved: reserved.get(tr)?.key || null, found: (themed.get(tr) || []).length,
        hits: (themed.get(tr) || []).slice(0, 6).map((hit) => ({ team: hit.key, power: Math.round(hit.powerSum), themes: [...hit.themes], supreme: hit.bestOpt.supreme, depth: hit.bestOpt.depth })) })),
    }));
    const take = (mons) => {
      for (const m of mons) {
        taken.add(m.uid);
        if (m.lent) lentTaken.set(m.lent.from, (lentTaken.get(m.lent.from) || 0) + 1);
      }
    };
    for (const [trip, hit] of reserved) {
      take(hit.mons);
      assigned.set(trip, { ...hit, starts: null, searchStarts: hit.starts });
    }
    if (ten) job.total = job.done + estTrips(dayTrips.filter((tr) => !assigned.has(tr)));

    for (const [order, trip] of allocOrder.entries()) {
      if (job.stop) throw new Error('stopped');
      if (assigned.has(trip)) continue;
      const free = pool.filter((p) => !taken.has(p.mon.uid) && lentOk(p.mon));
      if (free.length < 3) continue;
      const cfg = trip.future ? LFut : LVis;
      const searchStarts = searchStartsOf(trip.stepIdx);
      const { swapOrder, seedTeams, lentOrder = [] } = buildSeedTeams(free, trip.th, cfg, trip.future);
      if (!seedTeams.length) continue;

      const evaluated = new Map();
      const evalTeams = async (teamList) => {
        const fresh = [];
        for (const ps of teamList) {
          const k = keyOf(ps);
          if (!evaluated.has(k)) {
            const entry = {
              key: k,
              ps,
              mons: [...ps].sort((a, b) => b.power - a.power).map((p) => p.mon),
              powerSum: ps.reduce((s, p) => s + p.power, 0),
              startOptions: [],
              bestOpt: null,
              bestScore: -1,
            };
            evaluated.set(k, entry);
            fresh.push(entry);
          }
        }
        if (fresh.length) {
          const tasks = [];
          for (const entry of fresh) for (const s of searchStarts) tasks.push({ entry, start: s });
          const results = await ugRunPool(tasks, ({ entry, start }) => ugSimExact(entry.mons, trip.th, start, trip.runN, job), job);
          for (let i = 0; i < tasks.length; i++) tasks[i].entry.startOptions.push(results[i]);
          for (const entry of fresh) {
            entry.startOptions.sort((a, b) => a.start - b.start);
            let bestOpt = entry.startOptions[0], bestScore = -1;
            for (const opt of entry.startOptions) {
              const sc = scoreOpt(opt);
              if (sc > bestScore) { bestScore = sc; bestOpt = opt; }
            }
            entry.bestOpt = bestOpt;
            entry.bestScore = bestScore;
          }
        }
        return teamList.map((ps) => evaluated.get(keyOf(ps))).filter(Boolean);
      };

      const initRes = await evalTeams(seedTeams);
      initRes.sort(compareEntry);
      let cur = initRes[0] || null;

      for (let r = 0; cur && r < cfg.rounds; r++) {
        const neighbors = [];
        const nSeen = new Set([cur.key]);
        for (let slot = 0; slot < 3; slot++) for (const [order, limit] of [[swapOrder, cfg.swaps], [lentOrder, cfg.lentSwaps]]) {
          let tried = 0;
          for (const p of order) {
            if (cur.ps.includes(p)) continue;
            const ps = cur.ps.map((q, j) => (j === slot ? p : q));
            if (!ugCanGo(ps)) continue;
            const k = keyOf(ps);
            if (nSeen.has(k)) continue;
            nSeen.add(k);
            neighbors.push(ps);
            if (++tried >= limit) break;
          }
        }
        if (!neighbors.length) break;
        const nRes = await evalTeams(neighbors);
        nRes.sort(compareEntry);
        const won = nRes[0];
        if (!won || compareEntry(won, cur) >= 0) break;
        cur = won;
      }
      // 自己的精灵不够排满后面的趟次时，这一趟改用借了助战的队伍，省下一只
      if (lentPool.length && cur && !ugLentIn(cur.mons) && !enoughOwn(allocOrder.slice(order + 1).filter((tr) => !assigned.has(tr)).length, free.filter((p) => !p.mon.lent).length - 3)) {
        cur = [...evaluated.values()].filter((entry) => entry.bestOpt?.passed && ugLentIn(entry.mons)).sort(compareEntry)[0] || cur;
      }

      if (ten) {
        const viable = [...evaluated.values()].filter(entry => entry.bestOpt?.passed);
        const byPower = [...viable].sort((a,b)=>a.powerSum-b.powerSum);
        const byReward = viable.sort(compareEntry);
        const different = byReward.find(entry => cur && entry.mons.every(mon => !cur.mons.some(m => m.uid === mon.uid)));
        const own = lentPool.length ? [byReward,byPower].map(list => list.find(entry => !ugLentIn(entry.mons))) : [];
        jointCandidates.set(trip.runN, [cur, byPower[0], different, ...own, ...byReward.slice(0,3)].filter(Boolean));
      }
      if (cur && cur.bestOpt) {
        take(cur.mons);
        assigned.set(trip, { ...cur, searchStarts });
      }
    }

    // 3. 全日重排（DayPass 精英对调优化）：把所有「可见栏位 ↔ 其他可见/未来预留强队」两两对调，
    // 在单次并发批次里核验对调后全天总至尊/传说收益是否更高，若更优则直接互换！
    const assignedTrips = dayTrips.filter((tr) => assigned.has(tr));
    if (!ten && assignedTrips.length >= 2) {
      const swapPairs = [];
      const swapTasks = [];
      for (let i = 0; i < assignedTrips.length; i++) {
        for (let j = i + 1; j < assignedTrips.length; j++) {
          const A = assignedTrips[i], B = assignedTrips[j];
          if (A.future && B.future) continue;
          const teamA = assigned.get(A), teamB = assigned.get(B);
          const pair = { A, B, optsAWithB: [], optsBWithA: [] };
          swapPairs.push(pair);
          for (const s of teamA.searchStarts) swapTasks.push({ pair, side: 'A', mons: teamB.mons, th: A.th, start: s, runN: A.runN });
          for (const s of teamB.searchStarts) swapTasks.push({ pair, side: 'B', mons: teamA.mons, th: B.th, start: s, runN: B.runN });
        }
      }
      if (swapTasks.length) {
        job.total = Math.max(job.total, job.done + swapTasks.length + visibleBays.length * starts.length);
        const swapRes = await ugRunPool(swapTasks, (t) => ugSimExact(t.mons, t.th, t.start, t.runN, job), job);
        for (let i = 0; i < swapTasks.length; i++) {
          const t = swapTasks[i];
          if (t.side === 'A') t.pair.optsAWithB.push(swapRes[i]);
          else t.pair.optsBWithA.push(swapRes[i]);
        }
        const bestOf = (opts) => opts.reduce((best, o) => (!best || scoreOpt(o) > scoreOpt(best) ? o : best), null);
        // 贪心采纳带来最高全日总收益提升的互换
        let bestGain = 0, winPair = null, winBestA = null, winBestB = null;
        for (const p of swapPairs) {
          const curA = assigned.get(p.A), curB = assigned.get(p.B);
          const newBestA = bestOf(p.optsAWithB), newBestB = bestOf(p.optsBWithA);
          if (!newBestA || !newBestB) continue;
          const beforeSum = curA.bestOpt.supreme * 1e6 + curA.bestOpt.legend * 1e3 + curB.bestOpt.supreme * 1e6 + curB.bestOpt.legend * 1e3;
          const afterSum = newBestA.supreme * 1e6 + newBestA.legend * 1e3 + newBestB.supreme * 1e6 + newBestB.legend * 1e3;
          const gain = afterSum - beforeSum;
          if (gain > bestGain) { bestGain = gain; winPair = p; winBestA = newBestA; winBestB = newBestB; }
        }
        if (winPair) {
          const oldA = assigned.get(winPair.A), oldB = assigned.get(winPair.B);
          assigned.set(winPair.A, {
            ...oldB,
            startOptions: winPair.optsAWithB.sort((a, b) => a.start - b.start),
            bestOpt: winBestA,
            bestScore: scoreOpt(winBestA),
            searchStarts: oldA.searchStarts,
          });
          assigned.set(winPair.B, {
            ...oldA,
            startOptions: winPair.optsBWithA.sort((a, b) => a.start - b.start),
            bestOpt: winBestB,
            bestScore: scoreOpt(winBestB),
            searchStarts: oldB.searchStarts,
          });
        }
      }
    }

    // 4. 为所有可见栏位补齐全部 6 个起步层的精确模拟结果，并按原始出发顺位输出（与顺序锁严格一致）
    const fillTasks = [];
    const visTrips = dayTrips.filter((tr) => !tr.future && assigned.has(tr));
    for (const tr of visTrips) {
      const cur = assigned.get(tr);
      const missing = starts.filter((s) => !cur.startOptions.some((o) => o.start === s));
      for (const s of missing) fillTasks.push({ tr, cur, start: s });
    }
    if (!ten && fillTasks.length) {
      job.total = Math.max(job.total, job.done + fillTasks.length);
      const extra = await ugRunPool(fillTasks, ({ tr, cur, start }) => ugSimExact(cur.mons, tr.th, start, tr.runN, job), job);
      for (let i = 0; i < fillTasks.length; i++) fillTasks[i].cur.startOptions.push(extra[i]);
      for (const tr of visTrips) {
        const cur = assigned.get(tr);
        cur.startOptions.sort((a, b) => a.start - b.start);
        let bestOpt = cur.startOptions[0], bestScore = -1;
        for (const opt of cur.startOptions) {
          const sc = scoreOpt(opt);
          if (sc > bestScore) { bestScore = sc; bestOpt = opt; }
        }
        cur.bestOpt = bestOpt;
        cur.bestScore = bestScore;
      }
    }

    const steps = visTrips.map((tr) => {
      const cur = assigned.get(tr);
      return {
        bay: tr.bay,
        th: tr.th,
        k: 0,
        trip: tr.runN,
        mons: cur.mons,
        start: cur.bestOpt.start,
        floors: cur.bestOpt.depth,
        at: [cur.bestOpt.depth],
        startOptions: cur.startOptions,
      };
    });

    if (ten) {
      const visibleSteps = new Map(steps.map(step => [step.bay, step]));
      const shared = [...assigned.values()].sort((a,b)=>a.powerSum-b.powerSum);
      const sharedTeams = [shared[0], shared[1], shared.at(-1), shared.at(-2)].filter(Boolean);
      // 保底路线：一趟一队、互不重复。趟次要按顺序出发，缺队时从最后几趟往前补，免得中间断开
      const baseTeams = new Map();
      const inOrder = [...dayTrips].sort((a, b) => a.stepIdx - b.stepIdx);
      const queue = inOrder.filter(tr => assigned.has(tr));
      for (const tr of inOrder) {
        if (!queue.length) break;
        const from = assigned.has(tr) ? queue.indexOf(tr) : queue.length - 1;
        if (from >= 0) baseTeams.set(tr.runN, assigned.get(queue.splice(from, 1)[0]));
      }
      // 每个主题最省的一支，加一支和它不重人的，免得几趟抢同一只精灵
      const themedPicks = tr => {
        const hits = themed.get(tr) || [];
        return allowedThemes.flatMap(th => {
          const list = hits.filter(hit => hit.themes.has(th)).sort((a, b) => b.bestOpt.supreme - a.bestOpt.supreme || a.powerSum - b.powerSum);
          return [list[0], list.find(hit => !hit.ps.some(p => list[0].ps.includes(p)))].filter(Boolean);
        });
      };
      // 当天重新计算时，上一份方案里还没派的队伍也列为候选，免得这次没搜到，重算反而变差
      const planned = new Map(), byUid = new Map(pool.map(p => [p.mon.uid, p]));
      if (ugResults.ten?.day === st.day) for (const action of ugResults.ten.plan?.schedules?.scenarios?.[0]?.actions || []) {
        if (action.kind !== 'send') continue;
        const ps = String(action.teamKey).split('|').map(uid => byUid.get(uid));
        if (ps.length !== 3 || !ps.every(Boolean) || !ugCanGo(ps)) continue;
        planned.set(action.runN, { ps, powerSum: sum(p => p.power)(ps), mons: [...ps].sort((a, b) => b.power - a.power).map(p => p.mon) });
      }
      out.candidates = new Map(dayTrips.map(tr => {
        const base = baseTeams.get(tr.runN);
        const entries = [assigned.get(tr), base, ...(jointCandidates.get(tr.runN)||[]), ...sharedTeams].filter(Boolean);
        const unique = new Map(entries.map(entry => [keyOf(entry.ps), entry]));
        const listed = [...unique].slice(0,lentPool.length?10:8);
        for (const entry of themedPicks(tr)) if (!listed.some(([key]) => key === entry.key)) listed.push([entry.key, entry]);
        // 按主题找来的队伍只试了部分主题和起步层，同一支队以完整的为准
        const kept = planned.get(tr.runN);
        if (kept) {
          const key = keyOf(kept.ps), at = listed.findIndex(([other, entry]) => other === key && entry.starts);
          if (at >= 0) listed[at] = [key, kept];
          else if (!listed.some(([other]) => other === key)) listed.push([key, kept]);
        }
        return [tr.runN,listed.map(([key,entry])=>({key,mons:entry.mons,power:entry.powerSum,base:!!base&&key===keyOf(base.ps),starts:entry.starts}))];
      }));
      ugMark(job, '候选队伍', () => ({ pool: pool.length, lent: lentPool.length, trips: [...out.candidates].map(([runN, list]) => ({ runN, teams: list.map((t) => [t.key, Math.round(t.power), t.starts || 0, t.base ? 1 : 0]) })) }));
      out.plan = { ten: true, autoSkippedDeep, steps: dayTrips.map(tr => {
        const cur = assigned.get(tr);
        const known = !tr.future && visibleSteps.get(tr.bay);
        return {
          bay: tr.bay, th: tr.th, runN: tr.runN, tripNum: st.sent + tr.stepIdx + 1,
          verified: !!known, mons: cur?.mons || null,
          start: cur?.bestOpt.start || starts[0], floors: cur?.bestOpt.depth || 0,
          at: cur ? [cur.bestOpt.depth] : [], startOptions: cur?.startOptions || [],
        };
      }) };
      return out;
    }

    const reservedTrips = dayTrips
      .filter((tr) => tr.future && assigned.has(tr))
      .sort((a, b) => a.stepIdx - b.stepIdx)
      .map((tr) => {
        const cur = assigned.get(tr);
        return {
          tripNum: tr.stepIdx + 1,
          mons: safeTeam(cur.mons),
          supreme: cur.bestOpt?.supreme || 0,
          legend: cur.bestOpt?.legend || 0,
        };
      });

    out.plan = {
      steps,
      autoSkippedDeep,
      reserveInfo: reservedTrips.length
        ? {
            futureTrips: reservedTrips.map((r) => r.tripNum),
            reservedCount: reservedTrips.reduce((acc, r) => acc + r.mons.length, 0),
            mons: reservedTrips.flatMap((r) => r.mons),
            trips: reservedTrips,
          }
        : null,
    };
    return out;
  }
  async function ugFindTeams(st, job, show = () => {}) {
    if (job.mode === 'plan') return ugPlanLocal(st, job);
    const planning = job.mode === 'plan';
    const {scope}=job;
    const P = ugPresetOf(scope.fastMode);
    job.preset = P;
    const bays = planning ? ugBays(st).filter(b => b.next && ugAllowedTheme(b.next, scope.excludeDeep)) : [];
    const themes = st.C.THEMES.map(x => x.key).filter(key => ugAllowedTheme(key, scope.excludeDeep)
      && (!planning || bays.some(b => b.next === key)));
    const pool = ugPool(st), starts = (scope.start150 ? [UG_FIXED_START] : ugStarts(st)).filter(s => s <= ugScanDepthOf(scope.scanDepth));
    const out = { day: st.day, ids: st.slots.map(ugSlotId).filter(Boolean), pool: pool.length, rows: [], plan: null, scope };
    if (pool.length < 3) return out;
    const one = ugOne(starts, P), per = 2 * one, seeds = ugSeeds(st.day, P.sure);
    job.total = themes.length * per + bays.length * one;
    await ugPrepareSandbox(job);
    job.memo = ugMemoOf(`${st.day}|${job.sky}`);
    const searches = new Map();
    for (const th of themes) {
      const from = job.done, { teams, pick, team } = await ugTunnel(th, pool, starts, seeds, job);
      out.rows.push({ th, teams });
      job.done = Math.max(job.done, from + per);
      if (planning) searches.set(th, { pick, team });
      else show(out);
    }
    if (planning) out.plan = await ugPlanBays(st, out.rows, searches, starts, job);
    return out;
  }
  // ---- What to send: a team for each bay's known tunnel ----
  // No expedition is known before it leaves (the server draws its seed then), so no run is worth more than another and
  // no bay waits: each bay free now sends now, each bay out sends once back, and the runs after go as bays come back,
  // to tunnels drawn as they leave. Each bay whose next tunnel is known sends that tunnel's first or second team, from
  // its start floor, or (free now, so it goes either way) the best three the others leave. A run the plan leaves still
  // goes later today from a bay come back with a team like most, so a team counts for what it brings on average beyond
  // what most of these teams bring (ugValue). The plan is the choice counting the most in all (of two alike, the one
  // bringing more) with no Pokémon going twice, every free bay going and at most UG_HOLD bays, and no more than the
  // runs left today.
  const UG_HOLD = 6;
  async function ugPlanBays(st, rows, searches, starts, job) {
    const K = Math.min(st.left, UG_HOLD), teamsOf = (th) => rows.find((r) => r.th === th)?.teams || [];
    const out = (b) => (b.slot && !b.prog?.done ? +b.slot.end || 0 : 0);
    const bays = ugBays(st).filter(b => searches.has(b.next)).sort((a, b) => out(a) - out(b) || a.bay - b.bay)
      .map((b) => ({ bay: b.bay, th: b.next, free: !out(b), teams: teamsOf(b.next) }));
    if (!K || !bays.length) return null;
    // What a team like most of these brings: the lower middle of what they bring
    const vs = bays.flatMap((b) => b.teams.map((t) => t.value)).sort((a, b) => a - b), usual = vs.length ? vs[(vs.length - 1) >> 1] : 0;
    const taken = new Set(), picks = [];
    let best = null;
    const keep = (score, sum) => { if (!best || score > best.score + 0.5 || (score > best.score - 0.5 && sum > best.sum)) best = { score, sum, picks: [...picks] }; };
    // In turn: the bays free now (each goes), then the bays out (each may wait)
    const walk = (i, score, sum) => {
      if (i === bays.length) return keep(score, sum);
      const b = bays[i], full = picks.length >= K;
      if (!b.free || full) walk(i + 1, score, sum);
      if (full) return;
      if (b.free) { picks.push({ i, k: null, value: 0 }); walk(i + 1, score, sum); picks.pop(); }
      for (const [k, team] of b.teams.entries()) {
        const uids = team.mons.map((m) => m.uid);
        if (uids.some((u) => taken.has(u))) continue;
        uids.forEach((u) => taken.add(u)); picks.push({ i, k, value: team.value, start: team.start, floors: team.floors, at: team.at, startOptions: team.startOptions || [] });
        walk(i + 1, score + team.value - usual, sum + team.value);
        picks.pop(); uids.forEach((u) => taken.delete(u));
      }
    };
    walk(0, 0, 0);
    // Then each pick but a tunnel's first team (which stays: it is the deepest three of all, and no other pick takes its
    // Pokémon) sends the three going deepest in its tunnel of the Pokémon the other picks leave, from the start floor
    // bringing the most, when they bring more than the team picked (a free bay picked with none, always). They choose in
    // turn. Compare the bay order and its reverse to give both ends first choice, then keep the better plan.
    // The same tunnel and set of unavailable Pokémon are searched only once.
    const chosen = best?.picks || [], one = ugOne(starts, job.preset), redo = chosen.filter((x) => x.k !== 0);
    const key = (ms) => ms.map((m) => m.uid).sort().join('|'), found = new Map();
    const find = (th, taken) => {
      const id = `${th}|${[...taken].sort().join(',')}`;
      if (!found.has(id)) found.set(id, (async () => { const s = searches.get(th), got = await s?.pick(taken); return got ? s.team(got) : null; })());
      return found.get(id);
    };
    const turns = job.preset.twoWayRedo && redo.length > 1 ? [redo, [...redo].reverse()] : redo.length ? [redo] : [];
    let sent = null;
    for (const [n, turn] of turns.entries()) {
      const alt = new Map(chosen.map((x) => [x, { ...x }]));
      const uidsOf = (x) => { const y = alt.get(x); return (y.k == null ? y.rest || [] : bays[y.i].teams[y.k].mons).map((m) => m.uid); };
      for (const [j, x] of turn.entries()) {
        job.total = job.done + ((turns.length - n) * turn.length - j) * one;
        const y = alt.get(x), b = bays[x.i], top = await find(b.th, new Set(chosen.filter((z) => z !== x).flatMap(uidsOf)));
        if (!top || (y.k != null && y.value >= top.value)) continue;
        // Those three may be a team of its tunnel after all, named so
        const k = b.teams.findIndex((t) => key(t.mons) === key(top.mons));
        Object.assign(y, { value: top.value, start: top.start, floors: top.floors, at: top.at, startOptions: top.startOptions || [] }, k >= 0 ? { k, rest: null } : { k: null, rest: top.mons });
      }
      const sum = redo.reduce((s, x) => s + alt.get(x).value, 0);
      if (!sent || sum > sent.sum) sent = { sum, alt };
    }
    if (sent) for (const x of chosen) Object.assign(x, sent.alt.get(x));
    // Free bays first, then those out in the order they come back
    const baseRunN = Number.isInteger(st.U?.n) && st.U.n >= 0 ? st.U.n : 0;
    const allUnlockedStarts = ugStarts(st).filter(s => s <= ugScanDepthOf(job.scope.scanDepth));
    const steps = chosen.map((x) => {
      const b = bays[x.i];
      const mons = x.k == null ? x.rest || null : b.teams[x.k].mons;
      const startOptions = x.startOptions || (x.k != null ? b.teams[x.k]?.startOptions || [] : []);
      return { bay: b.bay, th: b.th, k: x.k, mons, start: x.start || starts[0], floors: x.floors || 0, at: x.at || [], startOptions };
    });
    if (!job.scope.start150 && steps.length) {
      const tasks = [];
      for (const [stepIdx, step] of steps.entries()) {
        if (!step.mons || step.mons.length !== 3) continue;
        const runN = String(baseRunN + stepIdx);
        for (const s of allUnlockedStarts) tasks.push({ step, start: s, runN });
      }
      const depthCap = ugDepthCapOf(job.scope);
      const simOneLocal = async ({ step, start: s, runN }) => {
        if (job.useSandbox) {
          const res = await ugSbCall('pc-ch:m', { uids: step.mons.map((m) => m.uid), themeKey: step.th, start: s, seed: runN, withLoot: true, depthCap }, 20000);
          if (res?.ok && Number.isFinite(res.floors)) {
            let depth = Math.max(0, Math.floor(res.floors));
            if (depthCap > 0) depth = Math.min(depth, depthCap);
            return { start: s, depth, passed: depth >= s, supreme: Math.max(0, Math.floor(+res.supreme || 0)), legend: Math.max(0, Math.floor(+res.legend || 0)) };
          }
        }
        if (typeof NS.Underground?.simulate === 'function') {
          try {
            const sim = await NS.Underground.simulate(step.mons, ugTheme(step.th), s, runN);
            let depth = Math.max(0, Math.floor(Number(sim?.floors) || 0));
            if (depthCap > 0) depth = Math.min(depth, depthCap);
            const tally = ugTally(Array.isArray(sim?.loot) ? sim.loot.slice(0, depth) : [], depth);
            return { start: s, depth, passed: depth >= s, supreme: Math.max(0, Math.floor(Number(tally.geodes?.[4]) || 0)), legend: Math.max(0, Math.floor(Number(tally.geodes?.[3]) || 0)) };
          } catch {}
        }
        return null;
      };
      const results = await ugRunPool(tasks, simOneLocal, job);
      const byStep = new Map();
      for (let i = 0; i < tasks.length; i++) {
        const r = results[i];
        if (!r) continue;
        const list = byStep.get(tasks[i].step) || [];
        list.push(r);
        byStep.set(tasks[i].step, list);
      }
      for (const [step, list] of byStep.entries()) {
        list.sort((a, b) => a.start - b.start);
        step.startOptions = list;
      }
    }
    return { steps };
  }
  // The plan's bays still to send, at most as many as the runs left today. A bay leaves the plan once it has gone since
  // the plan was worked out (it holds an expedition it did not hold then, or its next tunnel is not the one planned);
  // since says an expedition has left since, and so a bay has drawn a tunnel the plan does not know.
  function ugLive(st, best = ugResults.plan) {
    const out = { steps: [], by: new Map(), more: 0, since: false }, plan = best?.plan;
    if (!plan || best.day !== st.day) return out;
    if (plan.ten) {
      const runN = Number.isInteger(st.U.n) ? st.U.n : 0;
      out.steps = plan.steps.filter(step => step.runN >= runN).slice(0, st.left);
      const current = out.steps[0];
      if (current?.runN === runN && current.verified) out.by.set(current.bay, current);
      out.more = Math.max(0, st.left - out.steps.length);
      return out;
    }
    const had = new Set(best.ids || []), next = new Map(ugBays(st).map((b) => [b.bay, b.next]));
    out.since = st.slots.some((s) => !had.has(ugSlotId(s)));
    const gone = (x) => next.get(x.bay) !== x.th || st.slots.some((s) => s.bay === x.bay && !had.has(ugSlotId(s)));
    for (const x of plan.steps) {
      if (out.steps.length >= st.left || gone(x)) continue;
      out.steps.push(x);
      out.by.set(x.bay, x);
    }
    out.more = Math.max(0, st.left - out.steps.length);
    return out;
  }
  // The plan's bays still to send, by bay
  // Whether a bay's three can still go together: in the PC, not gone today or on a Candy Factory run, allowed in
  // Sinnoh, kept apart by nothing (any three the plan leaves always can)
  // showLent: 只用于界面，借来的队员先按计划里的记录算可用，点应用时再核对
  function ugStepOk(st, x, showLent = false) {
    if (!x.mons) return true;
    const G = NS.Game, candy = ugCandy(), mons = x.mons.map((m) => (m.lent && showLent ? m : G.getMon(m.uid)));
    const allowed = (m) => {
      if (m.lent) return showLent || !ugLentWhy(st, m);
      try { return G.can(m, 'region', 'sinnoh') == null; } catch { return false; }
    };
    return !mons.some((m) => !m || (!m.lent && st.used[m.uid]) || candy.has(m.uid) || !allowed(m)) && ugCanGo(mons.map((mon) => ({ mon })));
  }
  // The plan's bays that send now: each free now (or back) whose three can still go, whatever the others do
  const ugGoNow = (st, bays, live, showLent = false) => live.steps.filter((x) => {
    const b = bays.find((y) => y.bay === x.bay);
    if (Number.isInteger(x.runN)) return !!b && !b.slot && b.next === x.th && live.by.get(x.bay) === x && !!x.mons && ugStepOk(st, x, showLent);
    return !!b && !(b.slot && !b.prog?.done) && ugStepOk(st, x, showLent);
  });
  // ---- Apply: a bay's planned team put in it, as the Underground screen's team picker does; never sent ----
  // A bay's team lives in the save (S.eventTeams['under:<bay>']), a Pokémon in one bay's team at most. Only Apply goes
  // through Game.eventTeam, which makes the team in the save when missing; anything shown reads S.eventTeams. Its start
  // floor lives in that screen, which reads pc-ug-from as the game loads and keeps it in hand: so it is picked through
  // the screen's own start-floor picker, at once while the screen is on the page, else once it is (ugFromSync).
  const ugTeamKey = (bay) => `under:${bay}`;
  // A bay's team as the save holds it, read only
  const ugTeamOf = (bay) => { const team = NS.Game.S.eventTeams?.[ugTeamKey(bay)]; return Array.isArray(team) ? team : []; };
  // The start floor the game sends a bay from: the screen's pick for it, as saved, while still open to you
  function ugFromOf(st, bay) {
    let from = 1;
    try { from = +JSON.parse(localStorage.getItem('pc-ug-from'))?.[bay] || 1; } catch {}
    return ugStarts(st).includes(from) ? from : 1;
  }
  // Whether a bay's team is a step's three, in any order
  function ugHolds(x) {
    const team = ugTeamOf(x.bay);
    return team.length === x.mons.length && x.mons.every((m) => team.includes(m.uid));
  }
  // Start floors Apply could not pick yet, by bay (the Underground screen was not on the page): each is picked once, as
  // the screen shows, so a floor picked there after stays
  const ugFromWant = new Map();
  // Picks a bay's start floor through the screen's own picker, which saves it and draws the screen again (a floor it
  // does not offer is left); false while the screen is not on the page
  function ugPickFrom(st, bay, start) {
    const pick = document.querySelector(`#ug-root select[data-ug-from="${bay}"]`);
    if (ugFromOf(st, bay) === start) return true;
    if (!pick || ![...pick.options].some(o => +o.value === start)) return false;
    pick.value = String(start);
    pick.dispatchEvent(new Event('change', { bubbles: true }));
    return ugFromOf(st, bay) === start;
  }
  // Puts a bay's planned team in it when the bay is free or back and its three can still go together
  function ugApply(bay, scope, customStart, expectedRunN) {
    const saved = scope.ten ? ugResults.ten : ugResults.plan;
    const best = ugMatches(saved,scope) ? saved : null;
    const G = NS.Game, st = ugState(), live = st && ugLive(st,best), x = live?.by.get(bay);
    const b = x?.mons && ugBays(st).find((y) => y.bay === x.bay);
    if (best?.plan?.ten && x?.runN !== expectedRunN) return false;
    const allowedStarts = st ? ugStarts(st) : [];
    const targetStart = Number.isInteger(customStart) && allowedStarts.includes(customStart) ? customStart : x?.start;
    if (!b || !allowedStarts.includes(targetStart) || !ugGoNow(st, [b], {steps:[x],by:live.by}).includes(x)) return false;
    x.start = targetStart;
    const uids = x.mons.map((m) => m.uid);
    for (const y of ugBays(st)) {
      const team = y.bay === x.bay ? null : G.S.eventTeams?.[ugTeamKey(y.bay)];
      if (Array.isArray(team)) for (let i = team.length - 1; i >= 0; i--) if (uids.includes(team[i])) team.splice(i, 1);
    }
    const team = G.eventTeam(ugTeamKey(x.bay));
    team.splice(0, team.length, ...uids);
    G.save();
    if (best?.plan?.ten) ugSavePlan(owner,best);
    // Its start floor: now on the Underground screen, else once that is on the page
    ugFromWant.delete(x.bay);
    if (!ugPickFrom(st, x.bay, targetStart) && ugFromOf(st, x.bay) !== targetStart) ugFromWant.set(x.bay, targetStart);
    try { NS.App.refresh(); } catch {}
    return true;
  }
  // Each start floor Apply left to pick, as the Underground screen shows (on each look); dropped once its bay is out,
  // holds another team or is planned from another floor
  function ugFromSync() {
    if (!ugFromWant.size) return;
    const st = ugState(), live = st && ugLive(st), ten = st && ugLive(st,ugResults.ten);
    for (const [bay, start] of [...ugFromWant]) {
      const tenStep = ten?.by.get(bay);
      const x = tenStep && ugHolds(tenStep) ? tenStep : live?.by.get(bay), b = x?.mons && ugBays(st).find((y) => y.bay === bay);
      if (!b || (Number.isInteger(x.runN) ? b.slot || b.next !== x.th : b.slot && !b.prog?.done) ||
          x.start !== start || !ugHolds(x) || ugPickFrom(st, bay, start)) ugFromWant.delete(bay);
    }
  }
  // ---- Mining record: every expedition by the game day it left on, and each team's deepest ----
  // An expedition counts once it is over (back, or recalled), by its id, with the floors the game credits it as it is
  // collected (ugSettled). It is kept as a run under the game day it left on (Underground.dayKey: days turn at midnight
  // Paris time, as the day's expeditions do) with its Pokémon, floors, tunnel, start floor and time, the last
  // UG_LOG_RUNS of them; and its Pokémon as a team (by their uids, in any order, for this trainer) keep that team's
  // deepest floor, with the tunnel, start floor and day of that run, and how many times the team went. Collecting takes
  // it out of its bay, so it is read on each look and once more just before the game's Collect button acts. A record
  // from before runs were kept starts them from each team's deepest run.
  const UG_LOG_TEAMS = 40, UG_LOG_SEEN = 50, UG_LOG_RUNS = 300;
  // The game day of a time, '' while the game cannot tell
  const ugDayOf = (ms) => { try { const d = NS.Underground.dayKey(ms); return typeof d === 'string' ? d : ''; } catch { return ''; } };
  function ugLogOf(v) {
    const ok = !!v && typeof v === 'object' && Array.isArray(v.teams) && Array.isArray(v.seen), int = (x, min) => Number.isInteger(x) && x >= min;
    const str = (x) => (typeof x === 'string' ? x : ''), monsOk = (ms) => Array.isArray(ms) && ms.length > 0 && ms.every((m) => m && int(m.id, 1));
    const mons = (ms) => ms.slice(0, 3).map((m) => ({ id: m.id, s: m.s === true })), from = (x) => (int(x, 1) ? x : 1), at = (x) => (Number.isFinite(x) ? x : 0);
    // The geodes a run brought, by tier as UG_GEODES counts them; none kept for a run recorded before they were
    const geodes = (g) => (Array.isArray(g) && g.length === UG_GEODES.length && g.every((n) => int(n, 0)) ? [...g] : null);
    const teams = ok ? v.teams.filter((e) => e && typeof e.k === 'string' && monsOk(e.mons) && int(e.best, 0) && int(e.runs, 1)) : [];
    const out = {
      teams: teams.slice(0, UG_LOG_TEAMS).map((e) => ({ k: e.k, who: str(e.who), mons: mons(e.mons), best: e.best, runs: e.runs, th: str(e.th), from: from(e.from), at: at(e.at) })),
      seen: ok ? v.seen.filter((x) => typeof x === 'string').slice(-UG_LOG_SEEN) : [],
    };
    // A run read before the game is up may have no day yet: ugLogDays asks again
    const runs = !ok ? [] : Array.isArray(v.runs) ? v.runs.filter((r) => r && typeof r.k === 'string' && monsOk(r.mons) && int(r.floors, 0))
      : out.teams.filter((e) => e.at > 0).sort((a, b) => a.at - b.at).map((e) => ({ d: ugDayOf(e.at), who: e.who, k: e.k, mons: e.mons, floors: e.best, th: e.th, from: e.from, at: e.at }));
    out.runs = runs.slice(-UG_LOG_RUNS).map((r) => ({ d: str(r.d), who: str(r.who), k: r.k, mons: mons(r.mons), floors: r.floors, th: str(r.th), from: from(r.from), at: at(r.at), g: geodes(r.g) }));
    return out;
  }
  let ugLog = ugLogOf(store.get('ugLog', null));
  // A trainer's runs by the game day they left on, the latest day first, each day's deepest first
  function ugLogDays(who) {
    const by = new Map();
    for (const r of ugLog.runs) {
      const d = r.who === who && (r.d || ugDayOf(r.at));
      if (d) by.set(d, [...(by.get(d) || []), r]);
    }
    return [...by].sort((a, b) => (a[0] < b[0] ? 1 : -1)).map(([d, runs]) => ({ d, runs: runs.sort((a, b) => b.floors - a.floors || a.at - b.at) }));
  }
  const ugSlotId = (s) => (s && (typeof s.id === 'string' || typeof s.id === 'number') ? String(s.id) : null);
  // How deep an expedition's result goes as Underground.collect checks it: its floors, within FLOORS and the floors it
  // has times for, cut at the first floor from its start one reached sooner after the one before than a wall allows
  function ugTop(s) {
    const C = UGC(), r = s.res, at = Array.isArray(r.at) ? r.at : [], from = Math.max(1, s.from || 1);
    const gap = Math.floor(C.FLOOR_EXTRA + (NS.Underground.wallMs(0, from) / C.WALL_SLOW[0]) * Math.min(...C.WALL_SLOW) / C.STEP_MS);
    let top = Math.max(0, Math.min(Math.floor(+r.floors || 0), C.FLOORS, at.length));
    for (let f = from; f <= top; f++) if (!(at[f - 1] - (f > from ? at[f - 2] : 0) >= gap)) { top = f - 1; break; }
    return top;
  }
  // The floors the game credits an expedition with as it is collected: those reached by the time it was back or
  // recalled (Underground.progress), within its checked result (ugTop). null while it is under way, for a void result
  // (the game hands the day's expedition back) and when one of its Pokémon is in the PC already (collecting gives
  // nothing then).
  function ugSettled(s) {
    const r = s?.res;
    if (!r || !Array.isArray(s.mons) || (!r.floors && r.steps > 2e5)) return null;
    const p = NS.Underground.progress(s);
    if (!p?.done || s.mons.some((m) => NS.Game.getMon(m?.uid))) return null;
    const floors = Math.min(p.floor, ugTop(s));
    return Number.isInteger(floors) && floors >= 0 ? floors : null;
  }
  // The fossils' next shiny. An expedition's fossils are revived as it is collected, in the order of its floors, each
  // taking the next number of the save's fossil count (Game.nextFossil, which counts as it reads: S.fossilN from 0).
  // fixedRoll('fossil', n) under the shiny rate of the fossil's region (Game.shinyRate: doubled once that region's
  // Pokédex is complete; no berry counts) makes it shiny, so which revival from now is the next shiny is known: for
  // each rate among the regions whose fossils can come (the loot pool's and those of the expeditions out), the highest
  // first. What the expeditions out bring back comes first, in the order they are collected: all the floors they get
  // to, those the game credits once back (none when collecting gives nothing: ugSettled).
  const FOSSIL_SCAN = 50000, fossilCache = new Map();
  function fossilShiny(st) {
    const G = NS.Game;
    if (typeof G.fixedRoll !== 'function') return null;
    const out = st.slots.flatMap((s) => {
      if (!s.res || !Array.isArray(s.res.loot)) return [];
      let floors = 0;
      try { floors = NS.Underground.progress(s)?.done ? ugSettled(s) ?? 0 : ugTop(s); } catch {}
      return s.res.loot.slice(0, floors).flat().filter((x) => x?.k === 'fossil');
    });
    let pool = [];
    try { pool = ugLootPool().items.filter((x) => x.kind === 'fossil').flatMap((x) => x.of); } catch {}
    const byRate = new Map();
    for (const reg of new Set([...pool, ...out].map((x) => x.reg))) { const r = shinyBase(reg); if (r > 0) byRate.set(r, [...(byRate.get(r) || []), reg]); }
    const n = Number.isFinite(G.S.fossilN) ? G.S.fossilN : 0, who = trainerKey();
    const groups = [...byRate].sort((a, b) => b[0] - a[0]).map(([rate, regs]) => {
      const key = `${who}|${n}|${rate}`;
      if (!fossilCache.has(key)) {
        let k = null;
        try { for (let i = 0; i < FOSSIL_SCAN; i++) if (G.fixedRoll('fossil', n + i) < rate) { k = i + 1; break; } } catch {}
        if (fossilCache.size > 30) fossilCache.clear();
        fossilCache.set(key, k);
      }
      return { rate, regs, k: fossilCache.get(key) };
    }).filter((x) => x.k);
    return groups.length ? { n, out: out.length, groups } : null;
  }
  // The geodes an expedition pays out as collecting it does (Underground.collect): those of the floors it is credited
  // with, and each plate of a kind you have already as a geode of its tier; Mega ones only while Mega Evolution is open
  function ugGeodesOf(s, floors) {
    const G = NS.Game, U = G.S.under || {}, sum = ugTally(Array.isArray(s.res?.loot) ? s.res.loot : [], floors), g = [...sum.geodes];
    for (const p of sum.plates) if (U.plates?.[p.type] || G.owns(NS.FORMS?.plateForm(p.type))) g[p.t]++;
    if (!ugMegaOpen()) g[4] = 0;
    return g;
  }
  function ugRecord() {
    const slots = NS?.Game?.S?.under?.slots;
    if (!Array.isArray(slots)) return;
    const over = [];
    for (const s of slots) {
      const id = ugSlotId(s);
      if (!id || ugLog.seen.includes(id)) continue;
      let floors = null;
      try { floors = ugSettled(s); } catch {}
      if (floors != null) over.push({ s, id, floors });
    }
    if (!over.length) return;
    ugLog = ugLogOf(store.get('ugLog', null));   // another tab may have written it since
    const who = trainerKey();
    let changed = false;
    for (const { s, id, floors } of over) {
      const mons = s.mons.filter((m) => m && m.uid != null && Number.isInteger(m.id) && m.id > 0).slice(0, 3);
      if (ugLog.seen.includes(id) || !mons.length) continue;
      const k = mons.map((m) => String(m.uid)).sort().join('|');
      let e = ugLog.teams.find((x) => x.k === k && x.who === who);
      if (!e) ugLog.teams.push((e = { k, who, mons: [], best: -1, runs: 0, th: '', from: 1, at: 0 }));
      e.mons = mons.map((m) => ({ id: m.id, s: !!m.shiny }));
      e.runs++;
      const run = { th: typeof s.theme === 'string' ? s.theme : '', from: Math.max(1, Math.floor(+s.from || 1)), at: Number.isFinite(+s.start) && +s.start > 0 ? +s.start : 0 };
      if (floors > e.best) Object.assign(e, { best: floors, ...run });
      let g = null;
      try { g = ugGeodesOf(s, floors); } catch {}
      ugLog.runs.push({ d: ugDayOf(run.at || undefined), who, k, mons: e.mons, floors, ...run, g });
      ugLog.seen.push(id);
      changed = true;
    }
    if (!changed) return;
    ugLog.teams.sort((a, b) => b.best - a.best);
    ugLog = { teams: ugLog.teams.slice(0, UG_LOG_TEAMS), seen: ugLog.seen.slice(-UG_LOG_SEEN), runs: ugLog.runs.slice(-UG_LOG_RUNS) };
    store.set('ugLog', ugLog);
  }

  const themeLabels={flooded:'水淹洞窟',volcanic:'火山洞窟',crystal:'晶石洞窟',dark:'幽暗洞窟',ancient:'古代洞窟',galleries:'矿坑通道'};
  const labelTheme=key=>{
    if(!key)return '待抽取';
    const name=ugTheme(key)?.name;
    const translated=name&&NS._t?.(name);
    return translated&&translated!==name?translated:themeLabels[key]||name||key;
  };
  const monInfo=mon=>({name:NS.Game.DEX?.[mon.id]?.name||'#'+mon.id,shiny:!!(mon.shiny??mon.s),level:mon.level,rank:mon.rank||0,
    ...(mon.lent?{lent:ugLentFriend(mon)}:{})});
  const itemInfo=id=>NS._t?.(NS.ITEM_NAMES?.[id]||id)||id;
  const nativeReady=()=>!!NS?.Game?.S?.trainer;
  const safeTeam=team=>(team||[]).map(monInfo);
  let owner='',notice='';
  const UG_SAVED_PLAN_KEY='spiderUgSavedPlanV1';
  const UG_SAVED_TEN_KEY='spiderUgSavedTenV1';
  function clearSavedSchedule(ten){
    const key=ten?UG_SAVED_TEN_KEY:UG_SAVED_PLAN_KEY;
    const stored=JSON.parse(localStorage.getItem(key)||'null');
    if(stored?.who===owner)localStorage.removeItem(key);
    ugResults[ten?'ten':'plan']=null;
    if(ugCompleted && !!ugCompleted.scope?.ten===ten)ugCompleted=null;
  }
  function exportSavedSchedule(ten){
    const key=ten?UG_SAVED_TEN_KEY:UG_SAVED_PLAN_KEY;
    const mem=ugResults[ten?'ten':'plan'];
    if(owner&&mem?.plan?.steps?.length){
      try{ugSavePlan(owner,mem);}catch{}
    }
    let raw=null;
    try{raw=JSON.parse(localStorage.getItem(key)||'null');}catch{}
    if(!raw&&mem?.plan){
      raw={
        who:owner||'',
        day:mem.day||'',
        savedAt:mem.savedAt||Date.now(),
        ids:Array.isArray(mem.ids)?mem.ids:[],
        pool:mem.pool||0,
        scope:mem.scope||{},
        lend:mem.lend||null,
        plan:{
          ten:mem.plan.ten===true||ten,
          schedules:mem.plan.schedules,
          steps:(mem.plan.steps||[]).map(s=>({
            bay:s.bay,th:s.th,k:s.k||0,trip:s.trip,runN:s.runN,tripNum:s.tripNum,verified:s.verified,
            uids:(s.mons||[]).map(m=>m.uid),lent:ugLentIn(s.mons),
            start:s.start,floors:s.floors,at:s.at||[],
            startOptions:s.startOptions||[]
          })),
          autoSkippedDeep:mem.plan.autoSkippedDeep||[],
          reserveInfo:mem.plan.reserveInfo||null
        }
      };
    }
    if(!raw){
      return {ok:false,error:'当前没有已保存的'+(ten?'十次排班':'空闲排班')+'方案，请先计算排班。'};
    }
    const pkg={format:'spider-ug-schedule-v1',kind:ten?'ten':'slots',exportedAt:Date.now(),payload:raw};
    return {ok:true,kind:pkg.kind,text:JSON.stringify(pkg)};
  }
  // 导入的方案按面板当前的选项保存，否则选项和导出时不同就不会显示
  function importSavedSchedule(ten,rawText,scope){
    if(!owner||!nativeReady())return {ok:false,error:'等待地下通道载入完成。'};
    let parsed=null;
    try{parsed=JSON.parse(String(rawText||'').trim());}catch{return {ok:false,error:'计划文本格式无效，请确认粘贴了完整的导出内容。'};}
    const pkg=parsed?.format==='spider-ug-schedule-v1'?parsed:(parsed?.plan?.steps?{kind:parsed.plan.ten?'ten':'slots',payload:parsed}:null);
    if(!pkg||!pkg.payload||!Array.isArray(pkg.payload.plan?.steps)||!pkg.payload.plan.steps.length){
      return {ok:false,error:'无法识别该计划文本，请使用本插件「导出」生成的文本。'};
    }
    const targetTen=pkg.kind==='ten'||pkg.payload.plan.ten===true;
    if(targetTen!==ten){
      return {ok:false,error:'这是「'+(targetTen?'十次排班':'空闲排班')+'」的计划，请切换到对应页签后再导入。'};
    }
    const hasLent=pkg.payload.plan.steps.some(step=>step?.lent)||(pkg.payload.plan.schedules?.scenarios||[]).some(item=>item?.actions?.some(action=>action?.lent));
    const payload={...pkg.payload,who:owner,savedAt:Number(pkg.payload.savedAt)||Date.now(),
      scope:{...pkg.payload.scope,...scope,ten:targetTen,hasLent}};
    const key=targetTen?UG_SAVED_TEN_KEY:UG_SAVED_PLAN_KEY;
    const prevRaw=localStorage.getItem(key);
    try{
      localStorage.setItem(key,JSON.stringify(payload));
      const loaded=ugLoadSavedPlan(owner,targetTen);
      if(!loaded){
        if(prevRaw==null)localStorage.removeItem(key);else localStorage.setItem(key,prevRaw);
        return {ok:false,error:'导入失败：该方案不是当前游戏日，或队伍中的宝可梦不在当前存档里。'};
      }
      ugResults[targetTen?'ten':'plan']=loaded;
      return {ok:true,kind:targetTen?'ten':'slots'};
    }catch(e){
      if(prevRaw==null)localStorage.removeItem(key);else localStorage.setItem(key,prevRaw);
      return {ok:false,error:'导入失败：'+String(e?.message||e)};
    }
  }
  function ugSavePlan(who,res){
    if(!who||!res?.plan?.steps?.length)return;
    try{
      const payload={
        who,
        day:res.day,
        savedAt:Date.now(),
        ids:Array.isArray(res.ids)?res.ids:[],
        pool:res.pool||0,
        scope:res.scope||{},
        lend:res.lend||null,
        plan:{
          ten:res.plan.ten===true,schedules:res.plan.schedules,
          steps:res.plan.steps.map(s=>({
            bay:s.bay,th:s.th,k:s.k||0,trip:s.trip,runN:s.runN,tripNum:s.tripNum,verified:s.verified,
            uids:(s.mons||[]).map(m=>m.uid),lent:ugLentIn(s.mons),
            start:s.start,floors:s.floors,at:s.at||[],
            startOptions:s.startOptions||[]
          })),
          autoSkippedDeep:res.plan.autoSkippedDeep||[],
          reserveInfo:res.plan.reserveInfo||null
        }
      };
      localStorage.setItem(res.plan.ten?UG_SAVED_TEN_KEY:UG_SAVED_PLAN_KEY,JSON.stringify(payload));
    }catch{}
  }
  function ugLoadSavedPlan(who,ten=false){
    if(!who||!nativeReady())return null;
    try{
      const raw=JSON.parse(localStorage.getItem(ten?UG_SAVED_TEN_KEY:UG_SAVED_PLAN_KEY)||'null');
      if(!raw||raw.who!==who||!Array.isArray(raw.plan?.steps)||!raw.plan.steps.length)return null;
      const st=ugState();
      if(!st||raw.day!==st.day&&!(ten&&raw.day===ugNextDay(st)?.day))return null;
      const G=NS.Game;
      const steps=raw.plan.steps.map(s=>{
        const mons=(s.uids||[]).map(u=>ugIsLent(u)?(s.lent?.uid===u&&s.lent.lent?s.lent:null):G.getMon(u)).filter(Boolean);
        if(mons.length!==3&&!raw.plan.ten)return null;
        return {bay:s.bay,th:s.th,k:s.k||0,trip:s.trip,runN:s.runN,tripNum:s.tripNum,verified:s.verified,
          mons:mons.length===3?mons:null,start:s.start,floors:s.floors,at:s.at||[],startOptions:s.startOptions||[]};
      }).filter(Boolean);
      if(!steps.length)return null;
      return {day:raw.day,savedAt:Number(raw.savedAt)||0,restored:true,ids:raw.ids||[],pool:raw.pool||0,rows:[],scope:raw.scope||{},lend:raw.lend||null,plan:{steps,ten:raw.plan.ten===true,schedules:raw.plan.schedules,autoSkippedDeep:raw.plan.autoSkippedDeep||[],reserveInfo:raw.plan.reserveInfo||null}};
    }catch{return null;}
  }
  function selectOwner(){
    const current=trainerKey();
    if(current===owner)return;
    if(ugJob){ugJob.stop=true;ugJob=null;rememberMine('mine',null);}
    owner=current;ugResults.plan=ugResults.ten=ugResults.recommend=ugCompleted=null;notice='';ugFromWant.clear();
    ugMemo={day:null,map:new Map()};
    ugCache={stamp:'',map:new Map()};
    ugLog=ugLogOf(store.get('ugLog',null));
    ugResults.plan=ugLoadSavedPlan(owner);
    ugResults.ten=ugLoadSavedPlan(owner,true);
  }
  function monitor(){
    if(!nativeReady())return;
    selectOwner();
    ugRecord();
    if(calculationActive)ugFromSync();
  }
  let mineMonitoringActive = false;
  let calculationActive = false;
  setInterval(()=>{if(mineMonitoringActive){try{monitor();}catch{}}
    try{legacyMine?.monitor();}catch{}
  },5000);
  document.addEventListener('click',event=>{
    if(mineMonitoringActive&&event.target instanceof Element&&event.target.closest('#ug-root [data-ug-take]')){
      try{monitor();}catch{}
    }
  },true);
  const compareScheduleLoot = (a,b) => {
    for(let i=0;i<a.length;i++)if(a[i]!==b[i])return b[i]-a[i];
    return 0;
  };
  function scheduleThemePool(themes,groups){
    for(let size=groups.length;size>=0;size--){
      const blocked=new Set(groups.slice(0,size).flat());
      const allowed=themes.filter(theme=>!blocked.has(theme));
      if(allowed.length)return allowed;
    }
    return themes;
  }
  // 空栏位和别的栏位主题相同时（对方正在探险，或栏位号更小），游戏会立刻随机换一个。
  // 换成哪个事先不知道，只记下可能的范围
  function redrawThemes(themes,bays,at){
    const list=[...bays];
    const shownBy=b=>b.theme||b.next;
    for(const [index,bay] of list.entries()){
      if(bay.end!=null||!bay.next)continue;
      const siblings=list.filter(b=>b!==bay);
      if(!siblings.some(b=>shownBy(b)===bay.next&&(b.end!=null||b.bay<bay.bay)))continue;
      const pool=scheduleThemePool(themes,[siblings.map(shownBy).filter(Boolean),siblings.map(b=>b.next).filter(Boolean)]);
      list[index]=pool.length===1?{...bay,next:pool[0],seen:true,freeAt:at}:{...bay,next:null,seen:false,freeAt:at,pool};
    }
    return list;
  }
  // 一趟一队、互不重复的保底路线：先求趟数最多，再求至尊最多
  function ugBaseRoute(steps,options,close){
    const lists=steps.map(step=>{
      const teams=new Map();
      for(const list of options.get(step.runN)?.values()||[])for(const o of list){
        const seen=teams.get(o.teamKey)||{key:o.teamKey,mask:o.mask,lent:o.lent,base:o.base,power:o.power,supreme:0};
        seen.supreme=Math.max(seen.supreme,o.result.rewards[0]);
        teams.set(o.teamKey,seen);
      }
      return [...teams.values()];
    });
    let best={keys:[],supreme:-1};
    for(const order of [(a,b)=>b.base-a.base||a.power-b.power,(a,b)=>b.supreme-a.supreme||a.power-b.power]){
      const sorted=lists.map(list=>[...list].sort(order));
      let visits=0;
      const walk=(index,used,keys,supreme)=>{
        if(keys.length>best.keys.length||keys.length===best.keys.length&&supreme>best.supreme)best={keys:[...keys],supreme};
        if(index===sorted.length||visits++>20000)return;
        for(const team of sorted[index]){
          if(team.mask&used)continue;
          keys.push(team.key);
          walk(index+1,team.lent?close(used|team.mask):used|team.mask,keys,supreme+team.supreme);
          keys.pop();
          if(visits>20000)return;
        }
      };
      walk(0,0n,[],0);
    }
    return new Map(best.keys.map((key,index)=>[steps[index].runN,key]));
  }
  // 菜单只列值得选的方案，最多 20 个；ranked 已按至尊、传说从多到少排好，第一个是默认方案
  function ugPickSchedules(ranked){
    const best=ranked[0]?.rewards, seen=new Set();
    return ranked.filter(({rewards})=>{
      const [supreme,legend]=rewards;
      // 至尊相同，传说最多少两成；至尊只许少一个，而且传说要比默认方案多才有意义
      if(supreme===best[0]?legend<best[1]*.8:supreme<best[0]-1||legend<=best[1])return false;
      // 菜单上写出来一模一样的只留排在最前的
      const shown=[supreme,legend,rewards[2],rewards[5]].join('/');
      return !seen.has(shown)&&!!seen.add(shown);
    }).slice(0,20);
  }
  // 最近的一趟只用栏位上已经显示、不会再变的主题，否则玩家眼前的主题和方案对不上，会一直无法应用。
  // 现在没有栏位能派、只等确定的主题又排不满时，才把第一趟靠随机主题、但能多派的路线也算进来
  async function buildMineSchedules(input,job){
    // 两种搜法各有擅长，结果合在一起挑：eager 不拖延出发，按已派趟数分别保留路线；另一种保留路线时不分趟数
    const search=async sureFirst=>{
      const found=[];
      for(const eager of [true,false])found.push(await searchMineSchedules(input,job,{sureFirst,eager}));
      return found;
    };
    const found=await search(true), sure=found.flatMap(item=>item.states);
    const most=sure.reduce((n,state)=>Math.max(n,state.sent),0);
    if(most<input.steps.length&&!sure.some(state=>state.sent&&state.firstSend<=input.now)){
      for(const [index,item] of (await search(false)).entries()){
        found[index].states.push(...item.states.filter(state=>state.sent>most));
        found[index].explored+=item.explored;
        found[index].trimmed||=item.trimmed;
      }
    }
    // 不为多几个传说少派一趟：至尊不更多、趟数却比另一种搜法少的路线不要
    const mostSent=supreme=>found[1].states.reduce((n,state)=>state.rewards[0]>=supreme?Math.max(n,state.sent):n,0), limits=new Map();
    const states=[...found[0].states.filter(({sent,rewards:[supreme]})=>{
      if(!limits.has(supreme))limits.set(supreme,mostSent(supreme));
      return sent>=limits.get(supreme);
    }),...found[1].states];
    // 「排不满时才派」只准用远古、幽暗补足趟数：趟数没有更多、却多派了的方案不列出
    const ranked=states.filter(state=>!state.deep||!states.some(other=>other.sent>=state.sent&&other.deep<state.deep)).sort(found[0].compare);
    // 默认方案的第一趟要干等两小时以上，而马上能派的方案至尊和趟数都不少、传说最多少一成时，改用马上能派的
    // 默认方案要等别的栏位回来、眼前却有空栏位时，搜索往往早早丢掉马上能派的路线，所以单独再找一遍，保证菜单里有
    const idle=input.bays.some(b=>b.end==null&&b.next&&!input.closed?.includes(b.next)), soon=state=>state.firstSend-input.now<=30*6e4;
    let ready=null;
    if(ranked[0]?.sent&&!soon(ranked[0])&&idle){
      const quick=[];
      for(const eager of [true,false])quick.push(...(await searchMineSchedules(input,job,{sureFirst:true,eager,firstNow:true})).states);
      ranked.push(...quick.filter(state=>state.sent&&soon(state)&&(!state.deep||!states.some(other=>other.sent>=state.sent&&other.deep<state.deep))));
      ranked.sort(found[0].compare);
      ready=ranked.find(soon)||null;
    }
    const top=ranked[0], waits=state=>state.firstSend-input.now>2*36e5;
    if(top?.sent&&waits(top)){
      const index=ranked.findIndex(state=>state.sent>=top.sent&&!waits(state)&&state.rewards[0]===top.rewards[0]&&state.rewards[1]>=top.rewards[1]*.9);
      if(index>0)ranked.unshift(...ranked.splice(index,1));
    }
    const picked=ugPickSchedules(ranked);
    // 马上能派的最好方案固定排在默认方案后面，由玩家决定等不等
    if(ready&&picked[0]&&!soon(picked[0])){
      const index=picked.indexOf(ready);
      if(index>0)picked.splice(index,1);
      picked.splice(1,0,ready);
      if(picked.length>20)picked.pop();
    }
    return {explored:found.reduce((n,item)=>n+item.explored,0),trimmed:found.some(item=>item.trimmed),found:ranked.length,
      scenarios:picked.map(state=>({sent:state.sent,at:state.at,actions:state.actions,rewards:state.rewards,power:state.power,coverage:state.coverage,...state===ready&&picked[0]!==ready?{now:true}:{}}))};
  }
  async function searchMineSchedules({steps,bays,themes,options,optionsAt=()=>options,now,deadline,close=used=>used,closed=[],avoid=[],turns=[]},job,{sureFirst,eager,firstNow=false}){
    const branchLimit=96, laneLimit=32;
    const baseRoute=ugBaseRoute(steps,options,close);
    // 菜单直接写明至尊、传说数量，默认方案就取至尊最多的，至尊相同再取传说最多的。
    // 两者都相同时，依次看趟数、最近一趟能否更早出发、换了主题还能保住的至尊、最后一趟离当天结束是否太近（不足六小时才计较）
    const spare=deadline-6*60*60*1000;
    const lateness=state=>Math.max(0,state.lastSend-spare);
    // 再相同时，少借、早借的方案优先（risk 是借用助战的趟次之和）
    const compare=(a,b)=>b.rewards[0]-a.rewards[0]||b.rewards[1]-a.rewards[1]||b.sent-a.sent||a.deep-b.deep||
      a.firstSend-b.firstSend||b.coverage-a.coverage||lateness(a)-lateness(b)||
      a.risk-b.risk||compareScheduleLoot(a.rewards,b.rewards)||a.power-b.power||a.at-b.at;
    const initial={sent:0,at:now,bays:redrawThemes(themes,bays.map(b=>({...b,seen:true,freeAt:now})),now),actions:[],rewards:new Array(10).fill(0),used:0n,power:0,coverage:0,risk:0,deep:0,base:true,lastSend:now,firstSend:0};
    const upper=new Map(steps.map(step=>{
      const entries=[...(options.get(step.runN)?.values()||[])].flat();
      const teams=new Map();
      for(const result of entries){
        const best=teams.get(result.mask);
        const legend=Math.max(best?.legend||0,result.result.rewards[1]);
        if(!best||result.result.rewards[0]>best.supreme)teams.set(result.mask,{mask:result.mask,supreme:result.result.rewards[0],legend});
        else best.legend=legend;
      }
      return [step.runN,[...teams.values()]];
    }));
    // 剩下的趟次最多还能拿几个至尊：每只精灵只能派一次，各趟的队伍不能重复用人
    const supremeLeft=lists=>{
      const trips=lists.map(list=>list.filter(team=>team.supreme).sort((a,b)=>b.supreme-a.supreme)).filter(list=>list.length)
        .sort((a,b)=>b[0].supreme-a[0].supreme||a.length-b.length);
      const rest=trips.map((_,i)=>trips.slice(i).reduce((n,list)=>n+list[0].supreme,0));
      let best=0, visits=0;
      const walk=(index,used,total)=>{
        if(total>best)best=total;
        if(index===trips.length||total+rest[index]<=best||visits++>300)return;
        for(const team of trips[index])if(!(team.mask&used))walk(index+1,used|team.mask,total+team.supreme);
        walk(index+1,used,total);
      };
      walk(0,0n,0);
      return best;
    };
    const bounds=new Map();
    const remaining=(sent,used)=>{
      const key=sent+':'+used;
      if(bounds.has(key))return bounds.get(key);
      let count=sent,legend=0;
      const lists=[];
      for(const step of steps.slice(sent)){
        const available=upper.get(step.runN).filter(team=>!(team.mask&used));
        if(!available.length)break;
        count++;
        lists.push(available);
        legend+=Math.max(...available.map(team=>team.legend));
      }
      const bound={count,legend,supreme:lists.reduce((n,list)=>n+Math.max(...list.map(team=>team.supreme)),0),apart:supremeLeft(lists)};
      bounds.set(key,bound);
      return bound;
    };
    // supreme 选用哪种至尊估算：'supreme' 每趟各算各的，'apart' 不许重复用人。两种各会漏掉一些好路线，所以都用
    // hopeful 为真时，把后面几趟还能拿到的传说也估算进来
    // 估值只看已派趟数和用掉的精灵，算过就记在路线上，排序时不重复算
    const boundOf=state=>state.bound||(state.bound=remaining(state.sent,state.used));
    const prioritize=(supreme,hopeful)=>(a,b)=>{
      const x=boundOf(a),y=boundOf(b);
      return (avoid.length?y.count-x.count||a.deep-b.deep:0)||
        (b.rewards[0]+y[supreme])-(a.rewards[0]+x[supreme])||
        (hopeful?b.rewards[1]+y.legend-a.rewards[1]-x.legend:0)||compare(a,b);
    };
    // 派同一批精灵、只是假设的后续主题不同的路线，最多留几条，名额让给不同的方案
    const pickRoutes=(list,sameTeamsLimit)=>{
      const seen=new Map(), picked=[];
      for(const state of list){
        const count=seen.get(state.used)||0;
        if(count>=sameTeamsLimit)continue;
        seen.set(state.used,count+1);
        picked.push(state);
        if(picked.length>=branchLimit)break;
      }
      return picked;
    };
    // 队伍都回来还要多久、还有几个栏位能继续派：用来保留不拖时间的路线
    const busyFor=state=>state.at-now+state.bays.reduce((n,b)=>n+Math.max(0,(b.end||0)-state.at),0);
    const openBays=state=>state.bays.filter(b=>!closed.includes(b.next)).length;
    let paths=[initial], explored=0, trimmed=false;
    const finished=new Map();
    for(let turn=0;paths.length&&turn<steps.length*2+bays.length+turns.length+1;turn++){
      if(job.stop)throw new Error('stopped');
      const next=[];
      for(const state of paths){
        const {sent,at,bays,actions,rewards,used,power,coverage,risk}=state;
        const current=steps[sent];
        const busy=bays.filter(bay=>bay.end!=null);
        // firstNow：只找马上就出发的路线，派出第一队之前不等领取，也不等昼夜切换
        const hold=firstNow&&!sent;
        const nextEnd=busy.length&&!hold?Math.max(at,Math.min(...busy.map(bay=>bay.end))):null;
        if(nextEnd!=null){
          for(const bay of busy.filter(b=>b.end<=nextEnd)){
            next.push({...state,at:nextEnd,bays:redrawThemes(themes,bays.map(b=>b===bay?{...b,end:null,theme:null,tripNum:null,team:null,freeAt:nextEnd}:b),nextEnd),
              actions:[...actions,{kind:'collect',bay:bay.bay,tripNum:bay.tripNum,th:bay.theme,team:bay.team,at:nextEnd}]});
          }
        }
        // 昼夜切换后收益会变：没有队伍要领取时，也可以等到切换后再派
        const dusk=eager&&current&&!hold?turns.find(time=>time>at&&time<deadline):null;
        if(dusk&&(nextEnd==null||dusk<nextEnd))next.push({...state,at:dusk});
        let dispatched=false;
        if(current&&at<deadline){
          const ready=optionsAt(at).get(current.runN);
          for(const bay of bays.filter(b=>b.end==null)){
            const siblings=bays.filter(b=>b!==bay);
            const shown=siblings.map(b=>b.theme||b.next).filter(Boolean);
            const upcoming=siblings.map(b=>b.next).filter(Boolean);
            const sure=!!bay.next&&bay.seen;
            if(sureFirst&&!sent&&!sure)continue;
            // 同一栏位、同一主题早就能派时，不必等别的栏位领取后再派；昼夜不同时收益会变，才保留晚派的走法
            const earliest=Math.max(bay.freeAt,state.lastSend,...turns.filter(time=>time<=at));
            if(eager&&earliest<at&&optionsAt(earliest)===optionsAt(at))continue;
            const pool=bay.pool||scheduleThemePool(themes,[shown,upcoming]), apart=pool.filter(th=>!shown.includes(th));
            const choices=bay.next?[bay.next]:apart.length?apart:pool;
            for(const th of choices){
              for(const option of ready?.get(th)||[]){
                if(option.mask&used)continue;
                const {mask,teamKey,coverage:teamCoverage,power:teamPower,result}=option;
                dispatched=true;
                const draws=scheduleThemePool(themes,[[th],shown,upcoming]);
                const branches=sent+1<steps.length?draws:[draws[0]];
                for(const draw of branches){
                  const end=at+result.duration;
                  const action={kind:'send',bay:bay.bay,tripNum:current.tripNum,runN:current.runN,th,teamKey,
                    at,end,result,draws,next:branches.length>1?draw:null,...sure?{}:{guess:true},...option.sky?{sky:option.sky}:{}};
                  const value=sure?result.rewards[0]:teamCoverage;
                  next.push({sent:sent+1,bound:null,at,lastSend:at,firstSend:sent?state.firstSend:at,used:option.lent?close(used|mask):used|mask,power:power+teamPower,coverage:coverage+value,
                    risk:risk+(option.lent?sent+1:0),deep:state.deep+(avoid.includes(th)?1:0),base:state.base&&baseRoute.get(current.runN)===teamKey,
                    bays:bays.map(b=>b===bay?{...b,next:draw,pool:null,seen:draws.length===1,theme:th,end,tripNum:current.tripNum,team:null}:b),
                    actions:[...actions,action],rewards:rewards.map((v,i)=>v+(result.rewards[i]||0))});
                }
              }
            }
          }
        }
        if(nextEnd==null&&!dispatched){
          const key=JSON.stringify(actions.map(a=>[a.kind,a.bay,a.runN,a.th,a.teamKey,a.result?.start]));
          if(!finished.has(key))finished.set(key,state);
        }
      }
      explored+=next.length;
      // 按已派趟数分开比较：还没派的路线估算总是偏乐观，混在一起会把马上就派的路线挤掉
      const groups=new Map();
      for(const state of next){
        const group=eager?state.sent:0;
        if(!groups.has(group))groups.set(group,[]);
        groups.get(group).push(state);
      }
      paths=[];
      for(const next of groups.values()){
        next.sort(prioritize('supreme',false));
        if(next.length<=branchLimit){paths.push(...next);continue;}
        trimmed=true;
        // 只按收益留会挤掉能排满的路线：另外固定保留互不抢人的保底路线和最不拖时间的路线
        const quick=next.map(state=>({state,open:openBays(state),busy:busyFor(state)}))
          .sort((a,b)=>b.state.sent-a.state.sent||b.open-a.open||a.busy-b.busy).map(item=>item.state);
        const kept=new Set([...pickRoutes(next,4),...pickRoutes([...next].sort(prioritize('supreme',true)),4),
          ...pickRoutes([...next].sort(prioritize('apart',true)),1)]);
        const keep=list=>{
          for(const lane of avoid.length?[list.filter(state=>!state.deep),list]:[list])for(const state of lane.slice(0,laneLimit))kept.add(state);
        };
        keep(next.filter(state=>state.base));
        keep(quick.filter(state=>state.base));
        keep(quick);
        paths.push(...kept);
      }
      bounds.clear();
      await ugBreathe();
    }
    // 「排不满时才派」只准用远古、幽暗补足趟数：趟数没有更多、却多派了的方案不列出
    return {explored,trimmed,compare,states:[...finished.values()]};
  }

  // 把一个时段的模拟结果整理成每趟、每个主题可派的队伍。other 是另一时段的结果，没算过或两边不同时记下时段，界面据此提醒
  function ugTripOptions(steps,tasks,outcomes,common,other,sky){
    const options=new Map(steps.map(step=>[step.runN,new Map()]));
    const coverageByTrip=new Map();
    for(const [i,{step,th,team,mask}] of tasks.entries()){
      const outcome=outcomes[i], byTheme=options.get(step.runN), twin=other?.[1][i];
      const varies=!other||(!twin||twin.depth!==outcome?.depth||twin.duration!==outcome.duration||String(twin.rewards)!==String(outcome.rewards));
      if(!outcome?.passed||!(outcome.duration>0)||!Array.isArray(outcome.rewards))continue;
      if(!byTheme.has(th))byTheme.set(th,[]);
      byTheme.get(th).push({mask,teamKey:team.key,power:team.power,result:ugTripDetail(outcome),lent:!!ugLentIn(team.mons),base:!!team.base,sky:varies?sky:null});
      if(!coverageByTrip.has(step.runN))coverageByTrip.set(step.runN,new Map());
      const byTeam=coverageByTrip.get(step.runN);
      if(!byTeam.has(team.key))byTeam.set(team.key,new Map());
      const byTeamTheme=byTeam.get(team.key);
      byTeamTheme.set(th,Math.max(byTeamTheme.get(th)||0,outcome.supreme));
    }
    for(const [runN,byTheme] of options)for(const [th,list] of byTheme){
      const bestByTeam=new Map();
      list.sort((a,b)=>a.result.duration-b.result.duration||compareScheduleLoot(a.result.rewards,b.result.rewards));
      byTheme.set(th,list.filter(option=>{
        const best=bestByTeam.get(option.teamKey);
        if(best&&compareScheduleLoot(best,option.result.rewards)<=0)return false;
        bestByTeam.set(option.teamKey,option.result.rewards);
        const byTeamTheme=coverageByTrip.get(runN).get(option.teamKey);
        option.coverage=Math.min(...common.map(theme=>byTeamTheme.get(theme)||0));
        return true;
      }));
    }
    return options;
  }

  async function ugSchedulePlan(st,result,job){
    const {steps}=result.plan;
    const scanDepth=ugScanDepthOf(job.scope.scanDepth);
    const starts=ugStarts(st).filter(s=>s<=scanDepth);
    const themes=st.C.THEMES.map(t=>t.key);
    const allowed=themes.filter(th=>ugAllowedTheme(th,job.scope.excludeDeep));
    const fill=job.scope.deepMode==='fill', deepThemes=themes.filter(th=>!ugAllowedTheme(th,true));
    const common=fill?themes.filter(th=>ugAllowedTheme(th,true)):allowed;
    const xray=ugXray10(st,scanDepth);
    const candidateTeams=new Map();
    const uidBits=new Map(), teamMasks=new Map(), lentBits=new Map();
    const tasks=steps.flatMap((step,index)=>{
      const preferred=[...(xray.trips[index]?.byStart||[])].sort((a,b)=>b.supreme-a.supreme||b.legend-a.legend||b.start-a.start);
      const shortlist=[...new Set([step.start,preferred[0]?.start,preferred[1]?.start,starts.at(-1)].filter(start=>starts.includes(start)))];
      return (result.candidates?.get(step.runN)||[]).flatMap(team=>{
        const mask=team.mons.reduce((bits,mon)=>{
          if(!uidBits.has(mon.uid)){
            uidBits.set(mon.uid,1n<<BigInt(uidBits.size));
            if(mon.lent){
              const {from}=mon.lent;
              if(!lentBits.has(from))lentBits.set(from,{room:job.lentRoom?.(mon)??ugLentRoom(from),bits:[]});
              lentBits.get(from).bits.push(uidBits.get(mon.uid));
            }
          }
          return bits|uidBits.get(mon.uid);
        },0n);
        candidateTeams.set(team.key,team.mons);
        teamMasks.set(team.key,mask);
        // 按主题找来的队伍只为至尊而来，普通主题、有至尊的起步层就够了
        // 保底队伍多带第一层，免得换了主题就打不过起步层
        return (team.starts?common:allowed).flatMap(th=>{
          const floors=team.starts||(common.includes(th)?team.base?[...shortlist,starts[0]]:shortlist:[starts[0],step.start,preferred[0]?.start]);
          return [...new Set(floors)].filter(start=>starts.includes(start)).map(start=>({step,th,start,team,mask}));
        });
      });
    });
    job.total=Math.max(job.total,job.done+tasks.length);
    const now=st.at??ugNow(), deadline=NS.Underground.dayEnds?.(now)||Infinity;
    const bays=ugBays(st).map(b=>({bay:b.bay,next:st.U.next?.[b.bay]||b.next,
      theme:b.slot?.theme||null,end:b.slot?(b.prog?.done?now:Math.max(now,b.slot.end||now)):null,
      tripNum:null,team:b.slot?safeTeam(b.slot.mons):null}));
    // 同一趟、同一主题、同一起步层的排在一起算，沙盒能省去重复计算；结果仍按原顺序放回
    const grouped=tasks.map((task,index)=>({task,index,scene:[task.step.runN,task.th,task.start].join('|')})).sort((a,b)=>a.scene<b.scene?-1:a.scene>b.scene?1:a.index-b.index);
    const measure=async sky=>{
      const outcomes=new Array(tasks.length);
      await ugRunPool(grouped,async({task:{step,th,start,team},index})=>{outcomes[index]=await ugSimExact(team.mons,th,start,step.runN,job,sky);},job);
      return outcomes;
    };
    // 计算线程刚启动时，浏览器边跑边优化代码，个别场次会算偏几层。每个线程最早的几十场不直接沿用，定稿前重算
    for(const key of [...job.exactMemo.keys()].slice(0,45*Math.max(1,job.workers||1)))job.exactMemo.delete(key);
    const measured=new Map([[job.sky,await measure(job.sky)]]);
    // 先只按现在的时段排。排到昼夜切换之后还要派队时，才把另一个时段也算一遍，重排时按每趟的派出时刻取用
    const turn=ugSkyAt(now)===job.sky?ugSkyTurn(now,deadline):now, beyond=new Error('beyond');
    const skyTurns=[];
    for(let time=ugSkyTurn(now,deadline);Number.isFinite(time)&&skyTurns.length<4;time=ugSkyTurn(time,deadline))skyTurns.push(time);
    const arrange=async()=>{
      const optionsBySky=new Map([...measured].map(([sky,outcomes])=>[sky,
        ugTripOptions(steps,tasks,outcomes,common,measured.size>1?[...measured.entries()].find(([key])=>key!==sky):null,sky)]));
      const optionsAt=at=>optionsBySky.get(ugSkyAt(at))||optionsBySky.get(job.sky);
      ugMark(job,'逐队模拟',()=>({best:[...optionsBySky].map(([sky,byRun])=>({sky,trips:[...byRun].map(([runN,byTheme])=>({runN,
        themes:Object.fromEntries([...byTheme].map(([th,list])=>{
          const top=[...list].sort((a,b)=>compareScheduleLoot(a.result.rewards,b.result.rewards))[0];
          return [th,top?[list.length,top.result.rewards[0],top.result.rewards[1],top.result.depth,top.teamKey]:0];
        }))}))}))}));
      // 两个时段合起来，只用于估算上限和挑保底路线
      const options=measured.size===1?optionsBySky.get(job.sky):new Map(steps.map(({runN})=>{
        const lists=[...optionsBySky.values()].map(byRun=>byRun.get(runN));
        return [runN,new Map(themes.map(th=>[th,lists.flatMap(byTheme=>byTheme.get(th)||[])]).filter(([,list])=>list.length))];
      }));
      const agenda=await buildMineSchedules({
        steps,bays,themes,options,now,
        optionsAt:at=>{
          if(measured.size===1&&at>=turn)throw beyond;
          return optionsAt(at);
        },
        closed:fill||job.scope.excludeDeep?deepThemes:[],avoid:fill?deepThemes:[],
        deadline,turns:measured.size>1?skyTurns:[],
        // 向某位好友借满后，把他其余的助战也标记为已占用
        close:used=>{
          for(const {room,bits} of lentBits.values()){
            if(bits.filter(bit=>bit&used).length>=room)for(const bit of bits)used|=bit;
          }
          return used;
        },
      },job);
      ugMark(job,'排班');
      return {agenda,optionsAt};
    };
    const measureOther=async()=>{
      const other=job.sky==='night'?'day':'night';
      job.total=Math.max(job.total,job.done+tasks.length);
      measured.set(other,await measure(other));
    };
    // 剩余趟数少时，不等昼夜切换也能派完，但切换后同一趟可能多拿至尊，所以离当天结束还早就两个时段都算
    if(skyTurns[0]<deadline-2*36e5)await measureOther();
    const {agenda,optionsAt}=await arrange().catch(async error=>{
      if(error!==beyond)throw error;
      await measureOther();
      return arrange();
    });
    if(lentBits.size)await ugAddBackups(st,agenda,{optionsAt,candidateTeams,teamMasks},job);
    ugMark(job,'完成');
    const teamLabels={};
    for(const scenario of agenda.scenarios)for(const action of scenario.actions){
      for(const key of action.kind==='send'?[action.teamKey,action.backup?.teamKey]:[]){
        if(key&&!teamLabels[key])teamLabels[key]=safeTeam(candidateTeams.get(key));
      }
    }
    result.plan.schedules={...agenda,teams:teamLabels};
    const sends=agenda.scenarios[0]?.actions.filter(action=>action.kind==='send')||[];
    for(const step of steps){
      step.verified=false;
      step.mons=null;
      step.startOptions=[];
      step.at=[];
      step.floors=0;
    }
    for(const [index,action] of sends.entries()){
      const step=steps.find(item=>item.runN===action.runN);
      const known=index===0&&bays.some(b=>b.bay===action.bay&&b.end==null&&b.next===action.th);
      Object.assign(step,{bay:action.bay,th:action.th,verified:known,mons:candidateTeams.get(action.teamKey),
        start:action.result.start,floors:action.result.depth,at:[action.result.depth],startOptions:known?[action.result]:[]});
    }
    delete result.candidates;
  }
  // 只用自己的精灵，为一趟找一支不碰其他趟次的队伍
  async function ugFindBackup(st,job,{th,runN,busy,sky}){
    const skip=new Set([...(job.scope.excludedUids||[]).map(String),...busy]);
    const free=ugPool(st).filter(p=>!skip.has(String(p.mon.uid)));
    const score=p=>p.power*p.fit[th], power=p=>p.power;
    const top=f=>[...free].sort((a,b)=>f(b)-f(a)).slice(0,9);
    const threes=ugThrees(ugField([...new Set([...top(score),...top(power)])])).filter(ugCanGo);
    const total=f=>ps=>ps.reduce((n,p)=>n+f(p),0);
    const lists=[score,power].map(f=>[...threes].sort((a,b)=>total(f)(b)-total(f)(a)));
    const seeds=new Set();
    for(let i=0;i<threes.length&&seeds.size<14;i++)for(const list of lists)seeds.add(list[i]);
    const scanDepth=ugScanDepthOf(job.scope.scanDepth), starts=ugStarts(st).filter(s=>s<=scanDepth);
    const trip=ugXray10(st,scanDepth).trips[runN-(st.U.n||0)];
    const preferred=[...(trip?.byStart||[])].sort((a,b)=>b.supreme-a.supreme||b.legend-a.legend||b.start-a.start);
    const shortlist=[...new Set([preferred[0]?.start,preferred[1]?.start,starts.at(-1),starts[0]].filter(s=>starts.includes(s)))];
    const tasks=[...seeds].flatMap(ps=>shortlist.map(start=>({ps,mons:[...ps].sort((a,b)=>b.power-a.power).map(p=>p.mon),start})));
    job.total=Math.max(job.total,job.done+tasks.length);
    const outcomes=await ugRunPool(tasks,({mons,start})=>ugSimExact(mons,th,start,runN,job,sky),job);
    let best=null;
    for(const [i,result] of outcomes.entries()){
      if(!result?.passed||!(result.duration>0)||!Array.isArray(result.rewards))continue;
      const cost=total(power)(tasks[i].ps), gain=ugScoreOpt(result);
      if(!best||gain>best.gain||gain===best.gain&&cost<best.cost)best={gain,cost,mons:tasks[i].mons,result};
    }
    return best&&{teamKey:best.mons.map(m=>m.uid).sort().join('|'),mons:best.mons,result:ugTripDetail(best.result)};
  }
  // 每趟借用助战的都备一支自己的队伍。先从已经算过的队伍里找，推荐方案找不到时再专门搜一次
  async function ugAddBackups(st,agenda,{optionsAt,candidateTeams,teamMasks},job){
    for(const [index,scenario] of agenda.scenarios.entries()){
      const sends=scenario.actions.filter(a=>a.kind==='send');
      if(!sends.some(a=>ugLentIn(candidateTeams.get(a.teamKey))))continue;
      let busy=sends.reduce((bits,a)=>bits|teamMasks.get(a.teamKey),0n);
      const extra=new Set(), actions=[];
      for(const action of scenario.actions){
        const lent=action.kind==='send'&&ugLentIn(candidateTeams.get(action.teamKey));
        if(!lent){actions.push(action);continue;}
        const others=busy^teamMasks.get(action.teamKey);
        const free=(optionsAt(action.at).get(action.runN)?.get(action.th)||[]).filter(o=>!o.lent&&!(o.mask&others)&&!o.teamKey.split('|').some(uid=>extra.has(uid)));
        free.sort((a,b)=>ugScoreOpt(b.result)-ugScoreOpt(a.result)||a.power-b.power);
        let backup=free[0]?{teamKey:free[0].teamKey,result:free[0].result}:null;
        if(backup)busy|=free[0].mask;
        else if(index===0){
          const taken=[...sends.filter(a=>a!==action).flatMap(a=>a.teamKey.split('|')),
            ...actions.flatMap(a=>a.backup?.teamKey.split('|')||[])];
          const found=await ugFindBackup(st,job,{th:action.th,runN:action.runN,busy:taken,sky:ugSkyAt(action.at)});
          if(found){
            candidateTeams.set(found.teamKey,found.mons);
            for(const mon of found.mons)extra.add(mon.uid);
            backup={teamKey:found.teamKey,result:found.result};
          }
        }
        actions.push({...action,lent,lentKey:ugLentKey(lent),backup});
      }
      scenario.actions=actions;
    }
  }
  async function verifyTenTrip(scope){
    const st=ugState(), best=ugResults.ten;
    if(ugJob||ugChecking||legacyMine?.busy())return;
    if(!st||!best?.plan?.ten||best.day!==st.day||!ugMatches(best,scope)){
      notice='当前没有可核验的排班，请重新计算十趟。';
      return;
    }
    if(!ugBays(st).some(b=>!b.slot&&b.next&&ugAllowedTheme(b.next,scope.excludeDeep))){
      notice='还没有符合条件的空闲矿位。请先领取归来的队伍，再核验本趟。';
      return;
    }
    return startSearch('plan',scope,true,true);
  }
  async function startSearch(mode,scope,ten=false,recheck=false,nextDay=false){
    const read=()=>nextDay?ugNextDay(ugState()):ugState();
    let st=read();
    if(ugJob||ugChecking||legacyMine?.busy()||!st||(mode==='plan'&&!st.left))return;
    if(scope.start150&&!ugStarts(st).includes(UG_FIXED_START))return;
    let runN=Number.isInteger(st.U.n)?st.U.n:0;
    const previous=ten?ugResults.ten:null;
    const job={done:0,total:1,stop:false,mode,ten,scope,startedAt:Date.now(),next:nextDay?st:null};
    ugJob=job;if(mode!=='plan')ugResults[mode]=null;ugCompleted=null;notice='';
    ugTraceStart(job,st,recheck);
    let finished=null,failure=null;
    rememberMine('mine',{mode,scope,ten,recheck,nextDay});
    try{
      let lend=null;
      if(mode==='plan'&&scope.lend){
        job.lending=true;
        const note=await ugLentRefresh();
        if(job.stop)throw new Error('stopped');
        if(ugJob!==job)return;
        st=read();
        if(!st?.left)return;
        if(nextDay)job.next=st;
        runN=Number.isInteger(st.U.n)?st.U.n:0;
        job.lent=ugLentReady(st);
        job.lending=false;
        if(job.log)job.log.lent=job.lent.map(mon=>({...mon,lent:{from:mon.lent.from}}));
        lend={count:job.lent.length,friends:new Set(job.lent.map(m=>m.lent.from)).size,note};
      }
      const result=await ugFindTeams(st,job,partial=>{
        if(ugJob===job)ugResults[mode]={...partial,rows:[...partial.rows],partial:true};
      });
      if(ugJob===job){
        if(ten&&result.plan)await ugSchedulePlan(st,result,job);
        if(job.stop||ugJob!==job)return;
        if(lend)result.lend=lend;
        finished=result;
        const live=ten?ugState():null, current=nextDay&&live?.day!==st.day?ugNextDay(live):live;
        if(ten&&(!current||current.day!==st.day||(current.U.n||0)!==runN)){
          notice='计算期间出发序号已变化，请按当前进度重新排班。';
          return;
        }
        if(recheck&&result.plan&&previous?.day===st.day){
          const used=(previous.plan?.steps||[]).filter(step=>step.runN<runN);
          result.plan.steps=[...used,...result.plan.steps];
        }
        ugResults[ten?"ten":mode]=result;
        if(mode==='plan')ugSavePlan(owner,result);
        ugCompleted={scope,elapsedMs:Math.max(0,Date.now()-job.startedAt)};
        if(result.pool<3)notice='目前凑不出三只可出发的宝可梦。';
        else if(recheck)notice='已按实际矿道重新安排剩余趟次。';
      }
    }catch(error){
      failure=error;
      if(ugJob===job)notice=job.stop?'已停止计算。':error?.message==='sandbox unavailable'?
        '计算线程多次中断，这次没有算完。请把「计算核心」调低一档，或刷新游戏页后重新计算。':'模拟未完成，请重新计算。';
      if(!job.stop)console.warn('[矿道计算]',error);
    }finally{ugTraceFinish(job,finished,failure);if(ugJob===job){ugJob=null;rememberMine('mine',null);}}
  }
  function expectedGeodes(team){
    return (ugExpect(team.start).tiers[team.floors-1]||[]).map(n=>Math.round(n*100)/100);
  }
  function mineReports(bays,day){
    const active=bays.filter(b=>b.slot?.res).map(({bay,slot,prog})=>{
      const depth=ugTop(slot);
      const current=Math.min(prog?.floor??0,depth);
      const loot=(slot.res.loot||[]).slice(0,depth);
      const outstanding=prog?.done?loot.slice(0,current):loot.slice(current);
      const sum=ugTally(outstanding,outstanding.length);
      const valuable=[];
      if(!prog?.done)for(let i=current;i<loot.length;i++){
        for(const reward of loot[i])if((reward.k==='geode'||reward.k==='plate')&&reward.t>=3)valuable.push({floor:i+1,tier:reward.t});
      }
      // 按此队下一支领取计算。已经打过的楼层也占用化石复活序号。
      const game=NS.Game;
      let fossilN=Number.isFinite(game.S.fossilN)?game.S.fossilN:0;
      let shinyFossils=0;
      if(typeof game.fixedRoll==='function'&&typeof game.shinyRate==='function'){
        const end=prog?.done?current:loot.length;
        for(let i=0;i<end;i++)for(const reward of loot[i]){
          if(reward.k!=='fossil')continue;
          const index=fossilN++;
          if((prog?.done||i>=current)&&game.fixedRoll('fossil',index)<shinyBase(reward.reg))shinyFossils++;
        }
      }
      return {bay,theme:labelTheme(slot.theme),team:safeTeam(slot.mons),current,depth,back:!!prog?.done,valuable,
        loot:{geodes:sum.geodes,rareCandy:sum.items['rare-candy']||0,shinyFossils,money:sum.money}};
    });
    const days=ugLogDays(owner),selected=days.find(x=>x.d===day)||days[0];
    const log={days:days.map(x=>x.d),day:selected?.d||'',runs:(selected?.runs||[]).map(x=>({
      theme:labelTheme(x.th),from:x.from,at:x.at,depth:x.floors,team:safeTeam(x.mons),geodes:x.g
    }))};
    return {active,log};
  }
  function mineAvailableMons(st){
    const availPool=ugPool(st).map(({mon})=>({
      uid:mon.uid,id:mon.id,name:NS.Game.DEX?.[mon.id]?.name||'#'+mon.id,
      shiny:!!mon.shiny,level:Number(mon.level)||1,rank:Number(NS.Game.rankOf?.(mon)??mon.rank)||0
    })).sort((a,b)=>(b.rank-a.rank)||(b.level-a.level)||(b.shiny-a.shiny)||(a.id-b.id));
    return availPool;
  }
  function readMineReports(day){
    if(!ugOpen())return {error:'地下通道尚未开放。'};
    const st=ugState();
    if(!st)return {error:'请先打开一次游戏内的地下通道页面。'};
    return {...mineReports(ugBays(st),day),availableMons:mineAvailableMons(st)};
  }
  function snapshot(day,scope){
    if(!ugOpen())return {error:'地下通道尚未开放，需要先取得'+(UGC()?.OPEN_BADGE||'对应')+'徽章。'};
    const st=ugState();
    if(!st)return {error:'请先打开一次游戏内的地下通道页面。'};
    const start150Locked=scope.start150&&!ugStarts(st).includes(UG_FIXED_START);
    const saved=scope.ten?ugResults.ten:ugResults.plan;
    const best=!start150Locked&&ugMatches(saved,scope)?saved:null;
    const job=ugJob && !!ugJob.ten===scope.ten ? ugJob : null;
    const otherPlanRunning=!!ugJob&&!job;
    const recommendations=!start150Locked&&ugMatches(ugResults.recommend,scope)?ugResults.recommend:null;
    const bays=ugBays(st),live=ugLive(st,best),go=ugGoNow(st,bays,live,true),now=NS.Game.time();
    const nextDay=ugNextDay(st), preview=!!nextDay&&best?.plan?.ten===true&&best.day===nextDay.day;
    const offers=best?.scope.lend||best?.scope.hasLent?ugLentOffers():[];
    const lentInfo=mon=>{
      const {state,reason}=ugLentCheck(preview?nextDay:st,mon,offers);
      return {name:monInfo(mon).name,friend:ugLentFriend(mon),state,reason};
    };
    const summaries=bays.map(({bay,slot,prog,next})=>({
      bay,theme:labelTheme(slot?.theme||next),themeKey:slot?.theme||next||'',next:slot?labelTheme(next):null,nextKey:next||'',
      free:!slot||!!prog?.done,
      status:!slot?'空闲':prog?.done?'已归来':'探险中',
      floor:slot?prog?.floor??0:null,endFloor:slot?.res?.floors??null,mins:slot&&!prog?.done?Math.max(0,Math.ceil((slot.end-now)/60000)):null
    }));
    const planTen=best?.plan?.ten===true&&(best.day===st.day||preview);
    const planSteps=planTen?best.plan.steps:live.steps;
    const plans=planSteps.map(step=>{
      const bay=bays.find(b=>b.bay===step.bay),occupied=!!bay?.slot&&(best?.plan?.ten||!bay.prog?.done);
      const held=!!step.mons&&Number.isInteger(step.bay)&&ugHolds(step);
      const current=Number.isInteger(step.runN)&&step.runN===(st.U.n||0);
      const verify=current&&planTen&&!preview&&bays.some(b=>!b.slot&&b.next&&ugAllowedTheme(b.next,scope.excludeDeep));
      return {bay:step.bay,theme:labelTheme(step.th),ready:go.includes(step),occupied,start:step.start,depth:step.floors,
        runN:step.runN,tripNum:step.tripNum,verified:step.verified,current,verify,spent:planTen&&step.runN<(st.U.n||0),
        team:safeTeam(step.mons),samples:step.at,geodes:step.mons?expectedGeodes(step):[],
        startOptions:step.startOptions||[],
        lent:ugLentIn(step.mons)&&lentInfo(ugLentIn(step.mons)),
        applied:held&&ugFromOf(st,step.bay)===step.start,floorPending:ugFromWant.has(step.bay)};
    });
    const lentStates={};
    if(planTen)for(const scenario of best.plan.schedules?.scenarios||[])for(const {lent,lentKey} of scenario.actions){
      if(lent&&!lentStates[lentKey])lentStates[lentKey]=lentInfo(lent);
    }
    const teams=(recommendations?.rows||[]).map(row=>({theme:labelTheme(row.th),types:ugTheme(row.th)?.types||[],
      assigned:bays.filter(b=>b.next===row.th).map(b=>b.bay),groups:row.teams.map(team=>({start:team.start,depth:team.floors,
        samples:team.at,team:safeTeam(team.mons),geodes:expectedGeodes(team)}))}));
    const fossils=fossilShiny(st);
    if(fossils)fossils.groups=fossils.groups.map(g=>({...g,regs:g.regs.map(r=>({kanto:'关都',johto:'城都',hoenn:'丰缘',sinnoh:'神奥',unova:'合众',kalos:'卡洛斯'})[r]||r)}));
    const {active,log}=mineReports(bays,day);
    const availPool=mineAvailableMons(st);
    const usedUids=Object.keys(st.used||{}).filter(u=>st.used[u]);
    const xray=ugXray10(st,scope.scanDepth);
    const reserveInfo=best?.plan?.reserveInfo||null;
    const autoSkippedDeep=best?.plan?.autoSkippedDeep||[];
    return {day:st.day,left:st.left,perDay:st.perDay,nextDay:nextDay?.day||'',preview,best:st.best,bays:summaries,plans,currentRunN:st.U.n||0,sky:ugSkyAt(ugNow()),unplanned:live.more,teams,active,fossils,log,notice,
      lend:best?.lend||null,lending:!!job?.lending,lentStates,
      xray,reserveInfo,autoSkippedDeep,planTen,schedules:planTen?best.plan.schedules:null,savedPlanAt:best?.restored&&best?.savedAt?best.savedAt:null,
      starts:ugStarts(st),availableMons:availPool,usedUids,
      partial:!!recommendations?.partial,stale:!!best&&!preview&&(best.day!==st.day||live.since)||!!recommendations&&recommendations.day!==st.day,
      planCalculated:!!best,start150Locked,elapsedMs:!start150Locked&&!!ugCompleted?.scope?.ten===scope.ten&&ugMatches(ugCompleted,scope)?ugCompleted.elapsedMs:null,
      otherPlanRunning,startedAt:job?.startedAt??null,workers:job?.workers??0,runningFast:job?!!job.scope?.fastMode:null,
      progress:job?Math.max(0,Math.min(99,Math.round(100*job.done/Math.max(1,job.total)))):null};
  }
  const manualFromWant = new Map();
  let ugEtaEnabled = false;
  let ugEtaTimer = 0;

  function ugDuration(ms) {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor(seconds / 60) % 60;
    const pad = value => String(value).padStart(2, '0');
    return (hours ? hours + ':' + pad(minutes) : pad(minutes)) + ':' + pad(seconds % 60);
  }

  function ugNativeReturnTimes() {
    if (!ugEtaEnabled && !manualFromWant.size) return;
    const root = document.getElementById('ug-root');
    const st = root && ugState();
    if (!st) return;
    const bays = ugBays(st);
    const activeButtons = new Set();
    const runN = Number.isInteger(st.U.n) ? st.U.n : 0;
    const now = NS.Game.time();
    for (const { bay, slot, next } of bays) {
      const pending = manualFromWant.get(bay);
      const currentIds = ugTeamOf(bay);
      const sameTeam = entry => entry.uids.length === currentIds.length &&
        entry.uids.every((uid, index) => uid === currentIds[index]);
      if (pending) {
        if (slot || !sameTeam(pending) || pending.trainer !== trainerKey() ||
            pending.runN !== runN || next !== pending.theme || ugPickFrom(st, bay, pending.start)) manualFromWant.delete(bay);
      }
      if (!ugEtaEnabled || !Number.isFinite(slot?.end)) continue;
      const anchor = root.querySelector('[data-ug-stop="' + bay + '"]')?.closest('.ug-btn');
      if (!anchor) continue;
      activeButtons.add(anchor);
      const remaining = ugDuration(slot.end - now);
      let badge = anchor.previousElementSibling;
      if (!badge?.hasAttribute('data-spider-ug-return')) {
        badge = document.createElement('span');
        badge.setAttribute('data-spider-ug-return', '');
        badge.style.cssText = 'box-sizing:border-box;display:inline-flex;align-items:center;justify-content:space-between;flex:0 1 auto;gap:6px;width:clamp(104px,16vw,164px);min-width:max-content;min-height:clamp(36px,4.4vw,48px);margin-inline:4px;padding:4px clamp(6px,1vw,12px);border:1px solid #6e91a0;border-radius:9px;background:linear-gradient(150deg,#245869,#173746);box-shadow:inset 0 1px #ffffff30,0 2px 4px #16374535;color:#edfafa;line-height:1.1;white-space:nowrap;pointer-events:none';
        const label = document.createElement('span');
        label.textContent = '归来';
        label.style.cssText = 'font:700 clamp(11px,1.22vw,17px)/1 sans-serif;color:#d4eeee';
        const time = document.createElement('time');
        time.style.cssText = 'font:800 clamp(16px,1.8vw,26px)/1 sans-serif;font-variant-numeric:tabular-nums;letter-spacing:.015em';
        badge.append(label, time);
        anchor.before(badge);
      }
      const time = badge.lastElementChild;
      if (time.textContent !== remaining) time.textContent = remaining;
    }
    for (const badge of root.querySelectorAll('[data-spider-ug-return]')) {
      if (!activeButtons.has(badge.nextElementSibling)) badge.remove();
    }
  }

  function setUgReturnTime(enabled) {
    ugEtaEnabled = enabled;
    if (enabled) {
      if (!ugEtaTimer) ugEtaTimer = setInterval(() => { try { ugNativeReturnTimes(); } catch {} }, 1000);
      ugNativeReturnTimes();
    } else {
      clearInterval(ugEtaTimer);
      ugEtaTimer = 0;
      document.querySelectorAll('[data-spider-ug-return]').forEach(badge => badge.remove());
    }
  }

  setInterval(() => {
    if (!ugEtaEnabled && manualFromWant.size) {
      try { ugNativeReturnTimes(); } catch {}
    }
  }, 1500);

  const MINE_RESUME_PREFIX='spider-mine-resume:';
  function rememberMine(kind,plan){
    try{
      const key=MINE_RESUME_PREFIX+kind;
      if(plan)sessionStorage.setItem(key,JSON.stringify({plan,account:trainerKey(),savedAt:Date.now()}));
      else sessionStorage.removeItem(key);
      return true;
    }catch{return false;}
  }
  function readMineResume(kind){
    try{return JSON.parse(sessionStorage.getItem(MINE_RESUME_PREFIX+kind));}
    catch{return null;}
  }
  let mineResumeTimer=null;
  function restoreMineTasks(enabled){
    clearTimeout(mineResumeTimer);
    const definitions=[
      ['blocks',()=>!!colorFeedJob,plan=>feedColorToMax(plan)],
      ['candy',()=>candyFeedBusy,plan=>candyFeed(plan,true)],
      ['mine',()=>!!ugJob,plan=>startSearch(plan.mode,plan.scope,plan.ten,plan.recheck,plan.nextDay)]
    ];
    if(!enabled)return;
    const pending=definitions.filter(([kind])=>readMineResume(kind));
    if(!pending.length)return;
    if(!nativeReady()||NS.TabLock?.mine?.()===false||NS.CatchUp?.held){
      mineResumeTimer=setTimeout(()=>restoreMineTasks(true),1200);
      return;
    }
    for(const [kind,busy,start] of pending){
      const record=readMineResume(kind);
      if(!record||busy())continue;
      rememberMine(kind,null);
      if(record.account===trainerKey())void start(record.plan).catch(()=>{});
    }
  }
  let colorFeedJob=null;

  function colorFeedState({uid,stat}) {
    const game=NS.Game,model=pokeblockModel;
    const mon=typeof uid==='string'&&uid ? game.getMon?.(uid) : null;
    if(!mon)return {error:'所选宝可梦当前不可用。'};
    if(!model.ORDER.includes(stat))return {error:'请选择要提升的属性。'};
    const plan=model.planFeed(mon.taste,stat);
    const {block,item}=model.META[stat];
    const stock=Math.max(0,Number(game.itemCount?.(item))||0);
    const warnings={'none':'这只宝可梦尚未开启口味。','hate':'这只宝可梦讨厌这个口味。'};
    const changesOther=model.ORDER.some(key=>key!==stat&&Number(mon.taste?.up?.[key])>0);
    const error=warnings[plan.no]||(game.tastesOpen?.()===false?'当前还没解锁宝可方块喂养。':'');
    return {plan:{
      block,stock,steps:plan.steps,pct:plan.startPct,changesOther,error
    }};
  }

  async function feedColorToMax({uid,stat}={}) {
    const game=NS.Game,model=pokeblockModel;
    const result={used:0};
    if(colorFeedJob)return {...result,error:'已有一项方块喂养正在进行。'};
    if(!model.ORDER.includes(stat))return {...result,error:'请选择要提升的属性。'};
    if(typeof game.feedTaste!=='function'||typeof game.itemCount!=='function'){
      return {...result,error:'游戏喂养接口暂不可用，请刷新游戏。'};
    }
    if(typeof uid!=='string'||!uid||!game.getMon?.(uid)){
      return {...result,error:'所选宝可梦当前不可用，请重新选择。'};
    }
    const {item}=model.META[stat];
    if(NS.TASTES?.ITEM?.[stat]!==item){
      return {...result,error:'游戏的彩色方块规则已变化，请更新插件。'};
    }
    const job=colorFeedJob={cancelled:false};
    rememberMine('blocks',{uid,stat});
    try {
      for(let step=0;step<=80;step++){
        if(job.cancelled){result.reason='stopped';break;}
        if(NS.TabLock?.mine?.()===false)throw new Error('请在负责存档的游戏标签页喂养。');
        if(NS.CatchUp?.held)throw new Error('游戏正在补算离线进度。');
        const live=game.getMon(uid);
        if(!live)throw new Error('宝可梦当前不可用。');
        const taste=live.taste;
        if(!taste?.h)throw new Error('这只宝可梦尚未开启口味。');
        if(taste.h===stat)throw new Error('这只宝可梦讨厌这个口味。');
        const level=Number(taste.up?.[stat])||0;
        result.pct=Math.round(model.eff(level)*10000)/100;
        if(level>=model.CFG.MAX-1e-9){result.reason='full';break;}
        if(step===80)throw new Error('已达到本次喂养上限。');
        const before=game.itemCount(item);
        if(before<=0){result.reason='stock';break;}
        const outcome=game.feedTaste(uid,stat);
        const spent=before-game.itemCount(item);
        if(spent>0)result.used+=spent;
        if(!outcome?.t||spent!==1)throw new Error('游戏没有确认这次喂养。');
        result.pct=Math.round(model.eff(outcome.t.up?.[stat])*10000)/100;
        await new Promise(resolve=>setTimeout(resolve,80));
      }
    } catch(error) {
      result.error=String(error?.message||error);
    } finally {
      colorFeedJob=null;
      rememberMine('blocks',null);
      if(result.used)try{NS.App?.refresh?.();}catch{}
    }
    return result;
  }

  function pokeblockRead(options){
    if(options?.op==='feed-state')return colorFeedState(options);
    if(options?.op==='feed-stop'){
      if(colorFeedJob)colorFeedJob.cancelled=true;
      rememberMine('blocks',null);
      return {stopped:!!colorFeedJob};
    }
    const model=pokeblockModel,game=NS.Game,save=game.S;
    const owned=[...(save.mons||[]),...(save.pension?.mons||[]).map(entry=>entry.mon),
      ...(save.under?.slots||[]).flatMap(entry=>entry?.mons||[])].filter(mon=>typeof mon?.uid==='string'&&!mon.lent);
    const monName=mon=>({...monInfo(mon),uid:mon.uid,id:mon.id});
    const input={trainer:save.trainer,items:save.items,tower:save.tower,roll:(...args)=>game.fixedRoll(...args)};
    if(options?.op==='roster'){
      const card=openOwnedMonCard();
      const openMonUid=openOwnedMonUid(card,owned);
      return {
        mons:owned.map(mon=>({...monName(mon),tasteRevision:JSON.stringify([mon.td,mon.taste])})),inventory:model.inventory(input),stats:model.ORDER.map(key=>model.META[key]),
        openMonUid,openMonUncertain:!!card&&!openMonUid
      };
    }
    const like=model.ORDER.includes(options?.like)?options.like:'';
    const hates=Array.isArray(options.hates)?options.hates.filter(key=>model.ORDER.includes(key)&&(!like||key!==like)):[];
    const rule={like,hates,mode:options.mode==='exact'?'exact':'hate'};
    const prediction=row=>({step:row.step,taste:model.formatTaste(row.taste)});
    if(options.op==='scan'){
      const found=model.scanRoster(input,owned,{...rule,maxSteps:options.count,onlyUnopened:options.onlyUnopened===true});
      return {total:found.length,hits:found.slice(0,50).map(({mon,hit})=>({...monName(mon),...prediction(hit)}))};
    }
    if(options.followOpen&&openOwnedMonUid(openOwnedMonCard(),owned)!==options.uid){
      return {detailChanged:true,error:'游戏中的宝可梦详情已切换，请稍候重新识别。'};
    }
    const mon=owned.find(item=>item.uid===options.uid);
    if(!mon)return {error:'请先选择宝可梦。'};
    const limit=Math.max(1,Math.min(500,Math.floor(Number(options.count)||50)));
    const {rows,hits}=model.findMatches(input,mon,rule,limit,20);
    const plan=item=>item&&({rainbow:item.rainbow,color:item.color,bp:item.totalBp,milestones:item.milestones});
    const plans=like?(()=>{
      const {direct,bestBp,bestExact,bestFewRainbow}=model.comparePlans(input,mon,like,hates,limit);
      return [plan(direct),plan(bestBp),plan(bestExact),plan(bestFewRainbow)];
    })():[];
    return {current:model.formatTaste(mon.taste),used:Math.max(0,Math.floor(Number(mon.td)||0)),
      inventory:model.inventory(input),rows:rows.map(prediction),hits:hits.map(prediction),
      plans};
  }
  let eliteRoster=null;
  const ELITE_TEMP_BANS_KEY='spiderEliteTempBans';
  let eliteTempBanTimer=0;
  function readEliteTempBans(){
    try{
      const raw=localStorage.getItem(ELITE_TEMP_BANS_KEY);
      if(!raw)return null;
      const obj=JSON.parse(raw);
      return obj&&Array.isArray(obj.entries)?obj:null;
    }catch{return null;}
  }
  function writeEliteTempBans(snap){
    try{
      if(snap)localStorage.setItem(ELITE_TEMP_BANS_KEY,JSON.stringify(snap));
      else localStorage.removeItem(ELITE_TEMP_BANS_KEY);
    }catch{}
  }
  function restoreEliteTempBans(){
    clearInterval(eliteTempBanTimer);
    eliteTempBanTimer=0;
    const snap=readEliteTempBans();
    if(!snap)return {restored:0};
    const game=NS?.Game,save=game?.S;
    if(!game||!Array.isArray(save?.mons))return {restored:0};
    const byUid=new Map();
    for(const m of allOwnedMons(save))if(m?.uid)byUid.set(m.uid,m);
    let restored=0;
    for(const item of snap.entries){
      const mon=item?.uid?byUid.get(item.uid):null;
      if(!mon)continue;
      if(Array.isArray(item.prevBan)&&item.prevBan.length)mon.ban=[...item.prevBan];
      else delete mon.ban;
      restored++;
    }
    writeEliteTempBans(null);
    if(restored){
      try{game.save();}catch{}
      try{NS.App?.refresh?.();}catch{}
    }
    return {restored};
  }
  function watchEliteTempBans(){
    clearInterval(eliteTempBanTimer);
    eliteTempBanTimer=setInterval(()=>{
      const snap=readEliteTempBans();
      if(!snap||snap.manualRestore){clearInterval(eliteTempBanTimer);eliteTempBanTimer=0;return;}
      const adv=NS?.Game?.S?.adv;
      if(!adv)return;
      const inTarget=snap.mode==='league_elite'
        ?!!(adv.league&&(!snap.region||adv.league.reg===snap.region))
        :!!(adv.zone&&(!snap.zoneId||Number(adv.zone.id)===Number(snap.zoneId)));
      if(inTarget){
        if(!snap.started){snap.started=true;writeEliteTempBans(snap);}
        return;
      }
      if(snap.started){
        restoreEliteTempBans();
        return;
      }
      const inOtherFight=!!(adv.zone||adv.league||adv.event||adv.tower||adv.battle);
      if(inOtherFight){
        restoreEliteTempBans();
      }
    },1200);
  }
  setTimeout(()=>{
    const snap=readEliteTempBans();
    const adv=NS?.Game?.S?.adv;
    if(snap&&adv&&!adv.zone&&!adv.league&&!adv.battle&&!adv.pending)restoreEliteTempBans();
  },2500);
  function sweepUnavailable(game,target){
    const {mode,zoneId,region}=target;
    const inMining=new Set((game.S.under?.slots||[]).flatMap(slot=>(slot?.mons||[]).map(mon=>mon?.uid)));
    const inCandy=ugCandy();
    return mon=>{
      if(!mon.uid||inMining.has(mon.uid)||inCandy.has(mon.uid))return true;
      if(mode==='roam_team')return !!game.can(mon);
      if(mode==='league_elite')return !!game.can(mon,'region',region);
      return !!game.can(mon,'zone',zoneId);
    };
  }
  // 好友助战能用在传说首领、精英联盟和传说团体战；世界首领、糖果工厂、方块首领、对战塔和游走捕捉不能借
  function eliteLentTarget(target){
    const {mode,zoneId,region}=target||{};
    if(mode==='league_elite'&&typeof region==='string'&&region)return {region,reg:region};
    if((mode==='legend_elite'||mode==='mega_raid')&&Number.isSafeInteger(zoneId)&&zoneId>0){
      const zone=NS.LegendZones?.get?.(zoneId);
      if(zone&&!zone.wb)return {zoneId,reg:zone.region};
    }
    return null;
  }
  // 这只助战现在不能去打该目标的原因，能去时为空
  function eliteLentWhy(target,mon){
    const lend=NS.FriendLend,used=lend.st().used||{};
    if(lend.hereLock?.(target.reg))return '需要先赢得该地区的联盟，才能在这里借用好友的精灵';
    if(used[mon.uid])return '今天已经借用过';
    if(!ugLentRoom(mon.lent.from))return '今天向这位好友借用的数量已满';
    if(lend.lock(mon))return '它所属的地区还没有通关';
    try{
      if(target.zoneId?NS.Game.can(mon,'zone',target.zoneId):NS.Game.can(mon,'region',target.region))return '不符合该目标的上阵条件';
    }catch{return '暂时无法确认能否上阵';}
    return '';
  }
  const lentFriend=mon=>String(mon.lent?.name||'好友').split('#')[0];
  // 最近一次应用的队伍里借来的那只：打赢归还或好友撤下后，要重新配队才能继续
  let eliteLentApplied=null;
  function eliteLentGone(key){
    if(eliteLentApplied?.key!==key||NS.Game.S.eventTeams?.[key]?.includes(eliteLentApplied.uid))return false;
    eliteLentApplied=null;
    return true;
  }
  async function eliteBoxWithLent(options){
    const note=NS?.FriendLend?await ugLentRefresh():'';
    const box=eliteBox(options);
    if(note&&box.lent){
      if(ugLentLoaded())box.lent.note=note;
      else box.lent.reason=note.replace(/。$/,'');
    }
    return box;
  }
  function eliteBox(options){
    const game=NS?.Game,save=game?.S;
    if(!Array.isArray(save?.mons)||!game.DEX)return {error:'等待游戏载入仓库。'};
    const regions=['kanto','johto','hoenn','sinnoh','unova','kalos'];
    const bonus=Object.fromEntries(regions.map(region=>[region,Number(game.shinyDex?.(region)?.bonus)||0]));
    const sweepTarget=options?.sweepTarget;
    if(sweepTarget){
      const {mode,zoneId,region}=sweepTarget;
      const valid=mode==='roam_team'||(mode==='league_elite'&&typeof region==='string'&&region)||
        (mode==='legend_elite'&&Number.isSafeInteger(zoneId)&&zoneId>0);
      if(!valid)return {error:'无法确认扫荡目标的上阵条件。'};
    }
    const unavailable=sweepTarget?sweepUnavailable(game,sweepTarget):null;
    const includeMining=!sweepTarget&&!!options?.includeMining;
    const seenUids=new Set();
    const pool=[];
    for(const mon of save.mons){
      if(!mon||!Number.isInteger(mon.id)||!game.DEX[mon.id]||unavailable?.(mon))continue;
      if(mon.uid)seenUids.add(mon.uid);
      pool.push({mon,mining:false});
    }
    if(includeMining){
      for(const slot of save.under?.slots||[]){
        for(const mon of slot?.mons||[]){
          if(!mon||mon.lent||!Number.isInteger(mon.id)||!game.DEX[mon.id])continue;
          if(mon.uid&&seenUids.has(mon.uid))continue;
          if(mon.uid)seenUids.add(mon.uid);
          pool.push({mon,mining:true});
        }
      }
    }
    let lent=null;
    if(options?.lent===true){
      const target=eliteLentTarget(options.lendTarget),offers=ugLentOffers();
      const reasons=target?offers.map(mon=>eliteLentWhy(target,mon)):[];
      const ready=target?offers.filter((mon,index)=>!reasons[index]):[];
      for(const mon of ready)pool.push({mon,mining:false,lent:true});
      lent={count:ready.length,reason:ready.length?'':!ugLentLoaded()?'暂时读不到好友名单':!target?'这个目标不能借用好友的精灵':
        !offers.length?'好友目前没有放出助战':'没有可借的好友助战：'+reasons[0]};
    }
    const roster=pool.map(({mon,mining,lent})=>({mon,id:mon.id,mining,lent:!!lent}));
    const mons=roster.map(({mon,id,mining,lent})=>({
      id,level:mon.level,rank:Number(game.rankOf?.(mon)??mon.rank)||0,shiny:!!mon.shiny,mining,...(lent?{lent}:{}),
      taste:mon.taste?{h:mon.taste.h,up:mon.taste.up,n:mon.taste.n}:null
    }));
    const rosterId=crypto.randomUUID();
    eliteRoster={rosterId,trainer:trainerKey(),sweepTarget,entries:roster.map(({mon,id,mining,lent})=>({uid:mon.uid,from:mon.id,id,mining,name:game.DEX[id]?.name||'#'+id,
      ...(lent?{lent:ugLentKey(mon),friend:lentFriend(mon)}:{})}))};
    const choices=roster.map(({mon,id,mining,lent})=>({key:mon.uid,name:game.DEX[id].name||'#'+id,mining,...(lent?{lent:lentFriend(mon)}:{})}));
    let candy=null, bloc=null;
    try{
      const c=NS.CandyRun?.today?.();
      if(c?.type)candy={day:c.day||'',type:c.type};
      else void NS.CandyRun?.loadDay?.();
    }catch{}
    try{
      const b=NS.BlocBoss?.today?.();
      if(b?.boss&&b?.taste)bloc={day:b.day||'',boss:Number(b.boss),taste:String(b.taste),name:game.DEX?.[b.boss]?.name||''};
      else void NS.BlocBoss?.loadDay?.();
    }catch{}
    const clearedElite={};
    const shinyCaught={};
    const shinyFoes={};
    const openElite={};
    const openChroma={};
    const chromaStage={};
    const normalState={};
    const isRoam={};
    const openLeague={};
    for(const [zid,rec] of Object.entries(save.elite||{})){
      const idNum=Number(zid);
      const best=Number(NS.LegendZones?.eliteBest?.(idNum)??rec?.t)||0;
      if(best>0)clearedElite[String(zid)]=best;
    }
    try{
      const ownedShiny=new Set();
      for(const m of allOwnedMons(save)){
        if(!m?.shiny)continue;
        ownedShiny.add(Number(m.id));
      }
      for(const id of ownedShiny)shinyFoes[id]=true;
      for(const [id,entry] of Object.entries(save.dex||{}))if(entry?.shiny)shinyFoes[id]=true;
      const allZones=[...(NS.LegendZones?.ZONES||[]),...(NS.LegendZones?.ROAM_ZONES||[]),...(NS.LegendZones?.MEGA_ZONES||[])];
      for(const z of allZones){
        const zid=Number(z?.id);
        if(!zid)continue;
        const foe=Number(NS.LegendZones?.eliteFoe?.(z)||z.foe||zid);
        const stage=Number(NS.LegendZones?.chromaStage?.(zid))||0;
        if(stage>=3&&!(Array.isArray(z.forms)&&z.forms.length>1))shinyFoes[foe]=true;
        const hasShiny=!!shinyFoes[foe];
        if(hasShiny)shinyCaught[String(zid)]=true;
        chromaStage[String(zid)]=stage;
        const zState=String(NS.LegendZones?.state?.(z)||'locked');
        if(z.roam){
          isRoam[String(zid)]=true;
          if(zState==='done')normalState[String(zid)]='done';
          else if(NS.Roaming?.free?.(zid))normalState[String(zid)]='roam_open';
          else normalState[String(zid)]='locked';
        }else{
          normalState[String(zid)]=zState;
        }
        const isOpen=z.chromaOf?(stage===2&&!hasShiny):(NS.LegendZones?.eliteOpen?!!NS.LegendZones.eliteOpen(z):true);
        if(isOpen)openElite[String(zid)]=foe;
        if(isOpen&&(stage===1||stage===2)&&!hasShiny)openChroma[String(zid)]=true;
      }
    }catch{}
    const clearedLeague={};
    for(const [reg,rec] of Object.entries(save.eliteLeague||{})){
      const best=Number(rec?.t)||0;
      if(best>0)clearedLeague[reg]=best;
    }
    try{
      for(const {key} of NS.STORY?.REGIONS||[]){
        if(key)openLeague[key]=NS.LegendZones?.leagueOpen?!!NS.LegendZones.leagueOpen(key):true;
      }
    }catch{}
    return {mons,bonus,rosterId,choices,lent,daily:{candy,bloc},cleared:{elite:clearedElite,league:clearedLeague,shinyCaught,shinyFoes,openElite,openChroma,chromaStage,normalState,isRoam,openLeague}};
  }
  async function applyEliteTeam(options){
    const game=NS.Game, save=game.S;
    if(NS.TabLock?.mine?.()===false)return {error:'请在负责存档的游戏标签页应用队伍。'};
    const {rosterId,slots,mode='legend_elite',zoneId,region,silent=false,autoBan=false,manualRestore=false}=options||{};
    let target=null, maxSize=6, checkZone=null, zone=null, label='专属队伍', checkElite=false;
    if(mode==='legend_elite'||mode==='mega_raid'||mode==='world_boss'){
      const zid=mode==='world_boss'?493:zoneId;
      zone=Number.isSafeInteger(zid)&&zid>0?NS.LegendZones?.get?.(zid):null;
      if(!zone)return {error:'游戏进度中找不到所选首领。'};
      target=game.zoneTeam(zid);
      checkZone=zid;
      label=mode==='world_boss'?'世界首领（阿尔宙斯）队伍':mode==='mega_raid'?'传说团体战专属队伍':'首领专属队伍';
    }else if(mode==='league_elite'){
      if(typeof region!=='string'||!region)return {error:'缺少精英联盟地区信息，请重新模拟。'};
      target=game.eventTeam('league:'+region);
      checkElite=true;
      label='精英联盟专属队伍';
    }else if(mode==='candy'){
      const teamKey=NS.CandyRun?.TEAM_KEY;
      if(!teamKey)return {error:'当前游戏版本无法读取糖果工厂队伍。'};
      target=game.eventTeam(teamKey);
      maxSize=Number(NS.CONFIG?.CANDY_RUN?.TEAM)||6;
      label='糖果工厂专属队伍';
    }else if(mode==='bloc'){
      const teamKey=NS.BlocBoss?.TEAM_KEY;
      if(!teamKey)return {error:'当前游戏版本无法读取宝可方块首领队伍。'};
      target=game.eventTeam(teamKey);
      maxSize=Number(NS.CONFIG?.BLOC_BOSS?.TEAM)||10;
      label='宝可方块首领专属队伍';
    }else if(mode==='roam_team'){
      const sets=save.teamSets??={list:[[...(save.team||[])]],on:0};
      while(sets.list.length<5)sets.list.push(null);
      if(sets.on!=null&&sets.on>=0&&sets.on<sets.list.length){
        sets.list[sets.on]=[...(save.team||[])];
      }
      if(!Array.isArray(sets.list[4]))sets.list[4]=[];
      target=sets.list[4];
      label='5号位预设队伍（游走捕捉）';
    }else{
      return {error:'当前模式暂不支持一键应用。'};
    }
    if(!Array.isArray(target))return {error:'未能定位游戏内对应队伍槽位。'};
    if(!eliteRoster||rosterId!==eliteRoster.rosterId||eliteRoster.trainer!==trainerKey()||
      !Array.isArray(slots)||!slots.length||slots.length>maxSize){
      return {error:'仓库快照已失效，请重新模拟。'};
    }
    const sweepTarget=eliteRoster.sweepTarget;
    if(sweepTarget&&(sweepTarget.mode!==mode||(checkZone&&sweepTarget.zoneId!==checkZone)||
        (checkElite&&sweepTarget.region!==region)))return {error:'扫荡目标已变化，请重新模拟。'};
    const unavailable=sweepTarget?sweepUnavailable(game,sweepTarget):null;
    const miningNames=[];
    for(const slot of slots){
      const entry=Number.isInteger(slot?.index)?eliteRoster.entries[slot.index]:null;
      if(entry?.mining)miningNames.push((slot.shiny?'异色 ':'')+(entry.name||'#'+slot.id));
    }
    if(miningNames.length){
      return {error:'推荐阵容包含正在挖矿的宝可梦（'+miningNames.join('、')+'），请先从矿洞领回后再一键应用。'};
    }
    const team=[];
    const lentTarget=eliteLentTarget({mode,zoneId:checkZone,region});
    let lentUid='';
    if(slots.some(slot=>eliteRoster.entries[slot?.index]?.lent)){
      const roster=eliteRoster;
      await ugLentRefresh();
      if(eliteRoster!==roster)return {error:'仓库快照已失效，请重新模拟。'};
    }
    for(const slot of slots){
      const entry=Number.isInteger(slot?.index)?eliteRoster.entries[slot.index]:null;
      const uid=entry?.uid;
      const mon=uid&&(entry.lent?ugLentOffers():save.mons).find(item=>item.uid===uid);
      if(entry?.lent){
        const who='好友「'+entry.friend+'」的'+entry.name;
        if(lentUid)return {error:'一支队伍只能带一只好友助战，请重新模拟。'};
        if(!mon)return {error:who+'已经撤下，请重新模拟。'};
        const why=lentTarget?eliteLentWhy(lentTarget,mon):'这个目标不能借用好友的精灵';
        if(why)return {error:who+'现在不能借用：'+why+'。请重新模拟。'};
        if(ugLentKey(mon)!==entry.lent)return {error:who+'已发生变化，请重新模拟。'};
        lentUid=uid;
      }
      if(!mon||entry.id!==slot.id||mon.id!==entry.from||!!mon.shiny!==slot.shiny||team.includes(uid)){
        return {error:'推荐的宝可梦已发生变动，请重新模拟。'};
      }
      if(unavailable?.(mon))return {error:'推荐的宝可梦当前无法上阵，请重新模拟。'};
      if(checkZone){
        const why=game.can(mon,'zone',checkZone);
        if(why)return {error:'推荐阵容中有宝可梦无法加入该区域队伍：'+String(why)};
      }else if(mode==='roam_team'){
        const why=game.can(mon);
        if(why)return {error:'推荐阵容中有宝可梦无法加入 5 号位主队：'+String(why)};
      }
      if(game.holdsOne(team,mon)){
        return {error:'推荐阵容中存在重复个体或同队互斥（如多只 Mega）宝可梦，请重新模拟。'};
      }
      team.push(uid);
    }
    if(checkElite&&typeof game.eliteTeam==='function'&&game.eliteTeam(team).length!==team.length){
      return {error:'推荐阵容不符合精英联盟上阵规则，请重新模拟。'};
    }
    const previous=[...target];
    target.splice(0,target.length,...team);
    if(lentTarget)eliteLentApplied=lentUid?{key:lentTarget.zoneId?'zone:'+lentTarget.zoneId:'league:'+lentTarget.region,uid:lentUid}:null;
    if(mode==='roam_team'){
      save.teamSets.on=4;
      save.team=[...team];
      save.road=[...team];
      try{game.healTeam?.();}catch{}
    }
    let autoBanCount=0;
    if(autoBan&&(mode==='legend_elite'||mode==='league_elite'||mode==='roam_team')){
      restoreEliteTempBans();
      const entries=[];
      const dex=game.DEX||NS.DEX||{};
      for(let i=0;i<slots.length;i++){
        const uid=team[i];
        const mon=save.mons.find(item=>item.uid===uid);
        if(!mon)continue;
        const desired=Array.isArray(slots[i]?.banKeys)?[...new Set(slots[i].banKeys.map(String).filter(Boolean))]:[];
        const curBan=Array.isArray(mon.ban)?mon.ban.map(String):[];
        const same=desired.length===curBan.length&&desired.every((k,idx)=>k===curBan[idx]);
        if(same)continue;
        const baseId=NS.FORMS?.baseOf?.(mon.id);
        const sp=dex[mon.id]||(baseId?dex[baseId]:null);
        const rawLearn=typeof game.learnAllOf==='function'?game.learnAllOf(mon):null;
        const learn=Array.isArray(rawLearn)&&rawLearn.length?rawLearn:(Array.isArray(sp?.learnAll)?sp.learnAll:(Array.isArray(sp?.learn)?sp.learn:[]));
        const lv=Number(mon.level)||1;
        const learned=learn.filter(e=>Array.isArray(e)&&Number(e[0])<=lv&&e[1]);
        const validBan=learned.length?desired.filter(k=>learned.some(e=>e[1]===k)):desired;
        if(learned.length&&validBan.length&&!learned.some(e=>!validBan.includes(e[1])))continue;
        entries.push({uid:mon.uid,prevBan:curBan.length?[...curBan]:null});
        if(validBan.length)mon.ban=validBan;
        else delete mon.ban;
        autoBanCount++;
      }
      if(entries.length){
        writeEliteTempBans({mode,zoneId:checkZone||0,region:region||'',manualRestore:!!manualRestore,started:false,entries});
        if(!manualRestore)watchEliteTempBans();
      }
    }
    try{game.save();}
    catch(error){target.splice(0,target.length,...previous);throw error;}
    try{NS.App?.refresh?.();}catch{}
    const clickVisible=sel=>{
      const btn=document.querySelector(sel);
      if(btn&&!btn.disabled&&btn.getClientRects().length){btn.click();return true;}
      return false;
    };
    let opened=false;
    if(silent)return {applied:true,count:team.length,opened:false,label,autoBanCount};
    if(mode==='legend_elite'&&zone){
      try{
        NS.Screens?.map?.open?.(zone.region,'Z'+checkZone);
        const sel='#screen-map.active .mp-det [data-lz-team="'+checkZone+'"]';
        if(!document.querySelector(sel)?.getClientRects().length){
          document.querySelector('#screen-map.active .mp-row[data-ch="Z'+checkZone+'"]')?.click();
        }
        if(!document.querySelector(sel)?.getClientRects().length){
          document.querySelector('#screen-map.active .mp-det [data-lz-view="zone"]')?.click();
        }
        opened=clickVisible(sel);
      }catch{}
    }else if(mode==='league_elite'&&region){
      try{
        NS.Screens?.map?.open?.(region,'L');
        const sel='#screen-map.active .mp-det [data-lg-team="'+region+'"]';
        if(!document.querySelector(sel)?.getClientRects().length){
          document.querySelector('#screen-map.active .mp-row[data-ch="L"]')?.click();
        }
        if(!document.querySelector(sel)?.getClientRects().length){
          document.querySelector('#screen-map.active .mp-det [data-lg-view="elite"]')?.click();
        }
        opened=clickVisible(sel);
      }catch{}
    }else if(mode==='mega_raid'&&checkZone){
      try{
        NS.Screens?.raid?.open?.('mega');
        opened=clickVisible('[data-mr-team="'+checkZone+'"]');
      }catch{}
    }else if(mode==='world_boss'){
      try{
        NS.Screens?.raid?.open?.('wb');
        opened=clickVisible('[data-wbz-team]');
      }catch{}
    }else if(mode==='candy'){
      try{
        NS.Screens?.raid?.open?.('candy');
        opened=clickVisible('[data-cr-team]');
      }catch{}
    }else if(mode==='bloc'){
      try{
        NS.Screens?.raid?.open?.('bloc');
        opened=clickVisible('[data-bb-team]');
      }catch{}
    }
    return {applied:true,count:team.length,opened,label,autoBanCount};
  }
  // 蛋的结果有时由游戏服务器决定，那样就算不出来。看最近一颗孵出的蛋有没有服务器留下的标记
  function eggsByServer(){
    let last=null;
    for(const mon of NS.Game.ownedMons?.()||[]){
      if(mon.ek==null&&!mon.tw)continue;
      if(!last||(mon.caughtAt||0)>(last.caughtAt||0))last=mon;
    }
    return !!last&&(last.es!=null||!!last.esig||!!last.tsig);
  }
  // 对战塔的闪光蛋：名单和抽法与游戏一致，优先抽还没有闪光的家族，所以结果会随收藏变化
  let towerMemo=null;
  function towerEggs(){
    const G=NS.Game,S=G.S,tower=NS.Tower,floors=NS.CONFIG?.TOWER?.STEPS?.EGGS;
    if(!Array.isArray(floors)||typeof tower?.weekKey!=='function'||['fixedRoll','isDup','famPool','famRoot','nativeHome','regionDone'].some(name=>typeof G[name]!=='function')){
      return {error:'当前游戏版本无法读取对战塔的蛋。'};
    }
    if(tower.unlocked?.()===false)return {error:'对战塔还没有开放。'};
    const week=tower.weekKey(), waiting=Array.isArray(S.tower?.eggs)?S.tower.eggs:[], paid=Number(S.tower?.paid?.[week])||0;
    const owned=G.ownedMons();
    const key=[trainerKey(),week,paid,JSON.stringify(waiting),owned.length,owned.filter(mon=>mon.shiny).map(mon=>mon.id).join()].join('|');
    if(towerMemo?.key===key)return towerMemo.data;
    const evolved=new Set(Object.values(NS.EVOLUTIONS).flat().map(item=>item.to));
    const regions=NS.STORY.REGIONS.filter(item=>item.dex&&(item.key==='kanto'||G.regionDone(item.key)));
    const never=new Set([...NS.CONFIG.PENSION?.NO_EGG||[],...NS.CONFIG.ONLINE_TRADE?.QUEST||[]]);
    const all=NS.POKEDEX.filter(item=>G.DEX[item.id]&&!item.legendary&&!item.mythical&&!evolved.has(item.id)&&!never.has(item.id)&&
      regions.some(({dex})=>item.id>=dex[0]&&item.id<=dex[1])).map(item=>item.id);
    const pools=new Map(), family=id=>{
      const home=G.nativeHome(id,undefined);
      if(!pools.has(home)){
        const shiny=G.famPool(home,true);
        pools.set(home,{ids:new Set(shiny.map(mon=>mon.id)),roots:new Set(shiny.map(mon=>G.famRoot(mon.id)))});
      }
      return pools.get(home);
    };
    const fresh=all.filter(id=>!G.isDup({id,shiny:true},G.nativeHome(id,undefined)));
    const unseen=fresh.filter(id=>!family(id).ids.has(id));
    const newFamily=unseen.filter(id=>!family(id).roots.has(G.famRoot(id)));
    // 蛋按顺序打开，前一颗孵出的精灵会从后一颗的名单里去掉
    const got=new Set(), draw=({w,f})=>{
      const list=[newFamily,unseen,fresh].map(ids=>ids.filter(id=>!got.has(id))).find(ids=>ids.length)||(all.length?all:[25]);
      const id=[...list].sort((a,b)=>a-b)[Math.floor(G.fixedRoll('tower',w+':'+f)*list.length)]||25;
      got.add(id);
      return monInfo({id,shiny:true}).name;
    };
    const rows=waiting.map(egg=>({floor:egg.f,old:egg.w!==week,state:'waiting',name:draw(egg)}));
    for(const floor of floors){
      if(waiting.some(egg=>egg.w===week&&egg.f===floor))continue;
      if(paid<floor){rows.push({floor,state:'locked',name:draw({w:week,f:floor})});continue;}
      const mon=owned.find(item=>item.tw===week+':'+floor);
      rows.push({floor,state:'opened',name:mon?monInfo(mon).name:''});
    }
    const order={opened:0,waiting:1,locked:2};
    const data={rows:rows.sort((a,b)=>!!b.old-!!a.old||order[a.state]-order[b.state]||a.floor-b.floor)};
    towerMemo={key,data};
    return data;
  }
  // 是不是刺刺耳只看这是累计第几颗蛋，和亲代放在哪个位置、放了谁都无关。
  // 是不是闪光也按同一序号抽，只是概率随亲代变：闪光亲代更高，提前喂异色树果再翻倍
  let spikyMemo=null;
  function spikyPichu(){
    const game=NS.Game,save=game.S,config=NS.CONFIG?.PENSION?.SPIKY_PICHU;
    if(!config||typeof game.fixedRoll!=='function')return {error:'当前游戏版本无法读取刺刺耳皮丘规则。'};
    const pension=save.pension||{};
    const eggs=Array.isArray(pension.eggs)?pension.eggs:[];
    const result={matches:eggs.flatMap((egg,index)=>egg.id===config.form?[index+1]:[]),owned:!!game.owns?.(config.form),
      mixed:(game.pensionLayers?.()||[]).some(({mon})=>!config.parents.includes(mon.id))};
    const laid=Number.isFinite(pension.laid)?pension.laid:(Number(save.stats?.hatched)||0)+eggs.length;
    if(!Number.isSafeInteger(laid)||laid<0)return {...result,error:'暂未读到累计产蛋数，请刷新游戏页。'};
    // 排队等入栏的蛋会先占掉序号
    const first=laid+(Array.isArray(pension.wait)?pension.wait.length:0);
    const key=trainerKey()+'|'+first;
    if(spikyMemo?.key!==key){
      const {SHINY_PARENT_RATE:rate=0,SHINY_BERRY_MULT:boost=1}=NS.CONFIG.PENSION, found={};
      for(let offset=0;offset<10000&&!found.shiny;offset++){
        if(game.fixedRoll('egg',first+offset,2)>=config.rate)continue;
        const shine=game.fixedRoll('egg',first+offset,0);
        found.next??=offset+1;
        if(shine<rate*boost)found.berry??=offset+1;
        if(shine<rate)found.shiny=offset+1;
      }
      spikyMemo={key,found};
    }
    const {found}=spikyMemo;
    if(!found.next)return {...result,error:'未来 10000 颗都没有刺刺耳皮丘蛋。'};
    let berryName='异色树果';
    try{berryName=NS.UI.itemName(NS.CONFIG.PENSION.SHINY_BERRY)||berryName;}catch{}
    return {...result,...found,berryName};
  }
  let coyoteRaid, coyoteRoam, coyoteSession=0;
  let wildLog, wildObserver, wildSequence=0;
  const wildFailures=[];
  const wildMessage="Oh non ! <b>{mon}</b> s'est libéré et s'enfuit !";
  function watchWildCaptures(){
    if(typeof MutationObserver!=='function')return;
    const log=document.querySelector('#battle-log');
    if(!log||log===wildLog)return;
    wildObserver?.disconnect();
    wildLog=log;
    const seen=new WeakSet();
    wildObserver=new MutationObserver(()=>{
      const adv=ADV();
      if(!adv||document.hidden||NS.TabLock?.mine?.()===false||adv.zone||adv.event||adv.tower||adv.league)return;
      const mon=log.querySelector('b');
      if(!mon||seen.has(mon))return;
      const template=NS.I18n?.t?.(wildMessage,{mon:'{mon}'})||wildMessage;
      const text=log.cloneNode(true);
      text.querySelectorAll('small').forEach(node=>node.remove());
      const expected=template.replace(/<\/?b>/g,'').replace('{mon}',()=>mon.textContent);
      if(!template.includes('{mon}')||text.textContent.trim()!==expected.trim())return;
      seen.add(mon);
      wildFailures.push({id:++wildSequence,name:mon.textContent});
      if(wildFailures.length>20)wildFailures.shift();
    });
    wildObserver.observe(log,{childList:true,subtree:true});
  }
  const coyoteCount=value=>Number.isSafeInteger(value)&&value>=0?value:0;
  function coyoteMegaStatus(save,zone,battle){
    const key=zone.mch, foe=zone.foe;
    if(!NS.MegaChapters?.RAIDS?.some(raid=>raid.key===key)||typeof NS.Mega?.found!=='function'){
      coyoteRaid=null;
      return {active:false};
    }
    const wins=coyoteCount(save.mega?.r?.[key]), round=coyoteCount(zone.tries)||1;
    const normal=!!NS.Mega.found(key,false), shiny=!!NS.Mega.found(key,true), complete=normal&&shiny;
    const fighting=battle?.megaRaid===key;
    if(coyoteRaid?.zone!==zone||wins<coyoteRaid.wins||round<coyoteRaid.round){
      coyoteRaid={zone,wins,round,fighting,complete,session:++coyoteSession,pendingWins:0,failures:0};
    }else{
      const newWins=wins-coyoteRaid.wins, advanced=round-coyoteRaid.round;
      const winsToMatch=coyoteRaid.pendingWins+newWins;
      const losses=coyoteRaid.fighting?Math.max(0,advanced-winsToMatch):0;
      const lastStone=complete&&!coyoteRaid.complete&&newWins>0?1:0;
      if(!coyoteRaid.complete&&(!complete||lastStone)){
        coyoteRaid.failures+=newWins+losses-lastStone;
      }
      Object.assign(coyoteRaid,{wins,round,complete,pendingWins:Math.max(0,winsToMatch-advanced),
        fighting:fighting||(!advanced&&coyoteRaid.fighting)});
    }
    return {active:true,zone:zone.id,foe,mode:'mega',session:coyoteRaid.session,
      name:NS.Game.DEX?.[foe]?.name||key,failures:coyoteRaid.failures,normal,shiny,complete};
  }
  function coyoteStatus(){
    const save=NS.Game.S, zone=save.adv?.zone, battle=save.adv?.battle;
    if(document.hidden||NS.TabLock?.mine?.()===false){
      coyoteRoam=coyoteRaid=null;
      return {active:false,available:false};
    }
    if(zone?.mch){
      coyoteRoam=null;
      return coyoteMegaStatus(save,zone,battle);
    }
    coyoteRaid=null;
    if(!zone){
      const enemy=battle?.roam&&battle.enemies?.[0], species=NS.Game.DEX?.[enemy?.id];
      if(species?.legendary||species?.mythical){
        coyoteRoam={active:true,zone:0,foe:enemy.id,mode:enemy.shiny?'roam-shiny':'roam',
          name:species.name,failures:coyoteCount(save.legTries?.[enemy.id])};
        return coyoteRoam;
      }
      const previous=coyoteRoam;
      coyoteRoam=null;
      if(previous){
        const failures=coyoteCount(save.legTries?.[previous.foe]);
        if(failures>previous.failures)return {...previous,failures};
      }
      return {active:false,idle:true};
    }
    coyoteRoam=null;
    const foe=zone.foe, species=NS.Game.DEX?.[foe], target=NS.LegendZones?.get?.(zone.id);
    if(!(species?.legendary||species?.mythical)||!target||zone.elite&&zone.chroma!==2)return {active:false};
    const mode=zone.chroma===2?'elite-shiny':'legend';
    const shinyProgress=save.elite?.[zone.id]?.cx;
    const failures=mode==='elite-shiny'?(shinyProgress?.tries??0)-(shinyProgress?.caught?1:0):save.legTries?.[foe];
    return {active:true,zone:zone.id,foe,mode,name:species.name,failures:coyoteCount(failures)};
  }
  let candyFeedBusy=false, candyFeedCancelled=false;
  function candyState(){
    const game=NS?.Game, save=game?.S, cfg=NS?.CONFIG;
    if(!game||!save?.mons||typeof game.xpForNext!=='function'||typeof game.expCandyXp!=='function'){
      return {error:'等待游戏载入糖果与经验规则。'};
    }
    const maxRank=Number(cfg?.UNDERGROUND?.RANK_MAX)||5;
    const maxLv=Number(cfg?.MAX_LEVEL)||100;
    const xp=[];
    for(let rank=0;rank<=maxRank;rank++){
      const row=[0];
      for(let lv=1;lv<maxLv;lv++)row[lv]=game.xpForNext(lv,{rank});
      xp.push(row);
    }
    const expKeys=['exp-candy-s','exp-candy-m','exp-candy-xl','exp-candy-big'];
    const values={};
    for(const k of expKeys)values[k]=game.expCandyXp(k);
    const items={};
    for(const k of [...expKeys,'rare-candy'])items[k]=Math.max(0,Math.floor(Number(game.itemCount?.(k)??save.items?.[k])||0));
    const mons=(save.mons||[]).filter(m=>m&&typeof m.uid==='string'&&Number(m.level||0)<maxLv).map(m=>{
      const dex=game.DEX?.[m.id];
      return {
        uid:m.uid,
        id:m.id,
        name:dex?.name||('#'+m.id),
        shiny:!!m.shiny,
        legendary:!!(dex?.legendary||dex?.mythical),
        level:Math.max(1,Math.floor(Number(m.level)||1)),
        xp:Math.max(0,Number(m.xp)||0),
        rank:Math.max(0,Math.floor(Number(game.rankOf?.(m)??m.rank)||0))
      };
    });
    return {xp,values,items,mons,busy:candyFeedBusy};
  }
  async function candyFeed(options,resuming=false){
    const game=NS?.Game;
    const result={used:{},level:null,error:null,cancelled:false};
    if(candyFeedBusy)return {...result,error:'已有喂糖操作正在进行，请稍后重试。'};
    if(NS.TabLock?.mine?.()===false)return {...result,error:'请在负责存档的游戏标签页执行喂糖。'};
    candyFeedBusy=true;
    candyFeedCancelled=false;
    try{
      if(!game||typeof game.useItem!=='function'||typeof game.itemCount!=='function'||typeof game.getMon!=='function'){
        throw new Error('游戏喂糖入口尚未就绪，请刷新游戏。');
      }
      const keys=['exp-candy-big','exp-candy-xl','exp-candy-m','exp-candy-s','rare-candy'];
      const counts={};
      let total=0;
      for(const key of keys){
        const n=Number(options?.items?.[key]||0);
        if(!Number.isSafeInteger(n)||n<0)throw new Error('糖果数量无效。');
        counts[key]=n;
        total+=n;
      }
      if(!total)throw new Error('没有可喂食的库存糖果。');
      const uid=String(options?.uid||'');
      const mon=game.getMon(uid);
      if(!mon)throw new Error('宝可梦当前不可用。');
      const snap=JSON.stringify([mon.id,Number(game.rankOf?.(mon)??mon.rank)||0]);
      if(options?.snapshot&&snap!==options.snapshot)throw new Error('宝可梦形态或阶数已变化，请刷新后再喂。');
      if(keys.some(k=>game.itemCount(k)<counts[k]))throw new Error('糖果库存已变化，请刷新后再喂。');
      const bagBlock=game.bagOk?.(mon);
      if(bagBlock)throw new Error(typeof bagBlock==='string'?bagBlock:'游戏当前限制对该宝可梦使用糖果。');

      const requestedTarget=Number(options?.expTarget);
      const expTarget=Number.isInteger(requestedTarget)&&requestedTarget>=(resuming?1:mon.level)&&requestedTarget<=100
        ?requestedTarget:Math.max(mon.level,100-counts['rare-candy']);
      const remaining={...counts};
      const saveRemaining=()=>rememberMine('candy',{uid,items:remaining,snapshot:snap,expTarget});
      let used=0;
      saveRemaining();
      for(const key of keys){
        for(let n=0;n<counts[key];){
          if(NS.CatchUp?.held)throw new Error('游戏正在补算离线进度，请稍后重试。');
          const batchSave=NS.CatchUp?.held===false&&typeof game.holdSave==='function'&&typeof game.save==='function';
          const end=Math.min(counts[key],n+(batchSave?10:1));
          let attempted=false;
          if(batchSave)game.holdSave(true);
          try{
            for(;n<end;n++){
              if(candyFeedCancelled||used>=1000){result.cancelled=true;return result;}
              const live=game.getMon(uid);
              if(!live)throw new Error('宝可梦已不可用，喂食已停止。');
              if(live.level>=100||(game.capped&&game.capped(live)))return result;
              if(key!=='rare-candy'&&live.level>=expTarget){n=counts[key];remaining[key]=0;break;}
              if(key==='rare-candy'&&live.level<expTarget)throw new Error('实际升级低于方案预期，神奇糖果暂不使用，请重新计算。');
              const before=game.itemCount(key);
              attempted=true;
              const outcome=game.useItem(uid,key);
              const after=game.itemCount(key);
              if(after<before){result.used[key]=(result.used[key]||0)+(before-after);used+=before-after;remaining[key]=Math.max(0,remaining[key]-(before-after));}
              if(!outcome||after!==before-1)throw new Error('游戏未确认正常喂食，已停止。');
            }
          }finally{
            if(batchSave){
              game.holdSave(false);
              if(attempted)game.save();
            }
          }
          if(attempted){saveRemaining();await new Promise(resolve=>setTimeout(resolve,0));}
        }
      }
    }catch(error){
      result.error=String(error?.message||error);
    }finally{
      try{result.level=game?.getMon?.(String(options?.uid||''))?.level??null;}catch{}
      candyFeedBusy=false;
      rememberMine('candy',null);
      try{if(Object.keys(result.used).length)NS.App?.refresh?.();}catch{}
    }
    return result;
  }
  function moveLabel(key){
    const mv=NS?.Game?.MOVES?.[key]||NS?.MOVES?.[key];
    const raw=mv?.name||key;
    try{const tr=NS?._t?.(raw);return tr&&tr!==raw?tr:raw;}catch{return raw;}
  }
  function banList(){
    const game=NS?.Game,save=game?.S;
    if(!game||!Array.isArray(save?.mons))return {error:'等待游戏载入仓库。'};
    const seen=new Set();
    const mons=[];
    const push=(mon,where)=>{
      if(!mon||!Array.isArray(mon.ban)||!mon.ban.length)return;
      if(mon.uid){if(seen.has(mon.uid))return;seen.add(mon.uid);}
      const dex=game.DEX?.[mon.id];
      const rank=Number(game.rankOf?.(mon)??mon.rank)||0;
      mons.push({
        uid:mon.uid||'',
        id:Number(mon.id)||0,
        name:dex?.name||('#'+mon.id),
        shiny:!!mon.shiny,
        level:Number(mon.level)||1,
        rank,
        where,
        bans:mon.ban.map(k=>({key:String(k),name:moveLabel(String(k))}))
      });
    };
    for(const m of save.mons)push(m,'box');
    for(const p of save.pension?.mons||[])push(p?.mon,'pension');
    for(const s of save.under?.slots||[])for(const m of s?.mons||[])if(m&&!m.lent)push(m,'mining');
    mons.sort((a,b)=>(b.shiny-a.shiny)||(b.rank-a.rank)||(b.level-a.level)||(a.id-b.id));
    return {total:mons.length,mons};
  }
  function banOpen(options){
    const uid=String(options?.uid||'');
    if(!uid)return {error:'缺少宝可梦标识。'};
    const game=NS?.Game;
    if(!game?.getMon?.(uid))return {error:'该宝可梦目前不在仓库（可能在培育屋或挖矿中），请先领回后再查看。'};
    if(typeof NS?.UI?.monDetail!=='function')return {error:'当前游戏界面暂不支持直接打开详情页。'};
    try{
      NS.UI.monDetail(uid,[uid]);
      return {opened:true};
    }catch(e){
      return {error:'打开精灵详情失败：'+String(e?.message||e)};
    }
  }
  function allOwnedMons(save){
    const seen=new Set(), list=[];
    const push=m=>{if(!m||!m.uid||seen.has(m.uid))return;seen.add(m.uid);list.push(m);};
    for(const m of save?.mons||[])push(m);
    for(const p of save?.pension?.mons||[])push(p?.mon);
    for(const s of save?.under?.slots||[])for(const m of s?.mons||[])if(m&&!m.lent)push(m);
    return list;
  }
  function banClearAll(){
    const game=NS?.Game,save=game?.S;
    if(!game||!Array.isArray(save?.mons))return {error:'等待游戏载入仓库。'};
    if(NS.TabLock?.mine?.()===false)return {error:'请在负责存档的游戏标签页操作。'};
    let clearedMons=0,clearedMoves=0;
    for(const m of allOwnedMons(save)){
      if(Array.isArray(m.ban)&&m.ban.length){
        clearedMons++;
        clearedMoves+=m.ban.length;
        delete m.ban;
      }
    }
    if(clearedMons){
      try{game.save();}catch{}
      try{NS.App?.refresh?.();}catch{}
    }
    return {clearedMons,clearedMoves};
  }
  function banMoveAll(moveKey){
    const key=String(moveKey||'stun-spore');
    const game=NS?.Game,save=game?.S;
    if(!game||!Array.isArray(save?.mons))return {error:'等待游戏载入仓库。'};
    if(NS.TabLock?.mine?.()===false)return {error:'请在负责存档的游戏标签页操作。'};
    let affected=0,already=0,skippedOnly=0;
    const dex=game.DEX||NS.DEX||{};
    for(const m of allOwnedMons(save)){
      const baseId=NS.FORMS?.baseOf?.(m.id);
      const sp=dex[m.id]||(baseId?dex[baseId]:null);
      const rawLearn=typeof game.learnAllOf==='function'?game.learnAllOf(m):null;
      const learn=Array.isArray(rawLearn)&&rawLearn.length?rawLearn:(Array.isArray(sp?.learnAll)?sp.learnAll:(Array.isArray(sp?.learn)?sp.learn:[]));
      const lv=Number(m.level)||1;
      const learned=learn.filter(entry=>Array.isArray(entry)&&Number(entry[0])<=lv&&entry[1]);
      const knows=learned.some(entry=>entry[1]===key);
      if(!knows)continue;
      const curBan=Array.isArray(m.ban)?m.ban:[];
      if(curBan.includes(key)){already++;continue;}
      const nextBan=[...curBan,key];
      const hasOther=learned.some(entry=>!nextBan.includes(entry[1]));
      if(!hasOther){skippedOnly++;continue;}
      m.ban=nextBan;
      affected++;
    }
    if(affected){
      try{game.save();}catch{}
      try{NS.App?.refresh?.();}catch{}
    }
    return {affected,already,skippedOnly};
  }
  function banStatusMovesAll(statusType){
    const fallback={
      paralysis:['stun-spore','thunder-wave','glare'],
      poison:['poison-powder','poison-gas','toxic'],
      confusion:['confuse-ray','supersonic','sweet-kiss']
    };
    const game=NS?.Game,save=game?.S;
    if(!game||!Array.isArray(save?.mons))return {error:'等待游戏载入仓库。'};
    if(NS.TabLock?.mine?.()===false)return {error:'请在负责存档的游戏标签页操作。'};
    const movesDb=NS.MOVES||game.MOVES||{};
    const statusDb=NS.Status?.MOVES||null;
    const targetMoves=new Set();
    if(statusDb&&typeof statusDb==='object'){
      for(const [mKey,info] of Object.entries(statusDb)){
        if(!Array.isArray(info)||info[0]!==statusType)continue;
        const mv=movesDb[mKey];
        if(mv&&(Number(mv.power)>0||(mv.cat&&mv.cat!=='status')))continue;
        targetMoves.add(mKey);
      }
    }
    if(!targetMoves.size){
      for(const mKey of (fallback[statusType]||[]))targetMoves.add(mKey);
    }
    let affected=0,affectedMoves=0,already=0,skippedOnly=0;
    const dex=game.DEX||NS.DEX||{};
    for(const m of allOwnedMons(save)){
      const baseId=NS.FORMS?.baseOf?.(m.id);
      const sp=dex[m.id]||(baseId?dex[baseId]:null);
      const rawLearn=typeof game.learnAllOf==='function'?game.learnAllOf(m):null;
      const learn=Array.isArray(rawLearn)&&rawLearn.length?rawLearn:(Array.isArray(sp?.learnAll)?sp.learnAll:(Array.isArray(sp?.learn)?sp.learn:[]));
      const lv=Number(m.level)||1;
      const learned=learn.filter(entry=>Array.isArray(entry)&&Number(entry[0])<=lv&&entry[1]);
      const matching=[...new Set(learned.map(entry=>entry[1]).filter(k=>targetMoves.has(k)))];
      if(!matching.length)continue;
      const curBan=Array.isArray(m.ban)?[...m.ban]:[];
      let addedHere=0;
      let blockedHere=false;
      for(const k of matching){
        if(curBan.includes(k)){already++;continue;}
        const candidate=[...curBan,k];
        if(!learned.some(entry=>!candidate.includes(entry[1]))){
          blockedHere=true;
          continue;
        }
        curBan.push(k);
        addedHere++;
      }
      if(addedHere){
        m.ban=curBan;
        affected++;
        affectedMoves+=addedHere;
      }else if(blockedHere){
        skippedOnly++;
      }
    }
    if(affected){
      try{game.save();}catch{}
      try{NS.App?.refresh?.();}catch{}
    }
    return {affected,affectedMoves,already,skippedOnly};
  }
  function banStunSpore(options){
    if(options?.statusType)return banStatusMovesAll(String(options.statusType));
    return banMoveAll(options?.moveKey||'stun-spore');
  }
  function craftRankCheck(){
    const game=NS?.Game,save=game?.S,ug=NS?.Underground;
    if(!game||!Array.isArray(save?.mons)||!game.DEX)return {error:'等待游戏载入仓库。'};
    const gems=save.under?.gems||{};
    const seen=new Set();
    const mons=[];
    const maxRank=Number(NS.CONFIG?.UNDERGROUND?.RANK_MAX)||5;
    const gemOf=(type,tier)=>Math.max(0,Math.floor(Number(gems[type+':'+tier])||0));
    const effectiveOf=(type,tier)=>{
      const g0=gemOf(type,0),g1=gemOf(type,1),g2=gemOf(type,2);
      if(tier===0)return {direct:g0,total:g0,craftable:0,g0,g1,g2};
      if(tier===1){const c=Math.floor(g0/3);return {direct:g1,total:g1+c,craftable:c,g0,g1,g2};}
      if(tier===2){const t1=g1+Math.floor(g0/3);const c=Math.floor(t1/3);return {direct:g2,total:g2+c,craftable:c,g0,g1,g2};}
      const gx=gemOf(type,tier);
      return {direct:gx,total:gx,craftable:0,g0,g1,g2};
    };
    for(const m of allOwnedMons(save)){
      if(!m||!Number.isInteger(m.id)||!game.DEX[m.id]||seen.has(m.uid))continue;
      seen.add(m.uid);
      const dex=game.DEX[m.id];
      const rank=Math.max(0,Math.min(maxRank,Number(game.rankOf?.(m)??m.rank)||0));
      let tier=0;
      try{
        const rk=ug?.rankOf?.(m);
        const firstKey=rk?.kinds?.[0]?.key;
        if(typeof firstKey==='string'&&firstKey.includes(':'))tier=Number(firstKey.split(':')[1])||0;
        else if(typeof ug?.gemTier==='function'){
          const tVal=ug.gemTier(m.id);
          tier=typeof tVal==='number'?tVal:0;
        }
      }catch{}
      const types=Array.isArray(dex.types)?dex.types:[];
      let direct=0,total=0,craftable=0;
      const byType=[];
      for(const tp of types){
        const e=effectiveOf(tp,tier);
        direct+=e.direct;total+=e.total;craftable+=e.craftable;
        byType.push({type:tp,direct:e.direct,craftable:e.craftable,total:e.total,g0:e.g0,g1:e.g1,g2:e.g2});
      }
      let legend=false;
      try{legend=!!game.isLegend?.(m.id);}catch{}
      mons.push({
        uid:m.uid,id:m.id,name:dex.name||('#'+m.id),
        shiny:!!m.shiny,fav:!!m.fav,legend,level:Number(m.level)||1,rank,tier,types,
        direct,craftable,total,byType
      });
    }
    mons.sort((a,b)=>(b.fav-a.fav)||(b.shiny-a.shiny)||(b.legend-a.legend)||(b.rank-a.rank)||(b.level-a.level)||(a.id-b.id));
    return {mons,maxRank};
  }
  function zoneEnter(options){
    const id=Number(options?.id), tier=Math.max(0,Math.floor(Number(options?.tier)||0));
    if(!Number.isSafeInteger(id)||id<=0)return {error:'无效的区域编号'};
    if(typeof NS?.Screens?.adventure?.goZone!=='function')return {error:'游戏区域入口尚未就绪'};
    try{
      const ok=!!NS.Screens.adventure.goZone(id,tier);
      if(ok)try{NS.App?.show?.('adventure');}catch{}
      return {entered:ok,error:ok?null:'目标神兽区域当前无法进入'};
    }catch(e){
      return {error:'返回原区域失败：'+String(e?.message||e)};
    }
  }
  function ugApplyCalculationPreset(bay,uids,start){
    const G=NS.Game, st=ugState();
    if(!st||!Array.isArray(uids)||uids.length!==3)return false;
    const b=ugBays(st).find(y=>y.bay===bay);
    const candy=ugCandy();
    const mons=uids.map(u=>G.getMon(u));
    const effStart=ugStarts(st).includes(Number(start))?Number(start):1;
    if(!b||(b.slot&&!b.prog?.done)||mons.some(m=>!m||st.used[m.uid]||candy.has(m.uid)||m.lent&&ugLentWhy(st,m)))return false;
    if(!ugCanGo(mons.map(mon=>({mon}))))return false;
    for(const y of ugBays(st)){
      const team=y.bay===bay?null:G.S.eventTeams?.[ugTeamKey(y.bay)];
      if(Array.isArray(team))for(let i=team.length-1;i>=0;i--)if(uids.includes(team[i]))team.splice(i,1);
    }
    const team=G.eventTeam(ugTeamKey(bay));
    team.splice(0,team.length,...uids);
    G.save();
    ugFromWant.delete(bay);
    if(!ugPickFrom(st,bay,effStart)&&ugFromOf(st,bay)!==effStart) {
      const runN = Number.isInteger(st.U.n) ? st.U.n : 0;
      manualFromWant.set(bay,{trainer:trainerKey(),runN,theme:b.next,start:effStart,uids:uids.slice()});
    }
    try{NS.App.refresh();}catch{}
    return true;
  }
  function ugTenChoice(bay,scope,selection){
    const st=ugState(), result=ugResults.ten;
    if(!st||st.left<=0||result?.day!==st.day||!ugMatches(result,scope))return null;
    if(!Number.isSafeInteger(selection?.scenario)||!Number.isSafeInteger(selection?.action))return null;
    const action=result.plan?.schedules?.scenarios?.[selection.scenario]?.actions?.[selection.action];
    const team=selection.backup===true?action?.backup:action;
    if(action?.kind!=='send'||action.bay!==bay||action.runN!==selection.runN||
        action.th!==selection.theme||team?.teamKey!==selection.teamKey||
        team.result?.start!==selection.start||typeof team.teamKey!=='string')return null;
    const uids=team.teamKey.split('|');
    if(uids.length!==3||new Set(uids).size!==3)return null;
    return {st,result,action,team,uids};
  }
  function ugApplyTenAction(bay,scope,selection){
    const found=ugTenChoice(bay,scope,selection);
    if(!found)return false;
    const {result,action,team,uids}=found;
    if(!ugApplyPreset(bay,uids,team.result.start,{runN:action.runN,theme:action.th}))return false;
    if(selection.backup===true)ugReplaceTrip(result,selection,{...action,teamKey:team.teamKey,result:team.result,
      end:action.at+team.result.duration,lent:null,lentKey:null,backup:null,switched:true},uids.map(uid=>NS.Game.getMon(uid)));
    return true;
  }
  // 只换掉方案里的一趟，其他趟次不动
  function ugReplaceTrip(result,selection,next,mons){
    const {schedules,steps}=result.plan, scenario=schedules.scenarios[selection.scenario], old=scenario.actions[selection.action];
    scenario.rewards=scenario.rewards.map((v,i)=>v-(old.result.rewards[i]||0)+(next.result.rewards[i]||0));
    scenario.actions=scenario.actions.map(action=>action===old?next:action);
    for(const [key,team] of [[next.teamKey,mons],[next.backup?.teamKey,next.backup?.mons]])if(key&&team)schedules.teams[key]=safeTeam(team);
    if(next.backup)next.backup={teamKey:next.backup.teamKey,result:next.backup.result};
    const step=selection.scenario===0&&steps.find(item=>item.runN===old.runN);
    if(step&&mons)Object.assign(step,{mons,start:next.result.start,floors:next.result.depth,at:[next.result.depth],
      startOptions:step.verified?[next.result]:[]});
    ugSavePlan(owner,result);
  }
  // 在沙盒里重算一趟。没有沙盒就不猜结果
  async function ugRerunTrip(mons,th,runN,scope,ten){
    const st=ugState(), job={done:0,total:1,stop:false,ten,scope,lent:mons.filter(m=>m.lent)};
    await ugPrepareSandbox(job);
    if(!job.useSandbox)throw new Error('sandbox unavailable');
    const starts=ugStarts(st).filter(s=>s<=ugScanDepthOf(scope.scanDepth));
    return {st,job,options:await ugRunPool(starts,start=>ugSimExact(mons,th,start,runN,job),job)};
  }
  let ugChecking=false;
  const ugLentTitle=mon=>`借来的「${monInfo(mon).name}」（好友 ${ugLentFriend(mon)}）`;
  const UG_APPLIED='已应用，出发仍由你确认。';
  // 应用含助战的队伍：刷新名单后再核对。没变就应用；属性变了只重算这一趟；不能用了就说明原因，不自动换人
  async function ugApplyLentStep(bay,scope,customStart,expectedRunN){
    const pick=()=>{
      const st=ugState(), best=ugMatches(ugResults.plan,scope)?ugResults.plan:null;
      return {st,best,step:st&&ugLive(st,best).by.get(bay)};
    };
    const first=pick(), was=first.step&&ugLentIn(first.step.mons);
    if(!was)return ugApply(bay,scope,customStart,expectedRunN)?UG_APPLIED:'';
    const note=await ugLentRefresh(), {st,best,step}=pick();
    if(!step||step!==first.step)return '排班已有变化，请重新点击应用。';
    const check=ugLentCheck(st,was);
    if(check.state==='unknown')return note||check.reason+'，请稍后再试。';
    if(check.state==='gone')return ugLentTitle(was)+'不能用了：'+check.reason+'。请重新计算当前栏位。';
    if(check.state==='ok')return ugApply(bay,scope,customStart,expectedRunN)?note+UG_APPLIED:'';
    const start=customStart||step.start, before=step.startOptions?.find(o=>o.start===start);
    const mons=step.mons.map(m=>m.lent?check.mon:m), runN=Math.max(st.U.n||0,step.trip||0);
    const {options}=await ugRerunTrip(mons,step.th,runN,scope,false);
    if(pick().step!==step)return '排班已有变化，请重新点击应用。';
    const after=options.find(o=>o.start===start), top=options.reduce((a,b)=>ugScoreOpt(b)>ugScoreOpt(a)?b:a);
    const same=after?.passed&&(!before||after.supreme>=before.supreme&&after.legend>=before.legend);
    const shown=same?after:top;
    Object.assign(step,{mons,startOptions:options,start:shown.start,floors:shown.depth,at:[shown.depth]});
    ugSavePlan(owner,best);
    const changed=ugLentTitle(was)+'有变化：'+check.reason+'。已重算这一栏，';
    if(!same)return changed+'收益比原来低，请看过新结果后再决定是否应用。';
    return ugApply(bay,scope,start,expectedRunN)?changed+'收益没有降低，'+UG_APPLIED:'';
  }
  async function ugApplyLentTen(bay,scope,selection){
    const first=ugTenChoice(bay,scope,selection);
    if(!first)return '';
    const was=first.action.lent;
    if(!was)return ugApplyTenAction(bay,scope,selection)?UG_APPLIED:'';
    const note=await ugLentRefresh(), found=ugTenChoice(bay,scope,selection);
    if(found?.action!==first.action)return '排班已有变化，请重新点击应用。';
    const {st,result,action,uids}=found, check=ugLentCheck(st,was);
    if(check.state==='unknown')return note||check.reason+'，请稍后再试。';
    if(check.state==='ok')return ugApplyTenAction(bay,scope,selection)?note+UG_APPLIED:'';
    const stillSame=()=>ugTenChoice(bay,scope,selection)?.action===action;
    // 备用队：原来那支还能用就保留，否则现在重新找
    const backupOf=async job=>{
      const candy=ugCandy(), ready=action.backup?.teamKey.split('|').map(uid=>NS.Game.getMon(uid));
      if(ready?.every(m=>m&&!st.used[m.uid]&&!candy.has(m.uid)))return {...action.backup,mons:ready};
      const busy=result.plan.schedules.scenarios[selection.scenario].actions
        .filter(a=>a.kind==='send'&&a!==action&&a.runN>action.runN).flatMap(a=>[...a.teamKey.split('|'),...(a.backup?.teamKey.split('|')||[])]);
      return ugFindBackup(st,job,{th:action.th,runN:action.runN,busy});
    };
    const advise=next=>next.backup?'可以点「改用备用队」，或点「核验本趟」重新安排。':'没有合适的备用队，请点「核验本趟」重新安排。';
    if(check.state==='gone'){
      const job={done:0,total:1,stop:false,ten:true,scope,lent:[]};
      await ugPrepareSandbox(job);
      let backup=action.backup;
      if(job.useSandbox)try{backup=await backupOf(job);}catch{}
      if(!stillSame())return '排班已有变化，请重新点击应用。';
      const next={...action,backup};
      ugReplaceTrip(result,selection,next,null);
      return ugLentTitle(was)+'不能用了：'+check.reason+'。'+advise(next);
    }
    const mons=uids.map(uid=>uid===was.uid?check.mon:NS.Game.getMon(uid));
    if(mons.some(m=>!m))return '队伍里有成员已经不在仓库，请点「核验本趟」重新安排。';
    const {options,job}=await ugRerunTrip(mons,action.th,action.runN,scope,true);
    const passed=options.filter(o=>o.passed&&o.duration>0&&Array.isArray(o.rewards));
    const changed=ugLentTitle(was)+'有变化：'+check.reason+'。';
    if(!passed.length){
      let backup=action.backup;
      try{backup=await backupOf(job);}catch{}
      if(!stillSame())return '排班已有变化，请重新点击应用。';
      ugReplaceTrip(result,selection,{...action,backup},null);
      return changed+'重算后这支队伍打不过起始层。'+advise({backup});
    }
    if(!stillSame())return '排班已有变化，请重新点击应用。';
    const old=action.result, better=o=>o.rewards[0]>old.rewards[0]||o.rewards[0]===old.rewards[0]&&o.rewards[1]>=old.rewards[1];
    const again=passed.find(o=>o.start===old.start&&better(o))||passed.reduce((a,b)=>ugScoreOpt(b)>ugScoreOpt(a)?b:a);
    const next={...action,result:ugTripDetail(again),end:action.at+again.duration,lent:check.mon,lentKey:ugLentKey(check.mon)};
    ugReplaceTrip(result,selection,next,mons);
    if(!better(again))return changed+'已重算本趟，收益比原来低，请看过新结果后再决定是否应用。';
    return ugApplyTenAction(bay,scope,{...selection,start:again.start})?changed+'已重算本趟，收益没有降低，'+UG_APPLIED:'';
  }
  // 手动排班的队伍在插件页面里算，这里只负责核对
  async function ugApplyLentPreset(bay,options){
    const was=options?.lentMon;
    if(!was?.lent||!options.uids?.includes(was.uid))return {ok:false,notice:'缺少助战精灵的记录，请重新搜队。'};
    const note=await ugLentRefresh(), st=ugState();
    if(!st)return {ok:false,notice:'请先打开一次游戏内的地下通道页面。'};
    const check=ugLentCheck(st,was);
    if(check.state==='unknown')return {ok:false,notice:note||check.reason+'，请稍后再试。'};
    if(check.state==='gone')return {ok:false,notice:ugLentTitle(was)+'不能用了：'+check.reason+'。请重新搜队。'};
    if(check.state==='changed')return {ok:false,notice:ugLentTitle(was)+'有变化：'+check.reason+'。原来的层数已不准，请重新搜队。'};
    const ok=ugApplyPreset(bay,options.uids,options.start,options);
    return {ok,notice:ok?note+'已应用队伍与起始层，出发仍由你确认。':'无法应用。请检查趟次、主题、起始层、栏位和精灵状态。'};
  }
  async function ugHandleLent(op,scope,{bay,options,start,runN,day}){
    if(!ugOpen())return {error:'地下通道尚未开放。'};
    if(op==='lend'){
      const note=await ugLentRefresh(), st=ugState(), mons=st?ugLentReady(st):[];
      const room=Object.fromEntries(mons.map(m=>[m.lent.from,ugLentRoom(m.lent.from)]));
      return {lend:{note,mons,room}};
    }
    const preset=op==='apply-preset';
    const fail=text=>preset?{ok:false,notice:text}:{...snapshot(day,scope),notice:text};
    if(!Number.isInteger(bay)||bay<0||bay>=12||NS.TabLock?.mine?.()===false)return fail('无法应用，请在当前正在使用的游戏页面操作。');
    if(ugJob||ugChecking)return fail(ugJob?'计算结束后可以应用。':'正在核对好友助战，请稍候。');
    ugChecking=true;
    try{
      if(preset)return await ugApplyLentPreset(bay,options);
      const from=Number(start);
      notice=await(op==='apply'?ugApplyLentStep(bay,scope,Number.isInteger(from)&&from>0?from:null,runN):ugApplyLentTen(bay,scope,options))
        ||'无法应用，请刷新计划并检查栏位与精灵状态。';
      return snapshot(day,scope);
    }catch{return fail('核对好友助战时没有完成重算，请稍后再试。');}
    finally{ugChecking=false;}
  }
  function ugApplyPreset(bay,uids,start,expected){
    const G=NS.Game, st=ugState();
    if(!st||!Array.isArray(uids)||uids.length!==3||new Set(uids).size!==3)return false;
    if(expected?.day!==undefined&&(st.day!==expected.day||st.left<=0||ugJob))return false;
    const b=ugBays(st).find(y=>y.bay===bay);
    if(!Number.isInteger(expected?.runN)||typeof expected.theme!=='string')return false;
    {
      const runN=Number.isInteger(st.U.n)&&st.U.n>=0?st.U.n:0;
      if(runN!==expected.runN||b?.slot||b?.next!==expected.theme||!ugStarts(st).includes(Number(start)))return false;
    }
    const candy=ugCandy();
    const mons=uids.map(u=>G.getMon(u));
    const effStart=ugStarts(st).includes(Number(start))?Number(start):1;
    if(mons.some(m=>!m||st.used[m.uid]||candy.has(m.uid)||G.can(m,'region','sinnoh')||m.lent&&ugLentWhy(st,m)))return false;
    if(!ugCanGo(mons.map(mon=>({mon}))))return false;
    for(const y of ugBays(st)){
      const team=y.bay===bay?null:G.S.eventTeams?.[ugTeamKey(y.bay)];
      if(Array.isArray(team))for(let i=team.length-1;i>=0;i--)if(uids.includes(team[i]))team.splice(i,1);
    }
    const team=G.eventTeam(ugTeamKey(bay));
    team.splice(0,team.length,...uids);
    G.save();
    const applied = { trainer: trainerKey(), runN: expected.runN, theme: expected.theme,
      start: effStart, uids: uids.slice() };
    manualFromWant.delete(bay);
    if(!ugPickFrom(st,bay,effStart)&&ugFromOf(st,bay)!==effStart)manualFromWant.set(bay,applied);
    try{NS.App.refresh();}catch{}
    return true;
  }
  function eatBerryForFam(options){
    const game=NS?.Game, save=game?.S;
    const fam=Array.isArray(options?.fam)?options.fam:[];
    if(!game||!save||!fam.length)return {ate:false};
    const tier=typeof game.tierIndex==='function'?game.tierIndex(fam[0]):0;
    const berry=tier===0?'cheri-berry':tier===1?'bluk-berry':tier===2?'nanab-berry':'';
    if(!berry)return {ate:false};
    const have=Number(save.items?.[berry])||0;
    if(have<=0)return {ate:false,reason:'库存不足'};
    const cur=save.buffs?.rare;
    const now=typeof game.time==='function'?game.time():Date.now();
    const left=cur&&cur.key===berry?Math.max(0,Number(cur.until||0)-now):0;
    if(left>=30*60*1000)return {ate:false,berry,left};
    const btn=document.querySelector('.bag-cell.berry[data-k="'+berry+'"]');
    if(btn&&!btn.disabled&&btn.getClientRects().length){
      btn.click();
      return {ate:true,berry};
    }
    return {ate:false,berry};
  }
  function ensureRoamBerry(){
    const game=NS?.Game, save=game?.S;
    if(!game||!save)return {ate:false};
    const now=typeof game.time==='function'?game.time():Date.now();
    const cur=typeof game.buff==='function'?game.buff('roam',now):save.buffs?.roam;
    const left=cur?Math.max(0,Number(cur.until||0)-now):0;
    if(left>=60*60*1000)return {ate:false,left};
    const have=typeof game.itemCount==='function'?Number(game.itemCount('rowap-berry'))||0:(Number(save.items?.['rowap-berry'])||0);
    if(have<=0)return {ate:false,left,reason:'库存不足'};
    if(typeof game.useBuffBerry==='function'){
      const res=game.useBuffBerry('rowap-berry');
      if(res){
        try{game.save?.();}catch{}
        try{NS.App?.refresh?.();}catch{}
        return {ate:true,left:Math.max(0,Number(res.until||0)-now)};
      }
    }
    return {ate:false,left};
  }
  function eliteStartBattle(options){
    const mode=String(options?.mode||'');
    const adv=NS?.Screens?.adventure;
    if(!adv)return {error:'游戏冒险界面尚未就绪'};
    try{
      if(mode!=='roam_normal'&&eliteLentGone(mode==='league_elite'?'league:'+options?.region:'zone:'+Number(options?.zoneId))){
        return {lentGone:true,error:'借来的宝可梦已经归还，需要重新配队'};
      }
      if(mode==='legend_normal'){
        const zid=Number(options?.zoneId);
        const z=NS.LegendZones?.get?.(zid);
        if(!z)return {error:'找不到目标传说神兽'};
        const st=String(NS.LegendZones?.state?.(z)||'locked');
        if(st==='done')return {caught:true};
        if(st!=='open')return {error:st==='sealed'?'该神兽需先解谜开门':(st==='closed'||st==='wait')?'该神兽当前时段/天气未开放':'该神兽尚未解锁'};
        adv.goZone(zid,0);
        const zone=NS.Game.S.adv?.zone;
        if(Number(zone?.id)!==zid||zone.elite||zone.chroma)return {error:'游戏未进入目标普通捕捉区域'};
        return {started:true,zoneId:zid};
      }
      if(mode==='roam_normal'){
        const zid=Number(options?.zoneId);
        const z=NS.LegendZones?.get?.(zid);
        if(!z||!z.roam)return {error:'找不到目标游走神兽'};
        const st=String(NS.LegendZones?.state?.(z)||'locked');
        if(st==='done')return {caught:true};
        const berry=ensureRoamBerry();
        const active=NS.Roaming?.update?.()||[];
        const loc=active.find(x=>Number(x.id)===zid);
        if(!loc){
          if(String(NS.LegendZones?.state?.(z)||'')==='done')return {caught:true};
          return {error:'该游走神兽暂未刷新或尚未解锁'};
        }
        const curAdv=NS?.Game?.S?.adv;
        const needGo=!curAdv||Number(curAdv.chapter)!==Number(loc.ch)||!!curAdv.zone||!!curAdv.event||!!curAdv.league||!!curAdv.tower;
        if(needGo){
          adv.goChapter(loc.ch);
          try{NS.App?.show?.('adventure');}catch{}
        }
        const chObj=NS.STORY?.CHAPTERS?.[loc.ch];
        const chName=chObj?.name?String(chObj.name):('章节 #'+loc.ch);
        return {started:true,chapter:loc.ch,chapterName:chName,until:loc.until,ateBerry:!!berry.ate,berryLeftMs:berry.left||0};
      }
      if(mode==='legend_elite'){
        const zid=Number(options?.zoneId), tier=Math.max(1,Math.floor(Number(options?.tier)||1));
        const z=NS.LegendZones?.get?.(zid);
        if(!z)return {error:'找不到目标传说首领'};
        if(Array.isArray(z.forms)&&z.forms.length>1&&Number.isInteger(options.foeId)&&
            Number(NS.LegendZones?.eliteFoe?.(z))!==options.foeId){
          return {error:'当前首领形态已变化，请重新模拟。'};
        }
        if(tier<=5&&NS.LegendZones?.eliteCan&&!NS.LegendZones.eliteCan(zid,tier))return {error:'该首领档位尚未开放'};
        if(tier===6&&NS.LegendZones?.chromaStage){
          const liveStage=Number(NS.LegendZones.chromaStage(zid))||0;
          if(liveStage<1)return {error:'该首领异色挑战尚未开放'};
          if(liveStage>=3)return {caught:true};
          if(options?.allowCatch===false&&liveStage===2)return {raidReady:true};
        }
        adv.goZone(zid,tier);
        const zone=NS.Game.S.adv?.zone;
        const actualTier=zone?.chroma?6:Number(zone?.elite);
        if(Number(zone?.id)!==zid||actualTier!==tier)return {error:'游戏未进入目标神兽战斗'};
        return {started:true,zoneId:zid};
      }
      if(mode==='league_elite'){
        const region=String(options?.region||''), tier=Math.max(1,Math.floor(Number(options?.tier)||1));
        if(!region)return {error:'缺少联盟地区'};
        if(NS.LegendZones?.leagueCan&&!NS.LegendZones.leagueCan(region,tier))return {error:'该联盟档位尚未开放'};
        adv.goLeague(region,tier);
        try{NS.App?.show?.('adventure');}catch{}
        if(!NS.Adventure?.state?.league)return {error:'游戏未进入该地区的精英联盟'};
        return {started:true};
      }
      return {error:'该模式不支持一键出发'};
    }catch(e){
      return {error:'启动挑战失败：'+String(e?.message||e)};
    }
  }
  function eliteBattleState(){
    const adv=NS?.Game?.S?.adv;
    if(!adv)return {error:'游戏冒险界面尚未就绪'};
    const zone=adv.zone;
    const chroma=Number(zone?.chroma)||0;
    const throws=chroma?Number(NS.LegendZones?.cxOf?.(zone.id,zone.foe)?.tries)||0:0;
    return {inBattle:!!(zone||adv.league||adv.battle||adv.pending),zoneId:zone?.id||0,leagueReg:adv.league?.reg||'',chroma,throws};
  }
  function eliteLeaveChromaCatch(options){
    const adv=NS?.Game?.S?.adv;
    if(!adv?.zone||Number(adv.zone.chroma)!==2||Number(adv.zone.id)!==Number(options?.zoneId))return {left:false};
    try{
      if(typeof NS.Adventure?.leaveZone==='function'){
        NS.Adventure.leaveZone();
        try{NS.App?.refresh?.();}catch{}
        return {left:true};
      }
    }catch{}
    return {left:false};
  }
  let legacyMine;
  const legacyOperations = new Set(['status', 'plan', 'recommend', 'stop', 'apply']);
  const calculationOperations=new Set(['debug-log','status','plan','plan-ten','plan-next','verify-ten','recommend','stop','apply','apply-preset','apply-ten','clear-ten','clear-slots','export-schedule','import-schedule','lend']);
  function ugScopeOf(msg){
    const {op}=msg;
    const corePct=[100,75,50,25].includes(Number(msg.corePct))?Number(msg.corePct):100;
    const deepMode=['auto','allow','exclude','fill'].includes(msg.deepMode)?msg.deepMode:'exclude';
    const excludedUids=Array.isArray(msg.excludedUids)?msg.excludedUids.map(String):[];
    return {deepMode,excludeDeep:deepMode==='exclude',start150:false,fastMode:false,legendPriority:true,corePct,
      scanDepth:ugScanDepthOf(msg.scanDepth),capDepth:msg.capDepth===true,lend:msg.lend===true,excludedUids,
      ten:msg.ten===true||op==='plan-ten'||op==='plan-next'||op==='verify-ten'};
  }
  const operations=new Set(['apply-preset','reports','pokeblock','elite-box','elite-apply','elite-restore-bans','elite-leave-catch','elite-start-battle','elite-battle-state','spiky-pichu','coyote-status','candy-state','candy-feed','candy-stop','ban-list','ban-open','ban-clear-all','ban-stun-spore','craft-rank-check','eat-berry','zone-enter']);
  window.addEventListener('message',event=>{
    if(event.source!==window||event.origin!==location.origin)return;
    const {type,id,op,bay,options,enabled,day,calculation}=event.data||{};
    if(type==='spider-mine-resume-settings'){restoreMineTasks(enabled===true);return;}
    if(type==='pc-ch:eta-setting'){
      try { setUgReturnTime(enabled === true); } catch {}
      return;
    }
    if(type==='pc-ch:debug'){
      if(enabled!==true||ugTrace.on)return;
      ugTrace.on=true;
      for(const name of ['visibilitychange','freeze','resume'])document.addEventListener(name,()=>ugNote(name,{visible:document.visibilityState}));
      // 只记本模块自己的报错
      window.addEventListener('error',e=>{if(/mine-/.test(e.filename||''))ugNote('报错',{message:String(e.message).slice(0,300),line:e.lineno});});
      window.addEventListener('unhandledrejection',e=>{const message=ugErrorText(e.reason);if(/mine-/.test(message))ugNote('报错',{message});});
      ugNote('日志开启');
      return;
    }
    const isCalculation=calculation===true&&calculationOperations.has(op);
    const isLegacy = isCalculation && event.data.legacy === true;
    if(isCalculation&&typeof id==='string'&&op==='debug-log'){
      let data;
      try{data=ugTraceExport();}catch(error){data={error:'日志整理失败：'+ugErrorText(error)};}
      window.postMessage({type:'pc-ch:d',id,data},location.origin);
      return;
    }
    if((isCalculation&&op!=='status')||op==='apply-preset')ugNote('操作',{op,legacy:isLegacy,bay,options,start:event.data.start,runN:event.data.runN,
      ten:event.data.ten,deepMode:event.data.deepMode,lend:event.data.lend,corePct:event.data.corePct,scanDepth:event.data.scanDepth,capDepth:event.data.capDepth,excluded:event.data.excludedUids?.length});
    if(type!=='pc-ch:r'||typeof id!=='string'||(!isCalculation&&!operations.has(op)))return;
    const colorFeed=op==='pokeblock'&&options?.op==='feed';
    if(op==='candy-feed'||op==='elite-apply'||colorFeed){
      (async()=>{
        let data;
        try{
          if(!nativeReady())data={error:'暂未读到游戏运行数据，请刷新游戏页。'};
          else if(colorFeed)data=await feedColorToMax(options);
          else data=op==='candy-feed'?await candyFeed(options):await applyEliteTeam(options);
        }catch{
          data={error:colorFeed?'喂养失败，请刷新重试。':op==='elite-apply'?'游戏队伍接口暂不可用，请刷新后重新模拟。':'喂糖失败，请刷新重试。'};
        }
        window.postMessage({type:'pc-ch:d',id,data},location.origin);
      })();
      return;
    }
    if(op==='elite-box'&&options?.lent===true){
      void eliteBoxWithLent(options).catch(()=>({error:'好友助战数据暂时不可用，请稍后重试。'}))
        .then(data=>window.postMessage({type:'pc-ch:d',id,data},location.origin));
      return;
    }
    if(!isLegacy&&(op==='lend'||options?.lent===true&&['apply','apply-ten','apply-preset'].includes(op))){
      (async()=>{
        let data;
        try{
          if(!nativeReady())data={error:'暂未读到游戏运行数据，请刷新游戏页。'};
          else{
            mineMonitoringActive=true;
            if(isCalculation)calculationActive=true;
            monitor();
            data=await ugHandleLent(op,ugScopeOf(event.data),{bay,options,start:event.data.start,runN:event.data.runN,day:typeof day==='string'?day:''});
          }
        }catch{data={error:'好友助战数据暂时不可用，请打开游戏内地下通道后重试。'};}
        window.postMessage({type:'pc-ch:d',id,data},location.origin);
      })();
      return;
    }
    let data;
    try{
      if(op==='elite-box')data=eliteBox(options);
      else if(op==='candy-stop'){candyFeedCancelled=true;rememberMine('candy',null);data={cancelled:true};}
      else if(!nativeReady())data={error:isCalculation?'计算版尚未读到游戏数据，请刷新官网并打开游戏内的地下通道。':'暂未读到游戏运行数据，请刷新游戏页。'};
      else if(op==='candy-state')data=candyState();
      else if(op==='ban-list')data=banList();
      else if(op==='ban-open')data=banOpen(options);
      else if(op==='ban-clear-all')data=banClearAll();
      else if(op==='ban-stun-spore')data=banStunSpore(options);
      else if(op==='craft-rank-check')data=craftRankCheck();
      else if(op==='eat-berry')data=eatBerryForFam(options);
      else if(op==='elite-start-battle')data=eliteStartBattle(options);
      else if(op==='elite-battle-state')data=eliteBattleState();
      else if(op==='elite-restore-bans')data=restoreEliteTempBans();
      else if(op==='elite-leave-catch')data=eliteLeaveChromaCatch(options);
      else if(op==='zone-enter')data=zoneEnter(options);
      else if(op==='spiky-pichu')data={...spikyPichu(),tower:towerEggs(),server:eggsByServer()};
      else if(op==='coyote-status'){
        watchWildCaptures();
        data={...coyoteStatus(),wildFailures:[...wildFailures]};
      }
      else if(op==='pokeblock')data=pokeblockRead(options);
      else if(op==='reports'){
        mineMonitoringActive=true;
        monitor();
        data=readMineReports(typeof day==='string'?day:'');
      }
      else if (isLegacy) {
        if (!legacyOperations.has(op)) throw Error('旧版不支持此操作');
        legacyMine ||= window.SpiderCreateLegacyMine(NS, { ADV, trainerKey, shinyBase, store, ugSbCall });
        data = legacyMine.handle(event.data, !!ugJob || ugChecking);
      }
      else if(isCalculation){
        mineMonitoringActive=true;
        calculationActive=true;
        monitor();
        if(op==='stop' && (typeof event.data.ten!=='boolean' || (ugJob && !!ugJob.ten===event.data.ten))){
          if(ugJob)ugJob.stop=true;
          if(typeof event.data.ten!=='boolean')legacyMine?.stop();
          rememberMine('mine',null);
        }
        const scope=ugScopeOf(event.data);
        let blocked='';
        if(['plan','plan-ten','plan-next','recommend','verify-ten'].includes(op)){
          if(ugJob && !!ugJob.ten!==scope.ten)blocked='另一项排班正在计算，请等它结束后再开始。';
          else if(ugChecking)blocked='正在核对好友助战，请稍候。';
          else if(legacyMine?.busy())blocked='旧版地下通道正在计算，请等它结束。';
          else if(ugOpen()){
            if(op==='verify-ten')void verifyTenTrip(scope);
            else if(op==='plan-next'){
              if(ugNextDay(ugState()))void startSearch('plan',scope,true,false,true);
              else blocked='今天的次数用完后才能提前排班。';
            }
            else void startSearch(op==='plan-ten'?'plan':op,scope,op==='plan-ten');
          }
        }
        const clearing=op==='clear-ten'||op==='clear-slots';
        const clearBlocked=clearing&&ugJob&&!!ugJob.ten===(op==='clear-ten');
        if(clearing&&!clearBlocked)clearSavedSchedule(op==='clear-ten');
        if(op==='export-schedule'){
          data=exportSavedSchedule(options?.ten===true);
          window.postMessage({type:'pc-ch:d',id,data},location.origin);
          return;
        }
        if(op==='import-schedule'){
          const targetTen=options?.ten===true;
          if(ugJob&&!!ugJob.ten===targetTen){
            data={ok:false,error:'请先停止当前排班计算，再导入方案。'};
          }else{
            const res=importSavedSchedule(targetTen,options?.text,scope);
            data=res.ok?{ok:true,snapshot:snapshot(typeof day==='string'?day:'',scope)}:res;
          }
          window.postMessage({type:'pc-ch:d',id,data},location.origin);
          return;
        }
        if(op==='apply'||op==='apply-preset'||op==='apply-ten'){
          const allowed=Number.isInteger(bay)&&bay>=0&&bay<12&&NS.TabLock?.mine?.()!==false;
          const start=Number(event.data.start);
          const ok=allowed&&!ugJob&&!ugChecking&&(op==='apply'
            ? ugApply(bay,scope,Number.isInteger(start)&&start>0?start:null,event.data.runN)
            : op==='apply-ten'?ugApplyTenAction(bay,scope,options)
            : ugApplyCalculationPreset(bay,options?.uids,options?.start));
          ugNote('应用结果',{op,bay,ok,busy:!!ugJob||ugChecking});
          notice=ok?(op==='apply-ten'?'已应用该趟队伍和起始层，出发仍由你确认。':'已应用队伍，出发仍由你确认。')
            :'无法应用，请刷新计划并检查栏位与精灵状态。';
        }
        data=snapshot(typeof day==='string'?day:'',scope);
        if(blocked)data.notice=blocked;
        if(clearing)data.notice=clearBlocked?'请先停止当前排班计算，再清空保存方案。':'';
      }
      else if(op==='apply-preset'){
        const allowed=Number.isInteger(bay)&&bay>=0&&bay<12&&NS.TabLock?.mine?.()!==false;
        const ok=allowed&&ugApplyPreset(bay,options?.uids,options?.start,options);
        data={ok,notice:ok?'已应用队伍与起始层，出发仍由你确认。':'无法应用。请检查趟次、主题、起始层、栏位和精灵状态。'};
      }
    }catch{
      const error=op==='elite-apply'?'游戏队伍接口暂不可用，请刷新后重新模拟。':
        op==='pokeblock'?'宝可方块数据暂不可用。':'地下通道数据暂时不可用，请打开游戏内地下通道后重试。';
      data={error};
    }
    window.postMessage({type:'pc-ch:d',id,data},location.origin);
  });

  // ---- 培育屋「寄放中」满级经验时间显示（严格按游戏原版 pensionTick / feedFamily 规则推算） ----
  let penEtaObserver=null, penEtaScreen=null, penEtaSnapshot=null;
  function formatPenEta(ms){
    if(!Number.isFinite(ms)||ms<=0)return '距满级 00:00';
    const totalMin=Math.max(0,Math.ceil(ms/60000));
    const h=Math.floor(totalMin/60);
    const m=totalMin%60;
    return '距满级 '+String(h).padStart(2,'0')+':'+String(m).padStart(2,'0');
  }
  function calcPenMonEta(slot,allSlots){
    const G=NS?.Game, P=NS?.CONFIG?.PENSION;
    const mon=slot?.mon;
    if(!G||!P||!mon)return null;
    if(typeof G.eggMaker==='function'&&G.eggMaker(mon))return null;
    if(Number(mon.level)>=100)return {ms:0,max:true};
    if(typeof G.candyXp!=='function'||typeof G.xpForNext!=='function')return null;
    const famId=typeof G.candyFamily==='function'?G.candyFamily(mon.id):mon.id;
    const col=typeof G.collection==='function'?G.collection(mon.reg):(G.S?.mons||[]);
    const shinyMult=Number(P.SHINY_CANDY_MULT)||10;
    const tickMs=(Number(P.CANDY_MIN)||5)*60000;
    // 统计同家族同地区寄放在培育屋里的全部贡献者（闪光 ×10，普通 ×1）
    let totalVo=0;
    for(const s of allSlots){
      const m=s?.mon;
      if(!m||(typeof G.eggMaker==='function'&&G.eggMaker(m)))continue;
      const fId=typeof G.candyFamily==='function'?G.candyFamily(m.id):m.id;
      if(fId===famId&&m.reg===mon.reg)totalVo+=m.shiny?shinyMult:1;
    }
    if(totalVo<=0)totalVo=mon.shiny?shinyMult:1;

    // 逐轮模拟（每 5 分钟一轮）：candyXp 随当前等级动态增长，且同家族其他成员先满级后剩余成员平分比例自动提升
    const members=[];
    let target=null;
    for(const m of (Array.isArray(col)?col:[])){
      if(!m||Number(m.level)>=100)continue;
      const fId=typeof G.candyFamily==='function'?G.candyFamily(m.id):m.id;
      if(fId!==famId)continue;
      const rec={mon:m,lv:Math.max(1,Math.floor(Number(m.level)||1)),xp:Math.max(0,Number(m.xp)||0),isTarget:m.uid===mon.uid};
      members.push(rec);
      if(rec.isTarget)target=rec;
    }
    if(!target){
      target={mon,lv:Math.max(1,Math.floor(Number(mon.level)||1)),xp:Math.max(0,Number(mon.xp)||0),isTarget:true};
      members.push(target);
    }

    let ticks=0;
    const MAX_TICKS=10000;
    while(target.lv<100&&ticks<MAX_TICKS){
      const active=members.filter(m=>m.lv<100);
      if(!active.length)break;
      ticks++;
      const nActive=active.length;
      for(const m of active){
        const baseXp=Number(G.candyXp({...m.mon,level:m.lv}))||0;
        const gain=Math.round(baseXp*totalVo/nActive);
        if(gain<=0){
          if(m.isTarget)return null;
          continue;
        }
        m.xp+=gain;
        while(m.lv<100){
          const need=Number(G.xpForNext(m.lv,m.mon))||0;
          if(need<=0||m.xp<need)break;
          m.xp-=need;
          m.lv++;
        }
      }
    }
    if(target.lv<100)return null;
    const now=typeof G.time==='function'?G.time():Date.now();
    const lastTick=Number(G.S?.pension?.tick)||now;
    const liveDelta=Math.max(0,Math.min(tickMs,now-lastTick));
    const carried=Math.max(0,Math.min(tickMs,(Number(slot.candy)||0)+liveDelta));
    const totalMs=Math.max(0,ticks*tickMs-carried);
    return {ms:totalMs,max:false};
  }
  function updatePenXpEta(){
    const screen=document.getElementById('screen-pension');
    if(screen!==penEtaScreen){
      penEtaObserver?.disconnect();
      penEtaScreen=screen;
      penEtaSnapshot=null;
      if(screen){
        penEtaObserver=new MutationObserver(records=>{
          if(records.some(record=>record.type==='childList'||record.target===screen))updatePenXpEta();
        });
        penEtaObserver.observe(screen,{attributes:true,attributeFilter:['class'],childList:true,subtree:true});
      }else penEtaObserver=null;
    }
    if(!screen)return;
    const enabled=document.documentElement.dataset.spiderPenXpEta==='1';
    if(!enabled||!screen.classList.contains('active')){
      penEtaSnapshot=null;
      if(!enabled)screen.querySelectorAll('.spider-pen-eta').forEach(tag=>tag.remove());
      penEtaObserver?.takeRecords();
      return;
    }
    const res=screen.querySelector('#pen-res');
    if(!res||!nativeReady())return;
    const now=Date.now();
    try{
      if(!penEtaSnapshot){
        if(NS.CatchUp?.held)return;
        const slots=Array.isArray(NS.Game.S.pension?.mons)?NS.Game.S.pension.mons:[];
        penEtaSnapshot=new Map();
        for(const slot of slots){
          const uid=slot?.mon?.uid;
          const info=uid?calcPenMonEta(slot,slots):null;
          if(info)penEtaSnapshot.set(String(uid),{end:now+info.ms,max:info.max});
        }
      }
      for(const card of res.querySelectorAll('.pen-res[data-uid]')){
        const name=card.querySelector('.meta > b');
        if(!name)continue;
        const info=penEtaSnapshot.get(card.dataset.uid);
        let tag=name.querySelector('.spider-pen-eta');
        if(!info){
          tag?.remove();
          continue;
        }
        const text=info.max?'已满级':formatPenEta(info.end-now);
        const cls='spider-pen-eta'+(info.max?' is-max':'');
        if(!tag){
          tag=document.createElement('span');
          tag.className=cls;
          tag.textContent=text;
          name.appendChild(tag);
        }else if(tag.textContent!==text){
          tag.textContent=text;
        }
      }
    }catch{}finally{
      penEtaObserver?.takeRecords();
    }
  }
  window.addEventListener('spider-pen-eta-toggle',updatePenXpEta);
  setInterval(updatePenXpEta,1000);
})();
