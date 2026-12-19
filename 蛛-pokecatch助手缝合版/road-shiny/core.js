/* 本地存档读取层 + 确定性随机复刻。
 * 只读 localStorage，不写游戏存档。 */
(() => {
  if (globalThis.PCRead) return;
  function save() {
    const raw = localStorage.getItem('gachamon-save-v1');
    if (!raw) throw new Error('当前网址还没有本地存档。请先在新网址登录并加载游戏，再刷新助手。旧网址的本地存档不会自动出现在新网址。');
    let s;
    try { s = JSON.parse(raw); } catch { throw new Error('本地存档暂时无法解析，请等待游戏保存后重试。'); }
    if (!s || typeof s !== 'object' || !s.trainer || s.trainer.id == null || s.trainer.since == null) throw new Error('训练家资料尚未加载完成，请回游戏加载后重试。');
    return s;
  }
  function hash(text) {
    let a = 1779033703 ^ (24348 << 16 | 41597);
    let b = 3144134277 ^ (15337 << 16 | 49222);
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      a = Math.imul(a ^ c, 2654435761);
      b = Math.imul(b ^ c, 1597334677);
    }
    a = Math.imul(a ^ a >>> 16, 2246822507) ^ Math.imul(b ^ b >>> 13, 3266489909);
    b = Math.imul(b ^ b >>> 16, 2246822507) ^ Math.imul(a ^ a >>> 13, 3266489909);
    return (4294967296 * (2097151 & b) + (a >>> 0)) / 9007199254740992;
  }
  const fixed = (s, type, k, extra = 0) => hash(`${s.trainer.since}:${s.trainer.id}|${type}|${k}|${extra}`);
  globalThis.PCRead = { save, hash, fixed };
})();
