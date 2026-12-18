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
    for(const s of save?.under?.slots||[])for(const m of s?.mons||[])add(m);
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
  const PC_FILTER_MODES=new Set(['rank5-no-block','shiny-mega','ranked-under-100','has-nature','rankable','ranked-no-nature','ignore-max-lv','unfav-only']);
  let lastPcCountsSig='', lastPcCounts=null;
  let lastOpenedMonUid='';
  function installPcGridFilter(api){
    if(api?.UI&&typeof api.UI.monDetail==='function'){
      const origDetail=api.UI.monDetail;
      api.UI.monDetail=function(uid){
        const resolvedUid=typeof uid==='string'?uid:(uid&&typeof uid.uid==='string'?uid.uid:'');
        if(resolvedUid)lastOpenedMonUid=resolvedUid;
        return origDetail.apply(this,arguments);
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
        indices=[];
        filterActive=Array.isArray(rows)&&(PC_FILTER_MODES.has(mode)||(isPen&&mode==='shiny-dup-family'));
        if(Array.isArray(rows)){
          const game=api.Game;
          const megaSet=getMegaFamilySet(api);
          const maxLv=Number(api?.CONFIG?.LEVEL_MAX)||100;
          const counts={'rank5-no-block':0,'shiny-mega':0,'ranked-under-100':0,'has-nature':0,'rankable':0,'ranked-no-nature':0,'ignore-max-lv':0,'unfav-only':0};
          for(const row of rows){
            const mon=row&&row.m;
            if(!mon)continue;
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
        if(!filterActive)return set.apply(grid,arguments);
        const game=api.Game;
        const megaSet=mode==='shiny-mega'?getMegaFamilySet(api):null;
        const dupFamilies=isPen&&mode==='shiny-dup-family'?getShinyDupFamilySet(api):null;
        let monIndex=0;
        const filtered=[];
        rows.forEach(row=>{
          const mon=row&&row.m;
          if(!mon)return;
          const idx=monIndex++;
          let match=false;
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
          if(match){indices.push(idx);filtered.push(row);}
        });
        const args=lastArgs.slice();
        args[0]=filtered;
        return set.apply(grid,args);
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
  const UGC = () => NS.CONFIG?.UNDERGROUND;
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
  const ugStarts = (st) => [1, ...(st.C.START_FLOORS || []).filter((f) => st.best >= f)];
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
  const ugCandy = () => new Set((Array.isArray(NS.Game.S.candy?.run?.mons) ? NS.Game.S.candy.run.mons : []).map((m) => m?.src));
  const ugCanGo = (ps) => ps.every((p, i) => !NS.Game.holdsOne(ps.slice(0, i).map((q) => q.mon.uid), p.mon));
  const ugTeamKey = (bay) => `under:${bay}`;
  // A bay's team as the save holds it, read only
  const ugTeamOf = (bay) => { const team = NS.Game.S.eventTeams?.[ugTeamKey(bay)]; return Array.isArray(team) ? team : []; };
  // The start floor the game sends a bay from: the screen's pick for it, as saved, while still open to you
  function ugFromOf(st, bay) {
    let from = 1;
    try { from = +JSON.parse(localStorage.getItem('pc-ug-from'))?.[bay] || 1; } catch {}
    return ugStarts(st).includes(from) ? from : 1;
  }
  const ugFromWant = new Map();
  // Picks a bay's start floor through the screen's own picker, which saves it and draws the screen again (a floor it
  // does not offer is left); false while the screen is not on the page
  function ugPickFrom(st, bay, start) {
    const pick = document.querySelector(`#ug-root select[data-ug-from="${bay}"]`);
    if (!pick) return false;
    if (ugFromOf(st, bay) !== start && [...pick.options].some((o) => +o.value === start)) {
      pick.value = String(start);
      pick.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  }
  const monInfo=mon=>({name:NS.Game.DEX?.[mon.id]?.name||'#'+mon.id,shiny:!!(mon.shiny??mon.s),level:mon.level,rank:mon.rank||0});
  const nativeReady=()=>!!NS?.Game?.S?.trainer;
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
    if (!ugEtaEnabled && !ugFromWant.size) return;
    const root = document.getElementById('ug-root');
    const st = root && ugState();
    if (!st) return;
    const bays = ugBays(st);
    const activeButtons = new Set();
    const runN = Number.isInteger(st.U.n) ? st.U.n : 0;
    const now = NS.Game.time();
    for (const { bay, slot, next } of bays) {
      const pending = ugFromWant.get(bay);
      const currentIds = ugTeamOf(bay);
      const sameTeam = entry => entry.uids.length === currentIds.length &&
        entry.uids.every((uid, index) => uid === currentIds[index]);
      if (pending) {
        if (slot || !sameTeam(pending) || pending.trainer !== trainerKey() ||
            pending.runN !== runN || next !== pending.theme || ugPickFrom(st, bay, pending.start)) ugFromWant.delete(bay);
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
    if (!ugEtaEnabled && ugFromWant.size) {
      try { ugNativeReturnTimes(); } catch {}
    }
  }, 1500);

  function todayRaidShinies(){
    const raids=NS.Raids;
    if(!raids?.ready())return {error:'等待读取游戏的每日团体战名单'};
    const day=raids.dateKey();
    const mons=raids.REGIONS().flatMap(({key})=>{
      const boss=raids.bossOn(key,day);
      if(!boss)return [];
      const name=monInfo({id:raids.formOf(boss,key,day)}).name;
      return [{key,name}];
    });
    return {day,mons};
  }
  function pokeblockRead(options){
    const model=pokeblockModel,game=NS.Game,save=game.S;
    const owned=[...(save.mons||[]),...(save.pension?.mons||[]).map(entry=>entry.mon),
      ...(save.under?.slots||[]).flatMap(entry=>entry?.mons||[])].filter(mon=>typeof mon?.uid==='string');
    const monName=mon=>({...monInfo(mon),uid:mon.uid,id:mon.id});
    const input={trainer:save.trainer,items:save.items,tower:save.tower,roll:(...args)=>game.fixedRoll(...args)};
    if(options?.op==='roster'){
      let openMonUid='';
      const modal=document.querySelector('#modal-root .dexcard-modal');
      if(modal){
        if(lastOpenedMonUid&&owned.some(m=>m.uid===lastOpenedMonUid)){
          openMonUid=lastOpenedMonUid;
        }else{
          const headText=modal.querySelector('.dc-head')?.textContent||'';
          const noMatch=/No\.?\s*(\d+)/i.exec(headText);
          const dexNo=noMatch?Number(noMatch[1]):0;
          const isShiny=!!modal.querySelector('.dc-head .shiny-mk, .dc-head .shiny-ico');
          const modalText=modal.textContent||'';
          const lvMatch=/(?:Lv\.?|Nv\.?|等级)\s*(\d+)/i.exec(modalText);
          const lv=lvMatch?Number(lvMatch[1]):0;
          const isMegaModal=/超级|Mega|Méga|原始|Primal|Primo/i.test(modalText);
          const imgSrc=modal.querySelector('img[src*="/pokemon/"]')?.getAttribute('src')||'';
          const formMatch=/\/pokemon\/(?:shiny\/)?(\d+)\./i.exec(imgSrc);
          const formId=formMatch?Number(formMatch[1]):0;
          const isMonMega=m=>Number(m.id)>=70000||!!NS.FORMS?.isMega?.(m.id);
          if(formId>0||dexNo>0){
            const byForm=formId>0?owned.filter(m=>Number(m.id)===formId):[];
            const byDex=dexNo>0?owned.filter(m=>Number(m.id)===dexNo||Number(NS.FORMS?.baseOf?.(m.id))===dexNo):[];
            const pickBest=pool=>pool.find(m=>!!m.shiny===isShiny&&(!lv||Number(m.level)===lv))
              ||pool.find(m=>!!m.shiny===isShiny)
              ||pool[0];
            const byMega=byDex.filter(m=>isMonMega(m)===isMegaModal);
            const hit=pickBest(byForm)||pickBest(byMega)||pickBest(byDex);
            if(hit)openMonUid=hit.uid;
          }
        }
      }
      return {
        mons:owned.map(mon=>({...monName(mon),tasteRevision:JSON.stringify([mon.td,mon.taste])})),inventory:model.inventory(input),stats:model.ORDER.map(key=>model.META[key]),
        openMonUid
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
  function eliteBox(options){
    const game=NS?.Game,save=game?.S;
    if(!Array.isArray(save?.mons)||!game.DEX)return {error:'等待游戏载入仓库。'};
    const regions=['kanto','johto','hoenn','sinnoh','unova','kalos'];
    const bonus=Object.fromEntries(regions.map(region=>[region,Number(game.shinyDex?.(region)?.bonus)||0]));
    const includeMining=!!options?.includeMining;
    const seenUids=new Set();
    const pool=[];
    for(const mon of save.mons){
      if(!mon||!Number.isInteger(mon.id)||!game.DEX[mon.id])continue;
      if(mon.uid)seenUids.add(mon.uid);
      pool.push({mon,mining:false});
    }
    if(includeMining){
      for(const slot of save.under?.slots||[]){
        for(const mon of slot?.mons||[]){
          if(!mon||!Number.isInteger(mon.id)||!game.DEX[mon.id])continue;
          if(mon.uid&&seenUids.has(mon.uid))continue;
          if(mon.uid)seenUids.add(mon.uid);
          pool.push({mon,mining:true});
        }
      }
    }
    const roster=pool.map(({mon,mining})=>({mon,id:mon.id,mining}));
    const mons=roster.map(({mon,id,mining})=>({
      id,level:mon.level,rank:Number(game.rankOf?.(mon)??mon.rank)||0,shiny:!!mon.shiny,mining,
      taste:mon.taste?{h:mon.taste.h,up:mon.taste.up,n:mon.taste.n}:null
    }));
    const rosterId=crypto.randomUUID();
    eliteRoster={rosterId,trainer:trainerKey(),entries:roster.map(({mon,id,mining})=>({uid:mon.uid,from:mon.id,id,mining,name:game.DEX[id]?.name||'#'+id}))};
    const choices=roster.map(({mon,id,mining})=>({key:mon.uid,name:game.DEX[id].name||'#'+id,mining}));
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
      const allZones=[...(NS.LegendZones?.ZONES||[]),...(NS.LegendZones?.ROAM_ZONES||[]),...(NS.LegendZones?.MEGA_ZONES||[])];
      for(const z of allZones){
        const zid=Number(z?.id);
        if(!zid)continue;
        const foe=Number(NS.LegendZones?.eliteFoe?.(z)||z.foe||zid);
        const stage=Number(NS.LegendZones?.chromaStage?.(zid))||0;
        const hasShiny=stage>=3||!!save.dex?.[foe]?.shiny||ownedShiny.has(foe);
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
      const regs=(NS.CONFIG?.REGIONS||[]).map(r=>r.key);
      for(const reg of regs){
        if(NS.LegendZones?.leagueOpen?!!NS.LegendZones.leagueOpen(reg):true)openLeague[reg]=true;
      }
    }catch{}
    return {mons,bonus,rosterId,choices,daily:{candy,bloc},cleared:{elite:clearedElite,league:clearedLeague,shinyCaught,openElite,openChroma,chromaStage,normalState,isRoam,openLeague}};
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
    const miningNames=[];
    for(const slot of slots){
      const entry=Number.isInteger(slot?.index)?eliteRoster.entries[slot.index]:null;
      if(entry?.mining)miningNames.push((slot.shiny?'异色 ':'')+(entry.name||'#'+slot.id));
    }
    if(miningNames.length){
      return {error:'推荐阵容包含正在挖矿的宝可梦（'+miningNames.join('、')+'），请先从矿洞领回后再一键应用。'};
    }
    const team=[];
    for(const slot of slots){
      const entry=Number.isInteger(slot?.index)?eliteRoster.entries[slot.index]:null;
      const uid=entry?.uid;
      const mon=uid&&save.mons.find(item=>item.uid===uid);
      if(!mon||entry.id!==slot.id||mon.id!==entry.from||!!mon.shiny!==slot.shiny||team.includes(uid)){
        return {error:'推荐的宝可梦已发生变动，请重新模拟。'};
      }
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
  function spikyPichu(){
    const game=NS.Game,save=game.S,config=NS.CONFIG?.PENSION?.SPIKY_PICHU;
    if(!config||typeof game.pensionLayers!=='function'||typeof game.pensionHasDitto!=='function'){
      return {error:'当前游戏版本无法读取刺刺耳皮丘规则。'};
    }
    const pension=save.pension;
    const eggs=Array.isArray(pension?.eggs)?pension.eggs:[];
    const matches=eggs.flatMap((egg,index)=>egg.id===config.form?[{position:index+1,hatchAt:egg.hatchAt}]:[]);
    const result={matches,total:eggs.length,owned:!!game.owns?.(config.form)};
    if(!pension||!game.pensionHasDitto())return {...result,reason:'将百变怪和皮卡丘放入后开始预测'};
    if(pension.wait?.length)return {...result,reason:'培育屋有排队待入栏的蛋，入栏后再预测后续产蛋。'};
    const parents=game.pensionLayers();
    if(!parents.some(({mon})=>config.parents.includes(mon.id)))return {...result,reason:'当前可产蛋成员中没有皮卡丘或雷丘。'};
    const seed=Number.isFinite(pension.laid)?pension.laid:(Number(save.stats?.hatched)||0)+eggs.length;
    if(!Number.isSafeInteger(seed)||seed<0||typeof game.fixedRoll!=='function')return {...result,reason:'暂未读到可靠的累计产蛋序号。'};
    const limit=10000;
    for(let offset=0;offset<limit;offset++){
      const number=seed+offset;
      const {mon}=parents[Math.floor(game.fixedRoll('egg',number,1)*parents.length)];
      if(config.parents.includes(mon.id)&&(NS.FORMS?.eggOf?.(mon.id)??config.egg)===config.egg&&
        game.fixedRoll('egg',number,2)<config.rate){
        return {...result,next:offset+1,pikachuOnly:parents.every(({mon:parent})=>parent.id===25)};
      }
    }
    return {...result,reason:'未来 '+limit+' 颗未找到刺刺耳皮丘蛋。'};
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
  async function candyFeed(options){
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
      const expTarget=Number.isInteger(requestedTarget)&&requestedTarget>=mon.level&&requestedTarget<=100
        ?requestedTarget:Math.max(mon.level,100-counts['rare-candy']);
      let used=0;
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
              if(key!=='rare-candy'&&live.level>=expTarget){n=counts[key];break;}
              if(key==='rare-candy'&&live.level<expTarget)throw new Error('实际升级低于方案预期，神奇糖果暂不使用，请重新计算。');
              const before=game.itemCount(key);
              attempted=true;
              const outcome=game.useItem(uid,key);
              const after=game.itemCount(key);
              if(after<before){result.used[key]=(result.used[key]||0)+(before-after);used+=before-after;}
              if(!outcome||after!==before-1)throw new Error('游戏未确认正常喂食，已停止。');
            }
          }finally{
            if(batchSave){
              game.holdSave(false);
              if(attempted)game.save();
            }
          }
          if(attempted)await new Promise(resolve=>setTimeout(resolve,0));
        }
      }
    }catch(error){
      result.error=String(error?.message||error);
    }finally{
      try{result.level=game?.getMon?.(String(options?.uid||''))?.level??null;}catch{}
      candyFeedBusy=false;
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
    for(const s of save.under?.slots||[])for(const m of s?.mons||[])push(m,'mining');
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
    for(const s of save?.under?.slots||[])for(const m of s?.mons||[])push(m);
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
  function ugApplyPreset(bay,uids,start,expected){
    const G=NS.Game, st=ugState();
    if(!st||!Array.isArray(uids)||uids.length!==3)return false;
    const b=ugBays(st).find(y=>y.bay===bay);
    if(!Number.isInteger(expected?.runN)||typeof expected.theme!=='string')return false;
    {
      const runN=Number.isInteger(st.U.n)&&st.U.n>=0?st.U.n:0;
      if(runN!==expected.runN||b?.slot||b?.next!==expected.theme||!ugStarts(st).includes(Number(start)))return false;
    }
    const candy=ugCandy();
    const mons=uids.map(u=>G.getMon(u));
    const effStart=ugStarts(st).includes(Number(start))?Number(start):1;
    if(!b||(b.slot&&!b.prog?.done)||mons.some(m=>!m||st.used[m.uid]||candy.has(m.uid)))return false;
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
    ugFromWant.delete(bay);
    if(!ugPickFrom(st,bay,effStart)&&ugFromOf(st,bay)!==effStart)ugFromWant.set(bay,applied);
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
      if(mode==='legend_normal'){
        const zid=Number(options?.zoneId);
        const z=NS.LegendZones?.get?.(zid);
        if(!z)return {error:'找不到目标传说神兽'};
        const st=String(NS.LegendZones?.state?.(z)||'locked');
        if(st==='done')return {caught:true};
        if(st!=='open')return {error:st==='sealed'?'该神兽需先解谜开门':(st==='closed'||st==='wait')?'该神兽当前时段/天气未开放':'该神兽尚未解锁'};
        adv.goZone(zid,0);
        try{NS.App?.show?.('adventure');}catch{}
        return {started:true};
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
        if(tier<=5&&NS.LegendZones?.eliteCan&&!NS.LegendZones.eliteCan(zid,tier))return {error:'该首领档位尚未开放'};
        if(tier===6&&NS.LegendZones?.chromaStage){
          const liveStage=Number(NS.LegendZones.chromaStage(zid))||0;
          if(liveStage<1)return {error:'该首领异色挑战尚未开放'};
          if(options?.allowCatch===false&&liveStage!==1)return {error:'已关闭捕捉异色，跳过异色捕捉阶段'};
          if(liveStage>=3)return {error:'该首领异色已捕获'};
        }
        adv.goZone(zid,tier);
        try{NS.App?.show?.('adventure');}catch{}
        return {started:true};
      }
      if(mode==='league_elite'){
        const region=String(options?.region||''), tier=Math.max(1,Math.floor(Number(options?.tier)||1));
        if(!region)return {error:'缺少联盟地区'};
        if(NS.LegendZones?.leagueCan&&!NS.LegendZones.leagueCan(region,tier))return {error:'该联盟档位尚未开放'};
        adv.goLeague(region,tier);
        try{NS.App?.show?.('adventure');}catch{}
        return {started:true};
      }
      return {error:'该模式不支持一键出发'};
    }catch(e){
      return {error:'启动挑战失败：'+String(e?.message||e)};
    }
  }
  function eliteBattleState(){
    const adv=NS?.Game?.S?.adv;
    if(!adv)return {inBattle:false};
    const active=!!(adv.zone||adv.league||adv.battle||adv.pending);
    return {inBattle:active,zoneId:adv.zone?.id||0,leagueReg:adv.league?.reg||''};
  }
  function eliteLeaveChromaCatch(){
    const adv=NS?.Game?.S?.adv;
    if(!adv?.zone||Number(adv.zone.chroma)!==2)return {left:false};
    try{
      if(typeof NS.Adventure?.leaveZone==='function'){
        NS.Adventure.leaveZone();
        try{NS.App?.refresh?.();}catch{}
        return {left:true};
      }
    }catch{}
    return {left:false};
  }
  const operations=new Set(['apply-preset','raid-shinies','pokeblock','elite-box','elite-apply','elite-restore-bans','elite-leave-catch','elite-start-battle','elite-battle-state','spiky-pichu','coyote-status','candy-state','candy-feed','candy-stop','ban-list','ban-open','ban-clear-all','ban-stun-spore','craft-rank-check','eat-berry','zone-enter']);
  window.addEventListener('message',event=>{
    if(event.source!==window||event.origin!==location.origin)return;
    const {type,id,op,bay,options,enabled}=event.data||{};
    if(type==='pc-ch:eta-setting'){
      try { setUgReturnTime(enabled === true); } catch {}
      return;
    }
    if(type!=='pc-ch:r' || typeof id!=='string'||!operations.has(op))return;
    if(op==='candy-feed'||op==='elite-apply'){
      (async()=>{
        let data;
        try{
          if(!nativeReady())data={error:'暂未读到游戏运行数据，请刷新游戏页。'};
          else data=op==='candy-feed'?await candyFeed(options):await applyEliteTeam(options);
        }catch{
          data={error:op==='elite-apply'?'游戏队伍接口暂不可用，请刷新后重新模拟。':'喂糖失败，请刷新重试。'};
        }
        window.postMessage({type:'pc-ch:d',id,data},location.origin);
      })();
      return;
    }
    let data;
    try{
      if(op==='elite-box')data=eliteBox(options);
      else if(op==='candy-stop'){candyFeedCancelled=true;data={cancelled:true};}
      else if(!nativeReady())data={error:'暂未读到游戏运行数据，请刷新游戏页。'};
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
      else if(op==='elite-leave-catch')data=eliteLeaveChromaCatch();
      else if(op==='zone-enter')data=zoneEnter(options);
      else if(op==='spiky-pichu')data=spikyPichu();
      else if(op==='coyote-status'){
        watchWildCaptures();
        data={...coyoteStatus(),wildFailures:[...wildFailures]};
      }
      else if(op==='raid-shinies')data=todayRaidShinies();
      else if(op==='pokeblock')data=pokeblockRead(options);
      else if(op==='apply-preset'){
        const allowed=Number.isInteger(bay)&&bay>=0&&bay<12&&NS.TabLock?.mine?.()!==false;
        const ok=allowed&&ugApplyPreset(bay,options?.uids,options?.start,options);
        data={ok,notice:ok?'已应用队伍与起始层，出发仍由你确认。':'无法应用。请检查趟次、主题、起始层、栏位和精灵状态。'};
      }
    }catch{
      const error=op==='elite-apply'?'游戏队伍接口暂不可用，请刷新后重新模拟。':
        op==='raid-shinies'?'团体战名单暂不可用':op==='pokeblock'?'宝可方块数据暂不可用。':'地下通道数据暂时不可用，请打开游戏内地下通道后重试。';
      data={error};
    }
    window.postMessage({type:'pc-ch:d',id,data},location.origin);
  });

  // ---- 培育屋「寄放中」满级经验时间显示（严格按游戏原版 pensionTick / feedFamily 规则推算） ----
  let penEtaObserver=null, penEtaEl=null, penEtaApplying=false;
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
    if(Number(mon.level)>=100)return {text:'已满级',max:true};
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
    return {text:formatPenEta(totalMs),max:false};
  }
  function updatePenXpEta(){
    const on=document.documentElement.dataset.spiderPenXpEta==='1';
    const resEl=document.getElementById('pen-res');
    if(!resEl)return;
    penEtaApplying=true;
    try{
      if(!on||!nativeReady()){
        for(const tag of resEl.querySelectorAll('.spider-pen-eta'))tag.remove();
        return;
      }
      const slots=Array.isArray(NS.Game?.S?.pension?.mons)?NS.Game.S.pension.mons:[];
      const byUid=new Map();
      for(const s of slots)if(s?.mon?.uid)byUid.set(String(s.mon.uid),s);
      for(const card of resEl.querySelectorAll('.pen-res[data-uid]')){
        const uid=String(card.dataset.uid||'');
        const slot=byUid.get(uid);
        const nameEl=card.querySelector('.meta > b');
        if(!nameEl)continue;
        const info=slot?calcPenMonEta(slot,slots):null;
        let tag=nameEl.querySelector('.spider-pen-eta');
        if(!info){
          if(tag)tag.remove();
          continue;
        }
        if(!tag){
          tag=document.createElement('span');
          tag.className='spider-pen-eta'+(info.max?' is-max':'');
          tag.textContent=info.text;
          nameEl.appendChild(tag);
        }else{
          const cls='spider-pen-eta'+(info.max?' is-max':'');
          if(tag.className!==cls)tag.className=cls;
          if(tag.textContent!==info.text)tag.textContent=info.text;
        }
      }
    }catch{}finally{
      penEtaObserver?.takeRecords?.();
      penEtaApplying=false;
    }
  }
  function ensurePenEtaObserver(){
    const resEl=document.getElementById('pen-res');
    if(resEl===penEtaEl&&penEtaObserver)return;
    if(penEtaObserver){penEtaObserver.disconnect();penEtaObserver=null;}
    penEtaEl=resEl;
    if(!resEl)return;
    penEtaObserver=new MutationObserver(()=>{
      if(penEtaApplying)return;
      updatePenXpEta();
    });
    penEtaObserver.observe(resEl,{childList:true,subtree:true});
    updatePenXpEta();
  }
  window.addEventListener('spider-pen-eta-toggle',()=>updatePenXpEta());
  setInterval(()=>{try{ensurePenEtaObserver();updatePenXpEta();}catch{}},2500);
})();


