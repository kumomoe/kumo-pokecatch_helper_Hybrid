// 日志按功能分：每一项叫什么、有哪些设置、导出时向游戏页要什么、附带存档的哪几部分。面板和游戏页共用这一张表
globalThis.SpiderLogMap = (() => {
  'use strict';
  /* set：插件存储里属于它的设置；ask：导出时照面板的样子问一遍，得到的就是那一页当时显示的内容；hooks：任务的状态；
   * local：存在游戏页的小记录；save：存档里要看的部分 */
  const ask = (type, more) => ({ type, ...more });
  const GROUPS = [
    ['总览', [
      ['tasks', '战斗任务', { set: /^spider(TaskQueueV1|FarmTeam)$/, ask: [ask('mega-tasks')], hooks: ['daily', 'titan', 'arceus', 'road', 'mega', 'sweep', 'quest', 'rotom', 'loop'] }],
      ['daily', '一键日常', { set: /^spider(TaskQueueV1|DailyPending|FactorySwitch.*)$/, hooks: ['daily'], ask: [ask('mega-tasks')], pick: ['daily', 'dailyOn', 'dailyReady', 'raidDone', 'borrow'], save: ['candy', 'bloc'] }],
      ['raid', '每日团闪', { set: /^spiderPadV1$/, ask: [ask('mega-daily-raid')], main: ['boss-state'], pick: 'raid', local: ['spiderRaidByHand', 'spiderBossPicked'], save: ['eventTeams'] }],
      ['fast', '不看战斗打得快', { set: /^spiderFast/, hooks: ['fast'], main: ['fast-state'] }],
      ['berry', '树果保持', { set: /^spiderBerryKeep/, hooks: ['berry'], ask: [ask('mega-home-berries')], save: ['buffs', 'items'] }],
      ['home', '收益和今日待办', { ask: [ask('mega-home-income'), ask('mega-home-todo')] }],
    ]],
    ['战斗', [
      ['elite', '配队模拟', { set: /^spiderElite(?!Sweep|PrepUndo|TempBans)|^megaVerifiedStaticBuild$/, save: ['elite', 'eliteLeague', 'eventTeams', 'tower'] }],
      ['sweep', '一键扫荡', { set: /^spider(Elite(?!PrepUndo)|PadV1|SweepTeam)/, ask: [ask('mega-pad', { op: 'solo' })], hooks: ['sweep'], save: ['elite', 'eliteLeague', 'legTries', 'eventTeams'] }],
      ['pad', '垫球', { set: /^spiderPad/, ask: [ask('mega-pad', { op: 'solo' }), ask('mega-pad', { op: 'here' })], local: ['spiderPadSpeed', 'spiderPadLock'], save: ['bossN', 'legTries', 'buffs'] }],
      ['boss', '限时首领', { hooks: ['titan', 'arceus'], ask: [ask('mega-limit')], local: ['spiderTitanOrder', 'spiderArceusGem', 'spiderPadLock'], save: ['elite', 'wb', 'eventTeams'] }],
      ['story', '主线', { set: /^spiderStory/, save: ['gyms', 'league'] }],
      ['ban', '禁用技能', { set: /^spider(Ban|EliteAutoBan|EliteTempBans|UgTempBans)/, ask: [ask('mega-ban-list')] }],
    ]],
    ['刷取', [
      ['mega', 'Mega 石', { set: /^(mega(Auto|Batch|Berry|Compact|Queue)|spiderRaidBerry)/, farm: ['message', 'job', 'queue', 'berry', 'keptTeam', 'raids', 'predict'], hooks: ['mega'], save: ['mega', 'wildN', 'buffs', 'team', 'link', 'roam', 'items'] }],
      ['loop', '定点循环', { set: /^spiderLoopCustom/, ask: [ask('mega-loop-status')], hooks: ['loop'], save: ['wildN'] }],
      ['quest', '任务道具', { set: /^spiderLoopQuests/, ask: [ask('mega-loop-status')], hooks: ['quest'], save: ['wildN', 'items'] }],
      ['rotom', '洛托姆', { ask: [ask('mega-loop-status')], hooks: ['rotom'], save: ['wildN', 'rotomForms'] }],
    ]],
    ['地下', [
      ['mine', '地下通道排班', { set: /^(mine(?!.*Day)|spiderMine(?!Day))/, debug: true }],
      ['mineAuto', '地下自动派出', { set: /^spiderMine(Auto|UseTeam)$|^mine(Want|Pace|From|Lend)/, hooks: ['mine'], save: ['under'] }],
    ]],
    ['异色', [
      ['eggs', '蛋和许愿预测', { set: /^spider(EggPredict|HouseTab)/, ask: [ask('mega-egg-read')], pick: ['state', 'cells', 'plan', 'wish', 'pace', 'turns', 'error'], save: ['pension', 'wish'] }],
      ['pen', '孵蛋托管', { set: /^spiderEgg(?!Predict|Got)/, ask: [ask('mega-egg-read')], drop: ['cells', 'wish', 'turns', 'got', 'hot'], parents: true, hooks: ['egg'], save: ['pension', 'team', 'eventTeams', 'wildN'] }],
      ['road', '路闪', { set: /^(spiderRoad(?!Trial)|pct)/, ask: [ask('mega-road-read')], road: true, hooks: ['road'], save: ['wildN', 'buffs', 'team'] }],
      ['dex', '闪光图鉴', { set: /^spiderDex/, ask: [ask('mega-dex-read')] }],
      ['special', '特殊预测', { set: /^spider(Spiky|TowerEgg)/, ask: [ask('mega-spiky-pichu')], save: ['pension', 'tower'] }],
    ]],
    ['培养', [
      ['candy', '喂糖', { set: /^spiderCandy/, ask: [ask('mega-candy-state')], save: ['candy', 'items'] }],
      ['team', '队伍自动练级', { set: /^spider(TeamTrain|TrainPicks)/, ask: [ask('mega-train-read')], hooks: ['team'], save: ['team', 'road'] }],
      ['penTrain', '培育屋自动练级', { set: /^spider(PenTrain|TrainPicks|EggKeepV1)/, ask: [ask('mega-train-read')], parents: true, hooks: ['train'], save: ['pension', 'team'] }],
      ['craft', '宝石合成和升阶', { set: /^spiderCraft/, ask: [ask('mega-craft-status'), ask('mega-home-gem-list')], local: ['spiderGemHoldV1'], save: ['under.gems'] }],
      ['pokeblock', '方块口味', { set: /^spiderPokeblock/, ask: [ask('mega-pokeblock', { options: { op: 'roster' } })], save: ['tastes', 'bloc', 'items'] }],
    ]],
    ['交换和好友', [
      ['trade', '自动重挂', { set: /^spiderTradeAuto/, hooks: ['trade'], save: ['money'] }],
      ['tradeList', '自动交换清单', { set: /^spiderTrade(Auto|Lists)/, hooks: ['tradeList'], save: ['money'] }],
      ['tradePage', '交换页面', { set: /^spiderTrade(?!Auto|Lists)/, marks: true }],
      ['friend', '好友和亲友优化', { set: /^spiderFriend(?!PinnedUids|GiftV1|CleanV1)/, marks: true }],
    ]],
    ['背包', [
      ['sell', '卖道具', { set: /^spiderSell/, ask: [ask('mega-sell-status')], save: ['items', 'money'] }],
      ['casino', '游戏城', { set: /^spiderCasino/, farm: ['slot'], save: ['casino', 'money'] }],
    ]],
    ['插件', [
      ['filter', '页面优化', { set: /^spider(Pc|Pen(?!Train)|Filter|Family|Battle|Berry(?!Keep)|Timeline|Mega\w+Scale|MineReturnEta|Skip|Pikachu|Geode|Farm(?!Team)|Festival|Tower)/, marks: true }],
      ['panel', '面板和外观', { set: /^(megaFloating|megaOpenModule|megaReleaseNotes|spider(Skin|Dock|Rail|SettingsBefore\b))/ }],
      ['keep', '保活和接续', { set: /^spider(KeepAlive|RefreshResume|AutoReloads|StopAllTasksAt|ReloadAfterUpdate)/, ask: [ask('mega-home-keep-status')], main: ['net-state'] }],
      ['backup', '存档备份', { set: /^spiderSaveBackup/, backup: true }],
      ['predict', '预测校验和规则核对', { set: /^(spiderPredictCheck|megaVerifiedStaticBuild|spiderCompat)/, ask: [ask('mega-predict-status'), ask('mega-verify')] }],
      ['update', '插件更新', { set: /^spiderUpdate(?!rDB)/ }],
      ['coyote', '郊狼联动', { set: /^spiderCoyote(?!Script)/, ask: [ask('mega-coyote-status')] }],
    ]],
  ].map(([name, items]) => ({ name, items: items.map(([key, label, more]) => ({ key, name: label, ...more })) }));
  const ITEMS = GROUPS.flatMap(group => group.items), byKey = new Map(ITEMS.map(item => [item.key, item]));
  // 里面有好友、连接地址，或者是另存的大文件：什么时候都不导出
  const PRIVATE = /^spider(ActivityLogV1|FriendPinnedUids|FriendGiftV1|FriendCleanV1|CoyoteScript|SettingsBefore|UpdaterDB|RoadTrial.*|MineDay.*|Online.*|UgSaved.*|IncomeV1)$|^mine.*Day/;
  // 插件自己一直在写的，不算玩家改设置
  const BUSY = /(Log|Run|Pace|Stay|Loans|Got|Turn|Ledger|Last|Pending|Resume|Income|Kept|Check|Rect|View|Dock|Locked|Sheet|HouseTab|OpenModule|Reminder|Mirror|State|Team|Before|Build|Reloads|Update|Test|Picks|Confirmed_.*|Cols|At)(V?\d+)?$|^spider(TaskQueue|MineAuto|DockLast|UgSaved)/;

  // 面板发来的每个请求算哪个功能
  function ownerOf(request, sweeping) {
    const { type = '', op, options } = request || {}, is = test => test.test(type);
    if (type === 'mega-tasks') return op === 'daily' ? 'daily' : op === 'fast' ? 'fast' : op === 'back' ? ({ mine: 'mineAuto', egg: 'pen', train: 'penTrain', team: 'team', trade: 'trade', tradeList: 'tradeList', berry: 'berry', fast: 'fast' })[request.key] || 'tasks' : 'tasks';
    if (type === 'mega-pad') return 'pad';
    if (type === 'mega-limit') return 'boss';
    if (type === 'mega-daily-raid') return 'raid';
    if (is(/^mega-loop/)) return request.mode === 'quest' ? 'quest' : request.mode === 'rotom' ? 'rotom' : 'loop';
    if (is(/^mega-(elite|zone)/)) return sweeping ? 'sweep' : 'elite';
    if (type === 'mega-egg-wish-now') return 'eggs';
    if (type === 'mega-egg-train-action') return 'penTrain';
    const rule = [[/^mega-sweep/, 'sweep'], [/^mega-story/, 'story'], [/^mega-(casino|slot|home-casino)/, 'casino'], [/^mega-mine-/, 'mine'], [/^mega-pokeblock/, 'pokeblock'], [/^mega-(craft|home-gem)/, 'craft'], [/^mega-sell/, 'sell'],
      [/^mega-(candy|home-candy)/, 'candy'], [/^mega-ban/, 'ban'], [/^mega-road/, 'road'], [/^mega-spiky/, 'special'], [/^mega-egg/, 'pen'], [/^mega-train/, 'team'], [/^mega-dex/, 'dex'], [/^mega-prefs/, 'panel'],
      [/^mega-coyote/, 'coyote'], [/^mega-(predict|verify)/, 'predict'], [/^mega-home-tower/, 'filter'], [/^mega-home-(berries|berry)/, 'berry'], [/^mega-home-keep/, 'keep'], [/^mega-home/, 'home'], [/^mega-(log|frame|status|overview)/, ''], [/^mega-/, 'mega']].find(([test]) => is(test));
    return rule?.[1] || '';
  }
  // 以前的记录只分了大类，按内容归到现在的功能里
  function oldOwner(key, text = '') {
    if (byKey.has(key) && !['home', 'elite', 'trade', 'filter', 'tasks', 'daily'].includes(key)) return key;
    const rules = {
      home: [[/垫球/, 'pad'], [/每日团闪/, 'raid'], [/阿尔宙斯|超级团体战/, 'boss'], [/糖果工厂|方块首领/, 'daily'], [/^战斗任务/, 'tasks'], [/不看战斗/, 'fast'], [/树果保持|^补了一个/, 'berry'], [/备份/, 'backup'], [/mega-home/, 'home'], [/./, 'keep']],
      egg: [[/^队伍练级/, 'team'], [/^自动练级|train/, 'penTrain'], [/spiky/, 'special'], [/road|路闪/, 'road'], [/./, 'pen']],
      filter: [[/自动重挂/, 'trade']], elite: [[/sweep/, 'sweep']], daily: [[/raid/, 'raid'], [/./, 'tasks']],
    };
    return rules[key]?.find(([test]) => test.test(text))?.[1] || (byKey.has(key) ? key : 'panel');
  }
  // 设置改了哪几样，写成一句话。太长的只写名字
  const brief = value => { const text = JSON.stringify(value); return text === undefined ? '默认' : text.length > 80 ? text.slice(0, 78) + '…' : text; };
  function changed(before, after) {
    const plain = value => !!value && typeof value === 'object' && !Array.isArray(value);
    if (JSON.stringify(before) === JSON.stringify(after)) return '';
    if (!plain(before) || !plain(after)) return brief(before) + ' → ' + brief(after);
    return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(key => key !== 'account' && key !== 'doing' && JSON.stringify(before[key]) !== JSON.stringify(after[key])).slice(0, 8).map(key => key + ' ' + brief(before[key]) + ' → ' + brief(after[key])).join('，');
  }
  // 名字像插件自己写的、其实是玩家改的；几个功能都用到的设置，改动记在哪一份
  const CHOSEN = /^(spider(RefreshResume|EggPredictCols|TrainPicksV1|TaskQueueV1|MineAuto|MineUseTeam)|mineManualReservedTeam|megaFloatingLocked)$/;
  const OWNER = { spiderPadV1: 'pad', spiderMineAuto: 'mineAuto', spiderMineUseTeam: 'mineAuto' };
  const settingOwner = key => PRIVATE.test(key) || BUSY.test(key) && !CHOSEN.test(key) ? '' : OWNER[key] || (ITEMS.find(item => item.set?.test(key))?.key || '');
  return { GROUPS, ITEMS, PRIVATE, at: key => byKey.get(key), ownerOf, oldOwner, changed, settingOwner };
})();
