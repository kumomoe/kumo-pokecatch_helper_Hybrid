(() => {
  const PREFS_KEY = 'spiderRoadPanelPrefs';
  function setup(send, exposed) {
    const details = document.getElementById('road-predict-details');
    const host = document.getElementById('road-predict-host');
    let panel;
    let loading;
    const visible = () => exposed() && details.open && !document.hidden;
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
        panel = PCPanel.create(host, {
          prefs: saved[PREFS_KEY],
          read: force => call('mega-road-read', {force}),
          action: action => call('mega-road-action', {action}),
          log: (op,value) => send('mega-road-log', {op,value}),
          onPrefs: prefs => void chrome.storage.local.set({[PREFS_KEY]:prefs})
        });
      }).finally(() => { loading = null; });
      return loading;
    }
    details.addEventListener('toggle', () => void refresh());
    setInterval(() => void refresh(), 1000);
    return {refresh};
  }
  globalThis.SpiderRoadPanel = {setup};
})();
