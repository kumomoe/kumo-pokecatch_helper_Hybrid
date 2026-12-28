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
    const quickMaxKey='spiderPokeblockQuickMaxEnabled';
    const quickMaxToggle=byId('block-quick-max-toggle');
    if(quickMaxToggle){
      void chrome.storage.local.get([quickMaxKey]).then(d=>{
        quickMaxToggle.checked=d?.[quickMaxKey]!==false;
      }).catch(()=>{});
      quickMaxToggle.onchange=()=>{
        void chrome.storage.local.set({[quickMaxKey]:quickMaxToggle.checked}).catch(()=>{});
      };
      chrome.storage.onChanged.addListener((changes,area)=>{
        if(area==='local'&&quickMaxKey in changes){
          quickMaxToggle.checked=changes[quickMaxKey].newValue!==false;
        }
      });
    }

    function element(tag, text, className) {
      const item=document.createElement(tag);
      if(text)item.textContent=text;
      if(className)item.className=className;
      return item;
    }

    const monLabel=mon=>(mon.shiny?'异色 ':'')+mon.name+' · Lv.'+(mon.level??'—');
    function matchingMons(query) {
      return roster.filter(mon=>!query||monLabel(mon).toLowerCase().includes(query)||
        String(mon.id)===query.replace(/^#/,''));
    }

    function renderRoster() {
      const selected=pokemon.value;
      const query=search.value.trim().toLowerCase();
      const terms=matchingMons(query);
      const labels=terms.map(mon=>monLabel(mon)+' · '+(mon.rank||0)+' 阶');
      const totals=new Map();
      const positions=new Map();
      for(const label of labels)totals.set(label,(totals.get(label)||0)+1);
      const options=terms.map((mon,index)=>{
        const label=labels[index];
        const position=(positions.get(label)||0)+1;
        positions.set(label,position);
        return new Option(totals.get(label)>1?label+' · 个体 '+position:label,mon.uid);
      });
      const placeholder=terms.length?'选择宝可梦':query?'没有匹配的宝可梦':'暂无宝可梦';
      pokemon.replaceChildren(new Option(placeholder,''),...options);
      if([...pokemon.options].some(option=>option.value===selected))pokemon.value=selected;
    }

    function renderHates() {
      const selected=hate.value;
      hate.replaceChildren(new Option('任意可用项',''),...stats.map(stat=>new Option(stat.name,stat.stat)));
      if(stats.some(stat=>stat.stat===selected))hate.value=selected;
    }

    async function refresh(force=false) {
      if(module.hidden)return;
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
        if(autoSelect&&state.openMonUncertain){
          status.textContent+=' · 无法确认当前详情的个体，请手动选择';
          if(lastAutoUid&&pokemon.value===lastAutoUid){
            search.value='';
            pokemon.value='';
            renderRoster();
            results.replaceChildren();
          }
          lastAutoUid='';
        }else if(autoSelect&&state.openMonUid&&state.openMonUid!==lastAutoUid){
          const hit=roster.find(m=>m.uid===state.openMonUid);
          if(hit){
            lastAutoUid=state.openMonUid;
            search.value=hit.name;
            renderRoster();
            pokemon.value=hit.uid;
            void calculate('predict',true);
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

    async function calculate(op,followOpen=false) {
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
          op,uid:pokemon.value,followOpen,like:'',hates:hate.value?[hate.value]:[],mode:'hate',count:Number(count.value)
        }});
        if(!data||data.error) {
          if(data?.detailChanged)lastAutoUid='';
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
