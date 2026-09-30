import assert from 'node:assert/strict'
import { test } from 'bun:test'
import { ischemiaLeads } from '../src/ischemia.ts'
import { LEADS, NORMAL_END } from '../src/leads.ts'
import { stenosis, type Artery } from '../src/perfusion.ts'
import { rhythm, type Rhythm } from '../src/rhythm.ts'
import { signals } from '../src/signal.ts'
import { near } from './near.ts'

const arteries = ['lad', 'lcx', 'rca'] as const

function atDeficit(base: Rhythm, artery: Artery, deficit: number) {
  const lesion = {
    artery,
    percent: 80,
    referenceMean: 100,
    demand: 80,
    mean: 80 * (1 - deficit),
    deficit,
  }
  return signals({ ...base, stenosis: lesion })
}

test('ST depression and T attenuation follow the supply deficit at a fixed diameter setting', () => {
  const base = rhythm()
  const ref = signals(base)
  for (const artery of arteries) {
    const leads = ischemiaLeads[artery]
    const small = atDeficit(base, artery, 0.2)
    const large = atDeficit(base, artery, 0.8)
    for (const lead of leads) {
      for (const at of [310, 412]) {
        assert.ok(ref.read(lead, at) > small.read(lead, at))
        assert.ok(small.read(lead, at) > large.read(lead, at))
        assert.ok(large.read(lead, at) < 0)
      }
    }
    for (const at of [310, 412]) {
      const delta = LEADS.map((_, i) => ref.read(i, at) - large.read(i, at))
      assert.equal(delta.indexOf(Math.max(...delta)), leads[0])
    }
  }
})

test('Only ST–T changes when stenosis restricts supply below demand', () => {
  const base = rhythm(79)
  const ref = signals(base)
  for (const artery of arteries) {
    const trace = (percent: number) =>
      signals({ ...base, stenosis: stenosis(base, artery, percent) })
    for (const pct of [0, 50]) assert.deepEqual(trace(pct).channels, ref.channels)
    const occluded = trace(100)
    for (const t of [0, 49, 104, 160, 193, 215, NORMAL_END, 512, 600, 790]) {
      const at = base.fromRef(t)
      for (let i = 0; i < LEADS.length; i++) assert.equal(occluded.read(i, at), ref.read(i, at))
    }
    assert.deepEqual(occluded.channels[12], ref.channels[12])
    const lead = ischemiaLeads[artery][0]
    for (const t of [271, 310, 320]) near(occluded.read(lead, base.fromRef(t)), -0.22)
    near(occluded.read(lead, base.fromRef(412)), -0.38)
  }
})

test('ST–T samples preserve the limb lead equations, clock mapping and periodic cursor values', () => {
  for (const bpm of [60, 75, 83, 100]) {
    const base = rhythm(bpm)
    for (const artery of arteries) {
      const [lead] = ischemiaLeads[artery]
      const data = signals({ ...base, stenosis: stenosis(base, artery, 80) })
      const channels = data.cache(0, data.rr, false)
      for (let i = 0; i < LEADS.length; i++) {
        const row = channels[i]
        for (let j = 0; j < row.length; j += 23) near(row[j], data.read(i, j * data.step))
        assert.equal(row[0], row[data.count])
      }
      for (const t of [245.01, 276, 310, 345.5, 412, 472, 511.99]) {
        const at = base.fromRef(t)
        const [I, II, III, avr, avl, avf] = LEADS.map((_, i) => data.read(i, at))
        near(III, II - I)
        near(avr, -(I + II) / 2)
        near(avl, I - II / 2)
        near(avf, II - I / 2)
        near(data.read(lead, at), data.read(lead, at - 2 * data.rr))
        near(data.read(lead, at), data.read(lead, at + 3 * data.rr))
      }
      for (const t of [310, 412]) assert.ok(data.read(lead, base.fromRef(t)) < 0)
      near(data.read(lead, base.fromRef(245.01)), 0, 1e-6)
      near(data.read(lead, base.fromRef(511.99)), 0, 1e-6)
    }
  }
})
