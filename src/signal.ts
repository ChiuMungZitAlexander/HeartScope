// A single source for chart samples, numerical readouts and timing.
import { LEADS, voltages } from './leads.ts'
import type { Rhythm } from './rhythm.ts'

export type Signals = ReturnType<typeof signals>
export type GridLayout = 'grid' | 'list' | 'single'
export type LeadBox = ReturnType<typeof layoutBoxes>[number]

export const order = [0, 3, 6, 9, 1, 4, 7, 10, 2, 5, 8, 11]
export const wrap = (value: number, period: number) => {
  const m = value % period
  if (Math.abs(m) < 1e-8 || period - Math.abs(m) < 1e-8) return 0
  return m < 0 ? m + period : m
}
export function signals(clock: Rhythm, blocked = false) {
  const { rr, toRef } = clock
  const count = Math.ceil(rr)
  const channels = Array.from({ length: 13 }, () => new Float64Array(count + 1))
  for (let i = 0; i < count; i++) {
    const m = (i * rr) / count,
      v = voltages(toRef(m), blocked)
    for (let j = 0; j < LEADS.length; j++) channels[j][i] = v[j]
    channels[12][i] = clock.state(m).V
  }
  for (const row of channels) row[count] = row[0]
  // Evaluate cursor values at exactly the requested instant. The drawing cache
  // has a finite spacing, so interpolating around a narrow R peak biases its height.
  let instant = NaN,
    vector: number[]
  function read(lead: number, time: number) {
    if (lead === 12) return clock.state(wrap(time, rr)).V
    if (instant !== time) {
      instant = time
      vector = voltages(toRef(wrap(time, rr)), blocked)
    }
    return vector[lead]
  }
  return { read, rr, count, channels }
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
