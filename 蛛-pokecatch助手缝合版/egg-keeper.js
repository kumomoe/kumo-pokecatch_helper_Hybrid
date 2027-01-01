// 孵蛋托管：异色蛋按愿望单安排，可选用普通蛋补齐家族。
(() => {
  'use strict';
  if (globalThis.SpiderEggRequest) return;
  const SETTINGS = 'spiderEggKeepV1', RUN = 'spiderEggKeepRunV1', TRAIN = 'spiderPenTrainV1', TRAINED = 'spiderPenTrainRunV1', PICKS = 'spiderTrainPicksV1', STAY = 'spiderEggStayV1', WISH = SpiderWish.KEYS.egg, HOUR = 3600000;
  // wish：每天自动许愿。辅助位放谁由玩家自己定，这里不动；只有打开 boost，才为愿望单要的那颗临时换上闪百和比克提尼，到点换回
  const DEFAULTS = {on:false, account:null, fill:false, feed:false, keep:5, speed:false, speedKeep:20, wish:false, raise:true, boost:false};
  // stay：为了留住会闪的蛋，先请出来的那几只，留完了放回去
  const LOANS='spiderEggParentLoansV1', BOOST='spiderEggBoostRunV1', NURSE='spiderEggNurseV1', NURSED='spiderEggNurseRunV1', BACK='spiderEggTeamBackV1';
  // boosts：按存档记着辅助位上原来是谁，换回来以前一直留着。skip：玩家说不等了的那一颗
  let boosts={}, boostWait=null, boostFail='', boostRest=0, skip='', heldSent='';
  // 收蛋带上差不多娃娃：nursing 是换上去以后、换回来以前，记着寄放位原来是哪几只
  let nurse={on:false, account:null}, nursing=null, nurseNote='', nurseRest=0, nurseCan=false;
  const applyNurse=value=>{nurse={on:value?.on===true, account:value?.account||null}; if(!nurse.on){nurseNote='';nurseCan=false;} nurseRest=0;};
  const saveNurse=patch=>{applyNurse({...nurse,...patch});return chrome.storage.local.set({[NURSE]:nurse}).catch(()=>{});};
  const saveNursing=async value=>{await chrome.storage.local.set({[NURSED]:value});nursing=value;};
  // away：人在另一边，那只得回去才能还。back：借着队员时刷石也换了队，收工后要替它换回的队伍
  let loans={}, loanAccount='', taking=false, away='', back=null;
  let stay = null, stayRest = 0, kinds = null, wishNote = '', wishRest = 0, wished = [];
  let settings = {...DEFAULTS}, wishes = [], runs = [], note = '', busy = false, hot = {at:0, list:[]}, done = [], restUntil = 0, hatching = new Map(), sped = 0, laidEggs = 0;
  // 培育屋自动练级：wide 有等阶的异色练完后接着练别的；mine 是它放进去的
  let train = {on:false, account:null, wide:true, more:false}, mine = {account:null, uids:[]}, picks = {account:null, uids:[]}, trainNote = '', trainRest = 0, penSeen = '';
  const applyTrain = value => { train = {on:value?.on === true, account:value?.account || null, wide:value?.wide !== false, more:value?.more === true}; if (!train.on) trainNote = ''; trainRest = 0; };
  const saveTrain = patch => { applyTrain({...train, ...patch}); return chrome.storage.local.set({[TRAIN]:train}).catch(() => {}); };
  const ready = chrome.storage.local.get([SETTINGS, RUN, STAY, WISH, TRAIN, TRAINED, PICKS, LOANS, BOOST, NURSE, NURSED, BACK]).then(saved => {
    if (Array.isArray(saved[BACK]?.team)) back=saved[BACK];
    loans=saved[LOANS]||{};
    boosts=saved[BOOST]||{};
    applyNurse(saved[NURSE]);
    nursing=Array.isArray(saved[NURSED]?.before) ? saved[NURSED] : null;
    if (saved[SETTINGS]?.account) loanAccount=saved[SETTINGS].account;
    if (Array.isArray(saved[PICKS]?.uids)) picks = saved[PICKS];
    apply(saved[SETTINGS]);
    applyTrain(saved[TRAIN]);
    if (Array.isArray(saved[TRAINED]?.uids)) mine = saved[TRAINED];
    runs = Array.isArray(saved[RUN]) ? saved[RUN] : [];
    stay = Array.isArray(saved[STAY]?.uids) ? saved[STAY] : null;
    // 1.0.17 留下的「原来在里面的几只」：现在不用了，清掉
    if (saved[STAY] && !stay) void chrome.storage.local.remove(STAY).catch(() => {});
    if (!settings.on && runs.length) saveRuns([]);
    wishes = SpiderWish.clean(saved[WISH]);
  }).catch(() => {});
  function apply(value) {
    const next = {...DEFAULTS, ...value}, was = settings.on;
    settings = {on:next.on === true, account:next.account || null, fill:next.fill===true, feed:next.feed === true, speed:next.speed === true,
      speedKeep:Math.min(9999, Math.max(0, Math.floor(Number(next.speedKeep)) || 0)), keep:Math.min(999, Math.max(0, Math.floor(Number(next.keep)) || 0)), wish:next.wish === true, raise:next.raise !== false, boost:next.boost === true};
    if (!settings.on) note = '';
    if (!settings.on || !settings.boost) boostWait = null;
    boostRest = 0;
    // 关了就不再惦记换回哪只，免得隔几天打开时突然换
    if (was && !settings.on && runs.length) saveRuns([]);
    restUntil = wishRest = 0;
  }
  const save = patch => { apply({...settings, ...patch}); return chrome.storage.local.set({[SETTINGS]:settings}).catch(() => {}); };
  const saveStay = value => { stay = value; stayRest = 0; void chrome.storage.local.set({[STAY]:stay}).catch(() => {}); };
  const saveRuns = value => { runs = value; void chrome.storage.local.set({[RUN]:runs}).catch(() => {}); };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[LOANS]) loans=changes[LOANS].newValue||{};
    if (changes[BOOST]) boosts=changes[BOOST].newValue||{};
    if (changes[NURSE]) applyNurse(changes[NURSE].newValue);
    if (changes[SETTINGS]) apply(changes[SETTINGS].newValue);
    if (changes[TRAIN]) applyTrain(changes[TRAIN].newValue);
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
    globalThis.SpiderLog?.note?.(/^许愿/.test(text) ? 'eggs' : 'pen', text);
  }

  /* ---------- 每颗蛋该怎么办 ---------- */
  // 要闪需要什么：any 谁下都闪，shiny 要异色亲代，后面带 Berry 的还要喂靛莓果
  function levelOf(roll, {plain, parent, berry}) {
    return roll < plain ? 'any' : roll < plain * berry ? 'anyBerry' : roll < parent ? 'shiny' : roll < parent * berry ? 'shinyBerry' : '';
  }
  // 双胞胎是同一个亲代下的两只，随便哪只闪都算。第二只要喂果的话得喂两个
  function easiest(row, rates) {
    const own = {level:levelOf(row.roll, rates), roll:row.roll, eat:1}, twin = row.twin && {level:levelOf(row.twin.roll, rates), roll:row.twin.roll, eat:2, twin:true};
    // 先看要喂几个，一样多的选谁下都闪的那颗
    const cost = x => !x?.level ? 9 : (x.level.endsWith('Berry') ? x.eat : 0) + (x.level.startsWith('shiny') ? .5 : 0);
    return cost(twin) < cost(own) ? twin : own;
  }
  const tier = row => SpiderWish.TIER_RANK[row.tier] ?? 3;
  function decide(state, wishes, {feed, keep, fill}, hotList) {
    // 孵化器里等着的异色蛋也算有了，不再给同一家族。例外是找「未收集」「盒子里没有的闪」时，还缺好几种的（伊布），缺几种就能同时等几颗
    const laying = state.mons.filter(x => x.lays), parents = state.parents || [], coming = new Map();
    const expect = fam => coming.set(fam, (coming.get(fam) || 0) + 1);
    for (const egg of state.eggs) for (const one of [egg, egg.two]) if (one?.shiny) expect(egg.fam);
    const open = (x, wish) => !x.dup && (!coming.has(x.fam) || coming.get(x.fam) < ({dex:x.more, box:x.boxGain}[wish?.need] || 0));
    // 指名要的：每个愿望都有一颗会闪的在孵了，就从头再轮，直到这一家放满为止，不让给别的
    const again = (x, wish) => wish.t !== 'rule' && !x.dup && (coming.get(x.fam) || 0) < (x.room || 0);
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
    return state.next.map((egg, i) => {
      const both = egg.twin ? [egg, egg.twin] : [egg], shines = (one, x) => { const need = levelOf(one.roll, state.rates); return one.roll === best0.roll || !!need && !need.endsWith('Berry') && (x.shiny || !need.startsWith('shiny')); };
      const {k, turn} = egg, best0 = easiest(egg, state.rates), {roll} = best0, before = state.bx - (k - state.next[0].k), short = Math.max(0, best0.eat - Math.max(0, before));
      let level = best0.level;
      // 喂果谁下都闪的，用异色亲代不喂果也会闪。不能喂果，或者愿望单里都有异色亲代了，就改用异色亲代；
      // 能喂果时留给还没有异色亲代的，它们只有这种蛋才下得出
      const shinyFor = wish => parents.some(x => x.shiny && (open(x, wish) || again(x, wish)) && SpiderWish.match(wish, x, hotList));
      if (level === 'anyBerry' && roll < state.rates.parent && short && (wishes.length ? wishes.some(shinyFor) && (!feed || spare < short || wishes.every(shinyFor)) : (!feed || spare < short) && parents.some(x => x.shiny && open(x)))) level = 'shiny';
      const needs = level.startsWith('shiny'), berry = level.endsWith('Berry');
      const eats = berry && short > 0, row = {k, index:i, level, twin:!!egg.twin, second:!!best0.twin, at:Date.now() + state.left + i * state.each, feed:false, move:null, result:'none', name:''};
      if (!level) return fillOrdinary(row,turn);
      const slot = laying.length ? Math.floor(turn * laying.length) : 0, who = laying[slot], use = () => { spare -= short; return true; };
      row.result = berry ? 'berry' : 'yes';
      // 喂不了果的，这颗本来就闪不了，照常下
      if (eats && (!feed || spare < short)) {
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
      for (const [wish, fits] of [open, again].flatMap(fits => order.map(wish => [wish, fits]))) {
        // 轮到的那只正好合适，就不用动
        const suits = x => who && x.id === who.egg && (who.shiny || !needs);
        const rare = x => Math.min(...SpiderWish.facesOf(wish, x).map(tier));
        const [best] = parents.filter(x => SpiderWish.match(wish, x, hotList) && fits(x, wish) && (x.shiny || !needs))
          .sort((x, y) => (coming.get(x.fam) || 0) - (coming.get(y.fam) || 0) || (wish.hot ? hotList.indexOf(x.fam) - hotList.indexOf(y.fam) : rare(x) - rare(y)) || Number(suits(y)) - Number(suits(x)) || Number(!!x.borrow) - Number(!!y.borrow) || Number(y.inPen) - Number(x.inPen) || x.id - y.id);
        if (!best) continue;
        // 双胞胎两只都闪的，一次就来了两只
        for (const one of both) if (shines(one, best)) expect(best.fam);
        const extra = best.collected ? grown(wish, best).map(face => face.name) : [];
        if (!suits(best)) row.move = {uid:best.uid, name:best.monName, shiny:best.shiny, slot, out:who?.uid || (!state.room && state.mons.find(x => !x.ditto)?.uid) || null, outName:who?.name || '', inPen:best.inPen, borrow:!!best.borrow};
        return Object.assign(row, {id:best.id, name:best.name, ...extra.length && {grow:extra}, wish:SpiderWish.label(wish), wishKey:wish.key||SpiderWish.keyOf?.(wish), feed:eats && use()});
      }
      // 愿望单都不合适：不换亲代，照常下。原来就会闪、又不算重复的，还是值得喂
      if (who && (who.shiny || !needs) && !who.dup) return Object.assign(row, {id:who.egg, name:who.name, feed:eats && use()});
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
  // 每一家有几颗会闪的在孵，双胞胎算两只
  const nestOf=state=>{const nest=new Map();for (const egg of state.eggs) for (const one of [egg,egg.two]) if (one?.shiny) nest.set(egg.fam,(nest.get(egg.fam)||0)+1);return nest;};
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
    const nest=nestOf(state);
    for (const wish of targets) {
      const parent=state.parents.find(p=>p.borrow && !p.dup && (nest.get(p.fam)||0)<(wish.need==='box' ? p.boxGain : p.room||1) && SpiderWish.match(wish,p,hotList()));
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
    const targets=resolvedWishes(state);
    const plan = decide(state, targets, settings, hotList()), pace = timeline(state, settings, count, Date.now());
    advanceToWish(state,plan[0],targets);
    for (const row of plan) row.at = pace.at[row.index] ?? row.at;
    return {state, plan, pace, targets};
  };

  // 喂哪几个，和真喂的时候一个算法：有热带龙的加成时先喂大的，没有时先用便宜的，最后不到一个的零头喂一个最小的。
  // juice 是攒着的加成次数：还差得比这一个果多时才用得上，一次用掉一份
  function speedPlan(list, left, back, juice = {left:0, value:0}) {
    const stock = (list || []).map(x => ({key:x.key, ms:x.minutes * 60000, free:x.have - back})).sort((x, y) => x.ms - y.ms), out = [];
    while (left > 0 && out.length < 200) {
      const has = stock.filter(x => x.free > 0), boost = juice.left >= 1 ? 1 + juice.value : 1, fits = has.filter(x => x.ms * boost <= left);
      const berry = fits.length ? boost > 1 ? fits.at(-1) : fits[0] : has[0];
      if (!berry) break;
      const used = juice.left >= 1 && left > berry.ms, gain = Math.min(left, berry.ms * (used ? 1 + juice.value : 1));
      if (used) juice.left--;
      berry.free--; left -= gain;
      out.push({key:berry.key, gain});
    }
    return out;
  }

  // 接下来每颗蛋什么时候下：会喂加速果就按喂完马上下算，喂完库存改回自然下蛋。
  // 加速果不缩短孵化，孵化器放满了要等最早那颗孵好、打开，才会下下一颗；等的时候下蛋进度照常走
  function timeline(state, {speed, speedKeep}, count, now) {
    const feeds = speed, stock = (state.speed || []).map(x => ({...x})), at = [], juice = {left:0, value:0, max:0, every:Infinity, ...state.juice};
    // 热带龙在辅助位上时，加成边走边攒
    const wait = ms => { juice.left = Math.max(juice.left, Math.min(juice.max, juice.left + ms / juice.every)); time += ms; };
    let time = now, left = state.left, ripe = (state.eggs || []).map(egg => Math.max(now, egg.at || now)), used = 0, fed = 0, waits = false;
    for (let i = 0; i < count; i++) {
      ripe = ripe.filter(x => x > time).sort((x, y) => x - y);
      if (ripe.length >= (state.eggSlots || Infinity)) {
        const open = ripe[ripe.length - state.eggSlots];
        left = Math.max(0, left - (open - time));
        wait(open - time);
        waits = true;
      }
      const eats = feeds ? speedPlan(stock, left, speedKeep, juice) : [];
      for (const {key, gain} of eats) { stock.find(x => x.key === key).have--; left -= gain; }
      if (eats.length) { used += eats.length; fed = i + 1; }
      wait(Math.max(0, left));
      at.push(time);
      ripe.push(time + (state.hatch || state.each));
      left = state.each;
    }
    return {at, feeds:!!feeds, used, fed, waits, count, slots:state.eggSlots};
  }

  /* ---------- 动手 ---------- */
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
    const nest=nestOf(state);
    if (state.parents.some(p=>p.borrow&&nest.has(p.fam)&&nest.get(p.fam)>=(p.room||1))) return '要的那一家，会闪的蛋已经够放满了，先不借亲代';
    return '没有空闲亲代，等待可用的愿望单亲代';
  }

  const span = ms => { const min = Math.ceil(ms / 60000), hours = Math.floor(min / 60); return hours ? hours + ' 小时' + (min % 60 ? ' ' + min % 60 + ' 分' : '') : min + ' 分钟'; };
  // 没有百变怪在下蛋：放一只到它自己的位置，普通的就行
  function layStep(state) {
    const [pal] = state.dittos;
    return !state.ditto && !!pal && acting(state)({act:'lay', uid:pal.uid}, (pal.shiny ? '异色' : '') + '百变怪放到它的位置');
  }
  const GIFTS = {'berry-sitrus':'文柚果', 'golden-razz-berry':'金色蔓莓果', 'exp-candy-big':'经验糖果', money:'金钱', 'rare-candy':'神奇糖果', geode:'晶洞', hatch:'全部孵好', 'belue-berry':'靛莓果', 'starf-berry':'星桃果', levels:'升级', egg:'必闪蛋'};
  const liftText = reply => reply.lifted?.length ? '。先换上' + reply.lifted.map(x => (x.shiny ? '异色' : '') + x.name + ' ' + x.from + '→' + x.level + ' 级').join('、') + (reply.error ? '；没能全部换回：' + reply.error : '，已经换回原来的') : '';
  // 有基拉祈就一天许一次，不用放进培育屋
  function wishStep() {
    if (!settings.wish) return false;
    const info = call('wish-state', {count:1});
    wishNote = info.star ? '' : '手里没有基拉祈';
    wishRest = Date.now() + Math.min(600000, Math.max(60000, info.left || 0));
    if (info.left !== 0) return false;
    const reply = call('wish-make', {account:info.account, made:info.made, raise:settings.raise});
    if (!reply.ok) { wishNote = reply.text; return false; }
    const {key, n, name} = reply.gift;
    wished = [{at:Date.now(), key, n, name}, ...wished].slice(0, 10);
    log('许愿得到' + (GIFTS[key] || key) + (name ? '：异色' + name : n > 1 ? ' ×' + n : '') + liftText(reply));
    return true;
  }
  /* 会闪的蛋要先留着：百变怪从它的位置拿下来就停了。放在辅助位上的异色百变怪也能让大家下蛋，又动不了，就把会下蛋的请出来 */
  function pause(state, why) {
    const act = acting(state), mon = state.mons.find(x => x.lays);
    if (!mon) return false;
    const kept = stay?.account === state.account ? stay : {account:state.account, uids:[]};
    if (state.layer && !state.aides.some(x => x.ditto)) { saveStay({...kept, lay:state.layer.uid, at:Date.now()}); return act({act:'take', uid:state.layer.uid}, '撤下百变怪，' + why); }
    saveStay({...kept, uids:[...kept.uids.filter(uid => uid !== mon.uid), mon.uid], at:Date.now()});
    return act({act:'take', uid:mon.uid}, mon.name + '先出来，' + why);
  }
  // 留完了，把请出来的放回去。放成功了才划掉；换了存档、没有空位的先记着，半天还放不回去就算了。
  // lay：撤下的百变怪。托管开着时由它自己补上，关了才在这里放回去，不然从此不下蛋
  function unpark(state) {
    if (!stay || Date.now() < stayRest) return false;
    if (stay.account !== state.account) { stayRest = Date.now() + 60000; return false; }
    const {uids:[uid, ...rest], lay} = stay, drop = next => saveStay(next.uids.length || next.lay ? next : null);
    if (Date.now() - (stay.at || 0) > 12 * HOUR) { saveStay(null); return false; }
    if (lay && (state.ditto || state.layer || settings.on)) { drop({...stay, lay:''}); return true; }
    if (lay) {
      if (acting(state)({act:'lay', uid:lay}, '把百变怪放回它的位置')) { drop({...stay, lay:''}); return true; }
      stayRest = Date.now() + 60000;
      return false;
    }
    if (!uid) { saveStay(null); return false; }
    if (state.mons.some(x => x.uid === uid)) { drop({...stay, uids:rest}); return true; }
    if (!state.room) { stayRest = Date.now() + 60000; return false; }
    if (acting(state)({act:'put', uid}, '把先前请出来的放回去')) drop({...stay, uids:rest});
    else { drop({...stay, uids:[...rest, uid]}); stayRest = Date.now() + 60000; }
    restUntil = 0;
    return true;
  }

  /* 借愿望单亲代：先持久化原位，再请求游戏换入，下蛋后马上归还。 */
  async function saveLoan(account,value) {
    const next={...loans};
    if (value) next[account]=value; else delete next[account];
    await chrome.storage.local.set({[LOANS]:next});
    loans=next;
  }
  async function returnLoan(entry) {
    const {ticket}=entry;
    const farm=await farmTeamOf(ticket.account);
    const reply=call('egg-parent-loan',{phase:'return',ticket});
    if (!reply.ok) {
      note=reply.error||'等待归还亲代';
      return false;
    }
    await saveLoan(ticket.account,null);
    // 刷石是在借走以后才换的队：它记的队伍里是替补，换成已经回来的这只
    if (farm && ticket.sub && !farm.team.includes(ticket.uid)) {
      const real=list=>list.map(uid=>uid===ticket.sub?ticket.uid:uid);
      saveBack({...farm,team:real(farm.team),now:real(farm.now)});
    }
    log(ticket.name+(reply.changed?'已取回，队伍有变动，保留您的调整':'已归还原位'));
    trainRest=restUntil=0;
    return true;
  }
  // 刷定点石也会换队员，队里多了一只替补它就认不出、不换回去了。先记下它原来的队伍，等它收工、借的也还了，再替它换回
  const FARM='spiderFarmTeam';
  async function farmTeamOf(account) {
    if (!globalThis.SpiderFarmTeamBusy?.()) return null;
    const saved=(await chrome.storage.local.get(FARM).catch(()=>null))?.[FARM], row=saved?.account?saved:saved?.[account];
    return Array.isArray(row?.team)&&row.steps?.length ? {account,team:row.team,now:row.steps.at(-1),on:row.on??null,side:row.side||'all',at:Date.now()} : null;
  }
  const saveBack=value=>{back=value;void chrome.storage.local.set({[BACK]:value}).catch(()=>{});};
  function teamBack() {
    if (!back || globalThis.SpiderFarmTeamBusy?.()) return;
    const reply=call('team-back',back);
    // 存档不对、正忙着的先留着，一天后不再惦记；队伍已经是别的样子就算了
    if (reply.wait && Date.now()-back.at<24*HOUR || loans[back.account]) return;
    saveBack(null);
    if (reply.done) log('刷石换下的队员也放回队伍了');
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
        if (state.ditto && !state.busy && pause(state,'留住愿望单的蛋')) return true;
        restUntil=Date.now()+15000;
        return false;
      }
      const entry={ticket:plan.ticket,egg:next.id,name:next.name,wish:next.wish||next.borrowWish,key:next.wishKey,advance:!!next.advance}, farm=await farmTeamOf(account);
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
      if (farm) saveBack(farm);
      log('为'+next.name+'临时借用'+entry.ticket.name+'，下蛋后归还');
      return true;
    } finally { taking=false; }
  }
  async function checkLoan() {
    if (!Object.keys(loans).length) { away=''; return true; }
    const state=call('egg-state',{count:0});
    loanAccount=state.account;
    const entry=loans[state.account];
    away=entry && state.side && state.side!==(entry.ticket.side||'from') ? entry.ticket.name : '';
    // 两边的队伍是分开的：回到那边才能还，别的照做
    if (!entry || away) return true;
    if (state.busy) return false;
    if (!settings.on || state.full && !state.eggs.some(egg=>egg.ready) || state.server || !state.ditto || state.first!==entry.ticket.first ||
        !state.mons.some(m=>m.uid===entry.ticket.uid) || !stillWanted(entry))
      return returnLoan(entry);
    return true;
  }

  /* ---------- 临时换上闪百和比克提尼 ----------
   * 只为愿望单要的、差一点机会才闪的那一颗。放上以后 4 小时动不了，满了就把原来的两只放回原位 */
  const wished4 = row => !!row?.name && row.result !== 'none' && !!row.wishKey;
  const boostRates = (state, sd) => ({...state.rates, plain:state.base.plain * sd, parent:state.base.parent * sd});
  const palWord = x => (x.rank ? (ROMAN[x.rank] || x.rank) + ' 阶' : '') + '闪百';
  function boostPlan(state, targets, next) {
    if (!settings.boost || !targets.length || !state.next?.length || wished4(next) || next.hold || skip === state.account + '|' + state.first) return null;
    const star = (state.pool || []).filter(x => x.key === 'eggs').sort((x, y) => y.rank - x.rank)[0], lifter = (state.pool || []).find(x => x.key === 'lift'), on = mon => !!mon && state.aides.some(x => x.uid === mon.uid);
    if (!star) return null;
    const sdOf = rank => state.sdRanks[Math.min(state.sdRanks.length - 1, rank)], [row] = state.next;
    for (const put of [[star], [star, lifter]].map(list => list.filter(Boolean)).filter((list, i) => i < 1 || list.length > 1)) {
      const fresh = put.filter(mon => !on(mon)), sits = fresh.length === 1 ? state.sits?.[fresh[0].uid] : null;
      if (!fresh.length) continue;
      // 同是异色百变怪的不能放两只，低阶的那只得先让开；其余先换不锁的，能不动吉利蛋就不动
      const rest = state.aides.filter(x => !put.some(mon => mon.uid === x.uid)), rank = x => Number(!x.ditto) * 4 + Number(x.left > 0) * 2 + Number(x.kind === 'hatch'), list = [...rest].sort((x, y) => rank(x) - rank(y) || x.left - y.left);
      const spare = Math.max(0, state.aideSlots - state.aides.length), must = list.filter(x => x.ditto).length, out = [];
      for (let i = 0; i < fresh.length; i++) out.push(out.length < must ? list[out.length] : out.filter(x => !x).length < spare ? null : list.filter(x => !out.includes(x))[0]);
      // 梦幻不能和闪百放在一起：只换一只时，挑换掉以后放得下的那只
      if (sits && !sits.includes(out[0]?.uid || '')) out[0] = (must ? list.slice(0, must) : list).find(x => sits.includes(x.uid));
      if (out.includes(undefined)) continue;
      // 换走了吉利蛋这类，就没有双胞胎了
      const twin = rest.some(x => !out.includes(x) && x.kind === 'hatch'), lift = put.length > 1 || on(lifter);
      const [then] = decide({...state, rates:boostRates(state, sdOf(Math.min(5, star.rank) + Number(lift))), next:[twin ? row : {...row, twin:undefined}]}, targets, settings, hotList());
      if (!wished4(then)) continue;
      const slow = out.filter(x => x?.left > 0).sort((x, y) => y.left - x.left)[0];
      return {k:state.first, name:then.name, put:fresh, out:out.map(x => x?.uid || ''), outs:out.filter(Boolean).map(x => x.name), wait:slow?.left || 0, slow:slow?.name || ''};
    }
    return null;
  }
  // 现在这样下不出闪的那几颗，换上手里的闪百（不够再加比克提尼）能不能下出愿望单要的。给排班表写明，换不换看开关
  let couldCache = {};
  function couldLift(state, targets, plan) {
    const star = (state.pool || []).filter(x => x.key === 'eggs').sort((x, y) => y.rank - x.rank)[0], lifter = (state.pool || []).find(x => x.key === 'lift');
    // 点数再怎么加也够不着的不用算
    const reach = state.base.parent * Math.max(...state.sdRanks || [1]) * state.rates.berry, near = plan.filter(row => !wished4(row) && !row.hold && Math.min(state.next[row.index].roll, state.next[row.index].twin?.roll ?? 1) < reach);
    if (!star || !targets.length || !near.length || state.aides.some(x => x.uid === star.uid) && (!lifter || state.aides.some(x => x.uid === lifter.uid))) return;
    const key = JSON.stringify([state.account, state.first, state.sd, state.berries, state.parents.length, state.aides.map(x => x.uid), star.uid, lifter?.uid, settings, targets, near.map(row => row.k)]);
    if (couldCache.key !== key) {
      const found = new Map(), lifted = state.aides.some(x => x.key === 'lift');
      for (const extra of lifter && !lifted ? [0, 1] : [0]) {
        const sd = state.sdRanks[Math.min(state.sdRanks.length - 1, Math.min(5, star.rank) + Number(extra || lifted))];
        for (const row of near) if (!found.has(row.index)) {
          const [then] = decide({...state, rates:boostRates(state, sd), next:[{...state.next[row.index], twin:undefined}]}, targets, settings, hotList());
          if (wished4(then)) found.set(row.index, {name:then.name, by:palWord(star) + (extra ? '加比克提尼' : '')});
        }
      }
      couldCache = {key, found};
    }
    for (const row of plan) if (couldCache.found.has(row.index)) row.could = couldCache.found.get(row.index);
  }
  async function saveBoost(account, value) {
    const next = {...boosts};
    if (value) next[account] = value; else delete next[account];
    await chrome.storage.local.set({[BOOST]:next});
    boosts = next;
    holdAides();
  }
  // 换下来的告诉游戏那边，别被地下通道、交换、练级拿走
  function holdAides() {
    const uids = Object.values(boosts).flatMap(x => x.out).filter(Boolean), sign = JSON.stringify(uids);
    if (sign === heldSent) return;
    try { call('egg-hold', {uids}); heldSent = sign; } catch { /* 等游戏准备好 */ }
  }
  async function boostIn(state, plan) {
    const {account, first} = state, put = plan.put.map(x => x.uid), check = call('egg-aide', {account, first, phase:'check', put, out:plan.out});
    if (!check.ok) { boostFail = check.text; skip = account + '|' + first; return false; }
    const old = boosts[account], entry = {put:[...old?.put || [], ...put], out:[...old?.out || [], ...check.out], lay:old?.lay || (put.includes(state.layer?.uid) ? state.layer.uid : ''), sd:old?.sd ?? state.sd, names:[...old?.names || [], ...plan.put.map(x => x.key === 'eggs' ? palWord(x) : x.name)], outs:[...old?.outs || [], ...plan.outs], k:first, at:Date.now()};
    try { await saveBoost(account, entry); } catch { boostFail = '存不下原来是哪两只，先不换'; skip = account + '|' + first; return false; }
    if (!settings.on || !settings.boost || settings.account && settings.account !== account) { await saveBoost(account, old); return false; }
    const result = call('egg-aide', {account, first, phase:'in', put, out:check.out});
    if (!result.ok) {
      const done = (old?.put.length || 0) + (result.done || 0);
      await saveBoost(account, done ? {...entry, put:entry.put.slice(0, done), out:entry.out.slice(0, done)} : null);
      boostFail = result.text; skip = account + '|' + first;
      return false;
    }
    boostWait = null; boostFail = '';
    log('为闪光' + plan.name + '换上' + plan.put.map(x => x.key === 'eggs' ? palWord(x) : x.name).join('和') + (plan.outs.length ? '，换下' + plan.outs.join('、') + '，过 4 小时换回' : '，过 4 小时取下'));
    return true;
  }
  // 换上去的能动了，就把原来的放回去。四小时内还有一颗要靠它们的先不换
  async function boostBack(state, plan, targets) {
    const entry = boosts[state.account];
    if (!entry || state.busy || loans[state.account]) return false;
    if (entry.put.some(uid => state.aides.some(x => x.uid === uid && x.left > 0))) return false;
    if (settings.on && settings.boost && targets.length) {
      const before = decide({...state, rates:boostRates(state, entry.sd)}, targets, settings, hotList());
      if (plan.some((row, i) => row.at < Date.now() + 4 * HOUR && wished4(row) && !wished4(before[i]))) return false;
    }
    const reply = call('egg-aide', {account:state.account, phase:'back', put:entry.put, out:entry.out, lay:entry.lay});
    if (!reply.ok) return false;
    await saveBoost(state.account, null);
    log(reply.changed ? '辅助位有变动，保留您的调整' : entry.outs?.length ? '辅助位换回' + entry.outs.join('、') : '辅助位换上的已取下');
    return true;
  }
  // 等辅助位解锁的时候切走了页面：游戏回来会一口气补上，那颗就下掉了，先停住
  document.addEventListener('visibilitychange', () => { if (document.hidden && boostWait && settings.on && !busy) try { const {state} = look(1); if (state.ditto && !state.busy) pause(state, '等辅助位能换'); } catch { /* 下次再看 */ } });
  function boostSay(state) {
    const entry = boosts[state.account], left = entry ? Math.max(0, ...state.aides.filter(x => entry.put.includes(x.uid)).map(x => x.left || 0)) : 0;
    const now = entry ? '现在放着' + (entry.names || []).join('和') + '，' + (left ? span(left) + '后' : '等用不着时') + (entry.outs?.length ? '换回' + entry.outs.join('、') : '取下') + '。' : '';
    if (!settings.boost) return now;
    const wait = boostWait ? '下一颗换上它们就是闪光' + boostWait.name + '，辅助位的' + boostWait.slow + '还要 ' + span(boostWait.until - Date.now()) + '才能换，先停着等。' : '';
    if (wait || now) return now + wait;
    if (!settings.on) return '要打开上面的孵蛋托管才会换。';
    return !state.pool.some(x => x.key === 'eggs') ? '手里没有能用的异色百变怪。在队伍、预设里的不拿。' : boostFail ? '上一次没换上：' + boostFail + '。' : (state.pool.some(x => x.key === 'lift') ? '' : '没有能用的比克提尼，只换闪百。') + '轮到要它们的那颗时才换。';
  }

  /* ---------- 收蛋带上差不多娃娃 ---------- */
  const kindName = kind => kind.shiny ? '异色' : '普通', progress = kinds => kinds.map(kind => kindName(kind) + (kind.got ? '已拿到' : ' ' + kind.n + ' / ' + kind.need)).join('，');
  // 看看能不能带、进度到哪了
  function nurseLook() {
    nurseRest = Date.now() + 5000;
    nurseCan = false;
    const state = call('nurse-state', {});
    if (nurse.account && nurse.account !== state.account) { log('换了存档，收蛋带差不多娃娃已关'); void saveNurse({on:false}); return null; }
    if (!nurse.account) { void saveNurse({account:state.account}); nurseRest = Date.now() + 5000; }
    if (state.busy) return null;
    if (!state.open) { nurseNote = '通关卡洛斯以后，差不多娃娃才会计数。'; return null; }
    const need = state.kinds.filter(kind => !kind.got);
    if (!need.length) { log('普通和异色的差不多娃娃进化石都拿到了，收蛋不再带它'); void saveNurse({on:false}); return null; }
    const lack = need.filter(kind => !kind.uid && !kind.inside), why = lack.map(kind => kindName(kind) + '的' + (kind.held ? '在队伍或保留名单里' : '仓库里没有')).join('，');
    nurseNote = progress(state.kinds) + '。' + (lack.length ? '差不多娃娃：' + why + (lack.length === need.length ? '，没法带上。' : '，先只带另一只。') : '等下一颗蛋孵好。');
    nurseCan = lack.length < need.length;
    return state;
  }
  async function nurseEnd(opened) {
    const reply = call('nurse-back', nursing);
    if (reply.wait) return false;
    const up = reply.kinds?.map((kind, i) => [kind, kind.got && !nursing.kinds[i].got ? '拿到了进化石' : kind.n > nursing.kinds[i].n ? '+' + (kind.n - nursing.kinds[i].n) : '']).filter(([, text]) => text) || [];
    log((opened ? '带着差不多娃娃打开了 ' + opened + ' 颗蛋' : '差不多娃娃先换下') + (up.length ? '，' + up.map(([kind, text]) => kindName(kind) + ' ' + text).join('，') : '') + (reply.ok || reply.text === '换了存档' ? '' : '；没全换回来，' + reply.text));
    await saveNursing(null);
    if (reply.kinds) nurseNote = progress(reply.kinds) + '。等下一颗蛋孵好。';
    nurseRest = trainRest = restUntil = 0;
    return true;
  }
  // 换上、把孵好的都打开、换回来，一口气做完。没换上就返回 false，蛋照常打开
  async function nurseOpen() {
    const state = call('nurse-state', {}), {account} = state;
    if (!state.ripe.length || state.busy) return false;
    try { await saveNursing({account, before:state.order, lay:state.lay, kinds:state.kinds, at:Date.now()}); } catch { return false; }
    const reply = call('nurse-in', {account});
    if (!reply.ok) { await saveNursing(null); nurseNote = reply.text + '。'; return false; }
    let opened = 0;
    // 网络不通时最多等 20 秒，先换回来
    for (const uid of state.ripe) {
      if (Date.now() - nursing.at > 20000 || !call('egg-do', {account, act:'hatch', uid}).ok) break;
      for (let i = 0; i < 40 && call('nurse-state', {}).ripe.includes(uid); i++) await new Promise(resolve => setTimeout(resolve, 100));
      if (!call('nurse-state', {}).ripe.includes(uid)) opened++;
    }
    await nurseEnd(opened);
    return opened > 0;
  }

  /* ---------- 托管 ---------- */
  async function step() {
    const {state, plan, targets} = look(12), {account, first} = state;
    if (settings.account && settings.account !== account) { log('换了存档，托管已关'); void save({on:false}); return; }
    if (!settings.account) void save({account});
    loanAccount=account;
    if (state.server) { note = '现在由游戏服务器决定蛋闪不闪，没法预测，托管先停着'; return; }
    if (state.busy) { note = state.busy === 'tab' ? '游戏已在别的页面打开，这里先停着' : '游戏正在补算离开期间的进度'; return; }
    for (const [uid, at] of hatching) if (Date.now()-at > 30000 || !state.eggs.some(egg => egg.uid === uid)) hatching.delete(uid);
    const ripe = state.eggs.find(egg => egg.ready && !hatching.has(egg.uid)), stuck = state.full && !ripe, [next] = plan, layers = state.mons.filter(x => x.lays), quiet = !state.ditto || !layers.length;
    const hatch = async () => {
      // 开了「收蛋带上差不多娃娃」的，由那边换上它再开
      if (nurse.on && nurseCan && await nurseOpen()) return true;
      const result = call('egg-do', {account, first, act:'hatch', uid:ripe.uid});
      if (!result.ok) return false;
      hatching.set(ripe.uid, Date.now());
      log('打开了 1 颗孵好的蛋');
      note = '正在打开孵好的蛋';
      return true;
    };
    const borrowed=away?null:loans[account];
    if (borrowed && (first!==borrowed.ticket.first || !state.ditto || stuck || next?.id!==borrowed.egg ||
        (borrowed.key ? next?.wishKey!==borrowed.key : next?.wish!==borrowed.wish) || next.move && next.move.uid!==borrowed.ticket.uid)) return returnLoan(borrowed);
    // 什么也下不了的时候，孵好的先打开
    if (ripe && quiet) return hatch();
    // 差一点机会的那颗：换上闪百和比克提尼就闪。辅助位还锁着的，等它能换，最多 4 小时
    const boost = stuck ? null : boostPlan(state, targets, next);
    boostWait = boost?.wait ? {k:first, name:boost.name, slow:boost.slow, until:Date.now() + boost.wait} : null;
    if (boost && !boost.wait && await boostIn(state, boost)) return true;
    if (boostWait) {
      note = '等辅助位的' + boost.slow + '能换，还要 ' + span(boost.wait) + '，下一颗换上闪百就是闪光' + boost.name;
      restUntil = Date.now() + 5000;
      // 蛋快下来了才停住，平时照样攒进度
      if (state.left < 180000) return quiet ? false : pause(state, '等辅助位能换');
      if (ripe) return hatch();
      return layStep(state) || unpark(state);
    }
    // 要留给玩家的那颗：先别让它下
    if (next?.hold && !stuck) { note = next.why; if (!quiet) return pause(state, note); restUntil = Date.now() + 5000; return; }
    if (layStep(state)) { trainRest = 0; return true; }
    if (stuck) {
      const soon = Math.min(...state.eggs.map(egg => egg.at || Infinity));
      note = '孵化器满了' + (Number.isFinite(soon) && soon > Date.now() ? '，' + span(soon - Date.now()) + '后孵好最早的一颗' : '');
      return giveBack(state, runs.filter(x => x.account === account && first > x.k));
    }
    if (!state.ditto) {
      note = '没有可用的百变怪，请检查仓库、队伍、预设和排班';
      restUntil = Date.now() + 15000;
      return;
    }
    if (unpark(state)) return true;
    const act = acting(state);
    let {move} = next;
    if (!next.name && !layers.length) {
      const parent = ordinaryParent(state);
      if (!parent) { note = noFreeParent(state); return; }
      const out = state.room ? null : state.mons.slice().sort((a,b) => b.level-a.level)[0];
      return act({act:out ? 'swap' : 'put', uid:parent.uid, out:out?.uid}, '放入亲代' + parent.monName);
    }
    if (move) {
      if (move.borrow && (next.wish||next.borrowWish)) {
        if (!loans[account]) return borrowForWish(state,next);
        note='借来的'+away+'要回到那边才能还，还了再借下一只';
        if (ripe) return hatch();
        restUntil=Date.now()+15000;
        return;
      }
      if (move.inPen) {
        const at = placeFor(state.mons, move.uid, move.slot);
        if (at >= 0) act({act:'order', uid:move.uid, at}, '把' + move.name + '排到下一颗蛋的位置');
      } else if (move.out) {
        if (act({act:'swap', uid:move.uid, out:move.out}, '换上' + (move.shiny ? '异色' : '') + move.name + '，换下' + move.outName)) {
          // 同一个位置连着换几次时，记住最早那只
          const first = runs.find(x => x.uid === move.out);
          const out = first?.out || move.out;
          // 换回来的正好就是最早那只，这个位置已经复原
          saveRuns([...runs.filter(x => x !== first), ...out === move.uid ? [] : [{account, uid:move.uid, k:next.k, out, outName:first?.outName || move.outName, at:Date.now()}]]);
        }
      } else act({act:'put', uid:move.uid}, '放入' + move.name);
      return Date.now() >= restUntil;
    }
    if (next.feed) return act({act:'feed'}, '喂了 1 个靛莓果');
    // 亲代和靛莓果都摆好了才开蛋：一空出格子，下一颗马上就下来
    if (ripe) return hatch();
    // 下一颗用不着它了，换回原来的
    if (!next.name && giveBack(state, runs.filter(x => x.account === account && first > x.k))) return true;
    // 加速果：算好这颗蛋要几个，一口气喂完。亲代和靛莓果都安排好了才轮到它，蛋一下来就回头重新看，所以不会生错
    if (state.left < 4000) return;
    if (settings.speed) {
      if (state.speed.some(x => x.have > settings.speedKeep)) {
        const {ok, fed, laid, minutes} = call('egg-do', {account, first, act:'speed', keep:settings.speedKeep});
        if (!ok) { restUntil = Date.now() + 60000; return; }
        sped += minutes || 0;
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
    note = (away ? '借来的' + away + '等回到那边再还。' : '') + (soon ? (soon.index ? '再过 ' + soon.index + ' 颗，第 ' + (soon.index + 1) + ' 颗是' : '下一颗就是') + '闪光' + soon.name : '后面 12 颗里没有能闪的，先不动亲代');
  }
  // 换上去的下完蛋了，把原来那只换回来
  function giveBack(state, ended) {
    const inPen = uid => state.mons.some(x => x.uid === uid);
    // 原来那只正替别的位置下蛋时，先把那个位置换回去，它才空得出来
    const over = ended.find(x => !inPen(x.out)) || ended[0];
    if (!over) return false;
    if (!inPen(over.uid) || inPen(over.out)) { saveRuns(runs.filter(x => x !== over)); return true; }
    const ok = acting(state)({act:'swap', uid:over.out, out:over.uid}, '蛋下好了，换回' + over.outName);
    // 那只现在放不进来（进了队伍、去挖矿了）：一分钟后再试，试满一天就算了
    if (ok || Date.now() - (over.at || 0) > 24 * HOUR) saveRuns(runs.filter(x => x !== over));
    return ok;
  }

  /* ---------- 培育屋自动练级 ---------- */
  const ROMAN = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ'], who = x => (x.rank ? (ROMAN[x.rank] || x.rank) + ' 阶' : '') + (x.shiny ? '异色' : '') + x.name + ' ' + x.level + ' 级';
  // 什么都不动，下一颗是不是闪的。是就返回下它的那只；家族异色已经集齐的不算
  function willShine(state) {
    const [egg] = state.next, layers = state.mons.filter(x => x.lays), who = egg && layers[Math.floor(egg.turn * layers.length)];
    const shines = (roll, eat) => { const level = levelOf(roll, state.rates); return !!level && (who.shiny || !level.startsWith('shiny')) && (state.bx >= eat || !level.endsWith('Berry')); };
    return who && !who.dup && (shines(egg.roll, 1) || egg.twin && shines(egg.twin.roll, 2)) ? who : null;
  }
  function trainStep() {
    if (Date.now() < trainRest) return false;
    trainRest = Date.now() + 30000;
    const {state:eggs, plan} = look(1);
    if (train.account && train.account !== eggs.account) { trainNote = '换了存档，自动练级已关'; void saveTrain({on:false}); return false; }
    if (!train.account) { void saveTrain({account:eggs.account}); trainRest = Date.now() + 60000; }
    if (eggs.busy) { trainNote = eggs.busy === 'tab' ? '游戏已在别的页面打开，这里先停着' : '游戏正在补算离开期间的进度'; trainRest = Date.now() + 5000; return false; }
    // 换了里面的精灵，下一颗蛋就会变成别的，所以要闪的那颗先等它下来
    // 寄放位里练级的也会下蛋，所以轮到要紧的那颗时先不换人
    const [soon] = plan, key = settings.on && eggs.ditto && !eggs.full && soon && (soon.hold || soon.result !== 'none' && soon.name);
    if (key && (soon.hold || eggs.left < 300000)) { trainNote = soon.hold ? '下一颗能闪，先留着给您，暂时不换人' : '下一颗会闪，下来以后再换'; trainRest = Date.now() + 5000; return false; }
    const layers = eggs.mons.filter(x => x.lays), stays = settings.on && layers.length === 1 ? [layers[0].uid] : [];
    // 没开托管时没人会来换亲代，只看屋里轮到的那只自己下出来闪不闪
    const bright = !eggs.full && eggs.ditto && willShine(eggs);
    if (bright) { trainNote = '下一颗是闪光蛋（' + bright.name + '下的），等它下来再换'; trainRest = Date.now() + 15000; return false; }
    if (picks.uids.length && !picks.account) { const own = new Set(call('train-box', {uids:picks.uids}).box.map(x => x.uid)); if (picks.uids.some(uid => own.has(uid))) { picks = {...picks, account:eggs.account}; void chrome.storage.local.set({[PICKS]:picks}).catch(() => {}); } }
    if (mine.account !== eggs.account) mine = {account:eggs.account, uids:[]};
    const reply = call('pen-train', {account:eggs.account, wide:train.wide, more:train.more, picks:!picks.account || picks.account === eggs.account ? picks.uids : [], mine:mine.uids, guard:[...stays, ...loans[eggs.account] ? [loans[eggs.account].ticket.uid, loans[eggs.account].ticket.out] : [], ...runs.filter(x => x.account === eggs.account).flatMap(x => [x.uid, x.out])], apply:true}), {next, working = [], best, stuck = [], dull = []} = reply;
    if (next) {
      const text = next.by ? '放入' + next.by + '，替' + who(next) + '练级' : '放入' + who(next);
      globalThis.SpiderLog?.note?.('penTrain', text + (next.out ? '，换下' + next.out : '') + (reply.done ? '' : '：没成功，' + reply.error));
      if (reply.done) {
        done = [{at:Date.now(), text:text + (next.out ? '，换下' + next.out : '')}, ...done].slice(0, 60);
        mine = {account:eggs.account, uids:[...mine.uids, next.enter].slice(-20)};
        void chrome.storage.local.set({[TRAINED]:mine}).catch(() => {});
        trainRest = 0;
        return true;
      }
      // 放不进去就隔十分钟再试，不一直重来
      trainNote = who(next) + '没放进去：' + reply.error + ' 十分钟后再试';
      trainRest = Date.now() + 600000;
      return false;
    }
    trainNote = (working.length ? '正在练：' + working.map(x => who(x) + (x.by ? '（' + x.by + '替它）' : '')).join('、') : reply.list ? !reply.all ? '名单里的现在都不在手里，先停着' : !reply.left ? '名单里的都练满了' : '名单里的还没轮到' : train.wide ? '没有还能练的了' : '有等阶的异色都练满了') + (best ? '。还有 ' + best + ' 只排着' : '') +
      (reply.wait?.length ? '。' + reply.wait.slice(0, 2).join('、') : '') +
      (stuck.length ? '。' + stuck.slice(0, 3).join('、') + (stuck.length > 3 ? '等 ' + stuck.length + ' 只' : '') + (reply.list ? '，空出来再练' : '在队伍或保留名单里，又没有同家族的能替它，先不动') : '') +
      (dull.length ? '。' + dull.slice(0, 2).map(x => '异色' + x.name + '在' + x.why).join('、') + '，先放普通的' : '') + '。';
    return false;
  }

  async function tick() {
    let keeps = settings.on && Date.now() >= restUntil;
    // 里面有谁练满了、玩家动过培育屋，不等下一轮，马上看
    if (train.on && !busy && !document.hidden && Date.now() < trainRest) try { const now = call('pen-sign', {}); if (now !== penSeen) { penSeen = now; trainRest = 0; } } catch { /* 等游戏准备好 */ }
    const trains = train.on && Date.now() >= trainRest, hopes = settings.wish && Date.now() >= wishRest, nurses = nursing || nurse.on && Date.now() >= nurseRest, lifts = Object.keys(boosts).length && Date.now() >= boostRest;
    const hasLoan=Object.keys(loans).length>0;
    if (busy || !hasLoan && (document.hidden || !keeps && !trains && !hopes && !(stay && Date.now() >= stayRest) && !nurses && !lifts && !back)) return;
    busy = true;
    try {
      await ready;
      if (!await checkLoan() || document.hidden) return;
      // 上次收蛋收到一半网页没了：先把原来的几只换回来
      if (nursing && !await nurseEnd(0)) return;
      teamBack();
      holdAides();
      if (lifts) { boostRest = Date.now() + 15000; const {state, plan, targets} = look(12); if (await boostBack(state, plan, targets)) restUntil = 0; }
      if (nurse.on && Date.now() >= nurseRest) { const state = nurseLook(); if (state?.ripe.length && nurseCan && !settings.on) await nurseOpen(); }
      keeps=settings.on && Date.now()>=restUntil;
      if (hopes) { const {state} = look(1); if (!state.busy && !state.server) wishStep(); }
      // 做成一步就接着做下一步，不等下一轮；中间让页面喘口气
      for (let i = 0; i < 40 && keeps && settings.on && await step(); i++) await new Promise(resolve => setTimeout(resolve, 80));
      // 关了托管，为留蛋请出来的也放回去
      if (!settings.on && stay) { const {state} = look(1); if (!state.busy) unpark(state); }
      if (loans[loanAccount] && !away) return;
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
  /* 接下来 40 颗，一颗一格。sure 异色亲代就闪；pal 要几阶以上的异色百变怪在辅助位上（喂靛莓果也行）；berry 喂靛莓果，写了几阶的还要同时放着它。
   * need：最低几阶，-1 是用不着百变怪 */
  function needOf(roll, rate, {sdRanks, sdBest = 1, rates}) {
    const ranks = sdRanks?.length ? sdRanks : [sdBest], at = base => ranks.findIndex(mult => roll < base * mult), pal = at(rate);
    if (roll < rate) return {kind:'sure', need:-1};
    if (pal >= 0) return {kind:'pal', need:pal};
    if (roll < rate * rates.berry) return {kind:'berry', need:-1};
    const both = at(rate * rates.berry);
    return both >= 0 ? {kind:'berry', need:both} : {kind:'', need:-1};
  }
  function cellsOf(state) {
    const {parent, plain} = state.base, all = state.next.flatMap((row, lay) => [{k:row.k, roll:row.roll, lay}, ...row.twin ? [{k:row.twin.k, roll:row.twin.roll, lay, twin:true}] : []]).slice(0, 40);
    return all.map((x, i) => ({...x, n:i + 1, ...needOf(x.roll, parent, state), any:x.roll < plain}));
  }
  function read() {
    let view = {};
    keepGot(3000);
    try {
      const {state, plan, pace, targets} = look(40);
      couldLift(state, targets, plan);
      if (nurse.on && !busy && Date.now() >= nurseRest) nurseLook();
      kinds ||= call('aide-kinds');
      const open=new Set(state.parents.filter(p=>!p.dup).map(p=>p.fam));
      const shiny=state.parents.filter(p=>p.shiny && !p.dup);
      view = {plan, pace:{...pace, at:undefined}, state:{...state, parents:undefined, next:undefined}, cells:cellsOf(state), turns:state.next.map(x => x.turn), wish:call('wish-state', {count:20}), kinds,
        hopes:wishNote, boost:{note:boostSay(state), wait:!!boostWait},
        shinyParents:shiny.map(p=>p.fam),borrowable:shiny.filter(p=>p.borrow).map(p=>p.fam),
        have:state.parents.map(p=>p.fam),full:state.parents.filter(p=>p.dup&&!open.has(p.fam)).map(p=>p.fam),taken:state.taken || {}};
    } catch (error) { view = {error:error.message}; }
    return {settings, note, train:{...train, note:trainNote}, nurse:{...nurse, note:nurseNote}, wished, log:done.slice(0, 12), got:got.list.slice(0, 40), hot:hotList(), ...view};
  }
  function handle(request) {
    if (request.type === 'mega-egg-read') return read();
    if (request.type === 'mega-egg-got-clear') { got = {...got, clearedAt:Date.now(), list:[]}; return saveGot().then(() => ({ok:true})); }
    if (request.type === 'mega-egg-catalog') return {list:call('catalog')};
    if (request.type === 'mega-egg-market') return {at:Date.now(), tiers:call('market', {only:'egg'})};
    if (request.type === 'mega-egg-action') {
      const {account, ...patch} = request.patch || {};
      return save({...patch, ...patch.on && {account:null}}).then(() => ({ok:true}));
    }
    if (request.type === 'mega-egg-nurse-action') return saveNurse({on:request.patch?.on === true, account:null}).then(() => tick()).then(() => ({ok:true}));
    // 不等辅助位解锁了，这一颗照常下
    if (request.type === 'mega-egg-skip') { const {state} = look(1); skip = state.account + '|' + state.first; boostWait = null; restUntil = 0; log('不等了，这一颗照常下'); return tick().then(() => ({ok:true})); }
    if (request.type === 'mega-egg-wish-now') { const {state} = look(1), info = call('wish-state', {count:1}); return Promise.resolve(call('wish-make', {account:state.account, made:info.made, raise:settings.raise})).then(reply => { if (reply.ok) { wished = [{at:Date.now(), ...reply.gift}, ...wished].slice(0, 10); reply.said = liftText(reply); if (reply.said) log('许愿' + reply.said.slice(1)); } return reply; }); }
    if (request.type === 'mega-egg-train-action') {
      const {on, wide, more} = request.patch || {};
      return saveTrain({...typeof wide === 'boolean' ? {wide} : {}, ...typeof more === 'boolean' ? {more} : {}, ...typeof on === 'boolean' ? {on, account:null} : {}}).then(() => tick()).then(() => ({ok:true}));
    }
    return {error:'未知操作'};
  }
  globalThis.SpiderEggRequest = request => { try { return handle(request); } catch (error) { return {error:error.message}; } };
  // 总览的「后台任务」用
  (globalThis.SpiderTaskHooks ||= {}).train = {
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
  globalThis.SpiderEggKeeper = {borrowing:()=>taking||!!loans[loanAccount]&&!away||!!back&&!globalThis.SpiderFarmTeamBusy?.()&&back.account===loanAccount,decide, levelOf, cellsOf, placeFor, timeline, tick, parentsLog, willShine, training:() => ({...train, note:trainNote}), get note() { return note; }, get log() { return done; }};
})();
