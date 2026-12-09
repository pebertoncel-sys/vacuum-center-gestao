import {ArrowUpRight,CalendarDays} from 'lucide-react'
import {fields,today} from './data'

function WorkCard({record,onOpen,secondary}){
 return <button className="workCard" onClick={()=>onOpen(record)}><span>{record.id}<ArrowUpRight/></span>
  <strong>{record.v[0]}</strong><small>{secondary}</small></button>
}
export function ProductionBoard({records,onOpen}){
 const stages=fields('op')[3][1].split('|')
 return <div className="kanban" aria-label="Quadro de produção">{stages.map((stage,index)=>{
  const list=records.filter(r=>r.v[3]===stage).sort((a,b)=>a.v[2].localeCompare(b.v[2]))
  return <section key={stage}><header><i style={{background:['#818eaa','#2253bf','#5483c9','#088080','#398353','#a56835'][index]}}/>{stage}<b>{list.length}</b></header>
  {list.map(r=><WorkCard key={r.id} record={r} onOpen={onOpen} secondary={r.v[1]+' un. · '+r.v[2].split('-').reverse().join('/')}/>)}
  {!list.length&&<small>Sem ordens</small>}</section>
 })}</div>
}
export function ServiceAgenda({records,onOpen,machines}){
 const dates=[...new Set(records.map(r=>r.v[2]))].sort()
 return <div className="serviceAgenda">{dates.map(date=>{
 const d=new Date(date+'T12:00:00')
 return <section key={date}><header><CalendarDays/><strong>{d.toLocaleDateString('pt-BR',{day:'numeric',month:'long',year:'numeric'})}</strong><small>{date===today()?'Hoje':d.toLocaleDateString('pt-BR',{weekday:'long'})}</small></header>
 {records.filter(r=>r.v[2]===date).map(r=><WorkCard key={r.id} record={r} onOpen={onOpen} secondary={[machines.find(m=>m.id===r.v[1])?.v[0],r.v[4]].filter(Boolean).join(' · ')}/>)}
 </section>})}</div>
}
