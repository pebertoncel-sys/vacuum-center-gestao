// Render each tile at native resolution, including on screens smaller than 8K.
export async function makeStudioPoster(renderer, scene, camera, name) {
  const canvas = document.createElement('canvas')
  canvas.width = 7680
  canvas.height = 4320
  const ctx = canvas.getContext('2d')
  if (!ctx) throw Error('Memória insuficiente para a imagem 8K.')
  const background = ctx.createLinearGradient(0, 0, canvas.width, canvas.height)
  background.addColorStop(0, '#f8fbff')
  background.addColorStop(1, '#bacce8')
  ctx.fillStyle = background
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  const pixelRatio = renderer.getPixelRatio()
  const previousWidth = renderer.domElement.width / pixelRatio
  const previousHeight = renderer.domElement.height / pixelRatio
  const shot = camera.clone()
  const halfHeight = Math.max(1.7, camera.top)
  shot.top = halfHeight
  shot.bottom = -halfHeight
  shot.right = halfHeight * 16 / 9
  shot.left = -shot.right
  try {
    renderer.setPixelRatio(1)
    renderer.setSize(1920,1080,false)
    for(let row=0;row<4;row++){
      for(let col=0;col<4;col++){
        shot.setViewOffset(7680,4320,col*1920,row*1080,1920,1080)
        renderer.render(scene, shot)
        ctx.drawImage(renderer.domElement,col*1920,row*1080)
      }
    }
  } finally {
    renderer.setPixelRatio(pixelRatio)
    renderer.setSize(previousWidth,previousHeight,false)
    renderer.render(scene,camera)
  }
  ctx.fillStyle='#13274d'
  ctx.font='bold 92px Arial'
  ctx.fillText(name,180,4040)
  ctx.font='48px Arial'
  ctx.fillText('Vacuum Center  /  Visualização 3D ilustrativa',180,4130)
  const blob = await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
  canvas.width=canvas.height=1
  if(!blob)throw Error('O dispositivo não conseguiu gerar a imagem 8K.')
  const url=URL.createObjectURL(blob)
  const link=document.createElement('a')
  link.href=url;link.download=name+' - 3D 8K.png';link.click()
  setTimeout(()=>URL.revokeObjectURL(url),60000)
}
