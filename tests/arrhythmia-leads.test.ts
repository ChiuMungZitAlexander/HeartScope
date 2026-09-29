import { test } from 'bun:test'
import assert from 'node:assert/strict'
import {
  atrialVoltages,
  fibrillationAngles,
  FLUTTER_PEAK,
  FLUTTER_PERIOD,
  voltages,
} from '../src/leads.ts'
import { near } from './near.ts'

function checkLeads(v: number[]) {
  assert.equal(v.length, 12)
  assert.ok(v.every(Number.isFinite))
  const [I, II, III, aVR, aVL, aVF] = v
  near(I + III, II)
  near(aVR, -(I + II) / 2)
  near(aVL, (I - III) / 2)
  near(aVF, (II + III) / 2)
}

test('AF and flutter keep the narrow ventricular template free of sinus P waves', () => {
  for (const kind of ['af', 'afl'] as const) {
    assert.ok(voltages(49, kind).every((v) => v === 0))
    for (const t of [193, 412]) assert.deepEqual(voltages(t, kind), voltages(t))
    assert.throws(() => atrialVoltages(kind, NaN, 10000), TypeError)
    assert.throws(() => atrialVoltages(kind, 0, 0), RangeError)
  }
})

test('The three AF phases driving the atria also reproduce V1 through negative and wrapped time', () => {
  const period = (30 * 60000) / 97
  for (const t of [-period, -0.001, 0, 37.5, period - 0.001, period + 49]) {
    const phases = fibrillationAngles(t, period)
    const next = fibrillationAngles(t + period, period)
    assert.equal(phases.length, 3)
    phases.forEach((angle, i) => {
      near(Math.sin(angle), Math.sin(next[i]))
      near(Math.cos(angle), Math.cos(next[i]))
    })
    const [a, b, c] = phases.map(Math.sin)
    near(atrialVoltages('af', t, period)[6], 0.029 * a + 0.021 * b + 0.012 * c)
  }
})

test('AF has small, uneven f waves most prominent in V1', () => {
  for (const period of [10000, (31 * 60000) / 113, 30000]) {
    const read = (t: number) => atrialVoltages('af', t, period)
    const energy = Array<number>(12).fill(0)
    const crossings: number[] = []
    let previous = read(-2)[6]
    for (let t = 0; t < period; t += 2) {
      const v = read(t)
      checkLeads(v)
      v.forEach((x, i) => {
        assert.ok(Math.abs(x) < 0.1)
        energy[i] += x * x
      })
      if (previous < 0 && v[6] >= 0) crossings.push(t)
      previous = v[6]
    }
    assert.equal(energy.indexOf(Math.max(...energy)), 6)
    assert.ok(crossings.length > period / 200)
    const gaps = crossings.slice(1).map((t, i) => t - crossings[i])
    assert.ok(Math.max(...gaps) - Math.min(...gaps) > 30)
    // Seeking backwards gives exactly the same trace. No step or kink at the seam.
    const a = read(period - 0.001),
      b = read(0),
      c = read(0.001)
    const previousCycle = read(-0.001)
    assert.deepEqual(a, read(period - 0.001))
    for (let i = 0; i < 12; i++) {
      near(a[i], previousCycle[i])
      near(a[i], c[i], 0.00001)
      near(b[i] - a[i], c[i] - b[i])
    }
  }
})

test('Flutter has a slow negative sweep, a fast return and opposite polarity in V1', () => {
  assert.equal(FLUTTER_PERIOD, 200)
  assert.equal(FLUTTER_PEAK, 140)
  const read = (t: number) => atrialVoltages('afl', t, 3000)
  const peak = read(FLUTTER_PEAK)
  for (const i of [1, 2, 5]) assert.ok(peak[i] < -0.1)
  assert.ok(peak[6] > 0.1)
  for (let t = 0; t < FLUTTER_PERIOD; t++) {
    const v = read(t)
    checkLeads(v)
    assert.deepEqual(v, read(t - FLUTTER_PERIOD))
    const next = read(t + 1)
    assert.ok(t < FLUTTER_PEAK ? next[1] < v[1] : next[1] > v[1])
    assert.ok(t < FLUTTER_PEAK ? next[6] > v[6] : next[6] < v[6])
  }
  for (const t of [0, FLUTTER_PEAK]) near(read(t - 0.001)[1], read(t + 0.001)[1])
})

test('Monomorphic VT reuses the right ventricular complex and opposite T, with no embedded P', () => {
  const qrs = voltages(193, 'vt')
  const recovery = voltages(412, 'vt')
  for (const i of [1, 2, 5]) assert.ok(qrs[i] > 0.8)
  assert.ok(qrs[6] < -1 && recovery[1] < 0)
  for (let t = 0; t < 800; t++) {
    const v = voltages(t, 'vt')
    checkLeads(v)
    assert.deepEqual(v, voltages(t, 'pvc'))
    if (t <= 160 || t === 245 || t >= 512) assert.ok(v.every((x) => x === 0))
    if (t !== 193) assert.ok(v[1] < qrs[1])
    if (t !== 412) assert.ok(v[1] > recovery[1])
  }
})
