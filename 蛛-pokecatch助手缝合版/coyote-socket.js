(() => {
  'use strict';
  const url='ws://127.0.0.1:8922/spider';
  const waitLimit=15000;

  function open(id,notify){
    const socket=new WebSocket(url);
    let connected=false,ready=false,pending;
    const send=data=>{
      if(socket.readyState!==WebSocket.OPEN)throw Error('本地连接服务已断开。');
      socket.send(JSON.stringify(data));
    };
    const timer=setTimeout(()=>{
      notify({error:'本地连接服务无响应。'});
      socket.close();
    },4000);
    function finish(error){
      if(!pending)return;
      const {resolve,reject,timer}=pending;
      pending=null;
      clearTimeout(timer);
      if(error)reject(Error(error));
      else resolve();
    }
    socket.onopen=()=>send({type:'bind',id});
    socket.onmessage=event=>{
      let data;
      try{data=JSON.parse(event.data);}catch{return;}
      if(data.type==='session'){
        clearTimeout(timer);
        notify({session:data});
      }else if(data.type==='status'){
        connected=data.linked===true;
        ready=connected&&data.ready===true;
        if(!connected)finish('手机端已断开。');
        notify({connected,ready});
      }else if(data.type==='finished')finish(data.error);
      else if(data.type==='error'){
        if(pending)finish(data.message);
        else{
          notify({error:data.message});
          socket.close();
        }
      }
    };
    socket.onclose=()=>{
      clearTimeout(timer);
      connected=ready=false;
      finish('本地连接服务已断开。');
      notify({closed:true});
    };
    return {
      get connected(){return connected;},
      get ready(){return ready;},
      close(){
        if(socket.readyState===WebSocket.OPEN)send({type:'stop'});
        socket.close();
      },
      play(config){
        if(!ready||pending)throw Error('设备尚未准备就绪。');
        const frameCount=config.durationMs/100;
        const frames=offset=>Array.from({length:frameCount},(_,index)=>
          Array.from(window.SpiderCoyote.packet(config,index).slice(offset,offset+8),byte=>byte.toString(16).padStart(2,'0')).join(''));
        const payload={type:'play',a:config.strength,b:config.channel.includes('B')?config.strengthB:0,
          framesA:frames(4),framesB:frames(12)};
        return new Promise((resolve,reject)=>{
          pending={resolve,reject,timer:setTimeout(()=>{
            if(socket.readyState===WebSocket.OPEN)send({type:'stop'});
            finish('等待输出确认超时。');
          },waitLimit)};
          try{send(payload);}catch(error){finish(error.message);}
        });
      }
    };
  }
  window.SpiderCoyoteSocket={open};
})();
