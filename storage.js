// Replace this adapter with a remote implementation in a later phase.
window.DiceStorage = (()=>{
 const key='dice-race:v1';
 return {
 async load(){try{const raw=localStorage.getItem(key);return raw?JSON.parse(raw):null;}catch(e){return null;}},
 async save(state){try{localStorage.setItem(key,JSON.stringify(state));return true;}catch(e){return false;}},
 async clear(){try{localStorage.removeItem(key);return localStorage.getItem(key)===null;}catch(e){return false;}}
 };
})();
