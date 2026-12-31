// 读取游戏存档。浏览器存储空间不足时，游戏会改用压缩格式保存（fmt 2），这里统一还原成普通格式。只读，不写。
(() => {
  'use strict';

  const SAVE_KEY = 'gachamon-save-v1';
  const isObject = value => !!value && typeof value === 'object' && !Array.isArray(value);
  // 编号的前 8 位是捕获时间
  const bornAt = uid => typeof uid === 'string' && /^[0-9a-z]{8}/.test(uid) ? parseInt(uid.slice(0, 8), 36) : NaN;

  function openMon(row, regions, places) {
    if (!Array.isArray(row)) return row;
    const [uid, id, level, xp, region, place, delay, rest] = row;
    const mon = { shiny: false };
    if (uid != null) mon.uid = uid;
    if (id != null) mon.id = id;
    if (level != null) mon.level = level;
    if (xp != null) mon.xp = xp;
    if (region != null) mon.reg = regions[region];
    if (place != null) mon.where = places[place];
    if (Number.isSafeInteger(delay) && Number.isSafeInteger(bornAt(uid))) mon.caughtAt = bornAt(uid) + delay;
    return isObject(rest) ? Object.assign(mon, rest) : mon;
  }

  function openDex(row, regions) {
    if (!Array.isArray(row)) return row;
    const [caught, firstAt, mask, shiny, count] = row;
    const entry = {};
    if (Number.isSafeInteger(mask) && mask >= 0) {
      entry.regs = Object.fromEntries(regions.filter((_, i) => mask & 1 << i).map(region => [region, 1]));
    }
    if (caught != null) entry.caught = caught;
    if (firstAt != null) entry.firstAt = firstAt;
    if (shiny != null) entry.shiny = shiny;
    if (count != null) entry.n = count;
    return entry;
  }

  // 进行中的探险，奖励可能写成一段压缩文字（游戏 v0.6.34 起，由游戏决定用不用）
  function openLoot([count, text, items]) {
    if (!count) return [];
    return text.split('/').map(floor => floor ? floor.split(',').map(entry => {
      const guard = entry.endsWith('!'), body = guard ? entry.slice(1, -1) : entry.slice(1), part = body.split('.');
      const loot = { m: () => ({ k: 'money', n: +body }), s: () => ({ k: 'shards', n: +body }), g: () => ({ k: 'geode', t: +body }),
        i: () => ({ k: 'item', id: items[+body] }), p: () => ({ k: 'plate', type: part[0], t: +part[1] }),
        f: () => ({ k: 'fossil', id: +part[0], lv: +part[1], reg: part[2] }) }[entry[0]]?.() || {};
      return guard ? { ...loot, guard: true } : loot;
    }) : []);
  }
  function openSlots(save) {
    const packed = slot => { const lz = slot?.res?.lz; return Array.isArray(lz) && lz.length === 3 && typeof lz[1] === 'string' && Array.isArray(lz[2]); };
    if (!Array.isArray(save?.under?.slots) || !save.under.slots.some(packed)) return save;
    return { ...save, under: { ...save.under, slots: save.under.slots.map(slot => {
      if (!packed(slot)) return slot;
      const { lz, ...res } = slot.res;
      return { ...slot, res: { ...res, loot: openLoot(lz) } };
    }) } };
  }

  function unpack(packed) {
    const save = isObject(packed) ? openSlots(packed) : packed;
    if (!isObject(save) || save.fmt !== 2 || !isObject(save.mz)) return save;
    const { mz, fmt, ...open } = save;
    const regions = Array.isArray(mz.r) ? mz.r : [], places = Array.isArray(mz.w) ? mz.w : [];
    open.mons = (Array.isArray(mz.m) ? mz.m : []).map(row => openMon(row, regions, places));
    if (mz.dx === 1 && isObject(save.dex)) {
      open.dex = Object.fromEntries(Object.entries(save.dex).map(([id, row]) => [id, openDex(row, regions)]));
    }
    if (Array.isArray(mz.s)) {
      open.seen = Object.fromEntries([...Object.keys(isObject(open.dex) ? open.dex : {}), ...mz.s].map(id => [id, true]));
    }
    if (Array.isArray(mz.o)) open.pcOrder = mz.o.map(item => Number.isSafeInteger(item) ? open.mons[item]?.uid : item);
    return open;
  }

  function parse(text) {
    let save = JSON.parse(text || 'null');
    if (typeof save === 'string') save = JSON.parse(save);
    return unpack(isObject(save) && !save.adv && isObject(save.data) ? save.data : save);
  }

  function read() {
    try { return parse(localStorage.getItem(SAVE_KEY)); } catch { return null; }
  }

  globalThis.SpiderSave = { parse, unpack, read };
})();
