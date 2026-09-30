// Closed-loop, lumped-parameter teaching model. See README for the equations,
// parameter assumptions and limits. All clocks are sampled in physical ms.
import { wrap, type Rhythm } from './rhythm.ts'

interface Compartment {
  /** mmHg */
  pressure: number
  /** mL */
  volume: number
}

export type Chamber = 'la' | 'lv' | 'ra' | 'rv'
export type Hemodynamics = Record<Chamber | 'sa' | 'sv' | 'pa' | 'pv', Compartment>

// Left atrium → left ventricle → systemic arteries and veins → right
// atrium → right ventricle → pulmonary arteries and veins → left atrium.
// Only volume above the zero-pressure intercept contributes to pressure.
const unstressed = [10, 10, 700, 2600, 10, 10, 150, 300]
const initial = [40, 100, 130, 540, 40, 100, 80, 180] // stressed mL, 5 L total
const compliance = { sa: 1.5, sv: 90, pa: 5, pv: 18 } // mL/mmHg

function smooth(x: number) {
  return x * x * (3 - 2 * x)
}

const ventricularTiming = { onset: 190, peak: 465, end: 560 } as const

// Ventricular elastance rises during isovolumic contraction, peaks late
// in ejection, then falls during relaxation on that ventricle's own clock.
function activation(t: number) {
  const { onset, peak, end } = ventricularTiming
  if (t < onset || t >= end) return 0
  if (t < 250) return 0.34 * smooth((t - onset) / (250 - onset))
  if (t < peak) return 0.34 + 0.66 * smooth((t - 250) / (peak - 250))
  return smooth((end - t) / (end - peak))
}

function solve(clock: Rhythm) {
  // AF and independent escape rhythms can span multiple visible groups.
  const period = clock.sequence?.period ?? clock.rr
  const count = Math.ceil(period)
  const step = period / count
  const dt = step / 1000
  const drive = new Float64Array(count * 8)
  for (let i = 0; i < count; i++) {
    const s = clock.state(i * step)
    const right = s.rv ?? s
    const j = i * 8
    // Chamber elastance in mmHg/mL.
    drive[j] = 0.18 + 0.3 * s.at
    drive[j + 1] = 0.07 + 2.53 * activation(s.t)
    drive[j + 2] = 0.09 + 0.16 * s.at
    drive[j + 3] = 0.038 + 0.4 * activation(right.t)
    // Scripted opening fractions scale the conductance of each forward valve.
    drive[j + 4] = s.av / 0.007
    drive[j + 5] = s.sl / 0.014
    drive[j + 6] = right.av / 0.005
    drive[j + 7] = right.sl / 0.007
  }

  // Advance all eight compartments simultaneously. Each link transfers
  // exactly the volume its upstream compartment loses.
  const v = initial.slice()
  function advance(volumes?: Float64Array) {
    for (let j = 0; j < drive.length; j += 8) {
      if (volumes) volumes.set(v, j)
      const la = drive[j] * v[0]
      const lv = drive[j + 1] * v[1]
      const sa = v[2] / compliance.sa
      const sv = v[3] / compliance.sv
      const ra = drive[j + 2] * v[4]
      const rv = drive[j + 3] * v[5]
      const pa = v[6] / compliance.pa
      const pv = v[7] / compliance.pv
      const mitral = Math.max(0, la - lv) * drive[j + 4]
      const aortic = Math.max(0, lv - sa) * drive[j + 5]
      const systemic = (sa - sv) / 1.05
      const caval = (sv - ra) / 0.025
      const tricuspid = Math.max(0, ra - rv) * drive[j + 6]
      const pulmonary = Math.max(0, rv - pa) * drive[j + 7]
      const lungs = (pa - pv) / 0.075
      const venous = (pv - la) / 0.02
      v[0] += (venous - mitral) * dt
      v[1] += (mitral - aortic) * dt
      v[2] += (aortic - systemic) * dt
      v[3] += (systemic - caval) * dt
      v[4] += (caval - tricuspid) * dt
      v[5] += (tricuspid - pulmonary) * dt
      v[6] += (pulmonary - lungs) * dt
      v[7] += (lungs - venous) * dt
    }
  }

  // Warm up to a periodic solution before publishing frame zero. Playback
  // never integrates state, so seeking backwards and pausing have no drift.
  for (let pass = 0; pass < 200; pass++) {
    const before = v.slice()
    advance()
    if (!v.every(Number.isFinite)) throw new RangeError('Invalid circulation state')
    if (v.every((value, i) => Math.abs(value - before[i]) < 1e-7)) {
      const volumes = new Float64Array(count * 8)
      advance(volumes)
      return { period, step, drive, volumes }
    }
  }
  throw new RangeError('Circulation did not converge to a periodic solution')
}

const cache = new WeakMap<Rhythm, ReturnType<typeof solve>>()

function circulation(clock: Rhythm) {
  let result = cache.get(clock)
  if (!result) {
    result = solve(clock)
    cache.set(clock, result)
  }
  return result
}

// Match the ECG drawing grid, including its duplicated endpoint. Supply a
// copy so the canvas cache cannot mutate the underlying periodic solution.
export function leftVolumeTrace(clock: Rhythm) {
  const { volumes } = circulation(clock)
  const count = volumes.length / 8
  const trace = new Float64Array(count + 1)
  for (let i = 0; i < count; i++) trace[i] = volumes[i * 8 + 1] + unstressed[1]
  trace[count] = trace[0]
  return trace
}

export function hemodynamics(clock: Rhythm, ms: number): Hemodynamics {
  if (!Number.isFinite(ms)) throw new RangeError('Expected a finite time in ms')
  const { period, step, drive, volumes } = circulation(clock)
  const sample = wrap(ms, period) / step
  const i = Math.floor(sample)
  const next = (i + 1) % (volumes.length / 8)
  const fraction = sample - i
  function interpolate(data: Float64Array, k: number) {
    const a = data[i * 8 + k]
    return a + fraction * (data[next * 8 + k] - a)
  }
  function chamber(k: number, elastance: number) {
    const v = interpolate(volumes, k)
    return { pressure: elastance * v, volume: v + unstressed[k] }
  }
  return {
    la: chamber(0, interpolate(drive, 0)),
    lv: chamber(1, interpolate(drive, 1)),
    sa: chamber(2, 1 / compliance.sa),
    sv: chamber(3, 1 / compliance.sv),
    ra: chamber(4, interpolate(drive, 2)),
    rv: chamber(5, interpolate(drive, 3)),
    pa: chamber(6, 1 / compliance.pa),
    pv: chamber(7, 1 / compliance.pv),
  }
}
