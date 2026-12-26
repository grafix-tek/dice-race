'use strict';
// Persistence adapter: a later remote adapter can expose the same methods.
window.DiceStorage = (() => {
  const key = 'dice-race';
  const legacyKey = 'dice-race:v1';
  const schemaVersion = 1;
  const palette = Object.freeze([
    ['White','#ffffff'], ['Gray','#b0b0b0'], ['Blue','#75b9f0'], ['Gold','#f4c45c'],
    ['Green','#85d5a3'], ['Purple','#ba9be8'], ['Coral','#f29b83'], ['Teal','#70d1c5'],
    ['Pink','#f5a5c5'], ['Red','#e87b7b'], ['Peach','#e8b480'], ['Lime','#b4c879']
  ].map(Object.freeze));
  const defaultPrimary = '#75b9f0', defaultSecondary = '#f4c45c';
  const validColors = new Set(palette.map(([,color]) => color));
  function defaults(){return {schemaVersion,round:1,started:false,remember:true,primaryColor:defaultPrimary,secondaryColor:defaultSecondary};}
  function normalize(value){
    if(!value || typeof value!=='object' || Array.isArray(value)) return defaults();
    const d={...defaults(),...value,schemaVersion};
    d.remember=value.remember!==false;
    if(d.remember && Number.isInteger(value.round) && value.round>=1 && value.round<=32){
      d.round=value.round; d.started=value.started===true;
      if(!d.started)d.round=1;
    }
    if(validColors.has(value.primaryColor))d.primaryColor=value.primaryColor;
    if(validColors.has(value.secondaryColor))d.secondaryColor=value.secondaryColor;
    if(d.secondaryColor===d.primaryColor)d.secondaryColor=d.primaryColor===defaultSecondary?defaultPrimary:defaultSecondary;
    return d;
  }
  function decode(raw){
    if(raw===null)return null;
    try{const v=JSON.parse(raw);return v && typeof v==='object' && !Array.isArray(v) && (v.schemaVersion===undefined||v.schemaVersion===schemaVersion) && typeof v.remember==='boolean' && (v.remember===false||(Number.isInteger(v.round)&&v.round>=1&&v.round<=32&&typeof v.started==='boolean'))?v:null;}catch{return null;}
  }
  function appKeys(){return Array.from({length:localStorage.length},(_,i)=>localStorage.key(i)).filter(k=>k===key||(k&&k.startsWith(key+':')));}
  function removeLegacy(){for(const k of appKeys())if(k!==key){localStorage.removeItem(k);if(localStorage.getItem(k)!==null)throw Error('Legacy removal failed');}}
  function writeVerified(value){
    const currentRaw=localStorage.getItem(key);
    const current=decode(currentRaw);
    if(currentRaw!==null && !current)throw Error('Unknown saved Dice Race schema.');
    // Preserve multiplayer credentials and pending replay information while the
    // standalone scorecard updates only its own progress and color preferences.
    const raw=JSON.stringify(normalize({
      ...current,
      ...value,
      // The standalone scorecard never writes managed fields from its in-memory
      // snapshot. Preserve the latest shared values in case another tab changed them.
      managed:current?.managed??null,
      pendingReplay:current?.pendingReplay??null
    }));
    localStorage.setItem(key,raw);
    return localStorage.getItem(key)===raw;
  }
  let warning='';
  return {
    palette,defaultPrimary,defaultSecondary,defaults,
    get warning(){return warning;},
    async load(){
      warning='';
      try{
        const currentRaw=localStorage.getItem(key), oldRaw=localStorage.getItem(legacyKey);
        const current=decode(currentRaw), old=decode(oldRaw);
        // Never overwrite a newer/unknown canonical schema on load.
        if(currentRaw!==null && !current){warning='Saved data could not be read. You can clear it in Game Menu.';return old?normalize(old):null;}
        if(current){
          // The permanent record is authoritative if both keys exist.
          if(appKeys().some(k=>k!==key)){
            try{if(writeVerified(current))removeLegacy();else throw Error('Verification failed');}catch{warning='Older saved data could not be cleaned up. Your current progress is still available.';}
          }
          return normalize(current);
        }
        if(old){
          try{if(!writeVerified(old))throw Error('Verification failed');removeLegacy();}
          catch{warning='Storage migration could not finish. Your older saved progress has been retained.';}
          return normalize(old);
        }
        if(oldRaw!==null)warning='Older saved data could not be read. You can clear it in Game Menu.';
        return null;
      }catch{warning='Browser storage unavailable. Progress may not be saved.';return null;}
    },
    async save(state){try{if(!writeVerified(state))return false;removeLegacy();return true;}catch{return false;}},
    async clear(){
      // Delete All Stored Data is local-first. Try to leave an active managed game,
      // but never make standalone play or local cleanup depend on the API being online.
      try{
        const saved=decode(localStorage.getItem(key));
        const managed=saved&&saved.managed;
        if(window.DREnvironment?.canUseProductionBackend===true&&managed&&/^\\d{6}$/.test(String(managed.sessionId||''))&&/^[a-f0-9]{64}$/i.test(String(managed.playerToken||''))){
          const controller=new AbortController();
          const timer=setTimeout(()=>controller.abort(),1500);
          try{
            await fetch('https://dice-race-api.grafixtek001.workers.dev/api/sessions/'+managed.sessionId+'/leave',{
              method:'POST',
              headers:{'Content-Type':'application/json','Authorization':'Bearer '+managed.playerToken},
              body:'{}',cache:'no-store',keepalive:true,signal:controller.signal
            });
          }catch{}finally{clearTimeout(timer);}
        }
      }catch{}
      try{for(const k of appKeys())localStorage.removeItem(k);return appKeys().length===0;}catch{return false;}
    }
  };
})();
