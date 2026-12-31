'use strict';
// 随插件发布的模拟数据只保留「模」会读取的部分，减小安装包、内存和打开等待。
// 先跑 update-battle-data.js 更新数值，再跑本脚本。重复运行结果不变。
const fs = require('fs');
const path = require('path');
const dir = path.join(__dirname, '..', '蛛-pokecatch助手缝合版', 'elite-engine', 'data');
const REACH_REGION = ['key', 'name_zh', 'gen', 'aside', 'first_chapter', 'league_first_chapter', 'league_last_chapter', 'unlock_chapter', 'next_region', 'starters', 'elite_rooms'];
const GAME_DROP = ['encounters', 'habitats', 'conditional_wild', 'daily_spots', 'phenomena', 'zone_extras', 'casinos', 'shop', 'underground_fossils'];

function slim(reach, game) {
  const { chapters, strings, ...rest } = reach;
  rest.regions = Object.fromEntries(Object.entries(reach.regions).map(([key, region]) =>
    [key, Object.fromEntries(REACH_REGION.filter(k => k in region).map(k => [k, region[k]]))]));
  const data = { ...game };
  for (const key of GAME_DROP) delete data[key];
  if (data.story) data.story = { regions: data.story.regions };
  return { reach: rest, game: data };
}
module.exports = slim;
if (require.main === module) {
  for (const [file, pick] of [['reachability_battles.json', 'reach'], ['game_data.json', 'game']]) {
    const read = name => JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
    const out = JSON.stringify(slim(read('reachability_battles.json'), read('game_data.json'))[pick]);
    const before = fs.statSync(path.join(dir, file)).size;
    fs.writeFileSync(path.join(dir, file), out);
    console.log(file, Math.round(before / 1024) + ' KB → ' + Math.round(Buffer.byteLength(out) / 1024) + ' KB');
  }
}
