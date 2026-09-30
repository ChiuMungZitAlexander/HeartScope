import type { Scene } from './comparison.ts'
import type { ComparisonClock } from './conduction.ts'
import { cardiacOutput, chamberTrace, hemodynamics, type Chamber } from './hemodynamics.ts'
import { perfusionTrace, type Artery } from './perfusion.ts'
import type { Rhythm } from './rhythm.ts'

export const chambers = { lv: '左室', rv: '右室', la: '左房', ra: '右房' } as const

export function ventricle(chamber: Chamber) {
  return chamber === 'la' || chamber === 'lv' ? 'lv' : 'rv'
}

export function curveReading(clock: Rhythm, chamber: Chamber, time: number) {
  return {
    ...hemodynamics(clock, time)[chamber],
    ...cardiacOutput(clock, time)[ventricle(chamber)],
  }
}

function extent(row: Float64Array) {
  let min = Infinity,
    max = -Infinity
  for (const value of row) {
    if (value < min) min = value
    if (value > max) max = value
  }
  return { min, max }
}

type Subject = Chamber | Artery
function isChamber(subject: Subject): subject is Chamber {
  return subject in chambers
}

function sample(clock: Rhythm, subject: Subject) {
  const data = isChamber(subject) ? chamberTrace(clock, subject) : perfusionTrace(clock, subject)
  const { step, period } = data
  const pressure = 'aorta' in data ? data.aorta : data.pressure
  const quantity = 'flow' in data ? data.flow : data.volume
  return {
    clock,
    trace: { step, period, pressure, quantity },
    pressure: extent(pressure),
    quantity: extent(quantity),
  }
}

// A clock is replaced when parameters change. Keep its sampled data and
// full-period extents across redraws, seeks and successive visible groups.
const cache = new WeakMap<Rhythm, Partial<Record<Subject, ReturnType<typeof sample>>>>()
function seriesFor(clock: Rhythm, subject: Subject, peer: boolean) {
  let rows = cache.get(clock)
  if (!rows) {
    rows = {}
    cache.set(clock, rows)
  }
  const data = (rows[subject] ??= sample(clock, subject))
  return { ...data, peer }
}

export function curveModel(clock: ComparisonClock, scene: Scene, subject: Subject) {
  const series: ReturnType<typeof seriesFor>[] = []
  if (scene !== 'blocked') series.push(seriesFor(clock.baseline, subject, false))
  if (scene !== 'normal') series.push(seriesFor(clock, subject, true))
  // Comparison always uses one physical scale per channel. Round outwards
  // to readable ticks, including the largest beat following a pause.
  const coronary = !isChamber(subject)
  function scale(channel: 'pressure' | 'quantity') {
    // Show the zero baseline on flow and chamber pressure traces.
    const includeZero = coronary ? channel === 'quantity' : channel === 'pressure'
    const low = includeZero ? 0 : Math.min(...series.map((s) => s[channel].min))
    // Hold the flow scale steady as the lumen closes, even in a single
    // affected pane where every sample can become zero.
    const high =
      coronary && channel === 'quantity' && clock.stenosis && scene === 'blocked'
        ? seriesFor(clock.baseline, subject, false).quantity.max
        : Math.max(...series.map((s) => s[channel].max))
    const step = [1, 2, 5, 10, 20, 50].find((v) => (high - low) / v <= 7) ?? 100
    return { min: Math.floor(low / step) * step, max: Math.ceil(high / step) * step }
  }
  return { series, coronary, pressure: scale('pressure'), quantity: scale('quantity') }
}

export function axes(w: number, h: number) {
  const x = w < 500 ? 70 : 89
  const end = w - (w < 500 ? 7 : 12)
  const bottom = h >= 84 ? 16 : 3
  const gap = h >= 180 ? 8 : 4
  // In the narrowest deck give the two physical traces priority.
  const ecg = h >= 158 ? { y: 2, h: Math.min(100, Math.floor(h * 0.19)) } : null
  const y = ecg ? ecg.y + ecg.h + gap : 2
  const height = (h - y - gap - bottom) / 2
  return {
    x,
    w: end - x,
    end,
    ecg,
    pressure: { y, h: height },
    quantity: { y: y + height + gap, h: height },
  }
}
