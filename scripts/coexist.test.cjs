'use strict';
// 和别的插件装在一起：图标要有自己的编号，操作和「刷新后接着做」用我们自己的名字
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const dir = path.join(__dirname, '..', '蛛-pokecatch助手缝合版');
const sources = fs.readdirSync(dir).filter(name => name.endsWith('.js')).map(name => [name, fs.readFileSync(path.join(dir, name), 'utf8')]);

test('悬浮图标有自己的编号，放进页面之前就写好', () => {
  const [, code] = sources.find(([name]) => name === 'floating.js'), at = code.indexOf("host.id='spider-rebuilt-float'");
  assert.ok(at > 0); assert.ok(at < code.indexOf('document.body.append(host)'));
});
test('不再用老引擎的频道和记录名', () => {
  for (const [name, code] of sources) for (const old of ["'pc-ch:", "'spider-mine-resume", "'spider-farm-resume", "'spider-mega-resume", "'spider-sweep-resume"]) assert.ok(!code.includes(old), name + ' 里还有 ' + old);
});
test('频道两头的名字对得上', () => {
  const names = file => new Set([...sources.find(([name]) => name === file)[1].matchAll(/'(spz-ch:[\w-]+)'/g)].map(m => m[1]));
  const bridge = names('mine-bridge.js'), engine = names('mine-engine.js');
  for (const name of ['spz-ch:r', 'spz-ch:d', 'spz-ch:eta-setting', 'spz-ch:debug']) { assert.ok(bridge.has(name), '内容脚本缺 ' + name); assert.ok(engine.has(name), '引擎缺 ' + name); }
});
