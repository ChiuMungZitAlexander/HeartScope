import {phases} from '@heart/cycle'
const $=id=>document.getElementById(id)
export function timeline(seek){
  const stops=phases.map(([start,title,_,t])=>{
    const el=document.createElement('button')
    el.textContent=title;el.title=title+' · '+t+' ms'
    el.onclick=()=>seek(t)
    $('stops').appendChild(el)
    return el
  })
  let last=-1
  function gate(id,v){const b=$(id);const open=v>0;b.classList.toggle('open',open);{const text=open?'开放':'关闭';if(b.textContent!==text)b.textContent=text}}
  function draw(s,t){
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
  }
  return draw
}
