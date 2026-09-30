// One steady sinus beat. The existing animation and synthesized ECG share a
// 0..800 reference clock. External callers operate in milliseconds at this HR.
import { beat, type BeatState } from './cycle.ts'
import type { Condition } from './conduction.ts'
import type { Stenosis } from './perfusion.ts'
import type { AVSequence } from './sequence.ts'
import { BUNDLE_END, QRS_START } from './leads.ts'
import { activate, referencePaths, type Activation } from './network.ts'

export const wrap = (value: number, period: number) => {
  const m = value % period
  if (Math.abs(m) < 1e-8 || period - Math.abs(m) < 1e-8) return 0
  return m < 0 ? m + period : m
}

// A fractional cycle wrapped across a group boundary can land a few ulps
// before a landmark. Keep the marker on the intended side of the event.
export function snapTime(ms: number, target = Math.round(ms)) {
  return Math.abs(ms - target) < 1e-8 ? target : ms
}

export interface Rhythm {
  readonly sequence?: AVSequence | undefined
  readonly baseline?: Rhythm
  readonly stenosis?: Stenosis
  readonly condition: Condition
  readonly activation: Activation
  readonly bpm: number
  readonly rr: number
  fromRef(ref: number): number
  toRef(ms: number): number
  /** Physical time of a reference phase on the earlier ventricle's motion clock. */
  mechanicalTime(ref: number): number
  state(ms: number): BeatState
}

interface Segment {
  r0: number
  r1: number
  m0: number
  m1: number
  v0: number
  acc: number
}

type Knot = [ref: number, weight: number]

// Compose a rate clock and an optional conduction delay in physical ms.
export function timeMap(end: number, rr: number) {
  // Each interval has a positive, piecewise-linear dt/dref profile. Integrate
  // the profile into a quadratic clock with an analytic inverse. Both ends of
  // each interval have unit slope to avoid jumps in flow and playback velocity.
  const segments: Segment[] = []
  let r0 = 0,
    m0 = 0
  function zone(end: number, change: number, knots: Knot[] = []) {
    const points: Knot[] = [[r0, 0], ...knots, [end, 0]]
    let area = 0
    for (let i = 1; i < points.length; i++) {
      const [a, x] = points[i - 1],
        [b, y] = points[i]
      area += ((b - a) * (x + y)) / 2
    }
    const factor = area === 0 ? 0 : change / area
    for (let i = 1; i < points.length; i++) {
      const [r1, w] = points[i]
      const v0 = 1 + points[i - 1][1] * factor,
        v1 = 1 + w * factor
      if (v0 <= 0 || v1 <= 0 || r1 <= r0) throw new RangeError('Cardiac clock must advance')
      const m1 = m0 + ((r1 - r0) * (v0 + v1)) / 2
      segments.push({ r0, r1, m0, m1, v0, acc: (v1 - v0) / (r1 - r0) })
      r0 = r1
      m0 = m1
    }
  }

  function segmentAt(time: number, end: 'r1' | 'm1') {
    const segment = segments.find((s) => time <= s[end])
    if (!Number.isFinite(time)) throw new TypeError('Time must be on the cardiac clock')
    // Allow for rounding in the sum of the last segment boundary.
    return segment ?? segments[segments.length - 1]
  }

  function fromRef(ref: number) {
    if (ref <= 0) return 0
    if (ref >= end) return rr
    const p = segmentAt(ref, 'r1')
    if (ref === p.r1) return p.m1
    const d = ref - p.r0
    return Math.min(rr, p.m0 + d * (p.v0 + 0.5 * p.acc * d))
  }
  function toRef(ms: number) {
    if (ms <= 0) return 0
    if (ms >= rr) return end
    const p = segmentAt(ms, 'm1')
    const d = ms - p.m0
    // Stable positive root for d = v0*x + acc*x²/2, including acc = 0.
    const ref =
      ms === p.m1 ? p.r1 : p.r0 + (2 * d) / (p.v0 + Math.sqrt(p.v0 * p.v0 + 2 * p.acc * d))
    // A round trip across two clocks can land a few ulps before a phase
    // boundary. Keep exact integer landmarks on the intended side.
    const landmark = Math.round(ref)
    return Math.abs(ref - landmark) < 1e-10 ? landmark : Math.min(end, ref)
  }
  function slope(ref: number) {
    const p = segmentAt(ref, 'r1')
    return p.v0 + p.acc * (ref - p.r0)
  }
  return { zone, fromRef, toRef, slope }
}

export function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a
}

// Adapt motion between real activations. Leave early contraction unchanged,
// then compress or extend the rest of the cycle. Both boundaries have unit
// slope, so resetting the reference clock cannot create a jump in flow.
export function motionMap(rr: number, duration: number, fixed: number) {
  const map = timeMap(rr, duration)
  const pivot = Math.min(fixed, duration * 0.6)
  const ramp = Math.min(20, (duration - pivot) / 4)
  map.zone(pivot, 0)
  map.zone(rr, duration - rr, [
    [pivot + ramp, 1],
    [rr - ramp, 1],
  ])
  return map
}

export function rhythm(bpm = 75): Rhythm {
  const activation = activate(bpm)
  const { rr } = activation
  const delta = rr - 800

  // Illustrative timing, anchored to 75 bpm. Apply the PR trend of Carruthers
  // et al. (PMID 2882775) to AV delay only. Keep ventricular activation (QRS)
  // unchanged. Use the Framingham QT/RR regression slope (PMID 1519533) to
  // shift the late T wave relative to QRS. No measured PR, QT or QTc implied.
  const prShift = activation.qrsStart - QRS_START
  const qtShift = 0.154 * delta
  const relaxationShift = 0.05 * delta
  const fillShift = delta - prShift - qtShift - relaxationShift

  const { zone, fromRef, toRef, slope } = timeMap(800, rr)
  zone(activation.pEnd, 0)
  zone(referencePaths.his.start, prShift, [
    [110, 1],
    [120, 1],
  ])
  // Keep the full reference QRS at every rate before adapting QT.
  zone(BUNDLE_END, 0)
  zone(490, qtShift, [
    [340, 1],
    [450, 1],
  ])
  zone(560, relaxationShift, [
    [510, 1],
    [540, 1],
  ])
  // Most rate-related changes occur in diastole. Allocate extra time at
  // slower rates preferentially to diastasis, after rapid filling. The
  // weighting and relaxation share are animation parameters, not norms.
  const earlyWeight = delta >= 0 ? 0.22 : 0.73
  zone(800, fillShift, [
    [584, earlyWeight],
    [650, earlyWeight],
    [705, 1],
    [785, 1],
  ])

  function state(ms: number) {
    let m = ms % rr
    if (m < 0) m += rr
    if (rr - m < 1e-9 || m < 1e-9) m = 0
    const ref = toRef(m)
    const s = beat(ref)
    if (bpm !== 75 && (s.iflux || s.oflux)) {
      const dt = slope(ref)
      s.iflux /= dt
      s.oflux /= dt
    }
    return s
  }
  return {
    condition: 'normal',
    activation,
    bpm,
    rr,
    toRef,
    fromRef,
    mechanicalTime: fromRef,
    state,
  }
}
