/* 糖果工厂与方块首领的只读配队器。战斗计算调用此版本游戏在沙盒中的规则。 */
((box)=>{
 'use strict';
 const average=a=>a.reduce((s,v)=>s+v,0)/Math.max(1,a.length);
 const quantile=(a,p)=>a.slice().sort((x,y)=>x-y)[Math.floor((a.length-1)*p)];
 const summary=m=>({id:m.id,uid:m.uid,level:m.level,rank:m.rank||0,shiny:!!m.shiny});
 function rng(seed){let x=seed>>>0;return ()=>{x=(Math.imul(x,1664525)+1013904223)>>>0;return x/4294967296;};}
 function hash(s){let h=2718281828;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);return h>>>0;}
 function create(booted,B,T){
   const ns=booted.ns,G=ns.Game,A=ns.Adventure,C=ns.CONFIG,F=ns.CandyRun,L=ns.BlocBoss;
   const checked=io=>{if(io.cancelled?.())throw Error('已取消计算。');};
   const settings=a=>['quick','deep'].includes(a.mode)?a.mode:'standard';
   const tags=ms=>JSON.stringify(ms.map(m=>m.uid));
   function read(a,boss){
     const mod=boss?L:F,size=boss?C.BLOC_BOSS.TEAM:C.CANDY_RUN.TEAM;
     const skipped=new Set((a.exclude||[]).map(String));
     const members=G.allMons().filter(m=>m&&mod.allowed(m)&&!skipped.has(String(m.uid)));
     const pool=new Map(members.map(m=>[String(m.uid),m]));
     const canAdd=(list,m)=>!!m&&list.length<size&&list.every(y=>y.uid!==m.uid&&G.beingOf(y)!==G.beingOf(m)&&!G.teamApart(y,m));
     function use(candidates){
       const team=[];
       for(const x of candidates){
         const m=pool.get(String(x?.uid??x));
         if(canAdd(team,m))team.push(m);if(team.length===size)break;
       }
       return team;
     }
     const current=use(G.S.eventTeams?.[mod.TEAM_KEY]||[]);
     if(!mod.unlocked())throw Error(boss?'通关合众联盟后开放方块首领。':'通关丰缘联盟后开放糖果工厂。');
     if(!pool.size)throw Error('没有符合条件的成员，请核对地区、保留名单和派出状态。');
     return {current,members,pool,size,canAdd,use};
   }
   function metadata(){
     return G.sandbox(JSON.parse(booted.getSnap()),()=>{
       const candy=F.state(),bloc=L.state();
       return {day:F.dayKey(),candy:{open:F.unlocked(),size:C.CANDY_RUN.TEAM,types:F.TYPES,limit:F.perDay?.()||1,played:candy.played===F.dayKey()&&(candy.runs??1)>=(F.perDay?.()||1),
         type:candy.run?.type||(candy.last?.day===F.dayKey()?candy.last.type:null)},
         boss:{open:L.unlocked(),size:C.BLOC_BOSS.TEAM,bosses:C.BLOC_BOSS.BOSSES,tastes:[...L.TASTE_KEYS,L.MULTI?.()||'all'],
           limit:L.perDay?.()||1,played:bloc.played===L.dayKey()&&(bloc.runs??1)>=(L.perDay?.()||1),last:bloc.last?.day===L.dayKey()?{id:bloc.last.boss,taste:bloc.last.taste}:null}};
     });
   }
   // 工厂先用当天属性的最终形态找候选。除了平均克制，也尝试耐久、各层覆盖和当前编队。
   async function factory(a,io={}){
     const {members,size,use,current,canAdd}=read(a,false);
     const day=F.dayKey(),type=a.type,mode=settings(a);
     if(!F.TYPES.includes(type))throw Error('请先选择游戏里显示的工厂属性。');
     const foes=F.poolOf(type);
     if(!foes.length)throw Error('尚未读到该属性的对手。');
     const [main,sub,rounds,keep,extra,verify]=mode==='deep'?[10,43,4,6,12,40]:mode==='quick'?[5,7,2,3,3,8]:[8,19,3,4,6,16];
     const retest=mode==='deep'?18:0;
     const rand=rng(hash('factory|'+type+'|'+day)),tasks=new Map(),teams=new Map();
     let used=0;
     const budget=(main+sub+retest)*rounds+(keep+1)*extra+verify*3;
     const trialKey=(phase,i)=>hash(['factory46',day,type,phase,i].join('|'));
     async function run(list,from,to,phase,label){
       checked(io);const specs=[],keys=[];
       for(const t of list){
         for(let i=from;i<to;i++){
           const k=t.key+'|'+phase+'|'+i;
           if(tasks.has(k))continue;
           tasks.set(k,null);keys.push(k);
           specs.push({activity:'factory',uids:t.ms.map(m=>m.uid),day,type,from:1,seed:trialKey(phase,i)});
         }
       }
       if(!specs.length)return;
       const emit=n=>io.progress?.({stage:label,used:used+n,budget,parallel:io.parallel||1});
       let values=io.distribute?await io.distribute(specs,emit):null;
       if(!values){
         values=[];
         for(const spec of specs){
           checked(io);values.push(B.candyReplay(spec));emit(values.length);
           if(io.pause)await io.pause();
         }
       }
       checked(io);
       if(values.length!==keys.length)throw Error('工厂计算未完整返回。');
       values.forEach((v,i)=>{
         if(!Number.isInteger(v?.floors)||v.floors<0)throw Error('工厂层数计算异常。');
         tasks.set(keys[i],v);
       });
       used+=values.length;
     }
     const results=(t,phase,n)=>Array.from({length:n},(_,i)=>tasks.get(t.key+'|'+phase+'|'+i));
     const stats=xs=>{
       const floors=xs.map(x=>x.floors),items=[...new Set(xs.flatMap(x=>Object.keys(x.got)))];
       const loot=Object.fromEntries(items.map(k=>[k,average(xs.map(x=>x.got[k]||0))]));
       const avg=average(floors),p20=quantile(floors,.2);
       return {n:floors.length,floors,mean:avg,p20,p80:quantile(floors,.8),min:Math.min(...floors),max:Math.max(...floors),loot,
         score:mode==='deep'?(.7*avg+.12*p20+.18*average(floors.map(z=>Math.floor(z/5)*5))+.01*(loot['exp-candy-big']||0)):(.82*avg+.18*p20+.008*(loot['exp-candy-big']||0)+.003*(loot['exp-candy-xl']||0))};
     };
     const rate=(list,n)=>{
       for(const r of list)r.training=stats(results(r,'search',n));
       return list.slice().sort((a,b)=>b.training.score-a.training.score);
     };
     const keepTeam=(ms,label)=>{
       if(!ms.length)return null;
       const canon=use(ms);
       if(canon.length!==ms.length)return null;
       const key=tags(ms);
       if(!teams.has(key))teams.set(key,{ms,key,label});
       return teams.get(key);
     };
     const base=use(T.candyTeam(type,a.exclude||[]).team),anchor=keepTeam(base,'基础克制');
     const now=keepTeam(current,'已有编队');
     const features=members.map(m=>{
       const st=G.statsOf(m,true);
       const defense=Math.sqrt(Math.max(1,st.hp)*Math.sqrt(st.def*st.spd)),power=defense*Math.max(st.atk,st.spa);
       const hit=foes.map(f=>Math.max(.01,A.counterParts(m,{id:f.id,level:100,rank:3,boss:false},100).value));
       const weakest=quantile(hit,.20),strong=quantile(hit,.80);
       return {m,power,defense,hit,geo:average(hit.map(x=>Math.log1p(x))),weakest,strong};
     });
     const targetN=use(members).length;
     const ordered=fn=>features.slice().sort((x,y)=>fn(y)-fn(x));
     const pick=fn=>use(ordered(fn).map(z=>z.m));
     const pool=features.length;
     function makeGroup(w){
       const team=[],cover=foes.map(()=>0),max=foes.map((f,i)=>Math.max(...features.map(x=>x.hit[i])));
       while(team.length<size){
         let high=-Infinity,best=null;
         for(const v of features){
           if(!canAdd(team,v.m))continue;
           const value=v.hit.reduce((z,f,i)=>z+Math.log(1+f/Math.max(.001,max[i])/(.1+cover[i])),0)/max.length;
           const grade=value+w*Math.log(v.power);
           if(grade>high){high=grade;best=v;}
         }
         if(!best)break;
         team.push(best.m);cover.forEach((z,i)=>cover[i]+=best.hit[i]/Math.max(.001,max[i]));
       }
       return team;
     }
     for(const [label,fn] of [
       ['综合耐久',()=>pick(x=>x.power)],['对手覆盖',()=>makeGroup(.32)],['稳定克制',()=>pick(x=>x.geo+.7*Math.log(x.power))],
       ['防守短板',()=>pick(x=>Math.log(1+x.weakest)+.8*Math.log(x.power))],
       ['全属性覆盖',()=>makeGroup(.03)],['前排承伤',()=>pick(x=>x.defense*Math.sqrt(x.power))],
       ['克制上限',()=>pick(x=>Math.log(1+x.strong)+.45*Math.log(x.power))],
       ['平衡轮换',()=>makeGroup(.8)]]){
       if(teams.size>=main)break;
       keepTeam(fn(),label);
     }
     const starters=[...teams.values()];
     if(!starters.length)throw Error('找不到合法的工厂队伍。');
     await run(starters,0,rounds,'search','比较工厂候选');
     const leaders=rate(starters,rounds),top=leaders[0];
     const targetFloor=Math.max(1,Math.round(top.training.mean));
     const danger=new Set();
     for(let f=Math.max(1,targetFloor-5);f<=targetFloor+4;f++){
       if(f%C.CANDY_RUN.STEP===0)continue;
       const floor=F.floorOf(f,{day,type});
       for(const [id] of floor.team||[])danger.add(id);
     }
     const rank=new Map(features.map(x=>[x.m.uid,x]));
     const focus=ordered(v=>v.geo*.35+Math.log(v.power)*.55+
       average(v.hit.filter((h,i)=>danger.has(foes[i].id)).map(h=>Math.log1p(h))));
     const ranking=ordered(x=>x.geo+Math.log(x.power));
     const short=[...new Set([...focus.slice(0,16),...ranking.slice(0,10),...ordered(v=>v.power).slice(0,9)])];
     const candidates=[];
     for(const [index,t] of leaders.slice(0,3).entries()){
       if(t.ms.length<targetN)continue;
       const scores=results(t,'search',rounds);
       for(const [i,m] of t.ms.entries()){
         const fallen=average(scores.map(x=>{
           const idx=x.ko.indexOf('c:'+m.uid);return idx<0?0:1/(1+idx);
         }));
         for(const [j,c] of short.entries()){
           const rest=t.ms.filter((v,k)=>i!==k);
           if(c.m===m||!canAdd(rest,c.m))continue;
           const ms=t.ms.slice();ms[i]=c.m;
           const grade=(.9*fallen+.25*Math.log(c.power/rank.get(m.uid).power))-.105*j-.4*index+.2*rand();
           candidates.push({ms,label:'针对薄弱层换人',grade});
         }
       }
     }
     candidates.sort((x,y)=>y.grade-x.grade);
     const max=starters.length+sub;
     for(const t of candidates){if(teams.size>=max-Math.ceil(sub/4))break;keepTeam(t.ms,t.label);}
     // 工厂战斗保留顺序，连相同成员的不同首发也比较。
     for(let r=0;teams.size<max&&r<sub*8;r++){
       const parent=leaders[Math.floor(rand()*Math.min(3,leaders.length))],ms=parent.ms.slice();
       const i=Math.floor(rand()*ms.length),j=Math.floor(rand()*ms.length);
       if(i===j)continue;
       [ms[i],ms[j]]=[ms[j],ms[i]];
       keepTeam(ms,'调整出场顺序');
     }
     const all=[...teams.values()];await run(all,0,rounds,'search','测试换人和首发');
     if(retest){
       const topNow=rate(all,rounds).slice(0,3);
       const neighbors=[];
       for(const [q,origin]of topNow.entries()){
         for(let slot=0;slot<origin.ms.length;slot++){
           const remaining=origin.ms.filter((_,i)=>i!==slot);
           for(const [j,r]of focus.slice(0,18).entries()){
             if(!canAdd(remaining,r.m)||origin.ms.includes(r.m))continue;
             const ms=origin.ms.slice();ms[slot]=r.m;
             if(teams.has(tags(ms)))continue;
             const old=rank.get(origin.ms[slot].uid);
             neighbors.push({ms,weight:r.geo-old.geo+.4*Math.log(r.power/old.power)-.025*j-.1*q+rand()*.28});
           }
         }
       }
       const end=teams.size+retest;
       for(const c of neighbors.sort((x,y)=>y.weight-x.weight)){
         if(teams.size>=end)break;
         const next=keepTeam(c.ms,'第二轮换人');if(next&&!all.includes(next))all.push(next);
       }
       await run(all,0,rounds,'search','复测第二批候选');
     }
     const passed=rate(all,rounds).slice(0,keep);
     if(anchor&&!passed.includes(anchor))passed.push(anchor);
     await run(passed,rounds,rounds+extra,'search','复核入围队伍');
     const best=rate(passed,rounds+extra)[0],chosen=[...new Set([best,anchor,now].filter(Boolean))];
     await run(chosen,0,verify,'holdout','独立验证工厂层数');
     const summarize=t=>t?{...stats(results(t,'holdout',verify)),source:t.label,team:t.ms.map(summary)}:null;
     if(F.dayKey()!==day)throw Error('游戏日期已更新，请重算。');
     return {kind:'factory',day,type,mode,size,pool,used,verify,checked:teams.size,main:summarize(best),baseline:summarize(anchor),current:summarize(now)};
   }

   // 方块首领的出手时间和随机序列都与名单顺序有关。先生成多种合法队，再按游戏原有 plan 逐队核对。
   async function block(a={},io={}){
     const {members,size,use,current,canAdd}=read(a,true),mode=settings(a),d=C.BLOC_BOSS;
     const day={day:L.dayKey(),boss:+a.boss,taste:a.taste};
     if(!d.BOSSES.includes(day.boss)||![...L.TASTE_KEYS,L.MULTI()].includes(day.taste))
       throw Error('请按游戏横幅选择本次首领和口味。');
     const total=mode==='quick'?180:mode==='deep'?2200:720;
     const first=L.bossAt(day.boss,0,day.taste);
     const rand=rng(hash(JSON.stringify(day))),cache=new Map(),all=[];
     function calculate(ms,label){
       if(!ms?.length||cache.size>=total)return null;
       const key=tags(ms);if(cache.has(key))return cache.get(key);
       if(use(ms).length!==ms.length)return null;
       const r=L.plan(ms,day);
       if(!r||!Number.isFinite(r.dmg))throw Error('当前游戏未返回有效首领伤害。');
       const rec={ms,key,label,step:r.step,dmg:r.dmg,got:r.got,rb:r.rb,items:r.items,dur:r.dur,
         full:r.allKo,ratio:Math.max(0,Math.min(1,1-r.pct)),moves:r.moves};
       all.push(rec);cache.set(key,rec);return rec;
     }
     const byBest=(x,y)=>y.step-x.step||y.dmg-x.dmg||y.ratio-x.ratio;
     const stats=members.map(m=>{
       const values=G.statsOf(m),mv=G.bestMoveAgainst(m,first.types);
       const rate=first.types.reduce((v,typ)=>v*(ns.TYPE_CHART?.[mv.type]?.[typ]??1),1);
       const special=mv.cat==='spec',atk=special?values.spa:values.atk,def=special?first.stats.spd:first.stats.def;
       const stab=G.DEX[m.id].types.includes(mv.type)?1.5:1;
       const hit=((2*Math.min(100,m.level)/5+2)*mv.power*atk/Math.max(1,def)/50+2)*stab*Math.max(.25,rate);
       return {m,hit,life:Math.sqrt(values.hp*Math.sqrt(values.def*values.spd))};
     });
     const sorted=fn=>stats.slice().sort((x,y)=>fn(y)-fn(x)).map(x=>x.m);
     const firstHit=sorted(x=>x.hit),a0=use(firstHit);
     const base=calculate(a0,'首击威力'),now=calculate(current,'已有编队');
     const sturdy=sorted(z=>z.hit*Math.pow(z.life,.9));
     const stable=sorted(z=>z.hit*Math.pow(z.life,.32));
     calculate(use(sturdy),'兼顾生存');calculate(use(stable),'伤害与抗性');
     calculate(use(sorted(z=>z.life*Math.sqrt(z.hit))),'防守反击');
     const shortlist=[...new Set([...firstHit.slice(0,26),...sturdy.slice(0,21),...stable.slice(0,20)])];
     if(!base)throw Error('没有足够的可用成员。');
     const init=all.slice().sort(byBest)[0];
     // 对初选阵容逐位尝试替补，再用不同强队的交叉组合和相邻调位复核。
     const pause=async()=>{
       checked(io);io.progress?.({stage:'对照首领伤害和奖励',used:cache.size,budget:total});
       if(io.pause)await io.pause();
     };
     const initialLimit=Math.ceil(total*.37);
     for(const entry of shortlist){
       if(cache.size>=initialLimit)break;
       for(let i=0;i<init.ms.length;i++){
         if(init.ms.includes(entry))continue;
         const x=init.ms.slice();x[i]=entry;calculate(x,'逐位换人');
       }
       await pause();
     }
     let loops=0,pool=[];
     while(cache.size<total&&loops<total*4){
       if(loops%18===0){pool=all.slice().sort(byBest).slice(0,9);await pause();}
       const start=pool[loops%3===0?0:Math.floor(rand()*pool.length)];
       const ids=start.ms.slice(),i=Math.floor(rand()*ids.length);
       if(loops%9===0){
         const other=pool[Math.floor(rand()*pool.length)];
         const mix=Array.from(new Set([...other.ms,...start.ms,...shortlist.slice(0,15)])).map(m=>({m,k:rand()})).sort((a,b)=>a.k-b.k);
         const n=use(mix.map(x=>x.m));calculate(n,'组合复测');
       }else if(loops%3===0){
         const more=shortlist.filter(m=>!ids.includes(m));
         if(more.length)ids[i]=more[Math.floor(rand()*more.length)];
         calculate(ids,'替补复测');
       }else{
         const j=Math.floor(rand()*ids.length);
         [ids[i],ids[j]]=[ids[j],ids[i]];
         if(loops%5===0)ids.push(ids.shift());
         calculate(ids,'调整出手顺序');
       }
       loops++;
     }
     checked(io);
     if(L.dayKey()!==day.day)throw Error('首领日期已经变化，请重算。');
     const best=all.slice().sort(byBest)[0],steps=L.stepsOf(day.taste);
     const verify=L.plan(best.ms,day);
     if(verify.dmg!==best.dmg||verify.step!==best.step)throw Error('游戏规则在计算期间发生变化。');
     const summaryOf=t=>{
       if(!t)return null;
       return {source:t.label,dmg:t.dmg,step:t.step,ratio:t.ratio,got:t.got,rb:t.rb,items:t.items,dur:t.dur,
        team:t.ms.map((m,i)=>({...summary(m),move:ns.MOVES?.[t.moves[i]]?.name||t.moves[i]}))};
     };
     const peers=all.filter(x=>x.ms.length===best.ms.length&&x.ms.every(m=>best.ms.includes(m)));
     return {kind:'block',...day,size,mode,pool:members.length,max:steps.length-1,used:cache.size,main:summaryOf(best),
       baseline:summaryOf(base),current:summaryOf(now),orders:peers.length,low:Math.min(...peers.map(r=>r.dmg))};
   }
   return {factory,block,metadata};
 }
 box.PCCChallenges={create};
})(typeof self!=='undefined'?self:globalThis);

