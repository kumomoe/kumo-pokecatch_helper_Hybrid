'use strict';

// 火狐和部分手机浏览器把后台当普通页面跑，没有 importScripts，那时由清单先载入这个文件
if (typeof importScripts === 'function') importScripts('update-mirrors.js', 'backup-store.js', 'online-count.js');

var UPD_ALARM = 'spider-update-check-2h';
var UPD_PERIOD_MIN = 180;
var UPD_STATE_KEY = 'spiderUpdateStateV1';
var UPD_RELOAD_KEY = 'spiderReloadAfterUpdateV1';
var GAME_PATTERNS = [
  'https://pokecatch-online.app/*',
  'https://pokecatch-online.pages.dev/*',
  'https://pokecatch-online.netlify.app/*'
];

var inFlightCheck = null;

function getCurrentVersion() {
  try {
    var m = chrome.runtime.getManifest();
    return self.SpiderUpdateMirrors.installedVersion(m);
  } catch (e) {
    return '';
  }
}

function readUpdateState() {
  var key = UPD_STATE_KEY;
  return new Promise(function (resolve) {
    try {
      chrome.storage.local.get([key], function (o) {
        void chrome.runtime.lastError;
        var st = (o && o[key]) || {};
        var current = getCurrentVersion();
        if (st.latest && (!self.SpiderUpdateMirrors.canRollback(st.tag) || st.tag !== 'v' + st.latest ||
            self.SpiderUpdateMirrors.cmpVersion(st.latest, self.SpiderUpdateMirrors.stableOf(current)) < 0)) {
          st = {};
        }
        st.current = current;
        if (st.latest && st.current && !self.SpiderUpdateMirrors.isNewer(st.latest, st.current) && st.status === 'new') {
          st.status = 'latest';
        }
        resolve(st);
      });
    } catch (e) {
      resolve({ current: getCurrentVersion() });
    }
  });
}

function writeUpdateState(st) {
  var key = UPD_STATE_KEY;
  return new Promise(function (resolve) {
    try {
      var o = {};
      o[key] = st;
      chrome.storage.local.set(o, function () {
        void chrome.runtime.lastError;
        resolve(st);
      });
    } catch (e) {
      resolve(st);
    }
  });
}

function ensureAlarm() {
  try {
    chrome.alarms.get(UPD_ALARM, function (existing) {
      void chrome.runtime.lastError;
      if (!existing || existing.periodInMinutes !== UPD_PERIOD_MIN) {
        chrome.alarms.create(UPD_ALARM, { periodInMinutes: UPD_PERIOD_MIN });
      }
    });
  } catch (e) {
    try { chrome.alarms.create(UPD_ALARM, { periodInMinutes: UPD_PERIOD_MIN }); } catch (e2) { /* ignore */ }
  }
}

async function checkForUpdates(force) {
  if (inFlightCheck) return inFlightCheck;
  var prev = await readUpdateState();
  var now = Date.now();
  if (!force && prev.checkedAt && now - prev.checkedAt < 300000 && prev.status && prev.status !== 'error') {
    return prev;
  }

  inFlightCheck = (async function () {
    var cur = getCurrentVersion();
    // 「检测中」只记开始时间，不改原来的状态：查到过的新版本不会因为再查一次而消失
    await writeUpdateState(Object.assign({}, prev, { current: cur, checkingSince: now }));

    try {
      var res = await self.SpiderUpdateMirrors.fetchUpdateManifest();
      var info = res.manifest;
      var latest = String(info.version || '').trim();
      var tag = String(info.tag || res.ref || ('v' + latest));
      // 给的比现在装的还旧：更新源还没同步，不当成可以装的版本，留着之前查到的
      if (self.SpiderUpdateMirrors.cmpVersion(latest, self.SpiderUpdateMirrors.stableOf(cur)) < 0) {
        return await writeUpdateState(Object.assign({}, prev, {
          status: prev.status === 'new' ? 'new' : 'stale',
          current: cur,
          stale: latest,
          checkedAt: Date.now(),
          checkingSince: 0,
          error: ''
        }));
      }
      var nextState = {
        status: self.SpiderUpdateMirrors.isNewer(latest, cur) ? 'new' : 'latest',
        current: cur,
        latest: latest,
        tag: tag,
        zipPath: String(info.zipPath || ''),
        zipName: String(info.zipName || ('蛛-重构版-' + self.SpiderUpdateMirrors.showVersion('v' + latest) + '.zip')),
        sha256: String(info.sha256 || ''),
        releasedAt: String(info.releasedAt || ''),
        changelog: Array.isArray(info.changelog) ? info.changelog : (info.changelog ? [String(info.changelog)] : []),
        mirrorId: res.mirror.id,
        mirrorLabel: res.mirror.label,
        downloadUrl: self.SpiderUpdateMirrors.buildUrl(res.mirror, tag, info.zipPath, ''),
        checkedAt: Date.now(),
        checkingSince: 0,
        error: ''
      };
      return await writeUpdateState(nextState);
    } catch (err) {
      var errState = Object.assign({}, prev, {
        status: prev.status === 'new' ? 'new' : 'error',
        stale: '',
        current: cur,
        checkedAt: Date.now(),
        checkingSince: 0,
        error: err && err.message ? err.message : '所有镜像节点均暂不可用'
      });
      return await writeUpdateState(errState);
    } finally {
      inFlightCheck = null;
    }
  })();

  return inFlightCheck;
}

function queryGameTabs() {
  return new Promise(function (resolve) {
    try {
      chrome.tabs.query({ url: GAME_PATTERNS }, function (tabs) {
        void chrome.runtime.lastError;
        resolve(tabs || []);
      });
    } catch (e) {
      resolve([]);
    }
  });
}

function setReloadFlag(tabIds) {
  return new Promise(function (resolve) {
    try {
      var o = {};
      o[UPD_RELOAD_KEY] = { tabs: tabIds || [], at: Date.now() };
      chrome.storage.local.set(o, function () {
        void chrome.runtime.lastError;
        resolve();
      });
    } catch (e) {
      resolve();
    }
  });
}

function flushReloadFlag() {
  try {
    chrome.storage.local.get([UPD_RELOAD_KEY], function (o) {
      void chrome.runtime.lastError;
      var flag = o && o[UPD_RELOAD_KEY];
      if (!flag) return;
      try { chrome.storage.local.remove([UPD_RELOAD_KEY], function () { void chrome.runtime.lastError; }); } catch (e0) { /* ignore */ }
      if (!flag.at || Date.now() - flag.at > 180000) return;
      var ids = Array.isArray(flag.tabs) ? flag.tabs : [];
      var reloadList = function (list) {
        for (var i = 0; i < list.length; i++) {
          var id = typeof list[i] === 'number' ? list[i] : (list[i] && list[i].id);
          if (typeof id !== 'number') continue;
          try { chrome.tabs.reload(id, function () { void chrome.runtime.lastError; }); } catch (e1) { /* ignore */ }
        }
      };
      // 插件刚重启，等它准备好再刷新，不然网页会赶在前面，少载入一半
      setTimeout(function () {
        if (ids.length) reloadList(ids);
        else queryGameTabs().then(reloadList);
      }, 1500);
    });
  } catch (e) { /* ignore */ }
}

function openUpdaterTab(rollback, channel) {
  if (rollback != null && (!self.SpiderUpdateMirrors.canRollback(rollback) || self.SpiderUpdateMirrors.cmpVersion(rollback, getCurrentVersion()) >= 0)) {
    return Promise.resolve({ok:false, error:'无效的正式版回退版本'});
  }
  var targetUrl = new URL(chrome.runtime.getURL('updater.html'));
  if (rollback) targetUrl.searchParams.set('rollback', rollback);
  else if (channel === 'dev') targetUrl.searchParams.set('channel', 'dev');
  targetUrl = targetUrl.href;
  return new Promise(function (resolve) {
    try {
      if (rollback) {
        chrome.tabs.create({ url: targetUrl }, function () {
          resolve({ ok: !chrome.runtime.lastError });
        });
        return;
      }
      chrome.tabs.query({ url: targetUrl }, function (tabs) {
        void chrome.runtime.lastError;
        if (tabs && tabs.length && typeof tabs[0].id === 'number') {
          chrome.tabs.update(tabs[0].id, { active: true }, function () {
            void chrome.runtime.lastError;
            resolve({ ok: true, reused: true });
          });
          return;
        }
        chrome.tabs.create({ url: targetUrl }, function () {
          void chrome.runtime.lastError;
          resolve({ ok: true, reused: false });
        });
      });
    } catch (e) {
      resolve({ ok: false, error: e && e.message ? e.message : String(e) });
    }
  });
}

chrome.runtime.onInstalled.addListener(function () {
  ensureAlarm();
  void checkForUpdates(false);
});

chrome.runtime.onStartup.addListener(function () {
  ensureAlarm();
  void checkForUpdates(false);
});

chrome.alarms?.onAlarm.addListener(function (alarm) {
  if (alarm && alarm.name === UPD_ALARM) {
    void checkForUpdates(false);
  }
});

const sweepStorage = chrome.storage.local;
const sweepStorageKey = tabId => 'spiderSweepCheckpoint:' + tabId;
chrome.tabs?.onRemoved?.addListener(tabId => {
  void sweepStorage.remove(sweepStorageKey(tabId)).catch(() => {});
});

chrome.runtime.onMessage.addListener(function (msg, sender, sendResponse) {
  if (!msg || !msg.type) return;

  if(msg.type==='spider-sweep-checkpoint'){
    if(!Number.isInteger(sender.tab?.id)||sender.frameId!==0)return;
    const key=sweepStorageKey(sender.tab.id);
    const operation=Object.hasOwn(msg,'run')
      ? (msg.run?sweepStorage.set({[key]:msg.run}):sweepStorage.remove(key)).then(()=>({ok:true}))
      : sweepStorage.get(key).then(values=>({ok:true,run:values[key]||null}));
    operation.then(sendResponse,()=>sendResponse({ok:false}));
    return true;
  }

  if (msg.type === 'spider-backup') {
    self.SpiderBackupStore.handle(msg).then(sendResponse);
    return true;
  }

  if (msg.channel && msg.channel !== 'stable' && !(msg.channel === 'dev' && msg.type === 'spider-update-open-page') && /^spider-update-(state|check|open-page)$/.test(msg.type)) {
    sendResponse({ ok: false, error: '仅支持正式版更新' });
    return false;
  }

  if (msg.type === 'spider-update-state') {
    readUpdateState().then(function (st) { sendResponse({ ok: true, state: st }); });
    return true;
  }

  if (msg.type === 'spider-update-check') {
    var pending = checkForUpdates(!!msg.force);
    pending.then(function (st) { sendResponse({ ok: true, state: st }); });
    return true;
  }

  if (msg.type === 'spider-update-open-page') {
    openUpdaterTab(msg.rollback, msg.channel).then(function (r) { sendResponse(r); });
    return true;
  }

  if (msg.type === 'spider-update-reload') {
    var tabs = Array.isArray(msg.tabs) ? msg.tabs.filter(function (n) { return typeof n === 'number'; }) : [];
    setReloadFlag(tabs).then(function () {
      sendResponse({ ok: true });
      setTimeout(function () {
        try { chrome.runtime.reload(); } catch (e) { /* mobile fallback */ }
      }, 850);
    });
    return true;
  }
});

ensureAlarm();
flushReloadFlag();
