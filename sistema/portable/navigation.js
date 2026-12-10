import {useState,useEffect} from 'react'
import {schemas} from './data'

const knownPages=new Set([...Object.keys(schemas),'home','backup','reports','log','catalog'])
function readRoute(defaultSpace){
  const [path,search='']=location.hash.slice(1).split('?')
  const [space,page]=path.split('/').filter(Boolean)
  const params=new URLSearchParams(search)
  return {
    space:space==='mine'||space==='demo'?space:defaultSpace,
    page:knownPages.has(page)?page:'home',
    query:params.get('q')||'',filter:params.get('f')||'',
    layout:params.get('vista')==='quadro'?'quadro':'',
    record:params.get('registro')||'',overlay:params.get('janela')||'',
    sector:params.get('setor')||'',
    photo:Math.min(3,Math.max(0,Number.parseInt(params.get('foto'),10)||0)),
    model:Math.min(2,Math.max(0,Number.parseInt(params.get('modelo'),10)||0))
  }
}
function address(route){
  const params=new URLSearchParams()
  for(const [name,value] of Object.entries({setor:route.sector,q:route.query,vista:route.layout,f:route.filter,registro:route.record,janela:route.overlay,modelo:route.model,foto:route.photo}))
    if(value)params.set(name,value)
  return '#/'+route.space+'/'+route.page+(params.size?'?'+params:'')
}
export function useNavigation(defaultSpace){
  const [route,setRoute]=useState(()=>readRoute(defaultSpace))
  useEffect(()=>{
    function restore(){setRoute(readRoute(defaultSpace))}
    if(!location.hash)history.replaceState(null,'',address(readRoute(defaultSpace)))
    window.addEventListener('hashchange',restore)
    window.addEventListener('popstate',restore)
    return ()=>{window.removeEventListener('hashchange',restore);window.removeEventListener('popstate',restore)}
  },[defaultSpace])
  function navigate(next,replace=false,extra={}){
    const url=address(next)
    if(location.hash!==url)history[replace?'replaceState':'pushState']({...extra,vcDialog:!!(next.record||next.overlay)&&(!replace||!!history.state?.vcDialog)},'',url)
    setRoute(next)
  }
  function dismiss(){
    if(history.state?.vcDialog)history.back()
    else navigate({...route,overlay:'',record:''},true)
  }
  return {route,navigate,dismiss}
}
