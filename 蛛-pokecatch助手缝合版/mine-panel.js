(() => {
  'use strict';

  function setup(send) {
    const module = document.getElementById('mine-module');
    const frame = document.getElementById('mine-frame');
    const loadingCard = document.getElementById('mine-integrated-loading');
    const loadingText = document.getElementById('mine-integrated-message');
    const retryButton = document.getElementById('mine-integrated-retry');
    const frameUrl = chrome.runtime.getURL('pcc-under.html');
    const frameOrigin = window.SpiderCompat.origin;
    let loaded = false;
    let ready = false;
    let loadTimer;

    function loadFrame() {
      loaded = true;
      ready = false;
      frame.hidden = true;
      loadingCard.hidden = false;
      loadingText.textContent = '正在加载地下通道…';
      retryButton.hidden = true;
      // 外观先跟着网址带过去，一打开就是对的颜色
      frame.src = frameUrl + '?skin=' + encodeURIComponent(document.body.dataset.skin || 'game');
      clearTimeout(loadTimer);
      loadTimer = setTimeout(() => {
        if (ready) return;
        loadingText.textContent = '地下通道暂时没能加载。';
        retryButton.hidden = false;
      }, 8000);
    }

    retryButton.onclick = loadFrame;

    async function refresh() {
      if (module.hidden) return;
      if (!loaded) loadFrame();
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
      if (event.source !== frame.contentWindow || !window.SpiderCompat.isOwn(event.origin)) return;
      if (event.data?.type === 'pcc-host:calc-request') {
        const {id, request} = event.data;
        if (typeof id !== 'number' || !request?.type?.startsWith('mega-mine-calc-')) return;
        const {type, ...params} = request;
        let data;
        try { data = await send(type, params); } catch {}
        frame.contentWindow.postMessage({type:'pcc-host:calc-result',id,data},frameOrigin);
        return;
      }
      if (event.data?.type === 'pcc-host:reports-request') {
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
      if (event.data?.type !== 'pcc-host:apply') return;
      const { bay, start, uids, runN, theme, lentMon } = event.data;
      let result;
      try {
        result = await send('mega-mine-apply-preset', {
          bay: Number(bay), options: { uids: Array.isArray(uids) ? uids : [], start, runN, theme, ...(lentMon ? { lent: true, lentMon } : {}) }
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
