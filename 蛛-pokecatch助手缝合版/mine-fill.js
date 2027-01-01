// 队伍里的精灵被派去挖矿：派走时补一只最强的到同一个位置，回来后换回原位。
// 管的队伍：冒险队伍、正在打的首领／联盟／团体战的队伍；队伍预设只在回来后还原，不补人。
// 每派走一只记一条，存在 localStorage，刷新、关掉网页都接得上。玩家自己又改过队伍的，就按玩家的来
(() => {
  'use strict';
  if (window.SpiderMineFill) return;
  const KEY = 'spiderMineFill', SIZE = 6, KEEP = 3 * 86400000;
  const ns = () => window.__SPIDER_ROAD_NS__ || null;
  const who = S => S.trainer ? [S.trainer.id, S.trainer.since].join(':') : '';
  let sending = 0;   // 正在派：人还在仓库里，先别当成已经回来了
  let rows = [], account = '', seen = new Set(), back = new Map();
  function load(S) {
    const id = who(S);
    if (id === account) return;
    account = id; rows = []; seen = new Set(); back = new Map();
    try { const saved = JSON.parse(localStorage.getItem(KEY)); if (saved?.who === id) rows = saved.rows.filter(row => row?.uid && Date.now() - row.at < KEEP); } catch { /* 没存过 */ }
  }
  const save = () => { try { if (rows.length) localStorage.setItem(KEY, JSON.stringify({ who: account, rows })); else localStorage.removeItem(KEY); } catch { /* 存不下就只管这一次打开 */ } };
  const sideOf = S => S.link?.side || '', slots = S => S.under?.slots || [];
  // 现在上场的是哪支专门的队伍：首领、联盟、团体战。平时冒险用的是冒险队伍，返回空
  function fighting(N) {
    const { adv, eventTeams = {} } = N.Game.S;
    if (!adv || adv.tower) return '';
    const key = adv.event ? adv.event.raid ? N.Raids.teamKey(adv.event.reg) : adv.event.id : adv.league ? 'league:' + adv.league.reg : adv.zone ? 'zone:' + adv.zone.id : '';
    return key && eventTeams[key]?.length ? key : '';
  }
  const listOf = (S, row) => row.list === 'team' ? row.side === sideOf(S) ? S.team : S.link?.stash?.team
    : row.list === 'set' ? (row.side === sideOf(S) ? S.teamSets : S.link?.stash?.teamSets)?.list?.[row.key] : S.eventTeams?.[row.key];

  /* ---------- 派走之前记下来 ---------- */
  // uids：要派走的。队伍里有插件补上的那只又要派走时，不另记，等会儿给原来那条换一只来补
  function before(uids) {
    const N = ns(); if (!N) return;
    const S = N.Game.S, side = sideOf(S), train = window.SpiderTrainTeam, own = window.SpiderRoamTeam?.(), fight = fighting(N);
    load(S);
    sending = Date.now();
    const note = (list, key, team, how = {}) => {
      for (const uid of uids) {
        const slot = team?.indexOf(uid) ?? -1;
        if (slot < 0) continue;
        const mine = rows.find(row => row.list === list && row.key === key && row.sub === uid);
        if (mine) { mine.sub = ''; continue; }
        rows = rows.filter(row => !(row.uid === uid && row.list === list && row.key === key));
        rows.push({ uid, list, key, side, slot, size: team.length, sub: '', at: Date.now(), ...how });
      }
    };
    // 练级、追游走神兽时，原来的队伍收在一边，等它放回来再补。临时上场的那几只（guest）只管到练级结束
    if (!own) for (const uid of uids) note('team', '', S.team.map(x => x === uid ? x : ''), train ? train.includes(uid) ? { trained: true } : { guest: true } : {});
    for (const kept of [train, own]) if (kept) note('team', '', kept.map(uid => !own && S.team.includes(uid) ? '' : uid), { held: true });
    if (fight) note('event', fight, S.eventTeams[fight]);
    presets(S, uids);
    save();
  }
  function presets(S, uids) {
    for (const [side, sets] of [[sideOf(S), S.teamSets], [sideOf(S) === 'to' ? 'from' : 'to', S.link?.stash?.teamSets]]) for (const [key, team] of (sets?.list || []).entries()) for (const uid of uids) {
      const slot = team?.indexOf(uid) ?? -1;
      if (slot >= 0 && !rows.some(row => row.uid === uid && row.list === 'set' && row.key === key && row.side === side)) rows.push({ uid, list: 'set', key, side, slot, size: team.length, sub: '', at: Date.now(), was: [...team] });
    }
  }

  /* ---------- 补位 ---------- */
  const power = (G, mon) => (G.statTotal?.(mon) || Object.values(G.DEX[mon.id]?.stats || {}).reduce((sum, x) => sum + x, 0)) * 1.15 ** (G.rankOf?.(mon) || 0) * mon.level;
  function pick(N, team, row, going = []) {
    const { Game: G } = N, S = G.S, busy = new Set([...window.SpiderMineReservedUids?.() || [], ...window.SpiderEggHeld || [], ...team, ...going, S.buddy?.uid]);
    const zone = /^zone:(.+)/.exec(row.key)?.[1], league = /^league:(.+)/.exec(row.key)?.[1], elite = row.list === 'event' && (zone || league) && G.eliteTeam;
    // 首领、联盟、团体战一队只能有一只传说的宝可梦
    const one = row.list === 'event' && team.some(uid => G.isLegend(G.getMon(uid)?.id));
    const fits = mon => !busy.has(mon.uid) && !(one && G.isLegend(mon.id)) && !mon.lent && mon.id !== G.DITTO && mon.level > 1 && !G.holdsOne(team, mon) && !G.can?.(mon, zone ? 'zone' : league ? 'region' : 'adventure', zone ? Number(zone) || zone : league || null)
      && !(elite && G.eliteTeam([...team, mon.uid]).length <= team.length && G.eliteTeam(team).length === team.length);
    return S.mons.filter(fits).sort((a, b) => power(G, b) - power(G, a))[0] || null;
  }
  // 正在用的那份上场名单也跟着补，不用等到下一轮才上场
  function join(N, uid, gone, at, list) {
    const { S, plannedTeam } = N.Game, league = S.adv?.league;
    const put = now => { if (!now?.length || now.includes(uid)) return; const was = now.indexOf(gone); if (was >= 0) now[was] = uid; else if (now.length < SIZE) now.splice(Math.min(at, now.length), 0, uid); };
    if (list !== S.team || plannedTeam?.() === S.team) put(S.road);
    if (league?.team && list === S.eventTeams?.['league:' + league.reg]) put(league.team);
  }
  function fill(N) {
    const { Game: G } = N, S = G.S, fight = fighting(N), named = [];
    // 练级结束时把原来的队伍整个放了回来，补上的那只不在里面了：重新补
    if (!window.SpiderTrainTeam) for (const row of rows) if (row.trained) { delete row.trained; if (row.side === sideOf(S) && !S.team.includes(row.sub)) row.sub = ''; }
    for (const row of [...rows].sort((a, b) => a.slot - b.slot)) {
      if (row.sub || row.list === 'set' || row.side !== sideOf(S) || S.mons.some(mon => mon.uid === row.uid)) continue;
      if (row.list === 'team' && window.SpiderTeamBusy?.()) continue;
      if (row.guest && !window.SpiderTrainTeam) continue;
      if (row.held) { if (window.SpiderTrainTeam?.includes(row.uid)) continue; delete row.held; }
      if (row.list === 'event' && row.key !== fight) continue;
      const list = listOf(S, row);
      // 人数已经够了，说明玩家或者游戏补过了
      if (!list || list.length >= Math.min(SIZE, row.size)) continue;
      const mon = pick(N, list, row);
      if (!mon) continue;
      list.splice(Math.min(row.slot, list.length), 0, mon.uid);
      row.sub = mon.uid;
      join(N, mon.uid, row.uid, row.slot, list);
      named.push([row.uid, mon.uid]);
    }
    return named;
  }
  /* ---------- 回来了，换回原位 ---------- */
  function restore(N) {
    const { Game: G } = N, S = G.S, here = new Set(S.mons.map(mon => mon.uid)), out = new Set(slots(S).flatMap(slot => (slot.mons || []).map(mon => mon?.uid))), named = [];
    let changed = false;
    for (const row of [...rows]) {
      if (out.has(row.uid)) continue;
      const drop = () => { rows = rows.filter(other => other !== row); changed = true; };
      // 不在地下，也不在仓库：换走了、放进培育屋了，不用再等它
      if (!here.has(row.uid)) { if (Date.now() - row.at > 60000) drop(); continue; }
      if (row.list === 'team' && (window.SpiderTeamBusy?.() || row.held && window.SpiderTrainTeam?.includes(row.uid))) continue;
      if (row.list === 'set') { backToSet(S, row); drop(); continue; }
      if (row.guest && !window.SpiderTrainTeam) { drop(); continue; }
      const list = listOf(S, row);
      if (!list) { drop(); continue; }
      const sub = row.sub ? list.indexOf(row.sub) : -1, had = list.indexOf(row.uid);
      // 补上的那只还在：原地换。游戏可能已经把回来的塞到后面了，先拿出来
      if (sub >= 0) {
        if (had >= 0) list.splice(had, 1);
        const at = list.indexOf(row.sub), rest = list.filter(uid => uid !== row.sub);
        if (G.holdsOne(rest, G.getMon(row.uid))) { drop(); continue; }
        list[at] = row.uid;
        const road = S.road?.indexOf(row.sub) ?? -1, run = S.adv?.league?.team?.indexOf(row.sub) ?? -1;
        if (road >= 0 && !S.road.includes(row.uid)) S.road[road] = row.uid;
        if (run >= 0 && !S.adv.league.team.includes(row.uid)) S.adv.league.team[run] = row.uid;
        named.push([row.uid, row.sub]);
      } else if (row.sub) { /* 补上的那只被玩家拿掉了：按玩家的 */ }
      else if (had >= 0) { if (had !== row.slot && row.slot < list.length) { list.splice(had, 1); list.splice(row.slot, 0, row.uid); } }
      else if (list.length < Math.min(SIZE, row.size) && !G.holdsOne(list, G.getMon(row.uid))) list.splice(Math.min(row.slot, list.length), 0, row.uid);
      if (S.teamAway?.[row.key]) { const left = S.teamAway[row.key].filter(([uid]) => uid !== row.uid); if (left.length) S.teamAway[row.key] = left; else delete S.teamAway[row.key]; }
      back.set(row.uid, Date.now());
      drop();
    }
    return { named, changed };
  }
  // 预设：游戏每次载入都会把不在仓库的删掉，回来了照原来的次序放回去。玩家改过这一套的就不动
  function backToSet(S, row) {
    const sets = row.side === sideOf(S) ? S.teamSets : S.link?.stash?.teamSets, now = sets?.list?.[row.key];
    if (!sets?.list || row.key >= sets.list.length) return;
    const subs = new Map(rows.filter(other => other.sub).map(other => [other.sub, other.uid])), list = (now || []).map(uid => subs.get(uid) || uid);
    if (list.includes(row.uid) && now?.includes(row.uid) || list.some(uid => !row.was.includes(uid))) return;
    sets.list[row.key] = row.was.filter(uid => uid === row.uid || list.includes(uid));
  }

  // 两份名单不一样，是不是只因为派去挖矿、补位、换回来。练级靠它分清「玩家自己换过队伍」
  function moved(a, b) {
    const N = ns(); if (!N) return false;
    const S = N.Game.S; load(S);
    const known = new Set([...slots(S).flatMap(slot => slot.mons || []).map(mon => mon?.uid), ...rows.flatMap(row => [row.uid, row.sub]), ...gone, ...back.keys()]);
    const diff = [...a.filter(uid => !b.includes(uid)), ...b.filter(uid => !a.includes(uid))];
    return diff.length > 0 && diff.every(uid => known.has(uid));
  }
  // 补过位、已经换下来的那几只，几分钟内还认得
  let gone = [];
  const nameOf = (G, uid) => { const mon = G.getMon(uid) || slots(G.S).flatMap(slot => slot.mons || []).find(x => x?.uid === uid); return mon ? G.DEX[mon.id]?.name || '#' + mon.id : ''; };
  const tell = detail => window.postMessage({ type: 'spz-ch:mine-fill', ...detail }, location.origin);
  function tick() {
    const N = ns(), S = N?.Game?.S;
    if (!S?.trainer || !S.mons || N.TabLock?.mine?.() === false || Date.now() - sending < 60000) return;
    load(S);
    // 玩家自己在游戏里派的也记预设，不然刷新后预设就少人了
    for (const slot of slots(S)) if (!seen.has(slot.id)) { seen.add(slot.id); const count = rows.length; presets(S, (slot.mons || []).filter(mon => mon && !mon.lent).map(mon => mon.uid)); if (rows.length !== count) save(); }
    if (!rows.length) return;
    const { named: home, changed } = restore(N), subs = on ? fill(N) : [];
    gone = [...gone, ...home.map(([, sub]) => sub)].slice(-12);
    for (const [uid, at] of back) if (Date.now() - at > 600000) back.delete(uid);
    if (!changed && !subs.length) return;
    save();
    N.Game.save();
    try { N.App?.refreshHeader?.(); if (!document.querySelector('#modal-root.open')) N.App?.refresh?.(); } catch { /* 画面下次自己会更新 */ }
    const G = N.Game, pair = list => list.map(([uid, sub]) => [nameOf(G, uid), nameOf(G, sub)]);
    if (subs.length || home.length) tell({ subs: pair(subs), home: pair(home) });
  }
  let on = false;
  setInterval(() => { try { tick(); } catch (error) { console.warn('[挖矿补位]', error); } }, 1000);
  window.SpiderMineFill = { before, after() { sending = 0; tick(); }, tick, moved, set(value) { on = value === true; }, get rows() { return structuredClone(rows); },
    // 派走这几只以后，冒险队伍还凑不凑得出人
    enough(uids) { const N = ns(), S = N.Game.S, left = S.team.filter(uid => !uids.includes(uid)); return left.length > 0 || !!pick(N, [], { list: 'team', key: '' }, uids); } };
})();
