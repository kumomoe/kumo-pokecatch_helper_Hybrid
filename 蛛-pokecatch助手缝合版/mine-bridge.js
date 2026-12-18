(() => {
  'use strict';
  const pending=new Map();
  const ops=new Set(['apply-preset','raid-shinies','pokeblock','elite-box','elite-apply','elite-restore-bans','elite-leave-catch','elite-start-battle','elite-battle-state','spiky-pichu','coyote-status','candy-state','candy-feed','candy-stop','ban-list','ban-open','ban-clear-all','ban-stun-spore','craft-rank-check','eat-berry','zone-enter']);

  const BUNDLE_RE=/\/bundle\/(app\.[0-9a-f]+\.js)(?:[?#]|$)/;
  const LANG_RE=/\/bundle\/(lang-zh-Hans\.[0-9a-f]+\.js)(?:[?#]|$)/;
  const returnTimeKey = 'spiderMineReturnEta';
  const sendReturnSetting = enabled => {
    window.postMessage({ type: 'pc-ch:eta-setting', enabled: enabled === true }, location.origin);
  };
  if (location.hostname === 'pokecatch-online.app') {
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

  window.addEventListener('message',event=>{
    if(event.source!==window||event.origin!==location.origin||event.data?.type!=='pc-ch:d')return;
    pending.get(event.data.id)?.(event.data.data);
  });

  window.MegaMineRequest=(request,compatible)=>{
    if(request.type==='mega-mine-pcc-info'){
      let saveJson='';
      try{saveJson=localStorage.getItem('gachamon-save-v1')||'';}catch{}
      return {ok:true,origin:location.origin,appUrl:activeBundleUrl(),langUrl:activeLangUrl(),saveJson};
    }
    const localRead=['mega-raid-shinies','mega-pokeblock','mega-elite-box','mega-elite-apply','mega-elite-restore-bans','mega-elite-leave-catch','mega-elite-start-battle','mega-elite-battle-state','mega-spiky-pichu','mega-coyote-status','mega-candy-state','mega-candy-feed','mega-candy-stop','mega-ban-list','mega-ban-open','mega-ban-clear-all','mega-ban-stun-spore','mega-craft-rank-check','mega-eat-berry','mega-zone-enter'].includes(request.type);
    const op=request.type.slice(localRead?'mega-'.length:'mega-mine-'.length);
    if(!ops.has(op)||!compatible||location.hostname!=='pokecatch-online.app'){
      return {error:localRead?'请打开已适配的游戏官网。':'请在已适配的游戏官网中打开地下通道。'};
    }
    return new Promise(resolve=>{
      const id=crypto.randomUUID();
      function settle(data){clearTimeout(timeout);pending.delete(id);resolve(data);}
      const timeout=setTimeout(()=>settle({error:localRead?'暂未读到游戏数据。':'未能连接地下通道，请刷新游戏页。'}),op==='candy-feed'?60000:1400);
      pending.set(id,settle);
      window.postMessage({type:'pc-ch:r',id,op,bay:request.bay,options:request.options},location.origin);
    });
  };
})();
