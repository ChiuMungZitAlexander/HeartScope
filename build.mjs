import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const read=p=>fs.readFileSync(p,'utf8')
const lib='node_modules/three/'
const moduleURL=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64')
const imports={'three/core':moduleURL(read(lib+'build/three.core.js')),three:moduleURL(read(lib+'build/three.module.js').replaceAll('./three.core.js','three/core'))}
for(const module of ['cycle','flow','electric','anatomy','view','timeline'])if(fs.existsSync(module+'.mjs'))imports['@heart/'+module]=moduleURL(read(module+'.mjs'))
const model=read('heart.json')
const demo=process.argv.includes('--demo')
const template=demo?'<!doctype html><style>body{margin:0;background:#0e2033;}</style><canvas id="heart"></canvas>':read('index.html').replace('<!--LICENSE-->',()=>read(lib+'LICENSE'))
const app=demo?read('demo.mjs'):read('app.mjs')
const js='<script type="importmap">'+JSON.stringify({imports})+'</script>\n<script type="module">\nconst DATA='+model+';\n'+app+'\n</script>'
const file=demo?'demo.html':(process.argv[2]||'HeartScope-实时心脏.html')
fs.writeFileSync(file,demo?template+js:template.replace('<!--APP-->',()=>js))
console.log('Built',file,fs.statSync(file).size)
