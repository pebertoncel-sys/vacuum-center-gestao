# Gera imagens transparentes dos modelos locais para o painel, mesmo sem WebGL.
from playwright.sync_api import sync_playwright
from pathlib import Path
import base64
with sync_playwright() as p:
 b=p.chromium.launch(channel="msedge",args=["--enable-unsafe-swiftshader"])
 page=b.new_page(viewport={"width":1800,"height":1240},reduced_motion="reduce")
 page.set_content('<div id="scene" style="width:1800px;height:1240px"></div>')
 page.add_script_tag(path="portable/render.tmp.js")
 for i in range(3):
  result=page.evaluate("""async i=>{
   const app=sceneLib.mount(document.querySelector('#scene'),i,true,()=>{})
   const url=await new Promise(resolve=>requestAnimationFrame(()=>resolve(document.querySelector('canvas').toDataURL('image/webp',.98))))
   app.dispose();return url
  }""",i)
  Path("portable/line"+str(i)+".webp").write_bytes(base64.b64decode(result.split(",")[1]))
 b.close()
