import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { comparisonMoment, lesson, replayAt } from '../src/comparison.ts'
import { conduction } from '../src/conduction.ts'
import { rhythm } from '../src/rhythm.ts'
import { sequenceClock, sequences } from '../src/sequence.ts'
import { sequenceActivity } from '../src/signal.ts'
import { near } from './near.ts'

const secondDegree = ['mobitz1', 'mobitz2'] as const

test('Wenckebach shortens successive RR intervals before the pause, Mobitz II doubles one RR', () => {
  const first = sequenceClock(rhythm(), 'mobitz1').sequence
  const second = sequenceClock(rhythm(), 'mobitz2').sequence
  assert.deepEqual(first.prs, [160, 220, 260, null])
  assert.deepEqual(second.prs, [180, 180, null])
  for (const seq of [first, second]) {
    const events = seq.events(0, seq.span + 400)
    const q = events.filter((e) => e.kind === 'qrs')
    assert.deepEqual(
      q.slice(1).map((e, i) => e.start - q[i].start),
      seq === first ? [860, 840, 1500] : [800, 1600],
    )
    assert.equal(events.filter((e) => e.dropped).length, 1)
    assert.equal(seq.frame(seq.span).pr, seq.prs[0])
    assert.equal(seq.frame(-1).dropped, true)
  }
})

test('PR, QRS onset and phase navigation agree over rate and interval limits in both directions', () => {
  for (let bpm = 60; bpm <= 100; bpm++) {
    const base = rhythm(bpm)
    for (const kind of secondDegree) {
      const { min, max } = sequences[kind]
      for (const value of [min, max]) {
        const { sequence: seq } = sequenceClock(base, kind, value)
        for (const group of [-2, 0, 3]) {
          const start = group * seq.span
          const events = seq.group(start)
          const p = events.filter((e) => e.kind === 'p')
          const q = events.filter((e) => e.kind === 'qrs')
          assert.equal(p.length, seq.prs.length)
          assert.equal(q.length, p.length - 1)
          for (const [i, e] of p.entries()) {
            near(e.start, start + i * base.rr)
            assert.equal(sequenceActivity(seq, e.end).p, false)
            const frame = seq.frame(e.start)
            assert.equal(frame.index, i)
            assert.equal(frame.pr, seq.prs[i])
            if (e.dropped) {
              near(seq.jump(e.time, 193), seq.span + q[0].time)
              continue
            }
            near(q[i].start - e.start, frame.pr!)
            near(frame.activation.qrsStart, frame.pr!)
            near(q[i].end - q[i].start, 85)
            near(seq.jump(e.time, 193), q[i].time)
            assert.ok(sequenceActivity(seq, q[i].start).qrs)
            assert.ok(!sequenceActivity(seq, q[i].end).qrs)
          }
        }
      }
    }
  }
})

test('A dropped P still contracts the atria, without a new ventricular ejection', () => {
  for (const kind of secondDegree) {
    for (const rate of [60, 75, 100]) {
      const base = rhythm(rate)
      const clock = sequenceClock(base, kind, sequences[kind].max)
      const { span, jump } = clock.sequence
      const drop = span - base.rr
      for (let t = drop + 120; t < span; t += 7) {
        const state = clock.state(t)
        near(state.at, base.state(t).at)
        near(state.A, base.state(t).A)
        near(state.oflux, 0)
        near(state.sl, 0)
      }
      assert.ok(clock.state(drop + 140).at > 0.8)
      assert.ok(clock.state(drop + 320).av > 0)
      const next = jump(drop + 49, 324, true)
      assert.ok(next > span && clock.state(next).oflux > 0)
      near(clock.state(next).t, 324)
    }
  }
})

test('Independent atrial and escape clocks run continuously across negative time and group edges', () => {
  const reference = sequenceClock(rhythm(75), 'complete', 47)
  for (const bpm of [60, 75, 83, 100]) {
    const clock = sequenceClock(rhythm(bpm), 'complete', 47)
    const { sequence: seq } = clock
    const events = seq.events(-30000, 30000)
    const p = events.filter((e) => e.kind === 'p')
    const q = events.filter((e) => e.kind === 'qrs')
    assert.equal(p.length, bpm)
    assert.equal(q.length, 47)
    for (const [i, e] of q.entries()) {
      if (i) near(e.start - q[i - 1].start, 60000 / 47)
      near(seq.jump(e.time, 160), e.start)
      assert.equal(seq.frame(e.start).pr, null)
      assert.equal(clock.state(e.time + 115).phase, 4)
    }
    for (let ms = -500; ms < 60000; ms += 241) {
      near(clock.state(ms).V, reference.state(ms).V)
      near(clock.state(ms).at, clock.baseline.state(ms).at)
      near(clock.state(ms).V, clock.state(ms + seq.period).V)
    }
  }
})

test('Every escape onset belongs to one group and starts with a visible His activation', () => {
  for (let bpm = 60; bpm <= 100; bpm++) {
    for (let rate = 40; rate <= 50; rate++) {
      const clock = sequenceClock(rhythm(bpm), 'complete', rate)
      const seq = clock.sequence
      const group = seq.group(0)
      assert.equal(group.filter((e) => e.kind === 'p').length, 5)
      assert.ok(group.every((e, i) => !i || e.start >= group[i - 1].start))
      for (const q of group.filter((e) => e.kind === 'qrs')) {
        const his = q.start - 34
        assert.equal(comparisonMoment(his, clock)[0], '交界性逸搏')
        assert.ok(replayAt(60000, clock).time >= q.start)
      }
    }
  }
})

test('New guided replays advance, hold at the feature, then stop on a real beat', () => {
  const base = rhythm(97)
  for (const clock of [
    conduction(base, 'irbbb'),
    conduction(base, 'ilbbb'),
    ...secondDegree.map((kind) => sequenceClock(base, kind)),
    sequenceClock(base, 'complete', 43),
  ]) {
    const target = lesson(clock).primary[3]
    let previous = clock.start
    let held = 0
    for (let t = 0; t <= 40000; t += 50) {
      const frame = replayAt(t, clock)
      assert.ok(frame.time >= previous)
      if (Math.abs(frame.time - target) < 1e-6) held++
      previous = frame.time
      if (frame.done) break
    }
    assert.ok(held >= 10)
    assert.ok(replayAt(40000, clock).done)
    if (clock.sequence && clock.condition !== 'complete') {
      assert.ok(previous > clock.sequence.span)
      near(clock.sequence.frame(previous).ventricularRef, 193)
      assert.equal(comparisonMoment(previous, clock)[0], '恢复下传')
    }
  }
})

test('Reject invalid teaching settings and nonfinite event windows', () => {
  for (const kind of [...secondDegree, 'complete'] as const) {
    const { min, max } = sequences[kind]
    for (const value of [min - 1, max + 1, min + 0.5, NaN])
      assert.throws(() => sequenceClock(rhythm(), kind, value), RangeError)
    assert.throws(() => sequenceClock(rhythm(), kind).sequence.events(0, Infinity), RangeError)
  }
})
