(() => {
  if(globalThis.PCPanel)return;
  const css=`
:host{all:initial;color-scheme:dark;font:13px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI","Microsoft YaHei",sans-serif;color:#e9eef8;--muted:#95a6bf;--line:#ffffff12;--accent:#75ead1}
*,*::before,*::after{box-sizing:border-box}button,input,select{font:inherit}button,select{color:inherit}button{cursor:pointer}button:focus-visible,select:focus-visible,input:focus-visible{outline:2px solid var(--accent);outline-offset:3px}[hidden]{display:none!important}
.shell{width:410px;max-width:calc(100vw - 24px);background:linear-gradient(145deg,#172335,#101823 68%);border:1px solid #61728a50;border-radius:22px;box-shadow:0 18px 70px #0007;overflow:hidden;color:#e9eef8}
.header{display:flex;align-items:center;gap:10px;padding:19px 20px 13px;touch-action:none;user-select:none;cursor:grab}.logo{width:38px;height:38px;display:grid;place-items:center;background:#75ead113;border:1px solid #75ead132;border-radius:13px;color:var(--accent);font-size:23px}.heading{flex:1}.heading b{font-size:17px;letter-spacing:.6px}.eyebrow{font-size:10px;letter-spacing:2px;color:var(--accent)}.icon{width:30px;height:30px;border-radius:10px;background:#ffffff08;border:1px solid var(--line);color:#b3c1d6;font-size:18px}.icon:hover{background:#ffffff14;color:#fff}
.nav{display:grid;grid-template-columns:repeat(2,1fr);gap:4px;background:#090f1980;margin:0 18px;padding:5px;border:1px solid var(--line);border-radius:13px}.tab{border:0;background:transparent;color:var(--muted);border-radius:9px;padding:8px 0;font-size:11px}.tab.active{background:#26384a;color:var(--accent);box-shadow:0 2px 6px #0003}
.toolbar{display:flex;align-items:center;justify-content:space-between;padding:13px 20px 10px;gap:10px}.status{color:var(--muted);font-size:11px;display:flex;align-items:center;gap:6px}.dot{width:6px;height:6px;border-radius:50%;background:var(--accent);box-shadow:0 0 9px #75ead140}.dot.bad{background:#fbbd76}.text-button{border:0;background:none;color:var(--accent);padding:2px 0;font-size:12px}.scroll{max-height:min(65vh,620px);overflow:auto;padding:0 18px 16px;scrollbar-width:thin;scrollbar-color:#34465d transparent}.section-title{display:flex;align-items:center;justify-content:space-between;margin:15px 0 9px;font-size:13px;color:#dce7f5}.section-title small{font-size:11px;color:var(--muted);font-weight:400}.card{background:#ffffff04;border:1px solid var(--line);border-radius:15px;padding:14px;margin-bottom:10px}.card.highlight{background:linear-gradient(120deg,#75ead10c,#75ead103);border-color:#75ead128}.card h3{font-size:13px;margin:0 0 10px;font-weight:600;display:flex;align-items:center;justify-content:space-between;gap:8px}.muted{color:var(--muted)}.small{font-size:11px}.badge{font-size:10px;white-space:nowrap;color:#b7c6da;border:1px solid #ffffff14;background:#ffffff05;padding:2px 7px;border-radius:6px;font-weight:400}.badge.green{color:var(--accent);background:#75ead110;border-color:#75ead120}.positions{display:flex;flex-wrap:wrap;gap:8px}.position{display:flex;gap:3px;align-items:baseline;justify-content:center;min-width:57px;padding:8px 11px;border-radius:10px;background:#ffffff06;border:1px solid #ffffff08;font-size:21px;font-weight:650;font-variant-numeric:tabular-nums}.position small{font-size:10px;font-weight:400;color:var(--muted)}.position:first-child{color:var(--accent);background:#75ead10b;border-color:#75ead124}
.options{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:3px 0 12px}.check{display:flex;align-items:center;gap:7px;color:#b8c6db;font-size:12px;cursor:pointer}.check input{accent-color:var(--accent);width:14px;height:14px;margin:0}select{background:#172437;border:1px solid #ffffff15;border-radius:9px;padding:7px 9px;max-width:100%;font-size:12px}.note{font-size:11px;color:var(--muted);line-height:1.8;margin:10px 2px 0}.empty{text-align:center;padding:24px 12px}.empty .symbol{font-size:30px;color:var(--accent);margin:0 0 8px}.empty b{display:block;margin-bottom:6px;font-size:14px}.error{border-color:#fbbd7633;background:#fbbd7607;color:#f6c692}.start-badges{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}.footer{display:flex;justify-content:space-between;gap:8px;padding:11px 20px;background:#090f1940;border-top:1px solid var(--line);color:#71839c;font-size:10px}.mini{display:flex;align-items:center;gap:8px;background:#152334f5;border:1px solid #75ead143;border-radius:40px;padding:10px 16px;box-shadow:0 8px 32px #0005;color:#dce8f7;touch-action:none;user-select:none}.mini strong{color:var(--accent);font-size:16px}.mini span{font-size:11px}.mini:hover{background:#203447}
@media(max-width:440px){.shell{width:calc(100vw - 24px)}.header{padding:15px 16px 12px}.scroll{max-height:60vh}.position{font-size:19px;min-width:52px}.footer{padding:10px 16px}}
`;

  /* 闪位候选页需要的少量布局规则。 */
  const extraCss=`
.field{display:flex;flex-direction:column;gap:6px;font-size:11px;color:var(--muted);margin-bottom:12px}
.field select,.field input{width:100%;min-width:0;color:#e9eef8;background:#0f1928;border:1px solid #ffffff22;border-radius:10px;padding:9px 10px}
.candidate-filters{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:0}
.catch-line{display:flex;flex-direction:column;gap:3px;margin:8px 0}
.catch-line>small{font-size:10px;color:var(--muted)}
.hunt-result{font-size:11px;color:#f3c88a}
.hunt-result.good{color:#75ead1}
.hunt-result.bad{color:#ffb3a3}
.build-warning{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 18px 8px;padding:7px 10px;border:1px solid #f6c69244;background:#f6c6920f;border-radius:10px;font-size:11px;color:#f6c692;line-height:1.5}
.build-warning[hidden]{display:none}
.search-row{display:flex;gap:7px;align-items:center}
.search-row input{flex:1;min-width:0;color:#e9eef8;background:#0f1928;border:1px solid #ffffff22;border-radius:10px;padding:9px 10px}
.track-card{border-color:#75ead155;background:#75ead10b}
.track-card h3{color:#75ead1}
.mini.tracking{max-width:480px;align-items:flex-start;border-radius:18px;padding:12px 16px}
.mini .mini-main{display:flex;flex-direction:column;gap:4px;min-width:0;max-width:430px;text-align:left}
.mini .mini-name{font-size:24px;font-weight:700;color:#e9eef8;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mini .mini-need{font-size:22px;font-weight:600;color:#f6c692;margin-left:8px}
.mini .mini-meta{font-size:20px;color:#c3d1e2;line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mini .mini-state{font-size:20px;color:#aebdd0;line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mini .mini-state.ready{color:#75ead1}
.mini .mini-shiny{font-size:20px;color:#f6c692;font-weight:700;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mini .mini-now{font-size:28px;color:#ffd37a;font-weight:800;letter-spacing:.1em;line-height:1.15;text-shadow:0 0 10px #ffc75a55}
.mini .mini-state.wait{color:#f6c692}
.mini .mini-state.bad{color:#ffb3a3}
.mini .mini-badge{display:inline-block;margin-left:8px;padding:0 8px;border:1px solid #ffffff2a;border-radius:10px;color:#c3d1e2;font-size:18px;font-weight:400;vertical-align:2px}
.mini strong{font-size:32px}
.mini span{font-size:22px}
.mini .mini-label{font-size:22px}
.track-card .shiny-line{display:flex;align-items:baseline;gap:8px;margin:5px 0 4px;color:#f6c692;font-size:16px;font-weight:700;line-height:1.25}
.track-card .shiny-cur{color:#d7e3f2;font-size:14px;font-weight:600;margin-left:0}
.track-card .shiny-target{color:#ffd37a;font-size:19px;font-weight:800;letter-spacing:.02em}
.track-card .shiny-k{color:#9fb1c7;font-size:11px;font-weight:400}
.track-card .shiny-now{display:inline-block;color:#ffd37a;font-size:28px;font-weight:800;letter-spacing:.12em;line-height:1;text-shadow:0 0 12px #ffc75a66}
.current-shiny-line{display:flex;align-items:baseline;gap:7px;flex-wrap:wrap;margin:0 0 8px;padding:8px 10px;border:1px solid #f6c69233;border-radius:10px;background:#f6c6920d;color:#f6c692;font-size:13px;font-weight:700}
.current-shiny-line .sep{color:#9fb1c7}
.current-shiny-line .line-k{color:#9fb1c7;font-size:11px;font-weight:400}
.current-shiny-line.now{border-color:#ffd37a66;background:#ffd37a12}
.current-shiny-line .next-shiny{color:#ffd37a;font-size:22px;font-weight:800;line-height:1.15;text-shadow:0 0 10px #ffc75a33}
.current-shiny-line .shiny-now{font-size:22px}
.test-row{display:flex;gap:7px;align-items:center;flex-wrap:wrap}
.setting-row{display:flex;align-items:center;gap:10px;margin-top:10px;padding-top:9px;border-top:1px solid #ffffff14;font-size:12px;color:#c3d1e2}
.setting-row input[type="range"]{flex:1;min-width:80px;accent-color:#75ead1}
.setting-row .scale-value{font-size:12px;color:#f6c692;min-width:42px;text-align:right}
.test-row input{color:#e9eef8;background:#0f1928;border:1px solid #ffffff22;border-radius:9px;padding:7px 8px}
.test-row input#test-id{flex:1;min-width:110px}
.test-row input#test-lead{width:64px;text-align:center}
.test-target-row{display:grid;grid-template-columns:1.5fr .7fr .9fr;gap:7px;align-items:end;margin-top:10px;padding-top:9px;border-top:1px solid #ffffff12}
.test-target-row .field{margin-bottom:0;font-size:10px}
.test-target-row select,.test-target-row input{width:100%;min-width:0;color:#e9eef8;background:#0f1928;border:1px solid #ffffff22;border-radius:9px;padding:7px 8px;font-size:11px}
.test-target-row button{grid-column:1/-1;justify-self:end;padding:6px 10px;border:1px solid #2f6b55;border-radius:8px;background:#123a2c;color:#75ead1}
.plan-wrap{margin-top:9px;border-top:1px solid #ffffff12;padding-top:7px;display:flex;flex-direction:column;gap:5px}
.plan-line{display:flex;align-items:center;gap:6px;padding:5px 6px;border-radius:8px;background:#ffffff05;font-size:11px}
.plan-line:first-child{background:#75ead110;color:#bff8ea}
.plan-line .plan-main{flex:1;min-width:0;line-height:1.5}
.plan-line .plan-p{flex:0 0 auto;color:#75ead1;font-weight:700;font-variant-numeric:tabular-nums}
.plan-line button{flex:0 0 auto}
.next-row{cursor:pointer}
.next-row:hover{border-color:#75ead166}
.collapse-group{margin-bottom:10px}
.collapse-head{width:100%;display:flex;align-items:center;justify-content:space-between;gap:8px;padding:9px 12px;margin:0 0 8px;border:1px solid var(--line);border-radius:12px;background:#ffffff04;color:#dce7f5;font:inherit;font-size:12px;font-weight:600;cursor:pointer}
.collapse-head:hover{border-color:#75ead166;background:#75ead108}
.collapse-head .collapse-arrow{font-size:11px;color:var(--muted);font-weight:400}
.filter-card .collapse-head{margin-bottom:0}
.filter-body{padding-top:10px}
`;
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const num=v=>Number(v||0).toLocaleString('zh-CN');
  const pct=v=>(100*(v||0)).toFixed(1)+'%';
  const options=(list,value)=>list.map(([key,title])=>`<option value="${key}"${value===key?' selected':''}>${title}</option>`).join('');
  const TABS=['wild','next'];
  const SLOT_LABELS=['无加成','图鉴或树果 · 一种加成','图鉴＋树果 · 双加成'];
  const TYPES=[['normal','一般'],['fire','火'],['water','水'],['electric','电'],['grass','草'],['ice','冰'],['fighting','格斗'],['poison','毒'],['ground','地面'],['flying','飞行'],['psychic','超能'],['bug','虫'],['rock','岩石'],['ghost','幽灵'],['dragon','龙'],['dark','恶'],['steel','钢'],['fairy','妖精']];
  const RARITIES=[['common','常见'],['uncommon','少见'],['rare','稀有'],['legendary','传说'],['unique','独一无二']];
  const CAPTURE_FILTERS=[['all','全部结果'],['success','预计能捕获'],['fail','预计捕获失败'],['duplicate','按重复精灵结算'],['blocked','捕获条件未满足'],['unknown','暂无法判断']];
  const SORTS=[['wait','再挂场次（少→多）'],['chance','出现概率（高→低）'],['share','池内占比（高→低）'],['route','章节/路线']];

  function filterRows(rows,settings={}){
    return rows.filter(r=>(!settings.nextMissing||!r.owned)&&
      (!settings.nextShare100||((Array.isArray(r.plans)?r.plans:[]).some(p=>Number.isFinite(Number(p.share))&&Number(p.share)>=0.999)||(Number.isFinite(Number(r.share))&&Number(r.share)>=0.999)))&&
      (!settings.nextType||settings.nextType==='all'||(r.types||[]).includes(settings.nextType))&&
      (!settings.nextRarity||settings.nextRarity==='all'||r.rarity===settings.nextRarity)&&
      (!settings.nextCapture||settings.nextCapture==='all'||(settings.nextCapture==='blocked'?['settings','full'].includes(r.capture?.status):settings.nextCapture==='unknown'?(!r.capture?.status||r.capture.status==='unknown'):r.capture?.status===settings.nextCapture)));
  }
  function captureLine(c,gold){
    if(!c)return '';
    const cls=c.status==='success'?'good':c.status==='fail'?'bad':'';
    return `<div class="catch-line"><span class="hunt-result ${cls}">${esc(c.label||'暂无法预测')}</span>${Number.isFinite(c.prob)?`<small>当前捕获率 ${pct(c.prob)} · 加成 ×${esc(c.mult)}</small>`:''}${gold?`<small style="color:#75ead1">改用金色蔓莓果 ×1.5：预计能捕获</small>`:''}</div>`;
  }

  function create(host,config) {
    const root=host.attachShadow({mode:'open'});
    root.innerHTML=`<style>${css}</style><style>${extraCss}</style><link rel="stylesheet" href="${chrome.runtime.getURL('road-shiny/theme.css')}"><section class="shell"><header class="header"><div class="heading"><b>闪位追踪</b></div><button class="icon minimize" title="最小化" aria-label="最小化">−</button></header><nav class="nav" aria-label="功能"><button class="tab" data-tab="wild">闪位序列</button><button class="tab" data-tab="next">闪位候选</button></nav><div class="toolbar"><span class="status"><i class="dot"></i><span class="stamp">正在读取本地存档</span></span><button class="text-button refresh">刷新 ↻</button></div><div class="build-warning" hidden><span class="build-note"></span><button class="text-button verify-build" type="button">适配</button></div><main class="scroll" aria-live="polite"></main><footer class="footer"><span>预测只读 · 自动切换可暂停</span><span class="data-version">数据适配 · v10</span></footer></section><button class="mini" hidden title="点击恢复，拖动移动" aria-label="恢复预测助手"><strong>✧</strong><span class="mini-label">旅伴预测</span></button>`;
    const $=s=>root.querySelector(s);
    const state={tab:'wild',limit:3,nextType:'all',nextRarity:'all',nextCapture:'all',nextMissing:false,nextShare100:false,nextAll:false,nextBonus:'double',nextSort:'wait',autoOpen:true,filterOpen:false,fontScale:1,search:'',searchRows:null,searchMsg:'',openPlanId:null,plans:{},kView:'',kRows:null,kMsg:'',testId:'',testLead:15,testCity:'',testGrass:1,testTargetLead:0,feedTestKey:'',...config.prefs};
    if(!SORTS.some(([key])=>key===state.nextSort))state.nextSort='wait';
    /* 加成口径已固定双加成：旧存档里的 nextBonus 只清掉，不再有下拉。 */
    delete state.nextBonus;
    /* K 视图和搜索都是临时状态：不从旧 prefs 恢复，避免旧的 kView 把搜索挡在下面。*/
    state.kView='';state.kRows=null;state.kMsg='';
    if(typeof state.autoOpen!=='boolean')state.autoOpen=true;
    if(typeof state.filterOpen!=='boolean')state.filterOpen=false;
    state.fontScale=Math.min(1,Math.max(.5,Number(state.fontScale)||1));
    if(!TABS.includes(state.tab))state.tab='wild';
    let data=null,error='',busy=false,destroyed=false,actionBusy=false,localNote='',composing=false;
    let pinTopUntil=0;   // 点追踪后的一小段时间内，重绘也强制 .scroll 回顶
    function change(p){
      Object.assign(state,p);
      const {search,searchRows,searchMsg,openPlanId,plans,kRows,kMsg,kView,nextBonus,...prefs}=state;
      config.onPrefs?.({...prefs});
      render();
    }
    function applyScale(){
      const scale=Math.min(1,Math.max(.5,Number(state.fontScale)||1));
      const shell=$('.shell'),mini=$('.mini');
      /* 只缩放最小化卡片；展开面板始终按原字号显示。 */
      if(shell)shell.style.zoom='';
      if(mini)mini.style.zoom=String(scale);
    }
    const waitStart=()=>Number(data?.wild?.start);
    function waitOfPlan(p){
      const start=waitStart(),entry=Number(p&&p.entryK);
      return Number.isFinite(start)&&Number.isFinite(entry)?entry-start:Infinity;
    }
    function waitOfRow(r){
      if(Number.isFinite(Number(r&&r.wait)))return Number(r.wait);
      const ws=(r&&Array.isArray(r.plans)?r.plans:[]).map(waitOfPlan).filter(Number.isFinite);
      if(ws.length)return Math.min(...ws);
      const start=waitStart(),k=Number(r&&r.k),restart=Number(r&&r.restart);
      return Number.isFinite(start)&&Number.isFinite(k)&&Number.isFinite(restart)?k-restart+1-start:Infinity;
    }
    function maxOf(r,key){
      const vals=(r&&Array.isArray(r.plans)?r.plans:[]).map(p=>Number(p&&p[key])).filter(Number.isFinite);
      if(vals.length)return Math.max(...vals);
      if(key==='p'&&Number.isFinite(Number(r&&r.chance)))return Number(r.chance);
      return Number(r&&r[key]);
    }
    function sortPlans(input){
      const plans=Array.isArray(input)?input.slice():[];
      return plans.sort((a,b)=>{
        if(state.nextSort==='chance')return (Number(b.p)||0)-(Number(a.p)||0)||waitOfPlan(a)-waitOfPlan(b);
        if(state.nextSort==='share')return (Number(b.share)||0)-(Number(a.share)||0)||(Number(b.p)||0)-(Number(a.p)||0);
        if(state.nextSort==='route')return (Number(a.ch)-Number(b.ch))||(Number(a.route)-Number(b.route))||(Number(b.p)||0)-(Number(a.p)||0);
        return waitOfPlan(a)-waitOfPlan(b)||(Number(b.p)||0)-(Number(a.p)||0);
      });
    }
    function sortRows(input){
      return (Array.isArray(input)?input.slice():[]).sort((a,b)=>{
        if(state.nextSort==='chance')return maxOf(b,'p')-maxOf(a,'p')||waitOfRow(a)-waitOfRow(b);
        if(state.nextSort==='share')return maxOf(b,'share')-maxOf(a,'share')||maxOf(b,'p')-maxOf(a,'p');
        if(state.nextSort==='route')return String(a.region||'').localeCompare(String(b.region||''),'zh')||(Number(a.ch)-Number(b.ch))||waitOfRow(a)-waitOfRow(b);
        return waitOfRow(a)-waitOfRow(b)||(Number(b.chance)||0)-(Number(a.chance)||0);
      });
    }
    const note=s=>`<p class="note">${s}</p>`;
    const empty=(title,text)=>`<div class="card empty"><div class="symbol">◇</div><b>${title}</b><div class="muted small">${text}</div></div>`;
    const chips=(list,unit)=>`<div class="positions">${list.slice(0,state.limit).map(n=>`<span class="position"><small>第</small>${num(n)}<small>${unit}</small></span>`).join('')}</div>`;
    const banner=()=>{
      const bits=[];
      if(data?.soft)bits.push(esc(data.soft));
      if(data?.compat)bits.push(esc(data.compat));
      return bits.length?`<p class="note" style="color:#f6c692">${bits.join('<br>')}</p>`:'';
    };

    function hashNote(){
      const h=data?.hash;
      if(!h)return '';
      if(!h.total)return note('序列自检：存档里还没有带野外序号的闪光，暂时无法核对哈希公式。抓到第一只野外闪光后会自动验证。');
      if(h.verified)return note(`序列自检：存档里 ${h.total} 只带野外序号的闪光全部符合公式（wk → 哈希 &lt; 1/512）。本版本的哈希算法与预测所用一致。`);
      const sample=(h.fail||[]).slice(0,3).map(x=>`#${x.id}·wk ${x.wk}`).join('、');
      return `<p class="note" style="color:#f6c692">序列自检：${h.total} 只里有 ${h.total-h.pass} 只不符合公式（${esc(sample)}）。若它们来自游走神兽或特殊事件则属正常；否则说明哈希算法已变，闪位序列不可信。</p>`;
    }

    /* 生效中的树果：让人一眼看出稀有/图鉴加成是否还在 */
    function buffHint(){
      const list=(data?.buffs||[]).filter(b=>b.family==='rare'||b.family==='dex');
      if(!list.length)return '';
      return note('生效中：'+list.map(b=>esc(b.label)+'·'+esc(b.name)+'（剩 '+b.left+' 分钟）').join(' · '));
    }
    function shinyHint(){
      const s=data?.shiny;
      if(!s)return '';
      const one=v=>'1 / '+Math.round(1/v);
      if(s.active){
        const left=Math.max(0,Math.round((s.until-Date.now())/60000));
        return note('闪光浆果生效中（'+esc(s.key)+'，约剩 '+left+' 分钟）· 当前 '+one(s.rateNow)+'；到期后闪位会重算。');
      }
      return note('未用闪光树果 · 当前 '+one(s.rateNow)+'；用星桃果后 '+one(s.rateWith)+'（闪位会重算，位置会变）。');
    }
    function wild() {
      const d=data.wild;
      return `${banner()}<div class="options"><span class="muted small">下一次野外序号 K = ${num(d.start)}</span><select id="limit" aria-label="预测数量"><option value="3" ${state.limit===3?'selected':''}>显示 3 个位置</option><option value="10" ${state.limit===10?'selected':''}>显示 10 个位置</option></select></div>${d.lists.map((list,i)=>`<div class="card ${i===0?'highlight':''}"><h3>${SLOT_LABELS[i]}<span class="badge ${i===0?'green':''}">1 / ${[2048,1024,512][i]}</span></h3>${chips(list,'次')}</div>`).join('')}${shinyHint()}${hashNote()}${d.fallback?note('存档尚未初始化 wildN：按游戏相同的 battles 回退规则计算，实际初始化后会自动更新。'):''}${note('从下一次生成的普通野外精灵开始计数，不是地图步数，也不是抓到的数量。现有遭遇已占位；走路、训练家战不计。突袭、传说区域、游走神兽不走此序列。')}${note('三条列表是条件预测：一种加成可来自地区图鉴集齐或野外闪光树果。请按遭遇发生时实际生效的加成判断；树果自动补充可在追踪设置开启。换地区或树果到期后条件可能改变。')}`;
    }

    /* 稀有果对照：只列与当前的差异 */
    function altBlock(n){
      const list=n?.altBerries;
      if(!list||!list.length)return '';
      const rows=list.map(a=>{
        const head='<div style="margin:10px 0 3px"><b class="small" style="color:'+(a.current?'#75ead1':'#dce7f5')+'">'+esc(a.name)+(a.current?'（当前）':'')+'</b><span class="muted small"> · '+a.total+' 种</span></div>';
        if(a.current)return head;
        const parts=[];
        if(a.addedCount)parts.push('<div class="small" style="color:#75ead1">多 '+a.addedCount+' 种：'+a.added.map(esc).join('、')+(a.addedCount>a.added.length?'…':'')+'</div>');
        if(a.removedCount)parts.push('<div class="small" style="color:#f6c692">少 '+a.removedCount+' 种：'+a.removed.map(esc).join('、')+(a.removedCount>a.removed.length?'…':'')+'</div>');
        return head+(parts.join('')||'<div class="small muted">无差异</div>');
      }).join('');
      return '<div class="card"><h3>稀有果对照<span class="badge">仅预计能捕获 · 仅显示差异</span></h3>'+rows+'</div>';
    }
    /* 校准样本：浮层表单，避免 prompt 被拦且不受面板重绘影响 */
    let calibMsg="";
    /* 页面刷新后把已有样本数读回来，避免看起来像丢了 */
    try{ config.action({type:'listSamples'}).then(function(list){ if(list&&list.length) calibMsg="已记录 "+list.length+" 条"; }).catch(function(){}); }catch(e){}
    function calibForm(k, rows, allRows){
      const old=document.getElementById("calib-modal"); if(old) old.remove();
      const box=document.createElement("div");
      box.id="calib-modal";
      box.style.cssText="position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147483647;background:#121a24;border:1px solid #2a3a4d;border-radius:10px;padding:14px;width:280px;color:#dce7f5;font:13px/1.5 -apple-system,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5)";
      box.innerHTML='<div style="margin-bottom:8px;font-weight:600">记录一条样本（K '+k+'，对错都记）</div>'
        +'<input id="calib-route" placeholder="地点，例如 娑罗市" style="width:100%;margin-bottom:6px;padding:6px;background:#0d141c;border:1px solid #2a3a4d;border-radius:6px;color:#dce7f5;box-sizing:border-box">'
        +'<div id="calib-hint" style="margin:-4px 0 8px;color:#8fa3b8;font-size:12px"></div>'
        +'<input id="calib-actual" placeholder="实际遇到的精灵" style="width:100%;margin-bottom:10px;padding:6px;background:#0d141c;border:1px solid #2a3a4d;border-radius:6px;color:#dce7f5;box-sizing:border-box">'
        +'<div style="display:flex;gap:8px;justify-content:flex-end"><button id="calib-cancel" style="padding:6px 12px;border-radius:6px;border:1px solid #2a3a4d;background:#0d141c;color:#dce7f5;cursor:pointer">取消</button><button id="calib-save" style="padding:6px 12px;border-radius:6px;border:1px solid #2f6b55;background:#123a2c;color:#75ead1;cursor:pointer">保存</button></div>';
      document.body.appendChild(box);
      const routeEl=document.getElementById("calib-route");
      const hintEl=document.getElementById("calib-hint");
      /* 同名路线（关都/丰缘/合众都有 20号道路）要能区分，按「地区·章节·地图」匹配 */
      /* 按分隔符拆词，所有词都出现在「地区·章节·地图」里才算匹配 */
      const matchRows=q=>{
        if(!q) return [];
        const toks=String(q).split(/[·・\s\/,，、]+/).map(x=>x.trim()).filter(Boolean);
        if(!toks.length) return [];
        return (allRows||rows||[]).filter(r=>{
          const full=String(r.region||"")+"·"+String(r.chapter||"")+"·"+String(r.map||"");
          return toks.every(t=>full.indexOf(t)>=0);
        });
      };
      const showHint=()=>{ if(!hintEl) return; const q=(routeEl.value||"").trim(); const m=matchRows(q); if(!q){ hintEl.textContent="可填地区名区分，例如 合众·20号道路"; return; } if(!m.length){ hintEl.textContent="没匹配到这条候选里的地点"; return; } if(m.length===1){ const h=m[0]; hintEl.textContent="预测：" + h.name + (h.share!=null?("（池内占比 "+(h.share*100).toFixed(1)+"%）"):""); return; } hintEl.textContent="匹配到 "+m.length+" 处，请补充地区：" + m.slice(0,3).map(r=>r.region+"·"+r.map+"="+r.name).join("  "); };
      if(routeEl) routeEl.addEventListener("input", showHint);
      showHint();
      if(routeEl) routeEl.focus();
      document.getElementById("calib-cancel").onclick=()=>box.remove();
      document.getElementById("calib-save").onclick=async()=>{
        const route=(document.getElementById("calib-route").value||"").trim();
        const actual=(document.getElementById("calib-actual").value||"").trim();
        if(!route||!actual){ return; }
        const m=matchRows(route);
        if(m.length!==1){ if(hintEl) hintEl.textContent = m.length?("匹配到 "+m.length+" 处，请补充地区名（如 合众·"+m[0].map+"）"):"没匹配到地点，样本未保存"; return; }
        const hit=m[0];
        let total=0;
        try{ const bb=(data&&data.buffs)||[]; total=await config.action({type:'addSample',sample:{k:k, route:route, region:hit.region, chapter:hit.chapter, map:hit.map, predicted:hit.name, share:hit.share==null?null:+hit.share.toFixed(4), actual:actual, buffs:bb.map(x=>x.name), rate:(data&&data.next&&data.next.rate)||null}}); }
        catch(e){ box.remove(); calibMsg="保存失败："+e.message; return; }
        box.remove();
        calibMsg="已记录 "+total+" 条";
      };
    }
    /* 显示样本：弹窗里放只读文本域，可直接全选复制，绕开控制台上下文问题 */
    async function calibShow(){
      const list = await config.action({type:'listSamples'});
      if(!list.length){ calibMsg="还没有样本，先点「记录结果」"; return; }
      const txt = JSON.stringify(list.map(x=>({k:x.k,route:x.route,region:x.region||"",chapter:x.chapter||"",map:x.map||"",predicted:x.predicted,actual:x.actual})), null, 1);
      const old=document.getElementById("calib-modal"); if(old) old.remove();
      const box=document.createElement("div");
      box.id="calib-modal";
      box.style.cssText="position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147483647;background:#121a24;border:1px solid #2a3a4d;border-radius:10px;padding:14px;width:460px;max-width:90vw;color:#dce7f5;font:13px/1.5 -apple-system,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5)";
      box.innerHTML='<div style="margin-bottom:8px;font-weight:600">已记录 '+list.length+' 条（全选复制后发我）</div>'
        +'<textarea id="calib-out" readonly style="width:100%;height:220px;padding:8px;background:#0d141c;border:1px solid #2a3a4d;border-radius:6px;color:#8fa3b8;font:12px/1.5 monospace;box-sizing:border-box;resize:vertical"></textarea>'
        +'<div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px"><button id="calib-doCopy" style="padding:6px 12px;border-radius:6px;border:1px solid #2f6b55;background:#123a2c;color:#75ead1;cursor:pointer">复制</button><button id="calib-close" style="padding:6px 12px;border-radius:6px;border:1px solid #2a3a4d;background:#0d141c;color:#dce7f5;cursor:pointer">关闭</button></div>';
      document.body.appendChild(box);
      const ta=document.getElementById("calib-out");
      ta.value=txt; ta.focus(); ta.select();
      document.getElementById("calib-close").onclick=()=>box.remove();
      document.getElementById("calib-doCopy").onclick=async()=>{
        ta.select();
        try{ await navigator.clipboard.writeText(txt); calibMsg="已复制 "+list.length+" 条"; }
        catch(e){ try{ document.execCommand("copy"); calibMsg="已复制 "+list.length+" 条"; }catch(e2){ calibMsg="请手动 Ctrl+C"; } }
      };
    }
    const planKey=r=>String(r.id)+':'+String(r.k);
    const rowsFor=()=>state.searchRows!==null?state.searchRows:(data?.next?.rows||[]);
    const plansFor=r=>state.plans[planKey(r)]||r.plans||(rowsFor().find(x=>Number(x.id)===Number(r.id)&&Number(x.k)===Number(r.k))?.plans)||[];
    const PHASE_LABEL={day:'白天',morning:'早晨',night:'夜晚'};
    const conditionLabel=v=>v?(data?.labels?.conditions?.[v]||v):'';
    /* 手动勾选只保留三种：金色蔓莓（捕获）、龙睛（金钱）、凤梨（经验）；
     * 稀有果（樱子/墨莓/蕉香）交给「追踪目标推荐果子」自动吃，不在这里选。*/
    const FEED_ZH={'golden-razz-berry':'金色蔓莓果','lansat-berry':'龙睛果','pinap-berry':'凤梨果'};
    /* 测试喂食栏暂时关闭（执行层已验证）；底层 PCTAuto.testFeed 保留备用。
    const FEED_TEST_ZH={...FEED_ZH,'razz-berry':'蔓莓果','cheri-berry':'樱子果','bluk-berry':'墨莓果','nanab-berry':'蕉香果','enigma-berry':'谜芝果','starf-berry':'星桃果'};
    */
    const SEASON_LABEL={spring:'春',summer:'夏',autumn:'秋',winter:'冬'};
    const TIDE_LABEL={low:'低潮',high:'高潮'};

    function cnOrdinal(n){
      const cn=['零','一','二','三','四','五','六','七','八','九','十'];
      const x=Number(n);
      if(!Number.isFinite(x)||x<0) return '';
      if(x<=10) return cn[x];
      if(x<20) return '十'+(x%10?cn[x%10]:'');
      if(x<100) return cn[Math.floor(x/10)]+'十'+(x%10?cn[x%10]:'');
      return String(x);
    }
    /* 以实时下一闪（固定双加成）为第 1 个，把绝对 K 显示成下一闪/第二闪/第三闪…… */
    function shinyOrdinal(k){
      const kk=Number(k), cur=Number(data?.nextDefault?.k ?? data?.next?.k);
      if(!Number.isFinite(kk)||!Number.isFinite(cur)) return '';
      const raw=Array.isArray(data?.ks)?data.ks.map(Number).filter(Number.isFinite):[];
      const future=[...new Set([cur,...raw,kk])].filter(x=>x>=cur).sort((a,b)=>a-b);
      const idx=future.indexOf(kk);
      if(idx<0) return '';
      return idx===0?'下一闪':'第'+cnOrdinal(idx+1)+'闪';
    }
    function planLine(p,i,r){
      const phase=PHASE_LABEL[p.phase]||p.phase||'';
      const season=SEASON_LABEL[p.season]||p.season||'';
      const tide=p.tide?(' · '+(TIDE_LABEL[p.tide]||p.tide)):'';
      const kind=p.kindLabel||(p.kind&&data?.labels?.phenomLabels?.[p.kind])||p.kind||'';
      const start=Number(data?.wild?.start);
      const entry=Number(p.entryK);
      const wait=Number.isFinite(start)&&Number.isFinite(entry)?entry-start:null;
      /* 进入点已经过去（wait<0）就是迟了：不再显示“现在进入”，也不允许再点追踪。*/
      const late=wait!=null&&wait<0;
      const when=wait==null?`进入第 ${num(p.entryK)} 次`:(late?`<span style="color:#f6c692">迟了 ${num(-wait)} 场</span>`:(wait>0?`再挂 ${num(wait)} 场`:'现在进入'));
      const share=p.share==null?'':` · <span title="池内占比：本次遭遇池里该物种的权重占比；100% 表示这个池只有它">池内占比 ${pct(p.share)}</span>`;
      /* 追踪按钮带上方案的身份（K/章/重开/进入点/现象类型），避免只靠下标取错方案。*/
      const ident=`data-track-k="${esc(p.K)}" data-track-ch="${esc(p.ch)}" data-track-restart="${esc(p.restart)}" data-track-entry="${esc(p.entryK)}" data-track-kind="${esc(p.kind||'')}"`;
      const ord=shinyOrdinal(p.K);
      return `<div class="plan-line"><div class="plan-main"><b>${ord?esc(ord)+' · ':''}${locLabel(p.ch,p.routeName||p.map,p.chapter,p.regionName)}</b><br><span class="small muted">${esc(phase)} · ${esc(season)}${p.weather?' · '+esc(conditionLabel(p.weather)):''}${esc(tide)}${kind?' · '+esc(kind):''}${share} · 重开 ${num(p.restart)} · ${when}</span></div><span class="plan-p" title="方案概率：这个闪位在该节点出目标的综合概率（闪位 × 现象节点 × 池内占比）">${pct(p.p)}</span><button class="text-button" data-track-plan="${i}" data-track-id="${r.id}" ${ident} type="button"${late?' disabled title="进入点已经过去，这条迟了；请选别的方案"':''}>追踪</button></div>`;
    }
    /* 稀有果提示：沿用「稀有果对照」的 only/tier/mult 口径。
     * 搜索结果里写成“必吃X果才出”，普通候选仍保留原来的推荐文案。*/
    function berryHintLine(r){
      const list=r.berryHints||[];
      if(!list.length)return '';
      const detail=b=>[b.only?('只留'+(b.only==='common'?'常见':b.only)):(b.mult?'×'+b.mult:''),b.replaceName?('覆盖 '+esc(b.replaceName)):''].filter(Boolean).join(' · ');
      const text=state.searchRows!==null
        ? list.map(b=>`必吃${esc(b.name)}才出${detail(b)?'（'+detail(b)+'）':''}`).join(' · ')
        : '推荐果子：'+list.map(b=>esc(b.name)+(detail(b)?' · '+detail(b):'')).join(' · ');
      return `<div class="note" style="color:#75ead1">${text}</div>`;
    }
    function candidateCard(r){
      const plans=sortPlans(plansFor(r)), open=String(state.openPlanId)===planKey(r);
      const qIdx=(Array.isArray(data?.queue?.queue)?data.queue.queue:[]).findIndex(p=>Number(p.K)===Number(r.k));
      const ord=shinyOrdinal(r.k);
      const planBlock=`<div style="display:flex;justify-content:flex-end;gap:8px;margin-top:6px"><button class="text-button" data-plan-toggle="${planKey(r)}" type="button">${open?'收起方案':(plans.length?'选择方案（'+plans.length+'）':'读取方案')}</button></div>${open?`<div class="plan-wrap">${plans.length?plans.map((p,i)=>planLine(p,i,r)).join(''):'<div class="small muted">没有读到可用方案</div>'}</div>`:''}`;
      return `<div class="card next-row" data-id="${r.id}" data-k="${r.k}"><h3>${esc(r.name)}<span class="badge ${!r.owned?'green':''}">${r.owned?'已有闪光':'尚无闪光'}</span></h3><div class="start-badges">${(r.types||[]).map(t=>`<span class="badge">${esc(TYPES.find(x=>x[0]===t)?.[1]||t)}</span>`).join('')}<span class="badge">${esc(RARITIES.find(x=>x[0]===r.rarity)?.[1]||'稀有度待读取')}</span></div><div class="small">${esc((r.region||'')+' · '+(r.chapter||'')+' · '+(r.map||''))}${(state.kView||state.searchRows!==null)?' · '+(ord?ord+' · ':'')+'k='+num(Number(r.k)):''}${r.kind?' · '+esc(r.kindLabel||r.kind):''}${plans.length>1?' · 同种 '+plans.length+' 个方案':''}${qIdx>=0?' · <span style="color:#75ead1">队列第 '+(qIdx+1)+' 个</span>':''}</div><div class="note">${r.share!=null?"本次预测 "+esc(r.name)+" · 池内占比 "+(r.share*100).toFixed(1)+"%":(r.chance>=0.999?"该闪位必定遇到":("遇到概率 "+(r.chance*100).toFixed(2)+"%"))} · 闪位剩 ${num(r.restart)} 次时重开本章<br>${esc(r.conditions||'')}${r.phenomNode?'<br><span style="color:#f6c692">需先刷出'+esc((data?.labels?.phenomLabels?.[r.kind])||r.kind)+'节点，单次重开约 '+(r.phenomNode*100).toFixed(2)+'%</span>':''}${r.itemRisk?'<br><span style="color:#f6c692">本章现象节点约 '+(r.itemRisk*100).toFixed(1)+'% 概率被道具化，若在目标格之前会提前 1 格</span>':''}</div>${captureLine(r.capture,r.captureGold)}${berryHintLine(r)}${r.dexHint?`<div class="note" style="color:#9fb7c9">图鉴加成：${esc(r.dexHint.name)} ×${esc(r.dexHint.mult)}（仅提示，不自动喂）</div>`:''}${planBlock}</div>`;
    }
    /* 接力 / 自动吃果子：统一放在设置栏里、「📋 复制切换日志」上方 */
    function feedSettings(){
      const q=data?.queue||{};
      const feed=q.feed||{on:false,items:{}};
      const active=Array.isArray(q.feedActive)?q.feedActive:[];
      const feedChecks=Object.keys(FEED_ZH).map(k=>`<label class="check" style="display:inline-flex;margin:2px 12px 2px 0;white-space:nowrap"><input type="checkbox" data-feed-item="${k}"${feed.items&&feed.items[k]?' checked':''}>${FEED_ZH[k]}${active.includes(k)?'<span class="badge green">生效中</span>':''}</label>`).join('');
      /* 测试喂食栏暂时关闭；底层 PCTAuto.testFeed 保留备用。
      const bag=Array.isArray(q.feedBag)?q.feedBag:[];
      const bagQty=new Map(bag.map(it=>[String(it.key), Number(it.qty)||0]));
      const testKeys=(bag.length?bag.map(it=>String(it.key)):Object.keys(FEED_TEST_ZH)).filter(k=>FEED_TEST_ZH[k]);
      const selectedTest=testKeys.includes(String(state.feedTestKey))?String(state.feedTestKey):(testKeys[0]||'');
      const testOptions=testKeys.length?testKeys.map(k=>`<option value="${k}"${k===selectedTest?' selected':''}>${esc(FEED_TEST_ZH[k])}${bag.length?' · 库存 '+bagQty.get(k):' · 背包未读取'}</option>`).join(''):'<option value="">没有可测试的果子</option>';
      */
      return `<div style="margin-top:10px;border-top:1px solid #1f2c3c;padding-top:8px"><label class="check"><input id="relay-on" type="checkbox"${q.relay?' checked':''}>完成后自动接力（队列空时：未持有 · 预计能捕获 · 池内占比最高）</label><label class="check" style="margin-top:8px"><input id="feed-on" type="checkbox"${feed.on?' checked':''}>自动吃果子（普通果剩余不足 1 小时自动续；约 3 分钟检查一次）</label><div style="margin:6px 0 2px">${feedChecks}</div><label class="check" style="margin-top:4px"><input id="feed-starf" type="checkbox"${feed.starfKeep!==false?' checked':''}>星桃果接力：剩 ≤50 次时每前进 1 场检测，未生效就补 1 个（会重算序列，追踪自动改方案）</label><label class="check" style="margin-top:4px"><input id="feed-hints" type="checkbox"${feed.hintFeed!==false?' checked':''}>剩 ≤50 次时自动吃追踪目标的推荐果子（常见→樱子 / 少见→墨莓 / 稀有→蕉香）</label><p class="note">追踪进行中常规勾选可补捕获/经验/金钱类，稀有、图鉴类只走 ≤50 次推荐通道；和当前生效的不是同一颗时会覆盖掉当前那颗。普通果不再等到期，剩余不足 1 小时会补 1 个续上。</p><p class="note">状态：${esc(feed.note||'未开启')}</p></div>`;
    }
    function fastSettings(){
      const f=data?.fast||{};
      const opts=Array.isArray(f.options)?f.options:[];
      const cur=f.ch;
      const list=opts.length?opts.map(o=>`<option value="${o.ch}"${Number(o.ch)===Number(cur)?' selected':''}>${esc(o.label||('第 '+(o.ch+1)+' 章'))}</option>`).join(''):'<option value="">没有已解锁的野生章节</option>';
      return `<div style="margin-top:10px;border-top:1px solid #1f2c3c;padding-top:8px"><label class="check"><input id="fast-on" type="checkbox"${f.on?' checked':''}>快速刷（只打连续草丛；商店/精灵中心/问号也打；遇训练家/道馆重开本章）</label><div class="setting-row"><span>刷图章节</span><select id="fast-ch"${opts.length?'':' disabled'}>${list}</select></div><p class="note">${esc(f.status||'未开启')}${f.chapter?' · '+esc(f.chapter):''}</p></div>`;
    }
    /* 节点诊断测试栏暂时关闭；底层 nodeProbe/poolProbe 和自动池日志保留。
    function probeSettings(){
      const p=data?.probe||{};
      return `<div style="margin-top:10px;border-top:1px solid #1f2c3c;padding-top:8px"><div style="font-weight:600;margin-bottom:5px">🧪 节点诊断（只读）</div><label class="check"><input id="node-probe-on" type="checkbox"${p.on?' checked':''}>自动记录当前节点变化</label><div class="setting-row" style="justify-content:flex-start;gap:10px;margin-top:6px"><button class="text-button" id="node-probe-now" type="button">打印当前节点</button><button class="text-button" id="pool-probe-now" type="button">打印目标池</button><span class="note" id="node-probe-note" style="margin:0">${esc(p.note||'未开启')}</span></div><p class="note">不会替你点节点或重开。关闭自动追踪/快速刷后，在游戏里正常过节点；每次节点变化会在控制台打印 [PCT-NODE]，包含 type、kind、name 和前后节点。切换章节后检测目标草丛时，会自动打印 [PCT-POOL]：目标池及前、后一片草丛池；也可点「打印目标池」。</p></div>`;
    }
    */
    function autoCard(){
      const on=data?.auto!==false;
      const scale=Math.round((Number(state.fontScale)||1)*100);
      return `<div class="card"><label class="check"><input id="auto-track" type="checkbox"${on?' checked':''}>自动追踪（只选章/重开，仅负责选章和重开）</label><div class="setting-row"><span>最小化卡片缩放</span><input id="ui-scale" type="range" min="50" max="100" step="5" value="${scale}"><b id="ui-scale-value" class="scale-value">${scale}%</b></div><p class="note">预切换固定提前 ${num(data?.prepLead||2)} 场；只在 need&lt;=0 的瞬间进，不提前、不等待；重新开始失败才会重试 5 次。搜索非候选精灵也可点「追踪」。</p>${fastSettings()}${feedSettings()}<div class="setting-row" style="justify-content:flex-start;gap:10px;flex-wrap:wrap"><button class="text-button" id="copy-debug" type="button">📋 复制切换日志</button><label class="check" style="margin:0"><input id="logfile-auto" type="checkbox"${(data?.logStatus?.auto===false)?'':' checked'}>自动写日志</label><button class="text-button" id="logfile-dir" type="button">选择保存位置</button><button class="text-button" id="logfile-copy" type="button">复制当前日志</button><span class="note" id="logfile-note" style="margin:0">${esc(logStatusText())}</span></div><button class="text-button" id="node-dump-now" type="button">🔍 抓取节点</button><span class="note" id="node-dump-note" style="margin:0"></span></div></div>`;
    }
    function autoTestCards(){
      const open=state.autoOpen!==false;
      return `<div class="collapse-group"><button class="collapse-head" id="auto-test-toggle" type="button"><span>⚙ 设置栏</span><span class="collapse-arrow">${open?'▲ 收起':'▼ 展开'}</span></button>${open?autoCard()+testCard():''}</div>`;
    }
    function grassText(t){
      /* slot 是这条路线内的第几丛；面板要显示整个徽章/章节里的第几丛，
         也就是 restart = 前缀野生节点 + slot。 */
      const global=Number(t.restart);
      if(Number.isFinite(global)&&global>0)return `第 ${num(global)} 个草丛出闪`;
      const off=Number(t.targetOffset);
      if(t.targetOffset!=null&&Number.isFinite(off))return `第 ${num(off+1)} 个草丛出闪`;
      return '出闪草丛待定';
    }
    function locationText(t){
      const loc=chapterInfo(t.chId);
      return [loc.region,loc.name,t.routeName].filter(Boolean).map(esc).join(' · ')||'章节未知';
    }
    /* 统一地点展示：城市（地区）· 章节名 · 街道（路线名），不带章节序号 */
    function locLabel(chId,routeName,chapterName,regionName){
      const loc=chapterInfo(chId);
      return [regionName||loc.region,chapterName||loc.name,routeName].filter(Boolean).map(esc).join(' · ')||'章节未知';
    }
    function shinyTargetHtml(t){
      /* 只改展示：底层 t.K 不变，追踪卡上的“第 XX 个出闪”显示 K+1。 */
      const rawK=Number(t.K), base=Number(t.base);
      if(!Number.isFinite(rawK)) return '';
      const k=rawK+1;
      if(Number.isFinite(base) && base===rawK)
        return `<div class="shiny-line"><span class="shiny-cur">当前 ${num(base)}</span><span class="shiny-now">本次闪</span><span class="shiny-k">第 ${num(rawK)} 个</span></div>`;
      return `<div class="shiny-line">${Number.isFinite(base)?`<span class="shiny-cur">当前 ${num(base)}</span>`:''}<span class="shiny-target">第 ${num(k)} 个出闪</span></div>`;
    }
    function currentShinyLine(){
      /* 顶部下一闪固定按双加成；候选列表的 bonus 筛选不影响这里。 */
      const n=data?.nextDefault||data?.next;
      /* next.k 就是闪点。 */
      const k=Number(n?.k);
      if(!Number.isFinite(k)) return '';
      const wildStart=Number(data?.wild?.start);
      const trackBase=Number(data?.track?.base);
      const cur=Number.isFinite(wildStart)?wildStart:(Number.isFinite(trackBase)?trackBase:null);
      if(cur==null) return '';
      /* 和「闪位序列」一致：列表里的序号是 k-start+1（含当前这一格）。 */
      const gap=Math.max(0,k-cur+1);
      if(cur===k) return `<div class="current-shiny-line now"><span>当前 k=${num(cur)}</span><span class="sep">·</span><span class="shiny-now">本次闪</span><span class="line-k">(k=${num(k)})</span></div>`;
      return `<div class="current-shiny-line"><span>当前 k=${num(cur)}</span><span class="sep">·</span><span class="next-shiny">下一闪 第 ${num(gap)} 场</span><span class="line-k">(k=${num(k)})</span></div>`;
    }
    function trackCard(){
      const t=data?.track;
      if(!t)return '';
      const qLeft=Array.isArray(data?.queue?.queue)?data.queue.queue.length:0;
      const need=t.need==null?'?':Math.max(0,t.need);
      const st=t.done?(t.failed?'⚠ 已结束':'✅ 已切换'):(t.restarted?'已切换':'等待切换');
      const env=data?.trackEnv;
      const envText=env?('当前环境：'+(PHASE_LABEL[env.phase]||env.phase||'—')+(env.weather?' · '+conditionLabel(env.weather):'')+(env.tide?' · '+(TIDE_LABEL[env.tide]||env.tide):'')):'';
      return `<div class="card track-card"><h3>🎯 正在追踪 ${esc(t.name)}<span class="badge green">${st}</span>${t.test?'<span class="badge">测试</span>':''}</h3>${shinyTargetHtml(t)}<div class="small">${locationText(t)} · ${esc(grassText(t))}</div><div class="small">还差 ${need==null?'?':num(need)} 场 · 进入第 ${num(t.entryK)} 次 · <span title="方案概率：这个闪位在该节点出目标的综合概率（闪位 × 现象节点 × 池内占比）">方案概率 ${pct(t.p)}</span>${qLeft?` · 队列 ${qLeft} 个待追`:''}</div>${envText?`<div class="small muted">${esc(envText)}${t.weather&&env&&String(t.weather)!==String(env.weather||'')?'（方案按 '+esc(conditionLabel(t.weather))+' 算）':''}</div>`:''}<div class="note">${esc(t.note||'')}</div><div style="display:flex;justify-content:flex-end;margin-top:6px"><button class="text-button" id="track-stop" type="button">停止追踪</button></div></div>`;
    }
    function queueCard(){
      const q=data?.queue;
      if(!q)return '';
      const items=Array.isArray(q.queue)?q.queue:[];
      const start0=Number(data?.wild?.start);
      const rows=items.map((p,i)=>{
        const wait=Number.isFinite(start0)&&Number.isFinite(Number(p.entryK))?Number(p.entryK)-start0:null;
        const when=wait==null?`进入第 ${num(p.entryK)} 次`:(wait>0?`再挂 ${num(wait)} 场`:'现在进入');
        return `<div class="plan-line"><div class="plan-main"><b>${esc(p.name||('#'+p.id))}</b><br><span class="small muted">k=${num(Number(p.K))} · ${when} · ${locLabel(p.ch,p.routeName,p.chapter,p.region)}</span></div><button class="text-button" data-queue-remove="${i}" type="button">移除</button></div>`;
      }).join('');
      return `<div class="card queue-card"><h3>🔗 接力 / 队列<span class="badge">${items.length} 个</span></h3>${q.chainNote?`<div class="note" style="color:#75ead1">${esc(q.chainNote)}</div>`:''}${rows||'<div class="small muted">队列是空的：在候选卡上点「追踪」就会按 K 排队（队首最接近）；接力 / 吃果子开关在「⚙ 设置栏」里。</div>'}${items.length?`<div style="display:flex;justify-content:flex-end;margin-top:6px"><button class="text-button" id="queue-clear" type="button">清空队列</button></div>`:''}<p class="note" style="margin:6px 0 0">队列不满 5 个时自动补满：只看前 5 个闪位，哪个闪位没有就补哪个；优先「预计能捕获 → 常见 → 未拥有」。</p></div>`;
    }
    function testCard(){
      const targets=data?.testTargets||[];
      const city=String(state.testCity||'');
      const chosen=targets.find(t=>String(t.route)===city);
      const cityOptions='<option value="">选择城市/路线</option>'+targets.map(t=>`<option value="${t.route}"${city===String(t.route)?' selected':''}>${esc((t.region?t.region+' · ':'')+t.chapter+' · '+t.label)}</option>`).join('');
      const grassOptions=chosen?Array.from({length:Number(chosen.wild)||0},(_,i)=>`<option value="${i+1}"${Number(state.testGrass)===i+1?' selected':''}>第 ${i+1} 个草丛</option>`).join(''):'<option value="">先选城市</option>';
      return `<div class="card"><h3>🧪 定点测试<span class="badge">只验证选章 → 重开</span></h3><div class="test-row"><input id="test-id" type="text" placeholder="精灵名/编号（可空）" value="${esc(state.testId)}"><input id="test-lead" type="number" min="1" max="60" value="${esc(state.testLead)}" title="测试提前场数"><button class="text-button" id="test-start" type="button">开始测试</button><button class="text-button" id="test-stop" type="button">停止</button></div><div class="test-target-row"><label class="field">城市 / 路线<select id="test-city">${cityOptions}</select></label><label class="field">等待场数<input id="test-target-lead" type="number" min="0" max="999" value="${esc(state.testTargetLead)}"></label><label class="field">第几个草丛<select id="test-grass">${grassOptions}</select></label><button class="text-button" id="test-target-start" type="button">定点切换测试</button></div><p class="note">定点测试只切到选中的城市/路线并核验落点草丛；等待 0 场会在下一场进入。测试提前场数只用于挑选测试 K，与正式预切换 ${num(data?.prepLead||2)} 场分开。</p></div>`;
    }
    function searchCard(){
      const searching=state.searchRows!==null;
      return `<div class="card search-card"><h3>🔍 搜索精灵<span class="badge">按物种合并</span></h3><div class="search-row"><input id="next-search" type="text" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" placeholder="名称 / 编号，例如 皮卡丘 / 025" value="${esc(state.search)}"><button class="text-button" id="next-search-btn" type="button">搜索</button><button class="text-button" id="next-search-clear" type="button"${searching?'':' style="display:none"'}>关闭</button></div>${state.searchMsg?`<p class="note">${esc(state.searchMsg)}</p>`:''}${searching?'<p class="note">同一个精灵只显示一张卡片，各章节/时段/闪位的方案都收在「选择方案」里；默认按再挂场次从少到多排列。想固定看某个闪位，用上方「看哪个闪位」下拉。</p>':''}</div>`;
    }
    function filterCard(n,rows,searching,soft){
      const open=!!state.filterOpen;
      return `<div class="card filter-card"><button class="collapse-head" id="filter-toggle" type="button"><span>筛选 / 排序</span><span class="collapse-arrow">${open?'▲ 收起':'▼ 展开'}</span></button>${open?`<div class="filter-body"><label class="field">排序<select id="next-sort">${options(SORTS,state.nextSort)}</select></label>
      ${(function(){
        const dn=data?.nextDefault||n;
        const cur=Number(dn?.k ?? n.k), start=Number(data?.wild?.start);
        const ks=[...new Set([...(Array.isArray(data?.ks)?data.ks:[]).map(Number), ...(Number(state.kView)?[Number(state.kView)]:[]), cur].filter(Number.isFinite))]
          .filter(k=>k>=cur).sort((a,b)=>a-b);
        const distanceOf=k=>Number.isFinite(start)?Math.max(0,k-start+1):null;
        const opts=ks.filter(k=>k!==cur).map(k=>{
          const d=distanceOf(k);
          return `<option value="${k}"${Number(state.kView)===k?' selected':''}>${esc(shinyOrdinal(k))}（K=${num(Number(k))}${d==null?'':' · 还差 '+num(d)+' 次'}）</option>`;
        }).join('');
        const curD=distanceOf(cur);
        return `<label class="field">看哪个闪位<select id="next-k"><option value=""${Number(state.kView)?'':' selected'}>${esc(shinyOrdinal(cur)||'下一闪')}（K=${num(Number(cur))}${curD==null?'':' · 还差 '+num(curD)+' 次'}）</option>${opts}</select></label>`;
      })()}
      <div class="candidate-filters"><label class="field">属性<select id="next-type">${options([['all','全部属性'],...TYPES],state.nextType)}</select></label><label class="field">稀有度<select id="next-rarity">${options([['all','全部稀有度'],...RARITIES],state.nextRarity)}</select></label></div>
      <label class="field">预计捕获结果<select id="next-capture">${options(CAPTURE_FILTERS,state.nextCapture)}</select></label>
      <label class="check" style="margin-top:12px"><input id="next-missing" type="checkbox"${state.nextMissing?' checked':''}>只看存档里还没有的闪光精灵</label>
      <label class="check" style="margin-top:8px"><input id="next-share100" type="checkbox"${state.nextShare100?' checked':''}>只看池内占比 100%</label>
      <button class="text-button" id="next-reset" style="margin-top:10px">重置筛选</button><button class="text-button" id="calib-add" style="margin-left:10px;padding:2px 8px;border:1px solid #2f6b55;border-radius:6px;background:#123a2c;color:#75ead1">记录结果</button><button class="text-button" id="calib-copy" style="margin-left:6px;padding:2px 8px;border:1px solid #2a3a4d;border-radius:6px;background:#0d141c;color:#8fa3b8">复制样本</button><span class="note" id="calib-note" style="margin-left:8px">${calibMsg}</span></div>`:''}<p class="note">${esc(shinyOrdinal(state.kView||n.k)||'下一闪')} · K ${num(Number(state.kView||n.k))} · ${Number(state.kView)?`${rows.length} 个精灵可以遇到`:(searching?`未来方案 ${rows.length} 个`:`筛选后 ${rows.length} / ${n.total||0} 种 · 尚未持有 ${n.missing||0} 种`)} · ${SORTS.find(x=>x[0]===state.nextSort)?.[1]||''}</p><p class="note">方案概率 = 闪位概率 × 现象节点 × 池内占比；池内占比只看本次遭遇池，100% 表示该池只有它（整体概率仍受闪位/现象限制）。</p>${soft?`<p class="note" style="color:#f6c692">${esc(soft)}</p>`:''}</div>`;
    }

    function next() {
      const n=data.next;
      if(!n)return empty('正在读取实时状态','请稍候，或在游戏页刷新后再试。')+note('闪位候选需要读取游戏实时接口。安装或更新助手后，必须刷新一次游戏网页。');
      const searching=state.searchRows!==null;
      const kk=searching?0:(Number(state.kView)||0);
    const kkShow=kk?kk:0;
      /* K 下拉优先；其次搜索结果；最后当前闪位候选。 */
      const rows=sortRows(kk
        ?filterRows(state.kRows||[],state)
        :(searching
          ?filterRows(state.searchRows||[],{...state,nextType:'all',nextRarity:'all',nextCapture:'all',nextMissing:false,nextShare100:false})
          :filterRows(rowsFor(),state))),shown=state.nextAll?rows:rows.slice(0,18);
      const soft=n.captureCheckError||'';
      /* 标题里的序号固定按双加成序列锚定：K 视图显示所选闪位序号，
         默认视图显示双加成下一闪。 */
      const nd=data?.nextDefault||n;
      const ordNow=(kk?shinyOrdinal(kkShow):shinyOrdinal(nd.k))||'下一闪';
      return `${banner()}${autoTestCards()}${currentShinyLine()}${trackCard()}${queueCard()}${localNote?`<p class="note" style="color:#75ead1">${esc(localNote)}</p>`:''}${buffHint()}<div class="section-title">${kk?(ordNow+' 可以遇到谁'):searching?'搜索结果':'下一闪可以遇到谁'}<small>${kk?('K='+num(kkShow)+' · '+(state.kMsg||'点击行展开方案')):searching?'未来方案 · 点击行展开':'K='+num(Number(n.k))+' · 还有 '+num(Number(n.distance))+' 次'}</small></div>
      ${filterCard(n,rows,searching,soft)}${altBlock(n)}
      ${searchCard()}
      ${shown.map(candidateCard).join('')}
      ${!shown.length?`<div class="card small muted">${kk?'这个闪位没有可达候选，换个 K 试试。':searching?'没有匹配的未来方案，换个精灵名或编号试试。':'当前筛选下没有候选精灵。可以重置筛选或放宽条件。'}</div>`:''}
      ${rows.length>18?`<button class="text-button" id="next-more">${state.nextAll?'收起列表':'显示全部 '+rows.length+' 种'}</button>`:''}
      ${note('属性匹配双属性中的任意一项；稀有度读取游戏实际分级。“预计能捕获”仅包含当前方案预测成功的精灵，不包含重复结算、条件不足或尚未判定的结果。筛选只改变展示。')}${note('按闪光图鉴收录与当前实际持有合并判断“已有”：图鉴已点亮但手上没有的精灵也算已有，不会再出现在“只看还没有的闪光”里。列表是同一个最近闪位在不同地图的候选结果，实际只能在其中一处遭遇；进化阶段可能有概率分支，捕获另算。')}`;
    }

    async function openPlans(key,k){
      const raw=String(key);
      const id=Number(raw.includes(':')?raw.split(':')[0]:raw), kk=Number(k);
      const rowKey=String(id)+':'+String(kk);
      if(String(state.openPlanId)===rowKey){state.openPlanId=null;render();return;}
      if(!plansFor({id,k:kk}).length){
        localNote='正在读取多方案…';render();
        try{const res=await config.action({type:'plans',id,k:kk});state.plans[rowKey]=res?.plans||[];}
        catch(e){localNote=e.message||String(e);}
      }
      state.openPlanId=rowKey;localNote='';render();
    }
    /* K 下拉：读取指定闪位的全部候选（按物种合并，方案同普通候选）。 */
    async function loadK(k){
      const kk=Number(k)||0;
      state.kView=kk;
      /* K 视图和搜索结果互斥：选了闪位就退出搜索，不然两边抢同一个列表。*/
      state.search='';state.searchRows=null;state.searchMsg='';
      state.openPlanId=null;state.plans={};state.nextAll=false;
      if(!kk){state.kRows=null;state.kMsg='';render();return;}
      localNote='正在读取 K='+kk+'…';render();
      try{
        const res=await config.action({type:'searchK',k:kk});
        state.kRows=Array.isArray(res?.rows)?res.rows:[];
        state.kMsg=res?.text||'';
      }catch(e){state.kRows=[];state.kMsg=e.message||String(e);}
      localNote='';render();
    }
    async function runSearch(){
      const q=String($('#next-search')?.value ?? state.search ?? '').trim();
      state.search=q;
      /* 搜索优先于 K 下拉：退掉 K 视图，否则下面只会继续显示那个闪位的列表。*/
      state.kView='';state.kRows=null;state.kMsg='';
      state.openPlanId=null;state.plans={};
      if(!q){state.searchRows=null;state.searchMsg='';render();return;}
      localNote='正在搜索 '+q+'…';render();
      try{
        const res=await config.action({type:'search',q});
        state.searchRows=Array.isArray(res?.rows)?res.rows:[];
        state.searchMsg=res?.text||'';
        state.openPlanId=null;state.plans={};state.nextAll=false;
      }catch(e){state.searchRows=[];state.searchMsg=e.message||String(e);}
      localNote='';render();
    }

    async function act(input){
      if(actionBusy||!config.action)return;
      actionBusy=true;localNote='正在处理…';render();
      try{
        const result=await config.action(input);
        localNote=result?.text||'已更新';
        await refresh();
      }catch(e){localNote=e.message||String(e);}
      finally{actionBusy=false;render();}
    }
    /* 切换链路日志：优先写剪贴板；浏览器拦截时弹只读文本域，方便全选复制。 */
    function debugModal(txt){
      const old=document.getElementById('pct-debug-modal'); if(old) old.remove();
      const box=document.createElement('div'); box.id='pct-debug-modal';
      box.style.cssText='position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2147483647;background:#121a24;border:1px solid #2a3a4d;border-radius:10px;padding:14px;width:540px;max-width:92vw;color:#dce7f5;font:13px/1.5 -apple-system,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5)';
      box.innerHTML='<div style="margin-bottom:8px;font-weight:600">切换链路日志（全选复制后发我）</div><textarea id="pct-debug-out" readonly style="width:100%;height:280px;padding:8px;background:#0d141c;border:1px solid #2a3a4d;border-radius:6px;color:#8fa3b8;font:12px/1.5 monospace;box-sizing:border-box;resize:vertical"></textarea><div style="display:flex;gap:8px;justify-content:flex-end;margin-top:8px"><button id="pct-debug-copy" style="padding:6px 12px;border-radius:6px;border:1px solid #2f6b55;background:#123a2c;color:#75ead1;cursor:pointer">复制</button><button id="pct-debug-close" style="padding:6px 12px;border-radius:6px;border:1px solid #2a3a4d;background:#0d141c;color:#dce7f5;cursor:pointer">关闭</button></div>';
      document.body.appendChild(box);
      const ta=document.getElementById('pct-debug-out');
      ta.value=txt; ta.focus(); ta.select();
      document.getElementById('pct-debug-close').onclick=()=>box.remove();
      document.getElementById('pct-debug-copy').onclick=async()=>{
        ta.select();
        try{ await navigator.clipboard.writeText(txt); }
        catch(e){ try{ document.execCommand('copy'); }catch(e2){ /* 让用户手动复制 */ } }
      };
    }
    let logNote='';
    function logStatusText(){
      const s=data?.logStatus;
      if(!s)return '等待日志状态';
      let base;
      if(s.auto===false) base='自动写日志已关闭';
      else if(s.state==='writing') base=`自动写入 · ${s.dir?'目录 '+s.dir+' · ':''}${s.file||''} · ${Math.round((s.bytes||0)/1024)}/${Math.round((s.limit||102400)/1024)}KB · 已记 ${s.lines} 行`;
      else if(s.state==='needDir') base='自动写日志：还没选保存位置';
      else if(s.state==='prompt') base='自动写日志：浏览器要重新授权，点页面任意处自动完成';
      else if(s.state==='error') base=s.error||'写文件失败';
      else base='自动写日志：待开始';
      return logNote?`${base} · ${logNote}`:base;
    }
    async function logFileAuto(on){
      try{ const r=await config.log('auto',!!on); logNote=r?.text||r?.error||''; }
      catch(e){ logNote='设置失败：'+(e&&e.message||e); }
      render();
    }
    async function logFileDir(){
      logNote='请点击游戏页面右下方的目录选择按钮';
      render();
      try{ const r=await config.log('directory'); logNote=r?.text||r?.error||(r?.ok?'已选日志目录':'已取消'); }
      catch(e){ logNote='选择失败：'+(e&&e.message||e); }
      render();
    }
    async function logFileCopy(){
      const txt=(await config.log('copy'))?.text||'';
      try{ await navigator.clipboard.writeText(txt); logNote=`当前日志已复制（${txt.split('\n').length} 行）`; }
      catch(e){ logNote='浏览器拒绝了剪贴板，请到控制台复制'; }
      render();
    }
    async function copyDebug(){
      let txt='';
      try{ const r=await config.action({type:'debug'}); txt=String((r&&r.text)||'没有日志'); }
      catch(e){ txt='读取日志失败：'+(e&&e.message||e); }
      try{ await navigator.clipboard.writeText(txt); localNote='切换日志已复制（'+txt.split('\n').length+' 行），可直接粘贴'; }
      catch(e){ debugModal(txt); localNote='浏览器拒绝了剪贴板，请在弹窗里全选复制'; }
      render();
    }
    function renderBuild(){
      const bar=$('.build-warning');
      if(!bar)return;
      const b=data?.build;
      if(!b){bar.hidden=true;return;}
      const all=!!b.checked&&!b.remaining.length;
      bar.hidden=all;
      if(all)return;
      $('.build-note').textContent=!b.checked?'当前游戏版本未适配，可能出错':'尚未适配：'+b.remaining.join('、')+'，使用时可能出错'+((b.reasons&&b.reasons.data)?'（'+b.reasons.data+'）':'')+(b.bundle?'\n'+b.bundle:'');
      const r=b.reasons||{};
      $('.build-note').title=[r.version,r.structure,r.data].filter(Boolean).join('；')||b.bundle||'';
    }
    function miniLabel(){

      /* Each page reports its own headline number: the candidate page is about
       * how far away the slot is, the sequence page is about the slot positions.
       * Showing an absolute wild counter here read like a sequence value. */
      if(state.tab==='next'){
        const t=data?.track;
        if(t)return t.done?'追踪 · 已结束':'追踪 · 还差 '+num(t.need==null?0:t.need)+' 场';
        const n=data?.nextDefault||data?.next;
        return n&&Number.isFinite(n.distance)?'候选 · 还有 '+num(Number(n.distance))+' 次':'候选 · 读取中';
      }
      const first=data?.wild?.lists?.[2]?.[0];
      return first?'序列 · 双加成第 '+num(first)+' 次':'序列 · 读取中';
    }
    function miniStatus(t){
      if(t.done){
        return t.failed?'已结束':'已切换';
      }
      if(t.restarted){
        return '已切换';
      }
      const need=Number(t.need);
      if(t.prepStage===1)return '预切换就绪';
      if(Number.isFinite(need)&&need<=0)return '正在重开';
      if(Number.isFinite(need)&&need<=Number(t.prepLead||2))return '准备切换';
      if(!Number.isFinite(need))return '状态未知';
      return '等待中';
    }
    /* 最小化卡片不显示“第几章”：章节号对玩家没有定位意义。
     * 有章节数据时显示「地区 · 地点 · 徽章」，例如「关都 · 常青森林 · 灰色徽章」；
     * 章节不是道馆徽章（冠军之路/四天王等）时，第三段就是该章节名。 */
    function chapterInfo(chId){
      return data?.labels?.chapters?.[Number(chId)] || {name:'',region:''};
    }
    function miniView(){
      const t=data?.track;
      if(!t)return `<strong>✧</strong><span class="mini-label">${esc(miniLabel())}</span>`;
      const need=Number(t.need);
      const needText=Number.isFinite(need)?`还差 ${num(Math.max(0,need))} 场`:'还差 ? 场';
      const grass=grassText(t);
      const entry=Number.isFinite(Number(t.entryK))?`进入第 ${num(t.entryK)} 次`:'进入第 ? 次';
      const rawK=Number(t.K), base=Number(t.base);
      /* 和展开卡一致：底层 K 不变，最小化卡上的“第 XX 个出闪”也显示 K+1。 */
      const k=rawK+1;
      const shiny=Number.isFinite(rawK)?(Number.isFinite(base)&&base===rawK?`<span class="mini-shiny">当前 ${num(base)} <b class="mini-now">本次闪</b></span>`:`<span class="mini-shiny">${Number.isFinite(base)?`当前 ${num(base)} · `:''}第 ${num(k)} 个出闪</span>`):'';
      const status=miniStatus(t);
      const cls=status==='已切换'||status==='预切换就绪'?'ready':status==='已结束'?'bad':'wait';
      const where=locationText(t);
      return `<strong>✧</strong><span class="mini-main"><span class="mini-name">🎯 ${esc(t.name)}${t.test?'<span class="mini-badge">测试</span>':''} <span class="mini-need">${needText}</span></span><span class="mini-meta">${where}</span><span class="mini-meta">${grass} · ${entry}</span>${shiny}<span class="mini-state ${cls}">${data?.auto===false?'已暂停 · ':''}${esc(status)}</span></span>`;
    }

    function render(){
      if(destroyed||composing)return;
      applyScale();
      /* keep the real input node alive through IME composition and slow typing */
      const active=root.activeElement, focusId=active&&active.id, selStart=active&&active.selectionStart, selEnd=active&&active.selectionEnd;

      root.querySelectorAll('[data-tab]').forEach(b=>{b.classList.toggle('active',b.dataset.tab===state.tab);b.setAttribute('aria-pressed',String(b.dataset.tab===state.tab));});
      $('.shell').hidden=!!state.minimized;$('.mini').hidden=!state.minimized;
      if(error){$('.scroll').innerHTML=`<div class="card error"><h3>暂时无法读取</h3><div class="small">${esc(error)}</div></div>`;$('.stamp').textContent='等待游戏存档';$('.dot').classList.add('bad');$('.mini').classList.remove('tracking');$('.mini').innerHTML='<strong>✧</strong><span class="mini-label">等待存档</span>';return;}
      if(!data){$('.scroll').innerHTML=empty('正在读取','请稍候…');return;}
      $('.dot').classList.remove('bad');$('.stamp').textContent='实时读取 · '+new Date(data.at).toLocaleTimeString('zh-CN',{hour12:false});
      const scroll=$('.scroll'),top=scroll.scrollTop;
      let body='';
      try { body=({wild,next}[state.tab]||wild)(); }
      catch(e){
        /* 渲染抛错时不要留在旧 DOM（旧面板会看起来像“点了没反应”）。*/
        try{ console.error('[pct] render failed',e); }catch(e2){}
        body=`<div class="card error"><h3>界面渲染出错</h3><div class="small">${esc(e&&e.message||e)}</div></div>`;
      }
      scroll.innerHTML=body;
      /* 刚点过追踪的 2.5 秒内强制回顶：重绘不能把位置又还原到下面。*/
      scroll.scrollTop=Date.now()<pinTopUntil?0:top;
      if($('#limit'))$('#limit').onchange=e=>change({limit:+e.target.value});
      if($('#next-sort'))$('#next-sort').onchange=e=>change({nextSort:e.target.value,nextAll:false});
      if($('#next-k'))$('#next-k').onchange=e=>loadK(e.target.value);
      if($('#auto-test-toggle'))$('#auto-test-toggle').onclick=()=>change({autoOpen:!state.autoOpen});
      if($('#ui-scale'))$('#ui-scale').oninput=e=>{state.fontScale=Math.min(1,Math.max(.5,(Number(e.target.value)||100)/100));applyScale();const v=$('#ui-scale-value');if(v)v.textContent=Math.round(state.fontScale*100)+'%';};
      if($('#ui-scale'))$('#ui-scale').onchange=e=>change({fontScale:Math.min(1,Math.max(.5,(Number(e.target.value)||100)/100))});
      if($('#filter-toggle'))$('#filter-toggle').onclick=()=>change({filterOpen:!state.filterOpen});
      if($('#next-missing'))$('#next-missing').onchange=e=>change({nextMissing:e.target.checked});
      if($('#next-share100'))$('#next-share100').onchange=e=>change({nextShare100:e.target.checked,nextAll:false});
      for(const [id,key]of [['next-type','nextType'],['next-rarity','nextRarity'],['next-capture','nextCapture']])if($('#'+id))$('#'+id).onchange=e=>change({[key]:e.target.value,nextAll:false});
      if($('#next-reset'))$('#next-reset').onclick=()=>change({nextType:'all',nextRarity:'all',nextCapture:'all',nextMissing:false,nextShare100:false,nextSort:'wait',nextAll:false});
      if($('#next-more'))$('#next-more').onclick=()=>change({nextAll:!state.nextAll});
      if($('#next-search')){
        $('#next-search').oninput=e=>{state.search=e.target.value;const c=$('#next-search-clear');if(c)c.style.display=state.search?'':'none';};
        $('#next-search').onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();runSearch();}else if(e.key==='Escape'){e.preventDefault();state.search='';state.searchRows=null;state.searchMsg='';state.openPlanId=null;state.plans={};render();}};
      }
      if($('#next-search-btn'))$('#next-search-btn').onclick=()=>{composing=false;runSearch();};
      if($('#next-search-clear'))$('#next-search-clear').onclick=()=>{state.search='';state.searchRows=null;state.searchMsg='';state.openPlanId=null;state.plans={};render();};
      if($('#auto-track'))$('#auto-track').onchange=e=>{state.auto=e.target.checked;act({type:'auto',value:e.target.checked});};
      if($('#copy-debug'))$('#copy-debug').onclick=()=>copyDebug();
      if($('#logfile-auto'))$('#logfile-auto').onchange=e=>logFileAuto(e.target.checked);
      if($('#logfile-dir'))$('#logfile-dir').onclick=()=>logFileDir();
      if($('#logfile-copy'))$('#logfile-copy').onclick=()=>logFileCopy();
      if($('#track-stop'))$('#track-stop').onclick=()=>act({type:'stop'});
      if($('#test-id'))$('#test-id').oninput=e=>{state.testId=e.target.value;};
      if($('#test-lead'))$('#test-lead').oninput=e=>{state.testLead=e.target.value;};
      if($('#test-start'))$('#test-start').onclick=()=>act({type:'test',id:state.testId,lead:state.testLead});
      if($('#test-stop'))$('#test-stop').onclick=()=>act({type:'stop'});
      if($('#test-city'))$('#test-city').onchange=e=>change({testCity:e.target.value,testGrass:1});
      if($('#test-target-lead'))$('#test-target-lead').oninput=e=>{state.testTargetLead=e.target.value;};
      if($('#test-grass'))$('#test-grass').onchange=e=>change({testGrass:Number(e.target.value)||1});
      if($('#test-target-start'))$('#test-target-start').onclick=()=>act({type:'testTarget',city:state.testCity,lead:state.testTargetLead,grass:state.testGrass});
      root.querySelectorAll('.next-row').forEach(row=>{
        row.onclick=e=>{if(e.target.closest('button'))return;openPlans(row.dataset.id,row.dataset.k);};
      });
      root.querySelectorAll('[data-plan-toggle]').forEach(b=>{
        b.onclick=e=>{e.stopPropagation();const row=b.closest('.next-row');openPlans(b.dataset.planToggle,row&&row.dataset.k);};
      });
      /* 点完追踪直接回面板内容最上方；重绘会把 scrollTop 还原，所以先钉住顶部，
       * 再在几个时间点硬设一次，保证不会被定时刷新拉回去。*/
      const scrollToTrack=()=>{
        const box=root.querySelector('.scroll');
        if(!box)return;
        box.scrollTop=0;
      };
      root.querySelectorAll('[data-track-plan]').forEach(b=>{
        b.onclick=async e=>{
          e.stopPropagation();
          const row=b.closest('.next-row'),id=Number(b.dataset.trackId),idx=Number(b.dataset.trackPlan);
          const k=Number(row&&row.dataset.k);
          const plans=sortPlans(plansFor({id,k}));
          /* 优先按按钮带的身份找方案（搜索行里同一个物种会有多个 K 的方案），
           * 找不到才退回下标；保证传给队列的是用户点的那一个完整方案。*/
          const want={K:Number(b.dataset.trackK),ch:Number(b.dataset.trackCh),restart:Number(b.dataset.trackRestart),entry:Number(b.dataset.trackEntry),kind:b.dataset.trackKind||''};
          const plan=plans.find(p=>Number(p.K)===want.K&&Number(p.ch)===want.ch&&Number(p.restart)===want.restart&&Number(p.entryK)===want.entry&&String(p.kind||'')===want.kind)||plans[idx];
          if(!plan)return;
          await act({type:'track',plan});
          /* 钉住顶部 1.5 秒，抵消 act() 内部 refresh 后的 scrollTop 还原 */
          pinTopUntil=Date.now()+1500;
          scrollToTrack();
          [0,80,250,600,1200].forEach(ms=>setTimeout(scrollToTrack,ms));
        };
      });
      root.querySelectorAll('[data-queue-remove]').forEach(b=>{
        b.onclick=e=>{e.stopPropagation();act({type:'queueRemove',index:Number(b.dataset.queueRemove)});};
      });
      if($('#queue-clear'))$('#queue-clear').onclick=()=>act({type:'queueClear'});
      if($('#relay-on'))$('#relay-on').onchange=e=>act({type:'relay',value:e.target.checked});
      if($('#fast-on'))$('#fast-on').onchange=e=>act({type:'fast',value:e.target.checked});
      if($('#fast-ch'))$('#fast-ch').onchange=e=>act({type:'fast',ch:Number(e.target.value)});
      /* 节点诊断测试栏暂时关闭；入口和绑定一起停用。
      if($('#node-probe-on'))$('#node-probe-on').onchange=e=>act({type:'nodeProbeWatch',value:e.target.checked});
      if($('#pool-probe-now'))$('#pool-probe-now').onclick=()=>act({type:'poolProbe'});
      */
      /* 抓取节点：只在用户点击时读一次原始节点，写控制台 + 复制到剪贴板。 */
      if($('#node-dump-now'))$('#node-dump-now').onclick=async()=>{
        const note=$('#node-dump-note');
        if(note)note.textContent='抓取中…';
        let res=null;
        try{ res=await config.action({type:'nodesDump'}); }catch(e){ res={ok:false,text:e.message}; }
        const full=(res&&(res.full||res.text))||'';
        let copied=false;
        if(full){ try{ await navigator.clipboard.writeText(full); copied=true; }catch(e){ copied=false; } }
        if(full&&!copied){ try{ debugModal(full); }catch(e){} }
        const txt=res&&res.ok===false?(res.text||full||'抓取失败'):(copied?'已写入 console 并复制到剪贴板（直接粘贴给我即可）':(full?'已写入 console（剪贴板被拦截，已弹窗）':'已抓取'));
        if(note)note.textContent=txt;
        localNote=txt;render();
      };
      if($('#feed-on'))$('#feed-on').onchange=e=>act({type:'feed',value:e.target.checked});
      if($('#feed-starf'))$('#feed-starf').onchange=e=>act({type:'feed',starfKeep:e.target.checked});
      if($('#feed-hints'))$('#feed-hints').onchange=e=>act({type:'feed',hintFeed:e.target.checked});
      /* 测试喂食栏暂时关闭；入口和绑定一起停用。
      if($('#feed-test-key'))$('#feed-test-key').onchange=e=>{state.feedTestKey=e.target.value;};
      if($('#feed-test-run'))$('#feed-test-run').onclick=()=>{const key=($('#feed-test-key')&&$('#feed-test-key').value)||state.feedTestKey;if(key)act({type:'feedTest',key});};
      */
      root.querySelectorAll('[data-feed-item]').forEach(c=>{
        c.onchange=e=>act({type:'feed',items:{[c.dataset.feedItem]:e.target.checked}});
      });
      if($('#calib-add'))$('#calib-add').onclick=()=>{ const nn=(data&&data.next)||{}; calibForm(nn.k||0, nn.rows||[], nn.rows||[]); };
      if($('#calib-copy'))$('#calib-copy').onclick=()=>{ calibShow().catch(e=>{ calibMsg='读取失败：'+e.message; }); };

      const focusEl=focusId?$('#'+focusId):null;
      if(focusEl&&/^(INPUT|TEXTAREA|SELECT)$/.test(focusEl.tagName)){
        focusEl.focus();
        try{if(selStart!=null&&focusEl.setSelectionRange)focusEl.setSelectionRange(selStart,selEnd);}catch(e){}
      }
      renderBuild();
      if($('.data-version'))$('.data-version').textContent='数据适配 v'+(data?.dataVersion||'?')+' · v10';
      if($('.verify-build'))$('.verify-build').onclick=()=>act('verify');
      $('.mini').classList.toggle('tracking',!!data?.track);
      $('.mini').innerHTML=miniView();
      config.onRender?.();
    }

    async function refresh(force){
      if(busy||destroyed)return;
      busy=true;$('.refresh').disabled=true;
      try{data=await config.read(!!force);error='';}
      catch(e){error=e.message||String(e);}
      finally{busy=false;if(!destroyed){$('.refresh').disabled=false;const active=root.activeElement,editing=active&&/^(INPUT|TEXTAREA)$/.test(active.tagName);if(error||(!editing&&active?.tagName!=='SELECT'))render();}}
    }

    /* 输入框聚焦或中文输入法组合期间不整块重绘，避免每一秒刷新把输入法/光标打断。 */
    root.addEventListener('compositionstart',()=>{composing=true;},true);
    root.addEventListener('compositionend',()=>{composing=false;},true);

    root.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{change({tab:b.dataset.tab});refresh();});
    $('.refresh').onclick=()=>refresh(true);
    $('.minimize').onclick=()=>{change({minimized:true});config.onResize?.();};
    // 拖动小窗时由 content.js 处理恢复；键盘仍能用 click 操作。
    $('.mini').onclick=e=>{if(!config.draggable||e.detail===0){change({minimized:false});config.onResize?.();}};
    if(config.popup){$('.minimize').hidden=true;state.minimized=false;$('.header').style.cursor='default';}
    render();refresh();
    return {root,refresh,state,change,render,destroy(){destroyed=true;},restore(){change({minimized:false});config.onResize?.();}};
  }
  globalThis.PCPanel={create,filterRows};
})();
