// 存档备份的仓库：放在插件自己的 IndexedDB 里，和游戏网站的数据分开，清理网站数据时不会一起没掉
(() => {
  'use strict';

  const KEEP = { quarter: 12, day: 7 };
  let opening = null;
  const wait = request => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
  function open() {
    opening ||= new Promise((resolve, reject) => {
      const request = indexedDB.open('spider-save-backup', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('list', { keyPath: 'id' });
        request.result.createObjectStore('data');
        request.result.createObjectStore('state');
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => { opening = null; reject(request.error); };
    });
    return opening;
  }

  async function squeeze(text) {
    if (typeof CompressionStream !== 'function') return new Blob([text]);
    return new Response(new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'))).blob();
  }
  async function expand(blob, packed) {
    return packed ? new Response(blob.stream().pipeThrough(new DecompressionStream('gzip'))).text() : blob.text();
  }

  // 比上一份少了东西，说明读到了旧存档、空存档或被重置过，这时不能拿它顶掉好的备份
  function shrunk(before, now) {
    if (now.playMs < before.playMs - 120000) return '游戏时间变短了';
    if (now.dex < before.dex) return '图鉴变少了';
    if (now.badges < before.badges) return '徽章变少了';
    if (before.mons >= 20 && now.mons < before.mons * 0.9) return '精灵少了很多';
    return '';
  }

  async function put({ text, at, date, account, info }) {
    const db = await open();
    const [all, held] = await Promise.all([wait(db.transaction('list').objectStore('list').getAll()), wait(db.transaction('state').objectStore('state').get(account))]);
    const mine = all.filter(item => item.account === account), quarters = mine.filter(item => item.kind === 'quarter').sort((a, b) => b.at - a.at);
    const last = quarters[0];
    // 开着几个标签页时，只收一份
    if (last && at - last.at < 14 * 60000) return { skipped: true };
    const why = last && !held?.accepted ? shrunk(last.info, info) : '';
    if (why) {
      await wait(db.transaction('state', 'readwrite').objectStore('state').put({ why, at }, account));
      return { held: why };
    }
    const blob = await squeeze(text), packed = typeof CompressionStream === 'function';
    const entry = kind => ({ kind, at, date, account, info, packed, size: text.length, stored: blob.size });
    // 每天只留当天最后一份；刚确认过「数量变少没问题」的那次另起一份，不动原来的
    const today = mine.filter(item => item.kind === 'day' && item.date === date).sort((a, b) => b.at - a.at)[0];
    const day = { ...entry('day'), id: today && !held?.accepted ? today.id : account + '|day|' + date + '|' + at };
    const quarter = { ...entry('quarter'), id: account + '|quarter|' + at };
    const days = mine.filter(item => item.kind === 'day' && item.id !== day.id).sort((a, b) => b.at - a.at);
    const old = [...quarters.slice(KEEP.quarter - 1), ...days.slice(KEEP.day - 1)];
    const work = db.transaction(['list', 'data', 'state'], 'readwrite'), list = work.objectStore('list'), data = work.objectStore('data');
    for (const item of [quarter, day]) { list.put(item); data.put(blob, item.id); }
    for (const item of old) { list.delete(item.id); data.delete(item.id); }
    work.objectStore('state').delete(account);
    await new Promise((resolve, reject) => { work.oncomplete = resolve; work.onerror = work.onabort = () => reject(work.error); });
    return { saved: true };
  }

  const ops = {
    put,
    async list() {
      const db = await open(), read = db.transaction(['list', 'state']);
      const [list, states, accounts] = await Promise.all([wait(read.objectStore('list').getAll()), wait(read.objectStore('state').getAll()), wait(read.objectStore('state').getAllKeys())]);
      list.sort((a, b) => b.at - a.at);
      return { list, held: accounts.map((account, i) => ({ account, ...states[i] })).filter(item => !item.accepted), used: list.reduce((sum, item) => sum + item.stored, 0) };
    },
    async get({ id }) {
      const db = await open(), read = db.transaction(['list', 'data']);
      const [entry, blob] = await Promise.all([wait(read.objectStore('list').get(id)), wait(read.objectStore('data').get(id))]);
      return entry && blob ? { entry, text: await expand(blob, entry.packed) } : { error: '这份备份已经不在了' };
    },
    // 玩家确认变少是正常的，下一次照常备份
    async accept({ account }) {
      const db = await open();
      await wait(db.transaction('state', 'readwrite').objectStore('state').put({ accepted: true }, account));
      return { ok: true };
    },
  };
  globalThis.SpiderBackupStore = { handle: message => ops[message.op](message).catch(error => ({ error: '备份读写失败：' + String(error?.message || error) })), shrunk };
})();
