(() => {
  'use strict';
  const R = window.MegaStoneRules;
  const D = window.MegaSources;
  const M = window.MegaModel;
  const stones = window.MEGA_STONES;
  const names = new Map(stones.map(stone=>[stone.k,stone.z]));
  const spotKeys = D.spots.map(rule=>rule.gem);
  const wildKeys = [...new Set(D.wild.flatMap(rule=>rule.gem))];
  const q = selector => document.querySelector(selector);
  const visible = selector => [...document.querySelectorAll(selector)]
    .find(el=>el.getClientRects().length&&!el.disabled&&el.getAttribute('aria-disabled')!=='true');
  function bundleUrlSeen(){
    const packageName=url=>{try{return new URL(url,location.href).pathname.match(/\/bundle\/(app\.[a-f0-9]+\.js)$/i)?.[1];}catch{return '';}};
    const sources=[...document.scripts].map(script=>script.src).filter(Boolean);
    const loaded=(globalThis.performance?.getEntriesByType('resource')||[])
      .filter(entry=>entry.initiatorType==='script').map(entry=>entry.name);
    const url=sources.findLast(packageName)||loaded.findLast(packageName);
    return url?{url,bundle:packageName(url)}:{url:'',bundle:''};
  }
  function bundleSeen(){return bundleUrlSeen().bundle;}
  const gameLoaded=(build=bundleSeen())=>!!build;
  async function readGameBundle(info){
    const candidates=[];
    if(info.url)candidates.push(info.url);
    try{const same=new URL('/bundle/'+info.bundle,location.origin).href;if(!candidates.includes(same))candidates.push(same);}catch{}
    const isJs=text=>typeof text==='string'&&text.length>50000&&!/^\s*<(!doctype|html)/i.test(text);
    for(const href of candidates){
      try{
        const u=new URL(href,location.href);
        if(u.origin===location.origin){
          const res=await fetch(u.href,{cache:'only-if-cached',mode:'same-origin',redirect:'error'});
          if(res.ok){const text=await res.text();if(isJs(text))return text;}
        }
      }catch{}
      try{
        if(globalThis.caches?.match){
          const hit=await caches.match(href,{ignoreSearch:false})||await caches.match(href,{ignoreSearch:true});
          if(hit?.ok){const text=await hit.text();if(isJs(text))return text;}
        }
      }catch{}
    }
    for(const href of candidates){
      try{
        const u=new URL(href,location.href);
        const res=await fetch(u.href,{cache:'force-cache',credentials:u.origin===location.origin?'same-origin':'omit'});
        if(res.ok){const text=await res.text();if(isJs(text))return text;}
      }catch{}
    }
    return '';
  }
  async function verifyBuild(){
    const info=bundleUrlSeen();
    const bundle=info.bundle;
    if(!bundle)return {error:'等待游戏脚本载入后再适配。'};
    const source=await readGameBundle(info);
    if(!source)return {error:'未能读取到游戏脚本，请刷新游戏后再试。'};
    if(bundleSeen()!==bundle)return {error:'游戏构建已切换，请重新适配。'};
    let megaReason,casinoReason,battleReason;
    // 战斗规则直接和正在运行的游戏对，读不到就先不下结论，稍后再校验
    const battle=await window.MegaMineRequest?.({type:'mega-elite-rules'},true);
    if(!Array.isArray(battle?.changed))return {error:'等待游戏载入后再校验。'};
    battleReason=battle.changed.length?battle.changed.join('、')+'与插件规则不同':'';
    try{megaReason=window.SpiderStaticMega.verify(source,D.candidates);}
    catch{megaReason='未能从游戏脚本读取 Mega 石静态规则表';}
    try{casinoReason=window.MegaCasino.verifyContent(source);}
    catch{casinoReason='未能从游戏脚本读取游戏城静态规则表';}
    return {bundle,plugin:chrome.runtime.getManifest().version,modules:{mega:!megaReason,casino:!casinoReason,battle:!battleReason},megaReason,casinoReason,battleReason};
  }
  let job = null;
  let gained = null;   // 刚拿到的，给战斗页的进度条报喜
  let pausing = false;
  let message = '待机';
  let turns = 0;
  let timer;
  let teamStepTimer;
  let cooldown = 0;
  let lastStage = '';
  let consecutive = 0;
  const blocked = new Map();
  const queueRetry = new Map();
  let queueTargets = [];
  let queueSort = {shiny:false,direction:''};
  let weatherFirst = false;
  let interleaveEnabled = false;
  let cycleInterleaveEnabled = false;
  let interleave = null;
  let interleaveCycle = null;
  let giantEnabled = false;
  let giantCooldown = null;
  let giantSingle = null;
  let giantNode = null;
  let groupSeen = null;
  let groupReleased = null;
  let queueTimer = null;
  let queueAccount = null;
  let nextScan = 0;
  let nextReview = 0;
  let queueExit = null;
  let spotCycle = null;
  const exitChapter = D.chapters[0];
  const giantChapter = D.chapters.find(c => c.n === 'Grotte Cyclopéenne') || D.chapters[83];
  const giantUnlocked = save => !!giantChapter && Number(save?.adv?.unlocked) >= giantChapter.i;
  let slotRun = null, slotTimer = null;
  let slotExecution = { running: false, mult: 0, done: 0, count: 0, note: '', message: '' };
  const targetId = ({key,variant}) => key+':'+variant;
  const isInterleaveGuest = task => !!(task&&((interleave?.guest&&targetId(interleave.guest)===targetId(task))
    ||(interleaveCycle?.guest&&targetId(interleaveCycle.guest)===targetId(task))));
  const variantName = variant => variant==='shiny'?'异色':'普通';
  const effectivePriority = priority => priority===1&&!weatherFirst?2:priority;
  const missing = (save,{key,variant}) => !R.found(save,key,variant==='shiny');
  // 游戏的待机模式（手机默认 5 分钟不碰屏幕就黑屏）会收起所有界面，要操作界面时先唤醒
  function wakeGame(){
    q('.sleep-fx')?.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true,cancelable:true}));
  }
  const tab = name=>{
    wakeGame();
    return visible('#tabs [data-screen="'+name+'"]');
  };
  const on = name=>!!q('#screen-'+name+'.active');
  const gate = save => (save?.adv?.badges||[]).includes('Maître Kalos') || Number(save?.adv?.unlocked)>100;
  const pusher = () => visible('#screen-casino.active .cs-uauto');
  const weekly = () => visible('#screen-raid.active [data-mr-go], #screen-raid.active [data-mr-hb-go]');
  // 点过的按钮记下时间和次数：一次没点掉隔几秒再点，不会点一次就不管了
  const rewardClicks=new WeakMap();
  // 游戏八种语言里的「继续」和「太棒了！」
  const obtainedLabels=new Set(['continuer','continue','continuar','fortfahren','weiter','继续','繼續','계속','つづける','続ける','続行',
    'super','awesome','great','¡genial','太棒了','좋아','やった']);
  let autoConfirmReward=false;
  let autoOptimizeRaid=true;
  let autoEatBerry=false;
  let berryRules={};
  let berryAt=0;
  let berryState=null;
  try{
    const applyBerry=(on,rules)=>{autoEatBerry=on===true;berryRules=rules||{};berryAt=0;berryState=null;};
    chrome.storage.local.get(['megaAutoEatBerry','megaBerryRules']).then(d=>applyBerry(d?.megaAutoEatBerry,d?.megaBerryRules)).catch(()=>{});
    chrome.storage.onChanged.addListener((c,a)=>{
      if(a!=='local'||!c.megaAutoEatBerry&&!c.megaBerryRules)return;
      applyBerry(c.megaAutoEatBerry?c.megaAutoEatBerry.newValue:autoEatBerry,c.megaBerryRules?c.megaBerryRules.newValue:berryRules);
    });
  }catch{}
  let preemptReturn=null;
  let preemptReturning=false;
  function jitter(ms,minRatio=0.85,maxRatio=1.4){
    const base=Math.max(0,Number(ms)||0);
    if(!base)return 0;
    const r=(Math.random()+Math.random())/2;
    return Math.round(base*(minRatio+(maxRatio-minRatio)*r));
  }
  // 抓到、孵出、换到、领到、兑换到精灵，游戏都用同一张图鉴卡收尾，下面只有一个金色按钮。停在哪一页都算。
  // 精灵详情（mon-card）和交换窗口也可能只有一个金色按钮，那是给玩家选的，不碰
  function obtainedCard(){
    const button=visible('#modal-root.open .dexcard-modal:not(.mon-modal,.ot-dlg):has(.dexcard.v2:not(.mon-card) .dc-hero.caught) .modal-actions > button.gold:only-child');
    return button&&obtainedLabels.has(button.textContent.trim().toLowerCase().replace(/\s*[!！]+$/,''))?button:null;
  }
  // 返回真表示这次不用点：刚点过，或者点了好几次都没反应
  function clickedReward(button){
    const seen=rewardClicks.get(button);
    if(seen&&(Date.now()-seen.at<3000||seen.count>=5))return true;
    rewardClicks.set(button,{at:Date.now(),count:(seen?.count||0)+1});
    return false;
  }
  // 选宝石的窗口：扫荡打完联盟自动弹出的才跳过，玩家自己点开的不碰
  let skipLeagueGem=false, sweepSeenAt=0, gemOpenedAt=0;
  document.addEventListener('click',event=>{
    if(event.target instanceof Element&&event.target.closest('[data-lg-pick]'))gemOpenedAt=Date.now();
  },true);
  const gemByHand=new WeakSet();
  function gemPopped(button){
    if(Date.now()-gemOpenedAt<3000)gemByHand.add(button);
    return !gemByHand.has(button)&&Date.now()-sweepSeenAt<60000;
  }
  function rewardPending(){
    const skipGemBtn=skipLeagueGem?visible('#modal-root.open .lgp-modal .modal-actions > button.ghost, #modal-root.open .lgp-modal button.ghost'):null;
    if(skipGemBtn&&gemPopped(skipGemBtn)&&gameLoaded()&&!clickedReward(skipGemBtn)){
      setTimeout(()=>{
        if(skipLeagueGem&&skipGemBtn.isConnected&&gameLoaded())skipGemBtn.click();
      },jitter(350,0.8,1.3));
      return true;
    }
    const button=visible('#modal-root.open .gf-modal .modal-actions > button')||obtainedCard();
    if(button&&autoConfirmReward&&gameLoaded()&&!clickedReward(button)){
      setTimeout(()=>{
        if(autoConfirmReward&&button.isConnected&&gameLoaded())button.click();
      },jitter(850,0.75,1.55));
      return true;
    }
    return !!button||!!visible('#modal-root.open .gf-modal');
  }
  // 离线结算、进化汇总、新手提示、「有什么新内容」开着时，自动任务用不了页面。开了一分钟、也一分钟没人动过，才替玩家关
  const idleWindows=new WeakMap();
  function closeIdleWindow(){
    const box=visible('#modal-root.open .dexcard-modal');
    if(!box||!autoConfirmReward||!gameLoaded())return;
    const known=box.matches('.gd-tip-modal,.nw-modal')?box.querySelector('.dc-head .dc-x'):box.matches('.oc-modal,.gift-dlg')?box.querySelector('.modal-actions > button.gold:only-child'):null;
    if(!known||known.disabled||known.matches('.gold')&&!obtainedLabels.has(known.textContent.trim().toLowerCase().replace(/\s*[!！]+$/,'')))return;
    if(!idleWindows.has(box))idleWindows.set(box,Date.now());
    if(Date.now()-idleWindows.get(box)<60000||(globalThis.SpiderPage?.idle()??0)<60000||clickedReward(known))return;
    known.click();
  }
  function watchRewards(){
    const root=q('#modal-root');
    if(!root)return false;
    new MutationObserver(rewardPending).observe(root,{
      childList:true,subtree:true,attributes:true,attributeFilter:['class','disabled','hidden','style']
    });
    rewardPending();
    setInterval(()=>{if(!rewardPending())closeIdleWindow();},1500);
    return true;
  }
  if(!watchRewards()){
    const observer=new MutationObserver(()=>{
      if(watchRewards())observer.disconnect();
    });
    observer.observe(document.body,{childList:true,subtree:true});
  }
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='local')return;
    if(changes.megaAutoConfirmReward){
      autoConfirmReward=changes.megaAutoConfirmReward.newValue!==false;
      rewardPending();
    }
    if(changes.megaAutoOptimizeRaid){
      autoOptimizeRaid=changes.megaAutoOptimizeRaid.newValue!==false;
    }
    if(changes.spiderEliteSkipGem){
      skipLeagueGem=changes.spiderEliteSkipGem.newValue===true;
      rewardPending();
    }
  });
  void chrome.storage.local.get(['megaAutoConfirmReward','megaAutoOptimizeRaid','spiderEliteSkipGem']).then(data=>{
    autoConfirmReward=data.megaAutoConfirmReward!==false;
    autoOptimizeRaid=data.megaAutoOptimizeRaid!==false;
    skipLeagueGem=data.spiderEliteSkipGem===true;
    rewardPending();
  },()=>{});
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden)rewardPending();
  });
  const accountOf=save=>JSON.stringify([save.trainer?.id,save.trainer?.since]);
  const MEGA_RESUME_KEY='spz-mega-resume';
  const LEGACY_SWEEP_KEY='spz-sweep-resume';
  const FARM_RESUME_PREFIX='spz-farm-resume:';
  const MINE_RESUME_PREFIX='spz-mine-resume:';
  let sweepRun=null;
  let sweepRunLoaded=false;
  let sweepStoreReady;
  let sweepWrites=Promise.resolve();
  let sweepLease=null;
  // 扫荡中的本周首领和独立团战共用同一块区域，调度器只能认一个执行者。
  globalThis.SpiderSweepOwnsZone = zoneId => !!zoneId && !!sweepLease &&
    (['pad', 'solo'].includes(sweepRun?.plan?.method) || sweepRun?.plan?.legends?.some(id => Number(id) === Number(zoneId)) === true);
  globalThis.SpiderSweepRunning = () => !!sweepLease;
  let sweepAccount=null;
  let sweepEnded='';
  // 上次扫荡换下的队伍还没换回去时，先不开始新的扫荡
  let teamPending=true;
  let teamSettling=null;
  let refreshResume=false;
  // 断线等情况下插件自己刷新的，这一次照样接着做
  const selfReload=(()=>{
    try{
      const at=Number(sessionStorage.getItem('spiderSelfReload'));
      sessionStorage.removeItem('spiderSelfReload');
      return Date.now()-at<180000;
    }catch{return false;}
  })();
  const resumes=()=>refreshResume||selfReload;
  globalThis.SpiderSelfReload=selfReload;
  let resumeConfigured=false;
  let stopAllAt=0;
  function loadResume(key){
    try{
      const saved=JSON.parse(sessionStorage.getItem(key));
      return saved?.savedAt>stopAllAt?saved:null;
    }catch{return null;}
  }
  function saveResume(key,value){
    try{
      if(value)sessionStorage.setItem(key,JSON.stringify({...value,savedAt:Date.now()}));
      else sessionStorage.removeItem(key);
      return true;
    }catch{return false;}
  }
  function saveMegaQueue(){
    saveResume(MEGA_RESUME_KEY,{account:queueAccount,request:spotCycle
      ?{type:'mega-spot-cycle',giant:spotCycle.giant}
      :{type:'mega-queue-start',targets:queueTargets,weatherFirst,queueSort:{
        ...queueSort,giant:giantEnabled,cycleInterleave:cycleInterleaveEnabled,interleave:interleaveEnabled
      }}});
  }
  async function loadSweepRun(){
    if(sweepRunLoaded)return true;
    if(!sweepStoreReady){
      sweepStoreReady=(async()=>{
        const response=await chrome.runtime.sendMessage({type:'spider-sweep-checkpoint'});
        if(!response?.ok)return false;
        sweepRun=response.run||loadResume(LEGACY_SWEEP_KEY);
        if(!resumes()&&sweepRun?.savedAt>stopAllAt)sweepEnded='reload';
        if(response.run?.savedAt<=stopAllAt||sweepRun?.savedAt<=stopAllAt||(!resumes()&&sweepRun)){
          await commitSweepRun(null);
        }else if(!response.run&&sweepRun){
          await commitSweepRun(sweepRun);
        }
        sweepRunLoaded=true;
        return true;
      })().catch(()=>false).finally(()=>{sweepStoreReady=null;});
    }
    return sweepStoreReady;
  }
  function commitSweepRun(run){
    sweepRun=run?{...run,savedAt:Date.now()}:null;
    const snapshot=sweepRun;
    const saved=sweepWrites.then(async()=>{
      const reply=await chrome.runtime.sendMessage({type:'spider-sweep-checkpoint',run:snapshot});
      if(reply?.ok)saveResume(LEGACY_SWEEP_KEY,null);
      return reply?.ok===true;
    }).catch(()=>false);
    sweepWrites=saved;
    return saved;
  }
  const SWEEP_TEAM_KEY='spiderSweepTeam';
  // 抓游走神兽换下的队伍存一份，刷新、出错或弹窗关闭后也能换回去；玩家中途自己换过队伍就不动
  async function keepSweepTeam(team){
    try{
      const {[SWEEP_TEAM_KEY]:all}=await chrome.storage.local.get(SWEEP_TEAM_KEY);
      await chrome.storage.local.set({[SWEEP_TEAM_KEY]:{...all,[team.account]:team}});
    }catch{}
  }
  const teamAccount=save=>save.trainer.since+':'+save.trainer.id;
  async function returnSweepTeam(){
    const account=teamAccount(read());
    const all={...(await chrome.storage.local.get(SWEEP_TEAM_KEY))[SWEEP_TEAM_KEY]};
    const reply=await window.MegaMineRequest({type:'mega-elite-restore-team',options:{backup:all[account]}},gameLoaded());
    if(reply?.done&&all[account]){
      delete all[account];
      if(Object.keys(all).length)await chrome.storage.local.set({[SWEEP_TEAM_KEY]:all});
      else await chrome.storage.local.remove(SWEEP_TEAM_KEY);
    }
    return reply;
  }
  const FARM_TEAM_KEY='spiderFarmTeam';
  // 定点刷石要换队员：第一次换之前记下原来的队伍和顺序，存进插件，刷新也不丢；全部刷完或停下后换回去
  let farmTeam=null,farmTeams={},farmTeamLoaded=false,farmTeamSettling=null;
  // 正在为定点石换队员、还没换回来：自动练级先不动队伍
  globalThis.SpiderFarmTeamBusy=()=>!!farmTeam||!!job?.teamEditor;
  // 队伍还是那几只：少了已经不在仓库的、多了路上刚抓到自动入队的，都算没动过
  function ourTeam(team,list,at,save){
    const mons=new Map((save.mons||[]).map(mon=>[mon.uid,mon])),left=list.filter(uid=>mons.has(uid));
    return left.every((uid,index)=>team?.[index]===uid)&&team.slice(left.length).every(uid=>(mons.get(uid)?.caughtAt||0)>=at);
  }
  async function loadFarmTeam(){
    if(!farmTeamLoaded){
      const kept=(await chrome.storage.local.get(FARM_TEAM_KEY).catch(()=>null))?.[FARM_TEAM_KEY];
      // 每个存档各记各的；以前只记一支的写法也认
      farmTeams=kept?.account?{[kept.account]:kept}:kept||{};
      const save=read();
      farmTeam??=save?.trainer&&farmTeams[teamAccount(save)]||null;
      farmTeamLoaded=true;
    }
    return farmTeam;
  }
  function saveFarmTeam(value){
    const account=(value||farmTeam)?.account;
    farmTeam=value;
    farmTeamLoaded=true;
    if(value)farmTeams[account]=value;else delete farmTeams[account];
    void chrome.storage.local.set({[FARM_TEAM_KEY]:farmTeams})?.catch?.(()=>{});
  }
  function keepFarmTeam(save,slot,uid){
    const team=[...save.team||[]],account=teamAccount(save),old=farmTeam;
    // 队伍既不是原来的、也不是我们换上的，说明玩家自己改过，从现在这队重新记
    const kept=old?.account===account&&[old.team,...old.steps].some(list=>ourTeam(team,list,old.at,save))?old
      :{account,side:save.link?.side||'all',on:save.teamSets?.on??null,team,at:Date.now(),steps:[]};
    const next=[...team];
    next[slot]=uid;
    saveFarmTeam({...kept,steps:[...kept.steps.slice(-11),next]});
  }
  async function returnFarmTeam(save){
    const {team,steps,at,side,on,account}=farmTeam;
    if(ourTeam(save.team,team,at,save)){saveFarmTeam(null);return true;}
    const applied=steps.findLast(list=>ourTeam(save.team,list,at,save));
    if(!applied){
      saveFarmTeam(null);
      message+=globalThis.SpiderEggKeeper?.borrowing?.()?' · 借去下蛋的那只还回来以后，再换回原来的队伍':' · 队伍被手动改过，没有换回';
      return true;
    }
    const owned=new Set((save.mons||[]).map(mon=>mon.uid)),gone=team.filter(uid=>!owned.has(uid)).length;
    const reply=await window.MegaMineRequest?.({type:'mega-elite-restore-team',options:{backup:{account,sides:{[side]:{team,on,at,applied}}}}},gameLoaded());
    if(!reply?.done)return false;
    saveFarmTeam(null);
    message+=reply.restored?' · 已换回原来的队伍'+(gone?'，有 '+gone+' 只在地下通道、培育屋或已不在，没有放回':''):' · 没有换回原来的队伍，请到队伍页看一下';
    return true;
  }
  // 等这一场打完再换回。接续还没开始、又开始了新的刷取，或别处正在换队时先不动
  function settleFarmTeam(){
    return farmTeamSettling??=(async()=>{
      let tries=0;
      await loadFarmTeam();
      while(farmTeam&&!job&&queueTimer===null&&tries<20){
        const save=read(),resuming=resumes()&&loadResume(MEGA_RESUME_KEY);
        if(save?.trainer?.id!=null&&!document.hidden&&!resuming&&!sweepLease&&!teamPending&&gameLoaded()&&gameEntered()){
          if(teamAccount(save)!==farmTeam.account)return;
          const live=liveWildRoute(save);
          if(!live.battle&&!live.pending&&!save.adv.zone&&!save.adv.tower&&!save.adv.league){
            if(await returnFarmTeam(save))return;
            tries++;
          }
        }
        await new Promise(resolve=>setTimeout(resolve,500));
      }
      if(farmTeam&&tries>=20)message+=' · 没能换回原来的队伍，请到队伍页手动换';
    })().catch(()=>{}).finally(()=>{farmTeamSettling=null;});
  }
  // 没有扫荡在跑时，等游戏能操作了再换回，换好为止
  function settleSweepTeam(){
    teamPending=true;
    return teamSettling??=(async()=>{
      try{
        while(!sweepLease){
          const save=read();
          if(save?.trainer?.id!=null){
            const kept=(await chrome.storage.local.get(SWEEP_TEAM_KEY))[SWEEP_TEAM_KEY]?.[teamAccount(save)];
            if(!kept||gameLoaded()&&gameEntered()&&(await returnSweepTeam())?.done){teamPending=false;return;}
          }
          await new Promise(resolve=>setTimeout(resolve,1500));
        }
      }catch{teamPending=false;}
    })().finally(()=>{teamSettling=null;});
  }
  // 扫荡的主人不在了（小弹窗关闭、全任务中止）：交还占用，复原临时禁招和队伍
  function dropSweep(reason){
    if(!sweepLease)return;
    sweepLease=null;
    sweepEnded=reason;
    void commitSweepRun(null);
    Promise.resolve(window.MegaMineRequest?.({type:'mega-elite-restore-bans'},gameLoaded())).catch(()=>{});
    void settleSweepTeam();
  }
  chrome.runtime.onConnect?.addListener(port=>{
    const [,lease]=/^spider-sweep:(.+)$/.exec(port.name)||[];
    if(lease&&port.sender?.id===chrome.runtime.id)port.onDisconnect.addListener(()=>{if(sweepLease===lease)dropSweep('closed');});
  });
  async function sweepResume(request){
    if(request.op==='ended'){
      const ended=sweepLease?'':sweepEnded;
      sweepEnded='';
      return {ended};
    }
    const save=read();
    if(!resumeConfigured||!save?.adv||save.trainer?.id==null||!gameLoaded())return {ready:false};
    if(!await loadSweepRun())return {ready:false};
    const account=accountOf(read()||{});
    if(account!==accountOf(save))return {ready:false};
    let run=sweepRun;
    if(run&&run.account!==account){
      sweepLease=null;
      await commitSweepRun(null);
      if(sweepRun)return {ready:false};
      run=null;
    }
    if(request.op==='start'){
      if(sweepLease)return {error:'当前已有扫荡任务'};
      if(teamPending)return {error:'正在换回上次扫荡前的队伍，请稍等几秒再开始'};
      run={account,plan:request.plan,done:[]};
    }else if(request.op==='claim'){
      if(!resumes()||!run||sweepLease)return {ready:true,plan:null};
      if(teamPending||!gameEntered())return {ready:false};
    }else if(request.op==='state'){
      const waiting=resumes()&&!!run&&!sweepLease;
      return {ready:true,plan:waiting?run.plan:null,pending:waiting};
    }else{
      if(!sweepLease||request.lease!==sweepLease)return {error:'原扫荡页面已刷新'};
      if(request.op==='stop'){
        return {ok:await commitSweepRun(null)};
      }
      if(request.op==='finish'){
        sweepLease=null;
        void settleSweepTeam();
        return {ok:await commitSweepRun(null)};
      }
      if(request.op==='release'){
        sweepLease=null;
        void settleSweepTeam();
        return {ok:true};
      }
      if(request.op==='settings'&&run&&request.plan){
        return {ok:await commitSweepRun({...run,plan:request.plan})};
      }
      if(request.op==='progress'&&run&&typeof request.key==='string'){
        return {ok:await commitSweepRun({...run,done:[...new Set([...run.done,request.key])]})};
      }
      return {ok:true};
    }
    const lease=sweepLease=crypto.randomUUID();
    sweepAccount=account;
    sweepEnded='';
    if(request.op==='start'&&!await commitSweepRun(run)){
      if(sweepLease===lease){
        sweepLease=null;
        sweepRun=null;
      }
      return {error:'无法保存扫荡进度'};
    }
    if(sweepLease!==lease)return {error:'当前扫荡已停止'};
    return {ready:true,lease,plan:run.plan,done:run.done};
  }
  function read(){
    const data=SpiderSave.read();
    return data?.adv?data:null;
  }
  function environment(){
    const weeklyEntry=weekly();
    let weeklyId=Number(weeklyEntry?.dataset.mrGo)||0;
    if(!weeklyId&&weeklyEntry){
      const art=q('#screen-raid.active .rh-hb.mr img[src*="/pokemon/"]');
      weeklyId=Number(art?.src.match(/\/(\d+)\.png(?:$|\?)/)?.[1])||0;
    }
    return {pusher:!!pusher(),weekly:weeklyId,tower:!!visible('[data-tw-go],[data-tw-follow]')};
  }
  function activeGroupBattle(){
    groupSeen=null;
    return null;
  }
  function isNpcTrainerBattle(adv){
    const b=adv?.battle;
    if(!b)return false;
    if(b.kind==='trainer'||b.kind==='gym'||b.trainer)return true;
    const node=Array.isArray(adv.nodes)?adv.nodes[Number(adv.node)||0]:null;
    return node?.type==='trainer'||node?.type==='gym';
  }
  function blockingBattle(adv){
    return !!(adv?.battle&&!isNpcTrainerBattle(adv));
  }
  function check(save,key,now,env,variant=null,{compatible=gameLoaded(),queued=false,cycle=false}={}){
    if(!compatible)return {reason:'等待游戏载入'};
    if(!gate(save)&&(!M.fixedSource(save,key)||variant==='shiny'&&D.raids.some(raid=>raid.key===key&&raid.shiny)))return {reason:'其余获取途径需先完成卡洛斯联盟'};
    const entry=blocked.get(key);
    if(entry&&entry.until>now)return {reason:entry.reason,next:entry.until};
    const decision=M.decide(save,key,now,env,variant,{skipFixed:cycle||queued&&variant==='shiny',autoSpotTeam:queued});
    // 野外遇到谁全靠预测，预测停用时先不刷；定点、限时战和晶洞不靠它，照常
    const note=decision.ready&&decision.mode==='wild'&&predictState(save).note;
    return note?{...decision,ready:false,reason:note}:decision;
  }
  function queueNextVariant(save,key,now,decision,prediction){
    return decision.mode==='fixed'?'normal':M.nextVariant(save,key,prediction,now,{story:false});
  }
  function status(includeOverview=false){
    const save=read(),now=Date.now(),env=environment();
    const bundle=bundleSeen();
    const compatible=gameLoaded(bundle);
    const queued=!job && queueTimer===null && !!globalThis.SpiderTasks?.queued?.('mega');
    return {
      build:compatible,actualBuild:bundle,unadapted:compatible&&bundle!==R.build,connected:!!save?.adv,gate:gate(save),message,job:job?.key||'',jobVariant:job?.variant||'',turns,waiting:resumeWait&&!job&&queueTimer===null,side:(job||queueTimer!==null||queued)?globalThis.SpiderTasks?.side(['mega'])||'':'',
      predictNote:save?.adv&&compatible?predictState(save).note:'',berry:autoEatBerry&&job?.key===berryState?.key?berryState:null,
      queue:{running:queueTimer!==null,queued,mode:spotCycle?'spot':'normal',targets:queueTargets,remaining:queueTargets.filter(target=>missing(save,target)).length},
      stones:stones.map(stone=>{
        const key=stone.k;
        const prediction=gate(save)&&compatible?M.predict(save,key):null;
        const decision=check(save,key,now,env,null,{compatible});
        return {key, normal:R.found(save,key,false),shiny:R.found(save,key,true),
          prediction,...decision,
          nextVariant:compatible?M.nextVariant(save,key,prediction,now):null,
          eventVariant:compatible?M.nextVariant(save,key,prediction,now,{story:false}):null,
          ...(key==='audinite'&&compatible&&save?.adv?{hatchProgress:M.hatchProgress(save)}:{}),
          ...(includeOverview&&compatible&&save?.adv?{remaining:M.acquisitionOverview(save,key,gate(save))}:{}),
          variants:Object.fromEntries(['normal','shiny'].map(variant=>{
            const decision=check(save,key,now,env,variant,{compatible});
            const variantState={ready:!!decision.ready,mode:decision.mode,reason:decision.reason};
            if(R.canQueue(key)){
              const queued=check(save,key,now,env,variant,{compatible,queued:true});
              if(queued.ready)variantState.queuePriority=M.queuePriority(key,queued);
              variantState.autoTeam=!!queued.teamPlan?.length;
              variantState.queueNextVariant=compatible?queueNextVariant(save,key,now,queued,prediction):null;
              variantState.queueReason=!queued.ready?queued.reason||'当前条件未满足':
                (queueRetry.get(targetId({key,variant}))||0)>now?'等待重新尝试':
                variantState.queueNextVariant===variant?'':'下一颗进化石的版本暂不匹配';
            }
            return [variant,variantState];
          }))};
      })
    };
  }
  function clearJob(){
    if(job)restorePcSearch(job);
    if(job?.startedPusher)visible('#screen-casino.active .cs-uauto[aria-pressed="true"]')?.click();
    if(job?.teamEditor)visible('#evt-pick.open [data-evt-close]')?.click();
    if(!battleView.hold)SpiderPage.giveBack();
    clearTimeout(timer);
    clearTimeout(teamStepTimer);
    teamStepTimer=null;
    timer=null;
    job=null;
  }
  function stop(reason='已停止',acquired=false){
    if(job&&!job.queued)saveResume(MEGA_RESUME_KEY,null);
    if(job?.queued){
      const now=Date.now();
      nextScan=acquired?now:now+jitter(3000);
      if(acquired)groupReleased=groupSeen;
      if(!acquired)queueRetry.set(targetId(job),now+jitter(60000,0.9,1.25));
    }
    if(interleave?.guest&&job&&targetId(interleave.guest)===targetId(job))interleave.guest=null;
    if(interleaveCycle?.guest&&job&&targetId(interleaveCycle.guest)===targetId(job))interleaveCycle.guest=null;
    const ended=queueTimer===null;
    clearJob();
    message=reason;
    if(ended)void settleFarmTeam();
  }
  function stopQueue(reason){
    resumeWait=false;
    saveResume(MEGA_RESUME_KEY,null);
    clearTimeout(queueTimer);
    queueTimer=null;
    queueAccount=null;
    interleave=null;
    interleaveCycle=null;
    preemptReturn=null;
    preemptReturning=false;
    giantCooldown=null;
    giantSingle=null;
    giantNode=null;
    spotCycle=null;
    queueExit=null;
    groupSeen=groupReleased=null;
    stop(reason);
  }
  function scheduleTick(){
    clearTimeout(timer);
    if(!job){timer=null;return;}
    timer=setTimeout(()=>{
      if(!job)return;
      tick();
      if(job)scheduleTick();
    },jitter(460,0.8,1.4));
  }
  function scheduleQueue(){
    clearTimeout(queueTimer);
    queueTimer=setTimeout(()=>{
      if(queueTimer===null)return;
      scanQueue();
      if(queueTimer!==null)scheduleQueue();
    },jitter(780,0.8,1.4));
  }
  function wait(reason,ms=1800){
    message=reason;
    cooldown=Date.now()+jitter(ms);
  }
  function click(element,stage,delay=550){
    if(!element)return false;
    // 自动重挂做到一半时，不在它的窗口上点
    if(SpiderPage.locked){wait('等自动重挂弄完这一笔，马上接着来',900);return false;}
    SpiderPage.mark();
    consecutive=stage===lastStage?consecutive+1:0;
    lastStage=stage;
    if(consecutive>=3){
      if(loopRun&&!job){consecutive=0;wait('界面没有响应，稍后重试：'+stage,5000);return false;}
      stop('界面没有响应：'+stage);
      return false;
    }
    wait(stage,delay);
    element.click();
    return true;
  }
  const mapEntry=()=>tab('map')||visible('#side-chapter,#chapter-btn');
  const PAGE_NAMES={map:'进度页',team:'队伍页',underground:'地下通道页',pension:'培育屋页',adventure:'战斗页'};
  // 非用某一页不可时借过来；玩家正在点、打字或开着窗口就先等
  function borrow(id){
    wakeGame();
    if(SpiderPage.borrow(id))return true;
    message=SpiderPage.locked?'等自动重挂弄完这一笔，马上接着来':'等您手上的操作停一下，要用一会儿'+PAGE_NAMES[id];
    return false;
  }
  // 战斗不锁定在战斗页：开始时如果停在战斗页，就切到选图页一次，战斗由游戏照常推进，只是不播放动画。
  // 之后换图、重开都在后台做，玩家看哪一页就停在哪一页。
  // 游戏按最近在战斗页看到的平均步时推进后台战斗，开场动画最慢，看多了后台也会变慢，所以进入后马上切走。
  const battleView={park:false,hold:false,spot:'',since:0,timer:null};
  function enteredBattle(){
    battleView.park=true;
    battleView.hold=false;
    clearTimeout(battleView.timer);
    battleView.timer=setTimeout(()=>{
      const save=(job||queueTimer!==null||loopRun)&&!document.hidden&&read();
      if(save?.adv&&!rewardPending())leaveBattle(save);
    },jitter(320));
  }
  // 剧情选择和馆主战要在战斗页才会继续
  const needsBattlePage=adv=>!!adv.pending||!adv.battle&&adv.nodes?.[Number(adv.node)||0]?.type==='gym';
  // .ti-go 是标题画面的「继续」，点它之前切页不会生效
  const modalOpen=()=>!!visible('.dexcard-modal,dialog[open],#modal-root.open,.ti-go');
  function leaveBattle(save){
    if(!battleView.park||!on('adventure')||modalOpen())return false;
    const live=liveWildRoute(save);
    if(needsBattlePage(live)||battleView.hold&&!live.battle)return false;
    const button=SpiderPage.away||mapEntry();
    if(!button)return false;
    battleView.hold=false;
    battleView.spot='';
    // 已经进到战斗页，说明上一次进入或重开有响应，连续点击计数重新开始
    lastStage='';
    if(SpiderPage.away)SpiderPage.giveBack(true);
    else button.click();
    return true;
  }
  function followBattle(save){
    const now=Date.now();
    if(now<cooldown||modalOpen())return false;
    if(on('adventure')){
      if(!leaveBattle(save))return false;
      cooldown=now+jitter(500);
      return true;
    }
    battleView.park=false;
    const live=liveWildRoute(save);
    const spot=live.battle?'':live.chapter+':'+live.node;
    if(!spot||spot!==battleView.spot){battleView.spot=spot;battleView.since=now;return false;}
    // 离开战斗页后路线停住不动（馆主战、剧情选择），借战斗页处理完再送回去
    if(now-battleView.since<(needsBattlePage(live)?6000:12000))return false;
    cooldown=now+jitter(500);
    if(!borrow('adventure'))return true;
    battleView.park=battleView.hold=true;
    battleView.spot='';
    return true;
  }
  // 章节 Mega 战的配队只有进度页上才有
  function selectChapter(chapter){
    if(!borrow('map'))return false;
    const row=visible('.mp-row[data-ch="'+chapter.i+'"]');
    if(!row){
      const region=visible('.rg[data-rg="'+chapter.r+'"]');
      if(!click(region,'定位目标地区'))stop('当前地图没有目标地区入口');
      return false;
    }
    if(!row.classList.contains('sel')){
      click(row,'选择目标章节');
      return false;
    }
    return true;
  }
  // 队列空等条件时没有要看的战斗，也不停在战斗页
  function waitOffBattle(save,reason){
    message=reason;
    if(on('adventure'))followBattle(save);
  }
  let enterFails=0;
  // 进入或重开一章。直接在后台换图，页面留给玩家
  function retryChapter(chapter,routeRestart,delay=1500){
    const stage=routeRestart?'重开目标章节':'进入目标章节';
    wakeGame();
    const why=SpiderPage.enter(chapter.i,routeRestart);
    if(why){
      if(++enterFails>=3){enterFails=0;stop(stage+'没有成功：'+why);}
      else wait(stage+'没有成功，再试一次：'+why,1500);
      return false;
    }
    enterFails=consecutive=0;
    lastStage='';
    wait(stage,routeRestart?delay:1200);
    if(routeRestart)turns++;
    return true;
  }
  function clickAdvance(stage='推进游戏内战斗'){
    const advance=visible('#screen-adventure.active #adv-next,#screen-adventure.active .adv-next,#screen-adventure.active [data-advance]');
    if(advance)click(advance,stage,900);
  }
  function setPcSearch(input,value){
    input.value=value;
    input.dispatchEvent(new Event('input',{bubbles:true}));
  }
  function restorePcSearch(task){
    if(!task.pcSearch)return;
    const input=q('#screen-team #pc-search');
    if(input?.value===task.pcSearch.applied)setPcSearch(input,task.pcSearch.previous);
    task.pcSearch=null;
  }
  function clearPcFiltersBeforeSpotSearch(){
    let cleared=false;
    try{
      if(localStorage.getItem('spiderPcFilter')){
        localStorage.setItem('spiderPcFilter','');
        document.dispatchEvent(new CustomEvent('spider-pc-filter-change'));
        chrome.storage?.local?.set({spiderPcFilter:''}).catch?.(()=>{});
        cleared=true;
      }
    }catch{}
    for(const btn of document.querySelectorAll('#screen-team.active #pc-shiny.on, #screen-team.active #pc-fav.on')){
      if(btn.getClientRects().length){btn.click();cleared=true;}
    }
    for(const btn of document.querySelectorAll('#screen-team.active #pc-active .pill[data-clear]:not([data-clear="q"]):not([data-clear="all"]):not([data-clear="shiny"]):not([data-clear="fav"])')){
      if(btn.getClientRects().length){btn.click();cleared=true;}
    }
    return cleared;
  }
  function prepareSpotTeam(save,plan){
    const live=liveWildRoute(save);
    if(live.pending||save.adv.zone||save.adv.event||save.adv.league||save.adv.tower||
      visible('.dexcard-modal,dialog[open],#swap-hint'))return;
    if(!on('team')){
      if(borrow('team'))wait('打开队伍和仓库',450);
      return;
    }
    if(clearPcFiltersBeforeSpotSearch()){
      wait('清除仓库筛选条件',350);
      return;
    }
    const input=q('#screen-team.active #pc-search');
    if(!input)return stop('找不到仓库搜索框');
    const {uid,id,slot}=plan[0];
    if(job.teamSwap===uid)return stop('游戏未确认定点宝可梦入队，稍后重试');
    const search=String(id);
    if(input.value!==search){
      job.pcSearch={previous:job.pcSearch?.previous??input.value,applied:search};
      setPcSearch(input,search);
      wait('在仓库查找定点宝可梦',350);
      return;
    }
    const source=visible('#pc-grid .pc-cell[data-uid="'+CSS.escape(uid)+'"]:not(.away):not([data-out])');
    const slots=q('#team-mini.show')||q('#team-slots');
    const destination=slots?.children[slot];
    if(!source&&job.pcScrollFor!==uid){
      job.pcScrollFor=uid;
      input.scrollIntoView({block:'center'});
      wait('定位仓库中的定点宝可梦',350);
      return;
    }
    if(!source||!destination)return stop('仓库当前未显示可上场的定点宝可梦或队伍位置');
    if(live.battle){message='定点自动配队 · 本场战斗结束后换上';return;}
    if((destination.dataset.teamUid||'')!==(save.team?.[slot]||''))return stop('队伍位置已变化，稍后重试');
    const from=source.getBoundingClientRect(),to=destination.getBoundingClientRect();
    const point=rect=>({clientX:rect.left+rect.width/2,clientY:rect.top+rect.height/2});
    const emit=(target,type,position,buttons)=>target.dispatchEvent(new PointerEvent(type,{
      ...position,bubbles:true,cancelable:true,pointerId:1,pointerType:'mouse',isPrimary:true,button:0,buttons
    }));
    const start=point(from),end=point(to);
    keepFarmTeam(save,slot,uid);
    emit(source,'pointerdown',start,1);
    emit(document,'pointermove',{...start,clientX:start.clientX+8},1);
    emit(document,'pointermove',end,1);
    emit(document,'pointerup',end,0);
    job.teamSwap=uid;
    job.freshRoute=true;
    wait('定点自动配队 · 确认第 '+(slot+1)+' 位已换上',650);
  }
  function clickTeamStep(button,stage){
    const delay=jitter(340,0.8,1.45);
    if(!click(button,stage,delay))return false;
    clearTimeout(teamStepTimer);
    teamStepTimer=setTimeout(()=>{
      teamStepTimer=null;
      tick();
    },delay);
    return true;
  }
  function hasFullRaidTeam(save,zone){
    const teamBtn=visible('.mp-det [data-lz-team="'+zone+'"]');
    const badgeText=teamBtn?.parentElement?.querySelector('.rt-n')?.textContent?.trim()||'';
    const match=/^(\d+)\s*\/\s*(\d+)$/.exec(badgeText);
    if(match)return Number(match[2])>0&&Number(match[1])>=Number(match[2]);
    const list=save?.eventTeams?.['zone:'+zone];
    if(!Array.isArray(list)||list.length<6)return false;
    const owned=new Set((save.mons||[]).map(mon=>mon?.uid).filter(Boolean));
    return list.filter(uid=>owned.has(uid)).length>=6;
  }
  function prepareRaidTeam(zone){
    const editor=visible('#evt-pick.open');
    if(job.teamEditor){
      if(!editor){
        if(!job.teamOptimized){stop('固定事件配队窗口未打开，暂不挑战');return false;}
        job.teamEditor=false;
        return true;
      }
      if(job.teamOptimized){
        clickTeamStep(visible('#evt-pick.open [data-evt-close]'),'关闭已优化的活动队伍');
      }else{
        const optimize=visible('#evt-pick.open #evt-opt');
        if(!optimize){stop('该固定事件没有一键优化按钮，暂不挑战');return false;}
        if(clickTeamStep(optimize,'一键优化固定事件队伍'))job.teamOptimized=true;
      }
      return false;
    }
    if(editor){wait('等待关闭已打开的其他配队窗口',1500);return false;}
    const team=visible('.mp-det [data-lz-team="'+zone+'"]');
    if(!team){stop('找不到固定事件的配队入口，暂不挑战');return false;}
    if(clickTeamStep(team,'打开固定事件队伍'))job.teamEditor=true;
    return false;
  }
  function startInterleave(save){
    const now=Date.now();
    const lower=chooseTarget(save,now,{after:job})||chooseTarget(save,now,{wildOnly:true});
    if(!lower)return false;
    interleave={home:{key:job.key,variant:job.variant},guest:lower.target};
    clearJob();
    nextReview=now+jitter(3500,0.8,1.45);
    startJob(save,lower.target.key,lower.target.variant,lower.decision,true,null,true);
    return true;
  }
  const spotAttempts=(save,key)=>Number(save.mega?.q?.[key])||0;
  // 存档慢几秒：定点的次数、冷却和等着捡的石头换成游戏里的实时数字，不然刚判定过会当成没判定
  function readNow(){
    const save=read(),live=save&&askPredict(save,'spots',{keys:spotKeys});
    if(!live)return save;
    const {mega}=save;
    return {...save,stats:{...save.stats,battles:live.battles},mega:{...mega,...live.mega,g:{...mega?.g,...live.g},s:{...mega?.s,...live.s}}};
  }
  function finishCycleSegment(label){
    clearJob();
    nextScan=Date.now();
    message=label;
  }
  function liveWildRoute(save){
    const rid='mega-farm-'+crypto.randomUUID();
    let state;
    const receive=event=>{
      try{
        const reply=JSON.parse(event.detail);
        if(reply.rid===rid&&reply.ok&&reply.data.account===accountOf(save))state=reply.data;
      }catch{}
    };
    document.addEventListener('spider-road-result',receive);
    try{
      document.dispatchEvent(new CustomEvent('spider-road-request',{detail:JSON.stringify({rid,cmd:'mega-farm-progress'})}));
    }finally{document.removeEventListener('spider-road-result',receive);}
    return state||save.adv;
  }
  // 遇敌预测在游戏页面里算（predict-core.js）。没加载、存档对不上或算不出时返回空
  function askPredict(save,cmd,args={}){
    const rid='farm-'+crypto.randomUUID();
    let reply=null;
    const receive=event=>{
      try{
        const data=JSON.parse(event.detail);
        if(data.rid===rid)reply=data;
      }catch{}
    };
    document.addEventListener('spider-predict-result',receive);
    try{
      document.dispatchEvent(new CustomEvent('spider-predict-request',{detail:JSON.stringify({...args,rid,cmd})}));
    }finally{document.removeEventListener('spider-predict-result',receive);}
    return reply?.ok&&reply.account===accountOf(save)?reply.data:null;
  }
  const PREDICT_NOTES={
    off:'遇敌预测和实际不符，野外的先暂停。到「设置 → 预测校验」点「重新启用」后接着刷',
    lost:'读不到游戏数据，算不出会遇到谁，先暂停。请刷新游戏页'
  };
  // 预测现在能不能用：on 可用，proving 游戏刚更新、先核对几场，off 不符已停用，lost 一直读不到游戏数据
  let predictSeen={at:0},predictMissing=0;
  function predictState(save){
    const now=Date.now();
    if(now-predictSeen.at<700)return predictSeen;
    const wild=window.SpiderPredictCheck?.list().find(item=>item.kind==='wild'),alive=!!wild&&askPredict(save,'ready');
    predictMissing=alive||!gameEntered()?0:predictMissing||now;
    const state=predictMissing&&now-predictMissing>5000?'lost':wild?.state||'proving';
    return predictSeen={at:now,state,note:PREDICT_NOTES[state]||'',ok:wild?.ok||0,need:wild?.need||0};
  }
  // 目标里有只因为预测停用才刷不了的，返回原因
  const pausedNote=(save,targets)=>{
    const {note}=predictState(save),now=Date.now(),env=environment();
    return note&&targets.some(target=>check(save,target.key,now,env,target.variant,{queued:true}).mode==='wild')?note:'';
  };
  // 停用后点了「重新启用」，不用等下一轮
  function predictChanged(){
    predictSeen={at:0};
    nextScan=cooldown=0;
    queueRetry.clear();
  }
  // 返回 true 时本次不能再换图。分批计算要等下一批，吃果后必须按实际效果重算路线。
  function eatBerries(save){
    const now=Date.now();
    if(!autoEatBerry||now<berryAt)return false;
    const best=askPredict(save,'berries',{...berryRules,gem:job.key});
    if(!best){berryAt=now+20000;berryState=null;return false;}
    if(best.deferred)return false;
    if(best.busy){wait('正在比较树果效果，算完再看路线',400);return true;}
    berryState=best.none?null:{...best,key:job.key};
    if(!best.eat.length){berryAt=now+best.again;return false;}
    const key=best.eat[0];
    const result=askPredict(save,'eat',{key,account:accountOf(save),least:berryRules.least?.[key]});
    // 同步请求后游戏状态可能已经变化，即使没吃成也不能执行刚才的旧路线。
    if(!result?.ate){
      berryAt=now+20000;
      berryState=null;
      wait('树果未生效，按当前状态重新核对路线',600);
      return true;
    }
    const more=best.eat.length>1;
    berryAt=more?0:now+2500;
    job.ahead=null;
    wait(more?'树果已生效，正在核对下一种':'树果已生效，正在重新预测路线',more?2500:400);
    return true;
  }
  const specialName=adv=>adv.league?'联盟':adv.tower?'对战塔':adv.event?'活动':adv.zone?raidKeyOf(adv.zone)?'限时 Mega 战':'神兽':'';
  // 现在这场特殊战斗是不是正在刷的这颗自己进去的
  const ownSpecial=adv=>job.mode==='raid'?raidKeyOf(adv.zone)===job.key:job.mode==='weekly'?Number(adv.zone?.id)===job.weeklyId:job.mode==='tower'&&!!adv.tower;
  const otherFight=adv=>sweepLease?'一键扫荡':adv.tower&&globalThis.SpiderTaskHooks?.daily?.state().running?'糖果工厂':'';
  const yieldNote=adv=>otherFight(adv)?'先让「'+otherFight(adv)+'」打完':'您在打'+specialName(adv)+'，打完退出来就接着刷';
  // 插件自己进去的那场限时战。停了再开、取消勾选以后人还在里面，要先退出来才能刷别的
  let ourRaid='';
  // 刷野外目标：后面每一场在哪片草丛会遇到谁都算得出，这条路上有目标就打过去，没有才比较继续走和重开
  function wildJob(save,decision){
    // 时段、天气没到，或预测停用了：打完手上这一场，留在这里等
    if(!decision.ready){
      followBattle(save);
      wait(decision.reason+(decision.next?' · '+new Date(decision.next).toLocaleString():''),job.queued?1500:12000);
      return;
    }
    if(save.adv.zone||save.adv.league||save.adv.tower){
      retryChapter(D.chapters[decision.target.i],false);
      return;
    }
    const state=predictState(save);
    if(state.state==='proving'){proveWild(save,D.chapters[decision.target.i],state);return;}
    // 穿插任务先确认是否要交还战斗位，避免即将离开时消耗树果。
    const guest=isInterleaveGuest(job);
    if(!guest&&eatBerries(save))return;
    const plan=askPredict(save,'plan',{gem:job.key,heading:job.heading});
    if(!plan){wait('正在读取游戏数据',1500);return;}
    if(plan.act==='lost'){stopQueue('存档正在别的标签页使用，已停止');return;}
    job.ahead=plan.next?.fights??null;
    if(plan.act==='none'){
      if(guest){
        const live=liveWildRoute(save);
        if(!live.pending&&!blockingBattle(live)&&finishGuest(save))return;
        if(!live.pending&&eatBerries(save))return;
      }
      const reason=plan.blocked?'正在生效的树果让它不会出现':'现在没有能遇到它的草丛';
      // 走到这里，能换的果都试过了。清单里的先刷别的，过一分钟再来看它
      if(!job.queued){followBattle(save);wait(reason+'，先等着',plan.blocked&&autoEatBerry?2500:12000);}
      else stop('暂时跳过 '+names.get(job.key)+' · '+reason);
      return;
    }
    walkWild(save,plan,guest);
  }
  // 游戏刚更新：在目标那张图上照常打，只拿每场遇到的和预测对，对上几场再按预测走
  function proveWild(save,chapter,{ok,need}){
    const live=askPredict(save,'route');
    if(live&&live.chapter!==chapter.i&&live.leave){if(!retryChapter(chapter,false))return;}
    else followBattle(save);
    if(job)message='正在核对预测 '+ok+'/'+need+' · '+D.placeName(chapter.n);
  }
  function walkWild(save,plan,guest){
    const place=D.placeName(plan.place),live=liveWildRoute(save);
    job.place=place;
    const next=plan.next?'还有 '+plan.next.fights+' 场遇到 · ':'';
    // 路线已经换成新的，说明上一次重开有响应
    if(job.route!==plan.route){job.route=plan.route;job.heading=null;lastStage='';}
    // 穿插时定点冷却满了就回去，目标马上就到（3 场内）才先打完
    if(!(plan.act==='stay'&&plan.next?.fights<=3)&&!blockingBattle(live)&&!live.pending&&finishGuest(save))return;
    if(guest&&!live.pending&&eatBerries(save))return;
    // 有弹窗时游戏在后面照常打，所以不等弹窗关掉
    if(plan.act==='stay'||!plan.leave||live.pending){
      if(followBattle(save))return;
      message=plan.wait?(next||'附近没有目标 · ')+'先往下打，快到了再进图':next+(plan.act==='stay'?'':'这一场打完后去 ')+place;
      return;
    }
    const same=live.chapter===plan.ch;
    if(job.heading!==plan.ch){job.heading=plan.ch;lastStage='';}
    retryChapter(D.chapters[plan.ch],same,700);
    if(job)message=next+(same?'重开 ':'前往 ')+place;
  }
  // 穿插进来的野外目标：定点的冷却补满了，就交还给定点
  function finishGuest(save){
    if(interleave?.guest&&targetId(interleave.guest)===targetId(job)&&!(M.predict(save,interleave.home.key)?.cool>0)){
      interleave.guest=null;
      clearJob();
      nextScan=Date.now();
      message='定点冷却已满 · 本轮目标草丛结算完成';
      return true;
    }
    if(interleaveCycle?.guest&&targetId(interleaveCycle.guest)===targetId(job)
      &&!queuedSpotChoices(save,Date.now()).coolingSpots.length){
      interleaveCycle.guest=null;
      interleaveCycle.phase='roll';
      interleaveCycle.rolled.clear();
      clearJob();
      nextScan=Date.now();
      message='全员定点冷却已满 · 本轮目标草丛结算完成';
      return true;
    }
    return false;
  }
  function leaveRolledSpot(save){
    if(giantEnabled&&interleaveEnabled&&giantUnlocked(save)){
      giantSingle={key:job.key,variant:job.variant};
      giantNode=null;
      clearJob();
      nextScan=Date.now();
      message='判定已计入 · 前往巨人洞窟补足该定点冷却';
      return true;
    }
    const live=liveWildRoute(save);
    if(blockingBattle(live)||live.pending||visible('.dexcard-modal'))return false;
    if(giantEnabled&&giantUnlocked(save)){
      giantCooldown=giantCooldown||{phase:'roll',rolled:new Set()};
      giantCooldown.rolled.add(job.key);
      clearJob();
      nextScan=Date.now();
      message='判定已计入 · 本圈继续踩点或进巨人洞窟补全员冷却';
      return true;
    }
    if(cycleInterleaveEnabled&&(!interleaveCycle||interleaveCycle.phase!=='fill'||chooseTarget(save,Date.now(),{wildOnly:true}))){
      interleaveCycle=interleaveCycle||{phase:'roll',rolled:new Set(),guest:null};
      interleaveCycle.rolled.add(job.key);
      clearJob();
      nextScan=Date.now();
      message='判定已计入 · 本圈继续踩点或穿插野外补全员冷却';
      return true;
    }
    return interleaveEnabled&&startInterleave(save);
  }
  // 这条路线实时的样子；读不到实时数据时按存档算
  function spotRoute(save){
    const live=askPredict(save,'route'),adv=live||save.adv,node=Number(adv.node)||0,nodes=adv.nodes||[],{left,cool}=M.predict(save,job.key)||{};
    return {rolls:spotAttempts(save,job.key),battles:Number(save.stats?.battles)||0,cool:cool||0,waiting:left===0,
      at:nodes.findIndex((item,i)=>i>=node&&(item.gem||item.find?.gem)===job.key),chapter:adv.chapter,node,size:nodes.length,
      free:live?!live.pending&&live.leave:!blockingBattle(adv)&&!adv.pending};
  }
  // 地点判定只在进图或重开的那一刻做，走没走到那个地点都一样，所以冷却打满就马上重开。
  // 重开后游戏没有判定（比如天气刚好变了）时，先照常打满一轮再试，免得一直重开
  function restartSpot(chapter,spot){
    if(!spot.free)return false;
    if(retryChapter(chapter,true)&&job)job.redo={rolls:spot.rolls,battles:spot.battles};
    return true;
  }
  const spotRetried=spot=>job.redo?.rolls===spot.rolls&&spot.battles-job.redo.battles<D.mega.spotGap;
  const spotDue=spot=>!spot.waiting&&!spot.cool&&!spotRetried(spot);
  const rolledNow=spot=>job.cycle&&!!spot&&spot.chapter===job.target.i&&spot.rolls>job.spotStart;
  const REGION_NAMES={kanto:'关都',johto:'城都',hoenn:'丰缘',sinnoh:'神奥',unova:'合众',kalos:'卡洛斯'};
  /* 限时 Mega 战快关了还没打完：吃一个雾莲果，多留 1 小时。同一场雨只能续一次，续完要隔 1 小时才会再开。默认开着，留 3 个 */
  const RAID_BERRY='spiderRaidBerryV1';
  let raidBerry={on:true,keep:3},raidBerryAt=0;
  const readRaidBerry=value=>{raidBerry={on:value?.on!==false,keep:Math.min(999,Math.max(0,Math.floor(Number(value?.keep??3))||0))};};
  chrome.storage.local.get(RAID_BERRY).then(saved=>readRaidBerry(saved[RAID_BERRY])).catch(()=>{});
  chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes[RAID_BERRY])readRaidBerry(changes[RAID_BERRY].newValue);});
  function extendRaid(save){
    const now=Date.now(),slot=Math.floor(now/R.hour),rule=D.raids.find(item=>item.key===job.key);
    if(!raidBerry.on||now<raidBerryAt||(slot+1)*R.hour-now>9*60000||!rule||!M.raidCanExtend(rule,save,slot))return;
    raidBerryAt=now+60000;
    void globalThis.SpiderMain('raid-berry',{keep:raidBerry.keep}).then(reply=>{
      if(reply?.ok)raidBerryAt=now+3600000;
      globalThis.SpiderLog?.note?.('mega',reply?.ok?'吃了雾莲果，'+names.get(rule.key)+'多留 1 小时':'没吃雾莲果：'+(reply?.error||'游戏没有回应'));
    }).catch(()=>{});
  }
  // 日志里要看的：限时 Mega 战现在开着哪几场、什么时候关，没开的下次什么时候开
  function raidsNow(){
    const save=read(),now=Date.now(),slot=Math.floor(now/R.hour);
    return save?.adv&&{berry:raidBerry,list:D.raids.map(rule=>{
      const open=M.raidOpen(rule,save,slot),at=open?M.raidCloses(rule,save,slot):M.nextRaid(rule,save,slot);
      return names.get(rule.key)+(open?' 开着，关门 ':' 下次 ')+(at?new Date(at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',hour12:false}):'一个月内没有');
    })};
  }
  // 「战斗 → 限时首领」要的
  function limitState(){
    if(!read()?.adv)return {error:'等待游戏载入。'};
    const boss=globalThis.SpiderBosses;
    return {titan:boss?.now?.titan||null,arceus:boss?.now?.arceus||null,uses:{titan:!!globalThis.SpiderTasks?.uses('titan'),arceus:!!globalThis.SpiderTasks?.uses('arceus')},on:!!globalThis.SpiderTasks?.on,
      notes:{titan:globalThis.SpiderTaskHooks?.titan?.state?.().note||'',arceus:globalThis.SpiderTaskHooks?.arceus?.state?.().note||''}};
  }
  // 限时战的胜负：连输 5 场就不打了，等下次开门。让开又回来、换异色和普通，都接着数
  const RAID_LOSSES=5;
  let raidTally=null;
  function countRaid(save){
    const zone=save.adv.zone,tries=Number(zone.tries)||1,wins=Number(save.stats?.wins)||0,now=Date.now();
    if(raidTally?.key!==job.key||now>=raidTally.until){
      const rule=D.raids.find(item=>item.key===job.key);
      raidTally={key:job.key,until:rule?M.raidCloses(rule,save,Math.floor(now/R.hour)):now+R.hour,tries,wins,lost:0,won:false};
    }
    if(wins>raidTally.wins)Object.assign(raidTally,{lost:0,won:true});
    else if(tries>raidTally.tries)raidTally.lost+=tries-raidTally.tries;
    Object.assign(raidTally,{tries,wins});
    return raidTally;
  }
  function battleJob(save,decision,spot){
    const chapter=D.chapters[job.target.i];
    const raid=job.mode==='raid';
    const zone=9000000+R.ids[job.key];
    if(raid&&save.adv.zone?.mch===job.key){
      job.teamOptimized=false;
      lastStage='';
      message='目标 Mega 战中';
      ourRaid=job.key;
      const tally=countRaid(save);
      if(tally.lost>=RAID_LOSSES){
        const reason='连输 '+tally.lost+' 场，打不过，等下次开门';
        blocked.set(job.key,{reason,until:tally.until});
        globalThis.SpiderLog?.note?.('mega',names.get(job.key)+'：'+reason);
        job.exit={...completedExit(save.adv.zone,names.get(job.key)+' '+reason),empty:true};
        exitCompletedZone(save,Date.now(),job.exit);
        return;
      }
      // 一场都没赢过的，续时也是白续
      if(tally.won)extendRaid(save);
      turns=Math.max(0,Number(save.mega?.r?.[job.key]||0)-job.startAttempts);
      if(!followBattle(save)&&!save.adv.battle)clickAdvance();
      return;
    }
    const rolledHere=rolledNow(spot);
    if(rolledHere&&!spot.waiting){
      const live=liveWildRoute(save);
      if(!blockingBattle(live)&&!live.pending){
        if(spotCycle?.giant)(spotCycle.rolled||=new Set()).add(job.key);
        finishCycleSegment('判定已记入存档 · 立即切到下一个地点');
      }
      return;
    }
    if(!decision.ready&&!rolledHere){
      if(job.teamEditor){stop(decision.reason);return;}
      wait(decision.reason+(decision.next?' · '+new Date(decision.next).toLocaleString():''),12000);
      return;
    }
    if(raid){
      if(autoOptimizeRaid&&job.teamEditor&&!prepareRaidTeam(zone))return;
      if(!selectChapter(chapter))return;
      const enter=visible('.mr-act .mp-go[data-zone="'+zone+'"]');
      if(enter){
        if(!autoOptimizeRaid){
          if(click(enter,'挑战目标 Mega 战',1500))enteredBattle();
          return;
        }
        if(!job.teamOptimized&&hasFullRaidTeam(save,zone))job.teamOptimized=true;
        if((job.teamOptimized||prepareRaidTeam(zone))&&click(enter,'挑战目标 Mega 战',1500))enteredBattle();
        return;
      }
      const raidTab=visible('.mp-det [data-ch-tab="raid"]:not(.on)');
      if(raidTab){click(raidTab,'选择章节 Mega 战');return;}
      const reason='游戏未开放目标挑战，等下一时窗复核';
      blocked.set(job.key,{reason,until:(Math.floor(Date.now()/R.hour)+1)*R.hour});
      wait(reason,12000);
      return;
    }
    const adv=save.adv,placeZh=D.placeName(job.target.n);
    if(spot.chapter!==chapter.i||adv.zone||adv.league||adv.tower){
      retryChapter(chapter,false);
      return;
    }
    if(!job.cycle&&spotDue(spot)&&restartSpot(chapter,spot)){
      if(job)message='冷却已打满 · 重开 '+placeZh+' 再判定一次';
      return;
    }
    if(followBattle(save))return;
    if(!spot.size){wait('等待目标路线加载');return;}
    if(!job.cycle&&job.queued&&spot.cool&&spot.rolls&&!spot.waiting&&leaveRolledSpot(save))return;
    if(job.cycle){
      if(spot.waiting&&spot.at>=0){
        lastStage='';
        clickAdvance('地点循环 · '+placeZh);
      }else if(spot.free)stop(spot.waiting?'未在本轮路线看到待领取的地点进化石':'本轮未计入地点判定 · 等待重新尝试');
      return;
    }
    // 石头等着捡却不在剩下的路线上，或者这条路线走完了：重开
    if(spot.waiting?spot.at<0&&!spotRetried(spot):spot.node>=spot.size){
      restartSpot(chapter,spot);
      return;
    }
    lastStage='';
    message=spot.waiting&&spot.at>=0?'地点进化石已生成 · 前往拾取（节点 '+(spot.at+1)+'）':
      '累计定点冷却所需战斗 · 剩 '+Math.max(1,spot.cool)+' 场';
    clickAdvance();
  }
  function fixedJob(save){
    const target=job.target;
    const chapter=D.chapters[target.i];
    if(save.adv.gifts?.[target.gift])return stop('剧情奖励已经结算，未检测到新的所选石头');
    if(save.adv.chapter!==chapter.i||save.adv.zone||save.adv.league||save.adv.tower){
      retryChapter(chapter,false);
      return;
    }
    if(followBattle(save))return;
    message=target.id?'等待指定的固定 Mega Boss 结算':'前往一次性剧情赠礼';
    const pending=save.adv.pending;
    if(pending?.type==='gift'){
      if(pending.gift?.key!==target.gift)return stop('当前是其他剧情选择，未继续操作');
      const items=pending.gift?.items||[];
      if(!items.includes(job.key))return stop('这份剧情赠礼没有所选石头');
      const selector='.hatch-fx.gift .gift-item[data-id="'+job.key+'"]';
      const card=visible(selector);
      if(card){
        const gift=card.closest('.hatch-fx.gift');
        if(!card.classList.contains('on')&&card.classList.contains('ready')){
          click(card,'选择指定进化石');return;
        }
        if(gift.classList.contains('auto')&&q('.gift-tap')?.style.opacity==='1'){
          gift.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));
          wait('领取指定进化石',1200);return;
        }
        const confirm=visible('.hatch-fx.gift .gift-go');
        if(card.classList.contains('on')&&confirm)click(confirm,'确认领取指定进化石',1200);
        return;
      }
      const chooser=q('.item-choice.ready');
      const options=chooser?[...chooser.querySelectorAll('.ic-item')]:[];
      if(options.length===items.length){
        const option=options[items.indexOf(job.key)];
        if(!option.classList.contains('on'))click(option,'选择指定进化石');
        else click(visible('.item-choice .ic-go'),'确认领取指定进化石',1200);
      }
      return;
    }
    if(save.adv.battle)return;
    const nodes=save.adv.nodes;
    if(Array.isArray(nodes)&&nodes.length){
      const index=Number(save.adv.node)||0;
      const rewardIndex=nodes.findIndex(node=>target.id?node.id===target.id&&node.once===target.once:node.gift?.key===target.gift);
      if(rewardIndex<0 || index>rewardIndex){
        if(job.fixedRetried)return stop('重开后仍未发现目标剧情节点');
        job.fixedRetried=true;
        job.fixedRestart=true;
        return;
      }
    }
    clickAdvance();
  }
  function stockJob(save,decision){
    if(job.mode==='geode'){
      if(!decision.ready)return stop('至尊晶洞已用完，未获得所选石头');
      if(!on('underground')){if(borrow('underground'))wait('前往地下通道',550);return;}
      if(!q('[data-ug-tab="geo"].on')){click(visible('[data-ug-tab="geo"]'),'打开晶洞页');return;}
      if(visible('[data-ug-big],.dexcard-modal')){
        const close=visible('.dexcard-modal .dc-x,.ug-big .dc-x');
        if(close)click(close,'关闭晶洞结算');
        else wait('等待晶洞结算',3000);
        return;
      }
      const gem=visible('[data-ug-geode="4"]');
      if(gem){
        if(click(gem,'开启至尊晶洞',1800))turns++;
        lastStage='';
      }else wait('等待至尊晶洞按钮');
      return;
    }
    if(job.mode==='nursery'){
      if(!decision.ready){wait(decision.reason,12000);return;}
      // 没有能孵的蛋时不占用页面
      if(!on('pension')){
        if(decision.egg&&borrow('pension'))wait('前往培育屋',550);
        return;
      }
      if(visible('.dexcard-modal')){
        const close=visible('.dexcard-modal .dc-x,.dexcard-modal button[data-close]');
        if(close)click(close,'关闭孵化结果');
        else wait('等待孵化结果关闭');
        return;
      }
      const egg=[...document.querySelectorAll('.pen-nest.ready[data-egg]:not(.hatching)')]
        .find(el=>el.dataset.egg===decision.egg);
      // 蛋在另一个分页里时先翻过去
      if(egg&&!egg.offsetParent){click(visible('[data-pen-tab="egg"]'),'打开蛋那一页',700);return;}
      if(egg){
        if(click(egg,'孵化目标蛋',2200))turns++;
        lastStage='';
      }
      return;
    }
    if(job.mode==='pusher'){
      const button=pusher();
      if(!button)return stop('推币机页面已离开');
      if(job.startedPusher && button.getAttribute('aria-pressed')!=='true') return stop('游戏结束了自动投币，请检查代币余额');
      if(!job.startedPusher){
        job.startedPusher=button.getAttribute('aria-pressed')!=='true';
        if(job.startedPusher)click(button,'开启游戏原生自动投币',3000);
      }
      message='推币机正在寻找胡地石';
      return;
    }
    if(job.mode==='tower'){
      if(save.adv.tower){
        message='对战塔进行中，等待到达奖励楼层';
        if(!followBattle(save)&&!save.adv.battle)clickAdvance();
        return;
      }
      const start=visible('[data-tw-go],[data-tw-follow]');
      if(!start)return stop('对战塔下一轮入口暂未开放');
      if(click(start,'进入对战塔挑战',1800))enteredBattle();
      return;
    }
    if(job.mode==='weekly'){
      if(save.adv.zone){
        message='每周 Mega 战进行中';
        if(!followBattle(save)&&!save.adv.battle)clickAdvance();
        return;
      }
      stop('每周精英 Mega 战没有一键优化，暂不挑战');
    }
  }
  function completeJob(save,summary,got=true){
    if(got&&job.queued&&!spotCycle&&job.variant){
      const other=job.variant==='normal'?'shiny':'normal';
      const nextTarget={key:job.key,variant:other};
      const stillMissing=missing(save,nextTarget);
      const alreadyQueued=queueTargets.some(t=>targetId(t)===targetId(nextTarget));
      if(stillMissing&&!alreadyQueued&&R.canQueue(job.key)){
        const idx=queueTargets.findIndex(t=>t.key===job.key&&t.variant===job.variant);
        if(idx>=0)queueTargets.splice(idx,1,nextTarget);
        else queueTargets.push(nextTarget);
        saveMegaQueue();
        try{chrome.storage?.local?.set({megaBatchTargets:queueTargets.filter(t=>missing(save,t))}).catch?.(()=>{});}catch{}
      }
    }
    // 还要回原来的神兽区域时，队列先不结束，由 scanQueue 送回去再收尾
    if(job.queued&&(preemptReturn||queueTargets.some(target=>missing(save,target))))stop(summary,true);
    else if(job.queued)stopQueue(summary+' · 队列已完成');
    else stop(summary,true);
  }
  function raidKeyOf(zone){
    if(!zone)return null;
    return zone.mch||Object.keys(R.ids).find(key=>9000000+R.ids[key]===Number(zone.id))||null;
  }
  function completedExit(zone,summary){
    return {id:zone.id,mch:raidKeyOf(zone),summary,next:0,actions:0};
  }
  function exitCompletedZone(save,now,exit){
    const zone=save.adv.zone;
    if(!zone||zone.id!==exit.id||raidKeyOf(zone)!==exit.mch)return true;
    if(now<exit.next)return false;
    if(rewardPending()){
      message=exit.summary+' · 等待奖励确认';
      return false;
    }
    if(exit.actions>=3){
      message=exit.summary+' · 请在进度页进入关都第 1 章';
      return false;
    }
    exit.actions++;
    exit.next=now+1500;
    const why=SpiderPage.enter(exitChapter.i,false);
    message=exit.summary+(why?' · '+why:' · 回到关都第 1 章');
    return false;
  }
  function tick(){
    if(!job||pausing)return;
    if(document.hidden){message='页面在后台，等待可见';return;}
    wakeGame();
    const now=Date.now(),save=readNow();
    if(!save?.adv||!gameLoaded()||(!gate(save)&&job.mode!=='fixed'))return stop('存档或游戏尚未载入');
    if(job.queued&&accountOf(save)!==queueAccount)return stopQueue('存档已切换，队列停止');
    if(rewardPending()){message='等待获得确认';return;}
    const group=activeGroupBattle(save.adv);
    if(job.groupReleased!==group)job.groupReleased=null;
    if(job.exit){
      if(exitCompletedZone(save,now,job.exit))completeJob(save,job.exit.summary,!job.exit.empty);
      return;
    }
    const normal=R.found(save,job.key,false),shiny=R.found(save,job.key,true);
    const gotNormal=normal>job.normal,gotShiny=shiny>job.shiny;
    if(job.variant==='shiny'?gotShiny:job.variant==='normal'?gotNormal:gotNormal||gotShiny){
      const obtained='已取得'+variantName(job.variant||(gotShiny?'shiny':'normal'))+' '+names.get(job.key);
      gained={key:job.key,name:names.get(job.key),mon:megaMon(save,job.key),shiny:job.variant?job.variant==='shiny':gotShiny,at:now};
      const zone=save.adv.zone;
      if(zone&&((job.mode==='raid'&&raidKeyOf(zone)===job.key)||(job.mode==='weekly'&&Number(zone.id)===job.weeklyId))){
        job.exit=completedExit(zone,obtained);
        exitCompletedZone(save,now,job.exit);
        return;
      }
      return completeJob(save,obtained);
    }
    if(gotNormal||gotShiny){
      if(job.mode==='fixed')return stop('已取得其他版本，所选版本仍保留在目标中',true);
      job.normal=normal;
      job.shiny=shiny;
    }
    // 刷到一半玩家自己去打联盟、神兽：让开，打完再接着。一开始人就在里面的，是要插件替他出来
    const special=specialName(save.adv);
    if(!special)job.special='';
    else if((job.special!==special||otherFight(save.adv))&&!ownSpecial(save.adv)){message=yieldNote(save.adv);return;}
    try{
      const priority=effectivePriority(job.priority);
      const pickingUpSpot=job.mode==='spot'&&M.predict(save,job.key)?.left===0;
      if(job.queued&&!job.cycle&&!pickingUpSpot&&now>=nextReview&&priority>0&&!save.adv.zone&&askPredict(save,'route')?.leave!==false){
        nextReview=now+jitter(3500,0.8,1.45);
        const inFiller=visible('.dexcard-modal,dialog[open]')||isInterleaveGuest(job)||(giantEnabled&&(giantCooldown||giantSingle))||(cycleInterleaveEnabled&&interleaveCycle);
        const higher=chooseTarget(save,now,inFiller?{limit:1,skipSpots:true}:{limit:priority,current:job,skipCoolingSpots:true});
        if(higher){
          clearJob();
          startJob(save,higher.target.key,higher.target.variant,higher.decision,true,group);
          return;
        }
      }
      if(group&&job.groupReleased!==group){
        message='群战进行中 · 整场结算后继续';
        return;
      }
      if(now<cooldown)return;
      const cycleLive=job.cycle&&job.mode==='wild'?liveWildRoute(save):null;
      if(cycleLive&&!blockingBattle(cycleLive)&&!cycleLive.pending&&!save.adv.zone){
        const spots=cycleSpots(save,now);
        if(spots.choice){
          finishCycleSegment('地点冷却已满 · 返回地点循环');
          return;
        }
        if(!Number.isFinite(spots.cool)){
          finishCycleSegment('当前没有可补冷却的地点 · 等待条件');
          return;
        }
      }
      if(job.mode==='fixed'){
        if(job.fixedRestart){
          if(retryChapter(D.chapters[job.target.i],true))job.fixedRestart=false;
        }else fixedJob(save);
        return;
      }
      const decision=check(save,job.key,now,environment(),job.variant,{queued:job.queued,cycle:job.cycle});
      decision.prediction=M.predict(save,job.key);
      const spot=job.mode==='spot'?spotRoute(save):null,rolledHere=rolledNow(spot);
      job.spot=spot;
      if(job.queued&&job.mode==='raid'&&!decision.ready&&save.adv.zone?.mch===job.key&&!save.adv.battle&&!save.adv.pending){
        job.exit={...completedExit(save.adv.zone,'限时 Mega 已结束 · 退出团本'),empty:true};
        exitCompletedZone(save,now,job.exit);
        return;
      }
      if(job.queued&&!decision.ready&&!rolledHere&&['wild','spot','raid','nursery','geode','pusher','weekly','tower'].includes(job.mode)
        &&!blockingBattle(save.adv)&&!save.adv.pending&&!save.adv.zone&&!save.adv.tower){
        return stop('暂时跳过 '+names.get(job.key)+' · '+decision.reason);
      }
      if(job.mode==='spot'&&!rolledHere&&decision.teamPlan?.length&&decision.prediction?.left!==0){
        prepareSpotTeam(save,decision.teamPlan);
        return;
      }
      if(on('team')&&SpiderPage.away){restorePcSearch(job);SpiderPage.giveBack();}
      else restorePcSearch(job);
      if(job.mode==='wild'){
        wildJob(save,decision);
        return;
      }
      if(job.mode==='spot'){
        if(decision.ready&&(decision.target.i!==job.target.i||decision.target.n!==job.target.n)&&!save.adv.battle){
          job.target=decision.target;
          job.priority=M.queuePriority(job.key,decision);
        }
        if(decision.ready&&!rolledHere&&decision.prediction?.left!==0){
          if(job.refreshSpotAfterHeal&&!job.freshRoute){
            if(decision.roadNeedsHeal)return stop('游戏未同步定点出战队伍，稍后重试');
            job.refreshSpotAfterHeal=false;
            if(!(decision.prediction?.cool>0))job.freshRoute=true;
          }else if(decision.roadNeedsHeal&&!job.refreshSpotAfterHeal){
            job.refreshSpotAfterHeal=true;
            job.freshRoute=true;
          }
        }
        if(job.freshRoute&&decision.ready){
          if(retryChapter(D.chapters[job.target.i],save.adv.chapter===job.target.i))job.freshRoute=false;
          return;
        }
      }
      if(['spot','raid'].includes(job.mode))battleJob(save,decision,spot);
      else stockJob(save,decision);
    }catch(error){
      stop('任务停止：'+String(error.message||error).slice(0,90));
    }
  }
  function startJob(save,key,variant,result,queued=false,releasedGroup=null,freshRoute=false,cycle=false,resuming=false){
    if((result.mode==='fixed'||result.mode==='raid'||result.mode==='wild'||result.mode==='spot'||result.mode==='weekly')&&save.adv.zone&&!resuming){
      message='请先结算当前特殊战斗';
      return;
    }
    job={key,variant,queued,special:resuming?'':specialName(save.adv),groupReleased:releasedGroup,freshRoute,cycle,spotStart:cycle?spotAttempts(save,key):0,mode:result.mode,priority:M.queuePriority(key,result),target:result.target,normal:R.found(save,key,false),
      shiny:R.found(save,key,true),weeklyId:environment().weekly,startAttempts:Number(save.mega?.r?.[key]||0)};
    if(!queued)saveResume(MEGA_RESUME_KEY,{account:accountOf(save),normal:job.normal,shiny:job.shiny,request:{type:'mega-start',key,variant}});
    if(!queued)enteredBattle();
    lastStage='';
    cooldown=turns=consecutive=0;
    berryAt=0;
    berryState=null;
    message='开始刷取 '+(variant?variantName(variant)+' ':'')+names.get(key);
    tick();
    if(job)scheduleTick();
  }
  function parseTargets(targets){
    const unique=new Map();
    for(const target of Array.isArray(targets)?targets:[]){
      if(!target||!names.has(target.key)||!R.canQueue(target.key)||!['normal','shiny'].includes(target.variant))continue;
      const entry={key:target.key,variant:target.variant};
      unique.set(targetId(entry),entry);
    }
    return [...unique.values()];
  }
  function chooseTarget(save,now,{limit=3,current=null,after=null,only=null,wildOnly=false,skipSpots=false,skipCoolingSpots=false,targets=queueTargets}={}){
    const env=environment();
    const compatible=gameLoaded();
    const ordered=R.orderQueue(targets,queueSort,({key,variant})=>{
      if(R.found(save,key,variant==='shiny'))return 0;
      if(variant==='normal'&&M.fixedSource(save,key))return 1;
      const next=M.predict(save,key);
      return R.matchesPrediction(next,key,variant)?next.left:null;
    });
    const beforeIndex=current?Math.max(0,ordered.findIndex(target=>targetId(target)===targetId(current))):0;
    const afterIndex=after?ordered.findIndex(target=>targetId(target)===targetId(after)):-1;
    if(after&&afterIndex<0)return null;
    const afterPriority=after?effectivePriority(after.priority):null;
    let best=null;
    for(const [index,target] of ordered.entries()){
      if(only&&targetId(target)!==targetId(only))continue;
      if(!missing(save,target)||(queueRetry.get(targetId(target))||0)>now)continue;
      const decision=check(save,target.key,now,env,target.variant,{compatible,queued:true});
      if(!decision.ready)continue;
      if(wildOnly&&decision.mode!=='wild')continue;
      if(skipSpots&&decision.mode==='spot')continue;
      const priority=effectivePriority(M.queuePriority(target.key,decision));
      if(after&&(decision.mode!=='wild'||priority<afterPriority||priority===afterPriority&&index<=afterIndex))continue;
      if(priority>limit||priority===limit&&index>=beforeIndex)continue;
      if(best&&(priority>best.priority||priority===best.priority&&priority!==0))continue;
      const prediction=decision.mode==='fixed'?null:M.predict(save,target.key);
      if(skipCoolingSpots&&decision.mode==='spot'&&prediction?.cool>0&&prediction?.left!==0)continue;
      if(queueNextVariant(save,target.key,now,decision,prediction)!==target.variant)continue;
      const wins=prediction?.pick===target.key&&Number.isFinite(prediction.left)?prediction.left:Infinity;
      // 几场限时战同时开着，先打快关的那场
      const ends=decision.closes||Infinity,bestEnds=best?.decision.closes||Infinity;
      if(best&&priority===best.priority&&ends!==bestEnds){
        if(ends>bestEnds)continue;
      }else if(best&&priority===best.priority){
        const sameVariant=target.variant===best.target.variant;
        if(sameVariant?wins>=best.wins:target.variant!=='shiny')continue;
      }
      best={target,decision,priority,wins};
    }
    return best;
  }
  function setQueueOptions(request){
    weatherFirst=request.weatherFirst===true;
    const sort=request.queueSort;
    queueSort={shiny:sort?.shiny===true,direction:['asc','desc'].includes(sort?.direction)?sort.direction:''};
    giantEnabled=sort?.giant===true;
    cycleInterleaveEnabled=sort?.cycleInterleave===true;
    interleaveEnabled=!cycleInterleaveEnabled&&sort?.interleave===true;
    if(!interleaveEnabled||giantEnabled||interleave&&!queueTargets.some(target=>targetId(target)===targetId(interleave.home)))interleave=null;
    if(!cycleInterleaveEnabled||giantEnabled)interleaveCycle=null;
    if(!giantEnabled||!interleaveEnabled||giantSingle&&!queueTargets.some(target=>targetId(target)===targetId(giantSingle)))giantSingle=null;
    if(!giantEnabled||interleaveEnabled)giantCooldown=null;
    if(!giantEnabled)giantNode=null;
  }
  function queuedSpotChoices(save,now){
    const env=environment();
    const readyToRoll=[], coolingSpots=[];
    for(const target of queueTargets){
      if(!missing(save,target)||(queueRetry.get(targetId(target))||0)>now)continue;
      const decision=check(save,target.key,now,env,target.variant,{compatible:true,queued:true});
      if(!decision.ready||decision.mode!=='spot')continue;
      const prediction=M.predict(save,target.key);
      if(!R.matchesPrediction(prediction,target.key,target.variant))continue;
      if(prediction?.left===0||!prediction?.cool)readyToRoll.push({target,decision,prediction});
      else coolingSpots.push({target,decision,prediction});
    }
    return {readyToRoll,coolingSpots};
  }
  function giantFillStep(save,now,cool,label){
    // 存档隔几秒才写一次，连续战斗时存档里几乎总有战斗，所以能否切图要看游戏的实时进度。
    const adv=liveWildRoute(save);
    const name=label||'巨人洞窟补冷却';
    nextScan=Math.max(now+jitter(750),cooldown);
    if(now<cooldown)return;
    wakeGame();
    const index=Number(adv.node||0);
    const hasRoad=adv.chapter===giantChapter.i&&Array.isArray(adv.nodes)&&index<adv.nodes.length;
    const stage=name+' · 还差 '+cool+' 场';
    if(hasRoad&&adv.battle||adv.pending){
      message=stage;
      if(!followBattle(save))clickAdvance(name+' · 推进战斗');
      nextScan=Math.max(nextScan,cooldown);
      return;
    }
    if(hasRoad){
      message=stage;
      if(giantNode!==index){giantNode=index;lastStage='';}
      if(!followBattle(save))clickAdvance(stage);
    }else{
      giantNode=null;
      // 等当前野外战斗打完再换图，免得丢下正在遇到的宝可梦
      if(blockingBattle(adv)){
        message=name+' · 本场野外战斗结束后切图';
        nextScan=now+jitter(250);
        return;
      }
      retryChapter(giantChapter,adv.chapter===giantChapter.i&&!hasRoad);
    }
    nextScan=Math.max(nextScan,cooldown);
  }
  function nextInterleaveTarget(save,now){
    const home=chooseTarget(save,now,{only:interleave.home});
    if(home){
      const prediction=M.predict(save,home.target.key);
      if(home.decision.mode==='spot'&&prediction?.cool>0&&prediction.left!==0){
        const guest=interleave.guest&&chooseTarget(save,now,{only:interleave.guest});
        const next=guest||chooseTarget(save,now,{after:{...home.target,priority:M.queuePriority(home.target.key,home.decision)}})||chooseTarget(save,now,{wildOnly:true});
        if(next?.decision.mode==='wild'){
          interleave.guest=next.target;
          return next;
        }
      }
    }
    interleave=null;
    giantCooldown=null;
    giantNode=null;
    return home;
  }
  function cycleChoice(save,key,now,env){
    const prediction=M.predict(save,key);
    const variant=prediction?.shiny?'shiny':'normal';
    const target={key,variant};
    if(!R.matchesPrediction(prediction,key,variant)||!missing(save,target)||(queueRetry.get(targetId(target))||0)>now)return null;
    const decision=check(save,key,now,env,variant,{compatible:true,queued:true,cycle:true});
    return decision.ready?{target,decision,prediction}:null;
  }
  function cycleSpots(save,now){
    const env=environment();
    let cool=Infinity;
    const cooling=[];
    for(let offset=1;offset<=spotKeys.length;offset++){
      const index=(spotCycle.after+offset)%spotKeys.length;
      const result=cycleChoice(save,spotKeys[index],now,env);
      if(result?.decision.mode!=='spot')continue;
      const prediction=result.prediction;
      if(prediction.left===0||!prediction.cool)return {choice:{...result,index},cool:0};
      cool=Math.min(cool,prediction.cool);
      cooling.push(result);
    }
    return {choice:null,cool,cooling};
  }
  function cycleFiller(save,now){
    const env=environment();
    let best=null;
    for(const key of wildKeys){
      const result=cycleChoice(save,key,now,env);
      if(result?.decision.mode==='wild'&&(!best||result.prediction.left<best.prediction.left))best=result;
    }
    return best;
  }
  function fillOnSpotMap(save,now,spots,cool){
    const adv=save.adv;
    const current=spots.find(spot=>spot.decision.target.i===adv.chapter);
    const chapter=D.chapters[(current||spots[0]).decision.target.i];
    nextScan=Math.max(now+jitter(750),cooldown);
    if(now<cooldown)return;
    wakeGame();
    const index=Number(adv.node||0);
    const hasRoad=current&&index<(adv.nodes?.length||0);
    if(hasRoad){
      const stage='判定路线补战 · 还差 '+cool+' 场';
      message=stage;
      if(spotCycle.fillerNode!==index){
        spotCycle.fillerNode=index;
        lastStage='';
      }
      if(!followBattle(save))clickAdvance(stage);
    }else{
      spotCycle.fillerNode=null;
      retryChapter(chapter,adv.chapter===chapter.i&&!hasRoad);
    }
    nextScan=Math.max(nextScan,cooldown);
  }
  function scanSpotCycle(save,now,group){
    const live=liveWildRoute(save);
    const busy=blockingBattle(live)||live.pending;
    const holdForBattle=()=>{
      message='当前战斗结算后继续地点循环';
      nextScan=now+jitter(750);
    };
    const filling=spotCycle.giant&&spotCycle.phase==='fill'&&giantUnlocked(save);
    if(group&&group!==groupReleased||busy&&!filling)return holdForBattle();
    if(spotCycle.giant&&giantUnlocked(save)){
      const env=environment();
      const readyToRoll=[], coolingSpots=[];
      for(let i=0;i<spotKeys.length;i++){
        const result=cycleChoice(save,spotKeys[i],now,env);
        if(result?.decision.mode!=='spot')continue;
        if(result.prediction.left===0||!result.prediction.cool)readyToRoll.push({...result,index:i});
        else coolingSpots.push({...result,index:i});
      }
      spotCycle.rolled||=new Set();
      spotCycle.phase||='roll';
      const pickup=readyToRoll.find(x=>x.prediction.left===0);
      if(busy&&filling&&(pickup||!coolingSpots.length))return holdForBattle();
      if(pickup){
        const {target,decision,prediction,index}=pickup;
        spotCycle.after=index;
        const adv=save.adv;
        const savedItem=prediction.left===0&&adv.chapter===decision.target.i&&
          (adv.nodes||[]).some((node,idx)=>idx>=Number(adv.node||0)&&node.find?.gem===target.key);
        startJob(save,target.key,target.variant,decision,true,group,!savedItem,true);
        return;
      }
      if(spotCycle.phase==='fill'){
        if(coolingSpots.length){
          const maxCool=Math.max(...coolingSpots.map(x=>x.prediction.cool));
          giantFillStep(save,now,maxCool,'巨人洞窟补全员冷却');
          return;
        }
        spotCycle.phase='roll';
        spotCycle.rolled.clear();
      }
      const unrolled=readyToRoll.filter(x=>!spotCycle.rolled.has(x.target.key));
      if(unrolled.length){
        const {target,decision,index}=unrolled[0];
        spotCycle.after=index;
        giantNode=null;
        startJob(save,target.key,target.variant,decision,true,group,true,true);
        return;
      }
      if(coolingSpots.length){
        spotCycle.phase='fill';
        const maxCool=Math.max(...coolingSpots.map(x=>x.prediction.cool));
        giantFillStep(save,now,maxCool,'巨人洞窟补全员冷却');
        return;
      }
      if(readyToRoll.length){
        spotCycle.rolled.clear();
        const {target,decision,index}=readyToRoll[0];
        spotCycle.after=index;
        giantNode=null;
        startJob(save,target.key,target.variant,decision,true,group,true,true);
        return;
      }
      waitOffBattle(save,'等待地点条件满足（队伍、时段或天气）');
      return;
    }
    const {choice,cool,cooling}=cycleSpots(save,now);
    if(choice){
      const {target,decision,prediction,index}=choice;
      spotCycle.after=index;
      const adv=save.adv;
      const savedItem=prediction.left===0&&adv.chapter===decision.target.i&&
        (adv.nodes||[]).some((node,index)=>index>=Number(adv.node||0)&&node.find?.gem===target.key);
      startJob(save,target.key,target.variant,decision,true,group,!savedItem,true);
      return;
    }
    const remaining=new Set(queueTargets.filter(target=>missing(save,target)).map(target=>target.key)).size;
    const filler=remaining<=2&&cooling.length?cycleFiller(save,now):null;
    if(filler){
      const {target,decision}=filler;
      startJob(save,target.key,target.variant,decision,true,group,true,true);
      return;
    }
    if(cooling.length)fillOnSpotMap(save,now,cooling,cool);
    else waitOffBattle(save,'等待地点条件满足（队伍、时段或天气）');
  }
  function scanQueue(){
    if(queueTimer===null||job||pausing||Date.now()<nextScan)return;
    if(document.hidden){message='队列等待游戏标签页可见';return;}
    const now=Date.now(),save=readNow();
    nextScan=now+jitter(12000,0.8,1.4);
    if(!save?.adv||accountOf(save)!==queueAccount)return stopQueue('存档已切换，队列停止');
    if(!gameLoaded()){message='等待游戏载入';return;}
    if(rewardPending()){message='等待获得确认';nextScan=now+jitter(1500);return;}
    const group=activeGroupBattle(save.adv);
    if(groupReleased!==group)groupReleased=null;
    const zone=save.adv.zone;
    const zoneKey=raidKeyOf(zone);
    if(!queueExit&&zoneKey){
      const goals=queueTargets.filter(target=>target.key===zoneKey);
      const both=R.found(save,zoneKey,false)>0&&R.found(save,zoneKey,true)>0;
      if(both||goals.length&&goals.every(target=>!missing(save,target))){
        const summary=names.get(zoneKey)+(both?'普通和异色均已取得':'的所选版本已取得');
        queueExit=completedExit(zone,summary);
      }
    }
    if(queueExit){
      if(!exitCompletedZone(save,now,queueExit)){nextScan=now+jitter(750);return;}
      queueExit=null;
    }
    const remaining=queueTargets.filter(target=>missing(save,target));
    if(save.adv.zone||save.adv.event||save.adv.league||save.adv.tower){
      if(remaining.length&&save.adv.zone&&!raidKeyOf(save.adv.zone)&&!save.adv.event&&!save.adv.league&&!save.adv.tower){
        const urgent=chooseTarget(save,now,{limit:1,skipSpots:true});
        if(urgent?.decision?.mode==='raid'&&save.adv.battle?.enemies?.some(mon=>mon.shiny)){
          message='正在打异色，打完再去限时 Mega 战';
          nextScan=now+jitter(750);
          return;
        }
        if(urgent?.decision?.mode==='raid'){
          if(!preemptReturn){
            preemptReturn={
              id:Number(save.adv.zone.id),
              tier:save.adv.zone.chroma?6:(Number(save.adv.zone.elite)||0),
              foe:Number(save.adv.zone.foe)||0
            };
          }
          queueExit=completedExit(save.adv.zone,'限时 Mega 开放 · 退出原区域');
          exitCompletedZone(save,now,queueExit);
          nextScan=now+jitter(750);
          return;
        }
      }
      const mine=!queueExit&&zoneKey&&zoneKey===ourRaid;
      const goal=!queueExit&&zoneKey&&remaining.find(target=>target.key===zoneKey&&check(save,zoneKey,now,environment(),target.variant,{queued:true}).ready);
      if(goal)startJob(save,zoneKey,goal.variant,check(save,zoneKey,now,environment(),goal.variant,{queued:true}),true,group,false,false,true);
      else if(mine){
        queueExit=completedExit(zone,'先退出限时 Mega 战');
        exitCompletedZone(save,now,queueExit);
      }else message=yieldNote(save.adv);
      nextScan=now+jitter(mine||goal?750:1500);
      return;
    }
    // 开着弹窗时点不了队伍页：要换队员的定点先放一放，野外的在弹窗后面照常刷
    if(visible('.dexcard-modal,dialog[open]')&&!spotCycle&&chooseTarget(save,now)?.decision.teamPlan?.length){
      const wild=chooseTarget(save,now,{wildOnly:true});
      nextScan=now+jitter(1500);
      if(wild)startJob(save,wild.target.key,wild.target.variant,wild.decision,true,group);
      else message=pausedNote(save,remaining)||'游戏里有弹窗，关掉后继续';
      return;
    }
    if(preemptReturn){
      const nextRaid=remaining.length?chooseTarget(save,now,{limit:1,skipSpots:true}):null;
      if(nextRaid?.decision?.mode==='raid'){
        nextReview=now+jitter(3500,0.8,1.45);
        groupReleased=null;
        startJob(save,nextRaid.target.key,nextRaid.target.variant,nextRaid.decision,true,group,false);
        return;
      }
      if(!preemptReturning&&typeof window.MegaMineRequest==='function'){
        const back=preemptReturn;
        const doneAll=!remaining.length;
        preemptReturning=true;
        message='限时 Mega 已完成 · 正在返回原神兽战';
        void window.MegaMineRequest({type:'mega-zone-enter',options:{id:back.id,tier:back.tier}},true).then(res=>{
          preemptReturning=false;
          preemptReturn=null;
          if(doneAll)stopQueue(res?.entered?'队列已完成 · 已返回原神兽战':'队列已完成 · 返回原区域失败');
          else message=res?.entered?'已返回原神兽战 · 队列继续待命':('返回原区域失败：'+(res?.error||'请手动进入'));
        }).catch(()=>{
          preemptReturning=false;
          preemptReturn=null;
          if(doneAll)stopQueue('队列已完成');
        });
        nextScan=now+jitter(1500);
        return;
      }
      nextScan=now+jitter(750);
      return;
    }
    if(!remaining.length)return stopQueue('队列已完成');
    if(spotCycle)return scanSpotCycle(save,now,group);
    const waitForGroup=group&&group!==groupReleased;
    let freshRoute=false;
    if(giantEnabled&&interleaveEnabled&&!waitForGroup&&giantUnlocked(save)){
      if(!giantSingle){
        const {readyToRoll,coolingSpots}=queuedSpotChoices(save,now);
        if(!readyToRoll.length&&coolingSpots.length){
          giantSingle={key:coolingSpots[0].target.key,variant:coolingSpots[0].target.variant};
        }
      }
    }
    if(giantEnabled&&interleaveEnabled&&giantSingle&&!waitForGroup&&giantUnlocked(save)){
      const fixedChoice=chooseTarget(save,now,{limit:1,skipSpots:true});
      if(fixedChoice){
        nextReview=now+jitter(3500,0.8,1.45);
        groupReleased=null;
        startJob(save,fixedChoice.target.key,fixedChoice.target.variant,fixedChoice.decision,true,group,false);
        return;
      }
      const home=chooseTarget(save,now,{only:giantSingle});
      if(home&&home.decision.mode==='spot'){
        const prediction=M.predict(save,home.target.key);
        if(prediction?.left!==0&&prediction?.cool>0){
          giantFillStep(save,now,prediction.cool,'巨人洞窟补单点冷却');
          return;
        }
        giantSingle=null;
        giantNode=null;
        nextReview=now+jitter(3500,0.8,1.45);
        groupReleased=null;
        const savedItem=prediction?.left===0&&save.adv.chapter===home.decision.target.i&&
          (save.adv.nodes||[]).some((node,idx)=>idx>=Number(save.adv.node||0)&&node.find?.gem===home.target.key);
        startJob(save,home.target.key,home.target.variant,home.decision,true,group,!savedItem);
        return;
      }
      giantSingle=null;
      giantNode=null;
    }
    if((giantCooldown||(giantEnabled&&!interleaveEnabled))&&!waitForGroup&&giantUnlocked(save)){
      const {readyToRoll,coolingSpots}=queuedSpotChoices(save,now);
      if(readyToRoll.length||coolingSpots.length){
        const fixedChoice=chooseTarget(save,now,{limit:1,skipSpots:true});
        if(fixedChoice){
          nextReview=now+jitter(3500,0.8,1.45);
          groupReleased=null;
          startJob(save,fixedChoice.target.key,fixedChoice.target.variant,fixedChoice.decision,true,group,false);
          return;
        }
        giantCooldown=giantCooldown||{phase:'roll',rolled:new Set()};
        const pickup=readyToRoll.find(x=>x.prediction?.left===0);
        if(pickup){
          giantNode=null;
          nextReview=now+jitter(3500,0.8,1.45);
          groupReleased=null;
          const savedItem=save.adv.chapter===pickup.decision.target.i&&
            (save.adv.nodes||[]).some((node,idx)=>idx>=Number(save.adv.node||0)&&node.find?.gem===pickup.target.key);
          startJob(save,pickup.target.key,pickup.target.variant,pickup.decision,true,group,!savedItem);
          return;
        }
        if(giantCooldown.phase==='fill'){
          if(coolingSpots.length){
            const maxCool=Math.max(...coolingSpots.map(x=>x.prediction.cool));
            giantFillStep(save,now,maxCool,'巨人洞窟补全员冷却');
            return;
          }
          giantCooldown.phase='roll';
          giantCooldown.rolled.clear();
        }
        const unrolled=readyToRoll.filter(x=>!giantCooldown.rolled.has(x.target.key));
        if(unrolled.length){
          const nextSpot=unrolled[0];
          giantNode=null;
          nextReview=now+jitter(3500,0.8,1.45);
          groupReleased=null;
          startJob(save,nextSpot.target.key,nextSpot.target.variant,nextSpot.decision,true,group,true);
          return;
        }
        if(coolingSpots.length){
          giantCooldown.phase='fill';
          const maxCool=Math.max(...coolingSpots.map(x=>x.prediction.cool));
          giantFillStep(save,now,maxCool,'巨人洞窟补全员冷却');
          return;
        }
        if(readyToRoll.length){
          giantCooldown.rolled.clear();
          const nextSpot=readyToRoll[0];
          giantNode=null;
          nextReview=now+jitter(3500,0.8,1.45);
          groupReleased=null;
          startJob(save,nextSpot.target.key,nextSpot.target.variant,nextSpot.decision,true,group,true);
          return;
        }
      }
      giantCooldown=null;
      giantNode=null;
    }
    if((!giantEnabled||!giantUnlocked(save))&&cycleInterleaveEnabled&&!waitForGroup){
      const {readyToRoll,coolingSpots}=queuedSpotChoices(save,now);
      if(readyToRoll.length||coolingSpots.length){
        const fixedChoice=chooseTarget(save,now,{limit:1,skipSpots:true});
        if(fixedChoice){
          nextReview=now+jitter(3500,0.8,1.45);
          groupReleased=null;
          startJob(save,fixedChoice.target.key,fixedChoice.target.variant,fixedChoice.decision,true,group,false);
          return;
        }
        interleaveCycle=interleaveCycle||{phase:'roll',rolled:new Set(),guest:null};
        const pickup=readyToRoll.find(x=>x.prediction?.left===0);
        if(pickup){
          interleaveCycle.guest=null;
          nextReview=now+jitter(3500,0.8,1.45);
          groupReleased=null;
          const savedItem=save.adv.chapter===pickup.decision.target.i&&
            (save.adv.nodes||[]).some((node,idx)=>idx>=Number(save.adv.node||0)&&node.find?.gem===pickup.target.key);
          startJob(save,pickup.target.key,pickup.target.variant,pickup.decision,true,group,!savedItem);
          return;
        }
        if(interleaveCycle.phase==='fill'){
          if(coolingSpots.length){
            const guestChoice=(interleaveCycle.guest&&chooseTarget(save,now,{only:interleaveCycle.guest}))||chooseTarget(save,now,{wildOnly:true});
            if(guestChoice?.decision.mode==='wild'){
              interleaveCycle.guest=guestChoice.target;
              nextReview=now+jitter(3500,0.8,1.45);
              groupReleased=null;
              startJob(save,guestChoice.target.key,guestChoice.target.variant,guestChoice.decision,true,group,true);
              return;
            }
          }else{
            interleaveCycle.phase='roll';
            interleaveCycle.rolled.clear();
            interleaveCycle.guest=null;
          }
        }
        if(interleaveCycle.phase==='roll'){
          const unrolled=readyToRoll.filter(x=>!interleaveCycle.rolled.has(x.target.key));
          if(unrolled.length){
            const nextSpot=unrolled[0];
            nextReview=now+jitter(3500,0.8,1.45);
            groupReleased=null;
            startJob(save,nextSpot.target.key,nextSpot.target.variant,nextSpot.decision,true,group,true);
            return;
          }
          if(coolingSpots.length){
            interleaveCycle.phase='fill';
            const guestChoice=chooseTarget(save,now,{wildOnly:true});
            if(guestChoice?.decision.mode==='wild'){
              interleaveCycle.guest=guestChoice.target;
              nextReview=now+jitter(3500,0.8,1.45);
              groupReleased=null;
              startJob(save,guestChoice.target.key,guestChoice.target.variant,guestChoice.decision,true,group,true);
              return;
            }
          }else if(readyToRoll.length){
            interleaveCycle.rolled.clear();
            const nextSpot=readyToRoll[0];
            nextReview=now+jitter(3500,0.8,1.45);
            groupReleased=null;
            startJob(save,nextSpot.target.key,nextSpot.target.variant,nextSpot.decision,true,group,true);
            return;
          }
        }
      }else{
        interleaveCycle=null;
      }
    }
    const skipCooling=(giantEnabled&&giantUnlocked(save))||cycleInterleaveEnabled||waitForGroup;
    let choice=chooseTarget(save,now,{limit:waitForGroup?2:interleave?1:3,skipCoolingSpots:skipCooling});
    if(!choice&&!waitForGroup&&interleave){
      choice=nextInterleaveTarget(save,now);
      freshRoute=!!choice;
      if(!choice)choice=chooseTarget(save,now);
    }
    if(!choice&&!waitForGroup&&skipCooling){
      choice=chooseTarget(save,now);
    }
    if(choice){
      nextReview=now+jitter(3500,0.8,1.45);
      groupReleased=null;
      if(choice.decision.mode==='spot'&&M.predict(save,choice.target.key)?.left===0){
        const savedItem=save.adv.chapter===choice.decision.target.i&&
          (save.adv.nodes||[]).some((node,idx)=>idx>=Number(save.adv.node||0)&&node.find?.gem===choice.target.key);
        freshRoute=!savedItem;
      }
      startJob(save,choice.target.key,choice.target.variant,choice.decision,true,group,freshRoute);
      return;
    }
    if(waitForGroup){
      message='群战进行中 · 整场结算后继续';
      nextScan=now+jitter(1500);
      return;
    }
    // 剩下的只有野外的石头、预测又停用时，队列留着，重新启用后接着刷
    waitOffBattle(save,pausedNote(save,remaining)||'等待可刷条件或下一颗版本匹配 · 随机间隔复查');
  }
  // 每一步怎么走在 casino-run.js，这里管计时、续接和状态
  function stopSlotRun(msg){
    const run=slotRun;
    rememberFarm('slot',null);
    slotRun=null;
    clearTimeout(slotTimer);
    slotTimer=null;
    SpiderSlotRun.leave(run);
    slotExecution={...slotExecution,running:false,note:'',message:msg||''};
    return slotExecution;
  }
  function scheduleSlotStep(wait=340){
    clearTimeout(slotTimer);
    if(!slotRun){slotTimer=null;return;}
    rememberFarm('slot',slotRun,slotExecution);
    slotTimer=setTimeout(async()=>{
      const run=slotRun;
      if(!run)return;
      const rest=await runSlotStep(run);
      if(slotRun===run)scheduleSlotStep(rest);
    },jitter(wait,0.8,1.5));
  }
  async function runSlotStep(run){
    if(job||queueTimer!==null){stopSlotRun('开始刷 Mega 石了，老虎机全自动已停止。');return;}
    if(run.build!==bundleSeen()){stopSlotRun('游戏更新了，请重新看一下方案再开始。');return;}
    const next=await SpiderSlotRun.step(run);
    if(slotRun!==run)return;
    slotExecution={...slotExecution,...next.state,note:next.note??slotExecution.note};
    if(next.stop){stopSlotRun(next.stop);return;}
    if(next.fire){
      if(rememberFarm('slot',run,slotExecution))next.fire.click();
      else stopSlotRun('无法保存进度，已停止。');
    }
    return next.rest;
  }
  function startSlotRun(request){
    if(slotRun)return slotExecution;
    const save=read(), bundle=bundleSeen();
    if(!save?.adv||!bundle||job||queueTimer!==null||craftRun||loopRun)return stopSlotRun('请先打开游戏并暂停其他自动任务。');
    if(visible('#screen-casino.active .cs-uauto[aria-pressed="true"], #screen-casino.active .cs-pauto[aria-pressed="true"]'))return stopSlotRun('推币机或弹珠机正在自动玩，请先停下它。');
    const run=SpiderSlotRun.create(request.plan,save,accountOf(save),bundle);
    if(typeof run==='string')return stopSlotRun(run);
    slotRun=run;
    slotExecution={running:true,note:'',message:'全自动开始：'+run.name+'，共 '+run.total+' 转',...SpiderSlotRun.state(run)};
    scheduleSlotStep();
    return slotExecution;
  }
  const TYPE_ZH={normal:'一般',fire:'火',water:'水',electric:'电',grass:'草',ice:'冰',fighting:'格斗',poison:'毒',ground:'地面',flying:'飞行',psychic:'超能力',bug:'虫',rock:'岩石',ghost:'幽灵',dragon:'龙',dark:'恶',steel:'钢',fairy:'妖精'};
  const GEM_TIER_ZH=['常见','少见','稀有','传说','至尊'];
  const GEM_FUSE_COST=3;
  const SELL_CATALOG={
    'exp-candy-s':{name:'经验糖果 S',price:300,category:'经验糖果'},
    'exp-candy-m':{name:'经验糖果 M',price:1800,category:'经验糖果'},
    'exp-candy-xl':{name:'经验糖果 XL',price:12000,category:'经验糖果'},
    'exp-candy-big':{name:'特大经验糖果',price:24000,category:'经验糖果'},
    'rare-candy':{name:'神奇糖果',price:5000,category:'经验糖果'},
    'fire-stone':{name:'火之石',price:25000,category:'进化道具'},
    'water-stone':{name:'水之石',price:25000,category:'进化道具'},
    'thunder-stone':{name:'雷之石',price:25000,category:'进化道具'},
    'leaf-stone':{name:'叶之石',price:25000,category:'进化道具'},
    'moon-stone':{name:'月之石',price:25000,category:'进化道具'},
    'sun-stone':{name:'日之石',price:25000,category:'进化道具'},
    'shiny-stone':{name:'光之石',price:25000,category:'进化道具'},
    'dusk-stone':{name:'暗之石',price:25000,category:'进化道具'},
    'dawn-stone':{name:'觉醒之石',price:25000,category:'进化道具'},
    'ice-stone':{name:'冰之石',price:25000,category:'进化道具'},
    'link-cable':{name:'联系绳',price:125000,category:'进化道具'},
    'soothe-bell':{name:'安抚之铃',price:125000,category:'进化道具'},
    'kings-rock':{name:'王者之证',price:125000,category:'进化道具'},
    'metal-coat':{name:'金属膜',price:125000,category:'进化道具'},
    'dragon-scale':{name:'龙之鳞片',price:125000,category:'进化道具'},
    'prism-scale':{name:'美丽鳞片',price:125000,category:'进化道具'},
    'deep-sea-tooth':{name:'深海之牙',price:125000,category:'进化道具'},
    'deep-sea-scale':{name:'深海鳞片',price:125000,category:'进化道具'},
    'oval-stone':{name:'浑圆之石',price:125000,category:'进化道具'},
    'protector':{name:'护具',price:125000,category:'进化道具'},
    'electirizer':{name:'电力增幅器',price:125000,category:'进化道具'},
    'magmarizer':{name:'熔岩增幅器',price:125000,category:'进化道具'},
    'reaper-cloth':{name:'灵界之布',price:125000,category:'进化道具'},
    'razor-claw':{name:'锐利之爪',price:125000,category:'进化道具'},
    'razor-fang':{name:'锐利之牙',price:125000,category:'进化道具'},
    'sachet':{name:'香袋',price:125000,category:'进化道具'},
    'whipped-dream':{name:'泡沫奶油',price:125000,category:'进化道具'},
    'berry-oran':{name:'橙橙果',price:500,category:'树果'},
    'berry-pecha':{name:'桃桃果',price:500,category:'树果'},
    'berry-sitrus':{name:'文柚果',price:1000,category:'树果'},
    'razz-berry':{name:'蔓莓果',price:1000,category:'树果'},
    'pinap-berry':{name:'凰梨果',price:1000,category:'树果'},
    'cheri-berry':{name:'樱子果',price:1000,category:'树果'},
    'bluk-berry':{name:'墨莓果',price:3000,category:'树果'},
    'nanab-berry':{name:'蕉香果',price:3000,category:'树果'},
    'golden-razz-berry':{name:'金色蔓莓果',price:3000,category:'树果'},
    'lansat-berry':{name:'兰萨果',price:3000,category:'树果'},
    'enigma-berry':{name:'谜芝果',price:3000,category:'树果'},
    'rowap-berry':{name:'雾莲果',price:3000,category:'树果'},
    'pomeg-berry':{name:'榴石果',price:3000,category:'树果'},
    'belue-berry':{name:'靛莓果',price:10000,category:'树果'},
    'starf-berry':{name:'星桃果',price:10000,category:'树果'},
    'helix-fossil':{name:'贝壳化石',price:10000,category:'化石'},
    'dome-fossil':{name:'甲壳化石',price:10000,category:'化石'},
    'old-amber':{name:'秘密琥珀',price:10000,category:'化石'},
    'root-fossil':{name:'根状化石',price:10000,category:'化石'},
    'claw-fossil':{name:'爪子化石',price:10000,category:'化石'},
    'skull-fossil':{name:'头盖化石',price:10000,category:'化石'},
    'armor-fossil':{name:'盾甲化石',price:10000,category:'化石'},
    'cover-fossil':{name:'背盖化石',price:10000,category:'化石'},
    'plume-fossil':{name:'羽毛化石',price:10000,category:'化石'},
    'jaw-fossil':{name:'颚之化石',price:10000,category:'化石'},
    'sail-fossil':{name:'鳍之化石',price:10000,category:'化石'}
  };
  let craftRun = null, craftTimer = null;
  let craftExecution = { running: false, done: 0, total: 0, message: '' };
  let sellRun = null, sellTimer = null;
  let sellExecution = { running: false, done: 0, total: 0, earned: 0, message: '' };
  function gemMeta(key){
    const [type,tierStr]=String(key||'').split(':');
    const tier=Number(tierStr);
    const typeName=TYPE_ZH[type]||type;
    const tierName=GEM_TIER_ZH[tier]||String(tier);
    const toTierName=GEM_TIER_ZH[tier+1]||'';
    return {key,type,tier,typeName,name:`${tierName}${typeName}宝石`,toName:`${toTierName}${typeName}宝石`,cost:GEM_FUSE_COST};
  }
  function listCraftGems(save){
    const bag=save?.under?.gems||{};
    const Plan=globalThis.SpiderGemPlan, owned=[...save?.mons||[],...(save?.pension?.mons||[]).map(slot=>slot?.mon),...(save?.under?.slots||[]).flatMap(slot=>slot?.mons||[])];
    // 已经替某只精灵留好的宝石不算在内
    const held=Plan.reserved(Plan.readHolds(save?.trainer?.id+':'+save?.trainer?.since),uid=>{const mon=owned.find(item=>item?.uid===uid);return mon?mon.rank||0:null;});
    const out=[];
    for(const [key,raw] of Object.entries(bag)){
      const have=Math.floor(Number(raw)||0);
      if(have<=0)continue;
      const meta=gemMeta(key);
      if(meta.tier!==0&&meta.tier!==1)continue;
      out.push({...meta,have,held:Math.min(have,held[key]||0),maxCraft:Math.floor(Math.max(0,have-(held[key]||0))/GEM_FUSE_COST)});
    }
    out.sort((a,b)=>a.tier-b.tier||b.have-a.have||a.type.localeCompare(b.type));
    return out;
  }
  function craftStatus(){
    if(!gameLoaded())return {error:'等待游戏载入后再使用宝石合成。',gems:[],execution:craftExecution};
    const save=read();
    if(!save?.adv)return {error:'还没有读到本地游戏存档。',gems:[],execution:craftExecution};
    return {gems:listCraftGems(save),execution:craftExecution};
  }
  function stopCraftRun(msg){
    rememberFarm('craft',null);
    craftRun=null;
    clearTimeout(craftTimer);
    craftTimer=null;
    craftExecution={...craftExecution,running:false,message:msg||''};
    return craftStatus();
  }
  function scheduleCraftStep(){
    clearTimeout(craftTimer);
    if(!craftRun){craftTimer=null;return;}
    rememberFarm('craft',craftRun,craftExecution);
    craftTimer=setTimeout(async()=>{
      if(!craftRun)return;
      await runCraftStep();
      if(craftRun)scheduleCraftStep();
    },jitter(620,0.8,1.45));
  }
  // 用游戏自己的合成函数一批一批合，不打开地下通道页，也不影响正在刷的任务
  async function runCraftStep(){
    const run=craftRun, save=read();
    if(!run)return;
    // 切到别的标签页时先等着，回来接着合
    if(document.hidden){craftExecution={...craftExecution,message:`回到游戏页就接着合成（${run.doneTotal}/${run.totalTimes} 次）`};return;}
    if(!save?.adv||accountOf(save)!==run.account||bundleSeen()!==run.bundle){
      stopCraftRun(save?.adv&&accountOf(save)!==run.account?'存档换了，自动合成已停止。':'游戏页面已改变，自动合成已停止。');
      return;
    }
    while(run.index<run.items.length&&run.items[run.index].done>=run.items[run.index].count)run.index++;
    if(run.index>=run.items.length){
      stopCraftRun(`合成完成：共合成 ${run.doneTotal} 颗高阶宝石。`);
      return;
    }
    const cur=run.items[run.index];
    const result=await globalThis.SpiderMain('gem-fuse',{key:cur.key,n:Math.min(cur.count-cur.done,10)});
    if(craftRun!==run)return;
    if(result.error){stopCraftRun(`${result.error}（已合成 ${run.doneTotal} 颗）`);return;}
    cur.done+=result.made;
    run.doneTotal+=result.made;
    craftExecution={running:true,done:run.doneTotal,total:run.totalTimes,message:`自动合成中（${run.doneTotal}/${run.totalTimes} 次）`};
  }
  function startCraftRun(request){
    if(craftRun)return craftStatus();
    const save=read(), bundle=bundleSeen();
    if(document.hidden||!save?.adv||!bundle){
      return stopCraftRun('请先打开游戏。');
    }
    const gems=listCraftGems(save);
    const items=[];
    for(const entry of (Array.isArray(request.items)?request.items:[])){
      const key=String(entry?.key||'');
      const max=gems.find(gem=>gem.key===key)?.maxCraft||0;
      const count=Math.min(max,Math.floor(Number(entry?.count)||0));
      if(count>0)items.push({key,count,done:0});
    }
    if(!items.length)return stopCraftRun('没有可合成的宝石（需至少 3 颗）。');
    const totalTimes=items.reduce((s,x)=>s+x.count,0);
    craftRun={items,index:0,doneTotal:0,totalTimes,account:accountOf(save),bundle};
    craftExecution={running:true,done:0,total:totalTimes,message:`自动合成中（0/${totalTimes} 次）`};
    scheduleCraftStep();
    return craftStatus();
  }
  function listSellItems(save){
    const bag=save?.items||{};
    const domMeta=new Map();
    if(on('shop')){
      for(const card of document.querySelectorAll('#screen-shop.active .sh-sell[data-id]')){
        const id=card.dataset.id;
        const name=card.querySelector('.sh-name h4')?.textContent?.trim()||'';
        const pText=card.querySelector('.sh-name small')?.textContent||'';
        const pm=pText.replace(/[\s,\u00a0]/g,'').match(/(\d+)/);
        if(id&&pm)domMeta.set(id,{name,price:Number(pm[1])});
      }
    }
    const out=[];
    for(const [id,raw] of Object.entries(bag)){
      const have=Math.floor(Number(raw)||0);
      if(have<=0)continue;
      const cat=SELL_CATALOG[id];
      const live=domMeta.get(id);
      const price=live?.price||cat?.price||0;
      if(price<=0)continue;
      out.push({id,name:cat?.name||live?.name||id,price,have,category:cat?.category||'其他'});
    }
    const order={'经验糖果':0,'进化道具':1,'树果':2,'化石':3,'其他':4};
    out.sort((a,b)=>(order[a.category]??9)-(order[b.category]??9)||b.have-a.have||a.id.localeCompare(b.id));
    return out;
  }
  // 留一成：按开始卖那一刻的数量算，算好就不再变；同一天再卖，之前留下的照样留着，不会越卖越少
  const SELL_KEPT_KEY='spiderSellKept';
  // 每个存档各记各的，隔天的不留
  let sellKept=null;
  chrome.storage.local.get(SELL_KEPT_KEY).then(saved=>{const old=saved[SELL_KEPT_KEY]||{};sellKept??=old.account?{[old.account]:{day:old.day,keep:old.keep}}:old;}).catch(()=>{});
  const sellDay=()=>new Date().toLocaleDateString('sv');
  const keptToday=save=>{const kept=sellKept?.[accountOf(save)];return kept?.day===sellDay()?kept.keep:{};};
  const sellKeep=(save,id,have)=>Math.min(have,Math.max(Math.ceil(have/10),keptToday(save)[id]||0));
  function sellStatus(){
    if(!gameLoaded())return {error:'等待游戏载入后再使用自动售卖。',items:[],execution:sellExecution};
    const save=read();
    if(!save?.adv)return {error:'还没有读到本地游戏存档。',items:[],execution:sellExecution};
    return {items:listSellItems(save).map(item=>({...item,keep:sellKeep(save,item.id,item.have)})),execution:sellExecution};
  }
  function stopSellRun(msg){
    rememberFarm('sell',null);
    sellRun=null;
    clearTimeout(sellTimer);
    sellTimer=null;
    sellExecution={...sellExecution,running:false,message:msg||''};
    return sellStatus();
  }
  function scheduleSellStep(){
    clearTimeout(sellTimer);
    if(!sellRun){sellTimer=null;return;}
    rememberFarm('sell',sellRun,sellExecution);
    sellTimer=setTimeout(async()=>{
      const run=sellRun;
      if(!run)return;
      await runSellStep(run);
      if(sellRun===run)scheduleSellStep();
    },jitter(700,0.8,1.45));
  }
  const sellGain=run=>'共 '+run.sold.toLocaleString('zh-CN')+' 个，+'+run.earned.toLocaleString('zh-CN')+' ₽';
  // 用游戏自己的出售函数，不用打开商店页
  async function runSellStep(run){
    const save=read();
    if(!save?.adv||accountOf(save)!==run.account){stopSellRun('存档换了，自动售卖已停止。');return;}
    const count=(sold,got,left)=>{
      run.index++;
      if(!sold)return;
      run.done++;run.sold+=sold;run.earned+=got;
      run.left+=left;
      sellExecution={running:true,done:run.done,total:run.items.length,earned:run.earned,message:`自动售卖中（${run.done}/${run.items.length} 项 · ${sellGain(run)}）`};
    };
    const cur=run.items[run.index];
    // 刷新前这一项已经卖掉了，只是还没来得及记
    if(run.pending){
      const {beforeHave,price}=run.pending,left=Math.floor(Number(save.items?.[cur.id])||0),sold=beforeHave-left;
      run.pending=null;
      count(sold,sold*price,left);
      return;
    }
    if(!cur){
      const refused=run.refused?.length?run.refused.join('、')+'还没复活过，游戏不收，跳过了。':'';
      stopSellRun(run.done?`售卖完成：卖了 ${run.done} 种，${sellGain(run)}${run.left?`，还留着 ${run.left.toLocaleString('zh-CN')} 个`:''}。${refused}`:refused||'没有可以卖的：剩下的都是要留的。');
      return;
    }
    const have=Math.floor(Number(save.items?.[cur.id])||0);
    run.pending={id:cur.id,beforeHave:have,price:cur.price};
    if(!rememberFarm('sell',run,sellExecution)){stopSellRun('无法保存售卖进度。');return;}
    const reply=await SpiderMain('sell-item',{id:cur.id,qty:cur.mode==='all'?null:cur.qty,keep:cur.keep,account:run.account},6000);
    if(sellRun!==run)return;
    run.pending=null;
    if(!reply||reply.error){stopSellRun((reply?.error||'游戏没有回应。')+'已停止'+(run.done?'，已卖 '+run.done+' 种，'+sellGain(run):'')+'。');return;}
    if(reply.refused)(run.refused||=[]).push(SELL_CATALOG[cur.id]?.name||cur.id);
    count(reply.sold,reply.got,reply.have);
  }
  function startSellRun(request){
    if(sellRun)return sellStatus();
    const save=read(), bundle=bundleSeen(), keep10=request.keep10===true;
    if(!save?.adv||!bundle)return stopSellRun('请先打开游戏。');
    if(!sellKept)return stopSellRun('正在读取今天留过的数量，请再点一次。');
    const stock=new Map(listSellItems(save).map(item=>[item.id,item])), items=[];
    for(const entry of (Array.isArray(request.items)?request.items:[])){
      const item=stock.get(String(entry?.id||''));
      if(!item)continue;
      const {id,have,price}=item, keep=keep10?sellKeep(save,id,have):0;
      if(have<=keep)continue;
      const mode=entry?.mode==='all'?'all':'qty';
      items.push({id,mode,keep,price,qty:mode==='all'?have-keep:Math.max(1,Math.min(have-keep,Math.floor(Number(entry?.qty)||1)))});
    }
    if(!items.length)return stopSellRun(keep10?'选中的道具都只剩要留的数量，没有可以卖的。':'没有可售卖的已选道具。');
    if(keep10){
      sellKept={...Object.fromEntries(Object.entries(sellKept).filter(([,kept])=>kept?.day===sellDay())),
        [accountOf(save)]:{day:sellDay(),keep:{...keptToday(save),...Object.fromEntries(items.map(({id,keep})=>[id,keep]))}}};
      void chrome.storage.local.set({[SELL_KEPT_KEY]:sellKept}).catch(()=>{});
    }
    sellRun={items,index:0,done:0,sold:0,earned:0,left:0,account:accountOf(save),bundle,pending:null};
    sellExecution={running:true,done:0,total:items.length,earned:0,message:`自动售卖中（0/${items.length} 项）`};
    scheduleSellStep();
    return sellStatus();
  }
  const SPIRITOMB_GHOSTS=[92,93,94,200,429,302,353,354,355,356,477,292,425,426,478,479];
  // 玛纳霏的蛋：通关神奥联盟时游戏记下当时的孵化数，之后再孵满 20 颗才会掉；第二颗从孵出玛纳霏算起，要 100 颗。
  // 返回还差几颗，没通关时返回空
  function manaphyEggsLeft(save,key='egg:490',goal=20){
    if(!(save.adv?.badges||[]).includes('Maître Sinnoh'))return null;
    const hatched=Number(save.stats?.hatched)||0,from=save.adv.questFrom?.[key];
    return Math.max(0,goal-(from==null?0:Math.max(0,hatched-from)));
  }
  const inTeam=(save,id)=>(save.team||[]).some(uid=>save.mons?.find(mon=>mon.uid===uid)?.id===id);
  const QUEST_ITEMS=[
    {key:'adamant-orb',name:'金刚宝珠',boss:'帝牙卢卡',region:'sinnoh',need:1,rate:'5%',
      note:'神奥·天冠山（需拥有三湖神，可与白玉宝珠同路线）',
      routes:[{ch:57,stepName:'Mont Couronné',zhCh:'毁坏的世界',zhStep:'天冠山'},{ch:50,stepName:'Mont Couronné',zhCh:'幽灵徽章',zhStep:'天冠山'}],
      check:s=>{const have=Math.floor(Number(s.items?.['adamant-orb'])||0);const ok=[480,481,482].every(id=>s.dex?.[id]?.caught);return {have,need:1,done:have>=1||!!s.dex?.[483]?.caught,prereqOk:ok,prereqHint:ok?'':'需先捕获由克希/艾姆利多/亚克诺姆'};}},
    {key:'lustrous-orb',name:'白玉宝珠',boss:'帕路奇亚',region:'sinnoh',need:1,rate:'5%',
      note:'神奥·天冠山（需拥有三湖神，可与金刚宝珠同路线）',
      routes:[{ch:57,stepName:'Mont Couronné',zhCh:'毁坏的世界',zhStep:'天冠山'},{ch:50,stepName:'Mont Couronné',zhCh:'幽灵徽章',zhStep:'天冠山'}],
      check:s=>{const have=Math.floor(Number(s.items?.['lustrous-orb'])||0);const ok=[480,481,482].every(id=>s.dex?.[id]?.caught);return {have,need:1,done:have>=1||!!s.dex?.[484]?.caught,prereqOk:ok,prereqHint:ok?'':'需先捕获由克希/艾姆利多/亚克诺姆'};}},
    {key:'gracidea',name:'葛拉西蒂亚花',boss:'谢米（天空形态）',region:'sinnoh',need:1,rate:'100%',
      note:'神奥·花苑镇花田（需白天且队伍携带谢米）',
      routes:[{ch:49,stepName:'Pré de Floraville',zhCh:'森林徽章',zhStep:'花苑镇花田'}],
      check:s=>{const have=Math.floor(Number(s.items?.gracidea)||0);const owns=!!s.dex?.[492]?.caught;const inTeam=(s.team||[]).some(uid=>s.mons?.find(m=>m.uid===uid)?.id===492);return {have,need:1,done:have>=1,prereqOk:owns&&inTeam,prereqHint:!owns?'需先拥有谢米':!inTeam?'需将谢米放入当前队伍（且白天）':''};}},
    {key:'egg:490',name:'玛纳霏的蛋',boss:'玛纳霏',region:'sinnoh',need:1,rate:'水路掉落',
      note:'神奥·223/220号水路（通关神奥联盟后孵满 20 颗蛋，培育屋要有空位）',
      routes:[{ch:59,stepName:'Chenal 223',zhCh:'冠军之路',zhStep:'223号水路'},{ch:58,stepName:'Chenal 220',zhCh:'灯塔徽章',zhStep:'220号水路'}],
      check:s=>{const hasEgg=!!(s.pension?.eggs||[]).some(e=>e.id===490);const caught=!!s.dex?.[490]?.caught;const have=(caught||hasEgg)?1:0;const left=manaphyEggsLeft(s);return {have,need:1,done:have>=1,prereqOk:left===0,prereqHint:left===null?'需先通关神奥联盟，再孵化 20 颗蛋':left?'通关神奥联盟后要孵化 20 颗蛋，还差 '+left+' 颗':''};}},
    {key:'egg:490:shiny',name:'玛纳霏的异色蛋',boss:'玛纳霏',region:'sinnoh',need:1,rate:'水路掉落',
      note:'神奥·223/220号水路（有了玛纳霏后再孵满 100 颗蛋，带着玛纳霏去，培育屋要有空位；您的玛纳霏已是异色时给普通的）',
      routes:[{ch:59,stepName:'Chenal 223',zhCh:'冠军之路',zhStep:'223号水路'},{ch:58,stepName:'Chenal 220',zhCh:'灯塔徽章',zhStep:'220号水路'}],
      check:s=>{const have=s.adv?.gifts?.['egg:490:shiny']?1:0;const owns=!!s.dex?.[490]?.caught;const left=manaphyEggsLeft(s,'egg:490:shiny',100);const ready=owns&&left===0&&inTeam(s,490);return {have,need:1,done:have>=1,prereqOk:ready,prereqHint:!owns||left===null?'需先拿到第一颗玛纳霏的蛋并孵出来':left?'还要孵化 '+left+' 颗蛋':ready?'':'需将玛纳霏放入当前队伍'};}},
    {key:'soul',name:'灵魂',boss:'花岩怪',region:'sinnoh',need:108,rate:'20%',
      note:'神奥·迷失塔（需集齐神奥全部 16 种幽灵图鉴）',
      routes:[{ch:51,stepName:'Tour Perdue',zhCh:'铺路徽章',zhStep:'迷失塔'},{ch:49,stepName:'Vieux Château',zhCh:'森林徽章',zhStep:'森之洋馆'}],
      check:s=>{const have=Math.floor(Number(s.items?.soul)||0);const done=!!s.adv?.gifts?.spiritomb||have>=108||!!s.dex?.[442]?.caught;const ok=SPIRITOMB_GHOSTS.every(id=>s.dex?.[id]?.caught);return {have:done?Math.max(have,108):have,need:108,done,prereqOk:ok,prereqHint:ok?'':'需先集齐全部 16 种神奥幽灵系图鉴'};}},
    {key:'light-stone',name:'光明石',boss:'莱希拉姆',region:'unova',need:1,rate:'5%',
      note:'合众·古代城堡（需通关合众联盟，可与黑暗石同路线）',
      routes:[{ch:69,stepName:'Château Enfoui',zhCh:'古代城堡',zhStep:'古代城堡'}],
      check:s=>{const have=Math.floor(Number(s.items?.['light-stone'])||0);const ok=!!(s.adv?.badges||[]).includes('Maître Unys');return {have,need:1,done:have>=1||!!s.dex?.[643]?.caught,prereqOk:ok,prereqHint:ok?'':'需先通关合众联盟'};}},
    {key:'dark-stone',name:'黑暗石',boss:'捷克罗姆',region:'unova',need:1,rate:'5%',
      note:'合众·古代城堡（需通关合众联盟，可与光明石同路线）',
      routes:[{ch:69,stepName:'Château Enfoui',zhCh:'古代城堡',zhStep:'古代城堡'}],
      check:s=>{const have=Math.floor(Number(s.items?.['dark-stone'])||0);const ok=!!(s.adv?.badges||[]).includes('Maître Unys');return {have,need:1,done:have>=1||!!s.dex?.[644]?.caught,prereqOk:ok,prereqHint:ok?'':'需先通关合众联盟'};}},
    {key:'egg:636',name:'燃烧虫的蛋',boss:'燃烧虫',region:'unova',need:1,rate:'100%（晴天）',
      note:'合众·荒野度假地（需通关合众联盟 + 晴天，顺路同章古代城堡）',
      routes:[{ch:69,stepName:'Désert Délassant',zhCh:'古代城堡',zhStep:'荒野度假地'}],
      check:s=>{const hasEgg=!!(s.pension?.eggs||[]).some(e=>e.id===636);const caught=!!s.dex?.[636]?.caught||!!s.dex?.[637]?.caught;const have=(caught||hasEgg)?1:0;const ok=!!(s.adv?.badges||[]).includes('Maître Unys');return {have,need:1,done:have>=1,prereqOk:ok,prereqHint:ok?'':'需先通关合众联盟（且需晴天）'};}},
    {key:'reveal-glass',name:'现形镜',boss:'三云神灵兽形态',region:'unova',need:1,rate:'10%',
      note:'合众·14号道路（需拥有土地云）',
      routes:[{ch:83,stepName:'Route 14',zhCh:'巨人洞窟',zhStep:'14号道路'}],
      check:s=>{const have=Math.floor(Number(s.items?.['reveal-glass'])||0);const ok=!!s.dex?.[645]?.caught;return {have,need:1,done:have>=1,prereqOk:ok,prereqHint:ok?'':'需先拥有土地云'};}},
    {key:'axew-fang',name:'断牙',boss:'牙牙巢穴',region:'unova',need:10,rate:'10%',
      note:'合众·吹寄洞穴（集齐 10 颗开启牙牙巢穴）',
      routes:[{ch:72,stepName:'Grotte Parsemille',zhCh:'喷射徽章',zhStep:'吹寄洞穴'}],
      check:s=>{const have=Math.floor(Number(s.items?.['axew-fang'])||0);const done=!!s.adv?.gifts?.['axew-nest']||have>=10;return {have:done?Math.max(have,10):have,need:10,done,prereqOk:true,prereqHint:''};}},
    {key:'zygarde-cell',name:'基格尔德细胞',boss:'基格尔德',region:'kalos',need:100,rate:'5%',
      note:'卡洛斯任意野外战 5% 掉落（需拥有哲尔尼亚斯与伊裴尔塔尔）',
      routes:[{ch:92,stepName:'Hôtel Désolation',zhCh:'超能徽章',zhStep:'荒废旅馆'},{ch:84,stepName:'Route 22',zhCh:'虫徽章',zhStep:'22号道路'}],
      check:s=>{const have=Math.floor(Number(s.items?.['zygarde-cell'])||0);const done=have>=100||!!s.dex?.[718]?.caught;const ok=!!s.dex?.[716]?.caught&&!!s.dex?.[717]?.caught;return {have:done?Math.max(have,100):have,need:100,done,prereqOk:ok,prereqHint:ok?'':'需先拥有哲尔尼亚斯与伊裴尔塔尔'};}}
  ];
  // 灵魂和细胞是打赢野怪随机掉的，按预测走法刷；其余要走到道具格才有
  const WILD_QUESTS=new Set(['soul','zygarde-cell']);
  const questSpots=save=>askPredict(save,'quest',{keys:QUEST_ITEMS.map(item=>item.key)})||{};
  // 几条路线都有时，选平均用时最短的那条；现在条件不对的排后面
  function bestRouteForQuest(save,item,spots){
    const spot=spots?.[item.key],place=spot?.open&&D.chapters[spot.ch];
    if(place)return {ch:spot.ch,stepName:spot.name,zhCh:D.placeName(place.n),zhStep:D.placeName(spot.name),
      stepIndex:Math.max(0,place.steps.findIndex(step=>step.n===spot.name)),unlocked:true,wait:spot.why,steps:spot.steps};
    const unlocked=Number(save?.adv?.unlocked??-1);
    const chosen=item.routes.find(r=>r.ch<=unlocked)||item.routes[item.routes.length-1];
    const chObj=D.chapters[chosen.ch];
    const stepIndex=chObj?chObj.steps.findIndex(st=>st.n===chosen.stepName):0;
    return {...chosen,stepIndex:Math.max(0,stepIndex),unlocked:chosen.ch<=unlocked};
  }
  function questSnapshot(save){
    if(!save?.adv)return [];
    const spots=questSpots(save);
    return QUEST_ITEMS.map(item=>{
      const st=item.check(save);
      const route=bestRouteForQuest(save,item,spots);
      return {
        key:item.key,name:item.name,boss:item.boss,region:item.region,rate:item.rate,note:item.note,
        have:st.have,need:st.need,done:st.done,prereqOk:st.prereqOk,prereqHint:st.prereqHint,wild:WILD_QUESTS.has(item.key),
        route
      };
    });
  }
  function planQuestRoutes(save,keys){
    // 前置没满的道具不会掉，刷了也是白刷
    const selected=QUEST_ITEMS.filter(item=>keys.includes(item.key)).filter(item=>{const st=item.check(save);return !st.done&&st.prereqOk;});
    const byChapter=new Map(),spots=questSpots(save);
    for(const item of selected){
      const route=bestRouteForQuest(save,item,spots),wild=WILD_QUESTS.has(item.key),id=wild?item.key:route.ch;
      if(!byChapter.has(id)){
        byChapter.set(id,{
          ch:route.ch,zhCh:route.zhCh,region:item.region,
          stepName:route.stepName,zhStep:route.zhStep,stepIndex:route.stepIndex,steps:route.steps,wait:route.wait,
          unlocked:route.unlocked,items:[item.key],itemNames:[item.name],wild
        });
      }else{
        const group=byChapter.get(id);
        group.items.push(item.key);
        group.itemNames.push(item.name);
        if(route.stepIndex>group.stepIndex){
          group.stepIndex=route.stepIndex;
          group.stepName=route.stepName;
          group.zhStep=route.zhStep;
        }
      }
    }
    return [...byChapter.values()].sort((a,b)=>(Number(b.unlocked)-Number(a.unlocked))||(a.steps??1e4)-(b.steps??1e4)||(a.stepIndex-b.stepIndex)||(a.ch-b.ch));
  }
  let loopRun=null;
  let loopTimer=null;
  let loopExecution={running:false,mode:'',rounds:0,routeIndex:0,routeTotal:0,routeName:'',message:'待机'};
  function clearLoopTimer(){
    if(loopTimer!==null){clearTimeout(loopTimer);loopTimer=null;}
  }
  function scheduleLoopStep(){
    clearLoopTimer();
    if(!loopRun)return;
    rememberFarm('loop',loopRun,loopExecution);
    loopTimer=setTimeout(()=>{
      loopTimer=null;
      runLoopStep();
      if(loopRun)scheduleLoopStep();
    },jitter(on('adventure')?320:600));
  }
  const ROTOM_FORMS=[
    {id:479,key:'rotom-tv',name:'洛托姆（原版）',ch:49,stepName:'Vieux Château',where:'森林徽章 · 森之洋馆',cond:'夜晚',needBase:false,night:true,skies:null},
    {id:47904,key:'rotom-fan',name:'旋转洛托姆（风扇）',ch:49,stepName:'Les Éoliennes',where:'森林徽章 · 山谷发电厂',cond:'雷暴',needBase:true,night:false,day:false,skies:['storm']},
    {id:47902,key:'rotom-wash',name:'清洗洛托姆（洗衣机）',ch:52,stepName:'Route 213',where:'湿地徽章 · 213号道路',cond:'下雨或雷暴',needBase:true,night:false,day:false,skies:['rain','storm']},
    {id:47905,key:'rotom-mow',name:'切割洛托姆（割草机）',ch:52,stepName:'Jardin Trophée',where:'湿地徽章 · 自豪的后院',cond:'白天',needBase:true,night:false,day:true,skies:null},
    {id:47903,key:'rotom-frost',name:'结冰洛托姆（冰箱）',ch:55,stepName:'Route 217',where:'冰河徽章 · 217号道路',cond:'夜晚 + 暴风雪',needBase:true,night:true,day:false,skies:['blizzard']},
    {id:47901,key:'rotom-heat',name:'加热洛托姆（微波炉）',ch:65,stepName:'Route 227',where:'严酷山 · 227号道路',cond:'火山灰或大晴天',needBase:true,night:false,day:false,skies:['ash','sun']}
  ];
  // 天气和昼夜都能提前算：从现在往后找 30 天，看哪一段合适。算一次管这一小时
  const rotomSpans=new Map(),HOUR_MS=3600000;
  function rotomSpan(def,chapter,step,save,now){
    if(!def.night&&!def.day&&!def.skies)return null;
    const slot=Math.floor(now/HOUR_MS),stamp=[slot,save.adv.unlocked,JSON.stringify(save.roam?.at||0),save.buffs?.roam?.until||0].join('|'),known=rotomSpans.get(def.id);
    if(known?.stamp===stamp)return known.span;
    const fits=at=>{
      const night=M.daytime(chapter,save,at)==='night';
      return (def.night?night:def.day?!night:true)&&(!def.skies||def.skies.includes(M.weatherAt(chapter,step,save,at)));
    };
    let span=null;
    for(let i=0;i<720;i++){
      const at=i?(slot+i)*HOUR_MS:now,fit=fits(at);
      if(fit&&!span)span={from:at,until:(slot+i+1)*HOUR_MS};
      else if(fit)span.until=(slot+i+1)*HOUR_MS;
      else if(span)break;
    }
    rotomSpans.set(def.id,{stamp,span});
    return span;
  }
  function spanText({from,until},now){
    const day=at=>{const days=Math.round((new Date(at).setHours(0,0,0,0)-new Date(now).setHours(0,0,0,0))/86400000);return ['今天','明天','后天'][days]||(new Date(at).getMonth()+1)+' 月 '+new Date(at).getDate()+' 日';};
    const clock=at=>new Date(at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
    const end=(day(until)===day(from)?'':day(until)+' ')+clock(until);
    if(from<=now)return '现在就合适，到'+(day(until)==='今天'?' ':day(until)+' ')+clock(until)+' 为止';
    const left=Math.round((from-now)/60000),hours=Math.floor(left/60);
    return '下次 '+day(from)+' '+clock(from)+'–'+end+'（还有 '+(hours>=48?Math.floor(hours/24)+' 天 '+hours%24+' 小时':(hours?hours+' 小时 ':'')+(left%60)+' 分')+'）';
  }
  // 几只都在等时，最快轮到的那只
  function soonestRotom(items){
    const [first]=items.filter(item=>!item.done&&!item.ready&&item.open&&item.next).sort((a,b)=>a.next.from-b.next.from);
    return first?first.name+'：'+first.when:'';
  }
  function rotomSnapshot(save){
    const unlocked=Number(save?.adv?.unlocked??-1);
    const dex=save?.dex||{};
    const hasBase=!!dex[479];
    const now=Date.now();
    const hour=new Date(now).getHours();
    const defaultPeriod=(hour<8||hour>=20)?'night':'day';
    return ROTOM_FORMS.map(def=>{
      const done=!!dex[def.id];
      const chUnlocked=def.ch<=unlocked;
      const chapter=D.chapters[def.ch];
      const step=chapter?.steps?.find(s=>s.n===def.stepName);
      let weatherOk=true;
      let curW=null;
      if(def.skies&&chapter&&step){
        curW=M.weatherAt?M.weatherAt(chapter,step,save,now):null;
        weatherOk=!!curW&&def.skies.includes(curW);
      }
      const period=(chapter&&M.daytime)?M.daytime(chapter,save,now):defaultPeriod;
      const isNight=period==='night';
      const timeOk=def.night?isNight:(def.day?!isNight:true);
      const baseOk=!def.needBase||hasBase;
      const ready=!done&&chUnlocked&&baseOk&&timeOk&&weatherOk;
      let reason='';
      if(done)reason='已捕获';
      else if(!chUnlocked)reason='章节未解锁';
      else if(!baseOk)reason='需先抓原版洛托姆';
      else if(!timeOk)reason=def.night?'等待夜晚（20:00-08:00）':'等待白天（08:00-20:00）';
      else if(!weatherOk)reason='等待'+def.cond+(curW?'（当前'+(M.wx?.[curW]||curW)+'）':'');
      const next=!done&&chapter&&step&&M.weatherAt&&M.daytime?rotomSpan(def,chapter,step,save,now):null;
      const when=next?spanText(next,now):!done&&(def.night||def.day||def.skies)?'往后 30 天都没有合适的天气':'';
      return {...def,done,ready,reason,open:chUnlocked&&baseOk,next,when};
    });
  }
  let loopLootBase=null, loopLootSnapshot=null;
  // 游戏自己的中文物品名。这里没有的（以后新出的）再向游戏页要
  const LOOP_ITEM_ZH={
    'poke-ball':'精灵球','great-ball':'超级球','ultra-ball':'高级球','master-ball':'大师球','rare-candy':'神奇糖果','fire-stone':'火之石','water-stone':'水之石',
    'thunder-stone':'雷之石','leaf-stone':'叶之石','moon-stone':'月之石','link-cable':'连接线','sun-stone':'日之石','soothe-bell':'安抚之铃','kings-rock':'王者之证',
    'metal-coat':'金属膜','dragon-scale':'龙之鳞片','up-grade':'升级数据','prism-scale':'美丽鳞片','deep-sea-tooth':'深海之牙','deep-sea-scale':'深海鳞片','shed-shell':'美丽空壳',
    'shiny-stone':'光之石','dusk-stone':'暗之石','dawn-stone':'觉醒之石','ice-stone':'冰之石','oval-stone':'浑圆之石','protector':'护具','electirizer':'电力增幅器',
    'magmarizer':'熔岩增幅器','reaper-cloth':'灵界之布','razor-claw':'锐利之爪','razor-fang':'锐利之牙','sachet':'香袋','whipped-dream':'泡沫奶油','venusaurite':'妙蛙花进化石',
    'charizardite-x':'喷火龙进化石Ｘ','charizardite-y':'喷火龙进化石Ｙ','blastoisinite':'水箭龟进化石','beedrillite':'大针蜂进化石','pidgeotite':'大比鸟进化石','alakazite':'胡地进化石',
    'slowbronite':'呆壳兽进化石','gengarite':'耿鬼进化石','kangaskhanite':'袋兽进化石','pinsirite':'凯罗斯进化石','gyaradosite':'暴鲤龙进化石','aerodactylite':'化石翼龙进化石',
    'ampharosite':'电龙进化石','steelixite':'大钢蛇进化石','scizorite':'巨钳螳螂进化石','heracronite':'赫拉克罗斯进化石','houndoominite':'黑鲁加进化石','tyranitarite':'班基拉斯进化石',
    'sceptilite':'蜥蜴王进化石','blazikenite':'火焰鸡进化石','swampertite':'巨沼怪进化石','gardevoirite':'沙奈朵进化石','sablenite':'勾魂眼进化石','mawilite':'大嘴娃进化石',
    'aggronite':'波士可多拉进化石','medichamite':'恰雷姆进化石','manectite':'雷电兽进化石','sharpedonite':'巨牙鲨进化石','cameruptite':'喷火驼进化石','altarianite':'七夕青鸟进化石',
    'banettite':'诅咒娃娃进化石','absolite':'阿勃梭鲁进化石','glalitite':'冰鬼护进化石','salamencite':'暴飞龙进化石','metagrossite':'巨金怪进化石','lopunnite':'长耳兔进化石',
    'garchompite':'烈咬陆鲨进化石','lucarionite':'路卡利欧进化石','abomasite':'暴雪王进化石','galladite':'艾路雷朵进化石','audinite':'差不多娃娃进化石','berry-oran':'橙橙果',
    'berry-pecha':'桃桃果','berry-sitrus':'文柚果','razz-berry':'蔓莓果','golden-razz-berry':'金色蔓莓果','cheri-berry':'樱子果','bluk-berry':'墨莓果','nanab-berry':'蕉香果',
    'enigma-berry':'谜芝果','pinap-berry':'凰梨果','lansat-berry':'兰萨果','starf-berry':'星桃果','rowap-berry':'雾莲果','pomeg-berry':'榴石果','belue-berry':'靛莓果',
    'event-shard':'碎片','coin':'代币','dome-fossil':'甲壳化石','helix-fossil':'贝壳化石','old-amber':'秘密琥珀','silph-scope':'西尔佛检视镜','root-fossil':'根状化石',
    'claw-fossil':'爪子化石','skull-fossil':'头盖化石','armor-fossil':'盾甲化石','cover-fossil':'盖子化石','plume-fossil':'羽毛化石','jaw-fossil':'颚之化石','sail-fossil':'鳍之化石',
    'adamant-orb':'金刚宝珠','lustrous-orb':'白玉宝珠','griseous-orb':'白金宝珠','gracidea':'葛拉西蒂亚花','light-stone':'光明石','dark-stone':'黑暗石','dna-splicers':'基因之楔',
    'reveal-glass':'现形镜','douse-drive':'水流卡带','shock-drive':'闪电卡带','burn-drive':'火焰卡带','chill-drive':'冰冻卡带','axew-fang':'断牙','soul':'灵魂',
    'zygarde-cell':'基格尔德细胞','prison-bottle':'惩戒之壶','rotom-oven':'微波炉','rotom-washer':'洗衣机','rotom-fridge':'冰箱','rotom-fan':'电风扇','rotom-mower':'割草机',
    'point-card':'对战点数','auroraticket':'极光船票','nature-capsule':'性格胶囊','exp-candy-s':'经验糖果S','exp-candy-m':'经验糖果M','exp-candy-xl':'经验糖果XL',
    'exp-candy-big':'经验糖果特大','taste-spicy':'红色宝可方块','taste-sour':'黄色宝可方块','taste-dry':'蓝色宝可方块','taste-bitter':'绿色宝可方块','taste-sweet':'粉红色宝可方块',
    'mystery-candy':'彩虹宝可方块'
  };
  let gameItemNames=null;
  const loopItemName=key=>{
    if(LOOP_ITEM_ZH[key])return LOOP_ITEM_ZH[key];
    if(!gameItemNames){gameItemNames={};void globalThis.SpiderMain?.('item-names').then(reply=>{gameItemNames=reply?.names||{};if(!reply?.names)setTimeout(()=>{gameItemNames=null;},60000);});}
    return gameItemNames[key]||key;
  };
  function captureLoopLootBase(save){
    loopLootBase={startedAt:Date.now(),money:Math.max(0,Number(save?.money)||0),items:{...(save?.items||{})}};
    loopLootSnapshot=null;
    skipMineLoot(save);
  }
  // 地下回来的道具和钱不是这里打到的：哪一栏收掉了，那一下多出来的都不算
  function skipMineLoot(save){
    const base=loopLootBase;
    if(!base||!save?.adv)return;
    const slots=(save.under?.slots||[]).map(slot=>slot.id),items=save.items||{},money=Number(save.money)||0,last=base.last;
    if(last?.slots.some(id=>!slots.includes(id))){
      for(const [key,count] of Object.entries(items)){const more=(Number(count)||0)-(Number(last.items[key])||0);if(more>0)base.items[key]=(Number(base.items[key])||0)+more;}
      base.money+=Math.max(0,money-last.money);
    }
    base.last={slots,items:{...items},money};
  }
  function computeLoopLoot(save){
    if(!loopLootBase)return loopLootSnapshot;
    skipMineLoot(save);
    const money=Math.max(0,(Number(save?.money)||0)-loopLootBase.money);
    const items=[];
    const curItems=save?.items||{};
    for(const [k,v] of Object.entries(curItems)){
      const diff=(Number(v)||0)-(Number(loopLootBase.items[k])||0);
      if(diff>0)items.push({key:k,name:loopItemName(k),count:diff});
    }
    items.sort((a,b)=>b.count-a.count);
    const mons=[];
    const spMap=typeof pcShinySpecies!=='undefined'?new Map(pcShinySpecies.map(([id,name])=>[Number(id),name])):null;
    const rotomMap=new Map(ROTOM_FORMS.map(r=>[r.id,r.name]));
    for(const m of save?.mons||[]){
      // 只算循环开始以后在野外抓的。地下、培育屋、交换回来的是以前抓的，孵出来和别人送的也不算
      if(Number(m?.caughtAt)>=loopLootBase.startedAt&&!m.egg&&!m.how&&!m.lent){
        const id=Number(m.id)||0;
        const baseId=id>=70000?Math.floor((id-70000)/10):(id>=10000?Math.floor(id/100):id);
        const name=rotomMap.get(id)||spMap?.get(id)||spMap?.get(baseId)||('#'+id);
        mons.push({id,name,shiny:!!m.shiny,level:Number(m.level)||1});
      }
    }
    const snap={active:!!loopRun,startedAt:loopLootBase.startedAt,money,items,mons};
    loopLootSnapshot=snap;
    return snap;
  }
  function loopStatus(){
    const save=read();
    return {
      connected:!!save?.adv&&gameLoaded(),
      unlocked:Number(save?.adv?.unlocked??-1),
      sizes:save?.adv?askPredict(save,'sizes'):null,
      timed:save?.adv?timedGrass(save):null,
      execution:loopExecution,
      side:globalThis.SpiderTasks?.side(['loop','quest','rotom'])||'',
      quests:save?.adv?questSnapshot(save):[],
      rotom:save?.adv?rotomSnapshot(save):[],
      loot:save?.adv?computeLoopLoot(save):loopLootSnapshot
    };
  }
  function stopLoopRun(reason){
    rememberFarm('loop',null);
    const save=read();
    if(save?.adv&&loopLootBase)computeLoopLoot(save);
    clearLoopTimer();
    const prev=loopExecution;
    loopRun=null;
    if(!job)SpiderPage.giveBack();
    loopLootBase=null;
    loopExecution={running:false,mode:prev.mode,rounds:prev.rounds,routeIndex:prev.routeIndex,routeTotal:prev.routeTotal,routeName:prev.routeName,message:reason||'已停止循环。'};
    return loopStatus();
  }
  function runLoopStep(){
    if(!loopRun||pausing)return;
    const save=read(), bundle=bundleSeen();
    if(document.hidden){
      loopExecution={...loopExecution,message:'页面在后台，回来接着做'};
      return;
    }
    if(!save?.adv||!bundle||bundle!==loopRun.bundle||accountOf(save)!==loopRun.account){
      stopLoopRun('游戏页切换或存档变化，已停止定点循环。');
      return;
    }
    if(job||queueTimer!==null||slotRun||sellRun){
      stopLoopRun('检测到其他自动任务运行，已停止定点循环。');
      return;
    }
    wakeGame();
    skipMineLoot(save);
    const special=!!(save.adv.zone||save.adv.league||save.adv.tower||save.adv.event);
    if(special&&!loopRun.restoring){
      stopLoopRun('当前处于特殊战斗界面，请先退出后再循环。');
      return;
    }
    if(!special)loopRun.restoring=false;
    if(loopRun.mode==='rotom'){
      const snap=rotomSnapshot(save);
      // 洛托姆进图时就排好了，在前面等着就一定能打到，时段或天气过了也先打它
      const road=askPredict(save,'route')||save.adv;
      const coming=id=>!special&&!!road.nodes?.some((node,i)=>i>=(Number(road.node)||0)&&node.type==='static'&&node.id===id);
      while(loopRun.routeIndex<loopRun.routes.length){
        const cur=loopRun.routes[loopRun.routeIndex];
        const live=snap.find(x=>x.id===cur.rotomId);
        if(live?.done&&gained?.mon!==live.id)gained={mon:live.id,name:live.name,at:Date.now()};
        if(live&&!live.done&&(live.ready||coming(cur.rotomId)))break;
        loopRun.routeIndex++;
        loopRun.restart=true;
      }
      if(loopRun.routeIndex>=loopRun.routes.length){
        const left=loopRun.routes.filter(route=>!snap.find(x=>x.id===route.rotomId)?.done).length;
        const soon=soonestRotom(snap);
        stopLoopRun(left?'时段或天气已过，还有 '+left+' 只洛托姆没抓到。'+(soon||'等条件合适再开始。'):'当前可捕捉的洛托姆变体已全部完成！');
        return;
      }
      // 同一章可能有两只要抓：这条路上有哪只就先打哪只，不为了排在前面的那只重开
      const met=loopRun.routes.findIndex((cur,index)=>index>=loopRun.routeIndex&&coming(cur.rotomId)&&!snap.find(x=>x.id===cur.rotomId)?.done);
      if(met>=0){
        loopRun.routes.splice(loopRun.routeIndex,0,...loopRun.routes.splice(met,1));
        loopRun.restart=false;
      }
    }
    if(loopRun.mode==='quest'){
      while(loopRun.routeIndex<loopRun.routes.length){
        const cur=loopRun.routes[loopRun.routeIndex];
        if(questLeft(save,cur).length)break;
        loopRun.routeIndex++;
        loopRun.restart=true;
      }
      if(loopRun.routeIndex>=loopRun.routes.length){
        stopLoopRun('所选 Boss 任务道具已全部刷齐！');
        return;
      }
      // 天气、昼夜没到的道具，这时去了也不会出，先刷别的
      const spots=questSpots(save),paused=predictState(save).note;
      const waits=keys=>keys.map(key=>WILD_QUESTS.has(key)&&paused||spots[key]?.why).filter(Boolean);
      const blockedRoute=cur=>{const left=questLeft(save,cur);return waits(left).length===left.length;};
      if(blockedRoute(loopRun.routes[loopRun.routeIndex])){
        const other=loopRun.routes.findIndex((cur,index)=>index>loopRun.routeIndex&&questLeft(save,cur).length&&!blockedRoute(cur));
        if(other<0){
          const why=[...new Set(loopRun.routes.slice(loopRun.routeIndex).flatMap(cur=>waits(questLeft(save,cur))))];
          if(why.includes(paused)||why.some(text=>text.startsWith('等待')))loopExecution={...loopExecution,message:why.join('、')+(why.includes(paused)?'':'，条件到了自动开始')};
          else stopLoopRun('现在刷不了：'+why.join('、')+'。');
          return;
        }
        loopRun.routes.splice(loopRun.routeIndex,0,...loopRun.routes.splice(other,1));
        loopRun.restart=true;
      }
    }
    const route=loopRun.routes[loopRun.routeIndex];
    // 存档隔几秒才写一次，路线走到哪以游戏的实时进度为准
    const live=special?null:askPredict(save,'route',{keys:loopRun.mode==='quest'?questLeft(save,route):[]}),adv=live||save.adv;
    if(live?.lost){stopLoopRun('存档正在别的标签页使用，已停止。');return;}
    // 洛托姆和道具格要看新路线里有没有，读不到就先停在这里
    if(!live&&!special&&loopRun.mode!=='custom'){
      loopExecution={...loopExecution,message:'读不到路线里有什么，先暂停。请刷新游戏页'};
      return;
    }
    let proving=null;
    loopRun.ahead=null;
    loopRun.waiting='';
    if(loopRun.mode==='custom'&&!route.first&&!route.whole&&!special){
      const shut=shutGrass(save,route);
      // 已经进了图、前面还有它的，照样打到
      if(shut&&!(adv.chapter===route.ch&&adv.nodes?.some((node,i)=>i>=(Number(adv.node)||0)&&node.name===route.stepName))){
        loopRun.waiting='要等'+shut.when+(shut.next?'（'+clockOf(shut.next)+'）':'')+'才有'+D.placeName(route.stepName);
        loopExecution={...loopExecution,running:true,message:loopRun.waiting+'，到点自动去'};
        loopRun.restart=true;
        return;
      }
    }
    if(live&&route.wild){
      const state=predictState(save),plan=state.state==='proving'?null:askPredict(save,'plan',{quest:route.items[0]});
      if(state.state==='proving')proving=state;
      else if(!plan||plan.act==='none'){loopExecution={...loopExecution,message:'现在没有能刷它的草丛，先等着'};return;}
      else{
        const stay=plan.act==='stay';
        loopRun.ahead=plan.next?.fights??null;
        route.planned=true;
        route.ch=stay?adv.chapter:plan.ch;
        route.stepName=plan.place;
        route.zhCh=D.placeName(D.chapters[route.ch].n);
        route.zhStep=D.placeName(plan.place);
        loopRun.restart=!stay&&plan.leave;
        if(loopRun.planRoute!==plan.route){
          if(loopRun.planRoute)loopRun.rounds++;
          loopRun.planRoute=plan.route;
          lastStage='';
        }
      }
    }
    const chapter=D.chapters[route.ch];
    if(!chapter){stopLoopRun('目标章节不存在，已停止。');return;}
    const label=route.label||(route.zhCh+' → '+route.zhStep);
    loopExecution={
      running:true,mode:loopRun.mode,rounds:loopRun.rounds,
      routeIndex:loopRun.routeIndex,routeTotal:loopRun.routes.length,routeName:label,
      message:(loopRun.mode==='quest'?`任务路线 ${loopRun.routeIndex+1}/${loopRun.routes.length} · `:'')+(proving?'正在核对预测 '+proving.ok+'/'+proving.need:`第 ${loopRun.rounds+1} 轮`)+' · '+label
    };
    const now=Date.now();
    if(special||adv.chapter!==chapter.i&&(proving||!route.planned)||loopRun.restart){
      if(now<cooldown)return;
      const needRestart=!!loopRun.restart&&adv.chapter===chapter.i;
      if(retryChapter(chapter,needRestart&&!special))loopRun.restart=false;
      return;
    }
    // 有弹窗时游戏在后面照常打，能读到实时进度就不等弹窗关掉
    if(followBattle(save))return;
    if(adv.pending||!live&&visible('.dexcard-modal')){
      if(now>=cooldown)clickAdvance(loopExecution.message);
      return;
    }
    if(route.wild)return;
    const nodes=adv.nodes||[];
    let index=Number(adv.node||0);
    if(!live)try{
      const sideText=(q('#side-chapter')?.textContent||'')+' '+(q('#screen-adventure')?.querySelector('.adv-head,.adv-top,.track-cnt')?.textContent||'');
      const m=sideText.match(/第\s*(\d+)\s*步\s*\/\s*共\s*(\d+)\s*步/)||sideText.match(/\b(\d+)\s*\/\s*(\d+)\b/);
      if(m&&Number(m[2])===nodes.length){
        const domIdx=Number(m[1])-1;
        if(domIdx>=0&&domIdx>index)index=domIdx;
      }
    }catch{}
    let last=-1,missing=false;
    if(loopRun.mode==='custom'&&route.first>0)last=Math.min(route.first,nodes.length)-1;
    else if(loopRun.mode==='custom'&&route.whole)last=nodes.findLastIndex(node=>node?.type==='wild'||node?.type==='item');
    else if(loopRun.mode==='custom'){
      let seen=0;
      const targetK=Number(route.bushIndex)||0;
      nodes.forEach((node,i)=>{
        // A phenomenon can turn a wild node into an item without changing its grass position.
        if(node?.name===route.stepName&&(node.type==='wild'||(node.type==='item'&&node.phenom))){
          seen++;
          if(!targetK||seen<=targetK)last=i;
        }
      });
    }else if(loopRun.mode==='rotom'){
      // 洛托姆所在的节点可能另有名字（老电视在「森之洋馆的电视」），按编号找
      last=nodes.findIndex(node=>node.type==='static'&&node.id===route.rotomId);
      missing=last<0;
    }else{
      last=nodes.findLastIndex(node=>node.gives.length);
      missing=last<0;
    }
    if(missing||last>=0&&(index>last||index>=nodes.length)){
      // 异色、神兽和还没收集的，打完再走
      if(live?.leave===false){loopExecution.message+=' · 打完这一场就重开';return;}
      if(missing){
        // 这条路线刷不出想要的，不用走完，马上换一条
        loopRun.misses=(loopRun.misses||0)+1;
        if(loopRun.misses>300){stopLoopRun('连续重开 300 次都没有出现目标，已停止。请稍后再试。');return;}
        loopExecution.message+=loopRun.mode==='rotom'?' · 这次没出现，重开（连着 '+loopRun.misses+' 次）':' · 这次没有目标，重开（第 '+loopRun.misses+' 次）';
      }else{
        loopRun.misses=0;
        loopRun.rounds++;
      }
      wait('目标草丛完成，准备重开下一轮',600);
      loopRun.restart=true;
      return;
    }
    if(now<cooldown)return;
    if(adv.battle)return;
    clickAdvance(loopExecution.message);
  }
  const clockOf=at=>new Date(at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',hour12:false});
  // 选的那片草丛只在某个时候才有，现在又不是那个时候
  let timedSeen={at:0,list:[]};
  function timedGrass(save){
    if(Math.abs(Date.now()-timedSeen.at)>3000)timedSeen={at:Date.now(),list:askPredict(save,'timed')||[]};
    return timedSeen.list;
  }
  const shutGrass=(save,{ch,chapter=ch,stepName})=>timedGrass(save).find(item=>item.ch===Number(chapter)&&item.name===stepName&&!item.open);
  const questLeft=(save,route)=>(route.items||[]).filter(key=>{
    const item=QUEST_ITEMS.find(q=>q.key===key);
    return item&&!item.check(save).done;
  });
  function startLoopRun(request){
    const save=read(), bundle=bundleSeen();
    if(!save?.adv||!bundle||job||queueTimer!==null||slotRun||sellRun){
      return stopLoopRun('请先打开游戏并暂停其他自动任务。');
    }
    if(save.adv.zone||save.adv.league||save.adv.tower){
      return stopLoopRun('请先结算当前特殊战斗。');
    }
    const mode=request?.mode==='quest'?'quest':request?.mode==='rotom'?'rotom':'custom';
    let routes=[];
    if(mode==='rotom'){
      const snap=rotomSnapshot(save).filter(x=>!x.done&&x.ready);
      if(!snap.length)return stopLoopRun('当前时段/天气下没有可捕捉的未获得洛托姆变体。');
      routes=snap.map(x=>({ch:x.ch,stepName:x.stepName,rotomId:x.id,label:x.name+' · '+x.where}));
    }else if(mode==='quest'){
      const keys=Array.isArray(request?.keys)?request.keys.map(String):[];
      routes=planQuestRoutes(save,keys).filter(r=>r.unlocked);
      if(!routes.length){
        const waiting=QUEST_ITEMS.filter(item=>keys.includes(item.key)).map(item=>({item,st:item.check(save)})).filter(({st})=>!st.done&&!st.prereqOk);
        return stopLoopRun(waiting.length?'现在还不能刷：'+waiting.map(({item,st})=>item.name+'（'+st.prereqHint+'）').join('；')
          :'所选任务道具均已完成或对应章节尚未解锁。');
      }
    }else{
      const ch=Number(request?.chapter);
      const stepName=String(request?.stepName||'');
      const bushIndex=Math.max(0,Math.floor(Number(request?.bushIndex)||0));
      const first=Math.max(0,Math.min(99,Math.floor(Number(request?.first)||0))),whole=request?.whole===true;
      const chapter=D.chapters[ch];
      if(!chapter||!stepName||!chapter.steps.some(st=>st.n===stepName&&st.g>0)){
        return stopLoopRun('请选择有效的章节与草丛。');
      }
      if(ch>Number(save.adv.unlocked??-1))return stopLoopRun('所选章节尚未解锁。');
      routes=[{ch,stepName,bushIndex,first,whole,label:String(request?.label||D.placeName(chapter.n)+' → '+D.placeName(stepName))}];
    }
    if(mode==='custom')hookPrefs.spiderLoopCustom=request;
    if(mode==='quest')hookPrefs.spiderLoopQuests=request.keys;
    if(mode!=='rotom')void chrome.storage.local.set({[mode==='quest'?'spiderLoopQuests':'spiderLoopCustom']:mode==='quest'?request.keys:request})?.catch?.(()=>{});
    captureLoopLootBase(save);
    loopRun={mode,routes,routeIndex:0,rounds:0,restart:false,account:accountOf(save),bundle};
    loopExecution={running:true,mode,rounds:0,routeIndex:0,routeTotal:routes.length,routeName:routes[0].label||(routes[0].zhCh+' → '+routes[0].zhStep),message:'正在启动定点循环…'};
    rememberFarm('loop',loopRun,loopExecution);
    enteredBattle();
    runLoopStep();
    if(loopRun)scheduleLoopStep();
    return loopStatus();
  }
  globalThis.SpiderLoopActive = () => !!loopRun;
  const megaMons={};
  const megaMon=(save,key)=>megaMons[key]||=askPredict(save,'stone',{key})||0;
  // 给战斗页下面的进度条看（farm-strip.js）：正在刷什么、还差几场、在等什么
  globalThis.SpiderFarmNow = () => {
    if(!job&&queueTimer===null&&!loopRun)return {kind:'',gained};
    const save=read();
    if(!save?.adv)return {kind:'',gained};
    const battles=askPredict(save,'spots',{keys:[]})?.battles??(Number(save.stats?.battles)||0);
    if(loopRun){
      const route=loopRun.routes[loopRun.routeIndex]||{};
      return {kind:'loop',mode:loopRun.mode,battles,gained,ahead:loopRun.ahead??null,message:loopExecution.message,label:loopExecution.routeName,
        rounds:loopRun.rounds,misses:loopRun.misses||0,mon:route.rotomId||0,
        items:(route.items||[]).map(key=>QUEST_ITEMS.find(item=>item.key===key)).filter(Boolean).map(item=>({key:item.key,name:item.name,...item.check(save)}))};
    }
    const target=job||queueTargets.find(target=>missing(save,target));
    return {kind:'mega',battles,gained,message,key:target?.key||'',shiny:target?.variant==='shiny',mon:target?megaMon(save,target.key):0,name:names.get(target?.key)||'',
      ahead:job?.mode==='wild'?job.ahead??null:null,place:job?.place||'',cool:job?.spot&&!job.spot.waiting?job.spot.cool:null,gap:D.mega.spotGap,waiting:!!job?.spot?.waiting};
  };
  function handle(request){
    if(request.type==='mega-tasks')return globalThis.SpiderTasks?.handle(request)||{};
    if(request.type==='mega-limit')return request.op==='order'?globalThis.SpiderMain('titan-order',{order:request.order}).then(()=>globalThis.SpiderBosses?.refresh()):request.op==='gem'?globalThis.SpiderMain('boss-gems',{type:String(request.gem||'')}).then(()=>globalThis.SpiderBosses?.refresh()):Promise.resolve(globalThis.SpiderBosses?.refresh()).then(limitState);
    // 选来垫球的那只锁着；停在必中的前一球时，那一球只给勾选的几类。除了垫球自己，谁来开打都先问
    if((request.type==='mega-elite-start-battle'||request.type==='mega-daily-raid'&&request.op==='start')&&sweepRun?.plan?.method!=='solo'){
      const {mode='',zoneId=0,tier=0,allowCatch}=request.options||{},raid=request.type==='mega-daily-raid';
      const keys=raid?['raid:']:mode==='legend_normal'?[0,7].map(step=>'zone:'+Number(zoneId)+':'+step):mode==='legend_elite'&&Number(tier)===6&&allowCatch!==false?['zone:'+Number(zoneId)+':6']:mode==='roam_normal'?['roam:'+Number(zoneId)]:[];
      const why=raid&&globalThis.SpiderPad?.pickedRaid()&&!globalThis.SpiderPad.lending('raid:')?globalThis.SpiderPad.holds('raid'):keys.map(key=>globalThis.SpiderPad?.denies(key)).find(Boolean);
      if(why)return {error:why,locked:true};
    }
    if(request.type==='mega-pad')return globalThis.SpiderPad?.handle(request)||{error:'请刷新游戏页再试。'};
    if(request.type==='mega-daily-raid')return globalThis.SpiderDailyRaid?.handle(request)||{error:'请刷新游戏页再试。'};
    if(request.type==='mega-predict-status')return {kinds:window.SpiderPredictCheck?.list()||[]};
    if(request.type==='mega-predict-reset'){
      window.SpiderPredictCheck?.reset(String(request.kind));
      predictChanged();
      return {kinds:window.SpiderPredictCheck?.list()||[]};
    }
    if(request.type?.startsWith('mega-dex-')||request.type==='mega-prefs')return globalThis.SpiderPageData?.(request)||{error:'请刷新游戏网页。'};
    if(request.type?.startsWith('mega-train-'))return globalThis.SpiderTrainRequest?.(request) || {error:'请刷新游戏网页。'};
    if(request.type?.startsWith('mega-egg-'))return globalThis.SpiderEggRequest?.(request) || {error:'请刷新游戏网页。'};
    if(request.type?.startsWith('mega-road-'))return globalThis.SpiderRoadHandle?.(request) || {error:'请刷新游戏以加载路闪预测。'};
    if(request.type==='mega-log-note'){for(const row of (request.rows||[]).slice(0,60))SpiderLog.note(String(row.module),String(row.text),row.detail);return {ok:true};}
    if(request.type==='mega-log-error'){SpiderLog.noteError(String(request.message),String(request.where),'面板');return {ok:true};}
    if(request.type==='mega-log-export')return SpiderLog.exportLog(String(request.module),{ask:handle,farm:()=>({build:bundleSeen(),message,job:job&&{key:job.key,variant:job.variant,mode:job.mode,rounds:turns},
      queue:queueTargets,predict:window.SpiderPredictCheck?.list(),berry:berryState,keptTeam:farmTeam?.steps.length,raids:raidsNow(),slot:slotExecution})},request.all===true);
    if(request.type==='mega-verify')return verifyBuild();
    if(['mega-start','mega-queue-start','mega-spot-cycle'].includes(request.type)){
      if(!request.byQueue)megaAsk=askOf(request);
      const wait=!request.byQueue&&globalThis.SpiderTasks?.join('mega');
      if(wait)return {...status(),error:wait};
    }
    if(request.type==='mega-loop-status')return loopStatus();
    if(request.type==='mega-loop-start'){
      const key={quest:'quest',rotom:'rotom'}[request.mode]||'loop';
      if(key==='loop')hookPrefs.spiderLoopCustom=request;
      if(key==='quest')hookPrefs.spiderLoopQuests=request.keys;
      const wait=!request.byQueue&&globalThis.SpiderTasks?.join(key);
      if(wait)return {...loopStatus(),error:wait};
      return startLoopRun(request);
    }
    if(request.type==='mega-loop-stop'){globalThis.SpiderTasks?.halted(['loop','quest','rotom']);return stopLoopRun('已手动停止定点循环。');}
    if(request.type?.startsWith('mega-home-')){
      // 从总览点「去」打开的宝石窗口，也是玩家自己开的
      if(request.type==='mega-home-go'&&request.options?.id==='league')gemOpenedAt=Date.now();
      if(craftRun&&/gem-(make|rank-up)$/.test(request.type))return {error:'批量合成还没结束，请先等它做完。'};
      return globalThis.SpiderHomeHandle(request);
    }
    if(request.type==='mega-craft-status')return craftStatus();
    if(request.type==='mega-craft-start')return startCraftRun(request);
    if(request.type==='mega-craft-stop')return stopCraftRun('已手动停止自动合成。');
    if(request.type==='mega-sell-status')return sellStatus();
    if(request.type==='mega-sell-start')return startSellRun(request);
    if(request.type==='mega-sell-stop')return stopSellRun('已手动停止自动售卖。');
    if(request.type==='mega-slot-start')return {slotExecution:startSlotRun(request)};
    if(request.type==='mega-slot-stop')return {slotExecution:stopSlotRun('已手动停止。')};
    if(request.type==='mega-sweep-resume')return sweepResume(request);
    if(request.sweepLease&&(request.sweepLease!==sweepLease||sweepAccount!==accountOf(read()||{}))){
      return {error:'原扫荡已停止或页面已刷新'};
    }
    if(request.sweepLease)sweepSeenAt=Date.now();
    if(request.type==='mega-elite-box')return window.MegaMineRequest?.(request,true)||{error:'游戏仓库暂不可用。'};
    if(request.type==='mega-elite-true')return globalThis.SpiderTrueRate?.handle(request)||{error:'请刷新游戏页再试。'};
    if(request.type==='mega-elite-apply'){
      const reply=window.MegaMineRequest?.(request,true)||{error:'游戏队伍暂不可用。'};
      return request.options?.mode==='roam_team'?Promise.resolve(reply).then(async data=>{
        if(data?.ownTeam)await keepSweepTeam(data.ownTeam);
        return data;
      }):reply;
    }
    if(request.type==='mega-elite-restore-team')return returnSweepTeam();
    if(request.type==='mega-story-scan')return globalThis.SpiderStory?.scan()||{error:'请刷新游戏页再试。'};
    if(request.type==='mega-coyote-status')return window.MegaMineRequest?.(request,gameLoaded())||{active:false};
    if(request.type==='mega-pokeblock'||request.type==='mega-spiky-pichu'||request.type==='mega-candy-state'||request.type==='mega-candy-feed'||request.type==='mega-candy-stop'||request.type==='mega-ban-list'||request.type==='mega-ban-open'||request.type==='mega-ban-clear-all'||request.type==='mega-ban-stun-spore'||request.type==='mega-elite-start-battle'||request.type==='mega-elite-battle-state'||request.type==='mega-elite-restore-bans'||request.type==='mega-elite-leave-catch'){
      return window.MegaMineRequest?.(request,gameLoaded())||{error:'游戏数据暂不可用。'};
    }
    if(request.type?.startsWith('mega-mine-calc-'))return window.MegaMineRequest?.(request)||{error:'地下通道尚未连接。'};
    if(request.type?.startsWith('mega-mine-'))return window.MegaMineRequest?.(request,gameLoaded())||{error:'地下通道尚未连接。'};
    if(request.type==='mega-casino'){
      if(!gameLoaded())return {error:'等待游戏载入后再使用游戏城预测。',slotExecution};
      const save=read();
      if(!save?.adv)return {error:'还没有读到本地游戏存档',slotExecution};
      const out=window.MegaCasino.inspect(save,slotExecution.running?{...request,revision:null}:request);
      return {...out,slotExecution};
    }
    if(request.type==='mega-overview')return status(true);
    if(request.type==='mega-stop'){globalThis.SpiderTasks?.halted(['mega']);megaAsk=null;stopQueue('已停止');}
    if(request.type==='mega-spot-cycle'&&!job&&queueTimer===null){
      const save=read();
      if(!save?.adv||!gameLoaded()||!gate(save))message='地点循环需在游戏载入并完成卡洛斯联盟后开启';
      else{
        queueTargets=spotKeys.flatMap(key=>['normal','shiny'].map(variant=>({key,variant}))).filter(target=>missing(save,target));
        if(queueTargets.length){
          ourRaid=raidKeyOf(save.adv.zone)||'';
          spotCycle={after:-1,giant:request.giant===true};
          queueRetry.clear();
          queueAccount=accountOf(save);
          saveMegaQueue();
          enteredBattle();
          nextScan=0;
          scheduleQueue();
          scanQueue();
        }else message='六个地点的普通与异色进化石均已取得';
      }
    }
    if(request.type==='mega-start'&&!job&&queueTimer===null){
      const save=read(),key=request.key;
      const variant=['normal','shiny'].includes(request.variant)?request.variant:null;
      if(save?.adv&&names.has(key)){
        const result=check(save,key,Date.now(),environment(),variant);
        if(result.ready)startJob(save,key,variant,result);
      }
    }
    if(request.type==='mega-queue-start'&&!job&&queueTimer===null){
      const save=read(),targets=parseTargets(request.targets);
      if(save?.adv&&targets.length){
        queueTargets=targets;
        ourRaid=raidKeyOf(save.adv.zone)||'';
        setQueueOptions(request);
        queueRetry.clear();
        queueAccount=accountOf(save);
        saveMegaQueue();
        enteredBattle();
        nextScan=0;
        scheduleQueue();
        scanQueue();
      }
    }
    if(request.type==='mega-queue-edit'&&queueTimer!==null){
      if(spotCycle){
        spotCycle.giant=request.queueSort?.giant===true;
        saveMegaQueue();
        giantEnabled=spotCycle.giant;
        if(spotCycle.giant&&job?.cycle&&job.mode==='wild'){
          finishCycleSegment('已切换为巨人洞窟补足 15 场冷却');
        }
        nextScan=0;
        scanQueue();
      }else{
        const wasGuest=isInterleaveGuest(job);
        const prevHome=interleave?.home;
        queueTargets=parseTargets(request.targets);
        setQueueOptions(request);
        if(wasGuest&&giantEnabled){
          const save=read();
          if(save?.adv&&!save.adv.zone){
            if(interleaveEnabled&&prevHome)giantSingle=prevHome;
            clearJob();
          }
        }
        if(job?.queued&&!isInterleaveGuest(job)&&!queueTargets.some(target=>targetId(target)===targetId(job)))clearJob();
        if(!queueTargets.length)stopQueue('队列已清空');
        else {saveMegaQueue();nextScan=nextReview=0;scanQueue();}
      }
    }
    return status();
  }
  /* ---------- 给任务优先级列表用的接口 ---------- */
  const hookPrefs={};
  const HOOK_KEYS=['megaBatchTargets','megaQueueSort','spiderLoopCustom','spiderLoopQuests'];
  chrome.storage.local.get(HOOK_KEYS).then(data=>Object.assign(hookPrefs,data)).catch(()=>{});
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local')for(const key of HOOK_KEYS)if(changes[key])hookPrefs[key]=changes[key].newValue;
  });
  // 打完手上这一场再停。一直等不到空档时，只要这一场丢了也不亏就停
  function pauseAfterBattle(running,halt){
    if(!running())return Promise.resolve();
    const since=Date.now();
    let exit=null;
    pausing=true;
    return new Promise(resolve=>{
      const check=()=>{
        const save=readNow(),zone=save?.adv?.zone;
        // 限时 Mega 战还在场上：打完这一场，先退出来再让开。不退的话，别的任务都被「特殊战斗」挡着，谁也开不了
        if(running()&&job?.mode==='raid'&&zone&&raidKeyOf(zone)===job.key&&Date.now()-since<75000){
          if(!exit&&(save.adv.battle||save.adv.pending)&&Date.now()-since<60000)return void setTimeout(check,200);
          exit||=completedExit(zone,'先让别的任务');
          if(!exitCompletedZone(save,Date.now(),exit))return void setTimeout(check,200);
        }
        const live=save&&liveWildRoute(save);
        const free=!live||!live.battle&&!live.pending||Date.now()-since>15000&&askPredict(save,'route')?.leave;
        if(!free&&running())return void setTimeout(check,200);
        pausing=false;
        if(running())halt();
        resolve();
      };
      check();
    });
  }
  // 玩家单独点的那一颗（或地点循环）。让开以后照原样接着刷；清单不用记，用现在勾选的
  let megaAsk=null,megaGotAt=0;
  function askOf(request,had){
    const save=read();
    return request.type==='mega-queue-start'||!save?.adv?null:{request:{...request,byQueue:true},normal:had?.normal??R.found(save,request.key,false),shiny:had?.shiny??R.found(save,request.key,true)};
  }
  // 单独点的那一颗现在怎样。拿到了就算做完，停几秒再回到勾选的清单
  function askedState(save){
    if(megaGotAt&&Date.now()-megaGotAt<6000)return {done:true,note:'拿到了'};
    if(!megaAsk||queueTimer!==null)return null;
    const {request:{type,key,variant},normal,shiny}=megaAsk;
    if(type!=='mega-start')return {ready:true,note:message};
    const gotNormal=R.found(save,key,false)>normal,gotShiny=R.found(save,key,true)>shiny;
    if(variant==='normal'?gotNormal:variant==='shiny'?gotShiny:gotNormal||gotShiny){megaAsk=null;megaGotAt=Date.now();return {done:true,note:'拿到了'};}
    if(job)return {ready:true,note:message};
    const result=check(save,key,Date.now(),environment(),['normal','shiny'].includes(variant)?variant:null);
    return {ready:!!result.ready,note:names.get(key)+(result.ready?'':'：'+(result.reason||'现在刷不了'))};
  }
  function hook(name,{running,look,start:begin,halt}){
    // 没开始成功要说出来，战斗任务好换下一项
    const start=async()=>{
      const reply=await begin();
      return running()?reply:{error:reply?.error||reply?.execution?.message||reply?.message||'现在开始不了'};
    };
    return {
      name,start,resume:start,
      pause:()=>pauseAfterBattle(running,halt),
      state(){
        const save=read();
        if(!save?.adv||!gameLoaded())return {ready:false,running:running(),done:false,note:'等待游戏载入'};
        return {ready:false,done:false,note:'',...look(save),running:running()};
      }
    };
  }
  const loopHook=(name,mode,look,request)=>hook(name,{
    running:()=>loopRun?.mode===mode,look:save=>loopRun?.mode===mode?{...look(save),note:loopExecution.message}:look(save),
    start:()=>handle({...request?.(),type:'mega-loop-start',mode,byQueue:true}),halt:()=>stopLoopRun('已暂停，先做别的任务。')
  });
  Object.assign(globalThis.SpiderTaskHooks||={},{
    mega:hook('Mega 石',{
      running:()=>queueTimer!==null||!!job,
      look(save){
        const asked=askedState(save);
        if(asked)return asked;
        const list=queueTimer!==null?queueTargets:parseTargets(hookPrefs.megaBatchTargets),left=list.filter(target=>missing(save,target));
        if(!left.length)return {done:true,note:list.length?'勾选的石头都到手了':'没有勾选石头'};
        const ready=gate(save)&&!!chooseTarget(save,Date.now(),{targets:left});
        return {ready,waiting:queueTimer!==null&&!job&&!ready,note:!ready&&pausedNote(save,left)||(queueTimer!==null||job?message:'还差 '+left.length+' 颗'+(ready?'':'，现在的天气或时段刷不了'))};
      },
      start:()=>megaAsk?handle(megaAsk.request):handle({byQueue:true,type:'mega-queue-start',targets:hookPrefs.megaBatchTargets,queueSort:hookPrefs.megaQueueSort,weatherFirst:hookPrefs.megaQueueSort?.weather===true}),
      halt:()=>stopQueue('已暂停，先做别的任务')
    }),
    loop:loopHook('定点循环','custom',save=>{
      const last=hookPrefs.spiderLoopCustom;
      if(!last)return {done:true,note:'还没选要刷的地方'};
      const shut=!last.first&&!last.whole&&shutGrass(save,last),waiting=loopRun?.mode==='custom'&&!!loopRun.waiting;
      return {ready:Number(last.chapter)<=Number(save.adv.unlocked)&&!shut,waiting,note:shut?'要等'+shut.when+'（'+clockOf(shut.next)+'）才有'+D.placeName(last.stepName):last.label||''};
    },()=>hookPrefs.spiderLoopCustom),
    quest:loopHook('任务道具','quest',save=>{
      const keys=hookPrefs.spiderLoopQuests||[],left=questLeft(save,{items:keys});
      if(!left.length)return {done:true,note:keys.length?'勾选的道具都齐了':'没有勾选道具'};
      const {state,note}=predictState(save),paused=state==='lost'?()=>true:route=>route.wild&&note;
      const routes=planQuestRoutes(save,left).filter(route=>route.unlocked),now=routes.filter(route=>!route.wait&&!paused(route));
      return {ready:!!now.length,waiting:loopRun?.mode==='quest'&&!now.length,note:now.length?'还差 '+left.length+' 样':routes.some(paused)?note:'现在的天气、时段或前置条件不够'};
    },()=>({keys:hookPrefs.spiderLoopQuests})),
    rotom:loopHook('洛托姆','rotom',save=>{
      const left=rotomSnapshot(save).filter(item=>!item.done);
      const lost=predictState(save).state==='lost';
      return {done:!left.length,ready:!lost&&left.some(item=>item.ready),note:lost?PREDICT_NOTES.lost:left.length?'还差 '+left.length+' 只'+(left.some(item=>item.ready)?'':[soonestRotom(left)].filter(Boolean).map(text=>'，'+text).join('')):'都抓齐了'};
    })
  });
  // 单独点的那一颗：几件一起排着时，刷新后也要接得回来
  Object.assign(globalThis.SpiderTaskHooks.mega,{ask:()=>megaAsk,askBack(ask){if(!megaAsk&&ask?.request)megaAsk=ask;}});
  // 标题页还开着时，页面上的按钮都没有反应
  const onTitle=()=>!!document.querySelector('.ti-go,.title-fx');
  let titleGone=0;
  function gameEntered(){
    if(onTitle()){titleGone=0;return false;}
    titleGone||=Date.now();
    return Date.now()-titleGone>=2500;
  }
  let resumeWait=false;
  async function resumeMega(){
    resumeWait=false;
    const saved=loadResume(MEGA_RESUME_KEY);
    if(!resumes()||!saved||job||queueTimer!==null)return;
    const save=read();
    if(!save?.adv||save.trainer?.id==null||!gameLoaded()||document.hidden||!gameEntered()){
      setTimeout(resumeMega,1000);
      return;
    }
    if(saved.account!==accountOf(save)){
      saveResume(MEGA_RESUME_KEY,null);
      return;
    }
    const request=saved.request;
    if(request)megaAsk=askOf(request,saved);
    if(request?.type==='mega-start'){
      const {key,variant}=request;
      const gotNormal=R.found(save,key,false)>saved.normal;
      const gotShiny=R.found(save,key,true)>saved.shiny;
      const completed=variant==='normal'?gotNormal:variant==='shiny'?gotShiny:gotNormal||gotShiny;
      if(!names.has(key)||completed){
        saveResume(MEGA_RESUME_KEY,null);
        return;
      }
      const result=check(save,key,Date.now(),environment(),variant);
      if(result.ready)startJob(save,key,variant,result,false,null,false,false,true);
      if(!job){
        resumeWait=true;
        message='等着接着刷'+names.get(key)+(result.reason?' · '+result.reason:'')+(result.next?' · '+new Date(result.next).toLocaleString():'');
        setTimeout(resumeMega,2000);
      }
    }else if(['mega-queue-start','mega-spot-cycle'].includes(request?.type)){
      saveResume(MEGA_RESUME_KEY,null);
      handle(request);
    }
  }
  function rememberFarm(kind,run,execution){
    return saveResume(FARM_RESUME_PREFIX+kind,run?{run,execution}:null);
  }
  function prepareMineRecovery(){
    const keys=['candy','blocks','mine'];
    try{
      for(const kind of keys){
        const key=MINE_RESUME_PREFIX+kind;
        const record=JSON.parse(sessionStorage.getItem(key));
        if(!resumes()||(record&&!(record.savedAt>stopAllAt)))sessionStorage.removeItem(key);
      }
      window.postMessage({type:'spz-mine-resume-settings',enabled:resumes()},location.origin);
    }catch{}
  }
  function restoreFarmRuns(){
    const kinds=['slot','craft','sell','loop'];
    if(!resumes()){
      for(const kind of kinds)rememberFarm(kind,null);
      return;
    }
    const records=kinds.map(kind=>[kind,loadResume(FARM_RESUME_PREFIX+kind)]).filter(([,saved])=>saved?.run);
    if(!records.length)return;
    const save=read(),bundle=bundleSeen();
    if(!save?.adv||save.trainer?.id==null||!bundle||document.hidden||!gameEntered()){
      setTimeout(restoreFarmRuns,1000);
      return;
    }
    for(const [kind,{run,execution}] of records){
      if(run.account!==accountOf(save)){rememberFarm(kind,null);continue;}
      if((kind==='slot'&&slotRun)||(kind==='craft'&&craftRun)||(kind==='sell'&&sellRun)||(kind==='loop'&&loopRun))continue;
      if(kind!=='craft'&&(job||queueTimer!==null||slotRun||sellRun||loopRun)){
        setTimeout(restoreFarmRuns,1200);
        return;
      }
      run.bundle=bundle;
      run.repeats=0;
      run.restoring=true;
      if(kind==='slot'){
        run.idleDeadline=Date.now()+15000;
        run.multClicks=0;
        run.pending=null; // The saved spin sequence is the actual progress.
        slotRun=run;
        slotExecution={...execution,message:'刷新后已接续连转'};
        scheduleSlotStep();
      }else if(kind==='craft'){
        craftRun=run;
        craftExecution={...execution,message:'刷新后已接续合成'};
        scheduleCraftStep();
      }else if(kind==='sell'){
        const pending=run.pending;
        if(pending&&Math.floor(Number(save.items?.[pending.id])||0)>=pending.beforeHave)run.pending=null;
        sellRun=run;
        sellExecution={...execution,message:'刷新后已接续售卖'};
        scheduleSellStep();
      }else{
        loopRun=run;
        loopExecution={...execution,message:'刷新后已接续定点循环'};
        captureLoopLootBase(save);
        scheduleLoopStep();
      }
    }
  }
  function stopAllTasks(){
    const reason='已全任务中止';
    for(const kind of ['candy','blocks','mine']){
      try{sessionStorage.removeItem(MINE_RESUME_PREFIX+kind);}catch{}
    }
    stopQueue(reason);
    stopLoopRun(reason);
    stopCraftRun(reason);
    stopSellRun(reason);
    stopSlotRun(reason);
    globalThis.SpiderRoadStopAll?.();
    dropSweep('');
    void commitSweepRun(null);
    const stopRequests=[
      {type:'mega-candy-stop'},
      {type:'mega-pokeblock',options:{op:'feed-stop'}},
      {type:'mega-mine-calc-stop'}
    ];
    for(const request of stopRequests){
      Promise.resolve(window.MegaMineRequest?.(request,gameLoaded())).catch(()=>{});
    }
  }
  const resumeSettings=chrome.storage.local.get(['spiderRefreshResume','spiderStopAllTasksAt']).then(values=>{
    refreshResume=values.spiderRefreshResume===true;
    resumeConfigured=true;
    stopAllAt=Math.max(stopAllAt,Number(values.spiderStopAllTasksAt)||0);
    prepareMineRecovery();
    void settleSweepTeam();
    void settleFarmTeam();
    setTimeout(restoreFarmRuns,0);
    if(resumes()&&loadResume(MEGA_RESUME_KEY))setTimeout(resumeMega,0);
    else if(!resumes()){
      saveResume(MEGA_RESUME_KEY,null);
      saveResume(LEGACY_SWEEP_KEY,null);
    }
  }).catch(()=>{resumeConfigured=true;teamPending=false;});
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='local')return;
    if(changes.spiderRefreshResume)refreshResume=changes.spiderRefreshResume.newValue===true;
    if(changes.spiderStopAllTasksAt){
      stopAllAt=Number(changes.spiderStopAllTasksAt.newValue)||0;
      if(stopAllAt)stopAllTasks();
    }
  });
  window.SpiderSweepPending=async()=>{
    await resumeSettings;
    if(!resumes()){await loadSweepRun();return false;}
    while(!await loadSweepRun())await new Promise(resolve=>setTimeout(resolve,1500));
    return !!sweepRun;
  };
  const trackedHandle=SpiderLog.track(handle);
  // 还剩几场每打一场就变，不记，免得把前面的记录挤掉
  SpiderLog.watch(()=>({mega:message.replace(/^还有 \d+ 场遇到 · /,''),casino:slotExecution.message,craft:craftExecution.message,sell:sellExecution.message,[({quest:'quest',rotom:'rotom'})[loopExecution.mode]||'loop']:loopExecution.message}));
  window.MegaFarmHandle=trackedHandle;
  chrome.runtime.onMessage.addListener((request,sender,reply)=>{
    if(sender.id!==chrome.runtime.id)return;
    const result=trackedHandle(request);
    if(result?.then){
      result.then(reply,()=>reply({error:'本地读取失败，请重试。'}));
      return true;
    }
    reply(result);
  });
})();





