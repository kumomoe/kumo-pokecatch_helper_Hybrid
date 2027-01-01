// 宝石页在游戏页里的部分：读仓库、按确认过的清单合成、升阶。都调用游戏自己的函数
(() => {
  'use strict';

  const Plan = window.SpiderGemPlan, { add, ready, blocked } = window.SpiderMainOps;
  const accountOf = save => save.trainer.id + ':' + save.trainer.since;
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));

  function read(ns) {
    const game = ns.Game, under = ns.Underground;
    const gems = {};
    for (const [key, n] of Object.entries(game.S.under?.gems || {})) if (n > 0) gems[key] = Math.floor(n);
    const canFuse = key => under.fuseCost(key) === Plan.COST && !!under.fuseTo(key);
    const rankOf = uid => { const mon = game.ownedMons().find(item => item.uid === uid); return mon ? game.rankOf(mon) : null; };
    return { game, under, gems, canFuse, rankOf, account: accountOf(game.S), holds: Plan.readHolds(accountOf(game.S)) };
  }
  const freeGems = (state, uid) => Plan.minus(state.gems, Plan.reserved(state.holds, state.rankOf, uid));

  function list(options, ns) {
    if (!ns) return { error: '等待游戏载入仓库。' };
    const state = read(ns), { game, under } = state, inBag = new Set(game.S.mons);
    const fusable = new Set(), asked = new Set(), mons = [];
    for (const mon of game.ownedMons()) {
      const dex = game.DEX[mon.id];
      if (!dex) continue;
      const keys = under.gemKeys(mon.id);
      for (const key of keys) for (const tier of [0, 1]) {
        const low = key.split(':')[0] + ':' + tier;
        // 问一次游戏要把图鉴翻一遍，同一种只问一次
        if (asked.has(low)) continue;
        asked.add(low);
        if (state.canFuse(low)) fusable.add(low);
      }
      mons.push({
        uid: mon.uid, id: mon.id, name: dex.name, types: dex.types, keys, shiny: !!mon.shiny, fav: !!mon.fav, legend: !!game.isLegend(mon.id),
        level: mon.level, rank: game.rankOf(mon), away: !inBag.has(mon), evolves: !game.rankOf(mon) && !!(ns.EVOLUTIONS?.[mon.id] || []).length,
      });
    }
    mons.sort((a, b) => b.fav - a.fav || b.shiny - a.shiny || b.legend - a.legend || b.rank - a.rank || b.level - a.level || a.id - b.id);
    const holds = {};
    for (const [uid, hold] of Object.entries(state.holds)) {
      const rank = state.rankOf(uid);
      if (rank != null && rank < hold.target) holds[uid] = { target: hold.target, use: hold.use };
    }
    return { mons, gems: state.gems, fusable: [...fusable], holds, maxLevel: ns.CONFIG.MAX_LEVEL, maxRank: ns.CONFIG.UNDERGROUND.RANK_MAX, stat: ns.CONFIG.UNDERGROUND.RANK_STAT };
  }

  const same = (a, b) => JSON.stringify(a.map(({ key, n }) => [key, n])) === JSON.stringify(b.map(({ key, n }) => [key, n]));
  function planFor(state, mon, target) {
    return Plan.plan(state.under.gemKeys(mon.id), Plan.need(state.game.rankOf(mon), target), freeGems(state, mon.uid), state.canFuse);
  }

  let busy = false;
  async function make({ uid, target, make: agreed }, ns) {
    const stop = busy ? '上一次合成还没结束。' : blocked(ns);
    if (stop) return { error: stop };
    const before = read(ns), mon = before.game.ownedMons().find(item => item.uid === uid);
    if (!mon) return { error: '没有找到这只精灵。' };
    const plan = planFor(before, mon, target);
    // 清单和刚才确认的不一样，说明宝石或阶数变过
    if (plan.lack || !plan.make.length || !same(plan.make, agreed)) return { error: '宝石数量刚刚变过，请看一下新的清单再点。', changed: true };
    busy = true;
    let made = 0;
    try {
      for (const { key, to, n } of plan.make) {
        const why = blocked(ready());
        if (why) throw Error(why);
        const gems = ns.Game.S.under.gems, was = gems[key] || 0, had = gems[to] || 0;
        if (was < n * Plan.COST) throw Error('「' + Plan.nameOf(key) + '」不够了');
        const result = ns.Underground.fuseGems(key, n);
        if (result?.key !== to || result.n !== n || (gems[key] || 0) !== was - n * Plan.COST || (gems[to] || 0) !== had + n) throw Error('游戏没有按清单合成');
        made += n;
        await pause(450 + Math.random() * 350);
      }
      const holds = Plan.readHolds(before.account);
      holds[uid] = { target, use: plan.use };
      Plan.writeHolds(before.account, holds);
      return { made };
    } catch (error) {
      return { error: String(error?.message || error) + (made ? '。已经合了 ' + made + ' 颗' : ''), changed: true };
    } finally {
      busy = false;
      ns.App.refresh();
    }
  }

  // 批量合成：一次合一种，合之前之后都核对数量
  function fuse({ key, n }, ns) {
    const stop = busy ? '正在合成，请稍候。' : blocked(ns);
    if (stop) return { error: stop };
    const gems = ns.Game.S.under?.gems || {}, was = gems[key] || 0, to = ns.Underground.fuseTo(key), had = gems[to] || 0;
    if (!to || !(n > 0) || was < n * Plan.COST) return { error: '「' + Plan.nameOf(key) + '」不够了' };
    const result = ns.Underground.fuseGems(key, n);
    if (result?.key !== to || (gems[key] || 0) !== was - n * Plan.COST || (gems[to] || 0) !== had + n) return { error: '游戏没有按清单合成' };
    if (ns.App.current === 'underground') ns.App.refresh();
    return { made: n };
  }

  function rankUp({ uid, rank, use }, ns) {
    const stop = busy ? '正在合成，请稍候。' : blocked(ns);
    if (stop) return { error: stop };
    const state = read(ns), mon = state.game.getMon(uid);
    if (!mon) return { error: '这只精灵现在不在电脑或队伍里。' };
    if (state.game.rankOf(mon) !== rank) return { error: '阶数刚刚变过，请刷新后再点。', changed: true };
    const why = state.under.rankOf(mon).why;
    if (why) return { error: why };
    const free = freeGems(state, uid);
    if (Object.entries(use).some(([key, n]) => n > (free[key] || 0))) return { error: '宝石数量刚刚变过，请刷新后再点。', changed: true };
    const done = state.under.rankUp(uid, use);
    if (!done) return { error: '游戏没有接受这次升阶。' };
    const holds = Plan.readHolds(state.account), hold = holds[uid];
    if (hold) {
      if (done.rank >= hold.target) delete holds[uid];
      else hold.use = Plan.holdNow(hold, done.rank);
      Plan.writeHolds(state.account, holds);
    }
    // 和游戏自己的升阶按钮做一样的刷新
    ns.App.refresh();
    ns.Screens.adventure?.refreshTeam?.();
    ns.Screens.gems?.drain?.(true);
    return { rank: done.rank };
  }

  function release({ uid }, ns) {
    if (!ns) return { error: '等待游戏载入。' };
    const account = accountOf(ns.Game.S), holds = Plan.readHolds(account);
    delete holds[uid];
    Plan.writeHolds(account, holds);
    return { ok: true };
  }

  add({ 'gem-list': list, 'gem-make': make, 'gem-fuse': fuse, 'gem-rank-up': rankUp, 'gem-release': release });

  /* ---------- 游戏自己的精灵详情页：宝石不够但合得出来时，在「升阶」旁边加一个按钮 ---------- */
  const lines = (title, rows) => '<b>' + title + '</b><br>' + rows.join('<br>');
  function describe(state, plan, rank) {
    const after = { ...state.gems }, touched = [];
    const move = (key, n) => { after[key] = (after[key] || 0) + n; if (!touched.includes(key)) touched.push(key); };
    for (const { key, to, n } of plan.make) { move(key, -n * Plan.COST); move(to, n); }
    for (const [key, n] of Object.entries(plan.use)) move(key, -n);
    return lines('合成', plan.make.map(({ key, to, n }) => n * Plan.COST + ' 颗' + Plan.nameOf(key) + ' → ' + n + ' 颗' + Plan.nameOf(to)))
      + '<br><br>' + lines('升到 ' + rank + ' 阶用掉', Object.entries(plan.use).map(([key, n]) => n + ' 颗' + Plan.nameOf(key)))
      + '<br><br>' + lines('做完还剩', touched.map(key => Plan.nameOf(key) + ' ' + after[key] + ' 颗'));
  }
  // 卡片上没有写是哪一只，用能力条的数字和各项记录去对；对不出唯一一只就不加按钮
  function whichMon(ns, card) {
    const box = document.createElement('div');
    const text = html => { box.innerHTML = html; return box.textContent; };
    const shown = card.querySelector('.stats-slot')?.textContent, fav = card.querySelector('.dc-fav')?.getAttribute('aria-pressed') === 'true';
    const found = ns.Game.S.mons.filter(mon => mon.level >= ns.CONFIG.MAX_LEVEL && !!mon.fav === fav && text(ns.UI.statBars(mon.id, mon)) === shown);
    return found.length === 1 ? found[0] : null;
  }
  function offer(card) {
    const native = card.querySelector('.rk-btn');
    if (!native?.disabled || card.querySelector('.spider-rank-make')) return;
    const ns = ready(), mon = ns && whichMon(ns, card);
    if (!mon) return;
    const state = read(ns), rank = state.game.rankOf(mon) + 1, plan = planFor(state, mon, rank);
    if (plan.lack || !plan.make.length) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'btn small gold spider-rank-make';
    button.textContent = '合成宝石并提升等阶';
    button.style.cssText = 'grid-column:1/-1;width:100%';
    button.onclick = async () => {
      card.querySelector('.dc-x')?.click();
      const sure = await ns.UI.confirm(describe(state, plan, rank) + '<br><br><small>升阶后等级回到 5，不能再进化。</small>', '合成并升阶', 'gold');
      if (!sure) return void ns.UI.monDetail(mon.uid);
      const made = await make({ uid: mon.uid, target: rank, make: plan.make }, ready());
      const done = made.error ? made : rankUp({ uid: mon.uid, rank: rank - 1, use: plan.use }, ready());
      ns.UI.toast(done.error || '升到了 ' + rank + ' 阶');
      ns.UI.monDetail(mon.uid);
    };
    (card.querySelector('.rk-why') || native).after(button);
  }
  let waiting = 0;
  function watch() {
    const root = document.getElementById('modal-root');
    if (!root) return void setTimeout(watch, 500);
    new MutationObserver(() => {
      waiting ||= setTimeout(() => {
        waiting = 0;
        const card = root.querySelector('.mon-card');
        if (card) try { offer(card); } catch {}
      }, 120);
    }).observe(root, { childList: true, subtree: true });
  }
  watch();
})();
