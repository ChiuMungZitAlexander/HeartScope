import {phases} from './cycle.mjs'
import {LEADS} from './leads.mjs'
import {signals,layoutBoxes,wrap,sampleAt} from './signal.mjs'

const $=id=>document.getElementById(id)
const clamp=(x,min,max)=>Math.min(max,Math.max(min,x))
const format=(v,digits=2)=>(Math.abs(v)<.5*10**-digits?0:v).toFixed(digits)
function line(ctx,x,y,u,v){
  ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(u,v);ctx.stroke()
}
function dot(ctx,x,y,r,ink){
  ctx.fillStyle=ink;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill()
}
function text(id,v){if($(id).textContent!==v)$(id).textContent=v}
const font='"Avenir Next","PingFang SC","Microsoft YaHei",sans-serif'

export function timeline(api){
  const {seek,change,jump}=api
  const plot=$('plot'),g=plot.getContext('2d'),base=document.createElement('canvas'),bg=base.getContext('2d')
  const layoutButtons=Array.from(document.querySelectorAll('[data-layout]'))
  const waveButtons=Array.from(document.querySelectorAll('[data-wave]'))
  const stops=phases.map(([_,title,,ref])=>{
    const b=document.createElement('button')
    b.textContent=title;b.onclick=()=>jump(ref)
    $('stops').appendChild(b)
    return b
  })
  const tooltip=$('tooltip'),badge=$('measurement')
  let clock,data,mode='fixed',layout='grid',previous='grid',selected=1,vol=false,focused=false
  let boxes=[],w=0,h=0,dpr=1,span=800,start=0,hold=null,lastPhase=-1,dirty=true
  let measure=false,caliper=null,drag=null,tap=null
  const remembered={grid:'beat',list:'2500',single:'beat'}
  for(const [i,name] of LEADS.entries())$('lead').add(new Option(name,i))
  function clearMeasure(){
    caliper=null
    badge.hidden=!measure
    if(measure)badge.firstElementChild.textContent='在同一导联点两次，或拖动测量'
  }
  function measuring(on){
    measure=on
    tooltip.hidden=true
    $('measure').setAttribute('aria-pressed',on)
    if(on)api.pause()
    clearMeasure()
    change()
  }
  function choose(i){
    selected=Number(i)
    $('lead').value=String(selected)
    dirty=true
    if(caliper&&caliper.lead!==selected)clearMeasure()
    change()
  }
  $('lead').onchange=e=>choose(e.target.value)
  function redraw(){
    tooltip.hidden=true;dirty=true;change()
  }
  function windowChanged(){
    hold=null;clearMeasure()
    remembered[layout]=$('windowSize').value
    redraw()
  }
  function setLayout(next){
    if(next===layout&&boxes.length)return
    if(next==='single')previous=layout
    layout=next
    $('app').dataset.layout=layout
    layoutButtons.forEach(b=>b.setAttribute('aria-pressed',b.dataset.layout===layout))
    $('windowSize').value=remembered[layout]
    $('tip').textContent=layout==='single'?'双击返回多导联':'拖动定位　双击放大'
    api.closePanel()
    windowChanged()
  }
  function focus(on){
    focused=on
    $('app').classList.toggle('focused',on)
    $('focus').setAttribute('aria-pressed',on)
    api.focusIcon(on);api.closePanel();redraw()
  }
  layoutButtons.forEach(b=>b.onclick=()=>setLayout(b.dataset.layout))
  waveButtons.forEach(b=>b.onclick=()=>jump(Number(b.dataset.wave)))
  $('focus').onclick=()=>focus(!focused)
  $('mode').onchange=e=>{mode=e.target.value;windowChanged()}
  $('windowSize').onchange=windowChanged
  $('volume').onclick=()=>{
    vol=!vol;$('volume').setAttribute('aria-pressed',vol);redraw()
  }
  $('measure').onclick=()=>measuring(!measure)
  $('clear').onclick=()=>{if(caliper){clearMeasure();change()}else measuring(false)}
  choose(selected);setLayout('grid')
  function resetClock(newClock){
    clock=newClock;data=signals(clock)
    for(let i=0;i<stops.length;i++)stops[i].title=phases[i][1]+' · '+Math.round(clock.fromRef(phases[i][3]))+' ms'
    $('rr').textContent=String(Math.round(clock.rr))
    plot.setAttribute('aria-valuemax',Math.round(clock.rr))
    hold=null;clearMeasure();redraw()
  }
  function detail(s,time){
    if(lastPhase!==s.phase){
      lastPhase=s.phase
      text('phase',phases[s.phase][1])
      text('explain',phases[s.phase][2])
      $('miniPhase').firstElementChild.textContent=phases[s.phase][1]
      stops.forEach((b,i)=>{
        b.classList.toggle('current',i===s.phase)
        b.setAttribute('aria-current',i===s.phase?'step':'false')
      })
    }
    for(const id of ['av','sl']){
      const open=s[id]>0
      $(id).classList.toggle('open',open)
      text(id,open?'开放':'关闭')
    }
    for(const [i,b] of waveButtons.entries())b.classList.toggle('active',[s.t<104,s.t>=160&&s.t<245,s.t>=272&&s.t<512][i])
    const cue=s.t<104?'P 波　心房去极化':s.t<160?'PR 段　房室传导':s.t<245?'QRS　心室去极化':s.t<272?'ST 段':s.t<512?'T 波　心室复极':'TP 段　舒张间期'
    text('electrical',cue)
    const ms=Math.round(wrap(time,clock.rr))
    text('ms',String(ms));text('elapsed',ms+' ms')
    text('voltage',format(data.read(selected,time))+' mV')
    plot.setAttribute('aria-valuenow',ms)
    plot.setAttribute('aria-valuetext',LEADS[selected]+' 导联，'+ms+' 毫秒，'+phases[s.phase][1])
  }
  const voltageY=(box,v)=>box.mid-v*box.h*.335
  const xAt=(box,t)=>box.x+(t-start)*box.w/span
  function size(){
    w=plot.clientWidth;h=plot.clientHeight
    dpr=Math.min(2.5,Math.max(window.devicePixelRatio||1,1.75))
    plot.width=base.width=Math.round(w*dpr)
    plot.height=base.height=Math.round(h*dpr)
    for(const ctx of [g,bg])ctx.setTransform(plot.width/w,0,0,plot.height/h,0,0)
    dirty=true;tooltip.hidden=true
  }
  function grid(box,step,vertical){
    const {x,y,w:bw,h:bh,mid,lead,cw,x0,end}=box,active=lead===selected
    if(active){
      bg.fillStyle='#12354183';bg.fillRect(x0,y,cw,bh)
      bg.fillStyle='#58e1cb';bg.fillRect(x0,y+bh*.19,2.4,bh*.62)
    }
    bg.lineWidth=.7;bg.strokeStyle='#233950'
    line(bg,x0,y+.5,x0+cw,y+.5)
    if(x0)line(bg,x0+.5,y,x0+.5,y+bh)
    const freq=step/5
    if(bw*freq/span>=5){
      bg.strokeStyle='#1a3346'
      for(let i=1;i*freq<span;i++)if(i%5)line(bg,x+i*freq*bw/span,y+1,x+i*freq*bw/span,y+bh)
    }
    bg.strokeStyle='#284055'
    for(let i=0;i*step<span;i++)line(bg,x+i*step*bw/span,y+1,x+i*step*bw/span,y+bh)
    if(bh>132){
      bg.strokeStyle='#172f42'
      for(let i=-14;i<=15;i++)if(i%5){
        const vy=voltageY(box,i/10)
        line(bg,x,vy,end,vy)
      }
    }
    for(let j=-1;j<=1;j+=vertical){
      const v=voltageY(box,j)
      bg.strokeStyle=Math.abs(j)<.01?'#345269':'#1b3348'
      line(bg,x,v,end,v)
    }
    const small=cw<160||bh<36
    const fs=small?10:cw<250?12:14
    bg.fillStyle=active?'#84ffe5':'#c5d8ec'
    bg.textAlign='center';bg.font='600 '+fs+'px '+font
    if(layout==='single'&&cw>450){
      bg.textAlign='left';bg.fillText(LEADS[lead],x0+10,y+18)
      bg.fillStyle='#90aac3';bg.font='11px '+font
      bg.textAlign='right'
      for(let v=-1;v<=1;v++)bg.fillText((v>0?'+':'')+v+' mV',x-7,voltageY(box,v)+3)
    }else bg.fillText(LEADS[lead],x0+(x-x0)*.5,mid+fs*.26)
  }
  function wave(box,channel){
    const volume=channel===12,active=box.lead===selected
    const {x,w:bw,h:bh,y,end}=box
    bg.lineWidth=volume?1.35:layout==='single'?2.1:bh<42?1.28:active?1.95:1.6
    bg.strokeStyle=volume?'#89b4ff':active?'#83ffe1':'#66d8cb'
    bg.lineJoin=bg.lineCap='round'
    if(volume)bg.setLineDash([5,3])
    bg.beginPath()
    const baseline=volume?y+bh*.82:box.mid
    const gain=volume?bh*.61:bh*.335
    const step=clock.rr/data.count
    // Plot every sample including local extrema, even when several fall in one pixel.
    bg.moveTo(x,baseline-gain*data.read(channel,start))
    const a=data.channels[channel],frac=wrap(start,clock.rr)/step
    let n=Math.floor(frac)+1
    const stop=span/step+frac,factor=bw*step/span
    for(;n<stop;n++)bg.lineTo(x+(n-frac)*factor,baseline-gain*a[n%data.count])
    bg.lineTo(end,baseline-gain*data.read(channel,start+span))
    bg.stroke()
    if(volume)bg.setLineDash([])
  }
  function landmarks(box){
    if(layout!=='single'||box.h<86)return
    const one=clock.rr*box.w/span
    if(one<99)return
    bg.font='550 11px '+font;bg.textAlign='center'
    for(let cycle=Math.floor(start/clock.rr);cycle*clock.rr<start+span;cycle++){
      const t0=cycle*clock.rr
      for(const [label,t] of [['P',49],['QRS',193],['T',412]]){
        const x=xAt(box,t0+clock.fromRef(t))
        if(x<box.x+10||x>box.end-14)continue
        bg.fillStyle='#bed0e5'
        const above=voltageY(box,Math.max(0,data.read(selected,t0+clock.fromRef(t))))
        const top=label==='QRS'?box.y+14:Math.max(17,above-13)
        const y=label==='QRS'&&above<25?box.y+box.h-8:top
        bg.fillText(label,x,y)
      }
    }
  }
  function paint(){
    boxes=layoutBoxes(layout,w,h,selected)
    bg.clearRect(0,0,w,h)
    const major=[200,500,1000,2000,5000,10000].find(step=>boxes[0].w*step/span>=36)||10000
    const vertical=boxes[0].h<42?1:.5
    text('layoutText',layout==='grid'?'模拟 · 四列同步':layout==='list'?'模拟 · 12 行同步':LEADS[selected]+' 模拟导联')
    text('scaleText','大格 '+(major>=1000?major/1000+' s':major+' ms')+' × '+vertical+' mV')
    for(const b of boxes){
      grid(b,major,vertical)
      if(vol&&b.lead===selected)wave(b,12)
      wave(b,b.lead);landmarks(b)
    }
    dirty=false
  }
  function overlay(box,time){
    const x=xAt(box,time),y=voltageY(box,data.read(box.lead,time))
    const active=box.lead===selected
    if(mode==='sweep'&&!measure){
      g.fillStyle='#071729c0';g.fillRect(x,box.y+1,box.end-x,box.h-1)
      g.fillStyle='#7fffe214';g.fillRect(Math.max(box.x,x-13),box.y+1,Math.min(13,x-box.x),box.h-1)
    }
    g.lineWidth=active?1.35:1
    g.strokeStyle=active?'#b0ffed':'#86ded0aa'
    line(g,x,box.y+1,x,box.y+box.h)
    const r=active?3.7:2.35
    if(active)dot(g,x,y,8,'#6ff7d737')
    dot(g,x,y,r+1,'#186d65');dot(g,x,y,r,active?'#f0ffff':'#a6f4e2')
    if(vol&&active)dot(g,x,box.y+box.h*(.82-.61*data.read(12,time)),3,'#8fbaff')
    if(caliper&&caliper.lead===box.lead){
      const {a,b}=caliper
      const u=xAt(box,a),v=xAt(box,b??a)
      g.fillStyle='#ffc04722';g.fillRect(Math.min(u,v),box.y,Math.abs(v-u),box.h)
      g.strokeStyle='#ffd599';g.lineWidth=1.3
      for(const m of [a,b]){
        if(m==null)continue
        const x=xAt(box,m),y=voltageY(box,data.read(selected,m))
        line(g,x,box.y+1,x,box.y+box.h-1);dot(g,x,y,4,'#ffcf80')
      }
    }
  }
  function draw(s,time,modelClock,playing){
    if(modelClock!==clock)resetClock(modelClock)
    detail(s,time)
    if(!plot.clientWidth||!plot.clientHeight)return
    if(w!==plot.clientWidth||h!==plot.clientHeight)size()
    span=remembered[layout]==='beat'?clock.rr:Number(remembered[layout])
    let origin=time-wrap(time,span)
    if(mode==='scroll'){
      if(playing||hold===null||time<hold||time>=hold+span)hold=time-span*.86
      origin=hold
    }
    if(Math.abs(start-origin)>1e-7){dirty=true;start=origin}
    if(dirty)paint()
    g.clearRect(0,0,w,h)
    g.drawImage(base,0,0,w,h)
    for(const box of boxes)overlay(box,time)
  }
  function position(e){
    const r=plot.getBoundingClientRect()
    const x=e.clientX-r.left,y=e.clientY-r.top
    const b=boxes.find(b=>x>=b.x0&&x<b.x0+b.cw&&y>=b.y&&y<b.y+b.h)
    return {x,y,b}
  }
  function mark(ms){
    caliper.b=ms
    const {a,b}=caliper
    const deltaV=Math.abs(data.read(selected,b)-data.read(selected,a))
    badge.firstElementChild.textContent=LEADS[selected]+'   Δt '+Math.round(Math.abs(b-a))+' ms    ΔV '+format(deltaV,3)+' mV'
    change()
  }
  plot.onpointerdown=e=>{
    if(e.button!==0||drag||!e.isPrimary)return
    const {b,x,y}=position(e);if(!b)return
    tooltip.hidden=true
    choose(b.lead)
    if(x<b.x)return
    e.preventDefault()
    const m=sampleAt(b,x,start,span)
    const isDouble=tap&&tap.lead===b.lead&&performance.now()-tap.time<350&&Math.hypot(x-tap.x,y-tap.y)<20
    if(isDouble&&!measure){
      tap=null
      setLayout(layout==='single'?previous:'single')
      return
    }
    tap=null
    plot.setPointerCapture(e.pointerId)
    drag={id:e.pointerId,x,y,b,start,moved:false}
    if(measure){
      if(!caliper||caliper.b!==null){
        caliper={lead:selected,a:m,b:null}
        badge.firstElementChild.textContent=LEADS[selected]+'   已选起点，再点终点'
      }else mark(m)
    }
    seek(m,true)
  }
  plot.onpointermove=e=>{
    const {b,x,y}=position(e)
    if(drag){
      if(e.pointerId!==drag.id)return
      if(!drag.moved&&Math.hypot(x-drag.x,y-drag.y)<2)return
      drag.moved=true
      const m=sampleAt(drag.b,x,drag.start,span)
      if(measure&&caliper)mark(m)
      seek(m,true)
      return
    }
    if(!b||x<b.x||x>b.end||e.pointerType==='touch'||measure||(mode==='scroll'&&api.isPlaying())){
      tooltip.hidden=true;return
    }
    const t=sampleAt(b,x,start,span)
    tooltip.textContent=LEADS[b.lead]+'   '+Math.round(wrap(t,clock.rr))+' ms   '+format(data.read(b.lead,t),3)+' mV'
    tooltip.hidden=false
    tooltip.style.left=clamp(x+13,0,w-tooltip.offsetWidth)+'px'
    tooltip.style.top=(y>42?y-37:y+13)+'px'
  }
  plot.onpointerleave=()=>{tooltip.hidden=true}
  function release(e){
    if(drag&&e.pointerId===drag.id){
      if(!measure&&!drag.moved&&e.type==='pointerup')tap={x:drag.x,y:drag.y,lead:drag.b.lead,time:performance.now()}
      drag=null
    }
  }
  for(const evt of ['pointerup','pointercancel','lostpointercapture'])plot.addEventListener(evt,release)
  return {draw,closeMeasure:()=>{if(measure)measuring(false)},resetCursor(){
    if(measure)measuring(false)
    if(mode==='scroll')hold=null
  },escape(){
    if(measure)measuring(false)
    else if(focused)focus(false)
    else return false
    return true
  },selectNext:delta=>choose((selected+delta+12)%12)}
}
