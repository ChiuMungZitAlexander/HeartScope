import { sequences, type SequenceClock } from './sequence.ts'
import { wrap } from './signal.ts'
import { comparisonMoment, lesson, incomplete } from './comparison.ts'
import { presets, type ComparisonClock, type GuidedClock } from './conduction.ts'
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
export function timingTable(clock: ComparisonClock, time = 0) {
  const normal = clock.baseline.activation,
    example = clock.activation
  const rows = $('timingRows')
  rows.replaceChildren()
  if (clock.sequence) {
    const seq = clock.sequence
    const escape = clock.condition === 'complete'
    const origin = time - wrap(time, seq.span)
    setText('timingCaption', sequences[clock.condition].name + ' · 心房率 ' + clock.bpm + ' 次/分')
    setText('timingLabel', escape ? '电活动' : 'P 波起点')
    setText('timingNormal', escape ? '起点' : 'PR 间期')
    setText('timingPeer', escape ? '终点' : 'QRS 起点')
    setText(
      'timingNote',
      escape
        ? '本组各波起止时间，单位为 ms。P 波和逸搏各自计时，无固定 PR 间期。'
        : '从本组首个 P 波起算，单位为 ms。横线表示该 P 波未下传。',
    )
    function add(label: string, first: string, last: string) {
      const row = document.createElement('tr')
      const th = document.createElement('th')
      th.scope = 'row'
      th.textContent = label
      row.append(th)
      row.insertCell().textContent = first
      row.insertCell().textContent = last
      rows.append(row)
    }
    if (escape) {
      for (const e of seq.group(origin)) {
        add(
          e.kind === 'p' ? 'P 波' : '逸搏 QRS',
          String(Math.round(e.start - origin)),
          String(Math.round(e.end - origin)),
        )
      }
    } else
      seq.prs.forEach((pr, i) =>
        add(
          String(Math.round(i * clock.rr)),
          pr === null ? '—' : String(pr),
          pr === null ? '未下传' : String(Math.round(i * clock.rr + pr)),
        ),
      )
    return
  }
  setText('timingLabel', '传导过程')
  setText('timingNormal', '正常')
  setText('timingNote', '起止时间从窦房结放电起算，单位为 ms。横线表示该路径未参与传导。')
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
function preview(clock: GuidedClock, lead: number, index: number, time: number) {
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
  // Align the two conducted beats at P onset so changes in PR stay visible.
  const comparePR = clock.sequence && clock.condition !== 'complete'
  const start = comparePR
    ? time - wrap(time, clock.rr) - 10
    : clock.sequence
      ? time - 70
      : clock.fromRef(a)
  const span = comparePR ? 410 : clock.sequence ? 240 : clock.fromRef(b) - start
  const samples = Array.from({ length: 85 }, (_, i) => {
    const ms = start + (span * i) / 84
    return (
      clock.sequence ? clock.sequence.voltages(ms) : voltages(clock.toRef(ms), clock.condition)
    )[lead]
  })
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

  let groupStart = NaN
  function tracks(clock: SequenceClock, ms: number) {
    const seq = clock.sequence
    const local = wrap(ms, seq.span)
    const start = Math.round((ms - local) / seq.span) * seq.span
    $('sequenceCursor').style.left = (100 * local) / seq.span + '%'
    if (start === groupStart) return
    groupStart = start
    const p = $('atrialTrack'),
      q = $('ventricularTrack')
    p.replaceChildren()
    q.replaceChildren()
    for (const e of seq.group(start)) {
      const atrial = e.kind === 'p'
      const b = document.createElement('button')
      const delta = Math.round(e.start - start)
      b.style.left = (100 * (e.start - start)) / seq.span + '%'
      b.classList.toggle('miss', e.dropped)
      const pr = seq.frame(e.time).pr
      b.textContent = e.dropped ? 'P×' : atrial ? 'P' : pr === null ? 'QRS' : String(pr)
      b.title =
        (e.dropped
          ? '未下传的 P 波'
          : atrial
            ? 'P 波'
            : pr === null
              ? '交界性逸搏'
              : 'QRS · PR ' + pr + ' ms') +
        ' · 起点 ' +
        delta +
        ' ms'
      b.setAttribute('aria-label', b.title)
      b.onclick = () => jump(e.start)
      const track = atrial ? p : q
      track.append(b)
    }
  }

  function configure(clock: GuidedClock) {
    const { condition } = clock
    const seq = clock.sequence
    const preset = clock.sequence ? sequences[clock.condition] : presets[clock.condition]
    const duration = clock.sequence ? clock.sequence.value : Math.round(clock.end - clock.start)
    const unit = condition === 'complete' ? 'bpm' : 'ms'
    const { findings: rows } = lesson(clock)
    setText('exampleTitle', preset.name)
    $('heartB').setAttribute(
      'aria-label',
      preset.name + '心脏模型。拖动或按方向键旋转，滚轮缩放，双击复位',
    )
    setText('intervalName', preset.interval)
    setText('intervalUnit', unit)
    setText('intervalValue', String(duration))
    const slider = $('interval')
    slider.step = incomplete(condition) || condition === 'complete' ? '1' : '5'
    slider.min = String(preset.min)
    slider.max = String(preset.max)
    slider.value = String(duration)
    slider.style.setProperty(
      '--fill',
      ((duration - preset.min) / (preset.max - preset.min)) * 100 + '%',
    )
    slider.setAttribute('aria-valuetext', duration + ' ' + unit)
    slider.setAttribute(
      'aria-label',
      preset.name +
        ' ' +
        (condition === 'complete'
          ? '交界性逸搏频率'
          : condition === 'mobitz1'
            ? '漏搏前最后一次 PR 间期'
            : preset.interval === 'PR'
              ? 'PR 间期'
              : 'QRS 时限'),
    )
    $('resetInterval').disabled = duration === preset.initial
    $('resetInterval').title = '恢复默认 ' + preset.interval + ' ' + preset.initial + ' ' + unit
    $('singleBars').hidden = !!seq
    $('sequencePlot').hidden = !seq
    $('replay').title = '以 ' + (seq ? '0.25' : '0.1') + ' 倍速播放，停留在关键时刻'
    groupStart = NaN
    if (clock.sequence) {
      const { prs, value } = clock.sequence
      const escape = clock.condition === 'complete'
      const rate = escape ? value : (clock.bpm * (prs.length - 1)) / prs.length
      setText('normalMetric', '室率')
      setText('exampleMetric', escape ? '室率' : '平均室率')
      setText('normalMs', String(clock.bpm))
      setText('exampleMs', String(Math.round(rate * 10) / 10))
      setText('metricTitle', escape ? '房室分离' : '逐拍 PR · ms')
      setText(
        'difference',
        escape ? '独立逸搏' : prs.length + ' 个 P · ' + (prs.length - 1) + ' 个 QRS',
      )
      destinations = [{ time: 0 }, { time: 0 }]
    } else {
      const { start, normalEnd, end, interval } = clock
      const normal = Math.round(normalEnd - start)
      const av = condition === 'avb'
      setText('normalMetric', interval)
      setText('exampleMetric', interval)
      setText('normalMs', String(normal))
      setText('exampleMs', String(duration))
      setText('timeOrigin', av ? '距 P 波起点' : '距 QRS 起点')
      setText('metricTitle', av ? 'PR 间期' : 'QRS 时限')
      setText('difference', '相差 ' + (duration - normal) + ' ms')
      destinations = [{ time: normalEnd }, { time: end }]
      bars.forEach((button, i) => {
        const value = i === 0 ? normal : duration
        button.title = '定位' + (i === 0 ? '正常' : '阻滞') + (av ? ' QRS 起点' : ' QRS 终点')
        button.querySelector('b')!.textContent = value + ' ms'
        button.querySelector('u')!.style.width = (value / duration) * 100 + '%'
      })
    }
    destinations.push(...rows.map(([lead, , , time]) => ({ lead, time })))
    findings.forEach((button, i) => {
      const [lead, label, name, time] = rows[i]
      button.querySelector('span')!.textContent = label
      button.querySelector('strong')!.textContent = name
      button.querySelector('path')!.setAttribute('d', preview(clock, lead, i, time))
    })
  }
  function draw(clock: GuidedClock, ms: number) {
    const [heading, detail] = comparisonMoment(ms, clock)
    if (clock.sequence) {
      const { index, dropped, pr } = clock.sequence.frame(ms)
      setText('timeOrigin', '第 ' + (index + 1) + ' 个 P 波')
      setText('sinceQRS', dropped ? '未下传' : pr === null ? '房室分离' : 'PR ' + pr + ' ms')
      tracks(clock, ms)
    } else {
      const elapsed = Math.round(ms - clock.start)
      const bar = $('barCursor')
      bar.hidden = ms < clock.start || ms > clock.end + 1e-6
      if (!bar.hidden) bar.style.left = (100 * (ms - clock.start)) / (clock.end - clock.start) + '%'
      setText('sinceQRS', (elapsed >= 0 ? '+' : '−') + Math.abs(elapsed) + ' ms')
    }
    buttons.forEach((button, i) => {
      const { time, lead } = destinations[i]
      button.classList.toggle(
        'selected',
        Math.abs(ms - time) < 0.5 && (lead === undefined || Number($('lead').value) === lead),
      )
    })
    setText('pointTitle', heading)
    setText('pointBody', detail)
  }
  return { configure, draw }
}
