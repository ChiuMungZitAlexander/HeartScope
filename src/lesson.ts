import {
  sequences,
  isPremature,
  isArrhythmia,
  isSinusRate,
  type SequenceClock,
  type SequenceEvent,
  type SequenceKind,
} from './sequence.ts'
import { wrap } from './signal.ts'
import { comparisonMoment, lesson, incomplete } from './comparison.ts'
import { presets, type ComparisonClock, type GuidedClock } from './conduction.ts'
import { $, setText } from './dom.ts'
import { atrialVoltages, PVC_QRS_MS, voltages } from './leads.ts'
import type { NodeId, PathId, Transit } from './network.ts'

function eventName(kind: SequenceKind, e: SequenceEvent) {
  if (e.kind === 'f') return 'F 波'
  if (kind === 'vt') return e.kind === 'p' ? '独立 P 波' : '室速宽 QRS'
  if (kind === 'afl') return '下传 QRS'
  if (kind === 'af') return '窄 QRS'
  if (kind === 'complete') return e.kind === 'p' ? 'P 波' : '逸搏 QRS'
  if (e.kind === 'p') {
    if (e.ectopic) return '房早 P′'
    return e.dropped ? '未下传的 P 波' : '窦性 P 波'
  }
  if (e.ectopic) return kind === 'pac' ? '房早下传 QRS' : '室早 QRS'
  return '窦性 QRS'
}

function marker(clock: SequenceClock, e: SequenceEvent) {
  const { condition, sequence } = clock
  if (e.kind === 'f') return 'F'
  if (isArrhythmia(condition) && e.kind === 'qrs') return String(sequence.frame(e.time).index + 1)
  const avBlock = condition === 'mobitz1' || condition === 'mobitz2'
  if (e.kind === 'p') {
    if (avBlock) return e.dropped ? 'P×' : 'P'
    return e.ectopic ? 'P′' : 'P'
  }
  if (avBlock) return String(sequence.frame(e.time).pr)
  return condition === 'pvc' && e.ectopic ? '室早' : 'QRS'
}

function settingName(condition: GuidedClock['condition']) {
  if (condition === 'afl') return '心房与心室的下传比例'
  if (isArrhythmia(condition)) return sequences[condition].interval
  if (isSinusRate(condition)) return '示例心率'
  if (isPremature(condition)) return '联律间期占基础周期的百分比'
  if (condition === 'complete') return '交界性逸搏频率'
  if (condition === 'mobitz1') return '漏搏前最后一次 PR 间期'
  return condition === 'avb' || condition === 'mobitz2' ? 'PR 间期' : 'QRS 时限'
}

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
  const standalone = !clock.free && clock.condition === 'normal' && !clock.stenosis
  $('timingPeer').hidden = standalone
  if (clock.sequence) {
    const seq = clock.sequence
    const escape = clock.condition === 'complete'
    const origin = time - wrap(time, seq.span)
    const name = sequences[clock.condition].name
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
    if (isArrhythmia(clock.condition)) {
      const af = clock.condition === 'af'
      const flutter = clock.condition === 'afl'
      const rate = flutter ? 300 / seq.value : seq.value
      setText('timingCaption', name + (af ? ' · 平均室率 ' : ' · 室率 ') + rate + ' 次/分')
      setText('timingLabel', '电活动')
      setText('timingNormal', '起点')
      setText('timingPeer', af ? '前一 RR' : '终点')
      const note = af
        ? 'RR 从前一个 R 峰量到当前 R 峰，包括跨组的间隔。'
        : flutter
          ? 'F 波每 200 ms 重复一次，每 ' + seq.value + ' 次心房激动有 1 次下传。'
          : '心房独立激动，P 波可与宽 QRS 重叠。'
      setText('timingNote', '从本组起点计时，单位为 ms。' + note)
      for (const e of seq.group(origin)) {
        const last = af ? seq.frame(e.time).rrMs! : e.end - origin
        add(
          eventName(clock.condition, e),
          String(Math.round(e.start - origin)),
          String(Math.round(last)),
        )
      }
      return
    }
    const sinus = isSinusRate(clock.condition)
    const premature = isPremature(clock.condition)
    const times = escape || premature || sinus
    const rate = sinus ? seq.value : clock.bpm
    setText(
      'timingCaption',
      name +
        ' · ' +
        (sinus ? '示例心率' : premature ? '基础心率' : '心房率') +
        ' ' +
        rate +
        ' 次/分',
    )
    setText('timingLabel', times ? '电活动' : 'P 波起点')
    setText('timingNormal', times ? '起点' : 'PR 间期')
    setText('timingPeer', times ? '终点' : 'QRS 起点')
    const note = sinus
      ? '示例侧每个 P 波均下传，RR 间期为 ' + Math.round(60000 / seq.value) + ' ms。'
      : premature
        ? (clock.condition === 'pac'
            ? '从上一个 P 波起点量到 P′ 起点'
            : '从上一个正常 QRS 起点量到室早 QRS 起点') +
          '，联律间期为 ' +
          Math.round((clock.rr * seq.value) / 100) +
          ' ms。'
        : escape
          ? 'P 波和逸搏各自计时，无固定 PR 间期。'
          : '横线表示该 P 波未下传。'
    setText('timingNote', '从本组首个 P 波起算，单位为 ms。' + note)
    if (times) {
      for (const e of seq.group(origin)) {
        add(
          eventName(clock.condition, e),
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
  setText(
    'timingNote',
    '起止时间从窦房结放电起算，单位为 ms。' +
      (clock.stenosis ? '狭窄示例保留正常传导时序。' : '横线表示该路径未参与传导。'),
  )
  setText('timingPeer', clock.free ? '实验' : clock.stenosis ? '狭窄' : '阻滞')
  const name = clock.free
    ? '自由实验'
    : clock.condition === 'normal'
      ? clock.stenosis
        ? '冠脉狭窄'
        : '正常传导'
      : presets[clock.condition].name
  setText('timingCaption', name + ' · ' + clock.bpm + ' 次/分')
  function row(label: string, a: Transit | null, b: Transit | null) {
    if (!a && !b) return
    const tr = document.createElement('tr')
    const th = document.createElement('th')
    th.scope = 'row'
    th.textContent = label
    tr.append(th)
    for (const span of standalone ? [a] : [a, b])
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
  const comparePR = clock.condition === 'mobitz1' || clock.condition === 'mobitz2'
  let start = comparePR
    ? time - wrap(time, clock.rr) - 10
    : clock.sequence
      ? time - 70
      : clock.fromRef(a)
  let span = comparePR ? 410 : clock.sequence ? 240 : clock.fromRef(b) - start
  if (clock.sequence && clock.condition === 'af' && index !== 0) {
    const rr = clock.sequence.frame(time).rrMs!
    start = time - rr - 60
    span = rr + 120
  }
  if (clock.condition === 'vt' && index === 1) {
    start = 0
    span = time + 120
  }
  const samples = Array.from({ length: 85 }, (_, i) => {
    // Isolate atrial previews so an overlapping QRS can't obscure the shape.
    const fraction = i / 84
    if (clock.sequence && index === 0 && (clock.condition === 'af' || clock.condition === 'afl'))
      return atrialVoltages(clock.condition, fraction * 400, clock.sequence.period)[lead]
    if (clock.condition === 'vt' && index === 2) return voltages(fraction * 104)[lead]
    const ms = start + span * fraction
    return (
      clock.sequence ? clock.sequence.voltages(ms) : voltages(clock.toRef(ms), clock.condition)
    )[lead]
  })
  const low = Math.min(0, ...samples),
    high = Math.max(0, ...samples)
  return (
    'M' +
    samples
      .map((v, i) => `${i / 2} ${(3 + (16 * (high - v)) / (high - low || 1)).toFixed(1)}`)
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

  let groupStart = NaN,
    firstQrs = 0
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
    const events = seq.group(start)
    firstQrs = events.find((e) => e.kind === 'qrs')!.start
    if (clock.condition === 'af') {
      const intervals = events.map((e) => Math.round(seq.frame(e.time).rrMs!))
      setText('difference', Math.min(...intervals) + '–' + Math.max(...intervals) + ' ms')
      // There are no discrete P waves. Trace the continuous V1 atrial component.
      const baseline = document.createElement('button')
      baseline.className = 'fibrillation'
      baseline.title = '在 V1 查看细小 f 波'
      baseline.setAttribute('aria-label', baseline.title)
      baseline.onclick = () => jump(seq.jump(start, 49), 6)
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('viewBox', '0 0 240 20')
      svg.setAttribute('preserveAspectRatio', 'none')
      const line = document.createElementNS(svg.namespaceURI, 'polyline')
      const points = Array.from({ length: 241 }, (_, i) => {
        const v = atrialVoltages('af', start + (i * seq.span) / 240, seq.period)[6]
        return i + ',' + (10 - 140 * v).toFixed(1)
      })
      line.setAttribute('points', points.join(' '))
      svg.append(line)
      baseline.append(svg)
      p.append(baseline)
    }
    for (const e of events) {
      const atrial = e.kind === 'p' || e.kind === 'f'
      const b = document.createElement('button')
      const delta = Math.round(e.start - start)
      b.style.left = (100 * (e.start - start)) / seq.span + '%'
      if (e.kind === 'f') {
        b.className = 'flutter'
        b.style.width = (100 * (e.end - e.start)) / seq.span + '%'
        b.style.left = (100 * (e.time - start)) / seq.span + '%'
      }
      b.classList.toggle('miss', e.dropped && clock.condition !== 'pvc')
      b.classList.toggle('ectopic', !!e.ectopic && (atrial || clock.condition === 'pvc'))
      const label = marker(clock, e)
      b.textContent = label
      const pr = !atrial && (clock.condition === 'mobitz1' || clock.condition === 'mobitz2')
      const title = pr ? 'QRS · PR ' + label + ' ms' : eventName(clock.condition, e)
      b.title = title + ' · 起点 ' + delta + ' ms'
      b.setAttribute('aria-label', b.title)
      b.onclick = () => jump(e.kind === 'f' ? e.time : e.start)
      const track = atrial ? p : q
      track.append(b)
    }
  }

  function configure(clock: GuidedClock) {
    const { condition } = clock
    const seq = clock.sequence
    const preset = clock.sequence ? sequences[clock.condition] : presets[clock.condition]
    const duration = clock.sequence ? clock.sequence.value : Math.round(clock.end - clock.start)
    const sinus = isSinusRate(condition)
    const premature = isPremature(condition)
    const flutter = condition === 'afl'
    const unit = flutter
      ? ''
      : premature
        ? '%'
        : condition === 'complete' || sinus || isArrhythmia(condition)
          ? 'bpm'
          : 'ms'
    const display = (value: number) => String(value) + (flutter ? '∶1' : '')
    const { findings: rows } = lesson(clock)
    setText('exampleTitle', preset.name)
    $('heartB').setAttribute(
      'aria-label',
      preset.name + '心脏模型。拖动或按方向键旋转，滚轮缩放，双击复位',
    )
    setText('intervalName', preset.interval)
    setText('intervalUnit', unit)
    setText('intervalValue', display(duration))
    const slider = $('interval')
    slider.step = incomplete(condition) || unit !== 'ms' ? '1' : '5'
    slider.min = String(preset.min)
    slider.max = String(preset.max)
    slider.value = String(duration)
    slider.style.setProperty(
      '--fill',
      ((duration - preset.min) / (preset.max - preset.min)) * 100 + '%',
    )
    slider.title = flutter
      ? '心房率固定为 300 次/分，选择 2∶1、3∶1 或 4∶1 下传'
      : premature
        ? '联律间期占基础周期的比例。比例越小，早搏越早出现。'
        : preset.interval + '（' + unit + '）'
    slider.setAttribute(
      'aria-valuetext',
      flutter
        ? duration + ' 比 1 下传，室率 ' + 300 / duration + ' 次/分'
        : duration +
            ' ' +
            unit +
            (premature ? '，约 ' + Math.round((duration * clock.rr) / 100) + ' ms' : ''),
    )
    slider.setAttribute('aria-label', preset.name + ' ' + settingName(condition))
    $('resetInterval').disabled = duration === preset.initial
    $('resetInterval').title =
      '恢复默认 ' + preset.interval + ' ' + display(preset.initial) + ' ' + unit
    $('resetInterval').setAttribute('aria-label', $('resetInterval').title)
    $('singleBars').hidden = !!seq
    $('sequencePlot').hidden = !seq
    $('sequencePlot').classList.toggle('arrhythmia', isArrhythmia(condition))
    $('replay').title = '以 ' + (seq ? '0.25' : '0.1') + ' 倍速播放，停留在关键时刻'
    groupStart = NaN
    if (clock.sequence && isArrhythmia(condition)) {
      const { value } = clock.sequence
      const af = condition === 'af'
      setText('normalMetric', '室率')
      setText('exampleMetric', af ? '平均室率' : '室率')
      setText('normalMs', String(clock.bpm))
      setText('exampleMs', String(flutter ? 300 / value : value))
      setText('metricTitle', af ? '本组 RR' : flutter ? '房室下传' : '房室分离')
      setText(
        'difference',
        af ? '' : flutter ? value + ' 个 F · 1 个 QRS' : 'QRS ' + PVC_QRS_MS + ' ms',
      )
      destinations = [{ time: 0 }, { time: 0 }]
    } else if (clock.sequence && (sinus || premature)) {
      const { value } = clock.sequence
      const reference = Math.round(clock.rr)
      const interval = Math.round(sinus ? 60000 / value : (clock.rr * value) / 100)
      setText('normalMetric', sinus ? 'RR' : '基础周期')
      setText('exampleMetric', sinus ? 'RR' : '联律间期')
      setText('normalMs', String(reference))
      setText('exampleMs', String(interval))
      setText('metricTitle', sinus ? 'RR 间期' : '早搏后间期')
      const next = clock.rr * (condition === 'pvc' ? 2 - value / 100 : 1)
      setText(
        'difference',
        sinus
          ? (condition === 'tachy' ? '缩短 ' : '延长 ') +
              Math.round(Math.abs(clock.rr - 60000 / value)) +
              ' ms'
          : Math.round(next) + ' ms',
      )
      destinations = [{ time: 0 }, { time: 0 }]
    } else if (clock.sequence) {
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
    if (clock.sequence && isArrhythmia(clock.condition)) {
      const { index, rrMs } = clock.sequence.frame(ms)
      tracks(clock, ms)
      if (ms < firstQrs - 1e-8) {
        setText('timeOrigin', '距首个 QRS')
        setText('sinceQRS', Math.round(firstQrs - ms) + ' ms')
      } else {
        setText('timeOrigin', '第 ' + (index + 1) + ' 个 QRS')
        setText('sinceQRS', 'RR ' + Math.round(rrMs!) + ' ms')
      }
    } else if (clock.sequence) {
      const { index, dropped, pr, ventricularEctopic, atrialEctopic } = clock.sequence.frame(ms)
      const early = ventricularEctopic || atrialEctopic
      const sinus = isSinusRate(clock.condition)
      setText(
        'timeOrigin',
        early
          ? '第 3 拍'
          : '第 ' + (index + 1) + (sinus || isPremature(clock.condition) ? ' 拍' : ' 个 P 波'),
      )
      setText(
        'sinceQRS',
        sinus
          ? 'RR ' + Math.round(60000 / clock.sequence.value) + ' ms'
          : early
            ? '提前 ' + Math.round(clock.rr * (1 - clock.sequence.value / 100)) + ' ms'
            : dropped
              ? '未下传'
              : pr === null
                ? '房室分离'
                : 'PR ' + Math.round(pr) + ' ms',
      )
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
  const leadAt = (ms: number) =>
    destinations.find((d) => d.time === ms && d.lead !== undefined)?.lead
  return { configure, draw, leadAt }
}
