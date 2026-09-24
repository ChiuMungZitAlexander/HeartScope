// The two cases use exactly the same scale. In a compact 12-lead view draw
// both signals on each axis, in a detail view give each signal its own row.
import {layoutBoxes} from './signal.mjs'
import {QRS_START,NORMAL_END,RBBB_END,R_PRIME} from './leads.mjs'

export const keyLeads = [6,0,11] // V1, I, V6
export const focusLead = index => keyLeads.includes(index) ? index : keyLeads[0]

export function traceBoxes(layout,w,h,selected,scene){
  const both=scene==='compare'
  const stacked=both&&(layout==='single'||layout==='key')
  const rows=stacked?2:1
  const height=h/rows
  const cases=both?[false,true]:[scene==='rbbb']
  const base=layout==='key'?keyLeads.map((lead,col)=>{
    const cw=w/keyLeads.length, x0=col*cw
    const x=x0+(cw<170?25:cw<275?39:55)
    const end=x0+cw-(cw<170?4:10)
    return {lead,col,row:0,x0,x,y:0,end,w:end-x,h:height,mid:height*.535,cw}
  }):layoutBoxes(layout,w,height,selected)
  return cases.flatMap((blocked,i)=>base.map(box=>{
    const y=stacked?i*height:0
    return {...box,blocked,stacked,overlay:both&&!stacked&&blocked,y:box.y+y,mid:box.mid+y}
  }))
}

// The timeline is anchored to QRS onset, independent of playback speed.
export function comparisonMoment(ref){
  if(ref<104)return ['心房激动','两侧的激动都起自窦房结。两组 P 波重合，心房按同样的节律收缩。']
  if(ref<QRS_START)return ['房室传导','激动经房室结传向希氏束。此时还没有到达左右束支。']
  if(ref<212)return ['心室开始激动','正常侧沿左右束支快速下传。阻滞侧右束支的前向传导在红叉处中断，左束支仍在传导。']
  if(ref<NORMAL_END)return ['激动跨过室间隔','正常侧双心室接近同步激动。阻滞侧的激动从左侧经室间隔心肌，较慢地传向右心室。']
  if(ref<RBBB_END)return ['右室延迟激动','正常侧的 QRS 已结束。阻滞侧的右室仍在激动，V1 出现第二个向上的波峰 R′，I 和 V6 留下较宽的 S 波。']
  if(ref<339)return ['右室完成激动','两侧 QRS 均已结束，心室仍在射血。阻滞示例中，V1 的 ST 段略低于基线。']
  if(ref<512)return ['心室复极','观察 V1 和 V2。本例中，阻滞侧的 T 波与末段 R′ 方向相反。这是一种继发性复极改变。']
  if(ref<560)return ['心室舒张','心室逐渐放松。这里单独演示了右室的机械延迟，可在图层中查看各瓣膜状态。']
  return ['心室充盈','左右心室都能充盈。右束支阻滞改变右室激动的路径和时间，右室仍会收缩和泵血。']
}

export function qrsTiming(clock,ms){
  const onset=clock.fromRef(QRS_START)
  return {
    elapsed:Math.round(ms-onset),
    normal:Math.round(clock.fromRef(NORMAL_END)-onset),
    blocked:Math.round(clock.fromRef(RBBB_END)-onset),
  }
}

export function feature(lead){
  if(lead===6||lead===7)return ['R′',R_PRIME]
  if(lead===0||lead===11)return ['宽 S',254]
}
