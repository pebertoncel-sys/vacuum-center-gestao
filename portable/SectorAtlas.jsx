import {useEffect,useRef,useState} from 'react'
import {ArrowUpRight,RotateCcw,Box,Factory,Boxes,ShoppingBag,Wrench,Users,Wallet,Map} from 'lucide-react'
import {galleries} from './catalog'
import './atlas.css'

const names=['Produção','Estoque','Comercial','Manutenção','Pessoas','Financeiro']
const icons=[Factory,Boxes,ShoppingBag,Wrench,Users,Wallet]
export function SectorAtlas({sections,selected,onSelect,onOpen,onMachines,onRecord}){
 const index=Math.max(0,names.indexOf(selected))
 const group=sections.find(s=>s.name===names[index])
 const host=useRef(null),markers=useRef([]),engine=useRef(null)
 const latest=useRef({index,onSelect})
 latest.current={index,onSelect}
 const [mode,setMode]=useState('loading'),[inspect,setInspect]=useState(false)
 useEffect(()=>{
   let active=true
   function fallback(){if(active)setMode('flat')}
   import('./factoryScene').then(({createFloor})=>{
     if(!active)return
     engine.current=createFloor(host.current,markers.current,latest.current.index,i=>latest.current.onSelect(names[i]),fallback)
     setMode('3d')
   }).catch(fallback)
   return ()=>{active=false;engine.current?.dispose();engine.current=null}
 },[])
 useEffect(()=>{engine.current?.focus(index,inspect)},[index,inspect])
 const Icon=icons[index]
 return <section className="sectorAtlas" aria-label="Mapa de setores">
   <div className="atlasMap">
    <header><div><Map/><h2>Mapa de setores</h2></div><small>Planta ilustrativa</small></header>
    <div className={'factoryView '+(mode==='3d'?'rendered':'flat')+(inspect?' inspecting':'')}>
     <div className="worldCanvas" ref={host}/>
     <div className="floorPins">{names.map((name,i)=>{
       const Mark=icons[i]
       return <button key={name} ref={node=>{markers.current[i]=node}} aria-label={'Selecionar setor '+name}
        data-index={i} aria-pressed={i===index} onClick={()=>onSelect(name)}><Mark/>{name}</button>
     })}</div>
    </div>
    <footer>{mode==='3d'?'Arraste para girar · Selecione um setor':mode==='loading'?'Carregando planta…':'Selecione um setor na planta simplificada'}
      {mode==='3d'&&<div className="floorTools"><button aria-pressed={inspect} onClick={()=>setInspect(!inspect)}><Box/>{inspect?'Ver planta inteira':'Aproximar setor'}</button><button aria-label="Recentrar" title="Recentrar" onClick={()=>{setInspect(false);engine.current.reset()}}><RotateCcw/></button></div>}</footer>
   </div>
   <div className="atlasDetail" key={names[index]}>
    <div className="atlasSector"><Icon/><h3>{names[index]}</h3></div>
    {group?.metric&&<button className="sectorMetric" aria-label={'Consultar '+group.metric.label} onClick={()=>onOpen(group.metric.key,group.metric.filter)}><b>{group.metric.value}</b><span>{group.metric.label}</span><ArrowUpRight/></button>}
    {group?.priority?.[2]&&<button className="atlasPriority" onClick={()=>onRecord(group.priority[1],group.priority[2])}>
      <small>{group.priority[0]} · {group.priority[2].id}</small><strong>{group.priority[2].v[0]}</strong><ArrowUpRight/>
    </button>}
    <nav aria-label={'Destinos de '+names[index]}>{group?.items.map(item=>
     <button key={item.key} onClick={()=>onOpen(item.key)}><span>{item.label}</span>{item.count!==undefined&&<small>{item.count}</small>}<ArrowUpRight/></button>
    )}</nav>
    <button className="atlasMachines" onClick={onMachines}><img src={galleries[0][0]} alt=""/><span>Estúdio de máquinas</span><ArrowUpRight/></button>
   </div>
 </section>
}
