(() => {
  'use strict';
  // 频道名是我们自己的：别的插件里带着老版本的引擎，用原来的名字两边会把同一个操作各做一遍
  const pending=new Map();
  const ops=new Set(['apply-preset','reports','pokeblock','elite-box','elite-sim-team','elite-rules','elite-apply','elite-restore-bans','elite-restore-team','elite-leave-catch','elite-start-battle','elite-battle-state','spiky-pichu','coyote-status','candy-state','candy-feed','candy-stop','ban-list','ban-open','ban-clear-all','ban-stun-spore','zone-enter']);

  const BUNDLE_RE=/\/bundle\/(app\.[0-9a-f]+\.js)(?:[?#]|$)/;
  const LANG_RE=/\/bundle\/(lang-zh-Hans\.[0-9a-f]+\.js)(?:[?#]|$)/;
  let sbFrame=null,sbPort=null,sbBooting=null,sbBundle='',sbCorePct=0,sbSeq=0,sbBeat=0;
  const sbPending=new Map();

  // 地下通道调试日志：测试版和正式版都记录，供玩家在「设置 → 导出日志」导出
  let sbLast=null;
  const sbTrace=[],sbStats={sims:0,failed:0,waitMs:0,maxWaitMs:0};
  function sbNote(event,detail){
    sbTrace.push({at:Date.now(),event,...detail});
    if(sbTrace.length>200)sbTrace.splice(0,50);
  }
  async function addSandboxLog(data){
    let sandbox=sbLast;
    if(sbPort)try{sandbox=await sbCall({type:'stats'},5000);}catch(error){sandbox={error:String(error?.message||error)};}
    return {...data,bridge:{connected:!!sbPort,booting:!!sbBooting,bundle:sbBundle,corePct:sbCorePct,waiting:sbPending.size,stats:sbStats,trace:sbTrace,sandbox}};
  }

  const returnTimeKey = 'spiderMineReturnEta';
  const sendReturnSetting = enabled => {
    window.postMessage({ type: 'spz-ch:eta-setting', enabled: enabled === true }, location.origin);
  };
  // 全天规划和旧版已经去掉，它们存过的数据（断点可达几兆）一并清掉
  try{void chrome.storage.local.remove(['spiderMineDaySettings','spiderMineDayCheckpoint','spiderMineDaySavedPlan','spiderMineMode','mineExcludeDeep','mineStart150','mineFastMode','mineLegendPriority','mineCorePct']).catch(()=>{});}catch{}
  if (location.hostname === 'pokecatch-online.app') {
    window.postMessage({ type: 'spz-ch:debug', enabled: true }, location.origin);
    chrome.storage.local.get(returnTimeKey).then(value => sendReturnSetting(value[returnTimeKey])).catch(() => {});
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[returnTimeKey]) sendReturnSetting(changes[returnTimeKey].newValue);
    });
  }

  function activeScriptUrl(re){
    let last='';
    for(const s of Array.from(document.scripts||[]))if(re.test(s.src||''))last=s.src;
    if(last)return last;
    try{
      const entries=performance.getEntriesByType('resource');
      for(let i=entries.length-1;i>=0;i--)if(re.test(entries[i].name))return entries[i].name;
    }catch{}
    return '';
  }
  const activeBundleUrl=()=>activeScriptUrl(BUNDLE_RE);
  const activeLangUrl=()=>activeScriptUrl(LANG_RE);

  // 只计页面醒着、沙盒又毫无动静的时间：排队、熄屏或切到后台都不算超时
  function sbLimit(ms,expire){
    let beat=sbBeat,left=ms/1000,timer=setTimeout(function tick(){
      if(beat!==sbBeat){beat=sbBeat;left=ms/1000;}
      if(--left<=0)expire();
      else timer=setTimeout(tick,1000);
    },1000);
    return ()=>clearTimeout(timer);
  }

  function closeSandbox(){
    sbNote('关闭沙盒',{waiting:sbPending.size});
    try{sbPort?.close();}catch{}
    try{sbFrame?.remove();}catch{}
    sbPort=sbFrame=null;sbBundle='';
    const waiting=[...sbPending.values()];
    sbPending.clear();
    simsBack([...simsOut.keys()].map(id=>({id,ok:false,error:'sandbox closed'})));
    for(const cb of waiting)cb.reject(new Error('sandbox closed'));
  }

  // 模拟一批一批地送去、送回。simsOut 记着还没算完的场次
  const simsOut=new Map();
  function simsBack(list){
    for(const {id,ok,error} of list){
      const waited=Date.now()-(simsOut.get(id)||Date.now());
      simsOut.delete(id);
      if(ok){sbStats.sims++;sbStats.waitMs+=waited;sbStats.maxWaitMs=Math.max(sbStats.maxWaitMs,waited);}
      else if(++sbStats.failed<=60)sbNote('单场失败',{ms:waited,error});
    }
    if(list.length)window.postMessage({type:'spz-ch:mr',list},location.origin);
  }

  function openSandbox(){
    if(sbPort)return Promise.resolve(sbPort);
    if(window.SpiderCompat?.frame==='blocked')return Promise.reject(new Error('浏览器不让插件在游戏页里打开计算窗口'));
    return new Promise((resolve,reject)=>{
      const url=chrome?.runtime?.getURL?.('ug-sandbox.html');
      if(!url)return reject(new Error('no sandbox url'));
      if(sbFrame){try{sbFrame.remove();}catch{}sbFrame=null;}
      const iframe=document.createElement('iframe');
      iframe.src=url;
      iframe.style.cssText='position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;left:-9999px;top:-9999px;';
      const clear=sbLimit(30000,()=>{try{iframe.remove();}catch{}sbFrame=null;reject(new Error('sandbox timeout'));});
      iframe.addEventListener('load',()=>{
        try{
          const ch=new MessageChannel();
          const port=ch.port1;
          port.onmessage=e=>{
            const msg=e.data;
            if(!msg)return;
            sbBeat++;
            if(msg.type==='ready'){
              clear();
              sbPort=port;
              resolve(port);
              return;
            }
            if(msg.type==='sims')return simsBack(msg.list);
            const cb=sbPending.get(msg.id);
            if(cb){
              sbPending.delete(msg.id);
              if(msg.ok)cb.resolve(msg.data);
              else cb.reject(new Error(msg.error||'sandbox error'));
            }
          };
          iframe.contentWindow.postMessage({type:'spider-ug-sandbox:connect'},'*',[ch.port2]);
        }catch(err){
          clear();
          try{iframe.remove();}catch{}
          sbFrame=null;
          reject(err);
        }
      },{once:true});
      iframe.addEventListener('error',()=>{clear();try{iframe.remove();}catch{}sbFrame=null;reject(new Error('sandbox load error'));},{once:true});
      (document.documentElement||document.body).appendChild(iframe);
      sbFrame=iframe;
    });
  }

  function sbCall(payload,timeoutMs){
    return new Promise((resolve,reject)=>{
      if(!sbPort)return reject(new Error('sandbox disconnected'));
      const id=++sbSeq;
      const clear=sbLimit(timeoutMs,()=>{sbNote('沙盒没有回应',{type:payload.type,limit:timeoutMs});sbPending.delete(id);reject(new Error('sandbox call timeout'));});
      sbPending.set(id,{
        resolve:data=>{clear();resolve(data);},
        reject:err=>{clear();reject(err);}
      });
      sbPort.postMessage({...payload,id});
    });
  }

  async function ensureSandbox(corePct=100){
    const appUrl=activeBundleUrl();
    const m=BUNDLE_RE.exec(appUrl);
    if(!appUrl||!m)throw new Error('bundle not found');
    const bundle=m[1];
    const pct=[100,75,50,25,0].includes(corePct)?corePct:100;
    if(sbPort&&sbBundle===bundle&&sbCorePct===pct)return true;
    if(sbBooting)return sbBooting;
    sbBooting=(async()=>{
      const res=await fetch(appUrl,{credentials:'same-origin'});
      if(!res.ok)throw new Error('fetch bundle failed');
      const src=await res.text();
      if(!/\bget Game\(\)\{|[{,]Game:void 0,/.test(src))throw new Error('invalid bundle');
      await openSandbox();
      await sbCall({type:'boot',src,bundle,corePct:pct},90000);
      sbBundle=bundle;
      sbCorePct=pct;
      return true;
    })().finally(()=>{sbBooting=null;});
    return sbBooting;
  }

  window.addEventListener('message',event=>{
    if(event.source!==window||event.origin!==location.origin||!event.data)return;
    const msg=event.data;
    if(msg.type==='spz-ch:d'){
      pending.get(msg.id)?.(msg.data);
      return;
    }
    // 计算线程闲置了，关掉沙盒腾出内存；下次读入存档时会重新打开
    if(msg.type==='spz-ch:x'){
      if(!sbPort||sbBooting)return;
      const seq=sbSeq+1;
      // 先留一份统计给调试日志；这期间又开始计算就不关了
      sbCall({type:'stats'},5000).then(stats=>{sbLast=stats;},()=>{}).then(()=>{if(sbSeq===seq&&!sbBooting&&!simsOut.size)closeSandbox();});
      return;
    }
    if(msg.type==='spz-ch:s'){
      (async()=>{
        const startedAt=Date.now();
        let bootedAt=startedAt;
        try{
          if(msg.fresh&&!sbBooting)closeSandbox();
          await ensureSandbox(msg.corePct);
          bootedAt=Date.now();
          const syncRes=await sbCall({type:'sync',saveJson:msg.saveJson,lent:msg.lent},150000);
          sbNote('读入存档',{bootMs:bootedAt-startedAt,syncMs:Date.now()-bootedAt,workers:syncRes?.workers||1,corePct:msg.corePct});
          window.postMessage({type:'spz-ch:sr',id:msg.id,ok:true,workers:syncRes?.workers||1,level:syncRes?.level},location.origin);
        }catch(err){
          sbNote('读入存档失败',{ms:Date.now()-startedAt,error:String(err?.message||err)});
          window.postMessage({type:'spz-ch:sr',id:msg.id,ok:false,error:String(err?.message||err)},location.origin);
        }
      })();
      return;
    }
    // 自检在后台进行，算完时再问结果
    if(msg.type==='spz-ch:v'){
      sbCall({type:'verdict'},90000).then(({level})=>({ok:true,level}),error=>({ok:false,error:String(error?.message||error)}))
        .then(answer=>window.postMessage({type:'spz-ch:sr',id:msg.id,...answer},location.origin));
      return;
    }
    if(msg.type==='spz-ch:p'){
      sbCall({type:'search',kit:msg.kit,input:msg.input,how:msg.how},600000).then(found=>({ok:true,...found}),error=>({ok:false,error:String(error?.message||error)}))
        .then(answer=>window.postMessage({type:'spz-ch:pr',id:msg.id,...answer},location.origin));
      return;
    }
    if(msg.type==='spz-ch:m'){
      for(const {id} of msg.list)simsOut.set(id,Date.now());
      if(sbPort)sbPort.postMessage({type:'sims',list:msg.list});
      else simsBack(msg.list.map(({id})=>({id,ok:false,error:'sandbox not ready'})));
    }
  });

  window.MegaMineRequest=(request,compatible)=>{
    if(request.type==='mega-mine-compat')return window.SpiderCompat?.report?.()||null;
    if(request.type==='mega-mine-pcc-info'){
      let saveJson='';
      try{saveJson=localStorage.getItem('gachamon-save-v1')||'';}catch{}
      return {ok:true,origin:location.origin,appUrl:activeBundleUrl(),langUrl:activeLangUrl(),saveJson};
    }
    const localRead=['mega-pokeblock','mega-elite-box','mega-elite-sim-team','mega-elite-rules','mega-elite-apply','mega-elite-restore-bans','mega-elite-restore-team','mega-elite-leave-catch','mega-elite-start-battle','mega-elite-battle-state','mega-spiky-pichu','mega-coyote-status','mega-candy-state','mega-candy-feed','mega-candy-stop','mega-ban-list','mega-ban-open','mega-ban-clear-all','mega-ban-stun-spore','mega-zone-enter'].includes(request.type);
    const calculation = request.type.startsWith('mega-mine-calc-');
    const op = request.type.slice(calculation ? 'mega-mine-calc-'.length : localRead ? 'mega-'.length : 'mega-mine-'.length);
    const allowed = calculation ? ['status','plan','plan-ten','plan-next','verify-ten','stop','apply','apply-preset','apply-ten','clear-ten','clear-slots','export-schedule','import-schedule','lend','pick-ten','debug-log'].includes(op) : ops.has(op);
    if(calculation&&location.origin!=='https://pokecatch-online.app'){
      return {error:'计算版仅支持 pokecatch-online.app，请在该官网打开地下通道。'};
    }
    if(calculation&&!allowed)return {error:'当前插件不支持这项地下通道操作。'};
    if(!allowed||(!calculation&&!compatible)||location.hostname!=='pokecatch-online.app'){
      return {error:localRead?'请打开已适配的游戏官网。':'请在已适配的游戏官网中打开地下通道。'};
    }
    return new Promise(resolve=>{
      const id=crypto.randomUUID();
      function settle(data){clearTimeout(timeout);pending.delete(id);resolve(op==='debug-log'?addSandboxLog(data):data);}
      const timeout=setTimeout(()=>settle({error:localRead?'暂未读到游戏数据。':'未能连接地下通道，请刷新游戏页。'}),op==='debug-log'?15000:op==='candy-feed'||(op==='pokeblock'&&request.options?.op==='feed')?60000:op==='lend'||request.options?.lent===true?45000:1400);
      pending.set(id,settle);
      const details = calculation ? {
        day:request.day,start:request.start,runN:request.runN,ten:request.ten,deepMode:request.deepMode,
        lend:request.lend===true,bans:request.bans===true,corePct:request.corePct,scanDepth:request.scanDepth,capDepth:request.capDepth,excludedUids:request.excludedUids,
        from:request.from,pace:request.pace,hours:request.hours,want:request.want,skipTeam:request.skipTeam===true
      } : op==='reports' ? {day:request.day} : {};
      window.postMessage({type:'spz-ch:r',id,op,bay:request.bay,options:request.options,calculation,...details},location.origin);
    });
  };
})();
