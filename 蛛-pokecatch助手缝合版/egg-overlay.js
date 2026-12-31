(() => {
  'use strict';

  const STORAGE_KEY = 'spiderEggPredictEnabled';
  const COLS_KEY = 'spiderEggPredictCols';
  const DOCK_KEY = 'spiderEggPredictDocked';
  let docked = false;
  let dockCache = null;
  const OVERLAY_ID = 'spider-egg-overlay';

  const NORMAL_RATE = 1 / 512;
  const NORMAL_BERRY_RATE = 1 / 256;
  const SHINY_RATE = 1 / 16;
  const SHINY_BERRY_RATE = 1 / 8;

  // 刺刺耳皮丘：皮卡丘、雷丘下的蛋有 1% 会是它；它自己不能当亲代
  const SPIKY_ID = 17201;
  const SPIKY_RATE = 0.01;
  const SPIKY_PARENTS = new Set([25, 26]);

  let enabled = false;
  let colPrefs = { c1: true, c2: true, c3: true, c4: true };
  let lastStamp = '';
  let lastData = null;
  let lastSave = null;
  let pollTimer = null;
  let sideObserver = null;
  let observedRes = null;
  let observedEggs = null;
  let applyingHighlights = false;

  const nameById = new Map();
  if (typeof pcShinySpecies !== 'undefined' && Array.isArray(pcShinySpecies)) {
    for (const row of pcShinySpecies) {
      if (Array.isArray(row) && row.length >= 2) {
        nameById.set(Number(row[0]), String(row[1]));
      }
    }
  }

  function baseIdOf(id) {
    const n = Number(id) || 0;
    if (n >= 70000 && n < 80000) return Math.floor((n - 70000) / 10);
    if (n >= 10000) return Math.floor(n / 100);
    return n;
  }

  function monNameOf(mon, domNames) {
    if (!mon) return '未知';
    if (domNames && mon.uid && domNames.has(mon.uid)) return domNames.get(mon.uid);
    const id = Number(mon.id) || 0;
    return nameById.get(id) || nameById.get(baseIdOf(id)) || ('#' + id);
  }

  function readSave() {
    const save = SpiderSave.read();
    return save?.adv ? save : null;
  }

  function hashStr(text) {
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

  function roll(save, k, channel, key='egg') {
    if (window.MegaModel && typeof window.MegaModel.roll === 'function') {
      return window.MegaModel.roll(save, key, k, channel);
    }
    const text = [String(save.trainer?.since ?? '') + ':' + String(save.trainer?.id ?? ''), key, k, channel].join('|');
    return hashStr(text);
  }

  function isIncubatorEggShiny(save, egg) {
    if (!egg) return false;
    // 玛纳霏的蛋只有任务给的那颗会闪，那颗自带标记
    const locked = Number(egg.id) === 490;
    if (Number.isInteger(egg.so) && !locked) return egg.so === 1;
    if ('shiny' in egg) return !!egg.shiny;
    if (locked) return false;
    const baseRate = egg.sp ? (+egg.sp === 2 ? SHINY_RATE : 0.1) : NORMAL_RATE;
    const rate = baseRate * (egg.bx ? 2 : 1) * (egg.sd || 1);
    const r = Number.isInteger(egg.k) ? roll(save, egg.k, 0) : hashStr(String(egg.uid ?? egg.laidAt ?? ''));
    return r < rate;
  }

  function readPenNames() {
    const names = new Map();
    for (const card of document.querySelectorAll('#screen-pension [data-uid], #screen-pension .pen-card, #screen-pension .pen-slot')) {
      const uid = card.dataset?.uid || card.querySelector?.('[data-uid]')?.dataset?.uid;
      const txt = card.querySelector('.pen-name, strong, .name')?.textContent?.replace(/[✨★✦]/g, '').trim();
      if (uid && txt) names.set(uid, txt);
    }
    return names;
  }

  // 哪几只会下蛋由游戏判断，不用等培育屋页面打开。游戏还没准备好时返回 null
  function readLayers() {
    const rid = 'egg-layers';
    let list = null;
    const receive = event => {
      let reply;
      try { reply = JSON.parse(String(event.detail)); } catch { return; }
      if (reply?.rid === rid && reply.ok) list = reply.data;
    };
    document.addEventListener('spider-road-result', receive);
    document.dispatchEvent(new CustomEvent('spider-road-request', {detail: JSON.stringify({rid, cmd: 'egg-layers'})}));
    document.removeEventListener('spider-road-result', receive);
    const ids = list?.uids ?? list;
    return Array.isArray(ids) ? Object.assign(new Set(ids), {mult:list.mult || 1, two:list.two || 0}) : null;
  }

  function getLayers(save, laying, names) {
    return (save?.pension?.mons || []).flatMap(({mon} = {}, i) => laying.has(mon?.uid)
      ? [{slot: i + 1, mon, shiny: !!mon.shiny, name: monNameOf(mon, names)}] : []);
  }

  function getLaid(save) {
    const pen = save?.pension || {};
    // 送的蛋在等空位时，会先占掉后面的编号
    const wait = Array.isArray(pen.wait) ? pen.wait.length : 0;
    if (Number.isFinite(pen.laid)) return Math.floor(pen.laid) + wait;
    return Math.floor(Number(save?.stats?.hatched) || 0) + (Array.isArray(pen.eggs) ? pen.eggs.length : 0) + wait;
  }

  // 往后找最近的一颗刺刺耳（亲代不闪、不吃果时就是普通的）、闪光刺刺耳，以及提前吃果就会闪的刺刺耳
  function findSpiky(save, laid, mult=1, seconds) {
    const found = {};
    for (let offset = 0; offset < 10000 && !found.shiny; offset++) {
      if (seconds?.has(offset) || roll(save, laid + offset, 2) >= SPIKY_RATE) continue;
      const r = roll(save, laid + offset, 0);
      found.normal ??= offset;
      if (r < SHINY_BERRY_RATE * mult) found[r < SHINY_RATE * mult ? 'shiny' : 'berry'] ??= offset;
    }
    return found;
  }

  function predictAll(save, laying) {
    const layers = getLayers(save, laying, readPenNames()), mult=laying.mult || 1;
    const laid = getLaid(save);
    const bx = Math.max(0, Math.floor(Number(save?.pension?.bx) || 0));

    const normalHits = [];       // r < 1/512
    const normalBerryHits = [];  // 1/512 <= r < 1/256
    const shinyHits = [];        // r < 1/16
    const shinyBerryHits = [];   // 1/16 <= r < 1/8
    const list50 = [];

    const maxScan = 3500;
    const pickLayer = k => {
      if (!layers.length) return null;
      const idx = Math.floor(roll(save, k, 1) * layers.length);
      return layers[Math.min(layers.length - 1, Math.max(0, idx))];
    };

    const seconds = new Set();
    if (laying.two) for (let i=0;i<10000;i++) {
      const k=laid+i;
      if (roll(save,k,0,'two') >= laying.two) continue;
      if (SPIKY_PARENTS.has(pickLayer(k)?.mon.id) && roll(save,k,2)<SPIKY_RATE) continue;
      seconds.add(++i);
    }
    for (let offset = 0; offset < maxScan; offset++) {
      const k = laid + offset;
      const r = roll(save, k, 0);
      const isN = r < NORMAL_RATE * mult;
      const isNB = !isN && r < NORMAL_BERRY_RATE * mult;
      const isS = r < SHINY_RATE * mult;
      const isSB = !isS && r < SHINY_BERRY_RATE * mult;

      const needRecord = offset < 50 ||
        (isN && normalHits.length < 5) ||
        (isNB && normalBerryHits.length < 5) ||
        (isS && shinyHits.length < 10) ||
        (isSB && shinyBerryHits.length < 10);

      if (!needRecord) {
        if (offset >= 50 && normalHits.length >= 5 && normalBerryHits.length >= 5 &&
          shinyHits.length >= 10 && shinyBerryHits.length >= 10) {
          break;
        }
        continue;
      }

      const second=seconds.has(offset), layer = pickLayer(second ? k-1 : k);
      const item = { offset, k, r, isN, isNB, isS, isSB, layer, second, spiky: !second && roll(save, k, 2) < SPIKY_RATE };

      if (offset < 50) list50.push(item);
      if (isN && normalHits.length < 5) normalHits.push(item);
      if (isNB && normalBerryHits.length < 5) normalBerryHits.push(item);
      if (isS && shinyHits.length < 10) shinyHits.push(item);
      if (isSB && shinyBerryHits.length < 10) shinyBerryHits.push(item);
    }

    return { laid, bx, layers, normalHits, normalBerryHits, shinyHits, shinyBerryHits, list50, spiky: findSpiky(save, laid, laying.mult, seconds) };
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function formatLayer(layer) {
    if (!layer) return '无亲代';
    return layer.slot + '号位 ' + layer.name;
  }

  const laysSpiky = item => !!item?.spiky && SPIKY_PARENTS.has(Number(item.layer?.mon.id));

  // 普刺＝普通刺刺耳，闪刺＝闪光刺刺耳（亲代要是闪光的）
  function spikyTag(item) {
    const shiny = item.isS || item.isSB, ready = laysSpiky(item);
    const tag = el('span', 'segg-tag segg-tag-spiky' + (shiny ? ' is-shiny' : '') + (ready ? '' : ' is-idle'),
      item.isS ? '闪刺' : item.isSB ? '吃果闪刺' : '普刺');
    tag.title = (ready ? '这颗会是刺刺耳皮丘' : '这颗轮到皮卡丘或雷丘下蛋时，才会是刺刺耳皮丘')
      + (shiny ? '；亲代是闪光的' + (item.isS ? '' : '，并且提前吃果') + '才会闪' : '');
    return tag;
  }

  // 哪一颗、是什么，全部用同一句话说：再过 5 颗，第 6 颗是……
  function aheadLine(offset, what, cls = 'segg-hl-gold') {
    const line = el('div', 'segg-card-line');
    if (offset === 0) line.append(el('span', 'segg-hl-red', '下一颗就是' + what + '！'));
    else line.append('再过 ', el('span', cls, String(offset)), ' 颗，第 ', el('span', cls, String(offset + 1)), ' 颗是' + what);
    return line;
  }

  function buildSpikyCard(data) {
    const { normal, shiny, berry } = data.spiky;
    const card = el('div', 'segg-card segg-card-spiky');
    card.append(el('div', 'segg-card-title', '⚡ 刺刺耳'));
    const line = (offset, what, tip) => { const row = aheadLine(offset, what); row.title = tip; card.append(row); };
    // 最近那颗本身就能闪时，只写闪光的
    if (normal !== undefined && normal !== shiny) line(normal, '普通刺刺耳', '由皮卡丘或雷丘来下');
    if (berry !== undefined && (shiny === undefined || berry < shiny)) line(berry, '吃果的闪光刺刺耳', '由闪光皮卡丘或闪光雷丘来下，并且提前吃果');
    if (shiny !== undefined) line(shiny, '闪光刺刺耳', '由闪光皮卡丘或闪光雷丘来下；亲代不是闪光的，就是普通刺刺耳');
    if (!data.layers.some(layer => SPIKY_PARENTS.has(Number(layer.mon.id)))) card.append(el('div', 'segg-card-line', '需放皮卡丘或雷丘'));
    return card;
  }

  function buildMergedRows(items, mode) {
    const wrap = el('div', 'segg-rows');
    if (!items.length) {
      wrap.append(el('div', 'segg-empty', '3500 颗内未检出'));
      return wrap;
    }
    for (const it of items) {
      const isBerry = !!it.needBerry;
      const rowCls = mode === 'normal'
        ? (isBerry ? 'segg-row berry-normal' : 'segg-row')
        : (isBerry ? 'segg-row berry-shiny' : 'segg-row shiny-base');
      const row = el('div', rowCls);
      row.title = 'k=' + it.k + ' · ' + formatLayer(it.layer);
      const left = el('span', 'segg-row-left');
      left.append(document.createTextNode('再过'), el('b', '', String(it.offset)), document.createTextNode('颗'));
      const badgeText = mode === 'normal'
        ? (isBerry ? '吃果闪' : '普通亲代')
        : (isBerry ? '吃果闪' : '闪光');
      const badgeCls = mode === 'normal'
        ? (isBerry ? 'segg-tag segg-tag-nb' : 'segg-tag segg-tag-n')
        : (isBerry ? 'segg-tag segg-tag-sb' : 'segg-tag segg-tag-s');
      const mid = el('span', badgeCls, badgeText);
      row.append(left, laysSpiky(it) ? spikyTag(it) : mid);
      wrap.append(row);
    }
    return wrap;
  }

  function findCloseChains(hits, maxGap = 5) {
    const pairs = [];
    for (let i = 0; i < hits.length - 1; i++) {
      const diff = hits[i + 1].offset - hits[i].offset;
      if (diff <= maxGap) {
        pairs.push({ a: hits[i], b: hits[i + 1], diff });
      }
    }
    return pairs;
  }

  function renderOverlay(container, data) {
    container.replaceChildren();

    // 第 1 栏：普通亲代（普通亲代 + 吃果闪 按颗数混排）
    const normalMerged = [
      ...data.normalHits.map(x => ({ ...x, needBerry: false })),
      ...data.normalBerryHits.map(x => ({ ...x, needBerry: true })),
    ].sort((a, b) => a.offset - b.offset).slice(0, 10);
    const col1 = el('div', 'segg-col');
    col1.append(
      el('div', 'segg-pill segg-pill-normal', '普通亲代'),
      buildMergedRows(normalMerged, 'normal')
    );

    // 第 2 栏：闪光亲代（闪光 + 吃果闪 按颗数混排）
    const shinyMerged = [
      ...data.shinyHits.map(x => ({ ...x, needBerry: false })),
      ...data.shinyBerryHits.map(x => ({ ...x, needBerry: true })),
    ].sort((a, b) => a.offset - b.offset).slice(0, 12);
    const col2 = el('div', 'segg-col');
    col2.append(
      el('div', 'segg-pill segg-pill-shiny', '闪光亲代'),
      buildMergedRows(shinyMerged, 'shiny')
    );

    // 第 3 栏：未来 50 颗蛋总预测列表
    const col3 = el('div', 'segg-col');
    col3.append(
      el('div', 'segg-pill segg-pill-list', '未来观测'),
      el('div', 'segg-meta', '当前 k=' + data.laid + (data.bx > 0 ? ' · 已吃果剩 ' + data.bx + ' 颗' : ' · 未吃果'))
    );
    const listWrap = el('div', 'segg-rows');
    for (const it of data.list50) {
      const cls = it.isN
        ? ' hit-normal'
        : it.isNB
          ? ' hit-normal-berry'
          : it.isS
            ? ' hit-shiny'
            : it.isSB
              ? ' hit-shiny-berry'
              : '';
      const row = el('div', 'segg-50-row' + cls);
      const left = el('div', 'segg-50-left');
      left.append(
        el('b', '', '第' + (it.offset + 1) + '颗' + (it.second ? '·双生' : '')),
        el('span', 'segg-k', 'k' + it.k)
      );
      const tags = el('div', 'segg-50-tags');
      if (it.isN) tags.append(el('span', 'segg-tag segg-tag-n', '普亲闪'));
      else if (it.isNB) tags.append(el('span', 'segg-tag segg-tag-nb', '吃果普'));
      if (laysSpiky(it)) tags.append(spikyTag(it));
      else if (it.isS) tags.append(el('span', 'segg-tag segg-tag-s', '闪亲'));
      else if (it.isSB) tags.append(el('span', 'segg-tag segg-tag-sb', '吃果闪'));
      if (it.spiky && !laysSpiky(it)) tags.append(spikyTag(it));
      if (!it.isN && !it.isNB && !it.isS && !it.isSB && !it.spiky) {
        tags.append(el('span', 'segg-tag-miss', '普通'));
      }
      row.append(left, tags);
      listWrap.append(row);
    }
    col3.append(listWrap);

    // 第 4 栏：总结与连闪提醒（紧凑零滚动）
    const col4 = el('div', 'segg-col segg-col-summary');
    col4.append(el('div', 'segg-pill segg-pill-summary', '总结提醒'));

    const nextNormalAny = normalMerged[0] || null;
    const nextShinyAny = shinyMerged[0] || null;

    // 闪光亲代总结卡
    if (nextShinyAny) {
      const card = el('div', 'segg-card' + (nextShinyAny.needBerry ? ' segg-card-gold' : ''));
      card.title = 'k=' + nextShinyAny.k + ' · ' + formatLayer(nextShinyAny.layer);
      card.append(el('div', 'segg-card-title', '✨ 闪光亲代'));
      card.append(aheadLine(nextShinyAny.offset, '闪光'));
      if (nextShinyAny.needBerry) {
        card.append(el('div', 'segg-card-line segg-hl-red', data.bx > nextShinyAny.offset
          ? '提醒：必须吃果（已覆盖）'
          : '提醒：这颗必须吃果'));
      } else {
        card.append(el('div', 'segg-card-line', '无需吃果'));
      }
      col4.append(card);
    }

    // 普通亲代总结卡
    if (nextNormalAny) {
      const card = el('div', 'segg-card' + (nextNormalAny.needBerry ? ' segg-card-berry' : ''));
      card.title = 'k=' + nextNormalAny.k + ' · ' + formatLayer(nextNormalAny.layer);
      card.append(el('div', 'segg-card-title', '🥚 普通亲代'));
      card.append(aheadLine(nextNormalAny.offset, '闪光', 'segg-hl-purple'));
      if (nextNormalAny.needBerry) {
        card.append(el('div', 'segg-card-line segg-hl-red', data.bx > nextNormalAny.offset
          ? '提醒：必须吃果（已覆盖）'
          : '提醒：这颗必须吃果'));
      } else {
        card.append(el('div', 'segg-card-line', '无需吃果'));
      }
      col4.append(card);
    }

    col4.append(buildSpikyCard(data));

    // 5 颗内连闪提醒（去掉括号，简洁防手快）
    const shiny50 = data.list50.filter(it => it.isS || it.isSB);
    const closePairs = findCloseChains(shiny50, 5);
    if (closePairs.length) {
      const warnCard = el('div', 'segg-card segg-card-warn');
      warnCard.append(el('div', 'segg-card-title', '⚠️ 5颗内连闪 · 防手快'));
      for (const p of closePairs.slice(0, 2)) {
        warnCard.append(el(
          'div',
          'segg-card-line',
          '第 ' + (p.a.offset + 1) + ' 颗和第 ' + (p.b.offset + 1) + ' 颗都是闪光'
        ));
      }
      col4.append(warnCard);
    } else {
      const okCard = el('div', 'segg-card segg-card-ok');
      okCard.append(el('div', 'segg-card-line', '✅ 未来 50 颗内无连闪'));
      col4.append(okCard);
    }

    const colsToMount = [
      colPrefs.c1 !== false ? col1 : el('div', 'segg-col-hidden'),
      colPrefs.c2 !== false ? col2 : el('div', 'segg-col-hidden'),
      colPrefs.c3 !== false ? col3 : el('div', 'segg-col-hidden'),
      colPrefs.c4 !== false ? col4 : el('div', 'segg-col-hidden'),
    ];
    container.append(...colsToMount);
  }

  function disconnectSideObserver() {
    if (sideObserver) {
      sideObserver.disconnect();
      sideObserver = null;
    }
    observedRes = null;
    observedEggs = null;
  }

  function ensureSideObserver() {
    const resEl = document.getElementById('pen-res');
    const eggsEl = document.getElementById('pen-eggs');
    if (resEl === observedRes && eggsEl === observedEggs && sideObserver) return;
    disconnectSideObserver();
    if (!resEl && !eggsEl) return;
    sideObserver = new MutationObserver(() => {
      if (applyingHighlights || !enabled || !lastData || !lastSave) return;
      // 游戏每 5 秒会通过 UI.morph 重写 #pen-res 和 #pen-eggs，在微任务阶段立即补回样式与角标，避免渲染出闪烁帧
      updateSideHighlights(lastSave, lastData);
    });
    const opts = { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] };
    if (resEl) sideObserver.observe(resEl, opts);
    if (eggsEl) sideObserver.observe(eggsEl, opts);
    observedRes = resEl;
    observedEggs = eggsEl;
  }

  function clearSideHighlights() {
    applyingHighlights = true;
    try {
      for (const card of document.querySelectorAll('#pen-res .pen-res')) {
        card.classList.remove('segg-next-parent', 'segg-next-parent-shiny', 'segg-next-parent-berry');
        card.querySelector('.segg-parent-badge')?.remove();
      }
      for (const card of document.querySelectorAll('#pen-eggs .pen-egg')) {
        card.classList.remove('segg-egg-shiny', 'segg-egg-spiky');
        card.querySelector('.segg-egg-badge')?.remove();
      }
    } finally {
      sideObserver?.takeRecords();
      applyingHighlights = false;
    }
  }

  function updateSideHighlights(save, data) {
    if (!save || !data) return;
    applyingHighlights = true;
    try {
      // 1. 左侧寄放中：高亮下一颗蛋亲代位置（若下一颗为闪/吃果闪则强高亮标注）
      const nextItem = data.list50[0] || null;
      const nextUid = nextItem?.layer?.mon?.uid || '';
      const nextLayerShiny = !!nextItem?.layer?.shiny;
      let nextState = 'normal';
      let badgeText = '下一颗蛋';
      if (nextItem) {
        const hitBase = nextLayerShiny ? nextItem.isS : nextItem.isN;
        const hitBerryOnly = nextLayerShiny ? nextItem.isSB : nextItem.isNB;
        if (hitBase || (data.bx > 0 && hitBerryOnly)) {
          nextState = 'shiny';
          badgeText = '✨ 下一颗蛋必闪';
        } else if (hitBerryOnly) {
          nextState = 'berry';
          badgeText = '🍇 吃果下颗必闪';
        }
      }
      const nextSpiky = laysSpiky(nextItem);
      if (nextSpiky) badgeText = nextState === 'shiny' ? '✨ 下一颗闪刺' : nextState === 'berry' ? '🍇 吃果下颗闪刺' : '⚡ 下一颗普刺';
      const targetBadgeClass = 'segg-parent-badge ' + nextState + (nextSpiky ? ' spiky' : '');
      for (const card of document.querySelectorAll('#pen-res .pen-res[data-uid]')) {
        const match = !!nextUid && card.dataset.uid === nextUid;
        const wantNormal = match && nextState === 'normal';
        const wantShiny = match && nextState === 'shiny';
        const wantBerry = match && nextState === 'berry';
        if (card.classList.contains('segg-next-parent') !== wantNormal) {
          card.classList.toggle('segg-next-parent', wantNormal);
        }
        if (card.classList.contains('segg-next-parent-shiny') !== wantShiny) {
          card.classList.toggle('segg-next-parent-shiny', wantShiny);
        }
        if (card.classList.contains('segg-next-parent-berry') !== wantBerry) {
          card.classList.toggle('segg-next-parent-berry', wantBerry);
        }
        let badge = card.querySelector('.segg-parent-badge');
        if (match) {
          if (!badge) {
            badge = el('span', targetBadgeClass, badgeText);
            card.append(badge);
          } else {
            if (badge.className !== targetBadgeClass) badge.className = targetBadgeClass;
            if (badge.textContent !== badgeText) badge.textContent = badgeText;
          }
        } else if (badge) {
          badge.remove();
        }
      }

      // 2. 右侧孵化器：标出已产出的闪蛋和刺刺耳
      const eggs = Array.isArray(save?.pension?.eggs) ? save.pension.eggs : [];
      const eggMarks = new Map();
      for (const egg of eggs) {
        if (!egg?.uid) continue;
        const twin = egg.two && isIncubatorEggShiny(save, {id:egg.id, sp:egg.sp, sd:egg.sd, ...egg.two});
        const shiny = isIncubatorEggShiny(save, egg) || twin, spiky = Number(egg.id) === SPIKY_ID;
        if (shiny || spiky) eggMarks.set(String(egg.uid), { shiny, text: twin ? '✨ 双生闪' : spiky ? (shiny ? '✨ 闪刺' : '⚡ 普刺') : '✨ 闪蛋' });
      }
      for (const card of document.querySelectorAll('#pen-eggs .pen-egg[data-egg]')) {
        const mark = eggMarks.get(card.dataset.egg || '');
        const isShiny = !!mark?.shiny, isSpiky = !!mark && !mark.shiny;
        if (card.classList.contains('segg-egg-shiny') !== isShiny) card.classList.toggle('segg-egg-shiny', isShiny);
        if (card.classList.contains('segg-egg-spiky') !== isSpiky) card.classList.toggle('segg-egg-spiky', isSpiky);
        let badge = card.querySelector('.segg-egg-badge');
        if (mark) {
          if (!badge) {
            badge = el('span', 'segg-egg-badge');
            card.append(badge);
          }
          if (badge.textContent !== mark.text) badge.textContent = mark.text;
        } else if (badge) {
          badge.remove();
        }
      }
    } finally {
      sideObserver?.takeRecords();
      applyingHighlights = false;
    }
  }

  function removeOverlay() {
    disconnectSideObserver();
    const old = document.getElementById(OVERLAY_ID);
    if (old) old.remove();
    clearSideHighlights();
    lastStamp = '';
    lastData = null;
    lastSave = null;
  }

  function sync() {
    if (!enabled || docked) {
      removeOverlay();
      return;
    }
    const screen = document.getElementById('screen-pension');
    if (!screen || !screen.classList.contains('active')) {
      removeOverlay();
      return;
    }
    const scene = document.getElementById('pen-scene');
    if (!scene) return;
    const save = readSave();
    const laying = readLayers();
    if (!save?.trainer || !laying) return;

    const laid = getLaid(save);
    const bx = Number(save?.pension?.bx) || 0;
    const monsSig = (save?.pension?.mons || []).map(x => x?.mon ? (x.mon.uid + ':' + x.mon.id + ':' + (x.mon.shiny ? 1 : 0)) : '').join(',');
    const eggsSig = (save?.pension?.eggs || []).map(e => e ? (e.uid + ':' + (e.k ?? '') + ':' + (e.sp ?? '') + ':' + (e.bx ?? '') + ':' + (e.so ?? '') + ':' + (e.sd ?? '')) : '').join(',');
    const colsSig = [colPrefs.c1 !== false, colPrefs.c2 !== false, colPrefs.c3 !== false, colPrefs.c4 !== false].map(Number).join('');
    const stamp = [save.trainer.since, save.trainer.id, laid, bx, monsSig, laying.mult, laying.two, [...laying], eggsSig, colsSig].join('|');

    let overlay = document.getElementById(OVERLAY_ID);
    if (!overlay || overlay.parentElement !== scene) {
      if (overlay) overlay.remove();
      overlay = document.createElement('div');
      overlay.id = OVERLAY_ID;
      scene.appendChild(overlay);
      lastStamp = '';
      lastData = null;
    }
    ensureSideObserver();
    lastSave = save;
    if (stamp === lastStamp && lastData) {
      updateSideHighlights(save, lastData);
      return;
    }
    lastStamp = stamp;
    lastData = predictAll(save, laying);
    renderOverlay(overlay, lastData);
    updateSideHighlights(save, lastData);
  }

  function startLoop() {
    if (pollTimer) return;
    pollTimer = setInterval(sync, 600);
    sync();
  }

  function stopLoop() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    removeOverlay();
  }

  function applyEnabled(val) {
    enabled = val === true;
    if (enabled) startLoop();
    else stopLoop();
  }

  function applyCols(val) {
    const map = val && typeof val === 'object' ? val : {};
    colPrefs = {
      c1: map.c1 !== false,
      c2: map.c2 !== false,
      c3: map.c3 !== false,
      c4: map.c4 !== false,
    };
    if (enabled) sync();
  }

  globalThis.SpiderEggDock = () => {
    if (!enabled || !docked) return {html:''};
    const save = readSave();
    const laying = readLayers();
    if (!save?.trainer || !laying) return {html:'', waiting:true};
    const stamp = JSON.stringify([save.trainer, getLaid(save), save.pension, laying.mult, laying.two, [...laying], colPrefs]);
    if (dockCache?.stamp === stamp) return dockCache;
    const container = document.createElement('div');
    renderOverlay(container, predictAll(save, laying));
    dockCache = {stamp, html:container.innerHTML};
    return dockCache;
  };

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[DOCK_KEY]) { docked = changes[DOCK_KEY].newValue === true; sync(); }
    if (changes[COLS_KEY]) applyCols(changes[COLS_KEY].newValue);
    if (changes[STORAGE_KEY]) applyEnabled(changes[STORAGE_KEY].newValue);
  });

  chrome.storage.local.get([STORAGE_KEY, COLS_KEY, DOCK_KEY]).then(data => {
    docked = data?.[DOCK_KEY] === true;
    applyCols(data?.[COLS_KEY]);
    applyEnabled(data?.[STORAGE_KEY]);
  }, () => {});
})();
