/* 同队、同洞和同一目标下比较出发层。分数始终是单趟的原始评价，耗时只参与长途候选的二次选择。 */
((root)=>{
  'use strict';
  function normalize(config){
    const mode=['off','suggest','adjust'].includes(config?.mode)?config.mode:'suggest';
    const hours=[4,5,6,7,8].includes(+config?.hours)?+config.hours:5;
    return {mode,hours};
  }
  function choose(sorted,config){
    const {mode,hours}=normalize(config),first=sorted?.[0],same={index:0,option:null};
    if(!first||mode==='off'||!(first.score>0)||!Number.isFinite(first.ms)||first.ms<hours*3600000)return same;
    const eligible=sorted.map((v,i)=>({...v,i})).filter(z=>z.i>0&&z.score>=first.score*.97&&z.score<=first.score&&z.ms>0&&first.ms-z.ms>=1800000&&z.pass>=.8);
    eligible.sort((a,b)=>b.score-a.score||a.ms-b.ms||a.from-b.from);
    const alt=eligible[0];
    if(!alt)return same;
    return {index:mode==='adjust'?alt.i:0,option:{original:first.from,from:alt.from,originalMs:first.ms,ms:alt.ms,saved:first.ms-alt.ms,
      originalScore:first.score,score:alt.score,loss:100*(first.score-alt.score)/first.score,applied:mode==='adjust'}};
  }
  const counts=Object.freeze([12,24,48,96,192,512]);
  const count=(n,fallback=24)=>counts.includes(+n)?+n:fallback;
  root.PCCTripTime=Object.freeze({normalize,choose,counts,count});
})(globalThis);
