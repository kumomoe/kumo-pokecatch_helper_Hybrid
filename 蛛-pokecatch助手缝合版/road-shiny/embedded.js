(() => {
  const ENABLED_KEY = 'spiderRoadPredictEnabled';
  function setup(send, exposed) {
    const details = document.getElementById('road-predict-details');
    const toggle = document.getElementById('road-predict-toggle');
    const host = document.getElementById('road-predict-host');
    let enabled = false;
    let panel;
    const awake = () => enabled && !document.hidden && exposed();
    const visible = () => awake() && !details.closest('section').hidden && details.open;
    async function call(type, payload) {
      const reply = await send(type, payload);
      if (!reply || reply.error) throw new Error(reply?.error || '请打开并刷新 PokeCatch 游戏页。');
      return reply.data;
    }
    async function refresh(background) {
      if (!(background ? awake() : visible())) return;
      if (panel) return panel.refresh();
      panel = PCPanel.create(host, {
        read: () => call('mega-road-read'),
        action: action => call('mega-road-action', {action}),
        point: k => call('mega-road-point', {k}),
        regions: () => call('mega-road-regions'),
        catalog: async () => (await send('mega-egg-catalog'))?.list
      });
      return panel.refresh();
    }
    function applySetting(value) {
      enabled = value === true;
      toggle.checked = enabled;
      host.hidden = !enabled;
      if (enabled) void refresh();
    }
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[ENABLED_KEY]) applySetting(changes[ENABLED_KEY].newValue);
    });
    chrome.storage.local.get(ENABLED_KEY).then(values => {
      applySetting(values[ENABLED_KEY]);
      toggle.disabled = false;
    }).catch(() => {});
    toggle.addEventListener('change', async () => {
      const before = enabled;
      applySetting(toggle.checked);
      try { await chrome.storage.local.set({[ENABLED_KEY]:enabled}); }
      catch { applySetting(before); }
    });
    details.addEventListener('toggle', () => void refresh());
    // 在别的页面时慢一些，只为总览里的「正在运行」
    let turns = 0;
    setInterval(() => void refresh(++turns % 6 === 0), 1000);
    return {refresh};
  }
  globalThis.SpiderRoadPanel = {setup};
})();
