import fs from 'node:fs'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('.',import.meta.url)))
const read=p=>fs.readFileSync(p,'utf8')
const lib='node_modules/three/'
const moduleURL=s=>'data:text/javascript;base64,'+Buffer.from(s).toString('base64')
const imports={'three/core':moduleURL(read(lib+'build/three.core.js')),three:moduleURL(read(lib+'build/three.module.js').replaceAll('./three.core.js','three/core'))}
for(const module of ['cycle','leads','rhythm','signal','comparison','flow','electric','anatomy','view','timeline'])if(fs.existsSync(module+'.mjs'))imports['@heart/'+module]=moduleURL(read(module+'.mjs').replace(/from (['"])\.\/([a-z-]+)\.mjs\1/g,"from '@heart/$2'"))
const model=read('heart.json')
const template=read('index.html').replace('<!--COMPARE_STYLE-->',()=>read('compare.css')).replace('<!--LICENSE-->',()=>read(lib+'LICENSE'))
const app=read('app.mjs')
const js='<script type="importmap">'+JSON.stringify({imports})+'</script>\n<script type="module">\nconst DATA='+model+';\n'+app+'\n</script>'
const file=process.argv[2]||'HeartScope-v0.3.html'
fs.writeFileSync(file,template.replace('<!--APP-->',()=>js))
console.log('Built',file,fs.statSync(file).size)
