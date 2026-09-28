// An isolated ectopic beat between three conducted sinus beats. Event times
// are in physical ms. This teaching pattern repeats, including before t=0.
// https://www.ncbi.nlm.nih.gov/books/NBK549803/
import { NORMAL_END, PVC_QRS_MS, QRS_START, voltages } from './leads.ts'
import { snapTime, timeMap, type Rhythm } from './rhythm.ts'
import type { SequenceClock, SequenceEvent, SequenceFrame } from './sequence.ts'
import { wrap } from './signal.ts'

// Adapt motion between real activations. Leave early contraction unchanged,
// then compress or extend the rest of the cycle. Both boundaries have unit
// slope, so resetting the reference clock cannot create a jump in flow.
function motionMap(rr: number, duration: number, fixed: number) {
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

export function prematureClock(
  baseline: Rhythm,
  kind: 'pac' | 'pvc',
  value: number,
): SequenceClock {
  const { rr, activation, fromRef, toRef } = baseline
  const pr = activation.qrsStart
  const pac = kind === 'pac'
  const coupling = (rr * value) / 100
  // A conducted PAC resets the sinus clock. A PVC leaves it running;
  // the sinus impulse during ventricular refractoriness does not conduct.
  const p = [0, rr, rr + (pac ? coupling : rr), 2 * rr + (pac ? coupling : rr)]
  const q = [pr, rr + pr, rr + pr + coupling, p[3] + pr]
  const span = p[3] + rr
  const prs = Object.freeze([pr, pr, pac ? pr : null, pr])
  const width = NORMAL_END - QRS_START
  const widening = PVC_QRS_MS - width
  const atrialMotion = motionMap(rr, p[2] - p[1], fromRef(308))
  const beats = q.map((start, i) => {
    const ectopic = !pac && i === 2
    const duration = (q[i + 1] ?? span + q[0]) - start
    const motion = motionMap(rr, duration, fromRef(490) - pr)
    // The wider PVC shifts its own repolarization. The surrounding sinus
    // beats keep their electrical shape, even if P′ falls on the last T wave.
    const offset = (ref: number) => {
      const delay = fromRef(ref) - pr
      if (!ectopic) return delay
      return ref <= NORMAL_END ? (delay * PVC_QRS_MS) / width : delay + widening
    }
    function reference(age: number) {
      if (ectopic && age < PVC_QRS_MS) return QRS_START + (age * width) / PVC_QRS_MS
      return toRef(pr + age - (ectopic ? widening : 0))
    }
    return { start, ectopic, motion, offset, reference }
  })
  const template: SequenceEvent[] = []
  for (const [i, beat] of beats.entries()) {
    const { start, offset } = beat
    const ectopic = i === 2
    template.push(
      {
        kind: 'p',
        start: p[i],
        time: p[i] + 49,
        end: p[i] + 104,
        dropped: prs[i] === null,
        ectopic: pac && ectopic,
      },
      {
        kind: 'qrs',
        start,
        time: start + offset(193),
        end: start + offset(NORMAL_END),
        dropped: false,
        ectopic,
      },
      {
        kind: 't',
        start: start + offset(272),
        time: start + offset(412),
        end: start + offset(512),
        dropped: false,
        ectopic,
      },
    )
  }

  const track = template.filter((e) => e.kind !== 't').sort((a, b) => a.start - b.start)
  template.sort((a, b) => a.time - b.time)
  const shift = (event: SequenceEvent, origin: number) => ({
    ...event,
    start: origin + event.start,
    time: origin + event.time,
    end: origin + event.end,
  })
  function group(start: number) {
    return track.map((e) => shift(e, start))
  }
  function events(start: number, end: number) {
    if (!Number.isFinite(start) || !Number.isFinite(end))
      throw new RangeError('Event window must have finite bounds')
    const out: SequenceEvent[] = []
    for (let n = Math.floor(start / span); n * span < end; n++) {
      const origin = n * span
      for (const event of template) {
        const time = origin + event.time
        if (time >= start && time < end) out.push(shift(event, origin))
      }
    }
    return out
  }

  function cycle(ms: number) {
    const local = wrap(ms, span)
    const index = p.findLastIndex((t) => t <= local + 1e-8)
    const beat = beats.findLast((b) => b.start <= local + 1e-8) ?? beats[3]
    // A wrapped negative timestamp can land a few ulps before the end
    // of a wide QRS, leaving its activity marker on for one extra frame.
    const age = snapTime(wrap(local - beat.start, span))
    const a = Math.max(0, local - p[index])
    const atrialMs = snapTime(snapTime(a), pr)
    return { local, index, beat, age, atrialMs }
  }

  function frame(ms: number): SequenceFrame {
    const { index, beat, age, atrialMs } = cycle(ms)
    const ventricularEctopic = beat.ectopic && index !== 3 && index !== 0
    return {
      activation,
      index,
      atrialMs,
      ventricularMs: ventricularEctopic ? pr + age : atrialMs,
      ventricularRef: beat.reference(age),
      pr: prs[index],
      dropped: prs[index] === null,
      atrialEctopic: pac && index === 2,
      ventricularEctopic,
    }
  }
  function read(ms: number) {
    const { index, beat, age, atrialMs } = cycle(ms)
    const v = voltages(beat.reference(age), beat.ectopic ? 'pvc' : 'normal')
    if (atrialMs >= 104) return v
    const a = voltages(atrialMs, pac && index === 2 ? 'pac' : 'normal')
    return v.map((voltage, i) => voltage + a[i])
  }
  function state(ms: number) {
    const { index, beat, age, atrialMs } = cycle(ms)
    const local = beat.motion.toRef(age)
    const s = baseline.state(pr + local)
    const atrium = baseline.state(index === 1 ? atrialMotion.toRef(atrialMs) : atrialMs)
    s.at = atrium.at
    s.A = atrium.A
    s.iflux /= beat.motion.slope(local)
    s.oflux /= beat.motion.slope(local)
    if (s.phase < 2 || s.phase === 6) s.phase = atrium.phase < 2 ? atrium.phase : 6
    return s
  }
  function jump(ms: number, ref: number, mechanical = false) {
    const { local, index, beat: active, age } = cycle(ms)
    const origin = ms - local
    if (ref < QRS_START) return origin + p[index] + fromRef(ref)
    // P′ can start before the previous T peak. Clicking T on that overlap
    // must still select the visible T wave, not the following beat's.
    if (!mechanical && ref === 412 && age >= active.offset(272) && age < active.offset(512))
      return ms - age + active.offset(ref)
    const beat = active.ectopic && index === 1 ? active : beats[index]
    const offset = mechanical ? beat.motion.fromRef(fromRef(ref) - pr) : beat.offset(ref)
    return origin + beat.start + offset
  }
  return {
    ...baseline,
    condition: kind,
    baseline,
    start: 0,
    state,
    sequence: { kind, value, span, period: span, prs, group, events, frame, voltages: read, jump },
    fromRef: (ref) => jump(0, ref),
    mechanicalTime: (ref) => jump(0, ref, true),
  }
}
