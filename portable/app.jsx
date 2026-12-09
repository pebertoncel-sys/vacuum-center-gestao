import {ProductionBoard,ServiceAgenda} from './WorkViews'
import {useState,useEffect,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {PanelsTopLeft,Factory,Layers,ShoppingBag,Wrench,Users,Wallet,ChartNoAxesCombined,Database,Search,Plus,X,Menu,ArrowRight,ArrowUpRight,ChevronRight,Download,Upload,Trash2,Printer,History,CalendarDays,HardDrive,Boxes,Check,Star,LayoutDashboard,Gauge,FlaskConical} from 'lucide-react'
import logo from '../public/brand/vacuum-center.svg'
import {useNavigation} from './navigation'
import {galleries,modelNames} from './catalog'
import {SectorAtlas} from './SectorAtlas'
import {InstallApp} from './InstallApp'
import {BrandEntrance,ReplayOpening} from '../src/components/layout/BrandEntrance'
import {WorkspaceTabs,useWorkspace} from './Workspace'
import {Map as MapIcon} from 'lucide-react'
import {ShiftBoard} from './ShiftBoard'
import Showcase,{Dialog} from './Showcase'
import {groups,schemas,storage,change,validate,fields,target,numeric,today,example} from './data'
import './style.css'

const icons=[Factory,Boxes,ShoppingBag,Wrench,Users,Wallet]
const pages={home:'Visão geral',catalog:'Catálogo de máquinas',reports:'Relatórios',backup:'Dados e backup',log:'Histórico'}
const title=k=>pages[k]||schemas[k][0]
const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim()
const currency=n=>Number(n).toLocaleString('pt-BR',{style:'currency',currency:'BRL'})
const low=r=>+r.v[2]<=+r.v[3]
function download(name,content,type){
 const url=URL.createObjectURL(new Blob([content],{type})),a=document.createElement('a')
 a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),60000)
}
function pref(k,value){
 try{if(value!==undefined)localStorage.setItem('vc-port-'+k,JSON.stringify(value))
 return JSON.parse(localStorage.getItem('vc-port-'+k))}catch{return null}
}
function App({onReplay}){
 const [defaultSpace]=useState(()=>pref('space')==='mine'?'mine':'demo')
 const {route,navigate,dismiss}=useNavigation(defaultSpace)
 const {space,page,query,filter}=route
 const [restoring,setRestoring]=useState(null)
 const [kind,id]=route.record.split(':')
 const recordType=Object.hasOwn(schemas,kind)?kind:null
 const [store,setStore]=useState(),[error,err]=useState(''),[note,say]=useState('')
 const work=useWorkspace(route,store?.space===space)
 const sequence=useRef(0)
 const [pins,setPins]=useState(pref('pins')||[]),[busy,lock]=useState(false)
 const backupInput=useRef()
 const origin=history.state?.vcFrom
 const draftKey=recordType?(origin?origin.parentDraft+'>'+route.record:'vc-draft:'+space+':'+route.record):null
 function discardDraft(){try{if(draftKey)sessionStorage.removeItem(draftKey)}catch{}}
 function readDraft(){
  try{
   const data=JSON.parse(sessionStorage.getItem(draftKey))
   const base=store?.data.rows[recordType]?.find(r=>r.id===id)?.v??null
   return data&&(data.revision===store?.revision||JSON.stringify(base)===data.base)?data.values:null
  }catch{return null}
 }
 useEffect(()=>{
   let active=true
   const refresh=async()=>{
     const ticket=++sequence.current
     try{
       const result=await storage(space)
       if(active&&ticket===sequence.current)setStore({...result,space})
     }catch{if(active)err('Não foi possível acessar os registros neste navegador.')}
   }
   if(!recordType||store?.space!==space)refresh()
   const onExternal=event=>{
     if(event.type==='storage'&&event.key!=='vc-port-update')return
     if(!recordType&&!restoring)refresh()
   }
   window.addEventListener('focus',onExternal)
   window.addEventListener('storage',onExternal)
   return ()=>{active=false;window.removeEventListener('focus',onExternal);window.removeEventListener('storage',onExternal)}
 },[space,!!recordType,!!restoring])
 useEffect(()=>{pref('space',space);document.title=title(page)+' · Vacuum Center'},[page,space])
 useEffect(()=>{err('');setRestoring(null)},[route.record,route.overlay,space,page])
 const record=recordType&&store?.space===space?store.data.rows[recordType].find(r=>r.id===id):null
 const modal=restoring?{restore:restoring}:recordType?(id==='novo'||record?{k:recordType,r:record}:{missing:true}):route.overlay?{[route.overlay]:true}:null
 useEffect(()=>{if(note){const timer=setTimeout(()=>say(''),2800);return ()=>clearTimeout(timer)}},[note])
 function close(){
  if(busy)return
  err('')
  discardDraft()
  if(restoring)setRestoring(null)
  else dismiss()
 }
 function go(k,f){
  if(busy)return
  const view=work.view(k)
  if(f!==undefined)Object.assign(view,{filter:f,query:'',layout:''})
  navigate({...route,...view,page:k,record:'',overlay:''},!!(route.overlay||route.record));err('')
 }
 function closeTab(k){
  const i=work.tabs.indexOf(k)
  if(k===page)go(work.tabs[i+1]||work.tabs[i-1]||'home')
  work.remove(k)
 }
 function pick(action){
  err('')
  if(action.restore)setRestoring(action.restore)
  else navigate({...route,overlay:Object.keys(action)[0],record:''},!!route.overlay)
 }
 function search(value){navigate({...route,query:value},true)}
 function setFilter(value){navigate({...route,filter:value},false)}
 useEffect(()=>{
  function key(e){if((e.ctrlKey||e.metaKey)&&e.key==='k'&&!document.querySelector('dialog[open]')){e.preventDefault();pick({find:true})}}
  window.addEventListener('keydown',key);return ()=>window.removeEventListener('keydown',key)
 },[route])
 if(!store||store.space!==space)return <p className="pad" role="status">{error||'Abrindo dados locais…'}</p>
 const demo=space==='demo',db=store.data,rows=db.rows
 const group=Object.keys(groups).find(g=>groups[g].includes(page))
 function switchSpace(){
  const s=demo?'mine':'demo'
  navigate({...route,...work.view(page,s),space:s,record:'',overlay:''});err('')
 }
 function rememberForm(form){
  const data=new FormData(form)
  const values=fields(recordType).map((_,i)=>data.get('f'+i))
  sessionStorage.setItem(draftKey,JSON.stringify({revision:store.revision,base:JSON.stringify(record?.v??null),values}))
 }
 function createRelated(form,destination,index){
  try{rememberForm(form)}catch{err('O navegador não conseguiu guardar este rascunho.');return}
  navigate({...route,record:destination+':novo',overlay:''},false,{vcFrom:{parentDraft:draftKey,index}})
 }
 async function save(fn){
  if(busy)return
  lock(true)
  try{
   const next=fn()
   const saved=await storage(space,next,store.revision)
   ++sequence.current
   setStore({...saved,space})
   if(origin&&recordType&&id==='novo'){
    try{
     const parent=JSON.parse(sessionStorage.getItem(origin.parentDraft))
     if(parent){
      parent.values[origin.index]=saved.data.rows[recordType][0].id
      sessionStorage.setItem(origin.parentDraft,JSON.stringify(parent))
     }
    }catch{}
   }
   discardDraft()
   pref('update',saved.revision)
   if(restoring)setRestoring(null)
   else dismiss()
   err('');say('Alterações salvas'+(demo?' na demonstração':''))
  }catch(e){err(e.message)}finally{lock(false)}
 }
 const edit=(k,r)=>{err('');navigate({...route,record:k+':'+(r?.id||'novo'),overlay:''},!!route.overlay)}
 const studio=<Showcase selection={route.model} onSelect={n=>navigate({...route,model:n,photo:0},true)}
    onMode={overlay=>navigate({...route,overlay},true)} selectedPhoto={route.photo} onPhoto={photo=>navigate({...route,photo},true)}
    visibleMode={['model','photo'].includes(route.overlay)?route.overlay:false}
    onView={mode=>mode?navigate({...route,overlay:mode}):dismiss()}/>
 function fmt(v,t){
  if(!v)return '—'
  if(target(t))return v+' · '+rows[target(t)].find(r=>r.id===v)?.v[0]
  if(t==='date')return v.split('-').reverse().join('/')
  if(t==='money')return currency(v)
  return numeric(t)?v.replace('.',','):v
 }
 const values=(k,r)=>[r.id,...fields(k).map(([,t],i)=>fmt(r.v[i],t))]
 function csv(k,list){
  const lines=[['Código',...fields(k).map(([f])=>f)],...list.map(r=>values(k,r))]
  const escape=v=>'"'+(/^[\s]*[=+@-]/.test(v)?"'":"")+v.replaceAll('"','""')+'"'
  download(title(k)+'-'+space+'.csv','\ufeff'+lines.map(l=>l.map(escape).join(';')).join('\r\n'),'text/csv')
 }
 function exportData(){download('Vacuum-'+space+'-'+today()+'.json',JSON.stringify({space,data:db}),'application/json')}
 async function restore(file){
  if(!file)return
  lock(true)
  try{
   const obj=JSON.parse(await file.text())
   if(obj.space!==space)throw Error('Selecione o mesmo espaço em que o backup foi criado.')
   pick({restore:validate(obj.data)})
  }catch(e){err(e instanceof SyntaxError?'Arquivo JSON inválido.':e.message)}finally{lock(false)}
 }
 const open=rows.op.filter(r=>r.v[3]!=='Concluída').sort((a,b)=>a.v[2].localeCompare(b.v[2]))
 const due=rows.service.filter(r=>r.v[4]!=='Concluída'&&r.v[2]<=today(7))
 const active=rows.machine.filter(r=>r.v[2]==='Em operação')
 const shortage=rows.material.filter(low)
 const metrics=[
   [open.length,'ordens em aberto','op','Em aberto'],
   [shortage.length,'materiais para repor','material','Repor'],
   [rows.sale.filter(r=>r.v[4]==='Em produção').length,'pedidos em produção','sale','Em produção'],
   [due.length,'serviços vencidos ou com prazo em até 7 dias','service','Até 7 dias'],
   [rows.pay.filter(r=>r.v[4]==='Pendente').length,'pagamentos pendentes','pay','Pendente'],
   [currency(rows.cost.reduce((sum,r)=>sum+Math.round(Number(r.v[3])*100),0)/100),'em custos de fabricação','cost','']
 ]
 const nextByDate=(records,index)=>records.reduce((next,row)=>!next||row.v[index]<next.v[index]?row:next,null)
 const coverage=row=>Number(row.v[3])>0?Number(row.v[2])/Number(row.v[3]):1
 const lowestBalance=shortage.reduce((next,row)=>!next||coverage(row)<coverage(next)?row:next,null)
 const priorities=[
  ['Próxima ordem','op',open[0]],
  ['Reposição','material',lowestBalance],
  ['Próxima entrega','sale',nextByDate(rows.sale.filter(r=>!['Entregue','Cancelado'].includes(r.v[4])),2)],
  ['Próxima intervenção','service',nextByDate(due,2)],
  ['Próximo pagamento','pay',nextByDate(rows.pay.filter(r=>r.v[4]==='Pendente'),2)],
  ['Último gasto cadastrado','expense',rows.expense[0]]
 ]
 const sections=Object.entries(groups).map(([name,ks],i)=>({name,priority:priorities[i],items:ks.map(key=>({key,label:title(key),count:rows[key].length})),metric:{value:metrics[i][0],label:metrics[i][1],key:metrics[i][2],filter:metrics[i][3]}}))
 const atlas=<SectorAtlas sections={sections} selected={route.sector||group||'Produção'} onSelect={sector=>navigate({...route,sector},true)}
   onRecord={edit} onOpen={go} onMachines={()=>go('catalog')}/>
 function link(k,I,label,selected=page===k){
  return <button key={k} className={'navLink '+(selected?'selected':'')} onClick={()=>go(k)}><I/>{label||title(k)}{selected&&<ChevronRight/>}</button>
 }
 const nav=<nav>
  {link('home',LayoutDashboard)}
  {!!pins.length&&<><small>Favoritos</small>{pins.map(k=>link(k,Star))}</>}
  <small>Operação</small>
  {Object.entries(groups).map(([g,ks],i)=>link(ks[0],icons[i],g,g===group))}
  <small>Biblioteca</small>{link('catalog',Layers)}<small>Gestão</small>{link('reports',ChartNoAxesCombined)}{link('log',History)}{link('backup',Database)}
 </nav>
 function table(k,list,compact=false){
  const cols=fields(k).map((f,i)=>[f[0],f[1],i]).filter(([,t,i])=>t!=='long'&&(!compact||[0,1,2,3].includes(i)))
  if(!list.length)return <div className="empty"><Layers/><p>{compact?'Nenhuma ordem em aberto':rows[k].length?'Nenhum resultado':'Nenhum registro'}</p>
    {(!rows[k].length||compact)?<button className="link" onClick={()=>edit(k)}>Criar registro <Plus/></button>:<button className="link" onClick={()=>go(k,'')}>Limpar filtros</button>}</div>
  return <div className="scroll"><table><thead><tr><th>Código</th>{cols.map(([f])=><th key={f}>{f}</th>)}<th/></tr></thead>
   <tbody>{list.map(r=><tr key={r.id} onClick={()=>edit(k,r)}>
     <td><button aria-label={'Editar '+r.id} className="code">{r.id}</button></td>
     {cols.map(([f,t,i])=>{
      const v=r.v[i],late=t==='date'&&v<today()&&['sale','op','service'].includes(k)&&!['Entregue','Cancelado','Concluída'].includes(r.v[k==='op'?3:4])
      return <td key={f} data-label={f} title={fmt(v,t)} className={!i?'bold':late||k==='material'&&i===2&&low(r)?'alert':''}>
       {k==='op'&&i===3?<span className="stage"><span>{Array.from({length:5},(_,j)=><i key={j} className={v!=='Pausada'&&j<=t.split('|').indexOf(v)?'on':''}/>)}</span>{v}</span>:fmt(v,t)}{late?' · atraso':''}
      </td>
     })}<td><ChevronRight/></td>
   </tr>)}</tbody></table></div>
 }
 function dashboard(){
  return <>
   {modal?.atlas?null:atlas}
   <ShiftBoard orders={open} machines={rows.machine} edit={r=>edit("op",r)} create={()=>edit("op")} go={go}/>
   <section className="machineShelf" aria-label="Fotografias do catálogo">
    <h2>Máquinas Vacuum Center</h2>
    <div>{modelNames.map((name,i)=><button key={name} aria-label={'Abrir modelo '+name} onClick={()=>
      navigate({...route,...work.view('catalog'),page:'catalog',model:i,photo:0,record:'',overlay:''})}>
      <img src={galleries[i][0]} alt="" loading="lazy"/><span><small>{['Termoformadora automática','Termoformadora semiautomática','Seladora de blister'][i]}</small><strong>{name}</strong></span><ArrowUpRight/>
    </button>)}</div>
   </section>
   <section className="metrics">{[
    ['Ordens abertas',open.length,Factory,'op','Em aberto',open.filter(r=>r.v[2]<today()).length+' em atraso'],
    ['Em operação',active.length,Gauge,'machine','Em operação','de '+rows.machine.length+' equipamentos'],
    ['Reposições',shortage.length,Layers,'material','Repor','Saldo no mínimo ou abaixo'],
    ['Manutenções',due.length,CalendarDays,'service','Até 7 dias','Até 7 dias, incluindo atrasos']
   ].map(([label,n,I,k,f,h])=><button key={k} className="metric panel" onClick={()=>go(k,f)}>
    <span><I/>{label}<ArrowUpRight/></span><b>{String(n).padStart(2,'0')}</b><small>{h}</small></button>)}</section>
   <section className="panel"><div className="sectionHead"><h2>Próximos prazos de produção</h2><button className="link" onClick={()=>go('op')}>Ver ordens <ArrowRight/></button></div>{table('op',open.slice(0,6),true)}</section>
  </>
 }
 function modulePage(k){
  const sel=fields(k).findIndex(([name])=>['Etapa','Situação','Categoria','Condição'].includes(name))
  const special={op:['Em aberto',open],material:['Repor',shortage],service:['Até 7 dias',due]}[k]
  const options=[...(special?[special[0]]:[]),...(sel>=0?fields(k)[sel][1].split('|'):[])]
  const list=(filter===special?.[0]?special[1]:rows[k].filter(r=>!filter||r.v[sel]===filter)).filter(r=>!query||norm(values(k,r).join(' ')).includes(norm(query)))
  return <>
   <div className="sectorRibbon"><button aria-label={'Ver setor no mapa: '+group} onClick={()=>pick({atlas:true})}><MapIcon/>{group}<ChevronRight/></button>
    {(()=>{const [value,label,target,f]=metrics[Object.keys(groups).indexOf(group)]
      return <button onClick={()=>go(target,f)}>{value} {label}<ArrowUpRight/></button>})()}
   </div>
   <div className="tabs">{groups[group].map(n=><button key={n} aria-pressed={k===n} onClick={()=>go(n)}>{title(n)} <small>{rows[n].length}</small></button>)}</div>
   {k==='request'&&<p>Atender uma requisição desconta o saldo. Cancelar ou excluir uma requisição atendida devolve a quantidade.</p>}
   <section className="panel">
    <div className="toolbar"><label className="search"><Search/><input type="search" aria-label="Buscar nesta lista" placeholder="Buscar nesta lista" value={query} onChange={e=>search(e.target.value)}/></label>
     {!!options.length&&<select aria-label="Filtrar lista" value={filter} onChange={e=>setFilter(e.target.value)}><option value="">Todos</option>{options.map(o=><option key={o}>{o}</option>)}</select>}
     <button className="btn" disabled={!list.length} onClick={()=>csv(k,list)}><Download/>CSV</button>
    </div>
    {['op','service'].includes(k)&&<div className="viewOptions" aria-label="Visualização">
      <button aria-pressed={!route.layout} onClick={()=>navigate({...route,layout:''})}>Lista</button>
      <button aria-pressed={!!route.layout} onClick={()=>navigate({...route,layout:'quadro'})}>{k==='op'?'Quadro por etapa':'Agenda por data'}</button>
    </div>}
    {route.layout&&list.length&&k==='op'?<ProductionBoard records={list} onOpen={r=>edit(k,r)}/>:
     route.layout&&list.length&&k==='service'?<ServiceAgenda records={list} machines={rows.machine} onOpen={r=>edit(k,r)}/>:table(k,list)}<footer>{list.length} de {rows[k].length} registros</footer>
   </section>
   {k==='machine'&&studio}
  </>
 }
 function reports(){
  const sum=(k,i,accept=()=>true)=>currency(rows[k].filter(accept).reduce((a,r)=>a+Math.round(Number(r.v[i])*100),0)/100)
  return <div className="reportGrid">
   <section className="panel pad"><h2>Ordens por etapa</h2>{fields('op')[3][1].split('|').map(step=>{
    const n=rows.op.filter(r=>r.v[3]===step).length
    return <div key={step}><p>{step} · {n}</p><progress value={n} max={rows.op.length||1}/></div>
   })}</section>
   <section className="panel pad"><h2>Totais cadastrados</h2>
    {[['Pedidos não cancelados',sum('sale',3,r=>r.v[4]!=='Cancelado')],['Gastos',sum('expense',2)],['Custos de fabricação',sum('cost',3)],['Pagamentos realizados',sum('pay',3,r=>r.v[4]==='Pago')]].map(([k,n])=><div key={k}><p>{k}</p><strong>{n}</strong></div>)}
   </section>
  </div>
 }
 function backup(){
  return <section className="panel pad prose">
   <h2>{demo?'Demonstração':'Meus dados'} · uso individual</h2>
   <p>Os registros ficam neste navegador e perfil. O HTML não carrega seus registros ao ser copiado. Antes de mover o arquivo, trocar de computador ou limpar dados do navegador, exporte um backup JSON.</p>
   <p>Não há senha nem sincronização. Qualquer pessoa com acesso a este perfil ou ao backup pode ler os dados. Evite usar uma janela privada.</p>
   <div className="actions"><button className="btn primary" onClick={exportData}><Download/>Exportar backup</button>
    <button className="btn" disabled={busy} onClick={()=>backupInput.current.click()}><Upload/>Restaurar backup</button>
    <input hidden ref={backupInput} type="file" accept=".json" onChange={e=>{restore(e.target.files[0]);e.target.value=''}}/></div>
   <hr/><h2>Espaços independentes</h2>
   <p>A demonstração contém dados fictícios editáveis. Meus dados começa vazio. Nenhum dos espaços acessa o sistema Supabase da equipe.</p>
   <div className="actions"><button className="btn" disabled={busy} onClick={switchSpace}>{demo?'Ir para Meus dados':'Abrir demonstração'}</button>
   {demo&&<button className="btn" disabled={busy} onClick={()=>pick({restore:example()})}>Reiniciar demonstração</button>}</div>
  </section>
 }
 function editor({k,r}){
   const defs=fields(k), draft=readDraft()
   const related=new Map()
   if(r){
     defs.forEach(([,type],i)=>{
       const destination=target(type)
       const item=destination&&rows[destination].find(candidate=>candidate.id===r.v[i])
       if(item)related.set(item.id,{destination,item})
     })
     for(const destination of Object.keys(schemas)){
       const links=fields(destination).map(([,type],i)=>target(type)===k?i:-1).filter(i=>i>=0)
       if(!links.length)continue
       for(const item of rows[destination]){
         if(links.some(i=>item.v[i]===r.id))related.set(item.id,{destination,item})
       }
     }
   }
   return <Dialog key={r?.id||k} title={title(k)+' · '+(r?.id||'Novo registro')} close={close}>
   <form onChange={e=>{
     try{rememberForm(e.currentTarget)}catch{}
   }} onSubmit={e=>{
     e.preventDefault()
     const data=new FormData(e.currentTarget)
     save(()=>change(db,k,r?.id,defs.map(([,t],i)=>numeric(t)?String(Number(data.get('f'+i))):data.get('f'+i).trim())))
   }}>
    {related.size>0&&<details className="recordLinks">
      <summary>Registros vinculados ({related.size})</summary>
      <div>{Array.from(related.values()).map(({destination,item})=><button type="button" key={item.id} onClick={()=>edit(destination,item)}>
        <small>{title(destination)} · {item.id}</small><strong>{item.v[0]}</strong><ChevronRight/>
      </button>)}</div>
    </details>}
    <div className="formGrid">{defs.map(([name,t],i)=>{
     const dest=target(t),required=!i||numeric(t)||t==='date'||Boolean(t?.endsWith('!'))
     const props={name:'f'+i,required,defaultValue:draft?.[i]??r?.v[i]??(t==='date'?today():numeric(t)?['int','positive'].includes(t)?1:0:undefined)}
     return <div key={name} className={!i||t==='long'?'full':''}><label>{name}{required?' *':''}
      {dest?<select {...props}><option value="">{required?'Selecione':'Sem vínculo'}</option>{rows[dest].map(a=><option key={a.id} value={a.id}>{a.id} · {a.v[0]}</option>)}</select>:
       t?.includes('|')?<select {...props}>{t.split('|').map(o=><option key={o}>{o}</option>)}</select>:
       t==='long'?<textarea {...props} maxLength={4000} rows={3}/>:
       <input {...props} maxLength={150} type={numeric(t)?'number':t==='date'?'date':'text'} min={t==='int'?1:t==='positive'?.001:0} step={t==='int'?1:t==='money'?.01:.001}/>}
     </label>
      {dest&&<button type="button" className="createRelated" aria-label={'Cadastrar em '+title(dest)} onClick={e=>createRelated(e.currentTarget.form,dest,i)}><Plus/> Cadastrar em {title(dest)}</button>}
     </div>
    })}</div>
    {error&&<p className="error" role="alert">{error}</p>}
    <footer className="actions">
     {r&&<button type="button" className="btn danger" disabled={busy} onClick={()=>{if(confirm('Excluir '+r.id+'?'))save(()=>change(db,k,r.id,null))}}><Trash2/>Excluir</button>}
     <button type="button" className="btn" onClick={close}>Cancelar</button><button className="btn primary" disabled={busy}><Check/>Salvar</button>
    </footer>
   </form></Dialog>
 }
 const pinned=pins.includes(page)
 return <>
 <aside className="rail"><img src={logo} alt="Vacuum Center"/>{nav}<button onClick={()=>go('backup')} className="local"><HardDrive/> Edição offline <i/></button></aside>
 <main>
  <header className="bar">
   <button className="mobile" aria-label="Menu" onClick={()=>pick({menu:true})}><Menu/></button>
   <span className="mobile mark"><img src={logo} alt="Vacuum Center"/></span><span className="desktop"><button onClick={()=>go('home')}><PanelsTopLeft/> Gestão industrial</button><ChevronRight/> {group?group+' / ':''}{title(page)}</span>
   <button className="mapLaunch" aria-label="Abrir mapa 3D dos setores" onClick={()=>pick({atlas:true})}><MapIcon/><span>Mapa 3D</span></button>
   <button className="global" aria-label="Busca global" onClick={()=>pick({find:true})}><Search/><span>Buscar</span><kbd>Ctrl K</kbd></button>
   <div className="spaces"><button disabled={busy} aria-pressed={demo} onClick={()=>!demo&&switchSpace()}><FlaskConical/>Demonstração</button><button disabled={busy} aria-pressed={!demo} onClick={()=>demo&&switchSpace()}><Database/>Meus dados</button></div>
  </header>
  <WorkspaceTabs tabs={work.tabs} page={page} title={title} go={go} close={closeTab} add={()=>pick({find:true})}/>
  <article key={page}>
   <div className="heading">
    <div><small><span className="fullDate">{new Intl.DateTimeFormat('pt-BR',{dateStyle:'full'}).format(new Date())}</span><span className="shortDate">{fmt(today(),'date')}</span>{demo?' · Dados fictícios':''}</small>
     <h1>{title(page)}{group&&<button aria-pressed={pinned} aria-label="Favorito" onClick={()=>{const a=pinned?pins.filter(n=>n!==page):[...pins,page];pref('pins',a);setPins(a)}}><Star fill={pinned?'currentColor':'none'}/></button>}</h1>
     {page==='home'&&<div className="entryLinks"><ReplayOpening onClick={onReplay}/><InstallApp/></div>}</div>
    {(page==='home'||group)&&<button className="btn primary" onClick={()=>group?edit(page):pick({create:true})}><Plus/>Novo registro</button>}
    {page==='reports'&&<button className="btn" onClick={()=>window.print()}><Printer/>Imprimir</button>}
   </div>
   {!modal&&error&&<p role="alert" className="error">{error}</p>}
   {page==='home'&&!demo&&!db.seq&&<button className="link" onClick={()=>go('backup')}><HardDrive/>Dados salvos neste navegador · Como fazer backup <ArrowRight/></button>}
   {group?modulePage(page):page==='home'?dashboard():page==='catalog'?studio:page==='reports'?reports():page==='backup'?backup():
    <section className="panel pad"><h2>Últimas 500 alterações</h2>{db.log.length?db.log.map((s,i)=><p className="entry" key={i}>{s}</p>):<p>Nenhuma alteração registrada.</p>}</section>}
  </article>
 </main>
 <nav className="dock" aria-label="Atalhos móveis">{[['home',LayoutDashboard,'Painel'],['op',Factory,'Ordens'],['catalog',Layers,'Catálogo']].map(([k,I,label])=><button key={k} aria-current={page===k?'page':undefined} onClick={()=>go(k)}><I/>{label}</button>)}<button onClick={()=>pick({find:true})}><Search/>Pesquisar</button></nav>
 {note&&<div className="toast" role="status"><Check/>{note}</div>}
 {modal?.atlas&&<Dialog title="Navegar pelos setores" close={close} wide>{atlas}</Dialog>}
 {modal?.menu&&<Dialog title="Gestão industrial" close={close}>{nav}</Dialog>}
 {modal?.missing&&<Dialog title="Registro indisponível" close={close}><p className="pad">Este registro foi removido ou o endereço é inválido.</p></Dialog>}
 {modal?.k&&editor(modal)}
 {(modal?.find||modal?.create)&&<Picker create={modal.create} rows={rows} values={values} go={go} close={close} edit={edit}/>}
 {modal?.restore&&<Dialog title="Substituir registros?" close={close}><div className="pad">
 <p>Todos os dados e o histórico de {demo?'Demonstração':'Meus dados'} serão substituídos. Exporte uma cópia antes de continuar.</p>
 {error&&<p role="alert">{error}</p>}<div className="actions"><button className="btn" onClick={exportData}>Exportar cópia</button><button className="btn" onClick={close}>Cancelar</button><button className="btn danger" disabled={busy} onClick={()=>save(()=>modal.restore)}>Substituir</button></div></div></Dialog>}
 </>
}
function Picker({create,rows,values,go,edit,close}){
 const [q,set]=useState('')
 const items=Object.keys(create?schemas:{...pages,...schemas}).filter(k=>norm(title(k)).includes(norm(q))).map(k=>[title(k),()=>create?edit(k):go(k)])
 if(!create&&norm(q))for(const k in schemas)for(const r of rows[k]){
  if(items.length<60&&norm(values(k,r).join(' ')).includes(norm(q)))items.push([r.id+' · '+r.v[0],()=>edit(k,r)])
 }
 return <Dialog title={create?'Onde cadastrar?':'Buscar módulos e registros'} close={close}>
 <div className="pad"><input autoFocus type="search" aria-label="Buscar" placeholder={create?'Buscar módulo':'Digite um nome ou código'} value={q} onChange={e=>set(e.target.value)}/>
 <div className="results">{items.map(([label,fn])=><button key={label} onClick={fn}>{label}<ChevronRight/></button>)}{!items.length&&<p>Nenhum resultado</p>}{items.length===60&&<p>Refine a busca para ver outros resultados.</p>}</div></div></Dialog>
}
createRoot(document.querySelector('#root')).render(<BrandEntrance edition="portable">{onReplay=><App onReplay={onReplay}/>}</BrandEntrance>)
