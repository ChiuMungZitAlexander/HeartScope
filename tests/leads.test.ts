import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { LEADS, voltages } from '../src/leads.ts'
import { near } from './near.ts'

test('The standard lead vector is ordered and starts at baseline', () => {
  assert.deepEqual(LEADS, [
    'I',
    'II',
    'III',
    'aVR',
    'aVL',
    'aVF',
    'V1',
    'V2',
    'V3',
    'V4',
    'V5',
    'V6',
  ])
  assert(voltages(0).every((v) => v === 0))
  assert.throws(() => voltages(NaN), TypeError)
})

test('All twelve leads repeat over adjacent beats and obey limb lead identities', () => {
  for (let j = 0; j < 8000; j++) {
    const t = j / 10
    const row = voltages(t),
      next = voltages(t + 800),
      prev = voltages(t - 800)
    assert.equal(row.length, 12)
    assert(row.every(Number.isFinite))
    const [I, II, III, aVR, aVL, aVF] = row
    near(I + III, II, 1e-12)
    near(aVR, -(I + II) / 2, 1e-12)
    near(aVL, (I - III) / 2, 1e-12)
    near(aVF, (II + III) / 2, 1e-12)
    near(aVR + aVL + aVF, 0, 1e-12)
    for (let i = 0; i < row.length; i++) {
      near(row[i], next[i], 1e-12)
      near(row[i], prev[i], 1e-12)
      assert(row[i] >= -1.25 && row[i] <= 1.5)
      if ((t >= 104 && t < 160) || t >= 512) assert(row[i] === 0)
      if (t < 104) assert(Math.abs(row[i]) < 0.25)
    }
  }
})

test('Normal P and T waves keep their polarity and meet the baseline smoothly', () => {
  for (const t of [0, 104, 160, 245, 512, 800]) {
    const a = voltages(t - 0.001),
      b = voltages(t + 0.001)
    for (let i = 0; i < 12; i++) near(a[i], b[i], 1e-7)
  }
  const p = voltages(49),
    repol = voltages(412)
  assert(p[0] > 0 && p[1] > 0 && p[3] < 0)
  assert(voltages(33)[6] > 0 && voltages(68)[6] < 0)
  assert(repol[3] < 0)
  for (const i of [0, 1, 8, 9, 10, 11]) assert(repol[i] > 0)
})

test('Normal QRS shows R wave progression and small lateral q waves', () => {
  const extrema = LEADS.map(() => ({ lo: 0, hi: 0, at: 0 }))
  for (let j = 1600; j < 2450; j++) {
    const t = j / 10,
      row = voltages(t)
    row.forEach((v, i) => {
      const e = extrema[i]
      if (v > e.hi) {
        e.hi = v
        e.at = t
      }
      e.lo = Math.min(e.lo, v)
    })
  }
  near(extrema[1].at, 193, 1)
  assert(extrema[3].lo < -0.8)
  for (let i = 7; i <= 10; i++) assert(extrema[i - 1].hi < extrema[i].hi)
  assert(extrema[10].hi > extrema[11].hi)
  for (let i = 6; i <= 8; i++) assert(extrema[i].hi < -extrema[i].lo)
  for (let i = 9; i <= 11; i++) assert(extrema[i].hi > -extrema[i].lo)
  for (const i of [6, 7, 8]) assert(voltages(173)[i] > 0)
  for (const i of [0, 1, 10, 11]) {
    const q = voltages(173)[i]
    assert(q < 0 && -q < 0.25 * extrema[i].hi)
  }
})
