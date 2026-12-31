// 蛋屋的辅助组合：每种一天大概下几颗、出几只异色，自动该挑哪种。只做算术，不碰游戏
globalThis.SpiderEggCombos = (() => {
  'use strict';
  const DAY = 1440, HORIZON = 7, MINUTES = { 'berry-oran': 5, 'berry-pecha': 15, 'berry-sitrus': 30 };
  // 每种组合：第二个辅助位放哪一类。order 是产出一样时谁先
  const LIST = [
    { key: 'find', name: '多出异色', who: '蛇纹熊', need: 'find', icon: 263 },
    { key: 'hatch', name: '下蛋最多', who: '吉利蛋', need: 'hatch', icon: 113 },
    { key: 'seek', name: '捡加速果', who: '探探鼠', need: 'seek', icon: 504 },
    { key: 'juice', name: '省加速果', who: '热带龙', need: 'juice', icon: 357 },
    { key: 'lift', name: '单颗最容易闪', who: '比克提尼', need: 'lift', icon: 494 },
    { key: 'wish', name: '顺便许愿', who: '基拉祈', need: 'wish', icon: 385 },
    { key: 'geode', name: '顺便拿晶洞', who: '地鼠', need: 'geode', icon: 50 },
    { key: 'train', name: '只练级', who: '两只差不多娃娃', need: 'xp', icon: 531 }
  ];
  const at = (list, rank) => list[Math.min(list.length - 1, rank || 0)];
  /* 一天的产量。minutes 是一天能用掉多少分钟的加速果，belue 是一天有几个靛莓果 */
  function yieldOf(kinds, { sd = 1, pal, second, slots = 4, speed = [], keep = 0, feed = true, belue = 0, belueKeep = 0, useBelue = true, lay = 240, hatch = 270, parent = 1 / 16 }) {
    const rank = second?.rank || 0, stock = speed.map(x => ({ ms: x.minutes, free: feed ? Math.max(0, x.have - keep) / HORIZON : 0 }));
    let minutes = stock.reduce((sum, x) => sum + x.ms * x.free, 0), count = stock.reduce((sum, x) => sum + x.free, 0), berry = useBelue ? Math.max(0, belue - belueKeep) / HORIZON : 0, incubate = hatch, twin = 0, geodes = 0;
    const key = second?.key || '';
    if (key === 'find') {
      const finds = DAY / at(kinds.find.v, rank), odds = at(kinds.find.odds, rank), each = (odds[0] * 5 + odds[1] * 15 + odds[2] * 30) / 100;
      if (feed) { minutes += finds * each; count += finds; }
      if (useBelue) berry += finds * at(kinds.find.shiny, rank) / 100;
    }
    if (key === 'seek' && MINUTES[second.of] && feed) { const finds = DAY / at(kinds.seek.v[second.of], rank); minutes += finds * MINUTES[second.of]; count += finds; }
    if (key === 'seek' && second.of === 'belue-berry' && useBelue) berry += DAY / at(kinds.seek.v[second.of], rank);
    if (key === 'juice' && count) minutes += Math.min(DAY / kinds.juice.every, count) * minutes / count * at(kinds.juice.v, rank);
    if (key === 'hatch') { incubate = Math.min(hatch, at(kinds.hatch.v, rank)); twin = at(kinds.hatch.two, rank) / 100; }
    if (key === 'geode') geodes = 24 / at(kinds.geode.v, rank);
    if (key === 'lift' && pal?.shiny) sd = at(kinds.eggs.v, (pal.rank || 0) + 1);
    const lays = Math.min((DAY + minutes) / lay, slots * DAY / incubate), eggs = lays * (1 + twin), odds = parent * sd, shiny = eggs * odds;
    return { eggs, odds, shiny: shiny + Math.min(shiny, berry), geodes };
  }
  // 两只能不能一起放，和游戏的规则一样
  function clash(kinds, a, b) {
    if (!a || !b) return '';
    const many = key => !!(kinds[key]?.each || kinds[key]?.add);
    if (a.uid === b.uid) return '不能放同一只';
    if (a.key === b.key && !many(a.key)) return '两只效果一样，不能叠加';
    for (const [x, y] of [[a, b], [b, a]]) {
      if (x.key === 'copy' && !many(y.key)) return '梦幻不能重复' + y.name + '的效果';
      if (x.key === 'lift' && !(y.key === 'wish' || (y.key === 'eggs' ? y.shiny : typeof kinds[y.key]?.v === 'object'))) return '比克提尼不能加强' + y.name + (y.key === 'eggs' ? '，要异色的百变怪' : '');
      if (x.key === 'polish' && y.key !== 'geode') return '蒂安希要和拿晶洞的一起放';
      if (x.key === 'spare' && y.key !== 'eggs') return '谢米要和百变怪一起放';
    }
    return '';
  }
  /* 每种组合现在能不能用、一天多少。ban 是玩家点掉的，自动不会选 */
  function rank(input) {
    const { kinds, pool = [], pal, ban = [], aideSlots = 2 } = input, bare = yieldOf(kinds, input);
    const best = key => {
      const list = pool.filter(x => x.key === key && x.uid !== pal?.uid);
      if (key !== 'seek') return list[0] || null;
      return list.filter(x => MINUTES[x.of]).sort((x, y) => yieldOf(kinds, { ...input, second: y }).shiny - yieldOf(kinds, { ...input, second: x }).shiny)[0] || null;
    };
    return LIST.map(combo => {
      const second = best(combo.need), row = { ...combo, second, ban: ban.includes(combo.key), out: null, why: '' };
      if (combo.key === 'train') {
        const pair = pool.filter(x => x.key === 'xp').slice(0, 2);
        return { ...row, pair, second: pair[1] || null, lays: false, why: pair.length < 2 ? '手里不够两只差不多娃娃' : aideSlots < 2 ? '第二个辅助位还没解锁' : '' };
      }
      row.lays = true;
      if (!pal) row.why = '没有能用的百变怪';
      else if (!second) row.why = '手里没有' + combo.who + '这类';
      else if (aideSlots < 2) row.why = '第二个辅助位还没解锁';
      else row.why = clash(kinds, pal, second);
      if (row.why) return row;
      row.out = yieldOf(kinds, { ...input, second });
      // 只为多出异色的几种，和只放百变怪差不多就是用不上，比如加速果多到用不完时的蛇纹熊
      if (['find', 'hatch', 'seek', 'juice', 'lift'].includes(combo.key) && row.out.shiny < bare.shiny * 1.02) row.idle = combo.key === 'lift' ? '几乎不加' : input.feed === false ? '没打开喂加速果，放它没用' : combo.key === 'juice' && bare.eggs < 7 ? '没有加速果，放它没用' : '您的加速果够用，放它不会多下蛋';
      return row;
    });
  }
  // 自动挑：一天出异色最多的。换来换去要等 6 小时，所以比现在的好一成以上才换
  function choose(rows, now = '') {
    const able = rows.filter(x => !x.why && !x.ban && x.lays), better = able.filter(x => !x.idle && x.out).sort((x, y) => y.out.shiny - x.out.shiny), [top] = better, old = better.find(x => x.key === now);
    if (old && top && top.out.shiny < old.out.shiny * 1.1) return old;
    return top || able[0] || null;
  }
  return { LIST, HORIZON, yieldOf, clash, rank, choose };
})();
