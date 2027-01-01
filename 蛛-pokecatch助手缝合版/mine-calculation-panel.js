(() => {
  'use strict';
  const orderLockKey='mineOrderLock',foldKey='mineFoldStates';
  const {keys,all:settingKeys,scopeOf,parseCap,parseHours,reservedUids,wantsOf,wantMax,defaultCap,defaultHours}=window.SpiderMineSettings;
  const scheduleThemes={flooded:'水淹',volcanic:'火山',crystal:'水晶',dark:'幽暗',ancient:'远古',galleries:'坑道',
    lush:'繁茂',industrial:'工业',frozen:'冰封',ossuary:'骸骨',hideout:'巢穴',meteor:'陨石'};
  const tiers=['常见','少见','罕见','传说','至尊'];
  const count=n=>Number(n).toLocaleString('zh-CN',{maximumFractionDigits:2});
  const nameTeam=team=>team.map(mon=>(mon.shiny?'✦ ':'')+mon.name+
    (mon.level?' Lv.'+mon.level:'')+(mon.rank?' '+mon.rank+' 阶':'')+(mon.lent?'（借自 '+mon.lent+'）':'')).join('、');
  function create(tag,value,className){
    const el=document.createElement(tag);
    if(value!=null)el.textContent=value;
    if(className)el.className=className;
    return el;
  }
  // 队员小图；鼠标停在上面看名字。拿不到图时就只显示名字
  const assets=/^https?:$/.test(location.protocol)?'/assets/':'https://pokecatch-online.app/assets/', spriteBase=assets+'pokemon/';
  function teamPics(team){
    const box=create('span',null,'mine-team');
    for(const mon of team||[]){
      if(!mon.id){box.append(create('span',mon.name,'mine-team-name'));continue;}
      const image=create('img');
      image.alt=nameTeam([mon]);
      image.title=image.alt;
      image.loading='lazy';
      image.src=spriteBase+(mon.shiny?'shiny/':'')+mon.id+'.png';
      if(mon.lent)image.className='is-lent';
      if(!mon.shiny){box.append(image);continue;}
      const starred=create('span',null,'spider-shiny');
      starred.append(image);
      box.append(starred);
    }
    return box;
  }
  // 想要的奖励：小图标，以及「46罕见晶洞」「12.5万经验」这样的写法
  function wantIcon({item,ui}){
    const src=item?'items/'+item:ui?'ui/underground/geode-'+ui:'';
    if(!src)return '';
    const image=create('img',null,'mine-want-icon');
    image.alt='';
    image.src=assets+src+'.png';
    return image;
  }
  const short=n=>n>=1e8?count(Math.round(n/1e7)/10)+'亿':n>=1e4?count(Math.round(n/1e3)/10)+'万':count(n);
  const wantText=({key,name,short:brief},n)=>key==='exp'?short(n)+'经验':key==='money'?'₽ '+short(n):count(n)+(brief??name);
  const teamLine=team=>{
    const line=create('div',null,'mine-team-line');
    if(team?.length)line.append(teamPics(team),create('span',nameTeam(team)));
    return line;
  };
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
  function expeditionResults(active){
    const away=foldSection('探险结果',active.length?active.length+' 队进行/待领':'无','mine-away-fold',true);
    for(const entry of active){
      const card=row('栏位 '+(entry.bay+1)+' · '+entry.theme,
        (entry.back?'归来可领':'已到')+' '+entry.current+'／'+entry.depth+' 层');
      card.append(entry.team?.length?teamLine(entry.team):create('p','队伍未显示'));
      if(entry.from)card.append(create('p','从 F'+entry.from+' 出发','mine-plan-summary'));
      if(entry.plan?.start&&entry.plan.start!==entry.from){
        card.append(create('p','计划从 F'+entry.plan.start+' 起，实际从 F'+entry.from+' 起。起始层不同，每层抽到的东西就不同，奖励以这里的为准。','mine-plan-summary is-off'));
      }else if(entry.plan){
        const {depth,floors,moved,server}=entry.plan;
        card.append(create('p',depth===floors?'和计划一样，到 F'+floors+'。':'计划到 F'+depth+'，实际到 F'+floors+'。'+(server?'结果由游戏服务器决定，和计划不同是正常的。'
          :moved?'派的先后和计划不同，每一趟的对手和奖励都按先后定。':'可能是算完以后队员升过级、升过阶，或喂过方块。'),depth===floors?'mine-plan-summary':'mine-plan-summary is-off'));
      }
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
      let supreme=0,legend=0;
      for(const run of log.runs){
        supreme+=Number(run.geodes?.[4])||0;
        legend+=Number(run.geodes?.[3])||0;
      }
      const date=create('div',null,'mine-history-date');
      date.append(create('time',log.day));
      date.firstElementChild.dateTime=log.day;
      const totals=create('span',null,'mine-history-totals');
      totals.append(create('span','总计'),create('span',count(supreme)+'至尊','mine-tier-supreme'),
        create('span',count(legend)+'传说','mine-tier-legend'));
      date.append(totals);
      page.append(older,date,newer);history.append(page);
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
    const sec=create('div',null,'mine-reserve-exclusions');
    const tools=create('div',null,'mine-ex-tools');
    const searchInput=document.createElement('input');
    searchInput.type='search';
    searchInput.placeholder='搜索名字或编号，选择不参与配队的精灵';
    searchInput.setAttribute('aria-label','筛选不参与配队的精灵');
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
        const btn=create('button',m.name+' '+m.level+(m.rank?'·'+m.rank+'阶':''),'mine-ex-chip'+(checked?' is-checked':''));
        if(m.shiny)btn.prepend(create('span',null,'spider-star'));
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
  // 玩家正在框里打字、正展开下拉时先不重画，免得打到一半框没了
  const touchedAt=new WeakMap();
  const watchHands=root=>{for(const type of ['pointerdown','keydown','input'])root.addEventListener(type,()=>touchedAt.set(root,Date.now()),true);};
  const handsOn=root=>root.contains(document.activeElement)&&document.activeElement.matches('input:not([type=checkbox],[type=radio]),select')&&Date.now()-(touchedAt.get(root)||0)<5000;

  function setupReports(send,container,isSearching=()=>false,exclusionMount=container){
    const manualExcludedKey=keys.excluded, reservedTeamKey=keys.reserved;
    let lastReport=null;
    const editor={
      query:'',uids:new Set(),teamUids:new Set(),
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
    watchHands(exclusionMount);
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
      if(exclusionMount!==container)exclusionMount.replaceChildren(exclusions);
      container.replaceChildren(...[
        exclusionMount===container?exclusions:null,
        data?.error?create('p',data.error,'mine-report-status'):null,away,records
      ].filter(Boolean));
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
        if(next===stamp||!force&&handsOn(exclusionMount))return;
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

  function setup(send, calcView, fossilMount, manualView){
    const byId=id=>calcView.querySelector('#'+id);
    const results=byId('mine-results'),status=byId('mine-status');
    watchHands(results);
    const stopButton=byId('mine-stop'),progress=byId('mine-progress');
    const progressRow=byId('mine-progress-row'),percent=byId('mine-percent'),elapsed=byId('mine-elapsed');
    const completedTime=byId('mine-completed-time'),finished=byId('mine-finished');
    let activePlanTab='slots';
    const planBar=create('div',null,'mine-plans-bar');
    const tabs=create('div',null,'mine-plan-tabs');
    tabs.setAttribute('role','tablist');
    tabs.setAttribute('aria-label','排班方式');
    planBar.append(tabs);
    calcView.before(planBar);
    calcView.setAttribute('role','tabpanel');
    manualView.id='mine-plan-manual';
    manualView.setAttribute('role','tabpanel');
    manualView.setAttribute('aria-labelledby','mine-plan-tab-manual');
    function syncTabs(){
      const manual=activePlanTab==='manual';
      calcView.hidden=manual;
      manualView.hidden=!manual;
      calcView.setAttribute('aria-labelledby','mine-plan-tab-'+activePlanTab);
      for(const tab of tabs.children)tab.setAttribute('aria-selected',String(tab.id==='mine-plan-tab-'+activePlanTab));
    }
    for(const [key,label] of [['slots','空闲排班'],['ten','十次排班'],['manual','手动排班']]){
      const tab=create('button',label);
      tab.id='mine-plan-tab-'+key;
      tab.type='button';
      tab.setAttribute('role','tab');
      tab.setAttribute('aria-controls',key==='manual'?manualView.id:calcView.id);
      tab.onclick=()=>{
        if(activePlanTab===key)return;
        activePlanTab=key;
        syncTabs();
        if(key==='manual')return;
        results.replaceChildren(create('p','正在读取排班…'));
        stamp='';
        void perform('view');
      };
      tabs.append(tab);
    }
    syncTabs();
    let request=0,reading=false,stamp='',orderLock=true,settingsReady=false;
    let lastData=null, submitting=null;
    let laterOpen=false,lostOpen=false;
    const chosenStarts=new Map();
    const expandedSchedule=new Set();
    // 设置都存在插件里；这里留一份原样的，算条件时统一换算
    const prefs={};
    const setPref=(key,value,recheck=true)=>{
      prefs[key]=value;
      stamp='';
      void chrome.storage.local.set({[key]:value}).catch(()=>{});
      if(recheck)void perform('filter');
    };
    const modeOf=()=>activePlanTab==='ten'?'ten':'slots';
    const buildScope=ten=>scopeOf(prefs,ten?'ten':'slots');
    chrome.storage.onChanged?.addListener((changes,area)=>{
      if(area!=='local')return;
      const changed=settingKeys.filter(key=>changes[key]);
      if(!changed.length)return;
      for(const key of changed)prefs[key]=changes[key].newValue;
      stamp='';
    });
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
      if(calcView.isConnected&&startedAt!==null)showTime(elapsed,Date.now()-startedAt);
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
    const deepModes=[['auto','自动判断'],['allow','照常参选'],['exclude','始终排除']];
    const tenDeepModes=[['fill','排不满时才派'],...deepModes];
    const settings=chrome.storage.local.get([orderLockKey,foldKey,...settingKeys]).then(data=>{
      for(const key of settingKeys)prefs[key]=data[key];
      orderLock=data[orderLockKey]!==false;
      if(data[foldKey]&&typeof data[foldKey]==='object'){
        for(const [k,v] of Object.entries(data[foldKey]))foldStates.set(k,Boolean(v));
      }
    }).catch(()=>{}).finally(()=>{
      settingsReady=true;
    });
    function confirmClearSchedule(ten){
      if(calcView.querySelector('.mine-clear-dialog[open]'))return;
      const dialog=create('dialog',null,'mine-clear-dialog');
      const message=create('p','确定清空'+(ten?'十次排班':'空闲排班')+'的保存方案？');
      const actions=create('div',null,'mine-schedule-choices');
      const cancel=create('button','取消');
      const confirm=create('button','确认清空');
      cancel.type=confirm.type='button';
      cancel.autofocus=true;
      cancel.onclick=()=>dialog.close();
      confirm.onclick=()=>{
        dialog.close();
        if(ten){
          expandedSchedule.clear();
        }
        void perform(ten?'clear-ten':'clear-slots');
      };
      dialog.addEventListener('close',()=>dialog.remove(),{once:true});
      actions.append(cancel,confirm);
      dialog.append(message,actions);
      calcView.append(dialog);
      dialog.showModal();
    }
    function openExportDialog(ten,text){
      if(calcView.querySelector('.mine-clear-dialog[open]'))return;
      const dialog=create('dialog',null,'mine-clear-dialog mine-io-dialog');
      const title=create('p',(ten?'十次排班':'空闲排班')+'方案已导出（可点击复制后分享或导入）：');
      const area=document.createElement('textarea');
      area.className='mine-io-textarea';
      area.readOnly=true;
      area.rows=5;
      area.value=text;
      const tip=create('p','','mine-io-tip');
      const actions=create('div',null,'mine-schedule-choices');
      const copyBtn=create('button','一键复制','primary');
      const closeBtn=create('button','关闭');
      copyBtn.type=closeBtn.type='button';
      const doCopy=async()=>{
        try{
          await navigator.clipboard.writeText(text);
          tip.textContent='已复制到剪贴板！';
        }catch{
          area.focus();
          area.select();
          try{document.execCommand('copy');tip.textContent='已复制到剪贴板！';}
          catch{tip.textContent='请手动全选上方文本复制。';}
        }
      };
      copyBtn.onclick=()=>void doCopy();
      closeBtn.onclick=()=>dialog.close();
      dialog.addEventListener('close',()=>dialog.remove(),{once:true});
      actions.append(copyBtn,closeBtn);
      dialog.append(title,area,tip,actions);
      calcView.append(dialog);
      dialog.showModal();
      void doCopy();
    }
    function openImportDialog(ten){
      if(calcView.querySelector('.mine-clear-dialog[open]'))return;
      const dialog=create('dialog',null,'mine-clear-dialog mine-io-dialog');
      const title=create('p','粘贴'+(ten?'十次排班':'空闲排班')+'导出的计划文本：');
      const area=document.createElement('textarea');
      area.className='mine-io-textarea';
      area.rows=5;
      area.placeholder='请粘贴以 {"format":"spider-ug-schedule-v1"... 开头的文本';
      const err=create('p','','mine-io-error');
      const actions=create('div',null,'mine-schedule-choices');
      const cancel=create('button','取消');
      const confirm=create('button','确认导入','primary');
      cancel.type=confirm.type='button';
      cancel.onclick=()=>dialog.close();
      confirm.onclick=async()=>{
        const txt=(area.value||'').trim();
        if(!txt){err.textContent='请先粘贴计划文本。';return;}
        confirm.disabled=true;
        err.textContent='正在导入…';
        try{
          const res=await send('mega-mine-calc-import-schedule',{...buildScope(ten),options:{ten,text:txt}});
          if(res?.ok){
            dialog.close();
            if(ten)expandedSchedule.clear();
            if(res.snapshot){stamp='';render(res.snapshot);}
            else void perform('status');
          }else{
            err.textContent=res?.error||'导入失败，请检查文本格式。';
          }
        }catch{
          err.textContent='导入请求失败，请刷新游戏页后重试。';
        }finally{
          confirm.disabled=false;
        }
      };
      dialog.addEventListener('close',()=>dialog.remove(),{once:true});
      actions.append(cancel,confirm);
      dialog.append(title,area,err,actions);
      calcView.append(dialog);
      dialog.showModal();
      area.focus();
    }
    function scheduleToolButtons(ten,running){
      const frag=document.createDocumentFragment();
      const clear=create('button','清空');
      clear.type='button';
      clear.disabled=running;
      clear.onclick=()=>confirmClearSchedule(ten);
      const exp=create('button','导出');
      exp.type='button';
      exp.onclick=async()=>{
        exp.disabled=true;
        try{
          const res=await send('mega-mine-calc-export-schedule',{...buildScope(ten),options:{ten}});
          if(res?.ok&&res.text)openExportDialog(ten,res.text);
          else{
            const d=create('dialog',null,'mine-clear-dialog');
            const p=create('p',res?.error||'当前没有可导出的排班方案。');
            const a=create('div',null,'mine-schedule-choices');
            const b=create('button','知道了');
            b.type='button';b.onclick=()=>d.close();
            d.addEventListener('close',()=>d.remove(),{once:true});
            a.append(b);d.append(p,a);calcView.append(d);d.showModal();
          }
        }catch(e){
          const d=create('dialog',null,'mine-clear-dialog');
          const p=create('p','导出失败：'+String(e?.message||e));
          const a=create('div',null,'mine-schedule-choices');
          const b=create('button','知道了');
          b.type='button';b.onclick=()=>d.close();
          d.addEventListener('close',()=>d.remove(),{once:true});
          a.append(b);d.append(p,a);calcView.append(d);d.showModal();
        }finally{exp.disabled=false;}
      };
      const imp=create('button','导入');
      imp.type='button';
      imp.disabled=running;
      imp.onclick=()=>openImportDialog(ten);
      for(const button of [clear,exp,imp])button.classList.add('is-quiet');
      frag.append(clear,exp,imp);
      return frag;
    }
    function renderTenSchedules(data,plans,running){
      const info=data.schedules;
      if(!info?.scenarios?.length)return;
      const chosen=info.scenarios[info.picked]?info.picked:0, wants=data.want?.list||[];
      const scenario=info.scenarios[chosen];
      const label=create('label',null,'mine-schedule-picker');
      label.append(create('span','排班方案'));
      const select=document.createElement('select');
      const clockAt=at=>new Date(at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
      const finishOf=item=>item.finish||Math.max(...item.actions.filter(action=>action.kind==='send').map(action=>action.end));
      const hoursOf=item=>count(Math.round((finishOf(item)-item.actions[0].at)/36e4)/10)+' 小时';
      // 今天的次数没排满时写明排了几趟
      const shortOf=item=>{const first=item.actions.find(action=>action.kind==='send');return first&&item.sent<data.perDay-first.tripNum+1?'只排了 '+item.sent+' 趟':'';};
      const choose=index=>{info.picked=index;render(data);void perform('pick-ten',{options:{scenario:index}});};
      // 第一个就是默认方案
      info.scenarios.forEach((item,index)=>{
        const [supreme,legend,rare]=item.rewards;
        select.append(new Option((item.want?wants.map((want,i)=>wantText(want,item.want[i]||0)).join(' ')+' · '+count(supreme)+'至尊'+count(legend)+'传说':count(supreme)+'至尊'+count(legend)+'传说'+count(rare)+'罕见')+' · '+hoursOf(item)+' · '+clockAt(finishOf(item))+(shortOf(item)&&' · '+shortOf(item))+(item.now?' · 马上出发':item.quick?' · 更快':''),String(index)));
      });
      select.value=String(chosen);
      select.onchange=()=>choose(Number(select.value));
      label.append(select);
      const choices=create('div',null,'mine-schedule-choices');
      choices.append(label,scheduleToolButtons(true,running));
      plans.append(choices);
      const differs=other=>[...wants.flatMap((want,i)=>{
        const n=(other.want?.[i]||0)-(scenario.want?.[i]||0);
        return n?[(n<0?'少 ':'多 ')+wantText(want,Math.abs(n))]:[];
      }),...['至尊','传说'].flatMap((name,index)=>{
        const n=other.rewards[index]-scenario.rewards[index];
        return n?[(n<0?'少 ':'多 ')+Math.abs(n)+' '+name]:[];
      })].join('、')||(wants.length?'拿到的一样多':'至尊和传说一样多');
      if(scenario.want)plans.append(wantSummary(data.want,scenario.want,scenario.rewards));
      const offer=(text,button,index)=>{
        const tip=create('div',null,'mine-schedule-ready'), use=create('button',button);
        use.type='button';
        use.onclick=()=>choose(index);
        tip.append(create('span',text),use);
        plans.append(tip);
      };
      // 选中的方案要先等栏位回来，而眼前有空栏位能派：写明两种选择各差多少
      const nowIndex=info.scenarios.findIndex(item=>item.now);
      const firstSend=scenario.actions.find(action=>action.kind==='send');
      const minutes=firstSend?Math.ceil((firstSend.at-Date.now())/6e4):0;
      if(!running&&!data.preview&&nowIndex>=0&&nowIndex!==chosen&&firstSend.runN===data.currentRunN&&minutes>0){
        const other=info.scenarios[nowIndex], start=other.actions.find(action=>action.kind==='send');
        if(start?.runN===data.currentRunN&&data.bays.some(bay=>bay.bay===start.bay&&bay.free)){
          offer('这个方案要先等约 '+(minutes>=60?Math.floor(minutes/60)+' 小时 ':'')+minutes%60+' 分钟。也可以现在就派 '+(start.bay+1)+' 号栏「'+(scheduleThemes[start.th]||start.th)+'」：全天'+differs(other)+'。','马上出发',nowIndex);
        }
      }
      // 有早跑完一小时以上的方案，也写明差多少
      const quickIndex=info.scenarios.findIndex(item=>item.quick), early=quickIndex>=0?(finishOf(scenario)-finishOf(info.scenarios[quickIndex]))/36e5:0;
      if(!running&&early>=1&&scenario.actions.some(action=>action.kind==='send'&&action.runN===data.currentRunN)){
        offer('有个方案早 '+count(Math.round(early*10)/10)+' 小时跑完：'+clockAt(finishOf(info.scenarios[quickIndex]))+' 全部回来，全天'+differs(info.scenarios[quickIndex])+'。','改用更快的',quickIndex);
      }
      const rewardNames=['至尊','传说','罕见','少见','常见','神奇糖果','化石','活动碎片','其他道具',' ₽'];
      const rewards=rewardNames.flatMap((name,index)=>[6,7,9].includes(index)||!scenario.rewards[index]?[]:[count(scenario.rewards[index])+name]);
      if(rewards.length)plans.append(chips(['全程 '+hoursOf(scenario)+' · '+clockAt(finishOf(scenario))+' 跑完',...shortOf(scenario)?[shortOf(scenario)]:[],...rewards]));
      const timeline=create('div',null,'mine-schedule-timeline');
      const planTeams=new Map(data.plans.map(plan=>[plan.runN,plan.team]));
      const available=new Set((data.availableMons||[]).map(mon=>mon.uid));
      const keptNow=new Set(buildScope(true).excludedUids);
      const awayBay=new Map((data.awayMons||[]).map(mon=>[mon.uid,mon.bay]));
      const isSent=action=>action.kind==='send'&&action.runN<data.currentRunN;
      // 领取：同一栏位上，前面排的队伍都已派出，并且栏位已空或后面的队伍也已派出，就算领取过了
      const isCollected=(action,index)=>{
        if(data.preview)return false;
        const sameBay=(other,at)=>other.bay===action.bay&&other.kind==='send'&&at!==index;
        if(scenario.actions.some((other,at)=>at>index&&sameBay(other,at)&&isSent(other)))return true;
        const bay=data.bays.find(item=>item.bay===action.bay);
        return !!bay?.free&&bay.floor==null&&scenario.actions.every((other,at)=>at>index||!sameBay(other,at)||isSent(other));
      };
      // 一趟一行。领取不单独占行，写在它后面那一趟里：「先领 2 号栏」
      let toCollect=[];
      for(const [index,action] of scenario.actions.entries()){
        const send=action.kind==='send';
        if(!send){
          if(!isCollected(action,index))toCollect.push(action.bay+1);
          continue;
        }
        const collectFirst=[...new Set(toCollect)];
        toCollect=[];
        const result=action.result;
        const team=info.teams?.[action.teamKey]||planTeams.get(action.runN)||[];
        const used=isSent(action);
        const done=used||!send&&isCollected(action,index);
        const lent=send&&action.lent&&!used?data.lentStates?.[action.lentKey]:null;
        const lentGone=lent?.state==='gone';
        const key=[chosen,action.kind,action.runN,action.tripNum,action.bay,index].join(':');
        const card=create('details',null,'mine-schedule-action mine-xray-item'+(done?' mine-schedule-spent':''));
        card.open=expandedSchedule.has(key);
        card.ontoggle=()=>{
          if(!card.isConnected)return;
          if(card.open)expandedSchedule.add(key);
          else expandedSchedule.delete(key);
        };
        const head=create('summary',null,'mine-xray-row is-clickable mine-schedule-head'+(result?.rewards[0]>0?' has-supreme':''));
        const heading=create('span',null,'mine-xray-idx mine-schedule-heading');
        const trip=action.tripNum?'第 '+action.tripNum+' 趟':'已出发';
        const clock=new Date(action.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'});
        heading.append(create('strong',trip),create('span',(action.bay+1)+' 号栏'));
        if(send){
          const theme=scheduleThemes[action.th]||data.bays.find(b=>b.themeKey===action.th)?.theme||action.th;
          heading.append(create('span',theme,'mine-schedule-theme'));
          // 主题要等领取或派出后由游戏随机换出来的，标明是预估
          if(action.guess&&!used)heading.append(create('span','预估','mine-lent-tag mine-guess-tag'));
          if(action.lent)heading.append(create('span',lentGone?'助战失效':'助战','mine-lent-tag'+(lentGone?' is-gone':'')));
          if(action.switched)heading.append(create('span','备用队','mine-lent-tag'));
          const when=create('span',used?'已出发':clock+(collectFirst.length?' · 先领 '+collectFirst.join('、')+' 号栏':''),'mine-schedule-when');
          heading.append(when);
        }
        const actions=create('span',null,'mine-xray-loot mine-schedule-actions');
        // 已经派出的：实际到几层和计划不一样时，写在这一行里
        const sent=used&&(data.active||[]).find(entry=>entry.plan?.runN===action.runN),real=sent?.plan;
        if(real?.start&&real.start!==sent.from)heading.append(create('span','计划 F'+real.start+' 起，实际 F'+sent.from+' 起，奖励看「探险结果」','mine-schedule-when'));
        else if(real&&real.floors!==real.depth)heading.append(create('span','计划到 F'+real.depth+'，实际 F'+real.floors,'mine-schedule-when'));
        if(send){
          for(const [i,want] of wants.entries())if(result.want?.[i])actions.append(create('span',wantText(want,result.want[i]),'mine-xray-tag mine-want-tag'));
          if(result.rewards[0]>0)actions.append(create('span',count(result.rewards[0])+'至尊','mine-xray-tag mine-tier-supreme'));
          if(!wants.length||result.rewards[1])actions.append(create('span',count(result.rewards[1])+'传说','mine-xray-tag mine-tier-legend'));
        }
        head.append(heading,teamPics(team),actions);
        const detail=create('div',null,'mine-schedule-detail');
        const time=new Date(action.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit',second:'2-digit'});
        detail.append(create('div',(index+1)+' · '+(send?'派遣':'领取')+' · '+time+(done?' · 已执行':''),'mine-plan-state'));
        card.append(head,detail);
        if(send){
          const floors=result.supremeFloors?.length?'（F'+result.supremeFloors.join('、F')+'）':'';
          detail.append(create('div',nameTeam(team)),
            create('div','F'+result.start+' 起 → F'+result.depth+' · 约 '+Math.ceil(result.duration/60000)+' 分钟'),
            chips(rewardNames.flatMap((name,i)=>result.rewards[i]?[count(result.rewards[i])+name+(i===0?floors:'')]:[])));
          if(result.idleText)detail.append(create('div','派出时临时禁：'+result.idleText+'。领取后还原。','mine-plan-summary'));
          if(lent){
            const spare=action.backup;
            detail.append(lentLine(lent),create('div',spare?'备用队：'+nameTeam(info.teams?.[spare.teamKey]||[])+' · F'+spare.result.start+' 起 → F'+spare.result.depth+
              ' · '+count(spare.result.rewards[0])+'至尊 '+count(spare.result.rewards[1])+'传说'
              :'备用队：暂时没有合适的，助战失效时请点「核验本趟」重新安排。','mine-plan-summary'));
          }
          if(result.items?.length){
            const items=create('details');
            items.append(create('summary','查看其他道具'),chips(result.items.map(item=>count(item.count)+item.name)));
            detail.append(items);
          }
          if(action.draws?.length)detail.append(create('p','下次可抽到 '+action.draws.map(th=>scheduleThemes[th]||th).join('、')+
            (action.next?' · 本方案按「'+(scheduleThemes[action.next]||action.next)+'」继续':''),'mine-plan-summary'));
          const bay=data.bays.find(item=>item.bay===action.bay);
          const uids=action.teamKey?.split('|')||[];
          const waiting=data.preview?'新的游戏日开始后可以应用':used?'此趟序号已使用':
            action.runN!==data.currentRunN?'轮到此趟后可以应用':
            running?'计算结束后可以应用':
            data.left<=0?'今日已无剩余出发次数':
            !bay?.free||bay.floor!=null?'请先领取这一栏位的队伍':
            bay.nextKey!==action.th?'当前矿道主题不同，请核验本趟':'';
          const outBay=team=>awayBay.get(team.find(uid=>awayBay.has(uid)));
          const blockedFor=(team,start)=>waiting||(team.some(uid=>keptNow.has(uid))?'队伍里有已保留的精灵，请重新计算':!data.starts?.includes(start)?'起始层尚未解锁':
            outBay(team)!=null?'有队员还在 '+(outBay(team)+1)+' 号栏，归来领取后再派':
            team.length!==3||team.some(uid=>uid!==action.lent?.uid&&!available.has(uid))?'队伍成员当前不可用':'');
          const blocked=blockedFor(uids,result.start);
          if(action.sky&&data.sky&&action.sky!==data.sky&&action.runN===data.currentRunN){
            const part=action.sky==='night'?'夜间':'白天';
            detail.append(create('div','本趟按'+part+'派出计算，现在是'+(part==='夜间'?'白天':'夜间')+'，层数和收益可能不同，建议先点「核验本趟」。','mine-plan-state'));
          }
          if(lentGone&&action.backup){
            const team=action.backup.teamKey.split('|'), start=action.backup.result.start, why=blockedFor(team,start);
            const swap=create('button','改用备用队','mine-apply-btn');
            swap.type='button';
            swap.disabled=!!why;
            swap.title=why||('应用备用队伍与第 '+start+' 层起点');
            swap.onclick=event=>{
              event.preventDefault();
              event.stopPropagation();
              swap.disabled=true;
              void perform('apply-ten',{bay:action.bay,options:{
                scenario:chosen,action:index,runN:action.runN,theme:action.th,teamKey:action.backup.teamKey,start,backup:true
              }}).finally(()=>{if(swap.isConnected)swap.disabled=false;});
            };
            actions.append(swap);
          }
          // 轮到的这一趟不能应用时，把原因直接写出来
          if(blocked&&!running&&!used&&!data.preview&&action.runN===data.currentRunN){
            const mins=bay?.mins;
            head.append(create('span',mins>0?(action.bay+1)+' 号栏约 '+(mins>=60?Math.floor(mins/60)+' 小时 ':'')+mins%60+' 分钟后归来，领取后再派':blocked,'mine-schedule-why'));
          }
          if(!blocked&&!used&&!data.preview&&action.sky&&data.sky&&action.sky!==data.sky&&action.runN===data.currentRunN&&action.at>Date.now()){
            head.append(create('span','按'+(action.sky==='night'?'夜间':'白天')+'收益安排，建议 '+new Date(action.at).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})+' 后再派','mine-schedule-why'));
          }
          const apply=create('button','一键应用','mine-apply-btn');
          apply.type='button';
          apply.disabled=!!blocked;
          apply.title=blocked||('应用这趟队伍与第 '+result.start+' 层起点');
          apply.onclick=event=>{
            event.preventDefault();
            event.stopPropagation();
            apply.disabled=true;
            if(action.lent){status.textContent='正在核对好友助战…';stamp='';}
            void perform('apply-ten',{bay:action.bay,options:{
              scenario:chosen,action:index,runN:action.runN,theme:action.th,teamKey:action.teamKey,start:result.start,lent:!!action.lent
            }}).finally(()=>{if(apply.isConnected)apply.disabled=false;});
          };
          // 没轮到的趟次点不了，就不摆按钮
          if(action.runN===data.currentRunN&&!used)actions.append(apply);
        }
        timeline.append(card);
      }
      // 没排进来的至尊：是队伍打不到，还是留给了别的趟，写清楚
      const got=new Set(scenario.actions.filter(a=>a.kind==='send').flatMap(a=>(a.result.supremeFloors||[]).map(floor=>a.runN+'|'+floor)));
      const lost=(info.spots||[]).filter(spot=>spot.runN>=data.currentRunN&&!got.has(spot.runN+'|'+spot.floor));
      if(lost.length){
        const box=create('details',null,'mine-later');
        box.open=lostOpen;
        box.ontoggle=()=>{lostOpen=box.open;};
        box.append(create('summary','没排进来的至尊 '+lost.length+' 颗'));
        for(const spot of lost)box.append(create('p','第 '+spot.tripNum+' 趟 F'+spot.floor+'：'+(spot.can?'有队伍打得到，但用在这里，别的趟会少得更多。':spot.teams?'试了 '+spot.teams+' 支队伍，最高到 F'+spot.top+'。':'要从 F'+spot.start+' 起步才有，试过的队伍都打不过起步层。')));
        timeline.append(box);
      }
      if(toCollect.length)timeline.append(create('p','最后领取 '+[...new Set(toCollect)].join('、')+' 号栏','mine-schedule-last'));
      plans.append(timeline);
    }

    function buildXrayCapControl(running,mode){
      const capKey=keys.cap[mode], onKey=keys.capOn[mode], cap={enabled:prefs[onKey]===true,depth:parseCap(prefs[capKey])??defaultCap};
      const wrap=create('div',null,'mine-xray-cap');
      const toggle=create('button','上限层数','mine-xray-cap-toggle');
      toggle.type='button';
      const button=create('span',null,'mine-tip-button');
      const input=document.createElement('input');
      input.type='number';
      input.min='1';
      input.step='1';
      input.inputMode='numeric';
      input.className='mine-xray-cap-input';
      input.setAttribute('aria-label','透视上限层数');
      input.value=String(cap.depth);
      const reflect=()=>{
        toggle.setAttribute('aria-pressed',String(cap.enabled));
        toggle.disabled=!!running;
        input.disabled=!!running||!cap.enabled;
      };
      reflect();
      input.oninput=()=>{
        input.setCustomValidity('');
        const next=parseCap(input.value);
        if(next!=null&&next!==cap.depth){
          cap.depth=next;
          setPref(capKey,next,false);
        }
      };
      input.onchange=()=>{
        const next=parseCap(input.value);
        if(next==null){
          input.setCustomValidity('请输入大于 0 的整数层数');
          input.reportValidity?.();
          input.value=String(cap.depth);
          return;
        }
        input.setCustomValidity('');
        cap.depth=next;
        input.value=String(next);
        setPref(capKey,next,cap.enabled);
      };
      input.onkeydown=event=>{
        if(event.key==='Enter'){event.preventDefault();input.blur();}
      };
      toggle.onclick=()=>{
        const next=!cap.enabled;
        if(next){
          const value=parseCap(input.value);
          if(value==null){
            input.setCustomValidity('请输入大于 0 的整数层数');
            input.reportValidity?.();
            input.value=String(cap.depth);
            return;
          }
          cap.depth=value;
        }
        input.setCustomValidity('');
        cap.enabled=next;
        reflect();
        if(next)requestAnimationFrame(()=>{try{input.focus();input.select();}catch{}});
        setPref(capKey,cap.depth,false);
        setPref(onKey,next);
      };
      button.append(toggle,helpTip('上限层数说明','开启后，当前排班页签（空闲排班 / 十次排班）使用的透视和收益只计算到所填层数（含）：例如填 350，则 351 层及以上的至尊、传说等掉落不计入候选起点、优先级和排班收益。请填正整数（1、350、500 等）；0、负数、小数或留空不生效；超过游戏总层数时按总层数计。空闲排班与十次排班各自独立保存本页开关和层数，互不跨页影响；顶部手动预测的「设置观看层数」也不受影响。关闭时沿用默认 430 层透视，实际模拟按队伍真实到达层数结算。'));
      wrap.append(button,input);
      return wrap;
    }
    // ⓘ 叠在按钮或选择框的文字后面，点它只开说明，不会触发按钮。text 可以是一段话，也可以是 [名称, 说明] 的列表
    function helpTip(label,text,className='mine-xray-cap-help'){
      const help=create('details',null,className);
      const icon=create('summary','ⓘ'), body=create('div',Array.isArray(text)?null:text);
      icon.setAttribute('aria-label',label);
      if(Array.isArray(text))for(const [name,note] of text){
        const line=create('p');
        if(name)line.append(create('b',name));
        line.append(note);
        body.append(line);
      }
      help.append(icon,body);
      // 一次只开一个，免得叠在一起
      help.addEventListener('toggle',()=>{if(help.open)for(const other of results.querySelectorAll('.mine-xray-cap-help[open]'))if(other!==help)other.open=false;});
      return help;
    }
    function buildLendControl(running,mode){
      const button=create('span',null,'mine-tip-button');
      const toggle=create('button','借助战','mine-xray-cap-toggle');
      toggle.type='button';
      toggle.disabled=!!running;
      const lendKey=keys.lend[mode];
      toggle.setAttribute('aria-pressed',String(prefs[lendKey]===true));
      toggle.onclick=()=>{
        toggle.setAttribute('aria-pressed',String(prefs[lendKey]!==true));
        setPref(lendKey,prefs[lendKey]!==true);
      };
      button.append(toggle,helpTip('借助战说明','开启后，每次计算前会刷新好友名单，把当前能借的助战精灵加入候选。每队最多一只，每只每天限借一次，每位好友每天最多三只，和每日团闪、精英的借用次数共用。点「一键应用」时会再核对一次：没有变化就直接应用；等级、阶级等有变化就重算这一趟；好友已撤下或已被借用时会说明原因，不会自动换人。'+
        (mode==='ten'?'十次排班还会为借用助战的趟次准备一支只用自己精灵的备用队。':'')+'空闲排班、十次排班和手动排班的开关各自独立。'));
      return button;
    }
    function buildBansControl(running){
      const button=create('span',null,'mine-tip-button');
      const toggle=create('button','自动禁招','mine-xray-cap-toggle');
      toggle.type='button';
      toggle.disabled=!!running;
      const on=()=>prefs[keys.bans]!==false;
      toggle.setAttribute('aria-pressed',String(on()));
      toggle.onclick=()=>{
        toggle.setAttribute('aria-pressed',String(!on()));
        setPref(keys.bans,!on());
      };
      button.append(toggle,helpTip('自动禁招说明','催眠粉、奇异之光这类变化招式不造成伤害，有时会让队伍少走几层。打开后，每趟都把禁和不禁各算一遍，禁了更好的那一趟才禁：派出前自动禁掉，领取回来自动还原，您原来禁的招式不变。空闲排班、十次排班和全自动共用这个开关。'));
      return button;
    }
    function buildNextDayControl(data,running){
      const button=create('span',null,'mine-tip-button mine-next-day');
      const start=create('button','提前排班','mine-xray-cap-toggle');
      start.type='button';
      start.disabled=running||data.otherPlanRunning||!data.nextDay;
      start.onclick=()=>void perform('plan-next');
      button.append(start,helpTip('提前排班说明','今天的次数用完后可以点击。点击后用现在的仓库提前算好下一个游戏日的十趟，按巴黎时间零点开始出发计算；到时已经回来的队伍会一起参与。结果会保存，新的游戏日开始后可以直接一键应用。如果仓库或矿道主题有变化，请先点「核验本趟」。'));
      return button;
    }
    const spell=ms=>{const minutes=Math.ceil(ms/6e4);return (minutes>=60?Math.floor(minutes/60)+' 小时 ':'')+minutes%60+' 分';};
    // 连在一起的单选按钮
    function segment(title,options,value,running,choose){
      const group=create('span',null,'mine-seg');
      group.setAttribute('role','group');
      group.setAttribute('aria-label',title);
      for(const [key,text] of options){
        const button=create('button',text);
        button.type='button';
        button.disabled=!!running;
        button.setAttribute('aria-pressed',String(key===value));
        button.onclick=()=>{if(key!==value)choose(key);};
        group.append(button);
      }
      return group;
    }
    // 数字是四份不同练度的存档、各五个日期试算出来的平均，改了排法要重新量
    const fromHelp=(top,ten)=>[
      ['自动','每趟从最划算的一层出发，至尊、传说拿得最全。'],
      [top+' 层起','队伍都从第 '+top+' 层出发，打不过的才降到打得过的最高一层。'+(ten?'十趟跑完的时间约省一半':'快很多')+'，但 '+top+' 层以下的至尊拿不到'+
        (ten?'，平均每天少 1 颗至尊、3 颗传说。':'。')],
    ];
    const paceHelp=ten=>ten?[
      ['收益优先（默认）','至尊、传说拿得最多。十趟平均约 12 小时跑完。'],
      ['省时间','至尊和趟数一个不少，传说平均少 1 颗，最多少一成。平均约 7 小时跑完。'],
      ['限时','只派您填的时间内能回来的队伍，再挑收益最高的。填 6 小时，平均少 2 到 3 颗传说，有时少 1 颗至尊。开着全自动时按一天的总时间算：从当天第一次排班算起，重排、刷新都不重新计时。'],
      ['','以上是多份存档试算的平均。队伍越强跑得越深，用时也越长。'],
    ]:[
      ['收益优先（默认）','至尊、传说拿得最多。'],
      ['省时间','至尊一个不少，传说最多少一成，选最快回来的起始层。'],
    ];
    // 起始层和节奏，一行放完
    function buildPaceRow(data,running,mode,scope){
      const rowEl=create('div',null,'mine-plan-row mine-pace-row'), ten=mode==='ten';
      const top=[150,100].find(floor=>data.starts?.includes(floor));
      // 名字和按钮放在一起，屏幕窄时整组换行
      const named=(name,...items)=>{const box=create('span',null,'mine-seg-group');box.append(create('span',name),...items);return box;};
      if(top)rowEl.append(named('起始层',segment('起始层',[[0,'自动'],[top,top+' 层起']],data.starts.includes(scope.from)?scope.from:0,running,value=>setPref(keys.from[mode],value)),
        helpTip('起始层说明',fromHelp(top,ten))));
      const pace=segment('节奏',[['best','收益优先'],['fast','省时间'],...ten?[['limit','限时']]:[]],scope.pace,running,value=>setPref(keys.pace[mode],value));
      const paceBox=named('节奏',pace);
      rowEl.append(paceBox);
      if(scope.pace==='limit'){
        const input=document.createElement('input');
        Object.assign(input,{type:'number',min:'1',max:'24',step:'0.5',value:String(scope.hours),disabled:!!running,className:'mine-xray-cap-input',id:'mine-pace-hours'});
        input.setAttribute('aria-label','几小时内跑完');
        input.onchange=()=>{
          const hours=parseHours(input.value);
          input.value=String(hours??scope.hours);
          if(hours!=null&&hours!==scope.hours)setPref(keys.hours,hours);
        };
        paceBox.append(input,create('span','小时内跑完'));
      }
      paceBox.append(helpTip('节奏说明',paceHelp(ten)));
      return rowEl;
    }
    // 想要的奖励：一排种类，点开能选到具体哪一样；按点的先后排重要程度
    let openWant='';
    function buildWantRow(data,running,mode){
      const box=create('div',null,'mine-want'), rowEl=create('div',null,'mine-plan-row mine-want-row'), kinds=data.wantKinds||[];
      const chosen=wantsOf(prefs[keys.want[mode]]), known=new Map(kinds.flatMap(kind=>kind.list).map(x=>[x.key,x]));
      const save=list=>setPref(keys.want[mode],list);
      const flip=key=>save(chosen.includes(key)?chosen.filter(x=>x!==key):[...chosen,key]);
      const chip=(text,on,click,icon)=>{
        const button=create('button',null,'mine-want-chip');
        button.type='button';
        button.disabled=!!running;
        button.setAttribute('aria-pressed',String(on));
        button.append(...icon?[icon]:[],text);
        button.onclick=click;
        return button;
      };
      rowEl.append(create('span','想要的奖励'),chip('至尊、传说',!chosen.length,()=>{openWant='';if(chosen.length)save([]);else if(lastData)render(lastData);}));
      for(const kind of kinds){
        const single=kind.list.length===1, on=kind.list.some(x=>chosen.includes(x.key));
        const button=chip(kind.name,on,()=>{
          if(single)return flip(kind.list[0].key);
          openWant=openWant===kind.name?'':kind.name;
          if(lastData)render(lastData);
        });
        if(single)button.disabled||=!on&&chosen.length>=wantMax;
        else{button.classList.add('has-picks');button.setAttribute('aria-expanded',String(openWant===kind.name));}
        rowEl.append(button);
      }
      rowEl.append(helpTip('想要的奖励说明',[
        ['至尊、传说（默认）','照平常的排法，至尊最先，传说其次。'],
        ['选了别的','最多选三样，先点的最要紧，后点的依次减轻，差不多时才看至尊、传说。算完会写明比平常多了多少、少了几颗至尊和传说。要多算一遍，用时约多一倍。'],
        ...mode==='ten'?[['全自动','也照这里选的派队。']]:[],
      ]));
      box.append(rowEl);
      const open=kinds.find(kind=>kind.name===openWant&&kind.list.length>1);
      if(open){
        const picks=create('div',null,'mine-want-picks');
        for(const x of open.list){
          const button=chip(x.name,chosen.includes(x.key),()=>flip(x.key),wantIcon(x));
          button.disabled||=!chosen.includes(x.key)&&chosen.length>=wantMax;
          picks.append(button);
        }
        box.append(picks);
      }
      if(chosen.length){
        const line=create('div',null,'mine-want-chosen');
        line.append(create('span',chosen.length>1?'依次要':'先要'));
        for(const [i,key] of chosen.entries()){
          const x=known.get(key)||{key,name:'现在挖不到的奖励'}, drop=chip(x.name+' ✕',true,()=>flip(key),wantIcon(x));
          if(chosen.length>1)drop.prepend(create('b',String(i+1)));
          drop.setAttribute('aria-label','不要'+x.name);
          line.append(drop);
        }
        line.append(create('span','差不多时看至尊、传说'));
        box.append(line);
      }
      return box;
    }
    // 拿到多少、比平常的排法多多少，换来少几颗至尊和传说
    function wantSummary({list,usual},got,rewards){
      const box=create('div',null,'mine-want-result'), line=create('div');
      for(const [i,want] of list.entries()){
        const part=create('span',null,'mine-want-got'), n=got[i]||0, was=usual?.want[i]||0;
        part.append(wantIcon(want),create('b',wantText(want,n)));
        if(usual)part.append(create('small',n===was?'和平常一样':'平常 '+wantText({...want,name:'',short:''},was)));
        line.append(part);
      }
      box.append(line);
      if(usual){
        const cost=['至尊','传说'].flatMap((name,i)=>{const n=(rewards[i]||0)-(usual.rewards[i]||0);return n?[(n<0?'少 ':'多 ')+Math.abs(n)+' 颗'+name]:[];});
        box.append(create('p',list.every((_,i)=>(got[i]||0)<=(usual.want[i]||0))&&!cost.length?'平常的排法已经拿得最多了。':cost.length?'和平常的排法比，'+cost.join('、')+'。':'至尊、传说和平常一样多。'));
      }
      return box;
    }
    // 全自动：开关存在插件里，由游戏页执行；这里只负责开关和显示下一步
    function buildAutoRow(data){
      const rowEl=create('div',null,'mine-plan-row mine-auto-row'), saved=prefs[keys.auto]||{}, label=create('label',null,'mine-order-lock');
      const input=document.createElement('input');
      Object.assign(input,{type:'checkbox',className:'filter-toggle filter-toggle-sm',id:'mine-auto-toggle',checked:saved.on===true});
      input.onchange=()=>setPref(keys.auto,input.checked?{on:true,account:'',reason:''}:{...saved,on:false,reason:''});
      label.append(create('b','全自动'),input);
      const note=create('span',saved.on?data.auto?.on&&data.auto.note||'正在启动…':saved.reason?'已停下：'+saved.reason:'替您领取、派出、重排，每天接着跑','mine-auto-note'+(!saved.on&&saved.reason?' is-stopped':''));
      note.id='mine-auto-note';
      note.setAttribute('role','status');
      rowEl.append(label,note,helpTip('全自动说明',[
        ['会做什么','照上面的设置跑完每天的次数：队伍归来就领取，再派出下一趟。抽到的主题和预估不同时自动重排，过了零点（巴黎时间）接着排新的一天。关掉面板、刷新页面都会继续，不影响正在进行的战斗。'],
        ['冒险队伍也派','打开后，冒险队伍和正在打首领、联盟的队员也照常派。派走时从仓库挑最强的补到同一个位置，回来后换回原位。您自己又改过队伍的，就按您的。'],
        ['不会做什么','不派伙伴和已保留的精灵，不买栏位；没点亮「借助战」就不借。'],
        ['什么时候停','游戏连着两次不让派，或者换了账号，会停下并写明原因。没算出来的隔 30 秒、2 分钟、10 分钟再试，断网的连上后接着派，都不会关。'],
      ]));
      const teamRow=create('div',null,'mine-plan-row mine-auto-row'), teamLabel=create('label',null,'mine-order-lock'), team=document.createElement('input');
      Object.assign(team,{type:'checkbox',className:'filter-toggle filter-toggle-sm',id:'mine-team-toggle',checked:prefs[keys.useTeam]!==false});
      team.onchange=()=>setPref(keys.useTeam,team.checked);
      teamLabel.append(create('b','冒险队伍也派'),team);
      teamRow.append(teamLabel,create('span',team.checked?'派走时自动补人，回来换回原位':'只派不在队伍里的','mine-auto-note'));
      const both=document.createDocumentFragment();
      both.append(rowEl,teamRow);
      return both;
    }
    const lentText=lent=>'借助战：'+lent.name+'（来自 '+lent.friend+'）'+
      (lent.state==='gone'?' · 已不能用：'+lent.reason:lent.state==='changed'?' · 有变化：'+lent.reason+'，应用时会重算本趟':'');
    const lentLine=lent=>create('div',lentText(lent),'mine-lent-line'+(lent.state==='gone'?' is-gone':lent.state==='changed'?' is-changed':''));

    // 状态、进度条和计时。返回是不是正在算
    function showProgress(data){
      const startingHere=submitting===activePlanTab;
      const running=startingHere||data.progress!=null;
      const runModeNote=startingHere?'正在启动计算…':data.lending?'正在读取好友助战名单…':running?(data.workers>1?data.workers+' 核并行精准计算中…':'精准计算中…'):'';
      status.textContent=[runModeNote,data.otherPlanRunning?'另一项排班正在计算，结束后可开始本项。':data.notice,data.stale?'探险状态已变，建议重新计算。':''].filter(Boolean).join(' ');
      stopButton.hidden=progressRow.hidden=data.progress==null;
      setClock(running?data.startedAt:null);
      completedTime.hidden=running||!Number.isFinite(data.elapsedMs);
      if(!completedTime.hidden)showTime(finished,data.elapsedMs);
      if(data.progress!=null){
        progress.value=data.progress;
        const seconds=data.leftMs>=5000?Math.round(data.leftMs/5000)*5:0;
        percent.textContent=data.progress+'%'+(data.recovering?' · 降低并发后接续':data.ordering?' · 排先后 '+data.routeDone+'/'+data.routeTotal:seconds?' · 约还要 '+(seconds>=60?Math.floor(seconds/60)+' 分'+(seconds%60?' '+seconds%60+' 秒':''):seconds+' 秒'):'');
      }
      return running;
    }
    function render(data){
      lastData=data;
      if(data?.error||!data){
        status.textContent=data?.error||'还没连接到游戏页。';
        stopButton.hidden=progressRow.hidden=true;
        setClock(null);
        completedTime.hidden=true;
        results.replaceChildren();
        fossilMount.replaceChildren(foldSection('化石预测','暂无'));
        return;
      }
      const running=showProgress(data);
      const ten=activePlanTab==='ten';
      const content=create('div');
      if(data.blind)content.append(create('p','您账号的派遣结果改由游戏服务器决定，派出之前算不准。下面写的是平均能拿到多少，队伍按平均收益最高来排；「手动排班」和透视里的逐层掉落不能当真。','mine-plan-summary'));
      const controls=create('div',null,'mine-tools mine-plan-controls');
      const mainRow=create('div',null,'mine-plan-row'), limitRow=create('div',null,'mine-plan-row');
      const mode=modeOf(), scope=buildScope(ten);
      const calculate=create('button',ten?'计算十趟':'计算当前栏位','primary');
      calculate.type='button';
      calculate.disabled=running||data.otherPlanRunning||!data.left;
      calculate.onclick=()=>void perform(ten?'plan-ten':'plan');
      mainRow.append(calculate,buildLendControl(running,mode),buildBansControl(running));
      if(ten)mainRow.append(buildNextDayControl(data,running));
      const deepModeSelect=create('select',null,'mine-core-select');
      deepModeSelect.setAttribute('aria-label','远古幽暗处理方式');
      for(const [key,text] of ten?tenDeepModes:deepModes){
        deepModeSelect.append(new Option('远古幽暗：'+text,key));
      }
      deepModeSelect.value=scope.deepMode;
      deepModeSelect.disabled=running;
      deepModeSelect.onchange=()=>setPref(keys.deep[mode],deepModeSelect.value);
      if(ten){
        const box=create('span',null,'mine-tip-select');
        box.append(deepModeSelect,helpTip('排班次数不足时的处理方法','「排不满时才派」平时避开远古、幽暗，只有避开后今天排不满十趟，才会派队伍进去。「始终排除」会让抽到这两个主题的栏位一直空着，容易排不满。如果仍然排不满，通常是可用精灵不足 30 只，或今天剩余的时间不够。','mine-ten-help'));
        limitRow.append(box);
      }else limitRow.append(deepModeSelect);
      limitRow.append(buildXrayCapControl(running,mode));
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
      if(!ten||!data.schedules?.scenarios?.length)mainRow.append(scheduleToolButtons(ten,running));
      if(!ten)mainRow.append(lockLabel);
      controls.append(mainRow,buildWantRow(data,running,mode),buildPaceRow(data,running,mode,scope),limitRow);
      if(ten)controls.append(buildAutoRow(data));
      content.append(controls);
      if(data.lend){
        const {count:lentCount,friends,note}=data.lend;
        content.append(create('p',[lentCount?'本次计算加入了 '+friends+' 位好友的 '+lentCount+' 只助战精灵。':'本次计算时没有能借的助战精灵，只用了自己的队伍。',note].filter(Boolean).join(' '),'mine-plan-summary'));
      }
      if(data.preview){
        content.append(create('p','这是下一个游戏日（巴黎 '+data.nextDay+'）的提前排班，按当天零点开始出发计算。新的游戏日开始后可以直接一键应用。','mine-reserve-note mine-saved-note'));
      }
      if(ten){
        if(running&&data.schedules?.scenarios?.length){
          content.append(create('p','正在重算。下方是上一次的方案，新结果算完后会替换。','mine-reserve-note mine-saved-note'));
        }
        const schedule=create('div');
        try{
          renderTenSchedules(data,schedule,running);
          content.append(schedule);
        }catch(error){
          console.error('地下通道十次排班显示失败',error);
          content.append(create('p','这份排班结果暂时无法显示，可以重新计算。','mine-report-status'));
        }
      }
      if(data.planTen){
        content.append(create('p','后续矿道主题为预估。领取归来的队伍后，可点「核验本趟」按实际主题重排剩余趟次。','mine-plan-summary'));
      }
      if(Array.isArray(data.autoSkippedDeep)&&data.autoSkippedDeep.length){
        const skipBox=create('div',null,'mine-reserve-note mine-skip-note');
        for(const sk of data.autoSkippedDeep){
          skipBox.append(create('div','🤖 自动判断跳过 栏位 '+(sk.bay+1)+' · '+sk.theme+'（'+sk.reason+'）'));
        }
        content.append(skipBox);
      }
      if(data.reserveInfo?.futureTrips?.length){
        const trips=data.reserveInfo.trips||[], box=create('details',null,'mine-later');
        box.open=laterOpen;
        box.ontoggle=()=>{laterOpen=box.open;};
        box.append(create('summary','后面有至尊的 '+data.reserveInfo.futureTrips.length+' 趟已留好强队'));
        for(const trip of trips){
          const line=teamLine(trip.mons);
          line.prepend(create('b','第 '+trip.tripNum+' 趟'));
          box.append(line);
        }
        content.append(box);
      }
      if(ten&&data.plans.some(plan=>plan.verify)){
        const verify=create('button','核验本趟','mine-apply-btn');
        verify.type='button';
        verify.disabled=running||data.otherPlanRunning;
        verify.onclick=()=>void perform('verify-ten');
        content.append(verify);
      }
      if(!ten&&data.want?.usual&&data.plans.some(plan=>plan.team.length)){
        const picked=data.plans.map(plan=>plan.startOptions?.find(o=>o.start===plan.start)).filter(Boolean);
        content.append(wantSummary(data.want,data.want.list.map((_,i)=>picked.reduce((n,o)=>n+(o.want?.[i]||0),0)),[0,1].map(i=>picked.reduce((n,o)=>n+(o[i?'legend':'supreme']||0),0))));
      }
      for(const [planIdx,plan] of (ten?[]:data.plans).entries()){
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
          card.append(teamLine(plan.team));
          if(plan.lent&&!plan.spent)card.append(lentLine(plan.lent));
          const opts=!plan.spent&&Array.isArray(plan.startOptions)&&plan.startOptions.length?plan.startOptions:null;
          let selectedStart=plan.start;
          if(opts){
            // 重算后队伍或起始层变了，就不沿用上次选的
            const startKey=[plan.runN,plan.bay,plan.theme,plan.start,nameTeam(plan.team)].join(':');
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
              const got=opt.passed===false?[]:(data.want?.list||[]).flatMap((want,i)=>opt.want?.[i]?[wantText(want,opt.want[i])]:[]);
              btn.append(
                create('b',opt.start+'层 → '+(opt.passed===false?'未过':opt.depth+'层')),
                ...got.length?[create('span',got.join(' '),'mine-want-tag')]:[],
                sub
              );
              if(opt.passed!==false&&opt.duration>0)btn.append(create('span',spell(opt.duration)+(opt.idle?' · 禁招':''),'mine-start-time'));
              if(opt.idleText)btn.title='派出时临时禁：'+opt.idleText+'。领取后还原';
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
          button.onclick=()=>{
            if(plan.lent){button.disabled=true;status.textContent='正在核对好友助战…';stamp='';}
            void perform('apply',{bay:plan.bay,start:selectedStart,runN:plan.runN,...(plan.lent?{options:{lent:true}}:{})})
              .finally(()=>{if(button.isConnected)button.disabled=false;});
          };
          if(!plan.spent)card.append(button);
        }else card.append(create('p',data.planTen?'本趟没有可预留的完整队伍。':'可用剩余队伍补位。'));
        content.append(card);
      }
      if(data.outdated&&!running)content.append(create('p','选项或保留名单改过了，之前算好的方案不再适用，请点「'+(ten?'计算十趟':'计算当前栏位')+'」重新计算。改回原来的选项，方案会重新显示。','mine-reserve-note mine-saved-note'));
      else if(!data.plans.length)content.append(create('p',data.planCalculated
        ?'当前没有可应用的栏位计划。':ten?'点击「计算十趟」生成排班。':'点击「计算当前栏位」生成出发计划。'));
      if(data.plans.length&&data.unplanned)content.append(create('p',scope.deepMode==='exclude'?'今日另有 '+data.unplanned+' 次未纳入计划。':'今日另有 '+data.unplanned+' 次待抽取通道，抽取后可重新计算。'));
      const fossils=foldSection('化石预测',data.fossils?('已复活 '+data.fossils.n+' 次'):'');
      if(data.fossils){
        fossils.append(create('p','已复活 '+data.fossils.n+' 次 · 已出发队伍运回的化石 '+data.fossils.out+' 个'));
        for(const group of data.fossils.groups){
          fossils.append(row('再复活 '+group.k+' 个遇到异色',
            group.regs.join('、')+' · 单次概率 '+count(group.rate*100)+'%'+(group.k<=data.fossils.out?' · 已出发队伍可能带回':'')));
        }
      }else fossils.append(create('p','当前没有可确认的化石异色结果。'));
      results.replaceChildren(content);
      fossilMount.replaceChildren(fossils);
    }
    let soon=0;
    async function perform(op,data={}){
      if(!settingsReady)await settings;
      if(!calcView.isConnected||op==='status'&&(reading||calcView.hidden))return;
      const starting=['plan','plan-ten','plan-next','verify-ten'].includes(op);
      if(starting&&(submitting||lastData?.progress!=null))return;
      const selectedTab=activePlanTab;
      const ticket=++request;
      reading=true;
      if(starting){
        submitting=selectedTab;
        if(lastData&&!lastData.error)render(lastData);
      }
      let response;
      try{response=await send('mega-mine-calc-'+(['filter','view'].includes(op)?'status':op),{...buildScope(selectedTab==='ten'),...data});}
      catch { response={error:'暂未读到栏位排班，请刷新游戏页后重试。'}; }
      finally{
        if(starting)submitting=null;
        if(ticket===request)reading=false;
      }
      if(ticket!==request||!calcView.isConnected||selectedTab!==activePlanTab)return;
      // 正在算时多问几次，算完马上显示
      clearTimeout(soon);
      if(response?.progress!=null)soon=setTimeout(()=>void perform('status',{options:{brief:true}}),300);
      if(response?.brief){showProgress(Object.assign(lastData||={},response));return;}
      const value=JSON.stringify(response);
      if(value===stamp&&!starting)return;
      if(op==='status'&&handsOn(results)){soon=setTimeout(()=>void perform('status'),1000);return;}
      stamp=value;
      // 重画后把正开着的说明重新打开，免得看到一半自己收起来
      const openTip=results.querySelector('.mine-xray-cap-help[open]>summary')?.getAttribute('aria-label');
      render(response);
      if(openTip)for(const icon of results.querySelectorAll('.mine-xray-cap-help>summary'))if(icon.getAttribute('aria-label')===openTip)icon.parentElement.open=true;
    }
    stopButton.onclick=()=>void perform('stop');
    return {refresh:()=>perform('status')};
  }
  window.SpiderMineCalculation={setup,setupReports};
})();
