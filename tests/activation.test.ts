import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { conduction, presets } from '../src/conduction.ts'
import { BUNDLE_END, NORMAL_END, QRS_START, voltages } from '../src/leads.ts'
import { rhythm, type Rhythm } from '../src/rhythm.ts'
import { signals } from '../src/signal.ts'
import { near } from './near.ts'

// A blocked route is absent, while the surviving routes must still reach
// the same landmarks on the reference clock used by the ECG and animation.
function checkPaths(clock: Rhythm) {
  const { condition, activation } = clock
  const { paths, rr, qrsStart, qrsEnd } = activation
  const right = condition !== 'rbbb'
  const left = condition !== 'lbbb'
  const slow = !right || !left
  near(rr, clock.rr)
  near(qrsStart, clock.fromRef(QRS_START))
  near(qrsEnd, clock.fromRef(slow ? BUNDLE_END : NORMAL_END))

  function path(id: keyof typeof paths, start: number, end: number, active = true) {
    const p = paths[id]
    if (!active) return assert.equal(p, null, id)
    assert.ok(p, id)
    near(p.start, clock.fromRef(start))
    near(p.end, clock.fromRef(end))
  }
  path('internodal', 0, 78)
  path('interatrial', 0, 94)
  path('his', 126, 160)
  path('rightBundle', 160, 203, right)
  path('rightPurkinje', 203, 245, right)
  path('leftBundle', 160, 166, left)
  path('leftAnterior', 166, 203, left)
  path('leftPosterior', 166, 203, left)
  path('leftPurkinje', 203, 245, left)
  path('posteriorPurkinje', 203, 241, left)
  path('septum', 203, 215, slow)
  path('crossing', 215, 245, slow)
  path('freeWall', 245, 300, slow)
}

test('PR moves the intact ventricular network and bundle delays extend only the slow route', () => {
  for (let bpm = 60; bpm <= 100; bpm++) {
    const base = rhythm(bpm)
    checkPaths(base)
    for (const condition of ['avb', 'rbbb', 'lbbb'] as const) {
      const { min, max } = presets[condition]
      for (let duration = min; duration <= max; duration += 5) {
        const clock = conduction(base, condition, duration)
        checkPaths(clock)
        const { qrsStart, qrsEnd, paths } = clock.activation
        if (condition === 'avb') {
          near(qrsStart, duration)
          near(qrsEnd - qrsStart, 85)
        } else {
          near(qrsStart, base.activation.qrsStart)
          assert.ok(paths.freeWall)
          near(paths.freeWall.start, base.activation.qrsEnd)
          near(paths.freeWall.end - qrsStart, duration)
        }
      }
    }
  }
})

test('ECG cursor reads the fast and terminal activation landmarks across beats', () => {
  for (const bpm of [60, 75, 99, 100]) {
    const base = rhythm(bpm)
    for (const clock of [
      base,
      conduction(base, 'avb'),
      conduction(base, 'rbbb'),
      conduction(base, 'lbbb'),
    ]) {
      const { paths, qrsEnd, rr } = clock.activation
      const fast = paths.leftPurkinje ?? paths.rightPurkinje
      assert.ok(fast)
      const ecg = signals(clock)
      const end = paths.freeWall ? BUNDLE_END : NORMAL_END
      near(ecg.read(1, fast.start), voltages(203, clock.condition)[1])
      near(ecg.read(6, fast.end), voltages(NORMAL_END, clock.condition)[6])
      near(ecg.read(6, qrsEnd + rr), voltages(end, clock.condition)[6])
    }
  }
})
