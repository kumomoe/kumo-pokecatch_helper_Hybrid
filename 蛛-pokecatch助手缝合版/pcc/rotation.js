/* 培育屋排班。每一步都用当前可见存档重建目标，不按上次动作次数推断是否成功。 */
((P)=>{
  'use strict';
  const {arr}=P.util,N=P.nursery,D=()=>P.data, same=(a,b)=>String(a)===String(b);
  const uniq=xs=>Array.from(new Set(xs.filter(x=>x!=null).map(String)));
  const ids=xs=>uniq(arr(xs).map(x=>typeof x==='object'?x?.uid:x));
  const num=(n,max=9999)=>Math.max(0,Math.min(max,Math.floor(Number(n)||0)));
  const berryNames=()=>Object.keys(D().pension.berries);
  const defaults={penRotate:false,penTrain:[],penParents:[],penGoal:100,penFullFruit:true,
    penTail:true,berryKinds:null,berryHold:{},penPrefeed:true};
  const residents=s=>arr(s?.pension?.mons).map(x=>x?.mon).filter(Boolean);
  const atFactory=s=>new Set(arr(s?.candy?.run?.mons).map(x=>String(x.src)));
  const combine=s=>{
    const map=new Map();
    for(const m of [...arr(s?.mons),...residents(s),...arr(s?.under?.slots).flatMap(x=>arr(x.mons))])if(m?.uid!=null&&!m.lent)map.set(String(m.uid),m);
    return map;
  };
  const ditto=m=>m?.id===D().ditto;
  function keeper(s){
    const here=residents(s).filter(ditto);
    if(here.length)return here[0];
    const marked=new Set(arr(s.team).map(String)),occupied=atFactory(s);
    return arr(s.mons).find(x=>ditto(x)&&!marked.has(String(x.uid))&&!occupied.has(String(x.uid)));
  }
  function suggested(s,c){
    if(!c.penSmart||ids(c.penParents).length)return ids(c.penParents);
    const no=new Set([...ids(c.upList),...ids(c.upLeads),...ids(c.penTrain),...arr(s.team).map(String),...atFactory(s)]);
    const w=P.world(s),list=[],keep=keeper(s);
    if(!keep)return [];
    for(const m of [...residents(s),...arr(s.mons)]){
      if(!m||ditto(m)||no.has(String(m.uid))||!N.canLay(m,s,w,false))continue;
      const egg=N.eggSpecies(w,m.id);
      if(!egg||!P.dex.has(egg)||(c.penAim==='dex'?s.dex?.[egg]?.caught:!m.shiny))continue;
      list.push(m);
    }
    list.sort((x,y)=>Number(!!y.shiny)-Number(!!x.shiny)||String(x.uid).localeCompare(String(y.uid)));
    return list.length?[String(list[0].uid)]:[];
  }
  function reserved(s,c){
    if(!c?.penRotate)return [];
    return uniq([keeper(s)?.uid,...suggested(s,c),...ids(c.penTrain)]);
  }
  function hold(c,key){
    const n=c.berryHold?.[key];
    return n==null||n===''?num(c.keep):num(n);
  }
  const enabled=(c,k)=>!Array.isArray(c.berryKinds)||c.berryKinds.includes(k);
  function capacity(a,c,used){
    const left=N.fruitLeft(c,used);
    const own=Object.fromEntries(berryNames().map(k=>[k,enabled(c,k)?Math.max(0,num(a.berries?.[k],1e7)-hold(c,k)):0]));
    return {left,own,blue:Math.max(0,num(a.shinyBerry,1e7)-hold(c,D().pension.shinyBerry))};
  }
  function wantsBlue(a,c){
    if(!c.myrte||a.bx||!a.breeding)return false;
    if(!c.spareBerry)return true;
    return !!(a.canPredict&&!a.serverEggs&&!a.waitingEggs&&a.row(a.nextK).berryOnly);
  }
  // 先覆盖完整的剩余分钟。能刚好补足时尽量少用，补不齐时只允许最后一颗有最小溢出。
  function speedPlan(ms,own,limit,tail){
    const wanted=Math.ceil(Math.max(0,ms)/60000),entries=Object.entries(D().pension.berries)
      .filter(([k,m])=>m>0&&own[k]>0).sort((a,b)=>b[1]-a[1]);
    if(!wanted||!entries.length||limit<1)return {keys:[],covered:0,full:!wanted,over:0};
    const cap=Math.min(wanted+(tail?entries[0][1]:0),Math.ceil(D().pension.eggMin*2+entries[0][1]));
    const ways=Array(cap+1);ways[0]=[];
    for(const [key,unit] of entries){
      for(let i=0;i<Math.min(num(own[key]),limit,Math.ceil(cap/unit));i++){
        let changed=false;
        for(let t=cap;t>=unit;t--){
          const prev=ways[t-unit];
          if(prev&&prev.length<limit&&(!ways[t]||ways[t].length>prev.length+1)){ways[t]=[...prev,key];changed=true;}
        }
        if(!changed)break;
      }
    }
    let best=0;
    for(let m=1;m<=cap;m++){
      if(!ways[m]||(!tail&&m*60000>ms))continue;
      best=m;if(m>=wanted)break;
    }
    return {keys:ways[best],covered:Math.min(ms,best*60000),full:best*60000>=ms,over:Math.max(0,best*60000-ms)};
  }
  function feeding(a,c,spent,pre=false){
    if(!a?.ready||!a.breeding||(!pre&&a.full)||!a.goal)return {why:'等待可产蛋的亲本与空蛋位'};
    const stock=capacity(a,c,spent),blue=wantsBlue(a,c)&&stock.blue>0;
    if(!c.speed&&!c.myrte)return {why:'未开启自动喂果，等待自然产蛋'};
    if(!stock.left)return {why:'本次树果额度已用完，等待自然产蛋'};
    const k=D().pension.shinyBerry;
    if(pre)return blue?{kind:'myrte',id:k,pre:true,ms:0}:{why:'当前无需提前补靛莓果'};
    if(!a.remaining)return {why:'等待游戏结算产蛋进度'};
    const flow=!!c.penRotate;
    const plan=c.speed?speedPlan(a.remaining,stock.own,stock.left-(blue?1:0),flow&&c.penTail):null;
    // 同一轮只在能补成一个蛋时启动加速。靛莓果可用于即将自然产出的下一颗。
    const waitFull=flow&&c.penFullFruit&&c.speed&&!plan?.full;
    if(blue&&(!waitFull||a.remaining<=60000))return {kind:'myrte',id:k,ms:0};
    if(waitFull)return {why:c.fruitMax===0?'可用加速果不足以补完这一颗，保留亲本等自然进度':'加速果或额度不足以补完这一颗，保留亲本等自然进度'};
    if(!plan?.keys.length)return {why:'等待自然产蛋或合适的树果'};
    const id=plan.keys[0];
    return {kind:'speed',id,ms:D().pension.berries[id]*60000,last:plan.keys.length===1,over:plan.over};
  }
  function preview(a,c,used=0){
    if(!a?.ready)return null;
    const x={...a,berries:{...a.berries}},items={};
    let total=0,saved=0,why='';
    while(total<100&&N.fruitLeft(c,total+used)>0){
      const f=feeding(x,c,total+used);
      if(!f.id){why=f.why;break;}
      items[f.id]=(items[f.id]||0)+1;total++;
      if(f.kind==='myrte'){x.bx=true;x.shinyBerry--;}
      else{const n=Math.min(f.ms,x.remaining);x.berries[f.id]--;x.remaining-=n;saved+=n;if(!x.remaining)break;}
    }
    return {total,items,why,remaining:x.remaining,saved,charged:x.bx};
  }
  function roster(s,c,a=N.analyze(s,P.now()),caps={}){
    const mons=combine(s),home=residents(s),within=new Set(home.map(x=>String(x.uid))),
      pc=new Set(arr(s.mons).map(x=>String(x.uid))),team=new Set(arr(s.team).map(String)),busy=atFactory(s);
    const keep=keeper(s),slots=Math.max(0,a.slotsOpen-1),goal=Math.min(D().maxLevel,Math.max(1,num(c.penGoal,100)||100));
    const listed=suggested(s,c),block=new Set(listed);
    function get(list,role){
      const taken=new Set(),rows=[],selected=[];
      for(const uid of ids(list)){
        const m=mons.get(uid),cap=Math.min(goal,+caps[uid]?.cap||100),isHere=within.has(uid);
        let why='';
        if(!m)why='不在当前存档';
        else if(ditto(m))why='百变怪保留位';
        else if(role==='train'&&block.has(uid))why='已在亲本名单';
        else if(role==='train'&&m.level>=cap)why=cap<goal?'已到等级上限':'达到目标';
        else if(!pc.has(uid)&&!isHere)why='暂时在外';
        else if(team.has(uid))why='冒险队中';
        else if(busy.has(uid))why='糖果工厂中';
        else if(role==='parent'){
          const temp={...s,pension:{...s.pension,mons:[{mon:keep},{mon:m}]}};
          if(!N.canLay(m,temp,P.world(temp),false))why='当前不能生蛋';
        }
        if(!why){
          const base=P.dex.baseOf(m.id);
          if(arr(D().forms?.single).includes(base)){
            if(taken.has(base))why='同族形态互斥';else taken.add(base);
          }
        }
        const row={uid,m,why,cap,isHere};
        if(!why&&selected.length<slots)selected.push(m);
        rows.push(row);
      }
      return {rows,selected};
    }
    const train=get(c.penTrain,'train'),parents=get(listed,'parent');
    // 同色进化石解锁前，差不多娃娃有其他非百变怪同住时不会成为亲本。
    if(parents.selected.length>1){
      const temp={...s,pension:{...s.pension,mons:[keep,...parents.selected].filter(Boolean).map(mon=>({mon}))}};
      const w=P.world(temp);
      for(const row of parents.rows)if(!row.why&&!N.canLay(row.m,temp,w,false))row.why='同住时暂不选亲';
      parents.selected=parents.rows.filter(x=>!x.why).slice(0,slots).map(x=>x.m);
    }
    return {keep,home,slots,train,parents,goal,hasParents:listed.length>0};
  }
  function decide(s,c,spent=0,now=P.now(),caps={}){
    const a=N.analyze(s,now),wait=why=>({kind:'wait',why});
    if(!a.ready)return wait(a.why||'尚未读到培育屋');
    const ripe=a.eggs.filter(x=>x.ready).sort((x,y)=>x.hatchAt-y.hatchAt)[0];
    const readySoon=a.full&&c.eggs&&a.eggs.some(x=>x.hatchAt-now<=30000);
    let phase='原住客',want=[],role='',place=null;
    if(c.penRotate){
      place=roster(s,c,a,caps);
      const {keep,home,slots,train,parents,hasParents}=place;
      if(!ids(c.penTrain).length&&!hasParents){
        if(c.penSmart&&ripe&&c.eggs)return {kind:'egg',uid:ripe.uid,phase:'收尾孵化'};
        return wait(c.penSmart?'暂无匹配亲本，等图鉴或队员变化':'先添加练级成员或生蛋亲本');
      }
      if(!slots)return wait('至少需要两个已开放的寄放栏位');
      if(!keep)return wait('需要一只可用的百变怪，请检查冒险队或其他任务');
      if(!home.some(ditto)){
        const keepId=String(keep.uid);
        if(home.length<a.slotsOpen)return {kind:'in',phase:'保留百变怪',uid:keepId,keeper:keepId,want:[keepId]};
        const preferred=[...parents.selected,...train.selected];
        const spare=home.slice().reverse().find(m=>!preferred.some(b=>same(m.uid,b.uid)))||home.at(-1);
        if(spare)return {kind:'out',phase:'给百变怪留位',uid:String(spare.uid),keeper:keepId,want:[keepId]};
      }
      if(s.pension?.wait?.length&&ripe&&c.eggs===false)return wait('有排队蛋，请先处理成熟蛋');
      const breeding=hasParents&&(!a.full||readySoon||!train.selected.length);
      if(breeding&&!parents.selected.length)return wait('暂时没有可用亲本，保留原队，不收蛋或喂果');
      if(!breeding&&!train.selected.length&&!hasParents&&!home.some(m=>ids(c.penTrain).includes(String(m.uid))))return wait('练级队列没有可用成员');
      role=breeding?'parents':'train';
      phase=breeding?'亲本补蛋':'寄放练级';
      const chosen=breeding?parents.selected:train.selected;
      const desired=[keep,...chosen].slice(0,slots+1);
      want=desired.map(x=>String(x.uid));
      const newcomers=desired.filter(x=>!home.some(y=>same(y.uid,x.uid)));
      // 未占用百变怪位时优先处理，任何移出指令都不能指向保留的百变怪。
      const excess=home.filter(x=>!want.includes(String(x.uid))&&!same(x.uid,keep.uid));
      const context={phase,want,role,keeper:String(keep.uid)};
      if(excess.length){
        const m=excess[excess.length-1];
        if(ditto(m)&&home.filter(ditto).length<=1)return wait('保留唯一的百变怪');
        return {...context,kind:'out',uid:String(m.uid)};
      }
      // 亲本顺序会改变选亲结果。只在补蛋阶段按名单校正，不为练级位置单独重置经验进度。
      if(breeding){
        const others=home.filter(x=>!ditto(x));
        const bad=others.findIndex((m,i)=>!same(m.uid,chosen[i]?.uid));
        if(bad>=0)return {...context,kind:'out',uid:String(others[others.length-1].uid)};
      }
      if(newcomers.length)return {...context,kind:'in',uid:String(newcomers[0].uid)};
      // 只看名单内亲本，确认成功后才放行收蛋。回到练级后不继续消耗加速果。
      if(breeding){
        if(!a.breeding||!a.layers.length||a.layers.some(v=>!want.includes(String(v.mon.uid))))return wait('等待游戏确认亲本资格');
      }else if(hasParents){
        return {...context,kind:'wait',why:'蛋位已满，百变怪与练级成员在岗'};
      }
    }
    const context={phase,want,role,k:a.nextK};
    if(c.eggs&&ripe){
      if(role==='parents'&&a.full&&!a.waitingEggs&&c.penPrefeed&&a.remaining<=60000){
        const fruit=feeding(a,c,spent,true);if(fruit.id)return {...context,...fruit};
      }
      return {...context,kind:'egg',uid:ripe.uid};
    }
    if(c.myrte||c.speed){
      const fruit=feeding(a,c,spent);
      if(fruit.id)return {...context,...fruit};
      return {...context,kind:'wait',why:fruit.why};
    }
    return {...context,kind:'wait',why:role==='parents'?(a.full?'等待成熟后收蛋':'保留亲本，等待自然产蛋'):role==='train'?'练级中，达到目标后轮换':'等待成熟蛋'};
  }
  function token(act){return JSON.stringify([act.kind,act.uid,act.id,act.role,act.want,act.k,act.pre]);}
  // 模拟一轮补满剩余蛋位。排队中的赠送蛋、生蛋亲本调整和自然进度仍以游戏结算为准。
  function forecastHome(s,c,a){
    if(!c.penRotate)return {a,projected:false};
    const r=roster(s,c,a);
    if(!r.hasParents)return {a,projected:false};
    if(!r.keep||!r.parents.selected.length)return {a:null,projected:true};
    const group=[r.keep,...r.parents.selected];
    if(group.length===r.home.length&&group.every((m,i)=>same(m.uid,r.home[i].uid)))return {a,projected:false};
    const ids=new Set(group.map(m=>m.uid));
    const copy={...s,mons:[...s.mons,...r.home].filter(m=>!ids.has(m.uid)),pension:{...s.pension,mons:group.map(mon=>({mon}))}};
    return {a:N.analyze(copy,P.now()),projected:true};
  }
  function batch(s,c,a,used=0){
    const target=Math.max(0,a.capacity-a.eggs.filter(x=>!x.ready).length);
    const n=Math.max(0,(target||a.capacity)-a.waitingEggs),fromZero=!target;
    const predicted=forecastHome(s,c,a).a;
    const precise=!!(predicted?.breeding&&predicted.canPredict&&!predicted.serverEggs);
    const goal=D().pension.eggMin*60000;
    const pen=s.pension||{};
    let progress=a.goal?a.progress:Math.min(goal,Math.max(0,+pen.egg||0));
    const info=capacity(a,c,used),inv={...info.own};
    const count={},blue=D().pension.shinyBerry;let taken=0,boost=0,complete=0,saved=0;
    let charged=a.bxCount||0;
    for(let i=0;i<n;i++){
      const remain=fromZero||i>0?goal:Math.max(0,goal-progress);
      const p=speedPlan(remain,inv,999,c.penTail!==false);
      if(!p.full)break;
      if(charged>0)charged--;
      else if(c.myrte&&info.blue>boost&&(!c.spareBerry||precise&&predicted.row(predicted.nextBreedK+i).berryOnly)){
        // 赠送蛋已扣除；只有亲本蛋消耗已覆盖次数。
        boost++;count[blue]=(count[blue]||0)+1;taken++;
      }
      for(const key of p.keys){count[key]=(count[key]||0)+1;inv[key]--;taken++;}
      saved+=p.covered;complete++;
    }
    return {n,precise,fromZero,count,taken,boost,complete,saved,left:info.left,short:Math.max(0,taken-info.left)};
  }


  P.rotation={suggested,forecastHome,batch,defaults,ids,ditto,residents,combine,keeper,reserved,enabled,hold,capacity,roster,speedPlan,feeding,preview,decide,token};
})(globalThis.PCC);

