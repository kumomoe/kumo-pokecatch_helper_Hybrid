(() => {
  'use strict';
  window.SpiderBossPage = send => {
    const $ = name => document.getElementById('bp-'+name);
    const make = (tag, cls, text) => {
      const el=document.createElement(tag);
      if(cls) el.className=cls;
      if(text!=null) el.textContent=text;
      return el;
    };
    let state=null, seq=true, busy=false, show=30, fingerprint='';
    const pct=p=>+(p*100).toFixed(3)+'%';
    const active=()=>document.body.dataset.page==='beasts' && !document.hidden;
    function target(row) {
      const box=make('div','row road-row'+(row.active?' is-picked':''));
      const body=make('div','road-row-body'), title=make('div','road-row-title');
      title.append(make('b','',(row.shiny?'异色':'')+row.name),make('small','',row.type+' · '+row.source));
      if(row.active)title.append(make('small','is-wait','当前'));
      const sub=['下球 '+pct(row.rate),row.boost?'含增益':'',row.pity].filter(Boolean);
      body.append(title,make('small','',sub.join(' · ')));
      box.append(body);
      box.append(make('span','bp-count'+(row.count===1?' bp-hit':''),row.count===1?'下一球':row.count?'还需 '+row.count+' 球':'>3000 球'));
      window.SpiderSprite?.(box,row.id,row.shiny);
      return box;
    }
    function paint() {
      const out=$('list');
      out.replaceChildren();
      $('more').hidden=true;
      if(!state)return;
      const query=$('search').value.trim().toLowerCase(), type=$('type').value;
      const rows=state.targets.filter(r=>(!type||r.type===type)&&
        ((r.shiny?'异色':'')+r.name+r.source+r.type+r.id).toLowerCase().includes(query));
      $('total').textContent=rows.length+' 个目标 · bossN '+state.start;
      $('guide').textContent=seq?'从下一球开始计数。按当前捕获率列出可命中的目标，每个球位只能用一次，不预加保底。':'按连续挑战同一目标的剩余投球数排序，计入该目标自己的保底。';
      let total=0;
      if(!seq) {
        for(const row of rows)out.append(target(row));
        total=rows.length;
      } else if(rows.length) {
        const all=$('all').querySelector('input').checked;
        for(const [i,roll] of state.sequence.entries()) {
          const hits=rows.filter(r=>roll<Math.pow(r.rate,.25));
          if(!all&&!hits.length)continue;
          if(++total>show)break;
          const card=make('section','bp-slot');
          const head=make('div','bp-slot-head');
          head.append(make('strong','',i===0?'第 1 球 · 下一球':'第 '+(i+1)+' 球'),
            make('small','','#'+(state.start+i+1)+' · 门槛约 '+pct(roll**4)),
            make('span','road-tag'+(hits.length?' is-sure':''),hits.length?hits.length+' 个目标':'未命中'));
          card.append(head);
          const groups=new Map();
          for(const row of hits){
            if(!groups.has(row.type))groups.set(row.type,[]);
            groups.get(row.type).push(row);
          }
          for(const [type,group] of groups){
            const line=make('div','bp-group');
            line.append(make('span','bp-kind',type));
            const names=make('div','bp-names');
            for(const r of group){
              const extra=['每日团闪','活动团闪','定点','游走','活动神兽'].includes(type);
              const name=make('span','bp-name'+(r.active?' bp-current':''),(r.shiny?'异色':'')+r.name+(extra?'（'+r.source+'）':''));
              name.title=r.source+' · 下球 '+pct(r.rate)+(r.pity?' · '+r.pity:'');
              names.append(name);
            }
            line.append(names);
            card.append(line);
          }
          out.append(card);
        }
        $('more').hidden=total<=show;
      }
      if(!total)out.append(make('div','bp-empty',!rows.length?(query||type?'没有符合条件的目标':'当前没有可挑战的捕获目标'):'预览范围内没有命中，试试扩大范围'));
    }
    function reset(){show=30;paint()}
    async function update(force=false) {
      if(!active()||busy)return;
      busy=true;
      try {
        const data=await send('mega-home-boss-prediction',{options:{span:+$('span').value}});
        if(!data?.targets)throw Error(data?.error||'没有收到游戏数据，请重新加载蛛并刷新游戏。');
        const key=JSON.stringify([data.start,data.targets,data.notes,data.sequence.length,data.sequence[0]]);
        if(!force&&key===fingerprint)return;
        fingerprint=key;
        state=data;
        $('status').textContent=data.notes.join(' · ');
        const types=[...new Set(data.targets.map(r=>r.type))].sort(), picker=$('type'), old=picker.value;
        if(types.join('|')!==picker.dataset.items){
          picker.dataset.items=types.join('|');
          picker.replaceChildren(new Option('全部玩法',''),...types.map(t=>new Option(t,t)));
          picker.value=types.includes(old)?old:'';
        }
        paint();
      } catch(e){
        fingerprint='';state=null;
        $('status').textContent=e.message;
        $('total').textContent='';
        paint();
      } finally {busy=false}
    }
    Array.from($('mode').children).forEach((btn,i)=>btn.onclick=()=>{
      seq=i===0;
      Array.from($('mode').children).forEach(b=>b.setAttribute('aria-pressed',String(b===btn)));
      $('span').hidden=$('all').hidden=!seq;
      reset();
    });
    $('refresh').onclick=()=>update(true);
    $('search').oninput=$('type').onchange=$('all').onchange=reset;
    $('span').onchange=()=>{show=30;update(true)};
    $('more').onclick=()=>{show+=30;paint()};
    new MutationObserver(()=>{if(active()){$('mode').firstElementChild.click();update(true)}}).observe(document.body,{attributes:true,attributeFilter:['data-page']});
    document.addEventListener('visibilitychange',()=>update(true));
    setInterval(update,1200);
  };
})();
