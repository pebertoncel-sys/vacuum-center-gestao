import * as T from 'three'
import {OrbitControls} from 'three/addons/controls/OrbitControls.js'

export const sectorNames=['Produção','Estoque','Comercial','Manutenção','Pessoas','Financeiro']
const colors=[0x2689c5,0xd99c48,0x668ed1,0xda7753,0x4c9d90,0x817ab9]
const white=0xe1e9eb, iron=0x466272, steel=0x89a0a9, blue=0x215681
const cube=new T.BoxGeometry(1,1,1),tube=new T.CylinderGeometry(1,1,1,18)

export function createFloor(host,labels,selected,onSelect,onFailure){
 const renderer=new T.WebGLRenderer({alpha:true,antialias:true,powerPreference:'low-power'})
 renderer.setPixelRatio(Math.min(1.8,window.devicePixelRatio))
 renderer.shadowMap.enabled=true
 renderer.shadowMap.type=T.PCFSoftShadowMap
 const canvas=renderer.domElement
 host.append(canvas)
 const scene=new T.Scene(),camera=new T.OrthographicCamera(-10,10,7,-7,.1,80)
 const materials=new Map(), clickable=[],rooms=[]
 const reduced=window.matchMedia('(prefers-reduced-motion:reduce)').matches
 function material(color){
   if(!materials.has(color))materials.set(color,new T.MeshStandardMaterial({color,roughness:.7}))
   return materials.get(color)
 }
 function part(parent,x,y,z,w,h,d,color,geo=cube){
   const m=new T.Mesh(geo,material(color));m.position.set(x,y,z);m.scale.set(w,h,d)
   m.castShadow=true;m.receiveShadow=true;parent.add(m);return m
 }
 const block=(...args)=>part(...args)
 function plant(g,x,z){
   part(g,x,.18,z,.19,.36,.19,0xe7ddc5,tube)
   for(let n=0;n<5;n++){
     const a=n*1.256
     const leaf=block(g,x+.08*Math.sin(a),.46,z+.08*Math.cos(a),.08,.43,.17,0x4f8c72)
     leaf.rotation.set(.38*Math.cos(a),a,.38*Math.sin(a))
   }
 }
 function desk(g,x,z){
   for(const dx of [-.5,.5])block(g,x+dx,.31,z,.07,.6,.52,iron)
   block(g,x,.64,z,1.28,.09,.74,0xd9c6a3)
   block(g,x,.77,z-.16,.12,.2,.1,iron);block(g,x,.99,z-.16,.55,.33,.05,blue)
   block(g,x,.70,z+.13,.38,.025,.13,steel)
   part(g,x,.23,z+.58,.07,.40,.07,iron,tube)
   block(g,x,.45,z+.58,.44,.08,.4,blue);block(g,x,.65,z+.76,.44,.32,.05,blue)
 }
 function machine(g,x,z){
   block(g,x,.52,z,1.65,.92,1,white)
   block(g,x,.13,z,1.76,.14,1.08,blue)
   block(g,x,.64,z+.51,1.63,.13,.03,blue)
   block(g,x,1.05,z,1.57,.14,.9,steel)
   for(const dx of [-.65,.65])for(const dz of [-.33,.33])
     part(g,x+dx,1.36,z+dz,.035,.63,.035,iron,tube)
   block(g,x,1.69,z,1.5,.11,.9,blue)
   part(g,x,1.84,z,.17,.25,.17,steel,tube)
   block(g,x+.57,1.14,z+.49,.29,.33,.1,iron)
   block(g,x+.57,1.19,z+.55,.21,.13,.02,0x72c9d4)
 }
 function rack(g,x,z){
   for(const dx of [-.8,.8])for(const dz of [-.32,.32])block(g,x+dx,.92,z+dz,.08,1.82,.08,blue)
   for(let level=0;level<3;level++){
     const y=.20+level*.6
     block(g,x,y,z,1.73,.08,.72,0xe09952)
     for(let n=0;n<3;n++){
       const xx=x+(n-1)*.49
       block(g,xx,y+.24,z,.43,.40,.49,n%2?0xb78b59:0xcfad7d)
       block(g,xx,y+.45,z,.072,.018,.48,0xf0d9aa)
     }
   }
 }
 function cabinet(g,x,z){
   block(g,x,.74,z,.53,1.47,.57,white)
   for(let i=0;i<3;i++)block(g,x,.3+i*.43,z+.29,.34,.035,.025,iron)
 }
 function populate(g,i){
   if(i===0){
     machine(g,-.84,-.25);machine(g,1.08,.28)
     for(let j=0;j<8;j++)block(g,-1.7+j*.25,.57,.9,.18,.11,.45,steel)
   }else if(i===1){rack(g,-.97,-.76);rack(g,1.08,-.76);rack(g,-.97,.54)
     block(g,1.23,.28,.70,1.05,.37,.56,0xc28735);block(g,.79,.72,.70,.10,.95,.62,iron)
   }else if(i===3){
     desk(g,-1.04,-.45);machine(g,1,-.45)
     block(g,-.76,.47,.91,1.43,.84,.56,0xb85e42);block(g,-.76,.93,.91,1.56,.08,.66,iron)
     for(let j=0;j<3;j++)block(g,-.76,.35+j*.19,1.2,1.24,.027,.03,white)
   }else{
     desk(g,-.96,-.55);desk(g,.98,i===2?-.55:.33)
     if(i===2){block(g,.93,.48,.95,1.57,.29,.62,0x6f8fa0);block(g,.93,.72,1.20,1.57,.46,.14,0x759aad)}
     if(i===4){part(g,-.95,.57,.98,.49,.09,.35,0xd8ba8b,tube);part(g,-.95,.3,.98,.10,.5,.1,iron,tube)}
     if(i===5){cabinet(g,-1.5,.83);cabinet(g,-.88,.83)}
     plant(g,1.74,-1)
   }
 }
 block(scene,0,-.39,0,16.3,.5,8.75,0x3f5665)
 block(scene,0,-.13,0,16.15,.16,8.60,0x87a3ac)
 for(let i=-7;i<=7;i++)block(scene,i,-.035,0,.5,.012,.055,0xf5d38c)
 sectorNames.forEach((_,i)=>{
   const g=new T.Group()
   g.position.set(((i%3)-1)*5.18,0,i<3?-2.05:2.05)
   g.userData.sector=i;scene.add(g)
   const floor=block(g,0,.02,0,4.93,.12,3.58,0xcddee1)
   block(g,0,.42,-1.73,4.93,.78,.11,white)
   block(g,-2.41,.26,0,.1,.45,3.55,white)
   block(g,0,.085,1.70,4.85,.025,.1,colors[i])
   populate(g,i)
   rooms.push({g,floor,anchor:new T.Vector3(g.position.x,.18,g.position.z+1.33)})
   g.traverse(m=>{if(m.isMesh){m.userData.sector=i;clickable.push(m)}})
 })
 scene.add(new T.HemisphereLight(0xf7fdff,0x998d7b,2))
 const sun=new T.DirectionalLight(0xffffff,2.6)
 sun.position.set(-5,13,8);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024)
 Object.assign(sun.shadow.camera,{left:-12,right:12,top:10,bottom:-10});sun.shadow.normalBias=.035;scene.add(sun)
 const controls=new OrbitControls(camera,canvas)
 controls.enablePan=false;controls.enableZoom=false
 controls.minPolarAngle=.30;controls.maxPolarAngle=1.17
 controls.minAzimuthAngle=-.72;controls.maxAzimuthAngle=.72
 const homePosition=new T.Vector3(5,13,18)
 camera.position.copy(homePosition);controls.target.set(0,.25,0)
 let frame=0,focused=-1,zoomGoal=1,detail=false
 const aim=new T.Vector3(0,.25,0),v=new T.Vector3()
 function draw(){
   frame=0
   const fraction=reduced?1:.16
   v.copy(aim).sub(controls.target).multiplyScalar(fraction)
   controls.target.add(v);camera.position.add(v)
   camera.zoom+=(zoomGoal-camera.zoom)*fraction;camera.updateProjectionMatrix()
   controls.update()
   renderer.render(scene,camera)
   const width=host.clientWidth,height=host.clientHeight
   rooms.forEach(({anchor},i)=>{
     const node=labels[i];if(!node)return
     v.copy(anchor).project(camera)
     node.style.left=((v.x+1)*width/2)+'px'
     node.style.top=((1-v.y)*height/2)+'px'
   })
   if(controls.target.distanceToSquared(aim)>.0001||Math.abs(zoomGoal-camera.zoom)>.002)invalidate()
 }
 function invalidate(){if(!frame)frame=requestAnimationFrame(draw)}
 controls.addEventListener('change',invalidate)
 function resize(){
   const width=host.clientWidth,height=host.clientHeight
   if(!width||!height)return
   const h=Math.max(10.2,18.6*height/width)
   camera.top=h/2;camera.bottom=-h/2;camera.right=h*width/(2*height);camera.left=-camera.right
   renderer.setSize(width,height,false);invalidate()
 }
 let down
 const ray=new T.Raycaster()
 const pointerDown=e=>{down={x:e.clientX,y:e.clientY}}
 const pointerUp=e=>{
   if(!down||Math.hypot(e.clientX-down.x,e.clientY-down.y)>5)return
   down=null
   const rect=canvas.getBoundingClientRect()
   ray.setFromCamera(new T.Vector2((e.clientX-rect.left)*2/rect.width-1,1-(e.clientY-rect.top)*2/rect.height),camera)
   const hit=ray.intersectObjects(clickable,false)[0]
   if(hit)onSelect(hit.object.userData.sector)
 }
 canvas.addEventListener('pointerdown',pointerDown);canvas.addEventListener('pointerup',pointerUp)
 canvas.addEventListener('webglcontextlost',onFailure)
 const observer=new ResizeObserver(resize);observer.observe(host)
 function focus(i,inspect=false){
   detail=inspect
   if(i<0||i>=rooms.length)return
   if(focused!==-1)rooms[focused].floor.material=material(0xcddee1)
   rooms[i].floor.material=material(0x94d8ee);focused=i
   aim.copy(rooms[i].g.position).multiplyScalar(detail?1:.12);aim.y=.25
   zoomGoal=detail?2.0:1;invalidate()
 }
 resize();focus(selected)
 return {focus,reset(){
   detail=false;aim.set(0,.25,0);controls.target.copy(aim);camera.position.copy(homePosition);zoomGoal=1;invalidate()
 },dispose(){
   observer.disconnect();controls.dispose();cancelAnimationFrame(frame)
   canvas.removeEventListener('pointerdown',pointerDown);canvas.removeEventListener('pointerup',pointerUp)
   canvas.removeEventListener('webglcontextlost',onFailure)
   materials.forEach(m=>m.dispose());sun.shadow.dispose();renderer.dispose();renderer.forceContextLoss();canvas.remove()
 }}
}
