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
    const fights=(reach.legend_fights||[]).filter(fight=>fight.elite_template);
    const workerPool=new worker.EngineWorkerPool(1,{gameDataBytes:worker.buildSlimEngineDataBytes(raw)});
    return {modes,box,engine,gameData,fights,reach,workerPool,meta:raw.meta};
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
      const {modes,box,engine,gameData,fights,reach,workerPool,meta}=await assets;
      const key=fight=>fight.zone_id+':'+fight.foe_id;
      const chroma=fight=>modes.isLegendChromaCapable(gameData,fight);
      if(op==='list'){
        reply({result:{version:meta?.version,build:meta?.build,bosses:fights.map(fight=>({
          key:key(fight),name:fight.desc,region:fight.region,chroma:chroma(fight)
        }))}});
        return;
      }
      const fight=fights.find(item=>key(item)===options?.boss);
      const tier=Number(options?.tier),runs=Number(options?.runs);
      if(!fight||!Number.isInteger(tier)||tier<1||tier>(chroma(fight)?6:5))throw Error('这个首领没有所选档位。');
      if(![100,300,1000].includes(runs))throw Error('请选择有效的复测场数。');
      const importedBox=(options?.mons||[]).map((mon,index)=>({
        id:mon.id,uid:'box-'+index,level:mon.level,rank:mon.rank,shiny:mon.shiny,taste:mon.taste
      }));
      const customState=box.normalizeCustomState({
        importedBox,allyShinyBonus:0,allyShinyBonusByRegion:options?.bonus,
        simRuns:runs,explicitEmpty:true
      },gameData);
      if(!customState.importedBox.length)throw Error('模拟站数据库没有识别到仓库中的宝可梦。');
      const cfgSnapshot={...modes.getDefaultModeConfig(gameData),legendEliteKey:key(fight),legendEliteTier:tier};
      const modeCtx=modes.resolveModeContext('legend_elite',cfgSnapshot,gameData,reach);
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
      reply({progress:'已找到推荐阵容，正在复测胜率…'});
      const result=await engine.runCustomSimulation({
        customState:{...customState,roster:search.roster},modeCtx,cfgSnapshot,gameData,workerPool
      });
      const winRate=result.sim?.win_rate;
      if(typeof winRate!=='number'||winRate<0||winRate>1)throw Error('模拟站没有返回有效胜率。');
      const team=search.roster.map(mon=>({
        boxIndex:/^box-\d+$/.test(mon.boxUid)?Number(mon.boxUid.slice(4)):null,
        id:mon.id,
        name:gameData.pokemonById.get(mon.id)?.name_zh||'#'+mon.id,
        level:mon.level,rank:mon.rank,shiny:mon.shiny,
        ban:mon.ban.map(move=>gameData.moves?.[move]?.name_zh||move)
      }));
      reply({result:{
        title:modeCtx.title,team,winRate,runs:result.sim.runs??runs,
        count:customState.importedBox.length,omitted:importedBox.length-customState.importedBox.length
      }});
    }catch(error){
      reply({error:error?.message||'模拟站引擎暂不可用。'});
    }finally{
      if(op==='run')active=false;
    }
  });
})();
