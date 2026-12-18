(() => {
  'use strict';

  function setup(send) {
    const module = document.getElementById('mine-module');
    const frame = document.getElementById('mine-frame');
    const modeToggle = document.getElementById('mine-mode-toggle');
    const calculationView = document.getElementById('mine-calculation-view');
    const manualView = document.getElementById('mine-manual-view');
    const guideButton = document.getElementById('mine-guide-open');
    const labels = [...module.querySelectorAll('.mine-ver-lbl')];
    const modeKey = 'spiderMineMode';
    let mode = 'manual';
    let userSelectedMode = false;
    let calculation;
    let reports;

    function showMode(value) {
      mode = value === 'calculation' ? 'calculation' : 'manual';
      const manual = mode === 'manual';
      modeToggle.checked = manual;
      calculationView.hidden = manual;
      manualView.hidden = !manual;
      guideButton.hidden = !manual;
      for (const label of labels) label.classList.toggle('is-active', label.dataset.mode === mode);
    }
    const modeReady = chrome.storage.local.get(modeKey).then(saved => {
      if (!userSelectedMode) showMode(saved[modeKey]);
    }).catch(() => {});

    modeToggle.onchange = () => {
      userSelectedMode = true;
      showMode(modeToggle.checked ? 'manual' : 'calculation');
      void chrome.storage.local.set({[modeKey]: mode}).catch(() => {});
      void refresh();
    };
    const frameUrl = chrome.runtime.getURL('pcc-under.html');
    const frameOrigin = frameUrl.slice(0, frameUrl.lastIndexOf('/'));
    let loaded = false;
    let ready = false;

    async function refresh() {
      if (module.hidden) return;
      await modeReady;
      if (module.hidden) return;
      if (mode === 'calculation') {
        calculation ||= window.SpiderMineCalculation.setup(send);
        return calculation.refresh();
      }
      reports ||= window.SpiderMineCalculation.setupReports(send,document.getElementById('mine-manual-reports'));
      void reports.refresh();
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
      if (event.data?.type === 'pcc-host:height') {
        const height = event.data.height;
        if (mode === 'manual' && Number.isFinite(height) && height >= 32 && height <= 30000) {
          frame.style.height = Math.ceil(height) + 'px';
        }
        return;
      }
      if (event.data?.type === 'pcc-host:ready') {
        ready = true;
        frame.contentWindow.postMessage({type:'pcc-host:layout',autoHeight:true},frameOrigin);
        await refresh();
        return;
      }
      if (event.data?.type !== 'pcc-host:apply' || mode !== 'manual') return;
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
