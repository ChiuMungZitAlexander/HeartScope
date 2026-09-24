// One steady sinus beat. The existing animation and synthesized ECG share a
// 0..800 reference clock. External callers operate in milliseconds at this HR.
import { beat, type BeatState } from './cycle.ts'
import { RBBB_END } from './leads.ts'

export interface Rhythm {
  readonly bpm: number
  readonly rr: number
  fromRef(ref: number): number
  toRef(ms: number): number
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

export function rhythm(bpm = 75): Rhythm {
  if (!Number.isInteger(bpm) || bpm < 60 || bpm > 100)
    throw new RangeError('心率需为 60 至 100 之间的整数')
  const rr = 60000 / bpm
  const delta = rr - 800

  // Illustrative timing, anchored to 75 bpm. Apply the PR trend of Carruthers
  // et al. (PMID 2882775) to AV delay only. Keep ventricular activation (QRS)
  // unchanged. Use the Framingham QT/RR regression slope (PMID 1519533) to
  // shift the late T wave relative to QRS. No measured PR, QT or QTc implied.
  const prShift = -0.351 * (bpm - 75)
  const qtShift = 0.154 * delta
  const relaxationShift = 0.05 * delta
  const fillShift = delta - prShift - qtShift - relaxationShift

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
      const m1 = m0 + ((r1 - r0) * (v0 + v1)) / 2
      segments.push({ r0, r1, m0, m1, v0, acc: (v1 - v0) / (r1 - r0) })
      r0 = r1
      m0 = m1
    }
  }
  zone(95, 0)
  zone(150, prShift, [
    [110, 1],
    [135, 1],
  ])
  // Align both QRS onsets. Preserve the extra 55 ms of the RBBB example
  // at every rate by starting QT adaptation after the longer QRS.
  zone(RBBB_END, 0)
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

  // Pin the last boundary exactly despite floating point summation.
  segments[segments.length - 1].m1 = rr

  function segmentAt(time: number, end: 'r1' | 'm1') {
    const segment = segments.find((s) => time <= s[end])
    if (!segment) throw new TypeError('Time must be on the cardiac clock')
    return segment
  }

  function fromRef(ref: number) {
    if (ref <= 0) return 0
    if (ref >= 800) return rr
    if (bpm === 75) return ref
    const p = segmentAt(ref, 'r1')
    if (ref === p.r1) return p.m1
    const d = ref - p.r0
    return Math.min(rr, p.m0 + d * (p.v0 + 0.5 * p.acc * d))
  }
  function toRef(ms: number) {
    if (ms <= 0) return 0
    if (ms >= rr) return 800
    if (bpm === 75) return ms
    const p = segmentAt(ms, 'm1')
    if (ms === p.m1) return p.r1
    const d = ms - p.m0
    // Stable positive root for d = v0*x + acc*x²/2, including acc = 0.
    return Math.min(800, p.r0 + (2 * d) / (p.v0 + Math.sqrt(p.v0 * p.v0 + 2 * p.acc * d)))
  }
  function state(ms: number) {
    let m = ms % rr
    if (m < 0) m += rr
    if (rr - m < 1e-9 || m < 1e-9) m = 0
    const ref = toRef(m)
    const s = beat(ref)
    if (bpm !== 75 && (s.iflux || s.oflux)) {
      const p = segmentAt(ref, 'r1')
      const dt = p.v0 + p.acc * (ref - p.r0)
      s.iflux /= dt
      s.oflux /= dt
    }
    return s
  }
  return { bpm, rr, toRef, fromRef, state }
}
