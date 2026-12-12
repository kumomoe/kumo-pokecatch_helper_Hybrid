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
    const like=byId('block-like');
    const hate=byId('block-hate');
    const mode=byId('block-mode');
    const count=byId('block-count');
    const scan=byId('block-scan');
    let roster=[];
    let stats=[];
    let signature='';
    let refreshedAt=-Infinity;
    let loading=false;
    let calculating=false;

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
      hate.replaceChildren(new Option('任意可用项',''),...stats.filter(stat=>stat.stat!==like.value).map(stat=>new Option(stat.name,stat.stat)));
      if(selected!==like.value&&stats.some(stat=>stat.stat===selected))hate.value=selected;
    }

    async function refresh(force=false) {
      if(module.hidden||loading||calculating||(!force&&performance.now()-refreshedAt<15000))return;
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
          like.replaceChildren(...stats.map(stat=>new Option(stat.name,stat.stat)));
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
      } finally {
        loading=false;
      }
    }

    function table(headers, rows) {
      const result=element('table','', 'completed-table block-table');
      const head=result.createTHead().insertRow();
      for(const label of headers)head.append(element('th',label));
      const body=result.createTBody();
      for(const cells of rows) {
        const row=body.insertRow();
        for(const cell of cells)row.append(element('td',String(cell)));
      }
      return result;
    }

    function renderPrediction(data) {
      const current=element('p','当前口味 '+data.current+' · 已用彩虹方块 '+data.used+' 颗');
      const target=stats.find(stat=>stat.stat===like.value);
      const plans=['直接喂彩色','最省 BP','最早精准匹配','最少彩虹'];
      const planRows=data.plans.flatMap((item,index)=>item?[[plans[index],item.rainbow,item.color,item.bp]]:[]);
      const planTitle=element('h3','提升'+target.name+'至 +20%');
      const inventory=element('p','库存 '+target.block+' '+data.inventory.colors[like.value]+' 颗 · 彩虹方块 '+data.inventory.rainbow+' 颗');
      const matches=element('h3','匹配结果');
      const hits=data.hits.length?table(['第几颗','预测口味'],data.hits.map(row=>[row.step,row.taste])):element('p','本次预测范围内没有匹配口味。');
      const forecast=element('details','', 'block-forecast');
      forecast.append(element('summary','全部 '+data.rows.length+' 颗预测'),table(['第几颗','预测口味'],data.rows.map(row=>[row.step,row.taste])));
      results.replaceChildren(current,planTitle,inventory,planRows.length?table(['方案','彩虹方块','彩色方块','总 BP'],planRows):element('p','当前选项无可用方案。'),matches,hits,forecast);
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
          op,uid:pokemon.value,like:like.value,hates:hate.value?[hate.value]:[],mode:mode.value,count:Number(count.value)
        }});
        if(!data||data.error) {
          results.replaceChildren(element('p',data?.error||'暂未读到游戏数据。'));
          return;
        }
        if(op==='scan') {
          const headline=element('h3','符合条件 '+data.total+' 只');
          results.replaceChildren(headline);
          if(data.hits.length)results.append(table(['宝可梦','第几颗','预测口味'],data.hits.map(row=>[(row.shiny?'异色 ':'')+row.name,row.step,row.taste])));
          if(data.total>data.hits.length)results.append(element('p','显示前 '+data.hits.length+' 只。'));
        } else {
          renderPrediction(data);
        }
      } finally {
        controls.forEach(control=>{control.disabled=false;});
        calculating=false;
      }
    }

    form.addEventListener('submit',event=>{event.preventDefault();void calculate('predict');});
    scan.onclick=()=>void calculate('scan');
    search.addEventListener('input',()=>{renderRoster();results.replaceChildren();});
    form.addEventListener('change',()=>results.replaceChildren());
    like.addEventListener('change',renderHates);
    return {refresh};
  }

  window.MegaPokeblockPanel={setup};
})();
