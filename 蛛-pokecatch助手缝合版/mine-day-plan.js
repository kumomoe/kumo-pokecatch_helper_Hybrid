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
    let plans, planKey, checkpoint, saved, pollTimer, generation = 0;
    let resultState, tripFilter='all';
    const parisDay = () => window.PCC.parisDay(window.PCC.now());
    const accountKey=()=>JSON.stringify([snapshot?.trainer?.id,snapshot?.trainer?.since]);
    const scope = () => JSON.stringify([game.appUrl,accountKey(),parisDay()]);
    const stateKey = () => JSON.stringify([scope(),snapshot?.under,snapshot?.mons,snapshot?.pension,snapshot?.teams]);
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
      start.disabled=value || !snapshot || !game.appUrl;
      for(const control of parameters.querySelectorAll('button'))control.disabled=value;
      pause.hidden=stop.hidden=progress.hidden=!value;
      pause.disabled=true;
      paused=false;
      pause.textContent='暂停';
    }
    header.append(start,pause,stop);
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
      if(plans || running || !snapshot || !game.appUrl || saved?.account!==scope())return;
      plans=saved.plans;
      planKey=saved.key;
      showPlanStatus();
      drawResult();
    }
    function showPlanStatus(){
      status.textContent='巴黎游戏日 '+plans.day+' · 已派 '+plans.sent+' / '+plans.limit+' 趟 · 下一序号 #'+plans.nextRunN;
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
      const expectedState=stateKey();
      const active=connect();
      try {
        status.textContent='正在用游戏引擎模拟该队…';
        await bootEngine(active,game,snapshot);
        const detail=await active.call('simulateExact',{uids:node.uids,theme:node.theme,from:node.from,runN:node.runN,lite:true});
        if(expectedState===stateKey())status.textContent='精确验队 · F'+node.from+' → F'+detail.floors;
      } catch(error) {
        status.textContent='精确验队失败 · '+error.message;
      } finally {
        control.disabled=false;
        active.close();
      }
    }
    function livePlan() {
      const {underground,now}=window.PCC;
      const under=snapshot?.under;
      const runN=underground.nextRunIndex(snapshot);
      const sameDay=plans.day===parisDay() && saved?.account===scope();
      const quota=under && underground.quota(snapshot,now());
      const slots=Array.isArray(under?.slots)?under.slots.filter(Boolean):[];
      const mons=new Set((snapshot?.mons || []).map(mon=>mon?.uid));
      const candy=new Set((snapshot?.candy?.run?.mons || []).map(mon=>mon?.src));
      const roots=new Set((plans.roots || []).filter(root=>root.p>0).map(root=>root.to));
      const occupied=new Map(slots.map(slot=>[slot.bay,slot.theme]));
      const opening=(plans.nodes || []).filter(node=>node.runN===runN && (roots.has(node.id) ||
        (node.bay<quota?.slotsMax && under.next?.[node.bay]===node.theme)));
      const controls=opening.map(node=>{
        const themeTaken=slots.some(slot=>slot.theme===node.theme) ||
          Object.entries(under?.next || {}).some(([bay,theme])=>+bay<node.bay &&
            theme===node.theme && !occupied.has(+bay));
        const blocked=!sameDay?'请按当前游戏日重新计算。':
          !plans.verification?.ok?'规划尚未通过回放核验。':
          plans.tomorrowPreview?'明日预排暂不可应用。':
          !quota?.left?'今日已无剩余出发次数。':
          node.bay>=quota.slotsMax||occupied.has(node.bay)?'请先领取这一栏位的队伍。':
          under.next?.[node.bay]!==node.theme||themeTaken?'当前矿道主题不同，请重新计算。':
          !quota.starts.includes(node.from)?'起始层尚未解锁。':
          new Set(node.uids).size!==3||node.uids.length!==3||
            node.uids.some(uid=>!mons.has(uid)||quota.used[uid]||candy.has(uid))?'队伍成员当前不可用。':'';
        return [node.id,blocked];
      });
      const stale=stateKey()!==planKey;
      return {stale,controls,key:JSON.stringify([stale,controls])};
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
      const {stale,controls,key}=livePlan();
      resultState=key;
      const openingControls=new Map(controls);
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
          const blocked=openingControls.get(node.id);
          const preset=button('一键应用',()=>{
            const latest=new Map(livePlan().controls);
            if(latest.get(node.id)!=='' || running || applying){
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
          preset.title=blocked||'应用这趟队伍与起始层';
          const next=element('div',null,'mine-day-opening');
          const verify=button('精确验队',()=>void verifyTeam(node,verify));
          verify.disabled=stale||running;
          const actions=element('div',null,'mine-day-inline');
          actions.append(preset,verify);
          next.append(element('strong',caption),element('div',node.uids.map(name).join(' → ')),actions);
          opening.append(next);
        }
        if(tripFilter==='all'||node.trip===tripFilter)tree.append(detail);
      }
      result.replaceChildren(verification);
      if(stale)result.append(element('div',controls.some(([,blocked])=>!blocked)
        ? '存档已变化，当前符合条件的趟次仍可应用。全天收益为原方案预估。'
        : '存档已变化，当前没有可应用的趟次，请按当前状态重算。','mine-reserve-note'));
      if(plans.tomorrowPreview)result.append(element('div','明日预排','mine-reserve-note'));
      result.append(expected);
      if(opening.childElementCount)result.append(opening);
      result.append(tree);
    }
    async function run() {
      if(running || !snapshot || !game.appUrl)return;
      const token=++generation;
      const capturedGame=game,save=snapshot,key=stateKey(),account=scope();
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
        const request=active.call('underDayPlanStart',{...options,checkpointRows:rows.slice()},data=>{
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
        planKey=key;
        saved={account,key,plans};
        void chrome.storage.local.set({[SAVED_PLAN]:saved}).catch(()=>{});
        showPlanStatus();
      }catch(error){
        if(token===generation)status.textContent='全天规划失败 · '+error.message;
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
        if(game.appUrl===message.appUrl&&saveJson===message.saveJson)return;
        const previousAccount=accountKey();
        const hadSnapshot=!!snapshot;
        game={appUrl:message.appUrl||game.appUrl,langUrl:message.langUrl||game.langUrl};
        if(message.saveJson!==saveJson){
          saveJson=message.saveJson;
          try{snapshot=JSON.parse(saveJson);}catch{snapshot=null;}
        }
        if(hadSnapshot&&previousAccount!==accountKey()){
          if(running)stop.click();
          plans=null;
          planKey=null;
          applying=false;
          result.replaceChildren();
          status.textContent='等待读取本地存档';
        }
        start.disabled=running||!snapshot||!game.appUrl;
        if(!plans&&!running&&snapshot&&status.textContent==='等待读取本地存档')status.textContent='点击「全天规划」计算今日排班。';
        if(plans && resultState!==livePlan().key)drawResult();
        if(!plans)restorePlan();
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
