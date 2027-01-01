// 排班的设置存在哪里、怎么换算成计算条件。面板和全自动共用，两边算出来的条件才会一样
(() => {
  'use strict';
  const keys={
    deep:{slots:'mineDeepMode',ten:'mineTenDeepMode'},
    lend:{slots:'mineLendSlotsEnabled',ten:'mineLendTenEnabled'},
    capOn:{slots:'mineXrayCapSlotsEnabled',ten:'mineXrayCapTenEnabled'},
    cap:{slots:'mineXrayCapSlots',ten:'mineXrayCapTen'},
    from:{slots:'mineFromSlots',ten:'mineFromTen'},
    pace:{slots:'minePaceSlots',ten:'minePaceTen'},
    want:{slots:'mineWantSlots',ten:'mineWantTen'},
    hours:'minePaceHours',core:'spiderMineCorePctV2',bans:'mineTempBans',
    excluded:'mineManualExcludedUids',reserved:'mineManualReservedTeam',auto:'spiderMineAuto',useTeam:'spiderMineUseTeam',
  };
  const all=Object.values(keys).flatMap(key=>typeof key==='string'?[key]:Object.values(key));
  const defaultCap=430, defaultHours=8;
  const deepModes={slots:['auto','allow','exclude'],ten:['fill','auto','allow','exclude']};
  const paces={slots:['best','fast'],ten:['best','fast','limit']};
  const parseCap=value=>{
    const text=String(value??'').trim(), depth=Number(text);
    return /^\d+$/.test(text)&&Number.isSafeInteger(depth)&&depth>0?depth:null;
  };
  const parseHours=value=>{
    const hours=Number(value);
    return value!==''&&Number.isFinite(hours)&&hours>=1&&hours<=24?Math.round(hours*2)/2:null;
  };
  // 想要的奖励，按重要程度排；空着就是照旧以至尊、传说为先
  const wantMax=3;
  const wantsOf=value=>(Array.isArray(value)?value:[]).filter((key,i,list)=>typeof key==='string'&&/^[a-z]+(:[a-z0-9-]+)?$/.test(key)&&!/(^|-)berry$/.test(key)&&list.indexOf(key)===i).slice(0,wantMax);
  // 不参与排班的精灵：单独点亮保留的，加上「保留配队」里的
  const reservedUids=value=>(Array.isArray(value)?value:value?[value]:[]).flatMap(team=>team?.uids||[]);
  const keptUids=data=>[...new Set([...(Array.isArray(data[keys.excluded])?data[keys.excluded]:[]),...reservedUids(data[keys.reserved])]
    .filter(uid=>typeof uid==='string'&&uid))];
  function scopeOf(data,mode){
    const ten=mode==='ten', pick=(key,list,fallback)=>list.includes(data[key[mode]])?data[key[mode]]:fallback;
    const deepMode=pick(keys.deep,deepModes[mode],ten?'fill':'exclude'), capDepth=data[keys.capOn[mode]]===true;
    return {
      ten,deepMode,excludeDeep:deepMode==='exclude',from:pick(keys.from,[100,150],0),pace:pick(keys.pace,paces[mode],'best'),
      hours:parseHours(data[keys.hours])??defaultHours,corePct:window.SpiderMineCores.value(data[keys.core]),
      scanDepth:capDepth?parseCap(data[keys.cap[mode]])??defaultCap:defaultCap,capDepth,lend:data[keys.lend[mode]]===true,
      bans:data[keys.bans]!==false,
      want:wantsOf(data[keys.want[mode]]),excludedUids:keptUids(data),skipTeam:ten&&data[keys.auto]?.on===true&&data[keys.useTeam]===false,useTeam:ten&&data[keys.auto]?.on===true&&data[keys.useTeam]!==false,
    };
  }
  window.SpiderMineSettings={keys,all,scopeOf,parseCap,parseHours,reservedUids,wantsOf,wantMax,defaultCap,defaultHours};
})();
