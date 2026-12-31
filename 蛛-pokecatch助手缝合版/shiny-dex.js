// 闪光图鉴：每种精灵的异色点亮了没有、手里有没有能进化补上的、没有的话去哪里拿。
// 名单、进化条件、野外分布都现取游戏自己的，游戏加了新精灵不用改这里。运行在游戏页面里，由 road-live.js 转达请求
(() => {
  'use strict';
  const core = window.PCTravMain?.core;
  if (!core) return;
  const { zh, places, timeAt, isOpenPlace, isFarSide, habitatOn, isDup, placeText, poolOf } = core;
  const COND = { night: '夜里', day: '白天', morning: '早上', rain: '下雨', storm: '雷雨', snow: '下雪', blizzard: '暴风雪', sun: '大晴天', ash: '火山灰', sand: '沙暴', fog: '起雾', spring: '春季', summer: '夏季', autumn: '秋季', winter: '冬季' };

  const baseOf = (c, id) => c.ns.FORMS?.baseOf?.(id) ?? id;
  const total = list => Object.values(list || {}).reduce((n, w) => n + (w > 0 ? w : 0), 0);

  // 野外每种精灵在哪几段路占比最高。通关进度和日期不变就不重算
  let wildMemo = null;
  function wildOf(c) {
    const { ns, g } = c, day = timeAt(c, c.now).day, key = [c.account, day, Object.keys(c.a.gifts || {}).length, places(c).map(place => Number(isOpenPlace(c, place)) + 2 * Number(isFarSide(c, place.reg))).join('')].join('|');
    if (wildMemo?.key === key) return wildMemo.found;
    const found = new Map(), locked = new Map(), now = timeAt(c, c.now), seasons = ns.DAYTIME.SEASONS.map(item => item.key), phases = ns.DAYTIME.PHASES.map(item => item.key);
    // 用路闪同一套遇敌规则再核对一遍：写在表里、但等级不够或别的原因不会出现的，不列
    const meets = (place, kind, key) => {
      const day = { ...now, season: seasons.includes(key) ? key : now.season }, times = phases.includes(key) ? [key] : [...new Set([phases.includes('day') ? 'day' : phases[0], ...phases])], sky = !key || phases.includes(key) || seasons.includes(key) ? null : key;
      return times.some(phase => poolOf(c, place, phase, sky, day).some(row => baseOf(c, row.id) === kind)) || !key && seasons.some(season => poolOf(c, place, times[0], sky, { ...now, season }).some(row => baseOf(c, row.id) === kind));
    };
    for (const place of places(c)) {
      const table = habitatOn(c, place, day), dexMax = ns.STORY.regionOf(place.ch)?.dex?.[1] ?? 151;
      if (!table) continue;
      const base = table.base || {}, all = total(base), hidden = new Set();
      for (const [when, list] of Object.entries(table)) if (when.startsWith('quest:') && !c.a.gifts?.[when.slice(6)]) for (const id of Object.keys(list || {})) hidden.add(+id);
      // 要先做完任务才会出现的，记下在哪
      for (const id of hidden) { const kind = baseOf(c, id); (locked.get(kind) || locked.set(kind, []).get(kind)).push(placeText(c, place).route); }
      const add = (id, weight, sum, key) => {
        const mon = g.DEX[id], when = COND[key] || '';
        if (!(weight > 0) || !mon || hidden.has(id) || g.isLegend(id) || baseOf(c, id) > dexMax || mon.baby && !table.allow?.includes(id)) return;
        const kind = baseOf(c, id), list = found.get(kind) || [], old = list.find(row => row.place === place), share = weight / Math.max(sum, weight);
        if (!old && !meets(place, kind, key)) return;
        if (old) { if (share > old.share && (!when || old.when)) Object.assign(old, { share, when }); return; }
        list.push({ place, share, when });
        found.set(kind, list);
      };
      for (const [id, weight] of Object.entries(base)) add(+id, weight, all, '');
      for (const [when, list] of Object.entries(table)) {
        if (['base', 'lv', 'allow'].includes(when) || when.startsWith('quest:') || !list || typeof list !== 'object') continue;
        if (place.indoor && !['day', 'night', 'morning'].includes(when)) continue;
        const sum = total({ ...base, ...list });
        for (const [id, weight] of Object.entries(list)) if (!(base[id] > 0)) add(+id, weight, sum, when);
      }
    }
    for (const [id, list] of found) {
      const rows = list.map(({ place, share, when }) => ({ ...placeText(c, place), reg: place.reg, share: Math.round(share * 1000) / 1000, when, open: isOpenPlace(c, place), far: isFarSide(c, place.reg) }));
      // 现在去得了的在前，再比占比；不挑时间天气的优先
      rows.sort((a, b) => b.open - a.open || a.far - b.far || !!a.when - !!b.when || b.share - a.share);
      found.set(id, rows);
    }
    wildMemo = { key, found, locked };
    return found;
  }

  // 从 from 进化成 to 要什么
  function stepOf(c, from, to, mon) {
    const { ns, g } = c, rule = (ns.EVOLUTIONS[from] || []).find(item => item.to === to);
    if (!rule) return { text: '进化' };
    const time = ns.CONFIG.TIME_EVOLUTIONS?.[to], parts = [];
    if (rule.item) {
      const have = g.itemCount(rule.item);
      parts.push('用' + zh(c, ns.ITEM_NAMES?.[rule.item] || rule.item) + (have ? '（有 ' + have + ' 个）' : '（还没有）'));
    } else if (rule.level > 1) parts.push(mon && mon.level >= rule.level ? '再升一级' : '升到 ' + rule.level + ' 级');
    else parts.push('升一级');
    if (time) parts.push(time === 'night' ? '要在夜里' : '要在白天');
    if (rule.party) parts.push('队伍里要有' + zh(c, g.DEX[rule.party]?.name));
    if (rule.weather) parts.push('天气要' + rule.weather.map(key => COND[key]).filter(Boolean).join('或'));
    return { text: parts.join('，'), lack: !!rule.item && !g.itemCount(rule.item) };
  }

  let memo = null;
  function dex(c) {
    const { ns, g, s } = c, wild = wildOf(c);
    const own = (g.ownedMons?.() || s.mons).filter(mon => mon && !mon.lent), shiny = own.filter(mon => mon.shiny);
    const lit = Object.keys(s.dex || {}).filter(id => s.dex[id]?.shiny);
    const tower = (() => { try { return (window.SpiderTowerEggs?.read(ns)?.rows || []).filter(row => row.state !== 'opened'); } catch { return []; } })();
    const raids = (() => {
      try {
        const R = ns.Raids;
        return R?.ready?.() ? R.REGIONS().filter(region => R.unlocked?.(region.key) !== false).map(region => ({ reg: region.key, id: baseOf(c, R.bossOn(region.key, R.dateKey())), done: !!R.done?.(region.key) })) : [];
      } catch { return []; }
    })();
    const stamp = [c.account, lit.length, own.length, shiny.map(mon => mon.uid + mon.id + (mon.level >= 100 ? 'x' : mon.level)).join(), JSON.stringify(tower), JSON.stringify(raids), wildMemo.key].join('|');
    if (memo?.stamp === stamp && Date.now() - memo.at < 60000) return memo.data;

    const quest = new Set(ns.CONFIG.ONLINE_TRADE?.QUEST || []), noEgg = new Set(ns.CONFIG.PENSION?.NO_EGG || []), noTrade = new Set(ns.CONFIG.ONLINE_TRADE?.NO_SHINY || []);
    const regions = ns.STORY.REGIONS.filter(region => region.key && region.open && region.dex);
    const inRegion = id => regions.find(region => id >= region.dex[0] && id <= region.dex[1])?.key;
    const counted = new Set(regions.flatMap(region => g.shinyDex(region.key).ids || []));
    const zones = new Map((ns.LegendZones?.ZONES || []).filter(zone => !zone.mega).map(zone => [baseOf(c, zone.id), zone]));
    const roam = new Set((ns.CONFIG.ROAMING?.GROUPS || []).flatMap(group => group.ids));
    const ownFam = new Set(own.map(mon => g.famRoot(baseOf(c, mon.id))));
    const prevOf = id => { const from = g.PREVO[id]?.from; return from && g.DEX[from] ? baseOf(c, from) : 0; };
    const lineOf = id => { const list = []; for (let x = prevOf(id); x && !list.includes(x); x = prevOf(x)) list.push(x); return list; };

    const held = new Map();
    for (const mon of shiny) { const id = baseOf(c, mon.id); (held.get(id) || held.set(id, []).get(id)).push(mon); }
    // 等级高的先用来进化，省得再练
    for (const list of held.values()) list.sort((a, b) => b.level - a.level);

    const seen = new Set(), families = [];
    for (const mon of ns.POKEDEX) {
      const reg = inRegion(mon.id);
      if (!reg || seen.has(mon.id) || ns.FORMS?.isMega?.(mon.id)) continue;
      const root = g.famRoot(mon.id);
      const ids = [...new Set([mon.id, ...g.familyOf(root)].filter(id => g.DEX[id] && !ns.FORMS?.isForm?.(id) && inRegion(id)))].sort((a, b) => lineOf(a).length - lineOf(b).length || a - b);
      ids.forEach(id => seen.add(id));
      const mons = ids.map(id => ({ id, name: zh(c, g.DEX[id].name), reg: inRegion(id), tier: g.tierOf(id)?.key, types: g.DEX[id].types, lit: !!g.shinyGot(id), held: held.get(id)?.length || 0, count: counted.has(id) }));
      const at = new Map(mons.map(row => [row.id, row])), free = new Map(ids.map(id => [id, [...held.get(id) || []]]));
      // 缺的从最高一阶看起：手里有它前面几阶的异色，就用最近的一只进化上去，路过的也一起点亮；一只只能走一条路
      const lacking = mons.filter(row => !row.lit).sort((a, b) => lineOf(b.id).length - lineOf(a.id).length || a.id - b.id);
      for (const row of lacking) {
        if (row.by) continue;
        const line = lineOf(row.id), from = line.find(id => free.get(id)?.length);
        if (!from) continue;
        const use = free.get(from).shift(), path = [row.id, ...line.slice(0, line.indexOf(from))].reverse();
        path.forEach((id, i) => {
          const target = at.get(id);
          if (target && !target.lit && !target.by) target.by = { uid: use.uid, from, level: use.level, step: stepOf(c, i ? path[i - 1] : from, id, i ? null : use), via: i };
        });
      }
      // 剩下的要再拿：拿到一只低阶的，能顺着进化把上面缺的也补上，所以只数「最高一阶」有几条
      const rest = lacking.filter(row => !row.by), leads = rest.filter(row => !rest.some(other => lineOf(other.id).includes(row.id)));
      const legend = mons.some(row => g.isLegend(row.id)), special = !legend && mons.every(row => quest.has(row.id));
      const from = [];
      if (rest.length) {
        // 能当起点的：缺的本身，和它前面几阶
        const starts = new Set(leads.flatMap(row => [row.id, ...lineOf(row.id)])), usable = [...starts].filter(id => at.has(id));
        const today = raids.find(raid => usable.includes(raid.id)), egg = tower.find(row => usable.includes(baseOf(c, row.id)));
        if (today) from.push({ kind: 'raid', reg: today.reg, id: today.id, done: today.done });
        if (egg) from.push({ kind: 'tower', id: baseOf(c, egg.id), floor: egg.floor, state: egg.state });
        const spots = usable.flatMap(id => (wild.get(id) || []).slice(0, 4).map(spot => ({ id, ...spot })));
        // 直接抓得到缺的那只最好，其次抓低阶的回来进化
        const direct = spot => rest.some(row => row.id === spot.id);
        spots.sort((a, b) => b.open - a.open || a.far - b.far || direct(b) - direct(a) || !!a.when - !!b.when || b.share - a.share);
        if (spots.length) from.push({ kind: 'wild', spots: spots.slice(0, 3), open: spots[0].open });
        const quests = [...new Set(ids.flatMap(id => wildMemo.locked.get(id) || []))];
        if (quests.length && !spots.length) from.push({ kind: 'quest', routes: quests.slice(0, 3) });
        const base = ids.find(id => !prevOf(id) && !noEgg.has(id) && g.canLay({ id }) && !g.isLegend(id));
        if (base && !special) from.push({ kind: 'egg', id: base, parent: ownFam.has(root) });
        const zone = ids.map(id => zones.get(id)).find(Boolean);
        if (legend && ids.some(id => roam.has(id))) from.push({ kind: 'roam' });
        if (legend && zone) from.push({ kind: 'zone', reg: zone.region });
        if (legend && !zone && !ids.some(id => roam.has(id))) from.push({ kind: 'event' });
        if (!legend && rest.some(row => !noTrade.has(row.id))) from.push({ kind: 'trade' });
      }
      const home = mons.find(row => rest.includes(row))?.reg || reg;
      // 家族的异色放满了，再抓会被游戏换成经验
      const full = rest.length && !legend ? (() => { try { return isDup(c, rest[0].id, home); } catch { return false; } })() : false;
      families.push({ fam: root, kind: legend ? 'legend' : special ? 'quest' : 'dex', mons: mons.map(({ count, ...row }) => row), rest: rest.map(row => row.id), again: leads.length, from, full,
        state: !lacking.length ? 'done' : rest.length ? 'get' : 'evolve', evolve: lacking.some(row => row.by), never: !mons.some(row => row.lit) });
    }
    const data = {
      account: c.account, regions: regions.map(region => { const { n, all, need, bonus, per } = g.shinyDex(region.key); return { key: region.key, name: zh(c, region.name), got: n, all, need, bonus, per }; }), families,
    };
    memo = { stamp, at: Date.now(), data };
    return data;
  }

  // 打开游戏里那只的详情，和点「家族」跳过去走同一个入口
  function show(c, { uid }) {
    const { ns, g } = c;
    if (typeof uid !== 'string' || !ns.UI?.monDetail || !g.getMon(uid)) return { ok: false, text: '这只现在不在电脑里' };
    document.querySelector('.mon-modal .dc-x')?.click();
    setTimeout(() => ns.UI.monDetail(uid, [uid], true), 0);
    return { ok: true };
  }
  Object.assign(window.PCTravMain.more ||= {}, { 'shiny-dex': dex, 'shiny-dex-show': show });
})();
