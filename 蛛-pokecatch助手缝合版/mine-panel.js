(() => {
  'use strict';

  function setup(send) {
    const module = document.getElementById('mine-module');
    const frame = document.getElementById('mine-frame');
    const frameUrl = chrome.runtime.getURL('pcc-under.html');
    const frameOrigin = frameUrl.slice(0, frameUrl.lastIndexOf('/'));
    let loaded = false;
    let ready = false;

    async function refresh() {
      if (module.hidden) return;
      if (!loaded) {
        loaded = true;
        frame.src = frameUrl;
      }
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
      if (event.data?.type === 'pcc-host:ready') {
        ready = true;
        await refresh();
        return;
      }
      if (event.data?.type !== 'pcc-host:apply') return;
      const { bay, start, uids, runN, theme } = event.data;
      let result;
      try {
        result = await send('mega-mine-apply-preset', {
          bay: Number(bay), options: { uids: Array.isArray(uids) ? uids : [], start, runN, theme }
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
