// 胜率复核：模拟核心挑好队伍后，用游戏自己的程序把这支队伍实打几百场，面板上显示的是实打出来的胜率。
// 计算在单独的页面里，用的是存档的副本
(() => {
  'use strict';
  if (globalThis.SpiderTrueRate) return;
  const SAVE = 'gachamon-save-v1', IDLE = 120000;
  let sim = null, line = Promise.resolve(), idle = 0;

  async function open() {
    const url = [...document.scripts].map(el => el.src).filter(src => /\/bundle\/app\.[0-9a-f]+\.js/.test(src)).pop();
    if (!url) throw Error('没有找到游戏程序');
    const src = await (await fetch(url, { credentials: 'same-origin' })).text();
    const frame = document.createElement('iframe'), calls = new Map();
    let port = null, serial = 0;
    frame.src = chrome.runtime.getURL('elite-engine/battle-sim.html');
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0;opacity:0;pointer-events:none;left:-9999px';
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { frame.remove(); reject(Error('复核页没有打开')); }, 15000);
      frame.onload = () => {
        const channel = new MessageChannel();
        channel.port1.onmessage = ({ data }) => {
          if (data?.type === 'ready') { clearTimeout(timer); port = channel.port1; resolve(); return; }
          calls.get(data?.id)?.(data);
        };
        frame.contentWindow.postMessage({ type: 'spider-battle-sim:connect' }, '*', [channel.port2]);
      };
      document.documentElement.append(frame);
    });
    const ask = message => new Promise((resolve, reject) => {
      const id = ++serial, timer = setTimeout(() => { calls.delete(id); reject(Error('复核太久没有结果')); }, 40000);
      calls.set(id, reply => { clearTimeout(timer); calls.delete(id); reply.ok ? resolve(reply.data) : reject(Error(reply.error)); });
      port.postMessage({ ...message, id });
    });
    return { ask, url, src, key: '', close() { port?.close(); frame.remove(); } };
  }
  function close() { sim?.close(); sim = null; }
  // 异色图鉴、徽章、地区会影响能力值，变了才重新载入存档
  function stateKey(save) {
    const shiny = Object.values(save.dex || {}).filter(row => row?.shiny).length;
    return JSON.stringify([save.trainer?.id, save.trainer?.since, shiny, save.adv?.badges?.length, save.adv?.unlocked, save.link?.side]);
  }
  async function ready() {
    const save = SpiderSave.read();
    if (!save?.trainer) throw Error('读不到存档');
    const key = stateKey(save);
    sim ??= await open();
    if (sim.key === key) return sim;
    await sim.ask({ type: 'boot', src: sim.src, save: localStorage.getItem(SAVE) });
    sim.key = key;
    return sim;
  }

  async function check({ rosterId, target, teams, runs, ms, pace }) {
    // 垫球测时：团闪的队伍和借来的都已经配好，直接打
    if (pace && target.raid) {
      const mons = SpiderSave.read()?.mons || [], own = (target.own || []).map(uid => mons.find(mon => mon.uid === uid)).filter(Boolean), { ask } = await ready();
      return ask({ type: 'pace', target, teams: [own], ms });
    }
    const found = await window.MegaMineRequest({ type: 'mega-elite-sim-team', options: { rosterId, teams, target } }, true);
    if (!found?.teams) return { error: found?.error || '没有读到队员' };
    const { ask } = await ready();
    if (pace) return ask({ type: 'pace', target, teams: found.teams, ms });
    if (target.bloc) return ask({ type: 'bloc', ...target.bloc, team: found.teams[0] });
    return { ...await ask({ type: 'pick', target: { ...target, weather: found.weather }, teams: found.teams, runs, ms }), sky: found.sky };
  }
  // 一个一个来；出错就把页面关掉，下次重开
  function handle({ options }) {
    clearTimeout(idle);
    const job = line.then(() => check(options)).catch(error => { close(); return { error: String(error?.message || error) }; });
    line = job.then(() => { clearTimeout(idle); idle = setTimeout(close, IDLE); });
    return job;
  }
  globalThis.SpiderTrueRate = { handle };
})();
