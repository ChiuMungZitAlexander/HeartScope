// Regular sinus rate examples. Each sinus P conducts to one narrow QRS.
// https://www.ncbi.nlm.nih.gov/books/NBK549803/
import { voltages } from './leads.ts'
import { rhythm, snapTime, timeMap, type Rhythm } from './rhythm.ts'
import type { SequenceClock, SequenceEvent, SequenceFrame } from './sequence.ts'
import { wrap } from './signal.ts'

// Use the nearest calibrated beat without extrapolating its PR/QT regressions.
// In the fast example, share the shorter time after the QRS between recovery
// and filling. In the slow example, spend the extra time in late filling.
function sinusRhythm(bpm: number): Rhythm {
  const source = rhythm(bpm > 100 ? 100 : 60)
  const rr = 60000 / bpm
  const activation = Object.freeze({ ...source.activation, rr })
  const map = timeMap(source.rr, rr)
  const start = rr < source.rr ? activation.qrsEnd : source.fromRef(650)
  map.zone(start, 0)
  map.zone(source.rr, rr - source.rr, [
    [start + 20, 1],
    [source.rr - 20, 1],
  ])
  const fromRef = (ref: number) => map.fromRef(source.fromRef(ref))
  const toRef = (ms: number) => source.toRef(map.toRef(ms))
  function state(ms: number) {
    const t = map.toRef(wrap(ms, rr))
    const s = source.state(t)
    // The source flows are volume derivatives on the source clock.
    const dt = map.slope(t)
    s.iflux /= dt
    s.oflux /= dt
    return s
  }
  return {
    condition: 'normal',
    activation,
    bpm,
    rr,
    fromRef,
    toRef,
    mechanicalTime: fromRef,
    state,
  }
}

export function sinusClock(
  baseline: Rhythm,
  kind: 'tachy' | 'brady',
  value: number,
): SequenceClock {
  const { rr, activation, fromRef, toRef, state } = sinusRhythm(value)
  const pr = activation.qrsStart
  const prs = Object.freeze([pr, pr, pr, pr, pr])
  const span = prs.length * rr
  const beatIndex = (ms: number) => Math.round((ms - wrap(ms, rr)) / rr)

  function frame(ms: number): SequenceFrame {
    const n = beatIndex(ms)
    const local = snapTime(snapTime(wrap(ms, rr)), pr)
    return {
      index: ((n % prs.length) + prs.length) % prs.length,
      pr,
      activation,
      atrialMs: local,
      ventricularMs: local,
      ventricularRef: snapTime(toRef(local)),
      dropped: false,
    }
  }

  const template = [
    { kind: 'p', start: activation.pStart, time: fromRef(49), end: activation.pEnd },
    { kind: 'qrs', start: pr, time: fromRef(193), end: activation.qrsEnd },
    { kind: 't', start: fromRef(272), time: fromRef(412), end: fromRef(512) },
  ] as const
  function events(start: number, end: number) {
    if (!Number.isFinite(start) || !Number.isFinite(end))
      throw new RangeError('Event window must have finite bounds')
    const out: SequenceEvent[] = []
    for (let n = beatIndex(start); n * rr < end; n++) {
      const origin = n * rr
      for (const e of template) {
        const time = origin + e.time
        if (time >= start && time < end)
          out.push({
            kind: e.kind,
            start: origin + e.start,
            time,
            end: origin + e.end,
            dropped: false,
          })
      }
    }
    return out
  }
  function group(start: number) {
    return events(start, start + span + 104).filter(
      (e) => e.kind !== 't' && e.start >= start - 1e-6 && e.start < start + span - 1e-6,
    )
  }
  // Electrical and mechanical landmarks share the same clock in sinus rhythm.
  const jump = (ms: number, ref: number) => beatIndex(ms) * rr + fromRef(ref)
  const read = (ms: number) => voltages(toRef(wrap(ms, rr)))
  return {
    ...baseline,
    condition: kind,
    baseline,
    start: 0,
    sequence: { kind, value, span, period: rr, prs, frame, events, group, voltages: read, jump },
    activation,
    fromRef,
    toRef,
    mechanicalTime: fromRef,
    state,
  }
}
