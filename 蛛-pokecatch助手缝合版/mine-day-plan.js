/* 全天规划引擎来自 PokeCatch 地下通道 v2.0.2.2（Chtholly）。
 * 仅在隔离页执行本地规划与回放。界面及游戏操作由蛛助手管理。
 */
(() => {
  'use strict';
  const SETTINGS = 'spiderMineDaySettings';
  const CHECKPOINT = 'spiderMineDayCheckpoint';
  const SAVED_PLAN = 'spiderMineDaySavedPlan';
  const CORE_KEY = 'spiderMineComputeCorePct';
  const validCorePct = value => [100, 75, 50, 25].includes(Number(value)) ? Number(value) : 100;
  const themes = { flooded:'水淹', volcanic:'火山', crystal:'水晶', dark:'幽暗', ancient:'远古', galleries:'坑道' };
  const stages = { extract:'读取存档', shortlist:'筛选队伍', measure:'模拟队伍', search:'搜索排班', verify:'回放核验', done:'计算完成' };
  function element(tag, text, className) {
    const node = document.createElement(tag);
    if (text) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function button(label, action, style) {
    const node = element('button', label, style || 'mine-btn');
    node.type = 'button';
    node.onclick = action;
    return node;
  }
  // 与规划引擎的 memberSnapshots 同口径：只有这些会改变模拟结果，经验、体力等日常变动不算
  function memberKey(mon) {
    const up=Object.entries(mon.taste?.up || {}).sort(([a],[b])=>a.localeCompare(b)).map(([key,value])=>key+':'+value).join(',');
    const ban=Array.isArray(mon.ban)?mon.ban.map(String).sort()
      :Object.entries(mon.ban || {}).filter(([,on])=>!!on).map(([key])=>key).sort();
    return [mon.id,Math.floor(Number(mon.level ?? 1)),Math.max(0,Math.floor(Number(mon.rank ?? 0))),
      (mon.taste?.h ?? '')+'|'+up,ban.join(',')].join(';');
  }
  const memberSnapshotKey=item=>[item.id,item.level,item.rank,item.tasteHash,item.banHash].join(';');
  function connect() {
    const frame = element('iframe');
    frame.hidden = true;
    frame.src = chrome.runtime.getURL('sandbox/day-plan/index.html');
    const channel = new MessageChannel();
    const pending = new Map();
    const nonce = crypto.randomUUID();
    let id = 0;
    let rejectReady;
    const init = event => {
      if (event.source !== frame.contentWindow || event.data?.type !== 'pcc-v2-sandbox-loaded') return;
      window.removeEventListener('message', init);
      frame.contentWindow.postMessage({ type:'pcc-v2-sandbox-init', nonce }, '*', [channel.port2]);
    };
    const ready = new Promise((resolve, reject) => {
      rejectReady = reject;
      channel.port1.onmessage = ({data}) => {
        if (data?.type === 'pcc-v2-sandbox-ready' && data.nonce === nonce) resolve();
        const request = pending.get(data?.id);
        if (!request) return;
        if (data.type === 'progress') request.progress?.(data.progress);
        if (data.type !== 'res') return;
        pending.delete(data.id);
        clearTimeout(request.timer);
        if (data.ok) request.resolve(data.result);
        else request.reject(new Error(data.error?.message || '规划引擎请求失败'));
      };
    });
    const bootTimer = setTimeout(() => rejectReady(new Error('全天规划引擎连接超时')), 15000);
    ready.then(() => clearTimeout(bootTimer), () => clearTimeout(bootTimer));
    window.addEventListener('message', init);
    document.body.append(frame);
    return {
      ready,
      call(cmd, payload = {}, progress) {
        return new Promise((resolve, reject) => {
          const requestId = String(++id);
          const timeout = cmd === 'underDayPlanStart' ? null : setTimeout(() => {
            pending.delete(requestId);
            reject(new Error('规划引擎响应超时'));
          }, 60000);
          pending.set(requestId, {resolve, reject, progress, timer:timeout});
          channel.port1.postMessage({type:'req', id:requestId, cmd, payload, accountEpoch:0});
        });
      },
      close() {
        window.removeEventListener('message', init);
        rejectReady(new Error('规划已停止'));
        channel.port1.close();
        frame.remove();
        for (const item of pending.values()) {
          clearTimeout(item.timer);
          item.reject(new Error('规划已停止'));
        }
        pending.clear();
      }
    };
  }
  function mount(panel, {fetchSources, apply}) {
    panel.classList.add('mine-day-panel');
    const header = element('div', null, 'mine-day-header');
    const status = element('div','等待读取本地存档','mine-day-status');
    status.setAttribute('role','status');
    const parameters = element('div',null,'mine-day-parameters');
    const result = element('div',null,'mine-day-result');
    const progress = element('progress');
    progress.hidden = true;
    let game = {}, snapshot, saveJson, rpc, running = false, paused = false, applying = false;
    const options = {goal:'supreme', precision:'standard', verifyLevel:'auto', keepDrafts:false, avoidFailedStarts:true, autoTomorrow:false, allowPension:false};
    let plans, checkpoint, saved, pollTimer, generation = 0;
    let resultState, tripFilter='all';
    const parisDay = () => window.PCC.parisDay(window.PCC.now());
    const accountKey=()=>JSON.stringify([snapshot?.trainer?.id,snapshot?.trainer?.since]);
    const nextParisDay = () => window.PCC.parisDay(window.PCC.parisDayEnds(window.PCC.now())+1000);
    const scope = (day=parisDay()) => JSON.stringify([game.appUrl,accountKey(),day]);
    const preferences = chrome.storage.local.get([SETTINGS,CHECKPOINT,SAVED_PLAN]).then(data => {
      if(data[SETTINGS]?.goal)options.goal=data[SETTINGS].goal;
      if(data[SETTINGS]?.precision)options.precision=data[SETTINGS].precision;
      checkpoint=data[CHECKPOINT];
      saved=data[SAVED_PLAN];
      restorePlan();
      paintParameters();
    }).catch(() => {});
    function setOption(key,value) {
      options[key]=value;
      void chrome.storage.local.set({[SETTINGS]:{goal:options.goal,precision:options.precision}}).catch(() => {});
      paintParameters();
    }
    function choices(title,key,items) {
      const section = element('div');
      const group = element('div',null,'mine-plan-tabs');
      group.setAttribute('role','group');
      group.setAttribute('aria-label',title);
      for (const [value,caption] of items) {
        const control=button(caption,()=>setOption(key,value));
        control.disabled=running;
        control.setAttribute('aria-selected',String(options[key]===value));
        group.append(control);
      }
      section.append(group);
      return section;
    }
    function paintParameters() {
      parameters.replaceChildren(
        choices('优化目标','goal',[['supreme','至尊优先'],['legend','传说＋至尊'],['rare','稀有及以上'],['value','综合价值']]),
        choices('搜索精度','precision',[['quick','快速'],['standard','标准'],['deep','深度']])
      );
    }
    const start=button('全天规划',()=>void run());
    // 今天的次数用完后，提前规划下一个游戏日
    const early=button('提前排班',()=>void run(true));
    const dayUsedUp=()=>!!snapshot?.under&&!window.PCC.underground.quota(snapshot,window.PCC.now()).left;
    const earlyWrap=element('span',null,'mine-tip-button mine-next-day');
    const earlyHelp=element('details',null,'mine-xray-cap-help');
    const earlyIcon=element('summary','ⓘ');
    earlyIcon.setAttribute('aria-label','提前排班说明');
    earlyHelp.append(earlyIcon,element('div','今天的次数用完后可以点击。点击后用现在的仓库提前规划下一个游戏日，按巴黎时间零点开始出发计算。结果会保存，新的游戏日开始后可以直接一键应用。如果当天较晚才出发、已经跨过昼夜切换（早上 8 点、晚上 8 点），请先点「精确验队」。'));
    earlyWrap.append(early,earlyHelp);
    function syncStart(){
      start.disabled=running || !snapshot || !game.appUrl;
      early.disabled=start.disabled || !dayUsedUp();
    }
    const pause=button('暂停',async()=>{
      if(!rpc || !running)return;
      pause.disabled=true;
      try{
        await rpc.call(paused?'underDayPlanResume':'underDayPlanPause');
        paused=!paused;
        pause.textContent=paused?'继续':'暂停';
        if(paused)status.textContent='已暂停全天规划';
      }catch(error){status.textContent=error.message;}
      finally{pause.disabled=false;}
    });
    const stop=button('停止',()=>{
      ++generation;
      clearInterval(pollTimer);
      rpc?.close();
      rpc=null;
      setRunning(false);
      drawResult();
      status.textContent='已停止全天规划。';
    });
    function setRunning(value) {
      running=value;
      syncStart();
      for(const control of parameters.querySelectorAll('button'))control.disabled=value;
      pause.hidden=stop.hidden=progress.hidden=!value;
      pause.disabled=true;
      paused=false;
      pause.textContent='暂停';
    }
    header.append(start,earlyWrap,pause,stop);
    panel.append(header,parameters,progress,status,result);
    paintParameters();
    setRunning(false);
    function name(uid) {
      const roster=[...(snapshot?.mons || []),...(snapshot?.under?.slots || []).flatMap(slot=>slot?.mons || [])];
      const mon=roster.find(mon=>mon?.uid===uid) || plans?.memberSnapshots?.[uid];
      const species=mon && window.PCC?.dex?.name?.(mon.id);
      return species || (mon?.id!=null?'#'+mon.id:uid);
    }
    function restorePlan() {
      const day=saved?.plans?.day;
      if(plans || running || !snapshot || !game.appUrl || saved?.account!==scope(day) || day!==parisDay()&&!(saved.plans.tomorrowPreview&&day===nextParisDay()))return;
      plans=saved.plans;
      noteTrips();
      showPlanStatus();
      drawResult();
    }
    // 派出后进度会变，按存档里的实际次数显示
    let progressLine='';
    function showPlanStatus(){
      const {underground,now}=window.PCC;
      const today=plans.day===parisDay();
      const sent=today&&snapshot?.under?underground.quota(snapshot,now()).sent:plans.sent;
      const next=today&&snapshot?.under?underground.nextRunIndex(snapshot):plans.nextRunN;
      status.textContent=progressLine='巴黎游戏日 '+plans.day+' · 已派 '+sent+' / '+plans.limit+' 趟 · 下一序号 #'+next;
    }
    async function bootEngine(active, gameInfo, save) {
      const [[appSrc,langSrc]]=await Promise.all([fetchSources(gameInfo.appUrl,gameInfo.langUrl),active.ready]);
      const file=url=>url?new URL(url).pathname.split('/').pop():'';
      const saved = await chrome.storage.local.get([CORE_KEY]).catch(() => ({}));
      const corePct = validCorePct(saved?.[CORE_KEY]);
      await active.call('boot',{appSrc,langSrc,bundle:file(gameInfo.appUrl),langFile:file(gameInfo.langUrl),lang:'zh-Hans',clockOffsetMs:0,corePct});
      await active.call('load',{save,accountEpoch:0});
    }
    async function verifyTeam(node,control) {
      control.disabled=true;
      const target=plans;
      const active=connect();
      try {
        status.textContent='正在用游戏引擎模拟该队…';
        await bootEngine(active,game,snapshot);
        const detail=await active.call('simulateExact',{uids:node.uids,theme:node.theme,from:node.from,runN:node.runN,lite:true});
        if(target===plans)status.textContent='精确验队 · F'+node.from+' → F'+detail.floors;
      } catch(error) {
        status.textContent='精确验队失败 · '+error.message;
      } finally {
        control.disabled=false;
        active.close();
      }
    }
    const teamKey=uids=>[...uids].sort().join('|');
    const slotUids=slot=>(Array.isArray(slot.team)?slot.team:(slot.mons || []).map(mon=>mon?.uid)).filter(Boolean);
    const activeSlots=()=>Array.isArray(snapshot?.under?.slots)?snapshot.under.slots.filter(Boolean):[];
    // 队伍领取后存档里就查不到它去过哪一栏，所以趁还在外面时记下来
    function noteTrips() {
      if(plans?.day!==parisDay())return;
      const seen=saved.seen || {};
      const added=activeSlots().filter(slot=>seen[teamKey(slotUids(slot))]!==slot.bay+':'+slot.theme);
      if(!added.length)return;
      saved={...saved,seen:{...seen,...Object.fromEntries(added.map(slot=>[teamKey(slotUids(slot)),slot.bay+':'+slot.theme]))}};
      void chrome.storage.local.set({[SAVED_PLAN]:saved}).catch(()=>{});
    }
    // 规划是一棵树：同一栏位、主题、队伍会出现在多条分支里，后续安排却不同。按实际派出的队伍走到当前分支
    function currentBranch(runN,used) {
      const nodes=new Map((plans.nodes || []).map(node=>[node.id,node]));
      const seen=saved.seen || {};
      let ids=runN<plans.nextRunN?[]:(plans.roots || []).filter(root=>root.p>0).map(root=>root.to);
      for(let trip=plans.nextRunN;trip<runN&&ids.length;trip++){
        const went=ids.map(id=>nodes.get(id)).filter(node=>{
          const place=node && seen[teamKey(node.uids)];
          return node && node.uids.every(uid=>used[uid]) && (!place || place===node.bay+':'+node.theme);
        });
        if(!went.length)return null;
        ids=[...new Set(went.flatMap(node=>(node.edges || []).filter(edge=>edge.p>0&&edge.to!=null).map(edge=>edge.to)))];
      }
      return ids.map(id=>nodes.get(id)).filter(Boolean);
    }
    // 只核对会影响应用的条件。整份存档随时都在变，不能拿来当作规划失效的依据
    function livePlan() {
      const {underground,now}=window.PCC;
      const under=snapshot?.under, at=now();
      const runN=underground.nextRunIndex(snapshot);
      const quota=under && underground.quota(snapshot,at);
      const slots=activeSlots();
      const mons=new Map((snapshot?.mons || []).map(mon=>[mon?.uid,mon]));
      const away=new Set(slots.flatMap(slotUids));
      const candy=new Set((snapshot?.candy?.run?.mons || []).map(mon=>mon?.src));
      const occupied=new Map(slots.map(slot=>[slot.bay,slot]));
      const branch=quota?currentBranch(runN,quota.used):[];
      // 下一主题和别的栏位撞上时，游戏会在领取之后重抽，此刻存档里的主题还不作数（规则同游戏的 Underground.theme）
      const redraw=bay=>{
        const theme=under.next?.[bay];
        return !!theme && Array.from({length:quota.slotsMax},(_,other)=>other).some(other=>other!==bay &&
          (occupied.get(other)?.theme || under.next?.[other])===theme && (occupied.has(other) || other<bay));
      };
      const drawn=node=>under.next?.[node.bay]===node.theme && !redraw(node.bay);
      const same=new Set();
      const once=node=>{
        const key=[node.bay,node.theme,node.from,teamKey(node.uids)].join(':');
        return !same.has(key) && !!same.add(key);
      };
      // 没有按规划派队时走不到确定的分支，只列出当前仍能直接应用的队伍
      let opening=branch?(runN===plans.nextRunN?branch.filter(node=>!redraw(node.bay)):branch.filter(drawn)).filter(once):[];
      const unsettled=branch&&!opening.length?branch.find(node=>redraw(node.bay)):null;
      const notice=plans.tomorrowPreview&&plans.day===nextParisDay()?'这是下一个游戏日（巴黎 '+plans.day+'）的提前排班，新的游戏日开始后可以直接应用。':
        plans.day!==parisDay()?'已进入新的游戏日，请重新计算。':
        saved?.account!==scope()?'游戏已更新，请重新计算。':
        !plans.verification?.ok?'这份规划没有通过回放核验，请重新计算。':
        !quota?.left?'今天的出发次数已经用完。':
        unsettled?(unsettled.bay+1)+' 号栏的主题会在'+(occupied.has(unsettled.bay)?'队伍归来并领取后':'打开游戏内的地下通道页面后')+'重新抽取，届时会显示对应的队伍，无需重新计算。':
        branch&&!opening.length?(branch.length?'当前矿道主题与规划不同，请重新计算。':'下一趟 #'+runN+' 不在这份规划里，请重新计算。'):'';
      const bayWhy=node=>{
        const slot=occupied.get(node.bay), bay=(node.bay+1)+' 号栏';
        if(slot)return slot.recalled!=null||at>=slot.end?bay+'的队伍已归来，请先领取。':bay+'的队伍还在探险，归来并领取后即可应用。';
        return node.bay>=quota.slotsMax?bay+'尚未开启。':
          !drawn(node)?bay+'的主题与规划不同，请重新计算。':
          !quota.starts.includes(node.from)?'F'+node.from+' 起始层尚未解锁。':'';
      };
      const teamWhy=node=>{
        for(const uid of node.uids){
          const why=quota.used[uid]?'今天已经出发过，请重新计算。':
            away.has(uid)?'还在探险，领取后即可应用。':
            candy.has(uid)?'正在糖果工厂，结束后才能应用。':
            !mons.has(uid)?'目前不在仓库，无法应用。':'';
          if(why)return '「'+name(uid)+'」'+why;
        }
        return new Set(node.uids).size===3&&node.uids.length===3?'':'队伍成员不足三只，请重新计算。';
      };
      if(!branch&&!notice)opening=(plans.nodes || []).filter(node=>node.runN===runN&&drawn(node)&&!bayWhy(node)&&!teamWhy(node)&&once(node));
      const strayed=branch||notice?'':opening.length?'实际派出的队伍与规划不同。下面的队伍仍可应用，后续趟次建议重新计算。':'实际派出的队伍与规划不同，请重新计算。';
      const controls=opening.map(node=>{
        const changed=node.uids.filter(uid=>mons.has(uid) && plans.memberSnapshots?.[uid] &&
          memberKey(mons.get(uid))!==memberSnapshotKey(plans.memberSnapshots[uid]));
        // 昼夜会影响幽灵、恶系招式的伤害，规划按预计派出的时段计算
        const sky=(plans.skies || []).find(part=>at>=part.from&&at<part.to)?.sky;
        const part=sky!=null&&(node.sky===0||node.sky===1)&&node.sky!==sky?(node.sky?'夜间':'白天'):'';
        return [node.id,notice||bayWhy(node)||teamWhy(node),changed,part];
      });
      return {notice:notice||strayed,controls,key:JSON.stringify([notice,strayed,controls])};
    }
    function drawResult() {
      if(!plans)return;
      const open = new Set(Array.from(result.querySelectorAll('details[open][data-plan-key]'),node=>node.dataset.planKey));
      const block=(title,key)=>{
        const details=element('details',null,'mine-day-fold');
        details.dataset.planKey=key;
        details.open=open.has(key);
        details.append(element('summary',title));
        return details;
      };
      const {notice,controls,key}=livePlan();
      resultState=key;
      const openingControls=new Map(controls.map(([id,blocked,changed,part])=>[id,{blocked,changed,part}]));
      const v=plans.verification;
      const verification=element('div',v?.ok
        ? (v.level==='L2_NATIVE_REPLAY'?'L2 原生回放通过':'L1 模型核验通过')+' · '+v.witnessesChecked+' 个样本'
        : '回放核验未通过','mine-day-verification');
      const rewards=(values,i)=>Number(values?.[i] || 0).toFixed(2);
      const expected=block('全天预期 · '+rewards(plans.expected,4)+'至尊 · '+rewards(plans.expected,3)+'传说 · 失败率 '+(100*plans.failureProbability).toFixed(1)+'%','expectation');
      const labels=['常见','少见','罕见','传说','至尊','神奇糖果'];
      for(const [i,caption] of labels.entries()) {
        expected.append(element('div',caption+' '+rewards(plans.expected,i)+' · 范围 '+rewards(plans.min,i)+'–'+rewards(plans.max,i)));
      }
      for(const note of [...(v?.warnings || []),...(v?.mismatches || [])]){
        expected.append(element('div',typeof note==='string'?note:JSON.stringify(note)));
      }
      const nodes=plans.nodes || [];
      const trips=[...new Set(nodes.map(node=>node.trip))].sort((a,b)=>a-b);
      const tree=block('全天条件决策分支树（'+nodes.length+' 节点 / '+trips.length+' 趟）','tree');
      if(trips.length>1){
        const filters=element('div',null,'mine-plan-tabs');
        for(const trip of ['all',...trips]){
          const filter=button(trip==='all'?'全部趟次':'第 '+trip+' 趟',()=>{
            tripFilter=trip;
            drawResult();
          });
          filter.setAttribute('aria-selected',String(trip===tripFilter));
          filters.append(filter);
        }
        tree.append(filters);
      }
      const opening=element('div',null,'mine-day-openings');
      for (const node of nodes) {
        const caption='第 '+node.trip+' 趟 · '+(node.bay+1)+' 号栏 · '+(themes[node.theme] || node.theme)+' · F'+node.from+' → F'+node.validFloors;
        const detail=block(caption,'node-'+node.id);
        detail.append(element('div',node.uids.map(name).join('、')));
        detail.append(element('div', '序号 #'+node.runN+' · '+Math.ceil(node.ms/60000)+' 分钟 · '+(node.rewards?.[4] || 0)+'至尊 '+(node.rewards?.[3] || 0)+'传说'));
        for(const edge of node.edges || []) {
          detail.append(element('div',(themes[edge.theme] || edge.theme || '后续分支')+' · '+(100*edge.p).toFixed(1)+'%'+(edge.to==null?'':' · 节点 '+edge.to)));
        }
        if(openingControls.has(node.id)){
          const {blocked,changed,part}=openingControls.get(node.id);
          const preset=button('一键应用',()=>{
            const latest=livePlan().controls.find(([id])=>id===node.id);
            if(latest?.[1]!=='' || running || applying){
              drawResult();
              return;
            }
            if(!apply(node,plans.day)){
              status.textContent='正在配队，请稍后重试。';
              return;
            }
            applying=true;
            drawResult();
          },'mine-apply-btn');
          preset.disabled=!!blocked||applying||running;
          const next=element('div',null,'mine-day-opening');
          const verify=button('精确验队',()=>void verifyTeam(node,verify));
          verify.disabled=running;
          const actions=element('div',null,'mine-day-inline');
          actions.append(preset,verify);
          next.append(element('strong',caption),element('div',node.uids.map(name).join(' → ')),actions);
          const why=blocked?(blocked===notice?'':blocked)
            :changed.length?changed.map(uid=>'「'+name(uid)+'」').join('')+'计算后有培养变化，仍可应用，实际层数可能与预估不同。'
            :part?'这支队伍按'+part+'派出计算，现在是'+(part==='夜间'?'白天':'夜间')+'，仍可应用，层数可能与预估不同，可先精确验队。':'';
          if(why)next.append(element('div',why,'mine-day-why'));
          opening.append(next);
        }
        if(tripFilter==='all'||node.trip===tripFilter)tree.append(detail);
      }
      result.replaceChildren(verification);
      if(notice)result.append(element('div',notice,'mine-reserve-note'));
      result.append(expected);
      if(opening.childElementCount)result.append(opening);
      result.append(tree);
    }
    async function run(ahead=false) {
      if(running || !snapshot || !game.appUrl || ahead&&!dayUsedUp())return;
      const token=++generation;
      const capturedGame=game,save=snapshot,account=scope(ahead?nextParisDay():parisDay());
      setRunning(true);
      drawResult();
      status.textContent='正在加载本地规划引擎…';
      progress.removeAttribute('value');
      let active;
      let rows = [];
      let receivedCount=0;
      let polling;
      const poll = () => {
        if(polling)return polling;
        polling=active.call('underDayPlanPoll',{receivedCount}).then(data=>{
          if(token!==generation)return;
          const additions=data.newRows || [];
          receivedCount+=additions.length;
          if(additions.length) rows.push(...additions);
          if(additions.length && rows.length<=20000){
            checkpoint={account,goal:options.goal,rows};
            void chrome.storage.local.set({[CHECKPOINT]:checkpoint}).catch(()=>{});
          }
        }).catch(()=>{}).finally(()=>{polling=null;});
        return polling;
      };
      try{
        await preferences;
        if(token!==generation)return;
        active=rpc=connect();
        await bootEngine(active,capturedGame,save);
        if(token!==generation)return;
        rows=checkpoint?.account===account&&checkpoint.goal===options.goal?[...checkpoint.rows]:[];
        status.textContent='正在计算全天规划…';
        const request=active.call('underDayPlanStart',{...options,autoTomorrow:ahead,checkpointRows:rows.slice()},data=>{
          if(token!==generation||paused||!data)return;
          const total=Math.max(1,data.total || 1);
          progress.max=total;
          progress.value=Math.min(total,data.done || 0);
          status.textContent=(stages[data.stage] || '正在计算全天规划')+' · '+progress.value+' / '+total;
        });
        pause.disabled=false;
        pollTimer=setInterval(()=>void poll(),1200);
        const completed=await request;
        await poll();
        if(token!==generation)return;
        tripFilter='all';
        plans=completed;
        saved={account,plans};
        noteTrips();
        void chrome.storage.local.set({[SAVED_PLAN]:saved}).catch(()=>{});
        showPlanStatus();
      }catch(error){
        if(token===generation)status.textContent=/^Unable to construct/.test(error.message)
          ?'现有的精灵排不满全天的趟次，没有生成规划。可以提高搜索精度再试，或改用「十次排班」。':'全天规划失败 · '+error.message;
      }finally{
        if(token===generation){
          clearInterval(pollTimer);
          setRunning(false);
          active?.close();
          rpc=null;
          drawResult();
        }
      }
    }
    return {
      sync(message) {
        // 存档没变也要看一眼：队伍会到点归来，游戏日也会切换
        if(game.appUrl===message.appUrl&&saveJson===message.saveJson){
          if(plans && resultState!==livePlan().key)drawResult();
          return;
        }
        const previousAccount=accountKey();
        const hadSnapshot=!!snapshot;
        game={appUrl:message.appUrl||game.appUrl,langUrl:message.langUrl||game.langUrl};
        if(message.saveJson!==saveJson){
          saveJson=message.saveJson;
          // 云同步刚拉下来的存档是压缩格式，与助手其他模块用同一套解析
          snapshot=window.PCC.save.parse(saveJson);
        }
        if(hadSnapshot&&previousAccount!==accountKey()){
          if(running)stop.click();
          plans=null;
          applying=false;
          result.replaceChildren();
          status.textContent='等待读取本地存档';
        }
        syncStart();
        if(!plans&&!running&&snapshot&&status.textContent==='等待读取本地存档')status.textContent='点击「全天规划」计算今日排班。';
        if(plans){
          noteTrips();
          if(progressLine&&status.textContent===progressLine)showPlanStatus();
          if(resultState!==livePlan().key)drawResult();
        }else restorePlan();
      },
      applied(message) {
        applying=false;
        status.textContent=message.message || (message.ok?'已应用队伍和起始层。':'应用失败。');
        drawResult();
      }
    };
  }
  window.SpiderMineDayPlan={mount};
})();
