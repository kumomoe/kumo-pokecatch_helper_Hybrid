// 交换功能共用：向游戏页要数据、核对交换规则
(() => {
  'use strict';

  // undefined 还没核对，null 正在核对，之后是普通和异色两种交换各自的问题（空字符串表示没问题）
  let issues;

  function ask(request) {
    const rid = crypto.randomUUID();
    let data = null;
    const receive = event => {
      try {
        const reply = JSON.parse(event.detail);
        if (reply.rid === rid) data = reply.data;
      } catch {}
    };
    document.addEventListener('spider-trade-auto-result', receive);
    try {
      document.dispatchEvent(new CustomEvent('spider-trade-auto-request', { detail: JSON.stringify({ ...request, rid }) }));
    } finally {
      document.removeEventListener('spider-trade-auto-result', receive);
    }
    return data;
  }

  async function gameSource() {
    const url = [...document.scripts].map(script => script.src).findLast(src => /\/bundle\/app\.[a-f0-9]+\.js/.test(src));
    if (!url) return '';
    for (const options of [{ cache: 'only-if-cached', mode: 'same-origin' }, { cache: 'force-cache' }]) {
      try {
        const reply = await fetch(url, options);
        if (reply.ok) return await reply.text();
      } catch {}
    }
    return '';
  }

  // 一个页面只核对一次
  async function check(rule) {
    if (issues !== undefined || !rule) return;
    issues = null;
    const source = await gameSource(), unread = '读不到游戏脚本，请刷新页面';
    issues = source ? SpiderTradeAutoModel.ruleProblems(rule, source) : { normal: unread, shiny: unread };
    if (issues.normal || issues.shiny) globalThis.SpiderLog?.note('filter', '自动重挂：不操作', JSON.stringify(issues));
  }

  globalThis.SpiderTradeLink = { ask, check, get issues() { return issues; } };
})();
