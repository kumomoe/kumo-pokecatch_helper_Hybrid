(() => {
  'use strict';

  const site=new URL(typeof chrome!=='undefined'&&chrome.runtime?.getURL?chrome.runtime.getURL('elite-engine/'):'./elite-engine/',location.href);
  let assets;
  let line=Promise.resolve();

  async function load(){
    const module=file=>import(new URL('js/'+file,site).href);
    async function json(file){
      const response=await fetch(new URL('data/'+file,site));
      if(!response.ok)throw Error('站点数据加载失败 '+response.status);
      return response.json();
    }
    // 引擎只编译一次，几条线程共用；编译不了就让线程自己去读
    const compiled=(async()=>WebAssembly.compileStreaming(fetch(new URL('wasm/pokecatch_engine.wasm',site))))().catch(()=>null);
    const [utils,modes,box,engine,worker,polisher,raw,reach,wasmModule]=await Promise.all([
      module('utils.js'),module('modes.js'),module('custom_box.js'),module('custom_engine.js'),module('worker_pool.js'),module('squad-polish.js'),
      json('game_data.json'),json('reachability_battles.json'),compiled
    ]);
    // 首领的狂怒：队员倒下以后，剩的人越少攒得越快（RAGE_TEAM）。核心没有这条，一直按六个人都在算，快打输时胜率会高出两成。
    // 用小一格的上限来抵：和真游戏对了 87 组，平均误差从 0.14 降到 0.07，稳赢和稳输的不受影响
    for(const rule of [raw.config?.LEGEND_ZONE,raw.legend_zones?.defaults])if(rule?.RAGE_TEAM&&rule.RAGE===8)rule.RAGE=7;
    const gameData=utils.indexGameData(raw);
    const legendFights=(reach.legend_fights||[]).filter(fight=>fight.elite_template||(fight.zone_id>=64901&&fight.zone_id<=64904));
    const megaZoneFights=reach.mega_zone_fights||[];
    const arceusFight=(reach.legend_fights||[]).find(fight=>fight.foe_id===493)||null;
    // 电脑最多 3 条线程，手机最多 2 条
    const phone=typeof matchMedia==='function'&&matchMedia('(pointer:coarse)').matches;
    const threads=Math.min(worker.resolveDefaultWorkerCount(),phone?2:3);
    const workerPool=new worker.EngineWorkerPool(threads,{gameDataBytes:worker.buildSlimEngineDataBytes(raw),wasmModule});
    return {modes,box,engine,polish:polisher.polish,gameData,legendFights,megaZoneFights,arceusFight,reach,workerPool,meta:raw.meta};
  }

  function buildListPayload({modes,gameData,legendFights,megaZoneFights,arceusFight,reach,meta}){
    const key=fight=>fight.zone_id+':'+fight.foe_id;
    const chroma=fight=>modes.isLegendChromaCapable(gameData,fight);
    const clean=desc=>modes.stripLegendZoneTag?modes.stripLegendZoneTag(desc):desc;
    const regionOrder=Array.isArray(reach.region_order)&&reach.region_order.length
      ?reach.region_order:Object.keys(reach.regions||{});
    const leagueRegions=regionOrder.filter(reg=>reach.regions?.[reg]?.elite_rooms?.length).map(reg=>({
      key:reg,
      name:reach.regions[reg].name_zh||modes.REGION_LABELS_ZH?.[reg]||reg,
      rooms:reach.regions[reg].elite_rooms.length
    }));
    const typeNames=Object.fromEntries((modes.ALL_TYPES||[]).map(t=>[t,modes.TYPE_LABELS_ZH?.[t]||t]));
    const blocNames=Object.fromEntries((modes.getBlocBossIds(gameData)||[]).map(id=>[id,gameData.pokemonById.get(id)?.name_zh||'#'+id]));
    const tasteNames=modes.TASTE_LABELS_ZH||{};
    const defCfg=modes.getDefaultModeConfig(gameData)||{};
    return {
      version:meta?.version,
      build:meta?.build,
      legendBosses:legendFights.map(fight=>({key:key(fight),name:clean(fight.desc),region:fight.region,chroma:fight.elite_template?chroma(fight):true,noElite:!fight.elite_template})),
      leagueRegions,
      megaZoneBosses:megaZoneFights.map(fight=>({key:key(fight),name:clean(fight.desc),region:fight.region||'kalos',chroma:chroma(fight)})),
      hasArceusBattle:!!arceusFight,
      typeNames,
      blocNames,
      tasteNames,
      defaultBlocTaste:defCfg.blocTaste||'atk'
    };
  }

  // 第 6 阶的异色首领，全部属性多 15%（ELITE.CHROMA.STAT），比普通异色的 10% 高。核心只会按普通异色算，要在对手身上写明，
  // 不然血量和攻防都算低，胜率会高出一大截
  function chromaBoss(target,gameData){
    const stat=Number(gameData.config?.ELITE?.CHROMA?.STAT);
    if(!(stat>0))return target;
    return {...target,modeCtx:{...target.modeCtx,battles:target.modeCtx.battles.map(battle=>({...battle,enemies:(battle.enemies||[]).map(foe=>({...foe,shiny_bonus:stat}))}))}};
  }
  function resolveRunTarget(options,assets){
    const target=pickRunTarget(options,assets);
    return Number(options?.tier)===6&&['legend_elite','mega_raid'].includes(options?.mode||'legend_elite')?chromaBoss(target,assets.gameData):target;
  }
  function pickRunTarget(options,{modes,gameData,legendFights,megaZoneFights,arceusFight,reach}){
    const key=fight=>fight.zone_id+':'+fight.foe_id;
    const chroma=fight=>modes.isLegendChromaCapable(gameData,fight);
    const mode=options?.mode||'legend_elite';
    const baseCfg=modes.getDefaultModeConfig(gameData);
    const runs=Number(options?.runs)||300;
    if(mode!=='candy'&&mode!=='bloc'&&mode!=='tower'&&![100,300,1000].includes(runs))throw Error('请选择有效的复测场数。');

    // 主线：对手由推算页从游戏里抄来，同一段路备了几份不同的小兵
    if(mode==='story'){
      const samples=(options.samples||[]).filter(road=>road?.length);
      if(!samples.length)throw Error('没有读到这一关的对手。');
      return {mode,runs,cfgSnapshot:baseCfg,modeCtx:{mode,title:options.title||'',teamSize:6,levelCap:100,maxLegends:-1,supportsSpeedFarm:false,
        gauntlet:samples[0].length>1,battles:samples[0],samples}};
    }
    if(mode==='legend_capture'){
      const fight=legendFights.find(item=>key(item)===options?.boss);
      if(!fight)throw Error('找不到目标传说首领数据。');
      const cfgSnapshot={...baseCfg,legendKey:key(fight)};
      return {mode:'legend_capture',runs,cfgSnapshot,modeCtx:modes.resolveModeContext('legend_capture',cfgSnapshot,gameData,reach),zoneId:fight.zone_id};
    }
    if(mode==='legend_elite'){
      const fight=legendFights.find(item=>key(item)===options?.boss);
      const tier=Number(options?.tier);
      if(!fight)throw Error('这个首领没有所选档位。');
      if(!fight.elite_template){
        if(tier!==6)throw Error('该卡带形态仅支持普通捕捉或异色捕捉。');
        const cfgSnapshot={...baseCfg,legendKey:key(fight)};
        const capCtx=modes.resolveModeContext('legend_capture',cfgSnapshot,gameData,reach);
        const rawBattle=capCtx.battles?.[0]||fight.battle||{};
        const {power:_ignoredPower,hp_power:_ignoredHpPower,...baseTpl}=rawBattle;
        const b={
          ...baseTpl,
          enemies:(baseTpl.enemies||[]).map(e=>({...e,level:100,rank:1,elite:1})),
          elite:6,
          level_cap:100
        };
        const cleanDesc=modes.stripLegendZoneTag?modes.stripLegendZoneTag(fight.desc):fight.desc;
        return {
          mode:'legend_elite',runs,cfgSnapshot,zoneId:fight.zone_id,
          modeCtx:{
            ...capCtx,
            mode:'legend_elite',
            maxLegends:gameData.config?.ELITE?.LEGENDS??1,
            eliteTier:6,
            hasRankAura:false,
            battles:[b],
            title:`${cleanDesc} · ✦ 异色捕捉（限带 1 只传说宝可梦）`
          }
        };
      }
      if(!Number.isInteger(tier)||tier<1||tier>(chroma(fight)?6:5))throw Error('这个首领没有所选档位。');
      const cfgSnapshot={...baseCfg,legendEliteKey:key(fight),legendEliteTier:tier};
      return {mode,runs,cfgSnapshot,modeCtx:modes.resolveModeContext('legend_elite',cfgSnapshot,gameData,reach),zoneId:fight.zone_id};
    }
    if(mode==='league_elite'){
      const region=String(options?.region||'');
      const tier=Number(options?.tier);
      if(!reach.regions?.[region]?.elite_rooms?.length)throw Error('所选地区暂无精英联盟数据。');
      if(!Number.isInteger(tier)||tier<1||tier>5)throw Error('请选择有效的精英联盟难度（I–V）。');
      const cfgSnapshot={...baseCfg,eliteLeagueRegion:region,eliteLeagueTier:tier};
      return {mode,runs,cfgSnapshot,modeCtx:modes.resolveModeContext('league_elite',cfgSnapshot,gameData,reach)};
    }
    if(mode==='mega_raid'){
      const fight=megaZoneFights.find(item=>key(item)===options?.boss);
      const tier=Number(options?.tier);
      if(!fight||!Number.isInteger(tier)||tier<0||tier>(chroma(fight)?6:5))throw Error('这个传说团体战没有所选档位。');
      // 抓捕（要先抓到才能打精英）和精英 I 是同一场战斗
      const cfgSnapshot={...baseCfg,megaSubMode:'mega_zone',megaZoneKey:key(fight),megaZoneTier:tier||1};
      const modeCtx=modes.resolveModeContext('mega_raid',cfgSnapshot,gameData,reach);
      if(!tier)modeCtx.title=modeCtx.title.replace('精英 I','抓捕');
      return {mode,runs,cfgSnapshot,modeCtx,zoneId:fight.zone_id};
    }
    if(mode==='world_boss'){
      if(!arceusFight)throw Error('模拟站暂未收录阿尔宙斯正式战数据。');
      const cfgSnapshot={...baseCfg,legendKey:key(arceusFight)};
      return {mode:'world_boss',runs,cfgSnapshot,modeCtx:modes.resolveModeContext('legend_capture',cfgSnapshot,gameData,reach)};
    }
    if(mode==='candy'){
      const candyType=(modes.ALL_TYPES||[]).includes(options?.candyType)?options.candyType:'';
      if(!candyType)throw Error('尚未读到今日糖果工厂属性日，请先在游戏中打开活动页后再试。');
      const candyMaxDex=Number(options.candyMaxDex)||baseCfg.candyMaxDex;
      const cfgSnapshot={...baseCfg,candyType,candyMaxFloor:300,candyMaxDex};
      // 每天每层的对手是固定的，知道日期就按今天的对手算
      const candyDayKey=/^\d{4}-\d{2}-\d{2}$/.test(options.candyDay)?options.candyDay:'';
      return {mode,runs:100,cfgSnapshot,modeCtx:{...modes.resolveModeContext('candy',cfgSnapshot,gameData,reach),candyDayKey}};
    }
    if(mode==='bloc'){
      const blocBossId=Number(options?.blocBossId)||0;
      const blocTaste=modes.TASTE_LABELS_ZH?.[options?.blocTaste]?options.blocTaste:'';
      if(!blocBossId||!blocTaste)throw Error('尚未读到今日宝可方块首领，请先在游戏中打开活动页后再试。');
      const cfgSnapshot={...baseCfg,rtSubMode:'bloc',blocBossId,blocTaste};
      return {mode,runs:100,cfgSnapshot,modeCtx:modes.resolveModeContext('realtime_boss',cfgSnapshot,gameData,reach)};
    }
    if(mode==='tower')return {mode,runs:TOWER_RUNS*TOWER_PARTS.length,cfgSnapshot:baseCfg,modeCtx:modes.resolveModeContext('tower',baseCfg,gameData,reach)};
    throw Error('暂不支持所选模拟模式。');
  }

  // 三份便宜的搜索同时跑，各走各的路，合起来比一次大搜索用得少、找得好；线程少时按顺序取前几份
  const SEARCHES=[
    {shortlist_size:20,beam_width:1,eval_runs:16,seed:23,final_runs:16,swap_rounds:1},
    {shortlist_size:8,beam_width:1,eval_runs:4,seed:3,final_runs:4,swap_rounds:0,two_swap:false},
    {shortlist_size:14,beam_width:1,eval_runs:24,seed:19,final_runs:16}
  ];
  // 对战塔分成三份，三条线程同时跑
  const TOWER_PARTS=[0,1,2], TOWER_RUNS=34;

  function formatTeam(roster,gameData){
    return roster.map(mon=>({
      boxIndex:/^box-\d+$/.test(mon.boxUid)?Number(mon.boxUid.slice(4)):null,
      id:mon.id,
      name:gameData.pokemonById.get(mon.id)?.name_zh||'#'+mon.id,
      level:mon.level,rank:mon.rank,shiny:mon.shiny,
      ban:(mon.ban||[]).map(move=>gameData.moves?.[move]?.name_zh||move),
      banKeys:Array.isArray(mon.ban)?[...mon.ban]:[]
    }));
  }

  async function handleCall(op,options,onProgress){
    if(op==='warm'){void assets?.then(({workerPool})=>workerPool.warmup()).catch(()=>{});return null;}
    const busy=op==='run'||op==='measure';
    // 扫荡、主线、对战塔可能同时要算，一个一个来
    let free=null;
    if(busy){const before=line;line=new Promise(resolve=>{free=resolve;});await before;}
    const progress=msg=>{if(typeof onProgress==='function'&&typeof msg==='string')onProgress(msg);};
    try {
      assets??=load().catch(error=>{assets=null;throw error;});
      const loaded=await assets;
      const {modes,box,engine,polish,gameData,workerPool}=loaded;
      if(op==='list'){
        void workerPool.warmup().catch(()=>{});
        return buildListPayload(loaded);
      }
      const {mode,runs,cfgSnapshot,modeCtx,zoneId}=resolveRunTarget(options,loaded);
      // 游戏里关了「自动替换」时照实算：多场连战差别很大，单个首领没有影响
      const switchOff=options.autoSwitch===false&&(mode==='story'||modeCtx.battles.length>1&&mode!=='candy');
      const setSwitch=on=>{
        const dress=battles=>battles.map(battle=>({...battle,auto_switch:on}));
        modeCtx.battles=dress(modeCtx.battles);
        if(modeCtx.samples)modeCtx.samples=modeCtx.samples.map(dress);
      };
      if(switchOff)setSwitch(false);
      const fast=options.strategy==='fast'&&!!modeCtx.supportsSpeedFarm;
      const keepBans=mode==='tower'||mode==='story'||options.keepBans===true;
      const importedBox=(options?.mons||[]).map((mon,index)=>({
        id:mon.id,uid:'box-'+index,level:mon.level,rank:mon.rank,shiny:mon.shiny,taste:mon.taste,
        // 平时会另外推荐禁招；对战塔、主线和战斗任务不动玩家的禁招，按现在的算
        ...(keepBans&&mon.ban?.length?{ban:mon.ban}:{})
      }));
      const lentUids=new Set((options?.mons||[]).flatMap((mon,index)=>mon.lent?['box-'+index]:[]));
      const customState=box.normalizeCustomState({
        importedBox,allyShinyBonus:0,allyShinyBonusByRegion:options?.bonus
      },gameData);
      if(!customState.importedBox.length)throw Error('本地引擎数据库没有识别到仓库中的宝可梦。');
      // 一支队伍只能借一只：所有好友助战视为同一来源
      if(lentUids.size)customState.importedBox=customState.importedBox.map(mon=>lentUids.has(mon.uid)?{...mon,sourceUid:'lent'}:mon);

      // 只算这几只固定队员的胜率，不挑人（最低养成用）
      if(op==='measure'){
        const roster=customState.importedBox.map(mon=>box.createCustomMonEntry(mon.id,{...mon,boxUid:mon.uid,ban:keepBans?mon.ban:[],enabled:true}));
        const sim=await engine.runCustomSimulation({roster,customState,modeCtx,cfgSnapshot,gameData,workerPool,seed:options.seed||5003,runs});
        return {winRate:Number(sim?.win_rate)||0,rounds:Number(sim?.avg_rounds)||0};
      }

      if(mode==='tower'){
        // 照游戏的规则：全部宝可梦都进塔，带着现在的禁招，打的是这一周固定的对手
        const roster=box.buildTowerClimbRoster(customState,gameData);
        const climb=async autoSwitch=>{
          const sims=await Promise.all(TOWER_PARTS.map(part=>engine.runCustomSimulation({
            roster,customState,modeCtx:{...modeCtx,autoSwitch},cfgSnapshot,gameData,workerPool,seed:7001+part,runs:TOWER_RUNS
          })));
          const mean=key=>sims.reduce((sum,sim)=>sum+(Number(sim[key])||0),0)/sims.length;
          const milestones=Object.fromEntries(Object.keys(sims[0].milestones||{}).map(key=>[key,sims.reduce((sum,sim)=>sum+(sim.milestones[key]||0),0)/sims.length]));
          return {avg_floor:mean('avg_floor'),low:mean('p10_floor'),high:mean('p90_floor'),milestones};
        };
        progress('正在按这一周的对手冲塔…');
        const off=options.autoSwitch===false, now=await climb(!off), on=off?await climb(true):null;
        return {
          title:modeCtx.title,mode,zoneId:null,region:null,team:formatTeam(roster.slice(0,12),gameData),
          summary:{mode,runs,avgFloor:now.avg_floor,lowFloor:Math.round(now.low),highFloor:Math.round(now.high),milestones:now.milestones,fullBoxCount:roster.length,...(on?{switchOnFloor:on.avg_floor}:{})},
          count:customState.importedBox.length,omitted:importedBox.length-customState.importedBox.length
        };
      }

      let search, sim;
      const groupOf=uid=>lentUids.has(uid)?'lent':options.groups?.[Number(uid.slice(4))]??uid;
      // 传说、联盟、团体战：几条线程各找一支队伍，再逐只换人比一比
      let fellBack=false;
      const candidatesOf=list=>list.map((mon,index)=>({...engine.toEngineMonSpec({...mon,ban:keepBans?mon.ban:[],boxUid:mon.uid},customState,gameData),
        uid:mon.uid,source_uid:mon.sourceUid||mon.uid,cand_idx:index}));
      const rosterOf=(team,list)=>team.map(mon=>{
        const src=list[mon.cand_idx];
        return box.createCustomMonEntry(mon.id,{...src,boxUid:src.uid,ban:mon.ban||[],enabled:true});
      });
      // 糖果工厂、方块首领：核心自带整套找队
      async function searchWhole(list){
        const common={candidate_pool:candidatesOf(list),max_legends:-1,base_only:false,allow_shiny_pair:true,ally_shiny_bonus:0,search_depth:'standard',seed:42};
        const found=await workerPool.call(mode==='candy'
          ?{...common,mode:'recommend_candy',type:cfgSnapshot.candyType,max_floor:cfgSnapshot.candyMaxFloor,max_dex:cfgSnapshot.candyMaxDex,
            ...(modeCtx.candyDayKey?{day_key:modeCtx.candyDayKey}:{}),max_megas:1,respect_team_apart:true,optimize_bans:true,final_runs:35}
          :{...common,mode:'recommend_bloc',boss_id:modeCtx.blocBossId,taste:modeCtx.blocTaste,optimize_bans:false,final_runs:5}); // 方块首领禁招没有好处
        if(!found.team?.length)throw Error('仓库里的宝可梦凑不出能上场的队伍。');
        return {roster:rosterOf(found.team,list)};
      }
      async function searchTeam(list,rush=fast){
        const candidates=candidatesOf(list);
        // 同一种只把练得最好的一只交给搜索，借来的另算
        const strict=modeCtx.mode!=='legend_capture'&&mode!=='story', maxLegends=modeCtx.maxLegends??-1;
        const best=new Map(), stronger=(a,b)=>(a.rank-b.rank||a.shiny-b.shiny||a.level-b.level||!!a.taste-!!b.taste)>0;
        for(const mon of candidates){
          // 主线和世界首领允许同一种的普通和异色一起上
          const key=[mon.id,mon.source_uid==='lent',!strict&&mon.shiny].join(), old=best.get(key);
          if(!old||stronger(mon,old))best.set(key,mon);
        }
        const chosen=[...best.values()];
        const roads=modeCtx.samples||[modeCtx.battles], {battles}=modeCtx;
        const find=(search,speed,index)=>workerPool.call({
          mode:'recommend',battles:roads[index%roads.length].map(battle=>({...battle,ally_shiny_bonus:0})),gauntlet:!!modeCtx.gauntlet,default_level:modeCtx.levelCap||100,candidate_pool:chosen,speed_farm:speed,
          constraints:{team_size:Math.min(modeCtx.teamSize||6,new Set(candidates.map(mon=>mon.source_uid)).size),max_legends:maxLegends,max_megas:1,
            respect_team_apart:true,allow_shiny_pair:!strict,base_only:false},
          search:{...modes.buildCustomBoxSearchParams(battles),...search,search_depth:'standard',speed_farm:speed,top_k:1,optimize_bans:!keepBans,optimize_bans_all:!keepBans},
          capture_replay:false
        });
        // 速杀时也留一份求稳的一起比
        const found=await Promise.all(SEARCHES.slice(0,workerPool.maxWorkers>2?3:2).map((search,index)=>find(search,rush&&index!==1,index)));
        const teams=found.map(one=>one.recommendations?.[0]?.team).filter(team=>team?.length);
        if(!teams.length)throw Error('仓库里的宝可梦凑不出能上场的队伍。');
        const legal=team=>new Set(team.map(mon=>groupOf(candidates[mon.cand_idx].uid))).size===team.length
          &&new Set(team.map(mon=>mon.source_uid)).size===team.length
          &&!engine.validateSquadSlice(team,gameData,maxLegends,false,strict).length;
        const fit=teams.filter(legal);
        if(!fit.length)return {conflict:teams[0].map(mon=>candidates[mon.cand_idx].uid)};
        // 替补：每种只留练得最好的一只。求稳只试引擎排在前面的；多场连战求快时全部试一遍
        const screen=rush&&battles.length>1, named=new Map();
        for(const one of found)(one.candidate_rankings||[]).forEach((mon,place)=>named.set(mon.id,Math.min(place,named.get(mon.id)??99)));
        const floor=Math.min(...fit[0].map(mon=>mon.level))-10;
        const bench=screen?chosen.filter(mon=>mon.level>=floor)
          :chosen.filter(mon=>named.has(mon.id)).sort((a,b)=>named.get(a.id)-named.get(b.id)).slice(0,20);
        progress('正在逐只换人比较…');
        const strip=({cand_idx,uid,...mon})=>mon;
        const better=await polish({teams:fit,bench,legal,fast:rush,screen,rounds:options.quick?1:screen?5:3,
          play:(team,count,seed)=>engine.simulateRoads({team:team.map(strip),modeCtx,workerPool,runs:count,seed})});
        // 胜率到不了 95%，速杀没有意义，老老实实按稳定重新选
        fellBack=rush&&better.sim.win_rate<.95;
        if(fellBack){
          const steady=await searchTeam(list,false);
          fellBack=true;
          return steady;
        }
        return {roster:rosterOf(better.team,list),others:(better.others||[]).map(team=>rosterOf(team.map(mon=>({...mon,ban:[]})),list))};
      }
      async function findTeam(pool){
        const removed=new Set(), whole=mode==='candy'||mode==='bloc';
        for(let attempt=0;attempt<7;attempt++){
          const list=pool.filter(mon=>!removed.has(mon.uid));
          const found=await (whole?searchWhole(list):searchTeam(list));
          const seen=new Set();
          let conflict=false;
          for(const uid of found.conflict||found.roster.map(mon=>mon.boxUid)){
            if(!/^box-\d+$/.test(uid))continue;
            const group=groupOf(uid);
            if(seen.has(group)){removed.add(uid);conflict=true;}
            seen.add(group);
          }
          if(found.conflict&&!conflict)throw Error('仓库里的宝可梦凑不出能上场的队伍。');
          if(!conflict)return found;
        }
        throw Error('模拟器无法为多个形态找到互斥的阵容。');
      }
      const play=(roster,seed,count)=>engine.runCustomSimulation({roster,customState,modeCtx,cfgSnapshot,gameData,workerPool,seed,runs:count||runs});
      async function retest(found){
        progress('已找到推荐阵容，正在复测结果…');
        // 换一批没用过的随机数，免得把挑阵容时的运气也算进胜率
        const tested=await play(found.roster,7001);
        if(!tested)throw Error('模拟引擎没有返回有效模拟结果。');
        return tested;
      }
      // 禁招复核：找阵容时每种禁法只打几十场，碰巧好一点也会被选上。
      // 换一批随机数各打 300 场，禁了以后明显更好才推荐；去掉某一只的禁招也差不多的，就不禁它
      async function reviewBans(found){
        const banned=found.roster.filter(mon=>mon.ban?.length).length;
        if(!banned||options.quick||keepBans)return found;
        progress('正在复核禁招，各打 300 场…');
        const without=(roster,index)=>roster.map((mon,i)=>index==null||i===index?{...mon,ban:[]}:mon);
        const test=roster=>play(roster,9001,300);
        const clearly=(better,worse)=>{
          if(typeof better?.win_rate!=='number'||typeof worse?.win_rate!=='number')
            return engine.compareBanOptimizationGain(mode,worse,better,{teamSize:found.roster.length}).improved;
          const p=better.win_rate, q=worse.win_rate;
          return p-q>=Math.max(.03,2*Math.sqrt((p*(1-p)+q*(1-q))/300));
        };
        const plain=await test(without(found.roster));
        let roster=found.roster, best=await test(roster);
        if(!clearly(best,plain)){roster=without(roster);best=plain;}
        else for(let i=0;i<roster.length;i++){
          if(!roster[i].ban?.length)continue;
          const next=without(roster,i), result=await test(next);
          if(!clearly(best,result)){roster=next;best=result;}
        }
        const items=engine.collectTeamStatusBans(roster,gameData);
        const gain=engine.compareBanOptimizationGain(mode,plain,best,{teamSize:roster.length});
        return {...found,roster,banReview:{tried:banned,kept:items.length},banOptAlert:items.length
          ?{comparedLabel:'不禁招',beforeText:gain.beforeText,afterText:gain.afterText,deltaText:gain.deltaText,items}:null};
      }
      search=await findTeam(customState.importedBox);
      // 游戏里不能给借来的宝可梦禁招，去掉它的禁招建议后按实际情况复测
      const lentBanned=search.roster.some(mon=>lentUids.has(mon.boxUid)&&mon.ban?.length);
      if(lentBanned){
        search={...search,roster:search.roster.map(mon=>lentUids.has(mon.boxUid)?{...mon,ban:[]}:mon)};
      }
      search=await reviewBans(search);
      sim=await retest(search);
      const ownPool=customState.importedBox.filter(mon=>!lentUids.has(mon.uid));
      if(lentBanned&&ownPool.length){
        const ownSearch=await reviewBans(await findTeam(ownPool));
        const ownSim=await retest(ownSearch);
        if((ownSim.win_rate||0)>(sim.win_rate||0)){search=ownSearch;sim=ownSim;}
      }

      const team=formatTeam(search.roster,gameData);
      const summary={mode,runs:sim.runs??runs};
      if(mode==='candy'){
        summary.avgFloor=sim.avg_floor;
        summary.lowFloor=sim.p10_floor;
        summary.highFloor=sim.p90_floor;
        summary.milestones=sim.milestones||null;
      }else if(mode==='bloc'){
        summary.avgProgressSteps=sim.avg_progress_steps;
        summary.avgTotalDamage=sim.avg_total_damage??sim.avg_damage;
      }else{
        if(typeof sim.win_rate!=='number'||sim.win_rate<0||sim.win_rate>1)throw Error('模拟引擎没有返回有效胜率。');
        summary.winRate=sim.win_rate;
        summary.avgSurvivors=sim.avg_survivors;
        summary.avgRounds=sim.avg_rounds;
        summary.fellBack=fellBack;
        // 关着「自动替换」：再按打开的样子选一次队伍，告诉玩家差多少
        if(switchOff&&!options.quick){
          setSwitch(true);
          const on=await play((await findTeam(ownPool.length?ownPool:customState.importedBox)).roster,7001);
          summary.switchOnRate=Number(on?.win_rate)||0;
          summary.switchOnRounds=Number(on?.avg_rounds)||0;
        }
      }

      return {
        title:modeCtx.title,mode,zoneId:zoneId||null,region:mode==='league_elite'?String(options?.region||''):null,team,summary,
        // 接近的另外几支，给实打复核时比
        others:(search.others||[]).map(roster=>formatTeam(roster,gameData)),
        banOptAlert:search.banOptAlert||null,banReview:search.banReview||null,
        count:customState.importedBox.length,omitted:importedBox.length-customState.importedBox.length
      };
    }finally{
      free?.();
    }
  }

  window.SpiderEliteLocalEngine={call:handleCall};
})();
