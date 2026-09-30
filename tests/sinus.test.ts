import { test } from 'bun:test'
import { hemodynamics } from '../src/hemodynamics.ts'
import assert from 'node:assert/strict'
import { phases } from '../src/cycle.ts'
import { voltages } from '../src/leads.ts'
import { activate } from '../src/network.ts'
import { rhythm } from '../src/rhythm.ts'
import { sequenceClock, sequences } from '../src/sequence.ts'
import { sequenceActivity, signals } from '../src/signal.ts'
import { near } from './near.ts'

const kinds = ['tachy', 'brady'] as const

test('Sinus examples keep a separate rate without extending the comparison or lab ranges', () => {
  const base = rhythm(83)
  for (const kind of kinds) {
    const { min, max } = sequences[kind]
    const clock = sequenceClock(base, kind)
    assert.equal(clock.sequence.value, kind === 'tachy' ? 120 : 48)
    assert.equal(clock.baseline, base)
    assert.equal(clock.rr, base.rr)
    assert.equal(clock.bpm, base.bpm)
    assert.throws(() => activate(clock.sequence.value), RangeError)
    assert.throws(() => rhythm(clock.sequence.value), RangeError)
    assert.throws(() => clock.sequence.events(0, Infinity), RangeError)
    for (const bpm of [min - 1, min + 0.5, max + 1, NaN])
      assert.throws(() => sequenceClock(base, kind, bpm), RangeError)
  }
})

test('Every sinus rate gives five regular P–QRS–T beats with 1:1 conduction across group edges', () => {
  const base = rhythm(75)
  for (const kind of kinds) {
    const { min, max } = sequences[kind]
    for (let bpm = min; bpm <= max; bpm++) {
      const { sequence: seq } = sequenceClock(base, kind, bpm)
      const rr = 60000 / bpm
      near(seq.span, 5 * rr)
      const beats = seq.events(-30000, 30000).filter((e) => e.kind === 'qrs')
      assert.equal(beats.length, bpm)
      for (const start of [-seq.span, 2 * seq.span]) {
        const events = seq.events(start, start + seq.span)
        assert.equal(events.length, 15)
        assert.deepEqual(
          seq.group(start),
          events.filter((e) => e.kind !== 't'),
        )
        for (let i = 0; i < 5; i++) {
          const [p, q, t] = events.slice(3 * i, 3 * i + 3)
          const frame = seq.frame(q.time)
          assert.equal(frame.index, i)
          assert.equal(frame.dropped, false)
          assert.equal(frame.pr, seq.prs[i])
          near(frame.activation.rr, rr)
          near(frame.atrialMs, q.time - p.start)
          near(frame.ventricularMs, frame.atrialMs)
          near(frame.ventricularRef, 193)
          near(p.start, start + i * rr)
          near(q.start - p.start, frame.pr!)
          near(frame.activation.qrsStart, frame.pr!)
          near(q.end - q.start, 85)
          assert.ok(p.end < q.start && q.end < t.start && t.end < p.start + rr)
          for (const [event, ref] of [
            [p, 49],
            [q, 193],
            [t, 412],
          ] as const) {
            near(seq.jump(q.start, ref), event.time)
            assert.equal(sequenceActivity(seq, event.start)[event.kind], true)
            assert.equal(sequenceActivity(seq, event.end)[event.kind], false)
          }
        }
      }
    }
  }
})

test('The example clock drives all leads, phase jumps and conserved stroke volume at both extremes', () => {
  for (const bpm of [40, 59, 101, 150]) {
    const kind = bpm < 60 ? 'brady' : 'tachy'
    const clock = sequenceClock(rhythm(60), kind, bpm)
    const other = sequenceClock(rhythm(100), kind, bpm)
    const { sequence: seq, fromRef, toRef, state } = clock
    const data = signals(clock)
    const rr = 60000 / bpm
    for (const ref of [49, 193, 412]) {
      const time = seq.jump(-1, ref)
      near(time, other.sequence.jump(-1, ref))
      for (const [lead, expected] of voltages(ref).entries()) near(data.read(lead, time), expected)
      near(data.read(12, time), hemodynamics(clock, time).lv.volume)
    }
    for (const [index, [boundary, , , jump]] of phases.entries()) {
      for (const ref of [boundary, jump]) {
        const time = seq.jump(-1, ref, true)
        assert.equal(state(time).phase, index)
        near(state(time).t, ref)
        near(time + rr, clock.mechanicalTime(ref))
      }
    }
    const dt = rr / 8192
    let fill = 0,
      eject = 0
    for (let i = 0; i < 8192; i++) {
      const t = (i + 0.5) * dt
      near(fromRef(toRef(t)), t)
      const s = state(t)
      fill += s.iflux * dt
      eject += s.oflux * dt
    }
    near(fill, 1, 0.00005)
    near(eject, 1, 0.00005)
  }
})
