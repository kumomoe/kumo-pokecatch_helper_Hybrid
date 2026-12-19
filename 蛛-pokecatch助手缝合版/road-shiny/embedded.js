(() => {
  const ENABLED_KEY = 'spiderRoadPredictEnabled';
  const PREFS_KEY = 'spiderRoadPanelPrefs';
  function setup(send, exposed) {
    const details = document.getElementById('road-predict-details');
    const toggle = document.getElementById('road-predict-toggle');
    const host = document.getElementById('road-predict-host');
    let enabled = false;
    let panel;
    let loading;
    const visible = () => enabled && exposed() && details.open && !document.hidden;
    async function call(type, payload) {
      const reply = await send(type, payload);
      if (!reply || reply.error) throw new Error(reply?.error || '请打开并刷新 PokeCatch 游戏页。');
      return reply.data;
    }
    async function refresh() {
      if (!visible()) return;
      if (panel) return panel.refresh();
      if (loading) return loading;
      loading = chrome.storage.local.get(PREFS_KEY).catch(() => ({})).then(saved => {
        if (!visible()) return;
        panel = PCPanel.create(host, {
          prefs: saved[PREFS_KEY],
          read: force => call('mega-road-read', {force}),
          action: action => call('mega-road-action', {action}),
          onPrefs: prefs => void chrome.storage.local.set({[PREFS_KEY]:prefs})
        });
      }).finally(() => { loading = null; });
      return loading;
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
    setInterval(() => void refresh(), 1000);
    return {refresh};
  }
  globalThis.SpiderRoadPanel = {setup};
})();
