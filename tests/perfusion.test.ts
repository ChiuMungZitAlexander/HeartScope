import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { conduction, freeExperiment } from '../src/conduction.ts'
import { hemodynamics, valveState } from '../src/hemodynamics.ts'
import { perfusion, perfusionTrace } from '../src/perfusion.ts'
import { rhythm } from '../src/rhythm.ts'
import { sequenceClock } from '../src/sequence.ts'
import { near } from './near.ts'

const base = rhythm()
const arteries = ['lad', 'lcx', 'rca'] as const

test('At 75 bpm, coronary flow is greater in diastole, especially in the left branches', () => {
  const filling = perfusion(base, 595)
  const ejection = perfusion(base, 360)
  const total = arteries.reduce((sum, id) => sum + filling[id].mean, 0)
  near(total, 250, 1)
  for (const id of arteries) {
    assert.ok(ejection[id].flow > 0 && ejection[id].flow < filling[id].flow)
    assert.ok(ejection[id].flow < filling[id].mean && filling[id].mean < filling[id].flow)
    if (id !== 'rca')
      assert.ok(filling[id].flow / ejection[id].flow > filling.rca.flow / ejection.rca.flow)
  }
  assert.equal(valveState(base, 595).aortic.flow, 0)
  assert.ok(filling.aorta < ejection.aorta)
})

test('Backpressure follows each mechanical clock, including bundle delay, pauses and early beats', () => {
  for (const clock of [
    conduction(base, 'lbbb'),
    freeExperiment(base, { block: 'rightBundle' }),
    sequenceClock(base, 'pvc'),
    sequenceClock(base, 'mobitz2'),
  ]) {
    for (const t of [-227.125, 235, 525.35, 1478, 1850]) {
      const { sa, ra, lv, rv } = hemodynamics(clock, t)
      const data = perfusion(clock, t)
      near(data.aorta, sa.pressure)
      const left = ra.pressure + 0.55 * lv.pressure
      near(data.lad.backPressure, left)
      near(data.lcx.backPressure, left)
      near(data.rca.backPressure, ra.pressure + 0.32 * lv.pressure + 0.5 * rv.pressure)
      for (const id of arteries) {
        const { gradient, backPressure, flow } = data[id]
        near(gradient, sa.pressure - backPressure)
        const resistance = { lad: 0.65, lcx: 0.96, rca: 1.2 }
        near(flow, Math.max(0, gradient) / resistance[id])
      }
    }
  }
})

test('Traces match pressure and forward flow over the full rhythm and integrate to transported mL', () => {
  for (const clock of [
    base,
    sequenceClock(base, 'af', 113),
    sequenceClock(rhythm(79), 'complete', 47),
    sequenceClock(rhythm(83), 'vt', 161),
  ]) {
    for (const id of arteries) {
      const { aorta, flow, period, step } = perfusionTrace(clock, id)
      assert.equal(period, clock.sequence?.period ?? clock.rr)
      const count = Math.ceil(period)
      near(count * step, period)
      for (const row of [aorta, flow]) {
        assert.equal(row.length, count + 1)
        assert.equal(row[0], row[count])
        assert.ok(row.every((v) => v >= 0 && Number.isFinite(v)))
      }
      let volume = 0
      for (let i = 0; i < count; i++) {
        if (i % 131 === 0) {
          const at = perfusion(clock, i * step)
          near(at.aorta, aorta[i])
          near(at[id].flow, flow[i])
          near(at[id].transport, volume)
        }
        volume += ((flow[i] + flow[i + 1]) * step) / 120000
      }
      near(perfusion(clock, period)[id].transport, volume)
      near(perfusion(clock, -period)[id].transport, -volume)
      near(perfusion(clock, 0)[id].mean, (volume * 60000) / period)
    }
  }
})

test('Transport is continuous across negative time, group and cycle seams while seeking either way', () => {
  const clock = sequenceClock(base, 'af', 113)
  const { period, span } = clock.sequence
  assert.notEqual(perfusion(clock, 0).lad.flow, perfusion(clock, span).lad.flow)
  for (const t of [-span - 10.25, 0, span, period, 3 * period + 6.75]) {
    const at = perfusion(clock, t)
    const after = perfusion(clock, t + 0.001)
    const before = perfusion(clock, t - 0.001)
    const next = perfusion(clock, t + period)
    for (const id of arteries) {
      near(next[id].flow, at[id].flow)
      near(next[id].mean, at[id].mean)
      near(next[id].transport - at[id].transport, (period * at[id].mean) / 60000)
      const rate = ((after[id].transport - before[id].transport) * 60000) / 0.002
      near(rate, at[id].flow, 0.05)
    }
    assert.deepEqual(perfusion(clock, t), at)
  }
})

test('Coronary reads reuse the closed-loop state and return independent samples and buffers', () => {
  let calls = 0
  const clock = {
    ...base,
    state: (ms: number) => {
      calls++
      return base.state(ms)
    },
  }
  const state = hemodynamics(clock, 0)
  const solved = calls
  const first = perfusion(clock, 0)
  const trace = perfusionTrace(clock, 'rca')
  const expected = first.rca.flow
  first.rca.flow = trace.flow[0] = trace.aorta[0] = 0
  near(perfusion(clock, 0).rca.flow, expected)
  const next = perfusionTrace(clock, 'rca')
  near(next.flow[0], expected)
  near(next.aorta[0], state.sa.pressure)
  assert.deepEqual(hemodynamics(clock, 0), state)
  assert.equal(calls, solved)
  for (const ms of [NaN, Infinity, -Infinity]) assert.throws(() => perfusion(clock, ms), RangeError)
})
