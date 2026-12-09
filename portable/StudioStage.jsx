import {useState,useRef,useEffect} from 'react'
import {Camera,Layers,Maximize,ChevronLeft,ChevronRight,Play,Pause} from 'lucide-react'
import {galleries,modelNames} from './catalog'
import frame0 from './line0.webp'
import frame1 from './line1.webp'
import frame2 from './line2.webp'
import './studio-stage.css'

const frames=[frame0,frame1,frame2]
const lines=['Termoformagem automática','Termoformagem semiautomática','Selagem de blister']
const descriptions=['Termoformadora automática contínua','Termoformadora semiautomática','Seladora de blister de giro']
function LiveModel({index,spin,spread,cycle,enabled,onFallback}){
  const container=useRef(),engine=useRef(),[ready,setReady]=useState(false)
  useEffect(()=>{
    if(!enabled)return
    let active=true
    setReady(false)
    import('./machine.js').then(({mount})=>{
      if(!active)return
      engine.current=mount(container.current,index,false,()=>{if(active){setReady(false);onFallback()}})
      setReady(true)
    }).catch(()=>{if(active)onFallback()})
    return ()=>{active=false;engine.current?.dispose();engine.current=null}
  },[index,enabled])
  useEffect(()=>{engine.current?.setSpin(spin)},[spin,ready])
  useEffect(()=>{engine.current?.setSpread(spread?1:0)},[spread,ready])
  useEffect(()=>{engine.current?.setCycle(cycle)},[cycle,ready])
  return <div className="liveStage" ref={container} aria-label="Modelo tridimensional ilustrativo">
    {(!ready||!enabled)&&<img src={frames[index]} className="stillMachine" alt="Ilustração tridimensional da máquina"/>}
  </div>
}
export function StudioStage({index,select,open,covered}){
  const [photo,choosePhoto]=useState(false),[spin,setSpin]=useState(false),[spread,setSpread]=useState(false),[failed,fail]=useState(false),[cycle,setCycle]=useState(false)
  const stage=useRef()
  const [visible,setVisible]=useState(true)
  useEffect(()=>{
    const observer=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting))
    observer.observe(stage.current)
    return ()=>observer.disconnect()
  },[])
  function switchModel(next){select(next);setSpin(false);setSpread(false);setCycle(false);fail(false)}
  return <section className="vcStudio" ref={stage} aria-label="Estúdio de máquinas">
    <div className="studioField">
      <div className="studioCopy">
        <span className="studioKicker"><i/>Estúdio de máquinas</span>
        <h2 key={index}>{modelNames[index]}</h2>
        <p>{descriptions[index]}</p>
        <div className="stageActions">
          <button onClick={()=>open('model')}><Maximize/>Explorar em 3D</button>
          <button onClick={()=>open('photo')}><Camera/>Ver galeria</button>
        </div>
      </div>
      <div className={'studioBench'+(photo?' isPhoto':'')}>
        <div className="benchOrbit" aria-hidden="true"/>
        {photo?<img key={index} className="realMachine" src={galleries[index][0]} alt={'Imagem oficial '+modelNames[index]}/>:
          <LiveModel key={index} index={index} enabled={!covered&&visible&&!failed} spin={spin&&visible} spread={spread} cycle={cycle} onFallback={()=>fail(true)}/>}
        <div className="benchBar">
          <small>{photo?'Catálogo oficial':failed?'Ilustração estática':'Modelo ilustrativo · arraste para girar'}</small>
          <div>
            <button aria-label="Alternar fotografia oficial" title="Alternar fotografia oficial" aria-pressed={photo} onClick={()=>choosePhoto(!photo)}><Camera/></button>
            {!photo&&!failed&&<><button className="cycleControl" aria-pressed={cycle} onClick={()=>{setSpread(false);setCycle(!cycle)}}>{cycle?'Parar ciclo':'Ver ciclo'}</button><button title="Rotação automática" aria-label="Rotação automática" aria-pressed={spin} onClick={()=>setSpin(!spin)}>{spin?<Pause/>:<Play/>}</button>
            <button title="Separar conjuntos" aria-label="Separar conjuntos" aria-pressed={spread} onClick={()=>{setCycle(false);setSpread(!spread)}}><Layers/></button></>}
          </div>
        </div>
      </div>
    </div>
    <div className="specimenNav">
      <div className="modelTabs">{modelNames.map((name,n)=><button key={name} onClick={()=>switchModel(n)} aria-pressed={n===index}>
        <img src={frames[n]} alt=""/><span><strong>{name}</strong><small>{lines[n]}</small></span></button>)}</div>
      <div className="stepModels"><button aria-label="Máquina anterior" onClick={()=>switchModel((index+2)%3)}><ChevronLeft/></button><button aria-label="Próxima máquina" onClick={()=>switchModel((index+1)%3)}><ChevronRight/></button></div>
    </div>
  </section>
}
