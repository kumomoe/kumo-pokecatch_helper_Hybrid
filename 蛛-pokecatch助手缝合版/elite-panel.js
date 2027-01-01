(() => {
  'use strict';
  const site=new URL(chrome.runtime.getURL('elite-engine/host.html?spiderElite=1'));
  const regions={kanto:'关都',johto:'城都',hoenn:'丰缘',sinnoh:'神奥',unova:'合众',kalos:'卡洛斯'};
  const pctFmt=new Intl.NumberFormat('zh-CN',{style:'percent',maximumFractionDigits:1});
  const numFmt=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:0});

  function setup(send,{resume=false,hold}={}) {
    const byId=id=>document.getElementById(id);
    const form=byId('elite-form'),load=byId('elite-load'),launch=byId('elite-launch'),status=byId('elite-status');
    const result=byId('elite-result');
    const grid=byId('elite-grid'),dailyInfo=byId('elite-daily-info'),actionRow=byId('elite-action-row');
    const leftCol=byId('elite-left-col');
    const boss=byId('elite-boss'),tier=byId('elite-tier');
    const leagueRegion=byId('elite-league-region'),leagueTier=byId('elite-league-tier');
    const megaBoss=byId('elite-mega-boss'),megaTier=byId('elite-mega-tier');
    const runs=byId('elite-runs'),runsLabel=byId('elite-runs-label');
    const miningBtns=[...document.querySelectorAll('#elite-mining [data-mining]')];
    // 配队时要不要把正在挖矿的也算进来
    let withMining=false;
    const setMining=value=>{
      withMining=value;
      for(const button of miningBtns)button.setAttribute('aria-pressed',String((button.dataset.mining==='1')===value));
    };
    const hideCleared=byId('elite-hide-cleared'),hideClearedWrap=byId('elite-hide-cleared-wrap');
    const hideTiers=byId('elite-hide-tiers');
    const autoBanToggle=byId('elite-auto-ban');
    const skipGemToggle=byId('elite-skip-gem');
    const lendSelect=byId('elite-lend-rate');
    const submitRow=byId('elite-submit-row'),applyBtn=byId('elite-apply-btn'),applyMsg=byId('elite-apply-msg');
    const autoGoWrap=byId('elite-autogo-wrap'),autoGoBtn=byId('elite-autogo-btn');
    const rateInput=byId('elite-rate-min'), rateAny=byId('elite-rate-any');
    const sweepCatchNormal=byId('elite-sweep-catch-normal');
    const sweepCatchShiny=byId('elite-sweep-catch-shiny'),sweepShinyHint=byId('elite-sweep-shiny-hint');
    const streakBtns=[...document.querySelectorAll('#elite-streak [data-streak]')];
    const sweepLegendList=byId('elite-sweep-legend-list'),sweepLeagueList=byId('elite-sweep-league-list');
    const sweepLegendAll=byId('elite-sweep-legend-all'),sweepLegendClear=byId('elite-sweep-legend-clear');
    const sweepLeagueAll=byId('elite-sweep-league-all'),sweepLeagueClear=byId('elite-sweep-league-clear');
    const exclusionsWrap=byId('elite-exclusions-wrap');
    const search=byId('elite-exclusion-search'),refresh=byId('elite-exclusion-refresh');
    const list=byId('elite-exclusion-list'),count=byId('elite-exclusion-count'),exclusions=byId('elite-exclusions');
    const modeTabs=[...form.querySelectorAll('.elite-mode-tab')];
    const modeFields=[...form.querySelectorAll('[data-modes]')];
    const exclusionKey='spiderEliteExclusions';
    const withMiningKey='spiderEliteIgnoreMining';
    const hideClearedKey='spiderEliteHideCleared';
    const hideTiersKey='spiderEliteHideTiers';
    const sweepCatchNormalKey='spiderEliteSweepCatchNormal';
    const sweepCatchShinyKey='spiderEliteSweepCatchShiny';
    const sweepLegendsKey='spiderEliteSweepLegends';
    const sweepLeaguesKey='spiderEliteSweepLeagues';
    const activeModeKey='spiderEliteActiveMode';
    const sweepRateKey='spiderEliteSweepRate', anyRateKey='spiderEliteSweepAnyRate';
    const runsKey='spiderEliteRuns';
    const autoBanKey='spiderEliteAutoBan';
    const skipGemKey='spiderEliteSkipGem';
    const lendKey='spiderEliteLend', lendRateKey='spiderEliteLendRate';
    const streakKey='spiderEliteSweepStreak';
    const pad=window.SpiderPadPanel.setup(send,{onChange:()=>{updateSweepStartLabel();updateSweepHint();if(activeMode==='sweep')renderSweepLists();},goals:()=>padGoals(getSweepLegendEntries().filter(e=>sweepSelectedLegends.has(e.zid))),measure:(...args)=>measurePads(...args),busy:()=>autoGoRunning,doing:()=>autoGoRunning?runMethod:''});
    const strategyKey='spiderEliteStrategy', strategyBtns=[...document.querySelectorAll('#elite-strategy [data-strategy]')];
    let strategy='steady';
    const setStrategy=value=>{
      strategy=value==='fast'?'fast':'steady';
      for(const button of strategyBtns)button.setAttribute('aria-pressed',String(button.dataset.strategy===strategy));
    };
    const streakChoices=[3,5,10,0];
    let streakLimit=5;
    const lendRates=[0,30,50,70,100];
    // 12.96.0.5 存的是开关，开着的按「低于 100%」接续
    const lendRateOf=(rate,oldSwitch)=>lendRates.includes(rate)?rate:oldSwitch===true?100:0;
    const isFloating=new URLSearchParams(location.search).has('floating');
    const excluded=new Set();
    const sweepSelectedLegends=new Set();
    const sweepSelectedLeagues=new Set();
    let activeMode='legend_elite';
    let catalog=null;
    let cleared={elite:{},league:{},shinyCaught:{},openElite:{},openChroma:{},chromaStage:{},normalState:{},normalFoe:{},isRoam:{},eliteLock:{},opensAt:{},openLeague:{}};
    let pendingApply=null;
    let daily={candy:null,bloc:null};
    let dailyRetryTimer=null;
    // simulating：正在算。扫荡、垫球在跑看 autoGoRunning，它们大部分时间只是在等球，不占着计算。byHand：这次是玩家自己点的模拟
    let choices=[], rosterBusy=false, simulating=false, byHand=false;
    // 正在垫的是哪个首领的队伍，还有这一轮里已经配好的那几支
    let padZone=0, padReady=null, sweepMsg=null;
    let pauseWanted=false, pausedDone=null, sweepDone='',sweepSkipped=0,padRound=false, idleWait=false, restUntil=0, haltedAt=0;
    // 胜率门槛：minRate 是玩家填的百分数；不看胜率时门槛当成 0
    let runMethod='', autoGoRunning=false, autoGoStop=false, autoGoThreshold=0.75, minRate=75;
    function setRate(pct,any){
      minRate=Math.min(100,Math.max(1,Math.round(Number(pct))||75));
      autoGoThreshold=any?0:minRate/100;
      rateInput.value=minRate;
      rateInput.disabled=any;
      rateAny.setAttribute('aria-pressed',String(any));
    }
    let searchTimer=null;
    const saved=chrome.storage.local.get([anyRateKey,exclusionKey,withMiningKey,hideClearedKey,hideTiersKey,sweepCatchNormalKey,sweepCatchShinyKey,sweepLegendsKey,sweepLeaguesKey,activeModeKey,sweepRateKey,runsKey,autoBanKey,skipGemKey,lendKey,lendRateKey,streakKey,strategyKey]).then(data=>{
      if(Array.isArray(data[exclusionKey])){
        for(const key of data[exclusionKey])if(typeof key==='string')excluded.add(key);
      }
      if(Array.isArray(data[sweepLegendsKey])){
        for(const key of data[sweepLegendsKey])if(typeof key==='string')sweepSelectedLegends.add(key);
      }
      if(Array.isArray(data[sweepLeaguesKey])){
        for(const key of data[sweepLeaguesKey])if(typeof key==='string')sweepSelectedLeagues.add(key);
      }
      setMining(!!data[withMiningKey]);
      hideCleared.checked=!!data[hideClearedKey];
      if(hideTiers)hideTiers.checked=!!data[hideTiersKey];
      // 默认开：关着时没抓到的神兽（包括游走神兽）会全部跳过
      if(sweepCatchNormal)sweepCatchNormal.checked=data[sweepCatchNormalKey]!==false;
      if(sweepCatchShiny)sweepCatchShiny.checked=!!data[sweepCatchShinyKey];
      if(autoBanToggle)autoBanToggle.checked=!!data[autoBanKey];
      if(skipGemToggle)skipGemToggle.checked=!!data[skipGemKey];
      setStreakLimit(data[streakKey]);
      setStrategy(data[strategyKey]);
      lendSelect.value=String(lendRateOf(data[lendRateKey],data[lendKey]));
      if(typeof data[activeModeKey]==='string'&&modeTabs.some(t=>t.dataset.mode===data[activeModeKey])){
        activeMode=data[activeModeKey];
      }
      setRate(data[sweepRateKey],data[anyRateKey]===true);
      if(['100','300','1000'].includes(String(data[runsKey]))){
        runs.value=String(data[runsKey]);
      }
      updateSweepHint();
    }).catch(()=>{});
    let frame;
    const pending=new Map();

    function node(tag,text,className){
      const el=document.createElement(tag);
      if(text!==undefined&&text!==null)el.textContent=text;
      if(className)el.className=className;
      return el;
    }

    // 扫荡中跳过的目标和原因，留在提示下方，方便扫完再看
    function renderSkips(skips){
      const box=byId('elite-sweep-skips');
      if(!box)return;
      box.hidden=!skips.size;
      box.querySelector('summary').textContent='已跳过 '+skips.size+' 个目标，点开看原因';
      box.querySelector('ul').replaceChildren(...[...skips.values()].map(text=>node('li',text)));
    }
    // 扫荡、垫球在跑、玩家又翻到别的模式去模拟时：它们的进度在最上面那行，这里只写玩家自己那次的
    function setApplyMsg(text,tone='',mine=false){
      if(!applyMsg)return;
      if(!mine&&autoGoRunning){
        sweepMsg=[text,tone];
        if(activeMode!=='sweep')return;
      }
      applyMsg.textContent=text||'';
      applyMsg.hidden=!text;
      applyMsg.dataset.tone=tone||'';
      if(text&&tone&&(mine||!autoGoRunning))window.SpiderNote?.('elite',text);
    }
    // 玩家自己那次模拟的进度。垫着球时最上面那行写着还差几球，不去盖掉
    let handText='', handLow=false;
    const handSay=(text,tone='')=>{
      if(autoGoRunning){setApplyMsg(text,tone,true);handLow=!!text;}
      else{
        if(text||status.textContent===handText)status.textContent=text;
        if(handLow){handLow=false;setApplyMsg('','',true);}
      }
      handText=text;
    };

    function setStreakLimit(value){
      streakLimit=streakChoices.includes(Number(value))&&value!=null?Number(value):5;
      for(const button of streakBtns)button.setAttribute('aria-pressed',String(Number(button.dataset.streak)===streakLimit));
    }

    // ---------- 状态卡：扫荡时放在最上面，一眼看到在打谁、打得怎样、后面还有谁 ----------
    const card=byId('sweep-card');
    let live=null, liveTimer=0;
    const clock=ms=>{
      const s=Math.max(0,Math.floor(ms/1000)), h=Math.floor(s/3600), two=n=>String(n).padStart(2,'0');
      return (h?h+':'+two(Math.floor(s/60)%60):Math.floor(s/60))+':'+two(s%60);
    };
    function drawTime(){
      if(live)byId('sweep-card-time').textContent=clock((live.endAt||Date.now())-live.startAt);
    }
    function drawCard(){
      card.hidden=!live||activeMode!=='sweep';
      form.classList.toggle('has-sweep-card',!card.hidden);
      if(!live)return;
      const art=byId('sweep-card-art'), sprite=(live.foe||'')+(live.shiny?'s':'');
      if(art.dataset.sprite!==sprite){
        art.dataset.sprite=sprite;
        art.replaceChildren();
        if(live.foe)window.SpiderSprite?.(art,live.foe,live.shiny);
      }
      byId('sweep-card-name').textContent=live.name;
      byId('sweep-card-step').textContent=live.stuck||live.step;
      drawTime();
      const nums=[];
      if(live.winRate!=null)nums.push(['胜率',pctFmt.format(live.winRate),live.winRate<.5?'warn':'']);
      if(live.losses!=null)nums.push(['连输',live.losses+(live.limit?' / '+live.limit:''),live.losses>=3?'warn':'']);
      if(live.balls!=null)nums.push(['扔了',live.balls+' 球','']);
      if(live.rate)nums.push(['每球抓到',(live.rate*100).toFixed(2).replace(/0$/,'')+'%','']);
      if(live.won)nums.push(['已过关',live.won+' 场','ok']);
      byId('sweep-card-nums').replaceChildren(...nums.map(([name,value,tone])=>{
        const item=node('div');
        item.append(node('dt',name),node('dd',value));
        if(tone)item.dataset.tone=tone;
        return item;
      }));
      const queue=byId('sweep-card-queue'), shown=live.queue.slice(0,8), key=JSON.stringify([shown,live.queue.length,live.caught]);
      if(queue.dataset.key!==key){
        queue.dataset.key=key;
        const chip=({foe,shiny,name})=>{
          const el=node('span',foe?'':name,'sweep-card-mon');
          el.title=name;
          if(foe)window.SpiderSprite?.(el,foe,shiny);
          return el;
        };
        const row=(label,list,rest)=>{
          const line=node('div','','sweep-card-row');
          line.append(node('small',label),...list.map(chip));
          if(rest>0)line.append(node('small','还有 '+rest+' 个'));
          return line;
        };
        queue.replaceChildren(...[
          live.queue.length&&row('后面',shown,live.queue.length-shown.length),
          live.caught.length&&row('抓到',live.caught.slice(-8),0)
        ].filter(Boolean));
      }
      byId('sweep-card-log').replaceChildren(...live.log.slice(-4).reverse().map(({text,tone})=>{
        const line=node('li',text);
        line.dataset.tone=tone;
        return line;
      }));
    }
    function setLive(data){
      if(!live)return;
      Object.assign(live,data);
      drawCard();
    }
    const logLive=(text,tone='')=>{
      if(!live)return;
      live.log.push({text,tone});
      window.SpiderNote?.(soloOn?'pad':'sweep',text);
      drawCard();
    };
    // 换一个目标或换一步时，把上一步的数字清掉
    const liveTarget=(foe,shiny,name,step)=>setLive({foe:Number(foe)||0,shiny,name,step,winRate:null,losses:null,balls:null,rate:0});
    const foeOf=zid=>cleared.normalFoe?.[zid]||cleared.openElite?.[zid]||Number(zid);

    // 连续输了几场还没扔出球：扔出一个就重新数。游走神兽还混着普通野怪，打赢任何一场也重新数
    function countStreak(){
      let last=null, count=0;
      return {
        get count(){return count;},
        get over(){return streakLimit>0&&count>=streakLimit;},
        feed(state){
          if(!Number.isFinite(state?.losses))return;
          const more=last?(state.losses<last.losses?(state.total?0:state.losses):state.losses-last.losses):0;
          if(last&&((state.balls||0)>(last.balls||0)||(state.wins||0)>(last.wins||0)))count=0;
          else count+=more;
          last=state;
          setLive({losses:count,limit:streakLimit,balls:state.balls??null,rate:state.rate||0});
        }
      };
    }

    function resetApplyBtn(){
      pendingApply=null;
      applyBtn.textContent='一键应用';
      applyBtn.disabled=true;
      applyBtn.title='请先点击「模拟配队」生成推荐阵容';
      setApplyMsg('','',true);
    }

    function bossBestTier(item){
      const zid=String(item?.key||'').split(':')[0];
      return Number(cleared.elite?.[zid])||0;
    }

    function bossShinyCaught(item){
      const [zid,foeId]=String(item?.key||'').split(':');
      if(cleared.shinyFoes)return !!cleared.shinyFoes[foeId||zid];
      return (!cleared.openElite?.[zid]||Number(foeId||zid)===Number(cleared.openElite[zid]))&&!!cleared.shinyCaught?.[zid];
    }

    function bossMaxTier(item){
      return item?.chroma&&!bossShinyCaught(item)?6:5;
    }

    function leagueBestTier(regKey){
      return Number(cleared.league?.[regKey])||0;
    }

    function fillGroupedBosses(select,items,shinyOnly=false){
      const prev=select.value;
      const base=items||[];
      const filtered=hideCleared.checked
        ?base.filter(item=>shinyOnly?!bossShinyCaught(item):bossBestTier(item)<bossMaxTier(item))
        :base;
      select.replaceChildren();
      if(!filtered.length){
        const opt=new Option(shinyOnly?'已全部拥有闪光':'已全部通关','');
        opt.disabled=true;
        select.append(opt);
        return;
      }
      for(const reg of new Set(filtered.map(item=>item.region))){
        const group=document.createElement('optgroup');
        group.label=regions[reg]||reg;
        for(const item of filtered.filter(entry=>entry.region===reg))group.append(new Option(item.name,item.key));
        select.append(group);
      }
      if(prev&&[...select.options].some(o=>o.value===prev))select.value=prev;
    }

    function fillLeagueRegions(items){
      const prev=leagueRegion.value;
      const filtered=hideCleared.checked
        ?(items||[]).filter(item=>leagueBestTier(item.key)<5)
        :(items||[]);
      leagueRegion.replaceChildren();
      if(!filtered.length){
        const opt=new Option('已全部通关','');
        opt.disabled=true;
        leagueRegion.append(opt);
        return;
      }
      leagueRegion.append(...filtered.map(item=>new Option(item.name+'（'+item.rooms+'连战）',item.key)));
      if(prev&&[...leagueRegion.options].some(o=>o.value===prev))leagueRegion.value=prev;
      else if(leagueRegion.querySelector('[value="sinnoh"]'))leagueRegion.value='sinnoh';
    }

    function updateChromaTier(selectBoss,selectTier,items,shinyOnly=true){
      const selected=(items||[]).find(item=>item.key===selectBoss.value);
      const isLegend=selectBoss===boss;
      const hidePassedTiers=isLegend?!!hideTiers?.checked:(!shinyOnly&&hideCleared.checked);
      const best=hidePassedTiers&&selected?bossBestTier(selected):0;
      const shinyDone=!isLegend&&hideCleared.checked&&selected?bossShinyCaught(selected):false;
      let firstAvail=null;
      for(const opt of selectTier.options){
        const v=Number(opt.value);
        const noChroma=v===6&&!selected?.chroma;
        const unavailable=v>0&&!!selected?.noElite&&v<=5;
        const alreadyCleared=(v>=1&&v<=5&&hidePassedTiers&&v<=best)||(v===6&&shinyDone);
        opt.disabled=!selected||unavailable||noChroma||alreadyCleared;
        opt.hidden=unavailable||alreadyCleared;
        if(!opt.disabled&&(!firstAvail||firstAvail.value==='0'&&!selected?.noElite))firstAvail=opt;
      }
      const curOpt=selectTier.selectedOptions[0];
      if((!curOpt||curOpt.disabled)&&firstAvail)selectTier.value=firstAvail.value;
    }

    function updateLeagueTier(){
      const reg=leagueRegion.value;
      const best=hideCleared.checked&&reg?leagueBestTier(reg):0;
      let firstAvail=null;
      for(const opt of leagueTier.options){
        const v=Number(opt.value);
        const alreadyCleared=hideCleared.checked&&v<=best;
        opt.disabled=!reg||alreadyCleared;
        opt.hidden=alreadyCleared;
        if(!opt.disabled&&!firstAvail)firstAvail=opt;
      }
      const curOpt=leagueTier.selectedOptions[0];
      if((!curOpt||curOpt.disabled)&&firstAvail)leagueTier.value=firstAvail.value;
    }

    function updateSweepHint(){
      if(!sweepShinyHint||!sweepCatchShiny)return;
      const normalOn=!!sweepCatchNormal?.checked;
      const shinyOn=sweepCatchShiny.checked;
      const steps=[normalOn&&'抓还没抓过的',"打精英 1–5 阶和第 6 阶闪光挑战",shinyOn&&'继续抓异色，抓到为止'].filter(Boolean);
      const order=pad.method()==='pad'?'先把勾选的精英 1–5 阶、第 6 阶闪光挑战和联盟打一圈'+(normalOn||shinyOn?' → 再把要抓的放在一起，用打得最快的垫，会中的那一球再换过去抓':''):steps.join(' → ');
      sweepShinyHint.textContent='顺序：'+order+'。'+(isFloating?'收起面板后继续在后台运行。':'请在游戏网页的悬浮窗里开始，这个小窗关掉就会停。');
      sweepShinyHint.classList.toggle('is-on',shinyOn||normalOn);
    }

    function getSweepLegendEntries(){
      if(!catalog?.legendBosses)return [];
      const byZone=new Map();
      const hasOpen=Object.keys(cleared.openElite||{}).length>0;
      const hasNormal=Object.keys(cleared.normalState||{}).length>0;
      const catchNormalOn=!!sweepCatchNormal?.checked;
      for(const item of [...catalog.legendBosses,...(catalog.megaZoneBosses||[]).map(x=>({...x,mega:true,region:'mega'}))]){
        const [zid,fid]=String(item.key||'').split(':');
        if(!zid)continue;
        const activeFoe=cleared.openElite?.[zid];
        if(activeFoe&&Number(fid||zid)!==Number(activeFoe))continue;
        if(bossShinyCaught(item)&&(!item.mega||cleared.normalState?.[zid]==='done'))continue;
        const eliteOpen=item.mega?!!activeFoe:hasOpen?!!activeFoe:true;
        const normSt=hasNormal?(cleared.normalState?.[zid]||'locked'):'done';
        const normalOpen=normSt==='open'||normSt==='roam_open';
        const isOpen=catchNormalOn?(normSt==='done'?eliteOpen:normalOpen):eliteOpen;
        const matchesActive=activeFoe&&(fid?Number(fid)===Number(activeFoe):Number(zid)===Number(activeFoe));
        const prev=byZone.get(zid);
        if(!prev||(matchesActive&&!prev.matchesActive)){
          byZone.set(zid,{zid,item,isOpen,eliteOpen,normSt,normalOpen,isRoam:!!cleared.isRoam?.[zid],matchesActive});
        }
      }
      return [...byZone.values()].sort((a,b)=>Number(b.isOpen)-Number(a.isOpen));
    }

    // 勾选的这些里，哪些要抛球去抓：没抓过的普通、第 6 阶异色、超级团体战、游走的
    const padGoals=entries=>({wanted:entries.flatMap(({zid})=>[...sweepCatchNormal?.checked?['zone:'+zid+':0','zone:'+zid+':7','roam:'+zid]:[],...sweepCatchShiny?.checked?['zone:'+zid+':6']:[]])});
    function getSweepLeagueEntries(){
      if(!catalog?.leagueRegions)return [];
      const hasOpen=Object.keys(cleared.openLeague||{}).length>0;
      return catalog.leagueRegions
        .filter(reg=>leagueBestTier(reg.key)<5)
        .map(reg=>({reg,key:reg.key,isOpen:hasOpen?!!cleared.openLeague?.[reg.key]:true}))
        .sort((a,b)=>Number(b.isOpen)-Number(a.isOpen));
    }

    function updateSweepStartLabel(){
      if(!autoGoBtn||autoGoRunning)return;
      const lEntries=getSweepLegendEntries();
      const gEntries=getSweepLeagueEntries();
      const nL=lEntries.filter(e=>sweepSelectedLegends.has(e.zid)).length;
      const nG=gEntries.filter(e=>sweepSelectedLeagues.has(e.key)).length;
      const total=nL+nG;
      autoGoBtn.textContent=total
        ?`开始一键扫荡（已选 ${total} 项 · ${autoGoThreshold?`胜率 ≥ ${minRate}%`:'不看胜率'}）`
        :'请先勾选至少一个扫荡目标';
      autoGoBtn.disabled=!total;
    }

    function renderSweepLists(){
      if(!sweepLegendList||!sweepLeagueList)return;
      const lEntries=getSweepLegendEntries();
      const gEntries=getSweepLeagueEntries();
      const lFrag=document.createDocumentFragment();
      const regOrder=['kanto','johto','hoenn','sinnoh','unova','kalos'];
      const byReg=new Map();
      for(const entry of lEntries){
        const r=entry.item.region||'other';
        if(!byReg.has(r))byReg.set(r,[]);
        byReg.get(r).push(entry);
      }
      const sortedRegs=[...byReg.keys()].sort((a,b)=>{
        const ia=regOrder.indexOf(a), ib=regOrder.indexOf(b);
        return (ia<0?99:ia)-(ib<0?99:ib);
      });
      for(const regKey of sortedRegs){
        const listInReg=byReg.get(regKey);
        const box=node('div','','elite-sweep-reg-box');
        const head=node('div','','elite-sweep-reg-head');
        const allChecked=listInReg.every(e=>sweepSelectedLegends.has(e.zid));
        const toggleBtn=node('button',allChecked?'取消本区':'全选本区');
        toggleBtn.type='button';
        toggleBtn.onclick=()=>{
          for(const e of listInReg){
            if(allChecked)sweepSelectedLegends.delete(e.zid);
            else sweepSelectedLegends.add(e.zid);
          }
          void chrome.storage.local.set({[sweepLegendsKey]:[...sweepSelectedLegends]}).catch(()=>{});
          renderSweepLists();
        };
        head.append(node('span',(regKey==='mega'?'传说超级团体战':regions[regKey]||regKey)+'（'+listInReg.length+'）'),toggleBtn);
        const chips=node('div','','elite-sweep-chips');
        for(const entry of listInReg){
          const lock=pad.lock(), held=!!lock&&String(lock.zone)===entry.zid;
          const checked=sweepSelectedLegends.has(entry.zid)&&!held;
          const label=document.createElement('label');
          label.className='elite-sweep-chip'+(checked?' is-checked':'')+(entry.isOpen&&!held?'':' is-locked')+(held?' is-held':'');
          if(held)label.title=lock.text;
          const cb=document.createElement('input');
          cb.type='checkbox';
          cb.checked=checked;
          cb.disabled=held;
          cb.onchange=()=>{
            if(cb.checked)sweepSelectedLegends.add(entry.zid);
            else sweepSelectedLegends.delete(entry.zid);
            void chrome.storage.local.set({[sweepLegendsKey]:[...sweepSelectedLegends]}).catch(()=>{});
            renderSweepLists();
          };
          const shortName=entry.item.name.replace(/\s*\(Lv\.\d+\).*$/,'').trim();
          const best=bossBestTier(entry.item);
          const stg=Number(cleared.chromaStage?.[entry.zid])||0;
          const maxTier=entry.item.chroma?6:5;
          let badge;
          if(sweepCatchNormal?.checked&&entry.normSt&&entry.normSt!=='done'){
            if(entry.normalOpen)badge='没抓过';
            else if(entry.normSt==='closed'||entry.normSt==='wait')badge='没到时段';
            else if(entry.normSt==='sealed')badge='需解谜';
            else badge='未解锁';
          }else if(entry.item.noElite){
            badge=entry.isOpen&&stg>=2?'可捉异色':'暂不可打';
          }else{
            badge=!entry.isOpen
              ?'暂不可打'
              :(best<5?(best?`已过精英 ${best}`:''):(stg===2?'异色团体战':stg===1?'闪光挑战':'已通关'));
          }
          label.append(cb,node('span',shortName.replace('游走神兽 ','')));
          if(entry.item.mega)badge=cleared.eliteLock?.[entry.zid]?.text || (entry.normSt==='open'?'普通捕捉':badge||'精英挑战');
          if(cleared.isRoam?.[entry.zid])badge=['游走',badge].filter(Boolean).join(' · ');
          if(held)badge='🔒 留着垫球';
          if(badge)label.append(node('small',badge));
          window.SpiderSprite?.(label,cleared.openElite?.[entry.zid]||entry.zid);
          chips.append(label);
        }
        box.append(head,chips);
        lFrag.append(box);
      }
      if(!lEntries.length)lFrag.append(node('span','所有神兽均已捕获异色','elite-sweep-hint'));
      sweepLegendList.replaceChildren(lFrag);

      const gFrag=document.createDocumentFragment();
      for(const entry of gEntries){
        const checked=sweepSelectedLeagues.has(entry.key);
        const label=document.createElement('label');
        label.className='elite-sweep-chip'+(checked?' is-checked':'')+(entry.isOpen?'':' is-locked');
        const cb=document.createElement('input');
        cb.type='checkbox';
        cb.checked=checked;
        cb.onchange=()=>{
          if(cb.checked)sweepSelectedLeagues.add(entry.key);
          else sweepSelectedLeagues.delete(entry.key);
          void chrome.storage.local.set({[sweepLeaguesKey]:[...sweepSelectedLeagues]}).catch(()=>{});
          renderSweepLists();
        };
        const best=leagueBestTier(entry.key);
        const badge=!entry.isOpen?'未开放':best?`已过精英 ${best}`:'';
        label.append(cb,node('span',entry.reg.name));
        if(badge)label.append(node('small',badge));
        gFrag.append(label);
      }
      if(!gEntries.length)gFrag.append(node('span','所有精英联盟均已通关 5 阶','elite-sweep-hint'));
      sweepLeagueList.replaceChildren(gFrag);
      updateSweepStartLabel();
    }

    function rebuildClearedDropdowns(){
      if(!catalog)return;
      fillGroupedBosses(boss,catalog.legendBosses,true);
      updateChromaTier(boss,tier,catalog.legendBosses,true);
      fillLeagueRegions(catalog.leagueRegions||[]);
      updateLeagueTier();
      fillGroupedBosses(megaBoss,catalog.megaZoneBosses||[],true);
      updateChromaTier(megaBoss,megaTier,catalog.megaZoneBosses||[],true);
      renderSweepLists();
    }

    function renderDailyInfo(){
      if(activeMode==='candy'){
        const c=daily.candy;
        if(c?.type){
          const typeZh=catalog?.typeNames?.[c.type]||c.type;
          dailyInfo.replaceChildren(
            node('strong','今日糖果工厂 · '+typeZh+'属性日'),
            node('span',(c.day?'日期 '+c.day+' · ':'')+'按当天的属性和对手计算')
          );
        }else{
          dailyInfo.replaceChildren(
            node('strong','今日糖果工厂'),
            node('span','正在读取游戏今日属性日…（如长期未显示，请在游戏中打开一次活动页）')
          );
        }
        dailyInfo.hidden=false;
        return;
      }
      if(activeMode==='bloc'){
        const b=daily.bloc;
        if(b?.boss&&b?.taste){
          const bossName=catalog?.blocNames?.[b.boss]||b.name||('#'+b.boss);
          const tasteZh=catalog?.tasteNames?.[b.taste]||b.taste;
          dailyInfo.replaceChildren(
            node('strong','今日宝可方块首领 · #'+b.boss+' '+bossName),
            node('span',(b.day?'日期 '+b.day+' · ':'')+'今日口味：'+tasteZh+'（10 只实时输出队）')
          );
        }else{
          dailyInfo.replaceChildren(
            node('strong','今日宝可方块首领'),
            node('span','正在读取游戏今日首领与口味…（如长期未显示，请在游戏中打开一次活动页）')
          );
        }
        dailyInfo.hidden=false;
        return;
      }
      if(activeMode==='world_boss'){
        dailyInfo.replaceChildren(
          node('strong','世界首领 · 阿尔宙斯 #493 正式战'),
          node('span','6 只主力捕获战模拟（起始之间 · Lv.100）')
        );
        dailyInfo.hidden=false;
        return;
      }
      dailyInfo.hidden=true;
    }

    function syncVisibility(){
      const isSimple=activeMode==='candy'||activeMode==='bloc';
      for(const field of modeFields){
        const modes=field.dataset.modes.split(/\s+/);
        field.hidden=!modes.includes(activeMode);
      }
      const skipBox=byId('elite-sweep-skips');
      if(skipBox&&!skipBox.querySelector('li'))skipBox.hidden=true;
      const isTower=activeMode==='tower';
      grid.hidden=isSimple||isTower||activeMode==='world_boss'||activeMode==='sweep';
      // 对战塔里全部宝可梦都会进塔，挖矿中的也算，没有可以挑的
      form.querySelector('.elite-config-card').hidden=isTower;
      exclusionsWrap.hidden=isSimple;
      actionRow.classList.toggle('is-simple',isSimple);
      runsLabel.hidden=isSimple;
      const leftHidden=runsLabel.hidden&&hideClearedWrap.hidden&&activeMode!=='sweep';
      leftCol.hidden=leftHidden;
      actionRow.classList.toggle('is-single-col',leftHidden);
      const isSweep=activeMode==='sweep';
      byId('elite-mining-wrap').hidden=isSweep;
      submitRow.hidden=isSweep;
      applyBtn.hidden=isTower;
      submitRow.classList.toggle('is-single',isTower);
      if(isSweep)renderSweepLists();
      drawCard();
      renderDailyInfo();
    }

    function setMode(mode){
      activeMode=mode;
      void chrome.storage.local.set({[activeModeKey]:mode}).catch(()=>{});
      for(const tab of modeTabs)tab.setAttribute('aria-pressed',String(tab.dataset.mode===mode));
      const hideLabel=byId('elite-hide-cleared-label');
      if(hideLabel)hideLabel.textContent=mode==='league_elite'?'隐藏已挑战过的精英':'隐藏已有闪光';
      syncVisibility();
      result.replaceChildren();
      resetApplyBtn();
      if(mode==='sweep'&&autoGoRunning&&sweepMsg)setApplyMsg(...sweepMsg);
      if((mode==='candy'&&!daily.candy?.type)||(mode==='bloc'&&(!daily.bloc?.boss||!daily.bloc?.taste))){
        void refreshChoices();
      }
    }

    function renderChoices(focusKey){
      const query=search.value.trim().toLowerCase();
      const selected=choices.filter(choice=>excluded.has(choice.key));
      const allAvail=choices.filter(choice=>!excluded.has(choice.key)&&choice.searchText.includes(query));
      const MAX_SHOW=60;
      const available=allAvail.slice(0,MAX_SHOW);
      count.textContent='已禁用 '+selected.length+' 只';
      const rows=document.createDocumentFragment();
      let focus;
      for(const choice of [...selected,...available]){
        const label=document.createElement('label');
        const input=document.createElement('input');
        input.type='checkbox';
        input.checked=excluded.has(choice.key);
        input.dataset.key=choice.key;
        if(choice.key===focusKey)focus=input;
        const caption=node('span',choice.title);
        caption.append(node('small',choice.details));
        label.append(input,caption);
        rows.append(label);
      }
      if(allAvail.length>MAX_SHOW){
        rows.append(node('span','还有 '+(allAvail.length-MAX_SHOW)+' 只未展开，请输入关键字筛选。'));
      }
      if(!selected.length&&!available.length)rows.append(node('span',query?'没有匹配的宝可梦。':'暂无可选宝可梦。'));
      list.replaceChildren(rows);
      if(focus){
        if(excluded.has(focusKey))list.scrollTop=0;
        try{focus.focus({preventScroll:true});}catch{}
      }
    }

    // 「借助战」选了胜率门槛时，要为哪个目标去读能借的好友精灵；不能借的模式返回空
    function lendTargetOf({mode,boss:bossKey,region}){
      if(!Number(lendSelect.value))return null;
      if(mode==='league_elite')return {mode,region};
      const zoneId=Number(String(bossKey||'').split(':')[0])||0;
      if(mode==='mega_raid')return {mode,zoneId};
      return mode==='legend_elite'||mode==='legend_capture'?{mode:'legend_elite',zoneId}:null;
    }

    // 扫荡时游戏没有及时回应（电脑刚唤醒、页面卡住）就原地再问，回应了接着扫；点了停止就不再等
    async function untilAnswered(ask){
      let before=null;
      for(let miss=1;;miss++){
        try{
          const answer=await ask();
          if(before){
            status.textContent=before[0];
            setApplyMsg(before[1],before[2]);
            setLive({stuck:''});
          }
          return answer;
        }catch(error){
          if(!error.retryable||!autoGoRunning||autoGoStop)throw error;
          if(miss===2){
            before=[status.textContent,...sweepMsg||['','']];
            status.textContent='游戏暂时没有回应，恢复后会自动接着扫…';
            setApplyMsg(status.textContent);
            setLive({stuck:status.textContent});
          }
          await new Promise(resolve=>setTimeout(resolve,miss<4?700:3000));
        }
      }
    }
    async function askBox(options){
      const box=await send('mega-elite-box',{options});
      if(!Array.isArray(box?.mons)||((options.byHand||!autoGoRunning)&&!box.mons.length)){
        const error=Error(box?.error||'请打开游戏页，确认队伍或仓库有宝可梦。');
        error.retryable=!box||/暂未读到游戏数据|等待游戏载入仓库|游戏仓库暂不可用/.test(box.error||'');
        throw error;
      }
      return box;
    }
    // mine：玩家自己点的，游戏那边另记一份名单，不和正在跑的扫荡、垫球抢
    async function readBox(sweepTarget,lendTarget,task,mine=false){
      await saved;
      const options={includeMining:!task&&(activeMode==='tower'||activeMode!=='sweep'&&withMining)&&(mine||!autoGoRunning),
        sweepTarget,...(lendTarget?{lent:true,lendTarget}:{}),...(mine?{byHand:true}:{})};
      if(task?.mode==='mega_raid')options.taskRaidId=task.zoneId;
      const box=mine?await askBox(options):await untilAnswered(()=>askBox(options));
      if(box.daily){
        if(box.daily.candy?.type)daily.candy=box.daily.candy;
        if(box.daily.bloc?.boss&&box.daily.bloc?.taste)daily.bloc=box.daily.bloc;
        renderDailyInfo();
      }
      if(box.cleared){
        cleared={
          elite:box.cleared.elite||{},
          league:box.cleared.league||{},
          shinyCaught:box.cleared.shinyCaught||{},
          shinyFoes:box.cleared.shinyFoes||null,
          openElite:box.cleared.openElite||{},
          openChroma:box.cleared.openChroma||{},
          chromaStage:box.cleared.chromaStage||{},
          normalState:box.cleared.normalState||{},
          normalFoe:box.cleared.normalFoe||{},
          isRoam:box.cleared.isRoam||{},
          eliteLock:box.cleared.eliteLock||{},
          opensAt:box.cleared.opensAt||{},
          openLeague:box.cleared.openLeague||{}
        };
        rebuildClearedDropdowns();
      }
      if(sweepTarget||task||!mine&&autoGoRunning&&activeMode!=='sweep')return box;
      const seen=new Set();
      choices=(box.choices||[]).flatMap(({key,name,mining},index)=>{
        const mon=box.mons[index];
        if(typeof key!=='string'||!mon||mon.lent||seen.has(key))return [];
        seen.add(key);
        const title=(mon.shiny?'异色 ':'')+name;
        const details='Lv.'+mon.level+' · '+(mon.rank||0)+' 阶'+(mining?' · 挖矿中':'');
        const label=title+' · '+details;
        return [{key,label,title,details,searchText:(label+' #'+mon.id).toLowerCase()}];
      });
      renderChoices();
      return box;
    }

    async function refreshChoices(allowRetry=true){
      if(rosterBusy||simulating||(!allowRetry&&pendingApply))return;
      rosterBusy=true;
      exclusions.disabled=true;
      result.replaceChildren();
      resetApplyBtn();
      count.textContent='正在读取仓库…';
      try{
        await readBox(null,null,null,true);
        if(allowRetry&&(!daily.candy?.type||!daily.bloc?.boss)){
          clearTimeout(dailyRetryTimer);
          dailyRetryTimer=setTimeout(()=>{void refreshChoices(false);},1600);
        }
      }
      catch(error){count.textContent=error.message;}
      finally{rosterBusy=false;exclusions.disabled=false;}
    }

    refresh.onclick=()=>void refreshChoices();
    for(const button of miningBtns){
      button.onclick=()=>{
        const value=button.dataset.mining==='1';
        if(value===withMining)return;
        setMining(value);
        void chrome.storage.local.set({[withMiningKey]:value}).catch(()=>{});
        void refreshChoices();
      };
    }
    hideCleared.onchange=()=>{
      void chrome.storage.local.set({[hideClearedKey]:hideCleared.checked}).catch(()=>{});
      rebuildClearedDropdowns();
    };
    if(hideTiers){
      hideTiers.onchange=()=>{
        void chrome.storage.local.set({[hideTiersKey]:hideTiers.checked}).catch(()=>{});
        rebuildClearedDropdowns();
      };
    }
    applyBtn.onclick=async()=>{
      if(!pendingApply||simulating)return;
      const job=pendingApply, zone=job.mode==='world_boss'?493:Number(job.zoneId)||0;
      // 扫荡每打一个都要换队伍、禁招、借好友，这时候插进去会把它的弄乱
      if(autoGoRunning&&!soloOn){setApplyMsg('正在一键扫荡，它自己一直在换队伍。阵容先留着，停下来再点就能应用。','err',true);return;}
      if(autoGoRunning&&padZone&&zone===padZone){setApplyMsg('正在用它垫球，换了队伍会打乱。阵容先留着，垫完或者停下来再点。','err',true);return;}
      const padding=autoGoRunning;
      applyBtn.disabled=true;
      applyBtn.textContent='应用中…';
      setApplyMsg('正在写入游戏队伍…','',true);
      try{
        // 垫球中：不替玩家翻游戏页面，也先不动招式（垫球换首领时会还回去）
        const wantBan=!!autoBanToggle?.checked&&(job.mode==='legend_elite'||job.mode==='league_elite'), useAutoBan=wantBan&&!padding;
        const applied=await send('mega-elite-apply',{options:{...job,autoBan:useAutoBan,manualRestore:false,...(padding?{silent:true}:{})}});
        if(!applied?.applied)throw Error(applied?.error||'应用队伍失败，请重试。');
        // 那一支要是垫球等会儿要用的，到时候重新配
        if(zone)for(const key of padReady||[])if(Number(key.split(':')[1])===zone)padReady.delete(key);
        applyBtn.textContent='已应用';
        const banNote=applied.autoBanCount?'已自动同步 '+applied.autoBanCount+' 只宝可梦的推荐禁招，挑战结束后自动复原。':'';
        const okText='已将 '+applied.count+' 只宝可梦按推荐顺序放入'+(applied.label||'专属队伍')+'。'+banNote+
          (wantBan&&padding&&job.slots.some(slot=>slot.banKeys?.length)?'正在垫球，这次没有自动禁招，要禁的话停下来再应用一次。':'')+
          (applied.opened?'':'可在游戏对应界面查看已应用的配队。');
        if(!autoGoRunning)status.textContent=okText;
        setApplyMsg(okText,'ok',true);
      }catch(error){
        if(!autoGoRunning)status.textContent=error.message;
        setApplyMsg(error.message,'err',true);
        applyBtn.textContent='一键应用';
        applyBtn.disabled=false;
      }
    };
    search.oninput=()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{list.scrollTop=0;renderChoices();},120);};
    list.addEventListener('change',event=>{
      const {key}=event.target.dataset;
      if(!key)return;
      if(event.target.checked)excluded.add(key);
      else excluded.delete(key);
      void chrome.storage.local.set({[exclusionKey]:[...excluded]}).catch(()=>{});
      renderChoices(key);
    });
    for(const tab of modeTabs){
      tab.onclick=()=>{if(!simulating)setMode(tab.dataset.mode);};
    }

    function request(op,options,mine=false){
      if(!window.SpiderEliteLocalEngine?.call)return Promise.reject(Error('本地模拟引擎未就绪，请刷新重试。'));
      const begun=performance.now(), done=window.SpiderEliteLocalEngine.call(op,options,msg=>{if(mine)handSay(msg);else status.textContent=msg;}), by=()=>mine||!autoGoRunning?'elite':soloOn?'pad':'sweep';
      // 配队算了什么、多久、胜率多少、选了谁，出问题时照着就能重算
      if(op==='run')done.then(got=>window.SpiderNote?.(by(),'算配队 '+[options.mode,options.boss||options.region||'',options.tier?'第 '+options.tier+' 阶':''].filter(Boolean).join(' '),
        {胜率:got?.summary?.winRate,用时秒:Math.round((performance.now()-begun)/100)/10,候选:options.mons?.length,场数:options.runs,打法:options.strategy,队伍:got?.team?.map(mon=>mon.id+(mon.shiny?'闪':'')+' '+mon.level+'级'+(mon.rank?mon.rank+'阶':''))}),
        error=>window.SpiderNote?.(by(),'算配队没成功：'+(error?.message||error),{模式:options.mode,首领:options.boss,第几阶:options.tier}));
      return done;
    }

    function buildTeamTable(team,box,indices){
      const table=document.createElement('table');
      table.className='completed-table block-table elite-team-table';
      const head=table.createTHead().insertRow();
      for(const name of ['宝可梦','等级/阶数','禁用招式'])head.append(node('th',name));
      const body=table.createTBody();
      for(const mon of team){
        const rawIdx=Number.isInteger(mon.boxIndex)?indices?.[mon.boxIndex]:undefined;
        const isMining=Number.isInteger(rawIdx)&&!!box?.mons?.[rawIdx]?.mining;
        const lentBy=Number.isInteger(rawIdx)?box?.choices?.[rawIdx]?.lent:'';
        const row=body.insertRow();
        const tdName=node('td',(mon.shiny?'异色 ':'')+mon.name+(isMining?'（挖矿中）':'')+(lentBy?'（借助战·'+lentBy+'）':''),'elite-col-name');
        const dex=mon.id||box?.mons?.[rawIdx]?.id;
        if(dex)window.SpiderSprite?.(tdName,dex,!!mon.shiny);
        const tdLv=node('td','Lv.'+mon.level+'·'+mon.rank+'阶','elite-col-lv');
        const hasBan=Array.isArray(mon.ban)&&mon.ban.length>0;
        const tdBan=node('td',hasBan?mon.ban.join('、'):'—',hasBan?'elite-col-ban is-ban':'elite-col-ban');
        row.append(tdName,tdLv,tdBan);
      }
      return table;
    }

    // 游戏里关了「自动替换」：连着打好几场的会差很多，说清楚差多少
    function switchText(box,{mode,summary}){
      if(box?.autoSwitch!==false)return '';
      const off='您关着游戏设置里的「自动替换」', on='请到游戏设置里打开。';
      if(mode==='tower')return summary.switchOnFloor-summary.avgFloor>=1?off+'，打开后平均约能到 F'+Math.round(summary.switchOnFloor)+'。'+on:'';
      if(mode==='candy')return off+'，实际会比上面少几层。'+on;
      const {switchOnRate,avgRounds,switchOnRounds}=summary, winRate=summary.guess??summary.winRate;
      if(switchOnRate-winRate>=.02)return off+(summary.guess==null?'，打开后胜率约 '+pctFmt.format(switchOnRate):'，打开后胜率约能高 '+pctFmt.format(switchOnRate-winRate))+'。'+on;
      return switchOnRate>=winRate-.01&&avgRounds-switchOnRounds>=avgRounds*.08?off+'，打开后约少打 '+Math.round(avgRounds-switchOnRounds)+' 回合。'+on:'';
    }

    function renderResult({value,box,indices,lentNote}){
      const card=node('div','','elite-result-card');
      card.append(node('h3',value.title));
      const metrics=node('div','','elite-metrics');
      const s=value.summary||{};
      const isTower=value.mode==='tower', floor=n=>'F'+Number(n||0).toFixed(1).replace(/\.0$/,'');
      if(value.mode==='candy'||isTower){
        metrics.append(node('span','平均打到 '+floor(s.avgFloor),'elite-metric is-accent'));
        if(s.lowFloor&&s.highFloor)metrics.append(node('span','十次有八次在 '+(s.lowFloor===s.highFloor?floor(s.lowFloor)+' 上下':floor(s.lowFloor)+'–'+floor(s.highFloor)),'elite-metric'));
        for(const [key,rate] of Object.entries(s.milestones||{})){
          if(rate>.005&&rate<.995)metrics.append(node('span','到 '+key+' 的机会 '+pctFmt.format(rate),'elite-metric'));
        }
        metrics.append(node('span','模拟 '+(s.runs||0)+' 次','elite-metric'));
      }else if(value.mode==='bloc'){
        metrics.append(
          node('span','平均进度 '+Number(s.avgProgressSteps||0).toFixed(2)+' 档','elite-metric is-accent'),
          node('span','平均总伤 '+numFmt.format(s.avgTotalDamage||0),'elite-metric'),
          node('span',s.trueRuns?'用游戏程序打了 '+s.trueRuns+' 场':'模拟 '+(s.runs||0)+' 场','elite-metric')
        );
      }else{
        metrics.append(
          node('span',(s.trueRuns?'胜率 ':'估算胜率 ')+pctFmt.format(s.winRate||0),'elite-metric is-accent'),
          node('span',s.trueRuns?'用游戏程序实打 '+s.trueRuns+' 场':'模拟 '+(s.runs||0)+' 场','elite-metric')
        );
        if(typeof s.avgSurvivors==='number'){
          metrics.append(node('span','平均存活 '+s.avgSurvivors.toFixed(1)+' 只','elite-metric'));
        }
        if(s.avgRounds)metrics.append(node('span','平均 '+s.avgRounds.toFixed(0)+' 回合','elite-metric'));
      }
      card.append(metrics);
      const alertInfo=value.banOptAlert;
      // 对战塔的表里是现在已有的禁招，不算建议
      const bannedMons=isTower?[]:(value.team||[]).filter(m=>Array.isArray(m.ban)&&m.ban.length>0);
      if(alertInfo||bannedMons.length){
        const boxEl=node('div','','elite-ban-alert');
        const gainText=alertInfo&&alertInfo.beforeText&&alertInfo.afterText
          ?s.trueRuns?(alertInfo.deltaText?`（${alertInfo.deltaText}）`:''):`（${alertInfo.comparedLabel||'不禁招'} ${alertInfo.beforeText} → ${alertInfo.afterText}${alertInfo.deltaText?'，'+alertInfo.deltaText:''}）`
          :'';
        boxEl.append(node('div','建议禁用的招式'+gainText,'elite-ban-alert-title'));
        const list=alertInfo?.items?.length
          ?alertInfo.items.map(it=>it.text).filter(Boolean)
          :bannedMons.map(m=>`${m.name} 禁用 ${m.ban.join('、')}`);
        if(list.length)boxEl.append(node('div',list.join('；'),'elite-ban-alert-body'));
        card.append(boxEl);
      }
      const switchNote=switchText(box,value);
      if(switchNote){
        const line=node('p',switchNote,'elite-result-note');
        line.dataset.tone='warn';
        card.append(line);
      }
      if(isTower){
        card.append(node('p','按这一周固定的对手和您现在的禁招计算，共 '+s.fullBoxCount+' 只入塔，挖矿中的也算。成绩取这一周最高的一次，多冲几次能接近 '+floor(s.highFloor)+'。最先上场的 12 只：','elite-result-note'));
      }
      card.append(buildTeamTable(value.team,box,indices));

      if(s.fellBack)card.append(node('p','胜率到不了 95%，这次按稳定选队。','elite-result-note'));
      if(!isTower)card.append(node('p','搜索候选 '+value.count+' 项'+(value.omitted?' · 模拟站暂未收录 '+value.omitted+' 项':'')+(withMining?' · 已算上挖矿中的':'')+'。','elite-result-note'));

      if(value.banReview&&!value.banReview.kept)card.append(node('p','禁招另打 300 场复核过，没有明显提升，不用禁。','elite-result-note'));
      if(lentNote)card.append(node('p',lentNote,'elite-result-note'));
      if(s.trueRuns&&value.mode!=='bloc')card.append(node('p','胜率是用游戏自己的程序、按现在的天气'+(s.sky?'（'+s.sky+'）':'')+'实打出来的。'+(s.swapped?'几支接近的队伍都实打过，这支最高。':''),'elite-result-note'));
      else if(s.trueNote){
        const line=node('p','这次没能用游戏程序实打，胜率是估算的，胜负难料的首领可能偏高。原因：'+s.trueNote,'elite-result-note');
        line.dataset.tone='warn';
        card.append(line);
      }

      if(value.mode!=='tower'){
        const maxSlots=value.mode==='bloc'?10:6;
        const slots=value.team.map(mon=>({index:Number.isInteger(mon.boxIndex)?indices[mon.boxIndex]:undefined,id:mon.id,shiny:!!mon.shiny,banKeys:Array.isArray(mon.banKeys)?mon.banKeys:[]}));
        const matched=slots.length>0&&slots.length<=maxSlots&&new Set(slots.map(slot=>box.choices?.[slot.index]?.key??slot.index)).size===slots.length
          &&slots.every(slot=>Number.isInteger(slot.index)&&box.mons[slot.index]?.id===slot.id&&box.mons[slot.index].shiny===slot.shiny);
        if(matched){
          pendingApply={rosterId:box.rosterId,slots,mode:value.mode==='legend_capture'?'legend_elite':value.mode,zoneId:value.zoneId,region:value.region,
            ...(slots.some(slot=>box.mons[slot.index].lent)?{lent:true}:{})};
          applyBtn.textContent='一键应用';
          applyBtn.disabled=false;
          applyBtn.title='用推荐阵容替换该模式的专属队伍';
        }else{
          resetApplyBtn();
          applyBtn.title='无法定位推荐个体，请重新模拟。';
        }
      }else{
        resetApplyBtn();
      }

      result.replaceChildren(card);
      if(isTower)void window.SpiderTowerPen(card,{value,box,send});
    }

    load.onclick=async()=>{
      load.disabled=true;
      status.textContent='正在初始化本地引擎…';
      try{
        const data=await request('list');
        if(!data?.legendBosses?.length)throw Error('本地引擎没有提供有效的配队数据。');
        catalog=data;

        rebuildClearedDropdowns();

        setMode(activeMode);
        form.hidden=false;
        launch.hidden=true;
        status.textContent='';
        void refreshChoices();
      }catch(error){
        frame?.remove();
        status.textContent=error.message;
      }finally{
        load.disabled=false;
      }
    };

    boss.onchange=()=>updateChromaTier(boss,tier,catalog?.legendBosses);
    leagueRegion.onchange=()=>updateLeagueTier();
    megaBoss.onchange=()=>updateChromaTier(megaBoss,megaTier,catalog?.megaZoneBosses);
    form.addEventListener('change',event=>{
      if(event.target===autoBanToggle||event.target===skipGemToggle||event.target===form||event.target===sweepCatchNormal||event.target===sweepCatchShiny)return;
      result.replaceChildren();resetApplyBtn();
    });

    function collectOptions(){
      const base={mode:activeMode,runs:Number(runs.value)||300};
      if(activeMode==='legend_elite'){
        if(!tier.value||tier.selectedOptions[0]?.disabled)throw Error('请选择有效的传说挑战难度。');
        return {...base,mode:tier.value==='0'?'legend_capture':'legend_elite',boss:boss.value,tier:Number(tier.value)};
      }
      if(activeMode==='league_elite')return {...base,region:leagueRegion.value,tier:Number(leagueTier.value)};
      if(activeMode==='mega_raid')return {...base,boss:megaBoss.value,tier:Number(megaTier.value)};
      if(activeMode==='world_boss')return {mode:'world_boss',runs:Number(runs.value)||300};
      if(activeMode==='candy')return {mode:'candy',candyType:daily.candy?.type||'',candyDay:daily.candy?.day||'',candyMaxDex:daily.candy?.maxDex||0};
      if(activeMode==='bloc')return {mode:'bloc',blocBossId:daily.bloc?.boss||0,blocTaste:daily.bloc?.taste||''};
      if(activeMode==='tower')return {mode:'tower'};
      return base;
    }

    /* ---------- 实打复核 ---------- */
    // 模拟核心挑好队伍后，用游戏自己的程序把它打几百场，显示和比较都以实打的为准；没打成就保留估算的
    function trueTarget({mode,boss,tier,region,blocBossId,blocTaste}){
      if(mode==='league_elite')return {region,tier};
      if(mode==='world_boss')return {zoneId:493,tier:0};
      if(mode==='bloc')return {bloc:{day:daily.bloc?.day||'',boss:blocBossId,taste:blocTaste}};
      const zoneId=Number(String(boss||'').split(':')[0])||0;
      if(!zoneId||!['legend_elite','legend_capture','mega_raid'].includes(mode)||mode==='legend_capture'&&cleared.isRoam?.[zoneId])return null;
      return {zoneId,tier:mode==='legend_capture'?0:Number(tier)||(mode==='mega_raid'?1:0)};
    }
    // teams：几支队伍，每只写 {index,ban?,level?,rank?}，index 是仓库里的序号。扫荡时少打一些
    const askTrue=(box,target,teams,mine=false)=>{const quick=autoGoRunning&&!mine;return send('mega-elite-true',{options:{rosterId:box.rosterId,target,teams,runs:quick?200:400,ms:quick?3000:6000}});};
    async function trueRate(found,options,mine=false){
      const {box,indices,value}=found, target=trueTarget(options);
      if(!target)return found;
      const teams=[value.team,...target.bloc?[]:value.others||[]].filter(team=>team.length&&team.every(mon=>Number.isInteger(mon.boxIndex)));
      if(teams[0]!==value.team)return found;
      // 没开自动禁招、又没推荐禁招的，按它现在的禁招打
      const banned=mon=>!options.keepBans&&options.mode!=='mega_raid'&&options.mode!=='bloc'&&!box.mons[indices[mon.boxIndex]]?.lent
        &&(autoBanToggle?.checked||(mine||!autoGoRunning)&&mon.banKeys?.length);
      if(mine)handSay('正在用游戏程序实打，核对胜率…');else status.textContent='正在用游戏程序实打，核对胜率…';
      const reply=await askTrue(box,target,teams.map(team=>team.map(mon=>({index:indices[mon.boxIndex],...banned(mon)?{ban:mon.banKeys||[]}:{}}))),mine);
      const {summary}=value;
      if(!reply?.runs){summary.trueNote=(reply?.error||(reply?.blocked?'游戏不让这支队伍进场':'游戏页没有回应'))+'。';return found;}
      summary.trueRuns=reply.runs;
      summary.sky=reply.sky||'';
      if(target.bloc){summary.avgProgressSteps=reply.steps;summary.avgTotalDamage=reply.damage;return found;}
      summary.guess=summary.winRate;
      summary.winRate=reply.win/reply.runs;
      if(reply.index){
        value.team=teams[reply.index];
        value.banOptAlert=value.banReview=null;
        summary.swapped=true;
        delete summary.avgSurvivors;delete summary.avgRounds;
      }
      return {...found,winRate:summary.winRate};
    }

    async function runTeam(options,box,{useExclusions=true,onReady,mine=false}={}){
      const indices=box.mons.flatMap((_,index)=>useExclusions&&excluded.has(box.choices?.[index]?.key)?[]:[index]);
      if(!indices.length)return {box,indices};
      onReady?.(indices.length);
      const groupMap=new Map();
      const groups=indices.map(index=>{
        const key=box.choices?.[index]?.key??index;
        if(!groupMap.has(key))groupMap.set(key,groupMap.size);
        return groupMap.get(key);
      });
      const value=await request('run',{...options,strategy,autoSwitch:box.autoSwitch,mons:indices.map(index=>box.mons[index]),groups,bonus:box.bonus},mine);
      return trueRate({box,indices,value,winRate:Number(value?.summary?.winRate)||0},options,mine);
    }

    // 自己的队伍胜率低于所选门槛时，才读取好友助战再算一次；胜率更高才换成带助战的结果
    async function considerLent(own,options,lendTarget,{sweepTarget,stopped,onStage,mine=false}={}){
      const rate=Number(lendSelect.value);
      if(!lendTarget||!rate||!own.value)return own;
      const ownText='只用自己的宝可梦胜率 '+pctFmt.format(own.winRate);
      if(own.winRate>=rate/100)return {...own,lentNote:ownText+'，不低于 '+rate+'%，没有借助战。'};
      onStage?.(ownText+'，低于 '+rate+'%，正在加入好友助战再算一次…');
      const low=ownText+'，低于 '+rate+'%';
      let box;
      try{box=await readBox(sweepTarget,lendTarget,null,mine);}
      catch(error){
        if(error.retryable)throw error;
        return {...own,lentNote:low+'；'+error.message.replace(/。$/,'')+'，本次没有借助战。'};
      }
      // 重读仓库后旧的序号作废，把自己的阵容换算到新序号上
      const moved=new Map(box.mons.flatMap((mon,index)=>mon.lent?[]:[[box.choices?.[index]?.key,index]]));
      const kept={...own,box,indices:own.indices.map(index=>moved.get(own.box.choices?.[index]?.key))};
      const tail=box.lent?.note||'';
      if(!box.lent?.count)return {...kept,lentNote:low+'；'+(box.lent?.reason||'没有可借的好友助战')+'，本次没有借助战。'+tail};
      if(stopped?.())return kept;
      const lent=await runTeam(options,box,{mine});
      const borrowed=lent.value?.team.some(mon=>Number.isInteger(mon.boxIndex)&&box.mons[lent.indices[mon.boxIndex]]?.lent);
      if(!borrowed||lent.winRate<=own.winRate)
        return {...kept,lentNote:low+'；加入 '+box.lent.count+' 只可借的好友助战后没有提高，仍用自己的队伍。'+tail};
      return {...lent,lentNote:low+'；借助战后提高到 '+pctFmt.format(lent.winRate)+'。借来的打赢这一关后归还，当天不能再借同一只。'+tail};
    }

    form.onsubmit=async event=>{
      event.preventDefault();
      if(rosterBusy||simulating)return;
      clearTimeout(dailyRetryTimer);
      simulating=byHand=true;
      // 扫荡、垫球的停止按钮一直能点
      const controls=[...form.querySelectorAll('button,select,input,fieldset')].filter(el=>el!==autoGoBtn||!autoGoRunning);
      controls.forEach(el=>{el.disabled=true;});
      result.replaceChildren();
      resetApplyBtn();
      handSay('正在读取当前游戏仓库…');
      try{
        const box=await readBox(null,null,null,true);
        // 读完仓库后，隐藏已通关的目标可能换了首领，所以这时才取选项
        const options=collectOptions();
        const useExclusions=!['candy','bloc','tower'].includes(activeMode);
        const own=await runTeam(options,box,{useExclusions,mine:true,onReady:count=>handSay('正在搜索 '+count+' 只宝可梦的最优阵容…')});
        if(!own.indices.length)throw Error('当前仓库的宝可梦已全部禁用，请取消一部分勾选。');
        renderResult(await considerLent(own,options,lendTargetOf(options),{mine:true,onStage:handSay}));
        handSay('');
      }catch(error){
        handSay(error.message,'err');
        if(!autoGoRunning&&error.message.startsWith('模拟超时')){
          form.hidden=true;
          launch.hidden=false;
        }
      }finally{
        simulating=byHand=false;
        controls.forEach(el=>{el.disabled=false;});
        if(!autoGoRunning)updateSweepStartLabel();
        if(!pendingApply)applyBtn.disabled=true;
        updateChromaTier(boss,tier,catalog?.legendBosses);
        updateLeagueTier();
        updateChromaTier(megaBoss,megaTier,catalog?.megaZoneBosses);
      }
    };

    // ---------- 最低养成 ----------
    const raiseBtn=byId('elite-raise-btn'), raiseStatus=byId('elite-raise-status'), raiseResult=byId('elite-raise-result');
    const raiseRates=[...document.querySelectorAll('[data-raise-rate]')];
    let raising=false, raiseStop=false;
    for(const button of raiseRates)button.onclick=()=>{
      if(!raising)for(const other of raiseRates)other.setAttribute('aria-pressed',String(other===button));
    };
    const sayRaise=text=>{raiseStatus.textContent=text;raiseStatus.hidden=!text;};
    const bigNumber=value=>value>=1e8?(value/1e8).toFixed(1)+' 亿':value>=1e4?Math.round(value/1e4)+' 万':String(Math.round(value));
    function renderRaise(plan,info,title){
      const {costTable}=window.SpiderEliteRaise, cost=costTable(info.xp), list=node('ul','','elite-raise-list');
      const candy=info.candies[0], candies=xp=>Math.ceil(xp/candy.xp);
      for(const mon of plan.team){
        const {src}=mon, one=cost(src,mon.level,mon.rank), row=node('li'), name=node('span','','elite-raise-name');
        window.SpiderSprite?.(name,src.id,src.shiny);
        name.append(node('strong',(src.shiny?'异色 ':'')+src.name));
        const changed=one.xp>0||one.gems>0;
        const step=node('span','','elite-raise-step');
        step.append(node('span','Lv.'+src.level+(src.rank?'·'+src.rank+' 阶':'')));
        if(changed)step.append(node('b','→ Lv.'+mon.level+(mon.rank?'·'+mon.rank+' 阶':'')));
        const gems=info.gems[src.uid]||[];
        row.append(name,step,node('small',!changed?'不用练':[
          one.xp&&'超大经验糖果约 '+candies(one.xp)+' 个',
          one.gems&&gems.map(gem=>gem.name).join('或')+' '+one.gems+' 颗（有 '+gems.reduce((sum,gem)=>sum+gem.have,0)+'）'
        ].filter(Boolean).join('，')));
        row.dataset.changed=String(changed);
        list.append(row);
      }
      raiseResult.replaceChildren(node('p',title,'elite-raise-title'),list,node('p',
        '一共要 '+bigNumber(plan.total.xp)+' 经验，约 '+candies(plan.total.xp)+' 个超大经验糖果（有 '+candy.have+' 个）'+
        (plan.total.gems?'，宝石 '+plan.total.gems+' 颗。每升一阶，等级会回到 5 级重新练，这部分经验已经算进去':'')+'。','quiet'));
    }
    raiseBtn.onclick=async()=>{
      if(raising){raiseStop=true;raiseBtn.disabled=true;return;}
      if(simulating||rosterBusy){sayRaise('正在模拟，等它结束再算。');return;}
      const target=Number(raiseRates.find(button=>button.getAttribute('aria-pressed')==='true').dataset.raiseRate)/100;
      raising=simulating=byHand=true;
      raiseStop=false;
      raiseBtn.textContent='停止计算';
      raiseBtn.classList.replace('primary','danger');
      raiseResult.replaceChildren();
      sayRaise('正在读取仓库…');
      const others=[...form.querySelectorAll('button,select,input')].filter(el=>el!==raiseBtn&&!el.disabled&&(el!==autoGoBtn||!autoGoRunning));
      others.forEach(el=>{el.disabled=true;});
      try{
        const box=await readBox(null,null,null,true), options=collectOptions(), info=await send('mega-elite-box',{options:{raiseInfo:[]}});
        if(!info?.xp)throw Error('读不到升级需要的经验，请刷新游戏页再试。');
        const mons=box.mons.flatMap((mon,index)=>{
          const choice=box.choices[index];
          return mon.lent||excluded.has(choice.key)?[]:[{...mon,uid:choice.key,name:choice.name}];
        });
        if(!mons.length)throw Error('仓库里没有可以用的宝可梦。');
        let steps=0;
        const ask=(op,extra,list)=>{
          const groups=new Map(), group=list.map(mon=>{
            if(!groups.has(mon.uid))groups.set(mon.uid,groups.size);
            return groups.get(mon.uid);
          });
          return window.SpiderEliteLocalEngine.call(op,{...options,...extra,autoSwitch:box.autoSwitch,groups:group,bonus:box.bonus,
            mons:list.map(({id,level,rank,shiny,taste})=>({id,level,rank,shiny,taste}))});
        };
        // 试的时候用模拟核心，下结论前用游戏程序实打
        const target1=trueTarget(options), place=new Map(box.choices.map((choice,index)=>[choice.key,index]));
        const real=async team=>{
          if(!target1)return null;
          const reply=await askTrue(box,target1,[team.map(({uid,level,rank})=>({index:place.get(uid),level,rank}))],true);
          return reply?.runs?reply.win/reply.runs:null;
        };
        const planFor=goal=>window.SpiderEliteRaise.plan({
          mons,target:goal,xp:info.xp,stopped:()=>raiseStop,
          progress:text=>sayRaise(text+'…（已试 '+steps+' 种）'),
          search:async list=>{
            steps++;
            const value=await ask('run',{runs:100,quick:true},list);
            return {win:value.summary.winRate,picks:value.team.map(mon=>mon.boxIndex)};
          },
          measure:async(team,final)=>{
            steps++;
            const win=final?await real(team):null;
            return win!=null?win+goal-target:(await ask('measure',{runs:final?1000:300,seed:final?8123:5003},team)).winRate;
          }
        });
        // 估的说现在就能打，实打却不够：差多少就把目标提高多少，重新算
        let goal=target, plan;
        for(let round=0;round<3;round++){
          plan=await planFor(goal);
          if(plan.state!=='ready'){if(plan.win!=null)plan.win-=goal-target;break;}
          const win=await real(plan.team);
          if(win==null)break;
          const guess=plan.win;
          plan.win=win;
          if(win>=target-.01)break;
          goal=Math.min(.995,guess+target-win);
        }
        if(plan.state==='plan'&&plan.nowTeam)plan.now=await real(plan.nowTeam)??plan.now;
        const want=pctFmt.format(target);
        if(plan.state==='ready')sayRaise((plan.win>=target-.01?'现在的仓库就能打，胜率约 ':'现在最好的队伍胜率约 ')+pctFmt.format(plan.win)+'。点上面的「开始模拟」看阵容。');
        else if(plan.state==='impossible')sayRaise('现有的宝可梦全部练到 100 级、5 阶，胜率也只有约 '+pctFmt.format(plan.win)+'，到不了 '+want+'。');
        else{
          const cost=await send('mega-elite-box',{options:{raiseInfo:plan.team.map(mon=>mon.src.uid)}});
          renderRaise(plan,cost?.xp?cost:info,'胜率 '+pctFmt.format(plan.now)+' → 约 '+pctFmt.format(plan.win));
          sayRaise('');
        }
      }catch(error){
        sayRaise(error.stopped?'已停止计算。':error.message);
      }finally{
        raising=simulating=byHand=false;
        others.forEach(el=>{el.disabled=false;});
        raiseBtn.disabled=false;
        raiseBtn.textContent='算最低养成';
        raiseBtn.classList.replace('danger','primary');
        if(!pendingApply)applyBtn.disabled=true;
        updateChromaTier(boss,tier,catalog?.legendBosses);
        updateLeagueTier();
        updateChromaTier(megaBoss,megaTier,catalog?.megaZoneBosses);
        updateSweepStartLabel();
      }
    };

    // 由战斗任务在出发前调用，一次只处理当前的首领或日常。
    const taskSlots=found=>found.value?.team?.map(mon=>({
      index:found.indices[mon.boxIndex],id:mon.id,shiny:!!mon.shiny,banKeys:[]
    }));
    async function teamForRaid(target,box){
      const {mode,zoneId,foe,tier}=target;
      const options={mode,boss:zoneId+':'+foe,tier,runs:300,keepBans:true};
      if(!catalog?.megaZoneBosses?.some(item=>item.key===options.boss))return {error:'模拟里还没有这个首领'};
      const found=await runTeam(options,box),slots=taskSlots(found);
      if(!slots?.length)return {error:'没有可以用的宝可梦'};
      const byUid=new Map(box.choices.map((item,index)=>[item.key,index]));
      const now=(box.currentTeam||[]).map(uid=>byUid.get(uid)).filter(index=>index!=null);
      const measure=indices=>request('measure',{...options,runs:1000,seed:8123,strategy,autoSwitch:box.autoSwitch,
        mons:indices.map(index=>box.mons[index]),groups:indices.map((_,i)=>i),bonus:box.bonus});
      const best=await measure(slots.map(slot=>slot.index)),old=now.length?await measure(now):null;
      // 要不要换掉现在的队伍，用游戏程序各打一批来定
      const truth=async indices=>{
        const reply=await askTrue(box,{zoneId,tier:tier||1},[indices.map(index=>({index}))]);
        return reply?.runs?reply.win/reply.runs:null;
      };
      const bestTrue=await truth(slots.map(slot=>slot.index)),oldTrue=old&&bestTrue!=null?await truth(now):null;
      if(bestTrue!=null&&(!old||oldTrue!=null)){best.winRate=bestTrue;if(old)old.winRate=oldTrue;}
      const quicker=strategy==='fast'&&old?.winRate>=.95&&best.rounds<old.rounds*.95;
      const keep=!!old&&!quicker&&old.winRate>=best.winRate-.02;
      const win=keep?old.winRate:best.winRate;
      const lend=lendTargetOf(options);
      let rosterId=box.rosterId;
      if(lend){
        const scope={mode,zoneId},own=await runTeam(options,await readBox(scope));
        const result=await considerLent(own,options,lend,{sweepTarget:scope});
        const borrowed=taskSlots(result);
        if(borrowed?.some(slot=>result.box.mons[slot.index]?.lent)&&result.winRate>win){
          const reply=await send('mega-elite-apply',{options:{rosterId:result.box.rosterId,slots:borrowed,lent:true,mode,zoneId,silent:true,autoBan:false}});
          if(reply?.applied)return {win:result.winRate,applied:true,borrowed:true};
        }
        if(!keep&&win){
          // 读取助战后旧快照已失效，按原队员重新定位。
          const fresh=await readBox(null,null,target);
          const indexes=new Map(fresh.choices.map((item,index)=>[item.key,index]));
          rosterId=fresh.rosterId;
          for(const slot of slots)slot.index=indexes.get(box.choices[slot.index].key);
          if(slots.some(slot=>slot.index==null))return {error:'队员已变化，请重试'};
        }
      }
      if(keep||!win)return {win,kept:keep};
      const reply=await send('mega-elite-apply',{options:{rosterId,slots,mode,zoneId,silent:true,autoBan:false}});
      return reply?.applied?{win,applied:true}:{win,error:reply?.error||'没有回应'};
    }
    window.SpiderElitePanel.teamForTask=async target=>{
      const busy=()=>simulating||rosterBusy||autoGoRunning||raising;
      for(let i=0;i<40&&busy();i++)await new Promise(resolve=>setTimeout(resolve,500));
      if(busy())return {error:'面板正忙'};
      const {mode}=target;
      if(!['mega_raid','world_boss','candy','bloc'].includes(mode))return {error:'不支持的战斗任务'};
      simulating=true;
      try{
        if(!catalog&&!load.disabled)await load.onclick();
        const box=await readBox(null,null,target);
        if(mode==='mega_raid')return await teamForRaid(target,box);
        const options={mode,keepBans:true};
        if(mode==='candy')Object.assign(options,{candyType:daily.candy?.type||'',candyDay:daily.candy?.day||'',candyMaxDex:daily.candy?.maxDex||0});
        if(mode==='bloc')Object.assign(options,{blocBossId:daily.bloc?.boss||0,blocTaste:daily.bloc?.taste||''});
        if(mode==='world_boss')options.runs=300;
        const slots=taskSlots(await runTeam(options,box,{useExclusions:mode==='world_boss'}));
        if(!slots?.length)return {error:'没有可以用的宝可梦'};
        const reply=await send('mega-elite-apply',{options:{rosterId:box.rosterId,slots,mode,silent:true,autoBan:false}});
        return reply?.applied?{applied:true,count:slots.length}:{error:reply?.error||'没有回应'};
      }finally{
        simulating=false;
        if(!pendingApply)applyBtn.disabled=true;
        updateChromaTier(boss,tier,catalog?.legendBosses);
        updateLeagueTier();
        updateChromaTier(megaBoss,megaTier,catalog?.megaZoneBosses);
        updateSweepStartLabel();
      }
    };

    // 扫荡中也能改，从下一次配队起生效
    const changeRate=(pct,any)=>{
      setRate(pct,any);
      void chrome.storage.local.set({[sweepRateKey]:minRate,[anyRateKey]:any}).catch(()=>{});
      if(!autoGoRunning)updateSweepStartLabel();
    };
    rateInput.onchange=()=>changeRate(rateInput.value===''?minRate:rateInput.value,false);
    rateAny.onclick=()=>changeRate(minRate,autoGoThreshold>0);
    runs.onchange=()=>{
      void chrome.storage.local.set({[runsKey]:runs.value}).catch(()=>{});
    };

    if(sweepCatchNormal){
      sweepCatchNormal.onchange=()=>{
        updateSweepHint();
        void chrome.storage.local.set({[sweepCatchNormalKey]:sweepCatchNormal.checked}).catch(()=>{});
        renderSweepLists();
      };
    }
    if(sweepCatchShiny){
      sweepCatchShiny.onchange=()=>{
        updateSweepHint();
        void chrome.storage.local.set({[sweepCatchShinyKey]:sweepCatchShiny.checked}).catch(()=>{});
      };
    }
    if(autoBanToggle){
      autoBanToggle.onchange=()=>{
        void chrome.storage.local.set({[autoBanKey]:autoBanToggle.checked}).catch(()=>{});
      };
    }
    for(const button of strategyBtns){
      button.onclick=()=>{
        setStrategy(button.dataset.strategy);
        void chrome.storage.local.set({[strategyKey]:strategy}).catch(()=>{});
        form.dispatchEvent(new Event('change'));
      };
    }
    for(const button of streakBtns){
      button.onclick=()=>{
        setStreakLimit(button.dataset.streak);
        void chrome.storage.local.set({[streakKey]:streakLimit}).catch(()=>{});
        form.dispatchEvent(new Event('change'));
      };
    }
    lendSelect.onchange=()=>{
      void chrome.storage.local.set({[lendRateKey]:Number(lendSelect.value)}).catch(()=>{});
    };
    if(skipGemToggle){
      skipGemToggle.onchange=()=>{
        void chrome.storage.local.set({[skipGemKey]:skipGemToggle.checked}).catch(()=>{});
      };
    }
    if(sweepLegendAll){
      sweepLegendAll.onclick=()=>{
        for(const e of getSweepLegendEntries())sweepSelectedLegends.add(e.zid);
        void chrome.storage.local.set({[sweepLegendsKey]:[...sweepSelectedLegends]}).catch(()=>{});
        renderSweepLists();
      };
    }
    if(sweepLegendClear){
      sweepLegendClear.onclick=()=>{
        sweepSelectedLegends.clear();
        void chrome.storage.local.set({[sweepLegendsKey]:[]}).catch(()=>{});
        renderSweepLists();
      };
    }
    if(sweepLeagueAll){
      sweepLeagueAll.onclick=()=>{
        for(const e of getSweepLeagueEntries())sweepSelectedLeagues.add(e.key);
        void chrome.storage.local.set({[sweepLeaguesKey]:[...sweepSelectedLeagues]}).catch(()=>{});
        renderSweepLists();
      };
    }
    if(sweepLeagueClear){
      sweepLeagueClear.onclick=()=>{
        sweepSelectedLeagues.clear();
        void chrome.storage.local.set({[sweepLeaguesKey]:[]}).catch(()=>{});
        renderSweepLists();
      };
    }

    const longText=ms=>{const min=Math.max(1,Math.round(ms/60000)),hours=Math.floor(min/60);return hours>=10?hours+' 小时':hours?hours+' 小时'+(min%60?' '+min%60+' 分':''):min+' 分钟';};
    /* ---------- 垫球：算每只多久抛一球 ----------
     * 先模拟出打得快的几支队伍，再用游戏自己的程序各打几轮，挑抛球最快的那支 */
    const zoneOf=one=>one.type==='raid'?{raid:one.reg,foe:one.foe}:{zoneId:one.zone,tier:one.tier};
    // forSolo：「垫球」页来算的。团闪借不借好友两页各有开关，算的时候也照各自的
    async function measureOne(one,forSolo=false){
      if(one.type==='raid'){
        const got=await send('mega-pad',{op:'pace',target:zoneOf(one),ms:4000,solo:forSolo}), base={foe:one.foe,team:null,lent:got?.lent,friends:got?.friends||0};
        return got?.balls?{...base,cost:got.steps/got.balls+3,lost:got.lost/(got.lost+got.balls)}:{...base,bad:got?.error||'打不过'};
      }
      const box=await readBox({mode:one.type==='mega'?'mega_raid':'legend_elite',zoneId:one.zone});
      const indices=box.mons.flatMap((_,index)=>excluded.has(box.choices?.[index]?.key)?[]:[index]);
      if(!indices.length)return {foe:one.foe,bad:'没有可以上阵的'};
      const groupMap=new Map(), groups=indices.map(index=>{const key=box.choices?.[index]?.key??index;if(!groupMap.has(key))groupMap.set(key,groupMap.size);return groupMap.get(key);});
      const boss=one.zone+':'+one.foe, base=one.type==='arceus'?{mode:'world_boss'}:one.type==='mega'?{mode:'mega_raid',boss,tier:one.tier===7?0:6}:one.tier===6?{mode:'legend_elite',boss,tier:6}:{mode:'legend_capture',boss};
      const value=await request('run',{...base,runs:300,strategy:'fast',autoSwitch:box.autoSwitch,mons:indices.map(index=>box.mons[index]),groups,bonus:box.bonus});
      const teams=[value.team,...value.others||[]].filter(team=>team?.length&&team.every(mon=>Number.isInteger(mon.boxIndex))).map(team=>team.map(mon=>indices[mon.boxIndex]));
      if(!teams.length)return {foe:one.foe,bad:'配不出队伍'};
      const got=await send('mega-pad',{op:'pace',rosterId:box.rosterId,target:zoneOf(one),teams:teams.map(team=>team.map(index=>({index}))),ms:4000});
      if(!got?.balls)return {foe:one.foe,bad:got?.error?got.error:got?.blocked?'游戏不让这支队伍进场':'打不过'};
      return {foe:one.foe,cost:got.steps/got.balls+3,lost:got.lost/(got.lost+got.balls),team:teams[got.index].map(index=>box.choices[index].key)};
    }
    async function applyTeam(one,uids,ask){
      const box=await readBox({mode:one.type==='mega'?'mega_raid':'legend_elite',zoneId:one.zone}), at=new Map((box.choices||[]).map((choice,index)=>[choice.key,index])), slots=uids.map(uid=>at.get(uid));
      if(slots.some(index=>index===undefined))return {error:'队伍里有的不在了'};
      const reply=await ask('mega-elite-apply',{options:{rosterId:box.rosterId,slots:slots.map(index=>({index,id:box.mons[index].id,shiny:!!box.mons[index].shiny,banKeys:[]})),mode:one.type==='mega'?'mega_raid':'legend_elite',zoneId:one.zone,silent:true,autoBan:false,manualRestore:true}});
      return reply?.applied?{ok:true}:{error:reply?.error||'游戏没有回应'};
    }
    async function measurePads(targets,{onRow,stopped,solo:forSolo=false}){
      if(simulating||autoGoRunning||rosterBusy)return {error:'正忙着算别的，等一下再点。'};
      simulating=true;
      try{
        if(!catalog&&!load.disabled)await load.onclick();
        for(let i=0;i<targets.length&&!stopped();i++){
          onRow(targets[i],null,i);
          let row;
          try{row=await measureOne(targets[i],forSolo);}catch(error){row={foe:targets[i].foe,bad:error.message};}
          onRow(targets[i],row,i);
        }
        return {ok:true};
      }finally{simulating=false;updateSweepStartLabel();}
    }
    async function beginPad(){
      if(!catalog&&!load.disabled)await load.onclick();
      for(let i=0;i<20&&rosterBusy;i++)await new Promise(r=>setTimeout(r,300));
      void startSweep(null,true);
    }

    let sweepLease=null;
    let startingSweep=false;

    const checkpoint=(op,data={})=>send('mega-sweep-resume',{op,...data});
    function currentSweepPlan(){
      return {
        legends:[...sweepSelectedLegends],leagues:[...sweepSelectedLeagues],
        runs:runs.value,threshold:autoGoThreshold,excluded:[...excluded],
        catchNormal:!!sweepCatchNormal?.checked,catchShiny:!!sweepCatchShiny?.checked,
        autoBan:!!autoBanToggle?.checked,skipGem:!!skipGemToggle?.checked,lendRate:Number(lendSelect.value),
        streak:streakLimit,method:pad.method()
      };
    }
    let soloOn=false, padJob=false, padPage=null, soloSaid='';
    async function startSweep(restored,soloRun){
        // 玩家自己那次模拟还没算完也能开始：计算会排队，一个一个来
        if(startingSweep||autoGoRunning||simulating&&!byHand||!catalog){
          // 正忙着算别的：把接续让出来，过几秒再接
          if(restored?.lease&&!autoGoRunning){await checkpoint('release',{lease:restored.lease});queueSweepResume(3000);}
          return;
        }
        if(!restored&&rosterBusy){setApplyMsg('正在读取仓库，请稍等一秒再点。');return;}
        if(!restored&&!soloRun&&activeMode!=='sweep')return;
        startingSweep=true;
        let checkpointState;
        try{
          checkpointState=restored||await checkpoint('start',{plan:soloRun?{...currentSweepPlan(),legends:[],leagues:[],raid:false,method:'solo'}:currentSweepPlan()});
        }finally{startingSweep=false;}
        if(!checkpointState?.lease){
          setApplyMsg(checkpointState?.error||'等待游戏载入后再启动扫荡','err');
          return;
        }
        sweepLease=checkpointState.lease;
        const plan=checkpointState.plan;
        const held=hold?.(sweepLease);
        const sweepSend=(type,data={})=>untilAnswered(async()=>{
          const state=await send(type,{...data,sweepLease:checkpointState.lease});
          if(state?.error==='原扫荡已停止或页面已刷新')throw Error('游戏页面刷新过或任务已中止，扫荡已停止。');
          if(!state||/暂未读到游戏数据|游戏冒险界面尚未就绪/.test(state.error||'')){
            const error=Error('扫荡暂时断开，等待游戏恢复');
            error.retryable=true;
            throw error;
          }
          return state;
        });
        const runCount=Number(plan.runs)||300;
        // 垫球抓：勾选的挑战照打，抛球的都放在一起排，由它来抓
        const padMode=plan.method==='pad';
        runMethod=plan.method;
        const isCatchShinyOn=()=>!padMode&&!!sweepCatchShiny?.checked;
        const solo=plan.method==='solo', heldZone=()=>solo||padMode?'':String(pad.lock()?.zone||'');
        const initialLegends=getSweepLegendEntries().filter(e=>plan.legends.includes(e.zid)&&e.zid!==heldZone());
        const initialLeagues=getSweepLeagueEntries().filter(e=>plan.leagues.includes(e.key));
        if(!solo&&!initialLegends.length&&!initialLeagues.length){
          await checkpoint('finish',{lease:sweepLease});
          held?.disconnect();
          sweepLease=null;
          setApplyMsg('没有剩余的扫荡目标。','ok');
          return;
        }
        autoGoRunning=true;
        autoGoStop=false;
        sweepMsg=null;
        soloOn=solo;
        autoGoBtn.textContent=solo?'停止垫球':'停止扫荡';
        autoGoBtn.disabled=false;
        autoGoBtn.classList.add('is-running');
        padPage?.changed();
        live={startAt:Date.now(),endAt:0,foe:0,shiny:false,name:solo?'垫球':'一键扫荡',step:'正在准备…',stuck:'',winRate:null,losses:null,limit:streakLimit,
          balls:null,rate:0,won:0,caught:[],queue:[],log:[]};
        clearInterval(liveTimer);
        liveTimer=setInterval(drawTime,1000);
        card.open=true;
        drawCard();
        let clearedCount=0, skippedCount=0, soloEnd='';
        let keepDone=()=>[];
        sweepDone='';
        // 跳过的目标和原因一直列在下方；failure 是当前目标刚才没打成的原因，temp 表示临时情况，稍后会再试
        const skips=new Map(), padSkips=new Set();
        let failure=null;
        renderSkips(skips);
        function skip(prefix,reason,{temp=false,tone=''}={}){
          skippedCount++;
          failure={temp,reason:prefix.replace(/^\[[^\]]*\]\s*/,'')+'：'+reason};
          setApplyMsg(prefix+' · '+reason,tone);
          logLive(failure.reason,temp?'warn':'err');
          return {skip:true};
        }
        const wonStep=text=>{live.won++;logLive(text+' 过关','ok');};
        const gotOne=(foe,shiny,name)=>{
          live.caught.push({foe:Number(foe),shiny,name:(shiny?'异色 ':'')+name});
          logLive('抓到 '+(shiny?'异色 ':'')+name,'ok');
        };
        // 盯着这一场：打完返回 done，连输太多先离开再返回 lost，玩家停止返回 stopped，关掉捕捉异色返回 off
        async function watchFight({zid=null,region='',shiny=false,streak,onProgress}){
          let fights=null;
          while(!autoGoStop){
            if(shiny&&!isCatchShinyOn())return 'off';
            await new Promise(r=>setTimeout(r,2000));
            if(autoGoStop)break;
            // 抓普通神兽时，没吃着蔓莓果就先补一个
            const state=await sweepSend('mega-elite-battle-state',{options:{captureBerry:!shiny}});
            if(state.error)continue;
            if(zid!=null?Number(state.zoneId)!==Number(zid):state.leagueReg!==region)return 'done';
            streak.feed(state);
            onProgress?.(state);
            // 战斗任务要插队：打完手上这一场就离开
            if(pauseWanted&&fights!=null&&(!state.busy||state.fights!==fights)){
              autoGoStop=true;
              await send('mega-elite-leave-catch',{options:zid!=null?{zoneId:Number(zid)}:{region},sweepLease});
              return 'stopped';
            }
            fights=state.fights;
            if(streak.over){
              await sweepSend('mega-elite-leave-catch',{options:zid!=null?{zoneId:Number(zid)}:{region}}).catch(()=>{});
              return 'lost';
            }
          }
          return 'stopped';
        }
        const lostText=(streak,balls)=>`连输 ${streak.count} 场${balls?'，一个球都没扔出去':''}，先跳过`;
        function noteSkip(key,reason){
          if(skips.get(key)!==reason)window.SpiderNote?.(solo?'pad':'sweep','跳过：'+reason);
          skips.set(key,reason);
          renderSkips(skips);
        }

        async function simulateAndApply(reqPayload,progressPrefix,opts={}){
          setLive({step:(live.step||'').replace(/ · 正在算配队$/,'')+' · 正在算配队',winRate:null});
          if(pauseWanted){autoGoStop=true;return {stopped:true};}
          status.textContent=progressPrefix+' · 正在模拟配队…';
          setApplyMsg(progressPrefix+' · 计算胜率中…');
          const mode=opts.applyMode||reqPayload.mode;
          const zoneId=Number(reqPayload.boss?.split(':')[0])||null;
          const sweepTarget={mode,zoneId,region:reqPayload.region}, runOptions={...reqPayload,runs:runCount};
          const ownBox=await readBox(sweepTarget);
          if(autoGoStop)return {stopped:true};
          const own=await runTeam(runOptions,ownBox);
          if(!own.indices.length){
            return skip(progressPrefix,'没有可上阵的宝可梦',{tone:'err'});
          }
          if(autoGoStop)return {stopped:true};
          const {box,indices,value,winRate}=await considerLent(own,runOptions,mode==='roam_team'?null:lendTargetOf(reqPayload),{
            sweepTarget,stopped:()=>autoGoStop,onStage:text=>setApplyMsg(`${progressPrefix} · ${text}`)
          });
          if(autoGoStop)return {stopped:true};
          setLive({step:live.step.replace(/ · 正在算配队$/,''),winRate});
          // 普通战不看胜率门槛，输了会自己重来；一场都赢不了才跳过。玩家选了不看胜率就都打
          if(opts.ignoreWinRate&&winRate<=0&&autoGoThreshold>0){
            return skip(progressPrefix,'模拟一场都赢不了，先练级或升阶再来');
          }
          if(!opts.ignoreWinRate&&winRate<autoGoThreshold){
            return skip(progressPrefix,`胜率 ${pctFmt.format(winRate)}，低于设定的 ${minRate}%`);
          }
          const slots=value.team.map(mon=>({index:Number.isInteger(mon.boxIndex)?indices[mon.boxIndex]:undefined,id:mon.id,shiny:!!mon.shiny,banKeys:Array.isArray(mon.banKeys)?mon.banKeys:[]}));
          const borrowed=slots.some(slot=>box.mons[slot.index]?.lent);
          const applied=await sweepSend('mega-elite-apply',{options:{rosterId:box.rosterId,slots,...(borrowed?{lent:true}:{}),mode:opts.applyMode||value.mode,zoneId:value.zoneId,region:value.region,silent:true,autoBan:!opts.plain&&!!autoBanToggle?.checked,manualRestore:true}});
          if(!applied?.applied){
            return skip(progressPrefix,`配队失败，${applied?.error||'游戏没有回应'}`,{temp:true,tone:'err'});
          }
          return {ok:true,value,winRate};
        }

        async function runOneNormalLegend(entry,posText){
          const zid=entry.zid;
          const shortName=entry.item.name.replace(/\s*\(Lv\.\d+\).*$/,'').trim();
          await readBox();
          const st=cleared.normalState?.[zid];
          if(st==='done')return;
          if(cleared.isRoam?.[zid]){
            const prepPrefix=`${posText} ${shortName} · 游走配队`;
            liveTarget(zid,false,shortName.replace('游走神兽 ',''),'抓普通的（游走）');
            const prep=await simulateAndApply({mode:'legend_capture',boss:entry.item.key},prepPrefix,{ignoreWinRate:true,applyMode:'roam_team'});
            if(!prep.ok||autoGoStop)return;
            const streak=countStreak();
            let lastCh=null;
            while(!autoGoStop){
              if(pauseWanted){autoGoStop=true;return;}
              const res=await sweepSend('mega-elite-start-battle',{options:{mode:'roam_normal',zoneId:Number(zid)}});
              if(res?.caught){
                setApplyMsg(`${shortName}（游走）已成功捕获！`,'ok');
                gotOne(zid,false,shortName.replace('游走神兽 ',''));
                await readBox();
                return;
              }
              if(!res?.started){
                skip(`${posText} ${shortName}`,res?.error||'游走位置暂时读不到',{temp:true});
                return;
              }
              const movedNote=lastCh!==null&&lastCh!==res.chapter?'（已追踪切换章节）':'';
              lastCh=res.chapter;
              const berryNote=res.ateBerry?' · 已自动补吃游走果子':'';
              const minLeft=res.berryLeftMs?`（游走果剩 ${Math.ceil(res.berryLeftMs/60000)} 分钟）`:'';
              const place=window.MegaSources.placeName(res.chapterName);
              status.textContent=`${posText} ${shortName} · 追踪游走捕捉中 · ${place}${movedNote}`;
              setApplyMsg(`${posText} ${shortName} · 在「${place}」自动遇敌捕捉中${berryNote}${minLeft}…`,'ok');
              setLive({step:'抓普通的 · 在「'+place+'」等它出现'});
              const state=await sweepSend('mega-elite-battle-state',{options:{roam:Number(zid)}});
              streak.feed(state);
              if(streak.over){
                skip(`${posText} ${shortName}`,lostText(streak,true));
                return;
              }
              for(let i=0;i<5&&!autoGoStop;i++){
                await new Promise(r=>setTimeout(r,500));
              }
            }
            return;
          }

          // Static normal legendary zone
          if(st!=='open'){
            return;
          }
          const prefix=`${posText} ${shortName} · 捕捉普通传说`;
          // 普通战的血量、威力和精英不同，代欧奇希斯还可能是另一种形态，按普通战自己的数据算
          const foe=cleared.normalFoe?.[zid]||Number(entry.item.key.split(':')[1]);
          const simPayload=entry.item.mega?{mode:'mega_raid',boss:entry.item.key,tier:0}:{mode:'legend_capture',boss:zid+':'+foe};
          const plainName=(catalog.legendBosses.find(item=>item.key===zid+':'+foe)||entry.item).name.replace(/\s*\(Lv\.\d+\).*$/,'').trim();
          liveTarget(foe,false,plainName,'抓普通的');
          const streak=countStreak();
          const prepare=()=>simulateAndApply(simPayload,prefix,{ignoreWinRate:true,applyMode:entry.item.mega?'mega_raid':'legend_elite'});
          const prep=await prepare();
          if(!prep.ok||autoGoStop)return;
          let tries=0;
          while(!autoGoStop){
            tries++;
            const trySuffix=tries>1?`（第 ${tries} 次）`:'';
            const launched=await sweepSend('mega-elite-start-battle',{options:{mode:'legend_normal',zoneId:Number(zid)}});
            if(launched?.caught){
              setApplyMsg(`${shortName}（普通）已成功捕获！`,'ok');
              gotOne(foe,false,plainName);
              await readBox();
              return;
            }
            if(launched?.lentGone){
              if(!(await prepare()).ok||autoGoStop)return;
              tries--;
              continue;
            }
            if(!launched?.started){
              // 抓到一半时段过了，不算失败，等下次开放再来
              await readBox();
              if(cleared.normalState?.[zid]==='closed')return;
              skip(prefix+trySuffix,`未能进入普通捕捉，${launched?.error||'游戏没有回应'}`,{temp:true});
              return;
            }
            status.textContent=`${prefix}${trySuffix} · 战斗捕捉中…`;
            setApplyMsg(`${prefix}${trySuffix} · 正在挑战捕捉普通传说，等待结算…`,'ok');
            const end=await watchFight({zid,streak});
            if(end==='stopped')return;
            if(end==='lost'){skip(prefix,lostText(streak,true));return;}
            clearedCount++;
            await new Promise(r=>setTimeout(r,800));
            await readBox();
            if(cleared.normalState?.[zid]==='done'){
              setApplyMsg(`${shortName}（普通）已成功捕获！`,'ok');
              gotOne(foe,false,plainName);
              return;
            }
            setApplyMsg(`${prefix} · 第 ${tries} 次未捕获，继续自动重试…`);
          }
        }

        async function runOneLegend(entry,posText){
          const zid=entry.zid;
          const shortName=entry.item.name.replace(/\s*\(Lv\.\d+\).*$/,'').trim();
          const activeFoe=cleared.openElite?.[zid];
          // Pick catalog item matching active form if available
          const activeItem=(catalog.legendBosses||[]).find(it=>{
            const [z,f]=String(it.key||'').split(':');
            return z===zid&&(f?Number(f)===Number(activeFoe):Number(z)===Number(activeFoe));
          })||entry.item;

          const foeId=Number(activeItem.key.split(':')[1]), battleMode=entry.item.mega?'mega_raid':'legend_elite';
          // Phase 1: Elites 1..5 (retry indefinitely until cleared; skip for noElite Drive forms)
          let curBest=bossBestTier(activeItem);
          if(!activeItem.noElite){
            for(let tierNum=curBest+1;tierNum<=5;tierNum++){
              if(autoGoStop)return;
              const prefix=`${posText} ${shortName} · 精英 ${tierNum}`;
              liveTarget(foeId,false,shortName,'精英 '+tierNum);
              const streak=countStreak();
              const prepare=()=>simulateAndApply({mode:battleMode,boss:activeItem.key,tier:tierNum},prefix);
              let prep=await prepare();
              if(!prep.ok)return;
              let tries=0;
              while(!autoGoStop){
                tries++;
                const trySuffix=tries>1?`（第 ${tries} 次）`:'';
                const launched=await sweepSend('mega-elite-start-battle',{options:{mode:'legend_elite',zoneId:prep.value.zoneId,foeId,tier:tierNum}});
                if(launched?.lentGone){
                  prep=await prepare();
                  if(!prep.ok)return;
                  tries--;
                  continue;
                }
                if(!launched?.started){
                  skip(prefix+trySuffix,`未能进入战斗，${launched?.error||'游戏没有回应'}`,{temp:true});
                  return;
                }
                status.textContent=`${prefix}${trySuffix} · 胜率 ${pctFmt.format(prep.winRate)} · 战斗进行中…`;
                setApplyMsg(`${prefix}${trySuffix} · 胜率 ${pctFmt.format(prep.winRate)} · 正在挑战，等待结算…`,'ok');
                const end=await watchFight({zid,streak});
                if(end==='stopped')return;
                if(end==='lost'){skip(prefix,lostText(streak));return;}
                clearedCount++;
                await new Promise(r=>setTimeout(r,800));
                await readBox();
                if(bossBestTier(activeItem)>=tierNum){wonStep(shortName+' 精英 '+tierNum);break;}
                setApplyMsg(`${prefix} · 第 ${tries} 次未通关，继续自动重打…`);
              }
            }
          }

          // Older game builds can report a separate stage 1 challenge.
          if(autoGoStop)return;
          await readBox();
          let stg=Number(cleared.chromaStage?.[zid])||0;
          let cachedChromaPrep=null;
          if(stg===1&&!bossShinyCaught(activeItem)){
            const prefix=`${posText} ${shortName} · ✦ 闪光挑战`;
            liveTarget(foeId,true,shortName,'第 6 阶闪光挑战');
            const streak=countStreak();
            const prepare=()=>simulateAndApply({mode:battleMode,boss:activeItem.key,tier:6},prefix);
            let prep=await prepare();
            if(!prep.ok)return;
            cachedChromaPrep=prep;
            let tries=0;
            while(!autoGoStop){
              tries++;
              const trySuffix=tries>1?`（第 ${tries} 次）`:'';
              const launched=await sweepSend('mega-elite-start-battle',{options:{mode:'legend_elite',zoneId:prep.value.zoneId,foeId,tier:6,allowCatch:false}});
              if(launched?.caught){await readBox();return;}
              if(launched?.raidReady){stg=2;break;}
              if(launched?.lentGone){
                prep=await prepare();
                if(!prep.ok)return;
                cachedChromaPrep=prep;
                tries--;
                continue;
              }
              if(!launched?.started){
                skip(prefix+trySuffix,`未能进入闪光挑战，${launched?.error||'游戏没有回应'}`,{temp:true});
                return;
              }
              status.textContent=`${prefix}${trySuffix} · 胜率 ${pctFmt.format(prep.winRate)} · 战斗进行中…`;
              setApplyMsg(`${prefix}${trySuffix} · 胜率 ${pctFmt.format(prep.winRate)} · 正在挑战第 6 阶闪光，等待结算…`,'ok');
              const end=await watchFight({zid,streak});
              if(end==='stopped')return;
              if(end==='lost'){skip(prefix,lostText(streak));return;}
              clearedCount++;
              await new Promise(r=>setTimeout(r,800));
              await readBox();
              stg=Number(cleared.chromaStage?.[zid])||0;
              if(stg!==1||bossShinyCaught(activeItem))break;
              setApplyMsg(`${prefix} · 第 ${tries} 次未通关，继续自动重打…`);
            }
          }

          // The game handles repeated wins and throws within the shiny raid.
          if(isCatchShinyOn()&&!autoGoStop&&stg===2&&!bossShinyCaught(activeItem)){
            liveTarget(foeId,true,shortName,'抓异色');
            const streak=countStreak();
            let attempt=0;
            while(!autoGoStop&&isCatchShinyOn()&&!bossShinyCaught(activeItem)){
              attempt++;
              const prefix=`${posText} ${shortName} · ✦ 异色团体战 #${attempt}`;
              let prep=cachedChromaPrep;
              if(!prep){
                prep=await simulateAndApply({mode:battleMode,boss:activeItem.key,tier:6},prefix);
                if(!prep.ok)return;
                cachedChromaPrep=prep;
              }
              if(autoGoStop||!isCatchShinyOn())break;
              const launched=await sweepSend('mega-elite-start-battle',{options:{mode:'legend_elite',zoneId:prep.value.zoneId,foeId,tier:6,allowCatch:true}});
              if(launched?.caught){await readBox();return;}
              if(launched?.lentGone){cachedChromaPrep=null;attempt--;continue;}
              if(!launched?.started){
                skip(prefix,`未能进入捕捉战，${launched?.error||'游戏没有回应'}`,{temp:true});
                return;
              }
              const winRateText=`胜率 ${pctFmt.format(prep.winRate)}`;
              status.textContent=`${prefix} · 捕捉中… · ${winRateText}`;
              setApplyMsg(`${prefix} · 每场胜利后由游戏自动投球，等待结算…`,'ok');
              const end=await watchFight({zid,shiny:true,streak,onProgress:st=>{
                if(st.chroma===2&&st.throws>0)status.textContent=`${prefix} · 累计已投 ${st.throws} 球 · ${winRateText}`;
              }});
              if(end==='lost'){skip(prefix,lostText(streak,true));return;}
              if(end!=='done'){
                await sweepSend('mega-elite-leave-catch',{options:{zoneId:Number(zid)}}).catch(()=>{});
                break;
              }
              clearedCount++;
              await new Promise(r=>setTimeout(r,800));
              await readBox();
              stg=Number(cleared.chromaStage?.[zid])||0;
              if(bossShinyCaught(activeItem)||(stg===3&&Number(cleared.openElite?.[zid])===Number(activeFoe))){
                setApplyMsg(`${shortName} 异色已成功捕获！`,'ok');
                gotOne(foeId,true,shortName);
                break;
              }
              if(stg!==2)break;
            }
          }
        }

        async function runOneLeague(entry,posText){
          let curBest=leagueBestTier(entry.key);
          for(let tierNum=curBest+1;tierNum<=5;tierNum++){
            if(autoGoStop)return;
            const prefix=`${posText} ${entry.reg.name} · 精英 ${tierNum}`;
            liveTarget(0,false,entry.reg.name+' 精英联盟','精英 '+tierNum);
            const streak=countStreak();
            const prepare=()=>simulateAndApply({mode:'league_elite',region:entry.key,tier:tierNum},prefix);
            let prep=await prepare();
            if(!prep.ok)return;
            let tries=0;
            while(!autoGoStop){
              tries++;
              const trySuffix=tries>1?`（第 ${tries} 次）`:'';
              const launched=await sweepSend('mega-elite-start-battle',{options:{mode:'league_elite',region:entry.key,tier:tierNum}});
              if(launched?.lentGone){
                prep=await prepare();
                if(!prep.ok)return;
                tries--;
                continue;
              }
              if(!launched?.started){
                skip(prefix+trySuffix,`未能进入联盟战，${launched?.error||'游戏没有回应'}`,{temp:true});
                return;
              }
              status.textContent=`${prefix}${trySuffix} · 胜率 ${pctFmt.format(prep.winRate)} · 战斗进行中…`;
              setApplyMsg(`${prefix}${trySuffix} · 胜率 ${pctFmt.format(prep.winRate)} · 正在挑战，等待结算…`,'ok');
              const end=await watchFight({region:entry.key,streak});
              if(end==='stopped')return;
              if(end==='lost'){skip(prefix,lostText(streak));return;}
              clearedCount++;
              await new Promise(r=>setTimeout(r,800));
              await readBox();
              if(leagueBestTier(entry.key)>=tierNum){wonStep(entry.reg.name+'联盟 精英 '+tierNum);break;}
              setApplyMsg(`${prefix} · 第 ${tries} 次未通关，继续自动重打…`);
            }
          }
        }

        try{
          await readBox();
          const nameOf=t=>t.kind==='legend'?t.entry.item.name.replace(/\s*\(Lv\.\d+\).*$/,'').trim():t.entry.reg.name+' 精英联盟';
          // 状态卡上「后面」那一排
          function showQueue(list){
            setLive({queue:list.map(t=>({foe:t.kind==='legend'?foeOf(t.zid):0,shiny:false,name:nameOf(t).replace('游走神兽 ','')}))});
          }
          // 先抓勾选里还没抓到的普通传说。限时段的、正在游走的，每轮都重新看一次，开放了就去抓
          const normalTries=new Map(), normalGivenUp=new Set();
          async function catchNormals(){
            if(padMode||!sweepCatchNormal?.checked)return;
            const targets=initialLegends.filter(e=>['open','roam_open'].includes(cleared.normalState?.[e.zid])&&!normalGivenUp.has(e.zid));
            for(let i=0;i<targets.length&&!autoGoStop;i++){
              if(pauseWanted){autoGoStop=true;break;}
              const entry=targets[i], key='legend:'+entry.zid;
              failure=null;
              const later=targets.slice(i+1).map(e=>e.zid);
              showQueue([...pendingPool.filter(t=>later.includes(t.zid)),
                ...pendingPool.filter(t=>!later.includes(t.zid)&&t.zid!==entry.zid&&!doneKeys.has(t.kind+':'+(t.zid||t.key)))]);
              try{
                await runOneNormalLegend(entry,`[普通 ${i+1}/${targets.length}]`);
              }finally{
                await sweepSend('mega-elite-restore-bans').catch(()=>{});
                if(cleared.isRoam?.[entry.zid])await sweepSend('mega-elite-restore-team').catch(()=>{});
              }
              if(autoGoStop||!failure)continue;
              const tries=(normalTries.get(entry.zid)||0)+1;
              normalTries.set(entry.zid,tries);
              if(!failure.temp||tries>=3){normalGivenUp.add(entry.zid);noteSkip(key,failure.reason);}
            }
            if(targets.length&&!autoGoStop)await readBox();
          }
          /* ---------- 垫球抓 ----------
           * 首领共用一个抛球次数，第几球会中早就定好。每抓一只、每垫完一段都重新排：会中的球给谁、现在用谁垫，总用时最短。
           * 返回 again：抓到的那只解开了新的挑战，先去打一圈再回来；none：没有要抓的了 */
          const padTeams=new Set(), padTried=new Set();
          let padTimedAt=0, padFruitOff=false;
          async function padCatch(){
            const ask=(op,more={})=>sweepSend('mega-pad',{op,...more}), entered=new Set();
            const goals=()=>({...padGoals(initialLegends),skip:[...padSkips],fruitOff:padFruitOff});
            // 每只打一球要多久：开始时算一遍，中途多出来的补算
            async function times(view,keys){
              const list=view.all.filter(one=>keys.includes(one.key)), rows={};
              for(let i=0;i<list.length&&!autoGoStop&&!pauseWanted;i++){
                const one=list[i];
                padTried.add(one.key);
                status.textContent=`垫球抓 · 正在算打一球要多久 ${i+1}/${list.length}：${one.name}`;
                setLive({step:`正在算打一球要多久 ${i+1}/${list.length}`});
                try{rows[one.key]=await measureOne(one);}catch(error){if(error.retryable)throw error;rows[one.key]={foe:one.foe,bad:error.message};}
              }
              await ask('pace-save',{rows,account:view.account});
            }
            const fit=async (one,old,now)=>{
              if(one.type==='raid')return {ok:true};
              if(one.type==='roam')return old();
              // 要抓的第 6 阶：自己的快队伍胜率不够时，照原来的办法配，可以借助战
              const weak=now.kind==='hit'&&one.tier===6&&autoGoThreshold>0&&one.lost>1-autoGoThreshold;
              if(one.team&&!weak){const reply=await applyTeam(one,one.team,sweepSend);if(reply.ok)return reply;}
              if(now.kind==='hit')return old();
              const row=await measureOne(one), reply=row.team?await applyTeam(one,row.team,sweepSend):{error:row.bad||'配不出队伍'};
              if(!reply.ok)failure={temp:true,reason:one.name+'：'+reply.error};
              return reply;
            };
            let shown='';
            try{
              while(!autoGoStop){
                if(pauseWanted){autoGoStop=true;break;}
                const view=await ask('plan',goals());
                if(view.error||view.stop){setLive({step:view.error||view.stop});await new Promise(r=>setTimeout(r,2500));continue;}
                // 刚算出最快的、锁住了：列表和下面的流程都要知道
                if((view.lock?.key||'')!==(pad.lock()?.key||'')){
                  if(view.lock)logLive('锁住'+view.lock.name+'来垫','');
                  for(let i=0;i<6&&(view.lock?.key||'')!==(pad.lock()?.key||'');i++){await pad.refresh();await new Promise(r=>setTimeout(r,300));}
                }
                syncLock(view.lock);
                if(view.hold){noteSkip('pad','垫球抓：'+view.hold);return 'none';}
                if(!view.wanted.length){
                  // 勾了、第 6 阶开着、异色还没有，可名单里没有它：不能当成扫完了，说清楚
                  if(sweepCatchShiny?.checked)for(const e of initialLegends){
                    const key=`zone:${e.zid}:6`;
                    if(cleared.openChroma?.[e.zid]&&!cleared.eliteLock?.[e.zid]&&view.lock?.key!==key&&!padSkips.has(key)&&!view.all.some(x=>x.key===key))noteSkip('pad:'+key,nameOf({kind:'legend',zid:e.zid,entry:e})+'：异色还没抓到，可垫球的名单里没有它。把「抓捕方式」换成「反复打」可以接着抓');
                  }
                  return 'none';
                }
                if(!view.capture){noteSkip('pad','垫球抓：游戏的「自动捕捉」关着，打赢了也不会抛球');return 'none';}
                if(!view.room){noteSkip('pad','垫球抓：电脑满了，抓到也放不下');return 'none';}
                const fresh=!padTimedAt&&Date.now()-(view.at||0)>600000?view.all.filter(one=>one.pad!==false&&!one.idle).map(one=>one.key):view.missing.filter(key=>!padTried.has(key));
                padTimedAt=Date.now();
                if(fresh.length){await times(view,fresh);continue;}
                const {now,hits,total}=view.plan, find=key=>view.all.find(x=>x.key===key), one=now&&find(now.key), next=hits[0]&&find(hits[0].key);
                if(!one){noteSkip('pad','垫球抓：后面 2000 球里没有会中的');return 'none';}
                const title=x=>(x.shiny&&x.type!=='raid'?'异色 ':'')+x.name, name=title(one);
                const doing=now.kind==='hit'?`K ${hits[0].k} 会中，去抓${name}`:next?`用${name}垫到 K ${hits[0].k-1}，再抓${title(next)}`:`用${name}垫着，后面还没有会中的球`;
                if(shown!==now.kind+one.key+(hits[0]?.k||0)){shown=now.kind+one.key+(hits[0]?.k||0);logLive(doing,'');}
                pad.now({key:one.key,kind:now.kind});
                liveTarget(one.foe,one.shiny,name,doing);
                setLive({queue:hits.slice(now.kind==='hit'?1:0,6).map(hit=>{const x=find(hit.key);return {foe:x.foe,shiny:x.shiny,name:'K '+hit.k+' '+x.name};})});
                status.textContent='垫球抓 · '+doing+(total>120000?'，全抓完约 '+longText(total):'');
                setApplyMsg(status.textContent,'ok');
                failure=null;
                // 这一球要吃果才中：先吃上再去打。吃不上就当没有果子，重新排
                if(now.kind==='hit'&&now.fruit>1&&!(await ask('eat',{mult:now.fruit})).ok){padFruitOff=true;continue;}
                const end=await padFight(ask,one,now,{teams:padTeams,entered,fit});
                if(end==='stopped')break;
                if(end==='skip'){padSkips.add(one.key);padTeams.delete(one.key);noteSkip('pad:'+one.key,failure?.reason||name+'：打不过');continue;}
                // 必中的那一球抛完，这一轮就结束了。停几秒，排着队的任务可以在这时候换过去，再开始下一轮
                if(now.kind==='hit'){padRound=false;await ask('guard',{}).catch(()=>{});for(let i=0;i<8&&!autoGoStop&&!pauseWanted;i++)await new Promise(r=>setTimeout(r,500));}
                const after=await ask('plan',goals());
                if(after.error||after.n<=view.n||after.all.some(x=>x.key===one.key))continue;
                // 这只不在名单里了，就是抓到了
                clearedCount++;gotOne(one.foe,one.shiny,one.name);entered.delete(one.key);padTeams.delete(one.key);
                await readBox();
                if(pendingPool.some(t=>!doneKeys.has(t.kind+':'+(t.zid||t.key))&&openNow(t)))return 'again';
              }
              return 'none';
            }finally{
              padRound=false;
              pad.now(null);
              await ask('guard',{}).catch(()=>{});
              if([...entered].some(key=>key.startsWith('raid:')))await sweepSend('mega-daily-raid',{op:'free'}).catch(()=>{});
              await sweepSend('mega-elite-restore-team').catch(()=>{});
            }
          }
          // 进去打到指定的那一球为止。出来的时候返回 done；打不过返回 skip
          async function padFight(ask,one,now,{teams,entered,fit}){
            const title=solo?'垫球':'垫球抓', prefix=title+' · '+one.name, streak=countStreak(), zid=one.zone, key=one.key, boss=zid+':'+one.foe;
            // 队伍配一次就够，之后再进来用的还是放好的那一支
            const usual=()=>one.type==='legend'?simulateAndApply({mode:'legend_capture',boss},prefix,{ignoreWinRate:true,applyMode:'legend_elite',plain:true})
              :one.type==='roam'?simulateAndApply({mode:'legend_capture',boss:(getSweepLegendEntries().find(e=>e.zid===String(zid))?.item.key)||boss},prefix,{ignoreWinRate:true,applyMode:'roam_team',plain:true})
              :one.type==='mega'?simulateAndApply({mode:'mega_raid',boss,tier:one.tier===7?0:6},prefix,{ignoreWinRate:one.tier===7,applyMode:'mega_raid',plain:true})
              :one.type==='chroma'?simulateAndApply({mode:'legend_elite',boss,tier:6},prefix,{plain:true}):{ok:true};
            const prepare=()=>fit?fit(one,usual,now):usual();
            padReady=teams;
            if(!teams.has(key)){
              padZone=Number(zid)||0;
              const prep=await prepare();
              if(prep.stopped||autoGoStop)return 'stopped';
              if(!prep.ok)return 'skip';
              teams.add(key);
            }
            let keptAt=0;
            const keepRaid=async()=>{if([...entered].some(x=>x.startsWith('raid:'))&&Date.now()-keptAt>15000){keptAt=Date.now();await sweepSend('mega-daily-raid',{op:'keep'}).catch(()=>{});}};
            // 从这里到必中的那一球抛完算一轮，中途不让别的任务换走
            padRound=true;padZone=Number(zid)||0;
            await ask('guard',{key,until:now.until,kind:now.kind,ms:one.secs,steps:Math.max(0,(one.cost||0)-3),name:one.name,foe:one.foe,own:!!one.own,shiny:one.shiny,goal:now.goal||now.until+(now.kind==='hit'?0:1)});
            // 页面在后台时进场，回来会一口气补打，球就抛过头了：等回来再进
            const waitSeen=async()=>{for(let told=false;!autoGoStop&&!pauseWanted&&(await ask('here').catch(()=>null))?.hidden;){if(!told){told=true;setLive({step:'页面切走了，等您回来再开打'});status.textContent=title+' · 页面切走了，等您回来再开打';}await keepRaid();await new Promise(r=>setTimeout(r,1000));}return !autoGoStop&&!pauseWanted;};
            for(let tries=0;tries<3&&!autoGoStop;tries++){
              if(!await waitSeen())return 'stopped';
              const reply=one.type==='raid'?await sweepSend('mega-daily-raid',{op:'start',solo})
                :one.type==='arceus'&&one.tier!==6?await ask('go',{kind:'arceus'})
                :await sweepSend('mega-elite-start-battle',{options:one.type==='roam'?{mode:'roam_normal',zoneId:zid}:one.tier===6?{mode:'legend_elite',zoneId:zid,foeId:one.foe,tier:6,allowCatch:true}:{mode:'legend_normal',zoneId:zid}});
              if(reply?.caught)return 'done';
              if(reply?.lentGone){const prep=await prepare();if(!prep.ok)return prep.stopped?'stopped':'skip';continue;}
              if(reply?.error&&!reply.started){failure={temp:true,reason:one.name+'：'+reply.error};if(tries<2){await new Promise(r=>setTimeout(r,1500));continue;}return 'skip';}
              break;
            }
            entered.add(key);
            const begun=Date.now();
            // 今天的团闪垫过球，就一直占着它，中途换别的代垫也算。不然一键日常会当成是自己在打，把这里打断
            if(one.type!=='raid'&&(await ask('here').catch(()=>null))?.hidden){await ask('leave').catch(()=>{});return await waitSeen()?'done':'stopped';}
            while(!autoGoStop){
              await keepRaid();
              await new Promise(r=>setTimeout(r,700));
              if(pauseWanted){await ask('leave');autoGoStop=true;return 'stopped';}
              if(one.type==='roam'){
                // 游走的要跟着换地图；抛出那一球就算完
                const at=await ask('here');
                if(at.n>=now.until)return 'done';
                const reply=await sweepSend('mega-elite-start-battle',{options:{mode:'roam_normal',zoneId:zid}});
                if(reply?.caught)return 'done';
                const state=await sweepSend('mega-elite-battle-state',{options:{roam:zid}});
                streak.feed(state);
                if(streak.over||!reply?.started){failure={temp:true,reason:one.name+'：'+(streak.over?lostText(streak,true):reply?.error||'暂时找不到它')};return 'skip';}
                await new Promise(r=>setTimeout(r,2000));
                continue;
              }
              const at=await ask('here');
              if(at.error)continue;
              if(at.guard?.away){
                setLive({step:'页面切走了，先退出来等您回来，免得把要中的球抛过头'});
                while(document.hidden&&!autoGoStop&&!pauseWanted){await keepRaid();await new Promise(r=>setTimeout(r,1000));}
                return 'done';
              }
              if(at.guard?.hit){if(one.type==='raid')await sweepSend('mega-daily-raid',{op:'round'}).catch(()=>{});return 'done';}
              if(at.here!==key&&Date.now()-begun>2500)return at.n>=now.until?'done':'left';
              const left=now.until-at.n;
              status.textContent=now.kind==='hit'?`垫球抓 · 这一球会中，正在打${one.name}`:solo?`用${one.name}垫，还差 ${Math.max(0,now.goal-1-at.n)} 球就停`:`垫球抓 · 用${one.name}垫，还差 ${left} 球`;
              setLive({step:now.kind==='hit'?'这一球会中，等打赢':`垫球，还差 ${solo?Math.max(0,now.goal-1-at.n):left} 球`});
              const state=await sweepSend('mega-elite-battle-state',{options:{}});
              if(!state.error&&(one.zone?Number(state.zoneId)===Number(one.zone):false)){
                streak.feed(state);
                if(streak.over){failure={temp:false,reason:one.name+'：'+lostText(streak,true)};await ask('leave');return 'skip';}
              }
            }
            await ask('leave').catch(()=>{});
            return 'stopped';
          }
          // 「垫球」页：只用选的那只，垫到选的那一号的前一球停下来叫玩家
          async function padSolo(){
            const ask=(op,more={})=>sweepSend('mega-pad',{op,...more}), teams=new Set(), entered=new Set();
            let k=0, lastKey='', liveName='';
            const skipped=[], timed=new Set();
            // 用测时挑出来的那支；里面有的不在了，就重新配一次
            const fit=async one=>{
              // 团闪开打时自己会配队
              if(one.type==='raid')return {ok:true};
              setLive({step:'正在给'+one.name+'配队'});
              let reply=one.team?await applyTeam(one,one.team,sweepSend):{};
              if(!reply.ok){
                const row=await measureOne(one);
                reply=row.team?await applyTeam(one,row.team,sweepSend):{error:row.bad||'配不出队伍'};
              }
              if(!reply.ok)failure={temp:true,reason:one.name+'：'+reply.error};
              return reply;
            };
            const stopAt=async text=>{logLive(text,'ok');await ask('arrive',{text,k:0});return text;};
            try{
              while(!autoGoStop){
                if(pauseWanted){autoGoStop=true;break;}
                const view=await ask('solo',{skip:skipped});
                if(view.error||view.stop){setLive({step:view.error||view.stop});await new Promise(r=>setTimeout(r,2500));continue;}
                if(!k){k=view.k;await ask('solo-on',{k,raid:(view.auto||[]).some(key=>key.startsWith('raid:'))});if(k!==view.prefs.k)continue;}
                // 优先用团闪、阿尔宙斯垫，可这只还没算过：先算，顺便知道打不打得过
                if(view.leadNew&&!timed.has(view.leadNew)){
                  const one=view.pads.find(x=>x.key===view.leadNew);
                  timed.add(one.key);setLive({step:'正在算打一球要多久：'+one.name});
                  let row;
                  try{row=await measureOne(one,true);}catch(error){row={foe:one.foe,bad:error.message};}
                  await ask('pace-save',{rows:{[one.key]:row},account:view.account});continue;
                }
                const main=view.pad||view.leads[0], {way,fit:gets}=view, goal=(gets.text||window.SpiderPadPlan.names(gets.types))+(gets.fruit.length?view.prefs.eat?'，到时候自动吃果':'，要先吃果再去打':'');
                if(!view.capture)return stopAt('游戏的「自动捕捉」关着，打赢了也不会抛球，没有垫。');
                if(!view.room)return stopAt('电脑满了，游戏不会抛球，垫不了。');
                if(view.n>=k)return stopAt('K '+k+' 已经过了，现在是 K '+view.n+'。');
                if(view.n===k-1){const text='到了：下一球 K '+k+' 必中，留给'+goal;logLive(text,'ok');await ask('arrive',{text,k,fit:gets.types,who:gets.who||{},eats:view.prefs.eat?gets.eats:{}});return text;}
                if(!main)return stopAt((lastKey&&!view.prefs.pick?liveName+'抓到了，没有别的能垫，停在 K '+view.n+'。再选一只就能接着垫。':'选来垫球的那只不在了，请重新选一只。现在 K '+view.n+'。'));
                if(way.kind==='stop')return stopAt('先停在 K '+view.n+'：下一球谁抛都会中，再垫就抓到'+main.name+'了。');
                const one=view.pads.find(x=>x.key===way.key), sub=way.kind==='sub';
                if(!one)return stopAt('没有能垫的了，停在 K '+view.n+'。');
                if(lastKey!==one.key){lastKey=one.key;liveName=one.name;logLive(sub?'K '+way.until+' 会抓到'+main.name+'，换'+one.name+'代垫这一球':'用'+one.name+'垫到 K '+(k-1),'');}
                liveTarget(one.foe,one.shiny,one.name,sub?'代垫一球':'垫到 K '+(k-1));
                failure=null;
                const end=await padFight(ask,one,{kind:'pad',key:one.key,until:way.until,goal:k},{teams,entered,fit});
                if(end==='stopped')break;
                // 玩家自己从那一场退出来了：不马上又进去，免得又借走一波好友
                if(end==='left'&&one.type==='raid'){
                  const look=await ask('solo',{skip:skipped});
                  if(!look.error&&look.pads.some(x=>x.key===one.key))return stopAt('您从'+one.name+'退出来了，垫球停在 K '+look.n+'。借来的好友已经用掉，再点「开始垫步」会重新借。');
                }
                // 团闪、阿尔宙斯打不过：换别的接着垫
                const next=view.leads.find(x=>x.key!==one.key)||view.pad;
                if(end==='skip'&&view.leads.some(x=>x.key===one.key)&&next&&next.key!==one.key){skipped.push(one.key);logLive((failure?.reason||one.name+'：打不过')+'，换'+next.name+'垫','');continue;}
                if(end==='skip')return stopAt((failure?.reason||one.name+'：打不过').replace(/。$/,'')+'。停在 K '+view.n+'。');
              }
              return autoGoStop&&!pauseWanted?'已停止垫球。':'';
            }finally{
              padRound=false;
              await ask('guard',{}).catch(()=>{});
              if([...entered].some(key=>key.startsWith('raid:')))await sweepSend('mega-daily-raid',{op:'free'}).catch(()=>{});
              await sweepSend('mega-elite-restore-team').catch(()=>{});
            }
          }
          // 等多久都不会开放的目标，返回原因；只是时段没到的返回空，继续等
          // SAID：前面已经写过它为什么跳过，不再写一遍
          const SAID='said';
          function neverOpens(t,remaining){
            if(t.kind==='league')return '该地区的联盟还没通关，精英联盟没有开放';
            const state=cleared.normalState?.[t.zid], lock=cleared.eliteLock?.[t.zid];
            // 要先抓到另一只的异色，而那只这次也在扫，就先等它
            if(lock?.pending)return '';
            if(lock)return (padMode?!!sweepCatchShiny?.checked&&!padSkips.has(`zone:${lock.after}:6`)&&initialLegends.some(other=>other.zid===lock.after):isCatchShinyOn()&&remaining.some(other=>other.zid===lock.after))?'':lock.text;
            if(!state||state==='done')return '';
            if(!sweepCatchNormal?.checked)return '还没抓到普通的。打开「捕捉普通传说」后才会去抓';
            const lost=['zone:'+t.zid+':0','zone:'+t.zid+':7','roam:'+t.zid].find(key=>padSkips.has(key));
            if(lost)return skips.has('pad:'+lost)?SAID:'普通的没有抓到';
            if(normalGivenUp.has(t.zid))return skips.has('legend:'+t.zid)?SAID:'普通的没有抓到';
            if(state==='sealed')return '需要先在游戏里解谜';
            if(state==='locked')return cleared.isRoam?.[t.zid]?'还没解锁，或者抓到后已不在仓库里，游戏不会再让它出现':'还没解锁';
            return '';
          }

          const openNow=t=>t.kind==='legend'
            ?!Object.keys(cleared.normalState).length||!!cleared.openElite[t.zid]
            :!Object.keys(cleared.openLeague).length||!!cleared.openLeague[t.key];
          const pendingPool=[
            ...initialLegends.map(e=>({kind:'legend',zid:e.zid,entry:e})),
            ...initialLeagues.map(e=>({kind:'league',key:e.key,entry:e}))
          ];
          const doneKeys=new Set([...checkpointState.done||[],...pausedDone||[]]);
          pausedDone=null;
          const retries=new Map();
          // 锁着垫球的那只不抓，它后面的档也就打不了。中途换了锁、或者解锁了，放开的那只重新排进来
          let lockedZid='';
          const syncLock=(lock=pad.lock())=>{
            const zid=lock?String(lock.zone):'';
            if(lockedZid&&lockedZid!==zid){doneKeys.delete('legend:'+lockedZid);skips.delete('lock');renderSkips(skips);lockedZid='';}
            if(zid&&pendingPool.some(t=>t.zid===zid)&&!doneKeys.has('legend:'+zid)){lockedZid=zid;doneKeys.add('legend:'+zid);noteSkip('lock',lock.name+'：锁住了，'+lock.text);}
          };
          keepDone=()=>[...doneKeys].filter(key=>key!=='legend:'+lockedZid);
          while(!autoGoStop){
            if(solo){soloEnd=await padSolo();break;}
            await readBox();
            await catchNormals();
            if(pauseWanted)autoGoStop=true;
            if(autoGoStop)break;
            syncLock();
            const remaining=pendingPool.filter(t=>!doneKeys.has(t.kind+':'+(t.zid||t.key)));
            if(!remaining.length&&!padMode)break;

            const readyNow=[];
            const deferred=[];
            for(const t of remaining){
              if(openNow(t)){readyNow.push(t);continue;}
              const reason=neverOpens(t,remaining), key=t.kind+':'+(t.zid||t.key);
              if(!reason){deferred.push(t);continue;}
              doneKeys.add(key);
              if(reason!==SAID)noteSkip(key,nameOf(t)+'：'+reason);
            }

            // 勾选的挑战都打过一圈了，再把要抓的放在一起排
            if(padMode&&!readyNow.length){
              const was=lockedZid, end=await padCatch();
              if(autoGoStop)break;
              // 中途换了锁：放开的那只要重新排
              if(end==='again'||lockedZid!==was)continue;
            }
            if(!readyNow.length&&!deferred.length)break;

            if(readyNow.length){
              let progressed=false;
              for(let i=0;i<readyNow.length;i++){
                if(pauseWanted)autoGoStop=true;
                if(autoGoStop)break;
                failure=null;
                const t=readyNow[i];
                const posText=`[${doneKeys.size+1}/${pendingPool.length}]`;
                showQueue([...readyNow.slice(i+1),...deferred]);
                try{
                  if(t.kind==='legend')await runOneLegend(t.entry,posText);
                  else await runOneLeague(t.entry,posText);
                }finally{
                  await sweepSend('mega-elite-restore-bans').catch(()=>{});
                }
                if(autoGoStop)break;
                const completed=t.kind+':'+(t.zid||t.key);
                // 临时没打成的先放一放，打完别的再回来，最多试 3 次
                if(failure?.temp){
                  await readBox();
                  if(!openNow(t))continue;
                  const tries=(retries.get(completed)||0)+1;
                  retries.set(completed,tries);
                  if(tries<3)continue;
                }
                if(failure)noteSkip(completed,failure.reason);
                progressed=true;
                doneKeys.add(completed);
                await checkpoint('progress',{lease:sweepLease,key:completed});
              }
              for(let s=0;!progressed&&s<10&&!autoGoStop;s++)await new Promise(r=>setTimeout(r,1000));
              continue;
            }

            // All remaining selected targets are currently unavailable -> wait & re-check every 10s
            const waiting=deferred.slice(0,3).map(t=>{
              if(cleared.eliteLock?.[t.zid]?.pending)return '正在读取本周首领';
              const when=cleared.opensAt?.[t.zid];
              return nameOf(t)+(when?`（${when}开放）`:'');
            }).join('、')+(deferred.length>3?' 等':'');
            status.textContent=`能打的都打完了，还在等 ${deferred.length} 个目标开放：${waiting}`;
            showQueue(deferred.slice(1));
            liveTarget(deferred[0].kind==='legend'?foeOf(deferred[0].zid):0,false,nameOf(deferred[0]),
              '在等它开放'+(cleared.opensAt?.[deferred[0].zid]?'（'+cleared.opensAt[deferred[0].zid]+'）':'')+'，每 10 秒看一次');
            setApplyMsg(`等待 ${deferred.length} 个目标开放（每 10 秒自动检测，可随时点「停止扫荡」）`);
            idleWait=true;
            for(let s=0;s<10&&!autoGoStop&&!pauseWanted;s++){
              await new Promise(r=>setTimeout(r,1000));
            }
            // 干等的时候让给了别的任务，过十分钟再回来看开没开
            if(pauseWanted)restUntil=Date.now()+600000;
            idleWait=false;
          }
          if(!autoGoStop&&!solo){sweepDone=chosenKey();sweepSkipped=skips.size;}
          const doneMsg=solo?pauseWanted?'先让别的任务做，做完再接着垫。':soloEnd||'垫球已停止。':pauseWanted?'先让别的任务做，做完再接着扫。':autoGoStop
            ?`已手动停止一键扫荡（已挑战 ${clearedCount} 场，跳过 ${skippedCount} 项）。`
            :`一键扫荡全部完成！共挑战 ${clearedCount} 场${skips.size?`，跳过 ${skips.size} 个目标，原因见下方`:''}。`;
          status.textContent=doneMsg;
          setApplyMsg(doneMsg,'ok');
          setLive({name:pauseWanted?'先停一下':autoGoStop?'已停止':solo?'垫球停了':'扫荡完成',step:doneMsg});
        }catch(err){
          // 出错停下的，战斗任务过十分钟再来试，先做别的
          if(!autoGoStop)restUntil=Date.now()+600000;
          const text=autoGoStop?`已手动停止一键扫荡（已挑战 ${clearedCount} 场，跳过 ${skippedCount} 项）。`:err.message;
          status.textContent=text;
          setApplyMsg(text,autoGoStop?'ok':'err');
          setLive({name:'已停止',step:text});
        }finally{
          await sweepSend('mega-elite-restore-bans').catch(()=>{});
          autoGoRunning=false;
          autoGoStop=false;
          padZone=0;padReady=sweepMsg=null;
          if(solo){soloSaid=pauseWanted?'':soloEnd||(/^先让/.test(status.textContent)?'':status.textContent);padJob=pauseWanted;if(!pauseWanted)await send('mega-pad',{op:'solo-off'});}
          soloOn=false;
          if(pauseWanted&&!solo)pausedDone=keepDone();
          pauseWanted=idleWait=false;
          clearInterval(liveTimer);
          setLive({endAt:Date.now(),stuck:'',queue:[],winRate:null,losses:null,balls:null,rate:0});
          autoGoBtn.disabled=false;
          autoGoBtn.classList.remove('is-running');
          updateSweepStartLabel();
          // 翻到别的模式、正显示着结果的，不去清掉
          if(activeMode==='sweep'||!result.childElementCount)void refreshChoices(false);
          await checkpoint('finish',{lease:sweepLease}).catch(()=>{});
          held?.disconnect();
          sweepLease=null;
          padPage?.changed();
        }
    }

    // 正借着好友垫球，停下来借来的就没了，先问一声。工具栏弹窗里不问：一点别处弹窗就关了
    let sureLate=false;
    const sureStop=async()=>{
      if(!padRound||window===window.parent)return true;
      const reply=await send('mega-pad',{op:'sure'}).catch(()=>null);
      // 一分钟没选，先当作不停；再点一次还是没有回应，就照停
      if(!reply&&!sureLate){sureLate=true;return false;}
      sureLate=false;
      return reply?.go!==false&&autoGoRunning;
    };
    if(autoGoBtn){
      autoGoBtn.onclick=async()=>{
        if(autoGoRunning){
          if(!await sureStop())return;
          autoGoStop=true;
          haltedAt=Date.now();
          autoGoBtn.textContent='正在停止…';
          autoGoBtn.disabled=true;
          void checkpoint('stop',{lease:sweepLease});
        }else{
          pausedDone=null;restUntil=0;
          // 正在刷别的：排在一起，等它打完手上这一场，会自己开始扫
          void send('mega-tasks',{op:'join',key:'sweep'}).then(reply=>{if(reply?.wait)setApplyMsg(reply.wait,'ok');else void startSweep();},()=>void startSweep());
        }
      };
    }
    padPage=window.SpiderPadPage?.setup(send,{
      measure:measurePads,
      running:()=>soloOn?status.textContent:padJob?'排着队，等手上这一场打完':'',
      busy:()=>autoGoRunning&&!soloOn?'一键扫荡正在打，先停下它。':'',
      said:()=>soloSaid,
      forget(){soloSaid='';},
      async start(){
        padJob=true;restUntil=0;soloSaid='';
        const reply=await send('mega-tasks',{op:'join',key:'sweep',pad:true}).catch(()=>null);
        if(reply?.wait)return reply.wait;
        await beginPad();
        return '';
      },
      async stop(){if(soloOn&&autoGoRunning){await autoGoBtn.onclick();if(autoGoRunning&&!autoGoStop)return;}padJob=false;},
      locked:()=>void pad.refresh()
    });
    // 给任务优先级列表用：能不能扫、开始、打完手上这场就停、接着扫
    const sweepIdle=()=>new Promise(resolve=>{
      const timer=setInterval(()=>{if(!autoGoRunning&&!sweepLease){clearInterval(timer);resolve();}},300);
    });
    const chosenKey=()=>[...sweepSelectedLegends,...sweepSelectedLeagues].sort().join()+'|'+[!!sweepCatchNormal?.checked,!!sweepCatchShiny?.checked,pad.method(),minRate,streakLimit].join();
    const chosen=()=>getSweepLegendEntries().filter(e=>sweepSelectedLegends.has(e.zid)).length+getSweepLeagueEntries().filter(e=>sweepSelectedLeagues.has(e.key)).length;
    async function beginSweep(){
      if(padJob)return beginPad();
      if(!catalog&&!load.disabled)await load.onclick();
      if(activeMode!=='sweep')setMode('sweep');
      for(let i=0;i<20&&rosterBusy;i++)await new Promise(r=>setTimeout(r,300));
      void startSweep();
    }
    // 没在扫的时候，状态栏写的可能是别的模拟，不能当成扫荡的进度
    const sweepNote=()=>autoGoRunning||idleWait||Date.now()<restUntil||Date.now()-haltedAt<5000?status.textContent:!catalog?'还没读到关卡'
      :!chosen()?'没有勾选关卡':sweepDone===chosenKey()?sweepSkipped?'扫完了，有 '+sweepSkipped+' 个没扫成，原因在「一键扫荡」下方':'勾选的都扫完了':'勾选了 '+chosen()+' 个';
    (window.SpiderTaskHooks||={}).sweep={
      name:'一键扫荡',
      state:()=>({lock:autoGoRunning&&!pauseWanted&&padRound,ready:!simulating&&!autoGoRunning&&Date.now()>restUntil&&(padJob||!!catalog&&chosen()>0),running:autoGoRunning,pad:padJob||soloOn,waiting:idleWait,halted:Date.now()-haltedAt<5000,done:!padJob&&!soloOn&&!!catalog&&(chosen()===0||sweepDone===chosenKey()),note:padJob&&!autoGoRunning?'等着接着垫球':sweepNote()}),
      start:()=>{pausedDone=null;restUntil=0;return beginSweep();},
      pause:()=>{if(autoGoRunning)pauseWanted=true;return sweepIdle();},
      resume:beginSweep
    };
    let resumeTimer;
    let resumingSweep=false;
    function queueSweepResume(delay=1000){
      if(resumeTimer||!resume)return;
      resumeTimer=setTimeout(()=>{
        resumeTimer=null;
        void resumeSweep().catch(error=>setApplyMsg(error.message,'err'));
      },delay);
    }
    async function resumeSweep(){
      if(resumingSweep||startingSweep||autoGoRunning)return;
      resumingSweep=true;
      try{await resumeSavedSweep();}
      finally{resumingSweep=false;}
    }
    async function resumeSavedSweep(){
      const state=await checkpoint('state');
      if(!state||(state.ready===false&&state.pending!==false)){queueSweepResume();return;}
      if(!state.plan)return;
      setApplyMsg('正在接续上次扫荡…');
      await saved;
      if(!catalog&&!load.disabled)await load.onclick();
      if(!catalog){queueSweepResume(2000);return;}
      if(simulating||rosterBusy){queueSweepResume(3000);return;}
      const restored=await checkpoint('claim');
      if(!restored?.lease){
        if(!restored||restored.ready===false)queueSweepResume();
        return;
      }
      const {plan}=restored;
      // 垫球不看一键扫荡里的勾选，也不去改它
      if(plan.method==='solo'){await startSweep(restored);return;}
      sweepSelectedLegends.clear();
      sweepSelectedLeagues.clear();
      for(const key of plan.legends)sweepSelectedLegends.add(key);
      for(const key of plan.leagues)sweepSelectedLeagues.add(key);
      excluded.clear();
      for(const key of plan.excluded)excluded.add(key);
      if(sweepCatchNormal)sweepCatchNormal.checked=plan.catchNormal;
      if(sweepCatchShiny)sweepCatchShiny.checked=plan.catchShiny;
      if(autoBanToggle)autoBanToggle.checked=plan.autoBan;
      if(skipGemToggle)skipGemToggle.checked=plan.skipGem;
      lendSelect.value=String(lendRateOf(plan.lendRate,plan.lend));
      setStreakLimit(plan.streak);
      runs.value=plan.runs;
      setRate(plan.threshold>0?plan.threshold*100:minRate,!(plan.threshold>0));
      setMode('sweep');
      try{await readBox();}catch{
        await checkpoint('release',{lease:restored.lease});
        queueSweepResume(2000);
        return;
      }
      await startSweep(restored);
    }
    form.addEventListener('change',()=>{
      if(autoGoRunning&&!soloOn&&!autoGoStop&&sweepLease)void checkpoint('settings',{lease:sweepLease,plan:currentSweepPlan()});
    });
    chrome.storage.onChanged.addListener((changes,area)=>{
      if(area==='local'&&changes.spiderStopAllTasksAt?.newValue&&autoGoRunning){
        autoGoStop=true;
        autoGoBtn.textContent='正在停止…';
        autoGoBtn.disabled=true;
      }
    });
    if(resume&&autoGoBtn)queueSweepResume(0);

    async function onOpen(){
      if(!catalog&&!load.disabled){
        await load.onclick();
      }
      if(resume)queueSweepResume(0);
      const ended=autoGoRunning?'':(await checkpoint('ended'))?.ended;
      if(ended){
        status.textContent=ended==='closed'
          ?'上次的扫荡在小弹窗关闭时停止了。用网页上的「蛛」悬浮窗开始，收起后也会继续扫。'
          :'游戏页面刷新过，上次的扫荡已停止。想刷新后自动接着扫，请打开「刷新接续」。';
        setApplyMsg(status.textContent);
      }
    }
    return { onOpen, resumeSweep:()=>queueSweepResume(0) };
  }

  window.SpiderElitePanel={setup};
})();
