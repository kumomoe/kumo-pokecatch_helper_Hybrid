(() => {
  'use strict';

  if(window.parent===window||!new URL(location.href).searchParams.has('spiderElite'))return;
  const site=new URL('./',location.href);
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
    const legendFights=(reach.legend_fights||[]).filter(fight=>fight.elite_template);
    const megaZoneFights=reach.mega_zone_fights||[];
    const workerPool=new worker.EngineWorkerPool(1,{gameDataBytes:worker.buildSlimEngineDataBytes(raw)});
    return {modes,box,engine,gameData,legendFights,megaZoneFights,reach,workerPool,meta:raw.meta};
  }

  function buildListPayload({modes,gameData,legendFights,megaZoneFights,reach,meta}){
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
    const types=(modes.ALL_TYPES||[]).map(t=>({key:t,name:modes.TYPE_LABELS_ZH?.[t]||t}));
    const raidPools={shiny:{},fete15:{}};
    for(const sub of ['shiny','fete15']){
      for(const t of modes.ALL_TYPES||[]){
        raidPools[sub][t]=(modes.getRaidBossesForType(gameData,t,sub)||[]).map(sp=>({
          id:sp.id,name:sp.name_zh||'#'+sp.id
        }));
      }
    }
    const blocBosses=(modes.getBlocBossIds(gameData)||[]).map(id=>({
      id,name:gameData.pokemonById.get(id)?.name_zh||'#'+id
    }));
    const blocTastes=Object.entries(modes.TASTE_LABELS_ZH||{}).map(([k,name])=>({key:k,name}));
    const defCfg=modes.getDefaultModeConfig(gameData)||{};
    return {
      version:meta?.version,
      build:meta?.build,
      legendBosses:legendFights.map(fight=>({key:key(fight),name:clean(fight.desc),region:fight.region,chroma:chroma(fight)})),
      leagueRegions,
      megaZoneBosses:megaZoneFights.map(fight=>({key:key(fight),name:clean(fight.desc),region:fight.region||'kalos',chroma:chroma(fight)})),
      types,
      raidPools,
      blocBosses,
      blocTastes,
      defaultBlocTaste:defCfg.blocTaste||'atk'
    };
  }

  function resolveRunTarget(options,{modes,gameData,legendFights,megaZoneFights,reach}){
    const key=fight=>fight.zone_id+':'+fight.foe_id;
    const chroma=fight=>modes.isLegendChromaCapable(gameData,fight);
    const mode=options?.mode||'legend_elite';
    const baseCfg=modes.getDefaultModeConfig(gameData);
    const runs=Number(options?.runs)||300;
    if(mode!=='world_boss'&&![100,300,1000].includes(runs))throw Error('请选择有效的复测场数。');

    if(mode==='legend_elite'){
      const fight=legendFights.find(item=>key(item)===options?.boss);
      const tier=Number(options?.tier);
      if(!fight||!Number.isInteger(tier)||tier<1||tier>(chroma(fight)?6:5))throw Error('这个首领没有所选档位。');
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
    if(mode==='raid'){
      const subMode=options?.raidSubMode==='fete15'?'fete15':'shiny';
      const raidType=(modes.ALL_TYPES||[]).includes(options?.raidType)?options.raidType:'water';
      const raidBossId=Number(options?.raidBossId)||0;
      const raidNight=Boolean(options?.raidNight);
      const cfgSnapshot={...baseCfg,raidSubMode:subMode,raidType,raidBossId,raidNight};
      return {mode,runs,cfgSnapshot,modeCtx:modes.resolveModeContext('raid',cfgSnapshot,gameData,reach)};
    }
    if(mode==='world_boss'){
      const cfgSnapshot={...baseCfg,rtSubMode:'world_boss'};
      return {mode,runs:1,cfgSnapshot,modeCtx:modes.resolveModeContext('realtime_boss',cfgSnapshot,gameData,reach)};
    }
    if(mode==='candy'){
      const candyType=(modes.ALL_TYPES||[]).includes(options?.candyType)?options.candyType:'dragon';
      const candyMaxFloor=Math.max(50,Math.min(300,Math.floor(Number(options?.candyMaxFloor)||120)));
      const cfgSnapshot={...baseCfg,candyType,candyMaxFloor};
      return {mode,runs,cfgSnapshot,modeCtx:modes.resolveModeContext('candy',cfgSnapshot,gameData,reach)};
    }
    if(mode==='bloc'){
      const blocBossId=Number(options?.blocBossId)||143;
      const blocTaste=modes.TASTE_LABELS_ZH?.[options?.blocTaste]?options.blocTaste:(baseCfg.blocTaste||'atk');
      const cfgSnapshot={...baseCfg,rtSubMode:'bloc',blocBossId,blocTaste};
      return {mode,runs,cfgSnapshot,modeCtx:modes.resolveModeContext('realtime_boss',cfgSnapshot,gameData,reach)};
    }
    throw Error('暂不支持所选模拟模式。');
  }

  function formatTeam(roster,gameData){
    return roster.map(mon=>({
      boxIndex:/^box-\d+$/.test(mon.boxUid)?Number(mon.boxUid.slice(4)):null,
      id:mon.id,
      name:gameData.pokemonById.get(mon.id)?.name_zh||'#'+mon.id,
      level:mon.level,rank:mon.rank,shiny:mon.shiny,
      ban:(mon.ban||[]).map(move=>gameData.moves?.[move]?.name_zh||move)
    }));
  }

  window.addEventListener('message',async event=>{
    if(event.source!==window.parent||!/^chrome-extension:\/\/[a-p]{32}$/.test(event.origin))return;
    const {type,id,op,options}=event.data||{};
    if(type!=='spider-elite-request'||typeof id!=='string'||!['list','run'].includes(op))return;
    const reply=(data)=>event.source.postMessage({type:'spider-elite-result',id,...data},event.origin);
    if(op==='run'&&active){reply({error:'一场模拟仍在计算。'});return;}
    if(op==='run')active=true;
    try {
      assets??=load().catch(error=>{assets=null;throw error;});
      const loaded=await assets;
      const {box,engine,gameData,workerPool}=loaded;
      if(op==='list'){
        reply({result:buildListPayload(loaded)});
        return;
      }
      const {mode,runs,cfgSnapshot,modeCtx,zoneId}=resolveRunTarget(options,loaded);
      const importedBox=(options?.mons||[]).map((mon,index)=>({
        id:mon.id,uid:'box-'+index,level:mon.level,rank:mon.rank,shiny:mon.shiny,taste:mon.taste
      }));
      const customState=box.normalizeCustomState({
        importedBox,allyShinyBonus:0,allyShinyBonusByRegion:options?.bonus,
        simRuns:runs,explicitEmpty:true
      },gameData);
      if(!customState.importedBox.length)throw Error('模拟站数据库没有识别到仓库中的宝可梦。');

      const groupOf=uid=>options.groups?.[Number(uid.slice(4))]??uid;
      const removed=new Set();
      let search, valid=false;
      for(let attempt=0;attempt<7;attempt++){
        search=await engine.autoBuildTeamFromBox({
          customState:{...customState,importedBox:customState.importedBox.filter(mon=>!removed.has(mon.uid))},
          modeCtx,cfgSnapshot,gameData,workerPool,onProgress:message=>reply({progress:message})
        });
        const seen=new Set();
        let conflict=false;
        for(const mon of search.roster){
          if(!/^box-\d+$/.test(mon.boxUid))continue;
          const group=groupOf(mon.boxUid);
          if(seen.has(group)){removed.add(mon.boxUid);conflict=true;}
          seen.add(group);
        }
        if(!conflict){valid=true;break;}
      }
      if(!valid)throw Error('模拟器无法为多个形态找到互斥的阵容。');

      let sim=search.bundle?.sim||null;
      if(mode!=='world_boss'){
        reply({progress:'已找到推荐阵容，正在复测结果…'});
        const result=await engine.runCustomSimulation({
          customState:{...customState,roster:search.roster},modeCtx,cfgSnapshot,gameData,workerPool,skipBanCheck:true
        });
        sim=result.sim||sim;
      }
      if(!sim)throw Error('模拟站没有返回有效模拟结果。');

      const team=formatTeam(search.roster,gameData);
      const summary={mode,runs:sim.runs??runs};
      if(mode==='world_boss'){
        summary.dailyExpectedDamage=sim.dailyExpectedDamage;
        summary.threeDayExpectedDamage=sim.threeDayExpectedDamage;
        summary.minShieldPct=sim.minShieldPct;
        summary.waves=(sim.teams||[]).map(wave=>({
          sumPower:wave.sumPower,
          durationS:wave.durationS,
          expectedDamage:wave.expectedDamage,
          capped80:!!wave.capped80
        }));
      }else if(mode==='candy'){
        summary.avgFloor=sim.avg_floor;
        summary.maxFloor=sim.max_floor;
        summary.milestones=sim.milestones||null;
      }else if(mode==='bloc'){
        summary.avgProgressSteps=sim.avg_progress_steps;
        summary.avgTotalDamage=sim.avg_total_damage??sim.avg_damage;
      }else{
        if(typeof sim.win_rate!=='number'||sim.win_rate<0||sim.win_rate>1)throw Error('模拟站没有返回有效胜率。');
        summary.winRate=sim.win_rate;
        summary.avgSurvivors=sim.avg_survivors;
        summary.avgRounds=sim.avg_rounds;
      }

      reply({result:{
        title:modeCtx.title,mode,zoneId:zoneId||null,team,summary,
        count:customState.importedBox.length,omitted:importedBox.length-customState.importedBox.length
      }});
    }catch(error){
      reply({error:error?.message||'模拟站引擎暂不可用。'});
    }finally{
      if(op==='run')active=false;
    }
  });
})();
