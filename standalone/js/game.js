'use strict';
const $=id=>document.getElementById(id), S=window.DiceStorage, rounds=window.DiceRounds;
const dots=[[],[[50,50]],[[23,23],[77,77]],[[23,23],[50,50],[77,77]],[[23,23],[77,23],[23,77],[77,77]],[[23,23],[77,23],[50,50],[23,77],[77,77]],[[23,23],[77,23],[23,50],[77,50],[23,77],[77,77]]];
let state=S.defaults(), page='home', menuReturn='home', wake=null, queue=Promise.resolve(), clearing=false;
function face(n,color){return `<rect x="1" y="1" width="98" height="98" rx="12" fill="${color}" stroke="#777" stroke-width="1"/>`+dots[n].map(([x,y])=>`<circle cx="${x}" cy="${y}" r="8" fill="#111"/>`).join('');}
function drawing(values,primary=state.primaryColor,secondary=state.secondaryColor,round=state.round){const rows=Math.ceil(values.length/5);return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 540 ${108*rows}" role="img" aria-label="${values.join(', ')}">${values.map((n,i)=>`<g transform="translate(${i%5*108+4} ${Math.floor(i/5)*108+4})">${face(n,round<=6||n%2===0?primary:secondary)}</g>`).join('')}</svg>`;}
function notice(message){$('notice').textContent=message;}
function persist(){if(clearing)return queue;const snapshot={...state};queue=queue.then(async()=>{const ok=await S.save(snapshot);if(!ok)notice('Browser storage unavailable or cleanup incomplete. Your changes may not be saved.');});return queue;}
function buildPalette(id,which){
  const container=$(id);
  for(const [name,color] of S.palette){
    const button=document.createElement('button');button.type='button';button.className='swatch';button.dataset.color=color;button.style.setProperty('--swatch',color);button.setAttribute('aria-label',name);button.title=name;
    button.innerHTML='<span class="swatch-mark" aria-hidden="true"></span><span class="swatch-name"></span>';button.querySelector('.swatch-name').textContent=name;
    button.onclick=()=>{if(clearing||color===state[which==='primaryColor'?'secondaryColor':'primaryColor'])return;state[which]=color;persist();renderColors();renderDice();};container.append(button);
  }
}
function renderColors(){
  for(const [id,which,other] of [['primaryPalette','primaryColor','secondaryColor'],['secondaryPalette','secondaryColor','primaryColor']]){
    for(const button of $(id).children){const chosen=button.dataset.color===state[which],blocked=button.dataset.color===state[other];button.disabled=blocked;button.setAttribute('aria-pressed',String(chosen));button.querySelector('.swatch-mark').textContent=chosen?'✓':blocked?'×':'';}
  }
  $('colorPreview').innerHTML=drawing([6,6,6,5,5],state.primaryColor,state.secondaryColor,7);
}
function renderDice(){
  $('logo').innerHTML=[5,6].map((n,i)=>`<svg viewBox="0 0 100 100" aria-hidden="true">${face(n,i?state.secondaryColor:state.primaryColor)}</svg>`).join('');
  $('dice').innerHTML=state.round<=31?drawing(rounds[state.round-1]):'';
}
function render(){
  for(const p of ['home','game','settings','sharePage','colorPage'])$(p).hidden=p!==page;
  $('continue').hidden=!state.started;$('continue').textContent=state.round===32?'View completed game':`Continue Game · ${state.round}/31`;
  $('resume').disabled=!state.started;$('remember').checked=state.remember;
  $('round').textContent=state.round===32?'ROUND 31 / 31':`ROUND ${state.round} / 31`;
  $('dice').hidden=state.round===32;$('complete').hidden=state.round!==32;
  $('back').disabled=state.round===1;$('next').disabled=state.round===32;$('next').textContent=state.round===31?'Finish ✓':'Next ›';
  $('menu').textContent=['settings','sharePage','colorPage'].includes(page)?'‹ Return':'☰ Menu';
  $('menu').setAttribute('aria-label',['settings','sharePage','colorPage'].includes(page)?'Return':'Game menu');
  renderDice();if(page==='colorPage')renderColors();syncWake();
}
function go(p){if(clearing)return;page=p;render();}
function start(){state.started=true;state.round=1;notice('');persist();go('game');}
$('new').onclick=()=>{if(!state.started||confirm('Start a new game and replace current progress?'))start();};
$('continue').onclick=()=>go('game');$('resume').onclick=()=>go('game');$('homeBtn').onclick=()=>go('home');
$('menu').onclick=()=>{if(page==='sharePage'||page==='colorPage')go('settings');else if(page==='settings')go(menuReturn);else{menuReturn=page;go('settings');}};
$('back').onclick=()=>{if(state.round>1){state.round--;persist();render();}};
$('next').onclick=()=>{if(state.round<32){state.round++;persist();render();}};
$('reset').onclick=()=>{if(confirm('Reset to round 1? Your dice colors will be kept.'))start();};
$('remember').onchange=()=>{state.remember=$('remember').checked;persist();};
$('delete').onclick=async()=>{
  if(clearing||!confirm('Delete all saved Dice Race progress and color preferences in this browser?'))return;
  clearing=true;$('delete').disabled=true;
  await queue;const ok=await S.clear();state=S.defaults();page='home';menuReturn='home';clearing=false;$('delete').disabled=false;
  render();notice(ok?'Saved Dice Race data deleted.':'Could not clear browser storage. Use browser site settings.');
};
$('colors').onclick=()=>go('colorPage');$('colorBack').onclick=()=>go('settings');
$('defaultColors').onclick=()=>{state.primaryColor=S.defaultPrimary;state.secondaryColor=S.defaultSecondary;persist();renderColors();renderDice();};
$('print').onclick=()=>window.print();$('share').onclick=()=>go('sharePage');$('shareBack').onclick=()=>go('settings');
let wakePending=false;
async function syncWake(){const wanted=(page==='game'||page==='sharePage')&&!document.hidden;if(!wanted){if(wake){const old=wake;wake=null;try{await old.release();}catch{}}return;}if(wake||wakePending||!navigator.wakeLock)return;wakePending=true;try{const lock=await navigator.wakeLock.request('screen');if((page!=='game'&&page!=='sharePage')||document.hidden){await lock.release();return;}wake=lock;lock.addEventListener('release',()=>{if(wake===lock)wake=null;});}catch{}finally{wakePending=false;}}
document.addEventListener('visibilitychange',syncWake);window.addEventListener('focus',syncWake);
function fullLabel(){$('full').textContent=document.fullscreenElement?'✕ Exit full screen':'⛶ Full screen';}
document.addEventListener('fullscreenchange',fullLabel);
$('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen();else throw Error();}catch{notice('Full screen is not supported by this browser. You can still play normally.');}fullLabel();};
buildPalette('primaryPalette','primaryColor');buildPalette('secondaryPalette','secondaryColor');
// Paper remains neutral and ink-friendly regardless of the player's display colors.
$('paper').innerHTML=rounds.map((r,i)=>`<div class="paper-round">Round ${i+1} ${drawing(r,'#ffffff','#aaaaaa',i+1)}</div>`).join('');
(async()=>{const saved=await S.load();if(saved)state=saved;if(S.warning)notice(S.warning);render();})();
