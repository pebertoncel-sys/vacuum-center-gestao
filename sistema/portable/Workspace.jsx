import {useEffect,useLayoutEffect,useRef,useState} from 'react'
import {Plus,X,PanelsTopLeft} from 'lucide-react'
import {schemas} from './data'
import './workspace.css'

const known=new Set([...Object.keys(schemas),'home','catalog','log','reports','backup'])
const emptyView={query:'',filter:'',layout:'',photo:0,model:0,sector:''}
const key=space=>'vc-workspace-1:'+space
function read(space){
 try{
  const stored=Object.entries(JSON.parse(sessionStorage.getItem(key(space)))||{})
  return Object.fromEntries(stored.filter(([page,view])=>known.has(page)&&view&&typeof view==='object'))
 }catch{return {}}
}
export function useWorkspace(route,ready){
 const [spaces,setSpaces]=useState(()=>({demo:read('demo'),mine:read('mine')}))
 const {space,page,query,filter,layout,model,photo,sector}=route
 function view(k,s=space){return {...emptyView,...spaces[s][k]}}
 useLayoutEffect(()=>{
   setSpaces(old=>({...old,[space]:{...old[space],[page]:{query,filter,layout,model,photo,sector}}}))
 },[space,page,query,filter,layout,model,photo,sector])
 useEffect(()=>{
   try{for(const s of Object.keys(spaces))sessionStorage.setItem(key(s),JSON.stringify(spaces[s]))}catch{}
 },[spaces])
 useLayoutEffect(()=>{
   if(!ready)return
   const posKey=key(space)+':y:'+page
   let pos=0
   try{pos=Number(sessionStorage.getItem(posKey))||0}catch{}
   window.scrollTo({top:pos,behavior:'instant'})
   function save(){try{sessionStorage.setItem(posKey,String(window.scrollY))}catch{}}
   window.addEventListener('scroll',save,{passive:true})
   return ()=>window.removeEventListener('scroll',save)
 },[space,page,ready])
 const tabs=['home',...Object.keys(spaces[space]).filter(k=>k!=='home')]
 function remove(k){
   setSpaces(old=>{const next={...old[space]};delete next[k];return {...old,[space]:next}})
   try{sessionStorage.removeItem(key(space)+':y:'+k)}catch{}
 }
 return {view,tabs,remove}
}
export function WorkspaceTabs({tabs,page,title,go,close,add}){
 const rail=useRef(null)
 useEffect(()=>{
   const strip=rail.current,active=strip?.querySelector('[aria-current="page"]')
   if(!active)return
   const item=active.parentElement
   const delta=item.getBoundingClientRect().left-strip.getBoundingClientRect().left
   if(delta<0||delta+item.offsetWidth>strip.clientWidth)strip.scrollLeft+=delta
 },[page,tabs.length])
 function shortcut(e){
   if(!['ArrowRight','ArrowLeft','Home','End'].includes(e.key))return
   const i=tabs.indexOf(e.target.dataset.page);if(i<0)return
   e.preventDefault()
   const n=e.key==='Home'?0:e.key==='End'?tabs.length-1:(i+(e.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length
   go(tabs[n]);rail.current.querySelector('[data-page="'+tabs[n]+'"]').focus({preventScroll:true})
 }
 return <nav className="workRail" aria-label="Guias de trabalho">
   <span className="workLabel"><PanelsTopLeft/>Guias</span>
   <div className="workStrip" ref={rail} onKeyDown={shortcut}>{tabs.map(k=><div key={k} className={'workTab '+(page===k?'current':'')}>
    <button data-page={k} aria-label={'Retomar guia '+title(k)} aria-current={page===k?'page':undefined} onClick={()=>go(k)}>{title(k)}</button>
    {k!=='home'&&<button className="closeWork" aria-label={'Fechar guia '+title(k)} onClick={()=>close(k)}><X/></button>}
   </div>)}</div><button className="addWork" aria-label="Abrir outra guia" onClick={add}><Plus/></button>
 </nav>
}
