(() => {
  'use strict';
  const source = window.MegaSources;
  const ids = Object.fromEntries(source.raids.map(raid=>[raid.key,raid.mega]));
  const hour = 3600000;
  const geodeKeys = source.mega.geodes.KEYS;
  const weeklyIds = {'mewtwonite-x':71501,'mewtwonite-y':71502,latiasite:73801,latiosite:73811,'blue-orb':73821,'red-orb':73831,meteorite:73841,diancite:77191};
  const queueExcluded = new Set([
    ...geodeKeys,...Object.keys(weeklyIds),
    'audinite','kangaskhanite','metagrossite','alakazite',
    'gardevoirite','salamencite','garchompite'
  ]);
  const canQueue = key => !queueExcluded.has(key);
  function orderQueue(entries,sort,count){
    if(!sort.shiny&&!sort.direction)return entries;
    const direction=sort.direction==='asc'?1:-1;
    return entries.map(target=>({target,left:sort.direction?count(target):null}))
      .sort((a,b)=>{
        const byVariant=Number(b.target.variant==='shiny')-Number(a.target.variant==='shiny');
        if(sort.shiny&&byVariant)return byVariant;
        return Number(a.left===null)-Number(b.left===null)||direction*(a.left-b.left);
      }).map(({target})=>target);
  }
  function matchesPrediction(prediction,key,variant){
    return prediction?.pick===key&&Number.isFinite(prediction.left)&&(prediction.shiny?'shiny':'normal')===variant;
  }
  const build = 'app.4fd8e4e847.js';
  const weather = {rain:'下雨',storm:'雷暴',gale:'狂风',snow:'下雪',blizzard:'暴风雪'};
  function chance(key, slot) {
    let n = 2166136261;
    for (const c of 'mraid:' + key + '|' + slot) n = Math.imul(n ^ c.charCodeAt(0), 16777619);
    n = Math.imul(n ^ (n >>> 16), 2246822507);
    n = Math.imul(n ^ (n >>> 13), 3266489909);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  }
  function active(key, slot) {
    let run = 0;
    while (run < 16 && chance(key, slot - run) < source.mega.chapter.EVENT) run++;
    return run % 2 === 1;
  }
  function next(key, slot) {
    for (let offset = 1; offset <= 720; offset++) {
      if (active(key, slot + offset)) return (slot + offset) * hour;
    }
    return null;
  }
  function found(state, key, shiny) {
    const counts = (shiny ? state?.mega?.s : state?.mega?.g)?.[key];
    return (Number(counts?.[0]) || 0) + (Number(counts?.[1]) || 0);
  }
  window.MegaStoneRules = {ids, hour, geodeKeys, weeklyIds, canQueue, orderQueue, matchesPrediction, build, weather, active, next, found};
})();


