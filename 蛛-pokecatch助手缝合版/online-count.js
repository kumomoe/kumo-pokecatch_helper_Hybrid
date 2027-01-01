// 在线人数：后台每 4 分钟报一次「随机编号 + 版本号」，服务器回现在有多少人；打开小窗时再取各版本人数和走势。不带账号、昵称、存档；服务端源码在仓库的 server/online.py
(function () {
  'use strict';
  // 同一台服务器的联通、移动两条线，先试上次通的那条
  var HOSTS = ['http://218.11.5.249:10816', 'http://111.62.156.213:10813'], EVERY = 230000, ID = 'spiderOnlineId', NOW = 'spiderOnlineNow', busy = null;
  var whole = function (value) { return Number.isSafeInteger(value) && value >= 0 && value < 1e8; };
  // 纯文字的请求不用先问一遍服务器，也不用给插件加权限。连不上就算了，下次再报
  async function ask(host, body, path, good) {
    var ctrl = new AbortController(), timer = setTimeout(function () { ctrl.abort(); }, 8000);
    try {
      var reply = await fetch(host + path, { method: body ? 'POST' : 'GET', body: body, cache: 'no-store', credentials: 'omit', signal: ctrl.signal }), data = await reply.json();
      return reply.ok && good(data) ? data : null;
    } catch (e) { return null; } finally { clearTimeout(timer); }
  }
  var counted = function (data) { return whole(data.all) && whole(data.ver) && data.ver <= data.all; };
  var rowOk = function (row) { return !!row && whole(row.from / 100) && whole(row.step) && row.step > 0 && Array.isArray(row.n) && row.n.length > 1 && row.n.length <= 200 && row.n.every(function (n) { return n === null || whole(n); }); };
  var statsOk = function (data) {
    return whole(data.all) && whole(data.other) && !!data.versions && Object.keys(data.versions).length <= 200 &&
      Object.entries(data.versions).every(function (one) { return /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(one[0]) && whole(one[1]); }) && rowOk(data.day) && rowOk(data.week) && rowOk(data.month);
  };
  async function stats() {
    var line = ((await chrome.storage.local.get([NOW]))[NOW] || {}).line === 1 ? 1 : 0;
    var data = await ask(HOSTS[line], undefined, '/online/stats', statsOk) || await ask(HOSTS[1 - line], undefined, '/online/stats', statsOk);
    return data ? { ok: true, data: data } : { ok: false };
  }
  async function beat() {
    var saved = await chrome.storage.local.get([ID, NOW]), now = saved[NOW] || {}, version = chrome.runtime.getManifest().version_name;
    // 开着几个标签页也只报一次；刚更新完马上报新版本
    if (now.v === version && Date.now() - now.tried >= 0 && Date.now() - now.tried < EVERY) return;
    var id = saved[ID];
    if (!/^[0-9a-f]{32}$/.test(id || '')) {
      id = Array.from(crypto.getRandomValues(new Uint8Array(16)), function (n) { return n.toString(16).padStart(2, '0'); }).join('');
      await chrome.storage.local.set({ [ID]: id });
    }
    var first = now.line === 1 ? 1 : 0, next = { v: version, tried: Date.now(), at: now.v === version ? now.at || 0 : 0, all: now.all || 0, ver: now.ver || 0, line: first };
    for (var line of [first, 1 - first]) {
      var data = await ask(HOSTS[line], JSON.stringify({ id: id, v: version.split('.').slice(0, 3).join('.') }), '/online', counted);
      if (data) { next.at = Date.now(); next.all = data.all; next.ver = data.ver; next.line = line; break; }
    }
    await chrome.storage.local.set({ [NOW]: next });
  }
  chrome.runtime.onMessage.addListener(function (msg, sender, reply) {
    if (msg && msg.type === 'spider-online-stats') { stats().then(reply, function () { reply({ ok: false }); }); return true; }
    if (!msg || msg.type !== 'spider-online') return;
    busy = busy || beat().catch(function () {}).finally(function () { busy = null; });
  });
})();
