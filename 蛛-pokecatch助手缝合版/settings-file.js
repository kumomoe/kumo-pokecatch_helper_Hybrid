// 设置导出成一个文件，再从文件导入：换手机、换浏览器、重装插件时用。
// 只带「选项」，不带存档、运行记录、登录信息和昵称。导入的文件当成外来内容：只认下面列出的名字，逐个核对类型、去掉危险字符
(() => {
  'use strict';
  // p 是开关、数字、文字，a 是名单，o 是一组设置，* 表示名单或一组都行。带 @ 的存在游戏页面，带 # 的存在面板
  const GROUPS = [
    ['外观', 'o:spiderSkinV1 a:spiderDockHiddenV2 a:spiderDockOrderV2 o:spiderFilterFolds o:mineFoldStates p:mineOrderLock p:megaFloatingLocked p:spiderSpikyPredictOpen'],
    ['页面', `p:spiderPcFilterEnabled o:spiderPcFilterItems p:spiderPcMergeEnabled p:spiderPcBaseSortEnabled p:spiderPcMegaMarkEnabled p:spiderPcNoSingleEnabled p:spiderPcTasteEnabled
      p:spiderPcRestoreOldSpritesEnabled p:spiderPcOldSpritesCustomEnabled p:spiderPcOldSpritesExcludeIds p:spiderPenFilterEnabled o:spiderPenFilterItems p:spiderPenMergeEnabled p:spiderPenBaseSortEnabled
      p:spiderPenMegaMarkEnabled p:spiderPenNoSingleEnabled p:spiderPenTasteEnabled p:spiderPenSkipFeedAnimEnabled p:spiderPenXpEtaPerVisitEnabled p:spiderBattleOptEnabled p:spiderBerryEffectEnabled
      p:spiderFamilyCaughtEnabled p:spiderFamilyJumpEnabled p:spiderGeodeNextEnabled p:spiderFriendGiftEnabled p:spiderFriendFoldEnabled p:spiderFarmStripEnabled p:spiderFestivalEnabled p:spiderFriendPageEnabled p:spiderFriendPinEnabled *:spiderFriendPinnedUids p:spiderFriendRaidEnabled
      p:spiderFriendShowEnabled p:spiderMegaAllyScale p:spiderMegaBattleScale p:spiderMegaBoxScale p:spiderMegaEnemyScale p:spiderMegaPcScale p:spiderMegaPenScale p:spiderMegaTeamScale p:spiderMineReturnEta
      p:spiderPikachuCapEnabled p:spiderSkipGeodeFxEnabled p:spiderSkipHealFxEnabled p:spiderSkipRankFxEnabled p:spiderTimelineSpritesEnabled p:spiderTowerEggArtEnabled p:spiderTowerPenEnabled
      @:spiderPcStatSort @:spiderPenStatSort @:spiderFriendCleanV1`],
    ['交换', `p:spiderTradeFilterEnabled p:spiderTradeEstimateEnabled p:spiderTradeFavEnabled p:spiderTradeFirstStageEnabled p:spiderTradeHeatEnabled p:spiderTradeKeepEnabled p:spiderTradeMarketEnabled
      p:spiderTradeRegionEnabled p:spiderTradeUncollectedEnabled p:spiderTradeVerdictEnabled p:spiderTradeRegion o:spiderTradeAuto o:spiderTradeLists`],
    ['战斗和扫荡', `p:spiderEliteActiveMode p:spiderEliteAutoBan  a:spiderEliteExclusions p:spiderEliteHideCleared p:spiderEliteHideTiers p:spiderEliteIgnoreMining p:spiderEliteLend
      p:spiderEliteLendRate p:spiderEliteRuns p:spiderEliteSkipGem p:spiderEliteStrategy p:spiderEliteSweepCatchNormal p:spiderEliteSweepCatchShiny
      a:spiderEliteSweepLeagues a:spiderEliteSweepLegends o:spiderPadV1 p:spiderEliteSweepRate p:spiderEliteSweepAnyRate p:spiderEliteSweepStreak p:spiderStoryRate p:megaAutoOptimizeRaid @:spiderTitanOrder @:spiderArceusGem`],
    ['刷取', 'a:megaBatchTargets o:spiderRaidBerryV1 *:megaQueueSort p:megaAutoConfirmReward p:megaAutoEatBerry *:megaBerryRules o:spiderLoopCustom a:spiderLoopQuests'],
    ['地下通道', `p:mineDeepMode p:mineTenDeepMode p:mineFromSlots p:mineFromTen p:mineLendSlotsEnabled p:mineLendTenEnabled a:mineManualExcludedUids *:mineManualReservedTeam p:minePaceHours p:minePaceSlots
      p:minePaceTen p:mineTempBans a:mineWantSlots a:mineWantTen p:mineXrayCapSlots p:mineXrayCapSlotsEnabled p:mineXrayCapTen p:mineXrayCapTenEnabled o:spiderMineAuto p:spiderMineUseTeam p:spiderMineCorePctV2`],
    ['异色和孵蛋', 'p:spiderEggPredictEnabled *:spiderEggPredictCols o:spiderEggKeepV1 o:spiderEggNurseV1 o:spiderPenTrainV1 o:spiderTeamTrainV1 o:spiderTrainPicksV1 a:spiderEggWishV1 p:spiderRoadPredictEnabled o:spiderRoadPlanV1 a:spiderRoadWishV1 o:spiderRoadPickSort'],
    ['培养和背包', `p:spiderPokeblockAutoSelect p:spiderPokeblockQuickMaxEnabled p:spiderSellKeep10 o:spiderCasino @:spiderGemHoldV1 #:spiderCandyMode #:spiderCandyPref #:spiderCandyRareXp
      #:spiderCandyRankedOnly #:spiderCandyShinyOnly #:spiderCandyLegendOnly #:spiderCandyTarget`],
    ['总览任务', 'o:spiderTaskQueueV1 o:spiderBerryKeepV1 o:spiderFastPage'],
    ['保活和备份', 'o:spiderKeepAliveV1 p:spiderRefreshResume p:spiderSaveBackup'],
    ['郊狼', 'o:spiderCoyoteConditions o:spiderCoyotePanel'],
  ].map(([name, list]) => ({ name, items: list.trim().split(/\s+/).map(item => { const at = item.indexOf(':'); return { kind: item.slice(0, at), key: item.slice(at + 1) }; }) }));
  const ITEMS = GROUPS.flatMap(group => group.items), BEFORE = 'spiderSettingsBefore', SAID = 'spiderSettingsSaid', MARK = 'spider-settings';
  // 这几项里有各账号自己的内容：导出时只带现在这个账号的，名字换成记号，导入时再换成当时登录的账号
  // 存在游戏页面的多半是一组设置，只有这两项不是
  const PAGE_FITS = { spiderTitanOrder: Array.isArray, spiderArceusGem: value => typeof value === 'string' };
  // 锁着垫球的那只、目标 K、留着的球和各类吃什么果，都跟着账号和进度走：不导出，导入时也留着现在这个账号自己的
  const OWN = { spiderPadV1: ['pick', 'k', 'there', 'fit', 'only', 'eats'] };
  const BY_ACCOUNT = { spiderTradeLists: 'lists', spiderGemHoldV1: 'all' };
  // 精灵编号只对同一个账号有用
  const SAME_ACCOUNT = new Set(['mineManualExcludedUids', 'mineManualReservedTeam', 'spiderFriendPinnedUids', 'spiderTradeLists', 'spiderGemHoldV1', 'spiderTrainPicksV1']);
  // 会自己跑、会花钱、有封号风险的，导入后一律先关着，由玩家自己打开
  const REST = {
    spiderTaskQueueV1: ['战斗任务', v => v.on, v => ({ ...v, on: false, account: '', doing: '' })],
    spiderMineAuto: ['地下通道自动派出', v => v.on, () => ({ on: false })],
    spiderEggKeepV1: ['孵蛋托管和每天自动许愿', v => v.on || v.wish, v => ({ ...v, on: false, wish: false, account: null })],
    spiderEggNurseV1: ['收蛋带上差不多娃娃', v => v.on, () => ({ on: false, account: null })],
    spiderTeamTrainV1: ['队伍自动练级', v => v.on, v => ({ ...v, on: false, account: null })],
    spiderPenTrainV1: ['培育屋自动练级', v => v.on, v => ({ ...v, on: false, account: null })],
    spiderTradeAuto: ['自动重挂和自动交换清单', v => v.on || v.list, v => ({ ...v, on: false, list: false, account: '' })],
    spiderBerryKeepV1: ['树果保持', v => v.on, v => ({ ...v, on: false })],
    spiderFastPage: ['不看战斗打得快', v => v.on, v => ({ ...v, on: false })],
  };

  const isPlain = value => !!value && typeof value === 'object' && !Array.isArray(value);
  const fits = (kind, value) => kind === 'p' ? ['string', 'number', 'boolean'].includes(typeof value) : kind === 'a' ? Array.isArray(value) : kind === 'o' ? isPlain(value) : kind === '*' ? Array.isArray(value) || isPlain(value) : typeof value === 'string';
  // 去掉能拼成网页代码的字符，太深太长的不要
  function scrub(value, depth = 0) {
    if (typeof value === 'string') return value.replace(/[<>"`\u0000-\u001f]/g, '').slice(0, 2000);
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
    if (typeof value === 'boolean' || value === null) return value;
    if (depth > 7) return null;
    if (Array.isArray(value)) return value.slice(0, 3000).map(item => scrub(item, depth + 1));
    if (isPlain(value)) return Object.fromEntries(Object.entries(value).slice(0, 3000).filter(([key]) => !['__proto__', 'constructor', 'prototype'].includes(key)).map(([key, item]) => [scrub(key), scrub(item, depth + 1)]));
    return null;
  }
  const parse = text => { try { return JSON.parse(text); } catch { return undefined; } };
  async function stampOf(trainer) {
    if (!trainer) return '';
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('spider|' + trainer.since + '|' + trainer.id)));
    return [...bytes.slice(0, 6)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  }
  const shared = (key, value) => OWN[key] && isPlain(value) ? Object.fromEntries(Object.entries(value).filter(([name]) => !OWN[key].includes(name))) : value;
  const ownOf = (key, now) => Object.fromEntries(OWN[key].filter(name => now?.[name] !== undefined).map(name => [name, now[name]]));
  // 浏览器存过以后会把名字重新排序，要排好再比，不然一样的也当成不一样
  const sorted = value => Array.isArray(value) ? value.map(sorted) : isPlain(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sorted(value[key])])) : value;
  const equal = (a, b) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));
  const mine = (key, who) => key.includes(who.id) && key.includes(who.since);
  function packAccount(key, value, who) {
    const field = BY_ACCOUNT[key], entry = who && Object.entries(value?.[field] || {}).find(([name]) => mine(name, who));
    if (!entry) return undefined;
    return { [field]: { [entry[0].replace(who.since, '@since').replace(who.id, '@id')]: entry[1] } };
  }
  function unpackAccount(key, value, who, now) {
    const field = BY_ACCOUNT[key], entry = who && Object.entries(isPlain(value?.[field]) ? value[field] : {})[0];
    if (!entry || !entry[0].includes('@id') || !entry[0].includes('@since')) return undefined;
    // 别的账号的名单留着不动。by 是哪一页写的记号，不能带回去，不然那一页会当成自己刚写的，不认新的
    const { by, ...rest } = isPlain(now) ? now : {};
    return { ...rest, [field]: { ...isPlain(now?.[field]) ? now[field] : {}, [entry[0].replace('@since', who.since).replace('@id', who.id)]: entry[1] } };
  }

  /* 导出：没改过的也记下名字，导入时一起改回默认，两边才会一模一样 */
  async function build(send) {
    const saved = await chrome.storage.local.get(ITEMS.filter(item => !'@#'.includes(item.kind)).map(item => item.key));
    const page = await send('mega-prefs', { op: 'read' }), who = page?.trainer || null, set = {}, plain = [], missed = [];
    for (const { kind, key } of ITEMS) {
      if (kind === '@' && !page?.items) { missed.push(key); continue; }
      let value = kind === '@' ? page.items[key] : kind === '#' ? localStorage.getItem(key) ?? undefined : saved[key];
      if (BY_ACCOUNT[key] && value !== undefined) {
        if (!who) { missed.push(key); continue; }
        value = packAccount(key, kind === '@' ? parse(value) : value, who);
        if (kind === '@' && value) value = JSON.stringify(value);
      }
      if (value === undefined || value === null || !fits(kind, value)) plain.push(key);
      else if (kind === 'o' && 'account' in value) { const { account, ...rest } = value; set[key] = rest; } // 跑着的任务会记下是哪个账号开的，不带出去
      else set[key] = shared(key, value);
    }
    const manifest = chrome.runtime.getManifest();
    return { data: { kind: MARK, format: 1, version: manifest.version_name || manifest.version, at: Date.now(), account: await stampOf(who), set, plain }, missed };
  }

  function read(text) {
    if (typeof text !== 'string' || !text.trim()) return { error: '文件是空的。' };
    if (text.length > 4e6) return { error: '文件太大，不是设置文件。' };
    const data = parse(text.trim().replace(/^\ufeff/, ''));
    if (!isPlain(data) || data.kind !== MARK || !isPlain(data.set)) return { error: '这不是「导出设置」存下来的文件。' };
    if (data.format !== 1) return { error: '这份设置是更新的版本导出的，请先更新插件。' };
    const set = {}, plain = new Set(Array.isArray(data.plain) ? data.plain : []), bad = [];
    for (const { kind, key } of ITEMS) {
      if (!Object.hasOwn(data.set, key)) continue;
      const raw = data.set[key];
      if (!fits(kind, raw)) { bad.push(key); continue; }
      // 存成文字的设置，里面还是一份 JSON，拆开来核对
      const inner = kind === '@' ? parse(raw) : undefined;
      if (kind === '@' && !(PAGE_FITS[key] || isPlain)(inner)) { bad.push(key); continue; }
      set[key] = shared(key, kind === '@' ? scrub(inner) : scrub(raw));
    }
    const groups = GROUPS.map(({ name, items }) => ({ name, n: items.filter(({ key }) => key in set).length, all: items.filter(({ key }) => key in set || plain.has(key)).length })).filter(group => group.all);
    return { set, plain, bad, groups, at: Number(data.at) || 0, version: String(data.version || '').replace(/[^\w.一-龥 -]/g, '').slice(0, 30), account: String(data.account || '').slice(0, 20) };
  }

  /* 导入前先把正在跑的都停下，等它们把自己的状态存完再写。不然停下来的那一刻，它们会把旧设置又写回来，开关和实际做的就对不上。
   * 只换外观和页面这类不会自己跑的，不用停 */
  const QUIET = new Set(['外观', '页面', '郊狼']);
  // 只有面板用的，换完重开面板就行，不用刷新游戏页
  const LOOKS = new Set(['外观']);
  // 有没有正在跑的：刷新会把它们断掉
  async function running(send) {
    const now = await send('mega-log-export', { module: 'common' }).catch(() => null);
    return Object.values(now?.running || {}).some(text => /^(正在打|开着)/.test(text));
  }
  const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
  const PICKS = 'spiderRoadPicksV1';
  async function halt(names) {
    if (names.every(name => QUIET.has(name))) return null;
    const before = await chrome.storage.local.get([...Object.keys(REST), PICKS]);
    await chrome.storage.local.set({ spiderStopAllTasksAt: Date.now() });
    await pause(1600);
    return before;
  }
  // 停下时一起关掉的，不管这次导入的有没有它，都要告诉玩家。路闪里手选的目标不该跟着没了，放回去
  async function closed(before) {
    const now = await chrome.storage.local.get(Object.keys(REST));
    if (before[PICKS] !== undefined) await chrome.storage.local.set({ [PICKS]: before[PICKS] });
    return Object.entries(REST).filter(([key, [, on]]) => before[key] && on(before[key]) && !(now[key] && on(now[key]))).map(([, [name]]) => name);
  }
  // 写完再读一遍：被旧的盖回去了就重写，最多三次。返回盖回去过几项
  async function settle(put, drop) {
    let fought = 0;
    for (let i = 0; i < 3; i++) {
      await pause(700);
      const now = await chrome.storage.local.get([...Object.keys(put), ...drop]);
      const wrong = Object.keys(put).filter(key => !equal(now[key], put[key])), extra = drop.filter(key => key in now);
      if (!wrong.length && !extra.length) break;
      fought += wrong.length + extra.length;
      if (extra.length) await chrome.storage.local.remove(extra);
      if (wrong.length) await chrome.storage.local.set(Object.fromEntries(wrong.map(key => [key, put[key]])));
    }
    return fought;
  }

  async function apply(send, file, names) {
    const page = await send('mega-prefs', { op: 'read' }), who = page?.trainer || null;
    const same = !!file.account && file.account === await stampOf(who), rested = [], put = {}, drop = [], pageItems = {};
    let n = 0, skipped = 0, pageLost = false;
    const before = await halt(names);
    for (const { items } of GROUPS.filter(group => names.includes(group.name))) for (const { kind, key } of items) {
      const has = key in file.set;
      if (!has && !file.plain.has(key)) continue;
      if (SAME_ACCOUNT.has(key) && !same) { if (has) skipped++; continue; }
      let value = has ? file.set[key] : null;
      if (BY_ACCOUNT[key]) {
        // 没有自己的名单时不动它，免得把别的账号的清掉
        if (!has) continue;
        const now = kind === '@' ? parse(page?.items?.[key] || '') : (await chrome.storage.local.get(key))[key];
        value = unpackAccount(key, value, who, now);
        if (value === undefined) continue;
      }
      if (OWN[key]) {
        const now = (await chrome.storage.local.get(key))[key], own = ownOf(key, now);
        if (has) value = { ...value, ...own };
        // 恢复默认时也只动开关
        else if (Object.keys(own).length) { put[key] = { ...now.v === undefined ? {} : { v: now.v }, ...own }; continue; }
      }
      const rest = REST[key];
      if (has && rest) { if (rest[1](value)) rested.push(rest[0]); value = rest[2](value); }
      if (kind === '@') { if (page?.items) pageItems[key] = has ? JSON.stringify(value) : null; else { pageLost = true; continue; } }
      else if (kind === '#') { if (has) localStorage.setItem(key, value); else localStorage.removeItem(key); }
      else if (has) put[key] = value;
      else drop.push(key);
      if (has) n++;
    }
    if (Object.keys(pageItems).length) await send('mega-prefs', { op: 'write', items: pageItems });
    if (drop.length) await chrome.storage.local.remove(drop);
    await chrome.storage.local.set(put);
    const fought = await settle(put, drop);
    if (before) for (const name of await closed(before)) if (!rested.includes(name)) rested.push(name);
    return { n, skipped, rested, pageLost, stopped: !!before, fought };
  }

  function setup(send, { save, copy }) {
    const byId = id => document.getElementById(id), status = byId('prefs-status'), card = byId('prefs-card'), picker = byId('prefs-file'), undo = byId('prefs-undo'), reload = byId('prefs-reload');
    const pad = value => String(value).padStart(2, '0');
    const when = at => { const d = new Date(at); return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日 ${pad(d.getHours())}:${pad(d.getMinutes())}`; };
    let file = null, off = new Set();
    const say = (text, tone = '') => { status.textContent = text; status.dataset.tone = tone; };
    const showUndo = async () => { undo.hidden = !(await chrome.storage.local.get(BEFORE).catch(() => ({})))[BEFORE]; };

    async function exportAll(toText) {
      say('正在整理设置…');
      try {
        const { data, missed } = await build(send), text = JSON.stringify(data), d = new Date();
        const name = `蛛设置-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
        const lost = missed.length ? '游戏页没有回应，自动交换清单和留着的宝石没带上，请打开游戏页再导出一次。' : '';
        if (toText) say((await copy(text) ? `已复制 ${Object.keys(data.set).length} 项设置。到另一台设备的这里点「粘贴」。` : '复制失败，请用「导出设置」。') + lost, missed.length ? 'warn' : 'ok');
        else { save(text, name); say(`已导出 ${Object.keys(data.set).length} 项，文件名「${name}」。没看到文件时，点「复制成文字」。` + lost, missed.length ? 'warn' : 'ok'); }
      } catch (error) { say('导出失败：' + String(error?.message || error), 'warn'); }
    }
    function close() { file = null; card.hidden = true; card.replaceChildren(); picker.value = ''; }
    const make = (tag, className, text) => { const node = document.createElement(tag); if (className) node.className = className; if (text != null) node.textContent = text; return node; };
    const button = (text, className, click) => { const node = make('button', className, text); node.type = 'button'; node.onclick = click; return node; };
    function open(text) {
      const found = read(text);
      if (found.error) { close(); say(found.error, 'warn'); return; }
      file = found; off = new Set(); say('');
      const chips = make('div', 'chips');
      const go = button('', 'primary', () => void run());
      const draw = () => {
        const on = file.groups.filter(group => !off.has(group.name));
        go.disabled = !on.length; go.textContent = on.length === file.groups.length ? '全部导入' : `导入选中的 ${on.length} 类`;
      };
      chips.append(...file.groups.map(group => {
        const chip = button(group.name + ' ' + group.n, 'chip', () => { if (!off.delete(group.name)) off.add(group.name); chip.setAttribute('aria-pressed', String(!off.has(group.name))); draw(); });
        chip.setAttribute('aria-pressed', 'true');
        chip.title = group.n ? `改过的 ${group.n} 项，其余 ${group.all - group.n} 项恢复默认` : '都是默认设置，导入后恢复默认';
        return chip;
      }));
      const line = make('div', 'line');
      line.append(go, button('取消', 'ghost', () => { close(); say(''); }));
      card.replaceChildren(make('p', '', (file.at ? when(file.at) + ' ' : '') + `从${file.version ? ' v' + file.version.replace(/^v/, '') : '别处'} 导出，点灭不想导入的：`), chips,
        make('p', 'quiet', '现在的设置会被换掉，换之前自动留一份，可以退回。正在跑的任务会先停下，换好以后自动刷新游戏页；只导入外观时不停任务，也不刷新。自动任务、自动许愿和自动交换导入后都是关着的，要用时您自己打开。' + (file.groups.some(group => group.name === '郊狼' && group.n) ? '郊狼的强度也会换成文件里的，启用前请先看一眼。' : '')), line);
      card.hidden = false;
      draw();
    }
    async function run() {
      const names = file.groups.map(group => group.name).filter(name => !off.has(name)), chosen = file;
      card.querySelectorAll('button').forEach(node => { node.disabled = true; });
      try {
        const { data } = await build(send);
        await chrome.storage.local.set({ [BEFORE]: JSON.stringify(data) });
        await finish(chosen, names);
      } catch (error) { say('导入失败：' + String(error?.message || error), 'warn'); }
      close();
      void showUndo();
    }
    async function finish(chosen, names, back) {
      say(names.every(name => QUIET.has(name)) ? '正在换上设置…' : '正在停下在跑的任务，再换上设置…');
      const { n, skipped, rested, pageLost, stopped, fought } = await apply(send, chosen, names);
      const told = (back ? '已退回导入前的设置。' : n ? `已导入 ${n} 项。` : '已按文件恢复成默认设置。') + (stopped ? '正在跑的任务都停下了。' : '') + (rested.length ? '这些原来开着，要您自己再打开：' + rested.join('、') + '。' : '') +
        (skipped ? `有 ${skipped} 项写的是另一个账号的精灵或好友，没有导入。` : '') + (chosen.bad.length ? `有 ${chosen.bad.length} 项内容不对，已跳过。` : '') + (pageLost ? '游戏页没打开，少数几项没导入。' : '');
      window.SpiderNote?.('panel', (back ? '退回导入前的设置' : '导入设置') + '：' + names.join('、'), { 项数: n, 停下在跑的: stopped, 改成关着的: rested, 被旧状态盖回去又重写的: fought, 跳过: skipped, 不对的: chosen.bad });
      if (names.every(name => LOOKS.has(name))) {
        await chrome.storage.local.set({ [SAID]: { text: told, at: Date.now(), look: true } });
        location.reload();
        return;
      }
      // 没停过任务的，还有在跑的就不替玩家刷新，免得断在半路
      if (!stopped && await running(send)) {
        say(told + '有任务正在跑，没有替您刷新。点下面刷新游戏页后才全部生效，在跑的任务会断。', 'ok');
        reload.hidden = false;
        return;
      }
      // 有些设置是游戏页打开时读一次的，不刷新就会一半新一半旧。正在打工厂、对战塔、联盟时不替玩家刷新
      const net = await send('mega-home-net-state').catch(() => null);
      if (net?.ready && !net.risky) {
        await chrome.storage.local.set({ [SAID]: { text: told, at: Date.now() } });
        say(told + '马上刷新游戏页，刷新后全部生效。', 'ok');
        await pause(1800);
        await send('mega-prefs', { op: 'reload' });
        return;
      }
      say(told + (net?.risky ? '您正在打工厂、对战塔或联盟，打完请点下面刷新游戏页，刷新后才全部生效。' : '请刷新游戏页，刷新后才全部生效。'), 'ok');
      reload.hidden = false;
    }
    byId('prefs-export').onclick = () => void exportAll(false);
    byId('prefs-copy').onclick = () => void exportAll(true);
    byId('prefs-import').onclick = () => picker.click();
    picker.onchange = async () => { const chosen = picker.files?.[0]; if (!chosen) return; if (chosen.size > 4e6) { say('文件太大，不是设置文件。', 'warn'); return; } open(await chosen.text()); };
    byId('prefs-paste').onclick = async () => {
      let text = '';
      try { text = await navigator.clipboard.readText(); } catch {}
      if (text.includes(MARK)) { open(text); return; }
      // 浏览器不让直接读剪贴板时，给一个框自己粘贴
      const area = make('textarea', 'prefs-text');
      area.placeholder = '把复制的设置粘贴到这里'; area.setAttribute('aria-label', '粘贴设置'); area.rows = 3;
      area.oninput = () => { if (area.value.length > 20) open(area.value); };
      card.replaceChildren(area); card.hidden = false; area.focus();
      say('');
    };
    undo.onclick = async () => {
      const saved = (await chrome.storage.local.get(BEFORE))[BEFORE], found = saved && read(saved);
      if (!found || found.error) { say('没有可以退回的设置。', 'warn'); return; }
      undo.disabled = true;
      try { await finish(found, found.groups.map(group => group.name), true); await chrome.storage.local.remove(BEFORE); } catch (error) { say('退回失败：' + String(error?.message || error), 'warn'); }
      undo.disabled = false;
      void showUndo();
    };
    reload.onclick = async () => { await send('mega-prefs', { op: 'reload' }); if (parent === window) setTimeout(() => location.reload(), 400); };
    void showUndo();
    // 导入后刷新过来的：把结果再说一遍
    void chrome.storage.local.get(SAID).then(saved => {
      if (!saved[SAID]) return;
      void chrome.storage.local.remove(SAID);
      if (Date.now() - saved[SAID].at < 600000) say(saved[SAID].text + (saved[SAID].look ? '已经换上了。' : '游戏页已经刷新，全部生效了。'), 'ok');
    }).catch(() => {});
  }
  window.SpiderSettingsFile = { setup, build, read, apply, items: ITEMS, REST };
})();
