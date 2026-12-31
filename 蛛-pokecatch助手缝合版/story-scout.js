// 主线推算的网页端：把游戏程序、中文文件和存档交给单独的推算页，拿回接下来要打谁。只读存档
(() => {
  'use strict';
  const scriptOf = pattern => [...document.scripts].map(el => el.src).filter(src => pattern.test(src)).pop() || performance.getEntriesByType('resource').map(one => one.name).filter(name => pattern.test(name)).pop();
  const textOf = async url => (await fetch(url, { credentials: 'same-origin' })).text();
  let running = null;

  async function read() {
    const app = scriptOf(/\/bundle\/app\.[0-9a-f]+\.js/), lang = scriptOf(/\/bundle\/lang-zh-Hans\.[0-9a-f]+\.js/);
    const save = localStorage.getItem('gachamon-save-v1');
    if (!app || !save) return { error: '等待游戏载入存档。' };
    const [src, words] = await Promise.all([textOf(app), lang ? textOf(lang) : '']);
    const frame = document.createElement('iframe');
    frame.src = chrome.runtime.getURL('elite-engine/story-sim.html');
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;left:-9999px';
    let timer = 0;
    try {
      return await new Promise((resolve, reject) => {
        timer = setTimeout(() => reject(Error('推算页太久没有回应')), 18000);
        frame.onload = () => {
          const { port1, port2 } = new MessageChannel();
          port1.onmessage = ({ data }) => {
            if (data?.type === 'ready') port1.postMessage({ id: 1, type: 'boot', src, lang: words, save });
            else if (!data?.ok) reject(Error(data?.error || '推算页出错'));
            else if (data.id === 1) port1.postMessage({ id: 2, type: 'scan', samples: 12 });
            else resolve(data.data);
          };
          frame.contentWindow.postMessage({ type: 'spider-story:connect' }, '*', [port2]);
        };
        document.documentElement.append(frame);
      });
    } finally { clearTimeout(timer); frame.remove(); }
  }

  globalThis.SpiderStory = { scan: () => running ||= read().catch(error => ({ error: '暂时算不了：' + error.message })).finally(() => { running = null; }) };
})();
