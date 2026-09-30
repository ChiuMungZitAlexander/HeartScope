import { hemodynamics } from './hemodynamics.ts'
import { wrap, type Rhythm } from './rhythm.ts'

// Read-only teaching estimate. Coronary flow is already part of the lumped
// systemic circulation, so it must not be subtracted again from aortic volume.
// Fixed resistances in mmHg·min/mL give about 250 mL/min total at 75 bpm.
export const resistance = { lad: 0.65, lcx: 0.96, rca: 1.2 } as const
export type Artery = keyof typeof resistance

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
const cache = new WeakMap<Rhythm, Period>()
function samples(clock: Rhythm) {
  let data = cache.get(clock)
  if (!data) {
    data = samplePeriod(clock)
    cache.set(clock, data)
  }
  return data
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
    const gradient = p.aorta - p[id]
    const q = flow[id]
    const v = volume[id]
    const partial = (f * step * (q[i] + 0.5 * f * (q[i + 1] - q[i]))) / 60000
    return {
      backPressure: p[id],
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
