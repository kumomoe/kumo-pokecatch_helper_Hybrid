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
    let megaReason,casinoReason;
    try{megaReason=window.SpiderStaticMega.verify(source,D.candidates);}
    catch{megaReason='未能从游戏脚本读取 Mega 石静态规则表';}
    try{casinoReason=window.MegaCasino.verifyContent(source);}
    catch{casinoReason='未能从游戏脚本读取游戏城静态规则表';}
    return {bundle,modules:{mega:!megaReason,casino:!casinoReason},megaReason,casinoReason};
  }
  let job = null;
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
  let slotExecution = { running: false, mult: 0, done: 0, count: 0, message: '' };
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
  const acknowledgedRewards=new WeakSet();
  const captureContinueLabels=new Set(['continuer','continue','continuar','fortfahren','weiter','继续','繼續','계속','続ける','続行']);
  let autoConfirmReward=false;
  let autoOptimizeRaid=true;
  let autoEatBerry=false;
  let lastBerryCheckAt=0;
  let lastBerryTargetKey='';
  try{
    chrome.storage.local.get(['megaAutoEatBerry']).then(d=>{autoEatBerry=d?.megaAutoEatBerry===true;}).catch(()=>{});
    chrome.storage.onChanged.addListener((c,a)=>{if(a==='local'&&'megaAutoEatBerry' in c){autoEatBerry=c.megaAutoEatBerry.newValue===true;lastBerryCheckAt=0;}});
  }catch{}
  let preemptReturn=null;
  let preemptReturning=false;
  function jitter(ms,minRatio=0.85,maxRatio=1.4){
    const base=Math.max(0,Number(ms)||0);
    if(!base)return 0;
    const r=(Math.random()+Math.random())/2;
    return Math.round(base*(minRatio+(maxRatio-minRatio)*r));
  }
  function shinyCaptureConfirm(){
    // 刷取时会切到选图页，刚捕到的异色可能在那里弹出确认
    if(!on('adventure')&&!(on('map')&&(job||queueTimer!==null)))return null;
    const button=visible('#modal-root.open .dexcard-modal:has(.dc-head h2 .shiny-mk):has(.dc-hero.caught) .modal-actions > button.gold:only-child');
    return button&&captureContinueLabels.has(button.textContent.trim().toLowerCase())?button:null;
  }
  let skipLeagueGem=false;
  function rewardPending(){
    const skipGemBtn=skipLeagueGem?visible('#modal-root.open .lgp-modal .modal-actions > button.ghost, #modal-root.open .lgp-modal button.ghost'):null;
    if(skipGemBtn&&!acknowledgedRewards.has(skipGemBtn)&&gameLoaded()){
      acknowledgedRewards.add(skipGemBtn);
      setTimeout(()=>{
        if(skipLeagueGem&&skipGemBtn.isConnected&&gameLoaded())skipGemBtn.click();
      },jitter(350,0.8,1.3));
      return true;
    }
    const button=visible('#modal-root.open .gf-modal .modal-actions > button')||shinyCaptureConfirm();
    if(button&&autoConfirmReward&&!document.hidden&&!acknowledgedRewards.has(button)&&gameLoaded()){
      acknowledgedRewards.add(button);
      setTimeout(()=>{
        if(autoConfirmReward&&!document.hidden&&button.isConnected&&gameLoaded())button.click();
      },jitter(850,0.75,1.55));
      return true;
    }
    return !!button||!!visible('#modal-root.open .gf-modal');
  }
  function watchRewards(){
    const root=q('#modal-root');
    if(!root)return false;
    new MutationObserver(rewardPending).observe(root,{
      childList:true,subtree:true,attributes:true,attributeFilter:['class','disabled','hidden','style']
    });
    rewardPending();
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
  const MEGA_RESUME_KEY='spider-mega-resume';
  const LEGACY_SWEEP_KEY='spider-sweep-resume';
  const FARM_RESUME_PREFIX='spider-farm-resume:';
  const MINE_RESUME_PREFIX='spider-mine-resume:';
  let sweepRun=null;
  let sweepRunLoaded=false;
  let sweepStoreReady;
  let sweepWrites=Promise.resolve();
  let sweepLease=null;
  let sweepAccount=null;
  let refreshResume=false;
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
        if(response.run?.savedAt<=stopAllAt||sweepRun?.savedAt<=stopAllAt||(!refreshResume&&sweepRun)){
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
  async function sweepResume(request){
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
      run={account,plan:request.plan,done:[]};
    }else if(request.op==='claim'){
      if(!refreshResume||!run||sweepLease)return {ready:true,plan:null};
    }else if(request.op==='state'){
      return {ready:true,plan:refreshResume?run?.plan:null,pending:refreshResume&&!!run};
    }else{
      if(!sweepLease||request.lease!==sweepLease)return {error:'原扫荡页面已刷新'};
      if(request.op==='stop'){
        return {ok:await commitSweepRun(null)};
      }
      if(request.op==='finish'){
        sweepLease=null;
        return {ok:await commitSweepRun(null)};
      }
      if(request.op==='release'){
        sweepLease=null;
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
    return M.decide(save,key,now,env,variant,{skipFixed:cycle||queued&&variant==='shiny',autoSpotTeam:queued,cycleSpot:cycle});
  }
  function queueNextVariant(save,key,now,decision,prediction){
    return decision.mode==='fixed'?'normal':M.nextVariant(save,key,prediction,now,{story:false});
  }
  function status(includeOverview=false){
    const save=read(),now=Date.now(),env=environment();
    const bundle=bundleSeen();
    const compatible=gameLoaded(bundle);
    return {
      build:compatible,actualBuild:bundle,unadapted:compatible&&bundle!==R.build,connected:!!save?.adv,gate:gate(save),message,job:job?.key||'',jobVariant:job?.variant||'',turns,
      queue:{running:queueTimer!==null,mode:spotCycle?'spot':'normal',targets:queueTargets,remaining:queueTargets.filter(target=>missing(save,target)).length},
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
    clearJob();
    message=reason;
  }
  function stopQueue(reason){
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
    consecutive=stage===lastStage?consecutive+1:0;
    lastStage=stage;
    if(consecutive>=3){
      stop('界面没有响应：'+stage);
      return false;
    }
    wait(stage,delay);
    element.click();
    return true;
  }
  const mapEntry=()=>tab('map')||visible('#side-chapter,#chapter-btn');
  function openMap(stage,delay){
    return on('map')||click(mapEntry(),stage,delay);
  }
  function goMap(){
    if(on('map'))return true;
    if(!click(mapEntry(),'打开进度地图'))stop('地图入口未出现');
    return false;
  }
  // 战斗不锁定在战斗页：每次进入路线后切回选图页一次，战斗由游戏照常推进，只是不播放动画。
  // 玩家自己点开别的页面时不会被拉走。
  // 游戏按最近在战斗页看到的平均步时推进后台战斗，开场动画最慢，看多了后台也会变慢，所以进入后马上切走。
  const battleView={park:false,hold:false,spot:'',since:0,timer:null};
  function enteredBattle(){
    battleView.park=true;
    battleView.hold=false;
    clearTimeout(battleView.timer);
    battleView.timer=setTimeout(()=>{
      const save=(job||queueTimer!==null)&&!document.hidden&&read();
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
    const button=mapEntry();
    if(!button)return false;
    battleView.hold=false;
    battleView.spot='';
    // 已经进到战斗页，说明上一次进入或重开有响应，连续点击计数重新开始
    lastStage='';
    button.click();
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
    // 离开战斗页后路线停住不动，回去处理完再切走
    // 电脑版没有「冒险」标签，从左上角的章节卡片回去
    const button=now-battleView.since>=(needsBattlePage(live)?6000:12000)&&(tab('adventure')||visible('#side-chapter'));
    if(!button)return false;
    battleView.park=battleView.hold=true;
    battleView.spot='';
    cooldown=now+jitter(500);
    button.click();
    return true;
  }
  function selectChapter(chapter){
    if(!goMap())return false;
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
  function retryChapter(chapter,routeRestart){
    if(!selectChapter(chapter))return false;
    const chapterTab=visible('.mp-det [data-ch-tab="chapter"]:not(.on)');
    if(chapterTab){click(chapterTab,'切换回普通章节',600);return false;}
    const restart=visible('.mp-restart[data-restart="'+chapter.i+'"]');
    const enter=visible('.mp-go[data-go="'+chapter.i+'"]');
    if(routeRestart&&restart){
      if(!click(restart,'重开目标章节',1500))return false;
      enteredBattle();
      turns++;
      return true;
    }
    if(enter&&!routeRestart){
      if(!click(enter,'进入目标章节',1200))return false;
      enteredBattle();
      return true;
    }
    stop(routeRestart?'当前地图未提供本章重新挑战按钮':'当前地图未提供进入按钮');
    return false;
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
      if(!click(tab('team'),'打开队伍和仓库',450))stop('找不到队伍和仓库入口');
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
  function hasOpeningTarget(adv){
    const first=adv.nodes?.[0];
    return job.mode==='wild'&&adv.chapter===job.target.i&&first?.type==='wild'&&first.name===job.target.n;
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
  function finishCycleSegment(label){
    clearJob();
    nextScan=Date.now();
    message=label;
  }
  function cycleRoute(decision,index,last,gemIndex){
    if(job.mode==='wild'){
      if(index<=last)return false;
      if(openMap('补战路段结算，准备重开'))job.restart=true;
      return true;
    }
    if(decision.prediction?.left===0){
      if(gemIndex>=index)return false;
      stop('未在本轮路线看到待领取的地点进化石');
      return true;
    }
    stop('本轮未计入地点判定 · 等待重新尝试');
    return true;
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
  function battleJob(save,decision){
    const chapter=D.chapters[job.target.i];
    const raid=job.mode==='raid';
    const zone=9000000+R.ids[job.key];
    if(raid&&save.adv.zone?.mch===job.key){
      job.teamOptimized=false;
      lastStage='';
      message='目标 Mega 战中';
      turns=Math.max(0,Number(save.mega?.r?.[job.key]||0)-job.startAttempts);
      if(!followBattle(save)&&!save.adv.battle)clickAdvance();
      return;
    }
    const rolledHere=job.cycle&&job.mode==='spot'&&save.adv.chapter===chapter.i&&spotAttempts(save,job.key)>job.spotStart;
    if(rolledHere&&decision.prediction?.left!==0){
      const live=liveWildRoute(save);
      if(!blockingBattle(live)&&!live.pending&&!visible('.dexcard-modal,dialog[open]')){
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
    const adv=job.mode==='wild'?liveWildRoute(save):save.adv;
    if(adv.chapter!==chapter.i||adv.zone||adv.league||adv.tower){
      retryChapter(chapter,false);
      return;
    }
    if(followBattle(save))return;
    const nodes=adv.nodes;
    if(!Array.isArray(nodes)||!nodes.length){wait('等待目标路线加载');return;}
    const index=Number(adv.node)||0;
    const place=job.target.n;
    const targetIndices=nodes.flatMap((node,i)=>node.name===place&&node.type==='wild'?[i]:[]);
    const gemIndex=nodes.findIndex(node=>node.find?.gem===job.key);
    const guest=isInterleaveGuest(job);
    const last=!guest&&!job.cycle&&hasOpeningTarget(adv)?0:Math.max(-1,...targetIndices,gemIndex);
    if(last<0&&job.mode==='wild'){stop('当前章节未识别到对应的野怪节点');return;}
    const pastTarget=index>last||index>=nodes.length;
    if(!job.cycle&&job.mode==='spot'&&job.queued&&decision.prediction?.cool>0&&Number(save.mega?.q?.[job.key])>0
      &&decision.prediction.left!==0&&(gemIndex<0||gemIndex<index)&&leaveRolledSpot(save))return;
    if((pastTarget?blockingBattle(adv):adv.battle)||adv.pending||visible('.dexcard-modal')){
      if(job.mode==='wild'&&pastTarget)message='已离开 '+place+' · 等待结算后重开';
      return;
    }
    if(job.mode==='wild'&&pastTarget){
      job.restart=true;
      // 已经在选图页时直接重开，不多等一轮，免得又遇到下一只
      if(goMap()&&retryChapter(chapter,true))job.restart=false;
      return;
    }
    if(job.cycle){
      if(cycleRoute(decision,index,last,gemIndex))return;
      if(job.cycleNode!==index){job.cycleNode=index;lastStage='';}
      clickAdvance(job.mode==='spot'?'地点循环 · '+place:'补足地点冷却 · '+place);
      return;
    }
    if(job.mode==='spot'&&decision.prediction?.left===0){
      if(gemIndex>=index){
        message='地点进化石已生成 · 前往拾取（节点 '+(gemIndex+1)+'）';
        clickAdvance();
        return;
      }
      openMap('未在当前剩余路线看到待拾取进化石，重开目标章节',350);
      job.restart=true;
      return;
    }
    if(job.mode==='spot'&&decision.prediction?.cool>0){
      message='累计定点冷却所需战斗 · 剩 '+decision.prediction.cool+' 场';
      if(index<nodes.length){clickAdvance();return;}
    }
    if(index>last||index>=nodes.length){
      if(interleave?.guest&&targetId(interleave.guest)===targetId(job)&&!(M.predict(save,interleave.home.key)?.cool>0)){
        interleave.guest=null;
        clearJob();
        nextScan=Date.now();
        message='定点冷却已满 · 本轮目标草丛结算完成';
        return;
      }
      if(interleaveCycle?.guest&&targetId(interleaveCycle.guest)===targetId(job)
        &&!queuedSpotChoices(save,Date.now()).coolingSpots.length){
        interleaveCycle.guest=null;
        interleaveCycle.phase='roll';
        interleaveCycle.rolled.clear();
        clearJob();
        nextScan=Date.now();
        message='全员定点冷却已满 · 本轮目标草丛结算完成';
        return;
      }
      openMap('目标路段结算，准备重开',350);
      job.restart=true;
      return;
    }
    if(job.mode==='wild'&&autoEatBerry&&typeof window.MegaMineRequest==='function'){
      const nowMs=Date.now();
      const switched=lastBerryTargetKey!==job.key;
      if(switched||nowMs-lastBerryCheckAt>20000){
        lastBerryTargetKey=job.key;
        lastBerryCheckAt=nowMs;
        const wildRule=D.wild.find(r=>Array.isArray(r.gem)?r.gem.includes(job.key):r.gem===job.key);
        if(wildRule?.fam?.length){
          void window.MegaMineRequest({type:'mega-eat-berry',options:{fam:wildRule.fam}},true).catch(()=>{});
        }
      }
    }
    lastStage='';
    message='刷取 '+place+' · 本轮目标节点 '+(last+1);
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
        goMap();
        return;
      }
    }
    clickAdvance();
  }
  function stockJob(save,decision){
    if(job.mode==='geode'){
      if(!decision.ready)return stop('至尊晶洞已用完，未获得所选石头');
      if(!on('underground')){click(tab('underground'),'前往地下通道');return;}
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
      if(!on('pension')){click(tab('pension'),'前往培育屋');return;}
      if(visible('.dexcard-modal')){
        const close=visible('.dexcard-modal .dc-x,.dexcard-modal button[data-close]');
        if(close)click(close,'关闭孵化结果');
        else wait('等待孵化结果关闭');
        return;
      }
      const egg=[...document.querySelectorAll('.pen-egg.ready[data-egg]:not(.hatching)')]
        .find(el=>el.dataset.egg===decision.egg);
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
  function completeJob(save,summary){
    if(job.queued&&!spotCycle&&job.variant){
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
    if(job.queued&&queueTargets.some(target=>missing(save,target)))stop(summary,true);
    else if(job.queued)stopQueue(summary+' · 队列已完成');
    else stop(summary,true);
  }
  function raidKeyOf(zone){
    if(!zone)return null;
    return zone.mch||Object.keys(R.ids).find(key=>9000000+R.ids[key]===Number(zone.id))||null;
  }
  function completedExit(zone,summary){
    return {id:zone.id,mch:raidKeyOf(zone),summary,next:0,stage:'',repeats:0,actions:0};
  }
  function exitCompletedZone(save,now,exit){
    const zone=save.adv.zone;
    if(!zone||zone.id!==exit.id||raidKeyOf(zone)!==exit.mch)return true;
    if(now<exit.next)return false;
    if(rewardPending()){
      message=exit.summary+' · 等待奖励确认';
      return false;
    }
    let control,stage,go;
    if(!on('map')){
      control=tab('map')||visible('#side-chapter,#chapter-btn');
      stage='打开进度页';
    }else{
      go=visible('.mp-go[data-go="'+exitChapter.i+'"]');
      const row=visible('.mp-row[data-ch="'+exitChapter.i+'"]');
      const chapterTab=row?.classList.contains('sel')&&visible('.mp-det [data-ch-tab="chapter"]:not(.on)');
      control=go||chapterTab||row||visible('.rg[data-rg="'+exitChapter.r+'"]');
      stage=go?'进入关都第 1 章':chapterTab?'切到普通章节':row?'打开关都第 1 章':'选择关都';
    }
    if(exit.stage!==stage){exit.stage=stage;exit.repeats=0;}
    if(!control||exit.repeats>=3||exit.actions>=12){
      message=exit.summary+' · 请在进度页进入关都第 1 章';
      return false;
    }
    exit.repeats++;
    exit.actions++;
    exit.next=now+700;
    message=exit.summary+' · '+stage;
    if(go)enteredBattle();
    control.click();
    return false;
  }
  function tick(){
    if(!job)return;
    if(document.hidden){message='页面在后台，等待可见';return;}
    wakeGame();
    const now=Date.now(),save=read();
    if(!save?.adv||!gameLoaded()||(!gate(save)&&job.mode!=='fixed'))return stop('存档或游戏尚未载入');
    if(job.queued&&accountOf(save)!==queueAccount)return stopQueue('存档已切换，队列停止');
    if(rewardPending()){message='等待获得确认';return;}
    const group=activeGroupBattle(save.adv);
    if(job.groupReleased!==group)job.groupReleased=null;
    if(job.exit){
      if(exitCompletedZone(save,now,job.exit))completeJob(save,job.exit.summary);
      return;
    }
    const normal=R.found(save,job.key,false),shiny=R.found(save,job.key,true);
    const gotNormal=normal>job.normal,gotShiny=shiny>job.shiny;
    if(job.variant==='shiny'?gotShiny:job.variant==='normal'?gotNormal:gotNormal||gotShiny){
      const obtained='已取得'+variantName(job.variant||(gotShiny?'shiny':'normal'))+' '+names.get(job.key);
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
    try{
      const priority=effectivePriority(job.priority);
      const pickingUpSpot=job.mode==='spot'&&M.predict(save,job.key)?.left===0;
      if(job.queued&&!job.cycle&&!pickingUpSpot&&now>=nextReview&&priority>0&&!save.adv.zone){
        nextReview=now+jitter(3500,0.8,1.45);
        const inFiller=isInterleaveGuest(job)||(giantEnabled&&(giantCooldown||giantSingle))||(cycleInterleaveEnabled&&interleaveCycle);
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
      if(cycleLive&&!blockingBattle(cycleLive)&&!cycleLive.pending&&!save.adv.zone&&!visible('.dexcard-modal,dialog[open]')){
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
        if(job.fixedRestart&&on('map')){
          retryChapter(D.chapters[job.target.i],true);
          if(lastStage==='重开目标章节')job.fixedRestart=false;
        }else fixedJob(save);
        return;
      }
      const decision=check(save,job.key,now,environment(),job.variant,{queued:job.queued,cycle:job.cycle});
      decision.prediction=M.predict(save,job.key);
      const rolledHere=job.cycle&&job.mode==='spot'&&job.target.i===save.adv.chapter&&spotAttempts(save,job.key)>job.spotStart;
      if(job.queued&&job.mode==='raid'&&!decision.ready&&save.adv.zone?.mch===job.key&&!save.adv.battle&&!save.adv.pending){
        job.exit=completedExit(save.adv.zone,'限时 Mega 已结束 · 退出团本');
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
      restorePcSearch(job);
      if(job.mode==='wild'||job.mode==='spot'){
        if(decision.ready&&(decision.target.i!==job.target.i||decision.target.n!==job.target.n)&&!(job.restart&&on('map'))&&!save.adv.battle){
          job.target=decision.target;
          job.priority=M.queuePriority(job.key,decision);
          job.restart=false;
        }
        if(job.mode==='spot'&&decision.ready&&!rolledHere&&decision.prediction?.left!==0){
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
          const adv=save.adv;
          const openingUnused=hasOpeningTarget(adv)&&Number(adv.node||0)===0;
          if(openingUnused&&!adv.league&&!adv.tower){
            job.freshRoute=false;
          }else{
            if(retryChapter(D.chapters[job.target.i],adv.chapter===job.target.i&&!openingUnused))job.freshRoute=false;
            return;
          }
        }
        if(job.restart&&on('map')&&decision.ready){
          const chapter=D.chapters[job.target.i];
          const openingUnused=hasOpeningTarget(save.adv)&&Number(save.adv.node||0)===0;
          if(retryChapter(chapter,!openingUnused))job.restart=false;
          return;
        }
      }
      if(['wild','spot','raid'].includes(job.mode))battleJob(save,decision);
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
    job={key,variant,queued,groupReleased:releasedGroup,freshRoute,cycle,spotStart:cycle?spotAttempts(save,key):0,mode:result.mode,priority:M.queuePriority(key,result),target:result.target,normal:R.found(save,key,false),
      shiny:R.found(save,key,true),weeklyId:environment().weekly,startAttempts:Number(save.mega?.r?.[key]||0)};
    if(!queued)saveResume(MEGA_RESUME_KEY,{account:accountOf(save),normal:job.normal,shiny:job.shiny,request:{type:'mega-start',key,variant}});
    if(!queued)enteredBattle();
    lastStage='';
    cooldown=turns=consecutive=0;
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
  function chooseTarget(save,now,{limit=3,current=null,after=null,only=null,wildOnly=false,skipSpots=false,skipCoolingSpots=false}={}){
    const env=environment();
    const compatible=gameLoaded();
    const ordered=R.orderQueue(queueTargets,queueSort,({key,variant})=>{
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
      if(best&&priority===best.priority){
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
    if(visible('dialog[open]'))return;
    const index=Number(adv.node||0);
    const hasRoad=adv.chapter===giantChapter.i&&Array.isArray(adv.nodes)&&index<adv.nodes.length;
    const stage=name+' · 还差 '+cool+' 场';
    if(hasRoad&&adv.battle||adv.pending||visible('.dexcard-modal')){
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
      // 打开地图、选章节不影响战斗，可以先做；最后一步进入要等当前野外战斗打完，免得丢下正在遇到的宝可梦。
      const enter=visible('.mp-go[data-go="'+giantChapter.i+'"],.mp-restart[data-restart="'+giantChapter.i+'"]');
      if(on('map')&&enter&&blockingBattle(adv)){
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
    if(queueTimer===null||job||Date.now()<nextScan)return;
    if(document.hidden){message='队列等待游戏标签页可见';return;}
    const now=Date.now(),save=read();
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
    if(save.adv.zone||save.adv.event||save.adv.league||save.adv.tower||visible('.dexcard-modal,dialog[open]')){
      if(remaining.length&&save.adv.zone&&!raidKeyOf(save.adv.zone)&&!save.adv.event&&!save.adv.league&&!save.adv.tower&&!visible('.dexcard-modal,dialog[open]')){
        const urgent=chooseTarget(save,now,{limit:1,skipSpots:true});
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
      message='队列等待游戏结算';nextScan=now+jitter(1500);return;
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
    waitOffBattle(save,'等待可刷条件或下一颗版本匹配 · 随机间隔复查');
  }
  function stopSlotRun(msg){
    rememberFarm('slot',null);
    slotRun=null;
    clearTimeout(slotTimer);
    slotTimer=null;
    slotExecution={...slotExecution,running:false,message:msg||''};
    return slotExecution;
  }
  function scheduleSlotStep(){
    clearTimeout(slotTimer);
    if(!slotRun){slotTimer=null;return;}
    rememberFarm('slot',slotRun,slotExecution);
    slotTimer=setTimeout(()=>{
      if(!slotRun)return;
      runSlotStep();
      if(slotRun)scheduleSlotStep();
    },jitter(340,0.8,1.5));
  }
  function slotControls(){
    const screen=q('#screen-casino.active[data-tab="slots"]');
    const mult=screen?.querySelector('.cs-slots .cs-mult');
    const start=screen?.querySelector('.cs-slots .cs-start');
    const auto=screen?.querySelector('.cs-slots .cs-auto');
    return {mult,start,auto,open:!!mult?.getClientRects().length&&!!start?.getClientRects().length};
  }
  function runSlotStep(){
    if(!slotRun)return;
    const run=slotRun, save=read();
    if(document.hidden||!save?.adv||accountOf(save)!==run.account||bundleSeen()!==run.bundle||job||queueTimer!==null){
      stopSlotRun('游戏页面或任务状态已改变，自动连转已停止。');
      return;
    }
    const {mult,start,auto,open}=slotControls();
    if(run.restoring&&!open){
      const button=on('casino')?visible('#screen-casino [data-cs-tab="slots"]'):tab('casino');
      if(button)button.click();
      if(Date.now()>run.idleDeadline)stopSlotRun('刷新后找不到老虎机页面。');
      return;
    }
    run.restoring=false;
    if(!open||!auto||auto.getAttribute('aria-pressed')==='true'||q('#modal-root.open')){
      stopSlotRun('老虎机页面已切换或游戏内有弹窗/自动转，已停止。');
      return;
    }
    const sequence=window.MegaCasino.seqOf(save,run.mult);
    const actualDone=Math.min(run.count,Math.max(0,sequence-run.startSeq));
    if(actualDone!==slotExecution.done){
      slotExecution.done=actualDone;
      slotExecution.message='锁定执行 ×'+run.mult+'（'+slotExecution.done+'/'+run.count+' 转）';
    }
    if(run.pending){
      if(sequence<=run.pending.seq){
        if(Date.now()>run.pending.deadline)stopSlotRun('未检测到本转结算，自动连转已停止。');
        return;
      }
      run.pending=null;
      run.idleDeadline=Date.now()+15000;
    }
    if((mult.disabled||start.disabled)&&Date.now()>run.idleDeadline){
      stopSlotRun('老虎机未恢复可点击，自动连转已停止。');
      return;
    }
    if(slotExecution.done>=run.count){
      if(!mult.disabled)stopSlotRun('已完成 ×'+run.mult+' · '+run.count+' 转。');
      return;
    }
    if(run.pending||mult.disabled||start.disabled)return;
    if(Number(save.money)<run.unit){
      stopSlotRun('余额不足，自动连转已停止。');
      return;
    }
    const selected=/^×\s*(\d+)$/.exec(mult.textContent.trim());
    if(!selected){
      stopSlotRun('无法识别游戏内当前倍率。');
      return;
    }
    if(Number(selected[1])!==run.mult){
      if(++run.multClicks>8){
        stopSlotRun('未能切换到 ×'+run.mult+' 倍率。');
        return;
      }
      mult.click();
      return;
    }
    run.multClicks=0;
    run.pending={seq:sequence,deadline:Date.now()+15000};
    if(rememberFarm('slot',run,slotExecution))start.click();
    else stopSlotRun('无法保存连转进度。');
  }
  function startSlotRun(request){
    if(slotRun)return slotExecution;
    const mult=Math.floor(Number(request.mult));
    const count=Math.floor(Number(request.count));
    if(!window.MegaCasino.MULTS.includes(mult)||!(count>=1&&count<=5000)){
      return stopSlotRun('无效的倍率或转数。');
    }
    const save=read(), bundle=bundleSeen();
    if(document.hidden||!save?.adv||!bundle||job||queueTimer!==null){
      return stopSlotRun('请先打开游戏并暂停其他自动任务。');
    }
    const {open,auto,mult:multBtn}=slotControls();
    if(!open||!auto||multBtn.disabled||auto.getAttribute('aria-pressed')==='true'){
      return stopSlotRun('请先打开游戏城的老虎机页面，等待当前转动结束。');
    }
    const unit=mult*window.MegaCasino.BASE_BET;
    if(Number(save.money)<unit){
      return stopSlotRun('余额不足，无法开始 ×'+mult+' 连转。');
    }
    const startSeq=window.MegaCasino.seqOf(save,mult);
    slotRun={mult,count,unit,startSeq,account:accountOf(save),bundle,pending:null,multClicks:0,idleDeadline:Date.now()+15000};
    slotExecution={running:true,mult,done:0,count,message:'锁定执行 ×'+mult+'（0/'+count+' 转）'};
    runSlotStep();
    if(slotRun)scheduleSlotStep();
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
    'rowap-berry':{name:'嘉珍果',price:3000,category:'树果'},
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
    const out=[];
    for(const [key,raw] of Object.entries(bag)){
      const have=Math.floor(Number(raw)||0);
      if(have<=0)continue;
      const meta=gemMeta(key);
      if(meta.tier!==0&&meta.tier!==1)continue;
      out.push({...meta,have,maxCraft:Math.floor(have/GEM_FUSE_COST)});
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
    craftTimer=setTimeout(()=>{
      if(!craftRun)return;
      runCraftStep();
      if(craftRun)scheduleCraftStep();
    },jitter(420,0.8,1.45));
  }
  function runCraftStep(){
    if(!craftRun)return;
    const run=craftRun, save=read();
    if(document.hidden||!save?.adv||accountOf(save)!==run.account||bundleSeen()!==run.bundle||job||queueTimer!==null||slotRun||sellRun){
      stopCraftRun('游戏页面或任务状态已改变，自动合成已停止。');
      return;
    }
    const bag=save.under?.gems||{};
    if(run.pending){
      const curHave=Math.floor(Number(bag[run.pending.key])||0);
      if(curHave>=run.pending.before){
        if(Date.now()>run.pending.deadline)stopCraftRun('等待合成结算超时，已停止。');
        return;
      }
      const used=Math.max(1,Math.floor((run.pending.before-curHave)/GEM_FUSE_COST));
      const item=run.items[run.index];
      if(item){
        item.done=Math.min(item.count,item.done+used);
        run.doneTotal=Math.min(run.totalTimes,run.doneTotal+used);
      }
      run.pending=null;
      run.repeats=0;
      craftExecution={running:true,done:run.doneTotal,total:run.totalTimes,message:`自动合成中（${run.doneTotal}/${run.totalTimes} 次）`};
    }
    while(run.index<run.items.length){
      const item=run.items[run.index];
      const have=Math.floor(Number(bag[item.key])||0);
      if(item.done>=item.count||have<GEM_FUSE_COST){run.index++;continue;}
      break;
    }
    if(run.index>=run.items.length){
      stopCraftRun(`合成完成：共合成 ${run.doneTotal} 颗高阶宝石。`);
      return;
    }
    const cur=run.items[run.index];
    const remaining=cur.count-cur.done;
    const have=Math.floor(Number(bag[cur.key])||0);
    const maxNow=Math.floor(have/GEM_FUSE_COST);
    if(maxNow<=0){run.index++;return;}
    const targetStep=Math.min(remaining,maxNow);
    const markStage=st=>{
      if(run.stage===st){if(++run.repeats>8){stopCraftRun('界面未响应：'+st);return false;}}
      else {run.stage=st;run.repeats=0;}
      return true;
    };
    // 合成确认窗口：v0.6.33 起是 .ug-make（打碎宝石也用它，确认按钮为 .danger），更早的版本是 .ug-fuse-conf
    const fuseConf=visible('#modal-root.open .ug-make')||visible('#modal-root.open .ug-fuse-conf');
    if(fuseConf){
      if(fuseConf.querySelector('.modal-actions button.danger')){stopCraftRun('当前打开的是打碎宝石窗口，自动合成已停止。');return;}
      const opts=[...fuseConf.querySelectorAll('.seg button[data-n]')].map(btn=>({btn,n:Number(btn.dataset.n)||0})).filter(x=>x.n>0).sort((a,b)=>b.n-a.n);
      const chosen=opts.find(x=>x.n<=targetStep)||opts[opts.length-1];
      if(chosen&&!chosen.btn.classList.contains('on')){
        if(!markStage('选择合成档位'))return;
        chosen.btn.click();
        return;
      }
      const go=fuseConf.querySelector('.modal-actions button.gold');
      if(!go){stopCraftRun('找不到合成确认按钮，已停止。');return;}
      // 合成动画播放期间按钮不可点，等窗口自己关闭
      if(go.disabled){markStage('等待合成动画结束');return;}
      if(!markStage('确认合成'))return;
      run.pending={key:cur.key,before:have,step:chosen?chosen.n:1,deadline:Date.now()+12000};
      if(rememberFarm('craft',run,craftExecution))go.click();
      else stopCraftRun('无法保存合成进度。');
      return;
    }
    const gemDlg=visible('#modal-root.open .ug-dlg');
    if(gemDlg){
      const fuseBtn=visible('#modal-root.open .ug-dlg .modal-actions button.gold');
      if(!fuseBtn){stopCraftRun('该宝石当前无法合成，已停止。');return;}
      if(!markStage('点击合成入口'))return;
      fuseBtn.click();
      return;
    }
    if(q('#modal-root.open')){
      stopCraftRun('游戏内存在其他弹窗，自动合成已停止。');
      return;
    }
    if(!on('underground')){
      const btn=tab('underground');
      if(!btn){stopCraftRun('找不到地下通道入口，已停止。');return;}
      if(!markStage('前往地下通道'))return;
      btn.click();
      return;
    }
    if(!q('#screen-underground.active [data-ug-tab="geo"].on')){
      const geoTab=visible('#screen-underground.active [data-ug-tab="geo"]');
      if(!geoTab){stopCraftRun('找不到晶洞与宝石页签，已停止。');return;}
      if(!markStage('打开宝石背包'))return;
      geoTab.click();
      return;
    }
    const cell=[...document.querySelectorAll('#screen-underground.active [data-ug-bag] .ug-gem')]
      .find(el=>el.dataset.tip?.slice(1)===cur.key&&el.getClientRects().length);
    if(!cell){stopCraftRun('宝石背包中未找到目标宝石：'+gemMeta(cur.key).name);return;}
    if(!markStage('打开宝石详情：'+cur.key))return;
    cell.scrollIntoView({block:'center'});
    cell.click();
  }
  function startCraftRun(request){
    if(craftRun)return craftStatus();
    const save=read(), bundle=bundleSeen();
    if(document.hidden||!save?.adv||!bundle||job||queueTimer!==null||slotRun||sellRun){
      return stopCraftRun('请先打开游戏并暂停其他自动任务。');
    }
    const bag=save.under?.gems||{};
    const items=[];
    for(const entry of (Array.isArray(request.items)?request.items:[])){
      const key=String(entry?.key||'');
      const meta=gemMeta(key);
      if(meta.tier!==0&&meta.tier!==1)continue;
      const max=Math.floor((Number(bag[key])||0)/GEM_FUSE_COST);
      const count=Math.min(max,Math.floor(Number(entry?.count)||0));
      if(count>0)items.push({key,count,done:0});
    }
    if(!items.length)return stopCraftRun('没有可合成的宝石（需至少 3 颗）。');
    const totalTimes=items.reduce((s,x)=>s+x.count,0);
    craftRun={items,index:0,doneTotal:0,totalTimes,account:accountOf(save),bundle,pending:null,stage:'',repeats:0};
    craftExecution={running:true,done:0,total:totalTimes,message:`自动合成中（0/${totalTimes} 次）`};
    runCraftStep();
    if(craftRun)scheduleCraftStep();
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
  function sellStatus(){
    if(!gameLoaded())return {error:'等待游戏载入后再使用自动售卖。',items:[],execution:sellExecution};
    const save=read();
    if(!save?.adv)return {error:'还没有读到本地游戏存档。',items:[],execution:sellExecution};
    return {items:listSellItems(save),execution:sellExecution};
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
    sellTimer=setTimeout(()=>{
      if(!sellRun)return;
      runSellStep();
      if(sellRun)scheduleSellStep();
    },jitter(420,0.8,1.45));
  }
  function runSellStep(){
    if(!sellRun)return;
    const run=sellRun, save=read();
    if(document.hidden||!save?.adv||accountOf(save)!==run.account||bundleSeen()!==run.bundle||job||queueTimer!==null||slotRun||craftRun){
      stopSellRun('游戏页面或任务状态已改变，自动售卖已停止。');
      return;
    }
    const bag=save.items||{};
    if(run.pending){
      const curHave=Math.floor(Number(bag[run.pending.id])||0);
      if(curHave>=run.pending.beforeHave){
        if(Date.now()>run.pending.deadline)stopSellRun('等待售卖结算超时，已停止。');
        return;
      }
      const gained=Math.max(0,(Number(save.money)||0)-run.pending.beforeMoney);
      run.earned+=gained;
      run.done++;
      run.index++;
      run.pending=null;
      run.repeats=0;
      sellExecution={running:true,done:run.done,total:run.items.length,earned:run.earned,message:`自动售卖中（${run.done}/${run.items.length} 项 · +${run.earned.toLocaleString('zh-CN')} ₽）`};
    }
    while(run.index<run.items.length){
      const cur=run.items[run.index];
      const have=Math.floor(Number(bag[cur.id])||0);
      if(have<=0){run.index++;continue;}
      break;
    }
    if(run.index>=run.items.length){
      stopSellRun(`售卖完成：共售出 ${run.done} 项道具，获得 +${run.earned.toLocaleString('zh-CN')} ₽。`);
      return;
    }
    const cur=run.items[run.index];
    const have=Math.floor(Number(bag[cur.id])||0);
    const targetQty=cur.mode==='all'?have:Math.max(1,Math.min(have,cur.qty));
    const markStage=st=>{
      if(run.stage===st){if(++run.repeats>8){stopSellRun('界面未响应：'+st);return false;}}
      else {run.stage=st;run.repeats=0;}
      return true;
    };
    if(q('#modal-root.open')){
      stopSellRun('游戏内存在弹窗，自动售卖已停止。');
      return;
    }
    if(!on('shop')){
      const btn=tab('shop');
      if(!btn){stopSellRun('找不到商店入口，已停止。');return;}
      if(!markStage('前往商店'))return;
      btn.click();
      return;
    }
    const sellTab=visible('#screen-shop.active [data-sh-mode="sell"]:not(.on)');
    if(sellTab){
      if(!markStage('切换到出售页'))return;
      sellTab.click();
      return;
    }
    const card=q('#screen-shop.active .sh-sell[data-id="'+CSS.escape(cur.id)+'"]');
    if(!card){
      run.index++;
      return;
    }
    card.scrollIntoView({block:'center'});
    const qtyInput=card.querySelector('.sh-qty');
    const allBtn=card.querySelector('.sh-all');
    const sellBtn=card.querySelector('.sell');
    if(!qtyInput||!sellBtn){stopSellRun('未识别到道具售卖控件，已停止。');return;}
    if(cur.mode==='all'&&Number(qtyInput.value)!==have&&allBtn){
      if(!markStage('设全部：'+cur.id))return;
      allBtn.click();
      return;
    }
    if(Number(qtyInput.value)!==targetQty){
      if(!markStage('设数量：'+cur.id))return;
      qtyInput.value=String(targetQty);
      qtyInput.dispatchEvent(new Event('input',{bubbles:true}));
      return;
    }
    if(!markStage('点击售卖：'+cur.id))return;
    run.pending={id:cur.id,beforeHave:have,beforeMoney:Number(save.money)||0,deadline:Date.now()+12000};
    if(rememberFarm('sell',run,sellExecution))sellBtn.click();
    else stopSellRun('无法保存售卖进度。');
  }
  function startSellRun(request){
    if(sellRun)return sellStatus();
    const save=read(), bundle=bundleSeen();
    if(document.hidden||!save?.adv||!bundle||job||queueTimer!==null||slotRun||craftRun||loopRun){
      return stopSellRun('请先打开游戏并暂停其他自动任务。');
    }
    const bag=save.items||{};
    const items=[];
    for(const entry of (Array.isArray(request.items)?request.items:[])){
      const id=String(entry?.id||'');
      const have=Math.floor(Number(bag[id])||0);
      if(have<=0)continue;
      const mode=entry?.mode==='all'?'all':'qty';
      const qty=mode==='all'?have:Math.max(1,Math.min(have,Math.floor(Number(entry?.qty)||1)));
      items.push({id,mode,qty});
    }
    if(!items.length)return stopSellRun('没有可售卖的已选道具。');
    sellRun={items,index:0,done:0,earned:0,account:accountOf(save),bundle,pending:null,stage:'',repeats:0};
    sellExecution={running:true,done:0,total:items.length,earned:0,message:`自动售卖中（0/${items.length} 项）`};
    runSellStep();
    if(sellRun)scheduleSellStep();
    return sellStatus();
  }
  const SPIRITOMB_GHOSTS=[92,93,94,200,429,302,353,354,355,356,477,292,425,426,478,479];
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
      note:'神奥·223/220号水路（需培育屋有空位）',
      routes:[{ch:59,stepName:'Chenal 223',zhCh:'冠军之路',zhStep:'223号水路'},{ch:58,stepName:'Chenal 220',zhCh:'灯塔徽章',zhStep:'220号水路'}],
      check:s=>{const hasEgg=!!(s.pension?.eggs||[]).some(e=>e.id===490);const caught=!!s.dex?.[490]?.caught;const have=(caught||hasEgg)?1:0;return {have,need:1,done:have>=1,prereqOk:true,prereqHint:''};}},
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
  function bestRouteForQuest(save,item){
    const unlocked=Number(save?.adv?.unlocked??-1);
    const chosen=item.routes.find(r=>r.ch<=unlocked)||item.routes[item.routes.length-1];
    const chObj=D.chapters[chosen.ch];
    const stepIndex=chObj?chObj.steps.findIndex(st=>st.n===chosen.stepName):0;
    return {...chosen,stepIndex:Math.max(0,stepIndex),unlocked:chosen.ch<=unlocked};
  }
  function questSnapshot(save){
    if(!save?.adv)return [];
    return QUEST_ITEMS.map(item=>{
      const st=item.check(save);
      const route=bestRouteForQuest(save,item);
      return {
        key:item.key,name:item.name,boss:item.boss,region:item.region,rate:item.rate,note:item.note,
        have:st.have,need:st.need,done:st.done,prereqOk:st.prereqOk,prereqHint:st.prereqHint,
        route
      };
    });
  }
  function planQuestRoutes(save,keys){
    const selected=QUEST_ITEMS.filter(item=>keys.includes(item.key)).filter(item=>!item.check(save).done);
    const byChapter=new Map();
    for(const item of selected){
      const route=bestRouteForQuest(save,item);
      if(!byChapter.has(route.ch)){
        byChapter.set(route.ch,{
          ch:route.ch,zhCh:route.zhCh,region:item.region,
          stepName:route.stepName,zhStep:route.zhStep,stepIndex:route.stepIndex,
          unlocked:route.unlocked,items:[item.key],itemNames:[item.name]
        });
      }else{
        const group=byChapter.get(route.ch);
        group.items.push(item.key);
        group.itemNames.push(item.name);
        if(route.stepIndex>group.stepIndex){
          group.stepIndex=route.stepIndex;
          group.stepName=route.stepName;
          group.zhStep=route.zhStep;
        }
      }
    }
    return [...byChapter.values()].sort((a,b)=>(Number(b.unlocked)-Number(a.unlocked))||(a.stepIndex-b.stepIndex)||(a.ch-b.ch));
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
      return {...def,done,ready,reason};
    });
  }
  let loopLootBase=null, loopLootSnapshot=null;
  const LOOP_ITEM_ZH={
    'poke-ball':'精灵球','great-ball':'超级球','ultra-ball':'高级球','master-ball':'大师球',
    'exp-candy-xs':'经验糖果XS','exp-candy-s':'经验糖果S','exp-candy-m':'经验糖果M','exp-candy-l':'经验糖果L','exp-candy-xl':'经验糖果XL',
    'rare-candy':'神奇糖果','event-shard':'活动碎片',
    'razz-berry':'蔓莓果','golden-razz-berry':'金色蔓莓果','bluk-berry':'墨莓果','cheri-berry':'樱子果',
    'nanab-berry':'蕉香果','pinap-berry':'凰梨果','pomeg-berry':'榴石果','rowap-berry':'嘉珍果',
    'starf-berry':'星桃果','enigma-berry':'谜芝果','lansat-berry':'兰萨果',
    'fire-stone':'火之石','water-stone':'水之石','thunder-stone':'雷之石','leaf-stone':'叶之石',
    'moon-stone':'月之石','sun-stone':'日之石','shiny-stone':'光之石','dusk-stone':'暗之石','dawn-stone':'觉醒之石','ice-stone':'冰之石',
    'soul':'灵魂','zygarde-cell':'基格尔德细胞','axew-fang':'牙牙之牙','silver-wing':'银色之羽','rainbow-wing':'虹色之羽',
    'red-orb':'朱红色宝珠','blue-orb':'靛蓝色宝珠','clear-bell':'透明铃铛','tidal-bell':'海声铃铛',
    'magma-stone':'火山镇石','lunar-wing':'新月之羽','gracidea':'葛拉西蒂亚花','adamant-orb':'金刚宝珠','lustrous-orb':'白玉宝珠','griseous-orb':'白金宝珠',
    'dna-splicers':'基因之楔','reveal-glass':'现形镜','prison-bottle':'惩戒之壶','meteorite':'陨石'
  };
  function captureLoopLootBase(save){
    const uids=new Set();
    for(const m of save?.mons||[])if(m?.uid)uids.add(m.uid);
    loopLootBase={
      startedAt:Date.now(),
      money:Math.max(0,Number(save?.money)||0),
      items:{...(save?.items||{})},
      monUids:uids
    };
    loopLootSnapshot=null;
  }
  function computeLoopLoot(save){
    if(!loopLootBase)return loopLootSnapshot;
    const money=Math.max(0,(Number(save?.money)||0)-loopLootBase.money);
    const items=[];
    const curItems=save?.items||{};
    for(const [k,v] of Object.entries(curItems)){
      const diff=(Number(v)||0)-(Number(loopLootBase.items[k])||0);
      if(diff>0)items.push({key:k,name:LOOP_ITEM_ZH[k]||k,count:diff});
    }
    items.sort((a,b)=>b.count-a.count);
    const mons=[];
    const spMap=typeof pcShinySpecies!=='undefined'?new Map(pcShinySpecies.map(([id,name])=>[Number(id),name])):null;
    const rotomMap=new Map(ROTOM_FORMS.map(r=>[r.id,r.name]));
    for(const m of save?.mons||[]){
      if(m?.uid&&!loopLootBase.monUids.has(m.uid)){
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
      execution:loopExecution,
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
    loopLootBase=null;
    loopExecution={running:false,mode:prev.mode,rounds:prev.rounds,routeIndex:prev.routeIndex,routeTotal:prev.routeTotal,routeName:prev.routeName,message:reason||'已停止循环。'};
    return loopStatus();
  }
  function runLoopStep(){
    if(!loopRun)return;
    const save=read(), bundle=bundleSeen();
    if(document.hidden||!save?.adv||!bundle||bundle!==loopRun.bundle||accountOf(save)!==loopRun.account){
      stopLoopRun('游戏页切换或存档变化，已停止定点循环。');
      return;
    }
    if(job||queueTimer!==null||slotRun||craftRun||sellRun){
      stopLoopRun('检测到其他自动任务运行，已停止定点循环。');
      return;
    }
    wakeGame();
    const special=!!(save.adv.zone||save.adv.league||save.adv.tower||save.adv.event);
    if(special&&!loopRun.restoring){
      stopLoopRun('当前处于特殊战斗界面，请先退出后再循环。');
      return;
    }
    if(!special)loopRun.restoring=false;
    if(loopRun.mode==='rotom'){
      const snap=rotomSnapshot(save);
      while(loopRun.routeIndex<loopRun.routes.length){
        const cur=loopRun.routes[loopRun.routeIndex];
        const live=snap.find(x=>x.id===cur.rotomId);
        if(live&&!live.done&&live.ready)break;
        loopRun.routeIndex++;
        loopRun.restart=true;
      }
      if(loopRun.routeIndex>=loopRun.routes.length){
        stopLoopRun('当前可捕捉的洛托姆变体已全部完成！');
        return;
      }
    }
    if(loopRun.mode==='quest'){
      while(loopRun.routeIndex<loopRun.routes.length){
        const cur=loopRun.routes[loopRun.routeIndex];
        const remaining=cur.items.filter(k=>{
          const def=QUEST_ITEMS.find(q=>q.key===k);
          return def&&!def.check(save).done;
        });
        if(remaining.length)break;
        loopRun.routeIndex++;
        loopRun.restart=true;
      }
      if(loopRun.routeIndex>=loopRun.routes.length){
        stopLoopRun('所选 Boss 任务道具已全部刷齐！');
        return;
      }
    }
    const route=loopRun.routes[loopRun.routeIndex];
    const chapter=D.chapters[route.ch];
    if(!chapter){stopLoopRun('目标章节不存在，已停止。');return;}
    const label=route.label||(route.zhCh+' → '+route.zhStep);
    loopExecution={
      running:true,mode:loopRun.mode,rounds:loopRun.rounds,
      routeIndex:loopRun.routeIndex,routeTotal:loopRun.routes.length,routeName:label,
      message:(loopRun.mode==='quest'?`任务路线 ${loopRun.routeIndex+1}/${loopRun.routes.length} · `:'')+`第 ${loopRun.rounds+1} 轮 · ${label}`
    };
    const now=Date.now();
    if(special||!on('adventure')||save.adv.chapter!==chapter.i||loopRun.restart){
      if(now<cooldown)return;
      const needRestart=!!loopRun.restart&&save.adv.chapter===chapter.i;
      if(!selectChapter(chapter))return;
      const chapterTab=visible('.mp-det [data-ch-tab="chapter"]:not(.on)');
      if(chapterTab){click(chapterTab,'切换回普通章节',600);return;}
      const restartBtn=visible('.mp-restart[data-restart="'+chapter.i+'"]');
      const enterBtn=visible('.mp-go[data-go="'+chapter.i+'"]');
      if(needRestart&&restartBtn){
        if(click(restartBtn,'重开目标章节',1500))loopRun.restart=false;
        return;
      }
      if(!needRestart&&enterBtn){
        if(click(enterBtn,'进入目标章节',1200))loopRun.restart=false;
        return;
      }
      if(restartBtn){
        if(click(restartBtn,'重开目标章节',1500))loopRun.restart=false;
        return;
      }
      if(enterBtn){
        if(click(enterBtn,'进入目标章节',1200))loopRun.restart=false;
        return;
      }
      return;
    }
    if(save.adv.pending||visible('.dexcard-modal')){
      if(now>=cooldown)clickAdvance(loopExecution.message);
      return;
    }
    const nodes=save.adv.nodes||[];
    let index=Number(save.adv.node||0);
    try{
      const sideText=(q('#side-chapter')?.textContent||'')+' '+(q('#screen-adventure')?.querySelector('.adv-head,.adv-top,.track-cnt')?.textContent||'');
      const m=sideText.match(/第\s*(\d+)\s*步\s*\/\s*共\s*(\d+)\s*步/)||sideText.match(/\b(\d+)\s*\/\s*(\d+)\b/);
      if(m&&Number(m[2])===nodes.length){
        const domIdx=Number(m[1])-1;
        if(domIdx>=0&&domIdx>index)index=domIdx;
      }
    }catch{}
    let last=-1;
    if(loopRun.mode==='custom'){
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
      nodes.forEach((node,i)=>{
        if(node?.name===route.stepName&&(node?.type==='wild'||node?.type==='static'))last=i;
      });
    }else{
      const wildQuest=route.items.some(k=>k==='soul'||k==='zygarde-cell');
      const fangOnly=route.items.length===1&&route.items[0]==='axew-fang';
      nodes.forEach((node,i)=>{
        if(node?.name!==route.stepName)return;
        if(wildQuest&&node?.type==='wild')last=i;
        else if(fangOnly&&node?.type==='item'&&node?.find?.item==='axew-fang')last=i;
        else if(!wildQuest&&!fangOnly&&node?.type==='item'&&!node?.find)last=i;
      });
    }
    if(last>=0&&(index>last||index>=nodes.length)){
      loopRun.rounds++;
      const button=tab('map')||visible('#side-chapter,#chapter-btn');
      click(button,'目标草丛完成，准备重开下一轮',600);
      loopRun.restart=true;
      return;
    }
    if(now<cooldown)return;
    if(save.adv.battle)return;
    clickAdvance(loopExecution.message);
  }
  function startLoopRun(request){
    const save=read(), bundle=bundleSeen();
    if(document.hidden||!save?.adv||!bundle||job||queueTimer!==null||slotRun||craftRun||sellRun){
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
      if(!routes.length)return stopLoopRun('所选任务道具均已完成或对应章节尚未解锁。');
    }else{
      const ch=Number(request?.chapter);
      const stepName=String(request?.stepName||'');
      const bushIndex=Math.max(0,Math.floor(Number(request?.bushIndex)||0));
      const chapter=D.chapters[ch];
      if(!chapter||!stepName||!chapter.steps.some(st=>st.n===stepName&&st.g>0)){
        return stopLoopRun('请选择有效的章节与草丛。');
      }
      if(ch>Number(save.adv.unlocked??-1))return stopLoopRun('所选章节尚未解锁。');
      routes=[{ch,stepName,bushIndex,label:String(request?.label||chapter.n+' → '+stepName)}];
    }
    captureLoopLootBase(save);
    loopRun={mode,routes,routeIndex:0,rounds:0,restart:false,account:accountOf(save),bundle};
    loopExecution={running:true,mode,rounds:0,routeIndex:0,routeTotal:routes.length,routeName:routes[0].label||(routes[0].zhCh+' → '+routes[0].zhStep),message:'正在启动定点循环…'};
    rememberFarm('loop',loopRun,loopExecution);
    runLoopStep();
    if(loopRun)scheduleLoopStep();
    return loopStatus();
  }
  globalThis.SpiderLoopActive = () => !!loopRun;
  function handle(request){
    if(request.type==='mega-egg-dock')return globalThis.SpiderEggDock?.() || {html:''};
    if(request.type?.startsWith('mega-road-'))return globalThis.SpiderRoadHandle?.(request) || {error:'请刷新游戏以加载路闪预测。'};
    if(request.type==='mega-log-export')return SpiderLog.exportLog(String(request.module),{build:bundleSeen(),message,job:job&&{key:job.key,variant:job.variant,mode:job.mode,rounds:turns},
      queue:queueTargets,loop:loopExecution,slot:slotExecution,craft:craftExecution,sell:sellExecution});
    if(request.type==='mega-verify')return verifyBuild();
    if(request.type==='mega-loop-status')return loopStatus();
    if(request.type==='mega-loop-start'){
      if(globalThis.PCTAuto?.isActing())return {...loopStatus(),error:'请先暂停路闪自动追踪、快刷和喂果。'};
      return startLoopRun(request);
    }
    if(request.type==='mega-loop-stop')return stopLoopRun('已手动停止定点循环。');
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
    if(request.type==='mega-elite-box')return window.MegaMineRequest?.(request,true)||{error:'游戏仓库暂不可用。'};
    if(request.type==='mega-elite-apply'){
      return window.MegaMineRequest?.(request,true)||{error:'游戏队伍暂不可用。'};
    }
    if(request.type==='mega-coyote-status')return window.MegaMineRequest?.(request,gameLoaded())||{active:false};
    if(request.type==='mega-pokeblock'||request.type==='mega-spiky-pichu'||request.type==='mega-candy-state'||request.type==='mega-candy-feed'||request.type==='mega-candy-stop'||request.type==='mega-ban-list'||request.type==='mega-ban-open'||request.type==='mega-ban-clear-all'||request.type==='mega-ban-stun-spore'||request.type==='mega-craft-rank-check'||request.type==='mega-eat-berry'||request.type==='mega-elite-start-battle'||request.type==='mega-elite-battle-state'||request.type==='mega-elite-restore-bans'||request.type==='mega-elite-leave-catch'){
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
    if(request.type==='mega-stop')stopQueue('已停止');
    if(request.type==='mega-spot-cycle'&&!job&&queueTimer===null){
      const save=read();
      if(!save?.adv||!gameLoaded()||!gate(save))message='地点循环需在游戏载入并完成卡洛斯联盟后开启';
      else{
        queueTargets=spotKeys.flatMap(key=>['normal','shiny'].map(variant=>({key,variant}))).filter(target=>missing(save,target));
        if(queueTargets.length){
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
        if(!queueTargets.length)stopQueue('队列已清空');
        else {saveMegaQueue();nextScan=nextReview=0;scanQueue();}
      }
    }
    return status();
  }
  async function resumeMega(){
    const saved=loadResume(MEGA_RESUME_KEY);
    if(!refreshResume||!saved||job||queueTimer!==null)return;
    const save=read();
    if(!save?.adv||save.trainer?.id==null||!gameLoaded()||document.hidden){
      setTimeout(resumeMega,1000);
      return;
    }
    if(saved.account!==accountOf(save)){
      saveResume(MEGA_RESUME_KEY,null);
      return;
    }
    const request=saved.request;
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
      if(!job)setTimeout(resumeMega,2000);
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
        if(!refreshResume||(record&&!(record.savedAt>stopAllAt)))sessionStorage.removeItem(key);
      }
      window.postMessage({type:'spider-mine-resume-settings',enabled:refreshResume},location.origin);
    }catch{}
  }
  function restoreFarmRuns(){
    const kinds=['slot','craft','sell','loop'];
    if(!refreshResume){
      for(const kind of kinds)rememberFarm(kind,null);
      return;
    }
    const records=kinds.map(kind=>[kind,loadResume(FARM_RESUME_PREFIX+kind)]).filter(([,saved])=>saved?.run);
    if(!records.length)return;
    const save=read(),bundle=bundleSeen();
    if(!save?.adv||save.trainer?.id==null||!bundle||document.hidden){
      setTimeout(restoreFarmRuns,1000);
      return;
    }
    for(const [kind,{run,execution}] of records){
      if(run.account!==accountOf(save)){rememberFarm(kind,null);continue;}
      if((kind==='slot'&&slotRun)||(kind==='craft'&&craftRun)||(kind==='sell'&&sellRun)||(kind==='loop'&&loopRun))continue;
      if(job||queueTimer!==null||slotRun||craftRun||sellRun||loopRun){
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
        const pending=run.pending;
        if(pending&&Math.floor(Number(save.under?.gems?.[pending.key])||0)>=pending.before)run.pending=null;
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
    const wasSweeping=!!sweepLease;
    sweepLease=null;
    void commitSweepRun(null);
    const stopRequests=[
      {type:'mega-candy-stop'},
      {type:'mega-pokeblock',options:{op:'feed-stop'}},
      {type:'mega-mine-calc-stop'}
    ];
    if(wasSweeping)stopRequests.push({type:'mega-elite-restore-bans'});
    for(const request of stopRequests){
      Promise.resolve(window.MegaMineRequest?.(request,gameLoaded())).catch(()=>{});
    }
  }
  const resumeSettings=chrome.storage.local.get(['spiderRefreshResume','spiderStopAllTasksAt']).then(values=>{
    refreshResume=values.spiderRefreshResume===true;
    resumeConfigured=true;
    stopAllAt=Math.max(stopAllAt,Number(values.spiderStopAllTasksAt)||0);
    prepareMineRecovery();
    setTimeout(restoreFarmRuns,0);
    if(refreshResume&&loadResume(MEGA_RESUME_KEY))setTimeout(resumeMega,0);
    else if(!refreshResume){
      saveResume(MEGA_RESUME_KEY,null);
      saveResume(LEGACY_SWEEP_KEY,null);
    }
  }).catch(()=>{resumeConfigured=true;});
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
    if(!refreshResume){await loadSweepRun();return false;}
    while(!await loadSweepRun())await new Promise(resolve=>setTimeout(resolve,1500));
    return !!sweepRun;
  };
  const trackedHandle=SpiderLog.track(handle);
  SpiderLog.watch(()=>({mega:message,casino:slotExecution.message,craft:craftExecution.message,sell:sellExecution.message,loop:loopExecution.message}));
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





