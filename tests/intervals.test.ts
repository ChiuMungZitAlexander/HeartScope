import { test } from 'bun:test'
import { hemodynamics } from '../src/hemodynamics.ts'
import assert from 'node:assert/strict'
import { conduction, presets } from '../src/conduction.ts'
import { rhythm } from '../src/rhythm.ts'
import { signals } from '../src/signal.ts'
import { near } from './near.ts'
import { voltages } from '../src/leads.ts'

for (const condition of ['rbbb', 'lbbb', 'avb'] as const) {
  const av = condition === 'avb'
  const { min, max } = presets[condition]
  test(`${condition} keeps synchronized, reversible clocks at every heart rate and interval`, () => {
    for (const invalid of [min - 1, max + 1, NaN, min + 0.5]) {
      assert.throws(() => conduction(rhythm(), condition, invalid), RangeError)
    }
    for (let bpm = 60; bpm <= 100; bpm++) {
      const base = rhythm(bpm)
      for (let value = min; value <= max; value += 5) {
        const c = conduction(base, condition, value)
        near(c.fromRef(160), av ? value : base.fromRef(160))
        near(c.fromRef(av ? 245 : 300) - c.fromRef(160), av ? 85 : value)
        near(c.fromRef(104), base.fromRef(104))
        near(c.end - c.start, value)
        assert.equal(c.toRef(c.end), av ? 160 : 300)
        if (av) assert.equal(c.state(c.end).phase, 2)
        near(c.normalEnd - c.start, av ? base.fromRef(160) : 85)
        let last = -1
        for (let ref = 0; ref <= 800; ref++) {
          const ms = c.fromRef(ref)
          assert(ms > last)
          near(c.toRef(ms), ref)
          last = ms
        }
        near(last, base.rr)
      }
    }
  })

  test(`${condition} ECG landmarks, caliper, LV volume and drawing cache share physical time`, () => {
    for (const bpm of [60, 75, 99, 100]) {
      for (const duration of [min, max]) {
        const c = conduction(rhythm(bpm), condition, duration)
        const data = signals(c)
        for (const ref of [0, 49, 126, 160, 193, 215, 245, 258, 265, 300, 412]) {
          for (const n of [-1, 0, 2]) {
            const ms = c.fromRef(ref) + n * c.rr
            voltages(ref, condition).forEach((v, lead) => near(data.read(lead, ms), v))
            near(data.read(12, ms), hemodynamics(c, ms).lv.volume)
          }
        }
        for (let i = 0; i <= data.count; i += 3) {
          const ms = (i * c.rr) / data.count
          data.channels.forEach((row, lead) => near(row[i], data.read(lead, ms)))
        }
      }
    }
  })
}

test('First-degree AV block preserves P, shifts each QRS intact, and delays bilateral ejection', () => {
  for (const bpm of [60, 75, 100]) {
    const base = rhythm(bpm),
      normal = signals(base)
    const c = conduction(base, 'avb'),
      av = signals(c)
    const delay = c.end - c.normalEnd
    for (let i = 0; i < base.fromRef(104); i++) near(av.read(1, i), normal.read(1, i))
    for (let t = base.fromRef(104); t < c.end; t++) near(av.read(1, t), 0)
    for (let i = 0; i <= 85; i++) {
      near(av.read(1, c.end + i), normal.read(1, c.normalEnd + i))
    }
    for (const ref of [190, 240, 288]) {
      const ms = base.fromRef(ref)
      near(c.state(ms + delay).t, ref)
      near(c.state(ms + delay).sl, base.state(ms).sl)
    }
    assert(base.state(base.fromRef(265)).sl > 0)
    assert.equal(c.state(base.fromRef(265)).sl, 0)
  }
})

test('LBBB reverses the delayed ventricle and preserves a common atrial clock', () => {
  const base = rhythm()
  const right = conduction(base, 'rbbb'),
    left = conduction(base, 'lbbb')
  for (let ms = 0; ms < 800; ms++) {
    const l = left.state(ms),
      r = right.state(ms)
    assert(l.rv && r.rv)
    near(l.rv.V, r.V)
    near(l.V, r.rv.V)
    near(l.A, r.A)
    near(l.sl, r.rv.sl)
    near(l.rv.sl, r.sl)
  }
  const late = left.state(265)
  assert(late.rv && late.sl === 0 && late.rv.sl > 0)
})

test('AV delay maintains continuous state, forward flow and balanced volume at clock extremes', () => {
  for (const bpm of [60, 75, 90, 100]) {
    for (const pr of [210, 250]) {
      const base = rhythm(bpm),
        c = conduction(base, 'avb', pr)
      const dt = c.rr / 8192
      let filling = 0,
        ejection = 0
      for (let i = 0; i < 8192; i++) {
        const t = (i + 0.5) * dt,
          s = c.state(t)
        near(s.A, base.state(t).A)
        assert(!(s.av && s.sl) && s.iflux >= 0 && s.oflux >= 0)
        near((c.state(t + 0.001).V - c.state(t - 0.001).V) / 0.002, s.iflux - s.oflux, 0.0001)
        filling += s.iflux * dt
        ejection += s.oflux * dt
      }
      near(filling, 1, 0.0001)
      near(ejection, 1, 0.0001)
      for (const key of ['A', 'V', 'av', 'sl', 'ten', 'iflux', 'oflux'] as const)
        near(c.state(-1e-6)[key], c.state(1e-6)[key], 1e-6)
    }
  }
})
