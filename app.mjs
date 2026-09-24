import {anatomy} from '@heart/anatomy'
import {withRightDelay} from '@heart/cycle'
import {comparisonMoment,qrsTiming,replayAt} from '@heart/comparison'
import {rhythm} from '@heart/rhythm'
import {wrap} from '@heart/signal'
import {timeline} from '@heart/timeline'
import {navigation,annotate} from '@heart/view'
const $=id=>document.getElementById(id)
const icons={
  layers:'<path d="m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  expand:'<path d="M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5"/>',
  collapse:'<path d="M8 3v6H2m14-6v6h6M8 21v-6H2m14 6v-6h6"/>',
  info:'<circle cx="12" cy="12" r="9.2"/><path d="M12 11v5m0-9v.5"/>',
  tag:'<path d="M3.5 4h9l9 9-8.5 8.5-9.5-9.4z"/><circle cx="8.2" cy="8.5" r="1.4"/>',
  center:'<path d="M12 2v4m0 12v4M2 12h4m12 0h4"/><circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2"/>',
  close:'<path d="M5 5l14 14M5 19 19 5"/>',plus:'<path d="M4 12h16M12 4v16"/>',minus:'<path d="M4 12h16"/>',
  prev:'<path d="M5 5v14m14-13v12L9 12z" fill="currentColor"/>',next:'<path d="M19 5v14M5 6v12l10-6z" fill="currentColor"/>',
  pause:'<rect x="5" y="3.5" width="5" height="17" rx="1.2"/><rect x="14" y="3.5" width="5" height="17" rx="1.2"/>',
  play:'<path d="M6 4c0-1.2 1-1.8 2.1-1.1l13 8.1q1.5 1 0 2l-13 8.1C7 21.8 6 21.2 6 20z"/>',
  wall:'<path d="M12 20S2.4 14.1 2.4 8.5C2.4 3.2 9 2 12 6.5 15 2 21.6 3.2 21.6 8.5 21.6 14.1 12 20 12 20z"/><path d="M6 8.5c.4-1 1-1.6 2.1-1.6"/>',
  cavity:'<path d="M11 10C4 12 2 8 4 5s7-2 7 5Zm2 0c7 2 9-2 7-5s-7-2-7 5ZM11 13c-7-2-9 2-6 5 3 3 6 2 6-5Zm2 0c7-2 9 2 6 5-3 3-6 2-6-5Z"/>',
  vessels:'<path d="M6 21v-9a6 6 0 0 1 12 0v8m-8 1v-9a2 2 0 0 1 4 0v3M9 6V3m4 3V2m4 6V4M3 14h3m12 1h3"/>',
  coronary:'<path d="M8 3c0 6 5 7 5 13v5M4 6c1 3 4 4 7 4m2 6c-2-2-5-2-8-1m7-2c5-3 5-6 5-10m-1 6 5-2"/>',
  valves:'<circle cx="12" cy="12" r="9"/><path d="M12 3c0 5 1 8 0 9s-4 1-8 4m8-4c3 0 5 2 8 4"/>',
  electric:'<path d="M13 2 4 14h7l-1 8L20 9h-8z"/>',
  blood:'<path d="M12 2C8 8 5 11 5 15a7 7 0 0 0 14 0c0-4-3-7-7-13zM8.5 15q0 3 3 3.5"/>',
  motion:'<path d="M2 12h5l3-9 5 18 3-9h4"/>'
}
const icon=k=>'<svg viewBox="0 0 24 24" aria-hidden="true">'+icons[k]+'</svg>'
function setIcon(el,key,name){
  el.title=name;el.setAttribute('aria-label',name)
  el.innerHTML=icon(key)
}
document.querySelectorAll('[data-icon]').forEach(b=>{
  if(b.textContent)b.insertAdjacentHTML('afterbegin',icon(b.dataset.icon))
  else setIcon(b,b.dataset.icon,b.title)
})
const opts={labels:true,opacity:.56}
const entries=[
 ['wall','心肌壁','#f799a6','structure'],['cavity','四个心腔','#90cfff','other'],
 ['vessels','大血管','#74b3e4','other'],['coronary','冠状动脉','#ff756b','other'],
 ['valves','心脏瓣膜','#d8d5fa','other'],['electric','电传导','#ffd06d','dynamics'],
 ['motion','心肌收缩','#f4a6b8','dynamics'],['blood','稀疏血流','#6ee3fc','dynamics']
]
const toggles={}
for(const [k,label,color,parent] of entries){
  opts[k]=true
  const el=document.createElement('button')
  el.className='layer';el.style.setProperty('--tone',color)
  el.innerHTML=icon(k)+'<span>'+label+'</span><i class="switch" aria-hidden="true"></i>'
  el.id='toggle-'+k;el.setAttribute('role','switch');el.setAttribute('aria-checked','true')
  el.onclick=()=>{opts[k]=!opts[k];syncLayers()}
  $(parent).appendChild(el);toggles[k]=el
}
function syncLayers(){
  Object.keys(toggles).forEach(k=>toggles[k].setAttribute('aria-checked',opts[k]))
  $('opacity').value=Math.round(opts.opacity*100)
  $('opacity').disabled=!opts.wall
  $('opacityVal').textContent=$('opacity').value+'%'
  $('opacity').style.setProperty('--val',$('opacityVal').textContent)
  $('opacityBox').classList.toggle('off',!opts.wall)
  $('labels').setAttribute('aria-pressed',opts.labels)
  $('empty').hidden=Object.keys(toggles).some(k=>k!=='motion'&&opts[k])
  invalidate()
}
$('restore').onclick=$('showAll').onclick=()=>{
  Object.keys(toggles).forEach(k=>opts[k]=true)
  opts.labels=true;opts.opacity=.56;syncLayers()
}
$('opacity').oninput=()=>{opts.opacity=Number($('opacity').value)/100;syncLayers()}
$('labels').onclick=()=>{opts.labels=!opts.labels;syncLayers()}
const guide=$('guide'), panel=$('panel')
function drawer(open){
  panel.classList.toggle('show',open)
  $('shade').hidden=!open;$('panelOpen').setAttribute('aria-expanded',open)
  if(open)$('panelClose').focus()
}
$('panelOpen').onclick=$('miniPhase').onclick=()=>drawer(true)
$('panelClose').onclick=$('shade').onclick=()=>drawer(false)
const collapsed=matchMedia('(max-width:930px),(max-height:650px)')
collapsed.onchange=()=>drawer(false)
$('help').onclick=()=>guide.showModal()
$('close').onclick=()=>guide.close()
guide.addEventListener('click',e=>{if(e.target===guide){const r=guide.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)guide.close()}})
if(!document.fullscreenEnabled)$('full').hidden=true
$('full').onclick=async()=>{
  try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
  catch{$('full').hidden=true}
}
document.onfullscreenchange=()=>document.fullscreenElement?setIcon($('full'),'collapse','退出全屏'):setIcon($('full'),'expand','全屏')
let refresh=true,t=265,playing=false,speed=.1,then=null,request=0,clock=rhythm(75)
let scene='compare',tour=null
function setBPM(value){
  if(tour!==null)play(false)
  const bpm=Math.min(100,Math.max(60,Math.round(value)))
  const next=rhythm(bpm)
  const at=clock.toRef(wrap(t,clock.rr))
  t=next.fromRef(at)
  clock=next
  then=null
  $('rateValue').textContent=bpm
  $('bpm').value=bpm
  $('bpm').style.setProperty('--fill',((bpm-60)/40*100)+'%')
  $('bpm').setAttribute('aria-valuetext',bpm+' 次/分')
  $('slower').disabled=bpm===60
  $('faster').disabled=bpm===100
  invalidate()
}
$('bpm').oninput=e=>setBPM(Number(e.target.value))
$('slower').onclick=()=>setBPM(clock.bpm-1)
$('faster').onclick=()=>setBPM(clock.bpm+1)
const canvas=$('heart'),peer=$('heartB')
const view=navigation(canvas,invalidate,peer)
const panes=[
  {canvas,blocked:false,labels:annotate($('tags'),jump,canvas)},
  {canvas:peer,blocked:true,labels:annotate($('tagsB'),jump,peer,true)}
]
const trace=timeline({
  seek,jump,change:invalidate,isPlaying:()=>playing,pause:()=>play(false),closePanel:()=>drawer(false),
  focusIcon:on=>setIcon($('focus'),on?'collapse':'expand',on?'返回心脏与心电图':'展开心电图')
})
function invalidate(repaint=true){
  if(repaint)refresh=true
  if(!request&&!document.hidden)request=requestAnimationFrame(frame)
}
function frame(now){
  request=0
  const previousTime=t
  if(playing&&then!=null){
    const delta=Math.max(0,now-then)
    if(tour===null)t+=delta*speed
    else{
      tour+=Math.min(delta,180)
      const step=replayAt(tour,clock)
      t=step.time
      if(step.done)play(false)
    }
  }
  then=now
  if(tour!==null&&!refresh&&t===previousTime){
    invalidate(false)
    return
  }
  refresh=false
  const s=clock.state(wrap(t,clock.rr))
  const delayed=scene==='normal'?null:withRightDelay(s,clock)
  if(!$('app').classList.contains('focused')){
    for(const pane of panes){
      if(!pane.model||pane.lost||!pane.canvas.clientWidth)continue
      const project=pane.model.draw(pane.blocked?delayed:s,opts,view)
      pane.labels(project,opts,view,scene==='compare')
    }
  }
  if(delayed){
    updateValve('tricuspid',delayed.rv.av)
    updateValve('pulmonary',delayed.rv.sl)
    if(scene==='compare'){
      const [heading,detail]=comparisonMoment(s.t)
      const {elapsed,normal,blocked}=qrsTiming(clock,wrap(t,clock.rr))
      setText('difference','相差 '+(blocked-normal)+' ms')
      const bar=$('barCursor')
      bar.hidden=elapsed<0||elapsed>blocked
      if(!bar.hidden)bar.style.left=(100*elapsed/blocked)+'%'
      for(const button of findings){
        const selected=Math.abs(s.t-Number(button.dataset.ref))<.5
        button.classList.toggle('selected',selected&&(!button.dataset.channel||$('lead').value===button.dataset.channel))
      }
      setText('pointTitle',heading)
      setText('pointBody',detail)
      setText('sinceQRS',(elapsed>=0?'+':'−')+Math.abs(elapsed)+' ms')
    }
  }
  trace.draw(delayed??s,t,clock,playing)
  if(playing)invalidate(false)
}
function play(p){
  if(tour!==null){
    tour=null
    replayLabel(false)
  }
  if(p)trace.closeMeasure()
  playing=p;then=null
  setIcon($('play'),p?'pause':'play',p?'暂停':'播放')
  invalidate()
}
function seek(ms,fromChart=false){
  if(!fromChart)trace.resetCursor()
  t=ms
  play(false)
}
function jump(ref){
  const origin=t-wrap(t,clock.rr)
  seek(origin+clock.fromRef(ref))
}
function step(by){seek(t+by)}
$('play').onclick=()=>play(!playing)
$('prev').onclick=()=>step(-10);$('next').onclick=()=>step(10)
const rates=[...document.querySelectorAll('#speeds button')]
function setRate(b){
  if(tour!==null)play(false)
  speed=parseFloat(b.textContent)
  rates.forEach(el=>el.setAttribute('aria-pressed',el===b))
  then=null
}
rates.forEach(b=>b.onclick=()=>setRate(b));setRate(rates[0])
let tabNavigation=false
document.addEventListener('pointerdown',()=>tabNavigation=false)
document.addEventListener('keydown',e=>{
  if(e.key==='Tab')tabNavigation=true
  if(guide.open)return
  if(e.key==='Escape'){if(panel.classList.contains('show'))drawer(false);else trace.escape();return}
  if(e.target.tagName==='INPUT'||e.target.tagName==='SELECT'||e.altKey||e.metaKey||e.ctrlKey)return
  if(e.code==='Space'&&!(e.target.tagName==='BUTTON'&&tabNavigation&&e.target.id!=='play')){e.preventDefault();if(!e.repeat)play(!playing)}
  if(e.target===$('plot')&&['ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();trace.selectNext(e.key==='ArrowDown'?1:-1)}
  if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key)){
    e.preventDefault()
    if(e.key==='Home'||e.key==='End')seek(t-wrap(t,clock.rr)+(e.key==='Home'?0:clock.rr-.001))
    else step(e.key==='ArrowLeft'?-10:10)
  }
})
document.onvisibilitychange=()=>{
  then=null
  if(document.hidden){cancelAnimationFrame(request);request=0}else invalidate()
}
function setText(id,content){
  if($(id).textContent!==content)$(id).textContent=content
}
function updateValve(id,amount){
  $(id).classList.toggle('open',amount>0)
  setText(id,amount>0?'开放':'关闭')
}
function syncStatus(){
  const failed=panes.find(p=>p.canvas.clientWidth&&(!p.model||p.lost))
  $('loading').hidden=!failed
  if(failed)$('loading').textContent=failed.lost?'正在等待浏览器恢复三维渲染。':'无法启动三维渲染。请在支持 WebGL 2 的浏览器中打开。'
}
function resize(){
  for(const {model,canvas,lost} of panes){
    if(model&&!lost&&canvas.clientWidth&&canvas.clientHeight)model.resize(canvas.clientWidth,canvas.clientHeight)
  }
  syncStatus()
  invalidate()
}
function setScene(next){
  if(tour!==null)play(false)
  scene=next
  $('app').dataset.scene=scene
  document.querySelectorAll('button[data-scene]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.scene===scene))
  setText('avName',scene==='normal'?'房室瓣':'二尖瓣')
  setText('slName',scene==='normal'?'半月瓣':'主动脉瓣')
  trace.setScene(scene)
  drawer(false)
  resize()
}
const findings=Array.from(document.querySelectorAll('#lesson [data-ref]'))
for(const button of findings)button.onclick=()=>{
  if(button.dataset.channel){
    trace.showKey(Number(button.dataset.channel))
  }
  jump(Number(button.dataset.ref))
}
function replayLabel(active){
  $('replay').setAttribute('aria-pressed',active)
  $('replay').querySelector('span').textContent=active?'停止回放':'分步回放'
}
$('replay').onclick=()=>{
  if(tour!==null){play(false);return}
  trace.showKey(6)
  setRate(rates[0])
  jump(160)
  play(true)
  tour=0
  replayLabel(true)
}
for(const control of document.querySelectorAll('#ribbon button,#ribbon select')){
  control.addEventListener(control.tagName==='SELECT'?'change':'click',()=>{
    if(tour!==null)play(false)
  },true)
}
const observer=new ResizeObserver(resize)
for(const pane of panes){
  const {canvas,blocked}=pane
  canvas.addEventListener('webglcontextlost',e=>{
    e.preventDefault();pane.lost=true;play(false);syncStatus()
  })
  canvas.addEventListener('webglcontextrestored',()=>{pane.lost=false;resize()})
  try{pane.model=anatomy(canvas,DATA,blocked)}catch(error){console.error(error)}
  observer.observe(canvas)
}
observer.observe($('trace'))
document.querySelectorAll('button[data-scene]').forEach(b=>b.onclick=()=>setScene(b.dataset.scene))
syncLayers()
setBPM(75)
setScene('compare')
trace.showKey(6)
play(false)
