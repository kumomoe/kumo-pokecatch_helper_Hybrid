'use strict';

// 火狐和部分手机浏览器把后台当普通页面跑，没有 importScripts，那时由清单先载入这个文件
if (typeof importScripts === 'function') importScripts('update-mirrors.js', 'backup-store.js');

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
var inFlightBetaCheck = null;

function getCurrentVersion() {
  try {
    var m = chrome.runtime.getManifest();
    return self.SpiderUpdateMirrors.installedVersion(m);
  } catch (e) {
    return '';
  }
}

function readUpdateState(channel) {
  var key = channel === "beta" ? "spiderUpdateBetaStateV1" : UPD_STATE_KEY;
  return new Promise(function (resolve) {
    try {
      chrome.storage.local.get([key], function (o) {
        void chrome.runtime.lastError;
        var st = (o && o[key]) || {};
        st.current = getCurrentVersion();
        if (channel !== 'beta' && st.latest && st.current && !self.SpiderUpdateMirrors.isNewer(st.latest, st.current) && st.status === 'new') {
          st.status = 'latest';
        }
        resolve(st);
      });
    } catch (e) {
      resolve({ current: getCurrentVersion() });
    }
  });
}

function writeUpdateState(st, channel) {
  var key = channel === "beta" ? "spiderUpdateBetaStateV1" : UPD_STATE_KEY;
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

async function checkBetaUpdates(force) {
  if (inFlightBetaCheck) return inFlightBetaCheck;
  inFlightBetaCheck = (async function () {
    var previous = await readUpdateState('beta');
    if (!force && previous.checkedAt && Date.now() - previous.checkedAt < 60000) return previous;
    try {
      var hit = await self.SpiderUpdateMirrors.fetchUpdateManifest('beta');
      var manifest = hit.manifest;
      return await writeUpdateState({
        status: 'available',
        current: getCurrentVersion(),
        latest: manifest.version,
        tag: manifest.tag,
        zipPath: manifest.zipPath,
        zipName: manifest.zipName,
        sha256: manifest.sha256,
        releasedAt: String(manifest.releasedAt || ''),
        changelog: Array.isArray(manifest.changelog) ? manifest.changelog : [],
        mirrorLabel: hit.mirror.label,
        downloadUrl: self.SpiderUpdateMirrors.buildUrl(hit.mirror, hit.ref, manifest.zipPath, ''),
        checkedAt: Date.now()
      }, 'beta');
    } catch (error) {
      return await writeUpdateState({
        status: 'error',
        current: getCurrentVersion(),
        checkedAt: Date.now(),
        error: error.message || '暂未获取到测试版'
      }, 'beta');
    }
  })().finally(function () { inFlightBetaCheck = null; });
  return inFlightBetaCheck;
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
      if (ids.length) reloadList(ids);
      else queryGameTabs().then(reloadList);
    });
  } catch (e) { /* ignore */ }
}

function openUpdaterTab(channel, rollback) {
  if (rollback != null && (channel === 'beta' || !self.SpiderUpdateMirrors.canRollback(rollback))) {
    return Promise.resolve({ok:false, error:'无效的正式版回退版本'});
  }
  var targetUrl = new URL(chrome.runtime.getURL(channel === 'dev' ? 'dev-updater.html' : 'updater.html'));
  if (rollback) targetUrl.searchParams.set('rollback', rollback);
  else if (channel === 'beta') targetUrl.searchParams.set('channel', 'beta');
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

  if (msg.type === 'spider-update-state') {
    readUpdateState(msg.channel).then(function (st) { sendResponse({ ok: true, state: st }); });
    return true;
  }

  if (msg.type === 'spider-update-check') {
    var pending = msg.channel === 'beta' ? checkBetaUpdates(!!msg.force) : checkForUpdates(!!msg.force);
    pending.then(function (st) { sendResponse({ ok: true, state: st }); });
    return true;
  }

  if (msg.type === 'spider-update-open-page') {
    openUpdaterTab(msg.channel, msg.rollback).then(function (r) { sendResponse(r); });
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
