/* PokeCatch小助手 —— 界面样式表（供 ui.js 挂载到 Shadow DOM）。 */
(function (root) {
  'use strict';
  const PCC = root.PCC = root.PCC || {};
  PCC.uiStyle = `
:host{all:initial}
.root{--bg:#0e1424;--card:#172036;--card2:#212b46;--line:#2a3554;--text:#eef4ff;--dim:#93a1c0;--accent:#5ccbf5;--on-accent:#06192b;--hot:#ff7a52;
  --ok:#52c995;--warn:#f2bd55;--bad:#f0707a;--info:#93b4ff;--gold:#f5c451;--shadow:0 26px 70px rgba(2,6,18,.62);--key-sh:0 7px 12px -4px rgba(0,0,0,.5);
  /* 图鉴机的「硬件」：机身、镜头、屏幕边框，深浅两种主题都一样 */
  --case:linear-gradient(180deg,#f43b53 0,#dc0a2d 150px,#b50625 100%);
  --case-rim:inset 0 1.5px 0 rgba(255,255,255,.4),inset 0 -2px 0 rgba(80,0,12,.42),inset 0 0 0 1px rgba(90,0,14,.38);
  --lens:#2b9de6;--lens-hi:#a8e7ff;--lens-deep:#0a4a8f;--lens-glow:rgba(110,210,255,.9);
  --bezel:linear-gradient(180deg,#eceef1,#d0d4da);
  font:13px/1.55 "HarmonyOS Sans SC","MiSans","PingFang SC","Microsoft YaHei UI","Noto Sans SC",system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--text);-webkit-text-size-adjust:100%}
.root.light{--bg:#f4f8fd;--card:#fff;--card2:#e8f0fa;--line:#d5e0ee;--text:#18263c;--dim:#5d6f8a;--accent:#1b8fd2;--on-accent:#fff;--hot:#e2502f;--ok:#1c9a62;--warn:#a8721a;--bad:#d1414d;--info:#2f6bd0;--gold:#b98510;
  --shadow:0 24px 60px rgba(110,10,30,.26);--key-sh:0 6px 10px -4px rgba(30,50,90,.32)}
*{box-sizing:border-box}
/* 仅在切换配色瞬间（.theming 挂 400ms）启用淡入淡出，平时不让上百个节点常驻 transition */
.root.theming .display,.root.theming .body,.root.theming .card,.root.theming .hero,.root.theming .chip,.root.theming .seg,.root.theming .note,.root.theming .hud .hs{transition:background-color .35s,color .35s,box-shadow .35s}
.dragging-shell{transition:none!important;will-change:transform}
button,select,input{font:inherit;color:inherit}
button{cursor:pointer}
button:focus-visible,select:focus-visible,input:focus-visible,[tabindex]:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
b{font-weight:650}
small{font-size:12px;color:var(--dim)}

/* 镜头（面板、悬浮按钮共用）：--ls 镜面直径，--lr 白圈宽。::before 是亮起来时的光，::after 是外面的光晕 */
.lens{position:absolute;width:var(--ls,34px);height:var(--ls,34px);border-radius:50%;pointer-events:none;
  background:radial-gradient(circle at 36% 32%,#fff 0 8%,var(--lens-hi) 15%,var(--lens) 48%,var(--lens-deep) 82%,#062a55 100%);
  box-shadow:inset 0 -2px 4px rgba(0,25,70,.5),0 0 0 1px rgba(30,0,6,.55),0 0 0 var(--lr,5px) #f2f4f7,0 0 0 calc(var(--lr,5px) + 1.5px) rgba(70,0,12,.55)}
.lens::before,.lens::after{content:"";position:absolute;border-radius:50%;opacity:0;transition:opacity .25s}
.lens::before{inset:0;background:radial-gradient(circle at 50% 46%,rgba(225,250,255,.9),rgba(130,220,255,.45) 58%,transparent 76%)}
.lens::after{inset:calc(-1 * var(--lr,5px));box-shadow:0 0 14px 4px var(--lens-glow)}
/* 正在游戏里操作：镜头一闪一闪（面板收起时看悬浮按钮也知道） */
.busy .lens::before,.busy .lens::after{animation:lit 1s ease-in-out infinite}
@keyframes lit{50%{opacity:1}}
/* 打开面板时开机：镜头亮一下，三颗灯依次闪过 */
.panel.open .lens{animation:boot .8s ease-out}
@keyframes boot{0%{filter:brightness(.5)}35%{filter:brightness(1.55)}}
.panel.open .led{animation:ledboot .5s ease-out backwards}
.panel.open .led.y{animation-delay:.12s}.panel.open .led.g{animation-delay:.24s}
@keyframes ledboot{0%{filter:brightness(.45)}50%{filter:brightness(2.1)}}
/* 三颗小灯：红 = 有要紧的事，黄 = 有自动操作在跑，绿 = 读到了存档（.root 上的 l-r / l-y / l-g） */
.leds{position:absolute;display:flex;gap:var(--lg,7px)}
.led{position:relative;display:block;flex:none;width:var(--ld,10px);height:var(--ld,10px);border-radius:50%;font-style:normal;
  background:radial-gradient(circle at 34% 30%,rgba(255,255,255,.55) 0 16%,transparent 44%) var(--off);
  box-shadow:0 0 0 1.5px rgba(60,0,10,.5),inset 0 -1px 2px rgba(0,0,0,.35);transition:background-color .3s}
.led::after{content:"";position:absolute;inset:-1px;border-radius:50%;box-shadow:0 0 8px 2px var(--on);opacity:0;transition:opacity .3s}
.led.r{--on:#ff4d4d;--off:#8e1729}.led.y{--on:#ffd43c;--off:#8a6912}.led.g{--on:#52e07e;--off:#1c6538}
.l-r .led.r,.l-y .led.y,.l-g .led.g{background-color:var(--on)}
.l-r .led.r::after,.l-y .led.y::after,.l-g .led.g::after{opacity:.75}
.l-r .led.r::after{animation:alarm 1.6s ease-in-out infinite}
@keyframes alarm{50%{opacity:.1}}

/* 悬浮按钮：迷你图鉴机，屏幕上是作者的头像 */
.launcher{position:fixed;z-index:2147483646;top:56%;transform:translateY(-50%);width:56px;height:76px;padding:0;border:0;background:transparent;user-select:none;touch-action:none;
  filter:drop-shadow(0 9px 12px rgba(2,6,18,.45));transition:transform .15s,filter .2s;--ls:12px;--lr:2.5px;--ld:5px;--lg:3px}
.launcher::before,.launcher::after{content:"";position:absolute;z-index:-1;background:var(--case)}
.launcher::before{inset:6px 0 0;border-radius:8px 14px 15px 15px;background-position:0 -6px;background-size:100% calc(100% + 6px);box-shadow:var(--case-rim)}
.launcher::after{top:0;left:0;width:33px;height:24px;border-radius:14px 0 0;clip-path:polygon(0 0,calc(100% - 9px) 0,100% 6px,100% 100%,0 100%);box-shadow:inset 0 1.5px 0 rgba(255,255,255,.4)}
.launcher.right{right:12px}.launcher.left{left:12px}
/* 三颗灯离右上角的圆角远一点，也不和提醒的红点挤在一起 */
.launcher .lens{left:9px;top:9px}
.launcher .leds{left:28px;top:12px}
.launcher img,.launcher .ph{position:absolute;left:7px;top:28px;width:42px;height:40px;border-radius:3px;object-fit:cover;pointer-events:none;-webkit-user-drag:none;
  box-shadow:0 0 0 3px #dfe2e6,0 0 0 4px rgba(70,0,12,.5)}
.launcher .ph{display:grid;place-items:center;background:var(--bg);color:var(--text);font-weight:700}
.launcher:hover{transform:translateY(-50%) scale(1.06) rotate(-3deg)}
.launcher:active{transform:translateY(-50%) scale(.96)}
.launcher.on{filter:drop-shadow(0 0 6px var(--lens-glow))}
.launcher.on .lens::after{opacity:.8}
.launcher .dot{position:absolute;top:-7px;right:-7px;width:14px;height:14px;border-radius:50%;background:#ff4d4d;border:2.5px solid #fff;box-shadow:0 0 6px rgba(255,77,77,.85);display:none}
.launcher.alert .dot{display:block;animation:pulse 1.4s ease-in-out infinite}
@keyframes pulse{50%{transform:scale(.72);opacity:.55}}

/* 面板 = 机身：主体（::before）从 14px 往下；左上角的盖子（::after）高出一截，斜着收到右边 */
.panel{position:fixed;z-index:2147483647;top:calc((100vh - var(--ph))/2);width:min(var(--p48-width,452px),calc(100vw - 96px));max-height:var(--ph);--ph:var(--p48-height,min(80vh,680px));display:none;flex-direction:column;padding:0 10px 11px;contain:layout style}
.panel::before,.panel::after{content:"";position:absolute;z-index:-1;background:var(--case)}
.panel::before{inset:14px 0 0;border-radius:22px 28px 30px 30px;background-position:0 -14px;background-size:100% calc(100% + 14px);box-shadow:var(--case-rim),var(--shadow)}
.panel::after{top:0;left:0;width:182px;height:48px;border-radius:28px 0 0;clip-path:polygon(0 0,calc(100% - 28px) 0,100% 14px,100% 100%,0 100%);box-shadow:inset 0 1.5px 0 rgba(255,255,255,.4),inset 1px 0 0 rgba(90,0,14,.38)}
.panel.right{right:80px;transform-origin:100% 40%}.panel.left{left:80px;transform-origin:0 40%}
.panel.open{display:flex;animation:pop .2s cubic-bezier(.2,.9,.3,1.2)}
@keyframes pop{from{opacity:0;transform:translateY(10px) scale(.96)}}
/* 顶栏：镜头在盖子上，三颗灯在镜头右边，标题在灯下面，关闭在右边 */
.head{position:relative;flex:none;display:flex;align-items:center;gap:2px;height:62px;padding:20px 0 0 60px;color:#fff}
.head .lens{left:7px;top:13px}
.head .leds{left:61px;top:9px}
.head .led{cursor:help}
.head h1{flex:1 1 auto;min-width:0;margin:0 0 0 1px;font-size:15px;font-weight:700;letter-spacing:.3px;line-height:1.25;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-shadow:0 1px 0 rgba(90,0,12,.5)}
.head h1 small{display:block;font-weight:500;font-size:10.5px;color:rgba(255,255,255,.82);letter-spacing:.2px;overflow:hidden;text-overflow:ellipsis;text-shadow:none}
.icon{border:0;background:transparent;color:var(--dim);padding:5px 9px;border-radius:9px;font-size:12px;white-space:nowrap}
.icon:hover{background:var(--card2);color:var(--text)}
.head .icon{flex:none;color:rgba(255,255,255,.92);border-radius:50%;width:32px;height:32px;padding:0;display:grid;place-items:center;font-size:13px}
.head .icon:hover{background:rgba(255,255,255,.18);color:#fff}
.head .icon:active{background:rgba(70,0,12,.25)}
.head .icon:focus-visible{outline-color:#fff}
.head .theme svg{width:17px;height:17px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.head .back{display:none;width:28px;font-size:23px;line-height:1;padding-bottom:3px;margin-left:-6px}
.panel.sub .head .back{display:grid}
/* 按住顶栏（按钮以外）拖动面板，双击顶栏回到默认位置 */
.head{cursor:move;touch-action:none;user-select:none}
.head .icon{cursor:pointer}
/* 屏幕的灰色边框：上沿两颗红点，左下角斜切；下沿是回首页的红色圆钮和喇叭孔 */
/* 边框画在 ::after 上（斜切用 clip-path），屏幕本身不裁剪，里面的滚动不受影响 */
.screen{position:relative;isolation:isolate;flex:1;min-height:0;display:flex;flex-direction:column;padding:15px 8px 0}
.screen::after{content:"";position:absolute;inset:0;z-index:-1;border-radius:9px 9px 12px 9px;background:var(--bezel);
  box-shadow:inset 0 1.5px 0 rgba(255,255,255,.85),inset 0 -1.5px 0 rgba(0,0,0,.16);clip-path:polygon(0 0,100% 0,100% 100%,30px 100%,0 calc(100% - 30px))}
.screen::before{content:"";position:absolute;top:5px;left:50%;width:6px;height:6px;margin-left:-11px;border-radius:50%;background:#e2223a;box-shadow:16px 0 0 #e2223a}
.display{flex:1;min-height:0;display:flex;flex-direction:column;background:var(--bg);border-radius:6px;overflow:hidden;box-shadow:0 0 0 1.5px #3a404c}
.light .display{box-shadow:0 0 0 1.5px #a3acb9}
.base{flex:none;display:flex;align-items:center;justify-content:space-between;height:32px;padding:0 6px 0 24px}
.homekey{display:grid;place-items:center;width:32px;height:28px;padding:0;border:0;border-radius:9px;background:transparent}
.homekey::before{content:"";width:17px;height:17px;border-radius:50%;background:radial-gradient(circle at 36% 30%,#ff9d9d 0 14%,#e5233b 52%,#a20c22 100%);
  box-shadow:0 0 0 1.5px rgba(70,0,10,.55),0 2px 0 rgba(70,0,10,.35);transition:transform .08s,box-shadow .08s,filter .15s}
.homekey:hover::before{filter:brightness(1.12)}
.homekey:active::before{transform:translateY(1.5px);box-shadow:0 0 0 1.5px rgba(70,0,10,.55),0 .5px 0 rgba(70,0,10,.35)}
.homekey:focus-visible{outline:2px solid #1b6fd1;outline-offset:-1px}
.grille{display:flex;flex-direction:column;gap:3px;width:34px}
.grille i{display:block;height:2.5px;border-radius:2px;background:#5d636f;box-shadow:0 1px 0 rgba(255,255,255,.65)}
.opbar,.askbar{display:none;flex:none;align-items:center;gap:10px;padding:9px 14px;border-bottom:1px solid var(--line);font-size:12.5px}
.opbar{background:color-mix(in srgb,var(--hot) 13%,var(--bg))}
.askbar{background:color-mix(in srgb,var(--accent) 12%,var(--bg));align-items:flex-start}
.opbar.on,.askbar.on{display:flex}
.opbar span,.askbar span{flex:1;min-width:0}
.opbar small,.askbar small{display:block;margin-top:1px}
.askbar .acts{margin:1px 0 0;flex:none}
.body{flex:1;min-height:140px;overflow:auto;padding:12px 14px 14px;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;scroll-padding-top:8px;overflow-anchor:none}
/* 滚动条平时很淡，指到屏幕上才看得清 */
.body,.scroll-x{scrollbar-width:thin;scrollbar-color:color-mix(in srgb,var(--line) 55%,transparent) transparent;transition:scrollbar-color .2s}
.body:hover,.scroll-x:hover{scrollbar-color:var(--line) transparent}
.body::-webkit-scrollbar,.scroll-x::-webkit-scrollbar{width:8px;height:6px}
.body::-webkit-scrollbar-thumb,.scroll-x::-webkit-scrollbar-thumb{background:var(--line);border-radius:4px}
.body::-webkit-scrollbar-track,.scroll-x::-webkit-scrollbar-track{background:transparent}

/* 首页 */
.hero{display:flex;align-items:center;gap:13px;padding:12px 14px;border-radius:18px;
  background:linear-gradient(150deg,color-mix(in srgb,var(--accent) 11%,var(--card)),var(--card) 62%);
  box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 14%,var(--line))}
/* 头像装在和镜头一样的白圈里 */
.hero .ring{flex:none;width:54px;height:54px;padding:3px;border-radius:50%;background:#f2f4f7;box-shadow:0 0 0 1.5px rgba(0,0,0,.4),0 2px 6px rgba(0,0,0,.25)}
.light .hero .ring{box-shadow:0 0 0 1.5px #c3cbd6,0 2px 6px rgba(30,50,90,.15)}
.hero .ring img{display:block;width:100%;height:100%;border-radius:50%;object-fit:cover;box-shadow:0 0 0 1px rgba(0,0,0,.25)}
.hero .who{flex:1;min-width:0}
.hero .who>b{display:block;font-size:16px;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hero .who>small{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.facts{display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:6px;font-size:12px;color:var(--dim)}
.facts b{color:var(--text);font-variant-numeric:tabular-nums}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 0}
.chip{display:inline-flex;align-items:center;gap:4px;padding:2px 9px;border-radius:999px;background:var(--card);font-size:12px;color:var(--dim);white-space:nowrap}
.chip b{color:var(--text);font-weight:600}
.todo{display:flex;align-items:center;gap:11px;width:100%;min-height:50px;text-align:left;border:0;background:transparent;padding:8px 12px 8px 10px;border-bottom:1px solid var(--line);transition:background-color .12s}
.todo:last-child{border-bottom:0}
.todo:hover{background:var(--card2)}
/* 每一行前面的小图标放进一个圆角小方块里，要紧的用红色底 */
.todo i{flex:none;display:grid;place-items:center;width:30px;height:30px;border-radius:10px;background:var(--card2);font-style:normal;font-size:15px;line-height:1}
.todo.hot i{background:color-mix(in srgb,var(--hot) 17%,var(--card2))}
.todo span{flex:1;min-width:0}
.todo span>b{display:block;line-height:1.35}
.todo span small{display:block;line-height:1.4;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.todo em{flex:none;font-style:normal;color:var(--dim);font-size:17px;line-height:1;transition:transform .12s}
.todo:hover em{transform:translateX(2px);color:var(--text)}
.todo.hot span>b{color:var(--hot)}
/* 首页的应用：图鉴机上的按键（每组一种颜色），按下去会往下沉；有事的应用键角上亮红灯，名字下面多一行现状 */
.tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px 4px;margin:8px 0 4px}
.tile{position:relative;display:flex;flex-direction:column;align-items:center;gap:7px;min-width:0;padding:4px 2px 2px;border:0;border-radius:14px;background:transparent;text-align:center}
.tile .ic{position:relative;flex:none;width:54px;height:46px;border-radius:12px;display:grid;place-items:center;color:#fff;
  background:linear-gradient(180deg,color-mix(in srgb,var(--c,var(--accent)) 70%,#fff) 0%,var(--c,var(--accent)) 52%,color-mix(in srgb,var(--c,var(--accent)) 86%,#000) 100%);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.42),inset 0 0 0 1px rgba(0,0,0,.1),0 3px 0 color-mix(in srgb,var(--c,var(--accent)) 52%,#000),var(--key-sh);
  transition:transform .07s,box-shadow .07s,filter .15s}
.tile .ic svg{width:23px;height:23px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;filter:drop-shadow(0 1px 1px rgba(0,0,0,.25))}
.tile:hover .ic{filter:brightness(1.08)}
.tile:active .ic{transform:translateY(2.5px);box-shadow:inset 0 1px 0 rgba(255,255,255,.42),inset 0 0 0 1px rgba(0,0,0,.1),0 .5px 0 color-mix(in srgb,var(--c,var(--accent)) 52%,#000),0 2px 4px -1px rgba(0,0,0,.3)}
.tile:focus-visible{outline:0}
.tile:focus-visible .ic{outline:2px solid var(--accent);outline-offset:3px}
.tile>span{display:block;width:100%;min-width:0}
.tile b{display:block;font-size:12px;font-weight:550;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tile small{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.tile.hot .ic::after{content:"";position:absolute;top:-4px;right:-4px;width:12px;height:12px;border-radius:50%;
  background:radial-gradient(circle at 35% 30%,#ffc2c2 0 15%,#ff3f4f 55%,#c5102a);box-shadow:0 0 0 2px var(--bg),0 0 7px rgba(255,64,80,.75)}
/* 现状最多两行，不再截成「1 队探险中 · 有…」 */
.tile.hot small{position:static;width:auto;height:auto;clip-path:none;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;margin-top:2px;padding:0 1px;font-size:10.5px;line-height:1.3;color:var(--hot);white-space:normal;overflow:hidden;word-break:break-all}
/* 分组标题前面是一颗同色的小按键，看得出哪组是哪个颜色 */
h2.grp::before{content:"";flex:none;align-self:center;width:11px;height:7px;border-radius:2.5px;background:var(--c);box-shadow:0 1.5px 0 color-mix(in srgb,var(--c) 52%,#000)}
/* 横排的大磁贴（首页的「一键托管」卡片） */
.tile.wide{flex-direction:row;gap:12px;text-align:left;background:var(--card);border-radius:16px;padding:10px 12px 11px;box-shadow:inset 0 0 0 1px var(--line)}
.tile.wide:hover{box-shadow:inset 0 0 0 1px var(--accent)}
.tile.wide .ic{width:42px;height:38px;border-radius:11px;--c:#2fa8e6}
.tile.wide .ic svg{width:21px;height:21px}
.tile.wide>span{flex:1}
.tile.wide b{font-size:13.5px;font-weight:650}
.tile.wide small{position:static;width:auto;height:auto;clip-path:none;display:block;font-size:12px;color:var(--dim);white-space:normal;line-height:1.35}
.tile.wide.hot{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--hot) 70%,transparent)}
.tile.wide.hot .ic{--c:var(--hot)}
.tile.wide.hot .ic::after{display:none}
.tile.wide.hot small{color:var(--dim)}

/* 通用 */
h2{margin:15px 2px 6px;font-size:12.5px;font-weight:600;color:var(--dim);display:flex;align-items:baseline;gap:8px;letter-spacing:.3px}
h2:first-child{margin-top:2px}
h2 small{font-weight:400;margin-left:auto;text-align:right;letter-spacing:0}
/* 带开关的小标题（views.js › headOpt）：开关在前，标题跟着亮 / 暗 */
h2.hopt{align-items:center;margin-top:18px}
h2.hopt label{display:inline-flex;align-items:center;gap:9px;cursor:pointer;color:var(--text);font-size:13px}
h2.hopt label:has(input:not(:checked)){color:var(--dim)}
.card{background:var(--card);border-radius:14px;padding:11px 13px;margin:8px 0;box-shadow:inset 0 0 0 1px var(--line)}
.card.hot{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--hot) 75%,transparent)}
.card.flat{padding:0;overflow:hidden}
.card .card{background:var(--card2);box-shadow:none}
.title{display:flex;align-items:center;gap:8px;font-weight:650}
/* 卡片标题前的宝可梦（传说、游走、精英）：原尺寸的像素图，上下借一点卡片的留白，标题行不会被撑得太高 */
.card>.title>.spr:first-child{width:68px;height:56px;margin:-15px -6px -11px -12px;image-rendering:pixelated}
.title .sp{flex:1}
.meta{color:var(--dim);font-size:12px;margin:2px 0 6px}
.line{display:flex;gap:8px;margin-top:5px}
.line>span:first-child{flex:none;width:4.4em;color:var(--dim)}
.line>span:last-child{flex:1;min-width:0}
.tag{display:inline-block;padding:1px 8px;border-radius:999px;font-size:11px;font-weight:600;background:var(--card2);color:var(--dim);white-space:nowrap}
.tag.ok{background:color-mix(in srgb,var(--ok) 17%,transparent);color:var(--ok)}
.tag.warn{background:color-mix(in srgb,var(--warn) 19%,transparent);color:var(--warn)}
.tag.bad{background:color-mix(in srgb,var(--bad) 17%,transparent);color:var(--bad)}
.tag.gold{background:color-mix(in srgb,var(--accent) 19%,transparent);color:var(--accent)}
.tag.hot{background:color-mix(in srgb,#fb923c 20%,transparent);color:#fb923c}
.type{display:inline-block;padding:0 6px;border-radius:5px;font-size:11px;font-style:normal;font-weight:600;color:#fff;background:var(--c);text-shadow:0 1px 1px rgba(0,0,0,.35);white-space:nowrap}
.gem{display:inline-flex;align-items:center;gap:4px;white-space:nowrap}
.gem i{width:9px;height:9px;border-radius:2px;transform:rotate(45deg);background:var(--c);flex:none}
.bar{height:6px;border-radius:3px;background:var(--card2);overflow:hidden;margin:8px 0 5px}
.bar i{display:block;height:100%;border-radius:3px;background:var(--accent)}
.bar.done i{background:var(--ok)}
.note{margin:8px 0;padding:9px 12px;border-radius:12px;background:var(--card);border-left:3px solid var(--line);font-size:12.5px}
.note.ok{border-left-color:var(--ok)}.note.warn{border-left-color:var(--warn)}.note.bad{border-left-color:var(--bad)}
.note.hot{border-left-color:var(--hot);background:color-mix(in srgb,var(--hot) 10%,var(--card))}
.note b{font-weight:700}
.card .note{background:var(--card2)}
.empty{padding:18px 14px;text-align:center;color:var(--dim)}
/* 分段选择：凹进去的轨道，选中的一段是浮起来的小药丸 */
.seg{display:flex;gap:2px;margin:8px 0;padding:3px;border-radius:12px;background:color-mix(in srgb,var(--bg) 55%,var(--card));box-shadow:inset 0 0 0 1px var(--line),inset 0 1px 3px rgba(0,0,0,.18)}
.seg button{flex:1;border:0;background:transparent;border-radius:9px;padding:6px 6px;color:var(--dim);font-weight:550;white-space:nowrap;transition:background .15s,color .15s,box-shadow .15s}
.seg button:hover:not(.on){color:var(--text);background:color-mix(in srgb,var(--text) 6%,transparent)}
.seg button.on{background:var(--card2);color:var(--accent);font-weight:700;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 45%,transparent),0 2px 6px rgba(0,0,0,.22)}
.light .seg button.on{background:#fff;box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 40%,transparent),0 2px 6px rgba(30,60,110,.12)}
.seg button small{display:block;font-size:11px}
/* 设置页的配色选择：左边标签，右边三段；下面一行说现在用的是哪种 */
.theme-pick{display:flex;align-items:center;gap:12px}
.theme-pick>span{flex:none}
.theme-pick .seg{flex:1;margin:0}
.seg button svg{width:14px;height:14px;margin:0 5px 0 -2px;vertical-align:-2px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
.theme-now{display:block;padding:6px 0 10px;border-bottom:1px solid var(--line)}
/* 按钮：普通的是浅底描边，主按钮是带一点渐变和投影的实心 */
.btn{border:0;background:var(--card2);border-radius:10px;padding:7px 14px;font-weight:600;white-space:nowrap;line-height:1.35;
  box-shadow:inset 0 0 0 1px var(--line),0 1px 0 rgba(255,255,255,.04);transition:box-shadow .15s,background .15s,filter .15s,transform .08s}
.btn:hover:not([disabled]){background:color-mix(in srgb,var(--accent) 9%,var(--card2));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 65%,transparent)}
.btn:active:not([disabled]){transform:scale(.96)}
.btn.main{background:linear-gradient(180deg,color-mix(in srgb,var(--accent) 88%,#fff) 0%,var(--accent) 100%);color:var(--on-accent);
  box-shadow:inset 0 1px 0 rgba(255,255,255,.28),0 3px 10px color-mix(in srgb,var(--accent) 32%,transparent)}
.btn.main:hover:not([disabled]){background:linear-gradient(180deg,color-mix(in srgb,var(--accent) 80%,#fff) 0%,var(--accent) 100%);box-shadow:inset 0 1px 0 rgba(255,255,255,.3),0 4px 14px color-mix(in srgb,var(--accent) 42%,transparent)}
.btn.small{padding:4px 11px;font-size:12px;border-radius:8px}
.btn[disabled]{opacity:.4;cursor:default;filter:saturate(.4);box-shadow:inset 0 0 0 1px var(--line)}
.acts{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px}
select{-webkit-appearance:none;appearance:none;border:0;border-radius:10px;padding:5px 28px 5px 11px;margin:1px 0;max-width:100%;cursor:pointer;font-weight:600;
  box-shadow:inset 0 0 0 1px var(--line),0 1px 2px rgba(0,0,0,.12);transition:box-shadow .15s,background-color .15s;
  background:var(--card2) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%2393a1c0' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") no-repeat right 10px center}
.light select{background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M1 1l4 4 4-4' fill='none' stroke='%235d6f8a' stroke-width='1.6' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E")}
select:hover:not([disabled]){background-color:color-mix(in srgb,var(--accent) 9%,var(--card2));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 65%,transparent),0 1px 2px rgba(0,0,0,.12)}
select:focus-visible{outline:0;box-shadow:inset 0 0 0 1.5px var(--accent),0 0 0 3px color-mix(in srgb,var(--accent) 25%,transparent)}
select[disabled]{opacity:.45;cursor:default}
.opt select{margin:0 2px}
select option{background:var(--card);color:var(--text)}
.search{display:block;width:100%;border:0;background:var(--card);border-radius:10px;padding:8px 11px;margin:8px 0;box-shadow:inset 0 0 0 1px var(--line);outline:0}
.search:focus{box-shadow:inset 0 0 0 1.5px var(--accent)}
.search::placeholder{color:var(--dim)}
.rows li.on{background:color-mix(in srgb,var(--accent) 12%,transparent)}
.picked{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}
.picked button{position:relative;display:inline-flex;align-items:center;gap:2px;border:0;border-radius:999px;padding:1px 22px 1px 3px;font-weight:600;font-size:12px;
  background:color-mix(in srgb,var(--accent) 14%,var(--card2));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 45%,transparent);transition:box-shadow .15s,background .15s}
.picked button::after{content:"×";position:absolute;right:8px;top:50%;transform:translateY(-52%);color:var(--dim);font-size:13px;font-weight:400}
.picked button:hover{background:color-mix(in srgb,var(--hot) 14%,var(--card2));box-shadow:inset 0 0 0 1px var(--hot)}
.picked button:hover::after{color:var(--hot)}
.picked button.on{padding-left:10px}
.picked button:disabled{opacity:.6}
.picked button:disabled::after{content:none}
/* 点图选中的卡片格子（views.js › pick / picks）：选中 = 描边发光 + 角上的勾或序号 */
.pks{display:grid;grid-template-columns:repeat(auto-fill,minmax(96px,1fr));gap:8px;margin:8px 0;padding:0;list-style:none}
.pk{position:relative;display:flex;flex-direction:column;align-items:center;gap:4px;min-width:0;padding:9px 6px 8px;border-radius:14px;text-align:center;cursor:pointer;user-select:none;
  background:var(--card);box-shadow:inset 0 0 0 1px var(--line);transition:box-shadow .15s,background .15s,transform .12s}
.pk:hover{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 70%,transparent),0 4px 14px rgba(0,0,0,.18);transform:translateY(-1px)}
.pk:active{transform:scale(.97)}
.pk:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.pk-img{flex:none;display:grid;place-items:center;width:64px;height:56px;border-radius:12px;
  background:radial-gradient(ellipse at 50% 62%,color-mix(in srgb,var(--text) 8%,transparent) 0,transparent 68%)}
.pk-img .spr{width:96px;height:96px;margin:-26px -20px -14px;image-rendering:pixelated;transition:transform .15s}
.pk:hover .pk-img .spr{transform:scale(1.06)}
.pk-img .spr.item,.pks.wide .pk-img .spr.item{width:34px;height:34px;margin:0;image-rendering:auto}
.pk-t{display:flex;flex-direction:column;align-items:center;gap:1px;width:100%;min-width:0}
.pk-t b{max-width:100%;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pk-t small{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;font-size:11px;line-height:1.4}
.pk-tags{display:flex;flex-wrap:wrap;justify-content:center;gap:3px;margin-top:3px}
.pk-tags .tag{font-size:10.5px;padding:0 6px}
.pk-ck{position:absolute;top:6px;right:6px;display:grid;place-items:center;min-width:20px;height:20px;padding:0 5px;border-radius:999px;font:700 11px/1 system-ui,sans-serif;font-style:normal;
  color:transparent;box-shadow:inset 0 0 0 1.5px color-mix(in srgb,var(--dim) 55%,transparent);transition:background .15s,box-shadow .15s}
.pk:hover .pk-ck{box-shadow:inset 0 0 0 1.5px var(--accent)}
.pk.on{background:color-mix(in srgb,var(--accent) 13%,var(--card));box-shadow:inset 0 0 0 2px var(--accent),0 4px 16px color-mix(in srgb,var(--accent) 24%,transparent)}
.pk.on .pk-img{background:radial-gradient(ellipse at 50% 62%,color-mix(in srgb,var(--accent) 30%,transparent) 0,transparent 70%)}
.pk.on .pk-ck{background:var(--accent);color:var(--on-accent);box-shadow:0 1px 4px rgba(0,0,0,.25)}
.pk.on .pk-ck:empty::after{content:"✓";font-size:12px}
.pk.off{cursor:default}
.pk.off:hover{transform:none;box-shadow:inset 0 0 0 1px var(--line)}
.pk.off:hover .pk-img .spr{transform:none}
.pk.dimmed{opacity:.5}
.pk.dimmed .pk-img{filter:grayscale(.7)}
.pk-none{grid-column:1/-1;padding:16px 10px;text-align:center}
/* 一行一张：图在左、说明在右 */
.pks.wide{grid-template-columns:1fr;gap:6px}
/* 宝可梦多的时候：横向滑页（左右滑动或点按钮翻页；无竖向滚动条，手机端上下滑动始终归外层页面） */
.pkbox{margin:8px 0 2px;padding:6px;border-radius:16px;background:color-mix(in srgb,var(--text) 4%,transparent);box-shadow:inset 0 0 0 1px var(--line)}
.pkbox-track{display:flex;gap:8px;overflow-x:auto;overflow-y:hidden;scroll-snap-type:x mandatory;scroll-behavior:smooth;-webkit-overflow-scrolling:touch;scrollbar-width:none;overscroll-behavior-x:contain}
.pkbox-track::-webkit-scrollbar{display:none}
.pkbox-track.dragging{scroll-snap-type:none;scroll-behavior:auto;cursor:grabbing}
.pkbox-pg{flex:0 0 100%;min-width:0;margin:0;scroll-snap-align:start;scroll-snap-stop:always;align-content:start}
.pkbox-nav{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:7px;padding:6px 2px 0;border-top:1px solid color-mix(in srgb,var(--line) 70%,transparent)}
.pkbox-btn{flex:none;width:28px;height:24px;padding:0;border:0;border-radius:8px;background:var(--card2);color:var(--text);font-size:15px;line-height:1;display:grid;place-items:center;box-shadow:inset 0 0 0 1px var(--line);transition:background .15s,opacity .15s}
.pkbox-btn:hover:not([disabled]){background:color-mix(in srgb,var(--accent) 12%,var(--card2))}
.pkbox-btn[disabled]{opacity:.35;cursor:default}
.pkbox-dots{display:flex;align-items:center;justify-content:center;gap:5px;flex:1;min-width:0}
.pkbox-dot{width:7px;height:7px;padding:0;border:0;border-radius:999px;background:color-mix(in srgb,var(--dim) 45%,transparent);transition:width .18s,background-color .18s}
.pkbox-dot.on{width:18px;background:var(--accent)}
.pkbox-idx{font-size:11.5px;font-weight:600;color:var(--dim);font-variant-numeric:tabular-nums}
.pkbox-n{display:flex;justify-content:space-between;align-items:center;gap:8px;margin:3px 6px 8px;font-size:11px;color:var(--dim);font-variant-numeric:tabular-nums}
.picked{max-height:132px;overflow-y:auto;overscroll-behavior:auto}
.pks.wide .pk{flex-direction:row;align-items:center;gap:10px;padding:8px 38px 8px 8px;text-align:left}
.pks.wide .pk:hover{transform:none}
.pks.wide .pk-img{width:56px;height:50px}
.pks.wide .pk-img .spr{width:84px;height:84px;margin:-17px}
.pks.wide .pk-t{align-items:flex-start}
.pks.wide .pk-t small{-webkit-line-clamp:3}
.pks.wide .pk-tags{justify-content:flex-start}
.pks.wide .pk-ck{top:50%;right:10px;transform:translateY(-50%)}
.pks.wide .pk.go{padding-right:26px}
/* 点了是打开（看详情），不是选中：右边一个小箭头，没有勾 */
.pk.go::after{content:"›";position:absolute;top:5px;right:9px;color:var(--dim);font-size:15px;line-height:1}
.pks.wide .pk.go::after{top:50%;transform:translateY(-55%)}
/* 小一号：队伍、对手这种几只一排的（只是展示） */
.pks.mini{grid-template-columns:repeat(auto-fill,minmax(78px,1fr));gap:6px;margin:6px 0}
.pks.mini .pk{padding:6px 4px 6px;border-radius:12px;gap:2px}
.pks.mini .pk-img{width:52px;height:44px}
.pks.mini .pk-img .spr{width:76px;height:76px;margin:-20px -12px -12px}
.pks.mini .pk-t b{font-size:12px}
.pks.mini .pk-t small{font-size:10.5px}
/* 密一点：整个地区的图鉴、一章的出没表 */
.pks.dense{grid-template-columns:repeat(auto-fill,minmax(84px,1fr));gap:6px}
.pks.dense .pk{padding:7px 4px 6px}
.pks.dense .pk-img{width:56px;height:48px}
.pks.dense .pk-img .spr{width:84px;height:84px;margin:-22px -14px -14px}
/* 勾选框一律画成开关 */
input[type=checkbox]{-webkit-appearance:none;appearance:none;position:relative;flex:none;width:34px;height:20px;margin:0;border-radius:999px;cursor:pointer;vertical-align:middle;
  background:color-mix(in srgb,var(--dim) 38%,transparent);box-shadow:inset 0 1px 2px rgba(0,0,0,.25);transition:background .18s}
input[type=checkbox]::before{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.35);transition:transform .18s cubic-bezier(.3,.7,.4,1.2)}
input[type=checkbox]:checked{background:var(--accent)}
input[type=checkbox]:checked::before{transform:translateX(14px)}
input[type=checkbox]:disabled{opacity:.4;cursor:default}
.light input[type=checkbox]:not(:checked){background:#c9d4e3}
.typegrid{display:grid;grid-template-columns:repeat(6,1fr);gap:5px;margin-top:8px}
.typegrid button{border:0;border-radius:7px;padding:4px 2px;font-size:11.5px;font-weight:600;color:#fff;background:var(--c);text-shadow:0 1px 1px rgba(0,0,0,.35);opacity:.55}
.typegrid button.set{opacity:1;box-shadow:0 0 0 2px var(--text)}
.rows{margin:0;padding:0;list-style:none}
.rows li{display:flex;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid var(--line)}
.rows li:last-child{border-bottom:0}
.rows .n{flex:none;min-width:4.6em;color:var(--dim);font-variant-numeric:tabular-nums;white-space:nowrap}
.rows .m{flex:1;min-width:0}
.rows li.dimmed{opacity:.55}
.rows.order li{cursor:grab;gap:7px}
.rows.order li.off .m{opacity:.55}
.rows.order li.dragging{opacity:.35}
.rows.order li.over{box-shadow:inset 0 2px 0 var(--accent)}
.rows.order li.over.after{box-shadow:inset 0 -2px 0 var(--accent)}
.grip{flex:none;color:var(--dim);letter-spacing:-2px;user-select:none;font-size:13px;padding:0 2px}
/* 上下箭头竖着叠成一列，给说明文字多留些宽度 */
.ord{flex:none;display:inline-flex;flex-direction:column;gap:2px}
.ord .btn{width:26px;height:19px;padding:0;min-width:0;font-size:11px;line-height:1;border-radius:6px}
.rows li.hit{background:color-mix(in srgb,var(--warn) 12%,transparent);margin:0 -6px;padding:7px 6px;border-radius:8px}
.card.flat .rows li{padding:8px 12px}
/* 日志页的「最近的经过」：固定高度，框里滑 */
.logbox{max-height:min(360px,46vh);overflow-y:auto;overscroll-behavior:auto;scrollbar-width:thin;scrollbar-color:var(--line) transparent}
table{width:100%;border-collapse:collapse;font-size:12.5px}
th,td{padding:6px 6px;border-bottom:1px solid var(--line);text-align:left;white-space:nowrap}
th{color:var(--dim);font-weight:600}
td.r,th.r{text-align:right;font-variant-numeric:tabular-nums}
td small{white-space:nowrap}
tr:last-child td{border-bottom:0}
tr.nat td{background:color-mix(in srgb,var(--warn) 18%,transparent)}
tr.ber td{background:color-mix(in srgb,var(--ok) 14%,transparent)}
tr.opp td{background:color-mix(in srgb,var(--info) 10%,transparent)}
tr.cur td{background:color-mix(in srgb,var(--accent) 10%,transparent)}
.scroll-x{overflow-x:auto;margin:0 -14px;padding:0 14px}
.opt{display:flex;align-items:flex-start;gap:12px;padding:9px 0;border-bottom:1px solid var(--line);cursor:pointer}
.opt:last-child{border-bottom:0}
/* 开关放在右边，像手机设置页 */
.opt input[type=checkbox]{order:2;margin-top:1px}
.opt span{flex:1}.opt small{display:block;margin-top:1px}
.opt.sub{padding-left:16px;box-shadow:inset 2px 0 0 color-mix(in srgb,var(--accent) 35%,transparent)}
.mons{display:flex;flex-wrap:wrap;gap:3px 10px;align-items:center}
.mon{display:inline-flex;align-items:center;gap:3px;white-space:nowrap}
.spr{flex:none;width:34px;height:28px;object-fit:contain;margin:-3px 0}
.spr.gone{visibility:hidden}
/* 可以点开的宝可梦行：像素图大一点，剪影也看得出轮廓 */
.rows li[data-act] .spr{width:68px;height:56px;margin:-10px -8px -10px -12px;image-rendering:pixelated}
.rows li[data-act]:hover{background:color-mix(in srgb,var(--accent) 7%,transparent)}
.spr.dark{filter:brightness(0) invert(1) opacity(.5)}
.light .spr.dark{filter:brightness(0) opacity(.38)}
.rows li>em{flex:none;font-style:normal;font-size:15px}
/* 图鉴号（No.025）：名字前面的小号数字 */
.no{display:inline-block;margin-right:6px;font-size:11px;font-weight:600;color:var(--dim);font-variant-numeric:tabular-nums;letter-spacing:.2px}
.star{color:var(--gold)}
.good{color:var(--ok)}.warnc{color:var(--warn)}.badc{color:var(--bad)}.dim{color:var(--dim)}
.num{font-variant-numeric:tabular-nums}
.foot{margin:14px 2px 0;color:var(--dim);font-size:12px}
.sign{margin:16px 0 2px;text-align:center;color:var(--dim);font-size:11.5px}
.sign b{color:var(--accent);font-weight:650}
details{margin:8px 0}
summary{cursor:pointer;color:var(--dim);padding:4px 2px;user-select:none}
summary:hover{color:var(--text)}

/* 图鉴格子（游戏的像素图，原尺寸） */
.dexgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(78px,1fr));gap:6px;margin:8px 0}
.cell{position:relative;display:flex;flex-direction:column;align-items:center;gap:1px;padding:6px 2px 6px;border:0;border-radius:12px;background:var(--card);min-width:0}
.cell:hover{box-shadow:inset 0 0 0 1px var(--accent)}
.cell img{width:68px;height:56px;image-rendering:pixelated;object-fit:contain}
.cell span{max-width:100%;padding:0 3px;font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cell small{font-size:10.5px;line-height:1.2}
.cell.caught{background:transparent;box-shadow:inset 0 0 0 1px var(--line)}
.cell.caught span{color:var(--dim)}
.cell.unknown img{filter:brightness(0) invert(1) opacity(.3)}
.light .cell.unknown img{filter:brightness(0) opacity(.3)}
.cell.seen img,.cell.lost img{filter:grayscale(.85) opacity(.8)}
.cell.now{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ok) 70%,transparent)}
.cell .pin{position:absolute;top:4px;right:5px;width:7px;height:7px;border-radius:50%;background:var(--ok)}
.cell .pin.evo{background:var(--gold)}
.big{display:flex;align-items:center;gap:12px}
/* 宝可梦详情：两倍大的像素图放在一块小屏幕里（整数倍放大，像素不糊） */
.big .pic{flex:none;display:block;width:136px;height:112px;border-radius:12px;
  background:radial-gradient(ellipse at 50% 74%,color-mix(in srgb,var(--accent) 15%,transparent) 0,transparent 60%),var(--card2);box-shadow:inset 0 0 0 1px var(--line)}
.big img{display:block;width:136px;height:112px;image-rendering:pixelated;object-fit:contain}
.big.unknown img{filter:brightness(0) invert(1) opacity(.42)}
.light .big.unknown img{filter:brightness(0) opacity(.3)}

/* 天气时间线 */
.tl{display:grid;grid-template-columns:minmax(5.5em,7.5em) repeat(var(--n),minmax(13px,1fr));align-items:center;row-gap:2px;font-size:12px;min-width:calc(5.5em + var(--n) * 13px)}
.tl .lab{position:sticky;left:0;z-index:1;background:var(--card);padding-right:8px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--dim)}
.tl .hr{text-align:left;color:var(--dim);font-size:10.5px;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:visible;width:0}
.tl .c{height:24px;display:grid;place-items:center;font-size:11px;background:var(--card2);overflow:hidden}
.tl .c.night{background:color-mix(in srgb,var(--info) 13%,var(--card2))}
.tl .c.first{border-radius:6px 0 0 6px}.tl .c.last{border-radius:0 6px 6px 0}
.tl .c.dry{color:transparent}
.tl .c.in{background:transparent;grid-column:span var(--n);justify-items:start;font-size:12px;color:var(--dim)}

/* 提醒条 */
.toasts{position:fixed;z-index:2147483647;top:12px;left:50%;transform:translateX(-50%);display:flex;flex-direction:column;gap:8px;width:min(400px,calc(100vw - 24px));pointer-events:none}
.toast{--k:var(--hot);pointer-events:auto;display:flex;gap:11px;align-items:flex-start;padding:11px 10px 11px 12px;border-radius:20px;
  background:color-mix(in srgb,var(--bg) 88%,transparent);-webkit-backdrop-filter:blur(16px) saturate(1.3);backdrop-filter:blur(16px) saturate(1.3);
  border:1px solid var(--line);box-shadow:var(--shadow);animation:drop .22s cubic-bezier(.2,.9,.3,1.2)}
.toast.ok{--k:var(--ok)}.toast.info{--k:var(--info)}
/* 通知的小图标：图鉴机的镜头；最外一圈的颜色表示好消息 / 提醒 */
.toast::before{content:"";flex:none;width:26px;height:26px;margin:3px 2px 0 3px;border-radius:50%;
  background:radial-gradient(circle at 36% 32%,#fff 0 9%,var(--lens-hi) 16%,var(--lens) 48%,var(--lens-deep) 84%);
  box-shadow:0 0 0 1px rgba(30,0,6,.5),0 0 0 3.5px #f2f4f7,0 0 0 5px var(--k)}
@keyframes drop{from{opacity:0;transform:translateY(-8px) scale(.98)}}
.toast div{flex:1;min-width:0;line-height:1.45}.toast b{display:block;margin-bottom:1px}
.toast button{flex:none;border:0;background:transparent;color:var(--dim);font-size:13px;line-height:1;width:24px;height:24px;border-radius:50%;padding:0}
.toast button:hover{background:var(--card2);color:var(--text)}
.restore{position:fixed;z-index:2147483646;right:0;top:calc(56% - 30px);width:10px;height:60px;border:0;border-radius:6px 0 0 6px;background:#dc0a2d;opacity:0;display:none;padding:0}
.restore:hover,.restore:focus-visible{opacity:.7}
.root.hidden .launcher,.root.hidden .panel,.root.hidden .toasts{display:none!important}
.root.hidden .restore{display:block}
@media (min-width:641px){
  .panel>.screen{zoom:var(--p48-scale,1)}
  .panel>.head{zoom:var(--p48-frame,1)}
}
.size48{align-items:center;gap:10px}
.size48>span{flex:1;min-width:0}
.size48 select{max-width:42%}
@media (min-width:1000px){
  .root.open:not(.moved) .toasts{left:calc((100vw - var(--p48-width,452px) - 120px)/2)}
  .root.open.at-left:not(.moved) .toasts{left:calc((100vw + var(--p48-width,452px) + 120px)/2)}
}
/* 手机：面板从底部弹出，机身下沿贴着屏幕边，悬浮按钮缩小一号 */
@media (max-width:640px){
  .panel,.panel.right,.panel.left{left:0;right:0;top:auto;bottom:0;width:auto;max-height:76vh;padding:0 8px calc(8px + env(safe-area-inset-bottom));transform-origin:50% 100%}
  .panel::before{border-radius:20px 26px 0 0}
  .panel::after{border-radius:26px 0 0}
  .launcher,.launcher:hover{top:auto;bottom:calc(84px + env(safe-area-inset-bottom));transform:scale(.86)}
  .launcher.right{transform-origin:100% 100%}.launcher.left{transform-origin:0 100%}
  .launcher:active{transform:scale(.82)}
  .tiles{gap:10px 2px}
}
@media (max-width:360px){
  .tiles{grid-template-columns:repeat(3,minmax(0,1fr))}
}
@media (hover:none),(pointer:coarse){
  .root.hidden .restore{opacity:.75;width:auto;height:auto;top:auto;bottom:calc(84px + env(safe-area-inset-bottom));padding:8px 10px;border-radius:10px 0 0 10px;background:var(--bg);border:1px solid var(--line);border-right:0;color:var(--text);font-size:12px}
  .root.hidden .restore::after{content:"显示助手"}
}
/* 游戏城（老虎机 6 倍率网格、迷你 3x3 转盘与弹珠台进度） */
.cs-mgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;margin:8px 0}
@media (max-width:360px){.cs-mgrid{grid-template-columns:repeat(2,minmax(0,1fr))}}
.cs-mc{text-align:left;padding:7px 8px;border-radius:10px;border:1.5px solid var(--line);background:var(--card2);color:var(--text);display:flex;flex-direction:column;gap:2px}
.cs-mc:hover{border-color:var(--accent)}
.cs-mc.on{border-color:var(--accent);box-shadow:0 0 0 2px rgba(92,203,245,.22)}
.cs-mc .mh{display:flex;justify-content:space-between;align-items:baseline;font-weight:700;font-size:13px}
.cs-mc .ms{font-size:11px;color:var(--dim);display:flex;justify-content:space-between;gap:4px}
.cs-mc .mb{display:flex;flex-wrap:wrap;gap:3px;margin-top:2px}
.cs-best{border:1px solid rgba(245,196,81,.45);background:linear-gradient(135deg,var(--card),rgba(245,196,81,.08))}
.cs-best-row{display:flex;flex-direction:column;gap:6px}
.cs-bi{padding:7px 9px;border-radius:8px;border:1px solid var(--line);background:var(--card2);text-align:left;width:100%;color:var(--text)}
.cs-bi:hover{border-color:var(--gold)}
.cs-bi .bk{font-size:11px;color:var(--dim);display:flex;justify-content:space-between;align-items:center}
.cs-bi .bv{font-size:13px;font-weight:700;margin-top:2px}
.cs-bi .bs{font-size:11.5px;color:var(--dim);margin-top:2px}
.cs-grid{display:inline-grid;grid-template-columns:repeat(3,20px);grid-template-rows:repeat(3,16px);gap:1.5px;padding:2px;border-radius:5px;background:var(--bg);border:1px solid var(--line);vertical-align:middle}
.cs-c{display:grid;place-items:center;border-radius:3px;font-size:9.5px;font-weight:700;background:var(--card2);color:var(--dim)}
.cs-c.w{outline:1px solid var(--gold);color:var(--gold)}
.cs-c.s7{color:#ff6b6b}.cs-c.sb{color:#f5c451}.cs-c.sp{color:#facc15}.cs-c.sm{color:#94a3b8}.cs-c.sy{color:#fb923c}.cs-c.sk{color:#c084fc}.cs-c.sr{color:#f472b6}
.cs-pgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin:8px 0}
.cs-pb{background:var(--card2);border:1px solid var(--line);border-radius:8px;padding:6px 8px}
.cs-pb small{display:block;font-size:11px;color:var(--dim)}
.cs-pb b{font-size:13px}
.cs-form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin-top:6px}
.cs-form label{display:flex;flex-direction:column;gap:3px;font-size:11.5px;color:var(--dim)}
.cs-form input,.cs-form select{padding:4px 7px;border-radius:7px;border:1px solid var(--line);background:var(--bg);color:var(--text);font-size:12px}
/* 地下通道本地预测（12 趟雷达网格、按出发层对比网格、晶洞色标、限高滚动明细） */
.up-radar{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,max(22%,76px)),1fr));gap:4px;margin:5px 0 8px}
.up-rt .up-yield{font-size:10px;font-weight:600;line-height:1.3;color:var(--accent);font-variant-numeric:tabular-nums}
.up-rt .up-yield.now{color:var(--ok)}
.up-rt{display:flex;flex-direction:column;align-items:center;gap:2px;padding:5px 4px 4px;border-radius:9px;border:1px solid var(--line);background:var(--card2);color:var(--text);min-width:0;transition:border-color .15s,background .15s,box-shadow .15s}
.up-rt:hover{border-color:color-mix(in srgb,var(--accent) 65%,transparent)}
.up-rt.on{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 13%,var(--card2));box-shadow:0 0 0 1px color-mix(in srgb,var(--accent) 35%,transparent)}
.up-rt .rt-h{display:flex;align-items:baseline;justify-content:center;gap:3px;max-width:100%;min-width:0}
.up-rt b{font-size:11px;line-height:1.2;white-space:nowrap}
.up-rt .rn{font-size:9.5px;color:var(--dim);font-variant-numeric:tabular-nums;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.up-rt .rb{font-size:10px;font-weight:700;line-height:1.2;padding:1px 5px;border-radius:999px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:color-mix(in srgb,var(--dim) 14%,transparent);color:var(--dim)}
.up-rt .rb.ok{background:color-mix(in srgb,var(--ok) 20%,transparent);color:var(--ok)}
.up-rt .rb.gold{background:color-mix(in srgb,var(--gold) 22%,transparent);color:var(--gold)}
.up-rt .rb.hot{background:color-mix(in srgb,#fb923c 22%,transparent);color:#fb923c}
.up-rt .rb.acc{background:color-mix(in srgb,var(--accent) 18%,transparent);color:var(--accent)}
.up-bar{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin:0 0 8px;font-size:12px;color:var(--dim)}
.up-bar label{display:inline-flex;align-items:center;gap:5px;white-space:nowrap}
.up-num{width:62px;padding:3px 7px;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--text);font-weight:650;font-variant-numeric:tabular-nums;text-align:center}
.up-num:focus{outline:0;border-color:var(--accent)}
.up-presets{display:flex;flex-wrap:wrap;gap:4px;margin-left:auto}
.up-pre{border:1px solid var(--line);background:var(--card2);color:var(--dim);border-radius:999px;padding:2px 8px;font-size:11px;font-weight:600;line-height:1.35;transition:border-color .15s,color .15s,background .15s}
.up-pre:hover{border-color:var(--accent);color:var(--text)}
.up-pre.on{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 16%,var(--card2));color:var(--accent)}
.up-sgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;margin:6px 0 8px}
.up-sgrid.one{grid-template-columns:1fr}
@media (max-width:340px){.up-sgrid{grid-template-columns:1fr}}
.up-sc{display:flex;flex-direction:column;gap:4px;text-align:left;padding:8px 9px;border-radius:11px;border:1.5px solid var(--line);background:var(--card2);color:var(--text);min-width:0;transition:border-color .15s,box-shadow .15s,background .15s}
.up-sc:hover{border-color:color-mix(in srgb,var(--accent) 70%,transparent)}
.up-sc.best{border-color:color-mix(in srgb,var(--gold) 55%,var(--line));background:linear-gradient(145deg,color-mix(in srgb,var(--gold) 8%,var(--card2)),var(--card2) 65%)}
.up-sc.on{border-color:var(--accent);box-shadow:0 0 0 2px color-mix(in srgb,var(--accent) 24%,transparent)}
.up-sc-h{display:flex;align-items:center;justify-content:space-between;gap:4px}
.up-sc-h b{font-size:12.5px;white-space:nowrap}
.up-sc-b{display:flex;flex-wrap:wrap;gap:3px}
.up-sc-f{font-size:11px;color:var(--dim);display:flex;flex-wrap:wrap;gap:2px 6px;align-items:center;font-variant-numeric:tabular-nums}
.up-sc-f b{color:var(--text)}
.up-geodes{display:flex;flex-wrap:wrap;gap:3px;align-items:center}
.up-g{display:inline-flex;align-items:center;gap:2px;padding:1px 6px;border-radius:6px;font-size:11px;font-weight:650;font-variant-numeric:tabular-nums;white-space:nowrap}
.up-g4{background:color-mix(in srgb,#fb7185 17%,transparent);color:#fb7185;box-shadow:inset 0 0 0 1px color-mix(in srgb,#fb7185 34%,transparent)}
.light .up-g4{color:#b3194b}
.panel:not(.sub) .tile .ic{width:48px;height:39px}
.panel:not(.sub) .tile{gap:5px;padding:2px 1px 0}
.panel:not(.sub) .tiles{margin:5px 0 2px}
.panel:not(.sub) h2.grp{margin:10px 1px 4px;line-height:1.25}
.panel:not(.sub) .hero{padding:9px 12px}
.panel:not(.sub) .tile.hot small{-webkit-line-clamp:1}
.panel:not(.sub) .chip{font-size:11px;padding:1px 6px}
.panel:not(.sub) .hero .ring{width:48px;height:48px}
.panel:not(.sub) .sign{margin:10px 0 0}
.fr-box{border-radius:12px;padding:11px;margin:9px 0;background:var(--card2);font-variant-numeric:tabular-nums;box-shadow:inset 0 0 0 1px var(--line)}
.fr-title{display:flex;align-items:center;justify-content:space-between;gap:5px;flex-wrap:wrap;font-size:12px}.fr-title small{font-size:11px;color:var(--dim)}
.fr-kpis{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));text-align:center;margin:10px 0 12px}
.fr-kpis span{color:var(--dim);font-size:11px}.fr-kpis b{display:block;color:var(--text);font-size:17px;line-height:1.4}
.fr-kpis span:first-child b{color:var(--accent)}.fr-kpis span+span{border-left:1px solid var(--line)}
.fr-track{height:6px;border-radius:4px;overflow:hidden;margin:6px 0;background:var(--line)}
.fr-track>i{height:100%;display:block;border-radius:4px;background:var(--accent)}
.fr-grid{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:4px;margin:8px 0}
.fr-grid span{text-align:center;padding:4px 0;font-size:11px;border-radius:5px;background:var(--card);color:var(--dim)}
.fr-grid span.hit{background:color-mix(in srgb,var(--ok) 13%,var(--card));color:var(--ok)}
.fr-box details .guide-tip{background:var(--card)}.fr-record{padding:8px 0 3px;border-top:1px solid var(--line);margin-top:7px}
.qc-up{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin:10px 0}
.qc-up>div{align-items:center;display:flex;flex-flow:column;text-align:center;background:var(--bg);border-radius:8px;padding:5px;font-size:11px;overflow:hidden}
.qc-up small,.rq-row .gray{color:var(--dim);display:block;font-size:10px}
[data-pilot=upCh],[data-pilot=coolCh]{max-width:100%}
.qc-tabs{display:flex;width:100%;margin-bottom:7px}.qc-tabs button{flex:1 1 0;white-space:normal}
.qc-slots{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:5px;margin:10px 0}
.qc-slots>div{display:flex;flex-flow:column;align-items:center;text-align:center;justify-content:center;min-height:70px;padding:5px 2px;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:var(--bg)}
.qc-slots .qc-lock{border-color:var(--accent);color:var(--accent)}.qc-slots b{font-size:11px;line-height:1.4}.qc-slots small{font-size:10px;color:var(--dim)}
.qc-portrait{display:inline-grid;place-items:center;flex:0 0 27px;width:27px;height:27px}.qc-portrait img{max-width:27px;max-height:27px;object-fit:contain}
.qc-line{display:flex;align-items:center;gap:7px;min-width:0;padding:7px 0}
.qc-line+.qc-line{border-top:1px solid var(--line)}.qc-name{flex:1;min-width:0;overflow-wrap:anywhere;font-size:12px}
.qc-name small,.qc-hint{font-size:10px;color:var(--dim);display:block;line-height:1.45}.qc-hint{max-width:87px;text-align:right}
.qc-acts{display:flex;gap:3px;align-items:center}.qc-acts .btn{min-width:26px;padding:4px 6px}
.qc-no{font-variant-numeric:tabular-nums;min-width:12px;color:var(--dim);font-size:11px}
.qc-line .pn{max-width:51px;padding:4px;font-size:12px}
.qc-list{max-height:310px;overflow-y:auto;overscroll-behavior:contain}
[data-qfilter]{max-width:42%}
@media(max-width:430px){.qc-line{gap:4px}.qc-line .qc-acts .btn{padding:4px 5px}.qc-list .qc-portrait{display:none}}
.rq-shortcuts{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:7px 0 10px}
.rq-shortcuts button{display:grid;min-width:0;gap:2px;background:var(--card);color:var(--text);border:1px solid var(--line);border-radius:12px;padding:8px 10px;text-align:left;cursor:pointer}
.rq-shortcuts b{color:var(--accent);font-size:12px}.rq-shortcuts small{font-size:11px;color:var(--dim)}
.rq-shortcuts button:hover{border-color:var(--accent)}
.rq-row{display:flex;align-items:center;justify-content:space-between;padding:9px 0;gap:7px;line-height:1.5}
.rq-row+.rq-row{border-top:1px solid var(--line)}.rq-row .meta{margin:2px 0 0}.rq-row>div:last-child{display:flex;flex-wrap:wrap;justify-content:flex-end;align-items:center;flex-shrink:0;gap:5px}
.rq-recipe{display:flex;flex-wrap:wrap;gap:5px;margin:6px 0}
.rq-recipe span{border:1px solid var(--line);padding:4px 6px;border-radius:7px;background:var(--card)}
.pstrip{display:flex;align-items:center;gap:7px;width:100%;padding:7px 10px;border:1px solid var(--line);background:var(--card);color:var(--text);border-radius:12px;text-align:left;margin:7px 0;cursor:pointer}
.pstrip>span:first-of-type{flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--dim);font-size:11px}
.pstrip b{color:var(--accent)}
.pcontrol{position:sticky;z-index:3;top:0;border-radius:12px;background:var(--card);box-shadow:0 3px 10px rgba(0,0,0,.22);padding:9px 12px;border:1px solid var(--line)}
.pstatus{font-size:12.5px;overflow-wrap:anywhere;font-weight:650}
.pcontrol small{font-size:11px;color:var(--dim)}
.btn.pstop{background:#c62f47;color:white}
.pn{font-size:13px;background:var(--card2);border:1px solid var(--line);border-radius:7px;padding:4px 6px;color:var(--text);width:74px}
.plan-switch{margin:10px 0 3px;display:flex;align-items:center;gap:6px}
.plan-switch label{display:inline-flex;gap:4px;align-items:center;font-weight:600;font-size:12px}
.dtable{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));font-variant-numeric:tabular-nums;line-height:1.95;text-align:center;font-size:12px}
.dtable span{color:var(--dim);border-bottom:1px solid var(--line)}
.panel:not(.sub) h2.grp{margin-top:7px}
.panel:not(.sub) .tile .ic{height:35px}
.guide-top,.guide-switch,.guide-select,.guide-stat,.guide-tags{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.guide-top,.guide-select,.guide-stat{justify-content:space-between}
.guide-top{font-size:11px;color:var(--dim);margin-bottom:6px}
.guide-feature{background:linear-gradient(120deg,color-mix(in srgb,var(--accent) 12%,var(--card)),var(--card) 86%)}
.guide-big{margin:7px 0;font-size:13px}
.guide-big strong{font-size:25px;line-height:1.15;font-variant-numeric:tabular-nums;color:var(--accent)}
.guide-hits{display:grid;grid-template-columns:2.6em repeat(5,minmax(0,1fr));text-align:center;margin:3px 0;padding:5px 0;background:var(--card2);font-variant-numeric:tabular-nums;border-radius:6px;font-size:11px}
.guide-hits.current{background:color-mix(in srgb,var(--accent) 15%,var(--card));color:var(--accent)}
.guide-switch{gap:4px}.guide-switch .btn{margin:0;padding:5px 8px}
.guide-search{margin:8px 0 4px;box-sizing:border-box;width:100%}
.guide-select select{width:auto;max-width:48%}
.guide-row{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:9px 12px}
.guide-row+.guide-row{border-top:1px solid var(--line)}
.guide-row>div:first-child{min-width:0;overflow-wrap:anywhere}
.guide-row .meta{margin:3px 0 0}
.guide-right{display:grid;text-align:right;gap:6px;flex:none}.guide-right b{font-size:11px;color:var(--accent)}
.guide-stat{margin-top:10px}.guide-stat b{font-size:17px;color:var(--accent)}
.guide-tags{margin:5px 0 7px}.guide-tip{font-size:12px;border-radius:7px;padding:6px 9px;background:var(--card2);margin-top:6px;line-height:1.55}
.guide-tip b{color:var(--accent)}
.guide-stone .title{gap:5px;flex-wrap:wrap}
.guide-stone .title>span:first-child{flex:1 1 100px}
.guide-stone .line>span:first-child{width:4.5em}
.mega-line{display:flex;align-items:center;gap:8px;border-top:1px solid var(--line);padding:8px 0;flex-wrap:wrap}
.mega-line:first-child{border-top:0}
.mega-line>span:first-child{flex:1 1 135px;min-width:0;overflow-wrap:anywhere}
.mega-line .meta{font-size:11px;margin:2px 0 0}
.mega-line .tag{white-space:normal;max-width:100%}
.mega-inv{display:grid;gap:4px 10px;grid-template-columns:minmax(0,1fr) 3em 3em;align-items:center}
.mega-inv>span{text-align:right;font-variant-numeric:tabular-nums}
.mega-inv>span:nth-child(3n+1){text-align:left}
.mega-inv>span:nth-child(-n+3){font-size:11px;color:var(--dim)}
.up-g3{background:color-mix(in srgb,var(--gold) 22%,transparent);color:var(--gold);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--gold) 38%,transparent)}
.up-g2{background:color-mix(in srgb,#c084fc 20%,transparent);color:#c084fc}
.light .up-g2{color:#8b3fd9}
.up-g1{background:color-mix(in srgb,var(--accent) 18%,transparent);color:var(--accent)}
.up-g0{background:color-mix(in srgb,var(--dim) 14%,transparent);color:var(--dim)}
.up-themes{display:flex;flex-wrap:wrap;align-items:center;gap:5px;margin:4px 0 8px}
.up-th{border:1px solid var(--line);background:var(--card2);color:var(--dim);border-radius:999px;padding:3px 9px;font-size:11.5px;font-weight:600;line-height:1.35;transition:border-color .15s,color .15s,background .15s}
.up-th:hover{border-color:var(--accent);color:var(--text)}
.up-th.on{border-color:var(--accent);background:color-mix(in srgb,var(--accent) 16%,var(--card2));color:var(--text)}
.up-th small{font-weight:600;color:var(--gold);margin-left:3px}
.up-th.more{border-style:dashed;font-size:11px}
.up-detail{margin-top:6px;padding:10px 11px;border-radius:12px;background:var(--card2);box-shadow:inset 0 0 0 1px var(--line)}
.up-dh{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:6px}
.up-dh b{font-size:13px}
.up-hi{padding:6px 9px;border-radius:9px;margin:5px 0;font-size:12px;line-height:1.45;border-left:3px solid var(--line);background:var(--card)}
.up-hi.ok{border-left-color:var(--ok);background:color-mix(in srgb,var(--ok) 11%,var(--card))}
.up-hi.gold{border-left-color:var(--gold);background:color-mix(in srgb,var(--gold) 11%,var(--card))}
.up-sum{display:flex;flex-wrap:wrap;align-items:center;gap:5px 8px;margin:6px 0 8px;font-size:12px;color:var(--dim)}
.up-sum b{color:var(--text)}
.seg.compact{margin:6px 0}
.seg.compact button{padding:4px 5px;font-size:11.5px}
.up-list{max-height:240px;overflow-y:auto;overscroll-behavior:auto;padding:2px 4px 2px 0;scrollbar-width:thin;scrollbar-color:var(--line) transparent}
.up-list::-webkit-scrollbar{width:6px}
.up-list::-webkit-scrollbar-thumb{background:var(--line);border-radius:3px}
.up-list .rows li{padding:5px 0;font-size:12px}
.up-list .rows .n{min-width:4em;font-size:11.5px}
.up-fl{display:inline-block;padding:0 5px;border-radius:5px;font-size:10.5px;font-weight:700;background:color-mix(in srgb,var(--hot) 18%,transparent);color:var(--hot);margin-left:3px}
.up-guards{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:4px 8px;margin-top:4px}
@media (max-width:340px){.up-guards{grid-template-columns:1fr}}
.up-gd{display:flex;align-items:center;gap:5px;padding:4px 6px;border-radius:8px;background:var(--card);font-size:11.5px;min-width:0}
.up-gd.ko{box-shadow:inset 0 0 0 1px var(--bad);background:color-mix(in srgb,var(--bad) 10%,var(--card))}
.up-gd .gf{flex:none;font-size:10.5px;font-weight:700;color:var(--dim);font-variant-numeric:tabular-nums;min-width:2.6em}
.up-gd .gn{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.up-gd .gt{flex:none;display:inline-flex;gap:2px}
.up-gd .type{font-size:10px;padding:0 4px}
.up-camps{display:flex;flex-wrap:wrap;gap:3px;margin-top:6px}
.up-camp{padding:1px 6px;border-radius:6px;background:var(--card);color:var(--dim);font-size:11px;font-variant-numeric:tabular-nums}
.up-subbar{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:2px 0 4px;font-size:11.5px;color:var(--dim)}
.up-subbar label{display:inline-flex;align-items:center;gap:5px;cursor:pointer}
.up-tstat{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin:2px 0 6px;font-size:11.5px;color:var(--dim)}
/* 宝可方块（库存网格、紧凑宝可梦头卡、色块规则、方案对比卡、限高彩虹序列） */
.pb-inv-h{display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 2px 5px;font-size:11.5px;color:var(--dim)}
.pb-inv-h b{color:var(--gold);font-variant-numeric:tabular-nums}
.pb-inv{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin:0 0 8px}
@media (max-width:320px){.pb-inv{grid-template-columns:repeat(2,minmax(0,1fr))}}
.pb-ic{display:flex;align-items:center;gap:5px;padding:5px 7px;border-radius:10px;background:var(--card);box-shadow:inset 0 0 0 1px var(--line);font-size:11.5px;min-width:0}
.pb-ic img{flex:none;width:18px;height:18px;margin:0;object-fit:contain}
.pb-ic .pn{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}
.pb-ic .pv{flex:none;font-variant-numeric:tabular-nums;color:var(--dim);font-weight:650}
.pb-ic.has .pv{color:var(--text)}
.pb-hero{display:flex;align-items:center;gap:10px}
.pb-hero .pic{flex:none;display:grid;place-items:center;width:76px;height:64px;border-radius:11px;
  background:radial-gradient(ellipse at 50% 72%,color-mix(in srgb,var(--accent) 16%,transparent) 0,transparent 65%),var(--card2);box-shadow:inset 0 0 0 1px var(--line);overflow:hidden}
.pb-hero .pic img{display:block;width:68px;height:56px;margin-top:-4px;image-rendering:pixelated;object-fit:contain}
.pb-hero-m{flex:1;min-width:0}
.pb-hero-top{display:flex;align-items:center;gap:6px}
.pb-hero-top b{font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pb-hero-top small{flex:none;font-size:11.5px}
.pb-hero-top .btn{margin-left:auto;flex:none}
.pb-taste{display:flex;flex-wrap:wrap;align-items:center;gap:4px;margin-top:5px}
.pb-tbar{display:flex;align-items:center;gap:6px;margin-top:5px;font-size:11px;color:var(--dim);font-variant-numeric:tabular-nums}
.pb-tbar .bar{flex:1;margin:0;height:5px}
.pb-st{display:inline-flex;align-items:center;gap:2px;padding:1px 6px;border-radius:6px;font-size:11px;font-weight:650;white-space:nowrap;
  background:color-mix(in srgb,var(--c,var(--dim)) 16%,transparent);color:var(--c,var(--text));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--c,var(--line)) 36%,transparent)}
.pb-st.dn{background:color-mix(in srgb,var(--bad) 12%,transparent);color:var(--dim);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--bad) 32%,transparent)}
.pb-picker{margin:8px 0;padding:9px 10px;border-radius:14px;background:var(--card);box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 45%,var(--line))}
.pb-row-cfg{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid var(--line)}
.pb-row-cfg:first-child{padding-top:0}
.pb-row-cfg:last-child{padding-bottom:0;border-bottom:0}
.pb-row-cfg .lb{flex:none;font-size:12px;color:var(--dim);white-space:nowrap}
.pb-swgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px;padding:6px 0;border-bottom:1px solid var(--line)}
.pb-sw{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:6px 9px;border-radius:10px;background:var(--card2);box-shadow:inset 0 0 0 1px var(--line);font-size:12px;cursor:pointer;user-select:none;transition:box-shadow .15s,background .15s}
.pb-sw:hover{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 55%,var(--line))}
.pb-sw.on{background:color-mix(in srgb,var(--accent) 12%,var(--card2));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--accent) 55%,transparent)}
.pb-sw span{font-weight:600;white-space:nowrap}
.pb-sw input[type=checkbox]{pointer-events:none}
.pb-pills{display:flex;flex-wrap:wrap;gap:4px;justify-content:flex-end}
.pb-pill{border:1px solid var(--line);background:var(--card2);color:var(--dim);border-radius:8px;padding:3px 8px;font-size:11.5px;font-weight:600;line-height:1.35;transition:border-color .15s,background .15s,color .15s}
.pb-pill:hover{border-color:color-mix(in srgb,var(--c,var(--accent)) 70%,transparent);color:var(--text)}
.pb-pill.on{border-color:var(--c,var(--accent));background:color-mix(in srgb,var(--c,var(--accent)) 20%,var(--card2));color:var(--c,var(--accent));font-weight:700}
.pb-presets{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:7px;padding-bottom:7px;border-bottom:1px solid var(--line)}
.pb-best{margin:0 0 8px;padding:8px 10px;border-radius:11px;border-left:3px solid var(--ok);background:color-mix(in srgb,var(--ok) 11%,var(--card2));font-size:12px;line-height:1.5}
.pb-plans{display:flex;flex-direction:column;gap:6px}
.pb-plan{padding:8px 10px;border-radius:11px;background:var(--card2);box-shadow:inset 0 0 0 1px var(--line)}
.pb-plan.win{box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--ok) 55%,var(--line))}
.pb-plan-h{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.pb-plan-h b{font-size:12.5px}
.pb-plan-m{display:flex;align-items:baseline;justify-content:space-between;gap:8px;margin-top:4px;font-size:12px;flex-wrap:wrap}
.pb-plan-m .cost{font-weight:650;color:var(--text)}
.pb-plan-m .bp{font-size:11.5px;color:var(--dim);font-variant-numeric:tabular-nums;white-space:nowrap}
.pb-plan-f{display:flex;flex-wrap:wrap;align-items:center;gap:4px 6px;margin-top:4px;font-size:11px;color:var(--dim)}
.pb-ms{padding:0 5px;border-radius:5px;background:var(--card);font-variant-numeric:tabular-nums}
.pb-ctrl{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;margin-bottom:6px}
.pb-ctrl .seg{margin:0}
.pb-ctrl label{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;color:var(--dim);cursor:pointer;white-space:nowrap}
.pb-list{max-height:280px;overflow-y:auto;overscroll-behavior:auto;padding-right:3px;scrollbar-width:thin;scrollbar-color:var(--line) transparent}
.pb-list::-webkit-scrollbar{width:6px}
.pb-list::-webkit-scrollbar-thumb{background:var(--line);border-radius:3px}
.pb-seq{margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:4px}
.pb-seq li{display:flex;align-items:center;gap:7px;padding:6px 8px;border-radius:9px;background:var(--card2);border-left:3px solid transparent;font-size:12px}
.pb-seq li.exact{border-left-color:var(--gold);background:color-mix(in srgb,var(--gold) 10%,var(--card2))}
.pb-seq li.ok{border-left-color:var(--ok);background:color-mix(in srgb,var(--ok) 9%,var(--card2))}
.pb-seq li.dimmed{opacity:.52}
.pb-seq .sn{flex:none;min-width:2.6em;font-weight:700;font-size:11.5px;color:var(--dim);font-variant-numeric:tabular-nums}
.pb-seq .sm{flex:1;min-width:0;display:flex;flex-wrap:wrap;align-items:center;gap:4px}
.pb-seq .sr{flex:none;text-align:right;font-size:11px;line-height:1.35;color:var(--dim);font-variant-numeric:tabular-nums;white-space:nowrap}
.pb-seq .sr b{color:var(--text);font-weight:650}
/* 离屏列表项跳过布局与绘制，降低手机端长列表渲染开销（不对 .card 启用：整页单卡视图在 innerHTML 重绘瞬间会缩成占位高度导致滚动条归零） */
.pk,.pb-seq li{content-visibility:auto;contain-intrinsic-size:auto 76px}
/* 减少动态效果：不开机、不闪；正在操作时镜头就一直亮着 */
.fast-tasks{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:3px;margin:6px 0 11px}
.fast-tasks .tile:nth-child(1){--c:#a25dd4}.fast-tasks .tile:nth-child(2){--c:#eb922a}.fast-tasks .tile:nth-child(3){--c:#13a184}.fast-tasks .tile:nth-child(4){--c:#388ed3}
.fast-tasks .tile.configured .ic:after,.task-link.configured:before{position:absolute;content:'';width:9px;height:9px;border:2px solid var(--card);border-radius:50%;right:-3px;top:-3px;background:var(--ok)}
.task-links{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;margin:9px 0}
.task-link{position:relative;border:1px solid var(--line);border-radius:11px;min-width:0;background:var(--card);padding:10px 10px;text-align:left;color:var(--text)}
.task-link:hover,.task-link:focus-visible,.fast-tasks button:focus-visible{box-shadow:0 0 0 1px var(--accent)}
.task-link b,.task-link small{display:block;white-space:normal;line-height:1.5}
.task-link small{color:var(--dim);font-size:11.5px;margin-top:4px}
.task-link b:after{content:'›';float:right;color:var(--dim)}
.task-link.configured{border-color:var(--ok)}
.task-link.configured:before{right:6px;top:5px}
.task-link.configured b:after{content:none}
@media (max-width:370px){.fast-tasks .tile b{font-size:11px}.task-link{padding:7px}}
.plan47-team{display:grid;gap:4px;margin:8px 0}
.plan47-team>span{display:flex;gap:6px;align-items:center;min-width:0;font-size:12.5px}
.plan47-team>span i{color:var(--dim);font-size:11px;width:14px;text-align:center;font-style:normal}
.plan47-team>span small{margin-left:auto;color:var(--dim);white-space:nowrap;font-variant-numeric:tabular-nums}
.ug-duel{background:var(--bg);margin:8px 0;padding:10px}
.ug-duel .search{margin:7px 0}
.ug47-list{display:grid;gap:4px;max-height:166px;overflow-y:auto;overscroll-behavior:contain}
.ug47-list .btn{text-align:left;white-space:normal;justify-content:flex-start}
.ug-duel .dtable{gap:5px 2px;font-size:12px}
.p47-selected{display:block;font-size:11.5px;color:var(--dim);line-height:1.5;white-space:normal}
/* Mega 刷取。卡片直接随页面滚动，无嵌套短列表。 */
.ms48{--m48-ok:var(--ok);--m48-later:var(--warn);--m48-focus:var(--accent)}
.light .ms48{--m48-ok:#087967;--m48-later:#905410;--m48-focus:#076cb0}
.ms48-config{background:var(--card);padding:10px 14px;border:1px solid var(--line);border-radius:13px;margin-top:12px}
.ms48-config .opt{padding:9px 0}
.ms48-options{display:flex;align-items:center;justify-content:space-between;gap:6px 12px;flex-wrap:wrap;padding-bottom:8px}
.ms48-options label{display:flex;align-items:center;gap:8px;font-size:12.5px}
.ms48-options label.opt{padding:2px 0;border:0;font-weight:650;font-size:14px}
.ms48-options input[type=checkbox]{order:0}
.ms48-config{padding-bottom:5px}
.ms48-config>details{margin:0}
.ms48-config>details:not([open]){padding:0}
.ms48-config .ms48-options select{max-width:140px}
@media(max-width:640px){
 .ms48-options label.opt{font-size:13px}
 .ms48-options label{gap:5px}
 .ms48-options label:last-child{font-size:0}
 .ms48-options label:last-child select{font-size:12px}
}
.ms48-config .line{align-items:center;margin:9px 0;justify-content:space-between;flex-wrap:wrap}
.ms48-config .line>span:first-child{width:auto;min-width:4.3em}
.ms48-config .line>span:last-child{flex:0 1 auto;min-width:0;max-width:100%}
.ms48-config select,.ms48 select{max-width:100%;text-overflow:ellipsis}
.ms48-config>details>summary{font-weight:600;cursor:pointer;color:var(--m48-focus);padding:7px 0;border-top:1px solid var(--line)}
.ms48-config .acts{margin:6px 0}
.ms48-toolbar{margin:14px 0}
.ms48-aside,.ms48-time,.ms48-top,.ms48-actions,.ms48-query{display:flex;gap:9px;align-items:center}
.ms48-aside,.ms48-time{justify-content:space-between;flex-wrap:wrap}
.ms48-aside>div{flex:1;min-width:0}
.ms48-aside>div>b{font-size:15px}
.ms48-aside .ms48-next{margin-top:0}
.ms48-toolbar .ms48-filter{margin:8px 0}
.ms48-portrait>i{display:none;grid-area:1/1;line-height:1;font-size:16px;color:var(--dim);font-weight:650;font-style:normal}
.ms48-portrait .spr.gone:not(.item)~i,.ms48-portrait i:only-child{display:block}
.ms48-next{margin-top:4px;font-size:12.5px;color:var(--dim);line-height:1.65}
.ms48-next b{color:var(--text)}
.ms48-filter{display:flex;gap:3px;flex-wrap:wrap;margin:10px 0;padding:4px;background:var(--card);border:1px solid var(--line);border-radius:12px}
.ms48-filter button{flex:1 0 auto;min-height:34px;color:var(--dim);background:transparent;padding:6px 7px;border:0;border-radius:8px;white-space:nowrap;font-size:12.5px;font-weight:600}
.ms48-filter button:hover{background:var(--card2)}
.ms48-filter button[aria-pressed=true]{color:var(--on-accent);background:var(--accent)}
.ms48-filter button:focus-visible,.ms48-pick:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.ms48-query .search{flex:1;min-width:0;margin:0;height:36px;font-size:13px}
.ms48-query select{flex:none;max-width:42%;height:36px;font-size:12.5px}
.ms48-list{display:grid;grid-template-columns:minmax(0,1fr);gap:12px}
.ms48-list .ms48-heading{font-size:13px;color:var(--dim);margin:6px 0 -3px;letter-spacing:.04em}
.ms48-card{padding:15px 16px 10px;border:1px solid var(--line);border-radius:15px;background:var(--card);min-width:0;scroll-margin-top:124px}
.ms48-card.picked48{border-color:var(--accent);box-shadow:inset 3px 0 0 var(--accent)}
.ms48-portrait{display:grid;place-items:center;position:relative;flex:none;width:45px;height:45px;border-radius:12px;background:var(--card2)}
.ms48-portrait .spr{grid-area:1/1;width:40px;height:40px;object-fit:contain}
.ms48-portrait .spr.item{position:absolute;bottom:-2px;right:-2px;width:21px;height:21px;z-index:1;border-radius:7px;background:var(--card);box-shadow:0 0 0 1px var(--line)}
.ms48-title{min-width:0;flex:1;display:grid;gap:3px;line-height:1.35}
.ms48-title>b{font-size:15.5px;font-weight:700;overflow-wrap:anywhere}
.ms48-title>small,.ms48-actions small{font-size:12.5px;color:var(--dim)}
.ms48-status{display:inline-block;flex:none;font-size:12.5px;font-weight:650;white-space:nowrap;border-radius:8px;padding:4px 9px;background:var(--card2);color:var(--dim)}
.ms48-card.ready .ms48-portrait i{color:var(--m48-ok)}
.ms48-card.wait .ms48-portrait i{color:var(--m48-later)}
.ms48-card.ready .ms48-status{color:var(--m48-ok);background:color-mix(in srgb,var(--ok) 14%,transparent)}
.ms48-card.wait .ms48-status{color:var(--m48-later);background:color-mix(in srgb,var(--warn) 15%,transparent)}
.ms48-card.need .ms48-status{color:var(--m48-focus);background:color-mix(in srgb,var(--accent) 11%,transparent)}
.ms48-route{font-size:13.5px;line-height:1.65;margin:12px 0 6px;overflow-wrap:anywhere}
.ms48-time{border-radius:9px;padding:7px 10px;background:color-mix(in srgb,var(--ok) 10%,transparent);font-size:13px;color:var(--m48-ok);margin-top:8px;gap:2px 8px;font-variant-numeric:tabular-nums}
.ms48-time.later{color:var(--m48-later);background:color-mix(in srgb,var(--warn) 11%,transparent)}
.ms48-time .num,.ms48-next .num{font-variant-numeric:tabular-nums}
.ms48-hint{font-size:13px;color:var(--dim);line-height:1.7;margin-top:8px}
.ms48-stock{font-size:12px;color:var(--dim);white-space:nowrap}
.ms48-stock.got{color:var(--m48-ok);font-weight:600}
.ms48-actions{margin-top:9px;min-height:29px;gap:10px;flex-wrap:wrap}
.ms48-actions .sp{flex:1}
.ms48 .ms48-pick{background:var(--card);box-shadow:inset 0 0 0 1px var(--accent);color:var(--m48-focus);font-size:13px;font-weight:650;min-width:84px;padding:7px 12px;min-height:34px}
.ms48 .ms48-pick[aria-pressed=true],.ms48 .ms48-pick:hover{background:var(--accent);color:var(--on-accent)}
.ms48-info{margin-top:10px;padding-top:7px;border-top:1px solid var(--line);line-height:1.75}
.ms48-info>summary{color:var(--dim);font-size:12px;cursor:pointer}
.ms48-info>div{margin-top:7px;overflow-wrap:anywhere}
.ms48-loading{display:flex;align-items:center;gap:8px;justify-content:space-between}
@media(max-width:640px){
 .ms48-card{padding:13px 12px 9px}.ms48-filter button{padding:6px 5px;font-size:12px}
 .ms48-title>b{font-size:15px}.ms48-portrait{width:36px;height:38px}.ms48-portrait .spr{width:34px;height:34px}
 .ms48-status{font-size:12px;padding:4px 7px}.ms48-time{font-size:12.5px}
}
@media(max-width:364px){
 .ms48-filter button{min-width:28%}.ms48-config{padding-inline:10px}
 .ms48-top{gap:7px}.ms48-time{padding:7px 8px}.ms48-actions{gap:6px}
 .ms48-title>b{font-size:14px}.ms48 .ms48-pick{min-width:70px;padding:6px 9px}
}

.ms48-list.short{gap:8px}
.ms48 .ms48-short{display:flex;align-items:center;min-width:0;padding:11px 13px;gap:8px;justify-content:space-between}
.ms48-short .ms48-cell{min-width:0;flex:1}
.ms48-short .ms48-cell>div:first-child{display:flex;align-items:center;gap:4px 7px;flex-wrap:wrap}
.ms48-short .ms48-cell>div:first-child b{font-size:14px;overflow-wrap:anywhere}
.ms48-short .ms48-status{font-size:12px;padding:2px 7px}
.ms48-short .ms48-sub{margin-top:4px;color:var(--dim);font-size:12.5px;line-height:1.55}
.ms48-sub .num{font-variant-numeric:tabular-nums}
.ms48-short.ready .ms48-sub b{color:var(--m48-ok)}
.ms48-short.wait .ms48-sub b{color:var(--m48-later)}
.ms48-short .ms48-pick{min-width:70px;flex:none}
@media (max-width:400px){.ms48 .ms48-short{padding:10px;gap:6px}.ms48-short .ms48-pick{min-width:62px;padding:6px 7px}.ms48-short .ms48-status{font-size:11px;padding:2px 6px}.ms48-short .ms48-sub{font-size:12px}}
/* 文字和图标额外放大。机身宽度仍独立由窗口大小决定。 */
.pcontrol::before{position:absolute;bottom:100%;left:-1px;right:-1px;height:16px;background:var(--bg);content:'';pointer-events:none}
.pcontrol .guide-top{gap:6px;flex-wrap:wrap}
.pcontrol .guide-top button{white-space:normal}
.autolinks48{display:grid;grid-template-columns:minmax(0,1.28fr) minmax(0,1fr);gap:7px;align-items:stretch;margin:7px 0 9px}
.autolinks48 .pstrip{min-width:0;margin:0;gap:5px;justify-content:space-between;padding:8px 9px}
.autolinks48 .pstrip>b{white-space:nowrap}
.autolinks48 .pstrip>.tag{padding:2px 6px}
.autolinks48 .pstrip>span:first-of-type:not(.tag){width:0;flex:1}
.autolinks48 .pstrip:first-child>span:first-of-type:not(.tag){display:none}
.autolinks48 .pstrip .ic{display:grid;place-items:center;color:var(--ok)}
.autolinks48 .ic svg,.rq-shortcuts .ic svg{display:block;width:23px;height:23px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.autolinks48 .snack48-link{justify-content:center}
.autolinks48 .snack48-link>span{font-size:11px}
.autolinks48 .snack48-link>span:not(.tag){text-align:right}
.rq-shortcuts button{display:flex;gap:8px;align-items:center;padding:9px 10px}
.rq-shortcuts .ic{flex:none;width:31px;height:34px;display:grid;place-items:center;border-radius:9px;background:color-mix(in srgb,var(--accent) 12%,transparent);color:var(--accent)}
.rq-shortcuts [data-kind=block] .ic{background:color-mix(in srgb,#aa75e5 14%,transparent);color:#ab74e7}
.light .rq-shortcuts [data-kind=block] .ic{color:#834dc5}
.rq-shortcuts b,.rq-shortcuts small{display:block;line-height:1.55;white-space:nowrap}
.rq-shortcuts b{font-size:13.5px}.rq-shortcuts small{font-size:11.5px}
.rq-shortcuts [data-kind=factory] .ic{color:var(--hot);background:color-mix(in srgb,var(--hot) 12%,transparent)}
.sn48-main .line{align-items:center;margin-top:11px}
.sn48-main .line>span:first-child{width:5.2em}
.sn48-main .line input{width:62px}
.sn48-chips{display:flex;gap:5px;flex-wrap:wrap;margin-top:10px}
.sn48-item{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:5px 8px;padding:10px 0 5px}
.sn48-item+.sn48-item{border-top:1px solid var(--line);margin-top:5px}
.sn48-select{display:flex;align-items:center;gap:9px;min-width:0;cursor:pointer}
.sn48-select>input[type=checkbox]{flex:none;cursor:pointer}
.sn48-name{display:grid;gap:2px;min-width:0;overflow-wrap:anywhere}
.sn48-name b{font-size:14px}.sn48-name small,.sn48-line{font-size:12px;color:var(--dim)}
.sn48-line{display:flex;align-items:center;gap:8px}
.sn48-line .pn{width:49px;padding:5px;font-size:13px}
.sn48-state{grid-column:1/-1;background:var(--bg);color:var(--dim);font-size:12px;padding:6px 8px;border-radius:7px;overflow-wrap:anywhere}
.sn48-item.chosen .sn48-state{color:var(--text);background:color-mix(in srgb,var(--accent) 10%,transparent)}
.sn48-img{display:grid;place-items:center;height:36px;width:33px;flex:none;color:var(--accent)}
.sn48-img .spr{grid-area:1/1;object-fit:contain;width:36px;height:36px}
.sn48-img i{grid-area:1/1;border-radius:10px;font-size:14px;font-weight:650;font-style:normal;background:var(--card2);display:grid;place-items:center;height:30px;width:30px}
.sn48-img .spr:not(.gone)~i{display:none}
@media(min-width:641px){
 .root.enlarge .body{padding:10px 12px 12px;font-size:13.5px}
 .root.enlarge .panel:not(.sub) .tile .ic{width:56px;height:43px}
 .root.enlarge .panel:not(.sub) .tile .ic svg{width:28px;height:28px;stroke-width:1.9}
 .root.enlarge .panel:not(.sub) .tile b{font-size:13.5px;font-weight:620;overflow:visible}
 .root.enlarge .panel:not(.sub) .tiles,.root.enlarge .fast-tasks{gap:8px 3px}
 .root.enlarge .panel:not(.sub) .hero .ring{width:54px;height:54px}
 .root.enlarge .panel:not(.sub) .hero .who>b{font-size:17px}
 .root.enlarge .hero .who>small,.root.enlarge .hero .facts,.root.enlarge .rq-shortcuts small,.root.enlarge .tile.hot small{font-size:12px}
 .root.enlarge .hero .who{min-width:0}
 .root.enlarge .panel:not(.sub) h2.grp{font-size:14px}
 .root.enlarge .rq-shortcuts button{padding:8px 9px}
 .root.enlarge .rq-shortcuts .ic{width:38px;height:38px}
 .root.enlarge .rq-shortcuts .ic svg{width:27px;height:27px}
 .root.enlarge .rq-shortcuts b,.root.enlarge .pstrip b{font-size:14px}
 .root.enlarge .btn.small{font-size:12.75px}
 .root.enlarge .meta,.root.enlarge .opt small,.root.enlarge .task-link small,.root.enlarge .pcontrol small,.root.enlarge .qc-hint,.root.enlarge .qc-name small,.root.enlarge .p47-selected{font-size:12px;line-height:1.5}
 .root.enlarge .title,.root.enlarge h2{font-size:14.5px}
 .root.enlarge .tag{font-size:12px}
 .root.enlarge .qc-name,.root.enlarge .pstatus{font-size:13.5px}
 .root.enlarge .qc-line{gap:6px;padding:6px 0}
 .root.enlarge .qc-portrait{width:39px;height:40px;flex-basis:39px}
 .root.enlarge .qc-portrait img.spr{max-width:58px;max-height:58px;width:58px;height:58px;margin:-9px -10px}
 .root.enlarge .ms48-portrait{width:53px;height:53px}
 .root.enlarge .ms48-portrait img.spr:not(.item){width:68px;height:68px;margin:-7px}
 .root.enlarge .ms48-portrait img.spr.item{width:27px;height:27px;right:-3px;bottom:-4px}
 .root.enlarge .ms48-title>b{font-size:16px}
 .root.enlarge .ms48-card{padding:12px 14px 9px}
 .root.enlarge .ms48-top{gap:13px}
 .root.enlarge .ms48-route{margin-top:8px}
 .root.enlarge .ms48-actions{margin-top:7px}
 .root.enlarge .ms48-filter button{font-size:13px;min-height:32px}
 .root.enlarge .ms48-stock,.root.enlarge .ms48-info>summary{font-size:12.5px}
 .root.enlarge .ms48-time,.root.enlarge .ms48-short .ms48-sub{font-size:13px}
 .root.enlarge .ms48-short .ms48-cell>div:first-child b{font-size:15px}
 .root.enlarge .plan47-team>span{font-size:13.5px}
 .root.enlarge .plan47-team .spr{width:46px;height:44px;margin:-6px 0}
 .root.enlarge .card{padding-left:11px;padding-right:11px}
}
@media(max-width:640px){
 .autolinks48{grid-template-columns:1fr 1fr;gap:6px}
 .autolinks48 .pstrip{padding:7px 8px}
 .autolinks48 .snack48-link>span:not(.tag){display:none}
 .rq-shortcuts button{gap:6px;padding:8px}
 .rq-shortcuts .ic{width:27px;height:31px}
 .rq-shortcuts b{font-size:13px}
 .rq-shortcuts small{font-size:11px}
 .sn48-line{display:grid;gap:2px}
 .sn48-select{gap:5px}.sn48-img{width:30px}
 .sn48-main .line>span:last-child{display:flex;align-items:center;flex-wrap:wrap;gap:3px}
}
@media(max-width:365px){
 .rq-shortcuts button{padding:7px 6px;text-align:center;justify-content:center}
 .rq-shortcuts .ic{display:none}
 .autolinks48 .pstrip{padding:6px 5px;gap:3px;font-size:12px}
 .sn48-img{display:none}
 .pcontrol .guide-top .btn.small{padding:5px 7px;font-size:12px}
 .pcontrol .guide-top .tag{padding:2px 5px}
 .ms48-options label:last-child select{max-width:101px}
}

.fr48-compare.dtable{grid-template-columns:.66fr .88fr .72fr .9fr 1.28fr;gap:5px 3px}
.fr48-compare.dtable>b:last-child,.fr48-compare.dtable>b:nth-child(5n){white-space:nowrap;font-size:11.5px}
.long48 select{max-width:72%;min-width:0}
.line.long48{align-items:center}
.pick49{margin:8px 0 5px;color:var(--dim);font-size:13px}.pick49>span b{color:var(--ok);font-size:16px;font-variant-numeric:tabular-nums}
.samples50{display:flex;gap:5px;align-items:center;justify-content:space-between;margin:8px 0;flex-wrap:wrap}
.samples50 small{font-size:12px;color:var(--dim);font-variant-numeric:tabular-nums}
.samples50 .btn.small{padding:5px 8px}
.fr50-detail{padding:10px 12px;margin:10px 0;border-radius:10px;background:var(--card);font-size:13px;line-height:1.65}
.fr50-detail .meta{margin:3px 0 0}
.sum50{margin-top:10px;font-variant-numeric:tabular-nums}
.sum50 .meta{margin-bottom:0}

.panel .card,.panel .hero,.panel .rq-shortcuts button,.panel .pstrip{box-shadow:0 3px 11px rgba(15,46,81,.055)}
.panel .hero,.panel .dq51{background:linear-gradient(117deg,color-mix(in srgb,var(--accent) 9%,var(--card)),var(--card) 70%)}
.panel .rq-shortcuts button:first-child .ic,.panel .autolinks48 .snack48-link .ic{color:var(--ok)}
.panel .rq-shortcuts button,.panel .autolinks48 .pstrip{border-radius:14px}
.panel .pcontrol{border-radius:14px;background:var(--card);border:1px solid var(--line);padding:9px 11px;margin:6px 0}
.panel .pcontrol:has([data-act="p-off"]){border-color:var(--ok)}
.panel .pstatus{line-height:1.6}
.pace51{display:flex;padding:4px;border-radius:14px;background:var(--card2);margin:8px 0}
.pace51 button{flex:1;background:none;color:var(--dim);border:0;font:inherit;font-weight:700;padding:7px;cursor:pointer;border-radius:11px}
.pace51 button[aria-pressed=true]{background:var(--card);color:var(--accent);box-shadow:0 2px 6px rgba(0,30,75,.12)}
.dqpick,.dqrow{display:flex;align-items:center;gap:5px;min-width:0}
.pks.wide .dqpick .pk{flex:1;min-width:0;padding-right:20px}
.dqlist{max-height:36vh;overflow:auto;scrollbar-width:thin}
.dqpick>.btn,.dqrow>.btn{flex:none;padding-inline:8px;min-height:32px}
.dqrow{border-bottom:1px solid var(--line);padding:8px 0}
.dqrow b{flex:1;overflow-wrap:anywhere}
.dqrow>span:first-child{color:var(--dim);font-variant-numeric:tabular-nums}
@media (hover:hover){.panel :is(.pstrip,.rq-shortcuts button,.btn):hover{border-color:var(--accent)}}
.elite53 .seg button{min-width:0;line-height:1.45;padding-inline:2px}
.elite53 .seg button small{display:block;font-size:.86em}
.elite53 details,.gear53{margin-top:9px}
.elite53 summary,.gear53 summary{color:var(--accent);font-weight:650;cursor:pointer}
.e53stats{display:flex;justify-content:space-between;flex-wrap:wrap;gap:4px;font-variant-numeric:tabular-nums;padding:5px 0;border-top:1px solid var(--line)}
.e53stats strong{color:var(--accent)}
.gear53{background:var(--card2);padding:9px 11px;border-radius:12px}
.gear53[open] summary{margin-bottom:8px}
.strat55{padding:11px 12px;border-radius:14px;background:color-mix(in srgb,var(--accent) 6%,var(--card));border:1px solid var(--line);margin-bottom:12px}
.strat55 summary{font-weight:650;cursor:pointer;color:var(--accent)}
.strat55-grid{display:grid;grid-template-columns:1.35fr repeat(3,minmax(0,1fr));gap:3px;font-variant-numeric:tabular-nums;margin:4px 0}
.strat55-grid>*{text-align:right;overflow-wrap:anywhere}
.strat55-grid>:first-child{text-align:left}
.strat55-result{border-top:1px solid var(--line);padding:6px 0}
.strat55-result details>summary{font-size:.9em;color:var(--dim);font-weight:500}
.strat55-result small{display:block;color:var(--dim)}
.strat55-result.selected b{color:var(--ok)}
.root .launcher:not(:hover):not(:focus){opacity:var(--opacity59,1)}
.grip59{position:absolute;bottom:2px;right:6px;cursor:nwse-resize;touch-action:none;background:none;line-height:1;font-size:21px;border:0;color:#526986}
.board59{position:fixed;pointer-events:auto;cursor:move;touch-action:none;user-select:none;white-space:pre-line;max-width:min(310px,82vw);font-size:13px;font-weight:650;color:var(--text);background:var(--card);border:1px solid var(--accent);border-radius:14px;padding:10px 14px;box-shadow:0 5px 18px #10204033;z-index:2147483645}
.board59[hidden],.root.open .board59{display:none}
@media(max-width:640px){.grip59{display:none}}
.p60-tabs{display:flex;gap:3px;border-radius:14px;padding:4px;background:var(--card2);margin:3px 0 11px;border:1px solid var(--line)}
.p60-tabs button{display:flex;align-items:center;justify-content:center;flex:1;min-width:0;gap:4px;color:var(--dim);font-weight:650;font-size:1em;line-height:1.4;cursor:pointer;border:none;background:transparent;padding:9px 2px;border-radius:10px}
.p60-tabs button[aria-pressed=true]{background:var(--card);color:var(--accent);box-shadow:0 1px 4px #122e511c}
.p60-tabs i,.p60-state::before{content:"";display:inline-block;background:var(--ok);border-radius:50%;width:6px;height:6px;flex:none}
.p60-state{font-size:14px;display:flex;gap:7px;align-items:center;color:var(--dim)}
.p60-state::before{width:8px;height:8px;background:var(--dim)}
.p60-state.live{color:var(--ok)}
.p60-state.live::before{background:currentColor}
.panel .pcontrol.p60-run{margin-top:0;padding:7px 10px}
.panel .up69-status > .pcontrol.p60-run,.panel .dq51 > .pcontrol.p60-run{position:static;margin:12px 0 0;box-shadow:none}
.panel .up69-status > .pcontrol.p60-run::before,.panel .dq51 > .pcontrol.p60-run::before{content:none;display:none}
.panel .dq51 > button[data-part="popup"]{display:block;margin-top:6px;max-width:100%;white-space:normal}

.p60-run .guide-top{margin:0;display:flex;align-items:center;justify-content:space-between}
.p60-run .sp{flex:1}
.p60-run .pstatus,.p60-run small{display:block;margin-top:4px;overflow-wrap:anywhere;max-height:3.2em;overflow:auto;line-height:1.5}
.p60-page>.card:first-child{margin-top:0}
.p60-page .opt small{line-height:1.48}
.p60-page .opt{padding-block:10px}
.p60-page .card>.title:first-child{margin-bottom:7px}
.summary60{font-size:.94em;color:var(--dim);margin:4px 2px 8px}
.menu60{padding:0 12px}
.menu60 button{display:flex;align-items:center;justify-content:space-between;text-align:left;background:none;color:var(--text);cursor:pointer;padding:10px 0;width:100%;border:none}
.menu60 button+button{border-top:1px solid var(--line)}
.menu60 button small{display:block;color:var(--dim);font-weight:400;font-size:.9em;line-height:1.5}
.menu60 i{font-size:21px;color:var(--accent);font-style:normal}
.panel .tasks60{gap:8px}
.panel .tasks60 button{padding:12px 11px;border-radius:15px}
.panel .tasks60 button.configured{border-color:color-mix(in srgb,var(--ok) 55%,var(--line));background:color-mix(in srgb,var(--ok) 7%,var(--card))}
.panel .tasks60 button.configured b{color:var(--ok)}
.panel .tasks60 button.configured:before{width:7px;height:7px;right:10px;top:13px;border:0;background:var(--ok)}
.panel .tasks60 button small{line-height:1.5;margin-top:4px}
.panel .tasks60 button b{font-size:1.08em}
.panel .tasks60 button b:after{color:var(--dim)}
.stats60{display:grid;grid-template-columns:repeat(3,1fr);gap:6px}
.stats60>div{display:flex;align-items:center;justify-content:space-between;border-radius:10px;background:var(--card2);padding:7px;color:var(--dim);font-size:.9em}
.stats60 b{color:var(--text);font-size:1.28em}
.log60{display:flex;align-items:baseline;gap:9px;padding:7px 0;border-top:1px solid var(--line);overflow-wrap:anywhere}
.log60 small{color:var(--dim);flex:none;font-variant-numeric:tabular-nums}
.tip60,.alert60,.bar60{width:100%;background:var(--card);color:var(--accent);border:1px solid var(--line);border-radius:12px;padding:9px 11px;text-align:left;cursor:pointer;margin:0 0 9px;font-weight:650}
.bar60{display:flex;align-items:center;justify-content:space-between;gap:8px;cursor:auto;color:var(--text)}
.bar60 .btn{flex:none}
.alert60{color:var(--warn)}
.items60 .dqrow{padding:11px 0}
.items60 .dqrow small{font-weight:400}
@media(max-width:420px){.p60-tabs button{font-size:12px;padding:10px 0;gap:2px}.p60-tabs i{width:4px;height:4px}.p60-tabs{gap:1px}.bar60{font-size:12px}.panel .tasks60 button{padding:9px}.p60-state{font-size:12.5px}}
@media(hover:hover){.menu60 button:hover b,.p60-tabs button:hover{color:var(--accent)}}

.options60{display:flex;gap:6px;flex-wrap:wrap;margin:6px 0}
.options60 .btn{flex:1 0 28%;white-space:nowrap}
.options60.goals81{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}
.find60{margin:0 0 4px}
.root .menu60 button b{font-size:1.04em}
.p60-page .line>span:first-child{min-width:5em}
.p60-page .line>span:last-child{min-width:0}
.p60-page .line select{max-width:100%}
.p60-page .picked{flex-wrap:wrap}
.p60-page .p47-selected{white-space:normal}
@media(max-width:390px){.head .icon.find-button60{width:24px}.p60-tabs button{font-size:11.8px}.options60 .btn{min-width:40%}}
.ms60-actions{display:flex;align-items:center;gap:5px;flex:none}
.ms60-actions .btn{padding-inline:8px}
.ms48-toolbar .ms48-aside{flex-wrap:wrap}
.p60-page .line>span:first-child{width:auto;min-width:5.2em;max-width:43%}
.panel .p60-page .opt{align-items:center}
.panel .p60-page .opt>input[type=checkbox]{flex:none}
.body[data-page=automation] .menu60{padding-block:3px}
.body[data-page=automation] .menu60 button{padding:9px 0}
.body[data-page=automation] .summary60{margin-top:0}
@media(max-width:420px){.ms48-toolbar .ms48-aside{gap:5px}.ms60-actions .btn{padding-inline:6px}}
@media (prefers-reduced-motion:reduce){
  .panel.open,.panel.open .lens,.panel.open .led,.launcher.alert .dot,.toast,.lens::before,.lens::after,.led::after{animation:none!important}
  .busy .lens::before,.busy .lens::after{opacity:1}
  .launcher,.tile .ic,.homekey::before,.btn,.todo,.todo em,.display,.body,.card,.hero,.chip,.seg,.note,.hud .hs{transition:none}
}

.eggs74{margin:8px 0;padding:0;list-style:none}
.eggs74 .egg74{display:grid;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:8px;border-top:1px solid var(--line);padding:7px 3px;line-height:1.45;overflow-wrap:anywhere}
.egg74>span:first-child,.egg74 small{color:var(--dim);font-variant-numeric:tabular-nums}
.eggs74 .next74{background:color-mix(in srgb,var(--accent) 10%,transparent);border-radius:8px;border-color:transparent}
.next74>span:first-child{color:var(--accent);font-weight:700}
`;
})(typeof globalThis !== 'undefined' ? globalThis : this);
