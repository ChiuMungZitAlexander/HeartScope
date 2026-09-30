import { test } from 'bun:test'
import { hemodynamics } from '../src/hemodynamics.ts'
import assert from 'node:assert/strict'
import { signals, wrap, layoutBoxes, sampleAt } from '../src/signal.ts'
import { rhythm } from '../src/rhythm.ts'
import { voltages } from '../src/leads.ts'
import { near } from './near.ts'

test('Cursor voltages and volume repeat across cycles at every supported heart rate', () => {
  for (let bpm = 60; bpm <= 100; bpm++) {
    const clock = rhythm(bpm),
      rr = clock.rr,
      data = signals(clock)
    near(data.read(1, clock.fromRef(193)), voltages(193)[1], 1e-10)
    for (const moment of [-rr * 3, -rr, -0.02, 0, rr, rr * 7.1, 9999.4]) {
      const m = wrap(moment, rr)
      assert(m >= 0 && m < rr)
      const expected = voltages(clock.toRef(m))
      const v = expected.map((_, j) => data.read(j, moment))
      v.forEach((x, j) => near(x, expected[j], 0.006))
      near(v[0] + v[2], v[1], 1e-10)
      near(v[3] + v[4] + v[5], 0, 1e-10)
      near(data.read(12, moment), hemodynamics(clock, m).lv.volume)
    }
  }
})

test('Sample lookup clamps to the selected beat in grid, list and single leads', () => {
  for (let bpm = 60; bpm <= 100; bpm++) {
    const { rr } = rhythm(bpm)
    for (const k of ['grid', 'list', 'single'] as const) {
      const boxes = layoutBoxes(k, 960, 440, 10)
      assert.equal(new Set(boxes.map((b) => b.lead)).size, k === 'single' ? 1 : 12)
      for (const b of boxes) {
        assert.equal(sampleAt(b, b.x, 0, rr), 0)
        near(sampleAt(b, b.x + b.w / 2, 0, rr), rr / 2, 0.51)
        assert(sampleAt(b, b.end + 1, 0, rr) < rr)
      }
    }
  }
})
