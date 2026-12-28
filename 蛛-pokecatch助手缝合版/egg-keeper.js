// 孵蛋托管：只在会闪的那颗蛋之前换亲代、喂靛莓果，让它落到愿望单上。用游戏自己的功能，不用打开培育屋
(() => {
  'use strict';
  if (globalThis.SpiderEggRequest) return;
  const SETTINGS = 'spiderEggKeepV1', RUN = 'spiderEggKeepRunV1', STAY = 'spiderEggStayV1', WISH = SpiderWish.KEYS.egg, HOUR = 3600000;
  const DEFAULTS = {on:false, account:null, feed:false, keep:5, back:true, hatch:false, speed:false, speedKeep:20, swapIn:false, within:6};
  // stay：替玩家换进百变怪和亲代时，记下培育屋原来是哪几只、等的是第几颗蛋
  let stay = null;
  let settings = {...DEFAULTS}, wishes = [], runs = [], note = '', busy = false, hot = {at:0, list:[]}, done = [], restUntil = 0, hatching = new Set(), sped = 0, laidEggs = 0;
  const ready = chrome.storage.local.get([SETTINGS, RUN, STAY, WISH]).then(saved => {
    apply(saved[SETTINGS]);
    runs = Array.isArray(saved[RUN]) ? saved[RUN] : [];
    stay = Array.isArray(saved[STAY]?.before) ? saved[STAY] : null;
    wishes = SpiderWish.clean(saved[WISH]);
  }).catch(() => {});
  function apply(value) {
    const next = {...DEFAULTS, ...value};
    settings = {on:next.on === true, account:next.account || null, feed:next.feed === true, back:next.back !== false, hatch:next.hatch === true, speed:next.speed === true, swapIn:next.swapIn === true, within:Math.min(24, Math.max(1, Math.floor(Number(next.within)) || 6)),
      speedKeep:Math.min(9999, Math.max(0, Math.floor(Number(next.speedKeep)) || 0)), keep:Math.min(999, Math.max(0, Math.floor(Number(next.keep)) || 0))};
    if (!settings.on) note = '';
    restUntil = 0;
  }
  const save = patch => { apply({...settings, ...patch}); return chrome.storage.local.set({[SETTINGS]:settings}).catch(() => {}); };
  const saveStay = value => { stay = value; void chrome.storage.local.set({[STAY]:stay}).catch(() => {}); };
  const saveRuns = value => { runs = value; void chrome.storage.local.set({[RUN]:runs}).catch(() => {}); };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[SETTINGS]) apply(changes[SETTINGS].newValue);
    if (changes[WISH]) { wishes = SpiderWish.clean(changes[WISH].newValue); restUntil = 0; }
    if (changes.spiderStopAllTasksAt?.newValue && settings.on) { log('全部停止'); void save({on:false}); }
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
  function decide(state, wishes, {feed, keep}, hotList) {
    // 孵化器里等着的异色蛋也算有了，不再给同一家族
    const laying = state.mons.filter(x => x.lays), used = new Set(state.eggs.filter(x => x.shiny).map(x => x.fam)), parents = state.parents || [];
    let spare = state.berries - keep;
    const hasShiny = wish => parents.some(x => x.shiny && SpiderWish.match(wish, x, hotList));
    return state.next.map(({k, roll, turn}, i) => {
      let level = levelOf(roll, state.rates);
      // 喂果谁下都闪的，用异色亲代不喂果也会闪。不能喂果，或者愿望单里都有异色亲代了，就改用异色亲代；
      // 能喂果时留给还没有异色亲代的，它们只有这种蛋才下得出
      const shinyFor = wish => parents.some(x => x.shiny && !x.dup && !used.has(x.fam) && SpiderWish.match(wish, x, hotList));
      if (level === 'anyBerry' && roll < state.rates.parent && state.bx <= i && wishes.some(shinyFor) && (!feed || spare <= 0 || wishes.every(shinyFor))) level = 'shiny';
      const needs = level.startsWith('shiny'), berry = level.endsWith('Berry');
      const eats = berry && state.bx <= i, row = {k, index:i, level, at:Date.now() + state.left + i * state.each, feed:false, move:null, result:'none', name:''};
      if (!level) return row;
      const slot = laying.length ? Math.floor(turn * laying.length) : 0, who = laying[slot];
      row.result = berry ? 'berry' : 'yes';
      if (eats && (!feed || spare <= 0)) { row.why = !feed ? '没允许喂靛莓果' : '靛莓果不够'; return row; }
      if (!who && !state.room) { row.why = '培育屋没有空位放亲代'; return row; }
      // 谁下都闪的蛋很少，先留给还没有异色亲代的
      const order = needs ? wishes : [...wishes.filter(x => !hasShiny(x)), ...wishes.filter(hasShiny)];
      for (const wish of order) {
        // 轮到的那只正好合适，就不用动
        const suits = x => who && x.id === who.egg && (who.shiny || !needs);
        const [best] = parents.filter(x => SpiderWish.match(wish, x, hotList) && !x.dup && !used.has(x.fam) && (x.shiny || !needs))
          .sort((x, y) => (wish.hot ? hotList.indexOf(x.fam) - hotList.indexOf(y.fam) : tier(x) - tier(y)) || Number(suits(y)) - Number(suits(x)) || Number(y.inPen) - Number(x.inPen) || x.id - y.id);
        if (!best) continue;
        used.add(best.fam);
        if (!suits(best)) row.move = {uid:best.uid, name:best.monName, shiny:best.shiny, slot, out:who?.uid || null, outName:who?.name || '', inPen:best.inPen};
        return Object.assign(row, {id:best.id, name:best.name, wish:SpiderWish.label(wish), feed:eats && spare-- > 0});
      }
      // 愿望单都不合适：不换亲代。原来就会闪、又不算重复的，还是值得喂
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
  const look = count => {
    const state = call('egg-state', {count, parents:true});
    // 培育屋里没有百变怪、又准许自己换上：按「换上以后」来排
    const seen = !state.ditto && settings.swapIn ? {...state, room:true, mons:[]} : state;
    return {state, plan:decide(seen, wishes, settings, hotList())};
  };

  // 喂哪几个：从大到小喂不浪费的，最后不到一个的零头也喂一个最小的，直接下蛋
  function speedPlan(list, left) {
    const stock = (list || []).map(x => ({key:x.key, ms:x.minutes * 60000, free:x.have - settings.speedKeep})).filter(x => x.free > 0).sort((x, y) => y.ms - x.ms), out = [];
    for (const berry of stock) while (berry.free > 0 && berry.ms <= left) { out.push(berry.key); berry.free--; left -= berry.ms; }
    const last = left > 0 && stock.filter(x => x.free > 0).at(-1);
    if (last) out.push(last.key);
    return out;
  }

  /* ---------- 没有百变怪时：换上百变怪和亲代，孵完再把原来吃经验的换回去 ---------- */
  const acting = state => (args, text) => {
    const result = call('egg-do', {account:state.account, first:state.first, ...args});
    log(result.ok ? text : text + '：没成功，' + result.text);
    if (!result.ok) restUntil = Date.now() + 60000;
    return result.ok;
  };
  function bringIn(state, plan) {
    if (state.full) { note = '孵化器满了，先不换百变怪'; return; }
    const target = plan.slice(0, settings.within).find(row => row.name && row.move && !(stay?.skip === row.k));
    if (!target) { note = '后面 ' + settings.within + ' 颗里没有想要的闪光，先让它们吃经验'; restUntil = Date.now() + 15000; return; }
    const [ditto] = state.dittos, parent = target.move, before = state.mons.map(x => x.uid), act = acting(state);
    if (!ditto) { note = '想孵' + target.name + '，但仓库里没有能用的百变怪（在队伍、预设或今天排班里的不动）'; restUntil = Date.now() + 15000; return; }
    // 位置不够才换下来：先换已经满级、吃不到经验的，再换等级高的
    const free = Math.max(0, state.slots - state.mons.length), need = parent.inPen ? 1 : 2;
    const out = state.mons.filter(x => x.uid !== parent.uid).sort((x, y) => Number(y.top) - Number(x.top) || y.level - x.level).slice(0, Math.max(0, need - free));
    if (out.length + free < need) { note = '培育屋位置不够放百变怪和亲代'; restUntil = Date.now() + 60000; return; }
    saveStay({account:state.account, before, k:target.k, name:target.name});
    const enter = (uid, name) => { const old = out.shift(); return act(old ? {act:'swap', uid, out:old.uid} : {act:'put', uid}, '为了孵' + target.name + '，放入' + name + (old ? '，' + old.name + '先出来' : '')); };
    if (!enter(ditto, '百变怪')) { saveStay(null); return; }
    return parent.inPen || enter(parent.uid, (parent.shiny ? '异色' : '') + parent.name);
  }
  function putBack(state) {
    const {before} = stay, act = acting(state), here = new Set(state.mons.map(x => x.uid)), extra = state.mons.filter(x => !before.includes(x.uid));
    const missing = before.filter(uid => !here.has(uid));
    for (const mon of extra) {
      let done = false;
      while (!done && missing.length) done = act({act:'swap', uid:missing.shift(), out:mon.uid}, '孵完了，' + mon.name + '出来，换回原来的');
      if (!done) act({act:'take', uid:mon.uid}, '孵完了，' + mon.name + '出来');
    }
    saveRuns(runs.filter(x => x.account !== state.account));
    saveStay(null);
    restUntil = 0;
    return true;
  }

  /* ---------- 托管 ---------- */
  function step() {
    const {state, plan} = look(12), {account, first} = state;
    if (settings.account && settings.account !== account) { log('换了存档，托管已关'); void save({on:false}); return; }
    if (!settings.account) void save({account});
    if (state.server) { note = '现在由游戏服务器决定蛋闪不闪，没法预测，托管先停着'; return; }
    if (state.busy) { note = state.busy === 'tab' ? '游戏已在别的页面打开，这里先停着' : '游戏正在补算离开期间的进度'; return; }
    for (const uid of hatching) if (!state.eggs.some(egg => egg.uid === uid)) hatching.delete(uid);
    const ripe = settings.hatch && state.eggs.find(egg => egg.ready && !hatching.has(egg.uid));
    if (stay && stay.account === account && !stay.skip) {
      // 玩家自己把百变怪拿走了：这一颗就不再替他换
      if (!state.ditto) saveStay({...stay, skip:stay.k});
      else if (first > stay.k) {
        // 紧接着还有想要的就接着孵，不来回换；孵化器满了下不了蛋，就先换回去吃经验
        const more = !state.full && plan.slice(0, settings.within).find(row => row.name);
        if (more) saveStay({...stay, k:more.k, name:more.name}); else return putBack(state);
      }
    }
    if (ripe) { hatching.add(ripe.uid); if (call('egg-do', {account, first, act:'hatch', uid:ripe.uid}).ok) log('打开了 1 颗孵好的蛋'); return; }
    if (!state.ditto) {
      if (settings.swapIn) return bringIn(state, plan);
      note = '培育屋里没有百变怪，不会下蛋。想让插件自己换上，打开下面的「没有百变怪时自己换上」';
      return;
    }
    if (state.full) { note = '孵化器满了，打开孵好的蛋以后才会继续下蛋'; return; }
    const [next] = plan;
    // 马上就要下蛋了，等它下完再看
    if (state.left < 4000) return;
    const act = acting(state);
    const {move} = next;
    if (move) {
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
    if (settings.speed) {
      const berries = speedPlan(state.speed, state.left);
      if (berries.length) {
        const {ok, fed, laid} = call('egg-do', {account, first, act:'speed', berries});
        if (!ok) { restUntil = Date.now() + 60000; return; }
        sped += Math.min(state.left / 60000, berries.slice(0, fed).reduce((sum, key) => sum + state.speed.find(x => x.key === key).minutes, 0));
        if (laid) laidEggs++;
        note = laid ? '喂了 ' + fed + ' 个加速果，蛋下来了' : '喂了 ' + fed + ' 个加速果';
        return true;
      }
    }
    if (sped) { log('喂加速果' + (laidEggs ? '下了 ' + laidEggs + ' 颗蛋' : '') + '，一共省了 ' + (sped >= 90 ? (sped / 60).toFixed(1).replace('.0', '') + ' 小时' : Math.round(sped) + ' 分钟')); sped = laidEggs = 0; }
    // 没事可做就歇一会儿再看
    restUntil = Date.now() + 15000;
    const soon = plan.find(row => row.name);
    note = soon ? (soon.index ? '再过 ' + soon.index + ' 颗，第 ' + (soon.index + 1) + ' 颗是' : '下一颗就是') + '闪光' + soon.name : '后面 12 颗里没有能闪的，先不动亲代';
  }
  async function tick() {
    // 关掉托管时，要是还占着原来吃经验的位置，先换回去
    const owed = !settings.on || !settings.swapIn;
    if (busy || !settings.on && !(stay && !stay.skip) || document.hidden || Date.now() < restUntil) return;
    busy = true;
    try {
      await ready;
      if (owed && stay && !stay.skip) {
        const {state} = look(1);
        if (state.account === stay.account && !state.busy) { if (state.ditto) putBack(state); else saveStay(null); }
      }
      // 做成一步就接着做下一步，不等下一轮；中间让页面喘口气
      for (let i = 0; i < 40 && settings.on && step(); i++) await new Promise(resolve => setTimeout(resolve, 80));
    }
    catch (error) { note = error.message; }
    finally { busy = false; }
  }
  setInterval(() => void tick(), 3000);

  /* ---------- 面板要的数据 ---------- */
  function read() {
    let view = {};
    try {
      const {state, plan} = look(24);
      view = {plan, state:{...state, parents:undefined, next:undefined},
        shinyParents:state.parents.filter(x => x.shiny).map(x => x.fam), have:state.parents.map(x => x.fam), full:state.parents.filter(x => x.dup).map(x => x.fam), taken:state.taken || {}};
    } catch (error) { view = {error:error.message}; }
    return {settings, note, log:done.slice(0, 12), hot:hotList(), ...view};
  }
  function handle(request) {
    if (request.type === 'mega-egg-dock') return globalThis.SpiderEggDock?.() || {html:''};
    if (request.type === 'mega-egg-read') return read();
    if (request.type === 'mega-egg-catalog') return {list:call('catalog')};
    if (request.type === 'mega-egg-market') return {at:Date.now(), tiers:call('market', {only:'egg'})};
    if (request.type === 'mega-egg-action') {
      const {account, ...patch} = request.patch || {};
      return save(patch.on ? {...patch, account:null} : patch).then(() => ({ok:true}));
    }
    return {error:'未知操作'};
  }
  globalThis.SpiderEggRequest = request => { try { return handle(request); } catch (error) { return {error:error.message}; } };
  // 总览的「后台任务」用
  (globalThis.SpiderTaskHooks ||= {}).egg = {
    name:'孵蛋托管', background:true,
    state:() => ({on:settings.on, note:settings.on ? note || '正在看下一颗蛋' : '只在会闪的蛋之前换亲代，让它落到愿望单上'}),
    set:on => save(on ? {on, account:null} : {on}).then(() => ''),
  };
  // 日志用：哪些家族有异色亲代，哪些有异色却用不上、为什么
  function parentsLog() {
    try {
      const {parents, taken} = call('egg-state', {count:0, parents:true});
      return {shiny:parents.filter(x => x.shiny).map(x => x.fam + ':' + x.monName + (x.dup ? '(已集齐)' : '')), cannot:Object.entries(taken || {}).map(([fam, x]) => fam + ':' + x.name + x.text)};
    } catch (error) { return {error:error.message}; }
  }
  globalThis.SpiderEggKeeper = {decide, levelOf, placeFor, tick, parentsLog, get note() { return note; }, get log() { return done; }};
})();
