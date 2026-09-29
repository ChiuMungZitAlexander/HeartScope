// Independent atrial signals and ventricular activations. The schedules are
// illustrative, repeatable in either direction and independent of the control heart.
import {
  atrialVoltages,
  FLUTTER_PEAK,
  FLUTTER_PERIOD,
  NORMAL_END,
  PVC_QRS_MS,
  QRS_START,
  voltages,
} from './leads.ts'
import { gcd, motionMap, rhythm, snapTime, type Rhythm } from './rhythm.ts'
import type { ArrhythmiaKind, SequenceClock, SequenceEvent, SequenceFrame } from './sequence.ts'
import { wrap } from './signal.ts'

// Each row spans six mean RR intervals. Vary the pattern across successive
// screens without introducing random changes when scrubbing or zooming.
const irregular = [
  [114, 72, 134, 88, 121, 71],
  [96, 131, 84, 77, 103, 109],
  [74, 116, 93, 138, 102, 77],
  [108, 99, 81, 127, 73, 112],
  [85, 122, 107, 76, 114, 96],
]
const sinusOffset = 250
const narrow = NORMAL_END - QRS_START

function ventricle(start: number, duration: number, wide: boolean) {
  const width = wide ? PVC_QRS_MS : narrow
  // Compress the ST–T template at faster rates. Leave room for a visible
  // baseline before the next activation even at the shortest RR.
  const recovery = 512 - NORMAL_END
  const scale = Math.min(1, Math.sqrt(duration / 800), (duration - width - 18) / recovery)
  const motion = motionMap(800, duration, Math.min(300, duration * 0.4))
  const offset = (ref: number) =>
    ref <= NORMAL_END ? ((ref - QRS_START) * width) / narrow : width + (ref - NORMAL_END) * scale
  const reference = (age: number) =>
    snapTime(
      age < width
        ? QRS_START + (age * narrow) / width
        : Math.min(512, NORMAL_END + (age - width) / scale),
    )
  return { start, duration, offset, reference, motion }
}

export function arrhythmiaClock(
  baseline: Rhythm,
  kind: ArrhythmiaKind,
  value: number,
): SequenceClock {
  const af = kind === 'af'
  const vt = kind === 'vt'
  const source = rhythm(75)
  const { activation } = source
  const rr = kind === 'afl' ? value * FLUTTER_PERIOD : 60000 / value
  const count = kind === 'afl' ? 5 : 6
  const span = count * rr
  const cycle = af ? span * irregular.length : span
  // For VT the P waves and ventricular complexes realign at their common
  // period, which need not be a whole number of six-beat screens.
  const period = vt ? 60000 / gcd(value, source.bpm) : af ? cycle : rr
  const atrialPeriod = vt ? source.rr : af ? period : FLUTTER_PERIOD
  const first = vt ? 0 : af ? 120 : 240
  const weights = af ? irregular.flat() : Array<number>(count).fill(100)
  let cumulative = 0
  const beats = weights.map((weight) => {
    const start = first + (rr * cumulative) / 100
    cumulative += weight
    return ventricle(start, (rr * weight) / 100, vt)
  })
  const prs = Object.freeze(Array<null>(count).fill(null))

  function current(ms: number) {
    const local = wrap(ms, cycle)
    const i = beats.findLastIndex((b) => b.start <= local + 1e-8)
    const index = i < 0 ? beats.length - 1 : i
    const beat = beats[index]
    const age = snapTime(wrap(local - beat.start, cycle))
    const atrialMs = snapTime(wrap(ms - (vt ? sinusOffset : 0), atrialPeriod))
    return { index, beat, age, atrialMs }
  }

  function frame(ms: number): SequenceFrame {
    const { index, beat, age, atrialMs } = current(ms)
    // Only conducted beats recruit the AV node and His bundle. A preceding
    // T wave may still be visible during the next AV transit.
    const before = snapTime(QRS_START + age - beat.duration)
    const conducting = !vt && before >= activation.nodes.av.start
    return {
      activation,
      index: index % count,
      atrialMs,
      atrialPeriod,
      ventricularMs: conducting ? before : QRS_START + age,
      ventricularRef: beat.reference(age),
      rrMs: beats.at(index - 1)!.duration,
      pr: null,
      dropped: false,
      ventricularEctopic: vt,
    }
  }

  function read(ms: number) {
    const { beat, age, atrialMs } = current(ms)
    const v = voltages(beat.reference(age), kind)
    if (vt && atrialMs >= 104) return v
    const a = vt ? voltages(atrialMs) : atrialVoltages(kind, atrialMs, atrialPeriod)
    return v.map((voltage, i) => voltage + a[i])
  }

  function state(ms: number) {
    const { beat, age, atrialMs } = current(ms)
    const local = beat.motion.toRef(age)
    const s = source.state(QRS_START + local)
    const atrium = vt ? source.state(atrialMs) : undefined
    s.at = atrium?.at ?? 0
    s.A = atrium?.A ?? 0
    s.iflux /= beat.motion.slope(local)
    s.oflux /= beat.motion.slope(local)
    if (s.phase < 2 || s.phase === 6) s.phase = atrium && atrium.phase < 2 ? atrium.phase : 6
    return s
  }

  function events(start: number, end: number) {
    if (!Number.isFinite(start) || !Number.isFinite(end))
      throw new RangeError('Event window must have finite bounds')
    const out: SequenceEvent[] = []
    function add(
      kind: SequenceEvent['kind'],
      onset: number,
      time: number,
      finish: number,
      ectopic = false,
    ) {
      if (time >= start && time < end)
        out.push({ kind, start: onset, time, end: finish, dropped: false, ectopic })
    }
    if (!af) {
      const offset = vt ? sinusOffset : 0
      for (
        let n = Math.floor((start - offset) / atrialPeriod);
        n * atrialPeriod + offset < end;
        n++
      ) {
        const t = n * atrialPeriod + offset
        if (vt) add('p', t, t + 49, t + 104)
        else add('f', t, t + FLUTTER_PEAK, t + FLUTTER_PERIOD)
      }
    }
    for (let n = Math.floor(start / cycle) - 1; n * cycle < end; n++) {
      for (const { start: onset, offset } of beats) {
        const t = n * cycle + onset
        add('qrs', t, t + offset(193), t + offset(NORMAL_END), vt)
        add('t', t + offset(272), t + offset(412), t + offset(512), vt)
      }
    }
    return out.sort((a, b) => a.time - b.time)
  }
  function group(start: number) {
    return events(start, start + span + FLUTTER_PERIOD)
      .filter((e) => e.kind !== 't' && e.start >= start - 1e-6 && e.start < start + span - 1e-6)
      .sort((a, b) => a.start - b.start)
  }
  function jump(ms: number, ref: number, mechanical = false) {
    const { index, beat, age, atrialMs } = current(ms)
    if (ref < QRS_START) {
      if (vt)
        return (
          sinusOffset + ref + Math.round((ms - sinusOffset - ref) / atrialPeriod) * atrialPeriod
        )
      if (kind === 'afl' && ref < activation.nodes.av.start) return ms - atrialMs + FLUTTER_PEAK
    }
    // Prefer the upcoming beat in the lead-in, but keep a visible T peak
    // attached to its own QRS even when it crosses a group boundary.
    const inT = !mechanical && ref === 412 && age >= beat.offset(272) && age < beat.offset(512)
    const next =
      !inT &&
      (wrap(ms, span) < first - 1e-8 ||
        (!vt && age >= beat.duration - (QRS_START - activation.nodes.av.start)))
    const selected = next ? beats[(index + 1) % beats.length] : beat
    const onset = ms - age + (next ? beat.duration : 0)
    if (ref < activation.nodes.av.start) {
      const previous = next ? beat : beats.at(index - 1)!
      return onset - Math.min(65, (previous.duration - previous.offset(512)) / 2)
    }
    if (ref < QRS_START) return onset + ref - QRS_START
    return onset + (mechanical ? selected.motion.fromRef(ref - QRS_START) : selected.offset(ref))
  }
  return {
    ...baseline,
    condition: kind,
    activation,
    baseline,
    start: 0,
    state,
    sequence: { kind, value, period, span, prs, frame, events, group, voltages: read, jump },
    fromRef: (ref) => jump(0, ref),
    mechanicalTime: (ref) => jump(0, ref, true),
  }
}
