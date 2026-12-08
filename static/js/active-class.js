/* A remembered class belongs to an account, and must still be in its roster. */
(function(root){
  'use strict';
  const key=(role,email)=>'eagleide-active-class-v1:'+role+':'+String(email||'').trim().toLowerCase();
  function resolve(role,email,classes,current,storage=root.localStorage){
    const ids=classes.map(c=>c.id).filter(Boolean);
    if(ids.includes(current))return current;
    try{const saved=email&&storage.getItem(key(role,email));if(ids.includes(saved))return saved;}catch{}
    return ids[0]||null;
  }
  function remember(role,email,id,storage=root.localStorage){
    if(!email)return;
    try{if(id)storage.setItem(key(role,email),id);else storage.removeItem(key(role,email));}catch{}
  }
  const api={resolve,remember};
  if(typeof module==='object'&&module.exports)module.exports=api;else root.EagleActiveClass=api;
})(typeof window==='object'?window:globalThis);
