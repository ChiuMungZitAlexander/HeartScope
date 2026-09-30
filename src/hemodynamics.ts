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

// Signed upstream minus downstream pressure (mmHg), opening fraction,
// forward mL/s, and mL passed since this continuous opening began.
export type ValveState = Record<
  'mitral' | 'aortic' | 'tricuspid' | 'pulmonary',
  { gradient: number; opening: number; flow: number; transport: number }
>

// Resistance in mmHg·s/mL and forward pressure (mmHg) at full opening.
// The pressure-operated orifice is an ideal one-way element. No regurgitation,
// leaflet inertia or elapsed-time gates. These are teaching parameters.
const valves = {
  mitral: { resistance: 0.007, full: 1.8 },
  aortic: { resistance: 0.014, full: 3.5 },
  tricuspid: { resistance: 0.005, full: 1.3 },
  pulmonary: { resistance: 0.007, full: 1.75 },
}

type Orifice = (typeof valves)[keyof ValveState]

function aperture(valve: Orifice, gradient: number) {
  return gradient <= 0 ? 0 : gradient >= valve.full ? 1 : smooth(gradient / valve.full)
}

function forwardFlow(valve: Orifice, gradient: number) {
  return gradient <= 0 ? 0 : (gradient * aperture(valve, gradient)) / valve.resistance
}

// Left atrium → left ventricle → systemic arteries and veins → right
// atrium → right ventricle → pulmonary arteries and veins → left atrium.
// Only volume above the zero-pressure intercept contributes to pressure.
const unstressed = [10, 10, 700, 2600, 10, 10, 150, 300]
const initial = [40, 100, 130, 540, 40, 100, 80, 180] // stressed mL, 5 L total
const compliance = { sa: 1.5, sv: 90, pa: 5, pv: 18 } // mL/mmHg
// Indices in the volume buffer and the four-lane drive/valve buffers.
// Each valve lane carries blood leaving the corresponding chamber.
const chambers = { la: [0, 0], lv: [1, 1], ra: [4, 2], rv: [5, 3] } as const

function smooth(x: number) {
  return x * x * (3 - 2 * x)
}

export const ventricularTiming = { onset: 190, peak: 465, end: 560 } as const

// Ventricular elastance rises during isovolumic contraction, peaks late
// in ejection, then falls during relaxation on that ventricle's own clock.
function activation(t: number) {
  const { onset, peak, end } = ventricularTiming
  if (t < onset || t >= end) return 0
  if (t < 250) return 0.34 * smooth((t - onset) / (250 - onset))
  if (t < peak) return 0.34 + 0.66 * smooth((t - 250) / (peak - 250))
  return smooth((end - t) / (end - peak))
}

// The event API filters by peak time. Map QRS onsets back into the same
// full period so an early peak still has the correct preceding boundary.
function pumpMeasures(clock: Rhythm, volumes: Float64Array, transport: Float64Array) {
  const period = clock.sequence?.period ?? clock.rr
  const count = volumes.length / 8
  const step = period / count
  const starts = clock.sequence
    ? clock.sequence
        .events(0, period)
        .filter((e) => e.kind === 'qrs')
        .map((e) => wrap(e.start, period))
        .sort((a, b) => a - b)
    : [clock.activation.qrsStart]
  const indices = starts.map((t) => Math.ceil(t / step))

  // The next filling phase may already exceed this beat's EDV after an
  // ectopic beat. Read the volumes bracketing actual forward ejection.
  function ejection(first: number, end: number, side: 'lv' | 'rv') {
    const [v, outlet] = chambers[side]
    const volume = (i: number) => volumes[(i % count) * 8 + v] + unstressed[v]
    let edv = volume(first),
      esv = edv,
      strokeVolume = 0
    for (let i = first; i < end; i++) {
      const passed = transport[(i % count) * 4 + outlet]
      if (!passed) continue
      if (strokeVolume === 0) edv = volume(i)
      strokeVolume += passed
      esv = volume(i + 1)
    }
    return { edv, esv, strokeVolume }
  }
  const beats = starts.map((start, i) => {
    const first = indices[i],
      end = indices[i + 1] ?? indices[0] + count
    return { start, lv: ejection(first, end, 'lv'), rv: ejection(first, end, 'rv') }
  })
  // Total mL per period in ms, converted to L/min including all pauses.
  const average = (side: 'lv' | 'rv') =>
    (beats.reduce((sum, b) => sum + b[side].strokeVolume, 0) * 60) / period
  return { beats, lv: average('lv'), rv: average('rv') }
}

function solve(clock: Rhythm) {
  // AF and independent escape rhythms can span multiple visible groups.
  const period = clock.sequence?.period ?? clock.rr
  const count = Math.ceil(period)
  const step = period / count
  const dt = step / 1000
  const drive = new Float64Array(count * 4)
  for (let i = 0; i < count; i++) {
    const s = clock.state(i * step)
    const right = s.rv ?? s
    const j = i * 4
    // Chamber elastance in mmHg/mL.
    drive[j] = 0.18 + 0.3 * s.at
    drive[j + 1] = 0.07 + 2.53 * activation(s.t)
    drive[j + 2] = 0.09 + 0.16 * s.at
    drive[j + 3] = 0.038 + 0.4 * activation(right.t)
  }

  // Advance all eight compartments simultaneously. Each link transfers
  // exactly the volume its upstream compartment loses. The valve law here
  // also determines the displayed opening and instantaneous flow.
  const v = initial.slice()
  function advance(trace?: { volumes: Float64Array; transport: Float64Array }) {
    for (let j = 0; j < drive.length; j += 4) {
      const la = drive[j] * v[0]
      const lv = drive[j + 1] * v[1]
      const sa = v[2] / compliance.sa
      const sv = v[3] / compliance.sv
      const ra = drive[j + 2] * v[4]
      const rv = drive[j + 3] * v[5]
      const pa = v[6] / compliance.pa
      const pv = v[7] / compliance.pv
      const mitral = forwardFlow(valves.mitral, la - lv)
      const aortic = forwardFlow(valves.aortic, lv - sa)
      const systemic = (sa - sv) / 1.05
      const caval = (sv - ra) / 0.025
      const tricuspid = forwardFlow(valves.tricuspid, ra - rv)
      const pulmonary = forwardFlow(valves.pulmonary, rv - pa)
      const lungs = (pa - pv) / 0.075
      const venous = (pv - la) / 0.02
      if (trace) {
        trace.volumes.set(v, j * 2)
        trace.transport[j] = mitral * dt
        trace.transport[j + 1] = aortic * dt
        trace.transport[j + 2] = tricuspid * dt
        trace.transport[j + 3] = pulmonary * dt
      }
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
      const transport = new Float64Array(count * 4)
      advance({ volumes, transport })
      const output = pumpMeasures(clock, volumes, transport)
      // Convert step volumes into mL since each valve opened. At the
      // period seam an inlet can already be partway through filling.
      for (let k = 0; k < 4; k++) {
        let passed = 0
        for (let j = transport.length - 4 + k; j >= 0 && transport[j] > 0; j -= 4)
          passed += transport[j]
        for (let j = k; j < transport.length; j += 4) {
          passed = transport[j] > 0 ? passed + transport[j] : 0
          transport[j] = passed
        }
      }
      return { period, step, drive, volumes, transport, output }
    }
  }
  throw new RangeError('Circulation did not converge to a periodic solution')
}

const cache = new WeakMap<Rhythm, ReturnType<typeof solve>>()

function circulation(clock: Rhythm) {
  // The coronary lesson has no feedback into systemic pressures or volumes.
  // Reuse its settled beat when the user drags the diameter slider.
  if (clock.stenosis && clock.baseline) clock = clock.baseline
  let result = cache.get(clock)
  if (!result) {
    result = solve(clock)
    cache.set(clock, result)
  }
  return result
}

// The complete ventricular beat containing ms, bounded by successive QRS
// onsets on the absolute timeline. Volumes in mL, average output in L/min.
export function cardiacOutput(clock: Rhythm, ms: number) {
  if (!Number.isFinite(ms)) throw new RangeError('Expected a finite time in ms')
  const { output, period } = circulation(clock)
  const { beats } = output
  const cycle = Math.round((ms - wrap(ms, period)) / period)
  const origin = cycle * period
  // A sequence computes events on its own rhythm clock. At a fractional
  // onset it may differ by a few ulps from the repeated solution above.
  const i = beats.findLastIndex((beat) => origin + beat.start <= ms + 1e-8)
  // Before the first onset, the previous period's last beat is still active.
  const beat = beats.at(i)!
  const start = Math.min(ms, (i < 0 ? cycle - 1 : cycle) * period + beat.start)
  const end =
    i + 1 < beats.length ? origin + beats[i + 1].start : (cycle + 1) * period + beats[0].start
  return {
    start,
    end,
    lv: { ...beat.lv, cardiacOutput: output.lv },
    rv: { ...beat.rv, cardiacOutput: output.rv },
  }
}

export function chamberTrace(clock: Rhythm, chamber: Chamber) {
  const { volumes, drive, period, step } = circulation(clock)
  const [v, e] = chambers[chamber]
  const count = volumes.length / 8
  const volume = new Float64Array(count + 1)
  const pressure = new Float64Array(count + 1)
  for (let i = 0; i < count; i++) {
    const stressed = volumes[8 * i + v]
    volume[i] = stressed + unstressed[v]
    pressure[i] = stressed * drive[4 * i + e]
  }
  volume[count] = volume[0]
  pressure[count] = pressure[0]
  return { pressure, volume, period, step }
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
  function interpolate(data: Float64Array, stride: number, k: number) {
    const a = data[i * stride + k]
    return a + fraction * (data[next * stride + k] - a)
  }
  function chamber(k: number, elastance: number) {
    const v = interpolate(volumes, 8, k)
    return { pressure: elastance * v, volume: v + unstressed[k] }
  }
  return {
    la: chamber(0, interpolate(drive, 4, 0)),
    lv: chamber(1, interpolate(drive, 4, 1)),
    sa: chamber(2, 1 / compliance.sa),
    sv: chamber(3, 1 / compliance.sv),
    ra: chamber(4, interpolate(drive, 4, 2)),
    rv: chamber(5, interpolate(drive, 4, 3)),
    pa: chamber(6, 1 / compliance.pa),
    pv: chamber(7, 1 / compliance.pv),
  }
}

export function valveState(clock: Rhythm, ms: number): ValveState {
  const { la, lv, sa, ra, rv, pa } = hemodynamics(clock, ms)
  const { transport, period, step } = circulation(clock)
  const sample = wrap(ms, period) / step
  const i = Math.floor(sample) * 4
  const previous = (i + transport.length - 4) % transport.length
  const fraction = sample - Math.floor(sample)
  function gate(k: number, valve: Orifice, gradient: number) {
    const opening = aperture(valve, gradient)
    const flow = forwardFlow(valve, gradient)
    const start = transport[previous + k]
    const amount = start + fraction * Math.max(0, transport[i + k] - start)
    return { gradient, opening, flow, transport: flow > 0 ? amount : 0 }
  }
  return {
    mitral: gate(0, valves.mitral, la.pressure - lv.pressure),
    aortic: gate(1, valves.aortic, lv.pressure - sa.pressure),
    tricuspid: gate(2, valves.tricuspid, ra.pressure - rv.pressure),
    pulmonary: gate(3, valves.pulmonary, rv.pressure - pa.pressure),
  }
}
