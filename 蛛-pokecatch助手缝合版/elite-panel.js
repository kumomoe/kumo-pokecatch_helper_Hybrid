(() => {
  'use strict';
  const site=new URL('https://ranni0225.github.io/some-random-bugs/?spiderElite=1');
  const regions={kanto:'关都',johto:'城都',hoenn:'丰缘',sinnoh:'神奥',unova:'合众',kalos:'卡洛斯'};
  const pctFmt=new Intl.NumberFormat('zh-CN',{style:'percent',maximumFractionDigits:1});
  const numFmt=new Intl.NumberFormat('zh-CN',{maximumFractionDigits:0});

  function setup(send) {
    const byId=id=>document.getElementById(id);
    const form=byId('elite-form'),load=byId('elite-load'),launch=byId('elite-launch'),status=byId('elite-status');
    const sourceEl=byId('elite-source'),result=byId('elite-result');
    const grid=byId('elite-grid'),dailyInfo=byId('elite-daily-info'),actionRow=byId('elite-action-row');
    const boss=byId('elite-boss'),tier=byId('elite-tier');
    const leagueRegion=byId('elite-league-region'),leagueTier=byId('elite-league-tier');
    const megaBoss=byId('elite-mega-boss'),megaTier=byId('elite-mega-tier');
    const towerSubmode=byId('elite-tower-submode');
    const towerFloor=byId('elite-tower-floor'),towerFloorLabel=byId('elite-tower-floor-label');
    const towerMaxFloor=byId('elite-tower-maxfloor'),towerMaxFloorLabel=byId('elite-tower-maxfloor-label');
    const towerTheme1=byId('elite-tower-theme1'),towerTheme1Label=byId('elite-tower-theme1-label');
    const towerTheme2=byId('elite-tower-theme2'),towerTheme2Label=byId('elite-tower-theme2-label');
    const runs=byId('elite-runs'),runsLabel=byId('elite-runs-label');
    const ignoreMining=byId('elite-ignore-mining'),miningCaption=byId('elite-mining-caption');
    const includeUnmega=byId('elite-include-unmega');
    const exclusionsWrap=byId('elite-exclusions-wrap');
    const search=byId('elite-exclusion-search'),refresh=byId('elite-exclusion-refresh');
    const list=byId('elite-exclusion-list'),count=byId('elite-exclusion-count'),exclusions=byId('elite-exclusions');
    const modeTabs=[...form.querySelectorAll('.elite-mode-tab')];
    const modeFields=[...form.querySelectorAll('[data-modes]')];
    const exclusionKey='spiderEliteExclusions';
    const ignoreMiningKey='spiderEliteIgnoreMining';
    const includeUnmegaKey='spiderEliteIncludeUnmega';
    const excluded=new Set();
    let activeMode='legend_elite';
    let catalog=null;
    let daily={candy:null,bloc:null};
    let dailyRetryTimer=null;
    let choices=[], rosterBusy=false, simulating=false;
    const saved=chrome.storage.local.get([exclusionKey,ignoreMiningKey,includeUnmegaKey]).then(data=>{
      if(Array.isArray(data[exclusionKey])){
        for(const key of data[exclusionKey])if(typeof key==='string')excluded.add(key);
      }
      ignoreMining.checked=!!data[ignoreMiningKey];
      includeUnmega.checked=data[includeUnmegaKey]!==false;
    }).catch(()=>{});
    let frame;
    const pending=new Map();

    function node(tag,text,className){
      const el=document.createElement(tag);
      if(text!==undefined&&text!==null)el.textContent=text;
      if(className)el.className=className;
      return el;
    }

    function fillGroupedBosses(select,items){
      select.replaceChildren();
      for(const reg of new Set(items.map(item=>item.region))){
        const group=document.createElement('optgroup');
        group.label=regions[reg]||reg;
        for(const item of items.filter(entry=>entry.region===reg))group.append(new Option(item.name,item.key));
        select.append(group);
      }
    }

    function updateChromaTier(selectBoss,selectTier,items){
      const selected=(items||[]).find(item=>item.key===selectBoss.value);
      const shiny=selectTier.querySelector('[value="6"]');
      if(!shiny)return;
      shiny.disabled=!selected?.chroma;
      if(shiny.disabled&&selectTier.value==='6')selectTier.value='5';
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
      miningCaption.hidden=isSimple||isTowerClimb;
      renderDailyInfo();
    }

    function setMode(mode){
      activeMode=mode;
      for(const tab of modeTabs)tab.setAttribute('aria-pressed',String(tab.dataset.mode===mode));
      syncVisibility();
      result.replaceChildren();
      if((mode==='candy'&&!daily.candy?.type)||(mode==='bloc'&&(!daily.bloc?.boss||!daily.bloc?.taste))){
        void refreshChoices();
      }
    }

    function renderChoices(focusKey){
      const query=search.value.trim().toLowerCase();
      const selected=choices.filter(choice=>excluded.has(choice.key));
      const available=choices.filter(choice=>!excluded.has(choice.key)&&choice.searchText.includes(query));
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
      if(!selected.length&&!available.length)rows.append(node('span',query?'没有匹配的宝可梦。':'暂无可选宝可梦。'));
      list.replaceChildren(rows);
      if(focus){
        if(excluded.has(focusKey))list.scrollTop=0;
        focus.focus();
      }
    }

    async function readBox(){
      await saved;
      const box=await send('mega-elite-box',{options:{includeMining:ignoreMining.checked,includeUnmega:includeUnmega.checked}});
      if(!box?.mons?.length)throw Error(box?.error||'请打开游戏页，确认队伍或仓库有宝可梦。');
      if(box.daily){
        if(box.daily.candy?.type)daily.candy=box.daily.candy;
        if(box.daily.bloc?.boss&&box.daily.bloc?.taste)daily.bloc=box.daily.bloc;
        renderDailyInfo();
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
      if(rosterBusy||simulating)return;
      rosterBusy=true;
      exclusions.disabled=true;
      result.replaceChildren();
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
    includeUnmega.onchange=()=>{
      void chrome.storage.local.set({[includeUnmegaKey]:includeUnmega.checked}).catch(()=>{});
      void refreshChoices();
    };
    towerSubmode.onchange=()=>syncVisibility();
    search.oninput=()=>{list.scrollTop=0;renderChoices();};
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

      card.append(node('p',(isTowerClimb?'对战塔全盒自动接力。':includeUnmega.checked?'已考虑可解除 Mega 的普通形态。':'仅按仓库当前形态模拟。')+'搜索候选 '+value.count+' 项'+(value.omitted?' · 模拟站暂未收录 '+value.omitted+' 项':'')+(ignoreMining.checked?' · 已含挖矿中宝可梦':'')+'。','elite-result-note'));

      if(value.mode!=='tower'){
        const maxSlots=value.mode==='bloc'?10:6;
        const slots=value.team.map(mon=>({index:Number.isInteger(mon.boxIndex)?indices[mon.boxIndex]:undefined,id:mon.id,shiny:!!mon.shiny}));
        const matched=slots.length>0&&slots.length<=maxSlots&&new Set(slots.map(slot=>box.choices?.[slot.index]?.key??slot.index)).size===slots.length
          &&slots.every(slot=>Number.isInteger(slot.index)&&box.mons[slot.index]?.id===slot.id&&box.mons[slot.index].shiny===slot.shiny);
        const actions=node('div','','elite-result-actions');
        const apply=node('button','一键应用','primary');
        apply.type='button';
        apply.disabled=!matched;
        apply.title=matched?'用推荐阵容替换该模式的专属队伍':'无法定位推荐个体，请重新模拟。';
        apply.onclick=async()=>{
          apply.disabled=true;
          try{
            const applied=await send('mega-elite-apply',{options:{
              rosterId:box.rosterId,slots,mode:value.mode,zoneId:value.zoneId,region:value.region
            }});
            if(!applied?.applied)throw Error(applied?.error||'应用队伍失败，请重试。');
            apply.textContent='已应用';
            status.textContent='已将 '+applied.count+' 只宝可梦按推荐顺序放入'+(applied.label||'专属队伍')+'。'+
              (applied.reverted?'其中 '+applied.reverted+' 只已解除 Mega。':'')+
              (applied.opened?'':'可在游戏对应界面查看已应用的配队。');
          }catch(error){
            status.textContent=error.message;
            apply.disabled=false;
          }
        };
        actions.append(apply);
        card.append(actions);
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

        fillGroupedBosses(boss,data.legendBosses);
        updateChromaTier(boss,tier,data.legendBosses);

        leagueRegion.replaceChildren(...(data.leagueRegions||[]).map(item=>new Option(item.name+'（'+item.rooms+'连战）',item.key)));
        if(leagueRegion.querySelector('[value="sinnoh"]'))leagueRegion.value='sinnoh';

        fillGroupedBosses(megaBoss,data.megaZoneBosses||[]);
        updateChromaTier(megaBoss,megaTier,data.megaZoneBosses||[]);

        const typeEntries=Object.entries(data.typeNames||{});
        towerTheme1.replaceChildren(...typeEntries.map(([k,v])=>new Option(v,k)));
        towerTheme2.replaceChildren(...typeEntries.map(([k,v])=>new Option(v,k)));
        if(towerTheme1.querySelector('[value="dragon"]'))towerTheme1.value='dragon';
        if(towerTheme2.querySelector('[value="ice"]'))towerTheme2.value='ice';

        setMode(activeMode);
        form.hidden=false;
        launch.hidden=true;
        sourceEl.textContent='模拟站数据 v'+(data.version||'未知')+(data.build?' · '+data.build:'');
        sourceEl.hidden=false;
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
    megaBoss.onchange=()=>updateChromaTier(megaBoss,megaTier,catalog?.megaZoneBosses);
    form.addEventListener('change',()=>result.replaceChildren());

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
      simulating=true;
      const controls=[...form.querySelectorAll('button,select,input,fieldset')];
      controls.forEach(el=>{el.disabled=true;});
      status.textContent='正在读取当前游戏仓库…';
      result.replaceChildren();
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
        const value=await request('run',{...options,includeUnmega:includeUnmega.checked,mons:indices.map(index=>box.mons[index]),groups,bonus:box.bonus});
        renderResult(value,box,indices);
        status.textContent='原站引擎已完成计算';
      }catch(error){
        status.textContent=error.message;
        if(error.message.startsWith('模拟超时')){
          form.hidden=true;
          launch.hidden=false;
        }
      }finally{
        simulating=false;
        controls.forEach(el=>{el.disabled=false;});
        updateChromaTier(boss,tier,catalog?.legendBosses);
        updateChromaTier(megaBoss,megaTier,catalog?.megaZoneBosses);
      }
    };
  }

  window.SpiderElitePanel={setup};
})();
