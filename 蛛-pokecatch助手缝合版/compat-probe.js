// 和地下通道的计算沙盒用同一种页面，看看这台设备让不让跑。只回答能不能，不算任何东西
(() => {
  'use strict';
  function worker() {
    return new Promise(resolve => {
      const url = URL.createObjectURL(new Blob(["try{postMessage(new Function('return 7')()===7)}catch(e){postMessage(false)}"], { type: 'application/javascript' }));
      const done = value => { clearTimeout(timer); thread?.terminate(); URL.revokeObjectURL(url); resolve(value); };
      const timer = setTimeout(() => done(null), 15000);
      let thread;
      try { thread = new Worker(url); thread.onmessage = event => done(event.data === true); thread.onerror = () => done(false); } catch { done(false); }
    });
  }
  addEventListener('message', async event => {
    if (event.source !== parent || event.data?.type !== 'spider-probe') return;
    let code = false;
    try { code = new Function('return 7')() === 7; } catch {}
    parent.postMessage({ type: 'spider-probe-result', isolated: self.origin === 'null', code, worker: await worker() }, '*');
  });
})();
