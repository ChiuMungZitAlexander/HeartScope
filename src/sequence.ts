// Multi-beat teaching sequences. An atrial cycle is not necessarily a
// ventricular cycle. All scheduling is in physical ms, including scrubbing
// backwards across zero. See the MSD Manual, Atrioventricular Block.
import { QRS_START, voltages } from './leads.ts'
import { activate, avDelayForPR, type Activation } from './network.ts'
import { gcd, rhythm, snapTime, timeMap, type Rhythm } from './rhythm.ts'
import { wrap } from './signal.ts'
import { sinusClock } from './sinus.ts'
import { prematureClock } from './premature.ts'
import { arrhythmiaClock } from './arrhythmia.ts'

export const sequences = {
  mobitz1: { name: '二度Ⅰ型房室传导阻滞', interval: '末次 PR', min: 220, max: 300, initial: 260 },
  mobitz2: { name: '二度Ⅱ型房室传导阻滞', interval: 'PR', min: 140, max: 220, initial: 180 },
  complete: { name: '三度房室传导阻滞', interval: '逸搏', min: 40, max: 50, initial: 45 },
  tachy: { name: '窦性心动过速', interval: '心率', min: 101, max: 150, initial: 120 },
  brady: { name: '窦性心动过缓', interval: '心率', min: 40, max: 59, initial: 48 },
  pac: { name: '房性早搏', interval: '联律间期', min: 60, max: 85, initial: 70 },
  pvc: { name: '室性早搏', interval: '联律间期', min: 60, max: 72, initial: 65 },
  af: { name: '心房颤动', interval: '平均室率', min: 80, max: 140, initial: 110 },
  afl: { name: '心房扑动', interval: '下传比', min: 2, max: 4, initial: 2 },
  vt: { name: '室性心动过速', interval: '室率', min: 120, max: 200, initial: 160 },
} as const
export type SequenceKind = keyof typeof sequences
export const isSinusRate = (kind: string): kind is 'tachy' | 'brady' =>
  kind === 'tachy' || kind === 'brady'
export const isPremature = (kind: string): kind is 'pac' | 'pvc' => kind === 'pac' || kind === 'pvc'
export type ArrhythmiaKind = 'af' | 'afl' | 'vt'
export const isArrhythmia = (kind: string): kind is ArrhythmiaKind =>
  kind === 'af' || kind === 'afl' || kind === 'vt'

export interface SequenceFrame {
  index: number
  atrialMs: number
  ventricularMs: number
  ventricularRef: number
  activation: Activation
  pr: number | null
  dropped: boolean
  atrialEctopic?: boolean
  ventricularEctopic?: boolean
  atrialPeriod?: number
  /** Interval from the previous QRS to the current one. */
  rrMs?: number
}

export interface SequenceEvent {
  kind: 'p' | 'qrs' | 't' | 'f'
  start: number
  time: number
  end: number
  dropped: boolean
  ectopic?: boolean
}

export interface AVSequence {
  readonly kind: SequenceKind
  readonly value: number
  /** The ECG repeat interval may differ from the display span. */
  readonly period: number
  readonly span: number
  readonly prs: readonly (number | null)[]
  frame(ms: number): SequenceFrame
  events(start: number, end: number): SequenceEvent[]
  /** Atrial and ventricular events in onset order, including peaks beyond the right edge. */
  group(start: number): SequenceEvent[]
  voltages(ms: number): number[]
  jump(ms: number, ref: number, mechanical?: boolean): number
}

export interface SequenceClock extends Rhythm {
  readonly free?: false
  readonly condition: SequenceKind
  readonly baseline: Rhythm
  readonly sequence: AVSequence
  readonly start: 0
}

// Extra time between QRS complexes belongs in filling. Keep contraction
// and ejection intact, integrate a smooth pause, and preserve flow units.
function filling(clock: Rhythm, interval: number) {
  const extra = interval - clock.rr
  const map = timeMap(clock.rr, interval)
  const start = clock.fromRef(640) - clock.activation.qrsStart
  const end = clock.rr - 60
  map.zone(start, 0)
  map.zone(end, extra, [
    [start + 15, 1],
    [end - 15, 1],
  ])
  map.zone(clock.rr, 0)
  return map
}

export function sequenceClock(
  baseline: Rhythm,
  kind: SequenceKind,
  value: number = sequences[kind].initial,
): SequenceClock {
  const { rr, bpm } = baseline
  const { min, max } = sequences[kind]
  if (!Number.isInteger(value) || value < min || value > max)
    throw new RangeError('Rhythm setting outside the teaching range')
  if (isSinusRate(kind)) return sinusClock(baseline, kind, value)
  if (isPremature(kind)) return prematureClock(baseline, kind, value)
  if (isArrhythmia(kind)) return arrhythmiaClock(baseline, kind, value)

  const independent = kind === 'complete'
  // In Type I the increments shrink as the PR lengthens. Type II keeps
  // both conducted PR intervals equal. The final P is not conducted.
  const prs = Object.freeze(
    kind === 'mobitz1'
      ? [160, 160 + Math.round((value - 160) * 0.6), value, null]
      : kind === 'mobitz2'
        ? [value, value, null]
        : [null, null, null, null, null],
  )
  const span = prs.length * rr
  const activations = prs.map((pr) =>
    pr === null ? baseline.activation : activate(bpm, { nodeDelayMs: { av: avDelayForPR(pr) } }),
  )

  // Absolute QRS onsets. A junctional focus runs on its own clock even
  // when a fresh group of five P waves scrolls into view.
  const period = independent ? 60000 / gcd(bpm, value) : span
  const vPeriod = independent ? 60000 / value : span
  const onsets = independent ? [320] : prs.flatMap((pr, i) => (pr === null ? [] : [i * rr + pr]))
  const ventricle = independent ? rhythm(75) : baseline
  const origin = ventricle.activation.qrsStart
  const offset = (ref: number) => ventricle.fromRef(ref) - origin
  const cycles = onsets.map((time, i) => ({
    time,
    motion: filling(ventricle, (onsets[i + 1] ?? onsets[0] + vPeriod) - time),
  }))

  function cycle(ms: number) {
    const within = wrap(ms - onsets[0], vPeriod) + onsets[0]
    const current = cycles.findLast((c) => c.time <= within + 1e-8) ?? cycles[0]
    const age = Math.max(0, within - current.time)
    return { age, motion: current.motion }
  }
  const atrialIndex = (ms: number) => Math.round((ms - wrap(ms, rr)) / rr)
  const slot = (n: number) => ((n % prs.length) + prs.length) % prs.length
  const ventricularRef = (age: number) => ventricle.toRef(Math.min(ventricle.rr, origin + age))

  function frame(ms: number): SequenceFrame {
    const index = slot(atrialIndex(ms))
    const pr = prs[index]
    const atrialMs = snapTime(wrap(ms, rr))
    const activation = activations[index]
    return {
      index,
      pr,
      activation,
      atrialMs,
      dropped: !independent && pr === null,
      ventricularMs: independent
        ? snapTime(wrap(ms - onsets[0] + activation.qrsStart, vPeriod), activation.paths.his.start)
        : atrialMs,
      ventricularRef: ventricularRef(cycle(ms).age),
    }
  }

  function state(ms: number) {
    const { age, motion } = cycle(ms)
    const local = motion.toRef(age)
    const s = ventricle.state(origin + local)
    const atrium = baseline.state(ms)
    s.A = atrium.A
    s.at = atrium.at
    s.iflux /= motion.slope(local)
    s.oflux /= motion.slope(local)
    if (s.phase < 2 || s.phase === 6) s.phase = atrium.phase < 2 ? atrium.phase : 6
    return s
  }

  function read(ms: number) {
    const p = wrap(ms, rr)
    const ref = ventricularRef(cycle(ms).age)
    // A P wave can coincide with a QRS or a T wave in complete block.
    const ventricular = voltages(ref)
    if (p >= 104) return ventricular
    const atrial = voltages(p)
    return ventricular.map((v, i) => v + atrial[i])
  }

  function events(start: number, end: number) {
    if (!Number.isFinite(start) || !Number.isFinite(end))
      throw new RangeError('Event window must have finite bounds')
    const result: SequenceEvent[] = []
    function add(kind: SequenceEvent['kind'], a: number, time: number, b: number, dropped = false) {
      if (time >= start && time < end) result.push({ kind, start: a, time, end: b, dropped })
    }
    for (let n = atrialIndex(start); n * rr < end; n++) {
      const p = n * rr
      add('p', p, p + 49, p + 104, !independent && prs[slot(n)] === null)
    }
    for (let n = Math.floor(start / vPeriod) - 1; n * vPeriod < end; n++) {
      for (const onset of onsets) {
        const q = n * vPeriod + onset
        add('qrs', q, q + offset(193), q + offset(245))
        add('t', q + offset(272), q + offset(412), q + offset(512))
      }
    }
    return result.sort((a, b) => a.time - b.time)
  }

  function jump(ms: number, ref: number, mechanical = false) {
    const n = atrialIndex(ms)
    if (ref < QRS_START) return n * rr + baseline.fromRef(ref)
    // In a dropped cycle, navigate to the next real ventricular event.
    // An escape complex is chosen by proximity, never by a fabricated PR.
    const q = independent
      ? onsets[0] + Math.round((ms - onsets[0] - offset(ref)) / vPeriod) * vPeriod
      : n * rr + (prs[slot(n)] ?? rr + onsets[0])
    return q + (mechanical ? cycle(q).motion.fromRef(offset(ref)) : offset(ref))
  }

  function group(start: number) {
    return events(start, start + span + 104)
      .filter((e) => e.kind !== 't' && e.start >= start - 1e-6 && e.start < start + span - 1e-6)
      .sort((a, b) => a.start - b.start)
  }

  const sequence = { kind, value, period, span, prs, frame, events, group, voltages: read, jump }
  return {
    ...baseline,
    condition: kind,
    baseline,
    sequence,
    start: 0,
    state,
    fromRef: (ref) => jump(0, ref),
    mechanicalTime: (ref) => jump(0, ref, true),
  }
}
