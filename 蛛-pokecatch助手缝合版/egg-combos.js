// 蛋屋的辅助组合：每种一天大概下几颗、出几只异色，自动该挑哪种。只做算术，不碰游戏
globalThis.SpiderEggCombos = (() => {
  'use strict';
  const DAY = 1440, HORIZON = 7, MINUTES = { 'berry-oran': 5, 'berry-pecha': 15, 'berry-sitrus': 30 };
  // 两个辅助位放哪两只（百变怪有自己的位置）。每种写的是主要那只，另一只自动配出异色最多的
  const LIST = [
    { key: 'eggs', name: '每颗更容易闪', who: '异色百变怪', icon: 132 },
    { key: 'find', name: '捡树果', who: '蛇纹熊', icon: 263 },
    { key: 'hatch', name: '孵得快、双胞胎多', who: '吉利蛋', icon: 113 },
    { key: 'seek', name: '捡加速果', who: '探探鼠', icon: 504 },
    { key: 'juice', name: '省加速果', who: '热带龙', icon: 357 },
    { key: 'geode', name: '顺便拿晶洞', who: '地鼠', icon: 50 },
    { key: 'train', name: '顺便练级', who: '差不多娃娃', icon: 531 }
  ];
  // 前一版的组合：比克提尼现在是配给异色百变怪的，许愿不用占辅助位了
  const OLD = { lift: 'eggs', wish: 'auto' };
  const at = (list, rank) => list[Math.min(list.length - 1, rank || 0)];
  const many = (kinds, key) => !!(kinds[key]?.each || kinds[key]?.add);
  // 放在一起以后真正起作用的几份：比克提尼让另一只高一级，梦幻把另一只再算一遍
  function effects(kinds, aides) {
    const lift = aides.some(x => x.key === 'lift') ? 1 : 0, own = aides.filter(x => x.key && x.key !== 'lift' && x.key !== 'copy').map(x => ({ ...x, rank: (x.rank || 0) + (typeof kinds[x.key]?.v === 'object' ? lift : 0) }));
    return aides.some(x => x.key === 'copy') ? own.flatMap(x => many(kinds, x.key) ? [x, x] : [x]) : own;
  }
  /* 一天的产量。speed 是手上的加速果，belue 是靛莓果；lay、hatch 是下一颗、孵一颗要几分钟 */
  function yieldOf(kinds, { aides = [], slots = 4, speed = [], keep = 0, feed = true, belue = 0, belueKeep = 0, useBelue = true, lay = 240, hatch = 270, parent = 1 / 16 }) {
    const stock = speed.map(x => ({ ms: x.minutes, free: feed ? Math.max(0, x.have - keep) / HORIZON : 0 }));
    let minutes = stock.reduce((sum, x) => sum + x.ms * x.free, 0), count = stock.reduce((sum, x) => sum + x.free, 0), berry = useBelue ? Math.max(0, belue - belueKeep) / HORIZON : 0, incubate = hatch, twin = 0, geodes = 0, sd = 1, juice = 0;
    for (const { key, rank, of } of effects(kinds, aides)) {
      if (key === 'eggs') sd = at(kinds.eggs.v, rank);
      if (key === 'find') {
        const finds = DAY / at(kinds.find.v, rank), odds = at(kinds.find.odds, rank), each = (odds[0] * 5 + odds[1] * 15 + odds[2] * 30) / 100;
        if (feed) { minutes += finds * each; count += finds; }
        if (useBelue) berry += finds * at(kinds.find.shiny, rank) / 100;
      }
      if (key === 'seek' && MINUTES[of] && feed) { const finds = DAY / at(kinds.seek.v[of], rank); minutes += finds * MINUTES[of]; count += finds; }
      if (key === 'seek' && of === 'belue-berry' && useBelue) berry += DAY / at(kinds.seek.v[of], rank);
      if (key === 'juice') juice = at(kinds.juice.v, rank);
      if (key === 'hatch') { incubate = Math.min(hatch, at(kinds.hatch.v, rank)); twin = at(kinds.hatch.two, rank) / 100; }
      if (key === 'geode') geodes += 24 / at(kinds.geode.v, rank);
    }
    if (juice && count) minutes += Math.min(DAY / kinds.juice.every, count) * minutes / count * juice;
    const lays = Math.min((DAY + minutes) / lay, slots * DAY / incubate), eggs = lays * (1 + twin), odds = parent * sd, shiny = eggs * odds;
    return { eggs, odds, shiny: shiny + Math.min(shiny, berry), geodes };
  }
  // 两只能不能一起放，和游戏的规则一样
  function clash(kinds, a, b) {
    if (!a || !b) return '';
    if (a.uid === b.uid) return '不能放同一只';
    if (a.key === b.key && !many(kinds, a.key)) return '两只效果一样，不能叠加';
    for (const [x, y] of [[a, b], [b, a]]) {
      if (x.key === 'copy' && !many(kinds, y.key)) return '梦幻不能重复' + y.name + '的效果';
      if (x.key === 'lift' && typeof kinds[y.key]?.v !== 'object') return '比克提尼不能加强' + y.name;
      if (x.key === 'polish' && y.key !== 'geode') return '蒂安希要和拿晶洞的一起放';
    }
    return '';
  }
  /* 每种组合现在能不能用、一天多少。ban 是玩家点掉的，自动不会选；here 是现在放着的，差不多时先用它们 */
  function rank(input) {
    const { kinds, pool = [], ditto = true, ban = [], aideSlots = 2, here = [] } = input, shinyOf = aides => yieldOf(kinds, { ...input, aides }).shiny;
    const best = list => list.map(x => ({ x, value: shinyOf(x) })).sort((a, b) => b.value - a.value || Number(b.x.every(y => here.includes(y.uid))) - Number(a.x.every(y => here.includes(y.uid))))[0]?.x || null;
    // 给主要那只配一只。都帮不上忙时，留着现在放着的
    const mate = one => {
      if (aideSlots < 2) return [one];
      const alone = shinyOf([one]), pairs = pool.filter(x => !ban.includes(x.key) && !clash(kinds, one, x)).map(x => [one, x]), top = best(pairs), kept = pairs.find(([, x]) => here.includes(x.uid));
      return top && shinyOf(top) > alone * 1.005 ? top : kept || [one];
    };
    return LIST.map(combo => {
      const row = { ...combo, pair: [], out: null, why: '', ban: ban.includes(combo.key) };
      if (combo.key === 'train') {
        const list = pool.filter(x => x.key === 'xp').slice(0, aideSlots);
        row.pair = list.length === 1 ? mate(list[0]) : list;
      } else {
        const list = pool.filter(x => x.key === combo.key);
        row.pair = best(list.map(mate)) || [];
      }
      if (!row.pair.length) row.why = '手里没有' + combo.who + (combo.key === 'eggs' ? '' : '这类'); else if (!ditto && !row.pair.some(x => x.key === 'eggs')) row.why = '没有能用的百变怪';
      if (row.why) return row;
      row.out = yieldOf(kinds, { ...input, aides: row.pair });
      // 主要那只拿掉也差不多，就是用不上，比如加速果多到用不完时的蛇纹熊
      if (['find', 'hatch', 'seek', 'juice', 'eggs'].includes(combo.key) && row.out.shiny < shinyOf(row.pair.slice(1)) * 1.02) row.idle = combo.key === 'eggs' || combo.key === 'hatch' ? '几乎不加' : input.feed === false ? '没打开喂加速果，放它没用' : combo.key === 'juice' && row.out.eggs < 7 ? '没有加速果，放它没用' : '您的加速果够用，放它不会多下蛋';
      return row;
    });
  }
  // 自动挑：一天出异色最多的。换一次要重新占 4 小时，正在找的也从头算，所以比现在的好一成以上才换
  function choose(rows, now = '') {
    const able = rows.filter(x => !x.why && !x.ban), better = able.filter(x => !x.idle && x.out).sort((x, y) => y.out.shiny - x.out.shiny), [top] = better, old = better.find(x => x.key === now);
    if (old && top && top.out.shiny < old.out.shiny * 1.1) return old;
    return top || able[0] || null;
  }
  return { LIST, OLD, HORIZON, yieldOf, clash, rank, choose };
})();
