// 重新生成配队数据以后，把对应的规则指纹写进 battle-rules.js。
// 用法：node scripts/battle-rules.cjs <游戏 app.js>；update-battle-data.js 跑完会自动调用
'use strict';
const fs = require('fs'), path = require('path');
const plugin = path.join(__dirname, '..', '蛛-pokecatch助手缝合版'), file = path.join(plugin, 'battle-rules.js');
function write(ns) {
  const marks = require(file).digest(ns), empty = Object.keys(marks).filter(name => !marks[name]);
  if (empty.length) throw Error('读不出这些规则：' + empty.join('、'));
  const before = fs.readFileSync(file, 'utf8');
  const after = before.replace(/const KNOWN = \{[^}]*\};/, () => 'const KNOWN = ' + JSON.stringify(marks) + ';');
  if (!/const KNOWN = \{[^}]*\};/.test(before)) throw Error('没找到 KNOWN');
  if (after !== before) fs.writeFileSync(file, after);
  return { marks, changed: after !== before };
}
module.exports = { write };
if (require.main === module) {
  const { ns } = require(path.join(plugin, 'ug-sandbox.js')).bootGame(fs.readFileSync(process.argv[2], 'utf8'));
  console.log(write(ns));
  process.exit(0);
}
