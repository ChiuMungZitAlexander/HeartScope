import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { BUNDLE_END, LBBB_NOTCH, LBBB_QS, LBBB_R, QRS_START, voltages } from '../src/leads.ts'
import { near } from './near.ts'

const left = (t: number) => voltages(t, 'lbbb')
// Inspect the QRS up to the 9 ms transition into the ST offset.
const qrs = Array.from({ length: BUNDLE_END - QRS_START - 9 }, (_, i) => left(QRS_START + i))

test('LBBB preserves atrial activation, beat continuity and limb lead identities', () => {
  for (let i = 0; i < 8000; i++) {
    const t = i / 10
    const row = left(t)
    if (t <= QRS_START || t >= 512) assert.deepEqual(row, voltages(t))
    const [I, II, III, aVR, aVL, aVF] = row
    near(III, II - I)
    near(aVR, -(I + II) / 2)
    near(aVL, I - II / 2)
    near(aVF, II - I / 2)
    const previous = left(t - 800)
    assert.equal(row.length, 12)
    row.forEach((v, j) => {
      assert(v >= -1.25 && v <= 1.5)
      near(v, previous[j])
    })
  }
  for (const t of [0, 104, QRS_START, 178, LBBB_QS, LBBB_NOTCH, LBBB_R, BUNDLE_END, 412, 512]) {
    const a = left(t - 1e-6)
    const b = left(t + 1e-6)
    a.forEach((v, j) => near(v, b[j], 1e-7))
  }
})

test('LBBB shows a deep QS in V1, small rS in V2 and discordant positive ST-T', () => {
  const v1 = qrs.map((row) => row[6])
  assert(Math.max(...v1) === 0 && Math.min(...v1) < -1)
  assert.equal(QRS_START + v1.indexOf(Math.min(...v1)), LBBB_QS)
  const v2 = qrs.map((row) => row[7])
  assert(Math.max(...v2) > 0 && Math.max(...v2) < 0.2 && Math.min(...v2) < -1)
  for (const i of [6, 7]) {
    assert(left(BUNDLE_END)[i] > 0 && left(412)[i] > 0)
  }
})

test('Lateral LBBB leads lose septal q and show a delayed, notched R with negative ST-T', () => {
  for (const i of [0, 4, 10, 11]) {
    const trace = qrs.map((row) => row[i])
    assert(trace.slice(1).every((v) => v > 0))
    const last = trace.indexOf(Math.max(...trace))
    assert(last > 60)
    assert.equal(last + QRS_START, LBBB_R)
    const valley = trace.findIndex((v, k) => v < trace[k - 1] && v < trace[k + 1])
    assert.equal(valley + QRS_START, LBBB_NOTCH)
    assert(Math.max(...trace.slice(0, valley)) - trace[valley] > 0.1)
    assert(trace[last] - trace[valley] > 0.25)
    assert(left(BUNDLE_END)[i] < 0 && left(412)[i] < 0)
  }
})

test('First-degree AV block uses normal morphology on its own electrical clock', () => {
  for (let t = 0; t < 800; t++) assert.deepEqual(voltages(t, 'avb'), voltages(t))
})
