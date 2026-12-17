(() => {
  'use strict';
  const byId=id=>document.getElementById(id);
  const form=byId('casino-form');
  const output=byId('casino-slot-results');
  const recommendations=byId('casino-recommendations');
  const slotStatus=byId('casino-slot-status');
  const pusherOutput=byId('casino-pusher-results');
  const symbols={seven:'7',bar:'BAR',pika:'皮',magneti:'磁',psy:'鸭',koki:'贝',berry:'莓'};
  const symbolNames={seven:'7',bar:'BAR',pika:'皮卡丘',magneti:'小磁怪',psy:'可达鸭',koki:'大舌贝',berry:'蔓莓果'};
  const fmt=value=>Number(value).toLocaleString('zh-CN',{maximumFractionDigits:2});
  const money=value=>'₽ '+fmt(value);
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
  const describe=(mult,spins,cost,coins)=>'×'+mult+' 转 '+spins+' 次 · '+money(cost)+' · '+fmt(coins)+' 枚代币';
  const SLOT_RUN_TIP='按点击瞬间左侧「最赚方案」的倍率与转数锁定并自动连转，跑完即停；执行期间无视预测方案变动，可随时点击停止。需先打开游戏内老虎机页面。';
  function showRecommendations(result,handlers){
    const {peak,affordable,full,next}=result.recommendation;
    const exec=result.slotExecution||{running:false,mult:0,done:0,count:0,message:''};
    const section=block('哪个倍率最赚（未来 '+result.count+' 转）');
    section.classList.add('slot-recommendation');
    function option(label,badge,title,line){
      const box=build('div',null,'slot-option');
      const heading=build('div',null,'slot-option-heading');
      heading.append(build('span',label));
      if(badge)heading.append(build('span',badge));
      box.append(heading,build('strong',title),build('p',line));
      section.append(box);
      return box;
    }
    if(peak||exec.running){
      const box=build('div',null,'slot-option');
      const heading=build('div',null,'slot-option-heading');
      heading.append(build('span','最赚方案（最佳停手点）'));
      if(peak){
        const badge=peak.hasSeven?'含 777':peak.hasBar?'含 BAR':fmt(peak.ratio)+'× 理论';
        heading.append(build('span',badge));
      }
      const body=build('div',null,'slot-option-body');
      const main=build('div',null,'slot-option-main');
      if(peak){
        const enough=peak.cost<=result.budget;
        main.append(
          build('strong','×'+peak.mult+' 连转 '+peak.stop+' 转后停手'),
          build('p','花 '+money(peak.cost)+' · 得 '+fmt(peak.coins)+' 枚 · '+fmt(peak.per10k)+' 枚/万₽（理论 '+fmt(peak.ratio)+'×）')
        );
        const note=enough?(result.budget===result.money?'余额足够':'预算足够'):
          affordable?'预算内最赚 · ×'+affordable.mult+' 连转 '+affordable.stop+' 转 · '+fmt(affordable.per10k)+' 枚/万₽':'当前预算不足';
        const detail=build('p',note,'slot-afford');
        detail.dataset.short=String(!enough);
        main.append(detail);
      }else{
        main.append(build('strong','×'+exec.mult+' 连转 '+exec.count+' 转进行中'),build('p','已锁定本次倍率与转数，执行期间无视预测变动。'));
      }
      const wrap=build('div',null,'slot-run-wrap');
      const btn=build('button',null,'slot-run-btn btn-has-tip');
      btn.type='button';
      if(exec.running){
        btn.classList.add('running');
        btn.append(build('span','停止 ('+exec.done+'/'+exec.count+')'));
        const tip=build('span','ⓘ','info-tip tip-right');
        tip.dataset.tip=SLOT_RUN_TIP;
        tip.setAttribute('aria-hidden','true');
        btn.append(tip);
        btn.onclick=()=>handlers?.onStop?.();
      }else{
        btn.classList.add('primary');
        btn.append(build('span','×'+peak.mult+' · '+peak.stop+'转'));
        const tip=build('span','ⓘ','info-tip tip-right');
        tip.dataset.tip=SLOT_RUN_TIP;
        tip.setAttribute('aria-hidden','true');
        btn.append(tip);
        const lockedMult=peak.mult, lockedCount=peak.stop;
        btn.onclick=()=>handlers?.onStart?.(lockedMult,lockedCount);
      }
      wrap.append(btn);
      if(exec.message){
        wrap.append(build('span',exec.message,'slot-run-note'));
      }
      body.append(main,wrap);
      box.append(heading,body);
      section.append(box);
    }else section.append(build('p','预测范围内没有中奖结果。'));
    option('跑满 '+result.count+' 转最赚',(full.diffPct>=0?'+':'')+full.diffPct.toFixed(1)+'%',
      '×'+full.mult+' · 每万₽ '+fmt(full.per10k)+' 枚',
      '总花 '+money(full.totalCost)+' · 得 '+fmt(full.totalCoins)+' 枚');
    if(next){
      const badge=next.tier==='jackpot'?'777':next.tier==='big'?'BAR':'中奖';
      option('下一转可中奖',badge,'×'+next.mult+' 下一转可得 '+fmt(next.pay)+' 枚',
        next.wins.map(win=>symbolNames[win.sym]+' ×'+win.n).join(' ＋ '));
    }else section.append(build('p',peak?'下一转 6 个倍率均未中奖，可参考上方最佳停手点。':'下一转 6 个倍率均未中奖。'));
    recommendations.replaceChildren(section);
  }
  function showSlots(result,handlers){
    showRecommendations(result,handlers);
    const plan=foldBlock('预算计划','slots-plan');
    if(result.plan.bestSingle){
      const best=result.plan.bestSingle;
      plan.append(build('p','单倍率最多代币 · '+describe(best.mult,best.spins,best.cost,best.coins)));
    }
    if(result.bestBig){
      const big=result.bestBig;
      plan.append(build('p',(big.isSeven?'追 777':'追 BAR')+' · '+describe(big.mult,big.stop,big.cost,big.coins)));
    }
    if(result.plan.combo.length){
      plan.append(build('p','组合计划 · '+money(result.plan.comboCost)+' · '+fmt(result.plan.comboCoins)+' 枚代币'));
      const steps=build('ol');
      for(const step of result.plan.combo)steps.append(build('li',describe(step.mult,step.spins,step.cost,step.coins)));
      plan.append(steps);
    }
    plan.append(table(['倍率','预算内转数','花费','预计代币','每万回报'],
      result.plan.rows.map(row=>['×'+row.mult,row.spins+(row.capped?'（上限）':''),money(row.cost),fmt(row.coins),fmt(row.per10k)])));
    const forecast=foldBlock('各倍率未来 '+result.count+' 转','slots-forecast');
    forecast.append(table(['倍率','首个 777','首个 BAR','总花费','预计代币'],
      result.outlook.map(row=>['×'+row.mult,hit(row.firstSeven),hit(row.firstBar),money(row.totalCost),fmt(row.totalCoins)])));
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
    output.replaceChildren(plan,forecast,details);
  }
  function setup(send){
    let slotRevision=null;
    let slotInputRevision=0;
    let slotsBusy=false;
    let slotInputTimer;
    let slotPollTimer=null;
    let lastExecStamp='';
    let lastSlotsResult=null;
    let mode='slots';
    let pusherBusy=false;
    let pusherStamp='';
    const module=byId('casino-module');
    function syncPoll(running){
      if(running&&!slotPollTimer){
        slotPollTimer=setInterval(()=>{if(!module.hidden&&mode==='slots')void refreshSlots(true);},450);
      }else if(!running&&slotPollTimer){
        clearInterval(slotPollTimer);
        slotPollTimer=null;
      }
    }
    const slotHandlers={
      onStart:async(mult,count)=>{
        const res=await send('mega-slot-start',{mult,count});
        if(lastSlotsResult&&res?.slotExecution){
          lastSlotsResult={...lastSlotsResult,slotExecution:res.slotExecution};
          lastExecStamp=JSON.stringify(res.slotExecution);
          showRecommendations(lastSlotsResult,slotHandlers);
          syncPoll(!!res.slotExecution.running);
        }
        void refreshSlots(true);
      },
      onStop:async()=>{
        const res=await send('mega-slot-stop');
        if(lastSlotsResult&&res?.slotExecution){
          lastSlotsResult={...lastSlotsResult,slotExecution:res.slotExecution};
          lastExecStamp=JSON.stringify(res.slotExecution);
          showRecommendations(lastSlotsResult,slotHandlers);
          syncPoll(false);
        }
        void refreshSlots(true);
      }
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
      if(slotsBusy||(!force&&!form.checkValidity()))return;
      slotsBusy=true;
      const inputRevision=slotInputRevision;
      const budgetRaw=byId('casino-budget').value;
      const budget=budgetRaw===''?null:Math.max(0,Math.floor(Number(budgetRaw)||0));
      const rawCount=Math.floor(Number(byId('casino-count').value)||50);
      const count=Math.max(1,Math.min(5000,rawCount));
      if(!output.firstChild)slotStatus.textContent='正在读取本地存档…';
      let result;
      try{
        result=await send('mega-casino',{mode:'slots',count,
          budget,mult:Number(byId('casino-mult').value),revision:force?null:slotRevision});
      }finally{slotsBusy=false;}
      if(inputRevision!==slotInputRevision||module.hidden||mode!=='slots')return;
      const execStamp=JSON.stringify(result?.slotExecution||null);
      syncPoll(!!result?.slotExecution?.running);
      if(result?.unchanged){
        if(lastSlotsResult&&execStamp!==lastExecStamp){
          lastExecStamp=execStamp;
          lastSlotsResult={...lastSlotsResult,slotExecution:result.slotExecution};
          showRecommendations(lastSlotsResult,slotHandlers);
        }
        return;
      }
      if(!result?.spins){
        slotRevision=null;
        lastSlotsResult=null;
        slotStatus.textContent=result?.error||'打开游戏页。首次安装后刷新一次。';
        recommendations.replaceChildren();
        output.replaceChildren();
        return;
      }
      slotRevision=result.revision;
      lastExecStamp=execStamp;
      lastSlotsResult=result;
      slotStatus.textContent='当前金钱 '+money(result.money)+' · 手上代币 '+fmt(result.coins)+' 枚';
      showSlots(result,slotHandlers);
    }
    function refresh(){
      if(module.hidden)return;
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
