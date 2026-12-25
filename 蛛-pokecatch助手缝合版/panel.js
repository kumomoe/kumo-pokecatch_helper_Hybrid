(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const extVer=(()=>{try{return chrome.runtime?.getManifest?.()?.version||'0';}catch{return '0';}})();
  const riskWarning=byId('risk-warning');
  const riskConfirm=byId('risk-warning-confirm');
  const riskWarningKey='megaCommunityRulesConfirmed_'+extVer;
  const riskGate=window.SpiderPanelNotices.setupRules(riskWarning,riskConfirm);
  let riskConfirmed=false;
  const releaseNotes=byId('release-notes');
  const releaseConfirm=byId('release-notes-confirm');
  const releaseNotesKey='megaReleaseNotesConfirmed_'+extVer;
  let releaseConfirmed=false;
  riskWarning.addEventListener('cancel',event=>event.preventDefault());
  releaseNotes.addEventListener('cancel',event=>event.preventDefault());
  riskConfirm.addEventListener('click',async()=>{
    if(!riskGate.canConfirm())return;
    riskGate.setSaving(true);
    try{
      await chrome.storage.local.set({[riskWarningKey]:true});
      riskConfirmed=true;
      riskWarning.close();
      if(!releaseConfirmed&&!releaseNotes.open)releaseNotes.showModal();
    }catch{
      byId('risk-warning-error').hidden=false;
    }finally{
      riskGate.setSaving(false);
    }
  });
  releaseConfirm.addEventListener('click',async()=>{
    releaseConfirm.disabled=true;
    try{
      await chrome.storage.local.set({[releaseNotesKey]:true});
      releaseConfirmed=true;
      releaseNotes.close();
    }catch{
      byId('release-notes-error').hidden=false;
    }finally{
      releaseConfirm.disabled=false;
    }
  });
  const list = byId('list');
  const search = byId('search');
  const rewardSwitch=byId('auto-confirm-reward');
  rewardSwitch.onchange=async()=>{
    rewardSwitch.disabled=true;
    try{await chrome.storage.local.set({megaAutoConfirmReward:rewardSwitch.checked});}
    catch{rewardSwitch.checked=!rewardSwitch.checked;}
    finally{rewardSwitch.disabled=false;}
  };
  const autoOptimizeBtn=byId('auto-optimize-raid');
  let autoOptimizeRaid=true;
  autoOptimizeBtn.onclick=async()=>{
    const next=!autoOptimizeRaid;
    autoOptimizeRaid=next;
    autoOptimizeBtn.setAttribute('aria-pressed',String(next));
    try{await chrome.storage.local.set({megaAutoOptimizeRaid:next});}
    catch{
      autoOptimizeRaid=!next;
      autoOptimizeBtn.setAttribute('aria-pressed',String(autoOptimizeRaid));
    }
  };
  const autoBerryBtn=byId('auto-eat-berry');
  let autoEatBerry=false;
  const compactToggleBtn=byId('mega-compact-toggle');
  let compactView=false;
  if(compactToggleBtn){
    compactToggleBtn.onclick=()=>{
      compactView=!compactView;
      compactToggleBtn.setAttribute('aria-pressed',String(compactView));
      list.classList.toggle('is-compact',compactView);
      fingerprint='';
      cardsFingerprint='';
      render();
      void chrome.storage.local.set({megaCompactView:compactView}).catch(()=>{});
    };
  }
  window.spiderConfirm=(title,message)=>new Promise(resolve=>{
    const dlg=document.getElementById('spider-confirm');
    const tEl=document.getElementById('spider-confirm-title');
    const mEl=document.getElementById('spider-confirm-msg');
    const cancelBtn=document.getElementById('spider-confirm-cancel');
    const goBtn=document.getElementById('spider-confirm-go');
    if(!dlg||!tEl||!mEl||!cancelBtn||!goBtn){resolve(true);return;}
    tEl.textContent=title||'请确认';
    mEl.textContent=message||'';
    const done=ok=>{
      cancelBtn.onclick=null;
      goBtn.onclick=null;
      dlg.oncancel=null;
      if(dlg.open)dlg.close();
      resolve(ok);
    };
    cancelBtn.onclick=()=>done(false);
    goBtn.onclick=()=>done(true);
    dlg.oncancel=e=>{e.preventDefault();done(false);};
    dlg.showModal();
  });
  if(autoBerryBtn){
    autoBerryBtn.onclick=async()=>{
      const next=!autoEatBerry;
      if(next&&!(await window.spiderConfirm('开启自动吃果', '此功能可能造成大量果子浪费，谨慎使用。')))return;
      autoEatBerry=next;
      autoBerryBtn.setAttribute('aria-pressed',String(next));
      try{await chrome.storage.local.set({megaAutoEatBerry:next});}
      catch{
        autoEatBerry=!next;
        autoBerryBtn.setAttribute('aria-pressed',String(autoEatBerry));
      }
    };
  }
  const sortButtons=document.querySelectorAll('[data-queue-sort]');
  const domain = /^https:\/\/pokecatch-online\.(app|pages\.dev|netlify\.app)\//;
  const sources=window.MegaSources;
  const {canQueue,orderQueue,matchesPrediction,geodeKeys:geodes}=window.MegaStoneRules;
  const geodeKeys=new Set(geodes);
  const eventVariants=new Map(sources.raids.map(event=>[event.key,event.shiny?['shiny']:['normal','shiny']]));
  for(const stone of window.MEGA_STONES){
    if(stone.s.some(source=>source.t==='raid'))eventVariants.set(stone.k,['normal','shiny']);
  }
  const names = new Map(window.MEGA_STONES.map(stone => [stone.k,stone.z]));
  const variantLabel={normal:'普通',shiny:'异色'};
  const targetId=target=>target.key+':'+target.variant;
  const labels = {fixed:'获取固定奖励',raid:'一键挑战',wild:'一键刷取',spot:'一键刷取',geode:'开启至尊晶洞',nursery:'开始孵化',pusher:'开启自动投币',weekly:'挑战本周 Mega',tower:'挑战对战塔'};
  const floating=window.parent!==window;
  const hostOrigin=floating?(location.ancestorOrigins?.[0]||new URL(document.referrer).origin):'';
  const replies=new Map();
  let messageId=0;
  let tab;
  let filter='all';
  let variantFilter='both';
  let state;
  let fingerprint='';
  let cardsFingerprint='';
  let busy=false;
  let targets=[];
  let queueSort={interleave:false,cycleInterleave:false,giant:false,weather:false,shiny:false,direction:''};
  let overviewSort={col:'default',dir:'asc'};
  let dragTarget='';
  let renderedEntries=[];
  let visibleTargets=[];
  let allTargets=[];
  let savedView=null;
  let viewSaveTimer;
  let panelExposed=true;
  let lastActiveKey=null;
  const megaModule=byId('mega-module');
  const casinoModule=byId('casino-module');
  const mineModule=byId('mine-module');
  const blockModule=byId('pokeblock-module');
  const helpModule=byId('help-module');
  const updateModule=byId('update-module');
  const eliteModule=byId('elite-module');
  const coyoteModule=byId('coyote-module');
  const craftModule=byId('craft-module');
  const sellModule=byId('sell-module');
  const loopModule=byId('loop-module');
  const candyModule=byId('candy-module');
  const filterModule=byId('filter-module');
  const banModule=byId('ban-module');
  const eggModule=byId('egg-module');
  const railEditModule=byId('rail-edit-module');
  const updatePanel=window.SpiderUpdatePanel.setup();
  const panelNotices=window.SpiderPanelNotices.setup({
    isVisible:()=>panelExposed&&!document.hidden&&riskConfirmed&&releaseConfirmed,
    mineIsOpen:()=>!mineModule.hidden,
    getUpdate:updatePanel.getAvailableUpdate,
    showUpdates:()=>chooseModule('update')
  });
  const coyote=window.SpiderCoyoteControl.setup(send);
  const craft=window.SpiderCraftPanel.setup(send);
  const sell=window.SpiderSellPanel.setup(send);
  const loop=window.SpiderLoopPanel.setup(send);
  const candy=window.SpiderCandyPanel.setup(send);
  const filterPanel=window.SpiderFilterPanel.setup();
  const banPanel=window.SpiderBanPanel.setup(send);
  const eggPanel=window.SpiderEggPanel.setup(send);
  const roadPanel=window.SpiderRoadPanel.setup(send,()=>panelExposed&&!eggModule.hidden);
  const spikyDetails=byId('spiky-predict-details'), spikyOutput=byId('spiky-result'), towerOutput=byId('tower-egg-result');
  const spikyOpenKey='spiderSpikyPredictOpen';
  const spikyVisible=()=>panelExposed&&!eggModule.hidden&&spikyDetails.open;
  let spikyBusy=false, spikyStamp='';
  const serverNotice='最近孵出的蛋是由游戏服务器决定的，闪光预测可能不准。';
  function renderTowerEggs(data){
    const tower=data?.tower;
    if(!tower||tower.error){towerOutput.textContent=tower?.error||'暂未读取到对战塔，请刷新游戏页。';return;}
    const states={opened:'已孵出',waiting:'待打开',locked:'未到达'};
    const list=node('div','','tower-egg-list');
    for(const item of tower.rows){
      const row=node('div','','tower-egg-row is-'+item.state);
      row.append(node('span',(item.old?'以前 ':'本周 ')+item.floor+' 层'),node('strong',item.name?'✦ '+item.name:'—'),node('em',states[item.state]));
      list.append(row);
    }
    towerOutput.replaceChildren(list,node('p',data.server?serverNotice:'按现在的收藏计算，开蛋前收到新的闪光，结果可能会变。',data.server?'special-warning':'special-note'));
  }
  async function refreshSpiky(){
    if(spikyBusy||!spikyVisible())return;
    spikyBusy=true;
    try{
      const data=await send('mega-spiky-pichu');
      const stamp=JSON.stringify(data);
      if(!spikyVisible()||stamp===spikyStamp)return;
      spikyStamp=stamp;
      renderTowerEggs(data);
      if(!data||data.error){spikyOutput.textContent=data?.error||'暂未读取到培育屋，请刷新游戏页。';return;}
      const rows=['一直下皮丘蛋，从下一颗算起，第 '+data.next+' 颗是刺刺耳。'];
      if(data.shiny)rows.push('闪光刺刺耳：第 '+data.shiny+' 颗，要由闪光皮卡丘（或闪光雷丘）来下。');
      if(data.berry&&data.berry!==data.shiny)rows.push('同样用闪光亲代，下蛋前再给百变怪喂「'+data.berryName+'」，第 '+data.berry+' 颗就是闪光刺刺耳。');
      if(data.matches.length)rows.push('已经下出来了：培育屋第 '+data.matches.join('、')+' 格就是刺刺耳蛋。');
      if(data.mixed)rows.push('培育屋里还有别的亲代，那一颗可能下成别的蛋。快到时请只留皮卡丘（或雷丘）和百变怪。');
      if(data.owned)rows.push('已持有刺刺耳皮丘，再孵出会转成家族经验。');
      if(data.server)rows.push(serverNotice);
      spikyOutput.replaceChildren(...rows.filter(Boolean).map(line=>node('p',line)));
    }finally{spikyBusy=false;}
  }
  spikyDetails.addEventListener('toggle',()=>{
    void chrome.storage.local.set({[spikyOpenKey]:spikyDetails.open}).catch(()=>{});
    void refreshSpiky();
  });
  void chrome.storage.local.get(spikyOpenKey).then(values=>{if(values[spikyOpenKey]===true)spikyDetails.open=true;}).catch(()=>{});
  const elitePanel=window.SpiderElitePanel.setup(send,{resume:floating});
  const resumeTasks=byId('total-plan-resume');
  const stopTasks=byId('total-plan-stop');
  const planStatus=byId('total-plan-status');
  const resumeKey='spiderRefreshResume';
  const stopKey='spiderStopAllTasksAt';
  function showPlanStatus(text){
    planStatus.textContent=text;
  }
  void chrome.storage.local.get(resumeKey).then(values=>{
    resumeTasks.checked=values[resumeKey]===true;
    resumeTasks.disabled=false;
  }).catch(()=>showPlanStatus('暂时无法读取刷新接续设置'));
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local'&&changes[resumeKey])resumeTasks.checked=changes[resumeKey].newValue===true;
  });
  resumeTasks.onchange=async()=>{
    try{await chrome.storage.local.set({[resumeKey]:resumeTasks.checked});}
    catch{resumeTasks.checked=!resumeTasks.checked;showPlanStatus('刷新接续设置未保存');}
  };
  stopTasks.onclick=async()=>{
    stopTasks.animate(
      [{backgroundColor:'#f5c4bf'}, {backgroundColor:getComputedStyle(stopTasks).backgroundColor}],
      {duration:360,easing:'ease-out'}
    );
    stopTasks.disabled=true;
    showPlanStatus('正在中止自动化任务…');
    try{
      await chrome.storage.local.set({[stopKey]:Date.now()});
      showPlanStatus('已发出全任务中止指令');
    }catch{showPlanStatus('中止指令未发送，请重试');}
    finally{stopTasks.disabled=false;}
  };
  const block=window.MegaPokeblockPanel.setup(send);
  let raidRequestedAt=-Infinity;
  async function refreshRaidShinies(){
    if(performance.now()-raidRequestedAt<15000)return;
    raidRequestedAt=performance.now();
    const response=await send('mega-raid-shinies');
    const message=response?.mons?.length?response.mons.map(mon=>mon.name).join(' '):
      response?.error|| (response?'今日暂无名单':'等待游戏载入');
    const strip=byId('today-raid-shinies');
    if(strip.textContent!==message)strip.textContent=message;
  }
  const casino=window.MegaCasinoPanel.setup(send);
  const mine=window.MegaMinePanel.setup(send);
  window.SpiderMineDebug.setup(send);
  const modules=[
    {key:'mega',el:megaModule,button:byId('toggle-mega')},
    {key:'casino',el:casinoModule,button:byId('toggle-casino')},
    {key:'mine',el:mineModule,button:byId('toggle-mine')},
    {key:'pokeblock',el:blockModule,button:byId('toggle-pokeblock')},
    {key:'elite',el:eliteModule,button:byId('toggle-elite')},
    {key:'craft',el:craftModule,button:byId('toggle-craft')},
    {key:'sell',el:sellModule,button:byId('toggle-sell')},
    {key:'loop',el:loopModule,button:byId('toggle-loop')},
    {key:'candy',el:candyModule,button:byId('toggle-candy')},
    {key:'filter',el:filterModule,button:byId('toggle-filter')},
    {key:'ban',el:banModule,button:byId('toggle-ban')},
    {key:'egg',el:eggModule,button:byId('toggle-egg')},
    {key:'coyote',el:coyoteModule,button:byId('toggle-coyote')},
    {key:'railEdit',el:railEditModule,button:byId('toggle-rail-edit')},
    {key:'totalPlan',el:byId('total-plan-module'),button:byId('toggle-total-plan')},
    {key:'update',el:updateModule,button:byId('toggle-update')},
    {key:'help',el:helpModule,button:byId('toggle-help')},
  ];
  const railCustom=window.SpiderRailCustom.setup(modules);
  let modulePosition;
  let moduleChanged=false;
  function openModule(name){
    const megaWasOpen=!megaModule.hidden;
    if(megaWasOpen&&name!=='mega'){
      modulePosition=readPosition();
      saveView();
    }
    for(const {key,el,button} of modules){
      el.hidden=key!==name;
      button.setAttribute('aria-expanded',String(!el.hidden));
    }
    railCustom.setEditing(name==='railEdit');
    if(name==='mega'&&!megaWasOpen){
      fingerprint='';
      render();
      if(modulePosition)applyPosition(modulePosition);
    }
    if(name==='elite')void elitePanel?.onOpen?.();
    if(name==='casino')void casino.refresh();
    if(name==='mine'){void mine.refresh();void panelNotices.check();}
    if(name==='pokeblock')void block.refresh();
    if(name==='craft')void craft.refresh();
    if(name==='sell')void sell.refresh();
    if(name==='loop')void loop.refresh();
    if(name==='candy')void candy.refresh();
    if(name==='filter')void filterPanel.refresh();
    if(name==='ban')void banPanel.refresh();
    if(name==='egg'){void refreshSpiky();void eggPanel.refresh();void roadPanel.refresh();}
    if(name==='update'){updatePanel.refresh();updatePanel.onView();}
    coyote.setVisible(name==='coyote'&&panelExposed);
  }
  function chooseModule(name){
    moduleChanged=true;
    openModule(name);
    void chrome.storage.local.set({megaOpenModule:name});
  }
  for(const {key,el,button} of modules){
    button.onclick=()=>chooseModule(el.hidden?key:'');
  }
  if(floating){
    document.body.classList.add('embedded');
    window.addEventListener('message',event=>{
      if(event.origin!==hostOrigin||event.source!==window.parent)return;
      if(event.data?.type==='mega-frame-response')replies.get(event.data.id)?.(event.data.state);
      if(event.data?.type==='mega-sweep-resume-ready')elitePanel.resumeSweep();
      if(event.data?.type==='mega-frame-collapsed'){saveView();panelExposed=false;coyote.setVisible(false);}
      if(event.data?.type==='mega-frame-opened'){panelExposed=true;coyote.setVisible(!coyoteModule.hidden);void poll();updatePanel.onOpen();}
    });
  }

  async function send(type,data={}){
    const request={type,...data};
    if(floating)return new Promise(resolve=>{
      const id=++messageId;
      const deadline=setTimeout(()=>{replies.delete(id);resolve(null);},type.startsWith('mega-road-')?20000:type==='mega-verify'?5000:type==='mega-elite-apply'&&data.options?.lent!==true?8000:type==='mega-pokeblock'&&data.options?.op==='feed'?62000:type==='mega-mine-calc-debug-log'?20000:type==='mega-mine-calc-lend'||data.options?.lent===true?46000:1800);
      replies.set(id,state=>{clearTimeout(deadline);replies.delete(id);resolve(state);});
      window.parent.postMessage({type:'mega-frame-request',id,request},hostOrigin);
    });
    if(!tab)return null;
    try{return await chrome.tabs.sendMessage(tab.id,request);}
    catch{return null;}
  }
  function node(tag,text,className){
    const item=document.createElement(tag);
    if(text)item.textContent=text;
    if(className)item.className=className;
    return item;
  }
  function displayedVariant(item){
    return filter==='fixed'?item.eventVariant:item.nextVariant;
  }
  function passesVariant(item,key){
    if(filter!=='all'&&geodeKeys.has(key)!==(filter==='geode'))return false;
    const allowed=filter==='fixed'?eventVariants.get(key)||[]:Object.keys(variantLabel);
    const next=displayedVariant(item);
    return (variantFilter==='both'||next===variantFilter)
      &&(next?allowed.includes(next)&&!item[next]:allowed.some(variant=>!item[variant]));
  }
  function decision(item){
    const variant=displayedVariant(item);
    return variant?item.variants?.[variant]||item:item;
  }
  function remainingAttempts(item){
    if(decision(item).mode==='fixed')return 1;
    const variant=displayedVariant(item);
    if(item.hatchProgress&&variant)return item.hatchProgress.goal-item.hatchProgress[variant];
    return Number.isFinite(item.prediction?.left)?item.prediction.left:Number.MAX_SAFE_INTEGER;
  }
  function editTargets(next){
    targets=sortTargets(next);
    void chrome.storage.local.set({megaBatchTargets:targets,megaQueueSort:queueSort});
    render();
    if(state?.queue?.running)void send('mega-queue-edit',{targets,queueSort,weatherFirst:queueSort.weather}).then(sync);
  }
  function rememberView(){
    if(!floating||!state?.connected||savedView||megaModule.hidden)return;
    clearTimeout(viewSaveTimer);
    viewSaveTimer=setTimeout(saveView,160);
  }
  function readPosition(){
    const edge=list.getBoundingClientRect().top;
    const first=[...list.children].find(card=>card.dataset.key&&card.getBoundingClientRect().bottom>edge);
    return {pageScroll:document.scrollingElement.scrollTop,listScroll:list.scrollTop,
      card:first?.dataset.key,offset:first?first.getBoundingClientRect().top-edge:0};
  }
  function saveView(){
    if(!floating||!state?.connected||savedView||megaModule.hidden)return;
    void chrome.storage.local.set({megaFloatingView:{filter,variantFilter,query:search.value,
      expanded:byId('queue-details').open,...readPosition()}});
  }
  function applyPosition(view){
    document.scrollingElement.scrollTop=Number(view.pageScroll)||0;
    list.scrollTop=Number(view.listScroll)||0;
    const card=[...list.children].find(item=>item.dataset.key===view.card);
    if(card)list.scrollTop+=card.getBoundingClientRect().top-list.getBoundingClientRect().top-(Number(view.offset)||0);
  }
  function addTargets(additions){
    const selected=new Set(targets.map(targetId));
    return [...targets,...additions.filter(target=>!selected.has(targetId(target)))];
  }
  function moveTarget(fromId,toId){
    const copy=[...sortTargets(targets)];
    const from=copy.findIndex(target=>targetId(target)===fromId);
    const to=copy.findIndex(target=>targetId(target)===toId);
    if(from===to||from<0||to<0||to>=copy.length)return;
    copy.splice(to,0,copy.splice(from,1)[0]);
    queueSort={...queueSort,shiny:false,direction:''};
    editTargets(copy);
  }
  function queueAttempts(item,variant){
    if(item?.[variant])return {left:0,unit:'次'};
    if((item?.variants?.[variant]||item)?.mode==='fixed'&&variant==='normal')return {left:1,unit:'次领取'};
    const next=item?.prediction;
    if(item&&matchesPrediction(next,item.key,variant))return next;
    return null;
  }
  function sortTargets(entries,statuses=new Map((state?.stones||[]).map(item=>[item.key,item]))){
    return orderQueue(entries,queueSort,({key,variant})=>queueAttempts(statuses.get(key),variant)?.left??null);
  }
  function renderOrder(statuses){
    const list=byId('queue-order');
    const cycle=state?.queue?.mode==='spot';
    const rows=(cycle?state.queue.targets:sortTargets(targets,statuses)).map(target=>{
      const item=statuses.get(target.key);
      const count=queueAttempts(item,target.variant);
      const variant=item?.variants?.[target.variant];
      const done=!!item?.[target.variant];
      const active=state?.job===target.key&&state?.jobVariant===target.variant;
      const reason=variant?.queueReason??(variant&&!variant.ready?variant.reason:'');
      const next=variant?.queueNextVariant;
      const prediction=item?.prediction;
      const nextCount=matchesPrediction(prediction,target.key,next)?prediction:!item?.[next]?queueAttempts(item,next):null;
      const other=next&&next!==target.variant?{variant:next,count:nextCount}:null;
      const priority=done?4:reason&&!active?3:variant?.queuePriority===0?0:
        queueSort.weather&&variant?.queuePriority===1?1:2;
      return {target,done,active,count,other,reason,priority,autoTeam:variant?.autoTeam,cool:prediction?.cool};
    }).sort((a,b)=>{
      if(cycle)return Number(b.active)-Number(a.active)||Number(a.done)-Number(b.done);
      if(a.priority!==b.priority)return a.priority-b.priority;
      if(a.priority!==0)return 0;
      return Number(b.target.variant==='shiny')-Number(a.target.variant==='shiny')
        ||(a.count?.left??Number.MAX_SAFE_INTEGER)-(b.count?.left??Number.MAX_SAFE_INTEGER);
    });
    const signature=JSON.stringify([cycle,rows]);
    if(signature===list.dataset.signature||dragTarget)return;
    list.dataset.signature=signature;
    const scroll=list.scrollTop;
    list.replaceChildren();
    for(const [index,{target,done,active,count,other,reason,priority,autoTeam,cool}] of rows.entries()){
      const row=node('li','',cycle?'queue-entry cycle':'queue-entry');
      row.dataset.target=targetId(target);
      row.draggable=!cycle;
      const description=node('span',names.get(target.key)+' · 目标 '+variantLabel[target.variant]);
      if(other&&!done&&!active){
        const otherCount=other.count?'（'+other.count.left+' '+(other.count.unit||'次')+'）':'';
        description.append(node('span',' · 下一颗 '+variantLabel[other.variant]+otherCount,'queue-attempts'));
      }else description.append(node('span',' · '+(count?count.left+' '+(count.unit||'次'):'次数待确认'),'queue-attempts'));
      if(active||done)description.append(active?' · 刷取中':' · 已取得');
      else if(reason){
        const label=other&&reason==='下一颗进化石的版本暂不匹配'?'等待'+variantLabel[target.variant]:
          reason.includes('未开放')?'限时事件未开放':'当前不可刷';
        const unavailable=node('span',' · '+label,'queue-unavailable');
        unavailable.title=reason;
        description.append(unavailable);
      }else if(cycle&&cool>0)description.append(node('span',' · 冷却还差 '+cool+' 场','queue-attempts'));
      else if(autoTeam)description.append(node('span',' · 轮到时自动配队','queue-attempts'));
      if(cycle){row.append(description);list.append(row);continue;}
      row.append(node('span','⠿','grip'),description);
      for(const [caption,offset,help] of [['↑',-1,'提高优先级'],['↓',1,'降低优先级']]){
        const neighbor=rows[index+offset];
        const arrow=node('button',caption,'queue-arrow');
        arrow.type='button';arrow.disabled=neighbor?.priority!==priority;
        arrow.setAttribute('aria-label',help+' '+names.get(target.key));
        arrow.onclick=()=>moveTarget(targetId(target),targetId(neighbor.target));
        row.append(arrow);
      }
      const remove=node('button','×','queue-arrow');
      remove.type='button';remove.setAttribute('aria-label','移除 '+names.get(target.key));
      remove.onclick=()=>editTargets(targets.filter(entry=>targetId(entry)!==targetId(target)));
      row.append(remove);
      list.append(row);
    }
    list.scrollTop=scroll;
  }
  function hatchBars(progress){
    const group=node('div','','hatch-progress');
    group.setAttribute('role','group');
    group.setAttribute('aria-label','差不多娃娃进化石孵蛋进度');
    for(const [variant,label] of Object.entries(variantLabel)){
      const entry=node('div','','hatch-meter '+variant);
      const caption=node('div','','hatch-caption');
      caption.append(node('span',label),node('span',`${progress[variant]} / ${progress.goal} 颗`));
      const bar=node('progress');
      bar.max=progress.goal;
      bar.value=progress[variant];
      bar.setAttribute('aria-label',label+'差不多娃娃已计入的孵蛋数量');
      entry.append(caption,bar);
      group.append(entry);
    }
    return group;
  }
  const overviewTopUnits=new Set(['场有效击败','次地点判定','场胜利']);
  function overviewCell(item,variant){
    const rem=item.remaining?.[variant];
    if(!rem||rem.owned||!Number.isFinite(rem.left)||rem.left<=0)return null;
    return {left:rem.left,top:overviewTopUnits.has(rem.unit)};
  }
  function sortOverviewEntries(entries){
    const indexed=entries.map((entry,index)=>({
      entry,index,
      normal:overviewCell(entry.item,'normal'),
      shiny:overviewCell(entry.item,'shiny')
    }));
    const col=overviewSort.col;
    const dir=overviewSort.dir==='desc'?-1:1;
    const otherCol=col==='normal'?'shiny':'normal';
    indexed.sort((a,b)=>{
      if(col==='default'){
        const aTier=(a.normal?.top||a.shiny?.top)?0:(a.normal||a.shiny?1:2);
        const bTier=(b.normal?.top||b.shiny?.top)?0:(b.normal||b.shiny?1:2);
        if(aTier!==bTier)return aTier-bTier;
        return a.index-b.index;
      }
      const ac=a[col], bc=b[col];
      const ao=a[otherCol], bo=b[otherCol];
      const aBucket=ac?(ac.top?0:1):(ao?(ao.top?2:3):4);
      const bBucket=bc?(bc.top?0:1):(bo?(bo.top?2:3):4);
      if(aBucket!==bBucket)return aBucket-bBucket;
      if((aBucket===0||aBucket===1)&&ac.left!==bc.left)return (ac.left-bc.left)*dir;
      return a.index-b.index;
    });
    return indexed;
  }
  function progressTable(entries){
    const table=node('table','','completed-table');
    table.classList.add('overview-table');
    table.setAttribute('aria-label','进化石剩余次数');
    const heading=table.createTHead().insertRow();
    const cols=[
      {key:'default',label:'进化石',title:'点击恢复默认排序（已完成与不可完成沉底）'},
      {key:'normal',label:'普通剩余',title:'点击按普通剩余次数排序（再次点击切换升序/降序）'},
      {key:'shiny',label:'异色剩余',title:'点击按异色剩余次数排序（再次点击切换升序/降序）'}
    ];
    for(const col of cols){
      const cell=node('th');
      cell.scope='col';
      const active=overviewSort.col===col.key;
      const btn=node('button','','overview-sort-btn');
      btn.type='button';
      btn.title=col.title;
      if(active)btn.classList.add('active');
      const arrow=col.key==='default'?'':(active?(overviewSort.dir==='desc'?' ↓':' ↑'):' ↕');
      btn.textContent=col.label+arrow;
      if(active&&col.key!=='default')cell.setAttribute('aria-sort',overviewSort.dir==='desc'?'descending':'ascending');
      btn.onclick=()=>{
        if(col.key==='default'){
          overviewSort={col:'default',dir:'asc'};
        }else if(overviewSort.col===col.key){
          overviewSort={col:col.key,dir:overviewSort.dir==='asc'?'desc':'asc'};
        }else{
          overviewSort={col:col.key,dir:'asc'};
        }
        render();
      };
      cell.append(btn);
      heading.append(cell);
    }
    const body=table.createTBody();
    for(const {entry:{stone,item},normal,shiny} of sortOverviewEntries(entries)){
      const row=body.insertRow();
      if(normal===null&&shiny===null)row.classList.add('overview-done');
      const name=node('th',stone.z);
      name.scope='row';
      row.append(name);
      for(const variant of Object.keys(variantLabel)){
        const remaining=item.remaining?.[variant];
        const cell=node('td',remaining?String(remaining.left):'—');
        {
          if(remaining?.owned)cell.title='已取得';
          else if(remaining){
            if(remaining.left===0)cell.title='已满足条件，等待领取或结算';
            cell.append(node('small',remaining.unit));
            if(remaining.afterGift)cell.append(node('small','领普通奖励后','via-gift'));
          }else cell.title='当前没有可确认的剩余次数';
        }
        row.append(cell);
      }
    }
    return table;
  }
  function render(){
    const query=search.value.trim().toLowerCase();
    const stamp=JSON.stringify([state,filter,variantFilter,query,busy,targets,queueSort,overviewSort,compactView]);
    if(stamp===fingerprint)return;
    fingerprint=stamp;
    const statuses=new Map((state?.stones||[]).map(item=>[item.key,item]));
    const activeKey=state?.job||'';
    const active=window.MEGA_STONES.find(stone=>stone.k===activeKey);
    const activeVariant=state?.jobVariant||statuses.get(activeKey)?.nextVariant;
    const overview=filter==='overview';
    const autoScroll=!overview&&!!active&&lastActiveKey!==null&&lastActiveKey!==activeKey;
    lastActiveKey=activeKey;
    const count=[...statuses.values()].filter(item=>passesVariant(item,item.key)&&decision(item).ready).length;
    byId('summary').textContent=!state?.connected?'打开游戏页。首次安装后刷新一次。'
      :!state.build?'等待游戏载入'
      :overview?'总览 · 0 已取得或待领取，— 次数待确认'
      :!state.gate?(count+' 个剧情目标可领取 · 其他途径通关后开放'):count+' 个目标当前可刷';
    renderBuildWarning();
    byId('task').textContent=active?`${variantLabel[activeVariant]||'版本待确认'} ${active.p||active.z}刷取中`:state?.message||'待机';
    byId('task').dataset.variant=active?activeVariant||'':'';
    byId('task-step').textContent=active&&state.message&&!state.message.startsWith('开始刷取 ')?state.message:'';
    const running=!!state?.queue?.running;
    const cycle=state?.queue?.mode==='spot';
    byId('task-note').textContent=running?(cycle?'地点循环剩余 ':'队列剩余 ')+state.queue.remaining+' 项'+(state?.job?' · 操作 '+state.turns+' 次':'')
      :state?.job?'保持游戏标签页可见 · 操作计数 '+state.turns:'';
    byId('stop').hidden=!state?.job&&!running;
    if(megaModule.hidden)return;
    byId('queue-count').textContent=cycle?'地点循环 · '+state.queue.remaining+' 项待取得':
      '已勾选 '+targets.length+' 项'+(targets.length?' · 限时事件优先异色，再按剩余次数':'');
    renderOrder(statuses);
    document.querySelector('.variants').hidden=overview;
    const matches=window.MEGA_STONES.map(stone=>({stone,item:statuses.get(stone.k)||{}}))
      .filter(({stone})=>!query||(stone.z+stone.p+stone.k).toLowerCase().includes(query));
    renderedEntries=overview?(state?.connected?matches:[]):matches
      .filter(({stone,item})=>!(item.normal&&item.shiny)
        &&passesVariant(item,stone.k)
        &&(filter!=='ready'||decision(item).ready)&&(filter!=='missing'||!item.done))
      .sort((a,b)=>Number(!!decision(b.item).ready)-Number(!!decision(a.item).ready)
        ||remainingAttempts(a.item)-remainingAttempts(b.item));
    visibleTargets=overview?[]:renderedEntries.flatMap(({stone,item})=>{
      const variant=displayedVariant(item);
      return variant&&canQueue(stone.k)?[{key:stone.k,variant}]:[];
    });
    if(active&&!overview){
      renderedEntries=[{stone:active,item:statuses.get(activeKey)||{}},
        ...renderedEntries.filter(({stone})=>stone.k!==activeKey)];
    }
    byId('start-all').disabled=busy||running||!!state?.job||!state?.connected||!state.build||!targets.length;
    byId('select-all').disabled=busy||cycle||!state?.connected||!visibleTargets.length;
    allTargets=[...statuses.values()].flatMap(item=>canQueue(item.key)
      ?Object.keys(variantLabel).filter(variant=>!item[variant]).map(variant=>({key:item.key,variant})):[]);
    byId('select-both').disabled=busy||cycle||!state?.connected||!allTargets.length;
    byId('clear-selection').disabled=busy||cycle||!targets.length;
    for(const button of sortButtons){
      const mode=button.dataset.queueSort;
      button.disabled=busy||(cycle&&mode!=='giant');
      button.setAttribute('aria-pressed',String(mode==='asc'?mode===queueSort.direction:queueSort[mode]));
    }
    const cardsStamp=JSON.stringify([filter,variantFilter,compactView,targets,activeKey,running,busy,state?.connected,
      overview?overviewSort:null,renderedEntries.map(({stone,item})=>[stone.k,item])]);
    if(cardsStamp===cardsFingerprint)return;
    cardsFingerprint=cardsStamp;
    const previous=floating?readPosition():null;
    const scroll=list.scrollTop;
    list.replaceChildren();
    if(!renderedEntries.length)list.append(node('p','当前筛选没有结果。'));
    if(overview&&renderedEntries.length)list.append(progressTable(renderedEntries));
    for(const {stone,item} of overview?[]:renderedEntries){
      const selectedDecision=decision(item);
      const variant=displayedVariant(item);
      const activeCard=stone.k===activeKey;
      if(compactView){
        const row=node('div','','compact-card'+(selectedDecision.ready?' ready':'')+(activeCard?' is-running':''));
        row.dataset.key=stone.k;
        const cb=document.createElement('input');
        cb.type='checkbox';
        cb.className='compact-check';
        if(variant){
          const target={key:stone.k,variant};
          cb.checked=targets.some(entry=>targetId(entry)===targetId(target));
          cb.disabled=!!item[variant]||!canQueue(stone.k)||!state?.connected;
          cb.onchange=()=>editTargets(cb.checked?[...targets,target]:targets.filter(entry=>targetId(entry)!==targetId(target)));
        }else cb.disabled=true;
        const nameEl=node('strong',stone.z+(variant==='shiny'?' (异色)':''),'compact-name');
        const pred=item.prediction;
        let infoText='';
        if(selectedDecision.mode==='fixed')infoText='固定奖励';
        else if(item.hatchProgress&&variant)infoText='差 '+(item.hatchProgress.goal-item.hatchProgress[variant])+' 蛋';
        else if(pred&&pred.left!=null)infoText=pred.left===0?'已生成':'差 '+pred.left+' '+pred.unit;
        else if(item.done)infoText='已集齐';
        else infoText=selectedDecision.reason||'待确认';
        const infoEl=node('span',infoText,'compact-info');
        const action=node('button','刷取','farm compact-farm');
        action.disabled=!selectedDecision.ready||!!state?.job||running||busy;
        action.onclick=async()=>{
          busy=true;render();
          const result=await send('mega-start',{key:stone.k,variant:variant||'both'});
          busy=false;sync(result);
        };
        row.append(cb,nameEl,infoEl,action);
        list.append(row);
        continue;
      }
      const card=node('article','',selectedDecision.ready?'ready':'');
      card.dataset.key=stone.k;
      const portrait=node('img','','card-portrait');
      portrait.alt='';
      portrait.loading='lazy';
      portrait.decoding='async';
      portrait.src='portraits/'+stone.k+'.png';
      card.append(portrait);
      card.classList.toggle('is-running',activeCard);
      const top=node('div','','top');
      const guide=window.MEGA_GUIDE[stone.k]||{};
      const route=stone.s.find(source=>source.t==='chapter');
      top.append(node('strong',stone.z),node('span',activeCard?'刷取中':selectedDecision.ready?(selectedDecision.mode==='fixed'?'固定奖励':selectedDecision.mode==='wild'?'野外':'固定事件'):item.done?'已集齐':'未就绪','tag'));
      card.append(top);
      const selectors=node('div','','card-variants');
      if(variant){
        const target={key:stone.k,variant};
        const label=node('label','','card-variant '+variant);
        const input=node('input');input.type='checkbox';
        input.checked=targets.some(entry=>targetId(entry)===targetId(target));
        input.disabled=!!item[variant]||!canQueue(stone.k)||!state?.connected;
        if(!canQueue(stone.k))label.title='此来源不加入一键刷取队列';
        input.setAttribute('aria-label',stone.z+' '+variantLabel[variant]);
        input.onchange=()=>editTargets(input.checked?[...targets,target]:targets.filter(entry=>targetId(entry)!==targetId(target)));
        label.append(input,document.createTextNode('下一颗 · '+variantLabel[variant]));
        selectors.append(label);
      }else if(state?.connected)selectors.append(node('small','下一颗版本待确认'));
      card.append(selectors);
      const details=node('div','','stone-details');
      const where=(filter!=='fixed'&&item.location)||(route?[route.chapterZh,route.atz?.join('／'),guide.cond].filter(Boolean).join(' · '):[guide.where||guide.way||stone.s[0]?.text||stone.h,guide.cond,guide.team].filter(Boolean).join(' · '));
      if(guide.emphasis){
        const [before,after]=guide.way.split(guide.emphasis);
        const instruction=node('small');
        instruction.append(before,node('strong',guide.emphasis),after);
        details.append(instruction,node('small',guide.cond));
      }else if(where)details.append(node('small',where));
      if(guide.foe&&item.mode!=='fixed')details.append(node('small','目标 '+guide.foe));
      if(guide.note&&item.mode!=='fixed'&&!(filter==='fixed'&&sources.fixed[stone.k]))details.append(node('small',guide.note));
      if(selectedDecision.reason)details.append(node('small',selectedDecision.reason,'status-line'));
      if(item.next)details.append(node('small',(item.nextLabel||'下次检查')+' '+new Date(item.next).toLocaleString()));
      if(state?.connected)details.append(node('small','已获得  普通 '+(item.normal||0)+' · 异色 '+(item.shiny||0),'count'));
      const prediction=item.prediction;
      if(prediction&&selectedDecision.mode!=='fixed'){
        const expected=prediction.left==null?'未来 6000 次有效判定未检出'
          :(prediction.left===0?'已生成在目标地点':('再 '+prediction.left+' '+prediction.unit))
            +' · '+(prediction.shiny?'异色':'普通')+(prediction.pick!==stone.k?' '+(names.get(prediction.pick)||prediction.pick):'');
        details.append(node('small',expected,'prediction'));
        if(prediction.firstOther){
          const other=prediction.firstOther;
          details.append(node('small','共用奖池会先出 '+(other.shiny?'异色':'普通')+(names.get(other.pick)||other.pick)+'（第 '+other.left+' 次）'));
        }
        if(prediction.cool>0)details.append(node('small','定点冷却剩 '+prediction.cool+' 场战斗'));
      }
      const action=node('button',labels[selectedDecision.mode]||'刷取','farm');
      action.disabled=!selectedDecision.ready||!!state?.job||running||busy;
      action.title=action.disabled?(selectedDecision.reason||'等待可刷条件'):'开始后自动执行，获得所选石头后停止';
      action.addEventListener('click',async()=>{
        busy=true;render();
        const result=await send('mega-start',{key:stone.k,variant:variant||'both'});
        busy=false;sync(result);
      });
      card.append(details);
      if(item.hatchProgress)card.append(hatchBars(item.hatchProgress));
      card.append(action);
      list.append(card);
    }
    list.scrollTop=scroll;
    if(floating&&state?.connected){
      if(!autoScroll)applyPosition(savedView||previous);
      savedView=null;
    }
    if(autoScroll)list.scrollTop=0;
  }
  const buildLabels={mega:'Mega 石',casino:'游戏城'};
  const verifiedBuildKey='megaVerifiedStaticBuild';
  let verifiedBuild=null,verifying=false,verifyError='',autoVerifiedBuild='';
  async function runVerify(silent){
    const targetBuild=state?.actualBuild;
    if(verifying||!targetBuild)return;
    verifying=true;
    if(!silent){verifyError='';renderBuildWarning();}
    try{
      const result=await send('mega-verify');
      if(!result?.modules||result.bundle!==state?.actualBuild){
        if(!silent)verifyError=result?.error||'本地适配未完成，请重试。';
        return;
      }
      await chrome.storage.local.set({[verifiedBuildKey]:result});
      verifiedBuild=result;
      verifyError='';
    }catch{
      if(!silent)verifyError='无法保存适配结果，请重试。';
    }finally{
      verifying=false;
      renderBuildWarning();
    }
  }
  function renderBuildWarning(){
    const actual=state?.actualBuild||'';
    const checked=!!actual&&verifiedBuild?.bundle===actual;
    const remaining=Object.keys(buildLabels).filter(key=>!checked||verifiedBuild.modules?.[key]!==true);
    const warning=byId('build-warning');
    if(state?.unadapted&&actual&&!checked&&autoVerifiedBuild!==actual&&!verifying){
      autoVerifiedBuild=actual;
      void runVerify(true);
    }
    const showWarning=!!state?.unadapted&&((checked&&remaining.length>0)||!!verifyError);
    warning.hidden=!showWarning;
    warning.title=showWarning?actual:'';
    const failed=remaining.map(key=>{
      const reason=checked&&(key==='mega'||key==='casino')?verifiedBuild[key+'Reason']:'';
      return buildLabels[key]+(reason?'（'+reason+'）':'');
    });
    byId('build-note').textContent=verifying?'正在本地校验…':verifyError||
      (checked?'规则已变动：'+failed.join('、')+'，自己先更新再问怎么回事，如无新版本则是token用光了！':'当前游戏版本未适配，可能出错，自己先更新再问怎么回事，如无新版本则是token用光了！');
    byId('verify-build').disabled=verifying;
  }
  byId('verify-build').onclick=()=>{void runVerify(false);};
  async function poll(){
    if(busy||document.hidden||!panelExposed)return;
    if(!eggModule.hidden)void eggPanel.refreshDock();
    void casino.refresh();
    void refreshSpiky();
    void mine.refresh();
    void block.refresh();
    if(!craftModule.hidden)void craft.refresh();
    if(!sellModule.hidden)void sell.refresh();
    if(!loopModule.hidden)void loop.refresh();
    if(!candyModule.hidden)void candy.refresh();
    if(!banModule.hidden)void banPanel.refresh();
    void refreshRaidShinies();
    const requestedOverview=filter==='overview';
    const result=await send(requestedOverview?'mega-overview':'mega-status');
    if(!busy&&requestedOverview===(filter==='overview'))sync(result);
  }
  function sync(result){state=result;render();}
  byId('stop').addEventListener('click',async()=>sync(await send('mega-stop')));
  byId('select-all').onclick=()=>{editTargets(addTargets(visibleTargets));byId('queue-details').open=true;};
  byId('select-both').onclick=()=>{editTargets(addTargets(allTargets));byId('queue-details').open=true;};
  byId('clear-selection').onclick=()=>editTargets([]);
  for(const button of sortButtons)button.onclick=()=>{
    const mode=button.dataset.queueSort;
    if(mode==='asc')queueSort={...queueSort,direction:mode===queueSort.direction?'':mode};
    else if(mode==='interleave')queueSort={...queueSort,interleave:!queueSort.interleave,cycleInterleave:false};
    else if(mode==='cycleInterleave')queueSort={...queueSort,cycleInterleave:!queueSort.cycleInterleave,interleave:false};
    else queueSort={...queueSort,[mode]:!queueSort[mode]};
    editTargets(targets);
  };
  byId('start-all').onclick=async()=>{
    if(!targets.length)return;
    busy=true;editTargets(targets);
    const result=await send('mega-queue-start',{targets,queueSort,weatherFirst:queueSort.weather});
    busy=false;sync(result);
  };
  const order=byId('queue-order');
  order.addEventListener('dragstart',event=>{
    dragTarget=event.target.closest('[data-target]')?.dataset.target||'';
    if(dragTarget){event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',dragTarget);}
  });
  order.addEventListener('dragover',event=>{if(dragTarget&&event.target.closest('[data-target]'))event.preventDefault();});
  order.addEventListener('dragend',()=>{dragTarget='';fingerprint='';render();});
  order.addEventListener('drop',event=>{
    const target=event.target.closest('[data-target]')?.dataset.target;
    if(!dragTarget||!target)return;
    event.preventDefault();
    const from=dragTarget;
    dragTarget='';
    moveTarget(from,target);
  });
  search.addEventListener('input',()=>{render();rememberView();});
  for(const button of document.querySelectorAll('[data-filter]'))button.addEventListener('click',()=>{
    filter=button.dataset.filter;
    for(const item of document.querySelectorAll('[data-filter]'))item.setAttribute('aria-pressed',String(item===button));
    render();rememberView();
    if(filter==='overview')void poll();
  });
  for(const button of document.querySelectorAll('[data-variant]'))button.addEventListener('click',()=>{
    variantFilter=button.dataset.variant;
    for(const item of document.querySelectorAll('[data-variant]'))item.setAttribute('aria-pressed',String(item===button));
    render();rememberView();
  });
  function storedTargets(data){
    return Array.isArray(data)?data.filter(target=>names.has(target?.key)&&canQueue(target.key)&&Object.hasOwn(variantLabel,target.variant)):[];
  }
  function storedSort(data){
    const cycleInterleave=data?.cycleInterleave===true;
    return {interleave:!cycleInterleave&&data?.interleave===true,cycleInterleave,giant:data?.giant===true,
      weather:data?.weather===true,shiny:data?.shiny===true,direction:data?.direction==='asc'?'asc':''};
  }
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='local')return;
    if(changes[riskWarningKey]?.newValue===true){
      riskConfirmed=true;
      if(riskWarning.open)riskWarning.close();
      if(!releaseConfirmed&&!releaseNotes.open)releaseNotes.showModal();
    }
    if(changes[releaseNotesKey]?.newValue===true){
      releaseConfirmed=true;
      if(releaseNotes.open)releaseNotes.close();
    }
    if(changes[verifiedBuildKey]){
      verifiedBuild=changes[verifiedBuildKey].newValue;
      renderBuildWarning();
    }
    if(changes.megaAutoConfirmReward)rewardSwitch.checked=changes.megaAutoConfirmReward.newValue!==false;
    if(changes.megaAutoOptimizeRaid){
      autoOptimizeRaid=changes.megaAutoOptimizeRaid.newValue!==false;
      autoOptimizeBtn.setAttribute('aria-pressed',String(autoOptimizeRaid));
    }
    if(changes.megaAutoEatBerry&&autoBerryBtn){
      autoEatBerry=changes.megaAutoEatBerry.newValue===true;
      autoBerryBtn.setAttribute('aria-pressed',String(autoEatBerry));
    }
    if(!(changes.megaBatchTargets||changes.megaQueueSort))return;
    if(changes.megaBatchTargets)targets=storedTargets(changes.megaBatchTargets.newValue);
    if(changes.megaQueueSort)queueSort=storedSort(changes.megaQueueSort.newValue);
    render();
  });
  async function init(){
    const data=await chrome.storage.local.get(['megaBatchTargets','megaFloatingView','megaQueueSort','megaOpenModule','megaAutoConfirmReward','megaAutoOptimizeRaid','megaAutoEatBerry','megaCompactView',verifiedBuildKey,riskWarningKey,releaseNotesKey]);
    riskConfirmed=data[riskWarningKey]===true;
    releaseConfirmed=data[releaseNotesKey]===true;
    if(!riskConfirmed)riskGate.open();
    else if(!releaseConfirmed)releaseNotes.showModal();
    verifiedBuild=data[verifiedBuildKey]||null;
    rewardSwitch.checked=data.megaAutoConfirmReward!==false;
    if(autoBerryBtn){
      autoEatBerry=data.megaAutoEatBerry===true;
      autoBerryBtn.setAttribute('aria-pressed',String(autoEatBerry));
    }
    if(compactToggleBtn){
      compactView=data.megaCompactView===true;
      compactToggleBtn.setAttribute('aria-pressed',String(compactView));
      list.classList.toggle('is-compact',compactView);
    }
    rewardSwitch.disabled=false;
    autoOptimizeRaid=data.megaAutoOptimizeRaid!==false;
    autoOptimizeBtn.setAttribute('aria-pressed',String(autoOptimizeRaid));
    targets=storedTargets(data.megaBatchTargets);
    queueSort=storedSort(data.megaQueueSort);
    if(Array.isArray(data.megaBatchTargets)&&targets.length!==data.megaBatchTargets.length){
      await chrome.storage.local.set({megaBatchTargets:targets});
    }
    if(floating){
      savedView=data.megaFloatingView||null;
      if(savedView){
        if(['all','ready','fixed','geode','missing','overview'].includes(savedView.filter))filter=savedView.filter;
        if(['both','normal','shiny'].includes(savedView.variantFilter))variantFilter=savedView.variantFilter;
        search.value=String(savedView.query||'');
        byId('queue-details').open=!!savedView.expanded;
        for(const button of document.querySelectorAll('[data-filter]'))button.setAttribute('aria-pressed',String(button.dataset.filter===filter));
        for(const button of document.querySelectorAll('[data-variant]'))button.setAttribute('aria-pressed',String(button.dataset.variant===variantFilter));
      }
      list.addEventListener('scroll',rememberView,{passive:true});
      window.addEventListener('scroll',rememberView,{passive:true});
      window.addEventListener('pagehide',saveView);
      byId('queue-details').addEventListener('toggle',rememberView);
    }else{
      const tabs=await chrome.tabs.query({currentWindow:true});
      tab=tabs.find(item=>item.active&&domain.test(item.url||''))||tabs.find(item=>domain.test(item.url||''));
    }
    const savedModule=data.megaOpenModule==='spiky'?'egg':data.megaOpenModule;
    if(!moduleChanged&&modules.some(m=>m.key===savedModule))openModule(savedModule);
    void updatePanel.init();
    void poll();
    setInterval(poll,2500);
  }
  void init();
})();






