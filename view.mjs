import * as T from 'three'
import {BLOCK_SITE} from '@heart/electric'
const $=id=>document.getElementById(id)
const bound=(x,a,b)=>Math.min(b,Math.max(a,x))
function axis(x,y,z,r){return new T.Quaternion().setFromAxisAngle(new T.Vector3(x,y,z),r)}
// Convert the oblique atlas frame to a conventional anterior or posterior view.
function anatomical(reverse){
  const {sin,cos,PI}=Math, a=PI/5,b=47*PI/180,c=2*PI/180
  const right=new T.Vector3(cos(a),sin(a),0)
  const up=new T.Vector3(-sin(a)*sin(b),cos(a)*sin(b),cos(b))
  const front=right.clone().cross(up)
  const R=right.clone().multiplyScalar(cos(c)).addScaledVector(up,sin(c))
  const U=up.clone().multiplyScalar(cos(c)).addScaledVector(right,-sin(c))
  const matrix=new T.Matrix4().makeBasis(R,U,front)
  return new T.Quaternion().setFromRotationMatrix(new T.Matrix4().makeRotationZ(reverse?Math.PI:0).premultiply(new T.Matrix4().makeRotationX(-Math.PI/2)).multiply(matrix))
}
export function navigation(primary,change,peer){
  const visibleCanvas=()=>primary.clientWidth?primary:peer??primary
  const view={q:new T.Quaternion(),zoom:1,dx:0,dy:0}
  const targets=[view.q.clone(),anatomical(false),anatomical(true)]
  const buttons=Array.from(document.querySelectorAll('[data-view]'))
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  let transition=0
  const select=i=>buttons.forEach((b,j)=>b.setAttribute('aria-pressed',i===j))
  function refresh(){
    const canvas=visibleCanvas()
    const w=canvas.clientWidth,h=canvas.clientHeight
    view.dx=bound(view.dx,-w*.47,w*.47);view.dy=bound(view.dy,-h*.47,h*.47)
    $('scale').textContent=Math.round(view.zoom*100)+'%'
    change()
  }
  function reset(i){
    const serial=++transition, a=view.q.clone(),{dx,dy,zoom}=view,t0=performance.now()
    select(i)
    function tick(now){
      if(serial!==transition)return
      const x=reduced.matches?1:bound((now-t0)/360,0,1),t=x*x*(3-2*x)
      view.q.slerpQuaternions(a,targets[i],t)
      view.zoom=zoom+(1-zoom)*t
      view.dx=dx*(1-t);view.dy=dy*(1-t)
      refresh()
      if(x<1)requestAnimationFrame(tick)
    }
    tick(t0)
  }
  function zoom(f,x=0,y=0){
    ++transition
    const z=bound(view.zoom*f,.52,4)
    view.dx=x+(view.dx-x)*z/view.zoom;view.dy=y+(view.dy-y)*z/view.zoom
    view.zoom=z
    refresh()
  }
  function rotate(x,y){
    ++transition
    select(-1)
    const canvas=visibleCanvas()
    const scale=3.4/Math.min(canvas.clientWidth,canvas.clientHeight)
    view.q.premultiply(axis(1,0,0,y*scale)).premultiply(axis(0,1,0,x*scale)).normalize()
    refresh()
  }
  // One shared camera, with pointer capture and pinch state per viewport.
  function bind(canvas){
    const pointers=new Map()
    const pair=()=>{
      const [a,b]=[...pointers.values()]
      return [(a.x+b.x)*.5,(a.y+b.y)*.5,Math.max(2,Math.hypot(b.x-a.x,b.y-a.y))]
    }
    let tap=null
    canvas.addEventListener('pointerdown',e=>{
      if(e.button>2)return
      ++transition
      canvas.setPointerCapture(e.pointerId)
      pointers.set(e.pointerId,{x:e.clientX,y:e.clientY,pan:e.button!==0||e.shiftKey,moved:false})
      if(pointers.size>1){tap=null;for(const p of pointers.values())p.moved=true}
    })
    canvas.addEventListener('pointermove',e=>{
      const p=pointers.get(e.pointerId);if(!p)return
      const dx=e.clientX-p.x,dy=e.clientY-p.y
      const prev=pointers.size===2?pair():null
      if(dx||dy)p.moved=true
      p.x=e.clientX;p.y=e.clientY
      if(prev){
        const [x,y,dist]=pair(),r=canvas.getBoundingClientRect()
        view.dx+=x-prev[0];view.dy+=y-prev[1]
        zoom(dist/prev[2],x-r.left-r.width*.5,y-r.top-r.height*.5)
      }else if(pointers.size===1){
        if(p.pan||e.shiftKey){view.dx+=dx;view.dy+=dy;refresh()}
        else rotate(dx,dy)
      }
    })
    function release(e){
      const p=pointers.get(e.pointerId)
      if(e.type==='pointerup'&&p&&!p.moved&&e.pointerType==='touch'){
        if(tap&&performance.now()-tap.t<340&&Math.hypot(tap.x-p.x,tap.y-p.y)<36){reset(0);tap=null}
        else tap={t:performance.now(),x:p.x,y:p.y}
      }
      pointers.delete(e.pointerId)
    }
    for(const evt of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(evt,release)
    canvas.addEventListener('dblclick',()=>reset(0))
    canvas.addEventListener('contextmenu',e=>e.preventDefault())
    canvas.addEventListener('wheel',e=>{
      e.preventDefault()
      const r=canvas.getBoundingClientRect(),dy=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?r.height:1)
      zoom(Math.exp(-bound(dy,-170,170)*(e.ctrlKey?.009:.00155)),e.clientX-r.left-r.width*.5,e.clientY-r.top-r.height*.5)
    },{passive:false})
    canvas.addEventListener('keydown',e=>{
      const p={ArrowLeft:[-30,0],ArrowRight:[30,0],ArrowUp:[0,-30],ArrowDown:[0,30]}[e.key]
      if(p){rotate(...p);e.preventDefault();e.stopPropagation()}
    })
  }
  bind(primary)
  if(peer)bind(peer)
  $('home').onclick=()=>reset(0)
  $('plus').onclick=()=>zoom(1.2)
  $('minus').onclick=()=>zoom(1/1.2)
  buttons.forEach((b,i)=>b.onclick=()=>reset(i))
  if(matchMedia('(pointer: coarse)').matches)$('gestures').textContent='轻点标注定位　拖动旋转　双指缩放'
  return view
}
const chambers=[
 ['右心房','RA',[475,405,18],0],['左心房','LA',[875,431,-45],1],
 ['右心室','RV',[527,699,84,1],0],['左心室','LV',[831,707,48,2],1]
]
const valves=[
 ['三尖瓣','TV',[518,540,-56,1],0],['二尖瓣','MV',[815,516,-86,2],1],
 ['肺动脉瓣','PV',[648,552,244,3],0],['主动脉瓣','AV',[688,506,78,3],1]
]
const nodes=[['窦房结','SA',[474,289,128],2],['房室结','AV',[609,516,-57],2]]
const bundleLeft=['左束支','LBB',[718,803,21],2]
const fast=[['右束支','RBB',BLOCK_SITE,2],bundleLeft]
const interrupted=[['阻滞点','RBB',BLOCK_SITE,3],bundleLeft]
export function annotate(canvas,jump,heart=$('heart'),blocked=false){
  const target={RBB:blocked?265:181,LBB:193,RA:40,LA:78,RV:blocked?265:214,LV:214,SA:4,AV:116,MV:622,TV:622,PV:324}
  const clicks=[]
  function hit(e){
    const r=heart.getBoundingClientRect()
    const x=e.clientX-r.left,y=e.clientY-r.top
    return clicks.find(c=>Math.abs(c.x-x)<c.w&&Math.abs(c.y-y)<c.h)
  }
  let down=null
  heart.addEventListener('pointermove',e=>{
    if(e.buttons){if(down&&Math.hypot(e.clientX-down.originX,e.clientY-down.originY)>6)down=null;return}
    const part=hit(e)
    heart.style.cursor=part?'pointer':''
    heart.title=part?'点击'+part.name+'标注定位心动时相':''
  })
  heart.addEventListener('pointerdown',e=>{
    const part=hit(e)
    down=e.isPrimary&&e.button===0&&part?{...part,originX:e.clientX,originY:e.clientY}:null
  })
  heart.addEventListener('pointerup',e=>{
    if(down&&down.abbr===hit(e)?.abbr)jump(down.ref)
    down=null
  })
  heart.addEventListener('pointercancel',()=>down=null)
  const g=canvas.getContext('2d')
  return function draw(project,opts,view,paired=false){
    const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(2,window.devicePixelRatio||1)
    if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){
      canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)
      g.setTransform(dpr,0,0,dpr,0,0)
    }
    clicks.length=0;g.clearRect(0,0,w,h)
    if(!opts.labels || (paired && w<290))return
    const labels=paired&&opts.electric?(blocked?interrupted:fast):opts.wall||opts.cavity?chambers:opts.valves?valves:opts.electric?nodes:[]
    const cx=w/2+view.dx
    const width=bound(Math.min(w/1140,h/1078)*535*view.zoom,w*.21,w*.39)
    const size=paired?(w<435?11:13):w<590?12:w<850?14:16
    const font='"Avenir Next","PingFang SC","Microsoft YaHei",sans-serif'
    const items=labels.map(([name,abbr,p,i])=>({name,abbr,pos:project(p),color:['#79d9ff','#ffacb8','#ffd170','#ff958d'][i]})).filter(({pos:[x,y]})=>x>4&&x<w-4&&y>14&&y<h-14)
    items.sort((a,b)=>a.pos[0]-b.pos[0])
    for(const dir of [-1,1]){
      const list=items.filter((p,i)=>items.length===1?(p.pos[0]<w/2?-1:1)===dir:(i<items.length/2?-1:1)===dir).sort((a,b)=>a.pos[1]-b.pos[1])
      let prev=18
      for(let idx=0;idx<list.length;idx++){
        const {name,abbr,pos:[x,y],color}=list[idx]
        const tx=bound(cx+width*dir,size*name.length+14,w-size*name.length-14)
        const top=paired?24:82, bottom=paired?35:93
        let ty=bound(y,Math.max(top,prev+54),h-bottom-(list.length-idx-1)*54)
        if(list.length===2&&list[1].pos[1]-list[0].pos[1]<60&&idx===0)ty=Math.max(82,ty-30)
        prev=ty
        const gap=(tx-x)*dir
        if(gap<8)continue
        const ref=name==='主动脉瓣'?324:target[abbr]
        clicks.push({name,abbr,x:tx+dir*size*name.length*.5,y:ty+5,w:size*name.length*.5+9,h:21,ref})
        g.save()
        g.shadowColor='#041322';g.shadowBlur=4
        g.lineWidth=1
        g.strokeStyle='#c1daedac';g.beginPath();g.moveTo(tx-dir*9,ty)
        const marker=blocked&&abbr==='RBB'
        const inset=marker?Math.min(gap-2,Math.max(7,h*view.zoom*.023)):0
        g.lineTo(x+(tx-x)*.46,ty);g.lineTo(x+dir*inset,y);g.stroke()
        if(!marker){
          g.beginPath();g.arc(x,y,3.25,0,Math.PI*2);g.fillStyle='#e3f4ff';g.fill()
          g.lineWidth=1.5;g.strokeStyle='#091a2c';g.stroke()
        }
        g.textAlign=dir<0?'right':'left'
        g.fillStyle='#ecf6ff';g.font='550 '+size+'px '+font;g.fillText(name,tx,ty+4)
        g.font='600 '+(size-3)+'px '+font;g.fillStyle=color;g.fillText(abbr,tx,ty+size+7)
        g.restore()
      }
    }
  }
}
