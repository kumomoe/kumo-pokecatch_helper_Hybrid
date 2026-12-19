/* v10 auto-switch action layer.
 *
 * Prediction/sequence/capture come from the new read-only core. This file only
 * performs the requested actions: choose chapter, restart at the computed K,
 * then verify the landing against adv.nodes. It never walks, catches, feeds or
 * writes the game save.
 */
(() => {
  'use strict';
  if (globalThis.PCTAuto) return;

  let observedWildN = null;
  let observedAt = 0;
  let battleIntervalMs = 1000;
  let navigationMs = 3500;

  function observeBattleInterval(wildN, now) {
    if (!Number.isSafeInteger(wildN)) return;
    if (observedWildN !== null && wildN > observedWildN) {
      battleIntervalMs = Math.max(75, (now - observedAt) / (wildN - observedWildN));
    }
    if (wildN !== observedWildN) {
      observedWildN = wildN;
      observedAt = now;
    }
  }

  function preparationLead() {
    return Math.max(4, Math.ceil((navigationMs + 1500) / battleIntervalMs));
  }
  const STORAGE_KEY = 'pctCustomRoadV1';
  /* 入口公式版本：2 = entryK=(K+2)-restart。10.4.19 实测 (K+3) 进晚一场，回调；
     存档按 entryFormula 版本迁移：记为 3 的，未进入/未锚定的入口回调 1 场。 */
  const ENTRY_FORMULA = 2;

  /* 实测定标：指定目标 K 的入口直接使用固定偏移，不做对错校正。
   * entryOffset 是相对 K - restart 的偏移：-1 / 0 / +1 / +2。 */
  function forcedEntryFor(K, restart) {
    const c = globalThis.PCT_ENTRY_TEST;
    if (!c || !c.enabled || Number(c.K) !== Number(K)) return null;
    const off = Number(c.entryOffset);
    return Number.isFinite(off) ? Number(K) - Number(restart) + off : null;
  }
  function entryTestLog(msg) {
    dlog(msg);
  }
  /* 选定闪位的目标草丛信息：节点号、草丛序号、街道/地段、闪点。 */
  function targetInfo(t) {
    const areas = Array.isArray(t && t.areas) ? t.areas.filter(Boolean).join('+') : '';
    const shineK = Number.isFinite(Number(t && t.K)) ? Number(t.K) : '?';
    return `闪点K=${shineK} · 基准K=${t.K} · 章=${t.chapter || ('第' + (Number(t.chId) + 1) + '章')} · 街道=${t.routeName || t.areaName || '?'} · 地段=${areas || t.areaName || '?'} · 目标草丛=第${t.restart}丛（整章） · 路线内第${t.slot}丛 · 目标节点=${t.restart} · 闪点=${t.spot || '?'}`;
  }
  let auto = true;
  let account = null;
  let restored = false;
  let preparingTeam = false;
  let track = null;
  let note = '';
  let busy = false;
  let armedFor = null;   // { entryK, ch } 观察器已武装的目标
  let lastMegaClickAt = 0;
  let megaClickCount = 0;
  let queue = [];                       // 接力队列：{...plan, addedAt}
  let relayOn = false;                  // 完成后自动接力
  let feedCfg = { on: true, items: {}, starfKeep: true, hintFeed: true }; // 自动吃果子
  let feedNote = '未开启';              // 最近一次喂食判断/结果，面板显示
  let chainAt = 0;                      // 接力节流
  let chainNoteText = '';               // 接力状态说明（面板显示）
  /* 快速刷：在用户指定的徽章章节里反复重开，只打连续草丛（商店/问号也打），
     商店/精灵中心/问号通过，训练家/道馆等非草丛节点重开本章；剩余切换场次少于 50 时自动交给追踪。 */
  let fastCfg = { on: false, ch: null };
  const fastRun = { active: false, entering: false, nextAt: 0, restarts: 0, node: null, type: '', note: '' };
  let probeOn = false, probeNote = '未开启', probeSig = '';
  let poolLogSig = '';

  /* ---------- 切换链路调试日志（环形缓冲，面板一键复制） ---------- */
  const DBG_MAX = 400;
  const dbg = [];
  function dlog(msg) {
    try {
      const t = new Date();
      const p = n => String(n).padStart(2, '0');
      dbg.push(`[${p(t.getHours())}:${p(t.getMinutes())}:${p(t.getSeconds())}.${String(t.getMilliseconds()).padStart(3, '0')}] ${msg}`);
      if (dbg.length > DBG_MAX) dbg.splice(0, dbg.length - DBG_MAX);
      /* 同一条链跑日志也丢给 console，这样 logfile.js 会把它写进 txt 文件。 */
      try { console.log('[PCT] ' + msg); } catch (e2) { /* ignore */ }
    } catch (e) { /* 日志永不影响主流程 */ }
  }
  function debugLog() {
    const out = [];
    try {
      const l = PCTLive.live();
      let v = '?';
      try { v = (chrome.runtime && chrome.runtime.getManifest && chrome.runtime.getManifest().version) || '?'; } catch (e) { /* ignore */ }
      out.push(`[环境] 助手 v${v} · 游戏 ${((PCTLive.version && PCTLive.version()) || '?')} · wildN=${l && l.wildN} · 章=${l && l.chapter}`);
    } catch (e) { out.push('[环境] 读取失败：' + (e && e.message || e)); }
    const t = publicTrack();
    out.push('[追踪] ' + (t
      ? `${t.name} · 第${t.chId + 1}章 闪点K=${Number(t.K)} entryK=${t.entryK} need=${t.need} prep=${t.prepStage} restarted=${t.restarted} done=${t.done} · ${note || ''}`
      : '（无）'));
    out.push(`[队列] ${queue.length} 个${queue.length ? '：' + queue.map(x => (x.name || x.id) + '@k' + x.K).join('、') : ''} · 接力${relayOn ? '开' : '关'} · 吃果${feedCfg.on ? '开' : '关'}`);
    out.push(`[吃果] ${feedCfg.on ? '开' : '关'} · 勾选=${Object.keys(feedCfg.items || {}).join('、') || '无'} · ${feedNote}`);
    const fs = fastState();
    out.push(`[快速刷] ${fs.on ? '开' : '关'} · 章节=${fs.ch == null ? '?' : fs.ch + 1} · 状态=${fs.status} · 节点=${fs.node == null ? '?' : fs.node} · 类型=${fs.nodeType || '?'} · 重开=${fs.restarts}`);
    out.push(`[事件] 以下 ${dbg.length} 条按时间排序（新在下）`);
    return out.concat(dbg);
  }

  /* ---------- 状态 / 队列 / 兼容性 / 读取错误的统一日志 ----------
   * note 就是面板上的当前状态文案；队列和追踪一变也在这里落一行。
   * 这样日志文件里能看到完整时间线：何时入队/出队/改追、何时报错。 */
  let lastStateSig = '', lastQueueSig = '', lastCompatSig = '', lastErrSig = '';
  function logStateChanges() {
    try {
      if (note && note !== lastStateSig) {
        lastStateSig = note;
        dlog('状态 ' + note + (track
          ? ` · 追踪=${track.name} K=${track.K} 入口=${track.entryK}${track.restarted ? ' 已进' : ''}${track.done ? (track.failed ? ' 失败' : ' 完成') : ''}`
          : ''));
      }
    } catch (e) { /* ignore */ }
    try {
      const sig = (track ? `T${track.K}@${track.entryK}` : '-') + '|' + queue.map(p => `${p.K}/${p.ch}/${p.entryK}`).join(',');
      if (sig !== lastQueueSig) {
        lastQueueSig = sig;
        dlog('队列 ' + (queue.length ? queue.map(p => `${p.name}K=${p.K}(入口${p.entryK})`).join(' → ') : '空')
          + (track ? ` · 正在追 ${track.name} K=${track.K}` : ' · 无追踪'));
      }
    } catch (e) { /* ignore */ }
    try {
      const c = PCTLive.compat && PCTLive.compat();
      const sig = c ? `${c.level}|${c.message || ''}` : 'none';
      if (sig !== lastCompatSig) {
        lastCompatSig = sig;
        if (c && c.level !== 'ok') dlog(`兼容性 ${c.level}：${c.message}`);
        else if (c) dlog('兼容性 ok：游戏与数据表对齐');
      }
    } catch (e) { /* ignore */ }
    try {
      const err = PCTLive.lastError && PCTLive.lastError();
      const sig = String(err || '');
      if (sig !== lastErrSig) {
        lastErrSig = sig;
        if (sig) dlog('读取错误：' + sig);
      }
    } catch (e) { /* ignore */ }
  }

  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const textOf = el => String((el && (el.innerText || el.textContent)) || '').replace(/\s+/g, ' ').trim();
  const visible = el => {
    try {
      if (!el || el.disabled) return false;
      if (el.getAttribute && el.getAttribute('aria-disabled') === 'true') return false;
      const r = el.getBoundingClientRect ? el.getBoundingClientRect() : null;
      return r ? (r.width > 0 && r.height > 0) : el.offsetParent != null;
    } catch (e) { return false; }
  };
  async function waitFor(fn, ms) {
    const end = Date.now() + (ms || 600);
    for (;;) {
      const v = fn();
      if (v) return v;
      if (Date.now() >= end) return null;
      await sleep(40);
    }
  }

  /* The game's Mega raid panel replaces the normal chapter detail with a
   * "超级团体战 / 章节" pair. Use text + local sibling lookup, not a fixed XPath. */
  function findMegaChapterButton() {
    const SEL = 'button, [role="button"], .btn, a';
    try {
      const all = Array.from(document.querySelectorAll(SEL)).filter(visible);
      const isChapter = b => /^(章节|chapitre|chapter)$/i.test(textOf(b));
      for (const b of all) {
        if (!/(超级团体战|超级团体|méga|mega)/i.test(textOf(b))) continue;
        let p = b.parentElement;
        for (let d = 0; p && d < 4; d++, p = p.parentElement) {
          const c = Array.from(p.querySelectorAll(SEL)).find(x => visible(x) && isChapter(x));
          if (c) return c;
        }
      }
      for (const b of all) {
        if (!isChapter(b)) continue;
        let p = b.parentElement;
        for (let d = 0; p && d < 5; d++, p = p.parentElement) {
          const t = textOf(p);
          if (t.length <= 1600 && /(超级团体战|超级团体|méga|mega)/i.test(t)) return b;
        }
      }
    } catch (e) { /* ignore */ }
    return null;
  }
  function clearMegaBoss() {
    const b = findMegaChapterButton();
    if (!b) { megaClickCount = 0; return false; }
    const now = Date.now();
    if (now - lastMegaClickAt < 1200) return true;
    if (megaClickCount >= 3) return false;
    lastMegaClickAt = now;
    megaClickCount++;
    try { clickRoadControl(b); note = '检测到超级团体战 Boss，已点「章节」'; return true; }
    catch (e) { return false; }
  }

  function modalGuard() {
    const m = document.querySelector('#modal-root.open');
    if (!m) return { ok: true, modal: false };
    const t = textOf(m).toLowerCase();
    const restart = /recommencer|restart|重新开始|relancer/.test(t);
    const event = /méga|mega|événement|event|quête|mission|raid|spécial|distorsion/.test(t);
    if (event && !restart) return { ok: false, modal: true, event: true };
    return { ok: true, modal: true, event: false };
  }
  function detailChapterId() {
    const el = document.querySelector('.pg-info [data-restart], .pg-info [data-ch], .pg-info .mp-go[data-ch]');
    const pick = e => {
      if (!e) return null;
      const n = Number(e.getAttribute('data-restart') || e.getAttribute('data-ch'));
      return Number.isFinite(n) ? n : null;
    };
    const direct = pick(el);
    if (direct != null) return direct;
    /* 地图页重绘后 .pg-info 可能还没刷新：用选中的章节行兑底。 */
    return pick(document.querySelector('#screen-map .mp-row.sel[data-ch]') ||
      document.querySelector('.mp-row.sel[data-ch]'));
  }
  function clickRoadControl(button) {
    if (!globalThis.SpiderRoadEnabled?.() || globalThis.SpiderLoopActive?.() || account !== PCTLive.live()?.account) {
      throw new Error('路闪自动操作已暂停');
    }
    button.click();
  }

  async function selectChapterOnMap(chId) {
    clearMegaBoss();
    const mapTab = document.querySelector('#side [data-screen="map"]');
    if (mapTab && !document.querySelector('#screen-map.active')) {
      clickRoadControl(mapTab);
      await waitFor(() => document.querySelector('#screen-map.active'), 800);
    }
    dlog(`备图: 地图页${document.querySelector('#screen-map.active') ? '已打开' : '未打开'}`);
    let row = await waitFor(() => document.querySelector(`.mp-row[data-ch="${chId}"]`), 500);
    if (!row) {
      const chs = (globalThis.PC_CATCH && PC_CATCH.ch) || [];
      const rgKey = (chs[chId] && chs[chId].g) || (globalThis.PCSP && PCSP.D && PCSP.D.chapters[chId] && PCSP.D.chapters[chId].region) || 'kanto';
      const rg = document.querySelector(`.rg[data-rg="${rgKey}"]`);
      dlog(`备图: 首次未找到章节行，点地区卡 ${rgKey} ${rg ? '成功' : '也失败'}`);
      if (rg) { clickRoadControl(rg); row = await waitFor(() => document.querySelector(`.mp-row[data-ch="${chId}"]`), 700); }
    }
    if (!row) { dlog(`备图失败: 第${chId + 1}章的章节行找不到`); return false; }
    if (!row.classList.contains('sel')) {
      clickRoadControl(row);
      await waitFor(() => document.querySelector('.pg-info .mp-go'), 600);
    }
    if (clearMegaBoss()) await waitFor(() => document.querySelector('.pg-info .mp-go'), 600);
    await sleep(90);
    const det = detailChapterId();
    dlog(`备图: 详情页章节=${det == null ? '未读到' : det + 1} · 目标=${chId + 1}`);
    if (det != null && det !== Number(chId)) { note = `详情页是第 ${det + 1} 章，不是目标第 ${chId + 1} 章`; dlog(`备图中止: ${note}`); return false; }
    dlog('备图: 完成');
    return true;
  }

  function findRestartButton(chId, chapterNow) {
    const same = Number(chapterNow) === Number(chId);
    const restart = (() => {
      let b = document.querySelector(`.mp-restart[data-restart="${chId}"]`);
      if (!b) b = Array.from(document.querySelectorAll('button, .btn')).find(x =>
        visible(x) && (textOf(x).includes('重新开始') || textOf(x).includes('Recommencer')));
      return b;
    })();
    const go = document.querySelector('.pg-info .mp-go:not([disabled])');
    /* 目标章节的 mp-restart 是强身份按钮，优先于缓存的 live.chapter。
     * 选图后缓存可能仍是旧章节；目标章节页面上通常只有 mp-restart，
     * 这时再去找 mp-go 就会误报“找不到重新开始”。 */
    if (restart && visible(restart)) { dlog(`按钮: 命中 mp-restart[data-restart=${chId}]`); return restart; }
    if (same) { const okg = !!(go && buttonChapterOk(go, chId)); dlog(okg ? '按钮: 命中 mp-go（章节匹配）' : `按钮: mp-go 章节不符或禁用（缓存ch=${chapterNow}）`); return okg ? go : null; }
    const alt = go || (restart && visible(restart) ? restart : null);
    dlog(alt
      ? (alt === go
        ? `按钮: 缓存章节(${chapterNow})≠目标(${chId})，本页没有重开按钮，退回 mp-go（前往不会把节点归零）`
        : `按钮: 缓存章节(${chapterNow})≠目标(${chId})，退回文本重开按钮`)
      : '按钮: 页面上没有任何可用按钮');
    return alt;
  }
  function currentChapter(live) {
    const save = PCTLive.save && PCTLive.save();
    const fromSave = save && save.adv ? Number(save.adv.chapter) : NaN;
    if (Number.isFinite(fromSave)) return fromSave;
    const fromLive = live && live.chapter;
    return Number.isFinite(Number(fromLive)) ? Number(fromLive) : null;
  }

  /* 快速刷的可选章节：只列已解锁、至少有一条野生路线的章节；
     按整章野生草丛数从多到少排，默认选草丛最多的那章。 */
  function fastOptions() {
    const D = globalThis.PCSP && PCSP.D;
    if (!D || !Array.isArray(D.chapters) || !Array.isArray(D.routes)) return [];
    const save = PCTLive.save && PCTLive.save();
    const unlocked = Number(save && save.adv && save.adv.unlocked);
    const cap = Number.isFinite(unlocked) ? unlocked : Number(save && save.adv && save.adv.chapter);
    if (!Number.isFinite(cap)) return [];
    const out = [];
    D.chapters.forEach((ch, i) => {
      if (!ch) return;
      if (i > cap) return;
      let wild = 0;
      for (const step of (ch.steps || [])) {
        if (typeof step.route !== 'number') continue;
        const r = D.routes[step.route];
        wild += Number(r && r.wild) || 0;
      }
      if (!wild) return;
      const reg = Array.isArray(D.regions) ? D.regions.find(x => x.key === ch.region) : null;
      out.push({
        ch: i,
        name: ch.name || ('第 ' + (i + 1) + ' 章'),
        region: (reg && reg.name) || '',
        wild,
        label: `第 ${i + 1} 章 · ${reg && reg.name ? reg.name + ' · ' : ''}${ch.name || '未命名'} · ${wild} 草丛`
      });
    });
    /* 列表按章节顺序排（不按草丛多少）；草丛数只作为提示文字。 */
    out.sort((a, b) => (a.ch - b.ch));
    return out;
  }
  function fastChapter() {
    const opts = fastOptions();
    const want = fastCfg.ch == null ? NaN : Number(fastCfg.ch);
    const hit = opts.find(x => x.ch === want);
    if (hit) return hit.ch;
    /* 没选过时仍默认“草丛最多”的那一章（列表本身按章节顺序展示）。 */
    const best = opts.slice().sort((a, b) => (b.wild - a.wild) || (a.ch - b.ch))[0];
    return best ? best.ch : null;
  }
  function fastState() {
    const opts = fastOptions();
    const ch = fastChapter();
    const live = PCTLive.live && PCTLive.live();
    const remaining = track && live && Number.isFinite(Number(live.wildN))
      ? Number(track.entryK) - Number(live.wildN) : null;
    const opt = opts.find(x => x.ch === ch);
    let status;
    if (!fastCfg.on) status = '未开启';
    else if (!track || track.done) status = '等待追踪开始';
    else if (track.restarted) status = '追踪已进入，快速刷暂停';
    else if (remaining != null && remaining <= 50) status = `剩余 ${remaining} 场，已停止快速刷，交给追踪`;
    else if (fastRun.active) status = fastRun.note || '快速刷中';
    else status = '准备快速刷';
    return {
      on: !!fastCfg.on,
      ch,
      chapter: opt ? opt.label : '',
      status,
      active: !!fastRun.active,
      remaining,
      node: fastRun.node,
      nodeType: fastRun.type,
      restarts: fastRun.restarts,
      options: opts
    };
  }
  function nodeSummary(node, idx) {
    if (!node || typeof node !== 'object') return { index: idx, type: '', kind: '', name: '', keys: [] };
    return {
      index: idx,
      type: node.type == null ? '' : String(node.type),
      kind: node.kind == null ? '' : String(node.kind),
      name: String(node.name || node.label || ''),
      bg: String(node.bg || ''),
      town: !!node.town,
      shop: !!node.shop,
      shopOpen: !!node.shopOpen,
      store: !!node.store,
      special: !!node.special,
      keys: Object.keys(node).slice(0, 24)
    };
  }
  /* 只读节点诊断：不重开、不点节点，只把当前 type/kind 和前后节点写入日志。 */
  function nodeProbe(log = true) {
    const save = (PCTLive.save && PCTLive.save()) || (PCTLive.data && PCTLive.data.save);
    const adv = save && save.adv;
    if (!adv) { probeNote = '读不到冒险存档'; return { ok: false, text: probeNote }; }
    const nodes = Array.isArray(adv.nodes) ? adv.nodes : [];
    const idx = Number(adv.node);
    const current = nodes[idx];
    const around = [];
    for (let i = Math.max(0, idx - 1); i <= Math.min(nodes.length - 1, idx + 2); i++) around.push(nodeSummary(nodes[i], i));
    const summary = nodeSummary(current, idx);
    const sig = [adv.chapter, idx, summary.type, summary.kind, summary.name, summary.town, summary.shop].join('|');
    const text = `第 ${Number(adv.chapter) + 1} 章 · 节点 ${idx + 1}/${nodes.length} · type=${summary.type || '∅'} · kind=${summary.kind || '∅'} · name=${summary.name || '∅'}`;
    probeNote = text;
    if (log) {
      dlog('节点诊断 ' + text);
      try { console.log('[PCT-NODE]', { chapter: adv.chapter, index: idx, total: nodes.length, current: summary, around }); } catch (e) { /* ignore */ }
    }
    return { ok: true, text, sig, current: summary, around };
  }
  function probeTick() {
    if (!probeOn) return;
    const r = nodeProbe(false);
    if (r.ok && r.sig !== probeSig) {
      probeSig = r.sig;
      nodeProbe(true);
    }
  }
  function setProbe(value) {
    probeOn = !!value;
    probeSig = '';
    if (!probeOn) probeNote = '未开启';
    const r = probeOn ? nodeProbe(true) : null;
    if (r && r.ok) probeSig = r.sig;
    return { ok: true, text: r && r.ok ? r.text : (probeOn ? '节点诊断已开启' : '节点诊断已关闭') };
  }
  /* 按钮：抓取当前章节所有节点的原始字段（不过滤白名单，含助手不认识的临时节点）。只读。 */
  async function dumpNodes() {
    let r = null;
    try { r = PCTLive.nodesDump ? await PCTLive.nodesDump() : null; } catch (e) { r = { ok: false, text: e.message }; }
    if (!r || r.ok === false || !r.data) {
      const t = '读取原始节点失败：' + ((r && r.text) || '页面桥未就绪，请刷新游戏页');
      dlog('节点抓取 ' + t);
      return { ok: false, text: t };
    }
    const d = r.data;
    const nodes = Array.isArray(d.nodes) ? d.nodes : [];
    const fmt = (v) => {
      if (v == null) return '∅';
      if (typeof v === 'object') { try { const s = JSON.stringify(v); return s.length > 100 ? s.slice(0, 100) + '…' : s; } catch (e) { return '[object]'; } }
      return String(v);
    };
    const hist = {};
    const lines = nodes.map((n) => {
      const t = n && n.type != null ? String(n.type) : '∅';
      hist[t] = (hist[t] || 0) + 1;
      const keys = Object.keys(n || {}).filter((k) => k !== 'i').map((k) => `${k}=${fmt(n[k])}`).join(' ');
      const mark = Number(n && n.i) === Number(d.node) ? '★' : '·';
      return `${mark}#${Number(n && n.i) + 1} ${keys}`;
    });
    const extra = d.steps != null && Number(d.steps) !== nodes.length ? '（章节步数与节点数不一致：地图多出了节点）' : '';
    const head = `第 ${Number(d.chapter) + 1} 章 · 当前节点 #${Number(d.node) + 1}/${nodes.length}` +
      (d.steps != null ? ` · 章节步数=${d.steps}${extra}` : '') + ` · wildN=${d.wildN}`;
    const types = Object.keys(hist).map((k) => `${k}×${hist[k]}`).join('、') || '无';
    const full = ['[PCT-RAWNODE] ' + head, '类型分布 ' + types, ...lines].join('\n');
    dlog('节点抓取 ' + head);
    dlog('节点类型分布 ' + types);
    lines.forEach((l) => dlog('  ' + l));
    /* 完整文本一次性打出来（可折叠，但内容齐全），同时保留结构化对象。 */
    try { console.log(full); } catch (e) { /* ignore */ }
    try { console.log('[PCT-RAWNODE-DATA]', d); } catch (e) { /* ignore */ }
    return { ok: true, text: `${head} · 类型 ${types}`, full, data: d };
  }
  function poolProbe() {
    if (!track || track.done) return { ok: false, text: '当前没有追踪目标' };
    if (track.entryBase == null) return { ok: false, text: '还没有进入目标章节，暂时没有目标池' };
    const save = PCTLive.save && PCTLive.save();
    const res = checkAlignment(save, track, false);
    if (!res || (res.state !== 'ok' && res.state !== 'misaligned')) {
      return { ok: false, text: '当前没有可打印的目标草丛（' + (res && res.state || '未知') + '）' };
    }
    const target = logTargetPools(save, track, res, true);
    if (target) {
      probeNote = `目标池第 ${res.off + 1} 片 · ${target.targetHit ? '目标命中' : '目标未命中'}`;
      return { ok: true, text: `已打印目标池：第 ${res.off + 1} 片 · 目标${target.targetHit ? '命中' : '未命中'} · ${target.ids.join(',') || '空'}` };
    }
    return { ok: false, text: '目标草丛超出当前时间线' };
  }
  function setFast(input) {
    const p = input && typeof input === 'object' ? input : {};
    if (Object.prototype.hasOwnProperty.call(p, 'on')) fastCfg.on = !!p.on;
    if (p.ch != null) {
      const n = Number(p.ch);
      if (!Number.isFinite(n)) return { ok: false, text: '章节参数无效' };
      const opts = fastOptions();
      if (opts.length && !opts.some(x => x.ch === n)) return { ok: false, text: '这个章节未解锁或没有野生草丛' };
      fastCfg.ch = n;
    }
    if (!fastCfg.on) {
      fastRun.active = false;
      fastRun.entering = false;
      fastRun.note = '未开启';
    } else if (!fastOptions().length) {
      fastRun.note = '没有已解锁的野生章节';
    }
    persist();
    return { ok: true, text: fastCfg.on ? '快速刷已开启' : '快速刷已关闭' };
  }

  /* 节点类型：野生草丛、商店/精灵中心/问号通过；训练家/道馆等重开。 */
  function fastNodeKind(node) {
    if (!node || typeof node !== 'object') return 'wait';
    const t = String(node.type != null ? node.type : (node.kind != null ? node.kind : '')).trim().toLowerCase();
    if (t === 'wild') return node.special ? 'stop' : 'grass';
    /* 实机数据：城镇/商店/精灵中心节点是 type:"heal"（name 可能是 Jadielle，bg:"town"），
     * 没有 kind 字段。它们应正常通过，不能当精灵家重开。 */
    if (t === 'heal') return 'pass';
    /* 商店/礼物、问号（find/item）、解锁等非战斗节点都照常通过。
     * 游戏不同版本把商店写成 shop/store/mart/market 等，节点类型也可能放在 kind。 */
    if (/(shop|store|mart|market|merchant|boutique|question|unknown|item|find|gift|trade|egg|unlock)/.test(t)) return 'pass';
    const label = String(node.name || node.label || '').toLowerCase();
    if (/(shop|store|mart|market|boutique|商店|超市|市场)/.test(label)) return 'pass';
    if (node.shop || node.store || node.shopOpen || node.boutique) return 'pass';
    if (!t && (node.species || node.areas || node.spawns || node.pool)) return 'grass';
    if (!t) return 'wait';
    return 'stop';
  }

  /* 返回 true 表示本次 tick 由快速刷接管，不再走追踪的预切换。 */
  async function fastGrindTick(live) {
    if (!fastCfg.on) return false;
    if (!track || track.done) { fastRun.active = false; fastRun.note = '等待追踪开始'; return false; }
    if (track.restarted || track.test || track.forcedEntry) {
      fastRun.active = false;
      fastRun.note = track.restarted ? '追踪已进入，快速刷暂停' : '测试/定标模式不快速刷';
      return false;
    }
    const need = Number(track.entryK) - Number(live && live.wildN);
    if (!Number.isFinite(need) || need <= 50) {
      fastRun.active = false;
      fastRun.note = Number.isFinite(need) ? `剩余 ${need} 场，交给追踪` : '等待实时数据';
      return false;
    }
    /* 环境变化时先让正式追踪重算闪位，避免用旧方案盲目刷。 */
    if (!track.test && weatherWindow() && envChanged(track)) return false;
    const opts = fastOptions();
    if (!opts.length) { fastRun.note = '没有已解锁的野生章节'; return true; }
    const ch = fastChapter();
    const save = PCTLive.save && PCTLive.save();
    const adv = save && save.adv;
    if (!adv) { fastRun.note = '读不到冒险存档'; return true; }
    fastRun.active = true;
    const now = Date.now();
    const inChapter = Number(adv.chapter) === Number(ch);

    if (!inChapter) {
      if (now < fastRun.nextAt) return true;
      fastRun.entering = true;
      fastRun.note = `进入第 ${ch + 1} 章开始快速刷`;
      const ok = await clickRestart(ch);
      fastRun.entering = false;
      fastRun.nextAt = Date.now() + 2200;
      if (ok) fastRun.restarts++;
      fastRun.note = ok ? `第 ${ch + 1} 章快速刷中` : '进入章节失败，稍后重试';
      return true;
    }

    const nodes = Array.isArray(adv.nodes) ? adv.nodes : [];
    if (!nodes.length) { fastRun.note = `第 ${ch + 1} 章 · 等待章节节点`; return true; }
    const idx = Number(adv.node);
    /* 本章走完（node 越过末尾）也重开，形成“打完重进”的循环。 */
    if (!Number.isFinite(idx) || idx >= nodes.length) {
      if (now < fastRun.nextAt) return true;
      fastRun.note = `第 ${ch + 1} 章 · 已走完，重开本章`;
      const ok = await clickRestart(ch);
      fastRun.nextAt = Date.now() + 2200;
      if (ok) {
        fastRun.restarts++;
        fastRun.node = 0;
        fastRun.type = '';
        fastRun.note = `第 ${ch + 1} 章 · 已重开，继续快速刷`;
      } else fastRun.note = '重开本章失败，稍后重试';
      return true;
    }
    const node = nodes[idx];
    fastRun.node = Number.isFinite(idx) ? idx : null;
    fastRun.type = node && (node.type != null || node.kind != null) ? String(node.type != null ? node.type : node.kind).trim() : '';
    const kind = fastNodeKind(node);
    if (kind === 'wait') { fastRun.note = `第 ${ch + 1} 章 · 等待节点数据`; return true; }
    if (kind === 'grass' || kind === 'pass') {
      fastRun.note = `第 ${ch + 1} 章 · 第 ${idx + 1}/${nodes.length} 节点 · ${kind === 'grass' ? '草丛' : (fastRun.type === 'heal' ? '商店/精灵中心' : '商店/问号')} · 剩余 ${need} 场`;
      return true;
    }
    /* 章节开头就是训练家/道馆时不要空转重开，提示换章节。 */
    if (idx === 0) {
      fastRun.active = true;
      fastRun.note = `第 ${ch + 1} 章开头是${fastRun.type || '非草丛'}，请换一个刷图章节`;
      return true;
    }
    if (now < fastRun.nextAt) return true;
    fastRun.note = `第 ${ch + 1} 章 · 遇到${fastRun.type || '非草丛'}，重开本章`;
    const ok = await clickRestart(ch);
    fastRun.nextAt = Date.now() + 2200;
    if (ok) {
      fastRun.restarts++;
      fastRun.node = 0;
      fastRun.type = '';
      fastRun.note = `第 ${ch + 1} 章 · 已重开，继续快速刷`;
    } else {
      fastRun.note = '重开本章失败，稍后重试';
    }
    return true;
  }
  function buttonChapterOk(b, chId) {
    if (!b) return false;
    const v = b.getAttribute('data-restart') || b.getAttribute('data-ch');
    return v == null || Number(v) === Number(chId);
  }

  async function refreshLive() {
    try { await PCTLive.refresh(); } catch (e) { dlog('刷新实时数据失败: ' + (e && e.message || e)); }
    return PCTLive.live();
  }
  async function clickRestart(chId) {
    /* 0 场时不能因为战斗/结算而等待：计数会立刻过冲到 -1。直接尝试进图/重开。 */
    if (!(await selectChapterOnMap(chId))) { if (!note) note = `无法打开第 ${chId + 1} 章的地图详情`; return false; }
    await refreshLive();
    const live = PCTLive.live();
    const b = findRestartButton(chId, currentChapter(live));
    if (!b || b.disabled || !buttonChapterOk(b, chId)) { note = '找不到可用的「重新开始」按钮'; return false; }
    const usedGo = !b.hasAttribute('data-restart') || String(b.className || '').includes('mp-go');
    const fired = await fireButton(b);
    if (!fired) { note = '「重新开始」按钮点击失败'; return false; }
    await settleRestart(chId);
    await refreshLive();
    /* 用「前往」进来时只是进入章节，可能停在旧节点：
       这时本章已经有了重开按钮，再点一次把节点归零，否则入口锚点是错的。 */
    if (usedGo) {
      const sv = PCTLive.save();
      const nodeNow = sv && sv.adv ? Number(sv.adv.node) : NaN;
      if (Number.isFinite(nodeNow) && nodeNow > 0) {
        dlog(`进入后节点未归零（node=${nodeNow}）→ 再点本章重开`);
        const b2 = findRestartButton(chId, Number(sv.adv.chapter));
        if (b2 && !b2.disabled && b2.hasAttribute('data-restart') && buttonChapterOk(b2, chId)) {
          const ok2 = await fireButton(b2);
          if (ok2) { await settleRestart(chId); await refreshLive(); dlog('二次重开完成，节点已归零'); }
          else dlog('二次重开点击失败，按当前落点继续');
        } else {
          dlog('本章没有重开按钮，按「前往」进入的落点继续');
        }
      }
    }
    /* 进图后如果地图上还有占野外计数的特殊节点，直接再重开，直到干净。 */
    await rerollSpecialNodes(chId);
    return true;
  }
  async function firePrepared(chId) {
    const live = PCTLive.live();
    /* 预切换按钮已备好时也立即开火，不因战斗/结算暂停。 */
    clearMegaBoss();
    let b = findRestartButton(chId, currentChapter(live));
    if (!b || b.disabled || !buttonChapterOk(b, chId)) {
      /* 地图页重绘后预切换的按钮会没：重新选一次章节行再找，别直接退回「前往」 */
      dlog('预切换按钮不在，重新选章节行后重试');
      if (await selectChapterOnMap(chId)) {
        await refreshLive();
        b = findRestartButton(chId, currentChapter(PCTLive.live()));
      }
    }
    if (!b || b.disabled || !buttonChapterOk(b, chId)) { note = '预切换按钮已失效'; return false; }
    const fired = await fireButton(b);
    if (!fired) { note = '预切换按钮点击失败'; return false; }
    await settleRestart(chId);
    await refreshLive();
    /* 预切换进图后同样要清掉占野外计数的特殊节点。 */
    await rerollSpecialNodes(chId);
    return true;
  }
  async function fireButton(b) {
    let clicked = false;
    for (let attempt = 0; attempt < 3; attempt++) {
      try { clickRoadControl(b); clicked = true; } catch (e) { return false; }
      const confirm = await waitFor(() => document.querySelector('#modal-root.open button.btn.primary'), 500);
      const guard = modalGuard();
      if (!guard.ok) { note = '事件/超级进化弹窗，已拒点'; return false; }
      if (confirm) { clickRoadControl(confirm); return true; }
      await sleep(120);
    }
    /* v9.2 行为：按钮已经点过，确认框没抓到不等于重开没发生；
     * 交给落地后的节点核对判断，避免已切过去却反复再点重开。 */
    return clicked;
  }
  async function settleRestart(chId) {
    for (let i = 0; i < 20; i++) {
      await sleep(100);
      const scr = document.querySelector('#screen-adventure');
      if (scr && scr.classList.contains('active')) break;
    }
    /* Give the bridge a moment to rebuild adv.nodes; the verifier uses those. */
    await sleep(200);
    for (let i = 0; i < 3; i++) {
      const sv = PCTLive.save();
      if (sv && sv.adv && Number(sv.adv.chapter) === Number(chId) && Number(sv.adv.node) === 0) break;
      try { await PCTLive.refresh(); } catch (e) { /* keep waiting */ }
      await sleep(150);
    }
  }

  function wildIdxOf(nodes) {
    const out = [];
    for (let i = 0; i < (nodes || []).length; i++) if (nodes[i] && nodes[i].type === 'wild') out.push(i);
    return out;
  }
  function idOf(v) {
    if (v == null) return -1;
    if (typeof v === 'object') return Number(v.id ?? v.mon ?? v.sid ?? v.pid ?? -1);
    return Number(v);
  }
  function nodeHas(node, id) {
    if (!node) return false;
    return poolIds(node).includes(Number(id));
  }
  function kindOf(node) {
    if (!node) return null;
    for (const k of ['kind', 'phenom', 'nodeKind', 'type2', 'subtype', 'sub']) {
      if (typeof node[k] === 'string' && ['grass', 'dust', 'shadow', 'ripple'].includes(node[k])) return node[k];
    }
    return null;
  }
  /* 占野外计数的特殊节点：type=wild 且带 phenom（掠过的影子 / 摇晃的草丛 / 沙尘 / 水波）。
     type=item 的特殊节点不占野外计数，不需要重开。 */
  function specialNodes(nodes) {
    const out = [];
    for (let i = 0; i < (nodes || []).length; i++) {
      const k = kindOf(nodes[i]);
      if (k && String((nodes[i] && nodes[i].type) || '') === 'wild') out.push({ idx: i, kind: k, name: String((nodes[i] && nodes[i].name) || ''), type: 'wild' });
    }
    return out;
  }
  /* 所有带 phenom 的节点（仅用于日志：区分哪些不用重开）。 */
  function phenomNodes(nodes) {
    const out = [];
    for (let i = 0; i < (nodes || []).length; i++) {
      const k = kindOf(nodes[i]);
      if (k) out.push({ idx: i, kind: k, name: String((nodes[i] && nodes[i].name) || ''), type: String((nodes[i] && nodes[i].type) || '') });
    }
    return out;
  }
  const REROLL_MAX = 20;
  /* 进图读到占野外计数的特殊节点时：直接重新进入本章（重开）直到地图干净。只重开，不走、不抓。 */
  async function rerollSpecialNodes(chId) {
    for (let tries = 0; tries <= REROLL_MAX; tries++) {
      const sv = PCTLive.save && PCTLive.save();
      const sp = specialNodes(sv && sv.adv && sv.adv.nodes);
      if (!sp.length) {
        if (tries) {
          const rest = phenomNodes(sv && sv.adv && sv.adv.nodes).filter(s => s.type !== 'wild');
          if (rest.length) dlog(`特殊节点重开：第 ${tries} 次后已无占计数的特殊节点（剩下 ${rest.map(s => '#' + (s.idx + 1) + ' ' + s.type + '/' + s.kind).join('、')} 不占计数，不重开）`);
          else dlog(`特殊节点重开：第 ${tries} 次后地图已无特殊节点，继续`);
          note = `特殊节点重开 ${tries} 次后地图已干净`;
        }
        return { ok: true, tries };
      }
      if (tries >= REROLL_MAX) {
        dlog(`特殊节点重开：连续 ${REROLL_MAX} 次仍有特殊节点（${sp.map(s => '#' + (s.idx + 1) + ' ' + s.kind).join('、')}），按当前地图继续`);
        return { ok: false, tries, text: '重开次数用尽' };
      }
      dlog(`特殊节点重开 第 ${tries + 1} 次：${sp.map(s => '#' + (s.idx + 1) + ' ' + s.type + '/' + s.kind + ' ' + s.name).join('、')} 会占野外计数 → 重新进入第 ${Number(chId) + 1} 章`);
      if (!(await selectChapterOnMap(chId))) { dlog('特殊节点重开：地图详情打不开，停止重开'); return { ok: false, tries, text: '地图详情打不开' }; }
      await refreshLive();
      const b = findRestartButton(chId, currentChapter(PCTLive.live()));
      if (!b || b.disabled || !buttonChapterOk(b, chId)) { dlog('特殊节点重开：找不到可用的「重新开始」按钮，停止重开'); return { ok: false, tries, text: '找不到重开按钮' }; }
      const fired = await fireButton(b);
      if (!fired) { dlog('特殊节点重开：点击失败，停止重开'); return { ok: false, tries, text: '点击失败' }; }
      await settleRestart(chId);
      await refreshLive();
    }
    return { ok: false, tries: REROLL_MAX, text: '重开次数用尽' };
  }
  function normArea(v) {
    return String(v == null ? '' : v).trim();
  }
  function poolIds(node) {
    const out = [];
    const add = v => {
      const id = idOf(v);
      if (id >= 0 && !out.includes(id)) out.push(id);
    };
    if (!node || typeof node !== 'object') return out;
    for (const arr of [node.species, node.pool, node.spawns, node.mons]) {
      if (!Array.isArray(arr)) continue;
      for (const v of arr) add(v);
    }
    if (node.pool && !Array.isArray(node.pool) && typeof node.pool === 'object') {
      /* 游戏里的 pool 对象通常是 {物种ID: 权重}；权重不是物种，不能当 ID。 */
      for (const [k, v] of Object.entries(node.pool)) {
        if (/^\d+$/.test(k)) add(k);
        else if (Array.isArray(v)) v.forEach(add);
        else if (v && typeof v === 'object') add(v);
      }
    }
    return out;
  }
  function poolView(node, idx, t) {
    const ids = poolIds(node);
    const want = t && t.id != null ? Number(t.id) : null;
    const wantAreas = t && Array.isArray(t.areas) ? t.areas.map(normArea) : [];
    const haveAreas = node
      ? [].concat(Array.isArray(node.areas) ? node.areas : [], node.area ? [node.area] : []).map(normArea)
      : [];
    return {
      index: idx,
      type: node && node.type != null ? String(node.type) : '',
      kind: node && node.kind != null ? String(node.kind) : '',
      name: node ? String(node.name || node.label || '') : '',
      areas: haveAreas,
      kindNow: kindOf(node),
      buckets: node && node.pool && !Array.isArray(node.pool) ? Object.keys(node.pool).slice(0, 24) : [],
      count: ids.length,
      ids: ids.slice(0, 80),
      /* 节点不带物种时不能当成“没有目标”，只能算“未知”。 */
      targetHit: want == null ? null : (ids.length ? ids.includes(want) : null),
      areaMatch: !wantAreas.length || wantAreas.some(a => haveAreas.some(h => h === a || h.endsWith(':' + a) || a.endsWith(':' + h))),
      kindOk: !t || !t.kind || t.kind === kindOf(node)
    };
  }
  /* 路线表里的池子：存档节点不带 species 时的备用来源。 */
  function catalogPool(t) {
    try {
      const D = globalThis.PCSP && PCSP.D;
      if (!D || !Array.isArray(D.routes) || t == null || t.route == null) return null;
      const r = D.routes[Number(t.route)];
      if (!r) return null;
      const s = (PCTLive.save && PCTLive.save()) || {};
      const day = PCSP.parisDay(Date.now());
      const v = PCSP.currentVariant ? PCSP.currentVariant(r, day) : null;
      const ids = [];
      for (const g of ((v && v.pools) || [])) {
        for (const e of (g.pool || [])) {
          if (e && e.requires && !e.requires.every(k => s.adv && s.adv.gifts && s.adv.gifts[k])) continue;
          const id = idOf(e);
          if (id >= 0 && !ids.includes(id)) ids.push(id);
        }
      }
      return { route: Number(t.route), name: r.label || r.name || '', ids };
    } catch (e) { return null; }
  }
  /* 进入核对：只写日志，不阻拦切换。报告当前追踪目标、落点是否对齐，
     以及落点草丛和它前后两片草丛各自的池子（谁是目标已经标★）。 */
  function monName(id) {
    const n = Number(id);
    try {
      const m = globalThis.PCSP && PCSP.mons && PCSP.mons.get(n);
      if (m && (m.name || m.n)) return `${m.name || m.n}(${n})`;
    } catch (e) { /* ignore */ }
    return '#' + n;
  }
  function logLanding(save, t, res) {
    if (!t || !res) return;
    const ch = Number(t.chId) + 1;
    const kk = Number(t.K) + 1;
    dlog(`进入核对 目标=${t.name}${t.id == null ? '' : '（' + monName(t.id) + '）'} · 第 ${ch} 章 · ${t.routeName || t.areaName || '?'} · 闪点=${kk}（K=${t.K}）· 计划入口=${t.entryK} · 实际锚点=${t.entryBase == null ? '?' : t.entryBase}`);
    const why = {
      nosave: '读不到存档', wrongChapter: '当前不在目标章节', noTimeline: '读不到本章时间线',
      passed: '落点已越过目标', short: '本章野生节点不够'
    }[res.state];
    const off = Number(res.off);
    const hasOff = Number.isFinite(off) && off >= 0;
    const where = hasOff ? `第 ${off + 1} 片草丛（存档节点 #${res.nodeIdx == null ? '?' : res.nodeIdx}）` : '落点未定位';
    dlog(`进入核对 落点=${where} · ${res.state === 'ok' ? '已对齐 ✓' : '未对齐 ✗' + (why ? '（' + why + '）' : '')} · 仅记录，不阻拦`);
    if (Number(t.entryNode) > 0 && hasOff) {
      dlog(`进入核对 入口不是本章开头（node=${t.entryNode}）→ 草丛序号从 entryBase 往后数，不是从第 1 片算`);
    }
    if (res.speciesUnknown || res.areasUnknown) {
      const lack = [res.speciesUnknown ? '物种' : '', res.areasUnknown ? '地皮' : ''].filter(Boolean).join('/');
      dlog(`进入核对 数据不足：落点这一片不带${lack}（只有 type），只能按章节+节点序号核对`);
    }
    const nodes = save && save.adv && Array.isArray(save.adv.nodes) ? save.adv.nodes : [];
    const wild = wildIdxOf(nodes);
    if (!hasOff || off >= wild.length) return;
    const list = p => p
      ? (p.ids.map(id => Number(id) === Number(t.id) ? '★' + monName(id) : monName(id)).join('、') || '空')
      : '无';
    const rows = [
      ['目标片', poolView(nodes[wild[off]], wild[off], t)],
      ['前一片', off > 0 ? poolView(nodes[wild[off - 1]], wild[off - 1], t) : null],
      ['后一片', off + 1 < wild.length ? poolView(nodes[wild[off + 1]], wild[off + 1], t) : null]
    ];
    for (const [label, p] of rows) {
      const head = p ? `${label} #${p.index + 1}(${p.type || '∅'}/${p.kind || '∅'})` : label;
      dlog(`进入核对 ${head}: ${list(p)}`);
    }
    /* 存档节点没带物种时，用路线表补一句，告诉用户这条路线到底有没有目标。 */
    const noPool = rows.every(([, p]) => !p || !p.ids.length);
    if (noPool) {
      const cp = catalogPool(t);
      if (cp && cp.ids.length) {
        const txt = cp.ids.slice(0, 40)
          .map(id => Number(id) === Number(t.id) ? '★' + monName(id) : monName(id)).join('、');
        dlog(`进入核对 路线表池 ${cp.name}(route=${cp.route}): ${txt} · 目标=${cp.ids.includes(Number(t.id)) ? '有' : '无'}`);
      } else {
        dlog(`进入核对 路线表也没有池数据（route=${t.route}）`);
      }
    }
  }
  function logTargetPools(save, t, res, force) {
    if (!save || !save.adv || !t || !res) return null;
    const wild = wildIdxOf(save.adv.nodes);
    const off = Number(res.off);
    if (!Number.isFinite(off) || off < 0 || off >= wild.length) return null;
    const nodes = save.adv.nodes;
    const target = poolView(nodes[wild[off]], wild[off], t);
    const prev = off > 0 ? poolView(nodes[wild[off - 1]], wild[off - 1], t) : null;
    const next = off + 1 < wild.length ? poolView(nodes[wild[off + 1]], wild[off + 1], t) : null;
    const sig = [t.chId, t.K, t.entryBase, res.nodeIdx, res.state, res.areasMatch, res.speciesOk, res.kindOk, target.ids.join(','), prev && prev.ids.join(','), next && next.ids.join(',')].join('|');
    if (!force && sig === poolLogSig) return target;
    poolLogSig = sig;
    const brief = p => p
      ? `#${p.index + 1}(${p.type || '∅'}/${p.kind || '∅'})[${p.ids.join(',') || '空'}] 目标${p.targetHit == null ? '?' : (p.targetHit ? '有' : '无')}`
      : '无';
    const line = `目标池 第${off + 1}片 type=${target.type || '∅'} kind=${target.kind || '∅'} 目标=${target.targetHit == null ? '未知（节点未带物种）' : (target.targetHit ? '有' : '无')} 池=${target.ids.join(',') || '空'} · 前=${brief(prev)} · 后=${brief(next)}`;
    dlog('节点池 ' + line);
    try {
      console.log('[PCT-POOL]', {
        chapter: save.adv.chapter, node: save.adv.node, targetOffset: off + 1,
        target, previous: prev, next: next, state: res.state
      });
    } catch (e) { /* ignore */ }
    return target;
  }
  function checkAlignment(save, t, writeLog = true) {
    if (!save || !save.adv) return { state: 'nosave' };
    if (Number(save.adv.chapter) !== Number(t.chId)) return { state: 'wrongChapter' };
    const nodes = Array.isArray(save.adv.nodes) ? save.adv.nodes : [];
    const wildIdx = wildIdxOf(nodes);
    const cur = Number.isFinite(Number(save.adv.node)) ? Number(save.adv.node) : -1;
    if (!nodes.length || !wildIdx.length) return { state: 'noTimeline' };
    if (t.entryBase == null) return { state: 'noTimeline' };
    /* 入口不在本章开头时（从「前往」进来、停在旧进度），目标草丛的绝对序号
       要从进入时所在节点往后数，不能直接用相对偏移。 */
    const entryNode = Number.isFinite(Number(t.entryNode)) ? Number(t.entryNode) : 0;
    const want = (t.areas || []).map(normArea);
    /* 单个节点的匹配结果：落点这一片不带 species/pool/areas 时不能当不匹配。 */
    const matchNode = (n) => {
      const have = [].concat(Array.isArray(n && n.areas) ? n.areas : [], n && n.area ? [n.area] : []).map(normArea);
      const speciesUnknown = t.id != null && poolIds(n).length === 0;
      const areasUnknown = want.length > 0 && have.length === 0;
      const areasMatch = areasUnknown || !want.length || want.some(a => have.some(h => h === a || h.endsWith(':' + a) || a.endsWith(':' + h)));
      const speciesOk = speciesUnknown || t.id == null ? true : nodeHas(n, t.id);
      const wantKind = t.kind || null, haveKind = kindOf(n);
      /* 现象节点是硬条件：读不到类型不能当作通过，否则会把普通节点误判成目标。 */
      const kindOk = wantKind ? wantKind === haveKind : !haveKind && !n?.phenom && !n?.roamer && !n?.event && !n?.way;
      return { areasMatch, speciesOk, kindOk, speciesUnknown, areasUnknown, wantKind, haveKind, ok: areasMatch && speciesOk && kindOk };
    };
    /* 按给定的“野生节点序列”算一次落点。 */
    const alignOn = (list) => {
      let w0 = 0;
      if (entryNode > 0) {
        const at = list.findIndex(i => i >= entryNode);
        w0 = at < 0 ? list.length : at;
      }
      /* K 就是闪点；entryBase 是进入时的那一格。
         真重开（entryNode=0）：目标从 entryBase 后一格数，用校准值 entryShift；
         从「前往」进到旧进度（entryNode>0）：从进入那一格往后数，不再加校准
         （实机：入口 node=1、K-entryBase=16 → 落在第 18 片，不是第 19 片）。 */
      const rel = Number(t.K) - Number(t.entryBase);
      const off = entryNode > 0 ? (w0 + rel) : (rel + (Number(t.entryShift) || 0));
      if (off < 0) return { state: 'passed' };
      if (off >= list.length) {
        /* 实机偶发：入口早 1 格时 off 会比本章野生节点数多 1。
           只有正好多 1、且最后一片草丛确实匹配目标时才按它对齐，
           不能把“目标在章外”误放过。 */
        if (off === list.length && list.length) {
          const lastIdx = list[list.length - 1];
          const m = matchNode(nodes[lastIdx]);
          if (m.ok) return { state: 'ok', off: list.length - 1, nodeIdx: lastIdx, ...m, wildCount: list.length, earlyBy: 1 };
        }
        return { state: 'short', wildCount: list.length, off };
      }
      const nodeIdx = list[off];
      if (nodeIdx < cur) return { state: 'passed' };
      const m = matchNode(nodes[nodeIdx]);
      return { state: m.ok ? 'ok' : 'misaligned', off, nodeIdx, ...m, wildCount: list.length };
    };
    let out = alignOn(wildIdx);
    if (out.earlyBy) dlog(`对齐兜底: 入口早 1 格，off=${out.off + 1} / ${wildIdx.length} 片，按最后一片对齐`);
    if (writeLog) logTargetPools(save, t, out, false);
    return out;
  }

  /* 晚到（目标在计划节点之后）不兜底；这里只用来判断“确实晚了” */
  function lateNodeDistance(save, t, res) {
    try {
      const nodes = save && save.adv && Array.isArray(save.adv.nodes) ? save.adv.nodes : [];
      const wild = wildIdxOf(nodes);
      const off = Number(res && res.off);
      if (!Number.isFinite(off) || off < 0 || !wild.length) return 0;
      const want = (t.areas || []).map(normArea);
      for (let k = 1; k <= 8 && off + k < wild.length; k++) {
        const node = nodes[wild[off + k]];
        if (!node || !nodeHas(node, t.id)) continue;
        const have = [].concat(Array.isArray(node.areas) ? node.areas : [], node.area ? [node.area] : []).map(normArea);
        const areasMatch = !want.length || want.some(a => have.some(h => h === a || h.endsWith(':' + a) || a.endsWith(':' + h)));
        if (!areasMatch) continue;
        if (t.kind && t.kind !== kindOf(node)) continue;
        return k;
      }
    } catch (e) { /* ignore */ }
    return 0;
  }

  /* 为时不晚的同物种/其他物种方案：entryK 还在前面才可用。*/
  function feasiblePlans(id, K, now) {
    const d = PCTLive.data;
    if (!d || typeof PCSPPlans === 'undefined' || !PCSPPlans.atK) return [];
    let plans = [];
    try {
      const opts = id == null ? {} : { onlyIds: new Set([Number(id)]) };
      plans = PCSPPlans.atK(d, K, opts) || [];
    } catch (e) { return []; }
    return plans
      .filter(p => Number.isFinite(Number(p.entryK)) && Number(p.entryK) > now + 1 && Number(p.K) >= now)
      .sort((a, b) => (b.p || 0) - (a.p || 0));
  }
  /* 原方案已晚：先找同物种别的路线，再找其他可抓、未有闪、概率高的闪位。
   * 返回 'ok' 已改追 / 'busy' 战斗中稍后 / 'none' 找不到。*/
  async function switchToFeasible() {
    if (!track || track.test) return 'none';
    const live = PCTLive.live();
    if (!live || live.battle) return 'busy';
    const now = Number(live.wildN);
    if (!Number.isFinite(now)) return 'none';
    const d = PCTLive.data || {};
    let best = feasiblePlans(track.id, track.K, now)[0] || null;
    let why = '同物种另一条路线';
    if (!best) {
      const rows = (d.next && d.next.rows) || [];
      const pool = [];
      for (const r of rows) {
        if (!r || r.owned) continue;
        if (!(r.capture && r.capture.status === 'success')) continue;
        const plans = feasiblePlans(r.id, r.k, now);
        if (plans.length) pool.push(plans[0]);
      }
      pool.sort((a, b) => (b.p || 0) - (a.p || 0));
      best = pool[0] || null;
      why = '其他可抓闪位';
    }
    if (!best) return 'none';
    const n = (track.lateSwitches || 0) + 1;
    const old = { id: track.id, K: track.K };
    const res = start(best, {});
    if (!track) return 'none';
    track.lateSwitches = n;
    track.lateFrom = old;
    note = `⏭ 原方案已晚，改追 ${best.name} · 闪点K=${Number(best.K)}（${why}，第 ${best.ch + 1} 章 · 重开 ${best.restart}）`;
    persist();
    return res && res.ok ? 'ok' : 'none';
  }

  /* ---------- 每小时 :01 重排 ----------
   * 只按「同一闪点 K」检查：原路线还在就刷新概率/环境；路线没了，
   * 先找同物种同 K 的另一条路线，再找同 K、未拥有、还差 ≥2 场的其他精灵；
   * 仍找不到时放开“未拥有”，继续找同 K、还差 ≥2 场的其他精灵。
   * 返回的 plan 都保留原 K；不会把目标改成另一个闪点。 */
  function planChapter(p) {
    const v = p && (p.chId != null ? p.chId : p.ch);
    return Number(v);
  }
  function samePlanRoute(p, t) {
    if (!p || !t) return false;
    if (planChapter(p) !== planChapter(t)) return false;
    if (Number(p.restart) !== Number(t.restart)) return false;
    if (String(p.kind || '') !== String(t.kind || '')) return false;
    if (t.route != null && p.route != null && Number(p.route) !== Number(t.route)) return false;
    return true;
  }
  function ownedPlanIds(d) {
    return new Set([...(d?.shinyDex || []), ...(d?.ownedShiny || [])].map(Number).filter(Number.isSafeInteger));
  }
  /* 预计能捕获：和接力/候选卡同一个口径（PCTCapture.predict）。
     抓不到的（fail / full）不进兜底候选；重复/未知保留但排在后面。 */
  function captureInfo(d, p) {
    try {
      const C = globalThis.PCTCapture;
      if (!C || !C.predict || !d || !d.save || !p) return { rank: 1, label: '捕获未知' };
      const ch = Number(p.ch);
      const reg = PCSP.D.chapters[ch] && PCSP.D.chapters[ch].region;
      if (!reg) return { rank: 1, label: '捕获未知' };
      const r = C.predict(d, Number(p.id), Number(p.K), reg);
      const rank = r.status === 'success' ? 3
        : r.status === 'duplicate' ? 2
        : (r.status === 'unknown' || r.status === 'settings') ? 1 : 0;
      return { rank, label: r.label || r.status || '捕获未知', status: r.status };
    } catch (e) { return { rank: 1, label: '捕获未知' }; }
  }
  function sameSpeciesPlans(d, t, base) {
    if (!d || typeof PCSPPlans === 'undefined' || !PCSPPlans.forSpecies || t.id == null) return [];
    try {
      /* 当前路线即使 entryK 已过也要保留，交给后面的迟到判断；
         换路线只接受还没过的入口。 */
      return (PCSPPlans.forSpecies(d, Number(t.K), Number(t.id)) || [])
        .filter(p => Number.isFinite(Number(p.entryK)));
    } catch (e) { return []; }
  }
  function otherSameKPlans(d, t, base, own, includeOwned) {
    if (!d || typeof PCSPPlans === 'undefined' || !PCSPPlans.atK) return [];
    try {
      return (PCSPPlans.atK(d, Number(t.K), {}) || [])
        .filter(p => Number(p.id) !== Number(t.id))
        .filter(p => includeOwned || !own.has(Number(p.id)))
        .filter(p => Number.isFinite(Number(p.entryK)) && Number(p.entryK) - base >= 2)
        .map(p => ({ p, c: captureInfo(d, p) }))
        .filter(x => x.c.rank > 0)            /* 预计捕获失败/仓库满的不选 */
        .sort((a, b) => (b.c.rank - a.c.rank) || ((b.p.p || 0) - (a.p.p || 0)) || (Number(a.p.entryK) - Number(b.p.entryK)))
        .map(x => x.p);
    } catch (e) { return []; }
  }
  function otherOwnedPlans(d, t, base, own) {
    return otherSameKPlans(d, t, base, own, false);
  }
  function otherAnyPlans(d, t, base, own) {
    return otherSameKPlans(d, t, base, own, true);
  }
  function chooseSameKPlan(d, t, base) {
    const all = PCSPPlans.forSpecies(d, Number(t.K), Number(t.id), {everyPatch:true, ordinaryOnly:true}).filter(p => p.entryK >= base);
    const current = all.find(p => samePlanRoute(p, t)) || null;
    if (current) return { plan: current, kind: 'current' };
    const alt = all.find(p => !samePlanRoute(p, t) && Number(p.entryK) > base && captureInfo(d, p).rank > 0) || null;
    if (alt) return { plan: alt, kind: 'species' };
    return { plan: null, kind: 'none' };
  }
  /* 某个闪点 K 上的全部方案（不限物种、不限是否已拥有），按“能抓到 + 概率”降序。 */
  function anyPlansAtK(d, K) {
    if (!d || typeof PCSPPlans === 'undefined' || !PCSPPlans.atK) return [];
    try {
      return (PCSPPlans.atK(d, Number(K), {}) || [])
        .filter(p => Number.isFinite(Number(p.entryK)))
        .map(p => ({ p, c: captureInfo(d, p) }))
        .filter(x => x.c.rank > 0)
        .sort((a, b) => (b.c.rank - a.c.rank) || ((b.p.p || 0) - (a.p.p || 0)) || (Number(a.p.entryK) - Number(b.p.entryK)))
        .map(x => x.p);
    } catch (e) { return []; }
  }
  function sortQueuePlans() {
    queue.sort((a, b) => Number(a.K) - Number(b.K) || Number(a.entryK) - Number(b.entryK) || (b.p || 0) - (a.p || 0));
  }
  async function hourlyReplan() {
    try { await PCTLive.refresh(); } catch (e) { /* 用现有快照继续判断 */ }
    const d = PCTLive.data, l = PCTLive.live();
    if (!d || !l || typeof PCSPPlans === 'undefined') return;
    const base = Number(l.wildN);
    if (!Number.isFinite(base)) {
      dlog('整点重排 跳过：读不到当前野生序号');
      return;
    }
    let changed = false;
    const wt = track && !track.done ? `${track.name} K=${track.K}` : '无';
    dlog(`整点重排 开始 · 当前 wildN=${base} · 追踪=${wt} · 队列=${queue.length} 个`);

    /* 当前追踪：路线还在就锁原节点；消失则同物种同 K → 未拥有同 K → 任意同 K。 */
    if (track && !track.done && !track.test && !track.forcedEntry && !track.restarted) {
      const picked = chooseSameKPlan(d, track, base);
      if (picked.plan && picked.kind === 'current') {
        applyPinned(picked.plan);
        track.holdUntilPast = false;
        dlog(`整点重排 追踪 ${track.name} K=${track.K}：原路线仍在，锁定原节点（${track.routeName || ''} · 入口=${track.entryK}）`);
      } else if (picked.plan && picked.kind === 'species') {
        adoptPlan(picked.plan);
        track.holdUntilPast = false;
        note = `每小时重排：${track.name} 原路线消失，已改走同物种同 K=${track.K} 的路线`;
        dlog(`整点重排 追踪 ${track.name} K=${track.K}：原路线消失 → 改走同物种同 K 路线 ${track.routeName || ''}（入口=${track.entryK}）`);
        changed = true;
      } else if (picked.plan) {
        const oldName = track.name;
        const ci = captureInfo(d, picked.plan);
        const res = start(picked.plan, {});
        if (res && res.ok && track) {
          track.holdUntilPast = false;
          note = picked.kind === 'loose'
            ? `每小时重排：${oldName} 同 K=${track.K} 只剩其他方案，先追 ${track.name}（入口=${track.entryK}，${ci.label}）`
            : `每小时重排：${oldName} 原路线消失，无同物种同 K 路线，改追 ${track.name}（同 K=${track.K}，还差 ${Math.max(0, track.entryK - base)} 场，${ci.label}）`;
          dlog(`整点重排 追踪 ${oldName}：原路线消失 → 改追 ${track.name}(#${track.id}) K=${track.K} · ${track.routeName || ''}（入口=${track.entryK}，依据=${picked.kind}，捕获=${ci.label}）`);
          changed = true;
        } else {
          dlog(`整点重排 追踪 ${oldName}：改追失败 ${(res && res.text) || '（无返回）'}`);
        }
      } else if (base > Number(track.K)) {
        /* 连同 K 的任意方案都没有，但闪点已经越过：不判失败，交给下一个队列。 */
        track.done = true;
        track.failed = false;
        note = `每小时重排：闪点K=${track.K} 已越过（当前 ${base}），下一个队列`;
        dlog(`整点重排 追踪 ${track.name} K=${track.K}：已越过 ${track.K}（当前 ${base}）→ 不判失败，交给队列`);
        changed = true;
      } else {
        /* 还没越过：不停止，进入等待态；tick 不再开火，越过 K 后自动接下一个。 */
        track.holdUntilPast = true;
        track.holdSince = Date.now();
        note = `每小时重排：闪点K=${track.K} 同 K 方案暂查不到，等越过 K=${track.K} 再继续（当前 ${base}）`;
        dlog(`整点重排 追踪 ${track.name} K=${track.K}：同 K 方案全部消失 → 保持等待，不停止；越过 K 后转下一个队列`);
        changed = true;
      }
    }

    /* 队列逐项做同样的判定；找不到替代的过期/消失方案移出队列。 */
    if (queue.length) {
      const next = [];
      let qChanged = 0, dropped = 0;
      for (const item of queue) {
        if (!item || !Number.isFinite(Number(item.K))) { next.push(item); continue; }
        if (Number(item.entryK) <= base) {
          dropped++;
          dlog(`整点重排 队列出队 ${item.name || '?'} K=${item.K}：进入点 ${item.entryK} 已过期（当前 ${base}）`);
          continue;
        }
        const picked = chooseSameKPlan(d, item, base);
        if (!picked.plan) {
          dropped++;
          dlog(`整点重排 队列出队 ${item.name || '?'} K=${item.K}：原路线消失且无同 K 可接手`);
          continue;
        }
        if (picked.kind !== 'current') {
          qChanged++;
          dlog(`整点重排 队列更新 ${item.name || '?'} K=${item.K}：${picked.kind === 'species' ? '改走同物种同 K 路线' : '改走同 K 其他物种路线'} ${picked.plan.routeName || picked.plan.name || ''}（入口=${picked.plan.entryK}）`);
        }
        next.push({ ...item, ...picked.plan, addedAt: item.addedAt || Date.now(), entryFormula: ENTRY_FORMULA });
      }
      queue = next;
      sortQueuePlans();
      if (qChanged || dropped) {
        chainNoteText = `每小时重排：更新 ${qChanged} 个队列方案${dropped ? `，移除 ${dropped} 个已消失/过期方案` : ''}`;
        changed = true;
      }
    }
    dlog(`整点重排 完成 · 追踪=${track && !track.done ? `${track.name} K=${track.K} 入口=${track.entryK}` : '无'} · 队列=${queue.length} 个${changed ? '' : ' · 无变化'}`);
    if (changed) persist();
  }

  function persist() {
    try {
      chrome.storage.local.set({ [STORAGE_KEY]: { account, auto, track, queue, savedAt:Date.now(), prefs: { relay: relayOn, feed: feedCfg, fast: fastCfg } } }).catch(() => {});
    } catch (e) { /* ignore */ }
  }
  function publicTrack() {
    if (!track) return null;
    const live = PCTLive.live();
    const base = live && Number.isFinite(live.wildN) ? live.wildN : null;
    return {
      id: track.id, name: track.name, chId: track.chId, K: track.K, entryK: track.entryK,
      forcedEntry: !!track.forcedEntry, originalEntryK: track.originalEntryK,
      forcedEntryK: track.forcedEntryK,
      restart: track.restart, slot: track.slot, phase: track.phase, season: track.season,
      weather: track.weather, tide: track.tide, kind: track.kind, kindLabel: track.kindLabel,
      p: track.p, routeName: track.routeName, areaName: track.areaName, test: !!track.test,
      testLead: track.testLead, prepStage: track.prepStage, restarted: !!track.restarted,
      base, need: base == null ? null : track.entryK - base, note, feedNote,
      align: track.align || null, done: !!track.done, failed: !!track.failed, prepLead: preparationLead()
    };
  }
  function start(plan, meta) {
    if (!plan) return { ok: false, text: '没有可用方案' };
    armedFor = null;
    if (PCTLive.disarmWatch) PCTLive.disarmWatch().catch(() => {});
    const chId = plan.ch != null ? plan.ch : plan.chId;
    const planK = Number(plan.K != null ? plan.K : plan.k);
    const planRestart = Number(plan.restart || 1);
    fastRun.active = false;
    fastRun.entering = false;
    fastRun.nextAt = 0;
    fastRun.restarts = 0;
    fastRun.node = null;
    fastRun.type = '';
    fastRun.note = '';
    poolLogSig = '';
    const forced = forcedEntryFor(planK, planRestart);
    /* 记录“本来要进入”的正常公式值；plans.js 在实测定标包里已把
       plan.entryK 改成强制值，不能拿它当原计划入口。 */
    const originalEntryK = forced == null ? Number(plan.entryK) : (planK + ENTRY_FORMULA) - planRestart;
    track = {
      id: plan.id == null ? null : Number(plan.id), name: plan.name || String(plan.id), chId: Number(chId),
      K: planK, entryK: forced == null ? originalEntryK : forced,
      entryShift: forced == null ? (plan.entryShift == null ? 1 : Number(plan.entryShift)) : 0,
      entryFormula: ENTRY_FORMULA,
      forcedEntry: forced != null, forcedEntryK: forced, originalEntryK,
      restart: Number(plan.restart || 1), slot: Number(plan.slot || 1),
      phase: plan.phase, season: plan.season, weather: plan.weather || null, tide: plan.tide || '',
      kind: plan.kind || null, kindLabel: plan.kindLabel || '', p: plan.p,
      route: plan.route, routeName: plan.routeName || plan.map || '', areaName: plan.areaName || plan.map || '',
      areas: Array.isArray(plan.areas) ? plan.areas.slice() : [],
      chapter: plan.chapter || '', regionName: plan.regionName || '', spot: plan.spot || '',
      before: Number(plan.before || 0), distance: Number(plan.distance || 0),
      manualTarget: !!plan.manualTarget, targetOffset: plan.targetOffset == null ? null : Number(plan.targetOffset),
      test: !!(meta && meta.test), testLead: meta && meta.lead,
      prepStage: 0, restarted: false, entryBase: null, checkAt: 0, align: null,
      alignLogged: false, entryNode: null,
      stale: 0, alignFails: 0, done: false, failed: false, lastAbort: '', nextAttempt: 0,
      holdUntilPast: false, holdSince: 0
    };
    note = track.test ? `测试追踪 ${track.name} · 闪点K=${track.K}` : `开始追踪 ${track.name} · 闪点K=${track.K}`;
    dlog(`开始追踪 ${track.name}(#${track.id}) · 闪点K=${track.K} · 入口=${track.entryK}${forced == null ? '' : `（定标强制 ${forced}）`} · 第 ${track.chId + 1} 章 · ${track.routeName || ''} · 第 ${track.restart} 丛 · 类型=${track.kind || '普通'} · p=${((Number(track.p) || 0) * 100).toFixed(2)}%`);
    if (track.forcedEntry) {
      entryTestLog(`[定标] 选定闪位 ${track.name} · 强制入口=${track.entryK} · 原计划入口=${track.originalEntryK} · ${targetInfo(track)}`);
    }
    auto = true;
    persist();
    return { ok: true, text: note };
  }
  function stop() {
    void PCTLive.cancelTrial?.().catch(() => {});
    track = null; note = ''; fastRun.active = false; fastRun.note = '未开启'; persist();
    armedFor = null;
    if (PCTLive.disarmWatch) PCTLive.disarmWatch().catch(() => {});
    megaClickCount = 0;
    return { ok: true, text: '已停止追踪' };
  }

  /* 同一 K 下的“节点身份”= 章 + 重开点 + 现象类型（entryK 由它们决定）。
   * 一个闪位常常同时存在两个以上节点（例如还剩 3 场和还剩 7 场），用户
   * 选了哪个就必须锁哪个；同节点内优先保持原路线，避免地段被换掉。 */
  /* 同一片草丛的“身份”：章 + 路线 + 时段 + 季节 + 天气 + 潮汐 + 现象 + 物种。
     restart 是入口距离，会随 wildN 推进被重算（晚到时会钳到“马上重开”），
     不能当身份用；之前拿 restart 比，导致每一拍都判定“原节点失效”，
     把入口一路往后推（61878→61879→61880→61881），最后在错的格子开火。 */
  function planNodeKey(p) {
    if (!p) return '';
    return [p.ch, p.route, p.phase, p.season, p.weather, p.tide, p.kind, p.id]
      .map(v => (v == null ? '' : String(v))).join('|');
  }
  function trackNodeKey(t) {
    if (!t) return '';
    return planNodeKey({
      ch: t.chId, route: t.route, phase: t.phase, season: t.season,
      weather: t.weather, tide: t.tide, kind: t.kind, id: t.id
    });
  }
  function pinnedPlan(plans, t) {
    if (!Array.isArray(plans) || !plans.length) return null;
    const key = trackNodeKey(t);
    const same = plans.filter(p => planNodeKey(p) === key);
    if (same.length) return same[0];
    /* 旧存档可能缺 tide/phase 等字段：退一步按“章 + 路线 + 现象”认人。
       认到之后 applyPinned 会把缺的环境字段补全，下一拍就能精确匹配。 */
    const loose = plans.filter(p =>
      Number(p.ch) === Number(t.chId) &&
      Number(p.route) === Number(t.route) &&
      String(p.kind || '') === String(t.kind || ''));
    if (loose.length) {
      const sameTide = loose.filter(p => String(p.tide || '') === String(t.tide || ''));
      return sameTide[0] || loose[0];
    }
    return null;
  }

  /* 只刷新概率与当前环境，节点（ch/restart/entryK）保持不变。 */
  function applyPinned(pin) {
    track.p = pin.p;
    track.phase = pin.phase; track.season = pin.season; track.weather = pin.weather || null;
    track.tide = pin.tide || '';
    track.route = pin.route;
    track.routeName = pin.routeName || track.routeName;
    track.areaName = pin.areaName || track.areaName;
    if (Array.isArray(pin.areas) && pin.areas.length) track.areas = pin.areas.slice();
  }

  /* 改用另一个节点（只在原节点真的出不了目标时调用）。 */
  function adoptPlan(best) {
    track.chId = best.ch; track.restart = best.restart; track.slot = best.slot;
    track.entryK = best.entryK;
    track.entryFormula = ENTRY_FORMULA;
    track.entryShift = best.entryShift == null ? 1 : Number(best.entryShift);
    track.phase = best.phase; track.season = best.season;
    track.weather = best.weather || null; track.tide = best.tide || '';
    track.kind = best.kind || null; track.kindLabel = best.kindLabel || '';
    track.p = best.p; track.route = best.route; track.routeName = best.routeName || '';
    track.areaName = best.areaName || ''; track.areas = Array.isArray(best.areas) ? best.areas.slice() : [];
    track.prepStage = 0;
    armedFor = null;
    if (PCTLive.disarmWatch) PCTLive.disarmWatch().catch(() => {});
  }

  /* 地点三段（城市/地区 · 章节名 · 街道），面板和队列都用它，不显示章节序号。 */
  function locOf(ch) {
    try {
      const D = globalThis.PCSP && PCSP.D;
      const c = D && D.chapters ? D.chapters[Number(ch)] : null;
      if (!c) return { region: '', chapter: '' };
      const r = D.regions ? D.regions.find(x => x.key === c.region) : null;
      return { region: (r && r.name) || '', chapter: c.name || '' };
    } catch (e) { return { region: '', chapter: '' }; }
  }
  /* 跟踪路线的当前环境（每小时的时段/天气、季节、潮汐）。 */
  function envOf(route) {
    try {
      const cs = PCTLive.data && PCTLive.data.contexts;
      const c = Array.isArray(cs) ? cs[Number(route)] : null;
      if (!c) return null;
      return { phase: c.phase || null, season: c.season || null, weather: c.weather || null, tide: c.tide || '' };
    } catch (e) { return null; }
  }
  /* 天气每小时才变一次：只在整点前后（:58–:02）检查，避免每拍都读环境。
   * 进入窗口后每 2 秒看一次，检测到变化并重排后 envChanged 变 false，自动停。 */
  let lastEnvCheckAt = 0;
  /* 每小时 :01 起做一次独立重排；每小时只做一次，不受天气是否变化影响。 */
  let lastHourlyReplanKey = '';
  function hourlyReplanDue(now) {
    const d = new Date(now || Date.now());
    const m = d.getMinutes();
    if (m < 1 || m > 2) return false;
    const key = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}-${d.getHours()}`;
    if (lastHourlyReplanKey === key) return false;
    lastHourlyReplanKey = key;
    return true;
  }
  function weatherWindow(now) {
    const d = new Date(now || Date.now()), m = d.getMinutes();
    return m >= 58 || m <= 2;
  }
  function envChanged(t) {
    const c = envOf(t.route);
    if (!c || !c.phase) return false;
    return String(c.phase) !== String(t.phase || '') ||
      String(c.season || '') !== String(t.season || '') ||
      String(c.weather || '') !== String(t.weather || '') ||
      String(c.tide || '') !== String(t.tide || '');
  }

  /* 天气/时段变了就重算同一闪位：仍然可行就锁原节点只更新概率；
   * 原节点在当前环境下出不了目标才换节点，并写明原因。 */
  async function replanTrack(reason) {
    if (!track || track.test || track.id == null || track.done || track.restarted) return;
    if (forcedEntryFor(track.K, track.restart) != null) return;
    try { await PCTLive.refresh(); } catch (e) { /* 拿现有数据重算 */ }
    if (!track || track.done || track.restarted) return;
    const d = PCTLive.data, l = PCTLive.live();
    if (!d || !d.save || !l || !globalThis.PCSPPlans) return;
    if (!envChanged(track)) return;
    const baseNow = Number(l.wildN);
    const all = PCSPPlans.forSpecies(d, track.K, track.id, {everyPatch:true, ordinaryOnly:true});
    const pin = pinnedPlan(all, track);
    if (pin) {
      applyPinned(pin);
      note = `${reason}，已重算：仍走 ${track.routeName || ''}（${(pin.p * 100).toFixed(2)}%），还需 ${Math.max(0, track.entryK - baseNow)} 场`;
      dlog(`重排: ${reason} · 锁定原节点 第${track.chId + 1}章 ${track.routeName} p=${(pin.p * 100).toFixed(2)}%`);
      persist(); return;
    }
    const cands = all.filter(p => Number(p.entryK) >= baseNow);
    if (!cands.length) {
      /* 和整点重排同一口径：同 K 方案全消失不判失败。
         还没越过 K 就挂着等越过；已经越过就直接交给下一个队列。 */
      if (baseNow > Number(track.K)) {
        track.done = true; track.failed = false;
        note = `${reason}，闪点K=${track.K} 已越过（当前 ${baseNow}），下一个队列`;
        dlog(`重排: ${reason} · 已越过 K=${track.K}（当前 ${baseNow}）→ 不判失败，交给队列`);
        persist(); return;
      }
      track.holdUntilPast = true;
      track.holdSince = Date.now();
      note = `${reason}，闪点K=${track.K} 同 K 方案暂查不到，等越过 K=${track.K} 再继续（当前 ${baseNow}）`;
      dlog(`重排: ${reason} · 同 K 方案全部消失 → 保持等待，不停止`);
      persist(); return;
    }
    const best = cands[0];
    adoptPlan(best);
    note = `${reason}，原节点在当前环境下出不了 ${track.name}，改用 ${best.chapter || ('第 ' + (best.ch + 1) + ' 章')} · ${best.routeName || ''}（${(best.p * 100).toFixed(2)}%）` +
      (best.entryK > baseNow ? `，还需 ${best.entryK - baseNow} 场` : '');
    dlog(`重排: ${reason} · 改用 第${best.ch + 1}章 ${best.routeName} entryK=${best.entryK}（当前 ${baseNow}）`);
    persist();
  }

  /* K 已到（need<=0）的开火路径：tick 与主世界 rAF fire 事件共用。
   * 与 v9.2 一致：不等待战斗/结算结束，否则 0 会被等成 -1。 */
  async function fireAtK(live) {
    if (!globalThis.SpiderRoadEnabled?.() || globalThis.SpiderLoopActive?.()) return;
    if (track.nextAttempt && Date.now() < track.nextAttempt) return;
    if (!live || live.battle || live.special || live.pending) return;
    const data = PCTLive.data;
    if (!data?.save || live.account !== account || track.holdUntilPast) return;
    const plans = PCSPPlans.forSpecies(data, track.K, track.id, {everyPatch:true, ordinaryOnly:true});
    const roll = PCSP.fixed(data.save, 'wild', track.K);
    const usable = plans.filter(plan => roll < PCSP.rate(data.save, plan.ch, 'live', live.now));
    const exact = usable.find(plan => plan.entryK === live.wildN && plan.ch === track.chId && plan.route === track.route &&
      plan.p >= track.p);
    if (!exact || live.wildN !== track.entryK) {
      const next = usable.find(plan => plan.entryK > live.wildN && plan.p >= track.p);
      if (next) {
        adoptPlan(next);
        track.prepStage = 0;
        armedFor = null;
        note = '入口已变化，等待下一个已核对的草丛入口';
      } else {
        track.holdUntilPast = true;
        note = '错过合法草丛入口，已停止本轮切图';
      }
      persist();
      return;
    }
    const expected = data.contexts?.[exact.route];
    if (!expected?.open || typeof data.live?.proof !== 'string') return;
    applyPinned(exact);
    const target = track;
    const environment = {...expected};
    if (live.nativeChapter && PCTLive.enterChapter) {
      let commit;
      try {
        commit = await PCTLive.enterChapter({
          chapter:target.chId, fromChapter:live.chapter, entryK:target.entryK, account,
          route:exact.route, patch:exact.restart, environment, proof:data.live.proof
        });
      } catch {
        commit = {status:'uncertain'};
      }
      if (track !== target) {
        await PCTLive.cancelTrial().catch(() => {});
        return;
      }
      if (commit.status === 'retry') {
        target.trialRetry = true;
        target.entryEnvironment = environment;
        target.trialNextAt = Date.now() + 1000;
        armedFor = null;
        note = commit.reason + '，正在空队重开核对';
        persist();
        return;
      }
      if (commit.status === 'entered') {
        armedFor = null;
        target.restarted = true;
        target.align = null;
        target.entryBase = commit.landed.wildN;
        target.entryNode = 0;
        target.entryEnvironment = environment;
        target.checkAt = Date.now() + 500;
        note = '已直接进章，等待核对目标草丛';
        persist();
        return;
      }
      if (commit.status !== 'unavailable') {
        if (commit.status === 'misaligned' || commit.status === 'uncertain' || commit.status === 'team-changed') {
          target.done = true;
          target.failed = true;
          note = commit.status === 'team-changed' ? '五号队伍状态已变化，请重新点「清空五号队伍并出发」' :
            commit.reason ? commit.reason + '，已停止本轮' : '原生进章后的状态未通过核对，已停止本轮';
          persist();
        }
        if (commit.status === 'conditions-changed') {
          note = '天气、昼夜、潮汐或加成已变化，重新核对路线';
          try { await PCTLive.refresh(); } catch {}
        }
        return;
      }
    }
    if (track.prepStage !== 1) return;
    const valid = state => track === target && !document.hidden && state?.account === account &&
      state.wildN === target.entryK && !state.battle && !state.special && !state.pending;
    const fresh = await PCTLive.readLive();
    if (!valid(fresh) || document.querySelector('#modal-root.open')) return;
    const fallbackEnv = await PCTLive.routeContext(exact.route, target.chId).catch(() => null);
    if (!fallbackEnv?.open || !['phase','season','weather','tide'].every(key => fallbackEnv[key] === environment[key])) return;
    const ch = target.chId;
    const screen = document.querySelector('#screen-map.active');
    if (!screen?.querySelector('.mp-row.sel[data-ch="' + ch + '"]')) return;
    const button = screen.querySelector('.mp-restart[data-restart="' + ch + '"], .mp-go[data-go="' + ch + '"], .mp-go[data-ch="' + ch + '"]');
    if (!button || button.disabled || !visible(button)) return;
    clickRoadControl(button);
    target.restarted = true;
    target.align = null;
    const confirm = document.querySelector('#modal-root.open button.btn.primary');
    if (confirm && /recommencer|restart|重新开始|relancer/i.test(textOf(confirm.closest('#modal-root')))) {
      const beforeConfirm = await PCTLive.readLive();
      if (valid(beforeConfirm)) clickRoadControl(confirm);
    }
    const landed = await PCTLive.readLive().catch(() => null);
    if (landed?.account !== account || landed.chapter !== ch || Number(landed.node) !== 0 ||
        landed.wildN !== target.entryK || landed.special) {
      target.done = true;
      target.failed = true;
      note = '进入后的章节、草丛起点或野外计数与计划不符，已暂停本轮';
      persist();
      return;
    }
    armedFor = null;
    target.entryBase = landed.wildN;
    target.entryNode = 0;
    target.entryEnvironment = environment;
    track.checkAt = Date.now() + 1000;
    note = `已切换进第 ${track.chId + 1} 章（锚点 ${track.entryBase == null ? '?' : track.entryBase}）`;
    persist();
  }

  /* ---------- 主世界 rAF 快速开火 ----------
   * 进入动态备图窗口后武装 MAIN 世界的每帧观察器（road-live.js）：到点
   * （wildN≥entryK 且不在战斗中、章节一致）的那一帧回调 onWatchFire，
   * 这里强刷缓存后走与 tick 相同的 fireAtK。观察器故障/桥未注入时
   * 自动静默退回 300ms tick，功能不变只是慢。 */
  function onWatchFire(d) {
    if (!globalThis.SpiderRoadEnabled?.() || !track || track.done || track.restarted || !auto) return;
    if (d && Number.isFinite(Number(d.entryK)) && Number(d.entryK) !== Number(track.entryK)) return;
    if (busy) { fireQueued = true; return; }
    fireNow();
  }
  let fireQueued = false;
  async function fireNow() {
    if (busy || !auto || !track || track.done || track.restarted || document.hidden) return;
    busy = true;
    try {
      const live = await PCTLive.readLive();
      if (live.nativeChapter) await fireAtK(live);
      else { await PCTLive.refresh(); await fireAtK(PCTLive.live()); }
    } catch (e) {
      note = '快速开火异常：' + (e && e.message ? e.message : e);
    } finally {
      busy = false;
      if (fireQueued) { fireQueued = false; fireNow(); }
    }
  }
  function armForTrack() {
    if (!globalThis.SpiderRoadEnabled?.() || !PCTLive.armWatch || !track || track.restarted || track.done) return;
    const entryK = Number(track.entryK), ch = Number(PCTLive.live()?.chapter);
    if (!Number.isSafeInteger(ch)) return;
    if (armedFor && armedFor.entryK === entryK && armedFor.ch === ch) return;
    armedFor = { entryK, ch };
    PCTLive.armWatch(entryK, ch, onWatchFire).catch(() => { armedFor = null; });
  }

  /* ---------- 接力队列 + 自动吃果子 ----------
   * 队列元素是完整 plan（与 PCTAuto.start 同形，K/entryK 大写）。面板「＋队列」
   * 只传 {id,k}（行数据是小写 k），这里统一兼容：没有 entryK 就用当前实时
   * 数据解析出最优方案（PCSPPlans 已按概率排序）。*/
  /* 把 {id,k} 或完整方案补成能入队/启动的方案（缺 entryK 时从实时数据解析）。*/
  function resolvePlan(plan) {
    if (!plan) return null;
    const qid = Number(plan.id);
    const qk = Number(plan.k != null ? plan.k : plan.K);
    if (!Number.isSafeInteger(qid) || !Number.isSafeInteger(qk)) return null;
    if (Number.isFinite(Number(plan.entryK))) return plan;
    const d = PCTLive.data;
    if (!d) return null;
    const plans = (typeof PCSPPlans !== 'undefined') ? PCSPPlans.forSpecies(d, qk, qid) : [];
    return plans.length ? plans[0] : null;
  }
  /* 队列顺序：K 升序（队首 K 最小 = 最接近的闪位），同 K 再比进入点与概率。*/
  function queueAdd(plan) {
    const full = resolvePlan(plan);
    if (!full) { dlog('入队失败：方案无效'); return { ok: false, text: '方案无效' }; }
    const item = { ...full, entryFormula: ENTRY_FORMULA, addedAt: Date.now() };
    /* K 是唯一 key：同一个闪位只留一个方案，新方案顶掉旧的（可能来自另一个节点）。 */
    const same = queue.findIndex(p => Number(p.K) === Number(item.K));
    const replaced = same >= 0 ? queue.splice(same, 1)[0] : null;
    const rank = p => [Number(p.K), Number(p.entryK) || 0, -(Number(p.p) || 0)];
    const before = (a, b) => {
      const A = rank(a), B = rank(b);
      for (let i = 0; i < A.length; i++) if (A[i] !== B[i]) return A[i] < B[i];
      return false;
    };
    let idx = queue.findIndex(p => before(item, p));
    if (idx < 0) queue.push(item); else queue.splice(idx, 0, item);
    const pos = queue.indexOf(item) + 1;
    const money = p => `章${Number(p.ch) + 1} · ${p.routeName || p.map || '?'} · 入口=${p.entryK} · p=${((Number(p.p) || 0) * 100).toFixed(2)}%`;
    dlog(`入队 闪点K=${Number(item.K)} · ${item.name}(#${item.id}) · 第 ${pos} 个 · ${money(item)}`
      + (replaced ? ` · 顶掉同闪位旧方案（${money(replaced)}）` : ''));
    persist();
    return {
      ok: true, item, index: pos - 1,
      text: replaced ? `已更新：闪点K=${Number(item.K)} 顶掉队列里的旧方案（第 ${pos} 个）` : `已加入队列（第 ${pos} 个，按闪点 K 排序）`
    };
  }
  function queueRemove(idx) {
    const i = Number(idx);
    if (!Number.isInteger(i) || i < 0 || i >= queue.length) { dlog(`出队失败：序号 ${idx} 无效（队列 ${queue.length} 个）`); return { ok: false, text: '序号无效' }; }
    const [gone] = queue.splice(i, 1);
    dlog(`出队 ${gone ? `${gone.name} K=${gone.K} 入口=${gone.entryK}` : '?'}（原第 ${i + 1} 个） · 余 ${queue.length} 个`);
    persist();
    return { ok: true, text: `已移出：${gone && gone.name || '?'}` };
  }
  function queueClear() {
    const n = queue.length;
    if (n) dlog(`清空队列 · 移除 ${n} 个：${queue.map(p => `${p.name}K=${p.K}`).join('、')}`);
    queue = [];
    persist();
    return { ok: true, text: n ? `已清空队列（${n} 个）` : '队列本来是空的' };
  }

  /* ---------- 队列自动补齐（最多 5 个，按闪位补） ----------
   * 前 5 个闪位里哪个没有就补哪个；同一个闪位只留一个。
   * 优先：1 预计能捕获 → 2 常见 → 3 未拥有。 */
  const QUEUE_MAX = 5;
  const SHINY_RATE = 1 / 512;
  let fillAt = 0;
  function captureScore(d, p) {
    try {
      const C = globalThis.PCTCapture;
      if (!C || !C.predict || !p) return 1;
      const reg = PCSP.D.chapters[Number(p.ch)] && PCSP.D.chapters[Number(p.ch)].region;
      if (!reg) return 1;
      const r = C.predict(d, Number(p.id), Number(p.K), reg);
      if (r.status === 'success') return 4;          /* 预计能捕获 */
      if (r.status === 'duplicate') return 2;        /* 按重复精灵结算 */
      if (r.status === 'unknown' || r.status === 'settings') return 1;
      return 0;                                      /* 预计捕获失败 / 仓库满 */
    } catch (e) { return 1; }
  }
  function tierScore(d, id) {
    const t = d && d.capture && d.capture.species && d.capture.species[id] && d.capture.species[id].tier;
    if (t === 'common') return 2;
    if (t === 'uncommon') return 1;
    return 0;
  }
  /* 接下来 n 个闪位（K）：双加成固定 1/512。 */
  function nextShinyKs(d, base, n) {
    const out = [];
    let start = Number.isFinite(Number(base)) ? Number(base) : 0;
    for (let i = 0; i < n; i++) {
      let k = null;
      try {
        if (globalThis.PCSP && typeof PCSP.shinyPositions === 'function') {
          k = (PCSP.shinyPositions(d.save, start, SHINY_RATE, 1) || [])[0];
        }
      } catch (e) { k = null; }
      if (!Number.isSafeInteger(k)) k = null;
      if (k == null) break;
      out.push(k);
      start = k + 1;
    }
    return out;
  }
  function queueFill() {
    const d = PCTLive.data;
    if (!d || !d.save || typeof PCSPPlans === 'undefined' || !PCSPPlans.atK) return { ok: false, text: '实时数据未就绪' };
    /* 正在追的那个也算一个位置：队列 + 当前追踪一共 5 个。 */
    const cap = QUEUE_MAX - (track && !track.done ? 1 : 0);
    if (queue.length >= cap) return { ok: true, added: 0, text: '队列已满' };
    const base = d.live && Number.isFinite(Number(d.live.wildN)) ? Number(d.live.wildN) : 0;
    const own = ownedPlanIds(d);
    const have = new Set(queue.map(p => Number(p.K)));
    if (track && !track.done) have.add(Number(track.K));
    const ks = nextShinyKs(d, base, QUEUE_MAX);
    const added = [];
    for (const K of ks) {
      if (queue.length >= cap) break;
      if (have.has(Number(K))) continue;
      let plans = [];
      try { plans = PCSPPlans.atK(d, Number(K), {}) || []; } catch (e) { plans = []; }
      const cands = plans
        .filter(p => Number(p.K) === Number(K))
        .filter(p => Number.isFinite(Number(p.entryK)) && Number(p.entryK) >= base)
        .map(p => ({ p, cap: captureScore(d, p), tier: tierScore(d, p.id), own: own.has(Number(p.id)) ? 0 : 1 }))
        .filter(x => x.cap > 0)
        .sort((a, b) => (b.cap - a.cap) || (b.tier - a.tier) || (b.own - a.own) || ((Number(b.p.p) || 0) - (Number(a.p.p) || 0)));
      if (!cands.length) continue;
      const best = cands[0];
      const r = queueAdd({ ...best.p, auto: true });
      if (r && r.ok) {
        added.push({ K: Number(K), name: best.p.name, id: Number(best.p.id), cap: best.cap, tier: best.tier, own: best.own });
        have.add(Number(K));
      }
    }
    if (added.length) {
      dlog(`队列补齐：新增 ${added.length} 个（前 ${QUEUE_MAX} 个闪位）· ${added.map(a => `K=${a.K} ${a.name}（捕获=${a.cap} 常见=${a.tier} 未拥有=${a.own}）`).join('、')}`);
      preemptIfCloser('队列补齐');
      return { ok: true, added: added.length, text: `已补齐 ${added.length} 个（共 ${queue.length} 个）` };
    }
    preemptIfCloser('队列补齐');
    return { ok: true, added: 0, text: '没有可补的方案' };
  }
  /* 队列里出现比当前追踪更小的 K 时，改追更小的（当前方案回队列）。
   * 已开火/核对中/已到点的不能抢；这些情况下保持原追。 */
  function preemptIfCloser(reason) {
    if (!track || track.done || !queue.length || busy) return false;
    const front = queue[0];
    if (!front || !(Number(front.K) < Number(track.K))) return false;
    if (!canPreempt(track)) return false;
    const back = planOfTrack(track);
    dlog(`改追更小的闪点K=${Number(front.K)}（${front.name}，${reason || '队列更新'}）· 原闪点K=${Number(back.K)} 回队列`);
    track = null;
    const moved = queueAdd(back);
    const res = pumpQueue();
    persist();
    chainNoteText = res && res.ok
      ? `已改追更小的闪点K=${Number(front.K)}，原闪点K=${Number(back.K)} 回到队列${moved && moved.ok ? `（第 ${moved.index + 1} 个）` : ''}`
      : `改追失败：${(res && res.text) || '队列启动未成功'}，原方案已回队列`;
    return true;
  }

  /* ---------- 点「追踪」= 直接入队 ----------
   * 整个追踪就是一个队列：按 K 升序（队首 K 最小 = 最接近的闪位）。
   * 每次入队都会重排一次并确认队首：新来的 K 比正在追的更小（更近）时，
   * 立刻改追新的队首，原方案回到队列继续排；已经开火/核对中的不被打断。*/
  function trackOrQueue(plan) {
    const full = resolvePlan(plan);
    if (!full) return { ok: false, text: '这个闪位没有可达方案，无法追踪' };
    const k = Number(full.K != null ? full.K : full.k);
    const active = !!(track && !track.done);
    /* 同一闪位已在追：允许换节点/重挂当前方案，不进队列（否则会重复追同一个 K）。*/
    if (active && Number(track.K) === k) {
      const res = start(full, {});
      if (res && res.ok) dlog(`同闪位换方案：K=${k} · ${full.routeName || full.map || ''} · 入口=${full.entryK}`);
      return res && res.ok
        ? { ok: true, text: `已按新方案追踪 闪点K=${k}` }
        : res;
    }
    const r = queueAdd(full);
    if (!r.ok) return r;
    if (!active) {
      const res = pumpQueue();
      if (res && res.ok) return { ok: true, text: `${res.text}${queue.length ? `（后面还有 ${queue.length} 个）` : ''}` };
      return res || r;
    }

    /* 正在追：队首比当前更近就改追（当前方案回队列，插入时重排） */
    const front = queue[0];
    if (front && Number(front.K) < Number(track.K) && canPreempt(track)) {
      const back = planOfTrack(track);
      dlog(`改追 更近的闪点K=${Number(front.K)}（${front.name}）· 原 K=${Number(back.K)} 回队列`);
      track = null;
      const moved = queueAdd(back);
      const res = pumpQueue();
      const pos = moved && moved.ok ? `（第 ${moved.index + 1} 个）` : '';
      if (!(res && res.ok)) dlog(`改追失败：${(res && res.text) || '队列启动未成功'}，原方案已回队列`);
      chainNoteText = `已改追更近的闪点K=${Number(front.K)}，原闪点K=${Number(back.K)} 回到队列${pos}`;
      return res && res.ok
        ? { ok: true, text: chainNoteText }
        : { ok: false, text: `改追失败，原方案已回队列：${(res && res.text) || ''}` };
    }
    return { ok: true, text: `已加入队列（第 ${r.index + 1} 个，闪点K=${Number(r.item.K)}；队首闪点K=${Number(queue[0].K)}）` };
  }
  /* 能不能被更近的 K 抢占：测试追踪、已开火/核对中、已经到点的都不动。*/
  function canPreempt(t) {
    if (!t || t.done || t.test || t.restarted) return false;
    const l = PCTLive.live();
    const base = l && Number.isFinite(Number(l.wildN)) ? Number(l.wildN) : null;
    if (base != null && Number(t.entryK) <= base) return false;
    return true;
  }
  /* 把正在追的 track 还原成方案，被抢占时放回队列。*/
  function planOfTrack(t) {
    return {
      id: t.id, name: t.name, ch: t.chId, K: t.K, entryK: t.entryK,
      restart: t.restart, slot: t.slot,
      phase: t.phase, season: t.season, weather: t.weather || null, tide: t.tide || '',
      kind: t.kind || null, kindLabel: t.kindLabel || '', p: t.p,
      route: t.route, routeName: t.routeName, map: t.routeName, areaName: t.areaName,
      areas: Array.isArray(t.areas) ? t.areas.slice() : [],
      manualTarget: !!t.manualTarget,
      targetOffset: t.targetOffset == null ? null : Number(t.targetOffset)
    };
  }
  /* 空闲时起队首；追踪进行中不动，结束后由 chainNext 接手。*/
  let pumpBusy = false;
  function pumpQueue() {
    if (pumpBusy || busy) return null;
    if (track && !track.done) return null;
    if (!queue.length) return null;
    pumpBusy = true;
    try {
      const plan = queue.shift();
      persist();
      const res = start(plan, {});
      chainNoteText = res && res.ok
        ? `队列启动：${plan.name || ''}（K=${plan.K}）`
        : `队列启动失败：${(res && res.text) || ''}`;
      return res;
    } finally { pumpBusy = false; }
  }
  function setRelay(v) {
    relayOn = !!v;
    persist();
    return { ok: true, text: relayOn ? '接力已开启：追踪结束后自动追下一个' : '接力已关闭' };
  }
  function setFeed(patch) {
    if (patch && typeof patch === 'object') {
      if (typeof patch.on === 'boolean') feedCfg.on = patch.on;
      if (typeof patch.starfKeep === 'boolean') feedCfg.starfKeep = patch.starfKeep;
      if (typeof patch.hintFeed === 'boolean') feedCfg.hintFeed = patch.hintFeed;
      if (patch.items && typeof patch.items === 'object') feedCfg.items = pruneFeedItems({ ...feedCfg.items, ...patch.items });
      persist();
    }
    if (!feedCfg.on) feedNote = '未开启';
    else if (!Object.keys(feedCfg.items || {}).length && !feedCfg.starfKeep && !feedCfg.hintFeed) feedNote = '没有勾选果子';
    return { ok: true, text: feedCfg.on ? '自动吃果子已开启' : '自动吃果子已关闭' };
  }

  /* 完成后的接力：从队列取下一个；开着「自动接力」且队列空时，
   * 从下一个闪位候选里自动选：未持有 → 预计能捕获 → 池内占比最高。 */
  function pickNextPlan(d, base) {
    if (!d) return null;
    let n = nextSlotDouble();
    const rows = (n && Array.isArray(n.rows)) ? n.rows : [];
    const cands = rows
      .filter(r => r && r.owned === false)
      .filter(r => r.capture && r.capture.status === 'success')
      .filter(r => !Number.isFinite(base) || Number(r.k) > base)
      .sort((a, b) => ((b.share != null ? b.share : 0) - (a.share != null ? a.share : 0))
        || ((b.chance || 0) - (a.chance || 0)) || (Number(a.id) - Number(b.id)));
    if (!cands.length) return null;
    const row = cands[0];
    const plans = (typeof PCSPPlans !== 'undefined' && d.save) ? PCSPPlans.forSpecies(d, row.k, row.id) : [];
    if (!plans.length) return null;
    return { ...plans[0], name: row.name || plans[0].name, auto: true };
  }
  /* 完成后的接力：队列优先（按 k 排好序，取最近的可达方案）；队列空且开了
   * 自动接力时，只看下一个闪位，挑「未持有 + 预计能捕获 + 池内占比最高」。 */
  let chainBusy = false;
  async function chainNext() {
    if (chainBusy || !auto || document.hidden) return;
    /* 还在追就等它结束：tick 会反复进来，终点是 done。*/
    if (track && !track.done) return;
    if (track && track.test) return;
    if (Date.now() < chainAt) return;
    chainAt = Date.now() + 1200;
    const l = PCTLive.live();
    const base = l && Number.isFinite(Number(l.wildN)) ? Number(l.wildN) : NaN;
    /* 切换失败但已经越过追踪卡显示的闪位（K+1）时，不能停住队列；
     * 还没越过时继续等，避免在同一个失败闪位上反复重启。 */
    if (track && track.failed) {
      const displayed = Number(track.K) + 1;
      if (!Number.isFinite(base) || !Number.isFinite(displayed) || base <= displayed) {
        chainNoteText = `接力：上次切换失败，等越过第 ${displayed} 个闪（当前 ${Number.isFinite(base) ? base : '?'}）…`;
        return;
      }
      chainNoteText = `接力：已越过第 ${displayed} 个闪，继续处理队列`;
    }
    if (queue.length) {
      /* 已过期的方案（进入点已被越过）直接跳过，不拿错位的方案硬切 */
      while (queue.length && Number.isFinite(base) && Number(queue[0].entryK) < base) {
        const gone = queue.shift();
        persist();
        chainNoteText = `接力：跳过已过期的 ${gone.name || ''}（进入点 k=${gone.entryK}）`;
      }
      if (!queue.length) { chainNoteText = '接力：队列里的方案都已过期'; return; }
      chainBusy = true;
      try {
        const plan = queue.shift();
        persist();
        const res = start(plan, {});
        chainNoteText = res && res.ok ? `接力：${plan.name || ''}（来自队列）` : `接力失败：${(res && res.text) || ''}`;
      } finally { chainBusy = false; }
      return;
    }
    if (!track) { chainNoteText = ''; return; }
    if (!relayOn) { chainNoteText = ''; return; }
    /* 自动接力要等刚结束的闪位过去，否则「下一个闪位」还是刚追完的那个 */
    if (Number.isFinite(base) && Number.isFinite(Number(track.K)) && base <= Number(track.K)) {
      chainNoteText = '接力：等本次闪位过去…';
      return;
    }
    chainBusy = true;
    try {
      try { await PCTLive.refresh(); } catch (e) { /* 拿旧数据挑 */ }
      const plan = pickNextPlan(PCTLive.data, Number.isFinite(base) ? base : null);
      if (!plan) { chainNoteText = '接力：下一闪暂无「未持有＋能捕获」的目标'; return; }
      const res = start(plan, {});
      chainNoteText = res && res.ok ? `接力：${plan.name || ''}（自动挑选）` : `接力失败：${(res && res.text) || ''}`;
    } finally { chainBusy = false; }
  }

  /* ---------- 自动吃果子（只点游戏背包格子，与手点完全一致） ----------
   * 家族表来自游戏 BUFF_BERRIES 的互斥族；星桃果会改变闪光序列，永远不自动喂。
   * 追踪进行中只补捕获族：出现率/图鉴族会改变闪位物种预测。 */
  const FEED_FAMILY = {
    'razz-berry': 'capture', 'golden-razz-berry': 'capture',
    'cheri-berry': 'rare', 'bluk-berry': 'rare', 'nanab-berry': 'rare',
    'enigma-berry': 'dex', 'pinap-berry': 'xp', 'lansat-berry': 'money',
    'starf-berry': 'shiny'
  };
  /* 追踪中可安全补的：捕获、经验、金钱。稀有/图鉴会改变闪位物种预测，仍只走推荐通道。 */
  const FEED_SAFE_DURING_TRACK = new Set(['razz-berry', 'golden-razz-berry', 'pinap-berry', 'lansat-berry']);
  /* 面板上手动勾选的只有这三种；稀有果（樱子/墨莓/蕉香）只走推荐通道自动吃。*/
  const FEED_MANUAL = new Set(['golden-razz-berry', 'pinap-berry', 'lansat-berry']);
  const pruneFeedItems = obj => {
    const out = {};
    for (const [k, v] of Object.entries(obj || {})) if (v && FEED_MANUAL.has(k)) out[k] = true;
    return out;
  };
  let feedAt = {}, feedTry = {}, feedFail = {}, feedCooldown = {};
  let feedTesting = false;
  const NORMAL_FEED_INTERVAL = 3 * 60 * 1000; // 普通果约 3 分钟检查一次
  const NORMAL_RENEW_LEFT = 60 * 60;           // 剩余不足 1 小时就续
  let nextNormalFeedAt = 0;
  let lastStarfLog = '', lastHintLog = '';

  function scanFeedables() {
    const out = [];
    try {
      const panel = document.getElementById('bag-panel');
      if (!panel) return out;
      for (const cell of panel.querySelectorAll('.bag-cell.berry')) {
        const key = cell.getAttribute('data-k');
        if (!key || !FEED_FAMILY[key]) continue;
        const q = cell.querySelector('.bag-qty');
        const digits = q ? String(q.textContent || '').replace(/[^\d]/g, '') : '';
        out.push({ key, qty: digits ? parseInt(digits, 10) : 0 });
      }
    } catch (e) { /* ignore */ }
    return out;
  }
  /* 生效中的树果：族 → 具体 key（同族游戏里只会挂一个） */
  function activeFeedKeys() {
    const map = {};
    for (const [fam, it] of Object.entries(activeFeedInfo())) map[fam] = it.key;
    return map;
  }
  function activeFeedFamilies() {
    const map = {};
    for (const fam of Object.keys(activeFeedKeys())) map[fam] = true;
    return map;
  }
  function cellQty(cell) {
    const q = cell && cell.querySelector('.bag-qty');
    const digits = q ? String(q.textContent || '').replace(/[^\d]/g, '') : '';
    return digits ? parseInt(digits, 10) : null;
  }
  function parseBuffLeft(text) {
    const parts = String(text || '').trim().split(':').map(Number);
    if (!parts.length || parts.some(v => !Number.isFinite(v))) return null;
    if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
    if (parts.length === 2) return parts[0] * 60 + parts[1];
    return null;
  }
  function fmtBuffLeft(sec) {
    if (sec == null) return '?';
    const s = Math.max(0, Math.ceil(Number(sec)));
    const p = n => String(n).padStart(2, '0');
    return s >= 3600 ? `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${p(Math.floor(s / 60))}:${p(s % 60)}`;
  }
  function activeFeedInfo() {
    const info = {};
    const take = (key, timer) => {
      if (!key || !FEED_FAMILY[key]) return;
      const left = parseBuffLeft(timer);
      info[FEED_FAMILY[key]] = { key, left };
    };
    try {
      const stack = document.getElementById('buff-stack');
      if (stack) for (const pill of stack.querySelectorAll('.buff-pill[data-k]')) {
        const b = pill.querySelector ? pill.querySelector('b') : null;
        take(pill.getAttribute('data-k'), b && b.textContent);
      }
      /* 顶栏未渲染或结构变动时，背包格子的 on 类/计时器同样表示生效中。 */
      if (!Object.keys(info).length) {
        const panel = document.getElementById('bag-panel');
        if (panel) for (const cell of panel.querySelectorAll('.bag-cell.on[data-k]')) {
          const timer = cell.querySelector ? cell.querySelector('.bag-timer') : null;
          take(cell.getAttribute('data-k'), timer && timer.textContent);
        }
      }
    } catch (e) { /* ignore */ }
    return info;
  }
  function feedDecisionLog(tag, sig, msg) {
    const slot = tag === '星桃果' ? lastStarfLog : lastHintLog;
    if (slot === sig) return;
    if (tag === '星桃果') lastStarfLog = sig; else lastHintLog = sig;
    /* 自动喂果子不再输日志（只保留去重状态）。 */
    void msg;
  }
  /* 面板上的「测试喂食」：绕过自动喂食的冷却、生效族和追踪过滤，
   * 只对用户确认的这一颗执行一次真实格子点击，用于验证执行层。 */
  async function testFeed(key) {
    const k = String(key || '');
    if (!FEED_FAMILY[k]) return { ok: false, text: '不认识的果子：' + k };
    const panel = document.getElementById('bag-panel');
    if (!panel) return { ok: false, text: '背包没有渲染，请先切到冒险页' };
    const findCell = () => {
      for (const c of panel.querySelectorAll('.bag-cell.berry[data-k]')) {
        if (c.getAttribute('data-k') === k) return c;
      }
      return null;
    };
    const cell = findCell();
    if (!cell) return { ok: false, text: '背包里没有这颗果子：' + k };
    const before = cellQty(cell);
    feedTesting = true;
    try {
      try { clickRoadControl(cell); } catch (e) {
        feedNote = '测试点击失败：' + k;
        return { ok: false, text: feedNote };
      }
      dlog(`测试吃果: 点击 ${k}（点击前库存 ${before == null ? '?' : before}）`);
      await new Promise(r => setTimeout(r, 900));
      /* 游戏吃果后可能重绘整个背包，必须重新取格子，不能读旧节点。 */
      const fresh = findCell();
      const after = fresh ? cellQty(fresh) : (panel.isConnected ? 0 : null);
      const changed = before != null && after != null && after < before;
      feedNote = changed
        ? `测试成功：${k} 库存 ${before} → ${after}`
        : `测试点击已发出，但库存未变化：${k}（前 ${before == null ? '?' : before} / 后 ${after == null ? '?' : after}）`;
      dlog(feedNote);
      return { ok: changed, text: feedNote, key: k, before, after };
    } finally {
      feedTesting = false;
    }
  }
  /* 自动喂食/接力固定按双加成序列判定；面板当前筛选只影响展示，不能改变这里的窗口。 */
  function nextSlotDouble() {
    try {
      return PCTLive.nextSlot ? PCTLive.nextSlot({ bonus: 'double', transient: true }) : null;
    } catch (e) { return null; }
  }
  /* 队首目标需要的加成口径：看它的 K 落在哪条序列里——
   * 在双加成序列里 → 需要双加成（星桃果）；只在单加成序列里 → 需要单加成
   * （此时若该地区图鉴已 X2 就不用吃）；都不在 → 不需要加成。 */
  function feedNeed() {
    const t = (track && !track.done && !track.test) ? track : null;
    const head = t || (queue.length ? [...queue].sort((a, b) => Number(a.K) - Number(b.K))[0] : null);
    if (!head || !Number.isFinite(Number(head.K))) return { feed: false, need: null, reason: '队列没有正在追或待追的目标' };
    const K = Number(head.K);
    const s = PCTLive.save ? PCTLive.save() : null;
    const l = PCTLive.live();
    const start = l && Number.isFinite(Number(l.wildN)) ? Number(l.wildN) : NaN;
    if (!s || !Number.isFinite(start) || typeof PCSP === 'undefined' || !PCSP.shinyPositions) return { feed: false, need: null, reason: '野外计数未就绪' };
    const roll = PCSP.fixed(s, 'wild', K);
    const need = roll < 1 / 2048 ? 'none' : roll < 1 / 1024 ? 'one' : 'double';
    let dexFull = false, regName = '';
    try {
      const ch = Number(head.chId != null ? head.chId : head.ch);
      const reg = PCSP.D.regions.find(r => r.key === PCSP.D.chapters[ch].region);
      regName = reg ? (reg.name || reg.key) : '';
      dexFull = !!reg && Array.from({ length: reg.dex[1] - reg.dex[0] + 1 }, (_, i) => i + reg.dex[0]).every(id => s.dex && s.dex[id]);
    } catch (e) { /* 图鉴状态读不到时按未达成处理 */ }
    let slot = null;
    if (need !== 'none') { try { slot = PCTLive.nextSlot({ bonus: need, transient: true }); } catch (e) { slot = null; } }
    const liveRate = PCSP.rate(s, Number(head.chId ?? head.ch), 'live', l.now);
    return { feed: roll >= liveRate && roll < 2 * liveRate, need, head, slot, dexFull, regName, reason: '' };
  }
  let slotCache = { at: 0, v: null, n: null };
  let lastFeedWildN = null;
  let lastBagOpenAt = 0;
  let starfRecalcQueued = false;
  /* 星桃果会重算整条闪位序列：喂下后若正在追踪，按新序列给同一物种重新选方案；
   * 同方案则跳过，不同方案改挂，没有方案就停止并交给接力/队列。 */
  async function recalcAfterStarf() {
    if (busy) { starfRecalcQueued = true; return; }
    if (!track || track.test) return;
    try { await PCTLive.refresh(); } catch (e) { /* 拿现有数据重算 */ }
    if (busy || !track) { if (busy) starfRecalcQueued = true; return; }
    const d = PCTLive.data;
    const l = PCTLive.live();
    const base = l && Number.isFinite(Number(l.wildN)) ? Number(l.wildN) : NaN;
    const n = nextSlotDouble();
    if (!d || !n || n.status !== 'ok' || track.id == null || !Number.isFinite(base)) return;
    const plans = (typeof PCSPPlans !== 'undefined')
      ? PCSPPlans.forSpecies(d, track.K, track.id, {everyPatch:true, ordinaryOnly:true}).filter(p => Number(p.entryK) >= base) : [];
    if (plans.length) {
      const same = Number(plans[0].entryK) === Number(track.entryK)
        && Number(plans[0].ch) === Number(track.chId) && Number(plans[0].restart) === Number(track.restart);
      if (same) return;
      const res = start(plans[0], {});
      chainNoteText = '';
      note = res && res.ok
        ? `星桃果已生效，闪位序列重算 → ${track.name}（k=${track.K}，${track.routeName}）`
        : `序列重算失败：${(res && res.text) || ''}`;
      persist();
    } else {
      track.done = true;
      note = '星桃果已生效，序列重算后该物种不在下一闪位，追踪停止（接力/队列接管）';
      persist();
      chainNext().catch(() => {});
    }
  }
  function rareBerryImprovesPatch(data, target, key) {
    if (!data?.save || !target || !['cheri-berry','bluk-berry','nanab-berry'].includes(key)) return false;
    const options = {everyPatch:true, ordinaryOnly:true};
    const samePatch = plan => samePlanRoute(plan, target) && plan.entryK === target.entryK &&
      plan.phase === target.phase && plan.season === target.season &&
      (plan.weather || null) === (target.weather || null) && (plan.tide || '') === (target.tide || '');
    const probability = snapshot => PCSPPlans.forSpecies(snapshot, target.K, target.id, options)
      .filter(samePatch).reduce((best, plan) => Math.max(best, plan.p), 0);
    const before = probability(data);
    if (before <= 0 || before >= 1) return false;
    const save = data.save;
    const simulated = {...data, save:{...save, buffs:{...save.buffs, rare:{
      key, until:Infinity, side:save.link?.side
    }}}};
    return probability(simulated) > before + 1e-9;
  }

  function feedTick(now) {
    if (busy || feedTesting) return;
    if (document.querySelector('#modal-root.open')) { feedNote = '弹窗打开中，暂不喂'; return; }
    const items = scanFeedables();
    if (!items.length) {
      /* 背包面板没渲染就读不到库存：自动点开背包页，别默默什么都不做。 */
      const tab = document.querySelector('#side [data-screen="bag"], [data-screen="bag"], #side [data-tab="bag"]');
      if (tab && now - lastBagOpenAt > 5000) {
        lastBagOpenAt = now;
        try { clickRoadControl(tab); } catch (e) { /* ignore */ }
        feedNote = '背包未打开，已尝试打开背包页';
        return;
      }
      feedNote = '背包里没有可喂果子（或不在冒险页）';
      return;
    }
    const byKey = new Map(items.map(it => [it.key, it]));
    const activeInfo = activeFeedInfo();
    const activeKeys = {};
    for (const [fam, it] of Object.entries(activeInfo)) activeKeys[fam] = it.key;
    const tracking = !!(track && !track.done);
    const l = PCTLive.live();
    const wildNow = l && Number.isFinite(Number(l.wildN)) ? Number(l.wildN) : NaN;
    const advanced = Number.isFinite(wildNow) && (lastFeedWildN == null || wildNow > lastFeedWildN);
    if (Number.isFinite(wildNow)) lastFeedWildN = wildNow;

    /* 50 次窗口：按队首目标需要的加成口径算（K 在双加成序列→星桃果；
     * 只在单加成序列→先看该地区图鉴是否已 X2，已达成就不用吃）。 */
    let slot = null;
    let need = null;
    if (feedCfg.starfKeep || feedCfg.hintFeed) {
      if (!slotCache.v || now - slotCache.at > 2000) {
        need = feedNeed();
        slotCache.n = need;
        slotCache.v = (need && need.slot) || nextSlotDouble();
        slotCache.at = now;
      }
      need = slotCache.n || null;
      slot = slotCache.v;
    }
    const inWindow = Number(track?.entryK) - wildNow <= preparationLead();
    const normalDue = now >= nextNormalFeedAt;

    /* 推荐稀有果：只在窗口内追踪目标时计算。每次状态变化都写入 console 和日志。 */
    const hints = [];
    const hintKeys = new Set();
    if (feedCfg.hintFeed && inWindow && tracking && track.id != null) {
      try {
        const reg = PCSP.D.chapters[track.chId] && PCSP.D.chapters[track.chId].region;
        for (const h of (PCTLive.berryHintsFor ? (PCTLive.berryHintsFor(track.id, reg) || []) : [])) {
          if (h?.key && byKey.get(h.key)?.qty > 0 && !hintKeys.has(h.key) &&
              rareBerryImprovesPatch(PCTLive.data, track, h.key)) {
            hintKeys.add(h.key);
            hints.push(h);
          }
        }
      } catch (e) { /* ignore */ }
    }
    if (feedCfg.hintFeed) {
      let reason;
      if (!inWindow) reason = `窗口外 · 下一闪剩 ${slot && Number.isFinite(Number(slot.distance)) ? slot.distance : '?'} 次`;
      else if (!tracking) reason = '窗口内 · 当前没有可追踪目标';
      else if (!hints.length) reason = '窗口内 · 没有推荐稀有果';
      else reason = hints.map(h => {
        const it = byKey.get(h.key);
        const act = activeInfo[FEED_FAMILY[h.key]];
        return `${h.key} 库存=${it ? it.qty : '无'} 生效=${act ? act.key + '(剩' + fmtBuffLeft(act.left) + ')' : '无'}`;
      }).join('；');
      const sig = ['hint', wildNow, slot && slot.distance, inWindow, tracking, track && track.id,
        hints.map(h => h.key).join(','), hints.map(h => byKey.get(h.key) ? byKey.get(h.key).qty : 'x').join(','),
        activeInfo.rare ? activeInfo.rare.key + '/' + Math.ceil((activeInfo.rare.left || 0) / 60) : ''].join('|');
      feedDecisionLog('推荐稀有', sig, reason);
    }

    /* 星桃果：只对需要加成的队首目标（正在追或队列 K 最小）喂；
     * 单加成目标先检测该地区图鉴是否已 X2，已达成就不吃。 */
    if (feedCfg.starfKeep) {
      const it = byKey.get('starf-berry');
      const act = activeInfo.shiny;
      let reason;
      if (!need || !need.feed) reason = (need && need.reason) || '队列没有需要加成的目标';
      else if (need.need === 'one' && need.dexFull) reason = `目标只需单加成，${need.regName || '该地区'}图鉴已 X2，不喂星桃果`;
      else if (!inWindow) reason = `窗口外 · ${need.need === 'one' ? '单' : '双'}加成下一闪剩 ${slot && Number.isFinite(Number(slot.distance)) ? slot.distance : '?'} 次`;
      else if (slot && slot.mode !== need.need) reason = `序列口径不符 · mode=${slot.mode || '?'} / 需要 ${need.need}`;
      else if (!advanced) reason = `wildN 未前进 · 当前 ${Number.isFinite(wildNow) ? wildNow : '?'}`;
      else if (track && track.test) reason = '测试追踪中，不喂';
      else if (!it) reason = '背包没有星桃果';
      else if (it.qty <= 0) reason = '星桃果库存为 0';
      else if (act) reason = `生效中 · 剩余 ${fmtBuffLeft(act.left)}，到期前不重复`;
      else reason = '可喂；等待点击';
      const sig = ['starf', wildNow, slot && slot.distance, slot && slot.mode, need && need.need, need && need.dexFull, advanced,
        track && track.test, it ? it.qty : 'x', act ? act.key + '/' + Math.ceil((act.left || 0) / 60) : ''].join('|');
      feedDecisionLog('星桃果', sig, reason);
    }

    /* 候选顺序：① 星桃果接力（双加成序列剩 ≤50 次、每前进 1 场检测）
     *           ② 追踪目标的推荐果子（常见/少见/稀有 → 樱子/墨莓/蕉香，剩 ≤50 次）
     *           ③ 常规勾选果子 */
    const cand = [];
    if (feedCfg.starfKeep && need && need.feed && !(need.need === 'one' && need.dexFull)
      && inWindow
      && advanced && !(track && track.test)) {
      const it = byKey.get('starf-berry');
      if (it && it.qty > 0 && !activeKeys.shiny) cand.push('starf-berry');
    }
    for (const h of hints) if (!cand.includes(h.key)) cand.push(h.key);
    if (tracking && inWindow && globalThis.PCTCapture && PCTLive.data?.capture) {
      const region = PCSP.D.chapters[track.chId]?.region;
      const current = PCTCapture.predict(PCTLive.data, track.id, track.K, region);
      if (current.status === 'fail') {
        for (const key of ['razz-berry', 'golden-razz-berry']) {
          const mult = PCTLive.data.capture.berries?.[key]?.mult;
          if (mult && byKey.get(key)?.qty && PCTCapture.predict(PCTLive.data, track.id, track.K, region, mult).status === 'success') {
            cand.push(key);
            break;
          }
        }
      }
    }
    for (const it of items) if (feedCfg.items[it.key] && !cand.includes(it.key)) cand.push(it.key);

    for (const key of cand) {
      const it = byKey.get(key);
      if (!it) continue;
      if (it.qty <= 0) continue;
      const fam = FEED_FAMILY[key];
      if (!fam) continue;
      const act = activeInfo[fam];
      const activeKey = act && act.key;
      const isNormal = !!(feedCfg.items[key] && key !== 'starf-berry' && !hintKeys.has(key));
      /* 普通果不再等过期：剩余不足 1 小时就补一个叠上去；约 3 分钟看一次。 */
      if (isNormal && !normalDue) continue;
      const renewNormal = !!(isNormal && activeKey === key && act.left != null && act.left < NORMAL_RENEW_LEFT);
      if (activeKey) {
        /* 同族已生效：吃的就是它 → 不重复；稀有族里生效的是另一颗 →
         * 允许喂推荐的那颗，把现有果子覆盖掉（同族只保留最后吃的）。
         * 捕获族允许普通蔓莓升级为金色蔓莓；普通果剩余不足 1 小时允许续。*/
        const swapRare = fam === 'rare' && hintKeys.has(key) && activeKey !== key;
        const swapCapture = fam === 'capture' && key === 'golden-razz-berry' && activeKey === 'razz-berry';
        if (!swapRare && !swapCapture && !renewNormal) {
          const leftText = act.left == null ? '计时未读到' : '剩余 ' + fmtBuffLeft(act.left);
          const waitText = isNormal ? (act.left == null ? '，暂不续' : '，到不足 1 小时再续') : '，到期后再补';
          feedNote = `同类效果生效中：${activeKey}（${leftText}${waitText}）`;
          continue;
        }
      }
      /* 追踪进行中：捕获族 + 窗口内推荐果子 + 星桃果接力放行，其余（出现率类）仍拦 */
      if (tracking && !FEED_SAFE_DURING_TRACK.has(key) && !hintKeys.has(key) && key !== 'starf-berry') continue;
      if (now < (feedCooldown[key] || 0)) continue;
      if (now - (feedAt[key] || 0) < 20000) continue;
      const cell = document.querySelector('#bag-panel .bag-cell[data-k="' + key + '"]');
      if (!cell) continue;
      feedAt[key] = now;
      feedTry[key] = { at: now, qty: it.qty };
      const verb = renewNormal ? '续喂' : '补喂';
      feedNote = `已点击${verb}：${key}`;
      const line = `吃果: 点击${verb} ${key}（库存 ${it.qty}，生效 ${activeKey || '无'}${act && act.left != null ? '，剩余 ' + fmtBuffLeft(act.left) : ''}）`;
      /* 自动喂果子不写日志；只在点击失败时记原因。 */
      void line;
      try { clickRoadControl(cell); } catch (e) { feedNote = '点击失败：' + key; continue; }
      if (key === 'starf-berry' && track && !track.test) starfRecalcQueued = true;
      break;
    }
    if (normalDue) nextNormalFeedAt = now + NORMAL_FEED_INTERVAL;
    for (const key of Object.keys(feedTry)) {
      const t = feedTry[key];
      if (now - t.at < 12000) continue;
      delete feedTry[key];
      const cell = document.querySelector('#bag-panel .bag-cell[data-k="' + key + '"]');
      const q = cell && cell.querySelector('.bag-qty');
      const digits = q ? String(q.textContent || '').replace(/[^\d]/g, '') : '';
      const qty = digits ? parseInt(digits, 10) : null;
      if (qty === null) { feedFail[key] = 0; continue; }
      if (qty >= t.qty) {
        feedFail[key] = (feedFail[key] || 0) + 1;
        feedNote = '点击后库存未变化：' + key;
        if (feedFail[key] >= 3) { feedFail[key] = 0; feedCooldown[key] = now + 600000; feedNote = '多次未生效，暂停喂 ' + key + ' 10 分钟'; }
      } else { feedFail[key] = 0; feedNote = '补喂成功：' + key; }
    }
  }

  async function retryTrial(target) {
    if (Date.now() < (target.trialNextAt || 0)) return;
    target.trialNextAt = Date.now() + 1000;
    const attempt = async () => {
      const current = await PCTLive.readLive();
      if (track !== target || current.chapter !== target.chId || current.wildN !== target.entryK ||
          current.battle || current.special || current.pending || document.querySelector('#modal-root.open')) return;
      if (!(await selectChapterOnMap(target.chId))) return;
      const before = await PCTLive.readLive();
      const button = document.querySelector('#screen-map.active .mp-restart[data-restart="' + target.chId + '"]');
      if (!button || button.disabled || !visible(button) || before.account !== account ||
          before.chapter !== target.chId || before.wildN !== target.entryK ||
          before.battle || before.pending || before.special || document.querySelector('#modal-root.open')) return;
      target.trialNextAt = Date.now() + 1000;
      clickRoadControl(button);
      const confirm = document.querySelector('#modal-root.open button.btn.primary');
      if (confirm && /recommencer|restart|重新开始|relancer/i.test(textOf(confirm.closest('#modal-root')))) {
        const fresh = await PCTLive.readLive();
        if (fresh.wildN === target.entryK && !fresh.battle && !fresh.pending) clickRoadControl(confirm);
      }
    };
    let check = await PCTLive.inspectTrial();
    if (check.status === 'retry') {
      await attempt();
      check = await PCTLive.inspectTrial();
    }
    if (track !== target) return;
    if (check.status === 'retry') {
      note = check.reason + '，继续空队重开核对';
      return;
    }
    target.trialRetry = false;
    if (check.status === 'entered') {
      target.restarted = true;
      target.entryBase = check.landed.wildN;
      target.entryNode = 0;
      target.checkAt = Date.now() + 500;
      note = '草丛核对通过，已恢复原队伍';
    } else {
      await PCTLive.cancelTrial().catch(() => {});
      target.done = true;
      target.failed = true;
      note = '场次或路线环境已变化，已停止空队试图';
    }
    persist();
  }

  async function tick() {
    if (document.hidden) return;
    try { probeTick(); } catch (e) { /* 诊断不影响主流程 */ }
    try { logStateChanges(); } catch (e) { /* 日志永不影响主流程 */ }
    if (!restored || busy || preparingTeam || !auto) return;
    const liveNow = PCTLive.live();
    if (!liveNow?.account) return;
    if (account !== liveNow.account) {
      account = liveNow.account;
      observedWildN = null;
      battleIntervalMs = 1000;
      navigationMs = 3500;
      queue = [];
      stop();
      return;
    }
    if (track?.trialRetry) {
      busy = true;
      try { await retryTrial(track); } catch { note = '暂未取得试图结果，等待下次核对'; }
      finally { busy = false; }
      return;
    }
    observeBattleInterval(liveNow.wildN, Date.now());
    const lead = preparationLead();
    const preparing = track && !track.done && !track.restarted && track.entryK - liveNow.wildN <= lead;
    if (preparing && !track.holdUntilPast && track.prepStage === 0 && !liveNow.battle) {
      try { feedTick(Date.now()); } catch (e) { /* 等待下次检查 */ }
    }
    if (starfRecalcQueued && !busy) { starfRecalcQueued = false; recalcAfterStarf().catch(() => {}); }
    /* 任何来源（手加/补齐/恢复）让队列出现更小 K 时，都改成追最小的。 */
    try { preemptIfCloser('tick'); } catch (e) { /* ignore */ }
    /* 每小时 :01 起做一次队列/追踪重排，不等天气变化。 */
    if (hourlyReplanDue(Date.now())) {
      busy = true;
      try { await hourlyReplan(); } catch (e) { dlog('每小时重排失败: ' + (e && e.message || e)); }
      finally { busy = false; }
    }
    if (!track || track.done) { chainNext().catch(() => {}); return; }
    busy = true;
    try {
      let live = PCTLive.live();
      if (!live) return;
      if (!track.restarted && track.entryK - live.wildN > lead) return;
      const forced = forcedEntryFor(track.K, track.restart);

      if (!forced && !track.test && !track.restarted && Number(live.wildN) > Number(track.K)) {
        note = `已越过目标闪点K=${track.K}，本轮结束`;
        armedFor = null;
        if (PCTLive.disarmWatch) PCTLive.disarmWatch().catch(() => {});
        track = null; persist(); return;
      }
      /* 同 K 方案暂时全部查不到（路线表更新中）：不开火、不改追、不判失败，
         先挂着；一旦越过 K，上面那段会正常收尾，下一个队列接上。 */
      if (track.holdUntilPast && !track.restarted) {
        note = `同闪点K=${track.K} 方案暂缺，等越过 K=${track.K}（当前 ${live.wildN}）`;
        if (!track.holdSince) track.holdSince = Date.now();
        persist();
        return;
      }


      if (!track.restarted) {
        /* 天气/时段每小时会变：只在整点前后检查，变了才重算同一闪位。 */
        if (!forced && !track.test && weatherWindow() && Date.now() - lastEnvCheckAt > 2000 && envChanged(track)) {
          lastEnvCheckAt = Date.now();
          note = '环境已变，正在重算方案…';
          await replanTrack('天气/时段已变');
          if (!track) return;
          if (track.done) { chainNext().catch(() => {}); return; }
          live = PCTLive.live();
        }
        const need = Number(track.entryK) - Number(live.wildN);
        if (!Number.isFinite(need)) { note = '追踪方案缺少切换点，已停止'; track.done = true; persist(); return; }
        if (need > 0) {
          if (!live.nativeChapter && need <= lead && track.prepStage === 0 && !live.pending && !live.special && !document.querySelector('#modal-root.open')) {
            const started = Date.now();
            track.prepStage = 1;
            note = `预切换：正式切换前 ${need} 场，正在打开地图/章节…`;
            const ok = await selectChapterOnMap(track.chId);
            if (ok) navigationMs = Math.max(500, Date.now() - started);
            note = ok ? `预切换就绪（还差 ${need} 场）` : '预切换备图失败，继续重试';
            if (!ok) track.prepStage = 0;
            persist();
          }
          /* 武装主世界每帧观察器：到点那一帧直接回调开火，不等 300ms tick / 1s 缓存 */
          if ((live.nativeChapter || track.prepStage === 1) && need <= lead) armForTrack();
          return;
        }

        await fireAtK(live);
        return;
      }

      if (Date.now() < (track.checkAt || 0)) return;
      /* 10.4.21：取消落点草丛核对。进入后站的那一片草丛和出闪的那一片
         不是同一格，按它核对只会误判；现在进入后只把核对结果写进日志，
         不再据此重试、改追或判失败。 */
      const save = PCTLive.save();
      const res = checkAlignment(save, track);
      track.align = res;
      if (res.state === 'nosave' || res.state === 'noTimeline') return;
      const current = PCTLive.live();
      if (track.entryEnvironment && Number(current?.wildN) <= track.K) {
        const ctx = await PCTLive.routeContext(track.route, track.chId).catch(() => null);
        if (ctx && ['phase','season','weather','tide'].some(key => ctx[key] !== track.entryEnvironment[key])) {
          track.done = true;
          track.failed = true;
          note = '等待出闪时天气、昼夜或潮汐已变化，已停止本轮追踪';
          persist();
          return;
        }
      }
      if (Number(current?.wildN) <= track.K && (res.state !== 'ok' || res.earlyBy ||
          res.off !== track.restart - 1)) {
        track.done = true;
        track.failed = true;
        note = '实际草丛落点与计划不符，已暂停本轮';
        persist();
        return;
      }
      if (current?.battle || current?.pending) return;
      if (!track.alignLogged) { logLanding(save, track, res); track.alignLogged = true; }
      if (forced != null) {
        const node = save && save.adv && Number.isInteger(res.nodeIdx) ? save.adv.nodes[res.nodeIdx] : null;
        const nodeAreas = node
          ? [].concat(Array.isArray(node.areas) ? node.areas : [], node.area ? [node.area] : []).filter(Boolean).join('+')
          : '';
        entryTestLog(`[定标] 落点核对=${res.state} · off=${res.off == null ? '?' : res.off} · 实际节点=${res.nodeIdx == null ? '?' : res.nodeIdx} · 节点地段=${nodeAreas || '?'} · 节点类型=${kindOf(node) || '普通'} · ${targetInfo(track)}`);
        track.done = true;
        track.failed = false;
        note = `实测定标：已进入 ${track.entryBase == null ? '?' : track.entryBase}（本来 ${track.entryK}）`;
        persist();
        return;
      }
      /* 刚进图、还没走到闪点：先留在这里等 K 真的到，
         不能一进入就把队列推下一个（否则没走到目标格就换目标了）。 */
      const liveNow = PCTLive.live();
      const left = Number(track.K) - Number(liveNow && liveNow.wildN);
      if (Number.isFinite(left) && left >= 0) {
        const patch0 = Number.isFinite(Number(res.off)) ? `第 ${Number(res.off) + 1} 片` : '落点未知';
        note = `✅ 已进入第 ${track.chId + 1} 章 · ${patch0} · 等闪点 K=${track.K} 到点（还差 ${left} 场）`;
        track.checkAt = Date.now() + 900;
        persist();
        return;
      }
      track.done = true;
      track.failed = false;
      const patch = Number.isFinite(Number(res.off)) ? `第 ${Number(res.off) + 1} 片` : '落点未知';
      note = `✅ 已进入第 ${track.chId + 1} 章 · ${patch}`;
      dlog(`本轮完成：第 ${track.chId + 1} 章 ${track.name} K=${track.K}（当前 ${liveNow && liveNow.wildN}）→ 交给队列`);
      track.checkAt = 0;
      persist();
    } catch (e) {
      note = '自动切换异常：' + (e && e.message ? e.message : e);
    } finally {
      busy = false;
      if (fireQueued) { fireQueued = false; fireNow(); }
    }
  }

  async function testTarget(routeIndex, lead, grass) {
    const data = PCTLive.data;
    if (!data || !data.live) return { ok: false, text: '实时数据未就绪，请刷新游戏页' };
    const D = globalThis.PCSP && PCSP.D;
    if (!D || !Array.isArray(D.routes)) return { ok: false, text: '路线数据未加载' };
    const idx = Number(routeIndex);
    const r = D.routes[idx];
    if (!r) return { ok: false, text: '请选择要去的城市/路线' };
    const save = data.save || {};
    const unlocked = Number(save.adv && save.adv.unlocked);
    if (!Number.isFinite(unlocked) || Number(r.ch) > unlocked) return { ok: false, text: '这个章节还没解锁' };
    const wild = Number(r.wild) || 0;
    const g = Number(grass);
    if (!wild || !Number.isFinite(g) || g < 1 || g > wild) return { ok: false, text: `第 ${g || '?'} 个草丛不存在（本路线 ${wild} 个）` };
    const chapter = D.chapters[r.ch] || {};
    let offset = 0, found = null;
    for (const step of (chapter.steps || [])) {
      if (typeof step.route !== 'number') continue;
      if (step.route === idx) { found = offset; break; }
      const rr = D.routes[step.route];
      offset += Number(rr && rr.wild) || 0;
    }
    if (found == null) return { ok: false, text: '这条路线不在目标章节的节点序列里' };
    const base = Number(data.live.wildN);
    const wait = Math.max(0, Number(lead) || 0);
    const targetOffset = found + g - 1;
    const plan = {
      id: null,
      name: `定点·${r.label || r.name}`,
      ch: r.ch, chId: r.ch,
      K: base + wait + targetOffset,
      entryK: base + wait + 1, entryShift: 1,
      restart: targetOffset + 1,
      slot: g,
      route: idx, routeName: r.label || r.name, map: r.label || r.name,
      areaName: r.label || r.name, areas: [], kind: null, kindLabel: '',
      phase: null, season: null, weather: null, tide: '', p: 1,
      manualTarget: true, targetOffset
    };
    auto = true;
    return start(plan, { test: true, lead: wait });
  }

  async function testStart(id, lead) {
    let data = PCTLive.data;
    if (!data || !data.live) return { ok: false, text: '实时数据未就绪，请刷新游戏页' };
    let plans = [];
    if (id) {
      try { await PCTLive.ensureTargets([id]); } catch (e) { /* still try */ }
      data = PCTLive.data || data;
    }
    const K = Number(data.live.wildN) + Math.max(1, Number(lead) || 15);
    if (id) {
      plans = PCSPPlans.forSpecies(data, K, id);
      if (!plans.length) return { ok: false, text: `${id} 在闪点K=${K} 没有可追踪方案` };
    } else {
      plans = PCSPPlans.atK(data, K, {});
    }
    if (!plans.length) return { ok: false, text: `闪点K=${K} 没有任何可追踪方案` };
    auto = true;
    return start(plans[0], { test: true, lead: Number(lead) || 15 });
  }

  let stopGeneration = 0;
  try {
    chrome.storage.local.get([STORAGE_KEY,'spiderRefreshResume','spiderStopAllTasksAt']).then(v => {
      if (stopGeneration) return;
      let s = v?.[STORAGE_KEY];
      if (s && (v.spiderRefreshResume === false ||
          (v.spiderStopAllTasksAt && !(s.savedAt > v.spiderStopAllTasksAt)))) {
        s = {...s, track:null, queue:[]};
        chrome.storage.local.set({[STORAGE_KEY]:s}).catch(() => {});
      }
      account = s?.account || null;
      if (s && typeof s.auto === 'boolean') auto = s.auto;
      if (s && s.track && Number.isFinite(Number(s.track.K)) && !s.track.done) {
        track = { ...s.track };
        /* 旧版持久化的 track 没有 entryShift：还没进入的按新口径补 1；
           已经进入/核对过的保留旧口径 0，避免中途改锚点。*/
        if (track.entryShift == null) {
          if (!track.restarted && track.entryBase == null && Number.isFinite(Number(track.entryK))) {
            track.entryK = Number(track.entryK) + 1;
            track.entryShift = 1;
          } else {
            track.entryShift = 0;
          }
        }
        /* 存档按入口公式版本迁移：没记版本的旧存档（公式 2 时代）入口值与当前
           公式一致，不动；记了 3（10.4.12–10.4.18）的，还没进入/锚定的回调 1 场，
           已进入/定标/已核对的不动，避免改掉已经锚定的落点。 */
        if (track.entryFormula == null) {
          track.entryFormula = ENTRY_FORMULA;
        } else if (Number(track.entryFormula) > ENTRY_FORMULA) {
          if (!track.forcedEntry && !track.restarted && track.entryBase == null && Number.isFinite(Number(track.entryK))) {
            track.entryK = Number(track.entryK) - 1;
          }
          track.entryFormula = ENTRY_FORMULA;
        }
        /* 刷新后地图详情页已经不存在；预切换阶段归零，下一拍按剩余场次重新备图。 */
        if (track.trialRetry) {
          track.trialRetry = false;
          track.done = true;
          track.failed = true;
        }
        track.prepStage = 0;
        track.nextAttempt = 0;
        track.stale = track.stale || 0;
        note = track.test
          ? `已恢复测试追踪 ${track.name}，继续执行`
          : (track.restarted ? `已恢复追踪 ${track.name}，继续核对目标节点` : `已恢复追踪 ${track.name}，继续等待切换`);
      }
      if (Array.isArray(s && s.queue)) queue = s.queue.filter(p => p && Number.isFinite(Number(p.K)))
        .map(p => {
          const q = { ...p };
          if (q.entryShift == null) {
            const ek = Number(q.entryK);
            q.entryK = Number.isFinite(ek) ? ek + 1 : q.entryK;
            q.entryShift = 1;
          }
          if (q.entryFormula == null) {
            q.entryFormula = ENTRY_FORMULA;
          } else if (Number(q.entryFormula) > ENTRY_FORMULA) {
            if (!q.forcedEntry && Number.isFinite(Number(q.entryK))) q.entryK = Number(q.entryK) - 1;
            q.entryFormula = ENTRY_FORMULA;
          }
          return q;
        }).slice(0, 20);
    }).catch(() => {}).finally(() => { restored = true; });
  } catch (e) { /* ignore */ }

  globalThis.PCTAuto = {
    start, stop, tick,
    stopAll() {
      stopGeneration++;
      queue = [];
      relayOn = false;
      feedCfg.on = false;
      this.suspend();
      return stop();
    },
    hasTargets: () => !!(track && !track.done || queue.length),
    customRemove(id, k) {
      if (busy) return {ok:false,text:"正在准备，请稍后再试"};
      if (track?.id === id && track.K === k && !track.done) return stop();
      const index = queue.findIndex(plan => Number(plan.id) === id && Number(plan.K) === k);
      return index < 0 ? {ok:false,text:"定制已失效"} : queueRemove(index);
    },
    async customAdd(plan, liveAccount) {
      if (!restored || !liveAccount || busy || preparingTeam || track?.trialRetry) return {ok:false,text:'游戏状态尚未就绪，请重试'};
      preparingTeam = true;
      const generation = stopGeneration;
      try {
        const prepared = await PCTLive.prepareEmptyTeam(liveAccount);
        if (!prepared.ok) return prepared;
        if (generation !== stopGeneration) return {ok:false,text:'已全任务中止'};
        if (!globalThis.SpiderRoadEnabled?.() || globalThis.SpiderLoopActive?.()) {
          return {ok:false,text:'五号队伍已清空，路闪当前已暂停'};
        }
        if (account !== liveAccount) { account = liveAccount; queue = []; stop(); }
        const result = trackOrQueue(plan);
        return {...result,text:'五号队伍已清空 · ' + result.text};
      } finally {
        preparingTeam = false;
      }
    }, testStart, testTarget, clearMegaBoss, checkAlignment, specialNodes, rerollSpecialNodes,
    hourlyReplan,
    queueAdd, queueRemove, queueClear, setRelay, setFeed, setFast, fastState, testFeed, queueFill,
    nodeProbe, setProbe, poolProbe, dumpNodes,
    trackOrQueue,
    debugLog,
    queueState: () => ({
      queue: queue.map(p => {
        const loc = locOf(p.ch);
        return { id: p.id, name: p.name, K: p.K, entryK: p.entryK, ch: p.ch, restart: p.restart, slot: p.slot, p: p.p, routeName: p.routeName || '', chapter: loc.chapter, region: loc.region };
      }),
      relay: relayOn,
      feed: { on: feedCfg.on, items: { ...feedCfg.items }, starfKeep: !!feedCfg.starfKeep, hintFeed: !!feedCfg.hintFeed, note: feedNote },
      feedBag: scanFeedables(),
      feedActive: (function () {
        const map = activeFeedFamilies(), out = [];
        for (const [k, fam] of Object.entries(FEED_FAMILY)) if (map[fam]) out.push(k);
        return out;
      })(),
      chainNote: chainNoteText,
      fast: fastState(),
      probe: { on: probeOn, note: probeNote }
    }),
    state: publicTrack,
    suspend() {
      if (track?.trialRetry) {
        track.trialRetry = false;
        track.done = true;
        track.failed = true;
        note = '已取消空队试图';
        persist();
      }
      void PCTLive.cancelTrial?.().catch(() => {});
      armedFor = null;
      fireQueued = false;
      void PCTLive.disarmWatch();
    },
    isActing: () => busy || !!(globalThis.SpiderRoadEnabled?.() && (auto && (track && !track.done || queue.length))),
    get auto() { return auto; },
    setAuto(v) { auto = !!v; persist(); return { ok: true, text: auto ? '自动追踪已开启' : '自动追踪已暂停' }; },
    get track() { return track; }
  };
})();
