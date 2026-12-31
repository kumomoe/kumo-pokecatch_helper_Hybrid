// 孵蛋托管：异色蛋按愿望单安排，可选用普通蛋补齐家族。
(() => {
  'use strict';
  if (globalThis.SpiderEggRequest) return;
  const SETTINGS = 'spiderEggKeepV1', RUN = 'spiderEggKeepRunV1', TRAIN = 'spiderPenTrainV1', TRAINED = 'spiderPenTrainRunV1', NURSE = 'spiderEggNurseV1', NURSED = 'spiderEggNurseRunV1', PICKS = 'spiderTrainPicksV1', STAY = 'spiderEggStayV1', WISH = SpiderWish.KEYS.egg, HOUR = 3600000;
  const DEFAULTS = {on:false, account:null, fill:false, feed:false, keep:5, back:true, hatch:false, speed:false, speedKeep:20};
  // stay：替玩家换进百变怪和亲代时，记下培育屋原来是哪几只、等的是第几颗蛋
  const LOANS='spiderEggParentLoansV1';
  let loans={}, loanAccount='', taking=false;
  let stay = null;
  let settings = {...DEFAULTS}, wishes = [], runs = [], note = '', busy = false, hot = {at:0, list:[]}, done = [], restUntil = 0, hatching = new Map(), sped = 0, laidEggs = 0;
  // 培育屋自动练级：wide 有等阶的异色练完后接着练别的；mine 是它放进去的
  let train = {on:false, account:null, wide:true}, mine = {account:null, uids:[]}, picks = {account:null, uids:[]}, trainNote = '', trainRest = 0, penSeen = '';
  const applyTrain = value => { train = {on:value?.on === true, account:value?.account || null, wide:value?.wide !== false}; if (!train.on) trainNote = ''; trainRest = 0; };
  const saveTrain = patch => { applyTrain({...train, ...patch}); return chrome.storage.local.set({[TRAIN]:train}).catch(() => {}); };
  // 收蛋带上差不多娃娃：nursing 换上去以后、换回来以前，记着培育屋原来是哪几只，中途关了网页也能换回来
  let nurse = {on:false, account:null}, nursing = null, nurseNote = '', nurseRest = 0, nurseCan = false;
  const applyNurse = value => { nurse = {on:value?.on === true, account:value?.account || null}; if (!nurse.on) { nurseNote = ''; nurseCan = false; } nurseRest = 0; };
  const saveNurse = patch => { applyNurse({...nurse, ...patch}); return chrome.storage.local.set({[NURSE]:nurse}).catch(() => {}); };
  const saveNursing = value => { nursing = value; void chrome.storage.local.set({[NURSED]:nursing}).catch(() => {}); };
  const ready = chrome.storage.local.get([SETTINGS, RUN, STAY, WISH, TRAIN, TRAINED, NURSE, NURSED, PICKS, LOANS]).then(saved => {
    loans=saved[LOANS]||{};
    if (saved[SETTINGS]?.account) loanAccount=saved[SETTINGS].account;
    if (Array.isArray(saved[PICKS]?.uids)) picks = saved[PICKS];
    apply(saved[SETTINGS]);
    applyNurse(saved[NURSE]);
    nursing = Array.isArray(saved[NURSED]?.before) ? saved[NURSED] : null;
    applyTrain(saved[TRAIN]);
    if (Array.isArray(saved[TRAINED]?.uids)) mine = saved[TRAINED];
    runs = Array.isArray(saved[RUN]) ? saved[RUN] : [];
    stay = Array.isArray(saved[STAY]?.before) ? saved[STAY] : null;
    wishes = SpiderWish.clean(saved[WISH]);
  }).catch(() => {});
  function apply(value) {
    const next = {...DEFAULTS, ...value};
    settings = {on:next.on === true, account:next.account || null, fill:next.fill===true, feed:next.feed === true, back:next.back !== false, hatch:next.hatch === true, speed:next.speed === true,
      speedKeep:Math.min(9999, Math.max(0, Math.floor(Number(next.speedKeep)) || 0)), keep:Math.min(999, Math.max(0, Math.floor(Number(next.keep)) || 0))};
    if (!settings.on) note = '';
    restUntil = 0;
  }
  const save = patch => { apply({...settings, ...patch}); return chrome.storage.local.set({[SETTINGS]:settings}).catch(() => {}); };
  const saveStay = value => { stay = value; void chrome.storage.local.set({[STAY]:stay}).catch(() => {}); };
  const saveRuns = value => { runs = value; void chrome.storage.local.set({[RUN]:runs}).catch(() => {}); };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[LOANS]) loans=changes[LOANS].newValue||{};
    if (changes[SETTINGS]) apply(changes[SETTINGS].newValue);
    if (changes[TRAIN]) applyTrain(changes[TRAIN].newValue);
    if (changes[NURSE]) applyNurse(changes[NURSE].newValue);
    if (changes[PICKS]) { picks = changes[PICKS].newValue || {account:null, uids:[]}; trainRest = 0; }
    if (changes[WISH]) { wishes = SpiderWish.clean(changes[WISH].newValue); restUntil = 0; }
    if (changes.spiderStopAllTasksAt?.newValue && settings.on) { log('全部停止'); void save({on:false}); }
    if (changes.spiderStopAllTasksAt?.newValue && train.on) void saveTrain({on:false});
    if (changes.spiderStopAllTasksAt?.newValue && nurse.on) void saveNurse({on:false});
  });

  // 事件是同步派发的，当场就有结果
  let seq = 0;
  function call(cmd, args) {
    const rid = 'egg-keep-' + (++seq);
    let reply = null;
    const receive = event => { try { const data = JSON.parse(String(event.detail)); if (data?.rid === rid) reply = data; } catch { /* 别人的消息 */ } };
    document.addEventListener('spider-road-result', receive);
    document.dispatchEvent(new CustomEvent('spider-road-request', {detail:JSON.stringify({...args, cmd, rid})}));
    document.removeEventListener('spider-road-result', receive);
    if (!reply?.ok) throw Error(reply?.text || '请先打开游戏');
    return reply.data;
  }
  function log(text) {
    done = [{at:Date.now(), text}, ...done].slice(0, 60);
    globalThis.SpiderLog?.note?.('egg', '孵蛋托管 ' + text);
  }

  /* ---------- 每颗蛋该怎么办 ---------- */
  // 要闪需要什么：any 谁下都闪，shiny 要异色亲代，后面带 Berry 的还要喂靛莓果
  function levelOf(roll, {plain, parent, berry}) {
    return roll < plain ? 'any' : roll < plain * berry ? 'anyBerry' : roll < parent ? 'shiny' : roll < parent * berry ? 'shinyBerry' : '';
  }
  const tier = row => SpiderWish.TIER_RANK[row.tier] ?? 3;
  function decide(state, wishes, {feed, keep, fill}, hotList) {
    // 孵化器里等着的异色蛋也算有了，不再给同一家族。例外是找「未收集」时，进化后还缺好几种的（伊布），缺几种就能同时等几颗
    const laying = state.mons.filter(x => x.lays), parents = state.parents || [], coming = new Map();
    const expect = fam => coming.set(fam, (coming.get(fam) || 0) + 1);
    for (const egg of state.eggs) { if (egg.shiny) expect(egg.fam); if (egg.twinShiny) expect(egg.fam); }
    const open = (x, wish) => !x.dup && (!coming.has(x.fam) || wish?.need === 'dex' && coming.get(x.fam) < (x.more || 0));
    const grown = (wish, x) => wish.need === 'dex' ? SpiderWish.facesOf(wish, x).filter(face => face !== x) : [];
    let spare = state.berries - keep;
    // 预览也要扣掉前面已经排好的普通蛋。每次实际下蛋后会重新读取游戏库存。
    const planned=new Map();
    const candidates=fill ? parents.filter(p=>!p.borrow && p.fill?.need>0).sort((a,b)=>
      Number(!a.fill.held)-Number(!b.fill.held) || a.fill.need-b.fill.need ||
      Number(b.inPen)-Number(a.inPen) || Number(a.shiny)-Number(b.shiny) || a.id-b.id) : [];
    function fillOrdinary(row,turn) {
      const parent=candidates.find(p=>(planned.get(p.fill.family)||0)<p.fill.need && !state.next[row.index].spikyParents?.includes(p.mon));
      if (!parent) return row;
      const slot=laying.length ? Math.floor(turn*laying.length) : 0, who=laying[slot];
      const out=who || (!state.room && state.mons.find(x=>!x.ditto));
      if (!out && !state.room && !parent.inPen) return row;
      const {family,need,hatch,name,weather}=parent.fill, queued=planned.get(family)||0;
      planned.set(family,queued+1);
      // 轮到的那只下的就是这种蛋，不用动。屋里有两只同种的，不然会来回换位置
      const same=who && who.egg===parent.id && !state.next[row.index].spikyParents?.includes(who.id);
      if (!same && who?.uid!==parent.uid) row.move={uid:parent.uid,name:parent.monName,shiny:parent.shiny,slot,
        out:out?.uid||null,outName:out?.name||'',inPen:parent.inPen};
      return Object.assign(row,{id:hatch,name,ordinary:true,remaining:need-queued,weather,result:'none',parent:parent.uid});
    }
    const hasShiny = wish => parents.some(x => x.shiny && SpiderWish.match(wish, x, hotList));
    return state.next.map(({k, roll, turn, twin}, i) => {
      const offset = Number.isFinite(state.first) ? k - state.first : i;
      let level = levelOf(roll, state.rates);
      // 喂果谁下都闪的，用异色亲代不喂果也会闪。不能喂果，或者愿望单里都有异色亲代了，就改用异色亲代；
      // 能喂果时留给还没有异色亲代的，它们只有这种蛋才下得出
      const shinyFor = wish => parents.some(x => x.shiny && open(x, wish) && SpiderWish.match(wish, x, hotList));
      if (level === 'anyBerry' && roll < state.rates.parent && state.bx <= offset && wishes.some(shinyFor) && (!feed || spare <= 0 || wishes.every(shinyFor))) level = 'shiny';
      const needs = level.startsWith('shiny'), berry = level.endsWith('Berry');
      const eats = berry && state.bx <= offset, row = {k, twin, index:i, level, at:Date.now() + state.left + i * state.each, feed:false, move:null, result:'none', name:''};
      if (!level) return fillOrdinary(row,turn);
      const slot = laying.length ? Math.floor(turn * laying.length) : 0, who = laying[slot];
      row.result = berry ? 'berry' : 'yes';
      // 喂不了果的，这颗本来就闪不了，照常下
      if (eats && (!feed || spare <= 0)) {
        row.why=!feed?'没允许喂靛莓果':'靛莓果不够';
        return roll>=Math.max(state.rates.plain,state.rates.parent) ? fillOrdinary(row,turn) : row;
      }
      // 愿望单空了：手里真有办法让它闪，就先停住，把机会留到玩家加了新愿望
      if (!wishes.length) {
        if (parents.some(x => open(x) && (x.shiny || !needs))) Object.assign(row, {hold:true, why:'愿望单空了，这颗能闪，先停下留给您。往愿望单里加想要的，就接着下'});
        else row.why = needs ? '没有能用的异色亲代' : '';
        return row;
      }
      if (!who && !state.room && !state.mons.some(x => !x.ditto)) { row.why = '培育屋没有空位放亲代'; return row; }
      // 谁下都闪的蛋很少，先留给还没有异色亲代的
      const order = needs ? wishes : [...wishes.filter(x => !hasShiny(x)), ...wishes.filter(hasShiny)];
      for (const wish of order) {
        // 轮到的那只正好合适，就不用动
        const suits = x => who && x.id === who.egg && (who.shiny || !needs);
        const rare = x => Math.min(...SpiderWish.facesOf(wish, x).map(tier));
        const [best] = parents.filter(x => SpiderWish.match(wish, x, hotList) && open(x, wish) && (x.shiny || !needs))
          .sort((x, y) => (coming.get(x.fam) || 0) - (coming.get(y.fam) || 0) || (wish.hot ? hotList.indexOf(x.fam) - hotList.indexOf(y.fam) : rare(x) - rare(y)) || Number(suits(y)) - Number(suits(x)) || Number(!!x.borrow) - Number(!!y.borrow) || Number(y.inPen) - Number(x.inPen) || x.id - y.id);
        if (!best) continue;
        expect(best.fam);
        const extra = best.collected ? grown(wish, best).map(face => face.name) : [];
        if (!suits(best)) row.move = {uid:best.uid, name:best.monName, shiny:best.shiny, slot, out:who?.uid || (!state.room && state.mons.find(x => !x.ditto)?.uid) || null, outName:who?.name || '', inPen:best.inPen, borrow:!!best.borrow};
        return Object.assign(row, {id:best.id, name:best.name, ...extra.length && {grow:extra}, wish:SpiderWish.label(wish), wishKey:wish.key||SpiderWish.keyOf?.(wish), feed:eats && spare-- > 0});
      }
      // 愿望单都不合适：不换亲代，照常下。原来就会闪、又不算重复的，还是值得喂
      if (who && (who.shiny || !needs) && !who.dup) return Object.assign(row, {id:who.egg, name:who.name, feed:eats && spare-- > 0});
      row.why = !who ? '没有会下蛋的亲代' : who.dup && (who.shiny || !needs) ? '这家族的异色已经集齐' : needs ? '轮到的亲代不是异色' : '';
      return row;
    });
  }
  // 排到会下蛋的第 slot 位：把它拿出来，再看插在哪里位置正好
  function placeFor(mons, uid, slot) {
    const mon = mons.find(x => x.uid === uid), rest = mons.filter(x => x !== mon);
    for (let at = 0; at <= rest.length; at++) {
      const order = [...rest.slice(0, at), mon, ...rest.slice(at)];
      if (order.filter(x => x.lays)[slot] === mon) return at;
    }
    return -1;
  }

  function hotList() {
    if (Date.now() - hot.at > 4 * HOUR) { try { hot = {at:Date.now(), list:call('hot')}; } catch { /* 等游戏准备好 */ } }
    return hot.list;
  }
  const wishKey=w=>SpiderWish.keyOf?.(w)||SpiderWish.label(w);
  function resolvedWishes(state) {
    return wishes.map(w=>{
      const egg=state.wishEggs?.[w.id];
      // 整个家族按产蛋结果匹配。单独指定的形态不能偷偷换成别的精灵。
      return egg && w.t==='fam' ? {...w,fam:egg.fam,key:wishKey(w)} : w;
    });
  }
  // 全部亲代都在队里时，不能让普通蛋一直挡住排在后面的闪蛋。
  // 仅借用户愿望单里能产蛋的亲代，单颗归还，不计作兑现愿望。
  function advanceToWish(state,row,targets) {
    if (!row || row.name || row.hold || !targets.length) return;
    const loan=loans[state.account];
    if(loan?.advance && loan.ticket.first===row.k && state.mons.some(m=>m.uid===loan.ticket.uid)){
      Object.assign(row,{id:loan.egg,name:loan.name,ordinary:true,advance:true,
        borrowWish:loan.wish, wishKey:loan.key,result:'none'});
      return;
    }
    if (state.parents.some(p=>!p.borrow) || state.mons.some(m=>m.lays)) return;
    const incubating=new Set(state.eggs.filter(e=>e.shiny||e.twinShiny).map(e=>e.fam));
    for (const wish of targets) {
      const parent=state.parents.find(p=>p.borrow && !p.dup && !incubating.has(p.fam) && SpiderWish.match(wish,p,hotList()));
      if (!parent) continue;
      const out=state.room?null:state.mons.find(m=>!m.ditto);
      if (!state.room && !out) return;
      Object.assign(row,{id:parent.id,name:parent.name,ordinary:true,advance:true,result:'none',
        borrowWish:SpiderWish.label(wish),wishKey:wish.key||wishKey(wish),
        move:{uid:parent.uid,name:parent.monName,shiny:parent.shiny,slot:0,out:out?.uid||null,outName:out?.name||'',inPen:false,borrow:true}});
      break;
    }
  }
  const look = count => {
    const state = call('egg-state', {count,parents:true,fill:settings.fill,wishIds:wishes.map(w=>w.id).filter(Number.isInteger)});
    // 还没有百变怪时，先按它入屋后的情况排愿望。
    const seen = !state.ditto ? {...state, room:true, mons:[]} : state;
    const targets=resolvedWishes(state);
    const plan = decide(seen, targets, settings, hotList()), pace = timeline(state, settings, count, Date.now());
    advanceToWish(seen,plan[0],targets);
    for (const row of plan) row.at = pace.at[row.index] ?? row.at;
    return {state, plan, pace};
  };

  // 喂哪几个：从大到小喂不浪费的，最后不到一个的零头也喂一个最小的，直接下蛋
  function speedPlan(list, left, back) {
    const stock = (list || []).map(x => ({key:x.key, ms:x.minutes * 60000, free:x.have - back})).filter(x => x.free > 0).sort((x, y) => y.ms - x.ms), out = [];
    for (const berry of stock) while (berry.free > 0 && berry.ms <= left) { out.push(berry.key); berry.free--; left -= berry.ms; }
    const last = left > 0 && stock.filter(x => x.free > 0).at(-1);
    if (last) out.push(last.key);
    return out;
  }

  // 接下来每颗蛋什么时候下：会喂加速果就按喂完马上下算，喂完库存改回自然下蛋。
  // 加速果不缩短孵化，孵化器放满了要等最早那颗孵好、打开，才会下下一颗；等的时候下蛋进度照常走
  function timeline(state, {speed, speedKeep}, count, now) {
    const feeds = speed, stock = (state.speed || []).map(x => ({...x})), at = [];
    let time = now, left = state.left, ripe = (state.eggs || []).map(egg => Math.max(now, egg.at || now)), used = 0, fed = 0, waits = false;
    for (let i = 0; i < count; i++) {
      ripe = ripe.filter(x => x > time).sort((x, y) => x - y);
      if (ripe.length >= (state.eggSlots || Infinity)) {
        const open = ripe[ripe.length - state.eggSlots];
        left = Math.max(0, left - (open - time));
        time = open;
        waits = true;
      }
      const eats = feeds ? speedPlan(stock, left, speedKeep) : [];
      for (const key of eats) { const berry = stock.find(x => x.key === key); berry.have--; left -= berry.minutes * 60000; }
      if (eats.length) { used += eats.length; fed = i + 1; }
      time += Math.max(0, left);
      at.push(time);
      ripe.push(time + (state.hatch || state.each));
      left = state.each;
    }
    return {at, feeds:!!feeds, used, fed, waits, count, slots:state.eggSlots};
  }

  /* ---------- 没有百变怪时：换上百变怪和亲代，孵完再把原来吃经验的换回去 ---------- */
  const acting = state => (args, text) => {
    const result = call('egg-do', {account:state.account, first:state.first, ...args});
    log(result.ok ? text : text + '：没成功，' + result.text);
    if (!result.ok) restUntil = Date.now() + 60000;
    return result.ok;
  };
  function ordinaryParent(state) {
    const list = state.parents.filter(parent=>!parent.borrow).sort((a,b) => Number(b.shiny) - Number(a.shiny) || Number(b.inPen) - Number(a.inPen) || tier(a) - tier(b));
    for (const wish of resolvedWishes(state)) {
      const chosen = list.find(x => x.shiny && SpiderWish.match(wish, x, hotList()));
      if (chosen) return chosen;
    }
    return list[0];
  }
  function noFreeParent(state) {
    if (!state.parents.some(p=>p.borrow)) return '没有能下蛋的亲代';
    if (state.eggs.some(e=>(e.shiny||e.twinShiny)&&state.parents.some(p=>p.borrow&&p.fam===e.fam))) return '对应家族已有异色蛋在孵化，暂不重复借用';
    return '没有空闲亲代，等待可用的愿望单亲代';
  }
  function bringIn(state, plan) {
    if (state.full) { note = '孵化器满了，先不换百变怪'; return; }
    const target = plan[0];
    if (state.separateSupport && !state.supportRoom) { note='辅助位已满，无法放入百变怪'; restUntil=Date.now()+15000; return; }
    const [ditto] = state.dittos;
    if (!ditto) { note = '没有可用的百变怪，请检查仓库、队伍、预设和排班'; restUntil = Date.now() + 15000; return; }
    const best = ordinaryParent(state);
    const parent = target.move || best && {...best, name:best.monName};
    if (!parent) { note = noFreeParent(state); restUntil = Date.now() + 15000; return; }
    const before = state.mons.map(x => x.uid), act = acting(state);
    const purpose = target.name || '普通蛋';
    // 位置不够才换下来：先换已经满级、吃不到经验的，再换等级高的
    const free = Math.max(0, state.slots - state.mons.length), need = (parent.inPen ? 0 : 1) + (state.separateSupport ? 0 : 1);
    const out = state.mons.filter(x => x.uid !== parent.uid).sort((x, y) => Number(y.top) - Number(x.top) || y.level - x.level).slice(0, Math.max(0, need - free));
    if (out.length + free < need) { note = '培育屋位置不够放百变怪和亲代'; restUntil = Date.now() + 60000; return; }
    saveStay({account:state.account, before, k:target.k, name:purpose});
    const enter = (uid, name) => { const old = state.separateSupport && uid === ditto ? null : out.shift(); return act(old ? {act:'swap', uid, out:old.uid} : {act:'put', uid}, '为了孵' + purpose + '，放入' + name + (old ? '，' + old.name + '先出来' : '')); };
    if (!enter(ditto, '百变怪')) { saveStay(null); return; }
    // 百变怪入屋后重新读一次，按真正轮到的槽位借亲代。
    return parent.inPen || parent.borrow || enter(parent.uid, (parent.shiny ? '异色' : '') + parent.name);
  }
  function putBack(state) {
    if (state.dittoHeld && !stay.before.some(uid=>state.mons.some(m=>m.ditto && m.uid===uid))) { note='等待百变怪解锁，'+state.dittoHeld; return false; }
    const {before} = stay, act = acting(state), here = new Set(state.mons.map(x => x.uid)), extra = state.mons.filter(x => !before.includes(x.uid));
    const missing = before.filter(uid => !here.has(uid));
    for (const mon of extra) {
      let done = false;
      while (!done && missing.length && !(state.separateSupport && mon.ditto)) done = act({act:'swap', uid:missing.shift(), out:mon.uid}, '孵完了，' + mon.name + '出来，换回原来的');
      if (!done && !act({act:'take', uid:mon.uid}, '孵完了，' + mon.name + '出来')) return false;
    }
    saveRuns(runs.filter(x => x.account !== state.account));
    saveStay(null);
    trainRest = restUntil = 0;
    return true;
  }

  /* 借愿望单亲代：先持久化原位，再请求游戏换入。归还不受「下好后换回原亲代」开关限制。 */
  async function saveLoan(account,value) {
    const next={...loans};
    if (value) next[account]=value; else delete next[account];
    await chrome.storage.local.set({[LOANS]:next});
    loans=next;
  }
  async function returnLoan(entry) {
    const {ticket}=entry;
    const reply=call('egg-parent-loan',{phase:'return',ticket});
    if (!reply.ok) {
      note=reply.error||'等待归还亲代';
      return false;
    }
    await saveLoan(ticket.account,null);
    log(ticket.name+(reply.changed?'已取回，队伍有变动，保留您的调整':'已归还原位'));
    trainRest=restUntil=nurseRest=0;
    return true;
  }
  const stillWanted=entry=>wishes.some(w=>entry.key ? wishKey(w)===entry.key : SpiderWish.label(w)===entry.wish);
  async function borrowForWish(state,next) {
    const {account,first}=state,{uid,out}=next.move;
    loanAccount=account;
    taking=true;
    try {
      const plan=call('egg-parent-loan',{phase:'plan',account,first,uid,out});
      if (!plan.ticket) {
        note=plan.error||'等待借用亲代';
        if (state.ditto && !state.busy && !state.dittoHeld) {
          const ditto=state.mons.find(x=>x.ditto);
          if (ditto) acting(state)({act:'take',uid:ditto.uid},'暂时撤下百变怪，留住愿望单的蛋');
        }
        restUntil=Date.now()+15000;
        return false;
      }
      const entry={ticket:plan.ticket,egg:next.id,name:next.name,wish:next.wish||next.borrowWish,key:next.wishKey,advance:!!next.advance};
      try { await saveLoan(account,entry); }
      catch {
        note='无法保存亲代原位，暂不借用。请检查插件存储空间。';
        restUntil=Date.now()+15000;
        return false;
      }
      if (!settings.on || settings.account!==account || !stillWanted(entry)) {
        await saveLoan(account,null);
        return false;
      }
      const result=call('egg-parent-loan',{phase:'take',ticket:entry.ticket});
      if (!result.ok) {
        if (result.returned!==false) await saveLoan(account,null);
        note=result.error||'借用未完成，稍后重试';
        restUntil=Date.now()+3000;
        return false;
      }
      log('为'+next.name+'临时借用'+entry.ticket.name+'，下蛋后归还');
      return true;
    } finally { taking=false; }
  }
  async function checkLoan() {
    if (!Object.keys(loans).length) return true;
    const state=call('egg-state',{count:0});
    loanAccount=state.account;
    const entry=loans[state.account];
    if (!entry) return true;
    if (state.busy) return false;
    if (!settings.on || state.full || state.server || !state.ditto || state.first!==entry.ticket.first ||
        !state.mons.some(m=>m.uid===entry.ticket.uid) || !stillWanted(entry))
      return returnLoan(entry);
    return true;
  }

  /* ---------- 托管 ---------- */
  async function step() {
    const {state, plan} = look(12), {account, first} = state;
    if (settings.account && settings.account !== account) { log('换了存档，托管已关'); void save({on:false}); return; }
    if (!settings.account) void save({account});
    loanAccount=account;
    if (state.server) { note = '现在由游戏服务器决定蛋闪不闪，没法预测，托管先停着'; return; }
    if (state.busy) { note = state.busy === 'tab' ? '游戏已在别的页面打开，这里先停着' : '游戏正在补算离开期间的进度'; return; }
    for (const [uid, at] of hatching) if (Date.now()-at > 30000 || !state.eggs.some(egg => egg.uid === uid)) hatching.delete(uid);
    // 能带上差不多娃娃时，蛋留给那边开
    const ripe = settings.hatch && !(nurse.on && (nurseCan || loans[account])) && state.eggs.find(egg => egg.ready && !hatching.has(egg.uid));
    if (stay && (stay.account !== account || stay.skip)) saveStay(null);
    const [next] = plan;
    const borrowed=loans[account];
    if (borrowed && (first!==borrowed.ticket.first || !state.ditto || state.full || next?.id!==borrowed.egg ||
        (borrowed.key ? next?.wishKey!==borrowed.key : next?.wish!==borrowed.wish) || next.move && next.move.uid!==borrowed.ticket.uid)) return returnLoan(borrowed);
    // 要留住的那颗：撤下百变怪，免得时间到了自己下掉
    const stop = !!next?.hold;
    if (state.full || stop) {
      note = state.full ? '孵化器已满，空出位置再下蛋' : next.why;
      if (state.dittoHeld) {
        note += '，百变怪暂不能撤下，无法暂停产蛋。' + state.dittoHeld;
        if (stop || !ripe) return;
      } else if (state.ditto) {
        if (stay) return putBack(state);
        const ditto = state.mons.find(x => x.ditto);
        if (ditto) {
          trainRest = 0;
          return acting(state)({act:'take', uid:ditto.uid}, '撤下百变怪，' + note);
        }
      }
    }
    if (ripe) {
      const result = call('egg-do', {account, first, act:'hatch', uid:ripe.uid});
      if (result.ok) { hatching.set(ripe.uid, Date.now()); log('打开了 1 颗孵好的蛋'); }
      return;
    }
    if (state.full || stop) { if (stay) return putBack(state); return; }
    if (!state.ditto) {
      if (next.move?.borrow) {
        const preview=call('egg-parent-loan',{phase:'check',account,first,uid:next.move.uid});
        if (preview.error) { note=preview.error;restUntil=Date.now()+15000;return; }
      }
      return bringIn(state, plan);
    }
    if (!stay) saveStay({account, before:state.mons.filter(x => !x.ditto).map(x => x.uid), k:first, name:next.name || '普通蛋'});
    const act = acting(state);
    let {move} = next;
    if (!next.name) {
      const parent = ordinaryParent(state);
      if (!parent) { note = noFreeParent(state); return; }
      const layers = state.mons.filter(x => x.lays);
      if (!layers.length || parent.shiny && !layers.some(x => x.shiny)) {
        const out = state.room ? null : state.mons.filter(x => !x.ditto).sort((a,b) => b.level-a.level)[0];
        if (!state.room && !out) { note = state.separateSupport ? '普通位不足，无法放入亲代' : '培育屋需要至少两个位置'; return; }
        if (!parent.inPen) return act({act:out ? 'swap' : 'put', uid:parent.uid, out:out?.uid}, '放入亲代' + parent.monName);
      }
      // 普通蛋优先使用愿望单里可用的异色亲代，没有时沿用现有异色。
      const slot = Math.floor(state.next[0].turn * layers.length), who = layers[slot];
      // 轮到的已经是同一种异色就不动，不然屋里有两只一样的会来回换位置
      if (parent.shiny && who && who.uid !== parent.uid && !(who.shiny && who.egg === parent.id) && (!who.shiny || wishes.length)) {
        move = {...parent,name:parent.monName,slot,out:who.uid,outName:who.name};
      }
    }
    if (move) {
      if (move.borrow && (next.wish||next.borrowWish)) return borrowForWish(state,next);
      if (move.inPen) {
        const at = placeFor(state.mons, move.uid, move.slot);
        if (at >= 0) act({act:'order', uid:move.uid, at}, '把' + move.name + '排到下一颗蛋的位置');
      } else if (move.out) {
        if (act({act:'swap', uid:move.uid, out:move.out}, '换上' + (move.shiny ? '异色' : '') + move.name + '，换下' + move.outName)) {
          // 同一个位置连着换几次时，记住最早那只
          const first = runs.find(x => x.uid === move.out);
          const out = first?.out || move.out;
          // 换回来的正好就是最早那只，这个位置已经复原
          saveRuns([...runs.filter(x => x !== first), ...out === move.uid ? [] : [{account, uid:move.uid, k:next.k, out, outName:first?.outName || move.outName}]]);
        }
      } else act({act:'put', uid:move.uid}, '放入' + move.name);
      return Date.now() >= restUntil;
    }
    if (next.feed) return act({act:'feed'}, '喂了 1 个靛莓果');
    // 下一颗用不着它了，才换回原来的
    const inPen = uid => state.mons.some(x => x.uid === uid), ended = next.name ? [] : runs.filter(x => x.account === account && first > x.k);
    // 原来那只正替别的位置下蛋时，先把那个位置换回去，它才空得出来
    const over = ended.find(x => !inPen(x.out)) || ended[0];
    if (over) {
      saveRuns(runs.filter(x => x !== over));
      if (settings.back && inPen(over.uid) && !inPen(over.out) && act({act:'swap', uid:over.out, out:over.uid}, '蛋下好了，换回' + over.outName)) return true;
    }
    // 加速果：算好这颗蛋要几个，一口气喂完。亲代和靛莓果都安排好了才轮到它，蛋一下来就回头重新看，所以不会生错
    if (state.left < 4000) return;
    if (settings.speed) {
      const berries = speedPlan(state.speed, state.left, settings.speedKeep);
      if (berries.length) {
        const {ok, fed, laid} = call('egg-do', {account, first, act:'speed', berries});
        if (!ok) { restUntil = Date.now() + 60000; return; }
        sped += Math.min(state.left / 60000, berries.slice(0, fed).reduce((sum, key) => sum + state.speed.find(x => x.key === key).minutes, 0));
        if (laid) {
          laidEggs++;
          if (borrowed && !await returnLoan(borrowed)) return false;
        }
        note = laid ? '喂了 ' + fed + ' 个加速果，蛋下来了' : '喂了 ' + fed + ' 个加速果';
        return true;
      }
    }
    if (sped) { log('喂加速果' + (laidEggs ? '下了 ' + laidEggs + ' 颗蛋' : '') + '，一共省了 ' + (sped >= 90 ? (sped / 60).toFixed(1).replace('.0', '') + ' 小时' : Math.round(sped) + ' 分钟')); sped = laidEggs = 0; }
    // 没事可做就歇一会儿再看
    restUntil = Date.now() + 15000;
    if (borrowed) {
      note='为'+next.name+'借用'+borrowed.ticket.name+'，下蛋后归还';
      return;
    }
    if (next.ordinary) {
      note='普通蛋补家族 · '+next.name+'，还需 '+next.remaining+' 颗'+(next.weather?'（按孵化时天气决定形态）':'');
      return;
    }
    const soon = plan.find(row => row.name && !row.ordinary);
    note = soon ? (soon.index ? '再过 ' + soon.index + ' 颗，第 ' + (soon.index + 1) + ' 颗是' : '下一颗就是') + '闪光' + soon.name : '后面 12 颗里没有能闪的，先不动亲代';
  }
  /* ---------- 培育屋自动练级 ---------- */
  const ROMAN = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ'], who = x => (x.rank ? (ROMAN[x.rank] || x.rank) + ' 阶' : '') + (x.shiny ? '异色' : '') + x.name + ' ' + x.level + ' 级';
  // 什么都不动，下一颗是不是闪的。是就返回下它的那只；家族异色已经集齐的不算
  function willShine(state) {
    const [egg] = state.next, layers = state.mons.filter(x => x.lays), who = egg && layers[Math.floor(egg.turn * layers.length)], level = egg && levelOf(egg.roll, state.rates);
    return who && level && !who.dup && (who.shiny || !level.startsWith('shiny')) && (state.bx > 0 || !level.endsWith('Berry')) ? who : null;
  }
  function trainStep() {
    if (Date.now() < trainRest) return false;
    trainRest = Date.now() + 30000;
    // 孵蛋托管借用着位置时不插手，等它换回来
    if (stay && !stay.skip) { trainNote = '孵蛋托管正借用位置孵' + stay.name + '，换回来以后再接着练'; return false; }
    const {state:eggs, plan} = look(1);
    if (train.account && train.account !== eggs.account) { trainNote = '换了存档，自动练级已关'; void saveTrain({on:false}); return false; }
    if (!train.account) { void saveTrain({account:eggs.account}); trainRest = Date.now() + 60000; }
    if (eggs.busy) { trainNote = eggs.busy === 'tab' ? '游戏已在别的页面打开，这里先停着' : '游戏正在补算离开期间的进度'; trainRest = Date.now() + 5000; return false; }
    // 换了里面的精灵，下一颗蛋就会变成别的，所以要闪的那颗先等它下来
    if (settings.on && !eggs.full && !plan[0]?.hold && (eggs.ditto || eggs.dittos.length && eggs.parents.length)) {
      trainNote = '孵蛋优先，孵化器满后继续练级'; trainRest = Date.now() + 3000; return false;
    }
    // 没开托管时没人会来换亲代，只看屋里轮到的那只自己下出来闪不闪
    const bright = !eggs.full && eggs.ditto && willShine(eggs);
    if (bright) { trainNote = '下一颗是闪光蛋（' + bright.name + '下的），等它下来再换'; trainRest = Date.now() + 15000; return false; }
    if (mine.account !== eggs.account) mine = {account:eggs.account, uids:[]};
    const reply = call('pen-train', {account:eggs.account, wide:train.wide, picks:picks.account === eggs.account ? picks.uids : [], mine:mine.uids, guard:runs.filter(x => x.account === eggs.account).flatMap(x => [x.uid, x.out]), apply:true}), {next, working = [], best, stuck = [], dull = []} = reply;
    if (next) {
      const text = next.by ? '放入' + next.by + '，替' + who(next) + '练级' : '放入' + who(next);
      globalThis.SpiderLog?.note?.('egg', '自动练级 ' + text + (next.out ? '，换下' + next.out : '') + (reply.done ? '' : '：没成功，' + reply.error));
      if (reply.done) {
        done = [{at:Date.now(), text:text + (next.out ? '，换下' + next.out : '')}, ...done].slice(0, 60);
        mine = {account:eggs.account, uids:[...mine.uids, next.enter].slice(-20)};
        void chrome.storage.local.set({[TRAINED]:mine}).catch(() => {});
        trainRest = 0;
        return true;
      }
      trainNote = '没换成：' + reply.error;
      return false;
    }
    trainNote = (working.length ? '正在练：' + working.map(x => who(x) + (x.by ? '（' + x.by + '替它）' : '')).join('、') : train.wide ? '没有还能练的了' : '有等阶的异色都练满了') + (best ? '。还有 ' + best + ' 只排着' : '') +
      (stuck.length ? '。' + stuck.slice(0, 3).join('、') + (stuck.length > 3 ? '等 ' + stuck.length + ' 只' : '') + '在队伍或保留名单里，又没有同家族的能替它，先不动' : '') +
      (dull.length ? '。' + dull.slice(0, 2).map(x => '异色' + x.name + '在' + x.why).join('、') + '，先放普通的' : '') + '。';
    return false;
  }

  /* ---------- 收蛋带上差不多娃娃 ---------- */
  const kindName = kind => kind.shiny ? '异色' : '普通', progress = kinds => kinds.map(kind => kindName(kind) + (kind.got ? '已拿到' : ' ' + kind.n + ' / ' + kind.need)).join('，');
  const note2 = text => { done = [{at:Date.now(), text}, ...done].slice(0, 60); globalThis.SpiderLog?.note?.('egg', '收蛋带差不多娃娃 ' + text); };
  // 返回 true 表示正做到一半，别的先别动培育屋
  async function nurseStep() {
    if (!nursing) {
      if (!nurse.on || Date.now() < nurseRest) return false;
      nurseRest = Date.now() + 5000;
      const state = call('nurse-state', {});
      if (nurse.account && nurse.account !== state.account) { void saveNurse({on:false}); return false; }
      if (!nurse.account) void saveNurse({account:state.account});
      nurseCan = false;
      if (state.busy) { nurseNote = state.busy === 'tab' ? '游戏已在别的页面打开，这里先停着' : '游戏正在补算离开期间的进度'; return false; }
      if (!state.open) { nurseNote = '通关卡洛斯以后，差不多娃娃才会计数'; return false; }
      const need = state.kinds.filter(kind => !kind.got);
      if (!need.length) { note2('普通和异色的差不多娃娃进化石都拿到了，已关'); void saveNurse({on:false}); return false; }
      const lack = need.filter(kind => !kind.uid && !kind.inside);
      const why = lack.map(kind => kindName(kind) + '的' + (kind.held ? '在队伍或保留名单里' : '仓库里没有')).join('，');
      nurseNote = progress(state.kinds) + '。' + (lack.length ? '差不多娃娃：' + why + (lack.length === need.length ? '，没法带上。' : '，先只带另一只。') : '等下一颗蛋孵好。');
      nurseCan = lack.length < need.length;
      if (!nurseCan || !state.ripe.length) return false;
      // 先记下原来是哪几只再动手，中途断了也换得回来
      saveNursing({account:state.account, before:state.order, kinds:state.kinds, at:Date.now()});
      const reply = call('nurse-in', {account:state.account});
      if (!reply.ok) { saveNursing(null); nurseNote = '没换上：' + reply.text; nurseRest = Date.now() + 60000; return false; }
      return true;
    }
    const state = call('nurse-state', {});
    if (state.account !== nursing.account) { saveNursing(null); return false; }
    if (state.busy) return true;
    // 一颗颗打开；网络不通时最多等 20 秒，先换回来
    if (nurse.on && state.ripe.length && Date.now() - nursing.at < 20000) {
      const [uid] = state.ripe;
      call('egg-do', {account:state.account, act:'hatch', uid});
      for (let i = 0; i < 20 && call('nurse-state', {}).ripe.includes(uid); i++) await new Promise(resolve => setTimeout(resolve, 100));
      return true;
    }
    const reply = call('nurse-back', nursing), up = reply.kinds?.map((kind, i) => [kind, kind.got && !nursing.kinds[i].got ? '拿到了进化石' : kind.n > nursing.kinds[i].n ? '+' + (kind.n - nursing.kinds[i].n) : '']).filter(([, text]) => text) || [];
    note2((up.length ? '收了蛋，进度 ' + up.map(([kind, text]) => kindName(kind) + ' ' + text).join('，') : '这次没涨进度') + (reply.ok ? '，已换回原来的' : '；没全换回来，' + reply.text));
    if (reply.kinds) nurseNote = progress(reply.kinds) + '。等下一颗蛋孵好。';
    saveNursing(null);
    trainRest = restUntil = 0;
    return false;
  }

  async function tick() {
    // 关掉托管时，要是还占着原来吃经验的位置，先换回去
    let keeps = (settings.on || stay && !stay.skip) && Date.now() >= restUntil;
    // 里面有谁练满了、玩家动过培育屋，不等下一轮，马上看
    if (train.on && !busy && !document.hidden && Date.now() < trainRest) try { const now = call('pen-sign', {}); if (now !== penSeen) { penSeen = now; trainRest = 0; } } catch { /* 等游戏准备好 */ }
    const trains = train.on && Date.now() >= trainRest, nurses = nursing || nurse.on && Date.now() >= nurseRest;
    const hasLoan=Object.keys(loans).length>0;
    if (busy || !hasLoan && (document.hidden || !keeps && !trains && !nurses)) return;
    busy = true;
    try {
      await ready;
      if (!await checkLoan() || document.hidden) return;
      keeps=(settings.on || stay && !stay.skip) && Date.now()>=restUntil;
      try { for (let i = 0; i < 30 && !loans[loanAccount] && await nurseStep(); i++) await new Promise(resolve => setTimeout(resolve, 60)); } catch (error) { nurseNote = error.message; }
      if (nursing) return;
      if (keeps && !settings.on && stay && !stay.skip) {
        const {state} = look(1);
        if (state.account === stay.account && !state.busy) { putBack(state); }
      }
      // 做成一步就接着做下一步，不等下一轮；中间让页面喘口气
      for (let i = 0; i < 40 && keeps && settings.on && await step(); i++) await new Promise(resolve => setTimeout(resolve, 80));
      if (loans[loanAccount]) return;
      try { for (let i = 0; i < 8 && train.on && trainStep(); i++) await new Promise(resolve => setTimeout(resolve, 80)); } catch (error) { trainNote = error.message; }
    }
    catch (error) { note = error.message; }
    finally { busy = false; }
  }
  setInterval(() => void tick(), 3000);

  /* ---------- 出闪记录 ---------- */
  // 手里从蛋里孵出来的异色，游戏自己就记着；这里另存一份，之后交换掉或放生了也还在记录里
  const GOT = 'spiderEggGotV1';
  let got = {account:null, clearedAt:0, list:[]}, gotAt = 0;
  const gotReady = chrome.storage.local.get(GOT).then(saved => { if (Array.isArray(saved[GOT]?.list)) got = saved[GOT]; }).catch(() => {});
  const saveGot = () => chrome.storage.local.set({[GOT]:got}).catch(() => {});
  async function syncGot() {
    await gotReady;
    const {account, list} = call('egg-got'), old = got.account === account ? got : {account, clearedAt:0, list:[]};
    const rows = new Map(old.list.map(row => [row.uid, row]));
    for (const row of list) if (row.at > old.clearedAt) rows.set(row.uid, row);
    const next = {...old, list:[...rows.values()].sort((a, b) => b.at - a.at).slice(0, 80)};
    if (JSON.stringify(next) === JSON.stringify(got)) return;
    got = next;
    void saveGot();
  }
  function keepGot(gap) {
    if (Date.now() - gotAt < gap) return;
    gotAt = Date.now();
    void syncGot().catch(() => {});
  }
  setInterval(() => { if (!document.hidden) keepGot(60000); }, 20000);

  /* ---------- 面板要的数据 ---------- */
  function read() {
    let view = {};
    keepGot(3000);
    try {
      const {state, plan, pace} = look(24);
      const open=new Set(state.parents.filter(p=>!p.dup).map(p=>p.fam));
      const shiny=state.parents.filter(p=>p.shiny && !p.dup);
      view = {plan, pace:{...pace, at:undefined}, state:{...state, parents:undefined, next:undefined},
        shinyParents:shiny.map(p=>p.fam),borrowable:shiny.filter(p=>p.borrow).map(p=>p.fam),
        have:state.parents.map(p=>p.fam),full:state.parents.filter(p=>p.dup&&!open.has(p.fam)).map(p=>p.fam),taken:state.taken || {}};
    } catch (error) { view = {error:error.message}; }
    return {settings, note, train:{...train, note:trainNote}, nurse:{...nurse, note:nurseNote}, log:done.slice(0, 12), got:got.list.slice(0, 40), hot:hotList(), ...view};
  }
  function handle(request) {
    if (request.type === 'mega-egg-dock') return globalThis.SpiderEggDock?.() || {html:''};
    if (request.type === 'mega-egg-read') return read();
    if (request.type === 'mega-egg-got-clear') { got = {...got, clearedAt:Date.now(), list:[]}; return saveGot().then(() => ({ok:true})); }
    if (request.type === 'mega-egg-catalog') return {list:call('catalog')};
    if (request.type === 'mega-egg-market') return {at:Date.now(), tiers:call('market', {only:'egg'})};
    if (request.type === 'mega-egg-action') {
      const {account, ...patch} = request.patch || {};
      return save(patch.on ? {...patch, account:null} : patch).then(() => ({ok:true}));
    }
    if (request.type === 'mega-egg-nurse-action') return saveNurse({on:request.patch?.on === true, account:null}).then(() => tick()).then(() => ({ok:true}));
    if (request.type === 'mega-egg-train-action') {
      const {on, wide} = request.patch || {};
      return saveTrain({...typeof wide === 'boolean' ? {wide} : {}, ...typeof on === 'boolean' ? {on, account:null} : {}}).then(() => tick()).then(() => ({ok:true}));
    }
    return {error:'未知操作'};
  }
  globalThis.SpiderEggRequest = request => { try { return handle(request); } catch (error) { return {error:error.message}; } };
  // 总览的「后台任务」用
  (globalThis.SpiderTaskHooks ||= {}).nurse = {
    name:'收蛋带上差不多娃娃', background:true,
    state:() => ({on:nurse.on, note:nurse.on ? nurseNote || '正在看培育屋' : '蛋孵好时换上差不多娃娃再打开，攒它的进化石'}),
    set:on => saveNurse({on, account:null}).then(() => '')
  };
  globalThis.SpiderTaskHooks.train = {
    name:'培育屋自动练级', background:true,
    state:() => ({on:train.on, note:train.on ? trainNote || '正在看培育屋' : '练满的自动换下来，先练有等阶的异色'}),
    set:on => saveTrain({on, account:null}).then(() => '')
  };
  globalThis.SpiderTaskHooks.egg = {
    name:'孵蛋托管', background:true,
    state:() => ({on:settings.on, note:settings.on ? note || '正在看下一颗蛋' : '只在会闪的蛋之前换亲代，让它落到愿望单上'}),
    set:on => save(on ? {on, account:null} : {on}).then(() => ''),
  };
  // 日志用：哪些家族有异色亲代，哪些有异色却用不上、为什么
  function parentsLog() {
    try {
      const {parents, taken} = call('egg-state', {count:0, parents:true});
      return {shiny:parents.filter(x => x.shiny).map(x => x.fam + ':' + x.monName + (x.dup ? '(已集齐)' : x.borrow ? '(可临时借用)' : '')), cannot:Object.entries(taken || {}).map(([fam, x]) => fam + ':' + x.name + x.text)};
    } catch (error) { return {error:error.message}; }
  }
  globalThis.SpiderEggKeeper = {borrowing:()=>taking||!!loans[loanAccount],decide, levelOf, placeFor, timeline, tick, parentsLog, training:() => ({...train, note:trainNote}), get note() { return note; }, get log() { return done; }};
})();
