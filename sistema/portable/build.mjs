import {build} from 'esbuild'
import {readFileSync,writeFileSync,mkdirSync,copyFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
const {outputFiles}=await build({entryPoints:['portable/app.jsx'],outfile:'bundle.js',write:false,format:'iife',
 bundle:true,minify:true,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},
 loader:Object.fromEntries(['.svg','.webp','.jpg','.woff2','.mp3'].map(x=>[x,'dataurl']))})
const content=ext=>outputFiles.find(f=>f.path.endsWith(ext)).text
const licenses=['react','react-dom','scheduler','three','lucide-react','@fontsource-variable/manrope'].map(k=>readFileSync('node_modules/'+k+'/LICENSE','utf8')).join('\n')
writeFileSync('../Vacuum-Center.html',`<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; media-src data:; font-src data:; form-action 'none'; base-uri 'none'">
<title>Vacuum Center · Gestão industrial</title><style>${content('.css')}</style></head>
<body><noscript>Ative o JavaScript para usar o aplicativo.</noscript><div id="root"></div>
<script>${content('.js').replace(/<\/script/gi,'<\\/script')}</script><!--${licenses}--></body></html>`)

const out='dist-pwa'
mkdirSync(out,{recursive:true})
const hash=value=>createHash('sha256').update(value).digest('hex').slice(0,16)
const script='app-'+hash(content('.js'))+'.js',style='app-'+hash(content('.css'))+'.css'
const icons=[180,192,512].map(size=>({src:'vc-'+size+'.png',sizes:size+'x'+size,type:'image/png',purpose:'any maskable'}))
const manifest={id:'./',name:'Vacuum Center · Gestão industrial',short_name:'Vacuum Center',description:'Demonstração individual de gestão industrial',lang:'pt-BR',start_url:'./',scope:'./',display:'standalone',background_color:'#132540',theme_color:'#132540',icons}
const page=`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#132540">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="apple-mobile-web-app-title" content="Vacuum Center">
<link rel="apple-touch-icon" href="./vc-180.png"><link rel="icon" href="./vc-192.png">
<link rel="manifest" href="./manifest.webmanifest"><link rel="stylesheet" href="./${style}">
<title>Vacuum Center · Gestão industrial</title></head><body><noscript>Ative o JavaScript para usar o aplicativo.</noscript><div id="root"></div><script defer src="./${script}"></script></body></html>`
const files={'index.html':page,'manifest.webmanifest':JSON.stringify(manifest),[script]:content('.js'),[style]:content('.css'),'licenses.txt':licenses}
for(const [name,value] of Object.entries(files))writeFileSync(out+'/'+name,value)
for(const icon of icons)copyFileSync('portable/icons/'+icon.src,out+'/'+icon.src)
const assets=['index.html','manifest.webmanifest',script,style,...icons.map(i=>i.src)]
const worker=readFileSync('portable/service-worker.js','utf8')
const revision=hash(worker+assets.map(file=>hash(readFileSync(out+'/'+file))).join(''))
writeFileSync(out+'/sw.js',worker.replace('__BUILD__',revision).replace('__PRECACHE__',JSON.stringify(assets)))
