// 总览、宝石、保活几个模块在游戏页里的入口：内容脚本按名字调用，结果用事件传回去
(() => {
  'use strict';

  const ops = {};
  const nativeReady = () => {
    const ns = window.__SPIDER_ROAD_NS__;
    return ns?.Game?.S?.trainer?.id != null && Array.isArray(ns.Game.S.mons) ? ns : null;
  };
  window.SpiderMainOps = {
    add: list => Object.assign(ops, list),
    ready: nativeReady,
    // 能不能替玩家动手：别的标签页在管存档、或正在补算离线进度时都不行
    blocked(ns) {
      if (!ns) return '等待游戏载入。';
      if (ns.TabLock?.mine?.() === false) return '另一个标签页正在玩这个存档，请到那边操作。';
      return ns.CatchUp?.held ? '游戏正在补算离线进度，请稍后再试。' : '';
    },
  };
  document.addEventListener('spider-main-request', async event => {
    let rid, data;
    try {
      const { rid: id, op, options } = JSON.parse(event.detail);
      rid = id;
      data = Object.hasOwn(ops, op) ? await ops[op](options || {}, nativeReady()) : { error: '请刷新游戏页后再试。' };
    } catch (error) { data = { error: String(error?.message || error) }; }
    document.dispatchEvent(new CustomEvent('spider-main-result', { detail: JSON.stringify({ rid, data: data ?? null }) }));
  });
})();
