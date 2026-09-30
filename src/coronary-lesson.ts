import { normalClock } from './conduction.ts'
import { $, setText, formatTenth } from './dom.ts'
import { coronaryRefs, ischemiaLeads } from './ischemia.ts'
import { LEADS } from './leads.ts'
import { perfusion, stenosis, type Artery } from './perfusion.ts'
import type { Rhythm } from './rhythm.ts'
import { voltageAt } from './signal.ts'
import { territories } from './territories.ts'

export const initialNarrowing = 80

export function formatDeficit(fraction: number) {
  const percent = fraction * 100
  if (percent > 0 && percent < 0.05) return '<0.1%'
  if (percent >= 99.95 && fraction < 1) return '>99.9%'
  return +percent.toFixed(1) + '%'
}

// The lesion changes perfusion and repolarization, never the baseline clock.
export function stenosisClock(base: Rhythm, artery: Artery, percent = initialNarrowing) {
  return { ...normalClock(base), stenosis: stenosis(base, artery, percent) }
}

export function configureCoronary(clock: Rhythm) {
  if (!clock.stenosis) return
  const { artery, percent, referenceMean, mean, demand, deficit } = clock.stenosis
  const { abbr, name, region, color } = territories[artery]
  const title = name + '狭窄'
  setText('exampleTitle', title)
  $('heartB').setAttribute(
    'aria-label',
    title + ' ' + percent + '% 心脏模型。拖动或按方向键旋转，滚轮缩放，双击复位',
  )
  setText('intervalName', '狭窄')
  setText('intervalUnit', '%')
  setText('intervalValue', String(percent))
  setText('normalMetric', '管径狭窄')
  setText('exampleMetric', '管径狭窄')
  setText('normalMs', '0')
  setText('exampleMs', String(percent))
  const slider = $('interval')
  slider.min = '0'
  slider.max = '100'
  slider.step = '1'
  slider.value = String(percent)
  slider.style.setProperty('--fill', percent + '%')
  slider.title = '管径狭窄百分比，100% 表示完全闭塞'
  slider.setAttribute('aria-label', name + '管径狭窄程度')
  slider.setAttribute('aria-valuetext', percent === 100 ? '100%，完全闭塞' : percent + '%')
  const reset = $('resetInterval')
  reset.disabled = percent === initialNarrowing
  reset.title = '恢复默认管径狭窄 ' + initialNarrowing + '%'
  reset.setAttribute('aria-label', reset.title)

  const panel = $('coronaryLesson')
  panel.style.setProperty('--branch', color)
  panel.style.setProperty('--demand', (100 * demand) / referenceMean + '%')
  setText('supplyBranch', abbr + ' · 供血区')
  setText('release', percent ? '解除狭窄' : '恢复示例')
  setText('supplyTitle', deficit ? '模拟心肌缺血' : '供血满足需求')
  setText('supplyRegion', region)
  setText('referenceMean', referenceMean.toFixed(1))
  setText('restrictedMean', formatTenth(mean))
  $('restrictedBar').style.width = (100 * mean) / referenceMean + '%'
  setText('demand', demand.toFixed(1))
  setText('deficit', formatDeficit(deficit))
  const lead = ischemiaLeads[artery][0]
  function voltage(ref: number) {
    const v = voltageAt(clock, clock.fromRef(ref))[lead]
    return (Math.abs(v) < 0.005 ? 0 : v).toFixed(2).replace('-', '−') + ' mV'
  }
  setText(
    'flowReading',
    formatTenth(perfusion(clock, clock.fromRef(coronaryRefs.filling))[artery].flow) + ' mL/min',
  )
  setText('stLead', LEADS[lead] + ' · ST 段')
  setText('tLead', LEADS[lead] + ' · T 波')
  setText('stReading', voltage(coronaryRefs.st))
  setText('tReading', voltage(coronaryRefs.t))
  setText('supplyNote', deficit ? '斜纹表示模拟缺血，导联仅供示意。' : 'ST 段和 T 波与正常侧相同。')
}
