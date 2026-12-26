// 「跳过喂果动画」用的替代动画：立即吃完，不播放。由 mine-engine.js 按开关取用
(() => {
  'use strict';

  function createFastPensionBerryFX() {
    let idx = 0;
    let closed = false;
    let resolveDone;
    const finished = new Promise(res => { resolveDone = res; });
    const fx = {
      open: true,
      onclose: null,
      oneaten: null,
      finished,
      add() {
        if (!fx.open) return false;
        const cur = idx++;
        Promise.resolve().then(() => {
          try { fx.oneaten?.(cur); } catch {}
          if (!closed && cur === idx - 1) {
            closed = true;
            fx.open = false;
            try { fx.onclose?.(); } catch {}
            resolveDone();
          }
        });
        return true;
      },
    };
    return fx;
  }
  window.__SPIDER_FAST_PENSION_FX__ = createFastPensionBerryFX;
})();
