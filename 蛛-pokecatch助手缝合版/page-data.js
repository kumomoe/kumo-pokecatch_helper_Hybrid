// 面板要的两样数据：闪光图鉴（转给游戏页面算），和存在游戏页面里的设置（设置导出、导入用）
(() => {
  'use strict';
  let seq = 0;
  // 事件是同步派发的，当场就有结果
  function call(cmd, args) {
    const rid = 'page-data-' + (++seq);
    let reply = null;
    const receive = event => { try { const data = JSON.parse(String(event.detail)); if (data?.rid === rid) reply = data; } catch { /* 别人的消息 */ } };
    document.addEventListener('spider-road-result', receive);
    document.dispatchEvent(new CustomEvent('spider-road-request', { detail: JSON.stringify({ ...args, cmd, rid }) }));
    document.removeEventListener('spider-road-result', receive);
    if (!reply?.ok) throw Error(reply?.text || '请先打开游戏');
    return reply.data;
  }

  // 只读写这几项；别的（存档、登录、运行记录）一概不碰
  const PAGE_KEYS = ['spiderPcStatSort', 'spiderPenStatSort', 'spiderGemHoldV1', 'spiderFriendCleanV1', 'spiderTitanOrder', 'spiderArceusGem'];
  function trainer() {
    const who = globalThis.SpiderSave?.read()?.trainer;
    return who?.id != null && who.since != null ? { id: String(who.id), since: String(who.since) } : null;
  }
  function prefs(request) {
    if (request.op === 'read') {
      return { trainer: trainer(), items: Object.fromEntries(PAGE_KEYS.map(key => [key, localStorage.getItem(key)]).filter(([, value]) => value != null && value.length < 100000)) };
    }
    if (request.op === 'write') {
      for (const key of PAGE_KEYS) {
        if (!Object.hasOwn(request.items || {}, key)) continue;
        const value = request.items[key];
        if (value === null) localStorage.removeItem(key);
        else if (typeof value === 'string' && value.length < 100000) localStorage.setItem(key, value);
      }
      return { ok: true };
    }
    if (request.op === 'reload') { setTimeout(() => location.reload(), 150); return { ok: true }; }
    return { error: '未知操作' };
  }
  globalThis.SpiderPageData = request => {
    try {
      if (request.type === 'mega-dex-read') return { data: call('shiny-dex') };
      if (request.type === 'mega-dex-show') return call('shiny-dex-show', { uid: String(request.uid) });
      if (request.type === 'mega-prefs') return prefs(request);
      return { error: '未知操作' };
    } catch (error) { return { error: error.message }; }
  };
})();
