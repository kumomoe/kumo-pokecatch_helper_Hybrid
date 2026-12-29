// 游戏「好友」页：收到的和发出的好友申请默认折起来，标题上写着有几个，点标题才展开。
// 折叠只靠网页最外层的标记和样式，游戏重画这一页时不会闪一下
(() => {
  'use strict';
  const FLAG = 'spiderFriendFoldEnabled', root = document.documentElement, OPEN = { 'fr-in': 'spiderFrOpenIn', 'fr-out': 'spiderFrOpenOut' };
  const enabled = () => { try { return localStorage.getItem(FLAG) !== '0'; } catch { return true; } };
  const mark = () => { if (enabled()) root.dataset.spiderFrFold = '1'; else delete root.dataset.spiderFrFold; };
  document.addEventListener('spider-friend-fold-change', mark);
  mark();
  // 标题后面紧跟着申请的，就是申请那一段
  function kindOf(target) {
    const title = root.dataset.spiderFrFold && target.closest?.('#friends-root .fr-list > h4');
    const next = title?.nextElementSibling;
    return next && Object.keys(OPEN).find(name => next.classList.contains(name)) && { title, key: OPEN[Object.keys(OPEN).find(name => next.classList.contains(name))] };
  }
  function toggle(event) {
    const hit = kindOf(event.target);
    if (!hit) return;
    event.preventDefault();
    if (root.dataset[hit.key]) delete root.dataset[hit.key]; else root.dataset[hit.key] = '1';
    hit.title.setAttribute('aria-expanded', String(!!root.dataset[hit.key]));
  }
  document.addEventListener('click', toggle);
  document.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') toggle(event); });
  // 让键盘和读屏也用得上
  setInterval(() => {
    if (!root.dataset.spiderFrFold || !document.querySelector('#friends-root')?.offsetParent) return;
    for (const title of document.querySelectorAll('#friends-root .fr-list > h4')) {
      const hit = kindOf(title);
      if (!hit || title.tabIndex === 0) continue;
      title.tabIndex = 0; title.setAttribute('role', 'button'); title.setAttribute('aria-expanded', String(!!root.dataset[hit.key]));
    }
  }, 700);
})();
