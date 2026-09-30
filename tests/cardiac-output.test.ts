import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { conduction, freeExperiment } from '../src/conduction.ts'
import { cardiacOutput, hemodynamics, valveState } from '../src/hemodynamics.ts'
import { rhythm } from '../src/rhythm.ts'
import { sequenceClock } from '../src/sequence.ts'
import { near } from './near.ts'

const base = rhythm()
const sides = ['lv', 'rv'] as const

test('Both ventricles report end volumes and net outflow in mL and minute output in L', () => {
  const beat = cardiacOutput(base, 193)
  assert.equal(beat.start, 160)
  assert.equal(beat.end, 960)
  for (const side of sides) {
    const { edv, esv, strokeVolume, cardiacOutput: output } = beat[side]
    near(edv, hemodynamics(base, 207)[side].volume)
    near(esv, hemodynamics(base, 523)[side].volume)
    near(strokeVolume, edv - esv)
    near(output, (strokeVolume * 75) / 1000)
  }
  near(beat.lv.cardiacOutput, beat.rv.cardiacOutput, 1e-6)
})

test('A premature ejection excludes the larger filling volume of the next sinus beat', () => {
  const pvc = sequenceClock(base, 'pvc', 60)
  const beat = cardiacOutput(pvc, 1440)
  assert.equal(beat.start, 1440)
  assert.equal(beat.end, 2560)
  assert.deepEqual(cardiacOutput(pvc, 2559.99), beat)
  const recovered = cardiacOutput(pvc, 2560)
  assert.equal(recovered.start, 2560)
  for (const side of sides) {
    near(beat[side].edv, hemodynamics(pvc, 1485)[side].volume)
    near(beat[side].esv, hemodynamics(pvc, 1780)[side].volume)
    assert.ok(recovered[side].strokeVolume > beat[side].strokeVolume)
  }
})

test('Dropped P waves extend the previous beat and do not add ventricular output', () => {
  const block = sequenceClock(base, 'mobitz1')
  const stalled = cardiacOutput(block, 2449)
  assert.equal(stalled.start, 1860)
  assert.equal(stalled.end, 3360)
  assert.deepEqual(cardiacOutput(block, 3300), stalled)
  for (const side of sides) {
    const sum = [160, 1020, 1860].reduce(
      (ml, t) => ml + cardiacOutput(block, t)[side].strokeVolume,
      0,
    )
    near(stalled[side].cardiacOutput, (sum * 60) / 3200)
  }
})

test('Absolute beat bounds include negative time and use the individual QRS onset', () => {
  for (const clock of [
    conduction(rhythm(83), 'avb', 235),
    freeExperiment(base, { nodeDelayMs: { av: 120 } }),
    sequenceClock(base, 'complete', 47),
    sequenceClock(base, 'vt', 161),
    sequenceClock(base, 'af', 113),
  ]) {
    const period = clock.sequence?.period ?? clock.rr
    const starts = clock.sequence
      ?.events(0, period)
      .filter((e) => e.kind === 'qrs')
      .map((e) => e.start) ?? [clock.activation.qrsStart]
    for (const [i, start] of starts.entries()) {
      const end = starts[i + 1] ?? period + starts[0]
      const local = cardiacOutput(clock, start)
      for (const offset of [-period, 0, 2 * period]) {
        const beat = cardiacOutput(clock, start + offset)
        near(beat.start, start + offset)
        near(beat.end, end + offset)
        near(cardiacOutput(clock, start + offset - 0.01).end, beat.start)
        assert.deepEqual(beat.lv, local.lv)
        assert.deepEqual(beat.rv, local.rv)
      }
    }
  }
})

test('QRS events on later fractional clocks select the beat starting at the event', () => {
  for (const clock of [sequenceClock(rhythm(61), 'complete', 45), sequenceClock(base, 'vt', 161)]) {
    const { period, events } = clock.sequence
    for (const event of events(-period, 2 * period)) {
      if (event.kind !== 'qrs') continue
      const beat = cardiacOutput(clock, event.start)
      near(beat.start, event.start)
      assert.ok(beat.start <= event.start && event.start < beat.end)
      assert.deepEqual(beat.lv, cardiacOutput(clock, event.time).lv)
    }
  }
})

test('Per-beat and average output follow the valve integrals over the full repeat period', () => {
  for (const clock of [
    sequenceClock(base, 'af', 113),
    sequenceClock(base, 'complete', 47),
    sequenceClock(base, 'vt', 161),
    sequenceClock(base, 'pac', 60),
    sequenceClock(base, 'afl', 2),
    sequenceClock(base, 'tachy', 137),
  ]) {
    const { period, events } = clock.sequence
    const step = period / Math.ceil(period)
    const beats = events(0, period).filter((e) => e.kind === 'qrs')
    const total = { lv: 0, rv: 0 }
    for (const [i, qrs] of beats.entries()) {
      const { start, end, lv, rv } = cardiacOutput(clock, qrs.time)
      near(start, qrs.start)
      near(end, beats[i + 1]?.start ?? period + beats[0].start)
      const flow = { lv: 0, rv: 0 }
      for (let j = Math.ceil(start / step); j * step < end; j++) {
        const valves = valveState(clock, j * step)
        flow.lv += (valves.aortic.flow * step) / 1000
        flow.rv += (valves.pulmonary.flow * step) / 1000
      }
      for (const side of sides) {
        const { edv, esv, strokeVolume } = side === 'lv' ? lv : rv
        near(strokeVolume, flow[side], 1e-6)
        near(edv - esv, strokeVolume, 1e-6)
        total[side] += flow[side]
      }
    }
    for (const side of sides) {
      for (const t of [-1, 0, clock.sequence.span, period]) {
        near(cardiacOutput(clock, t)[side].cardiacOutput, (total[side] * 60) / period, 1e-6)
      }
    }
  }
})

test('Average output is stable across AF groups while individual stroke volumes change', () => {
  const af = sequenceClock(base, 'af')
  const qrs = af.sequence.group(0).filter((e) => e.kind === 'qrs')
  const short = cardiacOutput(af, qrs[2].time)
  const long = cardiacOutput(af, qrs[3].time)
  const next = cardiacOutput(af, qrs[2].time + af.sequence.span)
  for (const side of sides) {
    assert.ok(short[side].strokeVolume < long[side].strokeVolume)
    assert.notEqual(short[side].strokeVolume, next[side].strokeVolume)
    near(short[side].cardiacOutput, next[side].cardiacOutput)
  }
})

test('Mutable readings cannot poison cached results and non-finite times are rejected', () => {
  const beat = cardiacOutput(base, 300)
  const initial = structuredClone(beat)
  beat.start = -1
  beat.lv.strokeVolume = 0
  beat.rv.cardiacOutput = 0
  assert.deepEqual(cardiacOutput(base, 300), initial)
  for (const invalid of [NaN, Infinity, -Infinity])
    assert.throws(() => cardiacOutput(base, invalid), RangeError)
})
