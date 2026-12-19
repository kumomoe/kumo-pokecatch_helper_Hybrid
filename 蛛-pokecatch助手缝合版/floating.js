(() => {
  'use strict';
  const host=document.createElement('div');
  const root=host.attachShadow({mode:'closed'});
  const style=document.createElement('style');
  style.textContent=`
    :host{all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483646}
    button.dock-btn{position:absolute;z-index:2;font:700 14px system-ui;color:#292929;pointer-events:auto;
      background:linear-gradient(145deg,#e9e9e9f5,#d2d2d2dc);border:1px solid #eeeeeeae;box-shadow:inset 0 1px #f5f5f585;
      padding:10px 6px;touch-action:none;user-select:none;cursor:grab}
    :host([data-edge=right]) button.dock-btn{border-radius:12px 0 0 12px}
    :host([data-edge=left]) button.dock-btn{border-radius:0 12px 12px 0}
    :host([data-edge=top]) button.dock-btn{border-radius:0 0 12px 12px}
    :host([data-edge=bottom]) button.dock-btn{border-radius:12px 12px 0 0}
    :host([data-dragging]) button.dock-btn{border-radius:10px;cursor:grabbing}
    button.dock-btn:focus-visible{outline:2px solid white;outline-offset:-4px}
    .panel-shell{position:absolute;z-index:1;box-sizing:border-box;width:min(600px,calc(100% - 38px));
      height:calc(100% - 28px);pointer-events:auto;border-radius:22px;overflow:hidden;
      border:1px solid #ebebeba8;background:transparent;box-shadow:0 10px 22px #0003;backdrop-filter:blur(9px)}
    :host([data-edge=right]) .panel-shell:not([data-custom]){right:29px;top:14px}
    :host([data-edge=left]) .panel-shell:not([data-custom]){left:29px;top:14px}
    :host(:is([data-edge=top],[data-edge=bottom])) .panel-shell:not([data-custom]){left:var(--frame-left);height:calc(100% - 56px)}
    :host([data-edge=top]) .panel-shell:not([data-custom]){top:46px}
    :host([data-edge=bottom]) .panel-shell:not([data-custom]){bottom:46px}
    .panel-shell[hidden]{display:block;opacity:0;pointer-events:none;backdrop-filter:none;transform:translate3d(200vw,0,0)}
    .panel-shell iframe{display:block;width:100%;height:100%;border:0;background:transparent}
    .panel-shell.interacting iframe{pointer-events:none}
    .top-controls{position:absolute;top:15px;right:15px;z-index:3;display:inline-flex;align-items:center;gap:5px}
    .lock-btn{display:inline-flex;align-items:center;gap:3px;height:21px;padding:0 7px;border-radius:7px;
      border:1px solid #0000001f;background:linear-gradient(145deg,#f4f4f4d8,#dadadab8);
      box-shadow:inset 0 1px #ffffff99,0 1px 2px #0001;color:#3d3d3d;
      font:600 11px/1 system-ui,"Microsoft YaHei UI",sans-serif;cursor:pointer;user-select:none}
    .lock-btn:hover{background:linear-gradient(145deg,#ffffffef,#e5e5e5d8);color:#1f1f1f}
    .lock-btn[aria-pressed="true"]{background:linear-gradient(145deg,#2a8a60,#1d6947);color:#fff;border-color:#18583b;box-shadow:inset 0 1px #ffffff44,0 1px 3px #1d694744}
    .lock-btn svg{width:11px;height:11px;flex:none}
    .drag-handle{display:inline-flex;align-items:center;gap:3px;
      height:21px;padding:0 7px;border-radius:7px;border:1px solid #0000001f;
      background:linear-gradient(145deg,#f4f4f4d8,#dadadab8);box-shadow:inset 0 1px #ffffff99,0 1px 2px #0001;
      color:#3d3d3d;font:600 11px/1 system-ui,"Microsoft YaHei UI",sans-serif;
      cursor:grab;user-select:none;touch-action:none}
    .drag-handle:hover{background:linear-gradient(145deg,#ffffffef,#e5e5e5d8);color:#1f1f1f}
    .drag-handle.active{cursor:grabbing;background:linear-gradient(145deg,#666,#4a4a4a);color:#fff;border-color:#444}
    .drag-handle svg{width:11px;height:11px;flex:none}
    .resize-handle{position:absolute;right:2px;bottom:2px;z-index:3;width:24px;height:24px;
      display:grid;place-items:end;padding:4px;box-sizing:border-box;border-radius:8px 0 18px 0;
      cursor:nwse-resize;user-select:none;touch-action:none;color:#4a4a4a}
    .resize-handle.is-left{right:auto;left:2px;place-items:end start;border-radius:0 8px 0 18px;cursor:nesw-resize}
    .resize-handle:hover,.resize-handle.active{color:#1d1d1d;background:#00000012}
    .resize-handle svg{width:14px;height:14px;display:block}
    @media(max-width:440px){.top-controls{top:11px;right:11px;gap:4px}.drag-handle,.lock-btn{height:20px;padding:0 6px;font-size:10.5px}}
    @media(prefers-reduced-transparency:reduce){.panel-shell{background:#dedede;backdrop-filter:none}}
  `;
  const toggle=document.createElement('button');
  toggle.className='dock-btn';
  toggle.type='button';
  toggle.textContent='蛛';
  toggle.title='点击打开，拖动吸附到屏幕四边';
  toggle.setAttribute('aria-label','展开 Mega 石助手');
  toggle.setAttribute('aria-expanded','false');
  root.append(style,toggle);

  let shell,frame,dragHandle,lockBtn,resizeHandle,resizeHandleLeft;
  const edges=['left','right','top','bottom'];
  const arrows={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'top',ArrowDown:'bottom'};
  const clamp=(n,low,high)=>Math.min(Math.max(n,low),Math.max(low,high));
  let dock={edge:'right',fraction:.48};
  let panelRect=null;
  let panelLocked=true;
  let lockChangedLocally=false;
  let gesture;
  let panelGesture=null;
  let suppressClick=false;
  let movedLocally=false;
  let rectMovedLocally=false;

  function position(x,y){
    const width=host.clientWidth,height=host.clientHeight;
    const w=toggle.offsetWidth,h=toggle.offsetHeight;
    toggle.style.left=clamp(x-w/2,0,width-w)+'px';
    toggle.style.top=clamp(y-h/2,0,height-h)+'px';
  }
  function applyPanelRect(){
    if(!shell)return;
    if(!panelRect){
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
    panelRect={x,y,w,h};
    shell.setAttribute('data-custom','');
    shell.style.right='auto';
    shell.style.bottom='auto';
    shell.style.left=x+'px';
    shell.style.top=y+'px';
    shell.style.width=w+'px';
    shell.style.height=h+'px';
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
    if(panelGesture.mode==='move'){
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
    const {handle,moved}=panelGesture;
    panelGesture=null;
    handle.classList.remove('active');
    shell?.classList.remove('interacting');
    if(moved)savePanelRect();
  }

  function updateLockButton(){
    if(!lockBtn)return;
    lockBtn.setAttribute('aria-pressed',String(panelLocked));
    lockBtn.title=panelLocked?'悬浮窗已锁定：点击外部不会自动收起（点击切换为自动收起）':'悬浮窗未锁定：点击外部区域自动收起（点击锁定）';
    lockBtn.innerHTML=(panelLocked
      ?'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg><span>锁定</span>'
      :'<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="7" width="9" height="6.5" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 4.8-1"/></svg><span>未锁</span>');
  }
  function collapsePanel(){
    if(!shell||shell.hidden)return;
    frame?.contentWindow?.postMessage({type:'mega-frame-collapsed'},extensionOrigin);
    shell.hidden=true;
    toggle.setAttribute('aria-expanded','false');
    toggle.setAttribute('aria-label','展开 Mega 石助手');
  }
  document.addEventListener('pointerdown',event=>{
    if(panelLocked||!shell||shell.hidden||panelGesture||gesture)return;
    const path=typeof event.composedPath==='function'?event.composedPath():[];
    if(path.includes(host)||event.target===host)return;
    collapsePanel();
  },true);

  function createPanel(hidden=false){
    shell=document.createElement('div');
    shell.hidden=hidden;
    shell.className='panel-shell';
    frame=document.createElement('iframe');
    frame.title='蛛-缝合版';
    frame.allow='bluetooth; clipboard-write';
    frame.src=chrome.runtime.getURL('panel.html?floating=1');
    if(hidden)frame.addEventListener('load',()=>frame.contentWindow.postMessage({
      type:'mega-sweep-resume-ready'
    },chrome.runtime.getURL('').replace(/\/$/,'')),{once:true});

    const topControls=document.createElement('div');
    topControls.className='top-controls';

    lockBtn=document.createElement('button');
    lockBtn.type='button';
    lockBtn.className='lock-btn';
    updateLockButton();
    lockBtn.addEventListener('click',()=>{
      panelLocked=!panelLocked;
      lockChangedLocally=true;
      updateLockButton();
      void chrome.storage.local.set({megaFloatingLocked:panelLocked});
    });

    dragHandle=document.createElement('div');
    dragHandle.className='drag-handle';
    dragHandle.title='按住拖动移动面板，双击恢复默认位置与大小';
    dragHandle.setAttribute('role','button');
    dragHandle.setAttribute('aria-label','拖动移动面板');
    dragHandle.innerHTML='<svg viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><circle cx="5" cy="4" r="1.4"/><circle cx="11" cy="4" r="1.4"/><circle cx="5" cy="8" r="1.4"/><circle cx="11" cy="8" r="1.4"/><circle cx="5" cy="12" r="1.4"/><circle cx="11" cy="12" r="1.4"/></svg><span>移动</span>';
    dragHandle.addEventListener('pointerdown',e=>beginPanelGesture('move',dragHandle,e));
    dragHandle.addEventListener('pointermove',movePanelGesture);
    for(const t of ['pointerup','pointercancel','lostpointercapture'])dragHandle.addEventListener(t,endPanelGesture);
    dragHandle.addEventListener('dblclick',()=>{
      panelRect=null;
      applyPanelRect();
      savePanelRect();
    });
    topControls.append(lockBtn,dragHandle);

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

    shell.append(frame,topControls,resizeHandleLeft,resizeHandle);
    root.prepend(shell);
    applyPanelRect();
  }

  window.addEventListener('resize',()=>{if(!gesture?.moved&&!panelGesture?.moved)place();},{passive:true});
  const extensionOrigin=chrome.runtime.getURL('').replace(/\/$/,'');
  window.addEventListener('message',event=>{
    if(!frame||event.origin!==extensionOrigin||event.source!==frame.contentWindow)return;
    const {type,id,request}=event.data||{};
    if(type!=='mega-frame-request'||typeof id!=='number'||!request?.type?.startsWith('mega-'))return;
    const reply=state=>event.source.postMessage({type:'mega-frame-response',id,state},extensionOrigin);
    const result=window.MegaFarmHandle(request);
    if(result?.then)result.then(reply,()=>reply({error:'本地读取失败，请重试。'}));
    else reply(result);
  });
  toggle.onclick=event=>{
    if(suppressClick&&event.detail!==0){suppressClick=false;return;}
    if(!shell){
      createPanel();
    }else{
      if(!shell.hidden)frame.contentWindow.postMessage({type:'mega-frame-collapsed'},extensionOrigin);
      shell.hidden=!shell.hidden;
      if(!shell.hidden){
        applyPanelRect();
        frame.contentWindow.postMessage({type:'mega-frame-opened'},extensionOrigin);
      }
    }
    toggle.setAttribute('aria-expanded',String(!shell.hidden));
    toggle.setAttribute('aria-label',shell.hidden?'展开 Mega 石助手':'收起 Mega 石助手');
  };
  document.body.append(host);
  void window.SpiderSweepPending?.().then(pending=>{
    if(pending&&!shell)createPanel(true);
  });
  place();
  void chrome.storage.local.get(['megaFloatingDock','megaFloatingRect','megaFloatingLocked']).then(({megaFloatingDock:value,megaFloatingRect:rect,megaFloatingLocked:locked})=>{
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
