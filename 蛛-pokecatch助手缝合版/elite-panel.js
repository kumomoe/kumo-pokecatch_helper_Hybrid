(() => {
  'use strict';
  const site=new URL('https://ranni0225.github.io/some-random-bugs/?spiderElite=1');
  const regions={kanto:'关都',johto:'城都',hoenn:'丰缘',sinnoh:'神奥',unova:'合众',kalos:'卡洛斯'};
  const pctFmt=new Intl.NumberFormat('zh-CN',{style:'percent',maximumFractionDigits:1});
  const numFmt=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:0});

  function setup(send) {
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
    const submitRow=byId('elite-submit-row'),applyBtn=byId('elite-apply-btn'),applyMsg=byId('elite-apply-msg');
    const autoGoWrap=byId('elite-autogo-wrap'),autoGoBtn=byId('elite-autogo-btn');
    const autoGoRateBtns=[...document.querySelectorAll('[data-autogo-rate]')];
    const exclusionsWrap=byId('elite-exclusions-wrap');
    const search=byId('elite-exclusion-search'),refresh=byId('elite-exclusion-refresh');
    const list=byId('elite-exclusion-list'),count=byId('elite-exclusion-count'),exclusions=byId('elite-exclusions');
    const modeTabs=[...form.querySelectorAll('.elite-mode-tab')];
    const modeFields=[...form.querySelectorAll('[data-modes]')];
    const exclusionKey='spiderEliteExclusions';
    const ignoreMiningKey='spiderEliteIgnoreMining';
    const hideClearedKey='spiderEliteHideCleared';
    const hideTiersKey='spiderEliteHideTiers';
    const excluded=new Set();
    let activeMode='legend_elite';
    let catalog=null;
    let cleared={elite:{},league:{},shinyCaught:{},openElite:{},openChroma:{},openLeague:{}};
    let pendingApply=null;
    let daily={candy:null,bloc:null};
    let dailyRetryTimer=null;
    let choices=[], rosterBusy=false, simulating=false;
    let autoGoRunning=false, autoGoStop=false, autoGoThreshold=0.75;
    let searchTimer=null;
    const saved=chrome.storage.local.get([exclusionKey,ignoreMiningKey,hideClearedKey,hideTiersKey]).then(data=>{
      if(Array.isArray(data[exclusionKey])){
        for(const key of data[exclusionKey])if(typeof key==='string')excluded.add(key);
      }
      ignoreMining.checked=!!data[ignoreMiningKey];
      hideCleared.checked=!!data[hideClearedKey];
      if(hideTiers)hideTiers.checked=!!data[hideTiersKey];
    }).catch(()=>{});
    let frame;
    const pending=new Map();

    function node(tag,text,className){
      const el=document.createElement(tag);
      if(text!==undefined&&text!==null)el.textContent=text;
      if(className)el.className=className;
      return el;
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
      const zid=String(item?.key||'').split(':')[0];
      return !!cleared.shinyCaught?.[zid];
    }

    function bossMaxTier(item){
      return item?.chroma&&!bossShinyCaught(item)?6:5;
    }

    function leagueBestTier(regKey){
      return Number(cleared.league?.[regKey])||0;
    }

    function fillGroupedBosses(select,items,shinyOnly=false){
      const prev=select.value;
      const filtered=hideCleared.checked
        ?(items||[]).filter(item=>shinyOnly?!bossShinyCaught(item):bossBestTier(item)<bossMaxTier(item))
        :(items||[]);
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
        const alreadyCleared=(v<=5&&hidePassedTiers&&v<=best)||(v===6&&shinyDone);
        opt.disabled=!selected||noChroma||alreadyCleared;
        opt.hidden=alreadyCleared;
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

    function rebuildClearedDropdowns(){
      if(!catalog)return;
      fillGroupedBosses(boss,catalog.legendBosses,true);
      updateChromaTier(boss,tier,catalog.legendBosses,true);
      fillLeagueRegions(catalog.leagueRegions||[]);
      updateLeagueTier();
      fillGroupedBosses(megaBoss,catalog.megaZoneBosses||[],true);
      updateChromaTier(megaBoss,megaTier,catalog.megaZoneBosses||[],true);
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
      if(activeMode==='tower'){
        towerFloorLabel.hidden=isTowerClimb;
        towerTheme1Label.hidden=isTowerClimb;
        towerTheme2Label.hidden=isTowerClimb;
        towerMaxFloorLabel.hidden=!isTowerClimb;
      }
      grid.hidden=isSimple||activeMode==='world_boss';
      exclusionsWrap.hidden=isSimple;
      actionRow.classList.toggle('is-simple',isSimple);
      runsLabel.hidden=isSimple||isTowerClimb;
      const leftHidden=runsLabel.hidden&&hideClearedWrap.hidden;
      leftCol.hidden=leftHidden;
      actionRow.classList.toggle('is-single-col',leftHidden);
      const isTower=activeMode==='tower';
      applyBtn.hidden=isTower;
      submitRow.classList.toggle('is-single',isTower);
      renderDailyInfo();
    }

    function setMode(mode){
      activeMode=mode;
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

    async function readBox(){
      await saved;
      const box=await send('mega-elite-box',{options:{includeMining:ignoreMining.checked}});
      if(!box?.mons?.length)throw Error(box?.error||'请打开游戏页，确认队伍或仓库有宝可梦。');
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
          openElite:box.cleared.openElite||{},
          openChroma:box.cleared.openChroma||{},
          openLeague:box.cleared.openLeague||{}
        };
        rebuildClearedDropdowns();
      }
      const seen=new Set();
      choices=(box.choices||[]).flatMap(({key,name,mining},index)=>{
        const mon=box.mons[index];
        if(typeof key!=='string'||!mon||seen.has(key))return [];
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
        const applied=await send('mega-elite-apply',{options:job});
        if(!applied?.applied)throw Error(applied?.error||'应用队伍失败，请重试。');
        applyBtn.textContent='已应用';
        const okText='已将 '+applied.count+' 只宝可梦按推荐顺序放入'+(applied.label||'专属队伍')+'。'+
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

    window.addEventListener('message',event=>{
      if(event.origin!==site.origin||event.source!==frame?.contentWindow||event.data?.type!=='spider-elite-result')return;
      const entry=pending.get(event.data.id);
      if(!entry)return;
      if(typeof event.data.progress==='string'){status.textContent=event.data.progress;return;}
      entry(event.data);
    });

    function request(op,options){
      return new Promise((resolve,reject)=>{
        const id=crypto.randomUUID();
        const sendMessage=()=>frame.contentWindow?.postMessage({type:'spider-elite-request',id,op,options},site.origin);
        const probe=op==='list'?setInterval(sendMessage,2500):null;
        const timer=setTimeout(()=>{
          pending.delete(id);
          clearInterval(probe);
          reject(Error(op==='list'?'连接模拟站超时，请再点一次加载。':'模拟超时。可重新加载引擎后再试。'));
        },op==='list'?32000:180000);
        pending.set(id,response=>{
          clearTimeout(timer);
          clearInterval(probe);
          pending.delete(id);
          if(response.error)reject(Error(response.error));
          else resolve(response.result);
        });
        sendMessage();
      });
    }

    function buildTeamTable(team,box,indices){
      const table=document.createElement('table');
      table.className='completed-table block-table';
      const head=table.createTHead().insertRow();
      for(const name of ['宝可梦','等级／阶数','禁用招式'])head.append(node('th',name));
      const body=table.createTBody();
      for(const mon of team){
        const rawIdx=Number.isInteger(mon.boxIndex)?indices?.[mon.boxIndex]:undefined;
        const isMining=Number.isInteger(rawIdx)&&!!box?.mons?.[rawIdx]?.mining;
        const row=body.insertRow();
        for(const cell of [(mon.shiny?'异色 ':'')+mon.name+(isMining?'（挖矿中）':''),'Lv.'+mon.level+'／'+mon.rank+' 阶',mon.ban.join('、')||'—']){
          row.append(node('td',cell));
        }
      }
      return table;
    }

    function renderResult(value,box,indices){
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
      if(isTowerClimb){
        card.append(node('p',s.bannedCount?'以下为全盒冲层中建议禁用变化技的前排宝可梦（共 '+s.fullBoxCount+' 只入塔）：':'全盒共 '+s.fullBoxCount+' 只入塔，前排无需额外禁用变化技（以下为前排主力参考）：','elite-result-note'));
      }
      card.append(buildTeamTable(value.team,box,indices));

      card.append(node('p',(isTowerClimb?'对战塔全盒自动接力。':'')+'搜索候选 '+value.count+' 项'+(value.omitted?' · 模拟站暂未收录 '+value.omitted+' 项':'')+(ignoreMining.checked?' · 已含挖矿中宝可梦':'')+'。','elite-result-note'));

      if(value.mode!=='tower'){
        const maxSlots=value.mode==='bloc'?10:6;
        const slots=value.team.map(mon=>({index:Number.isInteger(mon.boxIndex)?indices[mon.boxIndex]:undefined,id:mon.id,shiny:!!mon.shiny}));
        const matched=slots.length>0&&slots.length<=maxSlots&&new Set(slots.map(slot=>box.choices?.[slot.index]?.key??slot.index)).size===slots.length
          &&slots.every(slot=>Number.isInteger(slot.index)&&box.mons[slot.index]?.id===slot.id&&box.mons[slot.index].shiny===slot.shiny);
        if(matched){
          pendingApply={rosterId:box.rosterId,slots,mode:value.mode,zoneId:value.zoneId,region:value.region};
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
      status.textContent='正在加载模拟站引擎…';
      try{
        frame?.remove();
        frame=document.createElement('iframe');
        frame.className='elite-frame';
        frame.title='Ranni 配队模拟引擎';
        frame.referrerPolicy='no-referrer';
        frame.setAttribute('sandbox','allow-scripts allow-same-origin');
        frame.src=site.href;
        document.body.append(frame);
        const data=await request('list');
        if(!data?.legendBosses?.length)throw Error('模拟站没有提供有效的配队数据。');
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
    form.addEventListener('change',()=>{result.replaceChildren();resetApplyBtn();});

    function collectOptions(){
      const base={mode:activeMode,runs:Number(runs.value)||300};
      if(activeMode==='legend_elite')return {...base,boss:boss.value,tier:Number(tier.value)};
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
        const options=collectOptions();
        const useExclusions=activeMode!=='candy'&&activeMode!=='bloc';
        const indices=box.mons.flatMap((_,index)=>useExclusions&&excluded.has(box.choices?.[index]?.key)?[]:[index]);
        if(!indices.length)throw Error('当前仓库的宝可梦已全部禁用，请取消一部分勾选。');
        status.textContent='正在搜索 '+indices.length+' 只宝可梦的最优阵容…';
        const groupMap=new Map();
        const groups=indices.map(index=>{
          const key=box.choices?.[index]?.key??index;
          if(!groupMap.has(key))groupMap.set(key,groupMap.size);
          return groupMap.get(key);
        });
        const value=await request('run',{...options,mons:indices.map(index=>box.mons[index]),groups,bonus:box.bonus});
        renderResult(value,box,indices);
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
      };
    }

    async function waitBattleDone(){
      const startAt=Date.now();
      while(!autoGoStop&&Date.now()-startAt<600000){
        await new Promise(r=>setTimeout(r,2000));
        const st=await send('mega-elite-battle-state');
        if(st&&!st.inBattle)return true;
      }
      return false;
    }

    if(autoGoBtn){
      autoGoBtn.onclick=async()=>{
        if(autoGoRunning){
          autoGoStop=true;
          autoGoBtn.textContent='正在停止…';
          autoGoBtn.disabled=true;
          return;
        }
        if(rosterBusy||simulating||!catalog)return;
        if(activeMode!=='legend_elite'&&activeMode!=='league_elite')return;
        autoGoRunning=true;
        autoGoStop=false;
        simulating=true;
        autoGoBtn.textContent='停止出发';
        autoGoBtn.classList.add('is-running');
        const mode=activeMode;
        const runCount=Number(runs.value)||300;
        let clearedCount=0, skippedCount=0;
        try{
          await readBox();
          const hasOpenElite=Object.keys(cleared.openElite||{}).length>0;
          const hasOpenLeague=Object.keys(cleared.openLeague||{}).length>0;
          const allLegendKeys=new Set((catalog.legendBosses||[]).map(item=>String(item.key||'')));
          const targets=mode==='legend_elite'
            ?(catalog.legendBosses||[]).filter(item=>{
                const [zid,fid]=String(item.key||'').split(':');
                if(hasOpenElite){
                  const activeFoe=cleared.openElite[zid];
                  if(!activeFoe)return false;
                  if(fid){
                    if(Number(fid)!==Number(activeFoe))return false;
                  }else if(Number(zid)!==Number(activeFoe)&&allLegendKeys.has(`${zid}:${activeFoe}`)){
                    return false;
                  }
                }
                const maxT=cleared.openChroma?.[zid]?6:5;
                return bossBestTier(item)<maxT;
              }).map(item=>({kind:'legend_elite',item,key:item.key,label:item.name}))
            :(catalog.leagueRegions||[]).filter(reg=>{
                if(hasOpenLeague&&!cleared.openLeague[reg.key])return false;
                return leagueBestTier(reg.key)<5;
              }).map(reg=>({kind:'league_elite',reg,key:reg.key,label:reg.name}));
          let anyCandidate=false;
          for(let idx=0;idx<targets.length;idx++){
            if(autoGoStop)break;
            const entry=targets[idx];
            const zid=entry.kind==='legend_elite'?String(entry.item.key||'').split(':')[0]:'';
            let curBest=entry.kind==='legend_elite'?bossBestTier(entry.item):leagueBestTier(entry.reg.key);
            const maxT=entry.kind==='legend_elite'?(cleared.openChroma?.[zid]?6:5):5;
            if(curBest>=maxT)continue;
            anyCandidate=true;
            for(let tierNum=curBest+1;tierNum<=maxT;tierNum++){
              if(autoGoStop)break;
              const tierName=tierNum===6?'异色':'精英 '+tierNum;
              const progressPrefix=`[${idx+1}/${targets.length}] ${entry.label} · ${tierName}`;
              status.textContent=progressPrefix+' · 正在模拟配队…';
              setApplyMsg(progressPrefix+' · 计算胜率中…');
              const box=await readBox();
              const indices=box.mons.flatMap((_,index)=>excluded.has(box.choices?.[index]?.key)?[]:[index]);
              if(!indices.length)throw Error('仓库宝可梦已全部禁用。');
              const groupMap=new Map();
              const groups=indices.map(index=>{
                const key=box.choices?.[index]?.key??index;
                if(!groupMap.has(key))groupMap.set(key,groupMap.size);
                return groupMap.get(key);
              });
              const reqPayload=entry.kind==='legend_elite'
                ?{mode:'legend_elite',boss:entry.item.key,tier:tierNum}
                :{mode:'league_elite',region:entry.reg.key,tier:tierNum};
              const value=await request('run',{...reqPayload,runs:runCount,mons:indices.map(index=>box.mons[index]),groups,bonus:box.bonus});
              if(autoGoStop)break;
              const winRate=Number(value?.summary?.winRate)||0;
              if(winRate<autoGoThreshold){
                skippedCount++;
                setApplyMsg(`${progressPrefix} · 胜率 ${pctFmt.format(winRate)} < ${Math.round(autoGoThreshold*100)}%，跳过后续档位`);
                break;
              }
              const slots=value.team.map(mon=>({index:Number.isInteger(mon.boxIndex)?indices[mon.boxIndex]:undefined,id:mon.id,shiny:!!mon.shiny}));
              const applied=await send('mega-elite-apply',{options:{rosterId:box.rosterId,slots,mode:value.mode,zoneId:value.zoneId,region:value.region,silent:true}});
              if(!applied?.applied){
                skippedCount++;
                setApplyMsg(`${progressPrefix} · 配队失败：${applied?.error||'跳过'}`,'err');
                break;
              }
              const launched=await send('mega-elite-start-battle',{options:{mode:value.mode,zoneId:value.zoneId,region:value.region,tier:tierNum}});
              if(!launched?.started){
                skippedCount++;
                setApplyMsg(`${progressPrefix} · 未能进入战斗：${launched?.error||'跳过'}`);
                break;
              }
              status.textContent=`${progressPrefix} · 胜率 ${pctFmt.format(winRate)} · 战斗进行中…`;
              setApplyMsg(`${progressPrefix} · 胜率 ${pctFmt.format(winRate)} · 正在挑战，等待结算…`,'ok');
              await waitBattleDone();
              clearedCount++;
              await new Promise(r=>setTimeout(r,800));
              await readBox();
              const afterBest=entry.kind==='legend_elite'?bossBestTier(entry.item):leagueBestTier(entry.reg.key);
              const passed=tierNum===6?(entry.kind==='legend_elite'&&bossShinyCaught(entry.item)):(afterBest>=tierNum);
              if(!passed){
                setApplyMsg(`${progressPrefix} · 未能通关，切换下一个目标`);
                break;
              }
            }
          }
          if(!anyCandidate){
            setApplyMsg('当前模式没有待挑战的下一档精英。','ok');
            return;
          }
          const doneMsg=autoGoStop
            ?`已手动停止一键出发（已挑战 ${clearedCount} 场，跳过 ${skippedCount} 项）。`
            :`一键出发全部完成！共挑战 ${clearedCount} 场，未达标/跳过 ${skippedCount} 项。`;
          status.textContent=doneMsg;
          setApplyMsg(doneMsg,'ok');
        }catch(err){
          status.textContent=err.message;
          setApplyMsg(err.message,'err');
        }finally{
          autoGoRunning=false;
          autoGoStop=false;
          simulating=false;
          autoGoBtn.disabled=false;
          autoGoBtn.textContent='一键出发';
          autoGoBtn.classList.remove('is-running');
          void refreshChoices(false);
        }
      };
    }

    async function onOpen(){
      if(!catalog&&!load.disabled){
        await load.onclick();
      }
    }
    return { onOpen };
  }

  window.SpiderElitePanel={setup};
})();
