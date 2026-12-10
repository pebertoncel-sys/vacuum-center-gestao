const prefix='vacuum-demo:'+self.registration.scope+':'
const current=prefix+'__BUILD__'
const assets=__PRECACHE__
const index=new URL('index.html',self.registration.scope).href
const known=new Set(assets.map(path=>new URL(path,self.registration.scope).href))
self.addEventListener('install',event=>{
 event.waitUntil(caches.open(current).then(cache=>cache.addAll(assets.map(path=>new Request(new URL(path,self.registration.scope),{cache:'reload'})))))
})
self.addEventListener('activate',event=>{
 event.waitUntil((async()=>{
  const keys=await caches.keys()
  await Promise.all(keys.filter(key=>key.startsWith(prefix)&&key!==current).map(key=>caches.delete(key)))
  await self.clients.claim()
 })())
})
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url)
 if(event.request.method!=='GET'||url.origin!==location.origin)return
 const entry=url.pathname===new URL(index).pathname||url.pathname===new URL(self.registration.scope).pathname
 if(!entry&&!known.has(url.href))return
 event.respondWith((async()=>{
  const cache=await caches.open(current)
  return await cache.match(entry?index:event.request)||fetch(event.request)
 })())
})
