// 孵蛋托管：异色蛋按愿望单安排，可选用普通蛋补齐家族。
(() => {
  'use strict';
  if (globalThis.SpiderEggRequest) return;
  const SETTINGS = 'spiderEggKeepV1', RUN = 'spiderEggKeepRunV1', TRAIN = 'spiderPenTrainV1', TRAINED = 'spiderPenTrainRunV1', PICKS = 'spiderTrainPicksV1', STAY = 'spiderEggStayV1', WISH = SpiderWish.KEYS.egg, HOUR = 3600000;
  // combo：辅助组合，空的是还没挑过；ban：自动不会选的；own：自己搭的两只；wish：到点自动许愿；boost：值得时放上比克提尼
  const DEFAULTS = {on:false, account:null, fill:false, feed:false, keep:5, speed:false, speedKeep:20, combo:'', ban:[], own:[], wish:false, boost:false};
  const Combos = globalThis.SpiderEggCombos, DITTO = 132;
  // stay：为了留住会闪的蛋，先请出来的那几只，留完了放回去
  const LOANS='spiderEggParentLoansV1';
  let loans={}, loanAccount='', taking=false;
  let stay = null, kinds = null, aideNote = '', wishNote = '', wishRest = 0, wished = [];
  let settings = {...DEFAULTS}, wishes = [], runs = [], note = '', busy = false, hot = {at:0, list:[]}, done = [], restUntil = 0, hatching = new Map(), sped = 0, laidEggs = 0;
  // 培育屋自动练级：wide 有等阶的异色练完后接着练别的；mine 是它放进去的
  let train = {on:false, account:null, wide:true, more:false}, mine = {account:null, uids:[]}, picks = {account:null, uids:[]}, trainNote = '', trainRest = 0, penSeen = '';
  const applyTrain = value => { train = {on:value?.on === true, account:value?.account || null, wide:value?.wide !== false, more:value?.more === true}; if (!train.on) trainNote = ''; trainRest = 0; };
  const saveTrain = patch => { applyTrain({...train, ...patch}); return chrome.storage.local.set({[TRAIN]:train}).catch(() => {}); };
  const ready = chrome.storage.local.get([SETTINGS, RUN, STAY, WISH, TRAIN, TRAINED, PICKS, LOANS]).then(saved => {
    loans=saved[LOANS]||{};
    if (saved[SETTINGS]?.account) loanAccount=saved[SETTINGS].account;
    if (Array.isArray(saved[PICKS]?.uids)) picks = saved[PICKS];
    apply(saved[SETTINGS]);
    applyTrain(saved[TRAIN]);
    if (Array.isArray(saved[TRAINED]?.uids)) mine = saved[TRAINED];
    runs = Array.isArray(saved[RUN]) ? saved[RUN] : [];
    stay = Array.isArray(saved[STAY]?.uids) ? saved[STAY] : null;
    wishes = SpiderWish.clean(saved[WISH]);
  }).catch(() => {});
  function apply(value) {
    const next = {...DEFAULTS, ...value};
    const list = value => Array.isArray(value) ? value.filter(x => typeof x === 'string').slice(0, 20) : [];
    settings = {on:next.on === true, account:next.account || null, fill:next.fill===true, feed:next.feed === true, speed:next.speed === true,
      speedKeep:Math.min(9999, Math.max(0, Math.floor(Number(next.speedKeep)) || 0)), keep:Math.min(999, Math.max(0, Math.floor(Number(next.keep)) || 0)),
      combo:typeof next.combo === 'string' ? next.combo : '', ban:list(next.ban), own:list(next.own).slice(0, 2), wish:next.wish === true, boost:next.boost === true};
    if (!settings.on) note = aideNote = '';
    restUntil = wishRest = 0;
  }
  const save = patch => { apply({...settings, ...patch}); return chrome.storage.local.set({[SETTINGS]:settings}).catch(() => {}); };
  const saveStay = value => { stay = value; void chrome.storage.local.set({[STAY]:stay}).catch(() => {}); };
  const saveRuns = value => { runs = value; void chrome.storage.local.set({[RUN]:runs}).catch(() => {}); };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[LOANS]) loans=changes[LOANS].newValue||{};
    if (changes[SETTINGS]) apply(changes[SETTINGS].newValue);
    if (changes[TRAIN]) applyTrain(changes[TRAIN].newValue);
    if (changes[PICKS]) { picks = changes[PICKS].newValue || {account:null, uids:[]}; trainRest = 0; }
    if (changes[WISH]) { wishes = SpiderWish.clean(changes[WISH].newValue); restUntil = 0; }
    if (changes.spiderStopAllTasksAt?.newValue && settings.on) { log('全部停止'); void save({on:false}); }
    if (changes.spiderStopAllTasksAt?.newValue && train.on) void saveTrain({on:false});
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
  // 双胞胎是同一个亲代下的两只，随便哪只闪都算。第二只要喂果的话得喂两个
  function easiest(row, rates) {
    const own = {level:levelOf(row.roll, rates), roll:row.roll, eat:1}, twin = row.twin && {level:levelOf(row.twin.roll, rates), roll:row.twin.roll, eat:2, twin:true};
    const cost = x => !x?.level ? 9 : x.level.endsWith('Berry') ? x.eat : 0;
    return cost(twin) < cost(own) ? twin : own;
  }
  const tier = row => SpiderWish.TIER_RANK[row.tier] ?? 3;
  function decide(state, wishes, {feed, keep, fill}, hotList) {
    // 孵化器里等着的异色蛋也算有了，不再给同一家族。例外是找「未收集」时，进化后还缺好几种的（伊布），缺几种就能同时等几颗
    const laying = state.mons.filter(x => x.lays), parents = state.parents || [], coming = new Map();
    const expect = fam => coming.set(fam, (coming.get(fam) || 0) + 1);
    for (const egg of state.eggs) if (egg.shiny) expect(egg.fam);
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
    return state.next.map((egg, i) => {
      const {k, turn} = egg, best0 = easiest(egg, state.rates), {roll} = best0, before = state.bx - (k - state.next[0].k), short = Math.max(0, best0.eat - Math.max(0, before));
      let level = best0.level;
      // 喂果谁下都闪的，用异色亲代不喂果也会闪。不能喂果，或者愿望单里都有异色亲代了，就改用异色亲代；
      // 能喂果时留给还没有异色亲代的，它们只有这种蛋才下得出
      const shinyFor = wish => parents.some(x => x.shiny && open(x, wish) && SpiderWish.match(wish, x, hotList));
      if (level === 'anyBerry' && roll < state.rates.parent && short && wishes.some(shinyFor) && (!feed || spare < short || wishes.every(shinyFor))) level = 'shiny';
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
    const incubating=new Set(state.eggs.filter(e=>e.shiny).map(e=>e.fam));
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
    const targets=resolvedWishes(state);
    const plan = decide(state, targets, settings, hotList()), pace = timeline(state, settings, count, Date.now());
    advanceToWish(state,plan[0],targets);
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
    if (state.eggs.some(e=>e.shiny&&state.parents.some(p=>p.borrow&&p.fam===e.fam))) return '对应家族已有异色蛋在孵化，暂不重复借用';
    return '没有空闲亲代，等待可用的愿望单亲代';
  }

  /* ---------- 辅助位 ---------- */
  const span = ms => { const min = Math.ceil(ms / 60000), hours = Math.floor(min / 60); return hours ? hours + ' 小时' + (min % 60 ? ' ' + min % 60 + ' 分' : '') : min + ' 分钟'; };
  const palOf = state => state.pool.find(x => x.id === DITTO) || null, secondOf = state => state.aides.find(x => !x.ditto) || null;
  function combosOf(state) {
    kinds ||= call('aide-kinds');
    const pal = palOf(state);
    return Combos.rank({kinds, pool:state.pool, pal, sd:state.sdBest, slots:state.eggSlots, speed:state.speed, keep:settings.speedKeep, feed:settings.speed, belue:state.berries, belueKeep:settings.keep, useBelue:settings.feed,
      lay:state.each / 60000, parent:state.base.parent, ban:settings.ban, aideSlots:state.aideSlots});
  }
  // 比克提尼只在能换来至尊晶洞或必闪蛋时才值得，它得占掉百变怪的位置 6 小时
  const worth = row => !!row?.up && (row.up.key === 'egg' || row.up.key === 'geode' && row.up.t === 4) && row.own?.key !== row.up.key;
  // 现在该放哪两只。row 是选中的组合
  function wanted(state) {
    const pal = palOf(state), rows = combosOf(state), now = secondOf(state);
    if (settings.combo === 'own') return {rows, row:null, list:settings.own.map(uid => state.pool.find(x => x.uid === uid)).filter(Boolean)};
    const row = settings.combo && settings.combo !== 'auto' ? rows.find(x => x.key === settings.combo) : Combos.choose(rows, now?.key);
    if (row?.key === 'train') return {rows, row, list:row.why ? [] : row.pair};
    const star = row?.key === 'wish' && now?.key === 'wish' && settings.boost && call('wish-state', {count:1});
    if (star && star.left === 0 && star.helper && worth(star.rows[0])) return {rows, row, boost:true, list:[now, state.pool.find(x => x.uid === star.helper.uid)]};
    // 还没挑过组合的，第二个位置上玩家自己放的先不动
    const second = !settings.combo && now ? now : row && !row.why ? row.second : null;
    return {rows, row, list:[pal, second].filter(Boolean)};
  }
  function aideStep(state, plan) {
    aideNote = '';
    const want = wanted(state).list.slice(0, state.aideSlots), here = state.aides, missing = want.filter(x => !here.some(y => y.uid === x.uid));
    if (!missing.length) return false;
    const into = missing.find(x => x.id === DITTO) || missing[0], many = key => !!(kinds[key]?.each || kinds[key]?.add), spare = here.filter(x => !want.some(y => y.uid === x.uid)).sort((x, y) => x.left - y.left);
    // 效果一样的只能对换；放不到一起的，先换掉那一只
    const out = here.find(x => x.key === into.key && !many(x.key)) || spare.find(x => Combos.clash(kinds, x, into)) || (here.length < state.aideSlots ? null : spare[0]);
    if (out?.left > 0) { aideNote = '再过 ' + span(out.left) + '，才能把' + out.name + '换成' + into.name; return false; }
    // 会闪的那颗还没下，百变怪先不走
    const [next] = plan;
    if (out?.ditto && into.id !== DITTO && next?.name && !next.ordinary && next.result !== 'none') { aideNote = '下一颗会闪，下来以后再把百变怪换成' + into.name; return false; }
    return acting(state)({act:'aide', uid:into.uid, ...out && {out:out.uid}}, '辅助位放上' + (into.shiny ? '异色' : '') + into.name + (out ? '，换下' + out.name : ''));
  }
  const GIFTS = {'berry-sitrus':'文柚果', 'golden-razz-berry':'金色蔓莓果', 'exp-candy-big':'经验糖果', money:'金钱', 'rare-candy':'神奇糖果', geode:'晶洞', hatch:'全部孵好', 'belue-berry':'靛莓果', 'starf-berry':'星桃果', levels:'升级', egg:'必闪蛋'};
  // 基拉祈在辅助位上、24 小时到了就许愿。等比克提尼时先不许
  function wishStep(state) {
    if (!settings.wish || !state.aides.some(x => x.key === 'wish')) return false;
    const info = call('wish-state', {count:1});
    wishNote = '';
    if (info.left !== 0) { wishRest = Date.now() + 60000; return false; }
    if (settings.on && settings.combo === 'wish' && settings.boost && info.helper && worth(info.rows[0]) && !info.helperIn) { wishNote = '这次等比克提尼放上去再许' + (aideNote ? '，' + aideNote : ''); return false; }
    const reply = call('wish-make', {account:state.account, made:info.made});
    wishRest = Date.now() + 60000;
    if (!reply.ok) { wishNote = reply.text; return false; }
    const {key, n, name} = reply.gift;
    wished = [{at:Date.now(), key, n, name}, ...wished].slice(0, 10);
    log('许愿得到' + (GIFTS[key] || key) + (name ? '：异色' + name : n > 1 ? ' ×' + n : ''));
    return true;
  }
  /* 会闪的蛋要先留着：百变怪能撤就撤下来；放上还不到 6 小时、动不了的，就把会下蛋的请出来 */
  function pause(state, why) {
    const act = acting(state), pal = state.aides.find(x => x.ditto), mon = state.mons.find(x => x.lays);
    if (!pal || !mon) return false;
    if (!pal.left) return act({act:'take', uid:pal.uid}, '撤下百变怪，' + why);
    saveStay({account:state.account, uids:[...stay?.account === state.account ? stay.uids : [], mon.uid]});
    return act({act:'take', uid:mon.uid}, mon.name + '先出来，' + why);
  }
  // 留完了，把请出来的放回去
  function unpark(state) {
    if (!stay) return false;
    const [uid, ...rest] = stay.account === state.account ? stay.uids : [];
    saveStay(rest.length ? {...stay, uids:rest} : null);
    if (!uid || !state.room || state.mons.some(x => x.uid === uid)) return !!uid;
    acting(state)({act:'put', uid}, '把先前请出来的放回去');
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
    const reply=call('egg-parent-loan',{phase:'return',ticket});
    if (!reply.ok) {
      note=reply.error||'等待归还亲代';
      return false;
    }
    await saveLoan(ticket.account,null);
    log(ticket.name+(reply.changed?'已取回，队伍有变动，保留您的调整':'已归还原位'));
    trainRest=restUntil=0;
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
        if (state.ditto && !state.busy && pause(state,'留住愿望单的蛋')) return true;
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
    if (!settings.on || state.full && !state.eggs.some(egg=>egg.ready) || state.server || !state.ditto || state.first!==entry.ticket.first ||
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
    const ripe = state.eggs.find(egg => egg.ready && !hatching.has(egg.uid)), stuck = state.full && !ripe, [next] = plan, layers = state.mons.filter(x => x.lays), quiet = !state.ditto || !layers.length;
    const hatch = () => {
      const result = call('egg-do', {account, first, act:'hatch', uid:ripe.uid});
      if (!result.ok) return false;
      hatching.set(ripe.uid, Date.now());
      log('打开了 1 颗孵好的蛋');
      note = '正在打开孵好的蛋';
      return true;
    };
    const borrowed=loans[account];
    if (borrowed && (first!==borrowed.ticket.first || !state.ditto || stuck || next?.id!==borrowed.egg ||
        (borrowed.key ? next?.wishKey!==borrowed.key : next?.wish!==borrowed.wish) || next.move && next.move.uid!==borrowed.ticket.uid)) return returnLoan(borrowed);
    // 什么也下不了的时候，孵好的先打开
    if (ripe && quiet) return hatch();
    // 要留给玩家的那颗：先别让它下
    if (next?.hold && !stuck) { note = next.why; if (!quiet) return pause(state, note); restUntil = Date.now() + 5000; return; }
    if (aideStep(state, plan)) { trainRest = 0; return true; }
    if (stuck) {
      const soon = Math.min(...state.eggs.map(egg => egg.at || Infinity));
      note = '孵化器满了' + (Number.isFinite(soon) && soon > Date.now() ? '，' + span(soon - Date.now()) + '后孵好最早的一颗' : '') + (aideNote ? '。' + aideNote : '');
      return giveBack(state, runs.filter(x => x.account === account && first > x.k));
    }
    if (!state.ditto) {
      note = settings.combo === 'train' ? '现在放的是只练级的组合，不下蛋' : aideNote || (settings.combo === 'own' ? '您搭的组合里没有百变怪，不下蛋' : '没有可用的百变怪，请检查仓库、队伍、预设和排班');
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
    note = soon ? (soon.index ? '再过 ' + soon.index + ' 颗，第 ' + (soon.index + 1) + ' 颗是' : '下一颗就是') + '闪光' + soon.name : '后面 12 颗里没有能闪的，先不动亲代';
    if (aideNote) note += '。' + aideNote;
  }
  // 换上去的下完蛋了，把原来那只换回来
  function giveBack(state, ended) {
    const inPen = uid => state.mons.some(x => x.uid === uid);
    // 原来那只正替别的位置下蛋时，先把那个位置换回去，它才空得出来
    const over = ended.find(x => !inPen(x.out)) || ended[0];
    if (!over) return false;
    saveRuns(runs.filter(x => x !== over));
    return !inPen(over.uid) || inPen(over.out) || acting(state)({act:'swap', uid:over.out, out:over.uid}, '蛋下好了，换回' + over.outName);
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
    if (mine.account !== eggs.account) mine = {account:eggs.account, uids:[]};
    const reply = call('pen-train', {account:eggs.account, wide:train.wide, more:train.more, picks:picks.account === eggs.account ? picks.uids : [], mine:mine.uids, guard:[...stays, ...runs.filter(x => x.account === eggs.account).flatMap(x => [x.uid, x.out])], apply:true}), {next, working = [], best, stuck = [], dull = []} = reply;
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
      // 放不进去就隔十分钟再试，不一直重来
      trainNote = who(next) + '没放进去：' + reply.error + ' 十分钟后再试';
      trainRest = Date.now() + 600000;
      return false;
    }
    trainNote = (working.length ? '正在练：' + working.map(x => who(x) + (x.by ? '（' + x.by + '替它）' : '')).join('、') : reply.list ? reply.all && !reply.left ? '名单里的都练满了' : '名单里的还没轮到' : train.wide ? '没有还能练的了' : '有等阶的异色都练满了') + (best ? '。还有 ' + best + ' 只排着' : '') +
      (stuck.length ? '。' + stuck.slice(0, 3).join('、') + (stuck.length > 3 ? '等 ' + stuck.length + ' 只' : '') + (reply.list ? '，空出来再练' : '在队伍或保留名单里，又没有同家族的能替它，先不动') : '') +
      (dull.length ? '。' + dull.slice(0, 2).map(x => '异色' + x.name + '在' + x.why).join('、') + '，先放普通的' : '') + '。';
    return false;
  }

  async function tick() {
    let keeps = settings.on && Date.now() >= restUntil;
    // 里面有谁练满了、玩家动过培育屋，不等下一轮，马上看
    if (train.on && !busy && !document.hidden && Date.now() < trainRest) try { const now = call('pen-sign', {}); if (now !== penSeen) { penSeen = now; trainRest = 0; } } catch { /* 等游戏准备好 */ }
    const trains = train.on && Date.now() >= trainRest, hopes = settings.wish && Date.now() >= wishRest;
    const hasLoan=Object.keys(loans).length>0;
    if (busy || !hasLoan && (document.hidden || !keeps && !trains && !hopes && !stay)) return;
    busy = true;
    try {
      await ready;
      if (!await checkLoan() || document.hidden) return;
      keeps=settings.on && Date.now()>=restUntil;
      if (hopes) { const {state} = look(1); if (!state.busy && !state.server) wishStep(state); }
      // 做成一步就接着做下一步，不等下一轮；中间让页面喘口气
      for (let i = 0; i < 40 && keeps && settings.on && await step(); i++) await new Promise(resolve => setTimeout(resolve, 80));
      // 关了托管，为留蛋请出来的也放回去
      if (!settings.on && stay) { const {state} = look(1); if (!state.busy) unpark(state); }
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
  // 接下来 40 颗，一颗一格：异色亲代就闪、还要放异色百变怪、还要喂靛莓果
  function cellsOf(state) {
    const {parent, plain} = state.base, best = state.sdBest, all = state.next.flatMap((row, lay) => [{k:row.k, roll:row.roll, lay}, ...row.twin ? [{k:row.twin.k, roll:row.twin.roll, lay, twin:true}] : []]).slice(0, 40);
    return all.map((x, i) => ({...x, n:i + 1, kind:x.roll < parent ? 'sure' : x.roll < parent * best ? 'pal' : x.roll < parent * best * state.rates.berry ? 'berry' : '', any:x.roll < plain}));
  }
  function read() {
    let view = {};
    keepGot(3000);
    try {
      const {state, plan, pace} = look(40), now = secondOf(state), {rows, row, list, boost} = wanted(state);
      const open=new Set(state.parents.filter(p=>!p.dup).map(p=>p.fam));
      const shiny=state.parents.filter(p=>p.shiny && !p.dup);
      view = {plan, pace:{...pace, at:undefined}, state:{...state, parents:undefined, next:undefined}, cells:cellsOf(state), turns:state.next.map(x => x.turn), wish:call('wish-state', {count:20}), kinds,
        house:{rows, now:row?.key || '', using:state.aides, list, boost:!!boost, second:now, note:aideNote, hopes:wishNote},
        shinyParents:shiny.map(p=>p.fam),borrowable:shiny.filter(p=>p.borrow).map(p=>p.fam),
        have:state.parents.map(p=>p.fam),full:state.parents.filter(p=>p.dup&&!open.has(p.fam)).map(p=>p.fam),taken:state.taken || {}};
    } catch (error) { view = {error:error.message}; }
    return {settings, note, train:{...train, note:trainNote}, wished, log:done.slice(0, 12), got:got.list.slice(0, 40), hot:hotList(), ...view};
  }
  function handle(request) {
    if (request.type === 'mega-egg-read') return read();
    if (request.type === 'mega-egg-got-clear') { got = {...got, clearedAt:Date.now(), list:[]}; return saveGot().then(() => ({ok:true})); }
    if (request.type === 'mega-egg-catalog') return {list:call('catalog')};
    if (request.type === 'mega-egg-market') return {at:Date.now(), tiers:call('market', {only:'egg'})};
    if (request.type === 'mega-egg-action') {
      const {account, ...patch} = request.patch || {};
      // 第一次打开时就按自动挑
      return save({...patch, ...patch.on && {account:null, combo:patch.combo || settings.combo || 'auto'}}).then(() => ({ok:true}));
    }
    if (request.type === 'mega-egg-wish-now') { const {state} = look(1), info = call('wish-state', {count:1}); return Promise.resolve(call('wish-make', {account:state.account, made:info.made})).then(reply => { if (reply.ok) wished = [{at:Date.now(), ...reply.gift}, ...wished].slice(0, 10); return reply; }); }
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
  globalThis.SpiderEggKeeper = {borrowing:()=>taking||!!loans[loanAccount],decide, levelOf, cellsOf, wanted, worth, placeFor, timeline, tick, parentsLog, training:() => ({...train, note:trainNote}), get note() { return note; }, get log() { return done; }};
})();
