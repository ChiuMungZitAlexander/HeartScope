import { comparisonMoment, lesson } from './comparison.ts'
import { presets, type Conduction } from './conduction.ts'
import { $, setText } from './dom.ts'
import { voltages } from './leads.ts'

// Draw the shape of each finding from the same template as the ECG.
function preview(clock: Conduction, lead: number, index: number) {
  const [a, b] =
    clock.condition === 'avb'
      ? [
          [0, 110],
          [0, 225],
          [152, 252],
        ][index]
      : index === 2
        ? [303, 520]
        : [155, 308]
  const start = clock.fromRef(a)
  const span = clock.fromRef(b) - start
  const samples = Array.from(
    { length: 85 },
    (_, i) => voltages(clock.toRef(start + (span * i) / 84), clock.condition)[lead],
  )
  const low = Math.min(0, ...samples),
    high = Math.max(0, ...samples)
  return (
    'M' +
    samples
      .map((v, i) => `${i / 2} ${(3 + (16 * (high - v)) / (high - low)).toFixed(1)}`)
      .join(' L')
  )
}

export function lessonPanel(jump: (ms: number, lead?: number) => void) {
  const bars = [...document.querySelectorAll<HTMLButtonElement>('.bars button')]
  const findings = [...document.querySelectorAll<HTMLButtonElement>('.findings button')]
  const buttons = [...bars, ...findings]
  let destinations: { time: number; lead?: number }[] = []
  buttons.forEach((b, i) => {
    b.onclick = () => {
      const { time, lead } = destinations[i]
      jump(time, lead)
    }
  })

  function configure(clock: Conduction) {
    const { condition, interval, start, normalEnd, end } = clock
    const preset = presets[condition],
      av = condition === 'avb'
    const duration = Math.round(end - start),
      normal = Math.round(normalEnd - start)
    const delta = duration - normal
    const { findings: rows } = lesson(clock)
    setText('exampleTitle', preset.name)
    $('heartB').setAttribute(
      'aria-label',
      preset.name + '心脏模型。拖动或按方向键旋转，滚轮缩放，双击复位',
    )
    setText('normalMetric', interval)
    setText('exampleMetric', interval)
    setText('normalMs', String(normal))
    setText('exampleMs', String(duration))
    setText('timeOrigin', av ? '距 P 波起点' : '距 QRS 起点')
    setText('metricTitle', av ? 'PR 间期' : 'QRS 时限')
    setText('difference', '相差 ' + delta + ' ms')
    setText('bandKey', interval + ' 延长 ' + delta + ' ms')
    setText('intervalName', interval)
    setText('intervalValue', String(duration))
    const slider = $('interval')
    slider.min = String(preset.min)
    slider.max = String(preset.max)
    slider.value = String(duration)
    slider.style.setProperty(
      '--fill',
      ((duration - preset.min) / (preset.max - preset.min)) * 100 + '%',
    )
    slider.setAttribute('aria-valuetext', duration + ' 毫秒')
    slider.setAttribute('aria-label', preset.name + (av ? ' PR 间期' : ' QRS 时限'))
    $('resetInterval').disabled = duration === preset.initial
    $('resetInterval').title = '恢复默认 ' + interval + ' ' + preset.initial + ' ms'
    destinations = [
      { time: normalEnd },
      { time: end },
      ...rows.map(([lead, , , time]) => ({ lead, time })),
    ]
    bars.forEach((button, i) => {
      const value = i === 0 ? normal : duration
      button.title = '定位' + (i === 0 ? '正常' : '阻滞') + (av ? ' QRS 起点' : ' QRS 终点')
      button.querySelector('b')!.textContent = value + ' ms'
      button.querySelector('u')!.style.width = (value / duration) * 100 + '%'
    })
    findings.forEach((button, i) => {
      const [lead, label, name] = rows[i]
      button.querySelector('span')!.textContent = label
      button.querySelector('strong')!.textContent = name
      button.querySelector('path')!.setAttribute('d', preview(clock, lead, i))
    })
  }

  function draw(clock: Conduction, ms: number) {
    const [heading, detail] = comparisonMoment(ms, clock)
    const elapsed = Math.round(ms - clock.start)
    const bar = $('barCursor')
    bar.hidden = ms < clock.start || ms > clock.end + 1e-6
    if (!bar.hidden) bar.style.left = (100 * (ms - clock.start)) / (clock.end - clock.start) + '%'
    buttons.forEach((button, i) => {
      const { time, lead } = destinations[i]
      const selected =
        Math.abs(ms - time) < 0.5 && (lead === undefined || Number($('lead').value) === lead)
      button.classList.toggle('selected', selected)
    })
    setText('pointTitle', heading)
    setText('pointBody', detail)
    setText('sinceQRS', (elapsed >= 0 ? '+' : '−') + Math.abs(elapsed) + ' ms')
  }
  return { configure, draw }
}
