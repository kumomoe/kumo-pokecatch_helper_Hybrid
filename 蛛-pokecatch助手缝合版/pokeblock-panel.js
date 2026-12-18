(() => {
  'use strict';

  function setup(send) {
    const byId=id=>document.getElementById(id);
    const module=byId('pokeblock-module');
    const form=byId('pokeblock-form');
    const status=byId('pokeblock-status');
    const results=byId('block-results');
    const search=byId('block-search');
    const pokemon=byId('block-mon');
    const hate=byId('block-hate');
    const count=byId('block-count');
    const scan=byId('block-scan');
    const autoBtn=byId('block-auto-select');
    const autoKey='spiderPokeblockAutoSelect';
    let autoSelect=false;
    let lastAutoUid='';
    let autoTimer=null;
    let roster=[];
    let stats=[];
    let signature='';
    let refreshedAt=-Infinity;
    let loading=false;
    let calculating=false;
    const feedMon=byId('block-feed-mon');
    const feedStat=byId('block-feed-stat');
    const feedStart=byId('block-feed-start');
    const feedStop=byId('block-feed-stop');
    const feedPlan=byId('block-feed-plan');
    const feedResult=byId('block-feed-result');
    let feedState=null;
    let feedTicket=0;
    let feedLoading=false;
    let feeding=false;

    function paintFeed() {
      const target=feedState?.mon;
      feedMon.textContent=target ? (target.shiny?'✨ ':'')+target.name+' · Lv.'+target.level : '请在游戏里打开宝可梦详情';
      feedStat.disabled=feeding||!target;
      const plan=feedState?.plan;
      feedStart.disabled=feeding||!target||!plan||!!plan.error||!plan.steps||!plan.stock;
      feedStop.hidden=!feeding;
      let summary='';
      if(plan){
        if(plan.error)summary=plan.error;
        else if(!plan.steps)summary='这项加成已满。';
        else{
          summary=plan.block+' · 库存 '+plan.stock+' 颗 · 当前 +'+plan.pct+'% · 喂满预计 '+plan.steps+' 颗';
          if(plan.changesOther)summary+=' · 可能降低其他属性加成';
        }
      }
      feedPlan.textContent=summary;
    }

    async function refreshFeed(force=false) {
      if(module.hidden||feeding||(!force&&feedLoading))return;
      const ticket=++feedTicket;
      const stat=feedStat.value;
      feedLoading=true;
      try{
        const data=await send('mega-pokeblock',{options:{op:'feed-state',stat}});
        if(ticket!==feedTicket)return;
        if(data?.options&&!feedStat.options[1]){
          feedStat.append(...data.options.map(item=>new Option(item.name+' · '+item.block,item.stat)));
        }
        feedState=data;
        paintFeed();
      }finally{
        if(ticket===feedTicket)feedLoading=false;
      }
    }

    function showFeedResult(message) {
      feedResult.hidden=!message;
      feedResult.textContent=message;
    }

    feedStat.onchange=()=>{
      feedState=feedState ? {...feedState,plan:null} : null;
      paintFeed();
      showFeedResult('');
      void refreshFeed(true);
    };
    feedStart.onclick=async()=>{
      const target=feedState?.mon;
      if(feeding||feedStart.disabled||!target)return;
      feeding=true;
      feedTicket++;
      feedLoading=false;
      paintFeed();
      feedStop.disabled=false;
      showFeedResult('正在给 '+target.name+' 喂养…');
      try{
        const result=await send('mega-pokeblock',{options:{op:'feed',uid:target.uid,stat:feedStat.value}});
        const reason=result?.error||{
          full:'所选属性已喂满',stock:'所选方块库存用完',stopped:'已停止喂养'
        }[result?.reason]||'未收到喂养结果，请查看游戏库存。';
        const boost=result?.pct==null?'':' · 当前加成 +'+result.pct+'%';
        showFeedResult(target.name+' · '+reason+(result?.used?' · 已喂 '+result.used+' 颗':'')+boost);
      }finally{
        feeding=false;
        feedState=feedState ? {...feedState,plan:null} : null;
        paintFeed();
        void refresh(true);
      }
    };
    feedStop.onclick=async()=>{
      feedStop.disabled=true;
      const data=await send('mega-pokeblock',{options:{op:'feed-stop'}});
      if(feeding&&!data?.stopped)feedStop.disabled=false;
    };

    function element(tag, text, className) {
      const item=document.createElement(tag);
      if(text)item.textContent=text;
      if(className)item.className=className;
      return item;
    }

    function renderRoster() {
      const selected=pokemon.value;
      const query=search.value.trim().toLowerCase();
      const options=document.createDocumentFragment();
      for(const mon of roster) {
        const label=(mon.shiny?'异色 ':'')+mon.name+' · Lv.'+(mon.level??'—');
        if(!query||label.toLowerCase().includes(query)||String(mon.id)===query) {
          options.append(new Option(label,mon.uid));
        }
      }
      if(!options.childNodes.length)options.append(new Option(query?'没有匹配的宝可梦':'暂无宝可梦',''));
      pokemon.replaceChildren(options);
      if([...pokemon.options].some(option=>option.value===selected))pokemon.value=selected;
    }

    function renderHates() {
      const selected=hate.value;
      hate.replaceChildren(new Option('任意可用项',''),...stats.map(stat=>new Option(stat.name,stat.stat)));
      if(stats.some(stat=>stat.stat===selected))hate.value=selected;
    }

    async function refresh(force=false) {
      if(module.hidden)return;
      void refreshFeed();
      if(loading||calculating||(!force&&performance.now()-refreshedAt<15000))return;
      loading=true;
      refreshedAt=performance.now();
      form.hidden=!stats.length;
      try {
        const state=await send('mega-pokeblock',{options:{op:'roster'}});
        if(!state?.stats) {
          status.textContent=state?.error||'等待游戏载入';
          form.hidden=true;
          results.replaceChildren();
          return;
        }
        if(!stats.length) {
          stats=state.stats;
          renderHates();
        }
        const nextSignature=JSON.stringify(state.mons);
        if(nextSignature!==signature) {
          signature=nextSignature;
          roster=state.mons;
          renderRoster();
          results.replaceChildren();
        }
        status.textContent='彩虹方块 '+state.inventory.rainbow+' 颗 · '+state.inventory.bp+' BP · '+roster.length+' 只宝可梦';
        form.hidden=false;
        pokemon.disabled=!roster.length;
        scan.disabled=!roster.length;
        form.querySelector('[type=submit]').disabled=!roster.length;
        if(autoSelect&&state.openMonUid&&state.openMonUid!==lastAutoUid){
          const hit=roster.find(m=>m.uid===state.openMonUid);
          if(hit){
            lastAutoUid=state.openMonUid;
            search.value=hit.name;
            renderRoster();
            pokemon.value=hit.uid;
            void calculate('predict');
          }
        }else if(!state.openMonUid){
          lastAutoUid='';
        }
      } finally {
        loading=false;
      }
    }

    function tasteChips(rawTaste) {
      const wrap=element('span','','block-taste-chips');
      const s=String(rawTaste||'');
      const plus=s.match(/\+\s*\d+%\s*[^\s/（）()]+/);
      const minus=s.match(/-\s*\d+%\s*[^\s/（）()]+/);
      if(plus||minus){
        if(plus)wrap.append(element('span',plus[0].replace(/\s+/g,''),'block-plus'));
        if(minus)wrap.append(element('span',minus[0].replace(/\s+/g,''),'block-minus'));
        return wrap;
      }
      wrap.append(element('span',s||'无加成','block-neutral'));
      return wrap;
    }

    function compactRows(rows, includeMon=false) {
      const list=element('div','','block-list');
      for(const row of rows){
        const line=element('div','','block-row');
        if(includeMon){
          line.append(element('span',(row.shiny?'✦ ':'')+row.name,'block-row-mon'));
        }
        line.append(element('span','第 '+row.step+' 颗','block-row-step'));
        line.append(tasteChips(row.taste));
        list.append(line);
      }
      return list;
    }

    let forecastOpen=false;
    function renderPrediction(data) {
      const meta=element('p','当前口味 '+data.current+' · 已用 '+data.used+' 颗 · 库存 '+data.inventory.rainbow+' 颗','block-meta-line');
      const matches=element('h3','匹配结果（'+data.hits.length+' 项）');
      const hits=data.hits.length?compactRows(data.hits,false):element('p','本次预测范围内没有匹配口味。');
      const forecast=element('details','', 'block-forecast');
      forecast.open=forecastOpen;
      forecast.addEventListener('toggle',()=>{forecastOpen=forecast.open;});
      forecast.append(element('summary','全部 '+data.rows.length+' 颗预测'),compactRows(data.rows,false));
      results.replaceChildren(meta,matches,hits,forecast);
    }

    async function calculate(op) {
      if(calculating||!form.reportValidity())return;
      if(op==='predict'&&!pokemon.value){
        results.replaceChildren(element('p','请先选择宝可梦。'));
        return;
      }
      calculating=true;
      const controls=[...form.querySelectorAll('input,select,button')];
      controls.forEach(control=>{control.disabled=true;});
      results.replaceChildren(element('p','计算中…'));
      try {
        const data=await send('mega-pokeblock',{options:{
          op,uid:pokemon.value,like:'',hates:hate.value?[hate.value]:[],mode:'hate',count:Number(count.value)
        }});
        if(!data||data.error) {
          results.replaceChildren(element('p',data?.error||'暂未读到游戏数据。'));
          return;
        }
        if(op==='scan') {
          const headline=element('h3','符合条件 '+data.total+' 只');
          results.replaceChildren(headline);
          if(data.hits.length)results.append(compactRows(data.hits,true));
          if(data.total>data.hits.length)results.append(element('p','显示前 '+data.hits.length+' 只。'));
        } else {
          renderPrediction(data);
        }
      } finally {
        controls.forEach(control=>{control.disabled=false;});
        calculating=false;
      }
    }

    function syncAutoTimer(){
      clearInterval(autoTimer);
      autoTimer=null;
      if(autoSelect){
        autoTimer=setInterval(()=>{
          if(!module.hidden&&!loading&&!calculating)void refresh(true);
        },1400);
      }
    }
    if(autoBtn){
      void chrome.storage.local.get([autoKey]).then(d=>{
        autoSelect=!!d?.[autoKey];
        autoBtn.setAttribute('aria-pressed',String(autoSelect));
        syncAutoTimer();
      }).catch(()=>{});
      autoBtn.onclick=()=>{
        autoSelect=!autoSelect;
        lastAutoUid='';
        autoBtn.setAttribute('aria-pressed',String(autoSelect));
        void chrome.storage.local.set({[autoKey]:autoSelect}).catch(()=>{});
        syncAutoTimer();
        if(autoSelect)void refresh(true);
      };
    }
    form.addEventListener('submit',event=>{event.preventDefault();void calculate('predict');});
    scan.onclick=()=>void calculate('scan');
    search.addEventListener('input',()=>{renderRoster();results.replaceChildren();});
    form.addEventListener('change',()=>results.replaceChildren());
    return {refresh};
  }

  window.MegaPokeblockPanel={setup};
})();
