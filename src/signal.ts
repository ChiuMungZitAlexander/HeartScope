// A single source for chart samples, numerical readouts and timing.
import { LEADS, NORMAL_END, QRS_START, voltages } from './leads.ts'
import type { Rhythm } from './rhythm.ts'
import type { AVSequence, SequenceEvent } from './sequence.ts'

export type Signals = ReturnType<typeof signals>
export type GridLayout = 'grid' | 'list' | 'single'
export type LeadBox = ReturnType<typeof layoutBoxes>[number]

export const order = [0, 3, 6, 9, 1, 4, 7, 10, 2, 5, 8, 11]
export const wrap = (value: number, period: number) => {
  const m = value % period
  if (Math.abs(m) < 1e-8 || period - Math.abs(m) < 1e-8) return 0
  return m < 0 ? m + period : m
}
export function signals(clock: Rhythm) {
  const { sequence } = clock
  // Atrial cycle, visible group and repeat period can all be different.
  // Normal and abnormal traces therefore have independent cache clocks.
  const rr = sequence?.period ?? clock.rr
  const count = Math.ceil(rr)
  const step = rr / count
  const voltageAt = (ms: number) =>
    sequence ? sequence.voltages(ms) : voltages(clock.toRef(ms), clock.condition)
  const channels = Array.from({ length: 13 }, () => new Float64Array(count + 1))
  // Complete AV dissociation may take a minute to repeat. Populate only the
  // visible pages when the rate changes, including a wrap across period zero.
  const pageSize = 512
  const ready = new Uint8Array(Math.ceil(count / pageSize))
  let remaining = ready.length
  function cache(start = 0, span = rr) {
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
        const v = voltageAt(ms)
        for (let j = 0; j < LEADS.length; j++) channels[j][i] = v[j]
        channels[12][i] = clock.state(ms).V
      }
      if (page === 0) for (const row of channels) row[count] = row[0]
      ready[page] = 1
      remaining--
    }
    return channels
  }
  // Evaluate cursor values at exactly the requested instant. The drawing cache
  // has a finite spacing, so interpolating around a narrow R peak biases its height.
  let instant = NaN,
    vector: number[]
  function read(lead: number, time: number) {
    if (lead === 12) return clock.state(wrap(time, rr)).V
    if (instant !== time) {
      instant = time
      vector = voltageAt(wrap(time, rr))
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

// P and QRS occupy separate label rows, even when their peaks coincide.
// Reserve space for nonconducted P waves before filling in ordinary beats.
export function sequenceLabels(
  events: readonly SequenceEvent[],
  start: number,
  span: number,
  width: number,
  pp: number,
) {
  const labels: { x: number; width: number; text: string; qrs: boolean; dropped: boolean }[] = []
  const compact = (pp * width) / span < 54
  for (const priority of [true, false]) {
    for (const { time, kind, dropped } of events) {
      if (dropped !== priority || kind === 't' || time < start || time >= start + span) continue
      const qrs = kind === 'qrs'
      const text = qrs ? 'QRS' : !dropped ? 'P' : compact ? 'P×' : 'P 未下传'
      const size = qrs ? 25 : !dropped ? 9 : compact ? 17 : 46
      if (size > width) continue
      const x = Math.max(size / 2, Math.min(width - size / 2, ((time - start) * width) / span))
      if (labels.some((l) => l.qrs === qrs && Math.abs(l.x - x) < (size + l.width) / 2 + 2))
        continue
      labels.push({ x, width: size, text, qrs, dropped })
    }
  }
  return labels
}

export function sequenceActivity(sequence: AVSequence, time: number) {
  const { atrialMs, ventricularRef: ref, dropped, pr } = sequence.frame(time)
  const independent = sequence.kind === 'complete'
  const p = atrialMs < 104
  const qrs = ref >= QRS_START && ref < NORMAL_END
  const t = ref >= 272 && ref < 512
  const atrium = p ? (dropped ? 'P 波未下传' : 'P 波') : ''
  const ventricle = qrs ? (independent ? '逸搏 QRS' : 'QRS') : t ? 'T 波' : ''
  const cue =
    atrium && ventricle
      ? atrium + ' · ' + ventricle
      : atrium ||
        ventricle ||
        (dropped
          ? '本拍未下传'
          : independent
            ? '房室分离'
            : pr !== null && atrialMs < pr
              ? '房室传导'
              : ref < 272
                ? 'ST 段'
                : '等待下一拍')
  return { p, qrs, t, feature: independent ? qrs : dropped && p, cue }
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
