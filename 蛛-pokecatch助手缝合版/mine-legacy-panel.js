(() => {
  'use strict';
  const byId=id=>document.getElementById(id==='mine-module'?'mine-legacy-view':id.replace(/^mine-/,'mine-legacy-'));
  const module=byId('mine-module'),results=byId('mine-results'),status=byId('mine-status');
  const planButton=byId('mine-plan'),stopButton=byId('mine-stop'),progress=byId('mine-progress');
  const recommendButton=byId('mine-recommend');
  const excludeButton=byId('mine-exclude'),startButton=byId('mine-start-150'),fastBtn=byId('mine-mode-fast'),preciseBtn=byId('mine-mode-precise'),legendButton=byId('mine-legend-priority'),coreSelect=byId('mine-core-pct');
  const progressRow=byId('mine-progress-row'),percent=byId('mine-percent'),elapsed=byId('mine-elapsed');
  const excludeKey='mineExcludeDeep',startKey='mineStart150',fastKey='mineFastMode',legendKey='mineLegendPriority',coreKey='mineCorePct';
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
  function loot(loot){
    return [...geodes(loot.geodes),...loot.plates,...loot.fossils,...loot.items.map(item=>item.name+' ×'+count(item.count)),
      ...(loot.shards?['活动碎片 ×'+count(loot.shards)]:[]),...(loot.money?['₽ '+count(loot.money)]:[])];
  }
  const preview=group=>[
    group.start+' 层起步 · 预计到 '+group.depth+' 层',
    ...(group.samples?.length?['模拟样本 '+group.samples.join('、')]:[]),
    ...geodes(group.geodes,true)
  ];
  function setup(send){
    let request=0,reading=false,stamp='',selectedDay='',excludeDeep=false,start150=true,fastMode=true,legendPriority=true,corePct=100,settingsReady=false;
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
      if(!module.hidden&&startedAt!==null)showTime(elapsed,Date.now()-startedAt);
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
    const syncFastButton=()=>{
      fastBtn.setAttribute('aria-pressed',String(fastMode));
      preciseBtn.setAttribute('aria-pressed',String(!fastMode));
    };
    const validCorePct=v=>[100,75,50,25].includes(Number(v))?Number(v):100;
    const settings=chrome.storage.local.get([excludeKey,startKey,fastKey,legendKey,coreKey]).then(data=>{
      excludeDeep=data[excludeKey]===true;
      start150=data[startKey]!==false;
      fastMode=data[fastKey]!==false;
      legendPriority=data[legendKey]!==false;
      corePct=validCorePct(data[coreKey]);
    }).catch(()=>{}).finally(()=>{
      settingsReady=true;
      excludeButton.setAttribute('aria-pressed',String(excludeDeep));
      startButton.setAttribute('aria-pressed',String(start150));
      legendButton.setAttribute('aria-pressed',String(legendPriority));
      syncFastButton();
      coreSelect.value=String(corePct);
      if(!module.hidden)void perform('status');
    });
    function updateButtons(data){
      const running=data?.progress!=null;
      recommendButton.disabled=running||!data||!!data.error||!!data.start150Locked;
      planButton.disabled=recommendButton.disabled||!data?.left;
      excludeButton.disabled=startButton.disabled=fastBtn.disabled=preciseBtn.disabled=legendButton.disabled=coreSelect.disabled=running;
    }
    function render(data){
      updateButtons(data);
      if(data?.error||!data){
        status.textContent=data?.error||'还没连接到游戏页。';
        stopButton.hidden=progressRow.hidden=true;
        setClock(null);
        completedTime.hidden=true;
        results.replaceChildren();
        return;
      }
      const running=data.progress!=null;
      const runModeNote=running?(data.workers>1?data.workers+' 核并行计算中（'+(data.runningFast?'快速':'精准')+'模式）':(data.runningFast?'快速':'精准')+'模式计算中…'):'';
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
      const overview=section('今日探险 · 剩 '+data.left+'／'+data.perDay+' 次');
      overview.append(create('p','当前最高 '+data.best+' 层'));
      for(const bay of data.bays){
        const parts=[bay.status];
        if(bay.floor!=null)parts.push('第 '+bay.floor+'／'+bay.endFloor+' 层');
        if(bay.mins!=null)parts.push('剩 '+bay.mins+' 分钟');
        if(bay.next)parts.push('下一条 '+bay.next);
        overview.append(row('栏位 '+(bay.bay+1)+' · '+bay.theme,parts.join(' · ')));
      }
      const plans=section('栏位出发计划');
      for(const plan of data.plans){
        const card=row('栏位 '+(plan.bay+1)+' · '+plan.theme,plan.occupied?'归来后可用':plan.ready?'当前可用':'暂不可用');
        if(plan.team.length){
          card.append(create('p',nameTeam(plan.team)),chips(preview(plan)));
          const button=create('button',plan.applied?'已应用':plan.floorPending?'等待同步起始层':'应用队伍','mine-apply-btn');
          button.type='button';
          button.disabled=!plan.ready||plan.applied||plan.floorPending||running;
          button.onclick=()=>void perform('apply',{bay:plan.bay});
          card.append(button);
        }else card.append(create('p','可用剩余队伍补位。'));
        plans.append(card);
      }
      if(!data.plans.length)plans.append(create('p',data.planCalculated
        ?'当前没有可应用的栏位计划。':'点击「计算当前栏位」生成出发计划。'));
      if(data.plans.length&&data.unplanned)plans.append(create('p',excludeDeep?'今日另有 '+data.unplanned+' 次未纳入计划。':'今日另有 '+data.unplanned+' 次待抽取通道，抽取后可重新计算。'));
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
      const away=section('探险结果');
      for(const entry of data.active){
        const card=row('栏位 '+(entry.bay+1)+' · '+entry.theme,
          (entry.back?'归来可领':'已到')+' '+entry.current+'／'+entry.depth+' 层');
        card.append(create('p',nameTeam(entry.team)||'队伍未显示'));
        if(entry.valuable.length)card.append(chips(entry.valuable.map(v=>v.floor+' 层 · '+tiers[v.tier]+'级奖励')));
        const rewards=loot(entry.loot);
        card.append(create('p',entry.back?'本次奖励':'剩余楼层已定奖励'),
          rewards.length?chips(rewards):create('span','没有记录到奖励'));
        away.append(card);
      }
      if(!data.active.length)away.append(create('p','当前没有在外或待领取的探险。'));
      const fossils=section('化石异色预测');
      if(data.fossils){
        fossils.append(create('p','已复活 '+data.fossils.n+' 次 · 已出发队伍运回的化石 '+data.fossils.out+' 个'));
        for(const group of data.fossils.groups){
          fossils.append(row('再复活 '+group.k+' 个遇到异色',
            group.regs.join('、')+' · 单次概率 '+count(group.rate*100)+'%'+(group.k<=data.fossils.out?' · 已出发队伍可能带回':'')));
        }
      }else fossils.append(create('p','当前没有可确认的化石异色结果。'));
      const history=section('挖矿记录');
      const days=data.log.days, index=days.indexOf(data.log.day);
      if(index>=0){
        const page=create('div',null,'mine-pages'),older=create('button','上一游戏日'),newer=create('button','下一游戏日');
        older.type=newer.type='button';older.disabled=index>=days.length-1;newer.disabled=index===0;
        older.onclick=()=>{selectedDay=days[index+1];void perform('status');};
        newer.onclick=()=>{selectedDay=days[index-1];void perform('status');};
        page.append(older,create('span',data.log.day),newer);history.append(page);
        for(const run of data.log.runs){
          const time=run.at?new Date(run.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'}):'';
          const card=row(run.theme+' · '+run.depth+' 层',[run.from+' 层起步',time,nameTeam(run.team)].filter(Boolean).join(' · '));
          card.append(chips(geodes(run.geodes)));
          history.append(card);
        }
      }else history.append(create('p','还没有可以显示的记录。'));
      results.replaceChildren(overview,plans,teams,away,fossils,history);
    }
    async function perform(op,data={}){
      if(!settingsReady)await settings;
      if(module.hidden||op==='status'&&reading)return;
      const ticket=++request;
      reading=true;
      const starting=op==='plan'||op==='recommend';
      if(starting)planButton.disabled=recommendButton.disabled=excludeButton.disabled=startButton.disabled=fastBtn.disabled=preciseBtn.disabled=legendButton.disabled=coreSelect.disabled=true;
      let response;
      try{response=await send('mega-mine-calc-'+(op==='filter'?'status':op),{legacy:true,day:selectedDay,excludeDeep,start150,fastMode,legendPriority,corePct,...data});}
      catch { response={error:'旧版暂时未连上游戏，请刷新游戏页后重试。'}; }
      finally{if(ticket===request)reading=false;}
      if(ticket!==request||module.hidden)return;
      const value=JSON.stringify(response);
      if(value===stamp){
        if(starting)updateButtons(response);
        return;
      }
      stamp=value;
      render(response);
    }
    excludeButton.onclick=()=>{
      excludeDeep=!excludeDeep;
      excludeButton.setAttribute('aria-pressed',String(excludeDeep));
      void chrome.storage.local.set({[excludeKey]:excludeDeep}).catch(()=>{});
      stamp='';
      void perform('filter');
    };
    startButton.onclick=()=>{
      start150=!start150;
      startButton.setAttribute('aria-pressed',String(start150));
      void chrome.storage.local.set({[startKey]:start150}).catch(()=>{});
      stamp='';
      void perform('filter');
    };
    const setFastMode=next=>{
      if(fastMode===next)return;
      fastMode=next;
      syncFastButton();
      void chrome.storage.local.set({[fastKey]:fastMode}).catch(()=>{});
      stamp='';
      void perform('filter');
    };
    fastBtn.onclick=()=>setFastMode(true);
    preciseBtn.onclick=()=>setFastMode(false);
    legendButton.onclick=()=>{
      legendPriority=!legendPriority;
      legendButton.setAttribute('aria-pressed',String(legendPriority));
      void chrome.storage.local.set({[legendKey]:legendPriority}).catch(()=>{});
      stamp='';
      void perform('filter');
    };
    coreSelect.onchange=()=>{
      corePct=validCorePct(coreSelect.value);
      coreSelect.value=String(corePct);
      void chrome.storage.local.set({[coreKey]:corePct}).catch(()=>{});
    };
    planButton.onclick=()=>void perform('plan');
    recommendButton.onclick=()=>void perform('recommend');
    stopButton.onclick=()=>void perform('stop');
    return {refresh:()=>perform('status')};
  }
  window.SpiderMineLegacy={setup};
})();
