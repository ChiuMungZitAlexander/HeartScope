import { comparisonMoment, lesson } from './comparison.ts'
import { presets, type ComparisonClock, type Conduction } from './conduction.ts'
import { $, setText } from './dom.ts'
import { voltages } from './leads.ts'
import type { NodeId, PathId, Transit } from './network.ts'

export const pathNames: Record<PathId, string> = {
  internodal: '窦房结至房室结',
  interatrial: '传向左心房',
  his: '希氏束',
  rightBundle: '右束支',
  rightPurkinje: '右室末梢',
  leftBundle: '左束支主干',
  leftAnterior: '左前分支',
  leftPurkinje: '左室前支末梢',
  leftPosterior: '左后分支',
  posteriorPurkinje: '左室后支末梢',
  septum: '传向室间隔',
  crossing: '跨室间隔传播',
  freeWall: '阻滞侧游离壁',
}

export const nodeNames: Record<NodeId, string> = {
  av: '房室结',
  his: '希氏束远端',
  rightApex: '右室心尖',
  bifurcation: '左束支分叉',
  leftApex: '左室心尖',
  posterior: '左后分支末端',
  septum: '室间隔入口',
  wall: '游离壁入口',
}

// Build this read-only comparison only when the user opens the guide.
export function timingTable(clock: ComparisonClock) {
  const normal = clock.baseline.activation,
    example = clock.activation
  const rows = $('timingRows')
  rows.replaceChildren()
  setText('timingPeer', clock.free ? '实验' : '阻滞')
  const name = clock.free ? '自由实验' : presets[clock.condition].name
  setText('timingCaption', name + ' · ' + clock.bpm + ' 次/分')
  function row(label: string, a: Transit | null, b: Transit | null) {
    if (!a && !b) return
    const tr = document.createElement('tr')
    const th = document.createElement('th')
    th.scope = 'row'
    th.textContent = label
    tr.append(th)
    for (const span of [a, b])
      tr.insertCell().textContent = span ? Math.round(span.start) + '–' + Math.round(span.end) : '—'
    rows.append(tr)
  }
  for (const id of Object.keys(pathNames) as PathId[]) {
    if (id === 'his') row('房室结停留', normal.nodes.av, example.nodes.av)
    row(pathNames[id], normal.paths[id], example.paths[id])
  }
  for (const id of Object.keys(nodeNames) as NodeId[]) {
    const span = example.nodes[id]
    if (id !== 'av' && span && span.end > span.start)
      row(nodeNames[id] + '停留', normal.nodes[id], span)
  }
}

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
