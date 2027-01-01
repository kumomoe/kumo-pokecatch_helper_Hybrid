// 存档备份：每 15 分钟抄一份存档交给后台保存。只读，不改存档
(() => {
  'use strict';

  const SAVE_KEY = 'gachamon-save-v1', ON_KEY = 'spiderSaveBackup', GAP = 15 * 60000;
  let on = true, lastText = '';

  // 在地下、培育屋、挂着交换的都还是自己的，不算进去的话，派出几只就会被当成精灵变少
  function countOf(save) {
    const list = value => Array.isArray(value) ? value : [], out = [...list(save.pension?.mons), save.tradeOut, ...list(save.worldOuts), ...list(save.mktOut)].map(slot => slot?.mon);
    return new Set([...save.mons, ...list(save.under?.slots).flatMap(slot => list(slot?.mons)), ...out].map(mon => mon?.uid).filter(Boolean)).size;
  }
  function describe(save) {
    const dex = Object.values(save.dex || {}).filter(item => item === true || item?.caught || item > 0).length;
    return { playMs: save.stats?.playMs || 0, dex, badges: save.adv?.badges?.length || 0, mons: countOf(save), money: save.money || 0 };
  }
  async function backup() {
    if (!on) return;
    let text = '', save = null;
    try { text = localStorage.getItem(SAVE_KEY) || ''; if (text !== lastText) save = SpiderSave.parse(text); } catch {}
    if (!save?.trainer?.id || !Array.isArray(save.mons)) return;
    const now = new Date(), pad = n => String(n).padStart(2, '0');
    const reply = await chrome.runtime.sendMessage({
      type: 'spider-backup', op: 'put', text, at: now.getTime(), date: now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate()),
      account: save.trainer.id + ':' + save.trainer.since, info: describe(save),
    }).catch(() => null);
    if (reply?.saved) lastText = text;
    if (reply?.held) SpiderLog.note('backup', '存档备份暂停：' + reply.held);
    if (reply?.error) SpiderLog.note('backup', reply.error);
  }

  void chrome.storage.local.get(ON_KEY).then(saved => {
    on = saved[ON_KEY] !== false;
    void backup();
  }).catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[ON_KEY]) return;
    on = changes[ON_KEY].newValue !== false;
    void backup();
  });
  setInterval(() => void backup(), GAP);
  globalThis.SpiderBackupNow = backup;
})();
