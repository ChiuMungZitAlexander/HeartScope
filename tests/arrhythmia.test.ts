import { test } from 'bun:test'
import assert from 'node:assert/strict'
import {
  comparisonMoment,
  keyLeads,
  lesson,
  peerName,
  replayAt,
  traceHighlight,
} from '../src/comparison.ts'
import { atrialVoltages, FLUTTER_PERIOD, voltages } from '../src/leads.ts'
import { rhythm } from '../src/rhythm.ts'
import { sequenceClock, sequences, type ArrhythmiaKind } from '../src/sequence.ts'
import { sequenceActivity } from '../src/signal.ts'
import { near } from './near.ts'

const kinds = ['af', 'afl', 'vt'] as const

function settings(kind: ArrhythmiaKind) {
  const { min, max } = sequences[kind]
  return Array.from({ length: max - min + 1 }, (_, i) => min + i)
}

test('All rhythm settings are bounded and independent of the normal comparison rate', () => {
  for (const kind of kinds) {
    const { min, max } = sequences[kind]
    for (const invalid of [min - 1, min + 0.5, max + 1, NaN, Infinity]) {
      assert.throws(() => sequenceClock(rhythm(), kind, invalid), RangeError)
    }
    for (const value of settings(kind)) {
      const a = sequenceClock(rhythm(60), kind, value)
      const b = sequenceClock(rhythm(100), kind, value)
      assert.equal(a.rr, 1000)
      assert.equal(b.rr, 600)
      const seq = a.sequence
      assert.deepEqual(seq.group(0), b.sequence.group(0))
      assert.throws(() => seq.events(-Infinity, 1), RangeError)
      assert.throws(() => seq.events(0, NaN), RangeError)
      for (const time of [-seq.span - 20.5, 0, 50.5, seq.span + 331, seq.period - 4]) {
        assert.deepEqual(a.state(time), b.state(time))
        assert.deepEqual(seq.voltages(time), b.sequence.voltages(time))
        const next = seq.voltages(time + seq.period)
        seq.voltages(time).forEach((v, i) => near(v, next[i]))
        near(a.state(time).V, a.state(time + seq.period).V)
      }
    }
  }
})

test('Five consecutive AF groups have distinct RR patterns, the selected mean and no sinus P', () => {
  for (const value of settings('af')) {
    const clock = sequenceClock(rhythm(), 'af', value)
    const seq = clock.sequence
    const { span, period } = seq
    near(period, 5 * span)
    const groups = new Set<string>()
    for (let n = -2; n <= 2; n++) {
      const beats = seq.group(n * span)
      assert.equal(beats.length, 6)
      assert.ok(beats.every((e) => e.kind === 'qrs' && !e.ectopic))
      const gaps = beats.map((beat, i) => (beats[i + 1]?.time ?? beats[0].time + span) - beat.time)
      near(360000 / gaps.reduce((a, b) => a + b), value)
      assert.equal(new Set(gaps.map(Math.round)).size, 6)
      groups.add(gaps.map(Math.round).join(','))
      for (const { time } of beats) {
        const at = seq.jump(time, 49)
        assert.ok(sequenceActivity(seq, at).baseline)
        assert.deepEqual(seq.voltages(at), atrialVoltages('af', seq.frame(at).atrialMs, period))
        assert.equal(clock.state(at).A, 0)
        assert.equal(seq.frame(time).pr, null)
      }
    }
    assert.equal(groups.size, 5)
  }
})

test('Flutter preserves every F cycle and its polarity while changing ventricular conduction', () => {
  for (const ratio of settings('afl')) {
    const seq = sequenceClock(rhythm(), 'afl', ratio).sequence
    const { span } = seq
    const group = seq.group(0)
    const f = group.filter((e) => e.kind === 'f')
    const qrs = group.filter((e) => e.kind === 'qrs')
    assert.equal(qrs.length, 5)
    assert.equal(f.length, ratio * qrs.length)
    for (const [i, event] of f.entries()) {
      near(event.start, i * FLUTTER_PERIOD)
      near(event.end - event.start, 200)
      assert.equal(seq.frame(event.time).atrialMs, 140)
    }
    for (const [i, event] of qrs.entries()) {
      near(event.start - f[i * ratio].time, 100)
      near((qrs[i + 1]?.time ?? span + qrs[0].time) - event.time, 200 * ratio)
      near(event.end - event.start, 85)
    }
    const first = seq.voltages(f[0].time)
    for (const lead of [1, 2, 5]) assert.ok(first[lead] < -0.1)
    assert.ok(first[6] > 0.1)
    assert.ok(group.every((e) => !e.dropped && e.kind !== 'p'))
  }
})

test('VT superposes independent 75/min atrial activity on a single ventricular morphology', () => {
  for (const value of settings('vt')) {
    const clock = sequenceClock(rhythm(91), 'vt', value)
    const seq = clock.sequence
    const events = seq.events(-seq.span, seq.span * 2)
    const p = events.filter((e) => e.kind === 'p')
    const qrs = events.filter((e) => e.kind === 'qrs')
    assert.equal(qrs.length, 18)
    assert.ok(p.length < qrs.length)
    for (const [i, e] of p.entries()) {
      if (i) near(e.start - p[i - 1].start, 800)
      near(seq.jump(e.time, 49), e.time)
      near(clock.state(e.time).A, rhythm().state(49).A)
    }
    for (const [i, e] of qrs.entries()) {
      const f = seq.frame(e.time)
      if (i) near(e.time - qrs[i - 1].time, 60000 / value)
      assert.ok(e.ectopic && f.ventricularEctopic)
      assert.equal(f.pr, null)
      near(e.end - e.start, 140)
      const pWave = voltages(f.atrialMs < 104 ? f.atrialMs : 0)
      const template = voltages(193, 'vt')
      seq.voltages(e.time).forEach((v, lead) => near(v - pWave[lead], template[lead]))
    }
  }
})

test('Electrical landmarks, motion and flow remain continuous across variable-length beats', () => {
  for (const kind of kinds) {
    const { min, initial, max } = sequences[kind]
    for (const value of [min, initial, max]) {
      const { sequence: seq, state } = sequenceClock(rhythm(), kind, value)
      const events = seq.events(-seq.period, seq.period)
      for (const e of events) {
        if (e.kind !== 'qrs' && e.kind !== 't') continue
        near(seq.jump(e.time, e.kind === 'qrs' ? 193 : 412), e.time)
        assert.ok(sequenceActivity(seq, e.start)[e.kind])
        assert.ok(!sequenceActivity(seq, e.end)[e.kind])
        if (e.kind === 't') continue
        near(state(e.start - 1e-5).V, state(e.start + 1e-5).V, 1e-6)
        near(state(e.start - 1e-5).iflux, state(e.start + 1e-5).iflux, 1e-6)
        const at = seq.jump(e.time, 324, true)
        assert.equal(state(at).phase, 4)
        assert.ok(state(at).oflux > 0)
        // Keep the difference local even next to a speed transition in timeMap.
        const dt = 1e-4
        const derivative = (state(at + dt).V - state(at - dt).V) / (2 * dt)
        near(derivative, -state(at).oflux, 1e-6)
      }
    }
  }
})

test('Replay visits the three selected findings in order and stops on the last one', () => {
  for (const kind of kinds) {
    const { min, initial, max } = sequences[kind]
    for (const value of [min, initial, max]) {
      const clock = sequenceClock(rhythm(), kind, value)
      const { findings, primary } = lesson(clock)
      assert.ok(primary[0] === 1)
      assert.notEqual(peerName(clock), '阻滞')
      const feature = traceHighlight(clock)
      assert.equal(feature.time, findings[1][3])
      const times = findings.map((f) => f[3])
      const hits = new Set<number>()
      let last = 0
      for (let t = 0; t < 25000; t += 150) {
        const step = replayAt(t, clock)
        assert.ok(step.time >= last)
        if (times.includes(step.time)) hits.add(step.time)
        last = step.time
        if (step.done) break
      }
      assert.deepEqual([...hits], times)
      assert.deepEqual(replayAt(30000, clock), { time: times[2], done: true })
      for (const [lead, , , t] of findings) {
        assert.ok(keyLeads(kind).includes(lead))
        assert.doesNotMatch(comparisonMoment(t, clock).join(''), /阻滞|早搏|未下传|NaN|undefined/)
      }
    }
  }
})
