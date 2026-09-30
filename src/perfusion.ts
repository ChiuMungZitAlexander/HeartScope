import { hemodynamics } from './hemodynamics.ts'
import { wrap, type Rhythm } from './rhythm.ts'

// Read-only teaching estimate. Coronary flow is already part of the lumped
// systemic circulation, so it must not be subtracted again from aortic volume.
// Fixed resistances in mmHg·min/mL give about 250 mL/min total at 75 bpm.
export const resistance = { lad: 0.65, lcx: 0.96, rca: 1.2 } as const
export type Artery = keyof typeof resistance
export interface Stenosis {
  readonly artery: Artery
  /** Diameter reduction, from 0 to 100 percent. */
  readonly percent: number
  /** Reference flow, restricted flow and teaching demand in mL/min. */
  readonly referenceMean: number
  readonly mean: number
  readonly demand: number
  /** Fraction of modeled demand not met by mean forward flow, 0 to 1. */
  readonly deficit: number
}

function pressures(clock: Rhythm, ms: number) {
  const { sa, ra, lv, rv } = hemodynamics(clock, ms)
  // Systemic arterial pressure approximates aortic pressure. Model the
  // compressive load on the right-dominant RCA bed with both ventricles.
  const left = ra.pressure + 0.55 * lv.pressure
  const right = ra.pressure + 0.32 * lv.pressure + 0.5 * rv.pressure
  return { aorta: sa.pressure, lad: left, lcx: left, rca: right }
}

function forward(gradient: number, id: Artery) {
  return Math.max(0, gradient) / resistance[id]
}

const arteries = ['lad', 'lcx', 'rca'] as const

// Steady viscous and separation losses, adapted from the area ratios in
// https://pmc.ncbi.nlm.nih.gov/articles/PMC6379830/ (14). With G = R * flow
// in mmHg and a the remaining area fraction, the upstream head is
// G + .002 (a⁻² - 1) G + .000025 (a⁻¹ - 1)² G². The coefficients are
// illustrative. Multiply by a² before solving so full occlusion is finite.
function distal(head: number, percent: number) {
  if (percent === 0 || head <= 0) return head
  const a = (1 - percent / 100) ** 2
  const linear = a * a + 0.002 * (1 - a * a)
  const quadratic = 0.000025 * (1 - a) ** 2
  const scaled = head * a * a
  return (2 * scaled) / (linear + Math.sqrt(linear * linear + 4 * quadratic * scaled))
}

// Integrate the linear segments drawn by the chart. One full period
// may include several visible groups and an independent escape rhythm.
function integrate(flow: Float64Array, step: number) {
  const volume = new Float64Array(flow.length)
  for (let j = 1; j < flow.length; j++)
    volume[j] = volume[j - 1] + ((flow[j - 1] + flow[j]) * 0.5 * step) / 60000
  return volume
}

function samplePeriod(clock: Rhythm) {
  const period = clock.sequence?.period ?? clock.rr
  const n = Math.ceil(period)
  const step = period / n
  const row = () => new Float64Array(n + 1)
  const aorta = row()
  const flow = { lad: row(), lcx: row(), rca: row() }
  for (let i = 0; i < n; i++) {
    const p = pressures(clock, i * step)
    aorta[i] = p.aorta
    for (const id of arteries) flow[id][i] = forward(p.aorta - p[id], id)
  }
  aorta[n] = aorta[0]
  for (const id of arteries) flow[id][n] = flow[id][0]
  const volume = {
    lad: integrate(flow.lad, step),
    lcx: integrate(flow.lcx, step),
    rca: integrate(flow.rca, step),
  }
  return { source: clock, period, step, n, aorta, flow, volume }
}

type Period = ReturnType<typeof samplePeriod>
function restrict(base: Period, id: Artery, percent: number): Period {
  if (percent === 0) return base
  // Only this branch has an additional loss. The aortic and ventricular
  // drivers, and both other branch buffers, still belong to the baseline.
  const q = base.flow[id].map((flow) => distal(flow * resistance[id], percent) / resistance[id])
  return {
    ...base,
    flow: { ...base.flow, [id]: q },
    volume: { ...base.volume, [id]: integrate(q, base.step) },
  }
}

const cache = new WeakMap<Rhythm | Stenosis, Period>()
function samples(clock: Rhythm) {
  const lesion = clock.stenosis
  const key = lesion ?? clock
  let data = cache.get(key)
  if (!data) {
    const base = samplePeriod(clock)
    data = lesion ? restrict(base, lesion.artery, lesion.percent) : base
    cache.set(key, data)
  }
  return data
}

// Single lesion on the current sinus baseline. Rebuild when the rate changes.
// Demand is fixed for each baseline. It is not a clinical ischemia threshold.
export function stenosis(base: Rhythm, artery: Artery, percent: number): Stenosis {
  if (!Number.isFinite(percent) || percent < 0 || percent > 100)
    throw new RangeError('Expected a diameter reduction between 0 and 100 percent')
  if (base.stenosis) throw new RangeError('Expected an unrestricted baseline')
  const reference = samples(base)
  const reduced = restrict(reference, artery, percent)
  const { n, period } = reference
  const referenceMean = (reference.volume[artery][n] * 60000) / period
  const mean = (reduced.volume[artery][n] * 60000) / period
  const demand = 0.8 * referenceMean
  const deficit = Math.max(0, 1 - mean / demand)
  const lesion = Object.freeze({ artery, percent, referenceMean, mean, demand, deficit })
  cache.set(lesion, reduced)
  return lesion
}

// Pressures in mmHg, instantaneous and full-period mean flow in mL/min.
// Transport is the signed integral from t=0 to ms, in mL. It is continuous
// through cycle boundaries and independent of previous playback frames.
export function perfusion(clock: Rhythm, ms: number) {
  const { source, period, step, n, flow, volume } = samples(clock)
  const p = pressures(source, ms)
  const local = wrap(ms, period)
  const cycles = Math.round((ms - local) / period)
  const index = local / step
  const i = Math.floor(index)
  const f = index - i
  function branch(id: Artery) {
    const head = p.aorta - p[id]
    const gradient = clock.stenosis?.artery === id ? distal(head, clock.stenosis.percent) : head
    const q = flow[id]
    const v = volume[id]
    const partial = (f * step * (q[i] + 0.5 * f * (q[i + 1] - q[i]))) / 60000
    return {
      backPressure: p[id],
      pressureDrop: head - gradient,
      gradient,
      flow: forward(gradient, id),
      mean: (v[n] * 60000) / period,
      transport: cycles * v[n] + v[i] + partial,
    }
  }
  return { aorta: p.aorta, lad: branch('lad'), lcx: branch('lcx'), rca: branch('rca') }
}

export function perfusionTrace(clock: Rhythm, id: Artery) {
  const { period, step, aorta, flow } = samples(clock)
  return { period, step, aorta: aorta.slice(), flow: flow[id].slice() }
}
