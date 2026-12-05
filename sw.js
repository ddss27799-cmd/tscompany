const C='quik-v26',F=['./','home.html','home.js','invite.html','invite.js','invite.css','i.html','invite_guest.js','index.html','support.html','owner.html','reset.html','dino.html','events.html','connect.html','apps.html','tokens.html','space.html','404.html','style.css','ui.css','common.js','support.js','owner.js','reset.js','dino.js','events.js','connect.js','apps.js','tokens.html','tokens.js','marketplace.html','marketplace.js','authenticator.html','authenticator.js','space.js','call.js','404.html','icon.svg','manifest.json','calendar.html','calendar.js','christmas-theme.css','christmas-pages.css','games.html','games.js','inventory.html','inventory.js','creator.html','creator.js','ny.html','ny.js','christmas-dino.svg','christmas-icon-192.png','christmas-icon-512.png','christmas-gift.png','christmas-boy.png','cosmetics.css','gifts.css','gifts.js','nft_market.html','nft_market.js','gift-common.png','gift-rare.png','gift-epic.png','gift-mythic.png','gift-combined.png','crystal.png','coin.png'];
self.addEventListener('install',e=>{self.skipWaiting();e.waitUntil(caches.open(C).then(c=>c.addAll(F)).catch(()=>{}))});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C).map(x=>caches.delete(x)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{
  const u=new URL(e.request.url);
  if(e.request.method!=='GET'||u.origin!==location.origin)return;
  e.respondWith(fetch(e.request).then(r=>{const c=r.clone();caches.open(C).then(x=>x.put(e.request,c));return r}).catch(()=>caches.match(e.request)));
});
