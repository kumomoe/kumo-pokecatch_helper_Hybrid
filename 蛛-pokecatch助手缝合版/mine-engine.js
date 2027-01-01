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
  const familyKeys=new Map();
  function getFamilyKey(api,rawId){
    if(!familyKeys.has(rawId))familyKeys.set(rawId,findFamilyKey(api,rawId));
    return familyKeys.get(rawId);
  }
  function findFamilyKey(api,rawId){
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
  // 没有进化前后形态的单段宝可梦。同一本体的其他样子（形态、性别）不算进化，形态也按本体的家族判断。
  // 传说和幻之宝可梦几乎都没有进化，但谁也不想把它们藏掉，不算在内
  const singleStageCache=new Map();
  function isSingleStage(api,rawId){
    const id=Number(rawId);
    if(!singleStageCache.has(id)){
      const baseOf=value=>Number(api.FORMS?.baseOf?.(value))||Number(value);
      const family=new Set([id,baseOf(id)].flatMap(value=>api.Game?.famIds?.(value)||[]).map(baseOf));
      if(!family.size)return false;
      const dex=api.Game?.DEX?.[baseOf(id)];
      singleStageCache.set(id,family.size===1&&!dex?.legendary&&!dex?.mythical&&!api.Game?.isLegend?.(baseOf(id)));
    }
    return singleStageCache.get(id);
  }
  // 用名称搜索时不隐藏，免得搜不到想找的宝可梦，也不影响自动配队按编号找精灵
  const hidesSingleStage=page=>switchOn(page.single,false)&&!document.querySelector('#pc-search')?.value.trim();
  // 队伍页和培育屋共用一套筛选，开关和选中的条件各存各的
  const PAGE_GRIDS={
    'pc-grid':{name:'pc',filter:'spiderPcFilter',taste:'spiderPcTasteEnabled',tasteOn:true,mega:'spiderPcMegaMarkEnabled',single:'spiderPcNoSingleEnabled'},
    'pen-grid':{name:'pen',filter:'spiderPenFilter',taste:'spiderPenTasteEnabled',tasteOn:false,mega:'spiderPenMegaMarkEnabled',single:'spiderPenNoSingleEnabled'},
  };
  const setting=(key,initial)=>{try{return localStorage.getItem(key)??initial;}catch{return initial;}};
  const switchOn=(key,initial)=>setting(key,initial?'1':'0')==='1';
  function filterTests(api){
    const game=api.Game,megaSet=getMegaFamilySet(api),dupFamilies=getShinyDupFamilySet(api),maxLv=Number(api?.CONFIG?.LEVEL_MAX)||100;
    const rankOf=mon=>Number(game?.rankOf?.(mon)??mon.rank)||0,growing=mon=>(Number(mon.level)||0)<maxLv;
    return {
      'shiny-dup-family':mon=>!!mon.shiny&&!mon.fav&&dupFamilies.has(getFamilyKey(api,mon.id)),
      'rank5-no-block':mon=>rankOf(mon)>=5&&!hasNature(mon),
      'shiny-mega':mon=>!!mon.shiny&&megaSet.has(Number(mon.id)),
      'ranked-under-100':mon=>rankOf(mon)>0&&growing(mon),
      'has-nature':hasNature,
      'rankable':mon=>canRankUp(api,mon,rankOf(mon)),
      'ranked-no-nature':mon=>rankOf(mon)>0&&!hasNature(mon),
      'ignore-max-lv':growing,
      'unfav-only':mon=>!mon.fav,
    };
  }
  const lastPcCounts={};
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
  // 手里有对应的石头、游戏也允许现在用，才算能 Mega。异色石只能给异色用，普通石只能给普通用
  function megaMark(api){
    const {Mega,FORMS}=api,stones=new Map();
    if(!Mega?.open?.())return ()=>'';
    for(const gem of Mega.GEMS||[])for(const shiny of [false,true]){
      if(!(Mega.ready(gem.key,shiny)>0))continue;
      const id=(FORMS?.baseOf?.(gem.mega)??gem.mega)+':'+shiny;
      stones.set(id,[...stones.get(id)||[],gem.key]);
    }
    return mon=>stones.get(mon.id+':'+!!mon.shiny)?.some(key=>!Mega.why(mon,key,!!mon.shiny))
      ?'<span class="spider-mega-mark" role="img" aria-label="可以 Mega"><img src="assets/ui/mega-symbol.png" alt="">'+(mon.shiny?'<i class="spider-star"></i>':'')+'</span>':'';
  }
  function dressCells(page,api,render){
    const taste=switchOn(page.taste,page.tasteOn),mark=switchOn(page.mega,true)?megaMark(api):null;
    if(!taste&&!mark)return render;
    return row=>{
      let html=render(row);
      const mon=row?.m;
      if(!mon)return html;
      if(taste){const tag=tasteTag(mon);if(tag)html=html.replace(/<span class="lvl[^>]*>/,open=>open+tag);}
      const badge=mark?.(mon);
      return badge?html.replace(/<\/div>\s*$/,badge+'</div>'):html;
    };
  }
  // 记下每张详情卡是哪一只。打开详情的函数由 pc-base-sort.js 在游戏上锁之前包住，这里只挂个回调
  window.__SPIDER_ON_DETAIL__=()=>{
    const before=openOwnedMonCard();
    return uid=>{
      const card=openOwnedMonCard(),resolvedUid=typeof uid==='string'?uid:uid?.uid;
      if(typeof resolvedUid==='string'&&card&&card!==before)detailMonUids.set(card,resolvedUid);
    };
  };
  function installPcGridFilter(api){
    if(!api||typeof api.VGrid!=='function')return;
    const original=api.VGrid;
    const grids=[];
    api.VGrid=function(element){
      const grid=original.apply(this,arguments);
      const page=PAGE_GRIDS[element?.id];
      if(!page)return grid;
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
        try{mode=localStorage.getItem(page.filter)||'';}catch{}
        lastArgs=Array.prototype.slice.call(arguments);
        const drawArgs=lastArgs.slice();
        if(typeof drawArgs[1]==='function')drawArgs[1]=dressCells(page,api,drawArgs[1]);
        indices=[];
        filterActive=false;
        if(!Array.isArray(rows))return set.apply(grid,drawArgs);
        const tests=filterTests(api),test=Object.hasOwn(tests,mode)?tests[mode]:null;
        const noSingle=hidesSingleStage(page);
        const isHidden=mon=>noSingle&&isSingleStage(api,mon.id);
        filterActive=!!test||noSingle;
        // single：被「藏起没有进化的」藏了几只；cut：被选中的快捷筛选筛掉几只。写在页面上，免得以为精灵丢了
        const counts={...Object.fromEntries(Object.keys(tests).map(key=>[key,0])),single:0,cut:0};
        for(const row of rows){
          const mon=row?.m;
          if(!mon)continue;
          if(isHidden(mon)){counts.single++;continue;}
          if(test&&!test(mon))counts.cut++;
          for(const key in tests)if(tests[key](mon))counts[key]++;
        }
        if(JSON.stringify(counts)!==JSON.stringify(lastPcCounts[page.name])){
          lastPcCounts[page.name]=counts;
          document.dispatchEvent(new CustomEvent('spider-pc-filter-counts',{detail:lastPcCounts}));
        }
        if(!filterActive)return set.apply(grid,drawArgs);
        let monIndex=0,separator=null;
        const filtered=[];
        rows.forEach(row=>{
          const mon=row&&row.m;
          // 只隐藏单段时保留地区分隔行，空的地区不留
          if(!mon){if(!test&&row?.sep)separator=row;return;}
          const idx=monIndex++;
          if(isHidden(mon)||test&&!test(mon))return;
          if(separator){filtered.push(separator);separator=null;}
          indices.push(idx);filtered.push(row);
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
      // 直接叫自己的 set：外面还套着能力值排序，从头走会把排好的名单当成原来的顺序。
      // 没显示的那一页不用重画，切过去时游戏自己会画
      const redraw=grid.set;
      grids.push(()=>{if(lastArgs&&element.clientWidth)redraw.apply(grid,lastArgs);});
      return grid;
    };
    try{
      Object.defineProperties(api.VGrid,Object.fromEntries(Object.entries(Object.getOwnPropertyDescriptors(original)).filter(([k])=>!['name','length','prototype','caller','arguments'].includes(k))));
    }catch{}
    let timer=0;
    document.addEventListener('spider-pc-filter-counts-request',()=>{
      document.dispatchEvent(new CustomEvent('spider-pc-filter-counts',{detail:lastPcCounts}));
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
        // 「跳过喂果动画」：封口之前换上，关着开关时照用游戏自己的
        const berryFx=candidate.PensionBerryFX;
        if(typeof berryFx==='function')try{
          candidate.PensionBerryFX=function(...args){
            const quick=window.__SPIDER_FAST_PENSION_FX__;
            return typeof quick==='function'&&localStorage.getItem('spiderPenSkipFeedAnimEnabled')==='1'?quick(...args):berryFx.apply(this,args);
          };
        }catch{}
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
  const UGC = () => NS?.CONFIG?.UNDERGROUND;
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
      // v0.6.34 起「纪录」从零重新算，以前到过的最深层改记在 top，出发层按两者里深的那个开放
      best: Math.max(+U.top || 0, +U.best || 0), miles: U.miles || {},
      bayCount: Math.max(C.SLOTS + extra, slots.length, ...slots.map((s) => (Number.isInteger(s.bay) ? s.bay : -1) + 1)),
    };
  }
  // 一支队伍领取后回到仓库的样子：先按游戏的规则加上这趟的经验，等级可能会升
  function ugReturned(slot) {
    let floors = 0;
    try { floors = slot.recalled != null ? Math.min(NS.Underground.progress(slot).floor, ugTop(slot)) : ugTop(slot); } catch {}
    return (Array.isArray(slot.mons) ? slot.mons : []).filter((m) => m?.uid && !m.lent).map((m) => {
      const mon = { ...m }, xp = floors > 0 ? Number(slot.res?.xp?.[m.uid]?.[floors - 1]) || 0 : 0;
      if (xp > 0) try { NS.Game.gainXp(mon, xp); } catch {}
      return mon;
    });
  }
  // 今天的次数用完后，提前按下一个游戏日刚开始时的样子排班：次数和出战名单重新计算，到时已经回来的队伍视为领取完毕。
  // save 是当时的存档样子（回来的精灵已回到仓库），计算线程和选人都用它；at 是新一天开始的时刻
  function ugNextDay(st) {
    if (!st || st.left > 0) return null;
    let at, day;
    try { at = NS.Underground.dayEnds(ugNow()) + 1000; day = NS.Underground.dayKey(at); } catch { return null; }
    if (!Number.isFinite(at) || day === st.day) return null;
    const slots = st.slots.filter((s) => +s.end > at), S = NS.Game.S;
    const home = st.slots.filter((s) => !slots.includes(s)).flatMap(ugReturned);
    const mons = [...(S.mons || []), ...home.filter((m) => !(S.mons || []).some((x) => x.uid === m.uid))];
    return { ...st, day, at, slots, sent: 0, left: st.perDay, used: {}, save: { ...S, mons, under: { ...st.U, day, sent: 0, used: {}, slots } } };
  }
  const ugStarts = (st) => [1, ...(st.C.START_FLOORS || []).filter((f) => st.best >= f)];
  const UG_DEFAULT_SCAN_DEPTH = 430;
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
  // 一件奖励在这个深度的权重。v0.6.40 起守卫另有一张表（g），没有时和普通层一样
  const ugWeight = (x, band, guard) => ((guard && x.g) || x.w)[band] || 0;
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
      const w = (x) => ugWeight(x, band, guard), pool = items.filter((x) => w(x) > 0 && (!guard || x.guard)), all = pool.reduce((s, x) => s + w(x), 0);
      if (!all) return;
      const geo = pool.filter((x) => x.kind === 'geode'), geoAll = geo.reduce((s, x) => s + w(x), 0);
      const plate = plates.length ? pool.filter((x) => x.kind === 'plate').reduce((s, x) => s + w(x), 0) / all : 0;
      for (const x of geo) {
        const p = count * passes * (w(x) / all + (geoAll ? (plate * w(x)) / geoAll : 0));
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
  const ugStats = (mon) => { try { return NS.Game.statsOf(mon) || {}; } catch { return {}; } };
  const ugPower = (stats) => Object.values(stats).reduce((s, v) => s + (+v || 0), 0);
  function ugEntry(st, mon) {
    const stats = ugStats(mon);
    return { mon, stats, power: ugPower(stats), fit: Object.fromEntries(st.C.THEMES.map(({ key }) => [key, ugFit(mon, key)])) };
  }
  // 现在能派的精灵。界面每次刷新都要这份名单，所以不在这里算能力值
  function ugFree(st) {
    const G = NS.Game, candy = ugCandy(), away = ugGodAway(st);
    return ((st.save || G.S).mons || []).filter((mon) => {
      if (!mon?.uid || st.used[mon.uid] || candy.has(mon.uid) || away(mon)) return false;
      try { return !G.can(mon, 'region', 'sinnoh'); } catch { return false; }
    });
  }
  // 阿尔宙斯（v0.6.40 起）：同色的各个形态算同一只，每天只能去一次；路上每场会自己换成克制的形态，所以只留最强的一只参加排班
  const ugIsGod = (mon) => !!mon && !!NS.Game.godFaces && NS.Game.isArceus(mon.id);
  const ugGodColor = (mon) => (mon.shiny ? 'shiny' : 'plain');
  function ugGodAway(st) {
    if (!NS.Game.godFaces) return () => false;
    const out = (st.slots || []).flatMap((slot) => slot?.mons || []);
    const gone = new Set([...out, ...Object.keys(st.used).filter((uid) => st.used[uid]).map((uid) => NS.Game.getMon(uid))].filter((mon) => ugIsGod(mon) && !mon.lent).map(ugGodColor));
    return (mon) => !mon.lent && ugIsGod(mon) && gone.has(ugGodColor(mon));
  }
  function ugPool(st) {
    const list = ugFree(st).map((mon) => ugEntry(st, mon)), top = {};
    for (const p of list) if (ugIsGod(p.mon) && !(top[ugGodColor(p.mon)]?.power >= p.power)) top[ugGodColor(p.mon)] = p;
    return list.filter((p) => !ugIsGod(p.mon) || top[ugGodColor(p.mon)] === p);
  }
  // 上一个游戏日派出、现在还没领取的精灵：领取后今天就能再派。backAt 是归来的时刻，已经归来的为 0
  function ugAwayPool(st) {
    const G = NS.Game, home = new Set(((st.save || G.S).mons || []).map((m) => m?.uid));
    const until = NS.Underground.dayEnds?.(st.at ?? ugNow()) || Infinity;
    return ugBays(st).flatMap(({ bay, slot, prog }) => {
      const backAt = !slot ? Infinity : prog?.done ? 0 : +slot.end || Infinity;
      if (backAt >= until) return [];
      return ugReturned(slot).filter((mon) => {
        if (st.used[mon.uid] || home.has(mon.uid)) return false;
        try { return !G.can(mon, 'region', 'sinnoh'); } catch { return false; }
      }).map((mon) => ({ ...ugEntry(st, mon), bay, backAt }));
    });
  }
  // 给计算线程的存档：把这些精灵放回仓库，线程才找得到它们
  function ugWithReturned(save, mons) {
    const back = new Set(mons.map((m) => m.uid));
    const slots = (save.under?.slots || []).map((s) => (Array.isArray(s?.mons) ? { ...s, mons: s.mons.filter((m) => !back.has(m?.uid)) } : s));
    return { ...save, mons: [...(save.mons || []), ...mons], under: { ...save.under, slots } };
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
  // 两只能不能同队，规则同 Game.holdsOne。它按 uid 找人，借来的和还在外面的都查不到，所以直接比较记录
  function ugClash(q, p) {
    const G = NS.Game;
    if (ugIsGod(q) && ugIsGod(p)) return true;
    return G.beingOf && G.teamApart ? G.beingOf(q) === G.beingOf(p) || G.teamApart(q, p) : G.holdsOne([q.uid], p);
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
  // 按类型克制挑人时，总战力不到最强者六成的不考虑：克制再好也走不远
  const UG_FLOOR = 0.6;
  const ugResults = { plan: null, ten: null };
  let ugJob = null, ugCompleted = null;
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
    Object.assign(run, { ms: Date.now() - job.startedAt, sims: job.done + (job.fights || 0), stopped: !!job.stop, workers: job.workers, sandbox: !!job.useSandbox, reopened: job.reopened || 0, notice, sky: job.sky });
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
      job: ugJob && { mode: ugJob.mode, ten: ugJob.ten, startedAt: ugJob.startedAt, done: ugJob.done, total: ugJob.total, reopened: ugJob.reopened || 0, workers: ugJob.workers, progress:ugProgress(ugJob), order:ugJob.order, leg:ugJob.leg, part:ugJob.part, level:ugJob.level, corePct:ugJob.corePct },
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
      if (msg.type === 'spz-ch:sr' || msg.type === 'spz-ch:mr' || msg.type === 'spz-ch:pr') {
        ugSbBeat++;
        ugSbUsedAt = Date.now();
        for (const item of msg.list || [msg]) {
          const cb = ugSbPending.get(item.id);
          ugSbPending.delete(item.id);
          cb?.(item);
        }
      }
    });
  }
  // 计算线程很占内存：两分钟没用到，或停止计算后没有别的计算在跑，就让它们退出。下次计算会自动重新打开
  const UG_SB_IDLE = 120000, UG_SB_STOPPED = 5000;
  let ugSbUsedAt = 0, ugSbStopped = false;
  function ugSbRelease() {
    if (!ugSbUsedAt || ugJob || ugChecking || ugSbPending.size) return;
    if (Date.now() - ugSbUsedAt < (ugSbStopped ? UG_SB_STOPPED : UG_SB_IDLE)) return;
    ugSbUsedAt = 0;
    window.postMessage({ type: 'spz-ch:x' }, location.origin);
  }
  function ugSbCall(type, payload, timeoutMs) {
    if (typeof window === 'undefined' || typeof window.postMessage !== 'function') return Promise.resolve({ ok: false });
    ugSbUsedAt = Date.now();
    if (type === 'spz-ch:s') ugSbStopped = false;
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
  // 同一时刻要算的场次合成一批再送出去，省去一场场来回传话的时间
  const ugSimsOut = [], ugSimsCh = typeof MessageChannel === 'function' ? new MessageChannel() : null;
  function ugSendSims() {
    const batch = ugSimsOut.splice(0);
    if (!batch.length) return;
    ugSbUsedAt = Date.now();
    const list = batch.map(({ payload, resolve }) => {
      const id = ++ugSbSeq;
      ugSbPending.set(id, (item) => { if (!--left) clear(); resolve(item); });
      return { ...payload, id };
    });
    let left = list.length;
    const clear = ugSbLimit(120000, () => { for (const { id } of list) { const cb = ugSbPending.get(id); ugSbPending.delete(id); cb?.({ ok: false, error: 'timeout' }); } });
    window.postMessage({ type: 'spz-ch:m', list }, location.origin);
  }
  if (ugSimsCh) ugSimsCh.port1.onmessage = ugSendSims;
  const ugSbSend = (payload) => new Promise((resolve) => {
    if (ugSimsOut.push({ payload, resolve }) > 1) return;
    if (ugSimsCh) ugSimsCh.port2.postMessage(0); else setTimeout(ugSendSims, 0);
  });
  async function ugOpenSandbox(job, fresh) {
    try {
      job.corePct ??= job.scope?.corePct ?? 100;
      if (fresh && job.corePct) job.corePct = job.corePct > 50 ? 50 : 25;
      const res = await ugSbCall('spz-ch:s', { saveJson: job.saveJson, lent: job.lent || [], corePct:job.corePct, fresh }, 300000);
      job.useSandbox = !!res?.ok;
      job.workers = job.useSandbox ? Math.max(1, Number(res?.workers) || 1) : 0;
      if (job.useSandbox) {
        if (job.level !== undefined && job.level !== res.level) job.changedLevel = true;
        job.level = res.level;
      }
      job.sbErrors = 0;
      ugMark(job, fresh ? '重建沙盒' : '打开沙盒', () => ({ ok: job.useSandbox, workers: job.workers, error: res?.error }));
    } catch {
      job.useSandbox = false;
      job.workers = 0;
    }
  }
  // 初始化和中途重建都可能改变算法档位。混用不同档位的结果时，整轮重新核对。
  async function ugTrusted(job) {
    if (!job.useSandbox || job.level === undefined) return true;
    const res = await ugSbCall('spz-ch:v', {}, 90000);
    if (!res?.ok) throw new Error('沙盒校验未完成，保留上次排班');
    if (!job.changedLevel && res.level === job.level) return true;
    job.changedLevel = false;
    job.level = res.level;
    ugMark(job, '改用原本的算法', () => ({ level: res.level }));
    ugExact = { stamp: '', map: new Map() };
    return false;
  }
  async function ugPrepareSandbox(job) {
    job.sky = ugSkyAt(job.next?.at ?? ugNow());
    const save = job.next?.save || NS.Game.S;
    const usual = (mon) => mon && !mon.lent && ugUsualBan(mon) !== mon.ban ? { ...mon, ban: ugUsualBan(mon) || undefined } : mon;
    const clean = ugBanBook().length ? { ...save, mons: save.mons.map(usual) } : save;
    job.saveJson = JSON.stringify(job.away?.length ? ugWithReturned(clean, job.away.map((p) => usual(p.mon))) : clean);
    if (job.log) job.log.saveJson = job.away?.length ? JSON.stringify(save) : job.saveJson;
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
      const res = await ugSbSend(payload);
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
    const effLimit = limit || (job?.useSandbox ? Math.max(12, Math.min(192, (job.workers || 1) * (job.level === 2 ? 20 : 5))) : UG_CONCURRENCY);
    const out = new Array(items.length);
    let nextIdx = 0, failure = null;
    const workers = Math.min(effLimit, items.length);
    await Promise.all(Array.from({ length: workers }, async () => {
      while (nextIdx < items.length && !failure) {
        if (job?.stop) { failure = new Error('stopped'); break; }
        const idx = nextIdx++;
        try { out[idx] = await fn(items[idx], idx); }
        catch (error) { failure ||= error || new Error('计算中断'); }
      }
    }));
    // 先收完并行中的请求，再切换昼夜或重排。旧任务不得继续占用新一轮的线程。
    if (failure) throw failure;
    return out;
  }
  function ugThrees(list) {
    const out = [];
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) for (let c = b + 1; c < list.length; c++) out.push([list[a], list[b], list[c]]);
    return out;
  }
  // A three the game's team picker lets go together, as Game.holdsOne has it: no two of one Pokémon (a shiny one and a
  // plain one of a kind count apart) and no pair it keeps apart (Reshiram with Kyurem or White Kyurem, Zekrom with
  // Kyurem or Black Kyurem)
  const ugCanGo = (ps) => ps.filter((p) => p.mon.lent).length < 2 && ps.every((p, i) => !ps.slice(0, i).some((q) => ugClash(q.mon, p.mon)));
  const ugAllowedTheme = (theme, excludeDeep) => !excludeDeep || (theme !== 'ancient' && theme !== 'dark');
  // 正在打传说超级团体战的队伍：派走一只，胜率就掉
  const ugRaiders = () => { const S = NS.Game.S, id = S.adv?.zone?.id; return id && NS.LegendZones?.get?.(id)?.mega ? S.eventTeams?.['zone:' + id] || [] : []; };
  // 正在冒险的队伍，旅途中另一边留下的、扫荡追游走神兽时临时换下的也算；还有伙伴，派出去游戏会把它取消
  const ugParty = () => {
    const S = NS.Game.S, swapped = roamSwap?.account === trainerKey() ? Object.values(roamSwap.sides).map((own) => own.team) : [];
    return new Set([S.team, S.road, S.link?.stash?.team, ugRaiders(), ...swapped, [S.buddy?.uid].filter(Boolean)].flatMap((team) => (Array.isArray(team) ? team : [])));
  };
  // 派出去就会被取消的伙伴，和蛋屋借用着、等着放回去的两只，什么时候都不派
  const ugKeepHome = () => new Set([NS.Game.S.buddy?.uid, ...(window.SpiderEggHeld || [])].filter(Boolean));
  // 这次排班不能用的精灵：保留的，加上全自动时冒险队伍里的
  // 保留了一只阿尔宙斯，同色的其他形态也不能派：派走一只，游戏会把整组都带走
  const ugBarred = (scope) => {
    const uids = new Set([...(scope.excludedUids || []).map(String), ...(scope.skipTeam ? [...ugParty(), ...ugKeepHome()] : scope.useTeam ? ugKeepHome() : [...ugRaiders(), ...(window.SpiderEggHeld || [])])]);
    const gods = (NS.Game.S.mons || []).filter(ugIsGod), kept = new Set(gods.filter((mon) => uids.has(String(mon.uid))).map(ugGodColor));
    for (const mon of gods) if (kept.has(ugGodColor(mon))) uids.add(String(mon.uid));
    return uids;
  };
  function ugPlanAvoids(result, uids) {
    const st = ugState(), from = st?.day === result.day ? st.U.n || 0 : 0;
    return !(result.plan?.schedules?.scenarios || []).some((s) => s.actions.some((a) => a.kind === 'send' && a.runN >= from && a.teamKey.split('|').some((uid) => uids.has(uid))));
  }
  // 保留名单是否相同。今天已经派过的不影响后面的趟次，所以派出保留队伍后再取消保留，方案仍然有效
  function ugSameKept(result, scope) {
    const list = (from, used = {}) => JSON.stringify((from.excludedUids || []).filter((uid) => !used[uid]).sort());
    if (list(result.scope) === list(scope)) return true;
    const st = result.day ? ugState() : null;
    return !!st && st.day === result.day && list(result.scope, st.used) === list(scope, st.used);
  }
  const ugMatches = (result, scope) => result?.scope.excludeDeep === scope.excludeDeep && (result.scope.deepMode || scope.deepMode) === scope.deepMode
    && (result.scope.from || 0) === (scope.from || 0) && (result.scope.pace || 'best') === (scope.pace || 'best')
    && (scope.pace !== 'limit' || result.scope.hours === scope.hours)
    && (!scope.skipTeam || !!result.scope.skipTeam || ugPlanAvoids(result, ugParty())) && (!scope.useTeam || ugPlanAvoids(result, ugKeepHome()))
    && ugScanDepthOf(result.scope.scanDepth) === ugScanDepthOf(scope.scanDepth)
    && !!result.scope.capDepth === !!scope.capDepth
    && String(result.scope.want || []) === String(scope.want || [])
    && !!result.scope.lend === !!scope.lend && !!result.scope.bans === !!scope.bans && ugSameKept(result, scope);
  let ugXrayCache = { key: '', data: null };
  // ---- 种子里有没有密钥 ----
  // 登录时派队，游戏先向服务器要种子。服务器答「本地」，种子就是这一趟的编号，派出前全能算准；给了密钥，派出那一刻才定下来，谁都看不到。
  // 拿已经派出的队伍来认：它的掉落和按编号算的一样，就是没有密钥
  const UG_SEED_KEY = 'under-seed', ugSeedSeen = new Map();
  let ugSeedState = null;
  function ugSeedCheck(slot, nextN) {
    const { from = 1, res } = slot, to = Math.min(res?.floors || 0, from + 70), kind = (d) => d.k + (d.k === 'geode' ? d.t : d.k === 'item' || d.k === 'fossil' ? d.id : '');
    if (!Array.isArray(res?.loot) || to - from < 12) return null;
    const real = new Map();
    for (let f = from; f <= to; f++) real.set(f, (res.loot[f - 1] || []).map(kind).join());
    const pool = ugLootPool();
    for (let n = nextN - 1; n >= 0 && n > nextN - 16; n--) {
      const mine = new Map();
      ugXrayLoot(n, from, to, pool, (f, d) => mine.set(f, [...mine.get(f) || [], kind(d)]));
      let same = 0;
      for (const [f, text] of real) if ((mine.get(f) || []).join() === text) same++;
      // 对的编号几乎层层一样，错的编号三层里大约对上一层
      if (same / real.size > .75) return false;
    }
    return true;
  }
  // true 有密钥，false 没有，null 还没有派出过队伍、没法认
  function ugBlind(st = ugState()) {
    let server = false;
    try { server = !NS.CONFIG.SOLO && !!NS.Cloud?.eggServer; } catch {}
    if (!server || !st) return server ? ugSeedState?.blind ?? null : false;
    const trainer = trainerKey();
    if (ugSeedState?.trainer !== trainer) { const saved = store.get(UG_SEED_KEY, null); ugSeedState = saved?.trainer === trainer ? saved : { trainer, blind: null, at: 0 }; }
    for (const slot of [...st.slots].sort((a, b) => a.start - b.start)) {
      const id = ugSlotId(slot);
      if (!id || ugSeedSeen.has(id) || slot.start <= ugSeedState.at) continue;
      let blind = null;
      try { blind = ugSeedCheck(slot, st.U.n || 0); } catch {}
      ugSeedSeen.set(id, blind);
      if (blind === null) continue;
      ugSeedState = { trainer, blind, at: slot.start };
      store.set(UG_SEED_KEY, ugSeedState);
    }
    return ugSeedState.blind;
  }
  // see 不为空时，把每一件掉落都报给它：第几层、是什么、有多少
  function ugXrayLoot(runN, start, maxFloor, lootPool, see = null) {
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
      // 钱和碎片乘上倍数后，零头按概率进一
      const cash = (k, base) => { const n = base * bonus, up = rng() < n % 1; see?.(fl, { k, n: Math.floor(n) + (up ? 1 : 0) }); };
      cash('money', L.FIGHT[band]);
      const doRolls = (isGuard, count) => {
        for (let i = 0; i < count; i++) {
          for (let rep = 0; rep < (rng() < bonus - 1 ? 2 : 1); rep++) {
            const weight = (x) => ugWeight(x, band, isGuard), avail = items.filter((x) => weight(x) > 0 && (!isGuard || x.guard) && (x.tier !== 4 || megaOpen));
            if (!avail.length) continue;
            const picked = pickW(avail, weight);
            if (picked.kind === 'item' || picked.kind === 'fossil') {
              const one = picked.of[Math.floor(rng() * picked.of.length)];
              if (picked.kind === 'item' && picked.id === 'rare-candy') rareCandy++;
              see?.(fl, picked.kind === 'item' ? { k: 'item', id: one, n: 1 } : { k: 'fossil', id: one.id, n: 1 });
            } else if (picked.kind === 'money' || picked.kind === 'shards') {
              see?.(fl, { k: picked.kind, n: (picked.kind === 'money' ? L.MONEY : L.SHARDS)[band] * (isGuard ? L.GUARD_MULT : 1) });
            } else if (picked.kind === 'geode') {
              see?.(fl, { k: 'geode', t: picked.tier, n: 1 });
              if (picked.tier === 4 && megaOpen) supremeFloors.push(fl);
              else if (picked.tier === 3) legendFloors.push(fl);
              else if (picked.tier === 2) rare++;
              else if (picked.tier === 1) uncommon++;
            } else if (picked.kind === 'plate') {
              if (!plates.length) continue;
              const pType = pickW(plates, () => 1);
              plates.splice(plates.indexOf(pType), 1);
              see?.(fl, { k: 'plate', n: 1 });
              const geoAvail = avail.filter((x) => x.kind === 'geode');
              if (geoAvail.length) pickW(geoAvail, weight);
            }
          }
        }
      };
      doRolls(false, wallRolls);
      if (guardEvery && fl % guardEvery === 0) {
        cash('shards', L.GUARD_SHARDS[band]);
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
    const blind = ugBlind(st) === true;
    const cacheKey = `${trainerKey()}|${baseRunN}|${scanDepth}|${starts.join(',')}|${megaOpen}|${st.left}|${blind}`;
    if (ugXrayCache.key === cacheKey && ugXrayCache.data) return ugXrayCache.data;
    const lootPool = ugLootPool();
    const trips = [];
    for (let offset = 0; offset < 10; offset++) {
      const runN = baseRunN + offset;
      const byStart = [];
      let bestOpt = null, bestScore = -1;
      for (const s of starts) {
        // 有密钥时看不到哪一层有什么，用走到 300 层平均拿多少来比各个出发层
        const usual = blind ? ugExpect(s).tiers[Math.min(scanDepth, 300) - 1] : null;
        const res = usual ? { supremeFloors: [], legendFloors: [], rare: usual[2], uncommon: usual[1], rareCandy: 0 } : ugXrayLoot(runN, s, scanDepth, lootPool);
        const opt = {
          start: s,
          supreme: res.supremeFloors.length,
          supremeFloors: res.supremeFloors,
          legend: usual ? Math.round((usual[3] + 8 * usual[4]) * 100) / 100 : res.legendFloors.length,
          legendFloors: res.legendFloors,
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
  // ---- 想要的奖励：让排班偏向玩家要的那几样 ----
  // 没选时 job.goal 为空，一切照旧。选了以后，每趟结果换算成一个「合意程度」，放在原来放至尊的位置，后面的找队和排班照原样求最多：
  // 第一样最重，第二、三样依次减轻；至尊、传说只占很小一份，所以要的东西差不多时才看它们。
  // 排完再换回原来的写法，界面上仍是一颗颗的至尊、传说，另外写明要的东西各有多少
  const UG_WANT_WEIGHTS = [1, .3, .1], UG_WANT_FULL = 1e6;
  const ugWantGroup = (id) => id === 'rare-candy' ? 'candy' : id.startsWith('exp-candy') ? 'exp' : 'evo';
  // key 是什么，一件掉落算多少。经验糖果大小不同，按经验算
  function ugWantOf(key) {
    const [kind, id] = key.split(':');
    const xp = (item) => { try { return +NS.Game.expCandyXp(item) || 0; } catch { return 0; } };
    if (kind === 'geode') return (d) => d.k === 'geode' && d.t === +id ? d.n : 0;
    if (kind === 'item') return (d) => d.k === 'item' && d.id === id ? d.n : 0;
    if (kind === 'exp') return (d) => d.k === 'item' && ugWantGroup(d.id) === 'exp' ? d.n * xp(d.id) : 0;
    if (kind === 'fossil') return (d) => d.k === 'fossil' && (!id || d.id === +id) ? d.n : 0;
    if (kind === 'evo') return (d) => d.k === 'item' && ugWantGroup(d.id) === 'evo' ? d.n : 0;
    return (d) => d.k === kind ? d.n : 0;
  }
  // 一趟的结果里各有多少
  function ugWantCounts(keys, result) {
    const [, , rare, uncommon, common, candy, , shards, , money] = result.rewards || [];
    const items = Array.isArray(result.items) ? result.items.map((x) => [x.id, x.count]) : Object.entries(result.items || {});
    const drops = [{ k: 'geode', t: 2, n: rare }, { k: 'geode', t: 1, n: uncommon }, { k: 'geode', t: 0, n: common }, { k: 'item', id: 'rare-candy', n: candy },
      ...items.map(([id, n]) => ({ k: 'item', id: String(id), n })), ...Object.entries(result.fossils || {}).map(([id, n]) => ({ k: 'fossil', id: +id, n })),
      { k: 'plate', n: result.plates }, { k: 'shards', n: shards }, { k: 'money', n: money }].filter((d) => d.n > 0);
    return keys.map((key) => { const of = ugWantOf(key); return drops.reduce((n, d) => n + of(d), 0); });
  }
  const UG_FOSSIL_ICONS = { 138: 'helix-fossil', 140: 'dome-fossil', 142: 'old-amber', 345: 'root-fossil', 347: 'claw-fossil', 408: 'skull-fossil', 410: 'armor-fossil', 564: 'cover-fossil', 566: 'plume-fossil', 696: 'jaw-fossil', 698: 'sail-fossil' };
  // 界面上可选的种类，只列现在真能挖到的
  function ugWantKinds() {
    const { items, plates } = ugLootPool(), evo = [], name = (id) => itemInfo(id);
    for (const x of items) if (x.kind === 'item') evo.push(...x.of.filter((id) => ugWantGroup(id) === 'evo'));
    const fossils = items.find((x) => x.kind === 'fossil')?.of || [];
    return [
      { name: '晶洞', list: [['geode:2', '罕见晶洞', 'rare'], ['geode:1', '少见晶洞', 'uncommon'], ['geode:0', '常见晶洞', 'common']].map(([key, text, ui]) => ({ key, name: text, ui })) },
      { name: '糖果', list: [{ key: 'item:rare-candy', name: name('rare-candy'), item: 'rare-candy' }, { key: 'exp', name: '经验糖果', item: 'exp-candy-xl' }] },
      evo.length && { name: '进化道具', list: [{ key: 'evo', name: '各种进化道具', short: '进化道具' }, ...evo.map((id) => ({ key: 'item:' + id, name: name(id), item: id }))] },
      fossils.length && { name: '化石', list: [{ key: 'fossil', name: '各种化石', short: '化石' }, ...fossils.map(({ id }) => ({ key: 'fossil:' + id, name: monInfo({ id }).name + '化石', item: UG_FOSSIL_ICONS[id] }))] },
      plates.length && items.some((x) => x.kind === 'plate') && { name: '石板', list: [{ key: 'plate', name: '石板' }] },
      { name: '碎片', list: [{ key: 'shards', name: '活动碎片' }] }, { name: '钱', list: [{ key: 'money', name: '钱' }] },
    ].filter(Boolean);
  }
  function ugGoalOf(st, scope) {
    const keys = scope.want || [];
    if (!keys.length) return null;
    const wants = keys.map(ugWantOf), pool = ugLootPool(), depth = ugScanDepthOf(scope.scanDepth), reach = Math.min(depth, Math.max(60, st.best));
    const base = Number.isInteger(st.U?.n) && st.U.n >= 0 ? st.U.n : 0;
    const seen = Array.from({ length: 10 }, (_, offset) => ugStarts(st).filter((s) => s <= depth).map((start) => {
      const sums = keys.map(() => 0), floors = [];
      const loot = ugXrayLoot(base + offset, start, depth, pool, (floor, drop) => wants.forEach((of, i) => {
        const n = of(drop);
        if (n && !i) floors.push(floor);
        if (floor <= reach) sums[i] += n;
      }));
      return { start, sums, floors, supreme: loot.supremeFloors.filter((f) => f <= reach).length, legend: loot.legendFloors.filter((f) => f <= reach).length };
    }));
    // 今天剩下的趟次按以前到过的最深层算，一共能有多少：用来把数量大小悬殊的奖励放到同一把尺子上
    const usual = keys.map((_, i) => seen.slice(0, Math.max(1, st.left)).reduce((n, byStart) => n + Math.max(...byStart.map((o) => o.sums[i])), 0) || 1);
    const worth = (sums, supreme, legend) => Math.round(UG_WANT_FULL * (sums.reduce((n, v, i) => n + UG_WANT_WEIGHTS[i] * v / usual[i], 0) + .02 * supreme + .003 * legend));
    const trips = seen.map((list, offset) => {
      const byStart = list.map((o) => ({ start: o.start, supreme: worth(o.sums, o.supreme, o.legend), supremeFloors: o.floors, legend: o.supreme * 10 + o.legend }));
      const best = [...byStart].sort((a, b) => b.supreme - a.supreme || b.start - a.start);
      return { offset, runN: base + offset, isToday: offset < st.left, bestStart: best[0].start, supreme: best[0].supreme, supremeFloors: best[0].supremeFloors, legend: best[0].legend, byStart, tops: best.slice(0, 3).map((o) => o.start) };
    });
    const views = new WeakMap();
    const worthOf = (result) => worth(ugWantCounts(keys, result), result.supreme || 0, result.legend || 0);
    return {
      keys, xray: { baseRunN: base, scanDepth: depth, trips }, worthOf,
      view(raw) {
        let view = views.get(raw);
        if (!view) {
          const supreme = worthOf(raw), legend = (raw.supreme || 0) * 10 + (raw.legend || 0);
          views.set(raw, view = { ...raw, raw, supreme, legend, rewards: [supreme, legend, ...raw.rewards || []] });
        }
        return view;
      },
    };
  }
  const ugWithWant = (keys, result) => ({ ...result, want: ugWantCounts(keys, result) });
  // 换回原来的写法。detail：十次排班里的结果，道具要带上名字
  const ugPlainResult = (goal, result, detail = false) => ugWithWant(goal.keys, detail ? ugTripDetail(result.raw || result) : result.raw || result);
  const ugXrayOf = (st, depth, job) => job.goal ? job.goal.xray : ugXray10(st, depth);
  // 算过的场次留着，当天重排时接着用。会影响层数和掉落的东西变了就作废
  let ugExact = { stamp: '', map: new Map() };
  function ugExactMemo(st, scope, level) {
    const S = NS.Game.S, stamp = JSON.stringify([trainerKey(), ugLootPool(), ugMegaOpen(), S.adv?.unlocked, S.adv?.badges?.length, S.under?.plates, ugDepthCapOf(scope), level]);
    if (ugExact.stamp !== stamp) ugExact = { stamp, map: new Map() };
    for (const key of ugExact.map.keys()) if (Number(key.split('|', 1)[0]) < (st.U.n || 0)) ugExact.map.delete(key);
    return ugExact.map;
  }
  // ---- 派出时临时禁招 ----
  // 催眠粉、奇异之光这类变化招式，出手那一下不造成伤害，有时反而少走几层。排班时把禁和不禁各算一遍，禁了更好的才禁。
  // 派出前禁掉，领取回来就还原；没派出去、换了队伍也还原。记在浏览器里，刷新后也不会忘
  const UG_BANS_KEY = 'spiderUgTempBans';
  let ugBans = null;
  const ugBanBook = () => {
    if (!ugBans) { try { ugBans = JSON.parse(localStorage.getItem(UG_BANS_KEY)); } catch {} if (!Array.isArray(ugBans)) ugBans = []; }
    return ugBans;
  };
  const ugBanWrite = (list) => { ugBans = list; try { if (list.length) localStorage.setItem(UG_BANS_KEY, JSON.stringify(list)); else localStorage.removeItem(UG_BANS_KEY); } catch {} };
  window.addEventListener('storage', (event) => { if (event.key === UG_BANS_KEY) { ugBans = null; if (ugBanBook().length) ugBanWatch(); } });
  // 平时的禁招：正临时禁着的，取原来的那一份
  const ugUsualBan = (mon) => {
    const own = mon.lent ? null : ugBanBook().find((trip) => trip.who === trainerKey() && trip.mons.some((m) => m.uid === mon.uid))?.mons.find((m) => m.uid === mon.uid);
    return own && String(own.set) === String(mon.ban) ? own.prev : mon.ban;
  };
  // 每只会用到的变化招式。没有能打伤害的招式、或者是借来的，就不禁
  function ugIdleMoves(mon) {
    if (mon.lent) return [];
    const G = NS.Game, usual = ugUsualBan(mon) || [], known = [...new Set(G.learnOf({ ...mon, ban: undefined }).filter(([level]) => level <= mon.level).map(([, key]) => key))].filter((key) => !usual.includes(key));
    const idle = known.filter((key) => NS.STATUS?.MOVES?.[key] && NS.MOVES[key] && !(G.movePower(key, mon) > 0));
    return idle.length && known.some((key) => G.movePower(key, mon) > 0) ? idle : [];
  }
  // 这支队伍禁掉后的样子：{ uid: 要多禁的招式 }，没有可禁的为空
  function ugIdleOf(team, job) {
    const memo = (job.idle ||= new Map());
    const list = team.map((mon) => { const key = mon.uid + ':' + mon.id + ':' + mon.level; if (!memo.has(key)) memo.set(key, ugIdleMoves(mon)); return [mon.uid, memo.get(key)]; }).filter(([, moves]) => moves.length);
    return list.length ? Object.fromEntries(list) : null;
  }
  const ugIdleText = (team, idle) => team.filter((mon) => idle[mon.uid]).map((mon) => monInfo(mon).name + '的' + idle[mon.uid].map(moveLabel).join('、')).join('，');
  const ugFind = (uid) => allOwnedMons(NS.Game.S).find((mon) => mon?.uid === uid);
  let ugBanTimer = 0;
  // 派出前禁上。idle 是方案里记的，招式已经变了的就不管
  function ugBanOn(bay, runN, uids, idle) {
    ugBanOff((trip) => trip.bay === bay || trip.mons.some((m) => uids.includes(m.uid)));
    if (!idle) return;
    const elite = readEliteTempBans()?.entries || [], mons = [];
    for (const uid of uids) {
      const mon = idle[uid] && ugFind(uid);
      if (!mon) continue;
      const other = elite.find((item) => item.uid === uid), prev = (other ? other.prevBan : mon.ban) || null;
      const set = [...new Set([...prev || [], ...idle[uid]])];
      mons.push({ uid, prev: prev?.length ? prev : null, set });
    }
    if (!mons.length) return;
    // 先记好原样，确认存住了才禁；浏览器存满了就不禁
    ugBanWrite([...ugBanBook(), { who: trainerKey(), bay, runN, uids, sent: false, mons }]);
    let kept = null;
    try { kept = localStorage.getItem(UG_BANS_KEY); } catch {}
    if (kept !== JSON.stringify(ugBanBook())) { ugBans = ugBanBook().slice(0, -1); return; }
    for (const { uid, set } of mons) ugFind(uid).ban = [...set];
    try { NS.Game.save(); } catch {}
    ugBanWatch();
  }
  // 还原：玩家自己又改过的那只不动
  function ugBanOff(which) {
    const book = ugBanBook(), who = trainerKey(), back = book.filter((trip) => trip.who === who && which(trip));
    if (!back.length) return;
    for (const { mons } of back) for (const { uid, prev, set } of mons) {
      const mon = ugFind(uid);
      if (!mon || String(mon.ban) !== String(set)) continue;
      if (prev) mon.ban = [...prev]; else delete mon.ban;
    }
    ugBanWrite(book.filter((trip) => !back.includes(trip)));
    try { NS.Game.save(); } catch {}
  }
  function ugBanSync() {
    if (!nativeReady() || NS.TabLock?.mine?.() === false || NS.CatchUp?.held) return;
    const who = trainerKey(), book = ugBanBook();
    if (!book.some((trip) => trip.who === who)) { clearInterval(ugBanTimer); ugBanTimer = 0; return; }
    const S = NS.Game.S, away = new Set((S.under?.slots || []).flatMap((slot) => (slot?.mons || []).map((mon) => mon?.uid)));
    let changed = false;
    for (const trip of book) if (trip.who === who && !trip.sent && trip.uids.every((uid) => away.has(uid))) trip.sent = changed = true;
    if (changed) ugBanWrite(book);
    ugBanOff((trip) => trip.sent ? !trip.mons.some(({ uid }) => away.has(uid))
      : (Number(S.under?.n) || 0) > trip.runN || String(ugTeamOf(trip.bay)) !== String(trip.uids));
  }
  function ugBanWatch() {
    if (!ugBanTimer) ugBanTimer = setInterval(() => { try { ugBanSync(); } catch {} }, 1500);
  }
  if (ugBanBook().length) ugBanWatch();

  const ugSimKey = (m) => { const ban = ugUsualBan(m); return [m.uid, m.id, m.level, m.rank || 0, m.taste ? JSON.stringify(m.taste) : '', ban ? JSON.stringify(ban) : ''].join(':'); };
  async function ugSimExact(team, themeKey, start, runN, job, sky = job.skyByRun?.get(runN) || job.sky, idle = null) {
    const raw = await ugSimRaw(team, themeKey, start, runN, job, sky, idle);
    return job.goal ? job.goal.view(raw) : raw;
  }
  // 有密钥时用几个随便的种子各打一场。每层平均掉多少是已知的，所以只有「能走多深」要靠打，至尊和传说直接查表
  const UG_BLIND_SEEDS = ['b1', 'b2', 'b3', 'b4', 'b5'];
  function ugAverage(runs, start, order) {
    const depths = runs.map((r) => Math.max(0, Math.floor(r.floors))), mean = (list) => list.reduce((n, v) => n + v, 0) / list.length, { tiers } = ugExpect(start);
    const usual = (tier) => Math.round(mean(depths.map((d) => (d >= start ? tiers[d - 1]?.[tier] || 0 : 0))) * 100) / 100;
    const rewards = runs[0].rewards.map((_, i) => Math.round(mean(runs.map((r) => r.rewards[i] || 0)) * 100) / 100);
    rewards[0] = ugMegaOpen() ? usual(4) : 0; rewards[1] = usual(3);
    // 道具、化石同样取平均
    const blend = (part) => { const sum = {}; for (const run of runs) for (const [id, n] of Array.isArray(run[part]) ? run[part].map((x) => [x.id, x.count]) : Object.entries(run[part] || {})) sum[id] = (sum[id] || 0) + n; return Object.fromEntries(Object.entries(sum).map(([id, n]) => [id, Math.round(n / runs.length * 100) / 100])); };
    const depth = Math.round(mean(depths)), passed = depths.filter((d) => d >= start).length >= runs.length * .75;
    return { start, depth, depths: [Math.min(...depths), Math.max(...depths)], passed, blind: true, supreme: rewards[0], legend: rewards[1], duration: Math.round(mean(runs.map((r) => r.duration))), supremeFloors: [], rewards, items: blend('items'), fossils: blend('fossils'), plates: Math.round(mean(runs.map((r) => r.plates || 0)) * 100) / 100, order };
  }
  async function ugSimRaw(team, themeKey, start, runN, job, sky, idle) {
    const blind = job.blind ??= ugBlind() === true, key = [blind ? '平均' : runN, themeKey, start, sky, team.map(ugSimKey).sort().join(','), ...idle ? ['禁'] : []].join('|');
    const bans = idle && Object.fromEntries(team.filter((m) => idle[m.uid]).map((m) => [m.uid, [...ugUsualBan(m) || [], ...idle[m.uid]]]));
    const memo = (job.exactMemo ||= new Map());
    if (memo.has(key)) return memo.get(key);
    const inflight = (job.exactInflight ||= new Map());
    const depthCap = ugDepthCapOf(job.scope);
    if (inflight.has(key)) return inflight.get(key);
    // 同一支队伍换个先后，层数偶尔不同，所以连先后一起记下，应用时照着排
    const order = team.map((m) => m.uid);
    const run = (async () => {
      if (job.stop) throw new Error('stopped');
      const at = Date.now();
      let result = null;
      if (blind) {
        const ask = (seed) => ugSbSim(job, { uids: order, themeKey, start, seed, withLoot: 'detail', depthCap, sky, ...bans ? { bans } : {} });
        const runs = job.useSandbox ? (await Promise.all(UG_BLIND_SEEDS.map(ask))).filter(Boolean) : [];
        if (runs.length < 2) throw new Error('sandbox unavailable');
        result = ugAverage(runs, start, order);
        // done 按队伍记，和 total 一样；真正打了几场另外记。混在一起会让进度早早停在 99%
        job.fights = (job.fights || 0) + runs.length - 1;
      } else if (job.useSandbox) {
        const res = await ugSbSim(job, { uids: order, themeKey, start, seed: runN, withLoot: 'detail', depthCap, sky, ...bans ? { bans } : {} });
        if (res) {
          const depth = Math.max(0, Math.floor(res.floors));
          result = { start, depth, passed: depth >= start, supreme: Math.max(0, Math.floor(+res.supreme || 0)), legend: Math.max(0, Math.floor(+res.legend || 0)), duration: res.duration, supremeFloors: res.supremeFloors, rewards: res.rewards, items: res.items, fossils: res.fossils, plates: res.plates, order };
          job.sbErrors = 0;
          if (job.fresh?.length < 45 * Math.max(1, job.workers)) job.fresh.push(key);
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
        try { sim = await NS.Underground.simulate(bans ? team.map((m) => bans[m.uid] ? { ...m, ban: bans[m.uid] } : m) : team, NS.Underground.themeOf(themeKey), start, runN); } catch {}
        let depth = Math.max(0, Math.floor(Number(sim?.floors) || 0));
        if (depthCap > 0) depth = Math.min(depth, depthCap);
        const tally = ugTally(Array.isArray(sim?.loot) ? sim.loot.slice(0, depth) : [], depth);
        const G = NS.Game, U = G.S?.under || {};
        const g = [...tally.geodes];
        for (const p of tally.plates) if (U.plates?.[p.type] || (NS.FORMS?.plateForm && G.owns?.(NS.FORMS.plateForm(p.type)))) g[p.t]++;
        if (!ugMegaOpen()) g[4] = 0;
        result = { start, depth, passed: depth >= start, supreme: Math.max(0, Math.floor(Number(g[4]) || 0)), legend: Math.max(0, Math.floor(Number(g[3]) || 0)), order };
      }
      if (idle) Object.assign(result, { idle, idleText: ugIdleText(team, idle) });
      job.last = Date.now() - at;
      job.done++;
      memo.set(key, result);
      return result;
    })();
    inflight.set(key, run);
    try { return await run; } finally { inflight.delete(key); }
  }
  const ugSameThree = (a, b) => a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|');
  // 按模拟时的先后排好三只。旧版本存下的方案没有记先后，当时都是战力高的排前面
  function ugOrdered(uids, order) {
    if (Array.isArray(order) && ugSameThree(order, uids)) return [...order];
    const power = new Map(uids.map((uid) => [uid, ugPower(ugStats(NS.Game.getMon(uid) || {}))]));
    return [...uids].sort((a, b) => power.get(b) - power.get(a));
  }
  // 从最高的起始层往下试，第一个打得过的就是这支队伍的起始层
  async function ugFirstPass(mons, th, runN, job, starts) {
    let result = null;
    for (const start of [...starts].reverse()) {
      result = await ugSimExact(mons, th, start, runN, job);
      if (result.passed) break;
    }
    return result;
  }
  // 起始层都没打过的一趟什么也拿不到，排在所有打得过的后面
  // 有传说的，一样多时从高处出发省时间；走不到传说的改看总收获，不然从最高处走两步就回来，几乎空手
  const ugScoreOpt = (r) => r.passed === false ? r.depth - 1e6 : r.supreme * 1e6 + r.legend * 1e3 + (r.supreme || r.legend ? r.start * 2 : ugHaul(r) / (ugHaul(r) + 2e5) * 900) + r.depth * 0.1;
  // 至尊、传说以外的大约值多少钱：罕见、少见、常见晶洞，神奇糖果，化石，碎片，其他道具，钱。没有明细的按走了几层估
  const UG_HAUL = [0, 0, 6e4, 2e4, 6e3, 1e4, 8e3, 500, 1500, 1];
  const ugHaul = ({ rewards, start = 1, depth = 1 }) => Array.isArray(rewards) ? rewards.reduce((n, v, i) => n + (UG_HAUL[i] || 0) * v, 0) : Math.max(0, depth - start + 1) * 1500;
  // 十次排班：同一支队伍从哪层出发都没有传说时，记下每个起始层比最好的少拿几成（差一成以内不算）
  function ugMarkWaste(options) {
    for (const byTheme of options.values()) for (const list of byTheme.values()) {
      const teams = new Map();
      for (const option of list) teams.set(option.teamKey, [...teams.get(option.teamKey) || [], option]);
      for (const group of teams.values()) {
        if (group.length < 2 || group.some(({ result }) => result.supreme || result.legend)) continue;
        const most = Math.max(...group.map(({ result }) => ugHaul(result)));
        for (const option of group) { const lost = most ? 1 - ugHaul(option.result) / most : 0; if (lost > .1) option.waste = Math.round(lost * 100) / 100; }
      }
    }
    return options;
  }
  const ugTripDetail = (outcome) => ({ ...outcome, items: Object.entries(outcome.items || {}).map(([id, count]) => ({ id, name: itemInfo(id), count })) });
  async function ugPlanLocal(st, job, other = false) {
    const { scope, ten, goal } = job;
    const excludedSet = ugBarred(scope);
    // 每位好友还能借几只：今天用掉的和手动保留配队里占用的都要扣掉
    const lentRoom = new Map();
    const lentLeft = (mon) => {
      const { from } = mon.lent, borrowed = st.at ? {} : NS.FriendLend.st().used || {};
      if (!lentRoom.has(from)) lentRoom.set(from, (st.at ? Number(NS.FriendLend.MAX) || 3 : ugLentRoom(from)) - [...excludedSet].filter((uid) => uid.startsWith(`f:${from}:`) && !borrowed[uid]).length);
      return lentRoom.get(from);
    };
    job.lentRoom = lentLeft;
    // 一模一样的几只里，先用今天还没借过的好友
    const lentOwed = (mon) => st.at ? 0 : Object.keys(NS.FriendLend.st().used || {}).filter((uid) => uid.startsWith(`f:${mon.lent.from}:`)).length;
    job.lent = (job.lent || []).map((mon, i) => [mon, lentOwed(mon), i]).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(([mon]) => mon);
    const lentPool = job.lent.filter((mon) => !excludedSet.has(mon.uid) && lentLeft(mon) > 0).map((mon) => ugEntry(st, mon));
    // 昨天派出的队伍领取后也能再派，只在十次排班里等它们回来
    const awayPool = job.away = ten ? ugAwayPool(st).filter((p) => !excludedSet.has(String(p.mon.uid))) : [];
    const pool = [...ugPool(st).filter((p) => !excludedSet.has(String(p.mon.uid))), ...awayPool, ...lentPool];
    const scanDepth = ugScanDepthOf(scope.scanDepth);
    const starts = ugStarts(st).filter((s) => s <= scanDepth);
    const outEnd = (b) => (b.slot && !b.prog?.done ? +b.slot.end || 0 : 0);
    // 某一趟最早 readyAt 才能派出，那时还没回来的不能用；以后的趟次时间未定，先都算上
    const backBy = (list, readyAt) => (awayPool.length ? list.filter((p) => !(p.backAt > readyAt)) : list);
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
    const xray = ugXrayOf(st, scanDepth, job);
    // 队伍还没归来的栏位，按归来后派出的昼夜计算
    job.skyByRun = new Map(visibleBays.map((b, i) => [baseRunN + i, ugSkyAt(Math.max(st.at ?? ugNow(), outEnd(b)))]));

    // 透视剪枝：仅搜索能拿满至尊（或传说最多）的起步层，定队后再补齐全部 6 个起步层展示
    // 玩家选了固定起始层：都从这一层出发，打不过的队伍才降到打得过的最高一层
    const fixed = starts.includes(scope.from) ? starts.filter((s) => s <= scope.from) : null;
    // 想省时间时，有至尊的趟次从拿得全至尊的最高一层出发，其余的都从最高层出发，打不过再降
    // other：换另一种找法。十次排班两种都找一遍，见 ugPlanTen
    const hurry = !fixed && (scope.pace || 'best') !== 'best' !== other;
    const ladderOf = (stepIdx) => {
      if (fixed) return fixed;
      const byStart = hurry && xray.trips[stepIdx]?.byStart, most = byStart && Math.max(0, ...byStart.map((o) => o.supreme));
      return byStart && (most ? byStart.filter((o) => (goal ? o.supreme >= most * .9 : o.supreme === most)).map((o) => o.start) : starts);
    };
    const searchStartsOf = (stepIdx) => {
      if (fixed) return [scope.from];
      const trip = xray.trips[stepIdx];
      if (!trip?.byStart?.length) return starts;
      const maxSup = Math.max(0, ...trip.byStart.map((o) => o.supreme));
      if (hurry && !maxSup) return starts.slice(-1);
      let picked;
      if (goal) picked = trip.tops;
      else if (maxSup > 0) {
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
        // 好友放的多是同几种：一样的只留一只，名额让给更多种
        const lentKinds = ugField(lentFree), pick = (f) => [...lentKinds].sort((a, b) => f(b) - f(a)).slice(0, 8);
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
    job.fresh ||= [];
    if (pool.length >= 3 && !job.useSandbox) await ugPrepareSandbox(job);
    job.exactMemo = ugExactMemo(st, scope, job.level);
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
          const { seedTeams } = buildSeedTeams(backBy(pool, outEnd(b)), b.next, { cands: 10, seeds: 2, lentSeeds: 1 }, false);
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
            if (c.targetSup > 0 && r.supreme < c.targetSup * (goal ? .5 : 1)) {
              dropBays.add(bayId);
              autoSkippedDeep.push({ bay: bayId, theme: labelTheme(c.th), reason: goal ? `只到 ${r.depth} 层，想要的奖励太少` : `未能打穿本趟至尊（仅到 ${r.depth} 层）` });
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
          const { seedTeams } = buildSeedTeams(backBy(pool, 0), th, { cands: 10, seeds: 1 }, false);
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
        readyAt: outEnd(visibleBays[i]),
        maxSup: t?.supreme || 0,
        maxSupFloor: t?.supremeFloors?.length ? Math.max(...t.supremeFloors) : 0,
        maxLeg: t?.legend || 0,
      });
    }
    for (let i = visibleBays.length; i < maxToday; i++) {
      const t = xray.trips[i];
      // 空闲排班只给后面有至尊的趟次留强队；要别的奖励时每趟都有，就不留了
      if (!t || (!ten && (goal || !(t.supreme > 0)))) continue;
      const th = futureThemePool.length ? futureThemePool[(i - visibleBays.length) % futureThemePool.length] : allowedThemes[0];
      if (!th) continue;
      dayTrips.push({
        stepIdx: i,
        bay: null,
        th,
        runN: baseRunN + i,
        future: true,
        readyAt: Infinity,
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
        const options = (xray.trips[trip.stepIdx]?.byStart || []).filter((o) => o.supreme > 0 && (!fixed || o.start === scope.from))
          .map((o) => ({ start: o.start, first: Math.min(...o.supremeFloors, 1e4), best: Infinity, worth: o.supreme }))
          .sort((a, b) => (goal ? b.worth - a.worth : a.first - b.first) || b.start - a.start).slice(0, goal ? 2 : 3);
        // 第一趟只能用现在就摆着的主题
        const themes = options.length ? allowedThemes.filter((th) => trip.stepIdx || shown.has(th)) : [];
        for (const th of themes) {
          // 有归来的强队可选时少试几支就够，免得计算变慢
          const { seedTeams, swapOrder, lentOrder = [] } = buildSeedTeams(backBy(pool, trip.readyAt), th, { cands: 12, seeds: goal ? 12 : awayPool.length ? 21 : 27, lentSeeds: 6 }, false);
          cases.push({ trip, th, options, seedTeams, swapOrder, lentOrder, tried: new Set(), hits: 0, short: Infinity, top: null });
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
      await run(40, (c) => c.hits ? [] : [0, 1, 2].flatMap((slot) => [...c.swapOrder.filter((p) => !c.top.includes(p)).slice(0, 8), ...c.lentOrder.slice(0, 4)]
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
      const free = backBy(pool, trip.readyAt).filter((p) => !taken.has(p.mon.uid) && lentOk(p.mon));
      if (free.length < 3) continue;
      const cfg = trip.future ? LFut : LVis;
      const searchStarts = searchStartsOf(trip.stepIdx), ladder = ladderOf(trip.stepIdx);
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
          for (const entry of fresh) for (const s of ladder ? searchStarts.slice(0, 1) : searchStarts) tasks.push({ entry, start: s });
          const results = await ugRunPool(tasks, ({ entry, start }) => ladder ? ugFirstPass(entry.mons, trip.th, trip.runN, job, ladder) : ugSimExact(entry.mons, trip.th, start, trip.runN, job), job);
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
    }
    const idleTasks = ten || !scope.bans ? [] : visTrips.flatMap((tr) => {
      const cur = assigned.get(tr), idle = ugIdleOf(cur.mons, job);
      return idle ? cur.startOptions.map((plain) => ({ tr, cur, idle, plain })) : [];
    });
    if (idleTasks.length) {
      job.total = Math.max(job.total, job.done + idleTasks.length);
      const quiet = await ugRunPool(idleTasks, ({ tr, cur, idle, plain }) => ugSimExact(cur.mons, tr.th, plain.start, tr.runN, job, undefined, idle), job);
      for (const [i, { cur, plain }] of idleTasks.entries()) if (scoreOpt(quiet[i]) > scoreOpt(plain)) cur.startOptions[cur.startOptions.indexOf(plain)] = quiet[i];
    }
    if (!ten && (fillTasks.length || idleTasks.length)) {
      for (const tr of visTrips) {
        const cur = assigned.get(tr);
        cur.startOptions.sort((a, b) => a.start - b.start);
        let bestOpt = cur.startOptions[0], bestScore = -1;
        for (const opt of cur.startOptions) {
          const sc = scoreOpt(opt);
          if (sc > bestScore) { bestScore = sc; bestOpt = opt; }
        }
        if (fixed) bestOpt = cur.startOptions.findLast((o) => o.passed && o.start <= scope.from) || bestOpt;
        else if (scope.pace === 'fast') bestOpt = ugQuickest(cur.startOptions, bestOpt);
        cur.bestOpt = bestOpt;
        cur.bestScore = scoreOpt(bestOpt);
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
        startOptions: goal && !ten ? cur.startOptions.map((o) => ugPlainResult(goal, o)) : cur.startOptions,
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
        const from = assigned.has(tr) ? queue.indexOf(tr) : queue.findLastIndex((other) => backBy(assigned.get(other).ps, tr.readyAt).length === 3);
        if (from >= 0) baseTeams.set(tr.runN, assigned.get(queue.splice(from, 1)[0]));
      }
      // 每个主题最省的一支，加一支和它不重人的，免得几趟抢同一只精灵
      const themedPicks = tr => {
        const hits = themed.get(tr) || [];
        return allowedThemes.flatMap(th => {
          const list = hits.filter(hit => hit.themes.has(th)).sort((a, b) => b.bestOpt.supreme - a.bestOpt.supreme || a.powerSum - b.powerSum);
          // 有队伍还没归来时，后面的趟次再留一支全在仓库里的，免得都要等
          return [list[0], list.find(hit => !hit.ps.some(p => list[0].ps.includes(p))), tr.future && awayPool.length && list.find(hit => hit.ps.every(p => !p.backAt))].filter(Boolean);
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
      ugMark(job, '候选队伍', () => ({ pool: pool.length, lent: lentPool.length, away: awayPool.length, trips: [...out.candidates].map(([runN, list]) => ({ runN, teams: list.map((t) => [t.key, Math.round(t.power), t.starts || 0, t.base ? 1 : 0]) })) }));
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
  // 一只精灵对每个守卫占多少便宜：双方各要打几下才能打倒对方，相除取对数
  function ugEdges(st, foes) {
    const G = NS.Game, side = (mon) => ({ mon, stats: G.statsOf(mon), max: G.maxHp(mon), types: G.DEX[mon.id].types });
    const guards = foes.map((id) => side({ uid: 'foe', id, level: 100, rank: 3, foe: true, statMult: st.C.GUARD_MULT || 2, hpMult: 1 }));
    const turns = (a, b) => {
      const move = G.bestMoveAgainst(a.mon, b.types);
      if (!(move?.power > 0)) return 1e3;
      const bonus = b.types.reduce((v, t) => v * (NS.TYPE_CHART[move.type]?.[t] ?? 1), a.types.includes(move.type) ? 1.5 : 1);
      const phys = move.cat === 'phys', hit = (42 * move.power * (phys ? a.stats.atk : a.stats.spa) / (phys ? b.stats.def : b.stats.spd) / 50 + 2) * bonus * (move.acc ?? 100) / 100;
      return hit > 0 ? Math.max(1, b.max / hit) : 1e3;
    };
    return (mon) => { const me = side(mon); return guards.map((foe) => Math.max(-3, Math.min(3, Math.log2(turns(foe, me) / turns(me, foe))))); };
  }
  // 互补队：不看主题，按「三只合起来能对付多少种守卫」依次组出十来支互不重人的队，再让最强的三队互换队员。
  // 每趟分一支主队，有至尊的趟次多试几支。逐趟找队时强的几只常挤在一起，这些队正好补上
  function ugMutualTeams(st, job, trips) {
    const U = NS.Underground, barred = ugBarred(job.scope);
    const lentAll = ugField((job.lent || []).filter((mon) => job.lentRoom?.(mon) > 0).map((mon) => ugEntry(st, mon)));
    const pool = [...ugPool(st), ...(job.away || []), ...lentAll].filter((p) => !barred.has(String(p.mon.uid)));
    const foes = [...new Set(st.C.THEMES.flatMap((t) => U.guardsOf(t.key)))], edgeOf = ugEdges(st, foes);
    const free = [...pool].sort((a, b) => b.power - a.power).slice(0, 90).map((p) => ({ ...p, edge: edgeOf(p.mon) }));
    const teams = [];
    while (teams.length < trips.length + 3) {
      const team = [];
      for (let slot = 0; slot < 3; slot++) {
        let best = null, high = -Infinity;
        for (const p of free) {
          if (team.includes(p) || !ugCanGo([...team, p])) continue;
          const gain = p.edge.reduce((n, v, i) => n + (slot ? .3 * v + .7 * Math.max(...team.map((q) => q.edge[i]), v) : v), 0) / foes.length + p.power / 8000;
          if (gain > high) { high = gain; best = p; }
        }
        if (best) team.push(best);
      }
      if (team.length < 3) break;
      teams.push(team);
      for (const p of team) free.splice(free.indexOf(p), 1);
    }
    const swaps = [];
    if (teams.length > 2) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      swaps.push(teams[0].map((p, k) => (k === i ? teams[1][j] : p)), [teams[0][i], teams[1][j], teams[2][(i + j) % 3]]);
    }
    const entry = (ps, base, starts) => {
      const mons = [...ps].sort((a, b) => b.power - a.power).map((p) => p.mon);
      return { key: mons.map((m) => m.uid).sort().join('|'), mons, power: ps.reduce((n, p) => n + p.power, 0), base, starts, extra: true };
    };
    // 至尊多的、藏得深的趟次先分到强队。换出来的队只为至尊而来，只试拿得全至尊的两层
    const order = [...trips].sort((a, b) => b.supreme - a.supreme || Math.min(...b.supremeFloors, 1e4) - Math.min(...a.supremeFloors, 1e4));
    return new Map(order.map((trip, at) => {
      const starts = trip.tops?.slice(0, 2) || (trip.supreme ? trip.byStart.filter((o) => o.supreme === trip.supreme).map((o) => o.start).slice(-2) : []);
      // 要别的奖励时每一趟都有用，各支队伍都试
      const near = teams.slice(0, job.goal ? teams.length : trip.supreme ? 5 : 2).filter((ps) => ps !== teams[at]);
      return [trip.runN, [...teams[at] ? [entry(teams[at], true)] : [], ...near.map((ps) => entry(ps, false)),
        ...trip.supreme ? swaps.filter(ugCanGo).map((ps) => entry(ps, false, starts)) : []]];
    }));
  }
  // 从高层出发找到的队和从最划算的一层找到的队各有长处，只用一种常会漏掉一颗至尊或少派一两趟。
  // 十次排班两种都找，再加上互补队，候选合在一起排
  async function ugPlanTen(st, job) {
    const result = await ugPlanLocal(st, job), fixed = ugStarts(st).includes(job.scope.from);
    if (!result.candidates) return result;
    const add = (more) => {
      for (const [runN, list] of result.candidates) for (const team of more?.get(runN) || []) {
        const at = list.findIndex((known) => known.key === team.key);
        if (at < 0) list.push(team);
        else if (list[at].starts && !team.starts) list[at] = { ...team, base: team.base || list[at].base, extra: false };
        else list[at].base ||= team.base;
      }
    };
    if (!fixed) add((await ugPlanLocal(st, job, true)).candidates);
    add(ugMutualTeams(st, job, ugXrayOf(st, ugScanDepthOf(job.scope.scanDepth), job).trips.filter((trip) => result.candidates.has(trip.runN))));
    add(job.handOver);
    return result;
  }
  // ---- The plan's trips still to send ----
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
  // Whether a bay's three can still go together: in the PC, not gone today or on a Candy Factory run, allowed in
  // Sinnoh, kept apart by nothing (any three the plan leaves always can)
  // showLent: 只用于界面，借来的队员先按计划里的记录算可用，点应用时再核对
  function ugStepOk(st, x, showLent = false) {
    if (!x.mons) return true;
    const G = NS.Game, candy = ugCandy(), away = ugGodAway(st), mons = x.mons.map((m) => (m.lent && showLent ? m : G.getMon(m.uid)));
    const allowed = (m) => {
      if (m.lent) return showLent || !ugLentWhy(st, m);
      try { return G.can(m, 'region', 'sinnoh') == null; } catch { return false; }
    };
    return !mons.some((m) => !m || (!m.lent && st.used[m.uid]) || candy.has(m.uid) || away(m) || !allowed(m)) && ugCanGo(mons.map((mon) => ({ mon })));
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
  // Whether a bay's team is a step's three, in the order they were simulated
  function ugHolds(x) {
    const team = ugTeamOf(x.bay);
    return !!x.mons && team.length === x.mons.length && x.mons.every((m, i) => team[i] === m.uid);
  }
  // 还没选上的起始层，按栏位记。地下通道的画面没打开时选不了：先记着（刷新网页也还在），画面一出来就选；
  // 点「出发」的那一下再核对一次，所以不会带着旧的起始层出去。玩家自己在画面上改过的，以玩家的为准
  const UG_FROM_WANT = 'ugFromWant', ugFromWants = new Map();
  let ugFromWantsOf = null;
  function ugWants() {
    const who = trainerKey();
    if (!who || ugFromWantsOf === who) return ugFromWants;
    ugFromWantsOf = who; ugFromWants.clear();
    const saved = store.get(UG_FROM_WANT, null);
    if (saved?.who === who && Array.isArray(saved.list)) for (const one of saved.list) {
      if (Number.isInteger(one?.bay) && Number.isInteger(one.start) && Array.isArray(one.uids)) ugFromWants.set(one.bay, { start: one.start, theme: one.theme ?? null, uids: one.uids });
    }
    return ugFromWants;
  }
  const ugSaveWants = () => store.set(UG_FROM_WANT, { who: ugFromWantsOf, list: [...ugFromWants].map(([bay, one]) => ({ bay, ...one })) });
  function ugDropWant(bay) { if (ugWants().delete(bay)) ugSaveWants(); }
  // 放好队伍以后选起始层。回来了还没领的那一栏，领取后主题可能会换，就不拿主题来核对
  function ugWantFrom(st, b, start, uids) {
    ugWants().delete(b.bay);
    if (!ugPickFrom(st, b.bay, start)) ugFromWants.set(b.bay, { start, theme: b.slot ? null : b.next, uids: uids.slice() });
    ugSaveWants();
  }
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
    if (best?.plan?.ten && x?.runN !== expectedRunN || x?.mons?.some((m) => scope.excludedUids?.includes(m.uid))) return false;
    const allowedStarts = st ? ugStarts(st) : [];
    const targetStart = Number.isInteger(customStart) && allowedStarts.includes(customStart) ? customStart : x?.start;
    if (!b || !allowedStarts.includes(targetStart) || !ugGoNow(st, [b], {steps:[x],by:live.by}).includes(x)) return false;
    x.start = targetStart;
    const order = x.startOptions?.find((o) => o.start === targetStart)?.order;
    if (Array.isArray(order) && ugSameThree(order, x.mons.map((m) => m.uid))) x.mons = order.map((uid) => x.mons.find((m) => m.uid === uid));
    const uids = x.mons.map((m) => m.uid);
    for (const y of ugBays(st)) {
      const team = y.bay === x.bay ? null : G.S.eventTeams?.[ugTeamKey(y.bay)];
      if (Array.isArray(team)) for (let i = team.length - 1; i >= 0; i--) if (uids.includes(team[i])) team.splice(i, 1);
    }
    const team = G.eventTeam(ugTeamKey(x.bay));
    team.splice(0, team.length, ...uids);
    G.save();
    ugBanOn(x.bay, [x.runN, x.trip, st.U.n].find(Number.isInteger) || 0, uids, x.startOptions?.find((o) => o.start === targetStart)?.idle);
    if (best?.plan?.ten) ugSavePlan(owner,best);
    // Its start floor: now on the Underground screen, else once that is on the page
    ugWantFrom(st, b, targetStart, uids);
    try { NS.App.refresh(); } catch {}
    return true;
  }
  // 把记着的起始层选上：派出去了、换了队伍或主题的就不管了
  function ugFromSync(only = null) {
    if (!ugWants().size) return;
    const st = ugState();
    if (!st) return;
    const bays = ugBays(st);
    for (const [bay, want] of [...ugFromWants]) {
      if (only !== null && bay !== only) continue;
      const b = bays.find((y) => y.bay === bay), team = ugTeamOf(bay);
      if (!b || b.slot && !b.prog?.done || want.theme != null && !b.slot && b.next !== want.theme || team.length !== want.uids.length || want.uids.some((uid, i) => uid !== team[i])
        || ugPickFrom(st, bay, want.start)) ugDropWant(bay);
    }
  }
  setInterval(() => { try { if (nativeReady()) ugFromSync(); } catch {} }, 500);
  // 抢在游戏前面：出发的那一下起始层还没选上，就先选好再走
  document.addEventListener('click', (event) => {
    const go = event.target?.closest?.('#ug-root [data-ug-go]');
    if (go && !go.disabled) try { ugFromSync(Number(go.dataset.ugGo)); } catch {}
  }, true);
  document.addEventListener('change', (event) => {
    const pick = event.isTrusted && event.target?.closest?.('#ug-root [data-ug-from]');
    if (pick) try { ugDropWant(Number(pick.dataset.ugFrom)); } catch {}
  }, true);
  // 放好以后跟玩家说的话：起始层真选上了才说选好了
  const ugApplied = (bay) => { const want = ugWants().get(bay); return want ? '队伍已放好。起始层要打开游戏的「地下通道」才能选，到时会自动选成 F' + want.start + '，点出发时再核对一次。' : '已应用队伍和起始层，出发仍由您确认。'; };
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
    const gap = (floor) => Math.floor(C.FLOOR_EXTRA + (NS.Underground.wallMs(0, from, floor) / C.WALL_SLOW[0]) * Math.min(...C.WALL_SLOW) / C.STEP_MS);
    let top = Math.max(0, Math.min(Math.floor(+r.floors || 0), C.FLOORS, at.length));
    for (let f = from; f <= top; f++) if (!(at[f - 1] - (f > from ? at[f - 2] : 0) >= gap(f))) { top = f - 1; break; }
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
  // 派出后和计划对一下：照哪份方案派的、计划到第几层。记下来，刷新页面后还在
  const UG_PLANNED = 'under-planned';
  let ugPlanned = null;
  function ugWatchSends(slots) {
    const who = trainerKey();
    if (ugPlanned?.who !== who) { const saved = store.get(UG_PLANNED, null); ugPlanned = saved?.who === who && saved.list && typeof saved.list === 'object' ? saved : { who, list: {} }; }
    const fresh = slots.filter((s) => ugSlotId(s) && !(ugSlotId(s) in ugPlanned.list) && Number.isFinite(s.res?.floors));
    if (!fresh.length) return;
    // 刷新后还没打开过面板，存着的方案没读进来，先读，不然对不上
    selectOwner();
    const n = Number(NS.Game.S.under.n) || 0, latest = [...slots].sort((a, b) => b.start - a.start);
    const planned = [ugResults.ten, ugResults.plan].flatMap((r) => [
      ...(r?.plan?.schedules?.scenarios || []).flatMap((s) => s.actions.filter((a) => a.kind === 'send').flatMap((a) => [a, a.backup && { ...a, ...a.backup }].filter(Boolean)).map((a) => ({ runN: a.runN, th: a.th, key: a.teamKey, start: a.result.start, depth: a.result.depth }))),
      ...(r?.plan?.steps || []).filter((s) => s.mons?.length && s.floors > 0).flatMap((s) => (s.startOptions?.length ? s.startOptions : [{ start: s.start, depth: s.floors }]).map((o) => ({ runN: s.runN, th: s.th, key: s.mons.map((m) => String(m.uid)).sort().join('|'), start: o.start, depth: o.depth }))),
    ]);
    for (const s of fresh) {
      const runN = n - 1 - latest.indexOf(s), key = (s.team || s.mons.map((m) => m?.uid)).map(String).sort().join('|');
      const same = planned.filter((p) => p.th === s.theme && p.key === key && p.start === (s.from || 1) && p.depth > 0), exact = same.find((p) => p.runN === runN);
      // 同一趟、同一支队，只是起始层和方案不一样：抽到的东西就完全不同，要说清楚
      const off = !exact && planned.find((p) => p.th === s.theme && p.key === key && p.runN === runN && p.depth > 0), hit = exact || !off && same[0];
      ugPlanned.list[ugSlotId(s)] = hit ? { runN, depth: hit.depth, moved: hit.runN !== runN } : off ? { runN, depth: off.depth, moved: false, start: off.start } : null;
    }
    const alive = new Set(slots.map(ugSlotId));
    for (const id of Object.keys(ugPlanned.list)) if (!alive.has(id)) delete ugPlanned.list[id];
    store.set(UG_PLANNED, ugPlanned);
  }
  function ugRecord() {
    const slots = NS?.Game?.S?.under?.slots;
    if (!Array.isArray(slots)) return;
    try { ugWatchSends(slots); } catch {}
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

  const themeLabels={flooded:'水淹洞窟',volcanic:'火山洞窟',crystal:'晶石洞窟',dark:'幽暗洞窟',ancient:'古代洞窟',galleries:'矿坑通道',
    lush:'繁茂洞窟',industrial:'工业洞窟',frozen:'冰封洞窟',ossuary:'骸骨洞窟',hideout:'巢穴洞窟',meteor:'陨石洞窟'};
  const labelTheme=key=>{
    if(!key)return '待抽取';
    const name=ugTheme(key)?.name;
    const translated=name&&NS._t?.(name);
    return translated&&translated!==name?translated:themeLabels[key]||name||key;
  };
  const monInfo=mon=>({id:mon.id,name:NS.Game.DEX?.[mon.id]?.name||'#'+mon.id,shiny:!!(mon.shiny??mon.s),level:mon.level,rank:mon.rank||0,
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
    const theirs='这是别的存档的方案，没有导入。您自己的方案没动。';
    if(pkg.payload.who&&pkg.payload.who!==owner)return {ok:false,error:theirs};
    // 旧文本没写是哪个存档的，看要派的队员在不在：缺一半以上就不收
    {
      const st=ugState(), sent=st&&pkg.payload.day===st.day?st.U.n||0:0, here=new Set([...(NS.Game.S.mons||[]),...(st?.slots||[]).flatMap(slot=>slot.mons||[])].map(mon=>mon?.uid));
      const need=[...new Set(pkg.payload.plan.steps.filter(step=>!(step?.runN<sent)).flatMap(step=>Array.isArray(step?.uids)?step.uids:[]))].filter(uid=>!ugIsLent(uid));
      if(need.length&&need.filter(uid=>!here.has(uid)).length*2>=need.length)return {ok:false,error:pkg.payload.who?'方案里的队员大多已经不在仓库，没有导入。您现在的方案没动。':theirs};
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
      const out=new Map(st.slots.flatMap(s=>s.mons||[]).map(m=>[m?.uid,m]));
      const steps=raw.plan.steps.map(s=>{
        const mons=(s.uids||[]).map(u=>ugIsLent(u)?(s.lent?.uid===u&&s.lent.lent?s.lent:null):G.getMon(u)||raw.plan.ten&&out.get(u)).filter(Boolean);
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
    owner=current;ugResults.plan=ugResults.ten=ugCompleted=null;notice='';
    ugCache={stamp:'',map:new Map()};
    ugLog=ugLogOf(store.get('ugLog',null));
    ugResults.plan=ugLoadSavedPlan(owner);
    ugResults.ten=ugLoadSavedPlan(owner,true);
  }
  function monitor(){
    if(!nativeReady())return;
    selectOwner();
    ugRecord();
  }
  let mineMonitoringActive = false;
  let calculationActive = false;
  // 挖矿记录随时都要记，没打开过 ⛏ 也一样；其余的打开后才需要
  const watchMine=()=>{try{if(mineMonitoringActive)monitor();else if(nativeReady())ugRecord();}catch{}};
  setInterval(()=>{watchMine();
    try{ugSbRelease();}catch{}
    void ugAutoStep();
  },5000);
  document.addEventListener('click',event=>{
    if(event.target instanceof Element&&event.target.closest('#ug-root [data-ug-take]'))watchMine();
  },true);
  const compareScheduleLoot = (a,b) => {
    for(let i=0;i<a.length;i++)if(a[i]!==b[i])return b[i]-a[i];
    return 0;
  };
  function scheduleThemePool(themes,groups){
    for(let size=groups.length;size>0;size--){
      const allowed=themes.filter(theme=>!groups.some((group,i)=>i<size&&group.includes(theme)));
      if(allowed.length)return allowed;
    }
    return themes;
  }
  // 别的栏位里，接下来的主题还是猜的那些。据此推出来的主题也不能算确定，要等它们照猜的派出去才算（doubt 记着还差哪几栏）
  const themesUnsure=siblings=>siblings.filter(b=>b.next?!b.seen:b.end==null).map(b=>b.bay);
  const themeProven=(b,bay)=>{
    if(!b.doubt?.includes(bay))return b;
    const doubt=b.doubt.filter(other=>other!==bay);
    return {...b,doubt,seen:!doubt.length};
  };
  // 空栏位和别的栏位主题相同时（对方正在探险，或栏位号更小），游戏会立刻随机换一个。
  // 换成哪个事先不知道，只记下可能的范围。maybe 是真正可能换出的主题，说不准时为空
  function redrawThemes(themes,bays,at){
    const list=[...bays];
    const shownBy=b=>b.theme||b.next;
    for(const [index,bay] of list.entries()){
      if(bay.end!=null||!bay.next)continue;
      const siblings=list.filter(b=>b!==bay);
      if(!siblings.some(b=>shownBy(b)===bay.next&&(b.end!=null||b.bay<bay.bay)))continue;
      const pool=scheduleThemePool(themes,[siblings.map(shownBy).filter(Boolean),siblings.map(b=>b.next).filter(Boolean)]);
      const unsure=themesUnsure(siblings), doubt=pool.length===1?unsure:null, maybe=unsure.length?null:pool;
      list[index]=pool.length===1?{...bay,next:pool[0],seen:!doubt.length,doubt,freeAt:at,maybe}:{...bay,next:null,seen:false,doubt,freeAt:at,pool,maybe};
      // 这一栏换过主题，原来猜的就无从证实了，靠它推出来的只能一直算猜的
      for(const [i,b] of list.entries())if(i!==index&&b.doubt?.includes(bay.bay))list[i]={...b,doubt:null};
    }
    return list;
  }
  // 一趟一队、互不重复的保底路线：先求趟数最多，再求至尊最多
  // late 是各趟最早能派时还没回来的精灵
  function ugBaseRoute(steps,options,close,late){
    const lists=steps.map((step,index)=>{
      const teams=new Map();
      for(const list of options.get(step.runN)?.values()||[])for(const o of list){
        if(o.mask&late[index])continue;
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
  // 至尊一个不少、传说最多少一成时，选最快回来的起始层
  function ugQuickest(options,best){
    const least=best.supreme||best.legend?0:ugHaul(best)*.9;
    return options.filter(o=>o.passed&&o.duration>0&&o.supreme>=best.supreme&&o.legend>=best.legend*.9&&(!least||ugHaul(o)>=least)).sort((a,b)=>a.duration-b.duration)[0]||best;
  }
  // 菜单只列值得选的方案，最多 20 个；ranked 已按至尊、传说从多到少排好，第一个是默认方案
  // loose：要的不是至尊、传说，合意程度少两成以内的都值得列
  function ugPickSchedules(ranked,loose=false){
    const best=ranked[0]?.rewards, seen=new Set();
    return ranked.filter(({rewards,finish})=>{
      const [supreme,legend]=rewards;
      // 至尊相同，传说最多少两成；至尊只许少一个，而且传说要比默认方案多才有意义
      if(loose?supreme<best[0]*.8:supreme===best[0]?legend<best[1]*.8:supreme<best[0]-1||legend<=best[1])return false;
      // 菜单上看着差不多的（奖励一样、跑完的时刻相差不到半小时）只留排在最前的
      const shown=[loose?Math.round(supreme/3e4):supreme,legend,loose?0:rewards[2],Math.round(finish/18e5)].join('/');
      return !seen.has(shown)&&!!seen.add(shown);
    }).slice(0,20);
  }
  // 最近的一趟只用栏位上已经显示、不会再变的主题，否则玩家眼前的主题和方案对不上，会一直无法应用。
  // 现在没有栏位能派、只等确定的主题又排不满时，才把第一趟靠随机主题、但能多派的路线也算进来
  async function buildMineSchedules(input,job){
    // 两种搜法各有擅长，结果合在一起挑：eager 不拖延出发，按已派趟数分别保留路线；另一种保留路线时不分趟数
    const {pace='best',limit,loose=false,toll}=input, tie=loose?.95:1;
    const run=how=>ugRunSearch(input,job,{sureFirst:true,limit,...how}), order=ugRouteOrder(input.deadline,0,true);
    // 再按「少跑一小时抵零点几个传说」（mu）找一遍，得到一批跑得快的路线，其中常有至尊更多的。
    // 候选一多，搜索会早早丢掉一些好路线，所以不带互补队的（plain）也照样找一遍。
    // 各种节奏看的是同一批路线，只是最后挑的不同
    const modes=[{eager:true},{eager:false},loose?{eager:true,toll}:{eager:true,mu:.7},{eager:true,plain:true},{eager:false,plain:true}];
    // 不把五份大地图同时复制到沙盒，低内存设备逐条搜。结果按原顺序合并。
    const width=Math.min(job.workers||1, navigator.deviceMemory<=4?1:3);
    const [first,steady,...others]=await ugRunPool(modes,run,job,width);
    const found=[first,steady], sure=found.flatMap(item=>item.states);
    const most=sure.reduce((n,state)=>Math.max(n,state.sent),0);
    if(most<input.steps.length&&!sure.some(state=>state.sent&&state.firstSend<=input.now)){
      for(const [index,item] of (await Promise.all([true,false].map(eager=>run({eager,sureFirst:false})))).entries()){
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
    const ranked=states.filter(state=>!state.deep||!states.some(other=>other.sent>=state.sent&&other.deep<state.deep)).sort(order);
    for(const {states} of others)ranked.push(...states.filter(state=>state.sent&&(!state.deep||!states.some(other=>other.sent>=state.sent&&other.deep<state.deep))));
    ranked.sort(order);
    // 有几趟走不到传说，为了早回来从高处出发、几乎空手：只用拿得多的起始层再找一遍，至尊、传说、趟数都不少才换
    if(!loose&&ranked[0]?.waste>0){
      const rich=(await Promise.all([true,false].map(eager=>run({eager,rich:true})))).flatMap(item=>item.states);
      ranked.push(...rich.filter(state=>state.sent&&(!state.deep||!states.some(other=>other.sent>=state.sent&&other.deep<state.deep))));
      ranked.sort(order);
    }
    // 默认方案的第一趟要干等两小时以上，而马上能派的方案至尊和趟数都不少、传说最多少一成时，改用马上能派的
    // 默认方案要等别的栏位回来、眼前却有空栏位时，搜索往往早早丢掉马上能派的路线，所以单独再找一遍，保证菜单里有
    const idle=input.bays.some(b=>b.end==null&&b.next&&!input.closed?.includes(b.next)), soon=state=>state.firstSend-input.now<=30*6e4;
    let ready=null;
    if(ranked[0]?.sent&&!soon(ranked[0])&&idle){
      const instant=(await Promise.all([true,false].map(eager=>run({eager,firstNow:true})))).flatMap(item=>item.states);
      ranked.push(...instant.filter(state=>state.sent&&soon(state)&&(!state.deep||!states.some(other=>other.sent>=state.sent&&other.deep<state.deep))));
      ranked.sort(order);
      ready=ranked.find(soon)||null;
    }
    // 至尊和趟数一个不少、传说最多少一成的方案里，最早跑完的那个
    const best=ranked[0];
    const near=best?.sent?ranked.filter(state=>state.sent>=best.sent&&state.rewards[0]>=best.rewards[0]*tie&&(loose||state.rewards[1]>=best.rewards[1]*.9)&&(loose||best.rewards[0]||best.rewards[1]||(state.waste||0)<=(best.waste||0))):[];
    const full=Math.max(...near.map(state=>state.sent)), quick=near.filter(state=>state.sent===full).sort((a,b)=>a.finish-b.finish)[0]||null;
    if(pace==='fast'&&quick)ranked.unshift(...ranked.splice(ranked.indexOf(quick),1));
    const top=ranked[0], waits=state=>state.firstSend-input.now>2*36e5;
    if(top?.sent&&waits(top)){
      const index=ranked.findIndex(state=>state.sent>=top.sent&&!waits(state)&&(loose?state.rewards[0]>=top.rewards[0]*tie:state.rewards[0]===top.rewards[0]&&state.rewards[1]>=top.rewards[1]*.9));
      if(index>0)ranked.unshift(...ranked.splice(index,1));
    }
    const picked=ugPickSchedules(ranked,loose);
    const second=state=>{
      const index=picked.indexOf(state);
      if(index>0)picked.splice(index,1);
      picked.splice(1,0,state);
      if(picked.length>20)picked.pop();
    };
    // 能早跑完一小时以上的方案、马上能派的方案，固定排在默认方案后面，由玩家决定
    const faster=quick&&picked[0]&&quick!==picked[0]&&picked[0].finish-quick.finish>=36e5?quick:null;
    if(faster)second(faster);
    if(ready&&picked[0]&&!soon(picked[0]))second(ready);
    return {explored:found.reduce((n,item)=>n+item.explored,0),trimmed:found.some(item=>item.trimmed),found:ranked.length,
      scenarios:picked.map(state=>({sent:state.sent,at:state.at,actions:input.whole?input.whole(state.actions):state.actions,rewards:state.rewards,power:state.power,coverage:state.coverage,finish:state.finish,
        ...state===ready&&picked[0]!==ready?{now:true}:{},...state===faster?{quick:true}:{}}))};
  }
  // 菜单直接写明至尊、传说数量，默认方案就取至尊最多的，至尊相同再取传说最多的（mu：少跑一小时抵几个传说）。
  // 两者都相同时，依次看趟数、能不能早跑完半小时以上、最近一趟能否更早出发、换了主题还能保住的至尊、最后一趟离当天结束是否太近（不足六小时才计较）。
  // 再相同时，多借的方案优先：借来的多拿钱、碎片和道具，还涨友情。借得一样多就早借的优先（risk 是借用助战的趟次之和）
  // full：挑方案时用，空手的几趟（waste）越少越好；搜路线时不看它，免得拖慢了后面有传说的
  function ugRouteOrder(deadline,mu=0,full=false){
    const spare=deadline-6*60*60*1000, lateness=state=>Math.max(0,state.lastSend-spare);
    return (a,b)=>b.rewards[0]-a.rewards[0]||(b.rewards[1]-mu*b.hours)-(a.rewards[1]-mu*a.hours)||b.sent-a.sent||a.deep-b.deep||(full?(a.waste||0)-(b.waste||0):0)||
      Math.round(a.finish/18e5)-Math.round(b.finish/18e5)||a.firstSend-b.firstSend||b.coverage-a.coverage||lateness(a)-lateness(b)||
      (b.lent||0)-(a.lent||0)||a.risk-b.risk||compareScheduleLoot(a.rewards,b.rewards)||a.power-b.power||a.at-b.at;
  }
  // 几种搜法互不相干，交给计算线程同时进行，也不占用游戏页面。线程里没有这份代码，连同输入一起送过去。
  // 送不过去或没回来时，照旧在页面里一个一个搜
  const ugSearchKit=()=>`const UG_SLICE_MS=0,ugSliceAt=0,ugPerfNow=()=>0,ugBreathe=async()=>{self.spiderBeat?.();};
    const compareScheduleLoot=${compareScheduleLoot},themesUnsure=${themesUnsure},themeProven=${themeProven};
    ${[scheduleThemePool,redrawThemes,ugBaseRoute,ugRouteOrder,ugCutOptions,searchMineSchedules].join('\n')}
    return async({options,skies,lent,...input},{plain,toll,rich,...how})=>{
      const cut=map=>ugCutOptions(map,{plain,toll,rich}), picked=cut(options), lists=skies?.lists&&new Map([...skies.lists].map(([sky,map])=>[sky,cut(map)]));
      const skyAt=at=>skies.turns.reduce((sky,turn)=>at>=turn.at?turn.sky:sky,skies.from);
      const optionsAt=at=>{
        if(!skies)return picked;
        if(skies.beyond!=null&&at>=skies.beyond)throw new Error('beyond');
        return lists?lists.get(skyAt(at))||lists.get(skies.usual):picked;
      };
      const close=used=>{for(const {room,bits} of lent)if(bits.filter(bit=>bit&used).length>=room)for(const bit of bits)used|=bit;return used;};
      const {explored,trimmed,states}=await searchMineSchedules({...input,options:picked,optionsAt,close},{stop:false},how);
      return {explored,trimmed,states:states.map(({sent,at,actions,rewards,power,coverage,finish,firstSend,lastSend,risk,lent,deep,waste,hours})=>({waste,sent,at,actions,rewards,power,coverage,finish,firstSend,lastSend,risk,lent,deep,hours}))};
    };`;
  function ugCutOptions(options,{plain,toll,rich}){
    const drop=o=>plain&&o.extra||(rich?o.waste:o.more);
    if(!toll&&![...options.values()].some(byTheme=>[...byTheme.values()].some(list=>list.some(drop))))return options;
    const pay=o=>toll?{...o,result:{...o.result,rewards:[o.result.rewards[0]-toll*o.result.duration/36e5,...o.result.rewards.slice(1)]}}:o;
    return new Map([...options].map(([runN,byTheme])=>[runN,new Map([...byTheme].map(([th,list])=>[th,list.filter(o=>!drop(o)).map(pay)]))]));
  }
  async function ugRunSearch(input,job,how){
    const found=await ugFindRoutes(input,job,how);
    // 扣掉的加回来，各种搜法的结果才能放在一起比
    if(how.toll)for(const state of found.states)state.rewards=[Math.round(state.rewards[0]+how.toll*state.hours),...state.rewards.slice(1)];
    return found;
  }
  async function ugFindRoutes(input,job,how){
    const order=job.order||={n:0,of:0};
    order.of++;
    const at=Date.now();
    try{return await ugFindRoutesIn(input,job,how);}finally{order.n++;ugMark(job,'排先后',()=>({how,elapsed:Date.now()-at,n:order.n,of:order.of}));}
  }
  async function ugFindRoutesIn(input,job,how){
    // 单条路线异常才回退，已经完成的路线保留。
    if(input.remote&&job.useSandbox&&job.workers>=1){
      const res=await ugSbCall('spz-ch:p',{kit:ugSearchKit(),input:input.remote,how},600000);
      if(job.stop)throw new Error('stopped');
      if(!res?.ok&&/\bbeyond\b/.test(res?.error||''))throw input.beyond;
      if(res?.ok&&Array.isArray(res.states))return res;
    }
    const {plain,toll,...rest}=how;
    return searchMineSchedules(plain||toll?input.cut({plain,toll}):input,job,rest);
  }
  // away 是昨天派出、还没领取的精灵，按栏位分开：领取那一栏后才能派
  async function searchMineSchedules({steps,bays,themes,options,optionsAt=()=>options,now,deadline,close=used=>used,closed=[],avoid=[],turns=[],away:waiting=[]},job,{sureFirst,eager,firstNow=false,mu=0,limit=Infinity}){
    const branchLimit=96, laneLimit=32;
    const maskOf=list=>list.reduce((bits,item)=>bits|item.mask,0n);
    const ends=bays.map(b=>b.end??now).sort((a,b)=>a-b);
    const baseRoute=ugBaseRoute(steps,options,close,steps.map((_,i)=>maskOf(waiting.filter(item=>item.end>ends[i]))));
    const compare=ugRouteOrder(deadline,mu);
    // 「这支队伍有没有人已经派过」要问几百万次，大整数太慢：每支队伍记下三只各自的编号，路线用一串 32 位整数记谁派过
    const flat=[...options.values()].flatMap(byTheme=>[...byTheme.values()].flat());
    const bits=[flat,waiting].reduce((n,list)=>list.reduce((m,item)=>Math.max(m,item.mask.toString(2).length),n),1), size=bits+31>>5;
    const wordsOf=mask=>Int32Array.from({length:size},(_,i)=>Number(BigInt.asIntN(32,mask>>BigInt(i*32))));
    const spots=new Map();
    const spotOf=mask=>{
      let list=spots.get(mask);
      if(!list){list=[];for(let i=0,rest=mask;rest;i++,rest>>=1n)if(rest&1n)list.push(i);spots.set(mask,list);}
      return list;
    };
    const meets=(list,words)=>{for(let i=0;i<list.length;i++)if(words[list[i]>>5]>>>(list[i]&31)&1)return true;return false;};
    const mark=(words,list)=>{for(const i of list)words[i>>5]|=1<<(i&31);};
    const initial={sent:0,at:now,bays:redrawThemes(themes,bays.map(b=>({...b,seen:true,freeAt:now})),now),actions:[],rewards:new Array(flat[0]?.result.rewards.length||10).fill(0),used:0n,words:new Int32Array(size),away:maskOf(waiting),returned:[],hours:0,finish:now,power:0,coverage:0,risk:0,lent:0,deep:0,base:true,lastSend:now,firstSend:0};
    const upper=new Map(steps.map(step=>{
      const entries=[...(options.get(step.runN)?.values()||[])].flat();
      const teams=new Map();
      for(const result of entries){
        const best=teams.get(result.mask);
        const legend=Math.max(best?.legend??-Infinity,result.result.rewards[1]-mu*result.result.duration/36e5);
        if(!best||result.result.rewards[0]>best.supreme)teams.set(result.mask,{spot:spotOf(result.mask),supreme:result.result.rewards[0],legend});
        else best.legend=legend;
      }
      const list=[...teams.values()];
      return [step.runN,{rich:list.filter(x=>x.supreme).sort((a,b)=>b.supreme-a.supreme),byLegend:list.sort((a,b)=>b.legend-a.legend)}];
    }));
    // 剩下的趟次最多还能拿几个至尊：每只精灵只能派一次，各趟的队伍不能重复用人
    const supremeLeft=lists=>{
      const trips=lists.filter(list=>list.length)
        .sort((a,b)=>b[0].supreme-a[0].supreme||a.length-b.length);
      const rest=trips.map((_,i)=>trips.slice(i).reduce((n,list)=>n+list[0].supreme,0)), taken=new Int32Array(size);
      let best=0, visits=0;
      const walk=(index,total)=>{
        if(total>best)best=total;
        if(index===trips.length||total+rest[index]<=best||visits++>300)return;
        for(const team of trips[index])if(!meets(team.spot,taken)){
          mark(taken,team.spot);
          walk(index+1,total+team.supreme);
          for(const i of team.spot)taken[i>>5]&=~(1<<(i&31));
        }
        walk(index+1,total);
      };
      walk(0,0);
      return best;
    };
    // 估值只看已派趟数和用掉的精灵。used 当钥匙，words 是同一批精灵的整数写法
    let bounds=steps.map(()=>new Map());
    const remaining=(sent,used,words)=>{
      const known=bounds[sent]?.get(used);
      if(known)return known;
      let count=sent,legend=0,supreme=0;
      const lists=[];
      for(let i=sent;i<steps.length;i++){
        const entries=upper.get(steps[i].runN);
        let top=-Infinity;
        for(const team of entries.byLegend)if(!meets(team.spot,words)){top=team.legend;break;}
        if(top===-Infinity)break;
        const rich=[];
        for(const team of entries.rich)if(!meets(team.spot,words))rich.push(team);
        const most=Math.max(0,rich[0]?.supreme||0);
        count++;
        lists.push(rich);
        legend+=top;supreme+=most;
      }
      const bound={count,legend,supreme,apart:supreme?supremeLeft(lists):0};
      if(bounds[sent]?.size>=32000)bounds[sent].clear();
      bounds[sent]?.set(used,bound);
      return bound;
    };
    // supreme 选用哪种至尊估算：'supreme' 每趟各算各的，'apart' 不许重复用人。两种各会漏掉一些好路线，所以都用
    // hopeful 为真时，把后面几趟还能拿到的传说也估算进来
    const prioritize=(supreme,hopeful)=>(a,b)=>{
      const x=a.bound,y=b.bound;
      return (avoid.length?y.count-x.count||a.deep-b.deep:0)||
        (b.rewards[0]+y[supreme])-(a.rewards[0]+x[supreme])||
        (hopeful?b.rewards[1]-mu*b.hours+y.legend-a.rewards[1]+mu*a.hours-x.legend:0)||compare(a,b);
    };
    // 只要排在最前的几十条，用不着把几千条全排好：先按主要的几项分堆，再从最好的一堆起逐堆排序
    const bestFirst=function*(list,supreme,hopeful){
      const piles=new Map(), order=prioritize(supreme,hopeful);
      for(const state of list){
        const worth=(avoid.length?(state.bound.count*64-state.deep)*1e9:0)+state.rewards[0]+state.bound[supreme];
        if(!piles.has(worth))piles.set(worth,[]);
        piles.get(worth).push(state);
      }
      for(const worth of [...piles.keys()].sort((a,b)=>b-a)){
        const pile=piles.get(worth);
        // 收益带小数时，同一条和自己比也可能差最后一位，次序会跟着变。这时拆开来排，才和一条条全写出来时选中的一样
        if(hopeful&&pile.some(state=>state.guesses&&order(state,state)!==0)){
          const split=pile.flatMap(state=>state.guesses?state.guesses.map((_,nth)=>({state,nth})):[{state,nth:-1}]);
          yield* split.sort((a,b)=>order(a.state,b.state));
        }else yield* pile.sort(order);
      }
    };
    const firstOf=(list,count,order)=>{
      const top=[];
      for(const state of list){
        if(top.length===count&&order(state,top[count-1])>=0)continue;
        let i=top.length<count?top.length:count-1;
        while(i&&order(state,top[i-1])<0){top[i]=top[i-1];i--;}
        top[i]=state;
      }
      return top;
    };
    // 派同一批精灵、只是假设的后续主题不同的路线，最多留几条，名额让给不同的方案
    // 把「下一个洞窟还没定」的一条拆成几条，第一条就是它自己
    const splitUp=state=>{
      if(!state.guesses)return [state];
      return state.kin||=state.guesses.map((draw,i)=>i?{...state,guesses:null,kin:null,mixed:false,open:state.open-(closed.includes(state.send.draw)?0:1)+(closed.includes(draw)?0:1),send:{...state.send,draw}}:state);
    };
    // 合着的一条分成「接着能派」「接着派不了」两项，次序照拆开后先出现的
    const byDoor=state=>{
      const shut=closed.includes(state.guesses[0]), {sent,busy,open}=state;
      return [{whole:state,sent,busy,open},{whole:state,sent,busy,open:open+(shut?1:-1)}];
    };
    const pickRoutes=(list,sameTeamsLimit)=>{
      const seen=new Map(), picked=[];
      for(const item of list){
        const state=item.state||item;
        let count=seen.get(state.used)||0;
        if(count>=sameTeamsLimit)continue;
        const kin=splitUp(state);
        for(const one of item.nth>=0?[kin[item.nth]]:kin){
          if(count>=sameTeamsLimit||picked.length>=branchLimit)break;
          count++;
          picked.push(one);
        }
        seen.set(state.used,count);
        if(picked.length>=branchLimit)break;
      }
      return picked;
    };
    // 队伍都回来还要多久、还有几个栏位能继续派：用来保留不拖时间的路线
    const busyFor=(list,at)=>list.reduce((n,b)=>n+Math.max(0,(b.end||0)-at),0);
    const openBays=list=>list.reduce((n,b)=>n+(closed.includes(b.next)?0:1),0);
    const measure=state=>Object.assign(state,{open:openBays(state.bays),busy:state.at-now+busyFor(state.bays,state.at)});
    // 派一趟会分出上千条路线，绝大多数马上被淘汰。栏位和动作留到确定要这条路线时才写出来
    const settle=state=>{
      const {from,send}=state;
      if(!from)return state;
      state.guesses=state.kin=null;state.mixed=false;   // 定下来了，后面从它接着走的不再拆
      const {current,option,bay,th,sure,unsure,draws,draw,end}=send, {mask,teamKey,result}=option, doubt=draws.length===1?unsure:null;
      state.words=option.lent?wordsOf(state.used):from.words.slice();
      if(!option.lent)mark(state.words,spotOf(mask));
      state.bays=from.bays.map(b=>b===bay?{...b,next:draw,pool:null,maybe:unsure.length?null:draws,seen:doubt?.length===0,doubt,theme:th,end,tripNum:current.tripNum,team:null}:themeProven(b,bay.bay));
      state.actions=[...from.actions,{kind:'send',bay:bay.bay,tripNum:current.tripNum,runN:current.runN,th,teamKey,
        at:state.at,end,result,draws,next:send.split?draw:null,...sure?{}:{guess:true},...option.sky?{sky:option.sky}:{}}];
      state.from=state.send=null;
      return state;
    };
    const scratch=new Int32Array(size);
    initial.bound=remaining(0,0n,initial.words);
    let paths=[initial], explored=0, trimmed=false;
    const finished=new Map();
    for(let turn=0;paths.length&&turn<steps.length*2+bays.length+turns.length+1;turn++){
      if(job.stop)throw new Error('stopped');
      const next=[];
      let wide=0;   // 合着的路线拆开后还会多出几条
      for(const state of paths){
        if(ugPerfNow()-ugSliceAt>=UG_SLICE_MS)await ugBreathe();   // 每十几毫秒让一让，别卡住正在进行的战斗
        const {sent,at,bays,actions,rewards,used,words,away,returned,hours,finish,power,coverage,risk}=state;
        const current=steps[sent];
        const busy=bays.filter(bay=>bay.end!=null);
        // firstNow：只找马上就出发的路线，派出第一队之前不等领取，也不等昼夜切换
        const hold=firstNow&&!sent;
        const nextEnd=busy.length&&!hold?Math.max(at,Math.min(...busy.map(bay=>bay.end))):null;
        if(nextEnd!=null){
          for(const bay of busy.filter(b=>b.end<=nextEnd)){
            const back=away?away&maskOf(waiting.filter(item=>item.bay===bay.bay)):0n;
            next.push(measure({...state,at:nextEnd,...back?{away:away^back,returned:[...returned,{mask:back,at:nextEnd}]}:{},bays:redrawThemes(themes,bays.map(b=>b===bay?{...b,end:null,theme:null,tripNum:null,team:null,freeAt:nextEnd}:b),nextEnd),
              actions:[...actions,{kind:'collect',bay:bay.bay,tripNum:bay.tripNum,th:bay.theme,team:bay.team,at:nextEnd}]}));
          }
        }
        // 昼夜切换后收益会变：没有队伍要领取时，也可以等到切换后再派
        const dusk=eager&&current&&!hold?turns.find(time=>time>at&&time<deadline):null;
        if(dusk&&(nextEnd==null||dusk<nextEnd))next.push(measure({...state,at:dusk}));
        let dispatched=false;
        if(current&&at<deadline){
          const ready=optionsAt(at).get(current.runN), gone=away?wordsOf(away):null;
          for(const bay of bays.filter(b=>b.end==null)){
            const siblings=bays.filter(b=>b!==bay);
            const shown=siblings.map(b=>b.theme||b.next).filter(Boolean);
            const upcoming=siblings.map(b=>b.next).filter(Boolean);
            // 栏位号更小的空栏位，主题若还是猜的，又可能和这一栏相同，这一栏就会被换掉
            const sure=!!bay.next&&bay.seen&&!siblings.some(b=>b.end==null&&b.bay<bay.bay&&!b.seen&&!(b.maybe&&!b.maybe.includes(bay.next)));
            const unsure=themesUnsure(siblings);
            if(sureFirst&&!sent&&!sure)continue;
            // 同一栏位、同一主题早就能派时，不必等别的栏位领取后再派；昼夜不同时收益会变，才保留晚派的走法
            const earliest=Math.max(bay.freeAt,state.lastSend,...turns.filter(time=>time<=at));
            const late=eager&&earliest<at&&optionsAt(earliest)===optionsAt(at);
            // 刚领回来的精灵之前派不了，用到它们的队伍不算晚派
            const fresh=late?maskOf(returned.filter(item=>item.at===at)):0n;
            if(late&&!fresh)continue;
            const freshWords=late?wordsOf(fresh):null, open=openBays(siblings), busy=at-now+busyFor(siblings,at);
            // 当时可能换出的主题，现在若都摆在别的栏位上，游戏会再换一次，只能按眼前的情况重新估
            const pool=scheduleThemePool(themes,[shown,upcoming]), apart=(bay.pool||pool).filter(th=>!shown.includes(th));
            const choices=bay.next?[bay.next]:apart.length?apart:pool;
            for(const th of choices){
              const draws=scheduleThemePool(themes,[[th],shown,upcoming]), split=sent+1<steps.length;
              // 下一个洞窟抽到哪种还不知道，每种各是一条路线。它们比起来完全一样（只有「能不能接着派」分两类），
              // 先合成一条来比，挑中了再按原来的次序拆开：结果和一条条全写出来相同，少写几倍
              const guesses=split?draws:[draws[0]], shut=split&&closed.length?draws.filter(draw=>closed.includes(draw)).length:0;
              for(const option of ready?.get(th)||[]){
                const {mask,teamKey,coverage:teamCoverage,power:teamPower,result}=option, spot=option.spot||=spotOf(mask);
                if(meets(spot,words)||gone&&meets(spot,gone)||late&&!meets(spot,freshWords))continue;
                if(at+result.duration>limit)continue;
                dispatched=true;
                const end=at+result.duration, taken=option.lent?close(used|mask):used|mask;
                let bound=bounds[sent+1]?.get(taken);
                if(!bound){
                  if(option.lent)scratch.set(wordsOf(taken));
                  else{scratch.set(words);mark(scratch,spot);}
                  bound=remaining(sent+1,taken,scratch);
                }
                const value=sure?result.rewards[0]:teamCoverage, total=rewards.map((v,i)=>v+(result.rewards[i]||0));
                {
                  const [draw]=guesses;
                  wide+=guesses.length-1;
                  next.push({guesses:guesses.length>1?guesses:null,mixed:shut>0&&shut<guesses.length,sent:sent+1,bound,at,lastSend:at,firstSend:sent?state.firstSend:at,used:taken,words:null,away,returned,hours:hours+result.duration/36e5,finish:Math.max(finish,end),power:power+teamPower,coverage:coverage+value,
                    risk:risk+(option.lent?sent+1:0),lent:(state.lent||0)+(option.lent?1:0),deep:state.deep+(avoid.includes(th)?1:0),waste:(state.waste||0)+(option.waste||0),base:state.base&&baseRoute.get(current.runN)===teamKey,
                    bays:null,actions:null,rewards:total,open:open+(closed.includes(draw)?0:1),busy:busy+result.duration,
                    from:state,send:{current,option,bay,th,sure,unsure,draws,draw,end,split:split&&draws.length>1}});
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
      explored+=next.length+wide;
      // 按已派趟数分开比较：还没派的路线估算总是偏乐观，混在一起会把马上就派的路线挤掉
      const groups=new Map();
      for(const state of next){
        const group=eager?state.sent:0;
        if(!groups.has(group))groups.set(group,[]);
        groups.get(group).push(state);
      }
      paths=[];
      for(const next of groups.values()){
        if(next.length<=branchLimit&&next.reduce((n,state)=>n+(state.guesses?.length||1),0)<=branchLimit){paths.push(...next.flatMap(splitUp).sort(prioritize('supreme',false)).map(settle));continue;}
        trimmed=true;
        const kept=new Set([...pickRoutes(bestFirst(next,'supreme',false),4),...pickRoutes(bestFirst(next,'supreme',true),4),
          ...pickRoutes(bestFirst(next,'apart',true),1)]);
        // 只按收益留会挤掉能排满的路线：另外固定保留互不抢人的保底路线和最不拖时间的路线
        const keep=(list,order,byOpen=false)=>{
          for(const lane of avoid.length?[list.filter(state=>!state.deep),list]:[list]){
            let room=laneLimit;
            // 按「能不能接着派」比时，两类要分开排
            const entries=byOpen&&lane.some(state=>state.mixed)?lane.flatMap(state=>state.mixed?byDoor(state):state):lane;
            for(const entry of firstOf(entries,laneLimit,order)){
              const list=splitUp(entry.whole||entry);
              for(const one of entry.whole?list.filter(one=>one.open===entry.open):list)if(room-->0)kept.add(one);
            }
          }
        };
        const quick=(a,b)=>b.sent-a.sent||b.open-a.open||a.busy-b.busy, base=next.filter(state=>state.base);
        keep(base,prioritize('supreme',false));
        keep(base,quick,true);
        keep(next,quick,true);
        for(const state of kept)paths.push(settle(state));
      }
      bounds=steps.map(()=>new Map());
      await ugBreathe();
    }
    // 「排不满时才派」只准用远古、幽暗补足趟数：趟数没有更多、却多派了的方案不列出
    return {explored,trimmed,states:[...finished.values()]};
  }

  // 把一个时段的模拟结果整理成每趟、每个主题可派的队伍。other 是另一时段的结果，没算过或两边不同时记下时段，界面据此提醒
  function ugTripOptions(steps,tasks,outcomes,common,other,sky){
    const options=new Map(steps.map(step=>[step.runN,new Map()]));
    const coverageByTrip=new Map();
    for(const [i,{step,th,team,mask}] of tasks.entries()){
      const outcome=outcomes[i], byTheme=options.get(step.runN), twin=other?.[1][i];
      const varies=!other||(!twin||twin.depth!==outcome?.depth||twin.duration!==outcome.duration||String(twin.rewards)!==String(outcome.rewards));
      if(!outcome?.passed||!(outcome.duration>0)||!Array.isArray(outcome.rewards)||team.extra&&team.starts&&!outcome.supreme)continue;
      if(!byTheme.has(th))byTheme.set(th,[]);
      byTheme.get(th).push({mask,teamKey:team.key,power:team.power,result:ugTripDetail(outcome),lent:!!ugLentIn(team.mons),base:!!team.base,extra:!!team.extra,sky:varies?sky:null});
      if(!coverageByTrip.has(step.runN))coverageByTrip.set(step.runN,new Map());
      const byTeam=coverageByTrip.get(step.runN);
      if(!byTeam.has(team.key))byTeam.set(team.key,new Map());
      const byTeamTheme=byTeam.get(team.key);
      byTeamTheme.set(th,Math.max(byTeamTheme.get(th)||0,outcome.supreme));
    }
    for(const [runN,byTheme] of options)for(const [th,list] of byTheme){
      const bestByTeam=new Map(), hauls=new Map();
      list.sort((a,b)=>a.result.duration-b.result.duration||compareScheduleLoot(a.result.rewards,b.result.rewards));
      byTheme.set(th,list.filter(option=>{
        const best=bestByTeam.get(option.teamKey);
        if(best&&compareScheduleLoot(best,option.result.rewards)<=0){
          // 走不到传说的：多走一阵总收获多一成以上的也留着，只给「换拿得多的起始层」那一遍用
          if(option.result.supreme||option.result.legend||ugHaul(option.result)<=(hauls.get(option.teamKey)||0)*1.1)return false;
          option.more=true;
        }else bestByTeam.set(option.teamKey,option.result.rewards);
        hauls.set(option.teamKey,Math.max(hauls.get(option.teamKey)||0,ugHaul(option.result)));
        const byTeamTheme=coverageByTrip.get(runN).get(option.teamKey);
        option.coverage=Math.min(...common.map(theme=>byTeamTheme.get(theme)||0));
        return true;
      }));
    }
    return options;
  }

  // ---- 分人手：逐趟找队时强的几只常挤在一起，没有至尊的几趟只剩弱队 ----
  // 用已经推演过的场次学出「克制、战力 → 能走多深」，给最强几十只的所有三人队估层数，对照每趟的掉落表换成收获；
  // 再求「每只只能派一次」时各只值多少（价），按收获减去用人的价挑出各趟最划算的队，只对它们做真推演
  // pool 最强几只，near 每趟每个摆着的洞窟推演几支，sets 准备几套互不抢人的分法，keep 每趟每个洞窟最后留几支给排班
  const UG_PRICE = { pool: 32, near: 26, sets: 10, keep: 7, deep: 450 };
  function ugLeastSquares(rows, ys) {
    const n = rows[0].length, m = Array.from({ length: n }, (_, i) => { const line = new Float64Array(n + 1); line[i] = .5; return line; });
    for (const [at, row] of rows.entries()) for (let i = 0; i < n; i++) if (row[i]) { for (let j = 0; j < n; j++) m[i][j] += row[i] * row[j]; m[i][n] += row[i] * ys[at]; }
    for (let i = 0; i < n; i++) {
      let top = i;
      for (let k = i + 1; k < n; k++) if (Math.abs(m[k][i]) > Math.abs(m[top][i])) top = k;
      [m[i], m[top]] = [m[top], m[i]];
      for (let k = 0; k < n; k++) if (k !== i && m[k][i]) { const f = m[k][i] / m[i][i]; for (let c = i; c <= n; c++) m[k][c] -= f * m[i][c]; }
    }
    return m.map((line, i) => line[n] / line[i]);
  }
  // 每只值多少：价高到没有两趟抢同一只为止（次梯度法）。values[i][k] 是第 i 趟用第 k 支队的收获
  async function ugPrices(teams, values, size) {
    const price = new Float64Array(size), count = new Int32Array(size);
    let best = Infinity, step = 1;
    for (let round = 0; round < 220; round++) {
      count.fill(0);
      let total = price.reduce((n, v) => n + v, 0);
      for (const row of values) {
        let high = 0, hit = -1;
        for (let k = 0; k < teams.length; k++) { const [a, b, c] = teams[k], v = row[k] - price[a] - price[b] - price[c]; if (v > high) { high = v; hit = k; } }
        total += high;
        if (hit >= 0) for (const u of teams[hit]) count[u]++;
      }
      if (total < best - 1e-6) best = total; else step *= .97;
      let norm = 0;
      for (let u = 0; u < size; u++) if (count[u] > 1 || price[u] > 0) norm += (count[u] - 1) ** 2;
      if (!norm) break;
      for (let u = 0; u < size; u++) price[u] = Math.max(0, price[u] + step * Math.max(1, best * .02) / norm * 3 * (count[u] - 1));
      if (round % 4 === 3) await ugBreathe();
    }
    return price;
  }
  async function ugPricedTasks(st, job, { steps, tasks, outcomes, xray, starts, common, shown }) {
    const barred = ugBarred(job.scope), out = new Set((job.away || []).map((p) => p.mon.uid));
    const pool = ugPool(st).filter((p) => !barred.has(String(p.mon.uid)) && !out.has(p.mon.uid)).sort((a, b) => b.power - a.power).slice(0, UG_PRICE.pool);
    if (pool.length < 9) return [];
    const at = new Map(pool.map((p, i) => [p.mon.uid, i])), power = pool.map((p) => p.power / 1000), teams = [], indexOf = new Map();
    for (let a = 0; a < pool.length; a++) for (let b = a + 1; b < pool.length; b++) {
      if (!ugCanGo([pool[a], pool[b]])) continue;
      for (let c = b + 1; c < pool.length; c++) if (ugCanGo([pool[a], pool[b], pool[c]])) { indexOf.set((a * 64 + b) * 64 + c, teams.length); teams.push([a, b, c]); }
    }
    const count = teams.length, places = [...common, ''], S = starts.length, N = 8 + S;
    if (!count) return [];
    await ugBreathe();
    // 每支队在每个洞窟的特征：本洞克制的平均和最高、各洞平均的同样两项、三只的战力。最后一格 '' 是还没抽到洞窟时用的平均水平
    const mean = new Float64Array(count * places.length), high = new Float64Array(count * places.length);
    for (const [p, th] of common.entries()) {
      const of = ugEdges(st, NS.Underground.guardsOf(th)), rows = pool.map((q) => of(q.mon)), size = rows[0].length;
      for (let k = 0; k < count; k++) {
        const [a, b, c] = teams[k], x = rows[a], y = rows[b], z = rows[c];
        let m = 0, h = 0;
        for (let g = 0; g < size; g++) { m += x[g] + y[g] + z[g]; h += Math.max(x[g], y[g], z[g]); }
        mean[p * count + k] = m / 3 / size; high[p * count + k] = h / size;
        mean[common.length * count + k] += m / 3 / size / common.length; high[common.length * count + k] += h / size / common.length;
      }
    }
    await ugBreathe();
    const placeOf = new Map(places.map((th, p) => [th, p])), ALL = common.length * count;
    const traits = (k, p, row) => {
      const [a, b, c] = teams[k];
      row[0] = 1; row[1] = mean[p * count + k]; row[2] = high[p * count + k]; row[3] = mean[ALL + k]; row[4] = high[ALL + k];
      row[5] = Math.max(power[a], power[b], power[c]); row[7] = Math.min(power[a], power[b], power[c]); row[6] = power[a] + power[b] + power[c] - row[5] - row[7];
      return row;
    };
    const rows = [], depths = [], learn = (k, th, start, got) => {
      if (!got) return;
      const row = traits(k, placeOf.get(th), new Float64Array(N));
      row[8 + starts.indexOf(start)] = 1;
      rows.push(row); depths.push(got.passed ? got.depth : start - 15);
    };
    for (const [i, { team, th, start, idle }] of tasks.entries()) {
      if (idle || !placeOf.has(th) || i % Math.ceil(tasks.length / 3000)) continue;
      const seats = team.mons.map((m) => at.get(m.uid)).sort((a, b) => a - b), k = seats.includes(undefined) ? undefined : indexOf.get((seats[0] * 64 + seats[1]) * 64 + seats[2]);
      if (k !== undefined) learn(k, th, start, outcomes[i]);
    }
    if (rows.length < 60) return [];
    // 每趟从每个出发层走到第几层一共拿到多少，先列成表。至尊远重于传说；层数只用来分先后
    const LOOT = steps.map((_, index) => starts.map((start) => {
      const table = new Float64Array(UG_PRICE.deep + 1).fill(-20), trip = xray.trips[index]?.byStart.find((o) => o.start === start);
      if (job.blind) { const { tiers } = ugExpect(start); for (let d = start; d <= UG_PRICE.deep; d++) table[d] = 30 * tiers[d - 1][4] + tiers[d - 1][3] + d / 2000; }
      else if (trip) for (let d = start, v = 0; d <= UG_PRICE.deep; d++) {
        if (d === start) v = trip.legendFloors.filter((f) => f < start).length + 30 * trip.supremeFloors.filter((f) => f < start).length;
        v += trip.legendFloors.filter((f) => f === d).length + 30 * trip.supremeFloors.filter((f) => f === d).length;
        table[d] = v + d / 2000;
      }
      return table;
    }));
    let weights = null, miss = 0;
    const fit = () => { weights = ugLeastSquares(rows, depths); miss = Math.sqrt(rows.reduce((n, row, i) => n + (row.reduce((s, v, j) => s + v * weights[j], 0) - depths[i]) ** 2, 0) / rows.length); };
    const row = new Float64Array(N), reach = (k, p) => { traits(k, p, row); let n = 0; for (let j = 0; j < 8; j++) n += row[j] * weights[j]; return n; };
    const cell = (table, d) => table[d < 0 ? 0 : d > UG_PRICE.deep ? UG_PRICE.deep : d | 0];
    // 估的层数有误差：往上往下各看一眼取平均。best 记最好的两个出发层
    const best = [0, 0];
    const hope = (index, depth, spread) => {
      let first = -1e9, second = -1e9;
      for (let s = 0; s < S; s++) {
        const table = LOOT[index][s], d = depth + weights[8 + s], v = (cell(table, d - spread) + 2 * cell(table, d) + cell(table, d + spread)) / 4;
        if (v > first) { second = first; best[1] = best[0]; first = v; best[0] = s; } else if (v > second) { second = v; best[1] = s; }
      }
      return first;
    };
    const monsOf = (k) => teams[k].map((i) => pool[i]).sort((a, b) => b.power - a.power).map((p) => p.mon);
    const entries = new Map(), entry = (k) => { if (!entries.has(k)) { const mons = monsOf(k); entries.set(k, { key: mons.map((m) => m.uid).sort().join('|'), mons, power: teams[k].reduce((n, i) => n + pool[i].power, 0) }); } return entries.get(k); };
    const exact = new Map(), run = async (wanted) => {
      job.total = Math.max(job.total, job.done + wanted.length);
      const found = await ugRunPool(wanted, ({ index, th, k, start }) => ugSimExact(entry(k).mons, th, start, steps[index].runN, job, job.sky), job);
      for (const [i, { index, th, k, start }] of wanted.entries()) {
        const got = found[i], key = index + '|' + th, v = got?.passed && got.duration > 0 ? 30 * got.supreme + got.legend + got.depth / 2000 : -20;
        learn(k, th, start, got);
        if (!exact.has(key)) exact.set(key, new Map());
        const old = exact.get(key).get(k) || { v: -20, runs: [] };
        exact.get(key).set(k, { v: Math.max(old.v, v), runs: [...old.runs, { start, got }] });
      }
    };
    const near = Math.min(steps.length, Math.max(1, shown.length)), cost = new Float64Array(count), values = steps.map(() => new Float64Array(count));
    const top = (list, score, n) => list.map((k) => [score(k), k]).sort((a, b) => b[0] - a[0]).slice(0, n).map(([, k]) => k), every = [...teams.keys()];
    // 第一轮只用原来的场次估，第二轮连新推演的一起学
    for (let round = 0; round < 2; round++) {
      fit();
      for (let index = 0; index < steps.length; index++) for (let k = 0; k < count; k++) values[index][k] = hope(index, reach(k, common.length), miss * 1.2);
      await ugBreathe();
      const price = await ugPrices(teams, values, pool.length);
      for (let k = 0; k < count; k++) cost[k] = price[teams[k][0]] + price[teams[k][1]] + price[teams[k][2]];
      const wanted = [];
      for (let index = 0; index < near; index++) for (const th of shown) {
        const known = exact.get(index + '|' + th), p = placeOf.get(th);
        for (const k of top(every.filter((k) => !known?.has(k)), (k) => hope(index, reach(k, p), miss) - cost[k], UG_PRICE.near >> 1)) {
          hope(index, reach(k, p), miss);
          for (const s of best) wanted.push({ index, th, k, start: starts[s] });
        }
        await ugBreathe();
      }
      await run(wanted);
    }
    // 随机换先后、加一点抖动，凑出十来套完整的分法：每套里各趟的队互不抢人，排班时总有能配齐的
    let seed = 7;
    const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, wanted = [];
    for (let set = 0; set < UG_PRICE.sets; set++) {
      const used = new Set(), order = steps.map((_, index) => [random(), index]).sort((a, b) => a[0] - b[0]);
      for (const [, index] of order) {
        let most = -Infinity, hit = -1;
        for (let k = 0; k < count; k++) {
          const v = values[index][k] - cost[k] + (set ? random() * 1.2 : 0);
          if (v > most && !used.has(teams[k][0]) && !used.has(teams[k][1]) && !used.has(teams[k][2])) { most = v; hit = k; }
        }
        if (hit < 0) continue;
        for (const u of teams[hit]) used.add(u);
        for (const th of common) {
          if (exact.get(index + '|' + th)?.has(hit) || wanted.some((w) => w.index === index && w.k === hit && w.th === th)) continue;
          hope(index, reach(hit, placeOf.get(th)), miss);
          wanted.push({ index, th, k: hit, start: starts[best[0]] });
        }
      }
      await ugBreathe();
    }
    await run(wanted);
    // 每趟每个洞窟留下最划算的几支，其余不交给排班，免得它要翻的组合太多
    const result = [];
    for (const [key, known] of exact) {
      const [index, th] = key.split('|');
      for (const k of top([...known.keys()].filter((k) => known.get(k).v > 0), (k) => known.get(k).v - cost[k], UG_PRICE.keep)) for (const { start, got } of known.get(k).runs) result.push({ index: +index, th, start, got, team: entry(k) });
    }
    ugMark(job, '分人手', () => ({ teams: count, samples: rows.length, miss: Math.round(miss), added: result.length }));
    return result;
  }

  async function ugSchedulePlan(st,result,job){
    const {steps}=result.plan;
    const scanDepth=ugScanDepthOf(job.scope.scanDepth);
    const starts=ugStarts(st).filter(s=>s<=scanDepth);
    const fixed=starts.includes(job.scope.from)?starts.filter(s=>s<=job.scope.from):null;
    const themes=st.C.THEMES.map(t=>t.key);
    const allowed=themes.filter(th=>ugAllowedTheme(th,job.scope.excludeDeep));
    const fill=job.scope.deepMode==='fill', deepThemes=themes.filter(th=>!ugAllowedTheme(th,true));
    const common=fill?themes.filter(th=>ugAllowedTheme(th,true)):allowed;
    const xray=ugXrayOf(st,scanDepth,job);
    const candidateTeams=new Map();
    const uidBits=new Map(), teamMasks=new Map(), lentBits=new Map();
    const enroll=team=>{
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
      return mask;
    };
    const tasks=steps.flatMap((step,index)=>{
      const preferred=[...(xray.trips[index]?.byStart||[])].sort((a,b)=>b.supreme-a.supreme||b.legend-a.legend||b.start-a.start);
      const shortlist=[...new Set([step.start,preferred[0]?.start,preferred[1]?.start,job.goal&&preferred[2]?.start,starts.at(-1)].filter(start=>starts.includes(start)))];
      return (result.candidates?.get(step.runN)||[]).flatMap(team=>{
        const mask=enroll(team);
        // 按主题找来的队伍只为至尊而来，普通主题、有至尊的起步层就够了
        // 保底队伍多带第一层，免得换了主题就打不过起步层
        return (team.starts?common:allowed).flatMap(th=>{
          const floors=fixed?[job.scope.from]:team.starts||(common.includes(th)?team.base?[...shortlist,starts[0]]:shortlist:[starts[0],step.start,preferred[0]?.start]);
          return [...new Set(floors)].filter(start=>starts.includes(start)).map(start=>({step,th,start,team,mask}));
        });
      });
    });
    const now=st.at??ugNow(), deadline=NS.Underground.dayEnds?.(now)||Infinity;
    // 昼夜两种都要算、禁招再算一遍，都先估进总数
    const twice=ugSkyTurn(now,deadline)<deadline-2*36e5;
    job.leg=[.35,.5,job.done];
    job.total=job.done+Math.ceil(tasks.length*(1.25+(job.scope.bans?.3:0))*(twice?1.9:1));
    const bays=ugBays(st).map(b=>({bay:b.bay,next:st.U.next?.[b.bay]||b.next,
      theme:b.slot?.theme||null,end:b.slot?(b.prog?.done?now:Math.max(now,b.slot.end||now)):null,
      tripNum:null,team:b.slot?safeTeam(b.slot.mons):null}));
    const away=bays.map(({bay,end})=>({bay,end,mask:(job.away||[]).reduce((bits,p)=>p.bay===bay?bits|(uidBits.get(p.mon.uid)||0n):bits,0n)})).filter(item=>item.mask);
    // 同一趟、同一主题、同一起步层的排在一起算，沙盒能省去重复计算；结果仍按原顺序放回
    const grouped=tasks.map((task,index)=>({task,index,scene:[task.step.runN,task.th,task.start].join('|')})).sort((a,b)=>a.scene<b.scene?-1:a.scene>b.scene?1:a.index-b.index);
    const measure=async sky=>{
      const outcomes=new Array(tasks.length);
      await ugRunPool(grouped,async({task:{step,th,start,team,idle},index})=>{outcomes[index]=await ugSimExact(team.mons,th,start,step.runN,job,sky,idle);},job);
      return outcomes;
    };
    // 用游戏原本的算法时，计算线程刚启动那几十场偶尔会算偏几层，不直接沿用，定稿前重算。直接推演没有这个问题
    if(job.level!==2)for(const key of job.fresh)job.exactMemo.delete(key);
    job.fresh=null;
    const measured=new Map([[job.sky,await measure(job.sky)]]);
    // 有密钥时每趟没有分别，强的几只挤在一起就吃亏，要把人手分匀。选了想要的奖励、固定出发层时照旧
    if(job.level===2&&job.blind&&!job.goal&&!fixed&&steps.length>1){
      const outcomes=measured.get(job.sky), seen=new Set(tasks.map(({step,th,start,team})=>[step.runN,th,start,team.key].join('|')));
      const shown=[...new Set(bays.filter(b=>b.next&&common.includes(b.next)).map(b=>b.next))];
      const more=(await ugPricedTasks(st,job,{steps,tasks,outcomes,xray,starts,common,shown})).filter(({index,th,start,team})=>{
        const key=[steps[index].runN,th,start,team.key].join('|');
        return !seen.has(key)&&seen.add(key);
      });
      for(const {index,th,start,team,got} of more){
        const task={step:steps[index],th,start,team,mask:enroll(team)};
        outcomes.push(got);
        grouped.push({task,index:tasks.push(task)-1});
      }
    }
    // 起始层越高跑得越快。每支队伍都从最高的起始层往下找，直到找到打得过的那层
    {
      const groups=new Map(), outcomes=measured.get(job.sky);
      for(const [index,task] of tasks.entries()){
        if(task.team.extra&&task.team.starts)continue;
        const key=[task.step.runN,task.th,task.team.key].join('|');
        if(!groups.has(key))groups.set(key,{task,known:new Map()});
        groups.get(key).known.set(task.start,outcomes[index]);
      }
      for(const start of [...fixed||starts].reverse()){
        const wave=[];
        for(const [key,{task,known}] of groups){
          if(known.get(start)?.passed)groups.delete(key);
          else if(!known.has(start))wave.push({...task,start});
        }
        job.total=Math.max(job.total,job.done+wave.length);
        const found=await ugRunPool(wave,({step,th,start,team})=>ugSimExact(team.mons,th,start,step.runN,job,job.sky),job);
        for(const [index,task] of wave.entries()){
          tasks.push(task);
          outcomes.push(found[index]);
          if(found[index]?.passed)groups.delete([task.step.runN,task.th,task.team.key].join('|'));
        }
      }
    }
    // 每趟、每个主题收获靠前的三成队伍，再算一遍禁掉变化招式的打法，由排班自己挑
    if(job.scope.bans){
      const outcomes=measured.get(job.sky), groups=new Map();
      for(const [index,task] of tasks.entries()){
        const outcome=outcomes[index], key=task.step.runN+'|'+task.th;
        if(!outcome?.passed||!(outcome.duration>0))continue;
        if(!groups.has(key))groups.set(key,[]);
        groups.get(key).push({task,rewards:outcome.rewards});
      }
      const quiet=[...groups.values()].flatMap(list=>list.sort((a,b)=>compareScheduleLoot(a.rewards,b.rewards)).slice(0,Math.max(6,Math.ceil(list.length*.3))))
        .flatMap(({task})=>{const idle=ugIdleOf(task.team.mons,job);return idle?[{...task,idle}]:[];});
      job.total=Math.max(job.total,job.done+quiet.length);
      const found=await ugRunPool(quiet,({step,th,start,team,idle})=>ugSimExact(team.mons,th,start,step.runN,job,job.sky,idle),job);
      tasks.push(...quiet);
      outcomes.push(...found);
      for(const task of quiet)grouped.push({task,index:tasks.indexOf(task)});
    }
    // 先只按现在的时段排。排到昼夜切换之后还要派队时，才把另一个时段也算一遍，重排时按每趟的派出时刻取用
    const turn=ugSkyAt(now)===job.sky?ugSkyTurn(now,deadline):now, beyond=new Error('beyond');
    const skyTurns=[];
    for(let time=ugSkyTurn(now,deadline);Number.isFinite(time)&&skyTurns.length<4;time=ugSkyTurn(time,deadline))skyTurns.push(time);
    const arrange=async()=>{
      job.leg=[.85,.14,job.done];
      job.order={n:0,of:0};
      const optionsBySky=new Map([...measured].map(([sky,outcomes])=>[sky,
        (job.goal?list=>list:ugMarkWaste)(ugTripOptions(steps,tasks,outcomes,common,measured.size>1?[...measured.entries()].find(([key])=>key!==sky):null,sky))]));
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
      const input={
        steps,bays,themes,options,now,
        optionsAt:at=>{
          if(measured.size===1&&at>=turn)throw beyond;
          return optionsAt(at);
        },
        closed:fill||job.scope.excludeDeep?deepThemes:[],avoid:fill?deepThemes:[],away,
        deadline,turns:measured.size>1?skyTurns:[],pace:job.scope.pace,limit:job.scope.pace==='limit'?job.scope.until||now+job.scope.hours*36e5:Infinity,
        // 向某位好友借满后，把他其余的助战也标记为已占用
        close:used=>{
          for(const {room,bits} of lentBits.values()){
            if(bits.filter(bit=>bit&used).length>=room)for(const bit of bits)used|=bit;
          }
          return used;
        },
      };
      // how.plain：不带互补队；how.toll：每多跑一小时扣一点合意程度，用来找跑得快的路线
      const cuts=new Map(), cut=(all,how)=>{
        const name=[how.plain,how.toll,how.rich].join();
        if(!cuts.has(all))cuts.set(all,new Map());
        if(!cuts.get(all).has(name))cuts.get(all).set(name,ugCutOptions(all,how));
        return cuts.get(all).get(name);
      };
      if(job.goal)Object.assign(input,{loose:true,toll:.015*UG_WANT_FULL});
      // 送去计算线程的一份：每趟结果只带起始层、用时和收益，其余的等选定方案后再按编号找回
      const results=[], packed=new Map(), slim=result=>{
        if(!packed.has(result))packed.set(result,{i:results.push(result)-1,start:result.start,duration:result.duration,rewards:result.rewards});
        return packed.get(result);
      };
      const {options:_,optionsAt:__,close:___,...facts}=input;
      const pack=map=>new Map([...map].map(([runN,byTheme])=>[runN,new Map([...byTheme].map(([th,list])=>[th,list.map(({spot,...o})=>({...o,result:slim(o.result)}))]))]));
      // 有昼夜切换时把每个时段的队伍、几点换也带上，线程里才知道哪个时刻用哪一份。只算了一个时段的，排到切换以后就报回来
      const skies=turn===Infinity?null:{from:ugSkyAt(now)||job.sky,usual:job.sky,turns:skyTurns.map(at=>({at,sky:ugSkyAt(at)})),
        lists:measured.size>1?new Map([...optionsBySky].map(([sky,map])=>[sky,pack(map)])):null,beyond:measured.size===1?turn:null};
      Object.assign(input,{
        beyond,
        remote:{...facts,steps:steps.map(({runN,tripNum})=>({runN,tripNum})),lent:[...lentBits.values()],skies,options:pack(options)},
        whole:actions=>actions.map(action=>action.result?.i>=0?{...action,result:results[action.result.i]}:action),
      });
      const agenda=await buildMineSchedules({...input,cut:how=>({...input,options:cut(options,how),optionsAt:at=>cut(input.optionsAt(at),how)})},job);
      ugMark(job,'排班');
      return {agenda,optionsAt};
    };
    const measureOther=async()=>{
      job.order=null;
      const other=job.sky==='night'?'day':'night';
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
    if(job.goal)for(const scenario of agenda.scenarios){
      const plain=result=>ugPlainResult(job.goal,result,true);
      scenario.actions=scenario.actions.map(action=>action.kind!=='send'?action:{...action,result:plain(action.result),...action.backup?{backup:{...action.backup,result:plain(action.backup.result)}}:{}});
      scenario.rewards=scenario.rewards.slice(2);
      scenario.want=ugWantTotal(scenario);
    }
    ugMark(job,'完成');
    const teamLabels={};
    for(const scenario of agenda.scenarios)for(const action of scenario.actions){
      for(const key of action.kind==='send'?[action.teamKey,action.backup?.teamKey]:[]){
        if(key&&!teamLabels[key])teamLabels[key]=safeTeam(candidateTeams.get(key));
      }
    }
    result.plan.schedules={...agenda,teams:teamLabels,...!job.blind&&!job.goal?{spots:ugSupremeSpots(steps,tasks,measured.get(job.sky),xray)}:{}};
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
      const known=index===0&&!action.guess&&bays.some(b=>b.bay===action.bay&&b.end==null&&b.next===action.th);
      Object.assign(step,{bay:action.bay,th:action.th,verified:known,mons:candidateTeams.get(action.teamKey),
        start:action.result.start,floors:action.result.depth,at:[action.result.depth],startOptions:known?[action.result]:[]});
    }
    job.lastTeams=candidateTeams;
    delete result.candidates;
  }
  // 上限层数以内的每颗至尊：试过多少支队伍、最高到几层、有没有哪支拿得到。没排进方案时写给玩家看
  function ugSupremeSpots(steps,tasks,outcomes,xray){
    return steps.flatMap(({runN,tripNum},index)=>{
      // 有的至尊只有从某几层起步才有，只看从那里起步的队伍
      const from=new Map();
      for(const {start,supremeFloors} of xray.trips[index]?.byStart||[])for(const floor of supremeFloors)from.set(floor,[...from.get(floor)||[],start]);
      if(!from.size)return [];
      const mine=tasks.flatMap((task,i)=>task.step.runN===runN&&outcomes[i]?.passed&&outcomes[i].duration>0?[{key:task.team.key,start:task.start,out:outcomes[i]}]:[]);
      return [...from].sort((a,b)=>a[0]-b[0]).map(([floor,starts])=>{
        const list=mine.filter(({start})=>starts.includes(start));
        return {runN,tripNum,floor,start:Math.min(...starts),teams:new Set(list.map(({key})=>key)).size,top:Math.max(0,...list.map(({out})=>out.depth)),can:list.some(({out})=>out.supremeFloors?.includes(floor))};
      });
    });
  }
  const ugWantTotal=scenario=>scenario.actions.filter(a=>a.kind==='send').reduce((sum,{result})=>result.want.map((n,i)=>n+(sum[i]||0)),[]);
  // 只用自己的精灵，为一趟找一支不碰其他趟次的队伍
  async function ugFindBackup(st,job,{th,runN,busy,sky}){
    const skip=new Set([...ugBarred(job.scope),...busy]);
    const free=ugPool(st).filter(p=>!skip.has(String(p.mon.uid)));
    const score=p=>p.power*p.fit[th], power=p=>p.power;
    const top=f=>[...free].sort((a,b)=>f(b)-f(a)).slice(0,9);
    const threes=ugThrees(ugField([...new Set([...top(score),...top(power)])])).filter(ugCanGo);
    const total=f=>ps=>ps.reduce((n,p)=>n+f(p),0);
    const lists=[score,power].map(f=>[...threes].sort((a,b)=>total(f)(b)-total(f)(a)));
    const seeds=new Set();
    for(let i=0;i<threes.length&&seeds.size<14;i++)for(const list of lists)seeds.add(list[i]);
    const scanDepth=ugScanDepthOf(job.scope.scanDepth), starts=ugStarts(st).filter(s=>s<=scanDepth);
    const trip=ugXrayOf(st,scanDepth,job).trips[runN-(st.U.n||0)];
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
  // 按平常的排法先算一份，再按想要的奖励算一份：前一份的队伍也拿来一起挑，两边差多少写给玩家看。
  // 返回 false 表示自检没通过，要重来；返回空表示计算被换掉了
  async function ugMakePlan(st,job){
    const build=async()=>{
      job.order=null;
      job.leg=job.ten?[0,.35,job.done]:null;
      const made=await (job.ten?ugPlanTen:ugPlanLocal)(st,job);
      if(ugJob!==job)return null;
      // 到这里自检早有结果了。对不上就马上重来，不等整份排班算完
      if(!job.stop&&!await ugTrusted(job))return false;
      if(job.ten&&made.plan){
        await ugSchedulePlan(st,made,job);
        if(!job.stop && job.changedLevel && !await ugTrusted(job))return false;
      }
      return made;
    };
    const wants=job.scope.want?.length;
    job.goal=job.handOver=null;
    job.part=wants?[0,.5,job.done]:null;
    const plain=await build();
    if(!plain?.plan||!wants)return plain;
    job.part=[.5,.5,job.done];
    if(job.ten)job.handOver=ugHandOver(plain,job.lastTeams);
    job.goal=ugGoalOf(st,job.scope);
    const made=await build();
    if(made?.plan)ugCompareWant(made.plan,plain.plan,job);
    return made;
  }
  // 平常排法里排在前面的几个方案用到的队
  function ugHandOver({plan},teams){
    const lists=new Map();
    for(const {actions} of plan.schedules.scenarios.slice(0,6))for(const {kind,runN,teamKey} of actions){
      const mons=kind==='send'&&teams.get(teamKey);
      if(!mons)continue;
      if(!lists.has(runN))lists.set(runN,new Map());
      lists.get(runN).set(teamKey,{key:teamKey,mons,power:mons.reduce((n,mon)=>n+ugPower(ugStats(mon)),0),base:false});
    }
    return new Map([...lists].map(([runN,byKey])=>[runN,[...byKey.values()]]));
  }
  function ugCompareWant(plan,plain,{goal,ten}){
    const {keys,worthOf}=goal, sum=list=>list.reduce((a,b)=>a.map((n,i)=>n+(b[i]||0)));
    const kinds=new Map(ugWantKinds().flatMap(kind=>kind.list).map(x=>[x.key,x]));
    plan.want={list:keys.map(key=>kinds.get(key)||{key,name:key})};
    if(ten){
      const usual=plain.schedules.scenarios[0], top=plan.schedules.scenarios[0], total=s=>s?s.actions.filter(a=>a.kind==='send').reduce((n,a)=>n+worthOf(a.result),0):-1;
      if(!usual?.sent)return;
      const actions=usual.actions.map(a=>a.kind==='send'?{...a,result:ugWithWant(keys,a.result),...a.backup?{backup:{...a.backup,result:ugWithWant(keys,a.backup.result)}}:{}}:a);
      const same={...usual,actions,want:ugWantTotal({actions})};
      plan.want.usual={sent:usual.sent,want:same.want,rewards:usual.rewards,finish:usual.finish};
      // 万一没找到更好的，就用平常那一份，不会越选越少
      if(total(usual)>total(top)){
        plan.schedules={...plan.schedules,scenarios:[same,...plan.schedules.scenarios].slice(0,20),teams:{...plain.schedules.teams,...plan.schedules.teams}};
        plan.steps=plain.steps;
      }
    }else{
      const pick=steps=>steps.map(step=>ugWithWant(keys,step.startOptions.find(o=>o.start===step.start)||{}));
      const usual=pick(plain.steps), total=steps=>pick(steps).reduce((n,o)=>n+worthOf(o),0);
      if(!usual.length)return;
      plan.want.usual={sent:usual.length,want:sum(usual.map(o=>o.want)),rewards:sum(usual.map(o=>o.rewards||[]))};
      if(total(plain.steps)>total(plan.steps))plan.steps=plain.steps.map(step=>({...step,startOptions:step.startOptions.map(o=>ugWithWant(keys,o))}));
    }
  }
  async function verifyTenTrip(scope){
    const st=ugState(), best=ugResults.ten;
    if(ugJob||ugChecking)return;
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
    if(ugJob||ugChecking||!st||(mode==='plan'&&!st.left))return;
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
        lend={count:job.lent.length,friends:new Set(job.lent.map(m=>m.lent.from)).size,note,...NS.Cloud?.friends&&!NS.Cloud.friends.loaded?{unread:true}:{}};
      }
      let result=await ugMakePlan(st,job);
      let checks=0;
      while(result===false){
        if(++checks>2 || job.stop)throw new Error('矿道模拟校验不稳定，已停止重复计算');
        job.exactMemo=job.fresh=null;
        result=await ugMakePlan(st,job);
      }
      if(ugJob===job){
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
      const plan=ugPlanned?.list?.[ugSlotId(slot)];
      return {bay,theme:labelTheme(slot.theme),team:safeTeam(slot.mons),from:slot.from||1,current,depth,back:!!prog?.done,valuable,
        ...plan&&slot.recalled==null?{plan:{...plan,floors:slot.res.floors,server:ugBlind()===true}}:{},
        loot:{geodes:sum.geodes,rareCandy:sum.items['rare-candy']||0,shinyFossils,money:sum.money}};
    });
    const days=ugLogDays(owner),selected=days.find(x=>x.d===day)||days[0];
    const log={days:days.map(x=>x.d),day:selected?.d||'',runs:(selected?.runs||[]).map(x=>({
      theme:labelTheme(x.th),from:x.from,at:x.at,depth:x.floors,team:safeTeam(x.mons),geodes:x.g
    }))};
    return {active,log};
  }
  function mineAvailableMons(st){
    const availPool=ugFree(st).map(mon=>({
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
  // 分两遍算时各占一半（part：从哪开始、占多少、这一遍开始时算了几场），进度只进不退。
  // 十次排班再分三段（leg）：找队伍、逐队推演、排先后。后面还要算多少到那一段才知道，混在一起数会早早冲到 99% 再停很久
  const ugProgress=job=>{
    const [at,span,from]=job.part||[0,1,0], [start,share,since]=job.leg||[0,1,from], {order}=job;
    const done=order?order.n/Math.max(5,order.of):Math.max(0,Math.min(1,(job.done-since)/Math.max(1,job.total-since)));
    return job.shown=Math.max(job.shown||0,Math.min(99,Math.round(100*(at+span*(start+share*done)))));
  };
  // 照现在的速度还要多久（毫秒），刚开始说不准时为空
  const ugLeftMs=job=>{
    const p=ugProgress(job)/100, spent=Date.now()-job.startedAt;
    return p>=.15&&p<.99&&spent>6000?Math.round(spent*(1-p)/p):null;
  };
  function snapshot(day,scope){
    if(!ugOpen())return {error:'地下通道尚未开放，需要先取得'+(UGC()?.OPEN_BADGE||'对应')+'徽章。'};
    const st=ugState();
    if(!st)return {error:'请先打开一次游戏内的地下通道页面。'};
    const saved=scope.ten?ugResults.ten:ugResults.plan;
    const best=ugMatches(saved,scope)?saved:null;
    const job=ugJob && !!ugJob.ten===scope.ten ? ugJob : null;
    const otherPlanRunning=!!ugJob&&!job;
    const bays=ugBays(st),live=ugLive(st,best),go=ugGoNow(st,bays,live,true),now=NS.Game.time();
    // 有算好的方案，但和现在的选项或保留名单对不上，界面据此提示重新计算
    const nextDay=ugNextDay(st), outdated=!best&&!!saved?.plan?.steps?.length&&[st.day,nextDay?.day].includes(saved.day), preview=!!nextDay&&best?.plan?.ten===true&&best.day===nextDay.day;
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
        applied:held&&ugFromOf(st,step.bay)===step.start,floorPending:held&&ugWants().get(step.bay)?.start===step.start};
    });
    const lentStates={};
    if(planTen)for(const scenario of best.plan.schedules?.scenarios||[])for(const {lent,lentKey} of scenario.actions){
      if(lent&&!lentStates[lentKey])lentStates[lentKey]=lentInfo(lent);
    }
    const fossils=fossilShiny(st);
    if(fossils)fossils.groups=fossils.groups.map(g=>({...g,regs:g.regs.map(r=>({kanto:'关都',johto:'城都',hoenn:'丰缘',sinnoh:'神奥',unova:'合众',kalos:'卡洛斯'})[r]||r)}));
    const {active,log}=mineReports(bays,day);
    const availPool=mineAvailableMons(st);
    const usedUids=Object.keys(st.used||{}).filter(u=>st.used[u]);
    const xray=ugXray10(st,scope.scanDepth);
    const reserveInfo=best?.plan?.reserveInfo||null;
    const autoSkippedDeep=best?.plan?.autoSkippedDeep||[];
    return {blind:ugBlind(st)===true,day:st.day,left:st.left,perDay:st.perDay,nextDay:nextDay?.day||'',preview,best:st.best,bays:summaries,plans,currentRunN:st.U.n||0,sky:ugSkyAt(ugNow()),unplanned:live.more,active,fossils,log,notice,
      lend:best?.lend||null,lending:!!job?.lending,lentStates,
      xray,reserveInfo,autoSkippedDeep,planTen,schedules:planTen?best.plan.schedules:null,auto:{on:ugAuto.on,note:ugAuto.note,at:ugAuto.at},savedPlanAt:best?.restored&&best?.savedAt?best.savedAt:null,
      starts:ugStarts(st),availableMons:availPool,usedUids,awayMons:planTen?ugAwayPool(st).map(p=>({uid:p.mon.uid,bay:p.bay})):[],
      stale:!!best&&!preview&&(best.day!==st.day||live.since),
      want:best?.plan?.want||null,wantKinds:ugWantKinds(),planCalculated:!!best,outdated,elapsedMs:!!ugCompleted?.scope?.ten===scope.ten&&ugMatches(ugCompleted,scope)?ugCompleted.elapsedMs:null,
      otherPlanRunning,startedAt:job?.startedAt??null,workers:job?.workers??0,
      progress:job?ugProgress(job):null,leftMs:job?ugLeftMs(job):null,ordering:!!job?.order,routeDone:job?.order?.n,routeTotal:job?.order?Math.max(5,job.order.of):0,recovering:!!job?.reopening};
  }
  let ugEtaEnabled = false;
  let ugEtaTimer = 0;

  // 归来时间：每一栏画面的右上角一根小金条，随时间填满；队伍回来后变绿。只挂在游戏画的那一栏上，不改它的内容，也挡不到点击
  function ugReturnBar(box, slot, done, now) {
    let bar = box.querySelector(':scope>.spider-ug-return');
    if (!bar) {
      bar = document.createElement('span');
      bar.className = 'spider-ug-return';
      bar.append(document.createElement('i'), document.createElement('small'), document.createElement('time'));
      box.append(bar);
    }
    const [fill, label, time] = bar.children, end = new Date(slot.end), today = new Date(now);
    const clock = end.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false });
    const part = done ? 1 : Math.max(0, Math.min(1, (now - slot.start) / Math.max(1, slot.end - slot.start)));
    const set = (el, text) => { if (el.textContent !== text) el.textContent = text; };
    bar.classList.toggle('is-back', done);
    set(label, done ? '可以领取了' : '预计归来');
    set(time, done ? '' : (end.toDateString() === today.toDateString() ? '' : '明天 ') + clock);
    const width = Math.round(part * 200) / 2 + '%';
    if (fill.style.width !== width) fill.style.width = width;
    // 右上角有游戏自己的奖励倍数或起始层选单时，排在它下面
    const taken = box.querySelector('.ug-from-box'), top = taken?.offsetHeight ? taken.offsetTop + taken.offsetHeight + 6 + 'px' : '';
    if (bar.style.top !== top) bar.style.top = top;
  }
  function ugNativeReturnTimes() {
    if (!ugEtaEnabled) return;
    const root = document.getElementById('ug-root');
    const st = root && ugState();
    if (!st) return;
    const now = NS.Game.time(), shown = new Set();
    for (const { bay, slot, prog } of ugBays(st)) {
      if (!Number.isFinite(slot?.end)) continue;
      // 放大查看时同一栏会多画一份
      for (const box of root.querySelectorAll(`.ug-bay[data-bay="${bay}"]`)) {
        ugReturnBar(box, slot, !!prog?.done, now);
        shown.add(box);
      }
    }
    for (const bar of root.querySelectorAll('.spider-ug-return')) if (!shown.has(bar.parentElement)) bar.remove();
  }

  function setUgReturnTime(enabled) {
    ugEtaEnabled = enabled;
    if (enabled) {
      if (!ugEtaTimer) ugEtaTimer = setInterval(() => { try { ugNativeReturnTimes(); } catch {} }, 1000);
      ugNativeReturnTimes();
    } else {
      clearInterval(ugEtaTimer);
      ugEtaTimer = 0;
      document.querySelectorAll('.spider-ug-return').forEach(bar => bar.remove());
    }
  }

  const MINE_RESUME_PREFIX='spz-mine-resume:';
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
  // 扫荡、垫球一路在读仓库；玩家自己模拟的另记一份，谁也不让谁作废
  let eliteRoster=null,eliteHandRoster=null;
  const eliteRosterOf=id=>[eliteRoster,eliteHandRoster].find(one=>one&&one.rosterId===id&&one.trainer===trainerKey())||null;
  const ELITE_TEMP_BANS_KEY='spiderEliteTempBans';
  let eliteTempBanTimer=0;
  // 每个存档各记各的。不带存档编号的那一份是别的插件里的老引擎在用，不去碰
  const eliteBansKey=()=>ELITE_TEMP_BANS_KEY+':'+trainerKey();
  function readEliteTempBans(){
    try{
      const raw=localStorage.getItem(eliteBansKey());
      if(!raw)return null;
      const obj=JSON.parse(raw);
      return obj&&Array.isArray(obj.entries)?obj:null;
    }catch{return null;}
  }
  function writeEliteTempBans(snap){
    try{
      if(snap)localStorage.setItem(eliteBansKey(),JSON.stringify(snap));
      else localStorage.removeItem(eliteBansKey());
    }catch{}
  }
  function restoreEliteTempBans(){
    clearInterval(eliteTempBanTimer);
    eliteTempBanTimer=0;
    const snap=readEliteTempBans();
    if(!snap)return {restored:0};
    const game=NS?.Game,save=game?.S;
    if(!game||!Array.isArray(save?.mons)||NS.TabLock?.mine?.()===false)return {restored:0};
    const byUid=new Map();
    for(const m of allOwnedMons(save))if(m?.uid)byUid.set(m.uid,m);
    let restored=0;
    for(const item of snap.entries){
      const mon=item?.uid?byUid.get(item.uid):null;
      // 玩家自己又改过的，以玩家的为准
      if(!mon||item.set&&String(mon.ban||'')!==String(item.set))continue;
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
  const fightOf=adv=>[adv.zone?.id,adv.league?.reg,!!adv.event,!!adv.tower].join();
  const inBanFight=(snap,adv)=>snap.mode==='league_elite'
    ?!!(adv.league&&(!snap.region||adv.league.reg===snap.region))
    :!!(adv.zone&&(!snap.zoneId||Number(adv.zone.id)===Number(snap.zoneId)));
  function watchEliteTempBans(){
    clearInterval(eliteTempBanTimer);
    eliteTempBanTimer=setInterval(()=>{
      const snap=readEliteTempBans();
      if(!snap||snap.manualRestore){clearInterval(eliteTempBanTimer);eliteTempBanTimer=0;return;}
      const adv=NS?.Game?.S?.adv;
      if(!adv)return;
      if(inBanFight(snap,adv)){
        if(!snap.started){snap.started=true;writeEliteTempBans(snap);}
        return;
      }
      if(snap.started){
        restoreEliteTempBans();
        return;
      }
      // 应用后平常会先在路上接着打，那不算；去打了别的，或者半小时还没去，就还回去
      if((adv.zone||adv.league||adv.event||adv.tower)&&fightOf(adv)!==snap.during||!(Date.now()-snap.at<1800000))restoreEliteTempBans();
    },1200);
  }
  // 上次页面关掉前没来得及还的：还在打那一场就等它打完，否则马上还。开页以后新应用的不算
  const bansOpenedAt=Date.now();
  const bansCheck=setInterval(()=>{
    if(!nativeReady()||!trainerKey())return;
    clearInterval(bansCheck);
    const snap=readEliteTempBans();
    if(!snap||snap.at>=bansOpenedAt)return;
    writeEliteTempBans({...snap,manualRestore:false,started:true});
    watchEliteTempBans();
  },2500);
  function sweepUnavailable(game,target){
    const {mode,zoneId,region}=target;
    const inMining=new Set((game.S.under?.slots||[]).flatMap(slot=>(slot?.mons||[]).map(mon=>mon?.uid)));
    // 糖果工厂里打的是分身，那一趟没打完也能去打神兽和联盟（只有地下通道不收），别把它们排除掉
    return mon=>{
      if(!mon.uid||inMining.has(mon.uid))return true;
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
  // 最低养成要用的价目：每阶每级要多少经验、糖果各值多少、这几只升阶用什么宝石
  function raiseInfo(uids){
    const game=NS.Game,rules=NS.CONFIG.UNDERGROUND,xp=[];
    for(let rank=0;rank<=rules.RANK_MAX;rank++){
      const row=[0];
      for(let level=1;level<NS.CONFIG.MAX_LEVEL;level++)row[level]=game.xpForNext(level,{rank});
      xp.push(row);
    }
    const candies=['exp-candy-big','exp-candy-xl','exp-candy-m','exp-candy-s'].map(key=>({key,xp:game.expCandyXp(key),have:Math.floor(Number(game.itemCount(key))||0)}));
    const gems={};
    for(const uid of uids){
      const mon=game.getMon(uid);
      if(mon)gems[uid]=(NS.Underground.rankOf(mon).kinds||[]).map(({key,have})=>({key,name:NS.Underground.gemName(key),have}));
    }
    return {xp,candies,gems};
  }
  // 实打复核要用的队员：照仓库里的真实个体抄一份。ban 是推荐的禁招，不写就用它现在的；最低养成会另给等级和阶数
  // 没有固定天气的神兽区域跟着玩家所在章节的天气走，游走神兽也会改变它，副本里算不准，所以把现在真实的天气一起交过去
  function eliteSimWeather(zoneId){
    const zone=zoneId&&NS.LegendZones.get(zoneId),adv=NS.Game.S.adv;
    if(!zone)return {};
    const ch=adv.league?.back??adv.zone?.back??adv.event?.back??adv.chapter;
    const weather=NS.WEATHER.current({name:zone.zone,bg:zone.bg,fallback:zone.fallback,scene:zone.scene,sky:zone.sky,habitat:zone.habitat,ch,type:'static',...'weather' in zone?{weather:zone.weather}:{}})||null;
    return {weather,sky:weather?NS._t?.(NS.WEATHER.info(weather)?.name)||'':''};
  }
  function eliteSimTeam({rosterId,teams,target}={}){
    const roster=eliteRosterOf(rosterId);
    if(!roster)return {error:'仓库快照已失效'};
    const save=NS.Game.S,own=new Map([...(save.under?.slots||[]).flatMap(slot=>slot?.mons||[]),...save.mons].map(mon=>[mon?.uid,mon]));
    const list=(teams||[]).map(team=>team.map(({index,ban,level,rank})=>{
      const entry=roster.entries[index],mon=entry&&(entry.lent?ugLentOffers().find(one=>one.uid===entry.uid):own.get(entry.uid));
      if(!mon)return null;
      const copy=JSON.parse(JSON.stringify(mon));
      for(const key of ['hp','status','pa'])delete copy[key];
      if(level)copy.level=level;
      if(rank!=null)copy.rank=rank;
      if(ban){if(ban.length)copy.ban=[...ban];else delete copy.ban;}
      return copy;
    }));
    return list.some(team=>team.includes(null))?{error:'队员已变化'}:{teams:list,...eliteSimWeather(target?.zoneId)};
  }
  let lastWeekRequest=0;
  function eliteBox(options){
    const game=NS?.Game,save=game?.S;
    if(!Array.isArray(save?.mons)||!game.DEX)return {error:'等待游戏载入仓库。'};
    if(Array.isArray(options?.raiseInfo))return raiseInfo(options.raiseInfo);
    const regions=['kanto','johto','hoenn','sinnoh','unova','kalos'];
    const bonus=Object.fromEntries(regions.map(region=>[region,Number(game.shinyDex?.(region)?.bonus)||0]));
    const sweepTarget=options?.sweepTarget;
    if(sweepTarget){
      const {mode,zoneId,region}=sweepTarget;
      const valid=mode==='roam_team'||(mode==='league_elite'&&typeof region==='string'&&region)||
        ((mode==='legend_elite'||mode==='mega_raid')&&Number.isSafeInteger(zoneId)&&zoneId>0);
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
      id,level:mon.level,rank:Number(game.rankOf?.(mon)??mon.rank)||0,xp:Number(mon.xp)||0,shiny:!!mon.shiny,mining,...(lent?{lent}:{}),
      taste:mon.taste?{h:mon.taste.h,up:mon.taste.up,n:mon.taste.n}:null,...(mon.ban?.length?{ban:[...mon.ban]}:{})
    }));
    const rosterId=crypto.randomUUID();
    const snap={rosterId,trainer:trainerKey(),sweepTarget,entries:roster.map(({mon,id,mining,lent})=>({uid:mon.uid,from:mon.id,id,mining,name:game.DEX[id]?.name||'#'+id,
      ...(lent?{lent:ugLentKey(mon),friend:lentFriend(mon)}:{})}))};
    if(options?.byHand)eliteHandRoster=snap;else eliteRoster=snap;
    const choices=roster.map(({mon,id,mining,lent})=>({key:mon.uid,name:game.DEX[id].name||'#'+id,mining,...(lent?{lent:lentFriend(mon)}:{})}));
    let candy=null, bloc=null;
    try{
      const c=NS.CandyRun?.today?.();
      if(c?.type)candy={day:c.day||'',type:c.type,maxDex:Number(NS.CandyRun.maxDex?.())||0};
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
    const normalFoe={};
    const eliteLock={};
    const opensAt={};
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
        if(z.mega){
          const raid=NS.MegaRaid, reason=raid?.why?.(zid), done=!!raid?.capDone?.(zid);
          const waiting=raid?.on?.() && raid.unlocked?.() && !raid.closed?.() && !raid.boss?.();
          if(waiting && Date.now()-lastWeekRequest>10000){
            lastWeekRequest=Date.now();
            void Promise.resolve(raid.loadWeek?.()).catch(()=>{});
          }
          const active=!!raid?.on?.() && (raid.bosses?.()||[raid.boss?.()]).includes(zid) && !raid.closed?.() && !reason;
          normalState[zid]=done?'done':active?'open':'locked';
          normalFoe[zid]=foe;
          if(active&&done){openElite[zid]=foe;if(stage===2&&!hasShiny)openChroma[zid]=true;}
          if(waiting)eliteLock[zid]={pending:true,text:'正在读取本周首领'};
          else if(!active)eliteLock[zid]={text:reason==='base'?'需要先拥有普通形态':reason==='done'?'本周已完成':'等待本周传说超级团体战开放'};
          continue;
        }
        const zState=String(NS.LegendZones?.state?.(z)||'locked');
        if(z.roam){
          isRoam[String(zid)]=true;
          if(zState==='done')normalState[String(zid)]='done';
          else if(NS.Roaming?.free?.(zid))normalState[String(zid)]='roam_open';
          else normalState[String(zid)]='locked';
        }else{
          normalState[String(zid)]=zState;
          // 代欧奇希斯这类每周换形态的，普通战打的是哪一只要问游戏
          if(zState==='open')normalFoe[String(zid)]=Number(NS.LegendZones?.foe?.(z))||zid;
        }
        const isOpen=z.chromaOf?(stage===2&&!hasShiny):(NS.LegendZones?.eliteOpen?!!NS.LegendZones.eliteOpen(z):true);
        if(isOpen)openElite[String(zid)]=foe;
        else if(zState==='done'&&z.chromaOf&&stage<2)eliteLock[String(zid)]={text:'需要先抓到「'+(game.DEX[z.chromaOf]?.name||'#'+z.chromaOf)+'」的异色',after:String(z.chromaOf)};
        else if(zState==='done'&&!z.chromaOf&&NS.LegendZones?.eliteShown?.(z)===false)eliteLock[String(zid)]={text:'精英挑战还没有解锁，需要先开放地下通道'};
        opensAt[String(zid)]=zState==='wait'?'下周换形态后':{night:'夜晚',day:'白天',full:'满月的夜晚',new:'新月的夜晚'}[z.when||z.moon]||'';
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
    // 战斗任务只读取本次团体战能上场的队员，不修改存档里的队伍。
    const taskRaidId=options?.taskRaidId;
    let currentTeam;
    if(Number.isSafeInteger(taskRaidId)&&taskRaidId>0){
      const team=(save.eventTeams?.['zone:'+taskRaidId]||[]).filter(uid=>seenUids.has(uid));
      // 团体战的抓捕档也使用精英 I 的上阵限制。
      currentTeam=game.eliteTeam(team);
    }
    return {mons,bonus,rosterId,choices,lent,currentTeam,autoSwitch:save.autoSwitch!==false,daily:{candy,bloc},cleared:{elite:clearedElite,league:clearedLeague,shinyCaught,shinyFoes,openElite,openChroma,chromaStage,normalState,normalFoe,isRoam,eliteLock,opensAt,openLeague}};
  }
  // 抓游走神兽要换上当前队伍，这里记下玩家原来的队伍和正在用的预设，抓完再换回去，五个预设都不动。
  // 旅途中两边地区各有一支队伍，分开记
  let roamSwap=null;
  // 游走神兽借用着玩家的队伍时，自动练级先不动它
  window.SpiderTeamBusy=()=>!!roamSwap;
  window.SpiderRoamTeam=()=>roamSwap?.account===trainerKey()?roamSwap.sides[roamSide()]?.team||null:null;
  const roamSide=()=>NS.Game.S.link?.side||'all';
  // 队伍还是插件换上的那支：少了已经不在仓库的、多了路上刚抓到自动入队的，都算没动过
  function stillRoamTeam(team,swap){
    const mons=new Map(NS.Game.S.mons.map(mon=>[mon.uid,mon]));
    const applied=swap.applied.filter(uid=>mons.has(uid));
    return Array.isArray(team)&&applied.every((uid,index)=>team[index]===uid)&&
      team.slice(applied.length).every(uid=>(mons.get(uid)?.caughtAt||0)>=swap.at);
  }
  function keepOwnTeam(){
    const save=NS.Game.S,account=trainerKey(),side=roamSide();
    const sets=save.teamSets??={list:[[...save.team]],on:0};
    if(roamSwap?.account!==account)roamSwap={account,sides:{}};
    const old=roamSwap.sides[side];
    if(old?.applied&&sets.on==null&&stillRoamTeam(save.team,old))return old;
    if(sets.on!=null&&Array.isArray(sets.list))sets.list[sets.on]=[...save.team];
    return roamSwap.sides[side]={team:[...save.team],on:sets.on??null,at:Date.now()};
  }
  function restoreOwnTeam(stored){
    const save=NS.Game?.S;
    if(!Array.isArray(save?.mons)||!save.trainer)return {error:'等待游戏载入仓库。'};
    if(NS.TabLock?.mine?.()===false)return {error:'请在负责存档的游戏标签页操作。'};
    const swap=roamSwap||stored,owned=new Set(save.mons.map(mon=>mon.uid));
    if(swap&&swap.account!==trainerKey())return {error:'换下的队伍属于另一个存档。'};
    let restored=0;
    for(const [side,own] of Object.entries(swap?.sides||{})){
      const at=save.link&&side!=='all'&&side!==save.link.side?save.link.stash:save;
      const team=own.team.filter(uid=>owned.has(uid)),sets=at?.teamSets;
      // 玩家中途自己换过队伍就不动
      if(!own.applied||!team.length||!stillRoamTeam(at?.team,own)||sets?.on!=null&&!stillRoamTeam(sets.list?.[sets.on],own))continue;
      at.team=team;
      if(sets)sets.on=own.on!=null&&sets.list?.[own.on]?own.on:null;
      restored++;
    }
    roamSwap=null;
    if(restored){
      try{NS.Game.save();}catch{}
      try{NS.App?.refresh?.();}catch{}
    }
    return {done:true,restored};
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
      target=save.team??=[];
      label='当前队伍（游走捕捉）';
    }else{
      return {error:'当前模式暂不支持一键应用。'};
    }
    if(!Array.isArray(target))return {error:'未能定位游戏内对应队伍槽位。'};
    const roster=eliteRosterOf(rosterId);
    if(!roster||!Array.isArray(slots)||!slots.length||slots.length>maxSize){
      return {error:'仓库快照已失效，请重新模拟。'};
    }
    const {sweepTarget}=roster;
    if(sweepTarget&&(sweepTarget.mode!==mode||(checkZone&&sweepTarget.zoneId!==checkZone)||
        (checkElite&&sweepTarget.region!==region)))return {error:'扫荡目标已变化，请重新模拟。'};
    const unavailable=sweepTarget?sweepUnavailable(game,sweepTarget):null;
    const miningNames=[];
    for(const slot of slots){
      const entry=Number.isInteger(slot?.index)?roster.entries[slot.index]:null;
      if(entry?.mining)miningNames.push((slot.shiny?'异色 ':'')+(entry.name||'#'+slot.id));
    }
    if(miningNames.length){
      return {error:'推荐阵容包含正在挖矿的宝可梦（'+miningNames.join('、')+'），请先从矿洞领回后再一键应用。'};
    }
    const team=[];
    const lentTarget=eliteLentTarget({mode,zoneId:checkZone,region});
    let lentUid='';
    if(slots.some(slot=>roster.entries[slot?.index]?.lent)){
      await ugLentRefresh();
      if(eliteRosterOf(rosterId)!==roster)return {error:'仓库快照已失效，请重新模拟。'};
    }
    for(const slot of slots){
      const entry=Number.isInteger(slot?.index)?roster.entries[slot.index]:null;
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
        if(why)return {error:'推荐阵容中有宝可梦无法加入当前队伍：'+String(why)};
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
    const swap=mode==='roam_team'?keepOwnTeam():null;
    target.splice(0,target.length,...team);
    // 游戏会把外出归来的旧队员自动补进有空位的专属队伍。换了整支队伍，就不再补旧的
    if(save.teamAway&&team.length<6)for(const slot of Object.keys(save.teamAway))if(save.eventTeams?.[slot]===target)delete save.teamAway[slot];
    if(lentTarget)eliteLentApplied=lentUid?{key:lentTarget.zoneId?'zone:'+lentTarget.zoneId:'league:'+lentTarget.region,uid:lentUid}:null;
    if(swap){
      swap.applied=[...team];
      save.teamSets.on=null;
      save.road=[...team];
      try{game.healTeam?.();}catch{}
    }
    let autoBanCount=0;
    // 换别的队伍时，上一支临时禁的先还回去；正在打的那一场不动
    ugBanOff(trip=>!trip.sent&&trip.mons.some(m=>team.includes(m.uid)));
    const leftBans=readEliteTempBans();
    if(leftBans&&!inBanFight(leftBans,save.adv||{}))restoreEliteTempBans();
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
        entries.push({uid:mon.uid,prevBan:curBan.length?[...curBan]:null,set:[...validBan]});
        autoBanCount++;
      }
      if(entries.length){
        writeEliteTempBans({mode,zoneId:checkZone||0,region:region||'',manualRestore:!!manualRestore,started:false,at:Date.now(),during:fightOf(save.adv||{}),entries});
        // 原样记住了才动招式；浏览器存满、记不住时就不禁
        if(readEliteTempBans()?.entries.length===entries.length)for(const {uid,set} of entries){
          const mon=save.mons.find(item=>item.uid===uid);
          if(set.length)mon.ban=[...set];else delete mon.ban;
        }else autoBanCount=0;
        if(!manualRestore)watchEliteTempBans();
      }
    }
    try{
      if(lentUid){
        NS.FriendLend.keep();
        if(!target.includes(lentUid)||!NS.FriendLend.st().copies[lentUid])throw Error('好友助战已撤回，请重新配队');
      }
      game.save();
    }
    catch(error){
      target.splice(0,target.length,...previous);
      if(lentUid){eliteLentApplied=null;NS.FriendLend?.keep?.();}
      if(swap){save.teamSets.on=swap.on;roamSwap=null;}
      throw error;
    }
    try{NS.App?.refresh?.();}catch{}
    if(swap)return {applied:true,count:team.length,opened:false,label,autoBanCount,ownTeam:roamSwap};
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
    // 辅助位上的异色百变怪加机会；放着吉利蛋这类时有的蛋是双胞胎，第二只占掉后面一号，那一号就下不出刺刺耳
    const support=(pension.mons||[]).filter(x=>x.sup&&!x.lay).map(x=>x.mon), hatch=support.find(mon=>game.supportKey?.(mon.id)==='hatch');
    const lift=game.pensionDitto?.()&&Number(game.support?.('eggs'))||1, twins=hatch&&Number(NS.CONFIG.PENSION.SUPPORTS?.hatch?.two?.[game.supportRank?.(hatch)||0])||0;
    const key=[trainerKey(),first,lift,twins].join('|');
    if(spikyMemo?.key!==key){
      const {SHINY_PARENT_RATE:rate=0,SHINY_BERRY_MULT:boost=1}=NS.CONFIG.PENSION, found={};
      for(let offset=0;offset<10000&&!found.shiny;offset++){
        if(game.fixedRoll('egg',first+offset,2)>=config.rate){
          if(twins&&game.fixedRoll('two',first+offset)*100<twins)offset++;
          continue;
        }
        const shine=game.fixedRoll('egg',first+offset,0)/lift;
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
        cap:game.capFor?.(m),
        evolves:(NS.EVOLUTIONS?.[m.id]||[]).some(way=>game.DEX?.[way.to]),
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
  function zoneEnter(options){
    const id=Number(options?.id), tier=Math.max(0,Math.floor(Number(options?.tier)||0));
    if(!Number.isSafeInteger(id)||id<=0)return {error:'无效的区域编号'};
    if(typeof NS?.Screens?.adventure?.goZone!=='function')return {error:'游戏区域入口尚未就绪'};
    try{
      NS.Screens.adventure.goZone(id,tier);
      const ok=Number(NS.Adventure?.state?.zone?.id)===id;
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
    const candy=ugCandy(),away=ugGodAway(st);
    const mons=uids.map(u=>G.getMon(u));
    const effStart=ugStarts(st).includes(Number(start))?Number(start):1;
    if(!b||(b.slot&&!b.prog?.done)||mons.some(m=>!m||st.used[m.uid]||candy.has(m.uid)||away(m)||m.lent&&ugLentWhy(st,m)))return false;
    if(!ugCanGo(mons.map(mon=>({mon}))))return false;
    for(const y of ugBays(st)){
      const team=y.bay===bay?null:G.S.eventTeams?.[ugTeamKey(y.bay)];
      if(Array.isArray(team))for(let i=team.length-1;i>=0;i--)if(uids.includes(team[i]))team.splice(i,1);
    }
    const team=G.eventTeam(ugTeamKey(bay));
    team.splice(0,team.length,...uids);
    G.save();
    ugWantFrom(st,b,effStart,uids);
    try{NS.App.refresh();}catch{}
    return true;
  }
  function ugTenChoice(bay,scope,selection){
    const st=ugState(), result=ugResults.ten;
    if(!st||st.left<=0||result?.day!==st.day||!ugMatches(result,scope))return null;
    if(!Number.isSafeInteger(selection?.scenario)||!Number.isSafeInteger(selection?.action))return null;
    const action=result.plan?.schedules?.scenarios?.[selection.scenario]?.actions?.[selection.action];
    const team=selection.backup===true?action?.backup:action;
    if(String(team?.teamKey).split('|').some(uid=>scope.excludedUids?.includes(uid)))return null;
    if(action?.kind!=='send'||action.bay!==bay||action.runN!==selection.runN||
        action.th!==selection.theme||team?.teamKey!==selection.teamKey||
        team.result?.start!==selection.start||typeof team.teamKey!=='string')return null;
    const uids=ugOrdered(team.teamKey.split('|'),team.result.order);
    if(uids.length!==3||new Set(uids).size!==3)return null;
    return {st,result,action,team,uids};
  }
  function ugApplyTenAction(bay,scope,selection){
    const found=ugTenChoice(bay,scope,selection);
    if(!found)return false;
    const {result,action,team,uids}=found;
    if(!ugApplyPreset(bay,uids,team.result.start,{runN:action.runN,theme:action.th,idle:team.result.idle}))return false;
    if(selection.backup===true)ugReplaceTrip(result,selection,{...action,teamKey:team.teamKey,result:team.result,
      end:action.at+team.result.duration,lent:null,lentKey:null,backup:null,switched:true},uids.map(uid=>NS.Game.getMon(uid)));
    return true;
  }
  // 只换掉方案里的一趟，其他趟次不动
  function ugReplaceTrip(result,selection,next,mons){
    const {schedules,steps}=result.plan, scenario=schedules.scenarios[selection.scenario], old=scenario.actions[selection.action];
    const swap=(list,part)=>list?.map((v,i)=>v-(old.result[part]?.[i]||0)+(next.result[part]?.[i]||0));
    scenario.rewards=swap(scenario.rewards,'rewards');
    if(scenario.want)scenario.want=swap(scenario.want,'want');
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
    const run=()=>ugRunPool(starts,start=>ugSimExact(mons,th,start,runN,job),job);
    let options=await run();
    if(!await ugTrusted(job)){
      job.exactMemo=null;
      options=await run();
      if(!await ugTrusted(job))throw new Error('矿道模拟档位不稳定，暂不应用');
    }
    return {st,job,options:scope.want?.length?options.map(o=>ugWithWant(scope.want,o)):options};
  }
  const ugKeepsWant=(after,before)=>!after?.want||!before?.want||after.want.every((n,i)=>n>=before.want[i]);
  let ugChecking=false;
  // 今天剩下的趟次要用的精灵，别的模块自动配队时请避开
  window.SpiderMineReservedUids=()=>ugAuto.on?[...ugAuto.uids]:[];
  // ---- 全自动：领取归来的队伍，核对主题，派出下一趟；和方案对不上就重排，过了零点接着排新的一天 ----
  // 只用游戏自己的 theme / send / collect，每次只做一件事，动作之间留出真人点击的间隔。
  // 开关和设置由 mine-auto.js 保管，每次载入页面都会重新告诉这里
  const UG_AUTO_PAUSE=1400, UG_AUTO_FAILS=2, UG_AUTO_WAITS=[[30000,'30 秒'],[120000,'2 分钟'],[600000,'10 分钟']], UG_AUTO_ENTER=2500, UG_AUTO_DAY=12000;
  const ugAuto={on:false,account:'',scope:null,note:'',at:0,fails:0,retryAt:0,planned:new Set(),acting:false,timer:0,entered:0,uids:[],done:false,wait:'',day:'',dayAt:0,soft:0};
  const ugClock=at=>new Date(at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
  function ugAutoTell(extra={}){
    window.postMessage({type:'spz-ch:auto-state',on:ugAuto.on,account:ugAuto.account,note:ugAuto.note,at:ugAuto.at,done:ugAuto.done,uids:ugAuto.on?ugAuto.uids:[],...extra},location.origin);
  }
  function ugAutoSay(note,at=0,done=false){
    if(ugAuto.note===note&&ugAuto.at===at&&ugAuto.done===done)return;
    Object.assign(ugAuto,{note,at,done});
    ugAutoTell();
  }
  const ugAutoLog=(log,detail)=>{ugNote('全自动',{text:log,...detail});ugAutoTell({log});};
  function ugAutoSoon(ms=UG_AUTO_PAUSE+Math.random()*1600){
    clearTimeout(ugAuto.timer);
    ugAuto.timer=setTimeout(()=>void ugAutoStep(),ms);
  }
  function ugAutoSet({on,account,scope,wait}){
    ugAuto.wait=typeof wait==='string'?wait:'';
    const turned=on===true&&!ugAuto.on;
    ugAuto.on=on===true;
    window.SpiderMineFill?.set(ugAuto.on&&scope?.useTeam===true);
    ugAuto.account=typeof account==='string'?account:'';
    if(scope)ugAuto.scope=ugScopeOf({...scope,op:'plan-ten'});
    if(turned)Object.assign(ugAuto,{fails:0,soft:0,retryAt:0,planned:new Set()});
    if(ugAuto.on&&ugAuto.scope)return ugAutoSoon(turned?600:undefined);
    ugAuto.on=false;ugAuto.uids=[];
    clearTimeout(ugAuto.timer);
    ugAutoDrop();
    ugAutoSay('');
  }
  const ugAutoDrop=()=>{if(ugJob?.auto)ugJob.stop=ugJob.dropped=true;};
  function ugAutoStop(reason){
    ugAuto.on=false;ugAuto.uids=[];
    window.SpiderMineFill?.set(false);
    clearTimeout(ugAuto.timer);
    ugAutoDrop();
    Object.assign(ugAuto,{note:'',at:0});
    ugNote('全自动',{text:'停止：'+reason});
    ugAutoTell({reason,log:'停止：'+reason});
  }
  // 只有游戏明确不让派（refused）才算失败，连着两次就关。没算出来、没领成这些，隔 30 秒、2 分钟、10 分钟再试，不关
  function ugAutoFail(text,refused=false){
    if(refused&&++ugAuto.fails>=UG_AUTO_FAILS)return ugAutoStop('连续两次没成功：'+text);
    const [wait,say]=refused?UG_AUTO_WAITS[0]:UG_AUTO_WAITS[Math.min(ugAuto.soft++,UG_AUTO_WAITS.length-1)];
    Object.assign(ugAuto,{planned:new Set(),retryAt:Date.now()+wait});
    ugAutoLog('没成功：'+text);
    ugAutoSay('没成功：'+text+'。'+say+'后再试一次');
  }
  // 限时按一天的总时间算：从当天第一次排班算起，刷新、重排都不重新计时
  const UG_AUTO_DAY_KEY='spiderUgAutoDayV1';
  function ugAutoSince(st,begin=false){
    let saved=null;
    try{saved=JSON.parse(localStorage.getItem(UG_AUTO_DAY_KEY)||'null');}catch{}
    if(saved?.who===owner&&saved.day===st.day&&saved.at<=ugNow())return saved.at;
    if(!begin)return 0;
    const at=ugNow();
    try{localStorage.setItem(UG_AUTO_DAY_KEY,JSON.stringify({who:owner,day:st.day,at}));}catch{}
    return at;
  }
  const ugAutoUntil=(st,begin)=>{const at=ugAuto.scope.pace==='limit'&&ugAutoSince(st,begin);return at?at+ugAuto.scope.hours*36e5:0;};
  function ugAutoSpent(st,out){
    const reset=NS.Underground.dayEnds(ugNow()), at=out?+out.slot.end:reset;
    return ugAutoSay('今天限时 '+ugAuto.scope.hours+' 小时，从 '+ugClock(ugAutoSince(st))+' 算起，剩下的时间不够再派。'+ugClock(at)+(out?' 领取 '+(out.bay+1)+' 号栏':' 接着排新的一天'),at);
  }
  // 断网、掉登录时游戏派不出队伍，这不算失败：每分钟再试一次，连上了接着派
  const ugOffline=error=>!navigator.onLine||["Serveur injoignable : l'expédition n'est pas partie, réessaie bientôt.",'Connecte-toi pour lancer une expédition.'].some(text=>error===text||error===NS._t?.(text));
  function ugAutoAway(text){
    if(!ugAuto.note.startsWith('网络'))ugAutoLog('等网络：'+text);
    Object.assign(ugAuto,{planned:new Set(),retryAt:Date.now()+60000});
    ugAutoSay('网络或登录断了，连上后自动接着派');
  }
  // 顶栏的数字随时更新；正开着地下通道、又没有弹窗时，连画面一起更新
  function ugAutoShow(){
    try{NS.App?.refreshHeader?.();}catch{}
    try{if(document.getElementById('ug-root')&&!document.querySelector('#modal-root.open'))NS.App?.refresh?.();}catch{}
  }
  async function ugAutoStep(){
    if(!ugAuto.on||ugAuto.acting)return;
    const who=nativeReady()?trainerKey():'';
    if(!who)return ugAutoSay('等游戏载入');
    if(!ugAuto.account){ugAuto.account=who;ugAutoTell();}
    if(ugAuto.account!==who)return ugAutoStop('换了账号，请重新打开开关');
    // 标题画面上游戏还没开始走时间，进去以后再等几秒
    if(document.querySelector('.ti-go,.title-fx')){ugAuto.entered=0;return ugAutoSay('等您点进游戏');}
    ugAuto.entered||=Date.now();
    if(Date.now()-ugAuto.entered<UG_AUTO_ENTER)return;
    if(NS.TabLock?.mine?.()===false)return ugAutoSay('另一个页面正在用这份存档，由那边继续');
    if(NS.CatchUp?.held)return ugAutoSay('等游戏补算完离开期间的进度');
    if(!ugOpen())return ugAutoStop('地下通道还没有开放');
    if(ugChecking||NS.Underground.busy?.()||Date.now()<ugAuto.retryAt)return;
    ugAuto.acting=true;
    try{await ugAutoAct(NS.Underground);}
    catch(error){ugAutoFail(ugErrorText(error).split('\n')[0]);}
    finally{ugAuto.acting=false;}
  }
  async function ugAutoAct(U){
    selectOwner();
    U.today();   // 过了零点由游戏自己清掉昨天的记录
    ugRecord();
    let st=ugState();
    const bays=ugBays(st), back=bays.filter(b=>b.slot&&b.prog?.done).sort((a,b)=>a.slot.end-b.slot.end)[0];
    if(back){
      const {bay,slot}=back, got=U.collect(slot.id);
      if(!got&&U.slots().some(s=>s.id===slot.id))return ugAutoFail((bay+1)+' 号栏领取不了');
      const grown=(got?.xp||[]).filter(x=>x.evolve).map(x=>monInfo(NS.Game.getMon(x.uid)||{id:0}).name);
      ugAutoLog('领取 '+(bay+1)+' 号栏'+(got?'，到 '+got.floor+' 层':'')+(grown.length?'；'+grown.join('、')+'可以进化了':''));
      ugAutoShow();
      return ugAutoSoon();
    }
    if(ugJob)return ugAutoSay(ugJob.auto?'正在排班…':'等手动的计算结束');
    const out=bays.filter(b=>b.slot).sort((a,b)=>a.slot.end-b.slot.end)[0];
    if(!st.left){
      ugAuto.uids=[];
      const reset=U.dayEnds(ugNow());
      return out&&+out.slot.end<reset?ugAutoSay('今天的次数派完了，'+ugClock(out.slot.end)+' 领取 '+(out.bay+1)+' 号栏',+out.slot.end)
        :ugAutoSay('今天的次数派完了，'+ugClock(reset)+' 接着排新的一天',reset,!out);
    }
    for(const b of bays)if(!b.slot)U.theme(b.bay);   // 没抽过或撞了主题的空栏，由游戏抽好
    st=ugState();
    // 刚打开、刚过零点：等几秒，看看今天的糖果和方块是不是要先打；要的话连排班也先不做，把强的留给它们
    if(ugAuto.day!==st.day){ugAuto.day=st.day;ugAuto.dayAt=Date.now();}
    if(ugAuto.wait||Date.now()-ugAuto.dayAt<UG_AUTO_DAY){ugAuto.uids=[];return ugAutoSay(ugAuto.wait||'准备排今天的班');}
    // 排班时好友名单还没读到，是按没有助战排的：每 20 秒再读一次，读到就重排
    if(ugAuto.scope.lend&&ugResults.ten?.lend?.unread&&ugResults.ten.day===st.day&&(NS.Cloud?.friends?.loaded||Date.now()>(ugAuto.lendAt||0))){
      ugAuto.lendAt=Date.now()+20000;
      await ugLentRefresh();
      if(!ugAuto.on||ugJob)return;
      if(NS.Cloud?.friends?.loaded){
        delete ugResults.ten.lend.unread;ugSavePlan(owner,ugResults.ten);
        if(ugLentReady(ugState()).length){ugAuto.planned.clear();return ugAutoPlan(ugState(),'好友名单读到了',out);}
      }
    }
    const next=ugAutoNext(st);
    if(next.replan)return ugAutoPlan(st,next.replan,out);
    if(next.note)return ugAutoSay(next.note,next.at);
    await ugAutoSend(U,next);
  }
  // 照方案看下一趟：可以派就给出队伍，要等就说等什么，对不上就给出重排的原因
  function ugAutoNext(st){
    const best=ugResults.ten, runN=st.U.n||0, bays=ugBays(st);
    if(best?.day!==st.day)return {replan:'新的一天'};
    if(!best.plan?.schedules||!ugMatches(best,ugAuto.scope))return {replan:'选项或保留名单有变化'};
    const {scenarios,picked}=best.plan.schedules, sends=((scenarios[picked]||scenarios[0])?.actions||[]).filter(a=>a.kind==='send'&&a.runN>=runN);
    ugAuto.uids=[...new Set(sends.flatMap(a=>a.teamKey.split('|')))];
    const action=sends.find(a=>a.runN===runN), b=bays.find(x=>x.bay===action?.bay);
    if(!b)return {replan:'方案里没有下一趟'};
    const trip='第 '+action.tripNum+' 趟';
    if(b.slot)return {note:ugClock(b.slot.end)+' 领取 '+(b.bay+1)+' 号栏，再派'+trip,at:+b.slot.end};
    if(b.next!==action.th)return {replan:(b.bay+1)+' 号栏抽到的是'+labelTheme(b.next)};
    const team=ugAutoTeam(st,action);
    if(team.wait)return {note:ugClock(team.wait.slot.end)+' 领取 '+(team.wait.bay+1)+' 号栏的队员，再派'+trip,at:+team.wait.slot.end};
    if(team.why&&!action.lent)return {replan:team.why};
    // 限时的：网页关过一阵、比计划晚了，照原来的走会超过今天的时间，就按剩下的重排
    const until=ugAutoUntil(st);
    if(until&&ugNow()+(action.result?.duration||0)>until+9e5)return {replan:'今天限时的时间不够派'+trip};
    if(action.sky&&ugSkyAt(ugNow())!==action.sky&&action.at>ugNow())return {note:ugClock(action.at)+' 派'+trip,at:action.at};
    return {action,team};
  }
  // 这支队伍现在能不能派：缺的人还在外面就等，其余情况都要换
  function ugAutoTeam(st,{teamKey,result}){
    const uids=ugOrdered(teamKey.split('|'),result.order), party=ugAuto.scope.useTeam?ugKeepHome():new Set([...ugParty(),...ugKeepHome()]);
    const wait=ugBays(st).find(b=>b.slot?.mons?.some(m=>uids.includes(m?.uid)));
    if(wait)return {wait};
    const mons=uids.map(uid=>NS.Game.getMon(uid));
    const why=mons.some(m=>!m)?'有队员不在仓库':uids.some(uid=>party.has(uid))?(ugAuto.scope.useTeam?'有队员成了伙伴，或蛋屋正要用':'有队员进了冒险队伍，或成了伙伴'):
      uids.some(uid=>ugAuto.scope.excludedUids.includes(uid))?'有队员被保留':!ugAuto.scope.lend&&uids.some(ugIsLent)?'没有打开借助战':
      !ugStarts(st).includes(result.start)?'起始层还没解锁':!ugCanGo(mons.map(mon=>({mon})))?'队员不能同队':ugAuto.scope.useTeam&&window.SpiderMineFill?.enough(uids)===false?'派走后冒险队伍就没人了':NS.Underground.canSend(uids)||'';
    return {uids,start:result.start,result,why};
  }
  function ugAutoPlan(st,reason,out){
    // 方案里的人离开了仓库、好友撤下了，每少一批人都再排一次，不会一直等到第二天
    const runN=st.U.n||0, out_=new Set(ugBays(st).flatMap(b=>(b.slot?.mons||[]).map(m=>m?.uid))), lost=ugAuto.uids.filter(uid=>!out_.has(uid)&&(ugIsLent(uid)?reason.startsWith('借来的'):!NS.Game.getMon(uid)));
    const state=JSON.stringify([st.day,runN,ugBays(st).map(b=>b.slot?ugSlotId(b.slot):b.next),ugAuto.scope,[...(ugAuto.scope.useTeam?ugKeepHome():ugParty())].sort(),lost]);
    const until=ugAutoUntil(st,true);
    ugAutoSince(st,true);
    if(until&&until-ugNow()<6e4)return ugAutoSpent(st,out);
    // 刚按眼前的局面排过还是派不了：等下一支队伍回来，或者等新的一天
    if(ugAuto.planned.has(state)){
      if(until)return ugAutoSpent(st,out);
      const at=out?+out.slot.end:NS.Underground.dayEnds(ugNow());
      return ugAutoSay('现在凑不出能派的队伍，'+ugClock(at)+(out?' 有队伍归来后再排':' 新的一天再排'),at);
    }
    ugAuto.planned.add(state);
    const before=ugResults.ten;
    ugAutoLog('排班：'+reason);
    ugAutoSay('正在排班…');
    const search=startSearch('plan',until?{...ugAuto.scope,until}:ugAuto.scope,true,before?.day===st.day), job=ugJob;
    if(job)job.auto=true;
    void search.then(()=>{
      if(!ugAuto.on)return;
      // 关了马上再开、正好过了零点：不算没成功，直接重排
      if(job?.dropped||ugState()?.day!==st.day)return ugAutoSoon();
      if(ugResults.ten!==before||(ugState()?.U.n||0)!==runN){if(ugResults.ten!==before)ugAuto.soft=0;return ugAutoSoon();}
      ugAutoFail(notice||'没有算出方案');
    });
  }
  async function ugAutoSend(U,{action,team}){
    let {uids,start,result,why}=team, spare=false;
    // 借来的派之前再核对一次；好友撤下或变了就用备用队，没有备用队就重排
    if(action.lent){
      const note=await ugLentRefresh(), st=ugState(), check=ugLentCheck(st,action.lent);
      if(!ugAuto.on||(st.U.n||0)!==action.runN)return;
      // 等名单的这几秒里，玩家可能保留了队员、关了借助战：照现在的重新核对
      if(!ugMatches(ugResults.ten,ugAuto.scope))return ugAutoPlan(st,'选项或保留名单有变化');
      const now=ugAutoTeam(st,action);
      if(now.wait)return ugAutoSoon();
      why=now.why;
      if(check.state==='unknown')return NS.Cloud?.friends?.loaded&&navigator.onLine?ugAutoFail(note||check.reason):ugAutoAway(note||check.reason);
      if(why||check.state!=='ok'){
        const other=action.backup&&ugAutoTeam(st,action.backup);
        if(!other||other.wait||other.why)return ugAutoPlan(st,'借来的精灵'+(check.reason||why));
        ({uids,start,result}=other);spare=true;
      }
    }
    if(!ugAuto.on)return;
    if(ugAuto.wait)return ugAutoSay(ugAuto.wait);
    if(NS.Game.S.candy?.run||NS.Game.S.adv?.tower?.kind==='candy')return ugAutoSay('等糖果工厂打完');
    const names=uids.map(uid=>monInfo(NS.Game.getMon(uid)).name).join('、');
    ugBanOn(action.bay,action.runN,uids,result.idle);
    // 队伍里的也派：先记下谁在哪个位置，派走后马上补上，回来再换回去
    if(ugAuto.scope.useTeam)window.SpiderMineFill?.before(uids);
    const slot=await U.send(uids,action.bay,start);
    if(ugAuto.scope.useTeam)window.SpiderMineFill?.after();
    if(!slot||slot.error)ugBanOff(trip=>trip.bay===action.bay&&!trip.sent);
    if(slot?.error&&ugOffline(slot.error))return ugAutoAway(slot.error);
    if(!slot||slot.error)return ugAutoFail(slot?.error||'游戏没有派出队伍',true);
    Object.assign(ugAuto,{fails:0,soft:0,planned:new Set()});
    // 栏位上若还摆着之前应用的队伍，清掉，和在游戏里点出发一样
    const draft=NS.Game.S.eventTeams?.[ugTeamKey(action.bay)];
    if(draft?.length){draft.length=0;NS.Game.save();}
    const asPlanned=slot.theme===action.th&&slot.res.floors===result.depth;
    ugAutoLog('派出第 '+action.tripNum+' 趟：'+(action.bay+1)+' 号栏 '+labelTheme(slot.theme)+'，'+names+(spare?'（备用队）':'')+'，第 '+start+' 层起，预计 '+ugClock(slot.end)+' 归来',
      {runN:action.runN,floors:slot.res.floors,planned:result.depth,theme:slot.theme,asPlanned});
    ugAutoShow();
    ugAutoSoon();
  }
  const ugLentTitle=mon=>`借来的「${monInfo(mon).name}」（好友 ${ugLentFriend(mon)}）`;
  // 应用含助战的队伍：刷新名单后再核对。没变就应用；属性变了只重算这一趟；不能用了就说明原因，不自动换人
  async function ugApplyLentStep(bay,scope,customStart,expectedRunN){
    const pick=()=>{
      const st=ugState(), best=ugMatches(ugResults.plan,scope)?ugResults.plan:null;
      return {st,best,step:st&&ugLive(st,best).by.get(bay)};
    };
    const first=pick(), was=first.step&&ugLentIn(first.step.mons);
    if(!was)return ugApply(bay,scope,customStart,expectedRunN)?ugApplied(bay):'';
    const note=await ugLentRefresh(), {st,best,step}=pick();
    if(!step||step!==first.step)return '排班已有变化，请重新点击应用。';
    const check=ugLentCheck(st,was);
    if(check.state==='unknown')return note||check.reason+'，请稍后再试。';
    if(check.state==='gone')return ugLentTitle(was)+'不能用了：'+check.reason+'。请重新计算当前栏位。';
    if(check.state==='ok')return ugApply(bay,scope,customStart,expectedRunN)?note+ugApplied(bay):'';
    const start=customStart||step.start, before=step.startOptions?.find(o=>o.start===start);
    const mons=step.mons.map(m=>m.lent?check.mon:m), runN=Math.max(st.U.n||0,step.trip||0);
    const {options}=await ugRerunTrip(mons,step.th,runN,scope,false);
    if(pick().step!==step)return '排班已有变化，请重新点击应用。';
    const after=options.find(o=>o.start===start), top=options.reduce((a,b)=>ugScoreOpt(b)>ugScoreOpt(a)?b:a);
    const same=after?.passed&&(!before||after.supreme>=before.supreme&&after.legend>=before.legend&&ugKeepsWant(after,before));
    const shown=same?after:top;
    Object.assign(step,{mons,startOptions:options,start:shown.start,floors:shown.depth,at:[shown.depth]});
    ugSavePlan(owner,best);
    const changed=ugLentTitle(was)+'有变化：'+check.reason+'。已重算这一栏，';
    if(!same)return changed+'收益比原来低，请看过新结果后再决定是否应用。';
    return ugApply(bay,scope,start,expectedRunN)?changed+'收益没有降低，'+ugApplied(bay):'';
  }
  async function ugApplyLentTen(bay,scope,selection){
    const first=ugTenChoice(bay,scope,selection);
    if(!first)return '';
    const was=first.action.lent;
    if(!was)return ugApplyTenAction(bay,scope,selection)?ugApplied(bay):'';
    const note=await ugLentRefresh(), found=ugTenChoice(bay,scope,selection);
    if(found?.action!==first.action)return '排班已有变化，请重新点击应用。';
    const {st,result,action,uids}=found, check=ugLentCheck(st,was);
    if(check.state==='unknown')return note||check.reason+'，请稍后再试。';
    if(check.state==='ok')return ugApplyTenAction(bay,scope,selection)?note+ugApplied(bay):'';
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
    const old=action.result, better=o=>ugKeepsWant(o,old)&&(o.rewards[0]>old.rewards[0]||o.rewards[0]===old.rewards[0]&&o.rewards[1]>=old.rewards[1]);
    const again=passed.find(o=>o.start===old.start&&better(o))||passed.reduce((a,b)=>ugScoreOpt(b)>ugScoreOpt(a)?b:a);
    const next={...action,result:ugTripDetail(again),end:action.at+again.duration,lent:check.mon,lentKey:ugLentKey(check.mon)};
    ugReplaceTrip(result,selection,next,mons);
    if(!better(again))return changed+'已重算本趟，收益比原来低，请看过新结果后再决定是否应用。';
    return ugApplyTenAction(bay,scope,{...selection,start:again.start})?changed+'已重算本趟，收益没有降低，'+ugApplied(bay):'';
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
    return {ok,notice:ok?note+'已应用队伍与起始层，出发仍由您确认。':'无法应用。请检查趟次、主题、起始层、栏位和精灵状态。'};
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
    const b=ugBays(st).find(y=>y.bay===bay);
    if(!Number.isInteger(expected?.runN)||typeof expected.theme!=='string')return false;
    {
      const runN=Number.isInteger(st.U.n)&&st.U.n>=0?st.U.n:0;
      if(runN!==expected.runN||b?.slot||b?.next!==expected.theme||!ugStarts(st).includes(Number(start)))return false;
    }
    const candy=ugCandy(),away=ugGodAway(st);
    const mons=uids.map(u=>G.getMon(u));
    const effStart=ugStarts(st).includes(Number(start))?Number(start):1;
    if(mons.some(m=>!m||st.used[m.uid]||candy.has(m.uid)||away(m)||G.can(m,'region','sinnoh')||m.lent&&ugLentWhy(st,m)))return false;
    if(!ugCanGo(mons.map(mon=>({mon}))))return false;
    for(const y of ugBays(st)){
      const team=y.bay===bay?null:G.S.eventTeams?.[ugTeamKey(y.bay)];
      if(Array.isArray(team))for(let i=team.length-1;i>=0;i--)if(uids.includes(team[i]))team.splice(i,1);
    }
    const team=G.eventTeam(ugTeamKey(bay));
    team.splice(0,team.length,...uids);
    G.save();
    ugBanOn(bay,expected.runN,uids,expected.idle);
    ugWantFrom(st,b,effStart,uids);
    try{NS.App.refresh();}catch{}
    return true;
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
        if(z.mega){
          const raid=NS.MegaRaid;
          if(raid?.capDone?.(zid))return {caught:true};
          if(!raid?.open?.(zid)||!(raid.bosses?.()||[raid.boss()]).includes(zid)||raid.nextStep(zid)!==7)return {error:'本周没有开放这只首领的普通捕捉'};
          window.SpiderGo.zone(NS,zid,7);
          const active=NS.Game.S.adv?.zone;
          return active?.id===zid&&active.mcap?{started:true,zoneId:zid}:{error:'没有进入传说团体战普通捕捉'};
        }
        const st=String(NS.LegendZones?.state?.(z)||'locked');
        if(st==='done')return {caught:true};
        if(st!=='open')return {error:st==='sealed'?'该神兽需先解谜开门':(st==='closed'||st==='wait')?'该神兽当前时段/天气未开放':'该神兽尚未解锁'};
        window.SpiderGo.zone(NS,zid);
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
          window.SpiderGo.chapter(NS,loc.ch);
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
        if(z.mega&&(!NS.MegaRaid?.open?.(zid)||!(NS.MegaRaid.bosses?.()||[NS.MegaRaid.boss()]).includes(zid)||NS.MegaRaid.nextStep(zid)!==tier))return {error:'本周团体战首领或阶段变化，请重新配队'};
        if(tier<=5&&NS.LegendZones?.eliteCan&&!NS.LegendZones.eliteCan(zid,tier))return {error:'该首领档位尚未开放'};
        if(tier===6&&NS.LegendZones?.chromaStage){
          const liveStage=Number(NS.LegendZones.chromaStage(zid))||0;
          if(liveStage<1)return {error:'该首领异色挑战尚未开放'};
          if(liveStage>=3)return {caught:true};
          if(options?.allowCatch===false&&liveStage===2)return {raidReady:true};
        }
        window.SpiderGo.zone(NS,zid,tier);
        const zone=NS.Game.S.adv?.zone;
        const actualTier=zone?.chroma?6:Number(zone?.elite);
        if(Number(zone?.id)!==zid||actualTier!==tier)return {error:'游戏未进入目标神兽战斗'};
        return {started:true,zoneId:zid};
      }
      if(mode==='league_elite'){
        const region=String(options?.region||''), tier=Math.max(1,Math.floor(Number(options?.tier)||1));
        if(!region)return {error:'缺少联盟地区'};
        if(NS.LegendZones?.leagueCan&&!NS.LegendZones.leagueCan(region,tier))return {error:'该联盟档位尚未开放'};
        window.SpiderGo.league(NS,region,tier);
        if(!NS.Adventure?.state?.league)return {error:'游戏未进入该地区的精英联盟'};
        return {started:true};
      }
      return {error:'该模式不支持一键出发'};
    }catch(e){
      return {error:'启动挑战失败：'+String(e?.message||e)};
    }
  }
  // 抓普通神兽时补一个蔓莓果；已经有同类果子在生效就不动
  function ensureCaptureBerry(){
    const game=NS.Game,active=game.buff?.('capture');
    if(active&&active.until-game.time()>60000)return;
    if(Number(game.itemCount?.('razz-berry'))>0&&game.useBuffBerry?.('razz-berry')){
      try{game.save();NS.App?.refresh?.();}catch{}
    }
  }
  // 普通神兽战输了，游戏不留任何记录。每场对手的编号都不同，换了对手就说明上一场打完了，
  // 打完的场数减去扔出的球就是输的场数。有的区域前面还有几场野怪，输给它们会记在章节的失败次数里
  let zoneWatch=null;
  const zoneBalls=zone=>Number(zone.mcap?NS.Game.S.elite?.[zone.id]?.mc?.tries:zone.chroma?NS.LegendZones?.cxOf?.(zone.id,zone.foe)?.tries:NS.Game.S.legTries?.[Number(zone.foe)||Number(zone.id)])||0;
  function watchZone(zone){
    const key=zone.id+':'+(zone.elite||0)+':'+(zone.chroma||0);
    if(zoneWatch?.key===key)return zoneWatch;
    clearInterval(zoneWatch?.timer);
    const defeats=()=>{const adv=NS.Game.S.adv;return zone.elite?0:Number(adv.deaths?.[adv.chapter])||0;};
    const balls=zoneBalls(zone),before=defeats();
    const watch=zoneWatch={key,done:0,foe:'',fights:0,last:'',losses:now=>Math.max(0,watch.done-(now-balls))+Math.max(0,defeats()-before)};
    const look=()=>{
      const adv=NS.Game?.S?.adv,now=adv?.zone;
      if(!now||now.id+':'+(now.elite||0)+':'+(now.chroma||0)!==key){
        clearInterval(watch.timer);
        if(zoneWatch===watch)zoneWatch=null;
        return;
      }
      const any=adv.battle?.enemies?.[0]?.uid,foe=adv.battle?.kind==='static'&&any;
      if(any&&any!==watch.last){watch.last=any;watch.fights++;}
      if(!foe||foe===watch.foe)return;
      if(watch.foe)watch.done++;
      watch.foe=foe;
    };
    look();
    watch.timer=setInterval(look,400);
    return watch;
  }
  // 扫荡的状态卡和「连败就停」要用：输了几场、扔了几个球、现在每个球抓到的机会
  function eliteBattleState(options){
    const game=NS?.Game,save=game?.S,adv=save?.adv;
    if(!adv)return {error:'游戏冒险界面尚未就绪'};
    const zone=adv.zone,league=adv.league,roam=Number(options?.roam)||0;
    const chroma=Number(zone?.chroma)||0;
    const throws=zone?.mcap?zoneBalls(zone):chroma?Number(NS.LegendZones?.cxOf?.(zone.id,zone.foe)?.tries)||0:0;
    const state={inBattle:!!(zone||league||adv.battle||adv.pending),zoneId:zone?.id||0,leagueReg:league?.reg||'',chroma,throws,
      busy:!!adv.battle,fights:zone&&!zone.riddle?watchZone(zone).fights:0};
    if(league)state.losses=Math.max(0,(Number(league.tries)||1)-1);
    else if(zone?.elite){
      state.losses=watchZone(zone).losses(throws);
      if(chroma||zone.mcap){state.balls=throws;state.rate=Number(NS.CONFIG?.ELITE?.CHROMA?.CATCH)||0;}
    }else if(zone&&!zone.riddle||roam){
      const foe=roam||Number(zone.foe)||Number(zone.id);
      if(!roam&&options?.captureBerry)ensureCaptureBerry();
      state.foe=foe;
      state.balls=Number(save.legTries?.[foe])||0;
      // 输的场数游戏按章节各记各的，神兽换了章节也要连着算
      state.losses=roam?Object.values(adv.deaths||{}).reduce((sum,n)=>sum+(Number(n)||0),0):watchZone(zone).losses(state.balls);
      if(roam){
        state.total=true;
        state.wins=Number(save.stats?.wins)||0;
        state.rate=Number(game.itemCount?.('master-ball'))>0?1:(Number(NS.CONFIG?.ROAMING?.CATCH)||0)*(game.buffMult?.('capture')||1);
      }else try{state.rate=NS.Adventure.catchProb({mon:{id:foe,shiny:false},level:zone.level});}catch{}
      const berry=game.buff?.('capture');
      if(berry)state.berryMs=Math.max(0,berry.until-game.time());
    }
    return state;
  }
  // 扫荡放弃当前目标时离开它的区域；不是这个目标就不动
  function eliteLeave(options){
    const adv=NS?.Game?.S?.adv,region=String(options?.region||'');
    const leave=region?adv?.league?.reg===region&&NS.Adventure?.leaveLeague
      :Number(adv?.zone?.id)===Number(options?.zoneId)&&NS.Adventure?.leaveZone;
    if(typeof leave!=='function')return {left:false};
    try{
      leave();
      try{NS.App?.refresh?.();}catch{}
      return {left:true};
    }catch{}
    return {left:false};
  }
  const calculationOperations=new Set(['debug-log','status','plan','plan-ten','plan-next','verify-ten','stop','apply','apply-preset','apply-ten','clear-ten','clear-slots','export-schedule','import-schedule','lend','pick-ten']);
  function ugScopeOf(msg){
    const {op}=msg;
    const corePct=[100,75,50,25,0].includes(msg.corePct)?msg.corePct:100;
    const from=[100,150].includes(msg.from)?msg.from:0, pace=['best','fast','limit'].includes(msg.pace)?msg.pace:'best';
    const hours=pace==='limit'?Math.min(24,Math.max(1,Number(msg.hours)||12)):0;
    const picked=['auto','allow','exclude','fill'].includes(msg.deepMode)?msg.deepMode:'exclude';
    // 远古、幽暗的栏位空着，其余栏位就要多跑几轮。要赶时间时也用上，除非玩家选了始终排除
    const deepMode=picked==='fill'&&pace!=='best'?'allow':picked;
    const excludedUids=Array.isArray(msg.excludedUids)?msg.excludedUids.map(String):[];
    const want=[...new Set(Array.isArray(msg.want)?msg.want:[])].filter(key=>typeof key==='string'&&/^(geode:[0-2]|item:[a-z0-9-]+|exp|evo|fossil(:\d+)?|plate|shards|money)$/.test(key)&&!key.endsWith('-berry')).slice(0,3);
    return {deepMode,excludeDeep:deepMode==='exclude',from,pace,hours,want,corePct,
      scanDepth:ugScanDepthOf(msg.scanDepth),capDepth:msg.capDepth===true,lend:msg.lend===true,bans:msg.bans===true,excludedUids,skipTeam:msg.skipTeam===true,useTeam:msg.useTeam===true,
      ten:msg.ten===true||op==='plan-ten'||op==='plan-next'||op==='verify-ten'};
  }
  const operations=new Set(['apply-preset','reports','pokeblock','elite-box','elite-sim-team','elite-rules','elite-apply','elite-restore-bans','elite-restore-team','elite-leave-catch','elite-start-battle','elite-battle-state','spiky-pichu','coyote-status','candy-state','candy-feed','candy-stop','ban-list','ban-open','ban-clear-all','ban-stun-spore','zone-enter']);
  window.addEventListener('message',event=>{
    if(event.source!==window||event.origin!==location.origin)return;
    const {type,id,op,bay,options,enabled,day,calculation}=event.data||{};
    if(type==='spz-mine-resume-settings'){restoreMineTasks(enabled===true);return;}
    if(type==='spz-ch:auto'){ugAutoSet(event.data);return;}
    if(type==='spz-ch:eta-setting'){
      try { setUgReturnTime(enabled === true); } catch {}
      return;
    }
    if(type==='spz-ch:debug'){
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
    if(isCalculation&&typeof id==='string'&&op==='debug-log'){
      let data;
      try{data=ugTraceExport();}catch(error){data={error:'日志整理失败：'+ugErrorText(error)};}
      window.postMessage({type:'spz-ch:d',id,data},location.origin);
      return;
    }
    if((isCalculation&&op!=='status')||op==='apply-preset')ugNote('操作',{op,bay,options,start:event.data.start,runN:event.data.runN,
      ten:event.data.ten,deepMode:event.data.deepMode,lend:event.data.lend,corePct:event.data.corePct,scanDepth:event.data.scanDepth,capDepth:event.data.capDepth,excluded:event.data.excludedUids?.length});
    if(type!=='spz-ch:r'||typeof id!=='string'||(!isCalculation&&!operations.has(op)))return;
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
        window.postMessage({type:'spz-ch:d',id,data},location.origin);
      })();
      return;
    }
    if(op==='elite-box'&&options?.lent===true){
      void eliteBoxWithLent(options).catch(()=>({error:'好友助战数据暂时不可用，请稍后重试。'}))
        .then(data=>window.postMessage({type:'spz-ch:d',id,data},location.origin));
      return;
    }
    if(op==='lend'||options?.lent===true&&['apply','apply-ten','apply-preset'].includes(op)){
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
        window.postMessage({type:'spz-ch:d',id,data},location.origin);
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
      else if(op==='elite-start-battle')data=eliteStartBattle(options);
      else if(op==='elite-battle-state')data=eliteBattleState(options);
      else if(op==='elite-sim-team')data=eliteSimTeam(options);
      else if(op==='elite-rules')data={changed:window.SpiderBattleRules.changed(NS)};
      else if(op==='elite-restore-bans')data=restoreEliteTempBans();
      else if(op==='elite-restore-team')data=restoreOwnTeam(options?.backup);
      else if(op==='elite-leave-catch')data=eliteLeave(options);
      else if(op==='zone-enter')data=zoneEnter(options);
      else if(op==='spiky-pichu')data={...spikyPichu(),tower:window.SpiderTowerEggs.read(NS),server:window.SpiderTowerEggs.byServer(NS)};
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
      else if(isCalculation){
        mineMonitoringActive=true;
        calculationActive=true;
        monitor();
        if(op==='stop' && (typeof event.data.ten!=='boolean' || (ugJob && !!ugJob.ten===event.data.ten))){
          if(ugAuto.on&&ugJob?.auto)ugAutoStop('您停止了计算');
          if(ugJob)ugJob.stop=true;
          ugSbStopped=true;
          rememberMine('mine',null);
        }
        const scope=ugScopeOf(event.data);
        let blocked='';
        if(['plan','plan-ten','plan-next','verify-ten'].includes(op)){
          if(ugJob && !!ugJob.ten!==scope.ten)blocked='另一项排班正在计算，请等它结束后再开始。';
          else if(ugChecking)blocked='正在核对好友助战，请稍候。';
          else if(ugOpen()){
            if(op==='verify-ten')void verifyTenTrip(scope);
            else if(op==='plan-next'){
              if(ugNextDay(ugState()))void startSearch('plan',scope,true,false,true);
              else blocked='今天的次数用完后才能提前排班。';
            }
            else void startSearch(op==='plan-ten'?'plan':op,scope,op==='plan-ten');
          }
        }
        // 玩家在菜单里选了哪个方案：记在方案里，刷新后和全自动都照它来
        if(op==='pick-ten'){
          const schedules=ugResults.ten?.plan?.schedules, index=Number(options?.scenario);
          if(schedules?.scenarios?.[index]){schedules.picked=index;ugSavePlan(owner,ugResults.ten);}
        }
        const clearing=op==='clear-ten'||op==='clear-slots';
        const clearBlocked=clearing&&ugJob&&!!ugJob.ten===(op==='clear-ten');
        if(clearing&&!clearBlocked)clearSavedSchedule(op==='clear-ten');
        if(op==='export-schedule'){
          data=exportSavedSchedule(options?.ten===true);
          window.postMessage({type:'spz-ch:d',id,data},location.origin);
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
          window.postMessage({type:'spz-ch:d',id,data},location.origin);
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
          notice=ok?ugApplied(bay)
            :'无法应用，请刷新计划并检查栏位与精灵状态。';
        }
        // 正在算时面板问得勤，只回进度，省得每次都把整份排班重写一遍
        data=options?.brief&&ugJob&&!!ugJob.ten===scope.ten?{brief:true,progress:ugProgress(ugJob),leftMs:ugLeftMs(ugJob),ordering:!!ugJob.order,routeDone:ugJob.order?.n||0,routeTotal:Math.max(5,ugJob.order?.of||0),recovering:!!ugJob.reopening,startedAt:ugJob.startedAt,workers:ugJob.workers||0,lending:!!ugJob.lending}
          :snapshot(typeof day==='string'?day:'',scope);
        if(blocked)data.notice=blocked;
        if(clearing)data.notice=clearBlocked?'请先停止当前排班计算，再清空保存方案。':'';
      }
      else if(op==='apply-preset'){
        const allowed=Number.isInteger(bay)&&bay>=0&&bay<12&&NS.TabLock?.mine?.()!==false;
        const ok=allowed&&ugApplyPreset(bay,options?.uids,options?.start,options);
        data={ok,notice:ok?ugApplied(bay):'无法应用。请检查趟次、主题、起始层、栏位和精灵状态。'};
      }
    }catch{
      const error=op==='elite-apply'?'游戏队伍接口暂不可用，请刷新后重新模拟。':
        op==='pokeblock'?'宝可方块数据暂不可用。':'地下通道数据暂时不可用，请打开游戏内地下通道后重试。';
      data={error};
    }
    window.postMessage({type:'spz-ch:d',id,data},location.origin);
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
    // 主线没打完时，满级不是 100
    const cap=m=>Number(G.capFor?.(m))||100,top=cap(mon);
    if(Number(mon.level)>=top)return {ms:0,max:true};
    if(typeof G.candyXp!=='function'||typeof G.xpForNext!=='function')return null;
    const famId=typeof G.candyFamily==='function'?G.candyFamily(mon.id):mon.id;
    const col=typeof G.collection==='function'?G.collection(mon.reg):(G.S?.mons||[]);
    const shinyMult=Number(P.SHINY_CANDY_MULT)||10;
    const tickMs=(Number(P.CANDY_MIN)||5)*60000;
    // 同家族同地区寄放的都算进来，异色顶好几只，再乘上辅助位给的经验加成。辅助位和百变怪那个位置上的不拿经验
    const share=m=>(m.shiny?shinyMult:1)*(1+(Number(G.supportXp?.(m))||0));
    let totalVo=0;
    for(const s of allSlots){
      const m=s?.mon;
      if(!m||s.sup)continue;
      const fId=typeof G.candyFamily==='function'?G.candyFamily(m.id):m.id;
      // 哪几个地区算一起由游戏定，一般都算在一起
      if(fId===famId&&(m.reg===mon.reg||Array.isArray(col)&&col.some(x=>x?.uid===m.uid)))totalVo+=share(m);
    }
    if(totalVo<=0)totalVo=share(mon);

    // 逐轮模拟（每 5 分钟一轮）：candyXp 随当前等级动态增长，且同家族其他成员先满级后剩余成员平分比例自动提升
    const members=[];
    let target=null;
    for(const m of (Array.isArray(col)?col:[])){
      if(!m||Number(m.level)>=cap(m))continue;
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
    while(target.lv<top&&ticks<MAX_TICKS){
      const active=members.filter(m=>m.lv<top);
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
        while(m.lv<top){
          const need=Number(G.xpForNext(m.lv,m.mon))||0;
          if(need<=0||m.xp<need)break;
          m.xp-=need;
          m.lv++;
        }
      }
    }
    if(target.lv<top)return null;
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
          const info=uid&&!slot.sup?calcPenMonEta(slot,slots):null;
          if(info)penEtaSnapshot.set(String(uid),{end:now+info.ms,max:info.max});
        }
      }
      for(const card of res.querySelectorAll('.pen-guest[data-uid]')){
        const name=card.querySelector('.pen-name');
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
