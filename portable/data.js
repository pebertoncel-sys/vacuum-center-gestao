export const today=(offset=0)=>{
 const d=new Date();d.setDate(d.getDate()+offset)
 return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
}
const date='Data:date',money='Valor (R$):money',owner='Responsável'
export const schemas={
 op:['Ordens de produção','OP','Descrição','Quantidade:int','Prazo:date','Etapa:Planejamento|Fabricação|Montagem|Testes|Concluída|Pausada','Pedido:@sale','Equipamento:@machine',owner],
 machine:['Equipamentos','EQ','Equipamento','Modelo','Situação:Disponível|Em operação|Parado|Em manutenção','Número de série','Setor:@sector'],
 material:['Materiais','MT','Material','Unidade:un|kg|g|m|m²|L|caixa','Saldo:num','Mínimo:num','Local'],
 request:['Requisições','RQ','Finalidade','Material:@material!','Quantidade:positive','Situação:Pendente|Atendida|Cancelada','Ordem:@op',owner],
 tooling:['Ferramental','FR','Molde ou ferramenta','Local','Condição:Disponível|Em uso|Em reparo'],
 client:['Clientes','CL','Cliente','Cidade','Contato','Telefone'],
 sale:['Pedidos','PD','Descrição','Cliente:@client!','Entrega:date',money,'Situação:Aberto|Em produção|Pronto|Entregue|Cancelado'],
 service:['Cronograma','MN','Serviço','Equipamento:@machine!','Prazo:date','Tipo:Preventiva|Corretiva','Situação:Agendada|Em execução|Concluída',owner],
 sheet:['Fichas técnicas','FT','Título','Equipamento:@machine!','Especificações:long'],
 staff:['Equipe','PE','Nome','Setor:@sector','Função:@role','Situação:Ativo|Afastado|Inativo'],
 sector:['Setores','ST','Setor',owner],
 role:['Funções','FN','Função','Atribuições:long'],
 pay:['Pagamentos','PG','Descrição','Pessoa:@staff!',date,money,'Situação:Pendente|Pago'],
 expense:['Gastos','GS','Descrição',date,money,'Categoria:Serviços|Suprimentos|Logística|Outros'],
 cost:['Custos de fabricação','CT','Descrição','Ordem:@op!',date,money,'Categoria:Material|Mão de obra|Energia|Outros']
}
export const groups={
 'Produção':['op','machine'],'Estoque':['material','request','tooling'],'Comercial':['sale','client'],
 'Manutenção':['service','sheet'],'Pessoas':['staff','sector','role','pay'],'Financeiro':['expense','cost']
}
export const fields=k=>[...schemas[k].slice(2),'Observações:long'].map(s=>s.split(':'))
export const target=t=>t?.startsWith('@')?t.slice(1).replace('!',''):null
export const numeric=t=>['money','int','num','positive'].includes(t)
export const empty=()=>({format:'vc-local-1',seq:0,rows:Object.fromEntries(Object.keys(schemas).map(k=>[k,[]])),log:[]})
function insert(db,k,v){
 const id=schemas[k][1]+'-'+String(++db.seq).padStart(4,'0')
 db.rows[k].unshift({id,v});return id
}
export function example(){
 const db=empty(),add=(k,...v)=>insert(db,k,fields(k).map((_,i)=>String(v[i]??'')))
 const sector=add('sector','Montagem'),role=add('role','Técnico de produção')
 add('staff','Pessoa de exemplo',sector,role,'Ativo')
 const client=add('client','Cliente de exemplo','São Paulo')
 const order=add('sale','Linha de embalagem',client,today(14),48500,'Em produção')
 const a=add('machine','Fresadora','CNC','Em operação'),b=add('machine','Torno','CNC','Disponível')
 add('machine','Prensa hidráulica','','Em operação')
 add('service','Inspeção programada',a,today(3),'Preventiva','Agendada')
 add('service','Revisão do torno',b,today(6),'Preventiva','Agendada')
 add('material','Bobina PET','kg',18,25)
 add('material','Chapa de alumínio','un',32,10)
 add('material','Perfil de aço','m',8,12)
 ;['Módulo de corte','Molde para bandeja','Mesa rotativa','Seladora de blister','Termoformadora automática'].forEach((name,i)=>{
 const id=add('op',name,i===1?4:1,today([9,6,4,2,0][i]),['Planejamento','Fabricação','Fabricação','Montagem','Testes'][i],order,i%2?b:a)
 add('cost','Componentes',id,today(-i),450*(i+1),'Material')
 })
 return db
}
export function validate(db){
 const fail=()=>{throw Error('Arquivo ou registro inválido. Confira os campos, unidades, datas e vínculos.')}
 if(db?.format!=='vc-local-1'||!Number.isSafeInteger(db.seq)||db.seq<0||!Array.isArray(db.log)||db.log.some(s=>typeof s!=='string')) fail()
 const ids=new Set()
 for(const k in schemas){
   if(!Array.isArray(db.rows?.[k]))fail()
   for(const r of db.rows[k]){
     if(typeof r?.id!=='string'||!new RegExp('^'+schemas[k][1]+'-[0-9]+$').test(r.id)||Number(r.id.slice(3))>db.seq||ids.has(r.id)||!Array.isArray(r.v)||r.v.length!==fields(k).length)fail()
     ids.add(r.id)
   }
 }
 for(const k in schemas)for(const r of db.rows[k])fields(k).forEach(([,t],i)=>{
   const v=r.v[i]
   if(typeof v!=='string'||v.length>4000||(!i&&!v.trim()))fail()
   if(target(t)&&(v||t.endsWith('!'))&&(!ids.has(v)||!v.startsWith(schemas[target(t)][1]+'-')))fail()
   if(t==='date'&&(!/^\d{4}-\d\d-\d\d$/.test(v)||isNaN(Date.parse(v))||new Date(v).toISOString().slice(0,10)!==v))fail()
   if(t?.includes('|')&&!t.split('|').includes(v))fail()
   if(numeric(t)&&(!/^\d+(\.\d{1,3})?$/.test(v)||+v>1e10|| (t==='money'&&v.split('.')[1]?.length>2)|| (t==='int'&&!Number.isInteger(+v))||(['int','positive'].includes(t)&&!+v)))fail()
 })
 return db
}
export function change(prev,k,id,v){
 const db=structuredClone(prev),old=db.rows[k].find(r=>r.id===id)
 if(!v)for(const name in schemas)for(const [i,[,type]] of fields(name).entries()){
   if(target(type)===k&&db.rows[name].some(r=>r.v[i]===id))throw Error('Este registro está vinculado a '+schemas[name][0]+'. Remova o vínculo antes de excluir.')
 }
 if(k==='material'&&old&&v&&v[1]!==old.v[1]&&db.rows.request.some(r=>r.v[1]===id))throw Error('Há requisições nesta unidade. Cadastre outro material para mudar de unidade.')
 if(k==='request'){
   for(const [vals,sign] of [[old?.v,1],[v,-1]])if(vals?.[3]==='Atendida'){
     const m=db.rows.material.find(r=>r.id===vals[1])
     const balance=Math.round((Number(m.v[2])+sign*Number(vals[2]))*1000)/1000
     if(balance<0)throw Error('Saldo insuficiente para atender esta requisição.')
     m.v[2]=String(balance)
   }
 }
 if(!v)db.rows[k]=db.rows[k].filter(r=>r.id!==id)
 else if(old)old.v=v
 else id=insert(db,k,v)
 db.log.unshift(new Date().toLocaleString('pt-BR')+' · '+(!v?'Exclusão':old?'Edição':'Cadastro')+' · '+id+' · '+(v||old.v)[0])
 db.log=db.log.slice(0,500)
 return validate(db)
}

// A revisão é comparada dentro da transação para impedir sobrescrita por outra aba.
const open=()=>new Promise((resolve,reject)=>{
 const req=indexedDB.open('vacuum-center-portable',1)
 req.onupgradeneeded=()=>req.result.createObjectStore('spaces')
 req.onerror=()=>reject(req.error)
 req.onsuccess=()=>resolve(req.result)
})
export async function storage(space,next,revision){
 const db=await open()
 return new Promise((resolve,reject)=>{
   const tx=db.transaction('spaces','readwrite'),s=tx.objectStore('spaces')
   let result,conflict=false
   tx.oncomplete=()=>{db.close();resolve(result)}
   tx.onabort=()=>{db.close();reject(Error(conflict?'Outra aba alterou estes dados. Reabra o arquivo antes de salvar.':'Falha ao salvar no navegador. Confira o espaço disponível.'))}
   const req=s.get(space)
   req.onsuccess=()=>{
     result=req.result
     if(next&&revision!==result?.revision){conflict=true;tx.abort();return}
     if(next||!result){
       result={data:next??(space==='demo'?example():empty()),revision:crypto.randomUUID()}
       s.put(result,space)
     }
   }
 })
}
