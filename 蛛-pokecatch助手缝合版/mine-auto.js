// 地下通道全自动的开关。设置存在插件里，每次载入游戏页都交给 mine-engine.js 去做；不需要打开面板
(() => {
  'use strict';
  if(location.origin!=='https://pokecatch-online.app')return;
  const {keys,all,scopeOf}=window.SpiderMineSettings, KEY=keys.auto, STOP='spiderStopAllTasksAt';
  let prefs={}, state={}, paused=false, wait='正在核对日常和传说团体战';
  const isOn=()=>prefs[KEY]?.on===true;
  const tell=()=>window.postMessage({type:'spz-ch:auto',on:isOn()&&!paused,account:prefs[KEY]?.account||'',wait,scope:scopeOf(prefs,'ten')},location.origin);
  function save(patch){
    prefs[KEY]={...prefs[KEY],...patch};
    try{void chrome.storage.local.set({[KEY]:prefs[KEY]}).catch(()=>{});}catch{}
  }
  const log=text=>globalThis.SpiderLog?.note('mineAuto',text);
  chrome.storage.local.get(all).then(data=>{prefs=data;if(isOn())tell();}).catch(()=>{});
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='local')return;
    if(changes[STOP]?.newValue&&isOn()){
      save({on:false,reason:'已全部停止'});
      return tell();
    }
    const changed=all.filter(key=>changes[key]);
    if(!changed.length)return;
    const was=isOn();
    for(const key of changed)prefs[key]=changes[key].newValue;
    if(was!==isOn()){paused=false;log(isOn()?'打开':'关闭');}
    if(was||isOn())tell();
  });
  window.addEventListener('message',event=>{
    if(event.source!==window||event.origin!==location.origin||event.data?.type!=='spz-ch:auto-state')return;
    const {type,log:line,reason,...next}=event.data;
    state=next;
    if(line)log(line);
    if(reason)save({on:false,reason});
    else if(isOn()&&next.on&&next.account&&next.account!==prefs[KEY].account)save({account:next.account});
  });
  // 队员派走后谁来补、回来换回了谁，记进日志
  window.addEventListener('message',event=>{
    if(event.source!==window||event.origin!==location.origin||event.data?.type!=='spz-ch:mine-fill')return;
    const {subs=[],home=[]}=event.data;
    if(subs.length)log('补位：'+subs.map(([out,into])=>out+'去挖矿，'+into+'顶上').join('；'));
    if(home.length)log('回来了：'+home.map(([name,sub])=>name+'换回原位，'+sub+'退下').join('；'));
  });
  // 今天的糖果工厂和方块首领要先打时，让它等一等
  const look=()=>{const next=globalThis.SpiderTasks?.mineWait?.()??'正在核对日常和传说团体战';if(next===wait)return;if(!wait!==!next)log(next||'日常打完了，接着派');wait=next;if(isOn())tell();};
  setInterval(()=>{if(isOn())look();},3000);
  // 总览用。它不占用战斗，可以和别的任务同时跑
  (window.SpiderTaskHooks||={}).mine={
    name:'地下通道自动派出',background:true,
    state:()=>({on:isOn(),done:isOn()&&state.done===true,note:isOn()?state.note||'正在启动…':prefs[KEY]?.reason?'已停下：'+prefs[KEY].reason:'替您领取、派出、重排，每天接着跑'}),
    set(on){paused=false;look();save(on?{on:true,account:'',reason:''}:{on:false,reason:''});log(on?'打开':'关闭');tell();return '';},
  };
  // 今天剩下的趟次要用的精灵，别的模块自动配队时请避开
  window.SpiderMineReservedUids=()=>isOn()?[...state.uids||[]]:[];
})();
