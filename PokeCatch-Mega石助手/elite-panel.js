(() => {
  'use strict';
  const site=new URL('https://ranni0225.github.io/some-random-bugs/?spiderElite=1');
  const regions={kanto:'关都',johto:'城都',hoenn:'丰缘',sinnoh:'神奥',unova:'合众',kalos:'卡洛斯'};

  function setup(send) {
    const byId=id=>document.getElementById(id);
    const form=byId('elite-form'),load=byId('elite-load'),launch=byId('elite-launch'),status=byId('elite-status');
    const boss=byId('elite-boss'),tier=byId('elite-tier'),runs=byId('elite-runs'),result=byId('elite-result');
    const search=byId('elite-exclusion-search'),refresh=byId('elite-exclusion-refresh');
    const list=byId('elite-exclusion-list'),count=byId('elite-exclusion-count'),exclusions=byId('elite-exclusions');
    const exclusionKey='spiderEliteExclusions';
    const excluded=new Set();
    let choices=[], rosterBusy=false, simulating=false;
    const saved=chrome.storage.local.get(exclusionKey).then(data=>{
      if(Array.isArray(data[exclusionKey])){
        for(const key of data[exclusionKey])if(typeof key==='string')excluded.add(key);
      }
    }).catch(()=>{});
    let frame;
    let bosses=[];
    const pending=new Map();

    function node(tag,text){
      const el=document.createElement(tag);
      el.textContent=text;
      return el;
    }

    function renderChoices(focusKey){
      const query=search.value.trim().toLowerCase();
      const selected=choices.filter(choice=>excluded.has(choice.key));
      const available=choices.filter(choice=>!excluded.has(choice.key)&&choice.searchText.includes(query));
      count.textContent='已禁用 '+selected.length+' 只 · 仓库 '+choices.length+' 只';
      const rows=document.createDocumentFragment();
      let focus;
      for(const choice of [...selected,...available]){
        const label=document.createElement('label');
        const input=document.createElement('input');
        input.type='checkbox';
        input.checked=excluded.has(choice.key);
        input.dataset.key=choice.key;
        if(choice.key===focusKey)focus=input;
        label.append(input,node('span',choice.label));
        rows.append(label);
      }
      if(!selected.length&&!available.length)rows.append(node('span',query?'没有匹配的宝可梦。':'暂无可选宝可梦。'));
      list.replaceChildren(rows);
      if(focus){
        if(excluded.has(focusKey))list.scrollTop=0;
        focus.focus();
      }
    }

    async function readBox(){
      await saved;
      const box=await send('mega-elite-box');
      if(!box?.mons?.length)throw Error(box?.error||'请打开游戏页，确认队伍或仓库有宝可梦。');
      const seen=new Set();
      choices=(box.choices||[]).flatMap(({key,name},index)=>{
        const mon=box.mons[index];
        if(typeof key!=='string'||!mon||seen.has(key))return [];
        seen.add(key);
        const label=(mon.shiny?'异色 ':'')+name+' · Lv.'+mon.level+'／'+mon.rank+' 阶';
        return [{key,label,searchText:(label+' #'+mon.id).toLowerCase()}];
      });
      renderChoices();
      return box;
    }

    async function refreshChoices(){
      if(rosterBusy||simulating)return;
      rosterBusy=true;
      exclusions.disabled=true;
      result.replaceChildren();
      count.textContent='正在读取仓库…';
      try{await readBox();}
      catch(error){count.textContent=error.message;}
      finally{rosterBusy=false;exclusions.disabled=false;}
    }
    refresh.onclick=()=>void refreshChoices();
    search.oninput=()=>{list.scrollTop=0;renderChoices();};
    list.addEventListener('change',event=>{
      const {key}=event.target.dataset;
      if(!key)return;
      if(event.target.checked)excluded.add(key);
      else excluded.delete(key);
      void chrome.storage.local.set({[exclusionKey]:[...excluded]}).catch(()=>{});
      renderChoices(key);
    });

    window.addEventListener('message',event=>{
      if(event.origin!==site.origin||event.source!==frame?.contentWindow||event.data?.type!=='spider-elite-result')return;
      const entry=pending.get(event.data.id);
      if(!entry)return;
      if(typeof event.data.progress==='string'){status.textContent=event.data.progress;return;}
      entry(event.data);
    });

    function request(op,options){
      return new Promise((resolve,reject)=>{
        const id=crypto.randomUUID();
        const sendMessage=()=>frame.contentWindow?.postMessage({type:'spider-elite-request',id,op,options},site.origin);
        const probe=op==='list'?setInterval(sendMessage,2500):null;
        const timer=setTimeout(()=>{
          pending.delete(id);
          clearInterval(probe);
          reject(Error(op==='list'?'连接模拟站超时，请再点一次加载。':'模拟超时。可重新加载引擎后再试。'));
        },op==='list'?32000:180000);
        pending.set(id,response=>{
          clearTimeout(timer);
          clearInterval(probe);
          pending.delete(id);
          if(response.error)reject(Error(response.error));
          else resolve(response.result);
        });
        sendMessage();
      });
    }

    function updateTier(){
      const selected=bosses.find(item=>item.key===boss.value);
      const shiny=tier.querySelector('[value="6"]');
      shiny.disabled=!selected?.chroma;
      if(shiny.disabled&&tier.value==='6')tier.value='5';
    }

    load.onclick=async()=>{
      load.disabled=true;
      status.textContent='正在加载模拟站引擎…';
      try{
        frame?.remove();
        frame=document.createElement('iframe');
        frame.className='elite-frame';
        frame.title='Ranni 配队模拟引擎';
        frame.referrerPolicy='no-referrer';
        frame.setAttribute('sandbox','allow-scripts allow-same-origin');
        frame.src=site.href;
        document.body.append(frame);
        const data=await request('list');
        bosses=data.bosses;
        if(!bosses.length)throw Error('模拟站没有提供传说精英数据。');
        boss.replaceChildren();
        for(const region of new Set(bosses.map(item=>item.region))){
          const group=document.createElement('optgroup');
          group.label=regions[region]||region;
          for(const item of bosses.filter(entry=>entry.region===region))group.append(new Option(item.name,item.key));
          boss.append(group);
        }
        updateTier();
        form.hidden=false;
        launch.hidden=true;
        byId('elite-source').textContent='模拟站数据 v'+(data.version||'未知')+(data.build?' · '+data.build:'');
        status.textContent='';
        void refreshChoices();
      }catch(error){
        frame?.remove();
        status.textContent=error.message;
      }finally{
        load.disabled=false;
      }
    };

    boss.onchange=updateTier;
    form.addEventListener('change',()=>result.replaceChildren());
    form.onsubmit=async event=>{
      event.preventDefault();
      if(rosterBusy||simulating)return;
      simulating=true;
      const options={boss:boss.value,tier:Number(tier.value),runs:Number(runs.value)};
      const controls=[...form.querySelectorAll('button[type="submit"],select,fieldset')];
      controls.forEach(el=>{el.disabled=true;});
      status.textContent='正在读取当前游戏仓库…';
      result.replaceChildren();
      try{
        const box=await readBox();
        const indices=box.mons.flatMap((_,index)=>excluded.has(box.choices?.[index]?.key)?[]:[index]);
        if(!indices.length)throw Error('当前仓库的宝可梦已全部禁用，请取消一部分勾选。');
        status.textContent='正在搜索'+indices.length+'只宝可梦的阵容…';
        const groupMap=new Map();
        const groups=indices.map(index=>{
          const key=box.choices?.[index]?.key??index;
          if(!groupMap.has(key))groupMap.set(key,groupMap.size);
          return groupMap.get(key);
        });
        const value=await request('run',{...options,mons:indices.map(index=>box.mons[index]),groups,bonus:box.bonus});
        const table=document.createElement('table');
        table.className='completed-table block-table';
        const head=table.createTHead().insertRow();
        for(const name of ['宝可梦','等级／阶数','禁用招式'])head.append(node('th',name));
        const body=table.createTBody();
        value.team.forEach(mon=>{
          const row=body.insertRow();
          for(const cell of [(mon.shiny?'异色 ':'')+mon.name,'Lv.'+mon.level+'／'+mon.rank+' 阶',mon.ban.join('、')||'—'])row.append(node('td',cell));
        });
        result.replaceChildren(node('h3',value.title),
          node('p','估算胜率 '+new Intl.NumberFormat('zh-CN',{style:'percent',maximumFractionDigits:1}).format(value.winRate)+' · 模拟 '+value.runs+' 场'),
          table,node('p','已考虑可解除 Mega 的普通形态。搜索候选 '+value.count+' 项'+(value.omitted?' · 模拟站暂未收录 '+value.omitted+' 项':'')+'。'));
        const slots=value.team.map(mon=>({index:Number.isInteger(mon.boxIndex)?indices[mon.boxIndex]:undefined,id:mon.id,shiny:!!mon.shiny}));
        const matched=slots.length>0&&slots.length<=6&&new Set(slots.map(slot=>box.choices?.[slot.index]?.key??slot.index)).size===slots.length
          &&slots.every(slot=>Number.isInteger(slot.index)&&box.mons[slot.index]?.id===slot.id&&box.mons[slot.index].shiny===slot.shiny);
        const apply=node('button','一键应用');
        apply.type='button';
        apply.className='primary';
        apply.disabled=!matched;
        apply.title=matched?'用推荐阵容替换所选首领的专属队伍':'无法定位推荐个体，请重新模拟。';
        apply.onclick=async()=>{
          apply.disabled=true;
          try{
            const zoneId=Number(options.boss.split(':')[0]);
            const applied=await send('mega-elite-apply',{options:{rosterId:box.rosterId,slots,zoneId}});
            if(!applied?.applied)throw Error(applied?.error||'应用队伍失败，请重试。');
            apply.textContent='已应用';
            status.textContent='已将 '+applied.count+' 只宝可梦按推荐顺序放入首领专属队伍。'+
              (applied.reverted?'其中 '+applied.reverted+' 只已解除 Mega。':'')+
              (applied.opened?'':'可在进度页查看该首领的配队。');
          }catch(error){
            status.textContent=error.message;
            apply.disabled=false;
          }
        };
        result.append(apply);
        status.textContent='原站引擎已完成计算';
      }catch(error){
        status.textContent=error.message;
        if(error.message.startsWith('模拟超时')){
          form.hidden=true;
          launch.hidden=false;
        }
      }finally{
        simulating=false;
        controls.forEach(el=>{el.disabled=false;});
        updateTier();
      }
    };
  }

  window.SpiderElitePanel={setup};
})();
