// 游戏更新后，用新版游戏文件重新生成模拟配队用的数据。
// 用法：node scripts/update-battle-data.js <游戏 app.js> <游戏 lang-zh-Hans.js>
// 只读游戏文件，在插件自己的沙盒里启动一份副本，再把数值写回 elite-engine/data 里的两个文件。
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const [appFile, langFile] = process.argv.slice(2);
if (!appFile || !langFile) {
  console.error('用法：node scripts/update-battle-data.js <app.js> <lang-zh-Hans.js>');
  process.exit(1);
}
const plugin = path.join(__dirname, '..', '蛛-pokecatch助手缝合版');
const dataFile = path.join(plugin, 'elite-engine', 'data', 'game_data.json');
const fightFile = path.join(plugin, 'elite-engine', 'data', 'reachability_battles.json');
const { ns } = require(path.join(plugin, 'ug-sandbox.js')).bootGame(fs.readFileSync(appFile, 'utf8'));
const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
const fights = JSON.parse(fs.readFileSync(fightFile, 'utf8'));
const before = JSON.parse(JSON.stringify({ data, fights }));

const langBox = { window: {} };
vm.runInNewContext(fs.readFileSync(langFile, 'utf8'), langBox);
const lang = langBox.window.I18N_DATA['zh-Hans'];
const phrases = langBox.window.I18N['zh-Hans'] || langBox.window.I18N;
const plain = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
const same = (a, b) => {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1e-9;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const x = Object.keys(a), y = Object.keys(b);
  return x.length === y.length && x.every((k) => same(a[k], b[k]));
};
// 数值没变时保留原来的写法，避免只有小数误差的改动
const put = (target, key, value) => {
  if (value === undefined) delete target[key];
  else if (!same(target[key], value)) target[key] = value;
};
const phrase = (fr, box = phrases) => {
  if (typeof box[fr] === 'string') return box[fr];
  for (const part of Object.values(box)) {
    const hit = part && typeof part === 'object' && !Array.isArray(part) ? phrase(fr, part) : null;
    if (hit) return hit;
  }
  return null;
};
const moveName = (key) => {
  const hit = lang.moves?.[key];
  return (Array.isArray(hit) ? hit[0] : hit) || null;
};

const G = ns.Game, C = plain(ns.CONFIG), D = G.DEX, zones = ns.LegendZones, status = ns.STATUS;
const total = (stats) => Object.values(stats).reduce((a, b) => a + b, 0);
data.config = C;
data.meta.version = String(C.VERSION);

// 精灵
const template = data.pokemon.find((p) => p.is_special && p.unique);
const known = new Set(data.pokemon.map((p) => p.id));
for (const id of Object.keys(D).map(Number).filter((x) => !known.has(x))) {
  const d = D[id];
  if (!d.unique) throw new Error('出现新的普通精灵，请先补上地区、形态等资料：' + id + ' ' + d.name);
  data.pokemon.push({
    ...plain(template), id, num: d.num, key: d.key, name_fr: d.name, name_zh: phrase(d.name) || d.name, name_en: d.name,
    base_id: d.num, candy_family: id, family_of: [id], family_root: id, base_exp: ns.BASE_EXP?.[id] ?? template.base_exp,
  });
  data.side_modes.shiny_locked_ids = [...data.side_modes.shiny_locked_ids, id].sort((a, b) => a - b);
  console.log('新增精灵', id, phrase(d.name) || d.name);
}
for (const p of data.pokemon) {
  const d = D[p.id];
  if (!d) throw new Error('游戏里已经没有这只精灵：' + p.id);
  put(p, 'types', plain(d.types));
  put(p, 'stats', plain(d.stats));
  put(p, 'bst', total(d.stats));
  put(p, 'captureRate', d.captureRate);
  put(p, 'legendary', !!d.legendary);
  put(p, 'mythical', !!d.mythical);
  put(p, 'learnAll', plain(G.learnAllOf({ id: p.id })).map(([level, move]) => [level, move]));
}

// 形态：能力、属性和专属招式跟着游戏走
const liveForms = new Map(ns.FORMS.LIST.map((f) => [f.id, f]));
for (const f of data.forms.list) {
  const live = liveForms.get(f.id);
  if (!live) throw new Error('游戏里已经没有这个形态：' + f.id);
  liveForms.delete(f.id);
  for (const key of ['types', 'stats', 'move', 'moves']) put(f, key, plain(live[key]));
}
if (liveForms.size) throw new Error('出现新的形态，请先补上资料：' + [...liveForms.keys()].join('、'));

// 招式
for (const [key, m] of Object.entries(ns.MOVES)) {
  const v = data.moves[key] ||= { key, name_fr: m.name, name_zh: moveName(key) };
  if (!v.name_zh) throw new Error('缺少招式中文名：' + key);
  data.i18n_zh.moves[key] ||= v.name_zh;
  put(v, 'type', m.type);
  put(v, 'cat', m.cat);
  put(v, 'power_raw', m.power);
  put(v, 'power', G.movePower(key));
  put(v, 'power_learn', G.movePower(key, { learn: true }));
  put(v, 'min_power', G.minPower(key));
  put(v, 'acc_raw', m.acc ?? null);
  put(v, 'acc', G.moveAcc(key));
  put(v, 'multi_hit', C.MULTI_HIT?.[key] ?? null);
  put(v, 'blacklisted', (C.MOVE_BLACKLIST || []).includes(key));
  const effect = status.MOVES[key];
  if (!effect) v.status_effect = null;
  else {
    const cap = status.capOf(key), old = v.status_effect;
    if (!old || old.status !== effect[0] || old.raw_chance !== effect[1] || old.cap !== cap) {
      v.status_effect = { status: effect[0], raw_chance: effect[1], cap, chance: Math.min(effect[1], cap) };
    }
  }
}
data.status.moves = plain(status.MOVES);
for (const kind of Object.keys(data.status.immunities)) {
  const immune = Object.keys(data.type_chart).filter((type) => {
    const list = data.pokemon.filter((p) => p.types.includes(type));
    return list.length && list.every((p) => !status.canGet({ id: p.id }, kind));
  });
  if (kind !== 'confusion' && !same([...data.status.immunities[kind]].sort(), immune.sort())) data.status.immunities[kind] = immune;
}

// 天气
for (const [key, w] of Object.entries(C.WEATHER.TYPES)) {
  const v = data.weather.types[key] ||= { key, name_fr: w.name, name_zh: phrase(w.name) || w.name, daylight: false };
  if (w.icon) put(v, 'icon', w.icon);
  if (w.encounters) put(v, 'encounters', plain(w.encounters));
  put(v, 'damage', plain(w.damage || {}));
  data.i18n_zh.weather[key] ||= v.name_zh;
}

// 传说区域和超级团体战：血量、威力、专属天气
const liveZones = [...zones.ZONES, ...zones.ROAM_ZONES, ...zones.MEGA_ZONES];
const zoneById = new Map(liveZones.map((z) => [z.id, z]));
const knobs = (z, chroma) => (chroma ? zones.eliteKnobs(z.id, z.id, 5, true)
  : Object.fromEntries([1, 2, 3, 4, 5].map((tier) => [tier, zones.eliteKnobs(z.id, z.id, tier, false)])));
const zoneData = [...data.legend_zones.zones, ...data.legend_zones.roam_zones, ...data.legend_zones.mega_zones];
for (const z of zoneData) {
  const live = zoneById.get(z.id);
  if (!live) throw new Error('游戏里已经没有这个区域：' + z.id);
  if (live.hp != null) put(z, 'hp', live.hp);
  if (live.power != null) put(z, 'power', live.power);
  for (const key of ['weather', 'burst', 'when']) put(z, key, live[key] ?? null);
  if (live.tips) put(z, 'tips', plain(live.tips));
  if (live.formKnobs) put(z, 'formKnobs', plain(live.formKnobs));
  if (z.elite_knobs) put(z, 'elite_knobs', plain(knobs(z, false)));
  if (z.chroma_knobs) put(z, 'chroma_knobs', plain(knobs(z, true)));
  put(z, 'weather_damage', plain(live.weatherDamage));
}
const listed = new Set(zoneData.map((z) => z.id));
for (const z of liveZones) if (!listed.has(z.id)) throw new Error('出现新的传说区域，请先补上资料：' + z.id);
data.legend_zones.elite_config = plain(C.ELITE);
data.legend_zones.defaults = plain(C.LEGEND_ZONE);
data.legend_zones.elite_chroma = plain(zones.ELITE_CHROMA);
data.legend_zones.roaming_config = plain(C.ROAMING);

// 对战表：超级团体战的天气由区域决定，每一场都要带上，否则胜率会差很多
const dressed = (battle, z) => {
  if (!battle) return;
  put(battle, 'burst_move', z.burst ?? battle.burst_move);
  if (z.mega || battle.weather !== undefined) put(battle, 'weather', z.weather ?? undefined);
  put(battle, 'weather_damage', plain(z.weatherDamage));
  // 夜间和月相限定的区域始终按夜晚计算，其余区域不受现实昼夜影响
  put(battle, 'is_night', z.night || z.when === 'night' || z.moon ? true : undefined);
};
for (const fight of [...fights.legend_fights, ...fights.mega_zone_fights]) {
  const live = zoneById.get(fight.zone_id);
  if (!live) continue;
  const own = zoneData.find((z) => z.id === fight.zone_id);
  if (fight.battle) {
    const k = fight.mega ? own.elite_knobs[1] : zones.knobs(live.id, fight.foe_id);
    if (k?.power != null && fight.battle.power !== undefined) put(fight.battle, 'power', k.power);
    if (k?.hp != null && fight.battle.hp_power !== undefined) put(fight.battle, 'hp_power', k.hp);
  }
  dressed(fight.battle, live);
  dressed(fight.elite_template, live);
}

// 章节超级团体战
for (const raid of ns.MegaChapters.RAIDS) {
  const own = data.side_modes.mega_chapters.find((x) => x.key === raid.key);
  const fight = fights.mega_chapter_fights.find((x) => x.key === raid.key);
  if (!own || !fight) throw new Error('出现新的章节超级团体战，请先补上资料：' + raid.key);
  for (const key of ['power', 'hp', 'when', 'at']) put(own, key, plain(raid[key]));
  put(fight, 'power', raid.power);
  put(fight, 'hp_power', raid.hp);
  put(fight, 'when', raid.when);
  put(fight.battle, 'power', raid.power);
  put(fight.battle, 'hp_power', raid.hp);
  put(fight.battle, 'weather', raid.when);
}

const changes = [];
const walk = (a, b, at) => {
  if (same(a, b)) return;
  const deep = a && b && typeof a === 'object' && typeof b === 'object' && !(Array.isArray(a) && (typeof a[0] !== 'object' || a.length !== b.length || Array.isArray(a[0])));
  if (!deep) { changes.push(at + '：' + (JSON.stringify(a) ?? '无').slice(0, 90) + ' → ' + (JSON.stringify(b) ?? '无').slice(0, 90)); return; }
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) walk(a[k], b[k], at + '.' + (b[k]?.key || b[k]?.id || b[k]?.zone_id || k));
};
walk(before.data, data, '数据');
walk(before.fights, fights, '对战表');
fs.writeFileSync(dataFile, JSON.stringify(data));
fs.writeFileSync(fightFile, JSON.stringify(fights));
console.log(changes.join('\n'));
console.log('共 ' + changes.length + ' 处变化，数据版本 ' + data.meta.version);
// 数据换了，战斗页的「规则已变动」要跟着换对照值
require('./battle-rules.cjs').write(ns);
process.exit(0);
