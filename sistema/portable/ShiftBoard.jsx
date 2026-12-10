import {ArrowRight,ArrowUpRight,CalendarDays,Check,CirclePause,Factory} from 'lucide-react'
import {today} from './data'

const stages=['Planejamento','Fabricação','Montagem','Testes','Concluída']
export function ShiftBoard({orders,machines,edit,create,go}){
 const order=orders[0]
 const current=order?stages.indexOf(order.v[3]):-1
 const equipment=order&&machines.find(m=>m.id===order.v[5])
 const date=order&&new Date(order.v[2]+'T12:00:00')
 const due=order?.v[2]===today()?'Entrega hoje':order?.v[2]<today()?'Prazo vencido':'Entrega prevista'
 return <section className="shiftBoard" aria-label="Programação da fábrica">
   <div className="workTicket">
    <div className="ticketTop"><span><Factory/> Próxima ordem</span>{order&&<b>{order.id}</b>}</div>
    <h2>{order?order.v[0]:'Programação em aberto'}</h2>
    {order?<><div className="ticketDetails"><span><CalendarDays/>{due} · {date.toLocaleDateString('pt-BR',{day:'2-digit',month:'short'})}</span><span>{order.v[1]} un.</span>{equipment&&<span>{equipment.v[0]}</span>}</div>
    <ol className="stageTrack" aria-label={'Etapa atual: '+order.v[3]}>{stages.map((stage,i)=><li key={stage} className={current===i?'current':current>i?'passed':''}><i>{current>i?<Check/>:i+1}</i><span>{stage}</span></li>)}</ol>
    <div className="ticketBottom">{current===-1&&<span><CirclePause/>Pausada</span>}<button onClick={()=>edit(order)}>Abrir ordem <ArrowRight/></button></div></>:<>
    <p>Cadastre a primeira ordem para acompanhar a fabricação e os prazos.</p>
    <button onClick={create}>Criar ordem <ArrowRight/></button></>}
   </div>
   <section className="queueCard"><header><CalendarDays/>Na sequência</header>
    {orders.slice(1,4).map(item=><button key={item.id} onClick={()=>edit(item)}><time>{item.v[2].slice(8)}/{item.v[2].slice(5,7)}</time><span><small>{item.id}</small><strong>{item.v[0]}</strong></span><ArrowUpRight/></button>)}
    {orders.length<2&&<p>Nenhuma outra ordem em aberto.</p>}
    <button className="link" onClick={()=>go('op','Em aberto')}>Ver fila de produção <ArrowRight/></button></section>
 </section>
}
