import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { QRS_START, NORMAL_END, RBBB_END, R_PRIME, voltages } from '../src/leads.ts'
import { conduction } from '../src/conduction.ts'
import { rhythm } from '../src/rhythm.ts'
import { signals } from '../src/signal.ts'
import { near } from './near.ts'

const blocked = (t: number) => voltages(t, 'rbbb')

test('RBBB keeps atrial activation, limb identities and beat continuity', () => {
  assert.throws(() => blocked(Infinity), TypeError)
  for (let i = 0; i < 8000; i++) {
    const t = i / 10,
      v = blocked(t),
      next = blocked(t + 800),
      prev = blocked(t - 800)
    assert.equal(v.length, 12)
    const [I, II, III, aVR, aVL, aVF] = v
    near(III, II - I, 1e-10)
    near(aVR, -(I + II) / 2, 1e-10)
    near(aVL, I - II / 2, 1e-10)
    near(aVF, II - I / 2, 1e-10)
    if (t <= 200 || t >= 512) assert.deepEqual(v, voltages(t))
    for (let j = 0; j < v.length; j++) {
      assert.ok(v[j] >= -1.25 && v[j] <= 1.5)
      near(v[j], next[j], 1e-10)
      near(v[j], prev[j], 1e-10)
    }
  }
  for (const t of [0, 104, QRS_START, 200, NORMAL_END, R_PRIME, RBBB_END, 412, 512, 800]) {
    const a = blocked(t - 1e-6),
      b = blocked(t + 1e-6)
    a.forEach((value, j) => near(value, b[j], 5e-7))
  }
})

// Measure the generated shape independently of the event labels.
const qrs = (lead: number) => Array.from({ length: 141 }, (_, i) => blocked(QRS_START + i)[lead])

test('V1 and V2 show rSR′ with secondary ST-T changes', () => {
  for (const j of [6, 7]) {
    const v = qrs(j)
    const r = Math.max(...v.slice(0, 36))
    assert.ok(r > 0 && r < 0.5 && Math.min(...v.slice(36, 65)) < -0.5)
    assert.ok(Math.max(...v) > r)
    assert.equal(QRS_START + v.indexOf(Math.max(...v)), R_PRIME)
    assert.ok(R_PRIME - QRS_START > 50 && blocked(NORMAL_END)[j] > 0.5)
    assert.ok(blocked(RBBB_END)[j] < 0 && blocked(412)[j] < -0.1)
  }
})

test('I and V6 show a terminal S wave wider than 40 ms', () => {
  for (const j of [0, 11]) {
    const v = qrs(j)
    const r = v.indexOf(Math.max(...v))
    assert.ok(r > 0 && r < 45)
    const s = v.findIndex((value, i) => i > r && value < -0.025)
    assert.ok(s > r && s + 41 < v.length)
    assert.ok(v.slice(s, s + 42).every((value) => value < -0.025))
    assert.ok(blocked(R_PRIME)[j] < -0.2)
  }
})

test('Normal and RBBB clocks keep 85 and 140 ms QRS durations at all rates', () => {
  for (let bpm = 60; bpm <= 100; bpm++) {
    const clock = rhythm(bpm),
      start = clock.fromRef(QRS_START)
    near(clock.fromRef(NORMAL_END) - start, 85, 1e-10)
    near(clock.fromRef(RBBB_END) - start, 140, 1e-10)
    for (const ref of [QRS_START, 193, NORMAL_END, R_PRIME, RBBB_END]) {
      near(clock.fromRef(ref) - start, ref - QRS_START, 1e-10)
    }
  }
})

test('Waveform cache and cursor agree across beats during left ventricular contraction, ejection and relaxation', () => {
  for (let bpm = 60; bpm <= 100; bpm++) {
    const clock = rhythm(bpm),
      standard = signals(clock),
      altered = signals(conduction(clock, 'rbbb'))
    assert.equal(standard.rr, altered.rr)
    // Right-sided timing can change preload through the closed circuit.
    // Check intervals inside the pressure-driven isovolumic phases.
    for (const data of [standard, altered]) {
      near(data.read(12, clock.fromRef(200)), data.read(12, clock.fromRef(215)))
      assert.ok(data.read(12, clock.fromRef(265)) < data.read(12, clock.fromRef(215)))
      near(data.read(12, clock.fromRef(490)), data.read(12, clock.fromRef(527)))
    }
    for (let i = 0; i <= altered.count; i += 11) {
      const t = (i * clock.rr) / altered.count
      blocked(clock.toRef(t)).forEach((v, j) => near(altered.channels[j][i], v, 1e-10))
    }
    for (const ref of [49, 193, NORMAL_END, R_PRIME, RBBB_END, 412]) {
      for (const n of [-1, 0, 2]) {
        const t = clock.fromRef(ref) + n * clock.rr
        blocked(ref).forEach((v, j) => near(altered.read(j, t), v, 1e-10))
        voltages(ref).forEach((v, j) => near(standard.read(j, t), v, 1e-10))
      }
    }
  }
})
