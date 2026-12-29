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
    ['战斗和扫荡', `p:spiderEliteActiveMode p:spiderEliteAutoBan p:spiderEliteCatchMethod a:spiderEliteExclusions p:spiderEliteHideCleared p:spiderEliteHideTiers p:spiderEliteIgnoreMining p:spiderEliteLend
      p:spiderEliteLendRate *:spiderElitePrepWant p:spiderEliteRuns p:spiderEliteSkipGem p:spiderEliteStrategy p:spiderEliteSweepBerry p:spiderEliteSweepCatchNormal p:spiderEliteSweepCatchShiny
      a:spiderEliteSweepLeagues a:spiderEliteSweepLegends p:spiderEliteSweepRaid p:spiderEliteSweepRate p:spiderEliteSweepAnyRate p:spiderEliteSweepStreak p:spiderOfflineGap p:spiderOfflineWait p:spiderStoryRate p:megaAutoOptimizeRaid`],
    ['刷取', 'a:megaBatchTargets *:megaQueueSort p:megaAutoConfirmReward p:megaAutoEatBerry *:megaBerryRules o:spiderLoopCustom a:spiderLoopQuests'],
    ['地下通道', `p:mineDeepMode p:mineTenDeepMode p:mineFromSlots p:mineFromTen p:mineLendSlotsEnabled p:mineLendTenEnabled a:mineManualExcludedUids *:mineManualReservedTeam p:minePaceHours p:minePaceSlots
      p:minePaceTen p:mineTempBans a:mineWantSlots a:mineWantTen p:mineXrayCapSlots p:mineXrayCapSlotsEnabled p:mineXrayCapTen p:mineXrayCapTenEnabled o:spiderMineAuto p:spiderMineComputeCorePct`],
    ['异色和孵蛋', 'p:spiderEggPredictEnabled p:spiderEggPredictDocked *:spiderEggPredictCols o:spiderEggKeepV1 o:spiderPenTrainV1 o:spiderEggNurseV1 o:spiderTeamTrainV1 o:spiderTrainPicksV1 a:spiderEggWishV1 p:spiderRoadPredictEnabled o:spiderRoadPlanV1 a:spiderRoadWishV1 o:spiderRoadPickSort'],
    ['培养和背包', `p:spiderPokeblockAutoSelect p:spiderPokeblockQuickMaxEnabled p:spiderSellKeep10 o:spiderCasino @:spiderGemHoldV1 #:spiderCandyMode #:spiderCandyPref #:spiderCandyRareXp
      #:spiderCandyRankedOnly #:spiderCandyShinyOnly #:spiderCandyLegendOnly #:spiderCandyTarget`],
    ['总览任务', 'o:spiderTaskQueueV1 o:spiderBerryKeepV1 o:spiderFastPage o:spiderTitanAway o:spiderRaidAway'],
    ['保活和备份', 'o:spiderKeepAliveV1 p:spiderRefreshResume p:spiderSaveBackup'],
    ['郊狼', 'o:spiderCoyoteConditions o:spiderCoyotePanel'],
  ].map(([name, list]) => ({ name, items: list.trim().split(/\s+/).map(item => { const at = item.indexOf(':'); return { kind: item.slice(0, at), key: item.slice(at + 1) }; }) }));
  const ITEMS = GROUPS.flatMap(group => group.items), BEFORE = 'spiderSettingsBefore', MARK = 'spider-settings';
  // 这几项里有各账号自己的内容：导出时只带现在这个账号的，名字换成记号，导入时再换成当时登录的账号
  const BY_ACCOUNT = { spiderTradeLists: 'lists', spiderGemHoldV1: 'all' };
  // 精灵编号只对同一个账号有用
  const SAME_ACCOUNT = new Set(['mineManualExcludedUids', 'mineManualReservedTeam', 'spiderFriendPinnedUids', 'spiderTradeLists', 'spiderGemHoldV1', 'spiderTrainPicksV1']);
  // 会自己跑、会花钱、有封号风险的，导入后一律先关着，由玩家自己打开
  const REST = {
    spiderTaskQueueV1: ['战斗任务', v => v.on, v => ({ ...v, on: false, account: '', doing: '' })],
    spiderMineAuto: ['地下通道自动派出', v => v.on, () => ({ on: false })],
    spiderEggKeepV1: ['孵蛋托管', v => v.on, v => ({ ...v, on: false, account: null })],
    spiderTeamTrainV1: ['队伍自动练级', v => v.on, v => ({ ...v, on: false, account: null })],
    spiderEggNurseV1: ['收蛋带上差不多娃娃', v => v.on, () => ({ on: false, account: null })],
    spiderPenTrainV1: ['培育屋自动练级', v => v.on, v => ({ ...v, on: false, account: null })],
    spiderTradeAuto: ['自动重挂和自动交换清单', v => v.on || v.list, v => ({ ...v, on: false, list: false, account: '' })],
    spiderBerryKeepV1: ['树果保持', v => v.on, v => ({ ...v, on: false })],
    spiderFastPage: ['不看战斗打得快', v => v.on, v => ({ ...v, on: false })],
    spiderEliteCatchMethod: ['扫荡离线抓', v => v === 'offline', () => 'online'],
    spiderTitanAway: ['超级团体战离线抓', v => v.on, () => ({ on: false, both:true })],
    spiderRaidAway: ['每日团闪离线抓', v => v.on, () => ({ on: false })],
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
  const mine = (key, who) => key.includes(who.id) && key.includes(who.since);
  function packAccount(key, value, who) {
    const field = BY_ACCOUNT[key], entry = who && Object.entries(value?.[field] || {}).find(([name]) => mine(name, who));
    if (!entry) return undefined;
    return { [field]: { [entry[0].replace(who.since, '@since').replace(who.id, '@id')]: entry[1] } };
  }
  function unpackAccount(key, value, who, now) {
    const field = BY_ACCOUNT[key], entry = who && Object.entries(isPlain(value?.[field]) ? value[field] : {})[0];
    if (!entry || !entry[0].includes('@id') || !entry[0].includes('@since')) return undefined;
    // 别的账号的名单留着不动
    return { ...now, [field]: { ...isPlain(now?.[field]) ? now[field] : {}, [entry[0].replace('@since', who.since).replace('@id', who.id)]: entry[1] } };
  }

  /* 导出：没改过的也记下名字，导入时一起改回默认，两边才会一模一样 */
  async function build(send) {
    const titan = window.MegaStoneRules.titanAway;
    const saved = await chrome.storage.local.get([...ITEMS.filter(item => !'@#'.includes(item.kind)).map(item => item.key),titan.legacy]);
    if (saved[titan.key] || saved[titan.legacy]) {
      const {on,at} = titan.read(saved);
      saved[titan.key] = {on,at,both:true};
    }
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
      else set[key] = value;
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
      if (kind === '@' && !isPlain(inner)) { bad.push(key); continue; }
      set[key] = kind === '@' ? scrub(inner) : scrub(raw);
    }
    // 兼容只有普通捕捉选项的旧备份。离线功能导入后仍须手动开启。
    if (!set.spiderTitanAway && isPlain(data.set.spiderTitanNormalAway)) set.spiderTitanAway = {on:data.set.spiderTitanNormalAway.on === true};
    const groups = GROUPS.map(({ name, items }) => ({ name, n: items.filter(({ key }) => key in set).length, all: items.filter(({ key }) => key in set || plain.has(key)).length })).filter(group => group.all);
    return { set, plain, bad, groups, at: Number(data.at) || 0, version: String(data.version || '').replace(/[^\w.一-龥 -]/g, '').slice(0, 30), account: String(data.account || '').slice(0, 20) };
  }

  async function apply(send, file, names) {
    const page = await send('mega-prefs', { op: 'read' }), who = page?.trainer || null;
    const same = !!file.account && file.account === await stampOf(who), rested = [], put = {}, drop = [], pageItems = {};
    let n = 0, skipped = 0, pageLost = false;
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
    return { n, skipped, rested, pageLost };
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
        make('p', 'quiet', '现在的设置会被换掉，换之前自动留一份，可以退回。自动任务、自动交换和离线抓导入后都是关着的，要用时您自己打开。' + (file.groups.some(group => group.name === '郊狼' && group.n) ? '郊狼的强度也会换成文件里的，启用前请先看一眼。' : '')), line);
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
      const { n, skipped, rested, pageLost } = await apply(send, chosen, names);
      say((back ? '已退回导入前的设置。' : `已导入 ${n} 项。`) + '刷新游戏页后全部生效。' + (rested.length ? '这些原来开着，要您自己再打开：' + rested.join('、') + '。' : '') +
        (skipped ? `有 ${skipped} 项写的是另一个账号的精灵或好友，没有导入。` : '') + (chosen.bad.length ? `有 ${chosen.bad.length} 项内容不对，已跳过。` : '') + (pageLost ? '游戏页没打开，少数几项没导入。' : ''), 'ok');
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
  }
  window.SpiderSettingsFile = { setup, build, read, apply, items: ITEMS, REST };
})();
