// 地下通道的直接推演。排班（ug-sandbox.js）和手动搜队（sandbox/engine-core.js）共用；两边的计算线程里也各放一份，所以要能整段转成文字
(() => {
  'use strict';

  // 在游戏代码里露出推演要用的内部函数，启动后放在 slot.inner。认不出就原样返回，不用直接推演
  function expose(code, slot) {
    const W = '[\\w$]+';
    const sim = new RegExp('async function ' + W + '\\(' + W + ',' + W + ',' + W + '=1,(' + W + ')=null\\)\\{const (' + W + ')=' + W + '\\(\\1\\),' + W + '=\\2\\?' + W
      + '\\.awayDice\\(`under\\|\\$\\{\\1\\}\\|fight`\\):null,' + W + '=' + W + '\\.Adventure,' + W + '=(' + W + ')\\((' + W + '),(' + W + ')\\(\\4\\),' + W + ',\\2\\?' + W
      + '\\.awayDice\\(`under\\|\\$\\{\\1\\}\\|plan`\\):Math\\.random\\),' + W + '=(' + W + ')\\(' + W + ',\\4\\),').exec(code);
    const loot = sim && new RegExp('loot:(' + W + ')\\(' + W + ',' + W + ',' + W + ',\\$?' + W + '\\),foes:').exec(code.slice(sim.index, sim.index + 12000));
    return loot ? code.slice(0, sim.index) + slot + '.inner={plan:' + sim[3] + ',foes:' + sim[5] + ',state:' + sim[6] + ',loot:' + loot[1] + '};' + code.slice(sim.index) : code;
  }

  // 拿到游戏的模块表，并且不让这份副本封口（要能临时改它的规则）。v0.6.35 起各模块放在一个普通对象里，认不出时原样返回，由调用处换别的办法
  function openTable(code, slot) {
    return code.replace(/([\w$]+)=function\(\)\{Object\.isFrozen\(([\w$]+)\)\|\|\(\["ART_STILL"/, (all, name, ns) =>
      name + '=function(){' + slot + '.ns=' + ns + ';return;Object.isFrozen(' + ns + ')||(["ART_STILL"');
  }

  // ---- 直接推演：照游戏的规则自己算一趟 ----
  // 游戏每走一步都要整理存档、生成给画面用的事件，一趟几百层很费时间，而推演只要知道胜负、层数和用时。
  // 能力值、招式、经验、路线、掉落仍向游戏要，这里只重写「一回合怎么打」，掷骰子的次数和先后与游戏完全相同。
  // 每次计算前都和游戏原本的算法逐场比对，有一场不同就整个停用。
  function create(ns, { plan, foes: foesOf, state: stateOf, loot: lootOf }) {
    const G = ns.Game, C = ns.CONFIG, U = C.UNDERGROUND, FX = C.STATUS_FX, RESIST = C.STATUS_RESIST;
    const DITTO = 132, NAMES = [null, 'burn', 'poison', 'sleep', 'freeze', 'paralysis'], CODE = { burn: 1, poison: 2, sleep: 3, freeze: 4, paralysis: 5, confusion: 6 };
    const BURN = 1, POISON = 2, SLEEP = 3, FREEZE = 4, PARALYSIS = 5, CONFUSION = 6;
    const TRI = ['burn', 'paralysis', 'freeze'], FOE_CUT = C.ENEMY_DAMAGE.trainer ?? 1;
    const slow = NAMES.map((name) => FX.STAT[name] || ['', 1]);
    const cut = (stat) => slow.map(([name, mult]) => (name === stat ? mult : 1)), ATK = cut('atk'), SPA = cut('spa'), DEF = cut('def'), SPD = cut('spd');
    const hard = NAMES.map((name) => RESIST.ON.includes(name));
    const eff = (type, types, raw) => {
      let value = 1;
      for (const t of types) value *= ns.TYPE_CHART[type]?.[t] ?? 1;
      return raw ? value : Math.min(C.TYPE_EFF_MAX, Math.max(C.TYPE_EFF_MIN, value));
    };
    let base, road, coins, themes, routes, loots, books, kins, profiles, foeKinds, serial, scenes, scene, pairs, pairCount;

    const reset = () => {
      base = null;
      themes = new Map(); routes = new Map(); loots = new Map(); books = new Map(); kins = new Map(); profiles = new Map(); foeKinds = new Map(); scenes = new Map();
      serial = pairCount = 0;
    };

    // 招式表：同一种精灵、同一等级、同样的禁用招式只整理一次
    function bookOf(mon) {
      const name = mon.id + '|' + mon.level + '|' + (mon.ban ? JSON.stringify(mon.ban) : '');
      let book = books.get(name);
      if (book) return book;
      book = { moves: [], tricks: [], against: [] };
      for (const [level, key] of G.learnOf(mon)) {
        const move = ns.MOVES[key];
        if (level > mon.level || !move) continue;
        const effect = ns.STATUS.MOVES[key];
        if (effect && !(G.movePower(key) > 0)) book.tricks.push({ type: move.type, status: CODE[effect[0]], chance: Math.min(move.acc || effect[1], ns.STATUS.capOf(key)) });
        if (C.MOVE_BLACKLIST.includes(key)) continue;
        const power = G.movePower(key, mon);
        if (power > 0) book.moves.push(moveOf(key, move, power, G.moveAcc(key, mon), G.minPower(key)));
      }
      books.set(name, book);
      return book;
    }
    function moveOf(key, { type, cat }, power, acc, min, typeless) {
      const multi = typeless ? null : C.MULTI_HIT[key], effect = ns.STATUS.MOVES[key];
      return {
        type, phys: cat === 'phys', power, acc, min, typeless: !!typeless, fire: type === 'fire',
        multi: multi == null ? 0 : multi === '2-5' ? -1 : multi, each: ns.MOVES[key]?.power || 0, vary: typeless ? null : varyOf(key),
        tri: effect?.[0] === 'tri', status: effect ? CODE[effect[0]] || 0 : 0, chance: effect ? Math.min(effect[1], ns.STATUS.capOf(key)) : 0, drain: C.DRAIN?.[key] || 0,
      };
    }
    // 威力会变的招式（v0.6.40 起）：byStatus 看双方的异常状态，byHp 看血量。都没有就是固定威力
    function varyOf(key) {
      const hp = C.POWER_HP?.[key], when = C.POWER_IF?.[key];
      if (!hp && !when) return null;
      const list = (names) => names && NAMES.map((name) => names.includes(name));
      return { base: G.movePower(key), hp, byHp: !!(hp || when.half), foe: list(when?.foe), self: list(when?.self), fullAtk: !!when?.fullAtk, cure: !!when?.cure };
    }
    const part = (hp, max) => Math.min(1, Math.max(0, hp / Math.max(1, max)));
    // 现在的威力是平时的几倍。a、b 是场上的双方，要用到血量；sa、sb 是异常状态
    function powerNow(vary, a, b, sa, sb) {
      const { hp } = vary;
      if (hp) {
        if (hp.low) { const left = Math.floor(48 * part(a.hp, a.max)); return hp.low.find(([top]) => left <= top)[1] / vary.base; }
        return Math.max(1 / vary.base, hp.foe ? part(b.hp, b.max) : part(a.hp, a.max));
      }
      return !(vary.foe ? vary.foe[sb] : vary.self ? vary.self[sa] : b.hp * 2 <= b.max) ? 1 : vary.fullAtk ? 2 / ATK[sa] : 2;
    }
    // 招式表对某种属性的对手：克制、本系和天气加成都是固定的
    function listOf(a, b) {
      const at = scene.n * 512 + b.kin;
      let list = a.book.against[at];
      if (list) return list;
      const moves = a.book.moves.map((move, order) => {
        const bonus = (a.types.includes(move.type) ? 1.5 : 1) * weather(move.type);
        return { move, order, bonus, worth: eff(move.type, b.types), aim: move.acc / 100 * (a.types.includes(move.type) ? 1.5 : 1) * weather(move.type) };
      });
      return a.book.against[at] = {
        moves,
        // 能稳定打倒对手时的挑选顺序：命中高的先，再看威力
        finish: moves.filter((x) => x.worth !== 0).sort((x, y) => y.move.acc - x.move.acc || y.move.power - x.move.power || x.order - y.order),
        // 有看血量的招式时，每次出手都要重新挑
        live: moves.some((x) => x.worth !== 0 && x.move.vary?.byHp),
        tricks: a.book.tricks.filter((x) => eff(x.type, b.types, true) !== 0 && !b.immune[x.status]).reverse(),
      };
    }

    // 一只精灵在推演里会用到的全部数值。同样的精灵只算一次
    function profileOf(mon, name) {
      const known = profiles.get(name);
      if (known) return known;
      const types = G.DEX[mon.id].types, breed = types.join();
      if (!kins.has(breed)) kins.set(breed, { n: kins.size, immune: NAMES.map((status, code) => code > 0 && !ns.STATUS.canGet({ id: mon.id }, status)).concat(false) });
      const { n: kin, immune } = kins.get(breed);
      const profile = { id: mon.id, mon: { ...mon }, name, n: ++serial, kin, foe: !!mon.foe, level: G.lvl(mon), stats: G.statsOf(mon), max: G.maxHp(mon), types, immune, book: bookOf(mon), xp: 0 };
      profiles.set(name, profile);
      return profile;
    }
    const nameOf = (m) => JSON.stringify([m.id, m.level, m.rank || 0, m.shiny ? [m.uid, m.src] : 0, m.taste ?? 0, m.statMult ?? 1, m.hpMult ?? 1, !!m.foe, m.ban || 0, !!m.lent]);
    const turned = (profile, id) => (profile.id === DITTO && id !== DITTO ? profileOf({ ...profile.mon, id }, profile.name + '>' + id) : profile);
    const weather = (type) => (scene.mult[type] ??= ns.WEATHER?.damageMult(scene.node, type) ?? 1);
    const gaps = [];
    const gapOf = (a, b) => (gaps[a.level - b.level + 200] ??= C.LEVEL_GAP ** (a.level - b.level));

    // 一招打出去的固定部分；之后只差会心和浮动
    function hitOf(a, b, sa, sb, move, bonus, worth, times = 1) {
      const force = move.phys ? a.stats.atk * ATK[sa] : a.stats.spa * SPA[sa], guard = move.phys ? b.stats.def * DEF[sb] : b.stats.spd * SPD[sb], gap = gapOf(a, b);
      const baseOf = (power) => ((2 * a.level / 5 + 2) * power * force / guard / 50 + 2) * bonus * worth * gap;
      const { multi } = move;
      return { move, nothing: !(move.power > 0), acc: move.acc, worth, base: baseOf(move.power * times), hits: Array.isArray(multi) ? multi.map(baseOf) : multi, each: multi && !Array.isArray(multi) ? baseOf(move.each) : 0 };
    }
    // 甲打乙时平时选哪一招：期望伤害最高的
    function bestOf(a, b, sa, sb, me, you) {
      const { moves } = listOf(a, b), base = 2 * a.level / 5 + 2;
      const atk = a.stats.atk * ATK[sa], spa = a.stats.spa * SPA[sa], def = Math.max(1, b.stats.def * DEF[sb]), spd = Math.max(1, b.stats.spd * SPD[sb]);
      let top = 0, best = null;
      for (let i = 0; i < moves.length; i++) {
        const x = moves[i], { move } = x, { vary } = move;
        const value = (base * (vary && !vary.cure ? move.power * powerNow(vary, me, you, sa, sb) : move.power) * (move.phys ? atk : spa) / (move.phys ? def : spd) / 50 + 2) * x.aim * x.worth;
        if (value > top) { top = value; best = x; }
      }
      if (best) return hitOf(a, b, sa, sb, best.move, best.bonus, best.worth, best.move.vary ? powerNow(best.move.vary, me, you, sa, sb) : 1);
      if (moves.length) return hitOf(a, b, sa, sb, moveOf('struggle', ns.MOVES.struggle, G.movePower('struggle'), G.moveAcc('struggle'), 0, true), 1, 1);
      const { key, power, acc, typeless } = G.bestMoveAgainst(a.mon, b.types), move = ns.MOVES[key] || {};
      return hitOf(a, b, sa, sb, moveOf(key, move, power, acc, 0, typeless), typeless ? 1 : (a.types.includes(move.type) ? 1.5 : 1) * weather(move.type), typeless ? 1 : eff(move.type, b.types));
    }
    // 能稳定打倒对手时改用命中最高的一招。按挑选顺序留下「伤害比前面都高」的几招，用时取第一个够的
    function killsOf(a, b, sa, sb, me, you) {
      const { finish } = listOf(a, b), base = 2 * a.level / 5 + 2, gap = gapOf(a, b), list = [];
      const atk = a.stats.atk * ATK[sa], spa = a.stats.spa * SPA[sa], def = b.stats.def * DEF[sb], spd = b.stats.spd * SPD[sb];
      let reach = 0;
      for (let i = 0; i < finish.length; i++) {
        const x = finish[i], { move } = x, more = move.vary ? powerNow(move.vary, me, you, sa, sb) : 1;
        let least = Math.max(1, Math.floor((base * (move.min * more) * (move.phys ? atk : spa) / (move.phys ? def : spd) / 50 + 2) * x.bonus * x.worth * gap * .85));
        if (a.foe) least = Math.max(1, Math.round(least * FOE_CUT));
        if (least > reach) { reach = least; list.push({ least, hit: hitOf(a, b, sa, sb, move, x.bonus, x.worth, more) }); }
      }
      return { reach, list };
    }
    function pairOf(a, b) {
      let row = pairs.get(a.n);
      if (!row) pairs.set(a.n, row = new Map());
      let pair = row.get(b.n);
      if (!pair) {
        row.set(b.n, pair = { as: turned(a, b.id), best: [], kills: [], match: null });
        pairCount++;
      }
      return pair;
    }
    // me、you 是场上的双方；只看对阵分时按满血算
    const full = (p) => ({ hp: p.max, max: p.max });
    const now = (m, p) => (m.p === p ? m : { hp: m.hp, max: p.max });
    const bestIn = (pair, b, s, me, you) => (me && listOf(pair.as, b).live ? bestOf(pair.as, b, s >> 3, s & 7, now(me, pair.as), you) : pair.best[s] ??= bestOf(pair.as, b, s >> 3, s & 7, full(pair.as), full(b)));
    const killsIn = (pair, b, s, me, you) => (me && listOf(pair.as, b).live ? killsOf(pair.as, b, s >> 3, s & 7, now(me, pair.as), you) : pair.kills[s] ??= killsOf(pair.as, b, s >> 3, s & 7, full(pair.as), full(b)));
    // 换人看的对阵分：双方各要几下打倒对手
    const turnsOf = (a, b) => {
      const hit = bestIn(pairOf(a, b), b, 0);
      const damage = hit.nothing || !hit.worth ? 0 : Math.max(1, Math.floor(hit.base * 1 * .925)) * (hit.acc ?? 100) / 100;
      return damage > 0 ? Math.max(1, b.max / damage) : 1e3;
    };
    const matchOf = (a, b) => (pairOf(a, b).match ??= Math.log2(turnsOf(b, a) / turnsOf(a, b)));

    function foeOf(node) {
      const [id, level, rank] = node.team[0], mult = node.statMult > 1 ? node.statMult : 1, key = id + '|' + level + '|' + (rank || 0) + '|' + mult;
      let kind = foeKinds.get(key);
      if (!kind) {
        const mon = { uid: 'foe', id, level: Math.min(C.MAX_LEVEL, Math.max(1, level)), xp: 0, shiny: false, foe: true, hpMult: 1 };
        if (rank) mon.rank = rank;
        if (mult > 1) mon.statMult = mult;
        const low = C.XP_LOW, ref = C.XP_BASE_REF;
        kind = profileOf(mon, 'foe|' + key);
        kind.xp = (low && mon.level < low.BELOW ? 1 + (low.MAX - 1) * Math.min(1, (low.BELOW - mon.level) / (low.BELOW - 2)) : 1) * G.levelXp(mon.level) / C.XP_WINS_PER_LEVEL * Math.sqrt((ns.BASE_EXP[id] || ref) / ref) * 1.5;
        foeKinds.set(key, kind);
      }
      return kind;
    }

    // 推演时游戏用的是一份只有三只队员的临时存档，整次计算共用这一份
    function open(mons, theme) {
      if (!base) {
        base = stateOf(mons, theme);
        const adv = G.S.adv, link = base.link && JSON.parse(JSON.stringify(base.link));
        G.sandbox(base, () => {
          const own = ns.Adventure.ensure();
          G.S.team = [];
          G.S.link = link;
          Object.assign(own, { unlocked: adv?.unlocked || 0, badges: [...(adv?.badges || [])], chapter: adv?.chapter || 0 });
          Object.assign(own, { nodes: [], node: 0, battle: null, pending: null, event: null, zone: null, tower: null });
          const region = ns.STORY.regionOf(own.chapter)?.key;
          coins = C.CASINOS.some((x) => x.regions.includes(region) && own.badges.includes(x.after));
        });
        road = Array.isArray(base.road);
      }
      // 游戏按「是不是同一份存档」记住哪些精灵属于玩家（影响异色加成），所以每趟都换一个新的外壳
      const fresh = ({ hp, status, ...mon }) => JSON.parse(JSON.stringify(mon));
      const own = mons.map(fresh), uids = own.map((m) => m.uid);
      // v0.6.40 起，队里的阿尔宙斯每场会换成仓库里同色的、最克制对手的那个形态
      const god = typeof G.godFaces === 'function' && mons.find((m) => G.isArceus(m.id));
      if (god && mons.filter((m) => G.isArceus(m.id)).length > 1) throw new Error('一队只能有一只阿尔宙斯');
      const others = god ? G.S.mons.filter((m) => G.isArceus(m.id) && !m.shiny === !god.shiny && !uids.includes(m.uid)).map(fresh) : [];
      base.adv.node = 0;
      delete base.adv.face;
      return { ...base, mons: [...own, ...others], team: uids, road: [...uids] };
    }

    // full 为真时连同逐层记录、对手名单一起给出，字段和游戏自己的结果同名
    function run(mons, theme, start, seed, full) {
      const routeKey = seed + '|' + start + '|' + theme.key;
      let route = routes.get(routeKey);
      if (!route) {
        if (!themes.has(theme.key)) themes.set(theme.key, foesOf(theme));
        route = plan(theme, themes.get(theme.key), start, G.awayDice(`under|${seed}|plan`));
        route.kinds = [];
        if (route.nodes.some((n) => n.weatherDamage)) throw new Error('未知地形');
      }
      routes.delete(routeKey);
      routes.set(routeKey, route);
      if (routes.size > 6) routes.delete(routes.keys().next().value);
      const out = G.sandbox(open(mons, theme), () => fightOn(route, start, G.awayDice(`under|${seed}|fight`), full));
      // 主题只影响掉的是哪种石板，数量和其余掉落都一样，所以各主题共用一份
      const lootKey = seed + '|' + start, floors = out.floors;
      let loot = loots.get(lootKey);
      if (!loot || loot.length < floors) loots.set(lootKey, loot = lootOf(Math.max(floors, Math.min(U.FLOORS, floors + 30)), theme, start, seed));
      const upTo = (map) => Object.fromEntries(Object.entries(map).filter(([floor]) => +floor <= floors + 1));
      return { ...out, loot: loot.slice(0, floors), ...full ? { foes: route.foes.slice(0, floors + 1), gfoes: upTo(route.gfoes), camps: route.camps.filter((floor) => floor <= floors + 1) } : {} };
    }

    function fightOn(route, start, rng, full) {
      const { nodes, floorAt } = route, adv = G.S.adv;
      adv.nodes = nodes;
      const sky = ns.DAYTIME.phase().key + '|' + ns.WEATHER.current(nodes[0]);
      scene = scenes.get(sky);
      if (!scene) scenes.set(sky, scene = { n: scenes.size, node: nodes[0], mult: {}, pairs: new Map() });
      pairs = scene.pairs;
      // 对阵表较占内存，太大就清掉重来
      if (pairCount > 60000) { for (const other of scenes.values()) other.pairs.clear(); pairCount = 0; }
      if (G.activeTeam().length !== G.S.team.length) throw new Error('有队员不能参加');
      const xpBuff = G.buffMult('xp');
      const team = G.S.team.map((uid) => {
        const mon = { ...G.getMon(uid) }, profile = profileOf(mon, nameOf(mon));
        delete mon.hp;
        const member = { mon, p: profile, max: profile.max, hp: profile.max, status: 0, sleep: 0, bit: 0, confused: 0, missed: false, sr: 0, lent: !!mon.lent, open: !G.capped(mon), gained: 0 };
        const faces = road && !mon.lent && G.godFaces ? G.godFaces(G.getMon(uid)) : [];
        // 第一个是它自己，其余按仓库里的顺序；own 记着自己排在第几
        if (faces.length > 1) { member.faces = faces.map((f) => ({ p: f.uid === uid ? null : profileOf({ ...f }, nameOf(f)), missed: false })); member.own = member.face = faces.findIndex((f) => f.uid === uid); }
        return member;
      });
      const faceOf = (m, i) => m.faces[i].p || m.self || m.p;
      const wear = (m, i) => {
        if (i === m.face) return;
        if (m.face === m.own) m.self = m.p;
        m.faces[m.face].missed = m.missed;
        m.p = faceOf(m, i); m.missed = m.faces[i].missed; m.face = i;
        const left = m.hp / m.max;
        m.max = m.p.max;
        m.hp = Math.max(1, Math.round(m.max * left));
      };
      let order = [...team], line = road ? [...team] : null;
      const shuffle = (list) => {
        const out = [...list];
        for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
        return out;
      };
      const mix = () => { order = shuffle(order); line = line ? shuffle(line) : [...order]; };
      const resist = (m) => Math.max(RESIST.FLOOR, RESIST.STEP ** m.sr);
      const canGet = (m, code) => (code === CONFUSION ? !m.confused : !m.status && !m.p.immune[code]);
      const inflict = (m, code) => {
        if (code === CONFUSION) { m.confused = 2 + Math.floor(rng() * 4); return; }
        m.status = code; m.bit = 0;
        if (code === SLEEP) m.sleep = 1 + Math.floor(rng() * 3);
        if (hard[code]) m.sr++;
      };
      const roll = (base) => Math.max(1, Math.floor(base * (rng() < C.CRIT_CHANCE ? C.CRIT_MULT : 1) * (.85 + rng() * .15)));

      let steps = 0, node = 0, floors = 0, extra = 0, last = 0, calm = 0;
      let guards = 0, lost = null;
      const at = [], xp = Object.fromEntries(team.map((m) => [m.mon.uid, []]));
      // 从很深的地方起，每层用时另算（v0.6.35 起：250 层以后）
      const deepFrom = U.WALL_DEEP?.FROM ?? Infinity, wallsAt = (floor) => [0, 1, 2, 3].map((n) => ns.Underground.wallMs(n, start, floor) / U.STEP_MS);
      const wall = wallsAt(1), deepWall = deepFrom < Infinity ? wallsAt(deepFrom) : wall;
      let standing = team.length;
      const climb = (to) => {
        for (; floors < to; floors++) {
          if (floors + 1 >= start) {
            extra += U.FLOOR_EXTRA + (floors + 1 >= deepFrom ? deepWall : wall)[Math.min(3, standing)];
            last = Math.round(steps + extra);
          }
          // 借来的精灵不在临时存档里，游戏总当它还站着
          if (floors + 1 >= start) { standing = 0; for (const m of team) if (m.lent || Math.round(m.hp / m.max * 100) / 100 > 0) standing++; }
          if (full) { at.push(floors + 1 < start ? 0 : last); for (const m of team) xp[m.mon.uid].push(floors + 1 < start ? 0 : m.gained); }
        }
      };

      // 一场对战；返回 false 表示全队倒下
      const battle = (spot) => {
        rng();   // 给对手编号
        const kind = route.kinds[node] ||= foeOf(spot);
        const foe = { p: kind, max: kind.max, hp: kind.max, status: 0, sleep: 0, bit: 0, confused: 0, missed: false, sr: 0 };
        for (const m of team) { m.confused = 0; m.sr = 0; }
        for (const m of team) {
          if (!m.faces || !(m.hp > 0)) continue;
          let top = m.face, score = matchOf(m.p, kind) + .05;
          m.faces.forEach((f, i) => { if (i !== m.face) { const value = matchOf(faceOf(m, i), kind); if (value > score) { top = i; score = value; } } });
          wear(m, top);
        }
        // 出场顺序：对阵分高的先上，同分照原来的先后
        const ready = [];
        for (const m of line) {
          if (!(m.hp > 0)) continue;
          m.edge = matchOf(m.p, kind);
          let i = ready.length;
          while (i && ready[i - 1].edge < m.edge) { ready[i] = ready[i - 1]; i--; }
          ready[i] = m;
        }
        let at = 0, ally = ready[0], first = null, second = null, turn = 0;
        calm = 0;
        const speed = (m) => m.p.stats.spe * (m.status === PARALYSIS ? .25 : 1);
        const won = (fled) => {
          node++;
          if (spot.guard) guards++;
          if (fled) return true;
          for (const m of team) {
            if (!m.open) continue;
            const amount = kind.xp * (m === ally ? C.XP_ACTIVE_BONUS : 1) * xpBuff;
            m.gained += Math.round(amount);
            if (m.lent) continue;
            // 换了形态时，经验仍记在原来那只身上，场上这只不变
            if (m.faces && m.face !== m.own) {
              delete m.mon.hp;
              if (G.gainXp(m.mon, amount).levels) { m.self = profileOf(m.mon, nameOf(m.mon)); m.open = !G.capped(m.mon); }
              continue;
            }
            m.mon.hp = m.hp;
            if (G.gainXp(m.mon, amount).levels) {
              m.p = profileOf(m.mon, nameOf(m.mon)); m.max = m.p.max; m.hp = Math.min(m.mon.hp, m.max); m.open = !G.capped(m.mon);
            }
          }
          if (coins && rng() < C.COINS.trainerChance) rng();
          return true;
        };
        for (;;) {
          if (++steps > 2e5) return false;
          if (ally.hp <= 0) {
            // 倒下后换下一只要占一步
            ally = ready[++at];
            if (first && first !== foe) first = null;
            if (second && second !== foe) second = null;
            continue;
          }
          if (!first && !second) {
            turn++;
            if (++calm > C.STALL_ROUNDS || turn > C.MAX_ROUNDS) {
              const ours = team.reduce((n, m) => n + m.hp, 0) / (team.reduce((n, m) => n + m.max, 0) || 1);
              return won(!(ours > foe.hp / foe.max));
            }
            const lead = [ally, foe], pace = [speed(ally), speed(foe)];
            if (pace[0] === pace[1]) lead.sort(() => rng() - .5);
            else if (pace[1] > pace[0]) lead.reverse();
            [first, second] = lead;
          }
          const me = first || second, you = me === foe ? ally : foe;
          if (first) first = null; else second = null;
          // 行动前：睡眠、冰冻、麻痹、混乱
          let skip = false;
          if (me.status === SLEEP) { if (me.sleep > 0) { me.sleep--; skip = true; } else me.status = 0; }
          else if (me.status === FREEZE) { if (rng() >= C.THAW_CHANCE) skip = true; else me.status = 0; }
          else if (me.status === PARALYSIS) { me.bit++; if (rng() < C.FULL_PARA_CHANCE) skip = true; }
          if (!skip && me.confused) {
            if (--me.confused <= 0) me.confused = 0;
            else if (rng() < C.CONFUSION_SELF_HIT) {
              const s = me.p.stats;
              calm = 0; skip = true;
              me.hp = Math.max(0, me.hp - Math.max(1, Math.floor((2 * me.p.level / 5 + 2) * 40 * s.atk / s.def / 50 + 2)));
            }
          }
          if (!skip) {
            rng();   // 选目标
            const pair = pairOf(me.p, you.p), s = me.status * 8 + you.status, kills = killsIn(pair, you.p, s, me, you);
            let hit = null, trick = null;
            if (kills.reach >= you.hp) hit = kills.list.find((k) => k.least >= you.hp).hit;
            else for (const x of listOf(me.p, you.p).tricks) if (canGet(you, x.status)) { trick = x; break; }
            if (trick && (rng() < C.STATUS_MOVE_CHANCE || bestIn(pair, you.p, s, me, you).move.typeless)) {
              if (!(rng() * 100 >= trick.chance * (hard[trick.status] ? resist(you) : 1))) { inflict(you, trick.status); calm = 0; }
            } else {
              hit ||= bestIn(pair, you.p, s, me, you);
              let damage = 0;
              if (!hit.nothing) {
                if (me.missed) me.missed = false;
                else if (rng() * 100 > hit.acc) { me.missed = true; hit = null; }
                if (hit && hit.worth) {
                  if (hit.hits) {
                    let count = hit.hits;
                    if (count === -1) { count = 2; for (let r = rng(), i = 0; i < C.MULTI_HIT_ODDS.length && (r -= C.MULTI_HIT_ODDS[i]) > 0; i++) count = i + 3; }
                    for (let i = 0, n = count.length || count; i < n; i++) {
                      const one = roll(count.length ? count[i] : hit.each);
                      damage += me === foe ? Math.max(1, Math.round(one * FOE_CUT)) : one;
                    }
                  } else {
                    damage = roll(hit.base);
                    if (me === foe) damage = Math.max(1, Math.round(damage * FOE_CUT));
                  }
                }
              }
              if (damage) {
                calm = 0;
                const before = you.hp;
                you.hp = Math.max(0, before - damage);
                if (hit.move.drain) me.hp += Math.min(me.max - me.hp, Math.max(1, Math.ceil(me.max * hit.move.drain)));
                if (you.hp > 0) {
                  // 唤醒巴掌、清醒：打中后顺带治好对方的异常状态
                  if (hit.move.vary?.cure && hit.move.vary.foe[you.status]) { you.status = you.sleep = you.bit = 0; }
                  if (you.status === FREEZE && hit.move.fire) you.status = 0;
                  const { status, tri, chance } = hit.move;
                  if (status || tri) {
                    const code = tri ? CODE[TRI[Math.floor(rng() * 3)]] : status;
                    if (rng() * 100 < chance * (hard[code] ? resist(you) : 1) && canGet(you, code)) inflict(you, code);
                  }
                }
              }
            }
          }
          if (foe.hp <= 0) return won(false);
          if (ally.hp <= 0 && at + 1 >= ready.length) return false;
          // 行动后：麻痹到期、灼伤和中毒扣血
          if (me.hp > 0) {
            if (me.status === PARALYSIS) { if (FX.PARA_TURNS && me.bit >= FX.PARA_TURNS) { me.status = 0; me.bit = 0; } }
            else if (me.status === BURN || me.status === POISON) {
              calm = 0;
              me.hp = Math.max(0, me.hp - Math.max(1, Math.floor(me.max / 8)));
              me.bit++;
              if (foe.hp <= 0) return won(false);
              if (ally.hp <= 0 && at + 1 >= ready.length) return false;
              if (FX.DOT_TURNS && me.bit >= FX.DOT_TURNS && me.hp > 0) { me.status = 0; me.bit = 0; }
            }
          }
        }
      };

      for (;;) {
        mix();
        steps++;
        const spot = nodes[node];
        if (spot.type === 'heal') {
          for (const m of team) { if (m.faces) wear(m, m.own); m.hp = m.max; m.status = m.sleep = m.confused = m.bit = 0; }
          line = [...order];
          node++;
        } else {
          climb((floorAt[node] ?? U.FLOORS + 1) - 1);
          if (!battle(spot)) { lost = spot.guard ? 'guard' : 'wild'; break; }
        }
        climb((floorAt[node] ?? U.FLOORS + 1) - 1);
        if (node >= nodes.length) return { floors, end: last, steps, guards, lost, at, xp };
        if (steps > 2e5) break;
      }
      return { floors, end: Math.max(last, Math.round(steps + extra)), steps, guards, lost, at, xp };
    }

    reset();
    return { reset, run };
  }

  const kit = { expose, openTable, create, source: '({expose:' + expose + ',openTable:' + openTable + ',create:' + create + '})' };
  if (typeof module === 'object' && module.exports) module.exports = kit;
  else globalThis.SpiderSwift = kit;
})();
