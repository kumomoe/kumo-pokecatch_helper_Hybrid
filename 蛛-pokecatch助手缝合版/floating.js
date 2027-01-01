(() => {
  'use strict';
  /* 插件刚更新或浏览器刚打开时，网页可能比插件先载入，最前面那批脚本没跑到，面板点开是空的。
   * 刚打开的页面自动刷新一次；刷新过还是这样，就只放一个「请刷新网页」 */
  if(!window.SpiderCompat){
    const KEY='spiderEarlyReload';
    let again=false;
    try{again=performance.now()<60000&&!(Date.now()-Number(sessionStorage.getItem(KEY))<600000);if(again)sessionStorage.setItem(KEY,String(Date.now()));}catch{again=false;}
    if(again){location.reload();return;}
    const hint=document.createElement('button');
    hint.type='button';hint.id='spider-rebuilt-float';hint.textContent='插件没有载入完整，请刷新网页';
    hint.style.cssText='position:fixed;right:0;top:48%;z-index:2147483646;padding:10px 12px;border:1px solid #ffffff33;border-radius:12px 0 0 12px;background:#14161ce8;color:#e3ee4e;font:700 14px system-ui;cursor:pointer';
    hint.onclick=()=>location.reload();
    document.body.append(hint);
    return;
  }
  const host=document.createElement('div');
  // 要有自己的编号：有的插件会把页面底部没有编号的老版「蛛」悬浮按钮当残留删掉
  host.id='spider-rebuilt-float';
  const root=host.attachShadow({mode:'closed'});
  const style=document.createElement('style');
  style.textContent=`
    :host{all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483646}
    button.dock-btn{position:absolute;z-index:2;display:grid;place-items:center;width:46px;height:46px;padding:0;pointer-events:auto;
      color:#e3ee4e;font:700 15px system-ui;background:#14161ce8;border:1px solid #ffffff33;box-shadow:0 4px 14px #0006;
      touch-action:none;user-select:none;cursor:grab}
    button.dock-btn img{display:block;width:33px;height:auto;image-rendering:pixelated;pointer-events:none;transition:transform .16s}
    button.dock-btn:hover img{transform:scale(1.12)}
    :host([data-edge=right]) button.dock-btn{border-radius:12px 0 0 12px}
    :host([data-edge=left]) button.dock-btn{border-radius:0 12px 12px 0}
    :host([data-edge=top]) button.dock-btn{border-radius:0 0 12px 12px}
    :host([data-edge=bottom]) button.dock-btn{border-radius:12px 12px 0 0}
    :host([data-dragging]) button.dock-btn{border-radius:10px;cursor:grabbing}
    button.dock-btn:focus-visible{outline:2px solid white;outline-offset:-4px}
    .panel-shell{position:absolute;z-index:1;box-sizing:border-box;width:min(560px,calc(100% - 56px));
      height:calc(100% - 28px);pointer-events:auto;border-radius:14px;overflow:hidden;
      border:1px solid #ffffff2e;background:transparent;box-shadow:0 14px 34px #0007}
    .panel-shell[data-skin=light]{border-color:#c9cfda;box-shadow:0 14px 34px #0004}
    :host([data-edge=right]) .panel-shell:not([data-custom]){right:48px;top:14px}
    :host([data-edge=left]) .panel-shell:not([data-custom]){left:48px;top:14px}
    :host(:is([data-edge=top],[data-edge=bottom])) .panel-shell:not([data-custom]){left:var(--frame-left);height:calc(100% - 56px)}
    :host([data-edge=top]) .panel-shell:not([data-custom]){top:48px}
    :host([data-edge=bottom]) .panel-shell:not([data-custom]){bottom:48px}
    .panel-shell[hidden]{display:block;opacity:0;pointer-events:none;backdrop-filter:none;transform:translate3d(200vw,0,0)}
    .veil{position:absolute;border-radius:9px;pointer-events:none}.veil[hidden]{display:none}
    .panel-shell iframe{position:relative;display:block;width:100%;height:100%;border:0;background:transparent}
    .panel-shell.interacting iframe{pointer-events:none}
    .top-controls{position:absolute;top:9px;right:8px;z-index:3;display:inline-flex;gap:2px}
    .win-btn{display:grid;place-items:center;width:27px;height:26px;padding:0;border:0;border-radius:6px;background:none;
      color:#c4cbda;cursor:pointer;user-select:none;touch-action:none}
    .win-btn:hover{background:#ffffff22;color:#fff}
    .win-btn[aria-pressed=true]{color:#e3ee4e}
    .drag-handle{cursor:grab}.drag-handle.active{cursor:grabbing;background:#ffffff33}
    .win-btn svg{width:15px;height:15px;pointer-events:none}
    [data-skin=game] .win-btn[aria-pressed=true]{color:#ffcb05}
    [data-skin=light] .win-btn{color:#5c6473}[data-skin=light] .win-btn:hover{background:#0000000f;color:#16181d}
    [data-skin=light] .win-btn[aria-pressed=true]{color:#16181d}
    .resize-handle{position:absolute;right:2px;bottom:2px;z-index:3;width:24px;height:24px;
      display:grid;place-items:end;padding:4px;box-sizing:border-box;border-radius:8px 0 18px 0;
      cursor:nwse-resize;user-select:none;touch-action:none;color:#8c94a6}
    .resize-handle.is-left{right:auto;left:2px;place-items:end start;border-radius:0 8px 0 18px;cursor:nesw-resize}
    .resize-handle:hover,.resize-handle.active{color:#e3ee4e}
    .resize-handle svg{width:14px;height:14px;display:block}
    /* 手机：竖屏铺满宽度、从下往上盖，横屏靠边占满高度；打开时收起圆钮，免得挡住面板 */
    :host(:is([data-form=sheet],[data-form=side])[data-open]) button.dock-btn{display:none}
    :host(:is([data-form=sheet],[data-form=side])) .resize-handle,:host([data-form=side]) .drag-handle,:host([data-form=sheet]) .lock-btn{display:none}
    :host([data-form=sheet]) .panel-shell{inset:var(--sheet-top,max(8px,env(safe-area-inset-top))) 0 0 0!important;width:auto!important;height:auto!important;
      border-width:1px 0 0;border-radius:14px 14px 0 0;padding-bottom:env(safe-area-inset-bottom)}
    :host([data-form=side]) .panel-shell{inset:0 0 0 auto!important;width:min(560px,68%)!important;height:auto!important;border-width:0 0 0 1px;border-radius:0;
      padding:0 env(safe-area-inset-right) env(safe-area-inset-bottom) 0}
    :host([data-form=side][data-edge=left]) .panel-shell{inset:0 auto 0 0!important;border-width:0 1px 0 0;padding:0 0 env(safe-area-inset-bottom) env(safe-area-inset-left)}
    :host([data-typing]) .panel-shell{--sheet-top:0px;padding-bottom:0}
    @media(pointer:coarse){.top-controls{top:6px;right:6px}.win-btn{width:36px;height:34px}.win-btn svg{width:18px;height:18px}.resize-handle{width:34px;height:34px}}
    .blocked{position:absolute;inset:0;z-index:2;display:grid;place-content:center;gap:12px;padding:24px;font:15px/1.6 system-ui;text-align:center;color:#fafbfe;background:#141824}
    .blocked button{justify-self:center;min-height:38px;padding:4px 18px;border:0;border-radius:8px;font:700 15px system-ui;color:#1a1d08;background:#e3ee4e}
  `;
  const toggle=document.createElement('button');
  toggle.className='dock-btn';
  toggle.type='button';
  const face=document.createElement('img');
  face.alt='';
  face.draggable=false;
  face.src='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACkAAAAgCAYAAACPb1E+AAADf0lEQVR42s1YIXvqMBQ92TcRGcnkJHPDbbKSucUVWbn9AyrLPwBZ2bpKcFTyHHOr2yRPxr24PNF3S9omDDbe3rumtIHk5Oacc28BzhxRxE0UcSOEML5x/KsgcG+7R/O2e+yBFEI046cCvTwXwGkybu7fXzeQUqMohKmvHNsqaMaLggPQR89/8RVgLoAAkOcK02SMbRX0ABJIHx3Olsk9sFUPIADQs1m8wrbqj1/f3AMo/34mASAMxcFx1wYotlXwocgo2Ff5d44YDUsopdiXQQpRi+C7AR593FHEDYnAjlm8Oqt9nUU42yrALF5hmoyb62hY9tTri/fXDfJctThLvx0NS68tHZVJVwZJNFL6/W4Wr/4sXn8ma5om49acZ+GkEMLY2Tome3amXVymOSi7aarZpzhJpcx17B8FgToE0LayQ5xkh6qJq1pQTG45ggeFKOGfUjRlkUJK7T3yCxfAMBQIQ4Gi4A2n7EhjjWyzQLkUTvBpfJinpzqDV92kQin3wMqlQPZSX2+w84BPMbl/QpRorwhtRRcFBzUheV6fYJefl64sSqlbNTeNNaJphmgKTG6fEDwozJcJggcFYH/cBJ6eT27rsexF9/hMAPcOwa0yq4wN9KIL0Pa0XqZkheDqGUG4Rfaie3wk8FHCgV8pss0CwdVzA9bmpG1d3R6gKySnuqXUPf9LZYXFe53dMh+5K0fCkb3oZoOprLxFYZqMkeeqZe5HW5CUutkZLRaE25PUG0+C1qYO2dQ0GTsLgp3NhpNpqllR6Ma0txVZRd3/lbs5nq4/V6u73HUfPfe0gsow27iLgv9pSN3G6xKC10Ovnmtq7ObO79MrBs1NlmTzkyoRI9H4jJtAUr3ubuIQUN+GyHt969V2pFAUHEopxiiD/fa+vVuqsacA9YFznZitASk1FnKDp+K+BklH7ep2bDEBgFKKHdNs2F0SdT7dLLmaZwJpZ7FRt1KKDXmtsq4l5LmCUoq56qqrtI2GZQugnUH7WRdc15ft9VoWtJCbVhVwWYNSihE42m0XLPlfmmqWppoppRgBpUoyGpZOcCQe78vZ3SA0WfRqhBAmi17N3SD0/lViTyKEcP5rcUyful4PTBRxs14PzHo9MPTsQ5AE9NQFTxWSEMJQz0rAXMlhvsU+eoM7Z9wNQvP8EDf382WCHz/zb1v/pKweoth/BdRFm99+I4Avcpyh6QAAAABJRU5ErkJggg==';
  toggle.append(face);
  toggle.title='点击打开，拖动吸附到屏幕四边';
  toggle.setAttribute('aria-label','展开 助手面板');
  toggle.setAttribute('aria-expanded','false');
  root.append(style,toggle);

  let shell,veil,frame,dragHandle,lockBtn,resizeHandle,resizeHandleLeft;
  const edges=['left','right','top','bottom'];
  const arrows={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'top',ArrowDown:'bottom'};
  const clamp=(n,low,high)=>Math.min(Math.max(n,low),Math.max(low,high));
  let dock={edge:'right',fraction:.48};
  let skin={skin:'clear',lens:true,veil:60}, lens=null, lensTimer;
  // 折射图和面板一样大，拖动缩放停下来再重算
  const lensSoon=()=>{clearTimeout(lensTimer);lensTimer=setTimeout(()=>lens?.refresh(),160);};
  let panelRect=null;
  let shownRect=null;
  let panelLocked=true;
  let lockChangedLocally=false;
  let gesture;
  let panelGesture=null;
  let suppressClick=false;
  let movedLocally=false;
  let rectMovedLocally=false;
  const compat=window.SpiderCompat;
  // 手机竖屏时面板上边缘的位置，占屏幕高度的比例；空着就是铺满
  let sheetTop=null, lastTap=0;
  function applyForm(){
    const w=host.clientWidth,h=host.clientHeight;
    const form=!compat.touch?'':w<=600?'sheet':window.innerHeight<=500?'side':'';
    host.toggleAttribute('data-open',!!shell&&!shell.hidden);
    if(form)host.dataset.form=form;else delete host.dataset.form;
    if(form==='sheet'&&sheetTop!==null)host.style.setProperty('--sheet-top',Math.round(clamp(sheetTop,0,.6)*h)+'px');
    else host.style.removeProperty('--sheet-top');
    return form;
  }

  function position(x,y){
    const width=host.clientWidth,height=host.clientHeight;
    const w=toggle.offsetWidth,h=toggle.offsetHeight;
    toggle.style.left=clamp(x-w/2,0,width-w)+'px';
    toggle.style.top=clamp(y-h/2,0,height-h)+'px';
  }
  function applyPanelRect(){
    const form=applyForm();
    if(!shell)return;
    if(!panelRect||form){
      shell.removeAttribute('data-custom');
      shell.style.left='';
      shell.style.top='';
      shell.style.right='';
      shell.style.bottom='';
      shell.style.width='';
      shell.style.height='';
      return;
    }
    const vw=host.clientWidth,vh=host.clientHeight;
    const minW=Math.min(310,Math.max(240,vw-16));
    const minH=Math.min(340,Math.max(260,vh-16));
    const w=clamp(Math.round(panelRect.w),minW,Math.max(minW,vw-16));
    const h=clamp(Math.round(panelRect.h),minH,Math.max(minH,vh-16));
    const x=clamp(Math.round(panelRect.x),8,Math.max(8,vw-w-8));
    const y=clamp(Math.round(panelRect.y),8,Math.max(8,vh-h-8));
    shownRect={x,y,w,h};
    shell.setAttribute('data-custom','');
    shell.style.right='auto';
    shell.style.bottom='auto';
    shell.style.left=x+'px';
    shell.style.top=y+'px';
    shell.style.width=w+'px';
    shell.style.height=h+'px';
    lensSoon();
  }
  function place(){
    const width=host.clientWidth,height=host.clientHeight;
    const {edge,fraction}=dock;
    host.dataset.edge=edge;
    const horizontal=edge==='top'||edge==='bottom';
    const x=horizontal?width*fraction:edge==='left'?0:width;
    const y=horizontal?(edge==='top'?0:height):height*fraction;
    const frameWidth=Math.min(600,width-38);
    host.style.setProperty('--frame-left',clamp(x-frameWidth/2,10,width-frameWidth-10)+'px');
    position(x,y);
    applyPanelRect();
  }
  function setDock(edge,fraction){
    movedLocally=true;
    dock={edge,fraction:clamp(fraction,0,1)};
    place();
    void chrome.storage.local.set({megaFloatingDock:dock});
  }
  function savePanelRect(){
    rectMovedLocally=true;
    if(panelRect)void chrome.storage.local.set({megaFloatingRect:panelRect});
    else void chrome.storage.local.remove('megaFloatingRect');
  }

  toggle.addEventListener('pointerdown',event=>{
    if(!event.isPrimary||event.button!==0)return;
    suppressClick=false;
    gesture={id:event.pointerId,x:event.clientX,y:event.clientY,moved:false};
    toggle.setPointerCapture(event.pointerId);
  });
  toggle.addEventListener('pointermove',event=>{
    if(gesture?.id!==event.pointerId)return;
    if(!gesture.moved&&Math.hypot(event.clientX-gesture.x,event.clientY-gesture.y)<6)return;
    gesture.moved=true;
    host.setAttribute('data-dragging','');
    position(event.clientX,event.clientY);
  });
  function finishDrag(event){
    if(gesture?.id!==event.pointerId)return;
    const moved=gesture.moved;
    gesture=null;
    host.removeAttribute('data-dragging');
    if(!moved)return;
    suppressClick=true;
    if(event.type!=='pointerup'){place();return;}
    const width=host.clientWidth,height=host.clientHeight;
    const x=clamp(event.clientX,0,width),y=clamp(event.clientY,0,height);
    const distance={left:x,right:width-x,top:y,bottom:height-y};
    const edge=edges.reduce((closest,item)=>distance[item]<distance[closest]?item:closest,dock.edge);
    setDock(edge,edge==='top'||edge==='bottom'?x/width:y/height);
  }
  for(const type of ['pointerup','pointercancel','lostpointercapture'])toggle.addEventListener(type,finishDrag);
  toggle.addEventListener('keydown',event=>{
    const edge=arrows[event.key];
    if(!edge)return;
    event.preventDefault();
    setDock(edge,dock.fraction);
  });

  function beginPanelGesture(mode,handle,event){
    if(host.dataset.form==='sheet')mode='sheet';
    if(!shell||!event.isPrimary||event.button!==0)return;
    event.preventDefault();
    const box=shell.getBoundingClientRect();
    panelGesture={mode,handle,id:event.pointerId,startX:event.clientX,startY:event.clientY,
      x:box.left,y:box.top,w:box.width,h:box.height,moved:false};
    handle.classList.add('active');
    shell.classList.add('interacting');
    handle.setPointerCapture(event.pointerId);
  }
  function movePanelGesture(event){
    if(!panelGesture||panelGesture.id!==event.pointerId)return;
    const dx=event.clientX-panelGesture.startX;
    const dy=event.clientY-panelGesture.startY;
    if(!panelGesture.moved&&Math.hypot(dx,dy)<3)return;
    panelGesture.moved=true;
    if(panelGesture.mode==='sheet'){
      sheetTop=clamp((panelGesture.y+dy)/host.clientHeight,0,.6);
    }else if(panelGesture.mode==='move'){
      panelRect={x:panelGesture.x+dx,y:panelGesture.y+dy,w:panelGesture.w,h:panelGesture.h};
    }else if(panelGesture.mode==='resize-left'){
      const vw=host.clientWidth;
      const minW=Math.min(310,Math.max(240,vw-16));
      const rightEdge=panelGesture.x+panelGesture.w;
      const nextW=clamp(panelGesture.w-dx,minW,Math.max(minW,rightEdge-8));
      panelRect={x:rightEdge-nextW,y:panelGesture.y,w:nextW,h:panelGesture.h+dy};
    }else{
      panelRect={x:panelGesture.x,y:panelGesture.y,w:panelGesture.w+dx,h:panelGesture.h+dy};
    }
    applyPanelRect();
  }
  function endPanelGesture(event){
    if(!panelGesture||panelGesture.id!==event.pointerId)return;
    const {handle,moved,mode}=panelGesture;
    panelGesture=null;
    handle.classList.remove('active');
    shell?.classList.remove('interacting');
    // 手机上没有双击事件，连点两下也算恢复默认
    if(!moved&&event.type==='pointerup'&&handle===dragHandle){
      if(event.timeStamp-lastTap<400)resetPanel();
      lastTap=event.timeStamp;
    }
    if(moved&&mode==='sheet'){
      if(sheetTop<.04)sheetTop=null;
      applyForm();lensSoon();
      void chrome.storage.local.set({megaFloatingSheet:sheetTop});
    }else if(moved){
      if(panelRect&&shownRect)panelRect=shownRect;
      savePanelRect();
    }
  }

  function resetPanel(){
    if(host.dataset.form==='sheet'){sheetTop=null;void chrome.storage.local.remove('megaFloatingSheet');}
    else{panelRect=null;savePanelRect();}
    applyPanelRect();
  }

  function updateLockButton(){
    if(!lockBtn)return;
    lockBtn.setAttribute('aria-pressed',String(panelLocked));
    lockBtn.title=panelLocked?'悬浮窗已锁定：点击外部不会自动收起（点击切换为自动收起）':'悬浮窗未锁定：点击外部区域自动收起（点击锁定）';
    lockBtn.innerHTML='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="'
      +(panelLocked?'M5.5 7V5a2.5 2.5 0 0 1 5 0v2':'M5.5 7V4.6a2.5 2.5 0 0 1 4.8-1')+'"/></svg>';
  }
  function collapsePanel(){
    if(!shell||shell.hidden)return;
    tellFrame({type:'mega-frame-collapsed'});
    shell.hidden=true;
    applyForm();
    toggle.setAttribute('aria-expanded','false');
    toggle.setAttribute('aria-label','展开 助手面板');
  }
  document.addEventListener('pointerdown',event=>{
    if(panelLocked||!shell||shell.hidden||panelGesture||gesture)return;
    const path=typeof event.composedPath==='function'?event.composedPath():[];
    if(path.includes(host)||event.target===host)return;
    collapsePanel();
  },true);

  // 外观由面板里的设置决定。磨砂和全透明两种能看到背后的游戏画面，底色画在面板下面的一层上
  function wearSkin(){
    if(!shell)return;
    shell.dataset.skin=skin.skin;
    const frost=skin.skin==='frost', seeThrough=frost||skin.skin==='clear';
    const glass=seeThrough&&skin.lens!==false&&!host.dataset.form&&!!window.SpiderFloatLens?.supported;
    if(glass&&!lens)lens=window.SpiderFloatLens.attach(shell);
    else if(!glass&&lens){lens.remove();lens=null;}
    const tint=Math.min(Math.max(Number(skin.veil)||0,0),90)/100;
    veil.hidden=!seeThrough;
    veil.style.inset=glass&&frost?'9px':'0';
    veil.style.background=`rgb(${frost?'16 19 30':'10 12 18'} / ${tint})`;
    veil.style.backdropFilter=veil.style.webkitBackdropFilter=frost?'blur(16px) saturate(1.25)':'';
  }

  // 有的浏览器不让插件的页面嵌进游戏页。等不到面板报到，就告诉玩家换个地方打开
  let blockedNote;
  function frameAlive(){compat.frame='ok';blockedNote?.remove();blockedNote=null;}
  function watchFrame(){
    setTimeout(()=>{
      if(compat.frame==='ok'||blockedNote)return;
      compat.frame='blocked';
      blockedNote=document.createElement('div');
      blockedNote.className='blocked';
      const text=document.createElement('span'),retry=document.createElement('button');
      text.textContent='浏览器没有让悬浮窗打开。请点浏览器菜单里的「扩展」，再点「蛛」，从那里打开，功能一样。';
      retry.type='button';retry.textContent='再试一次';
      retry.onclick=()=>{blockedNote.remove();blockedNote=null;compat.frame='';frame.src=frame.src;watchFrame();};
      blockedNote.append(text,retry);
      shell.append(blockedNote);
    },9000);
  }

  // 战斗任务要模拟配队、面板还没打开过时，在后台悄悄打开
  globalThis.SpiderPanelWake=()=>{if(!shell)createPanel(true);};
  function createPanel(hidden=false){
    shell=document.createElement('div');
    shell.hidden=hidden;
    shell.className='panel-shell';
    frame=document.createElement('iframe');
    frame.title='蛛-重构版';
    frame.allow='bluetooth; clipboard-write';
    frame.src=chrome.runtime.getURL('panel.html?floating=1');
    if(hidden)frame.addEventListener('load',()=>tellFrame({type:'mega-sweep-resume-ready'}),{once:true});

    const topControls=document.createElement('div');
    topControls.className='top-controls';

    lockBtn=document.createElement('button');
    lockBtn.type='button';
    lockBtn.className='win-btn lock-btn';
    updateLockButton();
    lockBtn.addEventListener('click',()=>{
      panelLocked=!panelLocked;
      lockChangedLocally=true;
      updateLockButton();
      void chrome.storage.local.set({megaFloatingLocked:panelLocked});
    });

    dragHandle=document.createElement('div');
    dragHandle.className='win-btn drag-handle';
    dragHandle.title='按住拖动移动面板（手机上是改高度），连点两下恢复默认';
    dragHandle.setAttribute('role','button');
    dragHandle.setAttribute('aria-label','拖动移动面板');
    dragHandle.innerHTML='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2v12M2 8h12M8 2 6.3 3.8M8 2l1.7 1.8M8 14l-1.7-1.8M8 14l1.7-1.8M2 8l1.8-1.7M2 8l1.8 1.7M14 8l-1.8-1.7M14 8l-1.8 1.7"/></svg>';
    dragHandle.addEventListener('pointerdown',e=>beginPanelGesture('move',dragHandle,e));
    dragHandle.addEventListener('pointermove',movePanelGesture);
    for(const t of ['pointerup','pointercancel','lostpointercapture'])dragHandle.addEventListener(t,endPanelGesture);
    const closeBtn=document.createElement('button');
    closeBtn.type='button';
    closeBtn.className='win-btn';
    closeBtn.title='收起（任务继续在后台运行）';
    closeBtn.setAttribute('aria-label','收起面板');
    closeBtn.innerHTML='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M3.5 8h9"/></svg>';
    closeBtn.onclick=collapsePanel;
    topControls.append(lockBtn,dragHandle,closeBtn);

    resizeHandle=document.createElement('div');
    resizeHandle.className='resize-handle';
    resizeHandle.title='按住拖动缩放面板大小';
    resizeHandle.setAttribute('role','button');
    resizeHandle.setAttribute('aria-label','缩放面板大小（右下角）');
    resizeHandle.innerHTML='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M14 6L6 14"/><path d="M14 10L10 14"/><path d="M14 14h0"/></svg>';
    resizeHandle.addEventListener('pointerdown',e=>beginPanelGesture('resize',resizeHandle,e));
    resizeHandle.addEventListener('pointermove',movePanelGesture);
    for(const t of ['pointerup','pointercancel','lostpointercapture'])resizeHandle.addEventListener(t,endPanelGesture);

    resizeHandleLeft=document.createElement('div');
    resizeHandleLeft.className='resize-handle is-left';
    resizeHandleLeft.title='按住拖动缩放面板大小';
    resizeHandleLeft.setAttribute('role','button');
    resizeHandleLeft.setAttribute('aria-label','缩放面板大小（左下角）');
    resizeHandleLeft.innerHTML='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M2 6L10 14"/><path d="M2 10L6 14"/><path d="M2 14h0"/></svg>';
    resizeHandleLeft.addEventListener('pointerdown',e=>beginPanelGesture('resize-left',resizeHandleLeft,e));
    resizeHandleLeft.addEventListener('pointermove',movePanelGesture);
    for(const t of ['pointerup','pointercancel','lostpointercapture'])resizeHandleLeft.addEventListener(t,endPanelGesture);

    veil=document.createElement('div');
    veil.className='veil';
    shell.append(veil,frame,topControls,resizeHandleLeft,resizeHandle);
    root.prepend(shell);
    applyPanelRect();
    wearSkin();
    watchFrame();
  }

  window.addEventListener('resize',()=>{if(!gesture?.moved&&!panelGesture?.moved)place();lensSoon();},{passive:true});
  // 手机键盘弹出时只有「看得见的区域」变小，面板要跟着缩，不然正在填的格子会被键盘盖住
  window.visualViewport?.addEventListener('resize',()=>{
    if(!compat.touch)return;
    const view=window.visualViewport,typing=!!shell&&!shell.hidden&&view.scale<1.05&&window.innerHeight-view.height>120;
    host.toggleAttribute('data-typing',typing);
    host.style.height=typing?view.height+'px':'';
    host.style.top=typing?view.offsetTop+'px':'';
    host.style.bottom=typing?'auto':'';
    if(!gesture?.moved&&!panelGesture?.moved)place();
  },{passive:true});
  function tellFrame(data){if(frame?.contentWindow)compat.post(frame.contentWindow,data);}
  window.addEventListener('message',event=>{
    if(!frame||!compat.isOwn(event.origin)||event.source!==frame.contentWindow)return;
    if(compat.frame!=='ok')frameAlive();
    const {type,id,request}=event.data||{};
    if(type==='mega-frame-skin'&&event.data.skin){skin=event.data.skin;wearSkin();return;}
    if(type!=='mega-frame-request'||typeof id!=='number'||!request?.type?.startsWith('mega-'))return;
    const reply=state=>compat.post(event.source,{type:'mega-frame-response',id,state});
    const result=window.MegaFarmHandle(request);
    if(result?.then)result.then(reply,()=>reply({error:'本地读取失败，请重试。'}));
    else reply(result);
  });
  toggle.onclick=event=>{
    if(suppressClick&&event.detail!==0){suppressClick=false;return;}
    if(!shell){
      createPanel();
    }else{
      if(!shell.hidden)tellFrame({type:'mega-frame-collapsed'});
      shell.hidden=!shell.hidden;
      if(!shell.hidden){
        applyPanelRect();
        tellFrame({type:'mega-frame-opened'});
      }
    }
    applyForm();
    toggle.setAttribute('aria-expanded',String(!shell.hidden));
    toggle.setAttribute('aria-label',shell.hidden?'展开 助手面板':'收起 助手面板');
  };
  // 导入设置时换了锁定，不用刷新就跟着换
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='local'||!changes.megaFloatingLocked)return;
    panelLocked=changes.megaFloatingLocked.newValue!==false;
    updateLockButton();
  });
  document.body.append(host);
  void window.SpiderSweepPending?.().then(pending=>{
    if(pending&&!shell)createPanel(true);
  });
  place();
  void chrome.storage.local.get(['megaFloatingDock','megaFloatingRect','megaFloatingLocked','megaFloatingSheet']).then(({megaFloatingDock:value,megaFloatingRect:rect,megaFloatingLocked:locked,megaFloatingSheet:sheet})=>{
    if(sheetTop===null&&Number.isFinite(sheet))sheetTop=clamp(sheet,0,.6);
    if(!movedLocally&&!gesture?.moved&&edges.includes(value?.edge)&&Number.isFinite(value.fraction)){
      dock={edge:value.edge,fraction:clamp(value.fraction,0,1)};
    }
    if(!rectMovedLocally&&!panelGesture?.moved&&rect&&Number.isFinite(rect.x)&&Number.isFinite(rect.y)&&Number.isFinite(rect.w)&&Number.isFinite(rect.h)){
      panelRect={x:rect.x,y:rect.y,w:rect.w,h:rect.h};
    }
    if(!lockChangedLocally&&typeof locked==='boolean'){
      panelLocked=locked;
      updateLockButton();
    }
    place();
  });
})();
