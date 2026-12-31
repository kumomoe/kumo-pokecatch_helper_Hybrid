(() => {
  'use strict';
  function setup(send){

  const model=window.SpiderCoyote;
  const by=id=>document.getElementById(id);
  const hunt=by('hunt-state'), status=by('device-state');
  const pair=by('connect'), qrBtn=by('coyote-qr'), enable=by('arm'), test=by('test-coyote'), stop=by('stop-coyote'), log=by('events');
  const version=chrome.runtime?.getManifest?.()?.version;
  const build=by('coyote-build');
  if(version){
    build.textContent='v'+version;
    build.hidden=false;
  }
  const setting='spiderCoyoteScript';
  const conditionKey='spiderCoyoteConditions';
  const preferencesKey='spiderCoyotePanel';
  const conditions={legend:false,mega:false,wild:false};
  const conditionSwitches=[...document.querySelectorAll('[data-coyote-condition]')];
  const service='0000180c-0000-1000-8000-00805f9b34fb';
  const batteryService='0000180a-0000-1000-8000-00805f9b34fb';
  const batteryId='00001500-0000-1000-8000-00805f9b34fb';
  const writeId='0000150a-0000-1000-8000-00805f9b34fb';
  const notifyId='0000150b-0000-1000-8000-00805f9b34fb';
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const limits=[0,0];
  const liveStrength=[0,0];
  const CHANNELS=['A','B'];
  const PROFILES=['A','B','AB'];
  const chKey=id=>id.toLowerCase();
  const cloneWave=w=>({frequency:w.frequency,levels:[...w.levels]});
  const makeProfile=(enabled=false)=>({
    enabled,
    base:5,
    random:5,
    ambientEnabled:false,
    ambientStrength:3,
    durationMs:model.defaultScript.durationMs,
    waveform:cloneWave(model.defaultScript.waveform)
  });
  const profiles={
    A:makeProfile(false),
    B:makeProfile(false),
    AB:makeProfile(true)
  };
  let syncStrength=false, syncWave=false;
  let visible=false, previous, lastRead=0, ready=false;
  let device, writer, notification, disconnectHandler, attention, remote;
  let armed=false, playing=false, manualOutput=false, pairing=false, reading=false, closing=false;
  let generation=0, releaseLock=null, wildCursor=null;
  let ambientLoopToken=0, ambientRunning=false;
  let reconnectAfter=0;
  const reconnectDelay=1500;
  const handshakeTimeout=40000;
  const pendingConnects=new Map();
  const hasConditions=()=>Object.values(conditions).some(Boolean);
  const isChannelActive=ch=>syncStrength||profiles[ch].enabled;
  const effectiveStrength=ch=>syncStrength?profiles.AB:profiles[ch];
  const effectiveWave=ch=>syncWave?profiles.AB:profiles[ch];
  const hasActiveChannel=()=>isChannelActive('A')||isChannelActive('B');
  const isAmbientActive=ch=>{
    if(!isChannelActive(ch))return false;
    const s=effectiveStrength(ch);
    return s.ambientEnabled&&s.ambientStrength>0;
  };
  const hasActiveAmbient=()=>isAmbientActive('A')||isAmbientActive('B');
  const diagnostic=by('coyote-diagnostics');
  const trace=[];
  function logConnection(text,error){
    const detail=error?error.name+': '+error.message:'';
    const line=new Date().toLocaleTimeString('zh-CN',{hour12:false})+' '+text+(detail?' · '+detail:'');
    trace.push(line);
    if(trace.length>60)trace.shift();
    diagnostic.textContent=trace.join('\n');
    diagnostic.scrollTop=diagnostic.scrollHeight;
    if(error)console.warn('[蛛 · 郊狼]',line);
    else console.info('[蛛 · 郊狼]',line);
  }
  by('coyote-diagnostics-clear').onclick=()=>{trace.length=0;diagnostic.textContent='';};
  const supportsUnacknowledgedWrite=target=>target.properties?.writeWithoutResponse===true&&
    typeof target.writeValueWithoutResponse==='function';
  const writePacket=(target,packet)=>supportsUnacknowledgedWrite(target)
    ?target.writeValueWithoutResponse(packet):target.writeValueWithResponse(packet);
  async function deadline(promise,ms,message){
    let timer;
    try{
      return await Promise.race([promise,new Promise((_,reject)=>{
        timer=setTimeout(()=>reject(new DOMException(message,'TimeoutError')),ms);
      })]);
    }finally{clearTimeout(timer);}
  }

  function outputBounds(p){
    const amb=p.ambientEnabled?p.ambientStrength:0;
    const lo=Math.min(model.maxStrength,amb+p.base);
    const hi=Math.min(model.maxStrength,amb+p.base+p.random);
    return {amb,lo,hi};
  }
  function setLiveStrength(a,b){
    liveStrength[0]=Math.max(0,Math.round(Number(a)||0));
    liveStrength[1]=Math.max(0,Math.round(Number(b)||0));
    updateLiveMeters();
  }
  function updateLiveMeters(){
    for(const [i,ch] of CHANNELS.entries()){
      const k=chKey(ch);
      const val=liveStrength[i];
      const el=by('coyote-live-'+k);
      const wrap=by('coyote-live-wrap-'+k);
      if(!el||!wrap)continue;
      el.textContent=String(val);
      wrap.dataset.state=val<=0?'idle':playing?'burst':'ambient';
    }
  }
  function updateMeters(){
    updateLiveMeters();
    const onA=isChannelActive('A'), onB=isChannelActive('B');
    by('coyote-channel-badge').textContent=syncStrength?'A / B 同步':onA&&onB?'A / B 通道':onA?'仅 A 通道':onB?'仅 B 通道':'未开启通道';
    for(const ch of CHANNELS){
      const k=chKey(ch);
      const active=isChannelActive(ch);
      const meter=by('coyote-meter-'+k);
      const rangeEl=by('coyote-range-'+k);
      const stateEl=by('coyote-meter-state-'+k);
      meter.dataset.active=String(active);
      if(!active){
        rangeEl.textContent='—';
        stateEl.textContent='已关闭';
        meter.style.setProperty('--base-deg','0deg');
        meter.style.setProperty('--high-deg','0deg');
      }else{
        const s=effectiveStrength(ch);
        const {lo,hi}=outputBounds(s);
        rangeEl.textContent=lo===hi?String(lo):lo+'–'+hi;
        stateEl.textContent=playing?'输出中':armed&&ready?(isAmbientActive(ch)?'常驻中':'已启用'):'已暂停';
        meter.style.setProperty('--base-deg',(lo/model.maxStrength*360).toFixed(1)+'deg');
        meter.style.setProperty('--high-deg',(hi/model.maxStrength*360).toFixed(1)+'deg');
      }
    }
  }

  function buttons(){
    updateMeters();
    const connected=(!!writer&&device?.gatt.connected===true)||remote?.connected===true;
    const outputReady=connected&&(!remote||remote.ready);
    const connecting=!connected&&!closing&&pairing;
    by('coyote-button-spinner').hidden=!connecting;
    by('coyote-connect-label').textContent=connecting?'连接中…':'连接蓝牙';
    status.dataset.linked=String(connected);
    pair.disabled=closing||connected||!!remote?.connected||pairing||!navigator.bluetooth;
    qrBtn.disabled=closing||!!device||pairing&&!remote;
    enable.disabled=!outputReady||armed||!ready||closing||!hasActiveChannel()||(!hasConditions()&&!hasActiveAmbient());
    test.disabled=!visible||document.hidden||!outputReady||closing||playing||!hasActiveChannel();
    stop.hidden=!connected&&!armed;
  }
  function entry(message){
    const line=document.createElement('li');
    line.textContent=new Date().toLocaleTimeString('zh-CN',{hour12:false})+' '+message;
    log.prepend(line);
    while(log.children.length>10)log.lastElementChild.remove();
  }
  function stopAmbientLoop(zero=true){
    ambientLoopToken++;
    ambientRunning=false;
    if(zero)setLiveStrength(0,0);
    if(remote){
      if(zero)remote.stopAmbient();
      else remote.stopOutput();
    }else if(zero&&writer&&device?.gatt.connected){
      limits[0]=0;limits[1]=0;
      void writePacket(writer,model.packet(null,0,0,true)).catch(()=>{});
    }
  }
  function makeAmbientConfig(){
    const build=ch=>{
      const active=isAmbientActive(ch);
      const s=effectiveStrength(ch);
      const w=effectiveWave(ch);
      return {
        enabled:active,
        strength:active?Math.max(0,Math.min(model.maxStrength,s.ambientStrength)):0,
        waveform:w.waveform
      };
    };
    return {A:build('A'),B:build('B')};
  }
  function syncAmbient(){
    const shouldRun=visible&&!document.hidden&&armed&&ready&&!playing&&!closing&&hasActiveAmbient()&&
      ((!!writer&&device?.gatt.connected===true)||remote?.ready===true);
    if(!shouldRun){
      if(ambientRunning)stopAmbientLoop(!playing);
      buttons();
      return;
    }
    const cur=makeAmbientConfig();
    const ambA=cur.A.enabled?cur.A.strength:0;
    const ambB=cur.B.enabled?cur.B.strength:0;
    if(remote){
      ambientRunning=true;
      setLiveStrength(remote.limits?Math.min(ambA,remote.limits[0]):ambA,remote.limits?Math.min(ambB,remote.limits[1]):ambB);
      remote.startAmbient(cur);
      buttons();
      return;
    }
    const token=++ambientLoopToken;
    ambientRunning=true;
    setLiveStrength(ambA,ambB);
    buttons();
    const target=writer;
    limits[0]=ambA;
    limits[1]=ambB;
    (async()=>{
      try{
        await deadline(writePacket(target,model.packet(cur,0,1,true)),1200,'常驻强度写入超时。');
        let frame=0;
        while(token===ambientLoopToken&&visible&&!document.hidden&&armed&&ready&&!playing&&!closing&&hasActiveAmbient()&&writer===target&&device?.gatt.connected){
          const started=performance.now();
          await deadline(writePacket(target,model.packet(cur,frame++)),400,'常驻波形写入超时。');
          await wait(Math.max(10,100-(performance.now()-started)));
        }
      }catch(error){
        if(token===ambientLoopToken){
          logConnection('常驻输出中断',error);
          ambientRunning=false;
          buttons();
        }
      }
    })();
  }
  function clearArm(message){
    armed=false;
    generation++;
    stopAmbientLoop(true);
    if(message)status.textContent=message;
    buttons();
  }
  async function disarm(message){
    const wasPlaying=playing;
    clearArm(message);
    attention?.(false);
    if(remote){
      remote.stopOutput();
    }else if(wasPlaying&&writer&&device?.gatt.connected){
      try{await deadline(writePacket(writer,model.packet(null,0,0,true)),300,'暂停归零写入超时。');}
      catch(error){logConnection('暂停归零未确认',error);}
    }
  }
  function unlock(){
    releaseLock?.();
    releaseLock=null;
  }
  function disconnectGatt(link){
    if(link)reconnectAfter=performance.now()+reconnectDelay;
    try{link?.gatt?.disconnect();}catch{}
  }
  function detachNotification(){
    notification?.removeEventListener('characteristicvaluechanged',onIntensity);
    notification=null;
  }
  async function close(message){
    if(closing)return;
    closing=true;
    clearArm(message);
    const link=device, target=writer, socket=remote;
    device=null;
    writer=null;
    remote=null;
    link?.removeEventListener('gattserverdisconnected',disconnectHandler);
    disconnectHandler=null;
    detachNotification();
    attention?.(false);
    try{
      if(socket)socket.close();
      if(target&&link?.gatt.connected){
        try{await deadline(writePacket(target,model.packet(null,0,0,true)),180,'断开前归零写入超时。');}
        catch(error){logConnection('断开前归零未确认',error);}
      }
    }finally{
      disconnectGatt(link);
      unlock();
      closing=false;
      setLiveStrength(0,0);
      if(link||socket)logConnection(message||'连接已释放');
      if(message)status.textContent=message;
      buttons();
    }
  }
  async function reserve(){
    if(!navigator.locks)throw Error('当前浏览器无法建立独占设备控制。');
    return new Promise(resolve=>{
      void navigator.locks.request('spider-coyote-device',{ifAvailable:true},lock=>{
        if(!lock){resolve(false);return;}
        return new Promise(release=>{releaseLock=release;resolve(true);});
      }).catch(()=>resolve(false));
    });
  }
  function onIntensity(event){
    const value=event.target.value;
    if(value.byteLength<4||value.getUint8(0)!==0xb1)return;
    const seq=value.getUint8(1), a=value.getUint8(2), b=value.getUint8(3);
    setLiveStrength(a,b);
    if(playing&&(a>limits[0]||b>limits[1])){void close('设备强度偏离本次设置，已停止并断开。');return;}
    if(seq===1&&attention)attention(a===limits[0]&&b===limits[1]);
  }
  function rollFromProfile(p,manual){
    const {lo,hi}=outputBounds(p);
    return manual?lo:lo+Math.floor(Math.random()*(hi-lo+1));
  }
  function formatStrengthSummary(sA,sB){
    const parts=[];
    if(sA>0)parts.push('A:'+sA);
    if(sB>0)parts.push('B:'+sB);
    return parts.join(' / ');
  }
  async function play(name,manual=false){
    if(!visible||document.hidden||closing||(!writer&&!remote?.ready)||playing||
      (!manual&&(!armed||!ready)))return;
    if(device&&!device.gatt.connected){void close('蓝牙已断开，请重新连接。');return;}
    if(!hasActiveChannel()){
      if(manual)entry('测试输出 · 未开启任何通道');
      return;
    }
    let strengthA=0, strengthB=0;
    if(syncStrength){
      const shared=rollFromProfile(profiles.AB,manual);
      strengthA=shared;
      strengthB=shared;
    }else{
      strengthA=profiles.A.enabled?rollFromProfile(profiles.A,manual):0;
      strengthB=profiles.B.enabled?rollFromProfile(profiles.B,manual):0;
    }
    if(!strengthA&&!strengthB){
      if(manual)entry('测试输出 · 已开启通道的基础强度为 0');
      return;
    }
    const waveA=effectiveWave('A'), waveB=effectiveWave('B');
    const frameCountA=strengthA>0?Math.max(1,Math.round(waveA.durationMs/100)):0;
    const frameCountB=strengthB>0?Math.max(1,Math.round(waveB.durationMs/100)):0;
    const totalFrames=Math.max(frameCountA,frameCountB);
    const totalDurationMs=totalFrames*100;
    const current={
      A:{enabled:strengthA>0,strength:strengthA,durationMs:waveA.durationMs,frameCount:frameCountA,waveform:waveA.waveform},
      B:{enabled:strengthB>0,strength:strengthB,durationMs:waveB.durationMs,frameCount:frameCountB,waveform:waveB.waveform}
    };
    const summary=formatStrengthSummary(strengthA,strengthB);
    stopAmbientLoop(false);
    playing=true;
    manualOutput=manual;
    const liveA=remote?.limits?Math.min(strengthA,remote.limits[0]):strengthA;
    const liveB=remote?.limits?Math.min(strengthB,remote.limits[1]):strengthB;
    setLiveStrength(liveA,liveB);
    buttons();
    const token=generation, target=writer;
    if(remote){
      try{
        await remote.play(current);
        if(generation===token)entry(name+' · App 输出完成（强度 '+summary+'）');
      }catch(error){
        if(generation===token)logConnection('App 输出异常',error);
      }finally{
        playing=false;
        manualOutput=false;
        if(armed&&hasActiveAmbient())syncAmbient();
        else{
          setLiveStrength(0,0);
          remote?.stopOutput();
        }
        buttons();
      }
      return;
    }
    limits[0]=current.A.enabled?current.A.strength:0;
    limits[1]=current.B.enabled?current.B.strength:0;
    const allowed=()=>visible&&!document.hidden&&(manual||armed&&ready)&&generation===token&&writer===target&&device?.gatt.connected;
    let operation='设置输出强度';
    let operationStart=performance.now();
    const write=(label,packet,ms)=>{
      operation=label;
      operationStart=performance.now();
      return deadline(writePacket(target,packet),ms,label+'写入超时。');
    };
    try{
      logConnection('开始蓝牙输出 · '+(supportsUnacknowledgedWrite(target)?'无响应写入':'带响应写入'));
      const acknowledged=new Promise(resolve=>{attention=resolve;});
      await write('设置输出强度',model.packet(current,0,1,true),1200);
      operation='等待设备确认强度';
      operationStart=performance.now();
      const ok=await deadline(acknowledged,900,'未收到设备强度通知。');
      attention=null;
      if(!allowed())return;
      if(!ok)throw Error('设备报告的强度与设置不一致。');
      const started=performance.now();
      for(let frame=0;frame<totalFrames;frame++){
        const elapsed=performance.now()-started;
        if(!allowed())return;
        if(elapsed>frame*100+25||elapsed>=totalDurationMs){
          operation='检查第 '+(frame+1)+' 帧时序';
          operationStart=started;
          throw Error('波形发送超过允许时序。');
        }
        await write('发送第 '+(frame+1)+' 帧波形',model.packet(current,frame),400);
        await wait(Math.max(0,started+(frame+1)*100-performance.now()));
      }
      if(allowed()){
        if(!(armed&&hasActiveAmbient())){
          await write('输出结束归零',model.packet(null,0,0,true),1200);
          logConnection('蓝牙输出完成 · 已发送归零');
        }
        entry(name+' · 输出完成（强度 '+summary+'）');
      }
    }catch(error){
      logConnection(operation+' · 失败（'+Math.round(performance.now()-operationStart)+' ms）',error);
      if(generation===token)void close(error.message||'蓝牙写入失败，已停止。');
    }finally{
      attention=null;
      playing=false;
      manualOutput=false;
      if(armed&&hasActiveAmbient())syncAmbient();
      else setLiveStrength(0,0);
      buttons();
    }
  }
  function pauseGame(){
    const wasReady=ready;
    ready=false;
    previous=null;
    wildCursor=null;
    stopAmbientLoop(true);
    if(armed&&playing&&!manualOutput)void disarm('游戏状态中断，已暂停输出（设备保持连接）。');
    else if(armed&&wasReady)status.textContent='等待游戏恢复，设备保持连接。';
    buttons();
  }

  async function poll(){
    if(!visible||reading)return;
    if(device&&writer&&!device.gatt.connected)void close('蓝牙已断开，请重新连接。');
    reading=true;
    let data;
    try{data=await send('mega-coyote-status');}
    catch{}
    finally{reading=false;}
    if(!visible)return;
    const now=performance.now();
    if((lastRead&&now-lastRead>3000)||!data||data.error||data.available===false||document.hidden)pauseGame();
    lastRead=now;
    if(!data||data.error||data.available===false||document.hidden){
      hunt.textContent='等待游戏状态恢复。';
      return;
    }
    if(armed&&!ready){
      status.textContent='游戏状态已恢复，联动已继续。';
      ready=true;
      syncAmbient();
    }else{
      ready=true;
    }
    buttons();
    const {snapshot,added,failed}=model.nextCapture(previous,data);
    previous=snapshot;
    const mega=snapshot?.mode==='mega';
    const failureLabel=mega?'Mega 石未集齐':'捕获失败';
    const raidProgress=mega?' · 普通'+(snapshot.normal?'已获得':'缺少')+' / 异色'+(snapshot.shiny?'已获得':'缺少'):'';
    const kind=mega?'mega':'legend';
    const listening=snapshot&&conditions[kind];
    hunt.textContent=!ready?'等待前台游戏页。':!hasActiveChannel()?'请至少开启 A 或 B 通道。':
      !hasConditions()?'请选择触发条件。':
      listening?'正在监听 '+(snapshot.name||'神兽或幻兽')+' · '+failureLabel+' '+snapshot.failures+' 次'+raidProgress:
      conditions.wild?'正在监听路边野怪捕捉。':'等待游戏进入已开启的挑战。';
    if(added&&listening){
      const name=snapshot.name||'神兽或幻兽';
      entry(name+' · '+failureLabel+(added>1?' '+added+' 次 · 补记':armed?'':' · 预览'));
      if(armed&&failed)void play(name);
    }
    if(ready&&Array.isArray(data.wildFailures)){
      const latest=data.wildFailures.at(-1)?.id??0;
      const fresh=wildCursor===null||latest<wildCursor?[]:data.wildFailures.filter(event=>event.id>wildCursor);
      wildCursor=latest;
      if(conditions.wild){
        for(const event of fresh)entry(event.name+' · 路边野怪捕捉失败'+(armed?'':' · 预览'));
        if(armed&&fresh.length===1)void play(fresh[0].name);
      }
    }else wildCursor=null;
  }

  pair.onclick=async()=>{
    if(pairing||closing||device||remote)return;
    pairing=true;
    status.textContent='等待选择蓝牙设备…';
    buttons();
    let chosen, token;
    let gatt;
    let stage='选择蓝牙设备', started=performance.now();
    try{
      logConnection('打开蓝牙选择器（Coyote 3 名称前缀 47）');
      chosen=await navigator.bluetooth.requestDevice({filters:[{namePrefix:'47'}],optionalServices:[service,batteryService]});
      logConnection('已选设备 · GATT '+(chosen.gatt?.connected?'已连接':'未连接'));
      if(!visible)return;
      if(!await reserve())throw Error('已有另一个控制台占用郊狼连接。');
      if(!visible){unlock();return;}
      device=chosen;
      token=generation;
      const selectedAt=performance.now();
      disconnectHandler=()=>{
        if(device!==chosen||generation!==token||chosen.gatt.connected)return;
        logConnection('浏览器报告 GATT 断开 · 阶段 '+stage+' · 选中设备后 '+Math.round(performance.now()-selectedAt)+' ms');
        if(writer)void close('蓝牙已断开，请重新连接。');
      };
      chosen.addEventListener('gattserverdisconnected',disconnectHandler);
      const key=chosen.id||chosen;
      stage='等待上一次蓝牙连接结束';
      const previousConnect=pendingConnects.get(key);
      if(previousConnect)await deadline(previousConnect.catch(()=>{}),handshakeTimeout,'浏览器尚未结束上一次连接。');
      const remaining=reconnectAfter-performance.now();
      if(remaining>0)await wait(remaining);

      function check(){
        if(!visible||device!==chosen||generation!==token)throw new DOMException('已取消蓝牙连接。','AbortError');
      }
      async function step(label,action){
        check();
        if(gatt&&!gatt.connected){
          stage=label+'前';
          started=performance.now();
          throw new DOMException('蓝牙设备已断开。','NetworkError');
        }
        stage=label;
        started=performance.now();
        status.textContent='正在'+label+'…';
        logConnection(label+' · 开始');
        try{
          const value=await deadline(action(),handshakeTimeout,label+'超时。');
          check();
          logConnection(label+' · 完成（'+Math.round(performance.now()-started)+' ms）');
          return value;
        }catch(error){
          logConnection(label+' · 失败（'+Math.round(performance.now()-started)+' ms）',error);
          throw error;
        }
      }

      gatt=chosen.gatt;
      if(gatt.connected)logConnection('复用 GATT 连接');
      else{
        gatt=null;
        gatt=await step('连接蓝牙设备',()=>{
          const connecting=chosen.gatt.connect().finally(()=>{
            if(pendingConnects.get(key)===connecting)pendingConnects.delete(key);
            if(chosen.gatt.connected&&(device!==chosen||generation!==token))disconnectGatt(chosen);
          });
          pendingConnects.set(key,connecting);
          return connecting;
        });
      }
      const io=await step('读取蓝牙服务',()=>gatt.getPrimaryService(service));
      const battery=await step('读取电池服务',()=>gatt.getPrimaryService(batteryService));
      notification=await step('读取通知通道',()=>io.getCharacteristic(notifyId));
      await step('开启设备通知',()=>notification.startNotifications());
      notification.addEventListener('characteristicvaluechanged',onIntensity);
      const batteryValue=await step('读取电量通道',()=>battery.getCharacteristic(batteryId));
      const charge=await step('读取设备电量',()=>batteryValue.readValue());
      const batteryLevel=charge.byteLength?charge.getUint8(0):null;
      const target=await step('读取控制通道',()=>io.getCharacteristic(writeId));
      logConnection('控制通道支持'+(supportsUnacknowledgedWrite(target)?'无响应写入':'带响应写入'));
      await step('初始化设备',()=>writePacket(target,model.packet(null,0,0,true)));
      if(!gatt.connected)throw Error('蓝牙链路已断开。');

      writer=target;
      stage='已连接';
      status.textContent='设备已连接'+(batteryLevel===null?'':' · 电量 '+batteryLevel+'%')+'。当前仍是预览模式。';
    }catch(error){
      if(error.name==='NotFoundError'&&stage==='选择蓝牙设备'){
        status.textContent='未选择设备，继续预览。';
      }else{
        logConnection('连接未完成 · '+stage,error);
        const seconds=((performance.now()-started)/1000).toFixed(1);
        const disconnected=!!gatt&&(!gatt.connected||/GATT Server is disconnected/i.test(error.message||''));
        const detail=disconnected?'，链路断开':error.name==='TimeoutError'?'，超时':'';
        const message=stage+'失败（'+seconds+' 秒'+detail+'）。'+error.message;
        if(chosen&&device===chosen&&generation===token)await close(message);
        else if(error.name!=='AbortError')status.textContent=message;
      }
    }finally{pairing=false;buttons();}
  };

  const qrDialog=by('coyote-qr-dialog'), qrWrap=by('coyote-qr-wrap'), qrCanvas=by('coyote-qr-canvas'), qrStatus=by('coyote-qr-status');
  function drawQr(text){
    const qr=window.qrcode(0,'M');
    qr.addData(text);
    qr.make();
    const size=qr.getModuleCount(), scale=4;
    qrCanvas.width=qrCanvas.height=(size+8)*scale;
    const ctx=qrCanvas.getContext('2d');
    ctx.fillStyle='#fff';
    ctx.fillRect(0,0,qrCanvas.width,qrCanvas.height);
    ctx.fillStyle='#000';
    for(let r=0;r<size;r++){
      for(let c=0;c<size;c++){
        if(qr.isDark(r,c))ctx.fillRect((c+4)*scale,(r+4)*scale,scale,scale);
      }
    }
    qrWrap.hidden=false;
  }
  async function connectQr(){
    if(closing||device||pairing)return;
    if(remote){
      remote.close();
      remote=null;
      unlock();
    }
    pairing=true;
    qrWrap.hidden=true;
    qrStatus.textContent='正在连接 DG-Lab 官方中转服务器…';
    logConnection('连接官方中转服务器 wss://ws.dungeon-lab.cn/');
    buttons();
    try{
      if(!await reserve())throw Error('已有另一个面板占用郊狼连接。');
      const link=window.SpiderCoyoteWS.open(update=>{
        if(remote!==link)return;
        if(update.status)qrStatus.textContent=update.status;
        if(update.session){
          drawQr(update.session.qrText);
          qrStatus.textContent='请使用手机 DG-Lab App 扫描上方二维码配对…';
          logConnection('官方中转二维码已生成');
        }
        if(update.current){
          setLiveStrength(update.current[0],update.current[1]);
        }
        if(update.connected===true){
          const lim=update.limits?`（上限 A:${update.limits[0]} / B:${update.limits[1]}）`:'';
          status.textContent=update.ready?'官方 App 已连接'+lim+'。当前仍是预览模式。':'官方 App 已扫码，正在同步设备强度上限…';
          qrStatus.textContent=status.textContent;
          if(update.ready){
            logConnection('官方 App 已就绪 '+lim);
            if(qrDialog.open)qrDialog.close();
          }
        }
        if(update.error){
          logConnection('官方 App 连接提示：'+update.error);
          qrStatus.textContent=update.error;
          if(!link.connected)status.textContent=update.error;
        }
        if(update.closed){
          remote=null;
          unlock();
          stopAmbientLoop(false);
          setLiveStrength(0,0);
          if(armed)clearArm('官方 App 连接已断开。');
          else status.textContent='官方 App 连接已断开。';
        }
        buttons();
      });
      remote=link;
    }catch(error){
      unlock();
      qrStatus.textContent=error.message;
      logConnection('官方 App 连接失败',error);
    }finally{
      pairing=false;
      buttons();
    }
  }
  qrBtn.onclick=()=>{
    if(!qrDialog.open)qrDialog.showModal();
    if(!remote)void connectQr();
  };
  by('coyote-qr-refresh').onclick=()=>void connectQr();
  by('coyote-qr-close').onclick=()=>{
    qrDialog.close();
    if(remote&&!remote.connected){
      remote.close();
      remote=null;
      unlock();
      buttons();
    }
  };

  test.onclick=()=>void play('测试输出',true);
  enable.onclick=()=>{
    if((!writer&&!remote?.ready)||!ready||closing||!hasActiveChannel()||(!hasConditions()&&!hasActiveAmbient()))return;
    previous=null;
    armed=true;
    status.textContent='本次联动已启用，请保持郊狼模块打开。';
    syncAmbient();
    buttons();
  };
  stop.onclick=()=>void close('已停止并断开。');
  window.addEventListener('pagehide',()=>{
    const link=device;
    void close();
    disconnectGatt(link);
    unlock();
  });
  document.addEventListener('visibilitychange',()=>{
    if(!visible)return;
    if(document.hidden){
      if(playing)void close('页面已隐藏，已停止输出并断开设备。');
      pauseGame();
    }else void poll();
  });
  window.addEventListener('focus',()=>{if(visible)void poll();});

  const limit=(value,min,max,fallback)=>{
    const number=Number(value);
    return Number.isFinite(number)?Math.min(max,Math.max(min,number)):fallback;
  };
  const rangeTextOf=p=>p.base+'–'+Math.min(model.maxStrength,p.base+p.random);
  const input=id=>by('coyote-'+id);
  const waves={
    rise:{frequency:40,levels:[0,10,20,10]},
    steady:{frequency:40,levels:[14]},
    interval:{frequency:40,levels:[16,16,0,0]}
  };

  function savePreferences(){
    const serialize=id=>{
      const p=profiles[id];
      return {
        enabled:p.enabled,
        base:p.base,
        random:p.random,
        ambientEnabled:p.ambientEnabled,
        ambientStrength:p.ambientStrength,
        durationMs:p.durationMs,
        waveform:cloneWave(p.waveform)
      };
    };
    void chrome.storage.local.set({
      [preferencesKey]:{
        version:3,
        syncStrength,
        syncWave,
        profiles:{A:serialize('A'),B:serialize('B'),AB:serialize('AB')}
      }
    }).catch(()=>{});
  }

  function refreshWavePreview(id){
    const k=chKey(id);
    const editor=by('behavior-'+k);
    const duration=input('duration-'+k);
    const line=input('wave-line-'+k);
    const waveButtons=[...document.querySelectorAll(`[data-coyote-wave-ch="${id}"]`)];
    try{
      const draft=model.parse(JSON.stringify({...JSON.parse(editor.value),channel:id,strength:0}));
      duration.value=String(draft.durationMs/1000);
      const {levels}=draft.waveform;
      const samples=Array.from({length:draft.durationMs/25+1},(_,i)=>levels[i%levels.length]);
      line.setAttribute('points',samples.map((level,i)=>[360*i/(samples.length-1),64-level/30*55].join(',')).join(' '));
      for(const button of waveButtons){
        button.setAttribute('aria-pressed',String(JSON.stringify(waves[button.dataset.coyoteWave])===JSON.stringify(draft.waveform)));
      }
    }catch{
      line.removeAttribute('points');
      for(const button of waveButtons)button.setAttribute('aria-pressed','false');
    }
  }
  function showWaveDraft(id,{durationMs,waveform}){
    const k=chKey(id);
    by('behavior-'+k).value=JSON.stringify({durationSeconds:durationMs/1000,waveform},null,2);
    refreshWavePreview(id);
  }
  function applyWave(id,draft,pauseMessage){
    profiles[id].durationMs=draft.durationMs;
    profiles[id].waveform=cloneWave(draft.waveform);
    showWaveDraft(id,draft);
    savePreferences();
    if(playing){
      void disarm(pauseMessage||'波形已更新，已暂停输出（设备保持连接，可重新启用输出）。');
    }else if(armed&&hasActiveAmbient()){
      syncAmbient();
    }
  }

  for(const id of PROFILES){
    const k=chKey(id);
    const duration=input('duration-'+k);
    const editor=by('behavior-'+k);
    for(let seconds=1;seconds<=10;seconds++)duration.add(new Option(seconds+' 秒',String(seconds)));
    for(const button of document.querySelectorAll(`[data-coyote-wave-ch="${id}"]`)){
      button.onclick=()=>{
        const next={durationMs:Number(duration.value)*1000||profiles[id].durationMs,waveform:cloneWave(waves[button.dataset.coyoteWave])};
        applyWave(id,next);
      };
    }
    duration.onchange=()=>{
      const ms=Number(duration.value)*1000||profiles[id].durationMs;
      let wf=profiles[id].waveform;
      try{
        const parsed=model.parse(JSON.stringify({...JSON.parse(editor.value),channel:id,strength:0}));
        wf=parsed.waveform;
      }catch{}
      applyWave(id,{durationMs:ms,waveform:cloneWave(wf)});
    };
    editor.oninput=()=>refreshWavePreview(id);
    input('import-wave-'+k).onclick=()=>input('wave-file-'+k).click();
    input('wave-file-'+k).onchange=async event=>{
      const file=event.target.files?.[0];
      event.target.value='';
      if(!file)return;
      try{
        if(file.size>65536)throw Error('波形 JSON 文件过大。');
        const data=JSON.parse(await file.text());
        const draft=model.parse(JSON.stringify({
          channel:id,
          strength:0,
          durationSeconds:data.durationSeconds,
          durationMs:data.durationMs??(Number(duration.value)*1000||profiles[id].durationMs),
          waveform:data.waveform??data
        }));
        showWaveDraft(id,draft);
        if(!armed)status.textContent=(id==='AB'?'AB 同步':id+' 通道')+'已导入波形，请点击「保存波形」。';
      }catch(error){status.textContent=error.message;}
    };
    by('save-config-'+k).onclick=async()=>{
      try{
        const raw=JSON.parse(editor.value);
        const next=model.parse(JSON.stringify({...raw,channel:id,strength:0}));
        applyWave(id,next,'波形已保存，已暂停输出（设备保持连接，可重新启用输出）。');
        const label=id==='AB'?'AB 同步波形已保存':id+' 通道波形已保存';
        if(!device&&!remote)status.textContent=label+'。当前为预览模式。';
        else if(!armed)status.textContent=label+'，设备保持连接。';
      }catch(error){status.textContent=error.message;}
    };
  }

  function renderStrengthControls(id){
    const k=chKey(id);
    const p=profiles[id];
    const incHigh=Math.min(model.maxStrength,p.base+p.random);
    const {amb,lo,hi}=outputBounds(p);
    const span=model.maxStrength-1;
    input('strength-track-'+k).style.setProperty('--lo',(p.base-1)/span*100+'%');
    input('strength-track-'+k).style.setProperty('--hi',(incHigh-1)/span*100+'%');
    input('strength-low-'+k).value=p.base;
    input('strength-high-'+k).value=incHigh;
    input('base-'+k).value=p.base;
    input('random-'+k).value=p.random;
    const incText=p.base===incHigh?'+'+p.base:'+'+p.base+'–+'+incHigh;
    const outText=lo===hi?String(lo):lo+'–'+hi;
    input('strength-hint-'+k).textContent=p.ambientEnabled
      ?'常驻 '+amb+' + 惩罚增量 '+incText+' → 实际输出 '+outText+'（上限 '+model.maxStrength+'）。'
      :'触发惩罚增量 '+incText+'（实际输出 '+outText+'）。';

    input('ambient-'+k).setAttribute('aria-pressed',String(p.ambientEnabled));
    input('ambient-'+k).textContent=p.ambientEnabled?'已开启':'已关闭';
    input('ambient-range-'+k).value=p.ambientStrength;
    input('ambient-strength-'+k).value=p.ambientStrength;
    input('ambient-range-'+k).disabled=!p.ambientEnabled;
    input('ambient-strength-'+k).disabled=!p.ambientEnabled;
  }

  function display(){
    input('sync-strength').setAttribute('aria-pressed',String(syncStrength));
    input('sync-strength').textContent=syncStrength?'已开启':'已关闭';
    input('strength-ab-card').hidden=!syncStrength;
    input('strength-split').hidden=syncStrength;

    input('sync-wave').setAttribute('aria-pressed',String(syncWave));
    input('sync-wave').textContent=syncWave?'已开启':'已关闭';
    input('wave-ab-card').hidden=!syncWave;
    input('wave-split').hidden=syncWave;

    for(const id of PROFILES)renderStrengthControls(id);

    for(const ch of CHANNELS){
      const k=chKey(ch);
      const splitEnabled=profiles[ch].enabled;
      const waveActive=isChannelActive(ch);
      const strengthCard=input('strength-split').querySelector(`.coyote-channel-card[data-coyote-ch="${ch}"]`);
      if(strengthCard)strengthCard.dataset.enabled=String(splitEnabled);
      input('en-'+k).setAttribute('aria-pressed',String(splitEnabled));
      input('en-'+k).textContent=splitEnabled?'已开启':'已关闭';
      input('off-'+k).hidden=splitEnabled;
      input('body-'+k).hidden=!splitEnabled;

      const waveCard=input('wave-split').querySelector(`.coyote-channel-card[data-coyote-ch="${ch}"]`);
      if(waveCard)waveCard.dataset.enabled=String(waveActive);
      input('wave-en-'+k).setAttribute('aria-pressed',String(waveActive));
      input('wave-en-'+k).textContent=syncStrength?'同步中':waveActive?'已开启':'已关闭';
      input('wave-en-'+k).disabled=syncStrength;
      input('wave-off-'+k).hidden=waveActive;
      input('wave-body-'+k).hidden=!waveActive;
    }
    buttons();
  }

  function changeStrength(id,field,value,save=true){
    const p=profiles[id];
    if(field==='base')p.base=Math.round(limit(value,1,model.maxStrength,5));
    if(field==='random')p.random=Math.round(limit(value,0,model.maxStrength,5));
    if(field==='strength-low'){
      const max=Math.min(model.maxStrength,p.base+p.random);
      p.base=Math.round(limit(value,1,max,p.base));
      p.random=max-p.base;
    }
    if(field==='strength-high'){
      p.random=Math.round(limit(value,p.base,model.maxStrength,p.base))-p.base;
    }
    if(field==='ambient')p.ambientEnabled=!p.ambientEnabled;
    if(field==='ambient-range'||field==='ambient-strength'){
      p.ambientStrength=Math.round(limit(value,0,model.maxStrength,3));
    }
    if(field==='ambient'||field==='ambient-range'||field==='ambient-strength'){
      if(armed&&!playing)syncAmbient();
    }else if(armed||playing){
      void disarm('配置已变更，已暂停输出（设备保持连接，可重新启用输出）。');
    }
    if(save)savePreferences();
    display();
  }

  function toggleChannel(ch){
    if(syncStrength)return;
    profiles[ch].enabled=!profiles[ch].enabled;
    if(!hasActiveChannel()&&(armed||playing)){
      void disarm('已关闭全部通道，已暂停输出（设备保持连接）。');
    }else if(playing){
      void disarm('通道开关已变更，已暂停输出（设备保持连接，可重新启用输出）。');
    }else if(armed){
      syncAmbient();
    }
    savePreferences();
    display();
  }

  input('sync-strength').onclick=()=>{
    syncStrength=!syncStrength;
    if(!hasActiveChannel()&&(armed||playing)){
      void disarm('已关闭全部通道，已暂停输出（设备保持连接）。');
    }else if(playing){
      void disarm('同步模式已切换，已暂停输出（设备保持连接，可重新启用输出）。');
    }else if(armed){
      syncAmbient();
    }
    savePreferences();
    display();
  };
  input('sync-wave').onclick=()=>{
    syncWave=!syncWave;
    if(playing){
      void disarm('波形同步模式已切换，已暂停输出（设备保持连接，可重新启用输出）。');
    }else if(armed&&hasActiveAmbient()){
      syncAmbient();
    }
    savePreferences();
    display();
  };

  function dragRange(id){
    const k=chKey(id);
    const lowEl=input('strength-low-'+k);
    const highEl=input('strength-high-'+k);
    const track=lowEl.parentElement;
    const min=Number(lowEl.min), max=Number(highEl.max);
    let drag;
    function move(event){
      if(drag?.pointer!==event.pointerId)return;
      const rect=track.getBoundingClientRect();
      const value=Math.round(limit(min+(max-min)*(event.clientX-rect.left-6)/Math.max(1,rect.width-12),min,max,min));
      const field=value<=drag.mid?'strength-low':'strength-high';
      drag.field??=field;
      const bounded=drag.field==='strength-low'?Math.min(value,drag.high):Math.max(value,drag.low);
      if(drag.value!==bounded){
        drag.value=bounded;
        changeStrength(id,drag.field,bounded,false);
      }
    }
    track.onpointerdown=event=>{
      if(event.button!==0||drag)return;
      event.preventDefault();
      const a=Number(lowEl.value), b=Number(highEl.value);
      drag={pointer:event.pointerId,low:a,high:b,mid:(a+b)/2};
      track.setPointerCapture(event.pointerId);
      if(a!==b)move(event);
    };
    track.onpointermove=move;
    track.onpointerup=move;
    track.onlostpointercapture=event=>{
      if(drag?.pointer!==event.pointerId)return;
      if(drag.field)savePreferences();
      drag=null;
    };
  }

  for(const ch of CHANNELS){
    const k=chKey(ch);
    input('en-'+k).onclick=()=>toggleChannel(ch);
    input('wave-en-'+k).onclick=()=>toggleChannel(ch);
  }
  for(const id of PROFILES){
    const k=chKey(id);
    input('ambient-'+k).onclick=()=>changeStrength(id,'ambient');
    for(const field of ['base','random','strength-low','strength-high','ambient-range','ambient-strength']){
      const el=input(field+'-'+k);
      el.onchange=()=>changeStrength(id,field,el.value,true);
    }
    const ambRange=input('ambient-range-'+k);
    ambRange.oninput=()=>changeStrength(id,'ambient-range',ambRange.value,false);
    dragRange(id);
  }

  for(const button of document.querySelectorAll('[data-coyote-tab]')){
    button.onclick=()=>{
      for(const other of document.querySelectorAll('[data-coyote-tab]'))other.setAttribute('aria-pressed',String(other===button));
      for(const pane of document.querySelectorAll('[data-coyote-pane]'))pane.hidden=pane.dataset.coyotePane!==button.dataset.coyoteTab;
    };
  }
  for(const control of conditionSwitches){
    control.onchange=()=>{
      const kind=control.dataset.coyoteCondition;
      conditions[kind]=control.checked;
      if(kind==='wild')wildCursor=null;
      if(!control.checked&&(playing||armed&&!hasConditions()&&!hasActiveAmbient()))void disarm('触发条件已关闭，已暂停输出（设备保持连接）。');
      void chrome.storage.local.set({[conditionKey]:{...conditions}}).catch(()=>{});
      buttons();
    };
  }

  function loadProfileData(id,raw,fallbackWave,defaultEnabled){
    const p=profiles[id];
    p.enabled=typeof raw?.enabled==='boolean'?raw.enabled:defaultEnabled;
    p.base=Math.round(limit(raw?.base,1,model.maxStrength,5));
    p.random=Math.round(limit(raw?.random,0,model.maxStrength,5));
    p.ambientEnabled=raw?.ambientEnabled===true;
    p.ambientStrength=Math.round(limit(raw?.ambientStrength,0,model.maxStrength,3));
    try{
      const parsed=model.parse(JSON.stringify({
        channel:id,
        strength:0,
        durationMs:raw?.durationMs??fallbackWave.durationMs,
        waveform:raw?.waveform??fallbackWave.waveform
      }));
      p.durationMs=parsed.durationMs;
      p.waveform=cloneWave(parsed.waveform);
    }catch{
      p.durationMs=fallbackWave.durationMs;
      p.waveform=cloneWave(fallbackWave.waveform);
    }
  }

  void chrome.storage.local.get([setting,preferencesKey,conditionKey]).then(data=>{
    for(const control of conditionSwitches){
      const kind=control.dataset.coyoteCondition;
      const saved=data[conditionKey]?.[kind];
      if(typeof saved==='boolean')conditions[kind]=saved;
      control.checked=conditions[kind];
    }
    let legacyWave=model.defaultScript;
    try{if(data[setting])legacyWave=model.parse(JSON.stringify(data[setting]));}catch{}
    const saved=data[preferencesKey];
    if(saved?.version===3&&saved.profiles?.A&&saved.profiles?.B&&saved.profiles?.AB){
      syncStrength=saved.syncStrength===true;
      syncWave=saved.syncWave===true;
      loadProfileData('A',saved.profiles.A,legacyWave,false);
      loadProfileData('B',saved.profiles.B,legacyWave,false);
      loadProfileData('AB',saved.profiles.AB,legacyWave,true);
    }else if(saved?.version===2&&saved.channels?.A&&saved.channels?.B){
      syncStrength=saved.syncStrength===true;
      syncWave=saved.syncWave===true;
      loadProfileData('A',saved.channels.A,legacyWave,false);
      loadProfileData('B',saved.channels.B,legacyWave,false);
      loadProfileData('AB',saved.channels.A,legacyWave,true);
    }else{
      loadProfileData('A',{},legacyWave,false);
      loadProfileData('B',{},legacyWave,false);
      loadProfileData('AB',{},legacyWave,true);
    }
    for(const id of PROFILES)showWaveDraft(id,{durationMs:profiles[id].durationMs,waveform:profiles[id].waveform});
    display();
  }).catch(()=>{
    for(const id of PROFILES)showWaveDraft(id,{durationMs:profiles[id].durationMs,waveform:profiles[id].waveform});
    display();
  });

  if(!navigator.bluetooth)status.textContent='当前浏览器不提供蓝牙功能，可以使用预览模式。';
  for(const id of PROFILES)showWaveDraft(id,{durationMs:profiles[id].durationMs,waveform:profiles[id].waveform});
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local'&&changes.spiderStopAllTasksAt?.newValue&&(device||remote||armed)){
      void close('已全任务中止');
    }
  });
  display();
  setInterval(()=>{if(visible)void poll();},800);
  return {setVisible(value){
    if(visible===value)return;
    visible=value;
    previous=null;
    lastRead=0;
    wildCursor=null;
    if(value)void poll();
    else{
      ready=false;
      if(qrDialog.open)qrDialog.close();
      if(device||remote||armed)void close('郊狼模块已收起，输出已停止。');
    }
  }};
  }
  window.SpiderCoyoteControl={setup};
})();
