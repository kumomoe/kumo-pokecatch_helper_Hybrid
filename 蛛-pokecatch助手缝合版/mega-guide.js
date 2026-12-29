/* 超级石获取攻略表。原路线资料来自屁嗝球，判定参数取自游戏源码。 */
(function () {
  'use strict';
  window.MEGA_GUIDE = {
    /* ── 野外掉落 16 种：击败符合条件的野生宝可梦 ── */
    venusaurite: { sec: 'wild', where: '关都 · 常青森林', foe: '妙蛙种子 / 妙蛙草 / 妙蛙花', note: '另有赠礼：选妙蛙种子时博士直接送一颗' },
    blastoisinite: { sec: 'wild', where: '关都 · 1号道路 / 金球大桥', cond: '下雨（雷暴不算）', foe: '杰尼龟 / 卡咪龟 / 水箭龟', note: '另有赠礼：选杰尼龟时博士直接送一颗' },
    'charizardite-x': { sec: 'wild', where: '关都 · 3号道路 / 9号道路', cond: '夜晚', foe: '小火龙 / 火恐龙 / 喷火龙', note: 'X / Y 共用一次判定，掉落时只出其中一颗；选小火龙时两颗任选一颗' },
    'charizardite-y': { sec: 'wild', where: '关都 · 3号道路 / 9号道路', cond: '夜晚', foe: '小火龙 / 火恐龙 / 喷火龙', note: 'X / Y 共用一次判定，掉落时只出其中一颗；选小火龙时两颗任选一颗' },
    beedrillite: { sec: 'wild', where: '关都 · 常青森林', cond: '白天', foe: '独角虫 / 铁壳蛹 / 大针蜂' },
    pinsirite: { sec: 'wild', where: '城都 · 自然公园；关都、丰缘 · 狩猎地带', cond: '白天', foe: '凯罗斯' },
    scizorite: { sec: 'wild', where: '城都 · 自然公园', cond: '白天', foe: '飞天螳螂 / 巨钳螳螂' },
    heracronite: { sec: 'wild', where: '城都 · 33号道路 / 42号道路', cond: '白天', foe: '赫拉克罗斯' },
    houndoominite: { sec: 'wild', where: '不限地点', cond: '夜晚（室内也可以）', foe: '戴鲁比 / 黑鲁加' },
    tyranitarite: { sec: 'wild', where: '不限地点', foe: '幼基拉斯 / 沙基拉斯 / 班基拉斯' },
    sceptilite: { sec: 'wild', where: '丰缘 · 101号道路 / 119号道路', foe: '木守宫 / 森林蜥蜴 / 蜥蜴王' },
    blazikenite: { sec: 'wild', where: '丰缘 · 102-103号道路', cond: '夜晚', foe: '火稚鸡 / 力壮鸡 / 火焰鸡' },
    swampertite: { sec: 'wild', where: '丰缘 · 104号道路', cond: '下雨（雷暴不算）', foe: '水跃鱼 / 沼跃鱼 / 巨沼怪' },
    mawilite: { sec: 'wild', where: '不限地点', foe: '大嘴娃' },
    aggronite: { sec: 'wild', where: '丰缘 · 石之洞窟', foe: '可可多拉 / 可多拉 / 波士可多拉' },
    lopunnite: { sec: 'wild', where: '神奥 · 互动广场 / 花苑花田', foe: '卷卷耳 / 长耳兔' },

    /* ── 定点遭遇 6 种：带齐指定宝可梦后探索，同种两次判定至少隔 15 场战斗 ── */
    gengarite: { sec: 'spot', where: '关都 · 宝可梦塔', team: '耿鬼' },
    ampharosite: { sec: 'spot', where: '城都 · 浅葱灯塔', team: '电龙' },
    medichamite: { sec: 'spot', where: '丰缘 · 送神山山顶', cond: '起雾', team: '恰雷姆' },
    cameruptite: { sec: 'spot', where: '丰缘 · 112号道路', cond: '大晴天', team: '喷火驼' },
    banettite: { sec: 'spot', where: '丰缘 · 送神山山顶', cond: '夜晚', team: '诅咒娃娃' },
    galladite: { sec: 'spot', where: '神奥 · 209号道路', team: '艾路雷朵和沙奈朵须同时在队' },

    /* ── 章节任务 10 种：按章节、地点、天气找超级团体战 ── */
    pidgeotite: { sec: 'chapter', rate: '超级团体战', chap: '灰色徽章', where: '关都 · 1号道路 / 2号道路', cond: '狂风' },
    slowbronite: { sec: 'chapter', rate: '超级团体战', chap: '粉红徽章', where: '关都 · 12-13号道路', cond: '下雨' },
    gyaradosite: { sec: 'chapter', rate: '超级团体战', chap: '愤怒之湖', where: '城都 · 愤怒之湖', cond: '雷暴' },
    manectite: { sec: 'chapter', rate: '超级团体战', chap: '发电徽章', where: '丰缘 · 110号道路', cond: '雷暴' },
    sharpedonite: { sec: 'chapter', rate: '超级团体战', chap: '心灵徽章', where: '丰缘 · 124号道路', cond: '下雨' },
    altarianite: { sec: 'chapter', rate: '超级团体战', chap: '烟囱山', where: '丰缘 · 114号道路', cond: '狂风' },
    absolite: { sec: 'chapter', rate: '超级团体战', chap: '羽毛徽章', where: '丰缘 · 120号道路', cond: '雷暴' },
    glalitite: { sec: 'chapter', rate: '超级团体战', chap: '送神山', where: '丰缘 · 送神山山顶', cond: '下雪' },
    lucarionite: { sec: 'chapter', rate: '超级团体战', chap: '植物徽章', where: '卡洛斯 · 精练之塔', note: '普通版由剧情赠送；打赢可尔妮拿异色（闪光）版' },
    abomasite: { sec: 'chapter', rate: '超级团体战', chap: '冰河徽章', where: '神奥 · 216号道路 / 217号道路', cond: '暴风雪' },

    /* ── 其他途径 10 种 ── */
    aerodactylite: { sec: 'other', way: '开启至尊晶洞', cond: '地下第 150 层起可获得晶洞' },
    steelixite: { sec: 'other', way: '开启至尊晶洞', cond: '地下第 150 层起可获得晶洞' },
    sablenite: { sec: 'other', way: '开启至尊晶洞', cond: '地下第 150 层起可获得晶洞' },
    gardevoirite: { sec: 'other', rate: '仓库满阶', cond: '对应家族升至第 5 阶', way: '地下 / 仓库结算领取' },
    salamencite: { sec: 'other', rate: '仓库满阶', cond: '对应家族升至第 5 阶', way: '地下 / 仓库结算领取' },
    garchompite: { sec: 'other', rate: '仓库满阶', cond: '对应家族升至第 5 阶', way: '地下 / 仓库结算领取' },
    kangaskhanite: { sec: 'other', rate: '培育屋', way: '在培育屋孵化袋兽的蛋', cond: '奖励按孵出的袋兽是否异色发对应版本' },
    audinite: { sec: 'other', rate: '培育屋', way: '只要在点开蛋的那一刻，差不多娃娃在培育屋里，就会计入进度。', emphasis: '点开蛋的那一刻' },
    alakazite: { sec: 'other', rate: '游戏城', way: '游戏城推币机第一档奖品' },
    metagrossite: { sec: 'other', rate: '对战塔', way: '对战塔第 165 层（普通）/ 第 200 层（异色）' }
  };
  const data=window.MegaSources;
  const guide=window.MEGA_GUIDE;
  const percent=value=>Math.round(value*10000)/100+'%';
  for(const rule of data.wild){
    const keys=[].concat(rule.gem);
    for(const key of keys)guide[key].rate=(keys.length>1?'共用 ':'')+percent(rule.rate);
  }
  for(const rule of data.spots)guide[rule.gem].rate=percent(data.mega.spotRate);
  for(const key of data.mega.geodes.KEYS){
    const rate=percent(data.mega.geodes.RATE);
    guide[key].rate='共用 '+rate;
    guide[key].note='三种地下进化石共用一个 '+rate+' 奖池，开出时只得其一';
  }
  guide.audinite.cond='累计孵化 '+data.mega.nurseGoal+' 枚，按差不多娃娃的普通／异色发石，蛋的颜色不限';

  /* 每颗石头归到哪个地区（「其他途径」那些也按章节/宝可梦所在地并回地区，方便按地区筛） */
  window.MEGA_REGION = {
    venusaurite: 'kanto', blastoisinite: 'kanto', 'charizardite-x': 'kanto', 'charizardite-y': 'kanto',
    beedrillite: 'kanto', pidgeotite: 'kanto', alakazite: 'kanto', slowbronite: 'kanto',
    gengarite: 'kanto', kangaskhanite: 'kanto', pinsirite: 'kanto', aerodactylite: 'kanto',
    gyaradosite: 'johto', scizorite: 'johto', heracronite: 'johto', houndoominite: 'johto',
    tyranitarite: 'johto', ampharosite: 'johto', steelixite: 'johto',
    sceptilite: 'hoenn', blazikenite: 'hoenn', swampertite: 'hoenn', mawilite: 'hoenn',
    aggronite: 'hoenn', medichamite: 'hoenn', manectite: 'hoenn', sharpedonite: 'hoenn',
    altarianite: 'hoenn', absolite: 'hoenn', glalitite: 'hoenn', sablenite: 'hoenn',
    gardevoirite: 'hoenn', salamencite: 'hoenn', metagrossite: 'hoenn',
    lopunnite: 'sinnoh', galladite: 'sinnoh', garchompite: 'sinnoh', abomasite: 'sinnoh',
    audinite: 'unova', lucarionite: 'kalos'
  };
})();
