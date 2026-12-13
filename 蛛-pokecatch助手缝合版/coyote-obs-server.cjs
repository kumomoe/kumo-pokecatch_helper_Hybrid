'use strict';

const http=require('node:http');
const {createHash}=require('node:crypto');
const states=new Map();
const statesAllowed=new Set(['已暂停','已启用','输出中']);
const readKey=/^[a-f0-9]{64}$/;
const expires=15000;
const port=8921;

const viewer=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>蛛 · 郊狼 OBS 仪表</title><style>
html,body{height:100%;margin:0;background:transparent;font:16px/1.35 system-ui,sans-serif}body{display:grid;place-items:center}
main{position:relative;width:min(85vmin,320px);aspect-ratio:1;border-radius:50%;background:#f7f7f7;color:#24262a;display:grid;place-items:center;text-align:center;box-shadow:0 2px 13px #0004}
main::before{content:"";position:absolute;inset:7%;border-radius:50%;background:conic-gradient(#57595e 0deg 113deg,#96816b 113deg 180deg,#d9dadd 180deg);mask:radial-gradient(transparent 56%,#000 57%)}
main>div{position:relative;display:grid;gap:6px}strong{font-size:clamp(16px,9vw,40px)}small{font-weight:700}
.dark main{background:#242529;color:#fff}.compact main{aspect-ratio:auto;border-radius:12px;padding:12px 0}.compact main::before{display:none}
</style><script defer src="/viewer.js"></script></head>
<body><main><div><strong id="range">—</strong><small>MAX 100</small><small id="mode">等待插件</small></div></main></body></html>`;
const viewerScript=`
const query=new URLSearchParams(location.search);
const id=query.get('id')||'';
document.body.classList.toggle('dark',query.get('dark')==='1');
document.body.classList.toggle('compact',query.get('theme')==='compact');
const range=document.getElementById('range'), mode=document.getElementById('mode');
async function update(){
 try{
  const response=await fetch('/state?id='+encodeURIComponent(id),{cache:'no-store'});
  if(!response.ok)throw Error();
  const state=await response.json();
  range.textContent=state.range; mode.textContent=state.state;
 }catch{range.textContent='—';mode.textContent='等待插件';}
}
void update();setInterval(update,800);`;

const server=http.createServer((req,res)=>{
  const send=(status,body='',type='text/plain; charset=utf-8')=>{
    res.writeHead(status,{'Content-Type':type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
    res.end(body);
  };
  if(req.headers.host!=='127.0.0.1:'+port)return send(403);
  const url=new URL(req.url,'http://127.0.0.1');
  if(url.pathname==='/state'&&(req.method==='POST'||req.method==='OPTIONS')){
    const origin=req.headers.origin||'';
    if(!/^chrome-extension:\/\/[a-p]{32}$/.test(origin))return send(403);
    res.setHeader('Access-Control-Allow-Origin',origin);
    res.setHeader('Vary','Origin');
    res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers','Content-Type');
    if(req.method==='OPTIONS')return send(204);
    let body='';
    req.setEncoding('utf8');
    req.on('data',part=>{body+=part;if(body.length>512)req.destroy();});
    req.on('end',()=>{
      try{
        const {secret,range,state}=JSON.parse(body);
        if(typeof secret!=='string'||!readKey.test(secret)||typeof range!=='string'||!/^(?:100|\d{1,2})–(?:100|\d{1,2})$/.test(range)||!statesAllowed.has(state)){
          return send(400);
        }
        const id=createHash('sha256').update(secret).digest('hex');
        const now=Date.now();
        for(const [key,value] of states)if(now-value.at>expires)states.delete(key);
        if(!states.has(id)&&states.size>=64)return send(429);
        states.set(id,{range,state,at:now});
        send(204);
      }catch{send(400);}
    });
    return;
  }
  if(req.method!=='GET')return send(405);
  if(url.pathname==='/viewer')return send(200,viewer,'text/html; charset=utf-8');
  if(url.pathname==='/viewer.js')return send(200,viewerScript,'text/javascript; charset=utf-8');
  if(url.pathname==='/state'){
    const id=url.searchParams.get('id'), value=readKey.test(id||'')&&states.get(id);
    if(!value||Date.now()-value.at>expires)return send(404);
    return send(200,JSON.stringify({range:value.range,state:value.state}),'application/json; charset=utf-8');
  }
  send(404);
});
server.on('error',error=>{console.error(error.message);process.exitCode=1;});
server.listen(port,'127.0.0.1',()=>console.log('Spider OBS: http://127.0.0.1:'+port));
