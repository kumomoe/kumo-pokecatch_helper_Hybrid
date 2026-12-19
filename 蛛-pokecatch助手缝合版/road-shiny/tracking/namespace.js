/* Capture only the game's namespace; restore Proxy immediately after capture. */
(() => {
  if (window.__SPIDER_ROAD_NAMESPACE__) return;
  window.__SPIDER_ROAD_NAMESPACE__ = true;
  const Native = window.Proxy;
  let ns = null, wrapper;
  const restore = () => { if (window.Proxy === wrapper) window.Proxy = Native; };
  wrapper = function(target, handler) {
    const proxy = new Native(target, handler);
    if (!ns && target && Object.getPrototypeOf(target) === null && /^\/bundle\/app\.[a-f0-9]+\.js$/.test(new URL(document.currentScript?.src || location.href).pathname) && handler && ['get','set','has','deleteProperty'].every(k => typeof handler[k] === 'function')) {
      ns = proxy; restore();
    }
    return proxy;
  };
  wrapper.prototype = Native.prototype;
  wrapper.revocable = Native.revocable;
  wrapper.toString = () => Native.toString();
  Object.defineProperty(window, '__SPIDER_ROAD_NS__', {get: () => ns || null});
  window.__SPIDER_ROAD_GAME__ = () => window.__SPIDER_ROAD_NS__?.Game || window.Game || null;
  window.Proxy = wrapper;
  setTimeout(restore, 90000);
})();
