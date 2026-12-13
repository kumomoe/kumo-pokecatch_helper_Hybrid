(() => {
  'use strict';
  const local='http://127.0.0.1:8921';
  function setup(){
    const by=id=>document.getElementById(id);
    const dialog=by('coyote-obs-dialog'), preview=by('obs-preview'), address=by('obs-url'), note=by('obs-status');
    const theme=by('obs-theme'), dark=by('obs-dark');
    const key='spiderCoyoteObs';
    let secret='',id='',started=false,visible=false,inFlight=false,next=0,range='5–10',state='已暂停';
    async function setSession(value){
      secret=value;
      const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret));
      id=Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
    }
    const session=chrome.storage.local.get(key).then(async data=>{
      if(!/^[a-f0-9]{64}$/.test(data[key]||''))return;
      await setSession(data[key]);
      started=true;
    }).catch(()=>{});
    function refresh(){
      preview.classList.toggle('dark',dark.checked);
      preview.classList.toggle('compact',theme.value==='compact');
      if(id){
        const url=new URL('/viewer',local);
        url.search=new URLSearchParams({id,theme:theme.value,dark:dark.checked?'1':'0'});
        address.value=url.href;
      }
    }
    async function publish(){
      if(!started||!visible||inFlight||Date.now()<next)return;
      inFlight=true;
      try{
        const response=await fetch(local+'/state',{
          method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({secret,range,state}),
          signal:AbortSignal.timeout(1000)
        });
        if(!response.ok)throw Error('Relay unavailable');
        if(dialog.open)note.textContent='本地 OBS 服务已连接。';
        next=Date.now()+1000;
      }catch{
        if(dialog.open)note.textContent='本地 OBS 服务未连接。先运行插件目录中的「启动 OBS 联动.cmd」。';
        next=Date.now()+4000;
      }finally{inFlight=false;}
    }
    by('coyote-obs').onclick=async()=>{
      await session;
      if(!id){
        await setSession(crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-',''));
        await chrome.storage.local.set({[key]:secret}).catch(()=>{});
      }
      refresh();
      if(!dialog.open)dialog.showModal();
      started=true;
      note.textContent='正在连接本地 OBS 服务…';
      next=0;
      void publish();
    };
    by('obs-close').onclick=()=>dialog.close();
    theme.onchange=dark.onchange=refresh;
    by('obs-copy').onclick=async()=>{
      try{await navigator.clipboard.writeText(address.value);note.textContent='地址已复制。';}
      catch{address.focus();address.select();note.textContent='请复制已选中的地址。';}
    };
    setInterval(()=>void publish(),1200);
    return {update(newRange,newState){
      range=newRange;
      state=newState;
      by('obs-range').textContent=range;
      by('obs-state').textContent=state;
    },setVisible(value){
      if(!value&&visible){next=0;void publish();}
      visible=value;
    },hide(){if(dialog.open)dialog.close();}};
  }
  window.SpiderCoyoteOBS={setup};
})();
