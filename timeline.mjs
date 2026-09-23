import {beat,ecg,phases} from '@heart/cycle'
const $=id=>document.getElementById(id)
export function timeline(seek,change){
  const plot=$('plot'),g=plot.getContext('2d')
  const base=document.createElement('canvas'),bg=base.getContext('2d')
  const stops=phases.map(([start,title,_,t])=>{
    const el=document.createElement('button')
    el.textContent=title;el.title=title+' · '+t+' ms'
    el.onclick=()=>seek(t)
    $('stops').appendChild(el)
    return el
  })
  let vol=false,last=-1,w,h,dpr,dirty=true
  const x=t=>2+(w-4)*t/800
  const y=t=>h*.77-ecg(t)*(h*.77-19)
  $('volume').onclick=()=>{
    vol=!vol
    $('volume').setAttribute('aria-pressed',vol)
    dirty=true;change()
  }
  function paint(){
    dpr=Math.min(2,Math.max(1.5,window.devicePixelRatio||1))
    w=plot.clientWidth;h=plot.clientHeight
    plot.width=base.width=Math.round(w*dpr)
    plot.height=base.height=Math.round(h*dpr)
    g.setTransform(dpr,0,0,dpr,0,0)
    bg.setTransform(dpr,0,0,dpr,0,0)
    bg.lineWidth=.8
    for(let j=0;j<=40;j++){
      bg.strokeStyle=j%5?'#15293d':'#243a50'
      bg.beginPath();bg.moveTo(x(20*j),5);bg.lineTo(x(20*j),h-3);bg.stroke()
    }
    for(let j=1;j<=4;j++){
      bg.strokeStyle=j===4?'#294156':'#182e44'
      bg.beginPath();bg.moveTo(2,h*.77*j/4);bg.lineTo(w-2,h*.77*j/4);bg.stroke()
    }
    const line=(fn,color,weight)=>{
      bg.lineWidth=weight;bg.lineJoin='round';bg.strokeStyle=color;bg.beginPath()
      for(let t=0;t<=800;t++)bg.lineTo(x(t),fn(t))
      bg.stroke()
    }
    if(vol)line(t=>h*(.79-.56*beat(t).V),'#83abffbf',1.6)
    line(y,'#72e6d3',2.05)
    bg.textAlign='center';bg.font='500 11px "Avenir Next",sans-serif';bg.fillStyle='#a2b8cf'
    for(const [label,t] of [['P',49],['QRS',193],['T',412]])bg.fillText(label,x(t),Math.max(11,y(t)-9))
    dirty=false
  }
  function gate(id,v){const b=$(id);const open=v>0;b.classList.toggle('open',open);{const text=open?'开放':'关闭';if(b.textContent!==text)b.textContent=text}}
  function draw(s,t){
    if(dirty||w!==plot.clientWidth||h!==plot.clientHeight)paint()
    if(s.phase!==last){
      $('phase').textContent=phases[s.phase][1]
      $('explain').textContent=phases[s.phase][2]
      $('miniPhase').firstElementChild.textContent=phases[s.phase][1]
      stops.forEach((b,i)=>{b.classList.toggle('current',i===s.phase);b.setAttribute('aria-current',i===s.phase?'step':'false')})
      last=s.phase
    }
    gate('av',s.av);gate('sl',s.sl)
    const ms=Math.floor(t)
    $('ms').textContent=String(ms)
    $('elapsed').textContent=ms+' ms'
    plot.setAttribute('aria-valuenow',ms)
    plot.setAttribute('aria-valuetext',ms+' 毫秒，'+phases[s.phase][1])
    g.clearRect(0,0,w,h)
    g.drawImage(base,0,0,w,h)
    const u=x(t),v=y(t)
    g.fillStyle='#66dece08';g.fillRect(1,4,u,h-7)
    g.strokeStyle='#a6ffe9ba';g.lineWidth=1.2
    g.beginPath();g.moveTo(u,2);g.lineTo(u,h-2);g.stroke()
    g.shadowColor='#48e6c7';g.shadowBlur=8
    g.beginPath();g.arc(u,v,4.25,0,Math.PI*2);g.fillStyle='#edfffa';g.fill()
    g.lineWidth=2;g.strokeStyle='#42cdb3';g.stroke();g.shadowBlur=0
  }
  function scrub(e){
    const rect=plot.getBoundingClientRect()
    seek(Math.max(0,Math.min(800,Math.round((e.clientX-rect.left-2)*800/(w-4)))))
  }
  plot.onpointerdown=e=>{if(e.button===0){plot.setPointerCapture(e.pointerId);scrub(e)}}
  plot.onpointermove=e=>{if(plot.hasPointerCapture(e.pointerId))scrub(e)}
  plot.onpointerup=e=>{if(plot.hasPointerCapture(e.pointerId))scrub(e)}
  return draw
}
