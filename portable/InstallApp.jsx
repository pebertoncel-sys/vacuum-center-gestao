import {useEffect,useState} from 'react'
import {Smartphone,Share2} from 'lucide-react'
import {Dialog} from './Showcase'

const hosted=Boolean(document.querySelector('link[rel=manifest]'))
const site='https://vacuum-center-gestao-demo.frankhome64.chatgpt.site/'
let installEvent=null
const standalone=()=>matchMedia('(display-mode: standalone)').matches||navigator.standalone===true
if(hosted){
 window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;window.dispatchEvent(new Event('vc-install-change'))})
 window.addEventListener('appinstalled',()=>{installEvent=null;window.dispatchEvent(new Event('vc-install-change'))})
}
const offlineReady=hosted&&'serviceWorker' in navigator
 ?navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>true).catch(()=>false)
 :Promise.resolve(false)

export function InstallApp(){
 const [open,setOpen]=useState(false),[ready,setReady]=useState(null),[message,setMessage]=useState('')
 const [canInstall,setCanInstall]=useState(Boolean(installEvent))
 useEffect(()=>{
  let active=true
  offlineReady.then(value=>{if(active)setReady(value)})
  const update=()=>setCanInstall(Boolean(installEvent))
  update()
  window.addEventListener('vc-install-change',update)
  return ()=>{active=false;window.removeEventListener('vc-install-change',update)}
 },[])
 const ios=/iPad|iPhone|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
 const android=/Android/.test(navigator.userAgent)
 const shareUrl=hosted?new URL('./',document.baseURI).href:site
 async function share(){
  try{
   if(navigator.share)await navigator.share({title:'Vacuum Center · Demonstração',url:shareUrl})
   else{await navigator.clipboard.writeText(shareUrl);setMessage('Link copiado.')}
  }catch(e){if(e.name!=='AbortError')setMessage('Você pode copiar o endereço exibido abaixo.')}
 }
 async function install(){
  const event=installEvent;if(!event)return
  installEvent=null;setCanInstall(false)
  try{await event.prompt();await event.userChoice}catch{setMessage('Use o menu do navegador para instalar.')}
 }
 return <><button type="button" className="vc-replay installLink" onClick={()=>{setMessage('');setOpen(true)}}><Smartphone/>Instalar ou compartilhar</button>
 {open&&<Dialog title="Instalar ou compartilhar" close={()=>setOpen(false)}>
  <div className="pad installHelp">
   <p>{!hosted?'Abra o link da demonstração no navegador do aparelho para instalar.':standalone()?'O aplicativo já está aberto pela tela de início.':ios?'No Safari, toque em Compartilhar e em Adicionar à Tela de Início. Ative Abrir como App da Web, se aparecer, e confirme.':android?'No Chrome, abra o menu e escolha Instalar aplicativo ou Adicionar à tela inicial.':'No Edge ou no Chrome, use o ícone de instalação da barra de endereço ou a opção de instalar no menu do navegador.'}</p>
   {hosted&&<p role="status">{ready===null?'Preparando o primeiro acesso offline…':ready?'Pronto para usar offline neste navegador.':'O navegador não conseguiu preparar o modo offline. Reabra o link com conexão.'}</p>}
   {canInstall&&!standalone()&&<button className="btn primary" onClick={install}>Instalar aplicativo</button>}
   <p>Os registros ficam neste aparelho. Para levá-los a outro, use Dados e backup.</p>
   <a href={shareUrl}>{shareUrl}</a>
   <button className="btn" onClick={share}><Share2/>{navigator.share?'Compartilhar link':'Copiar link'}</button>
   {message&&<p role="status">{message}</p>}
  </div>
 </Dialog>}</>
}
