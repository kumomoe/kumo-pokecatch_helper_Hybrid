(() => {
  'use strict';
  const site=new URL(chrome.runtime.getURL('elite-engine/host.html?spiderElite=1'));
  const regions={kanto:'关都',johto:'城都',hoenn:'丰缘',sinnoh:'神奥',unova:'合众',kalos:'卡洛斯'};
  const pctFmt=new Intl.NumberFormat('zh-CN',{style:'percent',maximumFractionDigits:1});
  const numFmt=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:0});

  function setup(send,{resume=false}={}) {
    const byId=id=>document.getElementById(id);
    const form=byId('elite-form'),load=byId('elite-load'),launch=byId('elite-launch'),status=byId('elite-status');
    const result=byId('elite-result');
    const grid=byId('elite-grid'),dailyInfo=byId('elite-daily-info'),actionRow=byId('elite-action-row');
    const leftCol=byId('elite-left-col');
    const boss=byId('elite-boss'),tier=byId('elite-tier');
    const leagueRegion=byId('elite-league-region'),leagueTier=byId('elite-league-tier');
    const megaBoss=byId('elite-mega-boss'),megaTier=byId('elite-mega-tier');
    const towerSubmode=byId('elite-tower-submode');
    const towerFloor=byId('elite-tower-floor'),towerFloorLabel=byId('elite-tower-floor-label');
    const towerMaxFloor=byId('elite-tower-maxfloor'),towerMaxFloorLabel=byId('elite-tower-maxfloor-label');
    const towerTheme1=byId('elite-tower-theme1'),towerTheme1Label=byId('elite-tower-theme1-label');
    const towerTheme2=byId('elite-tower-theme2'),towerTheme2Label=byId('elite-tower-theme2-label');
    const runs=byId('elite-runs'),runsLabel=byId('elite-runs-label');
    const ignoreMining=byId('elite-ignore-mining');
    const hideCleared=byId('elite-hide-cleared'),hideClearedWrap=byId('elite-hide-cleared-wrap');
    const hideTiers=byId('elite-hide-tiers');
    const autoBanToggle=byId('elite-auto-ban');
    const skipGemToggle=byId('elite-skip-gem');
    const lendSelect=byId('elite-lend-rate');
    const submitRow=byId('elite-submit-row'),applyBtn=byId('elite-apply-btn'),applyMsg=byId('elite-apply-msg');
    const autoGoWrap=byId('elite-autogo-wrap'),autoGoBtn=byId('elite-autogo-btn');
    const autoGoRateBtns=[...document.querySelectorAll('[data-autogo-rate]')];
    const sweepCatchNormal=byId('elite-sweep-catch-normal');
    const sweepCatchShiny=byId('elite-sweep-catch-shiny'),sweepShinyHint=byId('elite-sweep-shiny-hint');
    const sweepLegendList=byId('elite-sweep-legend-list'),sweepLeagueList=byId('elite-sweep-league-list');
    const sweepLegendAll=byId('elite-sweep-legend-all'),sweepLegendClear=byId('elite-sweep-legend-clear');
    const sweepLeagueAll=byId('elite-sweep-league-all'),sweepLeagueClear=byId('elite-sweep-league-clear');
    const exclusionsWrap=byId('elite-exclusions-wrap');
    const search=byId('elite-exclusion-search'),refresh=byId('elite-exclusion-refresh');
    const list=byId('elite-exclusion-list'),count=byId('elite-exclusion-count'),exclusions=byId('elite-exclusions');
    const modeTabs=[...form.querySelectorAll('.elite-mode-tab')];
    const modeFields=[...form.querySelectorAll('[data-modes]')];
    const exclusionKey='spiderEliteExclusions';
    const ignoreMiningKey='spiderEliteIgnoreMining';
    const hideClearedKey='spiderEliteHideCleared';
    const hideTiersKey='spiderEliteHideTiers';
    const sweepCatchNormalKey='spiderEliteSweepCatchNormal';
    const sweepCatchShinyKey='spiderEliteSweepCatchShiny';
    const sweepLegendsKey='spiderEliteSweepLegends';
    const sweepLeaguesKey='spiderEliteSweepLeagues';
    const activeModeKey='spiderEliteActiveMode';
    const sweepRateKey='spiderEliteSweepRate';
    const runsKey='spiderEliteRuns';
    const autoBanKey='spiderEliteAutoBan';
    const skipGemKey='spiderEliteSkipGem';
    const lendKey='spiderEliteLend', lendRateKey='spiderEliteLendRate';
    const lendRates=[0,30,50,70,100];
    // 12.96.0.5 存的是开关，开着的按「低于 100%」接续
    const lendRateOf=(rate,oldSwitch)=>lendRates.includes(rate)?rate:oldSwitch===true?100:0;
    const isFloating=new URLSearchParams(location.search).has('floating');
    const excluded=new Set();
    const sweepSelectedLegends=new Set();
    const sweepSelectedLeagues=new Set();
    let activeMode='legend_elite';
    let catalog=null;
    let cleared={elite:{},league:{},shinyCaught:{},openElite:{},openChroma:{},chromaStage:{},normalState:{},isRoam:{},openLeague:{}};
    let pendingApply=null;
    let daily={candy:null,bloc:null};
    let dailyRetryTimer=null;
    let choices=[], rosterBusy=false, simulating=false;
    let autoGoRunning=false, autoGoStop=false, autoGoThreshold=0.75;
    let searchTimer=null;
    const saved=chrome.storage.local.get([exclusionKey,ignoreMiningKey,hideClearedKey,hideTiersKey,sweepCatchNormalKey,sweepCatchShinyKey,sweepLegendsKey,sweepLeaguesKey,activeModeKey,sweepRateKey,runsKey,autoBanKey,skipGemKey,lendKey,lendRateKey]).then(data=>{
      if(Array.isArray(data[exclusionKey])){
        for(const key of data[exclusionKey])if(typeof key==='string')excluded.add(key);
      }
      if(Array.isArray(data[sweepLegendsKey])){
        for(const key of data[sweepLegendsKey])if(typeof key==='string')sweepSelectedLegends.add(key);
      }
      if(Array.isArray(data[sweepLeaguesKey])){
        for(const key of data[sweepLeaguesKey])if(typeof key==='string')sweepSelectedLeagues.add(key);
      }
      ignoreMining.checked=!!data[ignoreMiningKey];
      hideCleared.checked=!!data[hideClearedKey];
      if(hideTiers)hideTiers.checked=!!data[hideTiersKey];
      // 默认开：关着时没抓到的神兽（包括游走神兽）会全部跳过
      if(sweepCatchNormal)sweepCatchNormal.checked=data[sweepCatchNormalKey]!==false;
      if(sweepCatchShiny)sweepCatchShiny.checked=!!data[sweepCatchShinyKey];
      if(autoBanToggle)autoBanToggle.checked=!!data[autoBanKey];
      if(skipGemToggle)skipGemToggle.checked=!!data[skipGemKey];
      lendSelect.value=String(lendRateOf(data[lendRateKey],data[lendKey]));
      if(typeof data[activeModeKey]==='string'&&modeTabs.some(t=>t.dataset.mode===data[activeModeKey])){
        activeMode=data[activeModeKey];
      }
      if([50,75,90].includes(Number(data[sweepRateKey]))){
        const pct=Number(data[sweepRateKey]);
        autoGoThreshold=pct/100;
        for(const b of autoGoRateBtns)b.setAttribute('aria-pressed',String(Number(b.dataset.autogoRate)===pct));
      }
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
    function setApplyMsg(text,tone=''){
      if(!applyMsg)return;
      applyMsg.textContent=text||'';
      applyMsg.hidden=!text;
      applyMsg.dataset.tone=tone||'';
    }

    function resetApplyBtn(){
      pendingApply=null;
      applyBtn.textContent='一键应用';
      applyBtn.disabled=true;
      applyBtn.title='请先点击「模拟配队」生成推荐阵容';
      setApplyMsg('');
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
        const unavailable=v===0?!selected?.noElite:!!selected?.noElite&&v<=5;
        const alreadyCleared=(v>=1&&v<=5&&hidePassedTiers&&v<=best)||(v===6&&shinyDone);
        opt.disabled=!selected||unavailable||noChroma||alreadyCleared;
        opt.hidden=unavailable||alreadyCleared;
        if(!opt.disabled&&!firstAvail)firstAvail=opt;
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
      const parts=[];
      if(normalOn){
        parts.push('已开启捕捉普通传说：先捕获勾选的未捉普通神兽（游走神兽剩余游走果 <1 小时自动补吃），再进行精英挑战');
      }
      parts.push(shinyOn
        ?'已开启捕捉异色：扫荡完精英 1–6 阶后，将继续重复捕捉该神兽异色精灵直到捕获'
        :'关闭捕捉异色：仅扫荡精英 1–5 阶与第 6 阶闪光挑战，不继续抓异色精灵');
      const base=parts.join('；')+'。';
      sweepShinyHint.textContent=isFloating
        ?base+'（收起悬浮窗后后台持续运行）'
        :base+'（请用网页「蛛」悬浮窗开启，收起后后台不中断）';
      sweepShinyHint.classList.toggle('is-on',shinyOn||normalOn);
    }

    function getSweepLegendEntries(){
      if(!catalog?.legendBosses)return [];
      const byZone=new Map();
      const hasOpen=Object.keys(cleared.openElite||{}).length>0;
      const hasNormal=Object.keys(cleared.normalState||{}).length>0;
      const catchNormalOn=!!sweepCatchNormal?.checked;
      for(const item of catalog.legendBosses){
        const [zid,fid]=String(item.key||'').split(':');
        if(!zid)continue;
        const activeFoe=cleared.openElite?.[zid];
        if(activeFoe&&Number(fid||zid)!==Number(activeFoe))continue;
        if(bossShinyCaught(item))continue;
        const eliteOpen=hasOpen?!!activeFoe:true;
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
      const pct=Math.round(autoGoThreshold*100);
      autoGoBtn.textContent=total
        ?`开始一键扫荡（已选 ${total} 项 · 胜率 ≥ ${pct}%）`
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
        head.append(node('span',(regions[regKey]||regKey)+'（'+listInReg.length+'）'),toggleBtn);
        const chips=node('div','','elite-sweep-chips');
        for(const entry of listInReg){
          const checked=sweepSelectedLegends.has(entry.zid);
          const label=document.createElement('label');
          label.className='elite-sweep-chip'+(checked?' is-checked':'')+(entry.isOpen?'':' is-locked');
          const cb=document.createElement('input');
          cb.type='checkbox';
          cb.checked=checked;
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
            if(entry.normalOpen)badge=entry.item.noElite?'普通→异色':`普通→精英${maxTier}`;
            else if(entry.normSt==='closed'||entry.normSt==='wait')badge='普通(待开放)';
            else if(entry.normSt==='sealed')badge='需解谜';
            else badge='未解锁';
          }else if(entry.item.noElite){
            badge=entry.isOpen&&stg>=2?'可捉异色':'暂不可打';
          }else{
            badge=!entry.isOpen
              ?'暂不可打'
              :(best<5?`精英${best+1}→${maxTier}`:(stg===2?'异色团体战':stg===1?'闪光挑战':'已通关'));
          }
          label.append(cb,node('span',shortName),node('small',badge));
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
        const badge=!entry.isOpen?'未开放':`精英${best+1}→5`;
        label.append(cb,node('span',entry.reg.name),node('small',badge));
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
            node('span',(c.day?'日期 '+c.day+' · ':'')+'自动按当日属性模拟（F1 → F120）')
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
      const isTowerClimb=activeMode==='tower'&&towerSubmode.value==='climb';
      for(const field of modeFields){
        const modes=field.dataset.modes.split(/\s+/);
        field.hidden=!modes.includes(activeMode);
      }
      const skipBox=byId('elite-sweep-skips');
      if(skipBox&&!skipBox.querySelector('li'))skipBox.hidden=true;
      if(activeMode==='tower'){
        towerFloorLabel.hidden=isTowerClimb;
        towerTheme1Label.hidden=isTowerClimb;
        towerTheme2Label.hidden=isTowerClimb;
        towerMaxFloorLabel.hidden=!isTowerClimb;
      }
      grid.hidden=isSimple||activeMode==='world_boss'||activeMode==='sweep';
      exclusionsWrap.hidden=isSimple;
      actionRow.classList.toggle('is-simple',isSimple);
      runsLabel.hidden=isSimple||isTowerClimb;
      const leftHidden=runsLabel.hidden&&hideClearedWrap.hidden&&activeMode!=='sweep';
      leftCol.hidden=leftHidden;
      actionRow.classList.toggle('is-single-col',leftHidden);
      const isTower=activeMode==='tower';
      const isSweep=activeMode==='sweep';
      ignoreMining.closest('label').hidden=isSweep;
      submitRow.hidden=isSweep;
      applyBtn.hidden=isTower;
      submitRow.classList.toggle('is-single',isTower);
      if(isSweep)renderSweepLists();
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
        label.append(input,node('span',choice.label));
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

    async function readBox(sweepTarget,lendTarget){
      await saved;
      const box=await send('mega-elite-box',{options:{includeMining:activeMode!=='sweep'&&!autoGoRunning&&ignoreMining.checked,sweepTarget,...(lendTarget?{lent:true,lendTarget}:{})}});
      if(!Array.isArray(box?.mons)||(!autoGoRunning&&!box.mons.length)){
        const error=Error(box?.error||'请打开游戏页，确认队伍或仓库有宝可梦。');
        error.retryable=!box||/暂未读到游戏数据|等待游戏载入仓库|游戏仓库暂不可用/.test(box.error||'');
        throw error;
      }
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
          isRoam:box.cleared.isRoam||{},
          openLeague:box.cleared.openLeague||{}
        };
        rebuildClearedDropdowns();
      }
      if(sweepTarget)return box;
      const seen=new Set();
      choices=(box.choices||[]).flatMap(({key,name,mining},index)=>{
        const mon=box.mons[index];
        if(typeof key!=='string'||!mon||mon.lent||seen.has(key))return [];
        seen.add(key);
        const label=(mon.shiny?'异色 ':'')+name+(mining?'（挖矿中）':'')+' · Lv.'+mon.level+'／'+mon.rank+' 阶';
        return [{key,label,searchText:(label+' #'+mon.id).toLowerCase()}];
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
        await readBox();
        if(allowRetry&&(!daily.candy?.type||!daily.bloc?.boss)){
          clearTimeout(dailyRetryTimer);
          dailyRetryTimer=setTimeout(()=>{void refreshChoices(false);},1600);
        }
      }
      catch(error){count.textContent=error.message;}
      finally{rosterBusy=false;exclusions.disabled=false;}
    }

    refresh.onclick=()=>void refreshChoices();
    ignoreMining.onchange=()=>{
      void chrome.storage.local.set({[ignoreMiningKey]:ignoreMining.checked}).catch(()=>{});
      void refreshChoices();
    };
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
      const job=pendingApply;
      applyBtn.disabled=true;
      applyBtn.textContent='应用中…';
      setApplyMsg('正在写入游戏队伍…');
      try{
        const useAutoBan=!!autoBanToggle?.checked&&(job.mode==='legend_elite'||job.mode==='league_elite');
        const applied=await send('mega-elite-apply',{options:{...job,autoBan:useAutoBan,manualRestore:false}});
        if(!applied?.applied)throw Error(applied?.error||'应用队伍失败，请重试。');
        applyBtn.textContent='已应用';
        const banNote=applied.autoBanCount?'已自动同步 '+applied.autoBanCount+' 只宝可梦的推荐禁招，挑战结束后自动复原。':'';
        const okText='已将 '+applied.count+' 只宝可梦按推荐顺序放入'+(applied.label||'专属队伍')+'。'+banNote+
          (applied.opened?'':'可在游戏对应界面查看已应用的配队。');
        status.textContent=okText;
        setApplyMsg(okText,'ok');
      }catch(error){
        status.textContent=error.message;
        setApplyMsg(error.message,'err');
        applyBtn.textContent='一键应用';
        applyBtn.disabled=false;
      }
    };
    towerSubmode.onchange=()=>syncVisibility();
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

    function request(op,options){
      if(!window.SpiderEliteLocalEngine?.call)return Promise.reject(Error('本地模拟引擎未就绪，请刷新重试。'));
      return window.SpiderEliteLocalEngine.call(op,options,msg=>{status.textContent=msg;});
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
        const tdLv=node('td','Lv.'+mon.level+'·'+mon.rank+'阶','elite-col-lv');
        const hasBan=Array.isArray(mon.ban)&&mon.ban.length>0;
        const tdBan=node('td',hasBan?mon.ban.join('、'):'—',hasBan?'elite-col-ban is-ban':'elite-col-ban');
        row.append(tdName,tdLv,tdBan);
      }
      return table;
    }

    function renderResult({value,box,indices,lentNote}){
      const card=node('div','','elite-result-card');
      card.append(node('h3',value.title));
      const metrics=node('div','','elite-metrics');
      const s=value.summary||{};
      const isTowerClimb=value.mode==='tower'&&value.towerSubMode==='climb';
      if(value.mode==='candy'||isTowerClimb){
        metrics.append(node('span','平均通关 F'+Number(s.avgFloor||0).toFixed(1),'elite-metric is-accent'));
        if(Number.isFinite(s.maxFloor))metrics.append(node('span','最高 F'+s.maxFloor,'elite-metric'));
        if(s.milestones){
          for(const [k,v] of Object.entries(s.milestones)){
            if(typeof v==='number')metrics.append(node('span',k+' 达标 '+pctFmt.format(v),'elite-metric'));
          }
        }
        metrics.append(node('span','模拟 '+(s.runs||0)+' 场','elite-metric'));
      }else if(value.mode==='bloc'){
        metrics.append(
          node('span','平均进度 '+Number(s.avgProgressSteps||0).toFixed(2)+' 档','elite-metric is-accent'),
          node('span','平均总伤 '+numFmt.format(s.avgTotalDamage||0),'elite-metric'),
          node('span','模拟 '+(s.runs||0)+' 场','elite-metric')
        );
      }else{
        metrics.append(
          node('span','估算胜率 '+pctFmt.format(s.winRate||0),'elite-metric is-accent'),
          node('span','模拟 '+(s.runs||0)+' 场','elite-metric')
        );
        if(typeof s.avgSurvivors==='number'){
          metrics.append(node('span','平均存活 '+s.avgSurvivors.toFixed(1)+' 只','elite-metric'));
        }
      }
      card.append(metrics);
      const alertInfo=value.banOptAlert;
      const bannedMons=(value.team||[]).filter(m=>Array.isArray(m.ban)&&m.ban.length>0);
      if(alertInfo||bannedMons.length){
        const boxEl=node('div','','elite-ban-alert');
        const gainText=alertInfo&&alertInfo.beforeText&&alertInfo.afterText
          ?`（${alertInfo.comparedLabel||'较不禁用变化技'}：${alertInfo.beforeText} → ${alertInfo.afterText}${alertInfo.deltaText?'，'+alertInfo.deltaText:''}）`
          :'';
        boxEl.append(node('div','⚡ 变化技优化提醒'+gainText,'elite-ban-alert-title'));
        const list=alertInfo?.items?.length
          ?alertInfo.items.map(it=>it.text).filter(Boolean)
          :bannedMons.map(m=>`${m.name} 禁用 ${m.ban.join('、')}`);
        if(list.length)boxEl.append(node('div',list.join('；'),'elite-ban-alert-body'));
        card.append(boxEl);
      }
      if(isTowerClimb){
        card.append(node('p',s.bannedCount?'以下为全盒冲层中建议禁用变化技的前排宝可梦（共 '+s.fullBoxCount+' 只入塔）：':'全盒共 '+s.fullBoxCount+' 只入塔，前排无需额外禁用变化技（以下为前排主力参考）：','elite-result-note'));
      }
      card.append(buildTeamTable(value.team,box,indices));

      card.append(node('p',(isTowerClimb?'对战塔全盒自动接力。':'')+'搜索候选 '+value.count+' 项'+(value.omitted?' · 模拟站暂未收录 '+value.omitted+' 项':'')+(ignoreMining.checked?' · 已含挖矿中宝可梦':'')+'。','elite-result-note'));

      if(lentNote)card.append(node('p',lentNote,'elite-result-note'));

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
    }

    load.onclick=async()=>{
      load.disabled=true;
      status.textContent='正在初始化本地引擎…';
      try{
        const data=await request('list');
        if(!data?.legendBosses?.length)throw Error('本地引擎没有提供有效的配队数据。');
        catalog=data;

        rebuildClearedDropdowns();

        const typeEntries=Object.entries(data.typeNames||{});
        towerTheme1.replaceChildren(...typeEntries.map(([k,v])=>new Option(v,k)));
        towerTheme2.replaceChildren(...typeEntries.map(([k,v])=>new Option(v,k)));
        if(towerTheme1.querySelector('[value="dragon"]'))towerTheme1.value='dragon';
        if(towerTheme2.querySelector('[value="ice"]'))towerTheme2.value='ice';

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
      if(event.target===autoBanToggle||event.target===skipGemToggle||event.target===sweepCatchNormal||event.target===sweepCatchShiny)return;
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
      if(activeMode==='candy')return {mode:'candy',candyType:daily.candy?.type||''};
      if(activeMode==='bloc')return {mode:'bloc',blocBossId:daily.bloc?.boss||0,blocTaste:daily.bloc?.taste||''};
      if(activeMode==='tower')return {
        mode:'tower',towerSubMode:towerSubmode.value,
        towerFloor:Number(towerFloor.value)||80,towerMaxFloor:Number(towerMaxFloor.value)||200,
        towerTheme1:towerTheme1.value||'dragon',towerTheme2:towerTheme2.value||'ice',
        runs:Number(runs.value)||300
      };
      return base;
    }

    async function runTeam(options,box,{useExclusions=true,onReady}={}){
      const indices=box.mons.flatMap((_,index)=>useExclusions&&excluded.has(box.choices?.[index]?.key)?[]:[index]);
      if(!indices.length)return {box,indices};
      onReady?.(indices.length);
      const groupMap=new Map();
      const groups=indices.map(index=>{
        const key=box.choices?.[index]?.key??index;
        if(!groupMap.has(key))groupMap.set(key,groupMap.size);
        return groupMap.get(key);
      });
      const value=await request('run',{...options,mons:indices.map(index=>box.mons[index]),groups,bonus:box.bonus});
      return {box,indices,value,winRate:Number(value?.summary?.winRate)||0};
    }

    // 自己的队伍胜率低于所选门槛时，才读取好友助战再算一次；胜率更高才换成带助战的结果
    async function considerLent(own,options,lendTarget,{sweepTarget,stopped,onStage}={}){
      const rate=Number(lendSelect.value);
      if(!lendTarget||!rate||!own.value)return own;
      const ownText='只用自己的宝可梦胜率 '+pctFmt.format(own.winRate);
      if(own.winRate>=rate/100)return {...own,lentNote:ownText+'，不低于 '+rate+'%，没有借助战。'};
      onStage?.(ownText+'，低于 '+rate+'%，正在加入好友助战再算一次…');
      const low=ownText+'，低于 '+rate+'%';
      let box;
      try{box=await readBox(sweepTarget,lendTarget);}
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
      const lent=await runTeam(options,box);
      const borrowed=lent.value?.team.some(mon=>Number.isInteger(mon.boxIndex)&&box.mons[lent.indices[mon.boxIndex]]?.lent);
      if(!borrowed||lent.winRate<=own.winRate)
        return {...kept,lentNote:low+'；加入 '+box.lent.count+' 只可借的好友助战后没有提高，仍用自己的队伍。'+tail};
      return {...lent,lentNote:low+'；借助战后提高到 '+pctFmt.format(lent.winRate)+'。借来的打赢这一关后归还，当天不能再借同一只。'+tail};
    }

    form.onsubmit=async event=>{
      event.preventDefault();
      if(rosterBusy||simulating)return;
      clearTimeout(dailyRetryTimer);
      simulating=true;
      const controls=[...form.querySelectorAll('button,select,input,fieldset')];
      controls.forEach(el=>{el.disabled=true;});
      status.textContent='正在读取当前游戏仓库…';
      result.replaceChildren();
      resetApplyBtn();
      try{
        const box=await readBox();
        // 读完仓库后，隐藏已通关的目标可能换了首领，所以这时才取选项
        const options=collectOptions();
        const useExclusions=activeMode!=='candy'&&activeMode!=='bloc';
        const own=await runTeam(options,box,{useExclusions,onReady:count=>{status.textContent='正在搜索 '+count+' 只宝可梦的最优阵容…';}});
        if(!own.indices.length)throw Error('当前仓库的宝可梦已全部禁用，请取消一部分勾选。');
        renderResult(await considerLent(own,options,lendTargetOf(options),{onStage:text=>{status.textContent=text;}}));
        status.textContent='';
      }catch(error){
        status.textContent=error.message;
        if(error.message.startsWith('模拟超时')){
          form.hidden=true;
          launch.hidden=false;
        }
      }finally{
        simulating=false;
        controls.forEach(el=>{el.disabled=false;});
        if(!pendingApply)applyBtn.disabled=true;
        updateChromaTier(boss,tier,catalog?.legendBosses);
        updateLeagueTier();
        updateChromaTier(megaBoss,megaTier,catalog?.megaZoneBosses);
      }
    };

    for(const btn of autoGoRateBtns){
      btn.onclick=()=>{
        if(autoGoRunning)return;
        const pct=Number(btn.dataset.autogoRate)||75;
        autoGoThreshold=pct/100;
        for(const b of autoGoRateBtns)b.setAttribute('aria-pressed',String(b===btn));
        void chrome.storage.local.set({[sweepRateKey]:pct}).catch(()=>{});
        updateSweepStartLabel();
      };
    }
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

    async function waitBattleDone(stopWhenCatchOff=false,sendBattle=send,zoneId,onProgress){
      while(!autoGoStop){
        if(stopWhenCatchOff&&!sweepCatchShiny?.checked)return false;
        await new Promise(r=>setTimeout(r,2000));
        if(stopWhenCatchOff&&!sweepCatchShiny?.checked)return false;
        const st=await sendBattle('mega-elite-battle-state');
        if(!st||st.error)continue;
        if(zoneId!=null?Number(st.zoneId)!==Number(zoneId):!st.inBattle)return true;
        onProgress?.(st);
      }
      return false;
    }

    let sweepLease=null;
    let startingSweep=false;
    const checkpoint=(op,data={})=>send('mega-sweep-resume',{op,...data});
    function currentSweepPlan(){
      return {
        legends:[...sweepSelectedLegends],leagues:[...sweepSelectedLeagues],
        runs:runs.value,threshold:autoGoThreshold,excluded:[...excluded],
        catchNormal:!!sweepCatchNormal?.checked,catchShiny:!!sweepCatchShiny?.checked,
        autoBan:!!autoBanToggle?.checked,skipGem:!!skipGemToggle?.checked,lendRate:Number(lendSelect.value)
      };
    }
    async function startSweep(restored){
        if(startingSweep||autoGoRunning||simulating||!catalog)return;
        if(!restored&&(rosterBusy||activeMode!=='sweep'))return;
        startingSweep=true;
        let checkpointState;
        try{
          checkpointState=restored||await checkpoint('start',{plan:currentSweepPlan()});
        }finally{startingSweep=false;}
        if(!checkpointState?.lease){
          setApplyMsg(checkpointState?.error||'等待游戏载入后再启动扫荡','err');
          return;
        }
        sweepLease=checkpointState.lease;
        const plan=checkpointState.plan;
        const sweepSend=async(type,data={})=>{
          const state=await send(type,{...data,sweepLease:checkpointState.lease});
          if(state?.error==='原扫荡已停止或页面已刷新')throw Error(state.error);
          if(!state||/暂未读到游戏数据|游戏冒险界面尚未就绪/.test(state.error||'')){
            const error=Error('扫荡暂时断开，等待游戏恢复');
            error.retryable=true;
            throw error;
          }
          return state;
        };
        const runCount=Number(plan.runs)||300;
        const isCatchShinyOn=()=>!!sweepCatchShiny?.checked;
        const initialLegends=getSweepLegendEntries().filter(e=>plan.legends.includes(e.zid));
        const initialLeagues=getSweepLeagueEntries().filter(e=>plan.leagues.includes(e.key));
        if(!initialLegends.length&&!initialLeagues.length){
          await checkpoint('finish',{lease:sweepLease});
          sweepLease=null;
          setApplyMsg('没有剩余的扫荡目标。','ok');
          return;
        }
        autoGoRunning=true;
        autoGoStop=false;
        simulating=true;
        autoGoBtn.textContent='停止扫荡';
        autoGoBtn.disabled=false;
        autoGoBtn.classList.add('is-running');
        let clearedCount=0, skippedCount=0, retry=false;
        // 跳过的目标和原因一直列在下方；failure 是当前目标刚才没打成的原因，temp 表示临时情况，稍后会再试
        const skips=new Map();
        let failure=null;
        renderSkips(skips);
        function skip(prefix,reason,{temp=false,tone=''}={}){
          skippedCount++;
          failure={temp,reason:prefix.replace(/^\[[^\]]*\]\s*/,'')+'：'+reason};
          setApplyMsg(prefix+' · '+reason,tone);
          return {skip:true};
        }
        function noteSkip(key,reason){
          skips.set(key,reason);
          renderSkips(skips);
        }

        async function simulateAndApply(reqPayload,progressPrefix,opts={}){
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
          if(!opts.ignoreWinRate&&winRate<autoGoThreshold){
            return skip(progressPrefix,`胜率 ${pctFmt.format(winRate)}，低于设定的 ${Math.round(autoGoThreshold*100)}%`);
          }
          const slots=value.team.map(mon=>({index:Number.isInteger(mon.boxIndex)?indices[mon.boxIndex]:undefined,id:mon.id,shiny:!!mon.shiny,banKeys:Array.isArray(mon.banKeys)?mon.banKeys:[]}));
          const borrowed=slots.some(slot=>box.mons[slot.index]?.lent);
          const applied=await sweepSend('mega-elite-apply',{options:{rosterId:box.rosterId,slots,...(borrowed?{lent:true}:{}),mode:opts.applyMode||value.mode,zoneId:value.zoneId,region:value.region,silent:true,autoBan:!!autoBanToggle?.checked,manualRestore:true}});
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
            const prepPrefix=`${posText} ${shortName} · 游走配队（5号位）`;
            const prep=await simulateAndApply({mode:'legend_elite',boss:entry.item.key,tier:1},prepPrefix,{ignoreWinRate:true,applyMode:'roam_team'});
            if(!prep.ok||autoGoStop)return;
            let lastCh=null;
            while(!autoGoStop){
              const res=await sweepSend('mega-elite-start-battle',{options:{mode:'roam_normal',zoneId:Number(zid)}});
              if(res?.caught){
                setApplyMsg(`${shortName}（游走）已成功捕获！`,'ok');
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
              status.textContent=`${posText} ${shortName} · 追踪游走捕捉中 · ${res.chapterName}${movedNote}`;
              setApplyMsg(`${posText} ${shortName} · 在「${res.chapterName}」自动遇敌捕捉中${berryNote}${minLeft}…`,'ok');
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
          const simPayload=entry.item.noElite
            ?{mode:'legend_capture',boss:entry.item.key}
            :{mode:'legend_elite',boss:entry.item.key,tier:1};
          const prepare=()=>simulateAndApply(simPayload,prefix,{ignoreWinRate:true,applyMode:'legend_elite'});
          const prep=await prepare();
          if(!prep.ok||autoGoStop)return;
          let tries=0;
          while(!autoGoStop){
            tries++;
            const trySuffix=tries>1?`（第 ${tries} 次）`:'';
            const launched=await sweepSend('mega-elite-start-battle',{options:{mode:'legend_normal',zoneId:Number(zid)}});
            if(launched?.caught){
              setApplyMsg(`${shortName}（普通）已成功捕获！`,'ok');
              await readBox();
              return;
            }
            if(launched?.lentGone){
              if(!(await prepare()).ok||autoGoStop)return;
              tries--;
              continue;
            }
            if(!launched?.started){
              skip(prefix+trySuffix,`未能进入普通捕捉，${launched?.error||'游戏没有回应'}`,{temp:true});
              return;
            }
            status.textContent=`${prefix}${trySuffix} · 战斗捕捉中…`;
            setApplyMsg(`${prefix}${trySuffix} · 正在挑战捕捉普通传说，等待结算…`,'ok');
            await waitBattleDone(false,sweepSend,zid);
            clearedCount++;
            await new Promise(r=>setTimeout(r,800));
            await readBox();
            if(cleared.normalState?.[zid]==='done'){
              setApplyMsg(`${shortName}（普通）已成功捕获！`,'ok');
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

          const foeId=Number(activeItem.key.split(':')[1]);
          // Phase 1: Elites 1..5 (retry indefinitely until cleared; skip for noElite Drive forms)
          let curBest=bossBestTier(activeItem);
          if(!activeItem.noElite){
            for(let tierNum=curBest+1;tierNum<=5;tierNum++){
              if(autoGoStop)return;
              const prefix=`${posText} ${shortName} · 精英 ${tierNum}`;
              const prepare=()=>simulateAndApply({mode:'legend_elite',boss:activeItem.key,tier:tierNum},prefix);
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
                await waitBattleDone(false,sweepSend,zid);
                clearedCount++;
                await new Promise(r=>setTimeout(r,800));
                await readBox();
                if(bossBestTier(activeItem)>=tierNum)break;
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
            const prepare=()=>simulateAndApply({mode:'legend_elite',boss:activeItem.key,tier:6},prefix);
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
              await waitBattleDone(false,sweepSend,zid);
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
            let attempt=0;
            while(!autoGoStop&&isCatchShinyOn()&&!bossShinyCaught(activeItem)){
              attempt++;
              const prefix=`${posText} ${shortName} · ✦ 异色团体战 #${attempt}`;
              let prep=cachedChromaPrep;
              if(!prep){
                prep=await simulateAndApply({mode:'legend_elite',boss:activeItem.key,tier:6},prefix);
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
              const done=await waitBattleDone(true,sweepSend,zid,st=>{
                if(st.chroma===2&&st.throws>0)status.textContent=`${prefix} · 累计已投 ${st.throws} 球 · ${winRateText}`;
              });
              if(!done){
                await sweepSend('mega-elite-leave-catch',{options:{zoneId:Number(zid)}}).catch(()=>{});
                break;
              }
              clearedCount++;
              await new Promise(r=>setTimeout(r,800));
              await readBox();
              stg=Number(cleared.chromaStage?.[zid])||0;
              if(bossShinyCaught(activeItem)||(stg===3&&Number(cleared.openElite?.[zid])===Number(activeFoe))){
                setApplyMsg(`${shortName} 异色已成功捕获！`,'ok');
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
              await waitBattleDone(false,sweepSend);
              clearedCount++;
              await new Promise(r=>setTimeout(r,800));
              await readBox();
              if(leagueBestTier(entry.key)>=tierNum)break;
              setApplyMsg(`${prefix} · 第 ${tries} 次未通关，继续自动重打…`);
            }
          }
        }

        try{
          await readBox();
          const nameOf=t=>t.kind==='legend'?t.entry.item.name.replace(/\s*\(Lv\.\d+\).*$/,'').trim():t.entry.reg.name+' 精英联盟';
          // 先抓勾选里还没抓到的普通传说。限时段的、正在游走的，每轮都重新看一次，开放了就去抓
          const normalTries=new Map(), normalGivenUp=new Set();
          async function catchNormals(){
            if(!sweepCatchNormal?.checked)return;
            const targets=initialLegends.filter(e=>['open','roam_open'].includes(cleared.normalState?.[e.zid])&&!normalGivenUp.has(e.zid));
            for(let i=0;i<targets.length&&!autoGoStop;i++){
              const entry=targets[i], key='legend:'+entry.zid;
              failure=null;
              try{
                await runOneNormalLegend(entry,`[普通 ${i+1}/${targets.length}]`);
              }finally{
                if(autoBanToggle?.checked)await sweepSend('mega-elite-restore-bans').catch(()=>{});
              }
              if(autoGoStop||!failure)continue;
              const tries=(normalTries.get(entry.zid)||0)+1;
              normalTries.set(entry.zid,tries);
              if(!failure.temp||tries>=3){normalGivenUp.add(entry.zid);noteSkip(key,failure.reason);}
            }
            if(targets.length&&!autoGoStop)await readBox();
          }
          // 等多久都不会开放的目标，返回原因；只是时段没到的返回空，继续等
          function neverOpens(t){
            if(t.kind==='league')return '该地区的联盟还没通关，精英联盟没有开放';
            const state=cleared.normalState?.[t.zid];
            if(!state||state==='done')return '';
            if(!sweepCatchNormal?.checked)return '还没抓到普通的。打开「捕捉普通传说」后才会去抓';
            if(normalGivenUp.has(t.zid))return skips.get('legend:'+t.zid)||'普通的没有抓到';
            if(state==='sealed')return '需要先在游戏里解谜';
            if(state==='locked')return cleared.isRoam?.[t.zid]?'还没解锁，或者抓到后已不在仓库里，游戏不会再让它出现':'还没解锁';
            return '';
          }

          const pendingPool=[
            ...initialLegends.map(e=>({kind:'legend',zid:e.zid,entry:e})),
            ...initialLeagues.map(e=>({kind:'league',key:e.key,entry:e}))
          ];
          const doneKeys=new Set(checkpointState.done);
          const retries=new Map();
          while(!autoGoStop){
            await readBox();
            await catchNormals();
            if(autoGoStop)break;
            const hasOpenElite=Object.keys(cleared.openElite||{}).length>0;
            const hasOpenLeague=Object.keys(cleared.openLeague||{}).length>0;
            const remaining=pendingPool.filter(t=>!doneKeys.has(t.kind+':'+(t.zid||t.key)));
            if(!remaining.length)break;

            const readyNow=[];
            const deferred=[];
            for(const t of remaining){
              const open=t.kind==='legend'
                ?(!hasOpenElite||!!cleared.openElite[t.zid])
                :(!hasOpenLeague||!!cleared.openLeague[t.key]);
              if(open){readyNow.push(t);continue;}
              const reason=neverOpens(t), key=t.kind+':'+(t.zid||t.key);
              if(!reason){deferred.push(t);continue;}
              doneKeys.add(key);
              noteSkip(key,skips.has(key)?reason:nameOf(t)+'：'+reason);
            }

            if(!readyNow.length&&!deferred.length)break;

            if(readyNow.length){
              let progressed=false;
              for(let i=0;i<readyNow.length;i++){
                if(autoGoStop)break;
                failure=null;
                const t=readyNow[i];
                const posText=`[${doneKeys.size+1}/${pendingPool.length}]`;
                try{
                  if(t.kind==='legend')await runOneLegend(t.entry,posText);
                  else await runOneLeague(t.entry,posText);
                }finally{
                  if(autoBanToggle?.checked)await sweepSend('mega-elite-restore-bans').catch(()=>{});
                }
                if(autoGoStop)break;
                const completed=t.kind+':'+(t.zid||t.key);
                // 临时没打成的先放一放，打完别的再回来，最多试 3 次
                if(failure?.temp){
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
            status.textContent=`当前可打目标已全部扫荡完，等待剩余 ${deferred.length} 个暂不可打目标开放…`;
            setApplyMsg(`等待 ${deferred.length} 个暂不可打目标开放（每 10 秒自动检测，可随时点「停止扫荡」）`);
            for(let s=0;s<10&&!autoGoStop;s++){
              await new Promise(r=>setTimeout(r,1000));
            }
          }
          const doneMsg=autoGoStop
            ?`已手动停止一键扫荡（已挑战 ${clearedCount} 场，跳过 ${skippedCount} 项）。`
            :`一键扫荡全部完成！共挑战 ${clearedCount} 场${skips.size?`，跳过 ${skips.size} 个目标，原因见下方`:''}。`;
          status.textContent=doneMsg;
          setApplyMsg(doneMsg,'ok');
        }catch(err){
          retry=!!err.retryable&&!autoGoStop;
          status.textContent=err.message;
          setApplyMsg(err.message,retry?'':'err');
        }finally{
          if(autoBanToggle?.checked)await sweepSend('mega-elite-restore-bans').catch(()=>{});
          autoGoRunning=false;
          autoGoStop=false;
          simulating=false;
          autoGoBtn.disabled=false;
          autoGoBtn.classList.remove('is-running');
          updateSweepStartLabel();
          void refreshChoices(false);
          await checkpoint(retry?'release':'finish',{lease:sweepLease}).catch(()=>{});
          sweepLease=null;
          if(retry&&resume)queueSweepResume();
        }
    }

    if(autoGoBtn){
      autoGoBtn.onclick=()=>{
        if(autoGoRunning){
          autoGoStop=true;
          autoGoBtn.textContent='正在停止…';
          autoGoBtn.disabled=true;
          void checkpoint('stop',{lease:sweepLease});
        }else void startSweep();
      };
    }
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
      const restored=await checkpoint('claim');
      if(!restored?.lease){
        if(!restored||restored.ready===false)queueSweepResume();
        return;
      }
      const {plan}=restored;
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
      runs.value=plan.runs;
      autoGoThreshold=plan.threshold;
      for(const button of autoGoRateBtns)button.setAttribute('aria-pressed',String(Number(button.dataset.autogoRate)===plan.threshold*100));
      setMode('sweep');
      try{await readBox();}catch{
        await checkpoint('release',{lease:restored.lease});
        queueSweepResume(2000);
        return;
      }
      await startSweep(restored);
    }
    form.addEventListener('change',()=>{
      if(autoGoRunning&&!autoGoStop&&sweepLease)void checkpoint('settings',{lease:sweepLease,plan:currentSweepPlan()});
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
    }
    return { onOpen, resumeSweep:()=>queueSweepResume(0) };
  }

  window.SpiderElitePanel={setup};
})();
