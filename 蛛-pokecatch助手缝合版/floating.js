(() => {
  'use strict';
  const host=document.createElement('div');
  const root=host.attachShadow({mode:'closed'});
  const style=document.createElement('style');
  style.textContent=`
    :host{all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483646}
    button{position:absolute;z-index:1;font:700 14px system-ui;color:#292929;pointer-events:auto;
      background:linear-gradient(145deg,#e9e9e9f5,#d2d2d2dc);border:1px solid #eeeeeeae;box-shadow:inset 0 1px #f5f5f585;
      padding:10px 6px;touch-action:none;user-select:none;cursor:grab}
    :host([data-edge=right]) button{border-radius:12px 0 0 12px}
    :host([data-edge=left]) button{border-radius:0 12px 12px 0}
    :host([data-edge=top]) button{border-radius:0 0 12px 12px}
    :host([data-edge=bottom]) button{border-radius:12px 12px 0 0}
    :host([data-dragging]) button{border-radius:10px;cursor:grabbing}
    button:focus-visible{outline:2px solid white;outline-offset:-4px}
    iframe{position:absolute;box-sizing:border-box;width:min(600px,calc(100% - 38px));pointer-events:auto;
      height:calc(100% - 28px);border:1px solid #ebebeba8;border-radius:22px;background:transparent;
      box-shadow:0 10px 22px #0003;backdrop-filter:blur(9px)}
    :host([data-edge=right]) iframe{right:29px;top:14px}
    :host([data-edge=left]) iframe{left:29px;top:14px}
    :host(:is([data-edge=top],[data-edge=bottom])) iframe{left:var(--frame-left);height:calc(100% - 56px)}
    :host([data-edge=top]) iframe{top:46px}
    :host([data-edge=bottom]) iframe{bottom:46px}
    iframe[hidden]{display:block;visibility:hidden;pointer-events:none;backdrop-filter:none}
    @media(prefers-reduced-transparency:reduce){iframe{background:#dedede;backdrop-filter:none}}
  `;
  const toggle=document.createElement('button');
  toggle.type='button';
  toggle.textContent='蛛';
  toggle.title='点击打开，拖动吸附到屏幕四边';
  toggle.setAttribute('aria-label','展开 Mega 石助手');
  toggle.setAttribute('aria-expanded','false');
  root.append(style,toggle);
  let frame;
  const edges=['left','right','top','bottom'];
  const arrows={ArrowLeft:'left',ArrowRight:'right',ArrowUp:'top',ArrowDown:'bottom'};
  const clamp=(n,low,high)=>Math.min(Math.max(n,low),Math.max(low,high));
  let dock={edge:'right',fraction:.48};
  let gesture;
  let suppressClick=false;
  let movedLocally=false;
  function position(x,y){
    const width=host.clientWidth,height=host.clientHeight;
    const w=toggle.offsetWidth,h=toggle.offsetHeight;
    toggle.style.left=clamp(x-w/2,0,width-w)+'px';
    toggle.style.top=clamp(y-h/2,0,height-h)+'px';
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
  }
  function setDock(edge,fraction){
    movedLocally=true;
    dock={edge,fraction:clamp(fraction,0,1)};
    place();
    void chrome.storage.local.set({megaFloatingDock:dock});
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
  window.addEventListener('resize',()=>{if(!gesture?.moved)place();},{passive:true});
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
    if(!frame){
      frame=document.createElement('iframe');
      frame.title='蛛-v4.64-缝合版';
      frame.src=chrome.runtime.getURL('panel.html?floating=1');
      root.prepend(frame);
    }else{
      if(!frame.hidden)frame.contentWindow.postMessage({type:'mega-frame-collapsed'},extensionOrigin);
      frame.hidden=!frame.hidden;
      if(!frame.hidden)frame.contentWindow.postMessage({type:'mega-frame-opened'},extensionOrigin);
    }
    toggle.setAttribute('aria-expanded',String(!frame.hidden));
    toggle.setAttribute('aria-label',frame.hidden?'展开 Mega 石助手':'收起 Mega 石助手');
  };
  document.body.append(host);
  place();
  void chrome.storage.local.get('megaFloatingDock').then(({megaFloatingDock:value})=>{
    if(movedLocally||gesture?.moved||!edges.includes(value?.edge)||!Number.isFinite(value.fraction))return;
    dock={edge:value.edge,fraction:clamp(value.fraction,0,1)};
    place();
  });
})();
