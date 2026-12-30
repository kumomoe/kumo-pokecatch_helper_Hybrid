// 地下通道的「计算核心」。没选过时：电脑用一半；手机和小平板内存少，只开 2 个线程（记作 0，即「自动」）。选过的一直记着。
// 电脑放大显示后屏幕尺寸也会很小，所以要同时是触屏才算手机。苹果平板屏幕再大，网页能用的内存也少，而且读不到内存大小，一并按手机算
(() => {
  'use strict';
  const choices=[25,50,75,100];
  const cores=()=>Math.max(1,Number(navigator.hardwareConcurrency)||4);
  const matches=query=>{try{return matchMedia(query).matches;}catch{return false;}};
  const side=Math.min(Number(screen?.width)||Infinity,Number(screen?.height)||Infinity);
  const phone=side<=900&&(matches('(pointer:coarse)')||matches('(any-pointer:coarse)')&&Number(navigator.deviceMemory)<=4)
    ||matches('(pointer:coarse)')&&!('deviceMemory' in navigator);
  const value=saved=>choices.includes(Number(saved))?Number(saved):phone?0:50;
  const threads=pct=>Number(pct)===0?Math.max(1,Math.min(2,cores()-1)):Math.max(1,Math.min(cores()-1,Math.round(cores()*pct/100)));
  // 手机上多一个「自动」可选
  function addAuto(select){
    if(phone)select.prepend(new Option('自动（'+threads(0)+' 线程）','0'));
  }
  // 1.0.12 起所有人重新从默认值开始，换了个名字存；旧的不再用
  const KEY='spiderMineCorePctV2';
  try{void chrome.storage?.local?.remove?.('spiderMineComputeCorePct')?.catch?.(()=>{});}catch{}
  window.SpiderMineCores={choices,value,threads,addAuto,phone,KEY};
})();
