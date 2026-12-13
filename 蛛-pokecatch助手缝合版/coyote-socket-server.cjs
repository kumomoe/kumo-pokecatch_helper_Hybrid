'use strict';

const http=require('node:http');
const {networkInterfaces}=require('node:os');
const {randomUUID}=require('node:crypto');
const {WebSocket,WebSocketServer}=require('./vendor/ws');

const port=8922;
const localhost='127.0.0.1';
const extensionOrigin=/^chrome-extension:\/\/[a-p]{32}$/;
const lanIp=/^(?:192\.168\.|10\.\d{1,3}\.|172\.(?:1[6-9]|2\d|3[01])\.)\d{1,3}\.\d{1,3}$/;
const sessions=new Map();
const sockets=new WebSocketServer({noServer:true,maxPayload:8192});
const send=(socket,data)=>{
  if(socket?.readyState===WebSocket.OPEN)socket.send(JSON.stringify(data));
};
const toApp=(session,type,message)=>send(session.app,{type,clientId:session.id,targetId:session.target,message});
const report=session=>send(session.control,{type:'status',linked:session.linked,ready:!!session.limits});

function stop(session){
  if(!session.output)return;
  clearTimeout(session.output.timer);
  session.output=null;
  for(const index of [1,2]){
    toApp(session,'msg','clear-'+index);
    toApp(session,'msg','strength-'+index+'+2+0');
  }
}

function play(session,data){
  if(!session.linked||!session.limits||session.output)throw Error('请先连接手机和设备，等候强度上限同步。');
  const {a,b,framesA,framesB}=data;
  const validFrames=frames=>Array.isArray(frames)&&frames.length>=10&&frames.length<=100&&frames.length%10===0&&
    frames.every(frame=>typeof frame==='string'&&/^(?:[0-9a-f]{2}){8}$/i.test(frame)&&
      [0,2,4,6].every(offset=>{
        const frequency=parseInt(frame.slice(offset,offset+2),16);
        const level=parseInt(frame.slice(offset+8,offset+10),16);
        return frequency>=10&&frequency<=100&&level<=30;
      }));
  if(![a,b].every(value=>Number.isInteger(value)&&value>=0&&value<=100)||a===0||
    !validFrames(framesA)||!validFrames(framesB)||framesA.length!==framesB.length){
    throw Error('输出参数无效。');
  }
  const requested=[Math.min(a,session.limits[0]),Math.min(b,session.limits[1])];
  if(!requested[0])throw Error('DG-Lab App 的 A 通道强度上限为 0。');
  const output={timer:null,requested,waiting:true};
  session.output=output;
  for(const [index,strength] of requested.entries()){
    toApp(session,'msg','clear-'+(index+1));
    toApp(session,'msg','strength-'+(index+1)+'+2+'+strength);
  }
  const end=message=>{
    if(session.output!==output)return;
    stop(session);
    send(session.control,{type:'finished',error:message});
  };
  output.timer=setTimeout(()=>end('未收到设备强度确认，输出已停止。'),1800);
  output.confirm=()=>{
    if(!output.waiting)return;
    output.waiting=false;
    clearTimeout(output.timer);
    let index=0;
    const started=performance.now();
    function tick(){
      if(session.output!==output)return;
      if(index>=framesA.length){end();return;}
      if(performance.now()-started>index*100+120){end('波形发送中断，输出已停止。');return;}
      const next=Math.min(index+4,framesA.length);
      toApp(session,'msg','pulse-A:'+JSON.stringify(framesA.slice(index,next)));
      if(requested[1])toApp(session,'msg','pulse-B:'+JSON.stringify(framesB.slice(index,next)));
      index=next;
      output.timer=setTimeout(tick,Math.max(0,started+index*100-performance.now()));
    }
    tick();
  };
}

function appLink(socket,session){
  session.app=socket;
  session.target='';
  toApp(session,'bind','targetId');
  const bindTimer=setTimeout(()=>socket.close(),20000);
  const heartbeat=setInterval(()=>toApp(session,'heartbeat','200'),15000);
  socket.on('message',raw=>{
    let data;
    try{data=JSON.parse(raw);}catch{return;}
    if(!data||data.clientId!==session.id)return;
    if(!session.linked&&data.type==='bind'&&data.message==='DGLAB'&&
      typeof data.targetId==='string'&&data.targetId.length>0&&data.targetId.length<=100){
      clearTimeout(bindTimer);
      session.target=data.targetId;
      session.linked=true;
      toApp(session,'bind','200');
      toApp(session,'msg','clear-1');
      toApp(session,'msg','clear-2');
      report(session);
      return;
    }
    if(!session.linked||data.targetId!==session.target||data.type!=='msg')return;
    const match=typeof data.message==='string'&&/^strength-(\d{1,3})\+(\d{1,3})\+(\d{1,3})\+(\d{1,3})$/.exec(data.message);
    if(!match)return;
    const [,a,b,la,lb]=match.map(Number);
    if([a,b,la,lb].some(value=>value>200))return;
    session.limits=[la,lb];
    const active=session.output;
    if(active){
      const [targetA,targetB]=active.requested;
      if(la<targetA||lb<targetB||(!active.waiting&&(a>targetA||b>targetB))){
        stop(session);
        send(session.control,{type:'finished',error:'设备强度或上限已变更，输出已停止。'});
      }else if(a===targetA&&b===targetB)active.confirm();
    }
    report(session);
  });
  socket.on('close',()=>{
    clearTimeout(bindTimer);
    clearInterval(heartbeat);
    stop(session);
    session.app=null;
    session.linked=false;
    session.limits=null;
    report(session);
    if(!session.control)sessions.delete(session.id);
  });
}

function controlLink(socket){
  let session;
  const addresses=Object.values(networkInterfaces()).flat().filter(item=>item.family==='IPv4'&&lanIp.test(item.address))
    .map(item=>item.address);
  socket.on('message',raw=>{
    try{
      const data=JSON.parse(raw);
      if(data.type==='bind'&&!session){
        if(data.id){
          session=sessions.get(data.id);
          if(!session?.linked||session.control){session=null;throw Error('找不到空闲的已配对客户端 ID。');}
        }else{
          if(sessions.size>=8)throw Error('本地配对数已满，请先断开不用的设备。');
          const id=randomUUID();
          session={id,linked:false,control:null,app:null,limits:null,output:null};
          sessions.set(id,session);
        }
        session.control=socket;
        send(socket,{type:'session',id:session.id,addresses:[...new Set(addresses)]});
        report(session);
      }else if(data.type==='play'&&session)play(session,data);
      else if(data.type==='stop'&&session){stop(session);send(socket,{type:'finished'});}
    }catch(error){send(socket,{type:'error',message:error.message});}
  });
  socket.on('close',()=>{
    if(!session)return;
    stop(session);
    session.control=null;
    if(!session.app)sessions.delete(session.id);
  });
}

const server=http.createServer((_,res)=>res.writeHead(404).end());
server.on('upgrade',(req,socket,head)=>{
  let url;
  try{url=new URL(req.url,'http://localhost');}catch{socket.destroy();return;}
  const ip=req.socket.remoteAddress?.replace(/^::ffff:/,'');
  if(url.pathname==='/spider'&&ip===localhost&&extensionOrigin.test(req.headers.origin||'')){
    sockets.handleUpgrade(req,socket,head,ws=>attach(ws,controlLink));
  }else if(url.pathname.startsWith('/dglab_ws/')&&lanIp.test(ip||'')){
    const session=sessions.get(url.pathname.slice('/dglab_ws/'.length));
    if(!session?.control||session.app){socket.destroy();return;}
    sockets.handleUpgrade(req,socket,head,ws=>attach(ws,link=>appLink(link,session)));
  }else socket.destroy();
});

function attach(socket,connect){
  socket.alive=true;
  socket.on('error',()=>socket.terminate());
  socket.on('pong',()=>{socket.alive=true;});
  connect(socket);
}
const keepAlive=setInterval(()=>{
  for(const socket of sockets.clients){
    if(!socket.alive){socket.terminate();continue;}
    socket.alive=false;
    socket.ping();
  }
},5000);
keepAlive.unref();
server.listen(port,'0.0.0.0',()=>console.log('Spider DG-Lab LAN service ready on port '+port));
for(const signal of ['SIGINT','SIGTERM']){
  process.once(signal,()=>{
    for(const session of sessions.values())stop(session);
    for(const socket of sockets.clients)socket.close();
    server.close();
    setTimeout(()=>process.exit(),1000).unref();
  });
}
