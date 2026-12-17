(() => {
  "use strict";
  // Original short synthesized chimes. No network requests or audio assets.
  const key = "dice-race-sound-enabled";
  let enabled = true, ctx, master;
  try { enabled = localStorage.getItem(key) !== "off"; } catch {}
  function unlock() {
    if (!enabled) return;
    try {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      if (!ctx) {
        ctx = new Audio();
        master = ctx.createGain(); master.gain.value = .22; master.connect(ctx.destination);
      }
      if (ctx.state !== "running") ctx.resume().catch(() => {});
    } catch {}
  }
  document.addEventListener("pointerdown", unlock, {passive:true});
  document.addEventListener("keydown", unlock);
  document.addEventListener("click", unlock);
  document.addEventListener("touchend", unlock, {passive:true});
  function note(freq, offset, duration, volume, type="sine") {
    const t = ctx.currentTime + offset + .015;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = type; osc.frequency.value = freq;
    gain.gain.setValueAtTime(.0001,t);
    gain.gain.exponentialRampToValueAtTime(volume,t+.012);
    gain.gain.exponentialRampToValueAtTime(.0001,t+duration);
    osc.connect(gain); gain.connect(master); osc.start(t); osc.stop(t+duration+.02);
    osc.onended = () => {osc.disconnect(); gain.disconnect();};
  }
  function bell(freq, offset, duration=.32, volume=.22) {
    note(freq,offset,duration,volume,"sine");
    note(freq*2.01,offset,duration*.6,volume*.24,"sine");
    note(freq*3.99,offset,duration*.3,volume*.08,"sine");
  }
  function play(kind, delay = 0) {
    if (!enabled || !ctx || ctx.state !== "running" || document.hidden) return;
    try {
      const ring = (freq, offset, duration, volume) => bell(freq, offset + delay, duration, volume);
      switch(kind) {
        case "ready": bell(1046.5,0,.21,.19); bell(1568,.06,.23,.12); break;
        case "tie": bell(783.99,0,.25); bell(987.77,.12,.3); break;
        case "tick": bell(880,0,.14,.18); break;
        case "level": [659.25,830.61,987.77,1318.51,1661.22].forEach((f,i)=>ring(f,i*.065,.38,.20)); break;
        case "buzzer":
          for (let i = 0; i < 3; i++) {
            note(145,i*.22,.16,.60,"sawtooth"); note(216,i*.22,.16,.30,"square");
          }
          break;
        case "tieComplete": [659.25,987.77,1318.51].forEach((f,i)=>bell(f,i*.1,.36,.25)); break;
        case "round": [523.25,783.99,1046.5].forEach((f,i)=>bell(f,i*.085,.42,.22)); break;
        case "winner": [523.25,659.25,783.99,1046.5,783.99,1046.5,1318.51,1567.98].forEach((f,i)=>bell(f,i*.12,.65,.24)); [523.25,659.25,783.99,1046.5].forEach(f=>bell(f,1.0,.9,.16)); break;
      }
    } catch {}
  }
  function setEnabled(value) {
    enabled = Boolean(value);
    try {localStorage.setItem(key,enabled?"on":"off");} catch {}
    if (enabled) unlock();
    if (master && ctx) master.gain.setValueAtTime(enabled?.22:0,ctx.currentTime);
  }
  window.DRSound = Object.freeze({play,setEnabled,get enabled(){return enabled;}});
})();
