/* 地下通道：多次期望模式复用全起点评估，独立的自选模拟仍使用默认晶洞权重。 */
(function(P) {
  'use strict';
  const {ui,store}=P, {esc,span}=P.util;
  const tiers=globalThis.PCCTripTime.counts;
  const count=()=>globalThis.PCCTripTime.count(store.get('floorReps'),192);
  const target=()=>Math.min(P.data.under.floors,Math.max(1,Math.floor(+store.get('floorTarget')||200)));
  function mode(){
    const preferred=store.get('floorMode','auto');
    if(preferred==='mean')return true;
    if(preferred==='local'||P.data.solo)return false;
    try{return !!localStorage.getItem('pokecatch-cloud-user')}catch(e){return true}
  }
  const timeRule=()=>globalThis.PCCTripTime.normalize(store.get('tripTime48',{}));
  const timeNote=(v,applied=false)=>!v?'':'<div class="guide-tip long48">'+
    (applied?'已按长途设置调整':'长途备选')+' · 第 '+v.original+' 层 → <b>'+v.from+' 层</b><br>'+
    esc(span(v.originalMs))+' → '+esc(span(v.ms))+'，预计省 '+esc(span(v.saved))+'，每趟分少 '+v.loss.toFixed(1)+'%。</div>';
  function timingControls(dis){
    const v=timeRule();
    return '<div class="line long48"><span>时间成本</span><select data-fr="timeMode" aria-label="是否考虑时间"'+dis+'>'+
      [['suggest','常驻挂机 · 长途只提示'],['off','只看收益'],['adjust','长途允许换起点']].map(([key,label])=>'<option value="'+key+'"'+(key===v.mode?' selected':'')+'>'+label+'</option>').join('')+'</select></div>'+
      (v.mode==='off'?'<div class="meta">按单趟收益选层，耗时不扣分。</div>':'<div class="line long48"><span>长途门槛</span><select data-fr="timeHours" aria-label="长途门槛"'+dis+'>'+
        [4,5,6,7,8].map(t=>'<option value="'+t+'"'+(t===v.hours?' selected':'')+'>'+t+' 小时</option>').join('')+'</select></div>'+
        '<div class="meta">得分最高的起点预计耗时达到 '+v.hours+' 小时才比较省时方案。至少省 30 分钟、单趟分保留 97% 以上、首层通过率至少 80%。'+
        (v.mode==='adjust'?'符合条件时每日规划和自动派遣会用收益最高的省时起点。':'仅给建议，不更改派遣起点。')+'</div>');
  }
  const maxWorkers=()=>Math.min(4,Math.max(1,(+navigator.hardwareConcurrency||2)-1));
  function autoWorkers(){
    const memory=navigator.deviceMemory||0, small=!!window.matchMedia?.('(pointer:coarse)')?.matches||window.innerWidth<600;
    if((memory && memory<=2)||small||maxWorkers()<2)return 1;
    return Math.min(maxWorkers(),memory&&memory<=4 ? 2 : 3);
  }
  const workers=()=>Math.max(1,Math.min(maxWorkers(),+store.get('underWorkers')||autoWorkers()));
  function controls(dis='',plan=false){
    const menu=store.get('floorMode','auto');
    return (plan?'<div class="line"><span>选层依据</span><span><select data-fr="mode"'+dis+'>'+
      [['auto','自动 · 当前按'+(mode()?'多次期望':'本地序号')],['mean','多次期望 · 比较平均收益'],['local','本地序号 · 按出发顺序']].map(([k,name])=>
       '<option value="'+k+'"'+(k===menu?' selected':'')+'>'+name+'</option>').join('')+'</select></span></div>':'')+
      '<div class="line"><span>层数复核</span><span><select aria-label="层数复核次数" data-fr="count"'+dis+'>'+
      tiers.map(n=>'<option value="'+n+'"'+(n===count()?' selected':'')+'>'+n+' 次 / '+(plan&&mode()?'起点':'队')+({12:' · 快速',96:' · 加强',192:' · 推荐',512:' · 精算'}[n]||'')+'</option>').join('')+'</select></span></div>'+
      (plan ? '<div class="line"><span>并行计算</span><span><select data-fr="workers"'+dis+'>'+
        Array.from({length:maxWorkers()+1},(_,i)=>'<option value="'+i+'"'+(i===(+store.get('underWorkers')||0)?' selected':'')+'>'+
          (i===0?'自动 · '+autoWorkers()+' 线程':i===1?'单线程':i+' 线程')+'</option>').join('')+'</select> <small>仅影响速度</small></span></div>' : '')+
      '<div class="line"><span>目标层数</span><span><input class="pn" type="number" data-fr="target" min="1" max="'+P.data.under.floors+'" value="'+target()+'"> <small>仅统计达标率</small></span></div>';
  }
  // 样本明细按页展示。均值、分位数、命中率与收益始终读取全部样本。
  const pages=new Map(), pageSize=48;
  function samples(r,token,cutoff){
    const key=String(token),pageCount=Math.ceil(r.n/pageSize);
    let page=pages.get(key);
    if(!page||page.levels!==r.levels){
      if(pages.size>=80)pages.clear();
      page={levels:r.levels,index:0};pages.set(key,page);
    }
    const start=page.index*pageSize,end=Math.min(r.n,start+pageSize);
    const controls=pageCount<=1?'':'<div class="samples50"><button class="btn small" type="button" data-act="fr-page" data-token="'+esc(key)+'" data-shift="-1"'+(!start?' disabled':'')+'>上一页</button>'+
        '<small>第 '+(start+1)+'–'+end+' 次 / '+r.n+'</small>'+
        '<button class="btn small" type="button" data-act="fr-page" data-token="'+esc(key)+'" data-shift="1"'+(end>=r.n?' disabled':'')+'>下一页</button></div>';
    return controls+'<div class="fr-grid">'+r.levels.slice(start,end).map((f,i)=>'<span class="'+(f>=cutoff&&cutoff>=r.from?'hit':'')+'" title="第 '+(i+start+1)+' 次">'+(f<r.from?'未过':f)+'</span>').join('')+'</div>';
  }
  ui.actions['fr-page']=d=>{
    const v=pages.get(d.token);if(!v)return;
    v.index=Math.max(0,Math.min(Math.ceil(v.levels.length/pageSize)-1,v.index+(+d.shift===1?1:-1)));
    ui.render(true,'details[data-keep="fr-levels-'+CSS.escape(d.token)+'"] > summary');
  };
  function block(r,token,usedForStarts=false){
    if(!r?.n||!r.levels?.length)return '';
    const cutoff=target(), n=r.n, seen=r.levels.filter(x=>x>=cutoff).length;
    const brief=x=>x<r.from?'首层未过':String(x);
    const pct=Math.round(100*seen/n);
    const threshold=cutoff<r.from?'目标在起点以下，已跳过':'到第 '+cutoff+' 层 · '+seen+'/'+n+' 次';
    const stat=(key,v)=>'<span>'+key+'<b>'+v+'</b></span>';
    return '<div class="fr-box" data-samples="'+n+'"><div class="fr-title"><b>'+(usedForStarts?'所选起点的层数预测':'独立层数预测')+'</b><small>'+n+' 次 · '+esc(r.day)+'</small></div>'+
      '<div class="fr-kpis">'+stat('平均层',r.mean.toFixed(1))+stat('保守层',brief(r.p20))+stat('中位层',brief(r.median))+'</div>'+
      '<div class="fr-title"><span>'+threshold+'</span><b>'+(cutoff<r.from?'—':pct+'%')+'</b></div>'+
      (cutoff<r.from?'':'<div class="fr-track"><i style="width:'+pct+'%"></i></div>')+
      '<div class="meta">第 10–90 百分位 '+brief(r.p10)+' 至 '+brief(r.p90)+' · 用时约 '+esc(span(r.meanMs))+'</div>'+
      (r.passes<n?'<div class="meta warnc">'+(n-r.passes)+' 次未通过起始层</div>':'')+
      '<details data-keep="fr-levels-'+esc(token)+'"><summary>查看 '+n+' 次样本与晶洞期望</summary>'+
      samples(r,token,cutoff)+
      '<div class="meta">按模拟顺序排列。保守层取第 20 百分位，至少八成样本达到。未过首层按起点减一计入均值。样本范围不保证覆盖下一趟。</div>'+
      '<div class="guide-tip">每趟期望 · 传说 '+r.expected.geodes[3].toFixed(2)+' · 至尊 '+r.expected.geodes[4].toFixed(2)+' · 神奇糖果 '+r.expected.candy.toFixed(1)+'</div></details></div>';
  }
  function actualTag(row){
    if(!row.model)return '';
    const x=row.model;
    if(x.exact72&&!row.recalled&&!row.truncated){
      const same=x.local===row.to&&String(row.geodes)===String(x.geo72)&&row.candy===x.candy72;
      return '<div class="meta">序号 #'+x.seq72+' · 预测 '+x.local+' 层 · '+(row.done?(same?'层数、晶洞和糖果均吻合':'结算有差异，请核对队伍与顺序'):'等待结算核对')+'</div>';
    }
    const status=row.recalled?'提前召回，不计误差':row.truncated?'记录截断，不计误差':row.done?'实际 '+row.to+' 层 · 相差 '+Math.abs(x.mean-row.to).toFixed(1)+' 层':'在途，完成后统计';
    return '<div class="meta">出发前均值 '+x.mean.toFixed(1)+' 层 · 保守 '+x.p20+' 层 · '+status+'</div>';
  }
  function logView(rows){
    const valid=rows.filter(r=>r.model&&r.done&&!r.recalled&&!r.truncated);
    if(!valid.length)return '';
    const error=valid.map(r=>Math.abs(r.model.mean-r.to));
    const n=error.length, mean=error.reduce((sum,x)=>sum+x,0)/n;
    return '<div class="fr-title fr-record"><b>今日已核对 '+n+' 趟</b><span>平均误差 '+mean.toFixed(1)+' 层</span></div>'+
      '<div class="meta">误差 ≤ 20 层 '+error.filter(x=>x<=20).length+' / '+n+' · 仅计匹配方案并自然结束的记录</div>';
  }
  function match(slot,plan){
    if(!slot||!plan?.ok||plan.day!==P.parisDay(slot.start)||!plan.computedAt||slot.start<plan.computedAt)return null;
    const found=plan.slots.find(x=>x.bay===slot.bay&&x.from===(slot.from||1)&&x.theme===slot.theme&&x.review&&
      x.team.length===slot.team?.length&&x.team.every((m,i)=>{
        const actual=slot.mons?.find(v=>v.uid===m.uid);
        return m.uid===slot.team[i]&&actual?.id===m.id&&!!actual?.shiny===m.shiny&&m.rank===(+actual?.rank||0)&&m.level===actual?.level;
      }));
    if(!found)return null;
    if(!plan.online)return {mean:found.floors,local:found.floors,p20:found.review.p20,n:found.review.n,exact72:true,seq72:found.runN,geo72:found.geodes,candy72:found.candy};
    return {mean:found.review.mean,p20:found.review.p20,n:found.review.n,local:found.floors};
  }
  ui.onChange(e=>{
    const node=e.target?.closest?.('[data-fr]');if(!node)return;
    if(node.dataset.fr==='timeMode'||node.dataset.fr==='timeHours'){
      const cfg=timeRule();
      if(node.dataset.fr==='timeMode')cfg.mode=node.value;else cfg.hours=+node.value;
      store.set('tripTime48',globalThis.PCCTripTime.normalize(cfg));
    }else if(node.dataset.fr==='target'){
      store.set('floorTarget',Math.min(P.data.under.floors,Math.max(1,Math.round(+node.value||200))));
    }else if(node.dataset.fr==='workers'){
      store.set('underWorkers',Math.max(0,Math.min(maxWorkers(),+node.value||0)));
    }else if(node.dataset.fr==='count'){
      if(tiers.includes(+node.value))store.set('floorReps',+node.value);
    }else if(node.dataset.fr==='mode'&&['auto','mean','local'].includes(node.value)){
      store.set('floorMode',node.value);
    }
    ui.render(true);
  });
  function compare(out,token,plan=null){
    if(!out?.results?.length)return '';
    const ref=plan?.slot;
    const rows=out.results.map(r=>{
      const g=r.expected.geodes,raw=g.reduce((sum,n,i)=>sum+n*[1,6,60,600,1800][i],0);
      const choice=ref?.alternatives.find(x=>x.from===r.from);
      const points=ref?choice?.rawScore:raw;
      return {...r,high:g[3]+g[4],points,raw,hour:r.meanMs>0?raw*3600000/r.meanMs:0};
    });
    if(rows.some(x=>!Number.isFinite(x.points)))return '<div class="note warn">起点数据不完整，请重新规划。</div>';
    const first=rows.slice().sort((a,b)=>b.points-a.points||a.from-b.from)[0];
    const chosen=ref?rows.find(x=>x.from===ref.from):first;
    if(!chosen)return '<div class="note warn">起点已变化，请重新规划。</div>';
    const high=rows.slice().sort((a,b)=>b.high-a.high||a.from-b.from)[0],local=ref&&!plan.online;
    const alt=ref?null:globalThis.PCCTripTime.choose(rows.slice().sort((a,b)=>b.points-a.points||a.from-b.from)
      .map(r=>({from:r.from,score:r.points,ms:r.meanMs,pass:r.passes/r.n})),timeRule()).option;
    const fmt=x=>Math.round(x.points);
    const recommendation=ref?('计划从 <b>第 '+chosen.from+' 层</b> 出发 · '+fmt(chosen)+' 分'+
      (ref.timeOption?.applied?'<br>已启用长途换层，原收益最高为第 '+ref.timeOption.original+' 层。':
       local?'<br>按本地出发序号 #'+ref.runN+' 的单次掉落为主选层。':'<br>按「'+esc(plan.label)+'」比较每个起点的 '+out.count+' 次平均收益。')) :
      first.points>0?'单趟晶洞分最高 <b>'+first.from+' 层</b> · '+fmt(first)+' 分'+
      (high.high>0?'<br>传说＋至尊较多 <b>'+high.from+' 层</b> · 每趟约 '+high.high.toFixed(2)+' 个':''):'这组样本均未获得晶洞收益';
    const duration=ms=>{const m=Math.ceil(ms/60000);return m>=60?Math.floor(m/60)+'时'+(m%60?String(m%60).padStart(2,'0')+'分':''):m+'分';};
    const stat=(s,t)=>'<span>'+esc(s)+'<b>'+esc(t)+'</b></span>';
    const precision=ref?.precision;
    const uncertainty=precision&&Number.isFinite(precision.se)&&precision.n>=96?
      '<div class="fr50-detail"><b>收益前两名 · '+precision.top+' 层和 '+precision.second+' 层</b><br>'+
      '每趟相差 '+precision.gap.toFixed(1)+' 分，分差标准误约 '+precision.se.toFixed(1)+' 分。'+
      (precision.gap<=2*precision.se?'两者接近，换一批样本可能反转。':'')+
      '<div class="meta">按相同序号配对计算，只估计本次均分差的波动。不会改变派遣起点，也不能保证实际掉落。</div></div>':'';
    const info=local?'本地分与上方派遣序号一致。均层、保守层和用时为跨样本参考，不用于选层。比较平均收益请切换至「多次期望」重新生成。':
      ref?'绿色标记本轮选定的起点。每趟分沿用本次目标和权重，用时不扣分。展开表格复用同一批样本。':
      '普通、少见、稀有、传说、至尊各计 1、6、60、600、1800 分。每趟分不扣时间。此为自选模拟，不改变每日方案。';
    return '<div class="fr-box fr-compare" data-picked-from="'+chosen.from+'"><div class="fr-title"><b>同队起点复核</b><small>每个起点 '+out.count+' 次</small></div>'+
      '<div class="guide-tip">'+recommendation+'</div>'+timeNote(alt)+'<div class="meta">'+info+'</div>'+
      '<div class="dtable fr48-compare"><span>起点</span><span>均层</span><span>保守</span><span>'+(local?'本地分':'每趟分')+'</span><span>用时</span>'+
      rows.map(r=>[r.from,r.mean.toFixed(1),r.p20<r.from?'未过':r.p20,fmt(r),duration(r.meanMs)]
        .map((v,i)=>'<b class="'+(r===chosen&&(i===0||i===3)?'good':'')+'">'+v+'</b>').join('')).join('')+'</div>'+
      uncertainty+'<div class="meta">可展开查看晶洞期望及达标率。按未取整分数比较，样本接近时名次会波动。</div>'+
      rows.map(r=>'<details data-keep="cp-'+esc(token)+'-'+r.from+'"><summary>第 '+r.from+' 层 · '+esc(span(r.meanMs))+(r.passes<r.n?' · 首层通过 '+r.passes+'/'+r.n:'')+' · 传说 '+r.expected.geodes[3].toFixed(2)+' · 至尊 '+r.expected.geodes[4].toFixed(2)+'</summary>'+
        '<div class="fr-kpis">'+stat('普通',r.expected.geodes[0].toFixed(2))+stat('少见',r.expected.geodes[1].toFixed(2))+stat('稀有',r.expected.geodes[2].toFixed(2))+'</div>'+
        '<div class="meta">默认晶洞权重下每小时约 '+r.hour.toFixed(0)+' 分，仅供参考。</div>'+block(r,'cp-'+token+'-'+r.from,!!ref&&!local)+'</details>').join('')+'</div>';
  }


  P.floorReview={compare,timeRule,timeNote,timingControls,controls,workers,count,target,mode,block,match,logView,actualTag};
})(globalThis.PCC);
