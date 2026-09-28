import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { conduction, freeExperiment, presetParameters } from '../src/conduction.ts'
import { ILBBB_R, IRBBB_R_PRIME, NORMAL_END, voltages } from '../src/leads.ts'
import { rhythm } from '../src/rhythm.ts'
import { signals } from '../src/signal.ts'
import { near } from './near.ts'

for (const condition of ['irbbb', 'ilbbb'] as const) {
  const right = condition === 'irbbb'
  const branch = right ? 'rightBundle' : 'leftBundle'
  test(`${condition} delays one conducting bundle with no bypass or mechanical lag`, () => {
    const resting = rhythm()
    near(conduction(resting, condition).end, 275)
    for (const invalid of [109, 119.5, 120])
      assert.throws(() => conduction(resting, condition, invalid), RangeError)
    for (let bpm = 60; bpm <= 100; bpm++) {
      const base = rhythm(bpm)
      for (let duration = 110; duration <= 119; duration++) {
        const clock = conduction(base, condition, duration)
        const { paths } = clock.activation
        const late = right ? paths.rightPurkinje : paths.leftPurkinje
        const early = right ? paths.leftPurkinje : paths.rightPurkinje
        const trunk = paths[branch]
        assert.ok(early && late && trunk)
        near(clock.start, base.activation.qrsStart)
        near(trunk.start - clock.start, duration - 85)
        near(early.end, clock.normalEnd)
        near(late.end, clock.end)
        near(clock.end - clock.start, duration)
        near(clock.toRef(clock.end), NORMAL_END)
        for (const route of [paths.septum, paths.crossing, paths.freeWall])
          assert.equal(route, null)
        assert.deepEqual(clock.state(clock.normalEnd), base.state(clock.normalEnd))
      }
    }
  })

  test(`${condition} template follows the delayed branch across free edits and resets`, () => {
    const base = rhythm()
    const params = presetParameters(condition)
    const free = freeExperiment(base, params)
    assert.equal(free.condition, condition)
    assert.deepEqual(free.activation, conduction(base, condition).activation)
    for (const paths of [
      {},
      { [branch]: { delayMs: 0 } },
      { [branch]: { delayMs: 1, speed: 2 } },
      { rightBundle: { delayMs: 30 }, leftBundle: { delayMs: 30 } },
    ])
      assert.equal(freeExperiment(base, { ...params, paths }).condition, 'normal')
    assert.throws(() => freeExperiment(base, { ...params, block: branch }), RangeError)
  })
}

// Measure actual milliseconds, independently of the ECG template's reference times.
function sample(condition: 'ilbbb' | 'irbbb', duration: number) {
  const clock = conduction(rhythm(97), condition, duration)
  const { read } = signals(clock)
  const ref = condition === 'irbbb' ? IRBBB_R_PRIME : ILBBB_R
  const lead = condition === 'irbbb' ? 6 : 11
  near(read(lead, clock.fromRef(ref) + clock.rr), voltages(ref, condition)[lead])
  near(read(1, 49), voltages(49)[1])
  return (i: number) => Array.from({ length: duration + 1 }, (_, ms) => read(i, clock.start + ms))
}

test('Incomplete RBBB shows a late R′ in V1/V2 and a wide terminal S in I/V6', () => {
  for (const duration of [110, 115, 119]) {
    const trace = sample('irbbb', duration)
    for (const lead of [6, 7]) {
      const v = trace(lead)
      const r = Math.max(...v.slice(0, 30))
      assert.ok(r > 0 && r < Math.max(...v))
      assert.ok(Math.min(...v.slice(30, 70)) < -0.5)
      assert.ok(v.indexOf(Math.max(...v)) > 50)
    }
    for (const lead of [0, 11]) {
      const v = trace(lead)
      const r = v.indexOf(Math.max(...v))
      assert.ok(r > 0 && r < 45)
      assert.ok(v.slice(r).filter((value) => value < -0.025).length > 40)
    }
  }
})

test('Incomplete LBBB has a tall R in aVL, late R in V4–V6 and no q in I/V5/V6', () => {
  for (const duration of [110, 115, 119]) {
    const trace = sample('ilbbb', duration)
    assert.ok(Math.max(...trace(4)) > 1.1)
    for (const lead of [9, 10, 11]) {
      const v = trace(lead)
      assert.ok(v.indexOf(Math.max(...v)) > 60)
    }
    for (const lead of [0, 10, 11]) assert.ok(trace(lead).every((v) => v >= 0))
  }
})
