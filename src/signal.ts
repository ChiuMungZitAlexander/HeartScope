// A single source for chart samples, numerical readouts and timing.
import { FLUTTER_PEAK, LEADS, NORMAL_END, QRS_START, voltages } from './leads.ts'
import { ischemicVoltages } from './ischemia.ts'
import { wrap, type Rhythm } from './rhythm.ts'
import { hemodynamics, leftVolumeTrace } from './hemodynamics.ts'
import type { AVSequence, SequenceEvent, SequenceKind } from './sequence.ts'

export type Signals = ReturnType<typeof signals>
export type GridLayout = 'grid' | 'list' | 'single'
export type LeadBox = ReturnType<typeof layoutBoxes>[number]

export const order = [0, 3, 6, 9, 1, 4, 7, 10, 2, 5, 8, 11]
export { wrap }

export function voltageAt(clock: Rhythm, ms: number) {
  const { sequence, stenosis } = clock
  if (sequence) return sequence.voltages(ms)
  const t = clock.toRef(ms)
  return stenosis?.deficit && clock.condition === 'normal'
    ? ischemicVoltages(t, stenosis)
    : voltages(t, clock.condition)
}

export function signals(clock: Rhythm) {
  const { sequence } = clock
  // Atrial cycle, visible group and repeat period can all be different.
  // Normal and abnormal traces therefore have independent cache clocks.
  const rr = sequence?.period ?? clock.rr
  const count = Math.ceil(rr)
  const step = rr / count
  const channels = Array.from({ length: LEADS.length }, () => new Float64Array(count + 1))
  // Complete AV dissociation may take a minute to repeat. Populate only the
  // visible pages when the rate changes, including a wrap across period zero.
  const pageSize = 512
  const ready = new Uint8Array(Math.ceil(count / pageSize))
  let remaining = ready.length
  function cache(start = 0, span = rr, includeVolume = true) {
    const first = Math.floor(wrap(start, rr) / step)
    const stop = first + Math.min(count, Math.ceil(span / step) + 1)
    for (let cursor = first; remaining && cursor < stop;) {
      const sample = cursor % count
      const page = Math.floor(sample / pageSize)
      const end = Math.min(count, (page + 1) * pageSize)
      cursor += end - sample
      if (ready[page]) continue
      for (let i = page * pageSize; i < end; i++) {
        const ms = (i * rr) / count
        const v = voltageAt(clock, ms)
        for (let j = 0; j < LEADS.length; j++) channels[j][i] = v[j]
      }
      if (page === 0) for (const row of channels) row[count] = row[0]
      ready[page] = 1
      remaining--
    }
    // Keep the circulation solver off the ECG-only rendering path.
    if (includeVolume && !channels[12]) channels[12] = leftVolumeTrace(clock)
    return channels
  }
  // Evaluate cursor values at exactly the requested instant. The drawing cache
  // has a finite spacing, so interpolating around a narrow R peak biases its height.
  let instant = NaN,
    vector: number[]
  function read(lead: number, time: number) {
    if (lead === 12) return hemodynamics(clock, time).lv.volume
    if (instant !== time) {
      instant = time
      vector = voltageAt(clock, wrap(time, rr))
    }
    return vector[lead]
  }
  return {
    read,
    rr,
    count,
    step,
    cache,
    get channels() {
      return cache()
    },
  }
}

// A PAC can conduct a normal QRS. During a PVC a separate sinus P may
// fail to conduct. Only the actual ectopic wave gets the highlighted band.
export function sequenceFocus(kind: SequenceKind | undefined, event: SequenceEvent) {
  if (kind === 'pac') return event.kind === 'p' && !!event.ectopic
  if (kind === 'pvc') return event.kind === 'qrs' && !!event.ectopic
  if (kind === 'vt') return event.kind === 'qrs'
  return event.dropped
}

// Atrial and ventricular waves occupy separate rows, even at coincident peaks.
// Reserve space for the teaching feature before filling in ordinary beats.
export function sequenceLabels(
  events: readonly SequenceEvent[],
  start: number,
  span: number,
  width: number,
  pp: number,
  rhythm?: SequenceKind,
) {
  const labels: {
    x: number
    width: number
    text: string
    qrs: boolean
    dropped: boolean
    focus: boolean
  }[] = []
  const compact = (pp * width) / span < 54
  for (const priority of [true, false]) {
    for (const event of events) {
      const { time, kind } = event
      const focus = sequenceFocus(rhythm, event)
      if (focus !== priority || kind === 't' || time < start || time >= start + span) continue
      const qrs = kind === 'qrs'
      const dropped = focus && event.dropped
      let text = qrs ? 'QRS' : kind === 'f' ? 'F' : 'P'
      let size = qrs ? 25 : 9
      if (qrs && rhythm === 'vt') {
        text = compact ? 'QRS' : '宽 QRS'
        size = compact ? 25 : 40
      } else if (dropped) {
        text = compact ? 'P×' : 'P 未下传'
        size = compact ? 17 : 46
      } else if (focus) {
        text = qrs ? '室早' : 'P′'
        size = qrs ? 24 : 14
      }
      if (size > width) continue
      const x = Math.max(size / 2, Math.min(width - size / 2, ((time - start) * width) / span))
      if (labels.some((l) => l.qrs === qrs && Math.abs(l.x - x) < (size + l.width) / 2 + 2))
        continue
      labels.push({ x, width: size, text, qrs, dropped, focus })
    }
  }
  return labels
}

// AF has no P row. Show actual adjacent R-to-R times there, never a
// multiple of RR when a tight layout omits one or more QRS captions.
export function rrIntervals(
  events: readonly SequenceEvent[],
  start: number,
  span: number,
  width: number,
) {
  const intervals: { left: number; right: number; ms: number }[] = []
  let previous: number | undefined
  for (const event of events) {
    if (event.kind !== 'qrs' || event.time < start || event.time >= start + span) continue
    if (previous !== undefined) {
      const left = ((previous - start) * width) / span
      const right = ((event.time - start) * width) / span
      if (right - left >= 42) intervals.push({ left, right, ms: event.time - previous })
    }
    previous = event.time
  }
  return intervals
}

export function sequenceActivity(sequence: AVSequence, time: number) {
  const frame = sequence.frame(time)
  const { atrialMs, ventricularRef: ref, dropped, pr, atrialEctopic, ventricularEctopic } = frame
  const { kind } = sequence
  const qrs = ref >= QRS_START && ref < NORMAL_END
  const t = ref >= 272 && ref < 512
  // Flutter is continuous. The F control picks out its trough, while in
  // fibrillation the same control points between ventricular complexes.
  const f = kind === 'afl' && Math.abs(atrialMs - FLUTTER_PEAK) < 30
  const baseline = kind === 'af' && ref >= 512
  const p =
    kind !== 'af' &&
    kind !== 'afl' &&
    atrialMs >= frame.activation.pStart &&
    atrialMs < frame.activation.pEnd
  const missed = dropped && kind !== 'pvc'
  let feature: boolean
  switch (kind) {
    case 'complete':
      feature = qrs
      break
    case 'tachy':
    case 'brady':
      feature = frame.index === 1 && qrs
      break
    case 'pac':
      feature = !!atrialEctopic && p
      break
    case 'pvc':
      feature = !!ventricularEctopic && qrs
      break
    case 'af':
    case 'vt':
      feature = frame.index === 2 && qrs
      break
    case 'afl':
      feature = frame.index === 0 && qrs
      break
    default:
      feature = missed && p
  }

  let atrium = '',
    ventricle = ''
  if (p) atrium = atrialEctopic ? '房早 P′ 波' : missed ? 'P 波未下传' : 'P 波'
  if (p && kind === 'vt') atrium = '独立 P 波'
  if (f) atrium = 'F 波'
  if (baseline) atrium = 'f 波 · 基线不规则'
  if (qrs) {
    if (kind === 'vt') ventricle = '室速宽 QRS'
    else if (kind === 'complete') ventricle = '逸搏 QRS'
    else if (kind === 'af' && frame.rrMs) ventricle = 'QRS · RR ' + Math.round(frame.rrMs) + ' ms'
    else ventricle = ventricularEctopic ? '室早 QRS' : 'QRS'
  }
  if (t) ventricle = kind === 'pvc' && ventricularEctopic ? '室早 T 波' : 'T 波'
  let cue = atrium && ventricle ? atrium + ' · ' + ventricle : atrium || ventricle
  if (!cue) {
    if (missed) cue = '本拍未下传'
    else if (kind === 'complete' || kind === 'vt') cue = '房室分离'
    else if (kind === 'afl') cue = '连续 F 波'
    else if (pr !== null && atrialMs < pr) cue = '房室传导'
    else if (ref < 272) cue = 'ST 段'
    else cue = ventricularEctopic ? '室早后间歇' : '等待下一拍'
  }
  return { p, f, baseline, qrs, t, feature, cue, frame }
}

export function layoutBoxes(layout: GridLayout, w: number, h: number, selected: number) {
  const cols = layout === 'grid' ? 4 : 1,
    rows = layout === 'grid' ? 3 : layout === 'list' ? 12 : 1
  const leads =
    layout === 'grid' ? order : layout === 'single' ? [selected] : LEADS.map((_, i) => i)
  const cw = w / cols,
    ch = h / rows
  const gutter = cw < 135 ? 24 : cw < 235 ? 32 : 44
  return leads.map((lead, i) => {
    const col = i % cols,
      row = Math.floor(i / cols),
      x0 = col * cw,
      y = row * ch
    const x = x0 + gutter + (layout === 'single' && cw > 450 ? 18 : 0)
    const end = x0 + cw - (cw > 160 ? 9 : 4)
    return { lead, col, row, x0, y, x, end, w: end - x, h: ch, mid: y + ch * 0.535, cw }
  })
}
export function sampleAt(box: Pick<LeadBox, 'x' | 'w'>, x: number, start: number, span: number) {
  const offset = ((x - box.x) * span) / box.w
  return start + Math.max(0, Math.min(span - 0.001, Math.round(offset)))
}
