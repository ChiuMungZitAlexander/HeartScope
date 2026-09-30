import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { curveModel, curveReading, axes } from '../src/curves.ts'
import { cardiacOutput, hemodynamics } from '../src/hemodynamics.ts'
import { perfusion } from '../src/perfusion.ts'
import { arteries } from '../src/territories.ts'
import { conduction, freeExperiment } from '../src/conduction.ts'
import { rhythm } from '../src/rhythm.ts'
import { sequenceClock } from '../src/sequence.ts'
import { sampleAt } from '../src/signal.ts'
import { near } from './near.ts'

test('Both traces share axes over the full rhythm, even outside the visible group', () => {
  const base = rhythm(60)
  for (const clock of [
    conduction(base, 'lbbb'),
    sequenceClock(base, 'mobitz2', 220),
    sequenceClock(base, 'af', 113),
    freeExperiment(base, { block: 'rightBundle' }),
  ]) {
    for (const chamber of ['lv', 'rv', 'la', 'ra'] as const) {
      const model = curveModel(clock, 'compare', chamber)
      assert.deepEqual(
        model.series.map((s) => s.clock),
        [base, clock],
      )
      assert.equal(model.series[1].trace.period, clock.sequence?.period ?? clock.rr)
      for (const channel of ['pressure', 'quantity'] as const) {
        const { min, max } = model[channel]
        assert.ok(min >= 0 && max > min)
        for (const { trace } of model.series)
          assert.ok(trace[channel].every((v) => v >= min && v <= max))
      }
      assert.equal(curveModel(clock, 'blocked', chamber).series[0].trace, model.series[1].trace)
      assert.equal(curveModel(clock, 'normal', chamber).series[0].trace, model.series[0].trace)
    }
  }
})

test('Coronary curves share scales and the same physical time as each of the two hearts', () => {
  const clock = sequenceClock(rhythm(83), 'af', 113)
  for (const id of arteries) {
    const model = curveModel(clock, 'compare', id)
    assert.equal(model.quantity.min, 0)
    assert.equal(model.series.length, 2)
    for (const { trace, clock: timing } of model.series) {
      assert.ok(trace.quantity.every((v) => v >= 0 && v <= model.quantity.max))
      assert.ok(trace.pressure.every((v) => v >= model.pressure.min && v <= model.pressure.max))
      for (const i of [0, 123, Math.floor(trace.quantity.length * 0.83)]) {
        const state = perfusion(timing, i * trace.step)
        near(trace.quantity[i], state[id].flow)
        near(trace.pressure[i], state.aorta)
      }
    }
  }
})

test('Atrium graph readings use atrial pressure and volume but the matching ventricular output', () => {
  const clock = sequenceClock(rhythm(79), 'complete', 47)
  for (const chamber of ['lv', 'rv', 'la', 'ra'] as const) {
    for (const t of [-120.1, 0, clock.sequence.span + 0.375, 41958.4]) {
      const reading = curveReading(clock, chamber, t)
      const current = hemodynamics(clock, t)[chamber]
      near(reading.pressure, current.pressure)
      near(reading.volume, current.volume)
      const output = cardiacOutput(clock, t)[chamber === 'la' || chamber === 'lv' ? 'lv' : 'rv']
      near(reading.strokeVolume, output.strokeVolume)
      near(reading.cardiacOutput, output.cardiacOutput)
    }
  }
})

test('Pressure, volume and reference ECG span the same seekable window at all widths', () => {
  for (const [w, h] of [
    [288, 91],
    [420, 203],
    [880, 190],
    [1270, 695],
  ]) {
    const view = axes(w, h)
    assert.ok(view.x > 0 && view.w > 0 && view.x + view.w <= w)
    assert.ok(view.pressure.y + view.pressure.h <= view.quantity.y)
    assert.ok(view.pressure.h > 0 && view.quantity.h > 0 && view.quantity.y + view.quantity.h <= h)
    if (view.ecg) assert.ok(view.ecg.y + view.ecg.h <= view.pressure.y)
    near(sampleAt(view, view.x + view.w * 0.75, -1500.25, 2500), 374.75)
  }
})
