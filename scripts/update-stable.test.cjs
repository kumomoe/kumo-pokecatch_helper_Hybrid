const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

function updater() {
  const self = {};
  const js = fs.readFileSync(path.join(__dirname, '..', '蛛-pokecatch助手缝合版', 'update-mirrors.js'), 'utf8');
  vm.runInNewContext(js, {self});
  return self.SpiderUpdateMirrors;
}

test('回退取最近八个不同的旧正式版，按版本号排序', () => {
  const api = updater();
  const tags = ['v101.0.14', 'v101.0.13', 'v101.0.12', 'v101.0.12', 'v101.0.11.1-beta',
    'v101.0.10.1-dev', 'v101.0.4', 'v101.0.11', 'v101.0.5', 'v101.0.7', 'v101.0.10',
    'v101.0.8', 'v101.0.9', 'v101.0.6', 'v101.0', 'v13.16'];
  const choices = api.rollbackChoices(tags.map(tag => ({tag})), '101.0.13');
  assert.deepEqual(Array.from(choices, row => row.tag), [12,11,10,9,8,7,6,5].map(n => 'v101.0.' + n));
});

test('回退只列出实际可用版本，不补入旧缝合版或其他渠道', () => {
  const api = updater();
  const rows = [null, {}, {tag:'v13.9'}, {tag:'v101.0'}, {tag:'v101.0.8.1-beta'},
    {tag:'v101.0.8'}, {tag:'v101.0.8.2-dev'}];
  assert.deepEqual(Array.from(api.rollbackChoices(rows,'101.0.11'), row => row.tag), ['v101.0.8','v101.0']);
  assert.equal(api.rollbackChoices(rows, '101.0').length, 0);
  assert.equal(api.rollbackChoices(rows, '').length, 0);
  assert.ok(api.isNewer('101.0.11', '101.0.8.2 测试版'));
});

test('旧渠道请求、非正式版标签和混用的安装包路径在联网前被拒绝', async () => {
  const api = updater();
  assert.equal(api.DEFAULT_BRANCH, 'main');
  for (const channel of ['beta','dev']) {
    const tag = 'v101.0.8.1-' + channel;
    await assert.rejects(api.fetchUpdateManifest(channel), /仅支持正式版/);
    await assert.rejects(api.fetchUpdateManifest('stable',tag), /无效的正式版/);
    await assert.rejects(api.downloadZipWithMirrors(tag,'releases/kumo-pokecatch-'+tag+'.zip','x'), /仅支持正式版/);
    await assert.rejects(api.downloadZipWithMirrors('v101.0.8','releases/kumo-pokecatch-'+tag+'.zip','x'), /仅支持正式版/);
  }
});
