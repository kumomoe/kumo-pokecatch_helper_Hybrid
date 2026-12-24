(() => {
  'use strict';

  const site=new URL(typeof chrome!=='undefined'&&chrome.runtime?.getURL?chrome.runtime.getURL('elite-engine/'):'./elite-engine/',location.href);
  let assets;
  let active=false;

  async function load(){
    const module=file=>import(new URL('js/'+file,site).href);
    async function json(file){
      const response=await fetch(new URL('data/'+file,site));
      if(!response.ok)throw Error('站点数据加载失败 '+response.status);
      return response.json();
    }
    const [utils,modes,box,engine,worker,raw,reach]=await Promise.all([
      module('utils.js'),module('modes.js'),module('custom_box.js'),module('custom_engine.js'),module('worker_pool.js'),
      json('game_data.json'),json('reachability_battles.json')
    ]);
    const gameData=utils.indexGameData(raw);
    const legendFights=(reach.legend_fights||[]).filter(fight=>fight.elite_template||(fight.zone_id>=64901&&fight.zone_id<=64904));
    const megaZoneFights=reach.mega_zone_fights||[];
    const arceusFight=(reach.legend_fights||[]).find(fight=>fight.foe_id===493)||null;
    const workerPool=new worker.EngineWorkerPool(1,{gameDataBytes:worker.buildSlimEngineDataBytes(raw)});
    return {modes,box,engine,gameData,legendFights,megaZoneFights,arceusFight,reach,workerPool,meta:raw.meta};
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

  function resolveRunTarget(options,{modes,gameData,legendFights,megaZoneFights,arceusFight,reach}){
    const key=fight=>fight.zone_id+':'+fight.foe_id;
    const chroma=fight=>modes.isLegendChromaCapable(gameData,fight);
    const mode=options?.mode||'legend_elite';
    const baseCfg=modes.getDefaultModeConfig(gameData);
    const runs=Number(options?.runs)||300;
    const isTowerClimb=mode==='tower'&&options?.towerSubMode==='climb';
    if(mode!=='candy'&&mode!=='bloc'&&!isTowerClimb&&![100,300,1000].includes(runs))throw Error('请选择有效的复测场数。');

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
      if(!fight||!Number.isInteger(tier)||tier<1||tier>(chroma(fight)?6:5))throw Error('这个传说团体战没有所选档位。');
      const cfgSnapshot={...baseCfg,megaSubMode:'mega_zone',megaZoneKey:key(fight),megaZoneTier:tier};
      return {mode,runs,cfgSnapshot,modeCtx:modes.resolveModeContext('mega_raid',cfgSnapshot,gameData,reach),zoneId:fight.zone_id};
    }
    if(mode==='world_boss'){
      if(!arceusFight)throw Error('模拟站暂未收录阿尔宙斯正式战数据。');
      const cfgSnapshot={...baseCfg,legendKey:key(arceusFight)};
      return {mode:'world_boss',runs,cfgSnapshot,modeCtx:modes.resolveModeContext('legend_capture',cfgSnapshot,gameData,reach)};
    }
    if(mode==='candy'){
      const candyType=(modes.ALL_TYPES||[]).includes(options?.candyType)?options.candyType:'';
      if(!candyType)throw Error('尚未读到今日糖果工厂属性日，请先在游戏中打开活动页后再试。');
      const candyMaxFloor=120;
      const cfgSnapshot={...baseCfg,candyType,candyMaxFloor};
      return {mode,runs:100,cfgSnapshot,modeCtx:modes.resolveModeContext('candy',cfgSnapshot,gameData,reach)};
    }
    if(mode==='bloc'){
      const blocBossId=Number(options?.blocBossId)||0;
      const blocTaste=modes.TASTE_LABELS_ZH?.[options?.blocTaste]?options.blocTaste:'';
      if(!blocBossId||!blocTaste)throw Error('尚未读到今日宝可方块首领，请先在游戏中打开活动页后再试。');
      const cfgSnapshot={...baseCfg,rtSubMode:'bloc',blocBossId,blocTaste};
      return {mode,runs:100,cfgSnapshot,modeCtx:modes.resolveModeContext('realtime_boss',cfgSnapshot,gameData,reach)};
    }
    if(mode==='tower'){
      const towerSubMode=options?.towerSubMode==='climb'?'climb':'single';
      const towerFloor=Math.max(1,Math.min(250,Math.round(Number(options?.towerFloor)||80)));
      const towerMaxFloor=Math.max(10,Math.min(250,Math.round(Number(options?.towerMaxFloor)||200)));
      const allTypes=modes.ALL_TYPES||[];
      const towerTheme1=allTypes.includes(options?.towerTheme1)?options.towerTheme1:'dragon';
      const towerTheme2=allTypes.includes(options?.towerTheme2)?options.towerTheme2:'ice';
      const cfgSnapshot={...baseCfg,towerSubMode,towerFloor,towerTheme1,towerTheme2,towerMaxFloor};
      return {mode:'tower',towerSubMode,runs:towerSubMode==='climb'?80:runs,cfgSnapshot,modeCtx:modes.resolveModeContext('tower',cfgSnapshot,gameData,reach)};
    }
    throw Error('暂不支持所选模拟模式。');
  }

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
    if(op==='run'&&active)throw Error('一场模拟仍在计算。');
    if(op==='run')active=true;
    const progress=msg=>{if(typeof onProgress==='function'&&typeof msg==='string')onProgress(msg);};
    try {
      assets??=load().catch(error=>{assets=null;throw error;});
      const loaded=await assets;
      const {box,engine,gameData,workerPool}=loaded;
      if(op==='list'){
        return buildListPayload(loaded);
      }
      const {mode,towerSubMode,runs,cfgSnapshot,modeCtx,zoneId}=resolveRunTarget(options,loaded);
      const importedBox=(options?.mons||[]).map((mon,index)=>({
        id:mon.id,uid:'box-'+index,level:mon.level,rank:mon.rank,shiny:mon.shiny,taste:mon.taste
      }));
      const lentUids=new Set((options?.mons||[]).flatMap((mon,index)=>mon.lent?['box-'+index]:[]));
      const customState=box.normalizeCustomState({
        importedBox,allyShinyBonus:0,allyShinyBonusByRegion:options?.bonus,
        simRuns:runs,explicitEmpty:true,
        autoTeamAllowUnequipMega:false
      },gameData);
      if(!customState.importedBox.length)throw Error('本地引擎数据库没有识别到仓库中的宝可梦。');
      // 一支队伍只能借一只：所有好友助战视为同一来源
      if(lentUids.size)customState.importedBox=customState.importedBox.map(mon=>lentUids.has(mon.uid)?{...mon,sourceUid:'lent'}:mon);

      const isTowerClimb=mode==='tower'&&towerSubMode==='climb';
      let search, sim;
      if(isTowerClimb){
        search=await engine.autoBuildTeamFromBox({
          customState,modeCtx,cfgSnapshot,gameData,workerPool,onProgress:progress
        });
        sim=search.bundle?.sim||null;
        if(!sim){
          progress('正在复测对战塔全盒冲层结果…');
          const result=await engine.runCustomSimulation({
            customState:{...customState,roster:search.roster,towerBans:search.towerBans||{}},modeCtx,cfgSnapshot,gameData,workerPool,skipBanCheck:true
          });
          sim=result.sim||null;
        }
        if(!sim)throw Error('模拟引擎没有返回有效模拟结果。');
        const bannedOnly=(search.roster||[]).filter(mon=>Array.isArray(mon.ban)&&mon.ban.length>0);
        const displayRoster=bannedOnly.length?bannedOnly:(search.roster||[]).slice(0,12);
        const team=formatTeam(displayRoster,gameData);
        const summary={
          mode:'tower',towerSubMode:'climb',runs:sim.runs??runs,
          avgFloor:sim.avg_floor,maxFloor:sim.max_floor,milestones:sim.milestones||null,
          fullBoxCount:(search.roster||[]).length,bannedCount:bannedOnly.length
        };
        return {
          title:modeCtx.title,mode:'tower',towerSubMode:'climb',zoneId:null,region:null,team,summary,
          banOptAlert:search.bundle?.banOptAlert||null,
          count:customState.importedBox.length,omitted:importedBox.length-customState.importedBox.length
        };
      }

      const groupOf=uid=>lentUids.has(uid)?'lent':options.groups?.[Number(uid.slice(4))]??uid;
      async function findTeam(pool){
        const removed=new Set();
        for(let attempt=0;attempt<7;attempt++){
          const found=await engine.autoBuildTeamFromBox({
            customState:{...customState,importedBox:pool.filter(mon=>!removed.has(mon.uid))},
            modeCtx,cfgSnapshot,gameData,workerPool,onProgress:progress
          });
          const seen=new Set();
          let conflict=false;
          for(const mon of found.roster){
            if(!/^box-\d+$/.test(mon.boxUid))continue;
            const group=groupOf(mon.boxUid);
            if(seen.has(group)){removed.add(mon.boxUid);conflict=true;}
            seen.add(group);
          }
          if(!conflict)return found;
        }
        throw Error('模拟器无法为多个形态找到互斥的阵容。');
      }
      async function retest(found){
        progress('已找到推荐阵容，正在复测结果…');
        const result=await engine.runCustomSimulation({
          customState:{...customState,roster:found.roster},modeCtx,cfgSnapshot,gameData,workerPool,skipBanCheck:true
        });
        const tested=result.sim||found.bundle?.sim||null;
        if(!tested)throw Error('模拟引擎没有返回有效模拟结果。');
        return tested;
      }
      search=await findTeam(customState.importedBox);
      // 游戏里不能给借来的宝可梦禁招，去掉它的禁招建议后按实际情况复测
      const lentBanned=search.roster.some(mon=>lentUids.has(mon.boxUid)&&mon.ban?.length);
      if(lentBanned){
        search={...search,roster:search.roster.map(mon=>lentUids.has(mon.boxUid)?{...mon,ban:[]}:mon),bundle:{...search.bundle,banOptAlert:null}};
      }
      sim=await retest(search);
      const ownPool=customState.importedBox.filter(mon=>!lentUids.has(mon.uid));
      if(lentBanned&&ownPool.length){
        const ownSearch=await findTeam(ownPool);
        const ownSim=await retest(ownSearch);
        if((ownSim.win_rate||0)>(sim.win_rate||0)){search=ownSearch;sim=ownSim;}
      }

      const team=formatTeam(search.roster,gameData);
      const summary={mode,towerSubMode:towerSubMode||null,runs:sim.runs??runs};
      if(mode==='candy'){
        summary.avgFloor=sim.avg_floor;
        summary.maxFloor=sim.max_floor;
        summary.milestones=sim.milestones||null;
      }else if(mode==='bloc'){
        summary.avgProgressSteps=sim.avg_progress_steps;
        summary.avgTotalDamage=sim.avg_total_damage??sim.avg_damage;
      }else{
        if(typeof sim.win_rate!=='number'||sim.win_rate<0||sim.win_rate>1)throw Error('模拟引擎没有返回有效胜率。');
        summary.winRate=sim.win_rate;
        summary.avgSurvivors=sim.avg_survivors;
        summary.avgRounds=sim.avg_rounds;
      }

      return {
        title:modeCtx.title,mode,zoneId:zoneId||null,region:mode==='league_elite'?String(options?.region||''):null,team,summary,
        banOptAlert:search.bundle?.banOptAlert||null,
        count:customState.importedBox.length,omitted:importedBox.length-customState.importedBox.length
      };
    }finally{
      if(op==='run')active=false;
    }
  }

  window.SpiderEliteLocalEngine={call:handleCall};
})();
