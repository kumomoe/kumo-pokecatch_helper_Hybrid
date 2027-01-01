'use strict';
// 交换清单「有更高形态的」「有更低形态的」：只剩一只也拿，但一家的低段和高段不会都拿走
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const c = {}; c.globalThis = c; vm.createContext(c);
vm.runInContext(fs.readFileSync(path.join(__dirname, '..', '蛛-pokecatch助手缝合版', 'trade-auto-model.js'), 'utf8'), c);
const M = c.SpiderTradeAutoModel;
const mon = (uid, species, flags, more) => ({uid, species, level: 50, rank: 0, shiny: true, tier: 0, flags, higher: false, lower: false, above: [], below: [], ...more});
// 皮丘、皮卡丘、雷丘各一只；两只雷丘里弱的那只没有提醒
const pichu = mon('a', 172, ['only'], {higher: true, above: ['b', 'c']}), pika = mon('b', 25, ['only'], {higher: true, lower: true, above: ['c'], below: ['a']}), rai = mon('c', 26, ['only'], {lower: true, below: ['a', 'b']});
const rule = more => ({shiny: true, tiers: [], reg: '', type: '', low: 0, high: 100, ...more}), gives = (rules, box, give = []) => Array.from(M.expand({give, want: [], giveRules: rules}, box, []).give, x => x.uid).sort().join('');

test('有更低形态的：只拿还有低段的高段，只剩一只也拿；升过阶、在队伍里的不拿', () => {
  assert.equal(gives([rule({lower: true})], [pichu, pika, rai]), 'bc'); assert.equal(M.giveHit(rule({lower: true}), pika), true); assert.equal(M.giveHit(rule({lower: true}), pichu), false);
  assert.equal(M.giveHit(rule({lower: true}), {...rai, rank: 1}), false); assert.equal(M.giveHit(rule({lower: true}), {...rai, flags: ['only', 'team']}), false); assert.equal(M.giveHit(rule({}), rai), false);
  const {give: [{ok}]} = M.expand({give: [], want: [], giveRules: [rule({lower: true})]}, [rai, {...pichu}], []); assert.deepEqual(Array.from(ok), ['only', 'best']);
});
test('两种条件一起用：一家至少留一只；自己已经选了的也算上', () => {
  const both = gives([rule({higher: true}), rule({lower: true})], [pichu, pika, rai]); assert.equal(both.length, 2, both);
  assert.equal(gives([rule({lower: true})], [rai, pika], [{uid: 'a', ok: []}, {uid: 'b', ok: []}]), 'ab'); assert.equal(gives([rule({higher: true})], [pichu, pika], [{uid: 'c', ok: []}]), 'ac');
  // 两只一样的皮卡丘本来没有提醒，雷丘已经要拿出去时，也得留下一只
  const twins = [mon('p', 25, [], {higher: true, above: ['r'], same: ['q']}), mon('q', 25, [], {higher: true, above: ['r'], same: ['p']})]; assert.equal(M.leaveOne(twins, ['r']).length, 1); assert.equal(M.leaveOne(twins, []).length, 2);
  // 有更高形态的照旧：低段都拿，最高的留着
  assert.equal(gives([rule({higher: true})], [pichu, pika, rai]), 'ab');
});
