import { test } from 'bun:test'
import assert from 'node:assert/strict'
import { conduction, freeExperiment, presetParameters } from '../src/conduction.ts'
import { phases } from '../src/cycle.ts'
import { BUNDLE_END, NORMAL_END, voltages } from '../src/leads.ts'
import { AtrialOverlapError, type NetworkParameters } from '../src/network.ts'
import { rhythm } from '../src/rhythm.ts'
import { signals } from '../src/signal.ts'
import { near } from './near.ts'

test('Waiting for both atrial paths shifts P without counting the wait in PR', () => {
  for (const bpm of [60, 75, 100]) {
    const base = rhythm(bpm)
    const clock = freeExperiment(base, {
      paths: { internodal: { delayMs: 80 }, interatrial: { delayMs: 80 } },
    })
    const { pStart, pEnd, qrsStart } = clock.activation
    near(pStart, 80)
    near(pEnd, 184)
    near(qrsStart - pStart, base.activation.qrsStart)
    const signal = signals(clock)
    near(signal.read(1, 49), 0)
    near(signal.read(1, 129), voltages(49)[1])
    near(clock.state(129).at, base.state(49).at)
    near(clock.mechanicalTime(48), 128)
    for (const t of [0, 49, 104, 160, 245, 412, 800]) {
      near(clock.toRef(clock.fromRef(t)), t)
    }
  }
})

test('QRS and ventricular motion wait for the first conducting bundle', () => {
  const base = rhythm(75)
  const paths = { rightBundle: { delayMs: 80 }, leftBundle: { delayMs: 80 } }
  for (const parameters of [
    { paths },
    { paths, block: 'leftBundle' },
    { paths, block: 'rightBundle' },
  ] as const) {
    const clock = freeExperiment(base, parameters)
    const { activation } = clock
    near(activation.nodes.his.end, 160)
    near(activation.qrsStart, 240)
    near(activation.qrsEnd, 'block' in parameters ? 380 : 325)
    near(signals(clock).read(1, 215), 0)
    near(clock.mechanicalTime(190), 270)
  }
  const staggered = freeExperiment(base, { paths: { ...paths, leftBundle: { delayMs: 15 } } })
  near(staggered.activation.qrsStart, 175)
  near(staggered.activation.qrsEnd, 325)
})

test('An experiment rejects overlaps and beats too short for the drawing cache', () => {
  assert.throws(
    () => freeExperiment(rhythm(), { paths: { interatrial: { delayMs: 56 } } }),
    AtrialOverlapError,
  )
  const compressed: NetworkParameters = {
    nodeDelayMs: { av: 160, his: 80 },
    paths: { his: { delayMs: 14 } },
  }
  const previous = freeExperiment(rhythm(75), compressed)
  near(previous.activation.qrsStart, 366)
  assert.throws(() => freeExperiment(rhythm(100), compressed), RangeError)
  const slow: NetworkParameters = {
    block: 'leftBundle',
    paths: {
      rightBundle: { speed: 0.5 },
      crossing: { speed: 0.5 },
      freeWall: { speed: 0.6 },
    },
  }
  const valid = freeExperiment(rhythm(75), slow)
  assert.throws(() => freeExperiment(rhythm(100), slow), RangeError)
  near(valid.activation.qrsEnd, 160 + 86 + 12 + 60 + 55 / 0.6)
})

test('Combined AV and path edits move ECG landmarks independently of ventricular phase jumps', () => {
  for (const bpm of [60, 75, 97, 100]) {
    const base = rhythm(bpm)
    for (const block of ['rightBundle', 'leftBundle'] as const) {
      const clock = freeExperiment(base, {
        block,
        nodeDelayMs: { av: 108 },
        paths: { crossing: { speed: 0.75 }, freeWall: { speed: 1.25 } },
      })
      const left = block === 'leftBundle'
      const condition = left ? 'lbbb' : 'rbbb'
      const ecg = signals(clock)
      // PR = 78 + 108 + 34. The slow route takes 43 + 12 + 40 + 44 ms.
      near(clock.activation.qrsStart, 220)
      near(clock.activation.qrsEnd, 359)
      near(ecg.read(1, base.fromRef(193)), 0)
      near(ecg.read(6, 315), voltages(NORMAL_END, condition)[6])
      near(ecg.read(6, 359 + clock.rr), voltages(BUNDLE_END, condition)[6])

      near(clock.mechanicalTime(240), 300)
      const valves = clock.state(315)
      assert.ok(valves.rv)
      assert.equal(valves.sl > 0, !left)
      assert.equal(valves.rv.sl > 0, left)
      for (const [, , , jump] of phases.slice(2)) {
        const state = clock.state(clock.mechanicalTime(jump))
        assert.ok(state.rv)
        near((left ? state.rv : state).t, jump)
      }
    }
  }
})

test('Changing one unblocked path leaves the normal comparison and previous experiment intact', () => {
  const base = rhythm(97)
  const before = signals(base)
  const wider = freeExperiment(base, { paths: { rightBundle: { speed: 0.5 } } })
  const reset = freeExperiment(base, {})
  assert.equal(wider.free, true)
  assert.equal(wider.baseline, base)
  assert.equal(wider.condition, 'normal')
  near(wider.activation.qrsEnd - wider.activation.qrsStart, 128)
  const time = base.activation.qrsEnd
  assert.ok(Math.abs(signals(wider).read(1, time)) > 0.1)
  near(wider.mechanicalTime(240), base.fromRef(240))
  assert.deepEqual(signals(base).channels, before.channels)
  const restored = signals(reset)
  before.channels.forEach((channel, lead) => {
    channel.forEach((value, i) => near(restored.channels[lead][i], value))
  })
  assert.deepEqual(base.activation, rhythm(97).activation)
})

test('Loading each preset into a free experiment preserves the signals and mechanical jumps', () => {
  const base = rhythm(93)
  for (const [condition, duration] of [
    ['avb', 225],
    ['rbbb', 155],
    ['lbbb', 130],
  ] as const) {
    const guided = conduction(base, condition, duration)
    const free = freeExperiment(base, presetParameters(condition, duration))
    assert.deepEqual(free.activation, guided.activation)
    assert.deepEqual(signals(free).channels, signals(guided).channels)
    for (const [, , , jump] of phases) near(free.mechanicalTime(jump), guided.mechanicalTime(jump))
  }
})
