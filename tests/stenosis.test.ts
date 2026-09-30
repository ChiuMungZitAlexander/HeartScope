import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { normalClock } from '../src/conduction.ts'
import { perfusion, perfusionTrace, stenosis, type Artery } from '../src/perfusion.ts'
import { rhythm, type Rhythm } from '../src/rhythm.ts'
import { near } from './near.ts'

const arteries = ['lad', 'lcx', 'rca'] as const
const resistance = { lad: 0.65, lcx: 0.96, rca: 1.2 }
const subject = (base: Rhythm, artery: Artery, percent: number) => ({
  ...normalClock(base),
  stenosis: stenosis(base, artery, percent),
})

test('Only the selected branch changes and a zero diameter reduction is exactly reversible', () => {
  const base = rhythm(83)
  for (const artery of arteries) {
    const reduced = subject(base, artery, 80)
    const reset = subject(base, artery, 0)
    for (const ms of [-0.25, 0, 223.52, 499, 1493.25]) {
      const before = perfusion(base, ms)
      const after = perfusion(reduced, ms)
      assert.equal(after.aorta, before.aorta)
      assert.deepEqual(perfusion(reset, ms), before)
      for (const other of arteries)
        if (other !== artery) assert.deepEqual(after[other], before[other])
      assert.ok(after[artery].flow < before[artery].flow)
      assert.equal(after[artery].backPressure, before[artery].backPressure)
    }
    assert.deepEqual(perfusionTrace(reset, artery), perfusionTrace(base, artery))
  }
})

test('Forward flow balances the distal bed and the linear and quadratic lesion losses', () => {
  const base = rhythm()
  for (const artery of arteries) {
    for (const percent of [0, 25, 50, 75, 80, 99, 100]) {
      const clock = subject(base, artery, percent)
      for (const ms of [0, 360.125, 595]) {
        const p = perfusion(clock, ms)
        const { gradient, pressureDrop, backPressure, flow } = p[artery]
        near(gradient + pressureDrop, p.aorta - backPressure)
        near(gradient, flow * resistance[artery])
        assert.ok(pressureDrop >= 0 && gradient >= 0)
        if (percent === 100) {
          assert.equal(flow, 0)
          assert.equal(gradient, 0)
        } else {
          const a = (1 - percent / 100) ** 2
          near(
            pressureDrop,
            0.002 * (a ** -2 - 1) * gradient + 0.000025 * (1 / a - 1) ** 2 * gradient ** 2,
          )
        }
      }
    }
  }
})

test('Mean supply decreases continuously while the teaching deficit starts only below demand', () => {
  for (const bpm of [60, 75, 100]) {
    const base = rhythm(bpm)
    for (const artery of arteries) {
      const initial = perfusion(base, 0)[artery].mean
      let previous = Infinity
      for (let percent = 0; percent <= 100; percent++) {
        const clock = subject(base, artery, percent)
        const { referenceMean, mean, demand, deficit } = clock.stenosis
        assert.ok(mean < previous && mean >= 0)
        previous = mean
        near(mean, perfusion(clock, 360)[artery].mean)
        near(referenceMean, initial)
        near(demand, 0.8 * initial)
        near(deficit, Math.max(0, 1 - mean / demand))
        if (percent === 50) assert.equal(deficit, 0)
        if (percent === 80) assert.ok(deficit > 0.4 && deficit < 0.7)
        if (percent === 100) assert.equal(deficit, 1)
      }
    }
  }
})

test('The narrowed trace integrates to the same mean and transport across seeks and cycle seams', () => {
  const base = rhythm(79)
  for (const artery of arteries) {
    for (const percent of [80, 100]) {
      const clock = subject(base, artery, percent)
      const { flow, step, period } = perfusionTrace(clock, artery)
      assert.equal(flow[0], flow[flow.length - 1])
      let integral = 0
      for (let j = 0; j < flow.length - 1; j++) {
        const reading = perfusion(clock, j * step)[artery]
        near(flow[j], reading.flow)
        near(integral, reading.transport)
        integral += ((flow[j] + flow[j + 1]) * step) / 120000
      }
      near((integral * 60000) / period, clock.stenosis.mean)
      near(perfusion(clock, -period)[artery].transport, -integral)
      near(perfusion(clock, period)[artery].transport, integral)
      const earlier = perfusion(clock, -0.25)[artery]
      near(perfusion(clock, period - 0.25)[artery].transport, earlier.transport + integral)
      assert.deepEqual(perfusion(clock, -0.25)[artery], earlier)
    }
  }
})

test('Changing the narrowing reuses the baseline solution and rejects invalid percentages', () => {
  const normal = rhythm()
  let calls = 0
  const base = {
    ...normal,
    state: (time: number) => {
      calls++
      return normal.state(time)
    },
  }
  perfusion(base, 0)
  const solved = calls
  for (const percent of [0, 50, 87.5, 100]) {
    const clock = subject(base, 'lad', percent)
    perfusionTrace(clock, 'lad')
    perfusion(clock, -211.2)
  }
  assert.equal(calls, solved)
  for (const percent of [-1, 101, NaN, Infinity]) {
    assert.throws(() => stenosis(base, 'lad', percent), RangeError)
  }
})
