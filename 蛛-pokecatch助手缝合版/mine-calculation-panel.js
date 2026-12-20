(() => {
  'use strict';
  const byId=id=>document.getElementById(id);
  const module=byId('mine-module'),results=byId('mine-results'),status=byId('mine-status');
  const stopButton=byId('mine-stop'),progress=byId('mine-progress');
  const calcView = byId('mine-calculation-view');
  const progressRow=byId('mine-progress-row'),percent=byId('mine-percent'),elapsed=byId('mine-elapsed');
  const deepModeKey='mineDeepMode',scanDepthKey='mineScanDepth',xrayExtraKey='mineXrayExtra',orderLockKey='mineOrderLock',preTeamsKey='minePreTeamsV1',foldKey='mineFoldStates',excludedKey='mineExcludedUids';
  const THEMES=[['flooded','水淹洞窟'],['volcanic','火山洞窟'],['crystal','晶石洞窟'],['dark','幽暗洞窟'],['ancient','古代洞窟'],['galleries','矿坑通道']];
  const THEME_LABEL=Object.fromEntries(THEMES);
  const completedTime=byId('mine-completed-time'),finished=byId('mine-finished');
  const tiers=['常见','少见','罕见','传说','至尊'];
  const types={normal:'一般',fire:'火',water:'水',grass:'草',electric:'电',ice:'冰',fighting:'格斗',poison:'毒',ground:'地面',
    flying:'飞行',psychic:'超能力',bug:'虫',rock:'岩石',ghost:'幽灵',dragon:'龙',dark:'恶',steel:'钢',fairy:'妖精'};
  const count=n=>Number(n).toLocaleString('zh-CN',{maximumFractionDigits:2});
  const nameTeam=team=>team.map(mon=>(mon.shiny?'✦ ':'')+mon.name+
    (mon.level?' Lv.'+mon.level:'')+(mon.rank?' '+mon.rank+' 阶':'')).join('、');
  function create(tag,value,className){
    const el=document.createElement(tag);
    if(value!=null)el.textContent=value;
    if(className)el.className=className;
    return el;
  }
  function section(title){
    const card=create('section',null,'casino-block');
    card.append(create('h3',title));
    return card;
  }
  const foldStates=new Map();
  function saveFoldStates(){
    try{void chrome.storage.local.set({[foldKey]:Object.fromEntries(foldStates)}).catch(()=>{});}catch{}
  }
  function foldSection(title,hint,key,defaultOpen=false){
    const k=key||String(title||'').replace(/\d+/g,'#');
    const card=create('details',null,'casino-block mine-fold');
    if(foldStates.has(k)?foldStates.get(k):defaultOpen)card.open=true;
    card.addEventListener('toggle',()=>{
      if(foldStates.get(k)!==card.open){
        foldStates.set(k,card.open);
        saveFoldStates();
      }
    });
    const sum=create('summary',null,'mine-fold-summary');
    sum.append(create('span',title));
    if(hint)sum.append(create('span',hint,'mine-fold-hint'));
    card.append(sum);
    return card;
  }
  function row(label,sub){
    const out=create('div',null,'mine-row');
    out.append(create('strong',label));
    if(sub)out.append(create('span',sub));
    return out;
  }
  function geodes(values,estimated=false){
    return (values||[]).flatMap((n,i)=>n>=(estimated ? .05 : 1)?[tiers[i]+'晶洞 '+(estimated?'≈ ':'×')+count(n)]:[]).reverse();
  }
  function chips(values){
    const list=create('div',null,'mine-values');
    for(const label of values)list.append(create('span',label));
    return list;
  }
  function expeditionLoot(loot){
    const labels=[...(loot.geodes||[]).flatMap((n,i)=>n>0?[count(n)+tiers[i]]:[]).reverse()];
    if(loot.shinyFossils)labels.push(count(loot.shinyFossils)+'闪光化石');
    if(loot.rareCandy)labels.push(count(loot.rareCandy)+'神奇糖果');
    if(loot.money)labels.push('₽ '+count(loot.money));
    const summary=chips(labels);
    if(loot.shinyFossils)summary.children[labels.indexOf(count(loot.shinyFossils)+'闪光化石')].title='按此队下一支领取预测，领取顺序改变后会重新计算。';
    return labels.length?summary:create('span','没有记录到上述奖励');
  }
  const preview=group=>[
    group.start+' 层起步 · 预计到 '+group.depth+' 层',
    ...(group.samples?.length?['模拟样本 '+group.samples.join('、')]:[]),
    ...geodes(group.geodes,true)
  ];
  function expeditionResults(active){
    const away=foldSection('探险结果',active.length?active.length+' 队进行/待领':'无','mine-away-fold',true);
    for(const entry of active){
      const card=row('栏位 '+(entry.bay+1)+' · '+entry.theme,
        (entry.back?'归来可领':'已到')+' '+entry.current+'／'+entry.depth+' 层');
      card.append(create('p',nameTeam(entry.team)||'队伍未显示'));
      const floors=[4,3].flatMap(tier=>{
        const found=new Set(entry.valuable.filter(reward=>reward.tier===tier).map(reward=>'F'+reward.floor));
        return found.size?[tiers[tier]+'（'+[...found].join('、')+'）']:[];
      });
      if(floors.length)card.append(chips(floors));
      card.append(create('p',entry.back?'本次奖励':'剩余楼层已定奖励'),expeditionLoot(entry.loot));
      away.append(card);
    }
    if(!active.length)away.append(create('p','当前没有在外或待领取的探险。'));
    return away;
  }

  function miningHistory(log,selectDay){
    const days=log.days, index=days.indexOf(log.day);
    const history=foldSection('挖矿记录',days.length?days.length+' 天记录':'暂无');
    if(index>=0){
      const page=create('div',null,'mine-pages'),older=create('button','上一游戏日'),newer=create('button','下一游戏日');
      older.type=newer.type='button';older.disabled=index>=days.length-1;newer.disabled=index===0;
      older.onclick=()=>selectDay(days[index+1]);
      newer.onclick=()=>selectDay(days[index-1]);
      page.append(older,create('span',log.day),newer);history.append(page);
      for(const run of log.runs){
        const time=run.at?new Date(run.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}):'';
        const card=row(run.theme+' · '+run.depth+' 层',[run.from+' 层起步',time,nameTeam(run.team)].filter(Boolean).join(' · '));
        card.append(chips(geodes(run.geodes)));
        history.append(card);
      }
    }else history.append(create('p','还没有可以显示的记录。'));
    return history;
  }

  function buildExcludeSection(data,running,editor){
    const excludedUids=editor.uids;
    const teamUids=editor.teamUids;
    const isExcluded=uid=>excludedUids.has(uid)||teamUids?.has(uid);
    const avail=Array.isArray(data.availableMons)?data.availableMons:[];
    const availUids=new Set(avail.map(m=>String(m.uid)));
    const activeCount=[...availUids].filter(isExcluded).length;
    const sec=foldSection('保留宝可梦（不参与配队）',activeCount?('已保留 '+activeCount+' 只'):'未保留',editor.foldKey||'mine-exclude-fold',false);
    const tools=create('div',null,'mine-ex-tools');
    const searchInput=document.createElement('input');
    searchInput.type='search';
    searchInput.placeholder='搜索名字或编号筛选…';
    searchInput.value=editor.query;
    searchInput.className='mine-ex-search';
    const listWrap=create('div',null,'mine-ex-list');
    const renderList=()=>{
      const q=editor.query.trim().toLowerCase();
      const sorted=[...avail].sort((a,b)=>{
        const ea=isExcluded(String(a.uid))?1:0, eb=isExcluded(String(b.uid))?1:0;
        return eb-ea;
      });
      const shown=q?sorted.filter(m=>(m.name+' #'+m.id).toLowerCase().includes(q)):sorted;
      const frag=document.createDocumentFragment();
      for(const m of shown.slice(0,80)){
        const uid=String(m.uid);
        const teamKept=teamUids?.has(uid);
        const checked=isExcluded(uid);
        const btn=create('button',(m.shiny?'✦ ':'')+m.name+' '+m.level+(m.rank?'·'+m.rank+'阶':''),'mine-ex-chip'+(checked?' is-checked':''));
        btn.type='button';
        btn.setAttribute('aria-pressed',String(checked));
        btn.disabled=Boolean(running||teamKept);
        btn.title=teamKept?'来自保留队伍，可在上方取消保留':checked?'已保留（点击取消保留）':'点击点亮以保留该宝可梦（不参与挖矿配队）';
        btn.onclick=()=>{
          if(excludedUids.has(uid))excludedUids.delete(uid);
          else excludedUids.add(uid);
          editor.changed();
        };
        frag.append(btn);
      }
      if(!shown.length)frag.append(create('span','没有匹配的宝可梦','mine-ex-empty'));
      else if(shown.length>80)frag.append(create('span','还有 '+(shown.length-80)+' 只未展开，请输入关键词筛选','mine-ex-empty'));
      listWrap.replaceChildren(frag);
    };
    searchInput.oninput=()=>{
      editor.query=searchInput.value;
      renderList();
    };
    const clearBtn=create('button','清空','mine-preset-del');
    clearBtn.type='button';
    clearBtn.disabled=running||!excludedUids.size;
    clearBtn.onclick=()=>{
      excludedUids.clear();
      editor.changed();
    };
    tools.append(searchInput,clearBtn);
    renderList();
    sec.append(tools,listWrap);
    return sec;
  }
  function setupReports(send,container,isSearching=()=>false){
    const manualExcludedKey='mineManualExcludedUids';
    const reservedTeamKey='mineManualReservedTeam';
    const reservedUids=value=>(Array.isArray(value)?value:value?[value]:[]).flatMap(team=>team?.uids||[]);
    let lastReport=null;
    const editor={
      query:'',uids:new Set(),teamUids:new Set(),foldKey:'mine-manual-exclude-fold',
      changed(){
        void chrome.storage.local.set({[manualExcludedKey]:[...editor.uids]}).catch(()=>{});
        stamp='';
        if(lastReport)render(lastReport);
      }
    };
    const loadExcluded=value=>{
      editor.uids.clear();
      for(const uid of Array.isArray(value)?value:[])if(typeof uid==='string'&&uid)editor.uids.add(uid);
    };
    chrome.storage.onChanged?.addListener((changes,area)=>{
      if(area!=='local'||(!changes[manualExcludedKey]&&!changes[reservedTeamKey]))return;
      if(changes[manualExcludedKey])loadExcluded(changes[manualExcludedKey].newValue);
      if(changes[reservedTeamKey])editor.teamUids=new Set(reservedUids(changes[reservedTeamKey].newValue));
      stamp='';
      if(lastReport)render(lastReport);
    });
    let selectedDay='', stamp='', generation=0, loading=false;
    const foldsReady=chrome.storage.local.get([foldKey,manualExcludedKey,reservedTeamKey]).then(data=>{
      loadExcluded(data[manualExcludedKey]);
      editor.teamUids=new Set(reservedUids(data[reservedTeamKey]));
      if(data[foldKey]&&typeof data[foldKey]==='object'){
        for(const [key,value] of Object.entries(data[foldKey])) foldStates.set(key,Boolean(value));
      }
    }).catch(()=>{});

    function render(data){
      lastReport=data;
      const active=Array.isArray(data?.active)?data.active:[];
      const log=data?.log||{days:[],day:'',runs:[]};
      const away=expeditionResults(active);
      const records=miningHistory(log,day=>{selectedDay=day;void refresh(true);});
      const exclusions=buildExcludeSection(data,isSearching(),editor);
      if(data?.error) container.replaceChildren(exclusions,create('p',data.error,'mine-report-status'),away,records);
      else container.replaceChildren(exclusions,away,records);
    }

    async function refresh(force=false){
      if(loading&&!force)return;
      const ticket=++generation;
      loading=true;
      try{
        await foldsReady;
        const response=await send('mega-mine-reports',{day:selectedDay});
        if(ticket!==generation)return;
        const data=response||{error:'还没连接到游戏页。'};
        const next=JSON.stringify([data,!!isSearching()]);
        if(next===stamp)return;
        stamp=next;
        render(data);
      }catch{
        if(ticket===generation){
          stamp='';
          render({error:'暂未读到探险记录，请刷新游戏页后重试。'});
        }
      }finally{
        if(ticket===generation)loading=false;
      }
    }
    return {refresh};
  }

  function setup(send){
    let activePlanTab='slots', scheduleIndex=0;
    let request=0,reading=false,stamp='',selectedDay='',deepMode='exclude',scanDepth=400,xrayExtra=false,orderLock=true,settingsReady=false;
    const start150=false, fastMode=false, legendPriority=true;
    let preTeams=[], lastData=null;
    const chosenStarts=new Map();
    const expandedXray=new Set();
    const expandedSchedule=new Set();
    const excludedUids=new Set();
    const calculationExclusions={
      query:'',
      uids:excludedUids,
      changed(){
        void chrome.storage.local.set({[excludedKey]:[...excludedUids]}).catch(()=>{});
        stamp='';
        if(lastData)render(lastData);
      }
    };
    chrome.storage.onChanged?.addListener((changes,area)=>{
      if(area!=='local'||!changes[excludedKey])return;
      excludedUids.clear();
      for(const uid of changes[excludedKey].newValue||[])if(typeof uid==='string'&&uid)excludedUids.add(uid);
      stamp='';
    });
    let draftTheme='flooded', draftStart=150, draftUids=['','',''];
    let startedAt=null,clock=null;
    function showTime(element,milliseconds){
      const seconds=Math.floor(Math.max(0,milliseconds)/1000);
      const pad=n=>String(n).padStart(2,'0');
      const hours=Math.floor(seconds/3600);
      const minutes=pad(Math.floor(seconds/60)%60);
      const label=(hours?hours+':':'')+minutes+':'+pad(seconds%60);
      if(element.textContent!==label)element.textContent=label;
      element.dateTime='PT'+seconds+'S';
    }
    function showElapsed(){
      if(!module.hidden&&!calcView.hidden&&startedAt!==null)showTime(elapsed,Date.now()-startedAt);
    }
    function setClock(at){
      startedAt=Number.isFinite(at)?at:null;
      if(startedAt===null){
        if(clock!==null)clearInterval(clock);
        clock=null;
      }else{
        if(clock===null)clock=setInterval(showElapsed,1000);
        showElapsed();
      }
    }
    const validScanDepth=v=>[200,250,300,350,400].includes(Number(v))?Number(v):400;
    const validDeepMode=v=>['auto','allow','exclude'].includes(v)?v:'exclude';
    const settings=chrome.storage.local.get([deepModeKey,scanDepthKey,xrayExtraKey,orderLockKey,preTeamsKey,foldKey,excludedKey]).then(data=>{
      deepMode=validDeepMode(data[deepModeKey]);
      scanDepth=validScanDepth(data[scanDepthKey]);
      xrayExtra=data[xrayExtraKey]===true;
      orderLock=data[orderLockKey]!==false;
      if(Array.isArray(data[preTeamsKey]))preTeams=data[preTeamsKey].filter(p=>p&&p.id&&p.theme&&Array.isArray(p.uids));
      if(data[foldKey]&&typeof data[foldKey]==='object'){
        for(const [k,v] of Object.entries(data[foldKey]))foldStates.set(k,Boolean(v));
      }
      if(Array.isArray(data[excludedKey])){
        for(const u of data[excludedKey])if(typeof u==='string'&&u)excludedUids.add(u);
      }
    }).catch(()=>{}).finally(()=>{
      settingsReady=true;
    });
    function savePreTeams(){
      void chrome.storage.local.set({[preTeamsKey]:preTeams}).catch(()=>{});
    }
    function buildPreTeamsSection(data,running){
      const sec=foldSection('预配队（出现对应矿道自动高亮）',preTeams.length?preTeams.length+' 组':'','mine-presets-fold',false);
      const avail=Array.isArray(data.availableMons)?data.availableMons:[];
      const usedSet=new Set(Array.isArray(data.usedUids)?data.usedUids:[]);
      const byUid=new Map(avail.map(m=>[m.uid,m]));
      const starts=Array.isArray(data.starts)&&data.starts.length?data.starts:[1];
      if(!starts.includes(draftStart))draftStart=starts[starts.length-1];

      const editor=create('div',null,'mine-preset-editor');
      const row1=create('div',null,'mine-preset-row');
      const thSel=document.createElement('select');
      for(const [k,v] of THEMES)thSel.append(new Option(v,k));
      thSel.value=draftTheme;
      thSel.onchange=()=>{draftTheme=thSel.value;};
      const stSel=document.createElement('select');
      for(const s of starts)stSel.append(new Option(s+' 层起步',String(s)));
      stSel.value=String(draftStart);
      stSel.onchange=()=>{draftStart=Number(stSel.value)||1;};
      row1.append(thSel,stSel);

      const row2=create('div',null,'mine-preset-mons');
      const sels=[];
      const refreshDraftOptions=()=>{
        for(let i=0;i<3;i++){
          const sel=sels[i];
          const cur=draftUids[i]||'';
          const others=new Set(draftUids.filter((u,idx)=>u&&idx!==i));
          sel.replaceChildren(new Option('选择第 '+(i+1)+' 只',''));
          for(const m of avail){
            if(others.has(m.uid))continue;
            sel.append(new Option((m.shiny?'✦ ':'')+m.name+' Lv.'+m.level+(m.rank?' '+m.rank+'阶':''),m.uid));
          }
          if([...sel.options].some(o=>o.value===cur))sel.value=cur;
          else draftUids[i]='';
        }
      };
      for(let i=0;i<3;i++){
        const sel=document.createElement('select');
        sel.onchange=()=>{draftUids[i]=sel.value;refreshDraftOptions();};
        sels.push(sel);
        row2.append(sel);
      }
      refreshDraftOptions();

      const addBtn=create('button','保存预配队','mine-preset-add');
      addBtn.type='button';
      addBtn.onclick=()=>{
        const uids=draftUids.filter(Boolean);
        if(uids.length!==3){status.textContent='请先选满 3 只今日未出战的宝可梦再保存预配队。';return;}
        const names=uids.map(u=>{const m=byUid.get(u);return m?(m.shiny?'✦ ':'')+m.name:u;});
        preTeams.push({id:crypto.randomUUID(),theme:draftTheme,start:draftStart,uids,names});
        draftUids=['','',''];
        savePreTeams();
        stamp='';
        if(lastData)render(lastData);
      };
      editor.append(row1,row2,addBtn);
      sec.append(editor);

      if(!preTeams.length){
        sec.append(create('p','暂未添加预配队。已自动排除今日已出发的精灵。'));
        return sec;
      }
      const freeBays=(data.bays||[]).filter(b=>b.free);
      for(const preset of preTeams){
        const matchedBay=freeBays.find(b=>b.nextKey===preset.theme||b.themeKey===preset.theme);
        const anyUsed=preset.uids.some(u=>usedSet.has(u)||!byUid.has(u));
        const canApply=!!matchedBay&&!anyUsed&&!running&&data.left>0;
        const card=create('div',null,'mine-row mine-preset-card'+(canApply?' is-match':''));
        const head=create('div',null,'mine-preset-head');
        head.append(
          create('strong',(THEME_LABEL[preset.theme]||preset.theme)+' · '+preset.start+'层'),
          create('span',anyUsed?'含今日已用/不可用精灵':matchedBay?('命中栏位 '+(matchedBay.bay+1)+'！'):'等待对应矿道',canApply?'mine-preset-tag is-match':'mine-preset-tag')
        );
        const monLine=preset.uids.map((u,idx)=>{
          const m=byUid.get(u);
          const baseName=m?((m.shiny?'✦ ':'')+m.name+' Lv.'+m.level+(m.rank?' '+m.rank+'阶':'')):(preset.names?.[idx]||'未知');
          return usedSet.has(u)?baseName+'（今日已用）':baseName;
        }).join('、');
        const acts=create('div',null,'mine-preset-acts');
        const applyBtn=create('button',matchedBay?'应用到栏位 '+(matchedBay.bay+1):'等待匹配','mine-apply-btn'+(canApply?' is-highlight':''));
        applyBtn.type='button';
        applyBtn.disabled=!canApply;
        applyBtn.onclick=()=>void perform('apply-preset',{bay:matchedBay.bay,options:{uids:preset.uids,start:preset.start}});
        const delBtn=create('button','删除','mine-preset-del');
        delBtn.type='button';
        delBtn.onclick=()=>{
          preTeams=preTeams.filter(p=>p.id!==preset.id);
          savePreTeams();
          stamp='';
          if(lastData)render(lastData);
        };
        acts.append(applyBtn,delBtn);
        card.append(head,create('p',monLine),acts);
        sec.append(card);
      }
      return sec;
    }

    const scheduleThemes={flooded:'水淹',volcanic:'火山',crystal:'水晶',dark:'幽暗',ancient:'远古',galleries:'坑道'};
    function renderTenSchedules(data,plans){
      const info=data.schedules;
      if(!info?.scenarios?.length)return;
      const chosen=Math.min(scheduleIndex,info.scenarios.length-1);
      const scenario=info.scenarios[chosen];
      const label=create('label',null,'mine-schedule-picker');
      label.append(create('span','排班方案'));
      const select=document.createElement('select');
      info.scenarios.forEach((item,index)=>{
        const coverage=Number.isInteger(item.coverage)?' · 跨主题估计 '+item.coverage+'至尊':'';
        select.append(new Option((index===0?'推荐方案':'方案 '+(index+1))+' · '+item.sent+' 趟 · '+item.rewards[0]+'至尊'+coverage,String(index)));
      });
      select.value=String(chosen);
      select.onchange=()=>{scheduleIndex=Number(select.value);render(data);};
      label.append(select);
      plans.append(label);
      const rewardNames=['至尊','传说','罕见','少见','常见','神奇糖果','化石','活动碎片','其他道具',' ₽'];
      const rewards=rewardNames.flatMap((name,index)=>scenario.rewards[index]?[count(scenario.rewards[index])+name]:[]);
      if(rewards.length)plans.append(chips(rewards));
      plans.append(create('p','预计 '+scenario.sent+' 趟 · '+info.scenarios.length+' 个方案'+
        (info.trimmed?' · 已筛选分支':'')+'。跨主题估计取各已模拟主题中的较低收益。按正常归来时间估算，同一时刻按列表顺序操作。','mine-plan-summary'));
      const timeline=create('div',null,'mine-schedule-timeline');
      const planTeams=new Map(data.plans.map(plan=>[plan.runN,plan.team]));
      const available=new Set((data.availableMons||[]).map(mon=>mon.uid));
      for(const [index,action] of scenario.actions.entries()){
        const send=action.kind==='send';
        const result=action.result;
        const used=send&&action.runN<data.currentRunN;
        const key=[chosen,action.kind,action.runN,action.tripNum,action.bay,index].join(':');
        const card=create('details',null,'mine-schedule-action mine-xray-item'+(used?' mine-schedule-spent':''));
        card.open=expandedSchedule.has(key);
        card.ontoggle=()=>{
          if(!card.isConnected)return;
          if(card.open)expandedSchedule.add(key);
          else expandedSchedule.delete(key);
        };
        const head=create('summary',null,'mine-xray-row is-clickable mine-schedule-head'+(result?.rewards[0]>0?' has-supreme':''));
        const heading=create('span',null,'mine-xray-idx mine-schedule-heading');
        const trip=action.tripNum?'第 '+action.tripNum+' 趟':'已出发';
        heading.append(create('strong',trip),create('span',(action.bay+1)+' 号栏'));
        if(send){
          const theme=scheduleThemes[action.th]||data.bays.find(b=>b.themeKey===action.th)?.theme||action.th;
          heading.append(create('span',theme,'mine-schedule-theme'));
        }else heading.append(create('span','领取'));
        const actions=create('span',null,'mine-xray-loot mine-schedule-actions');
        if(send){
          if(result.rewards[0]>0)actions.append(create('span',count(result.rewards[0])+'至尊','mine-xray-tag mine-tier-supreme'));
          actions.append(create('span',count(result.rewards[1])+'传说','mine-xray-tag mine-tier-legend'));
        }
        head.append(heading,actions);
        const detail=create('div',null,'mine-schedule-detail');
        const time=new Date(action.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
        detail.append(create('div',(index+1)+' · '+(send?'派遣':'领取')+' · '+time+(used?' · 序号已用':''),'mine-plan-state'));
        card.append(head,detail);
        if(send){
          const floors=result.supremeFloors?.length?'（F'+result.supremeFloors.join('、F')+'）':'';
          detail.append(create('div',nameTeam(info.teams?.[action.teamKey]||planTeams.get(action.runN)||[])),
            create('div','F'+result.start+' 起 → F'+result.depth+' · 约 '+Math.ceil(result.duration/60000)+' 分钟'),
            chips(rewardNames.flatMap((name,i)=>result.rewards[i]?[count(result.rewards[i])+name+(i===0?floors:'')]:[])));
          if(result.items?.length){
            const items=create('details');
            items.append(create('summary','查看其他道具'),chips(result.items.map(item=>count(item.count)+item.name)));
            detail.append(items);
          }
          if(action.draws?.length)detail.append(create('p','下次可抽到 '+action.draws.map(th=>scheduleThemes[th]||th).join('、')+
            (action.next?' · 本方案按「'+(scheduleThemes[action.next]||action.next)+'」继续':''),'mine-plan-summary'));
          const bay=data.bays.find(item=>item.bay===action.bay);
          const uids=action.teamKey?.split('|')||[];
          const blocked=used?'此趟序号已使用':
            action.runN!==data.currentRunN?'轮到此趟后可以应用':
            data.progress!=null?'计算结束后可以应用':
            data.left<=0?'今日已无剩余出发次数':
            !bay?.free||bay.floor!=null?'请先领取这一栏位的队伍':
            bay.nextKey!==action.th?'当前矿道主题不同，请核验本趟':
            !data.starts?.includes(result.start)?'起始层尚未解锁':
            uids.length!==3||uids.some(uid=>!available.has(uid))?'队伍成员当前不可用':'';
          const apply=create('button','一键应用','mine-apply-btn');
          apply.type='button';
          apply.disabled=!!blocked;
          apply.title=blocked||('应用这趟队伍与第 '+result.start+' 层起点');
          apply.onclick=event=>{
            event.preventDefault();
            event.stopPropagation();
            apply.disabled=true;
            void perform('apply-ten',{bay:action.bay,options:{
              scenario:chosen,action:index,runN:action.runN,theme:action.th,teamKey:action.teamKey,start:result.start
            }}).finally(()=>{if(apply.isConnected)apply.disabled=false;});
          };
          actions.append(apply);
        }else if(action.team?.length)detail.append(create('div',nameTeam(action.team)));
        timeline.append(card);
      }
      plans.append(timeline);
      if(chosen)plans.append(create('p','下方栏位列表仍显示推荐方案。','mine-plan-summary'));
    }

    function render(data){
      lastData=data;
      if(data?.error||!data){
        status.textContent=data?.error||'还没连接到游戏页。';
        stopButton.hidden=progressRow.hidden=true;
        setClock(null);
        completedTime.hidden=true;
        results.replaceChildren();
        return;
      }
      const running=data.progress!=null;
      const runModeNote=running?(data.workers>1?data.workers+' 核并行精准计算中…':'精准计算中…'):'';
      status.textContent=[data.start150Locked?'尚未解锁第 150 层起点。关闭「150层开始」可按已解锁的起点计算。':'',
        runModeNote,data.notice,data.stale?'探险状态已变，建议重新计算。':'',data.partial?'显示已计算的部分结果。':''].filter(Boolean).join(' ');
      stopButton.hidden=progressRow.hidden=!running;
      setClock(running?data.startedAt:null);
      completedTime.hidden=running||!Number.isFinite(data.elapsedMs);
      if(!completedTime.hidden)showTime(finished,data.elapsedMs);
      if(running){
        progress.value=data.progress;
        percent.textContent=data.progress+'%';
      }
      const overview=create('section',null,'casino-block mine-overview-compact');
      const ovHead=create('div',null,'mine-ov-head');
      ovHead.append(create('h3','今日探险 · 剩 '+data.left+'／'+data.perDay+' 次'),create('span','当前最高 '+data.best+' 层','mine-ov-best'));
      overview.append(ovHead);
      for(const bay of data.bays){
        const parts=[bay.status];
        if(bay.floor!=null)parts.push('第 '+bay.floor+'／'+bay.endFloor+' 层');
        if(bay.mins!=null)parts.push('剩 '+bay.mins+' 分钟');
        if(bay.next)parts.push('下一条 '+bay.next);
        const line=create('div',null,'mine-ov-row');
        line.append(create('strong','栏位 '+(bay.bay+1)+' · '+bay.theme),create('span',parts.join(' · ')));
        overview.append(line);
      }
      const plans=create('section',null,'casino-block');
      const ten=activePlanTab==='ten';
      const planBar=create('div',null,'mine-plans-bar');
      const tabs=create('div',null,'mine-plan-tabs');
      tabs.setAttribute('role','tablist');
      tabs.setAttribute('aria-label','出发计划');
      for(const [key,text] of [['slots','栏位出发计划'],['ten','十次排班']]){
        const tab=create('button',text);
        tab.id='mine-plan-tab-'+key;
        tab.type='button';
        tab.setAttribute('role','tab');
        tab.setAttribute('aria-selected',String(activePlanTab===key));
        tab.setAttribute('aria-controls','mine-plan-tab-content');
        tab.onclick=()=>{
          if(activePlanTab===key)return;
          activePlanTab=key;
          stamp='';
          void perform('view');
        };
        tabs.append(tab);
      }
      planBar.append(tabs,create('span','【重点】必须按顺序出发，结果才准确','mine-plans-warn'));
      plans.append(planBar);
      const content=create('div');
      content.id='mine-plan-tab-content';
      content.setAttribute('role','tabpanel');
      content.setAttribute('aria-labelledby','mine-plan-tab-'+activePlanTab);
      const controls=create('div',null,'mine-tools mine-plan-controls');
      const calculate=create('button',ten?'计算十趟':'计算当前栏位','primary');
      calculate.type='button';
      calculate.disabled=running||!data.left;
      calculate.onclick=()=>{calculate.disabled=true;scheduleIndex=0;void perform(ten?'plan-ten':'plan');};
      controls.append(calculate);
      const deepModeSelect=create('select',null,'mine-core-select');
      deepModeSelect.setAttribute('aria-label','远古幽暗处理方式');
      for(const [key,text] of [['auto','自动判断'],['allow','照常参选'],['exclude','始终排除']]){
        deepModeSelect.append(new Option('远古幽暗：'+text,key));
      }
      deepModeSelect.value=deepMode;
      deepModeSelect.disabled=running;
      deepModeSelect.onchange=()=>{
        deepMode=validDeepMode(deepModeSelect.value);
        void chrome.storage.local.set({[deepModeKey]:deepMode}).catch(()=>{});
        stamp='';
        void perform('filter');
      };
      controls.append(deepModeSelect);
      if(ten)controls.append(create('span','测试版或存在损失风险，谨慎使用','mine-plans-warn'));
      const lockLabel=create('label',null,'mine-order-lock');
      lockLabel.title='开启后必须先完成上方栏位出发，下方栏位按钮才允许点击应用';
      const lockInput=document.createElement('input');
      lockInput.type='checkbox';
      lockInput.className='filter-toggle filter-toggle-sm';
      lockInput.checked=data.planTen||orderLock;
      lockInput.disabled=data.planTen;
      lockInput.onchange=()=>{
        orderLock=lockInput.checked;
        void chrome.storage.local.set({[orderLockKey]:orderLock}).catch(()=>{});
        stamp='';
        if(lastData)render(lastData);
      };
      lockLabel.append(create('span','顺序锁'),lockInput);
      if(!ten)controls.append(lockLabel);
      content.append(controls);
      plans.append(content);
      if(ten)renderTenSchedules(data,content);
      if(data.planTen){
        content.append(create('p','只开放下一趟序号。矿道主题变化后，领取已归来的队伍，再点「核验本趟」重排剩余队伍。','mine-plan-summary'));
      }
      if(data.savedPlanAt&&!running){
        const d=new Date(data.savedPlanAt);
        const pad2=n=>String(n).padStart(2,'0');
        const ts=pad2(d.getMonth()+1)+'-'+pad2(d.getDate())+' '+pad2(d.getHours())+':'+pad2(d.getMinutes());
        content.append(create('div','💾 当前为 '+ts+' 自动保存的配队结果，如队伍或矿道状态有变化，建议重新计算。','mine-reserve-note mine-saved-note'));
      }
      if(Array.isArray(data.autoSkippedDeep)&&data.autoSkippedDeep.length){
        const skipBox=create('div',null,'mine-reserve-note mine-skip-note');
        for(const sk of data.autoSkippedDeep){
          skipBox.append(create('div','🤖 自动判断跳过 栏位 '+(sk.bay+1)+' · '+sk.theme+'（'+sk.reason+'）'));
        }
        plans.append(skipBox);
      }
      if(data.reserveInfo?.futureTrips?.length){
        const box=create('div',null,'mine-reserve-note');
        if(Array.isArray(data.reserveInfo.trips)&&data.reserveInfo.trips.length){
          box.append(create('div','⚡ 全日排布已为今日后续含至尊趟次预留强队：'));
          for(const rt of data.reserveInfo.trips){
            box.append(create('div','· 第 '+rt.tripNum+' 趟（预留）：'+nameTeam(rt.mons)));
          }
        }else{
          const monsText=Array.isArray(data.reserveInfo.mons)&&data.reserveInfo.mons.length
            ?'：'+nameTeam(data.reserveInfo.mons)
            :'';
          box.textContent='⚡ 已为今日后续含至尊趟次（第 '+data.reserveInfo.futureTrips.join('、')+' 趟）预留 '+data.reserveInfo.reservedCount+' 只泛用主力'+monsText;
        }
        plans.append(box);
      }
      const planList=(data.planTen||data.savedPlanAt)&&data.plans.length?foldSection('配队结果','','mine-ten-plan-results'):content;
      if(planList!==content)content.append(planList);
      for(const [planIdx,plan] of data.plans.entries()){
        const lockedByOrder=data.planTen?!plan.current:orderLock&&planIdx>0;
        const card=create('div',null,'mine-row mine-plan-card');
        const head=create('div',null,'mine-plan-head');
        head.append(
          create('strong',data.planTen
            ?'今日第 '+plan.tripNum+' 趟 · #'+plan.runN+(plan.verified?' · 栏位 '+(plan.bay+1)+' '+plan.theme:' · 预估 '+plan.theme)
            :'栏位 '+(plan.bay+1)+' · '+plan.theme),
          create('span',plan.spent?'序号已用':data.planTen&&!plan.current?'待轮到':plan.occupied?'归来后可用':plan.ready?'当前可用':data.planTen?'待核验':'暂不可用','mine-plan-state')
        );
        card.append(head);
        if(plan.team.length){
          card.append(create('p',nameTeam(plan.team)));
          const opts=!plan.spent&&!start150&&Array.isArray(plan.startOptions)&&plan.startOptions.length?plan.startOptions:null;
          let selectedStart=plan.start;
          if(opts){
            const startKey=data.planTen?[plan.runN,plan.bay,plan.theme,plan.start].join(':'):plan.bay;
            const saved=chosenStarts.get(startKey);
            if(opts.some(o=>o.start===saved))selectedStart=saved;
            else chosenStarts.set(startKey,plan.start);
            const grid=create('div',null,'mine-start-choices');
            for(const opt of opts){
              const btn=create('button',null,'mine-start-choice'+(opt.start===selectedStart?' is-selected':''));
              btn.type='button';
              btn.setAttribute('aria-pressed',String(opt.start===selectedStart));
              const supN=Math.round(Number(opt.supreme)||0), legN=Math.round(Number(opt.legend)||0);
              const sub=create('span',null,'mine-start-sub');
              if(opt.passed===false){
                sub.textContent='首层未过';
              }else if(supN>0||legN>0){
                if(supN>0)sub.append(create('span','至尊 ×'+supN,'mine-tier-supreme'));
                if(supN>0&&legN>0)sub.append(document.createTextNode(' · '));
                if(legN>0)sub.append(create('span','传说 ×'+legN,'mine-tier-legend'));
              }else{
                sub.textContent='无传说/至尊';
              }
              btn.append(
                create('b',opt.start+'层 → '+(opt.passed===false?'未过':opt.depth+'层')),
                sub
              );
              btn.onclick=()=>{
                chosenStarts.set(startKey,opt.start);
                stamp='';
                if(lastData)render(lastData);
              };
              grid.append(btn);
            }
            card.append(grid);
          }else{
            card.append(create('div',plan.start+' 层起步 · 预计到 '+plan.depth+' 层','mine-plan-summary'));
          }
          const isApplied=plan.applied&&selectedStart===plan.start;
          const btnLabel=lockedByOrder?'请先出发上一栏位':isApplied?'已应用':plan.floorPending?'等待同步起始层':opts?('应用队伍（'+selectedStart+'层起步）'):'应用队伍';
          const button=create('button',btnLabel,'mine-apply-btn');
          button.type='button';
          button.disabled=lockedByOrder||!plan.ready||isApplied||plan.floorPending||running;
          if(lockedByOrder)button.title='顺序锁已开启：请先应用并出发上方栏位，避免打乱预测序号';
          button.onclick=()=>void perform('apply',{bay:plan.bay,start:selectedStart,runN:plan.runN});
          if(!plan.spent)card.append(button);
        }else card.append(create('p',data.planTen?'本趟没有可预留的完整队伍。':'可用剩余队伍补位。'));
        if(data.planTen&&plan.verify){
          const verify=create('button','核验本趟','mine-apply-btn');
          verify.type='button';
          verify.disabled=running;
          verify.onclick=()=>{verify.disabled=true;scheduleIndex=0;void perform('verify-ten');};
          card.append(verify);
        }
        planList.append(card);
      }
      if(!data.plans.length)content.append(create('p',data.planCalculated
        ?'当前没有可应用的栏位计划。':ten?'点击「计算十趟」生成排班。':'点击「计算当前栏位」生成出发计划。'));
      if(data.plans.length&&data.unplanned)content.append(create('p',deepMode==='exclude'?'今日另有 '+data.unplanned+' 次未纳入计划。':'今日另有 '+data.unplanned+' 次待抽取通道，抽取后可重新计算。'));
      const teams=section('各通道推荐队伍');
      for(const channel of data.teams){
        const card=row(channel.theme,[channel.types.map(t=>types[t]||t).join('／'),
          channel.assigned.length?'对应栏位 '+channel.assigned.map(n=>n+1).join('、'):''].filter(Boolean).join(' · '));
        for(const [i,team] of channel.groups.entries()){
          card.append(create('p',(i===0?'第一队':'第二队')+' · '+nameTeam(team.team)),chips(preview(team)));
        }
        if(!channel.groups.length)card.append(create('p','没有可用的三人队伍。'));
        teams.append(card);
      }
      if(!data.teams.length)teams.append(create('p','点击「计算各通道推荐」开始本地模拟。'));
      const presets=buildPreTeamsSection(data,running);
      const exclusions=buildExcludeSection(data,running,calculationExclusions);
      const away=expeditionResults(data.active);
      const fossils=foldSection('化石异色预测',data.fossils?('已复活 '+data.fossils.n+' 次'):'');
      if(data.fossils){
        fossils.append(create('p','已复活 '+data.fossils.n+' 次 · 已出发队伍运回的化石 '+data.fossils.out+' 个'));
        for(const group of data.fossils.groups){
          fossils.append(row('再复活 '+group.k+' 个遇到异色',
            group.regs.join('、')+' · 单次概率 '+count(group.rate*100)+'%'+(group.k<=data.fossils.out?' · 已出发队伍可能带回':'')));
        }
      }else fossils.append(create('p','当前没有可确认的化石异色结果。'));
      const history=miningHistory(data.log,day=>{selectedDay=day;void perform('status');});
      let xraySec=null;
      if(data.xray?.trips?.length){
        xraySec=foldSection('晶洞透视（未来 10 趟）','','mine-xray-fold',true);
        const sumEl=xraySec.querySelector('summary');
        const ctrlWrap=create('div',null,'mine-xray-controls');
        ctrlWrap.onclick=e=>e.stopPropagation();

        const extraWrap=create('label',null,'mine-xray-extra-toggle');
        extraWrap.title='在至尊/传说右侧显示稀有、罕见晶洞与神奇糖果的期望数量';
        extraWrap.onclick=e=>e.stopPropagation();
        const extraInput=document.createElement('input');
        extraInput.type='checkbox';
        extraInput.className='filter-toggle filter-toggle-sm';
        extraInput.checked=xrayExtra;
        extraInput.onclick=e=>e.stopPropagation();
        extraInput.onchange=()=>{
          xrayExtra=extraInput.checked;
          void chrome.storage.local.set({[xrayExtraKey]:xrayExtra}).catch(()=>{});
          stamp='';
          if(lastData)render(lastData);
        };
        extraWrap.append(create('span','其他物品期望'),extraInput);

        const depthWrap=create('label',null,'mine-xray-depth');
        depthWrap.onclick=e=>e.stopPropagation();
        const depthSel=document.createElement('select');
        depthSel.setAttribute('aria-label','透视模拟层数');
        for(const d of [200,250,300,350,400]){
          depthSel.append(new Option(d+' 层',String(d)));
        }
        depthSel.value=String(scanDepth);
        depthSel.onclick=e=>e.stopPropagation();
        depthSel.onchange=()=>{
          scanDepth=validScanDepth(depthSel.value);
          void chrome.storage.local.set({[scanDepthKey]:scanDepth}).catch(()=>{});
          stamp='';
          void perform('filter');
        };
        depthWrap.append(create('span','模拟层数'),depthSel);
        ctrlWrap.append(extraWrap,depthWrap);
        if(sumEl)sumEl.append(ctrlWrap);

        const fillLoot=(container,item)=>{
          let hasAny=false;
          if(item.supreme>0){
            const flText=item.supremeFloors?.length?('（F'+item.supremeFloors.join('/F')+'）'):'';
            container.append(create('span',item.supreme+'至尊'+flText,'mine-xray-tag mine-tier-supreme'));
            hasAny=true;
          }
          if(item.legend>0){
            container.append(create('span',item.legend+'传说','mine-xray-tag mine-tier-legend'));
            hasAny=true;
          }
          if(xrayExtra){
            if(item.rare>0){
              const el=create('span',item.rare+'稀有','mine-xray-tag mine-tier-rare');
              el.title='稀有晶洞 ×'+item.rare;
              container.append(el);
              hasAny=true;
            }
            if(item.uncommon>0){
              const el=create('span',item.uncommon+'罕见','mine-xray-tag mine-tier-uncommon');
              el.title='罕见晶洞 ×'+item.uncommon;
              container.append(el);
              hasAny=true;
            }
            if(item.rareCandy>0){
              const el=create('span',item.rareCandy+'糖果','mine-xray-tag mine-tier-candy');
              el.title='神奇糖果 ×'+item.rareCandy;
              container.append(el);
              hasAny=true;
            }
          }
          if(!hasAny){
            container.append(create('span',xrayExtra?'无期望物品':'无传说/至尊','mine-xray-none'));
          }
        };

        const list=create('div',null,'mine-xray-list');
        for(const t of data.xray.trips){
          const isOpen=expandedXray.has(t.offset);
          const itemWrap=create('div',null,'mine-xray-item');
          const rowEl=create('div',null,'mine-xray-row is-clickable'+(t.supreme>0?' has-supreme':'')+(t.isToday?'':' is-nextday')+(isOpen?' is-open':''));
          rowEl.title='点击展开/收起该趟全部起步层明细';
          const leftEl=create('span',null,'mine-xray-idx');
          leftEl.append(
            create('span',isOpen?'▾':'▸','mine-xray-caret'),
            create('b','第'+(t.offset+1)+'趟'),
            create('small',t.isToday?'今日':'次日','mine-xray-day')
          );
          const midEl=create('span',t.bestStart+'层起','mine-xray-start');
          const rightEl=create('span',null,'mine-xray-loot');
          fillLoot(rightEl,t);
          rowEl.append(leftEl,midEl,rightEl);
          rowEl.onclick=()=>{
            if(expandedXray.has(t.offset))expandedXray.delete(t.offset);
            else expandedXray.add(t.offset);
            stamp='';
            if(lastData)render(lastData);
          };
          itemWrap.append(rowEl);
          if(isOpen&&Array.isArray(t.byStart)&&t.byStart.length){
            const detail=create('div',null,'mine-xray-detail'+(xrayExtra?' is-extra':''));
            for(const opt of t.byStart){
              const cell=create('div',null,'mine-xray-cell'+(opt.start===t.bestStart?' is-best':'')+(opt.supreme>0?' has-supreme':''));
              cell.append(create('b',opt.start+'层起'));
              const val=create('span',null,'mine-xray-cell-val');
              fillLoot(val,opt);
              cell.append(val);
              detail.append(cell);
            }
            itemWrap.append(detail);
          }
          list.append(itemWrap);
        }
        xraySec.append(list);
      }
      results.replaceChildren(...[overview,xraySec,plans,away,presets,exclusions,fossils,history].filter(Boolean));
    }
    async function perform(op,data={}){
      if(!settingsReady)await settings;
      if(module.hidden||calcView.hidden||op==='status'&&reading)return;
      const ticket=++request;
      reading=true;
      let response;
      try{response=await send('mega-mine-calc-'+(['filter','view'].includes(op)?'status':op),{day:selectedDay,deepMode,excludeDeep:deepMode==='exclude',start150,fastMode,legendPriority,corePct:100,ten:activePlanTab==='ten',scanDepth,excludedUids:[...excludedUids],...data});}
      finally{if(ticket===request)reading=false;}
      if(ticket!==request||module.hidden||calcView.hidden)return;
      const value=JSON.stringify(response);
      if(value===stamp&&!['plan','plan-ten','verify-ten'].includes(op))return;
      stamp=value;
      render(response);
    }
    stopButton.onclick=()=>void perform('stop');
    return {refresh:()=>perform('status')};
  }
  window.SpiderMineCalculation={setup,setupReports};
})();
