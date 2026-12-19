/* Pure prediction: never calls tryCapture, makeMon, receive or random. */
(() => {
  if (globalThis.PCTCapture) return;
  const fixed=(s,k,i)=>PCSP.fixed(s,'wildcatch',k,i);
  function mult(data,reg) {
    const b=data.save.buffs?.capture;
    if (!b || b.until<=data.live.now || (b.side==='from' && data.save.link?.to===reg)) return 1;
    return data.capture.berries[b.key]?.mult || 1;
  }
  function predict(data,id,k,reg,forcedMult) {
    const meta=data?.capture, mon=meta?.species?.[id];
    if (!mon || !Number.isSafeInteger(k) || k<0) return {status:'unknown',label:'捕获数据尚未就绪'};
    const m=forcedMult ?? mult(data,reg), cfg=meta.config;
    const prob=Math.min(cfg.max*m,(mon.legend ? cfg.legendary/255 : mon.rate*cfg.bonus/255)*m);
    if (!Number.isFinite(prob) || prob<0) return {status:'unknown',label:'捕获规则无法识别'};
    const rolls=Array.from({length:4},(_,i)=>fixed(data.save,k,i)), threshold=prob**.25;
    const passes=rolls.every(x=>x<threshold), need=Math.max(...rolls)**4;
    const duplicate=!!meta.duplicates?.[reg]?.[id];
    if(meta.duplicates?.[reg]?.[id]===undefined)return {id,k,reg,prob,mult:m,rolls,passes,required:need,status:'unknown',label:'捕获校验数据未齐，请刷新助手重试'};
    let status=passes?'success':'fail', label=passes?'预计能捕获':'预计捕获失败';
    if (duplicate && meta.auto?.on) {status='duplicate';label='按重复精灵结算';}
    else if (!meta.auto?.on || meta.eligible?.[reg]?.[id]===false) {status='settings';label='需开启自动捕获并勾选闪光';}
    else if (meta.room===false) {status='full';label='仓库已满，无法自动捕获';}
    return {id,k,reg,prob,mult:m,rolls,passes,required:need,shakes:Math.min(3,rolls.findIndex(x=>x>=threshold)<0?4:rolls.findIndex(x=>x>=threshold)),status,label,duplicate};
  }
  function plan(data,p) {
    const reg=PCSP.D.chapters[p.ch].region;
    return (p.forms||[]).map(f=>({id:f.id,name:f.name,targetChance:f.p,current:predict(data,f.id,p.k,reg),razz:predict(data,f.id,p.k,reg,1.25),golden:predict(data,f.id,p.k,reg,1.5)}));
  }
  globalThis.PCTCapture={mult,predict,plan};
})();
