import { makeStudioPoster } from './studioExport.js'
import * as T from 'three'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'

function machine(index) {
  const root=new T.Group()
  const white=0xe5ebf3, steel=0x98a8ba, blue=0x1240b8, dark=0x182539, glass=0x18304a
  const part=(geo,x,y,z,c)=>{
    const mat=new T.MeshStandardMaterial({color:c,metalness:c===steel?.88:.28,roughness:c===glass?.13:.38})
    const mesh=new T.Mesh(geo,mat)
    mesh.position.set(x,y,z);root.add(mesh);return mesh
  }
  const box=(x,y,z,w,h,d,c=white,r=.012)=>part(new RoundedBoxGeometry(w,h,d,1,r),x,y,z,c)
  const rod=(x,y,z,r,h,c=steel)=>part(new T.CylinderGeometry(r,r,h,40),x,y,z,c)
  function label(x,y,z,w,side=false){
    const canvas=document.createElement('canvas');canvas.width=768;canvas.height=110
    const ctx=canvas.getContext('2d')
    ctx.fillStyle='white';ctx.font='900 92px Arial';ctx.fillText('VC',4,88)
    ctx.font='bold 65px Arial';ctx.fillText('VACUUM CENTER',159,80,595)
    const mesh=new T.Mesh(new T.PlaneGeometry(w,w*110/768),new T.MeshBasicMaterial({map:new T.CanvasTexture(canvas),transparent:true}))
    mesh.position.set(x,y,z);if(side)mesh.rotation.y=Math.PI/2;root.add(mesh)
  }
  function feet(xs,z){
    for(const x of xs)for(const a of [-z,z]){
      rod(x,.032,a,.068,.064,dark);rod(x,.09,a,.024,.08)
    }
  }
  function panel(x,y,z){
    box(x,y,z,.42,.52,.1,steel)
    box(x,y+.07,z+.06,.34,.25,.035,dark)
    box(x,y+.07,z+.08,.28,.19,.009,0x4795ca)
    for(let i=0;i<6;i++)box(x-.104+i*.04,y+.035+i*.004,z+.086,.02,.04+i*.01,.003,white)
    ;[0xc72c27,dark,0x19a884,0xf7ac23].forEach((c,i)=>{
      rod(x-.14+i*.09,y-.14,z+.072,.025,.044,c).rotation.x=Math.PI/2
    })
  }
  if(index===0){
    feet([-2.24,-.75,-.4,2.13],.7)
    box(.86,1.21,0,2.84,2.18,1.72,steel)
    box(.86,.14,0,2.9,.09,1.78,blue)
    box(.86,2.32,0,2.91,.07,1.78)
    for(const s of [-1,1]){
      for(const x of [.02,1.15]){
        box(x,1.22,s*.86,1.11,2.08,.06)
        box(x,1.76,s*.9,.92,.58,.05,glass,.05)
        box(x,1.16,s*.892,1.11,.18,.01,blue)
        box(x,1.03,s*.892,1.11,.032,.01,blue)
        box(x+.46,.76,s*.925,.038,.21,.068,dark)
        for(const y of [.42,2.08])box(x-.53,y,s*.91,.041,.092,.038,steel)
      }
      box(2,1.22,s*.86,.56,2.08,.07)
      for(let i=0;i<8;i++)box(2,.34+i*.038,s*.897,.37,.012,.006,dark)
      box(-.54,1.2,s*.894,.054,2.23,.027,blue)
    }
    box(2.29,1.23,0,.04,2.1,1.69)
    box(2.32,1.77,0,.028,.57,1.28,glass)
    box(2.32,1.16,0,.02,.18,1.68,blue)
    label(2.332,1.16,0,1,true);label(.02,1.16,.899,.94)
    panel(2,1.75,.94)
    rod(2.05,2.44,.65,.021,.21)
    ;[0x139c7d,0xffae21,0xca2824].forEach((c,i)=>rod(2.05,2.56+i*.056,.043+.607,.044,.054,c))
    box(-1.46,.594,0,1.78,.95,1.57)
    for(const x of [-1.91,-1.02]){
      box(x,.56,.79,.86,.76,.022,steel)
      box(x,.56,.81,.844,.74,.028)
      box(x+.33,.65,.84,.032,.14,.035,dark)
    }
    for(const y of [.14,1.07])box(-1.46,y,0,1.83,.1,1.62,blue)
    for(let i=0;i<14;i++)rod(-2.28+i*.127,1.15,0,.052,1.4).rotation.x=Math.PI/2
    for(const x of [-2.14,-1.04])for(const z of [-.69,.69]){
      rod(x,1.58,z,.031,.94)
      rod(x,1.19,z,.06,.13,blue)
    }
    box(-1.59,1.6,0,1.21,.11,1.49,steel)
    box(-1.59,1.98,0,1.25,.1,1.52,blue)
    for(const x of [-1.95,-1.25]){
      rod(x,1.79,0,.055,.36);rod(x,2.15,0,.115,.27);rod(x,2.31,0,.12,.05,dark)
    }
    panel(-2.09,1.88,.8)
  }else if(index===1){
    feet([-.69,.69],.51)
    box(0,.77,0,1.62,1.32,1.21)
    box(0,1.12,.61,1.62,.19,.02,blue); label(0,1.12,.623,1.12)
    box(0,1.44,.29,1.72,.09,1.87,blue)
    box(0,1.49,.29,1.72,.035,1.87,steel)
    for(const x of [-.75,.75]){
      box(x,1.82,-.3,.13,.72,.41,blue)
      rod(x,2.22,-.3,.025,.28);box(x,2.36,-.3,.24,.024,.03,0xcd571e)
    }
    box(0,2.14,-.3,1.52,.075,.36,blue)
    box(0,1.74,-.3,1.43,.19,.34,0xc95319)
    for(let i=0;i<19;i++)box(-.63+i*.07,1.74,-.124,.045,.09,.01,dark)
  }else{
    feet([-.72,.72],.72)
    for(const x of [-.72,.72]){
      for(const z of [-.72,.72])box(x,.64,z,.07,1.08,.07,steel)
      box(x,.22,0,.07,.07,1.45,steel)
    }
    box(0,.22,-.72,1.45,.07,.07,steel)
    rod(0,1.15,0,1.16,.14,0xffc521);rod(0,1.24,0,1.17,.045)
    for(const x of [-.45,.45])box(x,1.46,-.42,.065,.41,.48,blue)
    box(0,1.67,-.42,1.02,.24,.75)
    box(0,1.67,-.036,1,.15,.02,blue);label(0,1.67,-.021,.86)
    box(0,1.45,-.4,.58,.13,.42,steel)
    rod(0,1.92,-.42,.115,.27);rod(0,2.07,-.42,.12,.055,dark)
  }
  // The moving samples illustrate the process and belong only to the studio scene.
  const sampleMaterial=new T.MeshPhysicalMaterial({
    color:0x9cdbee,metalness:.24,roughness:.18,clearcoat:1,transparent:true,opacity:.8
  })
  const samples=new T.Group()
  function tray(x,y,z,width,depth){
    const piece=new T.Mesh(new RoundedBoxGeometry(width,.10,depth,2,.045),sampleMaterial)
    piece.position.set(x,y,z)
    samples.add(piece)
  }
  if(index===2){
    samples.position.y=1.282
    for(let station=0;station<5;station++){
      const angle=station*Math.PI*2/5
      tray(Math.sin(angle)*.67,0,Math.cos(angle)*.67,.32,.31)
      samples.children.at(-1).rotation.y=angle
    }
  }else{
    tray(0,0,0,index===0?.72:.87,index===0?.87:.67)
    samples.position.set(index===0?-1.55:0,index===0?1.246:1.57,index===0?0:.38)
  }
  root.add(samples)
  root.userData.samples=samples
  return root
}

export function mount(el,index,large,onFailure){
  const renderer=new T.WebGLRenderer({antialias:true,alpha:true})
  renderer.setPixelRatio(Math.min(2,window.devicePixelRatio))
  renderer.toneMapping=T.ACESFilmicToneMapping
  const scene=new T.Scene(), model=machine(index), cam=new T.OrthographicCamera(-4,4,2,-2,.01,60)
  const env=new RoomEnvironment(), pm=new T.PMREMGenerator(renderer), light=pm.fromScene(env,.04)
  scene.environment=light.texture; scene.environmentIntensity=.78
  const sun=new T.DirectionalLight(0xffffff,2.2)
  sun.position.set(-4,6,3);scene.add(sun,model)
  const c=document.createElement('canvas');c.width=c.height=128
  const ctx=c.getContext('2d'), gradient=ctx.createRadialGradient(64,64,4,64,64,64)
  gradient.addColorStop(0,'#010923ed');gradient.addColorStop(.6,'#0109238a');gradient.addColorStop(1,'#01092300')
  ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128)
  const shadow=new T.Mesh(new T.PlaneGeometry(index===0?6.8:3.5,3.3),new T.MeshBasicMaterial({map:new T.CanvasTexture(c),transparent:true,depthWrite:false}))
  shadow.rotation.x=-Math.PI/2;scene.add(shadow)
  const canvas=renderer.domElement;el.appendChild(canvas)
  canvas.addEventListener('webglcontextlost',onFailure)
  cam.position.set(5,4.45,11)
  const controls=new OrbitControls(cam,canvas)
  controls.target.set(0,index===2?1:1.22,0)
  controls.enablePan=false;controls.enableZoom=large;controls.minZoom=.68;controls.maxZoom=2.8
  controls.minPolarAngle=.52;controls.maxPolarAngle=1.53
  const motion=!matchMedia('(prefers-reduced-motion:reduce)').matches
  controls.enableDamping=motion;controls.dampingFactor=.11
  let frame,start,auto=motion
  const originalPositions = model.children.map(part => part.position.clone())
  let spin = false, separation = 0, targetSpread = 0, lastTime = 0
  let cycle=false,cycleTime=0
  const samples=model.userData.samples
  const origin=samples.position.clone()
  const press=model.children.find(o=>index===0?o.position.x===-1.59&&o.position.y===1.6:index===2&&o.position.y===1.45)
  const homeY=press?.position.y
  function animateSample(){
    const phase=(cycleTime%5)/5
    const smooth=v=>{const t=Math.max(0,Math.min(1,v));return t*t*(3-2*t)}
    const stroke=smooth((phase-.27)/.16)-smooth((phase-.57)/.16)
    samples.position.copy(origin)
    samples.rotation.y=0
    if(index===0)samples.position.x+=-.72+.72*smooth(phase/.25)+1.0*smooth((phase-.75)/.24)
    if(index===1){
      samples.position.z+=.49-.68*smooth(phase/.25)+.68*smooth((phase-.74)/.25)
      samples.children[0].scale.y=1+1.3*stroke
    }
    if(index===2)samples.rotation.y=(Math.floor(cycleTime/5)+smooth(phase/.27))*Math.PI*2/5
    if(press)press.position.y=homeY-stroke*(index===2?.075:.22)
  }
  function draw(now){
    frame=0
    if(auto){
      start??=now;const p=Math.min(1,(now-start)/980)
      model.rotation.y=-.62*(1-p)**3
      if(p===1) auto=false
    }
    const elapsed = Math.min(.08,(now-lastTime)/1000)
    lastTime=now
    if(cycle){cycleTime+=elapsed;animateSample();schedule()}
    if(spin) model.rotation.y += elapsed * .48
    if(Math.abs(separation-targetSpread)>.001){
      separation = motion ? T.MathUtils.damp(separation,targetSpread,7,elapsed || .016) : targetSpread
      model.children.forEach((part,i)=>{
        const base=originalPositions[i]
        part.position.copy(base)
        // Lift upper assemblies and move the two automatic-machine stations apart.
        part.position.y+=separation*(base.y>1.4 ? .63 : base.y>1 ? .24 : 0)
        if(index===0)part.position.x+=separation*(base.x<-.56 ? -.47 : .28)
      })
      schedule()
    }
    controls.update();renderer.render(scene,cam)
    if(spin)schedule()
    if(auto) schedule()
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(draw)}
  controls.addEventListener('change',schedule)
  function resize(){
    const w=el.clientWidth,h=el.clientHeight
    if(!w||!h)return
    renderer.setSize(w,h,false)
    const height=Math.max([4,3.36,3.14][index],[5.6,3.28,3.15][index]*h/w)
    cam.top=height/2;cam.bottom=-cam.top;cam.right=cam.top*w/h;cam.left=-cam.right;cam.updateProjectionMatrix();schedule()
  }
  const observer=new ResizeObserver(resize);observer.observe(el);resize()
  return {
    setSpin(value){auto=false;spin=value;schedule()},
    setCycle(value){
      cycle=value
      if(!value){
        cycleTime=0;samples.position.copy(origin);samples.rotation.y=0;samples.children.forEach(o=>o.scale.y=1)
        if(press&&targetSpread===0)press.position.y=homeY
      }
      schedule()
    },
    setSpread(value){targetSpread=value;schedule()},
    exportPoster(title){return makeStudioPoster(renderer,scene,cam,title)},
    rotate(a){model.rotation.y+=a;auto=false;schedule()},
    zoom(a){cam.zoom=Math.max(.68,Math.min(2.8,cam.zoom*a));cam.updateProjectionMatrix();schedule()},
    dispose(){
      observer.disconnect();controls.dispose();cancelAnimationFrame(frame)
      scene.traverse(o=>{o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose()})
      light.dispose();pm.dispose();env.dispose();canvas.removeEventListener('webglcontextlost',onFailure)
      renderer.dispose();renderer.forceContextLoss();canvas.remove()
    }
  }
}
