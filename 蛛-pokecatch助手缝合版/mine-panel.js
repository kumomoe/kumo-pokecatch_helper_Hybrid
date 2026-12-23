(() => {
  'use strict';

  function setup(send) {
    const module = document.getElementById('mine-module');
    const frame = document.getElementById('mine-frame');
    const legacyView = document.getElementById('mine-legacy-view');
    const integratedView = document.getElementById('mine-integrated-view');
    const loadingCard = document.getElementById('mine-integrated-loading');
    const loadingText = document.getElementById('mine-integrated-message');
    const retryButton = document.getElementById('mine-integrated-retry');
    const guideButton = document.getElementById('mine-guide-open');
    const modeButtons = [...module.querySelectorAll('.mine-mode-seg button[data-mode]')];
    const modeKey = 'spiderMineMode';
    let mode = 'integrated';
    let userSelectedMode = false;
    let legacy;

    function showMode(value) {
      mode = modeButtons.some(button => button.dataset.mode === value) ? value : 'integrated';
      const integrated = mode === 'integrated';
      legacyView.hidden = mode !== 'legacy';
      integratedView.hidden = !integrated;
      guideButton.hidden = !integrated;
      for (const button of modeButtons) button.setAttribute('aria-pressed', String(button.dataset.mode === mode));
    }
    const modeReady = chrome.storage.local.get(modeKey).then(saved => {
      if (!userSelectedMode) showMode(saved[modeKey]);
    }).catch(() => {});

    for (const button of modeButtons) button.onclick = () => {
      userSelectedMode = true;
      showMode(button.dataset.mode);
      void chrome.storage.local.set({[modeKey]: mode}).catch(() => {});
      void refresh();
    };
    const frameUrl = chrome.runtime.getURL('pcc-under.html');
    const frameOrigin = frameUrl.slice(0, frameUrl.lastIndexOf('/'));
    let loaded = false;
    let ready = false;
    let loadTimer;

    function loadIntegrated() {
      loaded = true;
      ready = false;
      frame.hidden = true;
      loadingCard.hidden = false;
      loadingText.textContent = '正在加载地下通道整合版…';
      retryButton.hidden = true;
      frame.src = frameUrl;
      clearTimeout(loadTimer);
      loadTimer = setTimeout(() => {
        if (ready) return;
        loadingText.textContent = '整合版暂时未能加载。';
        retryButton.hidden = false;
      }, 8000);
    }

    retryButton.onclick = loadIntegrated;

    async function refresh() {
      if (module.hidden) return;
      await modeReady;
      if (module.hidden) return;
      if (mode === 'legacy') {
        legacy ||= window.SpiderMineLegacy.setup(send);
        return legacy.refresh();
      }
      if (!loaded) loadIntegrated();
      if (!ready) return;
      try {
        const info = await send('mega-mine-pcc-info', {});
        if (info?.ok) frame.contentWindow.postMessage({
          type: 'pcc-host:sync', origin: info.origin, appUrl: info.appUrl,
          langUrl: info.langUrl, saveJson: info.saveJson
        }, frameOrigin);
      } catch { /* The game tab may be reloading. */ }
    }

    window.addEventListener('message', async event => {
      if (event.source !== frame.contentWindow || event.origin !== frameOrigin) return;
      if (event.data?.type === 'pcc-host:calc-request' && mode === 'integrated') {
        const {id, request} = event.data;
        if (typeof id !== 'number' || !request?.type?.startsWith('mega-mine-calc-')) return;
        const {type, ...params} = request;
        let data;
        try { data = await send(type, params); } catch {}
        frame.contentWindow.postMessage({type:'pcc-host:calc-result',id,data},frameOrigin);
        return;
      }
      if (event.data?.type === 'pcc-host:reports-request' && mode === 'integrated') {
        const {id,day}=event.data;
        let data;
        try { data=await send('mega-mine-reports',{day}); } catch {}
        frame.contentWindow.postMessage({type:'pcc-host:reports-result',id,data},frameOrigin);
        return;
      }
      if (event.data?.type === 'pcc-host:ready') {
        ready = true;
        clearTimeout(loadTimer);
        loadingCard.hidden = true;
        frame.hidden = false;
        await refresh();
        return;
      }
      if (event.data?.type !== 'pcc-host:apply' || mode !== 'integrated') return;
      const { bay, start, uids, runN, theme, day, lentMon } = event.data;
      let result;
      try {
        result = await send('mega-mine-apply-preset', {
          bay: Number(bay), options: { uids: Array.isArray(uids) ? uids : [], start, runN, theme, day, ...(lentMon ? { lent: true, lentMon } : {}) }
        });
      } catch { /* Show the regular apply error below. */ }
      frame.contentWindow.postMessage({
        type: 'pcc-host:apply-result', ok: result?.ok === true,
        message: result?.notice || result?.error || '应用失败，请确认游戏页面已打开。'
      }, frameOrigin);
      await refresh();
    });
    return { refresh };
  }

  window.MegaMinePanel = { setup };
})();
