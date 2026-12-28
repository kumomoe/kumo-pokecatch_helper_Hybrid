(() => {
  'use strict';
  const byId=id=>document.getElementById(id);
  const form=byId('casino-form');
  const output=byId('casino-slot-results');
  const planList=byId('casino-plans');
  const slotStatus=byId('casino-slot-status');
  const pusherOutput=byId('casino-pusher-results');
  const symbols={seven:'7',bar:'BAR',pika:'皮',magneti:'磁',psy:'鸭',koki:'贝',berry:'莓'};
  const symbolNames={seven:'7',bar:'BAR',pika:'皮卡丘',magneti:'小磁怪',psy:'可达鸭',koki:'大舌贝',berry:'蔓莓果'};
  const fmt=value=>Number(value).toLocaleString('zh-CN',{maximumFractionDigits:2});
  const money=value=>'₽\u00a0'+fmt(value);
  const holding=(cash,coins)=>'现在有 '+money(cash)+' · 代币 '+fmt(coins)+' 枚';
  const hit=value=>value>0?'第 '+value+' 转':'—';
  function build(tag,content,className){
    const el=document.createElement(tag);
    if(content!=null)el.textContent=content;
    if(className)el.className=className;
    return el;
  }
  function block(title){
    const section=build('section',null,'casino-block');
    section.append(build('h3',title));
    return section;
  }
  const foldStates=new Map();
  let slotFilterValue='all';
  let slotDetailPage=0;
  function foldBlock(title,key){
    const k=key||String(title||'').replace(/\d+/g,'#');
    const details=build('details',null,'casino-block casino-fold');
    if(foldStates.get(k))details.open=true;
    details.addEventListener('toggle',()=>{foldStates.set(k,details.open);});
    const summary=build('summary',null,'casino-fold-summary');
    summary.append(build('span',title));
    details.append(summary);
    return details;
  }
  function table(headers,rows){
    const wrap=build('div',null,'casino-table');
    const el=build('table');
    const head=el.createTHead().insertRow();
    for(const header of headers){
      const th=build('th',header);
      th.scope='col';
      head.append(th);
    }
    const body=el.createTBody();
    for(const row of rows){
      const tr=body.insertRow();
      for(const value of row)tr.append(build('td',value));
    }
    wrap.append(el);
    return wrap;
  }
  const PLANS={peak:'最赚',worth:'只买划算的',most:'代币最多',seven:'追 777',bar:'追 BAR',next:'下一转就中'};
  // 每转大约几秒，按游戏的动画快慢量出来的
  const SPIN_SECONDS={1:5,5:3.8,10:3.1,50:2.6,100:2.4,250:2.1};
  const lasting=steps=>{
    const seconds=steps.reduce((sum,step)=>sum+step.spins*SPIN_SECONDS[step.mult],0);
    return seconds<90?'不到 2 分钟':seconds<5400?'约 '+Math.round(seconds/60)+' 分钟':'约 '+(seconds/3600).toFixed(1)+' 小时';
  };
  const stepText=steps=>steps.map(step=>'×'+step.mult+' 转 '+fmt(step.spins)+' 次').join('，');
  const nameOf=(plan,count,goal)=>plan.id==='goal'?'换'+(goal?.name||'目标'):plan.id==='full'?'跑满 '+fmt(count)+' 转':PLANS[plan.id];
  // 去掉几个倍率以后差在哪；钱不够、没有大奖时说清楚
  function remark(plan,result){
    if(plan.id==='goal')return goalRemark(plan);
    const all=plan.all, prize=plan.id==='seven'?' 777':plan.id==='bar'?' BAR':'中奖';
    const chase=plan.id==='seven'||plan.id==='bar',allHas=all?.steps.length?'；全用时'+(chase?' '+stepText(all.steps)+'就有':'可以 '+stepText(all.steps)):'';
    if(!plan.steps.length){
      if(plan.far)return (chase?'最近的是 ':'')+'×'+plan.far.mult+' 转 '+fmt(plan.far.stop)+' 次，要 '+money(plan.far.cost)+'，钱不够'+allHas;
      if(all)return '去掉这几个倍率后没有'+prize+allHas;
      return plan.id==='next'?'下一转都不中':plan.id==='worth'?'现在没有划算的':result.budget<2500*result.use[0]?'钱不够转一次':'接下来 '+fmt(result.count)+' 转里没有'+prize;
    }
    if(all){
      const more=all.coins-plan.coins,cost=all.cost-plan.cost;
      if(plan.id==='most'||plan.id==='worth')return '全用时'+(more<0?'少':'多')+'得 '+fmt(Math.abs(more))+' 枚'+(cost?'，'+(cost<0?'少':'多')+'花 '+money(Math.abs(cost)):'');
      return '全用时 '+stepText(all.steps)+'更赚'+(cost<0?'，还少花 '+money(-cost):'');
    }
    const top=plan.id==='peak'&&plan.top;
    return top&&top.cost>plan.cost&&top.per10k>plan.per10k?'钱再多些：×'+top.mult+' 转 '+fmt(top.stop)+' 次更赚，要 '+money(top.cost):'';
  }
  function goalRemark({ready,never,short,steps,all}){
    const cheaper=all?.cost?'全用时 '+stepText(all.steps)+'就够，要 '+money(all.cost):'';
    if(ready)return '手上的代币已经够了';
    if(never)return '每个倍率各转 1,000 次也凑不够'+(cheaper&&'；'+cheaper);
    if(short)return '最省也要 '+money(short.cost)+'（'+stepText(short.steps)+'），钱不够'+(cheaper&&'；'+cheaper);
    return cheaper||(steps.length?'凑够代币最省钱的转法':'');
  }
  function showPlans(result,chosen,running,goal,onPick){
    byId('casino-plans-note').textContent='预测接下来 '+fmt(result.count)+' 转';
    planList.replaceChildren(...result.plans.map(plan=>{
      const usable=plan.steps.length>0;
      const row=build('button',null,'casino-plan');
      row.type='button';
      row.dataset.plan=plan.id;
      row.setAttribute('role','radio');
      row.setAttribute('aria-checked',String(plan.id===chosen));
      row.disabled=!usable||running;
      const why=remark(plan,result);
      const left=build('span',null,'casino-plan-main');
      left.append(build('strong',nameOf(plan,result.count,goal)),build('span',usable?stepText(plan.steps):why,'casino-plan-steps'));
      if(usable&&why)left.append(build('small',why));
      row.append(left);
      if(usable){
        const right=build('span',null,'casino-plan-get');
        right.append(build('b',fmt(plan.coins)+' 枚'),build('small',money(plan.cost)+' · 每万元 '+fmt(plan.per10k)));
        row.append(right);
      }
      row.onclick=()=>onPick(plan.id);
      return row;
    }));
  }
  function showSlots(result){
    const forecast=foldBlock('各倍率接下来 '+fmt(result.count)+' 转','slots-forecast');
    forecast.append(table(['倍率','首个 777','首个 BAR','总花费','预计代币','每万元','预算够转'],
      result.outlook.map(row=>['×'+row.mult,hit(row.firstSeven),hit(row.firstBar),money(row.totalCost),fmt(row.totalCoins),fmt(row.per10k),fmt(row.fits)+' 次'])));
    const details=foldBlock('×'+result.spins[0].mult+' 逐转预测','slots-spins');
    const controls=build('label','结果筛选','casino-filter');
    const filter=build('select');
    for(const [key,label] of [['all','全部'],['win','有奖励'],['jackpot','777'],['big','BAR']]){
      const option=build('option',label);
      option.value=key;
      filter.append(option);
    }
    filter.value=slotFilterValue;
    controls.append(filter);
    const detailTable=build('div');
    const navigation=build('div',null,'casino-tabs');
    const prev=build('button','上一页'), next=build('button','下一页'), pageText=build('span');
    navigation.append(prev,pageText,next);
    details.append(controls,detailTable,navigation);
    let page=slotDetailPage;
    const pageSize=40;
    function showPage(){
      const selected=filter.value;
      const spins=result.spins.filter(spin=>selected==='all'||(selected==='win'?spin.pay>0:spin.tier===selected));
      const pages=Math.max(1,Math.ceil(spins.length/pageSize));
      page=Math.min(page,pages-1);
      slotDetailPage=page;
      const rows=spins.slice(page*pageSize,(page+1)*pageSize).map(spin=>{
        const grid=[0,1,2].map(row=>spin.grid.map(reel=>symbols[reel[row]]).join(' ')).join(' / ');
        return ['第 '+spin.step+' 转',grid,spin.tier==='jackpot'?'777':spin.tier==='big'?'BAR':'—',fmt(spin.pay),fmt(spin.cumCoins)];
      });
      detailTable.replaceChildren(rows.length?table(['距现在','上／中／下','大奖','代币','累计'],rows):build('p','预测范围内没有符合条件的结果'));
      pageText.textContent=(page+1)+' / '+pages+' 页';
      prev.disabled=page===0;
      next.disabled=page+1>=pages;
    }
    filter.onchange=()=>{slotFilterValue=filter.value;page=0;slotDetailPage=0;showPage();};
    prev.onclick=()=>{page--;showPage();};
    next.onclick=()=>{page++;showPage();};
    showPage();
    output.replaceChildren(forecast,details);
  }
  // 能当目标的东西：奖品精灵、弹珠台送的异色、推币机的进化石。price 是总共要用掉的代币
  function goalsOf(shop,pusher){
    const list=shop.prizes.map(item=>({...item,key:'prize:'+item.id,group:'奖品精灵，在游戏城的「商店」里换',note:' · '+item.level+' 级'}));
    for(const item of shop.pachinko?.shinies||[])list.push({...item,key:'shiny:'+item.id,group:'弹珠台送的异色，按顺序投满就送',once:true,note:''});
    if(shop.pusher&&pusher&&!pusher.completed&&!pusher.onBoard)list.push({key:'stone',icon:'alakazite',name:'胡地进化石',group:'推币机，每次 '+shop.pusher.cost+' 枚，会返回一部分',once:true,
      have:false,price:pusher.throws*shop.pusher.cost,note:' · '+fmt(pusher.throws)+' 次'});
    return list;
  }
  function setup(send){
    let slotRevision=null;
    let slotInputRevision=0;
    let slotsBusy=false;
    let slotInputTimer;
    let slotPollTimer=null;
    let lastSlotsResult=null;
    let exec=null;
    let agreed=null;
    let picked=false;
    let config={use:[1,5,10,50,100,250],plan:'peak',goal:'',lack:true};
    let shop=null,goals=[];
    let configReady=false;
    let mode='slots';
    let pusherBusy=false;
    let pusherStamp='';
    const module=byId('casino-module');
    const go=byId('casino-auto-go'),stop=byId('casino-auto-stop'),autoStatus=byId('casino-auto-status'),bar=byId('casino-auto-bar'),confirm=byId('casino-confirm');
    const uses=[...document.querySelectorAll('#casino-use input')];
    const chosenPlan=()=>{
      const usable=lastSlotsResult?.plans.filter(plan=>plan.steps.length)||[];
      return usable.find(plan=>plan.id===config.plan)||usable[0];
    };
    void chrome.storage.local.get('spiderCasino').then(({spiderCasino:saved})=>{
      if(saved?.use?.length)config={...config,...saved};
    }).catch(()=>{}).finally(()=>{
      configReady=true;
      for(const box of uses)box.checked=config.use.includes(Number(box.value));
      void refresh();
    });
    const keep=()=>void chrome.storage.local.set({spiderCasino:config}).catch(()=>{});
    const goalNow=()=>goals.find(goal=>goal.key===config.goal);
    const lackBox=byId('casino-shop-lack');
    lackBox.onchange=()=>{config.lack=lackBox.checked;keep();drawShop();};
    async function readShop(){
      const [next,extra]=await Promise.all([send('mega-home-casino-shop'),send('mega-casino',{mode:'pusher'})]);
      if(!next?.prizes)return;
      shop=next;
      goals=goalsOf(shop,extra?.pusher);
    }
    function pickGoal(key){
      config.goal=config.goal===key?'':key;
      if(config.goal)config.plan='goal';
      picked=true;
      keep();
      drawShop();
      void refreshSlots(true).then(drawPlans);
    }
    function drawShop(){
      byId('casino-shop').hidden=!shop;
      if(!shop||!lastSlotsResult)return;
      lackBox.checked=config.lack;
      const plan=chosenPlan(),coins=lastSlotsResult.coins,total=coins+(plan?.coins||0),goal=goalNow();
      byId('casino-shop-sum').textContent='手上 '+fmt(coins)+' 枚'+(plan?'，转完「'+nameOf(plan,lastSlotsResult.count,goal)+'」共 '+fmt(total)+' 枚':'');
      const lack=goal?goal.price-coins:0,more=goal?goal.price-total:0;
      byId('casino-goal').textContent=!goal?'点一样当作目标':lack<=0?goal.name+'：手上的已经够了':goal.name+'：还差 '+fmt(lack)+' 枚，'+(more<=0?'按选中的方案够了':'按选中的方案还差 '+fmt(more)+' 枚');
      const shown=goals.filter(item=>!config.lack||!item.have||item.key===config.goal),groups=new Map();
      for(const item of shown)groups.set(item.group,[...(groups.get(item.group)||[]),item]);
      const list=byId('casino-shop-list');
      list.replaceChildren(...[...groups].flatMap(([group,items])=>{
        const grid=build('div',null,'casino-prizes');
        grid.append(...items.map(item=>{
          const card=build('button',null,'casino-prize'),text=build('span',null,'casino-prize-text'),many=Math.floor(total/item.price);
          card.type='button';
          card.disabled=!!exec?.running;
          card.setAttribute('aria-pressed',String(item.key===config.goal));
          const title=build('strong',item.name);
          if(!item.have)title.append(build('i','没有','casino-prize-new'));
          const state=build('small',many>=1?(item.once?'够了':'够换 '+fmt(many)+' 只'):'还差 '+fmt(item.price-total)+' 枚','casino-prize-state');
          state.dataset.ok=String(many>=1);
          text.append(title,build('small',fmt(item.price)+' 枚'+item.note),state);
          card.append(text);
          if(item.icon)window.SpiderItem(card,item.icon);
          else window.SpiderSprite(card,item.id,item.shiny);
          card.onclick=()=>pickGoal(item.key);
          return card;
        }));
        return [build('p',group,'casino-prize-group'),grid];
      }));
      if(!shown.length)list.append(build('p','现在能换的精灵您都有了。'+(shop.locked>0?'后面的地区还有 '+shop.locked+' 处游戏城没有走到。':''),'quiet'));
      const cups=byId('casino-shop-cups'),pachinko=shop.pachinko;
      cups.hidden=!pachinko;
      if(pachinko)cups.replaceChildren(build('span','弹珠台 '+pachinko.ball+' 枚一颗，共能打 '+fmt(Math.floor(total/pachinko.ball))+' 颗。神秘杯接下来会出：','quiet'),...pachinko.cups.map(item=>{
        const cup=build('span',null,'casino-cup');
        window.SpiderItem(cup,item.icon);
        cup.append(build('small',item.name));
        return cup;
      }));
    }
    for(const box of uses)box.onchange=()=>{
      const use=uses.filter(item=>item.checked).map(item=>Number(item.value));
      config.use=use;
      keep();
      drawAuto();
      slotInputRevision++;
      void refreshSlots(true);
    };
    function drawAuto(){
      const running=!!exec?.running,plan=chosenPlan();
      // 只剩一个亮着时不能再点灭
      for(const box of uses)box.disabled=running||box.checked&&config.use.length===1;
      bar.hidden=stop.hidden=!running;
      go.hidden=running;
      go.disabled=!plan;
      if(running){
        if(exec.money!=null)slotStatus.textContent=holding(exec.money,exec.owned);
        bar.max=exec.count||1;
        bar.value=exec.done||0;
        bar.setAttribute('aria-label','全自动进度');
        const text=exec.name+'：第 '+fmt(Math.min(exec.count,(exec.done||0)+1))+' / '+fmt(exec.count)+' 转'+(exec.mult?' · ×'+exec.mult:'')+' · 已花 '+money(exec.spent||0)+' · 已得 '+fmt(exec.coins||0)+' 枚';
        autoStatus.textContent=exec.note?text+' · '+exec.note:text;
      }else autoStatus.textContent=exec?.message&&!picked?exec.message:plan?'共 '+fmt(plan.spins)+' 转，'+lasting(plan.steps):'';
    }
    function drawPlans(){
      if(lastSlotsResult)showPlans(lastSlotsResult,chosenPlan()?.id,!!exec?.running,goalNow(),id=>{config.plan=id;picked=true;keep();drawPlans();});
      drawAuto();
      drawShop();
    }
    function takeExec(next){
      const stamp=JSON.stringify(next||null);
      if(stamp===JSON.stringify(exec))return;
      const was=!!exec?.running;
      exec=next||null;
      picked=false;
      if(was!==!!exec?.running)drawPlans();else drawAuto();
      if(was&&!exec?.running)void refreshSlots(true);
      if(exec?.running&&!slotPollTimer)slotPollTimer=setInterval(()=>void refreshSlots(true),700);
      if(!exec?.running&&slotPollTimer){
        clearInterval(slotPollTimer);
        slotPollTimer=null;
      }
    }
    go.onclick=()=>{
      const plan=chosenPlan(),result=lastSlotsResult;
      if(!plan||exec?.running)return;
      agreed={name:nameOf(plan,result.count,goalNow()),steps:plan.steps};
      byId('casino-confirm-title').textContent='全自动：'+agreed.name;
      byId('casino-confirm-list').replaceChildren(...plan.steps.map(step=>build('li','×'+step.mult+' 转 '+fmt(step.spins)+' 次 · '+money(step.cost)+' · '+fmt(step.coins)+' 枚')));
      byId('casino-confirm-sum').replaceChildren(...[
        ['一共',fmt(plan.spins)+' 转，'+lasting(plan.steps)],['要花',money(plan.cost)],['您现在有',money(result.money)],
        ['转完剩下',money(result.money-plan.cost)],['预计得到',fmt(plan.coins)+' 枚代币']
      ].map(([name,value])=>{const row=build('div');row.append(build('dt',name),build('dd',value));return row;}));
      confirm.showModal();
    };
    byId('casino-confirm-cancel').onclick=()=>confirm.close();
    byId('casino-confirm-go').onclick=async()=>{
      confirm.close();
      const reply=await send('mega-slot-start',{plan:agreed});
      if(reply?.slotExecution)takeExec(reply.slotExecution);
      else autoStatus.textContent=reply?.error||'没有连上游戏页，请刷新后再试。';
    };
    stop.onclick=async()=>{
      const reply=await send('mega-slot-stop');
      if(reply?.slotExecution)takeExec(reply.slotExecution);
      void refreshSlots(true);
    };
    function select(next){
      mode=next;
      for(const id of ['slots','pusher']){
        byId('casino-'+id+'-tab').setAttribute('aria-pressed',String(id===mode));
        byId('casino-'+id).hidden=id!==mode;
      }
      void refresh();
    }
    async function refreshPusher(){
      if(pusherBusy)return;
      pusherBusy=true;
      let result;
      try{result=await send('mega-casino',{mode});}
      finally{pusherBusy=false;}
      if(module.hidden||mode!=='pusher')return;
      const stamp=JSON.stringify(result);
      if(stamp===pusherStamp)return;
      pusherStamp=stamp;
      if(!result?.pusher){
        pusherOutput.replaceChildren(build('p',result?.error||'打开游戏页。首次安装后刷新一次。'));
        return;
      }
      const data=result.pusher;
      const card=block('胡地进化石');
      const caption=build('div',null,'pusher-title');
      caption.append(build('strong',data.completed?'普通和异色均已获得':data.onBoard?'已上台 · 等待推出':'约再投 '+fmt(data.throws)+' 次上台'),
        build('span',fmt(data.count)+' / '+fmt(data.goal)+' 有效投币'));
      const meter=build('progress',null,'pusher-progress');
      meter.max=data.goal;
      meter.value=data.count;
      meter.setAttribute('aria-label','胡地进化石上台进度');
      card.append(caption,meter,build('p','普通 '+(data.ownedNormal?'已获得':'未获得')+' · 异色 '+(data.ownedShiny?'已获得':'未获得')));
      pusherOutput.replaceChildren(card);
    }
    async function refreshSlots(force=false){
      if(!configReady||slotsBusy||(!force&&!form.checkValidity()))return;
      slotsBusy=true;
      const inputRevision=slotInputRevision;
      const budgetRaw=byId('casino-budget').value;
      const budget=budgetRaw===''?null:Math.max(0,Math.floor(Number(budgetRaw)||0));
      const rawCount=Math.floor(Number(byId('casino-count').value)||50);
      const count=Math.max(1,Math.min(5000,rawCount));
      if(!output.firstChild)slotStatus.textContent='正在读取本地存档…';
      // 转的时候只问进度，方案等转完再重算
      const brief=!!exec?.running&&!!lastSlotsResult;
      let result;
      try{
        result=await send('mega-casino',{mode:'slots',brief,count,
          budget,use:config.use,goal:goalNow()?.price||0,mult:Number(byId('casino-mult').value),revision:slotRevision});
      }finally{slotsBusy=false;}
      if(result)takeExec(result.slotExecution);
      if(module.hidden||mode!=='slots')return;
      if(inputRevision!==slotInputRevision){void refreshSlots(true);return;}
      if(result?.unchanged)return;
      if(!result?.spins){
        slotRevision=null;
        lastSlotsResult=null;
        slotStatus.textContent=result?.error||'打开游戏页。首次安装后刷新一次。';
        planList.replaceChildren();
        output.replaceChildren();
        drawAuto();
        return;
      }
      slotRevision=result.revision;
      lastSlotsResult=result;
      const before=goalNow()?.price;
      await readShop();
      // 目标的价钱是这时才读到的，或者刚变过：方案按新的再算一次
      if(goalNow()?.price!==before){void refreshSlots(true);return;}
      slotStatus.textContent=holding(result.money,result.coins);
      drawPlans();
      showSlots(result);
    }
    function refresh(){
      if(module.hidden)return exec?.running?refreshSlots(true):undefined;
      return mode==='pusher'?refreshPusher():refreshSlots();
    }
    byId('casino-slots-tab').onclick=()=>select('slots');
    byId('casino-pusher-tab').onclick=()=>select('pusher');
    form.addEventListener('input',()=>{
      slotInputRevision++;
      clearTimeout(slotInputTimer);
      slotInputTimer=setTimeout(()=>void refresh(),180);
    });
    form.addEventListener('submit',event=>{
      event.preventDefault();
      void refresh();
    });
    return {refresh};
  }
  window.MegaCasinoPanel={setup};
})();
