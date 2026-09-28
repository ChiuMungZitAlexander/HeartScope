import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { comparisonMoment, lesson, peerName, replayAt, traceHighlight } from '../src/comparison.ts'
import { rhythm } from '../src/rhythm.ts'
import { sequenceClock, sequences } from '../src/sequence.ts'
import { sequenceActivity } from '../src/signal.ts'
import { near } from './near.ts'

const premature = ['pac', 'pvc'] as const
const examples = ['tachy', 'brady', ...premature] as const

test('PAC resets the sinus discharge while PVC leaves the atrial clock running', () => {
  const base = rhythm()
  const atrial = sequenceClock(base, 'pac').sequence
  const ventricular = sequenceClock(base, 'pvc').sequence
  function starts(seq: typeof atrial, kind: 'p' | 'qrs') {
    return seq
      .group(0)
      .filter((e) => e.kind === kind)
      .map((e) => e.start)
  }
  assert.deepEqual(starts(atrial, 'p'), [0, 800, 1360, 2160])
  assert.deepEqual(starts(atrial, 'qrs'), [160, 960, 1520, 2320])
  assert.deepEqual(starts(ventricular, 'p'), [0, 800, 1600, 2400])
  assert.deepEqual(starts(ventricular, 'qrs'), [160, 960, 1480, 2560])
  assert.equal(atrial.span, 2960)
  assert.equal(ventricular.span, 3200)
  const p = ventricular.frame(1649)
  assert.ok(p.dropped && p.ventricularEctopic && !p.atrialEctopic)
  assert.equal(ventricular.frame(1760).pr, null)
  assert.equal(sequenceActivity(ventricular, 1760).qrs, false)
})

test('Every supported rate and coupling keeps one ectopic beat with the intended pause', () => {
  for (let bpm = 60; bpm <= 100; bpm++) {
    const base = rhythm(bpm)
    for (const kind of premature) {
      const { min, max } = sequences[kind]
      const pac = kind === 'pac'
      for (let value = min; value <= max; value++) {
        const { rr, sequence: seq } = sequenceClock(base, kind, value)
        const early = (rr * value) / 100
        const p = seq.group(0).filter((e) => e.kind === 'p')
        const q = seq.group(0).filter((e) => e.kind === 'qrs')
        assert.equal(q.length, 4)
        assert.equal(p.length, 4)
        near(q[2].start - q[1].start, early)
        near(q[3].start - q[2].start, pac ? rr : 2 * rr - early)
        near(p[2].start - p[1].start, pac ? early : rr)
        near(p[3].start - p[2].start, rr)
        near(seq.span + q[0].start - q[3].start, rr)
        assert.equal(p[2].dropped, !pac)
        if (!pac) assert.ok(q[2].start < p[2].start)
        for (let i = 0; i < 4; i++) {
          assert.equal(q[i].ectopic, i === 2)
          assert.equal(p[i].ectopic, i === 2 && pac)
          near(q[i].end - q[i].start, i === 2 && !pac ? 140 : 85)
          if (i !== 2 || pac) near(q[i].start - p[i].start, base.activation.qrsStart)
        }
        const feature = pac ? p[2] : q[2]
        assert.equal(sequenceActivity(seq, feature.time).feature, true)
        near(seq.jump(feature.time, 193), q[2].time)
      }
    }
  }
})

test('Scrubbing across fractional and negative group boundaries preserves exact landmarks', () => {
  for (const bpm of [60, 61, 75, 97, 100]) {
    for (const kind of premature) {
      for (const value of [sequences[kind].min, sequences[kind].max]) {
        const { sequence: seq } = sequenceClock(rhythm(bpm), kind, value)
        for (const n of [-5, -1, 0, 2, 17]) {
          const origin = seq.span * n
          const events = seq.events(origin, origin + seq.span)
          assert.equal(events.length, 12)
          assert.equal(seq.frame(origin).index, 0)
          for (const e of events) {
            assert.ok(
              sequenceActivity(seq, e.start)[e.kind],
              kind + ' ' + bpm + ' ' + e.kind + ' start at ' + e.start,
            )
            assert.ok(
              !sequenceActivity(seq, e.end)[e.kind],
              kind + ' ' + bpm + ' ' + e.kind + ' end at ' + e.end,
            )
            near(seq.jump(e.time, e.kind === 'p' ? 49 : e.kind === 'qrs' ? 193 : 412), e.time)
            near(seq.voltages(e.time)[1], seq.voltages(e.time - seq.span)[1])
          }
        }
      }
    }
  }
})

test('Four actual contractions drive volume and flow even with a long pause or a short filling interval', () => {
  for (const bpm of [60, 100]) {
    for (const kind of premature) {
      const { sequence: seq, state } = sequenceClock(rhythm(bpm), kind, 60)
      const q = seq.group(0).filter((e) => e.kind === 'qrs')
      for (const [i, e] of q.entries()) {
        const next = q[i + 1]?.start ?? seq.span + q[0].start
        const dt = (next - e.start) / 2048
        let fill = 0,
          eject = 0
        near(state(e.start - 1e-7).V, state(e.start).V, 1e-7)
        const t = seq.jump(e.time, 324, true)
        assert.ok(t >= e.start && t < next)
        near(state(t).t, 324)
        assert.ok(state(t).oflux > 0)
        for (let n = 0; n < 2048; n++) {
          const s = state(e.start + (n + 0.5) * dt)
          assert.ok(s.V >= 0 && s.V <= 1)
          assert.ok(!(s.iflux && s.oflux))
          fill += dt * s.iflux
          eject += dt * s.oflux
        }
        near(fill, 1, 0.0001)
        near(eject, 1, 0.0001)
      }
    }
  }
})

test('All four guided replays stop on the primary wave, then on the expected final QRS', () => {
  for (const kind of examples) {
    const { min, max } = sequences[kind]
    for (const invalid of [min - 1, max + 1, NaN, min + 0.5])
      assert.throws(() => sequenceClock(rhythm(), kind, invalid), RangeError)
    for (const val of [min, max]) {
      const c = sequenceClock(rhythm(97), kind, val)
      const { primary, findings } = lesson(c)
      const cue = traceHighlight(c)
      assert.equal(cue.lead, 1)
      assert.equal(cue.time, primary[3])
      assert.ok(cue.start < cue.time && cue.end > cue.time)
      assert.notEqual(peerName(c), '阻滞')
      assert.equal(sequenceActivity(c.sequence, cue.time).feature, true)
      assert.doesNotMatch(comparisonMoment(cue.time, c).join(''), /阻滞|未下传|漏搏/)
      let previous = -1
      const held = new Set<number>()
      for (let t = 0; t <= 45000; t += 100) {
        const step = replayAt(t, c)
        assert.ok(step.time >= previous)
        if (step.time === previous) held.add(step.time)
        previous = step.time
        if (step.done) break
      }
      for (const row of findings) assert.ok(held.has(row[3]))
      assert.ok(replayAt(45000, c).done)
      near(
        previous,
        c.sequence
          .group(0)
          .filter((e) => e.kind === 'qrs')
          .at(-1)!.time,
      )
    }
  }
})
