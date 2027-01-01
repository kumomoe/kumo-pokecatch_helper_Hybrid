(() => {
  'use strict';

  const STORAGE_KEY = 'spiderEggPredictEnabled';
  const COLS_KEY = 'spiderEggPredictCols';
  const DOCK_KEY = 'spiderEggPredictDocked';
  const OVERLAY_ID = 'spider-egg-overlay';

  // 辅助位上放着异色百变怪时，机会按它的等阶再乘一点
  const BASE_NORMAL = 1 / 512, BASE_SHINY = 1 / 16;
  let NORMAL_RATE = BASE_NORMAL, NORMAL_BERRY_RATE = BASE_NORMAL * 2, SHINY_RATE = BASE_SHINY, SHINY_BERRY_RATE = BASE_SHINY * 2, twinChance = 0;
  // 0 到 5 阶的异色百变怪各乘多少，最后一档是五阶的再加比克提尼；nowMult 是辅助位上现在放着的那只
  let RANKS = [], nowMult = 1, lifter = false;
  const ROMAN = ['', 'Ⅰ', 'Ⅱ', 'Ⅲ', 'Ⅳ', 'Ⅴ'];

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

  function roll(save, k, channel) {
    if (window.MegaModel && typeof window.MegaModel.roll === 'function') {
      return window.MegaModel.roll(save, 'egg', k, channel);
    }
    const text = [String(save.trainer?.since ?? '') + ':' + String(save.trainer?.id ?? ''), 'egg', k, channel].join('|');
    return hashStr(text);
  }

  function isIncubatorEggShiny(save, egg) {
    if (!egg) return false;
    // 玛纳霏的蛋只有任务给的那颗会闪，那颗自带标记
    const locked = Number(egg.id) === 490;
    if (Number.isInteger(egg.so) && !locked) return egg.so === 1;
    if ('shiny' in egg) return !!egg.shiny;
    if (locked) return false;
    const baseRate = egg.sp ? (+egg.sp === 2 ? BASE_SHINY : 0.1) : BASE_NORMAL;
    const rate = baseRate * (egg.bx ? 2 : 1) * (egg.sd || 1);
    if (egg.two && isIncubatorEggShiny(save, { ...egg, bx: 0, ...egg.two, two: null })) return true;
    const r = Number.isInteger(egg.k) ? roll(save, egg.k, 0) : hashStr(String(egg.uid ?? egg.laidAt ?? ''));
    return r < rate;
  }

  function readPenNames() {
    const names = new Map();
    for (const card of document.querySelectorAll('#screen-pension [data-uid], #screen-pension .pen-card, #screen-pension .pen-slot')) {
      const uid = card.dataset?.uid || card.querySelector?.('[data-uid]')?.dataset?.uid;
      const txt = card.querySelector('.pen-name b, .pen-name, strong, .name')?.textContent?.replace(/[✨★✦]/g, '').trim();
      if (uid && txt) names.set(uid, txt);
    }
    return names;
  }

  // 哪几只会下蛋由游戏判断，不用等培育屋页面打开。游戏还没准备好时返回 null
  function readLayers() {
    const rid = 'egg-odds';
    let odds = null;
    const receive = event => {
      let reply;
      try { reply = JSON.parse(String(event.detail)); } catch { return; }
      if (reply?.rid === rid && reply.ok) odds = reply.data;
    };
    document.addEventListener('spider-road-result', receive);
    document.dispatchEvent(new CustomEvent('spider-road-request', {detail: JSON.stringify({rid, cmd: 'egg-odds'})}));
    document.removeEventListener('spider-road-result', receive);
    if (!Array.isArray(odds?.layers)) return null;
    NORMAL_RATE = BASE_NORMAL * odds.sd; NORMAL_BERRY_RATE = NORMAL_RATE * 2; SHINY_RATE = BASE_SHINY * odds.sd; SHINY_BERRY_RATE = SHINY_RATE * 2; twinChance = odds.twin; RANKS = odds.ranks || []; nowMult = odds.sd; lifter = !!odds.lifter;
    return new Set(odds.layers);
  }

  function getLayers(save, laying, names) {
    return (save?.pension?.mons || []).filter(x => !x?.sup).flatMap(({mon} = {}, i) => laying.has(mon?.uid)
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
  function findSpiky(save, laid) {
    const found = {};
    for (let offset = 0; offset < 10000 && !found.shiny; offset++) {
      if (roll(save, laid + offset, 2) >= SPIKY_RATE) continue;
      const r = roll(save, laid + offset, 0);
      found.normal ??= offset;
      if (r < SHINY_BERRY_RATE) found[r < SHINY_RATE ? 'shiny' : 'berry'] ??= offset;
    }
    return found;
  }

  function predictAll(save, laying) {
    const layers = getLayers(save, laying, readPenNames());
    const laid = getLaid(save);
    const bx = Math.max(0, Math.floor(Number(save?.pension?.bx) || 0));

    const normalHits = [];       // 普通亲代：直接闪的，和差一个闪百或果子的
    const shinyHits = [];        // 闪光亲代：同上
    const list50 = [];

    const maxScan = 3500;
    const pickLayer = k => {
      if (!layers.length) return null;
      const idx = Math.floor(roll(save, k, 1) * layers.length);
      return layers[Math.min(layers.length - 1, Math.max(0, idx))];
    };

    // 双胞胎的第二颗跟着前一颗的亲代
    let twinOf = null;
    // 下的是刺刺耳时不会有双胞胎
    const twins = k => twinChance && !(roll(save, k, 2) < SPIKY_RATE && SPIKY_PARENTS.has(Number(pickLayer(k)?.mon.id))) && window.MegaModel?.roll && window.MegaModel.roll(save, 'two', k, 0) * 100 < twinChance;
    for (let offset = 0; offset < maxScan; offset++) {
      const k = laid + offset, second = twinOf;
      twinOf = second ? null : twins(k) ? pickLayer(k) : null;
      const r = roll(save, k, 0);
      const isN = r < NORMAL_RATE;
      const isNB = !isN && r < NORMAL_BERRY_RATE;
      const isS = r < SHINY_RATE;
      const isSB = !isS && r < SHINY_BERRY_RATE;
      const lackN = lackOf(r, BASE_NORMAL), lackS = lackOf(r, BASE_SHINY);

      const needRecord = offset < 50 ||
        ((r < BASE_NORMAL || lackN) && normalHits.length < 10) ||
        ((r < BASE_SHINY || lackS) && shinyHits.length < 12);

      if (!needRecord) {
        if (offset >= 50 && normalHits.length >= 10 && shinyHits.length >= 12) break;
        continue;
      }

      const layer = second || pickLayer(k);
      const item = { offset, twin: !!second, k, r, isN, isNB, isS, isSB, lackN, lackS, layer, spiky: roll(save, k, 2) < SPIKY_RATE };

      if (offset < 50) list50.push(item);
      if ((r < BASE_NORMAL || lackN) && normalHits.length < 10) normalHits.push(item);
      if ((r < BASE_SHINY || lackS) && shinyHits.length < 12) shinyHits.push(item);
    }

    return { laid, bx, layers, normalHits, shinyHits, list50, spiky: findSpiky(save, laid) };
  }

  /* 这个点数差在哪。pal：至少几阶的异色百变怪（闪百）；berry：要吃果。两个都有是两样都要，
   * either 是二选一。本来就闪或者怎么都不闪的返回 null */
  function lackOf(value, base) {
    const at = rate => RANKS.findIndex(mult => value < rate * mult);
    if (value < base) return null;
    if (at(base) >= 0) return { pal: at(base), either: true };
    if (value < base * 2) return { berry: true };
    return at(base * 2) >= 0 ? { pal: at(base * 2), berry: true } : null;
  }
  const TOP = 6, palName = pal => pal >= TOP ? 'Ⅴ阶闪百＋比克提尼' : (pal ? ROMAN[pal] + '阶' : '') + '闪百';
  // 低一阶的加比克提尼也够
  const palLower = pal => pal >= TOP ? lifter ? '' : '。您还没有比克提尼' : pal ? '，或者' + (pal > 1 ? ROMAN[pal - 1] + ' 阶的' : '没有阶的') + '加比克提尼' : '';
  const lackText = lack => lack.pal === undefined ? '吃果闪' : palName(lack.pal) + (lack.either ? '/吃果' : '＋吃果');
  // 辅助位上现在放着的那只够不够
  const palReady = lack => lack.pal !== undefined && nowMult >= RANKS[lack.pal];
  function lackTag(lack, cls) {
    const tag = el('span', 'segg-tag ' + cls + (lack.pal === undefined ? '' : ' is-pal' + (palReady(lack) ? ' is-ready' : '')), lackText(lack));
    if (lack.pal !== undefined) tag.title = '辅助位要放 ' + (lack.pal >= TOP ? 'Ⅴ 阶异色百变怪和比克提尼' : (ROMAN[lack.pal] ? ROMAN[lack.pal] + ' 阶以上的' : '') + '异色百变怪' + palLower(lack.pal)) + (lack.either ? '。提前吃靛莓果也行' : '。还要提前吃靛莓果') + (palReady(lack) ? '。现在放着的够了' : lack.pal >= TOP ? palLower(lack.pal) : '');
    return tag;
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
      const lack = mode === 'normal' ? it.lackN : it.lackS, isBerry = !!lack;
      const rowCls = mode === 'normal'
        ? (isBerry ? 'segg-row berry-normal' : 'segg-row')
        : (isBerry ? 'segg-row berry-shiny' : 'segg-row shiny-base');
      const row = el('div', rowCls);
      row.title = 'k=' + it.k + ' · ' + formatLayer(it.layer);
      const left = el('span', 'segg-row-left');
      left.append(document.createTextNode('再过'), el('b', '', String(it.offset)), document.createTextNode('颗'));
      const mid = lack ? lackTag(lack, mode === 'normal' ? 'segg-tag-nb' : 'segg-tag-sb') : el('span', 'segg-tag ' + (mode === 'normal' ? 'segg-tag-n' : 'segg-tag-s'), mode === 'normal' ? '普通亲代' : '闪光');
      row.append(left, ...laysSpiky(it) ? [spikyTag(it), ...lack?.pal === undefined ? [] : [mid]] : [mid]);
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
    const normalMerged = data.normalHits;
    const col1 = el('div', 'segg-col');
    col1.append(
      el('div', 'segg-pill segg-pill-normal', '普通亲代'),
      buildMergedRows(normalMerged, 'normal')
    );

    // 第 2 栏：闪光亲代（闪光 + 吃果闪 按颗数混排）
    const shinyMerged = data.shinyHits;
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
      const base = it.r < BASE_NORMAL ? ' hit-normal' : it.lackN ? ' hit-normal-berry' : it.r < BASE_SHINY ? ' hit-shiny' : it.lackS ? ' hit-shiny-berry' : '', cls = base;
      const row = el('div', 'segg-50-row' + cls);
      const left = el('div', 'segg-50-left');
      left.append(
        el('b', '', '第' + (it.offset + 1) + '颗'),
        el('span', 'segg-k', 'k' + it.k)
      );
      if (it.twin) { const mark = el('span', 'segg-twin', '双胞胎'); mark.title = '和前一颗一起下、一起孵，同一个亲代，各占一个编号'; left.append(mark); }
      const tags = el('div', 'segg-50-tags');
      if (it.r < BASE_NORMAL) tags.append(el('span', 'segg-tag segg-tag-n', '普亲闪'));
      else if (it.lackN) { const tag = lackTag(it.lackN, 'segg-tag-nb'); tag.textContent = '普亲' + tag.textContent; tags.append(tag); }
      if (laysSpiky(it)) tags.append(spikyTag(it));
      if (it.r < BASE_SHINY) { if (!laysSpiky(it)) tags.append(el('span', 'segg-tag segg-tag-s', '闪亲')); }
      else if (it.lackS && !(laysSpiky(it) && it.lackS.pal === undefined)) tags.append(lackTag(it.lackS, 'segg-tag-sb'));
      if (it.spiky && !laysSpiky(it)) tags.append(spikyTag(it));
      if (it.r >= BASE_SHINY && !it.lackS && !it.spiky) tags.append(el('span', 'segg-tag-miss', '普通'));
      row.append(left, tags);
      listWrap.append(row);
    }
    col3.append(listWrap);

    // 第 4 栏：总结与连闪提醒（紧凑零滚动）
    const col4 = el('div', 'segg-col segg-col-summary');
    col4.append(el('div', 'segg-pill segg-pill-summary', '总结提醒'));

    const nextNormalAny = normalMerged[0] || null;
    const nextShinyAny = shinyMerged[0] || null;

    // 差什么、现在够不够
    const need = (lack, offset) => {
      if (!lack) return el('div', 'segg-card-line', '无需吃果');
      const fed = data.bx > offset, ok = lack.either ? fed || palReady(lack) : (!lack.berry || fed) && (lack.pal === undefined || palReady(lack));
      return el('div', 'segg-card-line segg-hl-red', '提醒：' + (lack.pal === undefined ? '必须吃果' : lack.either ? '必须 ' + palName(lack.pal) + '，或吃果' : '必须 ' + palName(lack.pal) + '，还要吃果') + (ok ? '（已满足）' : lack.pal >= TOP && !lifter ? '（您还没有比克提尼）' : lack.pal > 0 && lack.pal < TOP && lifter ? '（低一阶＋比克提尼也行）' : ''));
    };
    // 闪光亲代总结卡
    if (nextShinyAny) {
      const card = el('div', 'segg-card' + (nextShinyAny.lackS ? ' segg-card-gold' : ''));
      card.title = 'k=' + nextShinyAny.k + ' · ' + formatLayer(nextShinyAny.layer);
      card.append(el('div', 'segg-card-title', '✨ 闪光亲代'));
      card.append(aheadLine(nextShinyAny.offset, '闪光'));
      card.append(need(nextShinyAny.lackS, nextShinyAny.offset));
      col4.append(card);
    }

    // 普通亲代总结卡
    if (nextNormalAny) {
      const card = el('div', 'segg-card' + (nextNormalAny.lackN ? ' segg-card-berry' : ''));
      card.title = 'k=' + nextNormalAny.k + ' · ' + formatLayer(nextNormalAny.layer);
      card.append(el('div', 'segg-card-title', '🥚 普通亲代'));
      card.append(aheadLine(nextNormalAny.offset, '闪光', 'segg-hl-purple'));
      card.append(need(nextNormalAny.lackN, nextNormalAny.offset));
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
      for (const card of document.querySelectorAll('#pen-res .pen-guest')) {
        card.classList.remove('segg-next-parent', 'segg-next-parent-shiny', 'segg-next-parent-berry');
        card.querySelector('.segg-parent-badge')?.remove();
      }
      for (const card of document.querySelectorAll('#pen-eggs .pen-nest')) {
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
      for (const card of document.querySelectorAll('#pen-res .pen-guest[data-uid]')) {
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
        const shiny = isIncubatorEggShiny(save, egg), spiky = Number(egg.id) === SPIKY_ID;
        if (shiny || spiky) eggMarks.set(String(egg.uid), { shiny, text: spiky ? (shiny ? '✨ 闪刺' : '⚡ 普刺') : '✨ 闪蛋' });
      }
      for (const card of document.querySelectorAll('#pen-eggs .pen-nest[data-egg]')) {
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
    if (!enabled) {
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
    const eggsSig = (save?.pension?.eggs || []).map(e => e ? (e.uid + ':' + (e.k ?? '') + ':' + (e.sp ?? '') + ':' + (e.bx ?? '') + ':' + (e.so ?? '')) : '').join(',');
    const colsSig = [colPrefs.c1 !== false, colPrefs.c2 !== false, colPrefs.c3 !== false, colPrefs.c4 !== false].map(Number).join('');
    const stamp = [save.trainer.since, save.trainer.id, laid, bx, monsSig, [...laying], NORMAL_RATE, RANKS.length, twinChance, eggsSig, colsSig].join('|');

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

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes[COLS_KEY]) applyCols(changes[COLS_KEY].newValue);
    if (changes[STORAGE_KEY]) applyEnabled(changes[STORAGE_KEY].newValue);
  });

  chrome.storage.local.get([STORAGE_KEY, COLS_KEY, DOCK_KEY]).then(data => {
    // 以前收进面板里看的，现在直接看蛋屋；游戏页面上照旧不标
    if (data?.[DOCK_KEY]) { void chrome.storage.local.set({ [STORAGE_KEY]: false }); void chrome.storage.local.remove(DOCK_KEY); return; }
    applyCols(data?.[COLS_KEY]);
    applyEnabled(data?.[STORAGE_KEY]);
  }, () => {});
})();
