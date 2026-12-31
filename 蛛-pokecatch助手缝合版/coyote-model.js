(() => {
  'use strict';
  const defaultScript={channel:'A',strength:3,durationMs:1000,waveform:{frequency:40,levels:[0,10,20,10]}};
  const maxStrength=100;
  const caps={durationSeconds:10,level:30};
  function parse(text){
    const data=JSON.parse(text);
    const {channel,strength,durationMs:legacyDuration,waveform}=data||{};
    const seconds=data?.durationSeconds??(Number.isInteger(legacyDuration)&&legacyDuration>=100&&legacyDuration%100===0
      ?Math.ceil(legacyDuration/1000):NaN);
    if(!['A','B','AB'].includes(channel))throw Error('channel 须为 A、B 或 AB。');
    if(!Number.isInteger(strength)||strength<0||strength>maxStrength)throw Error('strength 须为 0–'+maxStrength+' 的整数。');
    if(!Number.isInteger(seconds)||seconds<1||seconds>caps.durationSeconds){
      throw Error('durationSeconds 须为 1–10 的整数。');
    }
    if(!Number.isInteger(waveform?.frequency)||waveform.frequency<10||waveform.frequency>100||
      !Array.isArray(waveform.levels)||waveform.levels.length<1||waveform.levels.length>40||
      waveform.levels.some(n=>!Number.isInteger(n)||n<0||n>caps.level)){
      throw Error('waveform.frequency 须为 10–100，levels 须包含 1–40 个 0–30 的整数。');
    }
    return {channel,strength,durationMs:seconds*1000,waveform:{frequency:waveform.frequency,levels:[...waveform.levels]}};
  }
  function nextCapture(previous,current){
    const snapshot=current?.active===true&&Number.isSafeInteger(current.zone)&&Number.isSafeInteger(current.foe)&&
      Number.isSafeInteger(current.failures)&&current.failures>=0?current:null;
    const sameChallenge=snapshot&&previous&&snapshot.zone===previous.zone&&
      snapshot.foe===previous.foe&&snapshot.mode===previous.mode&&snapshot.session===previous.session;
    const added=sameChallenge?Math.max(0,snapshot.failures-previous.failures):0;
    return {snapshot,added,failed:added===1&&!snapshot.complete};
  }
  function packet(config=null,frame=0,sequence=0,setStrength=false){
    const bytes=new Uint8Array(20);
    bytes[0]=0xb0;
    bytes[1]=(sequence<<4)|(setStrength?0x0f:0);
    const hasSplit=!!(config&&(config.A||config.B));
    for(const [i,channel] of ['A','B'].entries()){
      let enabled=false, strength=0, waveform=null;
      if(hasSplit){
        const ch=config[channel];
        if(ch&&ch.enabled){
          const frameLimit=Number.isFinite(ch.frameCount)?ch.frameCount:Infinity;
          enabled=setStrength||frame<frameLimit;
          strength=ch.strength??0;
          waveform=ch.waveform;
        }
      }else if(config?.channel?.includes(channel)){
        enabled=true;
        strength=i?config.strengthB??config.strength:config.strength;
        waveform=config.waveform;
      }
      bytes[2+i]=setStrength&&enabled?Math.max(0,Math.min(maxStrength,Math.round(strength))):0;
      const offset=4+i*8;
      bytes.fill(enabled&&waveform?waveform.frequency:10,offset,offset+4);
      if(enabled&&!setStrength&&waveform?.levels?.length){
        for(let j=0;j<4;j++)bytes[offset+4+j]=waveform.levels[(frame*4+j)%waveform.levels.length];
      }
    }
    return bytes;
  }
  window.SpiderCoyote={defaultScript,maxStrength,parse,nextCapture,packet};
})();
