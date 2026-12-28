// 主线推算：在单独的页面里跑一份游戏当前的程序，读玩家存档的副本，列出接下来要打谁、能用谁、去哪抓。不碰真正的存档
(() => {
  'use strict';
  const { bootGame } = module.exports;
  let ns = null, copy = null, said = text => text;

  function boot({ src, lang, save }) {
    // 先放语言文件，副本里的地名和人名就是中文
    const booted = bootGame((lang ? lang + '\n;' : '') + src);
    ns = booted.ns;
    booted.env.store.set(ns.CONFIG.SAVE_KEY, save);
    ns.Game.load();
    ns.Adventure.ensure();
    copy = JSON.parse(JSON.stringify(ns.Game.S));
    said = text => ns.I18n?.t?.(text) || text;
  }

  // 练到某一级会变成谁：照游戏自己的进化条件（地区、家族里已经有了就不进化）
  function growth(mon, top) {
    const { Game, EVOLUTIONS } = ns, steps = [], now = { ...mon };
    for (let guard = 0; guard < 4; guard++) {
      const due = Math.min(...(EVOLUTIONS[now.id] || []).filter(to => to.level).map(to => to.level));
      // 升级时才会进化，一次升级进化一步
      const level = Math.max(due, now.level + 1);
      if (!(level <= top)) break;
      now.level = level;
      const next = Game.levelEvolution(now);
      if (!next) break;
      now.id = next.to;
      steps.push([level, next.to]);
    }
    return steps;
  }

  // 一段路里要打的每一场，让游戏自己摆好对手，再抄下来
  function foesOf(node, first) {
    const { Adventure, Game, WEATHER, DAYTIME } = ns, adv = Game.S.adv;
    adv.battle = adv.pending = null;
    adv.node = adv.nodes.indexOf(node);
    Adventure.tick();
    const fight = adv.battle;
    adv.battle = null;
    if (!fight?.enemies?.length) return null;
    const { kind, gym } = fight, weather = WEATHER?.current?.(node);
    return {
      id: 's' + adv.node, kind, region: ns.STORY.regionOf(adv.chapter).key, level_cap: 100, heal_before: first,
      enemies: fight.enemies.map(foe => ({ id: foe.id, level: foe.level, ...(foe.rank ? { rank: foe.rank } : {}), ...(foe.statMult > 1 ? { stat_mult: foe.statMult } : {}) })),
      ...(kind === 'gym' ? { ...(gym.power ? { gym_power: gym.power } : {}), ...(gym.double ? { double_battle: true } : {}) } : fight.power ? { power: fight.power } : {}),
      ...(kind === 'static' ? { slots: ns.CONFIG.TEAM_SIZE } : {}),
      ...(weather ? { weather } : {}), ...(DAYTIME?.phase?.().key === 'night' ? { is_night: true } : {})
    };
  }
  const isFight = ({ type }) => ['wild', 'trainer', 'gym', 'static'].includes(type);
  // 值得单独算的：道馆、四天王、冠军，还有有名有姓的对手
  const isGoal = node => node.type === 'gym' || node.type === 'static' && node.chapterBoss || node.type === 'trainer' && !node.league && !node.gymTrainer && !!node.team;

  function stagesOf(chapter, samples) {
    const { Adventure, Game, STORY } = ns, adv = Game.S.adv, stages = new Map(), info = STORY.CHAPTERS[chapter];
    for (let round = 0; round < samples; round++) {
      Object.assign(adv, { event: null, zone: null, league: null, tower: null, battle: null, pending: null });
      Adventure.buildChapter(chapter, true);
      const { nodes } = adv;
      let start = 0, met = 0;
      nodes.forEach((node, index) => {
        if (node.type === 'heal') { start = index + 1; return; }
        if (!isGoal(node)) return;
        const key = chapter + ':' + met++;
        const road = nodes.slice(start, index + 1).filter(isFight);
        const battles = road.map((one, place) => foesOf(one, place === 0)).filter(Boolean);
        if (!battles.length) return;
        const last = battles.at(-1), gym = node.gym;
        const stage = stages.get(key) || {
          key, chapter, league: !!info.league, champion: !!gym?.champion, badge: gym?.badge && !gym.champion ? said('Badge ' + gym.badge) : '',
          leader: node.type === 'static' ? Game.DEX[node.id]?.name : said(gym?.leader || node.trainer || ''), sprite: gym?.sprite || node.sprite || '',
          title: said(info.name), place: node.type === 'gym' && info.league ? said(info.region || '') : said(node.name || ''),
          cap: Math.min(ns.CONFIG.MAX_LEVEL, STORY.capOf(chapter)), foes: last.enemies.map(({ id, level }) => ({ id, level, name: Game.DEX[id].name })), samples: []
        };
        stage.fights = battles.length;
        stage.samples.push(battles);
        stages.set(key, stage);
      });
    }
    return [...stages.values()];
  }

  // 已经开放的章节里能抓到谁，在哪、多大机会
  function catchable(region, last, owned) {
    const { Adventure, Game, STORY } = ns, found = new Map();
    for (const chapter of STORY.chaptersOf(region)) {
      if (chapter > last) break;
      const routes = STORY.CHAPTERS[chapter].steps.filter(step => step.kind === 'route');
      routes.forEach((step, index) => {
        if (!step.wild) return;
        const { name, bg, areas, species, habitat, indoor, climate } = step;
        const node = { name, bg, areas, species, habitat, indoor, climate, ch: chapter, lv: step.lv || STORY.routeBand(chapter, index, routes.length) };
        for (const { id, pct, min, max, when, on } of Adventure.zonePool(node, chapter, true)) {
          if (owned.has(Game.famRoot(id)) || Game.DEX[id].legendary || Game.DEX[id].mythical || !(pct > 0)) continue;
          const old = found.get(id);
          if (!old || (on !== false) > old.on || (on !== false) === old.on && pct > old.pct) {
            found.set(id, { id, name: Game.DEX[id].name, pct, min, max, on: on !== false, when: when || null, chapter, place: said(name), title: said(STORY.CHAPTERS[chapter].name) });
          }
        }
      });
    }
    return [...found.values()].map(one => ({ ...one, grow: growth({ uid: 'new' + one.id, id: one.id, level: one.min, shiny: false, reg: region }, ns.CONFIG.MAX_LEVEL) }));
  }

  function scan({ samples = 6 } = {}) {
    const { Game, STORY } = ns;
    return Game.sandbox(copy, () => {
      const { adv } = copy, last = adv.unlocked || 0, region = STORY.regionOf(last), kept = JSON.stringify(adv);
      if (Game.regionDone(region.key)) return { done: true };
      // 刚到新地区，还没领第一只：没有能上场的，算不了
      if (!copy.mons.some(mon => !Game.can(mon))) return { empty: said(region.name) };
      const rooms = STORY.chaptersOf(region.key).filter(chapter => chapter > last && STORY.CHAPTERS[chapter].league);
      const stages = [last, ...rooms].flatMap(chapter => stagesOf(chapter, samples));
      Object.assign(adv, JSON.parse(kept));
      const mons = copy.mons.filter(mon => Game.DEX[mon.id]).map(mon => {
        const why = Game.can(mon);
        return { uid: mon.uid, id: mon.id, name: Game.DEX[mon.id].name, level: mon.level, xp: mon.xp || 0, rank: Number(Game.rankOf?.(mon) ?? mon.rank) || 0, shiny: !!mon.shiny, ban: mon.ban || [],
          taste: mon.taste ? { h: mon.taste.h, up: mon.taste.up, n: mon.taste.n } : null, cap: Game.capFor(mon), ...(why ? { why: String(why) } : { grow: growth(mon, ns.CONFIG.MAX_LEVEL) }) };
      });
      const owned = new Set(mons.filter(mon => !mon.why).map(mon => Game.famRoot(mon.id)));
      const xp = [];
      for (let rank = 0; rank <= ns.CONFIG.UNDERGROUND.RANK_MAX; rank++) {
        const row = [0];
        for (let level = 1; level < ns.CONFIG.MAX_LEVEL; level++) row[level] = Game.xpForNext(level, { rank });
        xp.push(row);
      }
      const candies = ['exp-candy-big', 'exp-candy-xl', 'exp-candy-m', 'exp-candy-s'].map(key => ({ key, name: ns.ITEM_NAMES[key] || key, xp: Game.expCandyXp(key), have: Math.floor(Number(Game.itemCount(key)) || 0) }));
      const names = {};
      for (const one of [...mons, ...stages.flatMap(stage => stage.foes)]) for (const [, id] of one.grow || []) names[id] = Game.DEX[id].name;
      const wild = catchable(region.key, last, owned);
      for (const one of wild) for (const [, id] of one.grow) names[id] = Game.DEX[id].name;
      const types = {}, zh = Object.fromEntries(Object.entries(ns.TYPES).map(([key, type]) => [key, said(type.fr || type.name || key)]));
      for (const id of new Set([...mons, ...wild].flatMap(one => [one.id, ...(one.grow || []).map(step => step[1])]))) types[id] = Game.DEX[id].types;
      const bonus = Object.fromEntries(STORY.REGIONS.filter(one => one.key).map(({ key }) => [key, Number(Game.shinyDex?.(key)?.bonus) || 0]));
      return { region: { key: region.key, name: said(region.name) }, chapter: last, badges: adv.badges?.length || 0, stages, team: [...copy.team || []], mons, xp, candies, wild, names, types, typeNames: zh,
        bonus, autoSwitch: copy.autoSwitch !== false };
    });
  }

  async function handle(port, message) {
    const { id, type } = message || {};
    try {
      let data = null;
      if (type === 'boot') boot(message);
      else if (type === 'scan') data = scan(message);
      port.postMessage({ id, ok: true, data });
    } catch (error) {
      port.postMessage({ id, ok: false, error: String(error?.message || error) });
    }
  }
  module.exports = { ...module.exports, boot, scan };
  if (typeof window !== 'undefined' && window.addEventListener) window.addEventListener('message', event => {
    const port = event.data?.type === 'spider-story:connect' && event.ports?.[0];
    if (!port) return;
    port.onmessage = e => { void handle(port, e.data); };
    port.postMessage({ type: 'ready' });
  });
})();
