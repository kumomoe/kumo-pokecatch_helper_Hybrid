// 战斗规则的指纹：游戏更新后，看配队用到的数值有没有变，变了就在战斗页写出来。
// KNOWN 是配队数据对应的那一版，由 scripts/battle-rules.cjs 写入，不要手改
(() => {
  'use strict';
  const KNOWN = {"精灵能力":"1odobmum73e","招式":"ba39h4fo54","属性克制":"1vmkdcdne37","战斗数值":"1tl2k6rxx0x","首领强度":"1h0a2269v9v","精英联盟":"cgurfghc4b","糖果工厂":"2fec69m752a","方块首领":"2emx3drfi4f","对战塔":"4kn9njpff7"};
  const FIGHT = ['TEAM_SIZE', 'MAX_LEVEL', 'TEAM_APART', 'SHINY_STAT_BONUS', 'SHINY_DEX', 'TASTES', 'ENEMY_DAMAGE', 'POWER_SLOPE', 'SPEED_WEAR', 'TYPE_POWER', 'TYPE_EFF_MAX', 'TYPE_EFF_MIN',
    'CRIT_CHANCE', 'CRIT_MULT', 'HP_LEVEL_SCALE', 'HP_LEVEL_MAX', 'HP_BOOST', 'LEVEL_GAP', 'COUNTER_READY', 'GYM_DAMAGE', 'GYM_HP_MULT', 'ENEMY_HP_PER_ALLY', 'BOSS_ZONE_TOTAL', 'DRAIN',
    'STATUS_FX', 'BOSS_STATUS', 'STATUS_SURE', 'STATUS_TEAM', 'STATUS_PARA_COST', 'STATUS_MOVE_CHANCE', 'STATUS_RESIST', 'FULL_PARA_CHANCE', 'THAW_CHANCE', 'CONFUSION_SELF_HIT',
    'STALL_ROUNDS', 'MAX_ROUNDS', 'NIGHT_DAMAGE', 'LEGEND_ZONE', 'ELITE'];
  const MOVE = ['ACC_CURVE', 'MOVE_POWER_OVERRIDES', 'SIGNATURE_POWER', 'MULTI_HIT', 'MULTI_HIT_ODDS', 'MOVE_LEVELS', 'MOVE_FLOOR_FROM', 'MOVE_GAP_MAX', 'MOVE_STEP', 'MOVE_RECHARGE', 'MOVE_BLACKLIST'];
  const ZONE = ['id', 'region', 'level', 'hp', 'power', 'weather', 'weatherDamage', 'counter', 'burst', 'forms', 'formKnobs', 'noElite', 'chromaOf', 'mega'];
  const pick = (from, keys) => keys.map(key => [key, from?.[key]]);
  // 键的先后不算变动
  const steady = value => Array.isArray(value) ? value.map(steady) : value && typeof value === 'object'
    ? Object.fromEntries(Object.keys(value).sort().map(key => [key, steady(value[key])])) : value;
  function mark(value) {
    const text = JSON.stringify(steady(value));
    let a = 0xdeadbeef, b = 0x41c6ce57;
    for (let i = 0; i < text.length; i++) {
      const code = text.charCodeAt(i);
      a = Math.imul(a ^ code, 2654435761);
      b = Math.imul(b ^ code, 1597334677);
    }
    a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909);
    b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36);
  }
  // 名字会跟着语言变，只取数值
  const PARTS = {
    精灵能力: ({ POKEDEX }) => POKEDEX.map(mon => pick(mon, ['id', 'types', 'stats', 'learn', 'learnAll'])),
    招式: ({ MOVES, CONFIG }) => [Object.keys(MOVES).sort().map(key => [key, ...pick(MOVES[key], ['type', 'cat', 'power', 'acc'])]), pick(CONFIG, MOVE)],
    属性克制: ({ TYPE_CHART }) => TYPE_CHART,
    战斗数值: ({ CONFIG }) => [pick(CONFIG, FIGHT), CONFIG.UNDERGROUND?.RANK_STAT, CONFIG.UNDERGROUND?.RANK_MAX,
      Object.entries(CONFIG.WEATHER?.TYPES || {}).map(([key, { damage }]) => [key, damage])],
    首领强度: ({ LegendZones: zones }) => [[...zones.ZONES, ...zones.MEGA_ZONES || [], ...zones.ROAM_ZONES || [], zones.get(493)].map(zone => pick(zone, ZONE)), zones.ELITE_ADJ, zones.ELITE_CHROMA],
    精英联盟: ({ STORY }) => STORY.CHAPTERS.flatMap((chapter, index) => chapter.league ? chapter.steps.filter(step => step.kind === 'gym').map(step => [index, step.power, step.team]) : []),
    糖果工厂: ({ CONFIG }) => CONFIG.CANDY_RUN,
    方块首领: ({ CONFIG }) => CONFIG.BLOC_BOSS,
    对战塔: ({ CONFIG }) => CONFIG.TOWER
  };
  const digest = ns => Object.fromEntries(Object.entries(PARTS).map(([name, read]) => {
    try { return [name, mark(read(ns))]; } catch { return [name, '']; }
  }));
  const changed = ns => Object.entries(digest(ns)).filter(([name, now]) => now !== KNOWN[name]).map(([name]) => name);
  const api = { digest, changed };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else window.SpiderBattleRules = api;
})();
