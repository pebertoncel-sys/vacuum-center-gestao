import {StudioStage} from './StudioStage'
import {galleries,modelNames} from './catalog'
import {useEffect,useRef,useState} from 'react'
import {Box,Camera,X,RotateCcw,RotateCw,ArrowLeft,ArrowRight,Plus,Minus,Expand,Play,Pause,Layers,Download} from 'lucide-react'
import a from './line0.webp'
import b from './line1.webp'
import c from './line2.webp'
import './showcase.css'

const names=[['Termoformadora','automática'],['Termoformadora','semiautomática'],['Seladora','de blister']]
const images=[a,b,c]
export function Dialog({title,close,children,wide=false}){
 const ref=useRef()
 useEffect(()=>{
   const dialog=ref.current
   dialog.showModal()
   return ()=>dialog.close()
 },[])
 return <dialog className={'vcDialog '+(wide?'wide':'')} ref={ref} aria-label={title} onCancel={e=>{e.preventDefault();close()}}>
  <header><strong>{title}</strong><button aria-label="Fechar" onClick={close}><X/></button></header>{children}
 </dialog>
}
function Viewer({i,start,close,onMode,selectedPhoto,onPhoto}){
 const [localMode,setLocalMode]=useState(start),[failed,fail]=useState(false),[ready,loaded]=useState(false)
 const ref=useRef(),api=useRef()
 const [localAngle,setLocalAngle]=useState(0),[spin,setSpin]=useState(false),[spread,setSpread]=useState(false)
 const mode=onMode?start:localMode,set=onMode??setLocalMode
 const angle=Math.min(selectedPhoto??localAngle,galleries[i].length-1),setAngle=onPhoto??setLocalAngle
 const [saving,setSaving]=useState(false),[message,setMessage]=useState(''),[size,setSize]=useState('')
 async function exportPoster(){
  setSaving(true);setMessage('')
  try{
   await new Promise(resolve=>setTimeout(resolve,50))
   await api.current.exportPoster(names[i].join(' '))
   setMessage('PNG 8K pronto para download.')
  }catch{setMessage('O dispositivo não conseguiu gerar o PNG 8K.')}
  finally{setSaving(false)}
 }
 useEffect(()=>{
   let active=true
   import('./machine.js').then(({mount})=>{
     if(active){api.current=mount(ref.current,i,true,()=>fail(true));loaded(true)}
   }).catch(()=>active&&fail(true))
   return ()=>{active=false;api.current?.dispose()}
 },[i])
 return <Dialog title={names[i].join(' ')} wide close={close}>
  <div className="viewer">
   <div className="tools">{[['model',Box,'Modelo ilustrativo'],['photo',Camera,'Foto oficial']].map(([key,I,label])=>
    <button key={key} aria-pressed={mode===key} onClick={()=>{set(key);api.current?.setSpin(false);setSpin(false)}}><I/>{label}</button>)}</div>
   <div ref={ref} className="scene" hidden={failed||mode==='photo'}>{!ready&&<span>Carregando modelo…</span>}</div>
   {mode==='photo'&&<div className="catalogViewer">
    <img key={angle} className="catalogPhoto" src={galleries[i][angle]} alt={modelNames[i]+' · imagem '+(angle+1)} onLoad={e=>setSize(e.target.naturalWidth+' × '+e.target.naturalHeight+' px')}/>
    <div className="catalogStrip">{galleries[i].map((src,n)=><button key={src} aria-pressed={angle===n} aria-label={'Ver foto '+(n+1)} onClick={()=>setAngle(n)}><img src={src} alt=""/></button>)}</div>
    <small>Catálogo Vacuum Center · {modelNames[i]} · {size}</small>
   </div>}
   {failed&&mode==='model'&&<div className="scene"><img src={images[i]} alt={names[i].join(' ')}/></div>}
   {mode==='photo'?null:failed?<small>Visualização estática · 3D indisponível neste dispositivo</small>:<>
   <div className="tools">
    {[[RotateCcw,'Girar à esquerda',()=>api.current?.rotate(-.4)],[RotateCw,'Girar à direita',()=>api.current?.rotate(.4)],[Minus,'Reduzir',()=>api.current?.zoom(.85)],[Plus,'Ampliar',()=>api.current?.zoom(1.18)]].map(([I,label,fn])=><button aria-label={label} key={label} onClick={fn}><I/></button>)}
   </div>
   <div className="studioControls">
    <button disabled={!ready} aria-pressed={spin} onClick={()=>{api.current.setSpin(!spin);setSpin(!spin)}}>{spin?<Pause/>:<Play/>}{spin?'Pausar volta':'Volta 360°'}</button>
    <button disabled={!ready} aria-pressed={spread} onClick={()=>{api.current.setSpread(spread?0:1);setSpread(!spread)}}><Layers/>Vista explodida</button>
    <button disabled={!ready||saving} onClick={exportPoster}><Download/>{saving?'Gerando PNG…':'Exportar PNG 8K'}</button>
   </div><small role="status">{message}</small><small>Arraste para girar · Use a roda do mouse ou dois dedos para ampliar</small></>}
  </div>
 </Dialog>
}
export default function Showcase({selection,onSelect,visibleMode,onView,onMode,selectedPhoto,onPhoto}={}){
 const [localIndex,setLocalIndex]=useState(0),[localView,setLocalView]=useState(false)
 const i=selection??localIndex, set=onSelect??setLocalIndex,view=visibleMode??localView,open=onView??setLocalView
 return <>
 <StudioStage index={i} select={set} open={open} covered={!!view}/>
 {view&&<Viewer i={i} start={view} onMode={onMode} selectedPhoto={selectedPhoto} onPhoto={onPhoto} close={()=>open(false)}/>}
 </>
}
