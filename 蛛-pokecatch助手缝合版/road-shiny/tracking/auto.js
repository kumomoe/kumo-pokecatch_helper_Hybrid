// 按计划去抓：卡好场次进图、吃果、等时段、刷场次，顺便记录遇到的异色和提前提醒。全程不动队伍
(() => {
  'use strict';
  if (globalThis.PCTAuto) return;
  const LOG = 'spiderRoadLogV1';
  const NEAR = 60;            // 比任何一章的野怪场次都多，更远时不用细看
  const FAR = 24;             // 离闪点这么近就不再做别的
  const MAX_ENTERS = 8;
  const ENTER_GAP = 1500;     // 两次进图至少隔这么久，和手点差不多
  const EAT_AHEAD = 4;
  const BACK = 120000;

  // listed：战斗任务正管着；mine：全自动是战斗任务替玩家开的；declined：战斗任务开着时，玩家自己关了全自动
  let auto = false, paused = false, listed = false, mine = false, declined = false, busy = false, nextEnterAt = 0, note = '', target = null, lastStage = '';
  const tries = new Map(), eaten = {}, events = [];
  let editing=0, editVersion=0, lastDecision='';
  // 玩家在改选当前目标时，旧的异步规划、吃果和进图回调都不能再执行。
  function beginEdit(k) {
    const w=PCTLive.now?.wildN;
    if (!Number.isSafeInteger(k) || w==null || k<w || k-w>NEAR || (target && target.k>=w && target.k<k)) return null;
    editing++; editVersion++;
    return changed=>{
      editing--;
      if (changed) {
        tries.delete(k);
        target=null; note=''; lastDecision='';
      }
    };
  }
  function log(text) {
    events.push('[' + new Date().toLocaleTimeString('zh-CN', {hour12:false}) + '] ' + text);
    if (events.length > 400) events.shift();
    if (/^遇到异色|^核对捕获记录|^实际异色与目标不同|^临近闪点|^第 \d+ 场已过/.test(text)) globalThis.SpiderLog?.note?.('road',text);
  }
  function say(text) {
    if (text === note) return;
    note = text;
    // 倒数每场都变，只记阶段变化
    const stage = (target?.k || '') + text.replace(/\d+/g, '#');
    if (stage !== lastStage) { lastStage = stage; log((target ? target.choice.name + ' ' + target.k + '：' : '') + text); }
  }
  const gameTime = () => PCTLive.time?.() ?? Date.now();
  const clock = at => new Date(at).toLocaleTimeString('zh-CN', {hour:'2-digit', minute:'2-digit', hour12:false});
  const mayEnter = () => Date.now() >= nextEnterAt;
  // 只剩一两场、草丛又没排对时，等一秒半就错过了，快一点重进
  const entered = left => { nextEnterAt = Date.now() + (left <= 2 ? 500 + Math.random() * 300 : ENTER_GAP + Math.random() * 800); };

  /* ---------- 遇闪记录 ---------- */
  let history = {account:null,list:[]}, reminded = 0, lastCheck = null, dirtyHistory = false;
  const historyReady = chrome.storage.local.get(LOG).then(({[LOG]:saved}) => {
    if (Array.isArray(saved?.list)) history=saved;
  }).catch(() => {});
  // 换了存档：原来那份先收好，换回来接着用。最多收 5 个存档的
  function historyOf(account) {
    const {others={},...old}=history, rest=Object.entries(others).filter(([key,row])=>key!==account && Array.isArray(row?.list));
    if (old.account && old.list.length) rest.unshift([old.account,old]);
    return {list:[],...others[account],account,others:Object.fromEntries(rest.slice(0,5))};
  }
  const REASONS = {fail:'捕获率不够', duplicate:'家族放满了，换成了经验', full:'仓库满了', settings:'自动捕捉没开', success:'没打赢'};
  function saveHistory() {
    const current=history;
    dirtyHistory=false;
    return chrome.storage.local.set({[LOG]:current}).catch(error=>{
      if (history===current) dirtyHistory=true;
      globalThis.SpiderLog?.note?.('road','保存遇闪记录失败，将重试',String(error.message));
    });
  }
  function put(row) {
    history.list=[row,...history.list.filter(x=>x.k!==row.k)].sort((a,b)=>b.k-a.k).slice(0,80);
    dirtyHistory=true;
  }
  const sourceOf = (entry,row) => entry?.k===row.k && entry.choice.ids?.includes(row.id) ? entry.choice.by : '';
  async function watch(now) {
    await historyReady;
    if (now.busy==='tab') return;
    if (history.account !== now.account) {
      history=historyOf(now.account); lastCheck=null; dirtyHistory=false;
      target=null; tries.clear(); reminded=0;
    }
    const {met,wildN,account}=now;
    // 先落盘再等结算。遇到的与计划不同时，以实际物种为准，不标成玩家自选。
    if (met && met.k!==history.clearedFight && !history.list.some(row=>row.k===met.k)) {
      put({k:met.k,id:met.id,name:met.name,at:Date.now(),place:met.chapter+' · '+met.route,
        by:sourceOf(target,met),pending:true,status:met.status});
      if (target?.k===met.k && !sourceOf(target,met)) {
        log('实际异色与目标不同：'+JSON.stringify({k:met.k,actual:met.id,expected:target.choice.ids,route:target.choice.route,berries:target.choice.berryKeys}));
      }
      log('遇到异色 '+met.name+'（第 '+met.k+' 场）');
    }
    if (dirtyHistory) void saveHistory();
    // 已观测的战斗、刚过去的目标立即核对。即使两次轮询之间整场打完，也能按实际捕获的 wk 补记。
    const pending=history.list.filter(x=>x.pending && x.k<wildN);
    const passed=target && target.k<wildN && !history.list.some(row=>row.k===target.k) ? target : null;
    const at=Date.now(), current=history;
    if (!pending.length && !passed && lastCheck && lastCheck.k===wildN && at-lastCheck.at<15000) return;
    const since=Math.max(at-86400000,history.clearedAt||0);
    const k=pending[0]?.k ?? passed?.k;
    const result=await PCTLive.call('caught',{account,k,since});
    if (current!==history || result.changed) return;
    const found=new Map((result.recent||[]).map(row=>[row.k,row]));
    if (result.actual) found.set(result.actual.k,result.actual);
    for (const row of pending) {
      const {pending:_,status,...known}=row;
      const actual=found.get(row.k);
      const got=!!actual || (k===row.k && result.got!=null);
      put({...known,got,why:got?'':REASONS[status]||''});
      log((got?'抓到了 ':'没抓到 ')+known.name+'（第 '+row.k+' 场）');
    }
    if (passed) log('第 '+passed.k+' 场已过，计划 '+passed.choice.name+'，上次状态 '+note);
    for (const row of found.values()) {
      if (row.k===history.clearedFight || row.k>=wildN || row.at<=since) continue;
      const old=history.list.find(x=>x.k===row.k);
      if (old?.got) continue;
      put(old ? {...old,got:true,why:''} : {...row,place:row.place||'按场次核对',by:sourceOf(passed,row),got:true,why:''});
      log('核对捕获记录：第 '+row.k+' 场 '+row.name);
    }
    lastCheck={k:wildN,at};
    if (dirtyHistory) void saveHistory();
  }

  /* ---------- 快到时提醒 ---------- */
  function toast(text) {
    document.getElementById('spider-road-toast')?.remove();
    const box = document.createElement('div');
    box.id = 'spider-road-toast';
    box.setAttribute('role', 'status');
    box.textContent = text;
    box.style.cssText = 'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:2147483000;max-width:min(92vw,460px);padding:9px 16px;border:1px solid #ffffff33;border-radius:10px;background:#141824f2;color:#fafbfe;font:600 14px/1.5 system-ui,"Microsoft YaHei UI",sans-serif;box-shadow:0 10px 30px #0008;cursor:pointer';
    box.onclick = () => box.remove();
    document.body?.append(box);
    setTimeout(() => box.remove(), 20000);
  }
  function chime() {
    try {
      const audio = new AudioContext(), gain = audio.createGain();
      gain.connect(audio.destination);
      gain.gain.setValueAtTime(0.12, audio.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + 0.9);
      [880, 1320].forEach((frequency, i) => {
        const tone = audio.createOscillator();
        tone.frequency.value = frequency;
        tone.connect(gain);
        tone.start(audio.currentTime + i * 0.18);
        tone.stop(audio.currentTime + 0.9);
      });
      setTimeout(() => void audio.close(), 1200);
    } catch { /* 浏览器不让出声就算了 */ }
  }
  // 页面停住时，游戏回来后会在原来的图上把落下的场次一口气补打完，来不及换图，所以提醒时一并说明
  function remind(now, list) {
    const {ahead, ring} = PCTPlan.settings;
    const next = ahead > 0 && list.find(entry => entry.k >= now.wildN && (entry.choice || !entry.eats && entry.count));
    if (!next || next.k - now.wildN >= ahead || reminded === next.k) return;
    reminded = next.k;
    toast('再打 ' + (next.k - now.wildN + 1) + ' 场就是异色' + (next.choice ? '：准备抓' + next.choice.name : '，可以去选一只') + '。先别切走或最小化，页面一停就会错过');
    if (ring) chime();
  }

  /* ---------- 吃果 ---------- */
  const BERRIES = {'enigma-berry':'谜芝果', 'starf-berry':'星桃果', 'razz-berry':'蔓莓果', 'golden-razz-berry':'金色蔓莓果', 'cheri-berry':'樱子果', 'bluk-berry':'墨莓果', 'nanab-berry':'蕉香果'};
  async function eat({k, choice}, {eat:key, eatTo, left:rest}) {
    const permission=key==='starf-berry'?'starf':key==='enigma-berry'?'enigma':key.endsWith('razz-berry')?'catch':'rare';
    if (!PCTPlan.settings[permission]) return false;
    const last = eaten[key] || {at:0, fails:0};
    if (Date.now() - last.at < (last.fails >= 3 ? 600000 : 2500)) return false;
    const {ok, enough, before, left, was} = await PCTLive.call('eat', {account:PCTLive.now.account, k, key, eatTo, keep:PCTPlan.settings.keep});
    if (enough) return false;
    eaten[key] = {at:Date.now(), fails:ok ? 0 : last.fails >= 3 ? 1 : last.fails + 1};
    log((ok ? '吃了 1 个' : '没吃成') + BERRIES[key] + '，为第 ' + k + ' 场的' + choice.name + '，还差 ' + rest + ' 场，库存 ' + before + '→' + left +
      '，上一颗' + (was > Date.now() ? '还剩 ' + Math.round((was - Date.now()) / 1000) + ' 秒，管不到' : '没有在生效'));
    return ok;
  }

  const BUSY = {
    paused:'游戏已暂停，暂不垫步', tab:'游戏已在别的页面打开，这里先停着', catchup:'游戏正在补算离开期间的进度',
    special:'正在打活动、传说或联盟，打完再出发', pending:'请先处理游戏里的选择'
  };
  const give = ({k,choice}, text) => {
    if (choice.by==='pick') return say(text+'，可临时改选');
    say(text); PCTPlan.drop(k); target=null;
  };
  const swap = ({k, choice}, text) => { say(text); PCTPlan.avoid(k, choice.id); target = null; };
  function handle(entry, result) {
    const {k, choice} = entry;
    if (result.route) { choice.chapter = result.chapter; choice.route = result.route; }
    const left=result.left ?? k-PCTLive.now.wildN;
    if (left<=3) {
      const decision=JSON.stringify({k,left,ch:PCTLive.now.chapter,id:choice.id,state:result.state,
        busy:result.busy,route:result.route,fits:result.fits,actual:result.met?.id,tries:tries.get(k)||0});
      if (decision!==lastDecision) { log('临近闪点 '+decision); lastDecision=decision; }
    }
    // 去的路上会先抓到当地新的，谜芝果的加权一变，这一场就不是它了。趁还没吃果，换一只
    if (result.loose && left<=EAT_AHEAD+1 && choice.by!=='pick' && ['wait','prepare','ready'].includes(result.state)) return swap(entry,'路上会先抓到新的，到时就不是它了，换一只');
    switch (result.state) {
      case 'busy': return say(BUSY[result.busy]);
      case 'met': return say('正在打异色' + result.met.name);
      case 'prepare': return say('准备吃' + (BERRIES[result.eat] || '树果') + '，确认生效后再进图');
      case 'blocked': return choice.by==='pick' ? say('捕获条件已变，正在重新核对') : swap(entry,'捕获条件变化，重新选择');
      case 'none': return choice.by === 'pick' ? say('现在的天气或时间遇不到它') : swap(entry, result.far ? '只在另一边的地区，换一只' : '现在的天气或时间遇不到它了，换一只');
      case 'late': return choice.by === 'pick' ? say('这一轮赶不上它的路线了') : swap(entry, '这一轮赶不上它的路线了，换一只');
      case 'stay': return say('已在路上，还有 ' + result.left + ' 场');
      case 'wait': return say('再打 ' + result.wait + ' 场后出发');
      case 'fight': return say('等这场打完就出发');
      case 'ready': return (tries.get(k) || 0) < MAX_ENTERS ? say('马上出发') : give(entry, '重进 ' + MAX_ENTERS + ' 次路线都对不上');
      case 'passed': return say('这一场已结束，正在核对实际捕获');
      case 'unchanged':
      case 'entered':
        tries.set(k, (tries.get(k) || 0) + 1);
        entered(result.left);
        if (result.state==='unchanged') return say('换图未生效，正在重新核对路线');
        return say(result.fits ? '已进图，还有 ' + result.left + ' 场' : '草丛排得不对，准备重进（第 ' + tries.get(k) + ' 次）');
      case 'unavailable': return give(entry, '当前无法进入目标地图');
    }
  }
  async function steer(entry) {
    const {now, pace, call} = PCTLive, {choice,k} = entry;
    const version=editVersion;
    const active = () => !editing && version===editVersion && (auto || PCTPlan.hasPicks()) && target===entry && !paused && PCTLive.now?.account===now.account && !!globalThis.SpiderRoadEnabled?.();
    const ask = go => call('steer', {account:now.account,k,ids:choice.ids,pace,go,
      placeReg:choice.lockReg,placeCh:choice.lockCh,eat:PCTPlan.settings});
    let result = await ask(false);
    // 一颗一核对。每次从游戏重读效果，禁止在果子没生效、库存不足或已停止时强行进图。
    for (let n=0;n<4 && result.eat && result.left<=EAT_AHEAD && !(result.loose && choice.by!=='pick');n++) {
      if (!active()) return;
      if (n) await new Promise(resolve=>setTimeout(resolve,350));
      if (!active() || !await eat(entry,result)) {
        if (active()) say('等' + (BERRIES[result.eat] || '树果') + '生效，暂不进图');
        return;
      }
      if (!active()) return;
      result = await ask(false);
    }
    if (active() && result.state==='ready' && !(result.loose && choice.by!=='pick') && mayEnter() && (tries.get(k)||0)<MAX_ENTERS) result=await ask(true);
    if (active() && result.state==='wait' && PCTLive.now.league) return await burn(result.wait);
    if (active()) handle(entry, result);
  }
  // 在联盟里等到了时段，可还差几场才轮到那片草丛。联盟里只有训练家，场次不会动，得先去别的图打掉
  async function burn(wait) {
    const {now, call} = PCTLive, [map] = (await call('grounds')).filter(x => !x.firstThree);
    if (!map) return say('还要再打 ' + wait + ' 场才出发，可现在没有能打的图');
    const result = await call('grind', {account:now.account, ch:map.ch, go:mayEnter(), returnAt:now.wildN + wait});
    if (result.state === 'entered') entered();
    say(result.state === 'busy' ? BUSY[result.busy] : result.state === 'fight' ? '等这场打完就出发' : '先去' + map.name + '打掉 ' + wait + ' 场，再去抓');
  }
  async function hold({choice}) {
    const result = await PCTLive.call('park', {account:PCTLive.now.account, go:mayEnter()});
    if (result.state === 'entered') entered();
    say(result.state === 'nowhere' ? '没有能等的联盟，' + clock(choice.hold.from) + ' 前可能会错过' :
      result.state === 'busy' ? BUSY[result.busy] : result.state === 'fight' ? '等这场打完就去联盟等' : '在' + result.place + '等到 ' + clock(choice.hold.from) + ' 再去抓');
  }

  /* ---------- 离得远时刷场次 ---------- */
  const SAMPLE_K = 12, DAY = 86400000;
  let grounds = {at:0,list:[]}, grinding = '', lap = null;
  const lane = row => row.firstThree ? 'gray3' : 'map-'+row.ch;
  const usable = (x,at) => x?.n>0 && Number.isFinite(x.ms) && x.ms>0 && at>=x.at && at-x.at<DAY;
  // 灰色徽章前三战和原来的整图打法分开测，避免混合两种跑法的用时。
  function fastest(routes,stats,places,left,at) {
    const gray=routes.find(x=>x.firstThree), maps=routes.filter(x=>!x.firstThree);
    const previous=maps.filter(x=>usable(places[x.ch],at) && places[x.ch].n>=SAMPLE_K)
      .sort((a,b)=>places[a.ch].ms-places[b.ch].ms)[0];
    const tests=[...new Set([gray,previous,...maps.slice(0,3)].filter(Boolean))];
    const known=routes.filter(x=>usable(stats[lane(x)],at) && stats[lane(x)].n>=SAMPLE_K)
      .sort((a,b)=>stats[lane(a)].ms-stats[lane(b)].ms);
    // 已接近闪点时不切去试新图。没有测速记录时优先灰色前三战。
    if (left!=null && left<=NEAR) return known[0] || gray || previous || maps[0];
    return tests.find(x=>!known.includes(x)) || known[0] || tests[0];
  }
  function finishLap(row,stats,wildN,at) {
    const key=lane(row), prior=lap;
    lap={key,ch:row.ch,wildN,at,seen:at};
    if (!prior || prior.key!==key) return;
    const count=wildN-prior.wildN, elapsed=at-prior.at;
    if (count<=0 || (row.firstThree ? count!==3 : count>row.wild+5) || elapsed<=0 || elapsed/count>=180000) return;
    const old=usable(stats[key],at)?stats[key]:null;
    const weight=Math.min(60,old?.n||0);
    stats[key]={name:row.name,n:(old?.n||0)+count,ms:((old?.ms||0)*weight+elapsed)/(weight+count),at};
    if ((old?.n||0)<SAMPLE_K && stats[key].n>=SAMPLE_K) {
      log(row.name+' 实测 '+(stats[key].ms/1000).toFixed(2)+' 秒/K（含重开）');
      void PCTPlan.savePace();
    }
  }
  function endGrind() {
    lap=null;
    grinding='';
    PCTLive.shortLap=false;
  }
  async function grind(left) {
    const {places,now}=PCTLive, scope=now.grindScope, at=Date.now(), version=editVersion;
    if (grounds.scope!==scope || at-grounds.at>1800000) {
      grounds={scope,at,list:await PCTLive.call('grounds')};
      endGrind();
    }
    if (!auto || paused || editing || version!==editVersion || PCTPlan.settings.far!=='farm' || now.account!==PCTLive.now.account) return endGrind();
    if (PCTLive.grindBook.scope!==scope) PCTLive.grindBook={scope,stats:{}};
    const stats=PCTLive.grindBook.stats;
    if (lap && (at-lap.seen>15000 || now.chapter!==lap.ch || now.wildN<lap.wildN)) lap=null;
    const pick=fastest(grounds.list,stats,places,left,at);
    if (!pick) {endGrind();return say('没有合适的图可以刷场次');}
    const returnAt=target ? target.k-Math.max(FAR,target.choice.startAt||0) : null;
    const result=await PCTLive.call('grind',{account:now.account,ch:pick.ch,firstThree:!!pick.firstThree,go:mayEnter(),returnAt});
    if (result.state==='unavailable') {
      grounds.list=grounds.list.filter(x=>x!==pick);
      endGrind();
      return say(pick.name+' 暂不能用，改试其他路线');
    }
    if (result.state==='busy' || result.state==='account' || result.state==='near') {
      endGrind();
      return say(BUSY[result.busy]||'正在核对下一场路线');
    }
    const key=lane(pick);
    if (lap && lap.key!==key) {
      // 同图刚重开时可以直接开始另一种跑法。中途切图则放弃不完整的样本。
      if (lap.ch===pick.ch && lap.wildN===now.wildN) lap.key=key;
      else lap=null;
    }
    if (result.state==='entered') {
      entered();
      finishLap(pick,stats,result.wildN,Date.now());
    } else if (lap) lap.seen=at;
    PCTLive.shortLap=!!pick.firstThree;
    grinding=pick.name;
    const sample=stats[key], speed=usable(sample,Date.now()) && sample.n>=SAMPLE_K ? (sample.ms/1000).toFixed(2)+' 秒/K' : '测速中';
    say('在'+pick.name+'垫步 · '+speed+(left===null?'':'，离下一只还有 '+left+' 场'));
  }

  const active = () => auto || PCTPlan.hasPicks();
  // 在一旁等的时候，说清在让谁、还差几场
  function standby(list) {
    const now = PCTLive.now, next = list.find(entry => entry.k >= now.wildN && (entry.choice || entry.pick)), from = resting(), who = globalThis.SpiderTasks?.doing;
    const head = who ? '先让「' + who + '」打' : '待命';
    if (from) return head + '，等到 ' + clock(from) + ' 再去抓' + next.choice.name;
    return head + (next ? (who && globalThis.SpiderTasks?.first ? '，打完再去抓' : '，快到异色时自动' + (who ? '换过来' : '去抓')) + '，还差 ' + (next.k - now.wildN) + ' 场' : '');
  }
  // 手选的、愿望单里指名的，最近那一场要护着：页面停过一阵再回来，游戏补打时不能把它打过去
  let shielded = '', shieldAt = 0;
  async function shield(list) {
    const {now, pace} = PCTLive, next = active() && globalThis.SpiderRoadEnabled?.() ? list.find(entry => entry.k >= now.wildN && (entry.pick || entry.choice?.named)) : null;
    const key = next ? now.account + '|' + next.k : '';
    if (key === shielded && Date.now() - shieldAt < 300000) return;
    shielded = key; shieldAt = Date.now();
    await PCTLive.call('shield', {account:now.account, k:next?.k || 0, pace, name:next?.pick?.name || next?.choice?.name || ''});
  }
  document.addEventListener('spider-road-sheltered', event => {
    try {
      const {k, name, minutes} = JSON.parse(event.detail);
      const text = '离开了 ' + minutes + ' 分钟，游戏会一口气补打，先去联盟里补，免得打过第 ' + k + ' 场的' + name + '。补完接着去抓';
      toast(text); log(text);
    } catch { /* 别人的消息 */ }
  });
  let savedPace = 0;
  async function tick() {
    if (document.hidden) { endGrind(); return; }
    if (busy) return;
    busy = true;
    const version=editVersion;
    try {
      const now = await PCTLive.refresh();
      try { await watch(now); }
      catch (error) { globalThis.SpiderLog?.note?.('road','遇闪记录核对失败，将重试',String(error.message)); }
      if (target && target.k<now.wildN) PCTPlan.turned(target,history.list.find(row=>row.k===target.k));
      for (const k of tries.keys()) if (k<now.wildN) tries.delete(k);
      if (Date.now() - savedPace > 60000) { savedPace = Date.now(); void PCTPlan.savePace(); }
      if (editing || version!==editVersion) return;
      const picks=PCTPlan.pickVersion;
      PCTPlan.turning=!paused;
      const list = await PCTPlan.update(auto,active(),FAR);
      if (editing || version!==editVersion || picks!==PCTPlan.pickVersion) return;
      PCTPlan.tidy();
      await shield(list).catch(() => {});
      // 提醒出错也不能耽误去抓
      try { remind(now, list); }
      catch (error) { globalThis.SpiderLog?.note?.('road','没能提醒',String(error.message)); }
      if (!active()) { endGrind(); target = null; note = ''; return; }
      // 在等时段，别的任务刚打完、人回到了会出野怪的路上：先停回联盟，不让那一场被用掉
      if (paused && resting() && !now.busy && !now.league) { endGrind(); return await hold(upcoming()); }
      if (paused || globalThis.SpiderLoopActive?.()) { endGrind(); target = null; say(paused ? standby(list) : '等待定点循环让出战斗'); return; }
      const next = list.find(entry => entry.choice && entry.k >= now.wildN) || null;
      // 手选暂不可执行时，不能因为下一只很远又把玩家带回垫步图。
      const blocked=list.find(entry=>entry.pick?.problem && entry.k>=now.wildN && entry.k-now.wildN<=FAR && (!next || entry.k<next.k));
      if (blocked && !now.met) {
        endGrind(); target=null;
        return say('已选'+blocked.pick.name+'，'+blocked.pick.problem+'，可临时改选');
      }
      if (target?.k !== next?.k) nextEnterAt = 0;
      target = next;
      grinding = '';
      const left = next ? next.k - now.wildN : null;
      // 另有异色正在打，或就在眼前，不去打扰
      if (now.met && now.met.k !== next?.k) {endGrind();return say('正在打异色' + now.met.name);}
      if (!auto || PCTPlan.settings.far!=='farm' || next && (next.choice.sourceNote || left<=Math.max(FAR,next.choice.startAt||0) || next.choice.hold && left<=NEAR)) endGrind();
      if (next && next.choice.sourceNote) return await steer(next);
      if (next && left <= Math.max(NEAR,next.choice.startAt||0)) {
        const {hold:when} = next.choice;
        if (when && gameTime() < when.from + 1000) return left <= when.left ? await hold(next) : say(clock(when.from) + ' 起才遇得到它，还差 ' + when.left + ' 场时去联盟等');
        if (left <= Math.max(FAR,next.choice.startAt||0) || PCTPlan.settings.far === 'none' || !auto) return await steer(next);
      }
      if (auto && PCTPlan.settings.far === 'farm') return await grind(left);
      say(next ? '还有 ' + left + ' 场，快到时出发' : auto ? '当前这批闪点暂未排到可抓目标，条件变化后再看' : '');
    } finally { busy = false; }
  }

  // 垫步与捕获共用战斗位。只在临近闪点时锁住它，远处仍可被高优先级任务暂停。
  // 轮着抓的只是垫步时顺带的，不为它们一直占着战斗，好让列表里别的任务也有得做。
  // 「什么都抓」在让出战斗时会改写成顺便抓，其实还是轮着抓那一批，不然一让一抢，来回换个不停
  const extra = ({by}) => by === 'turn' || by === 'fallback' && PCTPlan.settings.turn && PCTPlan.settings.fallback === 'any';
  const farming = () => auto && PCTPlan.settings.far === 'farm' && !!PCTLive.now;
  const wantsBattle = () => near() || farming() && PCTPlan.list.some(x => x.choice && !extra(x.choice) && x.k >= PCTLive.now.wildN);
  // 只剩轮着抓的：别的都没得做时才去垫步
  const spare = () => !wantsBattle() && farming() && !!PCTPlan.settings.turn;
  const upcoming = () => PCTLive.now && PCTPlan.list.find(entry=>entry.k>=PCTLive.now.wildN && (entry.choice || entry.pick && entry.k-PCTLive.now.wildN<=FAR));
  const near = () => {
    const now=PCTLive.now, next=upcoming();
    return !!next && (!!next.choice?.sourceNote || next.k-now.wildN<=Math.max(FAR,next.choice?.startAt||0));
  };
  // 手选的那只要等到某个时段，场次也已经停在该停的地方：返回等到几点。
  // 这段时间不打野怪就行，不用占着战斗。到点前两分钟收回来
  const resting = () => {
    const next=upcoming(), when=next?.choice?.hold;
    if (when) heldK=next.k;
    return when && !next.choice.sourceNote && next.k-PCTLive.now.wildN<=when.left && gameTime()<when.from-BACK ? when.from : 0;
  };
  // 刚等到时段的那一只：过了时段就遇不到，别的先让开
  let heldK=0;
  globalThis.PCTAuto = {
    tick, beginEdit,
    get auto() { return auto; },
    // 玩家自己开、自己关的，战斗任务关掉时不替他改回去
    claim(on) { mine = false; declined = listed && !on; },
    set auto(value) { auto = value === true; if (!listed) paused = false; if (!auto) { endGrind(); target = null; note = ''; } },
    get target() { return target; },
    get note() { return note; },
    get history() { return history.list; },
    async clearHistory() {
      await historyReady;
      history={account:PCTLive.now?.account||history.account,list:[],clearedAt:Date.now(),clearedFight:PCTLive.now?.met?.k,others:history.others};
      return saveHistory();
    },
    // 轮询间隔：快到时一秒三次，平时慢一些
    get rest() { return !active() ? 2500 : target && target.k - PCTLive.now.wildN > NEAR && !grinding ? 1500 : 300; },
    isActing:() => !paused && !!globalThis.SpiderRoadEnabled?.() && active(),
    debugLog:() => [
      '[环境] 助手 v' + chrome.runtime.getManifest().version_name + ' · 野怪序号 ' + PCTLive.now?.wildN + ' · 每场约 ' + Math.round(PCTLive.pace / 1000) + ' 秒',
      '[垫步实测] ' + JSON.stringify({route:grinding,stats:PCTLive.grindBook?.stats}),
      '[洛托姆] ' + JSON.stringify(PCTLive.now?.rotom || []),
      '[路线] ' + JSON.stringify({chapter:PCTLive.now?.chapter,reg:PCTLive.now?.reg,selected:target?.choice}),
      '[设置] 全自动 ' + (auto ? '开' : '关') + ' · ' + JSON.stringify(PCTPlan.settings) + ' · 愿望单 ' + PCTPlan.wishes.map(SpiderWish.label).join('、'),
      '[计划] ' + PCTPlan.list.slice(0, 8).map(x => x.k + (x.starf ? '(' + x.starf + ')' : '') + ' ' + (x.choice ? x.choice.name + ' ' + Math.round(x.choice.p * 100) + '% ' + x.choice.by : x.why || '没选')).join('；'),
      ...events
    ]
  };

  // 待命时说清下一只的情况
  const hint = () => {
    const now = PCTLive.now, first = now && PCTPlan.list.find(entry => entry.k >= now.wildN);
    if (!first) return '';
    return '还差 ' + (first.k - now.wildN) + ' 场' + (first.choice ? '，抓' + first.choice.name : first.why ? '，' + first.why : '');
  };

  // 给任务列表用：开启快速垫步后，有捕获目标就申请战斗位
  (globalThis.SpiderTaskHooks ||= {}).road = {
    name:'路闪',
    state() {
      const on = !!globalThis.SpiderRoadEnabled?.() && active(), rest = on && resting(), idle = on && spare(), ready = on && (wantsBattle() || idle);
      return {on, auto:on && auto, urgent:on && near() && !rest, timed:on && !!heldK && upcoming()?.k===heldK, rest:rest || 0, spare:idle, waiting:on && !paused && (!ready || !!rest), off:!globalThis.SpiderRoadEnabled?.(), ready, running:ready && !paused, done:auto && !target && !PCTPlan.hasPicks() && PCTPlan.settings.fallback === 'skip' && !PCTPlan.wishes.length, note:note || hint()};
    },
    // 任务列表开着时先在一旁等：只算闪点，不进图、不刷场次；ready 变成真以后由列表叫它。
    // lit 是玩家在列表里点亮了路闪，没开全自动就先替他开着；只是手选了一只的，不动全自动
    arm(lit) {
      if (!listed) { listed = true; mine = declined = false; }
      if (lit && !auto && !declined) { mine = true; globalThis.SpiderRoadStart?.(); }
      paused = true; target = null; endGrind(); note = '';
    },
    // 列表关了：恢复成开列表之前的样子
    disarm() { if (!listed) return; listed = false; paused = false; if (mine) globalThis.SpiderRoadOff?.(); mine = declined = false; },
    start() { if (!active()) { mine ||= listed; globalThis.SpiderRoadStart?.(); } paused = false; },
    resume() { paused = false; },
    // 已经锁定的闪点抓完才停。停在联盟里等时段的，随时可以让
    pause:() => new Promise(resolve => {
      const check = () => {
        if (near() && active() && !resting()) return void setTimeout(check, 1000);
        paused = true;
        endGrind();
        target = null;
        resolve();
      };
      check();
    })
  };
})();
